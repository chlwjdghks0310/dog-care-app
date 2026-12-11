// 시간대 맞춤 알림(앱이 켜져 있는 동안)에 더해, 아래쪽엔 브라우저가 꺼져 있어도 뜨는
// 웹 푸시(VAPID) 구독/테스트 함수도 들어있다. 1단계: 실제 기기에서 뜨는지부터 확인하는
// 용도라, 서버는 구독을 메모리에만 들고 있고 "지금 당장 테스트 알림 보내기"만 지원한다.
// 일정 시간에 맞춰 서버가 알아서 쏴주는 건 2단계(서버 스케줄러 + DB)에서 붙인다.
import { sickAlarmDates } from "./sickCare";
import { alarmLine as puppyAlarmLine } from "./puppy100";
import { minutesBefore, nowLabel as getNowLabel, todayKey, addDays, toDateKey } from "../utils/date";
import { API_BASE } from "./aiClient";
import { isNative } from "./native";
import { nativePermission, requestNativePermission, scheduleLocal } from "./localNotify";
import { getDogs } from "./dogRepository";
import { nextStageChange } from "./stageGuide";
import { getFeedingSettings } from "./feedingSettings";
import { getCustomSchedules } from "./customSchedules";
import { getMeds, getDosesForDate, medMessage, medUrl } from "./medications";
import { getSoakGuidance } from "../data/feedingGuide";
import { calculateAge } from "../utils/age";
import { supabase } from "./supabase";
import { checkAlarmPlan, checkedInToday } from "./routine";
import { getNotifPrefs } from "./notifPrefs";
import { getFoodStock } from "./foodStock";
import { REPORT_DAY, REPORT_TIME } from "./weeklyReport";
import { getOccurrences } from "./calendarEvents";
import { isVisitEvent } from "./vetVisits";
import { getSignals } from "./signals";
import { getWeightRecords } from "./weightLog";
import { readJSON as readStore, writeJSON as writeStore } from "./storage";

// 알림 쉬기: key마다 처음 알린 날을 적어 두고, 오늘이거나 days일이 지났으면 다시 보낸다
const COOL_KEY = "dogcare-alarm-cool-v1"; // { [dogId]: { [key]: "YYYY-MM-DD" } }
function cooled(dogId, key, days, group) {
  const all = readStore(COOL_KEY, {});
  const mine = all[dogId] || {};
  const today = todayKey();
  if (group) for (const k of Object.keys(mine)) if (k.startsWith(`${group}:`) && k !== key) delete mine[k]; // 신호가 바뀌면 새로 알림
  const at = mine[key];
  const ok = !at || at === today || at <= toDateKey(addDays(new Date(`${today}T00:00:00`), -days));
  if (ok && at !== today) (mine[key] = today), (all[dogId] = mine), writeStore(COOL_KEY, all);
  return ok;
}
function uncool(dogId, group) {
  const all = readStore(COOL_KEY, {});
  if (!all[dogId]) return;
  for (const k of Object.keys(all[dogId])) if (k.startsWith(`${group}:`)) delete all[dogId][k];
  writeStore(COOL_KEY, all);
}

const NOTIFIED_KEY_PREFIX = "dogcare-notified-";

export function isNotificationSupported() {
  return isNative() || (typeof window !== "undefined" && "Notification" in window); // 스토어 앱은 휴대폰 예약 알림(localNotify.js)
}

export function getPermission() {
  if (isNative()) return nativePermission();
  return isNotificationSupported() ? Notification.permission : "unsupported";
}

export async function requestPermission() {
  if (isNative()) return requestNativePermission();
  if (!isNotificationSupported()) return "unsupported";
  return Notification.requestPermission();
}

export async function registerServiceWorker() {
  if (isNative() || !("serviceWorker" in navigator)) return null; // 스토어 앱은 파일이 앱 안에 있어 서비스워커가 필요 없다
  try {
    const reg = await navigator.serviceWorker.register("/sw.js");
    // 켤 때마다(인터넷 될 때) 앱 화면·파일을 최신으로 저장해 두게 한다 — 비행기 모드에서도 열리게(11/29, public/sw.js)
    if (navigator.onLine) navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ type: "precache" })).catch(() => {});
    return reg;
  } catch {
    return null;
  }
}

function readNotifiedSet(dateKey) {
  try {
    return JSON.parse(localStorage.getItem(`${NOTIFIED_KEY_PREFIX}${dateKey}`) || "[]");
  } catch {
    return [];
  }
}

function markNotified(dateKey, itemId, time) {
  const set = readNotifiedSet(dateKey);
  set.push(`${itemId}-${time}`);
  try {
    localStorage.setItem(`${NOTIFIED_KEY_PREFIX}${dateKey}`, JSON.stringify(set));
    for (const k of Object.keys(localStorage)) if (k.startsWith(NOTIFIED_KEY_PREFIX) && k !== `${NOTIFIED_KEY_PREFIX}${dateKey}`) localStorage.removeItem(k); // 날마다 쌓이던 키 정리(11/11)
  } catch {
    /* 저장 공간 문제 — 알림 중복 표시만 생길 수 있음 */
  }
}

// 안드로이드는 진동 패턴을 따른다. 아이폰은 웹에서 진동을 직접 못 켜고, 아이폰 설정(소리 및 햅틱)대로 울린다.
export const VIBRATE = [400, 150, 400, 150, 400];

async function fireNotification(title, body, url) {
  if (isNative()) return; // 스토어 앱은 같은 알림이 휴대폰에 예약돼 있다(중복 방지)
  const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
  // 서버 푸시가 켜져 있으면 같은 알림을 서버가 보내므로 여기선 띄우지 않는다(중복 방지).
  if (await registration?.pushManager?.getSubscription()) return;
  if (registration) {
    registration.showNotification(title, { body, icon: "/icon-192.png?v=6", vibrate: VIBRATE, silent: false, data: { url } }).catch(() => {});
  } else {
    new Notification(title, { body });
  }
}

export const checklistMessage = (dog, item) => ({ title: `🐾 ${dog.name}`, body: `나 이제 ${item.title} 시간이야! 알고 있지?` });
// 11/15: 오늘 할 일 목록을 뺀 뒤에도 밥 시간 알림은 그대로 — 사료 계산기에서 정한 시각으로 같은 모양의 항목을 만든다(앱 안 알림·서버 푸시 공용)
const mealLabel = (t) => (Number(t.slice(0, 2)) < 11 ? "아침" : Number(t.slice(0, 2)) < 16 ? "점심" : "저녁");
export const mealChecklist = (dog, dateKey) => [...(getFeedingSettings(dog.id).times || [])].sort().map((t) => ({ id: `sch-${dateKey}-meal-${t}`, title: `${mealLabel(t)} 밥 주기`, suggestedTimes: [t], completed: false }));
// 제목에 강아지 이름을 넣는다 — 알림만 보고도 어느 강아지 알람인지 알 수 있게
export const customAlarmMessage = (dog, alarm) => ({ title: `⏰ ${dog.name} · ${alarm.title}`, body: `나 지금 "${alarm.title}" 시간이라고 알려주는 거야, 잊지 마!` });
export const soakMessage = (dog, soakNeeded) => ({
  title: `🐾 ${dog.name}`,
  body: soakNeeded
    ? "나 밥 줄 시간이야 알고있지? (밥은 꼭 불려줘야 돼 ㅠ 미지근한 물, 분유 온도 정도로!)"
    : "나 밥 줄 시간이야 알고있지? 슬슬 준비해줘!",
});

// checklist: careEngine.getTodayChecklist() 결과. 각 항목의 suggestedTimes와 현재 시각(분 단위)이
// 일치하고, 아직 완료·알림 발송 전이면 알림을 띄운다.
export function checkAndNotify(dog, checklist, dateKey) {
  if (getPermission() !== "granted") return;
  const nowLabel = getNowLabel();
  const notified = readNotifiedSet(dateKey);

  for (const item of checklist) {
    if (item.completed) continue;
    for (const time of item.suggestedTimes || []) {
      if (time === nowLabel && !notified.includes(`${item.id}-${time}`)) {
        markNotified(dateKey, item.id, time);
        const { title, body } = checklistMessage(dog, item);
        fireNotification(title, body);
      }
    }
  }
}

// 사용자가 등록한 커스텀 일정(알람)의 시각이 되면 알림을 띄운다. 소리는 기기 알림음 설정을 따른다.
export function checkCustomAlarms(dog, schedules, dateKey) {
  const nowLabel = getNowLabel();
  const notified = readNotifiedSet(dateKey);

  for (const alarm of schedules || []) {
    if (!alarm.enabled || (alarm.date && alarm.date !== dateKey)) continue;
    const id = `alarm-${alarm.id}`;
    if (alarm.time === nowLabel && !notified.includes(`${id}-${alarm.time}`)) {
      markNotified(dateKey, id, alarm.time);
      navigator.vibrate?.(VIBRATE);
      if (getPermission() === "granted") {
        const { title, body } = customAlarmMessage(dog, alarm);
        fireNotification(title, body);
      }
    }
  }
}

// 약 먹일 시각이 되면 알림(앱이 켜져 있을 때). 이미 기록(먹임·건너뜀)한 복용 건은 알리지 않는다.
export function checkMedAlarms(dog, dateKey) {
  if (getPermission() !== "granted") return;
  const nowLabel = getNowLabel();
  const notified = readNotifiedSet(dateKey);
  for (const dose of getDosesForDate(dog.id, dateKey)) {
    if (!dose.med.remind || dose.time !== nowLabel || dose.record?.status === "done" || dose.record?.status === "skipped") continue;
    if (notified.includes(`med-${dose.key}-${dose.time}`)) continue;
    markNotified(dateKey, `med-${dose.key}`, dose.time);
    const { title, body } = medMessage(dog, dose.med);
    fireNotification(title, body, medUrl(dog.id, dose.key));
  }
}

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64Safe);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function isPushSupported() {
  return typeof window !== "undefined" && !isNative() && "serviceWorker" in navigator && "PushManager" in window; // 스토어 앱 푸시는 APNs·FCM으로 따로
}

export async function getPushSubscription() {
  if (!isPushSupported()) return null;
  // 서비스워커가 아직 등록 안 됐으면 ready는 영원히 기다리므로, 있는 등록만 확인한다
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

// 브라우저가 꺼져 있어도 울리는 알림을 받으려면: 알림 권한 허용 + 이 구독 과정을 거쳐야 한다.
// 구독 정보를 서버에 보내두면, 서버가 그 기기로 직접 푸시를 보낼 수 있게 된다.
// 서버에 이 기기의 구독 + 매일 울릴 알람 목록을 보낸다. 서버가 그 시각에 푸시를 쏜다.
// text/plain으로 보내 CORS 사전요청(preflight)을 피한다 — sendBeacon은 text/plain만 교차 출처로 보낼 수 있다.
// 로그인했으면 토큰도 같이 보낸다 → 서버가 Supabase에서 이 사람이 어느 강아지의 가족인지 확인하고, 가족이 만든 알람도 이 기기로 보낸다
// 앱을 닫는 순간(beacon)엔 비동기 세션 조회가 끝나기 전에 페이지가 멈출 수 있어, 저장소에 있는 토큰을 바로 읽는다
function cachedAccessToken() {
  try {
    const ref = new URL(import.meta.env?.VITE_SUPABASE_URL || "").hostname.split(".")[0];
    const raw = ref && localStorage.getItem(`sb-${ref}-auth-token`);
    return raw ? JSON.parse(raw)?.access_token : undefined;
  } catch { return undefined; }
}
async function postSubscription(subscription, alarms, { beacon = false } = {}) {
  const accessToken = !supabase ? undefined : beacon ? cachedAccessToken() : (await supabase.auth.getSession().catch(() => null))?.data?.session?.access_token;
  // petIds: 이 기기에 있는 강아지 — 알람을 다 지운 강아지도 서버 공유 목록이 비워지도록
  const body = JSON.stringify({ subscription, alarms, petIds: getDogs().map((d) => d.id), accessToken, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const url = `${API_BASE}/api/push/subscribe`;
  // 앱을 닫는 순간엔 일반 fetch가 끊길 수 있어 sendBeacon을 쓴다(사파리는 fetch keepalive가 "Load failed"로 실패).
  if (beacon && navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) return;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body });
  if (!res.ok) throw new Error("서버에 구독 정보를 등록하지 못했어요.");
}

// 모든 강아지의 매일 알람(케어 권장 시각 + 사료 불리기 30분 전 + 사용자 알람)을 서버용 목록으로 만든다.
// 알람마다 petId(강아지 id)를 붙인다 — 서버가 같은 강아지의 가족 기기 모두에 보낼 수 있게.
// ponytail: 완료 체크 여부는 무시하고 매일 보낸다 — 서버는 체크 상태를 모른다.
// 하루 체크 알림 문구: 하루 한 번은 그대로, 말만 날마다 바꾼다(같은 말은 반복할수록 효과가 준다 — 듀오링고). 알림은 미리 예약되니 그날 가서 틀릴 수 있는
// 숫자·사실은 넣지 않고, 건강 얘기도 넣지 않는다(애플 심사 4.5.4). 호칭 없음. 여러 마리면 "우리" 문장만
export const CHECK_LINES = [
  "오늘 나 어땠어? 10초만 들려줘", "저녁이야. 내 하루 물어봐 줘", "내 수첩 한 줄만 채워 줘", "도장 찍을 시간이야",
  "오늘 하루도 같이 적어 볼까?", "나 여기서 기다리고 있어", "한 번만 눌러 주면 돼", "오늘 내 얘기 들어 줄 시간 있어?",
  "자기 전에 나 한 번만 봐 줘", "오늘도 발도장 하나 찍자", "내 하루, 궁금하지 않아?", "잠깐이면 돼. 오늘은 어땠는지 알려 줘",
  "수첩 펴 놨어. 오늘 것만 적자", "오늘도 나 챙겨 줄 거지?", "하루 끝에 나랑 10초만", "오늘 우리 어땠는지 남겨 두자",
];
export const CHECK_LINES_MANY = ["오늘 우리 어땠어? 10초만 들려줘", "우리 수첩 한 줄씩만 채워 줘", "도장 찍을 시간이야", "오늘 우리 어땠는지 남겨 두자", "하루 끝에 우리랑 10초만", "오늘도 발도장 하나씩 찍자"];
export const dayIndex = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
export const pickByDate = (list, date) => list[dayIndex(date) % list.length];
function checkBodies(many, extra) {
  const rotate = (many ? CHECK_LINES_MANY : CHECK_LINES).map((t) => (extra ? `${extra}\n${t}` : t));
  return { body: pickByDate(rotate, todayKey()), rotate };
}

export function buildPushAlarms() {
  const all = [];
  const prefs = getNotifPrefs();
  for (const dog of getDogs()) {
    const alarms = [];
    // 밥 시간(사료 계산기 시각) — 나가 있는 동안에도 원래 시각에 울린다(사용자 결정 2026-10-27)
    for (const item of mealChecklist(dog, todayKey())) for (const time of item.suggestedTimes) alarms.push({ cat: "meal", time, ...checklistMessage(dog, item) });
    // 시기가 바뀌는 날 아침(11/15): "이제 사춘기예요" — 케어 탭 월령별 가이드로
    const change = nextStageChange(dog);
    if (change) alarms.push({ cat: "care", time: "09:00", title: `🌱 ${dog.name}, 이제 ${change.name}`, body: `${change.tip} 케어 탭에서 지금 챙길 것을 봐요.`, url: "/?tab=care", onlyDate: change.date });
    // 주간 리포트: 일요일 밤
    alarms.push({ cat: "report", time: REPORT_TIME, title: `📊 ${dog.name}의 이번 주`, body: "지난 7일 기록을 모아 봤어요. 눌러서 확인해 보세요.", url: `/?report=1&dog=${encodeURIComponent(dog.id)}`, days: [REPORT_DAY] });
    // 사료 떨어짐 예고: 떨어지기 5일 전·1일 전 점심
    const stock = getFoodStock(dog);
    if (stock) {
      for (const before of [5, 1]) {
        const date = toDateKey(addDays(new Date(`${stock.runOut}T00:00:00`), -before));
        if (date >= todayKey()) alarms.push({ cat: "food", time: "12:30", title: `🍚 ${dog.name} 사료`, body: before === 1 ? "사료가 내일쯤 떨어져요. 남은 양을 확인해 주세요." : `사료가 ${before}일쯤 남았어요. 점심시간에 주문해 둘까요?`, onlyDate: date });
      }
    }
    const soakNeeded = getSoakGuidance(calculateAge(dog.birthDate).ageInWeeks).needed === true;
    for (const time of getFeedingSettings(dog.id).times) alarms.push({ cat: "meal", time: minutesBefore(time, 30), ...soakMessage(dog, soakNeeded) });
    for (const alarm of getCustomSchedules(dog.id)) {
      // 하루만 울리는 알람은 그날만(onlyDate) — 지난 날짜 알람은 보내지 않는다
      if (alarm.enabled && !(alarm.date && alarm.date < todayKey())) alarms.push({ cat: "custom", time: alarm.time, ...customAlarmMessage(dog, alarm), onlyDate: alarm.date });
    }
    // 이상 신호: 하루 1번 저녁 7시에 모아서. 잠금화면엔 증상을 쓰지 않는다(자세한 건 앱 안에서)
    // 같은 신호는 한 번 알린 뒤 3일 쉬고, 신호가 없어지면(평소가 이어지면) 풀린다 — 알림 피로 막기(제안 분석 11/7)
    const vetSig = getSignals(dog).filter((x) => x.level === "vet").map((x) => x.id).sort().join(",");
    if (vetSig && cooled(dog.id, `signal:${vetSig}`, 3, "signal")) alarms.push({ cat: "signal", time: "19:00", onlyDate: todayKey(), title: `🐾 ${dog.name} 기록에서 확인할 게 있어요`, body: "눌러서 오늘 요약을 확인해 보세요.", url: "/?checkin=1" });
    if (!vetSig) uncool(dog.id, "signal");
    // 몸무게: 마지막으로 잰 지 30일이 지나면 한 달에 한 번(일주일 쉬고) — 몸무게 변화 신호가 작동하려면 쌓여야 해서
    const lastW = getWeightRecords(dog.id).map((w) => w.measuredAt.slice(0, 10)).sort().at(-1);
    if (lastW && lastW < toDateKey(addDays(new Date(), -30)) && cooled(dog.id, "weight", 7)) alarms.push({ cat: "care", time: "10:00", onlyDate: todayKey(), title: `⚖️ ${dog.name} 몸무게 잴 때예요`, body: "한 달에 한 번 재 두면 병원에서 변화를 바로 보여 줄 수 있어요." });
    // 병원 가기 전날 저녁 8시: "보여 줄 기록 한 장" / 다녀온 뒤(예약 2시간 뒤, 시각 없으면 오후 3시): "영수증 사진 한 장이면 정리"
    // 잠금화면에 보이므로 병명·증상·일정 제목은 넣지 않는다(Apple HIG — ../자료용/자료/2026-11-07-2단계-병원루프-조사.md ②)
    const seenVisit = new Set();
    for (const o of getOccurrences(dog.id, todayKey(), toDateKey(addDays(new Date(), 30)))) {
      if (!o.isStart || !isVisitEvent(o.event) || seenVisit.has(o.date)) continue;
      seenVisit.add(o.date);
      const eve = toDateKey(addDays(new Date(`${o.date}T00:00:00`), -1));
      if (eve >= todayKey()) alarms.push({ cat: "visit", time: "20:00", onlyDate: eve, title: `🏥 내일 ${dog.name} 병원 가는 날이에요`, body: "보여 줄 기록 한 장을 준비해 뒀어요. 물어볼 것도 적어 두세요.", url: `/?vet=1&dog=${encodeURIComponent(dog.id)}` });
      // 예약 2시간 뒤(늦어도 밤 9시 반 — 조용한 시간 전), 시각이 없으면 오후 3시, 밤 9시 이후 예약이면 다음 날 아침 9시
      const late = o.event.time && o.event.time >= "21:00";
      const after = late ? "09:00" : o.event.time ? (minutesBefore(o.event.time, -120) > "21:30" || minutesBefore(o.event.time, -120) < o.event.time ? "21:30" : minutesBefore(o.event.time, -120)) : "15:00";
      const afterDate = late ? toDateKey(addDays(new Date(`${o.date}T00:00:00`), 1)) : o.date;
      alarms.push({ cat: "visit", time: after, onlyDate: afterDate, title: `🩺 ${dog.name} 병원 다녀오셨나요?`, body: "영수증 사진 한 장이면 진료 기록을 정리해 드려요.", url: `/?vetdoc=1&dog=${encodeURIComponent(dog.id)}` });
    }
    // 약: 서버가 기간(from~until)·요일(days)을 보고 울린다. 오늘 이미 기록한 복용 건은 오늘만 건너뛴다.
    const today = todayKey();
    const recordedToday = new Set(getDosesForDate(dog.id, today).filter((d) => d.record && d.record.status !== "none").map((d) => `${d.med.id}|${d.time}`));
    for (const med of getMeds(dog.id)) {
      // 약이 끝나기 이틀 전 저녁: 다시 병원에 가야 하는지 확인(제안 분석 11/7)
      if (med.endDate && med.endDate >= today) {
        const before = toDateKey(addDays(new Date(`${med.endDate}T00:00:00`), -2));
        if (before >= today) alarms.push({ cat: "med", time: "19:00", onlyDate: before, title: `💊 ${dog.name} 약이 이틀 뒤 끝나요`, body: "다시 진료가 필요한지, 약을 더 받아야 하는지 확인해 보세요." });
      }
      if (!med.remind || (med.endDate && med.endDate < today)) continue;
      for (const time of med.times || []) {
        alarms.push({
          cat: "med",
          time,
          ...medMessage(dog, med),
          url: medUrl(dog.id, `${med.seriesId}|{date}|${time}`), // {date}는 서버가 울리는 날짜로 바꾼다
          from: med.startDate,
          until: med.endDate || undefined,
          days: med.days?.length ? med.days : undefined,
          skipDate: recordedToday.has(`${med.id}|${time}`) ? today : undefined,
        });
      }
    }
    // 거르기는 서버가 기기마다(가족이 같은 강아지 알람 목록을 같이 써서, 한 사람의 설정이 가족 모두에게 번지지 않게)
    all.push(...alarms.map((a) => ({ ...a, petId: dog.id })));
  }
  // 저녁 체크인(평소 들어오는 시각 30분 뒤, 나가는 요일만). 사람 기준 알람이라 petId 없이 — 가족 기기로 퍼지지 않게
  const dogs = getDogs();
  const plan = checkAlarmPlan();
  if (plan && dogs.length) {
    const who = dogs.length > 1 ? "우리 아이들" : dogs[0].name;
    all.push({
      time: plan.time,
      title: `🐾 ${who}`,
      // 문구는 날마다 다른 말로(11/27): rotate에서 날짜 순서대로 하나 — 폰 예약(localNotify)·서버 푸시가 같은 규칙으로 고른다. body는 rotate를 모르는 옛 서버용
      // 퍼피 100일 과제가 남았으면 같은 알림에 한 줄만(알림 수는 늘리지 않음, 했으면 안 붙음)
      ...checkBodies(dogs.length > 1, puppyAlarmLine(dogs)),
      // 아픈 날 3·7일째(12/11): 그날만 "꼭 알려 줘"(미리 예약되니 "물어볼 게 있어" 같은 약속은 안 함 — 그새 나으면 거짓말) — 건강 얘기·사실은 넣지 않음(애플 4.5.4, 미리 예약돼 틀릴 수 있음)
      special: Object.fromEntries(Object.keys(sickAlarmDates(dogs.map((d) => d.id), todayKey())).map((d) => [d, dogs.length > 1 ? "오늘은 우리 어땠는지 꼭 알려 줘. 10초면 돼" : "오늘은 나 어땠는지 꼭 알려 줘. 10초면 돼"])),
      url: "/?checkin=1",
      days: plan.days,
      skipDate: dogs.every((d) => checkedInToday(d.id)) ? todayKey() : undefined,
    });
  }
  all.push({ prefs }); // 이 기기의 알림 종류·조용한 시간(서버 alarmsForDevice가 읽는다)
  return all;
}

// 푸시가 켜진 기기라면 최신 알람 목록을 서버에 다시 보낸다(앱 열 때/닫을 때 호출).
// 알림 권한은 한 번 허용하면 유지되는데, 기기 구독은 만료되거나(아이폰이 정리) 권한만 켜고 구독은 안 한 경우가 있다.
// 그때는 묻지 않고 다시 구독해서, 사용자가 다시 켜지 않아도 알람이 계속 오게 한다.
let resubscribing = null;
export async function syncPushAlarms({ beacon = false } = {}) {
  if (isNative()) {
    // 스토어 앱: 서버에 보내는 대신 같은 목록을 휴대폰에 예약한다
    try { return await scheduleLocal(buildPushAlarms()); } catch (e) { console.error("[notifications] 예약 알림 실패:", e?.message); return; }
  }
  const subscription = await getPushSubscription().catch(() => null);
  if (subscription) {
    let alarms;
    try { alarms = buildPushAlarms(); } catch (e) { console.error("[notifications] 알람 목록 만들기 실패:", e?.message); return; } // 강아지 하나의 깨진 자료가 전체 알람을 막지 않게
    return postSubscription(subscription, alarms, { beacon }).catch(() => {});
  }
  if (beacon || getPermission() !== "granted" || !isPushSupported()) return;
  resubscribing ||= subscribeToPush().catch(() => {}).finally(() => (resubscribing = null));
  return resubscribing;
}

// 어느 단계에서 실패했는지 오류 문구에 붙인다. 정해진 시간이 넘으면 멈춘 걸로 보고 실패 처리(버튼이 "켜는 중"에 갇히지 않게).
async function step(label, fn, ms = 15000) {
  try {
    return await Promise.race([fn(), new Promise((_, reject) => setTimeout(() => reject(new Error("응답이 없어요")), ms))]);
  } catch (err) {
    throw new Error(`${label} 실패: ${err.message}`);
  }
}

export async function subscribeToPush() {
  if (!isPushSupported()) throw new Error("이 브라우저는 푸시 알림을 지원하지 않아요.");

  const permission = await requestPermission();
  if (permission !== "granted") throw new Error("알림 권한을 허용해야 켤 수 있어요.");

  // 공개키는 서버에서 받아온다 — 프론트 빌드 환경변수에 따로 넣으면 서버 키와 어긋나기 쉽다.
  const { publicKey } = await step("공개키 받기", () => fetch(`${API_BASE}/api/push/public-key`).then((r) => r.json()), 60000); // 무료 서버가 잠들어 있으면 깨는 데 최대 1분
  if (!publicKey) throw new Error("서버에 VAPID 공개키가 설정되지 않았어요.");

  // 온보딩처럼 서비스워커를 아직 등록하기 전에도 켤 수 있게 여기서 등록부터 한다(안 하면 ready가 끝나지 않음)
  await registerServiceWorker();
  const registration = await step("서비스워커 준비", () => navigator.serviceWorker.ready);
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await step("기기 등록", () =>
      registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })
    );
  }

  await step("서버에 알람 등록", () => postSubscription(subscription, buildPushAlarms()));
  return subscription;
}

// 이 기기로 서버가 바로 테스트 알림을 보낸다.
export async function sendTestPush() {
  const subscription = await getPushSubscription();
  if (!subscription) throw new Error("이 기기는 아직 푸시 알림이 꺼져 있어요. 먼저 '알림 켜기'를 눌러 주세요.");
  const res = await fetch(`${API_BASE}/api/push/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subscription }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "알림을 보내지 못했어요.");
  return data;
}

// 사용자가 정한 급여 시각 30분 전에 "사료 불리기" 알림을 보낸다.
export function checkFeedingSoakReminders(dog, feedingTimes, soakNeeded, dateKey) {
  if (getPermission() !== "granted") return;
  const nowLabel = getNowLabel();
  const notified = readNotifiedSet(dateKey);

  for (const time of feedingTimes || []) {
    const soakAt = minutesBefore(time, 30);
    const id = `feed-soak-${time}`;
    if (soakAt === nowLabel && !notified.includes(`${id}-${soakAt}`)) {
      markNotified(dateKey, id, soakAt);
      const { title, body } = soakMessage(dog, soakNeeded);
      fireNotification(title, body);
    }
  }
}

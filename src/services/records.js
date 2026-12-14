import { readJSON, writeJSON } from "./storage";
import { josa } from "../utils/text";
import { addDays, toDateKey, todayKey, pad2 } from "../utils/date";
import { getWeightRecords } from "./weightLog";
import { getDoseRecords } from "./medications";
import { addEvent, deleteEvent, getEventsForDate } from "./calendarEvents";
import { addCustomSchedule, deleteCustomSchedule } from "./customSchedules";
import { VITAL, fmtValue } from "../data/vitals";
import { trackAct } from "./analytics";

// 통합 기록 — 강아지별 건강·병원·일상·성장 기록. 체중과 복약은 이미 있는 저장소(weightLog, medications)를
// 그대로 쓰고, 타임라인에서만 합쳐 보여 준다(같은 기록을 두 군데 저장하지 않음).
// Record = { id, dogId, type, at(로컬 "YYYY-MM-DDTHH:MM" — 체중 기록처럼 시간대 변환 없이 저장), createdAt, updatedAt,
//            data{종류별 항목}, memo, photos[dataURL], links?{ eventDate, eventId, alarmId } }
const KEY = "dogcare-records-v1";

export const LEVELS = ["평소보다 적음", "평소", "평소보다 많음"];
// 식사 기록 하나에 사료 종류·먹은 양(g)까지(11/9 컴플레인: 건강 수치 건식·습식 칸과 이중 기록 → 식사로 합침)
export const FOOD_TYPES = ["건식", "습식", "화식·생식"]; // 예전(11/9 낮) 기록 읽기용
// 밥·물(11/10): 한 번에 한 종류씩 — 건식 g, 습식 g, 물 ml. 식욕·마신 느낌은 LEVELS. 예전 식사 기록(foodType·grams·appetite·water)과 예전 건강 수치(dry·wet·water)도 같이 읽는다
export const MEAL_KINDS = [
  { id: "dry", label: "건식", unit: "g", max: 3000, quick: [20, 40, 60, 80, 100], ico: "bowl" },
  { id: "wet", label: "습식", unit: "g", max: 3000, quick: [50, 80, 100, 150], ico: "droplets" },
  { id: "water", label: "물", unit: "ml", max: 5000, quick: [50, 100, 150, 200, 300], ico: "droplet" },
];
export const MEAL_KIND = Object.fromEntries(MEAL_KINDS.map((k) => [k.id, k]));
export const TYPES = {
  weight: { label: "체중", icon: "⚖️", ico: "scales", tone: "blue" },
  symptom: { label: "증상", icon: "🤒", ico: "bandaid", tone: "blue" },
  meal: { label: "밥·물", icon: "🍚", ico: "bowl", tone: "rose" }, // 11/10: 식사 + 음수량 한 종류(건식·습식·물)
  potty: { label: "배변·배뇨", icon: "💩", ico: "toilet", tone: "teal" },
  med: { label: "복약", icon: "💊", ico: "pill", tone: "teal" },
  vet: { label: "병원 진료", icon: "🏥", ico: "stethoscope", tone: "blue" },
  condition: { label: "컨디션", icon: "🌙", ico: "smiley", tone: "violet" },
  daily: { label: "일상", pick: "일상·컨디션", icon: "🦮", ico: "sun", tone: "violet" }, // 11/10: 새 기록 타일은 컨디션과 한 칸(8개), 기록 종류는 그대로 둘
  life: { label: "추억 기록", icon: "🎉", ico: "star", tone: "rose" },
  media: { label: "성장 추억", icon: "📷", ico: "camera", tone: "rose" },
  vital: { label: "건강 수치", icon: "📈", ico: "chartLine", tone: "blue" },
};
// tone: 아이콘 색(blue=대표 소프트블루·몸 상태, teal=물·약, violet=산책·활동, rose=식사·추억) — index.css .tone-*
// 새 기록 추가에서 고르는 순서
export const ADD_ORDER = ["weight", "meal", "potty", "symptom", "vital", "med", "vet", "media", "daily"]; // 11/10: 밥·물을 앞으로, 수치(호흡·체온 등)는 기록 창에서만 적는다 // 성장 추억(media)은 갤러리로 연다 — 예전 '성장·추억'(life) 기록은 목록·필터에만(11/7)
// 전체 기록 필터에 쓰는 종류(건강 수치는 프로필의 수치 칸에서 적는다)
export const FILTER_ORDER = [...ADD_ORDER, "condition", "life"]; // vital은 ADD_ORDER에 이미 있음(중복 key, 11/21)

export const SYMPTOM_KINDS = ["구토", "설사", "기침", "식욕 없음", "기운 없음", "절뚝거림", "가려움·긁음", "눈 이상", "귀 이상", "피부 이상", "숨이 가쁨", "떨림", "물 많이 마심", "기타"];
export const REPEAT = ["처음", "가끔", "자주", "계속"];
export const STOOL = ["정상", "무름", "설사", "딱딱함", "피 섞임", "안 봄"];
export const URINE = ["정상", "잦음", "적음", "색 이상", "실수", "안 봄"];
// 변 체크(보호자가 직접 고름): 모양 점수 1~7(1 아주 딱딱 … 7 물 같음), 색, 보이는 것
export const STOOL_COLORS = ["갈색", "노란색", "초록색", "검은색", "붉은색", "회색·흰색"];
export const STOOL_SIGNS = ["피", "점액", "이물질·기생충 의심"];
// 점수 → 대변 칸 기본값(보호자가 바꿀 수 있음)
export const stoolFromScore = (n) => (n === 1 ? "딱딱함" : n <= 3 ? "정상" : n <= 5 ? "무름" : "설사");
// 컨디션 체크: 여섯 가지를 평소와 비교
export const CHECK_ITEMS = [
  { key: "energy", label: "기운" },
  { key: "appetite", label: "식욕" },
  { key: "gait", label: "걸음걸이" },
  { key: "breathing", label: "숨쉬기" },
  { key: "vomitCough", label: "구토·기침" },
  { key: "behavior", label: "평소와 다른 행동" },
];
export const CHECK_LEVELS = ["평소 같음", "조금 다름", "많이 다름"];

// 변 체크 한 줄: "점수 5/7 · 노란색 · 점액"
export const stoolCheckText = (d) => [d.stoolScore && `점수 ${d.stoolScore}/7`, d.stoolColor, ...(d.stoolSigns || [])].filter(Boolean).join(" · ");
// 컨디션 체크 한 줄: 다른 항목만("숨쉬기 많이 다름"), 다 같으면 "체크 6가지 평소 같음"
export function checkText(check) {
  const done = CHECK_ITEMS.filter((i) => check?.[i.key]);
  if (!done.length) return "";
  const diff = done.filter((i) => check[i.key] !== "평소 같음").map((i) => `${i.label} ${check[i.key]}`);
  return diff.length ? diff.join(" · ") : `체크 ${done.length}가지 평소 같음`;
}

export const DAILY_KINDS = ["산책", "간식", "미용·목욕", "양치", "놀이", "기타"];
export const LIFE_KINDS = ["예방접종", "질환·수술", "기념일", "특별한 일", "추억"];

// 번호 끝 8자리 무작위(11/8: 예전 0~9999는 같은 순간 여러 개를 만들면 겹쳐 덮어쓸 수 있었음)
const newId = () => `rec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
export const localNow = () => {
  const d = new Date();
  return `${toDateKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
export const newRecordId = newId;

function readAll() {
  return readJSON(KEY, {});
}

export function getRecords(dogId) {
  return readAll()[dogId] || [];
}

// 저장 전 검사 — 문구는 화면에 그대로 보여 준다. 문제가 없으면 null.
// 달력에서 고른 날짜로 새 기록 시각 — 오늘이면 지금, 지난날이면 그날 지금 시각
export const dateAt = (date, now = localNow()) => (!date || date >= now.slice(0, 10) ? now : `${date}T${now.slice(11, 16)}`);

export function validateRecord(r, now = localNow()) {
  if (!TYPES[r.type] || r.type === "med") return "기록 종류를 골라 주세요.";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.at || "") || Number.isNaN(new Date(r.at).getTime())) return "날짜와 시각을 확인해 주세요.";
  if (r.at > now) return "아직 오지 않은 시각으로는 기록할 수 없어요.";
  const d = r.data || {};
  if (r.type === "weight") {
    const w = Number(d.weightKg);
    if (!(w > 0 && w < 120)) return "체중을 0.1~120kg 사이로 적어 주세요.";
  }
  if (r.type === "vital") {
    const def = VITAL[d.metric];
    const v = Number(d.value);
    if (!def || def.external) return "어떤 수치인지 골라 주세요.";
    if (!(v >= def.min && v <= def.max)) return `${josa(def.label, "은", "는")} ${def.min}~${def.max}${def.unit} 사이로 적어 주세요.`;
  }
  if (r.type === "meal" && d.kind) {
    const k = MEAL_KIND[d.kind];
    if (!k) return "건식·습식·물 중 하나를 골라 주세요.";
    if (!(Number(d.amount) >= 1 && Number(d.amount) <= k.max)) return `${k.label} 양을 1~${k.max.toLocaleString("ko-KR")}${k.unit} 사이로 적어 주세요.`;
  }
  if (r.type === "meal" && d.grams && !(Number(d.grams) >= 1 && Number(d.grams) <= 3000)) return "먹은 양을 1~3000g 사이로 적어 주세요.";
  if (r.type === "meal" && d.foodType?.some((x) => !FOOD_TYPES.includes(x))) return "사료 종류를 다시 골라 주세요.";
  if (r.type === "symptom" && !d.kinds?.length) return "증상을 하나 이상 골라 주세요.";
  if (r.type === "vet" && !d.reason?.trim()) return "진료 사유를 적어 주세요.";
  if (r.type === "vet" && d.nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.nextDate)) return "다음 진료 날짜를 확인해 주세요.";
  if (r.type === "life" && !d.kind) return "어떤 기록인지 골라 주세요.";
  if (r.type === "media" && !r.photos?.length) return "사진을 한 장 이상 넣어 주세요.";
  if (r.type === "daily" && !d.kind && !r.memo?.trim()) return "무엇을 했는지 고르거나 메모를 적어 주세요.";
  if (d.stoolScore != null && !(Number.isInteger(d.stoolScore) && d.stoolScore >= 1 && d.stoolScore <= 7)) return "변 모양 점수를 다시 골라 주세요.";
  if (d.stoolColor && !STOOL_COLORS.includes(d.stoolColor)) return "변 색을 다시 골라 주세요.";
  if (d.check && Object.entries(d.check).some(([k, v]) => !CHECK_ITEMS.some((i) => i.key === k) || !CHECK_LEVELS.includes(v))) return "컨디션 체크를 다시 골라 주세요.";
  // flags(앱 안내 문구)·videoTaken만 있는 건 적은 내용으로 치지 않는다
  const hasAny =
    Object.entries(d).some(([k, v]) => k !== "flags" && k !== "videoTaken" && (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : v)) ||
    r.memo?.trim() ||
    r.photos?.length;
  if (!hasAny) return "적은 내용이 없어요.";
  return null;
}

// 같은 id면 덮어쓴다 — 저장 버튼을 두 번 눌러도 기록은 하나. 실패하면 Error(사용자용 문구).
export function saveRecord(dogId, input) {
  const all = readAll();
  const list = all[dogId] || [];
  const idx = list.findIndex((r) => r.id === input.id);
  const nowIso = new Date().toISOString();
  const record = { ...(idx >= 0 ? list[idx] : { createdAt: nowIso }), ...input, dogId, updatedAt: nowIso };
  all[dogId] = idx >= 0 ? list.map((r, i) => (i === idx ? record : r)) : [...list, record];
  if (!writeJSON(KEY, all)) throw new Error("저장 공간이 부족해서 저장하지 못했어요. 사진을 줄이거나 빼고 다시 저장해 주세요.");
  if (idx < 0) trackAct("record"); // 12/14: 새 기록은 어디서 만들든(하루 체크·말로 기록·기록 창) 한 곳에서 센다 — 예전엔 기록 창 [저장]만 세서 첫날 기록이 늘 0
  return record;
}

export function deleteRecord(dogId, id) {
  const all = readAll();
  const rec = (all[dogId] || []).find((r) => r.id === id);
  if (!rec) return;
  all[dogId] = all[dogId].filter((r) => r.id !== id);
  if (!writeJSON(KEY, all)) throw new Error("삭제하지 못했어요. 다시 시도해 주세요.");
  unlinkSchedule(dogId, rec);
}

// 다음 진료·접종 날짜가 있는 기록 → 일정표에 일정 하나(+원하면 그날 아침 알람). 기록을 고치면 일정을 옮기고, 지우면 같이 지운다.
// 일정표에서 사용자가 그 일정을 먼저 지웠으면 다시 만들지 않는다(eventId가 사라진 걸로 판단).
export function syncSchedule(dogId, rec, { title, date, alarm, kind }) {
  const old = rec.links || {};
  const sameDate = old.eventDate === date;
  const eventAlive = old.eventId && getEventsForDate(dogId, old.eventDate).some((e) => e.id === old.eventId);
  let links = { ...old };
  if (old.eventId && (!sameDate || !date)) {
    deleteEvent(dogId, old.eventDate, old.eventId);
    links = {};
  }
  if (old.alarmId && (!sameDate || !date || !alarm)) {
    deleteCustomSchedule(dogId, old.alarmId);
    delete links.alarmId;
  }
  if (date && date >= todayKey()) {
    if (!sameDate || !old.eventId) links = { ...links, eventDate: date, eventId: addEvent(dogId, date, title, "#3f8fe0", kind).id };
    else if (!eventAlive) links = { ...links, eventId: null };
    if (alarm && !links.alarmId) links.alarmId = addCustomSchedule(dogId, { title, time: "09:00", date }).id;
  }
  return links;
}

function unlinkSchedule(dogId, rec) {
  if (rec.links?.eventId) deleteEvent(dogId, rec.links.eventDate, rec.links.eventId);
  if (rec.links?.alarmId) deleteCustomSchedule(dogId, rec.links.alarmId);
}

// 기록 한 줄 요약(타임라인·최근 기록·리포트에 같이 쓴다)
export function summarize(rec) {
  const d = rec.data || {};
  const parts = [];
  switch (rec.type) {
    case "weight":
      parts.push(`${d.weightKg}kg`);
      break;
    case "med":
      parts.push(`${d.name} ${d.dose} ${d.status === "done" ? `먹임(${d.doneAt?.slice(11, 16)})` : "건너뜀"}`, `예정 ${d.time}`);
      break;
    case "symptom":
      parts.push((d.kinds || []).join(", "), d.repeat && d.repeat !== "처음" ? d.repeat : "", d.since ? `${md(d.since)}부터` : "", d.observed);
      break;
    case "meal":
      if (d.kind && MEAL_KIND[d.kind]) parts.push(`${MEAL_KIND[d.kind].label} ${Number(d.amount) > 0 ? `${Number(d.amount).toLocaleString("ko-KR")}${MEAL_KIND[d.kind].unit}` : ""}`.trim(), d.kind === "water" ? d.water && `마신 느낌 ${d.water}` : d.appetite && `식욕 ${d.appetite}`, d.food, d.treats && `간식 ${d.treats}`);
      else parts.push(d.foodType?.join("·"), Number(d.grams) > 0 && `${d.grams}g`, d.appetite && `식욕 ${d.appetite}`, d.water && `물 ${d.water}`, d.food, d.amount, d.treats && `간식 ${d.treats}`);
      break;
    case "potty":
      parts.push(d.stool && `대변 ${d.stool}`, stoolCheckText(d), d.urine && `소변 ${d.urine}`, d.photoFlags?.length && `⚠ ${d.photoFlags.join(", ")}`, d.photoNote && "📷 사진 확인");
      break;
    case "vet":
      parts.push(d.hospital, d.reason, Number(d.cost) > 0 && `진료비 ${Number(d.cost).toLocaleString("ko-KR")}원`, d.nextDate && `다음 진료 ${md(d.nextDate)}`);
      break;
    case "condition":
      parts.push(d.activity && `활동 ${d.activity}`, d.sleep && `수면 ${d.sleep}`, checkText(d.check), d.videoTaken && "영상 찍어 둠", d.body, d.oral);
      break;
    case "daily":
      parts.push(d.kind, d.minutes && `${d.minutes}분`, d.activity && `활동 ${d.activity}`);
      break;
    case "life":
      parts.push(d.kind, d.title, d.nextDate && `다음 ${md(d.nextDate)}`);
      break;
    case "media":
      parts.push(`사진 ${rec.photos?.length || 0}장`);
      break;
    case "vital":
      if (d.parts) {
        for (const p of d.parts) parts.push(`${VITAL[p.metric]?.label} ${fmtValue(p.metric, p.value)}${VITAL[p.metric]?.unit}${p.count > 1 ? `(${p.count}번)` : ""}`);
        break;
      }
      parts.push(`${VITAL[d.metric]?.label} ${fmtValue(d.metric, d.value)}${VITAL[d.metric]?.unit}`);
      break;
  }
  if (rec.memo) parts.push(rec.memo);
  return parts.filter(Boolean).join(" · ");
}

export const md = (dateKey) => `${Number(dateKey.slice(5, 7))}/${Number(dateKey.slice(8, 10))}`;

// 타임라인 — 통합 기록 + 체중 기록 + 실제로 먹임/건너뜀을 누른 복용 기록. 각각 원래 저장소의 id를 그대로 쓴다.
export function getTimeline(dogId) {
  const weights = getWeightRecords(dogId).map((w) => ({
    id: w.id,
    type: "weight",
    source: "weight",
    at: w.measuredAt.slice(0, 16),
    data: { weightKg: w.weightKg },
    memo: w.note || "",
    photos: [],
  }));
  const doses = getDoseRecords(dogId).map((r) => ({
    id: r.key,
    type: "med",
    source: "med",
    at: r.status === "done" && r.doneAt ? r.doneAt.slice(0, 16) : `${r.date}T${r.time}`,
    data: { name: r.name, dose: r.dose, status: r.status, doneAt: r.doneAt, time: r.time },
    memo: "",
    photos: [],
  }));
  return [...getRecords(dogId).map((r) => ({ ...r, source: "record" })), ...weights, ...doses];
}

// 검색 대상: 종류 이름 + 요약 + 모든 입력 칸(검사 결과·수의사 설명처럼 요약에 안 나오는 칸까지)
const searchText = (r) => `${(TYPES[r.type] || TYPES.daily).label} ${summarize(r)} ${Object.values(r.data || {}).flat().join(" ")}`.toLowerCase();

// 필터: types(빈 배열=전체), days(0=전체), q(키워드), order("new"|"old") — 조건은 모두 AND로 묶는다.
// 프로필 건강 수치 칸에서 적은 먹은 양·산책은 종류가 "vital"이지만, 식사·산책 기록으로도 보이게 묶는다(같은 걸 두 번 적지 않게)
const VITAL_GROUP = { dry: "meal", wet: "meal", treat: "meal", water: "meal", walk: "daily" };
export const ofTypes = (r, types) => types.includes(r.type) || (r.type === "vital" && types.includes(VITAL_GROUP[r.data?.metric]));

// 식사·산책 목록에서는 그 수치 기록을 날짜별 한 줄(하루 합계)로 묶는다 — 끼니마다 줄이 늘어 중복처럼 보이지 않게(컴플레인 10/30).
// 끼니별 상세·고치기는 건강 수치 화면에서. "건강 수치" 필터를 고르면 묶지 않고 하나씩 보여 준다.
export function groupVitalDays(list, types = []) {
  if (!types.length || types.includes("vital")) return list;
  const days = new Map();
  const out = [];
  for (const r of list) {
    const g = r.type === "vital" && VITAL_GROUP[r.data?.metric];
    if (!g || !types.includes(g)) {
      out.push(r);
      continue;
    }
    const key = `${r.at.slice(0, 10)}-${g}`;
    let d = days.get(key);
    if (!d) {
      d = { id: `vday-${key}`, source: "vday", type: "vital", at: r.at, data: { group: g, parts: [], entries: [] }, memo: "", photos: [] };
      days.set(key, d);
      out.push(d);
    }
    d.data.entries.push({ at: r.at, metric: r.data.metric, value: Number(r.data.value) });
    const p = d.data.parts.find((x) => x.metric === r.data.metric);
    if (p) (p.value += Number(r.data.value)), p.count++;
    else d.data.parts.push({ metric: r.data.metric, value: Number(r.data.value), count: 1 });
  }
  const order = Object.keys(VITAL);
  for (const d of days.values()) {
    d.data.parts.sort((a, b) => order.indexOf(a.metric) - order.indexOf(b.metric));
    d.data.entries.sort((a, b) => a.at.localeCompare(b.at));
  }
  return out;
}

export function filterTimeline(items, { types = [], days = 0, q = "", order = "new" } = {}, today = todayKey()) {
  const from = days ? toDateKey(addDays(new Date(`${today}T00:00:00`), -(days - 1))) : "";
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = items.filter(
    (r) =>
      (!types.length || ofTypes(r, types)) &&
      (!from || r.at.slice(0, 10) >= from) &&
      words.every((w) => searchText(r).includes(w))
  );
  return list.sort((a, b) => (order === "old" ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
}

// 기간 안 단계형 기록(식욕·물·활동·수면)을 날짜순으로 — 기록이 없는 날은 만들지 않는다.
export function levelSeries(dogId, field, days, today = todayKey()) {
  const type = field === "appetite" || field === "water" ? "meal" : "condition";
  return filterTimeline(getRecords(dogId).filter((r) => r.data?.[field]), { types: [type], days, order: "old" }, today).map((r) => ({ at: r.at, value: r.data[field] }));
}

// 건강 수치 기록(종류별). 산책은 일상 기록의 산책 시간도 합친다(같은 걸 두 번 적지 않게).
// 반환: [{ id, at, value, memo, source }] 시간순
export function getVitalEntries(dogId, metric) {
  const recs = getRecords(dogId);
  const out = recs.filter((r) => r.type === "vital" && r.data?.metric === metric).map((r) => ({ id: r.id, at: r.at, value: Number(r.data.value), memo: r.memo || "", source: "vital" }));
  if (metric === "walk")
    for (const r of recs) if (r.type === "daily" && r.data?.kind === "산책" && Number(r.data.minutes) > 0) out.push({ id: r.id, at: r.at, value: Number(r.data.minutes), memo: r.memo || "", source: "daily" });
  // 건식·습식·물은 밥·물 기록(11/10)에서 — 예전 식사 기록의 g(건식으로, 습식만 골랐으면 습식)도 합친다
  if (metric === "dry" || metric === "wet" || metric === "water")
    for (const r of recs) {
      if (r.type !== "meal") continue;
      if (r.data?.kind === metric && Number(r.data.amount) > 0) out.push({ id: r.id, at: r.at, value: Number(r.data.amount), memo: r.memo || "", source: "meal" });
      else if (!r.data?.kind && Number(r.data?.grams) > 0 && metric !== "water") {
        const wetOnly = Array.isArray(r.data.foodType) && r.data.foodType.length > 0 && r.data.foodType.every((t) => t === "습식");
        if ((metric === "wet") === wetOnly) out.push({ id: r.id, at: r.at, value: Number(r.data.grams), memo: r.memo || "", source: "meal" });
      }
    }
  if (metric === "weight")
    for (const w of getWeightRecords(dogId)) out.push({ id: w.id, at: w.measuredAt.slice(0, 16), value: w.weightKg, memo: w.note || "", source: "weight" });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// 먹은 양(g) = 건식 + 습식(밥·물 기록·예전 식사 g·예전 건강 수치 칸) — 병원용 기록의 하루 평균에 쓴다. 반환: [{ at, value }] 시간순
export function getFoodGrams(dogId) {
  return [...getVitalEntries(dogId, "dry"), ...getVitalEntries(dogId, "wet")].map(({ at, value }) => ({ at, value })).sort((a, b) => a.at.localeCompare(b.at));
}

// 하루 밥·물 합계: { dry, wet, water }(없는 건 0) — 달력 그날 줄·목록 날짜 제목·변화 보기 그래프에 "통계로 합쳐" 보여 준다(11/10)
export function foodTotalsByDate(dogId) { // 기록을 한 번만 읽어 날짜별 합계 Map(달력·목록·90일 그래프가 날마다 다시 읽지 않게, 11/20)
  const map = new Map();
  for (const k of ["dry", "wet", "water"]) for (const e of getVitalEntries(dogId, k)) { const d = e.at.slice(0, 10); const t = map.get(d) || { dry: 0, wet: 0, water: 0 }; t[k] += e.value; map.set(d, t); }
  return map;
}
export function foodTotals(dogId, date) {
  return foodTotalsByDate(dogId).get(date) || { dry: 0, wet: 0, water: 0 };
}
export const foodTotalsText = (t) => [t.dry > 0 && `건식 ${Math.round(t.dry)}g`, t.wet > 0 && `습식 ${Math.round(t.wet)}g`, t.water > 0 && `물 ${Math.round(t.water)}ml`].filter(Boolean).join(" · ");

// 날짜별로 묶기: sum 수치는 하루 합계, point 수치는 그날 마지막 값. 기록 없는 날은 만들지 않는다.
export function vitalDaily(entries, kind) {
  const map = new Map();
  for (const e of entries) {
    const d = e.at.slice(0, 10);
    const cur = map.get(d);
    map.set(d, kind === "sum" ? { date: d, value: (cur?.value || 0) + e.value, count: (cur?.count || 0) + 1 } : { date: d, value: e.value, count: (cur?.count || 0) + 1 });
  }
  return [...map.values()];
}

// AI 참고 설명(변 사진·영상 확인)을 기록에 같이 남길 때(11/26 "모든 기록이 기억되게"): 강조 표시를 떼고 1,200자까지. 진단이 아니라 참고 설명이다
export const aiNoteOf = (text) => String(text || "").replace(/\*\*/g, "").trim().slice(0, 1200);

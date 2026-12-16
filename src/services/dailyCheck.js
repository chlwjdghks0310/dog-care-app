// 10초 하루 체크: "평소와 같아요" 한 번이면 끝, 다른 날만 고른다(방향 A, 2026-11-07).
// 근거: ../자료용/자료/2026-11-07-10초-하루체크-설계근거.md — 선택지·병원 상담 기준(VCA·PDSA·Merck·Purina), 스트릭 대신 누적 날짜(Silverman·Barasch 2023),
// 놓친 날은 [기억 안 나요]로 가짜 '평소' 기록을 막는다.
// 하루 상태는 이 파일의 저장소에, "다른 것"은 기존 기록(식사·배변·증상·컨디션)으로도 저장해 병원용 기록·기록 탭·주간 리포트에 그대로 이어진다.
import { readJSON, writeJSON } from "./storage";
import { toast } from "./toast";
import { saveRecord, deleteRecord, newRecordId, localNow } from "./records";
import { addDays, toDateKey, todayKey } from "../utils/date";

const KEY = "dogcare-daily-check-v1"; // { [dogId]: { [date]: { status: "usual"|"diff"|"unknown", picks?: { [itemId]: option } } } }

// red: 바로 병원에 연락할 신호, warn: 걱정되면 병원에 물어볼 신호. rec: 기존 기록으로 남길 모양
export const ITEMS = [
  { id: "meal", label: "밥", ico: "bowl", options: [
    { label: "조금 남김", rec: ["meal", { appetite: "평소보다 적음" }] },
    { label: "반 이상 남김", rec: ["meal", { appetite: "평소보다 적음" }] },
    { label: "안 먹음", warn: "하루 넘게 안 먹으면 병원에 물어보세요. 아주 작은 퍼피는 한 끼만 걸러도 연락해 보세요.", rec: ["meal", { appetite: "평소보다 적음" }] },
    { label: "많이 먹음", rec: ["meal", { appetite: "평소보다 많음" }] },
  ] },
  { id: "stool", label: "변", ico: "toilet", options: [
    { label: "무름", rec: ["potty", { stool: "무름" }] },
    { label: "설사", warn: "설사가 하루 넘게 가거나 구토와 함께라면 병원에 물어보세요. 접종 전 퍼피는 더 빨리 연락해 보세요.", rec: ["potty", { stool: "설사" }] },
    { label: "딱딱함·안 나옴", rec: ["potty", { stool: "딱딱함" }] },
    { label: "피·검은 변", red: true, rec: ["potty", { stool: "피 섞임" }] },
    { label: "이상한 게 섞임", warn: "삼킨 것이 보이면 병원에 물어보세요.", rec: ["potty", {}] },
  ] },
  // 수의사가 꼭 묻는 토·기침은 따로(제안 분석 11/7)
  { id: "vomit", label: "토·기침", ico: "alert", options: [
    { label: "토함", warn: "하루에 여러 번 토하거나 기운이 없으면 병원에 물어보세요.", rec: ["symptom", { kinds: ["구토"] }] },
    { label: "여러 번 토함", red: true, rec: ["symptom", { kinds: ["구토"], repeat: "자주" }] },
    { label: "기침·재채기", rec: ["symptom", { kinds: ["기침"] }] },
    { label: "숨이 가쁨", red: true, rec: ["symptom", { kinds: ["숨이 가쁨"] }] },
  ] },
  { id: "urine", label: "소변", ico: "droplet", options: [
    { label: "자주 조금씩", rec: ["potty", { urine: "잦음" }] },
    { label: "힘줘도 안 나옴", red: true, rec: ["potty", { urine: "적음" }] },
    { label: "피·진한 색", warn: "소변 색이 이상하면 병원에 물어보세요.", rec: ["potty", { urine: "색 이상" }] },
    { label: "실수 늘어남", rec: ["potty", { urine: "실수" }] },
  ] },
  { id: "energy", label: "기운", ico: "smiley", options: [
    { label: "덜 놂", rec: ["condition", { check: { energy: "조금 다름" } }] },
    { label: "많이 잠", rec: ["condition", { check: { energy: "조금 다름" } }] },
    { label: "반응이 느림", warn: "하루 넘게 기운이 없으면 병원에 물어보세요.", rec: ["condition", { check: { energy: "많이 다름" } }] },
    { label: "떨림·비틀거림", red: true, rec: ["symptom", { kinds: ["떨림"] }] },
  ] },
  { id: "water", label: "물", ico: "droplet", options: [
    { label: "많이 마심", warn: "며칠째 물을 많이 마시면 병원에 물어보세요.", rec: ["meal", { water: "평소보다 많음" }] },
    { label: "적게 마심", rec: ["meal", { water: "평소보다 적음" }] },
    { label: "물도 못 마심", red: true, rec: ["meal", { water: "평소보다 적음" }] },
  ] },
  { id: "walk", label: "산책", ico: "walk", options: [
    { label: "못 감" }, // 이상 신호가 아니라 기록만
    { label: "짧게만" },
    { label: "절뚝거림", warn: "절뚝거림이 이어지면 병원에 물어보세요.", rec: ["symptom", { kinds: ["절뚝거림"] }] },
  ] },
  { id: "etc", label: "그 밖에", ico: "pin", options: [
    { label: "긁음·핥음", rec: ["symptom", { kinds: ["가려움·긁음"] }] },
    { label: "눈·귀 이상", rec: ["symptom", { kinds: ["눈 이상"] }] },
    { label: "피부 이상", rec: ["symptom", { kinds: ["피부 이상"] }] },
    // 12/14 사용자: 패드를 뜯어 먹었는데 고를 게 없었음
    { label: "뭘 뜯어 먹음·삼킴", warn: "삼켰을 수 있으면 토하는지, 변이 잘 나오는지 지켜보고 많이 삼켰거나 걱정되면 병원에 물어보세요.", rec: ["symptom", { kinds: ["기타"], observed: "뭘 뜯어 먹음·삼킴" }] },
    // 예전에 '그 밖에'로 골랐던 토함·기침도 읽히게(고르는 칩에는 안 보임)
    { label: "토함", hidden: true, rec: ["symptom", { kinds: ["구토"] }] },
    { label: "기침·재채기", hidden: true, rec: ["symptom", { kinds: ["기침"] }] },
  ] },
];
// '그 밖에 · 직접 적기'(12/14 사용자): 보호자가 쓴 말이 그대로 선택지 이름 — 달력·병원용 기록·가족 알림이 "그 밖에 패드 뜯어 먹음"처럼 보인다
export const FREE_ITEM = "etc";
export const isFree = (itemId, label) => itemId === FREE_ITEM && typeof label === "string" && !ITEMS.find((i) => i.id === itemId).options.some((o) => o.label === label);
const option = (itemId, label) => ITEMS.find((i) => i.id === itemId)?.options.find((o) => o.label === label)
  || (isFree(itemId, label) && label.trim() ? { label, free: true, rec: ["symptom", { kinds: ["기타"], observed: label.trim() }] } : undefined);

const all = () => readJSON(KEY, {});
export const getDay = (dogId, date) => all()[dogId]?.[date] || null;
function setDay(dogId, date, value) {
  const data = all();
  data[dogId] = { ...data[dogId], [date]: date === todayKey() ? { ...value, t: localNow().slice(11, 16) } : value }; // t = 체크한 시각(12/16 "어제 체크한 시각쯤" 알림이 읽음)
  const ok = writeJSON(KEY, data);
  if (!ok) toast("저장 공간이 부족해서 하루 체크를 저장하지 못했어요. 사진을 줄이거나 빼고 다시 해 주세요", { ico: "alert", ms: 6000 }); // 11/21: 저장 실패를 삼키면 화면은 "했음"인데 폰엔 없다
  return ok;
}

// 기록 시각: 오늘은 지금, 지난날은 그날 저녁 8시
const atFor = (date) => (date === todayKey() ? localNow() : `${date}T20:00`);

export function saveUsual(dogId, date = todayKey()) {
  setDay(dogId, date, { status: "usual" });
}
export function saveUnknown(dogId, date) {
  setDay(dogId, date, { status: "unknown" });
}

// picks: { meal: "반 이상 남김", stool: "무름" } → 하루 상태 + 기존 기록. 같은 날 다시 저장하면 앞서 만든 기록은 덮어쓴다(같은 id).
// noRec(11/26): { [itemId]: label } — 보호자가 오늘 이미 직접 적은 기록에서 가져온 선택(checkTalk.picksFromRecords). 그 선택 그대로면 기록을 또 만들지 않는다
//   (같은 식사 기록이 두 개가 되지 않게, 그리고 [다시 고르기]가 보호자의 원래 기록을 지우지 않게 recIds에도 넣지 않는다). 선택을 바꾸면 평소처럼 기록을 만든다.
// note(12/11 아픈 날 먼저 챙기기): 보호자 답("아직 조금")을 그날 체크에 남김 — 병원용 기록·한 장에 선택지 대신 이 말
export function saveDiff(dogId, date, picks, { noRec = {}, note } = {}) {
  const entries = Object.entries(picks).filter(([id, label]) => option(id, label));
  if (!entries.length) throw new Error("다른 점을 하나 이상 골라 주세요.");
  const prev = getDay(dogId, date);
  const ids = { ...(prev?.recIds || {}) };
  const at = atFor(date);
  const fromRec = Object.fromEntries(Object.entries({ ...(prev?.noRec || {}), ...noRec }).filter(([id, label]) => picks[id] === label));
  const makes = (id, label) => Boolean(option(id, label)?.rec) && !fromRec[id];
  // 고치면서 뺀 항목·기록 없는 선택지로 바꾼 항목의 예전 기록은 지운다(남으면 이상 신호·병원용 기록에 잘못 남음)
  for (const id of Object.keys(ids)) {
    if (!makes(id, picks[id])) (deleteRecord(dogId, ids[id]), delete ids[id]);
  }
  for (const [id, label] of entries) if (makes(id, label)) ids[id] ||= newRecordId();
  // 하루 상태를 먼저 적고 기록을 쓴다 — 중간에 저장이 실패해도 recIds가 남아 [다시 고르기]로 지울 수 있게(11/11 점검 #16)
  setDay(dogId, date, { status: "diff", picks: Object.fromEntries(entries), recIds: ids, ...(Object.keys(fromRec).length && { noRec: fromRec }), ...(note && { note }) });
  for (const [id, label] of entries) {
    const o = option(id, label);
    if (!makes(id, label)) continue;
    const [type, data] = o.rec;
    const item = ITEMS.find((i) => i.id === id);
    saveRecord(dogId, { id: ids[id], type, at, data, memo: `하루 체크: ${item.label} ${label}`, photos: [] });
  }
}

// 다시 고르기: 그날 체크와 체크로 만든 기록을 지운다
export function clearDay(dogId, date) {
  const d = getDay(dogId, date);
  for (const id of Object.values(d?.recIds || {})) deleteRecord(dogId, id);
  const data = all();
  if (data[dogId]) delete data[dogId][date];
  writeJSON(KEY, data);
}

// 병원용 기록 한 줄: "최근 30일 하루 체크 24일 — 평소 20일 · 다른 날 4일(밥 3, 변 1)"
export function periodSummary(dogId, from, to) {
  const days = Object.entries(all()[dogId] || {}).filter(([d, v]) => d >= from && d <= to && v.status !== "unknown");
  if (!days.length) return null;
  const diff = days.filter(([, v]) => v.status === "diff");
  const count = {};
  for (const [, v] of diff) for (const id of Object.keys(v.picks || {})) count[id] = (count[id] || 0) + 1;
  const parts = ITEMS.filter((i) => count[i.id]).map((i) => `${i.label} ${count[i.id]}`);
  return `하루 체크 ${days.length}일 — 평소 ${days.length - diff.length}일 · 다른 날 ${diff.length}일${parts.length ? `(${parts.join(", ")})` : ""}`;
}

// 고른 것 중 바로 연락할 신호·물어볼 신호
export function signalsOf(picks = {}) {
  const list = Object.entries(picks).map(([id, label]) => ({ item: ITEMS.find((i) => i.id === id), label, ...option(id, label) }));
  return { red: list.filter((x) => x.red), warn: list.filter((x) => x.warn) };
}

// 기간 안에 함께 본 날(평소·다름, 기억 안 나요 제외)
export const daysInRange = (dogId, from, to) => Object.entries(all()[dogId] || {}).filter(([d, v]) => d >= from && d <= to && v.status !== "unknown").length;

// 이번 달 함께 본 날(평소·다름 모두, 기억 안 나요는 빼고)
export function daysThisMonth(dogId, today = todayKey()) {
  const month = today.slice(0, 7);
  return Object.entries(all()[dogId] || {}).filter(([d, v]) => d.startsWith(month) && v.status !== "unknown").length;
}

// 오늘까지 같은 항목이 며칠 연속 "다름"이었는지 — 2일 이상만 [{ item, days }]
export function runsOf(dogId, today = todayKey()) {
  const days = all()[dogId] || {};
  const out = [];
  for (const item of ITEMS) {
    if (item.id === "walk") continue; // 산책을 못 간 건 이상 신호가 아님
    let n = 0;
    for (let d = today; days[d]?.picks?.[item.id] && option(item.id, days[d].picks[item.id])?.rec; d = toDateKey(addDays(new Date(`${d}T00:00:00`), -1))) n++;
    if (n >= 2) out.push({ item, days: n, label: days[today].picks[item.id] });
  }
  return out;
}

// 어제를 놓쳤는지: 전에 한 번이라도 체크한 사람만(처음 쓰는 날엔 묻지 않음)
export function missedYesterday(dogId, today = todayKey()) {
  const days = all()[dogId] || {};
  const y = toDateKey(addDays(new Date(`${today}T00:00:00`), -1));
  if (awayDays(dogId, today) >= COMEBACK_DAYS) return null; // 한 달 넘게 쉬다 왔으면 어제를 묻지 않고 오늘 체크 한 번으로 바로 시작(12/2 사용자)
  return !days[y] && Object.keys(days).some((d) => d < y) ? y : null;
}

// 돌아온 사람 맞이(12/2 사용자: 30일 기준 하나): 오늘 전 마지막 체크가 며칠 전인지(체크한 적 없으면 0). 빠진 날 수는 화면에 말하지 않는다 — 기준으로만 쓴다
export const COMEBACK_DAYS = 30;
export function lastDayBefore(dogId, day) {
  return Object.keys(all()[dogId] || {}).filter((d) => d < day).sort().pop() || "";
}
export function awayDays(dogId, today = todayKey()) {
  const last = lastDayBefore(dogId, today);
  return last ? Math.round((new Date(`${today}T00:00:00`) - new Date(`${last}T00:00:00`)) / 86400000) : 0;
}

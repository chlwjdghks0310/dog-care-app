// 아픈 날, 먼저 챙겨요(12/11 사용자 "추천대로" — 시안 https://claude.ai/artifact/1jxFDAhDddPdMyF9moXo3d, 1.0.6 플러스 대표 기능)
// 하루 체크·기록에 아픈 쪽 다른 점이 생긴 날 = 시작. 1일째는 원래 있는 "어제 ○○잖아"(checkTalk.askFor), 3일째·7일째에 여름이가 먼저 묻고(sickAskFor),
// 답하면 체크 뒤 한마디가 그 답에 맞게(sickRemark). 아픈 동안 비서 탭 위에 띠(sickStrip). 규칙 문장만(AI 없음 — 비용 0), 병 이름·약 얘기 없음.
// 12/11 2차(사용자 "추천대로 다"): '아직 조금'은 새 증상 기록을 만들지 않음 · 평소 이틀 이어지면 저절로 끝 · 중간 증상 합침 · "사흘 지났는데" ·
//   3·7일째 하루 체크 알림 문구만 "물어볼 게 있어"(건강 얘기 없음) · 3일째 답하면 병원에 보여 줄 한 장(플러스·맛보기) · 아픈 동안엔 플러스 권유 없음 → 끝난 다음 체크 때 한 번
import { getDay, saveUsual, saveDiff } from "./dailyCheck";
import { stemOf, picksFromRecords } from "./checkTalk";
import { readJSON, writeJSON } from "./storage";
import { addDays, toDateKey } from "../utils/date";
import { isPlus } from "./plus";

export const SICK_OPEN = false; // 모두에게 여는 날 true(1.0.6) — 지금은 운영자 폰만
const operator = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1"; } catch { return false; } };
export const sickOn = () => SICK_OPEN || operator();

const KEY = "dogcare-sick-care-v1"; // { [dogId]: { ep: { start, picks, a: { 3?, 7?, d3?, d7? }, end?, how? }, last?, taste?: 맛보기로 쓴 기간 시작일, offered?: 권한 날 } }
const dayOf = (k) => Math.round(Date.parse(`${k}T00:00:00Z`) / 864e5);
const plus = (k, n) => toDateKey(addDays(new Date(`${k}T00:00:00`), n));
const md = (k) => `${Number(k.slice(8, 10))}일`;
const GAP = ["", "하루", "이틀", "사흘", "나흘", "닷새", "엿새", "일주일", "여드레", "아흐레"];
export const SAME_NOTE = "아직 조금(보호자 답)"; // 하루 체크에 남는 말 — 병원용 기록에 그대로
// 아픈 쪽만(많이 먹음·산책 못 감·짧게만은 시작하지 않음)
const sickPicks = (picks = {}) => Object.fromEntries(Object.entries(picks).filter(([id, label]) => label !== "많이 먹음" && stemOf(id, label)));
const read = () => readJSON(KEY, {});
const save = (dogId, mine) => { const all = read(); all[dogId] = mine; writeJSON(KEY, all); };

// 그날의 아픈 다른 점: 하루 체크 + 그날 적은 기록(증상·변·밥). 하루 체크가 만든 기록은 picksFromRecords가 뺀다
function sickOfDay(dogId, d, records) {
  const day = getDay(dogId, d);
  return { ...sickPicks(picksFromRecords(records, d).picks), ...sickPicks(day?.status === "diff" ? day.picks : {}) };
}
const usual = (dogId, d) => getDay(dogId, d)?.status === "usual";

// 지금 아픈 기간(없으면 새로 찾아 시작). 진행 중이면 새 증상을 합치고, 평소가 이틀 이어졌거나 7일째 묻기를 사흘 넘게 놓쳤으면 닫는다
export function episodeOf(dogId, today, records = []) {
  let mine = read()[dogId] || {};
  let ep = mine.ep && !mine.ep.end ? mine.ep : null;
  if (ep) {
    const n = dayOf(today) - dayOf(ep.start);
    let close = n > 9 ? "quiet" : "";
    let picks = ep.picks;
    for (let i = 1; i <= Math.min(n, 9) && !close; i++) {
      const d = plus(ep.start, i);
      if (d >= today) break;
      if (i >= 2 && usual(dogId, d) && usual(dogId, plus(d, -1))) close = "usual";
      for (const [id, l] of Object.entries(sickOfDay(dogId, d, records))) if (!picks[id]) picks = { ...picks, [id]: l }; // 처음 것 먼저, 새로 생긴 건 뒤에
    }
    if (close) { mine = { ...mine, ep: { ...ep, end: today, how: close }, last: today }; save(dogId, mine); return { ep: null, mine, closed: mine.ep }; }
    if (Object.keys(picks).length !== Object.keys(ep.picks).length) { mine = { ...mine, ep: { ...ep, picks } }; save(dogId, mine); }
    return { ep: mine.ep, mine };
  }
  const after = mine.ep?.end || mine.last || "";
  for (let n = 7; n >= 0; n--) { // 가장 먼저 아팠던 날부터(지난 기간이 끝난 뒤만)
    const d = plus(today, -n);
    if (d <= after) continue;
    const picks = sickOfDay(dogId, d, records);
    if (!Object.keys(picks).length) continue;
    save(dogId, { ...mine, ep: { start: d, picks, a: {} } });
    return episodeOf(dogId, today, records); // 시작하자마자 그 사이 날도 본다(합치기·평소 이틀이면 끝 — 그 뒤엔 after가 막아 한 번만)
  }
  return { ep: null, mine };
}

const full = (dogId, mine, ep) => isPlus(dogId) || !mine.taste || mine.taste === ep.start;
const stageOf = (ep, today) => { const n = dayOf(today) - dayOf(ep.start); return n >= 7 ? 7 : n >= 3 ? 3 : 0; };
// "토했잖아" · "토했고 설사를 했잖아" · 셋 이상이면 "여러 가지가 달랐잖아"
function saidOf(picks) {
  const s = Object.entries(picks).map(([id, l]) => stemOf(id, l)).filter(Boolean);
  if (s.length === 1) return `${s[0]}잖아`;
  if (s.length === 2) return `${s[0]}고 ${s[1]}잖아`;
  return "여러 가지가 달랐잖아";
}

// 오늘 하루 체크 대신 물을 말(없으면 null). DailyCheck가 askFor보다 먼저 본다
export function sickAskFor(dogId, today, records = []) {
  if (!sickOn() || getDay(dogId, today)) return null;
  const { ep, mine } = episodeOf(dogId, today, records);
  if (!ep) return null;
  const stage = stageOf(ep, today);
  if (!stage || ep.a[stage]) return null;
  if (!full(dogId, mine, ep)) return null; // 맛보기를 이미 쓴 무료 — 묻지 않음(띠에 작게만)
  if (!mine.taste && !isPlus(dogId)) save(dogId, { ...mine, taste: ep.start });
  const n = dayOf(today) - dayOf(ep.start);
  const text = stage === 3 ? `${md(ep.start)}${Object.keys(ep.picks).length > 1 ? "부터" : "에"} ${saidOf(ep.picks)}. ${GAP[n] || `${n}일`} 지났는데 지금은 어때?` : `${md(ep.start)}부터 일주일이 지났어. 이제 좀 어때?`;
  return { kind: "sick", stage, text, picks: ep.picks, healed: "다 나았어", same: "아직 조금 그래", worse: "더 심해졌어" };
}

// 답 저장: healed = 오늘 평소 · same = 오늘도 그 다른 점(새 증상 기록은 만들지 않고 하루 체크에 '아직 조금'으로만) · worse = 다른 점 + 기록(병원용 기록에 날짜별로)
export function answerSick(dogId, today, stage, ans) {
  const mine = read()[dogId] || {};
  const ep = mine.ep;
  if (!ep || ep.end) return;
  if (ans === "healed") saveUsual(dogId, today);
  else saveDiff(dogId, today, ep.picks, { noRec: ans === "same" ? ep.picks : {}, note: ans === "same" ? SAME_NOTE : undefined });
  const a = { ...ep.a, [stage]: ans, [`d${stage}`]: today };
  const done = ans === "healed" || stage === 7;
  save(dogId, { ...mine, ep: { ...ep, a, ...(done && { end: today, how: ans === "healed" ? "healed" : "week" }) }, ...(done && { last: today }) });
}

export const currentEpisode = (dogId) => read()[dogId]?.ep || null;

// 띠의 [다 나았어요]: 하루 체크는 건드리지 않고 기간만 끝낸다
export function endSick(dogId, today) {
  const mine = read()[dogId] || {};
  if (!mine.ep || mine.ep.end) return;
  save(dogId, { ...mine, ep: { ...mine.ep, end: today, how: "manual" }, last: today });
}

const WORD = { healed: "다 나았어", same: "조금", worse: "더 심해짐" };
const firstLabel = (picks) => { const v = Object.values(picks); return v.length === 1 ? v[0] : `${v[0]} 외`; };
export const timelineOf = (ep) => [`${md(ep.start)} ${firstLabel(ep.picks)}`, ep.a.d3 && `${md(ep.a.d3)} ${WORD[ep.a[3]]}`, ep.a.d7 && `${md(ep.a.d7)} ${WORD[ep.a[7]]}`].filter(Boolean).join(" → ");

// 병원에 보여 줄 한 장(vetSheet)에 넣을 글: 자세히 듣기 답과 같은 칸 모양으로(기록 줄 = 하루 체크 날짜별, 물어볼 것 = 늘 같은 세 줄 — 진단·약 없음)
export function sheetTextOf(dogId, ep, today) {
  const rows = [];
  for (let d = ep.start; d <= today; d = plus(d, 1)) {
    const day = getDay(dogId, d);
    if (!day) continue;
    const said = day.status === "usual" ? "평소" : day.status === "diff" ? (day.note || Object.values(day.picks || {}).join(", ")) : "";
    if (said) rows.push(`- ${md(d)} | ${said}`);
  }
  return ["기록으로 보면:", ...rows, "물어볼 것:", "- 집에서 더 지켜봐도 되는지, 언제 다시 오면 되는지", "- 밥과 물은 어떻게 주면 좋은지", "- 어떤 모습이 보이면 바로 와야 하는지"].join("\n");
}
export const sheetQuestionOf = (ep) => `${md(ep.start)}부터 ${Object.values(ep.picks).join(", ")} — 집에서 어떻게 지켜보면 될까요?`;
export const sheetAllowed = (dogId, ep) => { const mine = read()[dogId] || {}; return isPlus(dogId) || mine.taste === ep.start; };

// 체크 뒤 한마디(오늘 답한 날, 또는 끝난 뒤 처음 체크한 날 한 번 권유). { key, text, go: "vet"|"worse"|"plus"|"sheet" }
export function sickRemark(dogId, today) {
  if (!sickOn()) return null;
  const mine = read()[dogId] || {};
  const ep = mine.ep;
  if (!ep) return null;
  const stage = ep.a.d7 === today ? 7 : ep.a.d3 === today ? 3 : 0;
  if (!stage) {
    // 맛보기로 끝까지 챙긴 무료 — 끝난 다음 날부터 사흘 안, 처음 체크한 날 한 번(아픈 동안엔 권하지 않음)
    const gap = ep.end ? dayOf(today) - dayOf(ep.end) : 0;
    const offer = ep.end && ep.how !== "quiet" && !isPlus(dogId) && mine.taste === ep.start && gap >= 1 && gap <= 3 && (!mine.offered || mine.offered === today);
    if (!offer) return null;
    if (!mine.offered) save(dogId, { ...mine, offered: today });
    return { key: `sick-offer:${ep.start}`, text: "지난번처럼 아플 때마다 내가 먼저 챙길까? 플러스면 매번 물어봐.", go: "plus" };
  }
  const ans = ep.a[stage];
  if (ans === "worse") return { key: `sick:${stage}`, text: "더 심해졌구나. 이럴 땐 병원에 물어보는 게 좋아. 그동안 적은 건 병원용 기록에 다 있어.", go: "worse" };
  if (ans === "healed") return { key: `sick:${stage}`, text: "다 나았다니 다행이다! 걱정해 줘서 고마워." };
  if (stage === 3) return { key: "sick:3", text: `알려 줘서 고마워. 같이 지켜보자. ${md(plus(ep.start, 7))}에 또 물어볼게.`, go: sheetAllowed(dogId, ep) ? "sheet" : "vet" };
  return { key: "sick:7", text: "일주일이 지났는데 아직이구나. 일주일 넘게 이어지면 병원에 물어보자.", go: "vet" };
}

// 비서 탭 위 띠: 아픈 동안 + 끝난 날(정리 한 줄). { text, sub, canEnd, plusHint, itemIds }
export function sickStrip(dogId, today, records = []) {
  if (!sickOn()) return null;
  const { ep, mine, closed } = episodeOf(dogId, today, records);
  const done = ep ? null : (closed || mine.ep);
  if (done && done.end === today && done.how !== "quiet") return { text: done.how === "week" && done.a[7] !== "healed" ? "일주일 정리" : "다 나았어요", sub: timelineOf(done), itemIds: Object.keys(done.picks) };
  if (!ep) return null;
  const n = dayOf(today) - dayOf(ep.start);
  const next = !ep.a[3] && n < 3 ? plus(ep.start, 3) : !ep.a[7] && n < 7 ? plus(ep.start, 7) : "";
  const fullCare = full(dogId, mine, ep);
  return {
    text: `${firstLabel(ep.picks)} ${n ? `${GAP[n] || `${n}일`} 지남` : "오늘부터"}`,
    sub: fullCare ? (next ? `${md(next)}에 다시 물어볼게` : "오늘 물어볼게") : "",
    canEnd: true, plusHint: !fullCare, itemIds: Object.keys(ep.picks),
  };
}

// 3·7일째 하루 체크 알림 문구(건강 얘기 없이) — notifications가 check 알림의 special로 넣는다. { [date]: true }
export function sickAlarmDates(dogIds, today) {
  const out = {};
  if (!sickOn()) return out;
  const all = read();
  for (const id of dogIds) {
    const mine = all[id] || {};
    const ep = mine.ep;
    if (!ep || ep.end || !full(id, mine, ep)) continue;
    for (const s of [3, 7]) { const d = plus(ep.start, s); if (!ep.a[s] && d >= today) out[d] = true; }
  }
  return out;
}

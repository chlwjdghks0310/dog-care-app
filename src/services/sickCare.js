// 아픈 날, 먼저 챙겨요(12/11 사용자 "추천대로" — 시안 https://claude.ai/artifact/1jxFDAhDddPdMyF9moXo3d, 1.0.6 플러스 대표 기능)
// 하루 체크·기록에 아픈 쪽 다른 점이 생긴 날 = 0일째. 1일째는 원래 있는 "어제 ○○잖아"(checkTalk.askFor), 3일째·7일째에 여름이가 먼저 묻고(sickAskFor),
// 답하면 체크 뒤 한마디가 그 답에 맞게(sickRemark). 규칙 문장만(AI 없음 — 비용 0), 병 이름·약 얘기 없음, 따로 알림 안 보냄(알림엔 건강 얘기 금지).
// 무료는 처음 아픈 기간 한 번만 3·7일째까지(맛보기), 그 뒤엔 3일째에 "플러스면 먼저 물어봐" 한 줄. 플러스(가족 함께 포함)는 매번.
import { getDay, saveUsual, saveDiff } from "./dailyCheck";
import { stemOf, picksFromRecords } from "./checkTalk";
import { readJSON, writeJSON } from "./storage";
import { addDays, toDateKey } from "../utils/date";
import { isPlus } from "./plus";

export const SICK_OPEN = false; // 모두에게 여는 날 true(1.0.6) — 지금은 운영자 폰만
const operator = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1"; } catch { return false; } };
export const sickOn = () => SICK_OPEN || operator();

const KEY = "dogcare-sick-care-v1"; // { [dogId]: { ep: { start, picks, a: { 3?: ans, 7?: ans }, end?, how? }, last?: 지난 기간 끝난 날, taste?: 맛보기로 쓴 기간 시작일, offered?: true } }
const dayOf = (k) => Math.round(Date.parse(`${k}T00:00:00Z`) / 864e5);
const plus = (k, n) => toDateKey(addDays(new Date(`${k}T00:00:00`), n));
const md = (k) => `${Number(k.slice(8, 10))}일`;
const NTH = ["", "하루", "이틀", "사흘", "나흘", "닷새", "엿새", "이레", "여드레", "아흐레"];
// 아픈 쪽만(많이 먹음·산책 못 감·짧게만은 시작하지 않음)
const sickPicks = (picks = {}) => Object.fromEntries(Object.entries(picks).filter(([id, label]) => label !== "많이 먹음" && stemOf(id, label)));
const read = () => readJSON(KEY, {});
const save = (dogId, mine) => { const all = read(); all[dogId] = mine; writeJSON(KEY, all); };

// 그날의 아픈 다른 점: 하루 체크 + 그날 적은 기록(증상·변·밥). 하루 체크가 만든 기록은 picksFromRecords가 뺀다
function sickOfDay(dogId, d, records) {
  const day = getDay(dogId, d);
  return { ...sickPicks(picksFromRecords(records, d).picks), ...sickPicks(day?.status === "diff" ? day.picks : {}) };
}

// 지금 아픈 기간(없으면 새로 찾아 시작). 7일째 묻기를 사흘 넘게 놓치면(9일째 뒤) 조용히 닫는다
export function episodeOf(dogId, today, records = []) {
  const mine = read()[dogId] || {};
  let ep = mine.ep && !mine.ep.end ? mine.ep : null;
  if (ep && dayOf(today) - dayOf(ep.start) > 9) { save(dogId, { ...mine, ep: { ...ep, end: today, how: "quiet" }, last: today }); ep = null; }
  if (ep) return { ep, mine: read()[dogId] };
  const after = mine.ep?.end || mine.last || "";
  for (let n = 7; n >= 0; n--) { // 가장 먼저 아팠던 날부터(지난 기간이 끝난 뒤만)
    const d = plus(today, -n);
    if (d <= after) continue;
    const picks = sickOfDay(dogId, d, records);
    if (!Object.keys(picks).length) continue;
    const next = { ...mine, ep: { start: d, picks, a: {} } };
    save(dogId, next);
    return { ep: next.ep, mine: next };
  }
  return { ep: null, mine };
}

const full = (dogId, mine, ep) => isPlus(dogId) || !mine.taste || mine.taste === ep.start;
const stageOf = (ep, today) => { const n = dayOf(today) - dayOf(ep.start); return n >= 7 ? 7 : n >= 3 ? 3 : 0; };
const said = (picks) => { const s = Object.entries(picks).map(([id, l]) => stemOf(id, l)).filter(Boolean); return s.length === 1 ? s[0] : null; };

// 오늘 하루 체크 대신 물을 말(없으면 null). DailyCheck가 askFor보다 먼저 본다
export function sickAskFor(dogId, today, records = []) {
  if (!sickOn() || getDay(dogId, today)) return null;
  const { ep, mine } = episodeOf(dogId, today, records);
  if (!ep) return null;
  const stage = stageOf(ep, today);
  if (!stage || ep.a[stage] || (stage === 7 && ep.a[3] === "healed")) return null;
  if (!full(dogId, mine, ep)) return null; // 맛보기를 이미 쓴 무료 — 3일째 한 줄은 sickRemark가
  if (!mine.taste && !isPlus(dogId)) save(dogId, { ...mine, taste: ep.start });
  const n = dayOf(today) - dayOf(ep.start);
  const s = said(ep.picks);
  const text = stage === 3
    ? `${md(ep.start)}에 ${s ? `${s}잖아` : "여러 가지가 달랐잖아"}. 오늘로 ${NTH[n] || n}째야. 지금은 어때?`
    : `${md(ep.start)}부터 일주일이 지났어. 이제 좀 어때?`;
  return { kind: "sick", stage, text, picks: ep.picks, healed: "다 나았어", same: "아직 조금 그래", worse: "더 심해졌어" };
}

// 답 저장: healed = 오늘 평소 · same/worse = 오늘도 그 다른 점(기록도 남음 → 병원용 기록에 날짜별로)
export function answerSick(dogId, today, stage, ans) {
  const mine = read()[dogId] || {};
  const ep = mine.ep;
  if (!ep || ep.end) return;
  if (ans === "healed") saveUsual(dogId, today);
  else saveDiff(dogId, today, ep.picks);
  const a = { ...ep.a, [stage]: ans, [`d${stage}`]: today };
  const done = ans === "healed" || stage === 7;
  save(dogId, { ...mine, ep: { ...ep, a, ...(done && { end: today, how: ans === "healed" ? "healed" : "week" }) }, ...(done && { last: today }) });
}

const WORD = { healed: "다 나았어", same: "조금", worse: "더 심해짐" };
// 체크 뒤 한마디(오늘 답한 날만, 아니면 무료 3일째 한 줄). { key, text, go: "vet"|"plus" }
export function sickRemark(dogId, today, records = []) {
  if (!sickOn()) return null;
  const mine = read()[dogId] || {};
  const ep = mine.ep;
  if (!ep) return null;
  const stage = ep.a.d7 === today ? 7 : ep.a.d3 === today ? 3 : 0;
  if (!stage) {
    // 맛보기를 쓴 무료: 3일째에 한 번만
    if (!ep.end && stageOf(ep, today) === 3 && !full(dogId, mine, ep)) return { key: `sick-hint:${ep.start}`, text: "아픈 지 사흘째네. 플러스면 3일째·7일째에도 내가 먼저 물어봐.", go: "plus" };
    return null;
  }
  const ans = ep.a[stage];
  const first = Object.values(ep.picks);
  const line = [`${md(ep.start)} ${first.length === 1 ? first[0] : `${first[0]} 외`}`, ep.a.d3 && `${md(ep.a.d3)} ${WORD[ep.a[3]]}`, ep.a.d7 && `${md(ep.a.d7)} ${WORD[ep.a[7]]}`].filter(Boolean).join(" → ");
  // 더 심해진 날엔 권하지 않음(병원 안내만). 권한 날(offered)은 그날 하루 내내 같은 말(화면을 다시 그려도)
  const offer = ans !== "worse" && ep.end && !isPlus(dogId) && mine.taste === ep.start && (!mine.offered || mine.offered === today);
  if (offer && !mine.offered) save(dogId, { ...mine, offered: today });
  const tail = offer ? " 다음에 아플 때도 이렇게 먼저 챙길까? 플러스면 매번 물어봐." : "";
  if (ans === "worse") return { key: `sick:${stage}`, text: "더 심해졌구나. 이럴 땐 병원에 물어보는 게 좋아. 그동안 적은 건 병원용 기록에 다 있어.", go: "vet" };
  if (ans === "healed") return { key: `sick:${stage}`, text: `다 나았다니 다행이다! ${line}. 걱정해 줘서 고마워.${tail}`, go: offer ? "plus" : undefined };
  if (stage === 3) return { key: "sick:3", text: `알려 줘서 고마워. 같이 지켜보자. ${md(plus(ep.start, 7))}에 또 물어볼게.`, go: "vet" };
  return { key: "sick:7", text: `일주일 정리했어: ${line}. 일주일 넘게 이어지면 병원에 물어보자.${tail}`, go: offer ? "plus" : "vet" };
}

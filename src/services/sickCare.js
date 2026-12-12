// 아픈 날, 먼저 챙겨요(12/11 — 시안 https://claude.ai/artifact/1jxFDAhDddPdMyF9moXo3d, 1.0.6 플러스 대표 기능)
// 하루 체크·기록에 아픈 쪽 다른 점이 생긴 날 = 시작. 1일째는 원래 있는 "어제 ○○잖아"(checkTalk.askFor), 3일째·7일째에 여름이가 먼저 묻고(sickAskFor),
// 답하면 체크 뒤 한마디가 그 답에 맞게(sickRemark). 규칙 문장만(AI 없음 — 비용 0), 병 이름·약 얘기 없음.
// 3차(12/11 사용자 "견주 입장에서 만족하게"): 견주가 바라는 것 = ① 별일 아니면 조용히(한 번 무른 변에 일주일 띠 ✗) ② 아프면 "언제부터·몇 번"을 대신 기억
//   ③ 병원 갈지 판단을 도와주는 말·단추 ④ 나았으면 바로 끝 ⑤ 걱정할 때 장사 ✗. 그래서:
//   띠는 '지켜볼 만한' 기간만(병원에 물어볼 신호가 있었거나, 이틀 넘게 이어졌거나, 3일째에 아직·더 심해짐) · 시작한 다음 날부터 ·
//   [괜찮아졌어요]는 오늘 체크를 마친 뒤에만(체크 말풍선 [다 나았어]와 겹치지 않게) · 더 심해졌다고 하면 끝내지 않고 14일까지 띠로 병원 안내 ·
//   알림은 약속하지 않는 말("오늘은 어땠는지 꼭 알려 줘") · 플러스 얘기는 아픈 동안 어디에도 없음 → 맛보기로 끝까지 챙긴 무료에게 다 나은 뒤 한 번만
import { getDay, saveUsual, saveDiff, ITEMS } from "./dailyCheck";
import { stemOf, picksFromRecords } from "./checkTalk";
import { readJSON, writeJSON } from "./storage";
import { addDays, toDateKey } from "../utils/date";
import { isPlus } from "./plus";
import { getRecords } from "./records";

// 12/12 사용자: 1.0.6이 아니라 1.0.5(1/1)에 연다 — 스토어 앱은 1.0.5 빌드부터 늘(애플 2.5.19: 날짜로 숨기지 않음), 웹은 1/1부터, 운영자 폰은 지금
import { isNative } from "./native";
const SICK_FROM = "2027-01-01";
const operator = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1"; } catch { return false; } };
export const sickOn = () => isNative() || new Date().toLocaleDateString("sv-SE") >= SICK_FROM || operator();

const KEY = "dogcare-sick-care-v1"; // { [dogId]: { ep: { start, picks, days[], a: { 3?, 7?, d3?, d7? }, end?, how? }, last?, taste?: 맛보기로 쓴 기간 시작일, offered?: 권한 날 } }
const dayOf = (k) => Math.round(Date.parse(`${k}T00:00:00Z`) / 864e5);
const plus = (k, n) => toDateKey(addDays(new Date(`${k}T00:00:00`), n));
const md = (k) => `${Number(k.slice(8, 10))}일`;
const GAP = ["", "하루", "이틀", "사흘", "나흘", "닷새", "엿새", "일주일", "여드레", "아흐레"];
export const SAME_NOTE = "아직 조금(보호자 답)"; // 하루 체크에 남는 말 — 병원용 기록·한 장에 그대로
// 아픈 쪽만(많이 먹음은 시작하지 않음, 줄기 없는 산책 못 감·짧게만도)
const sickPicks = (picks = {}) => Object.fromEntries(Object.entries(picks).filter(([id, label]) => label !== "많이 먹음" && stemOf(id, label)));
const opt = (id, label) => ITEMS.find((i) => i.id === id)?.options.find((o) => o.label === label);
const serious = (picks) => Object.entries(picks).some(([id, l]) => opt(id, l)?.red || opt(id, l)?.warn); // 병원에 물어볼 신호가 붙은 선택
const read = () => readJSON(KEY, {});
const save = (dogId, mine) => { const all = read(); all[dogId] = mine; writeJSON(KEY, all); };

function sickOfDay(dogId, d, records) {
  const day = getDay(dogId, d);
  return { ...sickPicks(picksFromRecords(records, d).picks), ...sickPicks(day?.status === "diff" ? day.picks : {}) };
}
const usual = (dogId, d) => getDay(dogId, d)?.status === "usual";
const worsened = (ep) => ep.a[3] === "worse" || ep.a[7] === "worse";

// 지금 아픈 기간(없으면 새로 찾아 시작). 진행 중이면 새 증상·아픈 날을 합치고, 평소가 이틀 이어졌거나 오래 답이 없으면 조용히 닫는다
export function episodeOf(dogId, today, records = []) {
  let mine = read()[dogId] || {};
  const ep = mine.ep && !mine.ep.end ? mine.ep : null;
  if (ep) {
    const n = dayOf(today) - dayOf(ep.start);
    let close = n > (worsened(ep) ? 14 : 9) ? "quiet" : "";
    let picks = ep.picks;
    const days = new Set(ep.days || [ep.start]);
    for (let i = 1; i <= Math.min(n, 14) && !close; i++) {
      const d = plus(ep.start, i);
      if (d >= today) break;
      if (i >= 2 && usual(dogId, d) && usual(dogId, plus(d, -1))) close = "usual";
      const got = sickOfDay(dogId, d, records);
      if (Object.keys(got).length) days.add(d);
      for (const [id, l] of Object.entries(got)) if (!picks[id]) picks = { ...picks, [id]: l }; // 처음 것 먼저, 새로 생긴 건 뒤에
    }
    if (close) { mine = { ...mine, ep: { ...ep, end: today, how: close }, last: today }; save(dogId, mine); return { ep: null, mine, closed: mine.ep }; }
    if (Object.keys(picks).length !== Object.keys(ep.picks).length || days.size !== (ep.days || [ep.start]).length) {
      mine = { ...mine, ep: { ...ep, picks, days: [...days].sort() } };
      save(dogId, mine);
    }
    return { ep: mine.ep, mine };
  }
  const after = mine.ep?.end || mine.last || "";
  for (let n = 7; n >= 0; n--) { // 가장 먼저 아팠던 날부터(지난 기간이 끝난 뒤만)
    const d = plus(today, -n);
    if (d <= after) continue;
    const picks = sickOfDay(dogId, d, records);
    if (!Object.keys(picks).length) continue;
    save(dogId, { ...mine, ep: { start: d, picks, days: [d], a: {} } });
    return episodeOf(dogId, today, records); // 시작하자마자 그 사이 날도 본다(합치기·평소 이틀이면 끝 — 그 뒤엔 after가 막아 한 번만)
  }
  return { ep: null, mine };
}

const full = (dogId, mine, ep) => isPlus(dogId) || !mine.taste || mine.taste === ep.start;
const stageOf = (ep, today) => { const n = dayOf(today) - dayOf(ep.start); return n >= 7 ? 7 : n >= 3 ? 3 : 0; };
// 띠를 띄울 만한 기간: 병원에 물어볼 신호가 있었거나 · 아픈 날이 이틀 넘거나 · 3일째에 아직·더 심해짐
const watchWorthy = (ep) => serious(ep.picks) || (ep.days || []).length >= 2 || ep.a[3] === "same" || worsened(ep);
function saidOf(picks, end = "잖아") {
  const s = Object.entries(picks).map(([id, l]) => stemOf(id, l)).filter(Boolean);
  if (s.length === 1) return `${s[0]}${end}`;
  if (s.length === 2) return `${s[0]}고 ${s[1]}${end}`;
  return `여러 가지가 달랐${end}`;
}
const labelsOf = (picks) => { const v = Object.values(picks); return v.length > 2 ? `${v.slice(0, 2).join("·")} 외` : v.join("·"); };

// 오늘 하루 체크 대신 물을 말(없으면 null). DailyCheck가 askFor보다 먼저 본다
export function sickAskFor(dogId, today, records = []) {
  if (!sickOn() || getDay(dogId, today)) return null;
  const { ep, mine } = episodeOf(dogId, today, records);
  if (!ep) return null;
  const stage = stageOf(ep, today);
  if (!stage || ep.a[stage]) return null;
  if (!full(dogId, mine, ep)) return null; // 맛보기를 이미 쓴 무료 — 원래 하루 체크 그대로(띠는 똑같이 보임)
  if (!mine.taste && !isPlus(dogId)) save(dogId, { ...mine, taste: ep.start });
  const n = dayOf(today) - dayOf(ep.start);
  const text = stage === 3
    ? `${md(ep.start)}${Object.keys(ep.picks).length > 1 ? "부터" : "에"} ${saidOf(ep.picks)}. ${GAP[n] || `${n}일`} 지났는데 지금은 어때?`
    : ep.a[3] === "worse" ? `${md(ep.start)}부터 일주일이야. 병원은 다녀왔어? 지금은 어때?` : `${md(ep.start)}부터 일주일이 지났어. 이제 좀 어때?`;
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
  const done = ans === "healed" || (stage === 7 && ans === "same"); // 더 심해졌으면 끝내지 않고 띠로 병원 안내(14일까지)
  const days = [...new Set([...(ep.days || [ep.start]), ...(ans === "healed" ? [] : [today])])].sort();
  save(dogId, { ...mine, ep: { ...ep, a, days, ...(done && { end: today, how: ans === "healed" ? "healed" : "week" }) }, ...(done && { last: today }) });
}

export const currentEpisode = (dogId) => read()[dogId]?.ep || null;

// 띠의 [괜찮아졌어요]: 기간만 끝낸다(오늘 체크는 이미 마친 뒤에만 보이는 단추)
export function endSick(dogId, today) {
  const mine = read()[dogId] || {};
  if (!mine.ep || mine.ep.end) return;
  save(dogId, { ...mine, ep: { ...mine.ep, end: today, how: "manual" }, last: today });
}

const WORD = { healed: "다 나았어", same: "조금", worse: "더 심해짐" };
const firstLabel = (picks) => { const v = Object.values(picks); return v.length === 1 ? v[0] : `${v[0]} 외`; };
export const timelineOf = (ep) => [`${md(ep.start)} ${firstLabel(ep.picks)}`, ep.a.d3 && `${md(ep.a.d3)} ${WORD[ep.a[3]]}`, ep.a.d7 && `${md(ep.a.d7)} ${WORD[ep.a[7]]}`].filter(Boolean).join(" → ");

// 병원에 보여 줄 한 장(vetSheet)에 넣을 글 — 자세히 듣기 답과 같은 칸 모양.
// 기록 줄 = 날마다 하루 체크 + 보호자가 직접 적은 기록(시각·횟수·관찰·메모), 물어볼 것 = 고른 증상에 맞는 질문(진단·약 없음)
const ASK_BY = {
  vomit: "토한 횟수나 모양이 어떠면 바로 다시 와야 하는지", stool: "변이 어떤 모양·색이면 다시 와야 하는지", meal: "밥을 덜 먹는 게 며칠까지면 지켜봐도 되는지",
  water: "물은 어느 정도 마시는지 보면 되는지", energy: "기운이 어느 정도로 없으면 바로 와야 하는지", urine: "소변은 무엇을 보고 다시 오면 되는지",
};
const GENERAL_ASKS = ["집에서 더 지켜봐도 되는지, 언제 다시 오면 되는지", "밥과 물은 어떻게 주면 좋은지", "어떤 모습이 보이면 바로 와야 하는지"];
function recLine(r) {
  const d = r.data || {};
  const what = r.type === "symptom" ? [(d.kinds || []).join("·"), d.repeat && d.repeat !== "처음" && `(${d.repeat})`, d.observed].filter(Boolean).join(" ")
    : r.type === "potty" ? [d.stool && d.stool !== "정상" && d.stool !== "안 봄" && `변 ${d.stool}`, d.urine && d.urine !== "정상" && d.urine !== "안 봄" && `소변 ${d.urine}`].filter(Boolean).join(", ")
    : r.type === "meal" ? [d.appetite && d.appetite !== "평소" && `밥 ${d.appetite}`, d.water && d.water !== "평소" && `물 ${d.water}`].filter(Boolean).join(", ")
    : r.type === "vet" ? `병원 ${[d.hospital, d.reason].filter(Boolean).join(" ")}` : r.type === "med" ? `약 ${d.name || ""}` : "";
  const memo = String(r.memo || "").trim();
  const text = [what, memo && !memo.startsWith("하루 체크") && `"${memo.slice(0, 40)}"`].filter(Boolean).join(" ");
  return text ? `${r.at.slice(11, 16)} ${text}` : "";
}
export function sheetTextOf(dogId, ep, today) {
  const rows = [];
  const recs = getRecords(dogId).filter((r) => r.at && r.at.slice(0, 10) >= ep.start && r.at.slice(0, 10) <= today && !String(r.memo || "").startsWith("하루 체크:")).sort((a, b) => a.at.localeCompare(b.at));
  for (let d = ep.start; d <= today; d = plus(d, 1)) {
    const day = getDay(dogId, d);
    const said = day?.status === "usual" ? "평소" : day?.status === "diff" ? (day.note || Object.values(day.picks || {}).join(", ")) : "";
    const more = recs.filter((r) => r.at.slice(0, 10) === d).map(recLine).filter(Boolean);
    const line = [said, ...more, ep.quick?.[d]].filter(Boolean).join(" · ");
    if (line) rows.push(`- ${md(d)} | ${line}`);
  }
  const asks = [...new Set([...Object.keys(ep.picks).map((id) => ASK_BY[id]).filter(Boolean), ...GENERAL_ASKS])].slice(0, 4);
  return ["기록으로 보면:", ...rows, "물어볼 것:", ...asks.map((x) => `- ${x}`)].join("\n");
}
// 아픈 날 비서 판단(12/11): 플러스는 늘, 무료는 맛보기 기간에 한 번(서버도 강아지마다 한 번만 — 여기 aiUsed는 화면용)
export function aiAllowed(dogId) {
  if (!sickOn()) return false;
  const mine = read()[dogId] || {};
  return isPlus(dogId) || (Boolean(mine.ep) && mine.taste === mine.ep.start && !mine.aiUsed) || (!mine.taste && !mine.aiUsed);
}
export function markAiUsed(dogId, today) { const mine = read()[dogId] || {}; if (!isPlus(dogId) && !mine.aiUsed) save(dogId, { ...mine, aiUsed: today, taste: mine.taste || mine.ep?.start }); }
// ① 받은 판단은 이번 아픈 기간에 붙여 둔다(폰·백업) → 띠·한마디에서 다시 보기(AI 다시 안 부름). 끝난 기간에도 남음
const hhmm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
export function saveJudge(dogId, today, q, answer) {
  markAiUsed(dogId, today);
  const mine = read()[dogId] || {};
  if (mine.ep && answer) save(dogId, { ...mine, ep: { ...mine.ep, judge: { at: `${today}T${hhmm()}`, q, answer } } });
}
export const judgeOf = (dogId) => read()[dogId]?.ep?.judge || null;
const PART = (h) => (h < 5 ? "새벽" : h < 11 ? "아침" : h < 17 ? "낮" : h < 21 ? "저녁" : "밤");
export const judgeWhen = (j) => `${md(j.at.slice(0, 10))} ${PART(Number(j.at.slice(11, 13)))}`;
// 띠·한마디 단추: 받은 판단이 있으면 다시 보기, 없고 쓸 수 있으면 묻기
export const askMode = (dogId) => (!sickOn() ? null : judgeOf(dogId) ? "replay" : aiAllowed(dogId) ? "ask" : null);
// 다시 보기 화면의 [오늘 상태로 새로 묻기]: 플러스 · 판단이 어제 이전 · 아직 아픈 중
export const canAskAgain = (dogId, today) => { const mine = read()[dogId] || {}; return isPlus(dogId) && Boolean(mine.ep && !mine.ep.end && mine.ep.judge && mine.ep.judge.at.slice(0, 10) < today); };

// ② 묻기 전에 세 가지(오늘 몇 번 · 기운 · 밥·물). 오늘 체크에 이미 고른 줄은 뺀다. 답은 이번 기간 quick[오늘]에 — 질문·병원에 보여 줄 한 장에 들어감
const COUNTS = ["없음", "1번", "2번", "3번+"];
export function quickRows(dogId, today) {
  const ep = read()[dogId]?.ep;
  if (!ep || ep.end || ep.quick?.[today]) return [];
  const [id, label = ""] = Object.entries(ep.picks)[0] || [];
  const picked = getDay(dogId, today)?.status === "diff" ? getDay(dogId, today).picks : {};
  const first = id === "vomit" ? (/기침/.test(label) ? ["count", "오늘 몇 번 기침했어?", COUNTS, "기침"] : /숨/.test(label) ? ["count", "오늘도 숨이 가빴어?", ["아니", "조금", "계속"], "숨 가쁨"] : ["count", "오늘 몇 번 토했어?", COUNTS, "토"])
    : id === "stool" ? ["count", "오늘 변은 몇 번 그랬어?", COUNTS, "변"]
    : id === "urine" ? ["count", "오늘 쉬는 몇 번 그랬어?", COUNTS, "쉬"]
    : ["count", "오늘도 그랬어?", ["아니", "조금", "계속"], label || "증상"];
  return [first, !picked.energy && ["energy", "기운은?", ["평소", "조금 덜", "축 처짐"], "기운"], !picked.meal && !picked.water && ["meal", "밥·물은?", ["평소", "조금", "안 먹음"], "밥·물"]]
    .filter(Boolean).map(([key, q, opts, short]) => ({ key, q, opts, short }));
}
export function saveQuick(dogId, today, rows, ans) {
  const mine = read()[dogId] || {};
  if (!mine.ep) return "";
  const note = String(ans.note || "").replace(/\s+/g, " ").trim().slice(0, 120); // 보호자 한마디(선택): "뭘 주워 먹은 것 같아", "주말이라 병원이 닫았어"
  const text = [...rows.filter((r) => ans[r.key]).map((r) => `${r.short} ${ans[r.key]}`), note && `보호자 말 "${note}"`].filter(Boolean).join(" · ");
  if (text) save(dogId, { ...mine, ep: { ...mine.ep, quick: { ...(mine.ep.quick || {}), [today]: text } } });
  return text;
}
export const quickUrgent = (ans) => ans.energy === "축 처짐" || ans.meal === "안 먹음";
// 비서에게 보낼 질문: 아픈 기간을 날짜·답으로 풀어서(비서는 기록 전체도 따로 받는다)
export function aiQuestionOf(dogId, today) {
  const ep = read()[dogId]?.ep;
  if (!ep) return "";
  const n = dayOf(today) - dayOf(ep.start);
  const SAID = { healed: "다 나았어", same: "아직 조금 그래", worse: "더 심해졌어" }; // 보호자가 고른 말 그대로(12/11 견본: "16일엔 조금"을 '16일에 조금 토함'으로 읽었음)
  const said = [ep.a.d3 && `${md(ep.a.d3)}에 어떠냐고 물었을 땐 "${SAID[ep.a[3]]}"라고 했어`, ep.a.d7 && `${md(ep.a.d7)}엔 "${SAID[ep.a[7]]}"라고 했어`].filter(Boolean).join(", ");
  return `${n ? `${md(ep.start)}부터` : "오늘"} 이런 모습이 있었어: ${Object.values(ep.picks).join(", ")}.${said ? ` ${said}.` : ""}${n ? ` 오늘로 ${n + 1}일째야.` : ""}${ep.quick?.[today] ? ` 오늘 상태: ${ep.quick[today]}.` : ""}${getDay(dogId, today)?.status === "usual" && !ep.a.d3 && !ep.a.d7 ? " 오늘은 평소 같다고 체크했어." : ""} 지금 병원에 가야 할지, 집에서 무엇을 지켜보면 될지 내 기록을 보고 알려 줘.`;
}
export const sheetQuestionOf = (ep) => `${md(ep.start)}부터 ${Object.values(ep.picks).join(", ")} — 집에서 어떻게 지켜보면 될까요?`;
export const sheetAllowed = (dogId, ep) => { const mine = read()[dogId] || {}; return isPlus(dogId) || mine.taste === ep.start; };

// 체크 뒤 한마디(오늘 답한 날, 또는 끝난 뒤 처음 체크한 날 한 번 권유). { key, text, go: "vet"|"worse"|"plus"|"sheet" }
export function sickRemark(dogId, today) {
  if (!sickOn()) return null;
  let mine = read()[dogId] || {};
  if ((!mine.ep || mine.ep.end) && getDay(dogId, today)?.status === "diff") mine = episodeOf(dogId, today, getRecords(dogId)).mine; // ③ 첫날: 방금 체크로 기간이 막 생겼을 수 있음
  const ep = mine.ep;
  if (!ep) return null;
  const stage = ep.a.d7 === today ? 7 : ep.a.d3 === today ? 3 : 0;
  // ③ 첫날 입구: 병원에 물어볼 신호(빨강·주황)를 고른 날 — 다음 날 띠까지 기다리지 않게. 경고 줄은 그대로 둔다(key가 sick:이 아님)
  // 12/12: 빨강 신호만(한 번 토함·설사처럼 흔한 주황은 다음 날 띠부터 — 무료 맛보기가 하루 지나면 괜찮을 날에 쓰이지 않게)
  if (!stage && !ep.end && ep.start === today && Object.entries(ep.picks).some(([id, l]) => opt(id, l)?.red) && askMode(dogId)) {
    return { key: `sickfirst:${today}`, text: `오늘 ${saidOf(ep.picks, "구나")}. 걱정되지? 지금까지 적은 걸 보고 병원에 갈지 같이 봐 줄게.`, go: "ask" };
  }
  if (!stage) {
    // 맛보기로 끝까지 챙긴 무료 — 다 나아서 끝난 다음 날부터 사흘 안, 처음 체크한 날 한 번(아픈 동안·심해졌던 기간엔 권하지 않음)
    const gap = ep.end ? dayOf(today) - dayOf(ep.end) : 0;
    const offer = ep.end && ep.how !== "quiet" && !worsened(ep) && !isPlus(dogId) && mine.taste === ep.start && gap >= 1 && gap <= 3 && (!mine.offered || mine.offered === today);
    if (!offer) return null;
    if (!mine.offered) save(dogId, { ...mine, offered: today });
    return { key: `sick-offer:${ep.start}`, text: "지난번처럼 아플 때 내가 먼저 물어보고, 기록 보고 병원 갈지도 같이 봐 줄까? 플러스면 아플 때마다 그렇게 챙겨 줘.", go: "plus" };
  }
  const ans = ep.a[stage];
  if (ans === "worse") return { key: `sick:${stage}`, text: stage === 7 ? "일주일이 지났는데 더 심해졌구나. 병원에 꼭 물어보자. 그동안 적은 건 병원용 기록에 다 있어." : "더 심해졌구나. 이럴 땐 병원에 물어보는 게 좋아. 그동안 적은 건 병원용 기록에 다 있어.", go: "worse" };
  if (ans === "healed") return { key: `sick:${stage}`, text: "다 나았다니 다행이다! 걱정해 줘서 고마워." };
  if (stage === 3) return { key: "sick:3", text: `알려 줘서 고마워. 같이 지켜보자. ${md(plus(ep.start, 7))}에 또 물어볼게.`, go: sheetAllowed(dogId, ep) ? "sheet" : "vet" };
  return { key: "sick:7", text: "일주일이 지났는데 아직이구나. 이 정도 이어지면 병원에 한번 물어보자.", go: sheetAllowed(dogId, ep) ? "sheet" : "vet" };
}

// 비서 탭 위 띠(지켜볼 만한 기간만, 시작한 다음 날부터 · 끝난 날은 정리 한 줄). { sub, title, end: 단추를 보일지, worse }
export function sickStrip(dogId, today, records = []) {
  if (!sickOn()) return null;
  const { ep, mine, closed } = episodeOf(dogId, today, records);
  const done = ep ? null : (closed || mine.ep);
  if (done) {
    if (done.end !== today || done.how === "quiet" || done.how === "usual" || !watchWorthy(done)) return null;
    return { done: true, sub: done.how === "week" ? "일주일 정리" : "다 나았어요", title: `${md(done.start)}~${md(done.end)} ${labelsOf(done.picks)}` };
  }
  if (!ep || ep.start >= today || !watchWorthy(ep)) return null;
  const n = dayOf(today) - dayOf(ep.start);
  const due = stageOf(ep, today) && !ep.a[stageOf(ep, today)] && !getDay(dogId, today); // 오늘 물을 차례(아직 체크 전)
  const next = !full(dogId, mine, ep) ? "" : due ? today : !ep.a[3] && n < 3 ? plus(ep.start, 3) : !ep.a[7] && n < 7 ? plus(ep.start, 7) : "";
  return {
    sub: worsened(ep) ? "병원에 물어보는 게 좋아요" : next === today ? "오늘 어떤지 물어볼게" : next ? `${md(next)}에 다시 물어볼게` : "지켜보는 중 · 병원용 기록에 모여 있어요",
    title: `${labelsOf(ep.picks)} · ${md(ep.start)}부터`,
    end: Boolean(getDay(dogId, today)), // 오늘 체크를 마친 뒤에만 — 그전엔 체크 말풍선의 [다 나았어]로
    worse: worsened(ep),
  };
}

// 3·7일째 하루 체크 알림 문구(약속도 건강 얘기도 없이) — notifications가 check 알림의 special로 넣는다. { [date]: true }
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

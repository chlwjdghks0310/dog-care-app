// 비서 빠른 답(여름이 말투, 11/26)의 글 → 화면 칸. server/index.js의 /api/ask가 쓴다.
// 다음 질문 단추: 보호자가 비서(강아지)에게 물을 말만 남긴다. "귀 냄새 나?", "토했어?"처럼 강아지가 보호자에게 묻는 말은
// 눌러도 말이 안 돼서 버린다 — 보호자가 궁금해할 때 쓰는 낱말(왜·언제·어떻게·해도 돼 등)이 있어야 통과(11/27)
// 12/2: 눌러도 비서가 답할 수 없는 질문도 버린다 — 약·먹일 것("뭐 먹여?", "약 먹여도 돼?")과 이 강아지 맞춤 양·목표("하루 밥 양은 얼마야?", "몸무게는 얼마가 좋아?")
const CANT_ANSWER = /먹여|(?<![예절계요])약(?![간속])|몸무게|체중|밥\s?양|사료\s?양|급여량|칼로리|kcal/;
export const ownerAsks = (q) => !CANT_ANSWER.test(q) && !/언제부터|(랬|했|났|였|줬|봤|갔|먹었|없|있)어\?$|없지\?$|있지\?$/.test(q) && /왜|언제|어떻게|어떡|얼마|어디|뭐|뭘|무엇|무슨|누구|어느|어떤|몇|해도|야 해|야 돼|가야|돼\?|될까|되나|해야|괜찮|줄까|갈까|할까|바꿀까|맞아\?|기록|지난|다음/.test(q);
// 걸러 내고 단추가 모자라면 언제 눌러도 말이 되는 질문으로 채운다(11/27 사용자: "또 다른 건 먹은 건 없어?" 같은 단추가 남아 있었다).
// 모두 보호자가 묻는 말이고, 비서가 기록·일반 돌봄으로 답할 수 있는 것. 방금 한 질문과 같은 건 뺀다
const SAFE_NEXT = ["집에서 뭘 해 줄까?", "언제까지 지켜봐?", "병원 가야 해?", "뭘 조심해야 해?"];
const SAFE_NEXT_ER = ["가는 동안 뭘 해 줄까?", "병원에 뭘 챙겨 가?"]; // 응급 답 뒤
export function fillNext(next, { question = "", say = "" } = {}) {
  const pool = /지금 바로 동물병원/.test(say) ? SAFE_NEXT_ER : SAFE_NEXT;
  const norm = (t) => t.replace(/[\s?.!]/g, "");
  const out = [...next];
  for (const q of pool) { if (out.length >= 2) break; if (!out.some((x) => norm(x) === norm(q)) && norm(q) !== norm(question)) out.push(q); }
  return out.slice(0, 2);
}
// 답 속 날짜("11/24", "11월 24일") 가운데 근거에 그 날짜가 없는 것 — 기록에 없는 지난 일을 지어냈다는 신호(11/27)
export function strayDates(text, source) {
  const norm = (t) => new Set([...String(t).replace(/\d{4}[-.](\d{1,2})[-.](\d{1,2})/g, " $1/$2 ").matchAll(/(?<!\d)(\d{1,2})\s*(?:\/|월\s*)(\d{1,2})(?!\d)/g)].map((m) => `${Number(m[1])}/${Number(m[2])}`));
  const have = norm(source);
  return [...norm(text)].filter((d) => !have.has(d));
}
// 답을 칸으로 나눈다(틀이 어긋나면 전체를 say로 — 화면이 비지 않게)
export function splitDog(text) {
  const L = "말|이유|해 줄 것|병원|다음 질문";
  const grab = (label) => text.match(new RegExp(`(?:^|\\n)${label}:[ \\t]*([\\s\\S]*?)(?=\\n(?:${L}):|$)`))?.[1]?.trim() || "";
  const items = (t) => t.split("\n").map((l) => l.replace(/^\s*(?:[-•·*]|\d+[.)])\s*/, "").trim()).filter(Boolean).slice(0, 4);
  const lead = grab("말");
  const why = items(grab("이유")), acts = items(grab("해 줄 것"));
  const vet = grab("병원").replace(/^(없음|없어|해당 없음|-)\.?$/, ""); // 병원 얘기가 필요 없는 질문
  const next = grab("다음 질문").split("|").map((q) => q.replace(/^["'“”\s]+|["'“”\s]+$/g, "")).filter((q) => q && q.length <= 24 && ownerAsks(q)).slice(0, 2);
  if (!lead) return { say: text.replace(/^(말|이유|해 줄 것|병원|다음 질문):\s*/gm, "").trim(), lead: "", why: [], acts: [], vet: "", next: [] };
  // say = 예전 화면(빌드 1·2)용 한 덩어리. 새 화면은 lead·why·acts를 칸으로 그린다(11/28)
  const say = [lead, ...why.map((w) => `- ${w}`), ...acts.map((w) => `- ${w}`)].join("\n");
  return { say, lead, why, acts, vet, next };
}
// 이어 묻기·지난 대화: 앱이 보낸 [{ q, a }]를 길이만 잘라 쓴다(모양이 이상한 건 버림)
export const turnsOf = (list, max, qLen, aLen) => (Array.isArray(list) ? list : []).filter((t) => t && typeof t.q === "string" && typeof t.a === "string" && t.q.trim() && t.a.trim()).slice(-max).map((t) => ({ q: t.q.trim().slice(0, qLen), a: t.a.trim().slice(0, aLen) }));

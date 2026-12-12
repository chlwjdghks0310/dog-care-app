// 아픈 날 먼저 챙기기(12/11 3차, 견주 입장): 별일 아니면 조용히 · 3·7일째 묻기 · '아직 조금'은 새 기록 없음 · 중간 증상 합침 · 평소 이틀이면 끝 ·
// 띠는 지켜볼 만한 기간만·다음 날부터·[괜찮아졌어요]는 체크 뒤 · 심해지면 안 끝냄 · 한 장 · 알림 날짜 · 권유는 다 나은 뒤 한 번
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis; globalThis.dispatchEvent = () => {}; globalThis.addEventListener = () => {}; globalThis.CustomEvent = class { constructor(t, o) { this.type = t; Object.assign(this, o); } };
store["dogcare-operator-v1"] = "1"; // 운영자 폰에서만 켜짐
const sc = await import("../src/services/sickCare.js");
const dc = await import("../src/services/dailyCheck.js");
const { getRecords, saveRecord, newRecordId } = await import("../src/services/records.js");
const recs = (id) => getRecords(id);

// ── 토함(병원 신호 있음): 13일 토함 → 띠는 다음 날부터 → 15일 설사(합침) → 16일 먼저 묻기
dc.saveDiff("d1", "2026-12-13", { vomit: "토함" });
saveRecord("d1", { id: newRecordId(), type: "symptom", at: "2026-12-13T09:10", data: { kinds: ["구토"], repeat: "처음", observed: "노란 거품" }, memo: "", photos: [] });
assert.equal(sc.sickStrip("d1", "2026-12-13", recs("d1")), null, "아픈 그날엔 띠 없음(한마디가 이미 말함)");
assert.equal(sc.sickAskFor("d1", "2026-12-14", recs("d1")), null, "1일째는 원래 '어제' 질문");
let st = sc.sickStrip("d1", "2026-12-14", recs("d1"));
assert.equal(st.title, "토함 · 13일부터"); assert.equal(st.sub, "16일에 다시 물어볼게"); assert.equal(st.end, false, "체크 전엔 [괜찮아졌어요] 없음");
dc.saveDiff("d1", "2026-12-15", { stool: "설사" });
assert.deepEqual(sc.sickAlarmDates(["d1"], "2026-12-15"), { "2026-12-16": true, "2026-12-20": true });
let a = sc.sickAskFor("d1", "2026-12-16", recs("d1"));
assert.equal(a.stage, 3); assert.equal(a.text, "13일부터 토했고 설사를 했잖아. 사흘 지났는데 지금은 어때?");
const before = recs("d1").length;
sc.answerSick("d1", "2026-12-16", 3, "same");
assert.equal(recs("d1").length, before, "'아직 조금'은 새 증상 기록을 만들지 않음");
assert.equal(dc.getDay("d1", "2026-12-16").note, sc.SAME_NOTE);
assert.equal(sc.sickAskFor("d1", "2026-12-16"), null, "답한 날은 다시 안 물음");
// ② 묻기 전에 세 가지 → 질문·한 장에
const rows = sc.quickRows("d1", "2026-12-16");
assert.deepEqual(rows.map((x) => x.q), ["오늘 몇 번 토했어?", "기운은?", "밥·물은?"]);
assert.equal(sc.saveQuick("d1", "2026-12-16", rows, { count: "1번", energy: "평소", meal: "조금" }), "토 1번 · 기운 평소 · 밥·물 조금");
assert.deepEqual(sc.quickRows("d1", "2026-12-16"), [], "오늘 이미 답했으면 다시 안 물음");
assert.equal(sc.quickUrgent({ energy: "축 처짐" }), true);
assert.match(sc.aiQuestionOf("d1", "2026-12-16"), /오늘로 4일째야\. 오늘 상태: 토 1번 · 기운 평소 · 밥·물 조금\./);
assert.match(sc.sheetTextOf("d1", sc.currentEpisode("d1"), "2026-12-16"), /- 16일 \| 아직 조금\(보호자 답\) · 토 1번 · 기운 평소 · 밥·물 조금/);
assert.equal(sc.aiQuestionOf("d1", "2026-12-16"), "13일부터 이런 모습이 있었어: 토함, 설사. 16일에 어떠냐고 물었을 땐 \"아직 조금 그래\"라고 했어. 오늘로 4일째야. 오늘 상태: 토 1번 · 기운 평소 · 밥·물 조금. 지금 병원에 가야 할지, 집에서 무엇을 지켜보면 될지 내 기록을 보고 알려 줘.");
assert.equal(sc.aiAllowed("d1"), true, "첫 아픈 기간 = 비서 판단 맛보기");
assert.equal(sc.askMode("d1"), "ask");
sc.saveJudge("d1", "2026-12-16", "질문", "결론:\n지켜봐요");
assert.equal(sc.aiAllowed("d1"), false, "맛보기는 한 번");
assert.equal(sc.askMode("d1"), "replay", "① 받은 판단은 다시 보기");
assert.equal(sc.judgeOf("d1").answer, "결론:\n지켜봐요");
assert.match(sc.judgeWhen(sc.judgeOf("d1")), /^16일 (새벽|아침|낮|저녁|밤)$/);
assert.equal(sc.canAskAgain("d1", "2026-12-17"), false, "무료는 새로 묻기 없음");
let r = sc.sickRemark("d1", "2026-12-16");
assert.equal(r.text, "알려 줘서 고마워. 같이 지켜보자. 20일에 또 물어볼게."); assert.equal(r.go, "sheet", "맛보기 기간은 한 장 단추");
const sheet = sc.sheetTextOf("d1", sc.currentEpisode("d1"), "2026-12-16");
assert.match(sheet, /- 13일 \| 토함 · 09:10 구토 노란 거품/, "직접 적은 기록(시각·관찰)도 한 장에");
assert.match(sheet, /- 16일 \| 아직 조금\(보호자 답\)/);
assert.match(sheet, /- 토한 횟수나 모양이 어떠면 바로 다시 와야 하는지/, "고른 증상에 맞는 질문");
st = sc.sickStrip("d1", "2026-12-16", recs("d1"));
assert.equal(st.title, "토함·설사 · 13일부터"); assert.equal(st.end, true, "체크한 뒤엔 [괜찮아졌어요]");
// 20일(7일째) 다 나았어 → 그날 띠는 정리 한 줄, 권유는 그날 없고 다음 체크한 날 한 번
a = sc.sickAskFor("d1", "2026-12-20", recs("d1"));
assert.equal(a.stage, 7); assert.equal(a.text, "13일부터 일주일이 지났어. 이제 좀 어때?");
sc.answerSick("d1", "2026-12-20", 7, "healed");
assert.equal(sc.sickRemark("d1", "2026-12-20").text, "다 나았다니 다행이다! 걱정해 줘서 고마워.");
assert.equal(sc.sickRemark("d1", "2026-12-20").go, undefined, "아픈 날엔 권유 없음");
assert.deepEqual(sc.sickStrip("d1", "2026-12-20", recs("d1")), { done: true, sub: "다 나았어요", title: "13일~20일 토함·설사" });
assert.equal(sc.sickStrip("d1", "2026-12-21", recs("d1")), null);
dc.saveUsual("d1", "2026-12-21");
r = sc.sickRemark("d1", "2026-12-21");
assert.equal(r.go, "plus"); assert.equal(sc.sickRemark("d1", "2026-12-21").text, r.text, "다시 그려도 같은 말");
assert.equal(sc.sickRemark("d1", "2026-12-22"), null, "권유는 한 번만");

// 두 번째 아픈 기간(무료, 맛보기 씀): 묻지 않음 · 띠는 똑같이(플러스 얘기 없음) · 알림도 안 바꿈
dc.saveDiff("d1", "2026-12-25", { stool: "설사" });
assert.equal(sc.sickAskFor("d1", "2026-12-28", recs("d1")), null);
st = sc.sickStrip("d1", "2026-12-28", recs("d1"));
assert.equal(st.sub, "지켜보는 중 · 병원용 기록에 모여 있어요"); assert.ok(!JSON.stringify(st).includes("플러스"));
assert.deepEqual(sc.sickAlarmDates(["d1"], "2026-12-28"), {});

// ── 별일 아님: 한 번 무른 변 → 띠 없음 · 평소 이틀이면 3일째에 안 물음
dc.saveDiff("d2", "2026-12-13", { stool: "무름" });
assert.equal(sc.sickStrip("d2", "2026-12-14", recs("d2")), null, "가벼운 한 번은 띠 없음");
dc.saveUsual("d2", "2026-12-14"); dc.saveUsual("d2", "2026-12-15");
assert.equal(sc.sickAskFor("d2", "2026-12-16", recs("d2")), null);
assert.equal(sc.sickStrip("d2", "2026-12-16", recs("d2")), null, "평소로 끝난 건 정리 띠도 없음");
// 가벼운 것도 이틀 넘게 이어지면 띠
dc.saveDiff("d7", "2026-12-13", { energy: "덜 놂" }); dc.saveDiff("d7", "2026-12-14", { energy: "덜 놂" });
assert.equal(sc.sickStrip("d7", "2026-12-15", recs("d7")).title, "덜 놂 · 13일부터");

// ── 더 심해짐: 끝내지 않고 띠로 병원 안내, 7일째 말도 달라짐, 14일 넘으면 조용히 닫힘
dc.saveDiff("d3", "2026-12-13", { meal: "안 먹음" });
a = sc.sickAskFor("d3", "2026-12-16", recs("d3"));
assert.equal(a.text, "13일에 밥을 안 먹었잖아. 사흘 지났는데 지금은 어때?");
sc.answerSick("d3", "2026-12-16", 3, "worse");
assert.equal(sc.sickRemark("d3", "2026-12-16").go, "worse");
assert.equal(sc.sickStrip("d3", "2026-12-17", recs("d3")).sub, "병원에 물어보는 게 좋아요");
assert.equal(sc.sickAskFor("d3", "2026-12-20", recs("d3")).text, "13일부터 일주일이야. 병원은 다녀왔어? 지금은 어때?");
sc.answerSick("d3", "2026-12-20", 7, "worse");
assert.ok(!sc.currentEpisode("d3").end, "7일째 더 심해져도 안 끝남");
assert.ok(sc.sickStrip("d3", "2026-12-24", recs("d3")).worse);
assert.equal(sc.sickStrip("d3", "2026-12-28", recs("d3")), null, "14일 넘으면 조용히 닫힘");
// 띠 [괜찮아졌어요]
dc.saveDiff("d8", "2026-12-13", { vomit: "토함" });
sc.sickAskFor("d8", "2026-12-14");
sc.endSick("d8", "2026-12-15");
assert.equal(sc.sickAskFor("d8", "2026-12-16", recs("d8")), null);
// ③ 첫날 입구: 병원 신호(빨강·주황)를 고른 날 바로 · 가벼운 건 없음
dc.saveDiff("d9", "2026-12-13", { stool: "피·검은 변" });
r = sc.sickRemark("d9", "2026-12-13");
assert.equal(r.go, "ask"); assert.equal(r.text, "오늘 변에 피가 보였구나. 걱정되지? 지금까지 적은 걸 보고 병원에 갈지 같이 봐 줄게.");
assert.ok(!r.key.startsWith("sick:"), "경고 줄은 그대로 보이게");
dc.saveDiff("d10", "2026-12-13", { energy: "덜 놂" });
assert.equal(sc.sickRemark("d10", "2026-12-13"), null, "가벼운 건 첫날 입구 없음");
dc.saveDiff("d11", "2026-12-13", { vomit: "토함" });
assert.equal(sc.sickRemark("d11", "2026-12-13"), null, "한 번 토함(주황)은 첫날 입구 없음 — 다음 날 띠부터");
dc.saveDiff("d12", "2026-12-13", { vomit: "여러 번 토함" });
assert.equal(sc.sickRemark("d12", "2026-12-13").go, "ask", "여러 번 토함(빨강)은 첫날 바로");
assert.equal(sc.saveQuick("d12", "2026-12-13", sc.quickRows("d12", "2026-12-13"), { count: "3번+", note: "  뭘 주워 먹은\n 것 같아 " }), "토 3번+ · 보호자 말 \"뭘 주워 먹은 것 같아\"");
// 아픈 쪽이 아닌 다른 점은 시작 안 함
dc.saveDiff("d4", "2026-12-13", { meal: "많이 먹음" });
assert.equal(sc.sickAskFor("d4", "2026-12-16"), null);
// 7일째를 놓치고 열흘째 → 조용히 닫힘
dc.saveDiff("d5", "2026-12-01", { energy: "덜 놂" });
assert.equal(sc.sickAskFor("d5", "2026-12-04").stage, 3);
assert.equal(sc.sickAskFor("d5", "2026-12-11"), null);
assert.equal(sc.sickStrip("d5", "2026-12-11"), null);
// 운영자가 아니면 꺼져 있음
if (new Date().toLocaleDateString("sv-SE") < "2027-01-01") { // 웹은 1/1부터(그 뒤엔 모두 켜짐)
  delete store["dogcare-operator-v1"];
  dc.saveDiff("d6", "2026-12-13", { vomit: "토함" });
  assert.equal(sc.sickAskFor("d6", "2026-12-16"), null);
}
console.log("sick-care ok");

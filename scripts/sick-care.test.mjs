// 아픈 날 먼저 챙기기(12/11 2차): 3·7일째 묻기 · 답 저장('아직 조금'은 새 기록 없음) · 중간 증상 합침 · 평소 이틀이면 끝 · 띠 · 한 장 · 알림 날짜 · 권유는 끝난 뒤 한 번
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis; globalThis.dispatchEvent = () => {}; globalThis.addEventListener = () => {}; globalThis.CustomEvent = class { constructor(t, o) { this.type = t; Object.assign(this, o); } };
store["dogcare-operator-v1"] = "1"; // 운영자 폰에서만 켜짐
const sc = await import("../src/services/sickCare.js");
const dc = await import("../src/services/dailyCheck.js");
const { getRecords } = await import("../src/services/records.js");
const recs = (id) => getRecords(id);

// 13일 토함 → 14일(1일째)은 원래 '어제' 질문 → 15일 설사(합침) → 16일 먼저 묻기
dc.saveDiff("d1", "2026-12-13", { vomit: "토함" });
assert.equal(sc.sickAskFor("d1", "2026-12-14"), null);
dc.saveDiff("d1", "2026-12-15", { stool: "설사" });
assert.deepEqual(sc.sickAlarmDates(["d1"], "2026-12-15"), { "2026-12-16": true, "2026-12-20": true });
let a = sc.sickAskFor("d1", "2026-12-16", recs("d1"));
assert.equal(a.stage, 3); assert.equal(a.text, "13일부터 토했고 설사를 했잖아. 사흘 지났는데 지금은 어때?");
const before = recs("d1").length;
sc.answerSick("d1", "2026-12-16", 3, "same");
assert.equal(recs("d1").length, before, "'아직 조금'은 새 증상 기록을 만들지 않음");
assert.equal(dc.getDay("d1", "2026-12-16").note, sc.SAME_NOTE);
assert.equal(sc.sickAskFor("d1", "2026-12-16"), null, "답한 날은 다시 안 물음");
let r = sc.sickRemark("d1", "2026-12-16");
assert.equal(r.text, "알려 줘서 고마워. 같이 지켜보자. 20일에 또 물어볼게."); assert.equal(r.go, "sheet", "맛보기 기간은 한 장 단추");
assert.match(sc.sheetTextOf("d1", sc.currentEpisode("d1"), "2026-12-16"), /- 16일 \| 아직 조금\(보호자 답\)/);
let st = sc.sickStrip("d1", "2026-12-17", recs("d1"));
assert.equal(st.text, "토함 외 나흘 지남"); assert.equal(st.sub, "20일에 다시 물어볼게"); assert.equal(st.plusHint, false);
// 20일(7일째) 다 나았어 → 권유는 그날 없고, 다음 체크한 날 한 번
a = sc.sickAskFor("d1", "2026-12-20", recs("d1"));
assert.equal(a.stage, 7); assert.equal(a.text, "13일부터 일주일이 지났어. 이제 좀 어때?");
sc.answerSick("d1", "2026-12-20", 7, "healed");
assert.equal(sc.sickRemark("d1", "2026-12-20").text, "다 나았다니 다행이다! 걱정해 줘서 고마워.");
assert.equal(sc.sickRemark("d1", "2026-12-20").go, undefined, "아픈 날엔 권유 없음");
assert.equal(sc.sickStrip("d1", "2026-12-20", recs("d1")).sub, "13일 토함 외 → 16일 조금 → 20일 다 나았어");
dc.saveUsual("d1", "2026-12-21");
r = sc.sickRemark("d1", "2026-12-21");
assert.equal(r.go, "plus"); assert.equal(sc.sickRemark("d1", "2026-12-21").text, r.text, "다시 그려도 같은 말");
assert.equal(sc.sickRemark("d1", "2026-12-22"), null, "권유는 한 번만");

// 두 번째 아픈 기간(무료, 맛보기 씀): 묻지 않고 띠에 작게만, 알림도 안 바꿈
dc.saveDiff("d1", "2026-12-25", { stool: "설사" });
assert.equal(sc.sickAskFor("d1", "2026-12-28", recs("d1")), null);
st = sc.sickStrip("d1", "2026-12-28", recs("d1"));
assert.equal(st.plusHint, true); assert.equal(st.sub, "");
assert.deepEqual(sc.sickAlarmDates(["d1"], "2026-12-28"), {});

// 평소가 이틀 이어지면 저절로 끝(3일째에 안 물음)
dc.saveDiff("d2", "2026-12-13", { meal: "안 먹음" });
dc.saveUsual("d2", "2026-12-14"); dc.saveUsual("d2", "2026-12-15");
sc.sickAskFor("d2", "2026-12-14", recs("d2")); // 기간 시작
assert.equal(sc.sickAskFor("d2", "2026-12-16", recs("d2")), null);
// '더 심해졌어'는 병원(24시) 안내 + 기록은 남김
dc.saveDiff("d3", "2026-12-13", { meal: "안 먹음" });
a = sc.sickAskFor("d3", "2026-12-16", recs("d3"));
assert.equal(a.text, "13일에 밥을 안 먹었잖아. 사흘 지났는데 지금은 어때?");
sc.answerSick("d3", "2026-12-16", 3, "worse");
assert.equal(sc.sickRemark("d3", "2026-12-16").go, "worse");
// 띠 [다 나았어요]
sc.endSick("d3", "2026-12-17");
assert.equal(sc.sickAskFor("d3", "2026-12-20", recs("d3")), null);
// 아픈 쪽이 아닌 다른 점은 시작 안 함
dc.saveDiff("d4", "2026-12-13", { meal: "많이 먹음" });
assert.equal(sc.sickAskFor("d4", "2026-12-16"), null);
// 7일째를 놓치고 열흘째 → 조용히 닫힘
dc.saveDiff("d5", "2026-12-01", { energy: "덜 놂" });
assert.equal(sc.sickAskFor("d5", "2026-12-04").stage, 3);
assert.equal(sc.sickAskFor("d5", "2026-12-11"), null);
assert.equal(sc.sickStrip("d5", "2026-12-11"), null);
// 운영자가 아니면 꺼져 있음
delete store["dogcare-operator-v1"];
dc.saveDiff("d6", "2026-12-13", { vomit: "토함" });
assert.equal(sc.sickAskFor("d6", "2026-12-16"), null);
console.log("sick-care ok");

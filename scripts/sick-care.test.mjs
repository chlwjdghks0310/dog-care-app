// 아픈 날 먼저 챙기기(12/11): 3·7일째 묻기 · 답 저장 · 한마디 · 무료 맛보기 한 번
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis; globalThis.dispatchEvent = () => {}; globalThis.addEventListener = () => {}; globalThis.CustomEvent = class { constructor(t, o) { this.type = t; Object.assign(this, o); } };
store["dogcare-operator-v1"] = "1"; // 운영자 폰에서만 켜짐
const sc = await import("../src/services/sickCare.js");
const dc = await import("../src/services/dailyCheck.js");

// 13일 토함 → 14일(1일째)은 원래 '어제' 질문 → 16일(3일째) 먼저 묻기
dc.saveDiff("d1", "2026-12-13", { vomit: "토함" });
assert.equal(sc.sickAskFor("d1", "2026-12-14"), null);
dc.saveDiff("d1", "2026-12-14", { vomit: "토함" });
let a = sc.sickAskFor("d1", "2026-12-16");
assert.equal(a.kind, "sick"); assert.equal(a.stage, 3); assert.equal(a.text, "13일에 토했잖아. 오늘로 사흘째야. 지금은 어때?");
sc.answerSick("d1", "2026-12-16", 3, "same");
assert.equal(dc.getDay("d1", "2026-12-16").status, "diff");
assert.equal(sc.sickAskFor("d1", "2026-12-16"), null, "답한 날은 다시 안 물음");
assert.equal(sc.sickRemark("d1", "2026-12-16").text, "알려 줘서 고마워. 같이 지켜보자. 20일에 또 물어볼게.");
// 사이 날을 건너뛰고 20일(7일째)
a = sc.sickAskFor("d1", "2026-12-20");
assert.equal(a.stage, 7); assert.equal(a.text, "13일부터 일주일이 지났어. 이제 좀 어때?");
sc.answerSick("d1", "2026-12-20", 7, "healed");
const r = sc.sickRemark("d1", "2026-12-20");
assert.equal(r.text, "다 나았다니 다행이다! 13일 토함 → 16일 조금 → 20일 다 나았어. 걱정해 줘서 고마워. 다음에 아플 때도 이렇게 먼저 챙길까? 플러스면 매번 물어봐.");
assert.equal(r.go, "plus");
assert.equal(sc.sickRemark("d1", "2026-12-20").text, r.text, "다시 그려도 같은 말");

// 두 번째 아픈 기간(무료, 맛보기 씀): 3일째에 묻지 않고 한 줄만
dc.saveDiff("d1", "2026-12-25", { stool: "설사" });
assert.equal(sc.sickAskFor("d1", "2026-12-28"), null);
dc.saveUsual("d1", "2026-12-28");
assert.equal(sc.sickRemark("d1", "2026-12-28").go, "plus");

// '더 심해졌어'는 병원 안내만(권유 없음)
dc.saveDiff("d2", "2026-12-13", { meal: "안 먹음" });
sc.answerSick("d2", "2026-12-16", 3, "worse"); // 기간이 아직 없으면 아무 일 없음
assert.equal(dc.getDay("d2", "2026-12-16"), null);
a = sc.sickAskFor("d2", "2026-12-16");
assert.equal(a.text, "13일에 밥을 안 먹었잖아. 오늘로 사흘째야. 지금은 어때?");
sc.answerSick("d2", "2026-12-16", 3, "worse");
assert.equal(sc.sickRemark("d2", "2026-12-16").go, "vet");
assert.match(sc.sickRemark("d2", "2026-12-16").text, /병원에 물어보는 게 좋아/);
// 아픈 쪽이 아닌 다른 점은 시작 안 함
dc.saveDiff("d3", "2026-12-13", { meal: "많이 먹음" });
assert.equal(sc.sickAskFor("d3", "2026-12-16"), null);
// 7일째를 놓치고 열흘째 → 조용히 닫힘
dc.saveDiff("d4", "2026-12-01", { energy: "덜 놂" });
assert.equal(sc.sickAskFor("d4", "2026-12-04").stage, 3);
assert.equal(sc.sickAskFor("d4", "2026-12-11"), null);
// 운영자가 아니면 꺼져 있음
delete store["dogcare-operator-v1"];
dc.saveDiff("d5", "2026-12-13", { vomit: "토함" });
assert.equal(sc.sickAskFor("d5", "2026-12-16"), null);
console.log("sick-care ok");

// 자세히 듣기 답 나누기(src/services/detailParse.js) — 12/9
import assert from "node:assert/strict";
import { splitSections, blocksOf, inlineOf, watchOf, legacySections, plainOf } from "../src/services/detailParse.js";

const t = `결론:
지금까지 기록으로 보면 ==오늘 당장 병원은 아니에요.== **12/7**부터 지켜봐요.
기록으로 보면:
- 12/5 | 새 사료로 바꿈
- 체중 | 3.9kg
사료를 바꾼 뒤 시작됐어요.
지난번과 비교:
생각해 볼 이유:
## 사료 변경
하루 만에 바꾸면 토할 수 있어요.
## 빈속
노란 물을 토하기도 해요.
집에서 확인할 것:
## 오늘 밤
- 물은 조금씩
| 날 | 예전 | 새 |
|---|---|---|
| 1~2일 | 75% | 25% |
지켜볼 것:
또 토함 | 밥 남김 | 무른 변
병원에 가야 할 신호:
## 지금 바로
- !!피가 섞이면!! 바로 가요
병원에서 할 말:
12/5에 사료를 바꿨어요.
물어볼 것:
- 새 사료 괜찮나요?`;

const S = splitSections(t);
assert.deepEqual(S.map((s) => s.name), ["결론", "기록으로 보면", "지난번과 비교", "생각해 볼 이유", "집에서 확인할 것", "지켜볼 것", "병원에 가야 할 신호", "병원에서 할 말", "물어볼 것"]);
assert.equal(S[2].lines.length, 0); // 빈 칸
const rec = blocksOf(S[1].lines);
assert.deepEqual(rec[0], { date: "12/5", text: "새 사료로 바꿈" });
assert.deepEqual(rec[2], { p: "사료를 바꾼 뒤 시작됐어요." });
const home = blocksOf(S[4].lines);
assert.deepEqual(home[0], { h: "오늘 밤" });
assert.equal(home.filter((b) => b.row).length, 2); // 구분 줄(---)은 빠짐
assert.deepEqual(inlineOf(S[0].lines[0]).map((x) => x.k), ["", "hl", "", "b", ""]);
assert.deepEqual(inlineOf("반쯤 **열린"), [{ t: "반쯤 열린", k: "" }]); // 글이 오는 중 닫히지 않은 표시는 지움
assert.equal(inlineOf("- !!피!! 보이면")[1].k, "warn");
assert.deepEqual(watchOf(S[5].lines), ["또 토함", "밥 남김", "무른 변"]);
const L = legacySections(t);
assert.equal(L.conclusion, "지금까지 기록으로 보면 오늘 당장 병원은 아니에요. 12/7부터 지켜봐요.");
assert.deepEqual(L.reasons, ["사료 변경 — 하루 만에 바꾸면 토할 수 있어요.", "빈속 — 노란 물을 토하기도 해요."]);
assert.deepEqual(L.checks, ["물은 조금씩"]);
assert.equal(L.signs, "피가 섞이면 바로 가요");
assert.equal(plainOf("==a== **b**"), "a b");
// 글이 오는 중(칸 이름이 반만 왔을 때)도 깨지지 않음
assert.equal(splitSections("결론:\n지금은 괜찮아요\n기록으로").length, 1);
console.log("detail-parse ok");

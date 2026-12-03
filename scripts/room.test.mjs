// 방 꾸미기: 시작 2칸 → 체크한 날마다 상자 하나(셋 중 하나, 같은 날 두 번 X) → 서로 다른 날 6번이면 8/8 → 끝나도 내 방은 남음
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis;
globalThis.CustomEvent ||= class { constructor(t) { this.type = t; } };
globalThis.dispatchEvent ||= () => true;
const R = await import("../src/services/room.js");
assert.equal(R.eventOn("2026-12-12"), false, "열기 전엔 아무에게도 안 보임");
assert.equal(R.roomVisible("d1", "2026-12-12"), false);
localStorage.setItem("dogcare-operator-v1", "1"); // 운영자 폰은 먼저 보임
const checks = {};
const check = (d) => { checks[d] = { status: "usual" }; localStorage.setItem("dogcare-daily-check-v1", JSON.stringify({ d1: checks })); };

let r = R.getRoom("d1");
assert.deepEqual(r.own, ["wall", "floor"], "처음엔 벽·바닥 2칸");
assert.equal(R.boxToday("d1", "2026-12-12"), null, "체크 안 한 날은 상자 없음");
check("2026-12-12");
const b = R.boxToday("d1", "2026-12-12");
assert.equal(b.cands.length, 3, "남은 것 중 셋");
assert.deepEqual(R.boxToday("d1", "2026-12-12").cands, b.cands, "같은 날 다시 봐도 같은 셋");
const got = R.openBox("d1", "2026-12-12", () => 0.99);
assert.equal(got, b.cands[2], "고른 상자에서 셋 중 하나");
assert.equal(R.openBox("d1", "2026-12-12"), null, "같은 날 두 번 못 엶");
assert.equal(R.boxToday("d1", "2026-12-12"), null);

for (const d of ["2026-12-13", "2026-12-15", "2026-12-16", "2026-12-20", "2026-12-24"]) { check(d); assert.ok(R.openBox("d1", d)); }
r = R.getRoom("d1");
assert.ok(R.isDone(r), "서로 다른 날 6번 → 8/8");
assert.equal(r.doneAt, "2026-12-24");
assert.equal(new Set(r.own).size, 8, "꽝·중복 없음");
check("2026-12-25");
assert.equal(R.boxToday("d1", "2026-12-25"), null, "다 채우면 상자 없음");

// 이벤트 끝
check("2027-01-01");
assert.equal(R.boxToday("d2", "2027-01-01"), null, "기간 뒤엔 상자 없음");
assert.equal(R.roomVisible("d2", "2027-01-01"), false, "아무것도 안 받은 강아지는 끝나면 방이 안 보임");
assert.equal(R.roomVisible("d1", "2027-01-01"), true, "받은 방은 계속");

// 장면: 숨긴 소품·없는 크리스마스 칸
R.toggleItem("d1", "tree");
assert.ok(!R.sceneOf(R.getRoom("d1")).props.includes("tree"), "숨긴 트리는 안 보임");
const fresh = R.sceneOf({ ...R.getRoom("d9"), wall: "wall", rug: "rug" });
assert.equal(fresh.rug, "", "안 받은 크리스마스 러그는 안 깔림");
assert.equal(fresh.wall, "/room/wall-cranberry.webp", "크랜베리 벽은 처음부터");
console.log("room ok");

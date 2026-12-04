// 방 꾸미기: 시작 2칸 → 체크한 날마다 상자 하나(셋 중 하나, 같은 날 두 번 X) → 서로 다른 날 6번이면 8/8 → 끝나도 내 방은 남음
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis;
globalThis.CustomEvent ||= class { constructor(t) { this.type = t; } };
globalThis.dispatchEvent ||= () => true;
const R = await import("../src/services/room.js");
assert.equal(R.eventOn("2026-12-03"), false, "열기 전엔 아무에게도 안 보임");
assert.equal(R.roomVisible("d1", "2026-12-03"), false);
assert.equal(R.eventOn("2026-12-04"), true, "12/4부터 모두");
globalThis.Capacitor = { isNativePlatform: () => true };
assert.equal(R.eventOn("2026-12-03"), true, "스토어 앱은 날짜로 안 가림(출시 날로 맞춤)");
assert.equal(R.eventOn("2027-01-01"), false, "끝나는 날은 스토어 앱도 같음");
delete globalThis.Capacitor;
localStorage.setItem("mc-off", "1"); // 운영자 폰(통계에서 빼기)은 소품·옷 전부 열림(12/4)
assert.equal(R.getRoom("d0").own.length, R.ITEMS.length + R.CLOTHES.length);
assert.equal(R.isDone(R.getRoom("d0")), true);
localStorage.removeItem("mc-off");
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
// 방을 다 채우면 그다음 상자는 크리스마스 옷(받으면 바로 입음), 9벌 다 받으면 상자 없음
assert.equal(R.wearing(R.getRoom("d1")), "", "아직 옷 안 입음");
assert.equal(R.closetOf(R.getRoom("d1")).n, 1, "방 완성 = 산타 옷 1벌");
const clothDays = ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
for (const d of clothDays) { check(d); const b2 = R.boxToday("d1", d); assert.ok(b2.cands.every(R.isClothes), "옷만 나옴"); const g = R.openBox("d1", d); assert.equal(R.wearing(R.getRoom("d1")), g, "받은 옷을 바로 입음"); }
assert.equal(R.closetOf(R.getRoom("d1")).n, 8);
// 남은 두 벌(테스트용으로 기간을 넘기지 않게 직접 넣음)
R.setRoom("d1", { own: [...R.getRoom("d1").own, ...R.CLOTHES.map((c) => c.id)] });
check("2026-12-30"); R.setRoom("d1", { box: null });
assert.equal(R.boxToday("d1", "2026-12-30"), null, "옷까지 다 모으면 상자 없음");
assert.equal(R.closetOf(R.getRoom("d1")).n, 10);
assert.equal(R.wearing({ ...R.getRoom("d1"), outfit: true }), "santa", "예전 저장값 true = 산타");
assert.equal(R.outfitVideo("elf").idle, "/room/outfits/elf-idle.mp4");
assert.ok(!R.CLOTHES.some((c) => R.ITEMS.some((i) => i.id === c.id) || c.id === "santa"), "옷 id와 방 물건 id가 겹치면 안 됨(트리·트리 모자 사고)");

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
assert.equal(fresh.wall, "/room/wall-cranberry.webp?v=2", "크랜베리 벽은 처음부터");
// 12/4 방 화면: 소품은 at 규칙이 있는 것만, 몰딩 높이·단추 색도 같이
assert.deepEqual(R.sceneOf({ ...R.getRoom("d9"), own: R.ITEMS.map((i) => i.id) }).props.sort(), ["garland", "gifts", "tree", "window", "wreath"]);
assert.ok(fresh.rail > 0.2 && fresh.tone.startsWith("#"), "벽마다 몰딩 높이·색");
for (const w of R.WALLS) assert.ok(typeof w.rail === "number" && w.tone, `벽 ${w.id} 몰딩·색`);
for (const i of R.ITEMS.filter((x) => x.slot === "deco" || x.slot === "prop")) assert.ok(i.at?.on, `소품 ${i.id} 자리 규칙(at)`);
console.log("room ok");

// 방 꾸미기: 시작 2칸 → 체크한 날마다 상자 하나(셋 중 하나, 같은 날 두 번 X) → 서로 다른 날 6번이면 8/8 → 끝나도 내 방은 남음
import assert from "node:assert/strict";
// 1/1: 진짜 오늘 날짜에 기대면 1월부터 겨울 선물 4개가 더해져 실패 → 시험 속 시계를 12/31로 고정하고, 아래에서 1/5로 넘긴다
const RealDate = Date;
const setClock = (at) => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return new RealDate(at).getTime(); } }; };
setClock("2026-12-31T10:00:00+09:00");
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis;
globalThis.CustomEvent ||= class { constructor(t) { this.type = t; } };
globalThis.dispatchEvent ||= () => true;
const R = await import("../src/services/room.js");
assert.equal(R.eventOn("2026-12-03"), false, "열기 전엔 아무에게도 안 보임");
assert.equal(R.roomVisible("d1", "2026-12-03"), true, "자리 방식(12/4 밤 모두): 처음 방이 있어 늘 보임");
assert.equal(R.eventOn("2026-12-04"), true, "12/4부터 모두");
globalThis.Capacitor = { isNativePlatform: () => true };
assert.equal(R.eventOn("2026-12-03"), true, "스토어 앱은 날짜로 안 가림(출시 날로 맞춤)");
assert.equal(R.eventOn("2027-01-01"), false, "끝나는 날은 스토어 앱도 같음");
delete globalThis.Capacitor;
localStorage.setItem("mc-off", "1"); // 운영자 폰(통계에서 빼기)은 소품·옷 전부 열림(12/4)
assert.equal(R.getRoom("d0").own.length, new Set([...R.ITEMS, ...R.CLOTHES, ...R.DECOR].map((i) => i.id)).size, "방 물건까지 전부");
assert.equal(R.isDone(R.getRoom("d0")), true);
localStorage.removeItem("mc-off");
const checks = {};
const check = (d) => { checks[d] = { status: "usual" }; localStorage.setItem("dogcare-daily-check-v1", JSON.stringify({ d1: checks })); };

let r = R.getRoom("d1");
assert.deepEqual(r.own, ["wall", "floor", "f-plant", "d-toys", "f-arch", "d-cushion", "d-bowls"], "처음엔 벽·바닥 + 소품 5개(12/5)");
assert.equal(r.wall, "stripe", "새 방 기본 벽 = 하늘 줄무늬(12/5)");
assert.ok(!Object.values(r.place).includes("f-plant") && !Object.values(r.place).includes("d-toys"), "몬스테라·바구니는 받기만, 꺼내 쓰기(12/5)");
assert.deepEqual(R.storedOf(r).sort(), ["d-toys", "f-plant"], "꺼내 쓸 물건 = 처음 선물 둘");
assert.deepEqual(R.freshOf(r).sort(), ["d-toys", "f-plant"], "처음엔 점 2");
const sid = R.takeOut("d1", "f-plant");
assert.ok(sid && R.getRoom("d1").place[sid] === "f-plant", "꺼내면 맞는 빈자리에");
assert.notEqual(sid, "B1", "아치 창문(W1)을 가리는 자리는 피함");
assert.deepEqual(R.storedOf(R.getRoom("d1")), ["d-toys"]);
R.setPlace("d1", sid, ""); // 되돌리기
R.markSeen("d1");
assert.equal(R.freshOf(R.getRoom("d1")).length, 0, "꾸미기를 열면 점 0");
assert.equal(R.boxToday("d1", "2026-12-12"), null, "체크 안 한 날은 상자 없음");
check("2026-12-12");
const b = R.boxToday("d1", "2026-12-12");
assert.equal(b.cands.length, 0, "고르기 전엔 빈 셋");
const nDecor = R.DECOR.filter((d) => d.cat !== "xmas" && !d.season).length - Object.keys(R.FIRST_PLACE).length - R.STARTER_GIFTS.length;
assert.equal(b.pool.length, 6 + nDecor, "크리스마스 소품 6개 + 아직 없는 방 물건 중에서");
assert.equal(R.openBox("d1", "2026-12-12"), null, "고르기 전엔 못 엶");
assert.equal(R.chooseBox("d1", [b.pool[0], b.pool[0], b.pool[1]], "2026-12-12"), null, "서로 다른 셋이어야");
assert.equal(R.chooseBox("d1", [b.pool[0], b.pool[1], "nope"], "2026-12-12"), null, "받을 수 있는 것만");
const mine = [b.pool[3], b.pool[4], b.pool[5]];
assert.deepEqual(R.chooseBox("d1", mine, "2026-12-12").cands, mine, "고른 셋 저장");
assert.deepEqual(R.boxToday("d1", "2026-12-12").cands, mine, "같은 날 다시 열어도 고른 셋 그대로");
assert.equal(R.chooseBox("d1", b.pool.slice(0, 3), "2026-12-12").cands[0], mine[0], "그날은 다시 못 고름");
const got = R.openBox("d1", "2026-12-12", () => 0.99);
assert.equal(got, mine[2], "고른 셋 중 하나");
assert.equal(R.openBox("d1", "2026-12-12"), null, "같은 날 두 번 못 엶");
assert.deepEqual(R.freshOf(R.getRoom("d1")), [got], "새로 받으면 점 1");
assert.equal(R.boxToday("d1", "2026-12-12"), null);

const room = (id) => R.decorOf(id) && R.decorOf(id).cat !== "xmas";
const xm = (x) => x.pool.filter((id) => !room(id)); // 크리스마스 쪽만 골라 시험
const draw = (d) => { check(d); const x = R.boxToday("d1", d); if (!x.cands.length) { const l = xm(x); R.chooseBox("d1", [...l, ...x.pool.filter(room)].slice(0, 3), d); } return R.openBox("d1", d, () => 0); };
for (const d of ["2026-12-13", "2026-12-15", "2026-12-16"]) assert.ok(draw(d));
assert.equal(R.freshOf(R.getRoom("d1")).length, 4, "안 열고 다음 날 또 받으면 쌓임");
R.markSeen("d1");
for (const d of ["2026-12-20", "2026-12-24"]) assert.ok(draw(d));
r = R.getRoom("d1");
assert.ok(R.isDone(r), "서로 다른 날 6번 → 8/8");
assert.equal(r.doneAt, "2026-12-24");
assert.equal(new Set(r.own).size, r.own.length, "중복 없음");
// 방을 다 채우면 그다음 상자는 크리스마스 옷(받으면 바로 입음), 9벌 다 받으면 상자 없음
assert.equal(R.wearing(R.getRoom("d1")), "", "아직 옷 안 입음");
assert.equal(R.closetOf(R.getRoom("d1")).n, 1, "방 완성 = 산타 옷 1벌");
const clothDays = ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
for (const d of clothDays) { check(d); const b2 = R.boxToday("d1", d); assert.ok(xm(b2).every(R.isClothes), "크리스마스 쪽은 옷만 나옴"); const g = draw(d); assert.equal(R.wearing(R.getRoom("d1")), g, "받은 옷을 바로 입음"); }
assert.equal(R.closetOf(R.getRoom("d1")).n, 8);
// 남은 두 벌(테스트용으로 기간을 넘기지 않게 직접 넣음)
R.setRoom("d1", { own: [...R.getRoom("d1").own, ...R.CLOTHES.map((c) => c.id)] });
check("2026-12-30"); R.setRoom("d1", { box: null });
assert.ok(R.boxToday("d1", "2026-12-30").pool.every(room), "옷까지 다 모으면 방 물건만");
assert.equal(R.closetOf(R.getRoom("d1")).n, 10);
assert.equal(R.wearing({ ...R.getRoom("d1"), outfit: true }), "santa", "예전 저장값 true = 산타");
assert.equal(R.outfitVideo("elf").idle, "/room/outfits/elf-idle.mp4");
assert.ok(!R.CLOTHES.some((c) => R.ITEMS.some((i) => i.id === c.id) || c.id === "santa"), "옷 id와 방 물건 id가 겹치면 안 됨(트리·트리 모자 사고)");

// 이벤트 끝
check("2027-01-01");
assert.equal(R.boxToday("d2", "2027-01-01"), null, "체크 안 하면 상자 없음"); assert.ok(R.boxToday("d1", "2027-01-01").pool.every((id) => room(id) || R.thingOf(id)?.season === "winter"), "기간 뒤엔 방 물건 + 겨울 물건(크리스마스 X)");
assert.equal(R.roomVisible("d2", "2027-01-01"), true, "자리 방식: 방은 늘 남음");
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
// 12/4 밤 자리 방식(운영자 폰 먼저): 자리 11칸, 맞는 것만, 같은 물건 한 곳, 키 큰 가구는 같은 쪽 큰 벽을 가림
assert.equal(R.slotsOn(), true, "12/4 밤 모두에게 켬");
localStorage.setItem("dogcare-room-v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dogcare-room-v1")), old: { own: ["wall", "floor", "tree"], wall: "wall", floor: "floor", rug: "rug", hide: [] } }));
assert.equal(R.freshOf(R.getRoom("old")).length, 0, "예전 방(저장값에 seen 없음)은 점 없음");
let s1 = R.getRoom("s1");
assert.deepEqual(Object.keys(s1.place).sort(), ["F1", "M1", "W1"], "처음 방 = 창문·방석·밥그릇");
assert.deepEqual(Object.keys(R.defaultPlace({ own: R.ITEMS.map((i) => i.id), hide: [] })).sort(), ["B1", "C1", "F1", "F2", "M1", "W1", "W3", "W4"], "크리스마스 소품을 받았으면 그 자리도");
assert.equal(R.SLOTS.length, 11);
for (const d of R.DECOR) assert.ok(d.fits.length && d.h > 0 && d.ar > 0 && d.img, `물건 ${d.id}`);
for (const sl of R.SLOTS) assert.ok(R.DECOR.some((d) => R.fitsSlot(d, sl)), `자리 ${sl.id}에 들어갈 게 있음`);
assert.equal(new Set(R.DECOR.map((d) => d.id)).size, R.DECOR.length, "물건 id 겹침 없음");
R.setRoom("s1", { own: [...R.getRoom("s1").own, ...R.DECOR.map((d) => d.id)] }); // 받았다고 치고
R.setPlace("s1", "B2", "f-sofa");
assert.equal(R.getRoom("s1").place.B2, "f-sofa");
R.setPlace("s1", "F1", "f-sofa");
assert.equal(R.getRoom("s1").place.F1, "d-bowls", "앞 자리에 소파는 안 들어감");
R.setPlace("s1", "B1", "f-sofa");
s1 = R.getRoom("s1");
assert.equal(s1.place.B1, "f-sofa"); assert.equal(s1.place.B2, undefined, "같은 물건은 한 자리에만(옮김)");
R.setPlace("s1", "B2", "f-bookshelf");
assert.deepEqual(R.blockedSlots(R.getRoom("s1").place), { W4: "B2" }, "책장이 오른쪽 큰 벽을 가림");
const before = R.setPlace("s1", "B2", "");
assert.equal(R.getRoom("s1").place.B2, undefined, "비우기"); assert.equal(before.B2, "f-bookshelf", "되돌리기용 전 자리");
// 1월(이벤트 끝)부터: 체크한 날 상자 = 방 물건, 받으면 맞는 빈자리에 바로
assert.deepEqual(R.autoPlace({ B1: "f-sofa" }, "d-house"), { B1: "f-sofa", B2: "d-house" });
assert.deepEqual(R.autoPlace({ F1: "d-bowls", F2: "gifts" }, "d-water"), { F1: "d-bowls", F2: "gifts" }, "빈자리 없으면 그대로");
// 1월 겨울 집(12/7): 1/1부터 크림 판넬·니트 러그·한복 두 벌 선물, 크리스마스 벽 쓰던 방은 겨울 집으로, 상자에 겨울 소품·벽
assert.equal(R.winterOn("2026-12-31"), false); assert.equal(R.winterOn("2027-01-01"), true); assert.equal(R.winterOn("2027-03-01"), false);
assert.ok(R.DECOR.filter((d) => d.season === "winter").every((d) => !R.CLOTHES.some((c) => c.id === d.id) && !R.ITEMS.some((i) => i.id === d.id)), "겨울 id가 다른 것과 안 겹침");
{ const ids = [...R.ITEMS, ...R.CLOTHES, ...R.SEASON_CLOTHES, ...R.DECOR, ...R.WALLS, ...R.RUGS, ...R.FLOORS].map((x) => x.id); for (const x of [...R.SEASON_CLOTHES, ...R.DECOR, ...R.WALLS, ...R.RUGS].filter((x) => x.season)) assert.equal(ids.filter((id) => id === x.id).length, 1, `겨울 id ${x.id}가 다른 것과 겹침`); }
check("2027-01-03");
const wb = R.boxToday("d1", "2027-01-03");
const wn = R.DECOR.filter((d) => d.season === "winter").length + R.WALLS.filter((w) => w.season === "winter").length - 1 + R.SEASON_CLOTHES.filter((c) => c.box).length;
assert.ok(wb && R.DECOR.filter((d) => d.season === "winter").every((d) => wb.pool.includes(d.id)), "1월 상자 = 겨울 소품");
assert.ok(!wb.pool.includes("w2-cream") && wb.pool.includes("w4-forest"), "크림 판넬은 선물이라 상자에 없음, 다른 겨울 벽은 상자");
assert.equal(wb.pool.filter((id) => R.thingOf(id)?.season === "winter").length, wn);
assert.equal(R.thingOf("w4-forest").img, "/room/x/wt-w4-forest.webp", "벽은 작은 그림으로");
assert.ok(["ny-sheep", "ny-party", "ny-sunrise"].every((id) => wb.pool.includes(id)) && !wb.pool.includes("hanbok-girl"), "새해 옷 3벌은 1월 상자, 한복은 선물이라 상자에 없음");
assert.equal(R.isClothes("ny-sheep"), true); assert.equal(R.outfitVideo("ny-party").thinking, "/room/outfits/ny-party-thinking.mp4");
assert.equal(R.isClothes("hanbok-girl"), true); assert.equal(R.outfitVideo("hanbok-boy").idle, "/room/outfits/hanbok-boy-idle.mp4");
assert.equal(R.seasonOk(R.decorOf("j-sled"), { own: [] }, "2027-03-05"), false, "철 지나면 안 가진 겨울 물건은 목록에서 빠짐");
assert.equal(R.seasonOk(R.decorOf("j-sled"), { own: ["j-sled"] }, "2027-03-05"), true, "받은 건 계속");
// 1월이 와도 방은 그대로(12/9 사용자), 선물만 받고 한 번 저장
globalThis.Capacitor = { isNativePlatform: () => true };
{ const all = JSON.parse(localStorage.getItem("dogcare-room-v1")); all.x0 = { own: ["wall", "floor", "rug"], wall: "wall", rug: "rug", floor: "floor", hide: [] }; localStorage.setItem("dogcare-room-v1", JSON.stringify(all)); }
assert.equal(R.getRoom("x0").wall, "wall", "크리스마스 기간엔 안 바꿈"); assert.ok(R.getRoom("x0").own.includes("hanbok-boy"), "선물은 미리");
setClock("2027-01-05T10:00:00+09:00"); // 여기부터 2027-01-05로
// 옷 선물 안내(1/1): 한 번만, 입었거나 겨울 집에서 이미 골랐으면 안 뜸, 답한 날엔 겨울 집 알림도 안 겹침
assert.equal(R.giftAskPending("g1"), true); assert.equal(R.winterAskPending("g1"), true);
R.markGiftAsked("g1"); assert.equal(R.giftAskPending("g1"), false); assert.equal(R.winterAskPending("g1"), false, "같은 날 겹치지 않음");
R.setRoom("g2", { outfit: "hanbok-boy" }); assert.equal(R.giftAskPending("g2"), false, "이미 입음");
R.markWinterAsked("g3", "yes"); assert.equal(R.giftAskPending("g3"), false, "겨울 집에서 고름");
R.setRoom("g4", { hidden: true }); assert.equal(R.giftAskPending("g4"), false, "방 숨김");
{ const all = JSON.parse(localStorage.getItem("dogcare-room-v1")); all.x1 = { own: ["wall", "floor", "rug", "tree"], wall: "wall", rug: "rug", floor: "floor", hide: [], place: { B1: "tree" } }; localStorage.setItem("dogcare-room-v1", JSON.stringify(all)); }
let x = R.getRoom("x1");
assert.equal(x.wall, "wall", "쓰던 크리스마스 벽 그대로"); assert.equal(x.rug, "rug"); assert.ok(x.own.includes("hanbok-girl") && x.own.includes("w2-cream"));
assert.equal(x.place.B1, "tree", "받은 크리스마스 소품은 그대로");
await Promise.resolve();
assert.ok(JSON.parse(localStorage.getItem("dogcare-room-v1")).x1.own.includes("w2-cream"), "선물 한 번 저장");
assert.equal(R.getRoom("새강아지").wall, "stripe", "새 사람은 기본 줄무늬 방");
R.setRoom("x1", { wall: "wall" });
assert.equal(R.getRoom("x1").wall, "wall", "다시 크랜베리를 고르면 그대로");
// 12/9 돌려 놓기: 운영자만, 정면 → 안쪽 → 바깥 → 정면, 왼쪽 자리 안쪽 = 뒤집기, 물건이 바뀌면 정면으로
localStorage.setItem("dogcare-operator-v1", "1");
{ R.setRoom("t1", { place: { B1: "f-sofa", B2: "f-sofa" } }); const B1 = R.SLOTS.find((x) => x.id === "B1"), B2 = R.SLOTS.find((x) => x.id === "B2");
  assert.equal(R.decorAt(R.getRoom("t1"), B1).img, "/room/x2/f-sofa.webp", "기본 정면");
  R.turnNext("t1", "B1"); let r = R.getRoom("t1"); assert.equal(R.turnOf(r, "B1"), "in"); assert.equal(R.decorAt(r, B1).flip, true, "왼쪽 안쪽 = 뒤집기"); assert.equal(R.decorAt(r, B1).img, "/room/x2a/f-sofa.webp");
  R.turnNext("t1", "B2"); r = R.getRoom("t1"); assert.equal(R.decorAt(r, B2).flip, false, "오른쪽 안쪽 = 그대로(그림이 왼쪽을 봄)");
  R.turnNext("t1", "B1"); assert.equal(R.turnOf(R.getRoom("t1"), "B1"), "out"); R.turnNext("t1", "B1"); assert.equal(R.turnOf(R.getRoom("t1"), "B1"), "");
  R.turnNext("t1", "B1"); R.setRoom("t1", { place: { ...R.getRoom("t1").place, B1: "d-house" } }); assert.equal(R.turnOf(R.getRoom("t1"), "B1"), "", "물건 바뀌면 정면");
  assert.equal(R.canTurn("f-plant"), false); }
localStorage.removeItem("dogcare-operator-v1");
delete globalThis.Capacitor; globalThis.Date = RealDate;
console.log("room ok");

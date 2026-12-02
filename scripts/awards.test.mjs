// 상장함 계산: npm test — 단계 경계, 처음 계산은 조용히(축하 없이 "새로"), 새로 오른 단계는 축하, 이번 달은 상장에서 빠짐,
// 기록 없는 달도 상, 이야기 상은 한 번, 여러 마리 따로, 본 것 표시
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
globalThis.window = globalThis;
const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const get = (k) => JSON.parse(localStorage.getItem(k) || "null");
const day = (base, n) => { const d = new Date(`${base}T00:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const { tierOf, awardsOf, markSeen, awardsSummary, BADGES } = await import("../src/services/awards.js");

// ① 단계 경계
const S = [7, 30, 100, 365];
assert.deepEqual(tierOf(S, 0), { tier: 0, value: 0, shown: 7, next: 7 });
assert.deepEqual(tierOf(S, 6), { tier: 0, value: 6, shown: 7, next: 7 });
assert.deepEqual(tierOf(S, 7), { tier: 1, value: 7, shown: 7, next: 30 });
assert.deepEqual(tierOf(S, 29), { tier: 1, value: 29, shown: 7, next: 30 });
assert.deepEqual(tierOf(S, 30), { tier: 2, value: 30, shown: 30, next: 100 });
assert.deepEqual(tierOf(S, 400), { tier: 4, value: 400, shown: 365, next: null });
assert.equal(BADGES.length, 6);

// 데이터: 강아지 d1은 10월 20일부터 오늘(12/2)까지 매일 체크, 산책 12일, 사진 1장, 몸무게 3번. d2는 아무것도 없음
const T = "2026-12-02";
const dog = { id: "d1", name: "콩", adoptionDate: "2026-09-12" };
const dog2 = { id: "d2", name: "여름이" };
set("dogcare-dogs-v1", [dog, dog2]);
const checks = {}; for (let n = -43; n <= 0; n++) checks[day(T, n)] = { status: "usual" };
set("dogcare-daily-check-v1", { d1: checks });
const rec = (id, type, n, data, photos = []) => ({ id, type, at: `${day(T, n)}T18:00`, data, memo: "", photos });
const recs = []; for (let i = 0; i < 12; i++) recs.push(rec(`w${i}`, "daily", -30 + i, { kind: "산책", minutes: 30 }));
recs.push(rec("p1", "media", -5, {}, ["data:image/png;base64,AA"]));
set("dogcare-records-v1", { d1: recs });
set("dogcare-weight-log-v1", { d1: [-40, -20, -2].map((n, i) => ({ id: `kg${i}`, dogId: "d1", weightKg: 2 + i / 10, measuredAt: `${day(T, n)}T09:00:00` })) });

// ② 처음 계산: 이미 넘은 단계는 받은 것으로, 축하는 없고 "새로"만
let a = awardsOf(dog, T);
const b = Object.fromEntries(a.badges.map((x) => [x.id, x]));
assert.equal(b.streak.tier, 2, "44일 연속 → 30일 단계(색종이)"); assert.equal(b.streak.next, 100);
assert.equal(b.checks.tier, 1, "체크 44번 → 10번 단계");
assert.equal(b.together.tier, 1, "입양 82일 → 30일 단계");
assert.equal(b.walks.tier, 1, "산책 12일 → 10일 단계");
assert.equal(b.photos.tier, 0, "사진 1장 → 받는 중"); assert.equal(b.photos.value, 1);
assert.equal(b.weights.tier, 1, "몸무게 3번 → 첫 단계");
assert.ok(a.badges.every((x) => !x.celebrate), "처음 계산은 축하하지 않는다");
assert.ok(b.streak.isNew && !b.photos.isNew, "받은 것만 새로");

// ③ 상장: 10·11월은 상, 이번 달(12월)은 빠진다. 기록 많은 11월은 기록 상
assert.deepEqual(a.wall.map((w) => w.month), ["2026-11", "2026-10"], "최신이 앞, 이번 달 없음");
assert.ok(a.wall.every((w) => w.name.endsWith("상") && w.line), "상 이름·한마디");
assert.equal(a.current, "2026-12");
assert.equal(get("dogcare-month-award-v1").d1["2026-11"].id, a.wall[0].id, "끝난 달 상은 한 달 리포트와 같은 곳에 고정");

// ④ 이야기 상: 있는 것만 날짜, 병원용 기록은 안 열어 봤으면 없음
const st = Object.fromEntries(a.stories.map((s) => [s.id, s]));
assert.equal(st["first-check"].at, day(T, -43)); assert.equal(st["first-walk"].at, day(T, -30));
assert.equal(st["first-photo"].at, day(T, -5)); assert.equal(st["first-weight"].at, day(T, -40));
assert.equal(st["first-vet-sheet"].got, false);
set("dogcare-firststeps-v1", { d1: { vet: true } });
a = awardsOf(dog, T);
assert.equal(a.stories.find((s) => s.id === "first-vet-sheet").at, T, "처음 연 날을 적어 둔다");
assert.equal(awardsOf(dog, day(T, 3)).stories.find((s) => s.id === "first-vet-sheet").at, T, "날짜는 바뀌지 않는다");

// ⑤ 개인 기록·통계
assert.equal(a.records.find((r) => r.id === "best").num, 44);
assert.equal(a.records.find((r) => r.id === "best").at, T);
assert.equal(a.stats.awards, 2 + 5, "상장 2 + 이야기 상 5");
assert.equal(a.stats.monthStamps, 2, "12월 1·2일");

// ⑥ 나중에 단계가 오르면 축하 1번
const more = []; for (let i = 0; i < 4; i++) more.push(rec(`p${i + 2}`, "media", -1, {}, ["data:image/png;base64,AA"]));
set("dogcare-records-v1", { d1: [...recs, ...more] });
a = awardsOf(dog, T);
const ph = a.badges.find((x) => x.id === "photos");
assert.equal(ph.tier, 1); assert.ok(ph.celebrate && ph.isNew, "새로 오른 단계는 축하");
assert.equal(awardsSummary(dog, T).celebrate.map((x) => x.id).join(), "photos");
markSeen("d1", { badge: "photos" });
a = awardsOf(dog, T);
assert.ok(!a.badges.find((x) => x.id === "photos").celebrate, "본 뒤엔 다시 축하 안 함");
markSeen("d1", { month: "2026-11" });
assert.equal(awardsOf(dog, T).wall.find((w) => w.month === "2026-11").isNew, false);

// ⑦ 여러 마리 따로, 기록 없는 강아지는 빈 상장함(오류 없이)
const e = awardsOf(dog2, T);
assert.equal(e.wall.length, 0); assert.ok(e.badges.every((x) => x.tier === 0)); assert.equal(e.stats.awards, 0);
assert.equal(e.records.length, 0);
assert.ok(e.badges.find((x) => x.id === "together").needAdoption, "입양일이 없으면 함께한 날 배지는 받는 중(입양일을 적으면)");
assert.equal(awardsOf({ id: "d3", name: "보리", birthDate: "2015-01-01" }, T).badges.find((x) => x.id === "together").tier, 0, "생일만 있으면 생일로 세지 않는다");
console.log("awards ok");

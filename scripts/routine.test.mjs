// 외출·귀가 계산 확인: npm test — 혼자 있는 시간, 버튼을 안 눌렀을 때 평소 시각으로 어림, 체크인 알림 시각
import assert from "node:assert/strict";
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
const R = await import("../src/services/routine.js");
const at = (s) => new Date(`2026-10-27T${s}:00`); // 화요일
const routine = { leave: "08:30", back: "19:00", days: [1, 2, 3, 4, 5], remind: true };

assert.deepEqual(R.outingState(at("07:50"), null, routine), { state: "home", minutes: 0 });
assert.deepEqual(R.outingState(at("13:30"), null, routine), { state: "away", minutes: 300, since: "08:30", estimated: true });
assert.deepEqual(R.outingState(at("20:00"), null, routine), { state: "back", minutes: 630, estimated: true });
assert.equal(R.outingState(new Date("2026-10-25T13:00:00"), null, routine).state, "home", "일요일은 평소 시각으로 어림하지 않음");
// 버튼을 누르면 누른 시각이 우선
assert.deepEqual(R.outingState(at("12:00"), { date: "2026-10-27", leftAt: "09:10", backAt: null }, routine), { state: "away", minutes: 170, since: "09:10" });
assert.deepEqual(R.outingState(at("22:00"), { date: "2026-10-27", leftAt: "09:10", backAt: "18:40" }, routine), { state: "back", minutes: 570 });
assert.equal(R.durationLabel(570), "9시간 30분");
assert.equal(R.durationLabel(45), "45분");
assert.equal(R.checkinAlarmTime(routine), "19:30");
assert.equal(R.checkinAlarmTime({ back: "23:50" }), "00:20");
// 하루 체크 알림: 정한 적 없으면 외출 알림 켠 사람은 들어오는 시각 30분 뒤(나가는 요일), 아니면 매일 저녁 8시. 끄면 없음
assert.deepEqual(R.checkAlarmPlan(routine, null), { time: "19:30", days: [1, 2, 3, 4, 5] });
assert.deepEqual(R.checkAlarmPlan(null, null), { time: "20:00" });
assert.deepEqual(R.checkAlarmPlan(routine, { on: true, time: "21:00" }), { time: "21:00" });
assert.equal(R.checkAlarmPlan(routine, { on: false, time: "21:00" }), null);
// 저장: 나감 → 들어옴, 체크인은 강아지별
R.leaveNow(at("08:40"));
assert.equal(R.getOuting("2026-10-27").leftAt, "08:40");
R.backNow(at("19:05"));
assert.equal(R.getOuting("2026-10-27").backAt, "19:05");
R.markCheckedIn("d1", "2026-10-27");
assert.ok(R.checkedInToday("d1", "2026-10-27") && !R.checkedInToday("d2", "2026-10-27"));
// 혼자 있던 시간 쌓기: 날마다 남고, [왔어]를 안 누른 날은 평소 들어오는 시각으로
R.saveRoutine(routine);
R.leaveNow(new Date("2026-10-26T08:00:00")); R.backNow(new Date("2026-10-26T18:00:00")); // 10시간
R.leaveNow(new Date("2026-10-25T09:00:00")); // 안 들어옴 → 19:00까지 10시간
assert.equal(R.getOuting("2026-10-27").leftAt, "08:40", "오늘 기록은 그대로");
assert.deepEqual(R.aloneSummary("2026-10-21", "2026-10-26"), { days: 2, avg: 600 });
assert.ok(!R.routineAsked()); R.markRoutineAsked(); assert.ok(R.routineAsked());
console.log("routine ok");
// 사료 남은 양: 2kg 봉투, 하루 50g → 40일. 10/1에 뜯었으면 11/10에 떨어짐
// 12/16 "체크하던 시각에 맞춰": 오늘·최근 3일 중 가까운 날의 체크 시각(10분 내림), 밤 10시~아침 7시·기록 없음이면 고른 시각
const D = { a: { "2026-12-15": { status: "usual", t: "21:34" }, "2026-12-14": { status: "usual", t: "08:05" } }, b: { "2026-12-15": { status: "usual", t: "21:12" } } };
assert.equal(R.lastCheckTime("2026-12-16", D), "21:12", "여러 마리면 가장 이른 시각");
assert.equal(R.autoCheckTime("20:00", "2026-12-16", D), "21:10");
assert.equal(R.autoCheckTime("20:00", "2026-12-16", { a: { "2026-12-15": { t: "23:40" } } }), "20:00", "밤늦게 체크했으면 고른 시각");
assert.equal(R.autoCheckTime("20:00", "2026-12-16", { a: { "2026-12-10": { t: "19:00" } } }), "20:00", "3일 넘게 없으면 고른 시각");
assert.equal(R.autoCheckTime("20:00", "2026-12-16", { a: { "2026-12-16": { t: "18:47" }, "2026-12-15": { t: "21:00" } } }), "18:40", "오늘 체크했으면 오늘 시각(내일 알림)");
assert.deepEqual(R.checkAlarmPlan(null, { on: true, time: "20:00" }), { time: "20:00" }, "맞추기 안 켜면 그대로");
const F = await import("../src/services/foodStock.js");
assert.deepEqual(F.stockFromBag({ grams: 2000, openedAt: "2026-10-01" }, 50, "2026-11-05"), { daysLeft: 5, runOut: "2026-11-10", dailyGrams: 50, bagDays: 40 });
assert.equal(F.stockFromBag({ grams: 2000, openedAt: "2026-10-01" }, 0, "2026-11-05"), null, "급여량 모르면 어림 안 함");
assert.equal(F.stockLabel({ daysLeft: 0 }), "계산으로는 사료가 다 떨어졌어요 · 새 봉투를 등록해 주세요");
console.log("routine+food ok");

// 상장함(12/2, 점검/2026-12-02-상장함-도장-작업계획.md 2-2): 자라는 배지 6종 · 이 달의 상장 · 이야기 상 · 개인 기록 · 통계.
// 숫자는 이미 있는 계산을 그대로 읽는다(연속 = stamps.streakOf, 달마다 = buildMonthlyReport·monthCardFacts·awardFor) — 화면마다 기준이 달라지지 않게.
// 건강 판정·순위는 없다. 몸무게는 '잰 횟수'만 센다. 받은 단계·날짜는 이 폰에만(dogcare-awards-v1).
import { readJSON, writeJSON } from "./storage";
import { streakOf } from "./stamps";
import { getRecords } from "./records";
import { getWeightRecords } from "./weightLog";
import { getPhotos } from "./gallery";
import { getFirstSteps } from "./firstSteps";
import { getDay, daysThisMonth } from "./dailyCheck";
import { togetherDays, monthCardFacts } from "./shareCard";
import { buildMonthlyReport, monthOf, addMonths } from "./monthlyReport";
import { getRoom, eventOn } from "./room";
import { awardFor } from "./monthAward";
import { todayKey } from "../utils/date";

const KEY = "dogcare-awards-v1"; // { [dogId]: { badges: { [id]: { tier, at, seen } }, stories: { [id]: { at, seen } }, vetAt } }

// 단계 이름(금속 대신 스티커 재질, 12/1 사용자 확정). 0 = 아직(받는 중, 연필 스케치)
export const TIER_NAMES = ["받는 중", "크레파스", "색종이", "반짝이", "금박"];
const WALK = (r) => (r.type === "vital" && r.data?.metric === "walk") || (r.type === "daily" && r.data?.kind === "산책");
const checkedDays = (dogId, today) => Object.keys(readJSON("dogcare-daily-check-v1", {})[dogId] || {}).filter((d) => d <= today && (getDay(dogId, d)?.status || "unknown") !== "unknown").sort();
const walkDays = (dogId, today) => [...new Set(getRecords(dogId).filter(WALK).map((r) => r.at.slice(0, 10)).filter((d) => d <= today))].sort();

// 자라는 배지 6종. ico = 앱 스티커 이름(Ico), 발도장은 손그림 도장 그림
export const BADGES = [
  { id: "streak", name: "발도장 길", unit: "일 연속", steps: [7, 30, 100, 365], img: "/awards/stamp-paw.webp", why: "하루 체크를 이어서 한 가장 긴 날수" },
  { id: "checks", name: "하루 체크", unit: "번", steps: [10, 50, 150, 365], ico: "checklist", why: "지금까지 하루 체크를 한 날" },
  { id: "together", name: "함께한 날", unit: "일", steps: [30, 100, 365, 1000], ico: "house", why: "입양일부터 오늘까지(입양일을 적어야 받아요)" },
  { id: "walks", name: "산책 기록", unit: "일", steps: [10, 50, 150, 300], ico: "walk", why: "산책을 기록한 날" },
  { id: "photos", name: "추억 사진", unit: "장", steps: [5, 20, 50, 100], ico: "camera", why: "성장 추억에 넣은 사진" },
  { id: "weights", name: "몸무게 재기", unit: "번", steps: [3, 10, 30, 100], ico: "scales", why: "몸무게를 잰 횟수(숫자는 보지 않아요)" },
];

// 단계 계산: tier = 넘은 단계 수, shown = 배지에 쓰는 숫자(받은 단계의 숫자, 아직이면 첫 목표), next = 다음 목표(끝이면 null)
export function tierOf(steps, value) {
  const v = Math.max(0, Number(value) || 0);
  const tier = steps.filter((n) => v >= n).length;
  return { tier, value: v, shown: tier ? steps[tier - 1] : steps[0], next: tier < steps.length ? steps[tier] : null };
}

// 지금 숫자들(배지·통계·개인 기록이 같이 쓴다)
export function countsOf(dog, today = todayKey()) {
  const s = streakOf(dog.id, today);
  return {
    streak: s.streak, best: s.best, bestAt: s.bestAt,
    checks: checkedDays(dog.id, today).length,
    together: dog.adoptionDate ? Math.max(0, togetherDays({ adoptionDate: dog.adoptionDate }, new Date(`${today}T00:00:00`)) || 0) : 0, // 12/2 사용자: 입양일을 적어야 받는다(생일로 대신 세지 않음)
    dDay: Math.max(0, togetherDays(dog, new Date(`${today}T00:00:00`)) || 0), // 통계 D+는 프로필 "함께한 지"와 같게
    walks: walkDays(dog.id, today).length,
    photos: getPhotos(dog.id).filter((p) => (p.at || "").slice(0, 10) <= today).length,
    weights: getWeightRecords(dog.id).filter((w) => (w.measuredAt || "").slice(0, 10) <= today).length,
    monthStamps: daysThisMonth(dog.id, today),
  };
}
const VALUE = { streak: (c) => c.best, checks: (c) => c.checks, together: (c) => c.together, walks: (c) => c.walks, photos: (c) => c.photos, weights: (c) => c.weights };

// 기록이 처음 생긴 달(이 달부터 상장을 센다 — 입양이 오래전이어도 앱을 쓰기 전 달은 비워 둔다)
export function firstMonth(dogId, today = todayKey()) {
  const dates = [...checkedDays(dogId, today), ...getRecords(dogId).map((r) => r.at.slice(0, 10)), ...getWeightRecords(dogId).map((w) => (w.measuredAt || "").slice(0, 10))].filter((d) => d && d <= today).sort();
  return dates.length ? monthOf(dates[0]) : "";
}

// 달마다(처음 달 ~ 이번 달): 상장(끝난 달만) + 개인 기록 재료. 끝난 달 상장은 awardFor가 dogcare-month-award-v1에 고정(한 달 리포트·자랑 카드와 같은 상)
export function monthsOf(dog, today = todayKey()) {
  const first = firstMonth(dog.id, today), cur = monthOf(today);
  if (!first) return [];
  const out = [];
  for (let m = first, i = 0; m <= cur && i < 240; m = addMonths(m, 1), i++) {
    const r = buildMonthlyReport(dog, m, today);
    const done = m < cur;
    const award = done ? awardFor(dog.id, m, monthCardFacts(dog, r), { keep: true }) : null;
    out.push({ month: m, done, award, walkDays: r.walk.days, stamps: r.checkDays.length });
  }
  return out;
}

// 이야기 상(한 번뿐): 처음 해 본 날. 날짜는 실제 기록에서(병원용 기록은 처음 연 날을 적어 둔다)
export const STORIES = [
  { id: "first-check", name: "첫 도장상", line: "처음으로 오늘 어땠는지 물어봐 줬어" },
  { id: "first-walk", name: "첫 산책 기록상", line: "산책 다녀온 걸 처음 적어 줬어" },
  { id: "first-photo", name: "첫 추억 사진상", line: "내 사진이 처음 앨범에 들어갔어" },
  { id: "first-weight", name: "첫 몸무게상", line: "처음으로 내 몸무게를 재 줬어" },
  { id: "first-vet-sheet", name: "병원 준비상", line: "병원용 기록을 처음 펼쳐 봤어" },
  { id: "xmas-room", name: "크리스마스 방 완성상", line: "크리스마스 방을 끝까지 같이 꾸몄어", event: true }, // 12/3 방 꾸미기 — 기간이 끝나면 못 받은 사람에겐 안 보임
];
function storyDates(dog, today) {
  const first = (xs) => xs.filter((d) => d && d <= today).sort()[0] || "";
  const mine = readJSON(KEY, {})[dog.id] || {};
  return {
    "first-check": first(checkedDays(dog.id, today)),
    "first-walk": first(walkDays(dog.id, today)),
    "first-photo": first(getPhotos(dog.id).map((p) => (p.at || "").slice(0, 10))),
    "first-weight": first(getWeightRecords(dog.id).map((w) => (w.measuredAt || "").slice(0, 10))),
    "first-vet-sheet": getFirstSteps(dog.id).steps.vet ? mine.vetAt || today : "",
    "xmas-room": getRoom(dog.id).doneAt || "",
  };
}

// 상장함 전체(화면이 읽는 한 덩어리). 처음 계산할 때 이미 넘은 단계는 조용히 받은 것으로(축하 없이 "새로"만) — 소급
export function awardsOf(dog, today = todayKey()) {
  const all = readJSON(KEY, {});
  const mine = all[dog.id] || { badges: {}, stories: {} };
  mine.badges ||= {}; mine.stories ||= {};
  const firstRun = !all[dog.id];
  const c = countsOf(dog, today);
  let changed = firstRun;
  const badges = BADGES.map((b) => {
    const t = tierOf(b.steps, VALUE[b.id](c));
    const saved = mine.badges[b.id];
    if (t.tier > (saved?.tier || 0)) { mine.badges[b.id] = { tier: t.tier, at: today, seen: false, quiet: firstRun }; changed = true; }
    const s = mine.badges[b.id];
    return { ...b, ...t, at: s?.quiet ? "" : s?.at || "", /* 처음 계산 때 한꺼번에 붙은 배지는 실제로 넘은 날을 몰라서 날짜를 안 보인다(12/2) */ needAdoption: b.id === "together" && !dog.adoptionDate, isNew: Boolean(s && !s.seen && t.tier > 0), celebrate: Boolean(s && !s.seen && !s.quiet && t.tier > 0) };
  });
  const dates = storyDates(dog, today);
  if (dates["first-vet-sheet"] && !mine.vetAt) { mine.vetAt = dates["first-vet-sheet"]; changed = true; }
  const stories = STORIES.map((st) => {
    const at = dates[st.id];
    if (at && !mine.stories[st.id]) { mine.stories[st.id] = { at, seen: false }; changed = true; }
    return { ...st, at, got: Boolean(at), isNew: Boolean(at && !mine.stories[st.id]?.seen) };
  }).filter((st) => st.got || !st.event || eventOn(today));
  if (changed) { all[dog.id] = mine; writeJSON(KEY, all); }
  const months = monthsOf(dog, today);
  const wall = months.filter((m) => m.done).map((m) => ({ month: m.month, ...m.award })).reverse(); // 최신이 앞
  const seenMonths = mine.seenMonths || [];
  for (const w of wall) w.isNew = !seenMonths.includes(w.month);
  const pick = (key) => months.reduce((best, m) => (m[key] > (best?.[key] || 0) ? m : best), null);
  const topWalk = pick("walkDays"), topStamp = pick("stamps");
  return {
    counts: c,
    stats: { together: c.dDay, best: c.best, awards: wall.length + stories.filter((s) => s.got).length, monthStamps: c.monthStamps },
    records: [
      { id: "best", name: "가장 긴 연속", num: c.best, unit: "일", at: c.bestAt },
      topWalk && { id: "walk", name: "한 달 최다 산책", num: topWalk.walkDays, unit: "일", month: topWalk.month },
      topStamp && { id: "stamp", name: "한 달 최다 도장", num: topStamp.stamps, unit: "개", month: topStamp.month },
    ].filter((x) => x && x.num > 0),
    badges, stories, wall,
    current: months.length ? months[months.length - 1].month : monthOf(today), // 이번 달(받는 중)
  };
}

// 본 것 표시: 상장함에서 그 배지·상장·이야기 상을 보면 "새로"를 뗀다
export function markSeen(dogId, { badge, story, month } = {}) {
  const all = readJSON(KEY, {});
  const mine = all[dogId];
  if (!mine) return;
  if (badge && mine.badges?.[badge]) mine.badges[badge].seen = true;
  if (story && mine.stories?.[story]) mine.stories[story].seen = true;
  if (month) mine.seenMonths = [...new Set([...(mine.seenMonths || []), month])];
  writeJSON(KEY, all);
}

// 케어 탭 카드 한 줄용(가벼운 요약): 상장 수·가장 최근 상장·새로 있는지
export function awardsSummary(dog, today = todayKey()) {
  const a = awardsOf(dog, today);
  const latest = a.wall[0] || null;
  const fresh = a.badges.some((b) => b.isNew) || a.stories.some((s) => s.isNew) || a.wall.some((w) => w.isNew);
  return { count: a.stats.awards, badges: a.badges.filter((b) => b.tier > 0).length, latest, fresh, celebrate: a.badges.filter((b) => b.celebrate) };
}

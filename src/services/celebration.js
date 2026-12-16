// 큰 축하 줄 세우기(12/2, 점검/2026-12-02-상장함-도장-작업계획.md 2-6): 하루에 큰 축하는 하나만, 이상 신호 날엔 없음.
// 순서: 기념일(연속 7·30·100·365일, 체크 직후 도장 "쿵" 다음) > 배지 단계 > 상장 말풍선(매달 1~3일). "축하 화면 보기"를 끄면 기념일·배지 화면을 안 띄운다(도장·"새로"·상장함은 그대로).
import { readJSON, writeJSON } from "./storage";
import { streakOf, streakHidden } from "./stamps";
import { awardsOf } from "./awards";
import { getSignals } from "./signals";
import { addMonths, monthOf } from "./monthlyReport";
import { todayKey } from "../utils/date";

const PREF = "dogcare-celebrate-v1"; // { on: true|false }
const DAY = "dogcare-celebrate-day-v1"; // { [dogId]: "YYYY-MM-DD" } 큰 축하를 보여 준 날
const NOTICE = "dogcare-award-notice-v1"; // { [dogId]: ["YYYY-MM", …] } 상장 말풍선을 보여 준 달
export const MILESTONES = [7, 30, 100, 365];

export const celebrateOn = () => readJSON(PREF, { on: true }).on !== false;
export const setCelebrateOn = (on) => writeJSON(PREF, { on: Boolean(on) });
const shownToday = (dogId, today) => readJSON(DAY, {})[dogId] === today;
export function markCelebrated(dogId, today = todayKey()) { const all = readJSON(DAY, {}); all[dogId] = today; writeJSON(DAY, all); }
export const quietDay = (dog, today = todayKey()) => { try { return getSignals(dog, today).length > 0; } catch { return true; } };

// 지금 띄울 큰 축하 하나: { kind: "milestone", days } | { kind: "badge", badge } | null
export function nextCelebration(dog, today = todayKey()) {
  if (!celebrateOn() || shownToday(dog.id, today) || quietDay(dog, today)) return null;
  const s = streakOf(dog.id, today);
  if (s.checkedToday && !streakHidden() && MILESTONES.includes(s.streak)) return { kind: "milestone", days: s.streak };
  const b = awardsOf(dog, today).badges.find((x) => x.celebrate && x.id !== "streak"); // 발도장 길은 기념일 화면이 대신 축하
  return b ? { kind: "badge", badge: b } : null;
}

// 상장 말풍선: 매달 1~3일, 지난달 상장이 있고, 오늘 체크를 마친 뒤, 이상 신호 날 아님, 달마다 한 번
let noticeCache = { key: "", at: 0, value: null }; // 비서 탭이 다시 그려질 때마다 상장함 전체를 다시 세지 않게(20초)
export function awardNotice(dog, today = todayKey()) {
  const key = `${dog.id}|${today}|${streakOf(dog.id, today).checkedToday}`;
  if (noticeCache.key === key && Date.now() - noticeCache.at < 20000) return noticeCache.value;
  const value = findNotice(dog, today);
  noticeCache = { key, at: Date.now(), value };
  return value;
}
function findNotice(dog, today) {
  const d = Number(today.slice(8, 10));
  if (d > 3 || quietDay(dog, today) || !streakOf(dog.id, today).checkedToday) return null;
  const prev = addMonths(monthOf(today), -1);
  if ((readJSON(NOTICE, {})[dog.id] || []).includes(prev)) return null;
  const w = awardsOf(dog, today).wall.find((x) => x.month === prev);
  return w || null;
}
export function markNoticed(dogId, month) { noticeCache = { key: "", at: 0, value: null }; const all = readJSON(NOTICE, {}); all[dogId] = [...new Set([...(all[dogId] || []), month])].slice(-24); writeJSON(NOTICE, all); }

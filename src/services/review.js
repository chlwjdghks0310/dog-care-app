// 앱스토어 별점 묻기(12/2): 기분 좋은 순간(7일 배지·기념일 축하를 닫은 직후)에만, 스토어 앱에서만 애플·구글 공식 별점 창을 부른다.
// 보상·조건 없음(애플 3.2.2). 실제로 창을 띄울지는 애플이 정한다(1년 3번) — 우리도 120일에 한 번, 1년 3번, 이상 신호 날·쓴 지 7일 안엔 묻지 않는다.
import { readJSON, writeJSON } from "./storage";
import { isNative } from "./native";

const KEY = "dogcare-review-ask-v1"; // { first: 처음 본 날(ms), asked: [ms...] }
const DAY = 86400000;

export function shouldAskReview(state, now = Date.now(), quiet = false) {
  if (quiet) return false;
  const asked = (state.asked || []).filter((t) => now - t < 365 * DAY);
  if (!state.first || now - state.first < 7 * DAY) return false; // 써 본 지 일주일은 지나서
  if (asked.length >= 3) return false;
  return !asked.length || now - Math.max(...asked) >= 120 * DAY;
}

// 처음 켠 날 기록(앱이 켜질 때 한 번) — 별점 묻기 기준
export function noteFirstOpen(now = Date.now()) {
  const s = readJSON(KEY, {});
  if (!s.first) writeJSON(KEY, { ...s, first: now });
}

export async function maybeAskReview({ quiet = false } = {}) {
  if (!isNative()) return false;
  const s = readJSON(KEY, {});
  if (!shouldAskReview(s, Date.now(), quiet)) return false;
  try {
    const { InAppReview } = await import("@capacitor-community/in-app-review");
    writeJSON(KEY, { ...s, asked: [...(s.asked || []), Date.now()].slice(-6) });
    await InAppReview.requestReview();
    return true;
  } catch {
    return false; // 별점 창은 덤 — 실패해도 아무 일 없게
  }
}

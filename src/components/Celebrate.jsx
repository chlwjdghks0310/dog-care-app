import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import DogAvatarVideo from "./DogAvatarVideo";
import { WeekRow, weekCells, STEP_IMG } from "./StampCard";
import { BadgeArt } from "../screens/Awards";
import { streakOf, badgeEarnedToday, BADGE_DAYS, streakHidden } from "../services/stamps";
import { daysThisMonth } from "../services/dailyCheck";
import { markSeen, TIER_NAMES } from "../services/awards";
import { markCelebrated } from "../services/celebration";
import { haptic, hapticSuccess } from "../services/native";
import { josa } from "../utils/text";
import { readJSON } from "../services/storage";
import { streakCells, shareStreakCard, STREAK_LINES } from "../services/shareCard";
import { toast } from "../services/toast";
import { todayKey } from "../utils/date";

// 축하 장면(12/2, 작업계획 2-5). 모두 화면을 누르면 끝 모습으로 건너뛴다. 움직임 줄이기면 CSS가 움직임을 끄고 정지 그림·글은 그대로.
const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// 숫자가 0에서 n까지 올라감(ms 동안, delay 뒤). 움직임 줄이기면 바로 n
function useCountUp(n, ms = 600, delay = 0) {
  const [v, setV] = useState(reduced() ? n : 0);
  useEffect(() => {
    if (reduced()) { setV(n); return; }
    let raf, start;
    const t = setTimeout(() => {
      const step = (now) => { start ??= now; const k = Math.min(1, (now - start) / ms); setV(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => (clearTimeout(t), cancelAnimationFrame(raf));
  }, [n, ms, delay]);
  return v;
}

// ① 매일 체크 순간 — 도장 "쿵"(내려옴 120 → 튐 180 → 잉크 250ms ≈ 0.4초) + 띠가 이어짐. 2.6초 뒤 사라지고, 누르면 바로
export function StampMoment({ dogId, onDone }) {
  const [out, setOut] = useState(false);
  const done = useRef(onDone); done.current = onDone;
  const today = todayKey();
  const [cells] = useState(() => weekCells(dogId, today));
  const s = streakOf(dogId, today);
  const close = () => { setOut(true); setTimeout(() => done.current(), 360); };
  useEffect(() => { const h = setTimeout(() => haptic("Light"), 560); const t = setTimeout(close, 1800); return () => (clearTimeout(t), clearTimeout(h)); }, []); // eslint-disable-line react-hooks/exhaustive-deps · 12/10 토스식 1초대로(2.6초 → 1.8초)
  return createPortal(
    <div className={`stamp-moment${out ? " out" : ""}`} onClick={close} role="status" aria-live="polite">
      <div className="sm-box">
        <span className="sm-cheer">{badgeEarnedToday(dogId) ? `발도장 ${BADGE_DAYS}개! 배지 획득` : "잘했어요!!"}</span>
        <div className="sm-note">
          <img className="stamps-tape" src="/pieces/tape.png" alt="" />
          <span className="sm-ttl">{streakHidden() ? `이번 달 도장 ${daysThisMonth(dogId, today)}개` : s.streak > 1 ? `${s.streak}일째 이어지는 중` : "오늘 첫 도장!"}</span>
          <WeekRow cells={cells} grow big />
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ② 기념일(연속 7·30·100·365일): 햇살 배경 → 강아지 + 왕관 → 큰 숫자 → 색종이 1.5초 한 번 → 말풍선, 버튼은 약 2초 뒤
const LINES = STREAK_LINES; // 자랑 카드와 같은 한마디
const SHAPE = { 7: "paw", 30: "bone", 100: "star", 365: "heart" };
const MILESTONES_TIER = { 7: 1, 30: 2, 100: 3, 365: 4 }; // 발도장 길 단계와 같음 // 색종이 모양은 기념일마다 다르게
const CONF_COLORS = ["#f2a65a", "#7fb2e5", "#f2cf5b", "#e88fb0", "#9dd3a8", "#b49be0"];
function ConfettiPiece({ shape, color }) {
  if (shape === "heart") return <svg viewBox="0 0 24 24"><path fill={color} d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 5 6.4 5c2 0 3.4 1.1 4.1 2.4h3C14.2 6.1 15.6 5 17.6 5 21 5 23.1 8.4 21.6 11.8 19.5 16.4 12 21 12 21Z" /></svg>;
  if (shape === "star") return <svg viewBox="0 0 24 24"><path fill={color} d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6Z" /></svg>;
  if (shape === "bone") return <svg viewBox="0 0 24 24"><path fill={color} d="M6.5 4a2.5 2.5 0 0 1 2.4 3.2L16.8 15A2.5 2.5 0 1 1 19 19.4a2.5 2.5 0 1 1-4.3-2.2L6.8 9.3A2.5 2.5 0 1 1 4.6 4.9 2.5 2.5 0 0 1 6.5 4Z" /></svg>;
  return <svg viewBox="0 0 24 24"><g fill={color}><circle cx="11" cy="4" r="2.2" /><circle cx="18" cy="8" r="2.2" /><circle cx="20" cy="16" r="2.2" /><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z" /></g></svg>;
}
export function MilestoneScreen({ dog, days, custom, onClose, onOpenAwards }) {
  const [skip, setSkip] = useState(reduced());
  const [busy, setBusy] = useState("");
  // 자랑하기(12/2 사용자 A안 — 그림일기형): 실제로 찍은 발도장 칸이 들어간 카드
  async function share(e, story) {
    e.stopPropagation();
    if (busy) return;
    setBusy(story ? "story" : "feed");
    try {
      const today = todayKey();
      const all = readJSON("dogcare-daily-check-v1", {})[dog.id] || {};
      const checked = new Set(Object.entries(all).filter(([, v]) => v && v.status !== "unknown").map(([k]) => k));
      await shareStreakCard(dog, { days, today, story, cells: streakCells(checked, new Set(streakOf(dog.id, today).rest), today, days) });
    } catch (err) { if (err.name !== "AbortError") toast("카드를 만들지 못했어요. 다시 시도해 주세요.", { ico: "alert" }); }
    finally { setBusy(""); }
  }
  const n = useCountUp(days, 600, skip ? 0 : 1000);
  useEffect(() => {
    markCelebrated(dog.id); markSeen(dog.id, { badge: "streak" });
    const t = setTimeout(() => hapticSuccess(), 1000);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pieces = Array.from({ length: 18 }, (_, i) => ({ left: (i * 37) % 100, delay: (i % 6) * 0.08, rot: (i * 53) % 360, color: CONF_COLORS[i % CONF_COLORS.length], dx: ((i * 29) % 40) - 20 }));
  return createPortal(
    <div className={`ms${skip ? " skip" : ""}`} role="dialog" aria-modal="true" aria-label={`${days}일 이어서 체크했어요`} onClick={() => setSkip(true)}>
      <div className="ms-sun" aria-hidden="true" />
      {!skip && <div className="ms-confetti" aria-hidden="true">{pieces.map((p, i) => <span key={i} style={{ left: `${p.left}%`, animationDelay: `${1.2 + p.delay}s`, "--rot": `${p.rot}deg`, "--dx": `${p.dx}px` }}><ConfettiPiece shape={SHAPE[days]} color={p.color} /></span>)}</div>}
      <div className="ms-body">
        <div className="ms-bubble">{LINES[days]}</div>
        <div className="ms-dog">
          <DogAvatarVideo state={custom?.extras?.happy ? "happy" : "idle"} height={200} breed="pomeranian" custom={custom} />
          <img className="ms-crown" src="/awards/prop-crown.webp" alt="" />
        </div>
        <div className="ms-num"><b>{n}</b><span>일 이어서 체크했어요</span></div>
        <div className="ms-badge"><img src={STEP_IMG[MILESTONES_TIER[days]]} alt="" /><span>발도장 길 · {TIER_NAMES[MILESTONES_TIER[days]]} 배지</span></div>
        <div className="ms-actions">
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={(e) => share(e, false)}>{busy === "feed" ? "만드는 중…" : "자랑하기"}</button>
          <button type="button" className="btn-primary" onClick={(e) => (e.stopPropagation(), onClose())}>계속</button>
        </div>
        <div className="ms-links">
          <button type="button" className="link-btn" disabled={!!busy} onClick={(e) => share(e, true)}>{busy === "story" ? "만드는 중…" : "스토리용 세로 카드"}</button>
          <span aria-hidden="true">·</span>
          <button type="button" className="link-btn" onClick={(e) => (e.stopPropagation(), onClose(), onOpenAwards?.())}>상장함 보기</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ③ 배지 단계가 오름(드물게): 시트 → 배지 튀어나옴 → 빛 한 번 → 숫자 올라감
export function BadgeUpSheet({ dog, badge, onClose, onOpenAwards }) {
  const n = useCountUp(badge.shown, 500, 900);
  useEffect(() => {
    markCelebrated(dog.id); markSeen(dog.id, { badge: badge.id });
    const t = setTimeout(() => hapticSuccess(), 450);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div className="es-backdrop bu-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet bu" role="dialog" aria-label={`${badge.name} ${TIER_NAMES[badge.tier]} 배지`}>
        <div className="bu-art"><BadgeArt b={badge} size={128} /><span className="bu-shine" aria-hidden="true" /></div>
        <b className="bu-title">{josa(badge.name, "이", "가")} {TIER_NAMES[badge.tier]} 배지가 됐어요!</b>
        <p className="bu-line"><b>{n}</b>{badge.unit} 넘었어요{badge.next ? ` · 다음은 ${badge.next}${badge.unit.replace("일 연속", "일")}` : " · 마지막 단계예요"}</p>
        <div className="bu-actions">
          <button type="button" className="btn-ghost" onClick={() => (onClose(), onOpenAwards?.())}>상장함 보기</button>
          <button type="button" className="btn-primary" onClick={onClose}>좋아요</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ④ 비서 말풍선: 매달 1~3일 "○월 상장 나왔어!"(services/celebration.awardNotice가 고른 지난달 상장). 상장 리본 + 이름 + [상장 보기][나중에]
const SEALS = ["orange", "blue", "green", "pink", "purple", "yellow"];
export function AwardNotice({ award, onOpen, onLater }) {
  const m = Number(award.month.slice(5, 7));
  return (
    <span className="summary award-notice">
      <span className="summary-open">{m}월 상장 나왔어! 자랑해도 돼?</span>
      <span className="an-card">
        <img src={`/awards/seal-${SEALS[m % SEALS.length]}.webp`} alt="" />
        <span><b>{m}월의 {award.name}</b><small>{award.line}</small></span>
      </span>
      <span className="an-actions">
        <button type="button" className="btn-primary" onClick={onOpen}>상장 보기</button>
        <button type="button" className="btn-ghost" onClick={onLater}>나중에</button>
      </span>
    </span>
  );
}

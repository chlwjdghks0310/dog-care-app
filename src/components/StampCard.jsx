import { useEffect, useMemo, useState } from "react";
import Ico from "./Ico";
import { weekDates, restLine } from "./Pieces";
import { getDay, daysThisMonth } from "../services/dailyCheck";
import { streakOf, rewardsOf, streakHidden } from "../services/stamps";
import { awardsSummary, BADGES, tierOf } from "../services/awards";
import { readJSON, writeJSON } from "../services/storage";
import { haptic } from "../services/native";
import { todayKey } from "../utils/date";

// 케어 탭 하루 체크 카드(12/2, 시안 Stamp A·B — 사용자 확정). 크게(A): "n일째 이어지는 중" + 이번 주 7칸(이어진 칸은 띠) + 발도장 길(7→30→100→365) + 상장 한 줄.
// 작게(B): 링 + 7칸 막대 한 줄. 줄이기/펼치기는 이 폰에 기억(dogcare-stamp-card-v1). 체크 안 한 날도 늘 보이고 [오늘 체크하러 가기].
// 움직임은 그날 처음 볼 때만(띠가 이어짐·길 위 표시가 한 칸·쉬는 날 달 흔들·한 주 완성 리본) — dogcare-stamp-seen-v1. 움직임 줄이기면 CSS가 끈다.
const SIZE_KEY = "dogcare-stamp-card-v1";
const SEEN_KEY = "dogcare-stamp-seen-v1"; // { [dogId]: { date, rest: [날짜…], week: "그 주 일요일" } }
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const STEP_IMG = ["/awards/tier0-sketch.webp", "/awards/tier1-crayon.webp", "/awards/tier2-paper.webp", "/awards/tier3-glitter.webp", "/awards/tier4-gold.webp"];
const PATH = BADGES.find((b) => b.id === "streak").steps; // 7 · 30 · 100 · 365

const Chevron = ({ down }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={down ? "m6 9 6 6 6-6" : "m18 15-6-6-6 6"} /></svg>;

// 이번 주 7칸 상태: stamp(체크) · rest(쉬는 날) · today(오늘, 아직) · future · miss(지난날, 비어 있음 — 벌점 없이 연한 빈 칸)
export function weekCells(dogId, today) {
  const rest = new Set(streakOf(dogId, today).rest);
  return weekDates(today).map((d, i) => {
    const v = getDay(dogId, d);
    const on = Boolean(v && v.status !== "unknown");
    const kind = on ? "stamp" : rest.has(d) ? "rest" : d === today ? "today" : d > today ? "future" : "miss";
    return { date: d, kind, label: d === today ? "오늘" : DOW[i], isToday: d === today };
  });
}
// 이어진 칸 묶음(체크·쉬는 날이 붙어 있는 2칸 이상) → 띠
const bands = (cells) => {
  const out = []; let s = -1;
  cells.forEach((c, i) => {
    const link = c.kind === "stamp" || c.kind === "rest";
    if (link && s < 0) s = i;
    if ((!link || i === cells.length - 1) && s >= 0) { const e = link ? i : i - 1; if (e > s) out.push([s, e]); s = -1; }
  });
  return out;
};

// 7칸 한 줄(카드·도장 "쿵" 화면이 같이 쓴다). grow = 오늘이 든 띠를 늘어나게, wobble = 처음 보는 쉬는 날
export function WeekRow({ cells, grow = false, wobble = new Set(), big = false }) {
  const bs = bands(cells);
  return (
    <div className={`sc-week${big ? " big" : ""}`} role="img" aria-label={`이번 주 ${cells.filter((c) => c.kind === "stamp").length}일 체크${cells.some((c) => c.kind === "rest") ? ", 쉬는 날 하루" : ""}`}>
      {bs.map(([s, e]) => (
        <span key={s} className={`sc-band${grow && cells.slice(s, e + 1).some((c) => c.isToday) ? " grow" : ""}`} style={{ left: `${((s + 0.5) / 7) * 100}%`, width: `${((e - s) / 7) * 100}%` }} />
      ))}
      {cells.map((c) => (
        <span key={c.date} className={`sc-day ${c.kind}`}>
          <span className={`sc-slot${c.kind === "rest" && wobble.has(c.date) ? " wobble" : ""}${c.isToday && c.kind === "stamp" && grow ? " thump" : ""}`}>
            {c.kind === "stamp" && <img src="/awards/stamp-paw.webp" alt="" />}
            {c.kind === "rest" && <img src="/awards/stamp-moon.webp" alt="" />}
          </span>
          <span className="sc-lab">{c.label}</span>
        </span>
      ))}
    </div>
  );
}

// 발도장 길: 마디 7·30·100·365, 받은 마디는 그 단계 재질, 여름이 표시는 지금 이어지는 날수 자리
function PawPath({ streak, best, move }) {
  const reached = tierOf(PATH, best).tier;
  // 마디 사이를 같은 너비로 나눠 지금 위치(0~1)를 구한다
  const pos = (() => {
    const v = Math.max(0, streak);
    if (v >= PATH[PATH.length - 1]) return 1;
    const i = PATH.findIndex((n) => v < n);
    const lo = i ? PATH[i - 1] : 0, hi = PATH[i];
    return (i + (v - lo) / (hi - lo)) / PATH.length;
  })();
  const next = PATH.find((n) => best < n);
  return (
    <div className="sc-path">
      <div className="sc-path-top"><b>발도장 길</b><span className="faint">{next ? `다음 마디 ${next}일` : "끝까지 왔어요"}</span></div>
      <div className="sc-path-track" role="img" aria-label={`지금 ${streak}일, 가장 길게 ${best}일. 마디 ${PATH.join("·")}일 중 ${reached}개 지남`}>
        <span className="sc-path-line" />
        <span className={`sc-path-fill${move ? " move" : ""}`} style={{ width: `calc((100% - 40px) * ${pos})` }} />
        {PATH.map((n, i) => (
          <span key={n} className={`sc-node${i < reached ? " got" : ""}`} style={{ left: `calc(20px + (100% - 40px) * ${(i + 1) / PATH.length} - 17px)` }}>
            <img src={STEP_IMG[i < reached ? i + 1 : 0]} alt="" />
            <span>{n}</span>
          </span>
        ))}
        <span className={`sc-me${move ? " move" : ""}`} style={{ left: `calc(20px + (100% - 40px) * ${pos} - 14px)` }} aria-hidden="true"><Ico name="paw" size={16} /></span>
      </div>
    </div>
  );
}

export default function StampCard({ dog, today = todayKey(), onCheck, onOpenAwards, children }) {
  const [small, setSmall] = useState(() => readJSON(SIZE_KEY, {}).size === "small");
  const s = useMemo(() => streakOf(dog.id, today), [dog.id, today]);
  const cells = useMemo(() => weekCells(dog.id, today), [dog.id, today]);
  const sum = useMemo(() => awardsSummary(dog, today), [dog, today]);
  const r = useMemo(() => rewardsOf(dog.id, today), [dog.id, today]);
  const month = daysThisMonth(dog.id, today);
  const weekDone = cells.every((c) => c.kind === "stamp" || c.kind === "rest");
  // 그날 처음 보는가(움직임은 한 번만)
  const [seen] = useState(() => readJSON(SEEN_KEY, {})[dog.id] || {});
  const firstToday = s.checkedToday && seen.date !== today;
  const newRest = new Set(cells.filter((c) => c.kind === "rest" && !(seen.rest || []).includes(c.date)).map((c) => c.date));
  const weekKey = cells[0].date;
  const celebrateWeek = weekDone && seen.week !== weekKey;
  useEffect(() => {
    if (!firstToday && !newRest.size && !celebrateWeek) return;
    const all = readJSON(SEEN_KEY, {});
    all[dog.id] = { date: s.checkedToday ? today : seen.date || "", rest: [...new Set([...(seen.rest || []), ...newRest])].slice(-20), week: weekDone ? weekKey : seen.week || "" };
    writeJSON(SEEN_KEY, all);
    if (celebrateWeek) setTimeout(() => haptic("Medium"), 700); // 한 주 완성(스토어 앱)
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { const v = !small; setSmall(v); writeJSON(SIZE_KEY, { size: v ? "small" : "big" }); };
  const hide = streakHidden(); // 연속 기록 숨기기(12/16): 이번 달 도장 수만
  const rest = hide ? null : restLine(s, today);
  const headline = hide ? (month ? `이번 달 도장 ${month}개` : "오늘 첫 도장 찍어 볼까요?") : s.streak > 0 ? `${s.streak}일째 이어지는 중` : s.checkedToday ? "오늘 첫 도장!" : "오늘 첫 도장 찍어 볼까요?";
  // 상장(달마다·이야기 상)이 있으면 수와 최근 상장, 없고 배지만 있으면 배지 수, 아무것도 없으면 첫 체크 안내("새로"는 받은 게 있을 때만)
  const awardsLine = sum.count ? `상장 ${sum.count}장${sum.latest ? ` · ${Number(sum.latest.month.slice(5))}월 ${sum.latest.name}` : ""}` : sum.badges ? `배지 ${sum.badges}개 받았어요` : "첫 체크를 하면 첫 상장을 받아요";

  if (small) {
    const next = r.toNext || 7;
    const dim = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
    const pct = hide ? Math.round((month / dim) * 100) : Math.round(((7 - next) / 7) * 100); // 숨기기면 이번 달 채운 만큼
    return (
      <section className="sc-card small" aria-label="하루 체크">
        <div className="sc-mini">
          <span className="sc-ring" style={{ background: `conic-gradient(var(--warm) 0 ${pct}%, var(--sc-empty) ${pct}% 100%)` }} aria-hidden="true"><span><b>{hide ? month : s.streak}</b><small>{hide ? "개" : "일째"}</small></span></span>
          <div className="sc-mini-body">
            <div className="sc-bars" aria-hidden="true">{cells.map((c) => <span key={c.date} className={c.kind} />)}</div>
            <span className="sc-mini-lab" aria-hidden="true">{cells.map((c) => <span key={c.date} className={c.isToday ? "today" : ""}>{c.label}</span>)}</span>
            <button type="button" className="link-btn sc-mini-go" onClick={onOpenAwards}>{s.streak > 0 && !hide ? `배지까지 ${next}번 · ` : ""}{sum.count ? `상장 ${sum.count}장` : sum.badges ? `배지 ${sum.badges}개` : "상장함"} ›</button>
          </div>
          <button type="button" className="sc-size" onClick={toggle} aria-expanded="false" aria-label="크게 보기"><Chevron down /></button>
        </div>
        {!s.checkedToday && onCheck && <button type="button" className="btn-primary sc-check" onClick={onCheck}>오늘 체크하러 가기</button>}
        {children}
      </section>
    );
  }
  return (
    <section className={`sc-card${weekDone ? " week-done" : ""}${celebrateWeek ? " cheer" : ""}`} aria-label="하루 체크">
      {weekDone && <span className="sc-ribbon" aria-hidden="true"><img src="/awards/stamp-star.webp" alt="" />{celebrateWeek && <><i /><i /><i /><i /></>}</span>}
      <div className="sc-head">
        <img className="sc-head-ico" src="/awards/stamp-paw.webp" alt="" />
        <div className="sc-head-text">
          <b className="sc-headline">{headline}</b>
          <span className="faint">{hide ? (r.badges ? `배지 ${r.badges}개` : "체크한 날마다 도장을 찍어요") : <>{s.best > s.streak ? `가장 길게 이어진 건 ${s.best}일 · ` : ""}이번 달 도장 {month}개{r.badges ? ` · 배지 ${r.badges}개` : ""}</>}</span>
        </div>
        <button type="button" className="sc-size" onClick={toggle} aria-expanded="true" aria-label="작게 보기"><Chevron /></button>
      </div>
      {rest && <p className="sc-rest">{rest}</p>}
      <WeekRow cells={cells} grow={firstToday} wobble={newRest} />
      {weekDone && <p className="sc-week-done">이번 주 도장을 다 모았어요!</p>}
      {!hide && <PawPath streak={s.streak} best={s.best} move={firstToday} />}
      <button type="button" className={`sc-awards${sum.fresh ? " fresh" : ""}`} onClick={onOpenAwards}>
        <img src="/awards/tier1-crayon.webp" alt="" />
        <span>{awardsLine}</span>
        {sum.fresh && (sum.count || sum.badges) > 0 && <span className="sc-new">새로</span>}
        <span className="sc-awards-go">상장함 ›</span>
      </button>
      {!s.checkedToday && onCheck && <button type="button" className="btn-primary sc-check" onClick={onCheck}>오늘 체크하러 가기</button>}
      {children}
    </section>
  );
}

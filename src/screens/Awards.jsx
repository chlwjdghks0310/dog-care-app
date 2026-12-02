import { useMemo, useRef, useState } from "react";
import Ico from "../components/Ico";
import { BottomSheet } from "../components/AccountCard";
import { StampRewards } from "../components/Pieces";
import { STEP_IMG } from "../components/StampCard";
import { awardsOf, markSeen, TIER_NAMES } from "../services/awards";
import { buildMonthlyReport } from "../services/monthlyReport";
import { shareDiaryCard } from "../services/shareCard";
import { toast } from "../services/toast";
import { haptic } from "../services/native";
import { todayKey } from "../utils/date";

// 상장함(12/2, 시안 Trophy — 듀오링고 업적 화면 구조): 통계 2×2 → 우리 아이 기록(가로) → 자라는 배지 3열 → 발도장 배지 → 이 달의 상장 벽 → 이야기 상.
// 누르면 아래에서 상세 시트(배지는 끌면 살짝 기울어짐). 받은 것만 색, 아직은 연필 스케치("받는 중"). 순위·건강 판정 없음.
const SEALS = ["orange", "blue", "green", "pink", "purple", "yellow"];
const sealOf = (month) => `/awards/seal-${SEALS[Number(month.slice(5, 7)) % SEALS.length]}.webp`;
const ymd = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : "");
const ym = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`;

// 배지 그림: 단계 재질 리본 + 가운데 스티커(발도장은 손그림 도장)
export function BadgeArt({ b, size = 72 }) {
  return (
    <span className={`aw-badge t${b.tier}`} style={{ width: size, height: size * 1.3 }}>
      <img className="aw-badge-bg" src={STEP_IMG[b.tier]} alt="" />
      <span className="aw-badge-ico" style={{ width: size * 0.44, height: size * 0.44, top: size * (b.tier === 0 ? 0.21 : 0.258) }}>{/* 12/2: 메달 그림의 크림 원 한가운데(연필 단계만 원이 조금 위) */}
        {b.img ? <img src={b.img} alt="" /> : <Ico name={b.ico} size={Math.round(size * 0.4)} sticker />}
      </span>
      {b.tier === 3 && <span className="aw-glitter" aria-hidden="true"><i /><i /><i /></span>}
    </span>
  );
}

export default function Awards({ dog, onBack, backLabel = "← 케어로", onOpenCharacter }) {
  const today = todayKey();
  const [ver, setVer] = useState(0); // 본 것 표시 뒤 다시 계산
  const a = useMemo(() => awardsOf(dog, today), [dog, today, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(null); // { kind: "badge"|"month"|"story", item }
  const show = (kind, item) => {
    setOpen({ kind, item });
    haptic("Light");
    if (kind === "badge" && item.isNew) markSeen(dog.id, { badge: item.id });
    if (kind === "story" && item.isNew) markSeen(dog.id, { story: item.id });
    if (kind === "month" && item.isNew) markSeen(dog.id, { month: item.month });
  };
  const close = () => (setOpen(null), setVer((v) => v + 1));
  const got = a.badges.filter((b) => b.tier > 0).length;

  return (
    <div className="screen aw">
      <button type="button" className="btn-ghost" style={{ marginBottom: 12 }} onClick={onBack}>{backLabel}</button>
      <header className="aw-head rise-in">
        <span className="aw-photo">{dog.photo ? <img src={dog.photo} alt="" /> : <Ico name="dog" size={30} sticker />}</span>
        <div>
          <div className="h1" style={{ margin: 0 }}>{dog.name} 상장함</div>
          <p className="subtle" style={{ margin: 0 }}>상장 {a.stats.awards}장 · 배지 {got}개</p>
        </div>
      </header>

      <div className="aw-stats rise-in" style={{ animationDelay: ".04s" }}>
        <div><b>D+{a.stats.together || 0}</b><span>함께한 날</span></div>
        <div><b>{a.stats.best}일</b><span>가장 길게 이어진 체크</span></div>
        <div><b>{a.stats.awards}장</b><span>받은 상장</span></div>
        <div><b>{a.stats.monthStamps}개</b><span>이번 달 도장</span></div>
      </div>

      {a.records.length > 0 && (
        <section className="aw-sec rise-in" style={{ animationDelay: ".08s" }}>
          <h2 className="aw-h">우리 아이 기록</h2>
          <div className="aw-records">
            {a.records.map((r) => (
              <div key={r.id} className="aw-record">
                <span className={`aw-record-num r-${r.id}`}>{r.num}</span>
                <b>{r.name}</b>
                <span className="faint">{r.at ? ymd(r.at) : r.month ? ym(r.month) : ""} · {r.num}{r.unit}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="aw-sec rise-in" style={{ animationDelay: ".12s" }}>
        <h2 className="aw-h">자라는 배지 <span className="faint">크레파스 → 색종이 → 반짝이 → 금박</span></h2>
        <div className="aw-grid">
          {a.badges.map((b) => (
            <button key={b.id} type="button" className={`aw-cell${b.tier ? "" : " wip"}`} onClick={() => show("badge", b)}>
              {b.isNew && <span className="aw-new">새로</span>}
              <BadgeArt b={b} />
              <span className="aw-num">{b.tier ? b.shown : b.value}<small>{b.tier ? b.unit : `/${b.shown}`}</small></span>
              <b>{b.name}</b>
              <span className="faint">{b.tier ? `${TIER_NAMES[b.tier]} · ${b.tier} / 4` : b.needAdoption ? "입양일을 적으면" : "받는 중"}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="aw-sec rise-in" style={{ animationDelay: ".16s" }}>
        <h2 className="aw-h">발도장 배지 <span className="faint">7번 이어서 체크할 때마다 하나</span></h2>
        <StampRewards dogId={dog.id} today={today} onOpenCharacter={onOpenCharacter} />
      </section>

      <section className="aw-sec rise-in" style={{ animationDelay: ".2s" }}>
        <h2 className="aw-h">이 달의 상장 <span className="faint">달마다 하나씩, 누구나</span></h2>
        <div className="aw-wall">
          <div className="aw-month wip">
            <img src="/awards/tier0-sketch.webp" alt="" />
            <b>{Number(a.current.slice(5, 7))}월</b>
            <span className="faint">받는 중 · 다음 달 1일에</span>
          </div>
          {a.wall.map((w) => (
            <button key={w.month} type="button" className="aw-month" onClick={() => show("month", w)}>
              {w.isNew && <span className="aw-new">새로</span>}
              <img src={sealOf(w.month)} alt="" />
              <b>{w.name}</b>
              <span className="faint">{ym(w.month)}</span>
            </button>
          ))}
        </div>
        {!a.wall.length && <p className="faint aw-empty">이번 달이 지나면 첫 상장이 여기 붙어요.</p>}
      </section>

      <section className="aw-sec rise-in" style={{ animationDelay: ".24s" }}>
        <h2 className="aw-h">이야기 상 <span className="faint">처음 해 본 날</span></h2>
        <div className="aw-stories">
          {a.stories.map((s) => (
            <button key={s.id} type="button" className={`aw-story${s.got ? "" : " wip"}`} disabled={!s.got} onClick={() => show("story", s)}>
              {s.isNew && <span className="aw-new">새로</span>}
              <b>{s.name}</b>
              <span className="faint">{s.got ? ymd(s.at) : "아직"}</span>
            </button>
          ))}
        </div>
      </section>
      <p className="faint aw-foot">상장과 배지는 이 폰에 적어 둬요. 순위·건강 판정은 넣지 않아요.</p>

      {open?.kind === "badge" && <BadgeSheet b={open.item} onClose={close} />}
      {open?.kind === "month" && <MonthSheet dog={dog} w={open.item} onClose={close} />}
      {open?.kind === "story" && (
        <BottomSheet title={open.item.name} onClose={close}>
          <div className="aw-detail">
            <img className="aw-detail-seal" src="/awards/tier1-crayon.webp" alt="" />
            <b className="aw-detail-name">{open.item.name}</b>
            <p className="aw-detail-line">{open.item.line}</p>
            <span className="faint">{ymd(open.item.at)}</span>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}

// 배지 상세: 큰 배지(손가락으로 끌면 ±15° 기울어짐) · 단계 길 · 무엇을 세는지
function BadgeSheet({ b, onClose }) {
  const ref = useRef(null);
  const tilt = (e) => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    el.style.transform = `perspective(500px) rotateY(${x * 15}deg) rotateX(${-y * 15}deg)`;
  };
  const reset = () => { if (ref.current) ref.current.style.transform = ""; };
  return (
    <BottomSheet title="자라는 배지" onClose={onClose}>
      <div className="aw-detail">
        <span ref={ref} className="aw-tilt" onPointerMove={tilt} onPointerDown={() => haptic("Light")} onPointerUp={reset} onPointerLeave={reset}>
          <BadgeArt b={b} size={120} />
        </span>
        <b className="aw-detail-name">{b.name}{b.tier ? ` · ${TIER_NAMES[b.tier]}` : ""}</b>
        <p className="aw-detail-line">{b.tier ? `${b.shown}${b.unit} 넘었어요${b.at ? ` · ${ymd(b.at)}` : ""}` : `지금 ${b.value}${b.unit.replace("일 연속", "일")} · ${b.shown}${b.unit.replace("일 연속", "일")}이면 첫 배지`}</p>
        <div className="aw-steps" role="img" aria-label={`단계 ${b.steps.join(", ")} 중 ${b.tier}단계`}>
          {b.steps.map((n, i) => (
            <span key={n} className={`aw-step${i < b.tier ? " got" : ""}`}>
              <img src={STEP_IMG[i < b.tier ? i + 1 : 0]} alt="" />
              <b>{n}</b>
              <small>{TIER_NAMES[i + 1]}</small>
            </span>
          ))}
        </div>
        <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>{b.why}</p>
      </div>
    </BottomSheet>
  );
}

// 이 달의 상장 상세: 상장 리본 + 한마디 + 자랑하기(한 달 리포트와 같은 그림일기 카드)
function MonthSheet({ dog, w, onClose }) {
  const [busy, setBusy] = useState("");
  async function share(story) {
    if (busy) return;
    setBusy(story ? "story" : "feed");
    try { await shareDiaryCard(dog, buildMonthlyReport(dog, w.month), { story }); }
    catch (e) { if (e.name !== "AbortError") toast("카드를 만들지 못했어요. 다시 시도해 주세요.", { ico: "alert" }); }
    finally { setBusy(""); }
  }
  return (
    <BottomSheet title={`${ym(w.month)}의 상장`} onClose={onClose}>
      <div className="aw-detail">
        <img className="aw-detail-seal" src={sealOf(w.month)} alt="" />
        <b className="aw-detail-name">{w.name}</b>
        <p className="aw-detail-line">{w.line}</p>
        <button type="button" className="btn-primary" style={{ width: "100%" }} disabled={!!busy} onClick={() => share(false)}><Ico name="camera" size={18} /> {busy === "feed" ? "만드는 중…" : "이 달 카드로 자랑하기"}</button>
        <button type="button" className="btn-ghost" style={{ width: "100%" }} disabled={!!busy} onClick={() => share(true)}>{busy === "story" ? "만드는 중…" : "스토리용 세로 카드"}</button>
        <p className="faint" style={{ margin: 0, fontSize: 12 }}>산책·하루 체크·기록 수·함께한 날만 들어가고, 증상·병원·체중은 넣지 않아요.</p>
      </div>
    </BottomSheet>
  );
}

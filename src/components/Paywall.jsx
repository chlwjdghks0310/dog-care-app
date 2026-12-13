import { useEffect, useState } from "react";
import Ico from "./Ico";
import { josa } from "../utils/text";
import { useSyncStatus } from "./AccountCard";
import { getPlans, buy, restore, manage, requestRefund, getAccountPlus, TERMS_URL, PRIVACY_URL } from "../services/iap";
import { toast } from "../services/toast";
import { trackAct } from "../services/analytics";

// 아이폰 플러스 결제창(12/7 시안 https://claude.ai/artifact/T4To4gVq7cWdVvZ7k6ovcS, 근거 ../자료용/자료/2026-12-07-페이월-벤치마크.md):
// 실제 결제액이 가장 큰 숫자 · 1년·1개월 카드 같은 크기(1년 먼저 골라 둠, 배지는 "n% 절약" 하나) · 단추 바로 아래 자동 갱신·해지 한 줄 · 이용약관·개인정보·구매 복원.
// 결제는 애플 창. 취소하면 아무 말 없이, 보호자 승인 대기면 그 안내. 웹 결제·가격·링크는 앱 안에 쓰지 않는다(3.1.1(a)).
const BENEFITS = (name) => [
  ["stethoscope", "아플 때, 병원 갈지 같이 판단", "3일째·7일째 먼저 물어보고, 그동안 기록을 보고 지금 병원 갈지·집에서 볼 것까지"], // 12/12 플러스의 얼굴
  ["chatHeart", `${name} 이야기 자세히 듣기`, "기록·지난번 비교·집에서 할 일·병원에 보여 줄 한 장까지 (한 달 30번)"],
  ["users", "같이 돌보는 가족도 함께", "가족 공유로 연결된 가족 모두 플러스예요"],
  ["sparkles", "질문 하루 50개 · 한 달 리포트 해석", "무료는 질문 하루 5개예요"], // 12/11 사용자 "넷플릭스처럼" — 한도는 강아지마다라 비용 그대로
];
const won = (n) => `${Math.round(n).toLocaleString()}원`;
const ymd = (iso) => { const d = new Date(iso); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };

function Links({ onRestore }) {
  return (
    <div className="pw-links">
      <a href={TERMS_URL} target="_blank" rel="noreferrer">이용약관</a><span aria-hidden="true">·</span>
      <a href={PRIVACY_URL} target="_blank" rel="noreferrer">개인정보처리방침</a>
      {onRestore && <><span aria-hidden="true">·</span><button type="button" onClick={onRestore}>구매 복원</button></>}
    </div>
  );
}

function useRestore() {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return; setBusy(true);
    try { const r = await restore(); trackAct(r.found ? "restore_ok" : "restore_none"); toast(r.found ? "플러스를 다시 찾았어요" : "이 Apple 계정엔 산 플러스가 없어요", { ico: r.found ? "party" : "search" }); }
    catch (e) { toast(e.message || "복원하지 못했어요. 잠시 뒤 다시 시도해 주세요", { ico: "alert" }); }
    finally { setBusy(false); }
  };
  return run;
}

export default function Paywall({ dog, onOpenAccount, onOpenAsk }) {
  const user = useSyncStatus().user;
  const [plans, setPlans] = useState(null); // { year, month, canPay } | { error }
  const [pick, setPick] = useState("year");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null); // "done" | "pending" | null
  const [err, setErr] = useState("");
  const onRestore = useRestore();
  const load = () => { setPlans(null); getPlans().then((p) => (setPlans(p), trackAct("paywall"))).catch((e) => (setPlans({ error: true, why: e?.why || "" }), trackAct("pay_noload"))); }; // 플러스 분석(12/8): 가격이 보인 기기 · 못 불러온 기기
  useEffect(load, [user?.id]);

  if (state === "done") {
    const s = getAccountPlus();
    return (
      <div className="pw">
        <div className="pw-done"><Ico name="party" size={56} /><div className="h1">플러스가 열렸어요</div><p>{josa(dog.name, "이랑", "랑")} 더 자세히 이야기해요</p></div>
        <div className="pw-on3"><div><Ico name="stethoscope" size={28} />아플 때 판단</div><div><Ico name="chatHeart" size={28} />자세히 듣기</div><div><Ico name="users" size={28} />가족도 함께</div></div>
        <div>
          {s?.expiresAt && <div className="pw-row"><span>다음 결제</span><span>{ymd(s.expiresAt)} (자동 갱신)</span></div>}
          <div className="pw-row last"><span>관리 · 해지</span><span>설정 › 멍케어 플러스</span></div>
        </div>
        {onOpenAsk && <button type="button" className="btn-primary pw-cta" onClick={onOpenAsk}>{josa(dog.name, "에게", "에게")} 자세히 물어보기</button>}
      </div>
    );
  }

  const y = plans?.year, m = plans?.month;
  const sel = pick === "year" ? y : m;
  const save = y && m ? Math.round((1 - y.price / (m.price * 12)) * 100) : 0;
  const start = async () => {
    if (!user) return onOpenAccount?.();
    if (!sel || busy) return;
    setBusy(true); setErr("");
    trackAct(pick === "year" ? "pay_year" : "pay_month");
    try {
      const r = await buy(sel);
      if (r.ok) (setState("done"), trackAct("pay_ok"));
      else if (r.pending) setState("pending");
      else if (r.cancelled) trackAct("pay_cancel");
    } catch (e) { setErr(e.message); trackAct("pay_fail"); }
    finally { setBusy(false); }
  };
  return (
    <div className="pw">
      <div className="pw-hero"><img src="/avatar/pomeranian/idle.png" alt="" /><div className="h1">멍케어 플러스</div><p>{josa(dog.name, "을", "를")} 더 자세히 챙겨요</p></div>
      <div className="pw-ben">{BENEFITS(dog.name).map(([ico, t, d]) => <div className="pw-b" key={t}><Ico name={ico} size={30} /><div><b>{t}</b><span>{d}</span></div></div>)}</div>
      <p className="pw-fine">아플 때 판단은 진단이 아닌 참고 안내예요. 결정은 수의사와 함께.</p>
      {!plans ? <p className="pw-renew">가격을 불러오는 중…</p> : plans.error || !y || !m ? (
        <div className="pw-wait"><Ico name="alert" size={24} /><span><b>가격을 불러오지 못했어요</b>인터넷을 확인하고 다시 눌러 주세요. <button type="button" className="link-btn" onClick={load}>다시 불러오기</button>{plans.why && <small style={{ display: "block", opacity: 0.7, marginTop: 4, wordBreak: "break-all" }}>(원인: {plans.why})</small>}</span></div>
      ) : (
        <>
          <div className="pw-plans" role="radiogroup" aria-label="기간">
            <button type="button" role="radio" aria-checked={pick === "year"} className={`pw-plan${pick === "year" ? " on" : ""}`} onClick={() => setPick("year")}>
              {save > 0 && <span className="pw-tag">{save}% 절약</span>}
              <span className="nm"><i className="rd" />1년</span><span className="pr">{y.price.toLocaleString()}<small>원</small></span>
              <span className="per">1년마다 결제<br />월 {Math.round(y.price / 12).toLocaleString()}원꼴</span>
            </button>
            <button type="button" role="radio" aria-checked={pick === "month"} className={`pw-plan${pick === "month" ? " on" : ""}`} onClick={() => setPick("month")}>
              <span className="nm"><i className="rd" />1개월</span><span className="pr">{m.price.toLocaleString()}<small>원</small></span>
              <span className="per">매달 결제</span>
            </button>
          </div>
          {!user && <div className="pw-login"><Ico name="lock" size={22} /><span>먼저 로그인해요. 휴대폰을 바꾸거나 다시 깔아도 플러스가 그대로 따라와요.</span></div>}
          {state === "pending" && <div className="pw-wait"><Ico name="users" size={24} /><span><b>보호자 승인을 기다리고 있어요</b>가족 공유 보호자가 승인하면 바로 켜져요. 이 화면은 닫아도 돼요.</span></div>}
          {plans.canPay === false ? <p className="pw-renew">이 기기는 앱 안 결제가 꺼져 있어요(스크린 타임 › 콘텐츠 및 개인정보 보호 제한).</p> : (
            <button type="button" className="btn-primary pw-cta" disabled={busy} onClick={start}>{busy ? "Apple 결제 창을 여는 중…" : !user ? "로그인하고 시작하기" : `${pick === "year" ? "1년" : "1개월"} ${won(sel.price)}으로 시작하기`}</button>
          )}
          {err && <p className="error-text" role="alert" style={{ margin: 0, textAlign: "center" }}>{err}</p>}
          <p className="pw-renew">{pick === "year" ? "1년마다" : "매달"} 자동 갱신 · 언제든 <b>설정 › 멍케어 플러스</b>에서 해지</p>
        </>
      )}
      <Links onRestore={user ? onRestore : onOpenAccount} />
      <p className="pw-fine">결제는 Apple 계정으로 해요. 환불은 Apple이 처리해요.<br />기록·병원용 기록·가이드·가족 공유는 계속 무료예요.</p>
    </div>
  );
}

// 구독 중(아이폰): 결제창 대신 상태 카드. 해지는 애플 구독 화면으로 한 번에, 환불 요청도 스크롤 없이.
export function AppleSub({ dog }) {
  const [s, setS] = useState(getAccountPlus);
  useEffect(() => { const on = () => setS(getAccountPlus()); window.addEventListener("dogcare-plus-changed", on); return () => window.removeEventListener("dogcare-plus-changed", on); }, []);
  const onRestore = useRestore();
  const go = (fn) => () => fn().catch((e) => toast(e.message || "잠시 뒤 다시 시도해 주세요", { ico: "alert" }));
  const year = /year|annual/i.test(s?.product || "");
  if (s?.family) return <FamilyPlus dog={dog} name={s.family.name} />;
  return (
    <div className="pw">
      {s?.billingIssue && <div className="pw-banner"><Ico name="wallet" size={26} /><span><b>결제 수단을 확인해 주세요</b>{s.expiresAt ? `${ymd(s.expiresAt)}까지는 플러스 그대로예요.` : "확인하는 동안 플러스는 그대로예요."}</span><button type="button" onClick={go(manage)}>확인하기</button></div>}
      <div className="pw-sub">
        <div className="hd"><Ico name="chatHeart" size={24} />이용 중 {s?.product && <span className="pw-chip">{year ? "1년" : "1개월"}</span>}</div>
        {s?.expiresAt && <div className="pw-row"><span>{s.willRenew === false ? "끝나는 날" : "다음 결제"}</span><span>{ymd(s.expiresAt)}</span></div>}
        <p className="pw-note">{s?.willRenew === false ? `해지했어요. ${s.expiresAt ? ymd(s.expiresAt) : "기간 끝"}까지 그대로 써요.` : `해지해도 ${s?.expiresAt ? ymd(s.expiresAt) : "기간 끝"}까지 그대로 써요. 해지는 Apple 구독 화면에서 바로 돼요.`} {josa(dog.name, "의", "의")} 기록은 해지해도 지워지지 않아요.</p>
        <div className="pw-two"><button type="button" className="btn-primary" onClick={go(manage)}>{s?.willRenew === false ? "구독 관리" : "구독 관리 · 해지"}</button><button type="button" className="pw-ghost" onClick={onRestore}>구매 복원</button></div>
        <div className="pw-links left"><button type="button" onClick={go(requestRefund)}>환불 요청 (Apple이 처리해요)</button><a href={TERMS_URL} target="_blank" rel="noreferrer">이용약관</a></div>
      </div>
    </div>
  );
}

// 12/11 가족 함께 플러스: 내가 안 샀어도 같은 강아지를 돌보는 가족이 구독 중이면 — 두 번 사지 않게 결제창 대신 이 카드
export function FamilyPlus({ dog, name }) {
  return (
    <div className="pw">
      <div className="pw-sub">
        <div className="hd"><Ico name="users" size={24} />가족과 함께 쓰는 중</div>
        <p className="pw-note"><b>{name}</b>님의 플러스로 {josa(dog.name, "의", "의")} 아플 때 판단·자세히 듣기·질문 50개를 같이 써요. 결제·해지는 {name}님 폰에서 해요.</p>
        <div className="pw-on3"><div><Ico name="stethoscope" size={28} />아플 때 판단</div><div><Ico name="chatHeart" size={28} />자세히 듣기</div><div><Ico name="users" size={28} />가족도 함께</div></div>
      </div>
    </div>
  );
}

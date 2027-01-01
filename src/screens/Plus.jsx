import { useEffect, useState } from "react";
import { josa } from "../utils/text";
import Ico from "../components/Ico";
import { fetchStatus } from "../services/character";
import Checkout from "./Checkout";
import PlusManage from "./PlusManage";
import { recordBetaPlus, getBilling, PLUS_MONTH, PLUS_YEAR, won, BILLING_OPEN, PAY_OPENS, iphoneOpen, payWhen } from "../services/billing";
import { STORE } from "../services/store";
import OpenNotify from "../components/OpenNotify";
import { webOnly, isNative } from "../services/native";
import { isPlus } from "../services/plus";
import { iapReady, accountPlus, getAccountPlus } from "../services/iap";
import Paywall, { AppleSub, FamilyPlus } from "../components/Paywall";

// 멍케어 플러스(11/17, 사용자 결정): 설정에 따로 있는 칸. 11/25: 코드 입력을 없애고, 결제가 열릴 때까지는 가격 안내 + [열리면 알려 주세요]만.
// 11/18 다시 짬(사용자: 폰에서 잘림·AI티·아이콘 겹침): 스티커 아이콘을 기능마다 다르게(플러스=트로피 win, 비서=chatHeart, 캐릭터=video, 진료 정리=clipboard, 리포트=chart, 코드=lock),
// 세로 한 줄 구성, 무료/플러스 차이는 작은 표로.
export default function Plus({ dog, onOpenCharacter, onOpenMonth, onOpenAccount, onOpenAsk }) {
  const [st, setSt] = useState(() => (isPlus(dog.id) ? { offline: true, cached: true, plus: true } : null)); // 서버에 묻는 동안 마지막으로 알던 플러스 상태부터
  const [, setErr] = useState("");
  const [checkout, setCheckout] = useState(false);
  const load = () => fetchStatus(dog.id).then(setSt).catch((e) => (setErr(e.message), setSt({ offline: true })));
  useEffect(() => { load(); }, [dog.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const plus = st?.offline ? isPlus(dog.id) : Boolean(st?.plus); // 서버에 못 닿으면 마지막으로 알던 상태로(오류처럼 보이지 않게)
  useEffect(() => { if (plus && !accountPlus() && !getBilling(dog.id).plan) recordBetaPlus(dog.id, ""); }, [plus, dog.id]); // 예전에 코드를 쓴 강아지도 장부에
  const [acct, setAcct] = useState(accountPlus);
  useEffect(() => { const on = () => setAcct(accountPlus()); window.addEventListener("dogcare-plus-changed", on); return () => window.removeEventListener("dogcare-plus-changed", on); }, []);
  // 12/7 아이폰 인앱 구독: 결제창(시안) 또는 구독 중 카드. 예전 코드 플러스(강아지 하나)는 아래 원래 화면 그대로
  if (acct && getAccountPlus()?.family) return <FamilyPlus dog={dog} name={getAccountPlus().family.name} />; // 12/11 가족 함께(웹·안드로이드도)
  if (acct && !iapReady()) return <section className="px-card"><div className="px-feat-title">{josa(dog.name, "은", "는")} 플러스예요</div><p className="px-feat-desc">아이폰 앱에서 시작한 플러스예요. 관리·해지는 아이폰 설정 › 내 이름 › 구독에서 할 수 있어요.</p></section>;
  if (iapReady() && (acct || !plus)) return acct ? <AppleSub dog={dog} /> : <Paywall dog={dog} onOpenAccount={onOpenAccount} onOpenAsk={onOpenAsk} />;
  return (
    <div className="px">
      <header className="px-hero">
        <Ico name="star" size={48} />
        <div>
          <div className="h1" style={{ margin: 0 }}>멍케어 플러스</div>
          <p className="px-lead">{plus ? `${josa(dog.name, "은", "는")} 플러스예요. 고마워요!` : (BILLING_OPEN || (!isNative() && !iphoneOpen()) ? "기록·수첩·가이드·가족 공유는 언제나 무료. 플러스는 아플 때 같이 판단, 자세히 듣기, 우리 아이 캐릭터를 더해요." : "기록·수첩·가이드·가족 공유는 언제나 무료. 플러스는 아플 때 같이 판단과 자세히 듣기를 더해요.")}</p>
        </div>
      </header>
      {plus ? <PlusManage dog={dog} /> : (
        <div className="px-price">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}><span className="px-dim">{isNative() ? "안드로이드 앱" : "가격"}</span><span className="chip">{isNative() ? "준비 중" : iphoneOpen() ? "아이폰 앱에서" : `${PAY_OPENS}에 열려요`}</span></div>
          {/* 12/30 안드로이드 앱(아이폰 앱은 위 Paywall): 결제가 아직 없어 가격·날짜를 안 보인다 */}
          {isNative() ? <p className="px-note" style={{ margin: 0 }}>플러스는 아직 시작할 수 없어요. 지금은 무료 기능을 그대로 쓰면 돼요.</p> : <div style={{ width: "100%" }}><b>월 {won(PLUS_MONTH)}</b> <span className="px-dim">또는</span> <b>연 {won(PLUS_YEAR)}</b> {!iphoneOpen() && <span className="px-dim">(연간엔 기본 캐릭터 1번 포함)</span>}</div>}
          {iphoneOpen() && !isNative() && <p className="px-note" style={{ margin: 0 }}>아이폰 앱에서 시작할 수 있어요. 안드로이드·웹은 준비 중이에요.{/iPhone|iPad/.test(navigator.userAgent) && STORE.ios && <> <a href={STORE.ios} target="_blank" rel="noreferrer">App Store에서 받기 ›</a></>}</p>}
          {BILLING_OPEN && <button type="button" className="btn-primary" style={{ width: "100%", marginTop: 4 }} onClick={() => setCheckout(true)}>플러스 시작하기</button>}
        </div>
      )}
      {checkout && <Checkout dog={dog} intent="plus" plus={plus} onClose={() => setCheckout(false)} onChanged={load} onOpenCharacter={() => (setCheckout(false), onOpenCharacter?.())} />}

      <section className="px-card">
        <div className="px-sec">지금 플러스에만</div>
        <Feature ico="stethoscope" title="아플 때, 병원 갈지 같이 판단" on={plus}
          desc="아픈 동안 3일째·7일째에 먼저 물어보고, 그동안 기록과 오늘 상태를 보고 지금 병원에 갈지·집에서 무엇을 지켜볼지 말해 줘요. 병원에 보여 줄 한 장까지. 무료는 처음 아플 때 한 번 써 볼 수 있어요." />
        <Feature ico="chatHeart" title="플러스 비서" on={plus}
          desc="질문하면 우리 아이가 기록(진료·약·체중·하루 체크, 길게는 1년 치)을 보고 답해요. 플러스는 그 아래 [자세히 듣기]로 결론·확인할 것·이유·병원 신호까지." />
        <table className="px-table"><tbody>
          <tr><th></th><th>무료 비서</th><th>플러스 비서</th></tr>
          <tr><td>답</td><td>우리 아이가 직접<br /><span className="px-dim">한마디 · 왜 그럴까 · 해 줄 것 · 병원 신호</span></td><td>같은 답 + [자세히 듣기]<br /><span className="px-dim">기록·지난번 비교·이유·집에서 할 일·병원 신호·물어볼 것 + 병원에 보여 줄 한 장</span></td></tr>
          <tr><td>하루</td><td>새 질문 5개<br /><span className="px-dim">이어 묻기 두 번씩</span></td><td>새 질문 50개<br /><span className="px-dim">자세히 한 달 30번</span></td></tr>
          <tr><td>기록 반영</td><td>✓</td><td>✓</td></tr>
        </tbody></table>
        <p className="px-note">둘 다 진단을 단정하거나 약 용량을 말하지 않아요. 응급 신호면 병원 안내가 먼저.{webOnly(" 평균적인 답이 궁금하면 답 아래 ChatGPT 버튼을 그대로 쓸 수 있어요.")}</p>
        <Feature ico="calendar" title="한 달 리포트 비서 해석" on={plus} onClick={onOpenMonth}
          desc="한 달 리포트(달라진 점·겹쳐 보기·달력·체중 흐름·자랑 카드)는 누구나 무료. 플러스는 비서가 그 달을 한 문단으로 읽어 줘요." />
      </section>

      <section className="px-card">
        <div className="px-sec">{BILLING_OPEN || !isNative() ? "플러스와 함께" : "언제나 무료"}</div>
        {(BILLING_OPEN || !isNative()) && <Feature ico="video" title="우리 아이 캐릭터" tag={payWhen()} onClick={onOpenCharacter}
          desc={iphoneOpen() ? "사진으로 만드는 움직이는 우리 아이. 가격과 여는 날은 정해지면 알려 드려요." : "사진으로 만드는 움직이는 우리 아이. 기본(기다리기·고민하기) 4,900원 · 정성(부가 동작 3편) 9,900원. 연간 플러스엔 기본 1번 포함, 정성 올리기는 플러스 할인."} />}
        <p className="px-note">그 밖의 것 — 하루 체크, 기록, 병원용 기록, 이상 신호, 알림, 이번 주·한 달 리포트, 월령별 가이드, 가족 공유, 여러 마리 — 는 계속 무료예요.</p>
      </section>

      {!plus && !BILLING_OPEN && <OpenNotify dog={dog} waiting={st?.waiting} offline={!st || st.offline} onChange={(w) => setSt((s) => ({ ...s, waiting: w }))} />}
    </div>
  );
}

function Feature({ ico, title, desc, tag, on, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} className={`px-feat${onClick ? " tap" : ""}`} onClick={onClick}>
      <Ico name={ico} size={38} />
      <div className="px-feat-body">
        <div className="px-feat-title">{title} {on && <Ico name="check" size={16} style={{ color: "var(--accent-strong)", verticalAlign: "-3px" }} />} {tag && <span className="px-tag">{tag}</span>}</div>
        <div className="px-feat-desc">{desc}</div>
      </div>
      {onClick && <span className="chev" aria-hidden="true">›</span>}
    </Tag>
  );
}

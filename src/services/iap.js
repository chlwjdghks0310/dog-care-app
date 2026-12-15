import { isNative } from "./native";
import { supabase } from "./supabase";
import { API_BASE } from "./aiClient";
import { readJSON, writeJSON } from "./storage";

// 아이폰 인앱 구독(12/7 사용자 "추천대로"): 애플 결제는 RevenueCat이 받고, 플러스인지는 서버(entitlements)가 정한다.
// 계정 단위 — 사기 전 로그인 필수(휴대폰을 바꿔도 따라오게). RevenueCat 사용자 = Supabase user id.
// 스위치는 빌드 때 넣는 공개 키 하나(VITE_RC_IOS_KEY): 없으면 지금처럼 "1월에 열려요" 화면. 서버에 숨은 스위치는 없다(애플 2.5.19).
const RC_KEY = (import.meta.env?.VITE_RC_IOS_KEY || "").trim();
export const iapReady = () => isNative() && globalThis.Capacitor?.getPlatform?.() === "ios" && Boolean(RC_KEY);
export const ENTITLEMENT = "plus"; // RevenueCat 대시보드 Entitlement 이름
export const TERMS_URL = "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"; // 애플 표준 EULA(앱스토어 설명에도 같은 링크)
export const PRIVACY_URL = "https://meongcare.kr/?privacy";

const KEY = "dogcare-plus-v1"; // 서버가 알려 준 계정 플러스 { plus, expiresAt, product, willRenew, billingIssue, at }
export const getAccountPlus = () => readJSON(KEY, null);
export const accountPlus = () => { const s = getAccountPlus(); return Boolean(s?.plus && (!s.expiresAt || new Date(s.expiresAt) > new Date())); };
const setAccountPlus = (s) => { writeJSON(KEY, s); window.dispatchEvent(new CustomEvent("dogcare-plus-changed")); };

const session = async () => (await supabase?.auth.getSession().catch(() => null))?.data?.session || null;
export const accessToken = async () => (await session())?.access_token || null;

// 서버에 내 플러스 상태를 묻는다(refresh = RevenueCat에 다시 물어 맞춤 — 산 직후·복원 직후). 로그인 전이면 계정 플러스 없음.
export async function refreshPlus({ refresh = false } = {}) {
  const t = await accessToken();
  if (!t) { if (getAccountPlus()) setAccountPlus(null); return null; }
  const r = await fetch(`${API_BASE}/api/billing/me`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessToken: t, refresh }), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r?.ok) return getAccountPlus(); // 서버에 못 닿으면 마지막으로 알던 상태 그대로
  const s = { ...(await r.json()), at: new Date().toISOString() };
  setAccountPlus(s);
  return s;
}

// 12/8: 빌드 21에서 "연결 · timeout" — 어느 줄에서 멈추는지 단계마다 이름을 붙이고, 로그인 확인이 늦어도 결제 연결은 막지 않는다.
// 한 번만 연결(동시에 두 번 configure하지 않게 약속 하나를 같이 씀), 실패하면 다음에 다시.
const timed = (ms, step, job) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("timeout"), { step })), ms))])
  .catch((e) => { throw Object.assign(e instanceof Error ? e : new Error(String(e?.message || e)), { step: e?.step || step, code: e?.code }); });
let rcReady = null, rcUser = null;
async function purchases() {
  if (!iapReady()) throw new Error("이 기기에선 결제할 수 없어요");
  const uid = (await timed(5_000, "연결/로그인 확인", session()).catch(() => null))?.user?.id || null;
  if (!rcReady) {
    rcReady = (async () => {
      const { Purchases } = await timed(10_000, "연결/모듈", import("@revenuecat/purchases-capacitor"));
      await timed(10_000, "연결/설정", Purchases.configure({ apiKey: RC_KEY, ...(uid ? { appUserID: uid } : {}) }));
      rcUser = uid;
      return { rc: Purchases }; // 상자에 담아 돌려준다 — 플러그인은 아무 이름(then 포함)에나 답해서, 그대로 돌려주면 약속으로 착각해 영영 기다린다(빌드 20~22 "연결 · timeout"의 원인)
    })();
    rcReady.catch(() => { rcReady = null; });
  }
  const box = await rcReady;
  if (uid && uid !== rcUser) { await timed(10_000, "연결/계정", box.rc.logIn({ appUserID: uid })); rcUser = uid; } // 로그인한 계정으로 사고 복원한다
  return box; // { rc } — 부르는 쪽은 (await purchases()).rc
}

// 상품 두 개(RevenueCat Offering 'default'의 annual·monthly). 가격 글자는 애플이 준 것을 그대로 쓴다.
// 12/8: 단계마다 끊고, 막힌 단계·이유를 err.why에 담아 화면 아래에 작게 보인다(시험 때 원인 찾기)
const within = (ms, step, job) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("timeout"), { step })), ms))])
  .catch((e) => { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { step: e?.step || step }); });
export async function getPlans() {
  try {
    const p = (await within(30_000, "연결", purchases())).rc;
    const { canMakePayments } = await p.canMakePayments().catch(() => ({ canMakePayments: true }));
    const cur = (await within(20_000, "상품 목록", p.getOfferings())).current;
    const pack = (k) => cur?.[k] ? { pkg: cur[k], price: cur[k].product.price, priceString: cur[k].product.priceString, perMonth: cur[k].product.pricePerMonthString, currency: cur[k].product.currencyCode } : null; // 12/15 심사 2.1(b): 가격 글은 애플이 준 그대로(나라·통화가 달라도 맞게)
    const out = { year: pack("annual"), month: pack("monthly"), canPay: canMakePayments };
    if (!out.year || !out.month) {
      const n = await within(10_000, "애플 상품", p.getProducts({ productIdentifiers: ["plus_year", "plus_month"], type: "SUBSCRIPTION" })).then((r) => r?.products?.length ?? 0).catch((e) => `오류 ${e?.code || ""} ${e?.message || ""}`.trim());
      throw Object.assign(new Error("no packages"), { step: "상품 목록", why: `묶음 ${cur ? Object.keys(cur).filter((k) => cur[k]?.product).join(",") || "비어 있음" : "없음"} · 애플 상품 ${n}개` });
    }
    return out;
  } catch (e) {
    throw Object.assign(e, { why: e.why || `${e.step || "?"} · ${e.code ? `코드 ${e.code} · ` : ""}${(e.message || "").slice(0, 120)}` });
  }
}

// 결과: { ok } | { cancelled } (조용히 돌아감) | { pending } (보호자 승인 대기) — 오류는 한국어 문장으로 던진다
export async function buy(plan) {
  if (!(await session())) throw new Error("먼저 로그인해 주세요");
  const p = (await purchases()).rc;
  try {
    await p.purchasePackage({ aPackage: plan.pkg });
  } catch (e) {
    if (e?.code === "1" || e?.userCancelled) return { cancelled: true };
    if (e?.code === "20") return { pending: true };
    throw new Error("결제를 마치지 못했어요. 잠시 뒤 다시 시도해 주세요.");
  }
  const s = await refreshPlus({ refresh: true });
  return { ok: true, plus: s };
}

export async function restore() {
  const p = (await purchases()).rc;
  const { customerInfo } = await p.restorePurchases();
  const s = await refreshPlus({ refresh: true });
  return { found: Boolean(customerInfo?.entitlements?.active?.[ENTITLEMENT]) || Boolean(s?.plus) };
}

// 해지·관리 = 애플 구독 화면. 환불 = 애플 환불 창(결정은 애플)
// 12/8: 웹 주소를 앱 안 브라우저로 열면 아무것도 안 됐다(TestFlight 시험) → 애플 구독 관리 창을 앱 안에서(SceneDelegate.swift의 ManageSubs, StoreKit).
// 그 창을 못 띄우면 App Store 앱의 구독 화면(itms-apps)으로. 닫고 나면 서버 상태를 다시 맞춘다(해지 예약 표시).
let manageSubs = null;
export async function manage() {
  try {
    manageSubs ||= (await import("@capacitor/core")).registerPlugin("ManageSubs"); // 플러그인은 await로 돌려받지 않는다(then 함정 — purchases() 참고)
    await manageSubs.show();
  } catch {
    window.location.href = "itms-apps://apps.apple.com/account/subscriptions";
    return;
  }
  await refreshPlus({ refresh: true }).catch(() => null);
}
export async function requestRefund() {
  const p = (await purchases()).rc;
  await p.beginRefundRequestForActiveEntitlement();
  return refreshPlus({ refresh: true });
}

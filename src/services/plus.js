import { getCharacter } from "./character";
import { accountPlus, iapReady } from "./iap";

// 멍케어 플러스(11/18 사용자 확정): 플러스 = 플러스 비서 + 한 달 리포트 + 캐릭터(연간 포함·할인). 그 밖은 전부 무료.
// 플러스 여부는 서버가 알려 준 값(fetchStatus → plus)을 폰에 적어 두고 읽는다(코드 쓴 강아지 = 플러스).
import { PLUS_MONTH, PLUS_YEAR } from "./billingCatalog";
export const PLUS_PRICE = { month: PLUS_MONTH, year: PLUS_YEAR }; // 값은 billingCatalog.js 한 곳(11/20)
// 베타 동안은 한 달 리포트를 모두에게 연다(테스터 의견을 받으려고). 결제가 열리면 true로 — 이 한 곳만 바꾼다.
// 12/7 사용자: 2027-01-01부터 플러스 — 단 살 수 있는 곳(결제 키가 든 아이폰 스토어 앱)에서만 잠근다. 웹·안드로이드는 웹 결제가 생길 때까지 무료.
// ponytail: 앱을 켤 때 한 번 계산(자정을 넘겨 켜 둔 채면 다음 실행부터 적용)
const PAID_FROM = "2027-01-01";
const paidNow = () => new Date().toLocaleDateString("sv-SE") >= PAID_FROM;
export const MONTH_REPORT_GATED = iapReady() && paidNow();
export const FREE_TAG = paidNow() ? "지금 무료" : "2026년 12월까지 무료";

// 12/7: 계정 구독(아이폰 인앱 — 한 번 사면 모든 강아지) 또는 예전 코드 플러스(강아지 하나)
export const isPlus = (dogId) => accountPlus() || Boolean(getCharacter(dogId)?.plus);
export const canSeeMonthReport = (dogId) => !MONTH_REPORT_GATED || isPlus(dogId);

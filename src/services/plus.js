import { getCharacter } from "./character";
import { accountPlus } from "./iap";

// 멍케어 플러스(11/18 사용자 확정): 플러스 = 플러스 비서 + 한 달 리포트 + 캐릭터(연간 포함·할인). 그 밖은 전부 무료.
// 플러스 여부는 서버가 알려 준 값(fetchStatus → plus)을 폰에 적어 두고 읽는다(코드 쓴 강아지 = 플러스).
import { PLUS_MONTH, PLUS_YEAR } from "./billingCatalog";
export const PLUS_PRICE = { month: PLUS_MONTH, year: PLUS_YEAR }; // 값은 billingCatalog.js 한 곳(11/20)
export const MONTH_REPORT_GATED = false; // 12/12 사용자: 한 달 리포트는 누구나 무료(1월 잠금 취소). 플러스는 리포트 안 비서 해석 문단만

// 12/7: 계정 구독(아이폰 인앱 — 한 번 사면 모든 강아지) 또는 예전 코드 플러스(강아지 하나)
export const isPlus = (dogId) => accountPlus() || Boolean(getCharacter(dogId)?.plus);
export const canSeeMonthReport = (dogId) => !MONTH_REPORT_GATED || isPlus(dogId);

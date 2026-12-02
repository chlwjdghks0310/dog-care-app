// 스토어 앱 주소(출시하는 날 채운다). 비어 있으면 스토어 안내(StoreMove·InstallGate의 App Store 칸)가 전부 꺼져 있다.
export const STORE = { ios: "https://apps.apple.com/kr/app/id6839963072", android: "" }; // 예: https://apps.apple.com/kr/app/id6839963072 / https://play.google.com/store/apps/details?id=kr.meongcare.app
export const storeLink = (ua = navigator.userAgent) => (/iPhone|iPad|iPod/.test(ua) ? STORE.ios : /Android/.test(ua) ? STORE.android : "");

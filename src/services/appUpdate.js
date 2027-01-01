// 앱스토어 새 버전 안내(1/1 대표님, 1.0.7부터): 아이폰 스토어 앱에서만. 막지 않고 홈 띠 한 줄, 누르면 앱스토어 멍케어 화면.
// 버전은 애플 공개 조회(로그인·키 없음, 사용자 정보 안 보냄)로 안다. 애플이 하루 캐시를 주니 자주 불러도 실제 요청은 하루 한 번.
import { readJSON, writeJSON } from "./storage";
import { isNative } from "./native";
import { STORE } from "./store";

const KEY = "dogcare-app-update-v1"; // { no: 닫은 버전 }
const WAIT = 3 * 86400000; // 자동 업데이트를 켜 둔 사람이 저절로 바뀔 시간

export const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v || "").split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
// '새로운 기능' 첫 문장이 짧으면 그대로 보여 준다(App Store Connect에 적는 글) — 길면 기본 문구
export const firstLine = (notes) => {
  const s = String(notes || "").trim().split(/[.!\n]/)[0].replace(/^[-·•\s]+/, "").trim();
  return s && s.length <= 22 ? s : "";
};
export function pickUpdate(info, current, closed, now = Date.now()) {
  if (!info?.version || !current || !newer(info.version, current) || info.version === closed) return null;
  const out = Date.parse(info.currentVersionReleaseDate);
  return out && now - out >= WAIT ? { version: info.version, note: firstLine(info.releaseNotes) } : null;
}

export async function checkUpdate() {
  if (!isNative() || globalThis.Capacitor?.getPlatform?.() !== "ios") return null;
  try {
    const id = STORE.ios.match(/id(\d+)/)[1];
    const [{ App }, res] = await Promise.all([import("@capacitor/app"), fetch(`https://itunes.apple.com/lookup?id=${id}&country=kr`)]);
    const [info, mine] = [(await res.json()).results?.[0], await App.getInfo()];
    return pickUpdate(info, mine.version, readJSON(KEY, {})?.no);
  } catch {
    return null; // 인터넷 없음 등 — 안내는 덤
  }
}
export const closeUpdate = (version) => writeJSON(KEY, { no: version });
export const openStore = () => { window.location.href = STORE.ios; }; // Capacitor가 바깥 주소를 아이폰에 넘기고, 아이폰이 앱스토어 앱으로 연다

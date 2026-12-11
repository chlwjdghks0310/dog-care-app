// 새 버전으로 바뀐 뒤 처음 열 때 위에 잠깐 보여 줄 한 줄(배포할 때마다 고친다 — 비우면 안 보여 준다). 11/10 베타 준비
// 12/11: 1.0.5(1/1 출시) 문구. 웹은 배포마다 다시 보이니 1/1 전엔 비워 둔다(겨울 집·새 꾸미기는 웹도 1/1에 열림)
import { isNative } from "./services/native";
const NEW_YEAR = Date.now() >= Date.parse("2027-01-01T00:00:00+09:00");
export const WHATS_NEW = isNative() || NEW_YEAR ? "새해 선물 한복과 겨울 집 · 꾸미기가 쉬워졌어요 · 가족도 같이 쓰는 플러스" : "";

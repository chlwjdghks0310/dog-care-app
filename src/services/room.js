// 방 꾸미기 · 크리스마스 방(12/3 사용자 확정, 시안 https://claude.ai/artifact/NEmKLGtk8qeSHFoXTyMriV)
// 정해진 자리 8칸: 벽지·바닥은 처음부터 줌 → 하루 체크한 날마다 "오늘의 상자" 하나(아직 없는 것 셋 중 하나, 꽝 없음, 무료만)
// → 서로 다른 날 6번이면 8/8 → 산타 옷 + 이야기 상 "크리스마스 방 완성상". 받은 건 이벤트가 끝나도 계속 내 것.
// 강아지마다 따로(하루 체크가 강아지마다라서). 폰에만 저장(dogcare-room-v1).
import { readJSON, writeJSON } from "./storage";
import { getDay } from "./dailyCheck";
import { todayKey } from "../utils/date";

const KEY = "dogcare-room-v1";
// 출시 기념 크리스마스 시즌(12/3 사용자): EVENT_START부터 12/31까지 상자가 와요(끝나는 날은 화면에 보임).
// EVENT_START부터 모두(사용자 12/3: "5,6일쯤 바로 내도"). 그 전엔 운영자 계정 폰에서만 보임(operator.js가 적어 둠)
export const EVENT_START = "2026-12-04"; // 12/4 사용자: 1.0.2 승인 → 앱·웹 같이 오늘 열기
export const EVENT_END = "2026-12-31";
// 1월 '겨울 집'(12/7 사용자 "추천대로", 시안 https://claude.ai/artifact/Cs7F6W8TMCMYuLK3KzNCrB, 근거 ../자료용/자료/2026-12-07-벽지-설이벤트.md·꾸미기-운영-벤치마크.md):
// 1/1부터 모두에게 크림 판넬 벽·니트 러그·한복 두 벌(선물로 갖기만 — 방은 바꾸지 않음, 12/9 사용자)
// 상자에선 겨울 소품 14 + 겨울 벽 5가 WINTER_END까지 나옴(받은 건 계속 내 것). 스토어 앱은 날짜로 가리지 않고 1.0.5를 1/1에 [출시]해서 맞춤
export const WINTER_START = "2027-01-01";
export const WINTER_END = "2027-02-28";
export const winterOn = (today = todayKey()) => today <= WINTER_END && (operator() || native() || today >= WINTER_START);
const WINTER_GIFTS = ["w2-cream", "knit", "hanbok-girl", "hanbok-boy"];
// 철 지난 철 물건(안 가진 것)은 목록·개수에서 뺀다
export const seasonOk = (x, room, today) => !x?.season || winterOn(today) || Boolean(room?.own.includes(x.id));

// 크리스마스 세트 8칸(slot = 꾸미기 탭)
// at = 방 안 자리(12/4 사용자: "소품을 계속 추가할 거니까 모두 자연스럽게"). 새 소품은 여기 한 줄만 넣으면 같은 규칙으로 놓인다(components/Room.jsx placeOf).
//   길이 단위는 강아지 키(dogH) — 화면 크기가 달라도 강아지와 소품 비율이 같다. x = 가운데(강아지)에서 옆으로(−왼쪽·+오른쪽)
//   on "wall"  : 벽에 건 것. up = 몰딩(무늬 벽이면 바닥에서 몰딩 높이쯤) 위로 얼마나 띄울지
//   on "ceil"  : 천장 쪽에 매단 것(위 띠 바로 아래)
//   on "floor" : 바닥에 놓인 것. z = 깊이(0 벽 앞 ~ 1 맨 앞, 강아지는 0.5) — 뒤일수록 작고 높게, 앞일수록 위 층
//   on "rug"   : 강아지 밑에 까는 것(강아지 발이 늘 러그 가운데에 오게)
export const ITEMS = [
  { id: "wall", name: "크랜베리 벽", slot: "wall", img: "/room/wall-cranberry.webp?v=2" },
  { id: "floor", name: "꿀색 마루", slot: "floor", img: "/room/floor-honey.webp" },
  { id: "garland", name: "전구 줄", slot: "deco", img: "/room/garland.webp", at: { on: "ceil", x: 0, w: 0.92 } },
  { id: "window", name: "눈 오는 창문", slot: "deco", img: "/room/window.webp", at: { on: "wall", x: -0.74, w: 0.4, up: 0.07 } },
  { id: "wreath", name: "리스", slot: "deco", img: "/room/wreath.webp", at: { on: "wall", x: 0.78, w: 0.27, up: 0.12 } },
  { id: "tree", name: "트리", slot: "prop", img: "/room/tree.webp", at: { on: "floor", x: -0.62, z: 0.1, w: 0.36 } },
  { id: "gifts", name: "선물 상자", slot: "prop", img: "/room/gifts.webp", at: { on: "floor", x: 0.6, z: 0.78, w: 0.25 } },
  { id: "rug", name: "크리스마스 러그", slot: "prop", img: "/room/rug.webp", at: { on: "rug", w: 1.08 } },
];
const START = ["wall", "floor"];
// 크리스마스 옷장(12/3 사용자: "기본 캐릭터 모자·목도리 여러 개, 웃기고 귀엽게"): 방을 다 채우면 산타 옷, 그다음 체크한 날마다 상자에서 한 벌씩
// 영상은 기본 포메에 입힌 것(public/room/outfits/<id>-idle·thinking.mp4 + <id>.webp, 만든 법 scripts/outfit-art.mjs → 점검/캐릭터-시험/크리스마스-옷/make-videos.sh)
export const CLOTHES = [
  { id: "rudolph", name: "루돌프 머리띠" },
  { id: "elf", name: "엘프 모자" },
  { id: "snowman", name: "눈사람 털모자" },
  { id: "treehat", name: "트리 모자" },
  { id: "ginger", name: "진저브레드 후드" },
  { id: "sweater", name: "어글리 스웨터" },
  { id: "ribbon", name: "선물 리본" },
  { id: "beard", name: "산타 수염" },
  { id: "bear", name: "북극곰 후드" },
].map((c) => ({ ...c, slot: "clothes", img: `/room/outfits/${c.id}.webp` }));
// 1월 한복 두 벌(12/7 사용자: 새해 모자 대신) — 상자 아님, 1/1부터 모두에게. 초록 배경(색동에서 초록을 뺌 — 파란 배경은 남색 조끼가 보라로 변함) 점검/캐릭터-시험/크리스마스-옷/make-hanbok.sh → finalize-hanbok.sh
export const SEASON_CLOTHES = [
  { id: "hanbok-girl", name: "털 배자 한복" }, // 12/12 인스타 새해 옷 투표 1위(여4 8표) — 영상만 바꿈, 아이디 그대로
  { id: "hanbok-boy", name: "남색 두루마기" }, // 12/12 투표 1위(남2 12표) · 점검/캐릭터-시험/새해옷-1위/make.sh → finalize.sh
  // 12/9 사용자 "1월 1일에 풀 것만": 새해 3벌은 1월 '겨울' 상자에서(한복 두 벌은 1/1 선물). 2027 = 정미년 양띠. 설날 6벌은 그림만(점검/캐릭터-시험/새해-옷)
  { id: "ny-sheep", name: "양띠 모자", box: true },
  { id: "ny-party", name: "새해 파티", box: true },
  { id: "ny-sunrise", name: "해돋이 털모자", box: true },
].map((c) => ({ ...c, slot: "clothes", season: "winter", img: `/room/outfits/${c.id}.webp` }));
export const SANTA = { id: "santa", name: "산타 옷", img: "/room/pom-santa.webp" };
export const itemOf = (id) => ITEMS.find((i) => i.id === id) || CLOTHES.find((c) => c.id === id) || SEASON_CLOTHES.find((c) => c.id === id) || (id === "santa" ? SANTA : null);
export const isClothes = (id) => CLOTHES.some((c) => c.id === id) || SEASON_CLOTHES.some((c) => c.id === id);
// 기본 캐릭터가 옷을 입은 영상(우리 아이 캐릭터와 같은 위·아래 쌓기 방식)
export const outfitVideo = (id) => (id === "santa"
  ? { idle: "/room/pom-santa-idle.mp4", thinking: "/room/pom-santa-thinking.mp4", poster: "/room/pom-santa.webp", extras: {} }
  : isClothes(id) ? { idle: `/room/outfits/${id}-idle.mp4`, thinking: `/room/outfits/${id}-thinking.mp4`, poster: `/room/outfits/${id}.webp`, extras: {} } : null);
// 지금 입은 옷(받은 것만). 예전 저장값 outfit:true = 산타
export function wearing(room) {
  const id = room.outfit === true ? "santa" : room.outfit || "";
  if (id === "santa") return isDone(room) ? "santa" : "";
  return room.own.includes(id) ? id : "";
}
// 옷장: 받은 옷 수 / 전체(산타 포함)
export const closetOf = (room) => ({ n: (isDone(room) ? 1 : 0) + CLOTHES.filter((c) => room.own.includes(c.id)).length, total: CLOTHES.length + 1 });
// 처음부터 고를 수 있는 기본 벽·바닥·러그(세트 칸이 아님)
// rail = 몰딩 높이(벽 폭 대비, 바닥에서 몰딩 윗선까지 — 그림이 폭에 맞춰 늘어나므로) · 무늬 벽은 0
// top = 그림 맨 위 줄 색(홈 화면 앱 시계 줄을 이 색으로 칠해 방과 이어지게) · tone = 이 벽에 어울리는 단추 색(말풍선 아래 고르기 단추) · 그림은 위로 늘린 것(점검/도구/room-wall-extend.py, v=2)
export const WALLS = [
  { id: "wall", name: "크랜베리", img: "/room/wall-cranberry.webp?v=2", xmas: true, rail: 0.277, tone: "#b8323a", top: "#ded1bc" },
  // 12/5 사용자: 새 방 기본 벽 = 줄무늬(서리 블루에서 눈을 빼고 멍케어 색으로), 색만 바꾼 네 장을 모두 처음부터. 그림 scripts/room-art.mjs set7·set8 → 점검/방-벽-원본/wall-mc-* → room-wall-extend.py
  { id: "stripe", name: "하늘 줄무늬", img: "/room/wall-mc-stripe.webp", rail: 0.318, tone: "#4a72a3", top: "#d4d6d6" },
  { id: "stripe-mint", name: "민트 줄무늬", img: "/room/wall-mc-stripe-mint.webp", rail: 0.318, tone: "#3f7a68", top: "#daded8" },
  { id: "stripe-peach", name: "살구 줄무늬", img: "/room/wall-mc-stripe-peach.webp", rail: 0.318, tone: "#a85a3a", top: "#e5d9ce" },
  { id: "stripe-lilac", name: "라벤더 줄무늬", img: "/room/wall-mc-stripe-lilac.webp", rail: 0.318, tone: "#635a9e", top: "#dcd8da" },
  { id: "sage", name: "세이지", img: "/room/wall-sage.webp?v=2", rail: 0.25, tone: "#5c7a52", top: "#e6dbc6" },
  { id: "forest", name: "포레스트", img: "/room/wall-forest.webp?v=2", rail: 0.272, tone: "#3c6a48", top: "#decfb7" },
  { id: "navy", name: "네이비", img: "/room/wall-navy.webp?v=2", rail: 0.291, tone: "#34507a", top: "#dad1c1" },
  { id: "oak", name: "오크 판넬", img: "/room/wall-oak.webp?v=2", rail: 0.328, tone: "#94643a", top: "#a3ad96" },
  { id: "rose", name: "로즈", img: "/room/wall-rose.webp?v=2", rail: 0.314, tone: "#b05a63", top: "#b89d8a" },
  { id: "frost", name: "서리 블루", img: "/room/wall-frost.webp?v=2", rail: 0.318, tone: "#4a72a3", top: "#cfcdcc" },
  { id: "tartan", name: "겨울 타탄", img: "/room/wall-tartan.webp?v=2", rail: 0, tone: "#9a2e2e", top: "#b8a794" },
  { id: "gingham", name: "톤다운 체크", img: "/room/wall-gingham.webp?v=2", rail: 0, tone: "#a0505a", top: "#afa997" },
  { id: "nordic", name: "눈꽃 북유럽", img: "/room/wall-nordic.webp?v=2", rail: 0, tone: "#4a72a3", top: "#bdcbd0" },
  // 1월 겨울 벽(12/7 벽지 조사 4장: 웨인스코팅 1/3 · 크림 판넬이 포메 털과 대비 3.7:1) — 크림 판넬은 1/1 선물, 나머지는 상자. 그림 room-art.mjs set11 → 점검/방-벽-원본/wall-w* → room-wall-extend.py
  { id: "w2-cream", name: "크림 판넬", img: "/room/wall-w2-cream.webp", thumb: "/room/x/wt-w2-cream.webp", season: "winter", rail: 0.318, tone: "#9a6b3f", top: "#e2ddd4" },
  { id: "w1-oak", name: "밝은 원목", img: "/room/wall-w1-oak.webp", thumb: "/room/x/wt-w1-oak.webp", season: "winter", rail: 0.318, tone: "#8a5a36", top: "#e1dbd2" },
  { id: "w3-celery", name: "셀러리", img: "/room/wall-w3-celery.webp", thumb: "/room/x/wt-w3-celery.webp", season: "winter", rail: 0.318, tone: "#6f7a4a", top: "#babc96" },
  { id: "w4-forest", name: "숲 초록 판넬", img: "/room/wall-w4-forest.webp", thumb: "/room/x/wt-w4-forest.webp", season: "winter", rail: 0.318, tone: "#4f6a57", top: "#e1dcd2" },
  { id: "w5-gingham", name: "작은 깅엄", img: "/room/wall-w5-gingham.webp", thumb: "/room/x/wt-w5-gingham.webp", season: "winter", rail: 0.318, tone: "#9a6b3f", top: "#ddd5c8" },
  { id: "w6-rose", name: "장미 흙빛", img: "/room/wall-w6-rose.webp", thumb: "/room/x/wt-w6-rose.webp", season: "winter", rail: 0.318, tone: "#a0605a", top: "#bd9b8e" },
];
export const FLOORS = [
  { id: "floor", name: "꿀색 마루", img: "/room/floor-honey.webp", xmas: true },
  { id: "light", name: "밝은 오크", img: "/room/floor-light.webp" },
  { id: "herringbone", name: "헤링본", img: "/room/floor-herringbone.webp" },
  { id: "mat", name: "강아지 매트", img: "/room/x/fl-mat.webp" }, // 12/4 밤 시안: 오늘의집 강아지 매트 판매 1위
  { id: "checker", name: "체크 타일", img: "/room/x/fl-checker.webp" },
  { id: "terrazzo", name: "테라조", img: "/room/x/fl-terrazzo.webp" },
  // 12/11 다시: 굵은 털이 원근에 눌려 자갈처럼 보여서 → 고운 결. 사용자 "민무늬랑 마름모 둘 다"(민무늬는 밝기 기울기 빼고 이음매 없이 다듬음)
  { id: "carpet", name: "마름모 카펫", img: "/room/x/fl-carpet.webp?v=2" },
  { id: "carpet-plain", name: "민무늬 카펫", img: "/room/x/fl-carpet-plain.webp" },
];
export const RUGS = [
  { id: "rug", name: "크리스마스 러그", img: "/room/rug.webp", xmas: true },
  { id: "check", name: "빅체크 러그", img: "/room/rug-check.webp" },
  { id: "knit", name: "니트 러그", img: "/room/x/j-rug.webp", season: "winter" }, // 1/1 선물
  { id: "none", name: "없음", img: "" },
];

const all = () => readJSON(KEY, {});
// 12/5 사용자: 처음 방 = 하늘 줄무늬 + 밝은 오크. 소품은 다섯 개를 주되 창문·방석·밥그릇만 놓고, 몬스테라·장난감 바구니는 꾸미기에서 꺼내 쓰게(뭐가 있는지 보게)
export const STARTER_GIFTS = ["f-plant", "d-toys"];
const blank = () => ({ own: [...START, ...STARTER_GIFTS], seen: [...START, ...Object.values(FIRST_PLACE)], wall: "stripe", floor: "light", rug: "rug", hide: [], outfit: "", box: null, doneAt: "", doneSeen: false, hidden: false });
export function getRoom(dogId) {
  const r = all()[dogId];
  // seen = 꾸미기를 연 때까지 받은 것(꾸미기 단추 점 = 그 뒤 새로 받은 수). 예전 방은 지금 가진 걸 다 본 것으로
  const room = r ? { ...blank(), seen: [...(r.own || []), ...START, ...Object.values(FIRST_PLACE)], ...r } : blank();
  // 12/4 사용자: 운영자 폰(운영자 계정 로그인 또는 "통계에서 빼기"를 켠 기기)은 소품·옷을 전부 연 채로
  if (insider()) room.own = [...new Set([...room.own, ...ITEMS.map((i) => i.id), ...CLOTHES.map((c) => c.id), ...DECOR.map((d) => d.id)])];
  if (insider() && !r?.seen) room.seen = [...room.own];
  if (winterOn()) room.own = [...new Set([...room.own, ...WINTER_GIFTS])]; // 선물 넷(저장은 다음 save 때 함께)
  // 12/9 사용자: 1월에도 방은 저절로 안 바꾼다 — 새 사람은 기본 방(줄무늬), 쓰던 사람은 쓰던 그대로. 겨울 집은 알려 주고 직접 고르게
  if (r && winterOn() && !WINTER_GIFTS.every((id) => (r.own || []).includes(id))) queueMicrotask(() => save(dogId, getRoom(dogId))); // 받은 선물이 2월 뒤에도 남게 한 번 저장
  if (slotsOn()) {
    room.own = [...new Set([...room.own, ...Object.values(FIRST_PLACE)])];
    if (!room.place) room.place = defaultPlace(room);
  }
  return room;
}
const insider = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1" || localStorage.getItem("mc-off") === "1"; } catch { return false; } };
function save(dogId, room) {
  const data = all();
  data[dogId] = room;
  writeJSON(KEY, data);
  window.dispatchEvent?.(new CustomEvent("dogcare-room-changed"));
  return room;
}
export const setRoom = (dogId, patch) => save(dogId, { ...getRoom(dogId), ...patch });
// 겨울 집 알림(12/9 사용자: 방은 저절로 안 바꾸고 알려 주고 고르게 — 새로 온 사람도 첫 체크 뒤 바로). 강아지마다 한 번, [나중에]면 다시 안 물음
const WINTER_ASK = "dogcare-winter-ask-v1";
// 옷 선물 안내(1/1 대표님 "한복이 안 보이는데?"): 앱을 열면 하루 체크보다 먼저 한 번. [입혀 보기]면 바로 입고, [나중에]면 옷장에만. 겨울 집 알림은 같은 날 겹치지 않게 다음 날로.
// 선물이 바뀌면(설날 옷) id와 옷만 바꾼다 — id가 다르면 다시 한 번 뜬다
export const GIFT = { id: "hanbok-2027", name: "한복", clothes: ["hanbok-girl", "hanbok-boy"] };
const GIFT_ASK = "dogcare-gift-ask-v1";
export function giftAskPending(dogId) {
  if (!winterOn() || readJSON(GIFT_ASK, {})[dogId]?.id === GIFT.id || readJSON(WINTER_ASK, {})[dogId] === "yes") return false;
  const r = getRoom(dogId);
  return !r.hidden && !GIFT.clothes.includes(r.outfit);
}
export const markGiftAsked = (dogId) => writeJSON(GIFT_ASK, { ...readJSON(GIFT_ASK, {}), [dogId]: { id: GIFT.id, at: todayKey() } });
export const WINTER_SET = { wall: "w2-cream", rug: "knit" };
export const winterAskPending = (dogId) => { if (!winterOn() || readJSON(GIFT_ASK, {})[dogId]?.at === todayKey()) return false; const r = getRoom(dogId); return !r.hidden && !WALLS.find((w) => w.id === r.wall)?.season && !readJSON(WINTER_ASK, {})[dogId]; };
export const markWinterAsked = (dogId, v) => writeJSON(WINTER_ASK, { ...readJSON(WINTER_ASK, {}), [dogId]: v });

// 방 화면(12/4 말풍선 1안): 운영자 폰에 먼저, 사용자 확인 뒤 true로 바꿔 모두에게
export const SCENE_OPEN = true; // 12/4 밤 사용자: "지금이 원하는 느낌" → 1.0.3(빌드 18)·웹 모두에게
export const sceneOn = () => SCENE_OPEN || operator();
const operator = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1"; } catch { return false; } };
// 스토어 앱은 날짜로 가리지 않는다(꺼 둔 채 심사받고 나중에 켜는 건 애플 규칙 위반) — 1.0.2를 12/5에 [출시]해서 맞춘다. 웹만 날짜로 연다
const native = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());
export const eventOn = (today = todayKey()) => today <= EVENT_END && (operator() || native() || Boolean(EVENT_START && today >= EVENT_START));
export const isDone = (room) => ITEMS.every((i) => room.own.includes(i.id));
const checkedOn = (dogId, d) => { const v = getDay(dogId, d); return Boolean(v && v.status !== "unknown"); };
// 방을 보여 줄지: 이벤트 기간이거나, 이미 받은 게 있으면(끝나도 내 방은 남는다). 보호자가 숨기면 안 보임
export const roomVisible = (dogId, today = todayKey()) => { const r = getRoom(dogId); return !r.hidden && (eventOn(today) || r.own.length > START.length); };

// 오늘의 상자(12/4 밤 사용자: "원하는 거 세 개 골라서 세 개 랜덤 뽑기"): 하루 체크를 한 날, 받을 수 있는 것(pool) 중 원하는 셋을 고르면
// 그 셋을 섞어 하나가 나온다. 고른 셋은 그날 고정(닫았다 열어도 다시 못 고름). 남은 게 셋 이하면 고르기 없이 바로 섞기
//   pool = 이벤트 중 크리스마스 소품(방을 다 채운 뒤엔 크리스마스 옷) + 자리 방식이면 방 물건
export function boxToday(dogId, today = todayKey()) {
  const r = getRoom(dogId);
  const ev = eventOn(today);
  if (!(ev || slotsOn()) || !checkedOn(dogId, today)) return null;
  if (r.box?.day === today && r.box.cands?.length) return r.box.got ? null : r.box;
  const notOwn = (list) => list.map((i) => i.id).filter((id) => !r.own.includes(id));
  const winter = winterOn(today) ? notOwn([...WALLS, ...DECOR, ...SEASON_CLOTHES].filter((x) => x.season === "winter" && !WINTER_GIFTS.includes(x.id))) : [];
  const pool = [...(ev ? notOwn(isDone(r) ? CLOTHES : ITEMS) : []), ...winter, ...(slotsOn() ? notOwn(DECOR.filter((d) => d.cat !== "xmas" && !d.season)) : [])];
  if (!pool.length) return null;
  return { day: today, pool, cands: pool.length <= 3 ? pool : [], got: "" };
}
// 고른 셋 저장(받을 수 있는 것 중 서로 다른 셋, 남은 게 적으면 전부)
export function chooseBox(dogId, ids, today = todayKey()) {
  const b = boxToday(dogId, today);
  if (!b || b.cands.length) return b;
  const pick = [...new Set(ids)].filter((id) => b.pool.includes(id));
  if (pick.length !== Math.min(3, b.pool.length)) return null;
  setRoom(dogId, { box: { day: today, cands: pick, got: "" } });
  return getRoom(dogId).box;
}
// 상자 하나 열기 → 고른 셋 중 하나(각각 같은 확률). 같은 날 두 번 열 수 없다
export function openBox(dogId, today = todayKey(), rnd = Math.random) {
  const b = boxToday(dogId, today);
  if (!b?.cands.length) return null;
  const got = b.cands[Math.floor(rnd() * b.cands.length)];
  const r = getRoom(dogId);
  const own = [...new Set([...r.own, got])];
  const done = ITEMS.every((i) => own.includes(i.id));
  const place = decorOf(got) && r.place ? autoPlace(r.place, got) : r.place; // 받은 물건은 맞는 빈자리에 바로 놓기
  save(dogId, { ...r, own, place, box: { day: today, cands: b.cands, got }, hide: r.hide.filter((x) => x !== got), ...(got === "rug" ? { rug: "rug" } : {}), ...(WALLS.some((w) => w.id === got) ? { wall: got } : {}), ...(isClothes(got) ? { outfit: got } : {}), ...(done && !r.doneAt ? { doneAt: today } : {}) });
  return got;
}
// 받은 세트 소품 보이기/숨기기(받은 것만)
export function toggleItem(dogId, id) {
  const r = getRoom(dogId);
  if (!r.own.includes(id)) return r;
  return save(dogId, { ...r, hide: r.hide.includes(id) ? r.hide.filter((x) => x !== id) : [...r.hide, id] });
}
// 지금 방에 보이는 것: 벽·바닥·러그 그림 + 소품 목록
export function sceneOf(room) {
  const pick = (list, id, fallback) => { const x = list.find((w) => w.id === id) || list[0]; return (x.xmas || x.season) && !room.own.includes(x.id) ? fallback : x; };
  const wall = pick(WALLS, room.wall, WALLS[1]), floor = pick(FLOORS, room.floor, FLOORS[1]);
  const rug = room.rug === "none" ? null : pick(RUGS, room.rug, null);
  const show = (id) => room.own.includes(id) && !room.hide.includes(id);
  return { wall: wall.img, rail: wall.rail ?? 0.28, tone: wall.tone || "#b8323a", top: wall.top || "#ded1bc", floor: floor.img, rug: rug?.img || "", props: ITEMS.filter((i) => i.at && i.at.on !== "rug").map((i) => i.id).filter(show) };
}

// ── 12/4 밤 자리(슬롯) 방식 시안(사용자: 소품·가구·벽지·바닥 더, 강아지 집·배변패드, 어디에 뭐가 놓이는지 알게, 겹치지 않게·앞뒤 자연스럽게 꽉 차게)
// 근거 ../자료용/자료/2026-12-04-방꾸미기-배치-확장.md: 정해진 자리 + 자리 안에서 고르기(자유 드래그 X). 앞뒤는 자리 줄이 정함(벽 → 천장 → 러그 → 뒤 B → 가운데 M → 강아지 → 앞 F)
//   x = 가운데에서 화면 끝까지를 1로 본 거리, side −1 왼쪽 · +1 오른쪽, z = 바닥 깊이(0 벽 앞 ~ 1 맨 앞, 강아지 0.5), up = 몰딩 위로(강아지 키 단위)
//   강아지 기둥(가운데)은 러그만 — 앞줄 F는 그 밖에만. 강아지 머리 위 벽 가운데는 말풍선 자리라 비움
export const SLOTS = [
  { id: "C1", on: "ceil", name: "천장" },
  { id: "W1", on: "wall", side: -1, x: 0.78, up: 0.0, size: "big", name: "왼쪽 벽" },
  { id: "W2", on: "wall", side: -1, x: 0.6, up: 0.5, size: "small", name: "왼쪽 벽 위" },
  { id: "W3", on: "wall", side: 1, x: 0.6, up: 0.5, size: "small", name: "오른쪽 벽 위" },
  { id: "W4", on: "wall", side: 1, x: 0.78, up: 0.0, size: "big", name: "오른쪽 벽" },
  { id: "B1", on: "floor", row: "B", side: -1, x: 0.62, z: 0.04, name: "왼쪽 뒤" },
  { id: "B2", on: "floor", row: "B", side: 1, x: 0.62, z: 0.04, name: "오른쪽 뒤" },
  { id: "M1", on: "floor", row: "M", side: -1, x: 0.8, z: 0.42, name: "왼쪽 가운데" },
  { id: "M2", on: "floor", row: "M", side: 1, x: 0.8, z: 0.42, name: "오른쪽 가운데" },
  { id: "F1", on: "floor", row: "F", side: -1, x: 0.6, z: 0.95, name: "왼쪽 앞" },
  { id: "F2", on: "floor", row: "F", side: 1, x: 0.6, z: 0.95, name: "오른쪽 앞" },
];
// 물건: fits = 들어갈 수 있는 자리 줄(C·Wb 큰 벽·Ws 작은 벽·B·M·F), h = 키(강아지 키 1 기준, 게임처럼 큰 가구는 줄이고 작은 건 키움), ar = 그림 세로/가로
// tall = 같은 쪽 큰 벽 자리를 가림(그 벽 물건은 숨김), hook = 못에 건 것
const D = (id, name, cat, fits, h, ar, more = {}) => ({ id, name, cat, fits, h, ar, img: `/room/x/${id}.webp`, ...more });
export const DECOR = [
  D("d-house", "강아지 집", "dog", ["B"], 1.25, 0.917),
  D("d-closet", "강아지 옷장", "dog", ["B"], 1.25, 1.03),
  D("d-stairs", "강아지 계단", "dog", ["M", "B"], 0.85, 0.916),
  D("d-potty", "화장실 코너", "dog", ["M"], 0.5, 0.502),
  D("d-cushion", "도넛 방석", "dog", ["M"], 0.45, 0.447),
  D("d-fence", "작은 울타리", "dog", ["M"], 0.5, 0.503),
  D("d-toys", "장난감 바구니", "dog", ["F", "M"], 0.48, 0.887),
  D("d-bowls", "밥그릇·물그릇", "dog", ["F"], 0.26, 0.367),
  D("d-water", "물 급수기", "dog", ["F"], 0.34, 0.781),
  D("d-tent", "강아지 텐트", "dog", ["B", "M"], 1.0, 1.15),
  D("d-leash", "산책줄 걸이", "dog", ["Ws", "Wb"], 0.3, 0.631),
  D("d-frame", "발도장 액자", "dog", ["Ws"], 0.36, 1.322, { hook: true }),
  D("f-sofa", "패브릭 소파", "furn", ["B"], 0.95, 0.512),
  D("f-bookshelf", "원목 책장", "furn", ["B"], 2.0, 1.625, { tall: true }),
  D("f-plant", "몬스테라 화분", "furn", ["B", "M"], 1.05, 1.171),
  D("f-lamp", "스탠드 조명", "furn", ["B", "M"], 1.7, 2.394, { tall: true }),
  D("f-shelf", "벽 선반", "wall", ["Wb"], 0.3, 0.522),
  D("f-clock", "벽시계", "wall", ["Ws"], 0.34, 0.997, { hook: true }),
  D("f-mirror", "둥근 거울", "wall", ["Ws"], 0.36, 1.139),
  D("f-arch", "아치 창문", "wall", ["Wb"], 0.55, 1.431),
  D("f-pendant", "펜던트 조명", "deco", ["C"], 0.6, 1.305),
  D("f-bunting", "깃발 가랜드", "deco", ["C"], 0.24, 0.263),
  // 크리스마스(이미 있는 그림)
  D("garland", "전구 줄", "xmas", ["C"], 0.36, 0.389, { img: "/room/garland.webp" }),
  D("window", "눈 오는 창문", "xmas", ["Wb"], 0.4, 0.942, { img: "/room/window.webp" }),
  D("wreath", "리스", "xmas", ["Ws", "Wb"], 0.34, 1.176, { img: "/room/wreath.webp", hook: true }),
  D("tree", "트리", "xmas", ["B"], 1.0, 1.683, { img: "/room/tree.webp" }),
  D("gifts", "선물 상자", "xmas", ["F", "M"], 0.45, 1.781, { img: "/room/gifts.webp" }),
  // 1월 겨울 소품 14(12/7, room-art.mjs set10·set12 → room-cutout.py 640) — WINTER_END까지 상자에서
  ...[
    ["j-window", "눈 오는 아치 창", ["Wb"], 0.55, 1.45],
    ["j-heater", "레트로 난로", ["B", "M"], 0.85, 1.781],
    ["j-tangerine", "귤 바구니", ["F", "M"], 0.36, 1.022],
    ["j-blanket", "담요 바구니", ["M", "F"], 0.5, 0.966],
    ["j-snowman", "눈사람 인형", ["F", "M"], 0.45, 1.174],
    ["j-hooks", "털모자 걸이", ["Ws", "Wb"], 0.3, 0.639],
    ["j-sunrise", "해돋이 액자", ["Ws", "Wb"], 0.36, 1.238, { hook: true }],
    ["j-mobile", "눈꽃 모빌", ["C"], 0.6, 1.893],
    ["j-yarn", "털실 바구니", ["F", "M"], 0.4, 1.089],
    ["j-cocoa", "핫초코 쟁반", ["F"], 0.34, 0.923],
    ["j-firewood", "장작 바구니", ["M", "F"], 0.45, 1.03],
    ["j-sled", "나무 썰매", ["B", "M"], 0.6, 0.628],
    ["j-calendar", "새해 달력", ["Ws", "Wb"], 0.36, 1.242, { hook: true }],
    ["j-boots", "털 부츠", ["F"], 0.3, 0.883],
  ].map(([id, name, fits, h, ar, more]) => D(id, name, "winter", fits, h, ar, { season: "winter", ...more })),
];
// 12/9 바닥 소품 다시 그리기(하나씩 시행착오, 점검/방꾸미기-시안/바닥소품/) — 운영자 폰에만 먼저: 같은 방 카메라로 다시 그린 그림(public/room/x2) + 바닥 그늘 3겹(Room.jsx)
// ar = 새 그림 세로/가로, legs = 다리 있는 소품(타원 대신 소품 모양 그림자)
export const FLOOR2 = { "j-sled": { ar: 0.598, legs: true }, "d-house": { ar: 0.919 }, "f-bookshelf": { ar: 1.634 }, "d-closet": { ar: 0.806, h: 1.5, legs: true, v: 2 }, "d-potty": { ar: 0.622 }, "j-heater": { ar: 1.764 }, "j-tangerine": { ar: 0.994 }, "d-cushion": { ar: 0.637, h: 0.4 },
  "f-sofa": { ar: 0.534, h: 0.95, legs: true }, "f-plant": { ar: 1.128, h: 1.01 }, "d-toys": { ar: 0.822, h: 0.44 }, "d-bowls": { ar: 0.37, h: 0.3, legs: true },
  // 12/11 겨울 소품 6개 정면으로 다시(같은 방법 + 흰·검정 매팅)
  "j-blanket": { ar: 0.906 }, "j-snowman": { ar: 1.216 }, "j-yarn": { ar: 1.025 }, "j-cocoa": { ar: 0.678 }, "j-firewood": { ar: 0.991 }, "j-boots": { ar: 0.866 },
  // 12/11 남은 바닥 소품 7개(계단은 옆모습이 계단으로 안 읽혀 비스듬한 그대로, 울타리는 네모 울타리로, 조명은 휘어진 기둥이 구석 자리에서 화면 밖으로 나가 곧은 기둥으로)
  "d-stairs": { ar: 0.917 }, "d-fence": { ar: 0.644 }, "d-water": { ar: 0.781 }, "d-tent": { ar: 1.155 }, "f-lamp": { ar: 4.145, h: 1.6, out: 0 }, "tree": { ar: 1.683 }, "gifts": { ar: 1.786 } };
// 12/11 사용자 "1.0.5에 같이": 새 꾸미기(물건 먼저 고르기·돌려 놓기)와 다시 그린 바닥 소품 — 스토어 앱은 1.0.5 빌드부터 늘 켜짐(1/1 출시, 날짜로 안 가림),
// 웹은 1/1부터 같이. 운영자 폰은 지금
export const ROOM2_START = "2027-01-01";
export const ground2 = () => operator() || native() || todayKey() >= ROOM2_START;
// 12/9 사용자 "뒤 자리에 계단·소파·썰매는 떠 있는 느낌(옷장·집은 괜찮음)": 위에서 본 그림은 윗면(깊이)이 보이는데 밑면을 벽선에 맞추면
// 그 깊이만큼 벽 속에 박힌 셈 → 뒤 줄(B)에선 그림 높이 × deep만큼 내려서 뒤쪽 밑면이 벽선에 닿게. 정면 그림(옷장·집·책장)은 0
// 12/14 점검: 뒤 줄 큰 물건이 벽에 붙어 보이던 것 → 더 내림(위에서 본 그림은 높이의 20~25%), 옷장은 Recraft로 살짝 위에서 본 그림으로 다시(v2)
const DEEP = { "f-sofa": 0.22, "j-sled": 0.25, "d-house": 0.15, "d-stairs": 0.2, "j-heater": 0.25, "f-plant": 0.15, "d-tent": 0.18, "f-lamp": 0.1, "d-closet": 0.2 };
export const decorOf = (id) => { const d = DECOR.find((x) => x.id === id); if (!d) return null; if (!ground2()) return d; const n = FLOOR2[id], deep = DEEP[id] || 0; return n ? { ...d, ...n, deep, img: `/room/x2/${id}.webp${n.v ? `?v=${n.v}` : ""}` } : deep ? { ...d, deep } : d; };
// 12/9 사용자 "사선·정면 둘 다 고를 수 있게, 섞이면 예쁨": 기본은 정면, [돌려 놓기]로 사선(안쪽 보기 · 바깥 보기).
// 사선 그림은 모두 왼쪽을 보게 그려져 있어 좌우로 뒤집어 씀 — 왼쪽 자리에서 '안쪽'(강아지 쪽) = 뒤집기. room.turn = { 자리: "물건:in|out" }(물건이 바뀌면 무시)
export const ANGLED = { "f-sofa": { ar: 0.706, deep: 0.22 }, "j-sled": { ar: 0.603, deep: 0.22 }, "d-bowls": { ar: 0.573 }, "d-house": { ar: 0.917, deep: 0 }, "f-bookshelf": { ar: 1.632 }, "d-closet": { ar: 1.03 }, "d-potty": { ar: 0.502 } };
export const canTurn = (id) => ground2() && Boolean(ANGLED[id]);
export const turnOf = (room, slotId) => { const [id, t] = (room?.turn?.[slotId] || "").split(":"); return id && id === room?.place?.[slotId] ? t : ""; };
export function decorAt(room, slot) {
  const id = room?.place?.[slot.id], d = decorOf(id), t = turnOf(room, slot.id), a = t && canTurn(id) && ANGLED[id];
  return d && a ? { ...d, ar: a.ar, deep: a.deep, img: `/room/x2a/${id}.webp`, flip: (t === "in") === (slot.side < 0) } : d;
}
// 정면 → 안쪽 보기 → 바깥 보기 → 정면
export function turnNext(dogId, slotId) {
  const r = getRoom(dogId), id = r.place?.[slotId];
  if (!canTurn(id)) return r;
  const next = { "": "in", in: "out", out: "" }[turnOf(r, slotId)];
  return save(dogId, { ...r, turn: { ...(r.turn || {}), [slotId]: next ? `${id}:${next}` : "" } });
}
// 상자·목록에 보일 이름·그림(소품·옷·벽·러그 어느 것이든). 벽은 작은 그림(thumb)
export const thingOf = (id) => { const x = itemOf(id) || decorOf(id) || SEASON_CLOTHES.find((c) => c.id === id) || WALLS.find((w) => w.id === id) || RUGS.find((w) => w.id === id); return x ? { ...x, img: x.thumb || x.img } : null; };
// 12/4 밤 사용자 "추천대로, 내 계정엔 적용": 운영자 폰 먼저 → 1월 1.0.4에 SLOTS_OPEN = true(모두)
export const SLOTS_OPEN = true; // 12/4 밤 사용자: 1.0.3에 같이(1월 1.0.4 계획을 당김)
export const slotsOn = () => SLOTS_OPEN || operator();
// 처음 받는 방(추천 확정): 창문·방석·밥그릇 세 개, 나머지는 상자로 모으기
export const FIRST_PLACE = { W1: "f-arch", M1: "d-cushion", F1: "d-bowls" };
// 크리스마스 소품은 예전 자리와 비슷한 칸으로
const XMAS_SPOT = { garland: "C1", window: "W4", wreath: "W3", tree: "B1", gifts: "F2" };
export function defaultPlace(room) {
  const place = { ...FIRST_PLACE };
  for (const [id, sid] of Object.entries(XMAS_SPOT)) if (room.own.includes(id) && !room.hide.includes(id)) place[sid] = id;
  return place;
}
// 받은 물건을 맞는 빈자리에(없으면 그대로 — 꾸미기에서 직접 놓기)
export function autoPlace(place, id) {
  const it = decorOf(id);
  const hides = (sl) => (it?.tall || it?.h >= 1) && Boolean(place[{ B1: "W1", B2: "W4" }[sl.id]]); // 키 큰 물건이 이미 건 벽 물건을 가리는 자리는 피함(12/5 몬스테라가 창문을 가렸음)
  const free = SLOTS.find((sl) => fitsSlot(it, sl) && !place[sl.id] && !blockedSlots(place)[sl.id] && !hides(sl));
  return free ? { ...place, [free.id]: id } : place;
}
// 12/5 저녁 사용자(시안 A): 꾸미기 맨 위 "꺼내 쓸 수 있는 물건" = 갖고 있는데 방에 안 놓은 것(크리스마스 소품 포함 전부)
export const storedOf = (room) => DECOR.filter((d) => room.own.includes(d.id) && !Object.values(room.place || {}).includes(d.id)).map((d) => d.id);
// 꾸미기 단추 주황 점: 꾸미기를 연 뒤 새로 받은 수(안 열고 다음 날 또 받으면 쌓임), 꾸미기를 열면 0
export const freshOf = (room) => room.own.filter((id) => !room.seen.includes(id));
export function markSeen(dogId) {
  const r = getRoom(dogId);
  if (freshOf(r).length) setRoom(dogId, { seen: [...r.own] });
}
// 꺼내기 = 맞는 빈자리에 놓기. 놓은 자리 id(빈자리가 없으면 "")
export function takeOut(dogId, id) {
  const r = getRoom(dogId);
  const next = autoPlace(r.place || {}, id);
  const sid = Object.keys(next).find((k) => next[k] === id && r.place?.[k] !== id) || "";
  if (sid) setPlace(dogId, sid, id);
  return sid;
}
// 자리에 놓기(id "" = 비우기). 같은 물건이 다른 자리에 있으면 옮김. 받은 것·맞는 자리만. 되돌리기용으로 전 자리를 돌려줌
export function setPlace(dogId, slotId, id) {
  const r = getRoom(dogId);
  const before = { ...(r.place || {}) };
  const slot = SLOTS.find((x) => x.id === slotId);
  if (!slot || (id && (!r.own.includes(id) || !fitsSlot(decorOf(id), slot)))) return before;
  const place = Object.fromEntries(Object.entries(before).filter(([k, v]) => v !== id && k !== slotId));
  if (id) place[slotId] = id;
  save(dogId, { ...r, place });
  return before;
}
export const slotRow = (s) => (s.on === "ceil" ? "C" : s.on === "wall" ? (s.size === "big" ? "Wb" : "Ws") : s.row);
export const fitsSlot = (item, slot) => Boolean(item && item.fits.includes(slotRow(slot)));
// 키 큰 물건이 뒤 자리에 있으면 같은 쪽 큰 벽 자리는 가려짐
export function blockedSlots(place) {
  const out = {};
  for (const [sid, side] of [["B1", "W1"], ["B2", "W4"]]) if (decorOf(place?.[sid])?.tall) out[side] = sid;
  return out;
}

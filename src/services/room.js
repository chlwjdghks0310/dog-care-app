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
export const SANTA = { id: "santa", name: "산타 옷", img: "/room/pom-santa.webp" };
export const itemOf = (id) => ITEMS.find((i) => i.id === id) || CLOTHES.find((c) => c.id === id) || (id === "santa" ? SANTA : null);
export const isClothes = (id) => CLOTHES.some((c) => c.id === id);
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
  { id: "sage", name: "세이지", img: "/room/wall-sage.webp?v=2", rail: 0.25, tone: "#5c7a52", top: "#e6dbc6" },
  { id: "forest", name: "포레스트", img: "/room/wall-forest.webp?v=2", rail: 0.272, tone: "#3c6a48", top: "#decfb7" },
  { id: "navy", name: "네이비", img: "/room/wall-navy.webp?v=2", rail: 0.291, tone: "#34507a", top: "#dad1c1" },
  { id: "oak", name: "오크 판넬", img: "/room/wall-oak.webp?v=2", rail: 0.328, tone: "#94643a", top: "#a3ad96" },
  { id: "rose", name: "로즈", img: "/room/wall-rose.webp?v=2", rail: 0.314, tone: "#b05a63", top: "#b89d8a" },
  { id: "frost", name: "서리 블루", img: "/room/wall-frost.webp?v=2", rail: 0.318, tone: "#4a72a3", top: "#cfcdcc" },
  { id: "tartan", name: "겨울 타탄", img: "/room/wall-tartan.webp?v=2", rail: 0, tone: "#9a2e2e", top: "#b8a794" },
  { id: "gingham", name: "톤다운 체크", img: "/room/wall-gingham.webp?v=2", rail: 0, tone: "#a0505a", top: "#afa997" },
  { id: "nordic", name: "눈꽃 북유럽", img: "/room/wall-nordic.webp?v=2", rail: 0, tone: "#4a72a3", top: "#bdcbd0" },
];
export const FLOORS = [
  { id: "floor", name: "꿀색 마루", img: "/room/floor-honey.webp", xmas: true },
  { id: "light", name: "밝은 오크", img: "/room/floor-light.webp" },
  { id: "herringbone", name: "헤링본", img: "/room/floor-herringbone.webp" },
];
export const RUGS = [
  { id: "rug", name: "크리스마스 러그", img: "/room/rug.webp", xmas: true },
  { id: "check", name: "빅체크 러그", img: "/room/rug-check.webp" },
  { id: "none", name: "없음", img: "" },
];

const all = () => readJSON(KEY, {});
const blank = () => ({ own: [...START], wall: "wall", floor: "floor", rug: "rug", hide: [], outfit: "", box: null, doneAt: "", doneSeen: false, hidden: false });
export function getRoom(dogId) {
  const r = all()[dogId];
  const room = r ? { ...blank(), ...r } : blank();
  // 12/4 사용자: 운영자 폰(운영자 계정 로그인 또는 "통계에서 빼기"를 켠 기기)은 소품·옷을 전부 연 채로
  if (insider()) room.own = [...new Set([...room.own, ...ITEMS.map((i) => i.id), ...CLOTHES.map((c) => c.id)])];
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

// 방 화면(12/4 말풍선 1안): 운영자 폰에 먼저, 사용자 확인 뒤 true로 바꿔 모두에게
export const SCENE_OPEN = false;
export const sceneOn = () => SCENE_OPEN || operator();
const operator = () => { try { return localStorage.getItem("dogcare-operator-v1") === "1"; } catch { return false; } };
// 스토어 앱은 날짜로 가리지 않는다(꺼 둔 채 심사받고 나중에 켜는 건 애플 규칙 위반) — 1.0.2를 12/5에 [출시]해서 맞춘다. 웹만 날짜로 연다
const native = () => Boolean(globalThis.Capacitor?.isNativePlatform?.());
export const eventOn = (today = todayKey()) => today <= EVENT_END && (operator() || native() || Boolean(EVENT_START && today >= EVENT_START));
export const isDone = (room) => ITEMS.every((i) => room.own.includes(i.id));
const checkedOn = (dogId, d) => { const v = getDay(dogId, d); return Boolean(v && v.status !== "unknown"); };
// 방을 보여 줄지: 이벤트 기간이거나, 이미 받은 게 있으면(끝나도 내 방은 남는다). 보호자가 숨기면 안 보임
export const roomVisible = (dogId, today = todayKey()) => { const r = getRoom(dogId); return !r.hidden && (eventOn(today) || r.own.length > START.length); };

// 날짜+강아지로 정해지는 섞기(같은 날 다시 열어도 같은 셋)
function seeded(str) {
  let h = 2166136261;
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}
// 오늘의 상자: 이벤트 중 + 오늘 하루 체크를 함 + 오늘 아직 안 열었음 + 남은 것이 있음(방 8칸 먼저, 다 채우면 옷)
export function boxToday(dogId, today = todayKey()) {
  const r = getRoom(dogId);
  if (!eventOn(today) || !checkedOn(dogId, today)) return null;
  if (r.box?.day === today) return r.box.got ? null : r.box;
  const left = (isDone(r) ? CLOTHES : ITEMS).map((i) => i.id).filter((id) => !r.own.includes(id));
  if (!left.length) return null;
  const rnd = seeded(`${dogId}|${today}`);
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  return { day: today, cands: left.slice(0, 3), got: "" };
}
// 상자 하나 열기 → 셋 중 하나(각각 같은 확률). 같은 날 두 번 열 수 없다
export function openBox(dogId, today = todayKey(), rnd = Math.random) {
  const b = boxToday(dogId, today);
  if (!b) return null;
  const got = b.cands[Math.floor(rnd() * b.cands.length)];
  const r = getRoom(dogId);
  const own = [...new Set([...r.own, got])];
  const done = ITEMS.every((i) => own.includes(i.id));
  save(dogId, { ...r, own, box: { ...b, got }, hide: r.hide.filter((x) => x !== got), ...(got === "rug" ? { rug: "rug" } : {}), ...(isClothes(got) ? { outfit: got } : {}), ...(done && !r.doneAt ? { doneAt: today } : {}) });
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
  const pick = (list, id, fallback) => { const x = list.find((w) => w.id === id) || list[0]; return x.xmas && !room.own.includes(x.id) ? fallback : x; };
  const wall = pick(WALLS, room.wall, WALLS[1]), floor = pick(FLOORS, room.floor, FLOORS[1]);
  const rug = room.rug === "none" ? null : pick(RUGS, room.rug, null);
  const show = (id) => room.own.includes(id) && !room.hide.includes(id);
  return { wall: wall.img, rail: wall.rail ?? 0.28, tone: wall.tone || "#b8323a", top: wall.top || "#ded1bc", floor: floor.img, rug: rug?.img || "", props: ITEMS.filter((i) => i.at && i.at.on !== "rug").map((i) => i.id).filter(show) };
}

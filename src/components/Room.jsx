import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SLOTS, DECOR, decorOf, blockedSlots, fitsSlot, setPlace, eventOn, ITEMS, WALLS, FLOORS, RUGS, CLOTHES, SANTA, EVENT_END, getRoom, setRoom, boxToday, chooseBox, openBox, toggleItem, sceneOf, isDone, itemOf, isClothes, outfitVideo, wearing, closetOf, storedOf, freshOf, markSeen, takeOut, thingOf, SEASON_CLOTHES, seasonOk, winterOn, WINTER_END, WINTER_SET, markWinterAsked, GIFT, markGiftAsked, ground2, decorAt, canTurn, turnOf, turnNext } from "../services/room";
import { haptic, hapticSuccess } from "../services/native";
import { toast } from "../services/toast";
import { josa } from "../utils/text";
import { trackAct } from "../services/analytics";
import { readJSON, writeJSON } from "../services/storage";
import { canDress, requestOutfit, getCharacter, isExtraWorking } from "../services/character";

// 방 꾸미기(12/3) — 비서 탭 강아지 뒤에 깔리는 방 + 오늘의 상자 + 꾸미기 + 완성 선물.
// 자연스러움(사용자 12/3): 바닥 물건은 바닥에 닿은 그림자, 벽 물건은 벽 그림자·못, 벽·바닥 사이 걸레받이, 바닥 원근. iOS는 drop-shadow를 잘라서 그림자는 따로 그린다.
const nameOf = (id) => thingOf(id)?.name || "";
const imgOf = (id) => thingOf(id)?.img || "";
const md = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;

// 옷을 입었으면 그 영상으로. 산타 = 우리 아이 캐릭터는 산타 옷 영상이 있을 때만(없으면 평소 모습), 크리스마스 옷 9벌 = 기본 캐릭터가 입음
export function dressed(dogId, custom) {
  const id = wearing(getRoom(dogId));
  if (!id) return custom;
  if (id === "santa" && custom) {
    const s = custom.outfits?.santa;
    return s?.idle ? { ...custom, idle: s.idle, thinking: s.thinking || custom.thinking, poster: s.poster || custom.poster, extras: {} } : custom;
  }
  return outfitVideo(id);
}
export const santaPoster = (custom) => (custom ? custom.outfits?.santa?.poster || "" : SANTA.img);

export function useRoom(dogId) {
  const [room, set] = useState(() => getRoom(dogId));
  useEffect(() => {
    const on = () => set(getRoom(dogId));
    on();
    window.addEventListener("dogcare-room-changed", on);
    window.addEventListener("dogcare-daily-check-changed", on);
    return () => { window.removeEventListener("dogcare-room-changed", on); window.removeEventListener("dogcare-daily-check-changed", on); };
  }, [dogId]);
  return room;
}

// 방 그림(강아지는 children). fresh = 방금 받은 소품(톡 떨어지는 움직임)
// 12/4 말풍선 1안(사용자: "바닥·벽지가 잘린 느낌 없이, 소품은 자연스럽게 이어지게, 러그가 있으면 강아지가 러그 위에"):
//   모든 자리는 강아지 키(dogH)와 발 위치(feet)에서 계산한다 → 화면이 크든 작든, 카드든 화면 전체든 같은 장면.
//   stage = { feet, dogH, ceil } 화면 전체일 때 Main이 잰 값(없으면 카드 크기에서 정함)
//   바닥선(벽과 바닥이 만나는 줄)은 강아지 발보다 DOG_Z만큼 뒤, 소품은 room.js ITEMS의 at 규칙대로(placeOf)
const DOG_Z = 0.5;
const depthScale = (z) => (0.82 + 0.36 * z) / (0.82 + 0.36 * DOG_Z); // 뒤일수록 조금 작게
const clampX = (left, w, W) => (w >= W * 0.98 ? (W - w) / 2 : Math.min(Math.max(left, W * 0.01), W * 0.99 - w));
export function sceneGeo({ W, H }, stage, rail, slot) {
  // 카드(방 화면이 아닐 때·꾸미기 미리보기): 러그 앞쪽까지 보이게. 자리 방식이면 강아지를 작게, 바닥을 깊게(방 화면과 같은 비율)
  const dogH = stage?.dogH || H * (slot ? 0.4 : 0.6);
  const feet = stage?.feet || H * (slot ? 0.8 : 0.84);
  const F = dogH * (stage?.depth || (slot ? 0.85 : 0.44)); // 바닥 깊이 한 칸(벽 앞 0 ~ 맨 앞 1)
  const fl = feet - DOG_Z * F;
  const railY = fl - (rail || 0.27) * W; // 무늬 벽이면 몰딩 높이쯤을 기준으로
  return { W, H, dogH, feet, F, fl, railY, ceil: stage?.ceil ?? H * 0.03, avoid: stage?.avoid || null };
}
export function placeOf(at, g) {
  if (at.on === "rug") { const w = at.w * g.dogH; return { left: g.W / 2 - w / 2, width: w, top: g.feet + g.dogH * 0.03, translate: "0 -50%", zIndex: 2 }; }
  if (at.on === "floor") {
    const s = depthScale(at.z), w = at.w * g.dogH * s, y = g.fl + at.z * g.F;
    return { left: clampX(g.W / 2 + at.x * g.dogH * s - w / 2, w, g.W), width: w, bottom: g.H - y, zIndex: at.z < DOG_Z ? 3 : 6 + Math.round(at.z * 10) };
  }
  const w = at.w * g.dogH, left = clampX(g.W / 2 + (at.x || 0) * g.dogH - w / 2, w, g.W);
  if (at.on === "ceil") return { left, width: w, top: g.ceil, zIndex: 2 };
  return { left, width: w, bottom: g.H - (g.railY - (at.up || 0) * g.dogH), zIndex: 2 }; // wall
}
// 자리(슬롯) 방식(12/4 밤 시안): 자리 + 물건 → 화면 위치. 크기는 강아지 키 단위·깊이별, 강아지 기둥을 침범하지 않게 바깥으로 밀고, 벽 높이를 넘지 않게 줄임
const INNER = { B: 0.12, M: 0.2, F: 0.3 };
const F_Z = 0.85; // 12/9 앞 줄 깊이 .95·.85·.78 중 .85 — 가운데 줄과 틈 7.7%→붙고 단추 줄에서 떨어짐(shots/fz-cmp.jpg)
const OUT = { B: 0.2, F: 0.1 }; // 12/9 시험 0·.12/.05·.2/.1·.28/.15 중 .2/.1 (점검/방꾸미기-시안/바닥소품/shots/out-cmp.jpg)
const MAXW = { B: 0.4, M: 0.32, F: 0.22 }; // 자리 줄마다 최대 폭(화면 폭 비율, 자료 4-2의 B30·M24·F16%보다 조금 크게 — 우리 방은 강아지가 커서) // 가운데에서 이만큼(화면 폭 비율)은 비움 — 뒤일수록 강아지 뒤에 살짝 숨어도 됨
export function placeSlot(slot, item, g) {
  const half = g.W / 2;
  if (slot.on === "ceil") { const w = Math.min(item.h / item.ar * g.dogH, g.W * 0.94); return { left: half - w / 2, width: w, top: g.ceil, zIndex: 2 }; }
  if (slot.on === "wall") {
    let h = item.h * g.dogH, w = h / item.ar;
    const maxW = g.W * (slot.size === "big" ? 0.3 : 0.17); if (w > maxW) { w = maxW; h = w * item.ar; }
    let bottomY = g.railY - slot.up * g.dogH;
    const maxH = bottomY - g.ceil - g.dogH * 0.12; if (h > maxH) { if (maxH < h * (slot.size === "big" ? 0.35 : 0.6)) return null; h = maxH; w = h / item.ar; } // 너무 작아지면 숨김(12/9: 10px짜리 그림 + 못만 벽에 떠 있었음)
    const cx = half + slot.side * slot.x * half;
    let left = clampX(cx - w / 2, w, g.W);
    // 말풍선이 벽 위를 덮으면: 먼저 바깥쪽으로 비키고 → 안 되면 말풍선 아래로 → 그래도 안 되면 숨김(SE)
    const a = g.avoid;
    if (a && left < a.right && left + w > a.left && bottomY - h < a.bottom + 4) {
      const out = slot.side > 0 ? a.right + 4 : a.left - 4 - w;
      if (out >= 0 && out + w <= g.W) left = out;
      else {
        bottomY = a.bottom + 4 + h;
        if (bottomY > g.fl - g.dogH * 0.1) return null;
      }
    }
    return { left, width: w, bottom: g.H - bottomY, zIndex: 2 };
  }
  const z = ground2() && slot.row === "F" ? F_Z : slot.z, s = depthScale(z), y = g.fl + z * g.F;
  let h = item.h * g.dogH * s, w = h / item.ar;
  const maxW = MAXW[slot.row] * g.W; if (w > maxW) { w = maxW; h = w * item.ar; } // 넓적한 물건(밥그릇·방석·소파)은 폭으로 막음 — 옆 자리·강아지와 안 겹치게
  const maxH = y - g.ceil - g.dogH * 0.05; if (h > maxH) { h = maxH; w = h / item.ar; }
  // 12/9 자료용 배치 구도 규칙 2(운영자 먼저): 뒤·앞 줄은 화면 끝에 붙여 그림 폭의 OUT만큼 밖으로 — 가장자리에 띠처럼 남던 틈 없앰(화면 = 방을 들여다보는 창)
  const out = ground2() ? (item.out ?? OUT[slot.row]) : undefined; // 가는 물건(조명)은 out 0 — 갓이 반쯤 잘려 보였음(12/11)
  let left = out !== undefined ? (slot.side < 0 ? -out * w : g.W - (1 - out) * w) : half + slot.side * slot.x * half - w / 2;
  const inner = INNER[slot.row] * g.W;
  if (slot.side < 0) left = Math.max(Math.min(left, half - inner - w), -0.3 * w); // 바깥은 30%까지 화면 밖으로(방이 이어지는 느낌)
  else left = Math.min(Math.max(left, half + inner), g.W - 0.7 * w);
  return { left, width: w, bottom: g.H - y - (slot.row === "B" ? (item.deep || 0) * h : 0), zIndex: slot.row === "F" ? 7 : slot.row === "M" ? 4 : 3 };
}

// 바닥에 닿은 그림자(소품 밑면 가운데에 납작한 타원)
const floorShadow = (pl) => ({ left: pl.left + pl.width * 0.08, width: pl.width * 0.84, height: Math.max(6, pl.width * 0.13), bottom: pl.bottom - pl.width * 0.05, zIndex: pl.zIndex - 1 });
const HOOKS = { wreath: [[0.5, 0.02]], garland: [[0.02, 0.1], [0.98, 0.1]] }; // 못·고리(소품 상자 안 비율)

function useBox() {
  const [box, setBox] = useState(null);
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => { const r = el.getBoundingClientRect(); setBox((b) => (b && b.W === r.width && b.H === r.height ? b : { W: r.width, H: r.height })); };
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

export function RoomScene({ room, fresh, children, small, full, stage, hop, edit, pick, onPick, tools, hold }) {
  const s = sceneOf(room);
  const [ref, box] = useBox();
  const g = box && box.W ? sceneGeo(box, stage, s.rail, Boolean(room.place)) : null;
  const px = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" && k !== "zIndex" ? `${v}px` : v]));
  const item = (id) => {
    const at = itemOf(id)?.at;
    if (!g || !at) return null;
    const pl = placeOf(at, g);
    const isWall = at.on === "wall" || at.on === "ceil";
    return (
      <div key={id} className={`rm-at rm-${id}${fresh === id ? " rm-new" : ""}`} style={px(pl)}>
        {isWall && <img className="rm-sh" src={imgOf(id)} alt="" aria-hidden="true" />}
        <img className="rm-img" src={imgOf(id)} alt="" />
        {(HOOKS[id] || []).map(([x, y], i) => <i key={i} className="rm-hook" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />)}
      </div>
    );
  };
  // 자리 방식: room.place = { 자리: 물건 } (있을 때만, 시안)
  const place = room.place;
  const blocked = place ? blockedSlots(place) : {};
  const slotEl = (slot) => {
    const item = decorAt(room, slot);
    if (!g || !item || blocked[slot.id]) return null;
    const pl = placeSlot(slot, item, g);
    if (!pl) return null;
    const onWall = slot.on !== "floor", ground = !onWall && ground2();
    return (
      <div key={slot.id} className={`rm-at rm-slot-${slot.id}${fresh === item.id ? " rm-new" : ""}${item.flip ? " rm-flip" : ""}`} style={px(pl)}>
        {onWall && <img className="rm-sh" src={item.img} alt="" aria-hidden="true" />}
        {ground && <><i className="rm-ao" />{item.legs ? <img className="rm-silsh" src={item.img} alt="" aria-hidden="true" /> : <i className="rm-touch" />}</>}
        <img className="rm-img" src={item.img} alt="" />
        {ground && <i className="rm-tint" style={{ WebkitMaskImage: `url("${item.img}")`, maskImage: `url("${item.img}")` }} />}
        {item.hook && <i className="rm-hook" style={{ left: "50%", top: "2%" }} />}
      </div>
    );
  };
  const slotShadow = (slot) => { const item = decorAt(room, slot); return g && item && slot.on === "floor" && !ground2() && !blocked[slot.id] ? <div key={`${slot.id}-cs`} className="rm-cs" style={px(floorShadow(placeSlot(slot, item, g)))} /> : null; };
  // 꾸미기: 자리마다 점선 상자(빈 자리 +, 찬 자리 얇은 테두리, 가려진 자리는 자물쇠 글)
  const ghost = { B: { h: 1.0, ar: 1 }, M: { h: 0.55, ar: 0.7 }, F: { h: 0.4, ar: 0.8 }, Wb: { h: 0.38, ar: 0.9 }, Ws: { h: 0.3, ar: 1 }, C: { h: 0.16, ar: 0.12 } };
  const editEl = (slot) => {
    if (!g) return null;
    const row = slot.on === "ceil" ? "C" : slot.on === "wall" ? (slot.size === "big" ? "Wb" : "Ws") : slot.row;
    const item = place?.[slot.id] ? decorAt(room, slot) : null;
    const pl = placeSlot(slot, item || ghost[row], g);
    if (!pl) return null;
    const top = pl.top ?? g.H - pl.bottom - pl.width * (item || ghost[row]).ar;
    const st = { left: pl.left, width: pl.width, top, height: pl.width * (item || ghost[row]).ar, zIndex: 20 };
    // 12/10 물건 먼저 고르기: 들어갈 수 있는 자리만 빛나고(손가락 44px 이상), 나머지는 흐리게
    const can = hold && !blocked[slot.id] && fitsSlot(decorOf(hold), slot);
    if (can) for (const [a, b] of [["left", "width"], ["top", "height"]]) if (st[b] < 44) { st[a] -= (44 - st[b]) / 2; st[b] = 44; }
    return (
      <Fragment key={`e-${slot.id}`}>
      <button type="button" onClick={() => onPick?.(slot.id)} aria-pressed={pick === slot.id} aria-disabled={hold && !can ? true : undefined} className={`rm-ed${item ? " on" : ""}${pick === slot.id ? " pick" : ""}${blocked[slot.id] ? " lock" : ""}${hold ? (can ? " can" : " dim") : ""}`} style={px(st)} aria-label={can ? `${slot.name}에 놓기` : slot.name}>
        {blocked[slot.id] ? <small>가려짐</small> : (!item || can) && <b>{can && item ? "⇄" : "+"}</b>}
      </button>
      {tools && !hold && pick === slot.id && item && !blocked[slot.id] && <div className="rm-tools" style={px({ left: Math.min(Math.max(st.left + st.width / 2, 74), g.W - 74), top: Math.max(4, top - 44), zIndex: 30 })}>{tools(slot)}</div>}
      </Fragment>
    );
  };
  const shadow = (id) => { const at = itemOf(id)?.at; return g && at?.on === "floor" ? <div key={`${id}-cs`} className="rm-cs" style={px(floorShadow(placeOf(at, g)))} /> : null; };
  return (
    <div ref={ref} className={`rm${small ? " rm-small" : ""}${full ? " rm-full" : ""}${hop ? " hop" : ""}`} style={{ "--scene-tone": s.tone }}>
      {g && (
        <>
          <div className="rm-wall" style={{ backgroundImage: `url(${s.wall})`, height: `${g.fl}px` }} />
          <div className="rm-floor" style={{ backgroundImage: `url(${s.floor})`, top: `${g.fl}px`, "--persp": `${Math.round(g.F * 5)}px` }} />
          <div className="rm-base" style={{ top: `${g.fl - Math.max(5, g.W * 0.018)}px`, height: `${Math.max(5, g.W * 0.018)}px` }} />
          {place ? SLOTS.map(slotEl) : s.props.map(item)}
          {s.rug && <img className={`rm-at rm-rug${fresh === "rug" ? " rm-new" : ""}`} src={s.rug} alt="" style={px(placeOf(itemOf("rug").at, g))} />}
          {place ? SLOTS.map(slotShadow) : s.props.map(shadow)}
          {edit && SLOTS.map(editEl)}
          <div className="rm-cs" style={px({ left: g.W / 2 - g.dogH * 0.27, width: g.dogH * 0.54, height: g.dogH * 0.09, top: g.feet - g.dogH * 0.075, zIndex: 4 })} />
          <div className="rm-dog" style={px({ top: g.feet - g.dogH, height: g.dogH, width: g.dogH * 1.25, zIndex: 5 })}>{children}</div>
        </>
      )}
    </div>
  );
}

// 방 위 작은 띠: 크리스마스 방 n/8(다 채우면 크리스마스 옷장 k/10) · [오늘의 상자] · [꾸미기]
export function RoomBar({ dogId, room, onBox, onEdit }) {
  const done = isDone(room);
  const mine = room.place && !eventOn(); // 크리스마스 뒤 자리 방식: 모은 방 물건 수
  const decor = DECOR.filter((d) => room.own.includes(d.id) || (seasonOk(d, room) && (d.cat !== "xmas" || eventOn()))); // 12/16 꾸미기 화면 "모은 물건 n / 전체"와 같은 셈(받은 크리스마스 소품도 내 것)
  const { n, total } = mine ? { n: decor.filter((d) => room.own.includes(d.id)).length, total: decor.length } : done ? closetOf(room) : { n: ITEMS.filter((i) => room.own.includes(i.id)).length, total: 8 };
  const label = mine ? "우리 아이 방" : done ? "크리스마스 옷장" : "크리스마스 방";
  const box = boxToday(dogId);
  const fresh = freshOf(room).length;
  return (
    <div className="rm-bar">
      <button type="button" className="rm-badge" onClick={onEdit} aria-label={`${label} ${n}/${total}, 꾸미기`}>
        <span>{label} {n}/{total}</span><span className="rm-prog"><i style={{ width: `${(n / total) * 100}%` }} /></span>
      </button>
      {box ? <button type="button" className="rm-gift" onClick={onBox}>🎁 오늘의 상자</button> : <button type="button" className="rm-edit" onClick={onEdit} aria-label={fresh ? `꾸미기, 새로 받은 것 ${fresh}개` : undefined}>꾸미기{fresh > 0 && <span className="rm-dot" aria-hidden="true">{fresh}</span>}</button>}
    </div>
  );
}

// 오늘의 상자: 앞면 셋 → 섞기 → 하나 열기 → 방에 놓기
const roomThing = (id) => decorOf(id)?.cat !== undefined && decorOf(id).cat !== "xmas" && !decorOf(id).season;
const winterThing = (id) => thingOf(id)?.season === "winter";
// 오늘의 상자(12/4 밤 사용자: "원하는 거 세 개 골라서 세 개 랜덤 뽑기"): 고르기 → 섞기 → 하나 열기. 고른 셋은 그날 고정
export function BoxSheet({ dog, onClose, onPlaced }) {
  const [box, setBox] = useState(() => boxToday(dog.id));
  const [sel, setSel] = useState([]);
  const [phase, setPhase] = useState(() => (box?.cands.length ? "ready" : "choose"));
  const [got, setGot] = useState("");
  if (!box) return null;
  const need = Math.min(3, box.pool?.length || 3);
  const toggle = (id) => { haptic(); setSel((v) => (v.includes(id) ? v.filter((x) => x !== id) : v.length < need ? [...v, id] : v)); };
  const lock = () => { const b = chooseBox(dog.id, sel); if (!b) return; setBox(b); setPhase("shuffled"); haptic(); };
  const open = () => { const g = openBox(dog.id); if (!g) return onClose(); setGot(g); setPhase("got"); hapticSuccess(); trackAct("room"); };
  const groups = phase === "choose" ? [["겨울", box.pool.filter(winterThing)], ["크리스마스", box.pool.filter((id) => !roomThing(id) && !winterThing(id))], ["방 물건", box.pool.filter(roomThing)]].filter(([, l]) => l.length) : [];
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && phase !== "got" && onClose()}>
      <div className="es-sheet rm-sheet" role="dialog" aria-label="오늘의 상자">
        <div className="es-top"><button type="button" className="es-x" aria-label="닫기" onClick={() => (phase === "got" ? onPlaced(got) : onClose())}>✕</button><div className="es-title">🎁 오늘의 상자</div><span style={{ width: 36 }} /></div>
        <div className="es-scroll" style={{ paddingBottom: "calc(18px + env(safe-area-inset-bottom, 0px))" }}>
          {phase === "choose" && <>
            <p className="subtle rm-p">갖고 싶은 것 {need}개를 골라요. 그중 하나가 상자에서 나와요.</p>
            {groups.map(([title, list]) => <div key={title} className="rm-group">
              <div className="rm-gt">{title}</div>
              <div className="rm-grid">{list.map((id) => { const on = sel.includes(id); return <button key={id} type="button" className={`rm-tile${on ? " on" : ""}`} aria-pressed={on} disabled={!on && sel.length >= need} onClick={() => toggle(id)}>{on && <span className="rm-lk rm-num">{sel.indexOf(id) + 1}</span>}<img src={imgOf(id)} alt="" />{nameOf(id)}</button>; })}</div>
            </div>)}
            <div className="rm-pickbar"><button type="button" className="btn-primary" disabled={sel.length < need} onClick={lock}>{sel.length < need ? `${sel.length} / ${need} 골랐어요` : "이 셋으로 섞기"}</button></div>
          </>}
          {phase === "ready" && <>
            <p className="subtle rm-p">{box.cands.length < 3 ? "남은 건 이것뿐이에요. 섞어서 하나를 열어요." : "오늘 고른 셋이에요. 섞어서 하나를 열어요."}</p>
            <div className="rm-grid">{box.cands.map((id) => <div key={id} className="rm-tile"><img src={imgOf(id)} alt="" />{nameOf(id)}</div>)}</div>
            <button type="button" className="btn-primary" onClick={() => (haptic(), setPhase("shuffled"))}>섞기</button>
          </>}
          {phase === "shuffled" && <>
            <p className="subtle rm-p">섞었어요! 하나를 눌러 열어요.</p>
            <div className="rm-grid">{box.cands.map((_, i) => <button key={i} type="button" className="rm-tile rm-closed" onClick={open} aria-label={`상자 ${i + 1} 열기`}><span className="rm-giftbox" aria-hidden="true">🎁</span>상자 {i + 1}</button>)}</div>
          </>}
          {phase === "got" && <>
            <div className="rm-got"><img src={imgOf(got)} alt="" /><b>{josa(nameOf(got), "을", "를")} 받았어요</b><span className="subtle">오늘의 상자에서 나왔어요</span></div>
            <button type="button" className="btn-primary" onClick={() => onPlaced(got)}>{isClothes(got) ? "입혀 보기" : "방에 놓기"}</button>
          </>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const TIP_KEY = "dogcare-room-tip-v1";
const TABS = [["wall", "벽"], ["floor", "바닥"], ["deco", "벽 장식"], ["prop", "바닥 소품"], ["outfit", "옷"]];
// 꾸미기: 위 미리보기 + 칸 탭 + 고르기. 바로 저장(따로 [저장] 없음)
// 자리 방식(12/4 밤): 자리 탭 = 미리보기에서 자리를 누르면 그 자리에 들어가는 것만, 누르면 바로 놓이고 [되돌리기]
const SLOT_TABS = [["slot", "자리"], ["wall", "벽"], ["floor", "바닥"], ["rug", "러그"], ["outfit", "옷"]];
export function DecorateSheet({ dog, custom, onClose, onDone }) {
  const room = useRoom(dog.id);
  const slotMode = Boolean(room.place);
  const [tab, setTab] = useState(slotMode ? "slot" : "wall");
  const [pick, setPick] = useState("");
  const a = slotMode && ground2(); // 12/10 꾸미기 A안(자료용 2026-12-09-꾸미기-화면-조작구성.md): 운영자 먼저
  const [undo, setUndo] = useState(null); // 되돌리기 한 단계 { place, turn }
  const [hold, setHold] = useState(""); // 12/10 물건 먼저: 고른 물건 → 위 방에서 빛나는 자리를 누름
  // 12/11 처음 한 번 안내(예전엔 자리를 먼저 눌렀음) — [알겠어요]나 물건을 처음 누르면 다시 안 나옴
  const [tip, setTip] = useState(() => !readJSON(TIP_KEY, false));
  const tipDone = () => { if (tip) { setTip(false); writeJSON(TIP_KEY, true); } };
  const drop = (sid) => {
    const slot = SLOTS.find((x) => x.id === sid);
    if (!fitsSlot(decorOf(hold), slot) || blockedSlots(room.place)[sid]) { toast(`${josa(decorOf(hold).name, "은", "는")} 빛나는 자리에만 들어가요`, { ico: "house" }); return; }
    const prev = room.place[sid];
    setUndo({ place: setPlace(dog.id, sid, hold), turn: room.turn });
    toast(prev && prev !== hold ? `${josa(decorOf(prev).name, "은", "는")} 보관함으로 갔어요` : `${josa(decorOf(hold).name, "을", "를")} ${slot.name}에 놓았어요`, { ico: "house" });
    setHold(""); setPick(sid); haptic();
  };
  const back = () => { if (!undo) return; setRoom(dog.id, undo); setUndo(null); haptic(); };
  const tools = (slot) => {
    const id = room.place[slot.id], t = turnOf(room, slot.id);
    const keep = { place: room.place, turn: room.turn };
    return <>
      {canTurn(id) && <button type="button" onClick={() => { turnNext(dog.id, slot.id); setUndo(keep); haptic(); }} aria-label={`돌려 놓기, 지금 ${{ "": "정면", in: "안쪽 보기", out: "바깥 보기" }[t]}`}>↻ {{ "": "정면", in: "안쪽", out: "바깥" }[t]}</button>}
      <button type="button" onClick={() => { setUndo(keep); setPlace(dog.id, slot.id, ""); haptic(); }} aria-label="보관함으로">↩ 빼기</button>
    </>;
  };
  useEffect(() => trackAct("room_edit"), []);
  const [fresh] = useState(() => freshOf(getRoom(dog.id))); // 연 순간 새로 받은 것(그 칸에 "새로") → 열었으니 점은 지움
  useEffect(() => markSeen(dog.id), [dog.id]);
  const done = isDone(room);
  const lockTile = (id, key) => <div key={key || id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={imgOf(id)} alt="" />하루 체크로 받기</div>;
  const choose = (list, field, lockXmas) => list.filter((w) => seasonOk(w, room) && (!w.xmas || eventOn() || room.own.includes(w.id))).map((w) => (lockXmas && (w.xmas || w.season) && !room.own.includes(w.id) ? lockTile(w.id, w.id)
    : <button key={w.id} type="button" className={`rm-tile${room[field] === w.id ? " on" : ""}`} aria-pressed={room[field] === w.id} onClick={() => setRoom(dog.id, { [field]: w.id })}>
        {w.img ? (field === "rug" ? <img src={w.img} alt="" /> : <span className="rm-sw" style={{ backgroundImage: `url(${w.img})` }} />) : <span className="rm-sw rm-none" />}{w.name}
      </button>));
  const props = (slot) => ITEMS.filter((i) => i.slot === slot && i.id !== "rug").map((i) => (room.own.includes(i.id)
    ? <button key={i.id} type="button" className={`rm-tile${room.hide.includes(i.id) ? "" : " on"}`} aria-pressed={!room.hide.includes(i.id)} onClick={() => toggleItem(dog.id, i.id)}><img src={i.img} alt="" />{i.name}</button>
    : lockTile(i.id)));
  const poster = santaPoster(custom);
  const now = wearing(room);
  const wear = (id) => setRoom(dog.id, { outfit: id });
  const clothesLeft = CLOTHES.filter((c) => !room.own.includes(c.id)).length;
  // 12/10 사용자: 꾸미기 A안은 방·탭·설명 줄을 고정하고 아래 칸만 스크롤(sticky가 튀어 보였음)
  const top = <>
    <div className={`rm-preview${slotMode ? " big" : ""}`}><RoomScene room={room} small edit={slotMode && tab === "slot"} pick={pick} hold={a && tab === "slot" ? hold : ""} onPick={(id) => { if (a && hold) return drop(id); setPick(id === pick && a ? "" : id); haptic(); }} tools={a ? tools : undefined}><img className="rm-preview-dog" src={dressedPoster(room, custom)} alt="" /></RoomScene></div>
    <div className="rm-tabs" role="tablist">{(slotMode ? SLOT_TABS : TABS).map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => { setTab(id); setHold(""); }}>{name}</button>)}</div>
  </>;
  const pickSlot = a && tab === "slot" && SLOTS.find((x) => x.id === pick);
  const col = collect(room);
  const head = !a || tab !== "slot" ? null : hold
    ? <div className="rm-hold"><img src={decorOf(hold).img} alt="" /><span><b>{decorOf(hold).name}</b> 놓을 자리를 골라요</span><button type="button" onClick={() => setHold("")}>취소</button></div>
    : pickSlot
    ? <p className="rm-hint rm-a-title"><b>{pickSlot.name}</b> · 지금 {room.place[pickSlot.id] ? <b>{decorOf(room.place[pickSlot.id]).name}</b> : "비어 있어요"}</p>
    : <p className="rm-hint rm-col-h"><b>모은 물건 {col.mine.length}</b> / {col.mine.length + col.locked.length}<small className="rm-else">물건을 누르면 놓을 자리가 빛나요</small></p>;
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet rm-sheet" role="dialog" aria-label="방 꾸미기">
        {a ? <div className="es-top rm-a-top"><button type="button" className="rm-undo" disabled={!undo} onClick={back} aria-label="한 단계 되돌리기">↶ 되돌리기</button><div className="es-title">방 꾸미기</div><button type="button" className="rm-done-btn" onClick={onClose}>완료</button></div>
          : <div className="es-top"><button type="button" className="es-x" aria-label="닫기" onClick={onClose}>✕</button><div className="es-title">방 꾸미기</div><span style={{ width: 36 }} /></div>}
        {a && <div className="rm-a-fix">{top}{head}</div>}
        <div className="es-scroll" style={{ paddingBottom: "calc(18px + env(safe-area-inset-bottom, 0px))" }}>
          {!a && top}
          <div className="rm-grid">            {tab === "slot" && a && <SlotTray dogId={dog.id} room={room} pick={pick} a onChange={setUndo} />}
            {tab === "slot" && a && !pick && tip && <div className="rm-span rm-tip"><p><b>꾸미기가 쉬워졌어요</b>아래에서 물건을 누르면, 위 방에 놓을 수 있는 자리가 빛나요. 빛나는 자리를 누르면 끝!<small>놓은 물건을 누르면 돌려 놓거나 뺄 수 있어요</small></p><button type="button" onClick={tipDone}>알겠어요</button></div>}
            {tab === "slot" && a && !pick && <Collection room={room} fresh={fresh} hold={hold} onHold={(id) => { tipDone(); setHold(id === hold ? "" : id); haptic(); }} />}
            {tab === "slot" && !a && <Stored dogId={dog.id} room={room} fresh={fresh} />}
            {tab === "slot" && !a && <SlotTray dogId={dog.id} room={room} pick={pick} />}
            {tab === "rug" && choose(RUGS, "rug", true)}
            {tab === "wall" && choose(WALLS, "wall", true)}
            {tab === "floor" && choose(FLOORS, "floor", true)}
            {tab === "deco" && props("deco")}
            {tab === "prop" && <>{props("prop")}{choose(RUGS, "rug", true)}</>}
            {tab === "outfit" && <>
              <button type="button" className={`rm-tile${!now ? " on" : ""}`} aria-pressed={!now} onClick={() => wear("")}><img src={custom?.poster || "/avatar/pomeranian/idle.png"} alt="" />평소 모습</button>
              {done && (custom && !poster
                ? <div className="rm-tile rm-lock rm-wide"><DressButton dogId={dog.id} /></div>
                : <button type="button" className={`rm-tile${now === "santa" ? " on" : ""}`} aria-pressed={now === "santa"} onClick={() => wear("santa")}><img src={poster} alt="" />산타 옷</button>)}
              {SEASON_CLOTHES.filter((c) => room.own.includes(c.id)).map((c) => <button key={c.id} type="button" className={`rm-tile${now === c.id ? " on" : ""}`} aria-pressed={now === c.id} onClick={() => wear(c.id)}><img src={c.img} alt="" />{c.name}</button>)}
              {!done && eventOn() && <div className="rm-tile rm-lock"><span className="rm-lk">{ITEMS.filter((i) => room.own.includes(i.id)).length}/8</span><span className="rm-q">?</span>산타 옷 · 방을 다 채우면</div>}
              {CLOTHES.filter((c) => eventOn() || room.own.includes(c.id)).map((c) => (room.own.includes(c.id)
                ? <button key={c.id} type="button" className={`rm-tile${now === c.id ? " on" : ""}`} aria-pressed={now === c.id} onClick={() => wear(c.id)}><img src={c.img} alt="" />{c.name}</button>
                : <div key={c.id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={c.img} alt="" />{c.name}</div>))}
              {custom && <p className="faint rm-note rm-span">옷은 기본 캐릭터가 입어요. 평소 모습을 고르면 우리 아이 캐릭터로 돌아와요.</p>}
            </>}
          </div>
          <p className="faint rm-note">{!eventOn() ? `하루 체크를 한 날마다 오늘의 상자가 와요${winterOn() ? ` · 겨울 소품·벽·새해 옷은 ${md(WINTER_END)}까지` : ""} · 받은 건 계속 남아요` : !done ? `하루 체크를 한 날마다 오늘의 상자가 와요 · 방을 다 채우면 그다음엔 크리스마스 옷이 나와요 · ${md(EVENT_END)}까지` : clothesLeft ? `방 완성! 이제 상자에서 크리스마스 옷이 나와요 · 남은 옷 ${clothesLeft}벌 · ${md(EVENT_END)}까지` : "다 모았어요! 받은 건 이벤트가 끝나도 계속 남아요."}</p>
          <button type="button" className="link-btn rm-hide" onClick={() => { setRoom(dog.id, { hidden: true }); toast("방을 숨겼어요. 설정 › 화면에서 다시 켤 수 있어요", { ico: "house" }); onClose(); }}>방 숨기기</button>
          {done && !room.doneSeen && <button type="button" className="btn-primary" onClick={onDone}>완성 선물 받기</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
// 12/10 사용자: 자리를 안 골랐을 때 = 모은 물건 전부(안 놓은 것 먼저 → 놓은 것 ✓ → 맨 밑 못 모은 것), 누르면 빛나는 자리에 놓기
function collect(room) {
  const placed = Object.fromEntries(Object.entries(room.place || {}).map(([k, v]) => [v, SLOTS.find((x) => x.id === k)]));
  const mine = DECOR.filter((d) => room.own.includes(d.id));
  const ordered = [...mine.filter((d) => !placed[d.id]), ...mine.filter((d) => placed[d.id])];
  const locked = DECOR.filter((d) => !room.own.includes(d.id) && seasonOk(d, room) && (d.cat !== "xmas" || eventOn()));
  return { placed, mine, ordered, locked };
}
function Collection({ room, fresh, hold, onHold }) {
  const { placed, ordered, locked } = collect(room);
  return <>
    {ordered.map((d) => <button key={d.id} type="button" className={`rm-tile${hold === d.id ? " on" : ""}`} aria-pressed={hold === d.id} onClick={() => onHold(d.id)}>
      {placed[d.id] ? <span className="rm-lk rm-ok" aria-hidden="true">✓</span> : fresh.includes(d.id) && <i className="rm-st-new rm-lk">새로</i>}
      <img src={d.img} alt="" />{d.name}<small className="rm-else">{placed[d.id] ? placed[d.id].name : "보관함"}</small></button>)}
    {locked.length > 0 && <p className="rm-span rm-hint rm-col-h">아직 못 모은 것 {locked.length} · 하루 체크 상자에서 나와요</p>}
    {locked.map((d) => <div key={d.id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={d.img} alt="" />{d.name}</div>)}
  </>;
}
// 12/5 저녁 사용자(시안 A): 갖고 있는데 안 놓은 물건을 꾸미기 맨 위에 — 누르면 맞는 빈자리에 바로(되돌리기)
function Stored({ dogId, room, fresh, onChange, onPlaced }) {
  const ids = storedOf(room);
  if (!ids.length) return null;
  const put = (id) => {
    const before = { place: room.place, turn: room.turn };
    const sid = takeOut(dogId, id);
    haptic();
    if (sid && onChange) { onChange(before); onPlaced?.(sid); toast(`${josa(decorOf(id).name, "을", "를")} ${SLOTS.find((x) => x.id === sid).name}에 놓았어요`, { ico: "house" }); return; }
    if (sid) toast(`${josa(decorOf(id).name, "을", "를")} 놓았어요`, { ico: "house", action: "되돌리기", onAction: () => setPlace(dogId, sid, "") });
    else toast("맞는 빈자리가 없어요 · 위 방에서 + 자리를 눌러 바꿔요", { ico: "house" });
  };
  return (
    <div className="rm-stored rm-span">
      <div className="rm-st-h">꺼내 쓸 수 있는 물건 {ids.length}개<small>누르면 빈자리에 바로 놓여요</small></div>
      <div className="rm-st-row">{ids.map((id) => (
        <button key={id} type="button" className="rm-st" onClick={() => put(id)}>
          <img src={decorOf(id).img} alt="" />
          <span><b>{decorOf(id).name}</b>{fresh.includes(id) ? <i className="rm-st-new">새로</i> : <em>눌러서 놓기</em>}</span>
        </button>))}
      </div>
    </div>
  );
}
function SlotTray({ dogId, room, pick, a, onChange }) {
  const slot = SLOTS.find((x) => x.id === pick);
  if (a && !slot) return null; // 자리 안 골랐을 땐 Collection이 안내
  const filled = SLOTS.filter((x) => room.place[x.id]).length;
  if (!slot) return <p className="rm-span rm-hint">위 방에서 <b>+</b> 자리를 눌러 골라요 · {filled}/{SLOTS.length}칸</p>;
  const by = blockedSlots(room.place)[slot.id];
  if (by) return <p className="rm-span rm-hint">{slot.name}은 {decorOf(room.place[by])?.name}에 가려진 자리예요. 뒤 자리를 바꾸면 다시 쓸 수 있어요.</p>;
  const now = room.place[slot.id] || "";
  const put = (id) => {
    if (id === now) return;
    const from = id && SLOTS.find((x) => x.id !== slot.id && room.place[x.id] === id);
    const turn = room.turn;
    const before = setPlace(dogId, slot.id, id);
    haptic();
    if (a) { onChange({ place: before, turn }); if (from) toast(`${from.name}에서 옮겨 왔어요`, { ico: "house" }); return; }
    toast(id ? `${decorOf(id).name}을 놓았어요` : "자리를 비웠어요", { ico: "house", action: "되돌리기", onAction: () => setRoom(dogId, { place: before }) });
  };
  const list = DECOR.filter((d) => fitsSlot(d, slot) && (d.cat !== "xmas" || room.own.includes(d.id)) && seasonOk(d, room));
  const turn = () => { turnNext(dogId, slot.id); haptic(); };
  const TURN_LABEL = { "": "정면", in: "안쪽 보기", out: "바깥 보기" };
  const where = (id) => SLOTS.find((x) => x.id !== slot.id && room.place[x.id] === id);
  return <>
    {!a && <p className="rm-span rm-hint"><b>{slot.name}</b>에 놓을 것</p>}
    {!a && canTurn(now) && <button type="button" className="rm-span rm-turn" onClick={turn}>↻ 돌려 놓기 · 지금 <b>{TURN_LABEL[turnOf(room, slot.id)]}</b></button>}
    {list.map((d) => (room.own.includes(d.id)
      ? <button key={d.id} type="button" className={`rm-tile${now === d.id ? " on" : ""}`} aria-pressed={now === d.id} onClick={() => put(d.id)}><img src={d.img} alt="" />{d.name}{a && where(d.id) && <small className="rm-else">{where(d.id).name}에 있음</small>}</button>
      : <div key={d.id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={d.img} alt="" />{d.name}</div>))}
    <button type="button" className={`rm-tile${!now ? " on" : ""}`} aria-pressed={!now} onClick={() => put("")}><span className="rm-sw rm-none" />{a ? "비워 두기" : "비우기"}</button>
  </>;
}
const dressedPoster = (room, custom) => { const id = wearing(room); return (id === "santa" ? santaPoster(custom) : id ? itemOf(id).img : "") || custom?.poster || "/avatar/pomeranian/idle.png"; };

// 8/8 완성: 상장 + 산타 옷
export function RoomDoneSheet({ dog, custom, onClose, onOutfit }) {
  useEffect(() => { setRoom(dog.id, { doneSeen: true }); trackAct("room_done"); const t = setTimeout(() => hapticSuccess(), 400); return () => clearTimeout(t); }, [dog.id]);
  const poster = santaPoster(custom);
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet rm-sheet rm-done" role="dialog" aria-label="크리스마스 방 완성">
        <div className="es-scroll" style={{ alignItems: "center", textAlign: "center", padding: "22px 18px calc(22px + env(safe-area-inset-bottom, 0px))" }}>
          <b className="rm-done-title">크리스마스 방 완성!</b>
          <span className="subtle">상장함에 "크리스마스 방 완성상"을 넣었어요</span>
          <img className="rm-done-dog" src={poster || custom?.poster || "/room/pom-santa.webp"} alt="산타 옷" />
          <b>선물: 산타 옷</b>
          <span className="subtle">다음 체크부터는 상자에서 크리스마스 옷 9벌이 하나씩 나와요</span>
          {custom && !poster
            ? <DressButton dogId={dog.id} />
            : <button type="button" className="btn-primary" style={{ width: "100%" }} onClick={() => (setRoom(dog.id, { outfit: "santa" }), onOutfit?.(), onClose())}>지금 입히기</button>}
          <button type="button" className="link-btn" onClick={onClose}>나중에 · 꾸미기 › 옷에서 언제든</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// 우리 아이 캐릭터 산타 옷: 서버가 만든다(10분쯤). 만드는 중이면 안내만
function DressButton({ dogId }) {
  const [busy, setBusy] = useState(false);
  const [, bump] = useState(0);
  if (isExtraWorking(getCharacter(dogId)?.job)) return <p className="subtle" style={{ margin: 0 }}>우리 아이 캐릭터에 맞춘 산타 옷을 만들고 있어요(10분쯤). 다 되면 알려 드리고, 꾸미기 › 옷에서 입힐 수 있어요.</p>;
  if (!canDress(dogId)) return <p className="subtle" style={{ margin: 0 }}>우리 아이 캐릭터 산타 옷은 준비되면 넣어 드려요.</p>;
  const go = async () => {
    setBusy(true);
    try { await requestOutfit(dogId); trackAct("outfit"); toast("산타 옷을 만들기 시작했어요. 10분쯤 걸려요", { ico: "party" }); }
    catch (err) { toast(err.message || "지금은 만들 수 없어요. 잠시 뒤 다시 해 주세요", { ico: "alert" }); }
    finally { setBusy(false); bump((n) => n + 1); }
  };
  return <button type="button" className="btn-primary" style={{ width: "100%" }} disabled={busy} onClick={go}>{busy ? "보내는 중…" : "우리 아이 캐릭터에 입히기 · 10분쯤"}</button>;
}

// 옷 선물 안내(1/1): 두 벌 중 고르기 → [입혀 보기] 바로 입음(되돌리기)
export function GiftAsk({ dog, custom, onDone }) {
  const [pick, setPick] = useState(GIFT.clothes[0]);
  const wear = () => {
    const before = getRoom(dog.id).outfit;
    setRoom(dog.id, { outfit: pick }); markGiftAsked(dog.id); hapticSuccess();
    toast(`${josa(itemOf(pick).name, "을", "를")} 입었어요`, { action: "되돌리기", onAction: () => setRoom(dog.id, { outfit: before }) });
    onDone();
  };
  const later = () => { markGiftAsked(dog.id); toast("꾸미기 › 옷에 넣어 뒀어요", { ico: "house" }); onDone(); };
  return (
    <span className="summary award-notice">
      <span className="summary-open">{GIFT.name} 선물이 왔어!<br />어떤 옷 입어 볼까?</span>
      <span className="gift-picks">
        {GIFT.clothes.map(itemOf).map((c) => <button key={c.id} type="button" className={`rm-tile${pick === c.id ? " on" : ""}`} aria-pressed={pick === c.id} onClick={() => (setPick(c.id), haptic())}><img src={c.img} alt="" />{c.name}</button>)}
      </span>
      {custom && <small className="faint">옷은 기본 캐릭터가 입어요</small>}
      <span className="an-actions">
        <button type="button" className="btn-primary" onClick={wear}>입혀 보기</button>
        <button type="button" className="btn-ghost" onClick={later}>나중에</button>
      </span>
    </span>
  );
}

// 겨울 집 알림(12/9): 비서 말풍선 → [꾸며 볼래] → 미리보기(한복 두 벌 중 고르기 · 안 입기) → [이대로 할게](되돌리기)
export function WinterAsk({ dog, onOpen, onLater }) {
  return (
    <span className="summary award-notice">
      <span className="summary-open">새해 선물 왔어!<br />겨울 집으로 꾸며 볼래?</span>
      <span className="an-card">
        <img src="/room/x/wt-w2-cream.webp" alt="" />
        <span><b>겨울 집 선물</b><small>크림 판넬 벽 · 니트 러그 · 한복 두 벌</small></span>
      </span>
      <span className="an-actions">
        <button type="button" className="btn-primary" onClick={onOpen}>꾸며 볼래</button>
        <button type="button" className="btn-ghost" onClick={() => (markWinterAsked(dog.id, "later"), onLater())}>나중에</button>
      </span>
    </span>
  );
}
export function WinterSheet({ dog, custom, onClose }) {
  const room = useRoom(dog.id);
  const [wear, setWear] = useState(SEASON_CLOTHES[0].id);
  const look = { ...room, ...WINTER_SET, outfit: wear || room.outfit }; // "" = 입던 옷 그대로
  const apply = () => {
    const before = { wall: room.wall, rug: room.rug, outfit: room.outfit };
    setRoom(dog.id, { ...WINTER_SET, outfit: wear || room.outfit });
    markWinterAsked(dog.id, "yes"); trackAct("winter_on"); hapticSuccess();
    toast("겨울 집으로 꾸몄어요", { action: "되돌리기", onAction: () => setRoom(dog.id, before) });
    onClose();
  };
  const close = () => (markWinterAsked(dog.id, "later"), onClose());
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="es-sheet rm-sheet" role="dialog" aria-label="겨울 집 미리보기">
        <div className="es-top"><button type="button" className="es-x" aria-label="닫기" onClick={close}>✕</button><div className="es-title">겨울 집 미리보기</div><span style={{ width: 36 }} /></div>
        <div className="es-scroll" style={{ paddingBottom: "calc(18px + env(safe-area-inset-bottom, 0px))" }}>
          <div className="rm-preview big"><RoomScene room={look} small><img className="rm-preview-dog" src={dressedPoster(look, custom)} alt="" /></RoomScene></div>
          <span className="subtle" style={{ textAlign: "center" }}>소품은 그대로, 벽·러그만 바뀌어요. 꾸미기에서 언제든 바꿀 수 있어요.</span>
          <div className="rm-grid">
            {[...SEASON_CLOTHES.filter((c) => !c.box), { id: "", name: "옷은 그대로" }].map((c) => (
              <button key={c.id || "none"} type="button" className={`rm-tile${wear === c.id ? " on" : ""}`} aria-pressed={wear === c.id} onClick={() => setWear(c.id)}>
                {c.img ? <img src={c.img} alt="" /> : <span className="rm-sw rm-none" />}{c.name}
              </button>
            ))}
          </div>
          <div className="rm-pickbar"><button type="button" className="btn-primary" style={{ width: "100%" }} onClick={apply}>이대로 할게</button></div>{/* 12/16 작은 화면(SE)에서 단추가 아래로 잘려 보이던 것 → 아래에 붙여 둠 */}
        </div>
      </div>
    </div>,
    document.body,
  );
}

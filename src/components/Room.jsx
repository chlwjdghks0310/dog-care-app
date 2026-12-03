import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ITEMS, WALLS, FLOORS, RUGS, CLOTHES, SANTA, EVENT_END, getRoom, setRoom, boxToday, openBox, toggleItem, sceneOf, isDone, itemOf, isClothes, outfitVideo, wearing, closetOf } from "../services/room";
import { haptic, hapticSuccess } from "../services/native";
import { toast } from "../services/toast";
import { trackAct } from "../services/analytics";
import { canDress, requestOutfit, getCharacter, isExtraWorking } from "../services/character";

// 방 꾸미기(12/3) — 비서 탭 강아지 뒤에 깔리는 방 + 오늘의 상자 + 꾸미기 + 완성 선물.
// 자연스러움(사용자 12/3): 바닥 물건은 바닥에 닿은 그림자, 벽 물건은 벽 그림자·못, 벽·바닥 사이 걸레받이, 바닥 원근. iOS는 drop-shadow를 잘라서 그림자는 따로 그린다.
const nameOf = (id) => itemOf(id)?.name || "";
const imgOf = (id) => itemOf(id)?.img || "";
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
export function RoomScene({ room, fresh, children, small }) {
  const s = sceneOf(room);
  const has = (id) => s.props.includes(id);
  const it = (id) => has(id) && <img key={id} className={`rm-i rm-${id}${fresh === id ? " rm-new" : ""}`} src={imgOf(id)} alt="" />;
  const wallSh = (id) => has(id) && <img key={`${id}-sh`} className={`rm-i rm-${id} rm-sh`} src={imgOf(id)} alt="" aria-hidden="true" />;
  return (
    <div className={`rm${small ? " rm-small" : ""}`}>
      <div className="rm-wall" style={{ backgroundImage: `url(${s.wall})` }} />
      <div className="rm-floor" style={{ backgroundImage: `url(${s.floor})` }} />
      <div className="rm-base" />
      {wallSh("window")}{wallSh("wreath")}{wallSh("garland")}
      {it("window")}{it("wreath")}{it("garland")}
      {has("garland") && <><i className="rm-hook" style={{ top: "4.6%", left: "37.6%" }} /><i className="rm-hook" style={{ top: "4.6%", right: "25.6%" }} /></>}
      {has("wreath") && <i className="rm-hook" style={{ top: "11.4%", right: "14.6%" }} />}
      {has("tree") && <div className="rm-cs" style={{ left: "2.5%", bottom: "28.5%", width: "21%", height: "4.5%" }} />}
      {it("tree")}
      {s.rug && <img className={`rm-i rm-rug${fresh === "rug" ? " rm-new" : ""}`} src={s.rug} alt="" />}
      <div className="rm-cs" style={{ left: "31%", bottom: "5.5%", width: "38%", height: "6%", zIndex: 2 }} />
      <div className="rm-dog">{children}</div>
      {has("gifts") && <div className="rm-cs" style={{ right: "3.5%", bottom: "7.5%", width: "20%", height: "4.5%", zIndex: 3 }} />}
      {it("gifts")}
    </div>
  );
}

// 방 위 작은 띠: 크리스마스 방 n/8(다 채우면 크리스마스 옷장 k/10) · [오늘의 상자] · [꾸미기]
export function RoomBar({ dogId, room, onBox, onEdit }) {
  const done = isDone(room);
  const { n, total } = done ? closetOf(room) : { n: ITEMS.filter((i) => room.own.includes(i.id)).length, total: 8 };
  const label = done ? "크리스마스 옷장" : "크리스마스 방";
  const box = boxToday(dogId);
  return (
    <div className="rm-bar">
      <button type="button" className="rm-badge" onClick={onEdit} aria-label={`${label} ${n}/${total}, 꾸미기`}>
        <span>{label} {n}/{total}</span><span className="rm-prog"><i style={{ width: `${(n / total) * 100}%` }} /></span>
      </button>
      {box ? <button type="button" className="rm-gift" onClick={onBox}>🎁 오늘의 상자</button> : <button type="button" className="rm-edit" onClick={onEdit}>꾸미기</button>}
    </div>
  );
}

// 오늘의 상자: 앞면 셋 → 섞기 → 하나 열기 → 방에 놓기
export function BoxSheet({ dog, onClose, onPlaced }) {
  const [box] = useState(() => boxToday(dog.id));
  const [phase, setPhase] = useState("front");
  const [got, setGot] = useState("");
  if (!box) return null;
  const open = () => { const g = openBox(dog.id); if (!g) return onClose(); setGot(g); setPhase("got"); hapticSuccess(); trackAct("room"); };
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && phase !== "got" && onClose()}>
      <div className="es-sheet rm-sheet" role="dialog" aria-label="오늘의 상자">
        <div className="es-top"><button type="button" className="es-x" aria-label="닫기" onClick={() => (phase === "got" ? onPlaced(got) : onClose())}>✕</button><div className="es-title">🎁 오늘의 상자</div><span style={{ width: 36 }} /></div>
        <div className="es-scroll" style={{ paddingBottom: "calc(18px + env(safe-area-inset-bottom, 0px))" }}>
          {phase === "front" && <>
            <p className="subtle rm-p">이 중 하나가 들어 있어요. 섞은 뒤 하나를 골라요. 꽝은 없어요(셋 다 같은 확률).</p>
            <div className="rm-grid">{box.cands.map((id) => <div key={id} className="rm-tile"><img src={imgOf(id)} alt="" />{nameOf(id)}</div>)}</div>
            <button type="button" className="btn-primary" onClick={() => (haptic(), setPhase("shuffled"))}>섞기</button>
          </>}
          {phase === "shuffled" && <>
            <p className="subtle rm-p">하나를 눌러 열어요.</p>
            <div className="rm-grid">{box.cands.map((_, i) => <button key={i} type="button" className="rm-tile rm-closed" onClick={open} aria-label={`상자 ${i + 1} 열기`}><span className="rm-giftbox" aria-hidden="true">🎁</span>상자 {i + 1}</button>)}</div>
          </>}
          {phase === "got" && <>
            <div className="rm-got"><img src={imgOf(got)} alt="" /><b>{nameOf(got)}</b><span className="subtle">상자에서 나왔어요!</span></div>
            <button type="button" className="btn-primary" onClick={() => onPlaced(got)}>{isClothes(got) ? "입혀 보기" : "방에 놓기"}</button>
          </>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const TABS = [["wall", "벽"], ["floor", "바닥"], ["deco", "벽 장식"], ["prop", "바닥 소품"], ["outfit", "옷"]];
// 꾸미기: 위 미리보기 + 칸 탭 + 고르기. 바로 저장(따로 [저장] 없음)
export function DecorateSheet({ dog, custom, onClose, onDone }) {
  const room = useRoom(dog.id);
  const [tab, setTab] = useState("wall");
  useEffect(() => trackAct("room_edit"), []);
  const done = isDone(room);
  const lockTile = (id, key) => <div key={key || id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={imgOf(id)} alt="" />하루 체크로 받기</div>;
  const choose = (list, field, lockXmas) => list.map((w) => (lockXmas && w.xmas && !room.own.includes(w.id) ? lockTile(w.id, w.id)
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
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet rm-sheet" role="dialog" aria-label="방 꾸미기">
        <div className="es-top"><button type="button" className="es-x" aria-label="닫기" onClick={onClose}>✕</button><div className="es-title">방 꾸미기</div><span style={{ width: 36 }} /></div>
        <div className="es-scroll" style={{ paddingBottom: "calc(18px + env(safe-area-inset-bottom, 0px))" }}>
          <div className="rm-preview"><RoomScene room={room} small><img className="rm-preview-dog" src={dressedPoster(room, custom)} alt="" /></RoomScene></div>
          <div className="rm-tabs" role="tablist">{TABS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{name}</button>)}</div>
          <div className="rm-grid">
            {tab === "wall" && choose(WALLS, "wall", true)}
            {tab === "floor" && choose(FLOORS, "floor", true)}
            {tab === "deco" && props("deco")}
            {tab === "prop" && <>{props("prop")}{choose(RUGS, "rug", true)}</>}
            {tab === "outfit" && <>
              <button type="button" className={`rm-tile${!now ? " on" : ""}`} aria-pressed={!now} onClick={() => wear("")}><img src={custom?.poster || "/avatar/pomeranian/idle.png"} alt="" />평소 모습</button>
              {done && (custom && !poster
                ? <div className="rm-tile rm-lock rm-wide"><DressButton dogId={dog.id} /></div>
                : <button type="button" className={`rm-tile${now === "santa" ? " on" : ""}`} aria-pressed={now === "santa"} onClick={() => wear("santa")}><img src={poster} alt="" />산타 옷</button>)}
              {!done && <div className="rm-tile rm-lock"><span className="rm-lk">{ITEMS.filter((i) => room.own.includes(i.id)).length}/8</span><span className="rm-q">?</span>산타 옷 · 방을 다 채우면</div>}
              {CLOTHES.map((c) => (room.own.includes(c.id)
                ? <button key={c.id} type="button" className={`rm-tile${now === c.id ? " on" : ""}`} aria-pressed={now === c.id} onClick={() => wear(c.id)}><img src={c.img} alt="" />{c.name}</button>
                : <div key={c.id} className="rm-tile rm-lock"><span className="rm-lk">🔒</span><img src={c.img} alt="" />{c.name}</div>))}
              {custom && <p className="faint rm-note rm-span">크리스마스 옷은 기본 캐릭터가 입어요. 평소 모습을 고르면 우리 아이 캐릭터로 돌아와요.</p>}
            </>}
          </div>
          <p className="faint rm-note">{!done ? `하루 체크를 한 날마다 오늘의 상자가 와요 · 방을 다 채우면 그다음엔 크리스마스 옷이 나와요 · ${md(EVENT_END)}까지` : clothesLeft ? `방 완성! 이제 상자에서 크리스마스 옷이 나와요 · 남은 옷 ${clothesLeft}벌 · ${md(EVENT_END)}까지` : "다 모았어요! 받은 건 이벤트가 끝나도 계속 남아요."}</p>
          <button type="button" className="link-btn rm-hide" onClick={() => { setRoom(dog.id, { hidden: true }); toast("방을 숨겼어요. 설정 › 화면에서 다시 켤 수 있어요", { ico: "house" }); onClose(); }}>방 숨기기</button>
          {done && !room.doneSeen && <button type="button" className="btn-primary" onClick={onDone}>완성 선물 받기</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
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

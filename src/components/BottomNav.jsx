import { startTransition, useEffect, useOptimistic, useRef } from "react";
// 움직이는 아이콘(animateicons.in, MIT · Lucide 모양 기반 — 저작권 표시는 public/licenses.txt)
import { DogIcon, NotebookPenIcon, PawPrintIcon, SproutIcon, StethoscopeIcon } from "@animateicons/react/lucide";

export const TABS = [
  // 11/26(사용자): '오늘' → '비서', 순서는 케어 · 기록 · 비서 · 병원 · 우리 아이 — 비서가 한가운데이자 앱을 열면 처음 보이는 화면(key는 그대로 main)
  { key: "care", label: "케어", Icon: SproutIcon }, // 11/15: 월령별 가이드·퍼피 100일. 새싹 = 시기에 맞춰 자라는 아이
  { key: "records", label: "기록", Icon: NotebookPenIcon },
  { key: "main", label: "비서", Icon: DogIcon },
  { key: "hospital", label: "병원", Icon: StethoscopeIcon },
  { key: "profile", label: "우리 아이", Icon: PawPrintIcon },
];

// 12월 크리스마스 탭 꾸미기(12/3 시안): 아이콘은 그대로 움직이고, 소품만 얹어 누를 때 같이 흔들린다.
//   hat = 켜진 탭에만 산타 모자(누른 탭으로 옮겨 앉음) · props = 탭마다 다른 소품 · snow = 막대에 눈, 누르면 눈송이가 톡
//   hatsnow / hatsnow-blue = 모자 + 푸른 눈 무늬 판 + 눈송이(12/3 사용자: A+C를 푸른색으로)
const hat = (c) => <svg viewBox="0 0 24 21" width="20" height="17.5"><path d="M3 16 L8.5 4 C11 0.5 17 1 20 6.5 L21.5 11 L17 8.5 L17.5 16 Z" fill={c} stroke="rgba(0,0,0,.22)" strokeWidth=".7" strokeLinejoin="round"/><circle cx="21" cy="11.5" r="2.7" fill="#fff" stroke="rgba(0,0,0,.18)" strokeWidth=".6"/><rect x="1.2" y="14.8" width="18" height="5" rx="2.5" fill="#fff" stroke="rgba(0,0,0,.18)" strokeWidth=".6"/></svg>;
const HAT = hat("#d6413b");
const HAT_BLUE = hat("#3b7be0");
const STAR = <svg viewBox="0 0 20 20" width="13" height="13"><path d="M10 1.5l2.5 5.3 5.8.7-4.3 4 1.1 5.7L10 14.4l-5.1 2.8L6 11.5 1.7 7.5l5.8-.7z" fill="#f4b73d" stroke="#d99a1c" strokeWidth=".8" strokeLinejoin="round"/></svg>;
const BOW = <svg viewBox="0 0 24 16" width="16" height="11"><path d="M12 8 C7 1 1 2 2 8 C1 14 7 15 12 8 Z M12 8 C17 1 23 2 22 8 C23 14 17 15 12 8 Z" fill="#d6413b"/><circle cx="12" cy="8" r="2.4" fill="#a8302b"/></svg>;
const HOLLY = <svg viewBox="0 0 24 16" width="16" height="11"><path d="M12 9 C9 3 4 4 2 6 C4 7 4 9 3 11 C6 10 9 12 12 9Z M12 9 C15 3 20 4 22 6 C20 7 20 9 21 11 C18 10 15 12 12 9Z" fill="#3f8a4f"/><circle cx="10.5" cy="9.5" r="2" fill="#d6413b"/><circle cx="13.5" cy="9.5" r="2" fill="#e05a4f"/></svg>;
const BELL = <svg viewBox="0 0 20 20" width="13" height="13"><path d="M10 3 C6 3 5 6 5 9 L4 14 H16 L15 9 C15 6 14 3 10 3Z" fill="#f4b73d" stroke="#d99a1c" strokeWidth=".8"/><circle cx="10" cy="16" r="1.8" fill="#d99a1c"/><path d="M8 3 Q10 0 12 3" fill="none" stroke="#d6413b" strokeWidth="1.4"/></svg>;
const PROPS = { care: ["star", STAR], records: ["bow", BOW], main: ["hat", HAT], hospital: ["holly", HOLLY], profile: ["bell", BELL] };
const FLAKES = [[-14, -16], [13, -18], [-18, 2], [18, 0], [0, -22]];

const LONG_PRESS_MS = 500;
const DOUBLE_TAP_MS = 300;

// ponytail: 포인터 이벤트만으로 탭/더블탭/롱프레스를 구분한다 — 키보드(Enter)로 활성화하는
// 경로는 다루지 않는다. 이 앱은 폰에서만 쓰는 PWA라 지금은 그 정도로 충분하다.
export default function BottomNav({ active, onChange, onItemLongPress, onItemDoubleTap, deco = null }) {
  const pressState = useRef({});
  const iconRefs = useRef({}); // 탭을 누르면 그 아이콘이 한 번 움직인다(폰엔 마우스 올리기가 없어서 직접 시작)
  // 탭 높이(아이폰 하단 여백 포함)를 CSS에 알려 둔다 — 비서 답변 읽기 때 이만큼 아래로 내려 숨긴다(index.css .reading)
  const navRef = useRef(null);
  // 누르는 순간 막대부터 옮긴다(11/28 끊김): 탭 화면 바꾸기는 급하지 않은 일로 넘기고, 그동안 막대는 누른 탭을 보여 준다
  const [shown, showTab] = useOptimistic(active);
  useEffect(() => {
    const el = navRef.current;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--nav-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function getState(key) {
    if (!pressState.current[key]) pressState.current[key] = { timer: null, longPressFired: false, lastTapAt: 0 };
    return pressState.current[key];
  }

  function handlePointerDown(key) {
    const state = getState(key);
    state.longPressFired = false;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.longPressFired = true;
      onItemLongPress?.(key);
    }, LONG_PRESS_MS);
  }

  function handlePointerUp(key) {
    iconRefs.current[key]?.startAnimation?.();
    const box = deco && navRef.current?.querySelector(`[data-tab="${key}"] .nav-ico`);
    if (box) { box.classList.remove("pop"); void box.offsetWidth; box.classList.add("pop"); }
    const state = getState(key);
    clearTimeout(state.timer);
    if (state.longPressFired) {
      state.lastTapAt = 0;
      return;
    }
    const now = Date.now();
    if (state.lastTapAt && now - state.lastTapAt < DOUBLE_TAP_MS) {
      state.lastTapAt = 0;
      onItemDoubleTap?.(key);
    } else {
      state.lastTapAt = now;
      startTransition(() => { showTab(key); onChange(key); });
    }
  }

  function handlePointerLeave(key) {
    clearTimeout(getState(key).timer);
  }

  return (
    <nav ref={navRef} className={`bottom-nav${deco ? ` xmas xmas-${deco}` : ""}`}>
      {/* 슬라이딩 필(11/15): 켜진 탭 뒤의 둥근 판이 탭 사이를 미끄러져 간다. 탭 수로 폭을 나눈다 */}
      <span className="nav-pill" aria-hidden="true" style={{ width: `calc((100% - 12px) / ${TABS.length})`, transform: `translateX(${Math.max(0, TABS.findIndex((t) => t.key === shown)) * 100}%)` }} />
      {TABS.map((tab) => (
        <button
          key={tab.key}
          data-tab={tab.key}
          className={`nav-item${shown === tab.key ? " active" : ""}`}
          style={{ touchAction: "manipulation" }}
          onPointerDown={() => handlePointerDown(tab.key)}
          onPointerUp={() => handlePointerUp(tab.key)}
          onPointerLeave={() => handlePointerLeave(tab.key)}
        >
          {deco ? (
            <span className="nav-ico">
              <tab.Icon ref={(el) => (iconRefs.current[tab.key] = el)} size={24} duration={0.6} aria-hidden="true" />
              {(deco === "hat" || deco.startsWith("hatsnow")) && shown === tab.key && <span key={shown} className="nav-deco hat" aria-hidden="true">{deco === "hatsnow-blue" ? HAT_BLUE : HAT}</span>}
              {deco === "props" && <span className={`nav-deco ${PROPS[tab.key][0]}`} aria-hidden="true">{PROPS[tab.key][1]}</span>}
              {(deco === "snow" || deco.startsWith("hatsnow")) && FLAKES.map(([x, y], i) => <span key={i} className="nav-flake" style={{ "--dx": `${x}px`, "--dy": `${y}px`, animationDelay: `${i * 25}ms` }} aria-hidden="true" />)}
            </span>
          ) : (
            <tab.Icon ref={(el) => (iconRefs.current[tab.key] = el)} size={24} duration={0.6} aria-hidden="true" />
          )}
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}

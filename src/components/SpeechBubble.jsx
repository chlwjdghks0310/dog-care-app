import { createContext, useContext } from "react";

// 오늘 화면 말풍선(11/10): 손으로 그린 구름 SVG를 .sb-body의 border-image로 늘려 쓴다(index.css "구름 말풍선"). 꼬리는 생각 풍선처럼 동그라미 두 개.
// 12/4 말풍선 1안(사용자 확정): 방이 화면 전체에 깔리면(SceneBubble) 손그림 구름 대신 방 속 흰 말풍선 — 꼬리가 아래 강아지 머리를 가리킨다.
//   이유: 3D 방 위의 납작한 손그림이 그림체가 부딪히고, 방 밖에 떠 있어 누가 말하는지 안 보였음(근거 ../자료용/자료/2026-12-04-말풍선-3D방-디자인.md)
export const SceneBubble = createContext(false);
export default function SpeechBubble({ children, className = "rise-in" }) {
  if (useContext(SceneBubble)) return <div className={`sbs ${className}`}>{children}</div>;
  return (
    <div className={`sb ${className}`}>
      <div className="sb-body">{children}</div>
      <span className="sb-puff sb-puff1" aria-hidden="true" />
      <span className="sb-puff sb-puff2" aria-hidden="true" />
    </div>
  );
}

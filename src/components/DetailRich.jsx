// 자세히 듣기 새 화면(12/9 사용자: "정말 자세히 다 들어가야 돼" + "중요한 말은 밑줄·크기·굵기로"). 시안 https://claude.ai/artifact/L1m39HuWWSNtBfZuo5GQQE
// 서버 답 원문을 detailParse로 칸 → 덩어리 → 강조로 나눠 그린다. 글이 오는 중(live)에도 같은 함수로 그린다.
import { splitSections, blocksOf, inlineOf, watchOf } from "../services/detailParse";
import { saveRecord, deleteRecord, newRecordId, localNow, SYMPTOM_KINDS } from "../services/records";
import { toast } from "../services/toast";
import { trackAct } from "../services/analytics";
import Ico from "./Ico";
import { drawVetSheet, shareVetSheet } from "../services/vetSheet";
import { EMERGENCY } from "../data/emergency";

const META = {
  "결론": { ico: "idea", cls: "dr-con" },
  "기록으로 보면": { ico: "calendar", cls: "dr-new", title: (n) => `${n} 기록으로 보면` },
  "지난번과 비교": { ico: "note", cls: "dr-new" },
  "생각해 볼 이유": { ico: "search" },
  "집에서 확인할 것": { ico: "checklist" },
  "지켜볼 것": { ico: "eye", cls: "dr-new" },
  "병원에 가야 할 신호": { ico: "stethoscope", cls: "dr-sign" },
  "병원에서 할 말": { ico: "chatHeart" },
  "물어볼 것": { ico: "book", title: () => "수의사에게 물어볼 것" },
};

function Inline({ s }) {
  return inlineOf(s).map((x, i) => (x.k === "b" ? <b key={i}>{x.t}</b> : x.k === "hl" ? <mark key={i} className="dr-hl">{x.t}</mark> : x.k === "warn" ? <mark key={i} className="dr-warn">{x.t}</mark> : <span key={i}>{x.t}</span>));
}

function Blocks({ lines, lead, now }) {
  const out = []; let list = null; let rows = null; let afterNow = false; // now: '지금 바로' 목록 바로 아래 넣을 것(아픈 날 24시 병원 단추)
  const flush = () => { if (list) { out.push(<ul key={`l${out.length}`} className="dr-ul">{list}</ul>); if (afterNow && now) { out.push(<span key="now">{now}</span>); now = null; } afterNow = false; } if (rows) out.push(<table key={`t${out.length}`} className="dr-table"><tbody>{rows}</tbody></table>); list = null; rows = null; };
  blocksOf(lines).forEach((b, i) => {
    if (b.li != null) { if (rows) flush(); (list ||= []).push(<li key={i}><Inline s={b.li} /></li>); return; }
    if (b.row) { if (list) flush(); (rows ||= []).push(<tr key={i}>{b.row.map((c, j) => (rows.length === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>); return; }
    flush();
    if (b.h) { out.push(<h5 key={i} className="dr-h">{b.h}</h5>); afterNow = /지금/.test(b.h); }
    else if (b.date != null) out.push(<div key={i} className="dr-tl"><time>{b.date}</time><span><Inline s={b.text.replace(/\s*\|\s*/g, " · ")} /></span></div>);
    else if (lead && i === 0) { const m = b.p.match(/^(.+?[.!?])\s+(.+)$/); out.push(<p key={i}>{m ? <><span className="dr-lead"><Inline s={m[1]} /></span><Inline s={m[2]} /></> : <span className="dr-lead"><Inline s={b.p} /></span>}</p>); } // 결론은 첫 문장만 크게
    else out.push(<p key={i}><Inline s={b.p} /></p>);
  });
  flush();
  if (now) out.push(<span key="now">{now}</span>); // 소제목이 없던 답이면 칸 끝에
  return out;
}

// "또 토함" → 증상 기록(종류는 아는 말이면 맞추고 아니면 기타). 누른 말은 보호자가 본 모습 칸에 그대로
const KIND_OF = [[/토/, "구토"], [/설사|무른/, "설사"], [/기침/, "기침"], [/밥|식욕|안 먹/, "식욕 없음"], [/기운|처짐|축/, "기운 없음"], [/절뚝|다리/, "절뚝거림"], [/긁|가려/, "가려움·긁음"], [/숨|헐떡/, "숨이 가쁨"], [/떨/, "떨림"]];
function recordWatch(dog, label) {
  const kind = KIND_OF.find(([re]) => re.test(label))?.[1] || "기타";
  const rec = saveRecord(dog.id, { id: newRecordId(), type: "symptom", at: localNow(), data: { kinds: [SYMPTOM_KINDS.includes(kind) ? kind : "기타"], repeat: "", since: "", observed: label }, memo: "자세히 듣기에서 기록", photos: [] });
  trackAct("record");
  toast(`'${label}' 기록했어요`, { ico: "bandaid", action: "되돌리기", onAction: () => deleteRecord(dog.id, rec.id) });
}

// 병원에 보여 줄 한 장: 그림으로 만들어 공유 창(사진에 저장·카톡 보내기)
async function sendSheet(dog, question, text) {
  try { await shareVetSheet(dog, await drawVetSheet(dog, question, text)); trackAct("vet_sheet"); }
  catch (e) { if (e?.name !== "AbortError") toast("그림을 만들지 못했어요. 다시 눌러 주세요."); }
}

// 12/13 심사 대비(자료용 2026-12-13-아픈날판단-심사위험.md 3-5): 신호 목록 바로 아래 고정 한 줄 + 24시 병원
const ER = ({ line }) => <>{line && <b className="dr-er-line">이 중 하나라도 보이면 지금 바로 병원에 가세요</b>}<a className="dr-er" href={EMERGENCY.actions[0].url} target="_blank" rel="noopener"><Ico name="siren" size={16} /> 가까운 24시 병원 찾기</a></>;

export default function DetailRich({ dog, text, live, question, sick }) {
  const night = (() => { const h = new Date().getHours(); return h >= 21 || h < 8; })();
  const secs = splitSections(text).filter((s) => s.lines.length || live);
  return (
    <div className="asst-detail dr">
      <span className="chip">자세히</span>
      {secs.map((s, k) => {
        const m = META[s.name] || {};
        const last = live && k === secs.length - 1;
        if (s.name === "지켜볼 것") {
          const w = watchOf(s.lines);
          if (!w.length) return null;
          return (
            <section key={s.name} className="dr-sec dr-new">
              <h4><Ico name={m.ico} size={18} sticker /> 지켜볼 것</h4>
              <p className="dr-sub">하루이틀 사이 보이면 눌러 주세요. 바로 기록돼요.</p>
              <div className="dr-chips">{w.map((x) => <button key={x} type="button" className="dr-chip" disabled={live} onClick={() => recordWatch(dog, x)}>+ {x}</button>)}</div>
            </section>
          );
        }
        return (
          <section key={s.name} className={`dr-sec ${m.cls || ""}`}>
            <h4><Ico name={m.ico || "note"} size={18} sticker /> {m.title ? m.title(dog.name) : s.name}</h4>
            <Blocks lines={s.lines} lead={s.name === "결론"} now={sick && !live && (s.name === "병원에 가야 할 신호" || (night && s.name === "결론")) ? <ER line={s.name !== "결론"} /> : null} />
            {last && <span className="dr-caret" aria-hidden="true" />}
          </section>
        );
      })}
      {!live && secs.some((s) => s.name === "기록으로 보면" || s.name === "물어볼 것") && (
        <button type="button" className="btn btn-primary dr-sheet" onClick={() => sendSheet(dog, question, text)}><Ico name="stethoscope" size={20} sticker /> 병원에 보여 줄 한 장 만들기</button>
      )}
      {!live && <span className="faint" style={{ fontSize: 12 }}>일반 참고 정보예요. 진단이 아니니, 건강에 관한 결정과 약 이름·용량은 꼭 수의사와 상의해 주세요.</span>}
    </div>
  );
}

import { xmasDay } from "../services/themeSettings";
import { restHint, streakOf } from "../services/stamps";
import { useState } from "react";
import { createPortal } from "react-dom";
import Ico from "./Ico";
import { ITEMS, getDay, saveUsual, saveUnknown, saveDiff, signalsOf, FREE_ITEM, isFree, daysThisMonth, daysInRange, runsOf, missedYesterday, awayDays, lastDayBefore, COMEBACK_DAYS } from "../services/dailyCheck";
import { askFor } from "../services/checkTalk";
import { sickAskFor, answerSick } from "../services/sickCare";
import { getRecords } from "../services/records";
import { markCheckedIn } from "../services/routine";
import { syncPushAlarms } from "../services/notifications";
import { trackAct } from "../services/analytics";
import { EMERGENCY } from "../data/emergency";
import { todayKey } from "../utils/date";
import { alertFamily } from "../services/familyAlert";
import { saveDog } from "../services/dogRepository";
import { stageChangedSince } from "../services/stageGuide";
import { josa } from "../utils/text";

// 비서 탭 말풍선의 10초 하루 체크: 강아지가 "오늘 어땠어?" 하고 묻는다. [평소와 같아요] 한 번이면 끝, [다른 게 있었어요]면 다른 항목만.
// 어제를 놓쳤으면 어제 것부터([기억 안 나요]는 '평소'로 치지 않음). 판단하지 않고 기록된 사실과 병원 상담 기준만 보여 준다.
// 물어볼 게 없으면(오늘 끝) 아무것도 그리지 않고, 열려 있는 고르기 창만 유지한다 — 오늘 요약은 Main 말풍선이 보여 준다.
export const dailyPending = (dogId, today = todayKey()) => missedYesterday(dogId, today) || (!getDay(dogId, today) && today);

// band = 방 화면(12/4 말풍선 1안)에서 고르기 단추를 놓을 아래 띠 — 있으면 말풍선엔 질문만, 단추·한 줄 안내는 띠로
export default function DailyCheck({ dog, onChange, onSheetChange, onOpenGuide, band }) {
  const today = todayKey();
  const [sheet, setSheetState] = useState(null); // 고르는 창 { date, initial, noRec, saved }
  const setSheet = (v) => (setSheetState(v), onSheetChange?.(Boolean(v)));
  const date = dailyPending(dog.id, today);
  const isYesterday = date && date !== today;
  const mark = (d) => (trackAct("check"), d === today && (markCheckedIn(dog.id), syncPushAlarms())); // 오늘 했으면 오늘 체크 알림은 건너뛰게
  const changed = (d) => (mark(d), onChange?.());
  // 오늘 체크는 여름이가 어제·오늘 기록을 알고 묻는다(11/26, services/checkTalk.js). 어제를 놓친 날의 "어제 어땠어?"는 그대로
  const asked = date && !isYesterday ? (sickAskFor(dog.id, today, getRecords(dog.id)) || askFor(dog.id, today, getRecords(dog.id))) : null; // 12/11 아픈 날 3·7일째는 먼저 챙기는 질문이 먼저
  // 돌아온 사람 맞이(12/2 사용자): 한 달 넘게 쉬다 왔으면 반갑게 + 체크 한 번이면 다시 시작. 쉬는 동안 시기가 바뀌었으면 한 줄 더(쉰 기간과 상관없이)
  const back = date && !isYesterday && !getDay(dog.id, today) ? lastDayBefore(dog.id, today) : "";
  const longAway = back && awayDays(dog.id, today) >= COMEBACK_DAYS;
  const newStage = back && awayDays(dog.id, today) >= 2 ? stageChangedSince(dog, back) : null;
  const ask = asked && longAway && asked.kind === "plain" ? { ...asked, text: "진짜 오랜만이야! 체크 한 번이면 다시 시작이야." } : asked;
  const noRecOf = (part) => Object.fromEntries((part?.noRec || []).map((id) => [id, part.picks?.[id] ?? part.initial?.[id]]));
  // [또 남겼어]·[응, 이대로]: 고르는 창 없이 바로 저장. 병원에 물어볼 신호가 있으면 저장한 뒤 그 안내를 보여 준다(고르는 창에서 저장했을 때와 같게)
  function again() {
    const { picks } = ask.again;
    try {
      saveDiff(dog.id, date, picks, { noRec: noRecOf(ask.again) });
    } catch {
      return setSheet({ date, initial: picks, noRec: noRecOf(ask.again) });
    }
    alertFamily(dog, `오늘 다른 점: ${Object.entries(picks).map(([id, l]) => `${ITEMS.find((i) => i.id === id)?.label} ${l}`).join(", ")}`);
    const sig = signalsOf(picks);
    if (sig.red.length || sig.warn.length) return (mark(date), setSheet({ date, initial: picks, saved: true }));
    changed(date);
  }
  // 아픈 날 먼저 챙기기(12/11): 다 나았어 / 아직 조금 그래 / 더 심해졌어 — 아니면 저장한 뒤 병원 안내가 필요한지 같은 기준(signalsOf)으로
  const sickAnswer = (ans) => {
    try { answerSick(dog.id, today, ask.stage, ans); } catch { return setSheet({ date, initial: ask.picks }); }
    trackAct(`sick_${ask.stage}_${ans}`);
    if (ans !== "healed") alertFamily(dog, `오늘 다른 점: ${Object.entries(ask.picks).map(([id, l]) => `${ITEMS.find((i) => i.id === id)?.label} ${l}`).join(", ")}`);
    const sig = ans === "healed" ? { red: [], warn: [] } : signalsOf(ask.picks);
    if (sig.red.length) return (mark(date), setSheet({ date, initial: ask.picks, saved: true }));
    changed(date);
  };
  const choices = date && ask?.kind === "sick" ? (
    <span className="dc-btns">
      <button type="button" className="dc-usual" onClick={() => sickAnswer("healed")}><Ico name="check" size={18} /> {ask.healed}</button>
      <button type="button" className="dc-diff" onClick={() => sickAnswer("same")}>{ask.same}</button>
      <button type="button" className="dc-diff wide" onClick={() => sickAnswer("worse")}>{ask.worse}</button>
    </span>
  ) : date ? (
    <>
          <span className="dc-btns">
            {isYesterday ? (
              <button type="button" className="dc-usual" onClick={() => (saveUsual(dog.id, date), changed(date))}><Ico name="check" size={18} /> 평소였어요</button>
            ) : ask.usual ? (
              <button type="button" className="dc-usual" onClick={() => (saveUsual(dog.id, date), changed(date))}><Ico name="check" size={18} /> {ask.usual}</button>
            ) : (
              <button type="button" className="dc-usual" onClick={again}><Ico name="check" size={18} /> {ask.again.label}</button>
            )}
            {ask?.usual && ask.again && <button type="button" className="dc-diff" onClick={again}>{ask.again.label}</button>}
            <button type="button" className={`dc-diff${ask?.usual && ask.again ? " wide" : ""}`} onClick={() => setSheet({ date, initial: ask?.more.initial, noRec: noRecOf(ask?.more) })}>{ask?.more.label || "다른 게 있었어요"}</button>
          </span>
          {isYesterday ? (
            <>
              <button type="button" className="link-btn summary-more" onClick={() => (saveUnknown(dog.id, date), changed(date))}>기억 안 나요</button>
              {/* 쉬는 날(11/27): 어제가 비어도 오늘 체크하면 이어진다는 걸 여기서 먼저 말해 준다 — 억지로 "평소였어요"를 누르지 않게 */}
              {streakOf(dog.id).pending && <span className="summary-more">기억 안 나도 괜찮아. 하루쯤은 쉬어도 이어져</span>}
            </>
          ) : newStage ? (
            <button type="button" className="link-btn summary-more" onClick={onOpenGuide}>그동안 나 {josa(newStage.name, "이", "가")} 됐어 · 가이드 보기 ›</button>
          ) : ask.kind === "plain" ? (
            // 처음 며칠은 "왜 매일 누르는지"를 말해 준다(11/8 첫 화면 한 문장) — 5번 넘게 한 뒤엔 짧게
            <span className="summary-more">{restHint(dog.id) || (daysInRange(dog.id, "0000", "9999") < 5 ? "매일 남기면 병원 갈 때 한 장으로 정리돼" : "평소와 같으면 한 번만 누르면 끝이야")}</span>
          ) : null}
    </>
  ) : null;
  return (
    <>
      {date && (
        <span className="summary dc-ask">
          <span className="summary-open pop-in" key={ask?.text || date}>
            <span className="summary-role">{ask?.kind === "sick" ? (ask.stage === 7 ? "일주일 정리" : "먼저 물어볼게") : xmasDay() ? "메리 크리스마스! 🎄" : "하루 체크"} · {dog.name}</span>
            {isYesterday ? "어제는 기록이 없어! 어제 어땠어?" : ask.text}
          </span>
          {ask?.from && (
            <span className="dc-from">
              {ask.from.slice(0, 3).map((f) => {
                const item = ITEMS.find((i) => i.id === f.itemId);
                return <span key={f.id + f.itemId} className="dc-from-row"><Ico name={item.ico} size={18} /> {item.label} {f.label} · {timeLabel(f.time)}</span>;
              })}
            </span>
          )}
          {band ? createPortal(<>{choices}</>, band) : choices}
        </span>
      )}
      {sheet && <DiffSheet dog={dog} date={sheet.date} initial={sheet.saved ? sheet.initial : getDay(dog.id, sheet.date)?.picks || sheet.initial} noRec={sheet.noRec} startSaved={sheet.saved} onClose={() => (setSheet(null), onChange?.())} onSaved={() => mark(sheet.date)} />}
    </>
  );
}

const timeLabel = (hm) => { const h = Number(hm.slice(0, 2)); return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${hm.slice(3) === "00" ? "" : ` ${Number(hm.slice(3))}분`}`; };

// 외출에서 돌아와 [왔어]를 누르면: 오늘 체크를 아직 안 했으면 바로 묻는다(사용자 요청 11/7). 이상 없으면 한 번, 있으면 고르기
export function BackCheckSheet({ dog, alone, onClose }) {
  const today = todayKey();
  const [diff, setDiff] = useState(false);
  const day = getDay(dog.id, today); // 이미 체크했으면 결과를 보여 주고 고칠 수 있게(사용자 요청 11/7 — [왔어]는 늘 하루 체크로)
  const done = () => (trackAct("check"), markCheckedIn(dog.id), syncPushAlarms(), onClose());
  if (diff) return <DiffSheet dog={dog} date={today} initial={day?.picks} onClose={onClose} onSaved={() => (trackAct("check"), markCheckedIn(dog.id), syncPushAlarms())} />;
  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet" role="dialog" aria-label="다녀와서 체크">
        <div className="es-top">
          <button type="button" className="es-x" aria-label="닫기" onClick={onClose}>✕</button>
          <div className="es-title">다녀오셨어요! {dog.name} 괜찮아요?</div>
          <span style={{ width: 36 }} />
        </div>
        <div className="es-scroll" style={{ padding: "4px 16px 20px" }}>
          {alone && <p className="subtle" style={{ margin: "0 0 12px" }}>오늘 혼자 {alone} 있었어요. 밥·물·배변 자리를 한 번 봐 주세요.</p>}
          {day && day.status !== "unknown" && (
            <div className="dc-row" style={{ margin: "0 0 12px" }}>
              <Ico name="check" size={18} className="cat-ico tone-teal" />
              <span><b>오늘 하루 체크</b> · {day.status === "usual" ? "평소와 같았어요" : Object.entries(day.picks).map(([id, l]) => `${ITEMS.find((i) => i.id === id).label} ${l}`).join(", ")}. 달라진 게 있으면 다시 골라요.</span>
            </div>
          )}
          <div className="dc-btns">
            <button type="button" className="dc-usual" onClick={() => (day?.status === "diff" ? onClose() : (saveUsual(dog.id, today), done()))}><Ico name="check" size={18} /> {day?.status === "diff" ? "그대로 둘게요" : "평소와 같아요"}</button>
            <button type="button" className="dc-diff" onClick={() => setDiff(true)}>다른 게 있었어요</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// 오늘 요약 말풍선에 붙일 줄: 오늘 체크 결과와 며칠째 다른 항목
export function dailySummaryLines(dogId, today = todayKey()) {
  const d = getDay(dogId, today);
  if (!d || d.status === "unknown") return []; // '기억 안 나요'엔 picks가 없다
  // "이번 달 N일째"는 케어 탭 하루 체크 카드(components/StampCard)가 그림으로 보여 준다(12/2)
  const lines = [["check", "teal", d.status === "usual" ? "오늘은 평소와 같았어" : `오늘 다른 점: ${Object.entries(d.picks).map(([id, l]) => `${ITEMS.find((i) => i.id === id).label} ${l}`).join(", ")}`]];
  void daysThisMonth;
  for (const r of runsOf(dogId, today).filter((x) => !["meal", "stool"].includes(x.item.id))) lines.push(["alert", "rose", `${r.item.label} 평소와 다른 날 ${r.days}일째 · 병원용 기록에 모여 있어`]);
  return lines;
}

function RedBox() {
  return (
    <div className="info-emergency" role="alert" style={{ marginTop: 10 }}>
      <div className="info-emergency-title"><Ico name="alert" size={18} /> 동물병원에 바로 연락해 보세요</div>
      <div>고른 것 중에 바로 물어봐야 하는 모습이 있어요. 언제부터 어떤 모습인지 말하면 와야 할지 안내받을 수 있어요.</div>
      <div className="info-actions">
        {EMERGENCY.actions.map((a) => (
          <a key={a.url} className="btn-primary" href={a.url} target="_blank" rel="noopener">{a.label}</a>
        ))}
      </div>
    </div>
  );
}

// 다른 점 고르기: 항목을 누르면 그 항목의 선택지만 펼친다. 항목마다 하나씩
export function DiffSheet({ dog, date, initial, noRec, startSaved = false, onClose, onSaved }) {
  initial ||= {};
  const [picks, setPicks] = useState(initial);
  const [open, setOpen] = useState(() => Object.keys(initial));
  const [saved, setSaved] = useState(startSaved); // startSaved: 말풍선의 [또 남겼어]로 이미 저장한 뒤 병원 안내만 보여 줄 때
  const [error, setError] = useState("");
  const [free, setFree] = useState(() => isFree(FREE_ITEM, initial[FREE_ITEM])); // 그 밖에 · 직접 적기 칸이 열렸나
  const toggleItem = (id) => (open.includes(id) ? (id === FREE_ITEM && setFree(false), setOpen(open.filter((x) => x !== id)), setPicks(({ [id]: _, ...rest }) => rest)) : setOpen([...open, id]));
  const sig = signalsOf(picks);

  function save() {
    if (free && !String(picks[FREE_ITEM] || "").trim()) return setError("그 밖에 무엇이 있었는지 적어 주세요.");
    try {
      saveDiff(dog.id, date, free ? { ...picks, [FREE_ITEM]: picks[FREE_ITEM].trim() } : picks, { noRec });
    } catch (e) {
      return setError(e.message);
    }
    // 같은 강아지를 공유하는 가족 폰에 한 줄(다른 게 있는 날만, 11/12 비동거 보호자용)
    alertFamily(dog, `오늘 다른 점: ${Object.entries(picks).map(([id, l]) => `${ITEMS.find((i) => i.id === id)?.label} ${l}`).join(", ")}`);
    onSaved();
    if (!sig.red.length && !sig.warn.length) return onClose();
    setSaved(true);
  }

  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet" role="dialog" aria-label="평소와 다른 점">
        <div className="es-top">
          <button type="button" className="es-x" aria-label="닫기" onClick={onClose}>✕</button>
          <div className="es-title">{date === todayKey() ? "오늘" : `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`} 무엇이 달랐어요?</div>
          <span style={{ width: 36 }} />
        </div>
        <div className="es-scroll" style={{ padding: "4px 16px 18px" }}>
          {saved ? (
            <>
              <div style={{ fontSize: 17, fontWeight: 700, margin: "6px 0 10px" }}>기록했어요</div>
              {sig.red.length > 0 && <RedBox />}
              {sig.warn.map((w) => (
                <p key={w.label} className="dc-warn"><b>{w.item.label} {w.label}</b> · {w.warn}</p>
              ))}
              <p className="faint" style={{ fontSize: 13 }}>멍케어는 진단하지 않아요. 걱정되면 동물병원에 물어보세요.</p>
              <button type="button" className="btn-primary" onClick={onClose}>닫기</button>
            </>
          ) : (
            <>
              <p className="subtle" style={{ margin: "0 0 8px" }}>달랐던 것만 눌러요. 안 누른 건 평소와 같았던 걸로 봐요.</p>
              <UsualNote dog={dog} />
              <div className="chip-wrap" style={{ marginBottom: 6 }}>
                {ITEMS.map((i) => (
                  <button key={i.id} type="button" className={`seg${open.includes(i.id) ? " on" : ""}`} aria-pressed={open.includes(i.id)} onClick={() => toggleItem(i.id)}>
                    <Ico name={i.ico} size={15} /> {i.label}
                  </button>
                ))}
              </div>
              {ITEMS.filter((i) => open.includes(i.id)).map((i) => (
                <div key={i.id} className="ci-q">
                  <div className="xs-label">{i.label}</div>
                  <div className="chip-wrap">
                    {i.options.filter((o) => !o.hidden).map((o) => {
                      const on = picks[i.id] === o.label;
                      return (
                        <button key={o.label} type="button" className={`seg${on ? " on" : ""}${o.red ? " red" : ""}`} aria-pressed={on} onClick={() => (i.id === FREE_ITEM && setFree(false), setPicks((p) => ({ ...p, [i.id]: on ? undefined : o.label })))}>
                          {o.label}
                        </button>
                      );
                    })}
                    {i.id === FREE_ITEM && (
                      <button type="button" className={`seg${free ? " on" : ""}`} aria-pressed={free} onClick={() => (setFree(!free), setPicks((p) => ({ ...p, [i.id]: undefined })))}>
                        <Ico name="pencil" size={13} /> 직접 적기
                      </button>
                    )}
                  </div>
                  {i.id === FREE_ITEM && free && (
                    <input className="qa-note dc-free" value={picks[i.id] || ""} maxLength={40} autoFocus placeholder="예: 패드를 뜯어 먹음" aria-label="그 밖에 직접 적기"
                      onChange={(e) => setPicks((p) => ({ ...p, [i.id]: e.target.value }))} />
                  )}
                </div>
              ))}
              {error && <p className="error-text">{error}</p>}
              <button type="button" className="btn-primary" style={{ marginTop: 8 }} onClick={save}>기록하기</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// 평소 모습: 한 번 적어 두면 "다른 점"을 고를 때 옆에 보이고, 병원용 기록 기본 정보에 들어간다(ZOE의 '평소 나' 방식)
export function UsualNote({ dog, startEditing = false, onSaved }) {
  const [text, setText] = useState(dog.usual || "");
  const [editing, setEditing] = useState(startEditing);
  if (!editing)
    return (
      <div className="dc-usual-note">
        {dog.usual ? <span><b>{dog.name} 평소</b> · {text}</span> : <span className="faint">평소 모습을 적어 두면 비교하기 쉬워요</span>}
        <button type="button" className="link-btn" style={{ margin: 0, flexShrink: 0 }} onClick={() => setEditing(true)}>{dog.usual ? "고치기" : "적어 두기"}</button>
      </div>
    );
  return (
    <div className="dc-usual-note col">
      <textarea rows={2} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="예: 하루 두 번 다 먹음, 변은 하루 2번 단단함, 산책 30분" aria-label="평소 모습" />
      <button type="button" className="btn-ghost small" onClick={() => (saveDog({ ...dog, usual: text.trim() }), (dog.usual = text.trim()), setEditing(false), onSaved?.())}>저장</button>
    </div>
  );
}

import { useState } from "react";
import { useHelpTip } from "./HelpTip";
import { createPortal } from "react-dom";
import MonthGrid from "./MonthGrid";
import { EVENT_KINDS, REPEATS, ALARMS, kindOf, saveEvent, removeEvent, skipOccurrence, endSeriesBefore } from "../services/calendarEvents";
import { isVisitEvent, eventTitle } from "../services/vetVisits";
import { todayKey } from "../utils/date";
import Ico from "./Ico";
import { downloadIcs } from "../services/ics";
import { syncPushAlarms } from "../services/notifications";

const WEEK = "일월화수목금토";
export const dateLabel = (key) => {
  const d = new Date(`${key}T00:00:00`);
  return `${d.getMonth() + 1}월 ${d.getDate()}일(${WEEK[d.getDay()]})`;
};
export const timeLabel = (t) => {
  if (!t) return "종일";
  const [h, m] = t.split(":").map(Number);
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(m).padStart(2, "0")}`;
};

// 일정 추가·고치기 시트 — 무엇을 → 언제 → 알림 카드를 쌓아 두고 한 번에 하나만 펼친다. 접힌 카드엔 고른 내용 요약.
// initial: { start, event?, date? } (event가 있으면 고치기. date = 누른 회차 — 반복 일정은 그 날짜로 열고 "이번만/이후 모두"를 묻는다)
const dayDiff = (a, b) => Math.round((new Date(`${a}T00:00:00`) - new Date(`${b}T00:00:00`)) / 86400000);
const keyPlus = (key, n) => {
  const d = new Date(`${key}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// onRecordVisit: 지난 병원 일정이면 "진료 내용 기록하기"(병원 진료 기록을 이 날짜·제목으로 채워 연다). 이미 그날 기록이 있으면 안 준다
export default function EventSheet({ dog, initial, onClose, onSaved, onRecordVisit, onOpenDoc }) {
  const [alarmTip, alarmHelp] = useHelpTip("미리 알림", "알림 권한이 꺼져 있어도 일정은 저장돼요. 반복 일정은 매번 다음 회차에 맞춰 알려 드려요.");
  const ev = initial.event || {};
  const occ = initial.date || initial.start; // 누른 회차 날짜
  const [scopeAsk, setScopeAsk] = useState(null); // 반복 일정: "save" | "remove" — 범위를 고르는 중
  const [open, setOpen] = useState(ev.id ? "" : "what");
  const [kind, setKind] = useState(ev.kind || "");
  const [title, setTitle] = useState(ev.title || "");
  const [memo, setMemo] = useState(ev.memo || "");
  const [start, setStart] = useState(occ);
  const [end, setEnd] = useState(ev.endDate || "");
  const [time, setTime] = useState(ev.time || "");
  const [repeat, setRepeat] = useState(ev.repeat || "");
  const [alarm, setAlarm] = useState(ev.alarm || "");
  const [month, setMonth] = useState(() => new Date(`${occ}T00:00:00`));
  const [error, setError] = useState("");

  const k = kindOf({ kind });
  // 하루: 누른 날이 그 날. 며칠: 첫 탭 = 시작, 다음 탭(시작 이후) = 끝, 그다음 탭은 새로 시작.
  const [multi, setMulti] = useState(Boolean(ev.endDate));
  const [awaitEnd, setAwaitEnd] = useState(false); // 며칠: 시작일을 누른 뒤 끝나는 날을 기다리는 중
  function pickDate(key) {
    if (multi && awaitEnd && key > start) {
      setEnd(key);
      return setAwaitEnd(false);
    }
    setStart(key);
    setEnd("");
    setAwaitEnd(multi);
  }
  const inRange = (key) => (end && key >= start && key <= end ? (key === start ? "mg-range start" : key === end ? "mg-range end" : "mg-range mid") : "");
  const nights = end ? Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000) : 0;
  // 12/2 단계형(에어비앤비 검색처럼): 새 일정은 무엇을 → 언제 → 알림, 아래 주 단추 하나가 "다음 → 다음 → 저장". 고칠 땐 처음부터 "저장"
  const ORDER = ["what", "when", "alarm"];
  const VET_KINDS = ["vet", "recheck", "vaccine", "checkup"]; // 병원 가는 일정은 알림 기본값 "전날 저녁 8시"
  const [alarmTouched, setAlarmTouched] = useState(Boolean(ev.id));
  const isNew = !ev.id;
  const step = isNew ? ORDER.indexOf(open) : -1; // -1 = 다 접힘(또는 고치기)
  const lastStep = !isNew || open === "" || open === "alarm";
  const canNext = open === "what" ? Boolean(kind || title.trim()) : open === "when" ? !(multi && !end) : true; // 며칠짜리는 끝나는 날까지 골라야 다음
  const goNext = () => (setError(""), setOpen(ORDER[step + 1] || ""));

  const whenSummary = `${dateLabel(start)}${end ? ` ~ ${dateLabel(end)} (${nights}박)` : ""} · ${timeLabel(time)}${repeat ? ` · ${REPEATS.find((r) => r[0] === repeat)[1]}` : ""}`;
  const alarmSummary = ALARMS.find((a) => a[0] === alarm)[1];

  function save() {
    const t = title.trim() || k?.label || "";
    if (!t) {
      setOpen("what");
      return setError("무슨 일정인지 골라 주거나 적어 주세요.");
    }
    if (multi && !end) {
      setOpen("when");
      return setError("끝나는 날도 눌러 주세요.");
    }
    if (alarm === "before1h" && !time) {
      setOpen("alarm");
      return setError("'1시간 전' 알림은 시간을 정해야 쓸 수 있어요.");
    }
    if (ev.id && ev.repeat) return setScopeAsk("save"); // 범위를 고르는 패널에서 이어서 저장
    commitSave("all");
  }

  // scope: "all"(전체) | "this"(이번 회차만) | "after"(이 회차부터)
  function commitSave(scope) {
    const t = title.trim() || k?.label || "";
    const fields = { title: t, kind, color: k?.color || ev.color, time, endDate: multi ? end : "", repeat: multi ? "" : repeat, memo: memo.trim(), alarm };
    try {
      if (scope === "this") {
        skipOccurrence(dog.id, initial.start, ev.id, occ);
        saveEvent(dog.id, start, { ...fields, repeat: "" });
      } else if (scope === "after" && occ > initial.start) {
        endSeriesBefore(dog.id, initial.start, ev.id, occ);
        saveEvent(dog.id, start, fields);
      } else {
        // 전체: 누른 회차에서 날짜를 옮긴 만큼 반복의 시작일도 옮긴다(앞 회차들이 사라지지 않게)
        const seriesStart = ev.id && ev.repeat ? keyPlus(initial.start, dayDiff(start, occ)) : start;
        saveEvent(dog.id, seriesStart, { id: ev.id, ...fields });
      }
      syncPushAlarms();
      onSaved(start);
    } catch (err) {
      setScopeAsk(null);
      setError(err.message);
    }
  }

  function remove() {
    if (ev.repeat) return setScopeAsk("remove");
    if (!confirm("이 일정을 지울까요?")) return;
    commitRemove("all");
  }
  function commitRemove(scope) {
    if (scope === "this") skipOccurrence(dog.id, initial.start, ev.id, occ);
    else if (scope === "after") endSeriesBefore(dog.id, initial.start, ev.id, occ);
    else removeEvent(dog.id, initial.start, ev.id);
    syncPushAlarms();
    onSaved(occ);
  }

  // 컴포넌트가 아니라 그리는 함수 — 안에 있는 입력칸이 글자마다 새로 만들어져 포커스를 잃지 않게
  const CLEAR = {
    what: () => (setKind(""), setTitle(""), setMemo("")),
    when: () => (setStart(occ), setEnd(""), setMulti(false), setAwaitEnd(false), setTime(""), setRepeat("")),
    alarm: () => (setAlarm(""), setAlarmTouched(true)),
  };
  const filled = { what: Boolean(kind || title.trim()), when: start !== occ || Boolean(time || repeat || end), alarm: Boolean(alarm) };
  const section = (id, label, summary, children) => (
    <div className={`es-card${open === id ? " open" : ""}`}>
      <div className="es-card-headrow">
        <button type="button" className="es-card-head" aria-expanded={open === id} onClick={() => (setError(""), setOpen(open === id ? "" : id))}>
          <span className="es-card-label">{label}</span>
          {open !== id && <span className="es-card-sum">{summary}</span>}
        </button>
        {open !== id && filled[id] && <button type="button" className="es-clear" aria-label={`${label} 지우기`} onClick={CLEAR[id]}>✕</button>}
      </div>
      {open === id && <div className="es-card-body" key={id}>{children}</div>}
    </div>
  );

  return createPortal(
    <div className="es-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="es-sheet" role="dialog" aria-label={ev.id ? "일정 고치기" : "일정 추가"}>
        <div className="es-top">
          <button type="button" className="es-x" aria-label="닫기" onClick={onClose}>✕</button>
          <div className="es-title">{ev.id ? "일정 고치기" : "일정 추가"}</div>
          <span style={{ width: 36 }} />
        </div>

        <div className="es-scroll">
          {/* 다녀왔으면 곧바로 진료 정리(영수증 사진) — 제안 분석 11/7 */}
          {onOpenDoc && ev.id && isVisitEvent(ev) && occ <= todayKey() && (
            <button type="button" className="es-record-visit" onClick={onOpenDoc}>
              <Ico name="camera" size={16} /> 다녀왔어요 · 영수증 사진으로 정리하기 ›
            </button>
          )}
          {onRecordVisit && ev.id && isVisitEvent(ev) && occ <= todayKey() && (
            <button
              type="button"
              className="es-record-visit"
              onClick={() => onRecordVisit({ at: `${occ}T${ev.time || "10:00"}`, data: { reason: eventTitle(ev).replace(/^.*병원\s*/, "") || eventTitle(ev) } })}
            >
              <Ico name="note" size={16} /> 사진 없이 진료 내용 적기 ›
            </button>
          )}
          {ev.id && (
            <button type="button" className="es-record-visit" onClick={() => downloadIcs(ev, occ, dog?.name)}>
              <Ico name="calendar" size={16} /> 폰 달력에도 넣기 ›
            </button>
          )}
          {section("what", "무엇을", <><Ico name={k?.ico || "note"} size={15} /> {title.trim() || k?.label || "골라 주세요"}</>, <>
            <div className="es-big">어떤 일정인가요?</div>
            <div className="es-kinds">
              {EVENT_KINDS.map((x) => (
                <button key={x.id} type="button" className={`es-kind${kind === x.id ? " on" : ""}`} aria-pressed={kind === x.id} onClick={() => {
                    setKind(x.id);
                    if (!title.trim() || EVENT_KINDS.some((y) => y.label === title)) setTitle(x.label);
                    if (x.id === "stay" && !ev.id) (setMulti(true), setAwaitEnd(true));
                    if (!alarmTouched) setAlarm(VET_KINDS.includes(x.id) ? "eve" : "");
                    if (isNew && open === "what") setTimeout(() => setOpen("when"), 220); // 누른 게 보이게 잠깐 뒤 다음 칸(에어비앤비 여행지처럼)
                  }}>
                  <Ico name={x.ico} size={28} sticker />
                  <span className="es-kind-label">{x.label}</span>
                </button>
              ))}
            </div>
            <input className="es-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="제목 (예: 행복동물병원 재진)" maxLength={60} aria-label="일정 제목" />
            <textarea className="es-input" rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (예: 12시간 금식, 진료 수첩 챙기기)" maxLength={300} aria-label="메모" />
          </>)}

          {section("when", "언제", whenSummary, <>
            <div className="es-big">날짜를 골라 주세요</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              <button type="button" className={`seg${!multi ? " on" : ""}`} onClick={() => (setMulti(false), setEnd(""), setAwaitEnd(false))}>하루</button>
              <button type="button" className={`seg${multi ? " on" : ""}`} onClick={() => (setMulti(true), setRepeat(""), setAwaitEnd(!end))}>며칠 (호텔링·입원 등)</button>
            </div>
            {multi && <p className="faint" style={{ marginTop: 0 }}>{end ? "다시 누르면 새로 고를 수 있어요." : awaitEnd ? `${dateLabel(start)}부터 — 끝나는 날을 누르세요.` : "시작일을 누르고, 끝나는 날을 누르세요."}</p>}
            <MonthGrid monthDate={month} onMonthChange={setMonth} selectedDateKey={start} onSelect={pickDate} cellClass={inRange} />
            <div className="es-row">
              <span className="es-row-label">시간</span>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button type="button" className={`seg${!time ? " on" : ""}`} style={{ flex: "0 0 auto", padding: "8px 12px" }} onClick={() => setTime("")}>종일</button>
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="시간" className="es-time" />
              </div>
            </div>
            {!multi && (
              <div className="es-row">
                <span className="es-row-label">반복</span>
                <div className="chip-wrap">
                  {REPEATS.map(([id, label]) => (
                    <button key={id} type="button" className={`seg${repeat === id ? " on" : ""}`} onClick={() => setRepeat(id)}>{label}</button>
                  ))}
                </div>
              </div>
            )}
          </>)}

          {section("alarm", "알림", alarmSummary, <>
            <div className="es-big">미리 알려 드릴까요?{alarmTip}</div>
            {alarmHelp}
            <div className="es-list">
              {ALARMS.map(([id, label]) => (
                <button key={id} type="button" className={`es-option${alarm === id ? " on" : ""}`} aria-pressed={alarm === id} disabled={id === "before1h" && !time} onClick={() => (setAlarm(id), setAlarmTouched(true))}>
                  {label}
                  {id === "before1h" && !time && <span className="faint"> (시간을 정하면 쓸 수 있어요)</span>}
                  {alarm === id && <span aria-hidden="true">✓</span>}
                </button>
              ))}
            </div>
          </>)}
          {error && <p className="error-text" role="alert" style={{ padding: "0 4px" }}>{error}</p>}
        </div>

        {scopeAsk && (
          <div className="es-scope" role="alertdialog" aria-label="반복 일정 범위">
            <div className="es-big" style={{ marginBottom: 4 }}>{scopeAsk === "save" ? "반복 일정을 어떻게 바꿀까요?" : "반복 일정을 어떻게 지울까요?"}</div>
            <p className="faint" style={{ margin: "0 0 10px" }}>{dateLabel(occ)} 회차를 골랐어요.</p>
            <button type="button" className="btn-ghost" onClick={() => (scopeAsk === "save" ? commitSave("this") : commitRemove("this"))}>이번 일정만</button>
            <button type="button" className="btn-ghost" onClick={() => (scopeAsk === "save" ? commitSave("after") : commitRemove("after"))}>
              {occ > initial.start ? "이 일정과 이후 모두" : "모든 반복 일정"}
            </button>
            <button type="button" className="link-btn" style={{ alignSelf: "center" }} onClick={() => setScopeAsk(null)}>취소</button>
          </div>
        )}

        {isNew && lastStep && (kind || title.trim()) && (
          <p className="es-confirm" aria-live="polite"><b>{dateLabel(start)}{end ? ` ~ ${dateLabel(end)}` : ""}{time ? ` ${timeLabel(time)}` : ""} · {title.trim() || k?.label}</b>{alarm ? ` · ${alarmSummary}에 알려 드려요` : ""}</p>
        )}
        <div className="es-foot">
          {ev.id ? (
            <button type="button" className="link-btn" style={{ color: "var(--danger)", margin: 0 }} onClick={remove}>삭제</button>
          ) : (
            <button type="button" className="link-btn" style={{ margin: 0 }} onClick={() => (setKind(""), setTitle(""), setMemo(""), setEnd(""), setMulti(false), setTime(""), setRepeat(""), setAlarm(""), setAlarmTouched(false), setError(""), setOpen("what"))}>다시 적기</button>
          )}
          {lastStep
            ? <button type="button" className="btn-primary es-save" onClick={save}>저장</button>
            : <button type="button" className="btn-primary es-save" disabled={!canNext} onClick={goNext}>다음</button>}
        </div>
      </div>
    </div>,
    document.body
  );
}

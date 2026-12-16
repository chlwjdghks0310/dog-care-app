import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { toast, toastLater } from "../services/toast";
import RecordsBrowser from "../components/RecordsBrowser";
import { getTimeline } from "../services/records";
import { useHelpTip } from "../components/HelpTip";
import { getProgress as getPuppyProgress, setHidden as setPuppyHidden } from "../services/puppy100";
import { timeLabel } from "../components/EventSheet";
import { createPortal } from "react-dom";
import Onboarding, { ONB_V2_OPEN } from "./Onboarding";
import { calculateAge, formatAge } from "../utils/age";
import { formatKoreanDate, toDateKey, todayKey, addDays } from "../utils/date";
import { addWeightRecord, getLatestWeightRecord } from "../services/weightLog";
import { isDark, setDark, COLOR_THEMES, XMAS_THEMES, xmasOn, xmasOwned, getColorTheme, setColorTheme, themeLabel } from "../services/themeSettings";
import { getPermission, isNotificationSupported, requestPermission, syncPushAlarms } from "../services/notifications";
import { getDogs, saveDog } from "../services/dogRepository";
import { backupJson, recordsCsv, shareFile } from "../services/exportData";
import CoverAdjust from "../components/CoverAdjust";
import { FramedPhoto, PhotoSourceSheet } from "../components/PhotoFrame";
import { getPhotos } from "../services/gallery";
import { togetherDays } from "../services/shareCard";
import { getMeds, getDosesForDate, isEnded } from "../services/medications";
import { getOccurrences } from "../services/calendarEvents";
import { isVisitEvent } from "../services/vetVisits";
import { josa } from "../utils/text";
import { isNative } from "../services/native";
import { celebrateOn, setCelebrateOn } from "../services/celebration";
import { streakHidden, setStreakHidden } from "../services/stamps";
import { BILLING_OPEN, iphoneOpen } from "../services/billing";
import { TYPES, getRecords, getVitalEntries, vitalDaily, filterTimeline, groupVitalDays, summarize, md } from "../services/records";
import { readJSON, writeJSON } from "../services/storage";
import { VITALS, DEFAULT_PINS, fmtValue, outOfRange, tileState } from "../data/vitals";
import AccountCard, { confirmDeleteAccount, useSyncStatus } from "../components/AccountCard";
import { APP_VERSION } from "../services/beta";
import PrivacyPolicy from "../components/PrivacyPolicy";
import Terms from "../components/Terms";
import { AIConsentCard } from "../components/AIConsent";
import { hasAIConsent } from "../services/aiConsent";
import FamilyShare, { FamilyBadge } from "../components/FamilyShare";
import { useSwipeClose } from "../components/SwipeBack";
import Ico from "../components/Ico";
import Help from "./Help";
import Contact from "./Contact";
import Feedback from "./Feedback";
import DogRegister from "./DogRegister";
import Character from "./Character";
import Plus from "./Plus";
import { characterOutputs } from "../services/character";
import { RingStat, GrowthRuler } from "../components/Pieces";
import { getSyncStatus, onSyncStatus } from "../services/sync";
import { isTrackingOff, setTrackingOff, trackAct } from "../services/analytics";
import { supabase } from "../services/supabase";
const StatsDashboard = lazy(() => import("../components/StatsDashboard"));
import { leavePet, myRole } from "../services/sync/family";
import { getRoom, setRoom, eventOn, ground2 } from "../services/room";

const GENDER_LABEL = { male: "남자 ♂", female: "여자 ♀" }; // 등록 화면과 같은 말·순서

function Row({ label, value }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
      <span className="subtle">{label}</span>
      <span>{value}</span>
    </div>
  );
}

// 로그인 중이면 삭제가 서버 백업(과 다른 폰)에도 반영된다는 걸 미리 알린다
const backupNote = () => (getSyncStatus().user ? "\n\n로그인 중이라 백업된 기록과 다른 폰(같은 계정·가족 공유 중인 가족)에서도 사라져요." : "");
// 로그인 중이면 강아지마다 내 역할을 확인한다 — 가족으로 들어온 강아지는 "삭제" 대신 "나가기"(다른 가족의 기록은 그대로)
const roleOf = (id) => (getSyncStatus().user ? myRole(id).catch(() => "unknown") : null); // unknown = 로그인했는데 확인 실패(오프라인 등)

export default function Profile({ dog, onOpenMain, onQuickAdd, onOpenGallery, onOpenVet, onOpenReport, onOpenMonth, onOpenVital, onOpenRecords, onNewRecord, onOpenWeight, onOpenMeds, onOpenCalendar, onOpenGuide, onUpdateDog, onDeleteCurrent, onDeleteAll, onDogRegistered }) {
  const age = calculateAge(dog.birthDate);
  const [dark, setDarkState] = useState(isDark);
  const [notifPermission, setNotifPermission] = useState(getPermission());
  const [editing, setEditing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const sync = useSyncStatus();
  // 운영자(analytics_admins)면 설정 맨 위 묶음에 "이용 통계" 행을 보여 준다(11/11: 푸터 작은 글자로만 있어서 못 찾음)
  const [admin, setAdmin] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [onbPreview, setOnbPreview] = useState(false); // 운영자: 첫날 화면 v2 미리 보기(12/5 사용자 — 저장 안 함)
  const [trackOff, setTrackOff] = useState(isTrackingOff);
  useEffect(() => {
    const check = (st) => (st.user && supabase ? supabase.rpc("is_analytics_admin").then(({ data }) => setAdmin(data === true)).catch(() => setAdmin(false)) : setAdmin(false));
    check(getSyncStatus());
    return onSyncStatus(check);
  }, []);
  const accountSub = !sync.enabled ? "" : sync.user ? `${sync.user.user_metadata?.name || sync.user.user_metadata?.full_name || sync.user.email || "로그인됨"} · ${sync.syncing ? "백업 중…" : sync.lastSyncedAt ? `마지막 백업 ${new Date(sync.lastSyncedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}` : "곧 백업"}` : "로그인 안 함 · 기록이 이 폰에만 있어요";
  useEffect(() => {
    const on = (e) => (setSettingsSub(e?.detail?.sub || null), setSettingsOpen(true)); // 오늘 화면 말풍선 → 설정(백업·로그인 / 가족 공유)으로(11/11~12)
    window.addEventListener("dogcare-open-settings", on);
    return () => window.removeEventListener("dogcare-open-settings", on);
  }, []);
  // 설정 위에 겹쳐 여는 화면(도움말·문의하기·강아지 등록) — 닫으면 아래 설정이 그대로 보인다
  const [settingsSub, setSettingsSub] = useState(null); // null | "help" | "contact" | "add-dog"
  useEffect(() => { if (settingsSub === "plus" || settingsSub === "character") trackAct(settingsSub); }, [settingsSub]);
  const subSwipeClose = useSwipeClose(() => setSettingsSub(null));
  const swipeClose = useSwipeClose(() => setSettingsOpen(false));
  const [editForm, setEditForm] = useState(null);
  const [editError, setEditError] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);

  // 체중 관리의 가장 최근 기록이 프로필 체중과 다르면 프로필을 그 값으로 맞춘다
  useEffect(() => {
    const latest = getLatestWeightRecord(dog.id);
    if (latest && latest.weightKg !== dog.weight) onUpdateDog?.(saveDog({ ...dog, weight: latest.weightKg }));
  }, [dog, onUpdateDog]);

  function startEdit() {
    setEditForm({
      ...Object.fromEntries(EDIT_FIELDS.map(([k]) => [k, dog[k] ?? ""])),
      weight: dog.weight ?? "",
      neutered: Boolean(dog.neutered),
      ageEstimated: Boolean(dog.ageEstimated),
    });
    setEditError("");
    setEditing(true);
  }

  function handleSaveEdit() {
    const name = editForm.name.trim();
    const today = todayKey();
    let weight = editForm.weight ? Number(editForm.weight) : null;
    const problem = !name
      ? "이름을 적어 주세요."
      : !editForm.birthDate || editForm.birthDate > today
        ? "생년월일을 오늘 이전 날짜로 골라 주세요."
        : editForm.adoptionDate && editForm.adoptionDate > today
          ? "입양일을 오늘 이전 날짜로 골라 주세요."
          : weight != null && !(weight > 0 && weight < 120)
            ? "체중을 0.1~120kg 사이로 적어 주세요."
            : !editForm.breed.trim()
              ? "견종을 적어 주세요."
              : "";
    if (problem) return setEditError(problem);
    // 체중을 바꾸면 체중 관리에도 오늘 날짜·지금 시각으로 기록을 추가한다.
    // 프로필 체중은 항상 체중 관리의 가장 최근 기록과 같게 맞춘다.
    if (weight && weight !== dog.weight) {
      const now = new Date();
      addWeightRecord(dog.id, { weightKg: weight, measuredAt: `${toDateKey(now)}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:00`, note: "프로필에서 변경" });
      weight = getLatestWeightRecord(dog.id)?.weightKg ?? weight;
    }
    const updated = saveDog({
      ...dog,
      ...Object.fromEntries(EDIT_FIELDS.map(([k]) => [k, String(editForm[k] ?? "").trim()])),
      name,
      weight,
      neutered: editForm.neutered,
      ageEstimated: editForm.ageEstimated,
    });
    onUpdateDog?.(updated);
    setEditing(false);
    toast("프로필을 저장했어요");
  }

  async function handleEnableNotifications() {
    const result = await requestPermission();
    setNotifPermission(result);
    // 한 번 거절하면 앱에서 다시 물을 수 없다 — 눌러도 아무 일 없던 문제
    if (result === "denied") window.alert("알림이 꺼져 있어요. 아이폰 설정 → 알림 → 멍케어에서 알림을 켜 주세요.");
    if (result === "granted") syncPushAlarms(); // 권한을 켜면 앱이 꺼져 있어도 오는 푸시까지 바로 연결
  }

  async function handleDeleteCurrent() {
    const role = await roleOf(dog.id);
    // 11/11 점검 #6: 가족 폰이 오프라인에서 지우면 다음 동기화 때 보호자 강아지까지 지워지던 것 → 역할을 모르면 멈춘다
    if (role === "unknown") return window.alert("가족 공유 상태를 확인하지 못했어요. 인터넷에 연결된 뒤 다시 시도해 주세요.");
    if (role === "family") {
      if (!window.confirm(`${josa(dog.name, "은", "는")} 가족이 공유한 강아지예요. 이 폰에서 빼고 가족 공유에서 나갈까요? 다른 가족의 기록은 그대로 남아요.`)) return;
      // 서버에서 먼저 빠진다 → 맞추기가 이 폰의 사본만 지우고, 화면은 dogcare-synced로 바뀐다
      return leavePet(dog.id).catch((err) => window.alert(err.message));
    }
    if (window.confirm(`${dog.name}의 정보를 삭제할까요? 체중 기록·일정 등 이 강아지 데이터가 모두 사라져요.${backupNote()}`)) {
      onDeleteCurrent?.();
    }
  }

  async function handleDeleteAll() {
    if (!window.confirm(`등록된 강아지를 전부 삭제할까요? 모든 강아지의 데이터가 사라지고 등록 화면으로 돌아가요.${backupNote()}\n가족이 공유한 강아지는 삭제하지 않고 가족 공유에서만 나가요.`)) return;
    try {
      for (const d of getDogs()) if ((await roleOf(d.id)) === "family") await leavePet(d.id);
    } catch (err) {
      return window.alert(err.message);
    }
    onDeleteAll?.();
  }

  const [photoSheet, setPhotoSheet] = useState(false); // 프로필 사진 바꾸기(갤러리/보관함)
  const [adjusting, setAdjusting] = useState(false); // 대표 사진 맞추기 창


  return (
    <div className="screen">
      {/* 위쪽: 사용자가 고른 틀(하트·동그라미…)에 넣은 프로필 사진 + 갤러리 버튼(11/7). 사진 바꾸기는 프로필 편집에서 */}
      <div className={`pf-hero${dog.photo ? "" : " empty"}`}>
        {dog.photo ? (
          <FramedPhoto src={dog.photo} pos={dog.coverPos} frame={dog.frame} size={210} alt={`${dog.name} 사진`} />
        ) : (
          <button type="button" className="pf-hero-add" onClick={() => setPhotoSheet(true)}>
            <FramedPhoto frame={dog.frame} size={150} />
            <span><Ico name="imagePlus" size={16} /> 프로필 사진 넣기</span>
          </button>
        )}
        <button type="button" className="btn-ghost settings-btn pf-menu" aria-label="설정 열기" onClick={() => setSettingsOpen(true)}>
          <Ico name="menu" size={22} />
        </button>
        <button type="button" className="pf-gal-btn" aria-label={`${dog.name} 성장 추억 열기`} onClick={onOpenGallery}>
          <Ico name="image" size={18} /> 성장 추억
        </button>
      </div>
      <div className="card pf-namecard" style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
              <div className="h1" style={{ margin: 0 }}>{dog.name}</div>
              {togetherDays(dog) > 0 && <span className="faint" style={{ fontSize: 13 }}>{dog.adoptionDate ? "함께한 지" : "태어난 지"} {togetherDays(dog)}일</span>}
            </div>
            <div className="dog-chips">
              <span className="chip">{formatAge(age)}</span>
              {dog.breed && <span className="chip quiet">{dog.breed}</span>}
              {dog.weight ? <span className="chip quiet">{dog.weight}kg</span> : null}
              {dog.neutered && <span className="chip quiet">중성화</span>}
            </div>
            {/* 11/18 그림화: 함께한 날을 다음 기념일(100일·1년·생일)까지 차는 자로 */}
            {togetherDays(dog) > 0 && <div style={{ margin: "8px 0 2px" }}><GrowthRuler days={togetherDays(dog)} startLabel={dog.adoptionDate ? `입양 ${md(dog.adoptionDate)}` : `태어난 날`} /></div>}
            <FamilyBadge dogId={dog.id} onOpen={() => (setSettingsOpen(true), setSettingsSub("family"))} />
          </div>

          {isNotificationSupported() && notifPermission !== "granted" && (
            <button className="btn-ghost" style={{ padding: "6px 10px", fontSize: 12 }} onClick={handleEnableNotifications} aria-label="알림 켜기">
              <Ico name="bell" size={26} />{/* 11/14: 스티커라 선 아이콘보다 작아 보여 키움(사용자) */}
            </button>
          )}
          {isNotificationSupported() && notifPermission === "granted" && (
            <span className="faint" title="정해진 시간에 케어 알림을 보내드려요"><Ico name="bell" size={26} /></span>
          )}
        </div>
        <HealthLines dog={dog} onEdit={startEdit} />
        {infoOpen && (
          <div className="dog-info-rows">
            <Row label="생년월일" value={dog.birthDate ? `${formatKoreanDate(dog.birthDate)}${dog.ageEstimated ? " (추정)" : ""}` : ""} />
            <Row label="성별" value={GENDER_LABEL[dog.gender]} />
            <Row label="입양일" value={dog.adoptionDate ? formatKoreanDate(dog.adoptionDate) : ""} />
            {EDIT_FIELDS.filter(([k]) => !["name", "birthDate", "gender", "breed", "adoptionDate", "allergies"].includes(k)).map(([k, label]) => (
              <Row key={k} label={label} value={dog[k]} />
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button type="button" className="btn-ghost small" style={{ flex: 1 }} aria-expanded={infoOpen} onClick={() => setInfoOpen((v) => !v)}>
            {infoOpen ? "정보 접기 ▴" : "정보 전체 보기 ▾"}
          </button>
          <button type="button" className="btn-ghost small" style={{ flex: 1 }} onClick={startEdit}>
            프로필 편집
          </button>
        </div>
      </div>

      <UpcomingCard dog={dog} onOpenCalendar={onOpenCalendar} />

      <GalleryStrip dog={dog} onOpen={onOpenGallery} />
      <VitalsCard dog={dog} onOpenVital={onOpenVital} onOpenWeight={onOpenWeight} onOpenMeds={onOpenMeds} />

      <HealthServices dog={dog} onOpenMeds={onOpenMeds} onOpenVet={onOpenVet} onOpenReport={onOpenReport} onOpenMonth={onOpenMonth} onOpenVital={onOpenVital} />


      {photoSheet && (
        <PhotoSourceSheet
          dog={dog}
          onClose={() => setPhotoSheet(false)}
          onPicked={(src) => (onUpdateDog?.(saveDog({ ...dog, photo: src, coverPos: null })), setPhotoSheet(false), setAdjusting(true))}
          onAdjust={dog.photo ? () => (setPhotoSheet(false), setAdjusting(true)) : undefined}
          onRemove={dog.photo ? () => window.confirm("프로필 사진을 지울까요? 갤러리 사진은 그대로 남아요.") && (onUpdateDog?.(saveDog({ ...dog, photo: null })), setPhotoSheet(false)) : undefined}
        />
      )}
      {adjusting && dog.photo && (
        <CoverAdjust
          src={dog.photo}
          pos={dog.coverPos}
          frame={dog.frame}
          onClose={() => setAdjusting(false)}
          onSave={(coverPos, frame) => (onUpdateDog?.(saveDog({ ...dog, coverPos, frame })), setAdjusting(false))}
        />
      )}
      {editing &&
        createPortal(
          <div className="settings-sheet" role="dialog" aria-label="프로필 편집" style={{ zIndex: 120 }}>
            <div className="settings-head">
              <div className="h1" style={{ margin: 0 }}>프로필 편집</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>취소</button>
                <button type="button" className="btn-primary" style={{ width: "auto", padding: "0 16px" }} onClick={handleSaveEdit}>저장</button>
              </div>
            </div>
            <div className="card">
            <div className="field" style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button type="button" className="pf-edit-photo" onClick={() => setPhotoSheet(true)} aria-label="프로필 사진 바꾸기">
                <FramedPhoto src={dog.photo} pos={dog.coverPos} frame={dog.frame} size={72} />
                <span className="pf-edit-badge"><Ico name="camera" size={13} /></span>
              </button>
              <span style={{ flex: 1 }} className="faint">사진을 누르면 바꾸거나 틀(하트·동그라미…)과 위치를 맞출 수 있어요.</span>
            </div>
            <div className="field">
              <label>이름</label>
              <input value={editForm.name} maxLength={20} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="field">
              <label>생년월일</label>
              <input type="date" max={todayKey()} value={editForm.birthDate} onChange={(e) => setEditForm((f) => ({ ...f, birthDate: e.target.value }))} />
              <label className="rec-check" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={editForm.ageEstimated} onChange={(e) => setEditForm((f) => ({ ...f, ageEstimated: e.target.checked }))} />
                정확하지 않은 추정 날짜예요
              </label>
            </div>
            <div className="field">
              <label>성별</label>
              <div style={{ display: "flex", gap: 6 }}>
                {Object.entries(GENDER_LABEL).map(([k, label]) => (
                  <button key={k} type="button" className={`seg${editForm.gender === k ? " on" : ""}`} onClick={() => setEditForm((f) => ({ ...f, gender: k }))}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>체중 (kg)</label>
              <input
                type="number"
                step="0.1"
                inputMode="decimal"
                value={editForm.weight}
                onChange={(e) => setEditForm((f) => ({ ...f, weight: e.target.value }))}
                placeholder="모르면 비워두세요"
              />
            </div>
            <div className="field">
              <label className="rec-check">
                <input type="checkbox" checked={editForm.neutered} onChange={(e) => setEditForm((f) => ({ ...f, neutered: e.target.checked }))} />
                중성화 완료
              </label>
            </div>
            {EDIT_FIELDS.filter(([k]) => !["name", "birthDate", "gender"].includes(k)).map(([k, label, placeholder, multi]) => (
              <div className="field" key={k}>
                <label>{label}</label>
                {k === "adoptionDate" ? (
                  <input type="date" max={todayKey()} value={editForm[k]} onChange={(e) => setEditForm((f) => ({ ...f, [k]: e.target.value }))} />
                ) : multi ? (
                  <textarea rows={2} maxLength={500} value={editForm[k]} placeholder={placeholder} onChange={(e) => setEditForm((f) => ({ ...f, [k]: e.target.value }))} />
                ) : (
                  <input value={editForm[k]} maxLength={100} placeholder={placeholder} onChange={(e) => setEditForm((f) => ({ ...f, [k]: e.target.value }))} />
                )}
              </div>
            ))}
            {editError && <p className="error-text" role="alert">{editError}</p>}
            <button className="btn-primary" onClick={handleSaveEdit}>저장</button>
            </div>
          </div>,
          document.body
        )}

      {/* 설정(☰): 가족 공유·강아지 등록·다크 모드·백업 로그인·도움말·문의하기·삭제 — 하단 탭 위까지 덮어야 해서 body에 띄운다 */}
      {settingsOpen &&
        createPortal(
          <div className="settings-sheet" role="dialog" aria-label="설정" {...swipeClose}>
            <div className="settings-head">
              <div className="h1" style={{ margin: 0 }}>설정</div>
              <button type="button" className="btn-ghost" onClick={() => (setSettingsSub(null), setSettingsOpen(false))}>닫기</button>
            </div>
            {/* 11/11 사용자 요청: 카드가 다 똑같아 안 읽힘 → 아이폰 설정처럼 묶음 제목 + 한 줄 행. 자세한 건 한 번 더 눌러 들어간다(계정·가족·테마·내보내기·AI) */}
            <SettingsGroup title="계정">
              <SettingsRow ico="lock" title="백업·로그인" sub={accountSub} badge={!sync.user ? "권장" : ""} onClick={() => setSettingsSub("account")} />
              <SettingsRow ico="users" title="가족 공유" sub={sync.user ? `초대 코드로 ${dog.name} 기록 함께 보기` : "로그인한 뒤 쓸 수 있어요"} onClick={() => setSettingsSub("family")} />
              {admin && <SettingsRow ico="chart" title="이용 통계" sub="운영자만 보여요 · 유입·로그인·다시 온 사람·의견" badge="운영자" onClick={() => setStatsOpen(true)} />}
              {admin && <SettingsRow ico="eye" title="이 기기는 통계에서 빼기" sub="내가 열고 쓰는 건 사용자 수에 안 들어가요(기기마다 따로 켜야 해요)" right={<input type="checkbox" role="switch" className="switch" checked={trackOff} onChange={(e) => (setTrackingOff(e.target.checked), setTrackOff(e.target.checked))} aria-label="이 기기는 통계에서 빼기" />} />}
            </SettingsGroup>
            {(admin || localStorage.getItem("dogcare-operator-v1") === "1") && (
              <SettingsGroup title="운영자 시험">
                <SettingsRow ico="house" title="첫날 화면 미리 보기" sub={`새 첫날 화면(방 안에서 묻기)${ONB_V2_OPEN ? " · 모두에게 열림" : " · 아직 나만"} — 끝까지 해도 강아지는 저장 안 돼요`} badge="운영자" onClick={() => setOnbPreview(true)} />
              </SettingsGroup>
            )}
            {onbPreview && createPortal(<div className="onb-preview"><Onboarding preview onRegistered={() => setOnbPreview(false)} /></div>, document.body)}
            {statsOpen && (
              <Suspense fallback={null}>
                <StatsDashboard onClose={() => setStatsOpen(false)} />
              </Suspense>
            )}
            <SettingsGroup title="우리 강아지">
              {getDogs().map((d) => (
                <SettingsRow key={d.id} ico={d.photo ? <img src={d.photo} alt="" /> : "dog"} title={d.name} sub={[d.breed, d.birthDate && formatAge(calculateAge(d.birthDate))].filter(Boolean).join(" · ") || "정보 없음"} right={d.id === dog.id ? <Ico name="check" size={20} style={{ color: "var(--accent-strong)" }} /> : null} onClick={() => d.id !== dog.id && onUpdateDog?.(d)} />
              ))}
              <SettingsRow ico="house" title={`${josa(dog.name, "은", "는")} 가족(본가) 집에 있어요`} sub="켜면 하루 체크 대신 가족 초대·소식 받기로 바뀌어요" right={<input type="checkbox" role="switch" className="switch" checked={dog.living === "family"} onChange={(e) => (onUpdateDog?.(saveDog({ ...dog, living: e.target.checked ? "family" : "together" })), toast(e.target.checked ? `${dog.name}는 가족 집에 있는 걸로 바꿨어요` : "함께 사는 걸로 바꿨어요", { ico: "house" }))} aria-label="가족 집에 있어요" />} />
              <SettingsRow ico="paw" title="새 강아지 등록하기" onClick={() => setSettingsSub("add-dog")} />
            </SettingsGroup>
            <SettingsGroup title="멍케어 플러스">
              <SettingsRow ico="star" title="멍케어 플러스" sub={BILLING_OPEN || (!isNative() && !iphoneOpen()) ? "아플 때 같이 판단 · 자세히 듣기 · 캐릭터" : "아플 때 같이 판단 · 자세히 듣기"} onClick={() => setSettingsSub("plus")} />
              {/* 11/18 사용자: 캐릭터도 유료라 플러스 묶음 아래에 */}
              {/* 12/1: 스토어 앱은 캐릭터를 만들 수 있을 때까지(결제 열림) 줄을 숨김 — 심사의 "곧 출시" 기능 줄이기. 이미 만든 캐릭터는 보임 */}
              {(BILLING_OPEN || !isNative() || characterOutputs(dog.id)) && <SettingsRow ico="video" title="우리 아이 캐릭터" sub={characterOutputs(dog.id) ? `${dog.name} 캐릭터가 홈 화면에 있어요` : "사진으로 만드는 움직이는 캐릭터"} badge={characterOutputs(dog.id) ? "" : "곧 출시"} onClick={() => setSettingsSub("character")} />}
            </SettingsGroup>
            <SettingsGroup title="화면">
              <SettingsRow ico="moon" title="다크 모드" sub="어두운 화면으로 눈이 덜 부셔요" right={<input type="checkbox" role="switch" className="switch" checked={dark} onChange={(e) => (setDark(e.target.checked), setDarkState(e.target.checked))} aria-label="다크 모드" />} />
              <SettingsRow ico="sun" title="배경 테마" sub={dark ? "다크 모드를 끄면 고를 수 있어요" : themeLabel(getColorTheme())} onClick={dark ? undefined : () => setSettingsSub("theme")} />
              <PuppyToggle dog={dog} />
              <RoomToggle dog={dog} />
              <StreakToggle />
              <CelebrateToggle />
            </SettingsGroup>
            <SettingsGroup title="기록">
              <SettingsRow ico="clipboard" title="기록 내보내기" sub="병원용 한 장 · 엑셀 표 · 전체 백업 파일" onClick={() => setSettingsSub("export")} />
            </SettingsGroup>
            <SettingsGroup title="멍케어">
              <SettingsRow ico="pencil" title="의견 보내기" sub="사소한 것도 좋아요" onClick={() => setSettingsSub("feedback")} />
              {/* 12/2 출시: 베타 방을 "멍케어 같이 만들기" 오픈채팅으로(사용자) */}
              <SettingsRow ico="chatHeart" title="같이 만들기 채팅방" sub="카카오 오픈채팅 · 불편한 점·바라는 기능 나누기" href="https://open.kakao.com/o/g4T7VAWi" />
              <SettingsRow ico="book" title="도움말" onClick={() => setSettingsSub("help")} />
              <SettingsRow ico="mail" title="문의하기" sub="보통 하루 안에 답해요" onClick={() => setSettingsSub("contact")} />
            </SettingsGroup>
            <LinksSection />
            <FooterLinks onAI={() => setSettingsSub("ai")} />
            <SettingsGroup title="삭제">
              <SettingsRow ico="trash" tone="danger" title="이 강아지 삭제" sub={`${dog.name} 기록이 이 폰에서 지워져요`} onClick={handleDeleteCurrent} />
              <SettingsRow ico="trash" tone="danger" title="전체 삭제" sub="모든 강아지를 지우고 다시 등록해요" onClick={handleDeleteAll} />
              {sync.user && <SettingsRow ico="trash" tone="danger" title="계정 삭제" sub="서버에 백업된 기록과 로그인 정보를 지워요" onClick={() => confirmDeleteAccount().catch((e) => window.alert(e.message))} />}
            </SettingsGroup>
          </div>,
          document.body
        )}
      {settingsOpen &&
        settingsSub &&
        createPortal(
          <div className="settings-sheet" role="dialog" aria-label={SUB_TITLES[settingsSub] || "설정"} style={{ zIndex: 110, padding: 0, display: "flex", flexDirection: "column" }} {...subSwipeClose}>
            {settingsSub === "help" && <Help onBack={() => setSettingsSub(null)} />}
            {["account", "family", "theme", "export", "ai", "character", "plus"].includes(settingsSub) && (
              <SettingsSub title={SUB_TITLES[settingsSub]} onBack={() => setSettingsSub(null)}>
                {settingsSub === "character" && <Character dog={dog} />}
                {settingsSub === "plus" && <Plus dog={dog} onOpenCharacter={() => setSettingsSub("character")} onOpenMonth={() => (setSettingsSub(null), onOpenMonth?.())} onOpenAccount={() => setSettingsSub("account")} onOpenAsk={() => (setSettingsSub(null), setSettingsOpen(false), onOpenMain?.())} />}
                {settingsSub === "account" && <AccountCard />}
                {settingsSub === "family" && <FamilyShare dog={dog} />}
                {settingsSub === "theme" && <ThemeCard dark={dark} defaultOpen />}
                {settingsSub === "export" && <ExportCard dog={dog} onOpenVet={() => (setSettingsSub(null), setSettingsOpen(false), onOpenVet())} />}
                {settingsSub === "ai" && <AIConsentCard />}
              </SettingsSub>
            )}
            {settingsSub === "feedback" && <Feedback onBack={() => setSettingsSub(null)} />}
            {settingsSub === "contact" && <Contact onBack={() => setSettingsSub(null)} />}
            {settingsSub === "add-dog" && (
              <DogRegister
                onCancel={() => setSettingsSub(null)}
                onRegistered={(newDog) => {
                  setSettingsSub(null);
                  setSettingsOpen(false); // 등록을 마치면 새 강아지 프로필로
                  onDogRegistered(newDog);
                }}
              />
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

// 프로필 편집 칸: [키, 이름, 예시, 여러 줄]. 이름·생년월일·견종·성별 말고는 모두 선택 — 나중에 채워도 된다.
const EDIT_FIELDS = [
  ["name", "이름"],
  ["birthDate", "생년월일"],
  ["gender", "성별"],
  ["breed", "견종", "예: 말티즈"],
  ["adoptionDate", "입양일"],
  ["food", "사료", "예: 로얄캐닌 미니 퍼피"],
  ["allergies", "알레르기", "예: 닭고기"],
  ["illnesses", "과거 질환·수술", "예: 2024년 슬개골 탈구 수술", true],
  ["vaccines", "예방접종·주요 건강 정보", "예: 종합백신 5차 완료, 심장사상충 매달", true],
  ["hospital", "다니는 동물병원", "예: 행복동물병원"],
  ["notes", "보호자 메모", "예: 낯선 사람을 무서워해요", true],
];


// 강아지 카드 안 건강 한 줄: 먹는 약·알레르기(없으면 적어 두라는 안내). 나머지(질환·병원 등)는 [정보 전체 보기]
function HealthLines({ dog, onEdit }) {
  const meds = [...new Set(getMeds(dog.id).filter((m) => !isEnded(m)).map((m) => m.name))].join(", ");
  const lines = [["pill", "teal", "먹는 약", meds], ["alert", "rose", "알레르기", dog.allergies]].filter(([, , , v]) => v);
  if (!lines.length)
    return (
      <p className="faint" style={{ margin: "10px 0 0" }}>
        알레르기를 적어 두면 여기에 보여요(먹는 약은 약 관리에 등록하면 보여요).{" "}
        <button type="button" className="link-btn" style={{ padding: 0 }} onClick={onEdit}>알레르기 적기</button>
      </p>
    );
  return (
    <div className="dog-health">
      {lines.map(([ico, tone, k, v]) => (
        <div key={k} className="dog-health-line">
          <Ico name={ico} size={15} className={`cat-ico tone-${tone}`} />
          <span className="faint">{k}</span>
          <span style={{ minWidth: 0 }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

// 월령별 가이드 입구 띠는 11/19에 뺌(오늘 말풍선·케어 탭에 이미 있어 세 번째 입구는 AI티만 더함)

function UpcomingCard({ dog, onOpenCalendar }) {
  const today = todayKey();
  const until = toDateKey(addDays(new Date(), 60));
  const seen = new Set(); // 반복 일정은 가장 가까운 회차만
  const items = getOccurrences(dog.id, today, until)
    .filter((o) => o.isStart && isVisitEvent(o.event) && !seen.has(o.event.id) && seen.add(o.event.id)) // 병원용 기록·일정표와 같은 기준(집에서 먹이는 약 일정은 빠짐)
    .map((o) => ({ date: o.date, title: o.event.title, time: o.event.time }))
    .slice(0, 3);
  const dday = (date) => Math.round((new Date(`${date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
  if (!items.length) return null; // 일정이 있을 때만 보인다
  return (
    <section className="section">
      <div className="rec-head">
        <div className="h2" style={{ margin: 0 }}>다가오는 병원·접종</div>
        <button type="button" className="link-btn" style={{ margin: 0 }} onClick={onOpenCalendar}>병원 ›</button>
      </div>
      {/* 날짜 칸(날짜 + 며칠 뒤)과 내용 칸(제목 + 시각)을 나눠, 긴 제목이 날짜 밑으로 흘러들지 않게(사용자 지적 11/9) */}
      {items.map((e, i) => (
        <div key={i} className="up-row">
          <span className="up-row-date"><b>{md(e.date)}</b><span>{dday(e.date) === 0 ? "오늘" : `${dday(e.date)}일 뒤`}</span></span>
          <span className="up-row-what">{e.title}{e.time && <span className="faint">{timeLabel(e.time)}</span>}</span>
        </div>
      ))}
    </section>
  );
}

// 건강 수치 칸(집사일기 '주요 수치' 참고) — 기본은 몸무게만, [편집]에서 켠 칸만 보인다(11/9: 기록이 있다고 저절로 다시 뜨지 않게).
// v1 → v2: 예전 기본(건식·물·산책·호흡·체온·투약)은 기록 탭과 겹쳐서 한 번 몸무게만으로 정리하고 안내를 띄운다.
const PINS_KEY = "dogcare-vital-pins-v2";
const OLD_PINS_KEY = "dogcare-vital-pins-v1";
function VitalsCard({ dog, onOpenVital, onOpenWeight, onOpenMeds }) {
  const [editingPins, setEditingPins] = useState(false);
  // 투약 칸("meds")도 같은 목록으로 켜고 끈다. 처음엔 켜져 있다
  const [pins, setPins] = useState(() => readJSON(PINS_KEY, {})[dog.id] || DEFAULT_PINS);
  const [tidied, setTidied] = useState(() => !readJSON(PINS_KEY, {})[dog.id] && Boolean(readJSON(OLD_PINS_KEY, {})[dog.id]));
  const today = todayKey();
  const tiles = VITALS.filter((v) => !v.old).map((v) => {
    const entries = getVitalEntries(dog.id, v.id);
    const daily = vitalDaily(entries, v.kind);
    const todayRow = daily.find((d) => d.date === today);
    const last = entries.at(-1);
    return { v, todayRow, last };
  });
  const shown = editingPins ? tiles : tiles.filter((t) => pins.includes(t.v.id));
  function savePins(next) {
    setPins(next);
    setTidied(false);
    writeJSON(PINS_KEY, { ...readJSON(PINS_KEY, {}), [dog.id]: next });
  }
  const togglePin = (id) => savePins(pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id]);
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="rec-head">
        <div className="h2" style={{ margin: 0 }}>건강 수치</div>
        <button type="button" className="link-btn" style={{ margin: 0, minWidth: 44 }} onClick={() => setEditingPins((e) => !e)}>{editingPins ? "완료" : "편집"}</button>
      </div>
      {tidied && !editingPins && (
        <p className="subtle" style={{ marginTop: -4 }}>
          식사·물·산책은 기록 탭에서 적으니, 여기는 몸무게만 남겼어요. 예전 기록은 그대로 있어요. 호흡수·체온처럼 따로 재는 수치는 [편집]에서 켜요.{" "}
          <button type="button" className="link-btn" style={{ margin: "4px 0 0", display: "block" }} onClick={() => savePins(pins)}>알겠어요</button>
        </p>
      )}
      {editingPins && <p className="faint" style={{ marginTop: -6 }}>늘 보일 수치를 고르세요. 밥·간식은 기록 탭의 식사에서 한 번에 적어요.</p>}
      <div className="vt-grid">
        {shown.map(({ v, todayRow, last }) => {
          const { value, sub, stale, never } = tileState(v, last, todayRow?.value, today);
          const flag = v.kind === "point" && last && !stale && outOfRange(v.id, last.value);
          const on = pins.includes(v.id);
          return (
            <button
              key={v.id}
              type="button"
              className={`vt-tile${editingPins ? (on ? " pinned" : " unpinned") : ""}`}
              aria-pressed={editingPins ? on : undefined}
              aria-label={`${v.label} ${value != null ? `${fmtValue(v.id, value)}${v.unit} ${sub}` : never ? "기록 없음" : `오늘 기록 없음, ${sub}`}`}
              onClick={() => (editingPins ? togglePin(v.id) : v.external ? onOpenWeight() : onOpenVital(v.id))}
            >
              <span className="vt-top">
                <Ico name={v.ico} size={16} className={`tone-${v.tone}`} sticker />
                <span className="vt-label">{v.label}</span>
                {editingPins && <span className="vt-check" aria-hidden="true">{on ? "✓" : ""}</span>}
              </span>
              {never ? (
                <span className="vt-empty">＋ 적기</span>
              ) : (
                <span className={`vt-value${stale ? " stale" : ""}`}>
                  {value != null ? fmtValue(v.id, value) : "—"}
                  {value != null && <span className="vt-unit">{v.unit}</span>}
                </span>
              )}
              {!never && <span className="vt-sub">{flag ? `참고 범위 밖 · ${sub}` : sub}</span>}{/* 11/18: 범위 밖은 글자만, 경고색 없음(판정처럼 보이지 않게) */}
            </button>
          );
        })}
        {(editingPins || pins.includes("meds")) && (
          <MedsTile dog={dog} today={today} onOpen={onOpenMeds} editing={editingPins} on={pins.includes("meds")} onToggle={() => togglePin("meds")} />
        )}
      </div>
    </div>
  );
}

// 투약 칸: 오늘 먹일 약을 몇 번 먹였는지. 누르면 약 관리(약 등록·복용 체크·기록)로. 체크리스트 대신 여기서 관리한다. [편집]에서 켜고 끌 수 있다
function MedsTile({ dog, today, onOpen, editing, on, onToggle }) {
  const doses = getDosesForDate(dog.id, today);
  const done = doses.filter((d) => d.status === "done").length;
  const toCheck = doses.filter((d) => d.status === "check").length;
  const hasMeds = getMeds(dog.id).some((m) => !isEnded(m, today));
  return (
    <button
      type="button"
      className={`vt-tile${editing ? (on ? " pinned" : " unpinned") : ""}`}
      aria-pressed={editing ? on : undefined}
      onClick={editing ? onToggle : onOpen}
      aria-label={doses.length ? `투약 오늘 ${done}/${doses.length}회` : "투약"}
    >
      <span className="vt-top">
        <Ico name="pill" size={16} className="tone-teal" sticker />
        <span className="vt-label">투약</span>
        {editing && <span className="vt-check" aria-hidden="true">{on ? "✓" : ""}</span>}
      </span>
      {doses.length ? (
        <span className="vt-value" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <RingStat pct={done / doses.length} size={30} stroke={4}><Ico name="pill" size={13} sticker /></RingStat>
          <span>{done}/{doses.length}<span className="vt-unit">회</span></span>
        </span>
      ) : hasMeds ? (
        <span className="vt-value">—</span>
      ) : (
        <span className="vt-empty">＋ 약 등록</span>
      )}
      {(doses.length > 0 || hasMeds) && <span className={`vt-sub${toCheck ? " warn" : ""}`}>{toCheck ? `확인 필요 ${toCheck}` : doses.length ? "오늘" : "오늘 일정 없음"}</span>}
    </button>
  );
}

// 건강 기록 목록 — 종류마다 마지막 기록 한 줄, 누르면 그 종류만 모아 보고 ＋로 바로 적기
const SERVICES = [
  { key: "symptom", label: "이상 증상", ico: "bandaid", tone: "blue", types: ["symptom"] },
  { key: "meds", label: "투약 기록", ico: "pill", tone: "teal" },
  { key: "vet", label: "병원 진료", ico: "stethoscope", tone: "blue", types: ["vet"] },
  { key: "eat", label: "식사·배변", ico: "bowl", tone: "rose", types: ["meal", "potty"], add: "meal" },
  { key: "condition", label: "컨디션", ico: "smiley", tone: "violet", types: ["condition"] },
  { key: "daily", label: "산책·일상", ico: "walk", tone: "violet", types: ["daily"] },
];
const MAIN_SERVICES = ["symptom", "meds", "vet", "eat"]; // 처음엔 자주 쓰는 4가지만
function HealthServices({ dog, onOpenMeds, onOpenVet, onOpenReport, onOpenMonth, onOpenVital }) {
  const [more, setMore] = useState(false);
  const [browse, setBrowse] = useState(null); // 보기 편한 기록 창(11/10: 기록 탭으로 넘어가지 않고 여기서 보기만)
  const [tip, help] = useHelpTip("건강 기록", "종류마다 마지막 기록이 한 줄로 보여요. 누르면 그 종류만 모아 볼 수 있어요. 새로 적거나 고치는 건 기록 탭에서 해요.");
  const recs = getRecords(dog.id);
  const meds = getMeds(dog.id).filter((m) => !isEnded(m));
  const doses = getDosesForDate(dog.id, todayKey());
  const check = doses.filter((d) => d.status === "check").length;
  const subFor = (svc) => {
    if (svc.key === "meds")
      return meds.length === 0 ? "먹는 약이 없어요" : doses.length ? `오늘 ${doses.filter((d) => d.status === "done").length}/${doses.length} 먹였어요${check ? ` · 확인 필요 ${check}` : ""}` : `약 ${new Set(meds.map((m) => m.seriesId)).size}개 · 오늘은 없음`;
    const last = groupVitalDays(filterTimeline(recs, { types: svc.types }), svc.types)[0];
    return last ? `${md(last.at.slice(0, 10))} · ${summarize(last)}` : "아직 기록이 없어요";
  };
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="rec-head">
        <div className="h2" style={{ margin: 0 }}>건강 기록{tip}</div>
        <button type="button" className="link-btn" style={{ margin: 0 }} onClick={() => setBrowse({})}>전체 보기 ›</button>
      </div>
      {help}
      {recs.length === 0 && meds.length === 0 && (
        <p className="first-hint">기록 탭 [＋ 새 기록]에서 적거나, 비서 탭에서 "밥 다 먹었어"처럼 말로 기록해도 돼요.</p>
      )}
      {SERVICES.filter((svc) => more || MAIN_SERVICES.includes(svc.key)).map((svc) => (
        <div key={svc.key} className="sv-row">
          <button type="button" className="sv-main" onClick={() => (svc.key === "meds" ? onOpenMeds() : setBrowse({ types: svc.types }))}>
            <span className={`sv-icon tone-${svc.tone}`} aria-hidden="true"><Ico name={svc.ico} size={20} sticker /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="sv-label">{svc.label}</span>
              <span className={`sv-sub${svc.key === "meds" && check ? " warn" : ""}`}>{subFor(svc)}</span>
            </span>
            <span className="faint" aria-hidden="true">›</span>
          </button>
        </div>
      ))}
      {browse && <RecordsBrowser dog={dog} items={getTimeline(dog.id)} initialTypes={browse.types || []} title={`${dog.name} 기록`} backLabel="← 우리 아이로" readOnly onClose={() => setBrowse(null)} onOpenMeds={onOpenMeds} onOpenVital={onOpenVital} />}
      <button type="button" className="link-btn" style={{ display: "block", margin: "6px auto 0" }} aria-expanded={more} onClick={() => setMore((v) => !v)}>
        {more ? "접기 ▴" : "컨디션·산책·사진 기록 더 보기 ▾"}
      </button>
      <button type="button" className="btn-ghost report-btn" onClick={onOpenVet}>
        <Ico name="clipboard" size={18} className="cat-ico tone-blue" /> 병원용 기록 — 수의사에게 보여 줄 정리본
      </button>
      <button type="button" className="btn-ghost report-btn" style={{ marginTop: 8 }} onClick={onOpenReport}>
        <Ico name="chart" size={18} className="cat-ico tone-violet" /> 이번 주 리포트 — 지난 7일 기록 모아 보기
      </button>
      <button type="button" className="btn-ghost report-btn" style={{ marginTop: 8 }} onClick={onOpenMonth}>
        <Ico name="calendar" size={18} className="cat-ico tone-rose" /> 한 달 리포트 — 달력·체중 곡선·지난달 비교
      </button>
    </div>
  );
}

// 새 기록 둥근 버튼(가계부 탭 바로 위): 아래로 내리면 숨고, 위로 올리거나 맨 위면 나타난다

// 배경 테마: 색 조합 11개(기본 소프트 블루 포함) + 같은 색 발바닥. 눌러서 펼치고, 고르면 바로 바뀌고 저장된다.
// 다크 모드일 때는 흐리게 잠가 둔다(다크 색이 우선이라 골라도 안 보이므로) — 다크 모드를 끄면 다시 열 수 있다
// 크리스마스 한정 테마 동그라미 안 그림(흰 선)
const XMAS_GLYPH = {
  star: <svg viewBox="-9 -9 18 18"><path d="M0-8L2.2-2.6 8-2.4 3.4 1.2 5 7 0 3.6-5 7-3.4 1.2-8-2.4-2.2-2.6Z" fill="#fff" /></svg>,
  tree: <svg viewBox="-9 -11 18 20"><path d="M0-10L6-2H3L8 5H-8L-3-2H-6Z" fill="#fff" /><rect x="-1.5" y="5" width="3" height="3" fill="#fff" /></svg>,
  flake: <svg viewBox="-9 -9 18 18"><path d="M0-8V8M-7-4L7 4M-7 4L7-4M-2.5-6L0-3.5 2.5-6M-2.5 6L0 3.5 2.5 6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" fill="none" /></svg>,
};

function ThemeCard({ dark, defaultOpen = false }) {
  const [cur, setCur] = useState(getColorTheme);
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (dark) setOpen(false); // 다크 모드를 켜면 접는다 — 끄고 나서 다시 눌러 연다
  }, [dark]);
  const pick = (id) => (setColorTheme(id), setCur(id));
  const owned = xmasOwned();
  const expanded = open && !dark;
  const curColor = XMAS_THEMES.find((t) => t.id === cur && owned) || COLOR_THEMES.find((t) => t.id === (cur.split("-")[0] === "softblue" ? "" : cur.split("-")[0])) || COLOR_THEMES[0];
  const swatch = (t, paw) => {
    const id = paw ? `${t.id || "softblue"}-paw` : t.id;
    const on = cur === id;
    return (
      <button key={id || "base"} type="button" className={`theme-sw${on ? " on" : ""}`} aria-pressed={on} onClick={() => pick(id)} style={{ "--sw-bg": t.bg, "--sw-ac": t.accent }}>
        <span className="theme-dot" aria-hidden="true">{paw ? <Ico name="paw" size={16} /> : null}</span>
        <span className="theme-name">{t.label}</span>
      </button>
    );
  };
  return (
    <div className={`card theme-card${dark ? " locked" : ""}`} style={{ marginBottom: 14 }}>
      <button type="button" className="theme-head" aria-expanded={expanded} aria-disabled={dark} onClick={() => !dark && setOpen((v) => !v)}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="h2" style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}><Ico name="sparkles" size={18} /> 배경 테마</span>
          <span className="faint" style={{ display: "block", marginTop: 4 }}>{dark ? "다크 모드를 끄면 고를 수 있어요" : `지금: ${themeLabel(cur)}`}</span>
        </span>
        <span className="theme-dot" aria-hidden="true" style={{ "--sw-ac": curColor.accent }}>{cur.endsWith("-paw") ? <Ico name="paw" size={16} /> : null}</span>
        {!dark && <span className="faint" aria-hidden="true">{expanded ? "▴" : "▾"}</span>}
      </button>
      {expanded && (
        <div style={{ marginTop: 12 }}>
          <div className="faint" style={{ margin: "0 0 6px" }}>색 조합</div>
          <div className="theme-grid">{COLOR_THEMES.map((t) => swatch(t, false))}</div>
          <div className="faint" style={{ margin: "12px 0 6px" }}>발바닥</div>
          <div className="theme-grid">{COLOR_THEMES.map((t) => swatch(t, true))}</div>
          <div className="faint" style={{ margin: "12px 0 6px" }}>{xmasOn() ? "크리스마스 한정 · 12월에 열면 계속 써요" : owned ? "크리스마스 한정 · 받아 둔 테마" : "크리스마스 한정 · 12월에만 받을 수 있어요"}</div>
          <div className="theme-grid">{XMAS_THEMES.map((t) => (
            <button key={t.id} type="button" className={`theme-sw${cur === t.id && owned ? " on" : ""}${owned ? "" : " locked"}`} aria-pressed={cur === t.id && owned} disabled={!owned} onClick={() => pick(t.id)} style={{ "--sw-bg": t.bg, "--sw-ac": t.accent }}>
              <span className="theme-dot" aria-hidden="true">{owned ? XMAS_GLYPH[t.glyph] : <Ico name="lock" size={14} sticker={false} />}</span>
              <span className="theme-name">{t.label}</span>
            </button>
          ))}</div>
        </div>
      )}
    </div>
  );
}

// 멍케어 소식·자료 — 앱 바깥 채널(새 창). 우리 사이트 링크엔 from=app을 붙여 앱에서 넘어온 수를 본다
const LINKS = [
  ["house", "멍케어 홈페이지", "기능 소개·사용 설명서", "/intro/?from=app"],
  ["pencil", "네이버 블로그", "여름이와 멍케어 · 강아지 돌봄 노트", "https://blog.naver.com/meongcare_blog"],
  ["camera", "인스타그램", "@meongcare.app", "https://www.instagram.com/meongcare.app/"],
  ["users", "스레드", "@meongcare.app", "https://www.threads.com/@meongcare.app"],
];

// 멍케어 소식·자료 — 예전 모양 그대로(사용자 요청 11/11): 구분선 구역 + 아이콘 줄
function LinksSection() {
  return (
    <div className="section">
      <div className="h2">멍케어 소식·자료</div>
      {LINKS.map(([ico, label, sub, href]) => (
        <a key={href} href={href} target="_blank" rel="noopener" aria-label={`${label} (새 창)`} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44, padding: "8px 0", color: "inherit", textDecoration: "none", borderTop: "1px solid var(--border)" }}>
          <Ico name={ico} size={20} sticker={false} style={{ color: "var(--ico-line)", flex: "none" }} />{/* 11/14: 소식·자료 줄은 원래 선 아이콘(사용자) */}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 600 }}>{label}</span>
            <span className="faint" style={{ display: "block", fontSize: 13 }}>{sub}</span>
          </span>
          <span className="subtle">›</span>
        </a>
      ))}
    </div>
  );
}

function FooterLinks({ onAI }) {
  const [doc, setDoc] = useState(null); // null | "terms" | "privacy" | "stats"
  // 운영자 계정(supabase analytics_admins)으로 로그인했을 때만 "이용 통계"가 보인다
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const check = (st) => (st.user && supabase ? supabase.rpc("is_analytics_admin").then(({ data }) => setAdmin(data === true)) : setAdmin(false));
    check(getSyncStatus());
    return onSyncStatus(check);
  }, []);
  return (
    <p className="sg-foot">
      <button type="button" className="link-btn" onClick={() => setDoc("terms")}>이용약관</button>
      {" · "}
      <button type="button" className="link-btn" onClick={() => setDoc("privacy")}>개인정보 처리방침</button>
      {" · "}
      <button type="button" className="link-btn" onClick={onAI}>AI 정보 전송{hasAIConsent() ? "(동의함)" : ""}</button>
      <br />버전 {APP_VERSION}
      {admin && <>{" · "}<button type="button" className="link-btn" onClick={() => setDoc("stats")}>이용 통계</button></>}
      {doc === "stats" && (
        <Suspense fallback={null}>
          <StatsDashboard onClose={() => setDoc(null)} />
        </Suspense>
      )}
      {doc === "terms" && <Terms onClose={() => setDoc(null)} />}
      {doc === "privacy" && <PrivacyPolicy onClose={() => setDoc(null)} />}
    </p>
  );
}

// 설정 묶음 + 한 줄 행(11/11)
const SUB_TITLES = { help: "도움말", contact: "문의하기", feedback: "의견 보내기", "add-dog": "강아지 등록", account: "백업·로그인", family: "가족 공유", theme: "배경 테마", export: "기록 내보내기", ai: "AI 정보 전송", character: "우리 아이 캐릭터", plus: "멍케어 플러스" };
function SettingsGroup({ title, children }) {
  return (
    <section className="sg" aria-label={title}>
      <div className="sg-title">{title}</div>
      <div className="sg-list">{children}</div>
    </section>
  );
}
function SettingsRow({ ico, tone = "", title, sub, badge, right, onClick, href }) {
  const Tag = href ? "a" : onClick ? "button" : "div";
  const extra = href ? { href, target: "_blank", rel: "noopener", "aria-label": `${title} (새 창)` } : onClick ? { type: "button", onClick } : {};
  return (
    <Tag className={`sg-row${tone ? ` ${tone}` : ""}${!onClick && !href ? " static" : ""}`} {...extra}>
      <span className={`sg-ico${tone ? ` ${tone}` : ""}`} aria-hidden="true">{typeof ico === "string" ? <Ico name={ico} size={18} /> : ico}</span>
      <span className="sg-main">
        <span className="sg-t">{title}</span>
        {sub && <span className="sg-s">{sub}</span>}
      </span>
      <span className="sg-right">
        {badge && <span className="sg-badge">{badge}</span>}
        {right}
        {(onClick || href) && !right && <span className="chev" aria-hidden="true">›</span>}
      </span>
    </Tag>
  );
}
function SettingsSub({ title, onBack, children }) {
  return (
    <div className="screen">
      <button type="button" className="btn-ghost" style={{ marginBottom: 12 }} onClick={onBack}>← 설정으로</button>
      {/* 제목은 안의 카드가 이미 갖고 있어 여기선 생략(중복 방지) */}
      {children}
    </div>
  );
}

// 기록 내보내기(무료): 병원용 한 장 · 기록 표(엑셀) · 전체 백업 파일
function ExportCard({ dog, onOpenVet }) {
  const [msg, setMsg] = useState("");
  const [backup, setBackup] = useState(null); // 사진을 모으느라 시간이 걸려 공유 창이 막히면(아이폰) 준비된 파일을 한 번 더 눌러 공유
  const day = toDateKey(new Date());
  async function run(make) {
    setMsg("");
    try {
      await make();
    } catch (err) {
      if (err.name !== "AbortError") setMsg("내보내지 못했어요. 다시 시도해 주세요.");
    }
  }
  async function runBackup() {
    setMsg("");
    toast("백업 파일을 만드는 중이에요…", { ico: "clipboard", ms: 2500 });
    const text = await backupJson().catch(() => null);
    if (!text) return setMsg("내보내지 못했어요. 다시 시도해 주세요.");
    try {
      await shareFile(text, `멍케어-백업-${day}.json`, "application/json");
      toast("백업 파일을 보냈어요");
    } catch (err) {
      if (err.name === "NotAllowedError") setBackup(text);
      else if (err.name !== "AbortError") setMsg("내보내지 못했어요. 다시 시도해 주세요.");
    }
  }
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="h2">기록 내보내기</div>
      <p className="subtle" style={{ margin: "0 0 10px" }}>내 기록은 언제든 무료로 가져갈 수 있어요.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button type="button" className="btn-ghost" onClick={onOpenVet}>병원용 기록 한 장(PDF·공유)</button>
        <button type="button" className="btn-ghost" onClick={() => run(() => shareFile(recordsCsv(dog.id), `${dog.name}-기록-${day}.csv`, "text/csv"))}>{dog.name} 기록 표(엑셀용 CSV)</button>
        {backup ? (
          <button type="button" className="btn-primary" onClick={() => run(() => shareFile(backup, `멍케어-백업-${day}.json`, "application/json")).then(() => setBackup(null))}>백업 파일 준비됐어요 · 보내기</button>
        ) : (
          <button type="button" className="btn-ghost" onClick={runBackup}>전체 백업 파일(JSON)</button>
        )}
      </div>
      <p className="faint" style={{ margin: "8px 0 0", fontSize: 13 }}>백업 파일엔 사진과 모든 강아지 기록이 들어 있어요. 믿을 수 있는 곳에만 보관해 주세요. 로그인 정보는 들어가지 않아요.</p>
      {msg && <p className="error-text">{msg}</p>}
    </div>
  );
}

// 갤러리 줄: 최근 사진 4장 + [전체 보기] — 누르면 아이 갤러리
function GalleryStrip({ dog, onOpen }) {
  const photos = getPhotos(dog.id);
  return (
    <section className="section pf-gallery">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div className="h2" style={{ margin: 0 }}>{dog.name} 성장 추억</div>
        <button type="button" className="link-btn" style={{ margin: 0 }} onClick={onOpen}>{photos.length ? `전체 ${photos.length}장 ›` : "사진 넣기 ›"}</button>
      </div>
      <div className="pf-thumbs">
        {photos.slice(0, 4).map((p) => (
          <button key={p.key} type="button" onClick={onOpen} aria-label="갤러리 열기"><img src={p.src} alt="" loading="lazy" /></button>
        ))}
        {photos.length < 4 && (
          <button type="button" className="pf-thumb-add" onClick={onOpen} aria-label="사진 넣기">＋</button>
        )}
      </div>
      {!photos.length && <p className="faint" style={{ margin: "8px 0 0", fontSize: 13 }}>사진마다 그날의 메모·추억을 적어 둘 수 있어요</p>}
    </section>
  );
}

// 설정: 퍼피 100일 카드 켜고 끄기(비서 탭 카드에서 숨겼을 때 다시 켜는 곳). 진행 기록은 지우지 않는다
// 12/2 "축하 화면 보기": 끄면 기념일(7·30·100·365일)·배지 단계 축하 화면을 안 띄운다. 도장 "쿵"·"새로"·상장함은 그대로
// 방 꾸미기(12/3): 비서 탭 강아지 뒤의 방. 꺼도 받은 건 그대로. 이벤트가 끝났고 받은 게 없으면 줄도 안 보임
function RoomToggle({ dog }) {
  const [on, setOn] = useState(() => !getRoom(dog.id).hidden);
  if (!eventOn() && getRoom(dog.id).own.length <= 2) return null;
  return <SettingsRow ico="house" title="방 꾸미기" sub="비서 탭 강아지 뒤에 방 · 꺼도 받은 건 그대로" right={<input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => (setRoom(dog.id, { hidden: !e.target.checked }), setOn(e.target.checked), toast(e.target.checked ? "방을 다시 보여 줘요" : "방을 숨겼어요 · 받은 건 그대로예요", { ico: "house" }))} aria-label="방 꾸미기" />} />;
}

// 12/16 습관 장치 ③ "연속 기록 보기": 끄면 "n일째" 대신 이번 달 도장 수만(기념일 화면도 없음). 12/17 사용자: 1/1에 같이 연다(ground2 = 운영자·스토어 앱 늘·웹 1/1)
function StreakToggle() {
  const [on, setOn] = useState(() => !streakHidden());
  if (!ground2()) return null;
  return <SettingsRow ico="paw" title="연속 기록 보기" sub="끄면 이번 달 도장 수만 보여요 · 배지는 그대로" right={<input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => (setStreakHidden(!e.target.checked), setOn(e.target.checked), toast(e.target.checked ? "연속 기록을 다시 보여 줘요" : "이번 달 도장 수만 보여 줘요", { ico: "paw" }))} aria-label="연속 기록 보기" />} />;
}

function CelebrateToggle() {
  const [on, setOn] = useState(() => celebrateOn());
  return <SettingsRow ico="party" title="축하 화면 보기" sub="이어서 체크한 기념일·배지가 자랄 때 · 꺼도 상장함은 그대로" right={<input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => (setCelebrateOn(e.target.checked), setOn(e.target.checked), toast(e.target.checked ? "축하 화면을 켰어요" : "축하 화면을 껐어요 · 상장함은 그대로예요", { ico: "party" }))} aria-label="축하 화면 보기" />} />;
}

function PuppyToggle({ dog }) {
  const [on, setOn] = useState(() => !getPuppyProgress(dog.id).hidden);
  return <SettingsRow ico="paw" title="퍼피 100일 카드" sub="비서 탭에 하루 5분 과제(1살 아래) · 꺼도 기록은 남아요" right={<input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => (setPuppyHidden(dog.id, !e.target.checked), setOn(e.target.checked), toast(e.target.checked ? "퍼피 100일 카드를 켰어요" : "퍼피 100일 카드를 껐어요 · 기록은 남아요", { ico: "paw" }))} aria-label="퍼피 100일 카드" />} />;
}

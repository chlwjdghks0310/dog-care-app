import { useEffect, useState } from "react";
import { createDog } from "../models/dog";
import { getDogs, saveDog, setActiveDogId } from "../services/dogRepository";
import { BREEDS } from "../data/breeds";
import { josa } from "../utils/text";
import { todayKey } from "../utils/date";
import DogAvatarVideo from "../components/DogAvatarVideo";
import { LoginSheet, PolicyLine, useSyncStatus } from "../components/AccountCard";
import { supabase } from "../services/supabase";
import { readJSON, writeJSON } from "../services/storage";
import { acceptInvite } from "../services/sync/family";
import { signOut } from "../services/sync";

import { trackAct } from "../services/analytics";
// 첫 실행 온보딩: ① 로그인(또는 로그인 없이) → ② 앱 소개 2장(옆으로 넘김) → ③ 강아지 정보를 한 화면에 하나씩(이름 아래 가족 초대 코드) → ④ 인사. 알림 허락은 첫 하루 체크 뒤(NotifyAsk).
// 로그인해서 서버에 강아지가 있으면 App이 바로 앱 화면으로 넘긴다(dogcare-synced). 게스트도 나중에 설정에서 로그인할 수 있다.
// 도중에 앱을 꺼도 이어서 하도록 진행 상태를 저장하고(PROGRESS_KEY), 강아지가 저장되면 지운다.
// skipIntro: 강아지를 모두 지운 뒤 다시 등록할 때는 소개를 건너뛴다.
// 소개 장은 12/5에 뺐다(11/11엔 1장). 질문은 이름·견종·생일 3개, 생일 화면에서 바로 시작.
// 하루 체크·말로 기록은 첫 화면 말풍선과 입력줄 예시가 제자리에서 보여 준다. 로그인 벽·"로그인 없이 시작할까요?" 경고 시트도 뺐다 —
// 기존 사용자는 이름 칸 아래 "로그인해서 불러오기", 백업 권유는 기록이 쌓인 뒤 말풍선(components/BackupAsk)으로.
// 근거: NN/g 실험 — 소개를 건너뛴 쪽이 성공률·쉬움 점수가 더 높음, Apple HIG — 짧고 건너뛸 수 있게(../자료용/자료/2026-11-07-온보딩-2장.md)


const PROGRESS_KEY = "dogcare-onboarding-v1";
const loadProgress = () => readJSON(PROGRESS_KEY, null) || {};
const saveProgress = (patch) => writeJSON(PROGRESS_KEY, { ...loadProgress(), ...patch });
const clearProgress = () => writeJSON(PROGRESS_KEY, null);

export default function Onboarding({ onRegistered, skipIntro = false }) {
  // 12/5: 소개 장은 뺐다(설치 안내·홈페이지에서 이미 봄) — 바로 이름부터. 약관 한 줄은 이름 화면 아래로
  return <Setup onRegistered={(dog) => (clearProgress(), onRegistered(dog))} restore={!skipIntro} />;
}

// ── 강아지 정보: 한 화면에 질문 하나 ──
// 알림 허락은 첫 하루 체크 뒤 비서 탭 말풍선에서 묻는다(NotifyAsk)
// 12/5 첫날 3화면(사용자 결정, 근거 점검/첫날-가져다주기-시안-1205): 이름·견종·생일만 묻고 바로 시작. 성별·몸무게·병원은 우리 아이 탭 프로필에서
const STEPS = ["name", "breed", "birthDate"];
// [다음]이 회색일 때 왜 안 되는지 한 줄(11/11 점검 #9: 이유 없이 죽은 버튼)
const ONB_HINT = (key, form, breedQuery) =>
  ({
    breed: breedQuery.trim() && !form.breed ? "아래 칩을 눌러 견종을 정해 주세요" : "",
    birthDate: form.birthDate && form.birthDate > todayKey() ? "생일은 오늘까지만 고를 수 있어요" : "",
  })[key] || "";
const QUESTION_STEPS = STEPS.length;

// 쓰던 기록 불러오기(11/27 실기기에서 발견): 로그인은 됐는데 그 계정에 기록이 없으면 아무 말 없이 첫 화면에 남고, 다시 눌러도 시트가 바로 닫혀
// "안 눌리는" 것처럼 보였다. 로그인 상태를 여기서 말해 준다 — 찾는 중 / 이 계정엔 기록 없음(+ 다른 계정으로) / 오류. 기록이 있으면 App이 바로 앱 화면으로 넘긴다.
const PROVIDER = { apple: "Apple", kakao: "카카오", email: "이메일" };
function Restore({ open, button }) {
  const st = useSyncStatus();
  const [busy, setBusy] = useState(false);
  if (!supabase) return null;
  if (!st.user) {
    return button
      ? <button type="button" className="btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={open}>쓰던 기록 불러오기</button>
      : <button type="button" className="onb-skip" style={{ display: "block", margin: "14px auto 0", textDecoration: "underline" }} onClick={open}>예전에 쓰던 기록이 있나요? 로그인해서 불러오기</button>;
  }
  const who = PROVIDER[st.user.app_metadata?.provider] || "이";
  const other = async () => { setBusy(true); try { await signOut(); } finally { setBusy(false); } open(); };
  return (
    <div className="onb-restore" role="status">
      {st.error ? <p>{st.error}</p>
        : st.syncing || !st.lastSyncedAt ? <p>{who} 계정에서 기록을 찾는 중이에요…</p>
        : <p><b>{who} 계정에는 저장된 기록이 없어요.</b><br />예전에 다른 방법(카카오·이메일)으로 로그인했다면 그 계정으로 불러올 수 있어요. 새로 시작하면 앞으로의 기록은 이 계정에 백업돼요.</p>}
      <button type="button" className="link-btn" disabled={busy} onClick={other}>다른 계정으로 로그인</button>
    </div>
  );
}

function Setup({ onRegistered, restore }) {
  const saved = restore ? loadProgress() : {};
  const [step, setStep] = useState(saved.step < STEPS.length ? saved.step : 0); // 예전 7단계 진행이 남아 있어도 넘치지 않게
  const [form, setForm] = useState(saved.form || { name: "", breed: "", birthDate: "", ageEstimated: false, gender: "", neutered: false, weight: "" });
  const [breedQuery, setBreedQuery] = useState("");
  const [invite, setInvite] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  useEffect(() => trackAct("setup"), []); // 첫날 흐름: 소개를 넘기고 이름 적기 화면까지 왔나
  const [busy, setBusy] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const { user } = useSyncStatus();
  const key = STEPS[step];
  const name = form.name.trim();
  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const back = () => setStep((s) => Math.max(0, s - 1));
  const joining = key === "name" && invite.trim().length > 0;

  // 강아지를 저장하기 전(이름~몸무게)까지만 이어 하기용으로 저장. 저장한 뒤엔 App이 앱 화면으로 연다
  useEffect(() => {
    if (restore) saveProgress({ step, form });
  }, [restore, step, form, key]);

  // 초대 코드로 가족 강아지와 연결: 서버가 코드를 확인하고 가족으로 넣으면, 그 강아지 기록 전체를 받아 와 바로 연다(새 강아지는 만들지 않음)
  async function joinFamily() {
    setInviteError("");
    if (!user) {
      setInviteError("초대 코드로 연결하려면 먼저 로그인해 주세요.");
      setLoginOpen(true);
      return;
    }
    setBusy(true);
    try {
      const petId = await acceptInvite(invite);
      setActiveDogId(petId);
      const joined = getDogs().find((d) => d.id === petId);
      if (joined) onRegistered(joined);
      else setInviteError("연결됐어요! 다만 보호자 폰에서 아직 강아지 정보가 백업되지 않았어요. 보호자가 앱을 한 번 열면 자동으로 나타나요.");
    } catch (err) {
      setInviteError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const valid = {
    name: name.length > 0,
    breed: Boolean(form.breed),
    birthDate: Boolean(form.birthDate) && form.birthDate <= todayKey(),
  }[key];

  function next() {
    if (key !== "birthDate") return setStep((x) => x + 1);
    // 마지막 질문: 저장하고 바로 앱으로(예전 "안녕! 나 ○○" 인사 화면·성별·몸무게·더 알려 줘는 뺌, 12/5)
    const created = createDog(form);
    saveDog(created);
    trackAct("dog"); // 첫날 흐름 통계(12/4): 등록을 끝낸 순간
    onRegistered(created);
  }

  const QUESTIONS = {
    name: "안녕! 내 이름은 뭐야?",
    breed: `나는 ${name}! 무슨 견종이야?`,
    birthDate: `${name} 생일은 언제야?`,
  };

  const filteredBreeds = BREEDS.filter((b) => b.includes(breedQuery.trim())).slice(0, 24);
  const chip = (selected) => ({
    border: "1px solid var(--border)",
    background: selected ? "var(--accent-soft)" : "var(--surface)",
    color: selected ? "var(--accent-strong)" : "var(--text)",
    fontWeight: selected ? 700 : 500,
  });

  return (
    <div className="onb">
      <div className="onb-top">
        {step > 0 ? (
          <button type="button" className="onb-skip" onClick={back}>
            ← 이전
          </button>
        ) : (
          <span />
        )}
        {(
          <div className="onb-progress" aria-label={`${step + 1}/${QUESTION_STEPS}`}>
            <div style={{ width: `${((step + 1) / QUESTION_STEPS) * 100}%` }} />
          </div>
        )}
      </div>

      <div className="onb-setup">
        <div className="onb-speech">{QUESTIONS[key]}</div>
        <DogAvatarVideo state="idle" height={150} breed="pomeranian" />

        <div className="onb-answer">
          {key === "name" && (
            <input
              autoFocus
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && valid && !joining && next()}
              placeholder="예: 콩이"
              maxLength={20}
            />
          )}
          {/* 가족 초대 코드는 받은 사람만 쓰니 링크 한 줄로 접어 둔다(12/5) */}
          {key === "name" && supabase && !inviteOpen && (
            <button type="button" className="onb-skip" style={{ display: "block", margin: "14px auto 0", textDecoration: "underline" }} onClick={() => setInviteOpen(true)}>가족에게 초대 코드를 받았나요?</button>
          )}
          {key === "name" && supabase && inviteOpen && (
            <div style={{ marginTop: 18, textAlign: "left" }}>
              <label htmlFor="onb-invite" style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>
                가족 초대 코드 <span className="faint">(선택)</span>
              </label>
              <input
                id="onb-invite"
                autoFocus
                value={invite}
                onChange={(e) => (setInvite(e.target.value.toUpperCase()), setInviteError(""))}
                placeholder="가족에게 받은 초대 코드를 입력해 주세요"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                style={{ letterSpacing: invite ? "0.15em" : undefined }}
              />
              <p className="faint" style={{ margin: "6px 0 0" }}>초대 코드가 있으신가요? 입력하면 가족이 관리 중인 강아지와 연결할 수 있어요.</p>
              {inviteError && <p className="error-text" style={{ marginTop: 6 }}>{inviteError}</p>}
            </div>
          )}
          {/* 새 폰: 로그인하면 서버의 기록을 받아 오고, 받은 강아지가 있으면 App이 바로 앱 화면으로 넘긴다(dogcare-synced) */}
          {key === "name" && supabase && <Restore open={() => setLoginOpen(true)} />}
          {loginOpen && <LoginSheet onClose={() => setLoginOpen(false)} />}

          {key === "breed" && (
            <>
              <input value={breedQuery} aria-label="견종 검색" onChange={(e) => (setBreedQuery(e.target.value), BREEDS.includes(e.target.value.trim()) && update("breed", e.target.value.trim()))} placeholder="견종 검색 (예: 푸들)" />
              <div className="onb-chips">
                {filteredBreeds.map((b) => (
                  <button key={b} type="button" className="chip" style={chip(form.breed === b)} onClick={() => update("breed", b)}>
                    {b}
                  </button>
                ))}
                {/* 목록에 없어도 막히지 않게: 적은 그대로 쓰기 · 잘 몰라요(보강 조사 11/9 — 견종 검색에서 막혀 시작을 못 한 불만) */}
                {breedQuery.trim() && !BREEDS.includes(breedQuery.trim()) && (
                  <button type="button" className="chip" style={chip(form.breed === breedQuery.trim())} onClick={() => update("breed", breedQuery.trim().slice(0, 30))}>
                    “{breedQuery.trim().slice(0, 30)}”(으)로 할게요
                  </button>
                )}
                <button type="button" className="chip" style={chip(form.breed === "견종 모름")} onClick={() => update("breed", "견종 모름")}>잘 몰라요</button>
              </div>
            </>
          )}

          {key === "birthDate" && (
            <>
              <input type="date" value={form.birthDate} max={todayKey()} onChange={(e) => update("birthDate", e.target.value)} />
              <label className="rec-check" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={Boolean(form.ageEstimated)} onChange={(e) => update("ageEstimated", e.target.checked)} />
                정확하지 않은 추정 날짜예요
              </label>
              <p className="faint" style={{ marginTop: 6 }}>정확히 모르면 대략적인 날짜도 괜찮아요. 나이에 맞는 케어를 알려 드려요.</p>
            </>
          )}




        </div>
      </div>

      <div className="onb-bottom">
        {joining ? (
          <button type="button" className="btn-primary" disabled={busy} onClick={joinFamily}>
            {busy ? "확인하는 중…" : "가족 강아지와 연결하기"}
          </button>
        ) : (
          <>
            <button type="button" className="btn-primary" disabled={!valid} onClick={next}>
              {key === "birthDate" ? `${josa(name, "이랑", "랑")} 시작하기` : "다음"}
            </button>
            {!valid && ONB_HINT(key, form, breedQuery) && <p className="subtle" style={{ margin: "8px 0 0", textAlign: "center" }}>{ONB_HINT(key, form, breedQuery)}</p>}
          </>
        )}
        {key === "name" && <PolicyLine />}
      </div>
    </div>
  );
}


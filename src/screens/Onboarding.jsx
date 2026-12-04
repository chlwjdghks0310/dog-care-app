import { useEffect, useRef, useState } from "react";
import { createDog } from "../models/dog";
import { getDogs, saveDog, setActiveDogId } from "../services/dogRepository";
import { addWeightRecord } from "../services/weightLog";
import { BREEDS } from "../data/breeds";
import { josa, nameCall } from "../utils/text";
import { todayKey } from "../utils/date";
import { localNow } from "../services/records";
import { saveEvent } from "../services/calendarEvents";
import DogAvatarVideo from "../components/DogAvatarVideo";
import { BottomSheet, EmailLogin, LoginForm, LoginSheet, PolicyLine, useSyncStatus } from "../components/AccountCard";
import { isNative } from "../services/native";
import SpeechBubble from "../components/SpeechBubble";
import { supabase } from "../services/supabase";
import { readJSON, writeJSON } from "../services/storage";
import { acceptInvite } from "../services/sync/family";
import { signOut } from "../services/sync";

import Ico from "../components/Ico";
import { trackAct } from "../services/analytics";
// 첫 실행 온보딩: ① 로그인(또는 로그인 없이) → ② 앱 소개 2장(옆으로 넘김) → ③ 강아지 정보를 한 화면에 하나씩(이름 아래 가족 초대 코드) → ④ 인사. 알림 허락은 첫 하루 체크 뒤(NotifyAsk).
// 로그인해서 서버에 강아지가 있으면 App이 바로 앱 화면으로 넘긴다(dogcare-synced). 게스트도 나중에 설정에서 로그인할 수 있다.
// 도중에 앱을 꺼도 이어서 하도록 진행 상태를 저장하고(PROGRESS_KEY), 강아지가 저장되면 지운다.
// skipIntro: 강아지를 모두 지운 뒤 다시 등록할 때는 소개를 건너뛴다.
// 소개는 1장(11/11 3차 점검, 사용자 결정): 이 앱의 약속 "병원 갈 때 꺼내는 한 장"만 보여 주고 바로 강아지 이름으로.
// 하루 체크·말로 기록은 첫 화면 말풍선과 입력줄 예시가 제자리에서 보여 준다. 로그인 벽·"로그인 없이 시작할까요?" 경고 시트도 뺐다 —
// 기존 사용자는 이름 칸 아래 "로그인해서 불러오기", 백업 권유는 기록이 쌓인 뒤 말풍선(components/BackupAsk)으로.
// 근거: NN/g 실험 — 소개를 건너뛴 쪽이 성공률·쉬움 점수가 더 높음, Apple HIG — 짧고 건너뛸 수 있게(../자료용/자료/2026-11-07-온보딩-2장.md)
const SLIDES = [{ title: "“평소엔 어땠어요?”", text: "병원에서 이 질문을 받으면\n멍케어를 보여 주세요.\n궁금한 건 우리 아이 AI 비서에게." }];
const SLIDE_VISUALS = [VetMock];


const PROGRESS_KEY = "dogcare-onboarding-v1";
const loadProgress = () => readJSON(PROGRESS_KEY, null) || {};
const saveProgress = (patch) => writeJSON(PROGRESS_KEY, { ...loadProgress(), ...patch });
const clearProgress = () => writeJSON(PROGRESS_KEY, null);

export default function Onboarding({ onRegistered, skipIntro = false }) {
  const [phase, setPhase] = useState(() => (skipIntro ? "setup" : loadProgress().phase === "setup" ? "setup" : "intro"));
  useEffect(() => {
    if (!skipIntro) saveProgress({ phase });
  }, [phase, skipIntro]);
  const done = (dog) => (clearProgress(), onRegistered(dog));
  if (phase === "intro") return <Intro onDone={() => setPhase("setup")} />;
  return <Setup onRegistered={done} restore={!skipIntro} />;
}

function Intro({ onDone }) {
  const trackRef = useRef(null);
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;
  const [loginOpen, setLoginOpen] = useState(false);

  function next() {
    if (last) return onDone();
    const el = trackRef.current;
    el.scrollTo({ left: el.clientWidth * (index + 1), behavior: "smooth" });
  }

  return (
    <div className="onb">
      {SLIDES.length > 1 && (
        <div className="onb-top">
          <button type="button" className="onb-skip" onClick={onDone}>
            건너뛰기
          </button>
        </div>
      )}
      <div ref={trackRef} className="onb-track" onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {SLIDES.map((s, i) => (
          <div key={i} className="onb-slide">
            <div className="onb-visual">{(() => { const Visual = SLIDE_VISUALS[i]; return <Visual />; })()}</div>
            <div className="onb-title">{s.title}</div>
            <p className="onb-text">{s.text}</p>
          </div>
        ))}
      </div>
      {SLIDES.length > 1 && (
        <div className="onb-dots" aria-hidden="true">
          {SLIDES.map((_, i) => (
            <span key={i} className={i === index ? "on" : ""} />
          ))}
        </div>
      )}
      <div className="onb-bottom">
        <button type="button" className="btn-primary" onClick={next}>
          {last ? "우리 아이 소개하기" : "다음"}
        </button>
        {/* 스토어 앱: 홈 화면 앱을 쓰던 사람이 새로 받았을 때 — 로그인하면 기록·사진이 그대로 온다 */}
        {isNative() && <Restore open={() => setLoginOpen(true)} button />}
        {loginOpen && <LoginSheet onClose={() => setLoginOpen(false)} />}
        <PolicyLine />
      </div>
    </div>
  );
}

const Example = () => <div className="onb-example">예시 화면</div>;

// 1장: 병원용 기록 한 장(예시) — 하루 체크가 모여 "평소엔요?"에 답이 된다
function VetMock() {
  return (
    <div className="onb-mock" style={{ textAlign: "left" }}>
      <Example />
      <div style={{ fontWeight: 800, marginBottom: 8 }}><Ico name="clipboard" size={16} /> 병원용 기록</div>
      <div className="onb-mock-row"><Ico name="check" size={15} className="cat-ico tone-teal" /><span style={{ flex: 1 }}>최근 30일 — 평소 26일 · 다른 날 4일</span></div>
      <div className="onb-mock-row"><Ico name="bowl" size={15} className="cat-ico tone-rose" /><span style={{ flex: 1 }}>밥 남긴 날 3일째 (11/3부터)</span></div>
      <div className="onb-mock-row"><Ico name="scales" size={15} className="cat-ico tone-blue" /><span style={{ flex: 1 }}>몸무게 2.4 → 3.0kg</span></div>
      <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>진단하지 않아요 · 참고 수치엔 수의학 자료 출처를 밝혀요</div>
    </div>
  );
}

// 2장: 강아지가 묻는 하루 체크(예시) + 말로 기록
function DailyMock() {
  return (
    <div style={{ width: "100%", maxWidth: 300 }}>
      <div className="onb-mock">
        <Example />
        <div style={{ fontWeight: 800, marginBottom: 10 }}>오늘 나 어땠어?</div>
        <div className="dc-btns">
          <span className="dc-usual" aria-hidden="true"><Ico name="check" size={16} /> 평소와 같아요</span>
          <span className="dc-diff" aria-hidden="true">다른 게 있었어요</span>
        </div>
      </div>
    </div>
  );
}

// 3장: 비서에게 말하면 기록(예시) — 말 → 기록 카드
function TalkMock() {
  return (
    <div className="onb-mock" style={{ background: "transparent", boxShadow: "none", border: "none" }}>
      <Example />
      <div className="onb-bubble me">산책 30분 했어. 몸무게는 3.2kg</div>
      <div className="onb-bubble ai">
        둘 다 적어 뒀어!
        <div className="onb-rec"><Ico name="walk" size={13} className="cat-ico tone-violet" /> 산책 30분</div>
        <div className="onb-rec"><Ico name="scales" size={13} className="cat-ico tone-blue" /> 몸무게 3.2kg</div>
      </div>
    </div>
  );
}

// ── 강아지 정보: 한 화면에 질문 하나 ──
// 알림 허락은 첫 하루 체크 뒤 비서 탭 말풍선에서 묻는다(NotifyAsk)
// extras: 평소 모습·다니는 병원·다음 접종일(모두 건너뛰기 가능) — 첫 화면부터 '다가오는 병원'과 '평소'가 채워지게(제안 분석 11/7)
const STEPS = ["name", "breed", "birthDate", "gender", "weight", "extras", "done"];
// [다음]이 회색일 때 왜 안 되는지 한 줄(11/11 점검 #9: 이유 없이 죽은 버튼)
const ONB_HINT = (key, form, breedQuery) =>
  ({
    breed: breedQuery.trim() && !form.breed ? "아래 칩을 눌러 견종을 정해 주세요" : "",
    birthDate: form.birthDate && form.birthDate > todayKey() ? "생일은 오늘까지만 고를 수 있어요" : "",
    weight: form.weight && !(Number(form.weight) > 0 && Number(form.weight) < 120) ? "체중은 0.1~120kg 사이로 적어 주세요" : "",
    extras: form.nextVaccine && form.nextVaccine < todayKey() ? "다음 접종일은 오늘 이후 날짜로 골라 주세요" : "",
  })[key] || "";
const QUESTION_STEPS = 6; // 진행 막대에 보이는 질문 수(name~extras)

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
  const [step, setStep] = useState(saved.step || 0);
  const [form, setForm] = useState(saved.form || { name: "", breed: "", birthDate: "", ageEstimated: false, gender: "", neutered: false, weight: "" });
  const [breedQuery, setBreedQuery] = useState("");
  const [invite, setInvite] = useState("");
  const [inviteError, setInviteError] = useState("");
  useEffect(() => trackAct("setup"), []); // 첫날 흐름: 소개를 넘기고 이름 적기 화면까지 왔나
  const [dog, setDog] = useState(null);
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
    if (restore && STEPS.indexOf(key) <= STEPS.indexOf("weight")) saveProgress({ step, form });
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
    gender: Boolean(form.gender),
    weight: !form.weight || (Number(form.weight) > 0 && Number(form.weight) < 120), // 프로필 편집과 같은 범위
    extras: !form.nextVaccine || form.nextVaccine >= todayKey(),
  }[key];

  function next() {
    if (key === "weight") {
      // 필수 정보가 다 모였으니 여기서 저장
      const created = createDog(form);
      saveDog(created);
      trackAct("dog"); // 첫날 흐름 통계(12/4): 등록을 끝낸 순간 — 예전엔 다음에 앱을 열 때만 "강아지 있음"으로 셌음
      if (created.weight) addWeightRecord(created.id, { weightKg: created.weight, measuredAt: `${localNow()}:00`, note: "처음 등록" });
      setDog(created);
      if (restore) clearProgress();
    }
    if (key === "extras" && dog) {
      const usual = (form.usual || "").trim(), hospital = (form.hospital || "").trim();
      if (usual || hospital || form.living === "family") {
        const next = { ...dog, ...(usual && { usual }), ...(hospital && { hospital }), ...(form.living === "family" && { living: "family" }) };
        saveDog(next);
        setDog(next);
      }
      if (form.nextVaccine) saveEvent(dog.id, form.nextVaccine, { title: "다음 접종", kind: "vaccine", alarm: "eve" });
    }
    setStep((s) => s + 1);
  }



  const QUESTIONS = {
    name: "안녕! 내 이름은 뭐야?",
    breed: `나는 ${name}! 무슨 견종이야?`,
    birthDate: `${name} 생일은 언제야?`,
    gender: `${josa(name, "은", "는")} 남자야, 여자야?`,
    weight: `지금 ${name} 몸무게는 얼마야?`,
    extras: `${josa(name, "은", "는")} 평소에 어때? 병원도 알려 줘!`,
    done: `안녕! 나 ${nameCall(name)}.\n매일 "오늘 어땠어?"만 물어볼게!`,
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
        {step > 0 && key !== "done" && key !== "extras" ? ( /* 몸무게 다음엔 강아지가 이미 저장돼서 뒤로 가면 두 번 만들어짐 — 숨김 */
          <button type="button" className="onb-skip" onClick={back}>
            ← 이전
          </button>
        ) : (
          <span />
        )}
        {step < QUESTION_STEPS && (
          <div className="onb-progress" aria-label={`${step + 1}/${QUESTION_STEPS}`}>
            <div style={{ width: `${((step + 1) / QUESTION_STEPS) * 100}%` }} />
          </div>
        )}
      </div>

      <div className="onb-setup">
        <div className="onb-speech">{QUESTIONS[key]}</div>
        <DogAvatarVideo state="idle" height={key === "done" ? 240 : 150} breed="pomeranian" />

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
          {key === "name" && supabase && (
            <div style={{ marginTop: 18, textAlign: "left" }}>
              <label htmlFor="onb-invite" style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>
                가족 초대 코드 <span className="faint">(선택)</span>
              </label>
              <input
                id="onb-invite"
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

          {key === "gender" && (
            <>
              <div style={{ display: "flex", gap: 8 }}>
                {[
                  ["male", "남자 ♂"],
                  ["female", "여자 ♀"],
                ].map(([g, label]) => (
                  <button key={g} type="button" className="chip" style={{ ...chip(form.gender === g), flex: 1, padding: "12px 0" }} onClick={() => update("gender", g)}>
                    {label}
                  </button>
                ))}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
                <input type="checkbox" checked={form.neutered} onChange={(e) => update("neutered", e.target.checked)} style={{ width: 18, height: 18 }} />
                중성화 했어요
              </label>
            </>
          )}

          {key === "extras" && (
            <div className="onb-extras">
              {/* 비동거 보호자(11/12): 강아지가 가족 집에 있으면 하루 체크 대신 가족 초대 말풍선으로 간다 */}
              <div className="field"><span>{josa(name, "은", "는")} 지금 어디에 있어요?</span></div>
              <div className="chip-wrap" style={{ margin: "-6px 0 14px" }}>
                {[["together", "나랑 같이 살아요"], ["family", "가족(본가) 집에 있어요"]].map(([v, label]) => (
                  <button key={v} type="button" className={`seg${(form.living || "together") === v ? " on" : ""}`} aria-pressed={(form.living || "together") === v} onClick={() => update("living", v)}>{label}</button>
                ))}
              </div>
              <label className="field">
                <span>평소 모습 (선택)</span>
                <textarea rows={2} maxLength={200} value={form.usual || ""} onChange={(e) => update("usual", e.target.value)} placeholder="예: 하루 두 번 다 먹음, 변 하루 2번, 산책 30분" />
              </label>
              <label className="field">
                <span>다니는 동물병원 (선택)</span>
                <input value={form.hospital || ""} onChange={(e) => update("hospital", e.target.value)} placeholder="예: 행복동물병원" />
              </label>
              <label className="field">
                <span>다음 접종일 (선택)</span>
                <input type="date" min={todayKey()} value={form.nextVaccine || ""} onChange={(e) => update("nextVaccine", e.target.value)} />
              </label>
              <p className="faint" style={{ margin: 0 }}>평소 모습은 다른 날과 비교하는 기준이 되고, 병원용 기록에도 들어가요. 접종일은 전날 저녁에 알려 드려요.</p>
            </div>
          )}

          {key === "weight" && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="number" inputMode="decimal" step="0.1" value={form.weight} onChange={(e) => update("weight", e.target.value)} placeholder="예: 3.2" />
                <span style={{ fontWeight: 700 }}>kg</span>
              </div>
              {form.weight && !valid && <p className="error-text" style={{ marginTop: 6 }}>0.1~120kg 사이로 적어 주세요.</p>}
              <p className="faint" style={{ marginTop: 6 }}>모르면 건너뛰어도 돼요. 사료·알레르기 같은 정보는 나중에 우리 아이 탭에서 적을 수 있어요.</p>
            </>
          )}

        </div>
      </div>

      <div className="onb-bottom">
        {key === "done" ? (
          <button type="button" className="btn-primary" onClick={() => onRegistered(dog)}>
            {josa(name, "이랑", "랑")} 시작하기
          </button>
        ) : (
          <>
            {joining ? (
              <button type="button" className="btn-primary" disabled={busy} onClick={joinFamily}>
                {busy ? "확인하는 중…" : "가족 강아지와 연결하기"}
              </button>
            ) : (
              <>
                <button type="button" className="btn-primary" disabled={!valid} onClick={next}>
                  다음
                </button>
                {!valid && ONB_HINT(key, form, breedQuery) && <p className="subtle" style={{ margin: "8px 0 0", textAlign: "center" }}>{ONB_HINT(key, form, breedQuery)}</p>}
              </>
            )}
            {key === "extras" && !(form.usual || form.hospital || form.nextVaccine) && (
              <button type="button" className="btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={next}>
                나중에 할게요
              </button>
            )}
            {key === "weight" && !form.weight && (
              <button type="button" className="btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={next}>
                건너뛰기
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}


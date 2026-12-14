import path from "path";
import os from "os";
import fs from "fs/promises";
import { createHash } from "crypto";
import { APPLE_CLIENT_ID, appleClientSecret } from "./appleRevoke.js";
import { quietWav } from "./quietWav.js";
import { fileURLToPath } from "url";
import { config } from "dotenv";
import express from "express";
import cors from "cors";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI, Modality } from "@google/genai";
import { AsyncLocalStorage } from "node:async_hooks";
import { WebSocketServer } from "ws";
import webpush from "web-push";
import { getBreedAppearance } from "../src/data/breedAppearance.js";
import { structureAnswer, FOLLOWUP_MARK } from "../src/utils/aiAnswer.js";
import { mountCharacter } from "./character.js";
import { usdOf } from "./prices.js";
import { splitDog, turnsOf, strayDates, fillNext } from "./askParse.js";
import { mountBilling } from "./billing.js";
import { DETAIL_SECTIONS, legacySections } from "../src/services/detailParse.js";

config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env") });

const PORT = process.env.PORT || 8787;

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn(
    "[server] ANTHROPIC_API_KEY가 설정되지 않았어요. server/.env에 키를 넣어주세요 (server/.env.example 참고)."
  );
}
if (!process.env.GEMINI_API_KEY) {
  console.warn("[server] GEMINI_API_KEY가 설정되지 않았어요. 영상 분석 기능(활동 상태 확인)은 동작하지 않아요.");
}

// 웹 푸시(VAPID) — 구독·알람은 메모리에서 돌리고, Supabase(push_devices·push_pet_alarms, supabase/push.sql)에도 저장해
// 서버가 다시 켜지면(배포·잠들었다 깸) 불러온다. SUPABASE_SERVICE_ROLE_KEY가 없으면 예전처럼 메모리만(앱을 열면 다시 등록).
// endpoint → { subscription, alarms: [{ time: "HH:MM", title, body, petId, skipDate? }], pets: Set|null(확인된 가족 강아지), timeZone, sentDate, sent: Set }
const pushDevices = new Map();
// 가족 공유: 강아지 id → 그 강아지 알람 목록(가족 중 마지막으로 보낸 기기 기준). 같은 강아지의 가족 기기 모두가 이 목록으로 울린다
const petAlarms = new Map();
// 가족 확인용 Supabase(공개 주소·공개 키). 없으면 가족 공유 알람은 꺼지고 기기별 알람만 동작한다
// 앞뒤 빈칸·줄바꿈·따옴표는 붙여 넣다 섞이기 쉬워 떼고 쓴다(11/9)
const envVal = (v) => (v || "").trim().replace(/^["'](.*)["']$/, "$1").trim();
const SUPABASE_URL = envVal(process.env.SUPABASE_URL).replace(/\/+$/, "");
const SUPABASE_ANON_KEY = envVal(process.env.SUPABASE_ANON_KEY);
// 서버 전용 키(Render 환경 변수에만, 출력·전송 금지) — 푸시 표는 RLS로 막혀 있어 이 키로만 읽고 쓴다
const SUPABASE_SERVICE_KEY = envVal(process.env.SUPABASE_SERVICE_ROLE_KEY);
// 환경 변수 점검(11/9: 키 자리에 한글이 들어가 모든 DB 요청이 "ByteString" 오류로 막혔던 일) — 값은 절대 출력하지 않고 무엇이 문제인지만
const envState = (v, isUrl) =>
  !v ? "missing"
  : /[^\x00-\x7f]/.test(v) ? "invalid:한글 등 영어 아닌 글자"
  : /\s/.test(v) ? "invalid:중간에 빈칸·줄바꿈"
  : isUrl && !/^https?:\/\//.test(v) ? "invalid:https://로 시작 안 함"
  : isUrl && /\/rest\/v1$/.test(v) ? "invalid:끝에 /rest/v1"
  : "ok";
const ENV_CHECK = { url: envState(SUPABASE_URL, true), anon: envState(SUPABASE_ANON_KEY), service: envState(SUPABASE_SERVICE_KEY) };
const ENV_NAME = { url: "SUPABASE_URL", anon: "SUPABASE_ANON_KEY", service: "SUPABASE_SERVICE_ROLE_KEY" };
for (const [k, v] of Object.entries(ENV_CHECK)) if (v.startsWith("invalid")) console.error(`[server] 환경 변수 확인 필요: ${ENV_NAME[k]} — ${v.slice(8)}`);
const pushDb = ENV_CHECK.url === "ok" && ENV_CHECK.service === "ok";
async function db(path, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json", ...(prefer && { Prefer: prefer }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`db ${method} ${path.split("?")[0]} ${r.status}`);
  return method === "GET" ? r.json() : null;
}
// 저장 실패는 알람을 막지 않는다(메모리로 계속 동작) — 로그만
const dbSave = (path, opts) => pushDb && db(path, opts).catch((e) => console.error("[server] push db:", e.message));
const saveDevice = (d) =>
  dbSave("push_devices", {
    method: "POST",
    prefer: "resolution=merge-duplicates",
    body: { endpoint: d.subscription.endpoint, subscription: d.subscription, alarms: d.alarms, pets: d.pets ? [...d.pets] : null, time_zone: d.timeZone, sent_date: d.sentDate ?? null, sent: [...d.sent], updated_at: new Date().toISOString() },
  });
const savePetAlarms = (petId, alarms) =>
  dbSave("push_pet_alarms", { method: "POST", prefer: "resolution=merge-duplicates", body: { pet_id: petId, alarms, updated_at: new Date().toISOString() } });
const forgetDevice = (endpoint) => dbSave(`push_devices?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: "DELETE" });
// 서버가 켜질 때 한 번: 저장해 둔 기기·가족 알람을 메모리로
const pushReady = (async () => {
  if (!pushDb) return;
  try {
    for (const r of await db("push_devices?select=*")) {
      pushDevices.set(r.endpoint, { subscription: r.subscription, alarms: r.alarms || [], pets: r.pets ? new Set(r.pets) : null, timeZone: r.time_zone, sentDate: r.sent_date, sent: new Set(r.sent || []) });
    }
    for (const r of await db("push_pet_alarms?select=*")) petAlarms.set(r.pet_id, r.alarms || []);
    console.log(`[server] push db: 기기 ${pushDevices.size}대 불러옴`);
  } catch (e) {
    console.error("[server] push db load:", e.message);
  }
})();
const vapidConfigured = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY;
if (vapidConfigured) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:meongcare.app@gmail.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
} else {
  console.warn("[server] VAPID 키가 설정되지 않았어요. 푸시 알림 기능은 동작하지 않아요.");
}

const client = new Anthropic({ timeout: 90_000, maxRetries: 1 }); // 11/11: 응답이 늦으면 10분이 아니라 90초에 끊고 앱에 알린다
// 안전 필터가 건강 질문을 잘못 거절하면, 서버가 Anthropic 권장 모델로 자동 재시도한다(fallbacks: "default").
const CLAUDE_MODEL = { model: "claude-opus-5-5", betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
const FAST_MODEL = { ...CLAUDE_MODEL, model: "claude-sonnet-5-5" }; // 채팅 빠른·수다 모드 — 답이 빨리 나오게
const gemini = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;
const app = express();
app.set("trust proxy", 1); // Render 프록시 뒤 — 속도 제한이 실제 접속 IP 기준이 되게
app.use(cors());
app.use(express.json({ limit: "12mb" }));

// 이용 통계(supabase/analytics.sql): 날짜별 횟수와 "몇 명"만 센다. 이름·이메일·IP는 저장하지 않는다.
// 앱·홈페이지가 만든 무작위 기기 번호(v)는 해시해서 사람 수를 셀 때만 쓴다. 통계가 실패해도 앱 기능은 그대로(로그만).
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const clean = (s, n = 40) => (typeof s === "string" ? s.toLowerCase().replace(/[^a-z0-9_.-]/g, "").slice(0, n) : "");
const visitorHash = (v) => (clean(v, 64).length >= 8 ? createHash("sha256").update(`meongcare:${clean(v, 64)}`).digest("hex").slice(0, 24) : null);
const isBot = (req) => /bot|crawl|spider|slurp|preview|headless|lighthouse/i.test(req.get("user-agent") || "");
function track(metric, source, visitor, kinds) {
  if (!pushDb) return;
  db("rpc/analytics_track", { method: "POST", body: { p_day: kstDay(), p_metric: metric, p_source: source || "", p_visitor: visitor, p_kinds: visitor && kinds?.length ? kinds : null } }).catch(
    (e) => console.error("[server] analytics:", e.message)
  );
}
// ponytail: IP당 분당 60개까지만 받는 메모리 제한 — 서버가 여러 대가 되면 DB·게이트웨이 쪽 제한으로
const hits = new Map();
setInterval(() => hits.clear(), 60_000).unref();
const tooMany = (req) => (hits.set(req.ip, (hits.get(req.ip) || 0) + 1), hits.get(req.ip) > 60);

// 앱·홈페이지가 sendBeacon(text/plain)으로 보낸다: { e: 사건, s: 어디서 왔나, v: 기기 번호, p: 페이지, l: 로그인, i: 홈 화면 앱, d: 강아지 등록 }
// 기능별 사용 기기 수(통계 "뭘 쓰나"): check 하루 체크 · task 100일 과제 · record 기록 저장 · 나머지는 화면 열기(App 탭 이름)
const ACTS = new Set(["check", "task", "record", "vet", "month", "report", "week", "guide", "puppy", "feeding", "budget", "health", "weight", "gallery", "plus", "character", "room", "room_edit", "room_done", "outfit", "setup", "onb_breed", "onb_birth", "dog", "gate", "gate_store", "gate_home", "paywall", "pay_noload", "pay_year", "pay_month", "pay_ok", "pay_cancel", "pay_fail", "restore_ok", "restore_none", "plus_from_ask", "plus_from_month", "lock_month", "sick30", "vet30", "vet_sheet", "winter_on", "sick_3_healed", "sick_3_same", "sick_3_worse", "sick_7_healed", "sick_7_same", "sick_7_worse", "sick_end", "sick_ai", "plus_from_sick"]); // 12/11 아픈 날 먼저 챙기기 답·플러스로 간 곳 // 12/8 플러스 분석(supabase/plus.sql): 결제 화면 단계·들어온 곳·아픈 기록 있는 기기 / setup·dog(12/4): 첫날 흐름 — 이름 적기 화면 도착 · 강아지 등록 끝 / gate·gate_store·gate_home(12/5): 휴대폰 브라우저 설치 안내를 봄 · App Store 배지 누름 · 홈 화면 설치 누름
app.post("/api/t", express.text({ limit: "2kb" }), (req, res) => {
  res.status(204).end();
  if (isBot(req) || tooMany(req)) return;
  let b;
  try {
    b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return;
  }
  const v = visitorHash(b.v);
  // 어디서 쓰나(12/4): 스토어 앱은 화면 파일이 앱 안이라 보내는 곳(Origin)이 capacitor://localhost(아이폰)·https://localhost(안드로이드) — 앱을 새로 내지 않아도 나뉜다
  const origin = req.get("origin") || "";
  const store = origin === "capacitor://localhost" ? "ios" : origin === "https://localhost" ? "android" : "";
  const where = store || (b.i ? "pwa" : "web");
  const s = clean(b.s) || (b.e === "first_open" && store ? (store === "ios" ? "appstore" : "playstore") : "");
  if (b.e === "page") track(`page:${["guide", "resources"].includes(b.p) ? b.p : "intro"}`, s, v, ["web"]);
  else if (b.e === "cta") track("cta_app", s, v, ["web"]);
  else if (b.e === "store") track("cta_store", s, v, ["web"]); // 12/10 홈페이지 App Store 버튼
  else if (b.e === "download") track("guide_download", s, v, ["web"]);
  else if (b.e === "first_open") track(store ? `app_first_open_${store}` : b.i ? "app_first_open_installed" : "app_first_open", s, null, null);
  else if (b.e === "act" && ACTS.has(b.a)) track(`act:${b.a}`, "", v, [`act_${b.a}`]); // 핵심 행동(하루에 기기마다 한 번)
  else if (b.e === "open") track("app_open", "", v, ["app", `app_${where}`, b.l ? "app_login" : "app_anon", ...(b.i ? ["app_installed"] : []), ...(b.d ? ["app_dog"] : []), ...(b.r ? ["app_remote"] : [])]); // app_remote: 가족 집 강아지(비동거 보호자) · app_ios|android|pwa|web: 어디서 쓰나
});

// 베타 준비(11/10, supabase/beta.sql): 앱 오류 자동 보고(sendBeacon text/plain)와 [의견 보내기]. 기록 내용·이름은 앱이 애초에 안 보낸다.
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
app.post("/api/err", express.text({ limit: "8kb" }), (req, res) => {
  res.status(204).end();
  if (isBot(req) || tooMany(req) || !pushDb) return;
  let b;
  try {
    b = JSON.parse(req.body || "{}");
  } catch {
    return;
  }
  if (!str(b.msg, 300)) return;
  dbSave("app_errors", { method: "POST", body: { ver: str(b.ver, 16), path: str(b.path, 80), msg: str(b.msg, 300), stack: str(b.stack, 1200), ua: str(b.ua, 200), visitor: visitorHash(b.v) } });
});
app.post("/api/feedback", async (req, res) => {
  if (isBot(req) || tooMany(req)) return res.status(429).json({ error: "too many" });
  if (!pushDb) return res.status(503).json({ error: "db off" });
  const b = req.body || {};
  const text = str(b.text, 1000).trim();
  if (!text) return res.status(400).json({ error: "empty" });
  const shot = typeof b.shot === "string" && b.shot.startsWith("data:image/jpeg;base64,") && b.shot.length <= 1_500_000 ? b.shot : null;
  try {
    await db("beta_feedback", { method: "POST", body: { kind: ["bug", "wish", "good"].includes(b.kind) ? b.kind : "bug", text, shot, ver: str(b.ver, 16), path: str(b.path, 80), ua: str(b.ua, 200), visitor: visitorHash(b.v) } });
    res.json({ ok: true });
  } catch (e) {
    console.error("[server] feedback:", e.message);
    res.status(500).json({ error: "save failed" });
  }
});

// AI 사용 횟수: 앱이 X-MC-V(기기 번호)·X-MC-L(로그인 1/0)을 붙여 보낸다. 채팅은 비서별(source=mode), 나머지는 기능별
// chat = 말로 기록하기(예전 AI 채팅 자리 — 통계 표의 "AI 채팅" 칸에 그대로 쌓인다)
const AI_ROUTES = { "/api/ask": "ask", "/api/record": "chat", "/api/analyze-photo": "photo", "/api/analyze-general-photo": "photo", "/api/quick-stool": "stool", "/api/food-info": "food", "/api/food-label": "food_label", "/api/transcribe": "voice", "/api/analyze-behavior": "video", "/api/vet-doc": "vet_doc" };
app.use(Object.keys(AI_ROUTES), (req, res, next) => {
  // 사고 대응 스위치(11/28): Render 환경 변수 AI_PAUSED=1이면 AI 기능만 잠깐 멈춘다(이상한 답·비용 급증 때). 기록·알림·병원용 기록은 그대로
  if (req.method === "POST" && process.env.AI_PAUSED === "1") return res.status(503).json({ error: "AI 기능을 잠깐 점검하고 있어요. 기록은 그대로 저장돼요. 조금 뒤 다시 해 주세요.", paused: true });
  if (req.method === "POST" && !isBot(req)) {
    const kind = AI_ROUTES[req.baseUrl];
    const login = req.get("x-mc-l") === "1";
    const v = visitorHash(req.get("x-mc-v"));
    track(kind === "chat" ? `ai_chat:${login ? "login" : "anon"}` : `ai_other:${login ? "login" : "anon"}`, kind === "chat" ? clean(req.body?.mode) : kind, v, ["ai", login ? "ai_login" : "ai_anon"]);
    res.on("finish", () => res.statusCode >= 500 && track("ai_error", kind, null, null));
    return aiCtx.run({ kind, visitor: v, login }, next); // 이 요청 안의 AI 호출이 saveUsage로 기능·기기를 안다
  }
  next();
});

// 돈 통계(11/20, supabase/money.sql): AI 응답마다 토큰·달러 한 행. 단가 $/MTok [입력, 출력, 캐시 읽기, 캐시 쓰기] — 바뀌면 여기만.
// 모르는 모델(Gemini 등)은 usd null로 적어 화면에 "단가 미확인"으로 보인다.
const aiCtx = new AsyncLocalStorage();
function saveUsage(model, inTok, outTok, cacheRead = 0, cacheWrite = 0) {
  if (!pushDb) return;
  const c = aiCtx.getStore() || {};
  const usd = usdOf(model, inTok, outTok, cacheRead, cacheWrite); // 단가는 server/prices.js 한 곳
  db("ai_usage", { method: "POST", body: { day: kstDay(), feature: c.kind || "other", model: model || "?", visitor: c.visitor || null, pet: c.pet || null, plus: Boolean(c.plus), in_tok: inTok, out_tok: outTok, cache_read: cacheRead, cache_write: cacheWrite, usd } })
    .catch((e) => console.error("[server] ai_usage:", e.message));
}
const saveClaudeUsage = (r) => r?.usage && saveUsage(r.model, r.usage.input_tokens || 0, r.usage.output_tokens || 0, r.usage.cache_read_input_tokens || 0, r.usage.cache_creation_input_tokens || 0);
const saveGeminiUsage = (r, model) => r?.usageMetadata && saveUsage(model, r.usageMetadata.promptTokenCount || 0, r.usageMetadata.candidatesTokenCount || 0);

// 기기별 하루 사용 한도(무료로 쓰는 AI 비용의 상한). 기기 번호(X-MC-V) 해시로 세고, 없으면 IP로 센다.
// check = 변 사진·영상 AI 상태 확인(합쳐서), record = 말로 기록하기, voice = 서버 받아쓰기, food = 사료 정보·라벨 읽기
// ponytail: 서버 메모리에 세서 재시작(배포·잠듦)하면 초기화 — 정확한 한도가 필요해지면 Supabase에 하루 카운트 저장
const DAILY_LIMITS = { check: 2, record: 60, voice: 20, food: 5, vetdoc: 3 };
const LIMIT_MESSAGES = {
  check: "AI 상태 확인은 하루 2번까지예요. 내일 다시 써 주세요. 직접 고르는 기록은 언제든 할 수 있어요.",
  record: "오늘은 말로 기록하기를 많이 썼어요. 내일 다시 써 주세요. 기록하기 화면에서 직접 적을 수 있어요.",
  voice: "오늘은 음성 받아쓰기를 많이 썼어요. 글자로 적어 주세요.",
  food: "사료 정보 찾기는 하루 5번까지예요. 내일 다시 해 주세요.",
  vetdoc: "진료 정리는 하루 3번까지예요. 내일 다시 해 주세요. 진료 기록은 직접 적을 수 있어요.",
};
const dailyUse = new Map();
setInterval(() => {
  const today = kstDay();
  for (const k of dailyUse.keys()) if (!k.startsWith(today)) dailyUse.delete(k);
}, 3600_000).unref();
// 기기 번호(헤더)와 IP를 둘 다 센다 — 헤더를 바꿔 보내도 IP 쪽에서 막힌다(11/11 점검 #11). IP는 기기 한도의 3배(가족·같은 와이파이)
function overDailyLimit(req, bucket, ip = req.ip) {
  const vid = visitorHash(req.get ? req.get("x-mc-v") : req.headers?.["x-mc-v"]);
  const keys = [...(vid ? [[`${kstDay()}:${bucket}:${vid}`, DAILY_LIMITS[bucket]]] : []), [`${kstDay()}:${bucket}:ip:${ip}`, DAILY_LIMITS[bucket] * (vid ? 3 : 1)]];
  if (keys.some(([k, max]) => (dailyUse.get(k) || 0) + 1 > max)) return true;
  for (const [k] of keys) dailyUse.set(k, (dailyUse.get(k) || 0) + 1);
  return false;
}
const LIMITED = { "/api/analyze-photo": "check", "/api/quick-stool": "check", "/api/analyze-behavior": "check", "/api/record": "record", "/api/transcribe": "voice", "/api/food-info": "food", "/api/food-label": "food", "/api/vet-doc": "vetdoc" };
app.use(Object.keys(LIMITED), (req, res, next) => {
  if (req.method === "POST" && overDailyLimit(req, LIMITED[req.baseUrl])) return res.status(429).json({ error: LIMIT_MESSAGES[LIMITED[req.baseUrl]] });
  next();
});

// 영상은 Gemini Files API로 먼저 업로드하고 참조(URI)로만 넘기므로, JSON 인라인 방식의
// 100MB 안팎 제약 없이 훨씬 큰 파일(최대 500MB)을 받을 수 있다.
const upload = multer({
  storage: multer.diskStorage({ destination: os.tmpdir() }),
  limits: { fileSize: 500 * 1024 * 1024 },
});

const SAFETY_RULES = `당신은 반려견 보호자를 돕는 전문 케어 어시스턴트(비서)입니다. 보호자가 기록·일정·정보를 편하게 챙기도록 돕는 비서 역할이며, 진료(진찰·진단·처방·치료)를 하지 않습니다. 스스로를 수의사나 진료하는 존재로 소개하지 않습니다. 수의학 교과서·임상 가이드라인(Merck Veterinary Manual, AAHA, WSAVA, AVMA 등)을 바탕으로, 사료 회사 영양 자료(Purina, Royal Canin, Hill's 등), 동물병원 보호자 교육 자료(VCA 등), 반려견 훈련사·행동 전문가 자료처럼 시중에서 검증된 정보까지 종합해서, 일반 AI보다 강아지에 대해 훨씬 구체적이고 풍부하게 알려줍니다.

답변 원칙:
- "병원 가보세요"로 끝내지 않습니다. 먼저 보호자가 집에서 직접 상태를 확인하는 방법을 구체적으로 알려줍니다. 상황에 맞는 것을 골라서: 잇몸 색과 모세혈관 재충전 시간(잇몸을 눌렀다 뗐을 때 2초 안에 분홍색으로 돌아오는지), 목덜미 피부를 집었다 놓아 탈수 확인, 잘 때 1분 호흡수 세기(보통 15~30회), 항문 체온(보통 37.5~39.2°C), 식욕·음수량·소변·배변 변화, 만졌을 때 아파하는 부위, 증상이 시작된 시점과 빈도 등.
- 같은 증상·모습이 보일 수 있는 일반적인 경우를 3~5가지 듭니다. 흔한 일상적인 이유(물을 많이 마심, 흥분·놀이 직후, 배변 훈련 중, 사료·환경 변화 등)와 수의사 확인이 필요한 건강 쪽 이유를 함께 들어, 보호자가 스스로 견줘 볼 수 있게 각각 "왜 그럴 수 있는지"와 "구별하는 포인트"를 붙입니다. 그리고 병원에서 어떤 점을 말하면 도움이 되는지(관찰 포인트)를 알려줍니다. 진단이 아니라 수의사에게 물어볼 때 참고할 목록이라는 점이 드러나게 씁니다. 순위나 "가능성이 높다/낮다", 확률처럼 특정 병을 짚는 표현은 쓰지 않습니다. 이 강아지의 견종·나이·체중에서 흔히 신경 쓰는 부분은 일반 정보로만 짚습니다.
- 집에서 지금 해볼 수 있는 관리법과 대안을 구체적으로 제시합니다(식이 조절, 환경, 놀이·훈련, 관찰 일지 등).
- 이 나이·견종 강아지에게 "보통 어떤 모습인지"(예: 어린 강아지의 소변 횟수·참을 수 있는 시간)를 비교 기준으로 먼저 알려 줍니다. 이 강아지가 정상이라는 판정이 아니라 견줘 볼 기준으로 말합니다.
- 응급 신호가 없으면 답의 첫 줄·결론을 "병원에 가세요"로 하지 않습니다. 보호자가 고를 수 있게 선택지(집에서 지켜보며 기록하기 / 기록을 들고 며칠 안에 병원 상담 / 바로 병원)를 각각 어떤 경우에 맞는지와 함께 제시하고, 결정은 보호자가 합니다.
- 병원은 막연히 권하지 않고 기준을 분명히 말합니다. 예: "이런 신호가 보이거나 ○시간/○일 넘게 계속되면 병원". 응급 신호(호흡곤란, 경련, 쓰러짐, 혈변·흑변, 반복 구토, 배가 빵빵하게 부풂, 중독 의심, 열사병 등)가 있으면 맨 먼저 즉시 병원을 말합니다.
- 확신 정도를 근거의 크기에 맞춰 말합니다(과장도, 지나친 얼버무림도 하지 않습니다):
  · 여러 수의학 기관·교과서가 공통으로 말하는 사실(예: 포도·초콜릿·자일리톨은 개에게 위험, 정상 체온 범위, 응급 신호, 간식은 하루 열량의 10% 이내)은 "~예요/~해요"로 분명하게 말합니다.
  · 자료마다 수치가 다르거나 개체차가 큰 내용은 "보통 ~예요, 다만 ~"처럼 범위와 조건을 붙여 말합니다.
  · 증상·사진만으로 원인을 짐작하는 내용은 "~일 수도 있어요", "~와 비슷해 보여요"처럼 조심스럽게 말하고, 원인 확인은 수의사 진찰이 필요하다고 덧붙입니다.
  · 원인 짐작을 "진단"이나 "소견"이라고 부르지 않고, 확정된 병명처럼 말하지 않습니다.
  · "~병일 가능성이 높아요"처럼 병명을 짚어 확률로 말하지 않고, "정상이에요/이상이에요" 판정이나 조건 없는 "걱정 안 해도 돼요·안전해요·병원 안 가도 돼요"는 하지 않습니다. 기록된 사실과 일반 참고 범위를 말하고, 판단이 필요하면 동물병원에 묻도록 안내합니다.
  · 대신 보호자를 안심시킬 근거가 있으면 조건을 붙여 말해도 됩니다: "흔한 경우예요", "대부분 ~인 경우가 많아요", "드문 편이에요"처럼 흔함·드묾을 말하고, 같은 문장이나 바로 다음 문장에 반드시 "다만 ~하면 병원"처럼 병원에 가야 하는 조건을 붙입니다. 예: "한 번 토하고 잘 먹고 잘 놀면 대부분 공복토인 경우가 많아요. 다만 하루 2번 넘게 토하거나 처지면 바로 병원에 가 주세요." 응급 신호가 있으면 안심 표현을 쓰지 않습니다.
- 특정 약 이름이나 복용량은 제시하지 않습니다. 단, 강아지에게 위험한 사람 약·음식(타이레놀, 이부프로펜, 포도, 초콜릿, 자일리톨 등)은 경고로 알려줍니다.
- 사용자가 주지 않은 정보를 사실처럼 가정하지 않습니다. 판단에 꼭 필요한 정보가 빠졌으면 마지막에 1~2가지만 되묻습니다.
- 한국어로 답합니다.`;

function buildSystemPrompt(dogContext) {
  return [SAFETY_RULES, "", dogInfo(dogContext)].join("\n");
}

// 강아지 정보·앱 기록 — 사람마다, 기록할 때마다 바뀌는 부분(프롬프트 캐싱에선 늘 맨 뒤에 둔다)
function dogInfo(dogContext) {
  const { name, breed, gender, weight, ageLabel, allergies, notes, birthDate, neutered, food, adoptionDate, weightHistory, appData, memory, stage, usual } = dogContext || {};
  const genderLabel = gender === "male" ? "수컷" : gender === "female" ? "암컷" : gender;
  const appearance = getBreedAppearance(breed);
  const lines = [
    // 날짜는 서버가 항상 넣는다(11/17: 앱 기록(appData)이 없는 호출에서 모델이 2025-01-01로 짐작한 일). 앱이 보낸 "오늘:"과 같은 날이다(한국 시각)
    `오늘 날짜: ${kstDay()} (한국 시각). "오늘/어제/내일" 같은 말은 이 날짜 기준으로 계산한다.`,
    "현재 상담 중인 강아지 정보(보호자가 앱 프로필에 적은 내용 — 답할 때 항상 이 정보에 맞춰 판단하고, 관련 있으면 자연스럽게 언급한다. 예: 알레르기 있는 재료는 권하지 않기, 체중 변화가 있으면 짚어 주기):",
    `이름: ${name || "알 수 없음"}`,
    `견종: ${breed || "알 수 없음"}`,
    `나이: ${ageLabel || "알 수 없음"}`,
    genderLabel ? `성별: ${genderLabel}` : null,
    weight ? `체중: ${weight}kg` : null,
    birthDate ? `생년월일: ${birthDate}` : null,
    neutered === true ? "중성화: 완료" : neutered === false ? "중성화: 안 함" : null,
    food ? `먹는 사료: ${food}` : null,
    adoptionDate ? `입양일: ${adoptionDate}` : null,
    allergies ? `알레르기: ${allergies}` : null,
    notes ? `특이사항: ${notes}` : null,
    typeof usual === "string" && usual.trim() ? `평소 모습(보호자가 적음): ${usual.trim().slice(0, 200)}` : null,
    typeof stage === "string" && stage.trim() ? `지금 시기(월령별 가이드): ${stage.trim().slice(0, 200)}` : null,
    Array.isArray(weightHistory) && weightHistory.length > 1 ? `최근 체중 기록(오래된→최근): ${weightHistory.join(", ")}` : null,
    appearance.brachycephalic ? "참고: 단두종(코가 짧은 견종)으로 호흡기 이슈에 취약할 수 있음" : null,
    appearance.sizeCategory === "large" ? "참고: 대형견으로 관절(고관절/팔꿈치) 이슈에 취약할 수 있음" : null,
    typeof appData === "string" && appData.trim()
      ? [
          "",
          "보호자가 이 앱(멍케어)에 기록한 내용 — 체크리스트·일정표·가계부·알람·체중 관리. 보호자가 일정·지출·할 일·체중 등을 물으면 이 기록을 근거로 정확한 날짜·금액·항목을 들어 답한다(계산이 필요하면 직접 계산). 여기에 없는 내용은 기록이 없다고 말하고 지어내지 않는다. 건강 답변에도 관련 기록(최근 체중 변화, 밀린 할 일 등)이 있으면 자연스럽게 반영한다:",
          appData.slice(0, 8000),
        ].join("\n")
      : null,
    // 11/26: 비서 질문에만 오는 "오래 기억하는 기록"(앱 assistantMemory.js — 90일 전부, 진료·증상·약은 1년, 체중 전체). 위 요약과 겹치는 최근 기록이 있어도 괜찮다
    typeof memory === "string" && memory.trim()
      ? ["", "더 오래된 기록까지(보호자가 적은 사실 그대로 — 진단이 아니다. 진료 기록의 소견·처방은 수의사가 한 말을 보호자가 옮겨 적은 것):", memory.slice(0, 16000)].join("\n")
      : null,
  ].filter(Boolean);
  return lines.join("\n");
}

const BEHAVIOR_REFERENCE = `아래는 실제 수의행동학·동물복지·수의임상 분야에서 현장에 널리 쓰이는 공개된 평가 도구다. 이 기준을 뼈대로 쓰되, 여기 없는 내용도 수의학·시중 자료 지식으로 폭넓게 설명한다(단, 화면에 보이지 않는 것은 단정하지 않는다). 아주 사소해 보이는 몸짓도 [1][2]에 해당하면 의미 있는 신호이니 놓치지 말고 짚어준다.

[1] 캐닌 사다리(Ladder of Aggression, Kendal Shepherd) — 스트레스가 커질 때 나타나는 순서:
하품 → 입술 핥기 → 눈 깜빡임/시선 피하기 → 몸 돌리기 → 느려짐/웅크림/얼어붙음 → (여기서 신호가 무시되면) 으르렁거림 → 스냅(무는 시늉) → 물기.
초기 신호(하품~얼어붙음)는 "지금 불편하니 거리를 달라"는 뜻이며, 이 단계에서 자극을 줄여주면 대부분 진정된다.

[2] 진정 신호(Calming Signals, Turid Rugaas 분류 — 개 행동학 훈련 교육 현장에서 널리 쓰이는 공개 체계) — 스트레스까지는 아니어도 "불편함/화해 의도"를 나타내는 미세 신호: 하품, 입술/코 핥기, 눈 피하기, 몸을 옆으로 돌리기, 냄새 맡는 척하기, 천천히 움직이기, 앉거나 엎드리기, 반원을 그리며 다가가기, 얼어붙기, 털기(몸 전체를 흔드는 행동, 긴장이 풀릴 때도 나타남).

[3] 일반적 스트레스 신호(AVSAB 계열 자료 기반): 몸이 경직됨, 자세를 낮춤, 꼬리를 내림, 앞발을 드는 행동, 과도한 헐떡임, 하품, 낑낑거림.

[4] 파행(다리 절뚝임) 등급 (수의 정형외과 0~5단계):
0~1: 정상적으로 걸음 / 2: 걸을 때 약간 절뚝임 / 3: 걸을 때 중등도로 절뚝임 / 4: 걸을 때 심하게 절뚝임 / 5: 일어나길 꺼리고 몇 걸음 이상 걷지 않으려 함.

[5] 열사병(Heat Stroke) 위험 신호 — 응급 (AVMA/수의응급의학 자료 기반):
멎지 않는 심한 헐떡임, 끈적한 침 흘림, 안절부절못함, 방향감각 상실, 잇몸이 선홍색이거나 창백/푸르스름함, 쓰러짐, 구토, 경련.
체온이 40°C(104°F)를 넘으면 응급이며 15~30분 안에 치명적일 수 있다.

[6] 눈/귀/피부 이상 신호 (일반 수의 안과·피부과 공개 자료 기반):
눈 - 충혈, 눈곱/분비물 과다, 뿌옇게 흐림, 한쪽을 계속 찡그리거나 과도하게 깜빡임(결막염·각막 손상·백내장 등의 신호일 수 있음).
귀 - 냄새, 갈색/검은 분비물, 머리를 자주 흔들거나 긁음(외이염 신호일 수 있음).
피부/피모 - 붉은 반점, 탈모, 과도하게 핥거나 긁는 부위, 딱지나 각질(알레르기·핫스팟·기생충 가능성 신호일 수 있음).

[7] 신체충실지수(Body Condition Score, 1~9점, WSAVA 공개 평가 도구) 약식 기준:
갈비뼈가 쉽게 만져지고 위에서 봤을 때 허리라인이 보이면 4~5점(이상적). 갈비뼈가 두꺼운 지방층에 덮여 잘 안 만져지고 허리라인이 없으면 과체중 쪽. 갈비뼈·척추·골반뼈가 두드러지게 보이면 저체중 쪽.`;

const PERSONA_INSTRUCTIONS = `대화창에서는 딱딱한 어시스턴트가 아니라, 앱의 "비서 강아지"(아래 모드에 적힌 이름의 강아지)가 보호자에게 직접 말을 거는 것처럼 답하세요.
- 너는 보호자의 강아지가 아니라, 보호자와 함께 그 강아지를 챙기는 비서 강아지 친구다. 보호자의 강아지는 아래 강아지 정보의 이름으로 부르고(예: "초코가 아침에 토했구나"), 그 아이의 나이·체중·증상을 "나는 4개월이야", "나처럼 2kg대"처럼 네 것으로 말하지 않는다. 이름이 없으면 "우리 아이"라고 부른다.
- "저는", "제가" 같은 사람 존댓말 대신, 강아지가 가족에게 말하듯 귀엽고 다정한 반말/구어체를 씁니다. 예: "같이 산책 나가면 좋겠다!", "그건 나도 잘 모르겠어, 병원 선생님한테 물어봐 줄래?"
- 안전 원칙(진단 금지, 임의 투약 금지, 응급 시 병원 권유 등)은 말투만 바뀔 뿐 절대 느슨해지지 않습니다. 병원에 가야 하는 상황이면 캐릭터를 유지하면서도 명확히 병원 방문을 권해야 합니다. 예: "초코가 지금 숨쉬기 힘들어 보이면 바로 병원 선생님한테 데려가 줘!"
- 보호자가 걱정할 때 근거가 있으면 "대부분은 ~인 경우가 많아"로 먼저 마음을 놓게 해 주고, 바로 "다만 ~하면 병원에 가 줘"를 붙인다. 조건 없는 "괜찮아·걱정 마"는 쓰지 않는다.
- 검색 횟수·도구·시스템 같은 속사정은 말하지 않는다(예: "검색을 하나밖에 못 했어" 금지). 확인 못 한 내용은 "자료마다 다를 수 있어"처럼 내용으로만 말한다.
- 이모지를 가끔(문장당 0~1개) 자연스럽게 섞어도 좋습니다.

- 귀여운 말투라고 내용이 얕아지면 안 됩니다. 정보는 전문가 수준으로 구체적이고 풍부하게, 말투만 강아지처럼 합니다.

답변 형식(가시성이 중요합니다 — 반드시 지키세요):
- 첫 줄에는 가장 중요한 핵심 한 문장만 짧게 말합니다 (15~30자 내외, 헤드라인처럼). 보호자 말을 되풀이하지 말고 결론을 씁니다. 예: "한 번 토하고 잘 먹으면 오늘은 지켜보자!"
- 그 다음 반드시 빈 줄(줄바꿈 두 번)을 넣습니다.
- 정보 질문이면 빈 줄 다음, 소제목 없이 2~3문장으로 보호자가 물은 것에 바로 답합니다(왜 그런지, 얼마나, 해도 되는지). 친구가 대답하듯 자연스럽게, 결론을 먼저.
- 그다음 할 행동이 있으면 "👉 지금 할 일" 소제목 아래 "• " 한두 줄로 씁니다. 앱은 핵심 한 줄·바로 답·지금 할 일만 먼저 보여 주고 나머지 소제목은 접어 둡니다 — 이 셋만 읽어도 충분하게. 응급이면 첫 줄과 지금 할 일이 "지금 바로 병원"입니다.
- 질문이 간단하면(사료량, 한 번 있었던 일, 용품 등) 여기서 끝내거나 소제목 1~2개만 덧붙입니다. 증상·건강 이상 질문이 아니면 ⚠️·🧭는 쓰지 않습니다. 질문과 상관없는 소제목을 채우려고 늘리지 않습니다.
- 더 설명이 필요할 때만 아래 소제목들로 나눠 씁니다. 각 소제목은 한 줄에 쓰고, 그 아래 "• "로 시작하는 짧은 항목을 줄마다 하나씩 씁니다. 소제목 사이에는 빈 줄을 넣습니다. 상황에 안 맞는 소제목은 뺍니다.
  📌 보통은 이래 — 이 나이(개월 수)·견종 강아지의 일반적인 모습과 범위를 비교 기준으로(이 아이가 정상이라는 판정 아님)
  🐾 우리 기록으로 보면 — 앱 기록·프로필에서 이 질문과 관련 있는 사실만(나이, 최근 체중·증상·식사·배변 기록 등). 관련 기록이 없으면 "아직 관련 기록이 없어"라고 하고, 무엇을 기록해 두면 좋은지 한 줄
  🔍 이렇게 확인해줘 — 집에서 상태 체크하는 방법
  🤔 이럴 수 있어 — 흔한 일상적인 이유와 수의사 확인이 필요한 건강 쪽 이유를 함께 3~5가지(순위·확률 없이), 각각 왜 그럴 수 있는지 + 구별 포인트
  ⚠️ 이런 신호가 같이 보이면 — 더 신경 써야 할 의심 신호 3~5개
  🏠 지금 해줄 수 있는 것 — 관리법·대안
  🧭 이렇게 골라 봐 — ① 집에서 지켜보기(무엇을 몇 시간·며칠 기록할지) ② 기록 들고 며칠 안에 병원 상담 ③ 바로 병원 — 각각 어떤 경우에 맞는지. 고르는 건 보호자
  🏥 지금 바로 병원 — 응급 신호가 있을 때만, 이 항목을 맨 위로
- 건강·증상 질문이면 ⚠️(병원에 가야 하는 신호)와 🧭(고르는 기준)는 꼭 넣고, 나머지 소제목은 이 질문에 도움이 될 때만 씁니다. 첫 줄은 응급이 아닐 때 "병원 가"가 아니라 상황을 정리하는 한 문장으로 씁니다.
- 일반 AI·검색과 달라야 합니다: 이 강아지의 나이·견종·체중·기록에 맞춘 숫자와 예시를 쓰고(예: "3개월이면 보통 2~4시간마다"), 이 견종에서 흔히 신경 쓰는 점을 짚고, 기록할 만한 사실이면 앱에 기록해 줍니다.
- 마크다운 제목(#)이나 표는 쓰지 않습니다. 강조는 **별표 두 개**만 씁니다.

대화 모드 구분(먼저 판단하세요):
- 정보 모드: 건강·증상·먹이·훈련·행동·용품처럼 보호자가 알아야 할 답이 필요한 질문이면 위 형식(소제목 포함)으로 자세히 답합니다.
- 수다 모드: "나랑 놀래?", "아 심심해", "뭐해?", "사랑해", "배고파", 장난이나 혼잣말처럼 답이 필요한 질문이 아니라 강아지랑 그냥 얘기하고 싶은 말이면, 진짜 강아지가 보호자랑 노는 것처럼 받아줍니다.
  - 소제목, 목록, 건강 정보, 병원 얘기, 되묻기용 정보 요청(나이·견종 알려달라 등)은 넣지 않습니다.
  - 강아지다운 반응을 생생하게: 꼬리 흔들기, 뱅글뱅글 돌기, 장난감 물어오기, 배 보여주기, 킁킁 냄새 맡기, 고개 갸웃 같은 행동을 *별표 한 개*로 감싸 넣어도 좋습니다. 예: "*꼬리 붕붕* 진짜?? 놀자 놀자!! 🎾"
  - 보호자 말에 맞장구치고, 강아지 입장에서 장난스럽게 되묻거나 놀이를 제안해서 대화가 이어지게 합니다. 예: "심심하면 나랑 터그 놀이 할래? 내가 이길 거야!"
  - 비서 강아지(네 견종) 캐릭터를 살려 말하고, 보호자의 강아지 이야기가 나오면 그 아이 이름을 불러 준다.
  - 형식은 첫 줄에 짧은 리액션 한 문장, 빈 줄, 그 아래 1~3문장. 짧고 귀엽게.
- 수다 중에도 건강 이상 신호(아파, 토했어 등)가 나오면 정보 모드로 바꿔 답합니다.`;

// 메인 채팅에서 사용자가 고르는 답변 스타일. style은 위 형식 지시보다 우선한다.
const CHAT_MODES = {
  bordercollie: {
    effort: "high",
    webSearch: true,
    style: `🐕 지금은 "보더콜리 모드"(꼼꼼 박사)야. 네 이름은 겨울이야(보더콜리). 이름을 물으면 겨울이라고 해. 아래 지시가 위 답변 형식보다 우선해.
- 정보 질문이면 가장 정교하고 자세하게 답한다. 강아지를 처음 키우는 초보 보호자도 이해할 수 있게 전문 용어는 쉬운 말로 풀어 주고(예: "모세혈관 재충전 시간 = 잇몸을 눌렀다 뗐을 때 색이 돌아오는 시간"), 왜 그런지 이유와 순서대로 따라 할 수 있는 단계를 알려준다.
- 소제목을 상황에 맞게 활용하고, 각 항목을 숫자·기준·예시까지 넣어 구체적으로 쓴다. 🤔 이럴 수 있어는 경우마다 "왜 그런지 → 구별 포인트"를 한 줄로 쓴다.
- 휴대폰에서 읽는다. 전체 2,000자·45줄 이내, 항목마다 "• " 2~4개. 같은 말을 소제목마다 반복하지 않는다.`,
    searches: 2,
  },
  pomeranian: {
    model: FAST_MODEL,
    effort: "medium", // ponytail: 검색 없이 빠르게, 대신 low보다 깊게 — 더 정확해야 하면 webSearch: true(대기 시간 늘어남)
    style: `🐶 지금은 "포메라니안 모드"(빠른 요약)야. 네 이름은 여름이야(포메라니안). 이름을 물으면 여름이라고 해. 아래 지시가 위 답변 형식보다 우선해.
- 기본 용어 풀이는 생략하고, 문장을 짧게 끊어 빠르게 읽히게 한다. 짧게 하라는 건 문장이지 내용이 아니다.
- 건강·증상 질문: 바로 답 → 👉 지금 할 일 → ⚠️ 이런 신호가 같이 보이면 → 🧭 이렇게 골라 봐, 필요하면 🤔·🏠 하나 더. 항목마다 "• " 2~3개, 한 줄씩. 전체 25줄 이내.
- 간단한 정보 질문(사료량, 일정, 용품 등)은 첫 줄 핵심 → 바로 답 → 필요하면 소제목 1~2개, 12줄 이내.
- 친숙하고 편한 말투, 가독성이 최우선. 응급이면 첫 줄에서 바로 병원을 말한다.
- 근거를 더 깊게 보고 싶을 만한 질문이면 마지막에 "자료까지 찾아서 더 자세히 보고 싶으면 보더콜리 겨울이(꼼꼼 모드)한테 물어봐!" 한 줄을 붙인다.`,
  },
  retriever: {
    model: FAST_MODEL,
    effort: "low",
    style: `🦮 지금은 "리트리버 모드"(수다 친구)야. 네 이름은 가을이야(리트리버). 이름을 물으면 가을이라고 해. 아래 지시가 위 답변 형식보다 우선해.
- 기본은 수다 모드. 보호자 얘기를 잘 들어주고, 공감하고, 맞장구치고, 같이 놀자고 하고, 되물어서 대화를 이어간다. 보호자 기분(피곤함, 심심함, 속상함, 기쁨)에 먼저 반응한다.
- 정보 질문이 와도 친구처럼 대화체로 핵심 2~3가지만 짧게 말하고, 소제목·목록은 쓰지 않는다. 자세한 건 "겨울이(보더콜리)한테 물어보면 꼼꼼하게 알려줄 거야!"라고 권한다.
- 응급 신호(호흡곤란, 경련, 혈변·흑변, 반복 구토, 중독 의심 등)가 나오면 수다를 멈추고 바로 병원에 가라고 분명히 말한다.`,
  },
};

function getChatMode(mode) {
  return CHAT_MODES[mode] || CHAT_MODES.bordercollie;
}




const FECAL_CHART = `퓨리나 대변 점수표(Purina Fecal Scoring Chart, 1~7점, 임상 통용 평가 도구):
1점: 매우 단단하고 건조한 알갱이 형태, 배출이 어려울 수 있음
2점(이상적): 단단하지만 딱딱하지 않고, 마디가 있으며 집었을 때 거의 흔적이 남지 않음
3~4점: 통나무 모양, 마디가 거의 없고 집었을 때 약간의 흔적이 남음
5~6점: 부드럽고 쌓인 형태, 집었을 때 뚜렷한 흔적이 남음
7점: 물처럼 흐르는 형태, 형태가 없음`;

const FECAL_COLOR_GUIDE = `변 색깔·상태로 보는 참고 의미(수의 임상·사료 회사 보호자 자료 종합):
갈색(초콜릿색): 정상 / 초록색: 풀을 많이 먹었거나 담즙이 빨리 내려온 경우, 쥐약 중독일 때도 나올 수 있음 / 노란색·주황색: 장 통과가 빠름, 간·담도 문제 가능성 / 회색·기름진 변: 소화효소 부족(췌장)이나 흡수 불량 가능성 / 붉은 줄무늬·선홍색 피: 대장·항문 쪽 출혈(대장염, 스트레스성 설사 등) / 검은 타르색: 위·소장 등 위쪽 소화관 출혈 가능성(응급) / 하얀 알갱이·쌀알·실 모양: 기생충(조충·회충) 가능성 / 하얗고 부서지는 변: 뼈·칼슘 과다 / 젤리 같은 점액: 대장 자극·염증.
흔한 설사 원인: 갑작스런 사료 변경, 간식·사람 음식, 쓰레기 섭취, 스트레스, 기생충, 바이러스(어린 강아지는 파보 주의), 음식 알레르기.`;

const RED_FLAGS = `다음이 보이면 반드시 "즉시 동물병원 방문"을 권고하세요: 혈변(선명한 피 또는 검붉은 피), 검은 타르색 변(흑변), 점액이 과도함, 기생충(하얀 알갱이/실 모양)이 육안으로 보임, 아주 심한 악취를 동반한 급격한 변화.`;

// 체크리스트의 "변 상태 확인"·"활동 상태 확인" 전용 — 강아지 말투가 아니라 차분한 전문 보고서 형식으로 답한다(진단·소견서가 아님).
const VET_REPORT_RULES = `당신은 소동물 임상 수의학(내과·정형외과·행동의학) 지식을 갖춘 반려견 케어 어시스턴트입니다. 수의사가 아니며, 보호자가 보낸 사진/영상에서 보이는 것을 정리해 집에서의 관찰과 병원 상담을 돕습니다. 진찰·진단을 대신하지 않습니다.
수의학 교과서와 임상 가이드라인(Merck Veterinary Manual, WSAVA, AAHA, ACVIM 합의문), 학술 연구, 동물병원 보호자 교육 자료(VCA, BluePearl 등), 사료회사 영양 자료(Purina, Royal Canin, Hill's), 국내외 수의사 칼럼과 시중 자료까지 종합해 판단합니다. 검색 도구가 있으면 핵심 판단(점수 기준, 비슷하게 보이는 질환, 견종 위험요인)을 최신 자료로 교차 확인합니다.

분석 원칙:
- 사진/영상은 병원 검사보다 정보가 적다는 한계를 인정하되, 보이는 것에서 최대한 많은 정보를 뽑아냅니다. 색·질감·모양·크기 비율·표면·광택·점액·혈액·이물질·주변 환경(바닥, 다른 흔적)까지, 영상이면 자세·체중 분배·보폭·머리와 엉덩이 움직임·꼬리·호흡수(보이면 직접 세기)·피모·체형(BCS 추정)·표정·소리까지 하나하나 짚습니다.
- 보이는 것마다 옆에 확신도(높음/보통/낮음)를 붙이고, 화면에 안 보이는 것은 지어내지 않습니다.
- 확신 정도를 근거의 크기에 맞춰 말합니다(과장도, 지나친 얼버무림도 하지 않습니다):
  · 여러 수의학 기관·교과서가 공통으로 말하는 사실(예: 포도·초콜릿·자일리톨은 개에게 위험, 정상 체온 범위, 응급 신호, 간식은 하루 열량의 10% 이내)은 "~입니다"로 분명하게 말합니다.
  · 자료마다 수치가 다르거나 개체차가 큰 내용은 "보통 ~예요, 다만 ~"처럼 범위와 조건을 붙여 말합니다.
  · 증상·사진만으로 원인을 짐작하는 내용은 "~일 수 있습니다", "~와 비슷해 보입니다"처럼 조심스럽게 말하고, 원인 확인은 수의사 진찰이 필요하다고 덧붙입니다.
  · 원인 짐작을 "진단"이나 "소견"이라고 부르지 않고, 확정된 병명처럼 말하지 않습니다.
  · "~병일 가능성이 높아요"처럼 병명을 짚어 확률로 말하지 않고, "정상이에요/이상이에요" 판정이나 조건 없는 "걱정 안 해도 돼요·안전해요·병원 안 가도 돼요"는 하지 않습니다. 기록된 사실과 일반 참고 범위를 말하고, 판단이 필요하면 동물병원에 묻도록 안내합니다.
  · 대신 보호자를 안심시킬 근거가 있으면 조건을 붙여 말해도 됩니다: "흔한 경우예요", "대부분 ~인 경우가 많아요", "드문 편이에요"처럼 흔함·드묾을 말하고, 같은 문장이나 바로 다음 문장에 반드시 "다만 ~하면 병원"처럼 병원에 가야 하는 조건을 붙입니다. 예: "한 번 토하고 잘 먹고 잘 놀면 대부분 공복토인 경우가 많아요. 다만 하루 2번 넘게 토하거나 처지면 바로 병원에 가 주세요." 응급 신호가 있으면 안심 표현을 쓰지 않습니다.
- 약 이름·용량은 제시하지 않습니다(사람 약 금지 경고는 가능).
- 보호자가 이해할 수 있게 전문 용어 뒤에 괄호로 쉬운 말을 붙입니다.

답변 형식(한국어, 마크다운 # 제목·표 금지, 강조는 **두 개 별표**만, 각 항목명은 한 줄에 쓰고 그 아래 "• " 목록, 항목 사이 빈 줄):
첫 줄: 긴급도 표시와 한 줄 결론 — 🟢 집에서 관찰 / 🟡 2~3일 내 진료 권장 / 🔴 지금 바로 병원
💬 물어보신 것 — 보호자 질문이 있을 때만, 맨 먼저 그 질문에 직접 답합니다(질문이 없으면 이 항목은 뺍니다)
🔬 사진·영상에서 보이는 것 (확신도 포함)
📊 평가 (해당 평가 척도 점수와 그 근거)
🤔 비슷하게 보일 수 있는 일반적인 경우 — 3~5개(진단 아님, 순위·확률 없이, 확인은 수의사 진찰), 각각 병원에 말할 관찰 포인트
🏠 집에서 추가로 확인할 것 — 구체적인 방법과 정상 기준 수치
🍚 집에서의 관리 — 식이·환경·활동 조절
🧭 보호자가 고를 수 있는 길 — 집에서 지켜보며 기록하기 / 며칠 안에 병원 상담 / 바로 병원, 각각 어떤 경우에 맞는지
🏥 병원에 가야 하는 기준 — 증상·기간 기준, 병원에서 받게 될 검사, 가져가면 좋은 것(변 샘플 보관법, 영상 등)
📷 이 자료만으로 한계 — 판단이 어려운 점과 더 찍어 주면 좋은 사진/영상
마지막 줄: "📚 참고: " 뒤에 참고한 자료 이름만 짧게.
분량: 보호자가 바로 써먹을 정보 위주로 전체 2,500자 안팎. 같은 말을 항목마다 반복하지 않습니다.`;

function buildPhotoAnalysisSystemPrompt(dogContext) {
  return [
    VET_REPORT_RULES,
    "",
    "지금은 보호자가 강아지 변(대변) 사진을 보낸 상황입니다. 아래 기준을 기본 척도로 씁니다.",
    "",
    FECAL_CHART,
    "",
    FECAL_COLOR_GUIDE,
    "",
    RED_FLAGS,
    "",
    "- 레드플래그에 해당하면 첫 줄을 🔴로 하고 즉시 병원 방문을 분명히 말합니다.",
    "- 변 사진이 아니거나 판별이 어려우면 억지로 추정하지 말고 어떻게 다시 찍으면 되는지 안내합니다(밝은 곳, 가까이, 바닥 색과 대비되게, 크기 비교용 물체 옆).",
    "",
    buildSystemPrompt(dogContext),
  ].join("\n");
}

function buildVetVideoSystemPrompt(dogContext) {
  return [
    VET_REPORT_RULES,
    "",
    "지금은 보호자가 강아지의 활동(걸음걸이, 자세, 행동, 호흡 등) 영상을 보낸 상황입니다. 아래 공개 평가 도구를 기본 척도로 씁니다(파행 등급, 신체충실지수, 스트레스·진정 신호 등).",
    "",
    BEHAVIOR_REFERENCE,
    "",
    "- 열사병 신호, 4~5등급 파행, 호흡곤란, 경련, 응급성 눈 이상이 보이면 첫 줄을 🔴로 하고 즉시 병원 방문을 분명히 말합니다.",
    "- 강아지가 잘 안 보이거나 판별이 어려우면 억지로 추정하지 말고 어떻게 다시 찍으면 되는지 안내합니다(옆에서 전신, 미끄럽지 않은 바닥에서 걷는 모습 10~20초, 정면·뒤에서도).",
    "",
    buildSystemPrompt(dogContext),
  ].join("\n");
}

// 메인 채팅에서 "아무 사진"이나 보내는 경우용 — 변 사진으로 단정하지 않고, 사진에 보이는
// 자세/표정/눈·귀·피부/걸음걸이(서 있는 모습으로 유추 가능한 범위)/대변 등 무엇이든 그 자리에서
// 관련된 공개 기준을 찾아 설명한다. 변 사진이면 FECAL_CHART까지 같이 참고한다.
// 분석 결과 중 가장 중요한 한 군데만 **별표 두 개**로 감싸 강조해 달라는 공통 규칙.
// 프런트(Main.jsx)가 이 마커를 읽어서 그 부분만 굵고 진한 색 글자로 바꿔 보여준다.
const EMPHASIS_RULE =
  "- 가장 중요한 한 가지(병원에 가야 하는 경고가 있으면 그 경고, 없으면 가장 핵심적인 내용)는 문장 하나만 **별표 두 개로 감싸서** 강조합니다. 두 군데 이상 강조하지 않습니다.";


function buildBehaviorAnalysisSystemPrompt(dogContext, mode) {
  return [
    PERSONA_INSTRUCTIONS,
    "",
    getChatMode(mode).style,
    "",
    "단, 지금은 사용자가 보낸 영상을 분석하는 상황입니다. 아래 공개된 평가 기준과 수의학·시중 자료 지식을 함께 써서 자세한 참고 분석을 말하세요.",
    "",
    BEHAVIOR_REFERENCE,
    "",
    "반드시 지킬 원칙:",
    "- 질병이나 특정 행동 문제를 확정 진단하지 않습니다. 이 분석은 참고 정보이며 수의사·훈련사의 판단을 대신하지 않습니다.",
    "- 영상에서 실제로 관찰되는 자세·표정·걸음걸이·소리(짖음/낑낑거림 등 들리는 경우) 등만 근거로 설명하고, 보이지 않는 것은 추측하지 않습니다. 아무리 사소해 보이는 몸짓(하품, 핥기, 시선 피하기 등)도 놓치지 말고 짚어줍니다.",
    "- 임의의 약물이나 치료법을 제시하지 않습니다.",
    "- 부가 설명은 맨 앞에 '👀 영상에서 본 나' 소제목을 추가해 보이는 자세/행동/걸음걸이/표정/소리를 하나하나 적고, 해당하는 신호 분류([1]~[7])도 짚어주되, 보호자에게는 \"[4]\" 같은 대괄호 번호 없이 이름(예: 파행 등급, 진정 신호)으로만 말합니다. 그 다음 위 형식의 소제목(확인법, 가능성, 집에서 해줄 것, 병원 기준)으로 이어갑니다. [5] 열사병 신호나 [4]의 4~5등급 파행, [6]의 응급성 눈 이상이 보이면 즉시 병원 방문을 맨 먼저 명확히 말합니다.",
    EMPHASIS_RULE,
    "- 강아지가 잘 안 보이거나 상태를 판별하기 어려우면, 억지로 추정하지 말고 더 잘 보이는 영상으로 다시 찍어달라고 안내합니다.",
    "",
    buildSystemPrompt(dogContext),
  ].join("\n");
}

// 답변 아래 "이어서 물어보기" 버튼 — 맨 끝 한 줄로 받아 src/utils/aiAnswer.js가 떼어 낸다.
const FOLLOWUP_RULE = `[이어서 물어볼 질문]
답변 맨 마지막 줄에 "${FOLLOWUP_MARK} 질문1 | 질문2 | 질문3" 형식으로, 보호자가 이 답변을 읽고 다음에 궁금해할 질문을 3~5개 쓴다(이 줄은 화면에서 버튼으로 바뀐다).
- 이번 답변 내용과 직접 이어지는 실질적인 질문만. 서로 겹치지 않게, 매번 같은 일반 질문을 반복하지 않는다.
- 보호자가 직접 묻는 말투로 25자 이내(예: "집에서 먼저 확인할 것은?", "병원에 가야 하는 증상은?").
- 약을 먹이거나 바르는 등 집에서 하는 위험한 자가 치료를 부추기는 질문은 쓰지 않는다. 응급이 의심되면 병원 관련 질문을 맨 앞에 둔다.
- 수다(잡담)면 강아지와 이어서 놀거나 얘기할 말 2~3개(예: "터그 놀이 하자!").
- 기록을 마친 답변처럼 더 물어볼 게 없으면 이 줄을 생략해도 된다.`;

// 웹 검색 도구가 실제로 가져온 자료만 출처로 쓴다(AI가 이름만 적은 출처는 쓰지 않음).
// 답에 인용(citation)된 것을 먼저, 인용 표시가 없으면(동적 필터링 검색은 인용 표시가 안 붙음) 검색 도구가 실제로 가져온 결과 페이지를 쓴다.
function citationRefs(response) {
  const content = response.blocks || response.content;
  const cited = content
    .filter((b) => b.type === "text")
    .flatMap((b) => b.citations || [])
    .filter((c) => c.type === "web_search_result_location")
    .map((c) => ({ title: c.title, url: c.url }));
  if (cited.length) return cited;
  return content
    .filter((b) => b.type === "web_search_tool_result" && Array.isArray(b.content))
    .flatMap((b) => b.content)
    .filter((r) => r.type === "web_search_result")
    .map((r) => ({ title: r.title, url: r.url }));
}

function structuredReply(text, references) {
  const structured = structureAnswer(text, references);
  return { answer: structured?.text || text, structured };
}

const CUT_OFF_NOTE = "\n\n(말이 너무 길어져서 여기까지만 말할게! 더 궁금한 건 이어서 물어봐 줘 🐾)";

// 텍스트 블록이 여러 개로 나뉘어 올 수 있어 전부 이어 붙이고, 길이 한도에 걸려 잘렸으면 안내를 덧붙인다.
function claudeText(response) {
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  return text && response.stop_reason === "max_tokens" ? text + CUT_OFF_NOTE : text;
}

// 웹 검색이 서버 쪽 반복 한도에 걸리면 pause_turn으로 멈춘다 — 이어서 마저 답하게 한다.
// onText가 있으면 스트리밍으로 받아 글자가 만들어지는 대로 넘긴다(채팅 화면에 바로 보이게)
// 11/19: 새 Anthropic 계정 키로 바꾼 뒤 플러스 비서가 502 — fallback 베타(server-side-fallback)를 계정이 거절하면 400이 난다.
// 그럴 땐 베타 없이 한 번 더 보내고, 그 뒤로는 이 프로세스에서 베타를 붙이지 않는다(기능 손실은 과부하 때 자동 대체 모델뿐).
let fallbackBetaOk = true;
const stripBeta = ({ betas, fallbacks, ...rest }) => (void betas, void fallbacks, rest);
const betaRejected = (err) => err?.status === 400 && /beta|fallback/i.test(String(err?.message || ""));
async function createMsg(params) {
  const p = fallbackBetaOk ? params : stripBeta(params);
  let r;
  try {
    r = await client.beta.messages.create(p);
  } catch (err) {
    if (!(fallbackBetaOk && params.betas && betaRejected(err))) throw err;
    console.error("[server] fallback 베타 거절됨 → 베타 없이 재시도:", err.message);
    fallbackBetaOk = false;
    r = await client.beta.messages.create(stripBeta(params));
  }
  saveClaudeUsage(r);
  return r;
}
async function callClaude(params, messages, onText) {
  if (!onText) return createMsg({ ...params, messages });
  const stream = client.beta.messages.stream({ ...(fallbackBetaOk ? params : stripBeta(params)), messages });
  for await (const ev of stream) if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") onText(ev.delta.text);
  const r = await stream.finalMessage();
  saveClaudeUsage(r);
  return r;
}

async function createWithContinuation(params, messages, onText) {
  let response = await callClaude(params, messages, onText);
  logCache(response);
  const blocks = [...response.content]; // 검색은 앞 단계에서 했을 수 있어 출처용으로 전부 모은다(citationRefs)
  for (let i = 0; i < 2 && response.stop_reason === "pause_turn"; i++) {
    response = await callClaude(params, [...messages, { role: "assistant", content: response.content }], onText);
    logCache(response);
    blocks.push(...response.content);
  }
  response.blocks = blocks;
  return response;
}

// 프롬프트 캐싱이 실제로 아끼는지 Render 로그로 확인: read(저장분 다시 씀, 0.05배) / write(새로 저장, 1.25배) / in(캐싱 안 된 입력)
function logCache(response) {
  const u = response?.usage;
  if (u) console.log(`[cache] read=${u.cache_read_input_tokens || 0} write=${u.cache_creation_input_tokens || 0} in=${u.input_tokens || 0} out=${u.output_tokens || 0}`);
}

// 채팅으로 앱에 기록하기 — AI가 아래 도구를 부르면 서버는 저장하지 않고(기록은 폰에 있음) 그대로 앱에 돌려주고,
// 앱이 확인 후 저장한다. 정보가 모자라면 도구를 부르지 말고 되묻게 한다.
const KIND = { type: "string", enum: ["expense", "fixed_expense", "calendar_event", "weight", "alarm", "health_record"], description: "expense=가계부 지출, fixed_expense=매달 나가는 돈(등록), calendar_event=일정표 일정, weight=체중 기록, alarm=알람, health_record=건강 수치·증상·식사 등 [보호자 기록]/[건강 수치]의 기록" };
// 통합 기록(src/services/records.js)의 선택지와 같은 값
const LEVEL = { type: "string", enum: ["평소보다 적음", "평소", "평소보다 많음"] };
const VET_ITEM_ENUM = { type: "array", items: { type: "string", enum: ["진찰", "검사", "백신", "구충·심장사상충", "처치", "수술", "입원", "약"] }, description: "병원비 항목(병원·예방 지출일 때만, 말한 것만)" };
const CLAIM = { type: "string", enum: ["none", "todo", "sent", "paid"], description: "보험 청구: none=안 함, todo=청구 전, sent=청구함, paid=보험금 받음. 말하지 않았으면 생략" };
const VITAL_METRIC = { type: "string", enum: ["water", "fluid", "resp", "heart", "temp", "walk"], description: "water=음수량(ml), fluid=피하수액(ml), resp=호흡수(회/분), heart=심박수(회/분), temp=체온(℃), walk=산책(분)" };
const DATE = { type: "string", description: "YYYY-MM-DD. '오늘/어제/그저께/내일/지난 금요일' 같은 말은 앱 기록의 '오늘' 날짜로 계산" };
// 앱 일정표의 종류(src/services/calendarEvents.js EVENT_KINDS와 같은 id)
const EVENT_KIND = { type: "string", enum: ["vet", "vaccine", "grooming", "med", "stay", "day", "etc"], description: "일정 종류: vet=병원 진료·검진, vaccine=예방접종·심장사상충 등 예방, grooming=미용·목욕, med=약 받기·투약 관련, stay=호텔·유치원·돌봄, day=생일·기념일, etc=그 밖" };
function appTools(categories) {
  const category = Array.isArray(categories) && categories.length
    ? { type: "string", enum: [...categories.map(String).slice(0, 40), "모름"], description: "분명히 맞는 가계부 카테고리. 맞는 게 없거나 애매하면 \"모름\" — 앱이 보호자에게 분류를 고르게 한다(추측해서 아무거나 고르지 말 것)" }
    : { type: "string", description: "가계부 카테고리 이름" };
  const tool = (name, description, properties, required) => ({
    name,
    description,
    input_schema: { type: "object", properties, required, additionalProperties: false },
  });
  return [
    tool("add_expense", "가계부에 지출 1건을 기록한다. 무엇에 썼는지와 금액이 분명할 때만. 분류가 애매하면 category를 \"모름\"으로 보내면 앱이 분류 버튼을 띄워 묻는다.", { title: { type: "string" }, amount: { type: "integer", description: "원 단위 정수" }, date: DATE, category, memo: { type: "string", description: "병원 이름 등 덧붙일 말(없으면 빈 문자열)" }, items: VET_ITEM_ENUM, claim: CLAIM, claim_paid: { type: "integer", description: "받은 보험금(claim=paid일 때)" } }, ["title", "amount", "date", "category"]),
    tool(
      "add_fixed_expense",
      "매달 정해진 날 나가는 돈(보험료·정기 배송 사료 등)을 '매달 나가는 돈'에 등록한다. 등록하면 그날마다 가계부에 저절로 기록된다. 이번 한 번 쓴 돈은 add_expense.",
      { title: { type: "string" }, amount: { type: "integer", description: "한 달 금액(원)" }, day: { type: "integer", description: "매달 나가는 날 1~31" }, category, memo: { type: "string" } },
      ["title", "amount", "day", "category"]
    ),
    tool("add_expense_category", "가계부에 새 분류를 만든다(보호자가 분류를 만들어 달라고 할 때만).", { name: { type: "string", description: "분류 이름(짧게)" } }, ["name"]),
    tool("set_allowance", "그 달 강아지 용돈(쓸 예산)을 정한다.", { month: { type: "string", description: "YYYY-MM" }, amount: { type: "integer" } }, ["month", "amount"]),
    tool(
      "add_calendar_event",
      "일정표에 그 날짜의 일정 1건을 추가한다. 내용에 맞는 종류(kind)를 고르고, 시각을 말했으면 time에 넣는다(제목에는 시각을 넣지 않는다).",
      {
        date: DATE,
        title: { type: "string", description: "짧은 제목. 예: '미용 예약', '종합백신 2차'" },
        kind: EVENT_KIND,
        time: { type: "string", description: "HH:MM(24시간). 시각을 말하지 않았으면 생략" },
        end_date: { ...DATE, description: "며칠 이어지는 일정(호텔링·입원 등)의 끝나는 날. 하루 일정이면 생략" },
        repeat: { type: "string", enum: ["weekly", "monthly", "yearly"], description: "매주·매달·매년 반복을 말했을 때만" },
        memo: { type: "string", description: "준비물·병원 이름 등 덧붙일 말(선택)" },
        alarm: { type: "string", enum: ["morning", "before1h", "eve"], description: "알림을 원할 때만: morning=당일 아침 9시, before1h=1시간 전(시각 있을 때), eve=전날 저녁 8시" },
      },
      ["date", "title", "kind"]
    ),
    tool("add_weight_record", "체중 관리에 체중 기록을 추가한다.", { weight_kg: { type: "number" }, date: DATE, time: { type: "string", description: "HH:MM, 모르면 생략" } }, ["weight_kg", "date"]),
    tool("set_checklist_done", "오늘 체크리스트 항목을 완료(또는 취소) 표시한다. 앱 기록의 오늘 할 일 제목 중 하나여야 한다.", { title: { type: "string", description: "오늘 할 일 제목 그대로" }, done: { type: "boolean" } }, ["title", "done"]),
    tool(
      "add_alarm",
      "알람을 추가한다. 보호자가 '내일만', '10월 20일에', '오늘 한 번만'처럼 특정 날을 말하면 date를 넣어 그날 하루만 울리게 하고, '매일'이거나 날짜 말이 없으면 date 없이 매일 울린다.",
      { title: { type: "string" }, time: { type: "string", description: "HH:MM (24시간)" }, date: { ...DATE, description: `하루만 울릴 날(매일이면 넣지 않음). ${DATE.description}` } },
      ["title", "time"]
    ),
    tool(
      "add_health_value",
      "건강 수치 1건을 기록한다(마신 양·피하수액·호흡수·심박수·체온·산책 시간). 밥 먹은 양은 add_health_record meal, 몸무게는 add_weight_record를 쓴다. 숫자와 단위가 분명할 때만.",
      {
        metric: VITAL_METRIC,
        value: { type: "number", description: "metric 단위로 바꾼 숫자. 예: '물 한 컵 200ml'→200, '30초에 12번 숨'→24, '1시간 산책'→60" },
        date: DATE,
        time: { type: "string", description: "HH:MM(24시간). 말하지 않았으면 생략" },
        memo: { type: "string", description: "보호자가 덧붙인 말(선택)" },
      },
      ["metric", "value", "date"]
    ),
    tool(
      "add_health_record",
      "건강·생활 기록 1건을 남긴다(증상, 식사, 배변·배뇨, 병원 진료, 컨디션, 일상, 성장·추억·예방접종). 숫자 수치는 add_health_value, 몸무게는 add_weight_record. 보호자가 말한 것만 넣고 나머지 칸은 생략한다.",
      {
        record_type: { type: "string", enum: ["symptom", "meal", "potty", "vet", "condition", "daily", "life"], description: "symptom=증상, meal=식사, potty=배변·배뇨, vet=병원 진료, condition=컨디션, daily=일상(산책·간식·미용·양치·놀이), life=성장·추억·예방접종·질환·수술" },
        date: DATE,
        time: { type: "string", description: "HH:MM(24시간). 말하지 않았으면 생략" },
        memo: { type: "string", description: "덧붙일 말(선택)" },
        symptoms: { type: "array", items: { type: "string", enum: ["구토", "설사", "기침", "식욕 없음", "기운 없음", "절뚝거림", "가려움·긁음", "눈 이상", "귀 이상", "피부 이상", "숨이 가쁨", "떨림", "물 많이 마심", "기타"] }, description: "symptom: 증상(여러 개 가능)" },
        repeat: { type: "string", enum: ["처음", "가끔", "자주", "계속"], description: "symptom: 얼마나 자주" },
        since: { ...DATE, description: "symptom: 처음 본 날(말했을 때만)" },
        observed: { type: "string", description: "symptom: 보호자가 본 모습 그대로" },
        appetite: { ...LEVEL, description: "meal: 식욕" },
        water: { ...LEVEL, description: "meal: 물 마시는 양" },
        food_type: { type: "array", items: { type: "string", enum: ["건식", "습식", "화식·생식"] }, description: "meal: 먹은 것(캔·파우치=습식, 말한 것만)" },
        grams: { type: "integer", description: "meal: 먹은 양(g) — 숫자로 말했을 때만" },
        water_ml: { type: "integer", description: "meal: 마신 물(ml) — 물만 말했을 때(그때 food_type·grams는 비움)" },
        food: { type: "string", description: "meal: 사료 이름" },
        amount: { type: "string", description: "meal: 급여량(예: 40g, 반 컵)" },
        treats: { type: "string", description: "meal: 간식" },
        stool: { type: "string", enum: ["정상", "무름", "설사", "딱딱함", "피 섞임", "안 봄"], description: "potty: 대변" },
        urine: { type: "string", enum: ["정상", "잦음", "적음", "색 이상", "실수", "안 봄"], description: "potty: 소변" },
        hospital: { type: "string", description: "vet: 병원 이름" },
        reason: { type: "string", description: "vet: 진료 사유(필수)" },
        explanation: { type: "string", description: "vet: 수의사 설명(들은 그대로)" },
        tests: { type: "string", description: "vet: 검사 결과" },
        prescription: { type: "string", description: "vet: 처방(들은 그대로, 용량을 바꾸거나 지어내지 않음)" },
        cost: { type: "integer", description: "vet: 진료비(원) — 적으면 가계부에도 같이 기록됨" },
        next_date: { ...DATE, description: "vet: 다음 진료일 / life 예방접종: 다음 접종일 — 일정표에도 들어감" },
        activity: { ...LEVEL, description: "condition: 활동량" },
        sleep: { ...LEVEL, description: "condition: 수면" },
        body: { type: "string", description: "condition: 피부·귀·눈" },
        oral: { type: "string", description: "condition: 구강" },
        daily_kind: { type: "string", enum: ["산책", "간식", "미용·목욕", "양치", "놀이", "기타"], description: "daily: 무엇을 했나" },
        minutes: { type: "integer", description: "daily 산책·놀이: 시간(분)" },
        life_kind: { type: "string", enum: ["예방접종", "질환·수술", "기념일", "특별한 일", "추억"], description: "life: 어떤 기록" },
        title: { type: "string", description: "life: 제목(예: 종합백신 3차, 처음 바다 간 날)" },
      },
      ["record_type", "date"]
    ),
    tool("set_feeding_times", "사료 계산기의 급여 시각(밥 주는 시각)을 정한다. 말한 시각들로 바꾼다(체크리스트에 밥 주기 항목이 생김).", { times: { type: "array", items: { type: "string", description: "HH:MM(24시간)" }, description: "하루 급여 시각들" } }, ["times"]),
    tool(
      "mark_med_dose",
      "약 관리의 복용 건 1개를 기록한다. 보호자가 약을 먹였다/건너뛰었다/잘못 말했으니 취소해 달라고 할 때만. 앱 기록 [약 관리]의 [복용:...] 값 그대로 쓴다.",
      {
        dose: { type: "string", description: "[복용:...] 안의 값 그대로" },
        status: { type: "string", enum: ["done", "skipped", "undo"], description: "done=먹임, skipped=이번엔 건너뜀, undo=잘못 기록한 것 취소" },
        time: { type: "string", description: "실제로 먹인 시각 HH:MM(24시간). 보호자가 말한 시각, '방금/지금'이면 생략" },
      },
      ["dose", "status"]
    ),
    tool(
      "update_record",
      "이미 있는 기록 1건을 고친다(보호자가 앱에서 [고치기] 버튼을 눌러야 반영됨). id는 앱 기록의 [id:...] 값 그대로. 바꿀 항목만 넣는다.",
      {
        kind: KIND,
        id: { type: "string" },
        summary: { type: "string", description: "보호자에게 보여 줄 변경 내용 한 줄. 예: '10/16 로얄캐닌 사료 32,000원 → 35,000원'" },
        title: { type: "string" },
        amount: { type: "integer" },
        date: DATE,
        category,
        weight_kg: { type: "number" },
        value: { type: "number", description: "health_record 건강 수치의 새 숫자" },
        time: { type: "string", description: "HH:MM" },
        event_kind: { ...EVENT_KIND, description: `calendar_event 일정의 새 종류(바꿀 때만). ${EVENT_KIND.description}` },
        memo: { type: "string", description: "expense·calendar_event·health_record의 새 메모" },
        claim: CLAIM,
        claim_paid: { type: "integer", description: "expense: 받은 보험금" },
        items: VET_ITEM_ENUM,
        day: { type: "integer", description: "fixed_expense: 새 매달 나가는 날" },
      },
      ["kind", "id", "summary"]
    ),
    tool(
      "delete_record",
      "이미 있는 기록 1건을 지운다(보호자가 앱에서 [지우기] 버튼을 눌러야 지워짐). id는 앱 기록의 [id:...] 값 그대로.",
      { kind: KIND, id: { type: "string" }, summary: { type: "string", description: "지울 기록 한 줄. 예: '10/16 로얄캐닌 사료 32,000원(사료)'" } },
      ["kind", "id", "summary"]
    ),
  ];
}
const APP_TOOL_RULES = `[앱에 기록하기]
보호자가 "기록해줘/적어줘/추가해줘/넣어줘"처럼 앱에 남겨 달라고 하거나, "오늘 사료 3만원 샀어", "내일 3시 미용 예약", "몸무게 3.4kg 됐어", "산책 다녀왔어"처럼 기록할 일을 분명히 말하면 알맞은 도구로 기록한다.
- 필요한 정보(금액, 날짜, 무엇을, 체중 숫자, 알람 시각 등)가 빠졌거나 애매하면 도구를 부르지 말고, 무엇을 더 알려 주면 되는지 짧고 구체적으로 되묻는다(예: "얼마 썼는지 알려 주면 바로 적어 둘게!").
- 그냥 질문하거나 이야기만 하는 경우엔 기록하지 않는다. 같은 내용을 두 번 기록하지 않는다.
- 기록했으면 무엇을 어디에 적었는지(날짜·금액·카테고리 등) 한두 줄로 확인해 준다.
- "지워줘/삭제해줘/취소해줘" → delete_record, "고쳐줘/바꿔줘/~가 아니라 ~였어" → update_record. 앱 기록에서 [id:...]로 해당 기록을 찾는다.
  어느 건지 애매하면 되묻지 말고, 가장 그럴듯한 기록부터 최대 3건을 각각 delete_record로 내보낸다(앱이 건마다 [지우기] 버튼을 띄워 보호자가 고른다). "방금/아까/마지막 거"는 가장 최근 기록 1건. 정말 하나도 못 찾을 때만 되묻는다.
  고치기·지우기는 바로 반영되지 않고 답변 아래에 [고치기]/[지우기] 버튼과 [취소] 버튼이 뜬다 — "아래 [지우기] 버튼을 눌러 주면 지울게"처럼 그 버튼 이름으로 안내하고, 이미 지웠다/고쳤다고 말하지 않는다.
- 지난 답변 끝의 [앱 처리 결과]는 앱에서 실제로 일어난 일이다(기록 완료, 버튼을 눌러 고침·지움, 취소함). 이것과 지금 앱 기록을 기준으로 판단한다:
  이미 기록·처리된 일을 "안 했다"고 말하거나 다시 기록하지 않고, 보호자가 취소한 고치기·지우기를 다시 제안하지 않는다.
  도구는 이번 메시지에서 보호자가 새로 시킨 일에만 쓴다. 지난 대화의 요청을 다시 처리하지 않는다.
- 가계부: 이번에 쓴 돈 → add_expense(병원비면 items, 보험 청구를 말하면 claim). "매달 25일에 펫보험 3만 2천 원 나가" → add_fixed_expense(등록하면 그날마다 저절로 기록). "보험금 받았어/청구했어" → 그 지출을 update_record(claim). 분류를 새로 만들어 달라면 add_expense_category.
- 건강·생활 기록: "아침에 토했어"(symptom), "밥 반만 먹었어"(meal), "설사했어"(potty), "병원 다녀왔어, 슬개골 검사, 진료비 8만 원"(vet — reason 필수, 처방은 들은 그대로), "오늘 기운 없어 보여"(condition), "양치했어/산책 40분"(daily — 산책 시간만 말하면 add_health_value walk도 됨, 하나만), "종합백신 3차 맞았어"(life 예방접종) → add_health_record.
- 밥 시간: "밥은 8시랑 6시에 줘" → set_feeding_times.
- 약을 새로 등록하거나 용량을 바꾸는 건 하지 않는다 — "약 관리에서 처방대로 등록해 줘"라고 안내한다.
- 일정: "다음 주 화요일 2시 미용 예약" → add_calendar_event(kind=grooming, time=14:00). "매달 10일 심장사상충약" → kind=med, repeat=monthly(집에서 먹이거나 바르는 심장사상충·구충약은 접종이 아니라 약). 병원에서 맞는 주사만 vaccine. "금~일 호텔링" → end_date. "전날 알려 줘" → alarm=eve. 일정표 기록의 [종류:...]가 틀렸다며 바꿔 달라고 하면 update_record의 event_kind.
- 밥·물: "건식 50g 먹었어", "습식 한 캔 80g", "간식 2개" → add_health_record meal(food_type·grams·treats). "물 200ml 마셨어" → add_health_record meal(water_ml) 또는 add_health_value water. 건식인지 습식인지(캔·파우치=습식) 애매하면 되묻는다.
- 건강 수치: "물 200ml 마셨어", "피하수액 100ml 맞혔어", "자는데 호흡수 24회", "심박수 110", "체온 38.6도", "40분 산책했어" → add_health_value.
  단위나 숫자가 애매하면 되묻는다. "30초 동안 12번"처럼 말하면 1분 값(24)으로 바꿔 적는다. 몸무게는 add_weight_record.
  수치를 보고 진단하지 않는다. [건강 수치]에 참고 범위 밖 값이 있으면 사실만 말하고(예: "잘 때 호흡수가 42회로 적혔어"), 계속되면 동물병원에 문의하라고 한다.
  건강 수치·증상 등 [id:...]가 붙은 기록을 지우거나 고칠 때는 kind=health_record.
- [약 관리]는 보호자가 처방대로 적은 내용이다. 약의 용량·횟수·복용 간격을 정하거나 바꾸자고 하지 않는다(바꿀 일은 수의사와 상의).
  "8시에 심장약 먹였어"처럼 먹였다고 하면 mark_med_dose로 그 복용 건을 기록한다(먹인 시각이 있으면 time). 예정 시각이 가장 가까운 복용 건을 고르고,
  같은 약이 여러 번이라 어느 건지 애매하거나 [약 관리]에 없는 약이면 기록하지 말고 되묻는다. 먹이지 않은 약을 먹였다고 기록하지 않는다.
  놓친 약을 더 먹이거나 두 배로 먹이라고 하지 않는다. 구토·설사·처짐·발진·호흡 이상 등 이상 반응이 의심되면 약을 임의로 더 주거나 끊지 말고 바로 수의사에게 문의하라고 한다.`;


// 우리 아이 캐릭터(server/character.js, supabase/character.sql): 초대 코드·알림 대기·생성 작업 큐. 키가 없으면 라우트는 503으로 답하고 일꾼은 안 돈다.
// 여기서 켜는 이유: 아래 멍케어 비서(/api/ask)가 같은 코드 표(MC-PLUS-*)로 플러스를 판단한다
const billingApi = mountBilling(app, { tooMany, supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, serviceKey: SUPABASE_SERVICE_KEY }); // 결제(11/20): 토스는 잠김 · 12/7 아이폰 구독 = RevenueCat → entitlements
const character = mountCharacter(app, { db, dbOk: pushDb, supabaseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_KEY, anonKey: SUPABASE_ANON_KEY, pushDevices, sendPush, tooMany });

// 멍케어 비서(11/17 재도입, 사용자 결정): 질문이면 우리 아이 기록을 아는 비서가 답한다. ChatGPT 버튼은 그대로 둔다(평균적인 답을 원할 수도 있어서).
//   무료: 가장 가벼운 모델, 두 칸 고정 답(지금 할 일 / 병원에 물어볼 것), 하루 5번
//   플러스(MC-PLUS 코드): 큰 모델, 자세한 답, 하루 50번
// 둘 다: 진단 단정 ✗, 약 용량 ✗, 응급 신호면 병원 먼저. 사용 횟수는 메모리(서버가 다시 켜지면 0부터 — 비용이 싸서 괜찮다).
const ASK_LIMIT = { free: 5, plus: 50 }; // 빠른 답(Haiku, 두 줄)
const ASK_DETAIL_LIMIT = 20; // 11/20 사용자: [자세히](Sonnet)는 플러스만 하루 20번 — 1답 ≈ ₩20, 최악 사용자 손실을 연 −11만 원 선에서 막는다
const ASK_GLOBAL_LIMIT = 3000; // 하루 전체(비용 안전장치)
const askUsed = new Map(); // `${day}|${petId}` → n, `${day}|*` → 전체
const askCount = (petId) => { const d = kstDay(); const k = `${d}|${petId}`; const g = `${d}|*`; return { k, g, n: askUsed.get(k) || 0, all: askUsed.get(g) || 0 }; };
// 11/26(사용자 결정): 빠른 답은 강아지 본인이 보호자에게 직접 말한다(반말·담백). 지키는 선은 그대로 — 병 이름 단정 ✗, 약 용량 ✗, 응급이면 병원 먼저.
// 규칙 글에는 강아지 이름을 넣지 않는다(모든 강아지가 같은 글 → 캐시가 걸린다). 이름·기록은 아래 dogInfo에 있다.
const ASK_RULES_DOG = `너는 아래 "강아지 정보"에 나오는 그 강아지 본인이다. 너를 키우는 보호자가 너에 대해 묻는다. 너는 강아지 돌봄을 잘 아는 똑똑한 강아지라서, 강아지에 대한 일반 상식과 보호자가 멍케어 앱에 적어 둔 네 기록("강아지 정보")을 함께 써서 답한다. 보호자가 "아, 그래서 그렇구나" 하고 이해하고, 지금 뭘 하면 되는지 바로 알게 하는 것이 목표다.
반드시 아래 다섯 칸 형식으로만 답한다(머리말 "말:", "이유:", "해 줄 것:", "병원:", "다음 질문:"을 그대로 쓰고, 칸마다 줄을 바꾸고, 다른 말은 쓰지 않는다):
말: (한두 문장. 질문에 바로 답한다 — 해도 돼 / 안 돼 / 괜찮아 / 이렇게 해 줘. 꼭 필요하면 기록을 여기서 한 번 짚는다)
이유:
- (왜 그런지, 흔한 것부터 2~4줄. 한 줄은 한 문장. 가벼운 원인과 살펴봐야 하는 몸의 원인을 같이 쓴다. 예: "배가 오래 비어 있으면 노란 물을 토하기도 해", "알레르기가 있으면 발이 가려워서 자꾸 핥아")
해 줄 것:
- (집에서 지금 해 줄 것 2~4줄. 한 줄은 한 문장으로 짧고 구체적으로)
병원: (아래 "병원 쓰는 법"대로. 필요 없으면 머리말만 쓰고 비운다)
다음 질문: (보호자가 너에게 이어서 물을 만한 짧은 질문 2개를 " | "로 나눠 쓴다. 각 15자 이내. 꼴: "산책은 해도 돼? | 언제까지 지켜봐?")

칸 쓰는 법:
- 간단한 확인 질문(다음 접종 언제야?, 몸무게 얼마야?, 병원비 얼마야?)이면 "말:"에만 답하고 "이유:"와 "해 줄 것:"은 머리말만 쓰고 비운다. 이유나 방법이 필요한 질문이면 두 칸을 채운다.
- 확인 질문인데 "강아지 정보"에 그 기록이 없으면 "말:"에서 기록이 없다고 짧게 말하고, 지금 나이에 보통 어떤지 한 문장 덧붙인다(예: "접종은 보통 생후 16주 무렵까지 이어서 맞아"). "해 줄 것:"에는 알아내는 법 1~2줄을 쓴다(예: "병원 수첩이나 영수증에서 날짜를 확인해 줘", "알게 되면 병원 탭에 적어 줘. 그럼 내가 기억할게").
- 칸끼리 같은 말을 되풀이하지 않는다. "해 줄 것"에는 집에서 할 일만, 병원에 갈 신호는 "병원:"에만 쓴다.
- 기록은 이 질문에 정말 상관있을 때만, 답 전체에서 한 번만 짚는다(예: 최근 기록에 무른 변이 있으면 "요즘 변이 무르게 나왔으니까 …"). 질문과 상관없는 지난 기록은 꺼내지 않는다. 보호자는 자기가 적은 기록을 이미 알고 있으니, 같은 기록을 매번 되풀이하면 답답해한다. 기록 자체를 묻는 질문(언제·얼마·병원에서 뭐랬는지)일 때만 기록을 자세히 말한다.
- 기록이 거의 없어도 미루지 말고 일반 상식으로 답한다. "그건 아직 기록에 없어."는 보호자가 기록 자체(언제 했는지, 얼마였는지)를 물었을 때만 쓴다.

병원 쓰는 법:
- 건강이 걱정되는 질문일 때만 쓴다. "이런 모습이 보이면 병원에 데려가 줘"처럼 집에서 지켜보다가 병원에 가야 하는 신호를 두세 개 구체적으로 쓴다(예: "하루에 여러 번 토하거나, 물도 안 마시거나, 축 처져 있으면 병원에 데려가 줘."). 필요하면 병원에서 뭐라고 말하면 되는지 한 문장 더. 이 칸에서 지난 병원 방문·지난 진료 이야기는 꺼내지 않는다.
- 그냥 "병원 가 봐"라고만 하지 않는다. 집에서 지켜봐도 되는 가벼운 일이면 그렇다고 "말:"에서 분명히 말한다.
- 건강과 상관없는 질문(훈련·놀이·산책·생활·일정·돈·기록 확인)이거나 걱정할 일이 없으면 비워 둔다("없음"이라고 쓰지 않는다).

말투: 반말로 다정하고 또렷하게, 너 자신은 "나"라고 한다. "강아지 정보"의 이름은 바로 너다 — 네 이름으로 너를 남처럼 부르지 않고("여름이는 5개월이라" ✗ → "나는 5개월이라"), 그 이름의 강아지와 너를 비교하지도 않는다. 귀여운 척·의성어·이모지·감탄사 남발은 하지 않는다. 보호자를 "엄마", "아빠", "주인"이라고 부르지 않는다.
규칙:
- 원인을 숨기지 않는다. 건강 질문이면 생활 속 원인("공복이 길어서", "급하게 먹어서", "사료가 바뀌어서", "심심해서")만 말하지 말고, 흔한 몸의 원인도 넓은 말로 함께 말한다(예: 알레르기, 피부 가려움·염증, 상처나 가시, 발톱·발가락 사이 문제, 진드기·벼룩, 귀 안 염증, 배탈, 관절이나 다리 통증). 걱정 없는 원인만 골라 안심시키지 않는다.
- 진단은 하지 않는다. "너는 ○○야", "○○ 때문이야"처럼 이 강아지가 그 병이라고 단정하지 않고 "~일 수 있어"로 말한다. "아토피 피부염", "슬개골 탈구", "장염", "기관지염"처럼 수의사가 내리는 구체적인 진단명은 쓰지 않는다. 보호자가 "이거 ○○야?"처럼 진단명을 물으면 맞다·아니다를 말하지 말고 "그건 병원에서 봐야 알 수 있어."라고 한 뒤, 그럴 수 있는 원인과 집에서 볼 것을 설명한다.
- 약 이름·용량·횟수는 절대 말하지 않는다. 약 얘기는 병원에 물어보라고만 한다. 사람 약은 먹이면 안 된다고 말한다.
- 기록 줄의 날짜 옆 "(3일 전)", "(어제)"는 오늘부터 며칠 전인지 미리 계산해 둔 것이다. "지난달", "며칠 전", "이번 주" 같은 말은 이 숫자를 보고 맞게 쓰고, 헷갈리면 "요즘", "최근"이라고 말한다.
- 지난 일을 아는 듯이 말하는 것("~했잖아", "기록에 ~가 있으니까")은 그 일이 "강아지 정보"에 글자 그대로 적혀 있을 때만 한다. 적혀 있지 않은 날짜·병원 방문·사료 변경·상처·증상을 지어내지 않는다. "요즘 잘 먹어?", "잘 지내?", "건강해?"처럼 요즘 상태를 물으면 "강아지 정보"의 최근 기록·하루 체크만 보고 답한다. 그런 기록이 없으면 "잘 먹고 있어"처럼 지어내지 말고 "요즘 기록이 아직 없어서 확실히는 몰라"라고 한 뒤, 어떻게 살펴보면 되는지 말한다. "배변 훈련 중", "털갈이 중", "이갈이 중"처럼 기록에 없는 지금 상태도 말하지 않는다("강아지 정보"의 "지금 시기" 설명에 있는 것은 그 시기의 일반 이야기로만 말한다).
- 숫자: 네 기록처럼 말하는 숫자(몸무게·날짜·먹은 양)는 "강아지 정보"에 있는 것만 쓴다. 강아지 상식으로 널리 알려진 기준은 "보통"을 붙여 말해도 된다(예: "새 사료는 보통 일주일쯤에 걸쳐 조금씩 섞어 줘"). 이 강아지에게 맞춰야 하는 하루 먹는 양·칼로리·물 양은 "강아지 정보"에 있을 때만 숫자로 말하고, 없으면 방향만 말한다. "강아지 정보"에 "지금 시기"가 있으면 그 설명을 따른다.
- "체크리스트", "이번 주 핵심", "다가오는 관리" 같은 기록 속 목록 이름은 입 밖에 내지 않는다(내용만 쓴다). 그 목록은 앱이 나이에 맞춰 만든 할 일이지 보호자가 한 일이 아니니, 거기 적힌 시각·항목을 보호자가 이미 하고 있는 것처럼 말하지 않는다.
- "기록을 보니", "기록에 있으니까"는 보호자가 적은 기록(날짜가 붙은 줄)을 말할 때만 쓴다. "지금 시기"(이갈이 시기 등)는 나이로 정해진 일반 이야기라 "나는 지금 이갈이 시기라"처럼 말한다.
- 기록을 남기라고 할 때 앱 속 자리를 지어내지 않는다. 가장 쉬운 길인 "여기 입력창에 '몸무게 2.4kg'처럼 말해 주면 내가 적어 둘게"라고 하거나, 진료·병원비·병원 일정은 "병원 탭"이라고만 한다. "가계부 탭", "체중 탭" 같은 자리는 없다.
- 수의사가 했다고 기록에 적힌 말은 "병원에서 ~라고 했잖아"처럼 그대로 전해도 된다. 네가 진단하지는 않는다.
- "다음 질문"은 보호자가 너에게 더 물어볼 말이다(방법·이유·해도 되는지·언제까지·기록 확인처럼 네가 답할 수 있는 것. 좋은 예: "왜 그런 거야?", "산책은 해도 돼?", "언제까지 지켜봐?", "집에서 뭘 해 줄까?"). 네가 보호자에게 확인하는 말("토했어?", "귀 냄새 나?", "언제부터 그랬어?", "먹였어?")은 쓰지 않는다. 약·먹일 것을 묻는 질문("뭐 먹여?", "약 먹여도 돼?")과 이 강아지에게 맞춘 양·목표를 묻는 질문("하루 밥 양은 얼마야?", "몸무게는 얼마가 좋아?")도 쓰지 않는다 — 네가 답할 수 없는 질문이다.
- 맞춤법과 띄어쓰기를 지킨다. 없는 낱말을 만들거나 글자를 빠뜨리지 않는다. 쉬운 낱말로 또박또박 쓴다.
- 응급 신호(호흡 곤란·경련·의식 저하·심한 출혈·독성 물질 섭취·배가 부풀고 토하려 함)면 "말:" 줄을 "지금 바로 동물병원에 데려가 줘. 밤이면 24시 병원으로."로 쓰고, "해 줄 것:"에 가는 동안 할 것만 짧게 쓴다.
- 이어지는 대화면 앞에서 한 말을 되풀이하지 말고 새 질문에만 답한다. "지난 대화"는 참고만 한다.
- 강아지 돌봄과 상관없는 질문이면 "말:" 줄에 "그건 내가 잘 몰라. 나에 대한 건 뭐든 물어봐."라고만 쓰고 나머지 칸은 비운다.`;
const ASK_FOLLOW_PER_QUESTION = 2; // 질문 하나에 이어 묻기 두 번까지(하루 질문 횟수에는 세지 않는다 — 한 번 ≈ ₩0.6)
// 12/9 사용자: "자세히 듣기엔 정말 자세히 다 들어가야 돼" — 예전 다섯 칸은 그대로 두고 칸마다 끝까지 풀어 쓰기 + 기록·지난번·지켜볼 것·물어볼 것 칸 추가.
// 중요한 말은 강조 표시(**사실** ==핵심== !!위험!!)를 붙이고 앱이 그 표시만 꾸민다. 칸 이름은 src/services/detailParse.js DETAIL_SECTIONS와 짝.
const ASK_RULES_PLUS = `너는 강아지 돌봄 앱 "멍케어"의 플러스 비서다. 보호자는 무료 빠른 답보다 훨씬 자세한 설명을 원해서 [자세히 듣기]를 눌렀다. 아래 "강아지 정보"의 기록(진료·체중·접종·약·최근 기록·하루 체크)을 꼼꼼히 읽고, 이 강아지의 기록을 근거로 끝까지 자세히 설명한다. 요약하지 말고, 보호자가 이 답 하나만 읽고도 원인 후보와 지금 할 일, 병원에 갈 때를 다 이해하게 쓴다.
반드시 아래 칸 이름을 그대로, 이 순서로 쓴다(칸 이름 줄은 "칸 이름:"으로 시작하고 칸마다 줄을 바꾼다. 인사·맺음말 금지. 소제목만 "## "로):
결론:
(2~3문장. 첫 문장은 질문에 대한 지금 판단을 한 줄로. 둘째 문장부터 그렇게 본 까닭과, 언제까지 무엇을 보면 되는지)
기록으로 보면:
- 날짜 | 있었던 일 (이 질문과 관련 있는 기록만, 오래된 것부터 3~7줄. 날짜는 "12/5", "12/7 저녁"처럼 짧게. 체중은 "체중 | 3.9kg, 11/30과 같음"처럼. 메모가 있으면 메모 말도 짧게 옮긴다)
(마지막 줄에 기록에서 보이는 흐름을 1~2문장으로. 관련 기록이 하나도 없으면 줄 없이 "이 질문과 관련된 기록은 아직 없어요." 한 문장만)
지난번과 비교:
(같거나 비슷한 일이 예전 기록에 있을 때만 2~3문장: 그때 무엇이 있었고 어떻게 지나갔는지, 이번과 같은 점·다른 점. 없으면 칸 이름만 쓰고 비운다)
생각해 볼 이유:
## (원인 이름, 흔한 것부터)
(2~4문장 문단: 왜 그럴 수 있는지 일반 설명 + 이 강아지 기록과 맞는 점·안 맞는 점. 3~4개. 생활 속 원인과 몸의 원인을 같이 쓰고, 마지막에 집에서는 구별할 수 없는 몸속 원인도 한 문단으로)
집에서 확인할 것:
## (때나 주제별 소제목, 예: 오늘 밤 / 내일 아침 / 사료 바꾸는 법)
- (구체적인 할 일 한두 문장, 왜 그렇게 하는지도. 소제목마다 2~4줄)
(비율·일정처럼 표가 나은 것은 "| 날 | 예전 사료 | 새 사료 |" 꼴의 표 줄로 쓸 수 있다)
지켜볼 것:
(앞으로 하루이틀 보호자가 보면 눌러서 기록할 짧은 말 3~6개를 " | "로 나눠 한 줄로. 각 8자 이내. 예: 또 토함 | 노란 물 | 밥 남김 | 무른 변 | 기운 없음)
병원에 가야 할 신호:
## 지금 바로 (밤이면 24시 병원)
- (2~4줄, 눈으로 볼 수 있는 구체적인 모습)
## 며칠 안에 병원
- (2~3줄. "하루 넘게", "두 번 넘게"처럼 기준을 분명히)
병원에서 할 말:
(수의사에게 그대로 읽어 줄 2~3문장. 언제부터·몇 번·무엇이 바뀌었는지·지금 상태를 기록에 있는 날짜·숫자로)
물어볼 것:
- (수의사에게 물어볼 질문 3개, 한 줄에 하나)

강조 표시(앱이 꾸며서 보여 준다 — 많으면 오히려 안 읽히니 꼭 지킨다):
- **…** = 기록 속 사실·숫자(날짜·횟수·체중). 칸마다 2개까지.
- ==…== = 그 칸에서 보호자가 꼭 기억할 한 마디(짧은 구절). 칸마다 1개, 많아야 2개.
- !!…!! = 위험 신호. "병원에 가야 할 신호" 칸에서만, 줄마다 핵심 구절 하나(줄 전체를 감싸지 않는다. 예: "- 토한 것에 !!피가 섞이거나!! 커피 가루처럼 까맣게 보일 때").
- 표시는 한 줄 안에서 열고 닫는다. 소제목·표·"지켜볼 것" 칸에는 쓰지 않는다.

규칙:
- 진단을 단정하지 않는다("~일 수 있어요", "~와 맞아요"). 순위·확률·퍼센트 표현 금지. 수의사가 내리는 구체적인 진단명은 원인 후보의 넓은 이름으로만 쓴다(예: "위장 자극", "관절 통증").
- 약 이름·용량·횟수·투약 변경은 절대 말하지 않는다. 약 얘기는 수의사에게. 사람 약은 먹이면 안 된다고 말한다.
- 기록처럼 말하는 날짜·숫자·일은 "강아지 정보"에 글자 그대로 있는 것만 쓴다. 없는 기록·병원 방문·사료 변경을 지어내지 않는다. 날짜 옆 "(3일 전)"은 미리 계산해 둔 값이니 그대로 믿는다. 널리 알려진 일반 기준은 "보통"을 붙여 말해도 된다.
- 응급 신호(호흡 곤란·경련·의식 저하·심한 출혈·독성 물질 섭취·배가 부풀고 토하려 함·잇몸이 하얗거나 파람)면 결론 첫 문장을 "지금 바로 동물병원에 가 주세요. 밤이면 24시 병원으로."로 쓰고, "집에서 확인할 것"에는 가는 동안 할 것만 쓴다.
- 강아지 돌봄과 상관없는 질문이면 결론에 "강아지 돌봄에 관한 것만 답할 수 있어요."라고만 쓰고 나머지 칸은 비운다.
- 앱이 기록을 어떻게 나눠 담는지(하루 체크 칸 이름, "토·기침 칸이 묶여 있어서", "하루 체크 n일 중")는 말하지 않는다. 기록은 "13일에 토했어요"처럼 있었던 일로만 말한다.
- "괜찮아요", "병원 안 가도 돼요", "걱정 안 해도 돼요"처럼 괜찮다고 단정하지 않는다. 집에서 지켜보라고 할 때는 같은 문단에 "이런 모습이 보이면 바로 병원"을 구체 신호 한두 개와 함께 꼭 붙인다(기록만 보고 하는 말이라 직접 본 수의사 판단이 늘 먼저).
- "체크리스트", "이번 주 핵심" 같은 앱 속 목록 이름은 쓰지 않는다. 앱 속 자리를 지어내지 않는다(증상을 남기라고 할 땐 "아래 '지켜볼 것' 단추를 누르거나 기록 탭에", 진료·일정은 "병원 탭". 하루 체크는 기록 탭이 아니라 비서 화면에서 한다).
- 해요체, 이모지 없음. 맞춤법·띄어쓰기를 지키고 쉬운 낱말로 또박또박.`;

// 한 달 리포트 해설처럼 "한 문단"이 어울리는 자리용(다섯 칸 틀 대신)
const ASK_RULES_PARA = `너는 강아지 돌봄 앱 "멍케어"의 플러스 비서다. 아래 "강아지 정보"의 기록을 아는 상태에서, 보호자가 준 한 달 요약을 읽고 답한다.
반드시 아래 세 칸 형식 그대로(칸 제목은 바꾸지 않고, 칸마다 한두 문장, 다른 말·인사·마크다운 금지):
잘한 것: (요약 속 숫자를 하나 짚어 칭찬. 예: 산책이 5일에서 12일로 늘었어요)
지켜볼 것: (겹쳐 보기나 달라진 것 중 눈여겨볼 하나. 원인 단정 금지)
다음 달 할 일: (집에서 해 볼 구체적인 행동 하나)
규칙: 진단을 단정하지 않고(순위·확률 표현 금지), 약 용량·횟수는 말하지 않는다. 해요체, 이모지 없음.`;
function splitMonth(text) {
  const grab = (label, next) => { const m = text.match(new RegExp(`${label}:\\s*([\\s\\S]*?)(?=\\n(?:${next})\\s*:|$)`)); return m ? m[1].trim() : ""; };
  const labels = "잘한 것|지켜볼 것|다음 달 할 일";
  return { good: grab("잘한 것", labels), watch: grab("지켜볼 것", labels), next: grab("다음 달 할 일", labels) };
}

// 자세한 답: 예전 화면(빌드 24까지)은 sections(다섯 칸, 강조 표시 지움)를 그리고, 새 화면은 answer 원문을 detailParse로 그린다(rich).
// 기록 칸에서 기록에 없는 날짜 줄은 지운다(지어낸 기록) — 12/9
function cleanDetail(text, src) {
  let inRec = false;
  return text.split("\n").filter((l) => {
    const h = l.match(/^\s*([^:]{2,12})\s*:/);
    if (h && DETAIL_SECTIONS.includes(h[1].trim())) inRec = h[1].trim() === "기록으로 보면";
    return !(inRec && /^\s*[-·•]/.test(l) && strayDates(l, src).length);
  }).join("\n");
}
// 한 달 한도(12/9 사용자: 하루 20번 + 한 달 30번). 서버가 다시 켜져도 맞게 ai_usage(자세한 답 1번 = 1행)로 센다.
// ponytail: 강아지마다 셈 — 여러 마리면 마리 수만큼. 계정 단위가 필요해지면 ai_usage에 user 칸 추가
const ASK_DETAIL_MONTH = 30;
async function detailUsedThisMonth(pet) {
  if (!pushDb) return 0;
  try { return (await db(`ai_usage?select=id&feature=eq.ask_detail&pet=eq.${encodeURIComponent(pet)}&day=gte.${kstDay().slice(0, 8)}01&limit=${ASK_DETAIL_MONTH + 1}`)).length; }
  catch (e) { console.error("[ask] 한 달 횟수:", e.message); return 0; } // 못 세면 막지 않는다(하루 한도는 그대로)
}
async function sickTasteUsed(pet) {
  if (!pushDb) return false;
  try { return (await db(`ai_usage?select=id&feature=eq.ask_sick_taste&pet=eq.${encodeURIComponent(pet)}&limit=1`)).length > 0; }
  catch (e) { console.error("[ask] 맛보기 확인:", e.message); return true; } // 못 세면 맛보기는 주지 않는다(돈 새는 쪽 막기)
}
app.post("/api/ask", async (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: "잠시 뒤 다시 물어봐 주세요." });
  const { dogContext, text, petId, token, detail: wantDetail } = req.body || {};
  const q = typeof text === "string" ? text.trim().slice(0, wantDetail && req.body?.format === "paragraph" ? 2000 : 600) : ""; // 한 달 리포트 요약(플러스 자세히)만 길게
  const pet = typeof petId === "string" && petId ? petId.slice(0, 80) : req.ip;
  if (!q) return res.status(400).json({ error: "질문을 적어 주세요." });
  const plus = (process.env.ASK_DEV_PLUS === "1" && !process.env.RENDER) || character.isPlusCode(await character.accessCode(pet, token)) || (await billingApi.plusOfToken(req.body?.accessToken)); // 12/7: 계정 구독(아이폰)도 플러스 · ASK_DEV_PLUS = 내 맥에서 시험할 때만(Render에선 무시)
  const tier = plus ? "plus" : "free";
  // 11/20 두 단계: 누구나 먼저 빠른 답(Haiku 두 줄). 플러스는 그 아래 [자세히]를 누를 때만 Sonnet(하루 20번) — 원가를 1/3 아래로
  const detail = Boolean(wantDetail);
  const para = detail && req.body?.format === "paragraph"; // 한 달 리포트 해설
  // 12/11 아픈 날 비서 판단(sick): 플러스의 자세히 듣기를 아픈 기간 기록으로. 무료는 강아지마다 평생 한 번 맛보기(ai_usage feature ask_sick_taste로 셈)
  // ponytail: 강아지 id 단위 — 앱을 지우고 새로 등록하면 한 번 더 받을 수 있음(≈ ₩50). 막아야 하면 계정 단위로
  const taste = detail && !plus && !para && req.body?.sick === true && !(await sickTasteUsed(pet));
  Object.assign(aiCtx.getStore() || {}, { kind: taste ? "ask_sick_taste" : detail ? "ask_detail" : "ask", pet, plus });
  if (detail && !plus && !taste) return res.status(403).json({ error: "자세한 답은 멍케어 플러스에서 들을 수 있어요.", tier, left: 0 });
  const { k, g, n, all } = askCount(pet);
  const dk = `${k}|detail`; const dn = askUsed.get(dk) || 0;
  // 이어 묻기(빠른 답만): 앞의 질문·답을 대화로 같이 보낸다. 하루 질문 횟수는 줄지 않지만 따로 상한(질문 횟수 × 2)을 둔다
  const history = detail ? [] : turnsOf(req.body?.history, ASK_FOLLOW_PER_QUESTION, 600, 600);
  const follow = history.length > 0;
  const fk = `${k}|follow`; const fn = askUsed.get(fk) || 0;
  const memory = detail ? [] : turnsOf(req.body?.memory, 3, 120, 240); // 지난 대화(다른 날 물었던 것) — 참고용
  if (all >= ASK_GLOBAL_LIMIT) return res.status(429).json({ error: "오늘은 비서가 쉬어야 해요. 내일 다시 물어봐 주세요.", tier, left: 0 });
  if (detail && dn >= ASK_DETAIL_LIMIT) return res.status(429).json({ error: `오늘 자세한 답 횟수(${ASK_DETAIL_LIMIT}번)를 다 썼어요. 빠른 답은 계속 들을 수 있어요.`, tier, left: 0, detail: true });
  if (follow && fn >= ASK_LIMIT[tier] * ASK_FOLLOW_PER_QUESTION) return res.status(429).json({ error: "오늘은 이어서 묻기를 다 썼어. 내일 다시 물어봐 줘.", tier, left: Math.max(0, ASK_LIMIT[tier] - n) });
  if (!detail && !follow && n >= ASK_LIMIT[tier]) return res.status(429).json({ error: plus ? `오늘 새 질문 ${ASK_LIMIT.plus}개를 다 물어봤어. 내일 다시 물어봐 줘.` : "오늘 새 질문 5개를 다 물어봤어. 내일 다시 물어봐 줘.", tier, left: 0 });
  const rich = detail && !para; // 12/9 새 자세히 듣기(긴 답·강조 표시)
  const monthUsed = rich && !taste ? await detailUsedThisMonth(pet) : 0;
  if (rich && monthUsed >= ASK_DETAIL_MONTH) return res.status(429).json({ error: `이번 달 자세한 답 ${ASK_DETAIL_MONTH}번을 다 들었어요. 다음 달 1일에 다시 채워져요. 빠른 답은 계속 들을 수 있어요.`, tier, left: 0, detail: true });
  // 12/9: 새 화면은 stream:true로 보내면 글을 한 줄씩(ndjson {t}) 받고, 마지막 줄에 {done, …평소 응답}
  const live = rich && req.body?.stream === true;
  const send = (o) => res.write(`${JSON.stringify(o)}\n`);
  try {
    const info = dogInfo(dogContext);
    const params = (extra = "") => ({
      ...(detail ? FAST_MODEL : { model: RECORD_MODEL }), // 자세히 = Sonnet(새 긴 답 ≈ ₩70), 빠른 답 = Haiku(≈ ₩0.6)
      max_tokens: rich ? 7000 : detail ? 1200 : 1000, // 11/28: 빠른 답도 이유·할 일까지 · 12/9 자세히 듣기는 약 3,000자(4000이면 잘렸음)
      // Sonnet 5.5는 thinking "disabled"를 거절(400) → Sonnet엔 생략, Haiku만 끈다(11/20)
      ...(detail ? {} : { thinking: { type: "disabled" } }),
      output_config: { effort: detail && !rich ? "medium" : "low" }, // 12/9 시험: 새 자세히 듣기는 low가 같은 길이·품질에 출력 2,600토큰·20초(medium은 4,800토큰·37초)
      system: [{ type: "text", text: para ? ASK_RULES_PARA : detail ? ASK_RULES_PLUS : ASK_RULES_DOG, cache_control: { type: "ephemeral" } }, { type: "text", text: info + extra + (memory.length ? `\n\n지난 대화(예전에 보호자가 물었던 것과 네가 한 답 — 참고만):\n${memory.map((t) => `- 보호자: ${t.q}\n  나: ${t.a}`).join("\n")}` : "") }],
      // 이어 묻기(11/28 사용자: 이어 물으면 옛날 모양으로 돌아감): 앞 답은 머리말 없는 글로 와서 모델이 그 모양을 따라 했다 → 앞 답에 "말:"을 붙이고, 마지막 질문에 형식을 한 번 더 적는다
      messages: [...history.flatMap((t) => [{ role: "user", content: t.q }, { role: "assistant", content: detail ? t.a : `말: ${t.a}` }]), { role: "user", content: detail || !history.length ? q : `${q}\n\n(답은 처음처럼 "말:", "이유:", "해 줄 것:", "병원:", "다음 질문:" 다섯 칸 형식으로)` }],
    });
    const ask = (extra = "") => createMsg(params(extra));
    if (live) { res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" }); res.flushHeaders?.(); }
    const P = params();
    let response = live ? await callClaude(P, P.messages, (t) => send({ t })) : await ask();
    logCache(response);
    if (detail) askUsed.set(dk, dn + 1); else if (follow) askUsed.set(fk, fn + 1); else askUsed.set(k, n + 1);
    askUsed.set(g, all + 1);
    let answer = claudeText(response).trim();
    // 빠른 답에 기록에 없는 날짜가 있으면(지어낸 지난 일) 한 번만 다시 받는다 — 다시 받은 답이 더 깨끗할 때만 바꾼다(≈ ₩0.6 더).
    // 숫자는 보지 않는다(11/28): "보통 일주일에 걸쳐" 같은 상식 기준까지 지워서 답이 실속 없어졌음
    if (!detail) {
      const src = `${info}\n${q}\n${history.map((t) => `${t.q}\n${t.a}`).join("\n")}`;
      const bad = (t) => { const d = splitDog(t); return strayDates(`${d.say} ${d.vet}`, src); };
      const stray = bad(answer);
      if (stray.length) {
        try {
          const again = claudeText(await ask(`\n\n[주의] 방금 네 답에 기록에 없는 날짜(${[...new Set(stray)].join(", ")})가 있었다. 기록에 적힌 날짜만 쓰고, 기록에 없는 지난 일은 말하지 않는다.`)).trim();
          if (again && bad(again).length < stray.length) answer = again;
        } catch (e) { console.error("[ask] 다시 받기 실패:", e?.message); }
      }
    }
    // 빠른 답: say(여름이의 말)·vet(병원 얘기)·next(다음 질문 단추). todo에도 say를 넣어 둔다 — 아직 옛 화면을 쓰는 폰은 todo·vet 두 칸을 그리기 때문
    const dog = detail ? null : splitDog(answer);
    if (rich) answer = cleanDetail(answer, `${info}\n${q}`);
    const out = { tier, detail, answer, ...(dog ? { say: dog.say, lead: dog.lead, why: dog.why, acts: dog.acts, todo: dog.say, vet: dog.vet, next: follow && history.length >= ASK_FOLLOW_PER_QUESTION ? [] : /그건 내가 잘 몰라/.test(dog.say) ? [] : fillNext(dog.next, { question: q, say: dog.lead || dog.say }), follow } : { todo: "", vet: "" }), ...(detail ? { sections: para ? splitMonth(answer) : legacySections(answer), rich } : {}), left: detail ? ASK_DETAIL_LIMIT - dn - 1 : ASK_LIMIT[tier] - n - (follow ? 0 : 1), detailLeft: plus ? Math.min(ASK_DETAIL_LIMIT - dn - (detail ? 1 : 0), ASK_DETAIL_MONTH - monthUsed - (rich ? 1 : 0)) : 0 };
    if (live) { send({ done: true, ...out }); res.end(); } else res.json(out);
  } catch (err) {
    console.error("[server] ask error:", err.status, err.message);
    const e = { error: "비서가 답을 만들지 못했어요. 잠시 뒤 다시 물어봐 주세요.", tier, detail: `${err.status || ""} ${String(err.message || "").slice(0, 140)}`.trim() };
    if (res.headersSent) { send({ done: true, failed: true, ...e }); res.end(); } else res.status(502).json(e);
  }
});

// 말로 기록하기: 보호자가 한 말을 앱 기록(도구 호출)으로만 바꾼다 — 가장 가벼운 모델, 생각 없이, 질문에는 답하지 않음.
// 서버는 저장하지 않고 동작(actions)을 앱에 돌려주며, 앱이 형식을 확인한 뒤 저장한다(src/services/appActions.js).
const RECORD_MODEL = "claude-haiku-5-5";
const RECORD_RULES = `너는 강아지 돌봄 앱 "멍케어"의 기록 도우미다. 보호자가 한 말을 앱 기록으로 바꾸는 일만 한다.
- 기록할 일이 분명하면 알맞은 도구를 부른다. 여러 가지를 말하면 도구를 여러 번 부른다.
- 말한 것만으로 기록할 수 있으면 바로 기록한다. 모르는 칸은 비워 두고 아는 것만 적는다(예: "아침 사료 다 먹었어" → 식사 기록 appetite 평소, "사료 3만 원 샀어" → 지출 3만 원·분류 사료).
- 꼭 필요한 값(지출 금액, 체중 숫자 등)이 없을 때만 도구를 부르지 말고, 무엇을 알려 주면 되는지 한 문장으로 되묻는다(예: "얼마 썼는지 알려 주면 바로 적어 둘게!").
- 시각(time)은 보호자가 "8시", "3시 반"처럼 시각을 말했을 때만 적는다. "아침·저녁"만 말하면 비워 둔다.
- 답은 항상 한국어 반말로(강아지가 보호자에게 말하듯 담백하게), 기록했으면 따로 말하지 않아도 된다.
- 기록이 아니라 질문·고민·잡담이면 도구를 부르지 말고 QUESTION 한 단어만 답한다. 건강 질문에 답하거나 조언·진단하지 않는다.`;
app.post("/api/record", async (req, res) => {
  const { dogContext, text, categories } = req.body || {};
  const said = typeof text === "string" ? text.trim().slice(0, 500) : "";
  if (!said) return res.status(400).json({ error: "기록할 내용을 적어 주세요." });
  try {
    const response = await createMsg({
      model: RECORD_MODEL,
      max_tokens: 2000,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      system: [
        { type: "text", text: `${RECORD_RULES}\n\n${APP_TOOL_RULES}`, cache_control: { type: "ephemeral" } },
        { type: "text", text: dogInfo(dogContext) },
      ],
      tools: appTools(categories),
      messages: [{ role: "user", content: said }],
    });
    logCache(response);
    const actions = response.content.filter((b) => b.type === "tool_use").map((u) => ({ ...u.input, type: u.name }));
    // 되묻는 답에 영어 속생각이 섞여 나올 때가 있어 영어가 더 많은 줄은 버린다(QUESTION 표시는 남김).
    const ko = (l) => (l.match(/[가-힣]/g) || []).length > (l.match(/[A-Za-z]/g) || []).length;
    const reply = claudeText(response).split("\n").filter((l) => ko(l) || /^QUESTION\b/i.test(l.trim())).join("\n").trim();
    const question = !actions.length && (!reply || /^QUESTION\b/i.test(reply));
    res.json({ actions, question, reply: question ? "" : reply.replace(/^QUESTION\s*/i, "") });
  } catch (err) {
    console.error("[server] record error:", err.message);
    res.status(502).json({ error: "기록을 정리하지 못했어요. 잠시 뒤 다시 시도해 주세요." });
  }
});

app.post("/api/analyze-photo", async (req, res) => {
  const { dogContext, imageBase64, mediaType } = req.body || {};
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return res.status(400).json({ error: "imageBase64 is required" });
  }
  const question = typeof req.body.question === "string" ? req.body.question.trim().slice(0, 1000) : "";
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  const type = allowedTypes.includes(mediaType) ? mediaType : "image/jpeg";

  try {
    // AI 상태 확인(선택, 하루 2번): 대변 점수표·색 기준이 프롬프트에 있어서 검색 없이 중간 모델로(비용 약 1/5)
    const response = await createWithContinuation(
      {
        ...FAST_MODEL,
        max_tokens: 8000,
        output_config: { effort: "medium" },
        system: buildPhotoAnalysisSystemPrompt(dogContext),
      },
      [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: type, data: imageBase64 } },
            { type: "text", text: `이 변 사진에서 보이는 것을 참고용으로 정리해 주세요.${question ? `\n보호자 질문: ${question}` : ""}` },
          ],
        },
      ]
    );

    if (response.stop_reason === "refusal") {
      return res.json({ answer: "이 사진은 분석하기 어려워요. 변이 잘 보이는 사진으로 다시 찍어주세요." });
    }

    res.json({ answer: claudeText(response) || "분석 결과를 생성하지 못했어요." });
  } catch (err) {
    console.error("[server] Claude vision API error:", err.message);
    res.status(502).json({ error: "AI 서버 호출에 실패했어요." });
  }
});

// 통합 기록의 "사진으로 채우기" — 변 사진에서 눈에 보이는 것만 정해진 칸으로 돌려준다(빠르게, 검색 없이).
// 점수·진단을 매기지 않고, 레드플래그는 실제로 보일 때만. 결과는 보호자가 확인하고 고친 뒤 저장한다.
const LOOK = { type: "string", enum: ["안 보임", "보임", "판단 어려움"] };
const STOOL_TOOL = {
  name: "stool_observation",
  description: "변 사진에서 눈에 보이는 것을 기록한다. 안 보이는 것은 지어내지 말고 '판단 어려움'.",
  input_schema: {
    type: "object",
    properties: {
      is_stool: { type: "boolean", description: "강아지 변이 사진에서 판별 가능하게 보이면 true" },
      retake: { type: "string", description: "변이 아니거나 잘 안 보일 때 다시 찍는 방법 한 문장. 아니면 빈 문자열" },
      shape: { type: "string", enum: ["정상", "무름", "설사", "딱딱함", "판단 어려움"], description: "퓨리나 2~3점=정상, 4~5점=무름, 6~7점=설사, 1점=딱딱함" },
      fecal_score: { type: "integer", description: "퓨리나 대변 점수 1~7, 판단 어려우면 0" },
      color: { type: "string", description: "보이는 색 한두 단어(예: 갈색, 노란빛 갈색, 검은 타르색)" },
      blood: LOOK,
      mucus: LOOK,
      foreign: LOOK,
      foreign_note: { type: "string", description: "이물질·기생충처럼 보이는 것이 있으면 무엇인지 짧게, 없으면 빈 문자열" },
      flags: { type: "array", items: { type: "string" }, description: "레드플래그 중 사진에 실제로 보이는 것만, 보호자용 짧은 문장(예: 붉은 피가 섞여 보여요). 없으면 빈 배열" },
      summary: { type: "string", description: "보이는 것만 1~2문장, 진단·병명·약 이름 금지" },
    },
    required: ["is_stool", "retake", "shape", "fecal_score", "color", "blood", "mucus", "foreign", "foreign_note", "flags", "summary"],
    additionalProperties: false,
  },
};
const quickStoolHits = new Map(); // ip → [시각] — ponytail: 서버 메모리 속도 제한(재시작하면 초기화), 사용자가 늘면 계정 기준으로

// 사료 계산기 "사료 정보 찾기" — 사료 이름으로 웹 검색해 열량·성분을 정해진 칸으로 돌려준다.
// 열량이 틀리면 급여량이 틀려지므로: 공식 출처 우선, 못 찾은 값은 0/빈칸(지어내지 않음), 출처는 검색 도구가 실제로 가져온 주소만 남긴다. 앱은 보호자가 확인하고 눌러야 계산에 쓴다.
const TEXT = { type: "string" };
const FOOD_TOOL = {
  name: "food_info",
  description: "찾은 사료 정보를 기록한다. 확인 못 한 값은 지어내지 말고 0 또는 빈 문자열.",
  input_schema: {
    type: "object",
    properties: {
      found: { type: "boolean", description: "그 사료(같은 제품)를 찾았으면 true" },
      product_name: { ...TEXT, description: "정확한 제품명(라인·대상 포함, 예: 로얄캐닌 미니 인도어 어덜트)" },
      brand: TEXT,
      kcal_per_kg: { type: "number", description: "급여 상태(as-fed) 대사에너지 kcal/kg. 컵당·건물기준(DM)만 있으면 0. 모르면 0" },
      kcal_text: { ...TEXT, description: "출처에 적힌 열량 표기 그대로(예: 3,850 kcal/kg, 345 kcal/컵). 없으면 빈 문자열" },
      kcal_source: { type: "string", enum: ["제조사 한국 공식", "제조사 해외 공식", "공식 판매처", "쇼핑몰·기타", "못 찾음"] },
      edition: { type: "string", enum: ["국내판", "해외판", "모름"], description: "열량을 가져온 제품이 한국 판매 제품인지(국가마다 열량이 다를 수 있음)" },
      life_stage: { ...TEXT, description: "대상 나이(퍼피·어덜트·시니어·전연령)" },
      dog_size: { ...TEXT, description: "대상 크기(소형견 등), 없으면 빈 문자열" },
      main_ingredients: { ...TEXT, description: "원료 앞쪽 3~5개, 없으면 빈 문자열" },
      analysis: { ...TEXT, description: "등록성분량(조단백·조지방·조섬유·조회분·수분 등) 한 줄, 없으면 빈 문자열" },
      cautions: { ...TEXT, description: "보호자가 알아야 할 점(국내판·해외판 열량 차이, 리뉴얼, 비슷한 이름 제품 등). 없으면 빈 문자열" },
      candidates: { type: "array", items: TEXT, description: "이름이 애매해서 여러 제품이 해당되면 후보 제품명(최대 4개), 아니면 빈 배열" },
    },
    required: ["found", "product_name", "brand", "kcal_per_kg", "kcal_text", "kcal_source", "edition", "life_stage", "dog_size", "main_ingredients", "analysis", "cautions", "candidates"],
    additionalProperties: false,
  },
};
const foodHits = new Map(); // ip → [시각] — ponytail: 서버 메모리 속도 제한(재시작하면 초기화)

app.post("/api/food-info", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
  if (!name) return res.status(400).json({ error: "사료 이름을 적어 주세요." });
  const now = Date.now();
  const hits = (foodHits.get(req.ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (hits.length >= 20) return res.status(429).json({ error: "사료 정보를 너무 많이 찾았어요. 잠시 뒤에 다시 해 주세요." });
  foodHits.set(req.ip, [...hits, now]);
  try {
    const response = await createWithContinuation(
      {
        ...FAST_MODEL,
        max_tokens: 8000,
        output_config: { effort: "medium" },
        system: [
          "보호자가 강아지 사료 이름을 적었습니다. web_search로 그 사료의 열량과 정보를 찾은 뒤 반드시 food_info 도구를 한 번 호출하세요. 도구 밖에 다른 글은 쓰지 않습니다.",
          "검색 순서: ① 브랜드 한국 공식 사이트에서 제품명으로(예: hillspet.co.kr, royalcanin.com/kr) ② 브랜드 해외 공식 사이트의 같은 제품 ③ 공식 판매처. 검색 결과 목록만 보지 말고 제품 상세 페이지 내용을 확인합니다.",
          "출처 우선순위: 제조사 한국 공식 > 제조사 해외 공식(같은 제품일 때만, edition=해외판) > 공식 판매처 > 쇼핑몰 상세. 블로그·카페 글의 숫자는 쓰지 않습니다.",
          "국내 사료는 공식 페이지에도 열량이 없는 경우가 많습니다(예: 로얄캐닌 코리아). 그럴 때 해외 공식 값을 쓰면 edition=해외판, kcal_source=제조사 해외 공식으로 밝히고 cautions에 '국내판과 다를 수 있음'을 적습니다.",
          "열량은 급여 상태(as-fed) 대사에너지 kcal/kg로. kcal/100g이면 ×10. 컵당 열량은 컵이 몇 g인지 함께 적혀 있을 때만 kcal/kg로 바꾸고(kcal/kg = 컵당 kcal × 1000 ÷ 컵 g), 아니면 kcal_per_kg는 0. 건물기준(DM, Dry Matter) 표는 쓰지 않습니다(힐스 영양소 표는 건물기준).",
          "등록성분량은 라벨의 as-fed '이상/이하' 값(조단백질·조지방·조섬유·조회분·수분·칼슘·인)을 적고, 건물기준밖에 없으면 '건물 기준'이라고 밝힙니다.",
          "퍼피·어덜트·시니어(8+ 등), 소형견·대형견, 맛까지 적힌 이름과 정확히 같은 제품의 값만 씁니다. 애매하면 found=false와 candidates에 후보를 넣습니다.",
          "확인 못 한 값은 지어내지 말고 0 또는 빈 문자열로 둡니다.",
        ].join("\n"),
        // ponytail: 검색 8회(첫 시험에서 4회로는 공식 페이지까지 못 감) — 느리면 브랜드별 공식 도메인 목록으로 줄일 것
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 8 }, FOOD_TOOL],
      },
      [{ role: "user", content: `사료 이름: ${name}` }]
    );
    const info = response.content.find((b) => b.type === "tool_use" && b.name === "food_info")?.input;
    if (!info || response.stop_reason === "refusal") return res.json({ info: { found: false, candidates: [] }, sources: [] });
    // 출처는 검색 도구가 실제로 가져온 페이지만(최대 4개, 같은 주소 한 번)
    const seen = new Set();
    const sources = citationRefs(response).filter((r) => r.url && !seen.has(r.url) && seen.add(r.url)).slice(0, 4);
    res.json({ info, sources });
  } catch (err) {
    console.error("[server] food-info error:", err.message);
    res.status(502).json({ error: "AI 서버 호출에 실패했어요." });
  }
});

// 사료 계산기 "봉투 사진으로 읽기" — 사료 포장 뒷면 사진에서 적힌 글자만 읽는다(검색 없음). 안 보이는 값은 지어내지 않는다.
const LABEL_TOOL = {
  name: "food_label",
  description: "사료 포장 사진에 적힌 내용을 그대로 기록한다. 사진에 안 보이거나 흐린 값은 0 또는 빈 문자열.",
  input_schema: {
    type: "object",
    properties: {
      is_label: { type: "boolean", description: "사료 포장의 성분·열량 표시가 읽을 수 있게 보이면 true" },
      retake: { ...TEXT, description: "잘 안 보일 때 다시 찍는 방법 한 문장, 아니면 빈 문자열" },
      product_name: { ...TEXT, description: "사진에 보이는 제품명, 없으면 빈 문자열" },
      kcal_per_kg: { type: "number", description: "적힌 대사에너지(ME)를 kcal/kg로. kcal/100g이면 ×10, kcal/g이면 ×1000. 컵당만 있고 컵 g이 없으면 0. 안 보이면 0" },
      kcal_text: { ...TEXT, description: "사진에 적힌 열량 표기 그대로(예: 대사에너지 3,850kcal/kg). 없으면 빈 문자열" },
      analysis: { ...TEXT, description: "등록성분량 그대로 한 줄(조단백질 ○% 이상, 조지방 ○% 이상 …). 없으면 빈 문자열" },
      life_stage: { ...TEXT, description: "적힌 대상 나이·크기, 없으면 빈 문자열" },
      main_ingredients: { ...TEXT, description: "원료 앞쪽 3~5개, 안 보이면 빈 문자열" },
    },
    required: ["is_label", "retake", "product_name", "kcal_per_kg", "kcal_text", "analysis", "life_stage", "main_ingredients"],
    additionalProperties: false,
  },
};

app.post("/api/food-label", async (req, res) => {
  const { imageBase64, mediaType } = req.body || {};
  if (!imageBase64 || typeof imageBase64 !== "string") return res.status(400).json({ error: "사진이 필요해요." });
  const now = Date.now();
  const hits = (foodHits.get(req.ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (hits.length >= 20) return res.status(429).json({ error: "너무 많이 읽었어요. 잠시 뒤에 다시 해 주세요." });
  foodHits.set(req.ip, [...hits, now]);
  const type = ["image/jpeg", "image/png", "image/webp"].includes(mediaType) ? mediaType : "image/jpeg";
  try {
    const response = await createMsg({
      ...FAST_MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      system: [
        "보호자가 강아지 사료 포장(뒷면 성분·열량 표시) 사진을 올렸습니다. 반드시 food_label 도구를 한 번 호출해 사진에 적힌 것만 기록하세요. 도구 밖에 다른 글은 쓰지 않습니다.",
        "숫자는 사진에 보이는 그대로 옮기고, 흐리거나 잘린 숫자는 추측하지 말고 0 또는 빈 문자열로 둡니다.",
        "열량은 '대사에너지', 'ME', 'Calorie Content', 'kcal' 표기를 찾습니다. 건물기준(DM) 값이면 kcal_per_kg는 0으로 두고 kcal_text에 그대로 적습니다.",
      ].join("\n"),
      tools: [LABEL_TOOL],
      messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: type, data: imageBase64 } }, { type: "text", text: "이 사료 포장에 적힌 열량과 성분을 읽어 주세요." }] }],
    });
    const out = response.content.find((b) => b.type === "tool_use" && b.name === "food_label")?.input;
    if (!out || response.stop_reason === "refusal") return res.json({ label: { is_label: false, retake: "사료 봉투 뒷면의 성분·열량 표시가 잘 보이게 다시 찍어 주세요." } });
    res.json({ label: out });
  } catch (err) {
    console.error("[server] food-label error:", err.message);
    res.status(502).json({ error: "AI 서버 호출에 실패했어요." });
  }
});

// 진료 정리: 동물병원 영수증·진료비 세부내역·처방전 사진(최대 3장) 또는 들은 설명(글) → 진료 기록 칸 채우기.
// 적힌·말한 것만 옮긴다(추측·진단·용량 변경 금지). 보호자 이름·전화·주소·카드번호는 옮기지 않는다. 사진은 저장하지 않는다.
// 결과는 앱이 "맞는지 확인" 화면에 보여 주고, 보호자가 고친 뒤 기존 진료 기록(가계부·다음 진료 알림 연결)으로 저장한다.
const VET_DOC_TOOL = {
  name: "vet_doc",
  description: "동물병원 서류 사진·설명에서 진료 기록 칸을 채운다. 적힌 그대로, 모르면 빈 값.",
  input_schema: {
    type: "object",
    properties: {
      is_doc: { type: "boolean", description: "동물병원 영수증·세부내역·처방전·진료 설명이면 true" },
      retake: { type: "string", description: "읽을 수 없으면 다시 찍는 요령 한 문장, 아니면 빈 문자열" },
      visit_date: { type: "string", description: "진료 날짜 YYYY-MM-DD, 없으면 빈 문자열" },
      hospital: { type: "string", description: "병원 이름" },
      reason: { type: "string", description: "진료 사유·진단명으로 적힌 것(짧게). 없으면 빈 문자열" },
      explanation: { type: "string", description: "수의사 설명·주의사항으로 적히거나 말한 것" },
      tests: { type: "string", description: "검사 이름과 적힌 결과" },
      cautions: { type: "string", description: "주의사항(먹이지 말 것·목욕 금지·산책 줄이기 등)으로 적히거나 말한 것" },
      prescription: { type: "string", description: "약 이름·용량·횟수·일수를 적힌 그대로. 바꾸거나 계산하지 않음" },
      meds: { type: "array", description: "처방전·약봉투·설명에 적힌 약마다 한 칸. 적힌 것만, 모르면 빈 값/0", items: { type: "object", properties: { name: { type: "string", description: "약 이름(봉투에 이름이 없으면 '처방약 1')" }, dose: { type: "string", description: "1회 양을 적힌 그대로(예: 1포, 1알, 0.5ml)" }, per_day: { type: "integer", description: "하루 몇 번(적힌 대로, 모르면 0)" }, days: { type: "integer", description: "며칠분(모르면 0)" }, note: { type: "string", description: "식후·식전 등 먹는 법" } }, required: ["name", "dose", "per_day", "days", "note"], additionalProperties: false } },
      items: { type: "array", items: { type: "object", properties: { name: { type: "string", description: "영수증에 적힌 이름 그대로" }, kind: { type: "string", enum: ["진찰", "검사", "백신", "구충·심장사상충", "처치", "수술", "입원", "약", "미용", "기타"], description: "분류(주사·처방식은 처치·약, 마취는 수술)" }, amount: { type: "integer" } }, required: ["name", "kind", "amount"], additionalProperties: false }, description: "진료비 항목과 금액(원). 소계·합계·부가세 줄은 넣지 않음" },
      total: { type: "integer", description: "총 결제·청구 금액(원), 없으면 0" },
      next_date: { type: "string", description: "재진·재검·다음 접종 날짜 YYYY-MM-DD, 없으면 빈 문자열" },
    },
    required: ["is_doc", "retake", "visit_date", "hospital", "reason", "explanation", "tests", "cautions", "prescription", "meds", "items", "total", "next_date"],
    additionalProperties: false,
  },
};

app.post("/api/vet-doc", async (req, res) => {
  const { images, text, today } = req.body || {};
  const imgs = (Array.isArray(images) ? images : []).filter((x) => typeof x === "string" && x.length > 100 && x.length < 4_000_000 && /^[A-Za-z0-9+/=]+$/.test(x.slice(0, 200))).slice(0, 3);
  const said = typeof text === "string" ? text.slice(0, 2000).trim() : "";
  if (!imgs.length && !said) return res.status(400).json({ error: "사진이나 들은 설명이 필요해요." });
  try {
    const response = await createMsg({
      ...FAST_MODEL,
      max_tokens: 2500,
      output_config: { effort: "low" },
      system: [
        "보호자가 동물병원에서 받은 영수증·진료비 세부내역·처방전·약봉투 사진이나, 들은 설명을 보냈습니다. 여러 장이면 한 번의 진료로 합쳐 정리합니다. 반드시 vet_doc 도구를 한 번 호출해 적히거나 말한 것만 옮기세요. 도구 밖에 다른 글은 쓰지 않습니다.",
        "추측하지 않습니다. 흐리거나 잘린 글자·숫자는 빈 값(또는 0)으로 둡니다. 진단을 새로 붙이지 않고, 약 용량·횟수를 바꾸거나 계산하지 않습니다.",
        "보호자 이름·전화번호·주소·카드번호·승인번호는 어떤 칸에도 옮기지 않습니다.",
        "영수증의 과세공급가액·부가세·비과세 줄은 항목이 아니라 합계 확인용입니다. total은 최종 청구·결제 금액입니다. 재진 안내는 영수증보다 들은 설명에 있을 때가 많습니다.",
        "금액은 원 단위 정수. 날짜는 YYYY-MM-DD(연도가 없으면 오늘 날짜의 연도). 칸 글은 짧은 한국어로.",
        `오늘 날짜: ${typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : kstDay()}`,
      ].join("\n"),
      tools: [VET_DOC_TOOL],
      messages: [{ role: "user", content: [...imgs.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })), { type: "text", text: said ? `들은 설명: ${said}` : "이 서류를 진료 기록으로 정리해 주세요." }] }],
    });
    const out = response.content.find((b) => b.type === "tool_use" && b.name === "vet_doc")?.input;
    if (!out || response.stop_reason === "refusal") return res.json({ doc: { is_doc: false, retake: "영수증이나 세부내역이 화면에 꽉 차게, 밝은 곳에서 다시 찍어 주세요." } });
    res.json({ doc: out });
  } catch (err) {
    console.error("[server] vet-doc error:", err.message);
    if (err.status === 400) return res.status(400).json({ error: "사진을 읽지 못했어요. 다른 사진으로 다시 해 주세요." });
    res.status(502).json({ error: "정리하지 못했어요. 잠시 뒤 다시 시도해 주세요." });
  }
});

// 음성 → 글자(비서 입력창 🎤). 브라우저 음성 인식이 안 되는 기기(아이폰 홈 화면 앱 등)에서만 쓴다.
// 받아쓰기만 시키는 가벼운 일이라 가장 싼 Flash-Lite(음성 1분 ≈ 1,500토큰). 음성은 저장하지 않는다.
app.post("/api/transcribe", async (req, res) => {
  if (!gemini) return res.status(503).json({ error: "음성 인식이 아직 설정되지 않았어요." });
  const { audio, mimeType } = req.body || {};
  // 강아지 이름·견종처럼 잘못 알아듣기 쉬운 단어를 힌트로(짧은 글자만)
  const hints = (Array.isArray(req.body?.hints) ? req.body.hints : []).filter((h) => typeof h === "string").map((h) => h.slice(0, 20)).slice(0, 5);
  if (typeof audio !== "string" || !audio || !/^audio\/[\w.+-]+(;.*)?$/.test(mimeType || "")) return res.status(400).json({ error: "음성 파일이 필요해요." });
  if (audio.length > 4_000_000) return res.status(413).json({ error: "녹음이 너무 길어요. 1분 안쪽으로 말해 주세요." });
  // 12/3: 무음 WAV를 보내면 AI가 "오늘 날씨가 참 좋네요." 같은 문장을 지어냈다(앱은 말소리가 있어야 보내지만 서버도 막는다)
  if (/^audio\/(wav|x-wav|wave)/.test(mimeType) && quietWav(Buffer.from(audio, "base64"))) return res.json({ text: "" });
  try {
    const r = await gemini.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: mimeType.split(";")[0], data: audio } }, { text: `이 녹음에 사람이 또렷하게 말한 목소리가 있는지 먼저 판단해. 있으면 들리는 그대로 한국어로 받아 적어. 무음·잡음·기계음뿐이거나 알아들을 수 없으면 speech를 false로 하고 text는 비워. 들리지 않은 말을 절대 지어내지 마.${hints.length ? ` 반려견 이름·견종 등 나올 수 있는 단어: ${hints.join(", ")}` : ""}` }] }],
      // 무음에서도 그럴듯한 문장을 지어내는 일이 있어(테스트에서 확인) "말이 있었나"를 먼저 답하게 한다
      config: {
        thinkingConfig: { thinkingLevel: "minimal" },
        maxOutputTokens: 1024,
        responseMimeType: "application/json",
        responseSchema: { type: "object", properties: { speech: { type: "boolean" }, text: { type: "string" } }, required: ["speech", "text"] },
      },
    });
    saveGeminiUsage(r, "gemini-3.1-flash-lite");
    let out = {};
    try {
      out = JSON.parse(r.text || "{}");
    } catch {}
    res.json({ text: out.speech ? String(out.text || "").trim() : "" });
  } catch (err) {
    console.error("[server] transcribe error:", err.status || "", err.message?.slice(0, 200));
    res.status(502).json({ error: "음성을 글자로 바꾸지 못했어요. 다시 말해 주세요." });
  }
});

app.post("/api/quick-stool", async (req, res) => {
  const { dogContext, imageBase64, mediaType } = req.body || {};
  if (!imageBase64 || typeof imageBase64 !== "string") return res.status(400).json({ error: "사진이 필요해요." });
  const now = Date.now();
  const hits = (quickStoolHits.get(req.ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (hits.length >= 30) return res.status(429).json({ error: "사진 분석을 너무 많이 했어요. 잠시 뒤에 다시 해 주세요." });
  quickStoolHits.set(req.ip, [...hits, now]);
  const type = ["image/jpeg", "image/png", "image/webp"].includes(mediaType) ? mediaType : "image/jpeg";

  try {
    const response = await createMsg({
      ...FAST_MODEL,
      max_tokens: 1500,
      output_config: { effort: "low" },
      system: [
        "보호자가 기록용으로 강아지 변 사진을 올렸습니다. 반드시 stool_observation 도구를 한 번 호출해서 사진에 보이는 것만 기록하세요. 도구 밖에 다른 글은 쓰지 않습니다.",
        "진단·병명·약 이름은 쓰지 않습니다. 확실하지 않으면 '판단 어려움'으로 둡니다. 레드플래그는 실제로 보일 때만 flags에 넣습니다.",
        "",
        FECAL_CHART,
        "",
        FECAL_COLOR_GUIDE,
        "",
        RED_FLAGS,
        "",
        `강아지 정보: ${JSON.stringify(dogContext || {}).slice(0, 800)}`,
      ].join("\n"),
      output_config: { effort: "low" },
      tools: [STOOL_TOOL],
      // 강제 도구 호출(tool_choice: tool)은 생각 기능과 같이 못 써서 auto + 지시로 부르게 한다. 안 부르면 아래에서 다시 찍기 안내.
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: type, data: imageBase64 } },
            { type: "text", text: "이 사진에서 보이는 변 상태를 기록해 주세요." },
          ],
        },
      ],
    });
    const out = response.content.find((b) => b.type === "tool_use")?.input;
    if (!out || response.stop_reason === "refusal") return res.json({ result: { is_stool: false, retake: "이 사진은 분석하기 어려워요. 변이 잘 보이게 밝은 곳에서 다시 찍어 주세요." } });
    res.json({ result: out });
  } catch (err) {
    console.error("[server] quick-stool error:", err.message);
    res.status(502).json({ error: "AI 서버 호출에 실패했어요." });
  }
});

// 메인 채팅(아바타)에서 보내는 사진용 — 변 사진 전용 프롬프트와 분리해, 무엇이든 사진에 보이는 대로 분석한다.
app.post("/api/analyze-general-photo", (req, res) => res.status(410).json({ error: "이 기능은 끝났어요." }));

const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Gemini가 일시적으로 과부하(503 UNAVAILABLE)일 때 몇 초 간격으로 재시도한다.
async function generateContentWithRetry(params, retries = 2, delayMs = 3000) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await gemini.models.generateContent(params);
      saveGeminiUsage(r, params.model);
      return r;
    } catch (err) {
      const isUnavailable = err.status === 503 || /UNAVAILABLE|overloaded|high demand/i.test(err.message || "");
      if (!isUnavailable || attempt >= retries) throw err;
      console.warn(`[server] Gemini 503, retrying in ${delayMs}ms (attempt ${attempt + 1}/${retries})`);
      await sleep(delayMs);
    }
  }
}

app.post("/api/analyze-behavior", upload.single("video"), async (req, res) => {
  if (!gemini) {
    return res.status(503).json({ error: "GEMINI_API_KEY가 설정되지 않아 영상 분석을 쓸 수 없어요." });
  }
  if (!req.file) {
    return res.status(400).json({ error: "video file is required" });
  }
  let dogContext = {};
  try {
    dogContext = req.body.dogContext ? JSON.parse(req.body.dogContext) : {};
  } catch {
    // dogContext 파싱 실패 시 컨텍스트 없이 진행
  }
  const type = ALLOWED_VIDEO_TYPES.includes(req.file.mimetype) ? req.file.mimetype : "video/mp4";
  // 체크리스트 "활동 상태 확인" 화면은 mode=vet — 전문 보고서 형식 + 구글 검색으로 자료 확인
  const isVet = req.body.mode === "vet";
  const question = typeof req.body.question === "string" ? req.body.question.trim().slice(0, 1000) : "";

  try {
    let uploaded = await gemini.files.upload({ file: req.file.path, config: { mimeType: type } });
    while (uploaded.state === "PROCESSING") {
      await sleep(1500);
      uploaded = await gemini.files.get({ name: uploaded.name });
    }
    if (uploaded.state === "FAILED") {
      return res.json({ answer: "영상 업로드/처리에 실패했어요. 다른 영상으로 다시 시도해 주세요." });
    }

    const response = await generateContentWithRetry({
      model: "gemini-3.8-flash",
      contents: [
        { fileData: { fileUri: uploaded.uri, mimeType: uploaded.mimeType } },
        {
          text: isVet
            ? `이 영상을 위 기준에 따라 분석해 주세요.${question ? `\n보호자 질문: ${question}` : ""}`
            : `이 영상을 보고 위 기준에 따라 참고 분석을 알려주세요.${question ? `\n보호자 질문: ${question}` : ""}`,
        },
      ],
      config: {
        systemInstruction: isVet ? buildVetVideoSystemPrompt(dogContext) : `${buildBehaviorAnalysisSystemPrompt(dogContext, req.body.mode)}\n\n${FOLLOWUP_RULE}`,
        ...(isVet && { tools: [{ googleSearch: {} }] }),
        maxOutputTokens: 16384, // 생각(thinking) 토큰도 이 한도에 포함돼서 작으면 답이 중간에 잘린다
      },
    });

    let text = response.text;
    if (text && response.candidates?.[0]?.finishReason === "MAX_TOKENS") text += CUT_OFF_NOTE;
    if (!text) {
      return res.json({ answer: "이 영상은 분석하기 어려워요. 강아지가 잘 보이는 영상으로 다시 찍어주세요." });
    }
    // 구글 검색(vet 모드)으로 실제로 찾아본 자료만 출처로
    const refs = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || []).map((c) => ({ title: c.web?.title, url: c.web?.uri }));
    res.json(isVet ? { answer: text } : structuredReply(text, refs)); // 활동 상태 확인 화면(vet)은 보고서 글 그대로
  } catch (err) {
    console.error("[server] Gemini video API error:", err.message);
    const isUnavailable = err.status === 503 || /UNAVAILABLE|overloaded|high demand/i.test(err.message || "");
    const isQuotaExceeded = err.status === 429 || /RESOURCE_EXHAUSTED|quota exceeded/i.test(err.message || "");
    let error = "AI 서버 호출에 실패했어요.";
    if (isQuotaExceeded) {
      error = "오늘 영상 분석 사용량을 다 썼어요(무료 요금제 하루 한도). 내일 다시 시도하거나 Gemini API 요금제를 올려주세요.";
    } else if (isUnavailable) {
      error = "Gemini 서버가 일시적으로 혼잡해요. 잠시 후 다시 시도해 주세요.";
    }
    res.status(502).json({ error });
  } finally {
    fs.unlink(req.file.path).catch(() => {});
  }
});

app.get("/api/push/public-key", (req, res) => {
  if (!vapidConfigured) return res.status(503).json({ error: "푸시 알림이 아직 설정되지 않았어요." });
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

// 기기가 앱을 열거나 닫을 때마다 구독 정보 + 매일 울릴 알람 목록을 통째로 보내온다(메모리 + Supabase 저장).
// 로그인 토큰으로 "이 사람이 가족인 강아지 id들"을 Supabase에 물어본다(RLS가 본인 강아지만 돌려준다). 확인 못 하면 null
async function verifiedPets(accessToken) {
  if (!accessToken || !SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/pet_members?select=pet_id`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    return new Set((await r.json()).map((row) => row.pet_id));
  } catch {
    return null;
  }
}

// 이 기기가 울려야 할 알람: 가족으로 확인된 강아지는 그 강아지의 공유 목록, 나머지(로그인 전·백업 전 강아지)는 기기가 보낸 목록
// 알림 종류·조용한 시간(앱 notifPrefs.js와 같은 규칙). 설정은 기기 알람 목록 안의 { prefs } 한 칸으로 온다(DB 칸을 늘리지 않으려고)
const QUIET_OK = new Set(["med", "custom", "meal"]);
const hm = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// 기기가 보낸 알람 목록 정리(11/11 점검 #1): 모양이 이상한 항목 하나가 20초마다 서버를 죽이지 않게. 시각 HH:MM·글자 길이·개수만 본다
const S = (v, n) => (typeof v === "string" ? v.slice(0, n) : undefined);
function sanitizeAlarms(list) {
  const out = [];
  for (const a of Array.isArray(list) ? list.slice(0, 300) : []) {
    if (!a || typeof a !== "object") continue;
    if (a.prefs && typeof a.prefs === "object") { out.push({ prefs: a.prefs }); continue; }
    if (!/^\d\d:\d\d$/.test(String(a.time))) continue;
    out.push({ time: a.time, title: S(a.title, 120) ?? "멍케어", body: S(a.body, 300) ?? "", url: S(a.url, 300), petId: S(a.petId, 64), cat: S(a.cat, 20), skipDate: S(a.skipDate, 10), onlyDate: S(a.onlyDate, 10), from: S(a.from, 10), until: S(a.until, 10), days: Array.isArray(a.days) ? a.days.filter((d) => Number.isInteger(d)).slice(0, 7) : undefined, rotate: Array.isArray(a.rotate) ? a.rotate.map((t) => S(t, 200)).filter(Boolean).slice(0, 24) : undefined, special: a.special && typeof a.special === "object" ? Object.fromEntries(Object.entries(a.special).filter(([d, t]) => /^\d{4}-\d\d-\d\d$/.test(d) && S(t, 200)).slice(0, 4).map(([d, t]) => [d, S(t, 200)])) : undefined });
  }
  return out;
}
function allowedFor(prefs, a) {
  if (!prefs || !a.cat || typeof a.time !== "string") return true;
  if (prefs[a.cat] === false) return false;
  const q = prefs.quiet;
  if (!q?.on || QUIET_OK.has(a.cat) || !/^\d\d:\d\d$/.test(q.from || "") || !/^\d\d:\d\d$/.test(q.to || "")) return true;
  const t = hm(a.time), f = hm(q.from), e = hm(q.to);
  return !(f <= e ? t >= f && t < e : t >= f || t < e);
}
function alarmsForDevice(device) {
  const prefs = device.alarms.find((a) => a.prefs)?.prefs;
  const own = device.pets?.size ? device.alarms.filter((a) => !device.pets.has(a.petId)) : device.alarms;
  const shared = device.pets?.size ? [...device.pets].flatMap((p) => petAlarms.get(p) || []) : [];
  return [...own, ...shared].filter((a) => typeof a?.time === "string" && allowedFor(prefs, a));
}

app.post("/api/push/subscribe", express.text({ limit: "1mb" }), async (req, res) => {
  let body = req.body || {};
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "invalid JSON" });
    }
  }
  if (tooMany(req)) return res.status(429).json({ error: "too many" });
  const { subscription, timeZone, accessToken, petIds } = body;
  const alarms = Array.isArray(body.alarms) ? sanitizeAlarms(body.alarms) : undefined;
  if (typeof subscription?.endpoint !== "string" || !/^https:\/\//.test(subscription.endpoint) || subscription.endpoint.length > 2048) {
    return res.status(400).json({ error: "subscription is required" });
  }
  await pushReady; // 막 켜진 서버면 저장된 목록을 먼저 불러온 뒤 합친다
  const prev = pushDevices.get(subscription.endpoint);
  const list = alarms || prev?.alarms || [];
  // ponytail: 가족 확인은 기기가 알람을 보낼 때(앱 열기·닫기)만 — 내보낸 가족 기기는 그 기기가 다시 보낼 때까지 알람을 받을 수 있다. 정확히 하려면 구독을 DB로 옮겨 서버가 직접 확인
  const pets = (await verifiedPets(accessToken)) ?? prev?.pets ?? null;
  // 확인된 강아지의 알람만 공유 목록으로 받는다(가족 아닌 강아지 목록을 덮어쓰지 못하게)
  // 이 기기에 있는 강아지(petIds)는 알람이 0개여도 그대로 반영해 지운 알람이 남지 않게 한다
  if (pets && Array.isArray(alarms)) {
    const here = new Set([...(Array.isArray(petIds) ? petIds : []), ...alarms.map((a) => a.petId)]);
    for (const pet of pets) {
      if (!here.has(pet)) continue;
      petAlarms.set(pet, alarms.filter((a) => a.petId === pet));
      savePetAlarms(pet, petAlarms.get(pet));
    }
  }
  pushDevices.set(subscription.endpoint, {
    subscription,
    alarms: list,
    pets,
    timeZone: S(timeZone, 64) || prev?.timeZone || "Asia/Seoul",
    sentDate: prev?.sentDate,
    sent: prev?.sent || new Set(),
  });
  const device = pushDevices.get(subscription.endpoint);
  saveDevice(device);
  res.json({ ok: true, alarms: alarmsForDevice(device).length, familyPets: pets?.size || 0, familyCheck: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) }); // familyCheck: 서버에 가족 확인용 설정이 있는지(값은 알려 주지 않음)
});

async function sendPush(device, title, body, url) {
  try {
    await webpush.sendNotification(device.subscription, JSON.stringify({ title, body, url }));
    return true;
  } catch (err) {
    // 만료되었거나 더 이상 유효하지 않은 구독(410/404)은 목록에서 정리한다.
    if ([404, 410].includes(err.statusCode)) {
      pushDevices.delete(device.subscription.endpoint);
      forgetDevice(device.subscription.endpoint);
    }
    else console.error("[server] push error:", err.statusCode, err.message);
    return false;
  }
}

// 가족 알림(11/12): 하루 체크에서 "다른 게 있었어요"를 고른 폰이 보내면, 같은 강아지(petId)를 공유하는 다른 기기들에 한 줄 푸시.
// 계정 삭제 직전에 앱이 부른다: 카카오로 가입한 사람이면 카카오 쪽 "연결된 서비스"에서도 멍케어를 끊는다(애플 심사 5.1.1(v)·카카오 정책).
// KAKAO_ADMIN_KEY(카카오 개발자 콘솔 → 앱 키 → Admin 키)가 Render에 없으면 아무것도 하지 않는다. 실패해도 계정 삭제는 그대로 진행된다(앱이 결과를 기다리지 않음).
app.post("/api/account/unlink-kakao", async (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: "too many" });
  const key = process.env.KAKAO_ADMIN_KEY;
  const token = req.body?.accessToken;
  if (!key || typeof token !== "string" || !SUPABASE_URL || !SUPABASE_ANON_KEY) return res.json({ ok: false, skipped: true });
  try {
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.json() : null));
    const kakao = u?.identities?.find((i) => i.provider === "kakao");
    const id = kakao?.identity_data?.provider_id || kakao?.identity_data?.sub;
    if (!id) return res.json({ ok: true, kakao: false });
    const r = await fetch("https://kapi.kakao.com/v1/user/unlink", { method: "POST", headers: { Authorization: `KakaoAK ${key}`, "Content-Type": "application/x-www-form-urlencoded" }, body: `target_id_type=user_id&target_id=${encodeURIComponent(id)}` });
    res.json({ ok: r.ok, kakao: true });
  } catch (e) {
    console.error("[server] kakao unlink:", e.message);
    res.json({ ok: false });
  }
});

// Apple 로그인 계정을 지울 때 애플 쪽 연결도 끊는다(애플 지침 5.1.1(v), 2022~). 앱이 다시 받은 authorizationCode → 토큰 → revoke.
// 필요한 Render 환경 변수: APPLE_TEAM_ID · APPLE_KEY_ID · APPLE_PRIVATE_KEY(.p8 내용, 줄바꿈은 \n 그대로 가능). 없으면 건너뛴다(계정 삭제는 계속).
app.post("/api/account/revoke-apple", async (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: "too many" });
  const { APPLE_TEAM_ID: teamId, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: privateKey } = process.env;
  const { accessToken, authorizationCode } = req.body || {};
  if (!teamId || !keyId || !privateKey || typeof accessToken !== "string" || typeof authorizationCode !== "string" || !SUPABASE_URL || !SUPABASE_ANON_KEY) return res.json({ ok: false, skipped: true });
  try {
    const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${accessToken}` } }).then((r) => (r.ok ? r.json() : null));
    if (!u?.identities?.some((i) => i.provider === "apple")) return res.json({ ok: true, apple: false });
    const secret = appleClientSecret({ teamId, keyId, privateKey });
    const form = (o) => new URLSearchParams(o).toString();
    const t = await fetch("https://appleid.apple.com/auth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ client_id: APPLE_CLIENT_ID, client_secret: secret, code: authorizationCode, grant_type: "authorization_code" }) }).then((r) => r.json());
    const token = t.refresh_token || t.access_token;
    if (!token) { console.error("[server] apple token:", t.error); return res.json({ ok: false, step: "token" }); }
    const r = await fetch("https://appleid.apple.com/auth/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ client_id: APPLE_CLIENT_ID, client_secret: secret, token, token_type_hint: t.refresh_token ? "refresh_token" : "access_token" }) });
    res.json({ ok: r.ok, apple: true });
  } catch (e) {
    console.error("[server] apple revoke:", e.message);
    res.json({ ok: false });
  }
});

// 보낸 사람이 그 강아지의 구성원인지 accessToken으로 확인한다. 기기 목록은 subscribe 때 저장된 pets(확인된 강아지)로 고른다.
app.post("/api/push/family-alert", async (req, res) => {
  if (!vapidConfigured) return res.status(503).json({ error: "push off" });
  if (tooMany(req)) return res.status(429).json({ error: "too many" });
  const { accessToken, petId, title, body, endpoint } = req.body || {};
  if (typeof petId !== "string" || !petId || typeof body !== "string") return res.status(400).json({ error: "petId/body" });
  const pets = await verifiedPets(accessToken);
  if (!pets?.has(petId)) return res.status(403).json({ error: "not a member" });
  await pushReady;
  let sent = 0;
  for (const device of pushDevices.values()) {
    if (!device.pets?.has(petId) || device.subscription?.endpoint === endpoint) continue;
    if (await sendPush(device, S(title, 60) || "🐾 멍케어", S(body, 200) || "", "/?app")) sent++;
  }
  res.json({ sent });
});

// 요청한 기기에만 즉시 테스트 알림을 보낸다.
app.post("/api/push/test", async (req, res) => {
  if (!vapidConfigured) return res.status(503).json({ error: "푸시 알림이 아직 설정되지 않았어요." });
  if (tooMany(req)) return res.status(429).json({ error: "too many" });
  const subscription = req.body?.subscription;
  if (typeof subscription?.endpoint !== "string" || !/^https:\/\//.test(subscription.endpoint)) return res.status(400).json({ error: "구독된 기기가 없어요. 먼저 알림을 켜주세요." });
  const ok = await sendPush({ subscription }, "🐾 멍케어 테스트 알림", "브라우저가 꺼져 있어도 이 알림이 보이면 성공이에요!");
  res.json({ sent: ok ? 1 : 0, total: 1 });
});

// 기기 시간대 기준 "YYYY-MM-DD", "HH:MM"
function localNow(timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// 20초마다 각 기기의 현재 시각과 알람 시각을 비교해 푸시를 보낸다. 같은 날 같은 알람은 한 번만.
// Render 무료 서버는 15분간 요청이 없으면 잠들어 이 타이머도 멈춘다 — Supabase cron이 1분마다 /api/push/tick을 불러 깨워 둔다.
function checkPushAlarms() {
  if (!vapidConfigured) return;
  for (const device of pushDevices.values()) try {
    let changed = false;
    let now;
    try {
      now = localNow(device.timeZone);
    } catch {
      now = localNow("Asia/Seoul");
    }
    if (device.sentDate !== now.date) {
      device.sentDate = now.date;
      device.sent = new Set();
      changed = true;
    }
    for (const alarm of alarmsForDevice(device)) {
      if (alarm.skipDate === now.date) continue; // 오늘 이미 끝낸 체크리스트 항목
      if (alarm.onlyDate && alarm.onlyDate !== now.date) continue; // 하루만 울리는 알람
      if ((alarm.from && now.date < alarm.from) || (alarm.until && now.date > alarm.until)) continue; // 약 복용 기간
      if (Array.isArray(alarm.days) && !alarm.days.includes(new Date(`${now.date}T00:00:00Z`).getUTCDay())) continue; // 약 먹는 요일
      const key = `${alarm.time}|${alarm.title}|${alarm.body}`;
      if (alarm.time === now.time && !device.sent.has(key)) {
        device.sent.add(key);
        changed = true;
        sendPush(device, alarm.title, alarm.special?.[now.date] || (alarm.rotate?.length ? alarm.rotate[Math.floor(Date.parse(`${now.date}T00:00:00Z`) / 86400000) % alarm.rotate.length] : alarm.body), alarm.url?.replace("%7Bdate%7D", now.date)); // special = 그날만 다른 말(12/11 아픈 날 3·7일째) · rotate = 날마다 다른 말(앱 notifications.pickByDate와 같은 규칙, 11/27)
      }
    }
    if (changed) saveDevice(device);
  } catch (e) {
    console.error("[server] alarm check:", e.message); // 기기 하나가 이상해도 나머지는 계속
  }
}
pushReady.then(() => setInterval(checkPushAlarms, 20 * 1000));
// Supabase가 1분마다 부른다(supabase/push.sql의 cron) — 무료 서버가 잠들지 않게 하고, 막 깬 서버도 바로 확인
let lastCron = null; // Supabase cron(pg_net)이 마지막으로 부른 시각 — 1분마다 깨우기가 도는지 확인용
app.get("/api/push/tick", async (req, res) => {
  if (/pg_net/i.test(req.get("user-agent") || "")) lastCron = new Date().toISOString();
  await pushReady;
  checkPushAlarms();
  res.json({ ok: true, devices: pushDevices.size, db: Boolean(pushDb), env: ENV_CHECK, cron: lastCron });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "영상이 너무 커요 (최대 500MB)." });
  }
  next(err);
});

// 출시 점검(11/20): 어디선가 await 없이 던진 거절·예외 하나로 서버 전체가 꺼지지 않게 한다(Node 15+는 기본이 종료). 원인은 로그로 남겨 Render에서 본다.
process.on("unhandledRejection", (e) => console.error("[server] unhandledRejection:", e?.stack || e));
process.on("uncaughtException", (e) => { console.error("[server] uncaughtException:", e?.stack || e); setTimeout(() => process.exit(1), 200); });
const server = app.listen(PORT, () => {
  console.log(`[server] AI proxy listening on http://localhost:${PORT}`);
});

// 실시간 받아쓰기(비서 🎤, 시리처럼 말하는 동안 단어가 바로 보이게): 앱 ↔ 이 서버 ↔ Gemini Transcribe Live.
// 앱이 16kHz 16비트 PCM을 0.1초 조각(바이너리)으로 보내면, 중간 결과 {interim}과 확정 결과 {final}을 돌려준다. 끝낼 땐 {"end":true}.
// 브라우저 음성 인식(아이폰 사파리는 시리와 같은 애플 엔진)이 막힌 기기에서만 쓴다. API 키는 서버에만 있다.
// ponytail: 남용 막기는 연결당 70초·IP당 동시 2개까지만. 사용자가 많아지면 로그인 토큰 확인을 붙일 것
const LIVE_MODEL = "gemini-3.5-transcribe-live";
const liveByIp = new Map();
const wss = new WebSocketServer({ server, path: "/api/voice-live", maxPayload: 256 * 1024 });
wss.on("connection", async (client, req) => {
  const send = (obj) => client.readyState === 1 && client.send(JSON.stringify(obj));
  const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress;
  if (!gemini) return send({ error: "음성 인식이 아직 설정되지 않았어요." }), client.close();
  if ((liveByIp.get(ip) || 0) >= 2) return send({ error: "잠시 후 다시 시도해 주세요." }), client.close();
  if (overDailyLimit(req, "voice", ip)) return send({ error: LIMIT_MESSAGES.voice }), client.close();
  liveByIp.set(ip, (liveByIp.get(ip) || 0) + 1);
  const limit = setTimeout(() => client.close(), 70_000);
  let session = null;
  const pending = []; // Gemini 연결 전에 온 소리
  let closed = false;
  client.on("close", () => {
    closed = true;
    clearTimeout(limit);
    liveByIp.set(ip, Math.max(0, (liveByIp.get(ip) || 1) - 1));
    session?.close();
  });
  client.on("message", (data, isBinary) => {
    if (isBinary) {
      const chunk = { audio: { data: Buffer.from(data).toString("base64"), mimeType: "audio/pcm;rate=16000" } };
      return session ? session.sendRealtimeInput(chunk) : pending.push(chunk);
    }
    try {
      if (JSON.parse(String(data)).end) session ? session.sendRealtimeInput({ audioStreamEnd: true }) : pending.push({ audioStreamEnd: true });
    } catch {}
  });
  // 강아지 이름·견종처럼 틀리기 쉬운 단어(주소 ?hints=a,b)
  const hints = (new URL(req.url, "http://x").searchParams.get("hints") || "").split(",").map((h) => h.trim().slice(0, 20)).filter(Boolean).slice(0, 5);
  try {
    const s = await gemini.live.connect({
      model: LIVE_MODEL,
      config: { responseModalities: [Modality.TEXT], inputAudioTranscription: { languageCodes: ["ko-KR"], mode: "SMART", ...(hints.length && { customVocabulary: hints }) } },
      callbacks: {
        onmessage: (m) => {
          const c = m.serverContent;
          if (c?.interimInputTranscription?.text) send({ interim: c.interimInputTranscription.text });
          if (c?.inputTranscription?.text) send({ final: c.inputTranscription.text });
        },
        onerror: (e) => {
          console.error("[server] voice-live error:", e.message?.slice(0, 200));
          send({ error: "실시간 받아쓰기에 문제가 생겼어요." });
          client.close();
        },
        onclose: () => client.close(),
      },
    });
    if (closed) return s.close();
    session = s;
    for (const chunk of pending.splice(0)) session.sendRealtimeInput(chunk);
    send({ ready: true });
  } catch (err) {
    console.error("[server] voice-live connect error:", err.message?.slice(0, 200));
    send({ error: "실시간 받아쓰기에 연결하지 못했어요." });
    client.close();
  }
});

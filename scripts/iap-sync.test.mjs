// 아이폰 구독 → entitlements(12/7): 가짜 RevenueCat·Supabase로 알림·/me·plusOfToken을 돌려 본다(돈·네트워크 안 씀)
import assert from "node:assert/strict";
import { mountBilling } from "../server/billing.js";

const UID = "11111111-2222-3333-4444-555555555555", DAD = "22222222-2222-3333-4444-555555555555", SOLO = "33333333-2222-3333-4444-555555555555";
const members = [{ pet_id: "dog-1", user_id: UID, display_name: "엄마" }, { pet_id: "dog-1", user_id: DAD, display_name: "아빠" }, { pet_id: "dog-9", user_id: SOLO, display_name: "혼자" }];
const routes = {}; const app = { get: (p, h) => (routes[`GET ${p}`] = h), post: (p, h) => (routes[`POST ${p}`] = h) };
process.env.REVENUECAT_SECRET_KEY = "sk_test"; process.env.REVENUECAT_WEBHOOK_AUTH = "Bearer hook";
const api = mountBilling(app, { tooMany: () => false, supabaseUrl: "https://sb.test", anonKey: "anon", serviceKey: "svc" });

let rc = null; const table = new Map(); let rcCalls = 0;
globalThis.fetch = async (url, opt = {}) => {
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  if (url.endsWith("/auth/v1/user")) return opt.headers.Authorization === "Bearer good" ? ok({ id: UID }) : opt.headers.Authorization === "Bearer dad" ? ok({ id: DAD }) : opt.headers.Authorization === "Bearer solo" ? ok({ id: SOLO }) : { ok: false, status: 401, json: async () => ({}) };
  if (url.startsWith("https://sb.test/rest/v1/pet_members?user_id=eq.")) { const u = url.match(/eq\.([0-9a-f-]+)/)[1]; return ok(members.filter((m) => m.user_id === u).map((m) => ({ pet_id: m.pet_id }))); }
  if (url.startsWith("https://sb.test/rest/v1/pet_members?pet_id=in.")) { const q = decodeURIComponent(url); const not = q.match(/user_id=neq\.([0-9a-f-]+)/)[1]; return ok(members.filter((m) => q.includes(`"${m.pet_id}"`) && m.user_id !== not).map(({ user_id, display_name }) => ({ user_id, display_name }))); }
  if (url.startsWith("https://api.revenuecat.com/v1/subscribers/")) { rcCalls++; return ok({ subscriber: rc }); }
  if (url.startsWith("https://sb.test/rest/v1/entitlements?on_conflict")) { const row = JSON.parse(opt.body); table.set(`${row.user_id}|${row.source}`, row); return { ok: true, status: 201, json: async () => ({}) }; }
  if (url.startsWith("https://sb.test/rest/v1/entitlements?user_id=eq.")) return ok([...table.values()].filter((r) => url.includes(r.user_id)));
  throw new Error("unexpected " + url);
};
const call = async (key, { body = {}, auth } = {}) => { let out = { status: 200 }; const res = { status(s) { out.status = s; return res; }, json(j) { out.body = j; return res; } }; await routes[key]({ body, get: (h) => (h === "authorization" ? auth : undefined), ip: "1" }, res); return out; };
const later = (d) => new Date(Date.now() + d * 864e5).toISOString();

// 1) 알림 인증이 틀리면 401, 표는 그대로
assert.equal((await call("POST /api/billing/revenuecat", { body: { event: { app_user_id: UID } }, auth: "Bearer nope" })).status, 401);
assert.equal(table.size, 0);
// 2) 연간 구매 알림 → RevenueCat에 다시 물어 표에 적음
rc = { entitlements: { plus: { product_identifier: "plus_year", expires_date: later(365) } }, subscriptions: { plus_year: {} } };
assert.equal((await call("POST /api/billing/revenuecat", { body: { event: { type: "INITIAL_PURCHASE", app_user_id: UID } }, auth: "Bearer hook" })).status, 200);
assert.equal(table.get(`${UID}|apple`).product, "plus_year");
assert.equal(await api.plusOfToken("good"), true);
assert.equal(await api.plusOfToken("bad"), false);
// 3) 익명 RevenueCat id는 무시
const before = rcCalls; await call("POST /api/billing/revenuecat", { body: { event: { app_user_id: "$RCAnonymousID:abc" } }, auth: "Bearer hook" }); assert.equal(rcCalls, before);
// 4) 환불 → 환불 시각에 끝 (/me refresh가 바로 맞춤)
rc = { entitlements: { plus: { product_identifier: "plus_year", expires_date: later(300) } }, subscriptions: { plus_year: { refunded_at: later(-1) } } };
let me = await call("POST /api/billing/me", { body: { accessToken: "good", refresh: true } });
assert.equal(me.body.plus, false); assert.equal(me.body.willRenew, false);
// 5) 결제 실패 유예 기간 → 유예 끝까지 플러스 + billingIssue
rc = { entitlements: { plus: { product_identifier: "plus_month", expires_date: later(-1), grace_period_expires_date: later(10) } }, subscriptions: { plus_month: { billing_issues_detected_at: later(-1) } } };
me = await call("POST /api/billing/me", { body: { accessToken: "good", refresh: true } });
assert.equal(me.body.plus, true); assert.equal(me.body.billingIssue, true);
// 5-2) 12/11 가족 함께: 엄마가 플러스면 같은 강아지를 돌보는 아빠도 플러스(이름 표시), 남남은 아님
me = await call("POST /api/billing/me", { body: { accessToken: "dad" } });
assert.equal(me.body.plus, true); assert.deepEqual(me.body.family, { name: "엄마" });
assert.equal(await api.plusOfToken("dad"), true);
me = await call("POST /api/billing/me", { body: { accessToken: "solo" } });
assert.equal(me.body.plus, false); assert.equal(me.body.family, null);
assert.equal(await api.plusOfToken("solo"), false);
// 6) 로그인 안 하면 401
assert.equal((await call("POST /api/billing/me", { body: {} })).status, 401);
console.log("iap-sync ok");

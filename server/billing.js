import { CATALOG, POLICY } from "../src/services/billingCatalog.js";

// 결제 서버(11/20): 사업자등록 전이라 잠겨 있다(BILLING_OPEN=1 전까지 503). 가격·정책은 앱과 같은 파일(src/services/billingCatalog.js)을 읽어 어긋나지 않는다.
// 열 때 할 일(사업자등록 뒤): 토스페이먼츠 빌링키 — /checkout이 결제창 주소를 돌려주고, /confirm이 승인·빌링키 저장, /webhook이 자동결제 결과,
// 결제 7일 전 이메일(POLICY.renewNotice), 환불 /refund(refundOnCancel과 같은 식), 표는 supabase/billing.sql(기록 5년).
export function mountBilling(app, { tooMany, supabaseUrl = "", anonKey = "", serviceKey = "" }) {
  const isOpen = () => process.env.BILLING_OPEN === "1";
  app.get("/api/billing/catalog", (req, res) => res.json({ open: isOpen(), catalog: CATALOG, policy: POLICY }));
  const closed = (res) => res.status(503).json({ error: "결제는 정식 출시 때 열려요. 지금은 베타 코드로 같은 걸 무료로 쓸 수 있어요.", open: false });
  app.post("/api/billing/checkout", (req, res) => {
    if (tooMany(req)) return res.status(429).json({ error: "잠시 뒤 다시 시도해 주세요" });
    const items = Array.isArray(req.body?.items) ? req.body.items.filter((i) => typeof i === "string" && Object.hasOwn(CATALOG, i)) : [];
    if (!items.length) return res.status(400).json({ error: "고른 상품이 없어요" });
    if (!isOpen()) return closed(res);
    res.status(501).json({ error: "결제 연동 준비 중이에요" }); // 토스페이먼츠 연동 자리
  });
  for (const p of ["/api/billing/confirm", "/api/billing/cancel", "/api/billing/refund"]) app.post(p, (req, res) => (isOpen() ? res.status(501).json({ error: "준비 중" }) : closed(res)));

  // ── 아이폰 인앱 구독(12/7 사용자 "추천대로"): RevenueCat이 애플 결제를 받고, 플러스 판단은 Supabase entitlements 표 한 곳(supabase/entitlements.sql).
  // 앱은 Purchases.logIn(Supabase user id)로 사니까 RevenueCat app_user_id = 우리 user id. 서버는 알림을 믿지 않고 RevenueCat에 다시 물어 표를 맞춘다(중복·순서 걱정 없음).
  const rcSecret = () => (process.env.REVENUECAT_SECRET_KEY || "").trim();
  const svc = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
  const isUid = (u) => typeof u === "string" && /^[0-9a-f-]{36}$/i.test(u);
  async function userOf(accessToken) {
    if (typeof accessToken !== "string" || !accessToken || !supabaseUrl || !anonKey) return null;
    const r = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(8000) }).catch(() => null);
    const u = r?.ok ? await r.json().catch(() => null) : null;
    return isUid(u?.id) ? u.id : null;
  }
  const cache = new Map(); // user id → { at, e } (1분)
  async function entitlementOf(uid) {
    const c = cache.get(uid);
    if (c && Date.now() - c.at < 60_000) return c.e;
    if (!supabaseUrl || !serviceKey) return null;
    const r = await fetch(`${supabaseUrl}/rest/v1/entitlements?user_id=eq.${uid}&select=source,product,expires_at,will_renew,billing_issue_at`, { headers: svc, signal: AbortSignal.timeout(8000) }).catch(() => null);
    const rows = r?.ok ? await r.json().catch(() => []) : [];
    const best = (Array.isArray(rows) ? rows : []).sort((a, b) => String(b.expires_at).localeCompare(String(a.expires_at)))[0] || null;
    const e = best ? { ...best, active: new Date(best.expires_at) > new Date() } : null;
    cache.set(uid, { at: Date.now(), e });
    return e;
  }
  // 12/11 사용자 "넷플릭스처럼": 같은 강아지를 같이 돌보는 가족(pet_members) 중 한 명이라도 구독 중이면 나도 플러스.
  // 한도는 원래 강아지마다 세서 가족이 함께 써도 AI 비용은 그대로. 반환 { name, expiresAt } | null (1분 캐시)
  const fcache = new Map();
  async function familyPlusOf(uid) {
    const c = fcache.get(uid);
    if (c && Date.now() - c.at < 60_000) return c.f;
    if (!supabaseUrl || !serviceKey) return null;
    const get = async (q) => { const r = await fetch(`${supabaseUrl}/rest/v1/${q}`, { headers: svc, signal: AbortSignal.timeout(8000) }).catch(() => null); const j = r?.ok ? await r.json().catch(() => []) : []; return Array.isArray(j) ? j : []; };
    const pets = [...new Set((await get(`pet_members?user_id=eq.${uid}&select=pet_id`)).map((x) => String(x.pet_id)))];
    let f = null;
    if (pets.length) {
      const list = `(${pets.map((p) => `"${p.replace(/["\\]/g, "")}"`).join(",")})`;
      const others = await get(`pet_members?pet_id=in.${encodeURIComponent(list)}&user_id=neq.${uid}&select=user_id,display_name`);
      for (const o of others) {
        if (!isUid(o.user_id)) continue;
        const e = await entitlementOf(o.user_id);
        if (e?.active) { f = { name: o.display_name || "가족", expiresAt: e.expires_at }; break; }
      }
    }
    fcache.set(uid, { at: Date.now(), f });
    return f;
  }
  // RevenueCat에 지금 상태를 물어 표에 적는다. 환불되면 환불 시각에 끝, 유예 기간이면 유예 끝까지 플러스.
  async function syncApple(uid) {
    if (!isUid(uid) || !rcSecret() || !supabaseUrl || !serviceKey) return false;
    const r = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${rcSecret()}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!r?.ok) throw new Error(`RevenueCat ${r?.status || "연결 실패"}`);
    const sub = (await r.json()).subscriber || {};
    const ent = sub.entitlements?.plus;
    if (!ent) return true; // 산 적 없음 — 표에 아무것도 안 적는다
    const s = sub.subscriptions?.[ent.product_identifier] || {};
    const ends = [ent.expires_date, ent.grace_period_expires_date].filter(Boolean).map((d) => new Date(d).getTime());
    let exp = ends.length ? Math.max(...ends) : Date.now() + 100 * 365 * 864e5; // 만료 없음(평생) 대비
    if (s.refunded_at) exp = Math.min(exp, new Date(s.refunded_at).getTime());
    const row = { user_id: uid, source: "apple", product: ent.product_identifier || null, expires_at: new Date(exp).toISOString(), will_renew: !s.unsubscribe_detected_at && !s.refunded_at, billing_issue_at: s.billing_issues_detected_at || null, refunded_at: s.refunded_at || null, updated_at: new Date().toISOString() };
    const w = await fetch(`${supabaseUrl}/rest/v1/entitlements?on_conflict=user_id,source`, { method: "POST", headers: { ...svc, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row), signal: AbortSignal.timeout(8000) });
    if (!w.ok) throw new Error(`entitlements ${w.status}`);
    cache.delete(uid);
    return true;
  }
  // RevenueCat 알림(대시보드 Integrations › Webhooks, Authorization 값 = REVENUECAT_WEBHOOK_AUTH). 실패하면 500 → RevenueCat이 다시 보낸다.
  app.post("/api/billing/revenuecat", async (req, res) => {
    const want = (process.env.REVENUECAT_WEBHOOK_AUTH || "").trim();
    if (!want || req.get("authorization") !== want) return res.status(401).json({ error: "unauthorized" });
    const ev = req.body?.event || {};
    const ids = [ev.app_user_id, ev.original_app_user_id, ...(ev.aliases || []), ...(ev.transferred_from || []), ...(ev.transferred_to || [])].filter(isUid);
    try { for (const uid of new Set(ids)) await syncApple(uid); res.json({ ok: true }); }
    catch (e) { console.error("[billing] revenuecat:", e.message); res.status(500).json({ error: "sync failed" }); }
  });
  // 앱: 내 플러스 상태(로그인 토큰). refresh면 RevenueCat에 다시 물은 뒤(산 직후·복원 직후 — 알림보다 먼저 맞춘다)
  app.post("/api/billing/me", async (req, res) => {
    if (tooMany(req)) return res.status(429).json({ error: "잠시 뒤 다시 시도해 주세요" });
    const uid = await userOf(req.body?.accessToken);
    if (!uid) return res.status(401).json({ error: "로그인이 필요해요" });
    if (req.body?.refresh) await syncApple(uid).catch((e) => console.error("[billing] me sync:", e.message));
    const e = await entitlementOf(uid);
    const fam = e?.active ? null : await familyPlusOf(uid).catch(() => null);
    res.json({ plus: Boolean(e?.active || fam), family: fam ? { name: fam.name } : null, source: e?.source || null, product: e?.product || null, expiresAt: e?.expires_at || null, willRenew: e?.will_renew ?? null, billingIssue: Boolean(e?.billing_issue_at) });
  });
  const plusOfToken = async (accessToken) => { const uid = await userOf(accessToken); return uid ? Boolean((await entitlementOf(uid))?.active || (await familyPlusOf(uid).catch(() => null))) : false; };
  return { isOpen, plusOfToken };
}

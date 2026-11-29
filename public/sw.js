// 인터넷 없이 열기(11/29 다시 짬 — 아이폰 홈 화면 앱이 비행기 모드에서 사파리 오류 화면으로 안 열렸음)
// ① 설치할 때 앱 화면(HTML)·안내 페이지·이번 빌드 앱 파일 전부를 저장 ② 앱이 켜질 때마다(인터넷 될 때) 새 빌드 파일을 받고 옛 것은 지움(/asset-list.json, vite.config.js)
// ③ 화면 요청은 늘 인터넷에서 새로 받고, 안 되면 저장한 앱 화면 → 안내 페이지 → 그래도 없으면 여기서 만든 안내 — 아이폰 기본 오류 화면은 절대 안 나오게
const OFFLINE_CACHE = "mungcare-offline-v3";
const ASSET_CACHE = "mungcare-assets-v2";
const SHELL_CACHE = "mungcare-shell-v2";
const OFFLINE_URL = "/offline.html";
const KEEP = [OFFLINE_CACHE, ASSET_CACHE, SHELL_CACHE];

async function saveShell() {
  const res = await fetch("/", { cache: "reload" });
  if (res.ok && (res.headers.get("content-type") || "").includes("text/html")) await (await caches.open(SHELL_CACHE)).put("/", res);
}
// 이번 빌드의 앱 파일을 모두 저장하고, 목록에 없는 옛 파일은 지운다(1.9MB 안팎)
async function syncAssets() {
  const res = await fetch("/asset-list.json", { cache: "no-store" });
  if (!res.ok) return;
  const list = await res.json();
  const c = await caches.open(ASSET_CACHE);
  const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname));
  for (const f of list) if (!have.has(f)) await c.add(new Request(f, { cache: "reload" })).catch(() => {});
  const want = new Set(list);
  for (const r of await c.keys()) if (!want.has(new URL(r.url).pathname)) await c.delete(r);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE).then((c) => c.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .then(() => Promise.all([saveShell().catch(() => {}), syncAssets().catch(() => {})]))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 앱이 켜질 때 보내는 신호: 화면·파일을 최신으로 맞춰 둔다(App.jsx)
self.addEventListener("message", (event) => {
  if (event.data?.type === "precache") event.waitUntil(Promise.all([saveShell().catch(() => {}), syncAssets().catch(() => {})]));
});

const FALLBACK_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>멍케어</title><body style="font-family:-apple-system,sans-serif;background:#eef5ff;color:#2b2320;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px"><div><p style="font-size:40px;margin:0">🐾</p><h1 style="font-size:20px">인터넷이 연결되지 않았어요</h1><p>연결되면 다시 열어 주세요.<br>기록은 이 폰에 그대로 있어요.</p></div></body>';

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(ASSET_CACHE).then((c) =>
        c.match(event.request, { ignoreSearch: true }).then((hit) =>
          hit ||
          fetch(event.request).then((res) => {
            if (res.ok && !(res.headers.get("content-type") || "").includes("text/html")) c.put(event.request, res.clone());
            return res;
          })
        )
      )
    );
    return;
  }
  if (event.request.mode !== "navigate") return;
  const isApp = url.pathname === "/" || url.pathname === "/index.html";
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (isApp && res.ok && (res.headers.get("content-type") || "").includes("text/html")) {
          const copy = res.clone(); // 사본은 바로 만든다(브라우저가 원본을 먼저 읽으면 나중엔 못 만듦)
          caches.open(SHELL_CACHE).then((c) => c.put("/", copy));
        }
        return res;
      })
      .catch(async () => (isApp && (await (await caches.open(SHELL_CACHE)).match("/"))) || (await caches.match(OFFLINE_URL)) || new Response(FALLBACK_HTML, { headers: { "content-type": "text/html; charset=utf-8" } }))
  );
});

// 서버가 보낸 웹 푸시를 받아서 실제 알림으로 띄운다 — 브라우저(탭)가 닫혀 있어도
// 서비스워커는 OS가 대신 깨워주기 때문에 이 부분만은 동작한다.
// 소리는 휴대폰 알림음, 진동은 휴대폰 설정을 따른다(silent: false). 안드로이드는 vibrate 패턴도 쓴다.
self.addEventListener("push", (event) => {
  let data = { title: "🐾 멍케어", body: "새 알림이 있어요." };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // JSON이 아니면 기본 문구를 그대로 쓴다.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, { body: data.body, icon: "/icon-192.png?v=6", vibrate: [400, 150, 400, 150, 400], silent: false, data: { url: data.url } })
  );
});

// 알림을 탭하면 이미 열려 있는 탭이 있으면 그걸 포커스하고(약 알림이면 그 복용 건 주소를 앱에 전달), 없으면 그 주소로 새로 연다.
// 알림을 눌렀다고 복용 완료로 기록하지는 않는다.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        clients[0].postMessage({ type: "open-url", url });
        return clients[0].focus();
      }
      return self.clients.openWindow(url);
    })
  );
});

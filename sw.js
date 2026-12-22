// ChoirLog Service Worker v20.59.1（静的アセットCache-First高速化・HTML更新検知・Web Push遷移）
const CACHE_VERSION = 'choirlog-cache-v20.59.1';
const PRECACHE_URLS = [
  './',
  './index.html',
  './css/tailwind.css?v=20.57',
  './manifest.webmanifest',
  './icons/icon-192.png'
];
const ALLOWED_CDN_HOSTS = new Set(['cdn.jsdelivr.net']);

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then(c => Promise.allSettled(PRECACHE_URLS.map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isPinnedCdn = ALLOWED_CDN_HOSTS.has(url.hostname);
  if (!isSameOrigin && !isPinnedCdn) return;

  // Service Worker 本体へのリクエストはブラウザ標準の更新チェックに任せる
  if (isSameOrigin && url.pathname.endsWith('/sw.js')) return;

  // 固定CDN および 自サイトの静的アセット（?v= 付きJS/CSS・アイコン画像）は Cache-First で起動通信待ちを解消
  const isStaticAsset = isSameOrigin
    && req.mode !== 'navigate'
    && /\.(?:js|css|png|jpg|jpeg|gif|svg|webp|ico|woff2?)$/i.test(url.pathname);

  if (isPinnedCdn || isStaticAsset) {
    e.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(async () => {
          const fallback = await caches.match(req, { ignoreSearch: true });
          return fallback || Response.error();
        });
      })
    );
    return;
  }

  // HTMLナビゲーション・manifest等はNetwork-Firstで更新を即時検知、オフライン時は ignoreSearch で確実にヒットさせる
  e.respondWith(
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const exact = await caches.match(req);
        if (exact) return exact;
        const withoutQuery = await caches.match(req, { ignoreSearch: true });
        if (withoutQuery) return withoutQuery;
        if (req.mode === 'navigate') {
          return (await caches.match('./index.html', { ignoreSearch: true }))
            || (await caches.match('./', { ignoreSearch: true }));
        }
        return undefined;
      })
  );
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'ChoirLog', body: e.data ? e.data.text() : '' }; }
  const tag = d.tag || (d.source_id ? `choirlog-src-${d.source_id}` : (d.notification_id ? `choirlog-notif-${d.notification_id}` : undefined));
  const notifOpts = {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: { page: d.page || '', sub_tab: d.sub_tab || '', target_id: d.target_id || '' }
  };
  if (tag) notifOpts.tag = tag;
  const tasks = [
    self.registration.showNotification(d.title || 'ChoirLog', notifOpts)
  ];
  if (self.navigator && 'setAppBadge' in self.navigator && typeof self.navigator.setAppBadge === 'function') {
    const badgeNum = Number.isFinite(Number(d.badge)) && Number(d.badge) > 0 ? Math.floor(Number(d.badge)) : 1;
    tasks.push(self.navigator.setAppBadge(badgeNum).catch(() => {}));
  }
  e.waitUntil(Promise.all(tasks));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {};
  const qs = new URLSearchParams();
  if (d.page) qs.set('notif_page', d.page);
  if (d.sub_tab) qs.set('notif_sub', d.sub_tab);
  if (d.target_id) qs.set('notif_id', d.target_id);
  const targetUrl = qs.toString() ? `./index.html?${qs.toString()}` : './index.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if ('focus' in c) {
        if (d.page) c.postMessage({ type: 'NOTIF_NAVIGATE', page: d.page, sub_tab: d.sub_tab || '', target_id: d.target_id || '' });
        return c.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  }));
});

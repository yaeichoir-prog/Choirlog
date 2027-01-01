// ChoirLog Service Worker v20.159（ビルド番号一元化・全JSプリキャッシュ・厳格install・スコープ絞込・Web Push遷移）
const ASSET_VERSION = '20.159';
const CACHE_VERSION = `choirlog-cache-v${ASSET_VERSION}`;
const SUPABASE_CDN_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/dist/umd/supabase.js';

const JS_MODULES = [
  'core.js',
  'memo_tags.js',
  'today_plans.js',
  'notify.js',
  'tutorial.js',
  'app.js',
  'absence_advisor.js',
  'event_records.js',
  'concert_sheet.js',
  'event_schedule_builder.js',
  'events.js',
  'venues.js',
  'stage_history.js',
  'songs_events.js',
  'song_database.js',
  'record_diary.js',
  'exercise_part.js',
  'library.js',
  'tasks.js',
  'admin_task_templates.js',
  'admin_tasks.js',
  'event_ops_pack.js',
  'annual_plan.js',
  'muse.js',
  'accounting.js',
  'accounting_vouchers.js',
  'advisor_docs.js',
  'parent_assembly.js'
];

const LOCAL_PRECACHE_URLS = [
  './',
  './index.html',
  `./css/tailwind.css?v=${ASSET_VERSION}`,
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  ...JS_MODULES.map(name => `./js/${name}?v=${ASSET_VERSION}`)
];

const PRECACHE_URLS = [
  ...LOCAL_PRECACHE_URLS,
  SUPABASE_CDN_URL
];

const ALLOWED_CDN_HOSTS = new Set(['cdn.jsdelivr.net']);

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then(async c => {
        // 必須アセット欠落時は install を失敗させて旧SWを維持し新旧JS/CSS混在を防止する
        await Promise.all(
          LOCAL_PRECACHE_URLS.map(u => c.add(new Request(u, { cache: 'reload' })))
        );
        await c.add(new Request(SUPABASE_CDN_URL, { cache: 'reload' }));
      })
      .then(() => {
        // 初回導入時（既存アクティブSWなし）は即時有効化し、更新時はクライアント側の「今すぐ更新」トーストまたはタブ再起動を待って新旧JS混在を防ぐ
        if (!self.registration.active) {
          return self.skipWaiting();
        }
      })
  );
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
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
  // Supabase（REST / Auth / Storage署名付きURL / Edge Functions）は一切キャッシュせず常に NetworkOnly
  if (url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co')) return;
  const isSameOrigin = url.origin === self.location.origin;
  const isPinnedCdn = ALLOWED_CDN_HOSTS.has(url.hostname);
  if (!isSameOrigin && !isPinnedCdn) return;

  // Service Worker 本体へのリクエストはブラウザ標準の更新チェックに任せる
  if (isSameOrigin && url.pathname.endsWith('/sw.js')) return;

  const isVersionedCodeAsset = isSameOrigin
    && req.mode !== 'navigate'
    && /\.(?:js|css)$/i.test(url.pathname);

  const isStaticMediaAsset = isSameOrigin
    && req.mode !== 'navigate'
    && /\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?)$/i.test(url.pathname);

  if (isPinnedCdn || isVersionedCodeAsset || isStaticMediaAsset) {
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
          // [#24] JS/CSSで ignoreSearch フォールバックを使うと旧バージョンのスクリプトが混入するため画像系のみ許可
          if (isStaticMediaAsset) {
            const imgFallback = await caches.match(req, { ignoreSearch: true });
            if (imgFallback) return imgFallback;
          }
          return Response.error();
        });
      })
    );
    return;
  }

  // HTMLナビゲーション・manifest等はNetwork-Firstで更新を即時検知、オフライン時はキャッシュHTMLを返す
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
            || (await caches.match('./', { ignoreSearch: true }))
            || Response.error();
        }
        return Response.error();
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
  const scopeHref = new URL(self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if (c.url && c.url.startsWith(scopeHref) && 'focus' in c) {
        if (d.page) c.postMessage({ type: 'NOTIF_NAVIGATE', page: d.page, sub_tab: d.sub_tab || '', target_id: d.target_id || '' });
        return c.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  }));
});

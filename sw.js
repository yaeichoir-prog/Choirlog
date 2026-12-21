// ChoirLog Service Worker v20.27（キャッシュ世代管理・HTML/CSS/JS最新優先取得＋Web Push重複抑止・該当画面遷移）
const CACHE_VERSION = 'choirlog-cache-v20.27';

self.addEventListener('install', () => {
  self.skipWaiting();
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
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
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

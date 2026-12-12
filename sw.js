// ChoirLog Service Worker（PWAインストール用。キャッシュはせず常に最新を取得）
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

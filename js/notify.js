// ChoirLog 通知（ベル・未読バッジ・一覧・Realtime・PWAアプリアイコンバッジ）
let notifItems = [];
let notifChannel = null;
let notifVisibilityBound = false;
const PUSH_BANNER_DISMISS_KEY = 'choirlog_push_banner_dismissed_v1';

function notifVisible(n) {
  const me = currentUser?.id;
  if (!me) return false;
  if (n.target_user_id) return n.target_user_id === me;
  return n.target_role === 'all' || n.target_role === profile?.role;
}
function notifIsRead(n) { return (n.read_by || []).includes(currentUser?.id); }

function syncAppIconBadge(count) {
  try {
    const n = Math.max(0, Number(count) || 0);
    if (n > 0 && 'setAppBadge' in navigator && typeof navigator.setAppBadge === 'function') {
      navigator.setAppBadge(n).catch(() => {});
    } else if (n === 0 && 'clearAppBadge' in navigator && typeof navigator.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {});
    }
  } catch (_) { /* 未対応ブラウザは無視 */ }
}

function renderNotifBadge() {
  const unread = notifItems.filter(n => notifVisible(n) && !notifIsRead(n)).length;
  syncAppIconBadge(unread);
  const badge = document.getElementById('hdr-notif-badge');
  if (!badge) return;
  const c = unread;
  badge.textContent = c > 99 ? '99+' : String(c);
  badge.classList.toggle('hidden', c === 0);
}

function ensureNotifBell() {
  if (document.getElementById('hdr-notif-btn')) return;
  const anchor = document.getElementById('hdr-profile-btn');
  if (!anchor) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'hdr-notif-btn';
  btn.setAttribute('aria-label', '通知');
  btn.className = 'relative w-8 h-8 lg:w-9 lg:h-9 rounded-xl bg-white/10 hover:bg-white/20 lg:bg-slate-100 lg:hover:bg-slate-200 flex items-center justify-center text-sm';
  btn.innerHTML = '🔔<span id="hdr-notif-badge" class="hidden absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold leading-4 text-center"></span>';
  btn.addEventListener('click', openNotifPanel);
  anchor.parentNode.insertBefore(btn, anchor);
}

function closeNotifPanel() { document.getElementById('notif-panel')?.remove(); }

function openNotifPanel() {
  closeNotifPanel();
  const list = notifItems.filter(notifVisible).slice(0, 50);
  const wrap = document.createElement('div');
  wrap.id = 'notif-panel';
  wrap.className = 'fixed inset-0 z-[55] bg-black/40 flex items-start justify-center pt-safe-panel px-3';
  wrap.innerHTML = `
    <div class="w-full max-w-md max-h-[75vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-3 text-slate-800">
      <div class="flex items-center justify-between mb-2">
        <b class="text-sm">🔔 通知</b>
        <div class="flex gap-2">
          <button type="button" id="notif-readall" class="text-[11px] font-bold text-indigo-600">すべて既読</button>
          <button type="button" id="notif-close" class="text-[11px] font-bold text-slate-500">閉じる</button>
        </div>
      </div>
      <div id="push-row" class="mb-2"></div>
      ${list.length ? list.map(n => `
        <button type="button" data-nid="${esc(n.id)}" class="w-full text-left p-2 mb-1 rounded-xl border ${notifIsRead(n) ? 'bg-white border-slate-100' : 'bg-indigo-50 border-indigo-200'}">
          <div class="text-xs font-extrabold">${esc(n.title)}</div>
          ${n.body ? `<div class="text-[11px] text-slate-600 mt-0.5 break-words">${esc(n.body)}</div>` : ''}
          <div class="text-[10px] text-slate-400 mt-0.5">${esc(n.time_label || '')}</div>
        </button>`).join('') : '<p class="text-xs text-slate-500 py-6 text-center">通知はありません</p>'}
    </div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', e => { if (e.target === wrap) closeNotifPanel(); });
  document.getElementById('notif-close').addEventListener('click', closeNotifPanel);
  renderPushRow();
  document.getElementById('notif-readall').addEventListener('click', async () => {
    for (const n of notifItems.filter(x => notifVisible(x) && !notifIsRead(x))) await markNotifRead(n);
    openNotifPanel();
  });
  wrap.querySelectorAll('[data-nid]').forEach(b => b.addEventListener('click', async () => {
    const n = notifItems.find(x => x.id === b.dataset.nid);
    if (!n) return;
    await markNotifRead(n);
    closeNotifPanel();
    if (n.target_page) {
      ui.tab = n.target_page;
      if (typeof renderView === 'function') renderView();
    }
  }));
}

async function markNotifRead(n) {
  if (!sb || !currentUser || notifIsRead(n)) return;
  const next = [...(n.read_by || []), currentUser.id];
  n.read_by = next;
  renderNotifBadge();
  await sb.from('notifications').update({ read_by: next }).eq('id', n.id);
}

async function loadNotifications() {
  if (!sb) return;
  const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(60);
  if (error) { console.warn('[notifications]', error.message); return; }
  notifItems = data || [];
  renderNotifBadge();
}

function initNotifications() {
  if (!sb || !currentUser || !profile?.is_approved) return;
  ensureNotifBell();
  loadNotifications();
  ensurePushPromptBanner();
  if (!notifVisibilityBound) {
    notifVisibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && sb && currentUser && profile?.is_approved) {
        loadNotifications();
      }
    });
  }
  if (notifChannel) { try { sb.removeChannel(notifChannel); } catch (_) {} notifChannel = null; }
  try {
    notifChannel = sb.channel('choirlog-notifications')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, payload => {
        const n = payload.new;
        if (!n || notifItems.some(x => x.id === n.id)) return;
        notifItems = [n, ...notifItems];
        renderNotifBadge();
        if (notifVisible(n) && !notifIsRead(n)) showToast(`${n.title}${n.body ? '：' + n.body : ''}`, 'info');
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications' }, payload => {
        const n = payload.new;
        if (!n) return;
        const idx = notifItems.findIndex(x => x.id === n.id);
        if (idx >= 0) notifItems[idx] = n;
        renderNotifBadge();
      })
      .subscribe();
  } catch (_) {}
}

/** PWAホーム画面起動時など、通知未許可ユーザー向けの任意許可バナー（強制ダイアログは出さない） */
function ensurePushPromptBanner() {
  if (document.getElementById('push-optin-banner')) return;
  if (!pushSupported() || Notification.permission !== 'default') return;
  const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!isStandalone) return;
  try { if (localStorage.getItem(PUSH_BANNER_DISMISS_KEY) === '1') return; } catch (_) {}
  const main = document.getElementById('main-root');
  if (!main || !main.parentNode) return;
  const bar = document.createElement('div');
  bar.id = 'push-optin-banner';
  bar.className = 'w-full max-w-2xl md:max-w-4xl lg:max-w-6xl mx-auto px-3.5 sm:px-5 lg:px-8 pt-2.5';
  bar.innerHTML = `
    <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950">
      <p class="text-[11px] font-bold leading-snug">🔔 通知を許可すると、ホーム画面アイコンに未読数バッジが表示されます。</p>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" id="push-banner-allow" class="px-2.5 py-1 rounded-xl bg-indigo-600 text-white text-[10px] font-extrabold">許可する</button>
        <button type="button" id="push-banner-close" class="px-2 py-1 rounded-xl text-[10px] font-bold text-slate-500">後で</button>
      </div>
    </div>`;
  main.parentNode.insertBefore(bar, main);
  bar.querySelector('#push-banner-allow')?.addEventListener('click', async () => {
    await enablePush();
    bar.remove();
  });
  bar.querySelector('#push-banner-close')?.addEventListener('click', () => {
    try { localStorage.setItem(PUSH_BANNER_DISMISS_KEY, '1'); } catch (_) {}
    bar.remove();
  });
}

// ---- Web Push（アプリを閉じていても通知） ----
const VAPID_PUBLIC_KEY = 'BBo0KTl0Fwpvh0tbMIy0J6sj6x1qjSZAR-kv2EwADldLyvV8ULyMqVgpf9_x0ItJdouRxC42nlYSN2Xz8OjdkOc';

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function vapidKeyBytes() {
  const pad = '='.repeat((4 - VAPID_PUBLIC_KEY.length % 4) % 4);
  const raw = atob((VAPID_PUBLIC_KEY + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function getPushSub() {
  const reg = await navigator.serviceWorker.ready;
  return { reg, sub: await reg.pushManager.getSubscription() };
}
async function renderPushRow() {
  const row = document.getElementById('push-row');
  if (!row) return;
  if (!pushSupported()) {
    const ios = /iphone|ipad/i.test(navigator.userAgent);
    row.innerHTML = `<p class="text-[10px] text-slate-500">${ios ? 'iPhoneは「共有→ホーム画面に追加」したアプリから開くとプッシュ通知を有効にできます（iOS16.4以上）' : 'このブラウザはプッシュ通知に未対応です'}</p>`;
    return;
  }
  if (Notification.permission === 'denied') {
    row.innerHTML = '<p class="text-[10px] text-rose-600">通知がブロックされています。端末の設定でこのアプリの通知を許可してください</p>';
    return;
  }
  const { sub } = await getPushSub();
  row.innerHTML = sub
    ? '<div class="flex items-center justify-between"><span class="text-[10px] font-bold text-emerald-700">✅ プッシュ通知・アプリアイコンバッジはオン</span><button type="button" id="push-off" class="text-[10px] font-bold text-slate-500 underline">オフにする</button></div>'
    : '<button type="button" id="push-on" class="w-full py-2 rounded-xl bg-indigo-600 text-white text-[11px] font-extrabold">🔔 プッシュ通知・ホーム画面バッジを有効にする</button>';
  document.getElementById('push-on')?.addEventListener('click', enablePush);
  document.getElementById('push-off')?.addEventListener('click', disablePush);
}
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { showToast('通知が許可されませんでした', 'error'); return renderPushRow(); }
    const { reg, sub: old } = await getPushSub();
    const sub = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes() });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({
      endpoint: j.endpoint, user_id: currentUser.id, p256dh: j.keys.p256dh, auth: j.keys.auth
    }, { onConflict: 'endpoint' });
    if (error) { showToast(error.message, 'error'); return; }
    document.getElementById('push-optin-banner')?.remove();
    renderNotifBadge();
    showToast('プッシュ通知・アプリアイコンバッジをオンにしました', 'success');
  } catch (err) {
    showToast(`プッシュ通知の設定に失敗：${err?.message || err}`, 'error');
  }
  renderPushRow();
}
async function disablePush() {
  try {
    const { sub } = await getPushSub();
    if (sub) {
      await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
  } catch (_) { /* 無視 */ }
  renderPushRow();
}

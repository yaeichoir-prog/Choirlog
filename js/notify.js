// ChoirLog 通知（ベル・未読バッジ・一覧・Realtime）
let notifItems = [];
let notifChannel = null;

function notifVisible(n) {
  const me = currentUser?.id;
  if (!me) return false;
  if (n.target_user_id) return n.target_user_id === me;
  return n.target_role === 'all' || n.target_role === profile?.role;
}
function notifIsRead(n) { return (n.read_by || []).includes(currentUser?.id); }

function renderNotifBadge() {
  const unread = notifItems.filter(n => notifVisible(n) && !notifIsRead(n)).length;
  // ホーム画面アイコンのバッジ（PWAとしてインストールされている場合のみ有効）
  try {
    if (unread > 0 && navigator.setAppBadge) navigator.setAppBadge(unread).catch(() => {});
    else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (_) { /* 未対応ブラウザは無視 */ }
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
  wrap.className = 'fixed inset-0 z-[55] bg-black/40 flex items-start justify-center pt-14 px-3';
  wrap.innerHTML = `
    <div class="w-full max-w-md max-h-[75vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-3 text-slate-800">
      <div class="flex items-center justify-between mb-2">
        <b class="text-sm">🔔 通知</b>
        <div class="flex gap-2">
          <button type="button" id="notif-readall" class="text-[11px] font-bold text-indigo-600">すべて既読</button>
          <button type="button" id="notif-close" class="text-[11px] font-bold text-slate-500">閉じる</button>
        </div>
      </div>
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
      .subscribe();
  } catch (_) {}
}

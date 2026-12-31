// ChoirLog 通知（ベル・未読バッジ・一覧・Realtime・PWAアプリアイコンバッジ）
let notifItems = [];
let notifReadIds = new Set();
let notifLoadedOnce = false;
let notifLoading = false;
let _notifLoadSeq = 0;
let notifLastFocusedEl = null;
let pushGuideLastFocusedEl = null;
let notifChannel = null;
let notifVisibilityBound = false;
let notifSwMsgBound = false;
let pushPromptShownInSession = false;
let pushSubSyncedInSession = false;
const PUSH_DEVICE_KEY_STORAGE = 'choirlog_push_device_key_v1';

function getOrCreatePushDeviceKey() {
  try {
    let k = localStorage.getItem(PUSH_DEVICE_KEY_STORAGE);
    if (k && k.trim()) return k.trim();
    k = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID()
      : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(PUSH_DEVICE_KEY_STORAGE, k);
    return k;
  } catch (_) {
    return '';
  }
}

async function savePushSubscriptionDedup(sub) {
  if (!sb || !currentUser || !sub) return { error: null };
  const j = sub.toJSON();
  const deviceKey = getOrCreatePushDeviceKey();
  const rpcRes = await sb.rpc('upsert_push_subscription', {
    p_endpoint: j.endpoint,
    p_p256dh: j.keys.p256dh,
    p_auth: j.keys.auth,
    p_device_key: deviceKey || null
  });
  if (!rpcRes.error) return { error: null };
  // マイグレーション未適用環境へのフォールバック
  const fb = await sb.from('push_subscriptions').upsert({
    endpoint: j.endpoint, user_id: currentUser.id, p256dh: j.keys.p256dh, auth: j.keys.auth
  }, { onConflict: 'endpoint' });
  return { error: fb.error || null };
}

const safeCssEscape = v => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
  ? CSS.escape(String(v))
  : String(v).replace(/["\\]/g, '\\$&');

function navigateFromNotification(n, { skipRender = false } = {}) {
  if (!n) return null;
  const page = String(n.target_page || n.page || '').trim();
  const sub = String(n.sub_tab || n.subTab || '').trim();
  const tid = String(n.target_id || n.targetId || '').trim();
  if (!page) return null;

  if (!skipRender && typeof canLeaveCurrentView === 'function' && !canLeaveCurrentView(page)) {
    return null;
  }

  const applySubTabState = () => {
    if (page === 'events') {
      if (tid) ui.selectedEventId = tid;
      ui.tab = 'events';
    } else if (page === 'today') {
      if (sub) ui.todaySubTab = sub;
      ui.tab = 'today';
    } else if (page === 'diary') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(tid)) ui.diaryDate = tid;
      ui.diarySubTab = sub || 'diary';
      ui.tab = 'diary';
    } else if (page === 'songs') {
      if (tid) ui.selectedSongId = tid;
      if (sub) ui.songDetailTab = sub;
      ui.tab = 'songs';
    } else if (page === 'tasks') {
      if (typeof TK === 'object' && TK) {
        if (sub === 'review' && isAdvisor()) {
          TK.view = 'review';
        } else {
          TK.view = 'tasks';
          if (tid) TK.songId = tid;
        }
      }
      ui.tab = 'tasks';
    } else if (page === 'muse') {
      if (sub && typeof MUSE === 'object' && MUSE) MUSE.subTab = sub;
      ui.tab = 'muse';
    } else if (page === 'advisorBox') {
      if (ui.advisorFilter === 'replied') ui.advisorFilter = 'all';
      if (tid) ui.advExpandedId = tid;
      ui.tab = 'advisorBox';
    } else if (page === 'adminTasks') {
      ui.adminTaskTab = 'all';
      if (tid) {
        const targetTask = (db.adminTasks || []).find(t => t && t.id === tid);
        if (targetTask) {
          if (targetTask.status !== 'open') {
            ui.adminTaskTab = 'past';
            ui.adminTaskPastOnlyDone = true;
            if (ui.adminTaskFyFilter && ui.adminTaskFyFilter !== 'all' && String(targetTask.fiscal_year) !== String(ui.adminTaskFyFilter)) {
              ui.adminTaskFyFilter = 'all';
            }
          } else if (ui.adminTaskAssigneeFilter && ui.adminTaskAssigneeFilter !== 'all') {
            ui.adminTaskAssigneeFilter = 'all';
          }
          if (ui.adminTaskCatFilter && ui.adminTaskCatFilter !== 'all' && targetTask.category !== ui.adminTaskCatFilter) {
            ui.adminTaskCatFilter = 'all';
          }
          if (ui.adminTaskEventFilter && ui.adminTaskEventFilter !== 'all' && String(targetTask.event_id || '') !== String(ui.adminTaskEventFilter)) {
            ui.adminTaskEventFilter = 'all';
          }
          if (ui.adminTaskVisibilityFilter && ui.adminTaskVisibilityFilter !== 'all') {
            ui.adminTaskVisibilityFilter = 'all';
          }
          if (ui.adminTaskKw) ui.adminTaskKw = '';
        }
        if (sub === 'comments') {
          if (!(ui.openAdminTaskCommentIds instanceof Set)) ui.openAdminTaskCommentIds = new Set();
          ui.openAdminTaskCommentIds.add(tid);
        }
      }
      ui.tab = 'adminTasks';
    } else {
      ui.tab = page;
    }
  };

  applySubTabState();
  const targetMeta = { page, sub, tid };
  if (!skipRender) {
    const runRenderAndScroll = () => {
      applySubTabState();
      if (typeof renderView === 'function') renderView();
      scrollToNotificationTarget(targetMeta);
    };
    if (typeof ensureTabScriptsLoaded === 'function') {
      ensureTabScriptsLoaded(page).then(runRenderAndScroll).catch(runRenderAndScroll);
    } else {
      runRenderAndScroll();
    }
  }
  return targetMeta;
}

function scrollToNotificationTarget(targetMeta) {
  if (!targetMeta) return;
  const { page, sub, tid } = targetMeta;
  requestAnimationFrame(() => {
    if (page === 'events' && tid) {
      const card = document.querySelector(`[data-event-card="${safeCssEscape(tid)}"]`);
      if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    }
    if (page === 'adminTasks' && tid) {
      const targetEl = (sub === 'comments' && document.querySelector(`[data-atask-comments="${safeCssEscape(tid)}"]`))
        || document.querySelector(`[data-atask-card="${safeCssEscape(tid)}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetEl.classList.add('ring-2', 'ring-indigo-400', 'rounded-2xl');
        setTimeout(() => targetEl.classList.remove('ring-2', 'ring-indigo-400'), 2500);
        if (sub === 'comments') {
          const inp = targetEl.querySelector('.atask-comment-input');
          if (inp) { try { inp.focus({ preventScroll: true }); } catch (_) {} }
        }
        return;
      }
    }
    if (page === 'advisorBox' && tid) {
      const card = document.querySelector(`[data-adv-card="${safeCssEscape(tid)}"]`);
      if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function consumeNotifUrlParams({ skipRender = false } = {}) {
  try {
    const u = new URL(window.location.href);
    const page = u.searchParams.get('notif_page');
    if (!page) return null;
    const sub = u.searchParams.get('notif_sub') || '';
    const tid = u.searchParams.get('notif_id') || '';
    u.searchParams.delete('notif_page');
    u.searchParams.delete('notif_sub');
    u.searchParams.delete('notif_id');
    window.history.replaceState(window.history.state || {}, '', u.pathname + u.search + u.hash);
    return navigateFromNotification({ target_page: page, sub_tab: sub, target_id: tid }, { skipRender });
  } catch (_) {
    return null;
  }
}

function notifVisible(n) {
  const me = currentUser?.id;
  if (!me) return false;
  if (n.target_user_id) return n.target_user_id === me;
  return n.target_role === 'all' || n.target_role === profile?.role;
}
function notifIsRead(n) {
  if (!n) return false;
  if (n.is_read === true || notifReadIds.has(String(n.id || ''))) return true;
  const uid = currentUser?.id;
  return Boolean(uid && Array.isArray(n.read_by) && n.read_by.includes(uid));
}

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
  btn.className = 'relative min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 lg:bg-slate-100 lg:hover:bg-slate-200 flex items-center justify-center text-base';
  btn.innerHTML = '🔔<span id="hdr-notif-badge" class="hidden absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold leading-4 text-center"></span>';
  btn.addEventListener('click', openNotifPanel);
  anchor.parentNode.insertBefore(btn, anchor);
}

function closeNotifPanel() {
  const el = document.getElementById('notif-panel');
  if (el) {
    el.remove();
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('notif');
    const prev = notifLastFocusedEl;
    notifLastFocusedEl = null;
    if (prev && prev.isConnected && typeof prev.focus === 'function') {
      try { prev.focus({ preventScroll: true }); } catch (_) {}
    }
  }
}

function openNotifPanel() {
  const hadPanel = Boolean(document.getElementById('notif-panel'));
  const prevFocused = hadPanel ? notifLastFocusedEl : (document.activeElement || null);
  closeNotifPanel();
  notifLastFocusedEl = prevFocused;
  const list = notifItems.filter(notifVisible).slice(0, 50);
  const showLoading = notifLoading && !notifLoadedOnce;
  const wrap = document.createElement('div');
  wrap.id = 'notif-panel';
  wrap.className = 'fixed inset-0 z-[55] bg-black/40 flex items-start justify-center pt-safe-panel px-3 overscroll-contain';
  wrap.style.zIndex = 'var(--z-notif, 55)';
  wrap.innerHTML = `
    <div role="dialog" aria-modal="true" aria-labelledby="notif-panel-title" tabindex="-1" class="w-full max-w-md max-h-[75dvh] overflow-y-auto overscroll-contain bg-white rounded-2xl shadow-xl p-3 text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      <div class="flex items-center justify-between mb-2">
        <b id="notif-panel-title" class="text-sm">🔔 通知</b>
        <div class="flex items-center gap-1">
          <button type="button" id="notif-readall" class="min-h-[44px] px-2.5 rounded-xl text-[11px] font-bold text-indigo-700 hover:bg-indigo-50">すべて既読</button>
          <button type="button" id="notif-close" class="min-h-[44px] px-2.5 rounded-xl text-[11px] font-bold text-slate-600 hover:bg-slate-100">閉じる</button>
        </div>
      </div>
      <div id="push-row" class="mb-2"></div>
      ${showLoading ? `
        <div role="status" class="py-6 text-center text-xs font-bold text-slate-600">
          <span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>通知を読み込み中…
        </div>
      ` : (list.length ? list.map(n => `
        <button type="button" data-nid="${esc(n.id)}" class="w-full text-left p-2 mb-1 rounded-xl border flex items-center justify-between gap-2 ${notifIsRead(n) ? 'bg-white border-slate-100' : 'bg-indigo-50 border-indigo-200'}">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold">${esc(n.title)}</div>
            ${n.body ? `<div class="text-[11px] text-slate-600 mt-0.5 break-words">${esc(n.body)}</div>` : ''}
            <div class="text-[10px] text-slate-500 mt-0.5">${esc(n.time_label || '')}</div>
          </div>
          ${n.target_page ? '<span class="text-xs font-extrabold text-indigo-600 shrink-0">›</span>' : ''}
        </button>`).join('') : '<p class="text-xs text-slate-600 py-6 text-center">通知はありません</p>')}
    </div>`;
  document.body.appendChild(wrap);
  if (typeof lockBodyScroll === 'function') lockBodyScroll('notif');
  if (typeof ensureModalA11yKeyListener === 'function') ensureModalA11yKeyListener();
  requestAnimationFrame(() => {
    const dlg = wrap.querySelector('[role="dialog"]');
    if (dlg) { try { dlg.focus({ preventScroll: true }); } catch (_) {} }
  });
  wrap.addEventListener('click', e => { if (e.target === wrap) closeNotifPanel(); });
  document.getElementById('notif-close').addEventListener('click', closeNotifPanel);
  renderPushRow();
  const readAllBtn = document.getElementById('notif-readall');
  if (readAllBtn) {
    readAllBtn.addEventListener('click', () => withButtonLock(readAllBtn, async () => {
      try {
        const unreadList = notifItems.filter(x => notifVisible(x) && !notifIsRead(x));
        await markNotificationsReadBatch(unreadList);
        if (wrap.isConnected) {
          wrap.querySelectorAll('[data-nid]').forEach(el => {
            el.classList.remove('bg-indigo-50', 'border-indigo-200');
            el.classList.add('bg-white', 'border-slate-100');
          });
          if (typeof renderNotifBadge === 'function') renderNotifBadge();
        }
      } catch (err) {
        if (typeof showToast === 'function') showToast(`既読処理に失敗しました：${err?.message || err}`, 'error');
      }
    }));
  }
  wrap.querySelectorAll('[data-nid]').forEach(b => b.addEventListener('click', () => withButtonLock(b, async () => {
    const n = notifItems.find(x => x.id === b.dataset.nid);
    if (!n) return;
    await markNotificationsReadBatch([n]);
    closeNotifPanel();
    navigateFromNotification(n);
  })));
}

async function markNotificationsReadBatch(targets) {
  if (!sb || !currentUser) return;
  const uid = currentUser.id;
  const list = (Array.isArray(targets) ? targets : [targets]).filter(n => n && n.id && !notifIsRead(n));
  if (!list.length) return;

  list.forEach(n => {
    n.is_read = true;
    notifReadIds.add(String(n.id));
    const cur = Array.isArray(n.read_by) ? n.read_by : [];
    if (!cur.includes(uid)) n.read_by = [...cur, uid];
  });
  renderNotifBadge();

  const ids = list.map(n => String(n.id));
  const rpcRes = await sb.rpc('mark_notifications_read', { p_notif_ids: ids });
  if (rpcRes?.error) {
    // マイグレーション適用前のフォールバック（notification_reads テーブルまたは旧 read_by）
    const rows = ids.map(nid => ({ notification_id: nid, user_id: uid }));
    const insRes = await sb.from('notification_reads').upsert(rows, { onConflict: 'notification_id,user_id', ignoreDuplicates: true });
    if (insRes?.error) {
      await Promise.all(list.map(n => sb.from('notifications').update({ read_by: n.read_by }).eq('id', n.id).select('id').then(r => assertAffectedRows(r, 0))));
    }
  }
}

async function markNotifRead(n) {
  await markNotificationsReadBatch([n]);
}

function refreshNotifPanelPreservingScroll() {
  const existingPanel = document.getElementById('notif-panel');
  if (!existingPanel) return;
  const oldDlg = existingPanel.querySelector('[role="dialog"]');
  const oldScrollList = existingPanel.querySelector('.overflow-y-auto');
  const outerTop = existingPanel.scrollTop || 0;
  const dlgTop = oldDlg ? (oldDlg.scrollTop || 0) : 0;
  const listTop = oldScrollList ? (oldScrollList.scrollTop || 0) : 0;
  openNotifPanel();
  const nextPanel = document.getElementById('notif-panel');
  if (!nextPanel) return;
  nextPanel.scrollTop = outerTop;
  const nextDlg = nextPanel.querySelector('[role="dialog"]');
  if (nextDlg) nextDlg.scrollTop = dlgTop;
  const nextScrollList = nextPanel.querySelector('.overflow-y-auto');
  if (nextScrollList) nextScrollList.scrollTop = listTop;
}

async function loadNotifications() {
  if (!sb || !currentUser) return;
  const uid = currentUser.id;
  const seq = ++_notifLoadSeq;
  const role = String(profile?.role || 'member').replace(/[^a-zA-Z_]/g, '') || 'member';
  notifLoading = true;

  try {
    // [#39] 宛先条件付き＆notification_reads統合RPCを優先（他人宛て通知による押し出しを解消）
    const rpcRes = await sb.rpc('list_my_notifications', { p_limit: 60 });
    if (seq !== _notifLoadSeq || !currentUser || currentUser.id !== uid) return;
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      notifItems = rpcRes.data;
      notifItems.forEach(n => {
        if (n && n.is_read) notifReadIds.add(String(n.id));
      });
      notifLoadedOnce = true;
      renderNotifBadge();
      refreshNotifPanelPreservingScroll();
      return;
    }

    // DBマイグレーション未適用時の宛先条件付きクエリフォールバック
    const orClause = `target_user_id.eq.${uid},and(target_user_id.is.null,target_role.in.(all,${role}))`;
    const { data, error } = await sb
      .from('notifications')
      .select('*')
      .or(orClause)
      .order('created_at', { ascending: false })
      .limit(60);
    if (seq !== _notifLoadSeq || !currentUser || currentUser.id !== uid) return;
    if (error) { console.warn('[notifications]', error.message); return; }
    notifItems = data || [];
    notifLoadedOnce = true;
    renderNotifBadge();
    refreshNotifPanelPreservingScroll();
  } finally {
    if (seq === _notifLoadSeq) notifLoading = false;
  }
}

function initNotifications({ skipDeepLinkRender = false, skipAutoPushPopup = false } = {}) {
  if (!sb || !currentUser || !profile?.is_approved) return null;
  ensureNotifBell();
  loadNotifications();
  syncPushUi({ allowAutoPopup: !skipAutoPushPopup });
  const pendingTarget = consumeNotifUrlParams({ skipRender: skipDeepLinkRender });
  if (!notifSwMsgBound && 'serviceWorker' in navigator) {
    notifSwMsgBound = true;
    navigator.serviceWorker.addEventListener('message', e => {
      if (e.data?.type === 'NOTIF_NAVIGATE') {
        navigateFromNotification(e.data);
      }
    });
  }
  if (notifChannel) { try { sb.removeChannel(notifChannel); } catch (_) {} notifChannel = null; }
  try {
    notifChannel = sb.channel('choirlog-notifications')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, payload => {
        const n = payload.new;
        if (!n || !notifVisible(n) || notifItems.some(x => x.id === n.id)) return;
        notifItems = [n, ...notifItems].slice(0, 100);
        renderNotifBadge();
        if (!notifIsRead(n)) showToast(`${n.title}${n.body ? '：' + n.body : ''}`, 'info');
      })
      .subscribe();
  } catch (_) {}
  return pendingTarget;
}

// ---- Web Push（アプリを閉じていても通知・全員ON推奨） ----
const VAPID_PUBLIC_KEY = 'BBo0KTl0Fwpvh0tbMIy0J6sj6x1qjSZAR-kv2EwADldLyvV8ULyMqVgpf9_x0ItJdouRxC42nlYSN2Xz8OjdkOc';

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function detectDeviceOs() {
  const ua = navigator.userAgent || '';
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'desktop';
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
async function getPushSubSafe() {
  if (!pushSupported()) return { reg: null, sub: null };
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return { reg: null, sub: null };
    return { reg, sub: await reg.pushManager.getSubscription() };
  } catch (_) {
    return { reg: null, sub: null };
  }
}
async function getPushState() {
  if (!pushSupported()) {
    return detectDeviceOs() === 'ios' ? 'unsupported_ios' : 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'denied') return 'denied';
  if (perm === 'default') return 'default';
  const { sub } = await getPushSubSafe();
  return sub ? 'enabled' : 'unsubscribed';
}

let _activePushGuideMode = '';

function closePushGuideModal({ withCooldown = false } = {}) {
  const el = document.getElementById('push-guide-modal');
  if (withCooldown && _activePushGuideMode) {
    setPushAutoPromptCooldown(_activePushGuideMode === 'denied' ? 7 * 86400000 : 24 * 3600000);
  }
  _activePushGuideMode = '';
  if (el) {
    el.remove();
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll('push-guide');
    const prev = pushGuideLastFocusedEl;
    pushGuideLastFocusedEl = null;
    if (prev && prev.isConnected && typeof prev.focus === 'function') {
      try { prev.focus({ preventScroll: true }); } catch (_) {}
    }
  }
}

function openPushGuideModal(mode) {
  const prevFocused = document.getElementById('push-guide-modal') ? pushGuideLastFocusedEl : (document.activeElement || null);
  closePushGuideModal({ withCooldown: false });
  pushGuideLastFocusedEl = prevFocused;
  _activePushGuideMode = String(mode || 'request');
  const os = detectDeviceOs();
  const wrap = document.createElement('div');
  wrap.id = 'push-guide-modal';
  wrap.className = 'fixed inset-0 z-[56] bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4 overscroll-contain';
  wrap.style.zIndex = 'var(--z-push-guide, 56)';
  wrap.style.padding = 'calc(env(safe-area-inset-top, 0px) + 1rem) calc(env(safe-area-inset-right, 0px) + 1rem) calc(env(safe-area-inset-bottom, 0px) + 1rem) calc(env(safe-area-inset-left, 0px) + 1rem)';

  let cardHtml = '';
  if (mode === 'denied') {
    const stepCard = (key, icon, title, steps) => {
      const active = os === key;
      return `
        <div class="p-2.5 rounded-xl border ${active ? 'bg-rose-50/70 border-rose-300' : 'bg-slate-50 border-slate-200'}">
          <div class="text-[11px] font-extrabold ${active ? 'text-rose-800' : 'text-slate-700'} flex items-center gap-1">
            <span>${icon}</span><span>${title}</span>
            ${active ? '<span class="ml-auto px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px]">お使いの端末</span>' : ''}
          </div>
          <ol class="mt-1 pl-4 list-decimal text-[11px] text-slate-700 space-y-0.5 leading-snug">
            ${steps.map(s => `<li>${s}</li>`).join('')}
          </ol>
        </div>`;
    };
    const blocks = [
      { key: 'ios', html: stepCard('ios', '📱', 'iPhone / iPad（ホーム画面アプリ）', ['端末の「設定」アプリを開く', '「通知」→「ChoirLog」を選択', '「通知を許可」を ON にする', 'ChoirLog に戻って再読み込み']) },
      { key: 'android', html: stepCard('android', '🤖', 'Android（Chrome / アプリ）', ['画面上部のアドレスバー左のアイコン（🔒 / チューナー）をタップ', '「権限」→「通知」を「許可」に変更', 'ホーム画面アプリの場合は端末の「設定」→「アプリ」→「ChoirLog」→「通知」をON']) },
      { key: 'desktop', html: stepCard('desktop', '💻', 'PC（Chrome / Edge / Safari）', ['アドレスバー左のアイコンをクリック', '「通知」の設定を「許可」に変更', 'ページを再読み込み']) }
    ];
    blocks.sort((a, b) => (a.key === os ? -1 : b.key === os ? 1 : 0));
    cardHtml = `
      <div role="dialog" aria-modal="true" aria-labelledby="push-guide-title" tabindex="-1" class="w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain bg-white rounded-2xl shadow-2xl p-4 sm:p-5 text-slate-800 space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="inline-block px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold mb-1">通知が拒否されています</span>
            <h3 id="push-guide-title" class="text-sm font-extrabold text-slate-900">ここからプッシュ通知をONに編集できます</h3>
          </div>
          <button type="button" id="push-modal-close-x" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold shrink-0 flex items-center justify-center">×</button>
        </div>
        <p class="text-xs text-slate-600 leading-relaxed">
          練習予定や連絡を見逃さないよう、<b>全員プッシュ通知をON</b>にしてください。ブラウザで一度「拒否」を選んだ場合は、以下の手順でいつでも許可に変更できます。
        </p>
        <div class="space-y-2">${blocks.map(b => b.html).join('')}</div>
        <div class="pt-1 flex flex-col gap-2">
          <button type="button" id="push-modal-reload" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">設定を変更したので再読み込みする</button>
          <button type="button" id="push-modal-later" class="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">閉じる（上部バナーからいつでも開けます）</button>
        </div>
      </div>`;
  } else if (mode === 'ios_pwa') {
    cardHtml = `
      <div role="dialog" aria-modal="true" aria-labelledby="push-guide-title" tabindex="-1" class="w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain bg-white rounded-2xl shadow-2xl p-4 sm:p-5 text-slate-800 space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold mb-1">iPhone / iPad の方へ</span>
            <h3 id="push-guide-title" class="text-sm font-extrabold text-slate-900">ホーム画面に追加して通知をONにしてください</h3>
          </div>
          <button type="button" id="push-modal-close-x" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold shrink-0 flex items-center justify-center">×</button>
        </div>
        <p class="text-xs text-slate-600 leading-relaxed">
          iPhone / iPad（iOS 16.4以上）は、Safariからホーム画面に追加したアプリで開くとプッシュ通知を受け取れます。
        </p>
        <ol class="p-3 rounded-xl bg-amber-50/70 border border-amber-200 pl-7 list-decimal text-xs text-slate-700 space-y-1.5 leading-snug">
          <li>Safari 下部の共有ボタン（<b>□↑</b>）をタップ</li>
          <li>「<b>ホーム画面に追加</b>」を選んで追加</li>
          <li>ホーム画面の <b>ChoirLog</b> アイコンから開いて通知を「許可」</li>
        </ol>
        <button type="button" id="push-modal-later" class="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">閉じる</button>
      </div>`;
  } else {
    cardHtml = `
      <div role="dialog" aria-modal="true" aria-labelledby="push-guide-title" tabindex="-1" class="w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain bg-white rounded-2xl shadow-2xl p-4 sm:p-5 text-slate-800 space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="w-9 h-9 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-lg shrink-0">🔔</span>
            <div>
              <span class="inline-block px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">全員ONのお願い</span>
              <h3 id="push-guide-title" class="text-sm font-extrabold text-slate-900 mt-0.5">プッシュ通知を許可してください</h3>
            </div>
          </div>
          <button type="button" id="push-modal-close-x" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold shrink-0 flex items-center justify-center">×</button>
        </div>
        <p class="text-xs text-slate-600 leading-relaxed">
          練習予定の更新・つぶやき・本番連絡を確実に受け取るため、<b>全員プッシュ通知をON</b>にしてください。ホーム画面アイコンの未読バッジも連動します。
        </p>
        <p class="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 leading-snug">
          ※ 誤って「拒否」を押してしまった場合も、画面上部の案内や右上の 🔔 ボタンからいつでも設定を編集できます。
        </p>
        <div class="pt-1 flex flex-col gap-2">
          <button type="button" id="push-modal-allow" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">🔔 通知を許可してONにする</button>
          <button type="button" id="push-modal-later" class="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">あとで設定する</button>
        </div>
      </div>`;
  }

  wrap.innerHTML = cardHtml;
  document.body.appendChild(wrap);
  if (typeof lockBodyScroll === 'function') lockBodyScroll('push-guide');
  if (typeof ensureModalA11yKeyListener === 'function') ensureModalA11yKeyListener();
  requestAnimationFrame(() => {
    const dlg = wrap.querySelector('[role="dialog"]');
    if (dlg) { try { dlg.focus({ preventScroll: true }); } catch (_) {} }
  });
  const dismissWithCooldown = () => closePushGuideModal({ withCooldown: true });
  wrap.addEventListener('click', e => { if (e.target === wrap) dismissWithCooldown(); });
  wrap.querySelector('#push-modal-close-x')?.addEventListener('click', dismissWithCooldown);
  wrap.querySelector('#push-modal-later')?.addEventListener('click', dismissWithCooldown);
  wrap.querySelector('#push-modal-reload')?.addEventListener('click', () => window.location.reload());
  wrap.querySelector('#push-modal-allow')?.addEventListener('click', async () => {
    const btn = wrap.querySelector('#push-modal-allow');
    if (btn) { btn.disabled = true; btn.textContent = '設定中…'; }
    const ok = await enablePush();
    if (ok) {
      closePushGuideModal();
    } else if (pushSupported() && Notification.permission === 'denied') {
      openPushGuideModal('denied');
    } else if (btn) {
      btn.disabled = false;
      btn.textContent = '🔔 通知を許可してONにする';
    }
  });
}

function renderPushStatusBanner(state) {
  const existing = document.getElementById('push-optin-banner');
  if (state === 'enabled' || state === 'unsupported') {
    existing?.remove();
    return;
  }
  const main = document.getElementById('main-root');
  if (!main || !main.parentNode) return;
  const bar = existing || document.createElement('div');
  bar.id = 'push-optin-banner';
  bar.className = 'w-full max-w-2xl md:max-w-4xl lg:max-w-6xl mx-auto px-3.5 sm:px-5 lg:px-8 pt-2.5';

  if (state === 'denied') {
    bar.innerHTML = `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950">
        <p class="text-[11px] font-bold leading-snug">⚠️ プッシュ通知が拒否されています。こちらから設定を編集できます。</p>
        <button type="button" id="push-banner-guide" class="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold shrink-0">設定方法を見る</button>
      </div>`;
  } else if (state === 'unsupported_ios') {
    bar.innerHTML = `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950">
        <p class="text-[11px] font-bold leading-snug">📱 ホーム画面に追加するとプッシュ通知をONにできます（全員ON推奨）。</p>
        <button type="button" id="push-banner-ios" class="px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-extrabold shrink-0">手順を見る</button>
      </div>`;
  } else {
    bar.innerHTML = `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950">
        <p class="text-[11px] font-bold leading-snug">🔔 プッシュ通知がOFFです（全員ONにしてください）。ここから設定できます。</p>
        <button type="button" id="push-banner-allow" class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shrink-0">通知をONにする</button>
      </div>`;
  }

  if (!existing) main.parentNode.insertBefore(bar, main);
  bar.querySelector('#push-banner-guide')?.addEventListener('click', () => openPushGuideModal('denied'));
  bar.querySelector('#push-banner-ios')?.addEventListener('click', () => openPushGuideModal('ios_pwa'));
  bar.querySelector('#push-banner-allow')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const ok = await enablePush();
      if (!ok && pushSupported() && Notification.permission === 'denied') {
        openPushGuideModal('denied');
      }
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });
}

const PUSH_AUTO_MUTE_PREFIX = 'choirlog_push_prompt_mute_';

function getPushAutoPromptMuteKey() {
  return `${PUSH_AUTO_MUTE_PREFIX}${currentUser?.id || 'anon'}`;
}

function isPushAutoPromptMuted() {
  try {
    const until = Number(localStorage.getItem(getPushAutoPromptMuteKey()) || 0);
    return Number.isFinite(until) && until > Date.now();
  } catch (_) {
    return false;
  }
}

function setPushAutoPromptCooldown(durationMs) {
  try {
    localStorage.setItem(getPushAutoPromptMuteKey(), String(Date.now() + Math.max(0, Number(durationMs) || 0)));
  } catch (_) {}
}

function markPushPromptSeenInSession() {
  pushPromptShownInSession = true;
}

async function maybeAutoOpenPushPrompt() {
  if (pushPromptShownInSession || isPushAutoPromptMuted()) return false;
  const state = await getPushState();
  if (state === 'enabled' || state === 'unsupported') return false;
  if (typeof shouldAutoOpenWelcomeTutorial === 'function' && shouldAutoOpenWelcomeTutorial()) return false;
  const otherModal = document.getElementById('modal-overlay');
  if (otherModal && !otherModal.classList.contains('hidden')) return false;
  if (document.getElementById('tutorial-overlay') || document.getElementById('push-guide-modal')) return false;
  pushPromptShownInSession = true;
  if (state === 'denied') {
    setPushAutoPromptCooldown(7 * 86400000);
    openPushGuideModal('denied');
  } else if (state === 'unsupported_ios') {
    setPushAutoPromptCooldown(3 * 86400000);
    openPushGuideModal('ios_pwa');
  } else {
    openPushGuideModal('request');
  }
  return true;
}
window.maybeAutoOpenPushPrompt = maybeAutoOpenPushPrompt;

async function syncPushUi({ allowAutoPopup = false } = {}) {
  const state = await getPushState();
  renderPushStatusBanner(state);
  if (document.getElementById('push-row')) renderPushRow();

  // 既存購読がある端末は1セッション1回だけ device_key を同期して旧endpoint重複を自動統合
  if (state === 'enabled' && !pushSubSyncedInSession && sb && currentUser) {
    pushSubSyncedInSession = true;
    getPushSubSafe().then(({ sub }) => {
      if (sub) savePushSubscriptionDedup(sub).catch(() => {});
    }).catch(() => {});
  }

  if (allowAutoPopup && !pushPromptShownInSession && !isPushAutoPromptMuted() && state !== 'enabled' && state !== 'unsupported') {
    if (typeof shouldAutoOpenWelcomeTutorial === 'function' && shouldAutoOpenWelcomeTutorial()) {
      return;
    }
    setTimeout(() => {
      maybeAutoOpenPushPrompt();
    }, 650);
  }
}

async function renderPushRow() {
  const row = document.getElementById('push-row');
  if (!row) return;
  const state = await getPushState();
  if (state === 'unsupported_ios') {
    row.innerHTML = `
      <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-amber-50 border border-amber-200">
        <p class="text-[10px] font-bold text-amber-900">iPhoneは「ホーム画面に追加」したアプリからプッシュ通知をONにできます</p>
        <button type="button" id="push-row-ios" class="min-h-[44px] px-3 py-2 rounded-lg bg-amber-600 text-white text-[11px] font-extrabold shrink-0">手順</button>
      </div>`;
    document.getElementById('push-row-ios')?.addEventListener('click', () => { closeNotifPanel(); openPushGuideModal('ios_pwa'); });
    return;
  }
  if (state === 'unsupported') {
    row.innerHTML = '<p class="text-[10px] text-slate-500">このブラウザはプッシュ通知に未対応です</p>';
    return;
  }
  if (state === 'denied') {
    row.innerHTML = `
      <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-rose-50 border border-rose-200">
        <p class="text-[10px] font-bold text-rose-700">⚠️ 通知が拒否されています。設定から許可に変更できます</p>
        <button type="button" id="push-row-denied" class="min-h-[44px] px-3 py-2 rounded-lg bg-rose-600 text-white text-[11px] font-extrabold shrink-0">編集方法</button>
      </div>`;
    document.getElementById('push-row-denied')?.addEventListener('click', () => { closeNotifPanel(); openPushGuideModal('denied'); });
    return;
  }
  row.innerHTML = state === 'enabled'
    ? '<div class="flex items-center justify-between gap-2"><span class="text-[11px] font-bold text-emerald-700">✅ プッシュ通知・アプリアイコンバッジはオン</span><button type="button" id="push-off" class="min-h-[44px] px-2.5 text-[11px] font-bold text-slate-600 underline shrink-0">オフにする</button></div>'
    : '<button type="button" id="push-on" class="w-full min-h-[44px] py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">🔔 プッシュ通知・ホーム画面バッジを有効にする</button>';
  const pushOnBtn = document.getElementById('push-on');
  pushOnBtn?.addEventListener('click', async () => {
    if (pushOnBtn.disabled) return;
    pushOnBtn.disabled = true;
    try {
      const ok = await enablePush();
      if (!ok && pushSupported() && Notification.permission === 'denied') {
        closeNotifPanel();
        openPushGuideModal('denied');
      }
    } finally {
      if (pushOnBtn.isConnected) pushOnBtn.disabled = false;
    }
  });
  const pushOffBtn = document.getElementById('push-off');
  pushOffBtn?.addEventListener('click', async () => {
    if (pushOffBtn.disabled) return;
    pushOffBtn.disabled = true;
    try {
      await disablePush();
    } finally {
      if (pushOffBtn.isConnected) pushOffBtn.disabled = false;
    }
  });
}

async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast(perm === 'denied' ? '通知が拒否されました。上部の案内からいつでも変更できます' : '通知が許可されませんでした', 'error');
      await syncPushUi({ allowAutoPopup: false });
      return false;
    }
    const { reg, sub: old } = await getPushSub();
    const sub = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes() });
    const { error } = await savePushSubscriptionDedup(sub);
    if (error) { showToast(error.message, 'error'); return false; }
    renderNotifBadge();
    await syncPushUi({ allowAutoPopup: false });
    showToast('プッシュ通知・アプリアイコンバッジをオンにしました', 'success');
    return true;
  } catch (err) {
    showToast(`プッシュ通知の設定に失敗：${err?.message || err}`, 'error');
    await syncPushUi({ allowAutoPopup: false });
    return false;
  }
}

async function disablePush() {
  try {
    const { sub } = await getPushSub();
    const devKey = getOrCreatePushDeviceKey();
    if (sub) {
      const rpcRes = await sb.rpc('unregister_push_subscription', {
        p_endpoint: sub.endpoint,
        p_device_key: devKey || null
      });
      if (rpcRes?.error) {
        const delRes = await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint).select('endpoint');
        assertAffectedRows(delRes, 0);
      }
      await sub.unsubscribe();
    }
  } catch (_) { /* 無視 */ }
  await syncPushUi({ allowAutoPopup: false });
}

/**
 * ログアウト直前に共有端末のPush購読紐付け（user_id）をDBから解除し、別ユーザーへの通知混線を防ぐ
 */
async function detachPushSubscriptionOnLogout() {
  if (!sb || !currentUser) return;
  try {
    const { sub } = await getPushSubSafe();
    let devKey = '';
    try { devKey = (localStorage.getItem(PUSH_DEVICE_KEY_STORAGE) || '').trim(); } catch (_) {}
    const endpoint = sub?.endpoint || null;
    if (!endpoint && !devKey) return;
    const rpcRes = await sb.rpc('unregister_push_subscription', {
      p_endpoint: endpoint,
      p_device_key: devKey || null
    });
    if (rpcRes?.error && endpoint) {
      const delRes = await sb.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', currentUser.id).select('endpoint');
      assertAffectedRows(delRes, 0);
    }
  } catch (_) { /* ログアウト処理を妨げない */ }
}

/**
 * セッションリセット時に通知メモリ・Realtimeチャンネル・バッジ・バナーを完全初期化する
 */
function teardownNotificationsState() {
  _notifLoadSeq += 1;
  notifLoading = false;
  if (notifChannel && sb && typeof sb.removeChannel === 'function') {
    try { sb.removeChannel(notifChannel); } catch (_) {}
  }
  notifChannel = null;
  notifItems = [];
  notifReadIds = new Set();
  notifLoadedOnce = false;
  notifLoading = false;
  pushPromptShownInSession = false;
  pushSubSyncedInSession = false;
  closeNotifPanel();
  closePushGuideModal();
  document.getElementById('push-optin-banner')?.remove();
  const badge = document.getElementById('hdr-notif-badge');
  if (badge) {
    badge.textContent = '0';
    badge.classList.add('hidden');
  }
  syncAppIconBadge(0);
}

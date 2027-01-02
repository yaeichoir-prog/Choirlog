/** ChoirLog App Shell Module */
// ============================================================================
// ChoirLog アプリシェル制御モジュール：画面ルーター / ドロワー / プロフィール / 認証 [v18]
// ============================================================================
// 配置先：js/app.js（index.html の末尾で読み込み）
// ============================================================================

// ----------------------------------------------------------------------------
// 0. 遅延スクリプトローダー ＆ 共通スケルトンUI（初回起動のパース負荷を大幅削減）
// ----------------------------------------------------------------------------
const CHOIR_SCRIPT_VERSION = (typeof CHOIR_APP_VERSION === 'string' && CHOIR_APP_VERSION) ? CHOIR_APP_VERSION : '20.182';
const _loadedScriptPromises = new Map();
let _backgroundPrefetchScheduled = false;

const TAB_SCRIPT_DEPS = {
  today: ['js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/today_plans.js'],
  createPlan: ['js/venues.js', 'js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/today_plans.js'],
  record: ['js/venues.js', 'js/record_diary.js'],
  voices: ['js/venues.js', 'js/record_diary.js'],
  diary: ['js/venues.js', 'js/absence_advisor.js', 'js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/record_diary.js'],
  songs: ['js/events.js', 'js/song_database.js', 'js/tasks.js', 'js/record_diary.js', 'js/songs_events.js'],
  events: ['js/venues.js', 'js/event_records.js', 'js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/admin_task_templates.js', 'js/admin_tasks.js', 'js/event_ops_pack.js', 'js/stage_history.js', 'js/events.js'],
  dayScheduleBuilder: ['js/venues.js', 'js/concert_sheet.js', 'js/admin_tasks.js', 'js/event_ops_pack.js', 'js/event_schedule_builder.js'],
  manageEvents: ['js/venues.js', 'js/concert_sheet.js', 'js/event_schedule_builder.js', 'js/song_database.js', 'js/events.js'],
  stageHistory: ['js/venues.js', 'js/event_records.js', 'js/events.js', 'js/song_database.js', 'js/event_ops_pack.js', 'js/stage_history.js'],
  venues: ['js/events.js', 'js/venues.js'],
  repertoire: ['js/events.js', 'js/event_records.js', 'js/songs_events.js', 'js/song_database.js'],
  library: ['js/library.js'],
  createExercise: ['js/library.js', 'js/exercise_part.js'],
  createPart: ['js/exercise_part.js'],
  tasks: ['js/songs_events.js', 'js/tasks.js'],
  adminTasks: ['js/events.js', 'js/admin_task_templates.js', 'js/admin_tasks.js', 'js/event_ops_pack.js'],
  annualPlan: ['js/events.js', 'js/admin_task_templates.js', 'js/admin_tasks.js', 'js/annual_plan.js'],
  absence: ['js/absence_advisor.js'],
  advisorBox: ['js/absence_advisor.js'],
  muse: ['js/tasks.js', 'js/muse.js'],
  accounting: ['js/events.js', 'js/accounting.js', 'js/accounting_vouchers.js'],
  advisorDocs: ['js/accounting.js', 'js/advisor_docs.js', 'js/parent_assembly.js'],
  lecturerRequests: []
};

const TODAY_ENHANCEMENT_SCRIPTS = [
  'js/absence_advisor.js',
  'js/venues.js',
  'js/event_records.js',
  'js/concert_sheet.js',
  'js/event_schedule_builder.js',
  'js/admin_task_templates.js',
  'js/admin_tasks.js',
  'js/event_ops_pack.js',
  'js/events.js',
  'js/annual_plan.js',
  'js/record_diary.js'
];

const REMAINING_LAZY_SCRIPTS = [
  'js/stage_history.js',
  'js/songs_events.js',
  'js/song_database.js',
  'js/exercise_part.js',
  'js/library.js',
  'js/tasks.js',
  'js/muse.js'
];

function renderMainSkeletonHTML(label = '画面を準備しています…') {
  return `
    <div class="space-y-3.5 animate-pulse">
      <div class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-extrabold text-indigo-700">${esc(label)}</span>
          <div class="h-4 rounded-lg bg-slate-100" style="width:4.5rem"></div>
        </div>
        <div class="h-5 rounded-xl bg-slate-200" style="width:72%"></div>
        <div class="h-3 rounded-lg bg-slate-100" style="width:48%"></div>
      </div>
      <div class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="h-4 rounded-lg bg-slate-200" style="width:40%"></div>
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5">
          <div class="h-3 rounded bg-slate-200" style="width:32%"></div>
          <div class="h-4 rounded bg-slate-200" style="width:65%"></div>
        </div>
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5">
          <div class="h-3 rounded bg-slate-200" style="width:28%"></div>
          <div class="h-4 rounded bg-slate-200" style="width:58%"></div>
        </div>
      </div>
    </div>
  `;
}

function loadScriptOnce(src) {
  const cleanSrc = String(src || '').trim();
  if (!cleanSrc) return Promise.resolve();
  if (_loadedScriptPromises.has(cleanSrc)) return _loadedScriptPromises.get(cleanSrc);

  const existing = Array.from(document.getElementsByTagName('script')).find(el => {
    const attr = el.getAttribute('src') || '';
    return attr === cleanSrc || attr.startsWith(`${cleanSrc}?`) || el.dataset.choirSrc === cleanSrc;
  });
  if (existing) {
    if (!existing.dataset.choirLoading) {
      const done = Promise.resolve();
      _loadedScriptPromises.set(cleanSrc, done);
      return done;
    }
    const waitExisting = new Promise((resolve, reject) => {
      const onLoad = () => {
        existing.removeEventListener('load', onLoad);
        existing.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = () => {
        existing.removeEventListener('load', onLoad);
        existing.removeEventListener('error', onErr);
        _loadedScriptPromises.delete(cleanSrc);
        reject(new Error(`スクリプトを読み込めませんでした: ${cleanSrc}`));
      };
      existing.addEventListener('load', onLoad);
      existing.addEventListener('error', onErr);
    });
    _loadedScriptPromises.set(cleanSrc, waitExisting);
    return waitExisting;
  }

  const promise = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = `${cleanSrc}?v=${CHOIR_SCRIPT_VERSION}`;
    el.async = false; // 並列ダウンロードしつつ挿入順で決定論的に実行
    el.dataset.choirSrc = cleanSrc;
    el.dataset.choirLoading = '1';
    el.onload = () => {
      delete el.dataset.choirLoading;
      resolve();
    };
    el.onerror = () => {
      _loadedScriptPromises.delete(cleanSrc);
      el.remove();
      if (window.__choirSwRegistration?.waiting) {
        _swUpdateBannerShown = false;
        promptServiceWorkerUpdate(window.__choirSwRegistration);
      }
      reject(new Error(`スクリプトを読み込めませんでした: ${cleanSrc}`));
    };
    document.body.appendChild(el);
  });
  _loadedScriptPromises.set(cleanSrc, promise);
  return promise;
}

function ensureScriptsLoaded(scripts = []) {
  const list = Array.isArray(scripts) ? scripts.filter(Boolean) : [];
  if (!list.length) return Promise.resolve();
  const uniq = [...new Set(list.map(s => String(s).trim()).filter(Boolean))];
  return Promise.all(uniq.map(loadScriptOnce));
}

function ensureTabScriptsLoaded(tab) {
  const deps = TAB_SCRIPT_DEPS[tab] || [];
  return ensureScriptsLoaded(deps);
}

function scheduleBackgroundScriptPrefetch() {
  if (_backgroundPrefetchScheduled) return;
  _backgroundPrefetchScheduled = true;
  const runIdle = (fn, delay = 220) => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => fn(), { timeout: 1500 });
    } else {
      setTimeout(fn, delay);
    }
  };
  runIdle(async () => {
    try {
      await ensureScriptsLoaded(TODAY_ENHANCEMENT_SCRIPTS);
      if (ui.tab === 'today' && currentUser && profile?.is_approved) {
        if (typeof isSafeForAutoRender !== 'function' || isSafeForAutoRender()) {
          renderView();
        } else {
          ui.pendingBackgroundRender = true;
        }
      }
      if (typeof window.updateFloatingRecBar === 'function') {
        window.updateFloatingRecBar();
      }
      if (typeof maybeAutoCheckGoogleCalendarSync === 'function') {
        setTimeout(() => { maybeAutoCheckGoogleCalendarSync(); }, 900);
      }
    } catch (err) {
      console.warn('[ChoirLog background script prefetch warning]', err);
    }
    runIdle(() => {
      ensureScriptsLoaded(REMAINING_LAZY_SCRIPTS).catch(() => {});
    }, 600);
  }, 180);
}

// ----------------------------------------------------------------------------
// 1. ブラウザ「戻る」ボタン制御（History API ガード：Chromeホーム画面への誤離脱防止）
// ----------------------------------------------------------------------------
let _historyInitialized = false;
let _isRestoringHistory = false;
let _lastHistoryKey = '';

async function canLeaveCurrentView(nextTab) {
  if (ui.tab === 'dayScheduleBuilder' && nextTab !== 'dayScheduleBuilder') {
    if (typeof window.confirmLeaveDayScheduleBuilderAsync === 'function') {
      return await window.confirmLeaveDayScheduleBuilderAsync();
    }
    if (typeof window.confirmLeaveDayScheduleBuilder === 'function') {
      return Boolean(window.confirmLeaveDayScheduleBuilder());
    }
  }
  return true;
}

function getHistoryViewKey() {
  const t = ui.tab || 'today';
  if (t === 'diary') return `diary::${ui.diarySubTab || 'diary'}`;
  if (t === 'today') return `today::${ui.todaySubTab || 'plan'}`;
  if (t === 'createExercise') return `createExercise::${ui.createExerciseSubTab || 'edit'}`;
  if (t === 'muse') return `muse::${(typeof MUSE === 'object' && MUSE?.subTab) ? MUSE.subTab : 'review'}`;
  if (t === 'tasks') return `tasks::${(typeof TK === 'object' && TK?.view) ? TK.view : 'tasks'}::${(typeof TK === 'object' && TK?.msId) ? TK.msId : ''}`;
  if (t === 'adminTasks') return `adminTasks::${ui.adminTaskTab || 'all'}`;
  if (t === 'songs') return `songs::${ui.songDetailTab || 'milestones'}`;
  if (t === 'accounting') return `accounting::${(typeof ACC_STATE === 'object' && ACC_STATE?.subTab) ? ACC_STATE.subTab : 'ledger'}`;
  if (t === 'advisorDocs') return `advisorDocs::${(typeof ADV_STATE === 'object' && ADV_STATE?.subTab) ? ADV_STATE.subTab : 'collections'}`;
  return `${t}::`;
}

function pushCurrentHistoryState(replace = false) {
  try {
    const t = ui.tab || 'today';
    const state = {
      choirlog: true,
      tab: t,
      diarySubTab: t === 'diary' ? (ui.diarySubTab || 'diary') : '',
      todaySubTab: t === 'today' ? (ui.todaySubTab || 'plan') : '',
      createExerciseSubTab: t === 'createExercise' ? (ui.createExerciseSubTab || 'edit') : '',
      museSubTab: t === 'muse' ? ((typeof MUSE === 'object' && MUSE?.subTab) ? MUSE.subTab : 'review') : '',
      tasksView: t === 'tasks' ? ((typeof TK === 'object' && TK?.view) ? TK.view : 'tasks') : '',
      tasksMsId: t === 'tasks' ? ((typeof TK === 'object' && TK?.msId) ? TK.msId : '') : '',
      adminTaskTab: t === 'adminTasks' ? (ui.adminTaskTab || 'all') : '',
      songDetailTab: t === 'songs' ? (ui.songDetailTab || 'milestones') : '',
      accountingSubTab: t === 'accounting' ? ((typeof ACC_STATE === 'object' && ACC_STATE?.subTab) ? ACC_STATE.subTab : 'ledger') : '',
      advisorDocsSubTab: t === 'advisorDocs' ? ((typeof ADV_STATE === 'object' && ADV_STATE?.subTab) ? ADV_STATE.subTab : 'collections') : ''
    };
    if (replace) {
      window.history.replaceState(state, '', window.location.href);
    } else {
      window.history.pushState(state, '', window.location.href);
    }
    _lastHistoryKey = getHistoryViewKey();
  } catch (_) {}
}

function initAppHistoryNavigation() {
  if (_historyInitialized) return;
  _historyInitialized = true;
  try {
    window.history.replaceState({ choirlog: true, guard: true, tab: 'today' }, '', window.location.href);
    pushCurrentHistoryState(false);
  } catch (_) {}

  window.addEventListener('popstate', async e => {
    const confirmEl = document.getElementById('confirm-sheet-overlay');
    if (confirmEl) {
      if (typeof confirmEl._confirmCancel === 'function') confirmEl._confirmCancel();
      else confirmEl.remove();
      pushCurrentHistoryState(false);
      return;
    }

    const promptEl = document.getElementById('prompt-sheet-overlay');
    if (promptEl) {
      if (typeof promptEl._confirmCancel === 'function') promptEl._confirmCancel();
      else promptEl.remove();
      pushCurrentHistoryState(false);
      return;
    }

    const memoEdEl = document.getElementById('memo-editor-overlay');
    if (memoEdEl) {
      if (typeof memoEdEl._memoEditorCancel === 'function') memoEdEl._memoEditorCancel();
      else memoEdEl.remove();
      pushCurrentHistoryState(false);
      return;
    }

    const pushGuideEl = document.getElementById('push-guide-modal');
    if (pushGuideEl) {
      if (typeof closePushGuideModal === 'function') closePushGuideModal({ withCooldown: true });
      else pushGuideEl.remove();
      pushCurrentHistoryState(false);
      return;
    }

    const notifPanel = document.getElementById('notif-panel');
    if (notifPanel) {
      if (typeof closeNotifPanel === 'function') closeNotifPanel();
      else notifPanel.remove();
      pushCurrentHistoryState(false);
      return;
    }

    const modalOverlay = document.getElementById('modal-overlay');
    if (modalOverlay && !modalOverlay.classList.contains('hidden')) {
      if (!ui.modalLockClose && typeof closeModal === 'function') closeModal();
      pushCurrentHistoryState(false);
      return;
    }

    const drawerOverlay = document.getElementById('drawer-overlay');
    if (drawerOverlay && !drawerOverlay.classList.contains('hidden')) {
      closeDrawer();
      pushCurrentHistoryState(false);
      return;
    }

    const st = e.state;
    if (st && st.choirlog && !st.guard && st.tab) {
      if (!(await canLeaveCurrentView(st.tab))) {
        pushCurrentHistoryState(false);
        return;
      }
      const nextTab = (st.tab === 'dayScheduleBuilder' && typeof window.hasActiveDayScheduleBuilderSession === 'function' && !window.hasActiveDayScheduleBuilderSession())
        ? 'events'
        : st.tab;
      _isRestoringHistory = true;
      try {
        ui.tab = nextTab;
        if (nextTab === 'diary' && st.diarySubTab) ui.diarySubTab = st.diarySubTab;
        if (nextTab === 'today' && st.todaySubTab) ui.todaySubTab = st.todaySubTab;
        if (nextTab === 'createExercise' && st.createExerciseSubTab) ui.createExerciseSubTab = st.createExerciseSubTab;
        if (nextTab === 'muse' && st.museSubTab && typeof MUSE === 'object' && MUSE) MUSE.subTab = st.museSubTab;
        if (nextTab === 'tasks' && typeof TK === 'object' && TK) {
          if (st.tasksView) TK.view = st.tasksView;
          TK.msId = st.tasksMsId || '';
        }
        if (nextTab === 'adminTasks' && st.adminTaskTab) ui.adminTaskTab = st.adminTaskTab;
        if (nextTab === 'songs' && st.songDetailTab) ui.songDetailTab = st.songDetailTab;
        if (nextTab === 'accounting' && st.accountingSubTab && typeof ACC_STATE === 'object' && ACC_STATE) ACC_STATE.subTab = st.accountingSubTab;
        if (nextTab === 'advisorDocs' && st.advisorDocsSubTab && typeof ADV_STATE === 'object' && ADV_STATE) ADV_STATE.subTab = st.advisorDocsSubTab;
        _lastHistoryKey = getHistoryViewKey();
        if (nextTab !== st.tab) pushCurrentHistoryState(true);
        renderView();
        window.scrollTo({ top: 0, behavior: 'auto' });
      } finally {
        _isRestoringHistory = false;
      }
      return;
    }

    if ((ui.tab || 'today') !== 'today') {
      if (!(await canLeaveCurrentView('today'))) {
        pushCurrentHistoryState(false);
        return;
      }
      _isRestoringHistory = true;
      try {
        ui.tab = 'today';
        renderView();
        window.scrollTo({ top: 0, behavior: 'auto' });
      } finally {
        _isRestoringHistory = false;
      }
      pushCurrentHistoryState(false);
    } else {
      pushCurrentHistoryState(false);
      if (typeof showToast === 'function') {
        showToast('🏠 ホーム画面です（終了する場合はタブを閉じてください）', 'info');
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 1. 画面ビュー切替ルーター（エラー境界付き・各画面は js/*.js の ChoirViews に登録）
// ----------------------------------------------------------------------------
function renderView() {
  // Muse画面から離れたら発行直後の平文トークンをメモリから即破棄
  if (ui.tab !== 'muse' && typeof MUSE === 'object' && MUSE && MUSE.newTokenPlain) {
    MUSE.newTokenPlain = null;
  }

  // 権限のない運営専用タブが残っていた場合は安全にトップ画面へ戻す
  if (
    (ui.tab === 'manageEvents' && !canManageEvents()) ||
    (ui.tab === 'dayScheduleBuilder' && !canManageEvents()) ||
    (ui.tab === 'createPlan' && !canEditPlan()) ||
    (ui.tab === 'createExercise' && !canEditExercise()) ||
    (ui.tab === 'createPart' && !canEditPartPlan()) ||
    (ui.tab === 'annualPlan' && !isAdvisor()) ||
    (ui.tab === 'muse' && !isAdvisor()) ||
    (ui.tab === 'accounting' && !isAdvisor()) ||
    (ui.tab === 'advisorDocs' && !isAdvisor()) ||
    (ui.tab === 'lecturerRequests' && !(isExternalLecturerProfile() || isAdvisor()))
  ) {
    ui.tab = 'today';
  }

  if (currentUser && profile?.is_approved && typeof needsExternalLecturerSymbolSetup === 'function' && needsExternalLecturerSymbolSetup(profile)) {
    setTimeout(() => {
      if (typeof openMandatoryLecturerSymbolGateModal === 'function') openMandatoryLecturerSymbolGateModal();
    }, 0);
  }

  if (_historyInitialized && !_isRestoringHistory) {
    const nextKey = getHistoryViewKey();
    if (_lastHistoryKey && nextKey !== _lastHistoryKey) {
      pushCurrentHistoryState(false);
    } else if (!_lastHistoryKey) {
      pushCurrentHistoryState(true);
    }
  }

  const hdrDate = document.getElementById('hdr-date');
  const hdrDesktopDate = document.getElementById('hdr-desktop-date');
  const hdrProf = document.getElementById('hdr-profile-btn');
  const hdrTitle = document.getElementById('hdr-title');

  if (hdrDate) hdrDate.textContent = formatTodayHeader();
  if (hdrDesktopDate) hdrDesktopDate.textContent = `📅 ${formatJPDate(getTodayISO())}`;
  const roleIcon = typeof getRoleIcon === 'function' ? getRoleIcon(profile?.role) : (isAdvisor() ? '🏫' : '👤');
  if (hdrProf) hdrProf.textContent = `${roleIcon} ${profile?.nickname || '氏名・役職設定'}`;

  const extView = (window.ChoirViews && window.ChoirViews[ui.tab]) || null;
  const viewTitle = extView
    ? (typeof extView.getTitle === 'function' ? extView.getTitle() : extView.title)
    : '';
  if (hdrTitle) hdrTitle.textContent = viewTitle || 'ChoirLog';

  document.querySelectorAll('.nav-btn').forEach(btn => {
    const active = btn.dataset.nav === ui.tab;
    btn.className = `nav-btn min-h-[44px] flex flex-col items-center justify-center py-1 rounded-xl text-[10px] sm:text-xs font-extrabold ${active ? 'text-indigo-700 bg-indigo-50/70' : 'text-slate-600'}`;
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  renderDesktopSidebar();
  if (typeof window.updateFloatingRecBar === 'function') {
    window.updateFloatingRecBar();
  }

  const root = document.getElementById('main-root');
  if (!root) return;

  if (!extView || typeof extView.render !== 'function') {
    const loadingTab = ui.tab;
    root.innerHTML = renderMainSkeletonHTML('画面モジュールを読み込んでいます…');
    ensureTabScriptsLoaded(loadingTab)
      .then(() => {
        if (ui.tab !== loadingTab) return;
        const loadedView = (window.ChoirViews && window.ChoirViews[loadingTab]) || null;
        if (loadedView && typeof loadedView.render === 'function') {
          renderView();
        } else {
          root.innerHTML = '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">画面を準備できませんでした。再読み込みしてください。</div>';
        }
      })
      .catch(err => {
        if (ui.tab !== loadingTab) return;
        root.innerHTML = `
          <div class="p-5 rounded-3xl bg-amber-50 border border-amber-200 space-y-2.5 text-center">
            <p class="text-xs font-extrabold text-amber-950">📡 画面の読み込みに失敗しました（通信状況を確認してください）</p>
            <p class="text-[11px] text-amber-800">${esc(err?.message || '')}</p>
            <button type="button" id="lazy-tab-retry-btn" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">🔄 再試行する</button>
          </div>
        `;
        document.getElementById('lazy-tab-retry-btn')?.addEventListener('click', () => renderView());
      });
    return;
  }

  try {
    const miniTutHtml = typeof renderPageMiniTutorialHTML === 'function'
      ? renderPageMiniTutorialHTML(ui.tab)
      : '';
    root.innerHTML = miniTutHtml + extView.render();
    bindViewEvents();
    if (typeof extView.bind === 'function') extView.bind();
    if (typeof ensureTabDataLoaded === 'function' && currentUser && profile?.is_approved) {
      const targetTab = ui.tab;
      ensureTabDataLoaded(targetTab).then(loaded => {
        if (!loaded) return;
        if (ui.tab === targetTab && (typeof isSafeForAutoRender !== 'function' || isSafeForAutoRender())) {
          renderView();
        } else {
          ui.pendingBackgroundRender = true;
        }
      }).catch(err => {
        console.warn('[ChoirLog lazy tab data load failed]', targetTab, err);
      });
    }
  } catch (err) {
    console.error('[ChoirLog renderView error]', err);
    root.innerHTML = `
      <div class="p-5 rounded-3xl bg-rose-50 border border-rose-200 space-y-3">
        <p class="text-xs font-extrabold text-rose-900">⚠️ 画面の表示中にエラーが発生しました（${esc(ui.tab)}）</p>
        <pre class="p-2.5 rounded-xl bg-white border border-rose-200 text-[11px] text-rose-700 whitespace-pre-wrap break-all">${esc(err?.message || String(err))}</pre>
        <button type="button" id="err-recover-btn" class="w-full py-2.5 rounded-2xl bg-navy-900 text-white text-xs font-extrabold">🏠 今日の練習計画へ戻る</button>
      </div>
    `;
    document.getElementById('err-recover-btn')?.addEventListener('click', () => {
      ui.tab = 'today';
      renderView();
    });
  }
}

// ----------------------------------------------------------------------------
// 2. 全画面共通のイベントバインド（画面間ジャンプボタン）
// ----------------------------------------------------------------------------
function bindViewEvents() {
  if (typeof bindPageMiniTutorialEvents === 'function') {
    bindPageMiniTutorialEvents(ui.tab);
  }
  document.querySelectorAll('.jump-tab-btn').forEach(btn => btn.addEventListener('click', async () => {
    const nextTab = btn.dataset.jumpTab;
    if (!(await canLeaveCurrentView(nextTab))) return;
    ui.tab = nextTab;
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  document.querySelectorAll('.ev-jump-edit-btn').forEach(btn => {
    if (btn.dataset.evJumpEditBound === '1') return;
    btn.dataset.evJumpEditBound = '1';
    btn.addEventListener('click', async () => {
      const eid = btn.dataset.evJumpEdit;
      if (!eid || !(await canLeaveCurrentView('manageEvents'))) return;
      ui.editingEventId = eid;
      ui.evDraft = null;
      const target = typeof getEventsList === 'function' ? getEventsList().find(ev => ev.id === eid) : null;
      if (target) {
        if (daysUntil(target.date) < 0) ui.showManagePastEvents = true;
        ui.manageEvListTab = (typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(target)) ? 'partial' : 'stage';
      }
      ui.tab = 'manageEvents';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

// ----------------------------------------------------------------------------
// 3. ナビゲーション構成 ＆ 常設デスクトップサイドバー / モバイルドロワー
// ----------------------------------------------------------------------------
function isNavItemActive(it) {
  if (!it.tab) return false;
  if (Array.isArray(it.matchTabs) && it.matchTabs.includes(ui.tab)) return true;
  return Boolean(it.tab === ui.tab && (!it.subTab || (ui.diarySubTab || 'diary') === it.subTab));
}

function getNavMenuGroups() {
  const unrepliedAdvCount = isAdvisor()
    ? (db.advisorMessages || []).filter(m => !m.reply).length
    : 0;
  const todayAbsCount = (typeof getAbsencesByDate === 'function')
    ? getAbsencesByDate(getTodayISO()).length
    : 0;
  const myUid = currentUser?.id || '';
  const sidebarTaskCutoffISO = (() => {
    const todayISO = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    if (typeof addMonthsClampedISO === 'function') {
      return addMonthsClampedISO(todayISO, 1);
    }
    const p = todayISO.split('-').map(Number);
    if (p.length !== 3) return '';
    const lastDay = new Date(Date.UTC(p[0], p[1] + 1, 0)).getUTCDate();
    return new Date(Date.UTC(p[0], p[1], Math.min(p[2], lastDay))).toISOString().slice(0, 10);
  })();
  const isDueSoon = (d) => !sidebarTaskCutoffISO || !d || String(d).slice(0, 10) <= sidebarTaskCutoffISO;
  const myOpenAdminTaskCount = (typeof window.countAdminTaskUnits === 'function')
    ? window.countAdminTaskUnits(db.adminTasks || [], { mode: 'mine', uid: myUid, withinMonths: 1 })
    : (db.adminTasks || []).reduce((acc, t) => {
        if (!t || t.status !== 'open') return acc;
        const assignees = Array.isArray(t.assignee_ids) ? t.assignee_ids : [];
        const subs = Array.isArray(t.subtasks) ? t.subtasks : [];
        if (subs.length > 0) {
          const myUndone = subs.filter(s => {
            if (!s || s.done) return false;
            if (!isDueSoon(s.due_date || t.due_date)) return false;
            const sIds = Array.isArray(s.assignee_ids) ? s.assignee_ids : (s.assignee_id ? [s.assignee_id] : []);
            return sIds.includes(myUid);
          }).length;
          if (myUndone > 0) return acc + myUndone;
          if (!Boolean(t.has_undone_advisor_subtasks && !isAdvisor()) && assignees.includes(myUid) && subs.every(s => s && s.done) && isDueSoon(t.due_date)) return acc + 1;
          return acc;
        }
        return (assignees.includes(myUid) && isDueSoon(t.due_date)) ? acc + 1 : acc;
      }, 0);
  const pastStageCount = (typeof getEventsList === 'function')
    ? getEventsList().filter(ev => ev?.date && !(typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev)) && daysUntil(ev.date) < 0).length
    : 0;
  const pendingAiTaskCount = isAdvisor()
    ? (db.tasks || []).filter(t => t && t.review_status === 'pending_review').length
    : 0;
  const pendingLecReqCount = isAdvisor()
    ? (db.lecturerVisitRequests || []).filter(r => r && r.status === 'pending').length
    : 0;
  const isExtLec = typeof isExternalLecturerProfile === 'function' && isExternalLecturerProfile();
  const gcalAttentionCount = isAdvisor()
    ? (db.calendarSyncItems || []).filter(
        it => it && (it.sync_state === 'updated' || it.sync_state === 'calendar_deleted')
      ).length
    : 0;
  const gcalConfigured = Boolean(db.googleSyncConfig && db.googleSyncConfig.bridgeConfigured);
  const canEditAnnual = isAdvisor();

  const canEditIg = typeof canEditInstagramLink === 'function' && canEditInstagramLink();
  const canAnyCreate = Boolean(canEditPlan() || canEditExercise() || canEditPartPlan() || canManageEvents());
  const canAnyAppSettings = Boolean(canEditIg || isAdvisor() || canEditAnnual);

  return [
    {
      id: 'daily',
      label: '🎵 練習・本番',
      defaultCollapsed: false,
      items: [
        ...(isExtLec ? [{ tab: 'lecturerRequests', label: '🎓 来校日の申請・履歴' }] : []),
        { tab: 'today', label: '🏠 今日の練習計画' },
        { tab: 'record', label: '✏️ つぶやく・録音' },
        { tab: 'voices', label: '💭 みんなのつぶやき' },
        { tab: 'diary', label: '📖 練習日誌・検索' },
        { tab: 'songs', label: '🎼 曲・マイルストーン' },
        { tab: 'events', matchTabs: ['events', 'stageHistory', 'manageEvents'], label: '🎤 本番・ステージ履歴' },
        ...(isAdvisor() ? [{ tab: 'annualPlan', label: '📆 年間指導計画', badge: gcalAttentionCount ? `確認${gcalAttentionCount}` : '', badgeTone: 'amber' }] : [])
      ]
    },
    {
      id: 'tasksContact',
      label: '📋 タスク・連絡',
      defaultCollapsed: false,
      items: [
        { tab: 'tasks', label: '✅ 課題整理', badge: pendingAiTaskCount ? `承認待${pendingAiTaskCount}` : '', badgeTone: 'amber' },
        { tab: 'adminTasks', label: '📋 事務タスク', badge: myOpenAdminTaskCount ? `1か月内${myOpenAdminTaskCount}` : '', badgeTone: 'amber' },
        { tab: 'absence', label: '🗓️ 欠席・遅刻連絡', badge: todayAbsCount ? `今日${todayAbsCount}` : '' },
        { tab: 'advisorBox', label: isAdvisor() ? '💬 顧問BOX' : '💬 顧問へ相談', badge: unrepliedAdvCount ? `未返信${unrepliedAdvCount}` : '', badgeTone: 'amber' }
      ]
    },
    {
      id: 'archive',
      label: '🗄️ 書庫・会場',
      defaultCollapsed: true,
      items: [
        { tab: 'repertoire', label: '🗄️ 楽曲データベース' },
        { tab: 'library', label: '📚 発声・参考資料' },
        { tab: 'venues', label: '📍 会場データベース' }
      ]
    },
    {
      id: 'create',
      label: '📝 予定・メニュー作成',
      defaultCollapsed: true,
      hidden: !canAnyCreate,
      items: [
        ...(canEditPlan() ? [{ tab: 'createPlan', label: '📝 練習予定を作る' }] : []),
        ...(canEditExercise() ? [{ tab: 'createExercise', label: '🤸 発声メニューを作る' }] : []),
        ...(canEditPartPlan() ? [{ tab: 'createPart', label: '🎵 パート練習を作る' }] : []),
        ...(canManageEvents() ? [{ tab: 'manageEvents', label: '🎤 本番予定を作る・編集' }] : [])
      ]
    },
    {
      id: 'members',
      label: '👥 部員管理',
      defaultCollapsed: true,
      items: [
        ...(canManageMemberRoles() ? [{ action: 'roster', label: '👥 部員名簿・役職・引退' }] : []),
        { action: 'profile', label: '👤 自分のプロフィール' }
      ]
    },
    {
      id: 'advisorOps',
      label: '💼 会計・顧問事務',
      defaultCollapsed: true,
      hidden: !isAdvisor(),
      items: [
        ...(isAdvisor() ? [{ tab: 'accounting', label: '🔒 会計管理' }] : []),
        ...(isAdvisor() ? [{ tab: 'advisorDocs', label: '🔒 顧問事務・文書', badge: pendingLecReqCount ? `申請${pendingLecReqCount}` : '', badgeTone: 'amber' }] : [])
      ]
    },
    {
      id: 'settings',
      label: '⚙️ アプリ設定',
      defaultCollapsed: true,
      hidden: !canAnyAppSettings,
      items: [
        ...(isAdvisor() ? [{ action: 'passcodes', label: '🔑 合言葉・パスコード' }] : []),
        ...(canEditAnnual ? [{ action: 'googleSync', label: '📅 Classroom・カレンダー連携', badge: gcalConfigured ? 'ON' : '未設定', badgeTone: gcalConfigured ? 'indigo' : 'amber' }] : []),
        ...(isAdvisor() ? [{ action: 'drive', label: '📁 Drive保存先設定' }] : []),
        ...(canEditIg ? [{ action: 'instagramSetting', label: '📷 Instagramリンク設定', badge: db.instagramUrl ? '設定済' : '未設定', badgeTone: db.instagramUrl ? 'indigo' : 'amber' }] : []),
        ...(isAdvisor() ? [{ tab: 'muse', label: '🤖 Muse 連携・レビュー' }] : [])
      ]
    }
  ].filter(g => !g.hidden && g.items.length > 0);
}

function getNavUtilityItems() {
  const canEditIg = typeof canEditInstagramLink === 'function' && canEditInstagramLink();
  return [
    ...(db.instagramUrl || canEditIg
      ? [{ action: 'instagram', label: '📷 Instagram ↗', badge: db.instagramUrl ? '' : '未設定', badgeTone: 'amber' }]
      : []),
    { action: 'tutorial', label: '📖 使い方ガイド' }
  ];
}

function getGroupCollapsedSummary(group) {
  const alertItem = (group.items || []).find(it => it.badge && (!it.badgeTone || it.badgeTone === 'amber'));
  if (!alertItem) return null;
  const count = (group.items || []).filter(it => it.badge && (!it.badgeTone || it.badgeTone === 'amber')).length;
  return {
    text: count > 1 ? `${alertItem.badge} 他` : alertItem.badge,
    tone: alertItem.badgeTone || 'rose'
  };
}

async function handleNavMenuAction(tab, subTab, action) {
  if (tab) {
    if (!(await canLeaveCurrentView(tab))) return;
    if (subTab) ui.diarySubTab = subTab;
    ui.tab = tab;
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (action === 'drive') {
    openDriveSettingModal();
  } else if (action === 'passcodes') {
    openPasscodeSettingModal();
  } else if (action === 'roster') {
    openMemberRosterModal();
  } else if (action === 'profile') {
    openProfileModal();
  } else if (action === 'tutorial') {
    if (typeof openTutorialModal === 'function') openTutorialModal();
  } else if (action === 'instagram') {
    const safeIgUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(db.instagramUrl) : '';
    if (safeIgUrl) {
      window.open(safeIgUrl, '_blank', 'noopener,noreferrer');
    } else if (typeof canEditInstagramLink === 'function' && canEditInstagramLink()) {
      openInstagramSettingModal();
    } else {
      showToast('Instagramリンクはまだ設定されていません', 'info');
    }
  } else if (action === 'instagramSetting') {
    openInstagramSettingModal();
  } else if (action === 'googleSync') {
    if (!isAdvisor()) {
      showToast('Classroom・カレンダー連携設定は顧問専用です', 'warn');
      return;
    }
    ensureScriptsLoaded(TAB_SCRIPT_DEPS.annualPlan).then(() => {
      if (typeof openGoogleSyncSettingModal === 'function') openGoogleSyncSettingModal();
    }).catch(err => showToast(err?.message || '連携画面の読み込みに失敗しました', 'error'));
  }
}

function navigate(tab, subTab = '') {
  return handleNavMenuAction(tab, subTab, '');
}
if (typeof window !== 'undefined') {
  window.navigate = navigate;
}

function renderDesktopSidebar() {
  const aside = document.getElementById('desktop-sidebar');
  if (!aside) return;
  const groups = getNavMenuGroups();
  const utilItems = getNavUtilityItems();
  const activeGroup = groups.find(g => g.items.some(isNavItemActive));
  const activeGroupId = activeGroup ? activeGroup.id : '';
  const navTabKey = `${ui.tab || ''}:${ui.diarySubTab || 'diary'}`;
  const tabChanged = Boolean(ui._lastDeskNavTab && ui._lastDeskNavTab !== navTabKey);
  const openGroupId = resolveAccordionNavGroupId(groups, ui.deskOpenGroupId, activeGroupId, tabChanged);
  ui.deskOpenGroupId = openGroupId;
  ui._lastDeskNavTab = navTabKey;
  const roleLabel = typeof getFullRoleLabel === 'function' ? getFullRoleLabel(profile) : getRoleLabel(profile?.role);
  const subMeta = (!isNonSingingStaffProfile() && (profile?.cohort || profile?.part))
    ? [profile.cohort ? `${profile.cohort}期生` : '', profile.part || ''].filter(Boolean).join('・')
    : '';

  const sidebarBodyHtml = `
    <div class="p-4 border-b border-white/10 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-lg shadow">🎼</span>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="text-sm font-extrabold tracking-tight text-white">ChoirLog</span>
            <span id="desk-sync" class="text-xs font-bold text-emerald-300">__SYNC_ICON__</span>
          </div>
          <p class="text-[11px] font-bold text-slate-400 truncate">合唱部 練習・運営アプリ</p>
        </div>
      </div>
    </div>

    <div id="desk-sidebar-scroll" class="flex-1 overflow-y-auto px-2.5 py-3 space-y-2 no-scrollbar">
      ${groups.map(g => {
        const hasActive = g.items.some(isNavItemActive);
        const collapsed = g.id !== openGroupId;
        const sumBadge = collapsed ? getGroupCollapsedSummary(g) : null;
        return `
          <div class="rounded-2xl bg-white/[0.03] border ${hasActive && collapsed ? 'border-indigo-500/50' : 'border-white/10'} p-1.5">
            <button type="button" data-desk-grp="${esc(g.id)}" aria-expanded="${!collapsed}"
              class="desk-grp-btn w-full px-2 py-1.5 rounded-xl flex items-center justify-between gap-1.5 text-[11px] font-extrabold text-slate-300 hover:text-white hover:bg-white/5 tracking-wide transition">
              <span class="truncate">${esc(g.label)}</span>
              <span class="flex items-center gap-1.5 shrink-0">
                ${sumBadge ? `<span class="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold ${sumBadge.tone === 'amber' ? 'bg-amber-400 text-navy-950' : 'bg-rose-500 text-white'}">${esc(sumBadge.text)}</span>` : ''}
                <span class="text-[10px] text-slate-400">${collapsed ? '▶' : '▼'}</span>
              </span>
            </button>
            ${collapsed ? '' : `
              <div class="mt-1 space-y-0.5">
                ${g.items.map(it => {
                  const active = isNavItemActive(it);
                  const badgeCls = it.badgeTone === 'amber'
                    ? 'bg-amber-400 text-navy-950'
                    : (it.badgeTone === 'indigo' ? 'bg-indigo-500/30 text-indigo-200 border border-indigo-400/30' : 'bg-rose-500 text-white');
                  return `
                    <button type="button" ${it.tab ? `data-stab="${it.tab}"` : `data-sact="${it.action}"`} ${it.subTab ? `data-ssub="${it.subTab}"` : ''}
                      class="sitem-btn w-full px-2.5 py-2 rounded-xl text-left text-[12.5px] font-extrabold flex items-center justify-between gap-2 transition ${active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}">
                      <span class="truncate">${esc(it.label)}</span>
                      ${it.badge ? `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${badgeCls}">${esc(it.badge)}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        `;
      }).join('')}
      ${utilItems.length ? `
        <div class="pt-1 grid ${utilItems.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">
          ${utilItems.map(it => `
            <button type="button" data-sact="${esc(it.action)}"
              class="sitem-btn px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-extrabold text-slate-300 hover:text-white flex items-center justify-center gap-1 transition truncate">
              <span class="truncate">${esc(it.label)}</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
    </div>

    <div class="p-3 border-t border-white/10 bg-navy-900/70 space-y-2">
      <button type="button" id="desk-profile-btn" class="w-full p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left flex items-center justify-between gap-2 transition">
        <div class="min-w-0">
          <p class="text-xs font-extrabold text-white truncate">${esc(profile?.nickname || '部員')}</p>
          <p class="text-[11px] font-bold text-indigo-300 truncate">${esc(roleLabel)}${subMeta ? `（${esc(subMeta)}）` : ''}</p>
          <p class="text-[10px] text-slate-400 mt-0.5">✏️ 氏名・役職・PW変更</p>
        </div>
        <span class="text-xs text-slate-400 shrink-0">⚙️</span>
      </button>
      <button type="button" id="desk-logout-btn" class="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-rose-200 text-xs font-extrabold transition">
        🚪 ログアウト
      </button>
    </div>
  `;

  if (ui._lastSidebarSig === sidebarBodyHtml && aside.childElementCount > 0) {
    const deskSync = document.getElementById('desk-sync');
    if (deskSync) deskSync.textContent = ui.syncStatusIcon || '⚡';
    return;
  }
  const prevScrollTop = aside.querySelector('#desk-sidebar-scroll')?.scrollTop || 0;
  ui._lastSidebarSig = sidebarBodyHtml;
  aside.innerHTML = sidebarBodyHtml.replace('__SYNC_ICON__', esc(ui.syncStatusIcon || '⚡'));
  const nextScrollEl = aside.querySelector('#desk-sidebar-scroll');
  if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;

  aside.querySelectorAll('.desk-grp-btn').forEach(b => b.addEventListener('click', () => {
    const gid = b.dataset.deskGrp || '';
    ui.deskOpenGroupId = toggleAccordionNavGroupId(ui.deskOpenGroupId, gid);
    ui._lastSidebarSig = '';
    renderDesktopSidebar();
    if (typeof window.updateFloatingRecBar === 'function') {
      window.updateFloatingRecBar();
    }
  }));
  aside.querySelectorAll('.sitem-btn').forEach(b => b.addEventListener('click', () => {
    handleNavMenuAction(b.dataset.stab || '', b.dataset.ssub || '', b.dataset.sact || '');
  }));
  aside.querySelector('#desk-profile-btn')?.addEventListener('click', openProfileModal);
  aside.querySelector('#desk-logout-btn')?.addEventListener('click', () => {
    performAppLogout();
  });
}

function openDrawer() {
  const overlay = document.getElementById('drawer-overlay');
  const body = document.getElementById('drawer-body');
  const userInfo = document.getElementById('drawer-user-info');
  if (!overlay || !body) return;

  if (userInfo) {
    const rLbl = typeof getFullRoleLabel === 'function' ? getFullRoleLabel(profile) : getRoleLabel(profile?.role);
    userInfo.textContent = `${profile?.nickname || '部員'}（${rLbl}）`;
  }

  const groups = getNavMenuGroups();
  const utilItems = getNavUtilityItems();
  const initActiveGroup = groups.find(g => g.items.some(isNavItemActive));
  const activeGroupId = initActiveGroup ? initActiveGroup.id : '';
  ui.drawerOpenGroupId = resolveAccordionNavGroupId(groups, null, activeGroupId, false);

  const drawGroups = () => {
    const prevScrollTop = body.scrollTop || 0;
    const openGroupId = resolveAccordionNavGroupId(groups, ui.drawerOpenGroupId, activeGroupId, false);
    ui.drawerOpenGroupId = openGroupId;
    body.innerHTML = `
      ${groups.map(g => {
        const hasActive = g.items.some(isNavItemActive);
        const collapsed = g.id !== openGroupId;
        const sumBadge = collapsed ? getGroupCollapsedSummary(g) : null;
        return `
          <div class="rounded-2xl border ${hasActive && collapsed ? 'border-indigo-400' : 'border-slate-200'} overflow-hidden bg-slate-50/70">
            <button type="button" data-dgrp="${esc(g.id)}" aria-expanded="${!collapsed}" class="dgrp-btn w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-extrabold text-slate-800 bg-white">
              <span class="truncate">${esc(g.label)}</span>
              <span class="flex items-center gap-1.5 shrink-0">
                ${sumBadge ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${sumBadge.tone === 'amber' ? 'bg-amber-400 text-navy-950' : 'bg-rose-600 text-white'}">${esc(sumBadge.text)}</span>` : ''}
                <span class="text-[10px] text-slate-500">${collapsed ? '▼' : '▲'}</span>
              </span>
            </button>
            ${collapsed ? '' : `
              <div class="p-1.5 space-y-1">
                ${g.items.map(it => {
                  const active = isNavItemActive(it);
                  const badgeCls = it.badgeTone === 'amber'
                    ? 'bg-amber-400 text-navy-950'
                    : (it.badgeTone === 'indigo'
                        ? (active ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800')
                        : (active ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-800'));
                  return `
                    <button type="button" ${it.tab ? `data-dtab="${esc(it.tab)}"` : `data-dact="${esc(it.action)}"`} ${it.subTab ? `data-dsub="${esc(it.subTab)}"` : ''}
                      class="ditem-btn w-full px-3 py-2 rounded-xl text-left text-xs font-extrabold flex items-center justify-between gap-2 ${active ? 'bg-indigo-600 text-white' : 'hover:bg-white text-slate-700'}">
                      <span class="truncate">${esc(it.label)}</span>
                      ${it.badge ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${badgeCls}">${esc(it.badge)}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        `;
      }).join('')}
      ${utilItems.length ? `
        <div class="pt-1 grid ${utilItems.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">
          ${utilItems.map(it => `
            <button type="button" data-dact="${esc(it.action)}"
              class="ditem-btn px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-[11px] font-extrabold text-slate-700 flex items-center justify-center gap-1 truncate">
              <span class="truncate">${esc(it.label)}</span>
            </button>
          `).join('')}
        </div>
      ` : ''}
    `;
    body.scrollTop = prevScrollTop;

    body.querySelectorAll('.dgrp-btn').forEach(b => b.addEventListener('click', () => {
      const gid = b.dataset.dgrp || '';
      ui.drawerOpenGroupId = toggleAccordionNavGroupId(ui.drawerOpenGroupId, gid);
      drawGroups();
    }));
    body.querySelectorAll('.ditem-btn').forEach(b => b.addEventListener('click', () => {
      closeDrawer();
      handleNavMenuAction(b.dataset.dtab || '', b.dataset.dsub || '', b.dataset.dact || '');
    }));
  };

  drawGroups();
  ui._drawerLastFocusedEl = document.activeElement || null;
  overlay.classList.remove('hidden');
  document.getElementById('menu-open-btn')?.setAttribute('aria-expanded', 'true');
  if (typeof ensureModalA11yKeyListener === 'function') ensureModalA11yKeyListener();
  if (typeof lockBodyScroll === 'function') lockBodyScroll('drawer');
  requestAnimationFrame(() => {
    const target = overlay.querySelector('#drawer-close-btn') || overlay.querySelector('aside');
    if (target) { try { target.focus({ preventScroll: true }); } catch (_) {} }
  });
}

function closeDrawer() {
  const overlay = document.getElementById('drawer-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  overlay.classList.add('hidden');
  document.getElementById('menu-open-btn')?.setAttribute('aria-expanded', 'false');
  if (typeof unlockBodyScroll === 'function') unlockBodyScroll('drawer');
  const prev = ui._drawerLastFocusedEl;
  ui._drawerLastFocusedEl = null;
  if (prev && prev.isConnected && typeof prev.focus === 'function') {
    try { prev.focus({ preventScroll: true }); } catch (_) {}
  }
}

// ----------------------------------------------------------------------------
// 4. プロフィール・パスワード変更・期生管理モーダル ＆ Drive設定モーダル
// ----------------------------------------------------------------------------
function openProfileModal() {
  const emailText = currentUser?.email || '未取得';
  const cohortList = [...new Set([...(db.cohorts || [7, 8, 9, 10]), ...(profile?.cohort ? [Number(profile.cohort)] : [])])].sort((a, b) => a - b);
  const resettableMembers = [...(db.members || [])]
    .filter(m => m.role !== 'advisor' && !m.is_placeholder)
    .sort((a, b) => ((Number(a.cohort) || 999) - (Number(b.cohort) || 999)) || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja'));
  const isFixedStaffRole = profile?.role === 'advisor' || profile?.role === 'trainer';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">👤 氏名（登録名）・役職・アカウント設定</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <!-- ログイン中アカウント情報 -->
      <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[10px] font-bold text-slate-500">ログイン中のアカウント</p>
          <p class="text-xs font-extrabold text-slate-700 truncate">${esc(emailText)}</p>
        </div>
        <span class="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold shrink-0">
          ${esc(typeof getFullRoleLabel === 'function' ? getFullRoleLabel(profile) : getRoleLabel(profile?.role))}
        </span>
      </div>

      <!-- 基本プロフィール編集（実名への変更・代交代時の役職変更） -->
      <form id="prof-edit-form" class="space-y-2.5">
        <div>
          <label for="pe-nick" class="block text-[10px] font-extrabold text-slate-700 mb-1">氏名（実名フルネーム・後からいつでも変更可）*</label>
          <input id="pe-nick" type="text" required maxlength="24" value="${esc(profile?.nickname || '')}"
            placeholder="例：山田 花子"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-bold">
          <p class="mt-1 text-[10px] text-slate-500">※顧問・指導者が把握しやすいよう、本名のフルネームにしてください。</p>
        </div>
        ${!isFixedStaffRole ? `
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label for="pe-part" class="block text-[10px] font-extrabold text-slate-600 mb-1">基本パート</label>
              <select id="pe-part" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="" ${!profile?.part ? 'selected' : ''}>未設定</option>
                ${PARTS.map(pt => `<option value="${esc(pt)}" ${profile?.part === pt ? 'selected' : ''}>${esc(pt)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="pe-cohort" class="block text-[10px] font-extrabold text-slate-600 mb-1">期生</label>
              <select id="pe-cohort" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                ${(isAdvisor() || !profile?.cohort) ? `<option value="" ${!profile?.cohort ? 'selected' : ''}>外部・期生なし</option>` : ''}
                ${cohortList.map(c => `<option value="${esc(String(c))}" ${Number(profile?.cohort) === Number(c) ? 'selected' : ''}>${esc(String(c))}期生</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label for="pe-class-no" class="block text-[10px] font-extrabold text-slate-600 mb-1">組（進級時に更新）</label>
              <input id="pe-class-no" type="number" inputmode="numeric" min="1" max="20" value="${esc(profile?.class_no ?? '')}" placeholder="例：1" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label for="pe-seat-no" class="block text-[10px] font-extrabold text-slate-600 mb-1">出席番号</label>
              <input id="pe-seat-no" type="number" inputmode="numeric" min="1" max="60" value="${esc(profile?.seat_no ?? '')}" placeholder="例：12" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>
          <div class="p-2.5 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-1">
            <label for="pe-role" class="block text-[10px] font-extrabold text-indigo-950">🔄 役職・係</label>
            ${canManageMemberRoles() ? `
              <select id="pe-role" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold text-slate-900">
                <option value="member" ${profile?.role === 'member' ? 'selected' : ''}>🎤 一般部員</option>
                <option value="conductor" ${profile?.role === 'conductor' ? 'selected' : ''}>🎼 学生指揮者</option>
                <option value="partLeader" ${profile?.role === 'partLeader' ? 'selected' : ''}>🎵 パーリー</option>
                <option value="exercise" ${profile?.role === 'exercise' ? 'selected' : ''}>🤸 発声・体操担当</option>
                ${profile?.role === 'accompanist' ? `<option value="accompanist" selected>🎹 伴奏者</option>` : ''}
              </select>
              <p class="text-[10px] text-indigo-800/80">※他メンバーへの役職・部長/副部長・伴奏者の割当は下の「名簿管理」から行えます。</p>
            ` : `
              <select id="pe-role" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold text-slate-900">
                ${profile?.role && profile?.role !== 'member' ? `<option value="${esc(profile.role)}" selected>${esc(getRoleLabel(profile.role))}（現在の担当）</option>` : ''}
                <option value="member" ${(!profile?.role || profile?.role === 'member') ? 'selected' : ''}>🎤 一般部員${profile?.role && profile?.role !== 'member' ? '（役職を退任する）' : ''}</option>
              </select>
              <p class="text-[10px] text-indigo-800/80">※幹部・係の新規任命は、顧問・部長・副部長・学生指揮者が「名簿管理」から設定します。</p>
            `}
          </div>
        ` : ''}
        <div>
          <span class="block text-[10px] font-extrabold text-slate-600 mb-1">🎂 誕生日（月・日のみ／任意・ホームでお祝い表示）</span>
          <div class="grid grid-cols-2 gap-2">
            <select id="pe-birth-month" aria-label="誕生月" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="">月（未設定）</option>
              ${Array.from({ length: 12 }, (_, i) => i + 1).map(m => `<option value="${m}" ${Number(profile?.birth_month) === m ? 'selected' : ''}>${m}月</option>`).join('')}
            </select>
            <select id="pe-birth-day" aria-label="誕生日" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <option value="">日（未設定）</option>
              ${Array.from({ length: 31 }, (_, i) => i + 1).map(d => `<option value="${d}" ${Number(profile?.birth_day) === d ? 'selected' : ''}>${d}日</option>`).join('')}
            </select>
          </div>
        </div>
        ${(isFixedStaffRole || profile?.role === 'accompanist') ? `
          <div>
            <label for="pe-cal-mark" class="block text-[10px] font-extrabold text-slate-600 mb-1">📅 カレンダー表示記号（任意・講師来校の自動連携用）</label>
            <input id="pe-cal-mark" type="text" maxlength="16" value="${esc(profile?.calendar_mark || '')}" placeholder="例：☘ / 🐉 / ❤ / 🍉" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        ` : ''}
        <button type="submit" id="pe-save-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          💾 氏名・プロフィールの変更を保存する
        </button>
      </form>

      ${canManageMemberRoles() ? `
        <button type="button" id="open-roster-from-prof-btn"
          class="w-full py-2.5 px-3 rounded-2xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-xs font-extrabold flex items-center justify-between gap-2 text-left transition">
          <span class="min-w-0">👥 部員・スタッフ名簿 ＆ 役職・引退管理（代交代）</span>
          <span class="shrink-0 whitespace-nowrap">開く ›</span>
        </button>
      ` : ''}
      ${isAdvisor() ? `
        <button type="button" id="open-passcodes-from-prof-btn"
          class="w-full py-2.5 px-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-xs font-extrabold flex items-center justify-between gap-2 text-left transition">
          <span class="min-w-0">🔑 合言葉・パスコード管理（部員用／スタッフ用／顧問用）</span>
          <span class="shrink-0 whitespace-nowrap">開く ›</span>
        </button>
      ` : ''}

      <!-- パスワード変更（折りたたみ） -->
      <div class="rounded-2xl border border-slate-200 overflow-hidden">
        <button type="button" id="toggle-pw-box-btn"
          class="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-extrabold text-slate-800">
          <span>🔑 ログインパスワードを変更する</span>
          <span id="toggle-pw-arrow" class="text-[10px] text-slate-500">▼</span>
        </button>
        <form id="pw-change-form" class="hidden p-3.5 bg-white border-t border-slate-200 space-y-2.5">
          <div>
            <label for="pw-new1" class="block text-[10px] font-extrabold text-slate-600 mb-1">新しいパスワード（6文字以上）</label>
            <div class="relative">
              <input id="pw-new1" type="password" minlength="6" required autocomplete="new-password" placeholder="新しいパスワードを入力"
                class="w-full pl-3 pr-10 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <button type="button" data-pw-eye="pw-new1" aria-label="新しいパスワード表示切替" aria-pressed="false" class="modal-pw-eye absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-200/70 text-xs">👁️</button>
            </div>
          </div>
          <div>
            <label for="pw-new2" class="block text-[10px] font-extrabold text-slate-600 mb-1">新しいパスワード（確認用）</label>
            <div class="relative">
              <input id="pw-new2" type="password" minlength="6" required autocomplete="new-password" placeholder="もう一度同じパスワードを入力"
                class="w-full pl-3 pr-10 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <button type="button" data-pw-eye="pw-new2" aria-label="確認用パスワード表示切替" aria-pressed="false" class="modal-pw-eye absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-slate-500 hover:bg-slate-200/70 text-xs">👁️</button>
            </div>
          </div>
          <p id="pw-change-msg" class="hidden text-[11px] font-bold p-2 rounded-xl"></p>
          <button type="submit" id="pw-save-btn" class="w-full py-2.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold">
            🔑 パスワードを更新する
          </button>
        </form>
      </div>

      ${isAdvisor() ? `
        <!-- 顧問専用：部員のパスワード再設定（外部メール不要・方法B） -->
        <div class="rounded-2xl border border-amber-200 overflow-hidden">
          <button type="button" id="toggle-member-pw-box-btn"
            class="w-full px-3.5 py-2.5 bg-amber-50/70 hover:bg-amber-50 flex items-center justify-between text-xs font-extrabold text-amber-950">
            <span>🔑 部員のパスワード再設定（顧問専用）</span>
            <span id="toggle-member-pw-arrow" class="text-[10px] text-amber-700">▼</span>
          </button>
          <div id="member-pw-mgr-box" class="hidden p-3.5 bg-white border-t border-amber-200 space-y-2.5">
            <p class="text-[10px] text-slate-600 leading-relaxed">
              パスワードを忘れた部員に<strong>仮パスワード（6文字以上）</strong>を設定します。部員が仮パスワードでログインした後、各自のプロフィール画面から新しいパスワードへ変更してもらってください。
            </p>
            ${resettableMembers.length ? `
              <div>
                <label class="block text-[10px] font-extrabold text-slate-600 mb-1">対象の部員</label>
                <select id="adv-reset-member" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  ${resettableMembers.map(m => `
                    <option value="${esc(m.id)}">${m.cohort ? `${esc(m.cohort)}期 ` : ''}${esc(m.nickname)}（${esc(getRoleLabel(m.role))}）</option>
                  `).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-extrabold text-slate-600 mb-1">新しい仮パスワード（6文字以上）</label>
                <div class="relative">
                  <input id="adv-reset-pw" type="text" minlength="6" placeholder="例：choir1234"
                    class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                </div>
              </div>
              <p id="adv-reset-msg" class="hidden text-[11px] font-bold p-2.5 rounded-xl"></p>
              <button type="button" id="adv-reset-exec-btn" class="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-xs font-extrabold shadow-sm">
                🔑 この仮パスワードに再設定する
              </button>
            ` : '<p class="text-[11px] text-slate-500">まだ登録済みの部員がいません</p>'}
          </div>
        </div>

        <!-- 顧問専用：期生リスト管理（折りたたみ） -->
        <div class="rounded-2xl border border-amber-200 overflow-hidden">
          <button type="button" id="toggle-cohort-box-btn"
            class="w-full px-3.5 py-2.5 bg-amber-50/70 hover:bg-amber-50 flex items-center justify-between text-xs font-extrabold text-amber-950">
            <span>🏫 期生リストの管理（新年度追加用）</span>
            <span id="toggle-cohort-arrow" class="text-[10px] text-amber-700">▼</span>
          </button>
          <div id="cohort-mgr-box" class="hidden p-3.5 bg-white border-t border-amber-200 space-y-2">
            <p class="text-[10px] text-slate-500">部員が選択できる期生をカンマ区切りで設定します（例：7, 8, 9, 10）</p>
            <div class="flex gap-1.5">
              <input id="cohort-csv-in" type="text" value="${esc((db.cohorts || []).join(', '))}"
                class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <button type="button" id="cohort-save-btn" class="px-3 py-2 rounded-xl bg-amber-500 text-navy-950 text-xs font-extrabold shrink-0">保存</button>
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `, root => {
    // 1. 基本プロフィールの保存（自分の氏名・基本パート・期生・役職）
    root.querySelector('#prof-edit-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (!sb || !currentUser) return;
      const nickname = root.querySelector('#pe-nick')?.value.trim() || profile?.nickname || '部員';
      const rawBm = root.querySelector('#pe-birth-month')?.value || '';
      const rawBd = root.querySelector('#pe-birth-day')?.value || '';
      if ((rawBm && !rawBd) || (!rawBm && rawBd)) {
        showToast('誕生日は「月」と「日」を両方選択してください（未設定にする場合は両方空にしてください）', 'warn');
        return;
      }
      if (rawBm && rawBd) {
        const bmN = Number(rawBm);
        const bdN = Number(rawBd);
        const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (!Number.isInteger(bmN) || bmN < 1 || bmN > 12 || !Number.isInteger(bdN) || bdN < 1 || bdN > maxDays[bmN - 1]) {
          showToast(`存在しない日付です（${bmN}月${bdN}日）`, 'warn');
          return;
        }
      }
      const patch = {
        nickname,
        birth_month: rawBm ? Number(rawBm) : null,
        birth_day: rawBd ? Number(rawBd) : null,
        updated_at: new Date().toISOString()
      };
      const calMarkEl = root.querySelector('#pe-cal-mark');
      if (calMarkEl) {
        const markVal = calMarkEl.value.trim();
        if (typeof isExternalLecturerProfile === 'function' && isExternalLecturerProfile(profile) && !markVal) {
          showToast('外部講師の方はカレンダー表示記号が必須です', 'warn');
          return;
        }
        patch.calendar_mark = markVal || null;
      }
      if (!isFixedStaffRole) {
        patch.part = root.querySelector('#pe-part')?.value || '';
        const rawCohort = root.querySelector('#pe-cohort')?.value || '';
        patch.cohort = rawCohort ? (Number(rawCohort) || null) : (isAdvisor() ? null : (profile?.cohort ?? null));
        const rawClassNo = String(root.querySelector('#pe-class-no')?.value ?? '').trim();
        const rawSeatNo = String(root.querySelector('#pe-seat-no')?.value ?? '').trim();
        if ((rawClassNo && !rawSeatNo) || (!rawClassNo && rawSeatNo)) {
          showToast('組と出席番号は両方入力してください（未設定にする場合は両方空にしてください）', 'warn');
          return;
        }
        if (rawClassNo && rawSeatNo) {
          const cN = Number(rawClassNo);
          const sN = Number(rawSeatNo);
          if (!Number.isInteger(cN) || cN < 1 || cN > 20 || !Number.isInteger(sN) || sN < 1 || sN > 60) {
            showToast('組（1〜20）と出席番号（1〜60）を正しく入力してください', 'warn');
            return;
          }
          patch.class_no = cN;
          patch.seat_no = sN;
        } else {
          patch.class_no = null;
          patch.seat_no = null;
        }
        const requestedRole = root.querySelector('#pe-role')?.value || profile?.role || 'member';
        patch.role = canManageMemberRoles()
          ? requestedRole
          : ((requestedRole === 'member' || requestedRole === profile?.role) ? requestedRole : (profile?.role || 'member'));
      }
      const saveBtn = root.querySelector('#pe-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const { data: updatedRows, error } = await sb.from('profiles').update(patch).eq('id', currentUser.id).select('id');
        if (error || !updatedRows?.length) {
          showToast(`保存エラー：${error?.message || '権限がないため変更を反映できませんでした'}`, 'error');
          return;
        }
        if (calMarkEl && typeof isExternalLecturerProfile === 'function' && isExternalLecturerProfile(profile) && patch.calendar_mark) {
          await sb.rpc('save_my_lecturer_calendar_mark', { p_calendar_mark: patch.calendar_mark }).catch(() => {});
        }
        profile = { ...(profile || {}), ...patch };
        if (typeof writeCachedApprovedProfile === 'function') writeCachedApprovedProfile(profile);
        const meInMembers = (db.members || []).find(m => m.id === currentUser.id);
        if (meInMembers) Object.assign(meInMembers, patch);
        closeModal(true);
        renderView();
        showToast('✅ 氏名・役職設定を保存しました！', 'success');
      } catch (err) {
        showToast(`通信エラー：${err?.message || err}`, 'error');
      } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 氏名・プロフィールの変更を保存する'; }
      }
    });

    root.querySelector('#open-roster-from-prof-btn')?.addEventListener('click', () => {
      openMemberRosterModal();
    });
    root.querySelector('#open-passcodes-from-prof-btn')?.addEventListener('click', () => {
      openPasscodeSettingModal();
    });

    // 2. 自分のログインパスワード変更（折りたたみ開閉・👁️表示切替・更新処理）
    const pwForm = root.querySelector('#pw-change-form');
    const pwArrow = root.querySelector('#toggle-pw-arrow');
    root.querySelector('#toggle-pw-box-btn')?.addEventListener('click', () => {
      if (!pwForm) return;
      const isHidden = pwForm.classList.toggle('hidden');
      if (pwArrow) pwArrow.textContent = isHidden ? '▼' : '▲';
    });

    root.querySelectorAll('.modal-pw-eye').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetInput = root.querySelector(`#${btn.dataset.pwEye}`);
        if (!targetInput) return;
        const show = targetInput.type === 'password';
        targetInput.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      });
    });

    const showPwMsg = (text, ok) => {
      const msgEl = root.querySelector('#pw-change-msg');
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = `text-[11px] font-bold p-2.5 rounded-xl border ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'}`;
      msgEl.classList.remove('hidden');
    };

    pwForm?.addEventListener('submit', async e => {
      e.preventDefault();
      if (!sb) return;
      const pw1El = root.querySelector('#pw-new1');
      const pw2El = root.querySelector('#pw-new2');
      const pw1 = pw1El?.value || '';
      const pw2 = pw2El?.value || '';
      if (pw1.length < 6) {
        showPwMsg('新しいパスワードは6文字以上で入力してください', false);
        return;
      }
      if (pw1 !== pw2) {
        showPwMsg('確認用パスワードが一致しません。もう一度入力してください', false);
        return;
      }
      const pwBtn = root.querySelector('#pw-save-btn');
      if (pwBtn) { pwBtn.disabled = true; pwBtn.textContent = '更新中...'; }
      try {
        const { error } = await sb.auth.updateUser({ password: pw1 });
        if (error) {
          showPwMsg(`パスワード変更エラー：${error.message}`, false);
          return;
        }
        if (pw1El) pw1El.value = '';
        if (pw2El) pw2El.value = '';
        showPwMsg('✅ パスワードを更新しました！次回から新しいパスワードでログインできます。', true);
        showToast('🔑 ログインパスワードを変更しました！', 'success');
      } catch (err) {
        showPwMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        if (pwBtn) { pwBtn.disabled = false; pwBtn.textContent = '🔑 パスワードを更新する'; }
      }
    });

    // 3. 顧問専用：部員のパスワード再設定 ＆ 期生リストの更新
    const memberPwBox = root.querySelector('#member-pw-mgr-box');
    const memberPwArrow = root.querySelector('#toggle-member-pw-arrow');
    root.querySelector('#toggle-member-pw-box-btn')?.addEventListener('click', () => {
      if (!memberPwBox) return;
      const isHidden = memberPwBox.classList.toggle('hidden');
      if (memberPwArrow) memberPwArrow.textContent = isHidden ? '▼' : '▲';
    });

    const showResetMsg = (text, ok) => {
      const msgEl = root.querySelector('#adv-reset-msg');
      if (!msgEl) return;
      msgEl.textContent = text;
      msgEl.className = `text-[11px] font-bold p-2.5 rounded-xl border whitespace-pre-wrap break-all ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'}`;
      msgEl.classList.remove('hidden');
    };

    root.querySelector('#adv-reset-exec-btn')?.addEventListener('click', async () => {
      if (!sb) return;
      const targetId = root.querySelector('#adv-reset-member')?.value || '';
      const tempPw = (root.querySelector('#adv-reset-pw')?.value || '').trim();
      if (!targetId) {
        showResetMsg('対象の部員を選択してください', false);
        return;
      }
      if (tempPw.length < 6) {
        showResetMsg('仮パスワードは6文字以上で入力してください', false);
        return;
      }
      const btn = root.querySelector('#adv-reset-exec-btn');
      if (btn) { btn.disabled = true; btn.textContent = '再設定中...'; }
      try {
        const { data, error } = await sb.rpc('advisor_reset_member_password', {
          p_target_user_id: targetId,
          p_new_password: tempPw
        });
        if (error) {
          showResetMsg(`再設定エラー：${error.message}`, false);
        } else if (!data?.ok) {
          showResetMsg(data?.error || '再設定できませんでした', false);
        } else {
          showResetMsg(`✅ ${data.nickname} さんの仮パスワードを「${tempPw}」に再設定しました！口頭または個別連絡でお伝えください。`, true);
          showToast(`🔑 ${data.nickname}さんの仮パスワードを更新しました`, 'success');
        }
      } catch (err) {
        showResetMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🔑 この仮パスワードに再設定する'; }
      }
    });

    const cohortBox = root.querySelector('#cohort-mgr-box');
    const cohortArrow = root.querySelector('#toggle-cohort-arrow');
    root.querySelector('#toggle-cohort-box-btn')?.addEventListener('click', () => {
      if (!cohortBox) return;
      const isHidden = cohortBox.classList.toggle('hidden');
      if (cohortArrow) cohortArrow.textContent = isHidden ? '▼' : '▲';
    });

    root.querySelector('#cohort-save-btn')?.addEventListener('click', async e => {
      if (!sb) { showToast('データベース未接続です', 'error'); return; }
      const btn = e.currentTarget;
      const raw = root.querySelector('#cohort-csv-in')?.value || '';
      const nextCohorts = [...new Set(raw.split(/[,、\s]+/).map(v => parseInt(v, 10)).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
      if (!nextCohorts.length) {
        showToast('有効な期生（数字）を入力してください', 'warn');
        return;
      }
      btn.disabled = true;
      try {
        const { error } = await sb.from('app_meta').upsert({
          key: 'cohorts',
          value: nextCohorts,
          updated_at: new Date().toISOString()
        });
        if (error) { showToast(error.message, 'error'); return; }
        db.cohorts = nextCohorts;
        syncSignupCohortOptions(nextCohorts);
        showToast(`🏫 期生リスト（${nextCohorts.join('・')}期生）を保存しました`, 'success');
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function openDriveSettingModal() {
  if (!isAdvisor()) {
    showToast('Drive保存先設定は顧問専用です', 'warn');
    return;
  }
  const initialTokConfigured = Boolean(db.driveUploadConfig?.tokenConfigured);
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">📁 Drive保存先（録音・予定表・顧問専用会計/文書 GAS）</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <p class="text-[11px] text-slate-500 leading-relaxed">
        URLと共有シークレットは Supabase の非公開領域（<code>app_secrets</code>）に秘匿保管され、生徒端末へは一切配布されません（JWT検証済みの Edge Function <code>drive-upload</code> 経由で送信）。
      </p>
      <div id="drv-status-box" class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700">
        現在の設定を確認中...
      </div>
      <div>
        <label for="drv-url-in" class="block text-[10px] font-extrabold text-slate-700 mb-1">GAS ウェブアプリURL</label>
        <input id="drv-url-in" type="url" value="${esc(db.driveGasUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
      </div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <label for="drv-token-in" class="block text-[10px] font-extrabold text-slate-700 min-w-0">共有シークレットトークン（16文字以上・GAS側の UPLOAD_SECRET_TOKEN と一致）</label>
          <span id="drv-token-badge" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${initialTokConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">${initialTokConfigured ? '設定済（保護中）' : '未設定'}</span>
        </div>
        <input id="drv-token-in" type="password" autocomplete="new-password" value="" placeholder="変更する場合のみ新しいトークン（16文字以上）を入力（空欄で現在値を維持）" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
      </div>
      <button type="button" id="drv-save-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold">秘匿保存する</button>
      <div class="pt-3 mt-1 border-t border-rose-200">
        <label class="flex items-center gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-rose-50/70 border border-rose-200 text-[11px] font-bold text-rose-800 cursor-pointer">
          <input id="drv-clear-tok-chk" type="checkbox" class="w-4 h-4 rounded border-rose-300 text-rose-600 shrink-0">
          <span>⚠️ 登録済みのトークンをクリアする（保存時に確認が出ます）</span>
        </label>
      </div>
    </div>
  `, root => {
    const statusEl = root.querySelector('#drv-status-box');
    const urlIn = root.querySelector('#drv-url-in');
    const tokIn = root.querySelector('#drv-token-in');
    const badgeEl = root.querySelector('#drv-token-badge');
    const clearChk = root.querySelector('#drv-clear-tok-chk');

    const loadDriveCfg = () => {
      if (!sb) return;
      const modalTok = ui.modalToken;
      if (statusEl) statusEl.textContent = '現在の設定を確認中...';
      sb.rpc('manage_drive_upload_config', { p_mode: 'get' }).then(({ data, error }) => {
        if (ui.modalToken !== modalTok || !root.isConnected) return;
        if (error || !data?.ok) {
          if (statusEl) statusEl.textContent = '※ マイグレーション（migration_phase3_1_security_privacy_v20_64.sql）適用後に秘匿設定を利用できます';
          return;
        }
        if (urlIn && data.gasUrl) urlIn.value = data.gasUrl;
        if (badgeEl) {
          badgeEl.textContent = data.tokenConfigured ? '設定済（保護中）' : '未設定';
          badgeEl.className = `px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${data.tokenConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`;
        }
        if (statusEl) {
          statusEl.textContent = data.enabled
            ? `✅ Driveアップロード有効（シークレットトークン: ${data.tokenConfigured ? '登録済' : '未登録'}）`
            : '⚠️ GASウェブアプリURLが未登録です';
        }
      }).catch(err => {
        if (ui.modalToken !== modalTok || !root.isConnected || !statusEl) return;
        statusEl.innerHTML = `<div class="flex items-center justify-between gap-2 flex-wrap"><span class="text-rose-700">⚠️ 設定の取得に失敗しました（${esc(err?.message || '通信エラー')}）</span><button type="button" id="drv-retry-cfg-btn" class="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-700 text-[10px] font-extrabold">🔄 再試行</button></div>`;
        statusEl.querySelector('#drv-retry-cfg-btn')?.addEventListener('click', loadDriveCfg);
      });
    };
    loadDriveCfg();

    root.querySelector('#drv-save-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      if (!sb) { showToast('データベース未接続です', 'error'); return; }
      const val = urlIn?.value.trim() || '';
      const tok = tokIn?.value.trim() || '';
      const clearTok = Boolean(clearChk?.checked);
      if (val && !/^https:\/\/script\.(google|googleusercontent)\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/i.test(val)) {
        showToast('https://script.google.com/macros/s/.../exec 形式のGASウェブアプリURLを入力してください', 'warn');
        return;
      }
      if (!clearTok && tok && tok.length < 16) {
        showToast('共有シークレットトークンは16文字以上で入力してください', 'warn');
        return;
      }
      if (clearTok) {
        const okClear = await openConfirmDialog({
          title: 'トークンをクリアしますか？',
          message: '登録済みのDrive共有シークレットトークンを消去します。\n消去すると新しいトークンを設定するまでDriveアップロードが停止します。',
          confirmLabel: 'クリアして保存',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okClear) return;
      }
      try {
        const { data, error } = await sb.rpc('manage_drive_upload_config', {
          p_mode: 'set',
          p_gas_url: val,
          p_gas_token: tok || null,
          p_clear_token: clearTok
        });
        if (error || !data?.ok) {
          showToast(error?.message || data?.error || '設定の保存に失敗しました（SQLマイグレーション適用をご確認ください）', 'error');
          return;
        }
        db.driveGasUrl = '';
        db.driveUploadConfig = data.config || { enabled: Boolean(data.enabled), tokenConfigured: Boolean(data.tokenConfigured) };
        closeModal(true);
        showToast('🔒 Drive保存先の設定を秘匿保存しました', 'success');
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    }, { busyText: '保存中...' }));
  });
}

function openInstagramSettingModal() {
  if (typeof canEditInstagramLink === 'function' && !canEditInstagramLink()) {
    showToast('Instagramリンク編集は運営メンバー専用です', 'warn');
    return;
  }
  const curUrl = String(db.instagramUrl || '').trim();
  const safeCurUrl = typeof safeHttpUrl === 'function'
    ? safeHttpUrl(curUrl)
    : (/^https?:\/\//i.test(curUrl) ? curUrl : '');
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">📷 Instagram リンク設定</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <p class="text-[11px] text-slate-500 leading-relaxed">
        サイドバーの「📷 公式Instagram」から開くURLを設定・変更できます（公式プロフィールURLや投稿・編集管理用URLなど）。空欄で保存すると非表示になります。
      </p>
      <div class="space-y-1.5">
        <label for="ig-url-in" class="block text-[11px] font-extrabold text-slate-700">Instagram URL</label>
        <input id="ig-url-in" type="url" value="${esc(curUrl)}" placeholder="https://www.instagram.com/..." class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
      </div>
      ${safeCurUrl ? `
        <a href="${esc(safeCurUrl)}" target="_blank" rel="noopener noreferrer"
          class="w-full py-2 rounded-xl bg-pink-50 hover:bg-pink-100 border border-pink-200 text-pink-800 text-xs font-extrabold flex items-center justify-center gap-1">
          📷 現在のリンクを開いて確認 ↗
        </a>
      ` : ''}
      <div class="flex flex-col-reverse gap-2 pt-1">
        ${curUrl ? `<button type="button" id="ig-clear-btn" class="w-full min-h-[44px] px-3 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">🗑️ リンクをクリア</button>` : ''}
        <button type="button" id="ig-save-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold">保存する</button>
      </div>
    </div>
  `, root => {
    const saveUrl = async (rawVal, btn) => {
      if (!sb) { showToast('データベース未接続です', 'error'); return; }
      const val = String(rawVal || '').trim();
      if (val && !/^https?:\/\//i.test(val)) {
        showToast('https:// から始まるURLを入力してください', 'warn');
        return;
      }
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        let saveErr = null;
        const { error: rpcErr } = await sb.rpc('save_instagram_url', { p_url: val });
        if (rpcErr) {
          if (isAdvisor()) {
            const { error: upErr } = await sb.from('app_meta').upsert({ key: 'instagram_url', value: val, updated_at: new Date().toISOString() });
            saveErr = upErr;
          } else {
            saveErr = rpcErr;
          }
        }
        if (saveErr) { showToast(saveErr.message, 'error'); return; }
        db.instagramUrl = val;
        ui._lastSidebarSig = '';
        renderView();
        closeModal(true);
        showToast(val ? '📷 Instagramリンクを保存しました' : 'Instagramリンクをクリアしました', 'success');
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    };

    root.querySelector('#ig-save-btn')?.addEventListener('click', e => {
      const val = root.querySelector('#ig-url-in')?.value || '';
      saveUrl(val, e.currentTarget);
    });
    root.querySelector('#ig-clear-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const btn = e.currentTarget;
      const ok = await openConfirmDialog({
        title: 'Instagramリンクのクリア',
        message: '登録済みのInstagramリンクをクリアして非表示にしますか？',
        confirmLabel: 'クリアする',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      await saveUrl('', btn);
    }));
  });
}

/**
 * 🔑 合言葉・パスコード管理モーダル（顧問専用：部員用／指導スタッフ用／顧問用の3段階分離管理）
 */
function openPasscodeSettingModal() {
  if (!isAdvisor()) {
    showToast('合言葉・パスコード管理は顧問専用です', 'warn');
    return;
  }

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">🔑 合言葉・パスコード管理（顧問専用）</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <p class="text-[11px] text-slate-600 leading-relaxed">
        3種類の合言葉・パスコードはサーバー側で <strong>bcrypt ハッシュ化</strong> して保管されます（連続失敗時は15分自動ロック）。変更したい欄だけ新しい文字列を入力してください（空欄の項目は現在の設定を維持します）。
      </p>

      <form id="passcode-mgr-form" class="space-y-3">
        <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label for="pc-member-in" class="text-[11px] font-extrabold text-indigo-950">🎤 ① 部員用合言葉（6文字以上・初回登録用）</label>
            <div class="flex items-center gap-1.5">
              <span id="pc-member-badge" class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">確認中...</span>
              <button type="button" data-copy-pc="pc-member-in" class="pc-copy-btn min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">📋 コピー</button>
            </div>
          </div>
          <div class="relative">
            <input id="pc-member-in" type="password" autocomplete="new-password" minlength="6" maxlength="64" placeholder="変更する場合のみ入力（6文字以上・空欄で維持）"
              class="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-mono font-extrabold text-slate-900">
            <button type="button" data-eye-pc="pc-member-in" aria-label="表示切替" class="pc-eye-btn absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-lg text-slate-500 hover:bg-slate-100 text-xs flex items-center justify-center">👁️</button>
          </div>
        </div>

        <div class="p-3 rounded-2xl bg-teal-50/70 border border-teal-200 space-y-1.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label for="pc-staff-in" class="text-[11px] font-extrabold text-teal-950">🗣️ ② 指導・伴奏スタッフ用合言葉（8文字以上）</label>
            <div class="flex items-center gap-1.5">
              <span id="pc-staff-badge" class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">確認中...</span>
              <button type="button" data-copy-pc="pc-staff-in" class="pc-copy-btn min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-teal-800 text-[10px] font-extrabold">📋 コピー</button>
            </div>
          </div>
          <div class="relative">
            <input id="pc-staff-in" type="password" autocomplete="new-password" minlength="8" maxlength="64" placeholder="変更する場合のみ入力（8文字以上・空欄で維持）"
              class="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-teal-200 text-xs font-mono font-extrabold text-slate-900">
            <button type="button" data-eye-pc="pc-staff-in" aria-label="表示切替" class="pc-eye-btn absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-lg text-slate-500 hover:bg-slate-100 text-xs flex items-center justify-center">👁️</button>
          </div>
          <p class="text-[10px] text-teal-900/80">※顧問BOX（生徒の個別相談）は閲覧不可のまま、計画作成・発声・書庫編集が行える専用コードです。</p>
        </div>

        <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label for="pc-advisor-in" class="text-[11px] font-extrabold text-amber-950">🏫 ③ 顧問専用パスワード（8文字以上）</label>
            <div class="flex items-center gap-1.5">
              <span id="pc-advisor-badge" class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">確認中...</span>
              <button type="button" data-copy-pc="pc-advisor-in" class="pc-copy-btn min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-900 text-[10px] font-extrabold">📋 コピー</button>
            </div>
          </div>
          <div class="relative">
            <input id="pc-advisor-in" type="password" autocomplete="new-password" minlength="8" maxlength="64" placeholder="変更する場合のみ入力（8文字以上・空欄で維持）"
              class="w-full min-h-[44px] pl-3 pr-12 py-2 rounded-xl bg-white border border-amber-200 text-xs font-mono font-extrabold text-slate-900">
            <button type="button" data-eye-pc="pc-advisor-in" aria-label="表示切替" class="pc-eye-btn absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-lg text-slate-500 hover:bg-slate-100 text-xs flex items-center justify-center">👁️</button>
          </div>
        </div>

        <p id="pc-mgr-msg" class="hidden text-[11px] font-bold p-2.5 rounded-xl border"></p>

        <button type="submit" id="pc-save-btn"
          class="w-full py-2.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm transition">
          💾 入力した合言葉・パスコードを更新する
        </button>
      </form>
    </div>
  `, root => {
    const memIn = root.querySelector('#pc-member-in');
    const stfIn = root.querySelector('#pc-staff-in');
    const advIn = root.querySelector('#pc-advisor-in');
    const memBadge = root.querySelector('#pc-member-badge');
    const stfBadge = root.querySelector('#pc-staff-badge');
    const advBadge = root.querySelector('#pc-advisor-badge');
    const msgEl = root.querySelector('#pc-mgr-msg');
    const saveBtn = root.querySelector('#pc-save-btn');

    const applyBadge = (el, configured, hint) => {
      if (!el) return;
      if (configured) {
        el.textContent = `🔒 設定済${hint ? `（${hint}）` : ''}`;
        el.className = 'px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-extrabold';
      } else {
        el.textContent = '未設定';
        el.className = 'px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-extrabold';
      }
    };

    const showMsg = (txt, ok) => {
      if (!msgEl) return;
      msgEl.textContent = txt;
      msgEl.className = `text-[11px] font-bold p-2.5 rounded-xl border ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'}`;
      msgEl.classList.remove('hidden');
    };

    root.querySelectorAll('.pc-eye-btn').forEach(btn => btn.addEventListener('click', () => {
      const inp = root.querySelector(`#${btn.dataset.eyePc}`);
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    }));

    root.querySelectorAll('.pc-copy-btn').forEach(btn => btn.addEventListener('click', async () => {
      const inp = root.querySelector(`#${btn.dataset.copyPc}`);
      if (!inp || !inp.value) {
        showToast('セキュリティ保護のため保存済みの合言葉は復元表示できません。新しい合言葉を入力欄に入れた状態でコピーしてください', 'info');
        return;
      }
      const ok = typeof copyTextToClipboard === 'function' ? await copyTextToClipboard(inp.value) : false;
      if (ok) showToast('📋 入力中の合言葉をコピーしました', 'success');
    }));

    if (sb) {
      const modalTok = ui.modalToken;
      sb.rpc('manage_passcodes_for_advisor', { p_mode: 'get' }).then(({ data, error }) => {
        if (ui.modalToken !== modalTok || !root.isConnected) return;
        if (error || !data?.ok) {
          showMsg(error?.message || data?.error || '合言葉設定状態を取得できませんでした', false);
          return;
        }
        if (data.hashed) {
          applyBadge(memBadge, Boolean(data.member_configured), data.member_hint || '');
          applyBadge(stfBadge, Boolean(data.staff_configured), data.staff_hint || '');
          applyBadge(advBadge, Boolean(data.advisor_configured), data.advisor_hint || '');
        } else {
          if (memIn) memIn.value = data.member_passcode || '';
          if (stfIn) stfIn.value = data.staff_passcode || '';
          if (advIn) advIn.value = data.advisor_passcode || '';
          applyBadge(memBadge, Boolean(data.member_passcode), '');
          applyBadge(stfBadge, Boolean(data.staff_passcode), '');
          applyBadge(advBadge, Boolean(data.advisor_passcode), '');
        }
      }).catch(err => {
        if (ui.modalToken !== modalTok || !root.isConnected) return;
        showMsg(`通信エラー：${err?.message || err}`, false);
      });
    }

    root.querySelector('#passcode-mgr-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (!sb) return;
      const mVal = memIn?.value.trim() || '';
      const sVal = stfIn?.value.trim() || '';
      const aVal = advIn?.value.trim() || '';
      if (!mVal && !sVal && !aVal) {
        showMsg('変更する合言葉・パスコードを1つ以上入力してください', false);
        return;
      }
      if (mVal && mVal.length < 6) {
        showMsg('部員用合言葉は6文字以上で入力してください', false);
        return;
      }
      if ((sVal && sVal.length < 8) || (aVal && aVal.length < 8)) {
        showMsg('スタッフ用合言葉・顧問専用パスワードは8文字以上で入力してください', false);
        return;
      }
      if ((mVal && sVal && mVal === sVal) || (mVal && aVal && mVal === aVal) || (sVal && aVal && sVal === aVal)) {
        showMsg('3種類の合言葉・パスコードは必ず別の文字列にしてください', false);
        return;
      }
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'ハッシュ化して保存中...'; }
      try {
        const { data, error } = await sb.rpc('manage_passcodes_for_advisor', {
          p_mode: 'set',
          p_member_code: mVal || null,
          p_staff_code: sVal || null,
          p_advisor_code: aVal || null
        });
        if (error || !data?.ok) {
          showMsg(error?.message || data?.error || '保存に失敗しました', false);
          return;
        }
        if (data.hashed) {
          applyBadge(memBadge, Boolean(data.member_configured), data.member_hint || '');
          applyBadge(stfBadge, Boolean(data.staff_configured), data.staff_hint || '');
          applyBadge(advBadge, Boolean(data.advisor_configured), data.advisor_hint || '');
          if (memIn) memIn.value = '';
          if (stfIn) stfIn.value = '';
          if (advIn) advIn.value = '';
        }
        showMsg('✅ 合言葉・パスコードを暗号化（bcrypt）して更新しました！', true);
        showToast('🔑 合言葉・パスコードを更新しました', 'success');
      } catch (err) {
        showMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 入力した合言葉・パスコードを更新する'; }
      }
    });
  });
}

/**
 * 👥 部員・スタッフ名簿 ＆ 役職・引退管理モーダル（代交代・期単位一括引退・氏名修正対応）
 */
function openMemberRosterModal() {
  if (!canManageMemberRoles()) {
    showToast('名簿・役職管理は顧問・学生指揮者専用です', 'warn');
    return;
  }
  let bulkRetireConfirmCohort = '';
  let expandedMemberId = '';
  let rosterSearchQuery = '';
  let summaryExpanded = false;
  let precreateOpen = false;
  const precreateCohorts = [...new Set([...(db.cohorts || [7, 8, 9, 10])].map(Number).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  const defaultPrecreateCohort = precreateCohorts[precreateCohorts.length - 1] || 10;

  openModal(`
    <div class="space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-sm font-extrabold text-slate-900">👥 部員・指導者名簿 ＆ 役職・引退管理</h2>
          <p class="text-[10px] text-slate-500 mt-0.5">
            ${isAdvisor()
              ? '各メンバーの「編集」から役職・引退・誕生日・実名修正を行えます'
              : '各メンバーの「編集」から役職変更・現役／引退の切替を行えます'}
          </p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      ${isAdvisor() ? `
        <div class="rounded-2xl border border-amber-200 bg-amber-50/70 overflow-hidden">
          <button type="button" id="ros-precreate-toggle-btn"
            class="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left text-xs font-extrabold text-amber-950 hover:bg-amber-50 transition">
            <span>➕ 未登録メンバーを事前作成（タスク等の先行割当）</span>
            <span id="ros-precreate-arrow" class="text-[10px] text-amber-700 shrink-0">▼</span>
          </button>
          <div id="ros-precreate-panel" class="hidden p-3 bg-white border-t border-amber-200 space-y-2.5">
            <p class="text-[10px] text-slate-600 leading-relaxed">
              まだ初回登録していない部員・外部講師の枠を先に作っておけます。タスク等を先に割り当てておくと、本人が初回登録したときに「これあなたですか？」から紐づけてそのまま引き継げます。
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label for="ros-pre-kind" class="block text-[10px] font-extrabold text-slate-600 mb-1">区分</label>
                <select id="ros-pre-kind" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
                  <option value="student">🎤 部員（生徒）</option>
                  <option value="trainer">🗣️ ボイストレーナー（外部講師）</option>
                  <option value="accompanist_ext">🎹 伴奏者（外部スタッフ）</option>
                  <option value="advisor">🏫 顧問（未登録）</option>
                </select>
              </div>
              <div>
                <label for="ros-pre-nick" class="block text-[10px] font-extrabold text-slate-600 mb-1">氏名（実名フルネーム）*</label>
                <input id="ros-pre-nick" type="text" maxlength="24" placeholder="例：山田 花子"
                  class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-extrabold text-slate-900">
              </div>
            </div>
            <div id="ros-pre-student-fields" class="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div>
                <label for="ros-pre-cohort" class="block text-[10px] font-extrabold text-slate-600 mb-1">期生 *</label>
                <select id="ros-pre-cohort" class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  ${precreateCohorts.map(c => `<option value="${esc(String(c))}" ${c === defaultPrecreateCohort ? 'selected' : ''}>${esc(String(c))}期生</option>`).join('')}
                </select>
              </div>
              <div>
                <label for="ros-pre-status" class="block text-[10px] font-extrabold text-slate-600 mb-1">在籍状態</label>
                <select id="ros-pre-status" class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  <option value="active">🔥 現役</option>
                  <option value="leave">⏸ 休部（助っ人等）</option>
                </select>
              </div>
              <div id="ros-pre-leave-date-wrap" class="hidden">
                <label for="ros-pre-leave-date" class="block text-[10px] font-extrabold text-amber-800 mb-1">休部日（任意）</label>
                <input id="ros-pre-leave-date" type="date"
                  class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs font-bold text-slate-800">
              </div>
              <div>
                <label for="ros-pre-part" class="block text-[10px] font-extrabold text-slate-600 mb-1">基本パート</label>
                <select id="ros-pre-part" class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  <option value="">未設定</option>
                  ${PARTS.map(pt => `<option value="${esc(pt)}">${esc(pt)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label for="ros-pre-role" class="block text-[10px] font-extrabold text-slate-600 mb-1">役職・係</label>
                <select id="ros-pre-role" class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  <option value="member">🎤 一般部員</option>
                  <option value="conductor">🎼 学生指揮者</option>
                  <option value="partLeader">🎵 パーリー</option>
                  <option value="exercise">🤸 発声・体操担当</option>
                  <option value="accompanist">🎹 伴奏者</option>
                </select>
              </div>
              <div class="col-span-2 sm:col-span-2">
                <label class="block text-[10px] font-extrabold text-slate-600 mb-1">組・番号（任意）</label>
                <div class="grid grid-cols-2 gap-1.5">
                  <input id="ros-pre-class" type="number" inputmode="numeric" min="1" max="20" placeholder="組" aria-label="組"
                    class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200 text-xs font-bold">
                  <input id="ros-pre-seat" type="number" inputmode="numeric" min="1" max="60" placeholder="番号" aria-label="出席番号"
                    class="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200 text-xs font-bold">
                </div>
              </div>
            </div>
            <div class="flex justify-end">
              <button type="button" id="ros-pre-submit-btn"
                class="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-xs font-extrabold shadow-sm transition">
                ➕ 事前作成する
              </button>
            </div>
          </div>
        </div>
      ` : ''}

      <div id="roster-officers-summary" class="rounded-2xl bg-indigo-50/70 border border-indigo-200 overflow-hidden text-[11px]"></div>
      <div id="roster-status-bar" class="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-2xl"></div>
      <div class="flex items-center gap-1.5">
        <input type="search" id="roster-search-input" placeholder="🔍 氏名・パート・役職で検索..."
          class="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
      </div>
      <div id="roster-filter-bar" class="flex flex-wrap gap-1"></div>
      <div id="roster-bulk-cohort-box"></div>
      <div id="roster-list-wrap" class="space-y-3 pt-0.5"></div>
    </div>
  `, root => {
    const summaryEl = root.querySelector('#roster-officers-summary');
    const statusBarEl = root.querySelector('#roster-status-bar');
    const searchInputEl = root.querySelector('#roster-search-input');
    const filterEl = root.querySelector('#roster-filter-bar');
    const bulkBoxEl = root.querySelector('#roster-bulk-cohort-box');
    const listEl = root.querySelector('#roster-list-wrap');

    let memberEditDirty = false;
    const hasPrecreateInput = () => Boolean(
      (root.querySelector('#ros-pre-nick')?.value || '').trim()
      || (root.querySelector('#ros-pre-class')?.value || '').trim()
      || (root.querySelector('#ros-pre-seat')?.value || '').trim()
      || (root.querySelector('#ros-pre-leave-date')?.value || '').trim()
    );
    const syncModalDirty = () => {
      ui._modalAutoDirty = Boolean(memberEditDirty || hasPrecreateInput());
    };
    const markListDirty = e => {
      const el = e?.target;
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)) return;
      memberEditDirty = true;
      syncModalDirty();
    };
    listEl?.addEventListener('input', markListDirty);
    listEl?.addEventListener('change', markListDirty);

    const drawRoster = () => {
      const members = [...(db.members || [])].sort((a, b) => {
        const aStaff = isNonSingingStaffProfile(a) ? 0 : 1;
        const bStaff = isNonSingingStaffProfile(b) ? 0 : 1;
        if (aStaff !== bStaff) return aStaff - bStaff;
        const ca = Number(a.cohort) || 999;
        const cb = Number(b.cohort) || 999;
        if (ca !== cb) return ca - cb;
        return String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja');
      });

      const isRet = m => (typeof isRetiredMember === 'function' ? isRetiredMember(m) : m.member_status === 'retired');
      const isLeave = m => (typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave');
      const activeMembers = members.filter(m => !isRet(m) && !isLeave(m));
      const leaveMembers = members.filter(m => isLeave(m));
      const retiredMembers = members.filter(m => isRet(m));
      const statusF = ui.rosterStatusFilter || 'active';

      const fmtPerson = m => `${m.nickname || '未設定'}${m.cohort ? `(${m.cohort}期)` : ''}`;
      const presidents = activeMembers.filter(m => hasSubRole('president', m)).map(fmtPerson);
      const vicePresidents = activeMembers.filter(m => hasSubRole('vicePresident', m)).map(fmtPerson);
      const conductors = activeMembers.filter(m => m.role === 'conductor').map(fmtPerson);
      const partLeaders = activeMembers.filter(m => m.role === 'partLeader').map(fmtPerson);
      const exLeaders = activeMembers.filter(m => m.role === 'exercise').map(fmtPerson);
      const accompanists = activeMembers.filter(m => m.role === 'accompanist').map(fmtPerson);
      const trainers = activeMembers.filter(m => m.role === 'trainer').map(fmtPerson);

      if (summaryEl) {
        summaryEl.innerHTML = `
          <button type="button" id="ros-summary-toggle" class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-indigo-50 transition">
            <span class="text-[11px] font-extrabold text-indigo-900 truncate">📌 現役役職・指導体制（現役 ${activeMembers.length}名${leaveMembers.length ? ` ／ 休部 ${leaveMembers.length}名` : ''}${retiredMembers.length ? ` ／ 引退 ${retiredMembers.length}名` : ''}）</span>
            <span class="text-[10px] font-extrabold text-indigo-700 shrink-0 whitespace-nowrap">${summaryExpanded ? '閉じる ▲' : '表示 ▼'}</span>
          </button>
          ${summaryExpanded ? `
            <div class="px-3 pb-2.5 pt-1 border-t border-indigo-200 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
              <p><strong class="text-amber-900">👑 部長：</strong>${esc(presidents.join('、') || '未設定')}</p>
              <p><strong class="text-amber-800">⭐ 副部長：</strong>${esc(vicePresidents.join('、') || '未設定')}</p>
              <p><strong class="text-indigo-950">🎼 学指揮：</strong>${esc(conductors.join('、') || '未設定')}</p>
              <p><strong class="text-violet-950">🎵 パーリー：</strong>${esc(partLeaders.join('、') || '未設定')}</p>
              <p><strong class="text-emerald-950">🤸 発声担当：</strong>${esc(exLeaders.join('、') || '未設定')}</p>
              <p><strong class="text-sky-950">🎹 伴奏者：</strong>${esc(accompanists.join('、') || '未設定')}</p>
              ${trainers.length ? `<p class="sm:col-span-2"><strong class="text-teal-950">🗣️ ボイトレ：</strong>${esc(trainers.join('、'))}</p>` : ''}
            </div>
          ` : ''}
        `;
        summaryEl.querySelector('#ros-summary-toggle')?.addEventListener('click', () => {
          summaryExpanded = !summaryExpanded;
          drawRoster();
        });
      }

      if (statusBarEl) {
        const stTabs = [
          { id: 'active', label: `現役(${activeMembers.length})` },
          { id: 'leave', label: `休部(${leaveMembers.length})` },
          { id: 'retired', label: `引退(${retiredMembers.length})` },
          { id: 'all', label: `全員(${members.length})` }
        ];
        statusBarEl.innerHTML = stTabs.map(st => `
          <button type="button" data-ros-st="${st.id}"
            class="ros-st-btn min-h-[44px] px-1 py-1.5 rounded-xl text-[11px] font-extrabold transition ${statusF === st.id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
            ${esc(st.label)}
          </button>
        `).join('');
        statusBarEl.querySelectorAll('.ros-st-btn').forEach(b => b.addEventListener('click', () => {
          ui.rosterStatusFilter = b.dataset.rosSt || 'active';
          bulkRetireConfirmCohort = '';
          expandedMemberId = '';
          drawRoster();
        }));
      }

      const statusFilteredPool = statusF === 'retired'
        ? retiredMembers
        : (statusF === 'leave' ? leaveMembers : (statusF === 'all' ? members : activeMembers));

      const normRosterName = s => String(s || '').normalize('NFKC').replace(/[\s　]+/g, '').trim().toLowerCase();
      const nameBuckets = new Map();
      members.forEach(m => {
        const k = normRosterName(m.nickname);
        if (!k) return;
        nameBuckets.set(k, (nameBuckets.get(k) || 0) + 1);
      });
      const isDuplicateMember = m => {
        const k = normRosterName(m.nickname);
        return Boolean(k && (nameBuckets.get(k) || 0) > 1);
      };
      const memoCountByUid = new Map();
      (db.memos || []).forEach(x => {
        const aid = String(x?.author_id || '');
        if (!aid) return;
        memoCountByUid.set(aid, (memoCountByUid.get(aid) || 0) + 1);
      });
      const taskCountByUid = new Map();
      (db.adminTasks || []).forEach(t => {
        if (!t) return;
        const seen = new Set();
        if (Array.isArray(t.assignee_ids)) {
          t.assignee_ids.forEach(aid => { if (aid) seen.add(String(aid)); });
        }
        if (Array.isArray(t.subtasks)) {
          t.subtasks.forEach(s => {
            if (Array.isArray(s?.assignee_ids)) {
              s.assignee_ids.forEach(aid => { if (aid) seen.add(String(aid)); });
            }
          });
        }
        seen.forEach(aid => taskCountByUid.set(aid, (taskCountByUid.get(aid) || 0) + 1));
      });
      const countMemberActivity = uid => {
        const idStr = String(uid || '');
        if (!idStr) return { memos: 0, tasks: 0 };
        return {
          memos: memoCountByUid.get(idStr) || 0,
          tasks: taskCountByUid.get(idStr) || 0
        };
      };
      const dupMembersInPool = statusFilteredPool.filter(isDuplicateMember);
      const placeholderMembersInPool = statusFilteredPool.filter(m => Boolean(m.is_placeholder));

      const cohortsInDb = [...new Set(members.map(m => Number(m.cohort)).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
      const curF = ui.rosterCohortFilter || 'all';
      const staffCountInPool = statusFilteredPool.filter(m => isNonSingingStaffProfile(m) || m.role === 'accompanist').length;
      const filterTabs = [
        { id: 'all', label: `すべて (${statusFilteredPool.length})` },
        ...(placeholderMembersInPool.length ? [{ id: 'placeholders', label: `⏳ 本人未登録 (${placeholderMembersInPool.length})` }] : []),
        ...(dupMembersInPool.length ? [{ id: 'duplicates', label: `⚠️ 重複候補 (${dupMembersInPool.length})` }] : []),
        { id: 'staff', label: `🏫 指導・伴奏 (${staffCountInPool})` },
        ...cohortsInDb.map(c => ({ id: String(c), label: `${c}期 (${statusFilteredPool.filter(m => Number(m.cohort) === c).length})` }))
      ];

      if (filterEl) {
        filterEl.innerHTML = filterTabs.map(t => `
          <button type="button" data-ros-f="${esc(t.id)}"
            class="ros-f-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${curF === t.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'}">
            ${esc(t.label)}
          </button>
        `).join('');
        filterEl.querySelectorAll('.ros-f-btn').forEach(b => b.addEventListener('click', () => {
          ui.rosterCohortFilter = b.dataset.rosF || 'all';
          bulkRetireConfirmCohort = '';
          expandedMemberId = '';
          drawRoster();
        }));
      }

      // 期生タブ選択時：その期を一括で「引退・OB」または「現役」に切り替えるバー
      if (bulkBoxEl) {
        const pickedCohortNum = /^\d+$/.test(curF) ? Number(curF) : 0;
        const cohortStudents = pickedCohortNum
          ? members.filter(m => Number(m.cohort) === pickedCohortNum && !isNonSingingStaffProfile(m))
          : [];
        const cohortActive = cohortStudents.filter(m => !isRet(m) && !isLeave(m));
        const cohortLeave = cohortStudents.filter(m => isLeave(m));
        const cohortRetired = cohortStudents.filter(m => isRet(m));

        if (pickedCohortNum && cohortStudents.length > 0) {
          bulkBoxEl.innerHTML = `
            <div class="p-2.5 rounded-2xl bg-amber-50/80 border border-amber-200 flex items-center justify-between gap-2 flex-wrap text-[11px]">
              <span class="font-extrabold text-amber-950">🎓 ${pickedCohortNum}期生の一括切替（現役${cohortActive.length}${cohortLeave.length ? `・休部${cohortLeave.length}` : ''}・引退${cohortRetired.length}）</span>
              <div class="flex items-center gap-2 flex-wrap">
                ${cohortActive.length > 0 ? `
                  <button type="button" id="ros-bulk-retire-btn"
                    class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold">
                    🎓 ${pickedCohortNum}期を一括引退・OBへ
                  </button>
                ` : ''}
                ${cohortRetired.length > 0 ? `
                  <button type="button" id="ros-bulk-reactivate-btn"
                    class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-extrabold">
                    🔥 ${pickedCohortNum}期を現役に戻す
                  </button>
                ` : ''}
              </div>
            </div>
          `;
          bulkBoxEl.querySelector('#ros-bulk-retire-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
            if (!sb) return;
            const ok = await openConfirmDialog({
              title: `${pickedCohortNum}期生を一括引退・OBにしますか？`,
              message: `対象：現役メンバー ${cohortActive.length}名\n・在籍ステータスが「引退・OB」に変更されます。\n・役職・兼任役職（部長・副部長等）はすべて「一般部員」へリセットされます。\n※あとから「現役に戻す」ことも可能です。`,
              confirmLabel: `🎓 ${cohortActive.length}名を引退・OBにする`,
              cancelLabel: 'キャンセル',
              tone: 'danger',
              stackButtons: true
            });
            if (!ok) return;
            try {
              const ids = cohortActive.map(m => m.id);
              const nowIso = new Date().toISOString();
              const patch = { member_status: 'retired', role: 'member', sub_roles: [], updated_at: nowIso };
              if (typeof markLocalWrite === 'function') markLocalWrite();
              let updatedIdSet = new Set();
              const updQuery = sb.from('profiles').update(patch);
              if (typeof updQuery.in === 'function') {
                const { data: updatedRows, error } = await updQuery.in('id', ids).select('id');
                if (error) throw error;
                (updatedRows || []).forEach(r => { if (r?.id) updatedIdSet.add(r.id); });
              } else {
                for (const uid of ids) {
                  const { data: updatedRows, error } = await sb.from('profiles').update(patch).eq('id', uid).select('id');
                  if (error) throw error;
                  if (updatedRows?.length) updatedIdSet.add(uid);
                }
              }
              if (updatedIdSet.size === 0) {
                showToast('権限不足のため更新できませんでした（DBに反映されませんでした）', 'error');
                return;
              }
              cohortActive.filter(m => updatedIdSet.has(m.id)).forEach(m => {
                m.member_status = 'retired';
                m.role = 'member';
                m.sub_roles = [];
              });
              db._memberNameMap = null;
              let lostManagePerm = false;
              if (currentUser?.id && updatedIdSet.has(currentUser.id) && profile) {
                profile.member_status = 'retired';
                profile.role = 'member';
                profile.sub_roles = [];
                if (typeof writeCachedApprovedProfile === 'function') writeCachedApprovedProfile(profile);
                if (!canManageMemberRoles()) lostManagePerm = true;
              }
              bulkRetireConfirmCohort = '';
              if (updatedIdSet.size < ids.length) {
                showToast(`⚠️ ${ids.length}名中 ${updatedIdSet.size}名のみ引退・OBへ切り替えました（一部は権限不足で未変更）`, 'warn');
              } else {
                showToast(`🎓 ${pickedCohortNum}期生（${updatedIdSet.size}名）を引退・OBへ切り替えました`, 'success');
              }
              if (lostManagePerm) {
                closeModal(true);
                renderView();
                showToast('ご自身が引退・OBになったため、名簿管理画面を閉じました', 'info');
                return;
              }
              ui.rosterStatusFilter = 'retired';
              drawRoster();
              renderView();
            } catch (err) {
              showToast(`一括更新エラー：${err?.message || err}`, 'error');
            }
          }));
          bulkBoxEl.querySelector('#ros-bulk-reactivate-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
            if (!sb) return;
            const ok = await openConfirmDialog({
              title: `${pickedCohortNum}期生を現役に戻しますか？`,
              message: `対象：引退・OBメンバー ${cohortRetired.length}名\n在籍ステータスを「現役」へ戻します（リセットされた役職は必要に応じて個別設定してください）。`,
              confirmLabel: `🔥 ${cohortRetired.length}名を現役に戻す`,
              cancelLabel: 'キャンセル',
              tone: 'primary',
              stackButtons: true
            });
            if (!ok) return;
            try {
              const ids = cohortRetired.map(m => m.id);
              const nowIso = new Date().toISOString();
              const patch = { member_status: 'active', updated_at: nowIso };
              if (typeof markLocalWrite === 'function') markLocalWrite();
              let updatedIdSet = new Set();
              const updQuery = sb.from('profiles').update(patch);
              if (typeof updQuery.in === 'function') {
                const { data: updatedRows, error } = await updQuery.in('id', ids).select('id');
                if (error) throw error;
                (updatedRows || []).forEach(r => { if (r?.id) updatedIdSet.add(r.id); });
              } else {
                for (const uid of ids) {
                  const { data: updatedRows, error } = await sb.from('profiles').update(patch).eq('id', uid).select('id');
                  if (error) throw error;
                  if (updatedRows?.length) updatedIdSet.add(uid);
                }
              }
              if (updatedIdSet.size === 0) {
                showToast('権限不足のため更新できませんでした（DBに反映されませんでした）', 'error');
                return;
              }
              cohortRetired.filter(m => updatedIdSet.has(m.id)).forEach(m => { m.member_status = 'active'; });
              db._memberNameMap = null;
              if (currentUser?.id && updatedIdSet.has(currentUser.id) && profile) {
                profile.member_status = 'active';
                if (typeof writeCachedApprovedProfile === 'function') writeCachedApprovedProfile(profile);
              }
              ui.rosterStatusFilter = 'active';
              drawRoster();
              renderView();
              if (updatedIdSet.size < ids.length) {
                showToast(`⚠️ ${ids.length}名中 ${updatedIdSet.size}名のみ現役に戻しました（一部は権限不足で未変更）`, 'warn');
              } else {
                showToast(`🔥 ${pickedCohortNum}期生（${updatedIdSet.size}名）を現役に戻しました`, 'success');
              }
            } catch (err) {
              showToast(`一括更新エラー：${err?.message || err}`, 'error');
            }
          }));
        } else {
          bulkBoxEl.innerHTML = '';
        }
      }

      const normQuery = normRosterName(rosterSearchQuery);
      const filtered = statusFilteredPool.filter(m => {
        if (curF === 'placeholders' && !m.is_placeholder) return false;
        if (curF === 'duplicates' && !isDuplicateMember(m)) return false;
        if (curF === 'staff' && !(isNonSingingStaffProfile(m) || m.role === 'accompanist')) return false;
        if (curF !== 'all' && curF !== 'placeholders' && curF !== 'duplicates' && curF !== 'staff' && String(m.cohort || '') !== curF) return false;
        if (normQuery) {
          const hay = normRosterName(`${m.nickname || ''} ${m.part || ''} ${getRoleLabel(m.role)} ${getSubRoleLabels(m).join(' ')} ${m.cohort ? `${m.cohort}期` : ''} ${m.class_no ? `${m.class_no}組` : ''} ${m.seat_no ? `${m.seat_no}番` : ''}`);
          if (!hay.includes(normQuery)) return false;
        }
        return true;
      });

      const advisorMode = isAdvisor();
      const studentRoleOptions = [
        { val: 'member', label: '🎤 一般部員' },
        { val: 'conductor', label: '🎼 学生指揮者' },
        { val: 'partLeader', label: '🎵 パーリー' },
        { val: 'exercise', label: '🤸 発声・体操担当' },
        { val: 'accompanist', label: '🎹 伴奏者' }
      ];
      const advisorRoleOptions = [
        ...studentRoleOptions,
        { val: 'trainer', label: '🗣️ ボイストレーナー' },
        { val: 'advisor', label: '🏫 顧問' }
      ];

      const roleBadgeCls = r => {
        if (r === 'advisor') return 'bg-amber-100 border-amber-300 text-amber-950';
        if (r === 'trainer') return 'bg-teal-50 border-teal-200 text-teal-900';
        if (r === 'conductor') return 'bg-indigo-100 border-indigo-200 text-indigo-900';
        if (r === 'partLeader') return 'bg-violet-100 border-violet-200 text-violet-900';
        if (r === 'exercise') return 'bg-emerald-50 border-emerald-200 text-emerald-900';
        if (r === 'accompanist') return 'bg-sky-50 border-sky-200 text-sky-900';
        return 'bg-slate-100 border-slate-200 text-slate-600';
      };

      const renderMemberCard = m => {
        const isMe = Boolean(currentUser?.id && m.id === currentUser.id);
        const retired = isRet(m);
        const onLeave = isLeave(m);
        const isFixedStaff = isNonSingingStaffProfile(m);
        const canEditThisRow = advisorMode ? true : !isFixedStaff;
        const roleOpts = advisorMode ? advisorRoleOptions : studentRoleOptions;
        const isDup = isDuplicateMember(m);
        const isPlaceholder = Boolean(m.is_placeholder);
        const isExpanded = expandedMemberId === m.id && canEditThisRow;
        const actStat = (advisorMode && (isDup || curF === 'duplicates' || isPlaceholder)) ? countMemberActivity(m.id) : null;
        const canDeleteThisRow = Boolean(advisorMode && !isMe && (m.role !== 'advisor' || isPlaceholder));
        const songPartCount = (m.song_parts && typeof m.song_parts === 'object') ? Object.keys(m.song_parts).length : 0;
        const bdayStr = (typeof formatBirthdayMD === 'function') ? formatBirthdayMD(m) : '';
        const subLabels = getSubRoleLabels(m);

        const cardCls = isExpanded
          ? 'bg-white border-indigo-300 shadow-sm'
          : (isDup
            ? 'bg-amber-50/70 border-amber-300'
            : (isPlaceholder
              ? 'bg-amber-50/50 border-amber-300 border-dashed'
              : (retired ? 'bg-slate-50 border-slate-200' : 'bg-white border-slate-200 hover:border-slate-300')));

        return `
          <div data-ros-row="${esc(m.id)}" class="p-2.5 sm:px-3 rounded-2xl border transition ${cardCls}">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-sm font-extrabold ${retired ? 'text-slate-600' : 'text-slate-900'} break-words">${esc(m.nickname || '未設定')}</span>
                  ${isMe ? '<span class="px-1.5 py-0.5 rounded bg-navy-900 text-white text-[9px] font-extrabold">あなた</span>' : ''}
                  ${isPlaceholder ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-extrabold">⏳ 本人未登録（事前作成）</span>' : ''}
                  ${onLeave ? `<span class="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9px] font-extrabold">⏸ 休部${m.leave_date ? `（${esc(formatLeaveDateLabel(m.leave_date) || String(m.leave_date).replace(/-/g, '/'))}〜）` : ''}</span>` : ''}
                  ${retired ? '<span class="px-1.5 py-0.5 rounded bg-slate-600 text-white text-[9px] font-extrabold">🎓 引退・OB</span>' : ''}
                  ${isDup ? '<span class="px-1.5 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-800 text-[9px] font-extrabold">⚠️ 重複候補</span>' : ''}
                </div>
                <div class="flex items-center gap-1 flex-wrap">
                  ${m.part ? `<span class="px-1.5 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-extrabold">${esc(m.part)}</span>` : ''}
                  <span class="px-1.5 py-0.5 rounded-lg border text-[10px] font-extrabold ${roleBadgeCls(m.role)}">${esc(getRoleLabel(m.role))}</span>
                  ${subLabels.map(lb => `<span class="px-1.5 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">${esc(lb)}</span>`).join('')}
                  ${(m.class_no || m.seat_no) ? `<span class="px-1.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-bold">🏫 ${m.class_no ? `${esc(m.class_no)}組` : '?組'} ${m.seat_no ? `${esc(m.seat_no)}番` : '?番'}</span>` : ''}
                  ${bdayStr ? `<span class="px-1.5 py-0.5 rounded-lg bg-pink-50 border border-pink-200 text-pink-800 text-[10px] font-bold">🎂 ${esc(bdayStr)}</span>` : ''}
                  ${actStat && (isDup || curF === 'duplicates') ? `<span class="px-1.5 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[9px] font-bold">曲${songPartCount} / 投稿${actStat.memos} / タスク${actStat.tasks}</span>` : (isPlaceholder && actStat && actStat.tasks > 0 ? `<span class="px-1.5 py-0.5 rounded-lg bg-amber-100 border border-amber-200 text-amber-900 text-[9px] font-bold">📋 割当タスク${actStat.tasks}件</span>` : '')}
                </div>
              </div>
              ${canEditThisRow ? `
                <button type="button" data-ros-toggle="${esc(m.id)}"
                  class="ros-toggle-btn shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${isExpanded ? 'bg-slate-100 border-slate-300 text-slate-700' : 'bg-slate-50 hover:bg-indigo-50 border-slate-200 text-indigo-700'}">
                  ${isExpanded ? '閉じる' : '✏️ 編集'}
                </button>
              ` : ''}
            </div>

            ${isExpanded ? `
              <div class="mt-2.5 pt-2.5 border-t border-slate-200 space-y-2.5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${advisorMode ? `
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-500 mb-1">氏名（実名フルネーム）</label>
                      <input type="text" data-ros-nick="${esc(m.id)}" maxlength="24" value="${esc(m.nickname || '')}"
                        placeholder="氏名（実名フルネーム）"
                        class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-900">
                    </div>
                  ` : ''}
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-500 mb-1">役職・係</label>
                    <select data-ros-role="${esc(m.id)}" ${(!advisorMode && m.role === 'advisor') ? 'disabled' : ''}
                      class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
                      ${roleOpts.map(opt => `<option value="${opt.val}" ${m.role === opt.val ? 'selected' : ''}>${esc(opt.label)}</option>`).join('')}
                    </select>
                  </div>
                  ${!isFixedStaff ? `
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-500 mb-1">基本パート</label>
                      <select data-ros-part="${esc(m.id)}"
                        class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
                        <option value="" ${!m.part ? 'selected' : ''}>未設定</option>
                        ${PARTS.map(pt => `<option value="${esc(pt)}" ${m.part === pt ? 'selected' : ''}>${esc(pt)}</option>`).join('')}
                      </select>
                    </div>
                    ${advisorMode ? `
                      <div>
                        <label class="block text-[10px] font-extrabold text-slate-500 mb-1">期生</label>
                        <select data-ros-cohort="${esc(m.id)}"
                          class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
                          <option value="" ${!m.cohort ? 'selected' : ''}>外部・期生なし</option>
                          ${[...new Set([...precreateCohorts, ...(m.cohort ? [Number(m.cohort)] : [])])].sort((a, b) => a - b).map(c => `<option value="${esc(String(c))}" ${Number(m.cohort) === c ? 'selected' : ''}>${esc(String(c))}期生</option>`).join('')}
                        </select>
                      </div>
                    ` : ''}
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-500 mb-1">在籍ステータス</label>
                      <select data-ros-status="${esc(m.id)}"
                        class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
                        <option value="active" ${!retired && !onLeave ? 'selected' : ''}>🔥 現役</option>
                        <option value="leave" ${onLeave ? 'selected' : ''}>⏸ 休部（助っ人等）</option>
                        <option value="retired" ${retired ? 'selected' : ''}>🎓 引退・OB</option>
                      </select>
                    </div>
                    <div data-ros-leave-wrap="${esc(m.id)}" class="${onLeave ? '' : 'hidden'}">
                      <label class="block text-[10px] font-extrabold text-amber-800 mb-1">⏸ 休部日（任意）</label>
                      <input type="date" data-ros-leave-date="${esc(m.id)}" value="${esc(m.leave_date || '')}"
                        class="w-full px-2.5 py-1.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs font-bold text-slate-800">
                    </div>
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-500 mb-1">🏫 組・出席番号</label>
                      <div class="grid grid-cols-2 gap-1.5">
                        <input type="number" inputmode="numeric" min="1" max="20" data-ros-class="${esc(m.id)}" value="${esc(m.class_no ?? '')}" placeholder="組" aria-label="組"
                          class="w-full bg-sky-50/70 border border-sky-200 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-700">
                        <input type="number" inputmode="numeric" min="1" max="60" data-ros-seat="${esc(m.id)}" value="${esc(m.seat_no ?? '')}" placeholder="番号" aria-label="出席番号"
                          class="w-full bg-sky-50/70 border border-sky-200 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-700">
                      </div>
                    </div>
                  ` : ''}
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-500 mb-1">🎂 誕生日（任意）</label>
                    <div class="grid grid-cols-2 gap-1.5">
                      <select data-ros-bm="${esc(m.id)}" aria-label="誕生月" class="w-full bg-pink-50/70 border border-pink-200 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-700">
                        <option value="">月（未設定）</option>
                        ${Array.from({ length: 12 }, (_, i) => i + 1).map(mo => `<option value="${mo}" ${Number(m.birth_month) === mo ? 'selected' : ''}>${mo}月</option>`).join('')}
                      </select>
                      <select data-ros-bd="${esc(m.id)}" aria-label="誕生日" class="w-full bg-pink-50/70 border border-pink-200 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-700">
                        <option value="">日（未設定）</option>
                        ${Array.from({ length: 31 }, (_, i) => i + 1).map(dy => `<option value="${dy}" ${Number(m.birth_day) === dy ? 'selected' : ''}>${dy}日</option>`).join('')}
                      </select>
                    </div>
                  </div>
                  ${!isFixedStaff ? `
                    <div class="sm:col-span-2">
                      <label class="block text-[10px] font-extrabold text-slate-500 mb-1">兼任役職（部長・副部長）</label>
                      <div class="flex items-center gap-3 flex-wrap bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-1.5">
                        ${SUB_ROLE_DEFS.map(sr => `
                          <label class="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-950 cursor-pointer select-none">
                            <input type="checkbox" data-ros-sub="${esc(m.id)}" value="${esc(sr.id)}" ${hasSubRole(sr.id, m) ? 'checked' : ''} class="rounded border-amber-300 text-amber-600">
                            <span>${esc(sr.short)}</span>
                          </label>
                        `).join('')}
                      </div>
                    </div>
                  ` : ''}
                </div>
                <div class="flex items-center justify-between gap-2 pt-1">
                  <div>
                    ${canDeleteThisRow ? `
                      <button type="button" data-ros-del="${esc(m.id)}" title="重複・誤登録アカウントを削除（顧問専用）"
                        class="ros-del-btn px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold transition">
                        🗑️ 削除
                      </button>
                    ` : ''}
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-ros-toggle="${esc(m.id)}"
                      class="ros-toggle-btn px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
                      キャンセル
                    </button>
                    <button type="button" data-ros-save="${esc(m.id)}"
                      class="ros-save-btn px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm transition">
                      💾 保存
                    </button>
                  </div>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      };

      if (listEl) {
        if (!filtered.length) {
          listEl.innerHTML = '<p class="text-center text-xs text-slate-500 py-6">該当するメンバーはいません</p>';
        } else {
          // 指導・外部スタッフ / 期生ごとにグルーピングして見出し付きで表示
          const groups = [];
          const groupMap = new Map();
          filtered.forEach(m => {
            const isStaffGrp = isNonSingingStaffProfile(m) || !m.cohort;
            const key = isStaffGrp ? 'staff' : `cohort-${m.cohort}`;
            const label = isStaffGrp ? '🏫 指導・外部スタッフ' : `🎓 ${m.cohort}期生`;
            if (!groupMap.has(key)) {
              const g = { key, label, items: [] };
              groupMap.set(key, g);
              groups.push(g);
            }
            groupMap.get(key).items.push(m);
          });

          listEl.innerHTML = groups.map(g => `
            <section class="space-y-1.5">
              <div class="flex items-center justify-between px-1">
                <h3 class="text-[11px] font-extrabold text-slate-600">${esc(g.label)}</h3>
                <span class="text-[10px] font-bold text-slate-500">${g.items.length}名</span>
              </div>
              <div class="space-y-1.5">
                ${g.items.map(renderMemberCard).join('')}
              </div>
            </section>
          `).join('');
        }

        listEl.querySelectorAll('.ros-toggle-btn').forEach(btn => btn.addEventListener('click', () => {
          const targetId = btn.dataset.rosToggle || '';
          expandedMemberId = (expandedMemberId === targetId) ? '' : targetId;
          drawRoster();
        }));

        listEl.querySelectorAll('[data-ros-status]').forEach(sel => sel.addEventListener('change', () => {
          const targetId = sel.dataset.rosStatus || '';
          const escId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
            ? CSS.escape(String(targetId))
            : String(targetId).replace(/["\\]/g, '\\$&');
          const wrap = listEl.querySelector(`[data-ros-leave-wrap="${escId}"]`);
          const isLv = sel.value === 'leave';
          wrap?.classList.toggle('hidden', !isLv);
        }));

        listEl.querySelectorAll('.ros-save-btn').forEach(btn => btn.addEventListener('click', async () => {
          if (!sb) return;
          const targetId = btn.dataset.rosSave;
          const targetMem = (db.members || []).find(x => x.id === targetId);
          if (!targetMem) return;
          const escId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
            ? CSS.escape(String(targetId))
            : String(targetId).replace(/["\\]/g, '\\$&');
          const roleSel = listEl.querySelector(`[data-ros-role="${escId}"]`);
          const partSel = listEl.querySelector(`[data-ros-part="${escId}"]`);
          const cohortSel = listEl.querySelector(`[data-ros-cohort="${escId}"]`);
          const statusSel = listEl.querySelector(`[data-ros-status="${escId}"]`);
          const leaveDateIn = listEl.querySelector(`[data-ros-leave-date="${escId}"]`);
          const nickIn = listEl.querySelector(`[data-ros-nick="${escId}"]`);
          const bmSel = listEl.querySelector(`[data-ros-bm="${escId}"]`);
          const bdSel = listEl.querySelector(`[data-ros-bd="${escId}"]`);
          const classIn = listEl.querySelector(`[data-ros-class="${escId}"]`);
          const seatIn = listEl.querySelector(`[data-ros-seat="${escId}"]`);
          const subChecks = [...listEl.querySelectorAll(`[data-ros-sub="${escId}"]`)];
          let nextClassNo = targetMem.class_no ?? null;
          let nextSeatNo = targetMem.seat_no ?? null;
          if (classIn || seatIn) {
            const rawC = String(classIn?.value ?? '').trim();
            const rawS = String(seatIn?.value ?? '').trim();
            if ((rawC && !rawS) || (!rawC && rawS)) {
              showToast('組と出席番号は両方入力してください（未設定にする場合は両方空にしてください）', 'warn');
              return;
            }
            if (rawC && rawS) {
              const cN = Number(rawC);
              const sN = Number(rawS);
              if (!Number.isInteger(cN) || cN < 1 || cN > 20 || !Number.isInteger(sN) || sN < 1 || sN > 60) {
                showToast('組（1〜20）と出席番号（1〜60）を正しく入力してください', 'warn');
                return;
              }
              nextClassNo = cN;
              nextSeatNo = sN;
            } else {
              nextClassNo = null;
              nextSeatNo = null;
            }
          }
          const rawBm = bmSel ? bmSel.value : '';
          const rawBd = bdSel ? bdSel.value : '';
          if ((rawBm && !rawBd) || (!rawBm && rawBd)) {
            showToast('誕生日は月と日を両方指定してください', 'warn');
            return;
          }
          if (rawBm && rawBd) {
            const bmN = Number(rawBm);
            const bdN = Number(rawBd);
            const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
            if (!Number.isInteger(bmN) || bmN < 1 || bmN > 12 || !Number.isInteger(bdN) || bdN < 1 || bdN > maxDays[bmN - 1]) {
              showToast(`存在しない日付です（${bmN}月${bdN}日）`, 'warn');
              return;
            }
          }
          const nextStatus = statusSel ? statusSel.value : (targetMem.member_status || 'active');
          const isNonActiveStatus = (nextStatus === 'retired' || nextStatus === 'leave');
          const nextRole = isNonActiveStatus ? 'member' : (roleSel ? roleSel.value : targetMem.role);
          const isMe = Boolean(currentUser?.id && currentUser.id === targetId);
          if (isMe && profile?.role === 'advisor' && (nextRole !== 'advisor' || isNonActiveStatus)) {
            const okDemote = await openConfirmDialog({
              title: '顧問権限の解除確認',
              message: 'ご自身の顧問権限を外すと、顧問専用機能へアクセスできなくなります。よろしいですか？',
              confirmLabel: '権限を変更する',
              cancelLabel: 'キャンセル',
              tone: 'danger',
              stackButtons: true
            });
            if (!okDemote) return;
          }
          const nextSubRoles = isNonActiveStatus
            ? []
            : (subChecks.length ? subChecks.filter(c => c.checked).map(c => c.value) : getSubRoles(targetMem));
          const nextNick = (advisorMode && nickIn) ? (nickIn.value.trim() || targetMem.nickname) : targetMem.nickname;

          if (!advisorMode && nextRole === 'accompanist' && !targetMem.cohort) {
            showToast('期生未設定メンバーへの伴奏者（外部スタッフ枠）設定は顧問のみ行えます', 'warn');
            return;
          }

          const patch = {
            role: nextRole,
            sub_roles: nextSubRoles,
            member_status: nextStatus,
            birth_month: rawBm ? Number(rawBm) : null,
            birth_day: rawBd ? Number(rawBd) : null,
            updated_at: new Date().toISOString()
          };
          if (nextStatus === 'leave' || targetMem.leave_date) {
            patch.leave_date = nextStatus === 'leave' ? ((leaveDateIn?.value || '').trim() || null) : null;
          }
          if (classIn || seatIn) {
            patch.class_no = nextClassNo;
            patch.seat_no = nextSeatNo;
          }
          if (partSel) patch.part = partSel.value || '';
          if (advisorMode && cohortSel) {
            patch.cohort = cohortSel.value ? (Number(cohortSel.value) || null) : null;
          }
          if (advisorMode) patch.nickname = nextNick;

          btn.disabled = true;
          btn.textContent = '保存中...';
          try {
            if (typeof markLocalWrite === 'function') markLocalWrite();
            const { data: updatedRows, error } = await sb.from('profiles').update(patch).eq('id', targetId).select('id');
            if (error || !updatedRows?.length) {
              showToast(`更新エラー：${error?.message || '権限不足またはDBポリシー未適用により更新されませんでした'}`, 'error');
              btn.disabled = false;
              btn.textContent = '💾 保存';
              return;
            }
            Object.assign(targetMem, patch);
            db._memberNameMap = null;
            let lostManagePerm = false;
            if (currentUser?.id === targetId && profile) {
              profile = { ...profile, ...patch };
              if (typeof writeCachedApprovedProfile === 'function') writeCachedApprovedProfile(profile);
              if (!canManageMemberRoles()) lostManagePerm = true;
            }
            if (lostManagePerm) {
              closeModal(true);
              renderView();
              showToast(`✅ 設定を保存し、権限移行のため名簿管理画面を閉じました`, 'success');
              return;
            }
            expandedMemberId = '';
            drawRoster();
            renderView();
            showToast(`✅ ${nextNick} さんの設定（${nextStatus === 'retired' ? '🎓引退・OB / ' : (nextStatus === 'leave' ? '⏸休部 / ' : '')}${getRoleLabel(nextRole)}）を保存しました`, 'success');
          } catch (err) {
            btn.disabled = false;
            btn.textContent = '💾 保存';
            showToast(`通信エラー：${err?.message || err}`, 'error');
          }
        }));

        listEl.querySelectorAll('.ros-del-btn').forEach(btn => btn.addEventListener('click', () => {
          if (!sb || !advisorMode) return;
          const targetId = btn.dataset.rosDel;
          const targetMem = (db.members || []).find(x => x.id === targetId);
          if (!targetMem) return;
          const sameNamePeers = members.filter(x => x.id !== targetMem.id && normRosterName(x.nickname) === normRosterName(targetMem.nickname));
          const otherPeers = members.filter(x => x.id !== targetMem.id);
          const defaultMergeId = sameNamePeers[0]?.id || '';
          const tStat = countMemberActivity(targetMem.id);
          const tSongCnt = (targetMem.song_parts && typeof targetMem.song_parts === 'object') ? Object.keys(targetMem.song_parts).length : 0;

          openModal(`
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm font-extrabold text-rose-800">🗑️ 重複・不要アカウントの削除確認</h2>
                <button type="button" id="ros-del-cancel-top" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold flex items-center justify-center shrink-0">×</button>
              </div>
              <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-1 text-xs">
                <p class="font-extrabold text-slate-900">削除対象：${esc(targetMem.nickname || '未設定')}${targetMem.cohort ? `（${esc(targetMem.cohort)}期生）` : ''}${targetMem.part ? ` / ${esc(targetMem.part)}` : ''}</p>
                <p class="text-[11px] text-slate-600">紐づくデータ：曲パート選択 ${tSongCnt}曲 ／ つぶやき投稿 ${tStat.memos}件 ／ 事務タスク担当 ${tStat.tasks}件</p>
                <p class="text-[10px] font-bold text-rose-700 pt-0.5">${targetMem.is_placeholder ? '※本人未登録の事前作成アカウント枠を削除します。割り当て済みのタスクがある場合は引き継ぎ先を選択できます。' : '※削除するとログインアカウント自体も消去され元に戻せません。普段使っていない方の重複アカウントかご確認ください。'}</p>
              </div>
              <div class="space-y-1">
                <label for="ros-del-merge-sel" class="block text-[11px] font-extrabold text-slate-800">🔄 投稿・欠席連絡・タスク担当の引き継ぎ先（任意・重複統合時に推奨）</label>
                <select id="ros-del-merge-sel" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                  <option value="">引き継がずに削除（空の誤登録アカウントなど）</option>
                  ${sameNamePeers.map(p => {
                    const ps = countMemberActivity(p.id);
                    const psc = (p.song_parts && typeof p.song_parts === 'object') ? Object.keys(p.song_parts).length : 0;
                    return `<option value="${esc(p.id)}" ${p.id === defaultMergeId ? 'selected' : ''}>⭐ 同名：${esc(p.nickname)}${p.cohort ? `(${p.cohort}期)` : ''}［曲${psc}/投稿${ps.memos}/タスク${ps.tasks}］へ統合</option>`;
                  }).join('')}
                  ${otherPeers.filter(p => !sameNamePeers.some(sp => sp.id === p.id)).map(p => (
                    `<option value="${esc(p.id)}">${esc(p.nickname || '未設定')}${p.cohort ? `(${p.cohort}期)` : ''}</option>`
                  )).join('')}
                </select>
              </div>
              <div class="flex flex-col-reverse gap-2.5 pt-2">
                <button type="button" id="ros-del-back-btn"
                  class="w-full min-h-[44px] py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
                  名簿へ戻る
                </button>
                <button type="button" id="ros-del-exec-btn"
                  class="w-full min-h-[44px] py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm">
                  🗑️ アカウントを削除する
                </button>
              </div>
            </div>
          `, dRoot => {
            const backToRoster = () => {
              closeModal(true);
              openMemberRosterModal();
            };
            dRoot.querySelector('#ros-del-cancel-top')?.addEventListener('click', backToRoster);
            dRoot.querySelector('#ros-del-back-btn')?.addEventListener('click', backToRoster);
            dRoot.querySelector('#ros-del-exec-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
              const mergeUid = (dRoot.querySelector('#ros-del-merge-sel')?.value || '').trim() || null;
              try {
                if (typeof markLocalWrite === 'function') markLocalWrite();
                const { data, error } = await sb.rpc('advisor_delete_member_profile', {
                  p_target_uid: targetMem.id,
                  p_merge_into_uid: mergeUid
                });
                if (error) {
                  const msg = String(error.message || '');
                  if (/advisor_delete_member_profile|does not exist|schema cache/i.test(msg)) {
                    showToast('先に Supabase SQL Editor で v20.80 マイグレーションを実行してください', 'error');
                  } else {
                    showToast(`削除エラー：${msg}`, 'error');
                  }
                  return;
                }
                if (!data?.ok) {
                  showToast(data?.error || '削除に失敗しました', 'error');
                  return;
                }
                db.members = (db.members || []).filter(x => x.id !== targetMem.id);
                db._memberNameMap = null;
                if (mergeUid) {
                  (db.memos || []).forEach(mm => { if (mm.author_id === targetMem.id) mm.author_id = mergeUid; });
                  (db.absences || []).forEach(ab => {
                    if (ab.member_id === targetMem.id) ab.member_id = mergeUid;
                    if (ab.reported_by === targetMem.id) ab.reported_by = mergeUid;
                  });
                }
                (db.adminTasks || []).forEach(tk => {
                  const replaceArr = arr => {
                    if (!Array.isArray(arr)) return [];
                    const next = arr.map(uid => (uid === targetMem.id ? mergeUid : uid)).filter(Boolean);
                    return [...new Set(next)];
                  };
                  tk.assignee_ids = replaceArr(tk.assignee_ids);
                  if (Array.isArray(tk.subtasks)) {
                    tk.subtasks.forEach(st => { st.assignee_ids = replaceArr(st.assignee_ids); });
                  }
                });
                if (ui.rosterCohortFilter === 'duplicates') {
                  const remNames = new Map();
                  (db.members || []).forEach(x => {
                    const k = normRosterName(x.nickname);
                    if (k) remNames.set(k, (remNames.get(k) || 0) + 1);
                  });
                  if (![...remNames.values()].some(v => v > 1)) ui.rosterCohortFilter = 'all';
                }
                closeModal(true);
                renderView();
                openMemberRosterModal();
                showToast(`🗑️ 「${targetMem.nickname || 'メンバー'}」の重複・不要アカウントを削除しました`, 'success');
              } catch (err) {
                showToast(`通信エラー：${err?.message || err}`, 'error');
              }
            }, { busyText: '削除中...' }));
          });
        }));
      }

      memberEditDirty = false;
      syncModalDirty();
    };

    let rosterSearchTimer = null;
    let rosterSearchComposing = false;
    const flushRosterSearch = () => {
      clearTimeout(rosterSearchTimer);
      rosterSearchQuery = searchInputEl?.value || '';
      drawRoster();
    };
    searchInputEl?.addEventListener('compositionstart', () => {
      rosterSearchComposing = true;
    });
    searchInputEl?.addEventListener('compositionend', () => {
      rosterSearchComposing = false;
      flushRosterSearch();
    });
    searchInputEl?.addEventListener('input', () => {
      if (rosterSearchComposing) return;
      clearTimeout(rosterSearchTimer);
      rosterSearchTimer = setTimeout(flushRosterSearch, 180);
    });

    const preToggleBtn = root.querySelector('#ros-precreate-toggle-btn');
    const prePanel = root.querySelector('#ros-precreate-panel');
    const preArrow = root.querySelector('#ros-precreate-arrow');
    prePanel?.addEventListener('input', syncModalDirty);
    prePanel?.addEventListener('change', syncModalDirty);
    const preKindSel = root.querySelector('#ros-pre-kind');
    const preStudentFields = root.querySelector('#ros-pre-student-fields');
    const preStatusSel = root.querySelector('#ros-pre-status');
    const preLeaveDateWrap = root.querySelector('#ros-pre-leave-date-wrap');
    const preLeaveDateIn = root.querySelector('#ros-pre-leave-date');
    preToggleBtn?.addEventListener('click', () => {
      precreateOpen = !precreateOpen;
      prePanel?.classList.toggle('hidden', !precreateOpen);
      if (preArrow) preArrow.textContent = precreateOpen ? '▲' : '▼';
    });
    preKindSel?.addEventListener('change', () => {
      const isStudent = (preKindSel.value || 'student') === 'student';
      preStudentFields?.classList.toggle('hidden', !isStudent);
    });
    preStatusSel?.addEventListener('change', () => {
      const isLv = preStatusSel.value === 'leave';
      preLeaveDateWrap?.classList.toggle('hidden', !isLv);
      if (!isLv && preLeaveDateIn) {
        preLeaveDateIn.value = '';
        syncModalDirty();
      }
    });
    root.querySelector('#ros-pre-submit-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      if (!sb || !isAdvisor()) return;
      const kind = preKindSel?.value || 'student';
      const isAdvisorPre = kind === 'advisor';
      const isExtStaff = (kind === 'trainer' || kind === 'accompanist_ext');
      const isNonStudent = isExtStaff || isAdvisorPre;
      const nick = (root.querySelector('#ros-pre-nick')?.value || '').trim();
      if (!nick) {
        showToast('氏名（フルネーム）を入力してください', 'warn');
        return;
      }
      const preRole = isAdvisorPre
        ? 'advisor'
        : (kind === 'trainer'
          ? 'trainer'
          : (kind === 'accompanist_ext' ? 'accompanist' : (root.querySelector('#ros-pre-role')?.value || 'member')));
      const preStatus = isNonStudent ? 'active' : (root.querySelector('#ros-pre-status')?.value === 'leave' ? 'leave' : 'active');
      const preLeaveDate = (!isNonStudent && preStatus === 'leave')
        ? ((root.querySelector('#ros-pre-leave-date')?.value || '').trim() || null)
        : null;
      const preCohort = isNonStudent ? null : (Number(root.querySelector('#ros-pre-cohort')?.value) || null);
      const prePart = isNonStudent ? '' : (root.querySelector('#ros-pre-part')?.value || '');
      let preClass = null;
      let preSeat = null;
      if (!isNonStudent) {
        const rawC = String(root.querySelector('#ros-pre-class')?.value ?? '').trim();
        const rawS = String(root.querySelector('#ros-pre-seat')?.value ?? '').trim();
        if ((rawC && !rawS) || (!rawC && rawS)) {
          showToast('組と出席番号は両方入力してください（未設定の場合は両方空にしてください）', 'warn');
          return;
        }
        if (rawC && rawS) {
          preClass = Number(rawC);
          preSeat = Number(rawS);
          if (!Number.isInteger(preClass) || preClass < 1 || preClass > 20 || !Number.isInteger(preSeat) || preSeat < 1 || preSeat > 60) {
            showToast('組（1〜20）と出席番号（1〜60）を正しく入力してください', 'warn');
            return;
          }
        }
      }
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const { data, error } = await sb.rpc('advisor_create_placeholder_member', {
          p_nickname: nick,
          p_role: preRole,
          p_cohort: preCohort,
          p_part: prePart,
          p_class_no: preClass,
          p_seat_no: preSeat,
          p_is_external_staff: isExtStaff,
          p_member_status: preStatus,
          p_leave_date: preLeaveDate
        });
        if (error) {
          const msg = String(error.message || '');
          if (/advisor_create_placeholder_member|does not exist|schema cache/i.test(msg)) {
            showToast('先に Supabase SQL Editor で v20.178 マイグレーションを実行してください', 'error');
          } else {
            showToast(`事前作成エラー：${msg}`, 'error');
          }
          return;
        }
        if (!data?.ok || !data?.profile) {
          showToast(data?.error || '事前作成に失敗しました', 'error');
          return;
        }
        db.members = [...(db.members || []), data.profile];
        db._memberNameMap = null;
        const nickEl = root.querySelector('#ros-pre-nick');
        const clsEl = root.querySelector('#ros-pre-class');
        const seatEl = root.querySelector('#ros-pre-seat');
        const statusEl = root.querySelector('#ros-pre-status');
        if (nickEl) nickEl.value = '';
        if (clsEl) clsEl.value = '';
        if (seatEl) seatEl.value = '';
        if (statusEl) statusEl.value = 'active';
        if (preLeaveDateIn) preLeaveDateIn.value = '';
        preLeaveDateWrap?.classList.add('hidden');
        syncModalDirty();
        drawRoster();
        renderView();
        showToast(`✅ 未登録アカウント「${nick}」を${preStatus === 'leave' ? '休部で' : ''}事前作成しました（タスク等を割り当てられます）`, 'success');
      } catch (err) {
        showToast(`通信エラー：${err?.message || err}`, 'error');
      }
    }, { busyText: '作成中...' }));

    drawRoster();
  }, { wide: true, dirtyGuard: false });
}

// ----------------------------------------------------------------------------
// 5. 認証・初回登録・有効化フロー
// ----------------------------------------------------------------------------
function hideBootStatus() {
  document.getElementById('boot-status')?.classList.add('hidden');
}

let cohortsFetchedOnAuthGate = false;

function syncSignupCohortOptions(cohorts) {
  if (!Array.isArray(cohorts) || !cohorts.length) return;
  const sorted = [...new Set(cohorts.map(Number).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  if (!sorted.length) return;
  ['su-cohort', 'act-cohort'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const currentVal = Number(sel.value);
    const defaultVal = sorted.includes(currentVal) ? currentVal : sorted[Math.max(0, sorted.length - 1)];
    sel.innerHTML = sorted.map(c => `<option value="${esc(String(c))}" ${c === defaultVal ? 'selected' : ''}>${esc(String(c))}期生</option>`).join('');
  });
}

async function tryRefreshPublicCohorts() {
  // anon の業務テーブルアクセス遮断方針に従い、未ログイン時はデフォルト期生リストを使用し認証後のみ取得する
  if (cohortsFetchedOnAuthGate || !sb || !currentUser) return;
  cohortsFetchedOnAuthGate = true;
  try {
    const { data, error } = await sb.from('app_meta').select('value').eq('key', 'cohorts').maybeSingle();
    if (!error && Array.isArray(data?.value) && data.value.length) {
      db.cohorts = data.value;
      syncSignupCohortOptions(data.value);
    }
  } catch (_) {}
}

const PROFILE_CACHE_PREFIX = 'choirlog_cached_profile_';
let _authStateSubscription = null;
let _manualSignOutInProgress = false;
let _startupPopupTimer = null;

function readCachedApprovedProfile(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (parsed && parsed.id === uid && parsed.is_approved) ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeCachedApprovedProfile(prof) {
  if (!prof?.id || !prof.is_approved) return;
  try {
    const safeProf = {
      id: prof.id,
      nickname: prof.nickname || '部員',
      part: prof.part || '',
      cohort: prof.cohort ?? null,
      class_no: prof.class_no ?? null,
      seat_no: prof.seat_no ?? null,
      role: prof.role || 'member',
      sub_roles: Array.isArray(prof.sub_roles) ? prof.sub_roles : [],
      member_status: prof.member_status || 'active',
      leave_date: prof.leave_date ?? null,
      song_parts: (prof.song_parts && typeof prof.song_parts === 'object') ? prof.song_parts : {},
      is_approved: true,
      birth_month: prof.birth_month ?? null,
      birth_day: prof.birth_day ?? null,
      calendar_mark: prof.calendar_mark ?? null
    };
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${prof.id}`, JSON.stringify(safeProf));
  } catch (_) {}
}

function clearCachedApprovedProfile(uid) {
  if (!uid) return;
  try { localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`); } catch (_) {}
}

function clearSensitiveClientStorageOnLogout(uid) {
  if (uid) clearCachedApprovedProfile(uid);
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith(PROFILE_CACHE_PREFIX)
        || k.startsWith('choirlog_rep_cache')
        || k.startsWith('choirlog_repertoire_cache')
        || k.startsWith('choirlog_daily_task_rem')
        || k.startsWith('choirlog_draft_')
        || k === 'choirlog_default_origin'
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  } catch (_) {}
  try { sessionStorage.clear(); } catch (_) {}
  try {
    if (typeof window !== 'undefined') delete window.__ADV_DOC_PREFILL__;
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.clearRecordDraftTimer === 'function') {
      window.clearRecordDraftTimer();
    }
    if (typeof window !== 'undefined' && typeof window.clearAllPendingRecordingBackups === 'function') {
      window.clearAllPendingRecordingBackups();
    } else if (typeof indexedDB !== 'undefined' && indexedDB && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase('choirlog_rec_backup_db');
    }
  } catch (_) {}
  try {
    if (navigator && 'clearAppBadge' in navigator && typeof navigator.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {});
    }
  } catch (_) {}
}

function closeAllOverlaysOnSignOut() {
  if (typeof closeModal === 'function') closeModal(true, { skipStack: true });
  if (typeof closeDrawer === 'function') closeDrawer();
  if (typeof closeNotifPanel === 'function') closeNotifPanel();
  if (typeof closePushGuideModal === 'function') closePushGuideModal({ withCooldown: false });
  const promptEl = document.getElementById('prompt-sheet-overlay');
  if (promptEl) {
    if (typeof promptEl._confirmCancel === 'function') promptEl._confirmCancel();
    else promptEl.remove();
  }
  const confirmEl = document.getElementById('confirm-sheet-overlay');
  if (confirmEl) {
    if (typeof confirmEl._confirmCancel === 'function') confirmEl._confirmCancel();
    else confirmEl.remove();
  }
  document.getElementById('confirm-sheet-overlay')?.remove();
  document.getElementById('claim-confirm-overlay')?.remove();
  document.getElementById('memo-editor-overlay')?.remove();
  document.getElementById('ven-sheet-backdrop')?.remove();
  if (typeof ui === 'object' && ui) ui.modalStack = [];
  if (typeof resetAllBodyScrollLocks === 'function') resetAllBodyScrollLocks();
  else if (typeof document !== 'undefined' && document.body) document.body.style.overflow = '';
}

async function performAppLogout() {
  const prevUid = currentUser?.id || '';
  _manualSignOutInProgress = true;
  closeAllOverlaysOnSignOut();
  try {
    if (typeof detachPushSubscriptionOnLogout === 'function') await detachPushSubscriptionOnLogout();
    if (sb) await sb.auth.signOut();
  } catch (_) {
    // 無視
  } finally {
    _manualSignOutInProgress = false;
  }
  clearSensitiveClientStorageOnLogout(prevUid);
  currentUser = null;
  profile = null;
  if (typeof resetSessionState === 'function') resetSessionState();
  showAuthGate('login');
}

function syncCustomConfigBanners() {
  const isCustom = typeof isCustomSupabaseConfigActive === 'function' && isCustomSupabaseConfigActive();
  document.getElementById('custom-cfg-gate-banner')?.classList.toggle('hidden', !isCustom);
  document.getElementById('custom-cfg-app-banner')?.classList.toggle('hidden', !isCustom);
}

async function resetToDefaultSupabaseConfig() {
  await performAppLogout();
  saveStoredConfig('', '');
  initSupabaseClient();
  attachAuthStateListener();
  cohortsFetchedOnAuthGate = false;
  const applied = getStoredConfig();
  const urlIn = document.getElementById('cfg-url');
  const keyIn = document.getElementById('cfg-key');
  if (urlIn) urlIn.value = applied.url;
  if (keyIn) keyIn.value = applied.key;
  syncCustomConfigBanners();
  showAuthGate('login');
  showToast('初期接続先へ戻しました', 'success');
}

function attachAuthStateListener() {
  if (_authStateSubscription && typeof _authStateSubscription.unsubscribe === 'function') {
    try { _authStateSubscription.unsubscribe(); } catch (_) {}
    _authStateSubscription = null;
  }
  if (!sb?.auth || typeof sb.auth.onAuthStateChange !== 'function') return;
  const res = sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      if (_manualSignOutInProgress) return;
      const hadActiveUser = Boolean(currentUser || profile);
      const prevUid = currentUser?.id || '';
      closeAllOverlaysOnSignOut();
      clearSensitiveClientStorageOnLogout(prevUid);
      currentUser = null;
      profile = null;
      if (typeof resetSessionState === 'function') resetSessionState();
      showAuthGate('login');
      if (hadActiveUser) {
        showToast('セッションが終了したため再ログインしてください', 'warn');
      }
    } else if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session?.user) {
      currentUser = session.user;
    }
  });
  _authStateSubscription = res?.data?.subscription || null;
}

function isAnyOverlayPopupOpen() {
  if (document.getElementById('prompt-sheet-overlay') || document.getElementById('confirm-sheet-overlay')) return true;
  const modalOverlay = document.getElementById('modal-overlay');
  if (modalOverlay && !modalOverlay.classList.contains('hidden')) return true;
  if (document.getElementById('push-guide-modal')) return true;
  const notifPanel = document.getElementById('notif-panel');
  if (notifPanel && !notifPanel.classList.contains('hidden')) return true;
  const drawerOverlay = document.getElementById('drawer-overlay');
  if (drawerOverlay && !drawerOverlay.classList.contains('hidden')) return true;
  return false;
}

function scheduleStartupPopupSequence({ skipAutoPopups = false } = {}) {
  if (_startupPopupTimer) {
    clearTimeout(_startupPopupTimer);
    _startupPopupTimer = null;
  }
  if (skipAutoPopups) return;
  _startupPopupTimer = setTimeout(async () => {
    _startupPopupTimer = null;
    if (!currentUser || !profile?.is_approved) return;
    if (isAnyOverlayPopupOpen()) return;
    if (typeof shouldAutoOpenWelcomeTutorial === 'function' && shouldAutoOpenWelcomeTutorial()) {
      if (!ui._tutorialAutoChecked) {
        ui._tutorialAutoChecked = true;
        openTutorialModal({ autoOpen: true });
      }
      return;
    }
    if (typeof maybeShowDailyAdminTaskReminder === 'function') {
      const openedReminder = maybeShowDailyAdminTaskReminder();
      if (openedReminder || isAnyOverlayPopupOpen()) return;
    }
    if (typeof maybeAutoOpenPushPrompt === 'function') {
      await maybeAutoOpenPushPrompt();
    }
  }, 650);
}

function showAuthGate(mode = 'login') {
  hideBootStatus();
  syncCustomConfigBanners();
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('auth-gate')?.classList.remove('hidden');
  document.getElementById('login-form')?.classList.toggle('hidden', mode !== 'login');
  document.getElementById('signup-form')?.classList.toggle('hidden', mode !== 'signup');
  document.getElementById('activate-form')?.classList.toggle('hidden', mode !== 'activate');
  document.getElementById('auth-retry-box')?.classList.toggle('hidden', mode !== 'retry');
  document.getElementById('auth-mode-tabs')?.classList.toggle('hidden', mode === 'activate' || mode === 'retry');

  const loginTab = document.getElementById('tab-login-btn');
  const signupTab = document.getElementById('tab-signup-btn');
  if (loginTab) loginTab.className = `py-2 rounded-xl text-xs font-extrabold ${mode === 'login' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}`;
  if (signupTab) signupTab.className = `py-2 rounded-xl text-xs font-extrabold ${mode === 'signup' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}`;

  if (Array.isArray(db.cohorts) && db.cohorts.length) {
    syncSignupCohortOptions(db.cohorts);
  }
  if (mode === 'signup' || mode === 'activate') {
    tryRefreshPublicCohorts();
  }
}

async function enterAppShell() {
  hideBootStatus();
  syncCustomConfigBanners();
  document.getElementById('auth-gate')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');
  const hdrDate = document.getElementById('hdr-date');
  const hdrDesktopDate = document.getElementById('hdr-desktop-date');
  const hdrProf = document.getElementById('hdr-profile-btn');
  if (hdrDate && typeof formatTodayHeader === 'function') hdrDate.textContent = formatTodayHeader();
  if (hdrDesktopDate && typeof formatJPDate === 'function') hdrDesktopDate.textContent = `📅 ${formatJPDate(getTodayISO())}`;
  if (hdrProf && profile?.nickname) {
    const rIcon = typeof getRoleIcon === 'function' ? getRoleIcon(profile?.role) : '👤';
    hdrProf.textContent = `${rIcon} ${profile.nickname}`;
  }
  if (typeof ensureNotifBell === 'function') ensureNotifBell();
  const mainRoot = document.getElementById('main-root');
  if (mainRoot && !mainRoot.childElementCount) {
    mainRoot.innerHTML = renderMainSkeletonHTML('最新の練習計画を同期しています…');
  }
  try {
    await loadAllData();
  } catch (err) {
    console.warn('[enterAppShell loadAllData]', err);
    showToast('データ同期に失敗しました。通信環境を確認し再試行してください', 'error');
  }
  if (profile?.is_approved) writeCachedApprovedProfile(profile);
  let pendingNotifTarget = null;
  if (typeof setupRealtimeAndVisibilitySync === 'function') {
    setupRealtimeAndVisibilitySync();
    if (typeof initNotifications === 'function') {
      pendingNotifTarget = initNotifications({ skipDeepLinkRender: true, skipAutoPushPopup: true });
    }
  }
  renderView();
  scheduleBackgroundScriptPrefetch();
  if (pendingNotifTarget && typeof scrollToNotificationTarget === 'function') {
    ensureTabScriptsLoaded(ui.tab).finally(() => {
      scrollToNotificationTarget(pendingNotifTarget);
    });
  }
  const mustSetLecSymbol = typeof needsExternalLecturerSymbolSetup === 'function' && needsExternalLecturerSymbolSetup(profile);
  scheduleStartupPopupSequence({ skipAutoPopups: Boolean(pendingNotifTarget || mustSetLecSymbol) });
  if (mustSetLecSymbol && typeof openMandatoryLecturerSymbolGateModal === 'function') {
    openMandatoryLecturerSymbolGateModal();
  }
  if (typeof maybeAutoCheckGoogleCalendarSync === 'function') {
    setTimeout(() => { maybeAutoCheckGoogleCalendarSync(); }, 1500);
  }
}

function openMandatoryLecturerSymbolGateModal() {
  if (!currentUser || !profile?.is_approved) return;
  if (typeof needsExternalLecturerSymbolSetup !== 'function' || !needsExternalLecturerSymbolSetup(profile)) return;
  if (ui._lecSymbolGateOpen) return;
  ui._lecSymbolGateOpen = true;
  const presets = ['☘', '🎵', '🎹', '🌸', '⭐', '🗣️', '🎶', '🔔'];
  openModal(`
    <form id="lec-symbol-gate-form" class="space-y-3.5">
      <div class="space-y-1">
        <h2 class="text-base font-extrabold text-slate-900">🎓 カレンダー表示記号の設定（必須）</h2>
        <p class="text-xs text-slate-600 leading-relaxed">
          外部講師の方は、ご自身の<strong>カレンダー表示記号</strong>を設定しないと先に進めません。ここで設定した記号は、顧問の承認後にGoogleカレンダー・練習予定・出勤簿へ自動連携されます。
        </p>
      </div>
      <div class="space-y-2">
        <span class="block text-[11px] font-extrabold text-slate-700">おすすめ記号（タップで選択）</span>
        <div class="flex flex-wrap gap-1.5">
          ${presets.map(sym => `
            <button type="button" data-lec-sym-preset="${esc(sym)}"
              class="lec-sym-preset-btn min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-base font-bold transition">
              ${esc(sym)}
            </button>
          `).join('')}
        </div>
      </div>
      <div>
        <label for="lec-gate-mark" class="block text-[11px] font-extrabold text-slate-700 mb-1">あなたの記号（絵文字・1〜16文字）*</label>
        <input id="lec-gate-mark" type="text" required maxlength="16" placeholder="例：☘ / 🎵 / 🐉"
          class="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-indigo-300 text-sm font-extrabold text-slate-900">
        <p id="lec-gate-err" class="hidden mt-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 p-2 rounded-xl"></p>
      </div>
      <div class="space-y-2 pt-1">
        <button type="submit" id="lec-gate-save-btn"
          class="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          ✅ この記号を設定してはじめる
        </button>
        <button type="button" id="lec-gate-logout-btn"
          class="w-full min-h-[44px] py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold">
          別のアカウントで入り直す（ログアウト）
        </button>
      </div>
    </form>
  `, root => {
    const markIn = root.querySelector('#lec-gate-mark');
    const errEl = root.querySelector('#lec-gate-err');
    root.querySelectorAll('.lec-sym-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (markIn) markIn.value = btn.dataset.lecSymPreset || '';
        errEl?.classList.add('hidden');
      });
    });
    root.querySelector('#lec-gate-logout-btn')?.addEventListener('click', async () => {
      ui._lecSymbolGateOpen = false;
      ui.modalLockClose = false;
      await performAppLogout();
    });
    root.querySelector('#lec-symbol-gate-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      errEl?.classList.add('hidden');
      const mark = String(markIn?.value || '').trim();
      if (!mark) {
        if (errEl) {
          errEl.textContent = 'カレンダー表示記号を入力してください';
          errEl.classList.remove('hidden');
        }
        return;
      }
      const btn = root.querySelector('#lec-gate-save-btn');
      if (btn) { btn.disabled = true; btn.textContent = '保存中...'; }
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        let savedOk = false;
        const { data, error } = await sb.rpc('save_my_lecturer_calendar_mark', { p_calendar_mark: mark });
        if (!error && data?.ok) {
          savedOk = true;
        } else if (error && /save_my_lecturer_calendar_mark|does not exist|schema cache/i.test(String(error.message || ''))) {
          const fb = await sb.from('profiles').update({ calendar_mark: mark, updated_at: new Date().toISOString() }).eq('id', currentUser.id).select('id');
          if (fb.error || !fb.data?.length) throw (fb.error || new Error('記号の保存に失敗しました'));
          savedOk = true;
        } else {
          throw new Error(error?.message || data?.error || '記号の保存に失敗しました');
        }
        if (savedOk) {
          profile = { ...(profile || {}), calendar_mark: mark };
          const meInMembers = (db.members || []).find(m => m.id === currentUser.id);
          if (meInMembers) meInMembers.calendar_mark = mark;
          writeCachedApprovedProfile(profile);
          ui._lecSymbolGateOpen = false;
          ui.modalLockClose = false;
          closeModal(true);
          ui.tab = 'lecturerRequests';
          renderView();
          showToast(`✅ カレンダー記号「${mark}」を設定しました！来校日の申請が行えます`, 'success');
        }
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || String(err);
          errEl.classList.remove('hidden');
        }
      } finally {
        if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '✅ この記号を設定してはじめる'; }
      }
    });
  }, { lockClose: true, fixedLayout: true });
}

function renderLecturerRequestsView() {
  const isAdv = isAdvisor();
  const isExt = typeof isExternalLecturerProfile === 'function' && isExternalLecturerProfile();
  if (!isAdv && !isExt) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">外部講師・顧問専用画面です。</div>';
  }
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const myMark = String(profile?.calendar_mark || '').trim();
  const list = [...(db.lecturerVisitRequests || [])]
    .filter(r => r && (isAdv || r.lecturer_user_id === currentUser?.id))
    .sort((a, b) => String(b.target_date || '').localeCompare(String(a.target_date || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const pendingCount = list.filter(r => r.status === 'pending').length;
  const approvedCount = list.filter(r => r.status === 'approved').length;

  const stBadge = st => {
    if (st === 'approved') return '<span class="px-2 py-0.5 rounded-lg bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">✅ 承認済（予定・カレンダー反映済）</span>';
    if (st === 'rejected') return '<span class="px-2 py-0.5 rounded-lg bg-rose-100 border border-rose-200 text-rose-800 text-[10px] font-extrabold">↩️ 見送り・日程調整</span>';
    return '<span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold">⏳ 承認待ち（申請中）</span>';
  };

  return `
    <div class="space-y-3 animate-fade">
      <section class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 to-indigo-950 text-white shadow-sm flex flex-wrap items-center justify-between gap-2.5">
        <div class="space-y-0.5 min-w-0">
          <h2 class="text-base font-extrabold">🎓 特別講師 来校日の申請・履歴</h2>
          <p class="text-[11px] text-indigo-100">
            ${isExt ? `カレンダー記号：<strong class="text-amber-300">${esc(myMark || '未設定')}</strong> ／ ` : ''}申請中 ${pendingCount}件・承認済 ${approvedCount}件
          </p>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${isExt ? '<button type="button" id="lvr-edit-mark-btn" class="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold">記号を変更</button>' : ''}
          ${isAdv ? '<button type="button" id="lvr-jump-advdocs-btn" class="min-h-[44px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold">顧問事務で承認・管理 ›</button>' : ''}
        </div>
      </section>

      ${isExt ? `
        <form id="lec-visit-req-form" class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
          <h3 class="text-sm font-extrabold text-slate-900">📩 新しい来校日を申請する</h3>
          <p class="text-[11px] text-slate-600 bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
            ※申請中は顧問の先生にのみ届き、<strong>カレンダー・予定・会計・タスクには正式な予定として表示されません</strong>。顧問が承認すると自動で反映されます。
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label for="lvr-date" class="block text-xs font-extrabold text-slate-700 mb-1">来校希望日 *</label>
              <input id="lvr-date" type="date" required value="${esc(todayIso)}" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label for="lvr-kind" class="block text-xs font-extrabold text-slate-700 mb-1">区分</label>
              <select id="lvr-kind" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="normal">通常指導</option>
                <option value="concert">本番・ホール合わせ</option>
              </select>
            </div>
          </div>
          <div class="space-y-1.5">
            <span class="block text-xs font-extrabold text-slate-700">時間帯（任意・空欄で終日／時間未定）</span>
            <div class="flex flex-wrap gap-1.5">
              ${[
                { l: '6限後 15:35〜17:00', s: '15:35', e: '17:00' },
                { l: '7限後 16:35〜18:00', s: '16:35', e: '18:00' },
                { l: '休日午前 09:30〜12:30', s: '09:30', e: '12:30' },
                { l: '休日午後 13:00〜16:00', s: '13:00', e: '16:00' },
                { l: '終日・未定', s: '', e: '' }
              ].map(p => `<button type="button" class="lvr-time-preset px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 border border-slate-200 text-[11px] font-bold text-slate-700" data-start="${p.s}" data-end="${p.e}">${esc(p.l)}</button>`).join('')}
            </div>
            <div class="grid grid-cols-2 gap-2">
              <input id="lvr-start" type="time" aria-label="開始時刻" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="lvr-end" type="time" aria-label="終了時刻" class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>
          <div>
            <label for="lvr-note" class="block text-xs font-extrabold text-slate-700 mb-1">メモ・連絡事項（任意）</label>
            <textarea id="lvr-note" rows="2" maxlength="300" placeholder="例：発声中心で1時間半希望 / 定演曲合わせ" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"></textarea>
          </div>
          <button type="submit" id="lvr-submit-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
            📩 この日程で来校を申請する
          </button>
        </form>
      ` : ''}

      <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <h3 class="text-sm font-extrabold text-slate-900">📋 申請履歴（${list.length}件）</h3>
        ${list.length === 0
          ? '<p class="text-xs text-slate-500 text-center py-6">まだ来校申請はありません</p>'
          : `<div class="space-y-2">
              ${list.map(r => `
                <div class="p-3 rounded-2xl border ${r.status === 'pending' ? 'bg-amber-50/50 border-amber-200' : (r.status === 'approved' ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200')} space-y-1.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-sm font-extrabold text-slate-900">${esc(typeof formatJPDate === 'function' ? formatJPDate(r.target_date) : r.target_date)}</span>
                      <span class="text-xs font-bold text-slate-700">${r.start_time && r.end_time ? `${esc(r.start_time)}〜${esc(r.end_time)}` : '終日・時間未定'}</span>
                      <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">${r.visit_kind === 'concert' ? '本番' : (r.visit_kind === 'custom' ? '特別' : '通常')}</span>
                    </div>
                    ${stBadge(r.status)}
                  </div>
                  ${r.request_note ? `<p class="text-xs text-slate-700 whitespace-pre-wrap break-words">${esc(r.request_note)}</p>` : ''}
                  ${r.advisor_comment ? `<p class="text-[11px] font-bold text-indigo-900 bg-indigo-50/80 border border-indigo-200 rounded-xl px-2.5 py-1.5">🏫 顧問コメント：${esc(r.advisor_comment)}</p>` : ''}
                  ${r.status === 'pending' && (isAdv || r.lecturer_user_id === currentUser?.id) ? `
                    <div class="flex justify-end">
                      <button type="button" data-lvr-cancel="${esc(r.id)}" class="lvr-cancel-btn min-h-[44px] px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-extrabold">取り消す</button>
                    </div>
                  ` : ''}
                </div>
              `).join('')}
            </div>`
        }
      </section>
    </div>
  `;
}

function bindLecturerRequestsView() {
  document.getElementById('lvr-edit-mark-btn')?.addEventListener('click', () => openProfileModal());
  document.getElementById('lvr-jump-advdocs-btn')?.addEventListener('click', () => {
    window.__ADV_DOC_PREFILL__ = { jumpFromTask: true, subTab: 'lecturer' };
    navigate('advisorDocs');
  });
  document.querySelectorAll('.lvr-time-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = document.getElementById('lvr-start');
      const e = document.getElementById('lvr-end');
      if (s) s.value = btn.dataset.start || '';
      if (e) e.value = btn.dataset.end || '';
    });
  });
  document.getElementById('lec-visit-req-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) return;
    const btn = document.getElementById('lvr-submit-btn');
    if (btn?.disabled) return;
    const targetDate = String(document.getElementById('lvr-date')?.value || '').trim();
    const visitKind = String(document.getElementById('lvr-kind')?.value || 'normal');
    const startTime = String(document.getElementById('lvr-start')?.value || '').trim();
    const endTime = String(document.getElementById('lvr-end')?.value || '').trim();
    const requestNote = String(document.getElementById('lvr-note')?.value || '').trim();
    if (!targetDate) { showToast('来校希望日を選択してください', 'warn'); return; }
    if ((startTime && !endTime) || (!startTime && endTime)) {
      showToast('開始時刻と終了時刻は両方入力してください（終日の場合は両方空欄）', 'warn');
      return;
    }
    if (startTime && endTime && endTime <= startTime) {
      showToast('終了時刻は開始時刻より後の時刻を入力してください', 'warn');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '申請送信中...'; }
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data, error } = await sb.rpc('submit_lecturer_visit_request', {
        p_target_date: targetDate,
        p_start_time: startTime,
        p_end_time: endTime,
        p_visit_kind: visitKind,
        p_request_note: requestNote
      });
      if (error) {
        const msg = String(error.message || '');
        if (/submit_lecturer_visit_request|does not exist|schema cache/i.test(msg)) {
          showToast('先に Supabase SQL Editor で v20.174 マイグレーションを実行してください', 'error');
        } else {
          showToast(`申請エラー：${msg}`, 'error');
        }
        return;
      }
      if (!data?.ok || !data?.request) {
        showToast(data?.error || '申請に失敗しました', 'error');
        return;
      }
      db.lecturerVisitRequests = [data.request, ...(db.lecturerVisitRequests || []).filter(x => x?.id !== data.request.id)];
      renderView();
      showToast('📩 来校申請を送信しました（顧問の承認後に予定・カレンダーへ反映されます）', 'success');
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '📩 この日程で来校を申請する'; }
    }
  });
  document.querySelectorAll('.lvr-cancel-btn').forEach(btn => {
    btn.addEventListener('click', () => withButtonLock(btn, async () => {
      const reqId = btn.dataset.lvrCancel || '';
      if (!reqId || !sb) return;
      const ok = await openConfirmDialog({
        title: '来校申請を取り消しますか？',
        message: '承認待ちの来校申請を取り消して削除します。',
        confirmLabel: '取り消す',
        cancelLabel: '戻る',
        tone: 'danger'
      });
      if (!ok) return;
      const { data, error } = await sb.rpc('cancel_my_lecturer_visit_request', { p_request_id: reqId });
      if (error || !data?.ok) {
        showToast(error?.message || data?.error || '取り消しに失敗しました', 'error');
        return;
      }
      db.lecturerVisitRequests = (db.lecturerVisitRequests || []).filter(x => String(x?.id) !== String(reqId));
      renderView();
      showToast('来校申請を取り消しました', 'success');
    }, { busyText: '取消中...' }));
  });
}

if (typeof window !== 'undefined') {
  window.openMandatoryLecturerSymbolGateModal = openMandatoryLecturerSymbolGateModal;
  window.ChoirViews = window.ChoirViews || {};
  window.ChoirViews.lecturerRequests = {
    title: '🎓 特別講師 来校日の申請',
    render: renderLecturerRequestsView,
    bind: bindLecturerRequestsView
  };
}

async function loadOrPromptProfile(user) {
  currentUser = user;
  let { data, error } = await sb
    .from('profiles')
    .select('id, nickname, part, cohort, class_no, seat_no, role, sub_roles, member_status, leave_date, song_parts, is_approved, is_placeholder, birth_month, birth_day, calendar_mark, updated_at')
    .eq('id', user.id)
    .maybeSingle();
  if (error && /is_placeholder|leave_date/i.test(String(error.message || ''))) {
    const retry = await sb
      .from('profiles')
      .select('id, nickname, part, cohort, class_no, seat_no, role, sub_roles, member_status, song_parts, is_approved, birth_month, birth_day, calendar_mark, updated_at')
      .eq('id', user.id)
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }
  if (error) {
    console.warn('[ChoirLog profile fetch warning]', error);
    const errText = `${error.code || ''} ${error.message || ''}`;
    if (/JWT|invalid claim|refresh_token|not authenticated|PGRST301/i.test(errText)) {
      await performAppLogout();
      const loginErr = document.getElementById('login-err');
      if (loginErr) {
        loginErr.textContent = 'セッションの有効期限が切れました。もう一度ログインしてください。';
        loginErr.classList.remove('hidden');
      }
      return;
    }
    const cached = readCachedApprovedProfile(user.id);
    if (cached && cached.is_approved) {
      profile = cached;
      showToast('通信が不安定なため前回のプロフィール情報で起動しました', 'warn');
      await enterAppShell();
      return;
    }
    const retryMsg = document.getElementById('auth-retry-msg');
    if (retryMsg) {
      retryMsg.textContent = '電波状況を確認して「再試行する」を押してください（オフライン時は通信回復後に再開できます）。';
    }
    showAuthGate('retry');
    return;
  }
  if (data && data.is_approved) {
    profile = data;
    writeCachedApprovedProfile(data);
    await enterAppShell();
  } else {
    profile = data || null;
    showAuthGate('activate');
    if (data) {
      const nickEl = document.getElementById('act-nick');
      if (nickEl && data.nickname && !['部員', '顧問', 'ボイストレーナー', '伴奏者'].includes(data.nickname)) {
        nickEl.value = data.nickname;
      }
      if (['advisor', 'trainer'].includes(data.role) || (data.role === 'accompanist' && data.cohort == null)) {
        document.getElementById('act-type-staff')?.click();
        const staffSel = document.getElementById('act-staff-role');
        if (staffSel) staffSel.value = data.role;
      } else {
        document.getElementById('act-type-member')?.click();
        const cohSel = document.getElementById('act-cohort');
        if (cohSel && data.cohort) cohSel.value = String(data.cohort);
        const roleSel = document.getElementById('act-role');
        if (roleSel && roleSel.querySelector(`option[value="${data.role}"]`)) {
          roleSel.value = data.role;
        }
      }
    }
  }
}

/**
 * Supabase Auth の英語エラーメッセージを部員向けの分かりやすい日本語へ変換する
 */
function translateAuthError(rawMsg) {
  const m = String(rawMsg || '');
  if (/Invalid login credentials/i.test(m)) {
    return 'メールアドレスまたはパスワードが正しくありません（未登録の方は「✨ 初回登録」タブから登録してください）';
  }
  if (/User already registered/i.test(m)) {
    return 'このメールアドレスは既に登録されています。「🔑 ログイン」タブからログインするか、パスワードを忘れた場合は顧問の先生へ連絡してください。';
  }
  if (/Password should be at least/i.test(m)) {
    return 'パスワードは6文字以上で入力してください';
  }
  if (/Unable to validate email address|invalid format/i.test(m)) {
    return 'メールアドレスの形式が正しくありません';
  }
  return m || '認証エラーが発生しました';
}

function promptPlaceholderClaimDecision(candidates) {
  return new Promise(resolve => {
    document.getElementById('claim-confirm-overlay')?.remove();
    const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
    if (!list.length) { resolve({ action: 'skip', placeholderId: null }); return; }

    const overlay = document.createElement('div');
    overlay.id = 'claim-confirm-overlay';
    overlay.className = 'fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 overflow-y-auto';
    overlay.style.zIndex = 'var(--z-confirm, 60)';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    overlay.innerHTML = `
      <div class="w-full max-w-sm bg-white rounded-3xl shadow-2xl p-5 space-y-3 my-auto">
        <div class="space-y-1">
          <h2 class="text-sm font-extrabold text-slate-900">🙋 これあなたですか？（事前作成アカウントの確認）</h2>
          <p class="text-[11px] text-slate-600 leading-relaxed">
            顧問の先生が先に作成したアカウントが見つかりました。あなた本人の場合は選択して紐づけると、すでに割り当てられているタスクや記録がそのまま引き継がれます。
          </p>
        </div>
        <div class="space-y-2">
          ${list.map((c, idx) => {
            const subInfo = [
              c.cohort ? `${c.cohort}期生` : '指導・伴奏スタッフ',
              (c.class_no || c.seat_no) ? `${c.class_no ? `${c.class_no}組` : '?組'}${c.seat_no ? `${c.seat_no}番` : '?番'}` : '',
              c.part || '',
              getRoleLabel(c.role)
            ].filter(Boolean).join(' ／ ');
            const taskCnt = Number(c.task_count) || 0;
            return `
              <label class="flex items-start gap-2.5 p-3 rounded-2xl border ${idx === 0 ? 'border-indigo-400 bg-indigo-50/70' : 'border-slate-200 bg-slate-50'} cursor-pointer">
                <input type="radio" name="claim-ph-choice" value="${esc(c.id)}" ${idx === 0 ? 'checked' : ''} class="mt-1 shrink-0">
                <div class="min-w-0 flex-1 space-y-0.5">
                  <p class="text-sm font-extrabold text-slate-900 break-words">${esc(c.nickname || '未設定')}</p>
                  <p class="text-[10px] font-bold text-slate-600">${esc(subInfo)}</p>
                  <p class="text-[10px] font-extrabold ${taskCnt > 0 ? 'text-amber-800' : 'text-slate-500'}">📋 割当済タスク ${taskCnt}件</p>
                </div>
              </label>
            `;
          }).join('')}
        </div>
        <div class="space-y-2 pt-1">
          <button type="button" id="claim-confirm-yes-btn"
            class="w-full min-h-[44px] py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
            🔗 はい、私です（タスク・記録を引き継いで登録）
          </button>
          <button type="button" id="claim-confirm-new-btn"
            class="w-full min-h-[44px] py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold">
            ➕ いいえ、別人として新しく登録する
          </button>
          <button type="button" id="claim-confirm-cancel-btn"
            class="w-full min-h-[44px] py-2 px-3 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-xs font-bold">
            キャンセル（入力内容を修正する）
          </button>
        </div>
      </div>
    `;

    const finish = result => {
      overlay.remove();
      resolve(result);
    };
    overlay.querySelectorAll('input[name="claim-ph-choice"]').forEach(r => {
      r.addEventListener('change', () => {
        overlay.querySelectorAll('input[name="claim-ph-choice"]').forEach(inp => {
          const lbl = inp.closest('label');
          if (!lbl) return;
          lbl.className = inp.checked
            ? 'flex items-start gap-2.5 p-3 rounded-2xl border border-indigo-400 bg-indigo-50/70 cursor-pointer'
            : 'flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer';
        });
      });
    });
    overlay.querySelector('#claim-confirm-yes-btn')?.addEventListener('click', () => {
      const picked = overlay.querySelector('input[name="claim-ph-choice"]:checked')?.value || list[0]?.id || null;
      finish(picked ? { action: 'claim', placeholderId: picked } : { action: 'cancel', placeholderId: null });
    });
    overlay.querySelector('#claim-confirm-new-btn')?.addEventListener('click', () => {
      finish({ action: 'skip', placeholderId: null });
    });
    overlay.querySelector('#claim-confirm-cancel-btn')?.addEventListener('click', () => {
      finish({ action: 'cancel', placeholderId: null });
    });

    document.body.appendChild(overlay);
  });
}

function bindAuthEvents() {
  // ロゴ5回タップで管理者用の接続設定を開く隠しトリガー
  let secretTap = 0;
  document.getElementById('secret-cfg-trigger')?.addEventListener('click', () => {
    secretTap++;
    if (secretTap >= 5) {
      const cfg = getStoredConfig();
      document.getElementById('cfg-url').value = cfg.url;
      document.getElementById('cfg-key').value = cfg.key;
      document.getElementById('cfg-box').classList.remove('hidden');
    }
  });

  document.getElementById('cfg-save-btn')?.addEventListener('click', () => {
    const u = document.getElementById('cfg-url')?.value.trim() || '';
    const k = document.getElementById('cfg-key')?.value.trim() || '';
    const errEl = document.getElementById('cfg-err');
    if (errEl) errEl.classList.add('hidden');
    const isUrlAllowed = typeof isAllowedSupabaseUrl === 'function' ? isAllowedSupabaseUrl(u) : /^https:\/\//i.test(u);
    if ((u && !isUrlAllowed) || (Boolean(u) !== Boolean(k))) {
      if (errEl) {
        errEl.textContent = 'https:// から始まるURLとキーを両方入力してください（空欄で保存すると初期接続先に戻ります）';
        errEl.classList.remove('hidden');
      }
      return;
    }
    saveStoredConfig(u, k);
    initSupabaseClient();
    attachAuthStateListener();
    cohortsFetchedOnAuthGate = false;
    const applied = getStoredConfig();
    const urlIn = document.getElementById('cfg-url');
    const keyIn = document.getElementById('cfg-key');
    if (urlIn) urlIn.value = applied.url;
    if (keyIn) keyIn.value = applied.key;
    syncCustomConfigBanners();
    showToast(u ? '接続先を保存しました' : '初期接続先にリセットしました', 'success');
  });

  document.getElementById('reset-custom-cfg-gate-btn')?.addEventListener('click', () => {
    resetToDefaultSupabaseConfig();
  });
  document.getElementById('reset-custom-cfg-app-btn')?.addEventListener('click', () => {
    resetToDefaultSupabaseConfig();
  });

  document.getElementById('tab-login-btn')?.addEventListener('click', () => showAuthGate('login'));
  document.getElementById('tab-signup-btn')?.addEventListener('click', () => showAuthGate('signup'));

  document.querySelectorAll('.append-domain-btn').forEach(btn => btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.dataset.appendDomain);
    if (!inp) return;
    inp.value = normalizeSchoolEmail(inp.value);
  }));

  document.querySelectorAll('.pw-eye-btn').forEach(btn => btn.addEventListener('click', () => {
    const inp = document.getElementById(btn.dataset.togglePw);
    if (!inp) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  }));

  let signupRoleMode = 'member';
  const syncStaffSignupLabels = () => {
    const staffRole = document.getElementById('su-staff-role')?.value || 'advisor';
    const pcLabel = document.getElementById('su-passcode-label');
    const pcIn = document.getElementById('su-passcode');
    const guideText = document.getElementById('su-staff-guide-text');
    if (staffRole === 'advisor') {
      if (pcLabel) pcLabel.textContent = '顧問専用パスワード';
      if (pcIn) pcIn.placeholder = '顧問専用パスワードを入力';
      if (guideText) guideText.textContent = '先生ご自身のメールアドレスとログイン用パスワード（6文字以上）を決め、管理者用の「顧問専用パスワード」を入力してください。';
    } else {
      if (pcLabel) pcLabel.textContent = '指導・伴奏スタッフ用合言葉';
      if (pcIn) pcIn.placeholder = '指導・伴奏スタッフ用合言葉を入力';
      if (guideText) guideText.textContent = 'ご自身のメールアドレス（Gmail等も可）とログイン用パスワード（6文字以上）を決め、顧問の先生から共有された「指導・伴奏スタッフ用合言葉」を入力してください。';
    }
  };

  document.getElementById('su-staff-role')?.addEventListener('change', syncStaffSignupLabels);

  document.getElementById('su-type-member')?.addEventListener('click', () => {
    signupRoleMode = 'member';
    document.getElementById('su-type-member').className = 'py-2 rounded-xl text-xs font-extrabold border bg-indigo-600 text-white border-indigo-600 shadow-sm';
    document.getElementById('su-type-advisor').className = 'py-2 rounded-xl text-xs font-extrabold border bg-slate-50 text-slate-600 border-slate-200';
    document.getElementById('su-advisor-guide').classList.add('hidden');
    document.getElementById('su-member-fields').classList.remove('hidden');
    document.getElementById('su-part-hint').classList.remove('hidden');
    ['su-class-no', 'su-seat-no'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.required = true; el.disabled = false; }
    });
    document.getElementById('su-passcode-label').textContent = '部員合言葉';
    const pcIn = document.getElementById('su-passcode');
    if (pcIn) pcIn.placeholder = '合言葉を入力';
  });

  document.getElementById('su-type-advisor')?.addEventListener('click', () => {
    signupRoleMode = 'staff';
    document.getElementById('su-type-advisor').className = 'py-2 rounded-xl text-xs font-extrabold border bg-amber-500 text-navy-950 border-amber-500 shadow-sm';
    document.getElementById('su-type-member').className = 'py-2 rounded-xl text-xs font-extrabold border bg-slate-50 text-slate-600 border-slate-200';
    document.getElementById('su-advisor-guide').classList.remove('hidden');
    document.getElementById('su-member-fields').classList.add('hidden');
    document.getElementById('su-part-hint').classList.add('hidden');
    ['su-class-no', 'su-seat-no'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.required = false; el.disabled = true; }
    });
    syncStaffSignupLabels();
  });

  document.getElementById('login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('login-err');
    const btn = document.getElementById('login-btn');
    errEl.classList.add('hidden');
    if (!sb) {
      errEl.textContent = 'Supabase接続先が未設定です';
      errEl.classList.remove('hidden');
      return;
    }
    const email = normalizeSchoolEmail(document.getElementById('in-email').value);
    const password = document.getElementById('in-password').value;
    if (btn) { btn.disabled = true; btn.textContent = 'ログイン中...'; }
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) {
        errEl.textContent = `ログイン失敗：${translateAuthError(error.message)}`;
        errEl.classList.remove('hidden');
        return;
      }
      await loadOrPromptProfile(data.user);
    } catch (err) {
      errEl.textContent = `通信エラー：${err?.message || err}`;
      errEl.classList.remove('hidden');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'ログインする'; }
    }
  });

  document.getElementById('signup-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('signup-err');
    const btn = document.getElementById('signup-btn');
    errEl.classList.add('hidden');
    if (!sb) {
      errEl.textContent = 'Supabase接続先が未設定です';
      errEl.classList.remove('hidden');
      return;
    }
    const email = normalizeSchoolEmail(document.getElementById('su-email').value);
    const password = document.getElementById('su-password').value;
    const passcode = document.getElementById('su-passcode').value.trim();
    const nickname = document.getElementById('su-nick').value.trim();
    if (!nickname) {
      errEl.textContent = '本名のフルネームを入力してください';
      errEl.classList.remove('hidden');
      return;
    }
    const isStaffMode = signupRoleMode === 'staff';
    const cohort = isStaffMode ? null : Number(document.getElementById('su-cohort').value);
    const role = isStaffMode
      ? (document.getElementById('su-staff-role')?.value || 'advisor')
      : document.getElementById('su-role').value;
    let classNo = null;
    let seatNo = null;
    if (!isStaffMode) {
      const rawClassNo = String(document.getElementById('su-class-no')?.value ?? '').trim();
      const rawSeatNo = String(document.getElementById('su-seat-no')?.value ?? '').trim();
      classNo = Number(rawClassNo);
      seatNo = Number(rawSeatNo);
      if (!rawClassNo || !rawSeatNo || !Number.isInteger(classNo) || classNo < 1 || classNo > 20 || !Number.isInteger(seatNo) || seatNo < 1 || seatNo > 60) {
        errEl.textContent = '組（1〜20）と出席番号（1〜60）を正しく入力してください';
        errEl.classList.remove('hidden');
        return;
      }
    }

    if (btn) { btn.disabled = true; btn.textContent = '登録処理中...'; }
    try {
      let authUser = null;
      // 直前に合言葉だけを打ち間違えて再試行した場合は既存セッションをそのまま利用
      const existingSess = await sb.auth.getSession();
      const sessUser = existingSess?.data?.session?.user || null;
      if (sessUser && String(sessUser.email || '').toLowerCase() === email.toLowerCase()) {
        authUser = sessUser;
      } else {
        const signUpRes = await sb.auth.signUp({ email, password });
        if (signUpRes.error || !signUpRes.data?.session) {
          const signInRes = await sb.auth.signInWithPassword({ email, password });
          if (signInRes.error) {
            const rawErr = (signUpRes.error || signInRes.error)?.message || '';
            errEl.textContent = `登録エラー：${translateAuthError(rawErr)}`;
            errEl.classList.remove('hidden');
            return;
          }
          authUser = signInRes.data.user;
        } else {
          authUser = signUpRes.data.user;
        }
      }

      const baseRpcArgs = {
        p_passcode: passcode,
        p_nickname: nickname,
        p_part: '',
        p_cohort: cohort,
        p_role: role,
        p_class_no: isStaffMode ? null : classNo,
        p_seat_no: isStaffMode ? null : seatNo
      };
      let { data: rpcData, error: rpcErr } = await sb.rpc('activate_member_profile', baseRpcArgs);
      if (!rpcErr && rpcData?.ok && rpcData?.needs_claim_confirm && Array.isArray(rpcData.candidates) && rpcData.candidates.length) {
        const decision = await promptPlaceholderClaimDecision(rpcData.candidates);
        if (decision.action === 'cancel') return;
        const retry = await sb.rpc('activate_member_profile', {
          ...baseRpcArgs,
          p_claim_placeholder_id: decision.action === 'claim' ? decision.placeholderId : null,
          p_skip_claim: decision.action === 'skip'
        });
        rpcData = retry.data;
        rpcErr = retry.error;
        if (!rpcErr && rpcData?.ok && decision.action === 'claim') {
          showToast('🎉 事前作成アカウントと紐づけました！割り当て済みのタスク・記録を引き継ぎました', 'success');
        }
      }
      if (rpcErr || !rpcData?.ok) {
        errEl.textContent = rpcErr?.message || rpcData?.error || '合言葉が一致しません';
        errEl.classList.remove('hidden');
        return;
      }
      currentUser = authUser;
      profile = rpcData.profile;
      writeCachedApprovedProfile(profile);
      await enterAppShell();
    } catch (err) {
      errEl.textContent = `通信エラー：${err?.message || err}`;
      errEl.classList.remove('hidden');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '登録してはじめる'; }
    }
  });

  let activateRoleMode = 'member';
  const syncActivateStaffLabels = () => {
    const staffRole = document.getElementById('act-staff-role')?.value || 'advisor';
    const pcIn = document.getElementById('act-passcode');
    if (pcIn) {
      pcIn.placeholder = staffRole === 'advisor' ? '顧問専用パスワードを入力' : '指導・伴奏スタッフ用合言葉を入力';
    }
  };
  document.getElementById('act-staff-role')?.addEventListener('change', syncActivateStaffLabels);
  document.getElementById('act-type-member')?.addEventListener('click', () => {
    activateRoleMode = 'member';
    document.getElementById('act-type-member').className = 'py-2 rounded-xl text-xs font-extrabold border bg-indigo-600 text-white border-indigo-600 shadow-sm';
    document.getElementById('act-type-staff').className = 'py-2 rounded-xl text-xs font-extrabold border bg-slate-50 text-slate-600 border-slate-200';
    document.getElementById('act-staff-box')?.classList.add('hidden');
    document.getElementById('act-member-fields')?.classList.remove('hidden');
    ['act-class-no', 'act-seat-no'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.required = true; el.disabled = false; }
    });
    const pcIn = document.getElementById('act-passcode');
    if (pcIn) pcIn.placeholder = '部員合言葉を入力';
  });
  document.getElementById('act-type-staff')?.addEventListener('click', () => {
    activateRoleMode = 'staff';
    document.getElementById('act-type-staff').className = 'py-2 rounded-xl text-xs font-extrabold border bg-amber-500 text-navy-950 border-amber-500 shadow-sm';
    document.getElementById('act-type-member').className = 'py-2 rounded-xl text-xs font-extrabold border bg-slate-50 text-slate-600 border-slate-200';
    document.getElementById('act-staff-box')?.classList.remove('hidden');
    document.getElementById('act-member-fields')?.classList.add('hidden');
    ['act-class-no', 'act-seat-no'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.required = false; el.disabled = true; }
    });
    syncActivateStaffLabels();
  });

  document.getElementById('activate-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = document.getElementById('activate-err');
    const btn = document.getElementById('activate-btn');
    errEl.classList.add('hidden');
    if (!sb) {
      errEl.textContent = 'Supabase接続先が未設定です';
      errEl.classList.remove('hidden');
      return;
    }
    const passcode = document.getElementById('act-passcode').value.trim();
    const nickname = document.getElementById('act-nick').value.trim();
    if (!nickname) {
      errEl.textContent = '本名のフルネームを入力してください';
      errEl.classList.remove('hidden');
      return;
    }
    const isStaffMode = activateRoleMode === 'staff';
    const actCohort = isStaffMode ? null : (Number(document.getElementById('act-cohort')?.value) || null);
    const actRole = isStaffMode
      ? (document.getElementById('act-staff-role')?.value || 'advisor')
      : (document.getElementById('act-role')?.value || 'member');
    let actClassNo = null;
    let actSeatNo = null;
    if (!isStaffMode) {
      const rawClassNo = String(document.getElementById('act-class-no')?.value ?? '').trim();
      const rawSeatNo = String(document.getElementById('act-seat-no')?.value ?? '').trim();
      actClassNo = Number(rawClassNo);
      actSeatNo = Number(rawSeatNo);
      if (!rawClassNo || !rawSeatNo || !Number.isInteger(actClassNo) || actClassNo < 1 || actClassNo > 20 || !Number.isInteger(actSeatNo) || actSeatNo < 1 || actSeatNo > 60) {
        errEl.textContent = '組（1〜20）と出席番号（1〜60）を正しく入力してください';
        errEl.classList.remove('hidden');
        return;
      }
    }
    if (btn) { btn.disabled = true; btn.textContent = '有効化中...'; }
    try {
      const baseActArgs = {
        p_passcode: passcode,
        p_nickname: nickname,
        p_part: isStaffMode ? '' : (profile?.part || ''),
        p_cohort: actCohort,
        p_role: actRole,
        p_class_no: isStaffMode ? null : actClassNo,
        p_seat_no: isStaffMode ? null : actSeatNo
      };
      let { data: rpcData, error: rpcErr } = await sb.rpc('activate_member_profile', baseActArgs);
      if (!rpcErr && rpcData?.ok && rpcData?.needs_claim_confirm && Array.isArray(rpcData.candidates) && rpcData.candidates.length) {
        const decision = await promptPlaceholderClaimDecision(rpcData.candidates);
        if (decision.action === 'cancel') return;
        const retry = await sb.rpc('activate_member_profile', {
          ...baseActArgs,
          p_claim_placeholder_id: decision.action === 'claim' ? decision.placeholderId : null,
          p_skip_claim: decision.action === 'skip'
        });
        rpcData = retry.data;
        rpcErr = retry.error;
        if (!rpcErr && rpcData?.ok && decision.action === 'claim') {
          showToast('🎉 事前作成アカウントと紐づけました！割り当て済みのタスク・記録を引き継ぎました', 'success');
        }
      }
      if (rpcErr || !rpcData?.ok) {
        errEl.textContent = rpcErr?.message || rpcData?.error || '合言葉が一致しません';
        errEl.classList.remove('hidden');
        return;
      }
      profile = rpcData.profile;
      writeCachedApprovedProfile(profile);
      await enterAppShell();
    } catch (err) {
      errEl.textContent = `通信エラー：${err?.message || err}`;
      errEl.classList.remove('hidden');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '有効化してはじめる'; }
    }
  });

  document.getElementById('act-logout-btn')?.addEventListener('click', () => {
    performAppLogout();
  });

  document.getElementById('auth-retry-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (!sb) { showAuthGate('login'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '確認中...'; }
    try {
      const { data } = await sb.auth.getSession();
      if (data?.session?.user) {
        await loadOrPromptProfile(data.session.user);
      } else {
        showAuthGate('login');
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔄 再試行する'; }
    }
  });

  document.getElementById('auth-retry-logout-btn')?.addEventListener('click', () => {
    performAppLogout();
  });
}

// ----------------------------------------------------------------------------
// 6. グローバルナビ・ヘッダー・起動ブートストラップ
// ----------------------------------------------------------------------------
function bindShellEvents() {
  document.querySelectorAll('.nav-btn').forEach(btn => btn.addEventListener('click', async () => {
    const nextTab = btn.dataset.nav;
    if (!(await canLeaveCurrentView(nextTab))) return;
    ui.tab = nextTab;
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.getElementById('menu-open-btn')?.addEventListener('click', openDrawer);
  document.getElementById('drawer-close-btn')?.addEventListener('click', closeDrawer);
  document.getElementById('drawer-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'drawer-overlay') closeDrawer();
  });
  document.getElementById('drawer-profile-btn')?.addEventListener('click', () => {
    closeDrawer();
    openProfileModal();
  });
  document.getElementById('hdr-profile-btn')?.addEventListener('click', openProfileModal);
  document.getElementById('hdr-reload-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (btn) btn.disabled = true;
    try {
      await loadAllData({ forceFull: true });
      renderView();
      showToast('最新データに同期しました', 'info');
    } catch (err) {
      showToast(`同期エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  document.getElementById('drawer-logout-btn')?.addEventListener('click', () => {
    closeDrawer();
    performAppLogout();
  });
  document.getElementById('modal-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'modal-overlay' && !ui.modalLockClose) closeModal();
  });
  // venues.js 遅延読込前でも会場バッジ遷移を即応させるフォールバック
  document.addEventListener('click', e => {
    if (window.ChoirViews && window.ChoirViews.venues) return;
    const btn = e.target?.closest?.('[data-jump-venue]');
    if (!btn) return;
    const vid = btn.getAttribute('data-jump-venue');
    if (vid && typeof openVenueDetailTab === 'function') {
      e.preventDefault();
      openVenueDetailTab(vid);
    }
  });
  initAppHistoryNavigation();
  if (typeof initViewportAndHeaderObservers === 'function') initViewportAndHeaderObservers();
}

let _swUpdateBannerShown = false;
let _swUpdateDismissedAt = 0;
let _swUpdateDismissedUrl = '';
let _swReloadingOnControllerChange = false;
let _swUpdateFallbackTimer = null;

function promptServiceWorkerUpdate(reg) {
  if (!reg?.waiting) return;
  const waitingUrl = String(reg.waiting.scriptURL || '');
  const now = Date.now();
  if (_swUpdateBannerShown) return;
  if (_swUpdateDismissedUrl === waitingUrl && _swUpdateDismissedAt > 0 && (now - _swUpdateDismissedAt) < 10 * 60 * 1000) {
    return;
  }
  _swUpdateBannerShown = true;
  document.getElementById('sw-update-toast')?.remove();
  const wrap = document.getElementById('toast-wrap');
  if (!wrap) return;
  const bar = document.createElement('div');
  bar.id = 'sw-update-toast';
  bar.className = 'pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-indigo-700 text-white shadow-xl flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold animate-fade';
  bar.innerHTML = `
    <span class="min-w-0">✨ 新しいバージョンがあります</span>
    <div class="flex items-center gap-2 shrink-0">
      <button type="button" id="sw-apply-update-btn" class="min-h-[44px] px-3 py-2 rounded-xl bg-white text-indigo-800 text-[11px] font-extrabold">今すぐ更新</button>
      <button type="button" id="sw-dismiss-update-btn" aria-label="閉じる" class="w-11 h-11 rounded-xl bg-white/15 text-white text-sm font-bold flex items-center justify-center">×</button>
    </div>
  `;
  wrap.appendChild(bar);
  bar.querySelector('#sw-dismiss-update-btn')?.addEventListener('click', () => {
    _swUpdateBannerShown = false;
    _swUpdateDismissedAt = Date.now();
    _swUpdateDismissedUrl = waitingUrl;
    bar.remove();
  });
  bar.querySelector('#sw-apply-update-btn')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    if (ui.isRecording || ui.isSubmittingRec) {
      showToast('録音・送信が完了してから更新してください', 'warn');
      return;
    }
    if (btn) {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '更新中...';
    }
    if ('serviceWorker' in navigator && !_swReloadingOnControllerChange) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (_swReloadingOnControllerChange) return;
        _swReloadingOnControllerChange = true;
        if (_swUpdateFallbackTimer) {
          clearTimeout(_swUpdateFallbackTimer);
          _swUpdateFallbackTimer = null;
        }
        window.location.reload();
      }, { once: true });
    }
    if (_swUpdateFallbackTimer) clearTimeout(_swUpdateFallbackTimer);
    _swUpdateFallbackTimer = setTimeout(() => {
      if (_swReloadingOnControllerChange) return;
      _swReloadingOnControllerChange = true;
      window.location.reload();
    }, 4000);
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      clearTimeout(_swUpdateFallbackTimer);
      _swUpdateFallbackTimer = null;
      window.location.reload();
    }
  });
}

function initServiceWorkerUpdatePrompt() {
  window.addEventListener('choirlog:sw-waiting', e => {
    const reg = e?.detail?.registration || window.__choirSwRegistration;
    if (reg) promptServiceWorkerUpdate(reg);
  });
  if (window.__choirSwRegistration?.waiting && navigator.serviceWorker?.controller) {
    promptServiceWorkerUpdate(window.__choirSwRegistration);
  }
}

async function bootChoirLogApp() {
  try {
    bindShellEvents();
    initServiceWorkerUpdatePrompt();
    if (typeof initSupabaseClient !== 'function') {
      showAuthGate('login');
      return;
    }
    initSupabaseClient();
    attachAuthStateListener();
    bindAuthEvents();
    syncCustomConfigBanners();
    if (!sb) {
      const cfg = getStoredConfig();
      const urlEl = document.getElementById('cfg-url');
      const keyEl = document.getElementById('cfg-key');
      if (urlEl) urlEl.value = cfg.url;
      if (keyEl) keyEl.value = cfg.key;
      document.getElementById('cfg-box')?.classList.remove('hidden');
      showAuthGate('login');
      return;
    }
    const { data, error } = await sb.auth.getSession();
    if (!error && data?.session?.user) {
      await loadOrPromptProfile(data.session.user);
    } else {
      showAuthGate('login');
    }
  } catch (err) {
    console.error('[ChoirLog boot error]', err);
    showAuthGate('login');
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootChoirLogApp);
} else {
  bootChoirLogApp();
}
// ============================================================================
// End of js/app.js

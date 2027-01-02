/** ChoirLog Annual Teaching Plan & Google Classroom/Calendar Sync Module */
// ============================================================================
// ChoirLog 機能モジュール：年間指導計画・Classroom/カレンダー連携・管理職提出PDF [v20.57]
// ============================================================================
// 配置先：js/annual_plan.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

const FISCAL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

const DEFAULT_EXCLUDE_KEYWORDS_TEXT = '通知,課題,提出,締切,締め切り,アンケート,申込,申し込み,集金,回収,調査票,リマインド';

const DEFAULT_GOOGLE_SYNC_CONFIG = {
  classroomName: '',
  classroomId: '',
  calendarName: '',
  calendarId: '',
  autoSyncOnOpen: true,
  ignorePastEvents: true,
  autoCreateChoirEvents: false,
  allowClassroomCalendarFallback: false,
  treatEmptyCalendarDaysAsOff: true,
  enablePushBackToCalendar: true,
  defaultOriginPlace: '',
  excludeKeywords: DEFAULT_EXCLUDE_KEYWORDS_TEXT,
  resolvedCalendarName: '',
  resolvedCalendarId: '',
  syncedRangeMin: '',
  syncedRangeMax: '',
  syncRangePastDays: 90,
  syncRangeFutureDays: 370,
  bridgeConfigured: false,
  syncMode: '',
  lastSyncedAt: '',
  lastSyncSummary: {}
};

const HTML2CANVAS_CDN_URL = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
const HTML2CANVAS_CDN_SRI = 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H';
const JSPDF_CDN_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
const JSPDF_CDN_SRI = 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk';
let _pdfLibsLoadPromise = null;
let _gcalSyncInFlight = false;
let _autoSyncCheckedAt = 0;

// ----------------------------------------------------------------------------
// 1. 年度・和暦・権限ヘルパー（getCurrentFiscalYear は core.js 共通定義を使用）
// ----------------------------------------------------------------------------
function getSelectedAnnualFiscalYear() {
  const fy = Number(ui.annualPlanFiscalYear);
  if (Number.isInteger(fy) && fy >= 2000 && fy <= 2100) return fy;
  const cur = getCurrentFiscalYear();
  ui.annualPlanFiscalYear = cur;
  return cur;
}

function formatWarekiFiscalYear(fy) {
  const y = Number(fy) || getCurrentFiscalYear();
  if (y >= 2019) {
    const r = y - 2018;
    return {
      full: `令和${r === 1 ? '元' : r}年度（${y}年度）`,
      short: `R.${r}年度`,
      fileTag: `R${r}年度_${y}年度`
    };
  }
  return {
    full: `${y}年度`,
    short: `${y}年度`,
    fileTag: `${y}年度`
  };
}

function getFiscalYearDateRange(fy) {
  const y = Number(fy) || getCurrentFiscalYear();
  return {
    startIso: `${y}-04-01`,
    endIso: `${y + 1}-03-31`
  };
}

function getCalendarYearForFiscalMonth(fy, month) {
  return Number(month) >= 4 ? Number(fy) : Number(fy) + 1;
}

function canEditAnnualPlan() {
  return Boolean(profile?.is_approved && isAdvisor());
}

function getDefaultGoogleSyncConfig() {
  return { ...DEFAULT_GOOGLE_SYNC_CONFIG };
}

function getGoogleSyncConfig() {
  const raw = (db.googleSyncConfig && typeof db.googleSyncConfig === 'object') ? db.googleSyncConfig : {};
  const defaults = getDefaultGoogleSyncConfig();
  return {
    ...defaults,
    ...raw,
    classroomName: String(raw.classroomName ?? defaults.classroomName),
    classroomId: String(raw.classroomId ?? ''),
    calendarName: String(raw.calendarName ?? defaults.calendarName),
    calendarId: String(raw.calendarId ?? ''),
    autoSyncOnOpen: raw.autoSyncOnOpen !== false,
    ignorePastEvents: raw.ignorePastEvents !== false,
    autoCreateChoirEvents: Boolean(raw.autoCreateChoirEvents),
    allowClassroomCalendarFallback: Boolean(raw.allowClassroomCalendarFallback),
    treatEmptyCalendarDaysAsOff: raw.treatEmptyCalendarDaysAsOff !== false,
    enablePushBackToCalendar: raw.enablePushBackToCalendar !== false,
    defaultOriginPlace: String(raw.defaultOriginPlace ?? ''),
    excludeKeywords: String(raw.excludeKeywords ?? DEFAULT_EXCLUDE_KEYWORDS_TEXT),
    resolvedCalendarName: String(raw.resolvedCalendarName ?? ''),
    resolvedCalendarId: String(raw.resolvedCalendarId ?? ''),
    syncedRangeMin: String(raw.syncedRangeMin ?? ''),
    syncedRangeMax: String(raw.syncedRangeMax ?? ''),
    bridgeConfigured: Boolean(raw.bridgeConfigured),
    syncMode: String(raw.syncMode ?? '')
  };
}

function isGcalImportedEvent(ev) {
  if (!ev) return false;
  if (String(ev.id || '').startsWith('ev_gcal_')) return true;
  if (String(ev.note || '').includes('[Googleカレンダー連携]')) return true;
  return (db.calendarSyncItems || []).some(it => it && it.linked_event_id && String(it.linked_event_id) === String(ev.id));
}
window.isGcalImportedEvent = isGcalImportedEvent;

function isProtectedUserEditedEvent(ev) {
  if (!ev) return false;
  const hasSongs = (Array.isArray(ev.songIds) && ev.songIds.length > 0) ||
    (Array.isArray(ev.stages) && ev.stages.some(st => Array.isArray(st?.songIds) && st.songIds.length > 0)) ||
    (Array.isArray(ev.manualSongs) && ev.manualSongs.length > 0);
  const hasFiles = (Array.isArray(ev.scheduleFiles) && ev.scheduleFiles.length > 0) || Boolean(String(ev.scheduleUrl || '').trim());
  const eid = String(ev.id || '');
  const hasRecords = (db.competitionRecords || []).some(r => String(r?.event_id || '') === eid) ||
    (db.competitionJudges || []).some(j => String(j?.event_id || '') === eid) ||
    (db.competitionNotes || []).some(n => String(n?.event_id || '') === eid);
  const hasMemos = (db.memos || []).some(m => String(m?.event_id || '') === eid) ||
    (db.postEventLinks || []).some(l => String(l?.event_id || '') === eid);
  const hasTasks = (db.adminTasks || []).some(t =>
    String(t?.event_id || '') === eid || (Array.isArray(t?.event_ids) && t.event_ids.some(x => String(x) === eid))
  );
  return Boolean(hasSongs || hasFiles || hasRecords || hasMemos || hasTasks);
}

async function markGcalSyncItemsIgnoredForEvents(eventList) {
  if (!sb || !Array.isArray(eventList) || !eventList.length) return;
  const ids = eventList.map(e => String(e?.id || '')).filter(Boolean);
  const nowIso = new Date().toISOString();
  if (ids.length) {
    const updRes = await sb.from('calendar_sync_items')
      .update({ sync_state: 'ignored', linked_event_id: '', change_summary: '本番予定から削除済（再取込しない）', updated_at: nowIso })
      .in('linked_event_id', ids)
      .select('id');
    if (updRes.error) {
      showToast(`再取込ブロックの記録に失敗しました：${updRes.error.message}`, 'warn');
    }
  }
  const idSet = new Set(ids);
  const keySet = new Set(eventList.map(e => `${String(e?.date || '').slice(0, 10)}::${String(e?.name || '').trim().toLowerCase()}`));
  db.calendarSyncItems = (db.calendarSyncItems || []).map(it => {
    if (!it) return it;
    const hitById = it.linked_event_id && idSet.has(String(it.linked_event_id));
    const hitByName = it.item_kind === 'event' && keySet.has(`${String(it.target_date || '').slice(0, 10)}::${String(it.summary || '').trim().toLowerCase()}`);
    if (!hitById && !hitByName) return it;
    return { ...it, sync_state: 'ignored', linked_event_id: '', change_summary: '本番予定から削除済（再取込しない）', updated_at: nowIso };
  });
}
window.markGcalSyncItemsIgnoredForEvents = markGcalSyncItemsIgnoredForEvents;

async function purgeGcalImportedEvents(eventIds) {
  if (!sb) throw new Error('データベース未接続です');
  const cleanIds = [...new Set((eventIds || []).map(x => String(x || '').trim()).filter(Boolean))];
  if (!cleanIds.length) return { deletedCount: 0 };

  const currentEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const targetObjs = currentEvents.filter(e => cleanIds.includes(String(e.id)));
  const idSet = new Set(cleanIds);

  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { data, error } = await sb.rpc('purge_gcal_imported_events', { p_event_ids: cleanIds });
  if (error) {
    throw error;
  }
  if (data && data.ok === false) {
    throw new Error(data.error || '一括削除に失敗しました');
  }

  await markGcalSyncItemsIgnoredForEvents(targetObjs);
  db.events = (db.events || []).filter(ev => !idSet.has(String(ev.id)));
  (db.memos || []).forEach(m => { if (idSet.has(String(m?.event_id || ''))) m.event_id = null; });
  db.postEventLinks = (db.postEventLinks || []).filter(l => !idSet.has(String(l?.event_id || '')));
  if (ui.editingEventId && idSet.has(String(ui.editingEventId))) {
    ui.editingEventId = '';
    ui.evDraft = null;
  }
  if (ui.selectedEventId && idSet.has(String(ui.selectedEventId))) {
    ui.selectedEventId = '';
  }
  return { deletedCount: Number(data?.deletedCount) || targetObjs.length };
}
window.purgeGcalImportedEvents = purgeGcalImportedEvents;

function openGcalEventsCleanupModal() {
  const canManage = (typeof canManageEvents === 'function' && canManageEvents()) || canEditAnnualPlan();
  if (!canManage) {
    showToast('本番予定の整理権限がありません', 'warn');
    return;
  }
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const gcalEvents = allEvents
    .filter(isGcalImportedEvent)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const selectedIds = new Set();
  const notifLikeRe = /(説明会|保護者会|懇談会|懇親会|面談|総会|抽選会|会議|ミーティング|係会|打合せ|打ち合わせ|見学会|部活見学|体験入部|仮入部|部登録|ガイダンス|オリエンテーション|撮影|卒アル|採寸|掃除|搬入|搬出|設営|撤収|衣装合わせ|ゲネプロ|ステリハ|場当たり|練習|リハーサル|リハ\b|準備|通知|課題|提出|締切|締め切り|連絡|アンケート|申込|申し込み|集金|回収|調査票|確認|配布|案内|お知らせ|パンフ|原稿|チケット|シフト)/i;
  gcalEvents.forEach(ev => {
    const isPast = typeof daysUntil === 'function' ? daysUntil(ev.date) < 0 : false;
    const isProtected = isProtectedUserEditedEvent(ev);
    if (!isProtected && (isPast || notifLikeRe.test(String(ev.name || '')))) {
      selectedIds.add(String(ev.id));
    }
  });

  const renderCleanupBody = root => {
    const curEvents = (typeof getEventsList === 'function' ? getEventsList() : (db.events || []))
      .filter(isGcalImportedEvent)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    root.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-extrabold text-slate-900">🧹 カレンダーから自動取込された本番予定の整理</h2>
            <p class="text-[11px] text-slate-500">ここで削除した予定は「再取込対象外」にロックされ、15分おきの自動同期でも復活しません。</p>
          </div>
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${curEvents.length ? `
          <div class="flex items-center justify-between gap-1.5 flex-wrap p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" id="gcal-cln-pick-past" class="px-2.5 py-1 rounded-xl bg-white border border-slate-300 text-slate-800 text-[11px] font-extrabold">過去・説明会/通知系を選択</button>
              <button type="button" id="gcal-cln-pick-all" class="px-2.5 py-1 rounded-xl bg-white border border-slate-300 text-slate-800 text-[11px] font-extrabold">未編集をすべて選択</button>
              <button type="button" id="gcal-cln-pick-none" class="px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-bold">選択解除</button>
            </div>
            <span id="gcal-cln-count" class="text-xs font-extrabold text-rose-700">選択中: ${selectedIds.size} / ${curEvents.length}件</span>
          </div>

          <div class="space-y-1.5 pr-0.5">
            ${curEvents.map(ev => {
              const id = String(ev.id);
              const isPast = typeof daysUntil === 'function' ? daysUntil(ev.date) < 0 : false;
              const isProtected = isProtectedUserEditedEvent(ev);
              const checked = selectedIds.has(id);
              return `
                <label class="p-2.5 rounded-2xl border ${checked ? 'bg-rose-50/70 border-rose-300' : 'bg-white border-slate-200'} flex items-start gap-2.5 cursor-pointer transition">
                  <input type="checkbox" data-cln-ev-id="${esc(id)}" ${checked ? 'checked' : ''} class="gcal-cln-chk mt-1 rounded border-slate-300 accent-indigo-600 shrink-0">
                  <div class="min-w-0 flex-1 space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${isPast ? 'bg-slate-200 text-slate-700' : 'bg-indigo-100 text-indigo-900'}">${isPast ? '過去' : '今後'}</span>
                      <span class="text-xs font-extrabold text-slate-800">${esc(formatJPDate(ev.date))}</span>
                      ${isProtected ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">🛡️ 曲・記録あり</span>' : '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">曲・記録なし</span>'}
                    </div>
                    <p class="text-xs font-extrabold text-slate-900 break-words">${esc(ev.name)}</p>
                    ${ev.venue ? `<p class="text-[10px] text-slate-500 break-words">📍 ${esc(ev.venue)}</p>` : ''}
                  </div>
                </label>
              `;
            }).join('')}
          </div>

          <div class="flex items-center gap-2 pt-1 flex-wrap">
            <button type="button" id="gcal-cln-exec-btn" ${selectedIds.size === 0 ? 'disabled' : ''}
              class="flex-1 py-2.5 px-3 rounded-2xl ${selectedIds.size === 0 ? 'bg-slate-200 text-slate-400' : 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'} text-xs font-extrabold transition">
              🗑️ 選択した ${selectedIds.size}件 を本番予定から削除（再取込しない）
            </button>
          </div>
        ` : `
          <div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-500">
            ✅ 現在、Googleカレンダーから自動取込された本番予定はありません。
          </div>
        `}
      </div>
    `;

    root.querySelectorAll('.gcal-cln-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const id = chk.dataset.clnEvId;
        if (!id) return;
        if (chk.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        renderCleanupBody(root);
      });
    });

    root.querySelector('#gcal-cln-pick-past')?.addEventListener('click', () => {
      selectedIds.clear();
      curEvents.forEach(ev => {
        const isPast = typeof daysUntil === 'function' ? daysUntil(ev.date) < 0 : false;
        if (!isProtectedUserEditedEvent(ev) && (isPast || notifLikeRe.test(String(ev.name || '')))) {
          selectedIds.add(String(ev.id));
        }
      });
      renderCleanupBody(root);
    });

    root.querySelector('#gcal-cln-pick-all')?.addEventListener('click', () => {
      selectedIds.clear();
      curEvents.forEach(ev => {
        if (!isProtectedUserEditedEvent(ev)) selectedIds.add(String(ev.id));
      });
      renderCleanupBody(root);
    });

    root.querySelector('#gcal-cln-pick-none')?.addEventListener('click', () => {
      selectedIds.clear();
      renderCleanupBody(root);
    });

    root.querySelector('#gcal-cln-exec-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const hasProtectedSelected = curEvents.some(ev => ids.includes(String(ev.id)) && isProtectedUserEditedEvent(ev));
      const msg = hasProtectedSelected
        ? `選択した ${ids.length}件（曲または記録が紐づいている本番を含みます）を本番予定から削除し、今後カレンダーから再取込しないようにしますか？`
        : `選択した ${ids.length}件 のカレンダー取込予定を本番予定から削除し、再取込対象外にしますか？`;
      const ok = await openConfirmDialog({
        title: '取込予定の削除・再取込ブロック',
        message: msg,
        confirmLabel: '削除してブロック',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;

      try {
        const res = await purgeGcalImportedEvents(ids);
        selectedIds.clear();
        closeModal();
        renderView();
        showToast(`🧹 ${res.deletedCount}件 の不要な予定を削除し、再取込対象外にロックしました`, 'success');
      } catch (err) {
        showToast(`削除エラー：${err?.message || err}`, 'error');
        renderCleanupBody(root);
      }
    }));
  };

  openModal('<div id="gcal-cleanup-wrap"></div>', root => {
    renderCleanupBody(root.querySelector('#gcal-cleanup-wrap') || root);
  }, { wide: true });
}
window.openGcalEventsCleanupModal = openGcalEventsCleanupModal;

function getDefaultAdvisorNames() {
  const advisors = (db.members || [])
    .filter(m => m && m.role === 'advisor' && m.member_status !== 'retired' && m.nickname)
    .map(m => String(m.nickname).trim())
    .filter(Boolean);
  return advisors.join('・');
}

function createEmptyMonthlyPlans() {
  const obj = {};
  FISCAL_MONTHS.forEach(m => {
    obj[String(m)] = {
      goal: '',
      events_text: '',
      focus: '',
      note: '',
      default_place: '音楽室',
      show_stamp_box: true,
      monthly_memo: '',
      day_overrides: {}
    };
  });
  return obj;
}

function normalizeAnnualPlanRecord(fy, row) {
  const baseMonths = createEmptyMonthlyPlans();
  const srcMonths = (row?.monthly_plans && typeof row.monthly_plans === 'object') ? row.monthly_plans : {};
  FISCAL_MONTHS.forEach(m => {
    const k = String(m);
    const cell = (srcMonths[k] && typeof srcMonths[k] === 'object') ? srcMonths[k] : {};
    const rawOverrides = (cell.day_overrides && typeof cell.day_overrides === 'object' && !Array.isArray(cell.day_overrides))
      ? cell.day_overrides
      : {};
    const cleanOverrides = {};
    Object.entries(rawOverrides).forEach(([dKey, ov]) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !ov || typeof ov !== 'object') return;
      cleanOverrides[dKey] = {
        kind: String(ov.kind || ''),
        start: String(ov.start || ''),
        end: String(ov.end || ''),
        place: String(ov.place || ''),
        content: String(ov.content || ''),
        note: String(ov.note || '')
      };
    });
    baseMonths[k] = {
      goal: String(cell.goal || ''),
      events_text: String(cell.events_text || ''),
      focus: String(cell.focus || ''),
      note: String(cell.note || ''),
      default_place: String(cell.default_place ?? '音楽室').trim() || '音楽室',
      show_stamp_box: cell.show_stamp_box !== false,
      monthly_memo: String(cell.monthly_memo || ''),
      day_overrides: cleanOverrides
    };
  });
  return {
    fiscal_year: Number(fy),
    club_name: String(row?.club_name ?? '合唱部').trim() || '合唱部',
    school_name: String(row?.school_name ?? ''),
    advisor_names: String(row?.advisor_names ?? getDefaultAdvisorNames()),
    annual_goal: String(row?.annual_goal ?? ''),
    activity_policy: String(row?.activity_policy ?? ''),
    safety_guidance_note: String(row?.safety_guidance_note ?? ''),
    monthly_plans: baseMonths,
    updated_by: String(row?.updated_by ?? ''),
    updated_at: String(row?.updated_at ?? '')
  };
}

function getAnnualPlanDraft(fy) {
  if (!ui.annualPlanDrafts) ui.annualPlanDrafts = {};
  const key = String(fy);
  if (!ui.annualPlanDrafts[key]) {
    const saved = (db.annualPlans && db.annualPlans[key]) || null;
    ui.annualPlanDrafts[key] = normalizeAnnualPlanRecord(fy, saved);
  }
  return ui.annualPlanDrafts[key];
}

function resetAnnualPlanDraftFromDb(fy) {
  if (!ui.annualPlanDrafts) ui.annualPlanDrafts = {};
  const key = String(fy);
  const saved = (db.annualPlans && db.annualPlans[key]) || null;
  ui.annualPlanDrafts[key] = normalizeAnnualPlanRecord(fy, saved);
  if (ui.annualPlanDirtyMap) delete ui.annualPlanDirtyMap[key];
}

function markAnnualPlanDirty(fy, isDirty = true) {
  if (!ui.annualPlanDirtyMap) ui.annualPlanDirtyMap = {};
  if (isDirty) ui.annualPlanDirtyMap[String(fy)] = true;
  else delete ui.annualPlanDirtyMap[String(fy)];
  const badge = document.getElementById('ap-unsaved-badge');
  if (badge) badge.classList.toggle('hidden', !isDirty);
}

function isAnnualPlanDirty(fy) {
  return Boolean(ui.annualPlanDirtyMap && ui.annualPlanDirtyMap[String(fy)]);
}

// ----------------------------------------------------------------------------
// 2. 年度データ・カレンダー同期データのオンデマンド取得
// ----------------------------------------------------------------------------
const _loadedFiscalYears = new Set();
const _loadingFiscalYearPromises = new Map();
let _annualPlanSchemaMissing = false;

function resetAnnualPlanSessionState() {
  _loadedFiscalYears.clear();
  _loadingFiscalYearPromises.clear();
  _annualPlanSchemaMissing = false;
  _autoSyncCheckedAt = 0;
}
window.resetAnnualPlanSessionState = resetAnnualPlanSessionState;

async function ensureAnnualPlanYearDataLoaded(fy, force = false) {
  if (!sb || !isAdvisor()) return false;
  const y = Number(fy) || getCurrentFiscalYear();
  if (!force && _loadedFiscalYears.has(y)) return false;
  if (!force && _loadingFiscalYearPromises.has(y)) {
    return _loadingFiscalYearPromises.get(y);
  }
  const loadPromise = (async () => {

  const { startIso, endIso } = getFiscalYearDateRange(y);
  try {
    const tasks = [
      sb.from('annual_teaching_plans').select('*').order('fiscal_year', { ascending: false }),
      sb.from('daily_plans').select('*').gte('date', startIso).lte('date', endIso),
      sb.from('calendar_sync_items').select('*').or(`and(target_date.gte.${startIso},target_date.lte.${endIso}),sync_state.in.(updated,calendar_deleted)`).order('target_date', { ascending: true }).limit(1200),
      sb.from('app_meta').select('key, value').eq('key', 'google_sync_config').maybeSingle()
    ];
    if (typeof loadLazyGroupOnce === 'function') {
      tasks.push(loadLazyGroupOnce('competition', force));
    }

    const [apRes, dpRes, syncRes, metaRes] = await Promise.all(tasks);

    if (apRes?.error) {
      const msg = String(apRes.error.message || '');
      if (/annual_teaching_plans|does not exist|schema cache/i.test(msg)) {
        _annualPlanSchemaMissing = true;
        return false;
      }
      throw apRes.error;
    }
    _annualPlanSchemaMissing = false;

    const nextApMap = { ...(db.annualPlans || {}) };
    (apRes?.data || []).forEach(r => {
      if (r && r.fiscal_year) {
        nextApMap[String(r.fiscal_year)] = r;
      }
    });
    db.annualPlans = nextApMap;

    // 未編集なら最新DB値でドラフトを更新
    if (!isAnnualPlanDirty(y)) {
      resetAnnualPlanDraftFromDb(y);
    }

    if (!dpRes?.error && Array.isArray(dpRes?.data)) {
      const nextDp = { ...(db.dailyPlans || {}) };
      dpRes.data.forEach(p => {
        if (p?.date) nextDp[String(p.date).slice(0, 10)] = p;
      });
      db.dailyPlans = nextDp;
    }

    if (!syncRes?.error && Array.isArray(syncRes?.data)) {
      const mergedMap = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
      syncRes.data.forEach(it => {
        if (it?.id) mergedMap.set(it.id, it);
      });
      db.calendarSyncItems = [...mergedMap.values()].sort((a, b) =>
        String(a.target_date || '').localeCompare(String(b.target_date || ''))
      );
    }

    if (!metaRes?.error && metaRes?.data?.value && typeof metaRes.data.value === 'object') {
      db.googleSyncConfig = { ...DEFAULT_GOOGLE_SYNC_CONFIG, ...metaRes.data.value };
    }

    _loadedFiscalYears.add(y);
    return true;
  } catch (err) {
    console.warn('[AnnualPlan load warning]', err);
    return false;
  }
  })();
  _loadingFiscalYearPromises.set(y, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (_loadingFiscalYearPromises.get(y) === loadPromise) {
      _loadingFiscalYearPromises.delete(y);
    }
  }
}

// ----------------------------------------------------------------------------
// 3. 活動日数・活動時間・本番実績の自動集計エンジン
// ----------------------------------------------------------------------------
function resolveEventSummaryForAnnualPlan(ev) {
  const venueObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(venueObj?.name || ev.venue || '').trim();
  const compRec = (db.competitionRecords || []).find(r => r && String(r.event_id) === String(ev.id)) || null;
  const awardText = String(compRec?.award_label || compRec?.rank_label || compRec?.summary || compRec?.award || compRec?.result_summary || ev.result || '').trim();
  const typeMeta = typeof getEventTypeMeta === 'function' ? getEventTypeMeta(ev) : { icon: '🎤', shortLabel: '本番' };
  const songs = typeof getEventSongs === 'function' ? getEventSongs(ev).map(s => s.title).filter(Boolean) : [];
  const manualSongs = Array.isArray(ev.manualSongs)
    ? ev.manualSongs.map(ms => (typeof ms === 'string' ? ms : ms?.title)).filter(Boolean)
    : [];
  const allSongTitles = [...new Set([...songs, ...manualSongs])];
  return {
    id: ev.id,
    date: String(ev.date || '').slice(0, 10),
    name: String(ev.name || '本番'),
    venueId: ev.venueId || '',
    venueName,
    awardText,
    icon: typeMeta.icon || '🎤',
    typeLabel: typeMeta.shortLabel || '本番',
    songTitles: allSongTitles
  };
}

function computeFiscalYearStats(fy) {
  const y = Number(fy) || getCurrentFiscalYear();
  const { startIso, endIso } = getFiscalYearDateRange(y);

  // 本番一覧（該当年度：一部部員予定 meeting は syncByDate 側へ合流）
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
  const fyEvents = allEvents
    .filter(ev => ev?.date && ev.date >= startIso && ev.date <= endIso && !isPartialEv(ev))
    .map(resolveEventSummaryForAnnualPlan);

  const eventsByDate = new Map();
  const eventsByMonth = {};
  FISCAL_MONTHS.forEach(m => { eventsByMonth[String(m)] = []; });

  fyEvents.forEach(ev => {
    if (!eventsByDate.has(ev.date)) eventsByDate.set(ev.date, []);
    eventsByDate.get(ev.date).push(ev);
    const mo = Number(ev.date.slice(5, 7));
    if (eventsByMonth[String(mo)]) eventsByMonth[String(mo)].push(ev);
  });

  // カレンダー同期アイテム索引（一部部員予定 meeting を item_kind: 'partial' として重複除外しつつ合流）
  const syncByDate = new Map();
  (db.calendarSyncItems || []).forEach(it => {
    if (!it || !it.target_date) return;
    const d = String(it.target_date).slice(0, 10);
    if (d < startIso || d > endIso) return;
    if (it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return;
    if (!syncByDate.has(d)) syncByDate.set(d, []);
    syncByDate.get(d).push(it);
  });
  allEvents.forEach(ev => {
    if (!ev?.date || ev.date < startIso || ev.date > endIso || !isPartialEv(ev)) return;
    const d = String(ev.date).slice(0, 10);
    const list = syncByDate.get(d) || [];
    const evIdStr = String(ev.id || '');
    const evNameTrim = String(ev.name || '').trim();
    const dup = list.some(it =>
      (it.linked_event_id && String(it.linked_event_id) === evIdStr) ||
      (evNameTrim && String(it.summary || '').trim() === evNameTrim)
    );
    if (dup) return;
    const resolved = resolveEventSummaryForAnnualPlan(ev);
    list.push({
      id: `ev_partial::${evIdStr}`,
      target_date: d,
      item_kind: 'partial',
      summary: evNameTrim || '一部部員の予定',
      location: resolved.venueName || '',
      is_all_day: true,
      sync_state: 'synced'
    });
    syncByDate.set(d, list);
  });

  const monthlyStats = {};
  FISCAL_MONTHS.forEach(m => {
    monthlyStats[String(m)] = {
      month: m,
      year: getCalendarYearForFiscalMonth(y, m),
      practiceDays: 0,
      eventDays: 0,
      activeDays: 0,
      offDays: 0,
      calendarSyncedDays: 0,
      totalMinutes: 0
    };
  });

  let totalPracticeDays = 0;
  let totalEventDays = 0;
  let totalActiveDays = 0;
  let totalOffDays = 0;
  let totalCalendarSyncedDays = 0;
  let totalMinutes = 0;

  // 年度内の全日付を1日ずつ走査（重複カウント防止）
  const startParts = startIso.split('-').map(Number);
  const endParts = endIso.split('-').map(Number);
  const curDt = new Date(Date.UTC(startParts[0], startParts[1] - 1, startParts[2]));
  const endDt = new Date(Date.UTC(endParts[0], endParts[1] - 1, endParts[2]));

  while (curDt <= endDt) {
    const dIso = curDt.toISOString().slice(0, 10);
    const moKey = String(Number(dIso.slice(5, 7)));
    const mStat = monthlyStats[moKey];
    const rawDp = db.dailyPlans && db.dailyPlans[dIso];
    const dayEvents = eventsByDate.get(dIso) || [];
    const daySyncs = syncByDate.get(dIso) || [];
    const isOrphanAutoDp = Boolean(
      rawDp &&
      String(rawDp.updated_by || '') === 'Googleカレンダー連携' &&
      (!Array.isArray(rawDp.timetable) || rawDp.timetable.length === 0) &&
      !String(rawDp.actual_log || '').trim() &&
      !(rawDp.day_schedule && typeof rawDp.day_schedule === 'object' && !Array.isArray(rawDp.day_schedule) && Object.keys(rawDp.day_schedule).length > 0) &&
      !(rawDp.part_plans && typeof rawDp.part_plans === 'object' && Object.values(rawDp.part_plans).some(v => String(v || '').trim())) &&
      !daySyncs.some(s => s.item_kind === 'practice' || s.item_kind === 'off') &&
      (daySyncs.length > 0 || (typeof isOrphanGcalAutoDailyPlan === 'function' && isOrphanGcalAutoDailyPlan(dIso, rawDp)))
    );
    const dp = isOrphanAutoDp ? null : rawDp;

    if (daySyncs.length > 0) {
      mStat.calendarSyncedDays++;
      totalCalendarSyncedDays++;
    }

    const hasSyncOff = daySyncs.some(s => s.item_kind === 'off');
    const hasSyncPractice = daySyncs.some(s => s.item_kind === 'practice');
    const hasSyncEvent = daySyncs.some(s => s.item_kind === 'event' && s.linked_event_id);
    const isDpExplicitOff = dp && typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
    const hasDpPractice = dp && !isDpExplicitOff && (
      (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
      Boolean(String(dp.goal || '').trim()) ||
      Boolean(String(dp.source_note || '').includes('[Googleカレンダー連携]')) ||
      ['pending', 'approved', 'revision'].includes(dp.status)
    );

    if (dayEvents.length > 0 || hasSyncEvent) {
      mStat.eventDays++;
      mStat.activeDays++;
      totalEventDays++;
      totalActiveDays++;

      let mins = 180; // 本番日の標準活動時間（3.0h）
      if (dp && dp.practice_start && dp.practice_end && typeof timeToMin === 'function') {
        const diff = timeToMin(dp.practice_end) - timeToMin(dp.practice_start);
        if (diff > 0) mins = diff;
      } else {
        const timedEv = daySyncs.find(s => !s.is_all_day && s.start_time && s.end_time);
        if (timedEv && typeof timeToMin === 'function') {
          const diff = timeToMin(timedEv.end_time) - timeToMin(timedEv.start_time);
          if (diff > 0) mins = diff;
        }
      }
      mStat.totalMinutes += mins;
      totalMinutes += mins;
    } else if (isDpExplicitOff || (hasSyncOff && !hasDpPractice)) {
      mStat.offDays++;
      totalOffDays++;
    } else if (hasDpPractice || hasSyncPractice) {
      mStat.practiceDays++;
      mStat.activeDays++;
      totalPracticeDays++;
      totalActiveDays++;

      let mins = 0;
      if (dp && dp.practice_start && dp.practice_end && typeof timeToMin === 'function') {
        mins = Math.max(0, timeToMin(dp.practice_end) - timeToMin(dp.practice_start));
      }
      if (mins <= 0) {
        const timedPr = daySyncs.find(s => s.item_kind === 'practice' && !s.is_all_day && s.start_time && s.end_time);
        if (timedPr && typeof timeToMin === 'function') {
          mins = Math.max(0, timeToMin(timedPr.end_time) - timeToMin(timedPr.start_time));
        }
      }
      if (mins <= 0 && typeof getDefaultPracticeWindow === 'function' && typeof timeToMin === 'function') {
        const defW = getDefaultPracticeWindow(dIso);
        mins = Math.max(0, timeToMin(defW.end) - timeToMin(defW.start));
      }
      mStat.totalMinutes += mins;
      totalMinutes += mins;
    } else if (typeof isEffectiveOffDay === 'function' && isEffectiveOffDay(dIso)) {
      mStat.offDays++;
      totalOffDays++;
    } else if (typeof isRegularOffDay === 'function' && isRegularOffDay(dIso)) {
      mStat.offDays++;
      totalOffDays++;
    }

    curDt.setUTCDate(curDt.getUTCDate() + 1);
  }

  return {
    fiscalYear: y,
    startIso,
    endIso,
    events: fyEvents,
    eventsByMonth,
    monthlyStats,
    totalPracticeDays,
    totalEventDays,
    totalActiveDays,
    totalOffDays,
    totalCalendarSyncedDays,
    totalMinutes
  };
}

function formatHoursFromMinutes(mins) {
  const h = (Number(mins) || 0) / 60;
  return h === 0 ? '0h' : `${(Math.round(h * 10) / 10).toFixed(1)}h`;
}

function getAttentionSyncItems() {
  return (db.calendarSyncItems || []).filter(
    it => it && (it.sync_state === 'updated' || it.sync_state === 'calendar_deleted')
  );
}

// ----------------------------------------------------------------------------
// 4. Googleカレンダー同期実行（手動ボタン & 開いたときの自動確認）
// ----------------------------------------------------------------------------
async function runGoogleCalendarSync(options = {}) {
  if (!sb || _gcalSyncInFlight) return { ok: false, skipped: true };
  const trigger = options.trigger === 'auto' ? 'auto' : 'manual';
  const silent = Boolean(options.silent);
  const fy = Number(options.fiscalYear) || getSelectedAnnualFiscalYear();
  const cfg = getGoogleSyncConfig();

  if (trigger === 'auto') {
    const canAutoSync = Boolean(
      isActiveMemberProfile() &&
      ((typeof canEditPlan === 'function' && canEditPlan()) || canEditAnnualPlan())
    );
    if (!canAutoSync || !cfg.bridgeConfigured || cfg.autoSyncOnOpen === false) {
      return { ok: true, skipped: true };
    }
    if (Date.now() - _autoSyncCheckedAt < 10 * 60 * 1000) {
      return { ok: true, skipped: true };
    }
    _autoSyncCheckedAt = Date.now();
  }

  _gcalSyncInFlight = true;
  try {
    const { data, error } = await sb.functions.invoke('google-sync', {
      body: { mode: 'sync_calendar', trigger, fiscalYear: fy }
    });

    if (error) {
      if (!silent) {
        showToast('カレンダー連携サーバーへの接続に失敗しました（Edge Function google-sync のデプロイ状態を確認してください）', 'error');
      }
      return { ok: false, error: error.message || 'invoke error' };
    }

    if (!data?.ok) {
      if (!silent) {
        showToast(data?.error || 'Googleカレンダーの取り込みに失敗しました', data?.code === 'NO_BRIDGE_CONFIGURED' ? 'warn' : 'error');
      }
      return { ok: false, code: data?.code, error: data?.error };
    }

    if (data.skipped) {
      return { ok: true, skipped: true, reason: data.reason };
    }

    if (data.config && typeof data.config === 'object') {
      db.googleSyncConfig = { ...DEFAULT_GOOGLE_SYNC_CONFIG, ...data.config };
    }

    const sum = data.summary || {};
    const hasDiff = (Number(sum.added) || 0) > 0 || (Number(sum.updated) || 0) > 0 || (Number(sum.deletedDetected) || 0) > 0;

    // 変更があった場合または手動実行時は最新の本番・計画・同期履歴を再取得
    if (hasDiff || trigger === 'manual') {
      const { startIso, endIso } = getFiscalYearDateRange(fy);
      const [evRes, dpRes, syncRes] = await Promise.all([
        sb.from('choir_events').select('*').order('date', { ascending: true }),
        sb.from('daily_plans').select('*').gte('date', startIso).lte('date', endIso),
        sb.from('calendar_sync_items').select('*').or(`and(target_date.gte.${startIso},target_date.lte.${endIso}),sync_state.in.(updated,calendar_deleted)`).order('target_date', { ascending: true }).limit(1200)
      ]);
      if (!evRes?.error && Array.isArray(evRes?.data) && typeof mapEventRowToApp === 'function') {
        db.events = evRes.data.map(mapEventRowToApp);
        db.eventsInitialized = true;
      }
      if (!dpRes?.error && Array.isArray(dpRes?.data)) {
        dpRes.data.forEach(p => {
          if (p?.date) db.dailyPlans[String(p.date).slice(0, 10)] = p;
        });
      }
      if (!syncRes?.error && Array.isArray(syncRes?.data)) {
        const mergedCal = new Map((db.calendarSyncItems || []).map(it => [String(it.id), it]));
        syncRes.data.forEach(it => { if (it?.id) mergedCal.set(String(it.id), it); });
        db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
      }
    }

    if (!silent) {
      if (data.passiveRefresh) {
        const lastStr = data.config?.lastSyncedAt
          ? new Date(data.config.lastSyncedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
          : '';
        showToast(
          lastStr
            ? `📅 学校GASの最新送信データを反映しました（最終受信: ${lastStr} / 計${sum.totalFetched || 0}件）`
            : '⏳ トークン登録済みです。学校GASで pushCalendarToChoirLog を実行すると予定が取り込まれます',
          lastStr ? 'success' : 'info'
        );
      } else {
        showToast(
          `📅 カレンダー取込完了：新規${sum.added || 0}件 / 変更${sum.updated || 0}件 / 削除検知${sum.deletedDetected || 0}件（計${sum.totalFetched || 0}件確認）`,
          (Number(sum.deletedDetected) || 0) > 0 ? 'warn' : 'success'
        );
      }
    } else if (hasDiff && !data.passiveRefresh) {
      showToast(
        `📅 Googleカレンダー更新を反映しました（新規${sum.added || 0}・変更${sum.updated || 0}${sum.deletedDetected ? `・削除確認待ち${sum.deletedDetected}` : ''}）`,
        sum.deletedDetected ? 'warn' : 'info'
      );
    }

    if (typeof isSafeForAutoRender === 'function' && isSafeForAutoRender()) {
      renderView();
    } else if (trigger === 'manual' && ui.tab === 'annualPlan') {
      renderView();
    }
    return { ok: true, summary: sum };
  } catch (err) {
    if (!silent) {
      showToast(`同期エラー：${err?.message || err}`, 'error');
    }
    return { ok: false, error: err?.message || String(err) };
  } finally {
    _gcalSyncInFlight = false;
  }
}
window.runGoogleCalendarSync = runGoogleCalendarSync;

function maybeAutoCheckGoogleCalendarSync() {
  const canAutoSync = Boolean(
    isActiveMemberProfile() &&
    ((typeof canEditPlan === 'function' && canEditPlan()) || canEditAnnualPlan())
  );
  if (!canAutoSync) return;
  const cfg = getGoogleSyncConfig();
  if (!cfg.bridgeConfigured || cfg.syncMode === 'push' || cfg.autoSyncOnOpen === false) return;
  runGoogleCalendarSync({ trigger: 'auto', silent: true, fiscalYear: getSelectedAnnualFiscalYear() });
}
window.maybeAutoCheckGoogleCalendarSync = maybeAutoCheckGoogleCalendarSync;

// ----------------------------------------------------------------------------
// 5. Classroom & Googleカレンダー連携設定モーダル（認証情報は画面・ログに一切出さない）
// ----------------------------------------------------------------------------
function openGoogleSyncSettingModal(preservedCfg = null) {
  if (!canEditAnnualPlan()) {
    showToast('連携設定は顧問・運営幹部のみ開けます', 'warn');
    return;
  }
  const cfg = preservedCfg ? { ...getGoogleSyncConfig(), ...preservedCfg } : getGoogleSyncConfig();
  const advisorMode = isAdvisor();
  const isPushConfigured = cfg.bridgeConfigured && cfg.syncMode === 'push';
  const isPullConfigured = cfg.bridgeConfigured && cfg.syncMode === 'pull';
  let authMode = isPullConfigured ? 'pull' : 'push';
  let fetchedCourses = [];
  let fetchedCalendars = [];
  let clearCredTimer = null;
  let clearCredConfirm = false;

  openModal(`
    <div class="space-y-4">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">📅 Google Classroom・カレンダー連携設定</h2>
          <p class="text-[11px] text-slate-500">読み取り専用連携（Classroomへの自動投稿やカレンダー書き換えは行いません）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <!-- 接続ステータス -->
      <div class="p-3 rounded-2xl border ${cfg.bridgeConfigured ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-amber-50 border-amber-200 text-amber-950'} space-y-1">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-xs font-extrabold">
            ${cfg.bridgeConfigured
              ? (isPushConfigured ? '✅ 学校GAS 自動送信（Pushモード）設定済み（秘匿保護中）' : '✅ Google読み取り連携ブリッジ設定済み（秘匿保護中）')
              : '⚠️ Google連携の認証トークンが未登録です'}
          </p>
          ${cfg.lastSyncedAt ? `<span class="text-[10px] font-bold opacity-80">最終同期: ${esc(new Date(cfg.lastSyncedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }))}</span>` : ''}
        </div>
        <p class="text-[11px] opacity-90 leading-relaxed">
          認証トークン・URLは Supabase の非公開領域（<code>app_secrets</code>）に保管され、画面やコンソールログには一切表示されません。
        </p>
      </div>

      <!-- 1. 連携先 Classroom & Googleカレンダー選択 -->
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-xs font-extrabold text-slate-900">① 連携する Classroom と Googleカレンダー</p>
          ${(isPullConfigured || (isPushConfigured && advisorMode)) ? `
            <button type="button" id="gsync-fetch-list-btn"
              class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm transition">
              🔍 Googleから一覧を取得して選ぶ
            </button>
          ` : `
            <span class="text-[10px] font-bold text-indigo-700">※全角半角・空白の違いは自動吸収されます</span>
          `}
        </div>
        ${cfg.resolvedCalendarName ? `
          <p class="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-xl">
            📌 直近の同期カレンダー: <b>${esc(cfg.resolvedCalendarName)}</b>
          </p>
        ` : ''}

        <div id="gsync-picker-area" class="hidden space-y-2.5 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
          <div>
            <label for="gsync-course-select" class="block text-[10px] font-extrabold text-indigo-950 mb-1">取得した Classroom 一覧から選択</label>
            <select id="gsync-course-select" class="w-full px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-800"></select>
            <p id="gsync-course-note" class="hidden text-[10px] text-amber-800 font-bold mt-1"></p>
          </div>
          <div>
            <label for="gsync-cal-select" class="block text-[10px] font-extrabold text-indigo-950 mb-1">取得した Googleカレンダー 一覧から選択</label>
            <select id="gsync-cal-select" class="w-full px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-800"></select>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label for="gsync-cls-name" class="block text-[10px] font-extrabold text-slate-700 mb-1">連携 Classroom 名（任意）</label>
            <input id="gsync-cls-name" type="text" value="${esc(cfg.classroomName)}" placeholder="例: ${esc(formatWarekiFiscalYear(typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : new Date(Date.now() + 9 * 3600000).getUTCFullYear()).short)} 合唱部"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900">
          </div>
          <div>
            <label for="gsync-cls-id" class="block text-[10px] font-extrabold text-slate-700 mb-1">Classroom ID（空欄なら名前で照合）</label>
            <input id="gsync-cls-id" type="text" value="${esc(cfg.classroomId)}" placeholder="自動解決または一覧選択"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-700">
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label for="gsync-cal-name" class="block text-[10px] font-extrabold text-slate-700 mb-1">取り込む Googleカレンダー 名（部分一致・空白揺れOK）</label>
            <input id="gsync-cal-name" type="text" value="${esc(cfg.calendarName)}" placeholder="例: ${esc(formatWarekiFiscalYear(typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : new Date(Date.now() + 9 * 3600000).getUTCFullYear()).short)} 合唱部 ${esc(typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : new Date(Date.now() + 9 * 3600000).getUTCFullYear())}"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900">
          </div>
          <div>
            <div class="flex items-center justify-between gap-1 mb-1">
              <label for="gsync-cal-id" class="block text-[10px] font-extrabold text-slate-700">カレンダー ID（名前で探す場合は空欄）</label>
              <button type="button" id="gsync-clear-cal-id-btn" class="text-[10px] font-extrabold text-indigo-600 hover:underline">IDをクリア</button>
            </div>
            <input id="gsync-cal-id" type="text" value="${esc(cfg.calendarId)}" placeholder="空欄なら上のカレンダー名で検索"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono text-slate-700">
          </div>
        </div>

        <!-- 過去予定・通知混入防止フィルター ＆ 双方向連動設定 -->
        <div class="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
          <p class="text-[11px] font-extrabold text-slate-900">🔄 練習計画・双方向連動 ＆ 混入防止設定</p>
          <label class="flex items-start gap-2 cursor-pointer select-none">
            <input id="gsync-empty-as-off" type="checkbox" ${cfg.treatEmptyCalendarDaysAsOff !== false ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 accent-indigo-600">
            <span class="text-xs font-bold text-slate-800">カレンダー記載日をそのまま部活日とする（カレンダーに練習がない日は「お休み」表示）<span class="text-[10px] text-emerald-700 font-extrabold ml-1">（推奨）</span></span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer select-none">
            <input id="gsync-push-back" type="checkbox" ${cfg.enablePushBackToCalendar !== false ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 accent-indigo-600">
            <span class="text-xs font-bold text-slate-800">双方向同期：アプリで承認・保存した練習時間/OFF変更や本番予定をGoogleカレンダーへ自動書き戻す<span class="block text-[10px] text-slate-500 font-semibold">※学校GASモードでは次回15分トリガー実行時にGoogleカレンダーへ自動反映されます</span></span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer select-none">
            <input id="gsync-ignore-past" type="checkbox" ${cfg.ignorePastEvents !== false ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 accent-indigo-600">
            <span class="text-xs font-bold text-slate-800">過去日（今日より前）の予定や通知は新規に取り込まない<span class="text-[10px] text-emerald-700 font-extrabold ml-1">（推奨）</span></span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer select-none">
            <input id="gsync-auto-create-ev" type="checkbox" ${cfg.autoCreateChoirEvents ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 accent-indigo-600">
            <span class="text-xs font-bold text-slate-800">カレンダーの行事予定を「🎤 本番予定」へ自動追加する<span class="block text-[10px] text-slate-500 font-semibold">※OFF推奨：勝手に入らず、「📋 取込履歴」から必要な本番だけ1タップで追加できます</span></span>
          </label>
          <label class="flex items-start gap-2 cursor-pointer select-none">
            <input id="gsync-allow-cls-cal" type="checkbox" ${cfg.allowClassroomCalendarFallback ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 accent-indigo-600">
            <span class="text-xs font-bold text-slate-700">指定カレンダーが見つからない時に Classroom の課題カレンダーへフォールバックする<span class="block text-[10px] text-slate-500 font-semibold">※OFF推奨：Classroomの課題・提出通知がカレンダーから混入するのを防ぎます</span></span>
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <div>
              <label for="gsync-exclude-kw" class="block text-[10px] font-extrabold text-slate-700 mb-1">除外キーワード（カンマ区切り）</label>
              <input id="gsync-exclude-kw" type="text" value="${esc(cfg.excludeKeywords)}"
                placeholder="通知,課題,提出,締切,アンケート,申込..."
                class="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800">
            </div>
            <div>
              <label for="gsync-default-origin" class="block text-[10px] font-extrabold text-slate-700 mb-1">遠征・経路検索の標準出発地（駅・学校名）</label>
              <input id="gsync-default-origin" type="text" value="${esc(cfg.defaultOriginPlace)}"
                placeholder="例: 海老名駅"
                class="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
            </div>
          </div>
        </div>

        <label class="flex items-center gap-2 pt-0.5 cursor-pointer select-none">
          <input id="gsync-auto-open" type="checkbox" ${cfg.autoSyncOnOpen !== false ? 'checked' : ''} class="rounded border-slate-300 accent-indigo-600">
          <span class="text-xs font-bold text-slate-700">アプリや年間計画を開いたときにカレンダー更新を自動確認する（15分間隔）</span>
        </label>
      </div>

      <!-- 2. 顧問専用：読み取り専用ブリッジ認証登録（画面再表示なし） -->
      ${advisorMode ? `
        <div class="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-extrabold text-slate-900">② Google接続認証（顧問専用・秘匿保管）</p>
            <button type="button" id="gsync-toggle-guide" class="text-[10px] font-extrabold text-indigo-600 hover:underline">セットアップ手順 ▼</button>
          </div>

          <div class="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl gap-1">
            <button type="button" data-gsync-mode="push"
              class="gsync-mode-btn px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${authMode === 'push' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              🏫 学校アカウント用（GAS定期送信・URL不要）
            </button>
            <button type="button" data-gsync-mode="pull"
              class="gsync-mode-btn px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${authMode === 'pull' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              🌐 WebアプリURL方式
            </button>
          </div>

          <div id="gsync-guide-box" class="hidden p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1 leading-relaxed">
            <p class="font-extrabold text-slate-900">📖 学校アカウント（教育委員会Workspace等）での設定手順（Webアプリ公開不要）</p>
            <p>1. 下のシークレットトークン欄に<b>12文字以上の任意の合言葉（英数字）</b>を入力し、「🔑 認証情報を秘匿保存」を押します。</p>
            <p>2. 学校アカウントのGASに最新の <code>docs/google_classroom_calendar_gas.gs</code> を貼り付け、先頭の <code>SYNC_SECRET_TOKEN</code> に同じ文字列を設定します。</p>
            <p>3. GAS上部で <code>pushCalendarToChoirLog</code> を「▶ 実行」すると予定が取り込まれます。続けて <code>setupAutoSyncTrigger15Min</code> を1回実行すると15分おきに自動同期されます。</p>
          </div>

          <div class="grid grid-cols-1 gap-2">
            <div id="gsync-url-wrap" class="${authMode === 'push' ? 'hidden' : ''}">
              <label for="gsync-secret-url" class="block text-[10px] font-extrabold text-slate-700 mb-1">
                ${isPullConfigured ? '新しい読み取り用GAS URL（更新する場合のみ入力・現在の値は非表示）' : '読み取り用GAS ウェブアプリURL'}
              </label>
              <input id="gsync-secret-url" type="password" autocomplete="off"
                placeholder="${isPullConfigured ? '登録済み（変更時のみ https://script.google.com/macros/s/.../exec を入力）' : 'https://script.google.com/macros/s/.../exec'}"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
            </div>
            <div>
              <label for="gsync-secret-token" class="block text-[10px] font-extrabold text-slate-700 mb-1">
                ${cfg.bridgeConfigured ? '新しいシークレットトークン（12文字以上・更新する場合のみ入力）' : 'シークレットトークン（12文字以上・GAS側の SYNC_SECRET_TOKEN と同じ文字列）'}
              </label>
              <input id="gsync-secret-token" type="password" autocomplete="off"
                placeholder="${cfg.bridgeConfigured ? '登録済み（変更時のみ12文字以上で入力）' : '12文字以上のランダム英数字（例: ChoirLogSync...）'}"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
            </div>
          </div>

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <button type="button" id="gsync-save-secret-btn"
                class="min-h-[44px] px-3 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-[11px] font-extrabold transition">
                🔑 認証情報を秘匿保存
              </button>
              ${cfg.bridgeConfigured ? `
                <button type="button" id="gsync-ping-btn"
                  class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">
                  📡 接続・状態テスト
                </button>
              ` : ''}
            </div>
            ${cfg.bridgeConfigured ? `
              <button type="button" id="gsync-clear-secret-btn"
                class="min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold transition">
                認証情報を削除
              </button>
            ` : ''}
          </div>
        </div>
      ` : ''}

      <p id="gsync-modal-msg" class="hidden text-[11px] font-bold p-2.5 rounded-xl border"></p>

      <div class="flex items-center gap-2 pt-1 flex-wrap">
        <button type="button" id="gsync-save-cfg-btn"
          class="flex-1 py-2.5 px-3 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm transition">
          💾 設定を保存する
        </button>
        ${cfg.bridgeConfigured ? `
          <button type="button" id="gsync-save-and-run-btn"
            class="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
            ${isPushConfigured ? '🔄 保存して最新受信を確認' : '🔄 保存して今すぐ予定を取込'}
          </button>
        ` : ''}
      </div>
    </div>
  `, root => {
    const msgEl = root.querySelector('#gsync-modal-msg');
    const showMsg = (txt, ok = true) => {
      if (!msgEl) return;
      msgEl.textContent = txt;
      msgEl.className = `text-[11px] font-bold p-2.5 rounded-xl border ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'}`;
      msgEl.classList.remove('hidden');
    };

    root.querySelector('#gsync-toggle-guide')?.addEventListener('click', () => {
      root.querySelector('#gsync-guide-box')?.classList.toggle('hidden');
    });

    root.querySelectorAll('.gsync-mode-btn').forEach(b => {
      b.addEventListener('click', () => {
        authMode = b.dataset.gsyncMode === 'pull' ? 'pull' : 'push';
        root.querySelectorAll('.gsync-mode-btn').forEach(x => {
          const active = (x.dataset.gsyncMode || 'push') === authMode;
          x.className = `gsync-mode-btn px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold ${active ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`;
        });
        root.querySelector('#gsync-url-wrap')?.classList.toggle('hidden', authMode === 'push');
      });
    });

    // 顧問専用：秘匿認証情報の保存
    root.querySelector('#gsync-save-secret-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      const urlVal = authMode === 'push'
        ? '__PUSH_MODE__'
        : (root.querySelector('#gsync-secret-url')?.value || '').trim();
      const tokVal = (root.querySelector('#gsync-secret-token')?.value || '').trim();
      if (authMode === 'push' && !tokVal && !isPushConfigured) {
        showMsg('12文字以上のシークレットトークンを入力してください', false);
        return;
      }
      if (authMode === 'push' && tokVal && tokVal.length < 12) {
        showMsg('セキュリティ保護のため、シークレットトークンは12文字以上で入力してください', false);
        return;
      }
      if (authMode === 'pull' && !urlVal && !tokVal) {
        showMsg('更新するGAS URLまたはシークレットトークンを入力してください', false);
        return;
      }
      btn.disabled = true;
      btn.textContent = '秘匿保存中...';
      try {
        const { data, error } = await sb.rpc('set_google_sync_credentials', {
          p_bridge_url: urlVal,
          p_bridge_token: tokVal,
          p_clear: false
        });
        if (error || !data?.ok) {
          showMsg(error?.message || data?.error || '認証情報の保存に失敗しました（先に migration_gcal_push_mode.sql を適用してください）', false);
          return;
        }
        // 入力欄から即座にクリアし画面に残さない
        const uIn = root.querySelector('#gsync-secret-url');
        const tIn = root.querySelector('#gsync-secret-token');
        if (uIn) uIn.value = '';
        if (tIn) tIn.value = '';
        db.googleSyncConfig = {
          ...getGoogleSyncConfig(),
          bridgeConfigured: true,
          syncMode: String(data.syncMode || authMode)
        };
        showToast('🔑 Google連携の認証情報を秘匿領域へ保存しました', 'success');
        openGoogleSyncSettingModal(readSection1Payload());
      } catch (err) {
        showMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔑 認証情報を秘匿保存';
      }
    });

    root.querySelector('#gsync-clear-secret-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      if (!clearCredConfirm) {
        clearCredConfirm = true;
        btn.textContent = '本当に削除する？';
        if (clearCredTimer) clearTimeout(clearCredTimer);
        clearCredTimer = setTimeout(() => {
          clearCredConfirm = false;
          if (btn.isConnected) btn.textContent = '認証情報を削除';
        }, 4500);
        return;
      }
      if (clearCredTimer) { clearTimeout(clearCredTimer); clearCredTimer = null; }
      clearCredConfirm = false;
      btn.disabled = true;
      try {
        const { data, error } = await sb.rpc('set_google_sync_credentials', {
          p_bridge_url: '',
          p_bridge_token: '',
          p_clear: true
        });
        if (error || !data?.ok) {
          showMsg(error?.message || data?.error || '削除に失敗しました', false);
          btn.disabled = false;
          return;
        }
        db.googleSyncConfig = { ...getGoogleSyncConfig(), bridgeConfigured: false, syncMode: '' };
        showToast('認証情報を削除しました', 'info');
        openGoogleSyncSettingModal(readSection1Payload());
      } catch (err) {
        showMsg(`通信エラー：${err?.message || err}`, false);
        btn.disabled = false;
      }
    });

    root.querySelector('#gsync-ping-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '確認中...';
      try {
        const { data, error } = await sb.functions.invoke('google-sync', { body: { mode: 'ping' } });
        if (error || !data?.ok) {
          showMsg(data?.error || error?.message || '接続テストに失敗しました', false);
        } else if (data.syncMode === 'push') {
          if (data.lastSyncedAt) {
            showMsg(`✅ 学校GAS連携（Pushモード）稼働中！最終受信: ${new Date(data.lastSyncedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}（カレンダー「${data.calendarName || '設定済'}」取得 ${data.totalFetched || 0}件）`, true);
          } else {
            showMsg('✅ シークレットトークン登録済みです！学校GASに同じ SYNC_SECRET_TOKEN を設定して pushCalendarToChoirLog を実行してください。', true);
          }
        } else {
          const clsMsg = data.classroomApiEnabled
            ? `Classroom ${data.classroomCount}件`
            : 'Classroom API未有効（カレンダー連携は利用可）';
          showMsg(`✅ 接続成功！Googleカレンダー ${data.calendarCount}件 / ${clsMsg} を確認しました。`, true);
        }
      } catch (err) {
        showMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        btn.disabled = false;
        btn.textContent = '📡 接続・状態テスト';
      }
    });

    // Classroom / カレンダー一覧取得
    root.querySelector('#gsync-fetch-list-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '一覧取得中...';
      try {
        const { data, error } = await sb.functions.invoke('google-sync', { body: { mode: 'list_resources' } });
        if (error || !data?.ok) {
          showMsg(data?.error || error?.message || '一覧の取得に失敗しました', false);
          return;
        }
        fetchedCourses = Array.isArray(data.courses) ? data.courses : [];
        fetchedCalendars = Array.isArray(data.calendars) ? data.calendars : [];

        const pickerArea = root.querySelector('#gsync-picker-area');
        const courseSel = root.querySelector('#gsync-course-select');
        const courseNote = root.querySelector('#gsync-course-note');
        const calSel = root.querySelector('#gsync-cal-select');

        if (pickerArea) pickerArea.classList.remove('hidden');
        const curClsId = root.querySelector('#gsync-cls-id')?.value.trim() || '';
        const curClsName = root.querySelector('#gsync-cls-name')?.value.trim() || '';
        const curCalId = root.querySelector('#gsync-cal-id')?.value.trim() || '';
        const curCalName = root.querySelector('#gsync-cal-name')?.value.trim() || '';
        const norm = s => String(s || '').replace(/[\u3000\s]+/g, ' ').trim().toLowerCase();

        if (courseSel) {
          courseSel.innerHTML = [
            '<option value="">（一覧からClassroomを選択）</option>',
            ...fetchedCourses.map(c => {
              const matched = (curClsId && c.id === curClsId) || (!curClsId && norm(c.name) === norm(curClsName));
              return `<option value="${esc(c.id)}" data-name="${esc(c.name)}" data-cal="${esc(c.calendarId || '')}" ${matched ? 'selected' : ''}>${esc(c.name)}${c.section ? ` (${esc(c.section)})` : ''}</option>`;
            })
          ].join('');
        }

        if (courseNote) {
          if (!data.classroomApiEnabled && data.classroomNote) {
            courseNote.textContent = `💡 ${data.classroomNote}`;
            courseNote.classList.remove('hidden');
          } else {
            courseNote.classList.add('hidden');
          }
        }

        if (calSel) {
          calSel.innerHTML = [
            '<option value="">（一覧からGoogleカレンダーを選択）</option>',
            ...fetchedCalendars.map(c => {
              const matched = (curCalId && c.id === curCalId) || (!curCalId && norm(c.name) === norm(curCalName));
              return `<option value="${esc(c.id)}" data-name="${esc(c.name)}" ${matched ? 'selected' : ''}>${esc(c.name)}</option>`;
            })
          ].join('');
        }

        // 初期候補と一致したものがあればID欄も即時補完
        if (courseSel && courseSel.value) {
          const opt = courseSel.options[courseSel.selectedIndex];
          root.querySelector('#gsync-cls-id').value = courseSel.value;
          if (opt?.dataset?.name) root.querySelector('#gsync-cls-name').value = opt.dataset.name;
        }
        if (calSel && calSel.value) {
          const opt = calSel.options[calSel.selectedIndex];
          root.querySelector('#gsync-cal-id').value = calSel.value;
          if (opt?.dataset?.name) root.querySelector('#gsync-cal-name').value = opt.dataset.name;
        }

        showMsg(`✅ Classroom ${fetchedCourses.length}件・Googleカレンダー ${fetchedCalendars.length}件を取得しました。選択して保存してください。`, true);
      } catch (err) {
        showMsg(`通信エラー：${err?.message || err}`, false);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔍 Googleから一覧を取得して選ぶ';
      }
    });

    root.querySelector('#gsync-course-select')?.addEventListener('change', e => {
      const sel = e.currentTarget;
      const opt = sel.options[sel.selectedIndex];
      if (!sel.value || !opt) return;
      root.querySelector('#gsync-cls-id').value = sel.value;
      root.querySelector('#gsync-cls-name').value = opt.dataset.name || '';
      // Classroom自動カレンダーへの勝手な紐づけはフォールバック許可ON時のみ行う
      const allowClsCal = Boolean(root.querySelector('#gsync-allow-cls-cal')?.checked);
      const linkedCalId = opt.dataset.cal || '';
      if (allowClsCal && linkedCalId) {
        const hitCal = fetchedCalendars.find(c => c.id === linkedCalId);
        const calIdIn = root.querySelector('#gsync-cal-id');
        if (calIdIn && !calIdIn.value.trim()) {
          calIdIn.value = linkedCalId;
          if (hitCal) root.querySelector('#gsync-cal-name').value = hitCal.name;
          const calSel = root.querySelector('#gsync-cal-select');
          if (calSel) calSel.value = linkedCalId;
        }
      }
    });

    root.querySelector('#gsync-cal-select')?.addEventListener('change', e => {
      const sel = e.currentTarget;
      const opt = sel.options[sel.selectedIndex];
      if (!sel.value || !opt) return;
      root.querySelector('#gsync-cal-id').value = sel.value;
      root.querySelector('#gsync-cal-name').value = opt.dataset.name || '';
    });

    // カレンダー名・Classroom名を手入力で変更したら古い固定IDを自動クリア（旧カレンダーへの誤固定を防止）
    root.querySelector('#gsync-cal-name')?.addEventListener('input', () => {
      const calIdIn = root.querySelector('#gsync-cal-id');
      if (calIdIn && calIdIn.value) calIdIn.value = '';
    });
    root.querySelector('#gsync-cls-name')?.addEventListener('input', () => {
      const clsIdIn = root.querySelector('#gsync-cls-id');
      if (clsIdIn && clsIdIn.value) clsIdIn.value = '';
    });
    root.querySelector('#gsync-clear-cal-id-btn')?.addEventListener('click', () => {
      const calIdIn = root.querySelector('#gsync-cal-id');
      if (calIdIn) calIdIn.value = '';
      showMsg('カレンダーID指定をクリアしました（カレンダー名で照合されます）', true);
    });

    const readSection1Payload = () => ({
      classroomName: (root.querySelector('#gsync-cls-name')?.value || '').trim(),
      classroomId: (root.querySelector('#gsync-cls-id')?.value || '').trim(),
      calendarName: (root.querySelector('#gsync-cal-name')?.value || '').trim(),
      calendarId: (root.querySelector('#gsync-cal-id')?.value || '').trim(),
      autoSyncOnOpen: Boolean(root.querySelector('#gsync-auto-open')?.checked),
      ignorePastEvents: Boolean(root.querySelector('#gsync-ignore-past')?.checked),
      autoCreateChoirEvents: Boolean(root.querySelector('#gsync-auto-create-ev')?.checked),
      allowClassroomCalendarFallback: Boolean(root.querySelector('#gsync-allow-cls-cal')?.checked),
      treatEmptyCalendarDaysAsOff: Boolean(root.querySelector('#gsync-empty-as-off')?.checked),
      enablePushBackToCalendar: Boolean(root.querySelector('#gsync-push-back')?.checked),
      defaultOriginPlace: (root.querySelector('#gsync-default-origin')?.value || '').trim(),
      excludeKeywords: (root.querySelector('#gsync-exclude-kw')?.value || '').trim()
    });

    const saveConfigPayload = async () => {
      const payload = readSection1Payload();
      const { data, error } = await sb.rpc('save_google_sync_config', { p_config: payload });
      if (error || !data?.ok) {
        throw new Error(error?.message || data?.error || '設定の保存に失敗しました');
      }
      db.googleSyncConfig = { ...DEFAULT_GOOGLE_SYNC_CONFIG, ...(data.config || payload) };
      ui._lastSidebarSig = '';
      return db.googleSyncConfig;
    };

    root.querySelector('#gsync-save-cfg-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await saveConfigPayload();
        closeModal(true);
        renderView();
        showToast('📅 Classroom・カレンダー連携設定を保存しました', 'success');
      } catch (err) {
        showMsg(err?.message || '保存エラー', false);
      } finally {
        btn.disabled = false;
      }
    });

    root.querySelector('#gsync-save-and-run-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '保存・取込中...';
      try {
        await saveConfigPayload();
        closeModal(true);
        await runGoogleCalendarSync({ trigger: 'manual', fiscalYear: getSelectedAnnualFiscalYear() });
      } catch (err) {
        showMsg(err?.message || 'エラーが発生しました', false);
      } finally {
        btn.disabled = false;
        btn.textContent = isPushConfigured ? '🔄 保存して最新受信を確認' : '🔄 保存して今すぐ予定を取込';
      }
    });
  }, { wide: true });
}
window.openGoogleSyncSettingModal = openGoogleSyncSettingModal;

// ----------------------------------------------------------------------------
// 6. カレンダー変更・削除検知の確認モーダル（削除予定は勝手に消さず確認して処理）
// ----------------------------------------------------------------------------
async function bulkPurgeCalendarDeletedSyncItems(targets) {
  if (!sb) throw new Error('データベース未接続です');
  const list = Array.isArray(targets) ? targets.filter(x => x && x.id && x.sync_state === 'calendar_deleted') : [];
  if (!list.length) return { count: 0 };

  if (typeof markLocalWrite === 'function') markLocalWrite();
  const syncIds = list.map(x => String(x.id));

  const rpcRes = await sb.rpc('purge_calendar_deleted_sync_items_atomic', { p_sync_ids: syncIds });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      throw new Error(rpcRes.data.error || 'カレンダー削除予定の一括整理に失敗しました');
    }
    const delEvSet = new Set(Array.isArray(rpcRes.data.deletedEventIds) ? rpcRes.data.deletedEventIds.map(String) : []);
    const delPlanDates = Array.isArray(rpcRes.data.deletedPlanDates) ? rpcRes.data.deletedPlanDates.map(d => String(d).slice(0, 10)) : [];
    const delSyncSet = new Set(Array.isArray(rpcRes.data.deletedSyncIds) ? rpcRes.data.deletedSyncIds.map(String) : syncIds);
    if (delEvSet.size) {
      db.events = (db.events || []).filter(e => !delEvSet.has(String(e.id)));
    }
    delPlanDates.forEach(d => { if (db.dailyPlans) delete db.dailyPlans[d]; });
    db.calendarSyncItems = (db.calendarSyncItems || []).filter(x => !delSyncSet.has(String(x?.id)));
    return { count: delSyncSet.size };
  }
  if (rpcRes.error && !/purge_calendar_deleted_sync_items_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
    throw rpcRes.error;
  }

  const eventIdsToDelete = [];
  const planDatesToDelete = [];
  list.forEach(target => {
    if (target.item_kind === 'event' && target.linked_event_id) {
      const ev = (db.events || []).find(e => String(e.id) === String(target.linked_event_id));
      if (ev && isGcalImportedEvent(ev) && !isProtectedUserEditedEvent(ev)) {
        eventIdsToDelete.push(String(ev.id));
      }
    } else if (target.linked_plan_date) {
      const d = String(target.linked_plan_date).slice(0, 10);
      const dp = db.dailyPlans && db.dailyPlans[d];
      const hasUserContent = dp && (
        (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
        String(dp.actual_log || '').trim() !== '' ||
        (dp.part_plans && Object.values(dp.part_plans).some(v => String(v || '').trim() !== ''))
      );
      if (dp && !hasUserContent) {
        planDatesToDelete.push(d);
      }
    }
  });

  if (eventIdsToDelete.length) {
    const uniqEvIds = [...new Set(eventIdsToDelete)];
    const evDelRes = await sb.from('choir_events').delete().in('id', uniqEvIds).select('id');
    assertAffectedRows(evDelRes, 0);
    const delSet = new Set(uniqEvIds);
    db.events = (db.events || []).filter(e => !delSet.has(String(e.id)));
  }
  if (planDatesToDelete.length) {
    const uniqDates = [...new Set(planDatesToDelete)];
    const dpDelRes = await sb.from('daily_plans').delete().in('date', uniqDates).select('date');
    assertAffectedRows(dpDelRes, 0);
    uniqDates.forEach(d => { if (db.dailyPlans) delete db.dailyPlans[d]; });
  }

  const syncDelRes = await sb.from('calendar_sync_items').delete().in('id', syncIds).select('id');
  assertAffectedRows(syncDelRes, syncIds.length > 0 ? 1 : 0, 'カレンダー取込項目の削除に失敗しました');
  const syncIdSet = new Set(syncIds);
  db.calendarSyncItems = (db.calendarSyncItems || []).filter(x => !syncIdSet.has(String(x?.id)));
  return { count: syncIds.length };
}

function openCalendarSyncReviewModal(initialFilter = 'attention') {
  const canEdit = canEditAnnualPlan();
  let filterMode = initialFilter;
  let kindFilter = 'all';

  const renderModalContent = root => {
    const allItems = [...(db.calendarSyncItems || [])].sort((a, b) =>
      String(a.target_date || '').localeCompare(String(b.target_date || ''))
    );
    const attentionItems = allItems.filter(it => it.sync_state === 'updated' || it.sync_state === 'calendar_deleted');
    const baseShown = filterMode === 'attention' ? attentionItems : allItems;
    const shown = (filterMode === 'all' && kindFilter !== 'all')
      ? baseShown.filter(it => it.item_kind === kindFilter)
      : baseShown;

    const kindBadge = kind => {
      if (kind === 'event') return '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">🎤 本番予定</span>';
      if (kind === 'project') return '<span class="px-1.5 py-0.5 rounded bg-pink-50 border border-pink-200 text-pink-900 text-[10px] font-extrabold">🎉 企画予定</span>';
      if (kind === 'partial') return '<span class="px-1.5 py-0.5 rounded bg-violet-100 text-violet-900 text-[10px] font-extrabold">👥 一部部員の予定</span>';
      if (kind === 'off') return '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-extrabold">🌿 休み(OFF)</span>';
      if (kind === 'other') return '<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold">📢 お知らせ・外部演奏会</span>';
      return '<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">🎵 部活の練習予定</span>';
    };

    const stateBadge = st => {
      if (st === 'calendar_deleted') return '<span class="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">⚠️ カレンダー側で削除</span>';
      if (st === 'updated') return '<span class="px-1.5 py-0.5 rounded bg-amber-400 text-navy-950 text-[10px] font-extrabold">🔄 カレンダー変更あり</span>';
      if (st === 'unlinked') return '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-extrabold">ChoirLog保持(連携解除)</span>';
      if (st === 'ignored') return '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-500 text-[10px] font-extrabold">対象外</span>';
      return '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">同期済</span>';
    };

    root.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-extrabold text-slate-900">📅 カレンダー取込予定・変更/削除の確認</h2>
            <p class="text-[11px] text-slate-500">カレンダーで削除された予定は自動削除せず、ここで残すか削除するか選べます。</p>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold shrink-0">×</button>
        </div>

        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
            <button type="button" data-rev-tab="attention"
              class="rev-tab-btn px-3 py-1.5 rounded-lg text-xs font-extrabold ${filterMode === 'attention' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              🔔 要確認（${attentionItems.length}）
            </button>
            <button type="button" data-rev-tab="all"
              class="rev-tab-btn px-3 py-1.5 rounded-lg text-xs font-extrabold ${filterMode === 'all' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              📋 取込一覧（${allItems.length}）
            </button>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${canEdit ? `
              <button type="button" id="rev-reclassify-promo-btn"
                class="px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold">
                🧹 宣伝・挟み込み等の誤練習判定を再整理
              </button>
            ` : ''}
            ${canEdit && (db.events || []).some(isGcalImportedEvent) ? `
              <button type="button" id="rev-open-cleanup-btn"
                class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
                🧹 不要な取込本番を一括整理
              </button>
            ` : ''}
            ${canEdit && attentionItems.some(x => x.sync_state === 'updated') ? `
              <button type="button" id="rev-ack-all-updated-btn"
                class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">
                ✅ 変更通知をすべて確認済みにする
              </button>
            ` : ''}
            ${canEdit && attentionItems.some(x => x.sync_state === 'calendar_deleted') ? `
              <div class="w-full flex items-center justify-between gap-2 flex-wrap pt-1.5 border-t border-slate-200">
                <button type="button" id="rev-keep-all-deleted-btn"
                  class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-extrabold">
                  📌 削除済をすべて保持
                </button>
                <button type="button" id="rev-purge-all-deleted-btn"
                  class="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shadow-sm">
                  🗑️ カレンダー削除済（${attentionItems.filter(x => x.sync_state === 'calendar_deleted').length}件）を一括削除
                </button>
              </div>
            ` : ''}
          </div>
        </div>

        ${filterMode === 'all' ? `
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            ${[
              { id: 'all', label: `すべて (${allItems.length})` },
              { id: 'practice', label: `🎵 部活練習 (${allItems.filter(x => x.item_kind === 'practice').length})` },
              { id: 'event', label: `🎤 本番 (${allItems.filter(x => x.item_kind === 'event').length})` },
              { id: 'project', label: `🎉 企画 (${allItems.filter(x => x.item_kind === 'project').length})` },
              { id: 'partial', label: `👥 一部部員 (${allItems.filter(x => x.item_kind === 'partial').length})` },
              { id: 'off', label: `🌿 休み (${allItems.filter(x => x.item_kind === 'off').length})` },
              { id: 'other', label: `📢 お知らせ・外部演奏会 (${allItems.filter(x => x.item_kind === 'other').length})` }
            ].map(ch => `
              <button type="button" data-rev-kind="${ch.id}"
                class="rev-kind-chip shrink-0 px-2.5 py-1 rounded-full text-[11px] font-extrabold border transition ${kindFilter === ch.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'}">
                ${esc(ch.label)}
              </button>
            `).join('')}
          </div>
        ` : ''}

        <div class="space-y-2 pr-0.5">
          ${shown.length ? shown.map(it => `
            <div class="p-3 rounded-2xl border ${it.sync_state === 'calendar_deleted' ? 'bg-rose-50/70 border-rose-200' : (it.sync_state === 'updated' ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200')} space-y-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs font-extrabold text-slate-900">${esc(formatJPDate(it.target_date))}</span>
                  ${!it.is_all_day && it.start_time ? `<span class="text-[11px] font-bold text-slate-600">${esc(it.start_time)}〜${esc(it.end_time)}</span>` : '<span class="text-[10px] font-bold text-slate-500">終日</span>'}
                  ${kindBadge(it.item_kind)}
                  ${it.kind_locked ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold" title="手動で種別固定済">🔒 種別固定</span>' : ''}
                  ${stateBadge(it.sync_state)}
                </div>
                ${(canEdit && it.sync_state !== 'calendar_deleted' && it.sync_state !== 'ignored') ? `
                  <label class="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                    <span>種別:</span>
                    <select data-change-sync-kind="${esc(it.id)}"
                      class="change-sync-kind-sel px-2 py-1 rounded-xl bg-white border border-slate-300 text-[11px] font-extrabold text-slate-800">
                      <option value="practice" ${it.item_kind === 'practice' ? 'selected' : ''}>🎵 部活の練習予定</option>
                      <option value="event" ${it.item_kind === 'event' ? 'selected' : ''}>🎤 本番予定</option>
                      <option value="project" ${it.item_kind === 'project' ? 'selected' : ''}>🎉 企画予定</option>
                      <option value="partial" ${it.item_kind === 'partial' ? 'selected' : ''}>👥 一部部員の予定</option>
                      <option value="off" ${it.item_kind === 'off' ? 'selected' : ''}>🌿 練習休み(OFF)</option>
                      <option value="other" ${it.item_kind === 'other' ? 'selected' : ''}>📢 お知らせ・外部演奏会</option>
                    </select>
                  </label>
                ` : ''}
              </div>
              <p class="text-xs font-extrabold text-slate-900">${esc(it.summary || '（無題の予定）')}${it.location ? ` <span class="text-[11px] font-semibold text-slate-600">📍${esc(it.location)}</span>` : ''}</p>
              ${it.change_summary ? `<p class="text-[11px] font-bold ${it.sync_state === 'calendar_deleted' ? 'text-rose-800' : 'text-amber-900'}">${esc(it.change_summary)}</p>` : ''}

              ${canEdit ? `
                <div class="flex items-center gap-1.5 flex-wrap pt-1">
                  ${it.sync_state === 'updated' ? `
                    <button type="button" data-ack-id="${esc(it.id)}"
                      class="ack-upd-btn px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">
                      ✅ 確認済みにする
                    </button>
                  ` : ''}
                  ${it.sync_state === 'calendar_deleted' ? `
                    <div class="w-full flex items-center justify-between gap-2 flex-wrap">
                      <button type="button" data-keep-id="${esc(it.id)}"
                        class="keep-del-btn min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-extrabold">
                        📌 ChoirLogの予定として残す
                      </button>
                      <button type="button" data-purge-id="${esc(it.id)}"
                        class="purge-del-btn min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold">
                        🗑️ ChoirLog側も削除（予定取消）
                      </button>
                    </div>
                  ` : ''}
                  ${it.sync_state === 'synced' ? `
                    ${it.item_kind === 'event' && !(it.linked_event_id && (db.events || []).some(e => String(e.id) === String(it.linked_event_id))) ? `
                      <button type="button" data-promote-ev-id="${esc(it.id)}"
                        class="promote-ev-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">
                        ＋ 🎤 本番予定に追加
                      </button>
                    ` : ''}
                    <button type="button" data-ignore-id="${esc(it.id)}"
                      class="ignore-item-btn px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[10px] font-bold">
                      ${it.linked_event_id && (db.events || []).some(e => String(e.id) === String(it.linked_event_id)) ? '🚫 本番から除外・対象外にする' : '集計・取込対象外にする'}
                    </button>
                  ` : ''}
                  ${it.sync_state === 'ignored' ? `
                    <button type="button" data-restore-id="${esc(it.id)}"
                      class="restore-item-btn px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">
                      同期対象に戻す
                    </button>
                  ` : ''}
                </div>
              ` : ''}
            </div>
          `).join('') : `
            <div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-500">
              ${filterMode === 'attention' ? '✅ 現在、確認待ちの変更・削除予定はありません。' : 'まだ取り込まれたカレンダー予定はありません。'}
            </div>
          `}
        </div>
      </div>
    `;

    root.querySelectorAll('.rev-tab-btn').forEach(b => b.addEventListener('click', () => {
      filterMode = b.dataset.revTab || 'attention';
      renderModalContent(root);
    }));

    root.querySelectorAll('.rev-kind-chip').forEach(b => b.addEventListener('click', () => {
      kindFilter = b.dataset.revKind || 'all';
      renderModalContent(root);
    }));

    root.querySelector('#rev-reclassify-promo-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const { data, error } = await sb.rpc('reclassify_promo_calendar_items');
        if (error) throw error;
        if (!data?.ok) throw new Error(data?.error || '再分類に失敗しました');
        if (typeof pullFromSupabase === 'function') await pullFromSupabase();
        renderModalContent(root);
        renderView();
        const cnt = Number(data.reclassifiedCount || 0);
        const pCnt = Number(data.cleanedPlanCount || 0);
        showToast(
          cnt > 0
            ? `🧹 宣伝・挟み込み等 ${cnt}件 を「一部部員（練習カウント外）」へ変更しました${pCnt ? `（自動練習枠 ${pCnt}日分整理）` : ''}`
            : (pCnt > 0
                ? `🧹 残っていた自動練習枠 ${pCnt}日分 を練習カウント外へ整理しました`
                : '宣伝・挟み込み等の誤練習判定データはありませんでした'),
          (cnt > 0 || pCnt > 0) ? 'success' : 'info'
        );
      } catch (err) {
        const msg = String(err?.message || err);
        if (/reclassify_promo_calendar_items|does not exist|schema cache/i.test(msg)) {
          showToast('先に Supabase SQL Editor で v20.80 マイグレーションを実行してください', 'error');
        } else {
          showToast(`再整理エラー：${msg}`, 'error');
        }
      } finally {
        btn.disabled = false;
      }
    });

    root.querySelectorAll('.change-sync-kind-sel').forEach(sel => sel.addEventListener('change', async () => {
      const id = sel.dataset.changeSyncKind;
      const nextKind = sel.value;
      if (!id || !nextKind) return;
      sel.disabled = true;
      const ok = await changeCalendarSyncItemKind(id, nextKind);
      if (ok) {
        renderModalContent(root);
        renderView();
      } else {
        sel.disabled = false;
      }
    }));

    const patchLocalSyncItem = (id, patch) => {
      db.calendarSyncItems = (db.calendarSyncItems || []).map(x => (x.id === id ? { ...x, ...patch } : x));
    };

    root.querySelector('#rev-ack-all-updated-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      const ids = attentionItems.filter(x => x.sync_state === 'updated').map(x => x.id);
      if (!ids.length) return;
      btn.disabled = true;
      try {
        const nowIso = new Date().toISOString();
        const updRes = await sb.from('calendar_sync_items')
          .update({ sync_state: 'synced', change_summary: '', updated_at: nowIso })
          .in('id', ids)
          .select('id');
        assertAffectedRows(updRes, 1, '変更通知の更新に失敗しました');
        ids.forEach(id => patchLocalSyncItem(id, { sync_state: 'synced', change_summary: '', updated_at: nowIso }));
        renderModalContent(root);
        renderView();
        showToast('✅ 変更通知を確認済みにしました', 'success');
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
        btn.disabled = false;
      }
    });

    root.querySelector('#rev-keep-all-deleted-btn')?.addEventListener('click', async e => {
      if (!sb) return;
      const btn = e.currentTarget;
      const targets = attentionItems.filter(x => x.sync_state === 'calendar_deleted');
      if (!targets.length) return;
      const ok = await openConfirmDialog({
        title: '削除済予定を一括保持',
        message: `カレンダー側で削除された予定 ${targets.length}件 を、すべてChoirLog側の予定として保持し通知を消しますか？`,
        confirmLabel: 'すべて保持する',
        tone: 'primary'
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const ids = targets.map(x => x.id);
        const nowIso = new Date().toISOString();
        const updRes = await sb.from('calendar_sync_items')
          .update({ sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso })
          .in('id', ids)
          .select('id');
        assertAffectedRows(updRes, 1, '予定の保持更新に失敗しました');
        ids.forEach(id => patchLocalSyncItem(id, { sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso }));
        renderModalContent(root);
        renderView();
        showToast(`📌 ${ids.length}件を保持済にして通知を解消しました`, 'info');
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
        btn.disabled = false;
      }
    });

    root.querySelector('#rev-purge-all-deleted-btn')?.addEventListener('click', async e => {
      const targets = attentionItems.filter(x => x.sync_state === 'calendar_deleted');
      if (!sb || !targets.length) return;
      const ok = await openConfirmDialog({
        title: '削除済予定を一括整理・削除',
        message: `カレンダー側で削除された予定 ${targets.length}件 を一括で整理・削除しますか？\n（※現在「同期済」の必要な予定や年間指導計画、および曲・日誌・記録が入っている予定は一切消えません）`,
        confirmLabel: '一括削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      const btn = e.currentTarget;
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '一括整理中...';
      try {
        await bulkPurgeCalendarDeletedSyncItems(targets);
        renderModalContent(root);
        renderView();
        showToast(`🗑️ カレンダー削除済の不要予定 ${targets.length}件 を一括整理しました`, 'success');
      } catch (err) {
        showToast(`一括削除エラー：${err?.message || err}`, 'error');
        btn.disabled = false;
        btn.textContent = prevText;
      }
    });

    root.querySelectorAll('.ack-upd-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.ackId;
      if (!sb || !id || b.disabled) return;
      b.disabled = true;
      try {
        const nowIso = new Date().toISOString();
        const updRes = await sb.from('calendar_sync_items')
          .update({ sync_state: 'synced', change_summary: '', updated_at: nowIso })
          .eq('id', id)
          .select('id');
        if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
        assertAffectedRows(updRes, 1, '対象項目が見つからないか、更新権限がありません');
        patchLocalSyncItem(id, { sync_state: 'synced', change_summary: '', updated_at: nowIso });
        renderModalContent(root);
        renderView();
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    }));

    root.querySelectorAll('.keep-del-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.keepId;
      if (!sb || !id || b.disabled) return;
      b.disabled = true;
      try {
        const nowIso = new Date().toISOString();
        const updRes = await sb.from('calendar_sync_items')
          .update({ sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso })
          .eq('id', id)
          .select('id');
        if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
        assertAffectedRows(updRes, 1, '対象項目が見つからないか、更新権限がありません');
        patchLocalSyncItem(id, { sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso });
        renderModalContent(root);
        renderView();
        showToast('📌 ChoirLog側の予定をそのまま保持しました', 'info');
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    }));

    root.querySelectorAll('.purge-del-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.purgeId;
      const target = (db.calendarSyncItems || []).find(x => x.id === id);
      if (!sb || !target) return;
      const ok = await openConfirmDialog({
        title: '予定の取り消し確認',
        message: `「${formatJPDate(target.target_date)} ${target.summary}」をChoirLogの予定からも取り消しますか？\n（※すでに入力された練習日誌や大会記録がある場合は保護されます）`,
        confirmLabel: '取り消す',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      b.disabled = true;
      try {
        await bulkPurgeCalendarDeletedSyncItems([target]);
        renderModalContent(root);
        renderView();
        showToast('🗑️ 削除された予定の取り消しを反映しました', 'success');
      } catch (err) {
        showToast(`削除反映エラー：${err?.message || err}`, 'error');
        b.disabled = false;
      }
    }));

    root.querySelector('#rev-open-cleanup-btn')?.addEventListener('click', () => {
      openGcalEventsCleanupModal();
    });

    root.querySelectorAll('.promote-ev-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.promoteEvId;
      const target = (db.calendarSyncItems || []).find(x => x.id === id);
      if (!sb || !target) return;
      b.disabled = true;
      try {
        const dateIso = String(target.target_date || '').slice(0, 10);
        const title = String(target.summary || '本番・行事').trim();
        const newEvId = `ev_gcal_${dateIso.replace(/-/g, '')}_${Math.random().toString(36).slice(2, 7)}`;
        const evType = typeof inferEventTypeFromName === 'function' ? inferEventTypeFromName(title, '') : 'concert';
        const nextItem = {
          id: newEvId,
          name: title,
          date: dateIso,
          venue: String(target.location || ''),
          venueId: '',
          note: target.description ? `[Googleカレンダー連携]\n${target.description}` : '[Googleカレンダー連携]',
          seriesKey: '',
          eventType: evType,
          stages: [],
          songIds: [],
          scheduleFiles: [],
          scheduleUrl: '',
          result: '',
          conductor: '',
          accompanist: '',
          recordingUrl: '',
          reflection: '',
          manualSongs: []
        };
        if (typeof saveSingleEventInSupabase === 'function') {
          await saveSingleEventInSupabase(nextItem, { expectedUpdatedAt: null, overwriteScheduleFiles: false });
        } else if (typeof mutateEventInSupabase === 'function') {
          await mutateEventInSupabase(list => [...list, nextItem]);
        }
        const nowIso = new Date().toISOString();
        const linkRes = await sb.from('calendar_sync_items').update({ linked_event_id: newEvId, updated_at: nowIso }).eq('id', id).select('id');
        assertAffectedRows(linkRes, 1, 'カレンダー項目への本番紐づけに失敗しました');
        patchLocalSyncItem(id, { linked_event_id: newEvId, updated_at: nowIso });
        renderModalContent(root);
        renderView();
        showToast(`🎤 「${title}」を本番予定に追加しました`, 'success');
      } catch (err) {
        showToast(`追加エラー：${err?.message || err}`, 'error');
        b.disabled = false;
      }
    }));

    root.querySelectorAll('.ignore-item-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.ignoreId;
      const target = (db.calendarSyncItems || []).find(x => x.id === id);
      if (!sb || !id || !target) return;
      const linkedEv = target.linked_event_id
        ? (db.events || []).find(e => String(e.id) === String(target.linked_event_id))
        : null;
      if (linkedEv) {
        const ok = await openConfirmDialog({
          title: '本番予定から除外しますか？',
          message: `「${linkedEv.name || target.summary || '本番予定'}」を本番予定から除外し、今後自動取込されないようにします。${isGcalImportedEvent(linkedEv) && !isProtectedUserEditedEvent(linkedEv) ? '\n（※ChoirLog側の本番予定からも削除されます）' : ''}`,
          confirmLabel: '除外して削除',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
      }
      b.disabled = true;
      try {
        if (linkedEv && isGcalImportedEvent(linkedEv) && !isProtectedUserEditedEvent(linkedEv)) {
          await purgeGcalImportedEvents([linkedEv.id]);
        } else {
          const nowIso = new Date().toISOString();
          const updRes = await sb.from('calendar_sync_items')
            .update({ sync_state: 'ignored', linked_event_id: '', updated_at: nowIso })
            .eq('id', id)
            .select('id');
          assertAffectedRows(updRes, 1, '対象外ロックの更新に失敗しました');
          patchLocalSyncItem(id, { sync_state: 'ignored', linked_event_id: '', updated_at: nowIso });
        }
        renderModalContent(root);
        renderView();
        showToast('🚫 対象外にロックしました（今後自動取込されません）', 'info');
      } catch (err) {
        showToast(`更新エラー：${err?.message || err}`, 'error');
        b.disabled = false;
      }
    }));

    root.querySelectorAll('.restore-item-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.restoreId;
      if (!sb || !id || b.disabled) return;
      b.disabled = true;
      try {
        const nowIso = new Date().toISOString();
        const updRes = await sb.from('calendar_sync_items').update({ sync_state: 'synced', updated_at: nowIso }).eq('id', id).select('id');
        assertAffectedRows(updRes, 1, '同期対象への復元に失敗しました');
        patchLocalSyncItem(id, { sync_state: 'synced', updated_at: nowIso });
        renderModalContent(root);
        renderView();
      } catch (err) {
        showToast(`復元エラー：${err?.message || err}`, 'error');
      } finally {
        if (b.isConnected) b.disabled = false;
      }
    }));
  };

  openModal('<div id="gcal-review-wrap"></div>', root => {
    const wrap = root.querySelector('#gcal-review-wrap') || root;
    renderModalContent(wrap);
  }, { wide: true });
}
window.openCalendarSyncReviewModal = openCalendarSyncReviewModal;

// ----------------------------------------------------------------------------
// 7. 管理職提出用 A4専用帳票HTMLビルダー & ワンボタンPDF生成・印刷
// ----------------------------------------------------------------------------
function buildAnnualPlanPrintHTML(fy, plan, stats) {
  const wareki = formatWarekiFiscalYear(fy);
  const todayStr = formatJPDate(typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10));
  const clubName = String(plan.club_name || '合唱部').trim() || '合唱部';
  const schoolName = String(plan.school_name || '').trim();
  const advisorNames = String(plan.advisor_names || getDefaultAdvisorNames() || '未設定').trim();

  const monthRowsHtml = FISCAL_MONTHS.map(m => {
    const k = String(m);
    const cell = (plan.monthly_plans && plan.monthly_plans[k]) || {};
    const mStat = stats.monthlyStats[k] || { activeDays: 0, eventDays: 0, totalMinutes: 0 };
    const mEvents = stats.eventsByMonth[k] || [];

    const autoEventLines = mEvents.map(ev => {
      const dayNum = Number(ev.date.slice(8, 10));
      const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(ev.date) : '';
      const venuePart = ev.venueName ? `（${ev.venueName}）` : '';
      const awardPart = ev.awardText ? `［${ev.awardText}］` : '';
      return `・${m}/${dayNum}(${wd}) ${ev.name}${venuePart}${awardPart}`;
    });

    const manualEvText = String(cell.events_text || '').trim();
    const combinedEvents = [
      ...autoEventLines,
      ...(manualEvText ? manualEvText.split('\n').map(s => s.trim()).filter(Boolean) : [])
    ];
    // 重複行の簡易除去
    const uniqEventLines = [...new Set(combinedEvents)];

    const focusParts = [];
    if (String(cell.focus || '').trim()) focusParts.push(String(cell.focus).trim());
    if (String(cell.note || '').trim()) focusParts.push(`※${String(cell.note).trim()}`);

    return `
      <tr class="ap-avoid-break">
        <td class="ap-td ap-td-center ap-font-bold">${m}月<div class="ap-subtext">${mStat.year}</div></td>
        <td class="ap-td ap-td-center">
          <div class="ap-font-bold">${mStat.activeDays}日</div>
          <div class="ap-subtext">(${formatHoursFromMinutes(mStat.totalMinutes)})</div>
        </td>
        <td class="ap-td">${esc(cell.goal || '').replace(/\n/g, '<br>')}</td>
        <td class="ap-td">${uniqEventLines.map(l => esc(l)).join('<br>')}</td>
        <td class="ap-td">${esc(focusParts.join('\n')).replace(/\n/g, '<br>')}</td>
      </tr>
    `;
  }).join('');

  const eventTableHtml = stats.events.length ? `
    <div class="ap-section ap-avoid-break">
      <h3 class="ap-h3">3. 主な大会・演奏会・行事予定（会場・実績一覧）</h3>
      <table class="ap-table">
        <thead>
          <tr>
            <th class="ap-th" style="width:16%;">期日</th>
            <th class="ap-th" style="width:30%;">大会・演奏会・行事名</th>
            <th class="ap-th" style="width:12%;">区分</th>
            <th class="ap-th" style="width:22%;">会場</th>
            <th class="ap-th" style="width:20%;">演奏曲・結果・備考</th>
          </tr>
        </thead>
        <tbody>
          ${stats.events.map(ev => {
            const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(ev.date) : '';
            const md = `${Number(ev.date.slice(5, 7))}月${Number(ev.date.slice(8, 10))}日(${wd})`;
            const extra = [
              ev.awardText ? `結果: ${ev.awardText}` : '',
              ev.songTitles.length ? `曲: ${ev.songTitles.slice(0, 3).join(' / ')}${ev.songTitles.length > 3 ? ' 他' : ''}` : ''
            ].filter(Boolean).join(' ｜ ');
            return `
              <tr class="ap-avoid-break">
                <td class="ap-td ap-td-center">${esc(md)}</td>
                <td class="ap-td ap-font-bold">${esc(ev.name)}</td>
                <td class="ap-td ap-td-center">${esc(ev.typeLabel)}</td>
                <td class="ap-td">${esc(ev.venueName || '未定')}</td>
                <td class="ap-td">${esc(extra)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  return `
    <div class="ap-print-sheet">
      <div class="ap-header">
        <div class="ap-header-top">
          <span>${schoolName ? esc(schoolName) : '部活動年間指導計画書'}</span>
          <span>作成日：${esc(todayStr)}</span>
        </div>
        <h1 class="ap-title">${esc(wareki.full)}　${esc(clubName)}　年間指導計画</h1>
      </div>

      <table class="ap-table ap-meta-table">
        <tbody>
          <tr>
            <th class="ap-th" style="width:13%;">部活動名</th>
            <td class="ap-td ap-font-bold" style="width:22%;">${esc(clubName)}</td>
            <th class="ap-th" style="width:13%;">顧問氏名</th>
            <td class="ap-td" style="width:52%;">${esc(advisorNames)}</td>
          </tr>
          <tr>
            <th class="ap-th">年間活動集計</th>
            <td class="ap-td" colspan="3">
              総活動日数：<b>${stats.totalActiveDays}日</b>（通常・臨時練習 ${stats.totalPracticeDays}日 ／ 本番・行事 ${stats.totalEventDays}日）　｜　
              年間総活動時間：<b>約${formatHoursFromMinutes(stats.totalMinutes)}</b>　｜　
              休養日数：<b>${stats.totalOffDays}日</b>
            </td>
          </tr>
        </tbody>
      </table>

      <div class="ap-section ap-avoid-break">
        <h3 class="ap-h3">1. 年間目標・指導方針および活動・休養日方針</h3>
        <table class="ap-table">
          <tbody>
            <tr>
              <th class="ap-th" style="width:18%;">年間目標・指導方針</th>
              <td class="ap-td">${esc(plan.annual_goal || '（未入力）').replace(/\n/g, '<br>')}</td>
            </tr>
            <tr>
              <th class="ap-th">活動日・時間・休養日</th>
              <td class="ap-td">${esc(plan.activity_policy || '平日（月・火・水・金）放課後、土曜日午前を基本とし、木曜日・日曜日を原則休養日とする。').replace(/\n/g, '<br>')}</td>
            </tr>
            ${String(plan.safety_guidance_note || '').trim() ? `
              <tr>
                <th class="ap-th">安全管理・配慮事項</th>
                <td class="ap-td">${esc(plan.safety_guidance_note).replace(/\n/g, '<br>')}</td>
              </tr>
            ` : ''}
          </tbody>
        </table>
      </div>

      <div class="ap-section">
        <h3 class="ap-h3">2. 月別指導計画（4月〜翌3月）</h3>
        <table class="ap-table ap-paginatable-table">
          <thead>
            <tr>
              <th class="ap-th" style="width:7%;">月</th>
              <th class="ap-th" style="width:10%;">活動日数<br>(時間)</th>
              <th class="ap-th" style="width:24%;">月別の目標</th>
              <th class="ap-th" style="width:29%;">主な行事・本番（会場・結果）</th>
              <th class="ap-th" style="width:30%;">練習の重点・指導内容・備考</th>
            </tr>
          </thead>
          <tbody>
            ${monthRowsHtml}
          </tbody>
        </table>
      </div>

      ${eventTableHtml}
    </div>
  `;
}

function buildAnnualPlanPdfFilename(fy, clubName) {
  const wareki = formatWarekiFiscalYear(fy);
  const safeClub = String(clubName || '合唱部').trim().replace(/[\\/:*?"<>|\s]+/g, '_') || '合唱部';
  return `${wareki.fileTag}_${safeClub}_年間指導計画.pdf`;
}

function loadScriptExternalOnce(src, checkReady, integrity = '') {
  if (checkReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (checkReady()) { resolve(); return; }
      existing.addEventListener('load', () => (checkReady() ? resolve() : reject(new Error('ライブラリの初期化に失敗しました'))), { once: true });
      existing.addEventListener('error', () => reject(new Error('ライブラリの読み込みに失敗しました')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    if (integrity) {
      script.integrity = integrity;
      script.crossOrigin = 'anonymous';
    }
    script.async = true;
    script.onload = () => {
      if (checkReady()) resolve();
      else reject(new Error('PDF生成ライブラリの初期化に失敗しました'));
    };
    script.onerror = () => reject(new Error('PDF生成ライブラリを読み込めませんでした（通信環境を確認してください）'));
    document.head.appendChild(script);
  });
}

function loadPdfLibsOnce() {
  const getLibs = () => {
    const h2c = typeof window.html2canvas === 'function' ? window.html2canvas : null;
    const JsPDFCtor = (window.jspdf && typeof window.jspdf.jsPDF === 'function')
      ? window.jspdf.jsPDF
      : (typeof window.jsPDF === 'function' ? window.jsPDF : null);
    return (h2c && JsPDFCtor) ? { html2canvas: h2c, jsPDF: JsPDFCtor } : null;
  };
  const ready = getLibs();
  if (ready) return Promise.resolve(ready);
  if (_pdfLibsLoadPromise) return _pdfLibsLoadPromise;

  _pdfLibsLoadPromise = Promise.all([
    loadScriptExternalOnce(HTML2CANVAS_CDN_URL, () => typeof window.html2canvas === 'function', HTML2CANVAS_CDN_SRI),
    loadScriptExternalOnce(JSPDF_CDN_URL, () => Boolean((window.jspdf && typeof window.jspdf.jsPDF === 'function') || typeof window.jsPDF === 'function'), JSPDF_CDN_SRI)
  ]).then(() => {
    const libs = getLibs();
    if (!libs) {
      _pdfLibsLoadPromise = null;
      throw new Error('PDF生成ライブラリの初期化に失敗しました');
    }
    return libs;
  }).catch(err => {
    _pdfLibsLoadPromise = null;
    throw err;
  });
  return _pdfLibsLoadPromise;
}

/**
 * 複数ページになり得る帳票HTML（.ap-print-sheet）を、行を途中で切らずに A4ページ（794x1123px）へ自動分割する
 */
function paginateSheetHtmlIntoA4Pages(sheetHtml) {
  const A4_INNER_WIDTH = 718; // 794 - 38 * 2
  const A4_INNER_MAX_H = 1040; // 1123 - 34 * 2 - 安全マージン

  const measureWrap = document.createElement('div');
  measureWrap.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
  const measureHost = document.createElement('div');
  measureHost.style.cssText = `width:${A4_INNER_WIDTH}px;visibility:hidden;pointer-events:none;background:#ffffff;`;
  measureHost.innerHTML = sheetHtml;
  measureWrap.appendChild(measureHost);
  document.body.appendChild(measureWrap);

  const pagesHtml = [];
  try {
    const sheet = measureHost.querySelector('.ap-print-sheet') || measureHost;
    const children = Array.from(sheet.children);

    let curHtmlParts = [];
    let curHeight = 0;

    const flushPage = () => {
      if (!curHtmlParts.length) return;
      pagesHtml.push(curHtmlParts.join(''));
      curHtmlParts = [];
      curHeight = 0;
    };

    const getOuterHeight = el => {
      const rect = el.getBoundingClientRect();
      const cs = window.getComputedStyle(el);
      const mt = parseFloat(cs.marginTop) || 0;
      const mb = parseFloat(cs.marginBottom) || 0;
      return Math.ceil(rect.height + mt + mb);
    };

    for (const child of children) {
      const childH = getOuterHeight(child);
      const pagTable = child.querySelector('table.ap-paginatable-table');

      if (!pagTable) {
        if (curHeight > 0 && curHeight + childH > A4_INNER_MAX_H) {
          flushPage();
        }
        curHtmlParts.push(child.outerHTML);
        curHeight += childH;
        continue;
      }

      // 分割可能テーブルを持つセクション（見出し＋thead＋tbody行単位でページまたぎ制御）
      if (curHeight + childH <= A4_INNER_MAX_H) {
        curHtmlParts.push(child.outerHTML);
        curHeight += childH;
        continue;
      }

      const headingEl = child.querySelector('.ap-h3');
      const headingH = headingEl ? getOuterHeight(headingEl) + 8 : 8;
      const theadEl = pagTable.querySelector('thead');
      const theadH = theadEl ? Math.ceil(theadEl.getBoundingClientRect().height) : 0;
      const rows = Array.from(pagTable.querySelectorAll('tbody > tr'));
      const tableClass = pagTable.className || 'ap-table';

      let idx = 0;
      let isFirstChunk = true;
      while (idx < rows.length) {
        const minNeeded = (isFirstChunk ? headingH : 8) + theadH + Math.ceil(rows[idx].getBoundingClientRect().height);
        if (curHeight > 0 && curHeight + minNeeded > A4_INNER_MAX_H) {
          flushPage();
        }

        const chunkRows = [];
        let chunkH = (isFirstChunk ? headingH : 8) + theadH;
        while (idx < rows.length) {
          const rH = Math.ceil(rows[idx].getBoundingClientRect().height);
          if (chunkRows.length > 0 && curHeight + chunkH + rH > A4_INNER_MAX_H) {
            break;
          }
          chunkRows.push(rows[idx].outerHTML);
          chunkH += rH;
          idx++;
        }

        const sectionHead = isFirstChunk && headingEl
          ? headingEl.outerHTML
          : (headingEl ? `<h3 class="ap-h3">${esc(headingEl.textContent || '')}（続き）</h3>` : '');
        const chunkHtml = `
          <div class="ap-section">
            ${sectionHead}
            <table class="${esc(tableClass)}">
              ${theadEl ? theadEl.outerHTML : ''}
              <tbody>${chunkRows.join('')}</tbody>
            </table>
          </div>
        `;
        curHtmlParts.push(chunkHtml);
        curHeight += chunkH;
        isFirstChunk = false;

        if (idx < rows.length) {
          flushPage();
        }
      }
    }
    flushPage();
  } finally {
    measureWrap.remove();
  }

  const totalPages = Math.max(1, pagesHtml.length);
  return pagesHtml.map((inner, idx) => `
    <div class="ap-a4-page">
      <div class="ap-print-sheet">${inner}</div>
      ${totalPages > 1 ? `<div class="ap-page-num">${idx + 1} / ${totalPages}</div>` : ''}
    </div>
  `);
}

/**
 * A4ページHTML配列（各要素が .ap-a4-page）を座標(0,0)・幅794px隔離クローンでキャプチャしPDF保存する
 * ※スクロール位置・モーダル表示・スマホ画面幅の影響を一切受けず、位置ずれ・見切れを防ぐ
 */
async function exportA4PagesToPdf(pageHtmlList, fileName, btnEl = null, opts = {}) {
  const pages = Array.isArray(pageHtmlList) ? pageHtmlList.filter(Boolean) : [];
  if (!pages.length) return;

  const prevLabel = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ PDF生成中...';
  }

  let stageOuter = null;
  let stageWrap = null;
  try {
    const { html2canvas, jsPDF } = await loadPdfLibsOnce();
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready.catch(() => {});
    }

    stageOuter = document.createElement('div');
    stageOuter.setAttribute('data-ap-pdf-stage', '1');
    stageOuter.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
    stageWrap = document.createElement('div');
    stageWrap.style.cssText = 'width:794px;margin:0;padding:0;background:#ffffff;';
    stageOuter.appendChild(stageWrap);
    document.body.appendChild(stageOuter);

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    const A4_W_MM = 210;
    const A4_H_MM = 297;
    const A4_W_PX = 794;
    const A4_H_PX = 1123;

    for (let i = 0; i < pages.length; i++) {
      stageWrap.innerHTML = pages[i];
      const pageEl = stageWrap.querySelector('.ap-a4-page') || stageWrap.firstElementChild || stageWrap;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      const measuredH = Math.max(A4_H_PX, Math.ceil(pageEl.scrollHeight || pageEl.getBoundingClientRect().height || A4_H_PX));
      const captureH = opts.fitSinglePage ? measuredH : Math.max(A4_H_PX, measuredH);

      const canvas = await html2canvas(pageEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: A4_W_PX,
        height: captureH,
        windowWidth: A4_W_PX,
        windowHeight: captureH,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        onclone: clonedDoc => {
          clonedDoc.documentElement.style.cssText = `margin:0!important;padding:0!important;width:${A4_W_PX}px!important;min-width:${A4_W_PX}px!important;overflow:visible!important;background:#ffffff!important;`;
          clonedDoc.body.style.cssText = `margin:0!important;padding:0!important;width:${A4_W_PX}px!important;min-width:${A4_W_PX}px!important;overflow:visible!important;background:#ffffff!important;position:relative!important;`;
          Array.from(clonedDoc.body.children).forEach(ch => {
            if (!ch.hasAttribute('data-ap-pdf-stage')) {
              ch.style.display = 'none';
            }
          });
          const clonedStage = clonedDoc.body.querySelector('[data-ap-pdf-stage]');
          if (clonedStage) {
            clonedStage.style.cssText = `position:static!important;left:0!important;top:0!important;margin:0!important;padding:0!important;width:${A4_W_PX}px!important;opacity:1!important;visibility:visible!important;background:#ffffff!important;transform:none!important;`;
          }
        }
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.96);
      if (i > 0) pdf.addPage('a4', 'portrait');

      // ページ高さがA4比率を超える場合は縦横比を保って1ページ内に収める（見切れ防止）
      let drawW = A4_W_MM;
      let drawH = (canvas.height * drawW) / canvas.width;
      let offsetX = 0;
      if (drawH > A4_H_MM) {
        const ratio = A4_H_MM / drawH;
        drawH = A4_H_MM;
        drawW = drawW * ratio;
        offsetX = (A4_W_MM - drawW) / 2;
      }
      pdf.addImage(imgData, 'JPEG', offsetX, 0, drawW, drawH, undefined, 'FAST');
    }

    pdf.save(fileName);
    showToast(`📄 「${fileName}」を生成してダウンロードしました`, 'success');
  } catch (err) {
    showToast(`PDF生成エラー：${err?.message || err}（「🖨️ A4印刷」からのPDF保存も利用できます）`, 'error');
  } finally {
    if (stageOuter) stageOuter.remove();
    else if (stageWrap) stageWrap.remove();
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = prevLabel || '📄 PDF出力';
    }
  }
}
if (typeof window !== 'undefined') {
  window.exportA4PagesToPdf = exportA4PagesToPdf;
}

async function downloadAnnualPlanPdf(fy, btnEl = null) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const fileName = buildAnnualPlanPdfFilename(fy, draft.club_name);
  const pages = paginateSheetHtmlIntoA4Pages(buildAnnualPlanPrintHTML(fy, draft, stats));
  await exportA4PagesToPdf(pages, fileName, btnEl);
}

function printAnnualPlanSheet(fy) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const title = buildAnnualPlanPdfFilename(fy, draft.club_name).replace(/\.pdf$/i, '');
  const pagesHtml = paginateSheetHtmlIntoA4Pages(buildAnnualPlanPrintHTML(fy, draft, stats)).join('');
  if (typeof printHtmlViaPrintRoot === 'function') {
    printHtmlViaPrintRoot(pagesHtml, title);
    return;
  }
  const printRoot = document.getElementById('annual-plan-print-root');
  if (!printRoot) {
    showToast('印刷用コンテナが見つかりません', 'error');
    return;
  }
  printRoot.innerHTML = pagesHtml;
  window.print();
}

function openAnnualPlanPrintPreviewModal(fy) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const fileName = buildAnnualPlanPdfFilename(fy, draft.club_name);
  const pages = paginateSheetHtmlIntoA4Pages(buildAnnualPlanPrintHTML(fy, draft, stats));
  const previewPagesHtml = pages.map(p => p.replace('class="ap-a4-page"', 'class="ap-a4-page ap-a4-preview-page"')).join('');

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">👁️ 管理職提出用 年間指導計画 A4プレビュー（全${pages.length}ページ）</h2>
          <p class="text-[11px] text-slate-500">出力ファイル名: <code>${esc(fileName)}</code></p>
        </div>
        <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <button type="button" id="ap-prev-pdf-btn" class="flex-1 min-h-[44px] py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          📄 PDFをダウンロード
        </button>
        <button type="button" id="ap-prev-print-btn" class="flex-1 min-h-[44px] py-2.5 px-3 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm">
          🖨️ A4で印刷する
        </button>
      </div>
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
        <button type="button" id="ap-prev-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
      </div>
      <div id="ap-prev-stage" class="p-3 rounded-2xl bg-slate-200/80 border border-slate-300 overflow-x-auto">
        <div data-a4-scale-inner="1" style="min-width:794px;">
          ${previewPagesHtml}
        </div>
      </div>
    </div>
  `, root => {
    const stageEl = root.querySelector('#ap-prev-stage');
    if (stageEl && typeof bindResponsiveA4Preview === 'function') {
      bindResponsiveA4Preview(stageEl, { baseWidth: 794, toggleBtnEl: root.querySelector('#ap-prev-fit-toggle'), defaultFit: true });
    }
    root.querySelector('#ap-prev-pdf-btn')?.addEventListener('click', e => {
      downloadAnnualPlanPdf(fy, e.currentTarget);
    });
    root.querySelector('#ap-prev-print-btn')?.addEventListener('click', () => {
      printAnnualPlanSheet(fy);
    });
  }, { wide: true });
}

// ----------------------------------------------------------------------------
// 7B. 管理職提出用 月別練習計画予定表（1日〜末日・A4縦1枚・編集/プレビュー/PDF/印刷）
// ----------------------------------------------------------------------------
const MONTHLY_DAY_KIND_META = {
  practice: { label: '練習', holidayLabel: '休日練' },
  event: { label: '本番・大会' },
  off: { label: '休養日' },
  exam_off: { label: '考査休' }
};

function getSelectedMonthlySheetMonth(fy) {
  const cur = Number(ui.annualPlanMonthlyMonth);
  if (FISCAL_MONTHS.includes(cur)) return cur;
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const todayFy = typeof getFiscalYearFromISO === 'function' ? getFiscalYearFromISO(todayIso) : getCurrentFiscalYear();
  const todayMonth = Number(todayIso.slice(5, 7)) || 4;
  const defMonth = Number(fy) === Number(todayFy) ? todayMonth : 4;
  ui.annualPlanMonthlyMonth = defMonth;
  return defMonth;
}

function getMonthlyPlanCell(plan, month) {
  const k = String(month);
  if (!plan.monthly_plans) plan.monthly_plans = createEmptyMonthlyPlans();
  if (!plan.monthly_plans[k]) {
    plan.monthly_plans[k] = {
      goal: '',
      events_text: '',
      focus: '',
      note: '',
      default_place: '音楽室',
      show_stamp_box: true,
      monthly_memo: '',
      day_overrides: {}
    };
  }
  const c = plan.monthly_plans[k];
  if (!c.day_overrides || typeof c.day_overrides !== 'object') c.day_overrides = {};
  if (!c.default_place) c.default_place = '音楽室';
  if (typeof c.show_stamp_box !== 'boolean') c.show_stamp_box = true;
  return c;
}

function buildMonthlyDailyScheduleData(fy, month, plan) {
  const y = getCalendarYearForFiscalMonth(fy, month);
  const m = Number(month);
  const mStr = String(m).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cell = getMonthlyPlanCell(plan, m);
  const defaultPlace = String(cell.default_place || '音楽室').trim() || '音楽室';

  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
  const eventsByDate = new Map();
  allEvents.forEach(ev => {
    const d = String(ev?.date || '').slice(0, 10);
    if (!d || !d.startsWith(`${y}-${mStr}-`) || isPartialEv(ev)) return;
    if (!eventsByDate.has(d)) eventsByDate.set(d, []);
    eventsByDate.get(d).push(resolveEventSummaryForAnnualPlan(ev));
  });

  const syncByDate = new Map();
  (db.calendarSyncItems || []).forEach(it => {
    if (!it || !it.target_date) return;
    const d = String(it.target_date).slice(0, 10);
    if (!d.startsWith(`${y}-${mStr}-`)) return;
    if (it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return;
    if (!syncByDate.has(d)) syncByDate.set(d, []);
    syncByDate.get(d).push(it);
  });
  allEvents.forEach(ev => {
    const d = String(ev?.date || '').slice(0, 10);
    if (!d || !d.startsWith(`${y}-${mStr}-`) || !isPartialEv(ev)) return;
    const list = syncByDate.get(d) || [];
    const evIdStr = String(ev.id || '');
    const evNameTrim = String(ev.name || '').trim();
    const dup = list.some(it =>
      (it.linked_event_id && String(it.linked_event_id) === evIdStr) ||
      (evNameTrim && String(it.summary || '').trim() === evNameTrim)
    );
    if (dup) return;
    const resolved = resolveEventSummaryForAnnualPlan(ev);
    list.push({
      id: `ev_partial::${evIdStr}`,
      target_date: d,
      item_kind: 'partial',
      summary: evNameTrim || '一部部員の予定',
      location: resolved.venueName || '',
      is_all_day: true,
      sync_state: 'synced'
    });
    syncByDate.set(d, list);
  });

  const rows = [];
  let practiceDays = 0;
  let eventDays = 0;
  let offDays = 0;
  let totalMinutes = 0;

  for (let day = 1; day <= lastDay; day++) {
    const dateIso = `${y}-${mStr}-${String(day).padStart(2, '0')}`;
    const wdIdx = typeof getWeekdayIndex === 'function' ? getWeekdayIndex(dateIso) : new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(dateIso) : ['日', '月', '火', '水', '木', '金', '土'][wdIdx];
    const isWeekend = wdIdx === 0 || wdIdx === 6;

    const rawDp = (db.dailyPlans && db.dailyPlans[dateIso]) || null;
    const dayEvents = eventsByDate.get(dateIso) || [];
    const daySyncs = syncByDate.get(dateIso) || [];
    const isOrphanAutoDp = Boolean(
      rawDp &&
      String(rawDp.updated_by || '') === 'Googleカレンダー連携' &&
      (!Array.isArray(rawDp.timetable) || rawDp.timetable.length === 0) &&
      !String(rawDp.actual_log || '').trim() &&
      !(rawDp.day_schedule && typeof rawDp.day_schedule === 'object' && !Array.isArray(rawDp.day_schedule) && Object.keys(rawDp.day_schedule).length > 0) &&
      !(rawDp.part_plans && typeof rawDp.part_plans === 'object' && Object.values(rawDp.part_plans).some(v => String(v || '').trim())) &&
      !daySyncs.some(s => s.item_kind === 'practice' || s.item_kind === 'off') &&
      (daySyncs.length > 0 || (typeof isOrphanGcalAutoDailyPlan === 'function' && isOrphanGcalAutoDailyPlan(dateIso, rawDp)))
    );
    const dp = isOrphanAutoDp ? null : rawDp;
    const isDpExplicitOff = dp && typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
    const hasSyncOff = daySyncs.some(s => s.item_kind === 'off');
    const syncPractice = daySyncs.find(s => s.item_kind === 'practice') || null;
    const syncEvent = daySyncs.find(s => s.item_kind === 'event') || null;
    const extraSyncs = daySyncs.filter(s => s.item_kind === 'project' || s.item_kind === 'partial');
    const hasDpPractice = Boolean(dp && !isDpExplicitOff && (
      (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
      Boolean(String(dp.goal || '').trim()) ||
      Boolean(String(dp.source_note || '').includes('[Googleカレンダー連携]')) ||
      ['pending', 'approved', 'revision'].includes(dp.status)
    ));
    const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
      ? getExternalOrHallPracticeInfo(dateIso, dp)
      : { isExternal: false, venueName: '' };
    const defW = typeof getDefaultPracticeWindow === 'function'
      ? getDefaultPracticeWindow(dateIso)
      : (isWeekend ? { start: '09:30', end: '12:30' } : { start: '15:35', end: '17:00' });

    let kind = 'practice';
    let start = '';
    let end = '';
    let place = '';
    let content = '';
    let note = '';

    if (dayEvents.length > 0 || (syncEvent && syncEvent.linked_event_id)) {
      kind = 'event';
      if (dp?.practice_start && dp?.practice_end) {
        start = dp.practice_start;
        end = dp.practice_end;
      } else if (syncEvent && !syncEvent.is_all_day && syncEvent.start_time && syncEvent.end_time) {
        start = syncEvent.start_time;
        end = syncEvent.end_time;
      } else {
        start = '09:00';
        end = '17:00';
      }
      place = dayEvents.map(e => e.venueName).filter(Boolean).join('・') || String(syncEvent?.location || '').trim() || '外部会場';
      content = dayEvents.map(e => e.name).join('／') || String(syncEvent?.summary || '本番・大会').trim();
    } else if (isDpExplicitOff || (hasSyncOff && !hasDpPractice)) {
      const offRaw = String(dp?.goal || daySyncs.find(s => s.item_kind === 'off')?.summary || '').replace(/^🌿\s*/, '').trim();
      kind = /考査|テスト/.test(offRaw) ? 'exam_off' : 'off';
      content = offRaw || (kind === 'exam_off' ? '定期考査休み' : '休養日');
    } else if (hasDpPractice || syncPractice) {
      kind = 'practice';
      if (dp?.practice_start && dp?.practice_end) {
        start = dp.practice_start;
        end = dp.practice_end;
      } else if (syncPractice && !syncPractice.is_all_day && syncPractice.start_time && syncPractice.end_time) {
        start = syncPractice.start_time;
        end = syncPractice.end_time;
      } else {
        start = defW.start;
        end = defW.end;
      }
      place = extInfo.venueName || String(syncPractice?.location || '').trim() || defaultPlace;
      const dpGoal = String(dp?.goal || '').trim();
      const ttSummary = Array.isArray(dp?.timetable) && dp.timetable.length
        ? dp.timetable.map(s => String(s?.title || '').trim()).filter(Boolean).slice(0, 3).join('・')
        : '';
      const syncSum = String(syncPractice?.summary || '').trim();
      content = dpGoal || ttSummary || syncSum || (isWeekend ? '午前練習' : '通常練習');
    } else if ((typeof isCalendarManagedEmptyOffDay === 'function' && isCalendarManagedEmptyOffDay(dateIso)) || (typeof isRegularOffDay === 'function' && isRegularOffDay(dateIso))) {
      kind = 'off';
      content = '休養日';
    } else {
      kind = 'practice';
      start = defW.start;
      end = defW.end;
      place = defaultPlace;
      content = isWeekend ? '午前練習' : '放課後練習';
    }

    if (extraSyncs.length) {
      note = extraSyncs.map(x => `${x.item_kind === 'project' ? '企画:' : ''}${x.summary}`).join(' / ');
    }

    // 顧問による日別上書き設定を反映
    const ov = cell.day_overrides && cell.day_overrides[dateIso];
    const isOverridden = Boolean(ov && Object.values(ov).some(v => String(v || '').trim() !== ''));
    if (ov) {
      if (ov.kind) kind = ov.kind;
      if (kind === 'off' || kind === 'exam_off') {
        start = '';
        end = '';
        place = ov.place !== undefined ? ov.place : '';
        if (ov.content) content = ov.content;
        else if (kind === 'exam_off' && (!content || content === '休養日' || content === '通常練習' || content === '放課後練習' || content === '午前練習')) content = '定期考査休み';
        else if (kind === 'off' && (!content || content === '通常練習' || content === '放課後練習' || content === '午前練習')) content = '休養日';
      } else {
        if (ov.start) start = ov.start;
        else if (!start) start = defW.start;
        if (ov.end) end = ov.end;
        else if (!end) end = defW.end;
        if (ov.place) place = ov.place;
        else if (!place) place = defaultPlace;
        if (ov.content) content = ov.content;
      }
      if (ov.note) note = ov.note;
    }

    let mins = 0;
    if (kind === 'practice' || kind === 'event') {
      if (start && end && typeof timeToMin === 'function') {
        mins = Math.max(0, timeToMin(end) - timeToMin(start));
      }
      if (kind === 'event') eventDays++;
      else practiceDays++;
      totalMinutes += mins;
    } else {
      offDays++;
    }

    const kindLabel = kind === 'practice'
      ? (isWeekend ? '休日練' : '練習')
      : (MONTHLY_DAY_KIND_META[kind]?.label || '練習');

    rows.push({
      day,
      dateIso,
      wd,
      wdIdx,
      isWeekend,
      kind,
      kindLabel,
      start,
      end,
      place,
      content,
      note,
      minutes: mins,
      isOverridden
    });
  }

  return {
    fiscalYear: Number(fy),
    year: y,
    month: m,
    rows,
    summary: {
      practiceDays,
      eventDays,
      activeDays: practiceDays + eventDays,
      offDays,
      totalMinutes
    }
  };
}

function buildMonthlyPlanPdfFilename(fy, month, clubName) {
  const wareki = formatWarekiFiscalYear(fy);
  const safeClub = String(clubName || '合唱部').trim().replace(/[\\/:*?"<>|\s]+/g, '_') || '合唱部';
  const mStr = String(month).padStart(2, '0');
  return `${wareki.fileTag}_${mStr}月_${safeClub}_練習計画予定表.pdf`;
}

function buildMonthlyPlanPrintHTML(fy, month, plan, scheduleDataArg = null) {
  const data = scheduleDataArg || buildMonthlyDailyScheduleData(fy, month, plan);
  const wareki = formatWarekiFiscalYear(fy);
  const cell = getMonthlyPlanCell(plan, month);
  const todayStr = formatJPDate(typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10));
  const clubName = String(plan.club_name || '合唱部').trim() || '合唱部';
  const schoolName = String(plan.school_name || '').trim();
  const advisorNames = String(plan.advisor_names || getDefaultAdvisorNames() || '未設定').trim();
  const monthGoal = String(cell.goal || '').trim();
  const footerMemo = String(cell.monthly_memo || '').trim() ||
    '※予定は変更になる場合があります。休養日は原則として週2日以上確保しています。';

  const stampBoxHtml = cell.show_stamp_box !== false ? `
    <table class="ap-stamp-table">
      <thead>
        <tr>
          <th>校長</th>
          <th>教頭</th>
          <th>担当</th>
          <th>顧問</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td></td>
          <td></td>
          <td></td>
          <td></td>
        </tr>
      </tbody>
    </table>
  ` : '';

  const rowsHtml = data.rows.map(r => {
    const isOff = r.kind === 'off' || r.kind === 'exam_off';
    const rowCls = r.kind === 'event'
      ? 'ap-monthly-row-event'
      : (isOff
          ? 'ap-monthly-row-off'
          : (r.wdIdx === 0 ? 'ap-monthly-row-sun' : (r.wdIdx === 6 ? 'ap-monthly-row-sat' : '')));
    const wdCls = r.wdIdx === 0 ? 'ap-wd-sun' : (r.wdIdx === 6 ? 'ap-wd-sat' : '');
    const timeText = isOff ? '―' : (r.start && r.end ? `${r.start}〜${r.end}` : '―');
    const placeText = isOff ? (r.place || '―') : (r.place || '音楽室');

    return `
      <tr class="${rowCls}">
        <td class="ap-td-center ap-font-bold">${r.day}</td>
        <td class="ap-td-center ${wdCls}">${esc(r.wd)}</td>
        <td class="ap-td-center ap-font-bold">${esc(r.kindLabel)}</td>
        <td class="ap-td-center">${esc(timeText)}</td>
        <td>${esc(placeText)}</td>
        <td>${esc(r.content || '')}</td>
        <td>${esc(r.note || '')}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="ap-a4-page">
      <div class="ap-print-sheet">
        <div class="ap-monthly-head-wrap">
          <div style="flex:1;min-width:0;">
            <div class="ap-monthly-submeta">
              <span>${schoolName ? esc(schoolName) : '部活動 月間活動計画表'}</span>
              <span>作成日：${esc(todayStr)}</span>
            </div>
            <h1 class="ap-monthly-title">${esc(wareki.short)}（${data.year}年）${data.month}月　${esc(clubName)} 練習計画予定表</h1>
            <div class="ap-monthly-meta">
              <b>部活動名：</b>${esc(clubName)}　／　<b>顧問：</b>${esc(advisorNames)}
            </div>
          </div>
          ${stampBoxHtml}
        </div>

        <div class="ap-monthly-summary">
          <span><b>活動日数：</b>${data.summary.activeDays}日（練習 ${data.summary.practiceDays}日・本番 ${data.summary.eventDays}日）</span>
          <span>　｜　<b>休養日数：</b>${data.summary.offDays}日</span>
          <span>　｜　<b>総活動時間：</b>約${esc(formatHoursFromMinutes(data.summary.totalMinutes))}</span>
          ${monthGoal ? `<div style="margin-top:2px;"><b>今月の目標：</b>${esc(monthGoal)}</div>` : ''}
        </div>

        <table class="ap-monthly-table">
          <thead>
            <tr>
              <th style="width:5%;">日</th>
              <th style="width:4%;">曜</th>
              <th style="width:10%;">区分</th>
              <th style="width:15%;">活動時間</th>
              <th style="width:18%;">活動場所</th>
              <th style="width:32%;">練習内容・行事予定</th>
              <th style="width:16%;">備考</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="ap-monthly-footer">
          ${esc(footerMemo).replace(/\n/g, '<br>')}
        </div>
      </div>
    </div>
  `;
}

async function downloadMonthlyPlanPdf(fy, month, btnEl = null) {
  const draft = getAnnualPlanDraft(fy);
  const fileName = buildMonthlyPlanPdfFilename(fy, month, draft.club_name);
  const pageHtml = buildMonthlyPlanPrintHTML(fy, month, draft);
  await exportA4PagesToPdf([pageHtml], fileName, btnEl, { fitSinglePage: true });
}

function printMonthlyPlanSheet(fy, month) {
  const draft = getAnnualPlanDraft(fy);
  const title = buildMonthlyPlanPdfFilename(fy, month, draft.club_name).replace(/\.pdf$/i, '');
  const html = buildMonthlyPlanPrintHTML(fy, month, draft);
  if (typeof printHtmlViaPrintRoot === 'function') {
    printHtmlViaPrintRoot(html, title);
    return;
  }
  const printRoot = document.getElementById('annual-plan-print-root');
  if (!printRoot) {
    showToast('印刷用コンテナが見つかりません', 'error');
    return;
  }
  printRoot.innerHTML = html;
  window.print();
}

function openMonthlyScheduleModal(fy, initialMonth = null, initialTab = 'preview', modalOpts = {}) {
  let activeMonth = FISCAL_MONTHS.includes(Number(initialMonth))
    ? Number(initialMonth)
    : getSelectedMonthlySheetMonth(fy);
  let activeTab = initialTab === 'edit' ? 'edit' : 'preview';
  const canEdit = canEditAnnualPlan();

  const renderBody = root => {
    ui.annualPlanMonthlyMonth = activeMonth;
    const draft = getAnnualPlanDraft(fy);
    const cell = getMonthlyPlanCell(draft, activeMonth);
    const data = buildMonthlyDailyScheduleData(fy, activeMonth, draft);
    const fileName = buildMonthlyPlanPdfFilename(fy, activeMonth, draft.club_name);
    const mIdx = FISCAL_MONTHS.indexOf(activeMonth);
    const prevMonth = mIdx > 0 ? FISCAL_MONTHS[mIdx - 1] : null;
    const nextMonth = mIdx < FISCAL_MONTHS.length - 1 ? FISCAL_MONTHS[mIdx + 1] : null;

    const previewHtml = buildMonthlyPlanPrintHTML(fy, activeMonth, draft, data)
      .replace('class="ap-a4-page"', 'class="ap-a4-page ap-a4-preview-page"');

    root.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <h2 class="text-sm font-extrabold text-slate-900">📅 ${data.year}年${activeMonth}月 練習計画予定表（管理職提出用・A4 1枚）</h2>
            <p class="text-[11px] text-slate-500">カレンダー・練習計画・本番予定から自動作成。必要に応じて日別に微調整してPDF出力できます。</p>
          </div>
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        <!-- 月切替・出力バー -->
        <div class="flex items-center justify-between gap-2 flex-wrap p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
          <div class="flex items-center gap-1.5">
            <button type="button" id="mp-prev-month-btn" aria-label="前月へ" ${prevMonth ? '' : 'disabled'}
              class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold ${prevMonth ? 'text-slate-800 hover:bg-slate-100' : 'text-slate-500 opacity-60'}">◀</button>
            <select id="mp-month-select" aria-label="表示月を選択" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-extrabold text-slate-900">
              ${FISCAL_MONTHS.map(m => {
                const yr = getCalendarYearForFiscalMonth(fy, m);
                return `<option value="${m}" ${m === activeMonth ? 'selected' : ''}>${yr}年${m}月</option>`;
              }).join('')}
            </select>
            <button type="button" id="mp-next-month-btn" aria-label="翌月へ" ${nextMonth ? '' : 'disabled'}
              class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold ${nextMonth ? 'text-slate-800 hover:bg-slate-100' : 'text-slate-500 opacity-60'}">▶</button>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="mp-download-pdf-btn"
              class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
              📄 PDFをダウンロード
            </button>
            <button type="button" id="mp-print-btn"
              class="px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm">
              🖨️ A4印刷
            </button>
            ${canEdit ? `
              <button type="button" id="mp-save-btn"
                class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
                💾 保存
              </button>
            ` : ''}
          </div>
        </div>

        <!-- サマリー＆タブ切替 -->
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
            <button type="button" data-mp-tab="preview"
              class="mp-tab-btn px-3 py-1.5 rounded-lg text-xs font-extrabold ${activeTab === 'preview' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              👁️ A4紙面プレビュー
            </button>
            <button type="button" data-mp-tab="edit"
              class="mp-tab-btn px-3 py-1.5 rounded-lg text-xs font-extrabold ${activeTab === 'edit' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
              ✏️ 日別予定を編集・微調整
            </button>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap text-[11px] font-extrabold">
            <span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">活動 ${data.summary.activeDays}日（${esc(formatHoursFromMinutes(data.summary.totalMinutes))}）</span>
            <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700">休養 ${data.summary.offDays}日</span>
          </div>
        </div>

        ${activeTab === 'preview' ? `
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] text-slate-500">出力ファイル名: <code>${esc(fileName)}</code></p>
            <button type="button" id="mp-prev-fit-toggle" class="min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
          </div>
          <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
          <div id="mp-prev-stage" class="p-3 rounded-2xl bg-slate-200/80 border border-slate-300 overflow-x-auto">
            <div data-a4-scale-inner="1" style="min-width:794px;">
              ${previewHtml}
            </div>
          </div>
        ` : `
          <div class="space-y-3 pr-0.5">
            <!-- 月共通設定＆考査休み一括設定 -->
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-[10px] font-extrabold text-slate-700 mb-1">標準の活動場所（未指定日に自動適用）</label>
                  <input id="mp-default-place" type="text" value="${esc(cell.default_place || '音楽室')}" ${canEdit ? '' : 'disabled'}
                    placeholder="音楽室"
                    class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900">
                </div>
                <div class="flex items-end pb-1">
                  <label class="flex items-center gap-2 cursor-pointer select-none">
                    <input id="mp-show-stamp" type="checkbox" ${cell.show_stamp_box !== false ? 'checked' : ''} ${canEdit ? '' : 'disabled'}
                      class="rounded border-slate-300 accent-indigo-600">
                    <span class="text-xs font-bold text-slate-800">右上に確認印欄（校長・教頭・担当・顧問）を表示</span>
                  </label>
                </div>
              </div>

              <div>
                <label class="block text-[10px] font-extrabold text-slate-700 mb-1">下部注記・提出メモ（空欄なら標準文を表示）</label>
                <input id="mp-monthly-memo" type="text" value="${esc(cell.monthly_memo || '')}" ${canEdit ? '' : 'disabled'}
                  placeholder="※予定は変更になる場合があります。休養日は原則として週2日以上確保しています。"
                  class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-900">
              </div>

              ${canEdit ? `
                <div class="pt-1.5 border-t border-slate-200 flex items-center gap-2 flex-wrap">
                  <span class="text-[11px] font-extrabold text-slate-700">📝 考査休み等を期間一括設定：</span>
                  <input id="mp-bulk-start" type="number" min="1" max="${data.rows.length}" placeholder="開始日"
                    class="w-16 px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-center">
                  <span class="text-xs font-bold text-slate-500">日〜</span>
                  <input id="mp-bulk-end" type="number" min="1" max="${data.rows.length}" placeholder="終了日"
                    class="w-16 px-2 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold text-center">
                  <span class="text-xs font-bold text-slate-500">日</span>
                  <button type="button" id="mp-bulk-exam-btn"
                    class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[11px] font-extrabold">
                    考査休みに設定
                  </button>
                  <button type="button" id="mp-reset-all-ov-btn"
                    class="ml-auto px-2.5 py-1 rounded-xl bg-white hover:bg-rose-50 border border-slate-300 text-slate-600 text-[11px] font-bold">
                    ↺ この月の手動修正をすべてリセット
                  </button>
                </div>
              ` : ''}
            </div>

            <!-- 1日〜末日 日別編集リスト -->
            <div class="space-y-1.5">
              ${data.rows.map(r => {
                const isOff = r.kind === 'off' || r.kind === 'exam_off';
                const wdCls = r.wdIdx === 0 ? 'text-rose-600' : (r.wdIdx === 6 ? 'text-indigo-600' : 'text-slate-700');
                return `
                  <div class="p-2 rounded-2xl border ${r.isOverridden ? 'bg-amber-50/60 border-amber-300' : (isOff ? 'bg-slate-50 border-slate-200' : 'bg-white border-slate-200')} grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center text-xs">
                    <div class="col-span-2 sm:col-span-1 flex items-center gap-1 font-extrabold ${wdCls}">
                      <span>${r.day}</span>
                      <span class="text-[10px]">(${esc(r.wd)})</span>
                    </div>
                    <div class="col-span-4 sm:col-span-2">
                      <select data-mp-date="${esc(r.dateIso)}" data-mp-field="kind" aria-label="${r.day}日の区分" ${canEdit ? '' : 'disabled'}
                        class="mp-day-input w-full px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-extrabold text-slate-800">
                        <option value="practice" ${r.kind === 'practice' ? 'selected' : ''}>🎵 練習</option>
                        <option value="event" ${r.kind === 'event' ? 'selected' : ''}>🎤 本番</option>
                        <option value="off" ${r.kind === 'off' ? 'selected' : ''}>🌿 休養日</option>
                        <option value="exam_off" ${r.kind === 'exam_off' ? 'selected' : ''}>📚 考査休</option>
                      </select>
                    </div>
                    <div class="col-span-6 sm:col-span-3 flex items-center gap-1">
                      <input type="time" data-mp-date="${esc(r.dateIso)}" data-mp-field="start" value="${esc(r.start)}" ${canEdit && !isOff ? '' : 'disabled'}
                        aria-label="${r.day}日の開始時刻" class="mp-day-input w-full min-h-[40px] px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] text-center ${isOff ? 'opacity-40' : ''}">
                      <span class="text-[10px] text-slate-500">〜</span>
                      <input type="time" data-mp-date="${esc(r.dateIso)}" data-mp-field="end" value="${esc(r.end)}" ${canEdit && !isOff ? '' : 'disabled'}
                        aria-label="${r.day}日の終了時刻" class="mp-day-input w-full min-h-[40px] px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] text-center ${isOff ? 'opacity-40' : ''}">
                    </div>
                    <div class="col-span-5 sm:col-span-2">
                      <input type="text" data-mp-date="${esc(r.dateIso)}" data-mp-field="place" value="${esc(r.place)}" ${canEdit ? '' : 'disabled'}
                        aria-label="${r.day}日の場所" placeholder="場所" class="mp-day-input w-full min-h-[40px] px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                    </div>
                    <div class="col-span-6 sm:col-span-3">
                      <input type="text" data-mp-date="${esc(r.dateIso)}" data-mp-field="content" value="${esc(r.content)}" ${canEdit ? '' : 'disabled'}
                        aria-label="${r.day}日の活動内容・行事" placeholder="活動内容・行事" class="mp-day-input w-full min-h-[40px] px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                    </div>
                    <div class="col-span-1 flex justify-end">
                      ${canEdit && r.isOverridden ? `
                        <button type="button" data-mp-reset-date="${esc(r.dateIso)}" title="自動取得値に戻す" aria-label="${r.day}日を自動取得値に戻す"
                          class="mp-reset-day-btn min-w-[44px] min-h-[44px] px-2 py-1 rounded-xl bg-white border border-amber-300 text-amber-800 text-xs font-extrabold flex items-center justify-center">↺</button>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
            ${canEdit ? `
              <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white border-t border-slate-200 flex items-center justify-end gap-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                <button type="button" id="mp-save-sticky-btn"
                  class="min-h-[44px] px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
                  💾 変更を保存する
                </button>
              </div>
            ` : ''}
          </div>
        `}
      </div>
    `;

    root.querySelector('#mp-prev-month-btn')?.addEventListener('click', () => {
      if (prevMonth) { activeMonth = prevMonth; renderBody(root); }
    });
    root.querySelector('#mp-next-month-btn')?.addEventListener('click', () => {
      if (nextMonth) { activeMonth = nextMonth; renderBody(root); }
    });
    root.querySelector('#mp-month-select')?.addEventListener('change', e => {
      activeMonth = Number(e.currentTarget.value) || activeMonth;
      renderBody(root);
    });
    root.querySelectorAll('.mp-tab-btn').forEach(b => b.addEventListener('click', () => {
      activeTab = b.dataset.mpTab === 'edit' ? 'edit' : 'preview';
      renderBody(root);
    }));

    root.querySelector('#mp-download-pdf-btn')?.addEventListener('click', e => {
      downloadMonthlyPlanPdf(fy, activeMonth, e.currentTarget);
    });
    root.querySelector('#mp-print-btn')?.addEventListener('click', () => {
      printMonthlyPlanSheet(fy, activeMonth);
    });
    const mpPrevStage = root.querySelector('#mp-prev-stage');
    if (mpPrevStage && typeof bindResponsiveA4Preview === 'function') {
      bindResponsiveA4Preview(mpPrevStage, { baseWidth: 794, toggleBtnEl: root.querySelector('#mp-prev-fit-toggle'), defaultFit: true });
    }
    const validateMonthlyTimes = () => {
      const curData = buildMonthlyDailyScheduleData(fy, activeMonth, draft);
      const invalidRow = curData.rows.find(r => {
        if (r.kind === 'off' || r.kind === 'exam_off') return false;
        const s = String(r.start || '').trim();
        const e = String(r.end || '').trim();
        return s && e && e <= s;
      });
      if (invalidRow) {
        showToast(`${activeMonth}月${invalidRow.day}日の終了時刻は開始時刻より後にしてください`, 'warn');
        const badEl = root.querySelector(`input[data-mp-date="${invalidRow.dateIso}"][data-mp-field="end"]`);
        if (badEl) {
          badEl.classList.add('border-rose-500', 'ring-2', 'ring-rose-200');
          badEl.focus();
        }
        return false;
      }
      return true;
    };
    root.querySelector('#mp-save-btn')?.addEventListener('click', async e => {
      if (!validateMonthlyTimes()) return;
      await saveAnnualPlanToSupabase(fy, e.currentTarget);
      renderBody(root);
    });
    root.querySelector('#mp-save-sticky-btn')?.addEventListener('click', async e => {
      if (!validateMonthlyTimes()) return;
      await saveAnnualPlanToSupabase(fy, e.currentTarget);
      renderBody(root);
    });

    // 編集タブのイベント
    root.querySelector('#mp-default-place')?.addEventListener('input', e => {
      cell.default_place = e.currentTarget.value;
      markAnnualPlanDirty(fy, true);
    });
    root.querySelector('#mp-show-stamp')?.addEventListener('change', e => {
      cell.show_stamp_box = Boolean(e.currentTarget.checked);
      markAnnualPlanDirty(fy, true);
    });
    root.querySelector('#mp-monthly-memo')?.addEventListener('input', e => {
      cell.monthly_memo = e.currentTarget.value;
      markAnnualPlanDirty(fy, true);
    });

    root.querySelector('#mp-bulk-exam-btn')?.addEventListener('click', () => {
      const sDay = Number(root.querySelector('#mp-bulk-start')?.value);
      const eDay = Number(root.querySelector('#mp-bulk-end')?.value);
      if (!Number.isInteger(sDay) || !Number.isInteger(eDay) || sDay < 1 || eDay < sDay || eDay > data.rows.length) {
        showToast('開始日・終了日を正しく入力してください', 'warn');
        return;
      }
      const mStr = String(activeMonth).padStart(2, '0');
      for (let d = sDay; d <= eDay; d++) {
        const dIso = `${data.year}-${mStr}-${String(d).padStart(2, '0')}`;
        cell.day_overrides[dIso] = { kind: 'exam_off', start: '', end: '', place: '', content: '定期考査休み', note: '' };
      }
      markAnnualPlanDirty(fy, true);
      renderBody(root);
      showToast(`📚 ${activeMonth}月${sDay}日〜${eDay}日を「考査休み」に設定しました`, 'success');
    });

    root.querySelector('#mp-reset-all-ov-btn')?.addEventListener('click', async () => {
      if (!Object.keys(cell.day_overrides || {}).length) return;
      const ok = await openConfirmDialog({
        title: '手動修正をすべてリセット',
        message: `${activeMonth}月の手動修正をすべてリセットし、カレンダー・練習計画の自動値に戻しますか？`,
        confirmLabel: 'リセットする',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      cell.day_overrides = {};
      markAnnualPlanDirty(fy, true);
      renderBody(root);
      showToast('↺ 自動取得値にリセットしました', 'info');
    });

    root.querySelectorAll('.mp-day-input').forEach(el => {
      const evtName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evtName, () => {
        const dIso = el.dataset.mpDate;
        const field = el.dataset.mpField;
        if (!dIso || !field) return;
        const baseRow = data.rows.find(x => x.dateIso === dIso);
        if (!cell.day_overrides[dIso]) {
          cell.day_overrides[dIso] = {
            kind: baseRow?.kind || 'practice',
            start: baseRow?.start || '',
            end: baseRow?.end || '',
            place: baseRow?.place || '',
            content: baseRow?.content || '',
            note: baseRow?.note || ''
          };
        }
        cell.day_overrides[dIso][field] = el.value;
        markAnnualPlanDirty(fy, true);
        if (field === 'start' || field === 'end') {
          const sVal = String(cell.day_overrides[dIso].start || '').trim();
          const eVal = String(cell.day_overrides[dIso].end || '').trim();
          const endIn = root.querySelector(`input[data-mp-date="${dIso}"][data-mp-field="end"]`);
          if (endIn) {
            const bad = Boolean(sVal && eVal && eVal <= sVal);
            endIn.classList.toggle('border-rose-500', bad);
            endIn.classList.toggle('ring-2', bad);
            endIn.classList.toggle('ring-rose-200', bad);
          }
        }
        if (field === 'kind') {
          if (el.value === 'off' || el.value === 'exam_off') {
            cell.day_overrides[dIso].start = '';
            cell.day_overrides[dIso].end = '';
            cell.day_overrides[dIso].content = el.value === 'exam_off' ? '定期考査休み' : '休養日';
          } else {
            const defW = typeof getDefaultPracticeWindow === 'function' ? getDefaultPracticeWindow(dIso) : { start: '15:35', end: '17:00' };
            if (!cell.day_overrides[dIso].start) cell.day_overrides[dIso].start = defW.start;
            if (!cell.day_overrides[dIso].end) cell.day_overrides[dIso].end = defW.end;
            if (!cell.day_overrides[dIso].place) cell.day_overrides[dIso].place = cell.default_place || '音楽室';
            if (cell.day_overrides[dIso].content === '休養日' || cell.day_overrides[dIso].content === '定期考査休み') {
              cell.day_overrides[dIso].content = el.value === 'event' ? '本番・大会' : '通常練習';
            }
          }
          renderBody(root);
        }
      });
    });

    root.querySelectorAll('.mp-reset-day-btn').forEach(b => b.addEventListener('click', async () => {
      const dIso = b.dataset.mpResetDate;
      if (!dIso || !cell.day_overrides) return;
      const ok = await openConfirmDialog({
        title: '日別修正をリセット',
        message: `${formatJPDate(dIso)} の手動修正を自動取得値に戻しますか？`,
        confirmLabel: 'リセットする',
        tone: 'danger'
      });
      if (!ok) return;
      delete cell.day_overrides[dIso];
      markAnnualPlanDirty(fy, true);
      renderBody(root);
    }));
  };

  openModal('<div id="mp-modal-wrap"></div>', root => {
    renderBody(root.querySelector('#mp-modal-wrap') || root);
  }, { wide: true, mobileFull: true, pushStack: modalOpts.pushStack });
}
window.openMonthlyScheduleModal = openMonthlyScheduleModal;

// ----------------------------------------------------------------------------
// 8. 年間指導計画 保存 & 前年度複製
// ----------------------------------------------------------------------------
async function saveAnnualPlanToSupabase(fy, btnEl = null) {
  if (!sb) {
    showToast('データベース未接続です', 'error');
    return false;
  }
  if (!canEditAnnualPlan()) {
    showToast('年間指導計画の編集・保存権限がありません', 'warn');
    return false;
  }
  const draft = getAnnualPlanDraft(fy);
  const expectedUpdatedAt = String(draft.updated_at || db.annualPlans?.[String(fy)]?.updated_at || '').trim() || null;
  const nowIso = new Date().toISOString();
  const row = {
    fiscal_year: Number(fy),
    club_name: String(draft.club_name || '合唱部').trim() || '合唱部',
    school_name: String(draft.school_name || '').trim(),
    advisor_names: String(draft.advisor_names || '').trim(),
    annual_goal: String(draft.annual_goal || '').trim(),
    activity_policy: String(draft.activity_policy || '').trim(),
    safety_guidance_note: String(draft.safety_guidance_note || '').trim(),
    monthly_plans: draft.monthly_plans || createEmptyMonthlyPlans(),
    updated_by: String(profile?.nickname || '顧問'),
    updated_at: nowIso
  };

  const prevText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '保存中...';
  }
  try {
    if (typeof markLocalWrite === 'function') markLocalWrite();
    let savedRow = row;
    const rpcRes = await sb.rpc('save_annual_plan_atomic', {
      p_plan: row,
      p_expected_updated_at: expectedUpdatedAt
    });
    if (!rpcRes.error && rpcRes.data) {
      if (rpcRes.data.ok === false) {
        if (rpcRes.data.code === 'CONFLICT' && rpcRes.data.current) {
          if (!db.annualPlans) db.annualPlans = {};
          db.annualPlans[String(fy)] = rpcRes.data.current;
          showActionToast(rpcRes.data.error || '他の端末で先に年間指導計画が更新されました。最新の内容を読み込んで確認してください。', {
            actionLabel: '🔄 最新を読み込む',
            type: 'warn',
            durationMs: 9000,
            onAction: () => {
              if (ui.annualPlanDrafts) delete ui.annualPlanDrafts[String(fy)];
              renderView();
            }
          });
          return false;
        }
        showToast(rpcRes.data.error || '年間指導計画の保存に失敗しました', 'error');
        return false;
      }
      if (rpcRes.data.plan) savedRow = rpcRes.data.plan;
    } else if (rpcRes.error && !/save_annual_plan_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
      showToast(`保存エラー：${rpcRes.error.message}`, 'error');
      return false;
    } else {
      const { data: upData, error } = await sb.from('annual_teaching_plans').upsert(row).select('*').maybeSingle();
      if (error) {
        showToast(`保存エラー：${error.message}`, 'error');
        return false;
      }
      if (upData) savedRow = upData;
    }
    if (!db.annualPlans) db.annualPlans = {};
    db.annualPlans[String(fy)] = savedRow;
    ui.annualPlanDrafts[String(fy)] = normalizeAnnualPlanRecord(fy, savedRow);
    markAnnualPlanDirty(fy, false);
    showToast(`✅ ${formatWarekiFiscalYear(fy).short} 年間指導計画を保存しました`, 'success');
    renderView();
    return true;
  } catch (err) {
    showToast(`通信エラー：${err?.message || err}`, 'error');
    return false;
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = prevText || '💾 計画を保存';
    }
  }
}

async function copyPreviousYearAnnualPlan(targetFy) {
  const prevFy = Number(targetFy) - 1;
  const savedMap = db.annualPlans || {};
  let srcRow = savedMap[String(prevFy)] || null;
  let srcFyLabel = formatWarekiFiscalYear(prevFy).full;

  if (!srcRow) {
    const availableYears = Object.keys(savedMap)
      .map(Number)
      .filter(y => Number.isFinite(y) && y !== Number(targetFy))
      .sort((a, b) => b - a);
    if (!availableYears.length) {
      showToast(`複製元となる過去年度（${prevFy}年度など）の保存済み計画がまだありません`, 'warn');
      return;
    }
    srcRow = savedMap[String(availableYears[0])];
    srcFyLabel = formatWarekiFiscalYear(availableYears[0]).full;
  }

  const curDraft = getAnnualPlanDraft(targetFy);
  const hasExistingInput = Boolean(
    curDraft.annual_goal.trim() ||
    FISCAL_MONTHS.some(m => {
      const c = curDraft.monthly_plans[String(m)] || {};
      return c.goal.trim() || c.events_text.trim() || c.focus.trim();
    })
  );

  if (hasExistingInput) {
    const ok = await openConfirmDialog({
      title: '前年度計画の複製（上書き）',
      message: `${srcFyLabel} の計画内容を現在の ${formatWarekiFiscalYear(targetFy).short} のたたき台として複製（上書き）しますか？\n（※「計画を保存」を押すまでDBには確定しません）`,
      confirmLabel: '複製して上書き',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
  }

  const normalizedSrc = normalizeAnnualPlanRecord(targetFy, srcRow);
  ui.annualPlanDrafts[String(targetFy)] = {
    ...normalizedSrc,
    fiscal_year: Number(targetFy),
    day_overrides: {},
    updated_at: db.annualPlans?.[String(targetFy)]?.updated_at || curDraft.updated_at || '',
    advisor_names: curDraft.advisor_names.trim() || normalizedSrc.advisor_names || getDefaultAdvisorNames()
  };
  markAnnualPlanDirty(targetFy, true);
  renderView();
  showToast(`📋 ${srcFyLabel} の計画をたたき台として複製しました。内容を確認して「計画を保存」を押してください。`, 'success');
}

// ----------------------------------------------------------------------------
// 9. メイン画面レンダリング（window.ChoirViews.annualPlan）
// ----------------------------------------------------------------------------
function openAnnualPlanMonthEditModal(fy, month) {
  const m = Number(month);
  if (!FISCAL_MONTHS.includes(m) || typeof openModal !== 'function') return;
  const k = String(m);
  const canEdit = canEditAnnualPlan();
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const mStat = stats.monthlyStats[k] || { year: getCalendarYearForFiscalMonth(fy, m), activeDays: 0, totalMinutes: 0, offDays: 0 };
  const mEvents = stats.eventsByMonth[k] || [];
  if (!draft.monthly_plans[k]) {
    draft.monthly_plans[k] = { goal: '', events_text: '', focus: '', note: '' };
  }
  const cell = draft.monthly_plans[k];
  const mIdx = FISCAL_MONTHS.indexOf(m);
  const prevM = mIdx > 0 ? FISCAL_MONTHS[mIdx - 1] : null;
  const nextM = mIdx >= 0 && mIdx < FISCAL_MONTHS.length - 1 ? FISCAL_MONTHS[mIdx + 1] : null;

  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2.5 py-0.5 rounded-xl bg-navy-900 text-white text-xs font-extrabold">${m}月</span>
            <span class="text-xs font-extrabold text-slate-700">${mStat.year}年</span>
            <span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold">活動 ${mStat.activeDays}日 (${esc(formatHoursFromMinutes(mStat.totalMinutes))})</span>
            <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">休 ${mStat.offDays}日</span>
          </div>
          <p class="text-[11px] font-bold text-slate-400">月別指導計画の編集（入力内容は下書きに即時反映されます）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      ${mEvents.length ? `
        <div class="p-2.5 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-1">
          <p class="text-[10px] font-extrabold text-amber-900">🎤 自動連動される本番（PDFにも自動記載）</p>
          ${mEvents.map(ev => `
            <p class="text-[11px] font-bold text-slate-800">
              ・${m}/${Number(ev.date.slice(8, 10))}(${esc(getWeekdayJP(ev.date))}) ${esc(ev.name)}${ev.venueName ? ` <span class="text-slate-600">＠${esc(ev.venueName)}</span>` : ''}${ev.awardText ? ` <span class="text-amber-800">［${esc(ev.awardText)}］</span>` : ''}
            </p>
          `).join('')}
        </div>
      ` : ''}

      <div class="space-y-2.5">
        <div>
          <label for="apm-goal" class="block text-[10px] font-extrabold text-slate-700 mb-1">月目標</label>
          <input id="apm-goal" type="text" value="${esc(cell.goal)}" ${canEdit ? '' : 'disabled'}
            placeholder="例: 基礎発声の定着・パート間の響きの統一"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900">
        </div>
        <div>
          <label for="apm-events" class="block text-[10px] font-extrabold text-slate-700 mb-1">主な行事・部内予定（自動連動の本番以外に追記する行事）</label>
          <textarea id="apm-events" rows="2" ${canEdit ? '' : 'disabled'}
            placeholder="例: 部登録・新入生見学、定期考査前休止、パート発表会など"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-snug text-slate-900">${esc(cell.events_text)}</textarea>
        </div>
        <div>
          <label for="apm-focus" class="block text-[10px] font-extrabold text-slate-700 mb-1">練習の重点・指導内容</label>
          <textarea id="apm-focus" rows="2" ${canEdit ? '' : 'disabled'}
            placeholder="例: 姿勢・ブレス練習、課題曲の譜読み・ハーモニー練習"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-snug text-slate-900">${esc(cell.focus)}</textarea>
        </div>
        <div>
          <label for="apm-note" class="block text-[10px] font-extrabold text-slate-500 mb-1">備考・配慮事項（任意）</label>
          <input id="apm-note" type="text" value="${esc(cell.note)}" ${canEdit ? '' : 'disabled'}
            placeholder="例: 定期考査1週間前より活動休止"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 flex-wrap">
        <div class="flex items-center gap-1.5">
          <button type="button" id="apm-prev-btn" ${prevM ? '' : 'disabled'} class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${prevM ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-slate-50 text-slate-300 cursor-not-allowed'}">◀ ${prevM ? `${prevM}月` : ''}</button>
          <button type="button" id="apm-next-btn" ${nextM ? '' : 'disabled'} class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${nextM ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-slate-50 text-slate-300 cursor-not-allowed'}">${nextM ? `${nextM}月` : ''} ▶</button>
          <button type="button" id="apm-monthly-sheet-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-extrabold">📄 ${m}月予定表</button>
        </div>
        <div class="flex items-center gap-1.5">
          ${canEdit ? `<button type="button" id="apm-save-btn" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">💾 計画を保存</button>` : ''}
          <button type="button" id="apm-done-btn" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
        </div>
      </div>
    </div>
  `, root => {
    const syncField = (id, key) => {
      const el = root.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('input', () => {
        draft.monthly_plans[k][key] = el.value;
        markAnnualPlanDirty(fy, true);
      });
    };
    syncField('apm-goal', 'goal');
    syncField('apm-events', 'events_text');
    syncField('apm-focus', 'focus');
    syncField('apm-note', 'note');

    root.querySelector('#apm-prev-btn')?.addEventListener('click', () => {
      if (prevM) openAnnualPlanMonthEditModal(fy, prevM);
    });
    root.querySelector('#apm-next-btn')?.addEventListener('click', () => {
      if (nextM) openAnnualPlanMonthEditModal(fy, nextM);
    });
    root.querySelector('#apm-monthly-sheet-btn')?.addEventListener('click', () => {
      openMonthlyScheduleModal(fy, m, 'preview', { pushStack: () => openAnnualPlanMonthEditModal(fy, m) });
    });
    root.querySelector('#apm-save-btn')?.addEventListener('click', async e => {
      const ok = await saveAnnualPlanToSupabase(fy, e.currentTarget);
      if (ok) closeModal(true);
    });
    root.querySelector('#apm-done-btn')?.addEventListener('click', () => {
      closeModal(true);
      renderView();
    });
  });
}

function renderAnnualPlanView() {
  if (!isAdvisor()) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-500">🔒 年間指導計画は顧問専用です</div>';
  }
  const fy = getSelectedAnnualFiscalYear();
  const wareki = formatWarekiFiscalYear(fy);
  const canEdit = canEditAnnualPlan();
  const cfg = getGoogleSyncConfig();
  const attentionList = getAttentionSyncItems();

  // 初回オープン時のデータロード & 自動カレンダー更新確認
  const isYearLoading = _loadingFiscalYearPromises.has(fy);
  if (!_loadedFiscalYears.has(fy) && !_annualPlanSchemaMissing) {
    if (!isYearLoading) {
      ensureAnnualPlanYearDataLoaded(fy).then(() => {
        if (ui.tab === 'annualPlan' && Number(getSelectedAnnualFiscalYear()) === fy) {
          renderView();
        }
        maybeAutoCheckGoogleCalendarSync();
      });
    }
  } else {
    maybeAutoCheckGoogleCalendarSync();
  }
  const showYearSkeleton = _loadingFiscalYearPromises.has(fy) && !_loadedFiscalYears.has(fy);

  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const isDirty = isAnnualPlanDirty(fy);

  const curBaseFy = getCurrentFiscalYear();
  const yearOptions = [];
  for (let y = curBaseFy - 2; y <= curBaseFy + 2; y++) {
    yearOptions.push(y);
  }
  if (!yearOptions.includes(fy)) {
    yearOptions.push(fy);
    yearOptions.sort((a, b) => a - b);
  }

  return `
    <div class="space-y-4 animate-fade">

      ${_annualPlanSchemaMissing ? `
        <section class="p-4 rounded-3xl bg-rose-50 border-2 border-rose-300 space-y-1.5">
          <p class="text-xs font-extrabold text-rose-900">⚠️ データベースのマイグレーション適用が必要です</p>
          <p class="text-[11px] font-bold text-rose-800 leading-relaxed">
            フロントエンド利用開始前に、Supabase SQL Editor で <code>docs/migration_annual_plan_gcal.sql</code> を実行し、続けて Edge Function <code>google-sync</code> をデプロイしてください。
          </p>
        </section>
      ` : ''}

      ${showYearSkeleton ? `
        <div role="status" class="p-4 rounded-3xl bg-white border border-indigo-200 shadow-sm text-center text-xs font-bold text-indigo-800">
          <span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>${esc(wareki.full)}の年間指導計画・カレンダーを読み込み中…
        </div>
      ` : ''}

      <!-- ヒーローヘッダー：年度切替・活動集計・ワンボタンPDF出力/印刷 -->
      <section class="p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-navy-900 via-indigo-950 to-violet-950 text-white shadow-lg space-y-3.5">
        <div class="flex items-start justify-between gap-2 flex-wrap">
          <div class="space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-2 py-0.5 rounded-lg bg-white/15 text-[10px] font-extrabold tracking-wide">管理職提出・年間運営</span>
              <span id="ap-unsaved-badge" class="${isDirty ? '' : 'hidden'} px-2 py-0.5 rounded-lg bg-amber-400 text-navy-950 text-[10px] font-extrabold">● 未保存の変更あり</span>
            </div>
            <h2 class="text-base sm:text-lg font-extrabold tracking-tight">📆 ${esc(wareki.full)} 年間指導計画</h2>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            <select id="ap-fy-select" aria-label="対象年度" ${showYearSkeleton ? 'disabled' : ''}
              class="px-3 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-sm disabled:opacity-60">
              ${yearOptions.map(y => {
                const w = formatWarekiFiscalYear(y);
                const hasSaved = Boolean(db.annualPlans && db.annualPlans[String(y)]);
                return `<option value="${y}" ${y === fy ? 'selected' : ''}>${esc(w.short)}（${y}）${hasSaved ? ' ✓' : ''}</option>`;
              }).join('')}
            </select>
          </div>
        </div>

        <!-- 年間集計サマリー4枠（スリム表示） -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <div class="px-2.5 py-2 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">活動日数</p>
            <p class="text-sm font-extrabold">${stats.totalActiveDays}<span class="text-[10px] ml-0.5">日</span> <span class="text-[9px] font-normal text-slate-300">(練${stats.totalPracticeDays}/本${stats.totalEventDays})</span></p>
          </div>
          <div class="px-2.5 py-2 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">年間活動時間</p>
            <p class="text-sm font-extrabold">${esc(formatHoursFromMinutes(stats.totalMinutes))}</p>
          </div>
          <div class="px-2.5 py-2 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">本番・ステージ</p>
            <p class="text-sm font-extrabold">${stats.events.length}<span class="text-[10px] ml-0.5">件</span></p>
          </div>
          <div class="px-2.5 py-2 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">休養日 / 連携</p>
            <p class="text-sm font-extrabold">${stats.totalOffDays}<span class="text-[10px] ml-0.5">日休</span> <span class="text-[9px] text-emerald-300">(${stats.totalCalendarSyncedDays}日同期)</span></p>
          </div>
        </div>

        <!-- ワンボタン提出用PDF出力・印刷バー（年間指導計画） -->
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="ap-download-pdf-btn"
            class="flex-1 min-w-[160px] py-2 px-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold shadow-md transition">
            📄 年間指導計画 PDF
          </button>
          <button type="button" id="ap-print-btn"
            class="py-2 px-3 rounded-2xl bg-white/15 hover:bg-white/10 border border-white/10 text-white text-xs font-extrabold transition">
            🖨️ 印刷
          </button>
          <button type="button" id="ap-preview-btn"
            class="py-2 px-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-indigo-100 text-xs font-extrabold transition">
            👁️ プレビュー
          </button>
        </div>

        <!-- 管理職提出用 月別練習計画予定表バー（折りたたみ対応） -->
        ${(() => {
          const selM = getSelectedMonthlySheetMonth(fy);
          const monthlyBarOpen = Boolean(ui.apMonthlyBarOpen);
          return `
            <div class="p-2.5 rounded-2xl bg-white/10 border border-white/10 space-y-2">
              <button type="button" id="ap-toggle-monthly-bar-btn" aria-expanded="${monthlyBarOpen ? 'true' : 'false'}"
                class="w-full flex items-center justify-between gap-2 text-left">
                <span class="text-[11px] font-extrabold text-indigo-100">📅 月別練習計画予定表（管理職提出用・A4縦1枚）</span>
                <span class="px-2 py-0.5 rounded-lg bg-white/15 text-[10px] font-extrabold text-white shrink-0">${monthlyBarOpen ? '▲ 閉じる' : `▼ ${selM}月を出力`}</span>
              </button>
              <div class="${monthlyBarOpen ? 'flex items-center gap-2 flex-wrap pt-1' : 'hidden'}">
                <select id="ap-monthly-select" aria-label="出力する月"
                  class="px-2.5 py-2 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-sm">
                  ${FISCAL_MONTHS.map(m => {
                    const yr = getCalendarYearForFiscalMonth(fy, m);
                    return `<option value="${m}" ${m === selM ? 'selected' : ''}>${yr}年${m}月</option>`;
                  }).join('')}
                </select>
                <button type="button" id="ap-monthly-open-btn"
                  class="flex-1 min-w-[130px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition">
                  📝 編集・プレビュー
                </button>
                <button type="button" id="ap-monthly-pdf-btn"
                  class="py-2 px-3 rounded-xl bg-white hover:bg-slate-100 text-navy-950 text-xs font-extrabold shadow-sm transition">
                  📄 PDF
                </button>
                <button type="button" id="ap-monthly-print-btn"
                  class="py-2 px-3 rounded-xl bg-white/15 hover:bg-white/10 border border-white/10 text-white text-xs font-extrabold transition">
                  🖨️ 印刷
                </button>
              </div>
            </div>
          `;
        })()}
      </section>

      <!-- Google Classroom & カレンダー連携ステータスカード（コンパクト1行＋詳細折りたたみ） -->
      ${(() => {
        const syncToolsOpen = Boolean(ui.apSyncToolsOpen);
        return `
      <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span class="text-xs font-extrabold text-slate-900">📅 カレンダー連携</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${cfg.bridgeConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">
              ${cfg.bridgeConfigured ? (cfg.syncMode === 'push' ? 'ON (GAS自動)' : 'ON') : '未登録'}
            </span>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            ${canEdit ? `
              <button type="button" id="ap-sync-now-btn"
                class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm transition">
                🔄 ${cfg.syncMode === 'push' ? '最新更新' : '予定取込'}
              </button>
            ` : ''}
            <button type="button" id="ap-toggle-sync-tools-btn" aria-expanded="${syncToolsOpen ? 'true' : 'false'}"
              class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              ⚙️ 設定・履歴 ${syncToolsOpen ? '▲' : '▼'}
            </button>
          </div>
        </div>

        <div class="${syncToolsOpen ? 'pt-2 border-t border-slate-100 space-y-2' : 'hidden'}">
          <p class="text-[11px] text-slate-600 break-words">
            Classroom: <b>${esc(cfg.classroomName || '未設定')}</b> ／ カレンダー: <b>${esc(cfg.calendarName || '未設定')}</b>${cfg.lastSyncedAt ? ` <span class="text-[10px] text-slate-400">（最終同期: ${esc(new Date(cfg.lastSyncedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }))}）</span>` : ''}
          </p>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${canEdit ? `
              <button type="button" id="ap-open-sync-cfg-btn"
                class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">
                ⚙️ 連携設定
              </button>
            ` : ''}
            <button type="button" id="ap-open-sync-list-btn"
              class="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              📋 取込履歴
            </button>
            ${canEdit ? `
              <button type="button" id="ap-reclassify-promo-btn"
                class="px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold">
                🧹 誤練習判定を再整理
              </button>
            ` : ''}
            ${canEdit && (db.events || []).some(isGcalImportedEvent) ? `
              <button type="button" id="ap-open-gcal-cleanup-btn"
                class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold transition">
                🧹 取込本番を整理
              </button>
            ` : ''}
          </div>
        </div>

        ${attentionList.length ? (() => {
          const delCnt = attentionList.filter(x => x.sync_state === 'calendar_deleted').length;
          return `
            <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap">
              <p class="text-xs font-extrabold text-amber-950">
                🔔 カレンダー側の変更・削除 ${attentionList.length}件
              </p>
              <div class="flex items-center gap-1.5 flex-wrap shrink-0">
                ${canEdit && delCnt > 0 ? `
                  <button type="button" id="ap-quick-purge-deleted-btn"
                    class="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shadow-sm">
                    🗑️ 削除済(${delCnt})整理
                  </button>
                ` : ''}
                <button type="button" id="ap-review-attention-btn"
                  class="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-[11px] font-extrabold shadow-sm">
                  確認 ›
                </button>
              </div>
            </div>
          `;
        })() : ''}
      </section>
      `;
      })()}

      <!-- 1. 基本情報・年間方針（折りたたみサマリー＋編集展開） -->
      ${(() => {
        const hasBasicContent = Boolean(String(draft.annual_goal || '').trim() || String(draft.activity_policy || '').trim());
        const basicOpen = typeof ui.apBasicEditOpen === 'boolean' ? ui.apBasicEditOpen : !hasBasicContent;
        return `
      <section class="p-3.5 sm:p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <h3 class="text-xs sm:text-sm font-extrabold text-slate-900">🏫 1. 基本情報・年間目標・方針</h3>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            ${canEdit && basicOpen ? `
              <button type="button" id="ap-copy-prev-btn"
                class="min-h-[44px] px-3 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold transition">
                📋 前年度複製
              </button>
              <button type="button" id="ap-save-top-btn"
                class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                💾 保存
              </button>
            ` : ''}
            <button type="button" id="ap-toggle-basic-btn" aria-expanded="${basicOpen ? 'true' : 'false'}"
              class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              ${basicOpen ? '▲ 閉じる' : (canEdit ? '✏️ 編集・表示 ▼' : '▼ 全文を見る')}
            </button>
          </div>
        </div>

        ${!basicOpen ? `
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
            <p class="font-extrabold text-slate-800 truncate">${esc(draft.club_name || '合唱部')}${draft.advisor_names ? ` ／ 顧問: ${esc(draft.advisor_names)}` : ''}</p>
            ${draft.annual_goal ? `<p class="text-[11px] text-slate-600 line-clamp-2">${esc(draft.annual_goal)}</p>` : '<p class="text-[11px] text-slate-400">年間目標は未入力です</p>'}
          </div>
        ` : `
        <div class="space-y-2.5 pt-1">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label for="ap-club-name" class="block text-[10px] font-extrabold text-slate-700 mb-1">部活動名（PDF表題・ファイル名に使用）</label>
              <input id="ap-club-name" type="text" value="${esc(draft.club_name)}" ${canEdit ? '' : 'disabled'}
                placeholder="合唱部"
                class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-900">
            </div>
            <div>
              <label for="ap-advisor-names" class="block text-[10px] font-extrabold text-slate-700 mb-1">顧問氏名（複数名は「・」区切り）</label>
              <input id="ap-advisor-names" type="text" value="${esc(draft.advisor_names)}" ${canEdit ? '' : 'disabled'}
                placeholder="例: 山田 太郎・佐藤 花子"
                class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900">
            </div>
            <div>
              <label for="ap-school-name" class="block text-[10px] font-extrabold text-slate-700 mb-1">学校名（任意：PDF左上に記載）</label>
              <input id="ap-school-name" type="text" value="${esc(draft.school_name)}" ${canEdit ? '' : 'disabled'}
                placeholder="例: 神奈川県立〇〇高等学校"
                class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900">
            </div>
          </div>

          <div>
            <label for="ap-annual-goal" class="block text-[10px] font-extrabold text-slate-700 mb-1">年間目標・指導方針</label>
            <textarea id="ap-annual-goal" rows="3" ${canEdit ? '' : 'disabled'}
              placeholder="例: 合唱を通じた豊かな表現力と協調性の育成。生徒主体の練習運営による課題解決力の向上。"
              class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-900">${esc(draft.annual_goal)}</textarea>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div>
              <div class="flex items-center justify-between gap-1 mb-1">
                <label for="ap-activity-policy" class="text-[10px] font-extrabold text-slate-700">活動日・時間・休養日の方針</label>
                ${canEdit ? `<button type="button" id="ap-fill-policy-btn" class="text-[10px] font-extrabold text-indigo-600 hover:underline">＋定型文を挿入</button>` : ''}
              </div>
              <textarea id="ap-activity-policy" rows="3" ${canEdit ? '' : 'disabled'}
                placeholder="平日・休日の活動時間、週あたりの休養日設定など"
                class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-900">${esc(draft.activity_policy)}</textarea>
            </div>
            <div>
              <div class="flex items-center justify-between gap-1 mb-1">
                <label for="ap-safety-note" class="text-[10px] font-extrabold text-slate-700">安全管理・運営上の配慮事項（任意）</label>
                ${canEdit ? `<button type="button" id="ap-fill-safety-btn" class="text-[10px] font-extrabold text-indigo-600 hover:underline">＋定型文を挿入</button>` : ''}
              </div>
              <textarea id="ap-safety-note" rows="3" ${canEdit ? '' : 'disabled'}
                placeholder="熱中症・感染症対策、外部会場移動時の安全指導、考査前の学習時間確保など"
                class="ap-field w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-900">${esc(draft.safety_guidance_note)}</textarea>
            </div>
          </div>
        </div>
        `}
      </section>
      `;
      })()}

      <!-- 2. 年間本番・大会・会場 自動連動一覧（初期折りたたみ） -->
      ${(() => {
        const eventsOpen = Boolean(ui.apEventsOpen);
        return `
      <section class="p-3.5 sm:p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <button type="button" id="ap-toggle-events-btn" aria-expanded="${eventsOpen ? 'true' : 'false'}"
            class="flex items-center gap-1.5 text-left min-w-0 flex-1">
            <h3 class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">🎤 2. 本年度の本番・大会（${stats.events.length}件）</h3>
            <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold shrink-0">${eventsOpen ? '▲ 閉じる' : '▼ 一覧'}</span>
          </button>
          <button type="button" id="ap-goto-events-btn"
            class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-extrabold shrink-0">
            🎤 本番予定 ›
          </button>
        </div>

        ${eventsOpen ? (stats.events.length ? `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
            ${stats.events.map(ev => `
              <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2">
                <div class="min-w-0 space-y-0.5">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(formatShortDate(ev.date))}(${esc(getWeekdayJP(ev.date))})</span>
                    <span class="text-xs font-extrabold text-slate-900">${esc(ev.icon)} ${esc(ev.name)}</span>
                  </div>
                  <div class="flex items-center gap-2 flex-wrap text-[11px] text-slate-600">
                    ${ev.venueName ? `<span>📍 ${esc(ev.venueName)}</span>` : '<span class="text-slate-400">会場未設定</span>'}
                    ${ev.awardText ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">🏆 ${esc(ev.awardText)}</span>` : ''}
                  </div>
                </div>
                ${ev.venueId ? `
                  <button type="button" data-jump-venue="${esc(ev.venueId)}"
                    class="ap-venue-btn px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-extrabold text-indigo-700 shrink-0">
                    会場DB
                  </button>
                ` : ''}
              </div>
            `).join('')}
          </div>
        ` : `
          <p class="text-xs text-slate-500 py-1">この年度（${esc(stats.startIso)} 〜 ${esc(stats.endIso)}）に登録されている本番予定はまだありません。</p>
        `) : ''}
      </section>
      `;
      })()}

      <!-- 3. 月別指導計画（4月〜翌3月：コンパクト一覧＋タップで編集モーダル） -->
      <section class="space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap px-1">
          <div>
            <h3 class="text-xs sm:text-sm font-extrabold text-slate-900">🗓️ 3. 月別指導計画（4月〜翌3月）</h3>
            <p class="text-[10px] font-bold text-slate-400">各月をタップして月目標・行事・指導重点を編集できます</p>
          </div>
          ${canEdit ? `
            <button type="button" id="ap-save-mid-btn"
              class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
              💾 計画を保存
            </button>
          ` : ''}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
          ${FISCAL_MONTHS.map(m => {
            const k = String(m);
            const cell = (draft.monthly_plans && draft.monthly_plans[k]) || { goal: '', events_text: '', focus: '', note: '' };
            const mStat = stats.monthlyStats[k] || { year: fy, activeDays: 0, totalMinutes: 0, offDays: 0 };
            const mEvents = stats.eventsByMonth[k] || [];
            const hasText = Boolean(String(cell.goal || '').trim() || String(cell.events_text || '').trim() || String(cell.focus || '').trim());

            return `
              <div data-edit-ap-month="${m}"
                class="ap-month-card p-3 rounded-2xl bg-white hover:bg-slate-50/90 border border-slate-200 shadow-sm transition space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="px-2 py-0.5 rounded-lg bg-navy-900 text-white text-xs font-extrabold shrink-0">${m}月</span>
                    <span class="text-[10px] font-extrabold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">活動${mStat.activeDays}日</span>
                    <span class="text-[10px] font-bold text-slate-500 truncate">${esc(formatHoursFromMinutes(mStat.totalMinutes))}・休${mStat.offDays}日</span>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button type="button" data-edit-ap-month-btn="${m}"
                      class="ap-edit-month-btn px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold transition">
                      ✏️ 編集
                    </button>
                    <button type="button" data-open-monthly="${m}"
                      class="ap-open-monthly-card-btn px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold transition">
                      📄 予定表
                    </button>
                  </div>
                </div>

                ${mEvents.length ? `
                  <p class="text-[11px] font-extrabold text-amber-900 bg-amber-50/80 px-2 py-1 rounded-lg truncate">
                    🎤 ${mEvents.map(ev => `${m}/${Number(ev.date.slice(8, 10))} ${esc(ev.name)}`).join(' ／ ')}
                  </p>
                ` : ''}

                <p class="text-xs ${hasText ? 'font-bold text-slate-800' : 'text-slate-500'} truncate">
                  ${cell.goal ? `🎯 ${esc(cell.goal)}` : (cell.focus ? `📌 ${esc(cell.focus)}` : (cell.events_text ? `📅 ${esc(cell.events_text)}` : '未入力（「編集」から入力）'))}
                </p>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- 下部アクションバー -->
      <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-between gap-2 flex-wrap">
        <div class="text-[11px] text-slate-500 font-bold">
          ${draft.updated_at ? `最終保存: ${esc(new Date(draft.updated_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }))}（${esc(draft.updated_by || '')}）` : 'まだこの年度の計画はDBに保存されていません'}
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          ${canEdit ? `
            <button type="button" id="ap-save-bottom-btn"
              class="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
              💾 年間指導計画を保存する
            </button>
          ` : ''}
          <button type="button" id="ap-download-pdf-bottom-btn"
            class="px-4 py-2.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm transition">
            📄 PDFを生成してダウンロード
          </button>
        </div>
      </section>

    </div>
  `;
}

function bindAnnualPlanViewEvents() {
  const fy = getSelectedAnnualFiscalYear();
  const draft = getAnnualPlanDraft(fy);

  document.getElementById('ap-fy-select')?.addEventListener('change', async e => {
    const nextFy = Number(e.currentTarget.value) || getCurrentFiscalYear();
    ui.annualPlanFiscalYear = nextFy;
    await ensureAnnualPlanYearDataLoaded(nextFy);
    if (ui.tab === 'annualPlan' && Number(ui.annualPlanFiscalYear) === nextFy) renderView();
  });

  document.getElementById('ap-reclassify-promo-btn')?.addEventListener('click', async e => {
    if (!sb || !canEditAnnualPlan()) return;
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data, error } = await sb.rpc('reclassify_promo_calendar_items');
      if (error) throw error;
      const cnt = Number(data?.reclassifiedCount ?? data?.reclassified ?? 0) || 0;
      showToast(`🧹 誤練習判定を再整理しました${cnt ? `（${cnt}件）` : ''}`, 'success');
      await ensureAnnualPlanYearDataLoaded(fy, true);
      if (ui.tab === 'annualPlan') renderView();
    } catch (err) {
      showToast(`再整理エラー：${err?.message || err}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  // 入力フィールドのドラフト同期
  const bindTopField = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      draft[key] = el.value;
      markAnnualPlanDirty(fy, true);
    });
  };
  bindTopField('ap-club-name', 'club_name');
  bindTopField('ap-advisor-names', 'advisor_names');
  bindTopField('ap-school-name', 'school_name');
  bindTopField('ap-annual-goal', 'annual_goal');
  bindTopField('ap-activity-policy', 'activity_policy');
  bindTopField('ap-safety-note', 'safety_guidance_note');

  document.querySelectorAll('.ap-month-field').forEach(el => {
    el.addEventListener('input', () => {
      const m = String(el.dataset.apMonth || '');
      const k = String(el.dataset.apKey || '');
      if (!m || !k) return;
      if (!draft.monthly_plans[m]) {
        draft.monthly_plans[m] = { goal: '', events_text: '', focus: '', note: '' };
      }
      draft.monthly_plans[m][k] = el.value;
      markAnnualPlanDirty(fy, true);
    });
  });

  // 定型文挿入
  document.getElementById('ap-fill-policy-btn')?.addEventListener('click', async () => {
    const tpl = '・平日（月・火・水・金）：放課後 15:35〜17:00（7限日は 16:35〜18:00）\n・土曜日（または休日練習日）：09:30〜12:30\n・休養日：原則として週2日以上（木曜日・日曜日）を休養日とする。休日大会出場時は振替休養日を設定する。';
    const el = document.getElementById('ap-activity-policy');
    if (!el) return;
    if (el.value.trim()) {
      const ok = await openConfirmDialog({
        title: '定型文を挿入しますか？',
        message: '活動日・休養日方針の内容を標準定型文で上書きします。',
        confirmLabel: '挿入する',
        tone: 'danger'
      });
      if (!ok) return;
    }
    el.value = tpl;
    draft.activity_policy = tpl;
    markAnnualPlanDirty(fy, true);
  });

  document.getElementById('ap-fill-safety-btn')?.addEventListener('click', async () => {
    const tpl = '・換気、室温管理・水分補給を徹底し、体調不良時は無理をさせず休養させる。\n・定期考査1週間前からは原則活動休止とし、学業との両立を図る。\n・外部会場での大会・練習時は交通ルール遵守と引率・連絡体制を徹底する。';
    const el = document.getElementById('ap-safety-note');
    if (!el) return;
    if (el.value.trim()) {
      const ok = await openConfirmDialog({
        title: '定型文を挿入しますか？',
        message: '安全管理・配慮事項の内容を標準定型文で上書きします。',
        confirmLabel: '挿入する',
        tone: 'danger'
      });
      if (!ok) return;
    }
    el.value = tpl;
    draft.safety_guidance_note = tpl;
    markAnnualPlanDirty(fy, true);
  });

  // 保存・前年度複製
  ['ap-save-top-btn', 'ap-save-mid-btn', 'ap-save-bottom-btn'].forEach(id => {
    document.getElementById(id)?.addEventListener('click', e => {
      saveAnnualPlanToSupabase(fy, e.currentTarget);
    });
  });
  document.getElementById('ap-copy-prev-btn')?.addEventListener('click', () => {
    copyPreviousYearAnnualPlan(fy);
  });

  // PDF出力・印刷・プレビュー（年間指導計画）
  document.getElementById('ap-download-pdf-btn')?.addEventListener('click', e => {
    downloadAnnualPlanPdf(fy, e.currentTarget);
  });
  document.getElementById('ap-download-pdf-bottom-btn')?.addEventListener('click', e => {
    downloadAnnualPlanPdf(fy, e.currentTarget);
  });
  document.getElementById('ap-print-btn')?.addEventListener('click', () => {
    printAnnualPlanSheet(fy);
  });
  document.getElementById('ap-preview-btn')?.addEventListener('click', () => {
    openAnnualPlanPrintPreviewModal(fy);
  });

  // 月別練習計画予定表（管理職提出用）
  const getPickedMonth = () => {
    const sel = document.getElementById('ap-monthly-select');
    const val = Number(sel?.value);
    return FISCAL_MONTHS.includes(val) ? val : getSelectedMonthlySheetMonth(fy);
  };
  document.getElementById('ap-monthly-select')?.addEventListener('change', e => {
    const m = Number(e.currentTarget.value);
    if (FISCAL_MONTHS.includes(m)) ui.annualPlanMonthlyMonth = m;
  });
  document.getElementById('ap-monthly-open-btn')?.addEventListener('click', () => {
    openMonthlyScheduleModal(fy, getPickedMonth(), 'preview');
  });
  document.getElementById('ap-monthly-pdf-btn')?.addEventListener('click', e => {
    downloadMonthlyPlanPdf(fy, getPickedMonth(), e.currentTarget);
  });
  document.getElementById('ap-monthly-print-btn')?.addEventListener('click', () => {
    printMonthlyPlanSheet(fy, getPickedMonth());
  });
  document.getElementById('ap-toggle-monthly-bar-btn')?.addEventListener('click', () => {
    ui.apMonthlyBarOpen = !ui.apMonthlyBarOpen;
    renderView();
  });
  document.getElementById('ap-toggle-sync-tools-btn')?.addEventListener('click', () => {
    ui.apSyncToolsOpen = !ui.apSyncToolsOpen;
    renderView();
  });
  document.getElementById('ap-toggle-basic-btn')?.addEventListener('click', () => {
    const hasBasicContent = Boolean(String(draft.annual_goal || '').trim() || String(draft.activity_policy || '').trim());
    const curOpen = typeof ui.apBasicEditOpen === 'boolean' ? ui.apBasicEditOpen : !hasBasicContent;
    ui.apBasicEditOpen = !curOpen;
    renderView();
  });
  document.getElementById('ap-toggle-events-btn')?.addEventListener('click', () => {
    ui.apEventsOpen = !ui.apEventsOpen;
    renderView();
  });

  document.querySelectorAll('.ap-edit-month-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const m = Number(b.dataset.editApMonthBtn);
    if (FISCAL_MONTHS.includes(m)) openAnnualPlanMonthEditModal(fy, m);
  }));
  document.querySelectorAll('.ap-month-card').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      const m = Number(card.dataset.editApMonth);
      if (FISCAL_MONTHS.includes(m)) openAnnualPlanMonthEditModal(fy, m);
    });
  });

  document.querySelectorAll('.ap-open-monthly-card-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const m = Number(b.dataset.openMonthly);
    if (FISCAL_MONTHS.includes(m)) openMonthlyScheduleModal(fy, m, 'preview');
  }));

  // カレンダー連携・確認
  document.getElementById('ap-sync-now-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '🔄 取込中...';
    try {
      await runGoogleCalendarSync({ trigger: 'manual', fiscalYear: fy });
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });
  document.getElementById('ap-open-sync-cfg-btn')?.addEventListener('click', openGoogleSyncSettingModal);
  document.getElementById('ap-open-sync-list-btn')?.addEventListener('click', () => openCalendarSyncReviewModal('all'));
  document.getElementById('ap-open-gcal-cleanup-btn')?.addEventListener('click', openGcalEventsCleanupModal);
  document.getElementById('ap-review-attention-btn')?.addEventListener('click', () => openCalendarSyncReviewModal('attention'));
  document.getElementById('ap-quick-purge-deleted-btn')?.addEventListener('click', async e => {
    const targets = (db.calendarSyncItems || []).filter(x => x && x.sync_state === 'calendar_deleted');
    if (!targets.length) return;
    const ok = await openConfirmDialog({
      title: '不要な削除済通知を一括整理',
      message: `Googleカレンダー側で削除済の不要通知 ${targets.length}件 を一括で整理・消去しますか？\n（※現在「同期済」の必要な予定や直後の年間指導計画、および曲・日誌・記録がある予定は一切消えません）`,
      confirmLabel: '一括整理する',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '一括整理中...';
    try {
      await bulkPurgeCalendarDeletedSyncItems(targets);
      renderView();
      showToast(`🗑️ 不要な削除済通知 ${targets.length}件 を一括整理しました`, 'success');
    } catch (err) {
      showToast(`一括削除エラー：${err?.message || err}`, 'error');
      btn.disabled = false;
      btn.textContent = `🗑️ 不要な削除済(${targets.length}件)を一括整理`;
    }
  });

  // 本番・会場DBへの遷移
  document.getElementById('ap-goto-events-btn')?.addEventListener('click', () => {
    ui.tab = 'events';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.querySelectorAll('.ap-venue-btn').forEach(b => b.addEventListener('click', () => {
    const vid = b.dataset.jumpVenue;
    if (vid && typeof openVenueDetailTab === 'function') openVenueDetailTab(vid);
  }));
}

window.ChoirViews.annualPlan = {
  title: '📆 年間指導計画',
  render: renderAnnualPlanView,
  bind: bindAnnualPlanViewEvents
};

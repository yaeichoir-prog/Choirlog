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
  classroomName: 'R.8年度 合唱部',
  classroomId: '',
  calendarName: 'R.8年度　合唱部 2026',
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

const HTML2PDF_CDN_URL = 'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.2/dist/html2pdf.bundle.min.js';
let _html2pdfLoadPromise = null;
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
  return Boolean(
    profile?.is_approved &&
    (isAdvisor() || (typeof canManageAdminTasks === 'function' && canManageAdminTasks()))
  );
}

function getGoogleSyncConfig() {
  const raw = (db.googleSyncConfig && typeof db.googleSyncConfig === 'object') ? db.googleSyncConfig : {};
  return {
    ...DEFAULT_GOOGLE_SYNC_CONFIG,
    ...raw,
    classroomName: String(raw.classroomName ?? DEFAULT_GOOGLE_SYNC_CONFIG.classroomName),
    classroomId: String(raw.classroomId ?? ''),
    calendarName: String(raw.calendarName ?? DEFAULT_GOOGLE_SYNC_CONFIG.calendarName),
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
  try {
    if (ids.length) {
      await sb.from('calendar_sync_items')
        .update({ sync_state: 'ignored', linked_event_id: '', change_summary: '本番予定から削除済（再取込しない）', updated_at: nowIso })
        .in('linked_event_id', ids);
    }
  } catch (_) {}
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
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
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

          <div class="space-y-1.5 max-h-[70vh] overflow-y-auto pr-0.5">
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

    root.querySelector('#gcal-cln-exec-btn')?.addEventListener('click', async e => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      const hasProtectedSelected = curEvents.some(ev => ids.includes(String(ev.id)) && isProtectedUserEditedEvent(ev));
      const msg = hasProtectedSelected
        ? `選択した ${ids.length}件（曲または記録が紐づいている本番を含みます）を本番予定から削除し、今後カレンダーから再取込しないようにしますか？`
        : `選択した ${ids.length}件 のカレンダー取込予定を本番予定から削除し、再取込対象外にしますか？`;
      if (!confirm(msg)) return;

      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '削除・ブロック処理中...';
      try {
        const res = await purgeGcalImportedEvents(ids);
        selectedIds.clear();
        closeModal();
        renderView();
        showToast(`🧹 ${res.deletedCount}件 の不要な予定を削除し、再取込対象外にロックしました`, 'success');
      } catch (err) {
        showToast(`削除エラー：${err?.message || err}`, 'error');
        btn.disabled = false;
        renderCleanupBody(root);
      }
    });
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
      note: ''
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
    baseMonths[k] = {
      goal: String(cell.goal || ''),
      events_text: String(cell.events_text || ''),
      focus: String(cell.focus || ''),
      note: String(cell.note || '')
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
let _annualPlanSchemaMissing = false;

function resetAnnualPlanSessionState() {
  _loadedFiscalYears.clear();
  _annualPlanSchemaMissing = false;
  _autoSyncCheckedAt = 0;
}
window.resetAnnualPlanSessionState = resetAnnualPlanSessionState;

async function ensureAnnualPlanYearDataLoaded(fy, force = false) {
  if (!sb) return false;
  const y = Number(fy) || getCurrentFiscalYear();
  if (!force && _loadedFiscalYears.has(y)) return false;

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
}

// ----------------------------------------------------------------------------
// 3. 活動日数・活動時間・本番実績の自動集計エンジン
// ----------------------------------------------------------------------------
function resolveEventSummaryForAnnualPlan(ev) {
  const venueObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(venueObj?.name || ev.venue || '').trim();
  const compRec = (db.competitionRecords || []).find(r => r && String(r.event_id) === String(ev.id)) || null;
  const awardText = String(compRec?.award || compRec?.result_summary || ev.result || '').trim();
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

  // 本番一覧（該当年度）
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const fyEvents = allEvents
    .filter(ev => ev?.date && ev.date >= startIso && ev.date <= endIso)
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

  // カレンダー同期アイテム索引
  const syncByDate = new Map();
  (db.calendarSyncItems || []).forEach(it => {
    if (!it || !it.target_date) return;
    const d = String(it.target_date).slice(0, 10);
    if (d < startIso || d > endIso) return;
    if (it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return;
    if (!syncByDate.has(d)) syncByDate.set(d, []);
    syncByDate.get(d).push(it);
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
    const dp = db.dailyPlans && db.dailyPlans[dIso];
    const dayEvents = eventsByDate.get(dIso) || [];
    const daySyncs = syncByDate.get(dIso) || [];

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
        db.calendarSyncItems = syncRes.data;
      }
    }

    if (!silent) {
      if (data.passiveRefresh) {
        const lastStr = data.config?.lastSyncedAt
          ? new Date(data.config.lastSyncedAt).toLocaleString('ja-JP')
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
function openGoogleSyncSettingModal() {
  if (!canEditAnnualPlan()) {
    showToast('連携設定は顧問・運営幹部のみ開けます', 'warn');
    return;
  }
  const cfg = getGoogleSyncConfig();
  const advisorMode = isAdvisor();
  const isPushConfigured = cfg.bridgeConfigured && cfg.syncMode === 'push';
  const isPullConfigured = cfg.bridgeConfigured && cfg.syncMode === 'pull';
  let authMode = isPullConfigured ? 'pull' : 'push';
  let fetchedCourses = [];
  let fetchedCalendars = [];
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
          ${cfg.lastSyncedAt ? `<span class="text-[10px] font-bold opacity-80">最終同期: ${esc(new Date(cfg.lastSyncedAt).toLocaleString('ja-JP'))}</span>` : ''}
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
            <input id="gsync-cls-name" type="text" value="${esc(cfg.classroomName)}" placeholder="例: R.8年度 合唱部"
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
            <input id="gsync-cal-name" type="text" value="${esc(cfg.calendarName)}" placeholder="例: R.8年度 合唱部"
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
                placeholder="${cfg.bridgeConfigured ? '登録済み（変更時のみ12文字以上で入力）' : '12文字以上のランダム英数字（例: ChoirLogSync2026...）'}"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
            </div>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" id="gsync-save-secret-btn"
              class="px-3 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-[11px] font-extrabold transition">
              🔑 認証情報を秘匿保存
            </button>
            ${cfg.bridgeConfigured ? `
              <button type="button" id="gsync-ping-btn"
                class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">
                📡 接続・状態テスト
              </button>
              <button type="button" id="gsync-clear-secret-btn"
                class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold transition">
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
        openGoogleSyncSettingModal();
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
        return;
      }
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
        openGoogleSyncSettingModal();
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
            showMsg(`✅ 学校GAS連携（Pushモード）稼働中！最終受信: ${new Date(data.lastSyncedAt).toLocaleString('ja-JP')}（カレンダー「${data.calendarName || '設定済'}」取得 ${data.totalFetched || 0}件）`, true);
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

    const saveConfigPayload = async () => {
      const payload = {
        classroomName: (root.querySelector('#gsync-cls-name')?.value || '').trim() || DEFAULT_GOOGLE_SYNC_CONFIG.classroomName,
        classroomId: (root.querySelector('#gsync-cls-id')?.value || '').trim(),
        calendarName: (root.querySelector('#gsync-cal-name')?.value || '').trim() || DEFAULT_GOOGLE_SYNC_CONFIG.calendarName,
        calendarId: (root.querySelector('#gsync-cal-id')?.value || '').trim(),
        autoSyncOnOpen: Boolean(root.querySelector('#gsync-auto-open')?.checked),
        ignorePastEvents: Boolean(root.querySelector('#gsync-ignore-past')?.checked),
        autoCreateChoirEvents: Boolean(root.querySelector('#gsync-auto-create-ev')?.checked),
        allowClassroomCalendarFallback: Boolean(root.querySelector('#gsync-allow-cls-cal')?.checked),
        treatEmptyCalendarDaysAsOff: Boolean(root.querySelector('#gsync-empty-as-off')?.checked),
        enablePushBackToCalendar: Boolean(root.querySelector('#gsync-push-back')?.checked),
        defaultOriginPlace: (root.querySelector('#gsync-default-origin')?.value || '').trim(),
        excludeKeywords: (root.querySelector('#gsync-exclude-kw')?.value || '').trim()
      };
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
        closeModal();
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
        closeModal();
        await runGoogleCalendarSync({ trigger: 'manual', fiscalYear: getSelectedAnnualFiscalYear() });
      } catch (err) {
        showMsg(err?.message || 'エラーが発生しました', false);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔄 保存して今すぐ予定を取込';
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
    await sb.from('choir_events').delete().in('id', uniqEvIds);
    const delSet = new Set(uniqEvIds);
    db.events = (db.events || []).filter(e => !delSet.has(String(e.id)));
  }
  if (planDatesToDelete.length) {
    const uniqDates = [...new Set(planDatesToDelete)];
    await sb.from('daily_plans').delete().in('date', uniqDates);
    uniqDates.forEach(d => { if (db.dailyPlans) delete db.dailyPlans[d]; });
  }

  const { error } = await sb.from('calendar_sync_items').delete().in('id', syncIds);
  if (error) throw error;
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
      if (kind === 'other') return '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-extrabold">📌 その他</span>';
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
              <button type="button" id="rev-keep-all-deleted-btn"
                class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-extrabold">
                📌 削除済をすべて保持
              </button>
              <button type="button" id="rev-purge-all-deleted-btn"
                class="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shadow-sm">
                🗑️ カレンダー削除済（${attentionItems.filter(x => x.sync_state === 'calendar_deleted').length}件）を一括削除
              </button>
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
              { id: 'other', label: `📌 その他 (${allItems.filter(x => x.item_kind === 'other').length})` }
            ].map(ch => `
              <button type="button" data-rev-kind="${ch.id}"
                class="rev-kind-chip shrink-0 px-2.5 py-1 rounded-full text-[11px] font-extrabold border transition ${kindFilter === ch.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'}">
                ${esc(ch.label)}
              </button>
            `).join('')}
          </div>
        ` : ''}

        <div class="space-y-2 max-h-[70vh] overflow-y-auto pr-0.5">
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
                      <option value="other" ${it.item_kind === 'other' ? 'selected' : ''}>📌 その他連絡</option>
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
                    <button type="button" data-keep-id="${esc(it.id)}"
                      class="keep-del-btn px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-extrabold">
                      📌 ChoirLogの予定として残す
                    </button>
                    <button type="button" data-purge-id="${esc(it.id)}"
                      class="purge-del-btn px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold">
                      🗑️ ChoirLog側も削除（予定取消）
                    </button>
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

    root.querySelectorAll('.change-sync-kind-sel').forEach(sel => sel.addEventListener('change', async () => {
      if (!sb) return;
      const id = sel.dataset.changeSyncKind;
      const nextKind = sel.value;
      const target = (db.calendarSyncItems || []).find(x => x && x.id === id);
      if (!id || !nextKind || !target) return;
      sel.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const nowIso = new Date().toISOString();
        const dateStr = String(target.target_date || '').slice(0, 10);
        const clearPlanLink = nextKind !== 'practice' && nextKind !== 'off';
        const patch = {
          item_kind: nextKind,
          kind_locked: true,
          ...(clearPlanLink ? { linked_plan_date: null } : { linked_plan_date: dateStr || null }),
          updated_at: nowIso
        };
        const { error } = await sb.from('calendar_sync_items').update(patch).eq('id', id);
        if (error) throw error;
        patchLocalSyncItem(id, patch);

        // 練習→企画/一部部員へ変更した際、同日に他の通常練習がなく未編集の自動生成練習枠があれば整理
        if (clearPlanLink && dateStr) {
          const otherPracticeExists = (db.calendarSyncItems || []).some(x =>
            x && x.id !== id &&
            String(x.target_date || '').slice(0, 10) === dateStr &&
            x.sync_state !== 'ignored' && x.sync_state !== 'calendar_deleted' &&
            (x.item_kind === 'practice' || x.item_kind === 'off')
          );
          const dp = db.dailyPlans && db.dailyPlans[dateStr];
          const hasUserEdits = dp && (
            String(dp.updated_by || '') !== 'Googleカレンダー連携' ||
            (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
            String(dp.actual_log || '').trim() !== '' ||
            (dp.part_plans && Object.values(dp.part_plans).some(v => String(v || '').trim() !== ''))
          );
          if (dp && !otherPracticeExists && !hasUserEdits) {
            await sb.from('daily_plans').delete().eq('date', dateStr);
            delete db.dailyPlans[dateStr];
          }
        }
        renderModalContent(root);
        renderView();
        const meta = (window.CALENDAR_ITEM_KIND_META && window.CALENDAR_ITEM_KIND_META[nextKind]) || { label: nextKind };
        showToast(`🔒 「${target.summary || '予定'}」の種別を「${meta.label}」に固定しました`, 'success');
      } catch (err) {
        showToast(`種別変更エラー：${err?.message || err}`, 'error');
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
        const { error } = await sb.from('calendar_sync_items')
          .update({ sync_state: 'synced', change_summary: '', updated_at: nowIso })
          .in('id', ids);
        if (error) throw error;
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
      if (!confirm(`カレンダー側で削除された予定 ${targets.length}件 を、すべてChoirLog側の予定として保持し通知を消しますか？`)) return;
      btn.disabled = true;
      try {
        const ids = targets.map(x => x.id);
        const nowIso = new Date().toISOString();
        const { error } = await sb.from('calendar_sync_items')
          .update({ sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso })
          .in('id', ids);
        if (error) throw error;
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
      if (!confirm(`カレンダー側で削除された予定 ${targets.length}件 を一括で整理・削除しますか？\n（※現在「同期済」の必要な予定や年間指導計画、および曲・日誌・記録が入っている予定は一切消えません）`)) return;
      const btn = e.currentTarget;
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
      }
    });

    root.querySelectorAll('.ack-upd-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.ackId;
      if (!sb || !id) return;
      b.disabled = true;
      const nowIso = new Date().toISOString();
      const { error } = await sb.from('calendar_sync_items')
        .update({ sync_state: 'synced', change_summary: '', updated_at: nowIso })
        .eq('id', id);
      if (error) { showToast(error.message, 'error'); b.disabled = false; return; }
      patchLocalSyncItem(id, { sync_state: 'synced', change_summary: '', updated_at: nowIso });
      renderModalContent(root);
      renderView();
    }));

    root.querySelectorAll('.keep-del-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.keepId;
      if (!sb || !id) return;
      b.disabled = true;
      const nowIso = new Date().toISOString();
      const { error } = await sb.from('calendar_sync_items')
        .update({ sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso })
        .eq('id', id);
      if (error) { showToast(error.message, 'error'); b.disabled = false; return; }
      patchLocalSyncItem(id, { sync_state: 'unlinked', change_summary: 'ChoirLog側の予定として保持済', updated_at: nowIso });
      renderModalContent(root);
      renderView();
      showToast('📌 ChoirLog側の予定をそのまま保持しました', 'info');
    }));

    root.querySelectorAll('.purge-del-btn').forEach(b => b.addEventListener('click', async () => {
      const id = b.dataset.purgeId;
      const target = (db.calendarSyncItems || []).find(x => x.id === id);
      if (!sb || !target) return;
      if (!confirm(`「${formatJPDate(target.target_date)} ${target.summary}」をChoirLogの予定からも取り消しますか？\n（※すでに入力された練習日誌や大会記録がある場合は保護されます）`)) return;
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
        await sb.from('calendar_sync_items').update({ linked_event_id: newEvId, updated_at: nowIso }).eq('id', id);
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
      b.disabled = true;
      try {
        const linkedEv = target.linked_event_id
          ? (db.events || []).find(e => String(e.id) === String(target.linked_event_id))
          : null;
        if (linkedEv && isGcalImportedEvent(linkedEv) && !isProtectedUserEditedEvent(linkedEv)) {
          await purgeGcalImportedEvents([linkedEv.id]);
        } else {
          const nowIso = new Date().toISOString();
          const { error } = await sb.from('calendar_sync_items')
            .update({ sync_state: 'ignored', linked_event_id: '', updated_at: nowIso })
            .eq('id', id);
          if (error) throw error;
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
      if (!sb || !id) return;
      const nowIso = new Date().toISOString();
      const { error } = await sb.from('calendar_sync_items').update({ sync_state: 'synced', updated_at: nowIso }).eq('id', id);
      if (!error) {
        patchLocalSyncItem(id, { sync_state: 'synced', updated_at: nowIso });
        renderModalContent(root);
        renderView();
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
  const todayStr = formatJPDate(typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10));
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
        <table class="ap-table">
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

function loadHtml2PdfOnce() {
  if (typeof window.html2pdf === 'function') return Promise.resolve(window.html2pdf);
  if (_html2pdfLoadPromise) return _html2pdfLoadPromise;
  _html2pdfLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = HTML2PDF_CDN_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.html2pdf === 'function') resolve(window.html2pdf);
      else {
        _html2pdfLoadPromise = null;
        reject(new Error('PDF生成ライブラリの初期化に失敗しました'));
      }
    };
    script.onerror = () => {
      _html2pdfLoadPromise = null;
      reject(new Error('PDF生成ライブラリを読み込めませんでした（通信環境を確認してください）'));
    };
    document.head.appendChild(script);
  });
  return _html2pdfLoadPromise;
}

async function downloadAnnualPlanPdf(fy, btnEl = null) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const fileName = buildAnnualPlanPdfFilename(fy, draft.club_name);
  const prevLabel = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ PDF生成中...';
  }

  let stageWrap = null;
  try {
    const html2pdfFn = await loadHtml2PdfOnce();
    stageWrap = document.createElement('div');
    stageWrap.className = 'ap-pdf-capture-stage';
    stageWrap.innerHTML = buildAnnualPlanPrintHTML(fy, draft, stats);
    document.body.appendChild(stageWrap);

    const targetEl = stageWrap.querySelector('.ap-print-sheet') || stageWrap;
    await new Promise(r => setTimeout(r, 80));

    const opt = {
      margin: [8, 8, 8, 8],
      filename: fileName,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        scrollY: 0,
        windowWidth: 820
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'], avoid: ['.ap-avoid-break', 'tr'] }
    };

    await html2pdfFn().set(opt).from(targetEl).save();
    showToast(`📄 「${fileName}」を生成してダウンロードしました`, 'success');
  } catch (err) {
    showToast(`PDF生成エラー：${err?.message || err}（「🖨️ 印刷」からのPDF保存も利用できます）`, 'error');
  } finally {
    if (stageWrap) stageWrap.remove();
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = prevLabel || '📄 PDF出力';
    }
  }
}

function printAnnualPlanSheet(fy) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const title = buildAnnualPlanPdfFilename(fy, draft.club_name).replace(/\.pdf$/i, '');
  const html = buildAnnualPlanPrintHTML(fy, draft, stats);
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

function openAnnualPlanPrintPreviewModal(fy) {
  const draft = getAnnualPlanDraft(fy);
  const stats = computeFiscalYearStats(fy);
  const fileName = buildAnnualPlanPdfFilename(fy, draft.club_name);
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 class="text-sm font-extrabold text-slate-900">👁️ 管理職提出用 A4レイアウト プレビュー</h2>
          <p class="text-[11px] text-slate-500">出力ファイル名: <code>${esc(fileName)}</code></p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <button type="button" id="ap-prev-pdf-btn" class="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          📄 PDFをダウンロード
        </button>
        <button type="button" id="ap-prev-print-btn" class="flex-1 py-2.5 px-3 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm">
          🖨️ A4で印刷する
        </button>
      </div>
      <div class="p-3 rounded-2xl bg-slate-200/80 border border-slate-300 overflow-x-auto max-h-[70vh] overflow-y-auto">
        <div class="bg-white shadow-md mx-auto p-4" style="min-width:680px; max-width:780px;">
          ${buildAnnualPlanPrintHTML(fy, draft, stats)}
        </div>
      </div>
    </div>
  `, root => {
    root.querySelector('#ap-prev-pdf-btn')?.addEventListener('click', e => {
      downloadAnnualPlanPdf(fy, e.currentTarget);
    });
    root.querySelector('#ap-prev-print-btn')?.addEventListener('click', () => {
      printAnnualPlanSheet(fy);
    });
  }, { wide: true });
}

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

function copyPreviousYearAnnualPlan(targetFy) {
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
    const ok = confirm(`${srcFyLabel} の計画内容を現在の ${formatWarekiFiscalYear(targetFy).short} のたたき台として複製（上書き）しますか？\n（※「計画を保存」を押すまでDBには確定しません）`);
    if (!ok) return;
  }

  const normalizedSrc = normalizeAnnualPlanRecord(targetFy, srcRow);
  ui.annualPlanDrafts[String(targetFy)] = {
    ...normalizedSrc,
    fiscal_year: Number(targetFy),
    advisor_names: curDraft.advisor_names.trim() || normalizedSrc.advisor_names || getDefaultAdvisorNames()
  };
  markAnnualPlanDirty(targetFy, true);
  renderView();
  showToast(`📋 ${srcFyLabel} の計画をたたき台として複製しました。内容を確認して「計画を保存」を押してください。`, 'success');
}

// ----------------------------------------------------------------------------
// 9. メイン画面レンダリング（window.ChoirViews.annualPlan）
// ----------------------------------------------------------------------------
function renderAnnualPlanView() {
  const fy = getSelectedAnnualFiscalYear();
  const wareki = formatWarekiFiscalYear(fy);
  const canEdit = canEditAnnualPlan();
  const cfg = getGoogleSyncConfig();
  const attentionList = getAttentionSyncItems();

  // 初回オープン時のデータロード & 自動カレンダー更新確認
  if (!_loadedFiscalYears.has(fy) && !_annualPlanSchemaMissing) {
    ensureAnnualPlanYearDataLoaded(fy).then(loaded => {
      if (loaded && ui.tab === 'annualPlan') {
        renderView();
      }
      maybeAutoCheckGoogleCalendarSync();
    });
  } else {
    maybeAutoCheckGoogleCalendarSync();
  }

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
            <select id="ap-fy-select" aria-label="対象年度"
              class="px-3 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-sm">
              ${yearOptions.map(y => {
                const w = formatWarekiFiscalYear(y);
                const hasSaved = Boolean(db.annualPlans && db.annualPlans[String(y)]);
                return `<option value="${y}" ${y === fy ? 'selected' : ''}>${esc(w.short)}（${y}）${hasSaved ? ' ✓' : ''}</option>`;
              }).join('')}
            </select>
          </div>
        </div>

        <!-- 年間集計サマリー4枠 -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div class="p-2.5 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">年間総活動日数</p>
            <p class="text-sm sm:text-base font-extrabold">${stats.totalActiveDays}<span class="text-[11px] ml-0.5">日</span></p>
            <p class="text-[10px] text-slate-300">練習${stats.totalPracticeDays}日・本番${stats.totalEventDays}日</p>
          </div>
          <div class="p-2.5 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">年間総活動時間</p>
            <p class="text-sm sm:text-base font-extrabold">${esc(formatHoursFromMinutes(stats.totalMinutes))}</p>
            <p class="text-[10px] text-slate-300">計画・カレンダー時間合算</p>
          </div>
          <div class="p-2.5 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">本番・ステージ数</p>
            <p class="text-sm sm:text-base font-extrabold">${stats.events.length}<span class="text-[11px] ml-0.5">件</span></p>
            <p class="text-[10px] text-slate-300">本番予定・会場DB連動</p>
          </div>
          <div class="p-2.5 rounded-2xl bg-white/10 border border-white/10">
            <p class="text-[10px] font-bold text-indigo-200">休養日 / 取込予定</p>
            <p class="text-sm sm:text-base font-extrabold">${stats.totalOffDays}<span class="text-[11px] ml-0.5">日休</span></p>
            <p class="text-[10px] text-emerald-300">カレンダー連携 ${stats.totalCalendarSyncedDays}日</p>
          </div>
        </div>

        <!-- ワンボタン提出用PDF出力・印刷バー -->
        <div class="flex items-center gap-2 flex-wrap pt-0.5">
          <button type="button" id="ap-download-pdf-btn"
            class="flex-1 min-w-[160px] py-2.5 px-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold shadow-md transition">
            📄 管理職提出用PDFを生成
          </button>
          <button type="button" id="ap-print-btn"
            class="py-2.5 px-3.5 rounded-2xl bg-white/15 hover:bg-white/10 border border-white/10 text-white text-xs font-extrabold transition">
            🖨️ A4印刷
          </button>
          <button type="button" id="ap-preview-btn"
            class="py-2.5 px-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-indigo-100 text-xs font-extrabold transition">
            👁️ 紙面プレビュー
          </button>
        </div>
      </section>

      <!-- Google Classroom & カレンダー連携ステータスカード -->
      <section class="p-3.5 sm:p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs font-extrabold text-slate-900">📅 Google Classroom・カレンダー連携</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${cfg.bridgeConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}">
                ${cfg.bridgeConfigured ? (cfg.syncMode === 'push' ? '連携ON（学校GAS自動送信）' : '連携ON（読み取り専用）') : '接続未登録'}
              </span>
            </div>
            <p class="text-[11px] text-slate-600 mt-0.5 break-words">
              Classroom: <b>${esc(cfg.classroomName || '未設定')}</b> ／ カレンダー: <b>${esc(cfg.calendarName || '未設定')}</b>${cfg.lastSyncedAt ? ` <span class="text-[10px] text-slate-400">（最終同期: ${esc(new Date(cfg.lastSyncedAt).toLocaleString('ja-JP'))}）</span>` : ''}
            </p>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            ${canEdit ? `
              <button type="button" id="ap-sync-now-btn"
                class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm transition">
                ${cfg.syncMode === 'push' ? '🔄 最新受信を更新' : '🔄 カレンダー予定を取込'}
              </button>
              <button type="button" id="ap-open-sync-cfg-btn"
                class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">
                ⚙️ 連携設定
              </button>
            ` : ''}
            <button type="button" id="ap-open-sync-list-btn"
              class="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-extrabold transition">
              📋 取込履歴
            </button>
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
            <div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap">
              <div class="space-y-0.5">
                <p class="text-xs font-extrabold text-amber-950">
                  🔔 Googleカレンダー側で変更または削除された予定が ${attentionList.length} 件あります
                </p>
                <p class="text-[11px] text-amber-900">
                  削除された予定は勝手に消さず保持しています（現在同期済みの必要な予定や年間指導計画には影響しません）。
                </p>
              </div>
              <div class="flex items-center gap-1.5 flex-wrap shrink-0">
                ${canEdit && delCnt > 0 ? `
                  <button type="button" id="ap-quick-purge-deleted-btn"
                    class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm">
                    🗑️ 不要な削除済(${delCnt}件)を一括整理
                  </button>
                ` : ''}
                <button type="button" id="ap-review-attention-btn"
                  class="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-xs font-extrabold shadow-sm">
                  確認する ›
                </button>
              </div>
            </div>
          `;
        })() : ''}
      </section>

      <!-- 基本情報・年間方針編集カード -->
      <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <h3 class="text-sm font-extrabold text-slate-900">🏫 1. 基本情報・年間目標・活動方針</h3>
          ${canEdit ? `
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" id="ap-copy-prev-btn"
                class="px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold transition">
                📋 前年度の計画を複製
              </button>
              <button type="button" id="ap-save-top-btn"
                class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                💾 計画を保存
              </button>
            </div>
          ` : ''}
        </div>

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
      </section>

      <!-- 年間本番・大会・会場 自動連動一覧 -->
      <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">🎤 2. 本年度の主な本番・大会予定（自動連動 ${stats.events.length}件）</h3>
            <p class="text-[11px] text-slate-500">本番予定・大会記録・会場DBのデータが年間指導計画と提出用PDFに自動反映されます。</p>
          </div>
          <button type="button" id="ap-goto-events-btn"
            class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold">
            🎤 本番予定を開く ›
          </button>
        </div>

        ${stats.events.length ? `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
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
          <p class="text-xs text-slate-500 py-2">この年度（${esc(stats.startIso)} 〜 ${esc(stats.endIso)}）に登録されている本番予定はまだありません。</p>
        `}
      </section>

      <!-- 月別指導計画（4月〜翌3月） -->
      <section class="space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap px-1">
          <h3 class="text-sm font-extrabold text-slate-900">🗓️ 3. 月別の目標・主な行事・練習の重点（4月〜翌3月）</h3>
          ${canEdit ? `
            <button type="button" id="ap-save-mid-btn"
              class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
              💾 計画を保存
            </button>
          ` : ''}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${FISCAL_MONTHS.map(m => {
            const k = String(m);
            const cell = (draft.monthly_plans && draft.monthly_plans[k]) || { goal: '', events_text: '', focus: '', note: '' };
            const mStat = stats.monthlyStats[k] || { year: fy, activeDays: 0, totalMinutes: 0, offDays: 0 };
            const mEvents = stats.eventsByMonth[k] || [];

            return `
              <div class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
                <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div class="flex items-center gap-2">
                    <span class="px-2.5 py-1 rounded-xl bg-navy-900 text-white text-xs font-extrabold">${m}月</span>
                    <span class="text-[11px] font-bold text-slate-500">${mStat.year}年</span>
                  </div>
                  <div class="flex items-center gap-1.5 flex-wrap text-[10px] font-extrabold">
                    <span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">活動 ${mStat.activeDays}日 (${esc(formatHoursFromMinutes(mStat.totalMinutes))})</span>
                    <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600">休 ${mStat.offDays}日</span>
                  </div>
                </div>

                ${mEvents.length ? `
                  <div class="p-2 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1">
                    <p class="text-[10px] font-extrabold text-amber-900">🎤 自動連動される本番（PDFにも自動記載）</p>
                    ${mEvents.map(ev => `
                      <p class="text-[11px] font-bold text-slate-800">
                        ・${m}/${Number(ev.date.slice(8, 10))}(${esc(getWeekdayJP(ev.date))}) ${esc(ev.name)}${ev.venueName ? ` <span class="text-slate-600">＠${esc(ev.venueName)}</span>` : ''}${ev.awardText ? ` <span class="text-amber-800">［${esc(ev.awardText)}］</span>` : ''}
                      </p>
                    `).join('')}
                  </div>
                ` : ''}

                <div class="space-y-2">
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">月目標</label>
                    <input type="text" data-ap-month="${m}" data-ap-key="goal" value="${esc(cell.goal)}" ${canEdit ? '' : 'disabled'}
                      placeholder="例: 基礎発声の定着・パート間の響きの統一"
                      class="ap-month-field w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900">
                  </div>
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">主な行事・部内予定（自動連動の本番以外に追記する行事）</label>
                    <textarea rows="2" data-ap-month="${m}" data-ap-key="events_text" ${canEdit ? '' : 'disabled'}
                      placeholder="例: 部登録・新入生見学、定期考査前休止、パート発表会など"
                      class="ap-month-field w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-snug text-slate-900">${esc(cell.events_text)}</textarea>
                  </div>
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">練習の重点・指導内容</label>
                    <textarea rows="2" data-ap-month="${m}" data-ap-key="focus" ${canEdit ? '' : 'disabled'}
                      placeholder="例: 姿勢・ブレス練習、課題曲の譜読み・ハーモニー練習"
                      class="ap-month-field w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-snug text-slate-900">${esc(cell.focus)}</textarea>
                  </div>
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-500 mb-0.5">備考・配慮事項（任意）</label>
                    <input type="text" data-ap-month="${m}" data-ap-key="note" value="${esc(cell.note)}" ${canEdit ? '' : 'disabled'}
                      placeholder="例: 定期考査1週間前より活動休止"
                      class="ap-month-field w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- 下部アクションバー -->
      <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-between gap-2 flex-wrap">
        <div class="text-[11px] text-slate-500 font-bold">
          ${draft.updated_at ? `最終保存: ${esc(new Date(draft.updated_at).toLocaleString('ja-JP'))}（${esc(draft.updated_by || '')}）` : 'まだこの年度の計画はDBに保存されていません'}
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
    renderView();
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
  document.getElementById('ap-fill-policy-btn')?.addEventListener('click', () => {
    const tpl = '・平日（月・火・水・金）：放課後 15:35〜17:00（7限日は 16:35〜18:00）\n・土曜日（または休日練習日）：09:30〜12:30\n・休養日：原則として週2日以上（木曜日・日曜日）を休養日とする。休日大会出場時は振替休養日を設定する。';
    const el = document.getElementById('ap-activity-policy');
    if (el && (!el.value.trim() || confirm('活動日・休養日方針に標準定型文を挿入しますか？'))) {
      el.value = tpl;
      draft.activity_policy = tpl;
      markAnnualPlanDirty(fy, true);
    }
  });

  document.getElementById('ap-fill-safety-btn')?.addEventListener('click', () => {
    const tpl = '・換気、室温管理・水分補給を徹底し、体調不良時は無理をさせず休養させる。\n・定期考査1週間前からは原則活動休止とし、学業との両立を図る。\n・外部会場での大会・練習時は交通ルール遵守と引率・連絡体制を徹底する。';
    const el = document.getElementById('ap-safety-note');
    if (el && (!el.value.trim() || confirm('安全管理・配慮事項に標準定型文を挿入しますか？'))) {
      el.value = tpl;
      draft.safety_guidance_note = tpl;
      markAnnualPlanDirty(fy, true);
    }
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

  // PDF出力・印刷・プレビュー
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
    if (!confirm(`Googleカレンダー側で削除済の不要通知 ${targets.length}件 を一括で整理・消去しますか？\n（※現在「同期済」の必要な予定や直後の年間指導計画、および曲・日誌・記録がある予定は一切消えません）`)) return;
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

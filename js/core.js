/** ChoirLog Core Engine Module */
// ============================================================================
// ChoirLog 共通エンジン：設定・Supabase接続・共通状態・ユーティリティ [v18]
// ============================================================================
// 配置先：js/core.js
// ============================================================================

// ----------------------------------------------------------------------------
// 1. 定数・マスタ定義
// ----------------------------------------------------------------------------
const CFG_URL_KEY = 'choirlog_sb_url';
const CFG_ANON_KEY = 'choirlog_sb_anon_key';
const DEFAULT_SUPABASE_URL = 'https://hcqthvfcmbhyrhqacqwx.supabase.co';
const DEFAULT_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjcXRodmZjbWJoeXJocWFjcXd4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5NTk3ODQsImV4cCI6MjExMjUzNTc4NH0.UqwTrk_EvsNAlng9VWcceXQBiPt8y_F7X-b6vtquljo';
const SCHOOL_EMAIL_DOMAIN = '@gl.pen-kanagawa.ed.jp';

const PARTS = ['ソプラノ', 'アルト', 'テノール', 'バス'];

const ALL_GROUP_PARTS = {
  'ソプラノ群': ['ソプラノ', 'ソプラノ1', 'ソプラノ2', 'ソプラノ3'],
  'アルト群': ['アルト', 'アルト1', 'アルト2', 'アルト3'],
  'テノール群': ['テノール', 'テノール1', 'テノール2', 'テノール3'],
  'バス群': ['バス', 'バス1', 'バス2', 'バス3'],
  'メゾ群': ['メゾソプラノ', 'メゾ1', 'メゾ2', 'メゾ3'],
  'バリトン群': ['バリトン', 'バリトン1', 'バリトン2', 'バリトン3']
};

const PART_PRESETS = [
  { id: 'satb', label: '混声4部(SATB)', parts: ['ソプラノ', 'アルト', 'テノール', 'バス'] },
  { id: 'satb_div', label: '混声div(S1/S2/A/T/B)', parts: ['ソプラノ1', 'ソプラノ2', 'アルト', 'テノール', 'バス'] },
  { id: 'ssa', label: '女声3部(SSA)', parts: ['ソプラノ1', 'ソプラノ2', 'アルト'] },
  { id: 'sma', label: '女声3部(SMA)', parts: ['ソプラノ', 'メゾソプラノ', 'アルト'] },
  { id: 'ttbb', label: '男声4部(TTBB)', parts: ['テノール1', 'テノール2', 'バリトン', 'バス'] }
];

// 定休日：日曜(0)・木曜(4)（※大会前などの例外練習・テスト期間の臨時OFFあり）
const REGULAR_OFF_WEEKDAYS = [0, 4];

const PRACTICE_TIME_PRESETS = [
  { id: 'p6', label: '6限後 15:35〜17:00', start: '15:35', end: '17:00' },
  { id: 'p7', label: '7限後 16:35〜18:00', start: '16:35', end: '18:00' },
  { id: 'weekend', label: '土日 09:30〜12:30', start: '09:30', end: '12:30' }
];

const PRACTICE_TYPES = [
  { id: 'exercise', label: '🤸 体操・発声' },
  { id: 'part', label: '🎵 パート練習' },
  { id: 'all', label: '🎼 全体合わせ' },
  { id: 'run', label: '🎙️ 通し・録音' },
  { id: 'meeting', label: '💬 ミーティング' }
];

const DEFAULT_CATALOG = [
  { id: 'ex_stretch', label: '🧘 動的ストレッチ＆胸郭ほぐし', default_min: 10, sort_order: 1 },
  { id: 'ex_unicorn', label: '🦄 ユニコーン', default_min: 5, sort_order: 2 },
  { id: 'ex_legraise', label: '🦵 足あげ腹筋', default_min: 5, sort_order: 3 },
  { id: 'ex_core', label: '💪 体幹プランク＆ドローイン呼吸', default_min: 5, sort_order: 4 },
  { id: 'ex_breath', label: '🌬️ ブレス・腹式呼吸トレーニング', default_min: 5, sort_order: 5 },
  { id: 'ex_liproll', label: '👄 リップロール・タングトリル', default_min: 5, sort_order: 6 },
  { id: 'ex_humming', label: '🎵 ハミング〜共鳴位置の確認', default_min: 5, sort_order: 7 },
  { id: 'ex_vowel', label: '🗣️ 母音統一発声（ア・エ・イ・オ・ウ）', default_min: 10, sort_order: 8 },
  { id: 'ex_scale', label: '🎹 音階・アルペジオ発声', default_min: 10, sort_order: 9 },
  { id: 'ex_harmony', label: '✨ ハーモニー・カデンツ合わせ', default_min: 10, sort_order: 10 }
];

const EXERCISE_CUE_REGEX = /体操|発声|ストレッチ|ブレス|腹式|ユニコーン|足あげ|リップロール|ハミング|母音|プランク/;

// ----------------------------------------------------------------------------
// 2. アプリ共有状態（全モジュールから参照：#18 ファクトリ関数一元管理）
// ----------------------------------------------------------------------------
const CHOIR_APP_VERSION = '20.182';
const MAX_PARENT_MILESTONES_PER_SONG = 3;
if (typeof window !== 'undefined') {
  window.CHOIR_APP_VERSION = CHOIR_APP_VERSION;
  window.MAX_PARENT_MILESTONES_PER_SONG = MAX_PARENT_MILESTONES_PER_SONG;
}
if (typeof window !== 'undefined') window.ChoirViews = window.ChoirViews || {};

let sb = null;
let currentUser = null;
let profile = null;

const JST_OFFSET_MS = 9 * 3600 * 1000;

function computeDefaultCohortsForFiscalYear(fy) {
  const parts = getTodayISO().split('-').map(Number);
  const jstMonth = parts[1] || (new Date().getMonth() + 1);
  const y = Number(fy) || (jstMonth >= 4 ? (parts[0] || new Date().getFullYear()) : ((parts[0] || new Date().getFullYear()) - 1));
  const base = Math.max(10, y - 2016);
  const list = [base - 3, base - 2, base - 1, base];
  if (!fy && jstMonth === 3) list.push(base + 1);
  return list.filter(n => n > 0);
}

function createInitialDb() {
  return {
    songs: [],
    milestones: [],
    tasks: [],
    milestoneDrafts: [],
    adminTasks: [],
    milestonesLoaded: false,
    songAttrs: {},
    events: [],
    eventOperationPacks: {},
    eventAdvisorSecrets: {},
    _eventOpsMigrationMissing: false,
    venues: [],
    eventsInitialized: false,
    voiceLibrary: [],
    songDatabase: [],
    songDatabaseInitialized: false,
    dailyPlans: {},
    exercises: {},
    catalog: [],
    catalogFromDb: false,
    fetchedDiaryDates: {},
    fetchedSongMemoIds: {},
    fetchedEventMemoIds: {},
    songMemoLoadState: {},
    songMemoLoadError: {},
    allMemosLoaded: false,
    archiveMemosLoadState: 'idle',
    archiveMemosLoadError: '',
    archiveMemosHitLimit: false,
    memos: [],
    competitionRecords: [],
    advisorLockedCompEventIds: [],
    competitionSongs: [],
    competitionJudges: [],
    competitionNotes: [],
    competitionAttachments: [],
    postEventLinks: [],
    postAttachments: [],
    advisorMessages: [],
    internalMemos: {},
    absences: [],
    lecturerVisitRequests: [],
    members: [],
    _memberNameMap: null,
    _memberNameMapRef: null,
    _memberNameMapLen: 0,
    _songsMapRef: null,
    _songsMapLen: 0,
    _songsByIdMap: null,
    cohorts: computeDefaultCohortsForFiscalYear(),
    driveGasUrl: '',
    driveUploadConfig: null,
    instagramUrl: '',
    nightlyBatchStatus: null,
    adminTaskTemplatesCustom: null,
    adminTaskTemplatesAdvisorCustom: null,
    annualPlans: {},
    calendarSyncItems: [],
    googleSyncConfig: null,
    _lazyLoaded: { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false, eventOps: false },
    _lazyInFlight: { competition: null, postExtras: null, voiceCatalog: null, adminTaskTemplates: null, eventOps: null },
    _lazyRetryAfter: {},
    _lazyErrors: {}
  };
}

function createInitialUi() {
  return {
    tab: 'today',
    syncStatusIcon: '⚡',
    todaySubTab: 'plan',
    selectedPlanDate: '',
    otherPartsOpen: false,
    planDraft: null,
    exDraft: null,
    planDraftsByDate: {},
    exDraftsByDate: {},
    partPlanDrafts: {},
    diaryActualDrafts: {},
    diaryEventDrafts: {},
    diaryLoadedBase: {},
    advReplyDrafts: {},
    advIntDrafts: {},
    absDraft: null,
    advStudentDraft: null,
    recordTargets: [],
    recDraftRaw: '',
    recDraftSection: '',
    recDraftPart: '',
    recDraftTags: [],
    recDraftDriveUrl: '',
    recDraftScope: 'auto',
    recPracticeDate: '',
    recAutoSlotResolvedDate: '',
    recAutoSlotTarget: '',
    recOtherSongsOpen: false,
    recAdvOpen: false,
    recAiEventSuggestions: [],
    todayFold: {},
    adminTaskTab: '',
    adminTaskMemberFiltersOpen: false,
    adminTaskCatFilter: 'all',
    adminTaskEventFilter: 'all',
    adminTaskAssigneeFilter: 'all',
    adminTaskFyFilter: 'all',
    adminTaskVisibilityFilter: 'all',
    adminTaskPhaseFilter: 'all',
    hideKobunrenSeasonalPrompt: false,
    adminTaskKw: '',
    adminTaskPastOnlyDone: true,
    adminTaskHideSeasonal: false,
    adminTaskEventShowDone: true,
    openAdminTaskCommentIds: new Set(),
    openAdminTaskDoneSubIds: new Set(),
    dismissedParentDonePrompt: {},
    lastSavedMemos: [],
    isRecording: false,
    isStartingRec: false,
    isRecPaused: false,
    recLiveBytes: 0,
    mediaRecorder: null,
    recStream: null,
    recTimer: null,
    recSeconds: 0,
    recBlob: null,
    recUrl: '',
    recMime: '',
    recExt: 'webm',
    isSubmittingRec: false,
    recUploadedAudio: null,
    recDraftRowIds: {},
    pendingRecBackupMeta: null,
    pendingRecBackups: [],
    recBackupSessionId: '',
    recLastBackupStatus: 'none',
    recBackupChecked: false,
    playingMemoId: '',
    diaryFullEditOpen: false,
    songPartEditOpen: false,
    repFilterDrawerOpen: false,
    voicesPerspective: 'all',
    voicesEventId: '',
    voicesEventFilter: '',
    voicesSongFilter: '',
    recEventTag: '',
    recEventScope: 'all',
    recLinkedEventId: '',
    recIsDedicatedEventMemo: false,
    recVenueId: '',
    recPendingFiles: [],
    venueSearch: '',
    venueTypeFilter: '',
    selectedVenueId: '',
    diarySubTab: 'diary',
    diaryDate: '',
    searchQuery: '',
    searchSongId: '',
    searchEventId: '',
    searchPart: '',
    searchOnlyMedia: false,
    searchShowCleared: true,
    selectedEventId: '',
    showPastEvents: false,
    selectedSongId: '',
    songListScope: 'active',
    songSortMode: 'suite',
    songIssueFilter: 'all_view',
    songIssueSort: 'measure',
    songIssueStatus: 'all',
    editingEventId: '',
    evDraft: null,
    createExerciseSubTab: 'edit',
    createPartTarget: 'ソプラノ',
    absenceFilter: 'upcoming',
    advisorFilter: 'all',
    libCategory: 'all',
    libMediaType: 'all',
    libOnlyPinned: false,
    libQuery: '',
    libSelectedTags: [],
    libTagPaletteOpen: false,
    playingLibId: '',
    playingSongRefKey: '',
    rosterCohortFilter: 'all',
    rosterStatusFilter: 'active',
    repVisibleLimit: 48,
    voicesVisibleLimit: 40,
    libVisibleLimit: 40,
    archiveSearchVisibleLimit: 50,
    absenceVisibleLimit: 50,
    advBoxVisibleLimit: 50,
    adminTaskVisibleLimit: 50,
    stageHistoryOpenFys: null,
    lastSyncAt: 0,
    lastFullSyncAt: 0,
    lastLocalWriteAt: 0,
    _repCacheWarned: false,
    realtimeChannel: null,
    realtimeDebounceTimer: null,
    pendingBackgroundRender: false,
    _lastSidebarSig: '',
    deskOpenGroupId: null,
    _lastDeskNavTab: '',
    drawerOpenGroupId: null,
    repQuery: '',
    repUsage: 'all',
    repVoicing: 'all',
    repAccomp: 'all',
    repSuite: '',
    repComposer: '',
    repOnlySheet: false,
    repOnlyPracticeAudio: false,
    repOnlyRefAudio: false,
    repSort: 'default',
    playingRepId: '',
    drawerOpenGroup: '',
    annualPlanFiscalYear: null,
    annualPlanDrafts: {},
    annualPlanDirtyMap: {},
    _tutorialAutoChecked: false,
    _openPageTutorialTab: '',
    beforeModalClose: null,
    onModalClose: null,
    modalToken: 0,
    modalStack: [],
    modalLockClose: false,
    _modalAutoDirty: false,
    _modalDirtyCheckFn: null,
    modalLastFocusedEl: null
  };
}

const db = createInitialDb();
const ui = createInitialUi();

let _loadAllSeq = 0;

/**
 * localStorage / sessionStorage への安全な読み書きラッパー（プライベートモード・容量上限耐性）
 */
function safeStorageGet(storageType, key, fallback = null) {
  try {
    const st = storageType === 'session' ? window.sessionStorage : window.localStorage;
    if (!st) return fallback;
    const v = st.getItem(key);
    return v === null ? fallback : v;
  } catch (_) {
    return fallback;
  }
}
function safeStorageSet(storageType, key, value) {
  try {
    const st = storageType === 'session' ? window.sessionStorage : window.localStorage;
    if (!st) return false;
    st.setItem(key, String(value));
    return true;
  } catch (_) {
    return false;
  }
}
function safeStorageRemove(storageType, key) {
  try {
    const st = storageType === 'session' ? window.sessionStorage : window.localStorage;
    if (!st) return false;
    st.removeItem(key);
    return true;
  } catch (_) {
    return false;
  }
}
if (typeof window !== 'undefined') {
  window.safeStorageGet = safeStorageGet;
  window.safeStorageSet = safeStorageSet;
  window.safeStorageRemove = safeStorageRemove;
}

/**
 * ログアウト・アカウント切替時に前ユーザーの編集ドラフトや録音状態をファクトリ基準で完全リセットする
 */
function resetSessionState() {
  _loadAllSeq++;
  if (typeof _loadedExtraPlanWindows !== 'undefined' && _loadedExtraPlanWindows?.clear) {
    _loadedExtraPlanWindows.clear();
  }
  try {
    const printRoot = typeof document !== 'undefined' ? document.getElementById('annual-plan-print-root') : null;
    if (printRoot) printRoot.innerHTML = '';
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const rm = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && (k.startsWith('choirlog_adv_draft_') || k.startsWith('choirlog_abs_draft') || k.startsWith('choirlog_adv_box_'))) {
          rm.push(k);
        }
      }
      rm.forEach(k => window.sessionStorage.removeItem(k));
    }
  } catch (_) {}
  if (typeof teardownRealtimeSync === 'function') teardownRealtimeSync();
  if (typeof window !== 'undefined' && typeof window.resetAccountingState === 'function') window.resetAccountingState();
  if (typeof window !== 'undefined' && typeof window.resetAdvisorDocsState === 'function') window.resetAdvisorDocsState();
  if (typeof window !== 'undefined' && window._todayNowSlotTicker) {
    clearInterval(window._todayNowSlotTicker);
    window._todayNowSlotTicker = null;
  }
  if (typeof window !== 'undefined') {
    delete window.__ADV_DOC_PREFILL__;
    if (typeof window.clearAllPendingRecordingBackups === 'function') {
      window.clearAllPendingRecordingBackups();
    }
  }
  clearInterval(ui.recTimer);
  ui.recTimer = null;
  if (ui.mediaRecorder) {
    try {
      ui.mediaRecorder.ondataavailable = null;
      ui.mediaRecorder.onerror = null;
      ui.mediaRecorder.onstop = null;
      if (ui.mediaRecorder.state !== 'inactive') ui.mediaRecorder.stop();
    } catch (_) {}
    ui.mediaRecorder = null;
  }
  if (ui.recStream) {
    try { ui.recStream.getTracks().forEach(t => t.stop()); } catch (_) {}
    ui.recStream = null;
  }
  if (ui.recUrl) {
    try { URL.revokeObjectURL(ui.recUrl); } catch (_) {}
  }

  const preservedCohorts = Array.isArray(db.cohorts) && db.cohorts.length ? [...db.cohorts] : computeDefaultCohortsForFiscalYear();
  const freshDb = createInitialDb();
  freshDb.cohorts = preservedCohorts;
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, freshDb);

  const freshUi = createInitialUi();
  for (const k of Object.keys(ui)) delete ui[k];
  Object.assign(ui, freshUi);

  if (typeof window !== 'undefined' && typeof window.updateFloatingRecBar === 'function') {
    window.updateFloatingRecBar();
  }
  if (typeof teardownNotificationsState === 'function') teardownNotificationsState();
  if (typeof resetMuseSessionState === 'function') resetMuseSessionState();
  if (typeof clearSignedScheduleUrlCache === 'function') clearSignedScheduleUrlCache();
  try { sessionStorage.removeItem('choirlog_ev_draft_v1'); } catch (_) {}
  if (typeof resetTasksSessionState === 'function') resetTasksSessionState();
  if (typeof resetAnnualPlanSessionState === 'function') resetAnnualPlanSessionState();
}

// ----------------------------------------------------------------------------
// 3. Supabase 接続・データ一括ロード・共通メタ保存
// ----------------------------------------------------------------------------

function isAllowedSupabaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) return true;
    return false;
  } catch (_) {
    return false;
  }
}
if (typeof window !== 'undefined') {
  window.isAllowedSupabaseUrl = isAllowedSupabaseUrl;
}

/**
 * 保存済みのSupabase接続先を取得する（未設定・不正値の場合はデフォルト接続先にフォールバック）
 */
function getStoredConfig() {
  try {
    const savedUrl = (localStorage.getItem(CFG_URL_KEY) || '').trim();
    const savedKey = (localStorage.getItem(CFG_ANON_KEY) || '').trim();
    const url = isAllowedSupabaseUrl(savedUrl) ? savedUrl : DEFAULT_SUPABASE_URL;
    const key = savedKey || DEFAULT_SUPABASE_KEY;
    return { url, key };
  } catch (_) {
    return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
  }
}

function isCustomSupabaseConfigActive() {
  try {
    const savedUrl = (localStorage.getItem(CFG_URL_KEY) || '').trim();
    const savedKey = (localStorage.getItem(CFG_ANON_KEY) || '').trim();
    const hasCustomUrl = Boolean(savedUrl && savedUrl !== DEFAULT_SUPABASE_URL);
    const hasCustomKey = Boolean(savedKey && savedKey !== DEFAULT_SUPABASE_KEY);
    return hasCustomUrl || hasCustomKey;
  } catch (_) {
    return false;
  }
}

/**
 * Supabase接続先をローカルストレージへ保存する
 */
function saveStoredConfig(url, key) {
  try {
    const cleanUrl = String(url || '').trim();
    const cleanKey = String(key || '').trim();
    if (cleanUrl) localStorage.setItem(CFG_URL_KEY, cleanUrl);
    else localStorage.removeItem(CFG_URL_KEY);
    if (cleanKey) localStorage.setItem(CFG_ANON_KEY, cleanKey);
    else localStorage.removeItem(CFG_ANON_KEY);
    return true;
  } catch (err) {
    console.warn('[ChoirLog] saveStoredConfig failed', err);
    if (typeof showToast === 'function') {
      showToast('接続先設定を端末へ保存できませんでした（プライベートモード・容量上限を確認してください）', 'warn');
    }
    return false;
  }
}

/**
 * Supabaseクライアントを初期化する
 */
function initSupabaseClient() {
  const cfg = getStoredConfig();
  if (!cfg.url || !cfg.key) {
    sb = null;
    return null;
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    showToast('Supabase SDK の読み込みに失敗しました', 'error');
    sb = null;
    return null;
  }
  try {
    sb = window.supabase.createClient(cfg.url, cfg.key);
    return sb;
  } catch (err) {
    console.error('[ChoirLog Supabase init error]', err);
    sb = null;
    return null;
  }
}

// ----------------------------------------------------------------------------
// 3.5 正規化テーブル <-> アプリ内オブジェクト変換ヘルパー
// ----------------------------------------------------------------------------
const EVENT_TYPE_META = {
  competition: {
    id: 'competition',
    icon: '🏆',
    label: 'コンクール（順位・点数・講評あり）',
    shortLabel: 'コンクール',
    recordTitle: '🏆 大会記録・アーカイブ',
    noteLabel: '大会記録',
    badgeCls: 'bg-amber-50 border-amber-300 text-amber-900',
    hasRanking: true,
    hasJudges: true,
    hasJudgeScores: true
  },
  festival: {
    id: 'festival',
    icon: '🎶',
    label: '合唱祭・講評会（順位なし・講評あり）',
    shortLabel: '合唱祭',
    recordTitle: '🎶 合唱祭・本番記録',
    noteLabel: '本番記録',
    badgeCls: 'bg-violet-50 border-violet-300 text-violet-900',
    hasRanking: false,
    hasJudges: true,
    hasJudgeScores: false
  },
  concert: {
    id: 'concert',
    icon: '🎤',
    label: '定期演奏会・コンサート（順位・講評なし）',
    shortLabel: '演奏会',
    recordTitle: '🎤 演奏会・本番記録',
    noteLabel: '本番記録',
    badgeCls: 'bg-indigo-50 border-indigo-200 text-indigo-900',
    hasRanking: false,
    hasJudges: false,
    hasJudgeScores: false
  },
  meeting: {
    id: 'meeting',
    icon: '👥',
    label: '一部部員の予定（会議・説明会・本番連動可）',
    shortLabel: '一部部員',
    recordTitle: '👥 一部部員の予定メモ',
    noteLabel: '記録',
    badgeCls: 'bg-violet-100 border-violet-300 text-violet-900',
    hasRanking: false,
    hasJudges: false,
    hasJudgeScores: false,
    isRelatedSchedule: true
  }
};

function inferEventTypeFromName(name, seriesKey = '') {
  const src = `${String(name || '')} ${String(seriesKey || '')}`;
  if (/(生徒委員|会議|打合せ|打ち合わせ|説明会|抽選会|代表者会|運営委)/.test(src)) return 'meeting';
  if (/(コンクール|コンテスト|高文連|県高等学校合唱祭|高等学校合唱祭|高総文祭|派遣選考|Nコン|アンサンブル|大会|予選|本選)/i.test(src)) return 'competition';
  if (/(合唱祭|フェスティバル|フェス|講評|音楽祭|交流会)/i.test(src)) return 'festival';
  return 'concert';
}

function computeEventDateOffsetDays(parentDateISO, childDateISO) {
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(parentDateISO || '').slice(0, 10));
  const c = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(childDateISO || '').slice(0, 10));
  if (!p || !c) return null;
  const pMs = Date.UTC(Number(p[1]), Number(p[2]) - 1, Number(p[3]));
  const cMs = Date.UTC(Number(c[1]), Number(c[2]) - 1, Number(c[3]));
  const diff = Math.round((cMs - pMs) / 86400000);
  return Number.isFinite(diff) ? diff : null;
}

function shiftEventDateISO(baseDateISO, offsetDays) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(baseDateISO || '').slice(0, 10));
  if (!m) return '';
  const n = Number(offsetDays);
  if (!Number.isFinite(n)) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Math.trunc(n)));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

function formatParentEventOffsetLabel(offsetDays) {
  if (offsetDays === null || offsetDays === undefined || offsetDays === '') return '連動';
  const n = Number(offsetDays);
  if (!Number.isFinite(n)) return '連動';
  const intN = Math.trunc(n);
  if (intN === 0) return '当日';
  if (intN < 0) return `${Math.abs(intN)}日前`;
  return `${intN}日後`;
}

function resolveEventType(ev) {
  const explicit = String(ev?.eventType || ev?.event_type || '').trim();
  if (EVENT_TYPE_META[explicit]) return explicit;
  return inferEventTypeFromName(ev?.name, ev?.seriesKey || ev?.series_key);
}

function getEventTypeMeta(typeOrEvent) {
  const key = typeof typeOrEvent === 'string'
    ? (EVENT_TYPE_META[typeOrEvent] ? typeOrEvent : 'concert')
    : resolveEventType(typeOrEvent);
  return EVENT_TYPE_META[key] || EVENT_TYPE_META.concert;
}

function isPartialMemberEvent(ev) {
  if (!ev) return false;
  return resolveEventType(ev) === 'meeting';
}
if (typeof window !== 'undefined') window.isPartialMemberEvent = isPartialMemberEvent;

function mapEventRowToApp(r) {
  return {
    id: String(r.id),
    name: String(r.name || ''),
    date: String(r.date || '').slice(0, 10),
    venue: String(r.venue || ''),
    venueId: String(r.venue_id || ''),
    note: String(r.note || ''),
    stages: Array.isArray(r.stages) ? r.stages : [],
    songIds: Array.isArray(r.song_ids) ? r.song_ids : [],
    result: String(r.result || ''),
    conductor: String(r.conductor || ''),
    accompanist: String(r.accompanist || ''),
    recordingUrl: String(r.recording_url || ''),
    reflection: String(r.reflection || ''),
    manualSongs: Array.isArray(r.manual_songs) ? r.manual_songs : [],
    scheduleFiles: Array.isArray(r.schedule_files) ? r.schedule_files : [],
    scheduleUrl: String(r.schedule_url || ''),
    daySchedule: (r.day_schedule && typeof r.day_schedule === 'object' && !Array.isArray(r.day_schedule)) ? r.day_schedule : {},
    seriesKey: String(r.series_key || ''),
    eventType: EVENT_TYPE_META[String(r.event_type || '')] ? String(r.event_type) : '',
    parentEventId: String(r.parent_event_id || '').trim(),
    parentOffsetDays: (r.parent_offset_days !== null && r.parent_offset_days !== undefined && r.parent_offset_days !== '' && Number.isFinite(Number(r.parent_offset_days)))
      ? Math.trunc(Number(r.parent_offset_days))
      : null,
    updatedAt: String(r.updated_at || '')
  };
}

function mapEventAppToRow(ev, nowIso) {
  const resolvedType = EVENT_TYPE_META[String(ev.eventType || '')]
    ? String(ev.eventType)
    : inferEventTypeFromName(ev.name, ev.seriesKey);
  const rawParentId = String(ev.parentEventId ?? ev.parent_event_id ?? '').trim();
  const safeParentId = (rawParentId && rawParentId !== String(ev.id || '')) ? rawParentId : null;
  const rawOffset = ev.parentOffsetDays ?? ev.parent_offset_days;
  const safeOffset = (safeParentId && rawOffset !== null && rawOffset !== undefined && rawOffset !== '' && Number.isFinite(Number(rawOffset)))
    ? Math.trunc(Number(rawOffset))
    : null;
  const row = {
    id: String(ev.id || genId('ev')),
    name: String(ev.name || ''),
    date: String(ev.date || getTodayISO()).slice(0, 10),
    venue: String(ev.venue || ''),
    venue_id: String(ev.venueId || '').trim() || null,
    note: String(ev.note || ''),
    stages: Array.isArray(ev.stages) ? ev.stages : [],
    song_ids: Array.isArray(ev.songIds) ? ev.songIds : [],
    result: String(ev.result || ''),
    conductor: String(ev.conductor || ''),
    accompanist: String(ev.accompanist || ''),
    recording_url: String(ev.recordingUrl || ''),
    reflection: String(ev.reflection || ''),
    manual_songs: Array.isArray(ev.manualSongs) ? ev.manualSongs : [],
    schedule_files: Array.isArray(ev.scheduleFiles) ? ev.scheduleFiles : [],
    schedule_url: String(ev.scheduleUrl || ''),
    series_key: String(ev.seriesKey || '').trim() || null,
    event_type: resolvedType,
    parent_event_id: safeParentId,
    parent_offset_days: safeOffset,
    updated_at: nowIso
  };
  if (ev.daySchedule && typeof ev.daySchedule === 'object' && !Array.isArray(ev.daySchedule) && Object.keys(ev.daySchedule).length > 0) {
    row.day_schedule = ev.daySchedule;
  }
  return row;
}

// ----------------------------------------------------------------------------
// 3.6 大会記録・つぶやき添付ファイル（非公開Storage・署名付きURL）＆本番リンクヘルパー
// ----------------------------------------------------------------------------
const COMP_ATTACHMENT_BUCKET = 'competition-attachments';
const COMP_ATTACHMENT_MAX_FILES = 5;
const COMP_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;
const COMP_ATTACHMENT_ALLOWED_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function validatePrivateAttachmentFile(file) {
  if (!file) return 'ファイルが選択されていません';
  if (file.size > COMP_ATTACHMENT_MAX_BYTES) {
    return `「${file.name || 'ファイル'}」は15MBを超えています（上限15MB）`;
  }
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  const okMime = COMP_ATTACHMENT_ALLOWED_MIMES.includes(mime);
  const okExt = /\.(pdf|jpe?g|png|webp)$/.test(name);
  if (!okMime && !okExt) {
    return `「${file.name || 'ファイル'}」は対応形式（PDF / JPEG / PNG / WebP）ではありません`;
  }
  return '';
}

function resolveAttachmentMime(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (COMP_ATTACHMENT_ALLOWED_MIMES.includes(mime)) return mime;
  const name = String(file?.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function resolveAttachmentExt(file, mime) {
  const m = String(file?.name || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  if (m) {
    const ext = m[1].toLowerCase();
    if (['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) return ext === 'jpeg' ? 'jpg' : ext;
  }
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

async function uploadPrivateAttachmentToStorage(storagePath, file) {
  if (!sb) throw new Error('データベース未接続です');
  const errMsg = validatePrivateAttachmentFile(file);
  if (errMsg) throw new Error(errMsg);
  const mime = resolveAttachmentMime(file);
  const { error } = await sb.storage.from(COMP_ATTACHMENT_BUCKET).upload(storagePath, file, {
    contentType: mime,
    upsert: false
  });
  if (error) throw new Error(`ファイル送信失敗: ${error.message}`);
  return {
    storage_bucket: COMP_ATTACHMENT_BUCKET,
    storage_path: storagePath,
    file_name: String(file.name || 'attachment').slice(0, 180),
    mime_type: mime,
    file_size: Number(file.size) || 0
  };
}

function openSignedPdfModal(url, title = 'PDF資料') {
  const safeUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(url) : String(url || '');
  if (!safeUrl) {
    showToast('有効なPDF URLを取得できませんでした', 'error');
    return;
  }
  openModal(`
    <div class="space-y-3 flex flex-col">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-extrabold text-slate-900 truncate">📄 ${esc(title || 'PDF資料')}</h3>
        <div class="flex items-center gap-1.5 shrink-0">
          <a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-extrabold whitespace-nowrap">別タブで開く ↗</a>
          <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center">×</button>
        </div>
      </div>
      <div class="rounded-2xl bg-slate-100 border border-slate-200 overflow-hidden" style="height:calc(var(--vvh, 100dvh) - 11rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));min-height:260px;">
        <iframe src="${esc(safeUrl)}" title="${esc(title || 'PDF資料')}" class="w-full h-full border-0 bg-white"></iframe>
      </div>
      <p class="text-[10px] text-slate-500 text-center leading-snug">※ iPhone等で表示されない場合は右上の「別タブで開く ↗」をタップしてください</p>
      <button type="button" data-close-modal="1" class="w-full min-h-[44px] py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
    </div>
  `, null, { wide: true, mobileFull: true, dirtyGuard: false });
}

async function openPrivateAttachmentViewer(att) {
  if (!sb || !att?.storage_path) return;
  try {
    const bucket = att.storage_bucket || COMP_ATTACHMENT_BUCKET;
    const { data, error } = await sb.storage.from(bucket).createSignedUrl(att.storage_path, 120);
    if (error || !data?.signedUrl) {
      showToast(`ファイルを表示できません: ${error?.message || '権限またはURL生成エラー'}`, 'error');
      return;
    }
    const url = data.signedUrl;
    const isPdf = String(att.mime_type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(att.file_name || '');
    if (isPdf) {
      openSignedPdfModal(url, att.file_name || '添付PDF');
      return;
    }
    openModal(`
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-900 truncate">🖼️ ${esc(att.file_name || '添付画像')}</h3>
          <div class="flex items-center gap-1.5 shrink-0">
            <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-extrabold inline-flex items-center">別タブで開く ↗</a>
            <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center">×</button>
          </div>
        </div>
        <div class="relative overflow-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center min-h-[160px]" style="max-height:calc(var(--vvh, 100dvh) - 11rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));">
          <div id="priv-img-loading" role="status" class="p-6 text-xs font-bold text-slate-600">画像を読み込み中…</div>
          <div id="priv-img-error" role="alert" class="hidden p-6 text-center space-y-2">
            <p class="text-xs font-extrabold text-rose-700">画像を読み込めませんでした</p>
            <p class="text-[11px] text-slate-600">通信状況を確認するか、「別タブで開く ↗」をお試しください。</p>
          </div>
          <img id="priv-img-el" src="${esc(url)}" alt="${esc(att.file_name || '添付画像')}" class="max-w-full h-auto hidden">
        </div>
        <button type="button" data-close-modal="1" class="w-full min-h-[44px] py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    `, body => {
      const img = body.querySelector('#priv-img-el');
      const loading = body.querySelector('#priv-img-loading');
      const errBox = body.querySelector('#priv-img-error');
      if (!img) return;
      img.addEventListener('load', () => {
        loading?.classList.add('hidden');
        errBox?.classList.add('hidden');
        img.classList.remove('hidden');
      });
      img.addEventListener('error', () => {
        loading?.classList.add('hidden');
        img.classList.add('hidden');
        errBox?.classList.remove('hidden');
      });
    }, { wide: true, mobileFull: true, dirtyGuard: false });
  } catch (err) {
    showToast(`ファイル表示エラー: ${err?.message || err}`, 'error');
  }
}

function getMemoLinkedEventIds(m) {
  if (!m || !m.id) return [];
  const ids = new Set();
  (db.postEventLinks || []).forEach(l => {
    if (l && l.memo_id === m.id && l.event_id) ids.add(String(l.event_id));
  });
  if (m.event_id) ids.add(String(m.event_id));
  return [...ids];
}

function getMemoAttachments(memoId) {
  if (!memoId) return [];
  return (db.postAttachments || []).filter(a => a && a.memo_id === memoId);
}

function canLinkMemoToEvent(m) {
  if (!m || !profile?.is_approved) return false;
  if (m.scope === 'advisor_only') return isAdvisor();
  if (m.scope === 'personal') return Boolean((m.author_id && currentUser?.id && m.author_id === currentUser.id) || isAdvisor());
  return Boolean((m.author_id && currentUser?.id && m.author_id === currentUser.id) || isAdvisor() || canManageAdminTasks());
}

function extractGoogleDriveFileId(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  const m = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/)
    || u.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
  return m ? m[1] : '';
}

function getScheduleImagePreviewUrl(file, width = 1200) {
  if (!file) return '';
  const id = String(file.driveFileId || '').trim() || extractGoogleDriveFileId(file.url);
  if (id) return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`;
  return String(file.thumbnailUrl || file.url || '').trim();
}

function isDriveUploadConfigured() {
  if (db.driveUploadConfig && typeof db.driveUploadConfig === 'object') {
    if (Boolean(db.driveUploadConfig.enabled)) return true;
  }
  const legacyUrl = String(db.driveGasUrl || '').trim();
  return Boolean(legacyUrl && !legacyUrl.includes('placeholder'));
}

const DRIVE_ALLOWED_UPLOAD_CATEGORIES = new Set([
  'recording',
  'schedule',
  'accounting_receipt',
  'accounting_pdf',
  'advisor_doc_pdf'
]);

const CHOIR_HTML2CANVAS_URL = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
const CHOIR_HTML2CANVAS_SRI = 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H';
const CHOIR_JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
const CHOIR_JSPDF_SRI = 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk';
let _choirPdfLibsPromise = null;

function parseAccountingReceiptRef(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return { isDrive: false, storagePath: '', isPdf: false, fileId: '', kind: '', name: '', viewUrl: '', thumbnailUrl: '' };
  if (s.startsWith('drive:')) {
    const rest = s.slice(6);
    const parts = rest.split('|');
    const fileId = String(parts[0] || '').replace(/[^A-Za-z0-9_-]/g, '');
    const kind = String(parts[1] || 'img').toLowerCase() === 'pdf' ? 'pdf' : 'img';
    const name = parts.slice(2).join('|').trim();
    const viewUrl = fileId ? `https://drive.google.com/file/d/${fileId}/view?usp=drivesdk` : '';
    const thumbnailUrl = fileId && kind === 'img' ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600` : '';
    return { isDrive: true, storagePath: s, isPdf: kind === 'pdf', fileId, kind, name, viewUrl, thumbnailUrl };
  }
  if (/^https:\/\/drive\.google\.com\//i.test(s)) {
    const m = s.match(/\/d\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
    const fileId = m ? m[1] : '';
    const isPdf = /\.pdf(\?|$)/i.test(s);
    return {
      isDrive: true,
      storagePath: s,
      isPdf,
      fileId,
      kind: isPdf ? 'pdf' : 'img',
      name: '',
      viewUrl: s,
      thumbnailUrl: fileId && !isPdf ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600` : ''
    };
  }
  return {
    isDrive: false,
    storagePath: s,
    isPdf: /\.pdf($|\?)/i.test(s),
    fileId: '',
    kind: /\.pdf($|\?)/i.test(s) ? 'pdf' : 'img',
    name: '',
    viewUrl: '',
    thumbnailUrl: ''
  };
}

function loadChoirExternalScriptOnce(src, checkReady, integrity = '') {
  return new Promise((resolve, reject) => {
    if (checkReady()) { resolve(); return; }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1' && checkReady()) { resolve(); return; }
      existing.addEventListener('load', () => checkReady() ? resolve() : reject(new Error('PDF生成ライブラリの初期化に失敗しました')), { once: true });
      existing.addEventListener('error', () => reject(new Error('PDF生成ライブラリを読み込めませんでした')), { once: true });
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
      script.dataset.loaded = '1';
      if (checkReady()) resolve();
      else reject(new Error('PDF生成ライブラリの初期化に失敗しました'));
    };
    script.onerror = () => reject(new Error('PDF生成ライブラリを読み込めませんでした（通信環境を確認してください）'));
    document.head.appendChild(script);
  });
}

function loadChoirPdfLibsOnce() {
  const getLibs = () => {
    const h2c = typeof window.html2canvas === 'function' ? window.html2canvas : null;
    const JsPDFCtor = (window.jspdf && typeof window.jspdf.jsPDF === 'function')
      ? window.jspdf.jsPDF
      : (typeof window.jsPDF === 'function' ? window.jsPDF : null);
    return (h2c && JsPDFCtor) ? { html2canvas: h2c, jsPDF: JsPDFCtor } : null;
  };
  const ready = getLibs();
  if (ready) return Promise.resolve(ready);
  if (_choirPdfLibsPromise) return _choirPdfLibsPromise;
  _choirPdfLibsPromise = Promise.all([
    loadChoirExternalScriptOnce(CHOIR_HTML2CANVAS_URL, () => typeof window.html2canvas === 'function', CHOIR_HTML2CANVAS_SRI),
    loadChoirExternalScriptOnce(CHOIR_JSPDF_URL, () => Boolean((window.jspdf && typeof window.jspdf.jsPDF === 'function') || typeof window.jsPDF === 'function'), CHOIR_JSPDF_SRI)
  ]).then(() => {
    const libs = getLibs();
    if (!libs) {
      _choirPdfLibsPromise = null;
      throw new Error('PDF生成ライブラリの初期化に失敗しました');
    }
    return libs;
  }).catch(err => {
    _choirPdfLibsPromise = null;
    throw err;
  });
  return _choirPdfLibsPromise;
}

async function renderHtmlToPdfBlob(htmlOrPages, options = {}) {
  const rawList = Array.isArray(htmlOrPages) ? htmlOrPages : [htmlOrPages];
  const defaultFitSingle = options.fitSinglePage !== false;
  const pages = rawList
    .map(item => {
      if (item && typeof item === 'object') {
        const html = String(item.html || '');
        const fitSinglePage = typeof item.fitSinglePage === 'boolean' ? item.fitSinglePage : defaultFitSingle;
        return html ? { html, fitSinglePage } : null;
      }
      const html = String(item || '');
      return html ? { html, fitSinglePage: defaultFitSingle } : null;
    })
    .filter(Boolean);
  if (!pages.length) throw new Error('PDF出力対象のHTMLが空です');
  const pageWidthPx = Number(options.pageWidthPx) || 794;
  const A4_W_MM = 210;
  const A4_H_MM = 297;
  const A4_H_PX = 1123;
  const marginMm = Math.max(0, Math.min(25, Number(options.marginMm) || 0));
  const usableW = A4_W_MM - marginMm * 2;
  const usableH = A4_H_MM - marginMm * 2;
  const scale = Number(options.scale) || 2;
  const quality = Number(options.quality) || 0.94;

  const { html2canvas, jsPDF } = await loadChoirPdfLibsOnce();
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([document.fonts.ready.catch(() => {}), new Promise(r => setTimeout(r, 1200))]);
  }

  let stageOuter = null;
  try {
    stageOuter = document.createElement('div');
    stageOuter.setAttribute('data-choir-pdf-stage', '1');
    stageOuter.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
    const stageWrap = document.createElement('div');
    stageWrap.style.cssText = `width:${pageWidthPx}px;margin:0;padding:0;background:#ffffff;color:#111827;font-family:"MS PGothic","Yu Gothic","Hiragino Kaku Gothic ProN",sans-serif;`;
    stageOuter.appendChild(stageWrap);
    document.body.appendChild(stageOuter);

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    let hasAddedAnyPage = false;

    for (let i = 0; i < pages.length; i++) {
      const pageEntry = pages[i];
      stageWrap.innerHTML = pageEntry.html;
      const pageEl = stageWrap.firstElementChild || stageWrap;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const measuredH = Math.max(A4_H_PX, Math.ceil(pageEl.scrollHeight || pageEl.getBoundingClientRect().height || A4_H_PX));
      const captureH = pageEntry.fitSinglePage ? Math.max(measuredH, Math.ceil(stageWrap.scrollHeight || 0)) : Math.max(A4_H_PX, measuredH, Math.ceil(stageWrap.scrollHeight || 0));

      const canvas = await html2canvas(stageWrap, {
        scale,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: pageWidthPx,
        height: captureH,
        windowWidth: pageWidthPx,
        windowHeight: captureH,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        onclone: clonedDoc => {
          clonedDoc.documentElement.style.cssText = `margin:0!important;padding:0!important;width:${pageWidthPx}px!important;min-width:${pageWidthPx}px!important;overflow:visible!important;background:#ffffff!important;`;
          clonedDoc.body.style.cssText = `margin:0!important;padding:0!important;width:${pageWidthPx}px!important;min-width:${pageWidthPx}px!important;overflow:visible!important;background:#ffffff!important;position:relative!important;`;
          Array.from(clonedDoc.body.children).forEach(ch => {
            if (!ch.hasAttribute('data-choir-pdf-stage')) ch.style.display = 'none';
          });
          const clonedStage = clonedDoc.body.querySelector('[data-choir-pdf-stage]');
          if (clonedStage) {
            clonedStage.style.cssText = `position:static!important;left:0!important;top:0!important;margin:0!important;padding:0!important;width:${pageWidthPx}px!important;opacity:1!important;visibility:visible!important;background:#ffffff!important;transform:none!important;`;
          }
        }
      });

      const fullDrawH = (canvas.height * usableW) / canvas.width;
      if (pageEntry.fitSinglePage || fullDrawH <= usableH) {
        if (hasAddedAnyPage) pdf.addPage('a4', 'portrait');
        hasAddedAnyPage = true;
        let drawW = usableW;
        let drawH = fullDrawH;
        let offsetX = marginMm;
        if (drawH > usableH) {
          const ratio = usableH / drawH;
          drawH = usableH;
          drawW *= ratio;
          offsetX = marginMm + (usableW - drawW) / 2;
        }
        const imgData = canvas.toDataURL('image/jpeg', quality);
        pdf.addImage(imgData, 'JPEG', offsetX, marginMm, drawW, drawH, undefined, 'FAST');
      } else {
        const sliceHeightPx = Math.max(1, Math.floor((canvas.width * usableH) / usableW));
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        const ctx = sliceCanvas.getContext('2d');
        for (let sy = 0; sy < canvas.height; sy += sliceHeightPx) {
          const sh = Math.min(sliceHeightPx, canvas.height - sy);
          sliceCanvas.height = sh;
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, sh);
            ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
          }
          if (hasAddedAnyPage) pdf.addPage('a4', 'portrait');
          hasAddedAnyPage = true;
          const sliceDrawH = (sh * usableW) / canvas.width;
          const imgData = sliceCanvas.toDataURL('image/jpeg', quality);
          pdf.addImage(imgData, 'JPEG', marginMm, marginMm, usableW, sliceDrawH, undefined, 'FAST');
        }
      }
    }
    return pdf.output('blob');
  } finally {
    if (stageOuter) stageOuter.remove();
  }
}

async function savePrintableHtmlPdfToDrive({
  html = '',
  pages = null,
  fileName = `document_${Date.now()}.pdf`,
  category = 'accounting_pdf',
  subFolder = '',
  fitSinglePage = true,
  marginMm = 0
} = {}) {
  if (!isDriveUploadConfigured()) {
    throw new Error('Googleドライブ連携（GAS URL）が未設定です。顧問アカウントの「📁 Drive保存先設定」から設定してください。');
  }
  const safeName = String(fileName || 'document.pdf').replace(/[\\/:*?"<>|]+/g, '_').replace(/\.pdf$/i, '') + '.pdf';
  const blob = await renderHtmlToPdfBlob(pages || html, { fitSinglePage, marginMm });
  return uploadMediaViaDriveEdge({
    blob,
    fileName: safeName,
    mimeType: 'application/pdf',
    category,
    subFolder
  });
}

async function uploadMediaViaDriveEdge({
  blob,
  fileName,
  mimeType = 'application/octet-stream',
  category = 'recording',
  subFolder = '',
  eventId = '',
  eventName = ''
}) {
  if (!sb) throw new Error('データベース未接続です');
  if (!blob) throw new Error('アップロード対象のファイルがありません');

  const { data: sessData } = await sb.auth.getSession();
  const accessToken = sessData?.session?.access_token || '';
  if (!accessToken) {
    throw new Error('ログインセッションが確認できません。再ログインしてから再度お試しください');
  }

  const cfg = getStoredConfig();
  const endpoint = `${String(cfg.url || '').replace(/\/+$/, '')}/functions/v1/drive-upload`;
  const safeName = String(fileName || `choir_${Date.now()}`).trim();
  const fileObj = (typeof File !== 'undefined' && blob instanceof File)
    ? blob
    : new Blob([blob], { type: mimeType || blob.type || 'application/octet-stream' });

  const rawCat = String(category ?? '').trim();
  if (rawCat && !DRIVE_ALLOWED_UPLOAD_CATEGORIES.has(rawCat)) {
    throw new Error('不正なアップロードカテゴリです');
  }
  const resolvedCategory = rawCat || 'recording';

  const form = new FormData();
  form.append('file', fileObj, safeName);
  form.append('category', resolvedCategory);
  form.append('fileName', safeName);
  form.append('mimeType', mimeType || blob.type || 'application/octet-stream');
  if (subFolder) form.append('subFolder', String(subFolder).trim());
  if (eventId) form.append('eventId', String(eventId));
  if (eventName) form.append('eventName', String(eventName));

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 55000) : null;
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: cfg.key
      },
      body: form,
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Googleドライブ送信がタイムアウトしました（電波の良い場所で再送してください）');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text || '{}');
  } catch (_) {
    throw new Error(`Googleドライブ連携サーバー応答エラー (HTTP ${res.status})`);
  }

  if (!res.ok || !json.ok || !json.fileUrl) {
    throw new Error(json.error || `Googleドライブ保存失敗 (HTTP ${res.status})`);
  }
  return json;
}

async function uploadEventScheduleFile(eventId, file, eventName = '') {
  if (!sb) throw new Error('データベース未接続です');
  if (!file) throw new Error('ファイルが選択されていません');
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) throw new Error('ファイルサイズは10MB以下にしてください');
  const origName = String(file.name || 'schedule').trim();
  const mime = String(file.type || '');

  // Googleドライブ連携（JWT検証 Edge Function プロキシ経由）が有効な場合は「本番予定表」フォルダへ保存
  if (isDriveUploadConfigured()) {
    const cleanEv = String(eventName || '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
    const stamp = getTodayISO().replace(/-/g, '');
    const uploadName = cleanEv ? `${stamp}_${cleanEv}_${origName}` : `${stamp}_${origName}`;
    const json = await uploadMediaViaDriveEdge({
      blob: file,
      fileName: uploadName,
      mimeType: mime || 'application/octet-stream',
      category: 'schedule',
      eventId: String(eventId || ''),
      eventName: String(eventName || '')
    });
    const driveFileId = String(json.fileId || '').trim() || extractGoogleDriveFileId(json.fileUrl);
    const thumbnailUrl = String(json.thumbnailUrl || '').trim()
      || (driveFileId && mime.startsWith('image/') ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFileId)}&sz=w1600` : '');
    return {
      id: genId('sf'),
      name: origName,
      url: String(json.fileUrl),
      driveFileId,
      thumbnailUrl,
      storage: 'gdrive',
      mime,
      uploadedBy: profile?.nickname || '部員',
      uploadedByUid: currentUser?.id || '',
      uploadedAt: new Date().toISOString()
    };
  }

  // GAS未設定時のフォールバック：Supabase Storage (event-schedules・Privateバケット)
  const extMatch = origName.match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : (mime === 'application/pdf' ? 'pdf' : 'jpg');
  const safeFolder = String(eventId || 'draft').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = `${safeFolder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('event-schedules').upload(filePath, file, {
    contentType: mime || undefined,
    upsert: false
  });
  if (error) throw new Error(`アップロード失敗: ${error.message}`);
  return {
    id: genId('sf'),
    name: origName,
    url: '',
    path: filePath,
    bucket: 'event-schedules',
    storage: 'supabase',
    mime,
    uploadedBy: profile?.nickname || '部員',
    uploadedByUid: currentUser?.id || '',
    uploadedAt: new Date().toISOString()
  };
}

// ============================================================================
// Private Storage 署名付きURL解決ヘルパー（既存DBの公開フルURLに対する後方互換対応）
// ============================================================================
const _signedScheduleUrlCache = new Map();

function clearSignedScheduleUrlCache() {
  _signedScheduleUrlCache.clear();
}

function extractSupabaseStorageRef(fileOrUrl, fallbackBucket = 'event-schedules') {
  if (!fileOrUrl) return null;
  if (typeof fileOrUrl === 'object') {
    const explicitPath = String(fileOrUrl.path || fileOrUrl.storage_path || '').trim().replace(/^\/+/, '');
    const explicitBucket = String(fileOrUrl.bucket || fileOrUrl.storage_bucket || fallbackBucket).trim();
    if (fileOrUrl.storage === 'supabase' && explicitPath) {
      return { bucket: explicitBucket || fallbackBucket, path: explicitPath };
    }
    const rawUrl = String(fileOrUrl.url || '').trim();
    const fromUrl = extractSupabaseStorageRef(rawUrl, explicitBucket || fallbackBucket);
    if (fromUrl) return fromUrl;
    if (explicitPath && !rawUrl) {
      return { bucket: explicitBucket || fallbackBucket, path: explicitPath };
    }
    return null;
  }
  const s = String(fileOrUrl).trim();
  if (!s) return null;
  const m = s.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i);
  if (m) {
    try {
      return {
        bucket: decodeURIComponent(m[1]),
        path: decodeURIComponent(m[2]).replace(/^\/+/, '')
      };
    } catch (_) {
      return { bucket: m[1], path: m[2].replace(/^\/+/, '') };
    }
  }
  return null;
}

function isSupabaseStorageScheduleFile(fileObj) {
  return Boolean(extractSupabaseStorageRef(fileObj));
}

async function resolveScheduleFileSignedUrl(fileOrUrl, ttlSec = 120) {
  const ref = extractSupabaseStorageRef(fileOrUrl);
  if (!ref) {
    const raw = typeof fileOrUrl === 'object' ? String(fileOrUrl?.url || '') : String(fileOrUrl || '');
    return safeHttpUrl(raw);
  }
  if (!sb) return '';
  const cacheKey = `${ref.bucket}::${ref.path}`;
  const cached = _signedScheduleUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 15000) {
    return cached.url;
  }
  try {
    const safeTtl = Math.max(30, Math.min(300, Number(ttlSec) || 120));
    const { data, error } = await sb.storage.from(ref.bucket).createSignedUrl(ref.path, safeTtl);
    if (error || !data?.signedUrl) return '';
    _signedScheduleUrlCache.set(cacheKey, {
      url: data.signedUrl,
      expiresAt: Date.now() + safeTtl * 1000
    });
    return data.signedUrl;
  } catch (_) {
    return '';
  }
}

window.extractSupabaseStorageRef = extractSupabaseStorageRef;
window.isSupabaseStorageScheduleFile = isSupabaseStorageScheduleFile;
window.resolveScheduleFileSignedUrl = resolveScheduleFileSignedUrl;
window.clearSignedScheduleUrlCache = clearSignedScheduleUrlCache;

function mapVoiceLibRowToApp(r) {
  return {
    id: String(r.id),
    title: String(r.title || ''),
    categories: Array.isArray(r.categories) && r.categories.length ? r.categories : ['voice'],
    url: String(r.url || ''),
    mediaType: String(r.media_type || 'note'),
    defaultMin: Number(r.default_min) > 0 ? Number(r.default_min) : null,
    tags: Array.isArray(r.tags) ? r.tags : [],
    summary: String(r.summary || ''),
    point: String(r.point || ''),
    pinned: Boolean(r.pinned),
    author: String(r.author || '発声担当'),
    createdAt: r.created_at || '',
    updatedAt: r.updated_at || ''
  };
}

function mapVoiceLibAppToRow(it, nowIso) {
  return {
    id: String(it.id || genId('lib')),
    title: String(it.title || ''),
    categories: Array.isArray(it.categories) && it.categories.length
      ? it.categories
      : (it.category ? [it.category] : ['voice']),
    url: String(it.url || ''),
    media_type: String(it.mediaType || 'note'),
    default_min: Number(it.defaultMin) > 0 ? Number(it.defaultMin) : null,
    tags: Array.isArray(it.tags) ? it.tags : [],
    summary: String(it.summary || ''),
    point: String(it.point || ''),
    pinned: Boolean(it.pinned),
    author: String(it.author || '発声担当'),
    created_at: it.createdAt || nowIso,
    updated_at: it.updatedAt || nowIso
  };
}

/** 編成文字列から「ピアノ」等を分離し、編成(voicing)と伴奏(accompaniment: piano/acapella/'')を返す */
function splitRepVoicingAccomp(voicingRaw, accompRaw) {
  const v = String(voicingRaw || '').trim();
  let acc = String(accompRaw || '').trim();
  const hasPiano = /ピアノ|piano/i.test(v);
  const voicing = v.replace(/[、,\s]*(ピアノ伴奏|ピアノ|piano)/ig, '').replace(/^[、,\s]+|[、,\s]+$/g, '');
  if (acc !== 'piano' && acc !== 'acapella') acc = hasPiano ? 'piano' : (v ? 'acapella' : '');
  return { voicing, accompaniment: acc };
}

function mapRepertoireRowToApp(r) {
  const sp = splitRepVoicingAccomp(r.voicing, r.accompaniment);
  const parsedSort = Number(r.sort_index);
  const parsedSuiteOrd = Number(r.suite_order);
  return {
    id: String(r.id),
    sortIndex: Number.isFinite(parsedSort) ? parsedSort : 1000,
    usage: String(r.usage || ''),
    voicing: sp.voicing,
    accompaniment: sp.accompaniment,
    suiteName: String(r.suite_name || '').trim(),
    suiteOrder: Number.isFinite(parsedSuiteOrd) && parsedSuiteOrd > 0 ? Math.trunc(parsedSuiteOrd) : null,
    title: String(r.title || ''),
    composer: String(r.composer || ''),
    duration: String(r.duration || ''),
    performanceHistory: String(r.performance_history || '').trim(),
    note: String(r.note || ''),
    folderUrl: String(r.folder_url || ''),
    sheetStatus: String(r.sheet_status || ''),
    practiceAudio: String(r.practice_audio || ''),
    referenceUrl: String(r.reference_url || ''),
    referenceLabel: String(r.reference_label || ''),
    extraReferences: Array.isArray(r.extra_references) ? r.extra_references : []
  };
}

function mapRepertoireAppToRow(it, idx, nowIso) {
  const sp = splitRepVoicingAccomp(it.voicing, it.accompaniment);
  const hasExplicitSort = it.sortIndex !== undefined && it.sortIndex !== null && it.sortIndex !== '' && Number.isFinite(Number(it.sortIndex));
  const parsedSuiteOrd = Number(it.suiteOrder);
  return {
    id: String(it.id || genId('rep')),
    sort_index: hasExplicitSort ? Math.trunc(Number(it.sortIndex)) : ((idx + 1) * 10),
    usage: String(it.usage || ''),
    voicing: sp.voicing,
    accompaniment: sp.accompaniment,
    suite_name: String(it.suiteName || '').trim(),
    suite_order: Number.isFinite(parsedSuiteOrd) && parsedSuiteOrd > 0 ? Math.trunc(parsedSuiteOrd) : null,
    title: String(it.title || ''),
    composer: String(it.composer || ''),
    duration: String(it.duration || ''),
    performance_history: String(it.performanceHistory || '').trim(),
    note: String(it.note || ''),
    folder_url: String(it.folderUrl || ''),
    sheet_status: String(it.sheetStatus || ''),
    practice_audio: String(it.practiceAudio || ''),
    reference_url: String(it.referenceUrl || ''),
    reference_label: String(it.referenceLabel || ''),
    extra_references: Array.isArray(it.extraReferences) ? it.extraReferences : [],
    updated_at: nowIso
  };
}

function isMissingRepertoireExtColError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  if (!['PGRST204', '42703'].includes(code) && !/Could not find the '.*' column|column .* does not exist/i.test(msg)) {
    return false;
  }
  return /\b(suite_name|suite_order|performance_history)\b/i.test(msg);
}

function stripRepertoireExtCols(row) {
  if (!row || typeof row !== 'object') return row;
  const { suite_name: _sn, suite_order: _so, performance_history: _ph, ...legacyRow } = row;
  return legacyRow;
}

function cleanSingleSongAttr(attr) {
  if (!attr || typeof attr !== 'object') return null;
  const suiteName = String(attr.suiteName ?? attr.suite_name ?? '').trim();
  const rawOrder = Number(attr.suiteOrder ?? attr.suite_order);
  const suiteOrder = rawOrder > 0 ? rawOrder : null;
  const lyricist = String(attr.lyricist || '').trim();
  const accompaniment = String(attr.accompaniment || '').trim();
  const rawRefs = Array.isArray(attr.references) ? attr.references : (Array.isArray(attr.ref_links) ? attr.ref_links : []);
  const metaItem = rawRefs.find(r => r && (r.id === '__meta__' || r.kind === 'meta')) || null;
  const repertoireId = String(attr.repertoireId ?? attr.repertoire_id ?? metaItem?.repertoireId ?? '').trim();
  const folderUrlRaw = String(attr.folderUrl ?? attr.folder_url ?? metaItem?.folderUrl ?? '').trim();
  const folderUrl = /^https?:\/\//i.test(folderUrlRaw) ? folderUrlRaw : '';
  const references = rawRefs
    .filter(r => r && r.id !== '__meta__' && r.kind !== 'meta')
    .map((r, idx) => ({
      id: String(r?.id || `sref_${idx + 1}`),
      label: String(r?.label || '').trim(),
      url: String(r?.url || '').trim(),
      note: String(r?.note || '').trim()
    }))
    .filter(r => /^https?:\/\//i.test(r.url));
  if (!suiteName && !suiteOrder && !lyricist && !accompaniment && !repertoireId && !folderUrl && !references.length) return null;
  return { suiteName, suiteOrder, lyricist, accompaniment, repertoireId, folderUrl, references };
}

function serializeSongAttrRefLinks(cleaned) {
  const refs = Array.isArray(cleaned?.references) ? [...cleaned.references] : [];
  const repertoireId = String(cleaned?.repertoireId || '').trim();
  const folderUrl = /^https?:\/\//i.test(String(cleaned?.folderUrl || '').trim()) ? String(cleaned.folderUrl).trim() : '';
  if (repertoireId || folderUrl) {
    refs.push({ id: '__meta__', kind: 'meta', repertoireId, folderUrl });
  }
  return refs;
}

const REP_CACHE_STORAGE_KEY = 'choirlog_rep_cache_v2';

function markLocalWrite() {
  ui.lastLocalWriteAt = Date.now();
}

function readRepertoireLocalCache() {
  try {
    const raw = localStorage.getItem(REP_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed
      && Array.isArray(parsed.items)
      && parsed.items.length > 0
      && typeof parsed.maxUpdatedAt === 'string'
      && typeof parsed.count === 'number'
      && parsed.count === parsed.items.length
    ) {
      return parsed;
    }
  } catch (_) {}
  return null;
}

function writeRepertoireLocalCache(items, maxUpdatedAt) {
  try {
    localStorage.removeItem('choirlog_rep_cache_v1');
    if (!Array.isArray(items) || !items.length) {
      localStorage.removeItem(REP_CACHE_STORAGE_KEY);
      return true;
    }
    localStorage.setItem(REP_CACHE_STORAGE_KEY, JSON.stringify({
      maxUpdatedAt: String(maxUpdatedAt || new Date().toISOString()),
      count: items.length,
      items
    }));
    return true;
  } catch (err) {
    console.warn('[ChoirLog] writeRepertoireLocalCache failed', err);
    try { localStorage.removeItem(REP_CACHE_STORAGE_KEY); } catch (_) {}
    if (!ui._repCacheWarned && typeof showToast === 'function') {
      ui._repCacheWarned = true;
      showToast('端末の保存容量上限のため楽曲DBキャッシュを省略しました（動作に支障はありません）', 'info');
    }
    return false;
  }
}

async function fetchAndCacheRepertoireFromSupabase() {
  if (!sb) return false;
  try {
    const { data, error } = await sb
      .from('repertoire_items')
      .select('*')
      .order('sort_index', { ascending: true })
      .limit(2000);
    if (error || !Array.isArray(data)) return false;
    const mapped = data.map(mapRepertoireRowToApp);
    let maxUpd = '';
    data.forEach(r => {
      const u = String(r.updated_at || '');
      if (u > maxUpd) maxUpd = u;
    });
    db.songDatabase = mapped;
    db.songDatabaseInitialized = true;
    writeRepertoireLocalCache(mapped, maxUpd);
    return true;
  } catch (_) {
    return false;
  }
}

function sanitizeAbsenceRowForCurrentUser(row, prevRow = null) {
  if (!row || typeof row !== 'object') return row;
  const merged = prevRow ? { ...prevRow, ...row } : { ...row };
  const canSee = typeof canViewAbsenceNote === 'function' ? canViewAbsenceNote(merged) : false;
  if (!canSee) {
    merged.note = '';
    return merged;
  }
  if (!String(row.note || '').trim() && prevRow && String(prevRow.note || '').trim()) {
    merged.note = String(prevRow.note);
  } else {
    merged.note = String(merged.note || '');
  }
  return merged;
}

async function fetchAbsencesSecurely(limit = 120) {
  if (!sb) return { data: [], error: null };
  try {
    const rpcRes = await sb.rpc('list_absences_for_member', { p_limit: limit });
    if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
      return {
        data: rpcRes.data.map(r => sanitizeAbsenceRowForCurrentUser(r)),
        error: null
      };
    }
    const errMsg = String(rpcRes?.error?.message || '');
    if (rpcRes?.error && !/list_absences_for_member|does not exist|schema cache/i.test(errMsg)) {
      return { data: null, error: rpcRes.error };
    }
  } catch (_) {}

  // マイグレーション適用前の後方互換フォールバック（クライアント側でも権限外の備考をマスク）
  const cols = (typeof canViewAllAbsenceNotes === 'function' && canViewAllAbsenceNotes())
    ? '*'
    : 'id, target_date, member_id, member_name, absence_type, note, created_at';
  const fbRes = await sb.from('absences').select(cols).order('target_date', { ascending: false }).limit(limit);
  if (fbRes?.error || !Array.isArray(fbRes?.data)) return fbRes;
  return {
    data: fbRes.data.map(r => sanitizeAbsenceRowForCurrentUser(r)),
    error: null
  };
}

function filterVisibleAdminTaskRow(row, canSeeAdvisorOnly = (typeof isAdvisor === 'function' ? isAdvisor() : false)) {
  if (!row || typeof row !== 'object') return null;
  if (!canSeeAdvisorOnly && Boolean(row.advisor_only)) return null;
  if (!canSeeAdvisorOnly && Array.isArray(row.subtasks)) {
    const hasUndoneAdv = Boolean(row.has_undone_advisor_subtasks || row.subtasks.some(s => Boolean(s && s.advisor_only && !s.done)));
    const hasHiddenOrMeta = row.subtasks.some(s => Boolean(s && (s.advisor_only || Object.prototype.hasOwnProperty.call(s, 'accounting_meta') || Object.prototype.hasOwnProperty.call(s, 'classroom_keywords'))));
    if (hasHiddenOrMeta || hasUndoneAdv) {
      return {
        ...row,
        has_undone_advisor_subtasks: hasUndoneAdv,
        subtasks: row.subtasks
          .filter(s => !(s && s.advisor_only))
          .map(s => {
            if (!s || typeof s !== 'object') return s;
            const copy = { ...s };
            delete copy.accounting_meta;
            delete copy.classroom_keywords;
            return copy;
          })
      };
    }
  }
  return row;
}

function filterVisibleAdminTasks(rows, canSeeAdvisorOnly = (typeof isAdvisor === 'function' ? isAdvisor() : false)) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    const visible = filterVisibleAdminTaskRow(r, canSeeAdvisorOnly);
    if (visible) out.push(visible);
  }
  return out;
}

async function fetchAdminTasksSecurely(limit = 300) {
  if (!sb) return { data: [], error: null };
  try {
    const rpcRes = await sb.rpc('get_visible_admin_tasks', { p_limit: limit });
    if (!rpcRes?.error && Array.isArray(rpcRes?.data)) {
      return {
        data: filterVisibleAdminTasks(rpcRes.data),
        error: null
      };
    }
    const errMsg = String(rpcRes?.error?.message || rpcRes?.error?.code || '');
    if (rpcRes?.error && !/get_visible_admin_tasks|does not exist|schema cache|PGRST202|42883/i.test(errMsg)) {
      return { data: null, error: rpcRes.error };
    }
  } catch (_) {}

  const fbRes = await sb.from('admin_tasks').select('*').order('created_at', { ascending: false }).limit(limit);
  if (fbRes?.error || !Array.isArray(fbRes?.data)) return fbRes;
  return {
    data: filterVisibleAdminTasks(fbRes.data),
    error: null
  };
}

/**
 * アプリ起動時・手動同期・画面復帰時の軽量差分同期を行う
 */
async function fetchProfilesSafely() {
  const res = await sb.from('profiles').select('id, nickname, part, cohort, class_no, seat_no, role, sub_roles, member_status, leave_date, song_parts, is_approved, is_placeholder, birth_month, birth_day, calendar_mark');
  if (res?.error && /is_placeholder|leave_date/i.test(String(res.error.message || ''))) {
    return sb.from('profiles').select('id, nickname, part, cohort, class_no, seat_no, role, sub_roles, member_status, song_parts, is_approved, birth_month, birth_day, calendar_mark');
  }
  return res;
}

async function fetchLecturerVisitRequestsSafely() {
  if (!sb || !(isAdvisor() || isExternalLecturerProfile())) {
    return { data: [], error: null };
  }
  const res = await sb
    .from('lecturer_visit_requests')
    .select('*')
    .order('target_date', { ascending: false })
    .limit(200);
  if (res?.error && /42P01|PGRST205|does not exist|lecturer_visit_requests/i.test(`${res.error.code || ''} ${res.error.message || ''}`)) {
    return { data: [], error: null };
  }
  return res;
}

async function loadAllData(options = {}) {
  if (!sb) return;
  const loadSeq = ++_loadAllSeq;
  const startedAt = Date.now();
  const deltaOnly = Boolean(options && options.deltaOnly);
  const preserveHistory = Boolean((options && options.preserveHistory) || deltaOnly);
  const forceFull = Boolean(options && options.forceFull);
  const silent = Boolean(options && options.silent);
  const isStaleLoad = () => loadSeq !== _loadAllSeq || (!forceFull && (ui.lastLocalWriteAt || 0) > startedAt);
  const setSyncIcon = icon => {
    ui.syncStatusIcon = icon;
    const syncEl = document.getElementById('hdr-sync');
    const deskSyncEl = document.getElementById('desk-sync');
    if (syncEl) syncEl.textContent = icon;
    if (deskSyncEl) deskSyncEl.textContent = icon;
  };
  if (!silent) setSyncIcon('🔄');

  try {
    const prevMemos = preserveHistory && Array.isArray(db.memos) ? [...db.memos] : [];
    const prevAllLoaded = preserveHistory ? Boolean(db.allMemosLoaded) : false;
    const prevSongMemoIds = preserveHistory && db.fetchedSongMemoIds ? { ...db.fetchedSongMemoIds } : {};
    const prevDiaryDates = preserveHistory && db.fetchedDiaryDates ? { ...db.fetchedDiaryDates } : {};

    // 画面復帰時（visibilitychange）の軽量差分同期モード：日常変動するコアテーブルのみ1ラウンドで取得
    if (deltaOnly) {
      const DELTA_MEMO_LIMIT = 60;
      const DELTA_ABS_LIMIT = 80;
      const canIncremental = Boolean(
        ui.lastSyncAt > 0 &&
        ui.lastFullSyncAt > 0 &&
        (Date.now() - ui.lastFullSyncAt < 15 * 60 * 1000) &&
        db.eventsInitialized &&
        db.milestonesLoaded
      );
      const sinceIso = new Date(Math.max(0, (ui.lastSyncAt || 0) - 120000)).toISOString();
      const eventsQuery = canIncremental
        ? sb.from('choir_events').select('*').gte('updated_at', sinceIso).order('date', { ascending: true }).limit(200)
        : sb.from('choir_events').select('*').order('date', { ascending: true }).limit(500);
      const msQuery = canIncremental
        ? sb.from('milestones').select('*').gte('updated_at', sinceIso).order('due_date', { ascending: true }).limit(300)
        : sb.from('milestones').select('*').order('due_date', { ascending: true }).limit(1000);
      const tkQuery = canIncremental
        ? sb.from('tasks').select('*').gte('updated_at', sinceIso).order('created_at', { ascending: true }).limit(500)
        : sb.from('tasks').select('*').order('created_at', { ascending: true }).limit(2000);
      const [
        songsRes,
        plansRes,
        exRes,
        memosRes,
        advRes,
        absRes,
        profRes,
        adminTasksRes,
        eventsRes,
        msRes,
        tkRes,
        drRes,
        calSyncRes,
        lecReqRes
      ] = await Promise.all([
        sb.from('songs').select('*').order('target_date', { ascending: true }),
        sb.from('daily_plans').select('*').gte('date', offsetDateISO(-14)).lte('date', offsetDateISO(45)).order('date', { ascending: true }),
        sb.from('exercises').select('*').gte('date', offsetDateISO(-14)).lte('date', offsetDateISO(45)).order('date', { ascending: true }),
        sb.from('memos').select('*').order('created_at', { ascending: false }).limit(DELTA_MEMO_LIMIT),
        sb.from('advisor_messages').select('*').order('created_at', { ascending: false }).limit(80),
        fetchAbsencesSecurely(DELTA_ABS_LIMIT),
        fetchProfilesSafely(),
        fetchAdminTasksSecurely(300),
        eventsQuery,
        msQuery,
        tkQuery,
        canEditPartPlan() ? sb.from('milestone_drafts').select('*').eq('status', 'pending') : Promise.resolve({ data: [], error: null }),
        sb.from('calendar_sync_items').select('*').gte('target_date', offsetDateISO(-14)).lte('target_date', offsetDateISO(45)).order('target_date', { ascending: true }),
        fetchLecturerVisitRequestsSafely()
      ]);

      const deltaResults = [
        songsRes, plansRes, exRes, memosRes, advRes, absRes, profRes,
        adminTasksRes, eventsRes, msRes, tkRes, drRes, calSyncRes, lecReqRes
      ];
      const deltaErr = deltaResults.find(r => r && r.error)?.error;
      if (deltaErr) {
        console.warn('[ChoirLog delta sync partial warning]', deltaErr);
      }
      if (isStaleLoad()) {
        if (!silent) setSyncIcon('⚡');
        return;
      }

      if (!songsRes?.error && Array.isArray(songsRes?.data)) db.songs = songsRes.data;
      if (!calSyncRes?.error && Array.isArray(calSyncRes?.data)) {
        const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
        calSyncRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
        db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
      }
      if (!adminTasksRes?.error && Array.isArray(adminTasksRes?.data)) db.adminTasks = adminTasksRes.data;
      if (!eventsRes?.error && Array.isArray(eventsRes?.data)) {
        const mappedEvs = eventsRes.data.map(mapEventRowToApp);
        if (canIncremental) {
          const evMap = new Map((db.events || []).map(ev => [String(ev.id), ev]));
          mappedEvs.forEach(ev => { if (ev?.id) evMap.set(String(ev.id), ev); });
          db.events = [...evMap.values()].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        } else {
          db.events = mappedEvs;
        }
        db.eventsInitialized = true;
      }
      if (!msRes?.error && Array.isArray(msRes?.data)) {
        if (canIncremental) {
          const msMap = new Map((db.milestones || []).map(m => [String(m.id), m]));
          msRes.data.forEach(m => { if (m?.id) msMap.set(String(m.id), m); });
          db.milestones = [...msMap.values()].sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')));
        } else {
          db.milestones = msRes.data;
        }
        db.milestonesLoaded = true;
      }
      if (!tkRes?.error && Array.isArray(tkRes?.data)) {
        if (canIncremental) {
          const tkMap = new Map((db.tasks || []).map(t => [String(t.id), t]));
          tkRes.data.forEach(t => { if (t?.id) tkMap.set(String(t.id), t); });
          db.tasks = [...tkMap.values()].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
        } else {
          db.tasks = tkRes.data;
        }
      }
      if (!drRes?.error && Array.isArray(drRes?.data)) db.milestoneDrafts = drRes.data;
      if (!lecReqRes?.error && Array.isArray(lecReqRes?.data)) db.lecturerVisitRequests = lecReqRes.data;
      rebuildSongMilestones();
      if (!plansRes?.error && Array.isArray(plansRes?.data)) {
        plansRes.data.forEach(p => { db.dailyPlans[String(p.date).slice(0, 10)] = p; });
      }
      if (!exRes?.error && Array.isArray(exRes?.data)) {
        exRes.data.forEach(e => { db.exercises[String(e.date).slice(0, 10)] = e; });
      }

      if (!memosRes?.error && Array.isArray(memosRes?.data)) {
        const freshMemos = memosRes.data;
        const freshById = new Map(freshMemos.map(m => [m.id, m]));
        const allReturned = freshMemos.length < DELTA_MEMO_LIMIT;
        const oldestFreshTs = !allReturned && freshMemos.length
          ? String(freshMemos[freshMemos.length - 1]?.created_at || '')
          : '';
        const merged = [...freshMemos];
        if (!allReturned) {
          prevMemos.forEach(oldM => {
            if (!oldM || freshById.has(oldM.id)) return;
            const oldTs = String(oldM.created_at || '');
            // 取得ウィンドウより古い履歴のみ保持（ウィンドウ内で消えた行＝他端末削除/秘匿化は復活させない）
            if (oldestFreshTs && oldTs && oldTs < oldestFreshTs) {
              merged.push(oldM);
            }
          });
        }
        db.memos = merged.sort((a, b) =>
          String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
        );
      }

      if (!advRes?.error && Array.isArray(advRes?.data)) db.advisorMessages = advRes.data;
      if (!absRes?.error && Array.isArray(absRes?.data)) {
        const freshAbs = absRes.data;
        if (freshAbs.length < DELTA_ABS_LIMIT) {
          db.absences = freshAbs;
        } else {
          const freshAbsIds = new Set(freshAbs.map(a => a.id));
          const oldestAbsDate = String(freshAbs[freshAbs.length - 1]?.target_date || '');
          const keptOld = (db.absences || []).filter(a =>
            a && !freshAbsIds.has(a.id) && oldestAbsDate && String(a.target_date || '') < oldestAbsDate
          );
          db.absences = [...freshAbs, ...keptOld];
        }
      }
      if (!profRes?.error && Array.isArray(profRes?.data)) {
        db.members = profRes.data.filter(m => m.is_approved);
        db._memberNameMap = null;
        if (currentUser?.id) {
          const freshMe = db.members.find(m => m.id === currentUser.id);
          if (freshMe && profile) profile = { ...profile, ...freshMe };
        }
      }
      ui.lastSyncAt = Date.now();
      setSyncIcon(deltaErr ? '⚠️' : '⚡');
      return;
    }

    // app_meta は肥大化しない設定キーのみピンポイント取得（共有シークレット drive_gas_token は取得禁止）
    let metaQuery = sb.from('app_meta').select('key, value');
    if (typeof metaQuery.in === 'function') {
      metaQuery = metaQuery.in('key', ['cohorts', 'drive_upload_config', 'drive_gas_url', 'instagram_url', 'nightly_batch_status', 'google_sync_config', 'school_email_domain']);
    }

    // 書庫データはローカルキャッシュの最新タイムスタンプ1行（約60B）だけ照合し、未変更なら50KB通信を完全スキップ
    const cachedRep = !forceFull ? readRepertoireLocalCache() : null;
    const repHeadPromise = sb
      .from('repertoire_items')
      .select('updated_at', { count: 'exact' })
      .order('updated_at', { ascending: false })
      .limit(1);

    const [
      songsRes,
      plansRes,
      exRes,
      memosRes,
      advRes,
      intRes,
      absRes,
      profRes,
      metaRes,
      eventsTableRes,
      repHeadRes,
      songAttrTableRes,
      adminTasksTableRes,
      venuesRes,
      msRes,
      tkRes,
      drRes,
      calSyncRes,
      lecReqRes
    ] = await Promise.all([
      sb.from('songs').select('*').order('target_date', { ascending: true }),
      sb.from('daily_plans').select('*').gte('date', offsetDateISO(-30)).lte('date', offsetDateISO(75)).order('date', { ascending: true }),
      sb.from('exercises').select('*').gte('date', offsetDateISO(-30)).lte('date', offsetDateISO(75)).order('date', { ascending: true }),
      sb.from('memos').select('*').order('created_at', { ascending: false }).limit(180),
      sb.from('advisor_messages').select('*').order('created_at', { ascending: false }).limit(120),
      isAdvisor() ? sb.from('advisor_internal_memos').select('*').order('updated_at', { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
      fetchAbsencesSecurely(120),
      fetchProfilesSafely(),
      metaQuery,
      sb.from('choir_events').select('*').order('date', { ascending: true }).limit(500),
      repHeadPromise,
      sb.from('song_attributes').select('*'),
      fetchAdminTasksSecurely(300),
      sb.from('venues').select('*').order('name', { ascending: true }).limit(300),
      sb.from('milestones').select('*').order('due_date', { ascending: true }).limit(1000),
      sb.from('tasks').select('*').order('created_at', { ascending: true }).limit(2000),
      canEditPartPlan() ? sb.from('milestone_drafts').select('*').eq('status', 'pending') : Promise.resolve({ data: [], error: null }),
      sb.from('calendar_sync_items').select('*').gte('target_date', offsetDateISO(-30)).lte('target_date', offsetDateISO(75)).order('target_date', { ascending: true }),
      fetchLecturerVisitRequestsSafely()
    ]);

    const allFullResults = [
      songsRes, plansRes, exRes, memosRes, advRes, intRes, absRes, profRes, metaRes,
      eventsTableRes, repHeadRes, songAttrTableRes, adminTasksTableRes, venuesRes, msRes, tkRes, drRes, calSyncRes, lecReqRes
    ];
    const firstErr = allFullResults.find(r => r && r.error)?.error;
    if (firstErr) {
      console.warn('[ChoirLog loadAllData partial warning]', firstErr);
    }
    if (isStaleLoad()) {
      if (!silent) setSyncIcon('⚡');
      return;
    }

    if (!songsRes?.error && Array.isArray(songsRes?.data)) {
      db.songs = songsRes.data;
    }
    if (!msRes?.error && Array.isArray(msRes?.data)) { db.milestones = msRes.data; db.milestonesLoaded = true; }
    if (!tkRes?.error && Array.isArray(tkRes?.data)) db.tasks = tkRes.data;
    if (!drRes?.error && Array.isArray(drRes?.data)) db.milestoneDrafts = drRes.data;
    if (!lecReqRes?.error && Array.isArray(lecReqRes?.data)) db.lecturerVisitRequests = lecReqRes.data;
    rebuildSongMilestones();

    if (!plansRes?.error && Array.isArray(plansRes?.data)) {
      const nextPlans = preserveHistory ? { ...db.dailyPlans } : {};
      plansRes.data.forEach(p => { nextPlans[String(p.date).slice(0, 10)] = p; });
      db.dailyPlans = nextPlans;
    }

    if (!exRes?.error && Array.isArray(exRes?.data)) {
      const nextEx = preserveHistory ? { ...db.exercises } : {};
      exRes.data.forEach(e => { nextEx[String(e.date).slice(0, 10)] = e; });
      db.exercises = nextEx;
    }

    if (!db._lazyLoaded?.voiceCatalog) {
      db.catalogFromDb = false;
      db.catalog = DEFAULT_CATALOG.map(c => ({ ...c }));
    }

    if (!memosRes?.error && Array.isArray(memosRes?.data)) {
      const freshMemos = memosRes.data;
      if (preserveHistory && prevMemos.length) {
        const freshById = new Map(freshMemos.map(m => [m.id, m]));
        const allReturned = freshMemos.length < 180;
        const oldestFreshTs = !allReturned && freshMemos.length
          ? String(freshMemos[freshMemos.length - 1]?.created_at || '')
          : '';
        const merged = [...freshMemos];
        if (!allReturned) {
          prevMemos.forEach(oldM => {
            if (!oldM || freshById.has(oldM.id)) return;
            const oldTs = String(oldM.created_at || '');
            if (oldestFreshTs && oldTs && oldTs < oldestFreshTs) {
              merged.push(oldM);
            }
          });
        }
        db.memos = merged.sort((a, b) =>
          String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
        );
        db.allMemosLoaded = prevAllLoaded || allReturned;
        db.fetchedSongMemoIds = prevSongMemoIds;
        db.fetchedDiaryDates = prevDiaryDates;
      } else {
        db.fetchedDiaryDates = {};
        db.fetchedSongMemoIds = {};
        db.memos = freshMemos;
        db.allMemosLoaded = freshMemos.length < 180;
      }
    }

    if (!advRes?.error && Array.isArray(advRes?.data)) {
      db.advisorMessages = advRes.data;
    }

    if (!intRes?.error && Array.isArray(intRes?.data)) {
      db.internalMemos = {};
      intRes.data.forEach(r => { db.internalMemos[r.message_id] = r.memo || ''; });
    }

    if (!absRes?.error && Array.isArray(absRes?.data)) {
      db.absences = absRes.data;
    }
    if (!profRes?.error && Array.isArray(profRes?.data)) {
      db.members = profRes.data.filter(m => m.is_approved);
      db._memberNameMap = null;
      if (currentUser?.id) {
        const freshMe = db.members.find(m => m.id === currentUser.id);
        if (freshMe && profile) {
          profile = { ...profile, ...freshMe };
        }
      }
    }

    if (!preserveHistory || forceFull) {
      if (typeof _loadedExtraPlanWindows !== 'undefined' && _loadedExtraPlanWindows?.clear) {
        _loadedExtraPlanWindows.clear();
      }
      if (typeof _inFlightExtraPlanWindows !== 'undefined' && _inFlightExtraPlanWindows?.clear) {
        _inFlightExtraPlanWindows.clear();
      }
      db.fetchedEventMemoIds = {};
      db.annualPlans = {};
      if (!calSyncRes?.error) db.calendarSyncItems = [];
      db.voiceLibrary = [];
      db.competitionRecords = [];
      db.advisorLockedCompEventIds = [];
      db.competitionSongs = [];
      db.competitionJudges = [];
      db.competitionNotes = [];
      db.competitionAttachments = [];
      db.postEventLinks = [];
      db.postAttachments = [];
      db.eventOperationPacks = {};
      db.eventAdvisorSecrets = {};
      db.adminTaskTemplatesCustom = null;
      db.adminTaskTemplatesAdvisorCustom = null;
      db._lazyLoaded = { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false, eventOps: false };
      db._lazyRetryAfter = {};
    }
    if (!calSyncRes?.error && Array.isArray(calSyncRes?.data)) {
      const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
      calSyncRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
      db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
    }

    if (!metaRes?.error && Array.isArray(metaRes?.data)) {
      const metaMap = {};
      metaRes.data.forEach(r => { metaMap[r.key] = r.value; });
      if (Array.isArray(metaMap.cohorts) && metaMap.cohorts.length) db.cohorts = metaMap.cohorts;
      db.driveGasUrl = typeof metaMap.drive_gas_url === 'string' ? metaMap.drive_gas_url : '';
      db.driveUploadConfig = (metaMap.drive_upload_config && typeof metaMap.drive_upload_config === 'object')
        ? metaMap.drive_upload_config
        : null;
      db.instagramUrl = typeof metaMap.instagram_url === 'string' ? metaMap.instagram_url : '';
  if (typeof metaMap.school_email_domain === 'string' && metaMap.school_email_domain.trim().startsWith('@')) {
    db.schoolEmailDomain = metaMap.school_email_domain.trim();
    try { localStorage.setItem('choirlog_school_email_domain', db.schoolEmailDomain); } catch (_) {}
  }
      db.nightlyBatchStatus = (metaMap.nightly_batch_status && typeof metaMap.nightly_batch_status === 'object')
        ? metaMap.nightly_batch_status
        : null;
      db.googleSyncConfig = (metaMap.google_sync_config && typeof metaMap.google_sync_config === 'object')
        ? metaMap.google_sync_config
        : null;
    }

    if (!eventsTableRes?.error && Array.isArray(eventsTableRes?.data)) {
      db.events = eventsTableRes.data.map(mapEventRowToApp);
      db.eventsInitialized = true;
    }

    if (!adminTasksTableRes?.error && Array.isArray(adminTasksTableRes?.data)) {
      db.adminTasks = adminTasksTableRes.data;
    } else if (!preserveHistory && !Array.isArray(db.adminTasks)) {
      db.adminTasks = [];
    }

    if (!venuesRes?.error && Array.isArray(venuesRes?.data)) {
      db.venues = venuesRes.data.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
    } else if (!preserveHistory && !Array.isArray(db.venues)) {
      db.venues = [];
    }

    if (forceFull) {
      await ensureTabDataLoaded(ui.tab, { force: true });
    }

    // 書庫データのキャッシュヒット判定（ヘッダ取得失敗時もローカルキャッシュがあればフォールバック復元）
    const latestRepUpd = !repHeadRes?.error && Array.isArray(repHeadRes?.data) && repHeadRes.data[0]?.updated_at
      ? String(repHeadRes.data[0].updated_at)
      : '';
    if (repHeadRes?.error) {
      if (cachedRep && !db.songDatabaseInitialized) {
        db.songDatabase = cachedRep.items;
        db.songDatabaseInitialized = true;
      }
    } else if (
      cachedRep
      && latestRepUpd
      && cachedRep.maxUpdatedAt === latestRepUpd
      && (typeof repHeadRes?.count !== 'number' || cachedRep.count === repHeadRes.count)
    ) {
      db.songDatabase = cachedRep.items;
      db.songDatabaseInitialized = true;
    } else if (latestRepUpd) {
      if (cachedRep) {
        db.songDatabase = cachedRep.items;
        db.songDatabaseInitialized = true;
      }
      if (forceFull || ui.tab === 'repertoire') {
        await fetchAndCacheRepertoireFromSupabase();
      } else {
        fetchAndCacheRepertoireFromSupabase().then(updated => {
          if (updated && (ui.tab === 'repertoire' || ui.tab === 'songs') && typeof isSafeForAutoRender === 'function' && isSafeForAutoRender()) {
            if (typeof renderView === 'function') renderView();
          }
        });
      }
    } else {
      db.songDatabase = [];
      db.songDatabaseInitialized = true;
      writeRepertoireLocalCache([], '');
    }

    if (!songAttrTableRes?.error && Array.isArray(songAttrTableRes?.data)) {
      const attrMap = {};
      songAttrTableRes.data.forEach(r => {
        const cleaned = cleanSingleSongAttr(r);
        if (cleaned) attrMap[r.song_id] = cleaned;
      });
      db.songAttrs = attrMap;
    }

    ui.lastSyncAt = Date.now();
    ui.lastFullSyncAt = ui.lastSyncAt;
    setSyncIcon(firstErr ? '⚠️' : '⚡');
  } catch (err) {
    setSyncIcon('⚠️');
    if (!silent) showToast(`データ同期エラー：${err.message || err}`, 'error');
  }
}

const LAZY_TAB_GROUPS = {
  events: ['competition', 'postExtras', 'eventOps'],
  manageEvents: ['competition', 'postExtras'],
  stageHistory: ['competition', 'postExtras', 'eventOps'],
  venues: ['competition', 'postExtras'],
  repertoire: ['competition'],
  record: ['competition', 'postExtras'],
  voices: ['competition', 'postExtras'],
  diary: ['competition', 'postExtras'],
  songs: ['postExtras'],
  library: ['voiceCatalog'],
  createExercise: ['voiceCatalog'],
  createPart: ['voiceCatalog'],
  adminTasks: ['adminTaskTemplates', 'eventOps']
};

async function loadLazyGroupOnce(group, force = false) {
  if (!sb || !group) return false;
  if (!db._lazyLoaded) db._lazyLoaded = { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false, eventOps: false };
  if (!db._lazyInFlight) db._lazyInFlight = { competition: null, postExtras: null, voiceCatalog: null, adminTaskTemplates: null, eventOps: null };
  if (!db._lazyRetryAfter) db._lazyRetryAfter = {};

  if (!force && db._lazyLoaded[group]) return false;
  if (!force && (db._lazyRetryAfter[group] || 0) > Date.now()) return false;
  if (db._lazyInFlight[group]) return db._lazyInFlight[group];

  const task = (async () => {
    try {
      if (group === 'competition') {
        const [
          compRecordsRes,
          compSongsRes,
          compJudgesRes,
          compNotesRes,
          compAttsRes,
          lockedCompRes
        ] = await Promise.all([
          sb.from('competition_records').select('*').order('updated_at', { ascending: false }).limit(300),
          sb.from('competition_songs').select('*').order('sort_order', { ascending: true }).limit(1000),
          sb.from('competition_judges').select('*').order('sort_order', { ascending: true }).limit(600),
          sb.from('competition_notes').select('*').order('created_at', { ascending: false }).limit(600),
          sb.from('competition_attachments').select('*').order('created_at', { ascending: true }).limit(1000),
          !isAdvisor() ? sb.rpc('get_advisor_locked_comp_event_ids').then(r => r, () => ({ data: null })) : Promise.resolve({ data: [] })
        ]);
        if (compRecordsRes?.error) throw compRecordsRes.error;
        if (compSongsRes?.error) throw compSongsRes.error;
        if (compJudgesRes?.error) throw compJudgesRes.error;
        if (compNotesRes?.error) throw compNotesRes.error;
        if (compAttsRes?.error) throw compAttsRes.error;
        if (Array.isArray(compRecordsRes?.data)) db.competitionRecords = compRecordsRes.data;
        if (Array.isArray(compSongsRes?.data)) db.competitionSongs = compSongsRes.data;
        if (Array.isArray(compJudgesRes?.data)) db.competitionJudges = compJudgesRes.data;
        if (Array.isArray(compNotesRes?.data)) db.competitionNotes = compNotesRes.data;
        if (Array.isArray(compAttsRes?.data)) db.competitionAttachments = compAttsRes.data;
        if (Array.isArray(lockedCompRes?.data)) db.advisorLockedCompEventIds = lockedCompRes.data;
      } else if (group === 'postExtras') {
        const [postEvLinksRes, postAttsRes] = await Promise.all([
          sb.from('post_event_links').select('*').order('created_at', { ascending: false }).limit(1000),
          sb.from('post_attachments').select('*').order('created_at', { ascending: true }).limit(1000)
        ]);
        if (postEvLinksRes?.error) throw postEvLinksRes.error;
        if (postAttsRes?.error) throw postAttsRes.error;
        if (Array.isArray(postEvLinksRes?.data)) db.postEventLinks = postEvLinksRes.data;
        if (Array.isArray(postAttsRes?.data)) db.postAttachments = postAttsRes.data;
      } else if (group === 'voiceCatalog') {
        const [voiceLibTableRes, catRes] = await Promise.all([
          sb.from('voice_library_items').select('*').order('updated_at', { ascending: false }),
          sb.from('exercise_catalog').select('*').order('sort_order', { ascending: true })
        ]);
        if (voiceLibTableRes?.error) throw voiceLibTableRes.error;
        if (catRes?.error) throw catRes.error;
        if (Array.isArray(voiceLibTableRes?.data)) {
          db.voiceLibrary = voiceLibTableRes.data.map(mapVoiceLibRowToApp);
        }
        db.catalogFromDb = Boolean(catRes?.data && catRes.data.length);
        db.catalog = db.catalogFromDb ? catRes.data : DEFAULT_CATALOG.map(c => ({ ...c }));
      } else if (group === 'adminTaskTemplates') {
        const isAdv = typeof isAdvisor === 'function' && isAdvisor();
        if (isAdv) {
          const { data, error } = await sb
            .from('app_meta')
            .select('key, value')
            .in('key', ['admin_task_templates', 'admin_task_templates_advisor']);
          if (error) throw error;
          const rows = Array.isArray(data) ? data : [];
          const pubRow = rows.find(r => r && r.key === 'admin_task_templates');
          const advRow = rows.find(r => r && r.key === 'admin_task_templates_advisor');
          db.adminTaskTemplatesCustom = (pubRow && pubRow.value && typeof pubRow.value === 'object') ? pubRow.value : null;
          db.adminTaskTemplatesAdvisorCustom = (advRow && advRow.value && typeof advRow.value === 'object') ? advRow.value : null;
        } else {
          const { data, error } = await sb
            .from('app_meta')
            .select('key, value')
            .eq('key', 'admin_task_templates')
            .maybeSingle();
          if (error) throw error;
          db.adminTaskTemplatesCustom = (data && data.value && typeof data.value === 'object') ? data.value : null;
          db.adminTaskTemplatesAdvisorCustom = null;
        }
      } else if (group === 'eventOps') {
        const isAdv = typeof isAdvisor === 'function' && isAdvisor();
        const isMissing = err => /42P01|PGRST205|does not exist|event_operation_packs|event_advisor_secrets/i.test(`${err?.code || ''} ${err?.message || ''}`);
        const [packsRes, secretsRes] = await Promise.all([
          sb.from('event_operation_packs').select('*').limit(500),
          isAdv ? sb.from('event_advisor_secrets').select('*').limit(500) : Promise.resolve({ data: [], error: null })
        ]);
        if (packsRes?.error) {
          if (isMissing(packsRes.error)) {
            db._eventOpsMigrationMissing = true;
          } else {
            throw packsRes.error;
          }
        } else if (Array.isArray(packsRes?.data)) {
          const map = {};
          packsRes.data.forEach(r => { if (r && r.event_id) map[String(r.event_id)] = r; });
          db.eventOperationPacks = map;
          db._eventOpsMigrationMissing = false;
        }
        if (isAdv && secretsRes?.error) {
          if (isMissing(secretsRes.error)) {
            db._eventOpsMigrationMissing = true;
          } else {
            throw secretsRes.error;
          }
        } else if (isAdv && Array.isArray(secretsRes?.data)) {
          const smap = {};
          secretsRes.data.forEach(r => { if (r && r.event_id) smap[String(r.event_id)] = r; });
          db.eventAdvisorSecrets = smap;
        }
      }
      db._lazyLoaded[group] = true;
      delete db._lazyRetryAfter[group];
      return true;
    } catch (err) {
      console.warn(`[ChoirLog lazy load warning: ${group}]`, err);
      db._lazyRetryAfter[group] = Date.now() + 15000;
      return false;
    } finally {
      db._lazyInFlight[group] = null;
    }
  })();

  db._lazyInFlight[group] = task;
  return task;
}

async function ensureTabDataLoaded(tab = ui.tab, options = {}) {
  const groups = LAZY_TAB_GROUPS[tab] || [];
  if (!groups.length) return false;
  const force = Boolean(options && options.force);
  const results = await Promise.all(groups.map(g => loadLazyGroupOnce(g, force)));
  return results.some(Boolean);
}

function assertAffectedRows(res, min = 1, message = '対象データが見つからないか、更新・削除の権限がありません') {
  if (res && res.error) throw res.error;
  const rows = Array.isArray(res?.data) ? res.data : (res?.data ? [res.data] : []);
  const cnt = Number.isInteger(res?.count) ? res.count : rows.length;
  if (cnt < min) {
    const err = new Error(message);
    err.code = 'ZERO_ROWS_AFFECTED';
    throw err;
  }
  return rows;
}
window.assertAffectedRows = assertAffectedRows;

/**
 * 2つの配列の差分を計算し、正規化テーブルに対して変更行のUPSERTと削除行のDELETEだけをアトミックに実行する
 */
async function syncNormalizedTableDiff(tableName, prevList, nextList, toRowFn) {
  if (!sb) throw new Error('データベース未接続です');
  const nowIso = new Date().toISOString();
  const prevMap = new Map((prevList || []).map((item, idx) => [String(item.id), JSON.stringify(toRowFn(item, idx, ''))]));
  const nextIds = new Set();
  const changedRows = [];

  (nextList || []).forEach((item, idx) => {
    const id = String(item.id);
    nextIds.add(id);
    const comparable = JSON.stringify(toRowFn(item, idx, ''));
    if (prevMap.get(id) !== comparable) {
      changedRows.push(toRowFn(item, idx, nowIso));
    }
  });

  const deletedIds = [...prevMap.keys()].filter(id => !nextIds.has(id));

  markLocalWrite();
  for (let i = 0; i < changedRows.length; i += 200) {
    const chunk = changedRows.slice(i, i + 200);
    const { error } = await sb.from(tableName).upsert(chunk);
    if (error) throw error;
  }

  for (let i = 0; i < deletedIds.length; i += 200) {
    const chunk = deletedIds.slice(i, i + 200);
    const delQuery = sb.from(tableName).delete();
    if (typeof delQuery.in === 'function') {
      const delRes = await delQuery.in('id', chunk).select('id');
      assertAffectedRows(delRes, 0);
    } else {
      for (const delId of chunk) {
        const delRes = await sb.from(tableName).delete().eq('id', delId).select('id');
        assertAffectedRows(delRes, 0);
      }
    }
  }
}

function cleanupStorageFilesPostCommit(storageFiles) {
  if (!sb || !Array.isArray(storageFiles) || !storageFiles.length) return;
  const byBucket = new Map();
  storageFiles.forEach(f => {
    const b = String(f?.bucket || '').trim();
    const p = String(f?.path || '').trim();
    if (!b || !p) return;
    if (!byBucket.has(b)) byBucket.set(b, []);
    byBucket.get(b).push(p);
  });
  byBucket.forEach((paths, bucket) => {
    const uniq = [...new Set(paths)];
    if (uniq.length) {
      sb.storage.from(bucket).remove(uniq).catch(() => {});
    }
  });
}

/**
 * 単一の本番データを1行のみアトミック保存する（day_schedule / 他本番の上書き防止＋expected_updated_at楽観ロック）
 */
async function saveSingleEventInSupabase(eventObj, { expectedUpdatedAt = null, overwriteScheduleFiles = false } = {}) {
  if (!sb) throw new Error('データベース未接続です');
  const nowIso = new Date().toISOString();
  const rowPayload = mapEventAppToRow(eventObj, nowIso);
  markLocalWrite();

  const { data, error } = await sb.rpc('save_choir_event_atomic', {
    p_event: rowPayload,
    p_expected_updated_at: expectedUpdatedAt || null,
    p_overwrite_schedule_files: Boolean(overwriteScheduleFiles)
  });

  if (!error && data) {
    if (data.ok === false) {
      if (data.code === 'CONFLICT' && data.current) {
        const freshApp = mapEventRowToApp(data.current);
        db.events = upsertByIdInArray(db.events || [], freshApp, 'id', false)
          .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
      }
      const err = new Error(data.error || '本番データの保存に失敗しました');
      if (data.code) err.code = data.code;
      throw err;
    }
    const savedApp = data.event ? mapEventRowToApp(data.event) : mapEventRowToApp(rowPayload);
    db.events = upsertByIdInArray(db.events || [], savedApp, 'id', false)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    db.eventsInitialized = true;
    return savedApp;
  }

  if (error && !/save_choir_event_atomic|PGRST202|42883|schema cache/i.test(String(error.message || error.code || ''))) {
    throw error;
  }

  // マイグレーション適用前の単一行フォールバック（全行 syncNormalizedTableDiff は使わず対象1行のみ保存）
  const { data: existingRow, error: selErr } = await sb
    .from('choir_events')
    .select('*')
    .eq('id', rowPayload.id)
    .maybeSingle();
  if (selErr) throw selErr;

  if (existingRow) {
    if (expectedUpdatedAt && existingRow.updated_at && String(existingRow.updated_at) !== String(expectedUpdatedAt)) {
      const freshApp = mapEventRowToApp(existingRow);
      db.events = upsertByIdInArray(db.events || [], freshApp, 'id', false)
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
      const err = new Error('他のメンバーが直前にこの本番データを更新しました。画面を最新状態に更新してから再度保存してください');
      err.code = 'CONFLICT';
      throw err;
    }
    const patch = { ...rowPayload };
    delete patch.day_schedule;
    if (!overwriteScheduleFiles) delete patch.schedule_files;
    const { data: updRow, error: updErr } = await sb
      .from('choir_events')
      .update(patch)
      .eq('id', rowPayload.id)
      .select('*')
      .single();
    if (updErr) throw updErr;
    const savedApp = mapEventRowToApp(updRow);
    db.events = upsertByIdInArray(db.events || [], savedApp, 'id', false)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    db.eventsInitialized = true;
    return savedApp;
  }

  const { data: insRow, error: insErr } = await sb
    .from('choir_events')
    .insert(rowPayload)
    .select('*')
    .single();
  if (insErr) throw insErr;
  const savedApp = mapEventRowToApp(insRow);
  db.events = upsertByIdInArray(db.events || [], savedApp, 'id', false)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  db.eventsInitialized = true;
  return savedApp;
}

/**
 * 単一の本番データと関連リンク・カレンダー再取込ブロックをアトミックに削除する
 */
async function deleteSingleEventInSupabase(eventId) {
  if (!sb) throw new Error('データベース未接続です');
  const id = String(eventId || '').trim();
  if (!id) return false;
  const target = (db.events || []).find(e => String(e?.id) === id) || null;

  markLocalWrite();
  const { data, error } = await sb.rpc('delete_choir_event_atomic', { p_event_id: id });
  if (!error && data) {
    if (data.ok === false) throw new Error(data.error || '本番の削除に失敗しました');
    cleanupStorageFilesPostCommit(data.storageFiles);
  } else if (error && !/delete_choir_event_atomic|PGRST202|42883|schema cache/i.test(String(error.message || error.code || ''))) {
    throw error;
  } else {
    if (target && typeof markGcalSyncItemsIgnoredForEvents === 'function') {
      await markGcalSyncItemsIgnoredForEvents([target]);
    }
    const delRes = await sb.from('choir_events').delete().eq('id', id).select('id');
    assertAffectedRows(delRes, 1, '本番予定が見つからないか、削除の権限がありません');
  }

  const nowIso = new Date().toISOString();
  db.events = (db.events || [])
    .filter(ev => String(ev?.id) !== id)
    .map(ev => String(ev?.parentEventId || '') === id
      ? { ...ev, parentEventId: '', parentOffsetDays: null }
      : ev
    );
  db.calendarSyncItems = (db.calendarSyncItems || []).map(it => {
    if (!it) return it;
    const hitById = it.linked_event_id && String(it.linked_event_id) === id;
    const hitByName = target && it.item_kind === 'event'
      && String(it.target_date || '').slice(0, 10) === String(target.date || '').slice(0, 10)
      && String(it.summary || '').trim().toLowerCase() === String(target.name || '').trim().toLowerCase();
    if (!hitById && !hitByName) return it;
    return { ...it, sync_state: 'ignored', linked_event_id: '', change_summary: '本番予定から削除済（再取込しない）', updated_at: nowIso };
  });
  (db.memos || []).forEach(m => { if (String(m?.event_id || '') === id) m.event_id = null; });
  (db.dailyPlans ? Object.values(db.dailyPlans) : []).forEach(p => { if (p && String(p.event_id || '') === id) p.event_id = ''; });
  db.competitionRecords = (db.competitionRecords || []).filter(r => String(r?.event_id || '') !== id);
  db.competitionSongs = (db.competitionSongs || []).filter(s => String(s?.event_id || '') !== id);
  db.competitionJudges = (db.competitionJudges || []).filter(j => String(j?.event_id || '') !== id);
  db.competitionNotes = (db.competitionNotes || []).filter(n => String(n?.event_id || '') !== id);
  db.competitionAttachments = (db.competitionAttachments || []).filter(a => String(a?.event_id || '') !== id);
  db.postEventLinks = (db.postEventLinks || []).filter(l => String(l?.event_id || '') !== id);
  db.adminTasks = (db.adminTasks || []).map(t => {
    if (!t) return t;
    const hadArr = Array.isArray(t.event_ids) && t.event_ids.some(eid => String(eid) === id);
    const hadSingle = String(t.event_id || '') === id;
    if (!hadArr && !hadSingle) return t;
    const nextIds = Array.isArray(t.event_ids) ? t.event_ids.filter(eid => String(eid) !== id) : [];
    return {
      ...t,
      event_ids: nextIds,
      event_id: nextIds[0] || (hadSingle ? null : t.event_id)
    };
  });
  return true;
}

/**
 * 親本番の日付変更に合わせて、連動する子予定（会議・説明会等）の日付を一括同期する
 */
async function syncChildEventsForParentDateChange(parentEventId, oldDateISO, newDateISO) {
  const pid = String(parentEventId || '').trim();
  const oldIso = String(oldDateISO || '').slice(0, 10);
  const newIso = String(newDateISO || '').slice(0, 10);
  if (!sb || !pid || !oldIso || !newIso || oldIso === newIso) {
    return { updatedCount: 0, changes: [] };
  }

  markLocalWrite();
  const { data, error } = await sb.rpc('sync_child_events_for_parent_date_atomic', {
    p_parent_event_id: pid,
    p_old_date: oldIso,
    p_new_date: newIso
  });

  if (!error && data) {
    if (data.ok === false) {
      throw new Error(data.error || '連動予定の日付同期に失敗しました');
    }
    const updatedRows = Array.isArray(data.events) ? data.events : [];
    for (const r of updatedRows) {
      const appEv = mapEventRowToApp(r);
      db.events = upsertByIdInArray(db.events || [], appEv, 'id', false);
    }
    db.events = (db.events || []).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    return {
      updatedCount: Number(data.updated_count || updatedRows.length || 0),
      changes: Array.isArray(data.changes) ? data.changes : []
    };
  }

  if (error && !/sync_child_events_for_parent_date_atomic|PGRST202|42883|schema cache/i.test(String(error.message || error.code || ''))) {
    throw error;
  }

  // マイグレーション適用前フォールバック（対象子予定を1件ずつ更新）
  const diffDays = computeEventDateOffsetDays(oldIso, newIso);
  if (diffDays === null) return { updatedCount: 0, changes: [] };
  const children = (db.events || []).filter(ev => ev && String(ev.parentEventId || '') === pid);
  const changes = [];
  for (const ch of children) {
    const chOld = String(ch.date || '').slice(0, 10);
    const nextDate = ch.parentOffsetDays !== null && ch.parentOffsetDays !== undefined
      ? shiftEventDateISO(newIso, ch.parentOffsetDays)
      : shiftEventDateISO(chOld, diffDays);
    if (!nextDate || nextDate === chOld) continue;
    await saveSingleEventInSupabase({ ...ch, date: nextDate }, { expectedUpdatedAt: ch.updatedAt || null });
    changes.push({ id: ch.id, name: ch.name, old_date: chOld, new_date: nextDate });
  }
  return { updatedCount: changes.length, changes };
}

/**
 * 本番・ステージ構成一覧を正規化テーブル choir_events へ保存する（複数行一括操作用）
 */
async function saveEventsToSupabase(nextList) {
  if (!sb) throw new Error('データベース未接続です');
  const sorted = [...(Array.isArray(nextList) ? nextList : [])]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  await syncNormalizedTableDiff('choir_events', db.events || [], sorted, (ev, _idx, nowIso) => mapEventAppToRow(ev, nowIso));
  db.events = sorted;
  db.eventsInitialized = true;
}

/**
 * 本番データを最新の choir_events とマージして保存する（取得失敗時は誤削除を防ぐため中断）
 */
async function mutateEventInSupabase(mutator) {
  if (!sb) throw new Error('データベース未接続です');
  const { data, error } = await sb.from('choir_events').select('*').order('date', { ascending: true });
  if (error || !Array.isArray(data)) {
    throw new Error(`最新の本番一覧を取得できなかったため保存を中止しました: ${error?.message || '通信エラー'}`);
  }
  const baseList = data.map(mapEventRowToApp);
  db.events = baseList;
  db.eventsInitialized = true;
  const nextList = mutator([...baseList]);
  await saveEventsToSupabase(nextList);
}

/**
 * 曲ごとの組曲名・曲順・作詩・伴奏形態・お手本参考音源リストを song_attributes へ保存する
 */
async function saveSongAttrsToSupabase(nextMap) {
  if (!sb) throw new Error('データベース未接続です');
  const nowIso = new Date().toISOString();
  const cleaned = {};
  const rows = [];
  Object.entries(nextMap || {}).forEach(([sid, attr]) => {
    const c = cleanSingleSongAttr(attr);
    if (c) {
      cleaned[sid] = c;
      rows.push({
        song_id: sid,
        suite_name: c.suiteName,
        suite_order: c.suiteOrder,
        lyricist: c.lyricist,
        accompaniment: c.accompaniment,
        ref_links: serializeSongAttrRefLinks(c),
        updated_at: nowIso
      });
    }
  });
  if (typeof markLocalWrite === 'function') markLocalWrite();
  if (rows.length) {
    const { error } = await sb.from('song_attributes').upsert(rows);
    if (error) throw error;
  }
  const delIds = Object.keys(db.songAttrs || {}).filter(pid => !cleaned[pid]);
  if (delIds.length) {
    const delRes = await sb.from('song_attributes').delete().in('song_id', delIds).select('song_id');
    assertAffectedRows(delRes, 0);
  }
  db.songAttrs = cleaned;
}

/**
 * 単一曲の属性を1行だけアトミックに更新・削除する（他曲の同時編集と一切競合しない）
 */
async function updateSingleSongAttrInSupabase(songId, nextAttrOrNull) {
  if (!sb) throw new Error('データベース未接続です');
  markLocalWrite();
  const cleaned = cleanSingleSongAttr(nextAttrOrNull);
  if (!cleaned) {
    const delRes = await sb.from('song_attributes').delete().eq('song_id', songId).select('song_id');
    assertAffectedRows(delRes, 0);
    const nextMap = { ...(db.songAttrs || {}) };
    delete nextMap[songId];
    db.songAttrs = nextMap;
    return;
  }
  const { error } = await sb.from('song_attributes').upsert({
    song_id: songId,
    suite_name: cleaned.suiteName,
    suite_order: cleaned.suiteOrder,
    lyricist: cleaned.lyricist,
    accompaniment: cleaned.accompaniment,
    ref_links: serializeSongAttrRefLinks(cleaned),
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
  db.songAttrs = { ...(db.songAttrs || {}), [songId]: cleaned };
}

/**
 * 発声・参考資料ライブラリを正規化テーブル voice_library_items へ差分保存する
 */
async function saveVoiceLibraryToSupabase(nextList) {
  if (!sb) throw new Error('データベース未接続です');
  const safeList = Array.isArray(nextList) ? nextList : [];
  await syncNormalizedTableDiff('voice_library_items', db.voiceLibrary || [], safeList, (it, _idx, nowIso) => mapVoiceLibAppToRow(it, nowIso));
  db.voiceLibrary = safeList;
}

/**
 * 単一の参考資料アイテムを最新の voice_library_items とマージして差分1行のみ保存・削除する
 */
async function mutateVoiceLibraryInSupabase(mutator) {
  if (!sb) throw new Error('データベース未接続です');
  const { data, error } = await sb.from('voice_library_items').select('*').order('updated_at', { ascending: false });
  if (error || !Array.isArray(data)) {
    throw new Error(`最新の参考資料取得に失敗しました：${error?.message || '不明なエラー'}`);
  }
  const baseList = data.map(mapVoiceLibRowToApp);
  db.voiceLibrary = baseList;
  const nextList = mutator([...baseList]);
  await saveVoiceLibraryToSupabase(nextList);
}

/**
 * 楽曲データベース（デジタル書庫）一覧を取得する（DB未保存時は初期収録147曲を返す）
 */
function getSongDatabaseList() {
  const list = (db.songDatabaseInitialized && Array.isArray(db.songDatabase))
    ? db.songDatabase
    : (Array.isArray(window.DEFAULT_SONG_DATABASE) ? window.DEFAULT_SONG_DATABASE : []);
  // 旧形式（編成に「、ピアノ」を含む）のキャッシュ・初期データをその場で仕分け
  list.forEach(it => {
    if (it && it.accompaniment === undefined) Object.assign(it, splitRepVoicingAccomp(it.voicing, ''));
  });
  return list;
}

/**
 * 楽曲データベース（デジタル書庫）を正規化テーブル repertoire_items へ差分保存する（一括CSV取込・復元用）
 */
async function saveSongDatabaseToSupabase(nextList) {
  if (!sb) throw new Error('データベース未接続です');
  if (!db.songDatabaseInitialized) {
    throw new Error('書庫データの初期同期が完了していないため一括保存を中止しました（誤上書き防止）');
  }
  const safeList = Array.isArray(nextList) ? nextList : [];
  const prevInDb = Array.isArray(db.songDatabase) ? db.songDatabase : [];
  const nowIso = new Date().toISOString();
  let usedLegacyFallback = false;
  try {
    await syncNormalizedTableDiff('repertoire_items', prevInDb, safeList, mapRepertoireAppToRow);
  } catch (err) {
    if (!isMissingRepertoireExtColError(err)) throw err;
    usedLegacyFallback = true;
    await syncNormalizedTableDiff('repertoire_items', prevInDb, safeList, (it, i, ts) => stripRepertoireExtCols(mapRepertoireAppToRow(it, i, ts)));
    if (typeof showToast === 'function') {
      showToast('DBマイグレーション適用後に組曲・実績欄が保存されます（今回は既存項目のみ保存しました）', 'warn');
    }
  }
  if (usedLegacyFallback) {
    const prevById = new Map(prevInDb.map(x => [String(x?.id || ''), x]));
    db.songDatabase = safeList.map(it => {
      const prev = prevById.get(String(it?.id || ''));
      return {
        ...it,
        suiteName: prev ? String(prev.suiteName || '') : '',
        suiteOrder: prev ? (prev.suiteOrder ?? null) : null,
        performanceHistory: prev ? String(prev.performanceHistory || '') : ''
      };
    });
    db.songDatabaseInitialized = true;
    try { localStorage.removeItem(REP_CACHE_STORAGE_KEY); } catch (_) {}
    return;
  }
  db.songDatabase = safeList;
  db.songDatabaseInitialized = true;
  writeRepertoireLocalCache(safeList, nowIso);
}

/**
 * 楽曲データベース（デジタル書庫）を最新の repertoire_items と照合して保存する
 * ※取得失敗時にローカル既定147曲（DEFAULT_SONG_DATABASE）を誤ってDBへupsertする事故を完全遮断
 */
async function mutateSongDatabaseInSupabase(mutator) {
  if (!sb) throw new Error('データベース未接続です');
  const { data, error } = await sb
    .from('repertoire_items')
    .select('*')
    .order('sort_index', { ascending: true })
    .limit(2000);
  if (error || !Array.isArray(data)) {
    throw new Error(`書庫データの最新状態を取得できなかったため保存を中止しました（既定データの誤上書き防止）: ${error?.message || '通信エラー'}`);
  }
  const baseList = data.map(mapRepertoireRowToApp);
  db.songDatabase = baseList;
  db.songDatabaseInitialized = true;
  const nextList = mutator(baseList.map(item => ({ ...item })));
  // 既存アイテムで sortIndex が欠落していなければそのまま維持し、新規追加分のみ末尾/先頭用の sortIndex を補完
  let minSort = baseList.reduce((mn, x) => Math.min(mn, Number.isFinite(Number(x?.sortIndex)) ? Number(x.sortIndex) : 1000), 1000);
  let maxSort = baseList.reduce((mx, x) => Math.max(mx, Number.isFinite(Number(x?.sortIndex)) ? Number(x.sortIndex) : 1000), 1000);
  const baseMap = new Map(baseList.map(x => [String(x.id), x]));
  nextList.forEach((it, idx) => {
    if (!it) return;
    const old = baseMap.get(String(it.id));
    if (old && Number.isFinite(Number(old.sortIndex))) {
      it.sortIndex = Number(old.sortIndex);
    } else if (!Number.isFinite(Number(it.sortIndex))) {
      if (idx === 0 && baseList.length > 0) {
        minSort -= 10;
        it.sortIndex = minSort;
      } else {
        maxSort += 10;
        it.sortIndex = maxSort;
      }
    }
  });
  await saveSongDatabaseToSupabase(nextList);
}

/**
 * 書庫の単一楽曲を1行のみUPSERTする（全147+行の sort_index 再書込を回避＆未取得時の147曲誤upsertを防止）
 */
async function upsertSingleRepertoireItemInSupabase(entry, { prepend = false } = {}) {
  if (!sb) throw new Error('データベース未接続です');
  if (!entry || !entry.id) throw new Error('楽曲IDが指定されていません');
  if (!db.songDatabaseInitialized) {
    const ok = await fetchAndCacheRepertoireFromSupabase();
    if (!ok || !db.songDatabaseInitialized) {
      throw new Error('書庫データを取得できなかったため保存を中止しました（通信環境を確認してください）');
    }
  }
  const curList = Array.isArray(db.songDatabase) ? db.songDatabase : [];
  const existing = curList.find(x => String(x?.id) === String(entry.id)) || null;
  let sortIndex;
  if (existing && Number.isFinite(Number(existing.sortIndex))) {
    sortIndex = Number(existing.sortIndex);
  } else if (entry.sortIndex !== undefined && Number.isFinite(Number(entry.sortIndex))) {
    sortIndex = Number(entry.sortIndex);
  } else if (prepend && curList.length > 0) {
    const minSort = curList.reduce((mn, x) => Math.min(mn, Number.isFinite(Number(x?.sortIndex)) ? Number(x.sortIndex) : 1000), 1000);
    sortIndex = minSort - 10;
  } else {
    const maxSort = curList.reduce((mx, x) => Math.max(mx, Number.isFinite(Number(x?.sortIndex)) ? Number(x.sortIndex) : 0), 0);
    sortIndex = maxSort + 10;
  }

  const nowIso = new Date().toISOString();
  const itemWithSort = { ...entry, sortIndex };
  const row = mapRepertoireAppToRow(itemWithSort, 0, nowIso);
  markLocalWrite();
  let { data, error } = await sb
    .from('repertoire_items')
    .upsert(row)
    .select('*')
    .single();
  if (error && isMissingRepertoireExtColError(error)) {
    const retry = await sb
      .from('repertoire_items')
      .upsert(stripRepertoireExtCols(row))
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
    if (!error && typeof showToast === 'function') {
      showToast('DBマイグレーション適用後に組曲・実績欄が保存されます（今回は既存項目のみ保存しました）', 'warn');
    }
  }
  if (error) throw error;

  const savedApp = data ? mapRepertoireRowToApp(data) : itemWithSort;
  const nextList = upsertByIdInArray(curList, savedApp, 'id', Boolean(prepend && !existing))
    .sort((a, b) => (Number(a?.sortIndex) || 0) - (Number(b?.sortIndex) || 0));
  db.songDatabase = nextList;
  db.songDatabaseInitialized = true;
  writeRepertoireLocalCache(nextList, data?.updated_at || nowIso);
  return savedApp;
}

/**
 * 書庫の単一楽曲を1行のみDELETEする
 */
async function deleteSingleRepertoireItemInSupabase(itemId) {
  if (!sb) throw new Error('データベース未接続です');
  const id = String(itemId || '').trim();
  if (!id) return false;
  if (!db.songDatabaseInitialized) {
    const ok = await fetchAndCacheRepertoireFromSupabase();
    if (!ok || !db.songDatabaseInitialized) {
      throw new Error('書庫データを取得できなかったため削除を中止しました');
    }
  }
  markLocalWrite();
  const delRes = await sb.from('repertoire_items').delete().eq('id', id).select('id');
  assertAffectedRows(delRes, 1, '楽曲データが見つからないか、削除の権限がありません');
  const nextList = (db.songDatabase || []).filter(x => String(x?.id) !== id);
  db.songDatabase = nextList;
  db.songDatabaseInitialized = true;
  writeRepertoireLocalCache(nextList, new Date().toISOString());
  return true;
}

// ----------------------------------------------------------------------------
// 3.8 Realtime O(1) インメモリ差分パッチ ＆ 画面復帰時（visibilitychange）の軽量同期
// ----------------------------------------------------------------------------
function isSafeForAutoRender() {
  if (ui.tab === 'dayScheduleBuilder') return false;
  if (ui.isRecording || ui.isSubmittingRec) return false;
  if (ui.playingMemoId || ui.playingLibId || ui.playingRepId || ui.playingSongRefKey) return false;
  const modalOverlay = document.getElementById('modal-overlay');
  if (modalOverlay && !modalOverlay.classList.contains('hidden')) return false;
  const activeEl = document.activeElement;
  if (activeEl && activeEl.tagName) {
    const tag = String(activeEl.tagName).toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
  }
  return true;
}

function upsertByIdInArray(arr, row, idKey = 'id', prepend = false) {
  const list = Array.isArray(arr) ? [...arr] : [];
  const targetId = row?.[idKey];
  if (!targetId) return list;
  const idx = list.findIndex(x => x && x[idKey] === targetId);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...row };
    return list;
  }
  return prepend ? [row, ...list] : [...list, row];
}

/**
 * Realtime イベントのペイロードをHTTP再フェッチゼロ（O(1)）でローカル db.* に直接適用する
 */
/** milestones / tasks テーブルを取得し、song.milestones（既存画面互換の派生配列）を再構築する */
async function refreshMilestonesAndTasks() {
  try {
    const [msRes, tkRes, drRes] = await Promise.all([
      sb.from('milestones').select('*').order('due_date', { ascending: true }),
      sb.from('tasks').select('*').order('created_at', { ascending: true }),
      canEditPartPlan() ? sb.from('milestone_drafts').select('*').eq('status', 'pending') : Promise.resolve({ data: [], error: null })
    ]);
    if (!msRes.error && Array.isArray(msRes.data)) { db.milestones = msRes.data; db.milestonesLoaded = true; }
    if (!tkRes.error && Array.isArray(tkRes.data)) db.tasks = tkRes.data;
    if (!drRes.error && Array.isArray(drRes.data)) db.milestoneDrafts = drRes.data;
  } catch (e) { console.warn('[milestones/tasks load]', e); }
  rebuildSongMilestones();
}

/**
 * 曲単位のマイルストーン親子2階層ツリーを安全に解決する（archived除外・自己参照/循環/3階層以上の平坦化ガード付き）
 */
function buildSongMilestoneHierarchy(milestones, songId) {
  const list = (Array.isArray(milestones) ? milestones : [])
    .filter(m => m && m.status !== 'archived' && m.song_id === songId)
    .slice()
    .sort((a, b) =>
      String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) ||
      String(a.created_at || '').localeCompare(String(b.created_at || ''))
    );
  const byId = new Map(list.map(m => [m.id, m]));
  const effectiveParentById = new Map();

  list.forEach(m => {
    if (!m.parent_id || m.parent_id === m.id || !byId.has(m.parent_id)) {
      effectiveParentById.set(m.id, null);
      return;
    }
    let cur = m.parent_id;
    const seen = new Set([m.id]);
    let rootId = null;
    while (cur && byId.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      rootId = cur;
      cur = byId.get(cur).parent_id;
    }
    const rootObj = rootId ? byId.get(rootId) : null;
    const rootStillHasValidParent = Boolean(
      rootObj && rootObj.parent_id && rootObj.parent_id !== rootObj.id && byId.has(rootObj.parent_id)
    );
    effectiveParentById.set(m.id, (!rootId || rootStillHasValidParent) ? null : rootId);
  });

  const parents = list.filter(m => !effectiveParentById.get(m.id));
  const childrenByParent = new Map(parents.map(p => [p.id, []]));
  list.forEach(m => {
    const pid = effectiveParentById.get(m.id);
    if (pid && childrenByParent.has(pid)) childrenByParent.get(pid).push(m);
  });

  return { list, parents, childrenByParent, effectiveParentById };
}

/** db.milestones から各曲の song.milestones（親MS＋children小MSの2階層）を派生させる（archived は除外） */
function rebuildSongMilestones() {
  if (!db.milestonesLoaded) return;
  const toEntry = (m, parentId = null) => ({
    id: m.id,
    parent_id: parentId,
    label: m.title,
    due: m.due_date || '',
    done: m.status === 'completed',
    done_at: m.completed_at || null,
    linkedIssues: Array.isArray(m.linked_issues) ? m.linked_issues : [],
    description: m.description || ''
  });
  (db.songs || []).forEach(s => {
    const { parents, childrenByParent } = buildSongMilestoneHierarchy(db.milestones || [], s.id);
    s.milestones = parents.map(p => ({
      ...toEntry(p, null),
      children: (childrenByParent.get(p.id) || []).map(ch => toEntry(ch, p.id))
    }));
  });
}

function applyRealtimePayloadToLocalDb(payload) {
  if (!payload || !payload.table) return false;
  const tbl = payload.table;
  const evType = payload.eventType;
  const newRow = payload.new || null;
  const oldRow = payload.old || null;

  switch (tbl) {
    case 'daily_plans': {
      if (evType === 'DELETE' && oldRow?.date) {
        delete db.dailyPlans[String(oldRow.date).slice(0, 10)];
        return true;
      }
      if (newRow?.date) {
        const d = String(newRow.date).slice(0, 10);
        db.dailyPlans[d] = { ...(db.dailyPlans[d] || {}), ...newRow };
        return true;
      }
      return false;
    }
    case 'exercises': {
      if (evType === 'DELETE' && oldRow?.date) {
        delete db.exercises[String(oldRow.date).slice(0, 10)];
        return true;
      }
      if (newRow?.date) {
        const d = String(newRow.date).slice(0, 10);
        db.exercises[d] = { ...(db.exercises[d] || {}), ...newRow };
        return true;
      }
      return false;
    }
    case 'memos': {
      if (typeof invalidateTasksUnprocessedCount === 'function') invalidateTasksUnprocessedCount();
      if (evType === 'DELETE' && oldRow?.id) {
        db.memos = (db.memos || []).filter(m => m.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        if (!isMemoVisibleToCurrentUser(newRow)) {
          const prevLen = (db.memos || []).length;
          db.memos = (db.memos || []).filter(m => m.id !== newRow.id);
          return db.memos.length !== prevLen;
        }
        db.memos = upsertByIdInArray(db.memos, newRow, 'id', true);
        return true;
      }
      return false;
    }
    case 'absences': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.absences = (db.absences || []).filter(a => a.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        const prevAbs = (db.absences || []).find(a => a && a.id === newRow.id) || null;
        const sanitized = sanitizeAbsenceRowForCurrentUser(newRow, prevAbs);
        db.absences = upsertByIdInArray(db.absences, sanitized, 'id', true);
        // 役職者または本人宛ての他端末登録で秘匿テーブル側の備考がある可能性がある場合は非同期補完
        if (canViewAbsenceNote(sanitized) && !sanitized.note && (Date.now() - (ui.lastLocalWriteAt || 0) > 1500)) {
          fetchAbsencesSecurely(40).then(res => {
            if (!res?.error && Array.isArray(res?.data)) {
              const hit = res.data.find(x => x && x.id === newRow.id);
              if (hit && hit.note) {
                db.absences = upsertByIdInArray(db.absences, hit, 'id', true);
                scheduleSafeRenderFromRealtime();
              }
            }
          });
        }
        return true;
      }
      return false;
    }
    case 'songs': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.songs = (db.songs || []).filter(s => s.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.songs = upsertByIdInArray(db.songs, newRow, 'id', false);
        rebuildSongMilestones();
        return true;
      }
      return false;
    }
    case 'milestones': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.milestones = (db.milestones || []).filter(m => m.id !== oldRow.id);
        db.milestones.forEach(m => { if (m.parent_id === oldRow.id) m.parent_id = null; });
      } else if (newRow?.id) {
        db.milestones = upsertByIdInArray(db.milestones, newRow, 'id', false);
      } else return false;
      rebuildSongMilestones();
      return true;
    }
    case 'tasks': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.tasks = (db.tasks || []).filter(t => t.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.tasks = upsertByIdInArray(db.tasks, newRow, 'id', false);
        return true;
      }
      return false;
    }
    case 'milestone_drafts': {
      if (!canEditPartPlan()) return false;
      if (evType === 'DELETE' && oldRow?.song_id) {
        db.milestoneDrafts = (db.milestoneDrafts || []).filter(d => d.song_id !== oldRow.song_id);
        return true;
      }
      if (newRow?.song_id) {
        if (newRow.status === 'pending') {
          db.milestoneDrafts = upsertByIdInArray(db.milestoneDrafts, newRow, 'song_id', false);
        } else {
          db.milestoneDrafts = (db.milestoneDrafts || []).filter(d => d.song_id !== newRow.song_id);
        }
        return true;
      }
      return false;
    }
    case 'admin_tasks': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.adminTasks = (db.adminTasks || []).filter(t => t.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        const visibleRow = filterVisibleAdminTaskRow(newRow);
        if (!visibleRow) {
          db.adminTasks = (db.adminTasks || []).filter(t => t.id !== newRow.id);
        } else {
          db.adminTasks = upsertByIdInArray(db.adminTasks, visibleRow, 'id', true);
        }
        return true;
      }
      return false;
    }
    case 'profiles': {
      db._memberNameMap = null;
      if (evType === 'DELETE' && oldRow?.id) {
        db.members = (db.members || []).filter(m => m.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        const safeProfRow = { ...newRow };
        delete safeProfRow.email;
        if (safeProfRow.is_approved) {
          db.members = upsertByIdInArray(db.members, safeProfRow, 'id', false);
        } else {
          db.members = (db.members || []).filter(m => m.id !== safeProfRow.id);
        }
        if (currentUser?.id === safeProfRow.id && profile) {
          profile = { ...profile, ...safeProfRow };
        }
        return true;
      }
      return false;
    }
    case 'advisor_messages': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.advisorMessages = (db.advisorMessages || []).filter(m => m.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        if (!isAdvisor() && newRow.author_id !== currentUser?.id) return false;
        db.advisorMessages = upsertByIdInArray(db.advisorMessages, newRow, 'id', true);
        return true;
      }
      return false;
    }
    case 'choir_events': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.events = (db.events || []).filter(e => e.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.events = upsertByIdInArray(db.events, mapEventRowToApp(newRow), 'id', false)
          .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        db.eventsInitialized = true;
        return true;
      }
      return false;
    }
    case 'voice_library_items': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.voiceLibrary = (db.voiceLibrary || []).filter(v => v.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.voiceLibrary = upsertByIdInArray(db.voiceLibrary, mapVoiceLibRowToApp(newRow), 'id', true);
        return true;
      }
      return false;
    }
    case 'repertoire_items': {
      if (!db.songDatabaseInitialized || !Array.isArray(db.songDatabase)) return false;
      const base = db.songDatabase.map(x => ({ ...x }));
      if (evType === 'DELETE' && oldRow?.id) {
        db.songDatabase = base.filter(r => r.id !== oldRow.id);
        db.songDatabaseInitialized = true;
        try { localStorage.removeItem(REP_CACHE_STORAGE_KEY); } catch (_) {}
        return true;
      }
      if (newRow?.id) {
        db.songDatabase = upsertByIdInArray(base, mapRepertoireRowToApp(newRow), 'id', false)
          .sort((a, b) => (Number(a.sortIndex) || 999999) - (Number(b.sortIndex) || 999999));
        db.songDatabaseInitialized = true;
        // 1件のRealtime受信でmaxUpdatedAtを進めると同時追加曲の次回取得がスキップされるためキャッシュを無効化する
        try { localStorage.removeItem(REP_CACHE_STORAGE_KEY); } catch (_) {}
        return true;
      }
      return false;
    }
    case 'song_attributes': {
      const sid = newRow?.song_id || oldRow?.song_id;
      if (!sid) return false;
      if (evType === 'DELETE') {
        const nextMap = { ...(db.songAttrs || {}) };
        delete nextMap[sid];
        db.songAttrs = nextMap;
        return true;
      }
      if (newRow) {
        const cleaned = cleanSingleSongAttr(newRow.attrs && typeof newRow.attrs === 'object' ? newRow.attrs : newRow);
        const nextMap = { ...(db.songAttrs || {}) };
        if (cleaned) nextMap[sid] = cleaned;
        else delete nextMap[sid];
        db.songAttrs = nextMap;
        return true;
      }
      return false;
    }
    case 'competition_records':
    case 'competition_songs':
    case 'competition_judges':
    case 'competition_notes':
    case 'competition_attachments':
    case 'post_event_links':
    case 'post_attachments': {
      const keyMap = {
        competition_records: 'competitionRecords',
        competition_songs: 'competitionSongs',
        competition_judges: 'competitionJudges',
        competition_notes: 'competitionNotes',
        competition_attachments: 'competitionAttachments',
        post_event_links: 'postEventLinks',
        post_attachments: 'postAttachments'
      };
      const dbKey = keyMap[tbl];
      if (evType === 'DELETE' && oldRow?.id) {
        db[dbKey] = (db[dbKey] || []).filter(r => r.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        if (newRow.visibility === 'advisor_only' && !isAdvisor()) {
          db[dbKey] = (db[dbKey] || []).filter(r => r.id !== newRow.id);
          if (tbl === 'competition_records' && newRow.event_id) {
            const cur = new Set(db.advisorLockedCompEventIds || []);
            cur.add(String(newRow.event_id));
            db.advisorLockedCompEventIds = [...cur];
          }
          return true;
        }
        if (tbl === 'competition_records' && newRow.event_id && newRow.visibility !== 'advisor_only') {
          db.advisorLockedCompEventIds = (db.advisorLockedCompEventIds || []).filter(id => String(id) !== String(newRow.event_id));
        }
        const isOrderedAsc = (tbl === 'competition_songs' || tbl === 'competition_judges');
        const isChronologicalAsc = (tbl === 'competition_attachments' || tbl === 'post_attachments');
        const nextArr = upsertByIdInArray(db[dbKey] || [], newRow, 'id', !(isOrderedAsc || isChronologicalAsc));
        if (isOrderedAsc) {
          nextArr.sort((a, b) =>
            (Number(a.sort_order ?? a.sort_index) || 0) - (Number(b.sort_order ?? b.sort_index) || 0)
            || String(a.created_at || '').localeCompare(String(b.created_at || ''))
          );
        }
        db[dbKey] = nextArr;
        return true;
      }
      return false;
    }
    case 'venues': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.venues = (db.venues || []).filter(v => v.id !== oldRow.id);
        if (typeof purgeDeletedVenueReferences === 'function') purgeDeletedVenueReferences(oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.venues = upsertByIdInArray(db.venues || [], newRow, 'id', false)
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
        return true;
      }
      return false;
    }
    case 'annual_teaching_plans': {
      if (!isAdvisor()) return false;
      if (evType === 'DELETE' && oldRow?.fiscal_year) {
        if (db.annualPlans) delete db.annualPlans[String(oldRow.fiscal_year)];
        return true;
      }
      if (newRow?.fiscal_year) {
        if (!db.annualPlans) db.annualPlans = {};
        const k = String(newRow.fiscal_year);
        db.annualPlans[k] = newRow;
        if (!(ui.annualPlanDirtyMap && ui.annualPlanDirtyMap[k]) && typeof resetAnnualPlanDraftFromDb === 'function') {
          resetAnnualPlanDraftFromDb(newRow.fiscal_year);
        }
        return true;
      }
      return false;
    }
    case 'calendar_sync_items': {
      if (evType === 'DELETE' && oldRow?.id) {
        db.calendarSyncItems = (db.calendarSyncItems || []).filter(x => x.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        db.calendarSyncItems = upsertByIdInArray(db.calendarSyncItems || [], newRow, 'id', false)
          .sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
        return true;
      }
      return false;
    }
    case 'lecturer_visit_requests': {
      if (!(isAdvisor() || isExternalLecturerProfile())) return false;
      if (evType === 'DELETE' && oldRow?.id) {
        db.lecturerVisitRequests = (db.lecturerVisitRequests || []).filter(x => x.id !== oldRow.id);
        return true;
      }
      if (newRow?.id) {
        if (!isAdvisor() && newRow.lecturer_user_id !== currentUser?.id) return false;
        db.lecturerVisitRequests = upsertByIdInArray(db.lecturerVisitRequests || [], newRow, 'id', true)
          .sort((a, b) => String(b.target_date || '').localeCompare(String(a.target_date || '')));
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

async function runBackgroundSyncSafely() {
  if (!sb || !currentUser || !profile?.is_approved || ui.isRecording) return;
  await loadAllData({ silent: true, deltaOnly: true });
  if (isSafeForAutoRender()) {
    ui.pendingBackgroundRender = false;
    if (typeof renderView === 'function') renderView();
  } else {
    ui.pendingBackgroundRender = true;
  }
}

// [#35] テーブル変更がどの画面タブに影響するかのマッピング（関係ないタブ表示中の全体再描画を抑制）
const REALTIME_TABLE_RELEVANT_TABS = {
  daily_plans: new Set(['today', 'createPlan', 'createPart', 'diary', 'record', 'events', 'stageHistory', 'annualPlan']),
  exercises: new Set(['today', 'createExercise', 'diary', 'annualPlan']),
  memos: new Set(['record', 'voices', 'diary', 'songs', 'tasks', 'events', 'stageHistory', 'venues', 'muse']),
  absences: new Set(['today', 'absence', 'diary']),
  songs: new Set(['today', 'createPlan', 'record', 'voices', 'diary', 'songs', 'events', 'manageEvents', 'repertoire', 'tasks', 'muse']),
  milestones: new Set(['today', 'createPlan', 'createPart', 'songs', 'tasks', 'events', 'muse']),
  tasks: new Set(['today', 'createPlan', 'songs', 'tasks', 'muse']),
  milestone_drafts: new Set(['tasks', 'songs']),
  admin_tasks: new Set(['today', 'adminTasks', 'events', 'annualPlan']),
  profiles: null,
  advisor_messages: new Set(['advisorBox']),
  choir_events: new Set(['today', 'createPlan', 'record', 'voices', 'diary', 'songs', 'events', 'manageEvents', 'stageHistory', 'venues', 'repertoire', 'adminTasks', 'annualPlan']),
  voice_library_items: new Set(['library', 'createExercise']),
  repertoire_items: new Set(['repertoire', 'songs', 'manageEvents', 'stageHistory']),
  song_attributes: new Set(['songs', 'repertoire', 'events', 'today', 'createPlan']),
  competition_records: new Set(['events', 'stageHistory', 'venues', 'repertoire']),
  competition_songs: new Set(['events', 'stageHistory', 'repertoire']),
  competition_judges: new Set(['events', 'stageHistory']),
  competition_notes: new Set(['events', 'stageHistory', 'venues']),
  competition_attachments: new Set(['events', 'stageHistory']),
  post_event_links: new Set(['voices', 'events', 'stageHistory', 'diary', 'venues']),
  post_attachments: new Set(['voices', 'diary', 'songs', 'events', 'stageHistory']),
  venues: new Set(['venues', 'events', 'manageEvents', 'stageHistory', 'today', 'createPlan', 'record', 'diary', 'annualPlan']),
  annual_teaching_plans: new Set(['annualPlan']),
  calendar_sync_items: new Set(['today', 'createPlan', 'diary', 'annualPlan', 'events']),
  lecturer_visit_requests: new Set(['today', 'advisorDocs', 'lecturerRequests'])
};

const REALTIME_SIDEBAR_BADGE_TABLES = new Set([
  'advisor_messages',
  'absences',
  'admin_tasks',
  'tasks',
  'calendar_sync_items',
  'choir_events',
  'profiles',
  'lecturer_visit_requests'
]);

function isRealtimeTableRelevantToCurrentTab(tbl) {
  if (!tbl) return true;
  const set = REALTIME_TABLE_RELEVANT_TABS[tbl];
  if (!set) return true;
  return set.has(ui.tab || 'today');
}

function scheduleSafeRenderFromRealtime(changedTable = '') {
  if (changedTable && !isRealtimeTableRelevantToCurrentTab(changedTable)) {
    if (REALTIME_SIDEBAR_BADGE_TABLES.has(changedTable) && typeof renderDesktopSidebar === 'function') {
      renderDesktopSidebar();
    }
    return;
  }
  if (ui.realtimeDebounceTimer) clearTimeout(ui.realtimeDebounceTimer);
  const runDeferredRender = () => {
    ui.realtimeDebounceTimer = null;
    const elapsed = Date.now() - (ui.lastLocalWriteAt || 0);
    // 自分自身の保存直後（1.2秒以内）は破棄せず残り時間後に再スケジュールして他ユーザーの同時更新ロストを防ぐ
    if (elapsed < 1200) {
      ui.realtimeDebounceTimer = setTimeout(runDeferredRender, Math.max(150, 1220 - elapsed));
      return;
    }
    if (isSafeForAutoRender()) {
      ui.pendingBackgroundRender = false;
      if (typeof renderView === 'function') renderView();
    } else {
      ui.pendingBackgroundRender = true;
    }
  };
  ui.realtimeDebounceTimer = setTimeout(runDeferredRender, 450);
}

let _rtReconnectTimer = null;
let _rtStableTimer = null;
let _rtChannelSeq = 0;
function updateSyncStatusBadgeDom() {
  if (typeof document === 'undefined') return;
  const icon = (typeof ui === 'object' && ui && ui.syncStatusIcon) ? ui.syncStatusIcon : '⚡';
  const hdrSync = document.getElementById('hdr-sync');
  if (hdrSync) hdrSync.textContent = icon;
  const deskSync = document.getElementById('desk-sync');
  if (deskSync) deskSync.textContent = icon;
  document.querySelectorAll('[data-sync-status-icon]').forEach(el => {
    el.textContent = icon;
  });
}
if (typeof window !== 'undefined') window.updateSyncStatusBadgeDom = updateSyncStatusBadgeDom;

let _rtReconnectAttempts = 0;

function teardownRealtimeSync() {
  _rtChannelSeq += 1;
  if (_rtReconnectTimer) {
    clearTimeout(_rtReconnectTimer);
    _rtReconnectTimer = null;
  }
  if (_rtStableTimer) {
    clearTimeout(_rtStableTimer);
    _rtStableTimer = null;
  }
  if (ui.realtimeDebounceTimer) {
    clearTimeout(ui.realtimeDebounceTimer);
    ui.realtimeDebounceTimer = null;
  }
  const oldCh = ui.realtimeChannel;
  ui.realtimeChannel = null;
  if (oldCh && sb && typeof sb.removeChannel === 'function') {
    try { sb.removeChannel(oldCh); } catch (_) {}
  }
}

let _resumeInFlight = null;
async function handleAppResume({ forceSync = false } = {}) {
  if (!sb || !currentUser || !profile?.is_approved) return;
  if (_resumeInFlight) return _resumeInFlight;
  _resumeInFlight = (async () => {
    try {
      const { data, error } = await sb.auth.getSession();
      if (error || !data?.session) {
        const ref = await sb.auth.refreshSession().catch(() => ({ error: true }));
        if (ref?.error || !ref?.data?.session) {
          showToast('セッションが切れました。再ログインしてください', 'warn');
          if (typeof performAppLogout === 'function') await performAppLogout();
          return;
        }
      }
      const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (isOnline && (ui.syncStatusIcon === '⚠️' || !ui.realtimeChannel)) {
        _rtReconnectAttempts = 0;
        setupRealtimeAndVisibilitySync();
      }
      if (forceSync || (Date.now() - (ui.lastSyncAt || 0) > 30000)) {
        runBackgroundSyncSafely();
      }
      if (typeof loadNotifications === 'function') loadNotifications();
      if (typeof syncPushUi === 'function') syncPushUi({ allowAutoPopup: false });
      if (ui.tab === 'muse' && typeof museLoadAll === 'function') museLoadAll();
      if (typeof window.refreshTodayNowSlotSpotlight === 'function') window.refreshTodayNowSlotSpotlight();
    } catch (err) {
      console.warn('[handleAppResume]', err);
    } finally {
      _resumeInFlight = null;
    }
  })();
  return _resumeInFlight;
}

let visibilitySyncBound = false;
function setupRealtimeAndVisibilitySync() {
  teardownRealtimeSync();
  const mySeq = _rtChannelSeq;
  if (sb && typeof sb.channel === 'function') {
    try {
      let hasSubscribedOnce = false;
      let wasDisconnected = false;
      const ch = sb
        .channel(`choirlog-live-sync-${mySeq}`)
        .on('postgres_changes', { event: '*', schema: 'public' }, payload => {
          if (mySeq !== _rtChannelSeq || ch !== ui.realtimeChannel) return;
          const changed = applyRealtimePayloadToLocalDb(payload);
          if (changed) {
            ui.lastSyncAt = Date.now();
            scheduleSafeRenderFromRealtime(payload?.table || '');
          }
        });
      ui.realtimeChannel = ch;
      ch.subscribe(status => {
        if (mySeq !== _rtChannelSeq || ch !== ui.realtimeChannel) return;
        if (status === 'SUBSCRIBED') {
          if (_rtStableTimer) {
            clearTimeout(_rtStableTimer);
            _rtStableTimer = null;
          }
          _rtStableTimer = setTimeout(() => {
            _rtStableTimer = null;
            if (mySeq === _rtChannelSeq && ch === ui.realtimeChannel) {
              _rtReconnectAttempts = 0;
            }
          }, 5000);
          ui.syncStatusIcon = '⚡';
          if (typeof updateSyncStatusBadgeDom === 'function') updateSyncStatusBadgeDom();
          if (hasSubscribedOnce && wasDisconnected) {
            wasDisconnected = false;
            runBackgroundSyncSafely();
          }
          hasSubscribedOnce = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (_rtStableTimer) {
            clearTimeout(_rtStableTimer);
            _rtStableTimer = null;
          }
          if (hasSubscribedOnce) {
            wasDisconnected = true;
            ui.syncStatusIcon = '⚠️';
            if (typeof updateSyncStatusBadgeDom === 'function') updateSyncStatusBadgeDom();
            const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
            if (isOnline && currentUser && profile?.is_approved && _rtReconnectAttempts < 3 && !_rtReconnectTimer) {
              const delay = Math.min(15000, 2000 * Math.pow(2, _rtReconnectAttempts));
              _rtReconnectAttempts += 1;
              _rtReconnectTimer = setTimeout(() => {
                _rtReconnectTimer = null;
                if (mySeq !== _rtChannelSeq) return;
                if (currentUser && profile?.is_approved) setupRealtimeAndVisibilitySync();
              }, delay);
            }
          }
        }
      });
    } catch (_) {}
  }

  if (!visibilitySyncBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    visibilitySyncBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleAppResume({ forceSync: false });
      }
    });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        _rtReconnectAttempts = 0;
        handleAppResume({ forceSync: true });
      });
    }
  }
}

// ----------------------------------------------------------------------------
// 4. 権限判定・役割ラベル・メールアドレス補助
// ----------------------------------------------------------------------------
const SUB_ROLE_DEFS = [
  { id: 'president', label: '👑 部長', short: '部長' },
  { id: 'vicePresident', label: '⭐ 副部長', short: '副部長' }
];
function getSubRoles(p = profile) {
  return Array.isArray(p?.sub_roles) ? p.sub_roles.filter(Boolean) : [];
}
function hasSubRole(code, p = profile) {
  return getSubRoles(p).includes(code);
}
function isPresidentOrVice(p = profile) {
  return hasSubRole('president', p) || hasSubRole('vicePresident', p);
}
function isRetiredMember(m) {
  return m?.member_status === 'retired';
}
function isOnLeaveMember(m) {
  return m?.member_status === 'leave';
}
function formatLeaveDateLabel(d) {
  const s = String(d || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}/${m[2]}/${m[3]}` : '';
}
function isActiveMemberProfile(p = profile) {
  return Boolean(p && !isRetiredMember(p));
}
function isAdvisor(p = profile) {
  return Boolean(p?.role === 'advisor' && !isRetiredMember(p));
}
function isNonSingingStaffProfile(p = profile) {
  if (!p) return false;
  return ['advisor', 'trainer'].includes(p.role) || (p.role === 'accompanist' && !p.cohort);
}
function isAdvisorOrExternalStaff(p = profile) {
  return isActiveMemberProfile(p) && isNonSingingStaffProfile(p);
}
function isExternalLecturerProfile(p = profile) {
  return Boolean(p && !isRetiredMember(p) && (p.role === 'trainer' || (p.role === 'accompanist' && !p.cohort)));
}
function needsExternalLecturerSymbolSetup(p = profile) {
  return Boolean(isExternalLecturerProfile(p) && !String(p?.calendar_mark || '').trim());
}
function canPublishDirectly(p = profile) {
  return isAdvisorOrExternalStaff(p);
}
function canManageAdminTasks(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || p?.role === 'conductor' || isPresidentOrVice(p));
}
function canManageStageHistory(p = profile) {
  return canManageAdminTasks(p);
}
function canManageEvents(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['conductor', 'partLeader'].includes(p?.role) || isPresidentOrVice(p));
}
function canEditSongDatabase(p = profile) {
  return isAdvisorOrExternalStaff(p);
}
function canEditPlan(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['conductor', 'partLeader'].includes(p?.role) || isPresidentOrVice(p));
}
function canEditPartPlan(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['conductor', 'partLeader'].includes(p?.role) || isPresidentOrVice(p));
}
function canEditExercise(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['exercise', 'conductor'].includes(p?.role) || isPresidentOrVice(p));
}
function canManageMemberRoles(p = profile) {
  return isActiveMemberProfile(p) && (['advisor', 'conductor'].includes(p?.role) || isPresidentOrVice(p));
}
function canEditInstagramLink(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || p?.role === 'conductor' || isPresidentOrVice(p));
}
function canViewAllAbsenceNotes(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['conductor', 'partLeader'].includes(p?.role) || isPresidentOrVice(p));
}
function canViewAbsenceNote(absRow, p = profile) {
  if (canViewAllAbsenceNotes(p)) return true;
  const uid = currentUser?.id || '';
  if (!uid || !absRow) return false;
  return Boolean(absRow.member_id === uid || absRow.reported_by === uid);
}
function canProxyReportAbsence(p = profile) {
  return canViewAllAbsenceNotes(p);
}
function canExportAbsenceCsv(p = profile) {
  return canViewAllAbsenceNotes(p);
}
function canPublishDaySchedule(p = profile) {
  return canManageEvents(p);
}
function getSubRoleLabels(p = profile) {
  const subs = getSubRoles(p);
  return SUB_ROLE_DEFS.filter(d => subs.includes(d.id)).map(d => d.label);
}
function getFullRoleLabel(p = profile) {
  const base = getRoleLabel(p?.role);
  const subs = getSubRoleLabels(p);
  return subs.length ? `${subs.join('・')} / ${base}` : base;
}

/**
 * 役割コード（role）を表示用の日本語ラベルに変換する
 */
function getRoleLabel(role) {
  const map = {
    advisor: '🏫 顧問',
    trainer: '🗣️ ボイストレーナー',
    accompanist: '🎹 伴奏者',
    conductor: '🎼 学生指揮者',
    partLeader: '🎵 パーリー',
    exercise: '🤸 発声・体操担当',
    member: '🎤 一般部員'
  };
  return map[role] || '🎤 一般部員';
}

function getRoleIcon(role = profile?.role) {
  if (role === 'advisor') return '🏫';
  if (role === 'trainer') return '🗣️';
  if (role === 'accompanist') return '🎹';
  return '👤';
}

/**
 * メモが現在ログイン中のユーザーに閲覧可能かどうかを判定する（秘匿範囲一元ガード）
 */
function isMemoVisibleToCurrentUser(m) {
  if (!m || m.status === 'deleted') return false;
  if (m.scope === 'advisor_only') return isAdvisor();
  if (m.scope === 'personal') return Boolean(currentUser?.id && m.author_id === currentUser.id);
  return true;
}
const canViewMemo = isMemoVisibleToCurrentUser;

/**
 * メモを全体公開の練習予定・パート練メニュー・共有グループ表示へ引用可能か判定する（personal / advisor_only を完全除外）
 */
function isMemoQuotableToSharedPlan(m) {
  if (!m || m.status === 'deleted') return false;
  return m.scope !== 'personal' && m.scope !== 'advisor_only';
}

/**
 * 投稿者ID・部員IDから名簿上の最新の実名（nickname）を解決する（氏名修正を過去の投稿・欠席連絡にも自動反映）
 */
function resolveMemberDisplayName(userId, fallbackName = '部員') {
  if (userId) {
    if (currentUser?.id && userId === currentUser.id && profile?.nickname) {
      return String(profile.nickname).trim();
    }
    const membersArr = db.members || [];
    if (!db._memberNameMap || db._memberNameMapRef !== membersArr || db._memberNameMapLen !== membersArr.length) {
      const mp = new Map();
      membersArr.forEach(m => {
        if (m?.id && m?.nickname) mp.set(m.id, String(m.nickname).trim());
      });
      db._memberNameMap = mp;
      db._memberNameMapRef = membersArr;
      db._memberNameMapLen = membersArr.length;
    }
    const hit = db._memberNameMap.get(userId);
    if (hit) return hit;
  }
  return String(fallbackName || '部員').trim() || '部員';
}

/**
 * つぶやき・課題のピン留め／解決ステータスを変更できる権限（投稿者本人・学指揮・パーリー・顧問）
 */
function canManageMemo(m) {
  if (!m) return false;
  return Boolean((m.author_id && currentUser?.id && m.author_id === currentUser.id) || canEditPartPlan());
}

/**
 * @前のみのID入力時に学校ドメイン（設定値または既定値）を自動補完する
 */
function getSchoolEmailDomain() {
  if (typeof db !== 'undefined' && typeof db?.schoolEmailDomain === 'string' && db.schoolEmailDomain.trim().startsWith('@')) {
    return db.schoolEmailDomain.trim();
  }
  try {
    const saved = String(localStorage.getItem('choirlog_school_email_domain') || '').trim();
    if (saved.startsWith('@')) return saved;
  } catch (_) {}
  return SCHOOL_EMAIL_DOMAIN;
}

function normalizeSchoolEmail(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v.includes('@')) return v;
  return `${v}${getSchoolEmailDomain()}`;
}

// ----------------------------------------------------------------------------
// 5. 日付・時刻ユーティリティ（#21 Asia/Tokyo 基準へ完全統一・月末オーバーフロー防止）
// ----------------------------------------------------------------------------

function getJstNowParts(nowMs = Date.now()) {
  const baseMs = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const jst = new Date(baseMs + JST_OFFSET_MS);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
    hours: jst.getUTCHours(),
    minutes: jst.getUTCMinutes(),
    seconds: jst.getUTCSeconds(),
    weekday: jst.getUTCDay()
  };
}

function getTodayISO(nowMs = Date.now()) {
  const p = getJstNowParts(nowMs);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function offsetDateISO(days, baseIso = null) {
  const base = String(baseIso || getTodayISO()).slice(0, 10);
  const parts = base.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return getTodayISO();
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Math.trunc(Number(days) || 0)));
  return dt.toISOString().slice(0, 10);
}

/**
 * 月単位の加減算で月末日クランプを行う（例: 2026-01-31 + 1ヶ月 -> 2026-02-28、3/3への繰り上がり防止）
 */
function addMonthsClampedISO(baseIso, deltaMonths) {
  const base = String(baseIso || getTodayISO()).slice(0, 10);
  const parts = base.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return '';
  const mDelta = Math.trunc(Number(deltaMonths) || 0);
  const totalMonths = (parts[0] * 12) + (parts[1] - 1) + mDelta;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(parts[2], lastDay);
  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function formatTodayHeader(nowMs = Date.now()) {
  const p = getJstNowParts(nowMs);
  const w = ['日', '月', '火', '水', '木', '金', '土'][p.weekday];
  return `${p.month}/${p.day}(${w})`;
}

function toLocalDateISO(iso) {
  if (!iso) return '';
  const s = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    return s.slice(0, 10);
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return getTodayISO(d.getTime());
  }
  return s.slice(0, 10);
}

function formatShortDate(iso) {
  if (!iso) return '未定';
  const p = toLocalDateISO(iso).split('-');
  return p.length === 3 ? `${Number(p[1])}/${Number(p[2])}` : String(iso);
}

function formatJPDate(iso) {
  if (!iso) return '日付未定';
  const clean = toLocalDateISO(iso);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return String(iso);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (Number.isNaN(dt.getTime())) return String(iso);
  const w = ['日', '月', '火', '水', '木', '金', '土'][dt.getUTCDay()];
  return `${dt.getUTCFullYear()}年${dt.getUTCMonth() + 1}月${dt.getUTCDate()}日(${w})`;
}

function nowTimeStr(nowMs = Date.now()) {
  const p = getJstNowParts(nowMs);
  return `${String(p.hours).padStart(2, '0')}:${String(p.minutes).padStart(2, '0')}`;
}

function getNowJstMinutes(nowMs = Date.now()) {
  const p = getJstNowParts(nowMs);
  return p.hours * 60 + p.minutes;
}

function daysUntilFromBase(iso, baseTodayIso = null) {
  if (!iso) return 999;
  const targetClean = toLocalDateISO(iso);
  const baseClean = String(baseTodayIso || getTodayISO()).slice(0, 10);
  const t = targetClean.split('-').map(Number);
  const b = baseClean.split('-').map(Number);
  if (t.length !== 3 || b.length !== 3 || t.some(n => !Number.isFinite(n)) || b.some(n => !Number.isFinite(n))) {
    return 999;
  }
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
}

function daysUntil(iso) {
  return daysUntilFromBase(iso, getTodayISO());
}

function countdownBadge(days) {
  if (days === 0) return { text: '本日！', cls: 'bg-rose-600 text-white' };
  if (days < 0) return { text: `${Math.abs(days)}日前終了`, cls: 'bg-slate-200 text-slate-700' };
  if (days <= 7) return { text: `あと${days}日`, cls: 'bg-rose-600 text-white' };
  if (days <= 21) return { text: `あと${days}日`, cls: 'bg-amber-400 text-navy-950' };
  return { text: `あと${days}日`, cls: 'bg-indigo-600 text-white' };
}

function timeToMin(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(String(hhmm))) return 0;
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function getFiscalYearFromISO(dateISO) {
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(String(dateISO || '').trim());
  if (!m) return getCurrentFiscalYear();
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return mo >= 4 ? y : y - 1;
}

function getCurrentFiscalYear() {
  const parts = getTodayISO().split('-').map(Number);
  const y = parts[0] || new Date().getFullYear();
  const mo = parts[1] || (new Date().getMonth() + 1);
  return mo >= 4 ? y : y - 1;
}

function minToTime(totalMin) {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Number(totalMin) || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDur(start, end) {
  const diff = timeToMin(end) - timeToMin(start);
  if (diff <= 0) return '';
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return h > 0 ? (m > 0 ? `${h}時間${m}分` : `${h}時間`) : `${m}分`;
}

// ----------------------------------------------------------------------------
// 6. 曲・本番・予定・小節パース系ヘルパー
// ----------------------------------------------------------------------------
function getActiveSongs() {
  return (db.songs || []).filter(s => s.active !== false);
}

function getArchivedSongs() {
  return (db.songs || []).filter(s => s.active === false);
}

/**
 * 曲詳細・履歴ページへ安全に遷移する（過去の非表示曲の場合は自動で履歴タブに切り替えて開く）
 */
function openSongDetailTab(songId) {
  if (!songId) return;
  const target = (db.songs || []).find(s => s.id === songId);
  ui.selectedSongId = songId;
  ui.songIssueFilter = 'all_view';
  if (target) {
    if (target.active === false && ui.songListScope === 'active') {
      ui.songListScope = 'archived';
    } else if (target.active !== false && ui.songListScope === 'archived') {
      ui.songListScope = 'active';
    }
  }
  ui.tab = 'songs';
  if (typeof renderView === 'function') renderView();
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/**
 * [#15] 英語のSupabase/ネットワーク生エラーをユーザー向けの分かりやすい日本語へ変換する
 */
function formatErrorJP(err, fallback = '通信または処理に失敗しました') {
  if (!err) return fallback;
  const raw = typeof err === 'string' ? err : String(err?.message || err?.error_description || err?.error || '');
  const s = raw.trim();
  if (!s) return fallback;
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(s) && !/^TypeError:|^SyntaxError:/i.test(s)) {
    return s;
  }
  if (/Failed to fetch|NetworkError|Load failed|fetch failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK/i.test(s)) {
    return '通信できませんでした。電波状況を確認してもう一度お試しください。';
  }
  if (/AbortError|timed?\s*out|504|522|524/i.test(s)) {
    return 'サーバーからの応答がタイムアウトしました。少し待ってから再試行してください。';
  }
  if (/JWT expired|invalid claim|refresh_token_not_found|not authenticated|PGRST301/i.test(s)) {
    return 'ログインの有効期限が切れました。再度ログインしてください。';
  }
  if (/parent_id.*milestones|milestones.*parent_id/i.test(s)) {
    return '小マイルストーン用のDB更新（20261225010000_v20_70_sub_milestones.sql）を先にSupabase SQL Editorで実行してください。';
  }
  if (/row-level security|permission denied|insufficient_privilege|42501/i.test(s)) {
    return 'この操作を行う権限がありません。';
  }
  if (/duplicate key|unique constraint|23505/i.test(s)) {
    return '同じデータがすでに登録されています。';
  }
  if (/Invalid login credentials/i.test(s)) {
    return 'メールアドレス（ID）またはパスワードが正しくありません。';
  }
  if (/User already registered/i.test(s)) {
    return 'このメールアドレス（ID）はすでに登録されています。ログイン画面からお入りください。';
  }
  return `${fallback}（${s.slice(0, 100)}）`;
}

/**
 * 初期ロード枠（直近300件）より過去の曲別つぶやき・録音をオンデマンドで全件取得してマージする
 * [#15] 読込中・失敗（再試行可能）・完了の3状態を db.songMemoLoadState に保持
 */
async function ensureSongMemosLoaded(songId, { forceRetry = false } = {}) {
  if (!sb || !songId || db.allMemosLoaded) return false;
  db.fetchedSongMemoIds = db.fetchedSongMemoIds || {};
  db.songMemoLoadState = db.songMemoLoadState || {};
  db.songMemoLoadError = db.songMemoLoadError || {};
  if (!forceRetry && (db.fetchedSongMemoIds[songId] === true || db.fetchedSongMemoIds[songId] === 'loading')) {
    return false;
  }
  db.fetchedSongMemoIds[songId] = 'loading';
  db.songMemoLoadState[songId] = 'loading';
  delete db.songMemoLoadError[songId];
  try {
    const { data, error } = await sb
      .from('memos')
      .select('*')
      .eq('song_id', songId)
      .order('created_at', { ascending: false })
      .limit(1500);
    if (error || !Array.isArray(data)) {
      delete db.fetchedSongMemoIds[songId];
      db.songMemoLoadState[songId] = 'error';
      db.songMemoLoadError[songId] = formatErrorJP(error, '過去のつぶやきを取得できませんでした');
      return 'error';
    }
    db.fetchedSongMemoIds[songId] = true;
    db.songMemoLoadState[songId] = 'loaded';
    if (!data.length) return false;
    const known = new Set((db.memos || []).map(m => m.id));
    const added = data.filter(m => m && !known.has(m.id) && isMemoVisibleToCurrentUser(m));
    if (!added.length) return false;
    db.memos = [...(db.memos || []), ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
    return true;
  } catch (err) {
    delete db.fetchedSongMemoIds[songId];
    db.songMemoLoadState[songId] = 'error';
    db.songMemoLoadError[songId] = formatErrorJP(err, '過去のつぶやきを取得できませんでした');
    return 'error';
  }
}

/**
 * 過去つぶやき・録音アーカイブ検索を開いた際、直近300件より古い履歴も一括補完する
 * [#15] 2000件上限到達フラグ（archiveMemosHitLimit）と3状態（loading/loaded/error）を記録
 */
const ARCHIVE_MEMOS_FETCH_LIMIT = 2000;
async function ensureAllArchiveMemosLoaded({ forceRetry = false } = {}) {
  if (!sb) return false;
  if (!forceRetry && (db.allMemosLoaded || db.archiveMemosLoadState === 'loading')) return false;
  db.archiveMemosLoadState = 'loading';
  db.archiveMemosLoadError = '';
  try {
    const { data, error } = await sb
      .from('memos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(ARCHIVE_MEMOS_FETCH_LIMIT);
    if (error || !Array.isArray(data)) {
      db.allMemosLoaded = false;
      db.archiveMemosLoadState = 'error';
      db.archiveMemosLoadError = formatErrorJP(error, '過去アーカイブの取得に失敗しました');
      return 'error';
    }
    db.allMemosLoaded = true;
    db.archiveMemosLoadState = 'loaded';
    db.archiveMemosHitLimit = data.length >= ARCHIVE_MEMOS_FETCH_LIMIT;
    db.archiveMemosHasMoreOlder = db.archiveMemosHitLimit;
    if (!data.length) return false;
    const known = new Set((db.memos || []).map(m => m.id));
    const added = data.filter(m => m && !known.has(m.id) && isMemoVisibleToCurrentUser(m));
    if (!added.length) return db.archiveMemosHitLimit;
    db.memos = [...(db.memos || []), ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
    return true;
  } catch (err) {
    db.allMemosLoaded = false;
    db.archiveMemosLoadState = 'error';
    db.archiveMemosLoadError = formatErrorJP(err, '過去アーカイブの取得に失敗しました');
    return 'error';
  }
}

/**
 * 2,000件上限よりさらに古いアーカイブ履歴を追加ページング取得する
 */
async function loadOlderArchiveMemosPage(pageSize = 500) {
  if (!sb) return { added: 0, hasMore: false };
  const cur = Array.isArray(db.memos) ? db.memos : [];
  let oldestCreatedAt = '';
  for (const m of cur) {
    const ts = String(m?.created_at || '');
    if (ts && (!oldestCreatedAt || ts < oldestCreatedAt)) oldestCreatedAt = ts;
  }
  if (!oldestCreatedAt) {
    db.archiveMemosHasMoreOlder = false;
    return { added: 0, hasMore: false };
  }
  const lim = Math.max(50, Math.min(1000, Number(pageSize) || 500));
  const { data, error } = await sb
    .from('memos')
    .select('*')
    .lt('created_at', oldestCreatedAt)
    .order('created_at', { ascending: false })
    .limit(lim);
  if (error || !Array.isArray(data)) {
    throw error || new Error('古い履歴の取得に失敗しました');
  }
  const known = new Set(cur.map(m => m.id));
  const added = data.filter(m => m && !known.has(m.id) && isMemoVisibleToCurrentUser(m));
  if (added.length) {
    db.memos = [...cur, ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
  }
  const hasMore = data.length >= lim;
  db.archiveMemosHasMoreOlder = hasMore;
  if (!hasMore) db.archiveMemosHitLimit = false;
  return { added: added.length, hasMore };
}

function getSongAttrs(songId) {
  const raw = (db.songAttrs && db.songAttrs[songId]) || {};
  const references = Array.isArray(raw.references)
    ? raw.references
        .filter(r => r && r.id !== '__meta__' && r.kind !== 'meta')
        .map((r, idx) => ({
          id: String(r?.id || `sref_${idx + 1}`),
          label: String(r?.label || '').trim(),
          url: String(r?.url || '').trim(),
          note: String(r?.note || '').trim()
        }))
        .filter(r => /^https?:\/\//i.test(r.url))
    : [];
  const folderRaw = String(raw.folderUrl || '').trim();
  return {
    suiteName: String(raw.suiteName || '').trim(),
    suiteOrder: Number(raw.suiteOrder) > 0 ? Number(raw.suiteOrder) : null,
    lyricist: String(raw.lyricist || '').trim(),
    accompaniment: String(raw.accompaniment || '').trim(),
    repertoireId: String(raw.repertoireId || '').trim(),
    folderUrl: /^https?:\/\//i.test(folderRaw) ? folderRaw : '',
    references
  };
}

function getAllSuiteNames() {
  const set = new Set();
  (db.songs || []).forEach(s => {
    const sn = getSongAttrs(s.id).suiteName;
    if (sn) set.add(sn);
  });
  return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
}

function sortSongsBySuite(songs) {
  return [...(songs || [])].sort((a, b) => {
    const aa = getSongAttrs(a.id);
    const bb = getSongAttrs(b.id);
    if (aa.suiteName && !bb.suiteName) return -1;
    if (!aa.suiteName && bb.suiteName) return 1;
    if (aa.suiteName !== bb.suiteName) return aa.suiteName.localeCompare(bb.suiteName, 'ja');
    const oa = aa.suiteOrder ?? 9999;
    const ob = bb.suiteOrder ?? 9999;
    if (oa !== ob) return oa - ob;
    return String(a.title || '').localeCompare(String(b.title || ''), 'ja');
  });
}

function formatAccompanimentLabel(val) {
  const map = {
    acapella: '🎤 無伴奏',
    piano: '🎹 ピアノ伴奏',
    other: '🎻 その他伴奏'
  };
  return map[val] || '';
}

function getSongParts(song) {
  return (song && Array.isArray(song.parts) && song.parts.length) ? song.parts : [...PARTS];
}

function getMajorPartGroupsForSong(song) {
  const parts = getSongParts(song);
  const groups = [];
  parts.forEach(pt => {
    let g = '';
    for (const [label, list] of Object.entries(ALL_GROUP_PARTS)) {
      if (list.includes(pt)) { g = label.replace('群', ''); break; }
    }
    if (!g) {
      if (pt.includes('ソプラノ')) g = 'ソプラノ';
      else if (pt.includes('メゾ')) g = 'メゾ';
      else if (pt.includes('アルト')) g = 'アルト';
      else if (pt.includes('テノール') || pt.includes('テナー')) g = 'テノール';
      else if (pt.includes('バリトン')) g = 'バリトン';
      else if (pt.includes('バス')) g = 'バス';
      else g = pt;
    }
    if (g && !groups.includes(g)) groups.push(g);
  });
  return groups;
}

function getEventsList() {
  if (db.eventsInitialized || (Array.isArray(db.events) && db.events.length)) {
    return [...(db.events || [])].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  }
  const map = new Map();
  getActiveSongs().forEach(s => {
    const key = `${s.event_name || '本番ステージ'}__${String(s.target_date || '').slice(0, 10)}`;
    if (!map.has(key)) {
      map.set(key, {
        id: `auto_${key}`,
        name: s.event_name || '本番ステージ',
        date: String(s.target_date || offsetDateISO(30)).slice(0, 10),
        venue: '',
        note: '',
        songIds: []
      });
    }
    map.get(key).songIds.push(s.id);
  });
  return [...map.values()].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}

function getNextEvent() {
  const list = getEventsList().filter(ev => !isPartialMemberEvent(ev));
  if (!list.length) return null;
  const upcoming = list.filter(ev => daysUntil(ev.date) >= 0);
  return upcoming[0] || list[list.length - 1];
}

/**
 * 直近の次回本番日に同日開催の本番が複数ある場合も含め、次回本番一覧をすべて返す
 */
function getNextEvents() {
  const list = getEventsList().filter(ev => !isPartialMemberEvent(ev));
  if (!list.length) return [];
  const upcoming = list.filter(ev => daysUntil(ev.date) >= 0);
  if (!upcoming.length) return [];
  const firstDate = String(upcoming[0].date || '').slice(0, 10);
  return upcoming.filter(ev => String(ev.date || '').slice(0, 10) === firstDate);
}

function getNextEventForSong(songId) {
  const upcoming = getEventsList().filter(ev => ev?.date && !isPartialMemberEvent(ev) && daysUntil(ev.date) >= 0);
  if (!upcoming.length) return null;
  if (songId) {
    const hit = upcoming.find(ev =>
      (Array.isArray(ev.songIds) && ev.songIds.includes(songId)) ||
      (Array.isArray(ev.stages) && ev.stages.some(st => Array.isArray(st?.songIds) && st.songIds.includes(songId)))
    );
    if (hit) return hit;
  }
  return upcoming[0] || null;
}

function getDefaultMilestoneDueDate(songId) {
  const ev = getNextEventForSong(songId);
  return ev?.date ? String(ev.date).slice(0, 10) : '';
}

function doesMusicalPartMatchTarget(memberPart, targetPart) {
  const mp = String(memberPart || '').trim();
  const tp = String(targetPart || '').trim();
  if (!mp || mp === '__none__') return false;
  if (!tp || tp === '全体') return true;
  if (mp === tp || mp.startsWith(tp) || tp.startsWith(mp)) return true;
  if (tp.startsWith('メゾ') && (mp.startsWith('メゾ') || mp.startsWith('ソプラノ') || mp.startsWith('アルト'))) return true;
  if (mp.startsWith('メゾ') && ['ソプラノ', 'アルト', '女声'].includes(tp)) return true;
  if (tp.startsWith('バリトン') && (mp.startsWith('バリトン') || mp.startsWith('テノール') || mp.startsWith('バス'))) return true;
  if (mp.startsWith('バリトン') && ['テノール', 'バス', '男声'].includes(tp)) return true;
  if (tp === '女声' && (mp.startsWith('ソプラノ') || mp.startsWith('メゾ') || mp.startsWith('アルト'))) return true;
  if (tp === '男声' && (mp.startsWith('テノール') || mp.startsWith('バリトン') || mp.startsWith('バス'))) return true;
  return false;
}

function canToggleMusicalTask(task, opts = {}) {
  if (!task || !profile?.is_approved) return false;
  if ((profile.member_status || 'active') !== 'active') return false;
  const rev = String(task.review_status || 'approved');
  if (rev !== 'approved') return false;
  const isLeaderOrStaff = (typeof canEditPartPlan === 'function' && canEditPartPlan())
    || (typeof canManageAdminTasks === 'function' && canManageAdminTasks());
  if (isLeaderOrStaff) return true;
  if (opts.isArchivedSong) return false;
  const songObj = task.song_id ? (db.songs || []).find(s => String(s.id) === String(task.song_id)) : null;
  if (songObj && songObj.active === false) return false;

  const songParts = (profile.song_parts && typeof profile.song_parts === 'object') ? profile.song_parts : {};
  const sp = (task.song_id && Object.prototype.hasOwnProperty.call(songParts, task.song_id))
    ? String(songParts[task.song_id] || '').trim()
    : '';
  if (sp === '__none__') return false;

  const targetPart = String(task.part || '').trim() || '全体';
  if (targetPart === '全体') return true;
  if (sp) return doesMusicalPartMatchTarget(sp, targetPart);
  if (profile.part) return doesMusicalPartMatchTarget(profile.part, targetPart);
  return Object.values(songParts).some(val => doesMusicalPartMatchTarget(val, targetPart));
}

async function toggleMusicalTaskStatusInSupabase(taskId, nextDone) {
  if (!sb || !taskId) return { ok: false, error: '未接続です' };
  const target = (db.tasks || []).find(x => String(x.id) === String(taskId));
  if (!target) return { ok: false, error: '課題が見つかりません' };
  if (!canToggleMusicalTask(target)) {
    return { ok: false, error: '自分の担当パート（または全体）の課題のみ完了チェックできます' };
  }
  const desiredStatus = nextDone ? 'done' : 'open';
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const rpcRes = await sb.rpc('toggle_musical_task_status', {
    p_task_id: taskId,
    p_done: Boolean(nextDone)
  });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      return { ok: false, error: rpcRes.data.error || '課題の更新に失敗しました' };
    }
    if (rpcRes.data.task && typeof rpcRes.data.task === 'object') {
      Object.assign(target, rpcRes.data.task);
    } else {
      target.status = desiredStatus;
      target.updated_at = new Date().toISOString();
    }
    return { ok: true, task: target };
  }
  const errText = String(rpcRes.error?.message || rpcRes.error?.code || '');
  if (rpcRes.error && !/toggle_musical_task_status|PGRST202|42883|schema cache/i.test(errText)) {
    return { ok: false, error: rpcRes.error.message || '更新に失敗しました' };
  }
  const patch = { status: desiredStatus, updated_at: new Date().toISOString() };
  const updRes = await sb.from('tasks').update(patch).eq('id', taskId).select('id');
  if (updRes.error) {
    return { ok: false, error: updRes.error.message || '権限がないかDBマイグレーション未適用です' };
  }
  try {
    assertAffectedRows(updRes, 1, '対象課題が見つからないか、更新の権限がありません');
  } catch (e) {
    return { ok: false, error: e.message || '更新に失敗しました' };
  }
  Object.assign(target, patch);
  return { ok: true, task: target };
}

function getSongByIdMap() {
  const list = Array.isArray(db.songs) ? db.songs : [];
  if (db._songsMapRef === list && db._songsMapLen === list.length && db._songsByIdMap instanceof Map) {
    return db._songsByIdMap;
  }
  const map = new Map();
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s && s.id != null) map.set(String(s.id), s);
  }
  db._songsMapRef = list;
  db._songsMapLen = list.length;
  db._songsByIdMap = map;
  return map;
}

function getEventSongs(ev, songsById = null) {
  if (!ev) return [];
  let ids = Array.isArray(ev.songIds) ? ev.songIds : [];
  if (!ids.length && Array.isArray(ev.stages) && ev.stages.length) {
    const seen = new Set();
    ids = [];
    ev.stages.forEach(st => {
      (Array.isArray(st?.songIds) ? st.songIds : []).forEach(id => {
        if (id && !seen.has(id)) { seen.add(id); ids.push(id); }
      });
    });
  }
  const songMap = songsById instanceof Map ? songsById : getSongByIdMap();
  return ids.map(id => songMap.get(String(id))).filter(Boolean);
}

function getWeekdayIndex(dateIso = getTodayISO()) {
  const clean = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return -1;
  const p = clean.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return Number.isNaN(d.getTime()) ? -1 : d.getUTCDay();
}

function getWeekdayJP(dateIso = getTodayISO()) {
  const idx = getWeekdayIndex(dateIso);
  return idx >= 0 ? ['日', '月', '火', '水', '木', '金', '土'][idx] : '';
}

function isRegularOffDay(dateIso = getTodayISO()) {
  return REGULAR_OFF_WEEKDAYS.includes(getWeekdayIndex(dateIso));
}

function getDefaultPracticeWindow(dateIso = getTodayISO()) {
  const w = getWeekdayIndex(dateIso);
  if (w === 0 || w === 6) {
    return { start: '09:30', end: '12:30', label: '土日 09:30〜12:30' };
  }
  return { start: '15:35', end: '17:00', label: '6限後 15:35〜17:00' };
}

function isExplicitOffPlan(dp) {
  if (!dp || typeof dp !== 'object') return false;
  const noSlots = !Array.isArray(dp.timetable) || dp.timetable.length === 0;
  if (!noSlots) return false;
  const g = String(dp.goal || '').trim();
  if (!g) return false;
  if (g.startsWith('🌿')) return true;
  if (/(休み明け|オフ明け)/.test(g)) return false;
  return /(練習なし|練習休み|練習お休み|本日は休み|部活なし|部活休み|テスト休み|臨時休|OFF\b|オフ\b)/i.test(g);
}

function normalizeOffPlanGoal(rawGoal) {
  const clean = String(rawGoal || '').trim();
  if (!clean) return '🌿 本日は練習休み（OFF）';
  if (clean.startsWith('🌿')) return clean;
  if (isExplicitOffPlan({ timetable: [], goal: clean })) return `🌿 ${clean}`;
  return `🌿 練習休み（${clean}）`;
}

/**
 * Googleカレンダー自動生成かつ未編集のまま、同日の practice/off カレンダー予定が無くなった孤児 daily_plans か判定
 */
function isOrphanGcalAutoDailyPlan(dateIso, dpArg = null) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = dpArg || (db.dailyPlans && db.dailyPlans[clean]);
  if (!p || typeof p !== 'object') return false;
  if (String(p.updated_by || '') !== 'Googleカレンダー連携') return false;
  if (Array.isArray(p.timetable) && p.timetable.length > 0) return false;
  if (String(p.actual_log || '').trim()) return false;
  if (p.day_schedule && typeof p.day_schedule === 'object' && !Array.isArray(p.day_schedule) && Object.keys(p.day_schedule).length > 0) return false;
  if (p.part_plans && typeof p.part_plans === 'object' && Object.values(p.part_plans).some(v => String(v || '').trim())) return false;

  const syncList = Array.isArray(db.calendarSyncItems) ? db.calendarSyncItems : [];
  const sameDayItems = syncList.filter(it => it && String(it.target_date || '').slice(0, 10) === clean);
  const hasActivePracticeOrOff = sameDayItems.some(it =>
    it.sync_state !== 'ignored' &&
    it.sync_state !== 'calendar_deleted' &&
    (it.item_kind === 'practice' || it.item_kind === 'off')
  );
  if (hasActivePracticeOrOff) return false;
  if (sameDayItems.length > 0) return true;
  if (typeof offsetDateISO === 'function' && clean >= offsetDateISO(-28) && clean <= offsetDateISO(70) && syncList.length > 0) {
    return true;
  }
  return false;
}
window.isOrphanGcalAutoDailyPlan = isOrphanGcalAutoDailyPlan;

/**
 * Googleカレンダー自動連携で予定タイトルが daily_plans.goal へ自動混入したものか判定する
 * （例：「初詣企画」などカレンダー予定名がそのまま「今日の練習ゴール」として残っているケースを除外）
 */
function isAutoGeneratedCalendarGoal(dateIso, dpArg = null) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = dpArg || (db.dailyPlans && db.dailyPlans[clean]);
  if (!p || typeof p !== 'object') return false;
  const rawGoal = String(p.goal || '').trim();
  if (!rawGoal || rawGoal.startsWith('🌿')) return false;

  const isGcalSource = String(p.updated_by || '') === 'Googleカレンダー連携' ||
    String(p.source_note || '').includes('[Googleカレンダー連携]');
  const syncList = Array.isArray(db.calendarSyncItems) ? db.calendarSyncItems : [];
  const sameDayItems = syncList.filter(it =>
    it && String(it.target_date || '').slice(0, 10) === clean &&
    it.sync_state !== 'ignored' && it.sync_state !== 'calendar_deleted'
  );
  const norm = s => String(s || '').replace(/[\u3000\s]+/g, '').trim();
  const goalNorm = norm(rawGoal);
  const goalParts = rawGoal.split(/\s*／\s*/).map(norm).filter(Boolean);

  // 同日の企画・一部部員予定のタイトルそのままがゴールに入っている場合（タイムテーブル未入力またはカレンダー連携由来）
  const nonPracticeTitles = new Set(
    sameDayItems
      .filter(it => it.item_kind === 'project' || it.item_kind === 'partial' || it.item_kind === 'other')
      .map(it => norm(it.summary))
      .filter(Boolean)
  );
  const hasManualTimetable = Array.isArray(p.timetable) && p.timetable.length > 0;
  if (nonPracticeTitles.size > 0 && (isGcalSource || !hasManualTimetable)) {
    if (nonPracticeTitles.has(goalNorm)) return true;
    if (goalParts.length > 0 && goalParts.every(part => nonPracticeTitles.has(part))) return true;
  }

  // Googleカレンダー自動生成レコードで、カレンダー予定タイトルそのままが goal に入っている場合
  if (isGcalSource) {
    const allCalTitles = new Set(sameDayItems.map(it => norm(it.summary)).filter(Boolean));
    const noteBody = String(p.source_note || '').replace(/^\[Googleカレンダー連携\]\s*/, '').trim();
    if (noteBody) {
      noteBody.split(/\s*／\s*/).forEach(seg => {
        const cleaned = seg.replace(/（@[^）]*）\s*$/, '').replace(/^\d{1,2}:\d{2}[〜~\-]\d{1,2}:\d{2}\s*/, '').trim();
        if (cleaned) allCalTitles.add(norm(cleaned));
      });
    }
    if (allCalTitles.size > 0) {
      if (allCalTitles.has(goalNorm)) return true;
      if (goalParts.length > 0 && goalParts.every(part => allCalTitles.has(part))) return true;
    }
  }
  return false;
}
window.isAutoGeneratedCalendarGoal = isAutoGeneratedCalendarGoal;

function getEffectivePracticeGoal(dateIso, dpArg = null) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = dpArg || (db.dailyPlans && db.dailyPlans[clean]);
  if (!p || typeof p !== 'object') return '';
  if (isAutoGeneratedCalendarGoal(clean, p)) return '';
  return String(p.goal || '');
}
window.getEffectivePracticeGoal = getEffectivePracticeGoal;

function hasActivePracticePlan(dateIso = getTodayISO()) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = db.dailyPlans && db.dailyPlans[clean];
  if (isExplicitOffPlan(p)) return false;
  const syncItems = typeof getCalendarSyncActivitiesOnDate === 'function' ? getCalendarSyncActivitiesOnDate(clean) : [];
  const hasCalPractice = syncItems.some(it => it.item_kind === 'practice');
  const hasCalProject = syncItems.some(it => it.item_kind === 'project');
  const isProjectOnlyCalendarDay = hasCalProject && !hasCalPractice;
  if (hasCalPractice) return true;
  if (p && !isOrphanGcalAutoDailyPlan(clean, p)) {
    if (Array.isArray(p.timetable) && p.timetable.length > 0) return true;
    if (getEffectivePracticeGoal(clean, p).trim()) return true;
    if (p.part_plans && Object.values(p.part_plans).some(v => String(v || '').trim())) return true;
    if (!isProjectOnlyCalendarDay && p.day_schedule && typeof p.day_schedule === 'object' && !Array.isArray(p.day_schedule) && Object.keys(p.day_schedule).length > 0) return true;
    if (!isProjectOnlyCalendarDay && ['pending', 'approved', 'revision'].includes(p.status)) return true;
  }
  const ex = db.exercises && db.exercises[clean];
  if (ex) {
    if (Array.isArray(ex.items) && ex.items.length > 0) return true;
    if (['pending', 'approved', 'revision'].includes(ex.status)) return true;
  }
  return false;
}

function isCalendarManagedEmptyOffDay(dateIso = getTodayISO()) {
  const cfg = db.googleSyncConfig;
  if (!cfg || typeof cfg !== 'object' || !cfg.bridgeConfigured || !cfg.lastSyncedAt) return false;
  if (cfg.treatEmptyCalendarDaysAsOff === false) return false;
  const clean = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  const minD = String(cfg.syncedRangeMin || '').slice(0, 10);
  const maxD = String(cfg.syncedRangeMax || '').slice(0, 10);
  if (minD && clean < minD) return false;
  if (maxD && clean > maxD) return false;
  if (!minD && clean < getTodayISO()) return false;
  if (hasActivePracticePlan(clean)) return false;
  if (typeof getEventsOnDate === 'function' && getEventsOnDate(clean).length > 0) return false;
  return true;
}
window.isCalendarManagedEmptyOffDay = isCalendarManagedEmptyOffDay;

function isEffectiveOffDay(dateIso = getTodayISO()) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = db.dailyPlans && db.dailyPlans[clean];
  if (isExplicitOffPlan(p)) return true;
  if (isCalendarManagedEmptyOffDay(clean)) return true;
  return isRegularOffDay(clean) && !hasActivePracticePlan(clean);
}

const _loadedExtraPlanWindows = new Set();
const _inFlightExtraPlanWindows = new Map();
async function ensurePracticeDateLoaded(dateIso) {
  if (!sb) return false;
  const clean = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  if (clean >= offsetDateISO(-28) && clean <= offsetDateISO(70)) return false;
  const monthKey = clean.slice(0, 7);
  if (_loadedExtraPlanWindows.has(monthKey)) return false;
  if (_inFlightExtraPlanWindows.has(monthKey)) return _inFlightExtraPlanWindows.get(monthKey);
  const startIso = `${monthKey}-01`;
  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endIso = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
  const reqPromise = (async () => {
    try {
      const [dpRes, exRes, calRes] = await Promise.all([
        sb.from('daily_plans').select('*').gte('date', startIso).lte('date', endIso),
        sb.from('exercises').select('*').gte('date', startIso).lte('date', endIso),
        sb.from('calendar_sync_items').select('*').gte('target_date', startIso).lte('target_date', endIso)
      ]);
      let changed = false;
      if (!dpRes?.error && Array.isArray(dpRes?.data)) {
        dpRes.data.forEach(p => {
          if (p?.date) {
            db.dailyPlans[String(p.date).slice(0, 10)] = p;
            changed = true;
          }
        });
      }
      if (!exRes?.error && Array.isArray(exRes?.data)) {
        exRes.data.forEach(e => {
          if (e?.date) {
            db.exercises[String(e.date).slice(0, 10)] = e;
            changed = true;
          }
        });
      }
      if (!calRes?.error && Array.isArray(calRes?.data) && calRes.data.length) {
        const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
        calRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
        db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
        changed = true;
      }
      if (!dpRes?.error && !exRes?.error && !calRes?.error) {
        _loadedExtraPlanWindows.add(monthKey);
      }
      return changed;
    } catch (_) {
      return false;
    } finally {
      _inFlightExtraPlanWindows.delete(monthKey);
    }
  })();
  _inFlightExtraPlanWindows.set(monthKey, reqPromise);
  return reqPromise;
}
window.ensurePracticeDateLoaded = ensurePracticeDateLoaded;

function getNextPracticeDateISO(fromIso = getTodayISO()) {
  const baseClean = String(fromIso || getTodayISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseClean)) return baseClean;
  if (!isEffectiveOffDay(baseClean)) return baseClean;
  for (let i = 1; i <= 14; i++) {
    const iso = offsetDateISO(i, baseClean);
    if (!isEffectiveOffDay(iso)) return iso;
  }
  return baseClean;
}

function extractTimeWindowFromCalendarText(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const m = s.match(/([01]?\d|2[0-3]):([0-5]\d)\s*[〜~\-–—－]\s*([01]?\d|2[0-3]):([0-5]\d)/);
  if (!m) return null;
  const sh = String(Number(m[1])).padStart(2, '0');
  const sm = m[2];
  const eh = String(Number(m[3])).padStart(2, '0');
  const em = m[4];
  const start = `${sh}:${sm}`;
  const end = `${eh}:${em}`;
  if (end <= start) return null;
  return { start, end };
}
if (typeof window !== 'undefined') window.extractTimeWindowFromCalendarText = extractTimeWindowFromCalendarText;

function resolveCalendarPracticeWindow(dateISO, syncItems = null) {
  const d = String(dateISO || '').slice(0, 10);
  const srcList = Array.isArray(syncItems)
    ? syncItems
    : (typeof db !== 'undefined' && Array.isArray(db?.calendarSyncItems) ? db.calendarSyncItems : []);
  const activeItems = srcList.filter(it =>
    it &&
    String(it.target_date || '').slice(0, 10) === d &&
    it.sync_state !== 'ignored' &&
    it.sync_state !== 'calendar_deleted'
  );
  const pickWindow = items => {
    const timed = items.filter(it => !it.is_all_day && it.start_time && it.end_time && String(it.end_time) > String(it.start_time));
    if (timed.length > 0) {
      const start = timed.map(it => String(it.start_time).slice(0, 5)).sort()[0];
      const end = timed.map(it => String(it.end_time).slice(0, 5)).sort().slice(-1)[0];
      if (start && end && end > start) return { start, end, items: timed };
    }
    for (const it of items) {
      const ext = extractTimeWindowFromCalendarText(it.summary || '');
      if (ext) return { start: ext.start, end: ext.end, items: [it] };
    }
    return null;
  };
  const practiceItems = activeItems.filter(it => it.item_kind === 'practice');
  const projectItems = activeItems.filter(it => it.item_kind === 'project');
  const pWin = pickWindow(practiceItems);
  const projWin = pickWindow(projectItems);
  return {
    hasPractice: practiceItems.length > 0,
    hasProject: projectItems.length > 0,
    start: pWin?.start || '',
    end: pWin?.end || '',
    sourceLabel: pWin ? practiceItems.map(it => String(it.summary || '練習')).filter(Boolean).join(' ／ ') : '',
    projectWindow: projWin ? { start: projWin.start, end: projWin.end, label: projectItems.map(it => String(it.summary || '企画')).filter(Boolean).join(' ／ ') } : null
  };
}
if (typeof window !== 'undefined') window.resolveCalendarPracticeWindow = resolveCalendarPracticeWindow;

function getPlanByDate(dateISO) {
  const d = String(dateISO || getTodayISO()).slice(0, 10);
  const calWin = resolveCalendarPracticeWindow(d);
  const existing = db.dailyPlans[d];
  if (existing && !isOrphanGcalAutoDailyPlan(d, existing)) {
    const isAutoGcal = String(existing.updated_by || '') === 'Googleカレンダー連携';
    const isEmptyDraft = (!Array.isArray(existing.timetable) || existing.timetable.length === 0) && String(existing.status || 'draft') === 'draft';
    if (calWin.start && calWin.end && (isAutoGcal || isEmptyDraft)) {
      const curStart = String(existing.practice_start || '');
      const curEnd = String(existing.practice_end || '');
      if (curStart !== calWin.start || curEnd !== calWin.end) {
        return { ...existing, practice_start: calWin.start, practice_end: calWin.end };
      }
    }
    return existing;
  }
  const defWin = getDefaultPracticeWindow(d);
  const calPractices = typeof getCalendarSyncActivitiesOnDate === 'function'
    ? getCalendarSyncActivitiesOnDate(d, ['practice'])
    : [];
  let pStart = calWin.start || defWin.start;
  let pEnd = calWin.end || defWin.end;
  let sourceNote = '';
  if (calPractices.length > 0) {
    const notes = calPractices.map(it => {
      const t = (!it.is_all_day && it.start_time && it.end_time) ? `${it.start_time}-${it.end_time} ` : '';
      const loc = it.location ? `（@${it.location}）` : '';
      return `${t}${it.summary || '練習'}${loc}`.trim();
    }).filter(Boolean);
    if (notes.length > 0) sourceNote = `[Googleカレンダー連携] ${notes.join(' ／ ')}`;
  }
  return {
    date: d,
    status: 'draft',
    updated_by: '',
    practice_start: pStart,
    practice_end: pEnd,
    goal: '',
    source_note: sourceNote,
    timetable: [],
    part_plans: {},
    has_part_practice: false,
    part_practice_time_range: '',
    has_exercise_slot: false,
    exercise_time_range: '',
    actual_log: '',
    event_id: '',
    day_schedule: {}
  };
}

const HALL_PRACTICE_KEYWORD_RE = /(ホール練|外部練|外部会場|会場練|会館|さくらプラザ|リリス|かなっく|フィリア|音楽堂|県民ホール|関内ホール|みなとみらいホール|サルビア|サンハート|フォンテ|アートパーク|ひまわりの郷|杉田劇場|長浜ホール|ミズキー|あじさいプラザ|市民プラザ|公会堂|地区センター|文化センター|コミュニティハウス|青少年育成センター|芸術劇場|ホール)/i;
const SCHOOL_INTERNAL_VENUE_RE = /(音楽室|合唱室|視聴覚室|多目的室|普通教室|特別教室|体育館|講堂|校内|本校|部室)/i;

const PROJECT_DAY_KEYWORD_RE = /(企画|新歓|歓迎会|三送会|3送会|卒部|お別れ会|送別会|初詣|クリスマス|クリパ|ハロウィン|花見|BBQ|バーベキュー|打ち上げ|打上げ|親睦会|懇親会|交流会|茶話会|レク|レクリエーション|お楽しみ会|合宿|遠足|鑑賞会|体験入部|部活見学)/i;

/**
 * 指定日が「外部会場・ホール練習 または 企画行事日」かどうかを判定し、会場・種別ヒント情報を返す
 */
function getExternalOrHallPracticeInfo(dateISO, dpArg = null) {
  const d = String(dateISO || '').slice(0, 10);
  const dp = dpArg || (db.dailyPlans && db.dailyPlans[d]) || null;
  const isOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const ds = (dp?.day_schedule && typeof dp.day_schedule === 'object' && !Array.isArray(dp.day_schedule))
    ? dp.day_schedule
    : {};
  const hasSchedule = Boolean(
    (Array.isArray(ds.timeline) && ds.timeline.length > 0) ||
    String(ds.gatherTime || '').trim() ||
    String(ds.mustArriveTime || '').trim() ||
    String(ds.stageTime || '').trim() ||
    String(ds.routeMemo?.summary || '').trim() ||
    String(ds.belongings || '').trim()
  );

  let venueObj = (dp?.venue_id && typeof getVenueById === 'function') ? getVenueById(dp.venue_id) : null;
  const isExternalVenueId = Boolean(venueObj && !SCHOOL_INTERNAL_VENUE_RE.test(String(venueObj.name || '')));

  const calItems = (d && typeof getCalendarSyncActivitiesOnDate === 'function')
    ? getCalendarSyncActivitiesOnDate(d, ['practice', 'project', 'partial'])
    : [];
  const projectCalItem = calItems.find(it => it.item_kind === 'project') || null;
  let calMatched = null;
  for (const it of calItems) {
    if (isOff && it.item_kind !== 'project') continue;
    const loc = String(it.location || '').trim();
    const sum = String(it.summary || '').trim();
    if (it.item_kind === 'project' || (loc && !SCHOOL_INTERNAL_VENUE_RE.test(loc)) || HALL_PRACTICE_KEYWORD_RE.test(`${sum} ${loc}`)) {
      calMatched = it;
      break;
    }
  }

  const planText = !isOff ? `${String(dp?.goal || '')} ${String(dp?.source_note || '')}`.trim() : '';
  const isPlanTextMatch = Boolean(planText && (HALL_PRACTICE_KEYWORD_RE.test(planText) || PROJECT_DAY_KEYWORD_RE.test(planText)));
  const isProject = Boolean(
    projectCalItem ||
    (calMatched && PROJECT_DAY_KEYWORD_RE.test(String(calMatched.summary || ''))) ||
    (planText && PROJECT_DAY_KEYWORD_RE.test(planText))
  );

  if (isProject && !isExternalVenueId) {
    venueObj = null;
  }

  if (!venueObj && Array.isArray(db.venues) && db.venues.length) {
    const hintHay = (isProject && projectCalItem)
      ? `${String(projectCalItem.location || '')} ${String(projectCalItem.summary || '')}`.trim()
      : `${String(calMatched?.location || '')} ${String(calMatched?.summary || '')} ${planText}`.trim();
    if (hintHay) {
      venueObj = db.venues.find(v => {
        const vn = String(v?.name || '').trim();
        return vn && vn.length >= 3 && !SCHOOL_INTERNAL_VENUE_RE.test(vn) && hintHay.includes(vn);
      }) || null;
    }
  }

  const matchedCalLoc = isProject
    ? String(projectCalItem?.location || '').trim()
    : String(calMatched?.location || '').trim();
  const externalCalLoc = (matchedCalLoc && !SCHOOL_INTERNAL_VENUE_RE.test(matchedCalLoc)) ? matchedCalLoc : '';
  const externalVenueName = (venueObj && !SCHOOL_INTERNAL_VENUE_RE.test(String(venueObj.name || '')))
    ? String(venueObj.name || '').trim()
    : '';
  const venueName = String(
    externalVenueName ||
    externalCalLoc ||
    ds.destinationPlace ||
    (!isProject && venueObj?.name ? venueObj.name : '') ||
    ''
  ).trim();

  const defaultKindLabel = isProject ? '企画・行事' : '外部練習・企画';
  const label = String(
    projectCalItem?.summary ||
    calMatched?.summary ||
    (venueName ? (isProject ? `${venueName} 企画・行事` : `${venueName} 外部・ホール練習`) : '') ||
    (isPlanTextMatch ? String(dp?.goal || '').trim().slice(0, 40) : '') ||
    defaultKindLabel
  ).trim();

  const isExternal = Boolean(hasSchedule || projectCalItem || (!isOff && (isExternalVenueId || calMatched || isPlanTextMatch)));
  return {
    isExternal,
    isProject,
    hasSchedule,
    venueObj,
    venueName,
    label,
    calendarItem: projectCalItem || calMatched
  };
}
window.getExternalOrHallPracticeInfo = getExternalOrHallPracticeInfo;

/**
 * 指定日に開催される本番イベント一覧を返す
 */
function getEventsOnDate(dateISO) {
  const d = String(dateISO || '').slice(0, 10);
  if (!d) return [];
  const list = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  return list.filter(ev => ev && !isPartialMemberEvent(ev) && String(ev.date || '').slice(0, 10) === d);
}

/**
 * Googleカレンダー連携の種別メタ定義（部活の練習 / 本番 / 企画 / 一部部員 / 休み / その他）
 */
const CALENDAR_ITEM_KIND_META = {
  practice: { label: '部活の練習予定', short: '練習', icon: '🎵', badgeCls: 'bg-indigo-100 text-indigo-900 border-indigo-200', cardCls: 'bg-indigo-50/50 border-indigo-200' },
  event: { label: '本番予定', short: '本番', icon: '🎤', badgeCls: 'bg-amber-100 text-amber-950 border-amber-300', cardCls: 'bg-amber-50/60 border-amber-200' },
  project: { label: '企画予定', short: '企画', icon: '🎉', badgeCls: 'bg-pink-50 text-pink-900 border-pink-200', cardCls: 'bg-pink-50/80 border-pink-200' },
  partial: { label: '一部部員の予定', short: '一部予定', icon: '👥', badgeCls: 'bg-violet-100 text-violet-900 border-violet-200', cardCls: 'bg-violet-50/70 border-violet-200' },
  off: { label: '練習休み(OFF)', short: '休み', icon: '🌿', badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-200', cardCls: 'bg-emerald-50/60 border-emerald-200' },
  other: { label: 'お知らせ・外部演奏会', short: 'お知らせ', icon: '📢', badgeCls: 'bg-sky-50 text-sky-900 border-sky-200', cardCls: 'bg-sky-50/50 border-sky-200' }
};
window.CALENDAR_ITEM_KIND_META = CALENDAR_ITEM_KIND_META;

/**
 * 指定日のGoogleカレンダー同期予定を取得する（除外・カレンダー削除済を除く）
 */
function getCalendarSyncActivitiesOnDate(dateISO, kinds = null) {
  const d = String(dateISO || '').slice(0, 10);
  if (!d) return [];
  const kindSet = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
  const activeOnDate = (db.calendarSyncItems || [])
    .filter(it => {
      if (!it || String(it.target_date || '').slice(0, 10) !== d) return false;
      if (it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return false;
      return true;
    });
  const base = activeOnDate.filter(it => !kindSet || kindSet.has(it.item_kind));

  const merged = [...base];
  if (!kindSet || kindSet.has('partial')) {
    const allEvs = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
    const evById = new Map(allEvs.map(e => [String(e?.id || ''), e]));
    allEvs.forEach(ev => {
      if (!ev || !isPartialMemberEvent(ev) || String(ev.date || '').slice(0, 10) !== d) return;
      const evIdStr = String(ev.id || '');
      const evNameTrim = String(ev.name || '').trim();
      const dup = activeOnDate.some(it =>
        (it.linked_event_id && String(it.linked_event_id) === evIdStr) ||
        (evNameTrim && String(it.summary || '').trim() === evNameTrim)
      );
      if (dup) return;
      const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
      const location = String(vObj?.name || ev.venue || '').trim();
      const parentEv = ev.parentEventId ? (evById.get(String(ev.parentEventId)) || null) : null;
      const parentOff = parentEv
        ? (typeof formatParentEventOffsetLabel === 'function' ? formatParentEventOffsetLabel(ev.parentOffsetDays) : '連動')
        : '';
      const ds = (ev.daySchedule && typeof ev.daySchedule === 'object' && !Array.isArray(ev.daySchedule)) ? ev.daySchedule : {};
      const startTime = String(ds.gatherTime || '').trim();
      const endTime = String(ds.dismissTime || '').trim();
      merged.push({
        id: `ev_partial::${evIdStr}`,
        _source: 'choir_event_partial',
        _eventId: evIdStr,
        _parentBadge: parentEv ? `${parentEv.name}の${parentOff}` : '',
        target_date: d,
        item_kind: 'partial',
        summary: evNameTrim || '一部部員の予定',
        description: String(ev.note || '').replace(/^\[Googleカレンダー連携\]\s*/, '').trim(),
        location,
        start_time: startTime,
        end_time: endTime,
        is_all_day: !startTime,
        sync_state: 'synced'
      });
    });
  }

  return merged.sort((a, b) => {
    const ta = a.is_all_day ? '00:00' : String(a.start_time || '99:99');
    const tb = b.is_all_day ? '00:00' : String(b.start_time || '99:99');
    return ta.localeCompare(tb) || String(a.summary || '').localeCompare(String(b.summary || ''), 'ja');
  });
}
window.getCalendarSyncActivitiesOnDate = getCalendarSyncActivitiesOnDate;

/**
 * Googleカレンダー同期予定の種別を手動変更して固定し、練習外へ変更した際は未編集の自動生成 daily_plans を自動整理する
 */
async function changeCalendarSyncItemKind(syncItemId, nextKind) {
  if (!sb) return false;
  const id = String(syncItemId || '').trim();
  const target = (db.calendarSyncItems || []).find(x => x && String(x.id) === id);
  if (!id || !nextKind || !target || !CALENDAR_ITEM_KIND_META[nextKind]) return false;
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
    const updRes = await sb.from('calendar_sync_items').update(patch).eq('id', id).select('id');
    assertAffectedRows(updRes, 1, 'カレンダー項目が見つからないか、更新の権限がありません');
    db.calendarSyncItems = (db.calendarSyncItems || []).map(x => (String(x?.id) === id ? { ...x, ...patch } : x));

    if (clearPlanLink && dateStr) {
      const otherPracticeExists = (db.calendarSyncItems || []).some(x =>
        x && String(x.id) !== id &&
        String(x.target_date || '').slice(0, 10) === dateStr &&
        x.sync_state !== 'ignored' && x.sync_state !== 'calendar_deleted' &&
        (x.item_kind === 'practice' || x.item_kind === 'off')
      );
      const dp = db.dailyPlans && db.dailyPlans[dateStr];
      const hasDs = dp && dp.day_schedule && typeof dp.day_schedule === 'object' && Object.keys(dp.day_schedule).length > 0;
      const hasUserEdits = dp && (
        String(dp.updated_by || '') !== 'Googleカレンダー連携' ||
        (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
        String(dp.actual_log || '').trim() !== '' ||
        hasDs ||
        (dp.part_plans && Object.values(dp.part_plans).some(v => String(v || '').trim() !== ''))
      );
      if (dp && !otherPracticeExists && !hasUserEdits) {
        const delPlanRes = await sb.from('daily_plans').delete().eq('date', dateStr).select('date');
        assertAffectedRows(delPlanRes, 1, '練習予定の削除権限がないか、既に見つかりません');
        delete db.dailyPlans[dateStr];
      } else if (dp && (isAutoGeneratedCalendarGoal(dateStr, dp) || String(dp.goal || '').trim() === String(target.summary || '').trim())) {
        const gRes = await sb.from('daily_plans').update({ goal: '', updated_at: nowIso }).eq('date', dateStr).select('date');
        assertAffectedRows(gRes, 1, '練習予定ゴールの更新に失敗しました');
        db.dailyPlans[dateStr] = { ...dp, goal: '', updated_at: nowIso };
      }
    }
    const meta = CALENDAR_ITEM_KIND_META[nextKind] || { label: nextKind };
    const countNote = clearPlanLink ? '（練習日数カウント対象外）' : '';
    showToast(`🔒 「${target.summary || '予定'}」を「${meta.label}」に変更・固定しました${countNote}`, 'success');
    return true;
  } catch (err) {
    showToast(`種別変更エラー：${err?.message || err}`, 'error');
    return false;
  }
}
window.changeCalendarSyncItemKind = changeCalendarSyncItemKind;

/**
 * ホーム・練習日誌で表示する「その日の企画予定・一部部員の予定（Googleカレンダー連携）」並列カードHTML
 */
function renderDateCalendarExtraActivitiesHTML(dateISO) {
  const d = String(dateISO || '').slice(0, 10);
  if (!d) return '';
  const items = getCalendarSyncActivitiesOnDate(d).filter(it => {
    if (it.item_kind === 'project' || it.item_kind === 'partial') return true;
    if (it.item_kind === 'event') {
      const hasChoirEv = (it.linked_event_id && (db.events || []).some(e => String(e.id) === String(it.linked_event_id)))
        || getEventsOnDate(d).some(e => String(e.name || '').trim() === String(it.summary || '').trim());
      return !hasChoirEv;
    }
    return false;
  });
  if (!items.length) return '';

  const canChangeKind = typeof canManageEvents === 'function' && canManageEvents();
  const hasDsOnDate = typeof hasPlanDaySchedule === 'function' && hasPlanDaySchedule(db.dailyPlans?.[d]);
  const hasProject = items.some(x => x.item_kind === 'project');
  const hasPartial = items.some(x => x.item_kind === 'partial');
  const heading = hasProject && hasPartial
    ? `📅 ${formatShortDate(d)} の企画・一部部員の予定（${items.length}件）`
    : (hasProject
        ? `🎉 ${formatShortDate(d)} の企画予定（${items.length}件）`
        : `👥 ${formatShortDate(d)} の一部部員・個別予定（${items.length}件・練習カウント外）`);

  const hasGcalItem = items.some(x => x._source !== 'choir_event_partial');
  const sourceBadgeText = hasGcalItem ? '📅 Googleカレンダー連携' : '📅 予定連動';

  return `
    <section class="p-3.5 sm:p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="text-xs font-extrabold text-slate-900">${esc(heading)}</h3>
        <span class="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold">${esc(sourceBadgeText)}</span>
      </div>
      <div class="${items.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2'}">
        ${items.map(it => {
          const meta = CALENDAR_ITEM_KIND_META[it.item_kind] || CALENDAR_ITEM_KIND_META.other;
          const isSyntheticPartial = it._source === 'choir_event_partial';
          const timeText = (!it.is_all_day && it.start_time)
            ? `${it.start_time}${it.end_time ? `〜${it.end_time}` : ''}`
            : '終日・時間未定';
          return `
            <div class="p-3 rounded-2xl border ${meta.cardCls} space-y-1.5">
              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${meta.badgeCls}">${meta.icon} ${esc(meta.label)}</span>
                  ${isSyntheticPartial && it._parentBadge ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-violet-200 text-violet-800 text-[10px] font-extrabold">🔗 ${esc(it._parentBadge)}</span>` : ''}
                </div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[11px] font-extrabold text-slate-700">🕒 ${esc(timeText)}</span>
                  ${canChangeKind ? (isSyntheticPartial ? `
                    <button type="button" data-ev-jump-edit="${esc(it._eventId)}"
                      class="ev-jump-edit-btn px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">
                      ✏️ 編集
                    </button>
                  ` : `
                    <select data-quick-cal-kind="${esc(it.id)}" aria-label="カレンダー予定の種別を変更"
                      class="quick-cal-kind-sel min-h-[44px] max-w-full min-w-0 truncate px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] font-extrabold text-slate-700">
                      <option value="practice" ${it.item_kind === 'practice' ? 'selected' : ''}>🎵 練習</option>
                      <option value="project" ${it.item_kind === 'project' ? 'selected' : ''}>🎉 企画</option>
                      <option value="partial" ${it.item_kind === 'partial' ? 'selected' : ''}>👥 一部部員(宣伝・係)</option>
                      <option value="event" ${it.item_kind === 'event' ? 'selected' : ''}>🎤 本番</option>
                      <option value="off" ${it.item_kind === 'off' ? 'selected' : ''}>🌿 休み</option>
                      <option value="other" ${it.item_kind === 'other' ? 'selected' : ''}>📢 お知らせ・外部演奏会</option>
                    </select>
                  `) : ''}
                </div>
              </div>
              <p class="text-xs sm:text-base font-extrabold text-slate-900 break-words">${esc(it.summary || '予定')}</p>
              ${it.location ? `<p class="text-[11px] font-bold text-slate-600 break-words">📍 ${esc(it.location)}</p>` : ''}
              ${it.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap break-words leading-relaxed">${esc(it.description)}</p>` : ''}
              ${(it.item_kind === 'project' && profile?.is_approved && isActiveMemberProfile()) ? `
                <div class="pt-0.5">
                  <button type="button" data-plan-open-day-builder="${esc(d)}"
                    class="plan-open-day-builder-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
                    ${hasDsOnDate ? '✏️ 企画の当日予定・経路を編集' : '🗓️ 企画の当日予定・経路をつくる'}
                  </button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}
window.renderDateCalendarExtraActivitiesHTML = renderDateCalendarExtraActivitiesHTML;

/**
 * ホーム画面で表示する「お知らせ・外部演奏会（item_kind === 'other'・練習カウント外）」のコンパクト枠HTML
 */
function renderDateCalendarNoticesHTML(dateISO) {
  const d = String(dateISO || '').slice(0, 10);
  if (!d) return '';
  const items = getCalendarSyncActivitiesOnDate(d, ['other']);
  if (!items.length) return '';

  const canChangeKind = typeof canManageEvents === 'function' && canManageEvents();
  const meta = CALENDAR_ITEM_KIND_META.other;
  return `
    <section class="p-3 rounded-2xl bg-sky-50/50 border border-sky-200 shadow-sm space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="text-[11px] font-extrabold text-sky-950">📢 ${esc(formatShortDate(d))} のお知らせ・外部演奏会（${items.length}件・練習カウント外）</h3>
        <span class="px-2 py-0.5 rounded-lg bg-white border border-sky-200 text-sky-900 text-[10px] font-extrabold">📅 Googleカレンダー連携</span>
      </div>
      <div class="space-y-1.5">
        ${items.map(it => {
          const timeText = (!it.is_all_day && it.start_time)
            ? `${it.start_time}${it.end_time ? `〜${it.end_time}` : ''}`
            : '終日・時間未定';
          return `
            <div class="px-3 py-2 rounded-xl bg-white border border-sky-200/80 space-y-1">
              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                <div class="flex items-center gap-1.5 min-w-0 flex-1">
                  <span class="px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold shrink-0 ${meta.badgeCls}">${meta.icon} ${esc(meta.short)}</span>
                  <span class="text-xs font-extrabold text-slate-900 break-words">${esc(it.summary || 'お知らせ')}</span>
                </div>
                <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span class="text-[10px] font-bold text-slate-600">🕒 ${esc(timeText)}</span>
                  ${canChangeKind ? `
                    <select data-quick-cal-kind="${esc(it.id)}" aria-label="カレンダー予定の種別を変更"
                      class="quick-cal-kind-sel min-h-[44px] max-w-full min-w-0 truncate px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-700">
                      <option value="other" selected>📢 お知らせ・外部演奏会</option>
                      <option value="partial">👥 一部部員(宣伝・係)</option>
                      <option value="project">🎉 企画</option>
                      <option value="practice">🎵 練習</option>
                      <option value="event">🎤 本番</option>
                      <option value="off">🌿 休み</option>
                    </select>
                  ` : ''}
                </div>
              </div>
              ${it.location ? `<p class="text-[11px] font-bold text-slate-600 break-words">📍 ${esc(it.location)}</p>` : ''}
              ${it.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap break-words leading-relaxed">${esc(it.description)}</p>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}
window.renderDateCalendarNoticesHTML = renderDateCalendarNoticesHTML;

/**
 * 日別計画・練習日誌に紐づく本番イベントを複数解決する
 * 明示的な event_id に加え、当日一致する全本番を重複排除して返す
 */
function resolvePlanLinkedEvents(dp, dateISO) {
  const d = String(dateISO || dp?.date || '').slice(0, 10);
  const list = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const explicitId = String(dp?.event_id || '').trim();
  const seen = new Set();
  const out = [];

  if (explicitId) {
    const ev = list.find(e => e && e.id === explicitId) || null;
    if (ev) {
      seen.add(ev.id);
      out.push({ event: ev, isSameDay: String(ev.date || '').slice(0, 10) === d, isExplicit: true });
    }
  }

  list.forEach(e => {
    if (!e || !e.id || seen.has(e.id) || isPartialMemberEvent(e)) return;
    if (String(e.date || '').slice(0, 10) === d) {
      seen.add(e.id);
      out.push({ event: e, isSameDay: true, isExplicit: false });
    }
  });

  return out;
}

/**
 * 日別計画・練習日誌に紐づく本番イベントを解決する
 * 明示的な event_id を優先し、未設定なら当日一致の本番を自動検出する
 */
function resolvePlanLinkedEvent(dp, dateISO) {
  const items = resolvePlanLinkedEvents(dp, dateISO);
  return items[0] || { event: null, isSameDay: false, isExplicit: false };
}

/**
 * 本番一覧描画用：dailyPlans を1回だけ走査して event_id 別・日付別のO(1)索引を構築する
 */
function buildDiariesByEventIndex() {
  const byEventId = new Map();
  const contentByDate = new Map();
  const plans = Object.values(db.dailyPlans || {});
  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    if (!p || !p.date) continue;
    const pd = String(p.date).slice(0, 10);
    const evId = String(p.event_id || '');
    if (evId) {
      let arr = byEventId.get(evId);
      if (!arr) { arr = []; byEventId.set(evId, arr); }
      arr.push(p);
    }
    const hasContent = Boolean(
      String(p.actual_log || '').trim() ||
      String(p.goal || '').trim() ||
      (Array.isArray(p.timetable) && p.timetable.length > 0)
    );
    if (hasContent && pd) {
      let dArr = contentByDate.get(pd);
      if (!dArr) { dArr = []; contentByDate.set(pd, dArr); }
      dArr.push(p);
    }
  }
  return {
    getForEvent(ev) {
      if (!ev || !ev.id) return [];
      const evId = String(ev.id);
      const evDate = String(ev.date || '').slice(0, 10);
      const a = byEventId.get(evId) || [];
      const b = evDate ? (contentByDate.get(evDate) || []) : [];
      if (!a.length && !b.length) return [];
      const seen = new Set();
      const merged = [];
      for (let i = 0; i < a.length; i++) {
        const key = String(a[i].date || '');
        if (!seen.has(key)) { seen.add(key); merged.push(a[i]); }
      }
      for (let i = 0; i < b.length; i++) {
        const key = String(b[i].date || '');
        if (!seen.has(key)) { seen.add(key); merged.push(b[i]); }
      }
      return merged.sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
    }
  };
}

let _cachedDiaryPlansRef = null;
let _cachedDiaryPlansSize = -1;
let _cachedDiaryIndex = null;

function getCachedEventDiaryIndex() {
  const plansObj = db.dailyPlans || {};
  const keys = Object.keys(plansObj);
  if (_cachedDiaryIndex && _cachedDiaryPlansRef === plansObj && _cachedDiaryPlansSize === keys.length) {
    return _cachedDiaryIndex;
  }
  const byEventId = new Map();
  const byDate = new Map();
  for (let i = 0; i < keys.length; i++) {
    const p = plansObj[keys[i]];
    if (!p || !p.date) continue;
    const pd = String(p.date).slice(0, 10);
    const hasContent = Boolean(
      String(p.actual_log || '').trim() ||
      String(p.goal || '').trim() ||
      (Array.isArray(p.timetable) && p.timetable.length > 0)
    );
    if (p.event_id) {
      const eid = String(p.event_id);
      if (!byEventId.has(eid)) byEventId.set(eid, []);
      byEventId.get(eid).push(p);
    }
    if (hasContent && pd) {
      if (!byDate.has(pd)) byDate.set(pd, []);
      byDate.get(pd).push(p);
    }
  }
  const idx = {
    getForEvent(ev) {
      if (!ev || !ev.id) return [];
      const evDate = String(ev.date || '').slice(0, 10);
      const a = byEventId.get(String(ev.id)) || [];
      const b = evDate ? (byDate.get(evDate) || []) : [];
      if (!a.length && !b.length) return [];
      const seen = new Set();
      const merged = [];
      for (const p of a) {
        const k = String(p.date).slice(0, 10);
        if (!seen.has(k)) { seen.add(k); merged.push(p); }
      }
      for (const p of b) {
        const k = String(p.date).slice(0, 10);
        if (!seen.has(k)) { seen.add(k); merged.push(p); }
      }
      return merged.sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
    }
  };
  _cachedDiaryPlansRef = plansObj;
  _cachedDiaryPlansSize = keys.length;
  _cachedDiaryIndex = idx;
  return idx;
}

/**
 * 指定本番に紐づく練習日誌（event_id一致 または 本番当日）を日付降順で返す
 */
function getDiaryPlansForEvent(ev, diaryIndex = null) {
  if (!ev || !ev.id) return [];
  if (diaryIndex && typeof diaryIndex.getForEvent === 'function') {
    return diaryIndex.getForEvent(ev);
  }
  return getCachedEventDiaryIndex().getForEvent(ev);
}

/**
 * 本番選択 <select> 用の <option> HTML を生成する（今後／過去を分類）
 */
function buildEventSelectOptionsHTML(selectedEventId = '', emptyLabel = '紐付けなし（任意）') {
  const list = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const upcoming = list.filter(ev => daysUntil(ev.date) >= 0);
  const past = list.filter(ev => daysUntil(ev.date) < 0).slice().reverse();
  const sel = String(selectedEventId || '');
  const opt = ev => `<option value="${esc(ev.id)}" ${sel === ev.id ? 'selected' : ''}>${esc(formatShortDate(ev.date))} ${esc(ev.name)}</option>`;
  let html = `<option value="">${esc(emptyLabel)}</option>`;
  if (upcoming.length) {
    html += `<optgroup label="🎤 今後の本番">${upcoming.map(opt).join('')}</optgroup>`;
  }
  if (past.length) {
    html += `<optgroup label="🏛️ 過去の本番">${past.map(opt).join('')}</optgroup>`;
  }
  return html;
}

/**
 * 指定日の練習日誌タブへ遷移する
 */
function openDiaryDateTab(dateISO) {
  const d = String(dateISO || getTodayISO()).slice(0, 10);
  ui.diaryDate = d;
  ui.diarySubTab = 'diary';
  ui.tab = 'diary';
  renderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * 指定本番のカード（本番一覧タブ）へ遷移する
 */
function openEventDetailTab(eventId) {
  if (!eventId) return;
  ui.selectedEventId = eventId;
  ui.tab = 'events';
  renderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getTodayPlan() {
  return getPlanByDate(getTodayISO());
}

function getExerciseByDate(dateISO) {
  const d = String(dateISO || getTodayISO()).slice(0, 10);
  if (db.exercises[d]) return db.exercises[d];
  return {
    date: d,
    status: 'draft',
    updated_by: '',
    items: []
  };
}

function getTodayExercise() {
  return getExerciseByDate(getTodayISO());
}

function detectSection(raw, secIn) {
  if (secIn && secIn.trim()) return secIn.trim();
  const txt = String(raw || '');
  const m1 = txt.match(/練習番号\s*[A-Za-z0-9]+/);
  const m2 = txt.match(/(\d+)\s*小節/);
  const m3 = txt.match(/m\.\s*(\d+)/i);
  if (m1 && m2) return `${m1[0]}（${m2[1]}小節〜）`;
  if (m2) return `${m2[1]}小節〜`;
  if (m3) return `m.${m3[1]}〜`;
  if (m1) return m1[0];
  return '全体';
}

function parseMeasureInfo(section) {
  const s = String(section || '').trim();
  const m = s.match(/(\d+)/);
  if (m) {
    const num = parseInt(m[1], 10);
    return { num, badge: `m.${num}〜` };
  }
  return { num: 9999, badge: s || '全体' };
}

// ----------------------------------------------------------------------------
// 7. 汎用UIヘルパー（エスケープ・ID・バッジ・トースト・モーダル・クリップボード）
// ----------------------------------------------------------------------------
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * 外部リンク・メディアURLを検証し http/https のみ許可する（javascript: 等によるXSSを遮断）
 */
function safeHttpUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? s : '';
  } catch (_) {
    return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : '';
  }
}

/**
 * CSV出力時のセルエスケープ ＆ 数式インジェクション（= + - @ 先頭等）無害化
 */
function escapeCsvCell(val) {
  let s = String(val ?? '');
  if (/^[\s]*[=+\-@]/.test(s) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(s.trim())) {
    s = `'${s}`;
  } else if (/^[\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function genId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function statusBadge(st) {
  const map = {
    approved: ['✅ 公開中', 'bg-emerald-100 text-emerald-800 border-emerald-200'],
    pending: ['⏳ 確認待ち', 'bg-amber-100 text-amber-900 border-amber-200'],
    revision: ['↩️ 修正中', 'bg-rose-100 text-rose-800 border-rose-200'],
    draft: ['📝 下書き', 'bg-slate-100 text-slate-700 border-slate-200']
  };
  const [label, cls] = map[st] || map.draft;
  return `<span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${cls}">${label}</span>`;
}

function showToast(msg, type = 'info') {
  const wrap = document.getElementById('toast-wrap');
  if (!wrap) return;
  const cls = {
    success: 'bg-emerald-700 text-white',
    warn: 'bg-amber-500 text-navy-950',
    error: 'bg-rose-600 text-white',
    info: 'bg-navy-900 text-white'
  }[type] || 'bg-navy-900 text-white';
  const durationMs = (type === 'error' || type === 'warn') ? 5000 : 2600;
  const el = document.createElement('div');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.className = `pointer-events-auto cursor-pointer px-4 py-2.5 rounded-2xl shadow-lg text-xs font-extrabold text-center animate-fade ${cls}`;
  el.title = 'タップして閉じる';
  el.textContent = msg;
  wrap.appendChild(el);
  let closed = false;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 210);
  };
  const timer = setTimeout(dismiss, durationMs);
  el.addEventListener('click', dismiss);
}

/**
 * [#13] Undo（元に戻す）や保存直後の次アクションを confirm() で遮らず提示するアクション付きトースト
 */
function showActionToast(msg, { actionLabel = '実行', onAction = null, type = 'info', durationMs = 6500 } = {}) {
  const wrap = document.getElementById('toast-wrap');
  if (!wrap) return;
  const cls = {
    success: 'bg-emerald-700 text-white',
    warn: 'bg-amber-500 text-navy-950',
    error: 'bg-rose-700 text-white',
    info: 'bg-navy-900 text-white'
  }[type] || 'bg-navy-900 text-white';
  const el = document.createElement('div');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.className = `pointer-events-auto px-3.5 py-2.5 rounded-2xl shadow-xl text-xs font-extrabold flex items-center justify-between gap-2 animate-fade ${cls}`;
  el.innerHTML = `
    <span class="min-w-0 flex-1 text-left leading-snug">${esc(msg)}</span>
    <div class="flex items-center gap-1.5 shrink-0">
      <button type="button" data-toast-act="1" class="min-h-[44px] px-3 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-[11px] font-extrabold shadow-sm">${esc(actionLabel)}</button>
      <button type="button" data-toast-close="1" aria-label="閉じる" class="w-11 h-11 rounded-xl bg-black/15 hover:bg-black/25 text-current text-sm font-bold flex items-center justify-center">×</button>
    </div>
  `;
  wrap.appendChild(el);
  let closed = false;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.remove();
  };
  const timer = setTimeout(dismiss, durationMs);
  el.querySelector('[data-toast-close="1"]')?.addEventListener('click', dismiss);
  el.querySelector('[data-toast-act="1"]')?.addEventListener('click', async () => {
    dismiss();
    if (typeof onAction === 'function') await onAction();
  });
}

const _activeLockedButtons = typeof WeakSet === 'function' ? new WeakSet() : null;
const _activeLockKeys = new Set();

async function withButtonLock(btnOrBtns, asyncFn, opts = {}) {
  const lockKey = opts && opts.lockKey ? String(opts.lockKey) : '';
  if (lockKey && _activeLockKeys.has(lockKey)) return undefined;

  let btns = [];
  if (btnOrBtns && typeof btnOrBtns === 'object') {
    if ('disabled' in btnOrBtns) {
      btns = [btnOrBtns];
    } else if (typeof btnOrBtns.length === 'number') {
      btns = Array.from(btnOrBtns).filter(el => el && typeof el === 'object' && 'disabled' in el);
    }
  }
  if (btns.some(el => el.disabled || (_activeLockedButtons && _activeLockedButtons.has(el)))) {
    return undefined;
  }

  const busyText = (opts && typeof opts.busyText === 'string') ? opts.busyText : null;
  const saved = btns.map(el => ({ el, prevText: el.textContent }));
  if (lockKey) _activeLockKeys.add(lockKey);
  btns.forEach(el => {
    el.disabled = true;
    if (_activeLockedButtons) _activeLockedButtons.add(el);
    if (busyText !== null && btns.length === 1) el.textContent = busyText;
  });

  try {
    return await asyncFn();
  } finally {
    if (lockKey) _activeLockKeys.delete(lockKey);
    saved.forEach(({ el, prevText }) => {
      if (_activeLockedButtons) _activeLockedButtons.delete(el);
      if (el.isConnected !== false) {
        el.disabled = false;
        if (busyText !== null && btns.length === 1 && el.textContent === busyText) {
          el.textContent = prevText;
        }
      }
    });
  }
}
if (typeof window !== 'undefined') window.withButtonLock = withButtonLock;

function bindAutoGrowTextareas(root) {
  const scope = root && typeof root.querySelectorAll === 'function' ? root : (typeof document !== 'undefined' ? document : null);
  if (!scope) return;
  scope.querySelectorAll('textarea[data-autogrow="1"]').forEach(el => {
    if (el.dataset.autogrowBound === '1') return;
    el.dataset.autogrowBound = '1';
    const resize = () => {
      el.style.height = 'auto';
      const maxH = 260;
      const next = Math.min(maxH, Math.max(48, el.scrollHeight));
      el.style.height = `${next}px`;
      el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
    };
    el.addEventListener('input', resize);
    resize();
  });
}

function bindResponsiveA4Preview(containerEl, { baseWidth = 794, toggleBtnEl = null, defaultFit = true } = {}) {
  if (!containerEl || typeof window === 'undefined') return null;
  let fitMode = Boolean(defaultFit);
  const getInner = () => containerEl.querySelector('[data-a4-scale-inner="1"]') || containerEl.firstElementChild;
  const apply = () => {
    const inner = getInner();
    if (!inner) return;
    const availW = Math.max(0, containerEl.clientWidth - 16);
    const shouldScale = fitMode && availW > 0 && availW < baseWidth;
    if (shouldScale) {
      const ratio = Math.max(0.32, Math.min(1, availW / baseWidth));
      inner.style.width = `${baseWidth}px`;
      inner.style.transformOrigin = 'top left';
      inner.style.transform = `scale(${ratio})`;
      const naturalH = inner.scrollHeight || inner.offsetHeight || 0;
      containerEl.style.height = naturalH > 0 ? `${Math.ceil(naturalH * ratio + 24)}px` : '';
      containerEl.style.overflowX = 'hidden';
    } else {
      inner.style.transform = '';
      inner.style.transformOrigin = '';
      inner.style.width = '';
      containerEl.style.height = '';
      containerEl.style.overflowX = 'auto';
    }
    if (toggleBtnEl) {
      const needsToggle = availW > 0 && availW < baseWidth;
      toggleBtnEl.classList.toggle('hidden', !needsToggle);
      toggleBtnEl.textContent = fitMode ? '🔍 100%拡大' : '📄 全体表示';
    }
  };
  if (toggleBtnEl && toggleBtnEl.dataset.a4ToggleBound !== '1') {
    toggleBtnEl.dataset.a4ToggleBound = '1';
    toggleBtnEl.addEventListener('click', () => {
      fitMode = !fitMode;
      apply();
    });
  }
  const onResize = () => apply();
  window.addEventListener('resize', onResize);
  requestAnimationFrame(apply);
  return { refresh: apply, destroy: () => window.removeEventListener('resize', onResize) };
}

// ==================== 参照カウント式 iOS対応スクロールロック＆ビューポート監視 ====================
const _bodyScrollLockTokens = new Set();
let _bodyScrollSavedY = 0;

function lockBodyScroll(token = 'default') {
  if (typeof document === 'undefined' || !document.body) return;
  const wasEmpty = _bodyScrollLockTokens.size === 0;
  _bodyScrollLockTokens.add(String(token || 'default'));
  if (wasEmpty) {
    _bodyScrollSavedY = typeof window !== 'undefined' ? (window.scrollY || window.pageYOffset || 0) : 0;
    document.body.style.top = `-${_bodyScrollSavedY}px`;
    document.body.classList.add('choir-scroll-locked');
  }
}

function unlockBodyScroll(token = 'default') {
  if (typeof document === 'undefined' || !document.body) return;
  _bodyScrollLockTokens.delete(String(token || 'default'));
  if (_bodyScrollLockTokens.size === 0 && document.body.classList.contains('choir-scroll-locked')) {
    const restoreY = _bodyScrollSavedY;
    document.body.classList.remove('choir-scroll-locked');
    document.body.style.top = '';
    document.body.style.overflow = '';
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: restoreY, left: 0, behavior: 'auto' });
    }
  }
}

function resetAllBodyScrollLocks() {
  if (typeof document === 'undefined' || !document.body) return;
  _bodyScrollLockTokens.clear();
  document.body.classList.remove('choir-scroll-locked');
  document.body.style.top = '';
  document.body.style.overflow = '';
}

let _viewportObserversBound = false;
function initViewportAndHeaderObservers() {
  if (_viewportObserversBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  _viewportObserversBound = true;
  const syncVvh = () => {
    const vv = window.visualViewport;
    const h = vv ? Math.round(vv.height) : window.innerHeight;
    const w = vv ? Math.round(vv.width) : window.innerWidth;
    const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    const left = vv ? Math.max(0, Math.round(vv.offsetLeft)) : 0;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--vvh', `${h}px`);
    rootStyle.setProperty('--vvw', `${w}px`);
    rootStyle.setProperty('--vv-top', `${top}px`);
    rootStyle.setProperty('--vv-left', `${left}px`);
    if (document.body?.classList.contains('choir-scroll-locked') && (window.scrollX !== 0 || window.scrollY !== 0)) {
      window.scrollTo(0, 0);
    }
    const kbOpen = Boolean(vv && window.innerHeight > 0 && vv.height < window.innerHeight * 0.78);
    document.documentElement.classList.toggle('kb-open', kbOpen);
  };
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncVvh);
    window.visualViewport.addEventListener('scroll', syncVvh);
  }
  window.addEventListener('resize', syncVvh);
  syncVvh();

  const hdr = document.getElementById('app-header');
  if (hdr) {
    const syncHdr = () => {
      const h = Math.round(hdr.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty('--app-hdr-h', `${h}px`);
    };
    if (typeof ResizeObserver === 'function') {
      try { new ResizeObserver(syncHdr).observe(hdr); } catch (_) {}
    }
    syncHdr();
  }

  const modalOverlay = document.getElementById('modal-overlay');
  const modalBox = document.getElementById('modal-box');
  if (modalBox) {
    modalBox.addEventListener('focusin', e => {
      const el = e.target;
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)) return;
      const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      if (!isCoarse && window.innerWidth >= 1024) return;
      setTimeout(() => {
        syncVvh();
        if (!el.isConnected || !modalBox.contains(el)) return;
        const scroller = el.closest('.modal-fixed-body') || modalBox;
        if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) return;
        const sRect = scroller.getBoundingClientRect();
        const eRect = el.getBoundingClientRect();
        const pad = 20;
        if (eRect.top < sRect.top + pad || eRect.bottom > sRect.bottom - pad) {
          const targetTop = scroller.scrollTop + (eRect.top - sRect.top) - Math.max(pad, Math.round((sRect.height - eRect.height) / 2));
          scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'auto' });
        }
      }, 180);
    });
  }
  if (modalOverlay && modalBox) {
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    modalOverlay.addEventListener('dragstart', e => {
      if (modalBox.classList.contains('modal-box-fixed')) {
        e.preventDefault();
      }
    });
    modalOverlay.addEventListener('touchstart', e => {
      if (!modalBox.classList.contains('modal-box-fixed') || !e.touches || !e.touches.length) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastY = startY;
    }, { passive: true });
    modalOverlay.addEventListener('touchmove', e => {
      if (!modalBox.classList.contains('modal-box-fixed')) return;
      if (!e.touches || e.touches.length !== 1) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      const target = e.target;
      if (target && target.tagName === 'INPUT' && target.type === 'range') return;
      const scroller = target?.closest?.('.modal-fixed-body');
      if (!scroller) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      const curX = e.touches[0].clientX;
      const curY = e.touches[0].clientY;
      const totalDx = curX - startX;
      const totalDy = curY - startY;
      const stepDy = curY - lastY;
      lastY = curY;

      if (Math.abs(totalDx) > Math.abs(totalDy) && Math.abs(totalDx) > 4) {
        const isHorizText = target && /^(INPUT|TEXTAREA)$/i.test(target.tagName) && target.scrollWidth > target.clientWidth + 1;
        if (!isHorizText) {
          if (e.cancelable) e.preventDefault();
          return;
        }
      }

      const ta = target?.closest?.('textarea');
      if (ta && ta.scrollHeight > ta.clientHeight + 1) {
        if ((stepDy > 0 && ta.scrollTop > 0) || (stepDy < 0 && ta.scrollTop + ta.clientHeight < ta.scrollHeight - 1)) {
          return;
        }
      }

      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 1 || (stepDy > 0 && scroller.scrollTop <= 0) || (stepDy < 0 && scroller.scrollTop >= maxScroll - 1)) {
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });
  }
}

/**
 * [#13, #14] 破壊的操作や重要確認のための共通アクセシブル確認シート（Promise<boolean>）
 */
function openConfirmDialog({
  title = '確認',
  message = '',
  confirmLabel = '実行する',
  cancelLabel = 'キャンセル',
  tone = 'danger',
  stackButtons = false
} = {}) {
  return new Promise(resolve => {
    document.getElementById('confirm-sheet-overlay')?.remove();
    const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.id = 'confirm-sheet-overlay';
    overlay.className = 'fixed inset-0 z-[62] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 overscroll-contain';
    overlay.style.zIndex = 'var(--z-confirm, 62)';
    overlay.style.paddingBottom = 'max(0.75rem, env(safe-area-inset-bottom, 0px))';
    const btnCls = tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : 'bg-indigo-600 hover:bg-indigo-700 text-white';
    const btnWrapCls = stackButtons
      ? 'flex flex-col-reverse gap-2.5 pt-1'
      : 'grid grid-cols-2 gap-2 pt-1';
    overlay.innerHTML = `
      <div id="confirm-sheet-box" role="alertdialog" aria-modal="true" aria-labelledby="confirm-sheet-title" aria-describedby="confirm-sheet-desc"
        class="w-full max-w-md bg-white rounded-3xl p-5 shadow-2xl space-y-3.5 animate-fade max-h-[85dvh] overflow-y-auto overscroll-contain">
        <div class="flex items-start justify-between gap-2">
          <h3 id="confirm-sheet-title" class="text-sm font-extrabold text-slate-900">${esc(title)}</h3>
          <button type="button" data-confirm-cancel="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0">×</button>
        </div>
        <p id="confirm-sheet-desc" class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(message)}</p>
        <div class="${btnWrapCls}">
          <button type="button" data-confirm-cancel="1" class="min-h-[44px] py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">${esc(cancelLabel)}</button>
          <button type="button" id="confirm-sheet-ok-btn" class="min-h-[44px] py-2.5 px-3 rounded-2xl ${btnCls} text-xs font-extrabold shadow-sm transition">${esc(confirmLabel)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    lockBodyScroll('confirm');
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      overlay.remove();
      unlockBodyScroll('confirm');
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (_) {}
      }
      resolve(Boolean(result));
    };
    overlay._confirmCancel = () => finish(false);
    overlay.addEventListener('click', e => { if (e.target === overlay) finish(false); });
    overlay.querySelectorAll('[data-confirm-cancel="1"]').forEach(b => b.addEventListener('click', () => finish(false)));
    const okBtn = overlay.querySelector('#confirm-sheet-ok-btn');
    okBtn?.addEventListener('click', () => finish(true));
    requestAnimationFrame(() => { try { okBtn?.focus({ preventScroll: true }); } catch (_) {} });
  });
}

function openPromptDialog({
  title = '入力',
  message = '',
  label = '',
  defaultValue = '',
  placeholder = '',
  confirmLabel = '決定する',
  cancelLabel = 'キャンセル',
  inputType = 'text',
  required = false,
  maxLength = 200
} = {}) {
  return new Promise(resolve => {
    document.getElementById('prompt-sheet-overlay')?.remove();
    const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.id = 'prompt-sheet-overlay';
    overlay.className = 'fixed inset-0 z-[62] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5 overscroll-contain';
    overlay.style.zIndex = 'var(--z-confirm, 62)';
    overlay.style.paddingBottom = 'max(0.75rem, env(safe-area-inset-bottom, 0px))';
    overlay.innerHTML = `
      <form id="prompt-sheet-box" role="dialog" aria-modal="true" aria-labelledby="prompt-sheet-title"
        class="w-full max-w-md bg-white rounded-3xl p-5 shadow-2xl space-y-3 animate-fade max-h-[85dvh] overflow-y-auto overscroll-contain">
        <div class="flex items-start justify-between gap-2">
          <h3 id="prompt-sheet-title" class="text-sm font-extrabold text-slate-900">${esc(title)}</h3>
          <button type="button" data-prompt-cancel="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0">×</button>
        </div>
        ${message ? `<p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(message)}</p>` : ''}
        <div class="space-y-1">
          ${label ? `<label for="prompt-sheet-input" class="block text-[11px] font-extrabold text-slate-700">${esc(label)}</label>` : ''}
          <input id="prompt-sheet-input" type="${esc(inputType)}" maxlength="${Number(maxLength) || 200}" value="${esc(String(defaultValue ?? ''))}" placeholder="${esc(placeholder)}"
            class="w-full min-h-[44px] px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-300 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <p id="prompt-sheet-err" class="text-[11px] font-bold text-rose-600 hidden"></p>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-1">
          <button type="button" data-prompt-cancel="1" class="min-h-[44px] py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">${esc(cancelLabel)}</button>
          <button type="submit" id="prompt-sheet-ok-btn" class="min-h-[44px] py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">${esc(confirmLabel)}</button>
        </div>
      </form>
    `;
    document.body.appendChild(overlay);
    lockBodyScroll('prompt');
    const inp = overlay.querySelector('#prompt-sheet-input');
    const errEl = overlay.querySelector('#prompt-sheet-err');
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      overlay.remove();
      unlockBodyScroll('prompt');
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (_) {}
      }
      resolve(result);
    };
    overlay._confirmCancel = () => finish(null);
    overlay.addEventListener('click', e => { if (e.target === overlay) finish(null); });
    overlay.querySelectorAll('[data-prompt-cancel="1"]').forEach(b => b.addEventListener('click', () => finish(null)));
    overlay.querySelector('#prompt-sheet-box')?.addEventListener('submit', e => {
      e.preventDefault();
      const val = String(inp?.value ?? '');
      if (required && !val.trim()) {
        if (errEl) {
          errEl.textContent = '入力してください';
          errEl.classList.remove('hidden');
        }
        inp?.focus();
        return;
      }
      finish(val);
    });
    const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (!isCoarse) requestAnimationFrame(() => { try { inp?.focus(); inp?.select?.(); } catch (_) {} });
  });
}

/**
 * [#11] 日本語IME変換を途切れさせず結果領域のみを部分更新する共通検索バインダー
 */
function bindImeSafeSearchInput(inputEl, optsOrFn = {}, legacyDebounceMs) {
  const opts = typeof optsOrFn === 'function'
    ? { onSearch: optsOrFn, debounceMs: Number.isFinite(Number(legacyDebounceMs)) ? Number(legacyDebounceMs) : 100 }
    : (optsOrFn && typeof optsOrFn === 'object' ? optsOrFn : {});
  const { clearBtnEl = null, debounceMs = 100, onSearch } = opts;
  if (!inputEl || typeof onSearch !== 'function') return;
  let isComposing = false;
  let timer = null;
  const syncClear = val => {
    if (clearBtnEl) clearBtnEl.classList.toggle('hidden', !val);
  };
  const emit = (val, immediate = false) => {
    syncClear(val);
    if (timer) clearTimeout(timer);
    if (immediate || debounceMs <= 0) {
      onSearch(val);
    } else {
      timer = setTimeout(() => onSearch(val), debounceMs);
    }
  };
  inputEl.addEventListener('compositionstart', () => { isComposing = true; });
  inputEl.addEventListener('compositionend', e => {
    isComposing = false;
    emit(e.target.value, true);
  });
  inputEl.addEventListener('input', e => {
    if (isComposing || e.isComposing) return;
    emit(e.target.value, false);
  });
  if (clearBtnEl) {
    if (!clearBtnEl.getAttribute('aria-label')) clearBtnEl.setAttribute('aria-label', '検索語をクリア');
    clearBtnEl.addEventListener('click', () => {
      if (timer) clearTimeout(timer);
      inputEl.value = '';
      syncClear('');
      onSearch('');
      try { inputEl.focus({ preventScroll: true }); } catch (_) {}
    });
  }
}

let _modalA11yKeybound = false;
function ensureModalA11yKeyListener() {
  if (_modalA11yKeybound || typeof document === 'undefined') return;
  _modalA11yKeybound = true;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const promptEl = document.getElementById('prompt-sheet-overlay');
      if (promptEl && typeof promptEl._confirmCancel === 'function') {
        e.preventDefault();
        promptEl._confirmCancel();
        return;
      }
      const confirmEl = document.getElementById('confirm-sheet-overlay');
      if (confirmEl && typeof confirmEl._confirmCancel === 'function') {
        e.preventDefault();
        confirmEl._confirmCancel();
        return;
      }
      const memoEdEl = document.getElementById('memo-editor-overlay');
      if (memoEdEl && typeof memoEdEl._memoEditorCancel === 'function') {
        e.preventDefault();
        memoEdEl._memoEditorCancel();
        return;
      }
      const pushModal = document.getElementById('push-guide-modal');
      if (pushModal) {
        e.preventDefault();
        if (typeof closePushGuideModal === 'function') closePushGuideModal({ withCooldown: true });
        else pushModal.remove();
        return;
      }
      const notifPanel = document.getElementById('notif-panel');
      if (notifPanel) {
        e.preventDefault();
        if (typeof closeNotifPanel === 'function') closeNotifPanel();
        else notifPanel.remove();
        return;
      }
      const modalOverlay = document.getElementById('modal-overlay');
      if (modalOverlay && !modalOverlay.classList.contains('hidden')) {
        e.preventDefault();
        if (!ui.modalLockClose) closeModal();
        return;
      }
      const drawerOverlay = document.getElementById('drawer-overlay');
      if (drawerOverlay && !drawerOverlay.classList.contains('hidden') && typeof closeDrawer === 'function') {
        e.preventDefault();
        closeDrawer();
      }
      return;
    }

    if (e.key === 'Tab') {
      const promptBox = document.getElementById('prompt-sheet-box');
      const confirmBox = document.getElementById('confirm-sheet-box');
      const memoEdEl = document.getElementById('memo-editor-overlay');
      const memoEdBox = memoEdEl ? (memoEdEl.querySelector('[role="dialog"]') || memoEdEl) : null;
      const pushModalEl = document.getElementById('push-guide-modal');
      const pushModalBox = pushModalEl ? (pushModalEl.querySelector('[role="dialog"]') || pushModalEl) : null;
      const notifPanelEl = document.getElementById('notif-panel');
      const notifPanelBox = notifPanelEl ? (notifPanelEl.querySelector('[role="dialog"]') || notifPanelEl) : null;
      const modalOverlay = document.getElementById('modal-overlay');
      const drawerOverlay = document.getElementById('drawer-overlay');
      const drawerAside = (drawerOverlay && !drawerOverlay.classList.contains('hidden')) ? drawerOverlay.querySelector('aside') : null;
      const activeDialog = promptBox
        || confirmBox
        || memoEdBox
        || pushModalBox
        || notifPanelBox
        || ((modalOverlay && !modalOverlay.classList.contains('hidden')) ? document.getElementById('modal-box') : null)
        || drawerAside;
      if (!activeDialog) return;
      const focusables = Array.from(
        activeDialog.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ).filter(el => el.getClientRects().length > 0);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

let _modalDirtyAbort = null;
let _modalClosingConfirmPending = false;

function _markModalAutoDirtyIfEditable(e) {
  const el = e?.target;
  if (!el || el.closest?.('[data-ignore-dirty="1"]')) return;
  if (el.type === 'search' || el.getAttribute?.('role') === 'searchbox') return;
  if (/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName)) {
    ui._modalAutoDirty = true;
  }
}

function openModal(html, onReady, options = {}) {
  const overlay = document.getElementById('modal-overlay');
  const box = document.getElementById('modal-box');
  const body = document.getElementById('modal-body');
  if (!overlay || !body) return;
  ensureModalA11yKeyListener();
  if (overlay.classList.contains('hidden')) {
    ui.modalLastFocusedEl = document.activeElement || null;
    if (typeof options.pushStack !== 'function') ui.modalStack = [];
  }
  if (!Array.isArray(ui.modalStack)) ui.modalStack = [];
  if (typeof options.pushStack === 'function') {
    ui.modalStack.push(options.pushStack);
  }
  if (_modalDirtyAbort) {
    try { _modalDirtyAbort.abort(); } catch (_) {}
    _modalDirtyAbort = null;
  }
  ui.modalToken = (Number(ui.modalToken) || 0) + 1;
  ui.beforeModalClose = typeof options.beforeClose === 'function' ? options.beforeClose : null;
  ui.onModalClose = typeof options.onClose === 'function' ? options.onClose : null;
  ui.modalLockClose = Boolean(options.lockClose);
  ui._modalAutoDirty = false;
  if (box) {
    const wideCls = options.wide
      ? 'w-full max-w-md md:max-w-2xl lg:max-w-4xl'
      : 'w-full max-w-md md:max-w-xl lg:max-w-2xl';
    const mobFullCls = options.mobileFull ? ' modal-box-mobile-full' : '';
    const fixedCls = options.fixedLayout ? ' modal-box-fixed overflow-hidden' : ' overflow-y-auto';
    box.className = `${wideCls} bg-white rounded-3xl p-4 sm:p-6 shadow-2xl modal-max-h${fixedCls} overflow-x-hidden overscroll-none modal-box-pos focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500${mobFullCls}`;
    box.scrollTop = 0;
  }
  overlay.classList.toggle('modal-mobile-full', Boolean(options.mobileFull));
  overlay.classList.toggle('modal-overlay-fixed', Boolean(options.fixedLayout));
  body.innerHTML = html;
  const heading = body.querySelector('h1, h2, h3');
  if (box) {
    if (heading) {
      if (!heading.id) heading.id = 'modal-dynamic-heading';
      box.setAttribute('aria-labelledby', heading.id);
      box.removeAttribute('aria-label');
    } else {
      box.removeAttribute('aria-labelledby');
      box.setAttribute('aria-label', 'ダイアログ');
    }
  }
  overlay.classList.remove('hidden');
  overlay.classList.add('flex');
  lockBodyScroll('modal');

  if (!body.dataset.closeModalDelegated) {
    body.dataset.closeModalDelegated = '1';
    body.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      const btn = e.target?.closest?.('[data-close-modal="1"]');
      if (!btn || !body.contains(btn) || btn.disabled) return;
      const curOverlay = document.getElementById('modal-overlay');
      if (!curOverlay || curOverlay.classList.contains('hidden')) return;
      closeModal();
    });
  }
  if (typeof onReady === 'function') onReady(body);
  body.querySelectorAll('[data-close-modal="1"]').forEach(btn => {
    if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', '閉じる');
  });

  if (options.dirtyGuard !== false) {
    _modalDirtyAbort = new AbortController();
    body.addEventListener('input', _markModalAutoDirtyIfEditable, { signal: _modalDirtyAbort.signal });
    body.addEventListener('change', _markModalAutoDirtyIfEditable, { signal: _modalDirtyAbort.signal });
  }

  requestAnimationFrame(() => {
    if (!box || overlay.classList.contains('hidden')) return;
    if (box.contains(document.activeElement) && document.activeElement !== document.body) return;
    const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (options.autoFocusInput === true && !isCoarse) {
      const firstInput = body.querySelector('input:not([type="hidden"]):not([type="file"]):not([disabled]), textarea:not([disabled]), select:not([disabled])');
      if (firstInput) {
        try { firstInput.focus({ preventScroll: true }); } catch (_) {}
        return;
      }
    }
    try { box.focus({ preventScroll: true }); } catch (_) {}
  });
}

function closeModal(force = false, opts = {}) {
  const overlay = document.getElementById('modal-overlay');
  if (!overlay) return;
  if (overlay.classList.contains('hidden') && !force) return;
  if (!force) {
    if (typeof ui.beforeModalClose === 'function') {
      const allow = ui.beforeModalClose();
      if (allow === false) return;
      if (allow && typeof allow.then === 'function') {
        allow.then(ok => { if (ok !== false) closeModal(true, opts); });
        return;
      }
    } else if (ui._modalAutoDirty) {
      if (_modalClosingConfirmPending) return;
      _modalClosingConfirmPending = true;
      openConfirmDialog({
        title: '未保存の変更',
        message: '入力中の内容を破棄して閉じますか？',
        confirmLabel: '破棄して閉じる',
        cancelLabel: '編集を続ける',
        tone: 'danger'
      }).then(ok => {
        _modalClosingConfirmPending = false;
        if (ok) closeModal(true, { ...opts, popStackOnForce: !opts?.skipStack });
      });
      return;
    }
  }
  const onCloseCb = ui.onModalClose;
  ui.beforeModalClose = null;
  ui.onModalClose = null;
  ui.modalLockClose = false;
  ui._modalAutoDirty = false;
  if (_modalDirtyAbort) {
    try { _modalDirtyAbort.abort(); } catch (_) {}
    _modalDirtyAbort = null;
  }
  if (typeof onCloseCb === 'function') {
    try { onCloseCb(); } catch (_) {}
  }
  try {
    const mBody = document.getElementById('modal-body');
    if (mBody) {
      mBody.querySelectorAll('audio, video').forEach(el => {
        try { el.pause(); } catch (_) {}
        try { el.removeAttribute('src'); el.load(); } catch (_) {}
      });
      mBody.querySelectorAll('iframe').forEach(el => {
        try { el.src = 'about:blank'; } catch (_) {}
      });
    }
  } catch (_) {}

  if (!opts?.skipStack && Array.isArray(ui.modalStack) && ui.modalStack.length > 0 && !force) {
    const restorePrev = ui.modalStack.pop();
    if (typeof restorePrev === 'function') {
      try {
        restorePrev();
        return;
      } catch (_) {}
    }
  }
  if (force && opts?.skipStack) {
    ui.modalStack = [];
  } else if (force && Array.isArray(ui.modalStack) && ui.modalStack.length > 0 && opts?.popStackOnForce === true) {
    const restorePrev = ui.modalStack.pop();
    if (typeof restorePrev === 'function') {
      try {
        restorePrev();
        return;
      } catch (_) {}
    }
  }

  overlay.classList.add('hidden');
  overlay.classList.remove('flex', 'modal-mobile-full', 'modal-overlay-fixed');
  const box = document.getElementById('modal-box');
  if (box) box.classList.remove('modal-box-mobile-full', 'modal-box-fixed');
  unlockBodyScroll('modal');
  const prev = ui.modalLastFocusedEl;
  ui.modalLastFocusedEl = null;
  if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
    try { prev.focus({ preventScroll: true }); } catch (_) {}
  }
  if (ui.pendingBackgroundRender && typeof isSafeForAutoRender === 'function' && isSafeForAutoRender()) {
    ui.pendingBackgroundRender = false;
    if (typeof renderView === 'function') renderView();
  }
}

/**
 * クリップボードへ安全にコピーする（iFrame制限や非対応環境でのフォールバック付き）
 */
async function copyTextToClipboard(text) {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(str);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

// 画面内の複数 <audio> / <video> 要素が同時に再生されないよう排他制御する
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('play', e => {
    const target = e.target;
    if (!target || (target.tagName !== 'AUDIO' && target.tagName !== 'VIDEO')) return;
    document.querySelectorAll('audio, video').forEach(el => {
      if (el !== target && !el.paused) {
        try { el.pause(); } catch (_) {}
      }
    });
  }, true);
}

// ----------------------------------------------------------------------------
// Muse 連携キュー起票 共通クライアントヘルパー（二重送信防止・クールダウン付き）
// ----------------------------------------------------------------------------
const __museReqInFlight = new Set();
const __museReqLastRunAt = new Map();

async function enqueueMuseTaskRequest(type, { songId = '', eventIds = null, cooldownMs = 2500 } = {}) {
  if (!sb) {
    return { ok: false, error: 'オフラインのためMuseへ依頼できませんでした。' };
  }
  const key = `${type}:${songId || (Array.isArray(eventIds) ? eventIds.join(',') : 'all')}`;
  if (__museReqInFlight.has(key)) {
    return { ok: false, code: 'IN_FLIGHT', error: '現在Muse依頼を送信中です。' };
  }
  const now = Date.now();
  const prev = __museReqLastRunAt.get(key) || 0;
  if (cooldownMs > 0 && now - prev < cooldownMs) {
    const waitSec = Math.max(1, Math.ceil((cooldownMs - (now - prev)) / 1000));
    return { ok: false, code: 'COOLDOWN', error: `連続送信を制限しています（あと${waitSec}秒お待ちください）。` };
  }
  __museReqInFlight.add(key);
  try {
    const { data, error } = await sb.rpc('enqueue_muse_task_request', {
      p_type: String(type || ''),
      p_song_id: songId ? String(songId) : null,
      p_event_ids: Array.isArray(eventIds) && eventIds.length ? eventIds.map(String) : null
    });
    if (error) {
      const msg = String(error.message || '');
      if (/enqueue_muse_task_request|does not exist|schema cache/i.test(msg)) {
        return { ok: false, error: 'Muse連携拡張SQL（migration_muse_unify_v20_59.sql）の適用が必要です。' };
      }
      return { ok: false, error: msg || 'Muse依頼の起票に失敗しました。' };
    }
    if (!data?.ok) {
      return { ok: false, code: data?.code || '', error: data?.error || 'Muse依頼を作成できませんでした。' };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err?.message || '通信エラーによりMuse依頼を送信できませんでした。' };
  } finally {
    __museReqInFlight.delete(key);
    __museReqLastRunAt.set(key, Date.now());
  }
}
/**
 * メンバーの誕生日表示（例: "4/15"）。未設定時は空文字
 */
function formatBirthdayMD(member) {
  const m = Number(member?.birth_month);
  const d = Number(member?.birth_day);
  if (!Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${m}/${d}`;
}

function isLeapYear(year) {
  const y = Number(year);
  return Number.isInteger(y) && ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0);
}

/**
 * 指定日（YYYY-MM-DD）が誕生日の現役メンバー一覧を返す（平年の2/29生まれは2/28にマップ）
 */
function getBirthdayMembersOnDate(dateIso) {
  const clean = String(dateIso || getTodayISO()).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return [];
  const targetY = Number(parts[0]);
  const targetM = Number(parts[1]);
  const targetD = Number(parts[2]);
  if (!targetM || !targetD) return [];
  const matchFeb29On28 = !isLeapYear(targetY) && targetM === 2 && targetD === 28;
  return (db.members || [])
    .filter(mem => {
      if (!mem) return false;
      if (typeof isRetiredMember === 'function' && isRetiredMember(mem)) return false;
      const bm = Number(mem.birth_month);
      const bd = Number(mem.birth_day);
      return (bm === targetM && bd === targetD) || (matchFeb29On28 && bm === 2 && bd === 29);
    })
    .sort((a, b) => ((Number(a.cohort) || 999) - (Number(b.cohort) || 999)) || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja'));
}

/**
 * 指定日の翌日〜withinDays日以内に誕生日を迎える現役メンバー一覧を返す
 */
function getUpcomingBirthdayMembers(baseDateIso, withinDays = 7) {
  const clean = String(baseDateIso || getTodayISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return [];
  const res = [];
  for (let offset = 1; offset <= withinDays; offset++) {
    const iso = offsetDateISO(offset, clean);
    const parts = iso.split('-');
    const hits = getBirthdayMembersOnDate(iso);
    hits.forEach(mem => {
      res.push({ member: mem, daysUntil: offset, md: `${Number(parts[1])}/${Number(parts[2])}`, iso });
    });
  }
  return res;
}

// ----------------------------------------------------------------------------
// 会場データベース（venues）共通ヘルパー
// ----------------------------------------------------------------------------
const VENUE_TYPE_META = {
  event: { label: '本番会場', icon: '🎤', cls: 'bg-amber-100 text-amber-900 border-amber-200' },
  practice: { label: '練習会場', icon: '🏫', cls: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
  both: { label: '本番・練習 両方', icon: '🏛️', cls: 'bg-indigo-100 text-indigo-900 border-indigo-200' }
};

function getVenuesList(filterType = '') {
  const list = Array.isArray(db.venues) ? db.venues : [];
  if (filterType === 'event') return list.filter(v => v && (v.venue_type === 'event' || v.venue_type === 'both'));
  if (filterType === 'practice') return list.filter(v => v && (v.venue_type === 'practice' || v.venue_type === 'both'));
  return list;
}

function getVenueById(venueId) {
  if (!venueId) return null;
  return (db.venues || []).find(v => v && String(v.id) === String(venueId)) || null;
}

function canManageVenues() {
  return Boolean(profile?.is_approved && (isAdvisor() || canEditPartPlan() || (typeof canManageAdminTasks === 'function' && canManageAdminTasks())));
}

function buildVenueSelectOptionsHTML(selectedId = '', emptyLabel = '（会場未選択）', filterType = '') {
  const list = getVenuesList(filterType);
  const sel = String(selectedId || '');
  const hasSel = sel && list.some(v => String(v.id) === sel);
  const extra = (!hasSel && sel) ? getVenueById(sel) : null;
  const rows = extra ? [extra, ...list] : list;
  const iconOf = t => (VENUE_TYPE_META[t]?.icon || '📍');
  return [
    `<option value="">${esc(emptyLabel)}</option>`,
    ...rows.map(v => `<option value="${esc(v.id)}" ${String(v.id) === sel ? 'selected' : ''}>${iconOf(v.venue_type)} ${esc(v.name)}</option>`)
  ].join('');
}

function openVenueDetailTab(venueId) {
  if (!venueId) return;
  ui.selectedVenueId = String(venueId);
  ui.tab = 'venues';
  if (typeof renderView === 'function') renderView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ----------------------------------------------------------------------------
// 8. 共通メディアURL解析・曲名正規化・印刷ヘルパー（#20 重複集約）＆ 純粋関数エクスポート（#19, #23）
// ----------------------------------------------------------------------------

function normalizeSongTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s　・．.、,「」『』（）()\-〜~]/g, '');
}

function parseYoutubeStartSeconds(urlStr) {
  const s = String(urlStr || '');
  const hms = s.match(/[?&](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)s?(?:&|#|$)/i);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    return (parseInt(hms[1] || '0', 10) * 3600) +
           (parseInt(hms[2] || '0', 10) * 60) +
           parseInt(hms[3] || '0', 10);
  }
  return 0;
}

/**
 * YouTube（単体・開始秒指定・再生リスト）/ Googleドライブ / Google資料 / 直音声・直動画URLを一元解析する
 */
function parseChoirMediaUrl(rawUrl) {
  const u = safeHttpUrl(rawUrl);
  if (!u) {
    return {
      valid: false,
      provider: 'none',
      mediaType: 'none',
      embedUrl: '',
      openUrl: '',
      startSec: 0,
      isPdf: false
    };
  }

  const ytMatch = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
  if (ytMatch) {
    const startSec = parseYoutubeStartSeconds(u);
    const startQuery = startSec > 0 ? `&start=${startSec}` : '';
    return {
      valid: true,
      provider: 'youtube',
      mediaType: 'iframe',
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0${startQuery}`,
      openUrl: u,
      startSec,
      isPdf: false
    };
  }

  const ytListMatch = u.match(/youtube\.com\/playlist\?.*list=([A-Za-z0-9_-]+)/);
  if (ytListMatch) {
    return {
      valid: true,
      provider: 'youtube_playlist',
      mediaType: 'iframe',
      embedUrl: `https://www.youtube.com/embed/videoseries?list=${ytListMatch[1]}`,
      openUrl: u,
      startSec: 0,
      isPdf: false
    };
  }

  const drvFile = u.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i)
    || (u.match(/drive\.google\.com/i) ? u.match(/[?&]id=([^&#]+)/i) : null);
  if (drvFile && !/drive\.google\.com\/drive\/folders\//i.test(u)) {
    const isPdf = /\.pdf(\?|$)/i.test(u);
    return {
      valid: true,
      provider: 'drive',
      mediaType: 'iframe',
      embedUrl: `https://drive.google.com/file/d/${drvFile[1]}/preview`,
      openUrl: u,
      startSec: 0,
      isPdf
    };
  }

  if (/docs\.google\.com\/(document|presentation|spreadsheets)\/d\//i.test(u) || /drive\.google\.com\/drive\/folders\//i.test(u)) {
    return {
      valid: true,
      provider: 'gdocs',
      mediaType: 'link',
      embedUrl: '',
      openUrl: u,
      startSec: 0,
      isPdf: false
    };
  }

  if (/\.(mp3|m4a|wav|aac|ogg)(\?.*)?$/i.test(u)) {
    return {
      valid: true,
      provider: 'direct_audio',
      mediaType: 'audio',
      embedUrl: u,
      openUrl: u,
      startSec: 0,
      isPdf: false
    };
  }

  if (/\.(mp4|webm|mov)(\?.*)?$/i.test(u)) {
    return {
      valid: true,
      provider: 'direct_video',
      mediaType: 'video',
      embedUrl: u,
      openUrl: u,
      startSec: 0,
      isPdf: false
    };
  }

  return {
    valid: true,
    provider: 'web',
    mediaType: 'link',
    embedUrl: '',
    openUrl: u,
    startSec: 0,
    isPdf: /\.pdf(\?|$)/i.test(u)
  };
}

/**
 * 印刷専用コンテナ（#annual-plan-print-root）を用いた共通A4/しおり印刷ヘルパー
 */
function printHtmlViaPrintRoot(html, docTitle = '', options = {}) {
  const printRoot = typeof document !== 'undefined' ? document.getElementById('annual-plan-print-root') : null;
  if (!printRoot) {
    if (typeof window !== 'undefined' && typeof window.print === 'function') window.print();
    return false;
  }
  printRoot.innerHTML = String(html || '');
  // 印刷直前のDOM最終ガード：係分担の3カラム枠（.cs-role-grid）の本文セルがすべて空/記号のみなら要素ごと除去
  try {
    printRoot.querySelectorAll('table.cs-role-grid').forEach(tbl => {
      const cells = Array.from(tbl.querySelectorAll('tbody td'));
      if (!cells.length) return;
      const hasAny = cells.some(td => {
        const txt = String(td.textContent || '')
          .replace(/[\s\u3000\u00A0\u200B-\u200D\uFEFF\r\n]+/g, '')
          .trim();
        return Boolean(txt && !/^[-‐‑‒–—―ー−_・□☐]+$/.test(txt));
      });
      if (!hasAny) tbl.remove();
    });
  } catch (_) {}
  const prevTitle = document.title;
  if (docTitle) document.title = String(docTitle);

  const cleanup = () => {
    document.title = prevTitle;
    try { printRoot.innerHTML = ''; } catch (_) {}
    try { document.getElementById('print-system-font-override')?.remove(); } catch (_) {}
    try { document.getElementById('print-dynamic-page-style')?.remove(); } catch (_) {}
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  const triggerPrint = async () => {
    try {
      if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.ready?.then === 'function') {
        await Promise.race([document.fonts.ready, new Promise(res => setTimeout(res, 1200))]);
      }
    } catch (_) {}
    try {
      // 万一 Google Fonts 等の外部フォントCSSが残存しても印刷時は screen 専用に限定
      document.querySelectorAll('link[rel="stylesheet"][href*="fonts.googleapis.com"]').forEach(lk => {
        if (lk.getAttribute('media') !== 'screen') lk.setAttribute('media', 'screen');
      });
      const existingPageStyle = document.getElementById('print-dynamic-page-style');
      if (existingPageStyle) existingPageStyle.remove();
      if (options && typeof options.pageStyle === 'string' && options.pageStyle.trim()) {
        const dynPage = document.createElement('style');
        dynPage.id = 'print-dynamic-page-style';
        dynPage.textContent = options.pageStyle;
        document.head.appendChild(dynPage);
      }
      const existingOverride = document.getElementById('print-system-font-override');
      if (existingOverride) existingOverride.remove();
      const overrideStyle = document.createElement('style');
      overrideStyle.id = 'print-system-font-override';
      overrideStyle.textContent = '@media print { *, *::before, *::after { font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important; } }';
      document.head.appendChild(overrideStyle);
    } catch (_) {}
    window.print();
    setTimeout(cleanup, 15000);
  };
  setTimeout(() => { triggerPrint(); }, 40);
  return true;
}

function resolveAccordionNavGroupId(groups, currentOpenId, activeGroupId, tabChanged) {
  const ids = new Set((groups || []).map(g => g && g.id).filter(Boolean));
  const validActive = activeGroupId && ids.has(activeGroupId) ? activeGroupId : '';
  if (tabChanged && validActive) return validActive;
  if (currentOpenId === '') return '';
  if (currentOpenId && ids.has(currentOpenId)) return currentOpenId;
  return validActive || ((groups || []).find(g => g && g.id)?.id || '');
}

function toggleAccordionNavGroupId(currentOpenId, clickedGroupId) {
  if (!clickedGroupId) return '';
  return currentOpenId === clickedGroupId ? '' : clickedGroupId;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    CHOIR_APP_VERSION,
    assertAffectedRows,
    withButtonLock,
    computeDefaultCohortsForFiscalYear,
    createInitialDb,
    createInitialUi,
    resolveAccordionNavGroupId,
    toggleAccordionNavGroupId,
    getJstNowParts,
    getTodayISO,
    offsetDateISO,
    addMonthsClampedISO,
    toLocalDateISO,
    formatJPDate,
    getWeekdayIndex,
    nowTimeStr,
    getNowJstMinutes,
    daysUntilFromBase,
    getFiscalYearFromISO,
    minToTime,
    isLeapYear,
    getBirthdayMembersOnDate,
    getUpcomingBirthdayMembers,
    normalizeSongTitleKey,
    parseChoirMediaUrl,
    escapeCsvCell,
    safeHttpUrl,
    parseAccountingReceiptRef,
    formatErrorJP,
    detectSection,
    parseMeasureInfo,
    doesMusicalPartMatchTarget,
    MAX_PARENT_MILESTONES_PER_SONG,
    buildSongMilestoneHierarchy,
    isOrphanGcalAutoDailyPlan,
    isAutoGeneratedCalendarGoal,
    getEffectivePracticeGoal,
    hasActivePracticePlan,
    isCalendarManagedEmptyOffDay,
    isEffectiveOffDay,
    extractTimeWindowFromCalendarText,
    resolveCalendarPracticeWindow,
    getPlanByDate,
    getExternalOrHallPracticeInfo,
    isAdvisorOrExternalStaff,
    isExternalLecturerProfile,
    needsExternalLecturerSymbolSetup,
    EVENT_TYPE_META,
    inferEventTypeFromName,
    resolveEventType,
    isPartialMemberEvent,
    getNextEvent,
    getNextEvents,
    getNextEventForSong,
    getEventsOnDate,
    getCalendarSyncActivitiesOnDate,
    resolvePlanLinkedEvents,
    computeEventDateOffsetDays,
    shiftEventDateISO,
    formatParentEventOffsetLabel,
    mapEventRowToApp,
    mapEventAppToRow,
    filterVisibleAdminTaskRow,
    filterVisibleAdminTasks
  });
}

// ============================================================================
// End of js/core.js

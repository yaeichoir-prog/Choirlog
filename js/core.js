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
// 2. アプリ共有状態（全モジュールから参照）
// ----------------------------------------------------------------------------
window.ChoirViews = window.ChoirViews || {};

let sb = null;
let currentUser = null;
let profile = null;

const db = {
  songs: [],
  milestones: [],
  tasks: [],
  milestoneDrafts: [],
  adminTasks: [],
  milestonesLoaded: false,
  songAttrs: {},
  events: [],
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
  allMemosLoaded: false,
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
  members: [],
  cohorts: [7, 8, 9, 10],
  driveGasUrl: '',
  driveGasToken: '',
  adminTaskTemplatesCustom: null,
  annualPlans: {},
  calendarSyncItems: [],
  googleSyncConfig: null,
  _lazyLoaded: { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false },
  _lazyInFlight: { competition: null, postExtras: null, voiceCatalog: null, adminTaskTemplates: null },
  _lazyRetryAfter: {}
};

const ui = {
  tab: 'today',
  syncStatusIcon: '⚡',
  todaySubTab: 'plan',
  otherPartsOpen: false,
  planDraft: null,
  exDraft: null,
  partPlanDrafts: {},
  diaryActualDrafts: {},
  advReplyDrafts: {},
  advIntDrafts: {},
  absDraft: null,
  advStudentDraft: null,
  recordTargets: [],
  recDraftRaw: '',
  recDraftSection: '',
  recDraftDriveUrl: '',
  recDraftScope: 'auto',
  lastSavedMemos: [],
  isRecording: false,
  mediaRecorder: null,
  recStream: null,
  recTimer: null,
  recSeconds: 0,
  recBlob: null,
  recUrl: '',
  recMime: '',
  recExt: 'webm',
  pendingRecBackupMeta: null,
  recBackupChecked: false,
  playingMemoId: '',
  voicesPerspective: 'all',
  voicesEventId: '',
  voicesEventFilter: '',
  voicesSongFilter: '',
  recEventTag: '',
  recEventScope: 'all',
  recLinkedEventId: '',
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
  lastSyncAt: 0,
  lastLocalWriteAt: 0,
  realtimeChannel: null,
  realtimeDebounceTimer: null,
  pendingBackgroundRender: false,
  _lastSidebarSig: '',
  repQuery: '',
  repUsage: 'all',
  repVoicing: 'all',
  repAccomp: 'all',
  repComposer: '',
  repOnlySheet: false,
  repOnlyPracticeAudio: false,
  repOnlyRefAudio: false,
  repSort: 'default',
  playingRepId: '',
  drawerOpenGroup: ''
};

/**
 * ログアウト・アカウント切替時に前ユーザーの編集ドラフトや録音状態を安全にリセットする
 */
function resetSessionState() {
  if (typeof teardownRealtimeSync === 'function') teardownRealtimeSync();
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
  ui.isRecording = false;
  ui.isStartingRec = false;
  ui.recSeconds = 0;

  db.songs = [];
  db.milestones = [];
  db.tasks = [];
  db.milestoneDrafts = [];
  db.adminTasks = [];
  db.milestonesLoaded = false;
  db.songAttrs = {};
  db.events = [];
  db.venues = [];
  db.eventsInitialized = false;
  db.voiceLibrary = [];
  db.songDatabase = [];
  db.songDatabaseInitialized = false;
  db.dailyPlans = {};
  db.exercises = {};
  db.catalog = [];
  db.catalogFromDb = false;
  db.fetchedDiaryDates = {};
  db.fetchedSongMemoIds = {};
  db.fetchedEventMemoIds = {};
  db.allMemosLoaded = false;
  db.memos = [];
  db.competitionRecords = [];
  db.advisorLockedCompEventIds = [];
  db.competitionSongs = [];
  db.competitionJudges = [];
  db.competitionNotes = [];
  db.competitionAttachments = [];
  db.postEventLinks = [];
  db.postAttachments = [];
  db.advisorMessages = [];
  db.internalMemos = {};
  db.absences = [];
  db.members = [];
  db._memberNameMap = null;
  db.driveGasUrl = '';
  db.driveGasToken = '';
  db.instagramUrl = '';
  db.nightlyBatchStatus = null;
  db.adminTaskTemplatesCustom = null;
  db.annualPlans = {};
  db.calendarSyncItems = [];
  db.googleSyncConfig = null;
  db._lazyLoaded = { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false };
  db._lazyInFlight = { competition: null, postExtras: null, voiceCatalog: null, adminTaskTemplates: null };
  db._lazyRetryAfter = {};

  ui.tab = 'today';
  ui.syncStatusIcon = '⚡';
  ui.todaySubTab = 'plan';
  ui.otherPartsOpen = false;
  ui.planDraft = null;
  ui.exDraft = null;
  ui.partPlanDrafts = {};
  ui.diaryActualDrafts = {};
  ui.diaryEventDrafts = {};
  ui.diaryLoadedBase = {};
  ui.advReplyDrafts = {};
  ui.advIntDrafts = {};
  ui.absDraft = null;
  ui.advStudentDraft = null;
  ui.evDraft = null;
  ui.editingEventId = '';
  ui.recordTargets = [];
  ui.recDraftRaw = '';
  ui.recDraftSection = '';
  ui.recDraftDriveUrl = '';
  ui.recDraftScope = 'auto';
  ui.lastSavedMemos = [];
  if (ui.recUrl) {
    try { URL.revokeObjectURL(ui.recUrl); } catch (_) {}
  }
  ui.recBlob = null;
  ui.recUrl = '';
  ui.recMime = '';
  ui.isRecPaused = false;
  ui.recLiveBytes = 0;
  ui.recAdvOpen = false;
  ui.pendingRecBackupMeta = null;
  ui.recBackupChecked = false;
  ui.playingMemoId = '';
  ui.diaryFullEditOpen = false;
  ui.songPartEditOpen = false;
  ui.repFilterDrawerOpen = false;
  ui.adminTaskEventShowDone = true;
  ui.dismissedParentDonePrompt = {};
  if (typeof window.updateFloatingRecBar === 'function') {
    window.updateFloatingRecBar();
  }
  ui.voicesPerspective = 'all';
  ui.voicesEventId = '';
  ui.voicesEventFilter = '';
  ui.voicesSongFilter = '';
  ui.recEventTag = '';
  ui.recEventScope = 'all';
  ui.recLinkedEventId = '';
  ui.recIsDedicatedEventMemo = false;
  ui.recVenueId = '';
  ui.recPendingFiles = [];
  ui.venueSearch = '';
  ui.venueTypeFilter = '';
  ui.selectedVenueId = '';
  ui.adminTaskTab = 'all';
  ui.adminTaskCatFilter = 'all';
  ui.adminTaskEventFilter = 'all';
  ui.adminTaskAssigneeFilter = 'all';
  ui.adminTaskFyFilter = 'all';
  ui.adminTaskKw = '';
  ui.adminTaskPastOnlyDone = true;
  ui.adminTaskHideSeasonal = false;
  ui.openAdminTaskCommentIds = new Set();
  ui.diarySubTab = 'diary';
  ui.diaryDate = '';
  ui.searchQuery = '';
  ui.searchSongId = '';
  ui.searchEventId = '';
  ui.searchPart = '';
  ui.searchOnlyMedia = false;
  ui.searchShowCleared = true;
  ui.selectedEventId = '';
  ui.showPastEvents = false;
  ui.selectedSongId = '';
  ui.songListScope = 'active';
  ui.songSortMode = 'suite';
  ui.songIssueFilter = 'all_view';
  ui.songIssueSort = 'measure';
  ui.songIssueStatus = 'all';
  ui.createExerciseSubTab = 'edit';
  ui.createPartTarget = 'ソプラノ';
  ui.absenceFilter = 'upcoming';
  ui.advisorFilter = 'all';
  ui.libCategory = 'all';
  ui.libMediaType = 'all';
  ui.libOnlyPinned = false;
  ui.libQuery = '';
  ui.libSelectedTags = [];
  ui.libTagPaletteOpen = false;
  ui.playingLibId = '';
  ui.playingSongRefKey = '';
  ui.rosterCohortFilter = 'all';
  ui.rosterStatusFilter = 'active';
  ui.repVisibleLimit = 48;
  ui.voicesVisibleLimit = 40;
  ui.lastSyncAt = 0;
  ui.lastLocalWriteAt = 0;
  ui.pendingBackgroundRender = false;
  ui._lastSidebarSig = '';
  ui.repQuery = '';
  ui.repUsage = 'all';
  ui.repVoicing = 'all';
  ui.repAccomp = 'all';
  ui.repComposer = '';
  ui.repOnlySheet = false;
  ui.repOnlyPracticeAudio = false;
  ui.repOnlyRefAudio = false;
  ui.repSort = 'default';
  ui.playingRepId = '';
  ui.drawerOpenGroup = '';
  ui.annualPlanFiscalYear = null;
  ui.annualPlanDrafts = {};
  ui.annualPlanDirtyMap = {};

  if (typeof teardownNotificationsState === 'function') teardownNotificationsState();
  if (typeof resetMuseSessionState === 'function') resetMuseSessionState();
  if (typeof resetTasksSessionState === 'function') resetTasksSessionState();
  if (typeof resetAnnualPlanSessionState === 'function') resetAnnualPlanSessionState();
}

// ----------------------------------------------------------------------------
// 3. Supabase 接続・データ一括ロード・共通メタ保存
// ----------------------------------------------------------------------------

/**
 * 保存済みのSupabase接続先を取得する（未設定・不正値の場合はデフォルト接続先にフォールバック）
 */
function getStoredConfig() {
  try {
    const savedUrl = (localStorage.getItem(CFG_URL_KEY) || '').trim();
    const savedKey = (localStorage.getItem(CFG_ANON_KEY) || '').trim();
    const url = /^https?:\/\//i.test(savedUrl) ? savedUrl : DEFAULT_SUPABASE_URL;
    const key = savedKey || DEFAULT_SUPABASE_KEY;
    return { url, key };
  } catch (_) {
    return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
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
  } catch (_) {}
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
  }
};

function inferEventTypeFromName(name, seriesKey = '') {
  const src = `${String(name || '')} ${String(seriesKey || '')}`;
  if (/(コンクール|コンテスト|高文連|Nコン|アンサンブル|大会|予選|本選)/i.test(src)) return 'competition';
  if (/(合唱祭|フェスティバル|フェス|講評|音楽祭|交流会)/i.test(src)) return 'festival';
  return 'concert';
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
    eventType: EVENT_TYPE_META[String(r.event_type || '')] ? String(r.event_type) : ''
  };
}

function mapEventAppToRow(ev, nowIso) {
  const resolvedType = EVENT_TYPE_META[String(ev.eventType || '')]
    ? String(ev.eventType)
    : inferEventTypeFromName(ev.name, ev.seriesKey);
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

async function openPrivateAttachmentViewer(att) {
  if (!sb || !att?.storage_path) return;
  try {
    const bucket = att.storage_bucket || COMP_ATTACHMENT_BUCKET;
    const { data, error } = await sb.storage.from(bucket).createSignedUrl(att.storage_path, 300);
    if (error || !data?.signedUrl) {
      showToast(`ファイルを表示できません: ${error?.message || '権限またはURL生成エラー'}`, 'error');
      return;
    }
    const url = data.signedUrl;
    const isPdf = String(att.mime_type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(att.file_name || '');
    if (isPdf) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    openModal(`
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-900 truncate">🖼️ ${esc(att.file_name || '添付画像')}</h3>
          <a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 text-[10px] font-extrabold shrink-0">別タブで開く ↗</a>
        </div>
        <div class="max-h-[72vh] overflow-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center">
          <img src="${esc(url)}" alt="${esc(att.file_name || '添付画像')}" class="max-w-full h-auto">
        </div>
        <button type="button" data-close-modal="1" class="w-full py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    `, null, { wide: true });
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

async function uploadEventScheduleFile(eventId, file, eventName = '') {
  if (!sb) throw new Error('データベース未接続です');
  if (!file) throw new Error('ファイルが選択されていません');
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) throw new Error('ファイルサイズは10MB以下にしてください');
  const origName = String(file.name || 'schedule').trim();
  const mime = String(file.type || '');

  // Googleドライブ（GAS）が設定済みの場合は録音と同じ個人ドライブの「本番予定表」フォルダへ保存
  const gasUrl = String(db.driveGasUrl || '').trim();
  if (gasUrl && !gasUrl.includes('placeholder')) {
    const base64Data = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
      r.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
      r.readAsDataURL(file);
    });
    const cleanEv = String(eventName || '').trim().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
    const stamp = getTodayISO().replace(/-/g, '');
    const uploadName = cleanEv ? `${stamp}_${cleanEv}_${origName}` : `${stamp}_${origName}`;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 45000) : null;
    let res;
    try {
      res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'uploadMedia',
          category: 'schedule',
          token: db.driveGasToken || '',
          eventId: String(eventId || ''),
          eventName: String(eventName || ''),
          fileName: uploadName,
          mimeType: mime || 'application/octet-stream',
          base64Data
        }),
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
    if (!res.ok) throw new Error(`Googleドライブ送信失敗 (HTTP ${res.status})`);
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text || '{}'); } catch (_) {
      throw new Error('GASからの応答を解析できませんでした（デプロイ設定を確認してください）');
    }
    if (!json.fileUrl) {
      throw new Error(`Googleドライブ保存失敗: ${json.error || 'URL未取得'}`);
    }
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

  // GAS未設定時のフォールバック：Supabase Storage (event-schedules)
  const extMatch = origName.match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : (mime === 'application/pdf' ? 'pdf' : 'jpg');
  const safeFolder = String(eventId || 'draft').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = `${safeFolder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('event-schedules').upload(filePath, file, {
    contentType: mime || undefined,
    upsert: false
  });
  if (error) throw new Error(`アップロード失敗: ${error.message}`);
  const { data: pub } = sb.storage.from('event-schedules').getPublicUrl(filePath);
  return {
    id: genId('sf'),
    name: origName,
    url: pub?.publicUrl || '',
    path: filePath,
    storage: 'supabase',
    mime,
    uploadedBy: profile?.nickname || '部員',
    uploadedByUid: currentUser?.id || '',
    uploadedAt: new Date().toISOString()
  };
}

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
  return {
    id: String(r.id),
    sortIndex: Number(r.sort_index) || 0,
    usage: String(r.usage || ''),
    voicing: sp.voicing,
    accompaniment: sp.accompaniment,
    title: String(r.title || ''),
    composer: String(r.composer || ''),
    duration: String(r.duration || ''),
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
  return {
    id: String(it.id || genId('rep')),
    sort_index: idx + 1,
    usage: String(it.usage || ''),
    voicing: sp.voicing,
    accompaniment: sp.accompaniment,
    title: String(it.title || ''),
    composer: String(it.composer || ''),
    duration: String(it.duration || ''),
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

const REP_CACHE_STORAGE_KEY = 'choirlog_rep_cache_v1';

function markLocalWrite() {
  ui.lastLocalWriteAt = Date.now();
}

function readRepertoireLocalCache() {
  try {
    const raw = localStorage.getItem(REP_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0 && typeof parsed.maxUpdatedAt === 'string') {
      return parsed;
    }
  } catch (_) {}
  return null;
}

function writeRepertoireLocalCache(items, maxUpdatedAt) {
  try {
    if (!Array.isArray(items) || !items.length) {
      localStorage.removeItem(REP_CACHE_STORAGE_KEY);
      return;
    }
    localStorage.setItem(REP_CACHE_STORAGE_KEY, JSON.stringify({
      maxUpdatedAt: String(maxUpdatedAt || new Date().toISOString()),
      items
    }));
  } catch (_) {}
}

async function fetchAndCacheRepertoireFromSupabase() {
  if (!sb) return false;
  try {
    const { data, error } = await sb
      .from('repertoire_items')
      .select('*')
      .order('sort_index', { ascending: true })
      .limit(2000);
    if (error || !Array.isArray(data) || data.length === 0) return false;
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

/**
 * アプリ起動時・手動同期・画面復帰時の軽量差分同期を行う
 */
async function loadAllData(options = {}) {
  if (!sb) return;
  const deltaOnly = Boolean(options && options.deltaOnly);
  const preserveHistory = Boolean((options && options.preserveHistory) || deltaOnly);
  const forceFull = Boolean(options && options.forceFull);
  const silent = Boolean(options && options.silent);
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
        calSyncRes
      ] = await Promise.all([
        sb.from('songs').select('*').order('target_date', { ascending: true }),
        sb.from('daily_plans').select('*').gte('date', offsetDateISO(-14)).lte('date', offsetDateISO(45)).order('date', { ascending: true }),
        sb.from('exercises').select('*').gte('date', offsetDateISO(-14)).lte('date', offsetDateISO(45)).order('date', { ascending: true }),
        sb.from('memos').select('*').order('created_at', { ascending: false }).limit(DELTA_MEMO_LIMIT),
        sb.from('advisor_messages').select('*').order('created_at', { ascending: false }).limit(80),
        sb.from('absences').select('*').order('target_date', { ascending: false }).limit(DELTA_ABS_LIMIT),
        sb.from('profiles').select('id, nickname, part, cohort, role, sub_roles, member_status, song_parts, is_approved, birth_month, birth_day'),
        sb.from('admin_tasks').select('*').order('created_at', { ascending: false }).limit(300),
        sb.from('choir_events').select('*').order('date', { ascending: true }),
        sb.from('milestones').select('*').order('due_date', { ascending: true }),
        sb.from('tasks').select('*').order('created_at', { ascending: true }),
        sb.from('milestone_drafts').select('*').eq('status', 'pending'),
        sb.from('calendar_sync_items').select('*').gte('target_date', offsetDateISO(-14)).lte('target_date', offsetDateISO(45)).order('target_date', { ascending: true })
      ]);

      if (Array.isArray(songsRes?.data)) db.songs = songsRes.data;
      if (!calSyncRes?.error && Array.isArray(calSyncRes?.data)) {
        const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
        calSyncRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
        db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
      }
      if (!adminTasksRes?.error && Array.isArray(adminTasksRes?.data)) db.adminTasks = adminTasksRes.data;
      if (!eventsRes?.error && Array.isArray(eventsRes?.data)) {
        db.events = eventsRes.data.map(mapEventRowToApp);
        db.eventsInitialized = true;
      }
      if (!msRes?.error && Array.isArray(msRes?.data)) { db.milestones = msRes.data; db.milestonesLoaded = true; }
      if (!tkRes?.error && Array.isArray(tkRes?.data)) db.tasks = tkRes.data;
      if (!drRes?.error && Array.isArray(drRes?.data)) db.milestoneDrafts = drRes.data;
      rebuildSongMilestones();
      (plansRes?.data || []).forEach(p => { db.dailyPlans[String(p.date).slice(0, 10)] = p; });
      (exRes?.data || []).forEach(e => { db.exercises[String(e.date).slice(0, 10)] = e; });

      if (Array.isArray(memosRes?.data)) {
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

      if (Array.isArray(advRes?.data)) db.advisorMessages = advRes.data;
      if (Array.isArray(absRes?.data)) {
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
      if (Array.isArray(profRes?.data)) {
        db.members = profRes.data.filter(m => m.is_approved);
        db._memberNameMap = null;
        if (currentUser?.id) {
          const freshMe = db.members.find(m => m.id === currentUser.id);
          if (freshMe && profile) profile = { ...profile, ...freshMe };
        }
      }
      ui.lastSyncAt = Date.now();
      setSyncIcon('⚡');
      return;
    }

    // app_meta は肥大化しない設定キーのみピンポイント取得
    let metaQuery = sb.from('app_meta').select('key, value');
    if (typeof metaQuery.in === 'function') {
      metaQuery = metaQuery.in('key', ['cohorts', 'drive_gas_url', 'drive_gas_token', 'instagram_url', 'nightly_batch_status', 'google_sync_config']);
    }

    // 書庫データはローカルキャッシュの最新タイムスタンプ1行（約60B）だけ照合し、未変更なら50KB通信を完全スキップ
    const cachedRep = !forceFull ? readRepertoireLocalCache() : null;
    const repHeadPromise = sb
      .from('repertoire_items')
      .select('updated_at')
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
      calSyncRes
    ] = await Promise.all([
      sb.from('songs').select('*').order('target_date', { ascending: true }),
      sb.from('daily_plans').select('*').gte('date', offsetDateISO(-30)).lte('date', offsetDateISO(75)).order('date', { ascending: true }),
      sb.from('exercises').select('*').gte('date', offsetDateISO(-30)).lte('date', offsetDateISO(75)).order('date', { ascending: true }),
      sb.from('memos').select('*').order('created_at', { ascending: false }).limit(180),
      sb.from('advisor_messages').select('*').order('created_at', { ascending: false }).limit(120),
      isAdvisor() ? sb.from('advisor_internal_memos').select('*') : Promise.resolve({ data: [], error: null }),
      sb.from('absences').select('*').order('target_date', { ascending: false }).limit(120),
      sb.from('profiles').select('id, nickname, part, cohort, role, sub_roles, member_status, song_parts, is_approved, birth_month, birth_day'),
      metaQuery,
      sb.from('choir_events').select('*').order('date', { ascending: true }),
      repHeadPromise,
      sb.from('song_attributes').select('*'),
      sb.from('admin_tasks').select('*').order('created_at', { ascending: false }).limit(300),
      sb.from('venues').select('*').order('name', { ascending: true }).limit(300),
      sb.from('milestones').select('*').order('due_date', { ascending: true }),
      sb.from('tasks').select('*').order('created_at', { ascending: true }),
      sb.from('milestone_drafts').select('*').eq('status', 'pending'),
      sb.from('calendar_sync_items').select('*').gte('target_date', offsetDateISO(-30)).lte('target_date', offsetDateISO(75)).order('target_date', { ascending: true })
    ]);

    const coreResults = [songsRes, plansRes, exRes, memosRes, advRes, intRes, absRes, profRes, metaRes];
    const firstErr = coreResults.find(r => r && r.error)?.error;
    if (firstErr) {
      console.warn('[ChoirLog loadAllData partial warning]', firstErr);
    }

    db.songs = songsRes.data || [];
    if (!msRes?.error && Array.isArray(msRes?.data)) { db.milestones = msRes.data; db.milestonesLoaded = true; }
    if (!tkRes?.error && Array.isArray(tkRes?.data)) db.tasks = tkRes.data;
    if (!drRes?.error && Array.isArray(drRes?.data)) db.milestoneDrafts = drRes.data;
    rebuildSongMilestones();

    const nextPlans = preserveHistory ? { ...db.dailyPlans } : {};
    (plansRes.data || []).forEach(p => { nextPlans[String(p.date).slice(0, 10)] = p; });
    db.dailyPlans = nextPlans;

    const nextEx = preserveHistory ? { ...db.exercises } : {};
    (exRes.data || []).forEach(e => { nextEx[String(e.date).slice(0, 10)] = e; });
    db.exercises = nextEx;

    if (!db._lazyLoaded?.voiceCatalog) {
      db.catalogFromDb = false;
      db.catalog = DEFAULT_CATALOG.map(c => ({ ...c }));
    }

    const freshMemos = memosRes.data || [];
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

    db.advisorMessages = advRes.data || [];

    db.internalMemos = {};
    (intRes.data || []).forEach(r => { db.internalMemos[r.message_id] = r.memo || ''; });

    db.absences = absRes.data || [];
    db.members = (profRes.data || []).filter(m => m.is_approved);
    db._memberNameMap = null;
    if (currentUser?.id) {
      const freshMe = db.members.find(m => m.id === currentUser.id);
      if (freshMe && profile) {
        profile = { ...profile, ...freshMe };
      }
    }

    // メタ情報の初期化（アカウント切替時の残留防止）
    db.events = [];
    db.eventsInitialized = false;
    db.songDatabase = [];
    db.songDatabaseInitialized = false;
    db.songAttrs = {};
    db.driveGasUrl = '';
    db.driveGasToken = '';
    db.instagramUrl = '';
    db.googleSyncConfig = null;
    if (!preserveHistory || forceFull) {
      db.annualPlans = {};
      db.calendarSyncItems = [];
      db.voiceLibrary = [];
      db.competitionRecords = [];
      db.advisorLockedCompEventIds = [];
      db.competitionSongs = [];
      db.competitionJudges = [];
      db.competitionNotes = [];
      db.competitionAttachments = [];
      db.postEventLinks = [];
      db.postAttachments = [];
      db.adminTaskTemplatesCustom = null;
      db._lazyLoaded = { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false };
      db._lazyRetryAfter = {};
    }
    if (!calSyncRes?.error && Array.isArray(calSyncRes?.data)) {
      const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
      calSyncRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
      db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
    }

    const metaMap = {};
    (metaRes.data || []).forEach(r => { metaMap[r.key] = r.value; });
    if (Array.isArray(metaMap.cohorts) && metaMap.cohorts.length) db.cohorts = metaMap.cohorts;
    if (typeof metaMap.drive_gas_url === 'string') db.driveGasUrl = metaMap.drive_gas_url;
    if (typeof metaMap.drive_gas_token === 'string') db.driveGasToken = metaMap.drive_gas_token;
    if (typeof metaMap.instagram_url === 'string') db.instagramUrl = metaMap.instagram_url;
    if (metaMap.nightly_batch_status && typeof metaMap.nightly_batch_status === 'object') db.nightlyBatchStatus = metaMap.nightly_batch_status;
    if (metaMap.google_sync_config && typeof metaMap.google_sync_config === 'object') db.googleSyncConfig = metaMap.google_sync_config;

    if (!eventsTableRes?.error && Array.isArray(eventsTableRes?.data)) {
      db.events = eventsTableRes.data.map(mapEventRowToApp);
      db.eventsInitialized = true;
    }

    if (!adminTasksTableRes?.error && Array.isArray(adminTasksTableRes?.data)) {
      db.adminTasks = adminTasksTableRes.data;
    } else if (!preserveHistory) {
      db.adminTasks = [];
    }

    if (!venuesRes?.error && Array.isArray(venuesRes?.data)) {
      db.venues = venuesRes.data.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
    } else if (!preserveHistory) {
      db.venues = [];
    }

    if (forceFull) {
      await ensureTabDataLoaded(ui.tab, { force: true });
    }

    // 書庫データのキャッシュヒット判定（一致時は0Bで即復元、差分がある場合のみバックグラウンドまたは即時取得）
    const latestRepUpd = Array.isArray(repHeadRes?.data) && repHeadRes.data[0]?.updated_at
      ? String(repHeadRes.data[0].updated_at)
      : '';
    if (cachedRep && latestRepUpd && cachedRep.maxUpdatedAt === latestRepUpd) {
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
    setSyncIcon(firstErr ? '⚠️' : '⚡');
  } catch (err) {
    setSyncIcon('⚠️');
    if (!silent) showToast(`データ同期エラー：${err.message || err}`, 'error');
  }
}

const LAZY_TAB_GROUPS = {
  events: ['competition', 'postExtras'],
  manageEvents: ['competition', 'postExtras'],
  stageHistory: ['competition', 'postExtras'],
  venues: ['competition', 'postExtras'],
  repertoire: ['competition'],
  record: ['competition', 'postExtras'],
  voices: ['competition', 'postExtras'],
  diary: ['competition', 'postExtras'],
  songs: ['postExtras'],
  library: ['voiceCatalog'],
  createExercise: ['voiceCatalog'],
  createPart: ['voiceCatalog'],
  adminTasks: ['adminTaskTemplates']
};

async function loadLazyGroupOnce(group, force = false) {
  if (!sb || !group) return false;
  if (!db._lazyLoaded) db._lazyLoaded = { competition: false, postExtras: false, voiceCatalog: false, adminTaskTemplates: false };
  if (!db._lazyInFlight) db._lazyInFlight = { competition: null, postExtras: null, voiceCatalog: null, adminTaskTemplates: null };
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
        if (Array.isArray(compRecordsRes?.data)) db.competitionRecords = compRecordsRes.data;
        if (!compSongsRes?.error && Array.isArray(compSongsRes?.data)) db.competitionSongs = compSongsRes.data;
        if (!compJudgesRes?.error && Array.isArray(compJudgesRes?.data)) db.competitionJudges = compJudgesRes.data;
        if (!compNotesRes?.error && Array.isArray(compNotesRes?.data)) db.competitionNotes = compNotesRes.data;
        if (!compAttsRes?.error && Array.isArray(compAttsRes?.data)) db.competitionAttachments = compAttsRes.data;
        if (Array.isArray(lockedCompRes?.data)) db.advisorLockedCompEventIds = lockedCompRes.data;
      } else if (group === 'postExtras') {
        const [postEvLinksRes, postAttsRes] = await Promise.all([
          sb.from('post_event_links').select('*').order('created_at', { ascending: false }).limit(1000),
          sb.from('post_attachments').select('*').order('created_at', { ascending: true }).limit(1000)
        ]);
        if (postEvLinksRes?.error) throw postEvLinksRes.error;
        if (Array.isArray(postEvLinksRes?.data)) db.postEventLinks = postEvLinksRes.data;
        if (!postAttsRes?.error && Array.isArray(postAttsRes?.data)) db.postAttachments = postAttsRes.data;
      } else if (group === 'voiceCatalog') {
        const [voiceLibTableRes, catRes] = await Promise.all([
          sb.from('voice_library_items').select('*').order('updated_at', { ascending: false }),
          sb.from('exercise_catalog').select('*').order('sort_order', { ascending: true })
        ]);
        if (voiceLibTableRes?.error) throw voiceLibTableRes.error;
        if (Array.isArray(voiceLibTableRes?.data)) {
          db.voiceLibrary = voiceLibTableRes.data.map(mapVoiceLibRowToApp);
        }
        if (!catRes?.error) {
          db.catalogFromDb = Boolean(catRes?.data && catRes.data.length);
          db.catalog = db.catalogFromDb ? catRes.data : DEFAULT_CATALOG.map(c => ({ ...c }));
        }
      } else if (group === 'adminTaskTemplates') {
        const { data, error } = await sb
          .from('app_meta')
          .select('key, value')
          .eq('key', 'admin_task_templates')
          .maybeSingle();
        if (error) throw error;
        db.adminTaskTemplatesCustom = (data && data.value && typeof data.value === 'object') ? data.value : null;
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
      const { error } = await delQuery.in('id', chunk);
      if (error) throw error;
    } else {
      for (const delId of chunk) {
        const { error } = await sb.from(tableName).delete().eq('id', delId);
        if (error) throw error;
      }
    }
  }
}

/**
 * 本番・ステージ構成一覧を正規化テーブル choir_events へ保存する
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
 * 単一の本番データを最新の choir_events とマージして保存・削除する
 */
async function mutateEventInSupabase(mutator) {
  if (!sb) throw new Error('データベース未接続です');
  let baseList = getEventsList();
  try {
    const { data, error } = await sb.from('choir_events').select('*').order('date', { ascending: true });
    if (!error && Array.isArray(data) && (data.length > 0 || db.eventsInitialized)) {
      baseList = data.map(mapEventRowToApp);
      db.events = baseList;
    }
  } catch (_) {}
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
  if (rows.length) {
    const { error } = await sb.from('song_attributes').upsert(rows);
    if (error) throw error;
  }
  const prevIds = Object.keys(db.songAttrs || {});
  for (const pid of prevIds) {
    if (!cleaned[pid]) {
      await sb.from('song_attributes').delete().eq('song_id', pid);
    }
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
    const { error } = await sb.from('song_attributes').delete().eq('song_id', songId);
    if (error) throw error;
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
  let baseList = Array.isArray(db.voiceLibrary) ? db.voiceLibrary : [];
  try {
    const { data, error } = await sb.from('voice_library_items').select('*').order('updated_at', { ascending: false });
    if (!error && Array.isArray(data) && data.length > 0) {
      baseList = data.map(mapVoiceLibRowToApp);
      db.voiceLibrary = baseList;
    }
  } catch (_) {}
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
 * 楽曲データベース（デジタル書庫）を正規化テーブル repertoire_items へ差分保存する
 */
async function saveSongDatabaseToSupabase(nextList) {
  if (!sb) throw new Error('データベース未接続です');
  const safeList = Array.isArray(nextList) ? nextList : [];
  const prevInDb = db.songDatabaseInitialized ? (db.songDatabase || []) : [];
  const nowIso = new Date().toISOString();
  await syncNormalizedTableDiff('repertoire_items', prevInDb, safeList, mapRepertoireAppToRow);
  db.songDatabase = safeList;
  db.songDatabaseInitialized = true;
  writeRepertoireLocalCache(safeList, nowIso);
}

/**
 * 楽曲データベース（デジタル書庫）を最新の repertoire_items とマージして差分行のみ保存・削除する
 */
async function mutateSongDatabaseInSupabase(mutator) {
  if (!sb) throw new Error('データベース未接続です');
  let baseList = getSongDatabaseList().map(item => ({ ...item }));
  try {
    const { data, error } = await sb.from('repertoire_items').select('*').order('sort_index', { ascending: true }).limit(2000);
    if (!error && Array.isArray(data) && data.length > 0) {
      baseList = data.map(mapRepertoireRowToApp);
      db.songDatabase = baseList;
      db.songDatabaseInitialized = true;
    }
  } catch (_) {}
  const nextList = mutator([...baseList]);
  await saveSongDatabaseToSupabase(nextList);
}

// ----------------------------------------------------------------------------
// 3.8 Realtime O(1) インメモリ差分パッチ ＆ 画面復帰時（visibilitychange）の軽量同期
// ----------------------------------------------------------------------------
function isSafeForAutoRender() {
  if (ui.isRecording) return false;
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
      sb.from('milestone_drafts').select('*').eq('status', 'pending')
    ]);
    if (!msRes.error && Array.isArray(msRes.data)) { db.milestones = msRes.data; db.milestonesLoaded = true; }
    if (!tkRes.error && Array.isArray(tkRes.data)) db.tasks = tkRes.data;
    if (!drRes.error && Array.isArray(drRes.data)) db.milestoneDrafts = drRes.data;
  } catch (e) { console.warn('[milestones/tasks load]', e); }
  rebuildSongMilestones();
}

/** db.milestones から各曲の song.milestones（{id,label,due,done,done_at,linkedIssues}）を派生させる（archived は除外） */
function rebuildSongMilestones() {
  if (!db.milestonesLoaded) return;
  const by = new Map();
  (db.milestones || []).forEach(m => {
    if (m.status === 'archived' || !m.song_id) return;
    if (!by.has(m.song_id)) by.set(m.song_id, []);
    by.get(m.song_id).push({
      id: m.id,
      label: m.title,
      due: m.due_date || '',
      done: m.status === 'completed',
      done_at: m.completed_at || null,
      linkedIssues: Array.isArray(m.linked_issues) ? m.linked_issues : [],
      description: m.description || ''
    });
  });
  (db.songs || []).forEach(s => { s.milestones = by.get(s.id) || []; });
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
        db.absences = upsertByIdInArray(db.absences, newRow, 'id', true);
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
        db.adminTasks = upsertByIdInArray(db.adminTasks, newRow, 'id', true);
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
        if (newRow.is_approved) {
          db.members = upsertByIdInArray(db.members, newRow, 'id', false);
        } else {
          db.members = (db.members || []).filter(m => m.id !== newRow.id);
        }
        if (currentUser?.id === newRow.id && profile) {
          profile = { ...profile, ...newRow };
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
      const base = getSongDatabaseList().map(x => ({ ...x }));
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

function scheduleSafeRenderFromRealtime() {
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

function teardownRealtimeSync() {
  if (ui.realtimeDebounceTimer) {
    clearTimeout(ui.realtimeDebounceTimer);
    ui.realtimeDebounceTimer = null;
  }
  if (ui.realtimeChannel && sb && typeof sb.removeChannel === 'function') {
    try { sb.removeChannel(ui.realtimeChannel); } catch (_) {}
  }
  ui.realtimeChannel = null;
}

let visibilitySyncBound = false;
function setupRealtimeAndVisibilitySync() {
  teardownRealtimeSync();
  if (sb && typeof sb.channel === 'function') {
    try {
      ui.realtimeChannel = sb
        .channel('choirlog-live-sync')
        .on('postgres_changes', { event: '*', schema: 'public' }, payload => {
          const changed = applyRealtimePayloadToLocalDb(payload);
          if (changed) {
            ui.lastSyncAt = Date.now();
            scheduleSafeRenderFromRealtime();
          }
        })
        .subscribe();
    } catch (_) {}
  }

  if (!visibilitySyncBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    visibilitySyncBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentUser && profile?.is_approved) {
        if (Date.now() - (ui.lastSyncAt || 0) > 30000) {
          runBackgroundSyncSafely();
        }
      }
    });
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
function isInstructorOrStaff(p = profile) {
  return isAdvisorOrExternalStaff(p);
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
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || ['exercise', 'conductor'].includes(p?.role));
}
function canManageMemberRoles(p = profile) {
  return isActiveMemberProfile(p) && (['advisor', 'conductor'].includes(p?.role) || isPresidentOrVice(p));
}
function canEditInstagramLink(p = profile) {
  return isActiveMemberProfile(p) && (isAdvisorOrExternalStaff(p) || p?.role === 'conductor' || isPresidentOrVice(p));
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
 * @前のみのID入力時に学校ドメインを自動補完する
 */
function normalizeSchoolEmail(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v.includes('@')) return v;
  return `${v}${SCHOOL_EMAIL_DOMAIN}`;
}

// ----------------------------------------------------------------------------
// 5. 日付・時刻ユーティリティ
// ----------------------------------------------------------------------------
function getTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function offsetDateISO(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Number(days || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTodayHeader() {
  const d = new Date();
  const w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
}

function toLocalDateISO(iso) {
  if (!iso) return '';
  const s = String(iso).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
  const d = new Date(toLocalDateISO(iso) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return String(iso);
  const w = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${w})`;
}

function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function daysUntil(iso) {
  if (!iso) return 999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(target.getTime())) return 999;
  return Math.round((target - today) / 86400000);
}

function countdownBadge(days) {
  if (days === 0) return { text: '本日！', cls: 'bg-rose-600 text-white' };
  if (days < 0) return { text: `${Math.abs(days)}日前終了`, cls: 'bg-slate-200 text-slate-700' };
  if (days <= 7) return { text: `あと${days}日`, cls: 'bg-rose-500 text-white' };
  if (days <= 21) return { text: `あと${days}日`, cls: 'bg-amber-400 text-navy-950' };
  return { text: `あと${days}日`, cls: 'bg-indigo-500 text-white' };
}

function timeToMin(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(String(hhmm))) return 0;
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function minToTime(totalMin) {
  const safe = Math.max(0, Math.min(23 * 60 + 55, Number(totalMin) || 0));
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

function parseMin(val) {
  const m = String(val || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 5;
}

function parseSlotDuration(rangeStr) {
  let total = 0;
  for (const m of String(rangeStr || '').matchAll(/(\d{1,2}:\d{2})\s*[〜~\-]\s*(\d{1,2}:\d{2})/g)) {
    total += Math.max(0, timeToMin(m[2]) - timeToMin(m[1]));
  }
  return total;
}

function buildTimeOptions(selected) {
  const times = [];
  for (let m = 7 * 60; m <= 20 * 60; m += 5) {
    times.push(minToTime(m));
  }
  const cleanSel = /^\d{1,2}:\d{2}$/.test(String(selected || '').trim())
    ? minToTime(timeToMin(String(selected).trim()))
    : '';
  if (cleanSel && !times.includes(cleanSel)) {
    times.push(cleanSel);
    times.sort((a, b) => timeToMin(a) - timeToMin(b));
  }
  const matchTarget = cleanSel || selected;
  return times.map(t => `<option value="${t}" ${t === matchTarget ? 'selected' : ''}>${t}</option>`).join('');
}

function buildMinuteOptions(selected) {
  const mins = [3, 5, 10, 15, 20, 25, 30, 40, 45, 60];
  const target = Number(selected) || 5;
  if (!mins.includes(target)) mins.push(target);
  mins.sort((a, b) => a - b);
  return mins.map(m => `<option value="${m}" ${m === target ? 'selected' : ''}>${m}分</option>`).join('');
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
 * 初期ロード枠より過去の本番別大会記録をオンデマンドで取得してマージする
 */
async function ensureEventMemosLoaded(eventId) {
  if (!sb || !eventId || db.allMemosLoaded) return false;
  db.fetchedEventMemoIds = db.fetchedEventMemoIds || {};
  if (db.fetchedEventMemoIds[eventId]) return false;
  db.fetchedEventMemoIds[eventId] = true;
  try {
    const { data, error } = await sb
      .from('memos')
      .select('*')
      .eq('event_id', eventId)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error || !Array.isArray(data) || !data.length) return false;
    const known = new Set((db.memos || []).map(m => m.id));
    const added = data.filter(m => m && !known.has(m.id));
    if (!added.length) return false;
    db.memos = [...(db.memos || []), ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * 初期ロード枠（直近300件）より過去の曲別つぶやき・録音をオンデマンドで全件取得してマージする
 */
async function ensureSongMemosLoaded(songId) {
  if (!sb || !songId || db.allMemosLoaded) return false;
  db.fetchedSongMemoIds = db.fetchedSongMemoIds || {};
  if (db.fetchedSongMemoIds[songId]) return false;
  db.fetchedSongMemoIds[songId] = true;
  try {
    const { data, error } = await sb
      .from('memos')
      .select('*')
      .eq('song_id', songId)
      .order('created_at', { ascending: false })
      .limit(1500);
    if (error || !Array.isArray(data) || !data.length) return false;
    const known = new Set((db.memos || []).map(m => m.id));
    const added = data.filter(m => m && !known.has(m.id));
    if (!added.length) return false;
    db.memos = [...(db.memos || []), ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * 過去つぶやき・録音アーカイブ検索を開いた際、直近300件より古い履歴も一括補完する
 */
async function ensureAllArchiveMemosLoaded() {
  if (!sb || db.allMemosLoaded) return false;
  db.allMemosLoaded = true;
  try {
    const { data, error } = await sb
      .from('memos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(2000);
    if (error || !Array.isArray(data)) {
      db.allMemosLoaded = false;
      return false;
    }
    const known = new Set((db.memos || []).map(m => m.id));
    const added = data.filter(m => m && !known.has(m.id));
    if (!added.length) return false;
    db.memos = [...(db.memos || []), ...added].sort((a, b) =>
      String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || ''))
    );
    return true;
  } catch (_) {
    db.allMemosLoaded = false;
    return false;
  }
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
  const list = getEventsList();
  if (!list.length) return null;
  const upcoming = list.filter(ev => daysUntil(ev.date) >= 0);
  return upcoming[0] || list[list.length - 1];
}

/**
 * 直近の次回本番日に同日開催の本番が複数ある場合も含め、次回本番一覧をすべて返す
 */
function getNextEvents() {
  const list = getEventsList();
  if (!list.length) return [];
  const upcoming = list.filter(ev => daysUntil(ev.date) >= 0);
  if (!upcoming.length) return [];
  const firstDate = String(upcoming[0].date || '').slice(0, 10);
  return upcoming.filter(ev => String(ev.date || '').slice(0, 10) === firstDate);
}

function getNextEventForSong(songId) {
  const upcoming = getEventsList().filter(ev => ev?.date && daysUntil(ev.date) >= 0);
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

function getEventSongs(ev) {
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
  const all = db.songs || [];
  return ids.map(id => all.find(s => s.id === id)).filter(Boolean);
}

function getWeekdayIndex(dateIso = getTodayISO()) {
  const clean = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return -1;
  const d = new Date(`${clean}T00:00:00`);
  return Number.isNaN(d.getTime()) ? -1 : d.getDay();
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

function hasActivePracticePlan(dateIso = getTodayISO()) {
  const clean = String(dateIso || '').slice(0, 10);
  const p = db.dailyPlans && db.dailyPlans[clean];
  if (isExplicitOffPlan(p)) return false;
  if (p) {
    if (Array.isArray(p.timetable) && p.timetable.length > 0) return true;
    if (String(p.goal || '').trim()) return true;
    if (p.part_plans && Object.values(p.part_plans).some(v => String(v || '').trim())) return true;
    if (p.day_schedule && typeof p.day_schedule === 'object' && !Array.isArray(p.day_schedule) && Object.keys(p.day_schedule).length > 0) return true;
    if (['pending', 'approved', 'revision'].includes(p.status)) return true;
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
async function ensurePracticeDateLoaded(dateIso) {
  if (!sb) return false;
  const clean = String(dateIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  if (clean >= offsetDateISO(-28) && clean <= offsetDateISO(70)) return false;
  const monthKey = clean.slice(0, 7);
  if (_loadedExtraPlanWindows.has(monthKey)) return false;
  _loadedExtraPlanWindows.add(monthKey);
  const startIso = `${monthKey}-01`;
  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endIso = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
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
    return changed;
  } catch (_) {
    _loadedExtraPlanWindows.delete(monthKey);
    return false;
  }
}
window.ensurePracticeDateLoaded = ensurePracticeDateLoaded;

function getNextPracticeDateISO(fromIso = getTodayISO()) {
  const baseClean = String(fromIso || getTodayISO()).slice(0, 10);
  if (!isEffectiveOffDay(baseClean)) return baseClean;
  const baseDate = new Date(`${baseClean}T00:00:00`);
  if (Number.isNaN(baseDate.getTime())) return baseClean;
  for (let i = 1; i <= 14; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!isEffectiveOffDay(iso)) return iso;
  }
  return baseClean;
}

function getPlanByDate(dateISO) {
  const d = String(dateISO || getTodayISO()).slice(0, 10);
  if (db.dailyPlans[d]) return db.dailyPlans[d];
  const defWin = getDefaultPracticeWindow(d);
  return {
    date: d,
    status: 'draft',
    updated_by: '',
    practice_start: defWin.start,
    practice_end: defWin.end,
    goal: '',
    source_note: '',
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

/**
 * 指定日が「ホール練習・外部会場練習日」かどうかを判定し、会場ヒント情報を返す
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

  const calItems = (!isOff && d && typeof getCalendarSyncActivitiesOnDate === 'function')
    ? getCalendarSyncActivitiesOnDate(d, ['practice', 'project', 'partial'])
    : [];
  let calMatched = null;
  for (const it of calItems) {
    const loc = String(it.location || '').trim();
    const sum = String(it.summary || '').trim();
    if ((loc && !SCHOOL_INTERNAL_VENUE_RE.test(loc)) || HALL_PRACTICE_KEYWORD_RE.test(`${sum} ${loc}`)) {
      calMatched = it;
      break;
    }
  }

  const planText = !isOff ? `${String(dp?.goal || '')} ${String(dp?.source_note || '')}`.trim() : '';
  const isPlanTextMatch = Boolean(planText && HALL_PRACTICE_KEYWORD_RE.test(planText));

  if (!venueObj && Array.isArray(db.venues) && db.venues.length) {
    const hintHay = `${String(calMatched?.location || '')} ${String(calMatched?.summary || '')} ${planText}`.trim();
    if (hintHay) {
      venueObj = db.venues.find(v => {
        const vn = String(v?.name || '').trim();
        return vn && vn.length >= 3 && !SCHOOL_INTERNAL_VENUE_RE.test(vn) && hintHay.includes(vn);
      }) || null;
    }
  }

  const venueName = String(
    (isExternalVenueId && venueObj?.name) ||
    venueObj?.name ||
    (calMatched?.location && !SCHOOL_INTERNAL_VENUE_RE.test(calMatched.location) ? calMatched.location : '') ||
    ds.destinationPlace ||
    ''
  ).trim();

  const label = String(
    calMatched?.summary ||
    (venueName ? `${venueName} ホール・外部練習` : '') ||
    (isPlanTextMatch ? String(dp?.goal || '').trim().slice(0, 40) : '') ||
    'ホール・外部会場練習'
  ).trim();

  const isExternal = !isOff && Boolean(hasSchedule || isExternalVenueId || calMatched || isPlanTextMatch);
  return {
    isExternal,
    hasSchedule,
    venueObj,
    venueName,
    label,
    calendarItem: calMatched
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
  return list.filter(ev => ev && String(ev.date || '').slice(0, 10) === d);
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
  other: { label: 'その他連絡', short: 'その他', icon: '📌', badgeCls: 'bg-slate-100 text-slate-700 border-slate-200', cardCls: 'bg-slate-50 border-slate-200' }
};
window.CALENDAR_ITEM_KIND_META = CALENDAR_ITEM_KIND_META;

/**
 * 指定日のGoogleカレンダー同期予定を取得する（除外・カレンダー削除済を除く）
 */
function getCalendarSyncActivitiesOnDate(dateISO, kinds = null) {
  const d = String(dateISO || '').slice(0, 10);
  if (!d) return [];
  const kindSet = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
  return (db.calendarSyncItems || [])
    .filter(it => {
      if (!it || String(it.target_date || '').slice(0, 10) !== d) return false;
      if (it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return false;
      if (kindSet && !kindSet.has(it.item_kind)) return false;
      return true;
    })
    .sort((a, b) => {
      const ta = a.is_all_day ? '00:00' : String(a.start_time || '99:99');
      const tb = b.is_all_day ? '00:00' : String(b.start_time || '99:99');
      return ta.localeCompare(tb) || String(a.summary || '').localeCompare(String(b.summary || ''), 'ja');
    });
}
window.getCalendarSyncActivitiesOnDate = getCalendarSyncActivitiesOnDate;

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

  const hasProject = items.some(x => x.item_kind === 'project');
  const hasPartial = items.some(x => x.item_kind === 'partial');
  const heading = hasProject && hasPartial
    ? `📅 ${formatShortDate(d)} の企画・一部部員の予定（${items.length}件）`
    : (hasProject
        ? `🎉 ${formatShortDate(d)} の企画予定（${items.length}件）`
        : `👥 ${formatShortDate(d)} の一部部員・個別予定（${items.length}件）`);

  return `
    <section class="p-3.5 sm:p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="text-xs font-extrabold text-slate-900">${esc(heading)}</h3>
        <span class="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold">📅 Googleカレンダー連携</span>
      </div>
      <div class="${items.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2'}">
        ${items.map(it => {
          const meta = CALENDAR_ITEM_KIND_META[it.item_kind] || CALENDAR_ITEM_KIND_META.other;
          const timeText = (!it.is_all_day && it.start_time)
            ? `${it.start_time}${it.end_time ? `〜${it.end_time}` : ''}`
            : '終日・時間未定';
          return `
            <div class="p-3 rounded-2xl border ${meta.cardCls} space-y-1">
              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                <span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${meta.badgeCls}">${meta.icon} ${esc(meta.label)}</span>
                <span class="text-[11px] font-extrabold text-slate-700">🕒 ${esc(timeText)}</span>
              </div>
              <p class="text-xs sm:text-base font-extrabold text-slate-900 break-words">${esc(it.summary || '予定')}</p>
              ${it.location ? `<p class="text-[11px] font-bold text-slate-600 break-words">📍 ${esc(it.location)}</p>` : ''}
              ${it.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap break-words leading-relaxed">${esc(it.description)}</p>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}
window.renderDateCalendarExtraActivitiesHTML = renderDateCalendarExtraActivitiesHTML;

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
    if (!e || !e.id || seen.has(e.id)) return;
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
 * 指定本番に紐づく練習日誌（event_id一致 または 本番当日）を日付降順で返す
 */
function getDiaryPlansForEvent(ev) {
  if (!ev || !ev.id) return [];
  const evDate = String(ev.date || '').slice(0, 10);
  const plans = Object.values(db.dailyPlans || {});
  return plans
    .filter(p => {
      if (!p || !p.date) return false;
      const pd = String(p.date).slice(0, 10);
      const byId = String(p.event_id || '') === ev.id;
      const byDate = Boolean(evDate && pd === evDate);
      if (!byId && !byDate) return false;
      const hasContent = Boolean(
        String(p.actual_log || '').trim() ||
        String(p.goal || '').trim() ||
        (Array.isArray(p.timetable) && p.timetable.length > 0)
      );
      return byId || hasContent;
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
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
    success: 'bg-emerald-600 text-white',
    warn: 'bg-amber-500 text-navy-950',
    error: 'bg-rose-600 text-white',
    info: 'bg-navy-900 text-white'
  }[type] || 'bg-navy-900 text-white';
  const durationMs = (type === 'error' || type === 'warn') ? 5000 : 2600;
  const el = document.createElement('div');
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

function openModal(html, onReady, options = {}) {
  const overlay = document.getElementById('modal-overlay');
  const box = document.getElementById('modal-box');
  const body = document.getElementById('modal-body');
  if (!overlay || !body) return;
  ui.beforeModalClose = typeof options.beforeClose === 'function' ? options.beforeClose : null;
  if (box) {
    const wideCls = options.wide
      ? 'w-full max-w-md md:max-w-2xl lg:max-w-4xl'
      : 'w-full max-w-md md:max-w-xl lg:max-w-2xl';
    box.className = `${wideCls} bg-white rounded-3xl p-4 sm:p-6 shadow-2xl modal-max-h overflow-y-auto overscroll-contain modal-box-pos`;
    box.scrollTop = 0;
  }
  body.innerHTML = html;
  overlay.classList.remove('hidden');
  overlay.classList.add('flex');
  document.body.style.overflow = 'hidden';

  body.querySelectorAll('[data-close-modal="1"]').forEach(btn => {
    btn.addEventListener('click', () => closeModal());
  });
  if (typeof onReady === 'function') onReady(body);
}

function closeModal(force = false) {
  const overlay = document.getElementById('modal-overlay');
  if (!overlay) return;
  if (!force && typeof ui.beforeModalClose === 'function') {
    const allow = ui.beforeModalClose();
    if (allow === false) return;
  }
  ui.beforeModalClose = null;
  overlay.classList.add('hidden');
  overlay.classList.remove('flex');
  document.body.style.overflow = '';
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

/**
 * 指定日（YYYY-MM-DD）が誕生日の現役メンバー一覧を返す
 */
function getBirthdayMembersOnDate(dateIso) {
  const clean = String(dateIso || getTodayISO()).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return [];
  const targetM = Number(parts[1]);
  const targetD = Number(parts[2]);
  if (!targetM || !targetD) return [];
  return (db.members || [])
    .filter(mem => {
      if (!mem) return false;
      if (typeof isRetiredMember === 'function' && isRetiredMember(mem)) return false;
      return Number(mem.birth_month) === targetM && Number(mem.birth_day) === targetD;
    })
    .sort((a, b) => ((Number(a.cohort) || 999) - (Number(b.cohort) || 999)) || String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja'));
}

/**
 * 指定日の翌日〜withinDays日以内に誕生日を迎える現役メンバー一覧を返す
 */
function getUpcomingBirthdayMembers(baseDateIso, withinDays = 7) {
  const clean = String(baseDateIso || getTodayISO()).slice(0, 10);
  const base = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(base.getTime())) return [];
  const res = [];
  for (let offset = 1; offset <= withinDays; offset++) {
    const dt = new Date(base.getTime());
    dt.setDate(dt.getDate() + offset);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const hits = getBirthdayMembersOnDate(iso);
    hits.forEach(mem => {
      res.push({ member: mem, daysUntil: offset, md: `${dt.getMonth() + 1}/${dt.getDate()}`, iso });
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

// ============================================================================
// End of js/core.js

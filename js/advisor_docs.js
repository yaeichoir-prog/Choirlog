/** ChoirLog Advisor Office & Documents Module */
// ============================================================================
// ChoirLog 顧問専用「顧問事務・徴収・保護者文書作成」モジュール [v20.122]
// ============================================================================
// 配置先：js/advisor_docs.js（TAB_SCRIPT_DEPS.advisorDocs で顧問のみ遅延読込）
// セキュリティ方針：
//   - 本コードには生徒名簿・電話番号・実会計データ等の個人情報を一切含めない
//   - 全データは顧問限定RLS（public.is_advisor()）保護下のSupabaseテーブルのみ利用
//   - ログアウト時・非顧問アクセス時は resetAdvisorDocsState() でメモリを即時破棄
// ============================================================================

const ADV_DOC_KINDS = {
  collection: '集金・徴収',
  conference: '保護者懇談会・出欠',
  event_list: '大会参加・編成名簿',
  official_absence: '公欠届名簿',
  distribution: '文書配布チェック'
};

const ADV_DOC_TYPE_LABELS = {
  parent_club_fee: '部費・保護者会費徴収案内（振込）',
  parent_fee: '個別集金案内（原符・領収書付）',
  parent_notice: '行事・練習案内',
  parent_budget: '保護者会費・予算決算案内',
  parent_assembly: '保護者会 定期総会資料',
  lecturer_receipt: '講師 出勤簿兼領収書',
  kian: '校内起案用紙',
  circulation: '顧問回覧表',
  voucher_7: '支出7号（伺票＋決定票）',
  voucher_8: '支出8号（立替事前承認）',
  voucher_8_2: '支出8号-2（前渡・精算）',
  voucher_5: '収入5号（収入金調書・青）'
};

const KIAN_ACTION_WORDS = ['報告', '提出', '回答', '通知', '送付', '申込み', '配付', '掲載', '活用', '企画'];

const ADV_STATE = {
  loaded: false,
  loading: false,
  error: '',
  selectedYear: null,
  subTab: 'collections', // 'collections' | 'parent' | 'lecturer' | 'kian'
  settings: null,
  roster: [],
  collections: [],
  documents: [],
  calendarItems: [],
  accountingBooks: [],
  allOpenAccountingBooks: [],
  lecturerCalBookId: '',
  lecturerAccTxs: [],
  plannedLecturerTxs: [],
  selectedCollectionId: '',
  // 保護者文書ドラフト
  parentDocId: '',
  parentDocType: 'parent_fee',
  parentDraft: null,
  // 講師出勤簿兼領収書ドラフト
  lecturerDocId: '',
  lecturerDraft: null,
  // 起案・回覧ドラフト
  kianMode: 'kian', // 'kian' | 'circulation'
  kianDocId: '',
  kianDraft: null,
  circDocId: '',
  circDraft: null,
  // 保護者総会資料ドラフト
  assemblyDocId: '',
  assemblyDraft: null,
  assemblySection: 'cover',
  assemblyDirty: false
};

let _advPreviewScaler = null;

function resetAdvisorDocsState() {
  _advPreviewScaler?.destroy();
  _advPreviewScaler = null;
  ADV_STATE.loaded = false;
  ADV_STATE.loading = false;
  ADV_STATE.error = '';
  ADV_STATE.selectedYear = null;
  ADV_STATE.subTab = 'collections';
  ADV_STATE.settings = null;
  ADV_STATE.roster = [];
  ADV_STATE.collections = [];
  ADV_STATE.documents = [];
  ADV_STATE.calendarItems = [];
  ADV_STATE.accountingBooks = [];
  ADV_STATE.allOpenAccountingBooks = [];
  ADV_STATE.lecturerCalBookId = '';
  ADV_STATE.lecturerAccTxs = [];
  ADV_STATE.plannedLecturerTxs = [];
  ADV_STATE.selectedCollectionId = '';
  ADV_STATE.parentDocId = '';
  ADV_STATE.parentDraft = null;
  ADV_STATE.lecturerDocId = '';
  ADV_STATE.lecturerDraft = null;
  ADV_STATE.kianDocId = '';
  ADV_STATE.kianDraft = null;
  ADV_STATE.circDocId = '';
  ADV_STATE.circDraft = null;
  ADV_STATE.assemblyDocId = '';
  ADV_STATE.assemblyDraft = null;
  ADV_STATE.assemblySection = 'cover';
  ADV_STATE.assemblyDirty = false;
  if (typeof destroyParentAssemblyPreview === 'function') destroyParentAssemblyPreview();
  if (typeof window !== 'undefined' && '__ADV_DOC_PREFILL__' in window) {
    delete window.__ADV_DOC_PREFILL__;
  }
}

function ensureAdvisorAccessForDocs() {
  if (typeof isAdvisor !== 'function' || !isAdvisor()) {
    resetAdvisorDocsState();
    return false;
  }
  return true;
}

// ----------------------------------------------------------------------------
// 1. 純粋計算・和暦変換・集計・帳票HTML生成（ChoirPure 公開）
// ----------------------------------------------------------------------------

function getDefaultAdvisorFiscalYear() {
  if (typeof getFiscalYearFromISO === 'function' && typeof getTodayISO === 'function') {
    const fy = getFiscalYearFromISO(getTodayISO());
    if (fy) return fy;
  }
  const now = new Date();
  return now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
}

function computeGradeFromCohort(cohort, fiscalYear) {
  const c = Number(cohort);
  const fy = Number(fiscalYear);
  if (!Number.isInteger(c) || c <= 0 || !Number.isInteger(fy) || fy < 2000) return null;
  const g = fy - 2016 - c;
  return (g >= 1 && g <= 3) ? g : null;
}

function buildAdvisorRosterFromMembers(members = [], fiscalYear = null) {
  const fy = Number(fiscalYear) || getDefaultAdvisorFiscalYear();
  const rows = [];
  for (const m of (Array.isArray(members) ? members : [])) {
    if (!m || m.is_approved === false || m.role === 'advisor' || m.role === 'trainer') continue;
    const retired = m.member_status === 'retired' || m.member_status === 'withdrawn' || m.member_status === 'leave';
    const rawCohort = Number(m.cohort);
    const cohortNum = (m.cohort !== null && m.cohort !== undefined && String(m.cohort).trim() !== '' && Number.isInteger(rawCohort) && rawCohort > 0)
      ? rawCohort
      : null;
    const memberGroup = cohortNum ? 'member' : 'helper';
    const grade = cohortNum ? computeGradeFromCohort(cohortNum, fy) : null;
    const isActive = !retired && (memberGroup === 'helper' || grade !== null);
    const rawClass = Number(m.class_no);
    const classNo = (m.class_no !== null && m.class_no !== undefined && String(m.class_no).trim() !== '' && Number.isInteger(rawClass) && rawClass >= 1 && rawClass <= 20)
      ? rawClass
      : null;
    const rawSeat = Number(m.seat_no);
    const seatNo = (m.seat_no !== null && m.seat_no !== undefined && String(m.seat_no).trim() !== '' && Number.isInteger(rawSeat) && rawSeat >= 1 && rawSeat <= 60)
      ? rawSeat
      : null;
    rows.push({
      id: m.id,
      profile_id: m.id,
      fiscal_year: fy,
      cohort: cohortNum,
      grade,
      class_no: classNo,
      seat_no: seatNo,
      full_name: String(m.nickname || '').trim() || '未設定',
      part: String(m.part || '').trim(),
      member_group: memberGroup,
      is_active: isActive
    });
  }
  const numCmp = (a, b) => {
    const an = a === null || a === undefined ? Number.POSITIVE_INFINITY : Number(a);
    const bn = b === null || b === undefined ? Number.POSITIVE_INFINITY : Number(b);
    return an - bn;
  };
  rows.sort((a, b) =>
    numCmp(a.grade, b.grade)
    || numCmp(a.class_no, b.class_no)
    || numCmp(a.seat_no, b.seat_no)
    || String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ja')
  );
  return rows;
}

function getLinkedAdvisorRoster(fiscalYear = ADV_STATE.selectedYear) {
  const members = (typeof db !== 'undefined' && Array.isArray(db.members)) ? db.members : [];
  return buildAdvisorRosterFromMembers(members, fiscalYear);
}

function toWarekiDateText(isoDate, { blankDay = false } = {}) {
  const s = String(isoDate || '').trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) {
    const fy = getDefaultAdvisorFiscalYear();
    const r = Math.max(1, fy - 2018);
    return `令和 ${r} 年　　月　　日`;
  }
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const reiwa = y - 2018;
  const era = reiwa >= 1 ? `令和${reiwa === 1 ? '元' : reiwa}年` : `${y}年`;
  if (blankDay) return `${era}${mo}月　日`;
  return `${era}${mo}月${d}日`;
}

function advFmtYen(n) {
  return Math.round(Number(n) || 0).toLocaleString('ja-JP');
}

function getDefaultParentSenderMode(docType) {
  return (docType === 'parent_club_fee' || docType === 'parent_budget') ? 'parent_assoc' : 'school';
}

function toCircledNumber(n) {
  const num = Math.round(Number(n) || 0);
  if (num >= 1 && num <= 20) return String.fromCharCode(0x2460 + num - 1);
  return `(${num})`;
}

function computeClubFeeBreakdown(payload = {}) {
  const rawItems = Array.isArray(payload.breakdownItems) ? payload.breakdownItems : [];
  const items = [];
  let total = 0;
  for (const it of rawItems) {
    if (!it || typeof it !== 'object') continue;
    const title = String(it.title || '').trim();
    const formula = String(it.formula || '').trim();
    const amount = Math.max(0, Math.round(Number(it.amount) || 0));
    if (!title && !formula && amount <= 0) continue;
    total += amount;
    items.push({
      title,
      formula,
      amount,
      circledNo: toCircledNumber(items.length + 1)
    });
  }
  const memberCount = Math.max(0, Math.round(Number(payload.memberCount) || 0));
  const rawUnit = Number(payload.roundUnit);
  const roundUnit = [0, 100, 500, 1000].includes(rawUnit) ? rawUnit : 100;
  const exactPerPerson = memberCount > 0 ? total / memberCount : 0;
  const approxPerPerson = memberCount > 0 ? Math.round(exactPerPerson) : 0;
  const manualPerPerson = Math.max(0, Math.round(Number(payload.manualPerPerson) || 0));
  const perPerson = (roundUnit === 0 || memberCount === 0)
    ? manualPerPerson
    : Math.ceil(exactPerPerson / roundUnit) * roundUnit;
  const sumFormulaText = items.length
    ? `${items.map(x => x.circledNo).join('＋')}＝${advFmtYen(total)}円`
    : '';
  return { items, total, memberCount, approxPerPerson, perPerson, roundUnit, sumFormulaText };
}

function normalizeParentAssocBank(rawBank = {}, chairFallback = '') {
  const b = (rawBank && typeof rawBank === 'object') ? rawBank : {};
  const rep = String(b.accountHolderRep ?? '').trim();
  const chair = String(chairFallback || '').trim();
  return {
    bankName: String(b.bankName || '').trim(),
    bankCode: String(b.bankCode || '').trim(),
    branchName: String(b.branchName || '').trim(),
    branchCode: String(b.branchCode || '').trim(),
    accountType: String(b.accountType || '普通預金').trim() || '普通預金',
    accountNumber: String(b.accountNumber || '').trim(),
    accountHolder: String(b.accountHolder || '').trim(),
    accountHolderRep: rep || (chair ? `代表　${chair}` : '')
  };
}

function computeLecturerReceiptSummary(payload = {}) {
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  const normalRate = Math.max(0, Math.round(Number(payload.normalRate) || 0));
  const concertRate = Math.max(0, Math.round(Number(payload.concertRate) || 0));
  const travelExtra = Math.max(0, Math.round(Number(payload.travelExtra) || 0));
  let normalCount = 0;
  let concertCount = 0;
  let customSum = 0;
  let customCount = 0;
  for (const s of sessions) {
    if (!s || !String(s.dateLabel || '').trim()) continue;
    const kind = String(s.kind || 'normal');
    if (kind === 'concert') concertCount += 1;
    else if (kind === 'custom') {
      customCount += 1;
      customSum += Math.max(0, Math.round(Number(s.customAmount) || 0));
    } else {
      normalCount += 1;
    }
  }
  const total = normalCount * normalRate + concertCount * concertRate + customSum + travelExtra;
  const lines = [];
  if (normalCount > 0) lines.push(`@${advFmtYen(normalRate)}×${normalCount}回分`);
  if (concertCount > 0) lines.push(`@${advFmtYen(concertRate)}×${concertCount}回分`);
  if (customCount > 0) lines.push(`その他調整 ${advFmtYen(customSum)}円（${customCount}回分）`);
  if (travelExtra > 0) lines.push(`交通費実費 ${advFmtYen(travelExtra)}円`);
  return { normalCount, concertCount, customCount, customSum, travelExtra, total, breakdownLines: lines };
}

function parseNonNegRate(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

function normalizeCalendarMatchText(text) {
  return String(text || '').replace(/[\uFE0E\uFE0F]/g, '');
}

function findLecturerProfileByName(profiles = [], name = '') {
  const target = String(name || '').trim();
  if (!target) return null;
  const list = Array.isArray(profiles) ? profiles : [];
  const exact = list.find(lp => String(lp?.name || '').trim() === target);
  if (exact) return exact;
  const targetCompact = target.replace(/\s+/g, '');
  return list.find(lp => String(lp?.name || '').replace(/\s+/g, '') === targetCompact) || null;
}

function getActiveSourcePlannedTxIds(draft = {}) {
  const srcName = String(draft?.sourceLecturerName || '').trim();
  const curName = String(draft?.lecturerName || '').trim();
  if (srcName && curName.replace(/\s+/g, '') !== srcName.replace(/\s+/g, '')) return [];
  const sessions = Array.isArray(draft?.sessions) ? draft.sessions : [];
  const fromSessions = [...new Set(sessions.map(x => String(x?.sourceTxId || '').trim()).filter(Boolean))];
  if (fromSessions.length) return fromSessions;
  if (srcName || draft?.sourceSessionLinked) return [];
  return Array.isArray(draft?.sourcePlannedTxIds)
    ? [...new Set(draft.sourcePlannedTxIds.map(x => String(x || '').trim()).filter(Boolean))]
    : [];
}

function buildLecturerSourceTxMeta(txs = [], sessions = []) {
  const meta = {};
  const list = Array.isArray(txs) ? txs : [];
  const sessList = Array.isArray(sessions) ? sessions : [];
  for (const tx of list) {
    if (!tx || !tx.id) continue;
    const id = String(tx.id);
    const tokens = String(tx.summary || '').match(/\d{1,2}\/\d{1,2}(?:[（(][^）)]+[）)])?/g) || [];
    const sessCount = sessList.filter(s => String(s?.sourceTxId || '') === id).length;
    meta[id] = {
      sessionCount: sessCount || tokens.length || 1,
      amount: Math.max(0, Math.round(Number(tx.amount) || 0)),
      tokens
    };
  }
  return meta;
}

function planLecturerSourceTxSettlement(draft = {}, plannedTxs = [], otherDocuments = [], currentDocId = '') {
  const srcIds = getActiveSourcePlannedTxIds(draft);
  const deleteIds = [];
  const partialUpdates = [];
  const skippedIds = [];
  if (!srcIds.length) return { deleteIds, partialUpdates, skippedIds };

  const curId = String(currentDocId || '');
  const otherDocsUsingSrc = (Array.isArray(otherDocuments) ? otherDocuments : []).filter(doc =>
    doc && (doc.doc_type === 'lecturer_receipt' || doc.doc_type === 'lecturer') &&
    String(doc.id || '') !== curId &&
    Array.isArray(doc.payload?.sourcePlannedTxIds)
  );
  const txById = new Map(
    (Array.isArray(plannedTxs) ? plannedTxs : [])
      .filter(t => t && t.id)
      .map(t => [String(t.id), t])
  );
  const sourceTxMeta = (draft?.sourceTxMeta && typeof draft.sourceTxMeta === 'object') ? draft.sourceTxMeta : {};
  const sessions = Array.isArray(draft?.sessions) ? draft.sessions : [];
  const nRate = parseNonNegRate(draft?.normalRate, 4500);
  const cRate = parseNonNegRate(draft?.concertRate, 10000);
  const sessionFee = s => {
    if (s?.kind === 'concert') return cRate;
    if (s?.kind === 'custom') return Math.max(0, Math.round(Number(s?.customAmount) || 0));
    return nRate;
  };

  for (const srcId of srcIds) {
    if (otherDocsUsingSrc.some(doc => doc.payload.sourcePlannedTxIds.map(String).includes(srcId))) {
      skippedIds.push(srcId);
      continue;
    }
    const sessForSrc = sessions.filter(s => String(s?.sourceTxId || '') === srcId);
    const txObj = txById.get(srcId) || null;
    const meta = sourceTxMeta[srcId] || null;
    const origAmount = txObj
      ? Math.max(0, Math.round(Number(txObj.amount) || 0))
      : (meta ? Math.max(0, Math.round(Number(meta.amount) || 0)) : 0);
    const origSummary = String(txObj?.summary || '').trim();
    const origTokens = (origSummary.match(/\d{1,2}\/\d{1,2}(?:[（(][^）)]+[）)])?/g) || []);
    const refTokens = (Array.isArray(meta?.tokens) && meta.tokens.length) ? meta.tokens : origTokens;
    const origSessionCount = Number(meta?.sessionCount) || refTokens.length || 0;
    const settledAmount = sessForSrc.reduce((acc, s) => acc + sessionFee(s), 0);

    const isPartialByCount = origSessionCount > 0 && sessForSrc.length > 0 && sessForSrc.length < origSessionCount;
    const isPartialByFlag = Boolean(draft?._hasPartialSourceTx);
    const isPartialByAmount = origSessionCount > 1 && origAmount > 0 && settledAmount > 0 && settledAmount < origAmount;

    if (isPartialByCount || isPartialByFlag || isPartialByAmount) {
      const remainAmount = origAmount > 0 ? origAmount - settledAmount : 0;
      if (remainAmount > 0) {
        const settledLabels = sessForSrc.map(s => String(s?.dateLabel || '').trim()).filter(Boolean);
        const pool = [...settledLabels];
        const remainTokens = [];
        for (const tok of refTokens) {
          const cleanTok = tok.replace(/[（(][^）)]+[）)]/g, '').trim();
          const hitIdx = pool.indexOf(cleanTok);
          if (hitIdx >= 0) {
            pool.splice(hitIdx, 1);
          } else {
            remainTokens.push(tok);
          }
        }
        let nextSummary = origSummary;
        if (remainTokens.length > 0) {
          if (origSummary) {
            const firstIdx = origSummary.search(/\d{1,2}\/\d{1,2}/);
            const prefix = firstIdx > 0 ? origSummary.slice(0, firstIdx).trim() : origSummary.replace(/\d{1,2}\/\d{1,2}(?:[（(][^）)]+[）)])?/g, '').trim();
            nextSummary = prefix ? `${prefix} ${remainTokens.join(', ')}`.trim() : remainTokens.join(', ');
          } else {
            nextSummary = remainTokens.join(', ');
          }
        }
        partialUpdates.push({ id: srcId, amount: remainAmount, summary: nextSummary });
      } else {
        skippedIds.push(srcId);
      }
      continue;
    }

    deleteIds.push(srcId);
  }

  return { deleteIds, partialUpdates, skippedIds };
}

function normalizeLecturerProfiles(settings = {}, members = []) {
  const defNormal = parseNonNegRate(settings?.default_lecturer_rate, 4500);
  const defConcert = parseNonNegRate(settings?.default_concert_rate, 10000);
  const memberById = new Map((Array.isArray(members) ? members : []).filter(m => m && m.id).map(m => [String(m.id), m]));
  const map = new Map();
  const upsert = (entry) => {
    const name = String(entry?.name || '').trim();
    if (!name) return;
    const linked = entry?.profileId ? memberById.get(String(entry.profileId)) : null;
    const resolvedName = String(linked?.nickname || name).trim() || name;
    const resolvedMark = String(linked?.calendar_mark || entry?.calendarMark || '').trim();
    const prev = map.get(resolvedName);
    map.set(resolvedName, {
      name: resolvedName,
      calendarMark: resolvedMark || prev?.calendarMark || '',
      profileId: entry?.profileId ? String(entry.profileId) : (prev?.profileId || ''),
      normalRate: parseNonNegRate(entry?.normalRate, prev?.normalRate ?? defNormal),
      concertRate: parseNonNegRate(entry?.concertRate, prev?.concertRate ?? defConcert)
    });
  };
  if (Array.isArray(settings?.lecturer_profiles)) {
    for (const lp of settings.lecturer_profiles) upsert(lp);
  }
  if (Array.isArray(settings?.lecturer_names)) {
    for (const n of settings.lecturer_names) upsert({ name: n });
  }
  if (Array.isArray(members)) {
    for (const m of members) {
      if (!m || !m.nickname) continue;
      const isExtStaff = m.role === 'trainer' || (m.role === 'accompanist' && !m.cohort);
      const isStaff = m.role === 'trainer' || m.role === 'accompanist';
      const mark = String(m.calendar_mark || '').trim();
      if ((isStaff && mark) || (isExtStaff && !m.is_retired && m.member_status !== 'retired')) {
        upsert({ name: m.nickname, calendarMark: mark, profileId: m.id });
      }
    }
  }
  return [...map.values()];
}

function formatShortMDFromIso(iso) {
  const m = /^\d{4}-(\d{1,2})-(\d{1,2})/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  return `${parseInt(m[1], 10)}/${parseInt(m[2], 10)}`;
}

function matchLecturerNameInText(text, lecturerName) {
  const raw = String(text || '');
  const full = String(lecturerName || '').trim();
  if (!raw || !full) return false;
  const compact = full.replace(/\s+/g, '');
  if (raw.includes(full) || raw.includes(compact)) return true;
  return false;
}

function detectLecturerVisitsFromCalendar(calendarItems = [], lecturerProfiles = [], existingTxs = []) {
  const profiles = Array.isArray(lecturerProfiles) ? lecturerProfiles : [];
  const items = Array.isArray(calendarItems) ? calendarItems : [];
  const txs = Array.isArray(existingTxs) ? existingTxs : [];
  const out = [];
  const seen = new Set();

  for (const ev of items) {
    if (!ev || !ev.target_date) continue;
    const syncState = String(ev.sync_state || '');
    if (syncState === 'calendar_deleted' || syncState === 'ignored') continue;
    const dateIso = String(ev.target_date).slice(0, 10);
    const md = formatShortMDFromIso(dateIso);
    const evSummary = String(ev.summary ?? ev.title ?? '').trim();
    const haystack = `${evSummary} ${String(ev.description || '')}`.trim();
    if (!haystack) continue;
    const normHaystack = normalizeCalendarMatchText(haystack);
    const isConcert = /本番|コンクール|演奏会|合唱祭|アンコン|フェスタ/.test(haystack);

    for (const lp of profiles) {
      const marks = String(lp.calendarMark || '').split(/[,、，/／|]/).map(s => s.trim()).filter(Boolean);
      const hitByMark = marks.some(mk => {
        const normMk = normalizeCalendarMatchText(mk);
        return Boolean(normMk) && normHaystack.includes(normMk);
      });
      const hitByName = matchLecturerNameInText(haystack, lp.name);
      if (!hitByMark && !hitByName) continue;

      const key = `${dateIso}::${lp.name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const mdRe = new RegExp(`(^|[^0-9])${md.replace('/', '\\/')}([^0-9]|$)`);
      const alreadyRecorded = txs.some(tx => {
        if (!tx) return false;
        const sameLecturer = matchLecturerNameInText(`${tx.counterparty || ''} ${tx.summary || ''}`, lp.name);
        if (!sameLecturer) return false;
        const txSummary = String(tx.summary || '');
        const txMemo = String(tx.memo || '');
        const isPlanned = String(tx.status || 'confirmed') === 'planned';
        if (mdRe.test(txSummary) || txMemo.includes(dateIso)) return true;
        const txDateIso = String(tx.transaction_date || '').slice(0, 10);
        if (isPlanned) {
          return txDateIso === dateIso;
        }
        const hasAnyDateToken = /\d{1,2}\/\d{1,2}/.test(txSummary);
        return !hasAnyDateToken && txDateIso === dateIso;
      });
      if (alreadyRecorded) continue;

      const kind = isConcert ? 'concert' : 'normal';
      const amount = kind === 'concert' ? parseNonNegRate(lp.concertRate, 10000) : parseNonNegRate(lp.normalRate, 4500);
      out.push({
        date: dateIso,
        md,
        lecturerName: lp.name,
        calendarMark: lp.calendarMark || '',
        kind,
        amount,
        eventTitle: evSummary,
        eventId: ev.id || null
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.lecturerName.localeCompare(b.lecturerName, 'ja'));
}

function getLecturerWalletBookOptions(books = []) {
  const rank = (bt) => {
    if (bt === 'parents') return 0;
    if (bt === 'student_council_lecturer') return 1;
    if (bt === 'student_council_concert') return 2;
    if (bt === 'student_council') return 3;
    if (bt === 'student_council_competition') return 4;
    if (bt === 'student_council_prefectural') return 5;
    return 9;
  };
  return (Array.isArray(books) ? books : [])
    .filter(b => b && !b.is_closed)
    .slice()
    .sort((a, b) => rank(a.book_type) - rank(b.book_type) || String(a.name || '').localeCompare(String(b.name || ''), 'ja'));
}

function getLecturerBookTypeShortLabel(bookType) {
  if (bookType === 'parents') return '保護者会費';
  if (bookType === 'student_council_lecturer') return '生徒会費（講師用）';
  if (bookType === 'student_council_concert') return '定演補助費';
  if (bookType === 'student_council') return '生徒会費';
  if (bookType === 'student_council_competition') return '大会登録補助';
  if (bookType === 'student_council_prefectural') return '県費支出';
  if (bookType === 'cultural_festival') return '文化祭';
  return '会計';
}

function groupUnpaidLecturerTransactions(plannedTxs = [], books = []) {
  const bookMap = new Map((Array.isArray(books) ? books : []).filter(b => b && b.id).map(b => [String(b.id), b]));
  const map = new Map();
  for (const tx of (Array.isArray(plannedTxs) ? plannedTxs : [])) {
    if (!tx || String(tx.status || '') !== 'planned') continue;
    const name = String(tx.counterparty || '').trim() || '（講師未指定）';
    const bookId = tx.book_id ? String(tx.book_id) : '';
    const key = `${name}::${bookId}`;
    if (!map.has(key)) {
      const bObj = bookId ? (bookMap.get(bookId) || null) : null;
      map.set(key, {
        name,
        bookId,
        bookName: bObj ? String(bObj.name || '') : '',
        bookType: bObj ? String(bObj.book_type || '') : '',
        count: 0,
        total: 0,
        items: []
      });
    }
    const g = map.get(key);
    g.count += 1;
    g.total += Math.max(0, Math.round(Number(tx.amount) || 0));
    g.items.push(tx);
  }
  for (const g of map.values()) {
    g.items.sort((a, b) => String(a.transaction_date || '').localeCompare(String(b.transaction_date || '')));
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ja') || a.bookName.localeCompare(b.bookName, 'ja'));
}

function buildLecturerSessionsFromTransactions(txs = [], normalRate = 4500, concertRate = 10000) {
  const sorted = [...(Array.isArray(txs) ? txs : [])].sort((a, b) => String(a?.transaction_date || '').localeCompare(String(b?.transaction_date || '')));
  const sessions = [];
  for (const tx of sorted) {
    if (!tx) continue;
    const sourceTxId = tx.id ? String(tx.id) : null;
    const raw = String(tx.summary || '');
    const amt = Math.max(0, Math.round(Number(tx.amount) || 0));
    const tokens = raw.match(/\d{1,2}\/\d{1,2}(?:[（(][^）)]+[）)])?/g) || [];
    if (tokens.length > 1) {
      const parsed = tokens.map(tok => ({
        dateLabel: tok.replace(/[（(][^）)]+[）)]/g, ''),
        isCon: /本番/.test(tok)
      }));
      const conCount = parsed.filter(x => x.isCon).length;
      const normCount = parsed.length - conCount;

      if (conCount * concertRate + normCount * normalRate === amt) {
        for (const p of parsed) {
          sessions.push({ dateLabel: p.dateLabel, kind: p.isCon ? 'concert' : 'normal', subLabel: '', sourceTxId });
        }
      } else if (conCount > 0 && normCount > 0 && amt >= conCount * concertRate) {
        const rem = amt - conCount * concertRate;
        const base = Math.floor(rem / normCount);
        let normSeen = 0;
        for (const p of parsed) {
          if (p.isCon) {
            sessions.push({ dateLabel: p.dateLabel, kind: 'concert', subLabel: '', sourceTxId });
          } else {
            normSeen += 1;
            const partAmt = normSeen === normCount ? (rem - base * (normCount - 1)) : base;
            if (partAmt === normalRate) {
              sessions.push({ dateLabel: p.dateLabel, kind: 'normal', subLabel: '', sourceTxId });
            } else {
              sessions.push({ dateLabel: p.dateLabel, kind: 'custom', customAmount: partAmt, subLabel: '', sourceTxId });
            }
          }
        }
      } else {
        const n = parsed.length;
        const base = Math.floor(amt / n);
        parsed.forEach((p, idx) => {
          const partAmt = idx === n - 1 ? (amt - base * (n - 1)) : base;
          if (p.isCon && partAmt === concertRate) {
            sessions.push({ dateLabel: p.dateLabel, kind: 'concert', subLabel: '', sourceTxId });
          } else if (!p.isCon && partAmt === normalRate) {
            sessions.push({ dateLabel: p.dateLabel, kind: 'normal', subLabel: '', sourceTxId });
          } else {
            sessions.push({ dateLabel: p.dateLabel, kind: 'custom', customAmount: partAmt, subLabel: '', sourceTxId });
          }
        });
      }
      continue;
    }
    const dateLabel = tokens.length === 1
      ? tokens[0].replace(/[（(][^）)]+[）)]/g, '')
      : formatShortMDFromIso(tx.transaction_date);
    const isCon = /本番/.test(raw) || (amt === concertRate && concertRate !== normalRate);
    if (amt === concertRate && isCon) {
      sessions.push({ dateLabel, kind: 'concert', subLabel: '', sourceTxId });
    } else if (amt === normalRate && !/短縮|調整|特別金額/.test(raw)) {
      sessions.push({ dateLabel, kind: 'normal', subLabel: '', sourceTxId });
    } else {
      sessions.push({ dateLabel, kind: 'custom', customAmount: amt, subLabel: '', sourceTxId });
    }
  }
  return sessions.length ? sessions : [{ dateLabel: '', kind: 'normal', subLabel: '' }];
}

function computeCollectionStats(col = {}) {
  const entries = Array.isArray(col.entries) ? col.entries : [];
  const unit = Math.max(0, Math.round(Number(col.unit_amount) || 0));
  const feeOpts = Array.isArray(col.fee_options) ? col.fee_options : [];
  let targetCount = entries.length;
  let paidCount = 0;
  let expectedTotal = 0;
  let collectedTotal = 0;
  let distributedCount = 0;
  let attendedCount = 0;
  let proxyCount = 0;

  for (const e of entries) {
    if (!e) continue;
    let due = 0;
    if (e.amount !== undefined && e.amount !== null && e.amount !== '') {
      due = Math.max(0, Math.round(Number(e.amount) || 0));
    } else if (feeOpts.length > 0 && Array.isArray(e.selectedOptions)) {
      for (const optKey of e.selectedOptions) {
        const found = feeOpts.find(o => o.key === optKey);
        if (found) due += Math.max(0, Math.round(Number(found.amount) || 0));
      }
    } else {
      due = unit;
    }
    expectedTotal += due;
    if (e.paid) {
      paidCount += 1;
      collectedTotal += due;
    }
    if (e.distributed) distributedCount += 1;
    if (e.attend) attendedCount += 1;
    if (e.proxy) proxyCount += 1;
  }

  return {
    targetCount,
    paidCount,
    unpaidCount: Math.max(0, targetCount - paidCount),
    expectedTotal,
    collectedTotal,
    distributedCount,
    attendedCount,
    proxyCount
  };
}

function getAdvisorDocPageRuleCSS() {
  return `
    @page {
      size: A4 portrait;
      margin: 14mm 16mm;
      @top-left { content: " "; }
      @top-center { content: " "; }
      @top-right { content: " "; }
      @bottom-left { content: " "; }
      @bottom-center { content: " "; }
      @bottom-right { content: " "; }
    }
  `;
}

function getAdvisorDocPrintStylesHTML(options = {}) {
  const pageRule = options && options.includePageRule ? getAdvisorDocPageRuleCSS() : '';
  return `
    <style>
      ${pageRule}
      .adv-doc {
        background: var(--color-surface, #ffffff);
        color: var(--print-ink, #000000);
        font-family: "Hiragino Mincho ProN", "Yu Mincho", "MS PMincho", "Hiragino Kaku Gothic ProN", "Yu Gothic", serif;
        font-size: 10.5pt;
        line-height: 1.65;
        box-sizing: border-box;
      }
      .adv-doc-sans {
        font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif;
      }
      .adv-doc * { box-sizing: border-box; }
      .adv-right { text-align: right; }
      .adv-center { text-align: center; }
      .adv-title {
        text-align: center;
        font-size: 12.5pt;
        font-weight: 700;
        margin: 18px 0 14px 0;
      }
      .adv-contact-box {
        display: inline-block;
        border-left: 1.5px solid var(--print-border, #000000);
        border-right: 1.5px solid var(--print-border, #000000);
        border-radius: 12px;
        padding: 6px 18px;
        text-align: left;
        font-size: 9.8pt;
        line-height: 1.55;
      }
      .adv-cut-line {
        border-top: 1px dashed var(--print-border, #000000);
        margin: 18px 0 12px 0;
      }
      .adv-cut-wrap {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 14px 0 10px 0;
        font-size: 9pt;
      }
      .adv-cut-wrap::before,
      .adv-cut-wrap::after {
        content: "";
        flex: 1;
        border-top: 1px dotted var(--print-border, #000000);
      }
      .adv-stamp-box {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        width: 68px;
        height: 48px;
        border: 1px solid var(--print-border, #000000);
        font-size: 8.5pt;
        padding-top: 2px;
      }
      .adv-breakdown-box {
        border: 1px solid var(--print-border, #000000);
        padding: 8px 12px;
        font-size: 9.6pt;
        line-height: 1.55;
      }
      .adv-bank-tbl {
        border-collapse: collapse;
        font-size: 9.4pt;
        line-height: 1.5;
      }
      .adv-bank-tbl td {
        padding: 1px 0;
        vertical-align: top;
      }
      .adv-bank-tbl td.adv-bank-lbl {
        white-space: nowrap;
        padding-right: 4px;
      }
      .adv-bank-tbl td.adv-bank-sep {
        white-space: nowrap;
        padding: 1px 6px 1px 2px;
      }
      .adv-slip-grid {
        display: grid;
        grid-template-columns: 1fr 1px 1fr;
        gap: 12px;
        align-items: start;
        font-size: 9.8pt;
      }
      .adv-slip-divider {
        background: var(--print-border, #000000);
        height: 100%;
        min-height: 170px;
      }
      .adv-tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 9.5pt;
      }
      .adv-tbl th, .adv-tbl td {
        border: 1px solid var(--print-border, #000000);
        padding: 5px 7px;
        vertical-align: middle;
      }
      .adv-tbl th {
        background: var(--print-surface, #f1f5f9);
        font-weight: 700;
        text-align: center;
      }
      .adv-circle-word {
        display: inline-block;
        border: 1.5px solid var(--print-border, #000000);
        border-radius: 9999px;
        padding: 0 7px;
        font-weight: 700;
      }
      .adv-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
    </style>
  `;
}

function buildParentBudgetTableHTML(snap, escFn) {
  if (!snap || typeof snap !== 'object') return '';
  const e = typeof escFn === 'function' ? escFn : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const incomeRows = Array.isArray(snap.incomeRows) ? snap.incomeRows : [];
  const expenseRows = Array.isArray(snap.expenseRows) ? snap.expenseRows : [];
  const hasAnyIncBudget = incomeRows.some(r => r.budget !== null && r.budget !== undefined && r.budget !== '');
  const hasAnyExpBudget = expenseRows.some(r => r.budget !== null && r.budget !== undefined && r.budget !== '');
  const incBudgetTotal = incomeRows.reduce((s, r) => s + (Number(r.budget) || 0), 0) + (Number(snap.carryover) || 0);
  const expBudgetTotal = expenseRows.reduce((s, r) => s + (Number(r.budget) || 0), 0);

  if (snap.includePlanned) {
    const carryover = Number(snap.carryover) || 0;
    const plannedIncSum = incomeRows.reduce((s, r) => s + (r.plannedAmount !== undefined ? (Number(r.plannedAmount) || 0) : (Number(r.amount) || 0)), 0) + carryover;
    const plannedExpSum = expenseRows.reduce((s, r) => s + (r.plannedAmount !== undefined ? (Number(r.plannedAmount) || 0) : (Number(r.amount) || 0)), 0);
    const projectedBalance = snap.projectedBalance !== undefined ? (Number(snap.projectedBalance) || 0) : (plannedIncSum - plannedExpSum);
    const renderPlannedRows = (list) => list.map(r => {
      const pAmt = r.plannedAmount !== undefined ? (Number(r.plannedAmount) || 0) : (Number(r.amount) || 0);
      return `<tr><td>${e(r.name || '')}</td><td class="adv-num">${r.budget !== null && r.budget !== undefined && r.budget !== '' ? advFmtYen(r.budget) : '—'}</td><td class="adv-num">${advFmtYen(r.amount)}</td><td class="adv-num">${advFmtYen(pAmt)}</td><td style="font-size:8pt;">${e(r.note || '')}</td></tr>`;
    }).join('');
    return `
      <div style="font-weight:700;margin-bottom:4px;">1. 収入の部（予定込見込）</div>
      <table class="adv-tbl" style="margin-bottom:10px;">
        <thead><tr><th>項目</th><th style="width:15%;">予算額</th><th style="width:15%;">確定実績</th><th style="width:15%;">予定込見込</th><th>備考</th></tr></thead>
        <tbody>
          <tr><td>前年度繰越金</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(carryover) : '—'}</td><td class="adv-num">${advFmtYen(carryover)}</td><td class="adv-num">${advFmtYen(carryover)}</td><td></td></tr>
          ${renderPlannedRows(incomeRows)}
          <tr style="font-weight:700;background:#f8fafc;"><td>収入計 (A)</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(incBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.incomeWithCarryover)}</td><td class="adv-num">${advFmtYen(plannedIncSum)}</td><td></td></tr>
        </tbody>
      </table>
      <div style="font-weight:700;margin-bottom:4px;">2. 支出の部（予定込見込）</div>
      <table class="adv-tbl">
        <thead><tr><th>項目</th><th style="width:15%;">予算額</th><th style="width:15%;">確定実績</th><th style="width:15%;">予定込見込</th><th>備考</th></tr></thead>
        <tbody>
          ${renderPlannedRows(expenseRows)}
          <tr style="font-weight:700;background:#f8fafc;"><td>支出計 (B)</td><td class="adv-num">${hasAnyExpBudget ? advFmtYen(expBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.totalExpense)}</td><td class="adv-num">${advFmtYen(plannedExpSum)}</td><td></td></tr>
        </tbody>
      </table>
      <div style="margin-top:8px;font-size:9.5pt;text-align:right;line-height:1.6;">
        <div>確定差引残高 (A−B)：<strong>${advFmtYen(snap.bookBalance)} 円</strong></div>
        <div style="font-weight:700;${projectedBalance < 0 ? 'color:#b91c1c;' : ''}">年度末着地見込残高（予定込）：${advFmtYen(projectedBalance)} 円</div>
        <div style="font-size:8pt;color:#475569;">※定期演奏会等の予定経費を含む現時点の着地見込です</div>
      </div>
    `;
  }

  const renderRows = (list) => list.map(r => `<tr><td>${e(r.name || '')}</td><td class="adv-num">${r.budget !== null && r.budget !== undefined && r.budget !== '' ? advFmtYen(r.budget) : '—'}</td><td class="adv-num">${advFmtYen(r.amount)}</td><td style="font-size:8.5pt;">${e(r.note || '')}</td></tr>`).join('');
  return `
    <div style="font-weight:700;margin-bottom:4px;">1. 収入の部</div>
    <table class="adv-tbl" style="margin-bottom:10px;">
      <thead><tr><th>項目</th><th style="width:18%;">予算額</th><th style="width:18%;">実績額</th><th>備考</th></tr></thead>
      <tbody>
        <tr><td>前年度繰越金</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(snap.carryover) : '—'}</td><td class="adv-num">${advFmtYen(snap.carryover)}</td><td></td></tr>
        ${renderRows(incomeRows)}
        <tr style="font-weight:700;background:#f8fafc;"><td>収入計 (A)</td><td class="adv-num">${hasAnyIncBudget ? advFmtYen(incBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.incomeWithCarryover)}</td><td></td></tr>
      </tbody>
    </table>
    <div style="font-weight:700;margin-bottom:4px;">2. 支出の部</div>
    <table class="adv-tbl">
      <thead><tr><th>項目</th><th style="width:18%;">予算額</th><th style="width:18%;">実績額</th><th>備考</th></tr></thead>
      <tbody>
        ${renderRows(expenseRows)}
        <tr style="font-weight:700;background:#f8fafc;"><td>支出計 (B)</td><td class="adv-num">${hasAnyExpBudget ? advFmtYen(expBudgetTotal) : '—'}</td><td class="adv-num">${advFmtYen(snap.totalExpense)}</td><td></td></tr>
      </tbody>
    </table>
    <div style="margin-top:8px;font-weight:700;text-align:right;">差引残高 (A−B)：${advFmtYen(snap.bookBalance)} 円</div>
  `;
}

function buildParentFeeProposalHTML(proposal, escFn) {
  if (!proposal || typeof proposal !== 'object') return '';
  const e = typeof escFn === 'function' ? escFn : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const nextFy = Number(proposal.nextFiscalYear) || '';
  const g1 = Number(proposal.grade1Count) || 0;
  const g2 = Number(proposal.grade2Count) || 0;
  const g3 = Number(proposal.grade3Count) || 0;
  const scenarios = Array.isArray(proposal.scenarios) ? proposal.scenarios : [];
  const req500 = proposal.requiredUnit500 !== null && proposal.requiredUnit500 !== undefined ? `${advFmtYen(proposal.requiredUnit500)} 円` : '—';
  const req1000 = proposal.requiredUnit1000 !== null && proposal.requiredUnit1000 !== undefined ? `${advFmtYen(proposal.requiredUnit1000)} 円` : '—';
  const bal = Number(proposal.balance) || 0;
  return `
    <div style="margin-top:16px;">
      <div style="font-weight:700;margin-bottom:4px;">【原案】${e(nextFy)}年度 保護者会費（部費）試算・生徒数別シミュレーション</div>
      <table class="adv-tbl" style="margin-bottom:8px;">
        <tbody>
          <tr>
            <th style="width:24%;">想定支出計</th><td class="adv-num" style="width:26%;">${advFmtYen(proposal.plannedExpenseTotal)} 円</td>
            <th style="width:24%;">次年度繰越見込</th><td class="adv-num" style="width:26%;">${advFmtYen(proposal.expectedCarryover)} 円</td>
          </tr>
          <tr>
            <th>その他収入見込</th><td class="adv-num">${advFmtYen(proposal.otherIncomeTotal)} 円</td>
            <th>予備費目標</th><td class="adv-num">${advFmtYen(proposal.reserveTarget)} 円</td>
          </tr>
          <tr>
            <th>想定部員数</th><td colspan="3">1年次 ${g1}名 ／ 2年次 ${g2}名 ／ 3年次 ${g3}名（計 ${g1 + g2 + g3}名）</td>
          </tr>
          <tr>
            <th>原案部費単価</th><td>1・2年次 ${advFmtYen(proposal.grade12UnitPrice)} 円 ／ 3年次 ${advFmtYen(proposal.grade3UnitPrice)} 円</td>
            <th>収支過不足</th><td class="adv-num" style="font-weight:700;${bal < 0 ? 'color:#b91c1c;' : ''}">${bal >= 0 ? '+' : ''}${advFmtYen(bal)} 円</td>
          </tr>
          <tr style="background:#f8fafc;">
            <th>必要部費目安（1・2年次）</th>
            <td colspan="3" style="font-weight:700;">500円単位：${e(req500)} ／ 1,000円単位：${e(req1000)}</td>
          </tr>
        </tbody>
      </table>
      ${scenarios.length ? `
        <div style="font-weight:700;font-size:9.5pt;margin:6px 0 3px 0;">生徒数変動シナリオ比較（原案単価適用時）</div>
        <table class="adv-tbl">
          <thead>
            <tr>
              <th>シナリオ</th>
              <th style="width:14%;">新1年次</th>
              <th style="width:13%;">総人数</th>
              <th style="width:19%;">部費収入計</th>
              <th style="width:19%;">収支過不足</th>
              <th style="width:18%;">必要単価目安</th>
            </tr>
          </thead>
          <tbody>
            ${scenarios.map(sc => {
              const sBal = Number(sc.balance) || 0;
              return `
                <tr ${Number(sc.delta) === 0 ? 'style="background:#f8fafc;font-weight:700;"' : ''}>
                  <td>${e(sc.label || '')}</td>
                  <td class="adv-num">${Number(sc.grade1Count) || 0}名</td>
                  <td class="adv-num">${Number(sc.totalStudents) || 0}名</td>
                  <td class="adv-num">${advFmtYen(sc.feeIncomeTotal)}</td>
                  <td class="adv-num" style="${sBal < 0 ? 'color:#b91c1c;' : ''}">${sBal >= 0 ? '+' : ''}${advFmtYen(sBal)}</td>
                  <td class="adv-num">${sc.requiredUnit1000 !== null && sc.requiredUnit1000 !== undefined ? `${advFmtYen(sc.requiredUnit1000)}円` : '—'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      ` : ''}
      <div style="margin-top:5px;font-size:8pt;color:#475569;">※部員数（特に新入生数）に応じて収入総額が変動するため、今年度着地見込と合わせて保護者会・次年度幹部と協議のうえ確定します。</div>
    </div>
  `;
}

function buildParentDocumentHTML(docType, payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '〇〇高等学校').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const principalName = String(payload.principalName || settings.principal_name || '').trim();
  const advisorName = String(payload.advisorName || settings.advisor_name || '').trim();
  const contactPhone = String(payload.contactPhone || settings.school_phone || '').trim();
  const dateText = String(payload.dateText || toWarekiDateText(payload.docDate)).trim();
  const recipient = String(payload.recipient || `${clubName}保護者の皆様へ`).trim();
  const title = String(payload.title || 'ご案内').trim();
  const body = String(payload.body || '').trim();
  const bodyHtml = body.split(/\r?\n/).map(line => line.trim() ? `<p style="margin:0 0 6px 0;text-indent:1em;">${escFn(line)}</p>` : '<div style="height:8px;"></div>').join('');
  const senderMode = (payload.senderMode === 'parent_assoc' || payload.senderMode === 'school')
    ? payload.senderMode
    : getDefaultParentSenderMode(docType);
  const parentAssocOrg = String(payload.parentAssocOrg || `${clubName} 保護者会`).trim();
  const parentAssocChair = String(payload.parentAssocChair ?? settings.parent_assoc_chair ?? '').trim();
  const senderBlockHtml = senderMode === 'parent_assoc'
    ? `
        <div>${escFn(parentAssocOrg)}</div>
        <div>代表　${escFn(parentAssocChair)}</div>
      `
    : `
        <div>${escFn(schoolName)}</div>
        ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
      `;

  if (docType === 'parent_club_fee') {
    const calc = computeClubFeeBreakdown(payload);
    const showBreakdown = payload.showBreakdown !== false;
    const breakdownHeading = String(payload.breakdownHeading || '追徴金内訳').trim();
    const memberCountPrefix = String(payload.memberCountPrefix || '現在活動中の部員数').trim();
    const displayAmount = calc.perPerson > 0 ? calc.perPerson : Math.max(0, Math.round(Number(payload.amount) || 0));
    const amtText = `${advFmtYen(displayAmount)}円`;
    const transferDeadline = String(payload.transferDeadline || '〇月〇日(〇)').trim();
    const rawTransferLine = String(payload.transferLine || '').trim();
    let transferLineHtml = '';
    if (rawTransferLine) {
      const idx = rawTransferLine.indexOf(amtText);
      if (idx >= 0) {
        transferLineHtml = `${escFn(rawTransferLine.slice(0, idx))}<strong>${escFn(amtText)}</strong>${escFn(rawTransferLine.slice(idx + amtText.length))}`;
      } else {
        transferLineHtml = escFn(rawTransferLine);
      }
    } else {
      transferLineHtml = `${escFn(transferDeadline)}までに、1人当たり <strong style="white-space:nowrap;">${escFn(amtText)}</strong>を以下の口座にお振りこみをお願いいたします。`;
    }

    const mergedBank = Object.assign({}, settings.parent_assoc_bank || {}, payload.bank || {});
    const bank = normalizeParentAssocBank(mergedBank, parentAssocChair);
    const bankNameDisp = `${bank.bankName}${bank.bankCode ? `　（銀行コード：${bank.bankCode}）` : ''}`;
    const branchNameDisp = `${bank.branchName}${bank.branchCode ? `　（支店コード：${bank.branchCode}）` : ''}`;
    const clubBodyHtml = body.split(/\r?\n/).map(line => line.trim() ? `<p style="margin:0 0 4px 0;text-indent:1em;">${escFn(line)}</p>` : '<div style="height:5px;"></div>').join('');

    return `
      ${getAdvisorDocPrintStylesHTML()}
      <div class="adv-doc" style="padding:2px 2px;font-size:9.8pt;line-height:1.55;">
        <div class="adv-right">${escFn(dateText)}</div>
        <div style="margin-top:4px;">${escFn(recipient)}</div>
        <div class="adv-right" style="margin-top:4px;line-height:1.5;">
          ${senderBlockHtml}
        </div>
        <div class="adv-title" style="margin:12px 0 10px 0;">${escFn(title)}</div>
        <div style="margin-top:8px;">${clubBodyHtml}</div>
        ${showBreakdown ? `
          <div style="margin-top:10px;">
            <div style="font-size:9.6pt;margin-bottom:2px;">${escFn(breakdownHeading)}</div>
            <div class="adv-breakdown-box">
              ${calc.items.map(it => `
                <div style="margin-bottom:3px;">
                  <div>・${escFn(it.title)}</div>
                  <div style="padding-left:2em;">${it.formula ? `${escFn(it.formula)} ＝ ` : ''}<strong style="white-space:nowrap;">${advFmtYen(it.amount)}円</strong>…${escFn(it.circledNo)}</div>
                </div>
              `).join('')}
              ${calc.sumFormulaText ? `<div style="margin-top:6px;">以上より、${escFn(calc.sumFormulaText)}</div>` : ''}
              ${calc.memberCount > 0 ? `<div style="margin-top:6px;">${escFn(memberCountPrefix)} ${calc.memberCount}名で割ると 一人当たり約${advFmtYen(calc.approxPerPerson)}円。${calc.roundUnit > 0 ? '端数を繰り上げて ' : ''}<strong style="white-space:nowrap;">${advFmtYen(calc.perPerson)}円</strong></div>` : ''}
            </div>
          </div>
        ` : ''}
        <div style="margin:12px 0 10px 0;">
          <span style="text-decoration:underline;text-underline-offset:3px;">${transferLineHtml}</span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-top:12px;">
          <div style="flex:1;min-width:0;">
            <div style="font-size:9.6pt;margin-bottom:2px;">＜お振込み先口座＞</div>
            <table class="adv-bank-tbl">
              <tbody>
                <tr><td class="adv-bank-lbl">金融機関</td><td class="adv-bank-sep">：</td><td>${escFn(bankNameDisp)}</td></tr>
                <tr><td class="adv-bank-lbl">支店名</td><td class="adv-bank-sep">：</td><td>${escFn(branchNameDisp)}</td></tr>
                <tr><td class="adv-bank-lbl">口座種別</td><td class="adv-bank-sep">：</td><td>${escFn(bank.accountType)}</td></tr>
                <tr><td class="adv-bank-lbl">口座番号</td><td class="adv-bank-sep">：</td><td>${escFn(bank.accountNumber)}</td></tr>
                <tr>
                  <td class="adv-bank-lbl">口座名義</td>
                  <td class="adv-bank-sep">：</td>
                  <td>
                    <div>${escFn(bank.accountHolder)}</div>
                    ${bank.accountHolderRep ? `<div>${escFn(bank.accountHolderRep)}</div>` : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style="flex-shrink:0;text-align:right;white-space:nowrap;">
            <div class="adv-contact-box">
              <div>問合せ先</div>
              <div style="padding-left:0.8em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
              ${contactPhone ? `<div style="padding-left:0.8em;">電 話　${escFn(contactPhone)}</div>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (docType === 'parent_notice') {
    const items = Array.isArray(payload.items) ? payload.items : [];
    return `
      ${getAdvisorDocPrintStylesHTML()}
      <div class="adv-doc" style="padding:4px 2px;">
        <div class="adv-right">${escFn(dateText)}</div>
        <div style="margin-top:8px;">${escFn(recipient)}</div>
        <div class="adv-right" style="margin-top:8px;">
          ${senderBlockHtml}
        </div>
        <div class="adv-title">${escFn(title)}</div>
        <div style="margin-top:12px;">${bodyHtml}</div>
        ${items.length ? `
          <div style="margin:18px 0 0 12px;">
            ${items.map((it, idx) => `
              <div style="display:flex;gap:12px;margin-bottom:8px;">
                <div style="min-width:76px;font-weight:700;">${idx + 1}　${escFn(it.label || '')}</div>
                <div style="flex:1;white-space:pre-line;">${escFn(it.value || '')}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}
        <div class="adv-right" style="margin-top:36px;">
          <div class="adv-contact-box">
            <div>問合せ先</div>
            <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
            ${contactPhone ? `<div style="padding-left:1em;">電話　${escFn(contactPhone)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  if (docType === 'parent_budget') {
    const rowsHtml = payload.budgetSnapshot
      ? buildParentBudgetTableHTML(payload.budgetSnapshot, escFn)
      : '';
    const proposalHtml = payload.feeProposalSnapshot
      ? buildParentFeeProposalHTML(payload.feeProposalSnapshot, escFn)
      : '';
    return `
      ${getAdvisorDocPrintStylesHTML()}
      <div class="adv-doc" style="padding:4px 2px;">
        <div class="adv-right">${escFn(dateText)}</div>
        <div style="margin-top:6px;">${escFn(recipient)}</div>
        <div class="adv-right" style="margin-top:6px;">
          ${senderBlockHtml}
        </div>
        <div class="adv-title">${escFn(title)}</div>
        <div style="margin-top:10px;">${bodyHtml}</div>
        ${rowsHtml ? `<div style="margin-top:14px;">${rowsHtml}</div>` : ''}
        ${proposalHtml}
        <div class="adv-right" style="margin-top:24px;">
          <div class="adv-contact-box">
            <div>問合せ先</div>
            <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
            ${contactPhone ? `<div style="padding-left:1em;">電話　${escFn(contactPhone)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  // parent_fee: 個別集金案内＋キリトリ線付き原符・領収書
  const deadlineLine = String(payload.deadlineLine || '').trim();
  const amount = Math.max(0, Math.round(Number(payload.amount) || 0));
  const amountBlank = Boolean(payload.amountBlank);
  const purpose = String(payload.purpose || '参加費用として').trim();
  const receiptDateText = String(payload.receiptDateText || toWarekiDateText(payload.docDate, { blankDay: true })).trim();
  const noteAboveCut = String(payload.noteAboveCut || '※原符の押印はこちらで行います。').trim();
  const feeItems = (Array.isArray(payload.feeItems) ? payload.feeItems : [])
    .filter(it => it && (String(it.name || '').trim() || String(it.priceLine || '').trim()));
  let deadlineHtml = '';
  if (deadlineLine) {
    const splitToken = 'までに、';
    const splitIdx = deadlineLine.indexOf(splitToken);
    if (splitIdx >= 0) {
      const head = deadlineLine.slice(0, splitIdx + splitToken.length);
      const tail = deadlineLine.slice(splitIdx + splitToken.length);
      deadlineHtml = `<span style="border-bottom:1px solid #000;padding-bottom:1px;font-weight:700;">${escFn(head)}</span>${escFn(tail)}`;
    } else {
      deadlineHtml = `<span style="border-bottom:1px solid #000;padding-bottom:2px;font-weight:700;">${escFn(deadlineLine)}</span>`;
    }
  }
  const amountDispHtml = amountBlank
    ? '<span style="display:inline-block;min-width:110px;">￥　　　　　</span>'
    : `￥ ${advFmtYen(amount)}`;
  const receiptSignerHtml = senderMode === 'parent_assoc'
    ? `
        <div>${escFn(parentAssocOrg)}</div>
        <div>代表　${escFn(parentAssocChair)}　㊞</div>
      `
    : `
        <div>${escFn(schoolName)}</div>
        ${principalName ? `<div>校 長　${escFn(principalName)}</div>` : ''}
        <div>${escFn(clubName)}顧問　${escFn(advisorName)}　㊞</div>
      `;

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc" style="padding:4px 2px;">
      <div class="adv-right">${escFn(dateText)}</div>
      <div style="margin-top:6px;">${escFn(recipient)}</div>
      <div class="adv-right" style="margin-top:6px;">
        ${senderBlockHtml}
      </div>
      <div class="adv-title">${escFn(title)}</div>
      <div style="margin-top:10px;">${bodyHtml}</div>
      ${feeItems.length ? `
        <div style="margin:12px 0 12px 2em;">
          ${feeItems.map(it => `
            <div style="margin-bottom:4px;">
              <div>${escFn(it.name || '')}</div>
              ${String(it.priceLine || '').trim() ? `<div style="padding-left:3em;">${escFn(it.priceLine)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}
      ${deadlineLine ? `
        <div style="margin:16px 0 12px 1em;">
          ${deadlineHtml}
        </div>
      ` : ''}
      <div class="adv-right" style="margin-top:18px;">
        <div class="adv-contact-box">
          <div>問合せ先</div>
          <div style="padding-left:1em;">${escFn(clubName)}顧問　${escFn(advisorName)}</div>
          ${contactPhone ? `<div style="padding-left:1em;">電 話　${escFn(contactPhone)}</div>` : ''}
        </div>
      </div>
      ${noteAboveCut ? `<div style="margin-top:20px;font-size:9.2pt;">${escFn(noteAboveCut)}</div>` : ''}
      <div class="adv-cut-wrap">キリトリ</div>
      <div class="adv-slip-grid">
        <div>
          <div class="adv-right" style="margin-bottom:4px;">№ ＿＿＿＿</div>
          <div style="margin-bottom:8px;">原 符</div>
          <div class="adv-center" style="font-size:11.5pt;font-weight:700;text-decoration:underline;margin-bottom:4px;">
            ${amountDispHtml}
          </div>
          <div class="adv-center" style="margin-bottom:14px;">${escFn(purpose)}</div>
          <div style="margin-bottom:14px;">生徒氏名　＿＿＿＿＿＿＿＿＿＿　保護者納</div>
          <div class="adv-center" style="margin-bottom:14px;">${escFn(receiptDateText)}</div>
          <div class="adv-right" style="padding-right:10px;">
            <div class="adv-stamp-box">取扱者印</div>
          </div>
        </div>
        <div class="adv-slip-divider"></div>
        <div>
          <div class="adv-center" style="margin-bottom:10px;letter-spacing:0.25em;font-weight:700;">
            領 収 書　　<span style="letter-spacing:0;font-weight:400;">№ ＿＿＿</span>
          </div>
          <div class="adv-center" style="font-size:11.5pt;font-weight:700;text-decoration:underline;margin-bottom:4px;">
            ${amountDispHtml}
          </div>
          <div class="adv-center" style="margin-bottom:14px;">${escFn(purpose)}</div>
          <div style="margin-bottom:14px;">生徒氏名　＿＿＿＿＿＿＿＿＿＿　保護者様</div>
          <div class="adv-center" style="margin-bottom:8px;">${escFn(receiptDateText)}</div>
          <div class="adv-right" style="line-height:1.6;">
            ${receiptSignerHtml}
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildLecturerReceiptHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '〇〇高等学校').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const lecturerName = String(payload.lecturerName || '').trim();
  const purposeLabel = String(payload.purposeLabel || '特別講習交通費として').trim();
  const dateText = String(payload.dateText || toWarekiDateText(payload.docDate, { blankDay: true })).trim();
  const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
  const calc = computeLecturerReceiptSummary(payload);

  // 5列×2段（最大10枠、超過時は自動で行を増やす）
  const slots = [];
  const totalSlots = Math.max(10, Math.ceil(sessions.length / 5) * 5);
  for (let i = 0; i < totalSlots; i++) {
    slots.push(sessions[i] || null);
  }
  const rowsHtml = [];
  for (let r = 0; r < totalSlots; r += 5) {
    const chunk = slots.slice(r, r + 5);
    rowsHtml.push(`
      <tr>
        <th style="width:16%;height:56px;">活動日</th>
        ${chunk.map(s => `
          <td class="adv-center" style="width:16.8%;font-size:12pt;font-weight:700;line-height:1.25;">
            ${s ? `${escFn(s.dateLabel || '')}${s.kind === 'concert' ? '<div style="font-size:10pt;margin-top:3px;">本番</div>' : (s.subLabel ? `<div style="font-size:9pt;margin-top:2px;">${escFn(s.subLabel)}</div>` : '')}` : '&nbsp;'}
          </td>
        `).join('')}
      </tr>
      <tr>
        <th style="height:40px;">出勤印</th>
        ${chunk.map(() => '<td>&nbsp;</td>').join('')}
      </tr>
    `);
  }

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="padding:10px 6px;">
      <table class="adv-tbl" style="margin-bottom:44px;">
        <tbody>${rowsHtml.join('')}</tbody>
      </table>

      <div class="adv-center" style="font-size:16pt;font-weight:700;letter-spacing:0.4em;margin-bottom:22px;">領 収 書</div>

      <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1.5px solid #000;padding:4px 12px;margin:0 28px 18px 28px;font-size:16pt;font-weight:700;">
        <span>金、</span>
        <span class="adv-num">${advFmtYen(calc.total)}</span>
        <span>円</span>
      </div>

      <div class="adv-center" style="font-size:10.5pt;line-height:1.8;margin-bottom:36px;">
        <div>ただし、　${escFn(clubName)}　${escFn(purposeLabel)}</div>
        ${calc.breakdownLines.map(ln => `<div>${escFn(ln)}</div>`).join('')}
      </div>

      <div class="adv-right" style="margin:0 24px 22px 24px;font-size:10.5pt;">${escFn(dateText)}</div>
      <div class="adv-right" style="margin:0 24px 28px 24px;font-size:10.5pt;">${escFn(schoolName)}長殿</div>
      <div style="display:flex;justify-content:flex-end;align-items:center;gap:48px;margin:0 24px;font-size:10.5pt;">
        <span>講師 氏名　<strong style="margin-left:10px;">${escFn(lecturerName)}</strong></span>
        <span>印</span>
      </div>
    </div>
  `;
}

function buildKianDocumentHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const schoolName = String(payload.schoolName || settings.school_name || '').trim();
  const clubName = String(payload.clubName || settings.club_name || '合唱部').trim();
  const dept = String(payload.department || `${schoolName} ${clubName}`).trim();
  const drafter = String(payload.drafterName || settings.advisor_name || '').trim();
  const phone = String(payload.phone || settings.advisor_phone || settings.school_phone || '').trim();
  const kianDate = String(payload.kianDateText || toWarekiDateText(payload.docDate)).trim();
  const deadlineDate = String(payload.deadlineDateText || (payload.deadlineDate ? toWarekiDateText(payload.deadlineDate) : '令和　年　月　日')).trim();
  const subject = String(payload.subject || '').trim();
  const target = String(payload.target || `${clubName}保護者あてに`).trim();
  const selectedAction = String(payload.actionWord || '配付');
  const submitMethod = String(payload.submitMethod || '');
  const attachments = String(payload.attachments || '').trim();

  const actionsHtml = KIAN_ACTION_WORDS.map(w => (
    w === selectedAction ? `<span class="adv-circle-word">${escFn(w)}</span>` : escFn(w)
  )).join(' ・ ');

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="border:2px solid #000;">
      <table class="adv-tbl" style="font-size:9pt;">
        <tr>
          <th style="width:20%;">文書管理番号</th>
          <td style="width:28%;">${escFn(payload.docNo || '')}</td>
          <th style="width:14%;">保存対象</th>
          <td class="adv-center" style="width:14%;">紙</td>
          <td rowspan="2" class="adv-center" style="width:24%;font-size:13pt;font-weight:800;letter-spacing:0.25em;">起 案</td>
        </tr>
        <tr>
          <th>第1ガイド№</th>
          <td>${escFn(payload.guide1 || '')}</td>
          <th>第2ガイド№</th>
          <td>${escFn(payload.guide2 || '')}</td>
        </tr>
        <tr>
          <th>起 案</th>
          <td>${escFn(kianDate)}</td>
          <th>記号番号</th>
          <td colspan="2" class="adv-center">第　　　　号</td>
        </tr>
        <tr>
          <th>決 裁</th>
          <td>令和　　年　　月　　日</td>
          <th>処理期限</th>
          <td colspan="2">${escFn(deadlineDate)}</td>
        </tr>
        <tr>
          <th>起案者 所属</th>
          <td colspan="2">${escFn(dept)}</td>
          <th>電話番号</th>
          <td>${escFn(phone)}</td>
        </tr>
        <tr>
          <th>起案者 氏名</th>
          <td colspan="4" style="font-weight:700;">${escFn(drafter)}</td>
        </tr>
        <tr>
          <th>件 名</th>
          <td colspan="4" style="font-weight:700;font-size:10.5pt;">${escFn(subject)}</td>
        </tr>
        <tr>
          <th>決裁方法</th>
          <td colspan="4">紙</td>
        </tr>
      </table>

      <div style="border-top:1px solid #000;padding:8px 10px 34px 10px;">
        <div style="font-size:8.5pt;margin-bottom:8px;">〔決裁〕</div>
        <div style="display:flex;justify-content:space-around;font-size:9.5pt;font-weight:700;">
          <span>校 長</span><span>副校長</span><span>教 頭</span><span>事務長</span><span>代 表</span><span>担 当</span>
        </div>
      </div>

      <div style="border-top:1px dashed #000;padding:18px 16px;min-height:290px;font-size:10pt;">
        <div style="margin-bottom:10px;">別紙を${escFn(target)}</div>
        <div style="margin-bottom:22px;line-height:2;">
          ｛ ${actionsHtml} ｝してよいでしょうか。
        </div>
        <div style="margin-bottom:16px;font-size:9.5pt;">
          【提出方法】　通送 ・ 郵送 ・ Fax ・ Email ・ 教育委員会回答システム ・ 庁内メール ・ その他（${escFn(submitMethod)}）
        </div>
        <div style="margin-bottom:8px;">＊資料を添付いたします。</div>
        <div style="white-space:pre-line;padding-left:0.5em;line-height:1.7;">${escFn(attachments)}</div>
      </div>
    </div>
  `;
}

function buildCirculationHTML(payload = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const title = String(payload.title || `${settings.club_name || '合唱部'}回覧`).trim();
  const members = Array.isArray(payload.members) && payload.members.length
    ? payload.members
    : (Array.isArray(settings.circulation_members) && settings.circulation_members.length ? settings.circulation_members : ['顧問1', '顧問2', '顧問3']);
  const message = String(payload.message || '').trim();

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans" style="padding:12px 4px;">
      <div style="font-size:13pt;font-weight:800;margin-bottom:10px;">${escFn(title)}</div>
      <table class="adv-tbl">
        <thead>
          <tr>
            ${members.map(m => `<th style="background:#d9d9d9;font-size:11pt;padding:8px;">${escFn(m)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          <tr>
            ${members.map((_, idx) => `<td style="height:68px;vertical-align:top;font-size:9pt;color:#475569;">${idx === 0 ? '戻り' : '&nbsp;'}</td>`).join('')}
          </tr>
          <tr>
            <td colspan="${members.length}" style="padding:14px 12px;min-height:90px;white-space:pre-line;font-size:11pt;line-height:1.7;">${escFn(message)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

function buildCollectionPrintHTML(col = {}, settings = {}) {
  const escFn = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const entries = Array.isArray(col.entries) ? col.entries : [];
  const cols = Array.isArray(col.columns_config) ? col.columns_config : [];
  const stats = computeCollectionStats(col);
  const clubName = String(settings.club_name || '合唱部');

  return `
    ${getAdvisorDocPrintStylesHTML()}
    <div class="adv-doc adv-doc-sans">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:10px;">
        <div style="font-size:13pt;font-weight:800;">${escFn(col.title || '名簿')}</div>
        <div style="font-size:9pt;">${escFn(clubName)} ／ 対象 ${stats.targetCount} 名${col.unit_amount ? ` ／ 単価 ¥${advFmtYen(col.unit_amount)}` : ''}</div>
      </div>
      ${col.note ? `<div style="font-size:9pt;margin-bottom:8px;">備考：${escFn(col.note)}</div>` : ''}
      <table class="adv-tbl" style="font-size:9pt;">
        <thead>
          <tr>
            <th style="width:7%;">年</th>
            <th style="width:7%;">組</th>
            <th style="width:8%;">番号</th>
            <th style="width:22%;">氏名</th>
            ${cols.map(c => `<th>${escFn(c.label)}</th>`).join('')}
            <th style="width:16%;">備考</th>
          </tr>
        </thead>
        <tbody>
          ${entries.map(e => `
            <tr>
              <td class="adv-center">${escFn(e.grade ?? '')}</td>
              <td class="adv-center">${escFn(e.class_no ?? '')}</td>
              <td class="adv-center">${escFn(e.seat_no ?? '')}</td>
              <td style="font-weight:700;">${escFn(e.full_name || '')}</td>
              ${cols.map(c => {
                const v = e[c.key];
                const disp = typeof v === 'boolean' ? (v ? '✓' : '') : String(v ?? '');
                return `<td class="adv-center">${escFn(disp)}</td>`;
              }).join('')}
              <td>${escFn(e.note || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${col.kind === 'collection' ? `
        <div style="margin-top:8px;font-size:9.5pt;text-align:right;font-weight:700;">
          集金済：${stats.paidCount} / ${stats.targetCount} 名（回収済 ¥${advFmtYen(stats.collectedTotal)} ／ 予定合計 ¥${advFmtYen(stats.expectedTotal)}）
        </div>
      ` : ''}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 2. Supabase CRUD（すべて is_advisor() RLS 保護）
// ----------------------------------------------------------------------------

let _advLoadSeq = 0;
function advTodayIso() {
  return typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
}

async function loadAdvisorDocsData(force = false) {
  if (!ensureAdvisorAccessForDocs() || !sb) return;
  if (ADV_STATE.loading && !force) return;
  if (ADV_STATE.loaded && !force) return;

  const seq = ++_advLoadSeq;
  ADV_STATE.loading = true;
  ADV_STATE.error = '';
  try {
    const pfFy = !ADV_STATE.loaded && window.__ADV_DOC_PREFILL__?.fiscalYear
      ? Number(window.__ADV_DOC_PREFILL__.fiscalYear)
      : null;
    const fy = (Number.isFinite(pfFy) && pfFy > 2000)
      ? pfFy
      : (Number(ADV_STATE.selectedYear) || getDefaultAdvisorFiscalYear());
    ADV_STATE.selectedYear = fy;

    const fyStart = `${fy}-04-01`;
    const fyEnd = `${fy + 1}-03-31`;
    const [setRes, colRes, docRes, calRes, booksRes, allOpenBooksRes, lecReqRes] = await Promise.all([
      sb.from('advisor_office_settings').select('*').eq('fiscal_year', fy).maybeSingle(),
      sb.from('advisor_collections').select('*').eq('fiscal_year', fy).order('event_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
      sb.from('advisor_documents').select('*').eq('fiscal_year', fy).order('doc_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
      sb.from('calendar_sync_items').select('id, target_date, summary, description, sync_state, start_time, end_time').gte('target_date', fyStart).lte('target_date', fyEnd).order('target_date', { ascending: true }).limit(1200).then(r => r, () => ({ data: [], error: null })),
      sb.from('accounting_books').select('id, fiscal_year, book_type, name, is_closed').eq('fiscal_year', fy).order('sort_order', { ascending: true }).then(r => r, () => ({ data: [], error: null })),
      sb.from('accounting_books').select('id, fiscal_year, book_type, name, is_closed').eq('is_closed', false).order('fiscal_year', { ascending: false }).order('sort_order', { ascending: true }).then(r => r, () => ({ data: [], error: null })),
      sb.from('lecturer_visit_requests').select('*').order('target_date', { ascending: true }).limit(200).then(r => (r?.error && /42P01|PGRST205|does not exist|lecturer_visit_requests/i.test(`${r.error.code || ''} ${r.error.message || ''}`)) ? { data: [], error: null } : r, () => ({ data: [], error: null }))
    ]);
    if (!ensureAdvisorAccessForDocs() || seq !== _advLoadSeq) return;
    if (setRes.error) throw setRes.error;
    if (colRes.error) throw colRes.error;
    if (docRes.error) throw docRes.error;

    ADV_STATE.settings = setRes.data || {
      fiscal_year: fy,
      school_name: '',
      club_name: '合唱部',
      principal_name: '',
      advisor_name: '',
      advisor_phone: '',
      school_phone: '',
      circulation_members: [],
      lecturer_names: [],
      lecturer_profiles: [],
      default_lecturer_rate: 4500,
      default_concert_rate: 10000,
      parent_assoc_chair: '',
      parent_assoc_bank: {},
      fee_guide_memo: ''
    };
    ADV_STATE.roster = getLinkedAdvisorRoster(fy);
    ADV_STATE.collections = Array.isArray(colRes.data) ? colRes.data : [];
    ADV_STATE.documents = Array.isArray(docRes.data) ? docRes.data : [];
    ADV_STATE.calendarItems = Array.isArray(calRes?.data) ? calRes.data : [];
    ADV_STATE.allOpenAccountingBooks = Array.isArray(allOpenBooksRes?.data) ? allOpenBooksRes.data : [];
    if (typeof db !== 'undefined' && db && !lecReqRes?.error && Array.isArray(lecReqRes?.data)) {
      db.lecturerVisitRequests = lecReqRes.data;
    }

    // 当該年度の全ブックから謝礼関連会計明細（未払い・既計上チェック用）をサーバー側絞り込みで取得
    ADV_STATE.lecturerAccTxs = [];
    ADV_STATE.plannedLecturerTxs = [];
    const books = Array.isArray(booksRes?.data) ? booksRes.data : [];
    const openBooks = books.filter(b => b && !b.is_closed);
    const openBookIdSet = new Set(openBooks.map(b => String(b.id || '')));
    const lecBookIds = [...new Set(books
      .filter(b => b && String(b.book_type || '') === 'student_council_lecturer' && b.id)
      .map(b => String(b.id)))];
    ADV_STATE.accountingBooks = books;
    const bookIds = books.map(b => b?.id).filter(Boolean);
    if (bookIds.length) {
      const catRes = await sb
        .from('accounting_categories')
        .select('id, book_id, type, name')
        .in('book_id', bookIds)
        .then(r => r, () => ({ data: [] }));
      if (!ensureAdvisorAccessForDocs() || seq !== _advLoadSeq) return;
      const shareiIds = [...new Set((catRes?.data || [])
        .filter(c => /謝礼/.test(String(c.name || '')))
        .map(c => String(c.id))
        .filter(Boolean))];
      let txQuery = sb
        .from('accounting_transactions')
        .select('id, book_id, category_id, transaction_date, type, status, entry_kind, amount, summary, counterparty, memo')
        .in('book_id', bookIds)
        .eq('type', 'expense')
        .eq('entry_kind', 'normal');
      const orParts = [];
      if (lecBookIds.length) orParts.push(`book_id.in.(${lecBookIds.join(',')})`);
      if (shareiIds.length) orParts.push(`category_id.in.(${shareiIds.join(',')})`);
      orParts.push('summary.ilike.%謝礼%', 'summary.ilike.%講師%');
      txQuery = txQuery.or(orParts.join(',')).order('transaction_date', { ascending: true }).limit(2000);
      const txRes = await txQuery.then(r => r, () => ({ data: [] }));
      if (!ensureAdvisorAccessForDocs() || seq !== _advLoadSeq) return;
      const lecTxs = Array.isArray(txRes?.data) ? txRes.data : [];
      ADV_STATE.lecturerAccTxs = lecTxs;
      ADV_STATE.plannedLecturerTxs = lecTxs.filter(t => String(t.status || 'confirmed') === 'planned' && openBookIdSet.has(String(t.book_id || '')));
    }
    if (!ADV_STATE.collections.some(c => c.id === ADV_STATE.selectedCollectionId)) {
      ADV_STATE.selectedCollectionId = ADV_STATE.collections[0]?.id || '';
    }
    ADV_STATE.loaded = true;
    applyAdvisorDocPrefillIfAny();
    const docsSnapshot = {
      books: openBooks.slice(),
      plannedLecturerTxs: ADV_STATE.plannedLecturerTxs.slice(),
      collections: ADV_STATE.collections.slice(),
      calendarItems: ADV_STATE.calendarItems.slice(),
      settings: ADV_STATE.settings ? { ...ADV_STATE.settings } : null
    };
    if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
      Promise.resolve().then(() => {
        window.autoSyncAdvisorOpsTasksIfNeeded({
          fiscalYear: fy,
          source: 'advisor_docs_load',
          docsData: docsSnapshot
        }).catch(e => console.warn('[AdvisorAutoSync] advisor_docs_load skipped:', e?.message || e));
      });
    }
  } catch (err) {
    ADV_STATE.error = typeof formatErrorJP === 'function' ? formatErrorJP(err) : String(err?.message || err);
  } finally {
    ADV_STATE.loading = false;
  }
}

function applyAdvisorDocPrefillIfAny() {
  const pf = window.__ADV_DOC_PREFILL__;
  if (!pf) return false;
  delete window.__ADV_DOC_PREFILL__;
  const s = ADV_STATE.settings || {};
  if (pf.jumpFromTask) {
    ADV_STATE.subTab = pf.subTab || 'collections';
    if (pf.colId) ADV_STATE.selectedCollectionId = String(pf.colId);
    if (pf.bookId && ADV_STATE.subTab === 'lecturer') ADV_STATE.lecturerCalBookId = String(pf.bookId);
    if (pf.docId) {
      const doc = (ADV_STATE.documents || []).find(x => String(x.id) === String(pf.docId));
      if (ADV_STATE.subTab === 'parent' && doc) {
        ADV_STATE.parentDocId = doc.id;
        ADV_STATE.parentDocType = doc.doc_type || pf.docType || 'parent_fee';
        ADV_STATE.parentDraft = Object.assign(createDefaultParentDraft(s, ADV_STATE.parentDocType), doc.payload || {});
      } else if (ADV_STATE.subTab === 'lecturer' && doc) {
        ADV_STATE.lecturerDocId = doc.id;
        ADV_STATE.lecturerDraft = Object.assign(
          createDefaultLecturerDraft(s),
          doc.payload || {},
          { linkedTxId: doc.linked_accounting_tx_id || doc.payload?.linkedTxId || null }
        );
      } else if (ADV_STATE.subTab === 'kian') {
        const mode = ((doc?.doc_type || pf.docType) === 'circulation') ? 'circulation' : 'kian';
        ADV_STATE.kianMode = mode;
        if (doc) {
          if (mode === 'kian') {
            ADV_STATE.kianDocId = doc.id;
            ADV_STATE.kianDraft = Object.assign(createDefaultKianDraft(s), doc.payload || {});
          } else {
            ADV_STATE.circDocId = doc.id;
            ADV_STATE.circDraft = Object.assign(createDefaultCircDraft(s), doc.payload || {});
          }
        }
      }
    }
    return true;
  }
  if (pf.subTab === 'lecturer') {
    ADV_STATE.subTab = 'lecturer';
    ADV_STATE.lecturerDocId = '';
    const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const allMembers = typeof db !== 'undefined' && Array.isArray(db?.members) ? db.members : [];
    const lecProfiles = normalizeLecturerProfiles(s, allMembers);
    const cpTrim = String(pf.counterparty || '').trim();
    const matchedLp = findLecturerProfileByName(lecProfiles, cpTrim);
    const normalRate = parseNonNegRate(matchedLp?.normalRate, parseNonNegRate(s.default_lecturer_rate, 4500));
    const concertRate = parseNonNegRate(matchedLp?.concertRate, parseNonNegRate(s.default_concert_rate, 10000));
    const isPlanned = String(pf.status || 'confirmed') === 'planned';
    const raw = String(pf.summary || '');
    const rawSessions = buildLecturerSessionsFromTransactions(
      [{ id: pf.linkedTxId || null, transaction_date: pf.date || todayIso, summary: raw, amount: pf.amount }],
      normalRate,
      concertRate
    );
    const sessions = isPlanned
      ? rawSessions
      : rawSessions.map(sess => {
          const copy = { ...sess };
          delete copy.sourceTxId;
          return copy;
        });
    ADV_STATE.lecturerDraft = {
      title: raw || '特別講師 領収書',
      docDate: pf.date || todayIso,
      dateText: toWarekiDateText(pf.date || todayIso, { blankDay: true }),
      schoolName: s.school_name || '',
      clubName: s.club_name || '合唱部',
      lecturerName: pf.counterparty || '',
      sourceLecturerName: isPlanned ? cpTrim : '',
      sourcePlannedTxIds: (isPlanned && pf.linkedTxId) ? [String(pf.linkedTxId)] : [],
      sourceTxMeta: (isPlanned && pf.linkedTxId) ? buildLecturerSourceTxMeta([{ id: pf.linkedTxId, summary: raw, amount: pf.amount }], sessions) : {},
      sourceSessionLinked: Boolean(isPlanned && pf.linkedTxId),
      purposeLabel: '特別講習交通費として',
      normalRate,
      concertRate,
      travelExtra: 0,
      sessions,
      targetBookId: pf.bookId ? String(pf.bookId) : '',
      linkedTxId: isPlanned ? null : (pf.linkedTxId || null)
    };
    return true;
  }
  if (pf.subTab === 'parent') {
    ADV_STATE.subTab = 'parent';
    ADV_STATE.parentDocId = '';
    ADV_STATE.parentDocType = pf.parentDocType || 'parent_budget';
    const draft = createDefaultParentDraft(s, ADV_STATE.parentDocType);
    if (pf.title) draft.title = String(pf.title);
    if (pf.body) draft.body = String(pf.body);
    if (pf.recipient) draft.recipient = String(pf.recipient);
    if (pf.budgetSnapshot) draft.budgetSnapshot = pf.budgetSnapshot;
    if (pf.feeProposalSnapshot) draft.feeProposalSnapshot = pf.feeProposalSnapshot;
    ADV_STATE.parentDraft = draft;
    return true;
  }
  return false;
}

const ADV_PARENT_FEE_DEFAULT_TITLE = '〇〇のご案内';
const ADV_PARENT_FEE_DEFAULT_BODY = '時下、保護者の皆様におかれましては益々ご清祥のことと存じます。また、日ごろより本校の教育活動に、ご理解とご協力をいただきありがとうございます。\nさて合唱部において、下記のとおり実施することとなりました。ご理解とご協力をお願いいたします。';
const ADV_PARENT_CLUB_FEE_DEFAULT_TITLE_SUFFIX = '保護者会費の追加徴収について';
const ADV_PARENT_CLUB_FEE_DEFAULT_BODY = '時下、保護者の皆様におかれましては益々ご清祥のことと存じます。また、日ごろより本校の教育活動に、ご理解とご協力をいただきありがとうございます。\nさて、本年度保護者総会でご案内いたしました通り、外部講師への依頼等により年度当初の予算内で必要な経費を賄うことが難しくなったため、必要に応じて追加徴収をお願いしたいと考えております。\n保護者の皆様には、何かと出費のかさむ折大変恐縮ではございますが、事情をご賢察のうえ、費用納入へのご理解とご協力を賜りますようお願い申し上げます。';

function createDefaultParentDraft(s = {}, docType = null) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const resolvedType = docType || ADV_STATE.parentDocType || 'parent_fee';
  const clubName = s.club_name || '合唱部';
  const chair = String(s.parent_assoc_chair || '').trim();
  return {
    docDate: todayIso,
    dateText: resolvedType === 'parent_club_fee' ? toWarekiDateText(todayIso, { blankDay: true }) : toWarekiDateText(todayIso),
    dateBlankDay: resolvedType === 'parent_club_fee',
    schoolName: s.school_name || '',
    clubName,
    principalName: s.principal_name || '',
    advisorName: s.advisor_name || '',
    contactPhone: s.school_phone || '',
    senderMode: getDefaultParentSenderMode(resolvedType),
    parentAssocOrg: `${clubName} 保護者会`,
    parentAssocChair: chair,
    recipient: resolvedType === 'parent_club_fee' ? `${clubName} 1,2年次保護者の皆様へ` : `${clubName}保護者の皆様へ`,
    title: resolvedType === 'parent_club_fee' ? `${clubName}${ADV_PARENT_CLUB_FEE_DEFAULT_TITLE_SUFFIX}` : ADV_PARENT_FEE_DEFAULT_TITLE,
    body: resolvedType === 'parent_club_fee' ? ADV_PARENT_CLUB_FEE_DEFAULT_BODY : ADV_PARENT_FEE_DEFAULT_BODY,
    deadlineLine: '〇月〇日(〇)までに、〇,〇〇〇円を、お子様を通じて顧問までお願いいたします。',
    amount: 1000,
    amountBlank: false,
    feeItems: [],
    purpose: '参加費用として',
    receiptDateText: toWarekiDateText(todayIso, { blankDay: true }),
    noteAboveCut: '※原符の押印はこちらで行います。',
    showBreakdown: true,
    breakdownHeading: '追徴金内訳',
    breakdownItems: [
      { title: '特別講師謝礼 〇〇さん 練習〇回・本番〇回', formula: '4,500円×〇回', amount: 0 }
    ],
    memberCountPrefix: '現在活動中の部員数',
    memberCount: 0,
    roundUnit: 100,
    manualPerPerson: 0,
    transferDeadline: '〇月〇日(〇)',
    transferLine: '',
    bank: normalizeParentAssocBank(s.parent_assoc_bank, chair),
    items: [
      { label: '場　所', value: '' },
      { label: '経　路', value: '' },
      { label: '日　程', value: '' }
    ],
    budgetSnapshot: null
  };
}

function applyParentDocTypePreset(draft, nextType, s = {}) {
  if (!draft || typeof draft !== 'object') return;
  const clubName = s.club_name || '合唱部';
  const todayIso = draft.docDate || (typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10));
  const defaultTitles = new Set([
    '',
    ADV_PARENT_FEE_DEFAULT_TITLE,
    `${clubName}${ADV_PARENT_CLUB_FEE_DEFAULT_TITLE_SUFFIX}`,
    '〇〇のご購入・集金について'
  ]);
  const defaultBodies = new Set(['', ADV_PARENT_FEE_DEFAULT_BODY, ADV_PARENT_CLUB_FEE_DEFAULT_BODY]);
  const isUntouchedTitle = defaultTitles.has(String(draft.title || '').trim());
  const isUntouchedBody = defaultBodies.has(String(draft.body || '').trim());
  const defaultRecips = new Set([
    '',
    `${clubName}保護者の皆様へ`,
    `${clubName} 1,2年次保護者の皆様へ`
  ]);
  const isUntouchedRecip = defaultRecips.has(String(draft.recipient || '').trim());

  draft.senderMode = getDefaultParentSenderMode(nextType);
  if (nextType === 'parent_club_fee') {
    if (isUntouchedRecip) draft.recipient = `${clubName} 1,2年次保護者の皆様へ`;
    if (isUntouchedTitle) draft.title = `${clubName}${ADV_PARENT_CLUB_FEE_DEFAULT_TITLE_SUFFIX}`;
    if (isUntouchedBody) draft.body = ADV_PARENT_CLUB_FEE_DEFAULT_BODY;
    if (!draft.dateBlankDay) {
      draft.dateText = toWarekiDateText(todayIso, { blankDay: true });
      draft.dateBlankDay = true;
    }
    draft.bank = normalizeParentAssocBank(draft.bank && (draft.bank.bankName || draft.bank.accountNumber) ? draft.bank : s.parent_assoc_bank, draft.parentAssocChair || s.parent_assoc_chair);
  } else if (nextType === 'parent_fee') {
    if (isUntouchedRecip) draft.recipient = `${clubName}保護者の皆様へ`;
    if (isUntouchedTitle) draft.title = '〇〇のご購入・集金について';
    if (isUntouchedBody) draft.body = ADV_PARENT_FEE_DEFAULT_BODY;
    if (draft.dateBlankDay) {
      draft.dateText = toWarekiDateText(todayIso);
      draft.dateBlankDay = false;
    }
  } else if (nextType === 'parent_notice') {
    if (isUntouchedRecip) draft.recipient = `${clubName}保護者の皆様へ`;
  }
}

function createDefaultLecturerDraft(s = {}) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return {
    title: '特別講師 出勤簿兼領収書',
    docDate: todayIso,
    dateText: toWarekiDateText(todayIso, { blankDay: true }),
    schoolName: s.school_name || '',
    clubName: s.club_name || '合唱部',
    lecturerName: '',
    purposeLabel: '特別講習交通費として',
    normalRate: parseNonNegRate(s.default_lecturer_rate, 4500),
    concertRate: parseNonNegRate(s.default_concert_rate, 10000),
    travelExtra: 0,
    sessions: [{ dateLabel: '', kind: 'normal', subLabel: '' }],
    linkedTxId: null
  };
}

function createDefaultKianDraft(s = {}) {
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return {
    docDate: todayIso,
    kianDateText: toWarekiDateText(todayIso),
    deadlineDate: '',
    deadlineDateText: '',
    docNo: '',
    guide1: '',
    guide2: '',
    department: `${s.school_name || ''} ${s.club_name || '合唱部'}`.trim(),
    drafterName: s.advisor_name || '',
    phone: s.advisor_phone || s.school_phone || '',
    subject: '保護者会費徴収文書',
    target: `${s.club_name || '合唱部'}保護者あてに`,
    actionWord: '配付',
    submitMethod: '',
    attachments: '案１：1,2年生向け文書\n案２：3年生向け文書\n資料１：徴収名簿'
  };
}

function createDefaultCircDraft(s = {}) {
  return {
    title: `${s.club_name || '合唱部'}回覧（　/　 START）`,
    members: Array.isArray(s.circulation_members) && s.circulation_members.length ? [...s.circulation_members] : ['顧問1', '顧問2', '顧問3'],
    message: '【お知らせ】\nご確認・ご意見いただけたらと思います。'
  };
}

function ensureDraftsInitialized() {
  const s = ADV_STATE.settings || {};
  if (!ADV_STATE.parentDraft) ADV_STATE.parentDraft = createDefaultParentDraft(s);
  if (!ADV_STATE.lecturerDraft) ADV_STATE.lecturerDraft = createDefaultLecturerDraft(s);
  if (!ADV_STATE.kianDraft) ADV_STATE.kianDraft = createDefaultKianDraft(s);
  if (!ADV_STATE.circDraft) ADV_STATE.circDraft = createDefaultCircDraft(s);
}

// ----------------------------------------------------------------------------
// 3. モーダル群（顧問基本設定 / 顧問専用名簿 / 新規徴収・名簿作成）
// ----------------------------------------------------------------------------

function openAdvisorOfficeSettingsModal() {
  if (!ensureAdvisorAccessForDocs()) return;
  const s = ADV_STATE.settings || {};
  const circStr = Array.isArray(s.circulation_members) ? s.circulation_members.join(', ') : '';
  const allMembers = typeof db !== 'undefined' && Array.isArray(db?.members) ? db.members : [];
  const staffMembers = allMembers.filter(m => m && (m.role === 'trainer' || m.role === 'accompanist'));
  const lecProfiles = normalizeLecturerProfiles(s, allMembers);
  const prevProfileIds = new Set(lecProfiles.map(x => String(x.profileId || '')).filter(Boolean));
  const defNormal = parseNonNegRate(s.default_lecturer_rate, 4500);
  const defConcert = parseNonNegRate(s.default_concert_rate, 10000);

  const renderLecRow = (lp, idx) => `
    <div class="adv-lp-row grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200" data-idx="${idx}">
      <input type="text" class="adv-lp-name col-span-2 w-full sm:flex-1 sm:min-w-[140px] min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" value="${esc(lp.name || '')}" placeholder="氏名（フルネーム）">
      <input type="text" class="adv-lp-mark w-full sm:w-20 min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" value="${esc(lp.calendarMark || '')}" placeholder="記号(例:☘)">
      <input type="number" min="0" class="adv-lp-nrate w-full sm:w-20 min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right" value="${parseNonNegRate(lp.normalRate, defNormal)}" title="通常単価">
      <input type="number" min="0" class="adv-lp-crate w-full sm:w-20 min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right" value="${parseNonNegRate(lp.concertRate, defConcert)}" title="本番単価">
      <select class="adv-lp-pid col-span-2 w-full sm:w-auto sm:max-w-[200px] min-w-0 min-h-[40px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" title="アプリ会員連携">
        <option value="">アプリ未連携</option>
        ${allMembers.filter(m => m && m.nickname && (m.role === 'trainer' || m.role === 'accompanist' || m.id === lp.profileId)).map(m => `<option value="${esc(m.id)}" ${String(m.id) === String(lp.profileId || '') ? 'selected' : ''}>${esc(m.nickname)}${m.calendar_mark ? ` (${esc(m.calendar_mark)})` : ''}</option>`).join('')}
      </select>
      <button type="button" aria-label="講師行を削除" class="adv-lp-del col-span-2 sm:col-span-1 justify-self-end sm:ml-auto min-w-[44px] min-h-[44px] px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center justify-center">×</button>
      ${lp.profileId && !String(lp.calendarMark || '').trim() ? '<p class="col-span-2 w-full text-[10px] font-bold text-amber-800">⏳ 本人記号未設定（外部講師本人がログイン時に記号を設定すると自動反映されます）</p>' : ''}
    </div>
  `;

  openModal(`
    <form id="adv-set-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">⚙️ 顧問事務 基本設定（${ADV_STATE.selectedYear}年度）</h2>
        <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="text-xs text-slate-500">ここで設定した学校名・校長名・顧問名・講師マスタは、保護者文書・領収書・カレンダー自動検知・会計連携へ反映されます（顧問専用DB保存）。</div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">学校名</label>
          <input id="adv-s-school" type="text" value="${esc(s.school_name || '')}" placeholder="例：神奈川県立〇〇高等学校" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">部活動名</label>
          <input id="adv-s-club" type="text" value="${esc(s.club_name || '合唱部')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">校長氏名</label>
          <input id="adv-s-principal" type="text" value="${esc(s.principal_name || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">主顧問氏名</label>
          <input id="adv-s-advisor" type="text" value="${esc(s.advisor_name || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">学校代表電話（保護者文書問合せ用）</label>
          <input id="adv-s-sphone" type="text" value="${esc(s.school_phone || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">起案者連絡先（起案用紙用）</label>
          <input id="adv-s-aphone" type="text" value="${esc(s.advisor_phone || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">講師デフォルト通常単価（円）</label>
          <input id="adv-s-nrate" type="number" min="0" value="${defNormal}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">講師デフォルト本番単価（円）</label>
          <input id="adv-s-crate" type="number" min="0" value="${defConcert}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">顧問回覧メンバー（カンマ区切り・先頭が「戻り」）</label>
        <input id="adv-s-circ" type="text" value="${esc(circStr)}" placeholder="例：〇〇, △△, □□" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      ${(() => {
        const pb = normalizeParentAssocBank(s.parent_assoc_bank, s.parent_assoc_chair);
        return `
          <div class="p-3 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-2">
            <div class="text-xs font-extrabold text-indigo-950">🏦 保護者会設定（代表氏名・振込先口座）</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">保護者会 代表氏名</label>
                <input id="adv-s-pachair" type="text" value="${esc(s.parent_assoc_chair || '')}" placeholder="例：〇〇 〇〇" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">金融機関名</label>
                <input id="adv-s-bname" type="text" value="${esc(pb.bankName)}" placeholder="例：〇〇銀行" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">銀行コード</label>
                <input id="adv-s-bcode" type="text" value="${esc(pb.bankCode)}" placeholder="例：0000" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">支店名</label>
                <input id="adv-s-brname" type="text" value="${esc(pb.branchName)}" placeholder="例：〇〇支店" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">支店コード</label>
                <input id="adv-s-brcode" type="text" value="${esc(pb.branchCode)}" placeholder="例：000" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">口座種別</label>
                <select id="adv-s-btype" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                  ${['普通預金', '当座預金', 'ゆうちょ銀行（総合）'].map(t => `<option value="${esc(t)}" ${pb.accountType === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">口座番号</label>
                <input id="adv-s-bnum" type="text" value="${esc(pb.accountNumber)}" placeholder="例：0000000" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">口座名義（1行目）</label>
                <input id="adv-s-bholder" type="text" value="${esc(pb.accountHolder)}" placeholder="例：〇〇高等学校合唱部学校活動費" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-slate-700 mb-0.5">口座名義（2行目・代表表記、任意）</label>
                <input id="adv-s-bholder-rep" type="text" value="${esc(String(s.parent_assoc_bank?.accountHolderRep || ''))}" placeholder="空欄時は「代表　〇〇」を自動付与" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
            </div>
          </div>
        `;
      })()}

      <div class="space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <label class="text-xs font-extrabold text-slate-700">🎓 特別講師マスタ（氏名・カレンダー記号・通常/本番単価・アプリ連携）</label>
          <div class="flex items-center gap-1.5">
            ${staffMembers.length ? '<button type="button" id="adv-lp-import-staff" class="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-extrabold">👥 登録スタッフ取込</button>' : ''}
            <button type="button" id="adv-lp-add" class="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">＋ 講師を追加</button>
          </div>
        </div>
        <div id="adv-lp-list" class="space-y-1.5">
          ${(lecProfiles.length ? lecProfiles : [{ name: '', calendarMark: '', profileId: '', normalRate: defNormal, concertRate: defConcert }]).map(renderLecRow).join('')}
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">保護者会費・口座運用メモ（顧問引き継ぎ用）</label>
        <textarea id="adv-s-memo" rows="4" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(s.fee_guide_memo || '')}</textarea>
      </div>

      <p class="text-[11px] text-slate-600 bg-indigo-50/70 border border-indigo-200 rounded-xl px-2.5 py-1.5">※アプリ登録部員（期生・組・番号）から自動作成されます。組・番号の更新は各部員のプロフィールまたは部員名簿管理から行えます。</p>
      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="adv-set-save" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">保存する</button>
      </div>
    </form>
  `, root => {
    const listEl = root.querySelector('#adv-lp-list');
    const bindRowDel = () => {
      listEl?.querySelectorAll('.adv-lp-del').forEach(btn => {
        btn.onclick = async () => {
          const rowEl = btn.closest('.adv-lp-row');
          if (!rowEl) return;
          const nm = String(rowEl.querySelector('.adv-lp-name')?.value || '').trim();
          if (nm) {
            const ok = await openConfirmDialog({
              title: '講師行を削除',
              message: `「${nm}」を講師マスタから削除しますか？`,
              confirmLabel: '削除する',
              tone: 'danger'
            });
            if (!ok) return;
          }
          rowEl.remove();
        };
      });
    };
    bindRowDel();

    root.querySelector('#adv-lp-add')?.addEventListener('click', () => {
      if (!listEl) return;
      const curN = parseNonNegRate(root.querySelector('#adv-s-nrate')?.value, defNormal);
      const curC = parseNonNegRate(root.querySelector('#adv-s-crate')?.value, defConcert);
      listEl.insertAdjacentHTML('beforeend', renderLecRow({ name: '', calendarMark: '', profileId: '', normalRate: curN, concertRate: curC }, Date.now()));
      bindRowDel();
    });

    root.querySelector('#adv-lp-import-staff')?.addEventListener('click', () => {
      if (!listEl) return;
      const existingNames = new Set([...listEl.querySelectorAll('.adv-lp-name')].map(el => el.value.trim()).filter(Boolean));
      const existingPids = new Set([...listEl.querySelectorAll('.adv-lp-pid')].map(el => el.value.trim()).filter(Boolean));
      let added = 0;
      for (const m of staffMembers) {
        const nick = String(m.nickname || '').trim();
        if (!nick || existingNames.has(nick) || existingPids.has(String(m.id))) continue;
        listEl.insertAdjacentHTML('beforeend', renderLecRow({
          name: nick,
          calendarMark: String(m.calendar_mark || '').trim(),
          profileId: String(m.id),
          normalRate: defNormal,
          concertRate: defConcert
        }, Date.now() + added));
        added += 1;
      }
      bindRowDel();
      showToast(added ? `登録スタッフ ${added}名を追加しました` : '未登録のトレーナー・伴奏者は見つかりませんでした', added ? 'success' : 'info');
    });

    root.querySelector('#adv-set-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = root.querySelector('#adv-set-save');
      if (btn) btn.disabled = true;
      try {
        const circ = String(root.querySelector('#adv-s-circ')?.value || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean);
        const baseN = parseNonNegRate(root.querySelector('#adv-s-nrate')?.value, 4500);
        const baseC = parseNonNegRate(root.querySelector('#adv-s-crate')?.value, 10000);
        const parsedProfiles = [];
        const seenNames = new Set();
        let missingManualMarkName = '';
        listEl?.querySelectorAll('.adv-lp-row').forEach(row => {
          const name = String(row.querySelector('.adv-lp-name')?.value || '').trim();
          if (!name || seenNames.has(name)) return;
          const calendarMark = String(row.querySelector('.adv-lp-mark')?.value || '').trim();
          const profileId = String(row.querySelector('.adv-lp-pid')?.value || '').trim() || null;
          if (!profileId && !calendarMark && !missingManualMarkName) {
            missingManualMarkName = name;
          }
          seenNames.add(name);
          parsedProfiles.push({
            name,
            calendarMark,
            profileId,
            normalRate: parseNonNegRate(row.querySelector('.adv-lp-nrate')?.value, baseN),
            concertRate: parseNonNegRate(row.querySelector('.adv-lp-crate')?.value, baseC)
          });
        });
        if (missingManualMarkName) {
          showToast(`「${missingManualMarkName}」のカレンダー記号を入力するか、本人のアプリアカウントと連携してください`, 'warn');
          if (btn) btn.disabled = false;
          return;
        }
        const payload = {
          fiscal_year: ADV_STATE.selectedYear,
          school_name: String(root.querySelector('#adv-s-school')?.value || '').trim(),
          club_name: String(root.querySelector('#adv-s-club')?.value || '合唱部').trim() || '合唱部',
          principal_name: String(root.querySelector('#adv-s-principal')?.value || '').trim(),
          advisor_name: String(root.querySelector('#adv-s-advisor')?.value || '').trim(),
          school_phone: String(root.querySelector('#adv-s-sphone')?.value || '').trim(),
          advisor_phone: String(root.querySelector('#adv-s-aphone')?.value || '').trim(),
          default_lecturer_rate: baseN,
          default_concert_rate: baseC,
          circulation_members: circ,
          lecturer_names: parsedProfiles.map(x => x.name),
          lecturer_profiles: parsedProfiles,
          parent_assoc_chair: String(root.querySelector('#adv-s-pachair')?.value || '').trim(),
          parent_assoc_bank: {
            bankName: String(root.querySelector('#adv-s-bname')?.value || '').trim(),
            bankCode: String(root.querySelector('#adv-s-bcode')?.value || '').trim(),
            branchName: String(root.querySelector('#adv-s-brname')?.value || '').trim(),
            branchCode: String(root.querySelector('#adv-s-brcode')?.value || '').trim(),
            accountType: String(root.querySelector('#adv-s-btype')?.value || '普通預金').trim() || '普通預金',
            accountNumber: String(root.querySelector('#adv-s-bnum')?.value || '').trim(),
            accountHolder: String(root.querySelector('#adv-s-bholder')?.value || '').trim(),
            accountHolderRep: String(root.querySelector('#adv-s-bholder-rep')?.value || '').trim()
          },
          fee_guide_memo: String(root.querySelector('#adv-s-memo')?.value || '').trim() || null
        };
        const { error } = await sb.from('advisor_office_settings').upsert(payload, { onConflict: 'fiscal_year' });
        if (error) throw error;

        // 連携済みプロフィールの calendar_mark を双方向同期（変更・削除・紐づけ解除を反映し再復活を防ぐ）
        const memberByIdNow = new Map(allMembers.filter(m => m && m.id).map(m => [String(m.id), m]));
        const nextProfileIds = new Set();
        const syncErrs = [];
        const nowIso = new Date().toISOString();
        for (const lp of parsedProfiles) {
          if (!lp.profileId) continue;
          const pid = String(lp.profileId);
          nextProfileIds.add(pid);
          const m = memberByIdNow.get(pid);
          const nextMark = lp.calendarMark || null;
          const curMark = String(m?.calendar_mark || '').trim() || null;
          if (curMark !== nextMark) {
            const pRes = await sb.from('profiles').update({ calendar_mark: nextMark, updated_at: nowIso }).eq('id', pid).select('id');
            if (pRes.error) syncErrs.push(pRes.error.message);
            else if (!Array.isArray(pRes.data) || pRes.data.length === 0) syncErrs.push('対象メンバーが見つからないか更新権限がありません');
            else if (m) m.calendar_mark = nextMark;
          }
        }
        for (const oldPid of prevProfileIds) {
          if (nextProfileIds.has(oldPid)) continue;
          const m = memberByIdNow.get(oldPid);
          if (String(m?.calendar_mark || '').trim()) {
            const pRes = await sb.from('profiles').update({ calendar_mark: null, updated_at: nowIso }).eq('id', oldPid).select('id');
            if (pRes.error) syncErrs.push(pRes.error.message);
            else if (!Array.isArray(pRes.data) || pRes.data.length === 0) syncErrs.push('対象メンバーが見つからないか更新権限がありません');
            else if (m) m.calendar_mark = null;
          }
        }

        // ドラフトを全破棄せず、設定由来フィールドのみ既存ドラフトへマージ更新する（保存済みDocIdとの不整合防止）
        const nextSchool = String(payload.school_name || '').trim();
        const nextClub = String(payload.club_name || '合唱部').trim();
        const nextPrincipal = String(payload.principal_name || '').trim();
        const nextAdvisor = String(payload.advisor_name || '').trim();
        if (ADV_STATE.parentDraft) {
          ADV_STATE.parentDraft.schoolName = nextSchool;
          ADV_STATE.parentDraft.clubName = nextClub;
          ADV_STATE.parentDraft.principalName = nextPrincipal;
          ADV_STATE.parentDraft.advisorName = nextAdvisor;
          ADV_STATE.parentDraft.contactPhone = payload.school_phone || ADV_STATE.parentDraft.contactPhone || '';
          ADV_STATE.parentDraft.parentAssocChair = payload.parent_assoc_chair || '';
          ADV_STATE.parentDraft.bank = normalizeParentAssocBank(payload.parent_assoc_bank, payload.parent_assoc_chair);
        }
        if (ADV_STATE.kianDraft) {
          ADV_STATE.kianDraft.schoolName = nextSchool;
          ADV_STATE.kianDraft.advisorName = nextAdvisor;
        }
        if (ADV_STATE.assemblyDraft) {
          ADV_STATE.assemblyDraft.schoolName = nextSchool;
          ADV_STATE.assemblyDraft.clubName = nextClub;
        }
        closeModal(true);
        await loadAdvisorDocsData(true);
        if (ui.tab === 'advisorDocs') renderView();
        if (syncErrs.length) {
          showToast(`基本設定は保存しましたが、一部カレンダー記号の同期に失敗しました：${syncErrs[0]}`, 'warn');
        } else {
          showToast('顧問事務の基本設定を保存しました', 'success');
        }
      } catch (err) {
        if (btn) btn.disabled = false;
        showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });
  }, { wide: true });
}

async function insertLecturerPlannedAccountingTx({ fiscalYear, date, lecturerName, kind = 'normal', amount, memo = '', bookId = '', skipReload = false }) {
  if (!ensureAdvisorAccessForDocs() || !sb) throw new Error('顧問権限が必要です');
  const fy = Number(fiscalYear) || ADV_STATE.selectedYear || getDefaultAdvisorFiscalYear();
  const md = formatShortMDFromIso(date);
  const kindSuffix = kind === 'concert' ? '（本番）' : (kind === 'custom' ? '（特別金額）' : '');
  const summary = `特別講師 謝礼 ${lecturerName} ${md}${kindSuffix}`.trim();

  if (typeof window.quickInsertAccountingFromAdvisorDocs === 'function') {
    return window.quickInsertAccountingFromAdvisorDocs({
      fiscalYear: fy,
      bookId: bookId || undefined,
      type: 'expense',
      status: 'planned',
      categoryHint: '謝礼',
      date,
      amount,
      summary,
      counterparty: lecturerName,
      memo,
      skipReload
    });
  }

  // 会計モジュール未読込時でも直接未払い予定を安全にINSERT
  const { data: books, error: bErr } = await sb.from('accounting_books').select('id, fiscal_year, book_type, name, is_closed').eq('fiscal_year', fy).order('sort_order', { ascending: true });
  if (bErr) throw bErr;
  const openBooks = (books || []).filter(b => !b.is_closed);
  const book = (bookId ? openBooks.find(b => b.id === bookId) : null) || openBooks.find(b => b.book_type === 'parents') || openBooks[0];
  if (!book) throw new Error(`${fy}年度の未締め会計ブックが見つかりません`);
  const { data: cats, error: cErr } = await sb.from('accounting_categories').select('id, type, name, is_archived').eq('book_id', book.id).eq('type', 'expense');
  if (cErr) throw cErr;
  const activeCats = (cats || []).filter(c => !c.is_archived);
  const cat = activeCats.find(c => /謝礼/.test(String(c.name || ''))) || activeCats[0];
  if (!cat) throw new Error('記帳先の謝礼科目が見つかりません');
  const { data: tx, error: tErr } = await sb.from('accounting_transactions').insert({
    book_id: book.id,
    category_id: cat.id,
    transaction_date: date,
    voucher_no: null,
    type: 'expense',
    status: 'planned',
    entry_kind: 'normal',
    amount: Math.max(0, Math.round(Number(amount) || 0)),
    summary,
    counterparty: lecturerName || null,
    payment_method: 'cash',
    reimbursement_status: 'none',
    memo: String(memo || '').trim() || null
  }).select().single();
  if (tErr) throw tErr;
  return { book, tx };
}

async function enqueueLecturerVisitToCalendar({ date, lecturerName, calendarMark = '', startTime = '', endTime = '', kind = 'normal', memo = '' }) {
  if (!(typeof isAdvisor === 'function' && isAdvisor())) throw new Error('顧問権限が必要です');
  if (!sb || !date) return { queued: false, reason: 'no_client' };
  const labelPrefix = calendarMark ? `${calendarMark} ` : '';
  const suffix = kind === 'concert' ? '（本番）' : '';
  const title = `${labelPrefix}${lecturerName}${suffix}`.trim();
  const isAllDay = !(startTime && endTime);
  const uidKey = `${date}_${Date.now().toString(36)}`;
  const actorName = (typeof profile !== 'undefined' && profile?.nickname) ? String(profile.nickname).trim() : 'ChoirLog';
  const nowIso = new Date().toISOString();
  const cleanMemo = String(memo || '').trim();
  const calDesc = cleanMemo ? `[ChoirLog 講師来校] ${cleanMemo}` : '[ChoirLog 講師来校] ChoirLog 顧問事務より講師来校登録';
  try {
    const { error } = await sb.from('calendar_outbox').insert({
      id: `lecturer::${uidKey}`,
      entity_kind: 'lecturer',
      entity_id: uidKey,
      action: 'upsert',
      target_date: date,
      title,
      description: calDesc,
      location: '',
      is_all_day: isAllDay,
      start_time: isAllDay ? '' : startTime,
      end_time: isAllDay ? '' : endTime,
      gcal_event_id: '',
      status: 'pending',
      error_message: '',
      updated_by: actorName,
      updated_at: nowIso
    });
    if (error) return { queued: false, reason: error.message };
    return { queued: true };
  } catch (err) {
    return { queued: false, reason: String(err?.message || err) };
  }
}

function openQuickLecturerVisitModal(s) {
  if (!ensureAdvisorAccessForDocs()) return;
  const allMembers = typeof db !== 'undefined' && Array.isArray(db?.members) ? db.members : [];
  const profiles = normalizeLecturerProfiles(s, allMembers);
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const first = profiles[0] || { name: '', calendarMark: '', normalRate: parseNonNegRate(s?.default_lecturer_rate, 4500), concertRate: parseNonNegRate(s?.default_concert_rate, 10000) };
  const walletBooks = getLecturerWalletBookOptions(ADV_STATE.accountingBooks);

  openModal(`
    <form id="adv-qv-form" class="flex flex-col min-h-0 flex-1 overflow-hidden">
      <div class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <h2 class="text-sm font-extrabold text-slate-900">📅 講師来校をサッと登録（未払い蓄積＆カレンダー連携）</h2>
        <button type="button" data-close-modal="1" class="w-9 h-9 rounded-full bg-slate-100 font-bold shrink-0">×</button>
      </div>

      <div class="modal-fixed-body py-3 space-y-3 pr-0.5">
      ${profiles.length ? `
        <div class="flex flex-wrap items-center gap-1.5">
          ${profiles.map((lp, idx) => `
            <button type="button" class="adv-qv-chip px-2.5 py-1 rounded-full border text-xs font-bold ${idx === 0 ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200'}" data-idx="${idx}">
              ${lp.calendarMark ? `${esc(lp.calendarMark)} ` : ''}${esc(lp.name)}
            </button>
          `).join('')}
        </div>
      ` : ''}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div class="sm:col-span-2 min-w-0">
          <label class="block text-xs font-extrabold text-slate-700 mb-1">会計ルート（支払元のお財布・ブック）</label>
          <select id="adv-qv-book" class="w-full min-w-0 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-xs font-bold">
            ${walletBooks.length
              ? walletBooks.map(b => `<option value="${esc(b.id)}">[${esc(getLecturerBookTypeShortLabel(b.book_type))}] ${esc(b.name)}</option>`).join('')
              : '<option value="">（未締めブックがありません）</option>'}
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">講師氏名</label>
          <input id="adv-qv-name" type="text" required value="${esc(first.name)}" placeholder="フルネーム" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">来校日</label>
          <input id="adv-qv-date" type="date" required value="${todayIso}" class="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <p id="adv-qv-fy-preview" class="mt-1 text-[11px] font-bold text-indigo-800"></p>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">区分</label>
          <select id="adv-qv-kind" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="normal">通常指導（¥${advFmtYen(first.normalRate)}）</option>
            <option value="concert">本番・伴奏（¥${advFmtYen(first.concertRate)}）</option>
            <option value="custom">特別金額（手動入力）</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">予定謝礼額（円）</label>
          <input id="adv-qv-amt" type="number" min="0" required value="${parseNonNegRate(first.normalRate, 4500)}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">開始時刻（任意・空欄で終日）</label>
          <input id="adv-qv-start" type="time" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">終了時刻（任意）</label>
          <input id="adv-qv-end" type="time" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">メモ（任意）</label>
        <input id="adv-qv-memo" type="text" placeholder="例：短縮指導 / 定期演奏会合わせ" class="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
      </div>

      <label class="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900 cursor-pointer">
        <input id="adv-qv-push-cal" type="checkbox" checked class="w-4 h-4">
        <span>📅 Googleカレンダー連携キューにも登録する（次回同期でカレンダーへ自動反映）</span>
      </label>
      </div>

      <div class="shrink-0 flex justify-end gap-2 pt-2.5 border-t border-slate-200 bg-white">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="adv-qv-save" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">登録する（未払いへ蓄積）</button>
      </div>
    </form>
  `, root => {
    let selectedLp = first;
    const nameEl = root.querySelector('#adv-qv-name');
    const kindEl = root.querySelector('#adv-qv-kind');
    const amtEl = root.querySelector('#adv-qv-amt');

    const syncAmount = () => {
      const k = kindEl?.value || 'normal';
      if (k === 'normal' && amtEl) amtEl.value = String(parseNonNegRate(selectedLp?.normalRate, 4500));
      else if (k === 'concert' && amtEl) amtEl.value = String(parseNonNegRate(selectedLp?.concertRate, 10000));
    };
    kindEl?.addEventListener('change', syncAmount);

    const qvDateEl = root.querySelector('#adv-qv-date');
    const qvFyPreviewEl = root.querySelector('#adv-qv-fy-preview');
    const syncQvFyPreview = () => {
      if (!qvFyPreviewEl) return;
      const val = String(qvDateEl?.value || '').trim();
      const targetFy = typeof getFiscalYearFromISO === 'function' ? (getFiscalYearFromISO(val) || ADV_STATE.selectedYear) : ADV_STATE.selectedYear;
      qvFyPreviewEl.textContent = val ? `登録先：${targetFy}年度ブック` : '';
    };
    qvDateEl?.addEventListener('change', syncQvFyPreview);
    syncQvFyPreview();

    root.querySelectorAll('.adv-qv-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        selectedLp = profiles[idx] || first;
        if (nameEl) nameEl.value = selectedLp.name || '';
        if (kindEl) {
          kindEl.options[0].textContent = `通常指導（¥${advFmtYen(selectedLp.normalRate)}）`;
          kindEl.options[1].textContent = `本番・伴奏（¥${advFmtYen(selectedLp.concertRate)}）`;
        }
        syncAmount();
        root.querySelectorAll('.adv-qv-chip').forEach(b => {
          const active = parseInt(b.dataset.idx, 10) === idx;
          b.className = `adv-qv-chip px-2.5 py-1 rounded-full border text-xs font-bold ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200'}`;
        });
      });
    });

    root.querySelector('#adv-qv-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const saveBtn = root.querySelector('#adv-qv-save');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const lecturerName = String(nameEl?.value || '').trim();
        const date = String(root.querySelector('#adv-qv-date')?.value || '').trim();
        const kind = String(kindEl?.value || 'normal');
        const amount = Math.max(0, parseInt(amtEl?.value || '0', 10) || 0);
        const startTime = String(root.querySelector('#adv-qv-start')?.value || '').trim();
        const endTime = String(root.querySelector('#adv-qv-end')?.value || '').trim();
        const memo = String(root.querySelector('#adv-qv-memo')?.value || '').trim();
        const pushCal = Boolean(root.querySelector('#adv-qv-push-cal')?.checked);
        if (!lecturerName || !date) { showToast('講師氏名と来校日を入力してください', 'warn'); if (saveBtn) saveBtn.disabled = false; return; }
        if ((startTime && !endTime) || (!startTime && endTime)) {
          showToast('開始時刻と終了時刻は両方入力してください（終日の場合は両方空欄）', 'warn');
          if (saveBtn) saveBtn.disabled = false;
          return;
        }
        if (startTime && endTime && endTime <= startTime) {
          showToast('終了時刻は開始時刻より後の時刻を入力してください', 'warn');
          if (saveBtn) saveBtn.disabled = false;
          return;
        }

        const matchedLp = findLecturerProfileByName(profiles, lecturerName);
        const fy = typeof getFiscalYearFromISO === 'function' ? (getFiscalYearFromISO(date) || ADV_STATE.selectedYear) : ADV_STATE.selectedYear;
        const selectedBookId = fy === ADV_STATE.selectedYear ? String(root.querySelector('#adv-qv-book')?.value || '').trim() : '';
        await insertLecturerPlannedAccountingTx({ fiscalYear: fy, date, lecturerName, kind, amount, memo, bookId: selectedBookId });
        if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
          await window.autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: fy, force: true, source: 'lecturer_quick_visit' }).catch(() => {});
        }

        let calMsg = '';
        if (pushCal) {
          const calRes = await enqueueLecturerVisitToCalendar({
            date,
            lecturerName,
            calendarMark: matchedLp?.calendarMark || '',
            startTime,
            endTime,
            kind,
            memo
          });
          calMsg = calRes.queued ? ' ＋ カレンダー登録キュー済' : '（※カレンダーキュー登録は未連携のためスキップ）';
        }
        const switchedFy = fy !== ADV_STATE.selectedYear;
        if (switchedFy) ADV_STATE.selectedYear = fy;
        closeModal(true);
        await loadAdvisorDocsData(true);
        if (ui.tab === 'advisorDocs') renderView();
        showToast(`未払い予定へ蓄積しました（${lecturerName} ¥${advFmtYen(amount)}${switchedFy ? ` / ${fy}年度へ切替済` : ''}）${calMsg}`, 'success');
      } catch (err) {
        if (saveBtn) saveBtn.disabled = false;
        showToast(`登録失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });
  }, { fixedLayout: true });
}

function openNewCollectionModal() {
  if (!ensureAdvisorAccessForDocs()) return;
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  openModal(`
    <form id="adv-col-new-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">➕ 新しい徴収・名簿シートを作成</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div>
        <label class="block text-xs font-extrabold text-slate-700 mb-1">シート名 *</label>
        <input id="adv-cn-title" type="text" required placeholder="例：06徴収_演奏会チケット / 20261103公欠届" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">種別</label>
          <select id="adv-cn-kind" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="collection">💰 集金・徴収チェック</option>
            <option value="conference">👪 保護者懇談会（出席/見学/委任状）</option>
            <option value="official_absence">📄 公欠届名簿</option>
            <option value="event_list">🎤 大会参加・パート名簿</option>
            <option value="distribution">✉️ 文書配布チェック</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">単価（集金時・円）</label>
          <input id="adv-cn-unit" type="number" min="0" value="0" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">対象メンバー</label>
          <select id="adv-cn-scope" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="active_members">現役部員（全員）</option>
            <option value="all_with_helpers">部員＋助っ人全員</option>
            <option value="grade1">1年生のみ</option>
            <option value="grade12">1・2年生のみ</option>
            <option value="grade3">3年生のみ</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-extrabold text-slate-700 mb-1">日付</label>
          <input id="adv-cn-date" type="date" value="${esc(todayIso)}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>
      <p class="text-[11px] text-slate-600 bg-indigo-50/70 border border-indigo-200 rounded-xl px-2.5 py-1.5">※アプリ登録部員（期生・組・番号）から自動作成されます。組・番号の更新は各部員のプロフィールまたは部員名簿管理から行えます。</p>
      <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button type="button" data-close-modal="1" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
        <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">作成する</button>
      </div>
    </form>
  `, root => {
    root.querySelector('#adv-col-new-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const subBtn = e.currentTarget.querySelector('button[type="submit"]');
      if (subBtn?.disabled) return;
      const title = String(root.querySelector('#adv-cn-title')?.value || '').trim();
      if (!title) return;
      if (subBtn) subBtn.disabled = true;
      const kind = root.querySelector('#adv-cn-kind')?.value || 'collection';
      const unit_amount = Math.max(0, parseInt(root.querySelector('#adv-cn-unit')?.value || '0', 10) || 0);
      const scope = root.querySelector('#adv-cn-scope')?.value || 'active_members';
      const event_date = root.querySelector('#adv-cn-date')?.value || null;
      const roster = getLinkedAdvisorRoster(ADV_STATE.selectedYear).filter(m => {
        if (scope === 'active_members') return m.member_group === 'member' && m.is_active !== false;
        if (scope === 'all_with_helpers') return (m.member_group === 'member' || m.member_group === 'helper') && m.is_active !== false;
        if (scope === 'grade1') return m.member_group === 'member' && m.is_active !== false && Number(m.grade) === 1;
        if (scope === 'grade12') return m.member_group === 'member' && m.is_active !== false && (Number(m.grade) === 1 || Number(m.grade) === 2);
        if (scope === 'grade3') return m.member_group === 'member' && m.is_active !== false && Number(m.grade) === 3;
        return true;
      });
      const columns_config = kind === 'collection'
        ? [{ key: 'distributed', label: '文書配布', type: 'bool' }, { key: 'paid', label: '集金済', type: 'bool' }, { key: 'receipt', label: '領収書', type: 'bool' }, { key: 'delivered', label: '受取済', type: 'bool' }]
        : (kind === 'conference'
          ? [{ key: 'attend', label: '出席票', type: 'bool' }, { key: 'visit', label: '部活見学', type: 'bool' }, { key: 'proxy', label: '委任状', type: 'bool' }]
          : (kind === 'event_list'
            ? [{ key: 'part', label: 'パート', type: 'text' }]
            : (kind === 'distribution'
              ? [{ key: 'distributed', label: '配布済', type: 'bool' }]
              : [])));
      const entries = roster.map(m => ({
        roster_id: m.id,
        grade: m.grade,
        class_no: m.class_no,
        seat_no: m.seat_no,
        full_name: m.full_name,
        part: m.part || '',
        distributed: false,
        paid: false,
        receipt: false,
        delivered: false,
        attend: false,
        visit: false,
        proxy: false,
        note: ''
      }));
      try {
        const { data, error } = await sb.from('advisor_collections').insert({
          fiscal_year: ADV_STATE.selectedYear,
          title,
          kind,
          event_date,
          unit_amount,
          columns_config,
          entries
        }).select().single();
        if (error) throw error;
        ADV_STATE.selectedCollectionId = data.id;
        if (data?.id && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: ADV_STATE.selectedYear,
            itemKey: `adv_col:${data.id}`,
            title: `[徴収管理] ${title}（回収＆会計記帳）`,
            dueDate: event_date || '',
            phase: 'collection',
            phaseLabel: '💰 徴収管理'
          }).catch(() => {});
        }
        closeModal(true);
        await loadAdvisorDocsData(true);
        if (ui.tab === 'advisorDocs') renderView();
        showToast('シートを作成しました', 'success');
      } catch (err) {
        if (subBtn && subBtn.isConnected) subBtn.disabled = false;
        showToast(`作成失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 4. メイン画面レンダラー ＆ イベントバインド
// ----------------------------------------------------------------------------

function renderAdvisorDocsView() {
  if (!ensureAdvisorAccessForDocs()) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">顧問アカウント専用画面です。</div>';
  }
  if (!ADV_STATE.loaded && !ADV_STATE.error) {
    return `
      <div role="status" aria-live="polite" class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
        <div class="text-sm font-extrabold text-slate-700"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>🔒 顧問事務データを読み込んでいます…</div>
        <div class="text-xs text-slate-500">顧問専用RLSで保護されたデータを取得しています</div>
      </div>
    `;
  }
  if (ADV_STATE.error) {
    return `
      <div class="p-5 rounded-3xl bg-rose-50 border border-rose-200 space-y-2">
        <div class="text-sm font-extrabold text-rose-800">⚠️ データの取得に失敗しました</div>
        <div class="text-xs text-rose-700">${esc(ADV_STATE.error)}</div>
        <div class="text-xs text-slate-600">Supabase SQL Editor で <code>supabase/migrations/20261230060000_v20_122_advisor_office_and_accounting.sql</code> が適用済みかご確認ください。</div>
        <button type="button" id="adv-retry-btn" class="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold">再試行</button>
      </div>
    `;
  }

  ensureDraftsInitialized();
  const s = ADV_STATE.settings || {};
  const fy = Number(ADV_STATE.selectedYear) || getDefaultAdvisorFiscalYear();
  const curFy = getDefaultAdvisorFiscalYear();
  const existingDataFys = [
    ...(ADV_STATE.collections || []).map(x => Number(x?.fiscal_year)),
    ...(ADV_STATE.documents || []).map(x => Number(x?.fiscal_year))
  ].filter(n => Number.isFinite(n) && n > 2000);
  const years = [...new Set([fy, curFy + 1, curFy, curFy - 1, curFy - 2, ...existingDataFys])].sort((a, b) => b - a);

  return `
    <div class="space-y-3">
      <!-- ヘッダー -->
      <section class="p-3.5 rounded-3xl bg-gradient-to-br from-navy-900 to-slate-900 text-white shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h2 class="text-base font-extrabold">🔒 顧問事務・文書作成</h2>
            <select id="adv-year-sel" class="px-2.5 py-1 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-extrabold border border-slate-500">
              ${years.map(y => `<option value="${y}" class="text-slate-900" ${y === fy ? 'selected' : ''}>${y}年度</option>`).join('')}
            </select>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="adv-settings-btn" class="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold">⚙️ 基本設定</button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          ${[
            { id: 'collections', label: `📋 徴収・出欠シート (${ADV_STATE.collections.length})` },
            { id: 'parent', label: '✉️ 保護者文書生成' },
            { id: 'assembly', label: '📑 保護者総会資料' },
            { id: 'lecturer', label: `🎓 講師出勤簿・領収書${(() => { const pc = (typeof db !== 'undefined' && Array.isArray(db?.lecturerVisitRequests) ? db.lecturerVisitRequests : []).filter(r => r && r.status === 'pending').length; return pc ? ` (申請${pc})` : ''; })()}` },
            { id: 'kian', label: '🏛️ 起案・回覧表' }
          ].map(t => `
            <button type="button" data-adv-sub="${t.id}"
              class="adv-sub-tab px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition ${ADV_STATE.subTab === t.id ? 'bg-white text-navy-900 shadow-sm' : 'bg-white/10 text-slate-100 hover:bg-white/20'}">
              ${t.label}
            </button>
          `).join('')}
        </div>
      </section>

      ${ADV_STATE.subTab === 'collections' ? renderCollectionsSubTab() : ''}
      ${ADV_STATE.subTab === 'parent' ? renderParentDocsSubTab(s) : ''}
      ${ADV_STATE.subTab === 'assembly' && typeof renderParentAssemblySubTab === 'function' ? renderParentAssemblySubTab(s) : ''}
      ${ADV_STATE.subTab === 'lecturer' ? renderLecturerSubTab(s) : ''}
      ${ADV_STATE.subTab === 'kian' ? renderKianSubTab(s) : ''}
    </div>
  `;
}

function renderCollectionsSubTab() {
  const cols = ADV_STATE.collections || [];
  const cur = cols.find(c => c.id === ADV_STATE.selectedCollectionId) || cols[0] || null;
  const stats = cur ? computeCollectionStats(cur) : null;
  const columns = cur && Array.isArray(cur.columns_config) ? cur.columns_config : [];
  const entries = cur && Array.isArray(cur.entries) ? cur.entries : [];

  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
          <select id="adv-col-sel" class="w-full sm:flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold">
            ${cols.length === 0 ? '<option value="">（シートがありません）</option>' : cols.map(c => `<option value="${esc(c.id)}" ${cur && c.id === cur.id ? 'selected' : ''}>[${esc(ADV_DOC_KINDS[c.kind] || c.kind)}] ${esc(c.title)}</option>`).join('')}
          </select>
        </div>
        <button type="button" id="adv-col-new-btn" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">＋ 新規シート</button>
      </div>

      ${!cur ? `<div class="p-6 text-center space-y-2.5">
        <p class="text-xs font-extrabold text-slate-700">まだ徴収・出欠シートがありません</p>
        <p class="text-[11px] text-slate-500">アプリ登録部員（期生・組・番号）と自動連携して、「＋ 新規シート」から集金・懇談会・公欠届のシートを作成できます。</p>
      </div>` : `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5 text-xs">
            <div class="font-extrabold text-slate-900">${esc(cur.title)} <span class="font-bold text-slate-500">（対象 ${stats.targetCount} 名${cur.unit_amount ? ` ／ 単価 ¥${advFmtYen(cur.unit_amount)}` : ''}）</span>${cur.linked_accounting_tx_id ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">会計記帳済</span>' : ''}</div>
            <div id="adv-col-stats-summary">
            ${cur.kind === 'collection' ? `
              <div class="text-emerald-700 font-extrabold">
                集金済 ${stats.paidCount} / ${stats.targetCount} 名（回収済 ¥${advFmtYen(stats.collectedTotal)} ／ 未納 ${stats.unpaidCount} 名）
              </div>
            ` : (cur.kind === 'conference' ? `
              <div class="text-indigo-700 font-extrabold">出席票 ${stats.attendedCount} 名 ／ 委任状 ${stats.proxyCount} 名</div>
            ` : '')}
            </div>
            ${cur.note ? `<div class="text-slate-500">${esc(cur.note)}</div>` : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${cur.kind === 'collection' ? `
              <button type="button" id="adv-col-to-acc-btn" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">💰 回収額を会計へ記帳</button>
              <button type="button" id="adv-col-to-doc-btn" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold">✉️ 保護者文書を作成</button>
            ` : ''}
            <button type="button" id="adv-col-print-btn" class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-extrabold">🖨️ A4印刷</button>
            <button type="button" id="adv-col-del-btn" aria-label="シートを削除" class="ml-3 min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center">🗑️</button>
          </div>
        </div>

        <div class="overflow-x-auto border border-slate-200 rounded-2xl">
          <table class="w-full text-xs border-collapse">
            <thead class="bg-slate-100 text-slate-700">
              <tr>
                <th class="sticky left-0 z-20 bg-slate-100 border-r border-slate-200 p-2 text-left whitespace-nowrap">年-組-番</th>
                <th class="sticky left-[56px] z-20 bg-slate-100 border-r border-slate-200 p-2 text-left whitespace-nowrap">氏名</th>
                ${columns.map(c => `<th class="p-2 text-center whitespace-nowrap">${esc(c.label)}</th>`).join('')}
                <th class="p-2 text-left">備考</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${entries.map((e, idx) => `
                <tr class="${e.paid ? 'bg-emerald-50/40' : ''}">
                  <td class="sticky left-0 z-10 ${e.paid ? 'bg-emerald-50' : 'bg-white'} border-r border-slate-200 p-2 font-mono text-slate-500 whitespace-nowrap">${e.grade ? `${esc(e.grade)}-${esc(e.class_no || '?')}-${esc(e.seat_no || '?')}` : '—'}</td>
                  <td class="sticky left-[56px] z-10 ${e.paid ? 'bg-emerald-50' : 'bg-white'} border-r border-slate-200 p-2 font-extrabold text-slate-900 whitespace-nowrap">${esc(e.full_name || '')}</td>
                  ${columns.map(c => {
                    if (c.type === 'bool') {
                      return `<td class="p-0 text-center"><label class="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer"><input type="checkbox" class="adv-col-chk w-5 h-5 accent-indigo-600" aria-label="${esc(e.full_name || '')}の${esc(c.label)}" data-idx="${idx}" data-key="${esc(c.key)}" ${e[c.key] ? 'checked' : ''}></label></td>`;
                    }
                    return `<td class="p-1.5"><input type="text" class="adv-col-txt w-20 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-key="${esc(c.key)}" value="${esc(e[c.key] || '')}"></td>`;
                  }).join('')}
                  <td class="p-1.5"><input type="text" class="adv-col-txt w-28 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" data-key="note" value="${esc(e.note || '')}"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>
  `;
}

function renderAdvisorDriveSavedBanner(url, fileName = '') {
  const safeUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(url || '') : '';
  if (!safeUrl) return '';
  return `
    <div class="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
      <span class="font-bold text-emerald-900 truncate">☁️ Drive保存済（非公開）：${esc(fileName || 'PDF')}</span>
      <a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold">開く ↗</a>
    </div>
  `;
}

function renderParentDocsSubTab(s) {
  const d = ADV_STATE.parentDraft;
  const savedDocs = (ADV_STATE.documents || []).filter(x => ['parent_club_fee', 'parent_fee', 'parent_notice', 'parent_budget'].includes(x.doc_type));
  const activeSenderMode = (d.senderMode === 'parent_assoc' || d.senderMode === 'school')
    ? d.senderMode
    : getDefaultParentSenderMode(ADV_STATE.parentDocType);
  const clubCalc = ADV_STATE.parentDocType === 'parent_club_fee' ? computeClubFeeBreakdown(d) : null;
  const bankDraft = normalizeParentAssocBank(d.bank, d.parentAssocChair || s.parent_assoc_chair);
  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="space-y-2.5">
        <div class="space-y-1">
          <p class="text-[10px] font-extrabold text-slate-500">① 文書の種類を選ぶ</p>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${[
              { id: 'parent_club_fee', label: '🏦 部費・保護者会費徴収案内（振込）' },
              { id: 'parent_fee', label: '🧾 個別集金案内（原符・領収書付）' },
              { id: 'parent_notice', label: '📢 行事・練習案内' },
              { id: 'parent_budget', label: '📊 保護者会費・予算決算案内' }
            ].map(t => `
              <button type="button" data-pdoc-type="${t.id}" class="adv-pdoc-type px-3 py-1.5 rounded-xl text-xs font-extrabold ${ADV_STATE.parentDocType === t.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">${t.label}</button>
            `).join('')}
          </div>
        </div>
        <div class="p-2 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">② 差込・操作：</span>
            ${ADV_STATE.parentDocType === 'parent_budget' ? '<button type="button" id="adv-pdoc-load-acc" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold">📥 会計データを差込</button><button type="button" id="adv-pdoc-load-acc-projected" class="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold">📊 予定込で着地見込を差込</button>' : ''}
            ${ADV_STATE.parentDocId ? '<button type="button" id="adv-pdoc-new" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold">＋ 新規</button>' : '<span class="text-[11px] font-bold text-slate-500">下の内容を編集 → 保存・出力</span>'}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">③ 保存・出力：</span>
            <button type="button" id="adv-pdoc-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${ADV_STATE.parentDocId ? '💾 上書き保存' : '💾 履歴保存'}</button>
            <button type="button" id="adv-pdoc-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
            <button type="button" id="adv-pdoc-drive" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">☁️ DriveにPDF保存</button>
          </div>
        </div>
      </div>
      ${renderAdvisorDriveSavedBanner(d.drivePdfUrl, d.driveFileName)}
      ${(ADV_STATE.parentDocType === 'parent_budget' && d.feeProposalSnapshot) ? `
        <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs">
          <span class="font-extrabold text-indigo-900">🧮 来年度部費原案テーブル（生徒数別シミュレーション）を添付中</span>
          <button type="button" id="adv-pdoc-clear-proposal" class="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">解除</button>
        </div>
      ` : ''}

      <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-extrabold text-slate-700 whitespace-nowrap">差出人（発行元）：</span>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-sender-mode="parent_assoc" class="adv-p-sender-btn px-3 py-1.5 rounded-xl text-xs font-extrabold border ${activeSenderMode === 'parent_assoc' ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-700 border-slate-300'}">① 保護者会（代表名義）</button>
            <button type="button" data-sender-mode="school" class="adv-p-sender-btn px-3 py-1.5 rounded-xl text-xs font-extrabold border ${activeSenderMode === 'school' ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-700 border-slate-300'}">② 学校長・合唱部顧問</button>
          </div>
          ${(ADV_STATE.parentDocType === 'parent_club_fee' && activeSenderMode === 'school')
            ? '<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold">※部費・保護者会費の徴収は通常「① 保護者会」名義で発行します</span>'
            : ''}
        </div>
        ${activeSenderMode === 'parent_assoc' ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">保護者会名</label>
              <input id="adv-p-pa-org" type="text" value="${esc(d.parentAssocOrg || `${d.clubName || s.club_name || '合唱部'} 保護者会`)}" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-0.5">代表氏名</label>
              <input id="adv-p-pa-chair" type="text" value="${esc(d.parentAssocChair || '')}" placeholder="基本設定の代表氏名を自動引用" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
          </div>
        ` : ''}
      </div>

      ${savedDocs.length ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-500 whitespace-nowrap">保存済文書：</span>
          <select id="adv-pdoc-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済みから呼び出す…）</option>
            ${savedDocs.map(doc => `<option value="${esc(doc.id)}" ${doc.id === ADV_STATE.parentDocId ? 'selected' : ''}>[${esc(ADV_DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type)}] ${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${ADV_STATE.parentDocId ? '<button type="button" id="adv-pdoc-del" aria-label="保存済み保護者文書を削除" class="ml-3 min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center shrink-0">🗑️</button>' : ''}
        </div>
      ` : ''}

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">日付表記</label>
          <div class="flex items-center gap-1.5">
            <input id="adv-p-date" type="text" value="${esc(d.dateText || '')}" class="flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <button type="button" id="adv-p-blank-day" class="shrink-0 min-h-[44px] px-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[11px] font-bold text-slate-700" title="日を空欄にして印刷時に手書き">日空欄</button>
            <div class="adv-wareki-picker-wrap relative w-11 h-11 shrink-0 overflow-hidden rounded-xl bg-white hover:bg-slate-50 border border-slate-300 flex items-center justify-center cursor-pointer" title="日付を選択して和暦に変換">
              <span aria-hidden="true" class="text-sm pointer-events-none select-none">📅</span>
              <input type="date" data-wareki-target="adv-p-date" aria-label="カレンダーから日付を選択" class="adv-wareki-picker absolute inset-0 w-full h-full opacity-0 cursor-pointer">
            </div>
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">宛名</label>
          <input id="adv-p-recip" type="text" value="${esc(d.recipient || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">件名</label>
          <input id="adv-p-title" type="text" value="${esc(d.title || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-xs font-bold text-slate-600 mb-0.5">本文（改行で段落分け）</label>
        <textarea id="adv-p-body" rows="4" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(d.body || '')}</textarea>
      </div>

      ${ADV_STATE.parentDocType === 'parent_club_fee' ? `
        <div class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label class="flex items-center gap-1.5 text-xs font-extrabold text-amber-950 cursor-pointer">
              <input id="adv-p-show-bd" type="checkbox" class="w-4 h-4 accent-amber-600" ${d.showBreakdown !== false ? 'checked' : ''}>
              <span>追徴金・費用内訳の枠を表示する</span>
            </label>
            <input id="adv-p-bd-heading" type="text" value="${esc(d.breakdownHeading || '追徴金内訳')}" placeholder="見出し（例：追徴金内訳）" class="w-40 min-w-0 px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-xs font-bold">
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-700">内訳項目（自動で ①②③ 採番）</span>
              <button type="button" id="adv-p-add-bd" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold">＋ 内訳項目を追加</button>
            </div>
            ${(d.breakdownItems || []).map((it, idx) => `
              <div class="p-2 rounded-xl bg-white border border-amber-200 grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                <input type="text" class="adv-p-bd-title sm:col-span-5 w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(it.title || '')}" placeholder="項目名（例：特別講師謝礼 〇〇さん 練習8回）">
                <input type="text" class="adv-p-bd-formula sm:col-span-4 w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" data-idx="${idx}" value="${esc(it.formula || '')}" placeholder="計算式（例：4,500円×8回）">
                <input type="number" min="0" class="adv-p-bd-amount sm:col-span-2 w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-right" data-idx="${idx}" value="${Number(it.amount) || 0}" placeholder="金額">
                <button type="button" class="adv-p-bd-del sm:col-span-1 justify-self-end px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}" aria-label="内訳行を削除">×</button>
              </div>
            `).join('')}
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
            <div class="col-span-2 sm:col-span-1">
              <label class="block text-[11px] font-bold text-slate-700 mb-0.5">対象部員数</label>
              <input id="adv-p-mcount" type="number" min="0" value="${Number(d.memberCount) || 0}" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-right">
            </div>
            <div class="col-span-2 sm:col-span-1 flex items-center gap-1">
              <button type="button" id="adv-p-mcount-all" class="flex-1 px-2 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 whitespace-nowrap">現役全員</button>
              <button type="button" id="adv-p-mcount-12" class="flex-1 px-2 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 whitespace-nowrap">1・2年次</button>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-700 mb-0.5">端数処理</label>
              <select id="adv-p-round" class="w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold">
                <option value="100" ${Number(d.roundUnit ?? 100) === 100 ? 'selected' : ''}>100円単位切上</option>
                <option value="500" ${Number(d.roundUnit) === 500 ? 'selected' : ''}>500円単位切上</option>
                <option value="1000" ${Number(d.roundUnit) === 1000 ? 'selected' : ''}>1,000円単位切上</option>
                <option value="0" ${Number(d.roundUnit) === 0 ? 'selected' : ''}>手動入力</option>
              </select>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-700 mb-0.5">手動1人当たり額</label>
              <input id="adv-p-manual-pp" type="number" min="0" value="${Number(d.manualPerPerson) || 0}" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-right">
            </div>
          </div>

          <div id="adv-p-club-calc" class="px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs font-extrabold text-amber-950">
            合計：${advFmtYen(clubCalc.total)}円${clubCalc.memberCount > 0 ? ` ／ ${clubCalc.memberCount}名割：約${advFmtYen(clubCalc.approxPerPerson)}円 → 徴収額 ${advFmtYen(clubCalc.perPerson)}円` : ''}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label class="block text-[11px] font-bold text-slate-700 mb-0.5">振込期限</label>
              <input id="adv-p-tdeadline" type="text" value="${esc(d.transferDeadline || '〇月〇日(〇)')}" placeholder="例：12月18日(金)" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold">
            </div>
            <div class="sm:col-span-2">
              <label class="block text-[11px] font-bold text-slate-700 mb-0.5">振込案内文（空欄なら期限と算出額から自動生成）</label>
              <input id="adv-p-tline" type="text" value="${esc(d.transferLine || '')}" placeholder="例：〇月〇日(〇)までに、1人当たり 〇,〇〇〇円を以下の口座にお振りこみをお願いいたします。" class="w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold">
            </div>
          </div>

          <div class="p-2.5 rounded-xl bg-white border border-amber-200 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold text-slate-700">＜お振込み先口座＞（基本設定から自動引用）</span>
              <button type="button" id="adv-p-reload-bank" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">⚙️ 基本設定から再読込</button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input id="adv-p-bname" type="text" value="${esc(bankDraft.bankName)}" placeholder="金融機関名" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="adv-p-bcode" type="text" value="${esc(bankDraft.bankCode)}" placeholder="銀行コード" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input id="adv-p-brname" type="text" value="${esc(bankDraft.branchName)}" placeholder="支店名" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="adv-p-brcode" type="text" value="${esc(bankDraft.branchCode)}" placeholder="支店コード" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <input id="adv-p-btype" type="text" value="${esc(bankDraft.accountType)}" placeholder="口座種別" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="adv-p-bnum" type="text" value="${esc(bankDraft.accountNumber)}" placeholder="口座番号" class="w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="adv-p-bholder" type="text" value="${esc(bankDraft.accountHolder)}" placeholder="口座名義（1行目）" class="col-span-2 w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
              <input id="adv-p-bholder-rep" type="text" value="${esc(bankDraft.accountHolderRep)}" placeholder="口座名義（2行目・代表 〇〇）" class="col-span-2 sm:col-span-4 w-full min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>
        </div>
      ` : ''}

      ${ADV_STATE.parentDocType === 'parent_fee' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200">
          <div class="sm:col-span-3">
            <label class="block text-xs font-bold text-slate-700 mb-0.5">納入案内行（「までに、」まで下線強調）</label>
            <input id="adv-p-deadline" type="text" value="${esc(d.deadlineLine || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">領収書金額（円）</label>
            <input id="adv-p-amount" type="number" min="0" value="${Number(d.amount) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right">
            <label class="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
              <input id="adv-p-amount-blank" type="checkbox" class="w-3.5 h-3.5 accent-indigo-600" ${d.amountBlank ? 'checked' : ''}>
              <span>手書き空欄にする（希望制・複数品目）</span>
            </label>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">但し書き</label>
            <input id="adv-p-purpose" type="text" value="${esc(d.purpose || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-700 mb-0.5">領収書日付表記</label>
            <input id="adv-p-rdate" type="text" value="${esc(d.receiptDateText || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div class="sm:col-span-3 pt-2 border-t border-indigo-200/70 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-slate-700">品目・単価リスト（楽譜購入など・任意）</span>
              <button type="button" id="adv-p-add-fi" class="px-2 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">＋ 品目追加</button>
            </div>
            ${(d.feeItems || []).map((it, idx) => `
              <div class="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                <input type="text" class="adv-p-fi-name flex-1 min-w-[160px] px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(it.name || '')}" placeholder="品目名（例：「〇〇」楽譜）">
                <input type="text" class="adv-p-fi-price w-36 shrink-0 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" data-idx="${idx}" value="${esc(it.priceLine || '')}" placeholder="例：1冊 ￥440円">
                <button type="button" class="adv-p-fi-del shrink-0 px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}" aria-label="品目を削除">×</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${ADV_STATE.parentDocType === 'parent_notice' ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-extrabold text-slate-700">記書き項目（場所・経路・日程など）</span>
            <button type="button" id="adv-p-add-item" class="px-2 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">＋ 項目追加</button>
          </div>
          ${(d.items || []).map((it, idx) => `
            <div class="flex items-start gap-1.5">
              <input type="text" class="adv-p-it-lbl w-24 shrink-0 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(it.label || '')}" placeholder="見出し">
              <textarea rows="2" class="adv-p-it-val flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" data-idx="${idx}" placeholder="内容">${esc(it.value || '')}</textarea>
              <button type="button" class="adv-p-it-del shrink-0 px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}">×</button>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
        <button type="button" id="adv-parent-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
      </div>
      <div id="adv-parent-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="adv-parent-preview" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-6" style="min-width:640px;max-width:794px;">
          ${buildParentDocumentHTML(ADV_STATE.parentDocType, d, s)}
        </div>
      </div>
    </section>
  `;
}

function renderLecturerSubTab(s) {
  const d = ADV_STATE.lecturerDraft;
  const calc = computeLecturerReceiptSummary(d);
  const saved = (ADV_STATE.documents || []).filter(x => x.doc_type === 'lecturer_receipt');
  const allMembers = typeof db !== 'undefined' && Array.isArray(db?.members) ? db.members : [];
  const lecturerProfiles = normalizeLecturerProfiles(s, allMembers);
  const detectedVisits = detectLecturerVisitsFromCalendar(ADV_STATE.calendarItems, lecturerProfiles, ADV_STATE.lecturerAccTxs);
  const unpaidGroups = groupUnpaidLecturerTransactions(ADV_STATE.plannedLecturerTxs, ADV_STATE.accountingBooks);
  const walletBooks = getLecturerWalletBookOptions(ADV_STATE.accountingBooks);
  const activeCalBookId = (ADV_STATE.lecturerCalBookId && walletBooks.some(b => b.id === ADV_STATE.lecturerCalBookId))
    ? ADV_STATE.lecturerCalBookId
    : (walletBooks[0]?.id || '');
  const activeDraftBookId = (d.targetBookId && walletBooks.some(b => b.id === d.targetBookId))
    ? d.targetBookId
    : (walletBooks[0]?.id || '');
  const allLecReqs = (typeof db !== 'undefined' && Array.isArray(db?.lecturerVisitRequests)) ? db.lecturerVisitRequests : [];
  const pendingLecReqs = allLecReqs.filter(r => r && r.status === 'pending').sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
  const reviewedLecReqs = allLecReqs.filter(r => r && r.status !== 'pending').sort((a, b) => String(b.reviewed_at || b.target_date || '').localeCompare(String(a.reviewed_at || a.target_date || ''))).slice(0, 15);
  const allOpenBooksPool = (Array.isArray(ADV_STATE.allOpenAccountingBooks) && ADV_STATE.allOpenAccountingBooks.length) ? ADV_STATE.allOpenAccountingBooks : ADV_STATE.accountingBooks;

  return `
    ${(pendingLecReqs.length || reviewedLecReqs.length) ? `
      <section class="p-3.5 rounded-3xl bg-white border ${pendingLecReqs.length ? 'border-amber-300' : 'border-slate-200'} shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-sm font-extrabold text-slate-900">📩 特別講師からの来校申請${pendingLecReqs.length ? ` <span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[11px]">承認待ち ${pendingLecReqs.length}件</span>` : ''}</div>
            <div class="text-[11px] text-slate-500">承認前はカレンダー・予定・会計・タスクに表示されません。承認時に選んだ財布（会計ブック）へ未払謝礼が計上され、4箇所へ一括反映されます。</div>
          </div>
        </div>
        ${pendingLecReqs.length ? `
          <div class="space-y-2.5">
            ${pendingLecReqs.map(req => {
              const reqFy = typeof getFiscalYearFromISO === 'function' ? (getFiscalYearFromISO(req.target_date) || ADV_STATE.selectedYear) : ADV_STATE.selectedYear;
              const reqBooksSameFy = getLecturerWalletBookOptions((allOpenBooksPool || []).filter(b => Number(b.fiscal_year) === Number(reqFy)));
              const reqWalletBooks = reqBooksSameFy.length ? reqBooksSameFy : walletBooks;
              const matchedLp = lecturerProfiles.find(lp => String(lp.profileId || '') === String(req.lecturer_user_id || '')) || findLecturerProfileByName(lecturerProfiles, req.lecturer_name);
              const defN = parseNonNegRate(matchedLp?.normalRate, parseNonNegRate(s?.default_lecturer_rate, 4500));
              const defC = parseNonNegRate(matchedLp?.concertRate, parseNonNegRate(s?.default_concert_rate, 10000));
              const initAmt = req.visit_kind === 'concert' ? defC : defN;
              return `
                <div class="adv-lvr-card p-3 rounded-2xl bg-amber-50/60 border border-amber-300 space-y-2.5" data-lvr-id="${esc(req.id)}" data-lvr-fy="${esc(String(reqFy))}" data-nrate="${defN}" data-crate="${defC}">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-sm font-extrabold text-slate-900">${esc(req.target_date)}</span>
                      <span class="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-indigo-900 text-xs font-extrabold">${req.calendar_mark ? `${esc(req.calendar_mark)} ` : ''}${esc(req.lecturer_name)}</span>
                      <span class="text-[11px] font-bold text-slate-600">${req.start_time && req.end_time ? `${esc(req.start_time)}〜${esc(req.end_time)}` : '終日・時間未定'}</span>
                    </div>
                    <span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">⏳ 承認待ち（${esc(String(reqFy))}年度）</span>
                  </div>
                  ${req.request_note ? `<p class="text-xs text-slate-700 bg-white/80 rounded-xl px-2.5 py-1.5 border border-amber-200/80 whitespace-pre-wrap break-words">📝 講師メモ：${esc(req.request_note)}</p>` : ''}
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">👛 支払元の財布（会計ブック）*</label>
                      <select class="adv-lvr-book w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold">
                        ${reqWalletBooks.length
                          ? reqWalletBooks.map(b => `<option value="${esc(b.id)}">[${esc(getLecturerBookTypeShortLabel(b.book_type))}] ${esc(b.name)}</option>`).join('')
                          : `<option value="">（${esc(String(reqFy))}年度の未締めブックがありません）</option>`}
                      </select>
                    </div>
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">区分</label>
                      <select class="adv-lvr-kind w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                        <option value="normal" ${req.visit_kind !== 'concert' && req.visit_kind !== 'custom' ? 'selected' : ''}>通常指導（¥${advFmtYen(defN)}）</option>
                        <option value="concert" ${req.visit_kind === 'concert' ? 'selected' : ''}>本番・伴奏（¥${advFmtYen(defC)}）</option>
                        <option value="custom" ${req.visit_kind === 'custom' ? 'selected' : ''}>特別金額（手動）</option>
                      </select>
                    </div>
                    <div>
                      <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">予定謝礼額（円）*</label>
                      <input type="number" min="0" value="${initAmt}" class="adv-lvr-amt w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-right">
                    </div>
                    <div class="grid grid-cols-2 gap-1.5">
                      <div>
                        <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">開始</label>
                        <input type="time" value="${esc(req.start_time || '')}" class="adv-lvr-start w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                      </div>
                      <div>
                        <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">終了</label>
                        <input type="time" value="${esc(req.end_time || '')}" class="adv-lvr-end w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                      </div>
                    </div>
                  </div>
                  <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input type="text" maxlength="300" placeholder="顧問コメント（任意・講師へ通知されます）" class="adv-lvr-comment flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" class="adv-lvr-reject min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">↩️ 見送り</button>
                      <button type="button" class="adv-lvr-approve min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">✅ 承認して反映</button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : '<p class="text-xs text-slate-500">現在、承認待ちの来校申請はありません。</p>'}
        ${reviewedLecReqs.length ? `
          <details class="rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden">
            <summary class="px-3 py-2 text-[11px] font-extrabold text-slate-700 cursor-pointer select-none">最近の処理済申請（${reviewedLecReqs.length}件）</summary>
            <div class="p-2.5 pt-1 space-y-1.5 border-t border-slate-200">
              ${reviewedLecReqs.map(r => `
                <div class="flex flex-wrap items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs">
                  <div class="min-w-0">
                    <span class="font-extrabold text-slate-900">${esc(r.target_date)}</span>
                    <span class="ml-1.5 font-bold text-indigo-800">${r.calendar_mark ? `${esc(r.calendar_mark)} ` : ''}${esc(r.lecturer_name)}</span>
                    ${r.approved_amount != null && r.status === 'approved' ? `<span class="ml-1.5 text-[11px] text-slate-600">¥${advFmtYen(r.approved_amount)}</span>` : ''}
                  </div>
                  <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${r.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">${r.status === 'approved' ? '✅ 承認済' : '↩️ 見送り'}</span>
                </div>
              `).join('')}
            </div>
          </details>
        ` : ''}
      </section>
    ` : ''}

    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-sm font-extrabold text-slate-900">📅 講師来校・未払い謝礼管理</div>
          <div class="text-[11px] text-slate-500">保護者会費・生徒会費（講師用）などの会計ルート別に未払い（支払予定）を蓄積し、領収書作成→支払確定まで連携します。</div>
        </div>
        <button type="button" id="adv-lec-quick-visit" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">＋ 講師来校をサッと登録</button>
      </div>

      ${detectedVisits.length ? `
        <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-1.5">
            <span class="text-xs font-extrabold text-amber-900">🔔 カレンダーから未計上の講師来校を ${detectedVisits.length}件 検知</span>
            <div class="flex items-center gap-1.5 flex-wrap">
              ${walletBooks.length ? `
                <select id="adv-lec-cal-book" class="px-2 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-slate-800">
                  ${walletBooks.map(b => `<option value="${esc(b.id)}" ${b.id === activeCalBookId ? 'selected' : ''}>[${esc(getLecturerBookTypeShortLabel(b.book_type))}] ${esc(b.name)}</option>`).join('')}
                </select>
              ` : ''}
              <button type="button" id="adv-lec-add-all-cal" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold">まとめて未払いへ計上</button>
            </div>
          </div>
          <div class="space-y-1 max-h-72 overflow-y-auto">
            ${detectedVisits.map((v, idx) => `
              <div class="flex flex-wrap items-center justify-between gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-amber-200 text-xs">
                <div class="min-w-0">
                  <span class="font-extrabold text-slate-900">${esc(v.date)}</span>
                  <span class="ml-1.5 font-extrabold text-indigo-700">${v.calendarMark ? `${esc(v.calendarMark)} ` : ''}${esc(v.lecturerName)}</span>
                  <span class="ml-1 text-[11px] text-slate-500">${v.kind === 'concert' ? '本番' : '通常'} ¥${advFmtYen(v.amount)}</span>
                  <span class="ml-1 text-[11px] text-slate-400">(${esc(v.eventTitle)})</span>
                </div>
                <button type="button" class="adv-lec-add-cal shrink-0 px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-extrabold" data-idx="${idx}">＋ 未払い計上</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="space-y-1.5">
        <div class="text-xs font-extrabold text-slate-700">💰 講師・会計ルート別 未払い（支払予定）まとめ</div>
        ${unpaidGroups.length ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${unpaidGroups.map((g, idx) => `
              <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div class="min-w-0 space-y-0.5">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="text-xs font-extrabold text-slate-900">${esc(g.name)}</span>
                    ${g.bookName ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${g.bookType === 'student_council_lecturer' ? 'bg-violet-100 text-violet-900' : 'bg-amber-100 text-amber-900'}">${esc(g.bookName)}</span>` : ''}
                    <span class="text-xs font-extrabold text-rose-600">¥${advFmtYen(g.total)}</span>
                  </div>
                  <div class="text-[11px] text-slate-500 truncate">${g.count}件：${esc(g.items.map(x => formatShortMDFromIso(x.transaction_date)).join(', '))}</div>
                </div>
                <button type="button" class="adv-lec-from-unpaid shrink-0 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold" data-idx="${idx}">📄 領収書を作成</button>
              </div>
            `).join('')}
          </div>
        ` : '<div class="text-xs text-slate-400">現在、未払い（支払予定）の講師謝礼はありません。</div>'}
      </div>
    </section>

    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-sm font-extrabold text-slate-900">🎓 特別講師 出勤簿兼領収書（合計：<span id="adv-lec-total-val">${advFmtYen(calc.total)}</span> 円）${d.linkedTxId ? '<span class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">会計連携済</span>' : ''}${(() => { const activeSrcIds = getActiveSourcePlannedTxIds(d); return activeSrcIds.length ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold">未払い${activeSrcIds.length}件から作成</span>` : ''; })()}</div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="adv-lec-to-acc" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">💰 会計(謝礼)へ記帳</button>
          ${ADV_STATE.lecturerDocId ? '<button type="button" id="adv-lec-new" class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="adv-lec-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${ADV_STATE.lecturerDocId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="adv-lec-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
          <button type="button" id="adv-lec-drive" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">☁️ DriveにPDF保存</button>
          <button type="button" id="adv-lec-voucher82" class="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-extrabold">🧾 8号-2伝票を作成</button>
        </div>
      </div>
      ${renderAdvisorDriveSavedBanner(d.drivePdfUrl, d.driveFileName)}

      ${walletBooks.length ? `
        <div class="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-amber-50/70 border border-amber-200 text-xs">
          <span class="font-extrabold text-amber-950 whitespace-nowrap">記帳先（会計ルート）：</span>
          <select id="adv-l-book" class="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold">
            ${walletBooks.map(b => `<option value="${esc(b.id)}" ${b.id === activeDraftBookId ? 'selected' : ''}>[${esc(getLecturerBookTypeShortLabel(b.book_type))}] ${esc(b.name)}</option>`).join('')}
          </select>
        </div>
      ` : ''}

      ${saved.length ? `
        <div class="flex items-center gap-2 text-xs">
          <select id="adv-lec-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済み領収書から呼び出す…）</option>
            ${saved.map(doc => `<option value="${esc(doc.id)}" ${doc.id === ADV_STATE.lecturerDocId ? 'selected' : ''}>${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${ADV_STATE.lecturerDocId ? '<button type="button" id="adv-lec-del" aria-label="保存済み領収書を削除" class="ml-3 min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center shrink-0">🗑️</button>' : ''}
        </div>
      ` : ''}

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">講師氏名</label>
          <input id="adv-l-name" type="text" list="adv-l-name-list" value="${esc(d.lecturerName || '')}" placeholder="例：〇〇 〇〇" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          ${lecturerProfiles.length ? `<datalist id="adv-l-name-list">${lecturerProfiles.map(lp => `<option value="${esc(lp.name)}"></option>`).join('')}</datalist>` : ''}
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">通常単価（円）</label>
          <input id="adv-l-nrate" type="number" min="0" value="${Number(d.normalRate) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">本番単価（円）</label>
          <input id="adv-l-crate" type="number" min="0" value="${Number(d.concertRate) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">交通費加算（円）</label>
          <input id="adv-l-travel" type="number" min="0" value="${Number(d.travelExtra) || 0}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-right">
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">領収書日付</label>
          <div class="flex items-center gap-1.5">
            <input id="adv-l-date" type="text" value="${esc(d.dateText || '')}" class="flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <div class="adv-wareki-picker-wrap relative w-11 h-11 shrink-0 overflow-hidden rounded-xl bg-white hover:bg-slate-50 border border-slate-300 flex items-center justify-center cursor-pointer" title="日付を選択して和暦に変換">
              <span aria-hidden="true" class="text-sm pointer-events-none select-none">📅</span>
              <input type="date" data-wareki-target="adv-l-date" aria-label="カレンダーから日付を選択" class="adv-wareki-picker absolute inset-0 w-full h-full opacity-0 cursor-pointer">
            </div>
          </div>
        </div>
      </div>

      ${lecturerProfiles.length ? `
        <div class="flex flex-wrap items-center gap-1.5 text-xs">
          <span class="text-[11px] font-bold text-slate-500">講師候補：</span>
          ${lecturerProfiles.map(lp => `
            <button type="button" class="adv-l-name-chip px-2.5 py-1 rounded-full border text-xs font-bold ${String(d.lecturerName || '').trim() === lp.name ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'}" data-name="${esc(lp.name)}" data-nrate="${parseNonNegRate(lp.normalRate, 4500)}" data-crate="${parseNonNegRate(lp.concertRate, 10000)}">${lp.calendarMark ? `${esc(lp.calendarMark)} ` : ''}${esc(lp.name)}</button>
          `).join('')}
        </div>
      ` : ''}

      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold text-slate-700">活動日一覧（<span id="adv-lec-count-val">通常 ${calc.normalCount}回 / 本番 ${calc.concertCount}回${calc.customCount ? ` / 個別 ${calc.customCount}回` : ''}</span>）</span>
          <button type="button" id="adv-l-add-sess" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold">＋ 活動日を追加</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          ${(d.sessions || []).map((sess, idx) => `
            <div class="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
              <input type="text" class="adv-l-sdate w-24 shrink-0 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}" value="${esc(sess.dateLabel || '')}" placeholder="例：11/6">
              <select class="adv-l-skind min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" data-idx="${idx}">
                <option value="normal" ${sess.kind === 'normal' ? 'selected' : ''}>通常</option>
                <option value="concert" ${sess.kind === 'concert' ? 'selected' : ''}>本番</option>
                <option value="custom" ${sess.kind === 'custom' ? 'selected' : ''}>個別金額</option>
              </select>
              ${sess.kind === 'custom' ? `<input type="number" class="adv-l-samt w-20 shrink-0 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-right" data-idx="${idx}" value="${Number(sess.customAmount) || 0}">` : ''}
              <button type="button" class="adv-l-sdel ml-auto shrink-0 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold" data-idx="${idx}">×</button>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
        <button type="button" id="adv-lecturer-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
      </div>
      <div id="adv-lecturer-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
        <div id="adv-lecturer-preview" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-6" style="min-width:640px;max-width:794px;">
          ${buildLecturerReceiptHTML(d, s)}
        </div>
      </div>
    </section>
  `;
}

function renderKianSubTab(s) {
  const mode = ADV_STATE.kianMode;
  const k = ADV_STATE.kianDraft;
  const c = ADV_STATE.circDraft;
  const activeId = mode === 'kian' ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
  const savedKc = (ADV_STATE.documents || []).filter(x => x.doc_type === mode);
  return `
    <section class="p-3.5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button type="button" data-kmode="kian" class="adv-kmode-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${mode === 'kian' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">🏛️ 校内起案用紙</button>
          <button type="button" data-kmode="circulation" class="adv-kmode-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${mode === 'circulation' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}">🔁 顧問回覧表</button>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${activeId ? '<button type="button" id="adv-kc-new" class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">＋ 新規</button>' : ''}
          <button type="button" id="adv-kc-save" class="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold">${activeId ? '💾 上書き保存' : '💾 履歴保存'}</button>
          <button type="button" id="adv-kc-print" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">🖨️ A4印刷 / PDF</button>
          <button type="button" id="adv-kc-drive" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">☁️ DriveにPDF保存</button>
        </div>
      </div>
      ${renderAdvisorDriveSavedBanner(mode === 'kian' ? k.drivePdfUrl : c.drivePdfUrl, mode === 'kian' ? k.driveFileName : c.driveFileName)}

      ${savedKc.length ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-bold text-slate-500 whitespace-nowrap">保存済：</span>
          <select id="adv-kc-history" class="flex-1 min-w-0 w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（保存済みから呼び出す…）</option>
            ${savedKc.map(doc => `<option value="${esc(doc.id)}" ${doc.id === activeId ? 'selected' : ''}>${esc(doc.doc_date || '')} ${esc(doc.title)}</option>`).join('')}
          </select>
          ${activeId ? '<button type="button" id="adv-kc-del" aria-label="保存済み文書を削除" class="ml-3 min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold flex items-center justify-center shrink-0">🗑️</button>' : ''}
        </div>
      ` : ''}

      ${mode === 'kian' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">件名</label>
            <input id="adv-k-subj" type="text" value="${esc(k.subject || '')}" class="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">起案日</label>
            <div class="flex items-center gap-1.5">
              <input id="adv-k-date" type="text" value="${esc(k.kianDateText || '')}" class="flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <div class="adv-wareki-picker-wrap relative w-11 h-11 shrink-0 overflow-hidden rounded-xl bg-white hover:bg-slate-50 border border-slate-300 flex items-center justify-center cursor-pointer" title="日付を選択して和暦に変換">
                <span aria-hidden="true" class="text-sm pointer-events-none select-none">📅</span>
                <input type="date" data-wareki-target="adv-k-date" aria-label="カレンダーから起案日を選択" class="adv-wareki-picker absolute inset-0 w-full h-full opacity-0 cursor-pointer">
              </div>
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">処理期限</label>
            <div class="flex items-center gap-1.5">
              <input id="adv-k-limit" type="text" value="${esc(k.deadlineDateText || '')}" placeholder="例：令和8年7月10日" class="flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <div class="adv-wareki-picker-wrap relative w-11 h-11 shrink-0 overflow-hidden rounded-xl bg-white hover:bg-slate-50 border border-slate-300 flex items-center justify-center cursor-pointer" title="日付を選択して和暦に変換">
                <span aria-hidden="true" class="text-sm pointer-events-none select-none">📅</span>
                <input type="date" data-wareki-target="adv-k-limit" aria-label="カレンダーから処理期限を選択" class="adv-wareki-picker absolute inset-0 w-full h-full opacity-0 cursor-pointer">
              </div>
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">対象（別紙を〜）</label>
            <input id="adv-k-target" type="text" value="${esc(k.target || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">○囲みする動詞</label>
            <select id="adv-k-act" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              ${KIAN_ACTION_WORDS.map(w => `<option value="${w}" ${k.actionWord === w ? 'selected' : ''}>${w}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">提出方法（その他）</label>
            <input id="adv-k-method" type="text" value="${esc(k.submitMethod || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">添付資料リスト</label>
          <textarea id="adv-k-att" rows="3" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(k.attachments || '')}</textarea>
        </div>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
          <button type="button" id="adv-kc-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
        </div>
        <div id="adv-kc-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
          <div id="adv-kc-preview" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-5" style="min-width:640px;max-width:794px;">
            ${buildKianDocumentHTML(k, s)}
          </div>
        </div>
      ` : `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧タイトル</label>
            <input id="adv-c-title" type="text" value="${esc(c.title || '')}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧メンバー（カンマ区切り）</label>
            <input id="adv-c-members" type="text" value="${esc((c.members || []).join(', '))}" class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-0.5">回覧メッセージ</label>
          <textarea id="adv-c-msg" rows="3" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(c.message || '')}</textarea>
        </div>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="sm:hidden text-[11px] font-bold text-slate-600">← 左右にスワイプして全体を確認 →</p>
          <button type="button" id="adv-kc-fit-toggle" class="ml-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">全体表示 / 100%</button>
        </div>
        <div id="adv-kc-stage" class="p-3 sm:p-5 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto">
          <div id="adv-kc-preview" data-a4-scale-inner="1" class="mx-auto bg-white shadow-sm border border-slate-300 p-5" style="min-width:640px;max-width:794px;">
            ${buildCirculationHTML(c, s)}
          </div>
        </div>
      `}
    </section>
  `;
}

function bindAdvisorDocsView() {
  _advPreviewScaler?.destroy();
  _advPreviewScaler = null;
  if (ADV_STATE.subTab !== 'assembly' && typeof destroyParentAssemblyPreview === 'function') {
    destroyParentAssemblyPreview();
  }
  if (!ensureAdvisorAccessForDocs()) {
    ui.tab = 'today';
    renderView();
    return;
  }
  document.querySelectorAll('.adv-wareki-picker-wrap').forEach(wrapEl => {
    wrapEl.addEventListener('click', e => {
      const inp = wrapEl.querySelector('.adv-wareki-picker');
      if (!inp || e.target === inp) return;
      try { if (typeof inp.showPicker === 'function') inp.showPicker(); else inp.click(); } catch (_) {}
    });
  });
  document.querySelectorAll('.adv-wareki-picker').forEach(picker => {
    picker.addEventListener('change', () => {
      const targetId = picker.dataset.warekiTarget;
      const iso = String(picker.value || '').trim();
      if (!targetId || !iso) return;
      const targetIn = document.getElementById(targetId);
      if (!targetIn) return;
      targetIn.value = toWarekiDateText(iso);
      targetIn.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  if (!ADV_STATE.loaded && !ADV_STATE.loading && !ADV_STATE.error) {
    loadAdvisorDocsData(false).then(() => {
      if (ui.tab === 'advisorDocs') renderView();
    });
    return;
  }
  const pfFy = window.__ADV_DOC_PREFILL__?.fiscalYear ? Number(window.__ADV_DOC_PREFILL__.fiscalYear) : null;
  if (pfFy && Number.isFinite(pfFy) && pfFy !== Number(ADV_STATE.selectedYear)) {
    ADV_STATE.selectedYear = pfFy;
    ADV_STATE.selectedCollectionId = '';
    ADV_STATE.parentDocId = '';
    ADV_STATE.parentDraft = null;
    ADV_STATE.lecturerDocId = '';
    ADV_STATE.lecturerDraft = null;
    ADV_STATE.kianDocId = '';
    ADV_STATE.kianDraft = null;
    ADV_STATE.circDocId = '';
    ADV_STATE.circDraft = null;
    ADV_STATE.assemblyDocId = '';
    ADV_STATE.assemblyDraft = null;
    ADV_STATE.assemblyDirty = false;
    loadAdvisorDocsData(true).then(() => {
      if (ui.tab === 'advisorDocs') renderView();
    });
    return;
  }
  if (applyAdvisorDocPrefillIfAny()) {
    renderView();
    return;
  }

  document.getElementById('adv-retry-btn')?.addEventListener('click', async () => {
    await loadAdvisorDocsData(true);
    renderView();
  });

  document.getElementById('adv-year-sel')?.addEventListener('change', async e => {
    const nextYear = parseInt(e.target.value, 10) || getDefaultAdvisorFiscalYear();
    if (ADV_STATE.subTab === 'assembly' && ADV_STATE.assemblyDirty) {
      const ok = await openConfirmDialog({
        title: '未保存の変更を破棄して年度切替',
        message: '保護者総会資料に未保存の変更があります。破棄して年度を切り替えますか？',
        confirmLabel: '破棄して切替',
        tone: 'danger'
      });
      if (!ok) {
        e.target.value = String(ADV_STATE.selectedYear || getDefaultAdvisorFiscalYear());
        return;
      }
    }
    ADV_STATE.selectedYear = nextYear;
    ADV_STATE.selectedCollectionId = '';
    ADV_STATE.parentDocId = '';
    ADV_STATE.parentDraft = null;
    ADV_STATE.lecturerDocId = '';
    ADV_STATE.lecturerDraft = null;
    ADV_STATE.kianDocId = '';
    ADV_STATE.kianDraft = null;
    ADV_STATE.circDocId = '';
    ADV_STATE.circDraft = null;
    ADV_STATE.assemblyDocId = '';
    ADV_STATE.assemblyDraft = null;
    ADV_STATE.assemblyDirty = false;
    await loadAdvisorDocsData(true);
    renderView();
  });

  document.getElementById('adv-settings-btn')?.addEventListener('click', openAdvisorOfficeSettingsModal);

  document.querySelectorAll('.adv-sub-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      ADV_STATE.subTab = btn.dataset.advSub || 'collections';
      renderView();
    });
  });

  const s = ADV_STATE.settings || {};

  // --- 1. 徴収・名簿タブ ---
  document.getElementById('adv-col-new-btn')?.addEventListener('click', openNewCollectionModal);
  document.getElementById('adv-col-sel')?.addEventListener('change', e => {
    ADV_STATE.selectedCollectionId = e.target.value;
    renderView();
  });

  const curCol = (ADV_STATE.collections || []).find(c => c.id === ADV_STATE.selectedCollectionId) || ADV_STATE.collections[0] || null;
  if (curCol && ADV_STATE.subTab === 'collections') {
    const persistEntries = (() => {
      let saving = false;
      let dirty = false;
      return async () => {
        if (saving) { dirty = true; return true; }
        saving = true;
        try {
          do {
            dirty = false;
            const snapshot = JSON.parse(JSON.stringify(curCol.entries));
            const updRes = await sb.from('advisor_collections').update({ entries: snapshot }).eq('id', curCol.id).select('id');
            if (updRes.error || !Array.isArray(updRes.data) || updRes.data.length === 0) {
              const errMsg = updRes.error ? (typeof formatErrorJP === 'function' ? formatErrorJP(updRes.error) : updRes.error.message) : '対象シートが見つからないか、更新権限がありません';
              showToast(`保存失敗：${errMsg}`, 'error');
              return false;
            }
          } while (dirty);
          return true;
        } catch (err) {
          showToast(`保存失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
          return false;
        } finally {
          saving = false;
        }
      };
    })();
    const updateCollectionStatsUI = () => {
      const statsBox = document.getElementById('adv-col-stats-summary');
      if (!statsBox) return;
      const st = computeCollectionStats(curCol);
      statsBox.innerHTML = curCol.kind === 'collection'
        ? `<div class="text-emerald-700 font-extrabold">集金済 ${st.paidCount} / ${st.targetCount} 名（回収済 ¥${advFmtYen(st.collectedTotal)} ／ 未納 ${st.unpaidCount} 名）</div>`
        : (curCol.kind === 'conference'
          ? `<div class="text-indigo-700 font-extrabold">出席票 ${st.attendedCount} 名 ／ 委任状 ${st.proxyCount} 名</div>`
          : '');
    };
    document.querySelectorAll('.adv-col-chk').forEach(chk => {
      chk.addEventListener('change', async () => {
        const idx = parseInt(chk.dataset.idx, 10);
        const key = chk.dataset.key;
        if (curCol.entries[idx]) {
          const prev = Boolean(curCol.entries[idx][key]);
          const next = Boolean(chk.checked);
          curCol.entries[idx][key] = next;
          const tr = chk.closest('tr');
          if (tr && key === 'paid') {
            tr.classList.toggle('bg-emerald-50/40', next);
            tr.querySelectorAll('td.sticky').forEach(td => {
              td.classList.toggle('bg-emerald-50', next);
              td.classList.toggle('bg-white', !next);
            });
          }
          updateCollectionStatsUI();
          const ok = await persistEntries();
          if (!ok) {
            curCol.entries[idx][key] = prev;
            chk.checked = prev;
            if (tr && key === 'paid') {
              tr.classList.toggle('bg-emerald-50/40', prev);
              tr.querySelectorAll('td.sticky').forEach(td => {
                td.classList.toggle('bg-emerald-50', prev);
                td.classList.toggle('bg-white', !prev);
              });
            }
            updateCollectionStatsUI();
          }
        }
      });
    });
    document.querySelectorAll('.adv-col-txt').forEach(inp => {
      inp.addEventListener('change', async () => {
        const idx = parseInt(inp.dataset.idx, 10);
        const key = inp.dataset.key;
        if (curCol.entries[idx]) {
          const prev = curCol.entries[idx][key] ?? '';
          curCol.entries[idx][key] = inp.value;
          if (key === 'amount') updateCollectionStatsUI();
          const ok = await persistEntries();
          if (!ok) {
            curCol.entries[idx][key] = prev;
            inp.value = prev;
            if (key === 'amount') updateCollectionStatsUI();
          }
        }
      });
    });
    document.getElementById('adv-col-print-btn')?.addEventListener('click', () => {
      const html = buildCollectionPrintHTML(curCol, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, curCol.title, { pageStyle: getAdvisorDocPageRuleCSS() });
      else window.print();
    });
    document.getElementById('adv-col-del-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn.disabled) return;
      const ok = await openConfirmDialog({
        title: '集金シートを削除',
        message: `シート「${curCol.title}」を削除しますか？`,
        confirmLabel: '削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const delColId = curCol.id;
        const fyDel = Number(ADV_STATE.selectedYear);
        const delRes = await sb.from('advisor_collections').delete().eq('id', delColId).select('id');
        assertAffectedRows(delRes, 1, '集金シートが見つからないか、削除権限がありません');
        if (delColId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: fyDel,
            itemKey: `adv_col:${delColId}`,
            removeIfOpen: true
          }).catch(() => {});
        }
        await loadAdvisorDocsData(true);
        if (ui.tab === 'advisorDocs') renderView();
        showToast('シートを削除しました', 'success');
      } catch (err) {
        showToast(`削除失敗：${typeof formatErrorJP === 'function' ? formatErrorJP(err) : err.message}`, 'error');
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
    document.getElementById('adv-col-to-acc-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const stats = computeCollectionStats(curCol);
      if (stats.collectedTotal <= 0) { showToast('集金済みの金額が0円です', 'warn'); return; }
      const dupWarn = curCol.linked_accounting_tx_id ? '⚠️ このシートは既に会計へ記帳済みです。\n重複して追加記帳しますか？\n\n' : '';
      const ok = await openConfirmDialog({
        title: '回収額を会計へ記帳',
        message: `${dupWarn}「${curCol.title}」の回収済合計 ¥${advFmtYen(stats.collectedTotal)}（${stats.paidCount}名分）を会計（雑収入）へ記帳しますか？`,
        confirmLabel: '記帳する',
        tone: 'primary'
      });
      if (!ok) return;
      if (btn) btn.disabled = true;
      try {
        if (typeof window.quickInsertAccountingFromAdvisorDocs !== 'function') throw new Error('会計モジュールが未読込です');
        const { book, tx } = await window.quickInsertAccountingFromAdvisorDocs({
          fiscalYear: ADV_STATE.selectedYear,
          type: 'income',
          categoryHint: '雑収入',
          amount: stats.collectedTotal,
          summary: `${curCol.title} 集金（${stats.paidCount}名分）`,
          date: curCol.event_date || undefined
        });
        const linkRes = await sb.from('advisor_collections').update({ linked_accounting_tx_id: tx.id }).eq('id', curCol.id).select('id');
        const linkErr = linkRes.error || ((!Array.isArray(linkRes.data) || linkRes.data.length === 0) ? new Error('対象シートが見つからないか更新権限がありません') : null);
        if (linkErr) {
          showToast(`会計への記帳は完了しましたが、連携記録の保存に失敗しました：${linkErr.message}`, 'warn');
        } else {
          curCol.linked_accounting_tx_id = tx.id;
          if (typeof window.syncAdvisorAutoWorkflowTask === 'function') {
            await window.syncAdvisorAutoWorkflowTask({
              kind: 'docs',
              fiscalYear: Number(ADV_STATE.selectedYear),
              itemKey: `adv_col:${curCol.id}`,
              complete: true,
              noteAppend: `✓ 「${book.name}」へ ¥${advFmtYen(stats.collectedTotal)} 記帳済`
            }).catch(() => {});
          }
          showToast(`「${book.name}」へ ¥${advFmtYen(stats.collectedTotal)} を記帳しました`, 'success');
        }
        renderView();
      } catch (err) {
        showToast(`記帳失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-col-to-doc-btn')?.addEventListener('click', () => {
      ADV_STATE.subTab = 'parent';
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDocType = 'parent_fee';
      ADV_STATE.parentDraft = createDefaultParentDraft(s);
      ADV_STATE.parentDraft.title = `${curCol.title} のご案内`;
      ADV_STATE.parentDraft.amount = Number(curCol.unit_amount) || 0;
      ADV_STATE.parentDraft.purpose = `${curCol.title} 費用として`;
      ADV_STATE.parentDraft.deadlineLine = `〇月〇日(〇)までに、${advFmtYen(curCol.unit_amount)}円を、お子様を通じて顧問の${s.advisor_name || ''}までお願いいたします。`;
      renderView();
    });
  }

  // --- 2. 保護者文書タブ ---
  if (ADV_STATE.subTab === 'parent') {
    const d = ADV_STATE.parentDraft;
    const parentStage = document.getElementById('adv-parent-stage');
    if (parentStage && typeof bindResponsiveA4Preview === 'function') {
      _advPreviewScaler = bindResponsiveA4Preview(parentStage, { baseWidth: 794, toggleBtnEl: document.getElementById('adv-parent-fit-toggle'), defaultFit: true });
    }
    const syncParentPreview = () => {
      const box = document.getElementById('adv-parent-preview');
      if (box) box.innerHTML = buildParentDocumentHTML(ADV_STATE.parentDocType, d, s);
      const calcEl = document.getElementById('adv-p-club-calc');
      if (calcEl && ADV_STATE.parentDocType === 'parent_club_fee') {
        const c = computeClubFeeBreakdown(d);
        calcEl.textContent = `合計：${advFmtYen(c.total)}円${c.memberCount > 0 ? ` ／ ${c.memberCount}名割：約${advFmtYen(c.approxPerPerson)}円 → 徴収額 ${advFmtYen(c.perPerson)}円` : ''}`;
      }
    };
    document.querySelectorAll('.adv-pdoc-type').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextType = btn.dataset.pdocType || 'parent_fee';
        ADV_STATE.parentDocType = nextType;
        if (!ADV_STATE.parentDocId) {
          applyParentDocTypePreset(d, nextType, s);
        }
        renderView();
      });
    });
    document.querySelectorAll('.adv-p-sender-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        d.senderMode = btn.dataset.senderMode === 'parent_assoc' ? 'parent_assoc' : 'school';
        renderView();
      });
    });
    document.getElementById('adv-p-blank-day')?.addEventListener('click', () => {
      const iso = d.docDate || advTodayIso();
      d.dateBlankDay = true;
      d.dateText = toWarekiDateText(iso, { blankDay: true });
      const dateIn = document.getElementById('adv-p-date');
      if (dateIn) dateIn.value = d.dateText;
      syncParentPreview();
    });
    const bindField = (id, key, isNum = false) => {
      document.getElementById(id)?.addEventListener('input', e => {
        d[key] = isNum ? (parseInt(e.target.value || '0', 10) || 0) : e.target.value;
        syncParentPreview();
      });
    };
    bindField('adv-p-pa-org', 'parentAssocOrg');
    bindField('adv-p-pa-chair', 'parentAssocChair');
    bindField('adv-p-date', 'dateText');
    bindField('adv-p-recip', 'recipient');
    bindField('adv-p-title', 'title');
    bindField('adv-p-body', 'body');
    bindField('adv-p-deadline', 'deadlineLine');
    bindField('adv-p-amount', 'amount', true);
    bindField('adv-p-purpose', 'purpose');
    bindField('adv-p-rdate', 'receiptDateText');

    document.getElementById('adv-p-amount-blank')?.addEventListener('change', e => {
      d.amountBlank = Boolean(e.target.checked);
      syncParentPreview();
    });
    document.getElementById('adv-p-add-fi')?.addEventListener('click', () => {
      d.feeItems = Array.isArray(d.feeItems) ? d.feeItems : [];
      d.feeItems.push({ name: '', priceLine: '' });
      renderView();
    });
    document.querySelectorAll('.adv-p-fi-name').forEach(el => {
      el.addEventListener('input', () => {
        if (d.feeItems?.[parseInt(el.dataset.idx, 10)]) d.feeItems[parseInt(el.dataset.idx, 10)].name = el.value;
        syncParentPreview();
      });
    });
    document.querySelectorAll('.adv-p-fi-price').forEach(el => {
      el.addEventListener('input', () => {
        if (d.feeItems?.[parseInt(el.dataset.idx, 10)]) d.feeItems[parseInt(el.dataset.idx, 10)].priceLine = el.value;
        syncParentPreview();
      });
    });
    document.querySelectorAll('.adv-p-fi-del').forEach(el => {
      el.addEventListener('click', () => { d.feeItems.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });

    // 部費・保護者会費徴収案内（振込）バインド
    document.getElementById('adv-p-show-bd')?.addEventListener('change', e => {
      d.showBreakdown = Boolean(e.target.checked);
      syncParentPreview();
    });
    bindField('adv-p-bd-heading', 'breakdownHeading');
    bindField('adv-p-mcount', 'memberCount', true);
    bindField('adv-p-manual-pp', 'manualPerPerson', true);
    bindField('adv-p-tdeadline', 'transferDeadline');
    bindField('adv-p-tline', 'transferLine');
    document.getElementById('adv-p-round')?.addEventListener('change', e => {
      d.roundUnit = parseInt(e.target.value, 10) || 0;
      syncParentPreview();
    });
    document.getElementById('adv-p-mcount-all')?.addEventListener('click', () => {
      const cnt = getLinkedAdvisorRoster(ADV_STATE.selectedYear).filter(m => m.member_group === 'member' && m.is_active !== false).length;
      d.memberCount = cnt;
      const el = document.getElementById('adv-p-mcount');
      if (el) el.value = String(cnt);
      syncParentPreview();
    });
    document.getElementById('adv-p-mcount-12')?.addEventListener('click', () => {
      const cnt = getLinkedAdvisorRoster(ADV_STATE.selectedYear).filter(m => m.member_group === 'member' && m.is_active !== false && (Number(m.grade) === 1 || Number(m.grade) === 2)).length;
      d.memberCount = cnt;
      const el = document.getElementById('adv-p-mcount');
      if (el) el.value = String(cnt);
      syncParentPreview();
    });
    document.getElementById('adv-p-add-bd')?.addEventListener('click', () => {
      d.breakdownItems = Array.isArray(d.breakdownItems) ? d.breakdownItems : [];
      d.breakdownItems.push({ title: '', formula: '', amount: 0 });
      renderView();
    });
    document.querySelectorAll('.adv-p-bd-title').forEach(el => {
      el.addEventListener('input', () => {
        if (d.breakdownItems?.[parseInt(el.dataset.idx, 10)]) d.breakdownItems[parseInt(el.dataset.idx, 10)].title = el.value;
        syncParentPreview();
      });
    });
    document.querySelectorAll('.adv-p-bd-formula').forEach(el => {
      el.addEventListener('input', () => {
        if (d.breakdownItems?.[parseInt(el.dataset.idx, 10)]) d.breakdownItems[parseInt(el.dataset.idx, 10)].formula = el.value;
        syncParentPreview();
      });
    });
    document.querySelectorAll('.adv-p-bd-amount').forEach(el => {
      el.addEventListener('input', () => {
        if (d.breakdownItems?.[parseInt(el.dataset.idx, 10)]) d.breakdownItems[parseInt(el.dataset.idx, 10)].amount = Math.max(0, parseInt(el.value || '0', 10) || 0);
        syncParentPreview();
      });
    });
    document.querySelectorAll('.adv-p-bd-del').forEach(el => {
      el.addEventListener('click', () => { d.breakdownItems.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });
    const ensureBankDraft = () => {
      d.bank = normalizeParentAssocBank(d.bank, d.parentAssocChair || s.parent_assoc_chair);
      return d.bank;
    };
    const bindBankField = (id, key) => {
      document.getElementById(id)?.addEventListener('input', e => {
        const b = ensureBankDraft();
        b[key] = e.target.value;
        syncParentPreview();
      });
    };
    bindBankField('adv-p-bname', 'bankName');
    bindBankField('adv-p-bcode', 'bankCode');
    bindBankField('adv-p-brname', 'branchName');
    bindBankField('adv-p-brcode', 'branchCode');
    bindBankField('adv-p-btype', 'accountType');
    bindBankField('adv-p-bnum', 'accountNumber');
    bindBankField('adv-p-bholder', 'accountHolder');
    bindBankField('adv-p-bholder-rep', 'accountHolderRep');
    document.getElementById('adv-p-reload-bank')?.addEventListener('click', () => {
      d.parentAssocChair = String(s.parent_assoc_chair || '').trim();
      d.bank = normalizeParentAssocBank(s.parent_assoc_bank, s.parent_assoc_chair);
      renderView();
      showToast('基本設定の保護者会・口座情報を再読込しました', 'info');
    });

    document.getElementById('adv-p-add-item')?.addEventListener('click', () => {
      d.items = Array.isArray(d.items) ? d.items : [];
      d.items.push({ label: 'その他', value: '' });
      renderView();
    });
    document.querySelectorAll('.adv-p-it-lbl').forEach(el => {
      el.addEventListener('input', () => { d.items[parseInt(el.dataset.idx, 10)].label = el.value; syncParentPreview(); });
    });
    document.querySelectorAll('.adv-p-it-val').forEach(el => {
      el.addEventListener('input', () => { d.items[parseInt(el.dataset.idx, 10)].value = el.value; syncParentPreview(); });
    });
    document.querySelectorAll('.adv-p-it-del').forEach(el => {
      el.addEventListener('click', () => { d.items.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });
    document.getElementById('adv-pdoc-load-acc')?.addEventListener('click', async () => {
      if (typeof window.getAccountingSnapshotForAdvisorDocs !== 'function') {
        showToast('会計データを取得できません', 'error');
        return;
      }
      const snap = await window.getAccountingSnapshotForAdvisorDocs(ADV_STATE.selectedYear);
      if (!snap) { showToast('当年度の会計ブックが見つかりません', 'warn'); return; }
      d.title = `${snap.book.fiscal_year}年度 ${snap.book.name} 予算・収支のご報告`;
      d.budgetSnapshot = {
        carryover: snap.summary.carryover,
        incomeWithCarryover: snap.summary.incomeWithCarryover,
        totalExpense: snap.summary.totalExpense,
        bookBalance: snap.summary.bookBalance,
        incomeRows: snap.breakdown.income.map(r => ({ name: r.name, budget: r.budget, amount: r.amount, note: r.note || '' })),
        expenseRows: snap.breakdown.expense.map(r => ({ name: r.name, budget: r.budget, amount: r.amount, note: r.note || '' }))
      };
      delete d.tableHtml;
      renderView();
      showToast(`「${snap.book.name}」の最新集計を差し込みました`, 'success');
    });
    document.getElementById('adv-pdoc-load-acc-projected')?.addEventListener('click', async () => {
      if (typeof window.getAccountingSnapshotForAdvisorDocs !== 'function') {
        showToast('会計データを取得できません', 'error');
        return;
      }
      const snap = await window.getAccountingSnapshotForAdvisorDocs(ADV_STATE.selectedYear);
      if (!snap) { showToast('当年度の会計ブックが見つかりません', 'warn'); return; }
      const mapPlanned = (baseList, plannedList) => {
        const pMap = new Map((plannedList || []).map(r => [String(r.id), Number(r.amount) || 0]));
        return (baseList || []).map(r => ({
          name: r.name,
          budget: r.budget,
          amount: r.amount,
          plannedAmount: pMap.has(String(r.id)) ? pMap.get(String(r.id)) : r.amount,
          note: r.note || ''
        }));
      };
      const bdP = snap.breakdownWithPlanned || snap.breakdown;
      d.title = `${snap.book.fiscal_year}年度 ${snap.book.name} 収支着地見込のご報告`;
      d.budgetSnapshot = {
        includePlanned: true,
        carryover: snap.summary.carryover,
        incomeWithCarryover: snap.summary.incomeWithCarryover,
        totalExpense: snap.summary.totalExpense,
        bookBalance: snap.summary.bookBalance,
        plannedIncome: snap.summary.plannedIncome,
        plannedExpense: snap.summary.plannedExpense,
        projectedBalance: snap.summary.projectedBalance,
        incomeRows: mapPlanned(snap.breakdown.income, bdP.income),
        expenseRows: mapPlanned(snap.breakdown.expense, bdP.expense)
      };
      delete d.tableHtml;
      renderView();
      showToast(`「${snap.book.name}」の予定込着地見込を差し込みました`, 'success');
    });
    document.getElementById('adv-pdoc-clear-proposal')?.addEventListener('click', () => {
      delete d.feeProposalSnapshot;
      renderView();
      showToast('来年度部費原案テーブルの添付を解除しました', 'info');
    });
    document.getElementById('adv-pdoc-history')?.addEventListener('change', e => {
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        ADV_STATE.parentDocId = '';
        ADV_STATE.parentDraft = null;
        renderView();
        return;
      }
      ADV_STATE.parentDocId = doc.id;
      ADV_STATE.parentDocType = doc.doc_type;
      ADV_STATE.parentDraft = Object.assign(createDefaultParentDraft(s), doc.payload || {});
      ADV_STATE.parentDraft.bank = normalizeParentAssocBank(doc.payload?.bank || s.parent_assoc_bank, doc.payload?.parentAssocChair || s.parent_assoc_chair);
      if (!Array.isArray(ADV_STATE.parentDraft.breakdownItems)) ADV_STATE.parentDraft.breakdownItems = [];
      if (!Array.isArray(ADV_STATE.parentDraft.feeItems)) ADV_STATE.parentDraft.feeItems = [];
      renderView();
    });
    document.getElementById('adv-pdoc-new')?.addEventListener('click', () => {
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDraft = null;
      renderView();
    });
    document.getElementById('adv-pdoc-del')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const delId = ADV_STATE.parentDocId;
      const delType = ADV_STATE.parentDocType;
      const fyDel = Number(ADV_STATE.selectedYear);
      if (!delId) return;
      const ok = await openConfirmDialog({
        title: '保護者文書を削除',
        message: '選択中の保存済み保護者文書を削除しますか？',
        confirmLabel: '削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      try {
        const delRes = await sb.from('advisor_documents').delete().eq('id', delId).select('id');
        assertAffectedRows(delRes, 1, '文書が見つからないか、削除権限がありません');
      } catch (err) {
        showToast(`削除失敗：${err?.message || err}`, 'error');
        return;
      }
      if (delId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        await window.syncAdvisorAutoWorkflowTask({
          kind: 'docs',
          fiscalYear: fyDel,
          itemKey: `adv_doc:${delType}:${delId}`,
          removeIfOpen: true
        }).catch(() => {});
      }
      ADV_STATE.parentDocId = '';
      ADV_STATE.parentDraft = null;
      await loadAdvisorDocsData(true);
      renderView();
      showToast('文書を削除しました', 'success');
    }));
    document.getElementById('adv-pdoc-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: ADV_STATE.parentDocType,
          title: d.title || '保護者文書',
          doc_date: d.docDate || todayIso,
          payload: d
        };
        if (ADV_STATE.parentDocId) {
          const updRes = await sb.from('advisor_documents').update(rec).eq('id', ADV_STATE.parentDocId).select('id');
          assertAffectedRows(updRes, 1, '文書が見つからないか、更新権限がありません');
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          ADV_STATE.parentDocId = data.id;
        }
        if (ADV_STATE.parentDocId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: Number(ADV_STATE.selectedYear),
            itemKey: `adv_doc:${ADV_STATE.parentDocType}:${ADV_STATE.parentDocId}`,
            title: `[保護者文書] ${rec.title}（起案・印刷・配布）`,
            dueDate: rec.doc_date || '',
            phase: 'parent',
            phaseLabel: '✉️ 保護者文書'
          }).catch(() => {});
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('保護者文書を保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-pdoc-print')?.addEventListener('click', () => {
      const html = buildParentDocumentHTML(ADV_STATE.parentDocType, d, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, d.title || '保護者文書', { pageStyle: getAdvisorDocPageRuleCSS() });
      else window.print();
    });
    document.getElementById('adv-pdoc-drive')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      try {
        const html = buildParentDocumentHTML(ADV_STATE.parentDocType, d, s);
        const fyReiwa = Number(ADV_STATE.selectedYear) - 2018;
        const fyLabel = fyReiwa >= 1 ? `令和${String(fyReiwa).replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0))}` : `${ADV_STATE.selectedYear}年度`;
        const fileName = `${fyLabel}_${String(d.title || '保護者文書').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}.pdf`;
        showToast('PDFを生成してGoogleドライブへ保存中...', 'info');
        const res = await savePrintableHtmlPdfToDrive({ html, fileName, category: 'advisor_doc_pdf', subFolder: `${fyLabel}/顧問文書PDF`, fitSinglePage: true, marginMm: 10 });
        d.drivePdfUrl = res.fileUrl;
        d.driveFileName = res.fileName || fileName;
        let dbWarn = false;
        if (ADV_STATE.parentDocId) {
          try {
            const updRes = await sb.from('advisor_documents').update({ payload: d }).eq('id', ADV_STATE.parentDocId).select('id');
            assertAffectedRows(updRes, 1, '保存済み文書のDrive URL更新に失敗しました');
            const hit = (ADV_STATE.documents || []).find(doc => doc.id === ADV_STATE.parentDocId);
            if (hit) hit.payload = JSON.parse(JSON.stringify(d));
          } catch (dbErr) {
            dbWarn = true;
            console.warn('[AdvisorDocs] PDF saved to Drive but DB URL update failed:', dbErr);
          }
        }
        showToast(
          dbWarn
            ? `☁️ Drive保存は完了しましたが、履歴URLのDB反映に失敗しました（上書き保存で反映してください）`
            : `☁️ Googleドライブ（非公開）に保存しました：${res.fileName || fileName}`,
          dbWarn ? 'warn' : 'success'
        );
        renderView();
      } catch (err) {
        showToast(`Drive保存失敗：${err?.message || err}`, 'error');
      }
    }, { label: '⏳ PDF保存中...' }));
  }

  // --- 3. 講師出勤簿兼領収書タブ ---
  if (ADV_STATE.subTab === 'lecturer') {
    const d = ADV_STATE.lecturerDraft;
    const lecStage = document.getElementById('adv-lecturer-stage');
    if (lecStage && typeof bindResponsiveA4Preview === 'function') {
      bindResponsiveA4Preview(lecStage, { baseWidth: 794, toggleBtnEl: document.getElementById('adv-lecturer-fit-toggle'), defaultFit: true });
    }
    const syncLec = () => {
      const box = document.getElementById('adv-lecturer-preview');
      if (box) box.innerHTML = buildLecturerReceiptHTML(d, s);
      const calcNow = computeLecturerReceiptSummary(d);
      const totEl = document.getElementById('adv-lec-total-val');
      if (totEl) totEl.textContent = advFmtYen(calcNow.total);
      const cntEl = document.getElementById('adv-lec-count-val');
      if (cntEl) cntEl.textContent = `通常 ${calcNow.normalCount}回 / 本番 ${calcNow.concertCount}回${calcNow.customCount ? ` / 個別 ${calcNow.customCount}回` : ''}`;
    };
    const bindL = (id, key, isNum = false) => {
      document.getElementById(id)?.addEventListener('input', e => {
        d[key] = isNum ? Math.max(0, parseInt(e.target.value || '0', 10) || 0) : e.target.value;
        syncLec();
      });
    };
    const clearSourceLinksIfLecturerChanged = () => {
      const srcName = String(d.sourceLecturerName || '').trim();
      const curName = String(d.lecturerName || '').trim();
      if (srcName && curName.replace(/\s+/g, '') !== srcName.replace(/\s+/g, '')) {
        d.sourcePlannedTxIds = [];
        d.sourceLecturerName = '';
        d.sourceSessionLinked = false;
        if (Array.isArray(d.sessions)) {
          d.sessions.forEach(sess => { if (sess && 'sourceTxId' in sess) delete sess.sourceTxId; });
        }
      }
    };
    document.getElementById('adv-l-name')?.addEventListener('input', e => {
      d.lecturerName = e.target.value;
      clearSourceLinksIfLecturerChanged();
      syncLec();
    });
    document.getElementById('adv-lec-quick-visit')?.addEventListener('click', () => openQuickLecturerVisitModal(s));

    document.querySelectorAll('.adv-lvr-card').forEach(card => {
      const reqId = card.dataset.lvrId || '';
      const reqFy = Number(card.dataset.lvrFy) || ADV_STATE.selectedYear;
      const nRate = parseNonNegRate(card.dataset.nrate, 4500);
      const cRate = parseNonNegRate(card.dataset.crate, 10000);
      const kindSel = card.querySelector('.adv-lvr-kind');
      const amtIn = card.querySelector('.adv-lvr-amt');
      kindSel?.addEventListener('change', () => {
        if (!amtIn) return;
        if (kindSel.value === 'concert') amtIn.value = String(cRate);
        else if (kindSel.value === 'normal') amtIn.value = String(nRate);
      });

      card.querySelector('.adv-lvr-approve')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
        if (!sb || !reqId) return;
        const bookId = String(card.querySelector('.adv-lvr-book')?.value || '').trim();
        const kind = String(kindSel?.value || 'normal');
        const amount = Math.max(0, parseInt(amtIn?.value || '0', 10) || 0);
        const startTime = String(card.querySelector('.adv-lvr-start')?.value || '').trim();
        const endTime = String(card.querySelector('.adv-lvr-end')?.value || '').trim();
        const comment = String(card.querySelector('.adv-lvr-comment')?.value || '').trim();
        if (!bookId) {
          showToast('支払元の財布（会計ブック）を選択してください', 'warn');
          return;
        }
        if ((startTime && !endTime) || (!startTime && endTime)) {
          showToast('開始時刻と終了時刻は両方入力してください（終日の場合は両方空欄）', 'warn');
          return;
        }
        if (startTime && endTime && endTime <= startTime) {
          showToast('終了時刻は開始時刻より後の時刻を入力してください', 'warn');
          return;
        }
        const { data, error } = await sb.rpc('review_lecturer_visit_request_atomic', {
          p_request_id: reqId,
          p_decision: 'approved',
          p_book_id: bookId,
          p_amount: amount,
          p_visit_kind: kind,
          p_start_time: startTime,
          p_end_time: endTime,
          p_advisor_comment: comment
        });
        if (error || !data?.ok) {
          showToast(`承認エラー：${error?.message || data?.error || '処理に失敗しました'}`, 'error');
          return;
        }
        if (typeof db !== 'undefined' && db) {
          if (data.request) {
            db.lecturerVisitRequests = (db.lecturerVisitRequests || []).map(x => String(x?.id) === String(reqId) ? data.request : x);
          }
          if (data.daily_plan?.date) {
            db.dailyPlans = db.dailyPlans || {};
            db.dailyPlans[String(data.daily_plan.date).slice(0, 10)] = data.daily_plan;
          }
          if (data.admin_task?.id && typeof upsertByIdInArray === 'function') {
            db.adminTasks = upsertByIdInArray(db.adminTasks || [], data.admin_task, 'id', true);
          }
        }
        await loadAdvisorDocsData(true);
        if (typeof window.loadAccountingData === 'function') {
          window.loadAccountingData(true, { fiscalYear: reqFy }).catch(() => {});
        }
        if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
          window.autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: reqFy, force: true, source: 'lecturer_request_approved' }).catch(() => {});
        }
        if (typeof maybeAutoCheckGoogleCalendarSync === 'function') {
          setTimeout(() => { maybeAutoCheckGoogleCalendarSync(); }, 300);
        }
        renderView();
        showToast('✅ 来校申請を承認し、カレンダー・予定・会計・事務タスクへ一括反映しました！', 'success');
      }, { busyText: '承認反映中...' }));

      card.querySelector('.adv-lvr-reject')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
        if (!sb || !reqId) return;
        const ok = await openConfirmDialog({
          title: '来校申請を見送りますか？',
          message: 'カレンダー・予定・会計・タスクへは反映されず、講師へ見送り（日程確認）の通知が送られます。',
          confirmLabel: '見送りとして回答',
          cancelLabel: 'キャンセル',
          tone: 'danger'
        });
        if (!ok) return;
        const comment = String(card.querySelector('.adv-lvr-comment')?.value || '').trim();
        const { data, error } = await sb.rpc('review_lecturer_visit_request_atomic', {
          p_request_id: reqId,
          p_decision: 'rejected',
          p_advisor_comment: comment
        });
        if (error || !data?.ok) {
          showToast(`処理エラー：${error?.message || data?.error || '処理に失敗しました'}`, 'error');
          return;
        }
        if (typeof db !== 'undefined' && db && data.request) {
          db.lecturerVisitRequests = (db.lecturerVisitRequests || []).map(x => String(x?.id) === String(reqId) ? data.request : x);
        }
        renderView();
        showToast('↩️ 来校申請を見送りとして回答しました', 'success');
      }, { busyText: '送信中...' }));
    });

    const allMembersNow = typeof db !== 'undefined' && Array.isArray(db?.members) ? db.members : [];
    const lecProfilesNow = normalizeLecturerProfiles(s, allMembersNow);
    const detectedNow = detectLecturerVisitsFromCalendar(ADV_STATE.calendarItems, lecProfilesNow, ADV_STATE.lecturerAccTxs);
    const unpaidGroupsNow = groupUnpaidLecturerTransactions(ADV_STATE.plannedLecturerTxs, ADV_STATE.accountingBooks);

    document.getElementById('adv-lec-cal-book')?.addEventListener('change', e => {
      ADV_STATE.lecturerCalBookId = String(e.target.value || '');
    });
    document.getElementById('adv-l-book')?.addEventListener('change', e => {
      d.targetBookId = String(e.target.value || '');
    });

    document.querySelectorAll('.adv-lec-add-cal').forEach(btn => {
      btn.addEventListener('click', async () => {
        const v = detectedNow[parseInt(btn.dataset.idx, 10)];
        if (!v) return;
        const selectedBookId = String(document.getElementById('adv-lec-cal-book')?.value || ADV_STATE.lecturerCalBookId || '');
        btn.disabled = true;
        try {
          await insertLecturerPlannedAccountingTx({
            fiscalYear: ADV_STATE.selectedYear,
            date: v.date,
            lecturerName: v.lecturerName,
            kind: v.kind,
            amount: v.amount,
            bookId: selectedBookId,
            memo: `カレンダー自動検知: ${v.eventTitle}`
          });
          await loadAdvisorDocsData(true);
          if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
            await window.autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: Number(ADV_STATE.selectedYear), force: true, source: 'lecturer_cal_add' }).catch(() => {});
          }
          renderView();
          showToast(`${v.date} ${v.lecturerName} を未払い予定へ計上しました`, 'success');
        } catch (err) {
          btn.disabled = false;
          showToast(`計上失敗：${err.message}`, 'error');
        }
      });
    });

    document.getElementById('adv-lec-add-all-cal')?.addEventListener('click', async e => {
      if (!detectedNow.length) return;
      const selectedBookId = String(document.getElementById('adv-lec-cal-book')?.value || ADV_STATE.lecturerCalBookId || '');
      const targetBookObj = (ADV_STATE.accountingBooks || []).find(b => b.id === selectedBookId);
      const bookLabel = targetBookObj ? `「${targetBookObj.name}」` : '既定のブック';
      const ok = await openConfirmDialog({
        title: 'カレンダー検知分を会計へ計上',
        message: `カレンダー検知分 ${detectedNow.length}件 をまとめて${bookLabel}（謝礼・未払い予定）へ計上しますか？`,
        confirmLabel: 'まとめて計上',
        tone: 'primary'
      });
      if (!ok) return;
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      let succeeded = 0;
      try {
        for (const v of detectedNow) {
          await insertLecturerPlannedAccountingTx({
            fiscalYear: ADV_STATE.selectedYear,
            date: v.date,
            lecturerName: v.lecturerName,
            kind: v.kind,
            amount: v.amount,
            bookId: selectedBookId,
            memo: `カレンダー自動検知: ${v.eventTitle}`,
            skipReload: true
          });
          succeeded += 1;
        }
        if (typeof window.loadAccountingData === 'function') {
          await window.loadAccountingData(true, { fiscalYear: ADV_STATE.selectedYear }).catch(() => {});
        }
        await loadAdvisorDocsData(true);
        if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
          await window.autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: Number(ADV_STATE.selectedYear), force: true, source: 'lecturer_cal_bulk_add' }).catch(() => {});
        }
        renderView();
        showToast(`${detectedNow.length}件 を未払い予定へ計上しました`, 'success');
      } catch (err) {
        if (succeeded > 0) {
          if (typeof window.loadAccountingData === 'function') {
            await window.loadAccountingData(true, { fiscalYear: ADV_STATE.selectedYear }).catch(() => {});
          }
          await loadAdvisorDocsData(true);
          renderView();
          showToast(`${succeeded}件計上後に失敗：${err.message}`, 'error');
        } else {
          if (btn) btn.disabled = false;
          showToast(`一括計上失敗：${err.message}`, 'error');
        }
      }
    });

    document.querySelectorAll('.adv-lec-from-unpaid').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = unpaidGroupsNow[parseInt(btn.dataset.idx, 10)];
        if (!g) return;
        const lp = findLecturerProfileByName(lecProfilesNow, g.name);
        const defN = parseNonNegRate(s.default_lecturer_rate, 4500);
        const defC = parseNonNegRate(s.default_concert_rate, 10000);
        const nRate = parseNonNegRate(lp?.normalRate, defN);
        const cRate = parseNonNegRate(lp?.concertRate, defC);
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        ADV_STATE.lecturerDocId = '';
        const builtSessions = buildLecturerSessionsFromTransactions(g.items, nRate, cRate);
        ADV_STATE.lecturerDraft = Object.assign(createDefaultLecturerDraft(s), {
          docDate: todayIso,
          dateText: toWarekiDateText(todayIso, { blankDay: true }),
          lecturerName: g.name,
          sourceLecturerName: g.name,
          normalRate: nRate,
          concertRate: cRate,
          travelExtra: 0,
          sessions: builtSessions,
          sourcePlannedTxIds: g.items.map(x => x.id).filter(Boolean),
          sourceTxMeta: buildLecturerSourceTxMeta(g.items, builtSessions),
          sourceSessionLinked: true,
          targetBookId: g.bookId || '',
          linkedTxId: null
        });
        renderView();
        showToast(`${g.name} の未払い ${g.count}件 を領収書へ読み込みました`, 'info');
      });
    });

    document.querySelectorAll('.adv-l-name-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const picked = String(btn.dataset.name || '').trim();
        if (!picked) return;
        d.lecturerName = picked;
        clearSourceLinksIfLecturerChanged();
        const inp = document.getElementById('adv-l-name');
        if (inp) inp.value = picked;
        const nr = parseInt(btn.dataset.nrate || '', 10);
        const cr = parseInt(btn.dataset.crate || '', 10);
        if (Number.isFinite(nr) && nr >= 0) {
          d.normalRate = nr;
          const nrEl = document.getElementById('adv-l-nrate');
          if (nrEl) nrEl.value = String(nr);
        }
        if (Number.isFinite(cr) && cr >= 0) {
          d.concertRate = cr;
          const crEl = document.getElementById('adv-l-crate');
          if (crEl) crEl.value = String(cr);
        }
        document.querySelectorAll('.adv-l-name-chip').forEach(b => {
          const active = String(b.dataset.name || '').trim() === picked;
          b.className = `adv-l-name-chip px-2.5 py-1 rounded-full border text-xs font-bold ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 border-slate-200'}`;
        });
        syncLec();
      });
    });
    bindL('adv-l-nrate', 'normalRate', true);
    bindL('adv-l-crate', 'concertRate', true);
    bindL('adv-l-travel', 'travelExtra', true);
    bindL('adv-l-date', 'dateText');

    document.getElementById('adv-l-add-sess')?.addEventListener('click', () => {
      d.sessions = Array.isArray(d.sessions) ? d.sessions : [];
      d.sessions.push({ dateLabel: '', kind: 'normal', subLabel: '' });
      renderView();
    });
    document.querySelectorAll('.adv-l-sdate').forEach(el => {
      el.addEventListener('input', () => { d.sessions[parseInt(el.dataset.idx, 10)].dateLabel = el.value; syncLec(); });
    });
    document.querySelectorAll('.adv-l-skind').forEach(el => {
      el.addEventListener('change', () => { d.sessions[parseInt(el.dataset.idx, 10)].kind = el.value; renderView(); });
    });
    document.querySelectorAll('.adv-l-samt').forEach(el => {
      el.addEventListener('input', () => { d.sessions[parseInt(el.dataset.idx, 10)].customAmount = Math.max(0, parseInt(el.value || '0', 10) || 0); syncLec(); });
    });
    document.querySelectorAll('.adv-l-sdel').forEach(el => {
      el.addEventListener('click', () => { d.sessions.splice(parseInt(el.dataset.idx, 10), 1); renderView(); });
    });
    document.getElementById('adv-lec-history')?.addEventListener('change', e => {
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        ADV_STATE.lecturerDocId = '';
        ADV_STATE.lecturerDraft = null;
        renderView();
        return;
      }
      ADV_STATE.lecturerDocId = doc.id;
      ADV_STATE.lecturerDraft = Object.assign(createDefaultLecturerDraft(s), doc.payload || {}, { linkedTxId: doc.linked_accounting_tx_id || doc.payload?.linkedTxId || null });
      renderView();
    });
    document.getElementById('adv-lec-new')?.addEventListener('click', () => {
      ADV_STATE.lecturerDocId = '';
      ADV_STATE.lecturerDraft = null;
      renderView();
    });
    document.getElementById('adv-lec-del')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const delId = ADV_STATE.lecturerDocId;
      const fyDel = Number(ADV_STATE.selectedYear);
      if (!delId) return;
      const ok = await openConfirmDialog({
        title: '領収書を削除',
        message: '選択中の保存済み領収書を削除しますか？',
        confirmLabel: '削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      try {
        const delRes = await sb.from('advisor_documents').delete().eq('id', delId).select('id');
        assertAffectedRows(delRes, 1, '領収書が見つからないか、削除権限がありません');
      } catch (err) {
        showToast(`削除失敗：${err?.message || err}`, 'error');
        return;
      }
      if (delId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        await window.syncAdvisorAutoWorkflowTask({
          kind: 'docs',
          fiscalYear: fyDel,
          itemKey: `adv_doc:lecturer_receipt:${delId}`,
          removeIfOpen: true
        }).catch(() => {});
      }
      ADV_STATE.lecturerDocId = '';
      ADV_STATE.lecturerDraft = null;
      await loadAdvisorDocsData(true);
      renderView();
      showToast('領収書を削除しました', 'success');
    }));
    document.getElementById('adv-lec-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const calc = computeLecturerReceiptSummary(d);
        const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: 'lecturer_receipt',
          title: `特別講師謝礼 ${d.lecturerName || ''} (${advFmtYen(calc.total)}円)`.trim(),
          doc_date: d.docDate || todayIso,
          payload: d,
          linked_accounting_tx_id: d.linkedTxId || null
        };
        if (ADV_STATE.lecturerDocId) {
          const updRes = await sb.from('advisor_documents').update(rec).eq('id', ADV_STATE.lecturerDocId).select('id');
          assertAffectedRows(updRes, 1, '領収書が見つからないか、更新権限がありません');
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          ADV_STATE.lecturerDocId = data.id;
        }
        if (ADV_STATE.lecturerDocId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: Number(ADV_STATE.selectedYear),
            itemKey: `adv_doc:lecturer_receipt:${ADV_STATE.lecturerDocId}`,
            title: `[講師領収書] ${rec.title}（押印・会計確定）`,
            dueDate: rec.doc_date || '',
            phase: 'lecturer',
            phaseLabel: '🎓 講師謝礼・領収書'
          }).catch(() => {});
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('領収書データを保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-lec-to-acc')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const calc = computeLecturerReceiptSummary(d);
      if (calc.total <= 0) { showToast('合計金額が0円です', 'warn'); return; }
      const dates = (d.sessions || []).map(x => x.dateLabel + (x.kind === 'concert' ? '(本番)' : '')).filter(Boolean).join(',');
      const dupWarn = d.linkedTxId ? '⚠️ この領収書は既に会計明細と連携済みです。\n重複して追加記帳しますか？\n\n' : '';
      const srcIds = getActiveSourcePlannedTxIds(d);
      const srcNote = srcIds.length ? `\n（※元の未払い予定明細 ${srcIds.length}件 は自動的に整理されます）` : '';
      const targetBookId = String(document.getElementById('adv-l-book')?.value || d.targetBookId || '').trim();
      const targetBookObj = (ADV_STATE.accountingBooks || []).find(b => b.id === targetBookId);
      const targetBookLabel = targetBookObj ? `「${targetBookObj.name}」` : '既定のブック';
      const ok = await openConfirmDialog({
        title: '講師謝礼を会計へ確定記帳',
        message: `${dupWarn}特別講師謝礼 ${d.lecturerName || ''} ¥${advFmtYen(calc.total)} を ${targetBookLabel}（謝礼）へ確定記帳しますか？${srcNote}`,
        confirmLabel: '確定記帳する',
        tone: 'primary'
      });
      if (!ok) return;
      if (btn) btn.disabled = true;
      try {
        if (typeof window.quickInsertAccountingFromAdvisorDocs !== 'function') throw new Error('会計モジュールが未読込です');
        const { book, tx } = await window.quickInsertAccountingFromAdvisorDocs({
          fiscalYear: ADV_STATE.selectedYear,
          bookId: targetBookId || undefined,
          type: 'expense',
          categoryHint: '謝礼',
          amount: calc.total,
          summary: `特別講師 謝礼 ${d.lecturerName || ''} ${dates}`.trim(),
          counterparty: d.lecturerName || '',
          date: d.docDate || undefined
        });
        d.linkedTxId = tx.id;
        let cleanupErr = null;
        if (srcIds.length) {
          try {
            // 1つのsourceTxIdに複数日が合算されている場合や他領収書と共有されている場合は全額削除せず残額更新または保護
            const plan = planLecturerSourceTxSettlement(d, ADV_STATE.plannedLecturerTxs, ADV_STATE.documents, ADV_STATE.lecturerDocId);
            if (plan.deleteIds.length) {
              if (typeof window.deletePlannedAccountingTransactionsForAdvisorDocs === 'function') {
                await window.deletePlannedAccountingTransactionsForAdvisorDocs(plan.deleteIds);
              } else {
                const delRes = await sb.from('accounting_transactions').delete().in('id', plan.deleteIds).eq('status', 'planned').select('id');
                assertAffectedRows(delRes, 0);
              }
            }
            for (const upd of plan.partialUpdates) {
              if (typeof window.updatePlannedAccountingTransactionForAdvisorDocs === 'function') {
                await window.updatePlannedAccountingTransactionForAdvisorDocs(upd.id, upd);
              } else {
                const patch = { amount: upd.amount };
                if (upd.summary) patch.summary = upd.summary;
                const updRes = await sb.from('accounting_transactions').update(patch).eq('id', upd.id).eq('status', 'planned').select('id');
                assertAffectedRows(updRes, 1, '未払い予定明細の残額更新に失敗しました');
              }
            }
            const clearedSet = new Set([...plan.deleteIds, ...plan.partialUpdates.map(u => u.id)]);
            if (plan.skippedIds.length) {
              d.sourcePlannedTxIds = plan.skippedIds;
              if (Array.isArray(d.sessions)) {
                d.sessions.forEach(sess => {
                  if (sess && sess.sourceTxId && clearedSet.has(String(sess.sourceTxId))) delete sess.sourceTxId;
                });
              }
              cleanupErr = new Error('他領収書と共有または残額確認が必要な未払い予定があるため、一部自動削除をスキップしました。会計画面で残額をご確認ください。');
            } else {
              d.sourcePlannedTxIds = [];
              d.sourceTxMeta = {};
              d.sourceLecturerName = '';
              d.sourceSessionLinked = false;
              if (Array.isArray(d.sessions)) {
                d.sessions.forEach(sess => { if (sess && 'sourceTxId' in sess) delete sess.sourceTxId; });
              }
            }
          } catch (delErr) {
            cleanupErr = delErr;
          }
        }
        let linkErr = null;
        if (ADV_STATE.lecturerDocId) {
          const res = await sb.from('advisor_documents').update({ linked_accounting_tx_id: tx.id, payload: d }).eq('id', ADV_STATE.lecturerDocId).select('id');
          linkErr = res.error || ((!Array.isArray(res.data) || res.data.length === 0) ? new Error('領収書履歴が見つからないか更新権限がありません') : null);
          if (!linkErr) {
            await loadAdvisorDocsData(true);
          }
        } else {
          await loadAdvisorDocsData(true);
        }
        const lecFy = Number(ADV_STATE.selectedYear);
        if (ADV_STATE.lecturerDocId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: lecFy,
            itemKey: `adv_doc:lecturer_receipt:${ADV_STATE.lecturerDocId}`,
            complete: true,
            noteAppend: `✓ 「${book.name}」へ ¥${advFmtYen(calc.total)} 確定記帳済`
          }).catch(() => {});
        }
        if (typeof window.autoSyncAdvisorOpsTasksIfNeeded === 'function') {
          await window.autoSyncAdvisorOpsTasksIfNeeded({ fiscalYear: lecFy, force: true, source: 'lecturer_receipt_settle' }).catch(() => {});
        }
        renderView();
        if (cleanupErr) {
          showToast(`会計への確定記帳は完了しましたが、元の未払い予定明細の自動整理に失敗しました：${cleanupErr.message}`, 'warn');
        } else if (linkErr) {
          showToast(`会計への記帳は完了しましたが、領収書履歴との紐づけ更新に失敗しました：${linkErr.message}`, 'warn');
        } else {
          showToast(`「${book.name}」の謝礼へ ¥${advFmtYen(calc.total)} を記帳しました`, 'success');
        }
      } catch (err) {
        showToast(`記帳失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-lec-print')?.addEventListener('click', () => {
      const html = buildLecturerReceiptHTML(d, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, `講師領収書_${d.lecturerName || ''}`, { pageStyle: getAdvisorDocPageRuleCSS() });
      else window.print();
    });
    document.getElementById('adv-lec-drive')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      try {
        const html = buildLecturerReceiptHTML(d, s);
        const fyReiwa = Number(ADV_STATE.selectedYear) - 2018;
        const fyLabel = fyReiwa >= 1 ? `令和${String(fyReiwa).replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0))}` : `${ADV_STATE.selectedYear}年度`;
        const fileName = `${fyLabel}_講師領収書_${String(d.lecturerName || '講師').replace(/[\\/:*?"<>|\s]+/g, '_')}.pdf`;
        showToast('PDFを生成してGoogleドライブへ保存中...', 'info');
        const res = await savePrintableHtmlPdfToDrive({ html, fileName, category: 'advisor_doc_pdf', subFolder: `${fyLabel}/顧問文書PDF`, fitSinglePage: true, marginMm: 10 });
        d.drivePdfUrl = res.fileUrl;
        d.driveFileName = res.fileName || fileName;
        let dbWarn = false;
        if (ADV_STATE.lecturerDocId) {
          try {
            const updRes = await sb.from('advisor_documents').update({ payload: d }).eq('id', ADV_STATE.lecturerDocId).select('id');
            assertAffectedRows(updRes, 1, '保存済み講師領収書のDrive URL更新に失敗しました');
            const hit = (ADV_STATE.documents || []).find(doc => doc.id === ADV_STATE.lecturerDocId);
            if (hit) hit.payload = JSON.parse(JSON.stringify(d));
          } catch (dbErr) {
            dbWarn = true;
            console.warn('[AdvisorDocs] Lecturer PDF saved to Drive but DB URL update failed:', dbErr);
          }
        }
        showToast(
          dbWarn
            ? `☁️ Drive保存は完了しましたが、履歴URLのDB反映に失敗しました（上書き保存で反映してください）`
            : `☁️ Googleドライブ（非公開）に保存しました：${res.fileName || fileName}`,
          dbWarn ? 'warn' : 'success'
        );
        renderView();
      } catch (err) {
        showToast(`Drive保存失敗：${err?.message || err}`, 'error');
      }
    }, { label: '⏳ PDF保存中...' }));
    document.getElementById('adv-lec-voucher82')?.addEventListener('click', () => {
      window.__ACC_VOUCHER_PREFILL__ = {
        voucherType: 'voucher_8_2',
        fiscalYear: Number(ADV_STATE.selectedYear),
        bookId: String(d.bookId || ADV_STATE.lecturerCalBookId || ''),
        lecturerDraft: JSON.parse(JSON.stringify(d))
      };
      if (typeof navigate === 'function') navigate('accounting');
      else { ui.tab = 'accounting'; renderView(); }
    });
  }

  // --- 4. 起案・回覧タブ ---
  if (ADV_STATE.subTab === 'kian') {
    document.querySelectorAll('.adv-kmode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        ADV_STATE.kianMode = btn.dataset.kmode || 'kian';
        renderView();
      });
    });
    const kcStage = document.getElementById('adv-kc-stage');
    if (kcStage && typeof bindResponsiveA4Preview === 'function') {
      _advPreviewScaler = bindResponsiveA4Preview(kcStage, { baseWidth: 794, toggleBtnEl: document.getElementById('adv-kc-fit-toggle'), defaultFit: true });
    }
    if (ADV_STATE.kianMode === 'kian') {
      const k = ADV_STATE.kianDraft;
      const syncK = () => {
        const box = document.getElementById('adv-kc-preview');
        if (box) box.innerHTML = buildKianDocumentHTML(k, s);
      };
      const bindK = (id, key) => {
        document.getElementById(id)?.addEventListener('input', e => { k[key] = e.target.value; syncK(); });
      };
      bindK('adv-k-subj', 'subject');
      bindK('adv-k-date', 'kianDateText');
      bindK('adv-k-limit', 'deadlineDateText');
      bindK('adv-k-target', 'target');
      bindK('adv-k-method', 'submitMethod');
      bindK('adv-k-att', 'attachments');
      document.getElementById('adv-k-act')?.addEventListener('change', e => { k.actionWord = e.target.value; syncK(); });
    } else {
      const c = ADV_STATE.circDraft;
      const syncC = () => {
        const box = document.getElementById('adv-kc-preview');
        if (box) box.innerHTML = buildCirculationHTML(c, s);
      };
      document.getElementById('adv-c-title')?.addEventListener('input', e => { c.title = e.target.value; syncC(); });
      document.getElementById('adv-c-members')?.addEventListener('input', e => {
        c.members = String(e.target.value || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean);
        syncC();
      });
      document.getElementById('adv-c-msg')?.addEventListener('input', e => { c.message = e.target.value; syncC(); });
    }

    document.getElementById('adv-kc-history')?.addEventListener('change', e => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const doc = (ADV_STATE.documents || []).find(x => x.id === e.target.value);
      if (!doc) {
        if (isKian) {
          ADV_STATE.kianDocId = '';
          ADV_STATE.kianDraft = null;
        } else {
          ADV_STATE.circDocId = '';
          ADV_STATE.circDraft = null;
        }
        renderView();
        return;
      }
      if (isKian) {
        ADV_STATE.kianDocId = doc.id;
        ADV_STATE.kianDraft = Object.assign(createDefaultKianDraft(s), doc.payload || {});
      } else {
        ADV_STATE.circDocId = doc.id;
        ADV_STATE.circDraft = Object.assign(createDefaultCircDraft(s), doc.payload || {});
      }
      renderView();
    });
    document.getElementById('adv-kc-new')?.addEventListener('click', () => {
      if (ADV_STATE.kianMode === 'kian') {
        ADV_STATE.kianDocId = '';
        ADV_STATE.kianDraft = null;
      } else {
        ADV_STATE.circDocId = '';
        ADV_STATE.circDraft = null;
      }
      renderView();
    });
    document.getElementById('adv-kc-del')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const targetId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
      const docType = isKian ? 'kian' : 'circulation';
      const fyDel = Number(ADV_STATE.selectedYear);
      if (!targetId) return;
      const ok = await openConfirmDialog({
        title: '保存済み文書を削除',
        message: '選択中の保存済み文書を削除しますか？',
        confirmLabel: '削除する',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
      try {
        const delRes = await sb.from('advisor_documents').delete().eq('id', targetId).select('id');
        assertAffectedRows(delRes, 1, '文書が見つからないか、削除権限がありません');
      } catch (err) {
        showToast(`削除失敗：${err?.message || err}`, 'error');
        return;
      }
      if (targetId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
        await window.syncAdvisorAutoWorkflowTask({
          kind: 'docs',
          fiscalYear: fyDel,
          itemKey: `adv_doc:${docType}:${targetId}`,
          removeIfOpen: true
        }).catch(() => {});
      }
      if (isKian) {
        ADV_STATE.kianDocId = '';
        ADV_STATE.kianDraft = null;
      } else {
        ADV_STATE.circDocId = '';
        ADV_STATE.circDraft = null;
      }
      await loadAdvisorDocsData(true);
      renderView();
      showToast('文書を削除しました', 'success');
    }));
    document.getElementById('adv-kc-save')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (btn) btn.disabled = true;
      try {
        const isKian = ADV_STATE.kianMode === 'kian';
        const activeId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
        const existingDoc = activeId ? (ADV_STATE.documents || []).find(doc => doc.id === activeId) : null;
        const draftObj = isKian ? ADV_STATE.kianDraft : ADV_STATE.circDraft;
        const docDate = (existingDoc?.doc_date) || draftObj?.docDate || advTodayIso();
        const rec = {
          fiscal_year: ADV_STATE.selectedYear,
          doc_type: isKian ? 'kian' : 'circulation',
          title: isKian ? (ADV_STATE.kianDraft.subject || '校内起案') : (ADV_STATE.circDraft.title || '顧問回覧表'),
          doc_date: docDate,
          payload: draftObj
        };
        if (activeId) {
          const updRes = await sb.from('advisor_documents').update(rec).eq('id', activeId).select('id');
          assertAffectedRows(updRes, 1, '文書が見つからないか、更新権限がありません');
        } else {
          const { data, error } = await sb.from('advisor_documents').insert(rec).select().single();
          if (error) throw error;
          if (isKian) ADV_STATE.kianDocId = data.id;
          else ADV_STATE.circDocId = data.id;
        }
        const savedKcId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
        if (savedKcId && typeof window.syncAdvisorAutoWorkflowTask === 'function') {
          await window.syncAdvisorAutoWorkflowTask({
            kind: 'docs',
            fiscalYear: Number(ADV_STATE.selectedYear),
            itemKey: `adv_doc:${isKian ? 'kian' : 'circulation'}:${savedKcId}`,
            title: `[${isKian ? '校内起案' : '顧問回覧'}] ${rec.title}（提出・決裁回収）`,
            dueDate: (isKian ? draftObj?.deadlineDate : '') || docDate || '',
            phase: 'kian',
            phaseLabel: '📋 校内起案・回覧'
          }).catch(() => {});
        }
        await loadAdvisorDocsData(true);
        renderView();
        showToast('保存しました', 'success');
      } catch (err) {
        showToast(`保存失敗：${err.message}`, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById('adv-kc-print')?.addEventListener('click', () => {
      const isKian = ADV_STATE.kianMode === 'kian';
      const html = isKian ? buildKianDocumentHTML(ADV_STATE.kianDraft, s) : buildCirculationHTML(ADV_STATE.circDraft, s);
      if (typeof printHtmlViaPrintRoot === 'function') printHtmlViaPrintRoot(html, isKian ? (ADV_STATE.kianDraft.subject || '起案用紙') : '顧問回覧表', { pageStyle: getAdvisorDocPageRuleCSS() });
      else window.print();
    });
    document.getElementById('adv-kc-drive')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      try {
        const isKian = ADV_STATE.kianMode === 'kian';
        const draftObj = isKian ? ADV_STATE.kianDraft : ADV_STATE.circDraft;
        const html = isKian ? buildKianDocumentHTML(draftObj, s) : buildCirculationHTML(draftObj, s);
        const fyReiwa = Number(ADV_STATE.selectedYear) - 2018;
        const fyLabel = fyReiwa >= 1 ? `令和${String(fyReiwa).replace(/[0-9]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0))}` : `${ADV_STATE.selectedYear}年度`;
        const baseName = isKian ? (draftObj.subject || '校内起案用紙') : (draftObj.title || '顧問回覧表');
        const fileName = `${fyLabel}_${String(baseName).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}.pdf`;
        showToast('PDFを生成してGoogleドライブへ保存中...', 'info');
        const res = await savePrintableHtmlPdfToDrive({ html, fileName, category: 'advisor_doc_pdf', subFolder: `${fyLabel}/顧問文書PDF`, fitSinglePage: true, marginMm: 10 });
        draftObj.drivePdfUrl = res.fileUrl;
        draftObj.driveFileName = res.fileName || fileName;
        const activeId = isKian ? ADV_STATE.kianDocId : ADV_STATE.circDocId;
        let dbWarn = false;
        if (activeId) {
          try {
            const updRes = await sb.from('advisor_documents').update({ payload: draftObj }).eq('id', activeId).select('id');
            assertAffectedRows(updRes, 1, '保存済み文書のDrive URL更新に失敗しました');
            const hit = (ADV_STATE.documents || []).find(doc => doc.id === activeId);
            if (hit) hit.payload = JSON.parse(JSON.stringify(draftObj));
          } catch (dbErr) {
            dbWarn = true;
            console.warn('[AdvisorDocs] Kian/Circ PDF saved to Drive but DB URL update failed:', dbErr);
          }
        }
        showToast(
          dbWarn
            ? `☁️ Drive保存は完了しましたが、履歴URLのDB反映に失敗しました（上書き保存で反映してください）`
            : `☁️ Googleドライブ（非公開）に保存しました：${res.fileName || fileName}`,
          dbWarn ? 'warn' : 'success'
        );
        renderView();
      } catch (err) {
        showToast(`Drive保存失敗：${err?.message || err}`, 'error');
      }
    }, { label: '⏳ PDF保存中...' }));
  }

  // --- 5. 保護者総会資料タブ ---
  if (ADV_STATE.subTab === 'assembly' && typeof bindParentAssemblySubTab === 'function') {
    bindParentAssemblySubTab(s);
  }
}

// ----------------------------------------------------------------------------
// 5. ビュー登録 ＆ ChoirPure 公開
// ----------------------------------------------------------------------------

if (typeof window !== 'undefined') {
  window.ChoirViews = window.ChoirViews || {};
  window.ChoirViews.advisorDocs = {
    title: '🔒 顧問事務・文書',
    render: renderAdvisorDocsView,
    bind: bindAdvisorDocsView
  };
  window.resetAdvisorDocsState = resetAdvisorDocsState;
  window.computeGradeFromCohort = computeGradeFromCohort;
  window.buildAdvisorRosterFromMembers = buildAdvisorRosterFromMembers;
  window.getLinkedAdvisorRoster = getLinkedAdvisorRoster;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    toWarekiDateText,
    computeGradeFromCohort,
    buildAdvisorRosterFromMembers,
    getLinkedAdvisorRoster,
    computeLecturerReceiptSummary,
    normalizeLecturerProfiles,
    normalizeCalendarMatchText,
    findLecturerProfileByName,
    getActiveSourcePlannedTxIds,
    buildLecturerSourceTxMeta,
    planLecturerSourceTxSettlement,
    applyAdvisorDocPrefillIfAny,
    enqueueLecturerVisitToCalendar,
    detectLecturerVisitsFromCalendar,
    groupUnpaidLecturerTransactions,
    getLecturerBookTypeShortLabel,
    buildLecturerSessionsFromTransactions,
    computeCollectionStats,
    getDefaultParentSenderMode,
    computeClubFeeBreakdown,
    buildParentBudgetTableHTML,
    buildParentFeeProposalHTML,
    buildParentDocumentHTML,
    buildLecturerReceiptHTML,
    buildKianDocumentHTML,
    buildCirculationHTML,
    buildCollectionPrintHTML
  });
}

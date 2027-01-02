/** ChoirLog Event Operations Pack Module */
// ============================================================================
// ChoirLog 機能モジュール：大会・行事テンプレート＆年度変数管理パック [v20.143]
//   - 年度変数・要項公開ウォッチ（初回要項公開日／出演要項発出日）
//   - Nコン：自由曲コンプライアンス＆動的タスク注入、公印5段階、
//           別紙2ビルダー＆A4印刷、12分刻み進行＆day_schedule逆算展開、
//           県本選（中1日）／関東甲信越ブロック段階アンロック
//   - コーラルフェスト：会場デフォルトメモ、聴講券集金シミュレーター＆会計/タスク連動
//   - 顧問専用機密（event_advisor_secrets）：別紙1連絡先・Teams情報・誤返信防止UI・口座/返金メモ
// 配置先：js/event_ops_pack.js
// ============================================================================

const EVENT_OPS_PACK_TYPE_LABELS = {
  ncon: '🏆 Nコン（神奈川県コンクール）',
  coral_fest: '🎶 コーラルフェスト（第2部ユース）',
  kobunren_chorus: '🎶 高文連・県高等学校合唱祭',
  club_trial: '📣 部活動体験（学校説明会連動）',
  generic: '📋 一般行事・大会'
};

const VALID_EVENT_OPS_PACK_TYPES = new Set(['ncon', 'coral_fest', 'kobunren_chorus', 'club_trial', 'generic']);

const GUIDELINE_WATCH_STATUS_LABELS = {
  not_checked: '未確認',
  watching: '監視中',
  initial_published: '初回要項公開済',
  final_confirmed: '出演要項確定'
};

const NCON_SEAL_STATUS_STEPS = [
  { key: 'not_started', label: '未着手' },
  { key: 'web_done', label: 'WEB入力済' },
  { key: 'kian_circulating', label: '校内起案・公印回覧中' },
  { key: 'principal_sealed', label: '校長公印押印済' },
  { key: 'mailed', label: '楽譜同封・郵送完了' }
];

const CORAL_FEST_DEFAULT_VENUE_MEMO = [
  '会場：清泉女学院講堂（JR大船駅南改札西口3番バス乗場より約7分・230円、4人揃えばタクシー推奨。定時・臨時バス時刻確認）。',
  '靴ルール：講堂・1階ロビー・地下トイレは外靴可。リハーサル教室（地下特別教室等）への移動時は講堂座席で上履きに履き替え必須。',
  '飲食ルール：地下ホール等の指定飲食場所ではビニールシート必要。',
  '山台：1段目高10cm（180cm×7枚）、2段目高35cm（180cm×6枚）、ピアノ下手固定。',
  '動線：客席→下手階段入場→演奏→上手階段より元の客席へ。録画係は「本番2団体前から録画席で準備」（会場内撮影禁止・自校のみ録画席で三脚撮影可）。'
].join('\n');

const DEFAULT_CORAL_FEST_TIERS = [
  { key: 'adult', label: '保護者・一般', unit_price: 1000, count: 0, note: '' },
  { key: 'student', label: '中高生', unit_price: 500, count: 0, note: '' },
  { key: 'elementary', label: '小学生', unit_price: 0, count: 0, note: '' },
  { key: 'preschool', label: '未就学児', unit_price: 0, count: 0, note: '2階席のみ' }
];

function inferEventOpsPackType(eventName, eventType = '') {
  if (String(eventType || '').trim() === 'meeting') return 'generic';
  const s = String(eventName || '').toLowerCase();
  if (/nコン|nhk|全国学校音楽コンクール/.test(s)) return 'ncon';
  if (/コーラルフェスト|ジュニア合唱祭|ジュニア＆ユース|ジュニアコーラル/.test(s)) return 'coral_fest';
  if (/高文連|高等学校合唱祭|高総文祭|派遣選考/.test(s)) return 'kobunren_chorus';
  if (/部活動体験|体験入部|学校説明会/.test(s)) return 'club_trial';
  return 'generic';
}

function computeClubTrialPrintSummary(vars = {}) {
  const toNonNegInt = (v, def = 0) => {
    if (v === '' || v === null || v === undefined) return def;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : def;
  };
  const students = toNonNegInt(vars?.expected_students_count, 0);
  const parents = toNonNegInt(vars?.expected_parents_count, 0);
  const spare = toNonNegInt(vars?.spare_copies_count, 10);
  return {
    students,
    parents,
    spare,
    requiredCopies: students + parents + spare
  };
}

function sanitizeMailtoEmail(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return /^[^\s<>'"?&#]+@[^\s<>'"?&#]+$/.test(s) ? s : '';
}

function eopParseHmToMin(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function eopFmtMinToHm(totalMin) {
  const n = Math.round(Number(totalMin));
  if (!Number.isFinite(n)) return '';
  const wrapped = ((n % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function clampAdvisorDueTime(hm, isEventDay = false) {
  const s = String(hm || '').trim();
  if (!s) return isEventDay ? '' : '09:00';
  const min = eopParseHmToMin(s);
  if (min === null) return isEventDay ? '' : '09:00';
  if (!isEventDay && min < 8 * 60 + 55) return '09:00';
  return eopFmtMinToHm(min);
}

function parseDurationMmSs(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) {
    const mm = Number(m[1]);
    const ss = Number(m[2]);
    if (ss >= 60) return null;
    return mm * 60 + ss;
  }
  const n = Number(s);
  if (Number.isFinite(n) && n >= 0) return Math.round(n);
  return null;
}

function formatDurationMmSs(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return '';
  const s = Math.max(0, Math.round(Number(sec)));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function getNconMoveTimingLabel(orderNum) {
  const n = Math.trunc(Number(orderNum));
  if (!Number.isFinite(n) || n < 1) return '';
  if (n <= 2) return '一般開場中';
  if (n <= 4) return '開会式中';
  if (n <= 8) return `${n - 4}番 終了後`;
  if (n === 9) return '7番 終了後';
  if (n <= 11) return '休憩中';
  if (n === 12) return '休憩終了時';
  return `${n - 4}番 終了後`;
}

function computeNconScheduleFromReception(receptionHm, opts = {}) {
  const baseMin = eopParseHmToMin(receptionHm);
  if (baseMin === null) return null;
  const orderNum = Number.isFinite(Number(opts.orderNum)) && Number(opts.orderNum) >= 1
    ? Math.trunc(Number(opts.orderNum))
    : null;
  return {
    orderNum,
    receptionTime: eopFmtMinToHm(baseMin),
    assemblyTime: eopFmtMinToHm(baseMin + 10),
    rehearsalStart: eopFmtMinToHm(baseMin + 17),
    rehearsalEnd: eopFmtMinToHm(baseMin + 29),
    stageStart: eopFmtMinToHm(baseMin + 39),
    stageEnd: eopFmtMinToHm(baseMin + 51),
    moveTimingLabel: opts.moveTimingLabel || (orderNum ? getNconMoveTimingLabel(orderNum) : '')
  };
}

function computeNconScheduleFromOrder(orderNum, opts = {}) {
  const n = Math.trunc(Number(orderNum));
  if (!Number.isFinite(n) || n < 1) return null;
  const firstReceptionHm = String(opts.firstReceptionHm || '12:26');
  const secondHalfReceptionHm = String(opts.secondHalfReceptionHm || '14:21');
  const breakAfterOrder = Number.isFinite(Number(opts.breakAfterOrder)) ? Math.trunc(Number(opts.breakAfterOrder)) : 8;
  const intervalMin = Number.isFinite(Number(opts.intervalMin)) ? Math.trunc(Number(opts.intervalMin)) : 12;

  const isSecondHalf = n > breakAfterOrder;
  const anchorMin = eopParseHmToMin(isSecondHalf ? secondHalfReceptionHm : firstReceptionHm);
  if (anchorMin === null) return null;
  const idx = isSecondHalf ? (n - (breakAfterOrder + 1)) : (n - 1);
  const receptionMin = anchorMin + intervalMin * idx;
  return computeNconScheduleFromReception(eopFmtMinToHm(receptionMin), {
    orderNum: n,
    moveTimingLabel: getNconMoveTimingLabel(n)
  });
}

function buildNconDayScheduleRows(nconTimes, customOpts = {}) {
  if (!nconTimes || !nconTimes.receptionTime) return [];
  const tRec = eopParseHmToMin(nconTimes.receptionTime);
  if (tRec === null) return [];
  const warmupOffset = Number.isFinite(Number(customOpts.warmupOffsetMin)) ? Number(customOpts.warmupOffsetMin) : 135;
  const lunchOffset = Number.isFinite(Number(customOpts.lunchOffsetMin)) ? Number(customOpts.lunchOffsetMin) : 75;
  const moveOffset = Number.isFinite(Number(customOpts.moveOffsetMin)) ? Number(customOpts.moveOffsetMin) : 35;
  const waitOffset = Number.isFinite(Number(customOpts.waitOffsetMin)) ? Number(customOpts.waitOffsetMin) : 15;
  const resultHm = String(customOpts.resultTime || '17:25');
  const tResult = eopParseHmToMin(resultHm) ?? (tRec + 260);
  const makeRow = (idSuffix, timeMin, kind, label, note = '') => ({
    id: `ncon_row_${idSuffix}`,
    time: eopFmtMinToHm(timeMin),
    kind,
    label,
    note,
    who: '',
    checks: []
  });

  const rows = [
    makeRow('meet', tRec - warmupOffset - 15, 'gather', '集合（学校または現地最寄駅）', '点呼・出欠確認・衣装/楽譜チェック'),
    makeRow('warmup', tRec - warmupOffset, 'practice', '声出し・最終合わせ（練習室）', '課題曲・自由曲のテンポ/入退場確認'),
    makeRow('lunch', tRec - lunchOffset, 'break', '昼食・着替え', '声帯ケア・衣装確認'),
    makeRow('move', tRec - moveOffset, 'move', 'ホールへ移動', '忘れ物ゼロ確認'),
    makeRow('wait', tRec - waitOffset, 'wait', '荷物置き場待機・最終確認', '譜めくり・伴奏者合流'),
    makeRow('reception', tRec, 'milestone', '最終受付（【別紙2】紙提出）', '顧問が会場受付へ提出・時刻厳守'),
    makeRow('assembly', tRec + 10, 'move', `集合・舞台袖へ移動${nconTimes.moveTimingLabel ? `（${nconTimes.moveTimingLabel}）` : ''}`, '静粛移動'),
    makeRow('rehearsal', tRec + 17, 'practice', `リハーサル（〜${nconTimes.rehearsalEnd} / 12分間）`, '立ち位置・響き・譜めくり確認'),
    makeRow('stage', tRec + 39, 'stage', `本番演奏（〜${nconTimes.stageEnd} / 12分間）`, '入退場込み12分枠'),
    makeRow('listen', tRec + 55, 'wait', '客席鑑賞・他校演奏・審査', 'マナー厳守'),
    makeRow('result', tResult, 'milestone', '全体講評・結果発表・全体合唱', '本選進出時は緊急連絡確認'),
    makeRow('dismiss', tResult + 40, 'dismiss', '講評用紙回収・解散', '忘れ物確認後、流れ解散')
  ];
  return rows;
}

function evaluateNconCompliance(comp = {}) {
  const freeSec = comp.free_duration_sec !== undefined && comp.free_duration_sec !== null && comp.free_duration_sec !== ''
    ? Number(comp.free_duration_sec)
    : parseDurationMmSs(comp.free_duration || '');
  let durationStatus = 'unset';
  let durationMessage = '演奏時間未入力（規定：5:00以内）';
  if (freeSec !== null && Number.isFinite(freeSec)) {
    if (freeSec > 300) {
      durationStatus = 'error';
      durationMessage = `5:00超過（${formatDurationMmSs(freeSec)}）：規定違反になります`;
    } else if (freeSec >= 285) {
      durationStatus = 'warn';
      durationMessage = `4:45以上（${formatDurationMmSs(freeSec)}）：本番での時間超過に注意`;
    } else {
      durationStatus = 'ok';
      durationMessage = `規定内（${formatDurationMmSs(freeSec)} / 5:00以内）`;
    }
  }

  const modified = Boolean(comp.arrangement_modified);
  const usesCopies = Boolean(comp.uses_copies);
  const requiredDynamicTasks = [];
  if (modified) {
    requiredDynamicTasks.push({
      key: 'ncon_dyn_arrangement_perm',
      title: '【最重要・審査対象外防止】著作者全員からの書面許諾取得＆「楽譜の許諾に関する報告書」添付',
      offset_days: -55,
      due_time: '09:00',
      owner_role: 'advisor',
      advisor_only: true,
      submit_method: 'mail',
      note: '小節カット・移調・省略・ボディパ等はすべて改変。申請中の状態では不可。全著作者の書面許諾を郵送時に添付'
    });
  }
  if (usesCopies) {
    requiredDynamicTasks.push({
      key: 'ncon_dyn_copy_perm',
      title: '【最重要】JASRAC複製許諾シール／出版元許諾書面の確認・添付',
      offset_days: -52,
      due_time: '09:00',
      owner_role: 'advisor',
      advisor_only: true,
      submit_method: 'mail',
      note: '絶版・未出版・委嘱曲・DL譜等でコピー使用時は複製許諾シールまたは書面許諾の添付必須'
    });
  }

  const sealStatus = NCON_SEAL_STATUS_STEPS.some(s => s.key === comp.seal_status)
    ? comp.seal_status
    : 'not_started';

  return {
    freeSec,
    durationStatus,
    durationMessage,
    arrangementModified: modified,
    usesCopies,
    rightsOrg: String(comp.rights_org || ''),
    sealStatus,
    trackingNo: String(comp.tracking_no || ''),
    requiredDynamicTasks
  };
}

function createEmptyAnnex2Sheet(stageLabel = '高等学校の部 予選') {
  return {
    division_label: stageLabel,
    order_num: '',
    comp_accompanist_count: 1,
    comp_pageturner_count: 1,
    comp_singers: 0,
    comp_member_ids: [],
    exit_count: 0,
    join_count: 0,
    accompanist_swap: '無',
    pageturner_swap: '無',
    free_accompanist_count: 1,
    free_pageturner_count: 1,
    free_singers: 0,
    free_member_ids: [],
    piano_lid: '半開',
    music_stand: '不要',
    podium: '要',
    special_notes: ''
  };
}

function normalizeAnnex2Sheet(raw, fallbackLabel = '高等学校の部 予選') {
  const base = createEmptyAnnex2Sheet(fallbackLabel);
  if (!raw || typeof raw !== 'object') return base;
  const toInt = (v, def = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : def;
  };
  return {
    division_label: String(raw.division_label || fallbackLabel).trim(),
    order_num: raw.order_num === '' || raw.order_num === null || raw.order_num === undefined ? '' : String(raw.order_num).trim(),
    comp_accompanist_count: toInt(raw.comp_accompanist_count, 0),
    comp_pageturner_count: toInt(raw.comp_pageturner_count, 0),
    comp_singers: toInt(raw.comp_singers, 0),
    comp_member_ids: Array.isArray(raw.comp_member_ids) ? raw.comp_member_ids.map(String).filter(Boolean) : [],
    exit_count: toInt(raw.exit_count, 0),
    join_count: toInt(raw.join_count, 0),
    accompanist_swap: raw.accompanist_swap === '有' ? '有' : '無',
    pageturner_swap: raw.pageturner_swap === '有' ? '有' : '無',
    free_accompanist_count: toInt(raw.free_accompanist_count, 0),
    free_pageturner_count: toInt(raw.free_pageturner_count, 0),
    free_singers: toInt(raw.free_singers, 0),
    free_member_ids: Array.isArray(raw.free_member_ids) ? raw.free_member_ids.map(String).filter(Boolean) : [],
    piano_lid: ['全開', '半開', '小開'].includes(String(raw.piano_lid || '')) ? String(raw.piano_lid) : '半開',
    music_stand: raw.music_stand === '要' ? '要' : '不要',
    podium: raw.podium === '不要' ? '不要' : '要',
    special_notes: String(raw.special_notes || '').trim()
  };
}

function validateAnnex2Roster(sheet) {
  const s = normalizeAnnex2Sheet(sheet);
  const errors = [];
  const warnings = [];
  const expectedFree = s.comp_singers - s.exit_count + s.join_count;
  const swapTotal = s.exit_count + s.join_count;
  const swapMax = Math.max(s.exit_count, s.join_count);

  if (s.comp_singers > 40) errors.push(`課題曲の歌唱人数が規定上限（40人）を超えています（現在 ${s.comp_singers}人）`);
  if (s.free_singers > 40) errors.push(`自由曲の歌唱人数が規定上限（40人）を超えています（現在 ${s.free_singers}人）`);
  if (swapMax > 15) {
    errors.push(`曲間入れ替え人数が規定上限（15人）を超えています（退場 ${s.exit_count}人 / 追加 ${s.join_count}人）`);
  } else if (swapTotal > 15) {
    warnings.push(`退場＋追加の延べ人数が15人を超えています（退場 ${s.exit_count}＋追加 ${s.join_count}＝${swapTotal}人）。大会要項のカウント定義を再確認してください`);
  }
  if (expectedFree !== s.free_singers) {
    errors.push(`人数計算が一致しません：課題曲(${s.comp_singers}) − 退場(${s.exit_count}) ＋ 追加(${s.join_count}) ＝ ${expectedFree} ≠ 自由曲(${s.free_singers})`);
  }
  return {
    ok: errors.length === 0,
    expectedFree,
    swapTotal,
    errors,
    warnings
  };
}

function duplicateAnnex2PrelimToFinal(rosterData) {
  const src = normalizeAnnex2Sheet(rosterData?.prelim, '高等学校の部 予選');
  return {
    ...(rosterData && typeof rosterData === 'object' ? rosterData : {}),
    prelim: src,
    final: {
      ...src,
      division_label: '高等学校の部 本選',
      order_num: ''
    }
  };
}

function computeCoralFestTicketSummary(ticketData = {}) {
  const rawTiers = Array.isArray(ticketData?.tiers) && ticketData.tiers.length
    ? ticketData.tiers
    : DEFAULT_CORAL_FEST_TIERS;
  const tiers = rawTiers.map((t, idx) => {
    const unitPrice = Math.max(0, Math.trunc(Number(t.unit_price) || 0));
    const count = Math.max(0, Math.trunc(Number(t.count) || 0));
    return {
      key: String(t.key || `tier_${idx + 1}`),
      label: String(t.label || '区分'),
      unit_price: unitPrice,
      count,
      note: String(t.note || ''),
      subtotal: unitPrice * count
    };
  });
  const totalTickets = tiers.reduce((sum, t) => sum + t.count, 0);
  const totalCollectionYen = tiers.reduce((sum, t) => sum + t.subtotal, 0);
  const organizerTransferYen = ticketData?.transfer_override !== undefined && ticketData?.transfer_override !== null && String(ticketData.transfer_override).trim() !== ''
    ? Math.max(0, Math.trunc(Number(ticketData.transfer_override) || 0))
    : totalCollectionYen;
  const alreadyPaidYen = Math.max(0, Math.trunc(Number(ticketData?.already_paid_yen) || 0));
  const diffYen = alreadyPaidYen - organizerTransferYen;
  return {
    tiers,
    totalTickets,
    totalCollectionYen,
    organizerTransferYen,
    alreadyPaidYen,
    diffYen,
    needsRefund: diffYen > 0,
    refundDone: Boolean(ticketData?.refund_done),
    internalDeadline: String(ticketData?.internal_deadline || ''),
    memo: String(ticketData?.memo || '')
  };
}

function createDefaultEventOperationPack(eventObj) {
  const ev = eventObj || {};
  const packType = inferEventOpsPackType(ev.name, ev.eventType);
  const fy = typeof getFiscalYearFromDateStr === 'function'
    ? getFiscalYearFromDateStr(ev.date || '')
    : new Date().getFullYear();
  return {
    event_id: String(ev.id || ''),
    fiscal_year: fy,
    pack_type: packType,
    unlocked_stages: ['prelim'],
    variable_fields: {
      guideline_watch_status: 'not_checked',
      first_guideline_published_at: '',
      final_guideline_date: '',
      // Nコン向け
      comp_song_title: '',
      free_song_title: '',
      ncon_block: '',
      ncon_order_num: '',
      ncon_reception_time: '',
      ncon_final_date: '',
      ncon_block_date: '',
      ncon_briefing_datetime: '',
      ncon_result_pdf_url: '',
      // コーラルフェスト向け
      lecturer_name: '',
      joint_song_title: '',
      joint_score_publisher: '',
      joint_score_payment_memo: '',
      cf_order_info: '',
      cf_rehearsal_timing: '',
      // 高文連向け
      kobunren_dispatch_entry: false,
      kobunren_award_qualifying: false,
      kobunren_music_cohorts: '',
      kobunren_intro_text: '',
      kobunren_piano_use: '有',
      kobunren_photo_staff_count: 2,
      kobunren_charter_bus: '無',
      kobunren_flyer_count: '',
      // 部活動体験向け
      trial_datetime_text: '',
      venue_note: '',
      expected_students_count: 0,
      expected_parents_count: 0,
      spare_copies_count: 10,
      public_breakdown_note: '',
      archive_folder_url: '',
      handover_event_id: '',
      venue_memo: packType === 'coral_fest' ? CORAL_FEST_DEFAULT_VENUE_MEMO : ''
    },
    compliance_data: {
      free_song_title: '',
      free_duration: '',
      rights_org: '',
      arrangement_modified: false,
      uses_copies: false,
      seal_status: 'not_started',
      tracking_no: '',
      note: ''
    },
    stage_roster_data: {
      prelim: createEmptyAnnex2Sheet('高等学校の部 予選'),
      final: createEmptyAnnex2Sheet('高等学校の部 本選')
    },
    ticket_counter_data: {
      tiers: DEFAULT_CORAL_FEST_TIERS.map(t => ({ ...t })),
      already_paid_yen: 0,
      refund_done: false,
      internal_deadline: '',
      memo: ''
    }
  };
}

function getEventOperationPack(eventObj) {
  const evId = String(eventObj?.id || '');
  const def = createDefaultEventOperationPack(eventObj);
  const stored = (typeof db !== 'undefined' && db?.eventOperationPacks && evId)
    ? db.eventOperationPacks[evId]
    : null;
  if (!stored) return def;
  return {
    ...def,
    ...stored,
    variable_fields: { ...def.variable_fields, ...(stored.variable_fields || {}) },
    compliance_data: { ...def.compliance_data, ...(stored.compliance_data || {}) },
    stage_roster_data: {
      prelim: normalizeAnnex2Sheet(stored.stage_roster_data?.prelim, '高等学校の部 予選'),
      final: normalizeAnnex2Sheet(stored.stage_roster_data?.final, '高等学校の部 本選')
    },
    ticket_counter_data: {
      ...def.ticket_counter_data,
      ...(stored.ticket_counter_data || {}),
      tiers: Array.isArray(stored.ticket_counter_data?.tiers) && stored.ticket_counter_data.tiers.length
        ? stored.ticket_counter_data.tiers.map(t => ({ ...t }))
        : DEFAULT_CORAL_FEST_TIERS.map(t => ({ ...t }))
    },
    unlocked_stages: Array.isArray(stored.unlocked_stages) && stored.unlocked_stages.length
      ? stored.unlocked_stages
      : ['prelim']
  };
}

function getEventAdvisorSecrets(eventObj) {
  const evId = String(eventObj?.id || '');
  const empty = {
    event_id: evId,
    fiscal_year: typeof getFiscalYearFromDateStr === 'function' ? getFiscalYearFromDateStr(eventObj?.date || '') : new Date().getFullYear(),
    secret_fields: {
      annex1_school_name: '',
      annex1_advisor_name: '',
      annex1_mobile_phone: '',
      annex1_notes: '',
      secretariat_name: '',
      secretariat_phone: '',
      secretariat_email: '',
      secretariat_warning: '一斉配信元アドレス・メーリングリスト（ML）への直接返信厳禁。必ず提出・問合せ専用アドレスを使用してください。',
      teams_url: '',
      teams_meeting_id: '',
      teams_passcode: '',
      ncon_box_recording_url: '',
      bank_memo: '',
      accompanist_fee_memo: '',
      refund_memo: '',
      classroom_guideline_url: '',
      classroom_roster_url: '',
      hp_request_url: '',
      classroom_memo: ''
    }
  };
  if (typeof isAdvisor === 'function' && !isAdvisor()) return empty;
  const stored = (typeof db !== 'undefined' && db?.eventAdvisorSecrets && evId)
    ? db.eventAdvisorSecrets[evId]
    : null;
  if (!stored) return empty;
  return {
    ...empty,
    ...stored,
    secret_fields: { ...empty.secret_fields, ...(stored.secret_fields || {}) }
  };
}

function renderAnnex2PrintHTML(ev, pack, schoolName = '', stageKey = 'prelim') {
  const sheet = normalizeAnnex2Sheet(
    pack?.stage_roster_data?.[stageKey],
    stageKey === 'final' ? '高等学校の部 本選' : '高等学校の部 予選'
  );
  const escFn = typeof esc === 'function' ? esc : (v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));
  const safeSchool = String(schoolName || '').trim() || '（学校名未入力）';
  return `
    <div class="ap-a4-page ncon-annex2-sheet">
      <div class="ncon-a2-head">
        <p class="ncon-a2-sub">【別紙2】当日会場受付 提出用</p>
        <h2 class="ncon-a2-title">当日最終確認表（${escFn(sheet.division_label)}）</h2>
        <p class="ncon-a2-event">${escFn(ev?.name || '')} ／ ${escFn(ev?.date || '')}</p>
      </div>
      <table class="ncon-a2-table">
        <tbody>
          <tr>
            <th style="width:24%">部門・ステージ</th>
            <td style="width:42%">${escFn(sheet.division_label)}</td>
            <th style="width:16%">演奏順</th>
            <td style="width:18%; text-align:center; font-size:13pt; font-weight:800;">${escFn(sheet.order_num || '—')}</td>
          </tr>
          <tr>
            <th>学校名</th>
            <td colspan="3" style="font-size:11.5pt; font-weight:800;">${escFn(safeSchool)}</td>
          </tr>
        </tbody>
      </table>
      <table class="ncon-a2-table" style="margin-top:14px;">
        <tbody>
          <tr>
            <th rowspan="2" style="width:20%">課題曲</th>
            <th style="width:26%">伴奏</th>
            <th style="width:26%">譜めくり</th>
            <th style="width:28%">歌唱人数（最大40人）</th>
          </tr>
          <tr>
            <td class="ncon-a2-num">${sheet.comp_accompanist_count} 人</td>
            <td class="ncon-a2-num">${sheet.comp_pageturner_count} 人</td>
            <td class="ncon-a2-num">${sheet.comp_singers} 人</td>
          </tr>
          <tr>
            <th rowspan="2">曲間入れ替え<br><span style="font-size:8pt;font-weight:600;">（上限15人）</span></th>
            <th>課題曲後 退場人数</th>
            <th>自由曲から 追加人数</th>
            <th>伴奏 ／ 譜めくり 交代</th>
          </tr>
          <tr>
            <td class="ncon-a2-num">${sheet.exit_count} 人</td>
            <td class="ncon-a2-num">${sheet.join_count} 人</td>
            <td style="text-align:center; font-weight:700;">伴奏：${escFn(sheet.accompanist_swap)} ／ 譜めくり：${escFn(sheet.pageturner_swap)}</td>
          </tr>
          <tr>
            <th rowspan="2">自由曲</th>
            <th>伴奏者</th>
            <th>譜めくり</th>
            <th>歌唱人数（最大40人）</th>
          </tr>
          <tr>
            <td class="ncon-a2-num">${sheet.free_accompanist_count} 人</td>
            <td class="ncon-a2-num">${sheet.free_pageturner_count} 人</td>
            <td class="ncon-a2-num">${sheet.free_singers} 人</td>
          </tr>
        </tbody>
      </table>
      <table class="ncon-a2-table" style="margin-top:14px;">
        <tbody>
          <tr>
            <th style="width:24%">ピアノのふた</th>
            <td style="width:26%; text-align:center; font-weight:800;">${['全開', '半開', '小開'].map(v => `${sheet.piano_lid === v ? '◉' : '○'} ${v}`).join('　')}</td>
            <th style="width:24%">譜面台</th>
            <td style="width:26%; text-align:center; font-weight:800;">${['要', '不要'].map(v => `${sheet.music_stand === v ? '◉' : '○'} ${v}`).join('　')}</td>
          </tr>
          <tr>
            <th>指揮台</th>
            <td colspan="3" style="text-align:left; font-weight:800; padding-left:14px;">${['要', '不要'].map(v => `${sheet.podium === v ? '◉' : '○'} ${v}`).join('　　')}</td>
          </tr>
          <tr>
            <th style="height:120px;">特記事項<br><span style="font-size:8pt;font-weight:600;">（打楽器・配慮等）</span></th>
            <td colspan="3" style="vertical-align:top; padding:10px; white-space:pre-wrap;">${escFn(sheet.special_notes || '')}</td>
          </tr>
        </tbody>
      </table>
      <p style="margin-top:16px; font-size:8.5pt; color:#334155;">※ 計算確認：課題曲(${sheet.comp_singers}) − 退場(${sheet.exit_count}) ＋ 追加(${sheet.join_count}) ＝ ${sheet.comp_singers - sheet.exit_count + sheet.join_count}人 ／ 自由曲 ${sheet.free_singers}人</p>
      <p style="margin-top:8px; font-size:8.5pt; color:#334155;">※ 当日、予備を含め2部印刷して会場受付へ紙で提出してください。</p>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// Supabase 保存ヘルパー（マイグレーション未適用時は丁寧に案内）
// ----------------------------------------------------------------------------
function isEventOpsMissingTableError(err) {
  const s = String(err?.code || '') + ' ' + String(err?.message || '');
  return /42P01|PGRST205|event_operation_packs|event_advisor_secrets|does not exist/i.test(s);
}

async function saveEventOperationPack(eventObj, patch) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof canManageAdminTasks === 'function' && !canManageAdminTasks()) {
    throw new Error('大会運用パックの編集権限がありません（顧問・部長・副部長のみ）');
  }
  const cur = getEventOperationPack(eventObj);
  const nextPackType = VALID_EVENT_OPS_PACK_TYPES.has(patch.pack_type) ? patch.pack_type : cur.pack_type;
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  const mergedVars = { ...cur.variable_fields, ...(patch.variable_fields || {}) };
  // 説明会録画URLは顧問専用機密（event_advisor_secrets）へ隔離するため公開側では常に除去
  delete mergedVars.ncon_box_recording_url;
  if (!isAdv) {
    // pack_type 変更経由での上書きバイパスを防ぐため、顧問確定フィールドは種別に関わらず常に既存値で温存
    mergedVars.expected_students_count = Number(cur.variable_fields?.expected_students_count) || 0;
    mergedVars.expected_parents_count = Number(cur.variable_fields?.expected_parents_count) || 0;
    mergedVars.spare_copies_count = cur.variable_fields?.spare_copies_count !== undefined && cur.variable_fields?.spare_copies_count !== ''
      ? Math.max(0, Math.trunc(Number(cur.variable_fields.spare_copies_count) || 0))
      : 10;
    mergedVars.kobunren_award_qualifying = Boolean(cur.variable_fields?.kobunren_award_qualifying);
  }
  const next = {
    event_id: String(eventObj.id),
    fiscal_year: Number(patch.fiscal_year || cur.fiscal_year) || cur.fiscal_year,
    pack_type: nextPackType,
    unlocked_stages: Array.isArray(patch.unlocked_stages) ? patch.unlocked_stages : cur.unlocked_stages,
    variable_fields: mergedVars,
    compliance_data: { ...cur.compliance_data, ...(patch.compliance_data || {}) },
    stage_roster_data: patch.stage_roster_data
      ? {
          prelim: normalizeAnnex2Sheet(patch.stage_roster_data.prelim ?? cur.stage_roster_data.prelim, '高等学校の部 予選'),
          final: normalizeAnnex2Sheet(patch.stage_roster_data.final ?? cur.stage_roster_data.final, '高等学校の部 本選')
        }
      : cur.stage_roster_data,
    ticket_counter_data: patch.ticket_counter_data
      ? { ...cur.ticket_counter_data, ...patch.ticket_counter_data }
      : cur.ticket_counter_data,
    updated_by: currentUser?.id || null,
    updated_at: new Date().toISOString()
  };

  const { data, error } = await sb
    .from('event_operation_packs')
    .upsert(next, { onConflict: 'event_id' })
    .select('*')
    .single();
  if (error) {
    if (isEventOpsMissingTableError(error)) {
      db._eventOpsMigrationMissing = true;
      throw new Error('DBマイグレーション（20261231040000_v20_143_event_ops_templates.sql）が未適用です');
    }
    throw error;
  }
  db.eventOperationPacks = db.eventOperationPacks || {};
  db.eventOperationPacks[next.event_id] = data || next;
  return data || next;
}

async function saveEventAdvisorSecrets(eventObj, secretFieldsPatch) {
  if (!sb) throw new Error('データベース未接続です');
  if (typeof isAdvisor === 'function' && !isAdvisor()) {
    throw new Error('顧問専用機密情報は顧問のみ保存できます');
  }
  const cur = getEventAdvisorSecrets(eventObj);
  const next = {
    event_id: String(eventObj.id),
    fiscal_year: cur.fiscal_year,
    secret_fields: { ...cur.secret_fields, ...(secretFieldsPatch || {}) },
    updated_by: currentUser?.id || null,
    updated_at: new Date().toISOString()
  };
  const { data, error } = await sb
    .from('event_advisor_secrets')
    .upsert(next, { onConflict: 'event_id' })
    .select('*')
    .single();
  if (error) {
    if (isEventOpsMissingTableError(error)) {
      db._eventOpsMigrationMissing = true;
      throw new Error('DBマイグレーション（20261231040000_v20_143_event_ops_templates.sql）が未適用です');
    }
    throw error;
  }
  db.eventAdvisorSecrets = db.eventAdvisorSecrets || {};
  db.eventAdvisorSecrets[next.event_id] = data || next;
  return data || next;
}

// ----------------------------------------------------------------------------
// イベントカード内 コンパクトサマリーバー
// ----------------------------------------------------------------------------
function renderEventOpsSummaryBarHTML(ev) {
  if (!ev || !ev.id) return '';
  const pack = getEventOperationPack(ev);
  const stored = Boolean(db?.eventOperationPacks?.[ev.id]);
  const vars = pack.variable_fields || {};
  const isNcon = pack.pack_type === 'ncon';
  const isCf = pack.pack_type === 'coral_fest';
  const isKb = pack.pack_type === 'kobunren_chorus';
  const isCt = pack.pack_type === 'club_trial';
  if (!stored && !isNcon && !isCf && !isKb && !isCt) {
    if (!(typeof canManageAdminTasks === 'function' && canManageAdminTasks())) return '';
  }

  const watchLabel = GUIDELINE_WATCH_STATUS_LABELS[vars.guideline_watch_status] || '未確認';
  const chips = [];
  if (!isCt && vars.first_guideline_published_at) chips.push(`要項公開 ${vars.first_guideline_published_at}`);
  if (isNcon) {
    if (vars.ncon_order_num) chips.push(`出演順 ${vars.ncon_order_num}番`);
    const comp = evaluateNconCompliance(pack.compliance_data);
    const sealLbl = NCON_SEAL_STATUS_STEPS.find(s => s.key === comp.sealStatus)?.label || '未着手';
    chips.push(`公印: ${sealLbl}`);
    if (comp.durationStatus === 'error') chips.push('⚠️ 自由曲5分超過');
  } else if (isCf) {
    if (vars.lecturer_name) chips.push(`講師: ${vars.lecturer_name}`);
    const tSum = computeCoralFestTicketSummary(pack.ticket_counter_data);
    if (tSum.totalTickets > 0) chips.push(`聴講券 ${tSum.totalTickets}枚 / ¥${tSum.totalCollectionYen.toLocaleString()}`);
  } else if (isKb) {
    chips.push(vars.kobunren_dispatch_entry ? '派遣選考：有' : '派遣選考：無');
    const introLen = String(vars.kobunren_intro_text || '').length;
    chips.push(`紹介文 ${introLen}/250字`);
    if (typeof formatMusicDeptCohortsLabel === 'function') {
      chips.push(`対象: ${formatMusicDeptCohortsLabel(pack.fiscal_year, vars.kobunren_music_cohorts)}`);
    }
  } else if (isCt) {
    const pSum = computeClubTrialPrintSummary(vars);
    chips.push(`中学生 ${pSum.students}名 / 保護者 ${pSum.parents}名`);
    chips.push(`🖨️ 必要印刷 ${pSum.requiredCopies}部`);
    if (vars.venue_note) chips.push(`教室: ${String(vars.venue_note).slice(0, 18)}`);
  }

  const openBtnLabel = isCt ? '📣 体験サマリー・人数ボード' : '📋 大会運用・年度変数';
  const openTab = isCt ? 'trial' : (isKb ? 'kobunren' : 'vars');

  return `
    <div class="p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-extrabold">${esc(EVENT_OPS_PACK_TYPE_LABELS[pack.pack_type] || '大会運用')}</span>
          ${!isCt ? `<span class="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-indigo-900 text-[9px] font-extrabold">要項：${esc(watchLabel)}</span>` : ''}
          ${chips.map(c => `<span class="px-1.5 py-0.5 rounded bg-white/90 text-slate-800 text-[9px] font-bold">${esc(c)}</span>`).join('')}
        </div>
      </div>
      <button type="button" data-ev-open-ops="${esc(ev.id)}" data-ev-open-ops-tab="${esc(openTab)}"
        class="ev-open-ops-btn min-h-[44px] sm:min-h-[32px] px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-indigo-900 text-white text-[10px] font-extrabold shrink-0 transition">
        ${esc(openBtnLabel)}
      </button>
    </div>
  `;
}

function bindEventOpsActions(scopeEl = document) {
  scopeEl.querySelectorAll('.ev-open-ops-btn').forEach(btn => {
    if (btn.dataset.eopBound === '1') return;
    btn.dataset.eopBound = '1';
    btn.addEventListener('click', () => {
      const eid = btn.dataset.evOpenOps || '';
      const tab = btn.dataset.evOpenOpsTab || 'vars';
      if (eid) openEventOpsPackModal(eid, tab);
    });
  });
}

// ----------------------------------------------------------------------------
// 大会運用・年度変数パック モーダルUI
// ----------------------------------------------------------------------------
async function openEventOpsPackModal(eventId, initialTab = 'vars') {
  const ev = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).find(e => String(e.id) === String(eventId));
  if (!ev) {
    showToast('対象の本番が見つかりません', 'error');
    return;
  }
  if (typeof loadLazyGroupOnce === 'function') {
    await loadLazyGroupOnce('eventOps');
  }
  const canEdit = typeof canManageAdminTasks === 'function' && canManageAdminTasks();
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  const draftPack = JSON.parse(JSON.stringify(getEventOperationPack(ev)));
  const draftSecrets = JSON.parse(JSON.stringify(getEventAdvisorSecrets(ev)));
  let activeTab = initialTab;
  let activeAnnex2Stage = 'prelim';

  const getTabButtons = () => {
    const tabs = [{ id: 'vars', label: '📝 年度変数・要項' }];
    if (draftPack.pack_type === 'ncon') {
      tabs.push({ id: 'ncon', label: '🏆 規定・別紙2・進行' });
    } else if (draftPack.pack_type === 'coral_fest') {
      tabs.push({ id: 'coral', label: '🎟️ 聴講券・会場' });
    } else if (draftPack.pack_type === 'kobunren_chorus') {
      tabs.push({ id: 'kobunren', label: '🎶 高文連・紹介文' });
    } else if (draftPack.pack_type === 'club_trial') {
      tabs.push({ id: 'trial', label: '📣 サマリー・印刷部数' });
    }
    if (isAdv) tabs.push({ id: 'secret', label: '🔒 顧問機密' });
    return tabs;
  };

  const renderBody = root => {
    const tabs = getTabButtons();
    if (!tabs.some(t => t.id === activeTab)) activeTab = 'vars';
    const vars = draftPack.variable_fields;
    const comp = draftPack.compliance_data;
    const compEval = evaluateNconCompliance(comp);
    const ann = normalizeAnnex2Sheet(
      draftPack.stage_roster_data[activeAnnex2Stage],
      activeAnnex2Stage === 'final' ? '高等学校の部 本選' : '高等学校の部 予選'
    );
    const annVal = validateAnnex2Roster(ann);
    const nconTimes = vars.ncon_reception_time
      ? computeNconScheduleFromReception(vars.ncon_reception_time, { orderNum: Number(vars.ncon_order_num) || null })
      : (vars.ncon_order_num ? computeNconScheduleFromOrder(Number(vars.ncon_order_num)) : null);
    const ticketSum = computeCoralFestTicketSummary(draftPack.ticket_counter_data);
    const sec = draftSecrets.secret_fields;
    const dis = canEdit ? '' : 'disabled';

    const tabBarHtml = `
      <div class="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl overflow-x-auto no-scrollbar">
        ${tabs.map(t => `
          <button type="button" data-eop-tab="${t.id}"
            class="eop-tab-btn min-h-[44px] sm:min-h-[34px] flex-1 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition ${activeTab === t.id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
            ${esc(t.label)}
          </button>
        `).join('')}
      </div>
    `;

    let panelHtml = '';
    if (activeTab === 'vars') {
      panelHtml = `
        <div class="space-y-3">
          ${db._eventOpsMigrationMissing ? `
            <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-950">
              ⚠️ DBマイグレーション <code>20261231040000_v20_143_event_ops_templates.sql</code> を実行するまで保存はできません。
            </div>
          ` : ''}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-1">パック種別</label>
              <select id="eop-pack-type" ${dis} class="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="ncon" ${draftPack.pack_type === 'ncon' ? 'selected' : ''}>🏆 Nコン</option>
                <option value="coral_fest" ${draftPack.pack_type === 'coral_fest' ? 'selected' : ''}>🎶 コーラルフェスト</option>
                <option value="kobunren_chorus" ${draftPack.pack_type === 'kobunren_chorus' ? 'selected' : ''}>🎶 高文連・県高等学校合唱祭</option>
                <option value="club_trial" ${draftPack.pack_type === 'club_trial' ? 'selected' : ''}>📣 部活動体験</option>
                <option value="generic" ${draftPack.pack_type === 'generic' ? 'selected' : ''}>📋 一般行事</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-1">要項公開ウォッチ状況</label>
              <select id="eop-watch-status" ${dis} class="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                ${Object.entries(GUIDELINE_WATCH_STATUS_LABELS).map(([k, lbl]) => `<option value="${k}" ${vars.guideline_watch_status === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-1">初回要項公開日（翌年補正メモ）</label>
              <input id="eop-first-pub" type="date" ${dis} value="${esc(vars.first_guideline_published_at || '')}"
                class="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-1">出演要項・タイムテーブル発出日</label>
              <input id="eop-final-pub" type="date" ${dis} value="${esc(vars.final_guideline_date || '')}"
                class="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
          </div>

          ${draftPack.pack_type === 'ncon' ? `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <p class="text-[11px] font-extrabold text-slate-800">🏆 Nコン 年度変数</p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input id="eop-comp-song" type="text" ${dis} placeholder="課題曲名" value="${esc(vars.comp_song_title || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-free-song" type="text" ${dis} placeholder="自由曲名" value="${esc(vars.free_song_title || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-ncon-block" type="text" ${dis} placeholder="出場ブロック（例：予選A）" value="${esc(vars.ncon_block || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-ncon-order" type="number" min="1" max="30" ${dis} placeholder="出演順" value="${esc(vars.ncon_order_num || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <div>
                  <label class="block text-[9px] font-bold text-slate-500 mb-0.5">県本選日程（目安）</label>
                  <input id="eop-ncon-final-date" type="date" ${dis} value="${esc(vars.ncon_final_date || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                </div>
                <div>
                  <label class="block text-[9px] font-bold text-slate-500 mb-0.5">ブロック大会日程（目安）</label>
                  <input id="eop-ncon-block-date" type="date" ${dis} value="${esc(vars.ncon_block_date || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                </div>
              </div>
              <input id="eop-ncon-brief-dt" type="text" ${dis} placeholder="説明会・抽選会日時（例：6月中旬 16:30〜）" value="${esc(vars.ncon_briefing_datetime || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <input id="eop-ncon-pdf-url" type="url" ${dis} placeholder="演奏順PDF URL" value="${esc(vars.ncon_result_pdf_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              ${safeHttpUrl(vars.ncon_result_pdf_url) ? `<a href="${esc(safeHttpUrl(vars.ncon_result_pdf_url))}" target="_blank" rel="noopener noreferrer" class="inline-block text-[11px] font-extrabold text-indigo-700 underline">↗ 演奏順PDFを開く</a>` : ''}
            </div>
            ${canEdit ? `
              <div class="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-2">
                <p class="text-[11px] font-extrabold text-amber-950">🔓 段階アンロック（進出決定時に緊急タスクを展開）</p>
                <div class="flex flex-wrap gap-2">
                  <button type="button" id="eop-unlock-final-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-[11px] font-extrabold">
                    🎉 予選通過（県本選タスクを展開）
                  </button>
                  <button type="button" id="eop-unlock-block-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">
                    🏆 県本選突破（ブロックタスクを展開）
                  </button>
                </div>
              </div>
            ` : ''}
          ` : ''}

          ${draftPack.pack_type === 'coral_fest' ? `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <p class="text-[11px] font-extrabold text-slate-800">🎶 コーラルフェスト 年度変数</p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input id="eop-cf-lecturer" type="text" ${dis} placeholder="招聘講師名（未定・発表後記入）" value="${esc(vars.lecturer_name || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-cf-joint-song" type="text" ${dis} placeholder="ユース合同合唱曲名" value="${esc(vars.joint_song_title || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-cf-pub" type="text" ${dis} placeholder="合同曲 出版社・手配元" value="${esc(vars.joint_score_publisher || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <input id="eop-cf-order" type="text" ${dis} placeholder="出演順・本番時刻" value="${esc(vars.cf_order_info || '')}" class="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <input id="eop-cf-rehearsal" type="text" ${dis} placeholder="リハ移動タイミング（例：後半休憩開始時に移動・出演順〇番前に着席）" value="${esc(vars.cf_rehearsal_timing || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <textarea id="eop-cf-pay-memo" rows="2" ${dis} placeholder="合同曲決済ルート＆申込フォームとの食い違い注意メモ" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">${esc(vars.joint_score_payment_memo || '')}</textarea>
            </div>
          ` : ''}

          <div>
            <label class="block text-[10px] font-extrabold text-slate-700 mb-1">会場・運用デフォルトメモ</label>
            <textarea id="eop-venue-memo" rows="3" ${dis} class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium leading-relaxed">${esc(vars.venue_memo || '')}</textarea>
          </div>
        </div>
      `;
    } else if (activeTab === 'ncon') {
      panelHtml = `
        <div class="space-y-3">
          <!-- 自由曲コンプライアンス＆公印トラッカー -->
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">⚖️ 自由曲コンプライアンス＆公印トラッカー</p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input id="eop-c-time" type="text" ${dis} placeholder="演奏時間 mm:ss（例 4:38）" value="${esc(comp.free_duration || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <select id="eop-c-rights" ${dis} class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <option value="" ${!comp.rights_org ? 'selected' : ''}>著作権管理団体</option>
                <option value="JASRAC" ${comp.rights_org === 'JASRAC' ? 'selected' : ''}>JASRAC</option>
                <option value="NexTone" ${comp.rights_org === 'NexTone' ? 'selected' : ''}>NexTone</option>
                <option value="その他・自己管理" ${comp.rights_org === 'その他・自己管理' ? 'selected' : ''}>その他・自己管理</option>
              </select>
              <select id="eop-c-seal" ${dis} class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                ${NCON_SEAL_STATUS_STEPS.map(st => `<option value="${st.key}" ${compEval.sealStatus === st.key ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}
              </select>
            </div>
            <p class="text-[11px] font-extrabold px-2.5 py-1.5 rounded-xl ${compEval.durationStatus === 'error' ? 'bg-rose-100 text-rose-900' : (compEval.durationStatus === 'warn' ? 'bg-amber-100 text-amber-950' : 'bg-emerald-50 text-emerald-900')}">${esc(compEval.durationMessage)}</p>
            <div class="flex flex-wrap gap-3 text-[11px] font-bold text-slate-800">
              <label class="inline-flex items-center gap-1.5"><input id="eop-c-mod" type="checkbox" ${dis} ${comp.arrangement_modified ? 'checked' : ''} class="rounded text-rose-600"><span>改変あり（カット/移調/省略/動作追加）</span></label>
              <label class="inline-flex items-center gap-1.5"><input id="eop-c-copy" type="checkbox" ${dis} ${comp.uses_copies ? 'checked' : ''} class="rounded text-amber-600"><span>コピー使用あり（絶版/委嘱/DL譜）</span></label>
            </div>
            <input id="eop-c-track" type="text" ${dis} placeholder="郵送追跡番号メモ（書留・レターパック等）" value="${esc(comp.tracking_no || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            ${(compEval.requiredDynamicTasks.length && isAdv) ? `
              <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5">
                <p class="text-[10px] font-extrabold text-rose-900">🚨 必須の緊急タスク（${compEval.requiredDynamicTasks.length}件）</p>
                ${compEval.requiredDynamicTasks.map(dt => `<p class="text-[10px] text-rose-800">・${esc(dt.title)}</p>`).join('')}
                <button type="button" id="eop-inject-dyn-btn" class="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold">
                  ＋ 事務タスクへ自動追加
                </button>
              </div>
            ` : ''}
          </section>

          <!-- 12分刻み進行シミュレーター -->
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">⏱️ 当日12分刻み進行＆しおり逆算</p>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">演奏順から自動算出</label>
                <input id="eop-ncon-order-calc" type="number" min="1" max="20" ${dis} value="${esc(vars.ncon_order_num || '')}" placeholder="例：4" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">最終受付時刻（手動上書き可）</label>
                <input id="eop-ncon-rec-time" type="time" ${dis} value="${esc(vars.ncon_reception_time || nconTimes?.receptionTime || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
            </div>
            ${nconTimes ? `
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-extrabold">
                <div class="p-2 rounded-xl bg-white border border-slate-200"><span class="text-[9px] text-slate-500 block">最終受付</span>${esc(nconTimes.receptionTime)}</div>
                <div class="p-2 rounded-xl bg-white border border-slate-200"><span class="text-[9px] text-slate-500 block">集合移動</span>${esc(nconTimes.assemblyTime)} <span class="text-[9px] text-indigo-700">${esc(nconTimes.moveTimingLabel)}</span></div>
                <div class="p-2 rounded-xl bg-white border border-slate-200"><span class="text-[9px] text-slate-500 block">リハ(12分)</span>${esc(nconTimes.rehearsalStart)}〜${esc(nconTimes.rehearsalEnd)}</div>
                <div class="p-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950"><span class="text-[9px] text-indigo-700 block">本番(12分)</span>${esc(nconTimes.stageStart)}〜${esc(nconTimes.stageEnd)}</div>
              </div>
              ${canEdit ? `<button type="button" id="eop-apply-day-sched-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-navy-950 text-[11px] font-extrabold">🗓️ 当日予定（day_schedule）へ逆算反映</button>` : ''}
            ` : '<p class="text-[11px] text-slate-500">演奏順または最終受付時刻を入力すると自動計算します。</p>'}
          </section>

          <!-- 別紙2 ステージ編成ビルダー＆A4印刷 -->
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-xs font-extrabold text-slate-900">📄 【別紙2】当日最終確認表ビルダー</p>
              <div class="flex items-center gap-1">
                <button type="button" data-a2-stage="prelim" class="eop-a2-stage-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${activeAnnex2Stage === 'prelim' ? 'bg-navy-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}">予選用</button>
                <button type="button" data-a2-stage="final" class="eop-a2-stage-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${activeAnnex2Stage === 'final' ? 'bg-navy-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}">本選用</button>
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div><label class="block text-[9px] font-bold text-slate-500">演奏順</label><input id="a2-order" type="text" ${dis} value="${esc(ann.order_num)}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">課題曲 歌唱</label><input id="a2-c-sing" type="number" min="0" ${dis} value="${ann.comp_singers}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">課題曲 伴奏</label><input id="a2-c-acc" type="number" min="0" ${dis} value="${ann.comp_accompanist_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">課題曲 譜めくり</label><input id="a2-c-pt" type="number" min="0" ${dis} value="${ann.comp_pageturner_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">曲間退場</label><input id="a2-exit" type="number" min="0" ${dis} value="${ann.exit_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">自由曲追加</label><input id="a2-join" type="number" min="0" ${dis} value="${ann.join_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">自由曲 歌唱</label><input id="a2-f-sing" type="number" min="0" ${dis} value="${ann.free_singers}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">自由曲 伴奏</label><input id="a2-f-acc" type="number" min="0" ${dis} value="${ann.free_accompanist_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">自由曲 譜めくり</label><input id="a2-f-pt" type="number" min="0" ${dis} value="${ann.free_pageturner_count}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"></div>
              <div><label class="block text-[9px] font-bold text-slate-500">ピアノのふた</label><select id="a2-lid" ${dis} class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"><option value="半開" ${ann.piano_lid === '半開' ? 'selected' : ''}>半開(基本)</option><option value="全開" ${ann.piano_lid === '全開' ? 'selected' : ''}>全開</option><option value="小開" ${ann.piano_lid === '小開' ? 'selected' : ''}>小開</option></select></div>
              <div><label class="block text-[9px] font-bold text-slate-500">伴奏交代</label><select id="a2-acc-sw" ${dis} class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"><option value="無" ${ann.accompanist_swap === '無' ? 'selected' : ''}>無</option><option value="有" ${ann.accompanist_swap === '有' ? 'selected' : ''}>有</option></select></div>
              <div><label class="block text-[9px] font-bold text-slate-500">譜めくり交代</label><select id="a2-pt-sw" ${dis} class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"><option value="無" ${ann.pageturner_swap === '無' ? 'selected' : ''}>無</option><option value="有" ${ann.pageturner_swap === '有' ? 'selected' : ''}>有</option></select></div>
              <div><label class="block text-[9px] font-bold text-slate-500">譜面台</label><select id="a2-stand" ${dis} class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"><option value="不要" ${ann.music_stand === '不要' ? 'selected' : ''}>不要</option><option value="要" ${ann.music_stand === '要' ? 'selected' : ''}>要</option></select></div>
              <div><label class="block text-[9px] font-bold text-slate-500">指揮台</label><select id="a2-podium" ${dis} class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 font-bold"><option value="要" ${ann.podium === '要' ? 'selected' : ''}>要</option><option value="不要" ${ann.podium === '不要' ? 'selected' : ''}>不要</option></select></div>
            </div>
            <textarea id="a2-notes" rows="2" ${dis} placeholder="特記事項（打楽器・椅子・配慮事項など）" class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(ann.special_notes)}</textarea>
            <div class="p-2 rounded-xl text-[11px] font-bold ${annVal.ok ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' : 'bg-rose-50 text-rose-900 border border-rose-200'}">
              ${annVal.ok ? `✅ 整合OK（規定40人・入替15人以内／自由曲算出=${annVal.expectedFree}人）` : annVal.errors.map(err => `❌ ${esc(err)}`).join('<br>')}
              ${annVal.warnings.map(w => `<div class="text-amber-800 mt-1">⚠️ ${esc(w)}</div>`).join('')}
            </div>
            <div class="flex flex-wrap gap-2">
              ${canEdit ? `<button type="button" id="a2-dup-final-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-[11px] font-extrabold">📋 予選→本選へ複製</button>` : ''}
              <button type="button" id="a2-print-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">🖨️ 別紙2をA4印刷</button>
            </div>
          </section>
        </div>
      `;
    } else if (activeTab === 'coral') {
      panelHtml = `
        <div class="space-y-3">
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">🎟️ 聴講券・集金カウンター</p>
            <div class="space-y-1.5">
              ${ticketSum.tiers.map((t, idx) => `
                <div class="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-xl border border-slate-200 text-xs">
                  <div class="col-span-5 min-w-0">
                    <p class="font-extrabold text-slate-900 truncate">${esc(t.label)}</p>
                    ${t.note ? `<p class="text-[9px] text-slate-500">${esc(t.note)}</p>` : ''}
                  </div>
                  <div class="col-span-3">
                    <input type="number" min="0" data-cf-price="${idx}" ${dis} value="${t.unit_price}" aria-label="${esc(t.label)} 単価" class="eop-cf-tier-inp w-full px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-right font-bold">
                  </div>
                  <div class="col-span-2">
                    <input type="number" min="0" data-cf-count="${idx}" ${dis} value="${t.count}" aria-label="${esc(t.label)} 枚数" class="eop-cf-tier-inp w-full px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-right font-bold">
                  </div>
                  <div class="col-span-2 text-right font-extrabold text-slate-800 text-[11px]">¥${t.subtotal.toLocaleString()}</div>
                </div>
              `).join('')}
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                <span class="text-[9px] font-bold text-indigo-700 block">合計枚数 / 部内集金計</span>
                <span class="font-extrabold text-indigo-950">${ticketSum.totalTickets}枚 ／ ¥${ticketSum.totalCollectionYen.toLocaleString()}</span>
              </div>
              <div class="p-2.5 rounded-xl bg-white border border-slate-200">
                <label class="text-[9px] font-bold text-slate-500 block">既振込額（返金確認用）</label>
                <input id="eop-cf-paid" type="number" min="0" ${dis} value="${ticketSum.alreadyPaidYen}" class="w-full px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-xs font-extrabold">
              </div>
            </div>
            ${ticketSum.needsRefund ? `
              <div class="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-extrabold text-rose-900 flex items-center justify-between gap-2 flex-wrap">
                <span>⚠️ 差額返金確認あり：¥${ticketSum.diffYen.toLocaleString()}</span>
                <label class="inline-flex items-center gap-1"><input id="eop-cf-refund-done" type="checkbox" ${dis} ${ticketSum.refundDone ? 'checked' : ''} class="rounded text-rose-600"><span>返金確認済</span></label>
              </div>
            ` : ''}
            <div class="flex flex-wrap gap-2">
              ${isAdv ? `<button type="button" id="eop-cf-sync-task-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">📋 顧問振込タスクへ金額反映</button>` : ''}
              ${isAdv ? `<button type="button" id="eop-cf-add-acc-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">💴 会計管理へ支払予定を記帳</button>` : ''}
            </div>
          </section>
          <section class="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
            <p class="text-xs font-extrabold text-amber-950">🏟️ 会場・山台・上履きルールメモ</p>
            <p class="text-[11px] text-amber-950 whitespace-pre-wrap leading-relaxed">${esc(vars.venue_memo || CORAL_FEST_DEFAULT_VENUE_MEMO)}</p>
          </section>
        </div>
      `;
    } else if (activeTab === 'kobunren') {
      const cohortsPh = typeof formatMusicDeptCohortsLabel === 'function' ? formatMusicDeptCohortsLabel(draftPack.fiscal_year) : '7・8・9期生';
      const introLen = String(vars.kobunren_intro_text || '').length;
      panelHtml = `
        <div class="space-y-3">
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p class="text-xs font-extrabold text-slate-900">🎶 高文連・県高等学校合唱祭 設定</p>
            <div class="flex flex-col gap-1.5 text-xs font-bold text-slate-800">
              <label class="inline-flex items-center gap-2 cursor-pointer">
                <input id="eop-kb-dispatch" type="checkbox" ${dis} ${vars.kobunren_dispatch_entry ? 'checked' : ''} class="rounded text-indigo-600">
                <span>全国高総文祭 派遣選考エントリーあり（当日12:00 楽譜原本3部提出）</span>
              </label>
              ${isAdv ? `
                <label class="inline-flex items-center gap-2 cursor-pointer">
                  <input id="eop-kb-award" type="checkbox" ${vars.kobunren_award_qualifying ? 'checked' : ''} class="rounded text-amber-600">
                  <span>🔒 上位・全国相当結果の表彰対応あり（管理職報告・Classroom原本回収）</span>
                </label>
              ` : ''}
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">対象 音楽科3学年期生（表彰回収案内用）</label>
                <input id="eop-kb-cohorts" type="text" ${dis} placeholder="${esc(cohortsPh)}" value="${esc(vars.kobunren_music_cohorts || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">定演チラシ持参部数メモ</label>
                <input id="eop-kb-flyer" type="text" ${dis} placeholder="例：150部（梱包済）" value="${esc(vars.kobunren_flyer_count || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">ピアノ使用</label>
                <select id="eop-kb-piano" ${dis} class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                  <option value="有" ${(vars.kobunren_piano_use || '有') === '有' ? 'selected' : ''}>有</option>
                  <option value="無" ${vars.kobunren_piano_use === '無' ? 'selected' : ''}>無</option>
                </select>
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">撮影人数（最大2名・後方指定席のみ）</label>
                <input id="eop-kb-photo" type="number" min="0" max="2" ${dis} value="${vars.kobunren_photo_staff_count !== undefined && vars.kobunren_photo_staff_count !== '' ? Number(vars.kobunren_photo_staff_count) : 2}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">貸切バス利用</label>
                <select id="eop-kb-bus" ${dis} class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                  <option value="無" ${(vars.kobunren_charter_bus || '無') === '無' ? 'selected' : ''}>無</option>
                  <option value="有" ${vars.kobunren_charter_bus === '有' ? 'selected' : ''}>有</option>
                </select>
              </div>
            </div>
            <div>
              <div class="flex items-center justify-between gap-2 mb-0.5">
                <label class="text-[9px] font-bold text-slate-600">入場アナウンス用 自校紹介文（250字程度）</label>
                <span id="eop-kb-intro-cnt" class="text-[10px] font-extrabold ${introLen > 270 ? 'text-rose-600' : 'text-indigo-700'}">${introLen} / 250字</span>
              </div>
              <textarea id="eop-kb-intro" rows="4" ${dis} placeholder="舞台確認Googleフォームに提出する自校紹介文を保存できます" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs leading-relaxed">${esc(vars.kobunren_intro_text || '')}</textarea>
            </div>
            ${canEdit && (vars.kobunren_dispatch_entry || (isAdv && vars.kobunren_award_qualifying)) ? `
              <button type="button" id="eop-kb-merge-cond-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-navy-950 text-[11px] font-extrabold">
                🧩 条件付きタスク（派遣選考・表彰）を事務タスクへ重複なし追加
              </button>
            ` : ''}
          </section>
        </div>
      `;
    } else if (activeTab === 'trial') {
      const pSum = computeClubTrialPrintSummary(vars);
      const countDis = isAdv ? '' : 'disabled';
      panelHtml = `
        <div class="space-y-3">
          <div class="p-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm flex items-center justify-between gap-2 flex-wrap">
            <div>
              <p class="text-[10px] font-bold opacity-90">🖨️ 必要印刷部数（自動計算）</p>
              <p id="eop-ct-req-total" class="text-lg font-extrabold leading-tight">計 ${pSum.requiredCopies} 部</p>
              <p id="eop-ct-req-detail" class="text-[10px] font-bold opacity-90">中学生 ${pSum.students} ＋ 保護者 ${pSum.parents} ＋ 予備 ${pSum.spare}</p>
            </div>
            <button type="button" id="eop-ct-handover-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-white/95 hover:bg-white text-indigo-900 text-[11px] font-extrabold shrink-0">
              📚 前回の広報資産・振り返り
            </button>
          </div>

          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p class="text-xs font-extrabold text-slate-900">📣 生徒公開サマリーボード</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">開催日時メモ</label>
                <input id="eop-ct-datetime" type="text" ${dis} placeholder="例：8/29(土) 13:30〜15:00" value="${esc(vars.trial_datetime_text || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
              <div>
                <label class="block text-[9px] font-bold text-slate-600 mb-0.5">使用教室・控室</label>
                <input id="eop-ct-venue" type="text" ${dis} placeholder="例：音楽室・第1パート練習室" value="${esc(vars.venue_note || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <p class="text-[10px] font-extrabold text-slate-700">想定人数（${isAdv ? '顧問編集可' : '🔒 顧問がClassroom名簿から更新'}）</p>
              </div>
              <div class="grid grid-cols-3 gap-2">
                <div>
                  <label class="block text-[9px] font-bold text-slate-500">中学生（名）</label>
                  <input id="eop-ct-students" type="number" min="0" ${countDis} value="${pSum.students}" class="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold disabled:opacity-70">
                </div>
                <div>
                  <label class="block text-[9px] font-bold text-slate-500">保護者（名）</label>
                  <input id="eop-ct-parents" type="number" min="0" ${countDis} value="${pSum.parents}" class="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold disabled:opacity-70">
                </div>
                <div>
                  <label class="block text-[9px] font-bold text-slate-500">予備（部）</label>
                  <input id="eop-ct-spare" type="number" min="0" ${countDis} value="${pSum.spare}" class="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold disabled:opacity-70">
                </div>
              </div>
            </div>
            <div>
              <label class="block text-[9px] font-bold text-slate-600 mb-0.5">経験者／初心者・リピーター内訳メモ（⚠️ 氏名・中学校名など個人情報厳禁）</label>
              <textarea id="eop-ct-breakdown" rows="2" ${dis} placeholder="例：経験者多め、8月リピーター数名予定" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(vars.public_breakdown_note || '')}</textarea>
            </div>
            <div>
              <label class="block text-[9px] font-bold text-slate-600 mb-0.5">広報資料アーカイブ DriveフォルダURL</label>
              <input id="eop-ct-drive" type="url" ${dis} placeholder="https://drive.google.com/drive/folders/..." value="${esc(vars.archive_folder_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              ${safeHttpUrl(vars.archive_folder_url) ? `<a href="${esc(safeHttpUrl(vars.archive_folder_url))}" target="_blank" rel="noopener noreferrer" class="inline-block mt-1 text-[11px] font-extrabold text-indigo-700 underline">↗ 広報Driveフォルダを開く</a>` : ''}
            </div>
          </section>
        </div>
      `;
    } else if (activeTab === 'secret' && isAdv) {
      const crKeywords = Array.isArray(window.DEFAULT_CLASSROOM_SEARCH_KEYWORDS) && window.DEFAULT_CLASSROOM_SEARCH_KEYWORDS.length
        ? window.DEFAULT_CLASSROOM_SEARCH_KEYWORDS
        : ['部活動体験', '学校説明会', '希望者名簿', '会場割当', 'HP掲載依頼', '実施要項'];
      panelHtml = `
        <div class="space-y-3">
          <div class="p-2.5 rounded-2xl bg-rose-50 border border-rose-300 text-[11px] font-bold text-rose-900">
            🔒 このタブの内容は RLS（<code>event_advisor_secrets</code>）で顧問アカウントのみ閲覧・編集できます。
          </div>
          ${draftPack.pack_type === 'club_trial' ? `
            <section class="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-2">
              <p class="text-xs font-extrabold text-indigo-950">🔎 Classroom探索・個人情報分離ブリッジ（顧問専用）</p>
              <div class="flex flex-wrap gap-1.5">
                ${crKeywords.map(kw => `<button type="button" data-eop-copy-kw="${esc(kw)}" class="eop-copy-kw-btn min-h-[36px] px-2.5 py-1 rounded-full bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[11px] font-extrabold">📋 ${esc(kw)}</button>`).join('')}
              </div>
              <input id="eop-s-cr-guide" type="url" placeholder="Classroom実施要項URL" value="${esc(sec.classroom_guideline_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <input id="eop-s-cr-roster" type="url" placeholder="Classroom希望者名簿URL（非公開）" value="${esc(sec.classroom_roster_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <input id="eop-s-hp-req" type="url" placeholder="学校HP掲載申請URL" value="${esc(sec.hp_request_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <textarea id="eop-s-cr-memo" rows="2" placeholder="Classroom確認メモ・名簿配慮事項（生徒画面には出ません）" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(sec.classroom_memo || '')}</textarea>
            </section>
          ` : ''}
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">📞 事務局窓口＆誤返信防止</p>
            <p class="p-2 rounded-xl bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-950">⚠️ ${esc(sec.secretariat_warning)}</p>
            <input id="eop-s-org" type="text" placeholder="事務局名称" value="${esc(sec.secretariat_name || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div class="flex gap-1">
                <input id="eop-s-tel" type="tel" placeholder="事務局電話番号" value="${esc(sec.secretariat_phone || '')}" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <button type="button" id="eop-copy-tel" class="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl bg-slate-200 text-[10px] font-extrabold shrink-0">コピー</button>
              </div>
              <div class="flex gap-1">
                <input id="eop-s-mail" type="email" placeholder="提出・問合せ専用メール" value="${esc(sec.secretariat_email || '')}" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                <button type="button" id="eop-copy-mail" class="min-h-[44px] sm:min-h-[34px] px-2.5 rounded-xl bg-indigo-100 text-indigo-900 text-[10px] font-extrabold shrink-0">コピー</button>
              </div>
            </div>
            ${sanitizeMailtoEmail(sec.secretariat_email) ? `<a href="mailto:${esc(sanitizeMailtoEmail(sec.secretariat_email))}" class="inline-block text-[11px] font-extrabold text-indigo-700 underline">✉️ メーラーを起動</a>` : ''}
          </section>
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">💻 オンライン説明会・Teams／録画情報</p>
            <input id="eop-s-teams" type="url" placeholder="Teams会議URL" value="${esc(sec.teams_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            <div class="grid grid-cols-2 gap-2">
              <input id="eop-s-tid" type="text" placeholder="会議ID" value="${esc(sec.teams_meeting_id || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <input id="eop-s-tpw" type="text" placeholder="パスコード" value="${esc(sec.teams_passcode || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <input id="eop-s-box" type="url" placeholder="説明会録画アーカイブURL（BOX等）" value="${esc(sec.ncon_box_recording_url || vars.ncon_box_recording_url || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </section>
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">🆘 【別紙1】緊急連絡先（顧問専用）</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input id="eop-s-school" type="text" placeholder="学校名" value="${esc(sec.annex1_school_name || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <input id="eop-s-advname" type="text" placeholder="担当者名（顧問）" value="${esc(sec.annex1_advisor_name || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <input id="eop-s-mobile" type="tel" placeholder="当日緊急連絡先（携帯番号）" value="${esc(sec.annex1_mobile_phone || '')}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            <textarea id="eop-s-a1note" rows="2" placeholder="運営に事前共有すべき配慮事項" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(sec.annex1_notes || '')}</textarea>
          </section>
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <p class="text-xs font-extrabold text-slate-900">🏦 振込口座・謝礼・返金メモ（顧問専用）</p>
            <textarea id="eop-s-bank" rows="2" placeholder="事務局口座・出版社口座の区別メモ" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(sec.bank_memo || '')}</textarea>
            <textarea id="eop-s-accfee" rows="2" placeholder="外部伴奏者謝礼・交通費メモ" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(sec.accompanist_fee_memo || '')}</textarea>
            <textarea id="eop-s-refund" rows="2" placeholder="返金確認・精算メモ" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium">${esc(sec.refund_memo || '')}</textarea>
          </section>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold text-slate-900 truncate">📋 大会運用・年度変数パック</h3>
            <p class="text-[11px] font-bold text-indigo-800 truncate">${esc(ev.date || '')} ${esc(ev.name || '')}</p>
          </div>
          <button type="button" data-close-modal="1" class="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 text-slate-600 font-bold shrink-0">×</button>
        </div>
        ${tabBarHtml}
        <div id="eop-panel-body">${panelHtml}</div>
        <div class="sticky bottom-0 z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 bg-white flex items-center justify-between gap-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
          <button type="button" data-close-modal="1" class="min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button>
          ${canEdit ? `<button type="button" id="eop-save-btn" class="min-h-[44px] sm:min-h-[36px] flex-1 px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">💾 保存する</button>` : ''}
        </div>
      </div>
    `;

    // タブ切替
    root.querySelectorAll('.eop-tab-btn').forEach(btn => btn.addEventListener('click', () => {
      activeTab = btn.dataset.eopTab || 'vars';
      renderBody(root);
    }));

    // 年度変数バインド
    root.querySelector('#eop-pack-type')?.addEventListener('change', e => {
      draftPack.pack_type = e.target.value;
      if (draftPack.pack_type === 'coral_fest' && !draftPack.variable_fields.venue_memo) {
        draftPack.variable_fields.venue_memo = CORAL_FEST_DEFAULT_VENUE_MEMO;
      }
      renderBody(root);
    });
    const bindVal = (sel, obj, key, cb) => {
      root.querySelector(sel)?.addEventListener('input', e => {
        obj[key] = e.target.value;
        if (cb) cb(e.target.value);
      });
      root.querySelector(sel)?.addEventListener('change', e => {
        obj[key] = e.target.value;
        if (cb) cb(e.target.value);
      });
    };
    bindVal('#eop-watch-status', vars, 'guideline_watch_status');
    bindVal('#eop-first-pub', vars, 'first_guideline_published_at');
    bindVal('#eop-final-pub', vars, 'final_guideline_date');
    bindVal('#eop-comp-song', vars, 'comp_song_title');
    bindVal('#eop-free-song', vars, 'free_song_title', v => { comp.free_song_title = v; });
    bindVal('#eop-ncon-block', vars, 'ncon_block');
    bindVal('#eop-ncon-order', vars, 'ncon_order_num');
    bindVal('#eop-ncon-final-date', vars, 'ncon_final_date');
    bindVal('#eop-ncon-block-date', vars, 'ncon_block_date');
    bindVal('#eop-ncon-brief-dt', vars, 'ncon_briefing_datetime');
    bindVal('#eop-ncon-pdf-url', vars, 'ncon_result_pdf_url');
    bindVal('#eop-cf-lecturer', vars, 'lecturer_name');
    bindVal('#eop-cf-joint-song', vars, 'joint_song_title');
    bindVal('#eop-cf-pub', vars, 'joint_score_publisher');
    bindVal('#eop-cf-order', vars, 'cf_order_info');
    bindVal('#eop-cf-rehearsal', vars, 'cf_rehearsal_timing');
    bindVal('#eop-cf-pay-memo', vars, 'joint_score_payment_memo');
    bindVal('#eop-venue-memo', vars, 'venue_memo');

    // 高文連バインド
    root.querySelector('#eop-kb-dispatch')?.addEventListener('change', e => { vars.kobunren_dispatch_entry = e.target.checked; renderBody(root); });
    root.querySelector('#eop-kb-award')?.addEventListener('change', e => { vars.kobunren_award_qualifying = e.target.checked; renderBody(root); });
    bindVal('#eop-kb-cohorts', vars, 'kobunren_music_cohorts');
    bindVal('#eop-kb-flyer', vars, 'kobunren_flyer_count');
    bindVal('#eop-kb-piano', vars, 'kobunren_piano_use');
    const clampPhotoCount = rawVal => Math.min(2, Math.max(0, Math.trunc(Number(rawVal) || 0)));
    root.querySelector('#eop-kb-photo')?.addEventListener('input', e => { vars.kobunren_photo_staff_count = clampPhotoCount(e.target.value); });
    root.querySelector('#eop-kb-photo')?.addEventListener('change', e => { vars.kobunren_photo_staff_count = clampPhotoCount(e.target.value); });
    bindVal('#eop-kb-bus', vars, 'kobunren_charter_bus');
    root.querySelector('#eop-kb-intro')?.addEventListener('input', e => {
      vars.kobunren_intro_text = e.target.value;
      const cntEl = root.querySelector('#eop-kb-intro-cnt');
      if (cntEl) {
        const len = e.target.value.length;
        cntEl.textContent = `${len} / 250字`;
        cntEl.className = `text-[10px] font-extrabold ${len > 270 ? 'text-rose-600' : 'text-indigo-700'}`;
      }
    });
    root.querySelector('#eop-kb-merge-cond-btn')?.addEventListener('click', async e => {
      if (typeof window.mergeConditionalTemplateSubtasksForEvent !== 'function') {
        showToast('事務タスク連携機能が未読込です', 'error');
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await window.mergeConditionalTemplateSubtasksForEvent(ev.id, {
          dispatch: Boolean(vars.kobunren_dispatch_entry),
          award: Boolean(isAdv && vars.kobunren_award_qualifying),
          musicCohortsText: vars.kobunren_music_cohorts || ''
        });
      } catch (err) {
        showToast(`追加エラー：${err?.message || err}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // 部活動体験バインド
    bindVal('#eop-ct-datetime', vars, 'trial_datetime_text');
    bindVal('#eop-ct-venue', vars, 'venue_note');
    bindVal('#eop-ct-breakdown', vars, 'public_breakdown_note');
    bindVal('#eop-ct-drive', vars, 'archive_folder_url');
    if (isAdv) {
      const updateTrialPrintSummaryDOM = () => {
        const pSum = computeClubTrialPrintSummary(vars);
        const totalEl = root.querySelector('#eop-ct-req-total');
        const detailEl = root.querySelector('#eop-ct-req-detail');
        if (totalEl) totalEl.textContent = `計 ${pSum.requiredCopies} 部`;
        if (detailEl) detailEl.textContent = `中学生 ${pSum.students} ＋ 保護者 ${pSum.parents} ＋ 予備 ${pSum.spare}`;
      };
      const bindNonNegCount = (sel, key) => {
        const handler = e => {
          vars[key] = Math.max(0, Math.trunc(Number(e.target.value) || 0));
          updateTrialPrintSummaryDOM();
        };
        const el = root.querySelector(sel);
        el?.addEventListener('input', handler);
        el?.addEventListener('change', handler);
      };
      bindNonNegCount('#eop-ct-students', 'expected_students_count');
      bindNonNegCount('#eop-ct-parents', 'expected_parents_count');
      bindNonNegCount('#eop-ct-spare', 'spare_copies_count');
    }
    root.querySelector('#eop-ct-handover-btn')?.addEventListener('click', () => {
      openClubTrialHandoverModal(ev.id);
    });

    // 段階アンロック
    root.querySelector('#eop-unlock-final-btn')?.addEventListener('click', async () => {
      if (typeof openAdminTaskTemplateModal !== 'function') return;
      const baseDate = vars.ncon_final_date || (typeof offsetDateISO === 'function' ? offsetDateISO(3, ev.date) : ev.date);
      if (!draftPack.unlocked_stages.includes('final')) draftPack.unlocked_stages.push('final');
      if (canEdit && !db._eventOpsMigrationMissing) {
        try { await saveEventOperationPack(ev, draftPack); } catch (_) {}
      }
      openAdminTaskTemplateModal({
        eventId: ev.id,
        eventName: `${ev.name}（県本選）`,
        baseDate,
        templateKey: 'ncon_kanagawa_final',
        redirectToAdminTasks: true
      });
    });
    root.querySelector('#eop-unlock-block-btn')?.addEventListener('click', async () => {
      if (typeof openAdminTaskTemplateModal !== 'function') return;
      const baseDate = vars.ncon_block_date || (typeof offsetDateISO === 'function' ? offsetDateISO(35, ev.date) : ev.date);
      if (!draftPack.unlocked_stages.includes('block')) draftPack.unlocked_stages.push('block');
      if (canEdit && !db._eventOpsMigrationMissing) {
        try { await saveEventOperationPack(ev, draftPack); } catch (_) {}
      }
      openAdminTaskTemplateModal({
        eventId: ev.id,
        eventName: `${ev.name}（ブロック大会）`,
        baseDate,
        templateKey: 'ncon_kanto_block',
        redirectToAdminTasks: true
      });
    });

    // Nコン コンプライアンス
    bindVal('#eop-c-time', comp, 'free_duration');
    root.querySelector('#eop-c-time')?.addEventListener('change', () => renderBody(root));
    bindVal('#eop-c-rights', comp, 'rights_org');
    bindVal('#eop-c-seal', comp, 'seal_status');
    bindVal('#eop-c-track', comp, 'tracking_no');
    root.querySelector('#eop-c-mod')?.addEventListener('change', e => { comp.arrangement_modified = e.target.checked; renderBody(root); });
    root.querySelector('#eop-c-copy')?.addEventListener('change', e => { comp.uses_copies = e.target.checked; renderBody(root); });
    root.querySelector('#eop-inject-dyn-btn')?.addEventListener('click', async () => {
      if (typeof window.injectDynamicAdminSubtasksForEvent !== 'function') {
        showToast('事務タスク連携機能が未読込です', 'error');
        return;
      }
      const evEval = evaluateNconCompliance(comp);
      await window.injectDynamicAdminSubtasksForEvent(ev.id, evEval.requiredDynamicTasks, {
        baseDate: ev.date,
        eventName: ev.name
      });
    });

    // Nコン 12分刻み進行
    root.querySelector('#eop-ncon-order-calc')?.addEventListener('change', e => {
      vars.ncon_order_num = e.target.value;
      const calc = computeNconScheduleFromOrder(Number(e.target.value));
      if (calc) vars.ncon_reception_time = calc.receptionTime;
      renderBody(root);
    });
    root.querySelector('#eop-ncon-rec-time')?.addEventListener('change', e => {
      vars.ncon_reception_time = e.target.value;
      renderBody(root);
    });
    root.querySelector('#eop-apply-day-sched-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const calc = vars.ncon_reception_time
        ? computeNconScheduleFromReception(vars.ncon_reception_time, { orderNum: Number(vars.ncon_order_num) || null })
        : computeNconScheduleFromOrder(Number(vars.ncon_order_num));
      if (!calc) return;
      if (Array.isArray(ev.daySchedule?.timeline) && ev.daySchedule.timeline.length > 0 && typeof openConfirmDialog === 'function') {
        const ok = await openConfirmDialog({
          title: '当日予定の上書き確認',
          message: `既存の当日予定タイムライン（${ev.daySchedule.timeline.length}件）を、Nコン12分刻み進行から逆算した内容で上書きしますか？`,
          confirmLabel: '上書きする',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
      }
      const rows = buildNconDayScheduleRows(calc);
      const nextDs = {
        ...(ev.daySchedule && typeof ev.daySchedule === 'object' ? ev.daySchedule : {}),
        timeline: rows,
        gatherTime: rows[0]?.time || '',
        stageTime: calc.stageStart,
        dismissTime: rows[rows.length - 1]?.time || ''
      };
      try {
        await saveSingleEventInSupabase({ ...ev, daySchedule: nextDs }, { expectedUpdatedAt: ev.updatedAt || null });
        showToast('🗓️ 12分刻み進行から当日予定を反映しました！', 'success');
      } catch (err) {
        showToast(`当日予定の反映エラー：${err?.message || err}`, 'error');
      }
    }));

    // 別紙2
    root.querySelectorAll('.eop-a2-stage-btn').forEach(btn => btn.addEventListener('click', () => {
      activeAnnex2Stage = btn.dataset.a2Stage === 'final' ? 'final' : 'prelim';
      renderBody(root);
    }));
    const bindAnn = (sel, key, isNum = false) => {
      const el = root.querySelector(sel);
      if (!el) return;
      const handler = () => {
        draftPack.stage_roster_data[activeAnnex2Stage][key] = isNum ? Math.max(0, Math.trunc(Number(el.value) || 0)) : el.value;
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', () => { handler(); renderBody(root); });
    };
    bindAnn('#a2-order', 'order_num', false);
    bindAnn('#a2-c-sing', 'comp_singers', true);
    bindAnn('#a2-c-acc', 'comp_accompanist_count', true);
    bindAnn('#a2-c-pt', 'comp_pageturner_count', true);
    bindAnn('#a2-exit', 'exit_count', true);
    bindAnn('#a2-join', 'join_count', true);
    bindAnn('#a2-f-sing', 'free_singers', true);
    bindAnn('#a2-f-acc', 'free_accompanist_count', true);
    bindAnn('#a2-f-pt', 'free_pageturner_count', true);
    bindAnn('#a2-lid', 'piano_lid', false);
    bindAnn('#a2-acc-sw', 'accompanist_swap', false);
    bindAnn('#a2-pt-sw', 'pageturner_swap', false);
    bindAnn('#a2-stand', 'music_stand', false);
    bindAnn('#a2-podium', 'podium', false);
    bindAnn('#a2-notes', 'special_notes', false);

    root.querySelector('#a2-dup-final-btn')?.addEventListener('click', () => {
      draftPack.stage_roster_data = duplicateAnnex2PrelimToFinal(draftPack.stage_roster_data);
      activeAnnex2Stage = 'final';
      showToast('予選データを本選用へ複製しました（演奏順を入力して保存してください）', 'info');
      renderBody(root);
    });
    root.querySelector('#a2-print-btn')?.addEventListener('click', () => {
      const printRoot = document.getElementById('annual-plan-print-root');
      if (!printRoot) {
        showToast('印刷領域が見つかりません', 'error');
        return;
      }
      const schoolName = sec.annex1_school_name || '';
      printRoot.innerHTML = renderAnnex2PrintHTML(ev, draftPack, schoolName, activeAnnex2Stage);
      window.print();
      setTimeout(() => { printRoot.innerHTML = ''; }, 500);
    });

    // コーラルフェスト 聴講券
    root.querySelectorAll('.eop-cf-tier-inp').forEach(inp => inp.addEventListener('change', () => {
      if (inp.dataset.cfPrice !== undefined) {
        const i = Number(inp.dataset.cfPrice);
        if (draftPack.ticket_counter_data.tiers[i]) draftPack.ticket_counter_data.tiers[i].unit_price = Math.max(0, Math.trunc(Number(inp.value) || 0));
      }
      if (inp.dataset.cfCount !== undefined) {
        const i = Number(inp.dataset.cfCount);
        if (draftPack.ticket_counter_data.tiers[i]) draftPack.ticket_counter_data.tiers[i].count = Math.max(0, Math.trunc(Number(inp.value) || 0));
      }
      renderBody(root);
    }));
    root.querySelector('#eop-cf-paid')?.addEventListener('change', e => {
      draftPack.ticket_counter_data.already_paid_yen = Math.max(0, Math.trunc(Number(e.target.value) || 0));
      renderBody(root);
    });
    root.querySelector('#eop-cf-refund-done')?.addEventListener('change', e => {
      draftPack.ticket_counter_data.refund_done = e.target.checked;
    });
    root.querySelector('#eop-cf-sync-task-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const sum = computeCoralFestTicketSummary(draftPack.ticket_counter_data);
      if (typeof window.updateEventAccountingSubtaskAmount !== 'function') {
        showToast('事務タスク連携機能が未読込です', 'error');
        return;
      }
      await window.updateEventAccountingSubtaskAmount(ev.id, sum.organizerTransferYen, `聴講券合計 ${sum.totalTickets}枚`);
    }));
    root.querySelector('#eop-cf-add-acc-btn')?.addEventListener('click', () => {
      const sum = computeCoralFestTicketSummary(draftPack.ticket_counter_data);
      showToast(`聴講料合計 ¥${sum.organizerTransferYen.toLocaleString()} を確認しました。会計管理で支払予定行を登録してください`, 'info');
      closeModal(true);
      ui.tab = 'accounting';
      if (typeof renderView === 'function') renderView();
    });

    // 顧問専用機密
    if (isAdv) {
      bindVal('#eop-s-org', sec, 'secretariat_name');
      bindVal('#eop-s-tel', sec, 'secretariat_phone');
      bindVal('#eop-s-mail', sec, 'secretariat_email');
      bindVal('#eop-s-teams', sec, 'teams_url');
      bindVal('#eop-s-tid', sec, 'teams_meeting_id');
      bindVal('#eop-s-tpw', sec, 'teams_passcode');
      bindVal('#eop-s-box', sec, 'ncon_box_recording_url');
      bindVal('#eop-s-school', sec, 'annex1_school_name');
      bindVal('#eop-s-advname', sec, 'annex1_advisor_name');
      bindVal('#eop-s-mobile', sec, 'annex1_mobile_phone');
      bindVal('#eop-s-a1note', sec, 'annex1_notes');
      bindVal('#eop-s-bank', sec, 'bank_memo');
      bindVal('#eop-s-accfee', sec, 'accompanist_fee_memo');
      bindVal('#eop-s-refund', sec, 'refund_memo');
      bindVal('#eop-s-cr-guide', sec, 'classroom_guideline_url');
      bindVal('#eop-s-cr-roster', sec, 'classroom_roster_url');
      bindVal('#eop-s-hp-req', sec, 'hp_request_url');
      bindVal('#eop-s-cr-memo', sec, 'classroom_memo');

      const copyText = async (txt, label) => {
        if (!txt) { showToast(`${label}が未入力です`, 'warn'); return; }
        try {
          await navigator.clipboard.writeText(txt);
          showToast(`${label}をコピーしました`, 'success');
        } catch (_) {
          showToast('コピーに失敗しました', 'error');
        }
      };
      root.querySelectorAll('.eop-copy-kw-btn').forEach(btn => btn.addEventListener('click', () => {
        copyText(btn.dataset.eopCopyKw || '', '検索キーワード');
      }));
      root.querySelector('#eop-copy-tel')?.addEventListener('click', () => copyText(sec.secretariat_phone, '電話番号'));
      root.querySelector('#eop-copy-mail')?.addEventListener('click', () => copyText(sec.secretariat_email, 'メールアドレス'));
    }

    // 保存
    root.querySelector('#eop-save-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      try {
        await saveEventOperationPack(ev, draftPack);
        if (isAdv && !db._eventOpsMigrationMissing) {
          await saveEventAdvisorSecrets(ev, draftSecrets.secret_fields);
        }
        showToast('💾 大会運用・年度変数パックを保存しました', 'success');
        closeModal(true);
        if (typeof renderView === 'function') renderView();
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    }, { busyText: '保存中...' }));
  };

  openModal('<div id="eop-modal-root"></div>', root => {
    renderBody(root.querySelector('#eop-modal-root') || root);
  }, { wide: true, dirtyGuard: false });
}

// ----------------------------------------------------------------------------
// 部活動体験：前回（8月回・前年度）広報資産・振り返り引き継ぎ参照モーダル
// ----------------------------------------------------------------------------
async function openClubTrialHandoverModal(currentEventId = '') {
  if (typeof loadLazyGroupOnce === 'function') {
    await Promise.all([loadLazyGroupOnce('eventOps'), loadLazyGroupOnce('competition')]);
  }
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const isAdvUser = typeof isAdvisor === 'function' && isAdvisor();
  const trialEvents = allEvents
    .filter(e => {
      if (!e || String(e.id) === String(currentEventId)) return false;
      const pk = db?.eventOperationPacks?.[e.id]?.pack_type;
      return pk === 'club_trial' || inferEventOpsPackType(e.name, e.eventType) === 'club_trial';
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const allTasks = (db.adminTasks || []).filter(t => {
    if (!t) return false;
    if (!isAdvUser && Boolean(t.advisor_only)) return false;
    const tk = String(t.template_key || '');
    return tk.startsWith('club_trial') || /部活動体験/.test(String(t.title || ''));
  });

  if (!trialEvents.length && !allTasks.length) {
    showToast('参照できる過去の部活動体験データはまだありません', 'info');
    return;
  }

  let selectedEvId = trialEvents[0]?.id || '';

  const renderHandover = root => {
    const selEv = trialEvents.find(e => String(e.id) === String(selectedEvId)) || null;
    const pack = selEv ? getEventOperationPack(selEv) : null;
    const vars = pack?.variable_fields || {};
    const pSum = computeClubTrialPrintSummary(vars);

    const relTasks = selEv
      ? allTasks.filter(t => (typeof isAdminTaskLinkedToEvent === 'function' && isAdminTaskLinkedToEvent(t, selEv.id)) || (String(t.due_date || '').slice(0, 7) === String(selEv.date || '').slice(0, 7)))
      : allTasks.slice(0, 5);

    const relDiaries = selEv
      ? Object.values(db.dailyPlans || {})
          .filter(dp => dp && (String(dp.date || '').slice(0, 10) === String(selEv.date || '').slice(0, 10) || String(dp.event_id || '') === String(selEv.id)))
          .filter(dp => String(dp.actual_log || '').trim())
      : [];

    const relNotes = selEv
      ? (db.competitionNotes || []).filter(n => n && String(n.event_id) === String(selEv.id) && (isAdvUser || n.visibility !== 'advisor_only'))
      : [];

    const relMemos = selEv
      ? (db.memos || []).filter(m => {
          if (!m || m.status === 'deleted') return false;
          const visible = typeof isMemoVisibleToCurrentUser === 'function'
            ? isMemoVisibleToCurrentUser(m)
            : (m.scope === 'advisor_only' ? isAdvUser : (m.scope === 'personal' ? Boolean(m.author_id && currentUser?.id && m.author_id === currentUser.id) : true));
          if (!visible) return false;
          return String(m.event_id || '') === String(selEv.id);
        })
      : [];

    root.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="min-w-0">
            <h3 class="text-sm font-extrabold text-slate-900">📚 前回の部活動体験・広報資産引き継ぎ</h3>
            <p class="text-[11px] text-slate-500">8月回や前年度のサマリー・制作物リンク・振り返りを参照</p>
          </div>
          <button type="button" data-close-modal="1" class="min-w-[44px] min-h-[44px] rounded-full bg-slate-100 text-slate-600 font-bold shrink-0">×</button>
        </div>

        ${trialEvents.length ? `
          <select id="ct-ho-ev-sel" class="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-extrabold">
            ${trialEvents.map(e => `<option value="${esc(e.id)}" ${String(e.id) === String(selectedEvId) ? 'selected' : ''}>${esc(e.date || '')} ${esc(e.name || '')}</option>`).join('')}
          </select>
        ` : ''}

        ${selEv ? `
          <section class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-1.5 text-xs">
            <p class="font-extrabold text-indigo-950">① サマリー＆広報資料フォルダ</p>
            <p class="font-bold text-slate-800">参加想定：中学生 ${pSum.students}名 ／ 保護者 ${pSum.parents}名 ／ 必要印刷 ${pSum.requiredCopies}部</p>
            ${vars.venue_note ? `<p class="text-slate-700">教室：${esc(vars.venue_note)}</p>` : ''}
            ${vars.public_breakdown_note ? `<p class="text-slate-700 whitespace-pre-wrap">傾向・内訳：${esc(vars.public_breakdown_note)}</p>` : ''}
            ${safeHttpUrl(vars.archive_folder_url) ? `<a href="${esc(safeHttpUrl(vars.archive_folder_url))}" target="_blank" rel="noopener noreferrer" class="inline-block font-extrabold text-indigo-700 underline">↗ 広報Driveフォルダを開く</a>` : '<p class="text-[11px] text-slate-500">広報DriveフォルダURL未登録</p>'}
          </section>
        ` : ''}

        <section class="p-3 rounded-2xl bg-white border border-slate-200 space-y-2 text-xs">
          <p class="font-extrabold text-slate-900">② 関連タスク・広報制作物リンク</p>
          ${relTasks.length ? relTasks.map(t => {
            const subs = (Array.isArray(t.subtasks) ? t.subtasks : []).filter(s => s && (isAdvUser || !s.advisor_only));
            return `
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <p class="font-extrabold text-slate-900">${esc(t.title)}（${esc(t.fiscal_year)}年度）</p>
                ${subs.map(s => {
                  const link = safeHttpUrl(s.submission_url) || safeHttpUrl(s.ref_url);
                  return `
                    <div class="pl-2 border-l-2 ${s.done ? 'border-emerald-400' : 'border-slate-300'} text-[11px] space-y-0.5">
                      <p class="font-bold text-slate-800">${s.done ? '✅' : '▫️'} ${esc(s.title)}</p>
                      ${s.submission_note ? `<p class="text-slate-600 whitespace-pre-wrap">${esc(s.submission_note)}</p>` : ''}
                      ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="text-indigo-700 font-bold underline break-all">↗ ${esc(link)}</a>` : ''}
                    </div>
                  `;
                }).join('')}
              </div>
            `;
          }).join('') : '<p class="text-[11px] text-slate-500">関連タスクはまだありません</p>'}
        </section>

        <section class="p-3 rounded-2xl bg-amber-50/50 border border-amber-200 space-y-2 text-xs">
          <p class="font-extrabold text-amber-950">③ 振り返り日誌・記録メモ</p>
          ${(relDiaries.length || relNotes.length || relMemos.length) ? `
            ${relDiaries.map(d => `<div class="p-2 rounded-xl bg-white border border-amber-200 text-[11px] whitespace-pre-wrap"><span class="font-extrabold text-amber-900">📖 ${esc(d.date)} 日誌：</span>${esc(d.actual_log)}</div>`).join('')}
            ${relNotes.map(n => `<div class="p-2 rounded-xl bg-white border border-amber-200 text-[11px] whitespace-pre-wrap"><span class="font-extrabold text-indigo-900">🗒️ 記録：</span>${esc(n.body || '')}</div>`).join('')}
            ${relMemos.map(m => `<div class="p-2 rounded-xl bg-white border border-amber-200 text-[11px] whitespace-pre-wrap"><span class="font-extrabold text-emerald-900">💭 つぶやき：</span>${esc(m.raw_text || m.summary || '')}</div>`).join('')}
          ` : '<p class="text-[11px] text-slate-500">振り返り日誌・メモはまだありません</p>'}
        </section>
      </div>
    `;

    root.querySelector('#ct-ho-ev-sel')?.addEventListener('change', e => {
      selectedEvId = e.target.value;
      renderHandover(root);
    });
  };

  openModal('<div id="ct-ho-root"></div>', root => {
    renderHandover(root.querySelector('#ct-ho-root') || root);
  }, { wide: true, dirtyGuard: false });
}

if (typeof window !== 'undefined') {
  window.EVENT_OPS_PACK_TYPE_LABELS = EVENT_OPS_PACK_TYPE_LABELS;
  window.CORAL_FEST_DEFAULT_VENUE_MEMO = CORAL_FEST_DEFAULT_VENUE_MEMO;
  window.inferEventOpsPackType = inferEventOpsPackType;
  window.computeClubTrialPrintSummary = computeClubTrialPrintSummary;
  window.sanitizeMailtoEmail = sanitizeMailtoEmail;
  window.clampAdvisorDueTime = clampAdvisorDueTime;
  window.computeNconScheduleFromOrder = computeNconScheduleFromOrder;
  window.computeNconScheduleFromReception = computeNconScheduleFromReception;
  window.buildNconDayScheduleRows = buildNconDayScheduleRows;
  window.evaluateNconCompliance = evaluateNconCompliance;
  window.normalizeAnnex2Sheet = normalizeAnnex2Sheet;
  window.validateAnnex2Roster = validateAnnex2Roster;
  window.duplicateAnnex2PrelimToFinal = duplicateAnnex2PrelimToFinal;
  window.computeCoralFestTicketSummary = computeCoralFestTicketSummary;
  window.renderAnnex2PrintHTML = renderAnnex2PrintHTML;
  window.getEventOperationPack = getEventOperationPack;
  window.getEventAdvisorSecrets = getEventAdvisorSecrets;
  window.saveEventOperationPack = saveEventOperationPack;
  window.saveEventAdvisorSecrets = saveEventAdvisorSecrets;
  window.renderEventOpsSummaryBarHTML = renderEventOpsSummaryBarHTML;
  window.bindEventOpsActions = bindEventOpsActions;
  window.openEventOpsPackModal = openEventOpsPackModal;
  window.openClubTrialHandoverModal = openClubTrialHandoverModal;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    CORAL_FEST_DEFAULT_VENUE_MEMO,
    inferEventOpsPackType,
    computeClubTrialPrintSummary,
    sanitizeMailtoEmail,
    clampAdvisorDueTime,
    parseDurationMmSs,
    formatDurationMmSs,
    getNconMoveTimingLabel,
    computeNconScheduleFromOrder,
    computeNconScheduleFromReception,
    buildNconDayScheduleRows,
    evaluateNconCompliance,
    createEmptyAnnex2Sheet,
    normalizeAnnex2Sheet,
    validateAnnex2Roster,
    duplicateAnnex2PrelimToFinal,
    computeCoralFestTicketSummary,
    renderAnnex2PrintHTML
  });
}

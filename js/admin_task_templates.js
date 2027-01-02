/** ChoirLog Admin Task Templates Module */
// ============================================================================
// ChoirLog 機能モジュール：合唱部イベント別タスクテンプレート定義・逆算ヘルパー [v20.26]
// ============================================================================
// 配置先：js/admin_task_templates.js
// ============================================================================

const ADMIN_TASK_OWNER_ROLE_LABELS = {
  advisor: '顧問',
  leader: '部長・副部長',
  conductor: '学指揮',
  partLeader: 'パーリー',
  member: '担当者'
};

const ADMIN_TASK_ASSIGNEE_ROLE_LABELS = {
  advisor: '顧問',
  president: '部長',
  vicePresident: '副部長',
  leader: '部長・副部長',
  conductor: '学指揮',
  partLeader: 'パーリー',
  pr: '広報',
  librarian: '楽譜係',
  committee: '生徒委員',
  pr_design_team: '広報デザイン班',
  plan_mc_team: '企画・MC班（部長・副部長）',
  workshop_team: 'ワークショップ指導班（パートリーダー）',
  hospitality_team: 'おもてなし・誘導班（1年生中心）',
  all_members: '全員',
  member: '担当者'
};

const ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS = {
  not_started: '① 企画・ラフ',
  in_progress: '② 原稿/デザイン作成',
  reviewed: '③ 顧問チェック（印刷・HP申請許可）',
  submitted: '④ 完了/配布準備OK'
};

const DEFAULT_CLASSROOM_SEARCH_KEYWORDS = [
  '部活動体験',
  '学校説明会',
  '希望者名簿',
  '会場割当',
  'HP掲載依頼',
  '実施要項'
];

const BUILTIN_AUTO_SUPPLEMENT_TEMPLATE_KEYS = new Set([
  'kobunren_chorus',
  'club_trial_summer',
  'club_trial_autumn',
  'ncon_kanagawa_prelim',
  'ncon_kanagawa_final',
  'ncon_kanto_block',
  'kanagawa_coral_fest',
  'concours',
  'next_year_handover',
  'hall_practice'
]);

function computeMusicDeptCohortsForFiscalYear(fy) {
  const y = Number(fy) || 2026;
  return [y - 2019, y - 2018, y - 2017].filter(n => n > 0);
}

function formatMusicDeptCohortsLabel(fy, customText = '') {
  const custom = String(customText || '').trim();
  if (custom) return custom;
  const list = computeMusicDeptCohortsForFiscalYear(fy);
  return list.length ? `${list.join('・')}期生` : '該当3学年';
}

function suggestKobunrenDefaultDateISO(fy) {
  const y = Number(fy) || 2026;
  const dec1Dow = new Date(Date.UTC(y, 11, 1)).getUTCDay();
  const firstSun = 1 + ((7 - dec1Dow) % 7);
  const thirdSun = firstSun + 14;
  return `${y}-12-${String(thirdSun).padStart(2, '0')}`;
}

function shouldShowKobunrenSeasonalPrompt({
  todayISO = '',
  fiscalYear = 2026,
  canManage = false,
  adminTasks = [],
  eventOperationPacks = {},
  dismissed = false
} = {}) {
  if (!canManage || dismissed) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayISO || '').slice(0, 10));
  if (!m) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const inSeason = month === 11 || (month === 12 && day <= 25);
  if (!inSeason) return false;
  const fyNum = Number(fiscalYear);
  const hasTask = (Array.isArray(adminTasks) ? adminTasks : []).some(t =>
    t && t.status !== 'archived' &&
    Number(t.fiscal_year) === fyNum &&
    String(t.template_key || '') === 'kobunren_chorus'
  );
  if (hasTask) return false;
  const packs = eventOperationPacks && typeof eventOperationPacks === 'object'
    ? Object.values(eventOperationPacks)
    : [];
  const hasPack = packs.some(p =>
    p && Number(p.fiscal_year) === fyNum && String(p.pack_type || '') === 'kobunren_chorus'
  );
  if (hasPack) return false;
  return true;
}

function applyObonClosureShiftISO(dueDateISO, enabled = false) {
  const raw = String(dueDateISO || '').trim().slice(0, 10);
  if (!enabled || !raw) {
    return { dueDate: raw, shifted: false, originalDueDate: raw };
  }
  const m = /^(\d{4})-08-(1[0-6])$/.exec(raw);
  if (!m) {
    return { dueDate: raw, shifted: false, originalDueDate: raw };
  }
  return {
    dueDate: `${m[1]}-08-09`,
    shifted: true,
    originalDueDate: raw
  };
}

function getFiscalYearForTemplateDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').slice(0, 10));
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    return mo >= 4 ? y : (y - 1);
  }
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 3600000);
  return (jst.getUTCMonth() + 1) >= 4 ? jst.getUTCFullYear() : (jst.getUTCFullYear() - 1);
}

function normalizeTemplateChecklist(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map((c, idx) => {
      if (typeof c === 'string') {
        const label = c.trim();
        return label ? { id: `chk_${idx + 1}`, label, done: false } : null;
      }
      if (!c || typeof c !== 'object') return null;
      const label = String(c.label || '').trim();
      if (!label) return null;
      return {
        id: String(c.id || `chk_${idx + 1}`).trim() || `chk_${idx + 1}`,
        label,
        done: Boolean(c.done)
      };
    })
    .filter(Boolean);
}

const ADMIN_TASK_SUBMIT_METHOD_LABELS = {
  email: '📧 メール送付',
  mail: '📮 郵送・提出',
  in_person: '🤝 当日受付提出',
  form: '📝 WEBフォーム'
};

const ADMIN_TASK_DOC_STATUS_LABELS = {
  not_started: '未着手',
  in_progress: '作成・準備中',
  reviewed: '確認済',
  submitted: '提出・送付完了'
};

const ADMIN_TASK_PAYEE_TYPE_LABELS = {
  organizer: '① 大会事務局口座',
  publisher: '② 出版社・業者口座',
  lecturer: '③ 外部講師・伴奏者謝礼'
};

const VALID_SUBMIT_METHODS = new Set(['email', 'mail', 'in_person', 'form']);
const VALID_DOC_STATUSES = new Set(['not_started', 'in_progress', 'reviewed', 'submitted']);
const VALID_PAYEE_TYPES = new Set(['organizer', 'publisher', 'lecturer']);

function sanitizeTemplateRefUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s.slice(0, 1000);
  return '';
}

function normalizeTemplateDueTime(raw, { isEventDay = false, defaultWhenEmpty = '' } = {}) {
  const s = String(raw || '').trim();
  if (!s) return defaultWhenEmpty || '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return defaultWhenEmpty || '';
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return defaultWhenEmpty || '';
  const totalMin = hh * 60 + mm;
  // 業務時間外の早朝通知を避けるため、大会当日以外は 08:55 未満を 09:00 に丸める
  if (!isEventDay && totalMin < 8 * 60 + 55) return '09:00';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normalizeTemplateAccountingMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const payeeType = VALID_PAYEE_TYPES.has(String(raw.payee_type || '')) ? String(raw.payee_type) : 'organizer';
  let expectedAmount = null;
  if (raw.expected_amount !== null && raw.expected_amount !== undefined && String(raw.expected_amount).trim() !== '') {
    const n = Number(String(raw.expected_amount).replace(/[,\s円]/g, ''));
    if (Number.isFinite(n) && n >= 0) expectedAmount = Math.trunc(n);
  }
  return {
    payee_type: payeeType,
    expected_amount: expectedAmount,
    paid: Boolean(raw.paid),
    refund_check: Boolean(raw.refund_check),
    refund_done: Boolean(raw.refund_done),
    memo: String(raw.memo || '').trim().slice(0, 300)
  };
}

// 全イベント共通タスク（本番日から逆算）
const ADMIN_TASK_COMMON_ITEMS = [
  {
    key: 'common_accompanist_booking',
    title: '外部伴奏者・外部指導者の依頼・日程確保',
    offset_days: -180,
    owner_role: 'advisor',
    note: '本番半年前に外部伴奏者・外部指導者の出演可否を確認して日程を押さえる（目安：6か月前）',
    require_submission: false
  },
  {
    key: 'common_song_part',
    title: '曲決め・パート割り',
    offset_days: -75,
    owner_role: 'conductor',
    note: '候補提示→投票 or 決定、パート割りの周知（目安：2〜3か月前）',
    require_submission: false
  },
  {
    key: 'common_entry_check',
    title: '申込・団体名・表記の確認',
    offset_days: -45,
    owner_role: 'leader',
    note: '申込書の表記ミス訂正まで含む。提出先と締切を明記（目安：1〜2か月前）',
    require_submission: true,
    submission_prompt: '提出先・締切・表記（学校名・団体名・曲名）の確認結果を報告してください'
  },
  {
    key: 'common_accompanist',
    title: '伴奏者・外部指導者との調整',
    offset_days: -30,
    owner_role: 'conductor',
    note: '事前合わせの日程調整、楽譜の受け渡し（目安：1か月前）',
    require_submission: false
  },
  {
    key: 'common_prints',
    title: '印刷物（楽譜・チラシ・名札）の準備',
    offset_days: -21,
    owner_role: 'leader',
    note: '部数、校正（学校名・ホール名の正式表記、電話番号）、回収・保管場所（目安：2〜4週間前）',
    require_submission: true,
    submission_prompt: '校正済みの印刷データURLまたは部数・保管場所を報告してください'
  },
  {
    key: 'common_notice_1w',
    title: '当日スケジュール・集合時刻・経路の作成と周知',
    offset_days: -7,
    owner_role: 'leader',
    action_type: 'day_schedule',
    note: 'アプリ内の「🗓️ 当日予定・経路をつくる」から逆算タイムスケジュール・乗換ルート・持ち物・服装を作成して周知（目安：1週間前）',
    require_submission: true,
    submission_prompt: '「🗓️ 当日予定・経路をつくる」で集合時刻・移動ルート・持ち物を公開し、完了報告してください'
  },
  {
    key: 'common_final_check',
    title: '忘れ物防止の声かけ・最終連絡',
    offset_days: -1,
    owner_role: 'leader',
    note: '変更・訂正があれば全体に再周知（目安：前日）',
    require_submission: false
  },
  {
    key: 'common_recording',
    title: '当日の録音・撮影',
    offset_days: 0,
    owner_role: 'member',
    note: '誰が撮るか事前に決めておく（当日）',
    require_submission: false
  },
  {
    key: 'common_review',
    title: '振り返り（録音・動画・審査結果）',
    offset_days: 5,
    owner_role: 'conductor',
    note: '課題の整理、次に向けた目標設定、写真購入案内があれば共有（目安：本番後1週間以内）',
    require_submission: false
  }
];

// イベント別テンプレート定義
const ADMIN_TASK_EVENT_TEMPLATES = [
  {
    key: 'ncon_kanagawa_prelim',
    group: 'event',
    pack_type: 'ncon',
    stage: 'prelim',
    label: 'Nコン神奈川県コンクール（準備〜予選・高校の部）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['nコン', 'nhk', '全国学校音楽コンクール', 'nコン予選'],
    items: [
      {
        key: 'ncon_p1_score_order',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】課題曲編成決定＆人数分原本楽譜の発注・会計記録',
        offset_days: -100,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '歌唱人数上限40人・原本購入原則。不足分やパート割を確認して発注し、出版社決済控えを保管',
        require_submission: false,
        accounting_meta: { payee_type: 'publisher', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '課題曲原本楽譜' }
      },
      {
        key: 'ncon_p1_watch',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】Nコン県コンクール要項・参加申込開始ウォッチ＆公開日記録',
        offset_days: -90,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: 'NHK横浜放送局HP等で要項・申込締切を確認し、大会運用パックの「初回要項公開日」を記録',
        require_submission: false
      },
      {
        key: 'ncon_p1_free_time',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【幹部】自由曲候補の演奏時間計測［規定：5分00秒以内厳守］',
        offset_days: -90,
        due_time: '09:00',
        owner_role: 'leader',
        note: '都道府県予選〜全国まで自由曲変更不可。4:45以上は注意、5:00超過は規定違反のため事前計測結果を共有',
        require_submission: false
      },
      {
        key: 'ncon_p1_copyright',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問・重要】自由曲の著作権管理団体・改変/コピー有無確認＆許諾申請',
        offset_days: -85,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '放送・配信管理団体（JASRAC/NexTone等）を調査。小節カット・移調・省略・ボディパ等は全著作者の書面許諾必須（無断改変は審査対象外）',
        require_submission: false
      },
      {
        key: 'ncon_p1_accompanist',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】外部伴奏者の依頼・日程確定（予選・本選・ブロック・半年前目安）＆ホール練習抽選確認',
        offset_days: -180,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '予選〜中1日本選（7月下旬）とブロック（9月上旬）の仮押さえを半年前目安で打診し、7月ホール練習会場の抽選申込・予算確認を進める',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '外部伴奏者謝礼・交通費予定' }
      },
      {
        key: 'ncon_p1_web_entry',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】参加申込手続き（WEB申込＆申込書出力・他校合同時は全校公印確認）',
        offset_days: -52,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'form',
        note: 'WEB入力だけでは完了しない。自動返信メールURLから「参加申込書」を印刷して校内起案へ回す',
        require_submission: false
      },
      {
        key: 'ncon_p1_seal_kian',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】校内起案・学校長公印の決裁申請（郵送締切1週間前目安）',
        offset_days: -50,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '教頭・校長不在や土日・出張を見越し早めに回覧。公印トラッカーを更新',
        require_submission: false
      },
      {
        key: 'ncon_p1_mail_score',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】審査提出用楽譜（チェックシート・許諾書添付）＆申込書郵送（控え保存）',
        offset_days: -46,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'mail',
        note: '書留/レターパック等で送付し、追跡番号と申込書PDF控えを保存。改変/コピーがある場合は書面許諾・シール添付必須',
        require_submission: false
      },
      {
        key: 'ncon_p1_briefing_prep',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】オンライン説明会・抽選会 前日資料（別紙1〜5）受領＆Teamsリンク登録',
        offset_days: -46,
        due_time: '13:30',
        owner_role: 'advisor',
        advisor_only: true,
        note: '前日午後に届く説明会資料・別紙1〜5・Teams URL/ID/パスコードを「顧問専用機密」へ登録（一斉配信元・MLへの誤返信厳禁）',
        require_submission: false
      },
      {
        key: 'ncon_p1_briefing',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【顧問】オンライン説明会・抽選会（Teams・小→高→中）出席＆結果・録画保存',
        offset_days: -45,
        due_time: '16:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '16:00接続テスト／16:30開始目安（原則PC1台）。後日届く演奏順PDFと録画URL（BOX）を保存し年度変数へ反映',
        require_submission: false
      },
      {
        key: 'ncon_p1_share_order',
        phase: 'phase1',
        phase_label: 'フェーズ1：要項確認・エントリー',
        title: '【幹部】確定した予選ブロック・演奏順・本番時刻の部内速報共有',
        offset_days: -44,
        due_time: '09:00',
        owner_role: 'leader',
        note: '年度変数と「12分刻み進行シミュレーター」を更新して、部員・伴奏者・保護者向け予定を共有',
        require_submission: false
      },
      {
        key: 'ncon_p2_sort_docs',
        phase: 'phase2',
        phase_label: 'フェーズ2：提出書類作成・事前提出',
        title: '【顧問】配布資料（別紙1〜5等）の期限・提出方法仕分け（事前提出と当日受付提出の分離）',
        offset_days: -35,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '別紙1＝事前メール提出、別紙2＝当日会場受付へ紙提出、別紙3〜5＝参考確認として整理',
        require_submission: false
      },
      {
        key: 'ncon_p2_annex1',
        phase: 'phase2',
        phase_label: 'フェーズ2：提出書類作成・事前提出',
        title: '【顧問・厳守】別紙1（緊急連絡先報告用紙）メール提出完了チェック',
        offset_days: -17,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'email',
        note: '当日連絡可能な携帯番号・事前共有事項を確認の上、提出専用アドレスへ送付（※一斉配信元・MLへの直接返信厳禁）',
        require_submission: false
      },
      {
        key: 'ncon_p2_stage_flow',
        phase: 'phase2',
        phase_label: 'フェーズ2：提出書類作成・事前提出',
        title: '【幹部】ステージ配置・入退場動線（12分枠計測）・練習ログと本番マイルストーン紐付け',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'leader',
        note: '入退場込み12分枠で課題曲→入替→自由曲のタイム計測を実施し、練習日誌・マイルストーンと本番日を紐付ける',
        require_submission: true,
        submission_prompt: '12分枠計測結果とステージ配置図の確認内容を報告してください'
      },
      {
        key: 'ncon_p3_koushutsu',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【顧問】出張申請・生徒公欠届（夏期補習確認）・引率計画の校内手続き',
        offset_days: -10,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '予選および本選進出時の日程も含めて校内決裁・公欠手続きを確認',
        require_submission: false
      },
      {
        key: 'ncon_p3_roster',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【幹部】課題曲・自由曲メンバー確定（40人上限・入替15人上限）・譜めくり決定',
        offset_days: -10,
        due_time: '09:00',
        owner_role: 'leader',
        note: '大会運用パックの「別紙2ビルダー」で人数整合・上限チェックを完了させる',
        require_submission: true,
        submission_prompt: '確定した歌唱人数・入替人数・譜めくり担当を報告してください'
      },
      {
        key: 'ncon_p3_annex2_print',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【顧問】別紙2等の「当日受付提出書類」作成・確認・A4印刷封入（予備含め2部）',
        offset_days: -5,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: 'ピアノのふた（基本：半開）・譜面台・指揮台・特記事項を確認し「別紙2 A4印刷」で出力してクリアファイルへ封入',
        require_submission: false
      },
      {
        key: 'ncon_p3_guide',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【幹部】当日タイムテーブル・集合場所・持ち物しおりの部内共有',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: '12分刻み進行から逆算した当日しおりを「🗓️ 当日予定・経路をつくる」へ反映し、一般部員・保護者観覧案内を配信',
        require_submission: true,
        submission_prompt: '当日しおりの公開完了と保護者案内発信を報告してください'
      },
      {
        key: 'ncon_p3_fee_prep',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【顧問】外部伴奏者の当日動線共有・謝礼/交通費/領収書準備',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '封筒・領収書用紙・当日受付集合時刻を最終確認',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '予選伴奏謝礼・交通費' }
      },
      {
        key: 'ncon_p4_day_reception',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前・当日準備',
        title: '【顧問】当日受付での書類（別紙2等）提出・予備楽譜/録音機器確認',
        offset_days: 0,
        due_time: '12:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: '最終受付時刻厳守。別紙2原本提出→集合移動→リハ12分→本番12分',
        require_submission: false
      },
      {
        key: 'ncon_p4_result',
        phase: 'phase4',
        phase_label: 'フェーズ4：本選対応・事後処理',
        title: '【顧問・幹部】予選結果記録・本選進出時タスク展開／録音・講評アーカイブ保存',
        offset_days: 1,
        due_time: '09:00',
        owner_role: 'leader',
        note: '本選進出時は大会運用パックの「🎉 予選通過（県本選タスクを展開）」を実行。講評PDF・録音を大会記録へ保存',
        require_submission: false
      },
      {
        key: 'ncon_p4_settle',
        phase: 'phase4',
        phase_label: 'フェーズ4：本選対応・事後処理',
        title: '【顧問】交通費・伴奏謝礼等の会計精算完了',
        offset_days: 7,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '全領収書・振込控えを会計管理へ確定記帳',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'Nコン事後精算完了確認' }
      }
    ]
  },
  {
    key: 'ncon_kanagawa_final',
    group: 'event',
    pack_type: 'ncon',
    stage: 'final',
    label: 'Nコン（神奈川県コンクール本選・中1日緊急パッケージ）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['nコン本選', '県本選', 'nhk本選'],
    items: [
      {
        key: 'ncon_f_schedule',
        phase: 'phase1',
        phase_label: '本選・中1日緊急対応',
        title: '【幹部】本選タイムスケジュール確認・演奏順反映＆部員/保護者への緊急連絡',
        offset_days: -2,
        due_time: '09:00',
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: '事務局メール（およびHP）の本選演奏順・最終受付時刻を反映して当日しおりを再生成・共有',
        require_submission: true,
        submission_prompt: '本選演奏順の反映と集合時刻周知の完了を報告してください'
      },
      {
        key: 'ncon_f_midday',
        phase: 'phase1',
        phase_label: '本選・中1日緊急対応',
        title: '【顧問】中日（水曜）の練習会場・外部伴奏者の本選日程/謝礼追加確定',
        offset_days: -2,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '予選講評を踏まえた中日練習メニュー・会場と伴奏者の当日動線を最終確定',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '本選伴奏謝礼・交通費追加分' }
      },
      {
        key: 'ncon_f_annex2',
        phase: 'phase1',
        phase_label: '本選・中1日緊急対応',
        title: '【顧問】別紙2（高 本選シート）の複製・演奏順更新・A4印刷（予備含め2部）',
        offset_days: -1,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: '大会運用パックの「予選データを本選用へ複製」で作成し、変更有無を確認して印刷',
        require_submission: false
      },
      {
        key: 'ncon_f_day',
        phase: 'phase1',
        phase_label: '本選・中1日緊急対応',
        title: '【顧問】県本選当日：受付で別紙2（本選用）提出・結果/講評回収・アーカイブ保存',
        offset_days: 0,
        due_time: '12:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: 'ブロック進出時は「🏆 県本選突破（ブロックタスクを展開）」を実行',
        require_submission: false
      }
    ]
  },
  {
    key: 'ncon_kanto_block',
    group: 'event',
    pack_type: 'ncon',
    stage: 'block',
    label: 'Nコン（関東甲信越ブロックコンクール進出パッケージ）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['ブロックコンクール', '関東甲信越ブロック'],
    items: [
      {
        key: 'ncon_b_docs',
        phase: 'phase1',
        phase_label: 'ブロック大会準備',
        title: '【顧問】ブロックコンクール出場書類・音源/楽譜等の追加提出手続き',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'mail',
        note: '提出期限・部数・書式・公印要否を確認し郵送控えを保存',
        require_submission: false
      },
      {
        key: 'ncon_b_trip',
        phase: 'phase1',
        phase_label: 'ブロック大会準備',
        title: '【顧問】遠征交通手段（貸切バス/鉄道）・旅費予算・保護者会会計・校内決裁',
        offset_days: -25,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '引率出張申請・生徒公欠・遠征費見積りと会計調整を完了',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'ブロック遠征・交通費予算' }
      },
      {
        key: 'ncon_b_acc',
        phase: 'phase1',
        phase_label: 'ブロック大会準備',
        title: '【顧問】外部伴奏者のブロック大会日程・合わせ・謝礼/交通費手配',
        offset_days: -25,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '遠征時の宿泊/交通費条件も含めて事前合意',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'ブロック伴奏謝礼・交通費' }
      },
      {
        key: 'ncon_b_hall',
        phase: 'phase2',
        phase_label: '強化練習・当日運用',
        title: '【幹部】夏休み後半ホール練習確保＆強化スケジュール編成',
        offset_days: -20,
        due_time: '09:00',
        owner_role: 'leader',
        note: 'お盆・学校閉庁日を避けて練習会場・パート合わせ計画を組む',
        require_submission: false
      },
      {
        key: 'ncon_b_guide',
        phase: 'phase2',
        phase_label: '強化練習・当日運用',
        title: '【幹部】ブロック大会当日しおり作成・保護者案内配信',
        offset_days: -5,
        due_time: '09:00',
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: '集合・移動・食事・衣装・緊急連絡フローをまとめて配信',
        require_submission: true,
        submission_prompt: '当日しおりの公開・保護者案内完了を報告してください'
      },
      {
        key: 'ncon_b_day',
        phase: 'phase2',
        phase_label: '強化練習・当日運用',
        title: '【幹部】ブロック大会当日運営・講評回収・アーカイブ記録',
        offset_days: 0,
        due_time: '09:00',
        owner_role: 'leader',
        note: '録音・講評・振り返り練習ログを大会アーカイブへ保存',
        require_submission: false
      }
    ]
  },
  {
    key: 'kanagawa_coral_fest',
    group: 'event',
    pack_type: 'coral_fest',
    label: 'かながわジュニア＆ユース・コーラルフェスト（第2部ユース）',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['コーラルフェスト', 'ジュニア合唱祭', 'ジュニア＆ユース', 'ジュニアコーラル'],
    items: [
      {
        key: 'cf_p0_accompanist',
        phase: 'phase1',
        phase_label: 'フェーズ1：初回要項ウォッチ・申込み・合同曲手配',
        title: '【顧問】外部伴奏者の依頼・終日拘束日程の確保（半年前目安）',
        offset_days: -180,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '半年前に外部伴奏者へ出演・終日拘束を打診して日程を押さえる',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '外部伴奏者謝礼・交通費予定' }
      },
      {
        key: 'cf_p1_watch',
        phase: 'phase1',
        phase_label: 'フェーズ1：初回要項ウォッチ・申込み・合同曲手配',
        title: '【顧問】県合唱連盟HP・メール「初回参加要項」公開ウォッチ＆公開日/講師/合同曲記録',
        offset_days: -105,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '開催日・今年の招聘講師・ユース合同合唱曲・申込締切を確認し、大会運用パックへ「初回要項公開日」と変数を記録',
        require_submission: false
      },
      {
        key: 'cf_p1_apply',
        phase: 'phase1',
        phase_label: 'フェーズ1：初回要項ウォッチ・申込み・合同曲手配',
        title: '【顧問】出演申込みフォーム送信（第2部ユース・5〜7分枠）＆外部伴奏者終日拘束打診',
        offset_days: -75,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'form',
        note: '編成・人数・演奏時間枠を申告し、フォーム控えURLを添付。外部伴奏者へ終日拘束を打診',
        require_submission: false
      },
      {
        key: 'cf_p1_score_route',
        phase: 'phase1',
        phase_label: 'フェーズ1：初回要項ウォッチ・申込み・合同曲手配',
        title: '【顧問】ユース合同合唱曲の楽譜手配・発注ルート確認（要項とフォーム差異注意）',
        offset_days: -60,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '講師・出版社により「出版社直送・到着後振込」「各校コピー特例」など毎年変更あり。要項とGoogleフォームの記載食い違いを確認し年度変数へメモ',
        require_submission: false,
        accounting_meta: { payee_type: 'publisher', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '合同曲楽譜手配（参加費口座と別管理）' }
      },
      {
        key: 'cf_p1_plan',
        phase: 'phase1',
        phase_label: 'フェーズ1：初回要項ウォッチ・申込み・合同曲手配',
        title: '【幹部】合同合唱曲の譜読み・パート練習計画への組み込み',
        offset_days: -45,
        due_time: '09:00',
        owner_role: 'leader',
        note: '合同曲の練習マイルストーンを設定し、日々の練習計画・パート練習へ組み込む',
        require_submission: false
      },
      {
        key: 'cf_p2_final_guide',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【顧問】「出演要項・タイムテーブル」到着重点チェック＆出演順/リハ/バス時刻更新',
        offset_days: -35,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '例年11月中旬発出→11月末聴講締切まで約2週間しかないため注意。到着次第「出演要項発出日」とリハ移動タイミングを変数欄へ記録',
        require_submission: false
      },
      {
        key: 'cf_p2_entry_fee',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【顧問】参加費の振込手続き（事務局口座）',
        offset_days: -32,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '参考実績：混声20名で18,000円（※毎年の要項金額を確認）。楽譜代金・聴講料との口座混同に注意',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: 18000, paid: false, refund_check: false, refund_done: false, memo: '参加費（事務局口座・参考目安）' }
      },
      {
        key: 'cf_p2_score_pay',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【顧問】合同曲楽譜の到着確認＆指定口座（出版社等）への代金振込',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '参加費口座との混同・二重振込厳禁。振込控えを保管し精算フラグを更新',
        require_submission: false,
        accounting_meta: { payee_type: 'publisher', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '合同曲楽譜代金（出版社口座）' }
      },
      {
        key: 'cf_p2_ticket_start',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【幹部】保護者・家族の聴講希望調査＆部内集金開始（聴講券カウンター連動）',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'leader',
        note: '参考単価：保護者・一般1,000円／中高生500円／小学生0円／未就学児0円（2階席のみ）。大会運用パックの「聴講券カウンター」で枚数・合計を集計',
        require_submission: false
      },
      {
        key: 'cf_p2_ticket_close',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【幹部】聴講希望調査・部内集金の部内締切＆集計確定',
        offset_days: -23,
        due_time: '09:00',
        owner_role: 'leader',
        note: '希望枚数と集金現金の一致を確認し、顧問の事務局報告・振込タスクへ合計額を連携',
        require_submission: true,
        submission_prompt: '区分別希望枚数と集金合計額を報告してください'
      },
      {
        key: 'cf_p2_ticket_pay',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【顧問・厳守】保護者聴講者数の事務局メール報告＆聴講料一括振込（11月末目安）',
        offset_days: -20,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'email',
        note: '聴講券カウンターの合計額と突合してから一括振込。誤振込時は当日受付返金確認フラグをONにする',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: true, refund_done: false, memo: '保護者聴講料一括振込' }
      },
      {
        key: 'cf_p2_bus',
        phase: 'phase2',
        phase_label: 'フェーズ2：出演要項到着・聴講券集金・各種振込',
        title: '【顧問】当日の交通手段確認（大船駅バス利用周知／自家用バス時のみ事務局連絡）',
        offset_days: -20,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: 'JR大船駅南改札西口3番バス乗場約7分・230円（4人揃えばタクシー推奨）。自家用バス利用時のみサイズを事務局へメール連絡',
        require_submission: false
      },
      {
        key: 'cf_p3_lecturer_score',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・講師用出版譜・生徒係分担',
        title: '【顧問・図書】講師提出用楽譜の準備（原則書き込みのない出版譜・団体名明記・付箋）',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'leader',
        submit_method: 'in_person',
        note: '表紙に団体名を明記し、演奏曲を開きやすいよう付箋を貼付。当日朝1部受付へ提出する現物を確認',
        require_submission: true,
        submission_prompt: '講師用出版譜の部数・書き込みなし・付箋貼付の確認結果を報告してください'
      },
      {
        key: 'cf_p3_mc',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・講師用出版譜・生徒係分担',
        title: '【幹部】ステージ整列中マイクアナウンス原稿（学校紹介・定演PR等）作成＆代表MC決定',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'leader',
        note: '曲紹介・今後の定期演奏会等の案内時間を調整し原稿URLまたは本文を共有',
        require_submission: true,
        submission_prompt: 'MC原稿と担当者を報告してください'
      },
      {
        key: 'cf_p3_ticket_dist',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・講師用出版譜・生徒係分担',
        title: '【顧問・幹部】事務局送付「聴講券」の受領確認・集金リスト突合・各部員配布',
        offset_days: -10,
        due_time: '09:00',
        owner_role: 'leader',
        note: '券種・枚数を確認し、未配布ゼロをチェック',
        require_submission: false
      },
      {
        key: 'cf_p3_stage_cam',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・講師用出版譜・生徒係分担',
        title: '【幹部】山台立ち位置表の最終確認＆録画係（三脚・カメラ／2団体前から待機）手配',
        offset_days: -7,
        due_time: '09:00',
        owner_role: 'leader',
        note: '山台：1段目10cm(180cm×7枚)・2段目35cm(180cm×6枚)・ピアノ下手固定。会場内撮影禁止（自校のみ録画席で三脚撮影可・本番2団体前から準備）',
        require_submission: false
      },
      {
        key: 'cf_p3_guide',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・講師用出版譜・生徒係分担',
        title: '【幹部】当日のしおり全体配信（バス時刻・上履き必須・ビニールシート・移動ルール）',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: '往路/復路バス時刻、地下リハ室用の上履き必須、昼食場所とビニールシート持参、後半休憩開始時の移動と出演前着席ルールを周知',
        require_submission: true,
        submission_prompt: '当日しおりの配信完了を報告してください'
      },
      {
        key: 'cf_p4_day_advisor',
        phase: 'phase4',
        phase_label: 'フェーズ4：当日運用・事後処理',
        title: '【顧問】当日朝：1部受付へ「講師用楽譜」提出＆返金等がある場合の受付精算確認',
        offset_days: 0,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: '誤振込・人数変更等による返金精算がある場合は受付で受取・記録し返金確認フラグを更新',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: true, refund_done: false, memo: '当日受付返金・精算確認' }
      },
      {
        key: 'cf_p4_day_leader',
        phase: 'phase4',
        phase_label: 'フェーズ4：当日運用・事後処理',
        title: '【幹部】当日昼〜本番：ステージ自由利用確認・講堂座席で上履き履替→地下リハ室移動',
        offset_days: 0,
        due_time: '12:00',
        owner_role: 'leader',
        note: '客席→下手階段入場→演奏→上手階段より元の客席へ。録画係は2団体前から準備',
        require_submission: false
      },
      {
        key: 'cf_p4_review',
        phase: 'phase4',
        phase_label: 'フェーズ4：当日運用・事後処理',
        title: '【幹部】講師からの公開講評（3〜4分）メモ・自校録画の大会アーカイブ保存＆振り返り',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'leader',
        note: '講評メモと録画URLを大会記録・練習日誌へ紐付けて保存',
        require_submission: false
      },
      {
        key: 'cf_p4_settle',
        phase: 'phase4',
        phase_label: 'フェーズ4：当日運用・事後処理',
        title: '【顧問】外部伴奏者への謝礼・交通費精算＆全領収書・振込控え会計処理完了',
        offset_days: 5,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '全領収書・振込控えを会計管理へ記帳し完了確認',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'コーラルフェスト伴奏謝礼・交通費' }
      }
    ]
  },
  {
    key: 'shinkan',
    group: 'event',
    label: '新歓',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['新歓', '新入生', '歓迎'],
    items: [
      {
        title: '新入生向け見学・体験の案内作成と周知',
        offset_days: -14,
        owner_role: 'leader',
        note: '見学日程・場所・体験内容を整理して案内',
        require_submission: true,
        submission_prompt: '案内文・チラシ等の確認内容を報告してください'
      },
      {
        title: '入部希望者の確認・連絡用クラスへの参加案内',
        offset_days: 3,
        owner_role: 'leader',
        note: '入部希望者のリスト化、連絡ツール／クラスへの招待・参加確認',
        require_submission: false
      }
    ]
  },
  {
    key: 'next_year_handover',
    group: 'event',
    label: '次年度引継ぎ（1年生研修・代交代・新年度準備）',
    category: '次年度引継ぎ',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['次年度引継ぎ', '引継ぎ', '引き継ぎ', '1年生研修', '１年生研修', '代交代', '新年度準備'],
    items: [
      {
        key: 'nh_p1_survey',
        phase: 'p1',
        phase_label: '① 1年生研修・次期役職決定',
        title: '【1年生研修】役職アンケート作成・集約（上級生意見＋顧問提出）',
        offset_days: -90,
        owner_role: 'leader',
        note: 'どんな役職が必要か考え、アンケートを作成・回答集約後、上級生の意見を添えて顧問へ提出。',
        require_submission: true,
        submission_prompt: 'アンケート集計結果と上級生の意見を報告してください'
      },
      {
        key: 'nh_p1_trial',
        phase: 'p1',
        phase_label: '① 1年生研修・次期役職決定',
        title: '【1年生研修】役職体験スケジュール実施（約1週間・柔軟設定）',
        offset_days: -75,
        owner_role: 'leader',
        note: '意見を踏まえて体験スケジュールを実施。期間は1週間を目安に柔軟に設定。',
        require_submission: true,
        submission_prompt: '体験実施の状況・気づきを報告してください'
      },
      {
        key: 'nh_p1_review',
        phase: 'p1',
        phase_label: '① 1年生研修・次期役職決定',
        title: '【1年生研修】振り返り（上級生＋顧問・部員聞き取り）',
        offset_days: -68,
        owner_role: 'advisor',
        note: '上級生＋顧問で振り返り、部員にも丁寧に聞き取りを行う。',
        require_submission: true,
        submission_prompt: '振り返りの要点を記録してください'
      },
      {
        key: 'nh_p1_announce',
        phase: 'p1',
        phase_label: '① 1年生研修・次期役職決定',
        title: '次年度役職発表 ⇒ 引継ぎ開始',
        offset_days: -63,
        owner_role: 'advisor',
        note: '決まったらできるだけ早く発表し、業務引継ぎを開始する。',
        require_submission: true,
        submission_prompt: '決定した新体制・役職を記録してください'
      },
      {
        key: 'nh_p2_spring_plan',
        phase: 'p2',
        phase_label: '② 次年度方針・春休み計画・業務引継ぎ',
        title: '春休みの日程・移行計画を決定（定演〜新入生オリエンテーション）',
        offset_days: -63,
        owner_role: 'leader',
        note: '定演終了後から新入生オリエンテーション・仮入部開始までの春休みの長さ、①次年度移行引継ぎ・②新入生準備の段取りを確定。',
        require_submission: true,
        submission_prompt: '春休みの日程・活動計画を報告してください'
      },
      {
        key: 'nh_p2_song_candidates',
        phase: 'p2',
        phase_label: '② 次年度方針・春休み計画・業務引継ぎ',
        title: '年間で取り組む曲の候補出し・方針検討',
        offset_days: -42,
        owner_role: 'conductor',
        note: '新体制で年間を通じて取り組む曲の素案・候補を整理する。',
        require_submission: false
      },
      {
        key: 'nh_p2_budget_consult',
        phase: 'p2',
        phase_label: '② 次年度方針・春休み計画・業務引継ぎ',
        title: '【次年度幹部×顧問】来年度の活動計画・必要経費の見通し相談（部費原案の前提整理）',
        offset_days: -35,
        owner_role: 'leader',
        note: '新体制の幹部（部長・副部長等）と顧問で、来年度の出場大会・レッスン・定演規模などの活動方針と必要経費の見通しを共有し、保護者会へ提示する部費原案の前提をすり合わせる。',
        require_submission: true,
        submission_prompt: '来年度の活動方針・優先したい取り組みの相談メモを記録してください'
      },
      {
        key: 'nh_p2_role_handover',
        phase: 'p2',
        phase_label: '② 次年度方針・春休み計画・業務引継ぎ',
        title: '役職別の業務引継ぎ・マニュアル＆ChoirLog運用共有',
        offset_days: -21,
        owner_role: 'leader',
        note: 'パートリーダー・指揮・部長/副部長・各係の手順、提出物、楽譜・備品管理方法を引継ぎ。',
        require_submission: true,
        submission_prompt: '引継ぎ完了状況と残課題を報告してください'
      },
      {
        key: 'nh_p3_shinkan_prep',
        phase: 'p3',
        phase_label: '③ 新入生準備・選曲・新体制始動',
        title: '新入生オリエンテーション・仮入部準備（1年生研修終了後から始動）',
        offset_days: -14,
        owner_role: 'leader',
        note: '案内資料・演奏曲・体験メニュー・勧誘導線を準備する。',
        require_submission: false
      },
      {
        key: 'nh_p3_contest_songs',
        phase: 'p3',
        phase_label: '③ 新入生準備・選曲・新体制始動',
        title: 'コンクール自由曲 候補選抜・次年度演奏曲の方向性確認',
        offset_days: -7,
        owner_role: 'conductor',
        note: '顧問・外部指導者・幹部で候補を絞り、新年度コンクール曲の方向性を固める。',
        require_submission: false
      },
      {
        key: 'nh_p3_kickoff',
        phase: 'p3',
        phase_label: '③ 新入生準備・選曲・新体制始動',
        title: '代交代・ChoirLog役職/名簿切替＆新年度体制スタート',
        offset_days: 0,
        owner_role: 'advisor',
        note: '名簿管理で役職・部長/副部長を更新し、新年度体制を正式始動。',
        require_submission: false
      }
    ]
  },
  {
    key: 'concours',
    group: 'event',
    label: '神奈川県合唱連盟コンクール（全日本合唱コンクール県大会）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['神奈川県合唱連盟', '県合唱連盟', '合唱連盟コンクール', '連盟コンクール', '全日本合唱コンクール', '県大会', '合唱コンクール'],
    items: [
      {
        key: 'renmei_accompanist',
        item_key: 'renmei_accompanist',
        phase: 'phase1',
        phase_label: 'フェーズ1：伴奏手配・連盟加盟・選曲',
        title: '【顧問】外部伴奏者の依頼・日程確保（県大会・関東大会日程含む／半年前目安）',
        offset_days: -180,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '半年前に県大会・関東大会候補日を含めて外部伴奏者の出演可否を確認・確保する',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '連盟コンクール伴奏謝礼・交通費予定' }
      },
      {
        key: 'renmei_affiliation_watch',
        item_key: 'renmei_affiliation_watch',
        phase: 'phase1',
        phase_label: 'フェーズ1：伴奏手配・連盟加盟・選曲',
        title: '【顧問】県合唱連盟 加盟登録・大会要項確認＆加盟費振込手続き',
        offset_days: -105,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '神奈川県合唱連盟HP等で年度加盟手続き・大会要項・申込締切を確認し、加盟費振込控えを保管',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '県合唱連盟加盟費' }
      },
      {
        key: 'renmei_score_copyright',
        item_key: 'renmei_score_copyright',
        phase: 'phase1',
        phase_label: 'フェーズ1：伴奏手配・連盟加盟・選曲',
        title: '【顧問】全日本課題曲集・自由曲原本楽譜（人数＋審査提出分）発注＆著作権・改変許諾確認',
        offset_days: -90,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '人数分＋審査員提出用原本を手配し、改変・移調・コピー有無と許諾書要否を確認',
        require_submission: false,
        accounting_meta: { payee_type: 'publisher', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '全日本課題曲集・自由曲原本楽譜' }
      },
      {
        key: 'renmei_song_time',
        item_key: 'renmei_song_time',
        phase: 'phase1',
        phase_label: 'フェーズ1：伴奏手配・連盟加盟・選曲',
        title: '【幹部・学指揮】課題曲・自由曲の決定と演奏時間計測（曲間込み規定時間厳守）・パート割確定',
        offset_days: -75,
        due_time: '09:00',
        owner_role: 'leader',
        advisor_only: false,
        note: '部門規定の演奏時間上限を曲間込みで計測し、パート割と練習計画を確定',
        require_submission: false
      },
      {
        key: 'renmei_entry_seal',
        item_key: 'renmei_entry_seal',
        phase: 'phase2',
        phase_label: 'フェーズ2：参加申込・抽選会・入場券集金',
        title: '【顧問】参加申込書作成・学校長公印決裁・提出＆参加費振込（控え保存）',
        offset_days: -50,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'mail',
        note: '表記ミス確認・校内起案・公印押印後に提出し、参加費振込控えと申込書PDF控えを保存',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '県大会参加費' }
      },
      {
        key: 'renmei_lottery_briefing',
        item_key: 'renmei_lottery_briefing',
        phase: 'phase2',
        phase_label: 'フェーズ2：参加申込・抽選会・入場券集金',
        title: '【顧問】代表者会議・演奏順抽選会出席（または結果確認）＆出演順・進行表の部内共有',
        offset_days: -35,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '決定した出演順・集合/受付時刻・会場動線を部内・伴奏者・保護者へ共有',
        require_submission: false
      },
      {
        key: 'renmei_ticket_survey',
        item_key: 'renmei_ticket_survey',
        phase: 'phase2',
        phase_label: 'フェーズ2：参加申込・抽選会・入場券集金',
        title: '【幹部】入場券（保護者・部員分）の希望枚数調査・部内集金',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'leader',
        advisor_only: false,
        note: '区分別希望枚数と集金現金の一致を確認し、顧問の振込手続きへ連携',
        require_submission: true,
        submission_prompt: '保護者・部員分の入場券希望枚数と集金合計額を報告してください'
      },
      {
        key: 'renmei_ticket_pay',
        item_key: 'renmei_ticket_pay',
        phase: 'phase2',
        phase_label: 'フェーズ2：参加申込・抽選会・入場券集金',
        title: '【顧問】入場券枚数報告・代金振込＆受領後の部内配布確認',
        offset_days: -21,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '参加費口座との混同に注意して一括購入手続きを行い、受領チケットの未配布ゼロを確認',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '入場券一括購入代金' }
      },
      {
        key: 'renmei_koushutsu',
        item_key: 'renmei_koushutsu',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・審査譜・当日しおり',
        title: '【顧問】出張申請・生徒公欠届・引率計画の校内手続き',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '校内決裁・公欠届・引率体制の事前確認を完了',
        require_submission: false
      },
      {
        key: 'renmei_judge_scores',
        item_key: 'renmei_judge_scores',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・審査譜・当日しおり',
        title: '【幹部・楽譜係】審査提出用楽譜（規定部数・原本・団体名明記・付箋）の準備確認',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'leader',
        advisor_only: false,
        submit_method: 'in_person',
        note: 'コピー不可の原本規定部数・演奏曲の付箋・団体名表記・許諾書添付を確認',
        require_submission: true,
        submission_prompt: '審査提出用原本楽譜の規定部数・団体名明記・付箋貼付の確認結果を報告してください'
      },
      {
        key: 'renmei_stage_rehearsal',
        item_key: 'renmei_stage_rehearsal',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・審査譜・当日しおり',
        title: '【学指揮・幹部】ステージ立ち位置表・入退場込み規定時間通し計測',
        offset_days: -10,
        due_time: '09:00',
        owner_role: 'conductor',
        advisor_only: false,
        note: '並び順・ピアノ配置・入退場・曲間込みのタイム計測結果を共有',
        require_submission: true,
        submission_prompt: 'ステージ配置図と入退場・曲間込みの通し計測タイムを報告してください'
      },
      {
        key: 'renmei_day_schedule',
        item_key: 'renmei_day_schedule',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・審査譜・当日しおり',
        title: '【幹部】当日スケジュール・集合時刻・経路・持ち物しおりの作成と周知',
        offset_days: -5,
        due_time: '09:00',
        owner_role: 'leader',
        advisor_only: false,
        action_type: 'day_schedule',
        note: '「🗓️ 当日予定・経路をつくる」から集合時刻・移動ルート・服装・持ち物を作成し保護者案内と合わせて周知',
        require_submission: true,
        submission_prompt: '当日しおりの公開完了と保護者案内を報告してください'
      },
      {
        key: 'renmei_fee_prep',
        item_key: 'renmei_fee_prep',
        phase: 'phase3',
        phase_label: 'フェーズ3：直前準備・審査譜・当日しおり',
        title: '【顧問】外部伴奏者の当日動線共有・謝礼/交通費/領収書準備',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '当日受付集合時刻・控室動線・謝礼封筒・領収書用紙を最終確認',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '県大会伴奏謝礼・交通費' }
      },
      {
        key: 'renmei_event_day',
        item_key: 'renmei_event_day',
        phase: 'phase4',
        phase_label: 'フェーズ4：大会当日・関東対応・事後処理',
        title: '【顧問】大会当日：受付提出（審査用楽譜等）・本番録音/撮影確認・講評/審査結果回収',
        offset_days: 0,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        submit_method: 'in_person',
        note: '受付締切時刻厳守。審査用原本楽譜提出・講評用紙・結果の回収を確認',
        require_submission: false
      },
      {
        key: 'renmei_review_record',
        item_key: 'renmei_review_record',
        phase: 'phase4',
        phase_label: 'フェーズ4：大会当日・関東対応・事後処理',
        title: '【学指揮・幹部】審査結果・講評の大会記録保存と審査員傾向分析を含む振り返り',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'conductor',
        advisor_only: false,
        note: '講評・録音・審査員傾向分析を大会記録と練習日誌へ保存し次のステージへ活かす',
        require_submission: false
      },
      {
        key: 'renmei_kanto_advance',
        item_key: 'renmei_kanto_advance',
        phase: 'phase4',
        phase_label: 'フェーズ4：大会当日・関東対応・事後処理',
        title: '【顧問・条件付】関東合唱コンクール推薦時：出場申込・遠征交通/バス手配・伴奏者日程確定',
        offset_days: 3,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        is_conditional: true,
        condition_type: 'kanto_advance',
        note: '関東大会進出時のみ実施。出場書類・バス/鉄道手配・宿泊有無・出張/公欠・伴奏者日程を即時調整',
        require_submission: false
      },
      {
        key: 'renmei_photo_settle',
        item_key: 'renmei_photo_settle',
        phase: 'phase4',
        phase_label: 'フェーズ4：大会当日・関東対応・事後処理',
        title: '【顧問】写真・録音購入案内の部内共有＆伴奏謝礼・交通費等の会計精算完了',
        offset_days: 10,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '業者案内・申込期限を部内共有し、全領収書・振込控えを会計管理へ確定記帳',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '連盟コンクール事後精算確認' }
      }
    ]
  },
  {
    key: 'kobunren_chorus',
    group: 'event',
    pack_type: 'kobunren_chorus',
    label: '高文連・県高等学校合唱祭（全国高総文祭派遣選考会）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['高文連', '県高等学校合唱祭', '神奈川県高等学校合唱祭', '高等学校合唱祭', '高総文祭', '派遣選考'],
    items: [
      {
        key: 'accompanist_booking',
        item_key: 'accompanist_booking',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '【顧問】外部伴奏者の依頼・日程確保（半年前目安）',
        offset_days: -180,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        note: '半年前に外部伴奏者の出演可否を確認して日程を押さえる',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '高文連伴奏者謝礼予定' }
      },
      {
        key: 'original_scores_order',
        item_key: 'original_scores_order',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '【顧問】演奏曲の原本楽譜手配・著作権確認（派遣選考時は購入原本3部必須）',
        offset_days: -45,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        note: 'コピー譜不可。派遣選考エントリー時は購入原本3部を含めて余裕を持って手配する',
        require_submission: false,
        accounting_meta: { payee_type: 'publisher', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '高文連原本楽譜（派遣選考時は原本3部）' }
      },
      {
        key: 'entry_confirm',
        item_key: 'entry_confirm',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '参加申込・派遣選考エントリー確認',
        offset_days: -35,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '参加申込書提出、全国高総文祭派遣選考へのエントリー有無・運営補助役員希望の確定',
        attachment_location: '大会記録 ＞ 要項・運営資料欄',
        attachment_target: 'event_records',
        note: '参加申込書提出、全国高総文祭派遣選考へのエントリー有無・運営補助役員希望の確定',
        require_submission: false
      },
      {
        key: 'stage_form_intro',
        item_key: 'stage_form_intro',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '舞台確認Googleフォーム入力・自校紹介文（250字）提出',
        offset_days: -17,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor', 'president'],
        visibility: 'all',
        advisor_only: false,
        submit_method: 'form',
        completion_criteria: 'ピアノ使用有無、撮影人数（最大2名）、貸切バス有無、入場アナウンス用自校紹介文（250字程度）をフォーム送信完了',
        attachment_location: '大会記録 ＞ 備考・タイムラインに紹介文テキストと舞台参考平面図PDFを保存',
        attachment_target: 'event_timeline',
        note: 'ピアノ使用有無・撮影人数（最大2名）・貸切バス有無・自校紹介文（250字程度）を入力して送信',
        require_submission: false
      },
      {
        key: 'briefing_meeting',
        item_key: 'briefing_meeting',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '参加団体説明会・生徒委員打合せ出席＆進行表周知',
        offset_days: -7,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor', 'committee'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '説明会出席（生徒委員＋顧問1名の出席必須／前回会場：柏陽高校）、本番2週間前送付の「進行表」による集合・出演時間の部員周知（更衣不可、メッセージカード用筆記用具持参、後方指定席2名のみの撮影許可証ルール徹底、ネット公開非許諾がある場合は申出済）',
        attachment_location: '大会記録 ＞ 資料欄に進行表PDF・出演ブロック表PDFを保存',
        attachment_target: 'event_records',
        note: '生徒委員＋顧問1名の出席必須（前回会場：柏陽高校）。更衣不可・メッセージカード用筆記用具持参・後方指定席2名のみの撮影許可証ルール・ネット公開非許諾申出を徹底周知',
        require_submission: false
      },
      {
        key: 'entry_fee_koushutsu',
        item_key: 'entry_fee_koushutsu',
        phase: 'kobunren_prep',
        phase_label: '事前申込・説明会',
        title: '【顧問】参加費振込・出張申請・生徒公欠届（引率計画）の校内手続き',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        note: '参加費振込控え保管と、出張申請・生徒公欠届・引率計画の校内決裁を完了',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '高文連参加費' }
      },
      {
        key: 'stage_flow_rehearsal',
        item_key: 'stage_flow_rehearsal',
        phase: 'kobunren_day',
        phase_label: '直前・当日',
        title: 'ステージ立ち位置・入退場動線・演奏時間通し確認',
        offset_days: -7,
        due_time: '09:00',
        owner_role: 'conductor',
        assignee_roles: ['conductor', 'leader'],
        visibility: 'all',
        advisor_only: false,
        note: '舞台配置・入退場・曲間込みの演奏時間を通しで確認',
        require_submission: false
      },
      {
        key: 'day_schedule_guide',
        item_key: 'day_schedule_guide',
        phase: 'kobunren_day',
        phase_label: '直前・当日',
        title: '当日スケジュール・集合時刻・経路・持ち物しおりの作成と周知',
        offset_days: -5,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['president', 'vicePresident'],
        visibility: 'all',
        advisor_only: false,
        action_type: 'day_schedule',
        note: '「🗓️ 当日予定・経路をつくる」から集合時刻・乗換経路・更衣不可・筆記用具持参・撮影ルールを周知',
        require_submission: true,
        submission_prompt: '当日しおり（集合時刻・経路・持ち物・撮影ルール）の公開完了を報告してください'
      },
      {
        key: 'flyer_check',
        item_key: 'flyer_check',
        phase: 'kobunren_day',
        phase_label: '直前・当日',
        title: '定期演奏会チラシの持ち込み部数・現物確認',
        offset_days: -1,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor', 'pr'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '本番前日夜までに、持参する定演チラシの部数と現物（束・梱包）を確認し当日荷物へセット完了',
        attachment_location: 'タスク詳細メモに持参部数を記録（チラシPDFは定演資料欄）',
        attachment_target: 'task_memo',
        note: '本番前日夜までに、持参する定演チラシの部数と現物（束・梱包）を確認し当日荷物へセット',
        require_submission: false
      },
      {
        key: 'dispatch_scores',
        item_key: 'dispatch_scores',
        phase: 'kobunren_day',
        phase_label: '直前・当日',
        title: '【派遣選考】提出用楽譜原本3部の受付提出（当日12:00厳守）',
        offset_days: 0,
        due_time: '12:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor', 'librarian'],
        visibility: 'all',
        advisor_only: false,
        is_conditional: true,
        condition_type: 'dispatch',
        submit_method: 'in_person',
        completion_criteria: 'コピー譜不可（プリント楽譜は購入原本）の楽譜3部を揃え、後半ブロック出演であっても当日12:00までに受付へ提出完了',
        attachment_location: 'タスク詳細メモに提出曲・版・部数確認を記録',
        attachment_target: 'task_memo',
        note: 'コピー譜不可（プリント楽譜は購入原本）。後半ブロック出演でも当日12:00までに受付提出厳守',
        require_submission: false
      },
      {
        key: 'score_ranking_record',
        item_key: 'score_ranking_record',
        phase: 'kobunren_post',
        phase_label: '大会記録・振り返り',
        title: '点数・順位の大会記録登録（全体公開）',
        offset_days: 1,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '審査員ごとの技術・表現・総合・順位、合計点、順位点を大会記録に登録し、全体公開で保存完了',
        attachment_location: '大会記録 ＞ 高文連のスコア記録欄（全体公開）',
        attachment_target: 'event_scores',
        note: '審査員別「技術・表現・総合・順位」と全体の「合計点・順位点」を全体公開で保存',
        require_submission: false
      },
      {
        key: 'critique_message_share',
        item_key: 'critique_message_share',
        phase: 'kobunren_post',
        phase_label: '大会記録・振り返り',
        title: '講評カード・生徒メッセージカードPDF共有と文字起こし記録',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '講評カードPDFと生徒メッセージカードPDFを大会記録タイムラインへ全体公開で投稿し、講評本文の文字起こしを審査員ごとの点数・順位と一緒に記録完了',
        attachment_location: '大会記録 ＞ 高文連タイムライン（PDF添付＋審査員別講評文字起こし欄）',
        attachment_target: 'event_timeline',
        note: '講評カードPDF・生徒メッセージカードPDFを全体公開投稿し、講評文字起こしを点数・順位と並べて記録',
        require_submission: false
      },
      {
        key: 'song_reflection_post',
        item_key: 'song_reflection_post',
        phase: 'kobunren_post',
        phase_label: '大会記録・振り返り',
        title: '演奏曲ごとの振り返り・次への課題投稿',
        offset_days: 3,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'all',
        advisor_only: false,
        completion_criteria: '演奏曲ごとの指摘と次への課題を整理し、大会記録に紐づけて投稿完了',
        attachment_location: '大会記録 ＞ 高文連タイムライン（曲別振り返り投稿）',
        attachment_target: 'event_timeline',
        note: '演奏曲ごとに指摘事項と次への課題を大会記録タイムラインへ投稿',
        require_submission: false
      },
      {
        key: 'post_accounting_settle',
        item_key: 'post_accounting_settle',
        phase: 'kobunren_post',
        phase_label: '大会記録・振り返り',
        title: '【顧問】外部伴奏者謝礼・交通費・参加費等の会計精算完了',
        offset_days: 5,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        note: '全領収書・振込控えを会計管理へ確定記帳して完了確認',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: '高文連伴奏謝礼・参加費精算確認' }
      },
      {
        key: 'award_report',
        item_key: 'award_report',
        phase: 'kobunren_award',
        phase_label: '表彰対応（顧問のみ）',
        title: '【表彰①：報告】管理職報告・朝の表彰報告',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        is_conditional: true,
        condition_type: 'award',
        completion_criteria: '管理職への結果報告および朝の職員打ち合わせ等での表彰報告を完了（※表彰手配完了とは分けて管理）',
        attachment_location: '事務タスク（顧問用）の完了記録',
        attachment_target: 'task_memo',
        note: '管理職報告と朝の職員打ち合わせでの表彰報告（※表彰手配とは別管理）',
        require_submission: false
      },
      {
        key: 'award_arrangement',
        item_key: 'award_arrangement',
        phase: 'kobunren_award',
        phase_label: '表彰対応（顧問のみ）',
        title: '【表彰②：手配】音楽科Classroomへの表彰状原本回収案内・表彰手配',
        offset_days: 5,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        visibility: 'advisor_only',
        advisor_only: true,
        is_conditional: true,
        condition_type: 'award',
        completion_criteria: '該当する音楽科3学年分の各期生（{{MUSIC_COHORTS}}）へ「期限までに表彰状原本を顧問へ持ってくること」をClassroomで案内し、原本回収と校内表彰手配を完了',
        attachment_location: '事務タスク（顧問用）メモにClassroom案内日・提出期限・回収状況を記録',
        attachment_target: 'task_memo',
        note: '対象期生（{{MUSIC_COHORTS}}）へClassroomで原本回収を案内し、回収日・提出期限・校内表彰手配状況をメモへ記録',
        require_submission: false
      }
    ]
  },
  {
    key: 'club_trial_summer',
    group: 'event',
    pack_type: 'club_trial',
    supportsObonShift: true,
    label: '部活動体験（8月末・夏休み広報＆体感編）',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['8月体験', '8月末', '夏の部活動体験', '夏休み体験', '部活動体験', '体験', '中学生', '学校説明会'],
    items: [
      {
        key: 'ct_s_01_classroom_guide',
        item_key: 'ct_s_01_classroom_guide',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】Classroom要項回収＆学校HP広報ルートの確認',
        offset_days: -35,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['部活動体験', '学校説明会', '希望者名簿', '会場割当', 'HP掲載依頼'],
        note: '教員用Classroomで「学校説明会」「部活動体験」「実施要項」「HP掲載」を検索し、開催日時・全体タイムテーブル・事前申込の有無・学校公式HP/SNSへの部活PR掲載締切を確認してリンクを保存する。',
        checklist: [
          { id: 'chk_1', label: 'Classroom要項URLの保存', done: false },
          { id: 'chk_2', label: '使用教室（音楽室・パート練習室）の確保確認', done: false },
          { id: 'chk_3', label: '総務・広報担当へHP事前PR記事の掲載可否確認', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_02_concept_teams',
        item_key: 'ct_s_02_concept_teams',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '広報コンセプト決定＆4班リーダー・担当割り振り',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['plan_mc_team'],
        recommended_role_label: '企画・MC班（部長・副部長）',
        visibility: 'all',
        advisor_only: false,
        note: '8月回のテーマ（例：「響きを浴びる＆3分でハモる楽しさ体感」）を決め、①広報デザイン班 ②企画・MC班 ③ワークショップ指導班 ④おもてなし・誘導班 の担当者を全員に割り振る。',
        checklist: [
          { id: 'chk_1', label: '全体コンセプト決定', done: false },
          { id: 'chk_2', label: '4班のメンバー割当とアプリ上の担当者設定', done: false },
          { id: 'chk_3', label: '昨年度の配布ビラ・反省ログの確認', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_03_pr_flyer',
        item_key: 'ct_s_03_pr_flyer',
        phase: 'pre_pr',
        phase_label: '事前広報・集客',
        title: '【事前広報】学校HP・説明会配布用「部活PR記事＆フライヤー」制作',
        offset_days: -28,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'pr'],
        recommended_role_label: '広報デザイン班',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '申込前の中学生・保護者の目を引くPR素材を作る。「音楽科も普通科も一緒に活動」「初心者スタートの先輩の割合」「夏コンや演奏会の写真」「体験当日にできること」を盛り込む。',
        checklist: [
          { id: 'chk_1', label: 'キャッチコピーと掲載写真（顔出し配慮済みの活動風景）選定', done: false },
          { id: 'chk_2', label: 'A4フライヤー＆HP掲載用紹介文の作成', done: false },
          { id: 'chk_3', label: '顧問チェック依頼（著作権・表記確認）', done: false },
          { id: 'chk_4', label: '校内掲示・HP掲載提出', done: false }
        ],
        require_submission: true,
        submission_prompt: 'フライヤー案・HP掲載用紹介文（またはDrive URL）を提出してください'
      },
      {
        key: 'ct_s_04_mini_zine',
        item_key: 'ct_s_04_mini_zine',
        phase: 'materials_space',
        phase_label: '配布物・空間広報',
        title: '【配布物広報】持ち帰り用「合唱部紹介ミニZINE（リーフレット）」制作',
        offset_days: -21,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'pr'],
        recommended_role_label: '広報デザイン班',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '当日来た中学生が家に帰って保護者と見返せる1枚（二つ折り等）の保存版カードを作る。1週間の練習スケジュール、年間イベント図鑑、先輩のリアル時間割（勉強との両立）、10月末の第2回体験＆次回本番の予告を掲載する。',
        checklist: [
          { id: 'chk_1', label: '先輩インタビュー（普通科・音楽科から各1〜2名）収録', done: false },
          { id: 'chk_2', label: '年間行事＆週間スケジュール図の作成', done: false },
          { id: 'chk_3', label: '保護者向け安心Q&A（部費・朝練/休日練の頻度・進路）欄の追加', done: false },
          { id: 'chk_4', label: '顧問チェック＆原稿FIX', done: false }
        ],
        require_submission: true,
        submission_prompt: 'ミニZINE原稿（またはDrive URL）を提出してください'
      },
      {
        key: 'ct_s_05_menu_design',
        item_key: 'ct_s_05_menu_design',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '当日60分メニュー設計＆体感ワークショップ企画',
        offset_days: -21,
        due_time: '09:00',
        owner_role: 'partLeader',
        assignee_roles: ['plan_mc_team', 'workshop_team', 'partLeader'],
        recommended_role_label: '企画・MC班・パートリーダー',
        visibility: 'all',
        advisor_only: false,
        note: '見学だけで終わらせない参加型メニューを組む。①アイスブレイク（カノンやリズム遊び） ②ハンドサイン和音シャワー（中学生を円で囲んで純正律の響きを至近距離で浴びせる） ③ミニ披露（2曲：コンクール曲＋耳馴染みのあるJ-POP合唱等）。',
        checklist: [
          { id: 'chk_1', label: '分刻みタイムテーブル（45分短縮版／60分標準版）作成', done: false },
          { id: 'chk_2', label: 'ミニ披露曲と体験フレーズの決定', done: false },
          { id: 'chk_3', label: '顧問への使用楽譜・コピー範囲確認', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_06_advisor_count1',
        item_key: 'ct_s_06_advisor_count1',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】1次申込人数の確認＆サマリーボード更新',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['希望者名簿', '部活動体験', '学校説明会'],
        note: 'Classroomで事前申込の中間集計を確認。氏名や中学校名などの個人情報は伏せ、「参加予定中学生数・保護者数・学年や経験有無の傾向」だけをサマリーボードに転記して生徒へ共有する。',
        checklist: [
          { id: 'chk_1', label: 'Classroom名簿の1次確認', done: false },
          { id: 'chk_2', label: 'サマリーボードの想定人数・教室情報の更新', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_07_qa_cards',
        item_key: 'ct_s_07_qa_cards',
        phase: 'followup_pr',
        phase_label: '座談会・フォロー広報',
        title: '【座談会広報】「質問トランプ」＆バディ配置表の作成',
        offset_days: -12,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['hospitality_team'],
        recommended_role_label: 'おもてなし・誘導班（1年生中心）',
        visibility: 'all',
        advisor_only: false,
        note: '中学生が緊張して質問できない時間をゼロにするため、引くだけでトークが弾む「よくある質問カード（勉強との両立、テスト前休み、初心者でもついていける？、音楽科と普通科の仲、昼休みの過ごし方など15枚）」を作る。また中学生1〜2人に高校生1人が隣につくバディ割当を決める。',
        checklist: [
          { id: 'chk_1', label: '質問カード15項目の作成・ラミネートまたは厚紙印刷', done: false },
          { id: 'chk_2', label: '参加想定人数に応じたバディ担当仮決め', done: false },
          { id: 'chk_3', label: 'ニックネーム＆合唱経験シール付き名札のデザイン', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_08_blackboard_pop',
        item_key: 'ct_s_08_blackboard_pop',
        phase: 'materials_space',
        phase_label: '配布物・空間広報',
        title: '【空間広報】ウェルカム黒板アート案＆校内誘導POP準備',
        offset_days: -7,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['hospitality_team'],
        recommended_role_label: 'おもてなし・誘導班・1年生',
        visibility: 'all',
        advisor_only: false,
        note: '昇降口から音楽室まで絶対に迷わせない歓迎案内POPと、音楽室に入った瞬間に「わっ！」となる黒板ウェルカムボード＆活動フォトギャラリー（過去の演奏会や合宿・普段のオフショット）を準備する。',
        checklist: [
          { id: 'chk_1', label: '校舎入口〜階段〜音楽室の誘導POP作成（矢印・残り距離入り）', done: false },
          { id: 'chk_2', label: '黒板アートの下絵デザインとチョーク色確認', done: false },
          { id: 'chk_3', label: '音楽室背面の活動フォトボード展示準備', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_09_advisor_final',
        item_key: 'ct_s_09_advisor_final',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】最終確定人数・欠席連絡ルート・保険確認',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['希望者名簿', '部活動体験', '会場割当'],
        note: 'Classroomで最終名簿・当日受付場所・傷害保険対象ルール・完了後の校内報告フォームを確認し、サマリーボードの確定人数を更新する。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_s_10_print_rehearsal',
        item_key: 'ct_s_10_print_rehearsal',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '配布物一斉印刷＆15分模擬リハーサル（中学生役ロールプレイ）',
        offset_days: -2,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['all_members'],
        recommended_role_label: '全員',
        visibility: 'all',
        advisor_only: false,
        note: '確定人数＋保護者＋予備10部でリーフレット・体験用歌詞カード・名札を印刷してセット組みする。部活内の15分を使い、1年生が中学生役になって受付→誘導→MC→和音シャワー→座談会の通しリハを行う。',
        checklist: [
          { id: 'chk_1', label: 'リーフレット・名札・アンケートの人数分セット封入', done: false },
          { id: 'chk_2', label: 'MC〜ワークショップ〜座談会の時間計測リハ', done: false },
          { id: 'chk_3', label: '空調・冷水または休憩導線の確認', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_11_event_day',
        item_key: 'ct_s_11_event_day',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: 'T-1日〜当日｜会場ブランディング設営・誘導配置・体験本番',
        offset_days: 0,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['all_members'],
        recommended_role_label: '全員',
        visibility: 'all',
        advisor_only: false,
        note: '開始45分前までに黒板アート完成・椅子と譜面台配置・フォトギャラリー掲示を完了。開始20分前に昇降口・階段へ誘導係（1年生）を配置し、笑顔で迎え入れる。終了前に必ず「10月末の体験ではパート別音取りができるよ！」と次回予告を行う。',
        checklist: [
          { id: 'chk_1', label: '黒板アート＆フォト展示仕上げ', done: false },
          { id: 'chk_2', label: '誘導係の配置完了（開始20分前）', done: false },
          { id: 'chk_3', label: '体験＆座談会本番・感想ミニカード回収', done: false },
          { id: 'chk_4', label: '【顧問】保護者個別質問対応＆校内出欠報告', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_s_12_post_report',
        item_key: 'ct_s_12_post_report',
        phase: 'followup_pr',
        phase_label: '座談会・フォロー広報',
        title: '【事後広報】学校HP用「体験レポート記事」作成＆10月回への引き継ぎ記録',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'president'],
        recommended_role_label: '広報デザイン班・部長',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '来てくれた中学生へのお礼と、今回来られなかった中学生へのアピールを兼ねて、当日の盛り上がり（黒板アート写真や後ろ姿の活動風景※個人情報・顔出し厳守）を300字程度のレポート記事にまとめ、顧問経由で学校HPへ掲載依頼する。また出た質問と反省を日誌に記録する。',
        checklist: [
          { id: 'chk_1', label: '中学生アンケート・出た質問の集計', done: false },
          { id: 'chk_2', label: '学校HP掲載用レポート文＆写真の提出', done: false },
          { id: 'chk_3', label: '10月末体験に向けた改善メモをアプリ日誌に保存', done: false }
        ],
        require_submission: true,
        submission_prompt: 'HPレポート記事（約300字）と改善メモの記録完了を報告してください'
      }
    ]
  },
  {
    key: 'club_trial_autumn',
    group: 'event',
    pack_type: 'club_trial',
    supportsObonShift: false,
    label: '部活動体験（10月末・秋のリピーター＆実践編）',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['10月体験', '10月末', '秋の部活動体験', '第2回体験', '第2回部活動体験', '秋体験'],
    items: [
      {
        key: 'ct_a_01_classroom_link',
        item_key: 'ct_a_01_classroom_link',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】10月回Classroom要項確認＆8月回ログの紐づけ',
        offset_days: -30,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['部活動体験', '学校説明会', '希望者名簿', '会場割当', 'HP掲載依頼'],
        note: '教員用Classroomで秋の説明会・部活動体験要項を確認し、サマリーボードを立ち上げる。8月回の振り返りログと配布資料フォルダを引き継ぎリンクに設定する。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_a_02_theme_review',
        item_key: 'ct_a_02_theme_review',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '8月回振り返り分析＆「リピーター歓迎＋実践型」広報テーマ設計',
        offset_days: -25,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['plan_mc_team'],
        recommended_role_label: '企画・MC班（部長・副部長）',
        visibility: 'all',
        advisor_only: false,
        note: '8月回で出た質問とアンケートを見返し、10月回のテーマ（例：「先輩と一緒に1フレーズ仕上げる実践体験＆リアル高校生活トーク」）を決定する。8月にも来てくれたリピーター中学生を飽きさせない別メニュー／特別パート割当も用意する。',
        checklist: [
          { id: 'chk_1', label: '8月回ログの確認と改善点3つの決定', done: false },
          { id: 'chk_2', label: 'リピーター確認方法と歓迎演出の決定', done: false },
          { id: 'chk_3', label: '4班の担当再割当（2年生・パートリーダーを指導前面へ）', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_a_03_autumn_pr',
        item_key: 'ct_a_03_autumn_pr',
        phase: 'pre_pr',
        phase_label: '事前広報・集客',
        title: '【事前広報】学校HP秋号PR「受検生応援＆実践体験のお知らせ」発信',
        offset_days: -21,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'pr'],
        recommended_role_label: '広報デザイン班',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '受検勉強が本格化する中3生に向けて、「8月とは違う曲・パート別ミニクリニックを実施！」「勉強や実技対策との両立も先輩に直接聞ける！」と打ち出した秋仕様の告知記事・フライヤーを作成し、顧問経由でHP等へ出す。',
        checklist: [
          { id: 'chk_1', label: '秋仕様の告知文＆写真選定', done: false },
          { id: 'chk_2', label: '8月参加者の感想コメント（匿名抜粋）を盛り込んだフライヤー更新', done: false },
          { id: 'chk_3', label: '顧問チェック＆HP掲載依頼', done: false }
        ],
        require_submission: true,
        submission_prompt: '秋仕様フライヤー・HP告知文（またはDrive URL）を提出してください'
      },
      {
        key: 'ct_a_04_leaflet_card',
        item_key: 'ct_a_04_leaflet_card',
        phase: 'materials_space',
        phase_label: '配布物・空間広報',
        title: '【配布物広報】部紹介リーフレット秋版アップデート＆受検応援メッセージカード作成',
        offset_days: -18,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'pr'],
        recommended_role_label: '広報デザイン班',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '8月版リーフレットの最新情報（秋〜冬の演奏会予定・コンクール結果等）を更新し、さらに部員手書き（または印刷＋一言手書き）の「受検応援＆春に音楽室で待ってるよ栞（メッセージカード）」をノベルティとして準備する。',
        checklist: [
          { id: 'chk_1', label: 'リーフレットの秋冬スケジュール更新', done: false },
          { id: 'chk_2', label: '受検応援しおり（メッセージカード）の作成', done: false },
          { id: 'chk_3', label: '保護者向け学業・進路・年間費用目安シートの点検', done: false }
        ],
        require_submission: true,
        submission_prompt: 'リーフレット秋版と応援カードの確認状況を報告してください'
      },
      {
        key: 'ct_a_05_clinic_menu',
        item_key: 'ct_a_05_clinic_menu',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '実践メニュー設計（パート別15分音取りクリニック＆合同ミニ録音）',
        offset_days: -14,
        due_time: '09:00',
        owner_role: 'partLeader',
        assignee_roles: ['workshop_team', 'partLeader'],
        recommended_role_label: 'ワークショップ指導班・パートリーダー',
        visibility: 'all',
        advisor_only: false,
        note: '高校生が先生役になって各パートに分かれ、発声のコツ（姿勢・ブレス・母音）と短い合唱フレーズ（3〜4声のサビ等）を15分で音取りし、最後に全員で合わせてその場で録音・聴き合いをして達成感を共有するプログラムを組む。',
        checklist: [
          { id: 'chk_1', label: '体験用3〜4声フレーズの選定とパート別指導ポイント統一', done: false },
          { id: 'chk_2', label: 'パートリーダーの教え方打ち合わせ（専門用語を噛み砕く工夫）', done: false },
          { id: 'chk_3', label: '披露曲（秋冬のレパートリー）の決定', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_a_06_advisor_count1',
        item_key: 'ct_a_06_advisor_count1',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】1次申込人数＆リピーター有無の確認・サマリー共有',
        offset_days: -10,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['希望者名簿', '部活動体験', '学校説明会'],
        note: 'Classroomの名簿から想定人数（および可能なら8月参加との重複人数傾向※氏名は伏せる）を確認し、サマリーボードを更新する。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_a_07_talk_theme',
        item_key: 'ct_a_07_talk_theme',
        phase: 'followup_pr',
        phase_label: '座談会・フォロー広報',
        title: '【座談会広報】「入部後のリアル＆受検期の乗り切り方」トークテーマ準備',
        offset_days: -7,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['hospitality_team'],
        recommended_role_label: '座談会・おもてなし班',
        visibility: 'all',
        advisor_only: false,
        note: '10月の中学生が本当に聞きたい「秋〜直前期のモチベーション維持」「入学後すぐの部活仮入部の流れ」「普通科と音楽科それぞれの授業後の動き」「兼部や通学時間のリアル」を話せるトークシートとバディ割当を作る。',
        checklist: [
          { id: 'chk_1', label: '秋用トークカード追加作成', done: false },
          { id: 'chk_2', label: '普通科・音楽科バランスの取れた座談会グループ編成案作成', done: false }
        ],
        require_submission: false
      },
      {
        key: 'ct_a_08_advisor_final',
        item_key: 'ct_a_08_advisor_final',
        phase: 'advisor_support',
        phase_label: '顧問後方支援（ロック）',
        title: '【顧問専用】最終確定人数の反映＆会場・受付確認',
        offset_days: -3,
        due_time: '09:00',
        owner_role: 'advisor',
        assignee_roles: ['advisor'],
        recommended_role_label: '顧問',
        visibility: 'advisor_only',
        advisor_only: true,
        classroom_keywords: ['希望者名簿', '会場割当', '部活動体験'],
        note: 'Classroomで最終人数を確認してサマリーボードを確定させ、パート練習室の併用可否を最終確認する。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_a_09_print_rehearsal',
        item_key: 'ct_a_09_print_rehearsal',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: '印刷・応援カード仕上げ＆パート別指導リハーサル',
        offset_days: -2,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['all_members'],
        recommended_role_label: '全員',
        visibility: 'all',
        advisor_only: false,
        note: 'リーフレット秋版・体験楽譜・受検応援カードを人数＋予備分セットし、パートリーダーが1年生を中学生に見立てて「15分で楽しくハモらせる」模擬クリニックを行う。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_a_10_event_day',
        item_key: 'ct_a_10_event_day',
        phase: 'workshop',
        phase_label: '体験企画・指導',
        title: 'T-1日〜当日｜秋仕様ウェルカム設営・実践クリニック・座談会本番',
        offset_days: 0,
        due_time: '09:00',
        owner_role: 'member',
        assignee_roles: ['all_members'],
        recommended_role_label: '全員',
        visibility: 'all',
        advisor_only: false,
        note: '黒板ウェルカムボード（秋デザイン＋リピーター歓迎メッセージ）と活動ギャラリーを設営。誘導・パート別音取り・合同録音聴き合い・少人数座談会を実施し、帰りに受検応援カードを手渡して見送る。',
        checklist: [],
        require_submission: false
      },
      {
        key: 'ct_a_11_post_handover',
        item_key: 'ct_a_11_post_handover',
        phase: 'followup_pr',
        phase_label: '座談会・フォロー広報',
        title: '【事後広報】お礼HPレポート公開＆来年度新入生勧誘（春の新歓）への引き継ぎ',
        offset_days: 2,
        due_time: '09:00',
        owner_role: 'leader',
        assignee_roles: ['pr_design_team', 'president'],
        recommended_role_label: '広報デザイン班・部長',
        visibility: 'all',
        advisor_only: false,
        doc_status_mode: 'pr_workflow',
        doc_status: 'not_started',
        note: '10月回の開催レポートを学校HP用に出稿し、8月・10月を通じて効果が高かった広報物・質問トップ10・来春4月の新入生歓迎会（仮入部）にそのまま流用できる素材リンクをアプリにアーカイブする。',
        checklist: [
          { id: 'chk_1', label: 'HP用お礼レポート記事提出', done: false },
          { id: 'chk_2', label: '4月の新歓・仮入部に流用する資料と改善点のまとめ記録', done: false }
        ],
        require_submission: true,
        submission_prompt: 'お礼HPレポート記事と春の新歓への引き継ぎ素材リンクを報告してください'
      }
    ]
  },
  {
    key: 'cultural_festival',
    group: 'event',
    label: '文化祭',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['文化祭', '学園祭', '校内祭'],
    items: [
      {
        title: '完成目標日の設定、普段と異なるパート割りの実施',
        offset_days: -30,
        owner_role: 'conductor',
        note: '特別編成のパート割りと完成目標日を全体共有',
        require_submission: false
      },
      {
        title: '録音提出とフィードバック',
        offset_days: -14,
        owner_role: 'partLeader',
        note: 'パート別／全体の録音提出と改善フィードバック実施',
        require_submission: true,
        submission_prompt: '録音提出状況とフィードバック完了を報告してください'
      },
      {
        title: 'GP・伴奏合わせの段取り確認',
        offset_days: -7,
        owner_role: 'conductor',
        note: 'リハーサル時間・会場・伴奏者との最終合わせを確認',
        require_submission: false
      },
      {
        title: '本番動画の撮影と広報利用の検討',
        offset_days: 0,
        owner_role: 'leader',
        note: '撮影担当の確認、SNS・広報利用の可否チェック',
        require_submission: false
      }
    ]
  },
  {
    key: 'internal_concours',
    group: 'event',
    label: '部内コンクール',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['部内コンクール', '部内コン', 'ソロ'],
    items: [
      {
        title: '演奏順表の作成・採点表フォームの用意',
        offset_days: -14,
        owner_role: 'leader',
        note: '出演順・伴奏者の重なり確認、採点フォームのテスト送信',
        require_submission: true,
        submission_prompt: '演奏順表と採点フォームURLを提出してください'
      },
      {
        title: '演奏動画のアップロード',
        offset_days: 1,
        owner_role: 'member',
        note: '部内共有フォルダへのアップロードとファイル名整理',
        require_submission: false
      },
      {
        title: '採点結果・コメントの集計と個別通知',
        offset_days: 4,
        owner_role: 'advisor',
        note: '誤送信に注意して各部員へ個別フィードバック通知',
        require_submission: true,
        submission_prompt: '集計・個別通知の完了を報告してください'
      },
      {
        title: '未発表者の日程調整（伴奏者の都合優先）',
        offset_days: 5,
        owner_role: 'conductor',
        note: '欠席者等の追試日程を伴奏者の予定最優先で調整',
        require_submission: false
      }
    ]
  },
  {
    key: 'school_visit',
    group: 'event',
    label: '他校練習見学',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['見学', '他校'],
    items: [
      {
        title: '参加希望の取りまとめ',
        offset_days: -14,
        owner_role: 'leader',
        note: '参加人数を確定し相手校・顧問へ連絡',
        require_submission: true,
        submission_prompt: '参加人数・名簿の取りまとめ結果を報告してください'
      },
      {
        title: '集合時刻・持参物（筆記用具・課題曲集等）の案内',
        offset_days: -5,
        owner_role: 'leader',
        note: '服装・移動手段・持ち物を全体周知',
        require_submission: false
      },
      {
        title: '見学結果の共有と、自部に取り入れることの検討',
        offset_days: 3,
        owner_role: 'conductor',
        note: '学んだ練習法・気づきをまとめ、次回以降の練習計画に反映',
        require_submission: false
      }
    ]
  },
  {
    key: 'joint_practice',
    group: 'event',
    label: '合同練習・歌交換会',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: false,
    keywords: ['合同練習', '歌交換', '交流会'],
    items: [
      {
        title: '歌う曲の決定（相手校との調整含む）',
        offset_days: -30,
        owner_role: 'conductor',
        note: '自校発表曲・合同曲の選定と楽譜確認',
        require_submission: false
      },
      {
        title: '伴奏者の調整と事前合わせ',
        offset_days: -14,
        owner_role: 'conductor',
        note: '伴奏担当・合わせ日程・楽譜受け渡しを調整',
        require_submission: false
      },
      {
        title: '集合時刻・場所・持ち物の周知',
        offset_days: -7,
        owner_role: 'leader',
        note: '会場アクセス・楽譜・上履き等の案内',
        require_submission: false
      },
      {
        title: '実施後の振り返りコメント投稿・共有',
        offset_days: 3,
        owner_role: 'member',
        note: '他校の演奏から学んだ点・自校の課題を共有',
        require_submission: false
      }
    ]
  },
  {
    key: 'fureai_youth',
    group: 'event',
    label: 'ふれあいコンサート',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['ふれあい', 'ふれあいコンサート'],
    items: [
      {
        title: '出演順の確認と全体共有',
        offset_days: -10,
        owner_role: 'leader',
        note: '出演時刻・待機場所・リハーサル順を共有',
        require_submission: false
      },
      {
        title: '持ち物（体育館履き等）・集合動線の最終確認',
        offset_days: -7,
        owner_role: 'leader',
        note: '体育館履き・衣装・楽譜フォルダなど会場特有の持ち物を明記',
        require_submission: false
      }
    ]
  },
  {
    key: 'regional_kobenren',
    group: 'event',
    label: '地域・施設依頼演奏（虹の家／もみの木 等）',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['虹の家', 'もみの木', '依頼演奏', '地域', '施設'],
    items: [
      {
        title: '他団体と曲が重ならないかの選曲調整',
        offset_days: -35,
        owner_role: 'conductor',
        note: '出演団体間の曲目重複チェックと調整連絡',
        require_submission: true,
        submission_prompt: '確定した選曲と重複確認結果を報告してください'
      },
      {
        title: '全体合唱など合同演目の伴奏担当推薦・依頼、楽譜配布',
        offset_days: -28,
        owner_role: 'advisor',
        note: '伴奏担当の決定・楽譜配布・事前連絡',
        require_submission: false
      },
      {
        title: '参加人数の確定・運営マニュアルの確認',
        offset_days: -21,
        owner_role: 'leader',
        note: '出席者リスト確定と当日の運営ルール把握',
        require_submission: true,
        submission_prompt: '確定した参加人数とマニュアル確認結果を報告してください'
      },
      {
        title: '運営補助役員の担当・点呼時刻確認、伴奏タイミング事前確認と訂正連絡',
        offset_days: -14,
        owner_role: 'leader',
        note: '係分担・点呼時刻・伴奏の入りタイミングを確認し訂正があれば即時連絡',
        require_submission: false
      },
      {
        title: '送迎時刻から逆算した当日予定作成・会場写真による演奏位置確認',
        offset_days: -10,
        owner_role: 'leader',
        note: '送迎・移動時間から逆算したタイムテーブル作成、立ち位置確認',
        require_submission: true,
        submission_prompt: '当日予定表・立ち位置案を提出してください'
      },
      {
        title: 'GP（ゲネプロ）実施',
        offset_days: -5,
        owner_role: 'conductor',
        note: '本番想定の通し練習・曲間と入退場の確認',
        require_submission: false
      }
    ]
  },
  {
    key: 'ensemble',
    group: 'event',
    label: 'アンコン（アンサンブルコンテスト）',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['アンコン', 'アンサンブル'],
    items: [
      {
        title: '出場形態（女声・混声・男声）の検討、候補曲提示と投票・曲決め',
        offset_days: -60,
        owner_role: 'conductor',
        note: '編成人数・バランスを考慮し投票等で決定',
        require_submission: false
      },
      {
        title: '団体名の決定と期限内報告、申込・表記ミス訂正連絡',
        offset_days: -45,
        owner_role: 'leader',
        note: 'チーム名・曲名・作曲者表記を精査して期限内に提出',
        require_submission: true,
        submission_prompt: '確定した団体名・申込内容を報告してください'
      },
      {
        title: '音取り・歌詞入れ完了の課題提出、曲目の最終決定',
        offset_days: -28,
        owner_role: 'partLeader',
        note: '音取り・歌詞入れの到達確認と最終曲目確定',
        require_submission: true,
        submission_prompt: '音取り・歌詞入れ完了状況と最終曲目を報告してください'
      },
      {
        title: 'タイムテーブルの確認・ホール練習の周知',
        offset_days: -10,
        owner_role: 'leader',
        note: '本番タイムテーブル・ホール練習の日時と集合を周知',
        require_submission: false
      }
    ]
  },
  {
    key: 'regular_concert',
    group: 'event',
    label: '定期演奏会',
    category: '定期演奏会',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['定期演奏会', '定演', 'リサイタル'],
    items: [
      {
        title: 'ホール抽選・会場確定',
        offset_days: -180,
        owner_role: 'advisor',
        note: '抽選申込・本予約・利用規約および付帯設備の確認',
        require_submission: true,
        submission_prompt: '確定した会場・日程・予約内容を報告してください'
      },
      {
        title: 'ポスター／チラシの制作・校正',
        offset_days: -75,
        owner_role: 'leader',
        note: '学校名・ホール名の正式表記、開場開演時刻、電話番号・QRを厳重に校正',
        require_submission: true,
        submission_prompt: '校正用のポスター／チラシデータURLを提出してください'
      },
      {
        title: '印刷物（ポスター・チラシ・プログラム）の回収・保管・配布',
        offset_days: -45,
        owner_role: 'leader',
        note: '納品数確認、保管場所周知、関係先・校内への配布計画実行',
        require_submission: false
      },
      {
        title: '舞台図の確認・ホール見学会（下見）の計画と実施',
        offset_days: -30,
        owner_role: 'conductor',
        note: 'ひな壇・ピアノ位置・照明・音響の舞台図作成と事前下見',
        require_submission: true,
        submission_prompt: '舞台図・ホール下見の記録を提出してください'
      }
    ]
  },
  // ② スポット実施日逆算型（ホール練習・外部指導者レッスン）
  {
    key: 'hall_practice',
    group: 'spot',
    label: 'ホール練習（外部会場練習）',
    category: '合宿・行事',
    dateMode: 'lesson',
    includeCommonDefault: false,
    keywords: ['ホール練習', 'ホール練', '外部練習', '外部練', '外部会場', '会場練'],
    items: [
      {
        key: 'hall_accompanist',
        item_key: 'hall_accompanist',
        title: '【顧問】外部伴奏者・外部講師の依頼・日程確保（半年前目安）',
        offset_days: -180,
        owner_role: 'advisor',
        advisor_only: true,
        note: 'ホール練習日の半年前を目安に外部伴奏者・外部講師の出演可否を確認して日程を押さえる',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'ホール練伴奏・講師謝礼予定' }
      },
      {
        key: 'hall_lottery_pay',
        item_key: 'hall_lottery_pay',
        title: '【顧問】ホール抽選申込・本予約確定・施設利用料の納付手続き',
        offset_days: -90,
        owner_role: 'advisor',
        advisor_only: true,
        note: 'ホールの抽選申込・本予約手続き・施設利用料の支払期限を確認し、支払控えを保管',
        require_submission: false,
        accounting_meta: { payee_type: 'organizer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'ホール施設利用料' }
      },
      {
        key: 'hall_facility_check',
        item_key: 'hall_facility_check',
        title: 'ホール予約内容・利用区分・付帯設備（ピアノ・反響板・譜面台）の確認',
        offset_days: -14,
        owner_role: 'advisor',
        note: '利用時間枠（準備・片付け含む）、ピアノ使用・調律、反響板・雛壇・譜面台等の申請確認',
        require_submission: true,
        submission_prompt: '利用区分・使用設備・入退館ルールの確認結果を報告してください'
      },
      {
        key: 'hall_school_approval',
        item_key: 'hall_school_approval',
        title: '【顧問】校外活動届・出張申請（引率計画）の校内手続き',
        offset_days: -14,
        owner_role: 'advisor',
        advisor_only: true,
        note: '校外活動届・引率出張申請・緊急連絡体制の校内決裁を完了',
        require_submission: false
      },
      {
        key: 'hall_day_schedule',
        item_key: 'hall_day_schedule',
        title: '当日スケジュール・集合時刻・乗換経路・持ち物の作成と周知',
        offset_days: -7,
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: 'サブタスクの「🗓️ 当日予定・経路をつくる」から集合場所・乗換ルート・持ち物・入退館時刻を作成して公開',
        require_submission: true,
        submission_prompt: '「🗓️ 当日予定・経路をつくる」で当日予定を公開し、完了報告してください'
      },
      {
        key: 'hall_timetable_equip',
        item_key: 'hall_timetable_equip',
        title: 'ホール練習の時間割（曲目配分・セッティング・休憩）作成＆録音機材・備品持参担当決め',
        offset_days: -3,
        owner_role: 'conductor',
        note: '設営・撤収時間を除いた実練習時間で曲目配分・立ち位置確認メニューを作成し、録音機材・譜面台等備品の持参担当を確定',
        require_submission: false
      },
      {
        key: 'hall_fee_prep',
        item_key: 'hall_fee_prep',
        title: '【顧問】外部伴奏者・講師への当日入館案内と謝礼・交通費・領収書準備',
        offset_days: -3,
        owner_role: 'advisor',
        advisor_only: true,
        note: '楽屋口・集合時刻・入館手順を共有し、謝礼封筒と領収書用紙を準備',
        require_submission: false,
        accounting_meta: { payee_type: 'lecturer', expected_amount: null, paid: false, refund_check: false, refund_done: false, memo: 'ホール練伴奏・講師謝礼当日準備' }
      },
      {
        key: 'hall_remind_1d',
        item_key: 'hall_remind_1d',
        title: '前日リマインド（集合場所・交通系ICチャージ・遅刻連絡ルール・持ち物）',
        offset_days: -1,
        owner_role: 'leader',
        note: '楽譜・靴・飲み物・昼食・ICカード残高など忘れ物防止の声かけ',
        require_submission: false
      },
      {
        key: 'hall_cleanup_day',
        item_key: 'hall_cleanup_day',
        title: '退館前の原状復帰・忘れ物チェック・鍵返却／精算確認',
        offset_days: 0,
        owner_role: 'leader',
        note: '備品返却・ゴミ持ち帰り・控室と舞台の忘れ物ゼロ確認',
        require_submission: false
      },
      {
        key: 'hall_review_settle',
        item_key: 'hall_review_settle',
        title: 'ホール練習の録音共有・響き/バランス振り返り＆付帯設備等の精算記録',
        offset_days: 3,
        owner_role: 'conductor',
        note: '録音を共有して響き・バランス・立ち位置の課題を整理し、付帯設備費や謝礼の精算完了を確認',
        require_submission: false
      }
    ]
  },
  {
    key: 'external_lesson',
    group: 'spot',
    label: '外部指導者レッスン',
    category: '合宿・行事',
    dateMode: 'lesson',
    includeCommonDefault: false,
    keywords: ['レッスン', '外部指導', 'ボイトレ', '講習'],
    items: [
      {
        title: '受講希望者の集約',
        offset_days: -14,
        owner_role: 'leader',
        note: '希望者・希望曲・希望時間帯を取りまとめ',
        require_submission: false
      },
      {
        title: '事前の録音提出による受講可否確認',
        offset_days: -7,
        owner_role: 'partLeader',
        note: '事前課題の録音提出状況を確認し受講可否を確定',
        require_submission: true,
        submission_prompt: '事前録音の提出状況と受講対象者を報告してください'
      },
      {
        title: '受講順の決定と全体周知',
        offset_days: -5,
        owner_role: 'conductor',
        note: 'タイムスケジュール・伴奏者の移動を含めて周知',
        require_submission: false
      },
      {
        title: '会場の鍵手配・設備確認',
        offset_days: -3,
        owner_role: 'advisor',
        note: '使用部屋の予約・鍵の受取方法・ピアノ／空調の確認',
        require_submission: true,
        submission_prompt: '使用会場と鍵手配の完了を報告してください'
      },
      {
        title: 'レッスンで学んだことの共有',
        offset_days: 3,
        owner_role: 'member',
        note: '受講メモ・録音を整理し部員全体へフィードバック共有',
        require_submission: false
      }
    ]
  },
  // ③ 通年・日常チェックリスト型（期限なし）
  {
    key: 'daily_ops',
    group: 'daily',
    label: '日常運営チェックリスト',
    category: '日常運営',
    dateMode: 'none',
    includeCommonDefault: false,
    keywords: ['日常', '運営', '備品'],
    items: [
      {
        title: '欠席・遅刻・早退連絡フォームと確認シートの運用',
        offset_days: null,
        owner_role: 'leader',
        note: '連絡ルールの周知・シートの定期確認',
        require_submission: false
      },
      {
        title: '朝練習で合唱室を使う際の前日までの連絡、合唱室の整理整頓',
        offset_days: null,
        owner_role: 'leader',
        note: '前日連絡の徹底、鍵・譜面台・椅子・空調の原状復帰',
        require_submission: false
      },
      {
        title: '移動ド楽譜の作成・配布と訂正連絡',
        offset_days: null,
        owner_role: 'conductor',
        note: '配布済み楽譜に修正があれば速やかに訂正連絡',
        require_submission: false
      },
      {
        title: '楽器の修繕依頼・状態確認',
        offset_days: null,
        owner_role: 'advisor',
        note: 'ピアノ調律・キーボード・備品楽器の不具合確認と修繕手配',
        require_submission: true,
        submission_prompt: '不具合箇所・修繕依頼状況を報告してください'
      },
      {
        title: '備品（ヨガマット、ミニキーボード、楽譜等）の回収・配布・記名',
        offset_days: null,
        owner_role: 'member',
        note: '貸出リスト更新、紛失防止の記名チェック',
        require_submission: false
      }
    ]
  },
  // ④ 顧問専用テンプレート（非顧問には非表示・作成時に親/サブタスク双方 advisor_only: true）
  {
    key: 'advisor_year_end_accounting',
    group: 'advisor',
    label: '🔒 年度末会計締め・追徴＆次年度部費改定（定演基準）',
    category: '会計・備品',
    dateMode: 'event',
    includeCommonDefault: false,
    advisor_only: true,
    keywords: ['会計締め', '追徴', '部費改定', '年度末会計'],
    items: [
      {
        title: '未払い講師謝礼・立替金の全件精算＆領収書回収',
        offset_days: -40,
        owner_role: 'advisor',
        note: '顧問事務の未払いまとめ・会計管理の未精算立替を確認し、領収書を回収',
        require_submission: false
      },
      {
        title: '次年度幹部と来年度の活動計画・必要経費見通しを相談（部費原案の前提確認）',
        offset_days: -35,
        owner_role: 'advisor',
        note: '来年度の幹部（次期部長・副部長等）と活動方針・必要経費の見通しを話し合い、保護者会へ出す部費原案の根拠を整理する',
        require_submission: false
      },
      {
        title: '定演見込経費を含めた年度末着地試算・超過額（追徴額）の確定',
        offset_days: -30,
        owner_role: 'advisor',
        note: '定期演奏会の残額見込を含めて収支試算し、1人あたりの追徴額を確定。会計管理『科目・予算』タブの部費シミュレーターで生徒数別の来年度部費原案も試算',
        require_submission: false
      },
      {
        title: '超過分徴収文書・次年度部費再検討依頼書の作成と校内起案',
        offset_days: -24,
        owner_role: 'advisor',
        note: '3月初旬を目途に顧問事務・文書生成から会計データ差込で作成し校内起案',
        require_submission: true,
        submission_prompt: '文書2種（超過分徴収・次年度部費再検討依頼）の起案・決裁状況を記録'
      },
      {
        title: '保護者会代表へ年度末会計見込＆次年度部費原案を早期共有・協議',
        offset_days: -18,
        owner_role: 'advisor',
        note: '今年度の使い込み見込を定演で収支が分かる段階で早めに提示できるよう原案資料を共有し、生徒数見込を踏まえた来年度部費算出を依頼',
        require_submission: false
      },
      {
        title: '定期演奏会にて超過分徴収文書を配布',
        offset_days: 0,
        owner_role: 'advisor',
        note: '定演終演後（または直前）に保護者・部員へ超過分徴収文書を配布',
        require_submission: false
      },
      {
        title: '定演後の今年度収支確定見込を保護者会へ早期提示・来年度部費額の最終算出依頼',
        offset_days: 2,
        owner_role: 'advisor',
        note: '定演の収支が判明した段階で、会計管理の予定込着地見込＋生徒数別部費シミュレーターから原案文書を出力し、保護者会へ早めに提示して来年度部費を算出していただく',
        require_submission: true,
        submission_prompt: '保護者会への提示日・協議した来年度部費案（生徒数シナリオ）を記録'
      },
      {
        title: '最終出納簿・領収書一式を保護者会会計へ提出・監査完了',
        offset_days: 5,
        owner_role: 'advisor',
        note: '会計管理から決算書・出納帳PDFを出力し、領収書一式とともに監査受検',
        require_submission: true,
        submission_prompt: '保護者会会計の監査完了日と次年度繰越残高を記録'
      }
    ]
  },
  {
    key: 'advisor_parent_meeting',
    group: 'advisor',
    label: '🔒 保護者総会（5月頭）準備・開催＆部費徴収開始',
    category: '会計・備品',
    dateMode: 'event',
    includeCommonDefault: false,
    advisor_only: true,
    keywords: ['保護者総会', '総会', '部費徴収'],
    items: [
      {
        title: '保護者総会の日程・会場（音楽理論室等）の確定と代表調整',
        offset_days: -30,
        owner_role: 'advisor',
        note: '5月初旬開催を目途に、合唱発表・練習見学と合わせたタイムスケジュールを保護者会代表と確定',
        require_submission: false
      },
      {
        title: '保護者総会案内（出欠票・委任状付）の作成・校内起案・生徒配布',
        offset_days: -20,
        owner_role: 'advisor',
        note: '顧問事務・文書生成の過去総会案内を複製して作成・起案・配布',
        require_submission: true,
        submission_prompt: '配布日と提出締切を記録'
      },
      {
        title: '前年度決算報告書・新年度予算案（改定部費案）の最終確定＆配布資料印刷',
        offset_days: -10,
        owner_role: 'advisor',
        note: '会計管理の決算書と保護者向け予算表を印刷し、部員数分の資料を準備',
        require_submission: false
      },
      {
        title: '保護者総会 開催（合唱発表・決算報告・新年度部費額の承認）',
        offset_days: 0,
        owner_role: 'advisor',
        note: '出欠票・委任状の回収、決算・予算案・改定部費額の承認取得',
        require_submission: false
      },
      {
        title: '承認後の部費徴収案内配布＆徴収チェックシート作成',
        offset_days: 10,
        owner_role: 'advisor',
        note: '顧問事務の徴収チェックシートを新設し、振込・納入状況の管理を開始',
        require_submission: false
      }
    ]
  }
];

const VALID_ADMIN_TASK_OWNER_ROLES = new Set(['advisor', 'leader', 'conductor', 'partLeader', 'member']);
const VALID_ADMIN_TASK_GROUPS = new Set(['event', 'spot', 'daily', 'advisor']);
const VALID_ADMIN_TASK_DATE_MODES = new Set(['event', 'lesson', 'none']);
const RESERVED_ADVISOR_TEMPLATE_KEYS = new Set(['advisor_year_end_accounting', 'advisor_parent_meeting']);

function normalizeAdminTaskTemplateItem(raw, idx = 0, dateMode = 'event') {
  const title = String(raw?.title || '').trim();
  let offsetDays = null;
  if (dateMode !== 'none' && raw?.offset_days !== null && raw?.offset_days !== undefined && String(raw.offset_days).trim() !== '') {
    const n = Number(raw.offset_days);
    if (Number.isFinite(n)) offsetDays = Math.trunc(n);
  }
  const ownerRole = VALID_ADMIN_TASK_OWNER_ROLES.has(String(raw?.owner_role || ''))
    ? String(raw.owner_role)
    : 'member';
  const advisorOnly = Boolean(raw?.advisor_only) || String(raw?.visibility || '') === 'advisor_only';
  const visibility = advisorOnly ? 'advisor_only' : 'all';
  const reqSub = Boolean(raw?.require_submission);
  const actionType = raw?.action_type === 'day_schedule' ? 'day_schedule' : '';
  const isEventDay = offsetDays === 0;
  const dueTime = normalizeTemplateDueTime(raw?.due_time, { isEventDay, defaultWhenEmpty: '' });
  const submitMethod = VALID_SUBMIT_METHODS.has(String(raw?.submit_method || '')) ? String(raw.submit_method) : '';
  const docStatusMode = raw?.doc_status_mode === 'pr_workflow' ? 'pr_workflow' : '';
  const docStatus = VALID_DOC_STATUSES.has(String(raw?.doc_status || ''))
    ? String(raw.doc_status)
    : ((submitMethod || docStatusMode) ? 'not_started' : '');
  const refUrl = sanitizeTemplateRefUrl(raw?.ref_url);
  const accountingMeta = normalizeTemplateAccountingMeta(raw?.accounting_meta);
  const itemKey = String(raw?.item_key || raw?.key || `item_${idx + 1}`).trim() || `item_${idx + 1}`;
  const assigneeRoles = Array.isArray(raw?.assignee_roles) && raw.assignee_roles.length
    ? [...new Set(raw.assignee_roles.map(r => String(r || '').trim()).filter(Boolean))]
    : [ownerRole];
  const recommendedRoleLabel = String(raw?.recommended_role_label || '').trim();
  const completionCriteria = String(raw?.completion_criteria || '').trim();
  const attachmentLocation = String(raw?.attachment_location || '').trim();
  const attachmentTarget = ['event_records', 'event_scores', 'event_timeline', 'event_ops', 'task_memo'].includes(String(raw?.attachment_target || ''))
    ? String(raw.attachment_target)
    : '';
  const isConditional = Boolean(raw?.is_conditional);
  const conditionType = ['dispatch', 'award', 'kanto_advance'].includes(String(raw?.condition_type || '')) ? String(raw.condition_type) : '';
  const checklist = normalizeTemplateChecklist(raw?.checklist);
  const classroomKeywords = Array.isArray(raw?.classroom_keywords)
    ? raw.classroom_keywords.map(k => String(k || '').trim()).filter(Boolean)
    : [];
  return {
    key: itemKey,
    item_key: itemKey,
    phase: String(raw?.phase || '').trim(),
    phase_label: String(raw?.phase_label || '').trim(),
    title,
    offset_days: offsetDays,
    due_time: dueTime,
    owner_role: ownerRole,
    assignee_roles: assigneeRoles,
    recommended_role_label: recommendedRoleLabel,
    advisor_only: advisorOnly,
    visibility,
    action_type: actionType,
    note: String(raw?.note || '').trim(),
    completion_criteria: completionCriteria,
    attachment_location: attachmentLocation,
    attachment_target: attachmentTarget,
    is_conditional: isConditional,
    condition_type: conditionType,
    require_submission: reqSub,
    submission_prompt: reqSub ? String(raw?.submission_prompt || '').trim() : '',
    submit_method: submitMethod,
    doc_status_mode: docStatusMode,
    doc_status: docStatus,
    ref_url: refUrl,
    checklist,
    classroom_keywords: classroomKeywords,
    accounting_meta: accountingMeta
  };
}

function sortAdminTaskTemplateItemsByOffset(items, dateMode = 'event') {
  const arr = Array.isArray(items) ? items : [];
  if (dateMode === 'none') return [...arr];
  return arr
    .map((it, idx) => ({ it, idx }))
    .sort((a, b) => {
      const rawA = a.it?.offset_days;
      const rawB = b.it?.offset_days;
      const oa = (rawA === null || rawA === undefined || String(rawA).trim() === '') ? 99999 : Number(rawA);
      const ob = (rawB === null || rawB === undefined || String(rawB).trim() === '') ? 99999 : Number(rawB);
      const na = Number.isFinite(oa) ? oa : 99999;
      const nb = Number.isFinite(ob) ? ob : 99999;
      if (na !== nb) return na - nb;
      return a.idx - b.idx;
    })
    .map(x => x.it);
}

function normalizeAdminTaskTemplateDef(raw, idx = 0) {
  const rawKey = String(raw?.key || `custom_${idx + 1}`).trim();
  const key = rawKey.replace(/[^a-zA-Z0-9_-]/g, '_') || `custom_${idx + 1}`;
  const rawGroup = VALID_ADMIN_TASK_GROUPS.has(String(raw?.group || '')) ? String(raw.group) : 'event';
  const advisorOnly = rawGroup === 'advisor' || Boolean(raw?.advisor_only) || RESERVED_ADVISOR_TEMPLATE_KEYS.has(key);
  const group = advisorOnly ? 'advisor' : rawGroup;
  const defaultDateMode = group === 'daily' ? 'none' : (group === 'spot' ? 'lesson' : 'event');
  const dateMode = VALID_ADMIN_TASK_DATE_MODES.has(String(raw?.dateMode || ''))
    ? String(raw.dateMode)
    : defaultDateMode;
  const keywords = Array.isArray(raw?.keywords)
    ? raw.keywords.map(k => String(k || '').trim()).filter(Boolean)
    : String(raw?.keywords || '').split(/[,、，\n]+/).map(k => k.trim()).filter(Boolean);
  const rawItems = Array.isArray(raw?.items)
    ? raw.items.map((it, i) => normalizeAdminTaskTemplateItem(it, i, dateMode)).filter(it => it.title)
    : [];
  const items = sortAdminTaskTemplateItemsByOffset(rawItems, dateMode);
  return {
    key,
    group,
    pack_type: ['ncon', 'coral_fest', 'kobunren_chorus', 'club_trial'].includes(String(raw?.pack_type || '')) ? String(raw.pack_type) : '',
    stage: ['prelim', 'final', 'block'].includes(String(raw?.stage || '')) ? String(raw.stage) : '',
    supportsObonShift: Boolean(raw?.supportsObonShift),
    monthHint: '',
    label: String(raw?.label || '').trim() || '無題テンプレート',
    category: String(raw?.category || '日常運営').trim() || '日常運営',
    dateMode,
    includeCommonDefault: dateMode === 'event' ? Boolean(raw?.includeCommonDefault) : false,
    keywords,
    items,
    advisor_only: advisorOnly,
    isCustom: Boolean(raw?.isCustom)
  };
}

function stripAdvisorOnlyFromTemplateItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter(it => {
      if (!it || typeof it !== 'object') return false;
      if (Boolean(it.advisor_only) || String(it.visibility || '') === 'advisor_only') return false;
      return true;
    })
    .map(it => {
      const copy = { ...it };
      delete copy.accounting_meta;
      delete copy.classroom_keywords;
      return copy;
    });
}

function getDefaultAdminTaskTemplatesConfig() {
  return {
    version: 1,
    common_items: sortAdminTaskTemplateItemsByOffset(
      ADMIN_TASK_COMMON_ITEMS.map((it, i) => normalizeAdminTaskTemplateItem(it, i, 'event')),
      'event'
    ),
    templates: ADMIN_TASK_EVENT_TEMPLATES.map((tpl, i) => normalizeAdminTaskTemplateDef(tpl, i))
  };
}

function normalizeAdminTaskTemplatesConfig(raw, opts = {}) {
  const includeAdvisorOnly = opts?.includeAdvisorOnly !== undefined ? Boolean(opts.includeAdvisorOnly) : true;
  const fallback = getDefaultAdminTaskTemplatesConfig();
  if (!raw || typeof raw !== 'object') {
    return includeAdvisorOnly
      ? fallback
      : {
          ...fallback,
          templates: fallback.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key))
        };
  }
  const commonItems = Array.isArray(raw.common_items)
    ? sortAdminTaskTemplateItemsByOffset(
        raw.common_items.map((it, i) => normalizeAdminTaskTemplateItem(it, i, 'event')).filter(it => it.title),
        'event'
      )
    : fallback.common_items;
  const normalizedList = Array.isArray(raw.templates) && raw.templates.length > 0
    ? raw.templates.map((tpl, i) => normalizeAdminTaskTemplateDef(tpl, i))
    : fallback.templates;
  const templates = includeAdvisorOnly
    ? normalizedList
    : normalizedList
        .filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key))
        .map(t => ({ ...t, items: stripAdvisorOnlyFromTemplateItems(t.items) }));
  // キー重複を防止（連番カウンタで無限ループを根絶）
  const seenKeys = new Set();
  const dedupedTemplates = templates.map(tpl => {
    let k = tpl.key;
    if (seenKeys.has(k)) {
      let suffix = 2;
      while (seenKeys.has(`${tpl.key}_${suffix}`)) suffix++;
      k = `${tpl.key}_${suffix}`;
    }
    seenKeys.add(k);
    // 旧未編集の concours / fureai_youth を最新定義へ自動マイグレーション
    if (k === 'concours' && tpl.label === 'Nコン・連盟コンクール') {
      const defConc = fallback.templates.find(d => d.key === 'concours');
      if (defConc) {
        const baseItems = Array.isArray(tpl.items) ? [...tpl.items] : [];
        const existingTitles = new Set(baseItems.map(it => String(it?.title || '').trim()));
        const existingItemKeys = new Set(baseItems.map(it => String(it?.item_key || it?.key || '').trim()).filter(Boolean));
        const defItems = includeAdvisorOnly ? defConc.items : stripAdvisorOnlyFromTemplateItems(defConc.items);
        defItems.forEach(dit => {
          const dk = String(dit?.item_key || dit?.key || '').trim();
          if ((dk && existingItemKeys.has(dk)) || existingTitles.has(String(dit?.title || '').trim())) return;
          baseItems.push(dit);
          if (dk) existingItemKeys.add(dk);
          existingTitles.add(String(dit?.title || '').trim());
        });
        return {
          ...tpl,
          key: k,
          label: defConc.label,
          keywords: [...defConc.keywords],
          includeCommonDefault: false,
          items: sortAdminTaskTemplateItemsByOffset(baseItems, tpl.dateMode || 'event')
        };
      }
    }
    if (k === 'fureai_youth' && tpl.label === 'ふれあいコンサート／ユースコーラルフェスタ') {
      const defFureai = fallback.templates.find(d => d.key === 'fureai_youth');
      if (defFureai) {
        return {
          ...tpl,
          key: k,
          label: defFureai.label,
          keywords: [...defFureai.keywords]
        };
      }
    }
    return { ...tpl, key: k };
  });
  // カスタム保存済み環境でも組み込みの顧問専用・主要新規テンプレートが欠落していれば自動補完する（意図的削除済みキーは復活させない）
  const deletedAdvisorKeys = new Set(Array.isArray(raw.deleted_advisor_keys) ? raw.deleted_advisor_keys.map(k => String(k || '').trim()).filter(Boolean) : []);
  const deletedTemplateKeys = new Set(Array.isArray(raw.deleted_template_keys) ? raw.deleted_template_keys.map(k => String(k || '').trim()).filter(Boolean) : []);
  for (const defTpl of fallback.templates) {
    if (seenKeys.has(defTpl.key)) continue;
    if (defTpl.advisor_only) {
      if (includeAdvisorOnly && !deletedAdvisorKeys.has(defTpl.key) && !deletedTemplateKeys.has(defTpl.key)) {
        seenKeys.add(defTpl.key);
        dedupedTemplates.push(defTpl);
      }
    } else if (BUILTIN_AUTO_SUPPLEMENT_TEMPLATE_KEYS.has(defTpl.key) && !deletedTemplateKeys.has(defTpl.key)) {
      seenKeys.add(defTpl.key);
      dedupedTemplates.push(defTpl);
    }
  }
  return {
    version: 1,
    common_items: commonItems,
    templates: dedupedTemplates,
    ...(deletedAdvisorKeys.size ? { deleted_advisor_keys: [...deletedAdvisorKeys] } : {}),
    ...(deletedTemplateKeys.size ? { deleted_template_keys: [...deletedTemplateKeys] } : {}),
    updated_at: raw.updated_at || null,
    updated_by: raw.updated_by || null
  };
}

function hasCustomAdminTaskTemplates() {
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  return Boolean(typeof db !== 'undefined' && (db?.adminTaskTemplatesCustom || (isAdv && db?.adminTaskTemplatesAdvisorCustom)));
}

function getEffectiveAdminTaskTemplatesConfig() {
  const hasIsAdvisorFn = typeof isAdvisor === 'function';
  const isAdv = hasIsAdvisorFn ? isAdvisor() : false;
  const fallback = getDefaultAdminTaskTemplatesConfig();
  const pubCustom = (typeof db !== 'undefined' && db?.adminTaskTemplatesCustom && typeof db.adminTaskTemplatesCustom === 'object')
    ? db.adminTaskTemplatesCustom
    : null;
  const advCustom = (isAdv && typeof db !== 'undefined' && db?.adminTaskTemplatesAdvisorCustom && typeof db.adminTaskTemplatesAdvisorCustom === 'object')
    ? db.adminTaskTemplatesAdvisorCustom
    : null;
  if (!pubCustom && !advCustom) {
    return isAdv
      ? fallback
      : {
          ...fallback,
          templates: fallback.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key))
        };
  }

  const pubTemplatesRaw = Array.isArray(pubCustom?.templates) && pubCustom.templates.length > 0
    ? pubCustom.templates.filter(t => !Boolean(t?.advisor_only) && String(t?.group || '') !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(String(t?.key || '').trim()))
    : fallback.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
  const advTemplatesRaw = isAdv
    ? ((Array.isArray(advCustom?.templates) && advCustom.templates.length > 0)
        ? advCustom.templates
        : fallback.templates.filter(t => t.advisor_only || t.group === 'advisor' || RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key)))
    : [];

  const advItemsMap = (isAdv && advCustom?.public_template_advisor_items && typeof advCustom.public_template_advisor_items === 'object')
    ? advCustom.public_template_advisor_items
    : null;
  const pubTemplatesMerged = isAdv
    ? pubTemplatesRaw.map(tpl => {
        const key = String(tpl?.key || '').trim();
        const baseItems = Array.isArray(tpl?.items) ? tpl.items : [];
        let advItemsToMerge = [];
        if (advItemsMap && Object.prototype.hasOwnProperty.call(advItemsMap, key) && Array.isArray(advItemsMap[key])) {
          advItemsToMerge = advItemsMap[key];
        } else {
          const defTpl = fallback.templates.find(d => d.key === key);
          if (defTpl && Array.isArray(defTpl.items)) {
            advItemsToMerge = defTpl.items.filter(it => Boolean(it?.advisor_only) || it?.visibility === 'advisor_only');
          }
        }
        if (!advItemsToMerge.length) return tpl;
        const seen = new Set(baseItems.map(it => String(it?.item_key || it?.key || it?.title || '').trim()).filter(Boolean));
        const extra = advItemsToMerge.filter(it => {
          const id = String(it?.item_key || it?.key || it?.title || '').trim();
          return id && !seen.has(id);
        });
        if (!extra.length) return tpl;
        const merged = [...baseItems, ...extra];
        const dm = tpl.dateMode || (tpl.group === 'daily' ? 'none' : (tpl.group === 'spot' ? 'lesson' : 'event'));
        return {
          ...tpl,
          items: dm === 'none' ? merged : sortAdminTaskTemplateItemsByOffset(merged, dm)
        };
      })
    : pubTemplatesRaw;

  const deletedTemplateKeys = Array.isArray(pubCustom?.deleted_template_keys) ? pubCustom.deleted_template_keys : [];
  const deletedAdvisorKeys = isAdv && Array.isArray(advCustom?.deleted_advisor_keys) ? advCustom.deleted_advisor_keys : [];

  return normalizeAdminTaskTemplatesConfig({
    version: 1,
    common_items: Array.isArray(pubCustom?.common_items) ? pubCustom.common_items : fallback.common_items,
    templates: [...pubTemplatesMerged, ...advTemplatesRaw],
    ...(deletedTemplateKeys.length ? { deleted_template_keys: deletedTemplateKeys } : {}),
    ...(deletedAdvisorKeys.length ? { deleted_advisor_keys: deletedAdvisorKeys } : {}),
    updated_at: pubCustom?.updated_at || advCustom?.updated_at || null,
    updated_by: pubCustom?.updated_by || advCustom?.updated_by || null
  }, { includeAdvisorOnly: isAdv });
}

function getEffectiveAdminTaskCommonItems() {
  return getEffectiveAdminTaskTemplatesConfig().common_items;
}

function getEffectiveAdminTaskTemplates() {
  return getEffectiveAdminTaskTemplatesConfig().templates;
}

async function ensureAdminTaskTemplatesLoaded(force = false) {
  if (typeof loadLazyGroupOnce === 'function') {
    await loadLazyGroupOnce('adminTaskTemplates', force);
    return getEffectiveAdminTaskTemplatesConfig();
  }
  if (!sb) return getEffectiveAdminTaskTemplatesConfig();
  try {
    const isAdv = typeof isAdvisor === 'function' && isAdvisor();
    if (isAdv) {
      const { data, error } = await sb
        .from('app_meta')
        .select('key, value')
        .in('key', ['admin_task_templates', 'admin_task_templates_advisor']);
      if (!error && typeof db !== 'undefined' && db) {
        const rows = Array.isArray(data) ? data : [];
        const pubRow = rows.find(r => r && r.key === 'admin_task_templates');
        const advRow = rows.find(r => r && r.key === 'admin_task_templates_advisor');
        db.adminTaskTemplatesCustom = (pubRow && pubRow.value && typeof pubRow.value === 'object') ? pubRow.value : null;
        db.adminTaskTemplatesAdvisorCustom = (advRow && advRow.value && typeof advRow.value === 'object') ? advRow.value : null;
      }
    } else {
      const { data, error } = await sb
        .from('app_meta')
        .select('key, value')
        .eq('key', 'admin_task_templates')
        .maybeSingle();
      if (!error && typeof db !== 'undefined' && db) {
        db.adminTaskTemplatesCustom = (data && data.value && typeof data.value === 'object') ? data.value : null;
        db.adminTaskTemplatesAdvisorCustom = null;
      }
    }
  } catch (err) {
    console.warn('[ChoirLog adminTaskTemplates load warning]', err);
  }
  return getEffectiveAdminTaskTemplatesConfig();
}

function splitAdminTaskTemplatesConfigForStorage(rawConfig, opts = {}) {
  const includeAdvisorOnly = opts?.includeAdvisorOnly !== undefined
    ? Boolean(opts.includeAdvisorOnly)
    : (typeof isAdvisor === 'function' && isAdvisor());
  const nowIso = opts?.nowIso || new Date().toISOString();
  const uid = opts?.uid !== undefined
    ? opts.uid
    : ((typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : null);
  const normalized = normalizeAdminTaskTemplatesConfig(rawConfig, { includeAdvisorOnly });
  const rawPublicTemplates = normalized.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
  const advisorTemplates = normalized.templates.filter(t => t.advisor_only || t.group === 'advisor' || RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
  const publicTemplateAdvisorItems = {};
  const publicTemplates = rawPublicTemplates.map(tpl => {
    const items = Array.isArray(tpl.items) ? tpl.items : [];
    if (includeAdvisorOnly) {
      const advOnlyItems = items.filter(it => Boolean(it?.advisor_only) || String(it?.visibility || '') === 'advisor_only');
      publicTemplateAdvisorItems[tpl.key] = advOnlyItems;
    }
    return {
      ...tpl,
      items: stripAdvisorOnlyFromTemplateItems(items)
    };
  });
  const publicConfig = {
    version: 1,
    common_items: stripAdvisorOnlyFromTemplateItems(normalized.common_items),
    templates: publicTemplates,
    ...(normalized.deleted_template_keys?.length ? { deleted_template_keys: normalized.deleted_template_keys } : {}),
    updated_at: nowIso,
    updated_by: uid
  };
  const advisorConfig = includeAdvisorOnly
    ? {
        version: 1,
        templates: advisorTemplates,
        public_template_advisor_items: publicTemplateAdvisorItems,
        ...(normalized.deleted_advisor_keys?.length ? { deleted_advisor_keys: normalized.deleted_advisor_keys } : {}),
        updated_at: nowIso,
        updated_by: uid
      }
    : null;
  return { normalized, publicConfig, advisorConfig };
}

async function saveAdminTaskTemplatesConfig(rawConfig) {
  if (!sb) throw new Error('データベース未接続です');
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  const nowIso = new Date().toISOString();
  const uid = (typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : null;
  const { normalized, publicConfig: publicPayload, advisorConfig: advisorPayload } = splitAdminTaskTemplatesConfigForStorage(rawConfig, {
    includeAdvisorOnly: isAdv,
    nowIso,
    uid
  });
  const { error } = await sb
    .from('app_meta')
    .upsert({ key: 'admin_task_templates', value: publicPayload, updated_at: nowIso }, { onConflict: 'key' });
  if (error) throw error;

  if (isAdv && advisorPayload) {
    const { error: advErr } = await sb
      .from('app_meta')
      .upsert({ key: 'admin_task_templates_advisor', value: advisorPayload, updated_at: nowIso }, { onConflict: 'key' });
    if (advErr) {
      if (typeof db !== 'undefined' && db && db._lazyLoaded) {
        db._lazyLoaded.adminTaskTemplates = false;
      }
      throw advErr;
    }
  }

  if (typeof db !== 'undefined' && db) {
    db.adminTaskTemplatesCustom = publicPayload;
    if (isAdv) db.adminTaskTemplatesAdvisorCustom = advisorPayload;
    if (db._lazyLoaded) db._lazyLoaded.adminTaskTemplates = true;
  }
  return {
    ...normalized,
    updated_at: nowIso,
    updated_by: uid
  };
}

async function resetAdminTaskTemplatesConfig() {
  if (!sb) throw new Error('データベース未接続です');
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  const delRes = await sb
    .from('app_meta')
    .delete()
    .eq('key', 'admin_task_templates')
    .select('key');
  assertAffectedRows(delRes, 0);
  if (isAdv) {
    const advDelRes = await sb
      .from('app_meta')
      .delete()
      .eq('key', 'admin_task_templates_advisor')
      .select('key');
    if (advDelRes.error) {
      if (typeof db !== 'undefined' && db && db._lazyLoaded) {
        db._lazyLoaded.adminTaskTemplates = false;
      }
      throw advDelRes.error;
    }
    assertAffectedRows(advDelRes, 0);
  }
  if (typeof db !== 'undefined' && db) {
    db.adminTaskTemplatesCustom = null;
    if (isAdv) db.adminTaskTemplatesAdvisorCustom = null;
    if (db._lazyLoaded) db._lazyLoaded.adminTaskTemplates = true;
  }
  const defCfg = getDefaultAdminTaskTemplatesConfig();
  return isAdv
    ? defCfg
    : {
        ...defCfg,
        templates: defCfg.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key))
      };
}

function getAdminTaskTemplateByKey(key) {
  const list = getEffectiveAdminTaskTemplates();
  const normalizedKey = key === 'club_trial' ? 'club_trial_summer' : key;
  return list.find(t => t.key === normalizedKey) || list.find(t => t.key === key) || list[0];
}

function inferAdminTaskTemplateKey(eventName, opts = {}) {
  const includeAdvisorOnly = opts?.includeAdvisorOnly !== undefined
    ? Boolean(opts.includeAdvisorOnly)
    : (typeof isAdvisor === 'function' ? isAdvisor() : false);
  const list = getEffectiveAdminTaskTemplates().filter(t => includeAdvisorOnly || (!t.advisor_only && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key)));
  const s = String(eventName || '').toLowerCase();
  if (!s) return list.find(t => t.key === 'regular_concert')?.key || list[0]?.key || 'regular_concert';
  // 部活動体験：夏テンプレの汎用キーワード「部活動体験」に秋・10月回が吸い込まれないよう秋表現/開催月を優先判定
  if (/(?:部活動体験|部活体験|体験入部)/.test(s) && list.some(t => t.key === 'club_trial_autumn')) {
    const hasSummerCue = /(?:8\s*月|夏|第\s*[1１一]\s*回|前期)/.test(s);
    const hasAutumnCue = /(?:10\s*月|11\s*月|秋|第\s*[2２二]\s*回|後期)/.test(s);
    const eventMonth = (() => {
      const m = /^\d{4}-(\d{2})-\d{2}$/.exec(String(opts?.eventDate || '').slice(0, 10));
      return m ? Number(m[1]) : 0;
    })();
    if (hasAutumnCue || (!hasSummerCue && eventMonth >= 9 && eventMonth <= 11)) {
      return 'club_trial_autumn';
    }
  }
  // 「部内コンクール」より先に「コンクール」が部分一致しないよう、最長一致キーワードのテンプレートを優先
  let bestKey = '';
  let bestKwLen = 0;
  for (const tpl of list) {
    for (const kw of (tpl.keywords || [])) {
      const cleanKw = String(kw || '').toLowerCase().trim();
      if (cleanKw && s.includes(cleanKw) && cleanKw.length > bestKwLen) {
        bestKwLen = cleanKw.length;
        bestKey = tpl.key;
      }
    }
  }
  return bestKey || list.find(t => t.key === 'regular_concert')?.key || list[0]?.key || 'regular_concert';
}

function computeTemplateOffsetDate(baseDateStr, offsetDays) {
  if (!baseDateStr || offsetDays === null || offsetDays === undefined || Number.isNaN(Number(offsetDays))) {
    return '';
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(baseDateStr).slice(0, 10));
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Number(offsetDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

function formatTemplateOffsetLabel(offsetDays) {
  if (offsetDays === null || offsetDays === undefined || Number.isNaN(Number(offsetDays))) return '期限なし';
  const n = Number(offsetDays);
  if (n === 0) return '当日';
  if (n > 0) return `本番+${n}日`;
  const abs = Math.abs(n);
  if (abs >= 60) return `約${Math.round(abs / 30)}か月前 (${n}日)`;
  if (abs >= 14 && abs % 7 === 0) return `${abs / 7}週間前 (${n}日)`;
  return `${abs}日前`;
}

function resolveTemplateAssigneeIdsFromRoles(roles, activeMembers, roleAssignments = {}) {
  const list = (Array.isArray(activeMembers) ? activeMembers : []).filter(m =>
    m && m.is_approved !== false && String(m.member_status || 'active') !== 'retired'
  );
  const roleArr = Array.isArray(roles) ? roles.filter(Boolean) : (roles ? [roles] : []);
  const ids = new Set();
  const isStaff = m => ['advisor', 'trainer'].includes(String(m.role || '')) || (String(m.role || '') === 'accompanist' && !m.cohort);
  const singingMembers = list.filter(m => !isStaff(m));
  const maxCohort = singingMembers.reduce((mx, m) => {
    const c = Number(m.cohort);
    return Number.isFinite(c) && c > mx ? c : mx;
  }, 0);

  for (const rawRole of roleArr) {
    const r = String(rawRole || '').trim();
    if (!r || r === 'member' || r === 'all_members') continue;
    if (Array.isArray(roleAssignments?.[r]) && roleAssignments[r].length > 0) {
      const validIds = new Set(list.map(m => String(m.id)));
      roleAssignments[r].forEach(id => {
        const sid = String(id || '');
        if (sid && validIds.has(sid)) ids.add(sid);
      });
      continue;
    }
    if (r === 'advisor') {
      list.filter(m => String(m.role || '') === 'advisor').forEach(m => ids.add(String(m.id)));
    } else if (r === 'president') {
      const pres = list.filter(m => Array.isArray(m.sub_roles) && m.sub_roles.includes('president'));
      const pick = pres.length ? pres : list.filter(m => Array.isArray(m.sub_roles) && m.sub_roles.includes('vicePresident'));
      pick.forEach(m => ids.add(String(m.id)));
    } else if (r === 'vicePresident') {
      list.filter(m => Array.isArray(m.sub_roles) && m.sub_roles.includes('vicePresident')).forEach(m => ids.add(String(m.id)));
    } else if (r === 'leader' || r === 'plan_mc_team') {
      list.filter(m => {
        const subs = Array.isArray(m.sub_roles) ? m.sub_roles : [];
        return subs.includes('president') || subs.includes('vicePresident');
      }).forEach(m => ids.add(String(m.id)));
    } else if (r === 'conductor') {
      list.filter(m => String(m.role || '') === 'conductor').forEach(m => ids.add(String(m.id)));
    } else if (r === 'partLeader' || r === 'workshop_team') {
      list.filter(m => String(m.role || '') === 'partLeader').forEach(m => ids.add(String(m.id)));
    } else if (r === 'hospitality_team') {
      if (maxCohort > 0) {
        singingMembers.filter(m => Number(m.cohort) === maxCohort).forEach(m => ids.add(String(m.id)));
      }
    }
  }
  return [...ids];
}

function resolveTemplateRoleAssigneeIds(ownerRole, activeMembers) {
  return resolveTemplateAssigneeIdsFromRoles([ownerRole], activeMembers);
}

function buildAdminTaskTemplateItems(templateKey, baseDateStr, opts = {}) {
  const tpl = getAdminTaskTemplateByKey(templateKey);
  const includeCommon = opts.includeCommon !== undefined ? Boolean(opts.includeCommon) : Boolean(tpl.includeCommonDefault);
  const autoAssignByRole = opts.autoAssignByRole !== false;
  const presetSubmission = opts.presetSubmission !== false;
  const includeAdvisorOnly = opts.includeAdvisorOnly !== undefined
    ? Boolean(opts.includeAdvisorOnly)
    : (typeof isAdvisor === 'function' ? isAdvisor() : false);
  const activeMembers = Array.isArray(opts.activeMembers) ? opts.activeMembers : [];
  const obonShift = Boolean(opts.obonShift && tpl.supportsObonShift);
  const enabledConditions = (opts.enabledConditions && typeof opts.enabledConditions === 'object')
    ? opts.enabledConditions
    : null;
  const fy = opts.fiscalYear ? Number(opts.fiscalYear) : getFiscalYearForTemplateDate(baseDateStr);
  const cohortsLabel = formatMusicDeptCohortsLabel(fy, opts.musicCohortsText || '');
  const roleAssignments = (opts.roleAssignments && typeof opts.roleAssignments === 'object') ? opts.roleAssignments : {};
  const commonItems = getEffectiveAdminTaskCommonItems();

  const replacePlaceholders = str => String(str || '').replace(/\{\{MUSIC_COHORTS\}\}/g, cohortsLabel);

  const rawItems = [];
  if (includeCommon && tpl.dateMode === 'event') {
    commonItems.forEach(item => {
      rawItems.push({ ...item, is_common: true });
    });
  }
  (tpl.items || []).forEach(item => {
    rawItems.push({ ...item, is_common: false });
  });

  // 非顧問ユーザーにはアイテム単位の advisor_only 項目を返却しない（fail-closed）
  const filteredItems = includeAdvisorOnly
    ? rawItems
    : rawItems.filter(it => !Boolean(it.advisor_only) && it.visibility !== 'advisor_only');

  // offset_days 昇順（期限なしは元の順序維持）
  const indexed = filteredItems.map((it, idx) => ({ it, idx }));
  indexed.sort((a, b) => {
    const oa = a.it.offset_days === null || a.it.offset_days === undefined ? 99999 : Number(a.it.offset_days);
    const ob = b.it.offset_days === null || b.it.offset_days === undefined ? 99999 : Number(b.it.offset_days);
    if (oa !== ob) return oa - ob;
    return a.idx - b.idx;
  });

  return indexed.map(({ it }, i) => {
    const rawDueDate = tpl.dateMode === 'none' ? '' : computeTemplateOffsetDate(baseDateStr, it.offset_days);
    const shiftRes = applyObonClosureShiftISO(rawDueDate, obonShift);
    const dueDate = shiftRes.dueDate;
    const isEventDay = Number(it.offset_days) === 0;
    const dueTime = normalizeTemplateDueTime(it.due_time, { isEventDay, defaultWhenEmpty: '' });
    const roles = Array.isArray(it.assignee_roles) && it.assignee_roles.length
      ? it.assignee_roles
      : [it.owner_role || 'member'];
    const assigneeIds = autoAssignByRole
      ? resolveTemplateAssigneeIdsFromRoles(roles, activeMembers, roleAssignments)
      : [];
    const roleLabel = it.recommended_role_label
      || roles.map(r => ADMIN_TASK_ASSIGNEE_ROLE_LABELS[r] || ADMIN_TASK_OWNER_ROLE_LABELS[r] || '担当者').join('・')
      || ADMIN_TASK_OWNER_ROLE_LABELS[it.owner_role]
      || '担当者';
    const isItemAdvOnly = Boolean(tpl.advisor_only) || Boolean(it.advisor_only) || it.visibility === 'advisor_only';
    const isCond = Boolean(it.is_conditional);
    const condChecked = isCond
      ? Boolean(enabledConditions && it.condition_type && enabledConditions[it.condition_type])
      : true;
    const itemKey = String(it.item_key || it.key || `item_${i + 1}`).trim();
    return {
      idx: i,
      key: itemKey,
      item_key: itemKey,
      checked: condChecked,
      phase: it.phase || '',
      phase_label: it.phase_label || '',
      title: replacePlaceholders(it.title),
      offset_days: it.offset_days,
      due_date: dueDate,
      original_due_date: shiftRes.originalDueDate,
      obon_shifted: shiftRes.shifted,
      due_time: dueTime,
      owner_role: it.owner_role || 'member',
      assignee_roles: roles,
      owner_role_label: roleLabel,
      recommended_role_label: it.recommended_role_label || '',
      advisor_only: includeAdvisorOnly ? isItemAdvOnly : false,
      visibility: isItemAdvOnly ? 'advisor_only' : 'all',
      action_type: it.action_type === 'day_schedule' ? 'day_schedule' : '',
      assignee_ids: assigneeIds,
      note: replacePlaceholders(it.note || ''),
      completion_criteria: replacePlaceholders(it.completion_criteria || ''),
      attachment_location: replacePlaceholders(it.attachment_location || ''),
      attachment_target: it.attachment_target || '',
      is_conditional: isCond,
      condition_type: it.condition_type || '',
      is_common: Boolean(it.is_common),
      require_submission: presetSubmission ? Boolean(it.require_submission) : false,
      submission_prompt: presetSubmission && it.require_submission ? replacePlaceholders(it.submission_prompt || '') : '',
      submit_method: it.submit_method || '',
      doc_status_mode: it.doc_status_mode || '',
      doc_status: it.doc_status || ((it.submit_method || it.doc_status_mode) ? 'not_started' : ''),
      ref_url: it.ref_url || '',
      checklist: normalizeTemplateChecklist(it.checklist),
      classroom_keywords: (includeAdvisorOnly && isItemAdvOnly && Array.isArray(it.classroom_keywords)) ? [...it.classroom_keywords] : [],
      accounting_meta: includeAdvisorOnly && it.accounting_meta ? { ...it.accounting_meta } : null
    };
  });
}

window.ADMIN_TASK_EVENT_TEMPLATES = ADMIN_TASK_EVENT_TEMPLATES;
window.ADMIN_TASK_COMMON_ITEMS = ADMIN_TASK_COMMON_ITEMS;
window.ADMIN_TASK_OWNER_ROLE_LABELS = ADMIN_TASK_OWNER_ROLE_LABELS;
window.ADMIN_TASK_ASSIGNEE_ROLE_LABELS = ADMIN_TASK_ASSIGNEE_ROLE_LABELS;
window.ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS = ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS;
window.DEFAULT_CLASSROOM_SEARCH_KEYWORDS = DEFAULT_CLASSROOM_SEARCH_KEYWORDS;
window.ADMIN_TASK_SUBMIT_METHOD_LABELS = ADMIN_TASK_SUBMIT_METHOD_LABELS;
window.ADMIN_TASK_DOC_STATUS_LABELS = ADMIN_TASK_DOC_STATUS_LABELS;
window.ADMIN_TASK_PAYEE_TYPE_LABELS = ADMIN_TASK_PAYEE_TYPE_LABELS;
window.computeMusicDeptCohortsForFiscalYear = computeMusicDeptCohortsForFiscalYear;
window.formatMusicDeptCohortsLabel = formatMusicDeptCohortsLabel;
window.suggestKobunrenDefaultDateISO = suggestKobunrenDefaultDateISO;
window.shouldShowKobunrenSeasonalPrompt = shouldShowKobunrenSeasonalPrompt;
window.applyObonClosureShiftISO = applyObonClosureShiftISO;
window.normalizeTemplateChecklist = normalizeTemplateChecklist;
window.normalizeTemplateDueTime = normalizeTemplateDueTime;
window.normalizeTemplateAccountingMeta = normalizeTemplateAccountingMeta;
window.RESERVED_ADVISOR_TEMPLATE_KEYS = RESERVED_ADVISOR_TEMPLATE_KEYS;
window.getDefaultAdminTaskTemplatesConfig = getDefaultAdminTaskTemplatesConfig;
window.stripAdvisorOnlyFromTemplateItems = stripAdvisorOnlyFromTemplateItems;
window.normalizeAdminTaskTemplateItem = normalizeAdminTaskTemplateItem;
window.normalizeAdminTaskTemplateDef = normalizeAdminTaskTemplateDef;
window.normalizeAdminTaskTemplatesConfig = normalizeAdminTaskTemplatesConfig;
window.splitAdminTaskTemplatesConfigForStorage = splitAdminTaskTemplatesConfigForStorage;
window.hasCustomAdminTaskTemplates = hasCustomAdminTaskTemplates;
window.getEffectiveAdminTaskTemplatesConfig = getEffectiveAdminTaskTemplatesConfig;
window.getEffectiveAdminTaskCommonItems = getEffectiveAdminTaskCommonItems;
window.getEffectiveAdminTaskTemplates = getEffectiveAdminTaskTemplates;
window.ensureAdminTaskTemplatesLoaded = ensureAdminTaskTemplatesLoaded;
window.saveAdminTaskTemplatesConfig = saveAdminTaskTemplatesConfig;
window.resetAdminTaskTemplatesConfig = resetAdminTaskTemplatesConfig;
window.getAdminTaskTemplateByKey = getAdminTaskTemplateByKey;
window.inferAdminTaskTemplateKey = inferAdminTaskTemplateKey;
window.computeTemplateOffsetDate = computeTemplateOffsetDate;
window.formatTemplateOffsetLabel = formatTemplateOffsetLabel;
window.resolveTemplateAssigneeIdsFromRoles = resolveTemplateAssigneeIdsFromRoles;
window.resolveTemplateRoleAssigneeIds = resolveTemplateRoleAssigneeIds;
window.buildAdminTaskTemplateItems = buildAdminTaskTemplateItems;
window.sortAdminTaskTemplateItemsByOffset = sortAdminTaskTemplateItemsByOffset;

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    ADMIN_TASK_ASSIGNEE_ROLE_LABELS,
    ADMIN_TASK_PR_WORKFLOW_STATUS_LABELS,
    DEFAULT_CLASSROOM_SEARCH_KEYWORDS,
    computeMusicDeptCohortsForFiscalYear,
    formatMusicDeptCohortsLabel,
    suggestKobunrenDefaultDateISO,
    shouldShowKobunrenSeasonalPrompt,
    applyObonClosureShiftISO,
    normalizeTemplateChecklist,
    stripAdvisorOnlyFromTemplateItems,
    normalizeAdminTaskTemplateItem,
    normalizeAdminTaskTemplatesConfig,
    splitAdminTaskTemplatesConfigForStorage,
    resolveTemplateAssigneeIdsFromRoles,
    buildAdminTaskTemplateItems,
    inferAdminTaskTemplateKey,
    getAdminTaskTemplateByKey
  });
}

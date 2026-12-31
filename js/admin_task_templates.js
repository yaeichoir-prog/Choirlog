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
        title: '【顧問】外部伴奏者の日程確定（予選・本選・ブロック）＆ホール練習抽選',
        offset_days: -75,
        due_time: '09:00',
        owner_role: 'advisor',
        advisor_only: true,
        note: '予選〜中1日本選（7月下旬）とブロック（9月上旬）の仮押さえを打診し、7月ホール練習会場の抽選申込・予算確認',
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
    key: 'concours',
    group: 'event',
    label: 'Nコン・連盟コンクール',
    category: 'コンクール',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['nコン', 'nhk', '連盟', 'コンクール', '全日本'],
    items: [
      {
        title: '参加校説明会資料・当日スケジュール・自由曲一覧の確認と共有',
        offset_days: -21,
        owner_role: 'advisor',
        note: '説明会資料の要点・集合・リハーサル動線・自由曲表記を確認して全体共有',
        require_submission: true,
        submission_prompt: '資料共有完了と要確認事項を報告してください'
      },
      {
        title: '予選→本選の結果共有・審査員傾向分析を含む振り返り',
        offset_days: 2,
        owner_role: 'conductor',
        note: '講評・審査員の傾向分析をまとめ、次のステージへ活かす',
        require_submission: false
      },
      {
        title: '写真購入案内の共有',
        offset_days: 14,
        owner_role: 'leader',
        note: '業者からの案内・申込期限を全体へ共有',
        require_submission: false
      }
    ]
  },
  {
    key: 'club_trial',
    group: 'event',
    label: '部活動体験（中学生向け）',
    category: '合宿・行事',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['部活動体験', '体験', '中学生', '学校説明会'],
    items: [
      {
        title: '受付・開始時刻の周知、前日の学校説明会での宣伝（練り歩き）準備',
        offset_days: -14,
        owner_role: 'leader',
        note: '役割分担・宣伝動線・声かけ内容の確認',
        require_submission: false
      },
      {
        title: '体験用楽譜の印刷（10部目安）・定期演奏会チラシの配布準備',
        offset_days: -10,
        owner_role: 'leader',
        note: '予備部数を含めて印刷・セット組み',
        require_submission: false
      },
      {
        title: '参加者名簿に基づく名札作成',
        offset_days: -3,
        owner_role: 'member',
        note: '名簿の表記ミスに注意して作成',
        require_submission: false
      },
      {
        title: 'プラカードとアンケートQRの受け取り・返却手配',
        offset_days: -1,
        owner_role: 'member',
        note: '前日までに受け取り、体験終了後の返却まで確認',
        require_submission: false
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
    label: 'ふれあいコンサート／ユースコーラルフェスタ',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['ふれあい', 'ユース', 'コーラルフェスタ', 'フェスタ'],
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
    label: '地域演奏・高文連（虹の家／もみの木／高文連）',
    category: '演奏会・依頼演奏',
    dateMode: 'event',
    includeCommonDefault: true,
    keywords: ['虹の家', 'もみの木', '高文連', '依頼演奏', '地域', '施設'],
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
        title: 'ホール予約内容・利用区分・付帯設備（ピアノ・反響板・譜面台）の確認',
        offset_days: -14,
        owner_role: 'advisor',
        note: '利用時間枠（準備・片付け含む）、ピアノ使用・調律、反響板・雛壇・譜面台等の申請確認',
        require_submission: true,
        submission_prompt: '利用区分・使用設備・入退館ルールの確認結果を報告してください'
      },
      {
        title: '当日スケジュール・集合時刻・乗換経路・持ち物の作成と周知',
        offset_days: -7,
        owner_role: 'leader',
        action_type: 'day_schedule',
        note: 'サブタスクの「🗓️ 当日予定・経路をつくる」から集合場所・乗換ルート・持ち物・入退館時刻を作成して公開',
        require_submission: true,
        submission_prompt: '「🗓️ 当日予定・経路をつくる」で当日予定を公開し、完了報告してください'
      },
      {
        title: 'ホール練習の時間割（曲目配分・セッティング・休憩）作成',
        offset_days: -3,
        owner_role: 'conductor',
        note: '設営・撤収時間を除いた実練習時間で曲目配分・立ち位置確認メニューを作成',
        require_submission: false
      },
      {
        title: '前日リマインド（集合場所・交通系ICチャージ・遅刻連絡ルール・持ち物）',
        offset_days: -1,
        owner_role: 'leader',
        note: '楽譜・靴・飲み物・昼食・ICカード残高など忘れ物防止の声かけ',
        require_submission: false
      },
      {
        title: '退館前の原状復帰・忘れ物チェック・鍵返却／精算確認',
        offset_days: 0,
        owner_role: 'leader',
        note: '備品返却・ゴミ持ち帰り・控室と舞台の忘れ物ゼロ確認',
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
        title: '定演見込経費を含めた年度末着地試算・超過額（追徴額）の確定',
        offset_days: -30,
        owner_role: 'advisor',
        note: '定期演奏会の残額見込を含めて収支試算し、1人あたりの追徴額を確定',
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
        title: '保護者会代表へ年度末会計見込＆次年度部費改定案を送付・合意取得',
        offset_days: -18,
        owner_role: 'advisor',
        note: '追徴額と次年度部費見直し案の根拠資料を共有し、保護者会の事前合意を取得',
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
  const advisorOnly = Boolean(raw?.advisor_only);
  const visibility = advisorOnly
    ? 'advisor_only'
    : (['advisor', 'leader', 'conductor', 'partLeader'].includes(ownerRole) ? 'leader' : 'member');
  const reqSub = Boolean(raw?.require_submission);
  const actionType = raw?.action_type === 'day_schedule' ? 'day_schedule' : '';
  const isEventDay = offsetDays === 0;
  const dueTime = normalizeTemplateDueTime(raw?.due_time, { isEventDay, defaultWhenEmpty: '' });
  const submitMethod = VALID_SUBMIT_METHODS.has(String(raw?.submit_method || '')) ? String(raw.submit_method) : '';
  const docStatus = VALID_DOC_STATUSES.has(String(raw?.doc_status || ''))
    ? String(raw.doc_status)
    : (submitMethod ? 'not_started' : '');
  const refUrl = sanitizeTemplateRefUrl(raw?.ref_url);
  const accountingMeta = normalizeTemplateAccountingMeta(raw?.accounting_meta);
  return {
    key: String(raw?.key || `item_${idx + 1}`).trim() || `item_${idx + 1}`,
    phase: String(raw?.phase || '').trim(),
    phase_label: String(raw?.phase_label || '').trim(),
    title,
    offset_days: offsetDays,
    due_time: dueTime,
    owner_role: ownerRole,
    advisor_only: advisorOnly,
    visibility,
    action_type: actionType,
    note: String(raw?.note || '').trim(),
    require_submission: reqSub,
    submission_prompt: reqSub ? String(raw?.submission_prompt || '').trim() : '',
    submit_method: submitMethod,
    doc_status: docStatus,
    ref_url: refUrl,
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
    pack_type: ['ncon', 'coral_fest'].includes(String(raw?.pack_type || '')) ? String(raw.pack_type) : '',
    stage: ['prelim', 'final', 'block'].includes(String(raw?.stage || '')) ? String(raw.stage) : '',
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
    : normalizedList.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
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
    return { ...tpl, key: k };
  });
  // カスタム保存済み環境でも組み込みの顧問専用テンプレートが欠落していれば自動補完する（意図的削除済みキーは復活させない）
  const deletedAdvisorKeys = new Set(Array.isArray(raw.deleted_advisor_keys) ? raw.deleted_advisor_keys.map(k => String(k || '').trim()).filter(Boolean) : []);
  if (includeAdvisorOnly) {
    for (const defTpl of fallback.templates) {
      if (defTpl.advisor_only && !seenKeys.has(defTpl.key) && !deletedAdvisorKeys.has(defTpl.key)) {
        seenKeys.add(defTpl.key);
        dedupedTemplates.push(defTpl);
      }
    }
  }
  return {
    version: 1,
    common_items: commonItems,
    templates: dedupedTemplates,
    ...(deletedAdvisorKeys.size ? { deleted_advisor_keys: [...deletedAdvisorKeys] } : {}),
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

  return normalizeAdminTaskTemplatesConfig({
    version: 1,
    common_items: Array.isArray(pubCustom?.common_items) ? pubCustom.common_items : fallback.common_items,
    templates: [...pubTemplatesRaw, ...advTemplatesRaw],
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

async function saveAdminTaskTemplatesConfig(rawConfig) {
  if (!sb) throw new Error('データベース未接続です');
  const isAdv = typeof isAdvisor === 'function' && isAdvisor();
  const normalized = normalizeAdminTaskTemplatesConfig(rawConfig, { includeAdvisorOnly: isAdv });
  const publicTemplates = normalized.templates.filter(t => !t.advisor_only && t.group !== 'advisor' && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
  const advisorTemplates = normalized.templates.filter(t => t.advisor_only || t.group === 'advisor' || RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key));
  const nowIso = new Date().toISOString();
  const uid = (typeof currentUser !== 'undefined' && currentUser?.id) ? currentUser.id : null;
  const publicPayload = {
    version: 1,
    common_items: normalized.common_items,
    templates: publicTemplates,
    updated_at: nowIso,
    updated_by: uid
  };
  const { error } = await sb
    .from('app_meta')
    .upsert({ key: 'admin_task_templates', value: publicPayload, updated_at: nowIso }, { onConflict: 'key' });
  if (error) throw error;

  let advisorPayload = null;
  if (isAdv) {
    advisorPayload = {
      version: 1,
      templates: advisorTemplates,
      updated_at: nowIso,
      updated_by: uid
    };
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
  const { error } = await sb
    .from('app_meta')
    .delete()
    .eq('key', 'admin_task_templates');
  if (error) throw error;
  if (isAdv) {
    const { error: advErr } = await sb
      .from('app_meta')
      .delete()
      .eq('key', 'admin_task_templates_advisor');
    if (advErr) {
      if (typeof db !== 'undefined' && db && db._lazyLoaded) {
        db._lazyLoaded.adminTaskTemplates = false;
      }
      throw advErr;
    }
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
  return list.find(t => t.key === key) || list[0];
}

function inferAdminTaskTemplateKey(eventName, opts = {}) {
  const includeAdvisorOnly = opts?.includeAdvisorOnly !== undefined
    ? Boolean(opts.includeAdvisorOnly)
    : (typeof isAdvisor === 'function' ? isAdvisor() : false);
  const list = getEffectiveAdminTaskTemplates().filter(t => includeAdvisorOnly || (!t.advisor_only && !RESERVED_ADVISOR_TEMPLATE_KEYS.has(t.key)));
  const s = String(eventName || '').toLowerCase();
  if (!s) return list.find(t => t.key === 'regular_concert')?.key || list[0]?.key || 'regular_concert';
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

function resolveTemplateRoleAssigneeIds(ownerRole, activeMembers) {
  const list = (Array.isArray(activeMembers) ? activeMembers : []).filter(m =>
    m && m.is_approved !== false && String(m.member_status || 'active') !== 'retired'
  );
  if (!ownerRole || ownerRole === 'member') return [];
  if (ownerRole === 'leader') {
    return list
      .filter(m => {
        const subs = Array.isArray(m.sub_roles) ? m.sub_roles : [];
        return subs.includes('president') || subs.includes('vicePresident');
      })
      .map(m => String(m.id));
  }
  return list
    .filter(m => String(m.role || '') === ownerRole)
    .map(m => String(m.id));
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
  const commonItems = getEffectiveAdminTaskCommonItems();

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
    : rawItems.filter(it => !Boolean(it.advisor_only));

  // offset_days 昇順（期限なしは元の順序維持）
  const indexed = filteredItems.map((it, idx) => ({ it, idx }));
  indexed.sort((a, b) => {
    const oa = a.it.offset_days === null || a.it.offset_days === undefined ? 99999 : Number(a.it.offset_days);
    const ob = b.it.offset_days === null || b.it.offset_days === undefined ? 99999 : Number(b.it.offset_days);
    if (oa !== ob) return oa - ob;
    return a.idx - b.idx;
  });

  return indexed.map(({ it }, i) => {
    const dueDate = tpl.dateMode === 'none' ? '' : computeTemplateOffsetDate(baseDateStr, it.offset_days);
    const isEventDay = Number(it.offset_days) === 0;
    const dueTime = normalizeTemplateDueTime(it.due_time, { isEventDay, defaultWhenEmpty: '' });
    const assigneeIds = autoAssignByRole ? resolveTemplateRoleAssigneeIds(it.owner_role, activeMembers) : [];
    const roleLabel = ADMIN_TASK_OWNER_ROLE_LABELS[it.owner_role] || '担当者';
    const isItemAdvOnly = Boolean(tpl.advisor_only) || Boolean(it.advisor_only);
    return {
      idx: i,
      key: it.key || `item_${i + 1}`,
      checked: true,
      phase: it.phase || '',
      phase_label: it.phase_label || '',
      title: it.title,
      offset_days: it.offset_days,
      due_date: dueDate,
      due_time: dueTime,
      owner_role: it.owner_role || 'member',
      owner_role_label: roleLabel,
      advisor_only: includeAdvisorOnly ? isItemAdvOnly : false,
      visibility: isItemAdvOnly ? 'advisor_only' : (it.visibility || 'leader'),
      action_type: it.action_type === 'day_schedule' ? 'day_schedule' : '',
      assignee_ids: assigneeIds,
      note: it.note || '',
      is_common: Boolean(it.is_common),
      require_submission: presetSubmission ? Boolean(it.require_submission) : false,
      submission_prompt: presetSubmission && it.require_submission ? (it.submission_prompt || '') : '',
      submit_method: it.submit_method || '',
      doc_status: it.doc_status || (it.submit_method ? 'not_started' : ''),
      ref_url: it.ref_url || '',
      accounting_meta: includeAdvisorOnly && it.accounting_meta ? { ...it.accounting_meta } : null
    };
  });
}

window.ADMIN_TASK_EVENT_TEMPLATES = ADMIN_TASK_EVENT_TEMPLATES;
window.ADMIN_TASK_COMMON_ITEMS = ADMIN_TASK_COMMON_ITEMS;
window.ADMIN_TASK_OWNER_ROLE_LABELS = ADMIN_TASK_OWNER_ROLE_LABELS;
window.ADMIN_TASK_SUBMIT_METHOD_LABELS = ADMIN_TASK_SUBMIT_METHOD_LABELS;
window.ADMIN_TASK_DOC_STATUS_LABELS = ADMIN_TASK_DOC_STATUS_LABELS;
window.ADMIN_TASK_PAYEE_TYPE_LABELS = ADMIN_TASK_PAYEE_TYPE_LABELS;
window.normalizeTemplateDueTime = normalizeTemplateDueTime;
window.normalizeTemplateAccountingMeta = normalizeTemplateAccountingMeta;
window.RESERVED_ADVISOR_TEMPLATE_KEYS = RESERVED_ADVISOR_TEMPLATE_KEYS;
window.getDefaultAdminTaskTemplatesConfig = getDefaultAdminTaskTemplatesConfig;
window.normalizeAdminTaskTemplateDef = normalizeAdminTaskTemplateDef;
window.normalizeAdminTaskTemplatesConfig = normalizeAdminTaskTemplatesConfig;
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
window.resolveTemplateRoleAssigneeIds = resolveTemplateRoleAssigneeIds;
window.buildAdminTaskTemplateItems = buildAdminTaskTemplateItems;
window.sortAdminTaskTemplateItemsByOffset = sortAdminTaskTemplateItemsByOffset;

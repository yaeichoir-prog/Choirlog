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
  const reqSub = Boolean(raw?.require_submission);
  const actionType = raw?.action_type === 'day_schedule' ? 'day_schedule' : '';
  return {
    key: String(raw?.key || `item_${idx + 1}`).trim() || `item_${idx + 1}`,
    title,
    offset_days: offsetDays,
    owner_role: ownerRole,
    action_type: actionType,
    note: String(raw?.note || '').trim(),
    require_submission: reqSub,
    submission_prompt: reqSub ? String(raw?.submission_prompt || '').trim() : ''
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

  // offset_days 昇順（期限なしは元の順序維持）
  const indexed = rawItems.map((it, idx) => ({ it, idx }));
  indexed.sort((a, b) => {
    const oa = a.it.offset_days === null || a.it.offset_days === undefined ? 99999 : Number(a.it.offset_days);
    const ob = b.it.offset_days === null || b.it.offset_days === undefined ? 99999 : Number(b.it.offset_days);
    if (oa !== ob) return oa - ob;
    return a.idx - b.idx;
  });

  return indexed.map(({ it }, i) => {
    const dueDate = tpl.dateMode === 'none' ? '' : computeTemplateOffsetDate(baseDateStr, it.offset_days);
    const assigneeIds = autoAssignByRole ? resolveTemplateRoleAssigneeIds(it.owner_role, activeMembers) : [];
    const roleLabel = ADMIN_TASK_OWNER_ROLE_LABELS[it.owner_role] || '担当者';
    return {
      idx: i,
      checked: true,
      title: it.title,
      offset_days: it.offset_days,
      due_date: dueDate,
      owner_role: it.owner_role || 'member',
      owner_role_label: roleLabel,
      action_type: it.action_type === 'day_schedule' ? 'day_schedule' : '',
      assignee_ids: assigneeIds,
      note: it.note || '',
      is_common: Boolean(it.is_common),
      require_submission: presetSubmission ? Boolean(it.require_submission) : false,
      submission_prompt: presetSubmission && it.require_submission ? (it.submission_prompt || '') : ''
    };
  });
}

window.ADMIN_TASK_EVENT_TEMPLATES = ADMIN_TASK_EVENT_TEMPLATES;
window.ADMIN_TASK_COMMON_ITEMS = ADMIN_TASK_COMMON_ITEMS;
window.ADMIN_TASK_OWNER_ROLE_LABELS = ADMIN_TASK_OWNER_ROLE_LABELS;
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

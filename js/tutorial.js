/** ChoirLog Interactive Tutorial Modal Module */
// ============================================================================
// ChoirLog 機能モジュール：使い方ガイド・チュートリアル [v20.11]
// ============================================================================
// 配置先：js/tutorial.js
// ============================================================================

const TUTORIAL_SEEN_KEY = 'choirlog_tutorial_seen_v1';

function getWelcomeTutorialSeenKey() {
  return currentUser?.id ? `${TUTORIAL_SEEN_KEY}_${currentUser.id}` : TUTORIAL_SEEN_KEY;
}

function buildTutorialSteps() {
  const isStaffOrLeader =
    (typeof canEditPlan === 'function' && canEditPlan()) ||
    (typeof canEditExercise === 'function' && canEditExercise()) ||
    (typeof canEditPartPlan === 'function' && canEditPartPlan()) ||
    (typeof canManageEvents === 'function' && canManageEvents());

  return [
    {
      badge: 'STEP 1 / 5',
      icon: '🎼',
      title: 'ChoirLog（クワイアログ）へようこそ！',
      lead: '合唱部の「毎日の練習計画」「振り返り・課題整理」「本番・連絡」をひとつにまとめた部活専用アプリです。',
      points: [
        { icon: '👀', head: '練習前に確認', body: '「🏠 今日の練習計画」で時間割・ゴール・発声・自分のパート練習をチェック。' },
        { icon: '✏️', head: '練習後に記録', body: '「✏️ つぶやく・録音する」で気づきや録音を投稿すると、AIが課題整理をサポート。' },
        { icon: '🎯', head: '本番へつなぐ', body: '「🎼 曲・マイルストーン」「🎤 本番予定」で目標と進捗を部員全員で共有できます。' }
      ],
      tip: 'まずは右上の自分の名前から「基本パート」と「曲別パート」を設定すると、自分のパート練習が一番上に表示されます！'
    },
    {
      badge: 'STEP 2 / 5',
      icon: '🏠',
      title: '今日＆数日先の練習計画を見る',
      lead: 'トップ画面の上部にある日付バーから、今日だけでなく明日・数日先の予定や発声メニューも確認できます。',
      points: [
        { icon: '📅', head: '日付バー切替', body: '緑の点（●）が付いている日は予定や発声が作成済み。日付ピッカーで先の日程も見られます。' },
        { icon: '📋', head: '3つの予定を一覧', body: '「全体予定」「発声・体操」「パート練」をタブ切替（PC/iPad横画面は同時表示）で確認。' },
        { icon: '🗓️', head: '欠席・遅刻確認', body: 'その日の欠席・遅刻・早退連絡が自動で集計され、練習前に把握できます。' }
      ],
      tip: '木曜・日曜はデフォルトで定休日表示ですが、臨時練習が登録されると自動で練習画面に切り替わります。'
    },
    {
      badge: 'STEP 3 / 5',
      icon: '✏️',
      title: 'つぶやき・録音 ＆ AI課題整理',
      lead: '練習中の気づき・改善点・録音をサクッと残すと、曲ごとの課題やマイルストーンに自動でつながります。',
      points: [
        { icon: '🤖', head: 'AI分割・タグ付け', body: '長いメモを書いてもAIが曲・小節・パート・分野ごとに整理してくれます。' },
        { icon: '🔒', head: '公開範囲を選べる', body: '「全体共有」「自パート共有」「自分だけの個人メモ」を投稿時に切り替えられます。' },
        { icon: '🎙️', head: '録音バックアップ', body: 'アプリ内で録音してGoogleドライブへ保存可能。通信が切れても端末に自動保護されます。' }
      ],
      tip: '深夜の自動整理バッチにより、たまったつぶやきが「✅ 課題・マイルストーン整理」へまとめられます。'
    },
    {
      badge: 'STEP 4 / 5',
      icon: '🎤',
      title: '本番予定表・事務タスク・各種連絡',
      lead: '本番当日の資料共有から、係の仕事、欠席連絡・顧問への個別相談までアプリ内で完結します。',
      points: [
        { icon: '📎', head: '本番予定表の提出・削除', body: '「🎤 本番・ステージ予定」から画像・PDFの予定表を追加できます。間違えて追加したものは「🗑️ 削除」で消せます。' },
        { icon: '📋', head: '事務タスク管理', body: '「全体／自分担当／過去」タブで係の仕事を管理。サブタスク単位で完了チェックできます。' },
        { icon: '💬', head: '欠席連絡 ＆ 顧問BOX', body: '欠席・遅刻は「🗓️ 欠席連絡」から。他の部員に見られたくない相談は「💬 顧問BOX」へ。' }
      ],
      tip: '右上の🔔ベルアイコンからプッシュ通知をONにし、スマホの「ホーム画面に追加」をしておくと見逃しを防げます！'
    },
    {
      badge: 'STEP 5 / 5',
      icon: '🛠️',
      title: isStaffOrLeader ? '運営・作成メニューの活用' : 'メニュー・外部リンク・困ったときは',
      lead: isStaffOrLeader
        ? '役職に応じて、サイドバー下部の「🛠️ 運営・作成メニュー」から各種作成・管理が行えます。'
        : '左上の「☰」メニュー（PCは左サイドバー）から、すべての機能や部活Instagramへアクセスできます。',
      points: isStaffOrLeader ? [
        { icon: '📝', head: '数日先の練習予定・発声作成', body: '練習予定作成・発声作成画面の上部日付バーで、明日以降のメニューも事前に下書き・申請できます。' },
        { icon: '👥', head: '名簿・役職・事務タスク', body: '顧問・学指揮・部長・副部長は名簿管理や事務タスクの割当、公式Instagramリンクの編集が可能です。' },
        { icon: '✅', head: '顧問承認フロー', body: '生徒が申請した予定・発声はホーム画面上部に表示され、ワンタップで承認・修正依頼できます。' }
      ] : [
        { icon: '🔍', head: '調べるメニュー', body: '「過去ステージ履歴」「楽曲データベース」「発声参考資料」「過去の日誌検索」がいつでも見られます。' },
        { icon: '📷', head: '公式Instagramリンク', body: 'サイドバーから部活のInstagramへすぐ移動できます。' },
        { icon: '📖', head: 'いつでも見返せます', body: 'このガイドはメニュー内の「📖 使い方ガイド」から何度でも開き直せます。' }
      ],
      tip: '操作で分からないことがあれば、いつでもメニューの「📖 使い方ガイド」を確認してください。'
    }
  ];
}

function openTutorialModal(opts = {}) {
  const steps = buildTutorialSteps();
  let cur = 0;
  let dontShowAgain = Boolean(opts.autoOpen);
  if (!opts.autoOpen) {
    try { dontShowAgain = localStorage.getItem(getWelcomeTutorialSeenKey()) === '1'; } catch (_) {}
  }

  const renderStep = root => {
    const st = steps[cur] || steps[0];
    const isFirst = cur === 0;
    const isLast = cur === steps.length - 1;
    root.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 text-[10px] font-extrabold shrink-0">${esc(st.badge)}</span>
            <span class="text-xs font-extrabold text-slate-500 truncate">📖 ChoirLog 使い方ガイド</span>
          </div>
          <button type="button" id="tut-close-x" aria-label="閉じる" class="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 shrink-0 flex items-center justify-center">×</button>
        </div>

        <div class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-indigo-950 text-white space-y-1.5 shadow-sm">
          <div class="flex items-center gap-2">
            <span class="text-2xl leading-none">${st.icon}</span>
            <h2 class="text-sm sm:text-base font-extrabold leading-snug">${esc(st.title)}</h2>
          </div>
          <p class="text-[11px] sm:text-xs text-indigo-100 leading-relaxed">${esc(st.lead)}</p>
        </div>

        <div class="space-y-2">
          ${st.points.map(p => `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/90 flex items-start gap-2.5">
              <span class="text-lg leading-none mt-0.5 shrink-0">${p.icon}</span>
              <div class="min-w-0 space-y-0.5">
                <p class="text-xs font-extrabold text-slate-900">${esc(p.head)}</p>
                <p class="text-[11px] text-slate-600 leading-relaxed">${esc(p.body)}</p>
              </div>
            </div>
          `).join('')}
        </div>

        ${st.tip ? `
          <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-950 leading-relaxed">
            💡 ${esc(st.tip)}
          </div>
        ` : ''}

        ${isLast ? `
          <div id="tut-push-inline-box" class="p-3 rounded-2xl bg-indigo-50/90 border border-indigo-200 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="min-w-0">
                <p class="text-xs font-extrabold text-indigo-950">🔔 練習予定や連絡のPush通知設定</p>
                <p class="text-[10px] text-indigo-800/90 mt-0.5">予定の更新・つぶやき・本番連絡を見逃さないようONにしておきましょう</p>
              </div>
            </div>
            <button type="button" id="tut-inline-push-btn"
              class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
              🔔 練習予定や連絡のPush通知を受け取る
            </button>
          </div>
        ` : ''}

        <!-- ステップインジケータ -->
        <div class="flex items-center justify-center gap-0.5">
          ${steps.map((_, idx) => `
            <button type="button" data-tut-jump="${idx}"
              class="tut-dot min-w-[32px] min-h-[44px] inline-flex items-center justify-center"
              aria-label="ステップ${idx + 1}">
              <span class="block h-2 rounded-full transition-all ${idx === cur ? 'w-6 bg-indigo-600' : 'w-2 bg-slate-300 hover:bg-slate-400'}"></span>
            </button>
          `).join('')}
        </div>

        ${opts.autoOpen ? `
          <label class="flex items-center justify-center gap-2 text-[11px] font-bold text-slate-500 cursor-pointer">
            <input type="checkbox" id="tut-dont-show" ${dontShowAgain ? 'checked' : ''} class="rounded border-slate-300">
            <span>次回ログイン時から自動で表示しない</span>
          </label>
        ` : ''}

        <div class="flex items-center justify-between gap-2 pt-1">
          <button type="button" id="tut-prev-btn" ${isFirst ? 'disabled' : ''}
            class="px-4 py-2.5 rounded-2xl border border-slate-200 text-xs font-extrabold ${isFirst ? 'text-slate-500 bg-slate-100 opacity-70 cursor-not-allowed' : 'text-slate-700 bg-white hover:bg-slate-50'}">
            ← 前へ
          </button>
          <button type="button" id="tut-next-btn"
            class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
            ${isLast ? '✅ はじめる（閉じる）' : '次へ →'}
          </button>
        </div>
      </div>
    `;

    const persistSeenIfNeeded = () => {
      if (opts.autoOpen) {
        const cb = root.querySelector('#tut-dont-show');
        if (!cb || cb.checked) {
          try { localStorage.setItem(getWelcomeTutorialSeenKey(), '1'); } catch (_) {}
        }
      } else if (isLast) {
        try { localStorage.setItem(getWelcomeTutorialSeenKey(), '1'); } catch (_) {}
      }
    };

    if (isLast && typeof getPushState === 'function') {
      const pushBox = root.querySelector('#tut-push-inline-box');
      getPushState().then(state => {
        if (!pushBox || !pushBox.isConnected) return;
        if (state === 'enabled') {
          pushBox.innerHTML = '<p class="text-xs font-extrabold text-emerald-700 text-center py-0.5">✅ プッシュ通知はONになっています</p>';
        } else if (state === 'unsupported') {
          pushBox.classList.add('hidden');
        } else if (state === 'unsupported_ios') {
          pushBox.innerHTML = `
            <p class="text-[11px] font-extrabold text-amber-950">📱 iPhone / iPad のPush通知について</p>
            <p class="text-[10px] text-amber-900 leading-relaxed">Safari下部の共有ボタン（□↑）→「<b>ホーム画面に追加</b>」から開くとPush通知をONにできます。</p>
          `;
        } else if (state === 'denied') {
          pushBox.innerHTML = `
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-[11px] font-bold text-rose-800">⚠️ 通知がブロックされています（設定から許可できます）</p>
              <button type="button" id="tut-inline-push-denied" class="px-2.5 py-1 rounded-xl bg-rose-600 text-white text-[10px] font-extrabold shrink-0">設定手順を見る</button>
            </div>
          `;
          pushBox.querySelector('#tut-inline-push-denied')?.addEventListener('click', () => {
            if (typeof openPushGuideModal === 'function') openPushGuideModal('denied');
          });
        } else {
          const pushBtn = pushBox.querySelector('#tut-inline-push-btn');
          pushBtn?.addEventListener('click', async () => {
            if (typeof enablePush !== 'function') return;
            pushBtn.disabled = true;
            pushBtn.textContent = '設定中…';
            const ok = await enablePush();
            if (ok && pushBox.isConnected) {
              pushBox.innerHTML = '<p class="text-xs font-extrabold text-emerald-700 text-center py-0.5">✅ プッシュ通知をONにしました！</p>';
            } else if (pushBtn.isConnected) {
              pushBtn.disabled = false;
              pushBtn.textContent = '🔔 練習予定や連絡のPush通知を受け取る';
            }
          });
        }
      }).catch(() => {});
    }

    root.querySelector('#tut-dont-show')?.addEventListener('change', e => {
      dontShowAgain = Boolean(e.target.checked);
    });
    root.querySelector('#tut-close-x')?.addEventListener('click', () => {
      if (!opts.autoOpen) {
        // 手動起動時の「×」では既存設定を維持
      }
      if (typeof markPushPromptSeenInSession === 'function') markPushPromptSeenInSession();
      closeModal(true);
      if (typeof syncPushUi === 'function') {
        syncPushUi({ allowAutoPopup: false });
      }
    });
    root.querySelectorAll('.tut-dot').forEach(dot => dot.addEventListener('click', () => {
      cur = Number(dot.dataset.tutJump) || 0;
      renderStep(root);
    }));
    root.querySelector('#tut-prev-btn')?.addEventListener('click', () => {
      if (cur > 0) {
        cur -= 1;
        renderStep(root);
      }
    });
    root.querySelector('#tut-next-btn')?.addEventListener('click', () => {
      if (isLast) {
        persistSeenIfNeeded();
        if (typeof markPushPromptSeenInSession === 'function') markPushPromptSeenInSession();
        closeModal();
        if (typeof syncPushUi === 'function') {
          syncPushUi({ allowAutoPopup: false });
        }
      } else {
        cur += 1;
        renderStep(root);
      }
    });
  };

  openModal('<div id="tut-body"></div>', root => {
    renderStep(root);
  }, { dirtyGuard: false });
}

function shouldAutoOpenWelcomeTutorial() {
  if (!profile?.is_approved) return false;
  try {
    return localStorage.getItem(getWelcomeTutorialSeenKey()) !== '1';
  } catch (_) {
    return false;
  }
}

function maybeAutoOpenTutorial() {
  if (!shouldAutoOpenWelcomeTutorial()) return;
  if (ui._tutorialAutoChecked) return;
  ui._tutorialAutoChecked = true;
  // 初回表示時に他モーダルと被らないよう少し待って開く
  setTimeout(() => {
    const overlay = document.getElementById('modal-overlay');
    if (overlay && !overlay.classList.contains('hidden')) return;
    openTutorialModal({ autoOpen: true });
  }, 600);
}

// ----------------------------------------------------------------------------
// 2. ページ別 初回ミニチュートリアル（タブ単位で初回表示・既読保存・再表示可）
// ----------------------------------------------------------------------------
const PAGE_TUTORIAL_SEEN_KEY = 'choirlog_page_tut_seen_v1';

function getPageTutorialSeenKey() {
  return currentUser?.id ? `${PAGE_TUTORIAL_SEEN_KEY}_${currentUser.id}` : PAGE_TUTORIAL_SEEN_KEY;
}

const PAGE_MINI_TUTORIALS = {
  today: {
    icon: '🏠',
    title: '今日の練習計画の見方',
    points: [
      '上部の日付バーで今日〜数日先の予定・発声を確認できます（緑の点●は作成済み）。',
      '「全体予定」「発声・体操」「パート練」をタブ切替でチェックできます。'
    ]
  },
  record: {
    icon: '✏️',
    title: 'つぶやき・録音のコツ',
    points: [
      '曲・分類タグ・パート・小節を選んでサクッと投稿できます（公開範囲も選択可）。',
      '録音は通信が切れても端末に自動バックアップされるので安心です。'
    ]
  },
  voices: {
    icon: '💭',
    title: 'みんなのつぶやき',
    points: [
      '曲・パート・分野タグで絞り込んで、他の部員の気づきや録音を確認できます。',
      '自分の投稿はカード右上のボタンから後から編集・曲目変更できます。'
    ]
  },
  songs: {
    icon: '🎼',
    title: '曲・マイルストーン',
    points: [
      '上部で曲を選び、「マイルストーン / 課題 / つぶやき」を切り替えて進捗を確認できます。',
      '自分の担当パートを選んでおくと、ホーム画面に自パート練習が優先表示されます。'
    ]
  },
  tasks: {
    icon: '✅',
    title: '課題・マイルストーン整理',
    points: [
      'みんなのつぶやきが毎晩自動で課題に整理されます（手動まとめも可能）。',
      '小節順・分野別で並べ替え、チェックした課題をマイルストーンに昇格できます。'
    ]
  },
  adminTasks: {
    icon: '📋',
    title: '事務タスク（運営・係仕事）',
    points: [
      '「全体 / 自分担当 / 過去」タブで係の仕事を管理できます。',
      'サブタスク単位で期限・複数担当・完了チェックができ、過去タスクの複製も可能です。'
    ]
  },
  events: {
    icon: '🎤',
    title: '本番・ステージ予定',
    points: [
      '今後の本番日程・演奏曲・予定表（画像/PDF）をまとめて確認できます。',
      '本番に紐づく練習日誌もカードから直接開けます。'
    ]
  },
  stageHistory: {
    icon: '🏛️',
    title: '過去ステージ履歴',
    points: [
      '終了した本番やシステム導入前の演奏会記録を検索・閲覧できます。',
      '顧問・学指揮・部長・副部長は過去の本番記録を手動で追記できます。'
    ]
  },
  diary: {
    icon: '📖',
    title: '練習日誌・過去検索',
    points: [
      '練習の振り返りメモは承認済みメンバー全員で追記・共有できます。',
      '「過去検索」タブから日付・キーワードで過去の日誌を振り返れます。'
    ]
  },
  repertoire: {
    icon: '🗄️',
    title: '楽曲データベース（書庫）',
    points: [
      '部のレパートリーを編成・伴奏・曲調・キーワードで検索できます。',
      '曲追加モーダルから楽曲DBの情報を自動で取り込めます。'
    ]
  },
  library: {
    icon: '📚',
    title: '発声・参考資料ライブラリ',
    points: [
      '目的・音域・体の使い方タグで発声メニューや参考資料を探せます。',
      '発声作成画面へそのままメニューを追加することもできます。'
    ]
  },
  absence: {
    icon: '🗓️',
    title: '欠席・遅刻連絡',
    points: [
      '日付チップ（今日・明日・次回練習日）から素早く選んで連絡できます。',
      '登録内容は当日の練習計画・練習予定作成画面に自動で反映されます。'
    ]
  },
  advisorBox: {
    icon: '💬',
    title: '顧問BOX（個別相談）',
    points: [
      '送信した相談はあなたと顧問の先生だけに表示され、他の部員には見えません。',
      '体調・パートの悩み・進路など何でも気軽に相談できます。'
    ]
  },
  createPlan: {
    icon: '📝',
    title: '練習予定を作る',
    points: [
      '上部日付バーで今日〜数日先の予定を作成・申請できます。',
      '対象の本番や未達成のマイルストーン課題を選んで時間割へ反映できます。'
    ]
  },
  createExercise: {
    icon: '🤸',
    title: '発声メニューを作る',
    points: [
      '上部日付バーで対象日を選び、発声メニューを順番に組み立てられます。',
      'ライブラリからの提案・追加ボタンも活用できます。'
    ]
  },
  createPart: {
    icon: '🎵',
    title: 'パート練習を作る',
    points: [
      '曲のマイルストーンを選んでパートごとの練習メニューを共有できます。',
      '保存した内容はホーム画面の「パート練」タブへ即時反映されます。'
    ]
  },
  manageEvents: {
    icon: '🎤',
    title: '本番の予定作成・管理',
    points: [
      '本番日程の作成・編集・ステージ構成・予定表ファイル管理を行えます。',
      '顧問・学指揮に加え、部長・副部長も編集可能です。'
    ]
  },
  annualPlan: {
    icon: '📆',
    title: '年間指導計画・カレンダー連携・提出PDF',
    points: [
      '年度ごとの目標・月別行事・練習の重点を編集でき、本番予定・大会記録・会場DBが自動で並びます。',
      '連携するGoogle Classroom／カレンダーから部活予定を取り込み、活動日数・時間が自動集計されます。',
      '「管理職提出用PDFを生成」または「A4印刷」ボタン1つで提出書類を出力できます。'
    ]
  },
  venues: {
    icon: '🏛️',
    title: '会場データベース',
    points: [
      '本番・練習で使うホールの住所・Googleマップ・アクセス・音響メモをまとめて管理できます。',
      '各会場の詳細画面から過去の本番結果や「会場・音響」の振り返りメモを確認できます。'
    ]
  },
  dayScheduleBuilder: {
    icon: '🗓️',
    title: '当日予定・進行表ビルダー',
    points: [
      '進行表・プログラム・係分担・持ち物をタブで編集し、A4テキストPDFや係別/個人別予定表を出力できます。',
      '編集内容は下の「保存・公開する」または「下書き保存」で確定してください（未保存離脱時は確認が出ます）。'
    ]
  },
  muse: {
    icon: '🕊️',
    title: 'Muse連携・AI候補レビュー',
    points: [
      '夜間バッチや手動依頼で届いた仕分け候補・テンプレート見直し案を顧問が確認して採用・見送りできます。',
      '連携トークンの発行・失効管理もこの画面から行えます。'
    ]
  },
  accounting: {
    icon: '💴',
    title: '会計管理・決算書出力',
    points: [
      '年度別・ブック別に入出金・立替精算・支払予定・領収書画像を顧問専用で管理できます。',
      '帳票タブから決算報告書・出納帳・領収書シートをA4プレビュー＆印刷/PDF出力できます。'
    ]
  },
  advisorDocs: {
    icon: '🔒',
    title: '顧問事務・文書作成',
    points: [
      '集金・名簿管理、保護者向け文書・総会資料、講師出勤簿・領収書、起案・回覧表を一括管理できます。',
      '会計データやカレンダーの講師来校予定とも連携し、二重入力を防げます。'
    ]
  }
};

function readPageTutorialSeenMap() {
  try {
    const raw = localStorage.getItem(getPageTutorialSeenKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) {
    return {};
  }
}

function markPageTutorialSeen(tabKey) {
  if (!tabKey) return;
  try {
    const map = readPageTutorialSeenMap();
    map[tabKey] = 1;
    localStorage.setItem(getPageTutorialSeenKey(), JSON.stringify(map));
  } catch (_) {}
}

function renderPageMiniTutorialHTML(tabKey) {
  if (!profile?.is_approved) return '';
  const def = PAGE_MINI_TUTORIALS[tabKey];
  if (!def) return '';
  const seenMap = readPageTutorialSeenMap();
  const isForcedOpen = ui._openPageTutorialTab === tabKey;
  const isSeen = Boolean(seenMap[tabKey]);

  if (isSeen && !isForcedOpen) {
    return `
      <div class="flex justify-end mb-2">
        <button type="button" id="page-mini-tut-reopen" data-page-tut="${esc(tabKey)}"
          class="inline-flex items-center gap-1 min-h-[44px] px-3 py-2 rounded-full bg-indigo-50/90 hover:bg-indigo-100 border border-indigo-200/80 text-indigo-700 text-[11px] font-extrabold transition">
          <span>💡</span>
          <span>このページの使い方</span>
        </button>
      </div>
    `;
  }

  return `
    <section id="page-mini-tut-card" class="mb-3 p-3 rounded-2xl bg-gradient-to-r from-indigo-50 via-white to-sky-50 border border-indigo-200 shadow-sm space-y-1.5 animate-fade">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="px-1.5 py-0.5 rounded-md bg-indigo-600 text-white text-[9px] font-extrabold shrink-0">はじめてガイド</span>
          <span class="text-xs font-extrabold text-indigo-950 truncate">${def.icon} ${esc(def.title)}</span>
        </div>
        <button type="button" id="page-mini-tut-close" data-page-tut="${esc(tabKey)}"
          class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shrink-0 transition">
          わかった ✓
        </button>
      </div>
      <ul class="space-y-0.5 pl-1">
        ${def.points.map(pt => `
          <li class="text-[11px] text-slate-700 leading-relaxed flex items-start gap-1.5">
            <span class="text-indigo-500 font-extrabold shrink-0">•</span>
            <span>${esc(pt)}</span>
          </li>
        `).join('')}
      </ul>
    </section>
  `;
}

function bindPageMiniTutorialEvents(tabKey) {
  const closeBtn = document.getElementById('page-mini-tut-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      markPageTutorialSeen(tabKey);
      if (ui._openPageTutorialTab === tabKey) ui._openPageTutorialTab = '';
      renderView();
    });
  }
  const reopenBtn = document.getElementById('page-mini-tut-reopen');
  if (reopenBtn) {
    reopenBtn.addEventListener('click', () => {
      ui._openPageTutorialTab = tabKey;
      renderView();
    });
  }
}

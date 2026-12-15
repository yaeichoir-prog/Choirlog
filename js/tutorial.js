/** ChoirLog Interactive Tutorial Modal Module */
// ============================================================================
// ChoirLog 機能モジュール：使い方ガイド・チュートリアル [v20.11]
// ============================================================================
// 配置先：js/tutorial.js
// ============================================================================

const TUTORIAL_SEEN_KEY = 'choirlog_tutorial_seen_v1';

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
        { icon: '📝', head: '数日先の予定・発声作成', body: '予定作成・発声作成画面の上部日付バーで、明日以降のメニューも事前に下書き・申請できます。' },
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
  let dontShowAgain = localStorage.getItem(TUTORIAL_SEEN_KEY) === '1';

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
          <button type="button" id="tut-close-x" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 shrink-0">×</button>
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

        <!-- ステップインジケータ -->
        <div class="flex items-center justify-center gap-1.5">
          ${steps.map((_, idx) => `
            <button type="button" data-tut-jump="${idx}"
              class="tut-dot h-2 rounded-full transition-all ${idx === cur ? 'w-6 bg-indigo-600' : 'w-2 bg-slate-300 hover:bg-slate-400'}"
              aria-label="ステップ${idx + 1}"></button>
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
            class="px-4 py-2.5 rounded-2xl border border-slate-200 text-xs font-extrabold ${isFirst ? 'text-slate-300 bg-slate-50 cursor-not-allowed' : 'text-slate-700 bg-white hover:bg-slate-50'}">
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
      if (opts.autoOpen || isLast) {
        const cb = root.querySelector('#tut-dont-show');
        if (!cb || cb.checked || isLast) {
          try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (_) {}
        }
      }
    };

    root.querySelector('#tut-dont-show')?.addEventListener('change', e => {
      dontShowAgain = Boolean(e.target.checked);
    });
    root.querySelector('#tut-close-x')?.addEventListener('click', () => {
      if (opts.autoOpen) {
        try { localStorage.setItem(TUTORIAL_SEEN_KEY, '1'); } catch (_) {}
      }
      closeModal();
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
        closeModal();
      } else {
        cur += 1;
        renderStep(root);
      }
    });
  };

  openModal('<div id="tut-body"></div>', root => {
    renderStep(root);
  });
}

function maybeAutoOpenTutorial() {
  if (!profile?.is_approved) return;
  try {
    if (localStorage.getItem(TUTORIAL_SEEN_KEY) === '1') return;
  } catch (_) {
    return;
  }
  if (ui._tutorialAutoChecked) return;
  ui._tutorialAutoChecked = true;
  // 初回表示時に他モーダルと被らないよう少し待って開く
  setTimeout(() => {
    const overlay = document.getElementById('modal-overlay');
    if (overlay && !overlay.classList.contains('hidden')) return;
    openTutorialModal({ autoOpen: true });
  }, 600);
}

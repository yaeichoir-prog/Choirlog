/** ChoirLog Voice & Reference Library Module */
// ============================================================================
// ChoirLog 機能モジュール⑤：発声・参考資料ライブラリ（動画・資料データベース）[v19]
// ============================================================================
// 配置先：js/library.js
// ・閲覧／検索／動画再生／タグ絞り込み：全員が利用可能
// ・登録／仕分け／編集／削除／Gemini AI自動補完：顧問・ボイストレーナー・伴奏者・発声担当・学指揮（canEditExercise()）
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. カテゴリ・体系的タグパレット・メディア種別マスタ定義
// ----------------------------------------------------------------------------

const LIBRARY_CATEGORIES = [
  { id: 'breath',  label: '🌬️ 呼吸・ブレス',     cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  { id: 'core',    label: '💪 筋トレ・体幹',     cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  { id: 'stretch', label: '🧘 ストレッチ・姿勢', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  { id: 'voice',   label: '🗣️ 発声・共鳴',       cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { id: 'solfege', label: '🎹 移動ド・音程',     cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { id: 'harmony', label: '✨ ハーモニー',       cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  { id: 'diction', label: '👄 子音・滑舌',       cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  { id: 'other',   label: '📚 理論・その他',     cls: 'bg-slate-100 text-slate-700 border-slate-200' }
];

const LIBRARY_TAG_GROUPS = [
  {
    id: 'goal',
    label: '🎯 課題・効果',
    tags: [
      'ピッチ・音程', 'ブレス持続', '支え・横隔膜', '喉締め解消', '高音・換声点',
      '低音の響き', '母音統一', '子音・滑舌', 'レガート', '倍音・共鳴',
      '純正律・ハモり', 'リズム・縦揃え', '姿勢・脱力', '声量・遠達性'
    ]
  },
  {
    id: 'target',
    label: '👥 対象・編成',
    tags: [
      '全体向け', '初心者・1年生', 'ソプラノ・高声', 'アルト・中声',
      'テノール', 'バス・男声', 'アカペラ向け', 'ピアノ伴奏曲向け'
    ]
  },
  {
    id: 'scene',
    label: '⏱️ 場面・強度',
    tags: [
      '導入ウォームアップ', '5分メニュー', 'じっくり基礎',
      '本番前調整', '自主練おすすめ', 'ハード筋トレ'
    ]
  }
];

function getAllPaletteTagNames() {
  const out = [];
  LIBRARY_TAG_GROUPS.forEach(g => {
    g.tags.forEach(t => { if (!out.includes(t)) out.push(t); });
  });
  return out;
}

function getSelectedLibraryFilterTags() {
  return Array.isArray(ui.libSelectedTags) ? ui.libSelectedTags : [];
}

function toggleLibraryFilterTag(tag) {
  const clean = String(tag || '').trim();
  if (!clean) return;
  const cur = getSelectedLibraryFilterTags();
  if (cur.includes(clean)) {
    ui.libSelectedTags = cur.filter(x => x !== clean);
  } else {
    ui.libSelectedTags = [...cur, clean];
  }
}

const LIBRARY_MEDIA_TYPES = [
  { id: 'all',   label: 'すべて' },
  { id: 'video', label: '🎬 動画' },
  { id: 'doc',   label: '📄 資料・Web' },
  { id: 'note',  label: '📝 ノウハウ' }
];

/**
 * カテゴリIDから表示ラベルと配色クラスを取得する
 */
function getCategoryMeta(catId) {
  return LIBRARY_CATEGORIES.find(c => c.id === catId) || LIBRARY_CATEGORIES[LIBRARY_CATEGORIES.length - 1];
}

/**
 * 資料アイテムのカテゴリ配列を後方互換（旧単数 category 対応）込みで取得する
 */
function getItemCategories(it) {
  if (Array.isArray(it?.categories) && it.categories.length) return it.categories;
  if (it?.category) return [it.category];
  return ['other'];
}

// ----------------------------------------------------------------------------
// 2. URL種別判定 ＆ アプリ内埋め込み再生ボックス
// ----------------------------------------------------------------------------

/**
 * 登録URLからメディア種別（video / doc / note）と埋め込み用URLを判定する
 */
function parseLibraryMediaUrl(rawUrl) {
  const u = String(rawUrl || '').trim();
  if (!u || !safeHttpUrl(u)) {
    return { kind: 'note', provider: 'none', label: '📝 ノウハウメモ', embedUrl: '', openUrl: '' };
  }

  // YouTube 単体動画（通常URL / 短縮URL / Shorts / Live / Embed）
  const ytMatch = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{11})/);
  if (ytMatch) {
    return {
      kind: 'video',
      provider: 'youtube',
      label: '▶️ YouTube動画',
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0`,
      openUrl: u
    };
  }

  // YouTube 再生リスト
  const ytListMatch = u.match(/youtube\.com\/playlist\?.*list=([A-Za-z0-9_-]+)/);
  if (ytListMatch) {
    return {
      kind: 'video',
      provider: 'youtube',
      label: '▶️ YouTube再生リスト',
      embedUrl: `https://www.youtube.com/embed/videoseries?list=${ytListMatch[1]}`,
      openUrl: u
    };
  }

  // Googleドライブ 個別ファイル（動画・音声・PDFプレビュー対応）
  const drvFileMatch = u.match(/drive\.google\.com\/file\/d\/([^/?#]+)/) || u.match(/drive\.google\.com\/open\?id=([^&#]+)/);
  if (drvFileMatch) {
    const isPdf = /\.pdf(\?|$)/i.test(u);
    return {
      kind: isPdf ? 'doc' : 'video',
      provider: 'drive',
      label: '📁 Googleドライブ',
      embedUrl: `https://drive.google.com/file/d/${drvFileMatch[1]}/preview`,
      openUrl: u
    };
  }

  // Googleドキュメント / スライド / スプレッドシート / フォルダ
  if (/docs\.google\.com\/(document|presentation|spreadsheets)\/d\//i.test(u) || /drive\.google\.com\/drive\/folders\//i.test(u)) {
    return {
      kind: 'doc',
      provider: 'gdocs',
      label: '📄 Google資料・フォルダ',
      embedUrl: '',
      openUrl: u
    };
  }

  // 直接の動画・音声ファイルリンク
  if (/\.(mp4|webm|mov)(\?.*)?$/i.test(u)) {
    return { kind: 'video', provider: 'direct_video', label: '🎬 動画ファイル', embedUrl: '', openUrl: u };
  }
  if (/\.(mp3|m4a|wav|aac|ogg)(\?.*)?$/i.test(u)) {
    return { kind: 'video', provider: 'direct_audio', label: '🎵 音源ファイル', embedUrl: '', openUrl: u };
  }

  // その他Webページ・PDF資料リンク
  return {
    kind: 'doc',
    provider: 'web',
    label: '🔗 参考Web・資料',
    embedUrl: '',
    openUrl: u
  };
}

/**
 * 資料カード内の動画プレイヤー／外部リンクバーHTMLを生成する
 */
function renderLibraryMediaBoxHTML(item) {
  if (!item || !item.url) return '';
  const info = parseLibraryMediaUrl(item.url);
  if (!info.openUrl) return '';
  const isPlaying = ui.playingLibId === item.id;
  const canInlinePlay = Boolean(info.embedUrl) || info.provider === 'direct_video' || info.provider === 'direct_audio';

  return `
    <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-extrabold text-slate-700 truncate">${esc(info.label)}</span>
        <div class="flex items-center gap-1.5 shrink-0">
          ${canInlinePlay ? `
            <button type="button" data-lib-play="${esc(item.id)}"
              class="lib-play-btn px-2.5 py-1 rounded-xl ${isPlaying ? 'bg-slate-700 text-white' : 'bg-emerald-600 hover:bg-emerald-700 text-white'} text-[10px] font-extrabold transition">
              ${isPlaying ? '⏹️ 閉じる' : '▶️ ここで再生'}
            </button>
          ` : ''}
          <a href="${esc(info.openUrl)}" target="_blank" rel="noopener noreferrer"
            class="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-indigo-700 text-[10px] font-extrabold">
            🔗 別タブで開く
          </a>
        </div>
      </div>
      ${(isPlaying && info.embedUrl) ? `
        <div class="aspect-video w-full rounded-xl overflow-hidden border border-slate-300 bg-black">
          <iframe src="${esc(info.embedUrl)}" class="w-full h-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowfullscreen loading="lazy"></iframe>
        </div>
      ` : ''}
      ${(isPlaying && info.provider === 'direct_video') ? `
        <video controls class="w-full max-h-64 rounded-xl bg-black" src="${esc(info.openUrl)}"></video>
      ` : ''}
      ${(isPlaying && info.provider === 'direct_audio') ? `
        <audio controls class="w-full" src="${esc(info.openUrl)}"></audio>
      ` : ''}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 3. 画面：📚 発声・参考資料ライブラリ（独立ページ ＆ 発声作成内タブ兼用）
// ----------------------------------------------------------------------------

function getActiveExerciseItemsForLibrary() {
  const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
  if (ui.exDraft && ui.exDraft.date === today && Array.isArray(ui.exDraft.items)) {
    return ui.exDraft.items;
  }
  const ex = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : (typeof getTodayExercise === 'function' ? getTodayExercise() : null);
  if (ex && Array.isArray(ex.items)) {
    return ex.items;
  }
  return [];
}

function filterAndSortLibraryItems(allItems) {
  const catFilter = ui.libCategory || 'all';
  const typeFilter = ui.libMediaType || 'all';
  const onlyStar = Boolean(ui.libOnlyPinned);
  const selectedTags = getSelectedLibraryFilterTags();
  const q = (ui.libQuery || '').trim().toLowerCase();

  return allItems.filter(it => {
    const cats = getItemCategories(it);
    if (catFilter !== 'all' && !cats.includes(catFilter)) return false;

    const mKind = it.mediaType || parseLibraryMediaUrl(it.url).kind;
    if (typeFilter !== 'all' && mKind !== typeFilter) return false;
    if (onlyStar && !it.pinned) return false;

    const itemTags = Array.isArray(it.tags) ? it.tags.map(t => String(t || '').trim()) : [];
    if (selectedTags.length > 0 && !selectedTags.every(st => itemTags.includes(st))) {
      return false;
    }

    if (q) {
      const tagStr = itemTags.join(' ');
      const catLabels = cats.map(cid => getCategoryMeta(cid).label).join(' ');
      const hay = `${it.title || ''} ${it.summary || ''} ${it.point || ''} ${tagStr} ${catLabels} ${it.author || ''}`.toLowerCase();
      const words = q.split(/[\s　]+/).filter(Boolean);
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  }).sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
  });
}

function addLibraryItemToTodayExercise(item) {
  if (!item) return;
  if (ui.tab === 'createExercise' && typeof syncExerciseFormToState === 'function') {
    syncExerciseFormToState();
  }
  const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
  const catMeta = getCategoryMeta(getItemCategories(item)[0]);
  const icon = catMeta.label.split(' ')[0] || '🎵';
  const nextItem = {
    id: genId('exi'),
    menuId: '',
    name: `${icon} ${item.title}`,
    point: item.point || item.summary || ''
  };
  if (ui.exDraft && ui.exDraft.date === today && Array.isArray(ui.exDraft.items)) {
    ui.exDraft.items = [...ui.exDraft.items, nextItem];
  } else {
    const savedEx = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
    const savedItems = (savedEx && Array.isArray(savedEx.items)) ? savedEx.items.map(x => ({ ...x })) : [];
    ui.exDraft = { date: today, items: [...savedItems, nextItem] };
  }

  const wasInCreateExercise = ui.tab === 'createExercise';
  ui.tab = 'createExercise';
  ui.createExerciseSubTab = 'edit';
  renderView();
  const dateLabel = today === getTodayISO() ? '今日' : formatJPDate(today);
  showToast(
    wasInCreateExercise
      ? `✅「${item.title}」を${dateLabel}の発声メニューへ追加しました！`
      : `🤸「${item.title}」を${dateLabel}の発声メニュー案へ追加しました！`,
    'success'
  );
}

function openLibraryDetailModal(itemId) {
  const it = (db.voiceLibrary || []).find(x => x.id === itemId);
  if (!it) return;
  const canManage = canEditExercise();
  const cats = getItemCategories(it);
  const tags = Array.isArray(it.tags) ? it.tags : [];
  const selectedTags = getSelectedLibraryFilterTags();
  const addedTitleSet = new Set(getActiveExerciseItemsForLibrary().map(x => String(x.name || '').trim()));
  const catMeta0 = getCategoryMeta(cats[0]);
  const expectedExName = `${catMeta0.label.split(' ')[0] || '🎵'} ${it.title}`;
  const alreadyAdded = addedTitleSet.has(expectedExName) || addedTitleSet.has(String(it.title || '').trim());

  const buildModalHTML = () => {
    const catLabels = cats.map(cid => getCategoryMeta(cid).label).join(' ・ ');
    const metaLine = [
      catLabels,
      it.defaultMin ? `⏱ 約${it.defaultMin}分` : ''
    ].filter(Boolean).join(' ・ ');

    return `
      <div class="space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${it.pinned ? '<span class="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">★ 定番</span>' : ''}
              ${metaLine ? `<span class="text-[11px] font-bold text-slate-500">${esc(metaLine)}</span>` : ''}
            </div>
            <h2 class="text-base font-extrabold text-slate-900 leading-snug break-words">${esc(it.title)}</h2>
            <p class="text-[11px] text-slate-400">登録：${esc(it.author || '発声担当')}${it.updatedAt ? ` ・ ${formatShortDate(it.updatedAt)}` : ''}</p>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${renderLibraryMediaBoxHTML(it)}

        ${it.summary ? `
          <div class="space-y-1">
            <p class="text-[11px] font-extrabold text-slate-700">📝 やり方・内容メモ</p>
            <p class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(it.summary)}</p>
          </div>
        ` : ''}

        ${it.point ? `
          <div class="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 leading-relaxed whitespace-pre-wrap break-words">
            <strong>💡 練習ポイント・効果：</strong>${esc(it.point)}
          </div>
        ` : ''}

        ${tags.length ? `
          <div class="space-y-1">
            <p class="text-[10px] font-extrabold text-slate-500">タグ（タップで絞り込み）</p>
            <div class="flex flex-wrap gap-1">
              ${tags.map(tg => {
                const activeTag = selectedTags.includes(tg);
                return `<button type="button" data-lib-modal-tag="${esc(tg)}" class="px-2 py-0.5 rounded-md border text-[10px] font-bold transition ${activeTag ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 border-slate-200'}">#${esc(tg)}</button>`;
              }).join('')}
            </div>
          </div>
        ` : ''}

        ${canManage ? `
          <div class="pt-3 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
            <button type="button" id="lib-modal-edit-btn"
              class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
              ✏️ 編集
            </button>
            <button type="button" id="lib-modal-to-ex-btn"
              class="px-3.5 py-2 rounded-xl text-xs font-extrabold shadow-sm transition ${alreadyAdded ? 'bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
              ${alreadyAdded ? '✅ 追加済（もう1枠追加）' : '＋ 今日の発声に追加'}
            </button>
          </div>
        ` : ''}
      </div>
    `;
  };

  const bindModalBody = body => {
    body.querySelectorAll('[data-close-modal="1"]').forEach(btn => btn.addEventListener('click', () => {
      ui.playingLibId = '';
      closeModal();
    }));
    body.querySelectorAll('.lib-play-btn').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.libPlay;
      ui.playingLibId = ui.playingLibId === id ? '' : id;
      body.innerHTML = buildModalHTML();
      bindModalBody(body);
    }));
    body.querySelectorAll('[data-lib-modal-tag]').forEach(btn => btn.addEventListener('click', () => {
      ui.playingLibId = '';
      syncEmbeddedExerciseBeforeRender();
      toggleLibraryFilterTag(btn.dataset.libModalTag || '');
      closeModal();
      renderView();
    }));
    body.querySelector('#lib-modal-edit-btn')?.addEventListener('click', () => {
      ui.playingLibId = '';
      syncEmbeddedExerciseBeforeRender();
      openLibraryFormModal(it);
    });
    body.querySelector('#lib-modal-to-ex-btn')?.addEventListener('click', () => {
      ui.playingLibId = '';
      closeModal();
      addLibraryItemToTodayExercise(it);
    });
  };

  ui.playingLibId = '';
  openModal(buildModalHTML(), bindModalBody);
}

function renderLibraryResultsSectionHTML(isEmbedded = false) {
  const allItems = Array.isArray(db.voiceLibrary) ? db.voiceLibrary : [];
  const canManage = canEditExercise();
  const catFilter = ui.libCategory || 'all';
  const typeFilter = ui.libMediaType || 'all';
  const onlyStar = Boolean(ui.libOnlyPinned);
  const selectedTags = getSelectedLibraryFilterTags();
  const q = (ui.libQuery || '').trim().toLowerCase();
  const filtered = filterAndSortLibraryItems(allItems);
  const addedTitleSet = new Set(getActiveExerciseItemsForLibrary().map(it => String(it.name || '').trim()));
  const gridCls = isEmbedded ? 'space-y-2' : 'grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start';

  return `
    <!-- 検索結果件数 -->
    <div class="flex items-center justify-between px-1 flex-wrap gap-1.5">
      <p class="text-[11px] font-bold text-slate-500">
        ${filtered.length}件${filtered.length !== allItems.length ? ` / 全${allItems.length}件` : ''}
      </p>
      ${(catFilter !== 'all' || typeFilter !== 'all' || onlyStar || selectedTags.length > 0 || q) ? `
        <button type="button" id="lib-reset-filters" class="text-[11px] font-extrabold text-indigo-600 underline">条件をリセット</button>
      ` : ''}
    </div>

    <!-- 資料カード一覧（最小情報・タップで詳細モーダル） -->
    <div class="${gridCls}">
      ${filtered.length ? filtered.map(it => {
        const cats = getItemCategories(it);
        const tags = Array.isArray(it.tags) ? it.tags : [];
        const catMeta0 = getCategoryMeta(cats[0]);
        const expectedExName = `${catMeta0.label.split(' ')[0] || '🎵'} ${it.title}`;
        const alreadyAdded = addedTitleSet.has(expectedExName) || addedTitleSet.has(String(it.title || '').trim());
        const mediaLabel = it.url ? parseLibraryMediaUrl(it.url).label : '';
        const metaParts = [
          cats.map(cid => getCategoryMeta(cid).label).join(' / '),
          it.defaultMin ? `約${it.defaultMin}分` : '',
          mediaLabel
        ].filter(Boolean).join(' ・ ');
        const previewText = String(it.summary || it.point || '').trim();
        const shownTags = tags.slice(0, 2);
        const extraTagCount = Math.max(0, tags.length - shownTags.length);

        return `
          <article data-lib-detail="${esc(it.id)}"
            class="lib-card cursor-pointer p-3.5 rounded-2xl bg-white border ${it.pinned ? 'border-amber-300' : 'border-slate-200'} hover:border-indigo-300 shadow-sm transition space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <h3 class="text-sm font-extrabold text-slate-900 leading-snug break-words">
                ${it.pinned ? '<span class="text-amber-600 mr-1" title="定番">★</span>' : ''}${esc(it.title)}
              </h3>
              <span class="text-xs font-extrabold text-slate-400 shrink-0">›</span>
            </div>

            ${metaParts ? `<p class="text-[11px] font-bold text-slate-500 truncate">${esc(metaParts)}</p>` : ''}

            ${previewText ? `<p class="text-xs text-slate-600 line-clamp-2 leading-relaxed">${esc(previewText)}</p>` : ''}

            ${(shownTags.length || (isEmbedded && canManage)) ? `
              <div class="pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
                <div class="flex items-center gap-1 flex-wrap min-w-0">
                  ${shownTags.map(tg => `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">#${esc(tg)}</span>`).join('')}
                  ${extraTagCount > 0 ? `<span class="text-[10px] font-bold text-slate-400">+${extraTagCount}</span>` : ''}
                </div>
                ${(isEmbedded && canManage) ? `
                  <button type="button" data-lib-to-ex="${esc(it.id)}"
                    class="lib-to-ex-btn shrink-0 px-2.5 py-1 rounded-xl border text-[10px] font-extrabold transition ${alreadyAdded ? 'bg-indigo-50 border-indigo-200 text-indigo-800' : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'}">
                    ${alreadyAdded ? '✅ 追加済' : '＋ 追加'}
                  </button>
                ` : ''}
              </div>
            ` : ''}
          </article>
        `;
      }).join('') : `
        <div class="${!isEmbedded ? 'md:col-span-2 ' : ''}p-7 rounded-3xl bg-white border border-slate-200 text-center space-y-1.5">
          <p class="text-xs font-extrabold text-slate-700">${allItems.length ? '条件に一致する動画・資料がありません' : 'まだ参考動画・資料が登録されていません'}</p>
          <p class="text-[11px] text-slate-500">
            ${allItems.length
              ? 'キーワードや絞り込み条件を変えて探してみてください'
              : (canManage ? '右上の「＋ 資料を登録」からYouTube動画や練習ノウハウを追加できます' : '顧問・指導スタッフ・発声担当が資料を登録するとここに並びます')}
          </p>
        </div>
      `}
    </div>
  `;
}

function renderLibraryView(options = {}) {
  const isEmbedded = Boolean(options && options.embedded);
  const allItems = Array.isArray(db.voiceLibrary) ? db.voiceLibrary : [];
  const canManage = canEditExercise();
  const catFilter = ui.libCategory || 'all';
  const typeFilter = ui.libMediaType || 'all';
  const onlyStar = Boolean(ui.libOnlyPinned);
  const selectedTags = getSelectedLibraryFilterTags();
  const paletteOpen = Boolean(ui.libTagPaletteOpen);

  const tagCounts = new Map();
  allItems.forEach(it => {
    (Array.isArray(it.tags) ? it.tags : []).forEach(t => {
      const clean = String(t || '').trim();
      if (clean) tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
    });
  });

  const countByCat = {};
  allItems.forEach(it => {
    const cats = getItemCategories(it);
    cats.forEach(cid => { countByCat[cid] = (countByCat[cid] || 0) + 1; });
  });

  const advChips = [];
  if (typeFilter !== 'all') {
    const tl = LIBRARY_MEDIA_TYPES.find(x => x.id === typeFilter)?.label || typeFilter;
    advChips.push(tl);
  }
  if (onlyStar) advChips.push('★定番のみ');
  selectedTags.forEach(t => advChips.push(`#${t}`));
  const advCount = advChips.length;

  return `
    <div class="space-y-3 animate-fade">
      <!-- ヘッダー ＆ 検索・フィルター統合カード -->
      <section class="bg-white rounded-3xl border border-slate-200 p-3.5 md:p-4 space-y-2.5 shadow-sm">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-extrabold text-slate-900">📚 発声・参考資料ライブラリ</h2>
            <span class="text-xs font-bold text-slate-400">${allItems.length}件</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${(!isEmbedded && canManage) ? `
              <button type="button" data-jump-tab="createExercise" class="jump-tab-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
                🤸 発声作成へ
              </button>
            ` : ''}
            ${(!isEmbedded && isAdvisor()) ? `
              <button type="button" id="lib-open-gemini-cfg" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
                🤖 AI設定
              </button>
            ` : ''}
            ${canManage ? `
              <button type="button" id="lib-add-btn" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition">
                ＋ 資料を登録
              </button>
            ` : ''}
          </div>
        </div>

        <div class="flex items-center gap-2">
          <div class="relative flex-1 min-w-0">
            <input id="lib-search-in" type="text" value="${esc(ui.libQuery || '')}"
              placeholder="🔍 タイトル・内容・タグで検索..."
              class="w-full pl-3.5 pr-9 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500">
            <button type="button" id="lib-clear-q" class="${ui.libQuery ? '' : 'hidden '}absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200 text-slate-600 text-xs font-bold">×</button>
          </div>
          <button type="button" id="lib-toggle-tag-palette"
            class="px-3 py-2 rounded-xl border text-[11px] font-extrabold shrink-0 transition ${advCount > 0 ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : (paletteOpen ? 'bg-slate-800 text-white border-slate-800' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200')}">
            絞り込み${advCount > 0 ? ` (${advCount})` : ''} ${paletteOpen ? '▲' : '▼'}
          </button>
        </div>

        <!-- カテゴリフィルター（横スクロール・単一トーン） -->
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button type="button" data-lib-cat="all"
            class="lib-cat-btn shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${catFilter === 'all' ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'}">
            すべて (${allItems.length})
          </button>
          ${LIBRARY_CATEGORIES.map(c => {
            const cnt = countByCat[c.id] || 0;
            const active = catFilter === c.id;
            return `
              <button type="button" data-lib-cat="${c.id}"
                class="lib-cat-btn shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${active ? 'bg-navy-900 text-white border-navy-900' : `bg-white hover:bg-slate-50 text-slate-600 border-slate-200 ${cnt === 0 ? 'opacity-50' : ''}`}">
                ${esc(c.label)}${cnt ? ` (${cnt})` : ''}
              </button>
            `;
          }).join('')}
        </div>

        <!-- 折りたたみ中の適用フィルター表示バー -->
        ${(!paletteOpen && advCount > 0) ? `
          <div class="flex items-center justify-between gap-2 flex-wrap px-2.5 py-1.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
            <div class="flex items-center gap-1 flex-wrap text-[10px] font-extrabold text-indigo-900">
              <span>適用中:</span>
              ${advChips.map(c => `<span class="px-2 py-0.5 rounded-full bg-white border border-indigo-200">${esc(c)}</span>`).join('')}
            </div>
            <button type="button" id="lib-clear-tags-btn" class="text-[10px] font-extrabold text-rose-600 hover:underline shrink-0">解除</button>
          </div>
        ` : ''}

        <!-- 詳細絞り込みドロワー（種別・定番・3軸タグパレット） -->
        ${paletteOpen ? `
          <div id="lib-tag-palette-box" class="pt-2.5 border-t border-slate-100 space-y-2.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-1 flex-wrap">
                <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">種別:</span>
                ${LIBRARY_MEDIA_TYPES.map(mt => `
                  <button type="button" data-lib-type="${mt.id}"
                    class="lib-type-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${typeFilter === mt.id ? 'bg-navy-900 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}">
                    ${mt.label}
                  </button>
                `).join('')}
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" id="lib-star-toggle"
                  class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold border ${onlyStar ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-600 border-slate-200'}">
                  ★ 定番のみ
                </button>
                ${advCount > 0 ? `<button type="button" id="lib-clear-tags-btn" class="px-2 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">リセット</button>` : ''}
              </div>
            </div>

            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <p class="text-[10px] font-extrabold text-slate-600">目的・対象タグ（複数選択でAND検索）</p>
              ${LIBRARY_TAG_GROUPS.map(grp => `
                <div class="space-y-1">
                  <p class="text-[10px] font-bold text-slate-500">${esc(grp.label)}</p>
                  <div class="flex flex-wrap gap-1">
                    ${grp.tags.map(tg => {
                      const cnt = tagCounts.get(tg) || 0;
                      const active = selectedTags.includes(tg);
                      return `
                        <button type="button" data-lib-tag="${esc(tg)}"
                          class="lib-filter-tag-chip px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${active ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : `bg-white hover:bg-indigo-50 text-slate-700 border-slate-200 ${cnt === 0 ? 'opacity-50' : ''}`}">
                          #${esc(tg)}${cnt ? ` (${cnt})` : ''}
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </section>

      <div id="lib-results-wrap" data-lib-embedded="${isEmbedded ? '1' : '0'}" class="space-y-2.5">
        ${renderLibraryResultsSectionHTML(isEmbedded)}
      </div>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 4. 参考動画・資料 登録／編集モーダル（顧問・発声担当用）
// ----------------------------------------------------------------------------

function openLibraryFormModal(existingItem) {
  const isEdit = Boolean(existingItem);
  let selectedCats = isEdit
    ? [...getItemCategories(existingItem)]
    : ['voice'];
  const paletteSet = new Set(getAllPaletteTagNames());
  const initTags = Array.isArray(existingItem?.tags) ? existingItem.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
  let selectedPaletteTags = initTags.filter(t => paletteSet.has(t));
  const initFreeTags = initTags.filter(t => !paletteSet.has(t));
  let confirmDeleteStep = false;

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">${isEdit ? '✏️ 参考動画・資料を編集' : '📚 参考動画・資料を登録する'}</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <form id="lib-modal-form" class="space-y-3">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">動画・資料URL（YouTube / Googleドライブ / Web・任意）</label>
          <input id="lf-url" type="url" value="${esc(existingItem?.url || '')}"
            placeholder="https://youtu.be/... または https://drive.google.com/..."
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <p class="text-[10px] text-slate-400 mt-0.5">※YouTubeやGoogleドライブのURLならアプリ内でそのまま再生できます。URLを貼って下のGemini AIボタンを押すとタイトル・説明・タグも自動提案します！</p>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">タイトル *</label>
          <input id="lf-title" type="text" required maxlength="80" value="${esc(existingItem?.title || '')}"
            placeholder="例：移動ドで純正律ハーモニーを聴く練習 / 体幹プランク基礎"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>

        <!-- ✨ Gemini AI 自動説明補完＆自動タグ付けバー -->
        <div class="p-3 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50 to-emerald-50 border border-indigo-200 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="min-w-0">
              <p class="text-[11px] font-extrabold text-indigo-950">🤖 Gemini AI アシスト（説明の補修・補完 ＆ 自動タグ付け）</p>
              <p class="text-[10px] text-slate-600">URL・タイトル・断片的なメモから、高校生にわかりやすい手順説明・意識ポイント・最適タグを自動生成します</p>
            </div>
            <button type="button" id="lf-ai-assist-btn"
              class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm shrink-0 transition">
              ✨ AIで説明補完＆自動タグ付け
            </button>
          </div>
          <div id="lf-ai-status" class="hidden text-[11px] font-bold"></div>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">カテゴリ仕分け（複数選択OK）*</label>
          <div id="lf-cat-wrap" class="flex flex-wrap gap-1.5"></div>
        </div>

        <!-- 3軸体系タグパレット ＋ 自由タグ -->
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label class="text-[11px] font-extrabold text-slate-800">🏷️ タグ付け（タップで複数選択OK ＋ 自由タグ追加）</label>
            <span id="lf-tag-count-badge" class="text-[10px] font-extrabold text-indigo-700"></span>
          </div>
          <div id="lf-tag-palette-wrap" class="space-y-2"></div>
          <div class="grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-2 pt-1 border-t border-slate-200/80">
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-1">目安時間（分・任意）</label>
              <input id="lf-min" type="number" min="1" max="120" value="${esc(existingItem?.defaultMin || '')}"
                placeholder="例：5"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-600 mb-1">追加の自由タグ（スペース・カンマ区切り）</label>
              <input id="lf-tags" type="text" value="${esc(initFreeTags.join(' '))}"
                placeholder="例：リップロール ハミング 課題曲G1"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
            </div>
          </div>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">やり方・内容メモ</label>
          <textarea id="lf-summary" rows="3" placeholder="どんな動画・資料か、練習の手順などをメモ（ラフな箇条書きを書いてAIボタンで清書もOK！）"
            class="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(existingItem?.summary || '')}</textarea>
        </div>

        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">💡 狙い・意識するポイント（今日の発声作成にもそのまま引用されます）</label>
          <input id="lf-point" type="text" value="${esc(existingItem?.point || '')}"
            placeholder="例：肩を上げず肋骨の横を広げる / 3度の響きをよく聴く"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
        </div>

        <label class="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-extrabold text-amber-950 cursor-pointer">
          <input id="lf-pinned" type="checkbox" ${existingItem?.pinned ? 'checked' : ''}>
          <span>⭐ 定番・おすすめとして上部に固定表示する</span>
        </label>

        <div class="flex items-center gap-2 pt-1">
          ${isEdit ? `
            <button type="button" id="lf-del-btn" class="px-3 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-extrabold shrink-0">削除</button>
          ` : ''}
          <button type="submit" id="lf-save-btn" class="flex-1 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md">
            ${isEdit ? '✅ 変更を保存する' : '📚 ライブラリへ登録する'}
          </button>
        </div>
      </form>
    </div>
  `, root => {
    const catWrap = root.querySelector('#lf-cat-wrap');
    const tagPaletteWrap = root.querySelector('#lf-tag-palette-wrap');
    const tagCountBadge = root.querySelector('#lf-tag-count-badge');
    const freeTagsIn = root.querySelector('#lf-tags');

    const parseFreeTagsInput = () => {
      const raw = freeTagsIn?.value.trim() || '';
      if (!raw) return [];
      return [...new Set(raw.split(/[\s,、#＃]+/).map(t => t.trim()).filter(Boolean))];
    };

    const getCombinedFormTags = () => {
      return [...new Set([...selectedPaletteTags, ...parseFreeTagsInput()])].slice(0, 14);
    };

    const updateTagCountBadge = () => {
      if (!tagCountBadge) return;
      const total = getCombinedFormTags().length;
      tagCountBadge.textContent = total ? `選択中：${total}個` : '未選択';
    };

    const drawCats = () => {
      catWrap.innerHTML = LIBRARY_CATEGORIES.map(c => {
        const picked = selectedCats.includes(c.id);
        return `
          <button type="button" data-lf-cat="${c.id}"
            class="lf-cat-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${picked ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white text-slate-600 border-slate-200'}">
            ${picked ? '✓ ' : ''}${esc(c.label)}
          </button>
        `;
      }).join('');
      catWrap.querySelectorAll('.lf-cat-chip').forEach(btn => btn.addEventListener('click', () => {
        const cid = btn.dataset.lfCat;
        if (selectedCats.includes(cid)) {
          if (selectedCats.length > 1) selectedCats = selectedCats.filter(x => x !== cid);
        } else {
          selectedCats.push(cid);
        }
        drawCats();
      }));
    };

    const drawPaletteTags = () => {
      if (!tagPaletteWrap) return;
      tagPaletteWrap.innerHTML = LIBRARY_TAG_GROUPS.map(grp => `
        <div class="space-y-1">
          <p class="text-[10px] font-extrabold text-slate-500">${esc(grp.label)}</p>
          <div class="flex flex-wrap gap-1">
            ${grp.tags.map(tg => {
              const on = selectedPaletteTags.includes(tg);
              return `
                <button type="button" data-lf-ptag="${esc(tg)}"
                  class="lf-ptag-chip px-2 py-0.5 rounded-lg border text-[10px] font-extrabold transition ${on ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50 text-slate-700 border-slate-200'}">
                  ${on ? '✓ ' : '#'} ${esc(tg)}
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `).join('');
      tagPaletteWrap.querySelectorAll('.lf-ptag-chip').forEach(btn => btn.addEventListener('click', () => {
        const tg = btn.dataset.lfPtag || '';
        if (!tg) return;
        if (selectedPaletteTags.includes(tg)) {
          selectedPaletteTags = selectedPaletteTags.filter(x => x !== tg);
        } else {
          selectedPaletteTags.push(tg);
        }
        drawPaletteTags();
        updateTagCountBadge();
      }));
      updateTagCountBadge();
    };

    drawCats();
    drawPaletteTags();
    freeTagsIn?.addEventListener('input', updateTagCountBadge);

    // ✨ Gemini AI アシスト実行
    const aiBtn = root.querySelector('#lf-ai-assist-btn');
    const aiStatus = root.querySelector('#lf-ai-status');
    const setAiStatus = (html, tone = 'info') => {
      if (!aiStatus) return;
      const clsMap = {
        info: 'text-indigo-800',
        success: 'text-emerald-800',
        warn: 'text-amber-900',
        error: 'text-rose-700'
      };
      aiStatus.className = `text-[11px] font-bold leading-relaxed ${clsMap[tone] || clsMap.info}`;
      aiStatus.innerHTML = html;
      aiStatus.classList.remove('hidden');
      aiStatus.querySelector('#lf-open-gemini-modal-link')?.addEventListener('click', () => {
        if (typeof openGeminiSettingModal === 'function') openGeminiSettingModal();
      });
    };

    aiBtn?.addEventListener('click', async () => {
      if (!sb) return;
      const titleEl = root.querySelector('#lf-title');
      const urlEl = root.querySelector('#lf-url');
      const summaryEl = root.querySelector('#lf-summary');
      const pointEl = root.querySelector('#lf-point');
      const minEl = root.querySelector('#lf-min');

      const curTitle = titleEl?.value.trim() || '';
      const curUrl = urlEl?.value.trim() || '';
      const curSummary = summaryEl?.value.trim() || '';
      const curPoint = pointEl?.value.trim() || '';

      const combinedInput = `${curTitle}${curUrl}${curSummary}${curPoint}`.trim();
      if (!combinedInput || combinedInput.length < 2) {
        showToast('先に「動画・資料URL」「タイトル」「ラフなメモ」のいずれかを2文字以上入力してください', 'warn');
        setAiStatus('⚠️ URL・タイトル・簡単なメモのいずれかを入力してからボタンを押してください。', 'warn');
        return;
      }

      aiBtn.disabled = true;
      aiBtn.textContent = '🤖 Gemini解析中...';
      setAiStatus('⏳ Gemini AIがリンク先情報・内容を分析して説明文と最適タグを生成しています...', 'info');

      try {
        const aiRes = await invokeGeminiAssist({
          title: curTitle,
          url: curUrl,
          summary: curSummary,
          point: curPoint,
          tags: getCombinedFormTags(),
          paletteTags: getAllPaletteTagNames()
        }, { cooldownMs: 5000, minInputLength: 2, inputText: combinedInput, allowManualFallback: true });

        if (!aiRes.ok) {
          if (aiRes.code === 'NO_API_KEY') {
            const advisorLink = isAdvisor()
              ? ' <button type="button" id="lf-open-gemini-modal-link" class="underline font-extrabold text-indigo-700">👉 ここからGemini APIキーを設定する</button>'
              : '（顧問の先生に「🤖 Gemini AI 設定」からAPIキーの登録をお願いしてください）';
            setAiStatus(`🔑 Gemini APIキーがまだ設定されていません。${advisorLink}`, 'warn');
            showToast('Gemini APIキーが未設定です（手動で入力・保存できます）', 'warn');
            return;
          }
          const msg = aiRes.error || 'AI補完を一時的に利用できませんでした。そのまま手動で入力・保存できます。';
          setAiStatus(`⚠️ ${esc(msg)}`, 'warn');
          showToast(msg, 'warn');
          return;
        }
        const data = aiRes.data;

        const res = data.result || {};
        if (titleEl && !curTitle && res.suggestedTitle) {
          titleEl.value = String(res.suggestedTitle).slice(0, 80);
        }
        if (Array.isArray(res.categories) && res.categories.length) {
          const validCatIds = LIBRARY_CATEGORIES.map(c => c.id);
          const pickedCats = res.categories.filter(c => validCatIds.includes(c));
          if (pickedCats.length) {
            selectedCats = pickedCats;
            drawCats();
          }
        }
        if (Array.isArray(res.tags) && res.tags.length) {
          const mergedTags = [...new Set([...getCombinedFormTags(), ...res.tags.map(t => String(t || '').trim()).filter(Boolean)])].slice(0, 12);
          selectedPaletteTags = mergedTags.filter(t => paletteSet.has(t));
          const nextFree = mergedTags.filter(t => !paletteSet.has(t));
          if (freeTagsIn) freeTagsIn.value = nextFree.join(' ');
          drawPaletteTags();
        }
        if (minEl && !minEl.value && Number(res.defaultMin) > 0) {
          minEl.value = String(res.defaultMin);
        }
        if (summaryEl && res.summary) {
          summaryEl.value = String(res.summary);
        }
        if (pointEl && res.point) {
          pointEl.value = String(res.point);
        }

        const metaHint = data.fetchedTitle ? `（参照：${esc(String(data.fetchedTitle).slice(0, 36))}）` : '';
        setAiStatus(`✅ AIが説明文・ポイント・タグを自動補完しました！${metaHint} 内容を確認して保存してください。`, 'success');
        showToast('✨ Gemini AIで説明とタグを自動補完しました！', 'success');
      } catch (err) {
        const msg = formatGeminiClientError(err, true);
        setAiStatus(`⚠️ ${esc(msg)}`, 'warn');
        showToast(msg, 'warn');
      } finally {
        aiBtn.disabled = false;
        aiBtn.textContent = '✨ AIで説明補完＆自動タグ付け';
      }
    });

    // 削除ボタン（confirm()不使用の2段階確認）
    const delBtn = root.querySelector('#lf-del-btn');
    if (delBtn && isEdit) {
      delBtn.addEventListener('click', async () => {
        if (!confirmDeleteStep) {
          confirmDeleteStep = true;
          delBtn.textContent = '本当に削除？';
          delBtn.className = 'px-3 py-2.5 rounded-2xl bg-rose-600 text-white text-xs font-extrabold shrink-0';
          return;
        }
        delBtn.disabled = true;
        try {
          if (typeof mutateVoiceLibraryInSupabase === 'function') {
            await mutateVoiceLibraryInSupabase(list => list.filter(x => x.id !== existingItem.id));
          } else {
            const nextList = (db.voiceLibrary || []).filter(x => x.id !== existingItem.id);
            await saveVoiceLibraryToSupabase(nextList);
          }
          closeModal();
          renderView();
          showToast('資料を削除しました', 'info');
        } catch (err) {
          delBtn.disabled = false;
          showToast(`削除エラー: ${err.message || err}`, 'error');
        }
      });
    }

    // 保存処理
    root.querySelector('#lib-modal-form').addEventListener('submit', async e => {
      e.preventDefault();
      const title = root.querySelector('#lf-title').value.trim();
      if (!title) return;
      const rawUrl = root.querySelector('#lf-url').value.trim();
      if (rawUrl && !safeHttpUrl(rawUrl)) {
        showToast('URLは https:// または http:// で始まる形式で入力してください', 'warn');
        return;
      }
      const url = safeHttpUrl(rawUrl);
      const mediaInfo = parseLibraryMediaUrl(url);
      const tags = getCombinedFormTags();
      const minVal = parseInt(root.querySelector('#lf-min').value || '', 10);
      const nowIso = new Date().toISOString();

      const item = {
        id: isEdit ? existingItem.id : genId('lib'),
        title,
        categories: [...selectedCats],
        url,
        mediaType: mediaInfo.kind,
        defaultMin: Number.isFinite(minVal) && minVal > 0 ? minVal : null,
        tags,
        summary: root.querySelector('#lf-summary').value.trim(),
        point: root.querySelector('#lf-point').value.trim(),
        pinned: Boolean(root.querySelector('#lf-pinned').checked),
        author: isEdit ? (existingItem.author || profile?.nickname || '発声担当') : (profile?.nickname || '発声担当'),
        createdAt: isEdit ? (existingItem.createdAt || nowIso) : nowIso,
        updatedAt: nowIso
      };

      const saveBtn = root.querySelector('#lf-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }

      try {
        if (typeof mutateVoiceLibraryInSupabase === 'function') {
          await mutateVoiceLibraryInSupabase(cur => {
            if (isEdit && cur.some(x => x.id === item.id)) {
              return cur.map(x => x.id === item.id ? item : x);
            }
            return [item, ...cur];
          });
        } else {
          const cur = Array.isArray(db.voiceLibrary) ? [...db.voiceLibrary] : [];
          const nextList = isEdit ? cur.map(x => x.id === item.id ? item : x) : [item, ...cur];
          await saveVoiceLibraryToSupabase(nextList);
        }
        closeModal();
        renderView();
        showToast(isEdit ? `✅「${title}」を更新しました` : `📚「${title}」をライブラリへ登録しました！`, 'success');
      } catch (err) {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = isEdit ? '✅ 変更を保存する' : '📚 ライブラリへ登録する'; }
        showToast(`保存エラー: ${err.message || err}（発声担当はSQLポリシー適用が必要です）`, 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 5. イベントバインド
// ----------------------------------------------------------------------------

function syncEmbeddedExerciseBeforeRender() {
  if (ui.tab === 'createExercise' && typeof syncExerciseFormToState === 'function') {
    syncExerciseFormToState();
  }
}

function bindLibraryResultsEvents(scopeRoot) {
  if (!scopeRoot) return;

  scopeRoot.querySelector('#lib-reset-filters')?.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libCategory = 'all';
    ui.libMediaType = 'all';
    ui.libOnlyPinned = false;
    ui.libSelectedTags = [];
    ui.libQuery = '';
    renderView();
  });

  scopeRoot.querySelectorAll('.lib-tag-btn').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    toggleLibraryFilterTag(b.dataset.libTag || '');
    renderView();
  }));

  const isEmbedded = scopeRoot.dataset?.libEmbedded === '1';

  scopeRoot.querySelectorAll('.lib-play-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.libPlay;
    ui.playingLibId = ui.playingLibId === id ? '' : id;
    scopeRoot.innerHTML = renderLibraryResultsSectionHTML(isEmbedded);
    bindLibraryResultsEvents(scopeRoot);
  }));

  scopeRoot.querySelectorAll('.lib-edit-btn').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    const item = (db.voiceLibrary || []).find(x => x.id === b.dataset.libEdit);
    if (item) openLibraryFormModal(item);
  }));

  scopeRoot.querySelectorAll('[data-lib-detail]').forEach(card => card.addEventListener('click', e => {
    if (e.target.closest('button, a')) return;
    openLibraryDetailModal(card.dataset.libDetail);
  }));

  // ライブラリの資料をそのまま「今日の発声を作る」ドラフトに1枠として引用追加
  scopeRoot.querySelectorAll('.lib-to-ex-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const item = (db.voiceLibrary || []).find(x => x.id === b.dataset.libToEx);
    addLibraryItemToTodayExercise(item);
  }));
}

function bindLibraryEvents() {
  document.getElementById('lib-add-btn')?.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    openLibraryFormModal(null);
  });

  document.getElementById('lib-open-gemini-cfg')?.addEventListener('click', () => {
    if (typeof openGeminiSettingModal === 'function') openGeminiSettingModal();
  });

  const libSearchIn = document.getElementById('lib-search-in');
  const clearQBtn = document.getElementById('lib-clear-q');
  const resultsWrap = document.getElementById('lib-results-wrap');

  const isEmbeddedWrap = resultsWrap?.dataset?.libEmbedded === '1';

  if (resultsWrap) {
    bindLibraryResultsEvents(resultsWrap);
  }

  if (libSearchIn && resultsWrap) {
    let isComposing = false;
    const updateResultsOnly = nextVal => {
      if (ui.libQuery === nextVal) return;
      ui.libQuery = nextVal;
      clearQBtn?.classList.toggle('hidden', !nextVal);
      resultsWrap.innerHTML = renderLibraryResultsSectionHTML(isEmbeddedWrap);
      bindLibraryResultsEvents(resultsWrap);
    };
    libSearchIn.addEventListener('compositionstart', () => {
      isComposing = true;
    });
    libSearchIn.addEventListener('compositionend', e => {
      isComposing = false;
      updateResultsOnly(e.target.value);
    });
    libSearchIn.addEventListener('input', e => {
      if (isComposing || e.isComposing) return;
      updateResultsOnly(e.target.value);
    });
  }

  clearQBtn?.addEventListener('click', () => {
    ui.libQuery = '';
    if (libSearchIn) {
      libSearchIn.value = '';
      libSearchIn.focus();
    }
    clearQBtn.classList.add('hidden');
    if (resultsWrap) {
      resultsWrap.innerHTML = renderLibraryResultsSectionHTML(isEmbeddedWrap);
      bindLibraryResultsEvents(resultsWrap);
    }
  });

  document.querySelectorAll('.lib-cat-btn').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libCategory = b.dataset.libCat;
    renderView();
  }));

  document.querySelectorAll('.lib-type-btn').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libMediaType = b.dataset.libType;
    renderView();
  }));

  document.getElementById('lib-star-toggle')?.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libOnlyPinned = !ui.libOnlyPinned;
    renderView();
  });

  document.getElementById('lib-toggle-tag-palette')?.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libTagPaletteOpen = !ui.libTagPaletteOpen;
    renderView();
  });

  document.getElementById('lib-clear-tags-btn')?.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libMediaType = 'all';
    ui.libOnlyPinned = false;
    ui.libSelectedTags = [];
    renderView();
  });

  // 上部タグパレット・選択中タグバー・よく使うタグのトグル（カード内タグは bindLibraryResultsEvents で処理）
  document.querySelectorAll('.lib-filter-tag-chip').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    toggleLibraryFilterTag(b.dataset.libTag || '');
    renderView();
  }));
}

// ----------------------------------------------------------------------------
// 6. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.library = {
  title: '📚 発声・参考資料ライブラリ',
  render: () => renderLibraryView({ embedded: false }),
  bind: bindLibraryEvents
};
// ============================================================================
// End of js/library.js

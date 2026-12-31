/** ChoirLog Voice & Reference Library Module */
// ============================================================================
// ChoirLog 機能モジュール⑤：発声・参考資料ライブラリ（動画・資料データベース）[v19]
// ============================================================================
// 配置先：js/library.js
// ・閲覧／検索／動画再生／タグ絞り込み：全員が利用可能
// ・登録／仕分け／編集／削除／ローカル自動補完：顧問・ボイストレーナー・伴奏者・発声担当・学指揮（canEditExercise()）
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
  const parsed = typeof parseChoirMediaUrl === 'function' ? parseChoirMediaUrl(rawUrl) : null;
  if (!parsed || !parsed.valid) {
    return { kind: 'note', provider: 'none', label: '📝 ノウハウメモ', embedUrl: '', openUrl: '' };
  }
  if (parsed.provider === 'youtube') {
    return { kind: 'video', provider: 'youtube', label: '▶️ YouTube動画', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  if (parsed.provider === 'youtube_playlist') {
    return { kind: 'video', provider: 'youtube', label: '▶️ YouTube再生リスト', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  if (parsed.provider === 'drive') {
    return { kind: parsed.isPdf ? 'doc' : 'video', provider: 'drive', label: '📁 Googleドライブ', embedUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  if (parsed.provider === 'gdocs') {
    return { kind: 'doc', provider: 'gdocs', label: '📄 Google資料・フォルダ', embedUrl: '', openUrl: parsed.openUrl };
  }
  if (parsed.provider === 'direct_video') {
    return { kind: 'video', provider: 'direct_video', label: '🎬 動画ファイル', embedUrl: '', openUrl: parsed.openUrl };
  }
  if (parsed.provider === 'direct_audio') {
    return { kind: 'video', provider: 'direct_audio', label: '🎵 音源ファイル', embedUrl: '', openUrl: parsed.openUrl };
  }
  return { kind: 'doc', provider: 'web', label: '🔗 参考Web・資料', embedUrl: '', openUrl: parsed.openUrl };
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
      closeModal(true, { skipStack: true });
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
      closeModal(true, { skipStack: true });
      renderView();
    }));
    body.querySelector('#lib-modal-edit-btn')?.addEventListener('click', () => {
      ui.playingLibId = '';
      syncEmbeddedExerciseBeforeRender();
      openLibraryFormModal(it, { pushStack: () => openLibraryDetailModal(it.id) });
    });
    body.querySelector('#lib-modal-to-ex-btn')?.addEventListener('click', () => {
      ui.playingLibId = '';
      closeModal(true, { skipStack: true });
      addLibraryItemToTodayExercise(it);
    });
  };

  ui.playingLibId = '';
  openModal(buildModalHTML(), bindModalBody, {
    dirtyGuard: false,
    onClose: () => {
      ui.playingLibId = '';
      try {
        const mBody = document.getElementById('modal-body');
        mBody?.querySelectorAll('audio, video').forEach(el => { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (_) {} });
        mBody?.querySelectorAll('iframe').forEach(el => { try { el.src = 'about:blank'; } catch (_) {} });
      } catch (_) {}
    }
  });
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
  const libLimit = Math.max(40, Number(ui.libVisibleLimit) || 40);
  const shownLib = filtered.slice(0, libLimit);
  const remainLib = Math.max(0, filtered.length - shownLib.length);
  const addedTitleSet = new Set(getActiveExerciseItemsForLibrary().map(it => String(it.name || '').trim()));
  const gridCls = isEmbedded ? 'space-y-2' : 'grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start';

  return `
    <!-- 検索結果件数 -->
    <div class="flex items-center justify-between px-1 flex-wrap gap-1.5">
      <p class="text-[11px] font-bold text-slate-500">
        ${filtered.length}件${remainLib > 0 ? `（先頭${shownLib.length}件表示）` : ''}${filtered.length !== allItems.length ? ` / 全${allItems.length}件` : ''}
      </p>
      ${(catFilter !== 'all' || typeFilter !== 'all' || onlyStar || selectedTags.length > 0 || q) ? `
        <button type="button" id="lib-reset-filters" class="text-[11px] font-extrabold text-indigo-600 underline">条件をリセット</button>
      ` : ''}
    </div>

    <!-- 資料カード一覧（最小情報・タップで詳細モーダル） -->
    <div class="${gridCls}">
      ${shownLib.length ? shownLib.map(it => {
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
          <article data-lib-detail="${esc(it.id)}" role="button" tabindex="0"
            class="lib-card cursor-pointer p-3.5 rounded-2xl bg-white border ${it.pinned ? 'border-amber-300' : 'border-slate-200'} hover:border-indigo-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 shadow-sm transition space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <h3 class="text-sm font-extrabold text-slate-900 leading-snug break-words">
                ${it.pinned ? '<span class="text-amber-600 mr-1" title="定番">★</span>' : ''}${esc(it.title)}
              </h3>
              <span class="text-xs font-extrabold text-slate-500 shrink-0">›</span>
            </div>

            ${metaParts ? `<p class="text-[11px] font-bold text-slate-500 truncate">${esc(metaParts)}</p>` : ''}

            ${previewText ? `<p class="text-xs text-slate-600 line-clamp-2 leading-relaxed">${esc(previewText)}</p>` : ''}

            ${(shownTags.length || (isEmbedded && canManage)) ? `
              <div class="pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
                <div class="flex items-center gap-1 flex-wrap min-w-0">
                  ${shownTags.map(tg => `<span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">#${esc(tg)}</span>`).join('')}
                  ${extraTagCount > 0 ? `<span class="text-[10px] font-bold text-slate-500">+${extraTagCount}</span>` : ''}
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
        <div class="${!isEmbedded ? 'md:col-span-2 ' : ''}p-7 rounded-3xl bg-white border border-slate-200 text-center space-y-2.5">
          <p class="text-xs font-extrabold text-slate-700">${allItems.length ? '条件に一致する動画・資料がありません' : 'まだ参考動画・資料が登録されていません'}</p>
          <p class="text-[11px] text-slate-500">
            ${allItems.length
              ? 'キーワードや絞り込み条件を変えて探してみてください'
              : (canManage ? '右上の「＋ 資料を登録」からYouTube動画や練習ノウハウを追加できます' : '顧問・指導スタッフ・発声担当が資料を登録するとここに並びます')}
          </p>
          <div class="flex items-center justify-center gap-2 flex-wrap">
            ${allItems.length ? '<button type="button" data-lib-cta="reset" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">条件をリセット</button>' : ''}
            ${canManage ? '<button type="button" data-lib-cta="add" class="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold">＋ 資料を登録</button>' : ''}
          </div>
        </div>
      `}
    </div>
    ${remainLib > 0 ? `
      <div class="pt-2 text-center">
        <button type="button" id="lib-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
          ▼ さらに${Math.min(40, remainLib)}件を表示（残り ${remainLib}件）
        </button>
      </div>
    ` : ''}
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
          <div class="flex items-center gap-2 min-w-0">
            <h2 class="text-sm font-extrabold text-slate-900">📚 発声・参考資料ライブラリ</h2>
            <span class="text-xs font-bold text-slate-400 shrink-0">${allItems.length}件</span>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${(!isEmbedded && canManage) ? `
              <button type="button" data-jump-tab="createExercise" class="jump-tab-btn min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold transition">
                🤸 発声作成へ
              </button>
            ` : ''}
            ${canManage ? `
              <button type="button" id="lib-add-btn" class="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm transition">
                ＋ 資料を登録
              </button>
            ` : ''}
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <div class="relative flex-1 min-w-[180px]">
            <input id="lib-search-in" type="text" value="${esc(ui.libQuery || '')}"
              placeholder="🔍 タイトル・内容・タグで検索..."
              class="w-full min-h-[44px] pl-3.5 pr-12 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500">
            <button type="button" id="lib-clear-q" aria-label="検索をクリア" class="${ui.libQuery ? '' : 'hidden '}absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full text-slate-600 hover:bg-slate-200/70 text-sm font-bold flex items-center justify-center">×</button>
          </div>
          <button type="button" id="lib-toggle-tag-palette" aria-expanded="${paletteOpen ? 'true' : 'false'}"
            class="min-h-[44px] px-3 py-2 rounded-xl border text-[11px] font-extrabold shrink-0 transition ${advCount > 0 ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : (paletteOpen ? 'bg-slate-800 text-white border-slate-800' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200')}">
            絞込${advCount > 0 ? ` (${advCount})` : ''} ${paletteOpen ? '▲' : '▼'}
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
                class="lib-cat-btn shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${active ? 'bg-navy-900 text-white border-navy-900' : `bg-white hover:bg-slate-50 text-slate-600 border-slate-200 ${cnt === 0 ? 'opacity-75 border-dashed' : ''}`}">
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

function openLibraryFormModal(existingItem, modalOpts = {}) {
  if (!canEditExercise()) {
    if (typeof showToast === 'function') showToast('参考資料の編集権限がありません', 'warn');
    return;
  }
  const isEdit = Boolean(existingItem);
  let selectedCats = isEdit
    ? [...getItemCategories(existingItem)]
    : ['voice'];
  const paletteSet = new Set(getAllPaletteTagNames());
  const initTags = Array.isArray(existingItem?.tags) ? existingItem.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
  let selectedPaletteTags = initTags.filter(t => paletteSet.has(t));
  const initFreeTags = initTags.filter(t => !paletteSet.has(t));
  let confirmDeleteStep = false;
  let isMutating = false;

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">${isEdit ? '✏️ 参考動画・資料を編集' : '📚 参考動画・資料を登録する'}</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <form id="lib-modal-form" class="space-y-3">
        <div>
          <label for="lf-url" class="block text-[10px] font-extrabold text-slate-600 mb-1">動画・資料URL（YouTube / Googleドライブ / Web・任意）</label>
          <input id="lf-url" type="url" value="${esc(existingItem?.url || '')}"
            placeholder="https://youtu.be/... または https://drive.google.com/..."
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <p class="text-[10px] text-slate-500 mt-0.5">※YouTubeやGoogleドライブのURLならアプリ内でそのまま再生できます。タイトルやURLを入力して下の「⚡ 自動タグ＆ポイント補完」を押すとカテゴリ・タグ・意識ポイントを自動提案します！</p>
        </div>

        <div>
          <label for="lf-title" class="block text-[10px] font-extrabold text-slate-600 mb-1">タイトル *</label>
          <input id="lf-title" type="text" required maxlength="80" value="${esc(existingItem?.title || '')}"
            placeholder="例：移動ドで純正律ハーモニーを聴く練習 / 体幹プランク基礎"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>

        <!-- ⚡ ローカル即時自動補完（カテゴリ・3軸タグ・ポイント提案） -->
        <div class="p-3 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50 to-emerald-50 border border-indigo-200 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="min-w-0">
              <p class="text-[11px] font-extrabold text-indigo-950">⚡ かんたん自動補完（カテゴリ・タグ・意識ポイント提案）</p>
              <p class="text-[10px] text-slate-600">タイトル・URL・メモのキーワードから最適カテゴリ・3軸タグ・意識ポイントを待ち時間ゼロで自動提案します</p>
            </div>
            <button type="button" id="lf-ai-assist-btn"
              class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm shrink-0 transition">
              ⚡ 自動タグ＆ポイント補完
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
              <label for="lf-min" class="block text-[10px] font-extrabold text-slate-600 mb-1">目安時間（分・任意）</label>
              <input id="lf-min" type="number" min="1" max="120" value="${esc(existingItem?.defaultMin || '')}"
                placeholder="例：5"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label for="lf-tags" class="block text-[10px] font-extrabold text-slate-600 mb-1">追加の自由タグ（スペース・カンマ区切り）</label>
              <input id="lf-tags" type="text" value="${esc(initFreeTags.join(' '))}"
                placeholder="例：リップロール ハミング 課題曲G1"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
            </div>
          </div>
        </div>

        <div>
          <label for="lf-summary" class="block text-[10px] font-extrabold text-slate-600 mb-1">やり方・内容メモ</label>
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

        <div class="space-y-2.5 pt-1">
          <button type="submit" id="lf-save-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md">
            ${isEdit ? '✅ 変更を保存する' : '📚 ライブラリへ登録する'}
          </button>
          ${isEdit ? `
            <div class="pt-2.5 mt-1 border-t border-slate-200 flex justify-end">
              <button type="button" id="lf-del-btn" class="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">🗑️ この資料を削除</button>
            </div>
          ` : ''}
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

    // ⚡ ローカル辞書ルールによる即時補完（外部API不要・待ち時間0秒）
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
    };

    aiBtn?.addEventListener('click', () => {
      const titleEl = root.querySelector('#lf-title');
      const urlEl = root.querySelector('#lf-url');
      const summaryEl = root.querySelector('#lf-summary');
      const pointEl = root.querySelector('#lf-point');
      const minEl = root.querySelector('#lf-min');

      const curTitle = titleEl?.value.trim() || '';
      const curUrl = urlEl?.value.trim() || '';
      const curSummary = summaryEl?.value.trim() || '';
      const curPoint = pointEl?.value.trim() || '';
      const src = `${curTitle} ${curSummary} ${curPoint} ${curUrl}`;

      if (src.trim().length < 2) {
        showToast('先に「タイトル」「メモ」「URL」のいずれかを入力してください', 'warn');
        setAiStatus('⚠️ タイトルまたは簡単なメモを入力してからボタンを押してください。', 'warn');
        return;
      }

      const catRules = [
        { id: 'breath',  re: /呼吸|ブレス|腹式|ロングトーン|息|横隔膜|肋骨|吸気|呼気|スー|ツァー/i, point: '肩や胸を力ませず、肋骨の横・背中側まで息を広げて一定スピードで吐き切る', summary: '息の流れと支えを整える基礎呼吸メニュー。吸う位置と吐くスピードを揃えて行う。' },
        { id: 'core',    re: /筋トレ|体幹|プランク|腹筋|背筋|スクワット|インナーマッスル|クランチ/i, point: '腰を反らさずお腹の奥（丹田・横隔膜周り）で体を一直線に支える', summary: '発声の土台となる体幹・支えを作るトレーニング。呼吸を止めずにフォームを保つ。' },
        { id: 'stretch', re: /ストレッチ|姿勢|脱力|柔軟|首|肩|肩甲骨|体操|リラックス|顎|舌根/i, point: '首・肩・顎の余計な力みを抜き、頭頂が自然に吊り上がる姿勢を作る', summary: '発声前に身体の緊張をほぐし、響きが通る自然な立ち姿勢を作るウォームアップ。' },
        { id: 'voice',   re: /発声|共鳴|ハミング|リップロール|タングトリル|母音|高音|低音|換声点|ファルセット|裏声|地声|声帯|軟口蓋|あくび/i, point: '喉で押さず、軟口蓋を柔らかく保って鼻腔・頭声の響きへ自然につなげる', summary: '喉に負担をかけずに共鳴腔を広げ、音域全体で均一な響きを作る発声練習。' },
        { id: 'solfege', re: /移動ド|ソルフェージュ|音程|ピッチ|音取り|スケール|音階|インターバル|跳躍|半音/i, point: '主音（ド）からの機能感と半音幅を耳で先にイメージしてから声を当てる', summary: '移動ド・音階感覚を養い、旋律や跳躍のピッチ精度を高めるソルフェージュ練習。' },
        { id: 'harmony', re: /ハーモニー|ハモ|純正律|カデンツ|和音|コラール|3度|5度|倍音|バランス|アカペラ/i, point: '根音（バス）の響きを聴き、倍音の中に自分の音を溶け込ませる', summary: '各パートの縦の響きと純正な和音感覚を揃えるハーモニー練習。' },
        { id: 'diction', re: /子音|滑舌|ディクション|言葉|発音|早口|母音統一|語頭|語尾|日本語|ラテン語|英語|ドイツ語/i, point: '子音は素早く立て、直後の母音の響き位置を全員で揃える', summary: '歌詞の明瞭さとレガートを両立させるための子音・母音コントロール練習。' }
      ];

      const tagRules = [
        { tag: 'ピッチ・音程',   re: /音程|ピッチ|移動ド|ソルフェ|音階|半音|跳躍/i },
        { tag: 'ブレス持続',     re: /ブレス|呼吸|ロングトーン|息|吸気|呼気/i },
        { tag: '支え・横隔膜',   re: /支え|横隔膜|腹式|体幹|プランク|筋トレ|丹田/i },
        { tag: '喉締め解消',     re: /喉|脱力|あくび|リップロール|タングトリル|リラックス|舌根/i },
        { tag: '高音・換声点',   re: /高音|換声点|パッサッジョ|頭声|裏声|ファルセット|ハイトーン/i },
        { tag: '低音の響き',     re: /低音|胸声|チェスト|下声区/i },
        { tag: '母音統一',       re: /母音|アエオ|イエアオウ|フォーム|口の開け方/i },
        { tag: '子音・滑舌',     re: /子音|滑舌|ディクション|早口|言葉|発音/i },
        { tag: 'レガート',       re: /レガート|フレーズ|なめらか|繋げ/i },
        { tag: '倍音・共鳴',     re: /共鳴|倍音|ハミング|響き|鼻腔|軟口蓋/i },
        { tag: '純正律・ハモり', re: /純正律|ハーモニー|ハモ|カデンツ|和音|コラール|3度|5度/i },
        { tag: 'リズム・縦揃え', re: /リズム|テンポ|縦|拍感|アクセント|アタック/i },
        { tag: '姿勢・脱力',     re: /姿勢|ストレッチ|柔軟|肩|首|体操|脱力/i },
        { tag: '声量・遠達性',   re: /声量|遠達|フォルテ|ホール|遠くへ/i },
        { tag: '初心者・1年生',  re: /基礎|入門|初心者|1年|基本/i },
        { tag: 'ソプラノ・高声', re: /ソプラノ|女声|高声/i },
        { tag: 'アルト・中声',   re: /アルト|メゾ|中声/i },
        { tag: 'テノール',       re: /テノール|テナー/i },
        { tag: 'バス・男声',     re: /バス|バリトン|男声/i },
        { tag: 'アカペラ向け',   re: /アカペラ|無伴奏|純正/i },
        { tag: 'ピアノ伴奏曲向け', re: /ピアノ|伴奏/i },
        { tag: '導入ウォームアップ', re: /導入|ウォームアップ|最初|体操|ストレッチ|リップロール|ハミング/i },
        { tag: '5分メニュー',    re: /[3-5]分|短時間|手軽|サクッと/i },
        { tag: 'じっくり基礎',   re: /じっくり|基礎|10分|15分|徹底/i },
        { tag: '本番前調整',     re: /本番|ステージ|直前|ホール/i },
        { tag: '自主練おすすめ', re: /自主練|個人|自宅|一人|YouTube|動画/i },
        { tag: 'ハード筋トレ',   re: /ハード|筋トレ|プランク|腹筋|サーキット/i }
      ];

      const matchedCats = catRules.filter(r => r.re.test(src));
      if (matchedCats.length) {
        selectedCats = matchedCats.map(r => r.id).slice(0, 3);
        drawCats();
      }

      const suggestedTags = tagRules.filter(r => r.re.test(src)).map(r => r.tag);
      if (!suggestedTags.some(t => ['ソプラノ・高声', 'アルト・中声', 'テノール', 'バス・男声', '初心者・1年生'].includes(t))) {
        suggestedTags.push('全体向け');
      }
      const mediaInfo = parseLibraryMediaUrl(curUrl);
      if (mediaInfo.kind === 'video' && !suggestedTags.includes('自主練おすすめ')) {
        suggestedTags.push('自主練おすすめ');
      }

      const mergedTags = [...new Set([...getCombinedFormTags(), ...suggestedTags])].slice(0, 12);
      selectedPaletteTags = mergedTags.filter(t => paletteSet.has(t));
      const nextFree = mergedTags.filter(t => !paletteSet.has(t));
      if (freeTagsIn) freeTagsIn.value = nextFree.join(' ');
      drawPaletteTags();

      // 時間表記（例: 5分）が入力内にあれば目安時間を自動セット
      if (minEl && !minEl.value) {
        const minMatch = src.match(/([1-9]\d?)\s*分/);
        if (minMatch && Number(minMatch[1]) <= 60) {
          minEl.value = String(Number(minMatch[1]));
        } else if (matchedCats.length) {
          minEl.value = '5';
        }
      }

      const primaryCat = matchedCats[0] || null;
      if (titleEl && !curTitle) {
        const firstLine = curSummary.split(/\r?\n/)[0].trim();
        titleEl.value = (firstLine || (primaryCat ? getCategoryMeta(primaryCat.id).label.replace(/^[^\s]+\s*/, '') + 'メニュー' : mediaInfo.label.replace(/^[^\s]+\s*/, ''))).slice(0, 48);
      }
      if (summaryEl && !curSummary && primaryCat) {
        summaryEl.value = primaryCat.summary;
      }
      if (pointEl && !curPoint && primaryCat) {
        pointEl.value = primaryCat.point;
      }

      setAiStatus('✅ キーワードからカテゴリ・タグ・意識ポイントを自動補完しました！必要に応じて調整して保存してください。', 'success');
      showToast('⚡ カテゴリ・タグ・意識ポイントを自動補完しました', 'success');
    });

    // 削除ボタン（confirm()不使用の2段階確認）
    const delBtn = root.querySelector('#lf-del-btn');
    if (delBtn && isEdit) {
      delBtn.addEventListener('click', async () => {
        if (isMutating) return;
        if (!confirmDeleteStep) {
          confirmDeleteStep = true;
          delBtn.textContent = '本当に削除？';
          delBtn.className = 'px-3 py-2.5 rounded-2xl bg-rose-600 text-white text-xs font-extrabold shrink-0';
          return;
        }
        isMutating = true;
        ui.modalLockClose = true;
        const myModalToken = ui.modalToken;
        delBtn.disabled = true;
        const saveBtnEl = root.querySelector('#lf-save-btn');
        if (saveBtnEl) saveBtnEl.disabled = true;
        try {
          if (typeof mutateVoiceLibraryInSupabase === 'function') {
            await mutateVoiceLibraryInSupabase(list => list.filter(x => x.id !== existingItem.id));
          } else {
            const nextList = (db.voiceLibrary || []).filter(x => x.id !== existingItem.id);
            await saveVoiceLibraryToSupabase(nextList);
          }
          ui.modalLockClose = false;
          if (ui.modalToken === myModalToken) closeModal(true, { skipStack: true });
          renderView();
          showToast('資料を削除しました', 'info');
        } catch (err) {
          isMutating = false;
          ui.modalLockClose = false;
          delBtn.disabled = false;
          if (saveBtnEl) saveBtnEl.disabled = false;
          showToast(`削除エラー: ${err.message || err}`, 'error');
        }
      });
    }

    // 保存処理
    root.querySelector('#lib-modal-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (isMutating) return;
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
      isMutating = true;
      ui.modalLockClose = true;
      const myModalToken = ui.modalToken;
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      if (delBtn) delBtn.disabled = true;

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
        ui.modalLockClose = false;
        if (ui.modalToken === myModalToken) closeModal(true, { popStackOnForce: Boolean(modalOpts.pushStack) });
        renderView();
        showToast(isEdit ? `✅「${title}」を更新しました` : `📚「${title}」をライブラリへ登録しました！`, 'success');
      } catch (err) {
        isMutating = false;
        ui.modalLockClose = false;
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = isEdit ? '✅ 変更を保存する' : '📚 ライブラリへ登録する'; }
        if (delBtn) delBtn.disabled = false;
        showToast(`保存エラー: ${err.message || err}（発声担当はSQLポリシー適用が必要です）`, 'error');
      }
    });
  }, { mobileFull: true, autoFocusInput: false, pushStack: modalOpts.pushStack });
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
    ui.libVisibleLimit = 40;
    renderView();
  });

  const isEmbedded = scopeRoot.dataset?.libEmbedded === '1';

  scopeRoot.querySelector('#lib-show-more-btn')?.addEventListener('click', () => {
    ui.libVisibleLimit = (Number(ui.libVisibleLimit) || 40) + 40;
    scopeRoot.innerHTML = renderLibraryResultsSectionHTML(isEmbedded);
    bindLibraryResultsEvents(scopeRoot);
  });

  scopeRoot.querySelectorAll('[data-lib-detail]').forEach(card => {
    const open = () => openLibraryDetailModal(card.dataset.libDetail);
    card.addEventListener('click', e => {
      if (e.target.closest('button, a')) return;
      open();
    });
    card.addEventListener('keydown', e => {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });
  scopeRoot.querySelectorAll('[data-lib-cta="reset"]').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    ui.libCategory = 'all';
    ui.libMediaType = 'all';
    ui.libOnlyPinned = false;
    ui.libSelectedTags = [];
    ui.libQuery = '';
    renderView();
  }));
  scopeRoot.querySelectorAll('[data-lib-cta="add"]').forEach(b => b.addEventListener('click', () => {
    syncEmbeddedExerciseBeforeRender();
    openLibraryFormModal(null);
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
      ui.libVisibleLimit = 40;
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

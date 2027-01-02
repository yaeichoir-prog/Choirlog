/** ChoirLog Songs, Milestones & Part Roster Module */
// ============================================================================
// ChoirLog 機能モジュール：曲・マイルストーン / 組曲整理 / パート割 / 曲管理 [v18]
// ============================================================================
// 配置先：js/songs_events.js（※本番予定・ステージ区分管理は js/events.js へ分離済み）
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. パート群判定ヘルパー
// ----------------------------------------------------------------------------

/**
 * 細分化パート名（ソプラノ1・メゾソプラノ・バリトン等）から大分類パート群名を返す
 */
function resolvePartGroupName(partName) {
  const pt = String(partName || '').trim();
  if (!pt) return '';
  for (const [groupLabel, list] of Object.entries(ALL_GROUP_PARTS)) {
    if (list.includes(pt)) return groupLabel.replace('群', '');
  }
  if (pt.includes('ソプラノ')) return 'ソプラノ';
  if (pt.includes('メゾ')) return 'メゾ';
  if (pt.includes('アルト')) return 'アルト';
  if (pt.includes('テノール') || pt.includes('テナー')) return 'テノール';
  if (pt.includes('バリトン')) return 'バリトン';
  if (pt.includes('バス')) return 'バス';
  return pt;
}

/**
 * 曲の使用パート一覧を大分類（「ソプラノ群」など）ごとに束ね、総譜順（高音→低音）に整列して返す
 */
function groupSongPartsByMajor(song) {
  const parts = getSongParts(song);
  const groupOrder = ['ソプラノ群', 'メゾ群', 'アルト群', 'テノール群', 'バリトン群', 'バス群'];
  const bucket = new Map();

  parts.forEach(pt => {
    let matchedGroup = '';
    for (const gLabel of groupOrder) {
      if ((ALL_GROUP_PARTS[gLabel] || []).includes(pt)) {
        matchedGroup = gLabel;
        break;
      }
    }
    if (!matchedGroup) {
      const base = resolvePartGroupName(pt);
      matchedGroup = base ? `${base}群` : 'その他';
    }
    if (!bucket.has(matchedGroup)) bucket.set(matchedGroup, []);
    bucket.get(matchedGroup).push(pt);
  });

  return [...bucket.entries()]
    .sort((a, b) => {
      const ia = groupOrder.indexOf(a[0]);
      const ib = groupOrder.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([groupLabel, subParts]) => ({
      groupLabel,
      subParts
    }));
}

// ----------------------------------------------------------------------------
// 2. 画面：🎼 曲・マイルストーン（組曲整理・お手本参考音源・担当パート選択・目標・課題一覧）
// ----------------------------------------------------------------------------

const SONG_REFERENCE_LABEL_PRESETS = [
  '🏆 全国大会・コンクール名演',
  '🎼 プロ合唱団・模範演奏',
  '🎹 ピアノ伴奏・テンポ参考',
  '🎧 パート音取り・ハーモニー参考',
  '🎤 発音・ディクション参考'
];

/**
 * 曲に紐づく全お手本参考音源（曲個別の登録分 ＋ デジタル書庫連動分）を統合して返す
 */
function getCombinedSongReferences(song) {
  if (!song) return [];
  const out = [];
  const seenUrls = new Set();
  const parseMedia = typeof parseRepertoireRefMedia === 'function'
    ? parseRepertoireRefMedia
    : (u => ({ kind: /^https?:\/\//i.test(String(u || '')) ? 'link' : 'none', label: '🔗 参考リンク', embedUrl: '', openUrl: String(u || '').trim(), startSec: 0 }));

  const attrs = typeof getSongAttrs === 'function' ? getSongAttrs(song.id) : {};
  const curated = Array.isArray(attrs.references) ? attrs.references : [];
  curated.forEach((r, idx) => {
    const u = String(r?.url || '').trim();
    if (!u || !/^https?:\/\//i.test(u) || seenUrls.has(u)) return;
    const media = parseMedia(u);
    if (media.kind === 'none' || !media.openUrl) return;
    seenUrls.add(u);
    const id = String(r.id || `cref_${idx + 1}`);
    out.push({
      key: `curated__${song.id}__${id}`,
      id,
      label: String(r.label || '').trim() || media.label || '🎧 お手本参考音源',
      url: u,
      note: String(r.note || '').trim(),
      source: 'curated',
      media
    });
  });

  const linkedReps = typeof findRepertoireEntriesForSong === 'function' ? findRepertoireEntriesForSong(song) : [];
  linkedReps.forEach(rep => {
    const repRefs = typeof getRepertoireAllReferences === 'function'
      ? getRepertoireAllReferences(rep)
      : (rep.referenceUrl ? [{ key: rep.id, id: 'main', label: rep.referenceLabel || '', url: rep.referenceUrl, media: parseMedia(rep.referenceUrl) }] : []);
    repRefs.forEach(rr => {
      const u = String(rr?.url || '').trim();
      if (!u || seenUrls.has(u)) return;
      const media = rr.media || parseMedia(u);
      if (!media || media.kind === 'none' || !media.openUrl) return;
      seenUrls.add(u);
      out.push({
        key: `archive__${song.id}__${rr.key}`,
        id: rr.id || 'rep',
        label: String(rr.label || '').trim() || media.label || '▶️ 書庫の参考音源',
        url: u,
        note: '',
        source: 'archive',
        repTitle: rep.title || '',
        media
      });
    });
  });

  return out;
}

function getSongsForCurrentScope() {
  const allSongs = db.songs || [];
  const scope = ui.songListScope || 'active';
  const pool = scope === 'archived'
    ? (typeof getArchivedSongs === 'function' ? getArchivedSongs() : allSongs.filter(s => s.active === false))
    : (scope === 'all' ? allSongs : getActiveSongs());
  return (ui.songSortMode || 'suite') === 'suite' ? sortSongsBySuite(pool) : pool;
}

function renderSongsView() {
  const allSongs = db.songs || [];
  const allActiveSongs = getActiveSongs();
  const allArchivedSongs = typeof getArchivedSongs === 'function'
    ? getArchivedSongs()
    : allSongs.filter(s => s.active === false);
  const archivedCount = allArchivedSongs.length;

  // 選択中の曲IDが過去の曲（active === false）を指している場合、自動的に閲覧スコープを合わせる
  const explicitTarget = ui.selectedSongId ? allSongs.find(s => s.id === ui.selectedSongId) : null;
  let scope = ui.songListScope || 'active';
  if (explicitTarget) {
    if (explicitTarget.active === false && scope === 'active') scope = 'archived';
    else if (explicitTarget.active !== false && scope === 'archived') scope = 'active';
  }
  if (scope === 'archived' && archivedCount === 0 && allActiveSongs.length > 0) {
    scope = 'active';
  }
  ui.songListScope = scope;

  const scopedSongs = scope === 'archived'
    ? allArchivedSongs
    : (scope === 'all' ? allSongs : allActiveSongs);
  const sortMode = ui.songSortMode || 'suite';
  const orderedSongs = sortMode === 'suite' ? sortSongsBySuite(scopedSongs) : scopedSongs;
  const song = orderedSongs.find(s => s.id === ui.selectedSongId) || orderedSongs[0] || null;
  if (song) ui.selectedSongId = song.id;

  const renderScopeBarHTML = () => {
    if (archivedCount === 0 && scope === 'active') return '';
    return `
      <div class="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-2xl">
        <button type="button" data-song-scope="active"
          class="song-scope-btn py-1.5 rounded-xl text-[10px] font-extrabold transition ${scope === 'active' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          🔥 取り組み中 (${allActiveSongs.length})
        </button>
        <button type="button" data-song-scope="archived"
          class="song-scope-btn py-1.5 rounded-xl text-[10px] font-extrabold transition ${scope === 'archived' ? 'bg-amber-400 text-navy-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          🗂️ 過去の曲・履歴 (${archivedCount})
        </button>
        <button type="button" data-song-scope="all"
          class="song-scope-btn py-1.5 rounded-xl text-[10px] font-extrabold transition ${scope === 'all' ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}">
          📋 すべて (${allSongs.length})
        </button>
      </div>
    `;
  };

  if (!song) {
    return `
      <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-3 animate-fade">
        <p class="text-2xl">${scope === 'archived' ? '🗂️' : '🎼'}</p>
        <p class="text-xs font-extrabold text-slate-700">${scope === 'archived' ? '過去に取り組んだ曲（アーカイブ履歴）はまだありません' : '現在取り組み中の曲が登録されていません'}</p>
        ${(scope === 'active' && archivedCount > 0) ? `<p class="text-[11px] font-bold text-slate-500">※過去に取り組んだ曲が ${archivedCount}曲 保存されています（マイルストーンやつぶやき履歴をいつでも閲覧できます）</p>` : ''}
        <div class="flex justify-center gap-2 flex-wrap">
          ${(scope === 'active' && archivedCount > 0) ? `
            <button type="button" data-song-scope="archived" class="song-scope-btn px-4 py-2 rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-xs font-extrabold shadow-sm">
              🗂️ 過去の取り組み曲・履歴を見る（${archivedCount}曲）
            </button>
          ` : ''}
          ${(scope === 'archived' && allActiveSongs.length > 0) ? `
            <button type="button" data-song-scope="active" class="song-scope-btn px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
              🔥 現在取り組み中の曲へ戻る（${allActiveSongs.length}曲）
            </button>
          ` : ''}
          <button type="button" data-jump-tab="repertoire" class="jump-tab-btn px-4 py-2 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm">🗄️ 楽曲データベース（書庫）から探す</button>
          ${canEditPartPlan() ? `
            <button type="button" id="empty-add-song-btn" class="px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">＋ 新しい曲を追加（楽曲DB・手入力）</button>
            <button type="button" id="open-song-mgr-btn" class="px-3 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">⚙️ 曲一覧・履歴移動</button>
          ` : ''}
        </div>
      </div>
    `;
  }

  const isArchivedSong = song.active === false;
  const songEvents = typeof getEventsForSong === 'function' ? getEventsForSong(song.id) : [];
  const songAttrs = getSongAttrs(song.id);
  const accLabel = formatAccompanimentLabel(songAttrs.accompaniment);
  const linkedReps = typeof findRepertoireEntriesForSong === 'function' ? findRepertoireEntriesForSong(song) : [];
  const repFolderUrl = songAttrs.folderUrl || linkedReps.find(x => x.folderUrl)?.folderUrl || '';
  const repRefUrl = linkedReps.find(x => x.referenceUrl)?.referenceUrl || '';
  const combinedRefs = getCombinedSongReferences(song);
  const nonSingingStaff = typeof isNonSingingStaffProfile === 'function' ? isNonSingingStaffProfile() : isAdvisor();
  const suiteCandidatePool = (isArchivedSong || scope !== 'active') ? allSongs : allActiveSongs;
  const sameSuiteSongs = songAttrs.suiteName
    ? sortSongsBySuite(suiteCandidatePool.filter(s => getSongAttrs(s.id).suiteName === songAttrs.suiteName))
    : [];

  const songParts = getSongParts(song);
  const existingGroups = getMajorPartGroupsForSong(song);
  const validFilterValues = ['all_view', '__all__', ...existingGroups];
  if (!validFilterValues.includes(ui.songIssueFilter)) {
    ui.songIssueFilter = 'all_view';
  }

  const myAssignedPart = (profile?.song_parts || {})[song.id] || '';
  const milestones = [...(Array.isArray(song.milestones) ? song.milestones : [])]
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
  const doneMsCount = milestones.filter(m => m.done).length;
  const songSubTab = ['milestones', 'tasks', 'memos'].includes(ui.songDetailTab) ? ui.songDetailTab : 'milestones';
  const songTasks = (db.tasks || []).filter(t => t.song_id === song.id && (t.review_status || 'approved') === 'approved');
  const openSongTasksCount = songTasks.filter(t => t.status === 'open').length;
  const songTaskStatus = ui.songTaskStatus || 'open';
  const songTaskSort = ui.songTaskSort || 'measure';
  const filteredSongTasks = songTasks
    .filter(t => songTaskStatus === 'all' ? true : t.status === songTaskStatus)
    .sort((a, b) => (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999) || String(a.created_at || '').localeCompare(String(b.created_at || '')));

  // 他の部員の個人メモ（scope === 'personal'）および顧問専用メモ（advisor_only）は非対象者へ混在させない
  const issueSortMode = ui.songIssueSort || 'measure';
  const issueStatusMode = ui.songIssueStatus || 'all';
  const canSeeAdvisorMemo = typeof isAdvisor === 'function' && isAdvisor();
  const allIssues = (db.memos || [])
    .filter(m => m.kind !== 'exercise' && m.song_id === song.id && (m.scope !== 'personal' || m.author_id === currentUser?.id) && (m.scope !== 'advisor_only' || canSeeAdvisorMemo));

  const partFilteredIssues = allIssues.filter(m => {
    if (ui.songIssueFilter === 'all_view') return true;
    if (m.scope === 'advisor_only') return false;
    if (ui.songIssueFilter === '__all__') return m.scope === 'all';
    return m.scope === 'part' && resolvePartGroupName(m.target_part) === ui.songIssueFilter;
  });

  const openIssuesCount = partFilteredIssues.filter(m => m.status !== 'cleared').length;
  const clearedIssuesCount = partFilteredIssues.filter(m => m.status === 'cleared').length;

  const shownIssues = [...partFilteredIssues]
    .filter(m => {
      if (issueStatusMode === 'open') return m.status !== 'cleared';
      if (issueStatusMode === 'cleared') return m.status === 'cleared';
      return true;
    })
    .sort((a, b) => {
      if (issueSortMode === 'timeline') {
        const da = String(a.practice_date || a.created_at || '');
        const dbDate = String(b.practice_date || b.created_at || '');
        if (da !== dbDate) return dbDate.localeCompare(da);
        return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      }
      if (issueSortMode === 'chronological') {
        const da = String(a.practice_date || a.created_at || '');
        const dbDate = String(b.practice_date || b.created_at || '');
        if (da !== dbDate) return da.localeCompare(dbDate);
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      }
      const ma = a.measure_num ?? 9999;
      const mb = b.measure_num ?? 9999;
      if (ma !== mb) return ma - mb;
      return String(b.practice_date || '').localeCompare(String(a.practice_date || ''));
    });

  // 組曲ごとのグループ構築
  const suiteGroups = new Map();
  const standaloneSongs = [];
  orderedSongs.forEach(s => {
    const sn = getSongAttrs(s.id).suiteName;
    if (sn) {
      if (!suiteGroups.has(sn)) suiteGroups.set(sn, []);
      suiteGroups.get(sn).push(s);
    } else {
      standaloneSongs.push(s);
    }
  });

  const renderSongPillLabel = (s, withSuite = false) => {
    const at = getSongAttrs(s.id);
    const archTag = (s.active === false) ? '<span class="opacity-80 mr-0.5">🗂️</span>' : '🎼 ';
    return `${archTag}${esc(s.title)}${(withSuite && at.suiteName) ? ` <span class="text-[10px] opacity-80">(${esc(at.suiteName)})</span>` : ''}`;
  };

  const renderSongSelectorHTML = () => {
    if (sortMode !== 'suite' || suiteGroups.size === 0) {
      return `
        <div class="flex flex-wrap gap-1.5">
          ${orderedSongs.map(s => {
            const picked = s.id === song.id;
            const isArch = s.active === false;
            const activeCls = isArch
              ? 'bg-amber-500 text-navy-950 border-amber-500 shadow-sm'
              : 'bg-indigo-600 text-white border-indigo-600 shadow-sm';
            const idleCls = isArch
              ? 'bg-amber-50/60 hover:bg-amber-100 text-slate-700 border-amber-200'
              : 'bg-slate-50 hover:bg-indigo-50 text-slate-800 border-slate-200';
            return `
              <button type="button" data-pick-song="${esc(s.id)}" class="pick-song-btn px-3 py-1.5 rounded-2xl border text-xs font-extrabold transition ${picked ? activeCls : idleCls}">
                ${renderSongPillLabel(s, true)}
              </button>
            `;
          }).join('')}
        </div>
      `;
    }
    return `
      <div class="space-y-2">
        ${[...suiteGroups.entries()].map(([suiteName, list]) => `
          <div class="p-2.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-extrabold text-indigo-950">📚 組曲『${esc(suiteName)}』</span>
              <span class="text-[10px] font-bold text-indigo-600 shrink-0">${list.length}曲</span>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${list.map(s => {
                const picked = s.id === song.id;
                const at = getSongAttrs(s.id);
                const isArch = s.active === false;
                return `
                  <button type="button" data-pick-song="${esc(s.id)}" class="pick-song-btn px-2.5 py-1.5 rounded-xl border text-xs font-extrabold transition ${picked ? (isArch ? 'bg-amber-500 text-navy-950 border-amber-500 shadow-sm' : 'bg-indigo-600 text-white border-indigo-600 shadow-sm') : (isArch ? 'bg-amber-50/70 hover:bg-amber-100 text-slate-700 border-amber-200' : 'bg-white hover:bg-indigo-50 text-slate-800 border-indigo-200')}">
                    ${isArch ? '<span class="mr-0.5">🗂️</span>' : ''}${at.suiteOrder ? `<span class="opacity-75 mr-0.5">${at.suiteOrder}.</span>` : ''}${esc(s.title)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
        ${standaloneSongs.length ? `
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <span class="text-[10px] font-extrabold text-slate-600">🎵 単独曲・その他</span>
            <div class="flex flex-wrap gap-1.5">
              ${standaloneSongs.map(s => {
                const picked = s.id === song.id;
                const isArch = s.active === false;
                return `
                  <button type="button" data-pick-song="${esc(s.id)}" class="pick-song-btn px-2.5 py-1.5 rounded-xl border text-xs font-extrabold transition ${picked ? (isArch ? 'bg-amber-500 text-navy-950 border-amber-500 shadow-sm' : 'bg-indigo-600 text-white border-indigo-600 shadow-sm') : (isArch ? 'bg-amber-50/70 hover:bg-amber-100 text-slate-700 border-amber-200' : 'bg-white hover:bg-indigo-50 text-slate-800 border-slate-200')}">
                    ${renderSongPillLabel(s, false)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  };

  const isSelectorCollapsed = typeof ui.songSelectorCollapsed === 'boolean'
    ? ui.songSelectorCollapsed
    : (typeof window !== 'undefined' && window.innerWidth < 1024);

  return `
    <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start animate-fade">
      <!-- 左カラム（PC/iPad横画面では固定マスターナビ）：曲セレクター（過去の曲切替付き） ＋ 自分の担当パート -->
      <div class="lg:col-span-5 xl:col-span-4 space-y-3.5 lg:sticky lg:top-20">
        <!-- 曲セレクター（折りたたみ対応・取り組み中 / 過去の曲・履歴 ＆ 組曲順 / 一覧 切替） -->
        <section class="bg-white rounded-3xl border border-slate-200 ${isSelectorCollapsed ? 'p-3' : 'p-3.5 md:p-4 space-y-2.5'} shadow-sm">
          ${isSelectorCollapsed ? `
            <button type="button" id="toggle-song-selector-btn" aria-expanded="false"
              class="w-full flex items-center justify-between gap-2 text-left">
              <div class="min-w-0 flex-1">
                <p class="text-[10px] font-bold text-slate-500">🎼 曲を選ぶ（現在${allActiveSongs.length}曲${archivedCount ? `・過去${archivedCount}曲` : ''}）</p>
                <p class="text-xs font-extrabold text-slate-900 truncate mt-0.5">${isArchivedSong ? '🗂️ ' : '🎵 '}${esc(song.title)}</p>
              </div>
              <span class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold shrink-0">▼ 曲を変える</span>
            </button>
          ` : `
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-extrabold text-slate-800">🎼 曲を選ぶ（現在${allActiveSongs.length}曲${archivedCount ? `・過去${archivedCount}曲` : ''}）</span>
              <div class="flex items-center gap-1.5 flex-wrap">
                <div class="inline-flex bg-slate-100 p-0.5 rounded-xl">
                  <button type="button" data-song-sort="suite" class="song-sort-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${sortMode === 'suite' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">📚 組曲順</button>
                  <button type="button" data-song-sort="flat" class="song-sort-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${sortMode === 'flat' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}">📋 一覧</button>
                </div>
                <button type="button" data-jump-tab="repertoire" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">🗄️ 楽曲DB</button>
                ${canEditPartPlan() ? `<button type="button" id="open-song-mgr-btn" class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">⚙️ 管理・履歴移動</button>` : ''}
                <button type="button" id="toggle-song-selector-btn" aria-expanded="true" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">▲ 折りたたむ</button>
              </div>
            </div>
            ${renderScopeBarHTML()}
            ${renderSongSelectorHTML()}
          `}
        </section>

        <!-- 自分のこの曲での担当パート選択（選択済時は1行ピルに折りたたみ可能・過去の曲では読み取り専用履歴） -->
        ${(() => {
          if (nonSingingStaff) return '';
          const isOrphanPart = Boolean(myAssignedPart && myAssignedPart !== '__none__' && !songParts.includes(myAssignedPart));
          const hasValidAssignedPart = Boolean(myAssignedPart && !isOrphanPart);
          const isPartPickerExpanded = !hasValidAssignedPart || Boolean(ui.songPartEditOpen);
          const assignedLabel = myAssignedPart === '__none__' ? '🚫 不参加' : `🎵 ${myAssignedPart}`;
          const renderPartContent = isMobile => {
            if (isArchivedSong) {
              return `
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-xs font-extrabold text-slate-700">
                    当時の担当：<span class="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-900">${myAssignedPart === '__none__' ? '🚫 不参加' : (myAssignedPart ? `🎵 ${esc(myAssignedPart)}` : '登録なし')}</span>
                  </span>
                  <button type="button" ${isMobile ? 'id="open-part-roster-sub-btn"' : ''} class="open-part-roster-trigger text-[10px] font-extrabold text-indigo-600 shrink-0">👥 全員のパート割履歴 ›</button>
                </div>
              `;
            }
            if (!isPartPickerExpanded) {
              return `
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="text-[11px] font-extrabold text-slate-600">担当:</span>
                    <span class="px-2.5 py-0.5 rounded-full ${myAssignedPart === '__none__' ? 'bg-slate-700 text-white' : 'bg-violet-600 text-white'} text-[11px] font-extrabold truncate">${esc(assignedLabel)}</span>
                    <button type="button" class="toggle-my-part-edit-btn px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold shrink-0">変更</button>
                  </div>
                  <button type="button" ${isMobile ? 'id="open-part-roster-sub-btn"' : ''} class="open-part-roster-trigger text-[10px] font-extrabold text-indigo-600 shrink-0">👥 全員割 ›</button>
                </div>
              `;
            }
            return `
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-extrabold text-slate-900">🎵 あなたの担当パートを選択</span>
                <div class="flex items-center gap-2 shrink-0">
                  ${hasValidAssignedPart ? '<button type="button" class="toggle-my-part-edit-btn text-[10px] font-bold text-slate-500 hover:text-slate-700">閉じる</button>' : ''}
                  <button type="button" ${isMobile ? 'id="open-part-roster-sub-btn"' : ''} class="open-part-roster-trigger text-[10px] font-extrabold text-indigo-600">👥 全員のパート割 ›</button>
                </div>
              </div>
              ${isOrphanPart ? `
                <p class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[10px] font-extrabold text-amber-900">
                  ⚠️ 編成変更前のパート「${esc(myAssignedPart)}」が登録されています。新しいパートを選び直してください
                </p>
              ` : ''}
              <div class="flex flex-wrap gap-1.5">
                ${songParts.map(pt => {
                  const active = myAssignedPart === pt;
                  return `
                    <button type="button" data-my-song-part="${esc(pt)}"
                      class="my-song-part-btn px-3 py-1.5 rounded-xl border text-xs font-extrabold transition ${active ? 'bg-violet-600 text-white border-violet-600 shadow-sm' : 'bg-slate-50 hover:bg-violet-50 text-slate-700 border-slate-200'}">
                      ${active ? '✓ ' : ''}${esc(pt)}
                    </button>
                  `;
                }).join('')}
                <button type="button" data-my-song-part="__none__"
                  class="my-song-part-btn px-2.5 py-1.5 rounded-xl border text-xs font-extrabold transition ${myAssignedPart === '__none__' ? 'bg-slate-700 text-white border-slate-700' : 'bg-slate-50 text-slate-500 border-slate-200'}">
                  ${myAssignedPart === '__none__' ? '✓ ' : ''}🚫 不参加
                </button>
              </div>
              ${myAssignedPart ? '<p class="text-[10px] text-slate-400">※選択中のボタンをもう一度押すと「未選択」に戻せます</p>' : ''}
            `;
          };
          ui._renderMobileSongPartHTML = () => `
            <section class="lg:hidden bg-white rounded-2xl border border-slate-200 ${isPartPickerExpanded && !isArchivedSong ? 'p-3 space-y-2' : 'px-3 py-2'} shadow-sm">
              ${renderPartContent(true)}
            </section>
          `;
          return `
            <section class="hidden lg:block bg-white rounded-3xl border border-slate-200 ${isPartPickerExpanded && !isArchivedSong ? 'p-4 space-y-2' : 'px-4 py-2.5'} shadow-sm">
              ${renderPartContent(false)}
            </section>
          `;
        })()}
      </div>

      <!-- 右メインカラム：選択中の曲詳細ヘッダー ＋（モバイル用コンパクト担当パート・参考音源）＋ 目標マイルストーン履歴 ＋ 課題・つぶやき履歴 -->
      <div class="lg:col-span-7 xl:col-span-8 space-y-2.5 md:space-y-3.5">
        <!-- 選択中の曲ヘッダーカード（スマホ縦幅圧縮） -->
        <section class="p-3.5 md:p-5 rounded-3xl ${isArchivedSong ? 'bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950 border-2 border-amber-400/50' : 'bg-gradient-to-br from-navy-900 via-navy-800 to-indigo-950'} text-white shadow-md space-y-2">
          <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div class="min-w-0 flex-1">
              ${(isArchivedSong || songAttrs.suiteName || accLabel) ? `
                <div class="flex items-center gap-1 flex-wrap mb-0.5">
                  ${isArchivedSong ? '<span class="px-2 py-0.5 rounded-lg bg-amber-400 text-navy-950 text-[10px] font-extrabold">🗂️ 過去曲履歴</span>' : ''}
                  ${songAttrs.suiteName ? `<span class="px-2 py-0.5 rounded-lg bg-indigo-500/40 border border-indigo-300/40 text-indigo-100 text-[10px] font-extrabold">📚 『${esc(songAttrs.suiteName)}』${songAttrs.suiteOrder ? ` 第${songAttrs.suiteOrder}曲` : ''}</span>` : ''}
                  ${accLabel ? `<span class="px-2 py-0.5 rounded-lg bg-white/15 text-slate-100 text-[10px] font-extrabold">${esc(accLabel)}</span>` : ''}
                </div>
              ` : ''}
              <h2 class="text-base md:text-lg font-extrabold break-words leading-snug">${esc(song.title)}</h2>
              <p class="text-[11px] text-indigo-200 mt-0.5 break-words">
                ${songAttrs.lyricist ? `作詩：${esc(songAttrs.lyricist)} ／ ` : ''}作曲：${esc(song.composer || '未設定')}
              </p>
            </div>
            <div class="flex items-center justify-between sm:flex-col sm:items-end gap-1.5 sm:shrink-0 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap">
                <button type="button" id="open-part-roster-btn" class="px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold">👥 ${isArchivedSong ? 'パート割履歴' : 'パート割'}</button>
                <button type="button" id="jump-song-archive-search-btn" class="px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-indigo-100 text-[10px] font-extrabold">🔍 過去検索</button>
              </div>
              ${canEditPartPlan() ? `
                <div class="flex items-center gap-2 flex-wrap">
                  ${isArchivedSong ? '<button type="button" id="restore-cur-song-btn" class="text-[10px] font-extrabold text-amber-300 hover:text-amber-200 underline">🔄 現役に戻す</button>' : '<button type="button" id="archive-cur-song-btn" class="text-[10px] font-bold text-indigo-300 hover:text-white underline">🗂️ 履歴へ</button>'}
                  <button type="button" id="edit-cur-song-btn" class="text-[10px] font-bold text-indigo-200 hover:text-white underline">✏️ 編集</button>
                </div>
              ` : ''}
            </div>
          </div>

          ${sameSuiteSongs.length > 1 ? `
            <div class="pt-1.5 border-t border-white/10 flex items-center gap-1 flex-wrap">
              <span class="text-[9px] font-bold text-indigo-300 shrink-0">📚 組曲内:</span>
              ${sameSuiteSongs.map(ss => {
                const a = getSongAttrs(ss.id);
                const cur = ss.id === song.id;
                return `<button type="button" data-pick-song="${esc(ss.id)}" class="pick-song-btn px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${cur ? 'bg-amber-400 text-navy-950' : 'bg-white/10 hover:bg-white/20 text-indigo-100'}">${a.suiteOrder ? `${a.suiteOrder}. ` : ''}${esc(ss.title)}</button>`;
              }).join('')}
            </div>
          ` : ''}

          ${(songEvents.length || linkedReps.length || safeHttpUrl(repFolderUrl)) ? `
            <div class="pt-1.5 border-t border-white/10 flex items-center gap-1.5 flex-wrap">
              ${songEvents.map(ev => {
                const cd = countdownBadge(daysUntil(ev.date));
                const stgLabels = typeof getSongStageLabelsInEvent === 'function'
                  ? getSongStageLabelsInEvent(ev, song.id)
                  : [];
                const stgText = stgLabels.length ? `【${stgLabels.join('・')}】` : '';
                return `
                  <button type="button" data-jump-ev="${esc(ev.id)}" class="jump-ev-btn px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-extrabold text-white flex items-center gap-1 text-left">
                    <span>🎤 ${esc(ev.name)}${esc(stgText)}</span>
                    <span class="px-1 rounded text-[9px] shrink-0 ${cd.cls}">${cd.text}</span>
                  </button>
                `;
              }).join('')}
              ${safeHttpUrl(repFolderUrl) ? `
                <a href="${esc(safeHttpUrl(repFolderUrl))}" target="_blank" rel="noopener noreferrer"
                  class="px-2 py-0.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold transition">
                  📁 楽譜・音源 ↗
                </a>
              ` : ''}
              ${safeHttpUrl(repRefUrl) ? `
                <a href="${esc(safeHttpUrl(repRefUrl))}" target="_blank" rel="noopener noreferrer"
                  class="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold transition">
                  ▶️ 書庫音源 ↗
                </a>
              ` : ''}
              ${linkedReps.length ? `
                <button type="button" id="jump-song-rep-btn"
                  class="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 text-[10px] font-extrabold transition">
                  🗄️ 書庫詳細 ›
                </button>
              ` : ''}
            </div>
          ` : ''}
        </section>

        ${!nonSingingStaff && typeof ui._renderMobileSongPartHTML === 'function' ? ui._renderMobileSongPartHTML() : ''}

        <!-- 🎧 お手本・上手な参考音源プレイヤー（初期1行バーに圧縮・再生中または展開時のみ詳細表示） -->
        ${combinedRefs.length ? (() => {
          const refsExpanded = Boolean(ui.songRefsExpanded || ui.playingSongRefKey);
          return `
          <section id="song-model-refs-card" class="bg-white rounded-2xl border border-rose-200/90 ${refsExpanded ? 'p-3.5 md:p-4 space-y-2' : 'px-3.5 py-2'} shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <button type="button" id="toggle-song-refs-btn" aria-expanded="${refsExpanded ? 'true' : 'false'}"
                class="flex items-center gap-1.5 min-w-0 flex-1 text-left">
                <span class="text-xs font-extrabold text-slate-900 truncate">🎧 お手本・参考音源</span>
                <span class="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-extrabold shrink-0">${combinedRefs.length}件</span>
                <span class="text-[10px] font-extrabold text-rose-700 shrink-0">${refsExpanded ? '▲ 閉じる' : '▼ 聴く'}</span>
              </button>
              ${canEditPartPlan() ? `
                <button type="button" id="open-song-refs-btn" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[10px] font-extrabold shrink-0 transition">
                  ＋ 管理
                </button>
              ` : ''}
            </div>
            ${refsExpanded ? `
            <div class="space-y-2 pt-1">
              ${combinedRefs.map(ref => {
                const media = ref.media;
                const isPlaying = ui.playingSongRefKey === ref.key;
                const canInline = media.kind === 'iframe' || media.kind === 'audio' || media.kind === 'video';
                return `
                  <div class="p-2.5 rounded-2xl bg-rose-50/40 border border-rose-200/80 space-y-2">
                    <div class="flex items-start justify-between gap-2 flex-wrap">
                      <div class="min-w-0 space-y-0.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="text-xs font-extrabold text-slate-900 break-words">${esc(ref.label)}</span>
                          ${ref.source === 'archive' ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">🗄️ 書庫連動</span>' : ''}
                        </div>
                        ${ref.note ? `<p class="text-[11px] text-slate-600 leading-relaxed break-words">💡 ${esc(ref.note)}</p>` : ''}
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        ${canInline ? `
                          <button type="button" data-song-ref-play="${esc(ref.key)}"
                            class="song-ref-play-btn px-2.5 py-1 rounded-xl ${isPlaying ? 'bg-slate-700 text-white' : 'bg-rose-600 hover:bg-rose-700 text-white'} text-[10px] font-extrabold shadow-sm transition">
                            ${isPlaying ? '⏹️ 閉じる' : '▶️ 聴く'}
                          </button>
                        ` : ''}
                        <a href="${esc(media.openUrl)}" target="_blank" rel="noopener noreferrer"
                          class="px-2 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-indigo-700 text-[10px] font-extrabold">
                          🔗 別タブ
                        </a>
                      </div>
                    </div>
                    ${(isPlaying && media.kind === 'iframe') ? `
                      <div class="aspect-video w-full rounded-xl overflow-hidden border border-slate-300 bg-black">
                        <iframe src="${esc(media.embedUrl)}" class="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                          allowfullscreen loading="lazy"></iframe>
                      </div>
                    ` : ''}
                    ${(isPlaying && media.kind === 'video') ? `
                      <video controls class="w-full max-h-72 rounded-xl bg-black" src="${esc(media.openUrl)}"></video>
                    ` : ''}
                    ${(isPlaying && media.kind === 'audio') ? `
                      <audio controls class="w-full" src="${esc(media.openUrl)}"></audio>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
            ` : ''}
          </section>
          `;
        })() : `
          <section id="song-model-refs-card" class="bg-white rounded-2xl border border-slate-200 px-3.5 py-2 flex items-center justify-between gap-2 shadow-sm">
            <span class="text-[11px] font-bold text-slate-500 truncate">🎧 参考音源：未登録</span>
            ${canEditPartPlan() ? `
              <button type="button" id="empty-add-song-ref-btn" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[10px] font-extrabold shrink-0">
                ＋ 音源を登録
              </button>
            ` : ''}
          </section>
        `}

        <!-- サブタブ（マイルストーン / 課題 / つぶやき）：参考音源再生中の部分更新対象コンテナ -->
        <div id="song-subtab-panel" class="space-y-3.5">
        <div class="bg-white rounded-2xl border border-slate-200 p-1.5 shadow-sm flex items-center gap-1.5 flex-wrap">
          <div class="grid grid-cols-3 gap-1 flex-1 min-w-0">
            <button type="button" data-song-dtab="milestones"
              class="song-dtab-btn min-h-[44px] py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold transition flex flex-col items-center justify-center leading-tight gap-0.5 ${songSubTab === 'milestones' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}">
              <span class="whitespace-nowrap">🚩 マイルストーン</span>
              <span class="text-[10px] opacity-85 whitespace-nowrap">${(() => {
                const subAll = milestones.flatMap(m => Array.isArray(m.children) ? m.children : []);
                const subDone = subAll.filter(c => c.done).length;
                return subAll.length ? `${doneMsCount}/${milestones.length}・子${subDone}/${subAll.length}` : `親${doneMsCount}/${milestones.length}`;
              })()}</span>
            </button>
            <button type="button" data-song-dtab="tasks"
              class="song-dtab-btn min-h-[44px] py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold transition flex flex-col items-center justify-center leading-tight gap-0.5 ${songSubTab === 'tasks' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}">
              <span class="whitespace-nowrap">✅ 課題</span>
              <span class="text-[10px] opacity-85 whitespace-nowrap">(${openSongTasksCount})</span>
            </button>
            <button type="button" data-song-dtab="memos"
              class="song-dtab-btn min-h-[44px] py-1.5 px-1.5 rounded-xl text-[11px] font-extrabold transition flex flex-col items-center justify-center leading-tight gap-0.5 ${songSubTab === 'memos' ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}">
              <span class="whitespace-nowrap">💭 つぶやき</span>
              <span class="text-[10px] opacity-85 whitespace-nowrap">(${allIssues.length})</span>
            </button>
          </div>
          ${(!isArchivedSong && songSubTab !== 'memos') ? `<button type="button" class="song-quick-record-trigger w-full sm:w-auto min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold shrink-0 text-center">✏️ つぶやく</button>` : ''}
        </div>

        ${songSubTab === 'milestones' ? (() => {
          const maxParentCap = typeof MAX_PARENT_MILESTONES_PER_SONG === 'number' ? MAX_PARENT_MILESTONES_PER_SONG : 3;
          const allSubs = milestones.flatMap(m => Array.isArray(m.children) ? m.children : []);
          const doneSubCount = allSubs.filter(c => c.done).length;
          const completedRetroList = [
            ...milestones.filter(m => m.done).map(m => ({ ...m, isSub: false, parentLabel: '' })),
            ...milestones.flatMap(m => (Array.isArray(m.children) ? m.children : []).filter(c => c.done).map(c => ({ ...c, isSub: true, parentLabel: m.label })))
          ].sort((a, b) => String(b.done_at || b.due).localeCompare(String(a.done_at || a.due)));
          const activeMsCnt = milestones.filter(m => !m.done).length;
          const overParentCap = !isArchivedSong && activeMsCnt > maxParentCap;
          const redCnt = (!isArchivedSong && typeof tkSongReducibleCount === 'function') ? tkSongReducibleCount(song.id, 'pillar', 'hierarchy') : 0;

          const renderTaskCheckRows = (tasksArr, linkedArr) => `
            ${tasksArr.map(t => {
              const tDone = t.status === 'done';
              const canThisTask = !isArchivedSong && (typeof canToggleMusicalTask === 'function' ? canToggleMusicalTask(t, { isArchivedSong }) : (!isArchivedSong && canEditPartPlan()));
              return `
                <div class="flex items-start gap-2 bg-white/90 px-2.5 py-2 rounded-xl border border-slate-200/80 ${tDone ? 'opacity-70' : ''}">
                  <button type="button" data-song-toggle-task="${esc(t.id)}" ${canThisTask ? '' : 'disabled'} aria-label="課題の完了を切替"
                    class="song-toggle-task-btn w-6 h-6 rounded-lg hover:bg-emerald-50 flex items-center justify-center shrink-0">
                    <span class="w-5 h-5 rounded border flex items-center justify-center text-[10px] font-extrabold ${tDone ? 'bg-emerald-600 border-emerald-600 text-white' : (canThisTask ? 'bg-white border-emerald-400 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}">✓</span>
                  </button>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1 flex-wrap">
                      ${t.measure ? `<span class="px-1 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">${esc(t.measure)}小節</span>` : ''}
                      ${(t.tags || []).map(tag => `<span class="px-1 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">${esc(tag)}</span>`).join('')}
                    </div>
                    <p class="text-[11px] font-bold text-slate-800 mt-0.5 break-words ${tDone ? 'line-through text-slate-500' : ''}">${esc(t.title)}</p>
                  </div>
                </div>
              `;
            }).join('')}
            ${linkedArr.map(li => `
              <p class="text-[11px] text-slate-700 bg-white/80 px-2 py-1 rounded-xl border border-slate-200/80 break-words">
                <span class="font-extrabold text-indigo-800">${esc(li.badge || '全体')}</span> ${esc(li.summary)}
              </p>
            `).join('')}
          `;

          return `
        ${completedRetroList.length ? `<details class="bg-white rounded-3xl border border-emerald-200 p-4 shadow-sm">
          <summary class="text-xs font-extrabold text-emerald-900 cursor-pointer">📖 達成した課題の振り返り（この曲で気をつけること）</summary>
          <ul class="mt-2 space-y-2">${completedRetroList.map(m => {
            const msTasks = songTasks.filter(t => t.milestone_id === m.id);
            const doneDateStr = typeof toLocalDateISO === 'function' ? toLocalDateISO(m.done_at || m.due || '') : String(m.done_at || m.due || '').slice(0, 10);
            return `<li class="text-[11px] text-slate-700"><span class="font-extrabold text-slate-900">✅ ${m.isSub ? `↳ [${esc(m.parentLabel)}] ` : ''}${esc(m.label)}</span> <span class="text-slate-400">${esc(doneDateStr)}</span>${msTasks.map(t => `<br><span class="text-slate-600">・${t.measure ? `${esc(t.measure)}小節 ` : ''}${esc(t.title)}</span>`).join('')}${(Array.isArray(m.linkedIssues) ? m.linkedIssues : []).map(li => `<br><span class="text-slate-600">・${esc(li.badge || '全体')} ${esc(li.summary)}</span>`).join('')}</li>`;
          }).join('')}</ul>
        </details>` : ''}

        <!-- 目標マイルストーン（親最大3枠 ＋ 配下の小マイルストーン階層） -->
        <section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h3 class="text-xs font-extrabold text-slate-900">🚩 ${isArchivedSong ? '目標マイルストーン履歴' : '目標マイルストーン（最大3枠）'}</h3>
              <span class="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 text-[10px] font-extrabold">親 ${doneMsCount}/${milestones.length}枠${allSubs.length ? ` ・ 小目標 ${doneSubCount}/${allSubs.length}` : ''} 達成</span>
              ${overParentCap ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-950 text-[10px] font-extrabold">⚠️ 親${activeMsCnt}件→3枠へ整理推奨</span>` : ''}
            </div>
            ${(!isArchivedSong && canEditPartPlan()) ? `
              <div class="flex items-center gap-1.5 flex-wrap">
                ${(activeMsCnt >= 2 || allSubs.length >= 2 || redCnt > 0) ? `<button type="button" id="consolidate-ms-btn" class="px-2.5 py-1 rounded-xl ${overParentCap ? 'bg-amber-400 hover:bg-amber-300 border-amber-500 text-navy-950 shadow-sm' : 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-950'} border text-[10px] font-extrabold shrink-0">🧹 3枠＋小目標に整理${redCnt > 0 ? ` (${redCnt}件)` : ''}</button>` : ''}
                <button type="button" id="add-ms-btn" class="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold shrink-0">＋ ${activeMsCnt >= maxParentCap ? '小目標を追加' : '目標を追加'}</button>
              </div>
            ` : ''}
          </div>

          ${milestones.length ? `
            <div class="space-y-2.5">
              ${milestones.map(ms => {
                const hasDue = Boolean(ms.due);
                const cd = hasDue ? countdownBadge(daysUntil(ms.due)) : null;
                const linked = Array.isArray(ms.linkedIssues) ? ms.linkedIssues : [];
                const subs = Array.isArray(ms.children) ? ms.children : [];
                const subIdSet = new Set(subs.map(c => c.id));
                const subDoneCnt = subs.filter(c => c.done).length;
                const directTasks = songTasks
                  .filter(t => t.milestone_id === ms.id)
                  .sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999));
                const totalMsTasks = subs.length
                  ? songTasks.filter(t => t.milestone_id === ms.id || subIdSet.has(t.milestone_id))
                  : directTasks;
                const totalMsTaskDone = totalMsTasks.filter(t => t.status === 'done').length;
                const directTaskDone = directTasks.filter(t => t.status === 'done').length;
                const readableHistoryMode = isArchivedSong;
                return `
                  <div class="p-3 rounded-2xl border ${ms.done ? (readableHistoryMode ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200 opacity-75') : (readableHistoryMode ? 'bg-slate-50 border-slate-200' : 'bg-emerald-50/40 border-emerald-200')} space-y-2">
                    <div class="flex items-start gap-2 min-w-0">
                      <button type="button" data-toggle-ms="${esc(ms.id)}" ${(canEditPartPlan() && !isArchivedSong) ? '' : 'disabled'} aria-label="親目標の達成を切替"
                        class="toggle-ms-btn w-7 h-7 -mt-0.5 -ml-0.5 rounded-lg hover:bg-emerald-100/70 flex items-center justify-center shrink-0">
                        <span class="w-5 h-5 rounded-lg border flex items-center justify-center text-xs font-extrabold ${ms.done ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-emerald-300 text-transparent'}">✓</span>
                      </button>
                      <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold">🚩 親目標</span>
                          <span class="text-[10px] font-extrabold text-slate-600">📅 ${hasDue ? `${formatShortDate(ms.due)}締切` : '期日未定'}</span>
                          ${ms.done
                            ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✅ 達成済' + (ms.done_at ? ' ' + formatShortDate(ms.done_at) : '') + '</span>'
                            : (readableHistoryMode
                                ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[9px] font-extrabold">当時未完</span>'
                                : (cd ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${cd.cls}">${cd.text}</span>` : ''))}
                          ${subs.length ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">小目標 ${subDoneCnt}/${subs.length}</span>` : ''}
                          ${totalMsTasks.length ? `<span class="px-1.5 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">課題 ${totalMsTaskDone}/${totalMsTasks.length} 完了</span>` : ''}
                        </div>
                        <p class="text-xs font-extrabold text-slate-900 mt-0.5 break-words ${(ms.done && !readableHistoryMode) ? 'line-through text-slate-500' : ''}">${esc(ms.label)}</p>
                        ${ms.description ? `<p class="text-[11px] text-slate-600 mt-0.5 whitespace-pre-wrap break-words">${esc(ms.description)}</p>` : ''}
                      </div>
                    </div>
                    ${(!isArchivedSong && canEditPartPlan()) ? `
                      <div class="pt-1.5 border-t border-emerald-200/60 flex items-center justify-end gap-1.5 flex-wrap">
                        ${!ms.done ? `<button type="button" data-add-sub-ms="${esc(ms.id)}" class="add-sub-ms-btn min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50">＋小目標</button>` : ''}
                        <button type="button" data-edit-ms="${esc(ms.id)}" aria-label="目標を編集" class="edit-ms-btn min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-50 border border-indigo-200/70 bg-white">✏️ 編集</button>
                        <button type="button" data-del-ms="${esc(ms.id)}" class="del-ms-btn min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold text-rose-700 hover:bg-rose-50 border border-rose-200/70 bg-white">削除</button>
                      </div>
                    ` : ''}
                    ${subs.length ? `
                      <details class="pl-2.5 sm:pl-4 pt-1.5 border-t border-emerald-200/70">
                        <summary class="text-[10px] font-extrabold text-indigo-900 cursor-pointer select-none py-0.5">↳ 小マイルストーン（${subDoneCnt}/${subs.length} 達成）</summary>
                        <div class="mt-1.5 space-y-1.5">
                        ${subs.map(sub => {
                          const subLinked = Array.isArray(sub.linkedIssues) ? sub.linkedIssues : [];
                          const subTasks = songTasks
                            .filter(t => t.milestone_id === sub.id)
                            .sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999));
                          const subTaskDone = subTasks.filter(t => t.status === 'done').length;
                          return `
                            <div class="p-2.5 rounded-xl border ${sub.done ? (readableHistoryMode ? 'bg-white border-emerald-200' : 'bg-slate-50 border-slate-200 opacity-75') : 'bg-white border-emerald-200/90'} space-y-1.5">
                              <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                                <div class="flex items-start gap-2 min-w-0 flex-1">
                                  <button type="button" data-toggle-ms="${esc(sub.id)}" ${(canEditPartPlan() && !isArchivedSong) ? '' : 'disabled'} aria-label="小目標の達成を切替"
                                    class="toggle-ms-btn w-6 h-6 -mt-0.5 -ml-0.5 rounded-lg hover:bg-emerald-50 flex items-center justify-center shrink-0">
                                    <span class="w-4 h-4 rounded border flex items-center justify-center text-[10px] font-extrabold ${sub.done ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-emerald-400 text-transparent'}">✓</span>
                                  </button>
                                  <div class="min-w-0 flex-1">
                                    <div class="flex items-center gap-1.5 flex-wrap">
                                      <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">↳ 小目標</span>
                                      ${sub.due ? `<span class="text-[10px] font-bold text-slate-500">📅 ${formatShortDate(sub.due)}</span>` : ''}
                                      ${subTasks.length ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[9px] font-extrabold">課題 ${subTaskDone}/${subTasks.length}</span>` : ''}
                                      ${sub.done ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✅ 達成済</span>' : ''}
                                    </div>
                                    <p class="text-xs font-extrabold text-slate-900 mt-0.5 break-words ${(sub.done && !readableHistoryMode) ? 'line-through text-slate-500' : ''}">${esc(sub.label)}</p>
                                    ${sub.description ? `<p class="text-[10px] text-slate-600 mt-0.5 whitespace-pre-wrap break-words">${esc(sub.description)}</p>` : ''}
                                  </div>
                                </div>
                                ${(!isArchivedSong && canEditPartPlan()) ? `
                                  <div class="flex items-center justify-end gap-1.5 shrink-0">
                                    <button type="button" data-edit-ms="${esc(sub.id)}" class="edit-ms-btn min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-50 border border-indigo-200/70 bg-white flex items-center justify-center" aria-label="小目標を編集">✏️ 編集</button>
                                    <button type="button" data-del-ms="${esc(sub.id)}" class="del-ms-btn min-h-[36px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold text-rose-600 hover:bg-rose-50 border border-rose-200/70 bg-white">削除</button>
                                  </div>
                                ` : ''}
                              </div>
                              ${(subTasks.length || subLinked.length) ? `
                                <details class="pl-2.5 sm:pl-6">
                                  <summary class="text-[10px] font-extrabold text-emerald-800 cursor-pointer select-none py-0.5">
                                    課題（${subTasks.length ? `${subTaskDone}/${subTasks.length} 完了` : `${subLinked.length}件`}）
                                  </summary>
                                  <div class="mt-1 space-y-1">
                                    ${renderTaskCheckRows(subTasks, subLinked)}
                                  </div>
                                </details>
                              ` : ''}
                            </div>
                          `;
                        }).join('')}
                        </div>
                      </details>
                    ` : ''}
                    ${(directTasks.length || linked.length) ? `
                      <details class="pl-2.5 sm:pl-6">
                        <summary class="text-[10px] font-extrabold text-emerald-900 cursor-pointer select-none py-0.5">
                          ${subs.length ? '親目標に直接紐づく課題' : '紐づく課題'}（${directTasks.length ? `${directTaskDone}/${directTasks.length} 完了` : `${linked.length}件`}）
                        </summary>
                        <div class="mt-1 space-y-1">
                          ${renderTaskCheckRows(directTasks, linked)}
                        </div>
                      </details>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-center text-xs text-slate-400 py-3">登録された目標マイルストーンはありません</p>'}
          ${(() => {
            const unMsTasks = songTasks.filter(t => !t.milestone_id).sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999));
            if (!unMsTasks.length) return '';
            const unDone = unMsTasks.filter(t => t.status === 'done').length;
            const canToggleTask = !isArchivedSong && canEditPartPlan();
            return `
              <details class="mt-2 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <summary class="text-[11px] font-extrabold text-slate-700 cursor-pointer select-none">📌 その他の課題（未割当・${unDone}/${unMsTasks.length} 完了）</summary>
                <div class="mt-2 space-y-1.5">
                  ${unMsTasks.map(t => {
                    const tDone = t.status === 'done';
                    const canThisTask = !isArchivedSong && (typeof canToggleMusicalTask === 'function' ? canToggleMusicalTask(t, { isArchivedSong }) : canToggleTask);
                    return `
                      <div class="flex items-start gap-2 bg-white px-2.5 py-2 rounded-xl border border-slate-200 ${tDone ? 'opacity-70' : ''}">
                        <button type="button" data-song-toggle-task="${esc(t.id)}" ${canThisTask ? '' : 'disabled'} aria-label="課題の完了を切替"
                          class="song-toggle-task-btn w-6 h-6 rounded-lg hover:bg-emerald-50 flex items-center justify-center shrink-0">
                          <span class="w-5 h-5 rounded border flex items-center justify-center text-[10px] font-extrabold ${tDone ? 'bg-emerald-600 border-emerald-600 text-white' : (canThisTask ? 'bg-white border-emerald-400 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}">✓</span>
                        </button>
                        <div class="min-w-0 flex-1">
                          <div class="flex items-center gap-1 flex-wrap">
                            ${t.measure ? `<span class="px-1 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">${esc(t.measure)}小節</span>` : ''}
                            ${(t.tags || []).map(tag => `<span class="px-1 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">${esc(tag)}</span>`).join('')}
                          </div>
                          <p class="text-[11px] font-bold text-slate-800 mt-0.5 break-words ${tDone ? 'line-through text-slate-500' : ''}">${esc(t.title)}</p>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </details>
            `;
          })()}
        </section>
        `;
        })() : ''}

        ${songSubTab === 'tasks' ? `
        <section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-xs font-extrabold text-slate-900">✅ この曲の課題（未完了 ${openSongTasksCount}件 / 全${songTasks.length}件）</h3>
            <button type="button" id="jump-song-tasks-btn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shrink-0">🧹 課題整理・AI提案を開く ›</button>
          </div>
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="inline-flex bg-slate-100 p-0.5 rounded-xl">
              <button type="button" data-stask-sort="measure" class="stask-sort-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${songTaskSort === 'measure' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}">📐 小節順</button>
              <button type="button" data-stask-sort="tag" class="stask-sort-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${songTaskSort === 'tag' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">🏷️ 分野別</button>
            </div>
            <div class="inline-flex bg-slate-100 p-0.5 rounded-xl">
              <button type="button" data-stask-status="open" class="stask-status-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${songTaskStatus === 'open' ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-500'}">未完了(${openSongTasksCount})</button>
              <button type="button" data-stask-status="done" class="stask-status-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${songTaskStatus === 'done' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500'}">完了済(${songTasks.length - openSongTasksCount})</button>
              <button type="button" data-stask-status="all" class="stask-status-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${songTaskStatus === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}">すべて(${songTasks.length})</button>
            </div>
          </div>
          ${filteredSongTasks.length ? (
            songTaskSort === 'tag'
              ? (() => {
                  const tagGroups = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
                  const placed = new Set();
                  const sections = [];
                  tagGroups.forEach(tag => {
                    const list = filteredSongTasks.filter(t => !placed.has(t.id) && Array.isArray(t.tags) && t.tags.includes(tag));
                    if (!list.length) return;
                    list.forEach(t => placed.add(t.id));
                    sections.push(`<div class="space-y-1.5 pt-1"><h4 class="text-xs font-extrabold text-indigo-900">${esc(tag)}（${list.length}）</h4>${list.map(t => renderSongTaskItemHTML(t, isArchivedSong)).join('')}</div>`);
                  });
                  const rest = filteredSongTasks.filter(t => !placed.has(t.id));
                  if (rest.length) {
                    sections.push(`<div class="space-y-1.5 pt-1"><h4 class="text-xs font-extrabold text-slate-700">未分類・その他（${rest.length}）</h4>${rest.map(t => renderSongTaskItemHTML(t, isArchivedSong)).join('')}</div>`);
                  }
                  return sections.join('');
                })()
              : `<div class="space-y-2">${filteredSongTasks.map(t => renderSongTaskItemHTML(t, isArchivedSong)).join('')}</div>`
          ) : `<p class="text-center text-xs text-slate-400 py-5">該当する課題はありません（「課題整理・AI提案を開く」からつぶやきを課題にまとめられます）</p>`}
        </section>
        ` : ''}

        ${songSubTab === 'memos' ? (() => {
          const memoFilterOpen = Boolean(ui.songMemoFilterOpen);
          const memoFilterActiveCnt = (ui.songIssueFilter !== 'all_view' ? 1 : 0) + (issueStatusMode !== 'all' ? 1 : 0) + (issueSortMode !== 'measure' ? 1 : 0);
          return `
        <!-- この曲のつぶやき・録音履歴（2階層UI：絞込折りたたみ＋タップ詳細モーダル） -->
        <section class="bg-white rounded-3xl border border-slate-200 p-3.5 md:p-4 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-xs font-extrabold text-slate-900">💭 ${isArchivedSong ? 'この曲のつぶやき履歴' : 'この曲のつぶやき'}（${shownIssues.length}/${allIssues.length}件）</h3>
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" id="toggle-song-memo-filter-btn" aria-expanded="${memoFilterOpen ? 'true' : 'false'}"
                class="px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold transition ${memoFilterOpen || memoFilterActiveCnt ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'}">
                ⚙️ 絞込・並替${memoFilterActiveCnt ? ` (${memoFilterActiveCnt})` : ''} ${memoFilterOpen ? '▲' : '▼'}
              </button>
              ${!isArchivedSong ? `<button type="button" id="song-quick-record-btn" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shrink-0">✏️ つぶやく</button>` : ''}
            </div>
          </div>

          <div class="${memoFilterOpen ? 'pt-2 border-t border-slate-100 space-y-2' : 'hidden'}">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="inline-flex bg-slate-100 p-0.5 rounded-xl">
                <button type="button" data-sissue-sort="measure" class="sissue-sort-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueSortMode === 'measure' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}">📐 小節順</button>
                <button type="button" data-sissue-sort="timeline" class="sissue-sort-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueSortMode === 'timeline' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">🕒 新しい順</button>
                <button type="button" data-sissue-sort="chronological" class="sissue-sort-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueSortMode === 'chronological' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">📅 古い順</button>
              </div>
              <div class="inline-flex bg-slate-100 p-0.5 rounded-xl">
                <button type="button" data-sissue-status="all" class="sissue-status-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueStatusMode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}">すべて(${partFilteredIssues.length})</button>
                <button type="button" data-sissue-status="open" class="sissue-status-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueStatusMode === 'open' ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-500'}">未解決(${openIssuesCount})</button>
                <button type="button" data-sissue-status="cleared" class="sissue-status-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${issueStatusMode === 'cleared' ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-500'}">✓解決済(${clearedIssuesCount})</button>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" data-sfilter="all_view" class="sfilter-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${ui.songIssueFilter === 'all_view' ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'}">全パート(${allIssues.length})</button>
              <button type="button" data-sfilter="__all__" class="sfilter-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${ui.songIssueFilter === '__all__' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}">🏫 全体</button>
              ${existingGroups.map(grp => `
                <button type="button" data-sfilter="${esc(grp)}" class="sfilter-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${ui.songIssueFilter === grp ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-600'}">🎵 ${esc(grp)}</button>
              `).join('')}
            </div>
          </div>

          ${db.songMemoLoadState?.[song.id] === 'error' ? `
            <div class="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-bold text-rose-800">⚠️ ${esc(db.songMemoLoadError?.[song.id] || '過去のつぶやき履歴を取得できませんでした')}</span>
              <button type="button" id="retry-song-memos-btn" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shrink-0">🔄 再試行する</button>
            </div>
          ` : (db.songMemoLoadState?.[song.id] === 'loading' ? `
            <p class="text-xs font-bold text-indigo-700 px-1 animate-pulse">⏳ 過去のつぶやき履歴を読み込んでいます…</p>
          ` : '')}

          <div class="grid grid-cols-1 xl:grid-cols-2 gap-2 items-start">
            ${shownIssues.length ? shownIssues.map(m => {
              const isCleared = m.status === 'cleared';
              const isPersonalMemo = m.scope === 'personal';
              const isAdvisorOnlyMemo = m.scope === 'advisor_only';
              const scopeBadgeCls = isAdvisorOnlyMemo
                ? 'bg-rose-100 text-rose-900 border border-rose-300'
                : (isPersonalMemo
                  ? 'bg-slate-200 text-slate-700'
                  : (m.scope === 'all' ? 'bg-indigo-50 text-indigo-800' : 'bg-violet-50 text-violet-800'));
              const scopeBadgeText = isAdvisorOnlyMemo ? '🔒 顧問のみ' : (isPersonalMemo ? '👤 個人' : (m.target_part || '全体'));
              const keepReadable = isArchivedSong || issueStatusMode === 'cleared';
              const pracIso = String(m.practice_date || '').slice(0, 10);
              const hasAudio = Boolean(m.audio_url);
              const hasAtts = typeof getMemoAttachments === 'function' && getMemoAttachments(m.id).length > 0;
              const authorStr = typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(m.author_id, m.author_name) : m.author_name;
              return `
                <article data-open-song-memo="${esc(m.id)}" role="button" tabindex="0"
                  class="song-memo-card p-3 rounded-2xl border cursor-pointer transition ${(isCleared && !keepReadable) ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-slate-50/70 hover:bg-white border-slate-200'} space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span class="px-2 py-0.5 rounded-lg bg-navy-900 text-amber-300 text-[10px] font-extrabold shrink-0">${esc(parseMeasureInfo(m.section).badge)}</span>
                      <span class="px-2 py-0.5 rounded-lg ${scopeBadgeCls} text-[10px] font-extrabold truncate max-w-[110px]">${esc(scopeBadgeText)}</span>
                      ${m.pinned ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">⭐</span>' : ''}
                      ${isCleared ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✓</span>' : ''}
                    </div>
                    <div class="flex items-center gap-1 shrink-0 text-[10px]">
                      ${hasAudio ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-extrabold">🎙️</span>' : ''}
                      ${hasAtts ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-extrabold">📎</span>' : ''}
                      <span class="text-slate-400 font-bold">${formatShortDate(pracIso || m.practice_date)}</span>
                      <span class="text-slate-400 text-xs font-extrabold">›</span>
                    </div>
                  </div>
                  <p class="text-xs font-bold text-slate-800 leading-snug line-clamp-2 break-words ${(isCleared && !keepReadable) ? 'line-through text-slate-500' : ''}">${esc(m.summary || m.raw_text)}</p>
                  <p class="text-[10px] font-bold text-slate-400 truncate">${esc(authorStr)}</p>
                </article>
              `;
            }).join('') : (db.songMemoLoadState?.[song.id] === 'loading'
              ? '<p class="xl:col-span-2 text-center text-xs text-slate-400 py-4 animate-pulse">過去のつぶやきを確認中…</p>'
              : (db.songMemoLoadState?.[song.id] === 'error'
                  ? '<p class="xl:col-span-2 text-center text-xs text-rose-600 py-4">通信エラーのため全件を表示できていません（「再試行する」を押してください）</p>'
                  : '<p class="xl:col-span-2 text-center text-xs text-slate-400 py-4">該当するつぶやきはありません</p>'))}
          </div>
        </section>
        ${typeof memoGoalGroupsHTML === 'function' ? memoGoalGroupsHTML(song.id) : ''}
        `;
        })() : ''}
        </div>
      </div>
    </div>
  `;
}

/**
 * 参考音源（YouTube/Drive/MP3）がインライン再生中の場合はヘッダーを壊さず下部サブタブ領域のみ部分更新する
 */
function rerenderSongSubtabOrFull() {
  if (ui.tab === 'songs' && ui.playingSongRefKey && !ui.playingMemoId) {
    const panel = document.getElementById('song-subtab-panel');
    if (panel) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderSongsView();
      const freshPanel = tmp.querySelector('#song-subtab-panel');
      if (freshPanel) {
        panel.innerHTML = freshPanel.innerHTML;
        bindSongsEvents({ subtabOnly: true });
        return;
      }
    }
  }
  renderView();
}
window.rerenderSongSubtabOrFull = rerenderSongSubtabOrFull;

function renderSongTaskItemHTML(t, isArchivedSong) {
  const done = t.status === 'done';
  const edit = !isArchivedSong && (typeof canToggleMusicalTask === 'function' ? canToggleMusicalTask(t, { isArchivedSong }) : canEditPartPlan());
  const ms = t.milestone_id ? (db.milestones || []).find(m => m.id === t.milestone_id) : null;
  const metaParts = [
    t.measure ? `${t.measure}小節` : '',
    ...(Array.isArray(t.tags) ? t.tags.slice(0, 2) : []),
    ms ? `🚩 ${typeof tkFormatMsBadgeLabel === 'function' ? tkFormatMsBadgeLabel(ms) : ms.title}` : ''
  ].filter(Boolean);
  return `
    <div data-open-song-task="${esc(t.id)}" role="button" tabindex="0"
      class="song-task-card p-2.5 rounded-2xl border cursor-pointer transition ${done ? 'bg-slate-50 border-slate-200 opacity-75' : 'bg-slate-50/70 hover:bg-white border-slate-200'} flex items-center gap-2">
      <button type="button" data-song-toggle-task="${esc(t.id)}" ${edit ? '' : 'disabled'}
        class="song-toggle-task-btn w-5 h-5 rounded-lg border flex items-center justify-center text-xs font-extrabold shrink-0 ${done ? 'bg-emerald-600 border-emerald-600 text-white' : (edit ? 'bg-white border-emerald-300 text-transparent' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}">✓</button>
      <div class="min-w-0 flex-1 space-y-0.5">
        <p class="text-xs font-extrabold text-slate-900 truncate ${done ? 'line-through text-slate-500' : ''}">${esc(t.title)}</p>
        ${metaParts.length ? `<p class="text-[10px] font-bold text-slate-500 truncate">${esc(metaParts.join(' ・ '))}</p>` : ''}
      </div>
      <span class="text-slate-400 text-sm font-extrabold shrink-0">›</span>
    </div>
  `;
}

async function openSongTaskDetailFallbackModal(taskId) {
  if (typeof tkOpenTaskDetailModal !== 'function' && typeof ensureTabScriptsLoaded === 'function') {
    await ensureTabScriptsLoaded('tasks');
  }
  if (typeof tkOpenTaskDetailModal === 'function') {
    tkOpenTaskDetailModal(taskId);
    return;
  }
  const t = (db.tasks || []).find(x => x.id === taskId);
  if (!t || typeof openModal !== 'function') return;
  openModal(`
    <div class="space-y-3">
      <div class="flex items-start justify-between gap-2">
        <h3 class="text-sm font-extrabold text-slate-900 break-words">${esc(t.title)}</h3>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>
      ${t.detail ? `<p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words p-3 rounded-2xl bg-slate-50 border border-slate-200">${esc(t.detail)}</p>` : '<p class="text-xs text-slate-400">詳細はありません</p>'}
    </div>
  `);
}

function bindSongsEvents(opts = {}) {
  const subtabOnly = Boolean(opts && opts.subtabOnly);
  const scopeSongs = getSongsForCurrentScope();
  const song = scopeSongs.find(s => s.id === ui.selectedSongId)
    || (db.songs || []).find(s => s.id === ui.selectedSongId)
    || scopeSongs[0]
    || null;

  if (!subtabOnly) {
  document.getElementById('empty-add-song-btn')?.addEventListener('click', () => openSongFormModal(null));
  document.getElementById('open-song-mgr-btn')?.addEventListener('click', () => openSongManagerModal());
  document.getElementById('toggle-song-selector-btn')?.addEventListener('click', () => {
    const cur = typeof ui.songSelectorCollapsed === 'boolean'
      ? ui.songSelectorCollapsed
      : (window.innerWidth < 1024);
    ui.songSelectorCollapsed = !cur;
    renderView();
  });

  document.querySelectorAll('.song-scope-btn').forEach(b => b.addEventListener('click', () => {
    const nextScope = b.dataset.songScope || 'active';
    ui.songListScope = nextScope;
    const pool = nextScope === 'archived'
      ? (typeof getArchivedSongs === 'function' ? getArchivedSongs() : (db.songs || []).filter(s => s.active === false))
      : (nextScope === 'all' ? (db.songs || []) : getActiveSongs());
    if (!pool.some(s => s.id === ui.selectedSongId)) {
      const sorted = (ui.songSortMode || 'suite') === 'suite' ? sortSongsBySuite(pool) : pool;
      ui.selectedSongId = sorted[0]?.id || '';
    }
    ui.songIssueFilter = 'all_view';
    renderView();
  }));

  document.querySelectorAll('.song-sort-btn').forEach(b => b.addEventListener('click', () => {
    ui.songSortMode = b.dataset.songSort;
    renderView();
  }));

  document.querySelectorAll('.pick-song-btn').forEach(b => b.addEventListener('click', () => {
    const targetId = b.dataset.pickSong;
    const targetObj = (db.songs || []).find(s => s.id === targetId);
    ui.selectedSongId = targetId;
    if (targetObj && ui.songListScope !== 'all') {
      ui.songListScope = targetObj.active === false ? 'archived' : 'active';
    }
    ui.songIssueFilter = 'all_view';
    if (window.innerWidth < 1024) {
      ui.songSelectorCollapsed = true;
    }
    renderView();
  }));

  document.querySelectorAll('.jump-ev-btn').forEach(b => b.addEventListener('click', () => {
    ui.selectedEventId = b.dataset.jumpEv;
    ui.tab = 'events';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  // 直近300件より過去の曲別つぶやき・録音履歴をオンデマンドで自動補完（#15 読込中・エラー・再試行状態も反映）
  if (song && typeof ensureSongMemosLoaded === 'function') {
    ensureSongMemosLoaded(song.id).then(res => {
      if (res && ui.tab === 'songs' && ui.selectedSongId === song.id) {
        rerenderSongSubtabOrFull();
      }
    });
  }

  document.getElementById('jump-song-archive-search-btn')?.addEventListener('click', () => {
    if (!song) return;
    ui.diarySubTab = 'search';
    ui.searchSongId = song.id;
    ui.searchShowCleared = true;
    ui.tab = 'diary';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('restore-cur-song-btn')?.addEventListener('click', async e => {
    if (!sb || !song || !canEditPartPlan()) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const updRes = await sb.from('songs').update({ active: true, updated_at: new Date().toISOString() }).eq('id', song.id).select('id');
      if (updRes.error) { showToast(updRes.error.message, 'error'); btn.disabled = false; return; }
      assertAffectedRows(updRes, 1, '曲が見つからないか、更新の権限がありません');
      song.active = true;
      if (ui.songListScope === 'archived') ui.songListScope = 'active';
      renderView();
      showToast(`🎼『${song.title}』を現在取り組み中の曲に戻しました`, 'success');
    } catch (err) {
      btn.disabled = false;
      showToast(`更新エラー：${err?.message || err}`, 'error');
    }
  });

  document.getElementById('archive-cur-song-btn')?.addEventListener('click', async e => {
    if (!sb || !song || !canEditPartPlan()) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const updRes = await sb.from('songs').update({ active: false, updated_at: new Date().toISOString() }).eq('id', song.id).select('id');
      if (updRes.error) { showToast(updRes.error.message, 'error'); btn.disabled = false; return; }
      assertAffectedRows(updRes, 1, '曲が見つからないか、更新の権限がありません');
      song.active = false;
      ui.songListScope = 'archived';
      renderView();
      showToast(`🗂️『${song.title}』を過去の曲（アーカイブ履歴）へ移しました`, 'info');
    } catch (err) {
      btn.disabled = false;
      showToast(`更新エラー：${err?.message || err}`, 'error');
    }
  });

  document.getElementById('open-part-roster-btn')?.addEventListener('click', () => {
    if (song) openPartRosterModal(song);
  });
  document.querySelectorAll('.open-part-roster-trigger').forEach(btn => btn.addEventListener('click', () => {
    if (song) openPartRosterModal(song);
  }));

  document.getElementById('edit-cur-song-btn')?.addEventListener('click', () => {
    if (song) openSongFormModal(song);
  });

  document.getElementById('toggle-song-refs-btn')?.addEventListener('click', () => {
    const cur = Boolean(ui.songRefsExpanded || ui.playingSongRefKey);
    ui.songRefsExpanded = !cur;
    if (!ui.songRefsExpanded) ui.playingSongRefKey = '';
    renderView();
  });
  document.getElementById('open-song-refs-btn')?.addEventListener('click', () => {
    if (song) openSongReferencesModal(song);
  });
  document.getElementById('empty-add-song-ref-btn')?.addEventListener('click', () => {
    if (song) openSongReferencesModal(song);
  });
  document.querySelectorAll('.song-ref-play-btn').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.songRefPlay || '';
    const nextKey = ui.playingSongRefKey === key ? '' : key;
    ui.playingSongRefKey = nextKey;
    // 参考音源とつぶやき録音の同時二重再生を防止
    if (nextKey) ui.playingMemoId = '';
    renderView();
  }));

  document.getElementById('jump-song-rep-btn')?.addEventListener('click', () => {
    if (!song) return;
    const linked = typeof findRepertoireEntriesForSong === 'function' ? findRepertoireEntriesForSong(song) : [];
    ui.repUsage = 'all';
    ui.repVoicing = 'all';
    ui.repAccomp = 'all';
    ui.repSuite = '';
    ui.repComposer = '';
    ui.repOnlySheet = false;
    ui.repOnlyPracticeAudio = false;
    ui.repOnlyRefAudio = false;
    ui.repQuery = linked[0]?.title || song.title || '';
    ui.tab = 'repertoire';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // 担当パート1行ピルの「変更 / 閉じる」開閉トグル
  document.querySelectorAll('.toggle-my-part-edit-btn').forEach(b => b.addEventListener('click', () => {
    ui.songPartEditOpen = !ui.songPartEditOpen;
    renderView();
  }));

  // 自分の曲別担当パート保存（再タップで未選択へ戻せる＆連打保護）
  const partBtns = document.querySelectorAll('.my-song-part-btn');
  partBtns.forEach(b => b.addEventListener('click', async () => {
    if (!sb || !song || !currentUser) return;
    const picked = b.dataset.mySongPart;
    const baseParts = (profile?.song_parts && typeof profile.song_parts === 'object' && !Array.isArray(profile.song_parts))
      ? profile.song_parts
      : {};
    const curMap = { ...baseParts };
    const isUnselecting = curMap[song.id] === picked;
    if (isUnselecting) {
      delete curMap[song.id];
    } else {
      curMap[song.id] = picked;
    }

    partBtns.forEach(el => { el.disabled = true; });
    try {
      let { error } = await sb.rpc('update_my_song_parts', { p_song_parts: curMap });
      if (error && /update_my_song_parts|schema cache|function/i.test(String(error.message || ''))) {
        const res = await sb.from('profiles').update({
          song_parts: curMap,
          updated_at: new Date().toISOString()
        }).eq('id', currentUser.id).select('id');
        assertAffectedRows(res, 1, '担当パートの保存権限がないか、プロフィールが見つかりません');
        error = null;
      }
      if (error) {
        showToast(`パート保存エラー：${error.message}`, 'error');
        return;
      }
      if (profile) profile.song_parts = curMap;
      const meInMembers = (db.members || []).find(m => m.id === currentUser.id);
      if (meInMembers) meInMembers.song_parts = curMap;
      if (!isUnselecting) ui.songPartEditOpen = false;
      renderView();
      showToast(
        isUnselecting
          ? '担当パートを「未選択」に戻しました'
          : (picked === '__none__' ? '🚫 不参加に設定しました' : `🎵 担当パートを「${picked}」に更新しました`),
        isUnselecting ? 'info' : 'success'
      );
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
    } finally {
      partBtns.forEach(el => { el.disabled = false; });
    }
  }));
  } // end if (!subtabOnly)

  const subRoot = subtabOnly ? (document.getElementById('song-subtab-panel') || document) : document;

  subRoot.querySelectorAll('.song-dtab-btn').forEach(b => b.addEventListener('click', () => {
    ui.songDetailTab = b.dataset.songDtab || 'milestones';
    if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(false);
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelectorAll('.stask-sort-btn').forEach(b => b.addEventListener('click', () => {
    ui.songTaskSort = b.dataset.staskSort || 'measure';
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelectorAll('.stask-status-btn').forEach(b => b.addEventListener('click', () => {
    ui.songTaskStatus = b.dataset.staskStatus || 'open';
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelector('#jump-song-tasks-btn')?.addEventListener('click', () => {
    if (!song) return;
    if (typeof TK !== 'undefined') { TK.songId = song.id; TK.view = 'tasks'; }
    ui.tab = 'tasks';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  subRoot.querySelectorAll('.song-toggle-task-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb) return;
    const tid = b.dataset.songToggleTask;
    const t = (db.tasks || []).find(x => x.id === tid);
    if (!t) return;
    if (typeof canToggleMusicalTask === 'function' ? !canToggleMusicalTask(t) : !canEditPartPlan()) return;
    const nextDone = t.status !== 'done';
    b.disabled = true;
    try {
      if (typeof toggleMusicalTaskStatusInSupabase === 'function') {
        const res = await toggleMusicalTaskStatusInSupabase(tid, nextDone);
        if (!res.ok) { showToast(res.error || '更新に失敗しました', 'error'); return; }
      } else {
        const patch = { status: nextDone ? 'done' : 'open', updated_at: new Date().toISOString() };
        const updRes = await sb.from('tasks').update(patch).eq('id', tid).select('id');
        if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
        assertAffectedRows(updRes, 1, '課題が見つからないか、更新の権限がありません');
        Object.assign(t, patch);
      }
      rerenderSongSubtabOrFull();
    } finally {
      b.disabled = false;
    }
  }));

  subRoot.querySelector('#consolidate-ms-btn')?.addEventListener('click', () => {
    if (song && typeof openMilestoneConsolidateModal === 'function') {
      openMilestoneConsolidateModal(song.id, () => rerenderSongSubtabOrFull());
    }
  });

  subRoot.querySelector('#add-ms-btn')?.addEventListener('click', () => {
    if (song) openAddMilestoneModal(song);
  });

  subRoot.querySelectorAll('.add-sub-ms-btn').forEach(b => b.addEventListener('click', () => {
    if (song) openAddMilestoneModal(song, { initialParentId: b.dataset.addSubMs });
  }));

  subRoot.querySelectorAll('.edit-ms-btn').forEach(b => b.addEventListener('click', () => {
    openEditMilestoneModal(b.dataset.editMs);
  }));

  subRoot.querySelectorAll('.toggle-ms-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb || !song || !canEditPartPlan()) return;
    const msId = b.dataset.toggleMs;
    const cur = (db.milestones || []).find(m => m.id === msId);
    if (!cur) return;
    const nowDone = cur.status !== 'completed';
    const patch = { status: nowDone ? 'completed' : 'active', completed_at: nowDone ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
    b.disabled = true;
    try {
      const updRes = await sb.from('milestones').update(patch).eq('id', msId).select('id');
      if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
      assertAffectedRows(updRes, 1, '目標が見つからないか、更新の権限がありません');
      Object.assign(cur, patch);
      rebuildSongMilestones();
      rerenderSongSubtabOrFull();
    } catch (err) {
      showToast(`更新エラー：${err?.message || err}`, 'error');
    } finally {
      b.disabled = false;
    }
  }));

  // 目標マイルストーンの削除（誤タップ防止の2段階確認付き）
  subRoot.querySelectorAll('.del-ms-btn').forEach(b => b.addEventListener('click', () => {
    if (!sb || !song || !canEditPartPlan()) return;
    if (b.dataset.confirmStep !== '1') {
      b.dataset.confirmStep = '1';
      b.textContent = '本当に削除？';
      b.className = 'del-ms-btn px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold shrink-0';
      return;
    }
    const msId = b.dataset.delMs;
    return withButtonLock(b, async () => {
      try {
        const delRes = await sb.from('milestones').delete().eq('id', msId).select('id');
        if (delRes.error) {
          showToast(delRes.error.message, 'error');
          return;
        }
        assertAffectedRows(delRes, 1, '目標が見つからないか、削除の権限がありません');
        db.milestones = (db.milestones || []).filter(m => m.id !== msId);
        db.milestones.forEach(m => { if (m.parent_id === msId) m.parent_id = null; });
        (db.tasks || []).forEach(t => { if (t.milestone_id === msId) t.milestone_id = null; });
        rebuildSongMilestones();
        rerenderSongSubtabOrFull();
        showToast('目標を削除しました', 'info');
      } catch (err) {
        showToast(`削除エラー：${err?.message || err}`, 'error');
      }
    });
  }));

  subRoot.querySelector('#retry-song-memos-btn')?.addEventListener('click', async e => {
    if (!song || typeof ensureSongMemosLoaded !== 'function') return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = '読込中…';
    await ensureSongMemosLoaded(song.id, { forceRetry: true });
    if (ui.tab === 'songs' && ui.selectedSongId === song.id) {
      rerenderSongSubtabOrFull();
    }
  });

  subRoot.querySelector('#toggle-song-memo-filter-btn')?.addEventListener('click', () => {
    ui.songMemoFilterOpen = !ui.songMemoFilterOpen;
    rerenderSongSubtabOrFull();
  });

  subRoot.querySelectorAll('.song-task-card').forEach(card => {
    const open = () => {
      const tid = card.dataset.openSongTask || '';
      if (tid) openSongTaskDetailFallbackModal(tid);
    };
    card.addEventListener('click', e => {
      if (e.target.closest('.song-toggle-task-btn')) return;
      open();
    });
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });

  subRoot.querySelectorAll('.song-memo-card').forEach(card => {
    const open = async () => {
      const mid = card.dataset.openSongMemo || '';
      if (!mid) return;
      if (typeof openVoiceMemoDetailModal !== 'function' && typeof ensureTabScriptsLoaded === 'function') {
        await ensureTabScriptsLoaded('voices');
      }
      if (typeof openVoiceMemoDetailModal === 'function') {
        openVoiceMemoDetailModal(mid);
      }
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });

  subRoot.querySelectorAll('.sfilter-btn').forEach(b => b.addEventListener('click', () => {
    ui.songIssueFilter = b.dataset.sfilter;
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelectorAll('.sissue-sort-btn').forEach(b => b.addEventListener('click', () => {
    ui.songIssueSort = b.dataset.sissueSort || 'measure';
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelectorAll('.sissue-status-btn').forEach(b => b.addEventListener('click', () => {
    ui.songIssueStatus = b.dataset.sissueStatus || 'all';
    rerenderSongSubtabOrFull();
  }));

  subRoot.querySelectorAll('.jump-memo-diary-btn').forEach(b => b.addEventListener('click', () => {
    const d = b.dataset.jumpDiaryDate || '';
    if (!d) return;
    ui.diaryDate = d;
    ui.diarySubTab = 'diary';
    ui.tab = 'diary';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  const jumpToRecordForSong = () => {
    if (!song) return;
    ui.recordTargets = [song.id];
    ui.tab = 'record';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  subRoot.querySelector('#song-quick-record-btn')?.addEventListener('click', jumpToRecordForSong);
  subRoot.querySelectorAll('.song-quick-record-trigger').forEach(b => b.addEventListener('click', jumpToRecordForSong));

  // 曲ページ内での録音・動画プレイヤー開閉（参考音源との二重再生を防止）
  subRoot.querySelectorAll('.toggle-play-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.togglePlay;
    const nextId = ui.playingMemoId === id ? '' : id;
    ui.playingMemoId = nextId;
    if (nextId) ui.playingSongRefKey = '';
    renderView();
  }));
}

// ----------------------------------------------------------------------------
// 3. モーダル群（群ごと左右比較パート割・マイルストーン追加・曲編集・曲一覧管理）
// ----------------------------------------------------------------------------

/**
 * 👥 パート割一覧モーダル（ソプラノ1 vs 2 等を群ごとに横並びで比較表示）
 */
function openPartRosterModal(song) {
  const isArchivedSong = song.active === false;
  const allSingingCandidates = (db.members || []).filter(m =>
    !(typeof isNonSingingStaffProfile === 'function' ? isNonSingingStaffProfile(m) : m.role === 'advisor')
  );
  const validParts = getSongParts(song);

  // 引退・OB／休部メンバーは、その曲に担当パート登録（過去曲では旧編成パート名や不参加記録も含む）がある場合に対象へ含める
  let excludedRetiredCount = 0;
  let excludedLeaveCount = 0;
  const members = allSingingCandidates.filter(m => {
    const retired = typeof isRetiredMember === 'function' ? isRetiredMember(m) : m.member_status === 'retired';
    const onLeave = typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave';
    if (!retired && !onLeave) return true;
    const sp = (m.song_parts || {})[song.id] || '';
    const hasAssignedPart = isArchivedSong
      ? Boolean(sp && sp !== '__none__')
      : Boolean(sp && sp !== '__none__' && validParts.includes(sp));
    if (hasAssignedPart || (isArchivedSong && sp === '__none__')) return true;
    if (retired) excludedRetiredCount++;
    else excludedLeaveCount++;
    return false;
  });
  const grouped = groupSongPartsByMajor(song);

  const sortMembers = list => [...list].sort((a, b) => {
    const ca = Number(a.cohort) || 999;
    const cb = Number(b.cohort) || 999;
    if (ca !== cb) return ca - cb;
    return String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ja');
  });

  const assignedSet = new Set();
  const noneMembers = [];
  const undecidedMembers = [];
  const legacyPartMembers = [];

  members.forEach(m => {
    const sp = (m.song_parts || {})[song.id] || '';
    if (sp === '__none__') {
      noneMembers.push(m);
    } else if (!sp) {
      undecidedMembers.push(m);
    } else if (!validParts.includes(sp)) {
      legacyPartMembers.push(m);
      if (isArchivedSong) assignedSet.add(m.id);
    } else {
      assignedSet.add(m.id);
    }
  });

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-sm font-extrabold text-slate-900 break-words">👥 ${isArchivedSong ? 'パート割履歴' : 'パート割一覧'}：${esc(song.title)}</h2>
          <p class="text-[10px] font-bold text-slate-500">
            参加 ${assignedSet.size}名 ／ 不参加 ${noneMembers.length}名 ／ 未選択 ${undecidedMembers.length}名${(excludedRetiredCount > 0 || excludedLeaveCount > 0) ? `（${[excludedRetiredCount > 0 ? `🎓引退・OB ${excludedRetiredCount}名` : '', excludedLeaveCount > 0 ? `⏸休部 ${excludedLeaveCount}名` : ''].filter(Boolean).join('・')}を除外）` : ''}
          </p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold shrink-0">×</button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        ${grouped.map(g => {
          const colsCls = g.subParts.length >= 3 ? 'grid-cols-2 sm:grid-cols-3' : (g.subParts.length === 2 ? 'grid-cols-2' : 'grid-cols-1');
          const groupTotal = g.subParts.reduce((sum, pt) => sum + members.filter(m => (m.song_parts || {})[song.id] === pt).length, 0);
          return `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-extrabold text-indigo-950">🎵 ${esc(g.groupLabel)}</span>
                <span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">計 ${groupTotal}名</span>
              </div>
              <div class="grid ${colsCls} gap-1.5">
                ${g.subParts.map(pt => {
                  const ptMembers = sortMembers(members.filter(m => (m.song_parts || {})[song.id] === pt));
                  return `
                    <div class="p-2 rounded-xl bg-white border border-slate-200/90 space-y-1.5">
                      <div class="flex items-center justify-between gap-1 border-b border-slate-100 pb-1">
                        <span class="text-[11px] font-extrabold text-slate-900 truncate">${esc(pt)}</span>
                        <span class="text-[10px] font-extrabold text-violet-700 shrink-0">${ptMembers.length}名</span>
                      </div>
                      ${ptMembers.length ? `
                        <div class="flex flex-wrap gap-1">
                          ${ptMembers.map(m => {
                            const retired = typeof isRetiredMember === 'function' ? isRetiredMember(m) : m.member_status === 'retired';
                            const onLeave = typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave';
                            const suffix = retired ? '卒' : (onLeave ? '休' : '');
                            const chipCls = retired
                              ? 'bg-slate-100 border-slate-300 text-slate-600'
                              : (onLeave ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-800');
                            const genCls = retired
                              ? 'text-slate-500'
                              : (onLeave ? 'text-amber-700' : 'text-indigo-600');
                            return `
                              <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg ${chipCls} border text-[10px] font-bold">
                                ${m.cohort ? `<span class="text-[9px] font-extrabold ${genCls}">${esc(m.cohort)}期${suffix}</span>` : ''}
                                <span>${esc(m.nickname)}</span>
                              </span>
                            `;
                          }).join('')}
                        </div>
                      ` : '<p class="text-[10px] text-slate-400">0名</p>'}
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      ${(legacyPartMembers.length || noneMembers.length || undecidedMembers.length) ? `
        <div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-1.5 text-[11px]">
          ${legacyPartMembers.length ? `
            <div>
              <span class="font-extrabold text-violet-900">${isArchivedSong ? `📌 旧編成でのパート記録（${legacyPartMembers.length}名）：` : `⚠️ 編成変更により再選択が必要（${legacyPartMembers.length}名）：`}</span>
              <span class="text-slate-700">${sortMembers(legacyPartMembers).map(m => {
                const retired = typeof isRetiredMember === 'function' ? isRetiredMember(m) : m.member_status === 'retired';
                const onLeave = typeof isOnLeaveMember === 'function' ? isOnLeaveMember(m) : m.member_status === 'leave';
                const suffix = retired ? '卒' : (onLeave ? '休' : '');
                const sp = (m.song_parts || {})[song.id] || '';
                return `${m.cohort ? `${esc(m.cohort)}期${suffix} ` : ''}${esc(m.nickname)}（${esc(sp)}）`;
              }).join('、')}</span>
            </div>
          ` : ''}
          ${undecidedMembers.length ? `
            <div>
              <span class="font-extrabold text-amber-900">⏳ 未選択（${undecidedMembers.length}名）：</span>
              <span class="text-slate-700">${sortMembers(undecidedMembers).map(m => `${m.cohort ? `${esc(m.cohort)}期 ` : ''}${esc(m.nickname)}`).join('、')}</span>
            </div>
          ` : ''}
          ${noneMembers.length ? `
            <div>
              <span class="font-extrabold text-slate-600">🚫 不参加（${noneMembers.length}名）：</span>
              <span class="text-slate-500">${sortMembers(noneMembers).map(m => `${m.cohort ? `${esc(m.cohort)}期 ` : ''}${esc(m.nickname)}`).join('、')}</span>
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `, null, { wide: true });
}

/**
 * 🚩 マイルストーン（親目標 最大3枠 ／ 配下の小マイルストーン）追加モーダル
 */
function openAddMilestoneModal(song, opts = {}) {
  const initialParentId = String(opts?.initialParentId || '');
  const onSaved = typeof opts?.onSaved === 'function' ? opts.onSaved : null;
  const maxParentCap = typeof MAX_PARENT_MILESTONES_PER_SONG === 'number' ? MAX_PARENT_MILESTONES_PER_SONG : 3;
  const hier = typeof buildSongMilestoneHierarchy === 'function'
    ? buildSongMilestoneHierarchy(db.milestones || [], song.id)
    : { parents: (db.milestones || []).filter(m => m.song_id === song.id && m.status !== 'archived' && !m.parent_id) };
  const activeParents = hier.parents.filter(m => m.status === 'active');
  const capReached = activeParents.length >= maxParentCap;
  const defaultParentId = (initialParentId && activeParents.some(p => p.id === initialParentId))
    ? initialParentId
    : (capReached && activeParents[0] ? activeParents[0].id : '');

  const activeIssues = (db.memos || [])
    .filter(m => m.kind !== 'exercise' && m.scope !== 'personal' && m.scope !== 'advisor_only' && m.song_id === song.id && m.status !== 'cleared')
    .sort((a, b) => (a.measure_num ?? 9999) - (b.measure_num ?? 9999))
    .slice(0, 12);
  const nextEv = typeof getNextEventForSong === 'function' ? getNextEventForSong(song.id) : null;
  const dueHint = nextEv
    ? `※未入力の場合は次の本番日（${formatShortDate(nextEv.date)} ${nextEv.name}）までで自動設定されます`
    : '※未入力の場合は期日なしで登録されます（今後の本番が未登録のため）';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">${defaultParentId ? '↳ 小マイルストーンを追加' : '🚩 目標マイルストーンを追加'}</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <form id="ms-add-form" class="space-y-3">
        ${activeParents.length ? `
          <div class="p-2.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-1">
            <label class="block text-[10px] font-extrabold text-emerald-950">階層・追加先（親マイルストーンは1曲最大${maxParentCap}枠）</label>
            <select id="ms-parent-id" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              ${!capReached ? `<option value="" ${!defaultParentId ? 'selected' : ''}>🚩 親マイルストーンとして追加（現在 ${activeParents.length}/${maxParentCap}枠）</option>` : ''}
              ${activeParents.map(p => `<option value="${esc(p.id)}" ${defaultParentId === p.id ? 'selected' : ''}>↳ 「${esc(p.title)}」の小マイルストーンとして追加</option>`).join('')}
            </select>
            ${capReached ? `<p class="text-[10px] font-bold text-amber-800">※親マイルストーンが${maxParentCap}枠に達しているため、親の下の小マイルストーンとして追加します</p>` : ''}
          </div>
        ` : ''}
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">目標達成の締切日（任意）</label>
          <input id="ms-due" type="date" value=""
            class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <p id="ms-due-warn" class="hidden mt-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">⚠️ 過去の日付が選択されています（登録前に締切日を確認してください）</p>
          <p class="mt-1 text-[10px] text-slate-500">${esc(dueHint)}</p>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">目標内容 *</label>
          <input id="ms-label" type="text" required placeholder="${defaultParentId ? '例：24〜40小節のブレス統一 ／ サビの高音ピッチ' : '例：発声・音程とハーモニーを揃える'}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        ${activeIssues.length ? `
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
            <p class="text-[10px] font-extrabold text-slate-600">💡 関連する未解決課題を紐づける（任意）</p>
            <div class="space-y-1 max-h-36 overflow-y-auto">
              ${activeIssues.map(m => `
                <label class="flex items-start gap-1.5 p-1.5 rounded-xl bg-white border border-slate-200 text-[11px] cursor-pointer">
                  <input type="checkbox" class="ms-issue-chk mt-0.5" value="${esc(m.id)}">
                  <span class="break-words"><strong class="text-indigo-800">${esc(parseMeasureInfo(m.section).badge)}</strong> ${esc(m.summary || m.raw_text)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        ` : ''}
        <button type="submit" id="ms-submit-btn" class="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md">
          🚩 この目標を追加する
        </button>
      </form>
    </div>
  `, root => {
    const dueIn = root.querySelector('#ms-due');
    const dueWarn = root.querySelector('#ms-due-warn');
    const syncDueWarn = () => {
      const val = String(dueIn?.value || '').slice(0, 10);
      const isPast = Boolean(val && val < getTodayISO());
      if (dueWarn) dueWarn.classList.toggle('hidden', !isPast);
      if (dueIn) dueIn.classList.toggle('border-amber-400', isPast);
    };
    dueIn?.addEventListener('change', syncDueWarn);
    syncDueWarn();
    let _msAddSaving = false;
    root.querySelector('#ms-add-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (!sb || _msAddSaving) return;
      _msAddSaving = true;
      const rawDue = root.querySelector('#ms-due').value;
      const due = rawDue || (typeof getDefaultMilestoneDueDate === 'function' ? getDefaultMilestoneDueDate(song.id) : '') || null;
      const label = root.querySelector('#ms-label').value.trim();
      if (!label) { _msAddSaving = false; return; }
      const chosenParentId = root.querySelector('#ms-parent-id')?.value || '';

      const submitBtn = root.querySelector('#ms-submit-btn');
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '追加中...'; }

      const checkedIds = Array.from(root.querySelectorAll('.ms-issue-chk:checked')).map(el => el.value);
      const linkedIssues = checkedIds.map(id => {
        const m = (db.memos || []).find(x => x.id === id && x.scope !== 'personal' && x.scope !== 'advisor_only');
        if (!m) return null;
        const mi = parseMeasureInfo(m.section);
        return { memoId: m.id, measureNum: mi.num, badge: mi.badge, summary: m.summary || m.raw_text };
      }).filter(Boolean);

      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const row = {
          song_id: song.id, title: label, due_date: due, status: 'active', linked_issues: linkedIssues
        };
        if (chosenParentId) row.parent_id = chosenParentId;
        const { data: ins, error } = await sb.from('milestones').insert(row).select().single();
        if (error) { showToast(formatErrorJP(error), 'error'); return; }
        db.milestones = [...(db.milestones || []), ins];
        rebuildSongMilestones();
        closeModal(true);
        if (onSaved) onSaved(); else renderView();
        showToast(chosenParentId ? '↳ 小マイルストーンを追加しました！' : '🚩 目標マイルストーンを追加しました！', 'success');
      } catch (err) {
        showToast(`保存エラー：${formatErrorJP(err)}`, 'error');
      } finally {
        _msAddSaving = false;
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '🚩 この目標を追加する'; }
      }
    });
  });
}

function openEditMilestoneModal(msId, onSaved) {
  const ms = (db.milestones || []).find(m => m.id === msId);
  if (!ms || !sb || !canEditPartPlan()) return;
  const maxParentCap = typeof MAX_PARENT_MILESTONES_PER_SONG === 'number' ? MAX_PARENT_MILESTONES_PER_SONG : 3;
  const hier = typeof buildSongMilestoneHierarchy === 'function'
    ? buildSongMilestoneHierarchy(db.milestones || [], ms.song_id)
    : { parents: [], childrenByParent: new Map(), effectiveParentById: new Map() };
  const curParentId = hier.effectiveParentById.get(ms.id) || '';
  const otherActiveParents = hier.parents.filter(p => p.status === 'active' && p.id !== ms.id);
  const ownChildren = hier.childrenByParent.get(ms.id) || [];
  const blockPromoteToRoot = Boolean(curParentId) && ms.status === 'active' && otherActiveParents.length >= maxParentCap;
  const nextEv = typeof getNextEventForSong === 'function' ? getNextEventForSong(ms.song_id) : null;
  const curDue = ms.due_date ? String(ms.due_date).slice(0, 10) : '';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">✏️ マイルストーンを編集</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <form id="ms-edit-form" class="space-y-3">
        ${(otherActiveParents.length || curParentId) ? `
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <label class="block text-[10px] font-extrabold text-slate-600">階層（親マイルストーンは最大${maxParentCap}枠）</label>
            <select id="ms-edit-parent" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              <option value="" ${!curParentId ? 'selected' : ''} ${blockPromoteToRoot ? 'disabled' : ''}>🚩 親マイルストーン（大目標）${blockPromoteToRoot ? `［上限${maxParentCap}枠のため選択不可］` : ''}</option>
              ${otherActiveParents.map(p => `<option value="${esc(p.id)}" ${curParentId === p.id ? 'selected' : ''}>↳ 「${esc(p.title)}」の小マイルストーンにする</option>`).join('')}
            </select>
            ${ownChildren.length ? `<p class="text-[10px] text-slate-500">※この目標には小目標が${ownChildren.length}件あります。別の親の小目標にすると配下の小目標も同じ親へ移動します。</p>` : ''}
          </div>
        ` : ''}
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">目標達成の締切日</label>
          <input id="ms-edit-due" type="date" value="${esc(curDue)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <div class="flex items-center gap-1.5 flex-wrap mt-1.5">
            ${nextEv ? `<button type="button" id="ms-edit-next-ev" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">📅 次の本番日（${formatShortDate(nextEv.date)} ${esc(nextEv.name)}）</button>` : ''}
            <button type="button" id="ms-edit-clear-due" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-extrabold">期日なしにする</button>
          </div>
          ${nextEv ? `<p class="mt-1 text-[10px] text-slate-500">※空欄のまま保存すると次の本番日（${formatShortDate(nextEv.date)}）が設定されます</p>` : ''}
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">目標内容 *</label>
          <input id="ms-edit-title" type="text" required value="${esc(ms.title || '')}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">メモ（任意）</label>
          <textarea id="ms-edit-desc" rows="2" placeholder="補足メモ"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(ms.description || '')}</textarea>
        </div>
        <button type="submit" id="ms-edit-submit" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md">
          💾 変更を保存する
        </button>
        <button type="button" id="ms-edit-delete" class="w-full py-2 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">
          🗑️ この目標を削除する
        </button>
      </form>
    </div>
  `, root => {
    let clearExplicit = false;
    const dueEl = root.querySelector('#ms-edit-due');
    dueEl.addEventListener('input', () => { clearExplicit = false; });
    root.querySelector('#ms-edit-next-ev')?.addEventListener('click', () => {
      if (nextEv?.date) { dueEl.value = String(nextEv.date).slice(0, 10); clearExplicit = false; }
    });
    root.querySelector('#ms-edit-clear-due')?.addEventListener('click', () => {
      dueEl.value = '';
      clearExplicit = true;
    });
    root.querySelector('#ms-edit-delete')?.addEventListener('click', async e => {
      const delBtn = e.currentTarget;
      if (delBtn.disabled) return;
      if (delBtn.dataset.confirmStep !== '1') {
        delBtn.dataset.confirmStep = '1';
        delBtn.textContent = '⚠️ 本当に削除しますか？（もう一度タップで削除）';
        delBtn.className = 'w-full py-2 rounded-2xl bg-rose-600 text-white text-xs font-extrabold';
        return;
      }
      delBtn.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const delRes = await sb.from('milestones').delete().eq('id', ms.id).select('id');
        if (delRes.error) {
          showToast(formatErrorJP(delRes.error), 'error');
          delBtn.disabled = false;
          return;
        }
        assertAffectedRows(delRes, 1, '目標が見つからないか、削除の権限がありません');
        db.milestones = (db.milestones || []).filter(m => m.id !== ms.id);
        db.milestones.forEach(m => { if (m.parent_id === ms.id) m.parent_id = null; });
        (db.tasks || []).forEach(t => { if (t.milestone_id === ms.id) t.milestone_id = null; });
        rebuildSongMilestones();
        closeModal(true);
        if (typeof onSaved === 'function') onSaved(); else renderView();
        showToast('目標を削除しました', 'info');
      } catch (err) {
        if (delBtn.isConnected) delBtn.disabled = false;
        showToast(`削除エラー：${formatErrorJP(err)}`, 'error');
      }
    });
    let _msEditSaving = false;
    root.querySelector('#ms-edit-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (_msEditSaving) return;
      const title = root.querySelector('#ms-edit-title').value.trim();
      if (!title) return;
      _msEditSaving = true;
      const rawDue = dueEl.value;
      const finalDue = rawDue
        ? rawDue
        : (clearExplicit ? null : ((typeof getDefaultMilestoneDueDate === 'function' ? getDefaultMilestoneDueDate(ms.song_id) : '') || null));
      const description = root.querySelector('#ms-edit-desc').value.trim() || null;
      const parentSelect = root.querySelector('#ms-edit-parent');
      const nextParentId = parentSelect ? (parentSelect.value || null) : (ms.parent_id || null);
      const btn = root.querySelector('#ms-edit-submit');
      btn.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const stamp = new Date().toISOString();
        const patch = { title, due_date: finalDue, description, updated_at: stamp };
        if (parentSelect && (ms.parent_id || null) !== nextParentId) {
          patch.parent_id = nextParentId;
        }
        const updRes = await sb.from('milestones').update(patch).eq('id', ms.id).select('id');
        if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return; }
        assertAffectedRows(updRes, 1, '目標が見つからないか、更新の権限がありません');
        Object.assign(ms, patch);
        if (nextParentId && ownChildren.length) {
          const childIds = ownChildren.map(c => c.id);
          const chRes = await sb.from('milestones').update({ parent_id: nextParentId, updated_at: stamp }).in('id', childIds).select('id');
          if (!chRes.error && Array.isArray(chRes.data) && chRes.data.length === childIds.length) {
            (db.milestones || []).forEach(c => { if (childIds.includes(c.id)) { c.parent_id = nextParentId; c.updated_at = stamp; } });
          } else {
            showToast('小目標の移動に一部失敗しました。再読み込みして確認してください', 'warn');
          }
        }
        rebuildSongMilestones();
        closeModal(true);
        if (typeof onSaved === 'function') onSaved(); else renderView();
        showToast('🚩 マイルストーンを更新しました', 'success');
      } catch (err) {
        showToast(`更新エラー：${formatErrorJP(err)}`, 'error');
      } finally {
        _msEditSaving = false;
        btn.disabled = false;
      }
    });
  });
}

/**
 * 曲をデータベースおよび関連メタ情報（組曲属性・本番の曲リスト・各ステージ区分・作成中ドラフト）から安全に完全削除する
 */
async function deleteSongCompletely(targetSong) {
  if (!sb || !targetSong) return false;
  if (!isAdvisor()) {
    showToast('曲の完全削除は顧問専用です（不要な曲は「🗂️ 履歴へ」をご利用ください）', 'warn');
    return false;
  }
  let usedAtomicRpc = false;
  try {
    if (typeof markLocalWrite === 'function') markLocalWrite();
    const rpcRes = await sb.rpc('delete_song_atomic', { p_song_id: targetSong.id });
    if (!rpcRes.error && rpcRes.data) {
      if (rpcRes.data.ok === false) {
        showToast(`削除エラー: ${rpcRes.data.error || '権限またはDBエラー'}`, 'error');
        return false;
      }
      usedAtomicRpc = true;
    } else if (rpcRes.error && !/delete_song_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
      showToast(`削除エラー: ${rpcRes.error.message}`, 'error');
      return false;
    } else {
      const delRes = await sb.from('songs').delete().eq('id', targetSong.id).select('id');
      if (delRes.error) {
        showToast(`削除エラー: ${delRes.error.message}`, 'error');
        return false;
      }
      assertAffectedRows(delRes, 1, '曲が見つからないか、削除の権限がありません');
    }
  } catch (err) {
    showToast(`削除エラー: ${err?.message || err}`, 'error');
    return false;
  }

  db.songs = (db.songs || []).filter(s => s.id !== targetSong.id);
  db.milestones = (db.milestones || []).filter(m => m && m.song_id !== targetSong.id);
  db.tasks = (db.tasks || []).filter(t => t && t.song_id !== targetSong.id);
  db.milestoneDrafts = (db.milestoneDrafts || []).filter(d => d && d.song_id !== targetSong.id);
  (db.memos || []).forEach(m => { if (m && m.song_id === targetSong.id) m.song_id = ''; });
  if (profile?.song_parts && Object.prototype.hasOwnProperty.call(profile.song_parts, targetSong.id)) {
    delete profile.song_parts[targetSong.id];
  }
  if (db.fetchedSongMemoIds) delete db.fetchedSongMemoIds[targetSong.id];

  // 組曲・伴奏属性のクリーンアップ
  if (db.songAttrs && db.songAttrs[targetSong.id]) {
    if (usedAtomicRpc) {
      const nextAttrs = { ...db.songAttrs };
      delete nextAttrs[targetSong.id];
      db.songAttrs = nextAttrs;
    } else {
      try {
        if (typeof updateSingleSongAttrInSupabase === 'function') {
          await updateSingleSongAttrInSupabase(targetSong.id, null);
        } else {
          const nextAttrs = { ...db.songAttrs };
          delete nextAttrs[targetSong.id];
          await saveSongAttrsToSupabase(nextAttrs);
        }
      } catch (_) {
        const nextAttrs = { ...db.songAttrs };
        delete nextAttrs[targetSong.id];
        db.songAttrs = nextAttrs;
      }
    }
  }

  // 本番ステージの演奏曲リスト・ステージ区分に含まれていればメモリ上＆DB（RPC未使用時）から外す
  const stripSongFromEvents = evList => (evList || []).map(ev => {
    const nextStages = Array.isArray(ev.stages)
      ? ev.stages.map(st => ({
          ...st,
          songIds: Array.isArray(st.songIds) ? st.songIds.filter(id => id !== targetSong.id) : []
        }))
      : [];
    const nextSongIds = nextStages.length > 0 && typeof flattenEventStageSongIds === 'function'
      ? flattenEventStageSongIds(nextStages)
      : (Array.isArray(ev.songIds) ? ev.songIds.filter(id => id !== targetSong.id) : []);
    return { ...ev, stages: nextStages, songIds: nextSongIds };
  });
  const eventContainsSong = ev => {
    if (Array.isArray(ev.songIds) && ev.songIds.includes(targetSong.id)) return true;
    if (Array.isArray(ev.stages) && ev.stages.some(st => Array.isArray(st.songIds) && st.songIds.includes(targetSong.id))) return true;
    return false;
  };
  if (Array.isArray(db.events) && db.events.some(eventContainsSong)) {
    const affectedEvents = db.events.filter(eventContainsSong);
    db.events = stripSongFromEvents(db.events);
    if (!usedAtomicRpc && (typeof canManageEvents === 'function' ? canManageEvents() : isAdvisor())) {
      for (const oldEv of affectedEvents) {
        const updatedEv = db.events.find(e => e.id === oldEv.id);
        if (updatedEv && typeof saveSingleEventInSupabase === 'function') {
          try { await saveSingleEventInSupabase(updatedEv, { overwriteScheduleFiles: false }); } catch (_) {}
        }
      }
    }
  }

  // 選択状態や作成中ドラフトからも外す
  if (ui.evDraft) {
    if (Array.isArray(ui.evDraft.songIds)) {
      ui.evDraft.songIds = ui.evDraft.songIds.filter(id => id !== targetSong.id);
    }
    if (Array.isArray(ui.evDraft.stages)) {
      ui.evDraft.stages.forEach(st => {
        if (Array.isArray(st.songIds)) {
          st.songIds = st.songIds.filter(id => id !== targetSong.id);
        }
      });
    }
  }
  if (ui.planDraft && Array.isArray(ui.planDraft.timetable)) {
    ui.planDraft.timetable.forEach(slot => {
      if (slot.songId === targetSong.id) slot.songId = '';
    });
  }
  if (ui.selectedSongId === targetSong.id) ui.selectedSongId = getActiveSongs()[0]?.id || '';
  if (Array.isArray(ui.recordTargets)) {
    ui.recordTargets = ui.recordTargets.filter(id => id !== targetSong.id);
  }
  if (ui.searchSongId === targetSong.id) ui.searchSongId = '';

  showToast(`🗑️『${targetSong.title}』を削除しました`, 'info');
  return true;
}

/**
 * 🎼 曲・組曲属性・使用パート編成 追加／編集モーダル
 */
function openSongFormModal(existingSong, onDone, prefill = null) {
  let workingParts = existingSong
    ? [...getSongParts(existingSong)]
    : (Array.isArray(prefill?.parts) && prefill.parts.length ? [...prefill.parts] : ['ソプラノ', 'アルト', 'テノール', 'バス']);
  let showExtraGroups = workingParts.some(p => p.includes('メゾ') || p.includes('バリトン'));
  const isActiveSong = existingSong ? existingSong.active !== false : true;
  const curAttrs = existingSong
    ? getSongAttrs(existingSong.id)
    : {
        suiteName: String(prefill?.suiteName || '').trim(),
        suiteOrder: Number(prefill?.suiteOrder) > 0 ? Number(prefill.suiteOrder) : null,
        lyricist: String(prefill?.lyricist || '').trim(),
        accompaniment: String(prefill?.accompaniment || '').trim(),
        repertoireId: String(prefill?.repertoireId || '').trim(),
        folderUrl: String(prefill?.folderUrl || '').trim(),
        references: []
      };

  let linkedRepId = String(curAttrs.repertoireId || '').trim();
  const findRepById = id => {
    if (!id || typeof getSongDatabaseList !== 'function') return null;
    return getSongDatabaseList().find(x => x && x.id === id) || null;
  };
  const initLinkedRep = findRepById(linkedRepId);

  const initTitle = existingSong ? (existingSong.title || '') : (prefill?.title || '');
  const initComposer = existingSong ? (existingSong.composer || '') : (prefill?.composer || '');
  const existingCuratedRefs = Array.isArray(curAttrs.references) ? curAttrs.references : [];
  const initFolderUrl = existingSong
    ? (curAttrs.folderUrl || initLinkedRep?.folderUrl || '')
    : (prefill?.folderUrl || initLinkedRep?.folderUrl || '');
  const initRefUrl = existingSong
    ? (existingCuratedRefs.length === 1
        ? (existingCuratedRefs[0].url || '')
        : (existingCuratedRefs.length === 0 ? (initLinkedRep?.referenceUrl || '') : ''))
    : (prefill?.referenceUrl || initLinkedRep?.referenceUrl || '');

  const existingSuites = getAllSuiteNames();
  const canEditRep = typeof canEditSongDatabase === 'function' ? canEditSongDatabase() : isAdvisor();
  const hasRepModule = typeof getSongDatabaseList === 'function';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">${existingSong ? '✏️ 曲・組曲属性・パート編成の編集' : (prefill ? '🗄️ 書庫から練習中の曲として採用' : '🎼 新しい曲を追加')}</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>

      ${hasRepModule ? `
        <!-- 楽曲データベース（147曲）検索・紐づけパネル -->
        <div id="sf-rep-section" class="space-y-2"></div>
      ` : ''}

      <form id="song-modal-form" class="space-y-2.5">
        <div class="space-y-1.5">
          <input id="sf-title" type="text" required value="${esc(initTitle)}" placeholder="曲名 *（例：雨 / 信じる）"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <div id="sf-rep-auto-hint" class="hidden"></div>
        </div>

        <div class="grid grid-cols-2 gap-1.5">
          <input id="sf-lyricist" type="text" value="${esc(curAttrs.lyricist || '')}" placeholder="作詩（任意）"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <input id="sf-comp" type="text" value="${esc(initComposer)}" placeholder="作曲（例：髙田三郎）"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
        </div>

        <!-- 組曲・伴奏などの楽曲属性 -->
        <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
          <p class="text-[11px] font-extrabold text-indigo-950">📚 組曲・伴奏などの属性（任意）</p>
          <div class="grid grid-cols-[1fr_84px] gap-1.5">
            <input id="sf-suite" type="text" value="${esc(curAttrs.suiteName || '')}" placeholder="組曲名（例：水のいのち）"
              class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
            <input id="sf-suite-order" type="number" min="1" max="99" value="${curAttrs.suiteOrder || ''}" placeholder="何曲目"
              class="w-full px-2.5 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
          </div>
          ${existingSuites.length ? `
            <div class="flex flex-wrap gap-1 items-center">
              <span class="text-[9px] font-bold text-indigo-700">登録済みの組曲：</span>
              ${existingSuites.map(sn => `<button type="button" data-pick-suite="${esc(sn)}" class="sf-pick-suite px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">${esc(sn)}</button>`).join('')}
            </div>
          ` : ''}
          <select id="sf-acc" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
            <option value="" ${!curAttrs.accompaniment ? 'selected' : ''}>伴奏形態（未設定）</option>
            <option value="piano" ${curAttrs.accompaniment === 'piano' ? 'selected' : ''}>🎹 ピアノ伴奏</option>
            <option value="acapella" ${curAttrs.accompaniment === 'acapella' ? 'selected' : ''}>🎤 無伴奏（ア・カペラ）</option>
            <option value="other" ${curAttrs.accompaniment === 'other' ? 'selected' : ''}>🎻 連弾・その他伴奏</option>
          </select>
        </div>

        <!-- 楽譜DriveフォルダURL・参考音源URL -->
        <div class="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/90 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] font-extrabold text-amber-950">📁 楽譜フォルダ・参考音源リンク（任意）</p>
            ${(existingSong && existingCuratedRefs.length >= 2) ? `
              <span class="text-[10px] font-bold text-rose-700">🎧 個別音源${existingCuratedRefs.length}件登録済</span>
            ` : ''}
          </div>
          <input id="sf-folder-url" type="url" value="${esc(initFolderUrl)}"
            placeholder="📁 楽譜・音源GoogleドライブフォルダURL"
            class="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs">
          <input id="sf-ref-url" type="url" value="${esc(initRefUrl)}"
            placeholder="${(existingSong && existingCuratedRefs.length >= 2) ? '▶️ 追加する参考音源URL（YouTube・Drive等）' : '▶️ 参考音源URL（YouTube・Drive等）'}"
            class="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs">
        </div>

        <!-- 使用パート編成 -->
        <div class="p-3 rounded-2xl bg-violet-50/70 border border-violet-200 space-y-2">
          <div class="flex items-center justify-between">
            <p class="text-[11px] font-extrabold text-violet-950">🎵 使用パート選択</p>
            <button type="button" id="sf-toggle-extra" class="text-[10px] font-extrabold text-violet-700 underline">
              ${showExtraGroups ? 'メゾ・バリトンを隠す' : '＋メゾ・バリトンを表示'}
            </button>
          </div>
          <div class="flex flex-wrap gap-1">
            ${PART_PRESETS.map(pr => `
              <button type="button" data-sf-preset="${pr.id}" class="sfpr-btn px-2 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-[10px] font-extrabold text-violet-900">${esc(pr.label)}</button>
            `).join('')}
          </div>
          <div id="sf-groups-wrap" class="space-y-1.5"></div>
        </div>

        ${canEditRep ? `
          <label id="sf-register-rep-wrap" class="${linkedRepId ? 'hidden ' : ''}flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 border border-indigo-200 text-xs font-bold text-slate-800 cursor-pointer">
            <input id="sf-register-rep" type="checkbox" class="mt-0.5">
            <span class="leading-snug">
              🗄️ 楽曲データベース（書庫）にも登録する
              <span class="block text-[10px] font-normal text-slate-500">※同名・同編成の曲がすでにある場合は重複作成せず自動で紐づけます</span>
            </span>
          </label>
        ` : ''}

        ${existingSong ? `
          <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">
            <input id="sf-active" type="checkbox" ${isActiveSong ? 'checked' : ''}>
            <span>現在取り組み中の曲として一覧に表示する</span>
          </label>
        ` : ''}

        <div class="flex items-center gap-2 pt-1">
          ${(existingSong && isAdvisor()) ? `<button type="button" id="sf-del-song-btn" class="px-3 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold shrink-0 transition">🗑️ 削除</button>` : ''}
          <button type="submit" id="sf-submit-btn" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition">
            ${existingSong ? '✅ 曲の変更を保存する' : '🎼 この曲を登録する'}
          </button>
        </div>

        ${(existingSong && isAdvisor()) ? `
          <div id="sf-del-confirm-box" class="hidden p-3 rounded-2xl bg-rose-50 border border-rose-300 space-y-2">
            <p class="text-[11px] font-extrabold text-rose-900 break-words">⚠️『${esc(existingSong.title)}』を完全に削除しますか？</p>
            <p class="text-[10px] text-rose-700 leading-relaxed">間違えて追加した曲や不要なデモ曲を完全に消去します（※歌い終わった曲を残したまま隠したい場合は、上のチェックを外して保存してください）。</p>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" id="sf-del-cancel-btn" class="py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-extrabold">キャンセル</button>
              <button type="button" id="sf-del-exec-btn" class="py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm">🗑️ 完全に削除する</button>
            </div>
          </div>
        ` : ''}
      </form>
    </div>
  `, root => {
    const groupsWrap = root.querySelector('#sf-groups-wrap');
    const extraBtn = root.querySelector('#sf-toggle-extra');
    const repSection = root.querySelector('#sf-rep-section');
    const autoHintEl = root.querySelector('#sf-rep-auto-hint');
    const registerRepWrap = root.querySelector('#sf-register-rep-wrap');
    const registerRepChk = root.querySelector('#sf-register-rep');
    const titleInp = root.querySelector('#sf-title');
    const compInp = root.querySelector('#sf-comp');
    const suiteInp = root.querySelector('#sf-suite');
    const suiteOrdInp = root.querySelector('#sf-suite-order');
    const accSel = root.querySelector('#sf-acc');
    const folderInp = root.querySelector('#sf-folder-url');
    const refInp = root.querySelector('#sf-ref-url');

    let repPickerOpen = false;
    let repQuery = '';
    let repVoicing = 'all';

    const orderedAllParts = () => {
      const flat = [];
      ['ソプラノ群', 'メゾ群', 'アルト群', 'テノール群', 'バリトン群', 'バス群'].forEach(g => {
        (ALL_GROUP_PARTS[g] || []).forEach(p => {
          if (workingParts.includes(p)) flat.push(p);
        });
      });
      workingParts.forEach(p => { if (!flat.includes(p)) flat.push(p); });
      return flat;
    };

    const renderGroupBoxes = () => {
      const targetGroups = ['ソプラノ群', 'アルト群', 'テノール群', 'バス群', ...(showExtraGroups ? ['メゾ群', 'バリトン群'] : [])];
      groupsWrap.innerHTML = targetGroups.map(gLabel => {
        const list = ALL_GROUP_PARTS[gLabel] || [];
        return `
          <div class="p-2 rounded-xl bg-white border border-violet-100 flex items-center justify-between gap-1.5 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-600">${esc(gLabel)}</span>
            <div class="flex flex-wrap gap-1">
              ${list.map(pt => {
                const on = workingParts.includes(pt);
                return `<button type="button" data-sf-pt="${esc(pt)}" class="sf-pt-chip px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${on ? 'bg-violet-600 text-white border-violet-600' : 'bg-slate-50 text-slate-600 border-slate-200'}">${on ? '✓ ' : ''}${esc(pt)}</button>`;
              }).join('')}
            </div>
          </div>
        `;
      }).join('');

      groupsWrap.querySelectorAll('.sf-pt-chip').forEach(btn => btn.addEventListener('click', () => {
        const pt = btn.dataset.sfPt;
        if (workingParts.includes(pt)) {
          if (workingParts.length <= 1) {
            showToast('最低1つは使用パートを選択してください', 'warn');
            return;
          }
          workingParts = workingParts.filter(x => x !== pt);
        } else {
          workingParts.push(pt);
        }
        workingParts = orderedAllParts();
        renderGroupBoxes();
      }));
    };

    const updateRegisterRepVisibility = () => {
      if (!registerRepWrap) return;
      if (linkedRepId) {
        registerRepWrap.classList.add('hidden');
        if (registerRepChk) registerRepChk.checked = false;
      } else {
        registerRepWrap.classList.remove('hidden');
      }
    };

    const renderAutoMatchHint = () => {
      if (!autoHintEl || !hasRepModule) return;
      if (linkedRepId) {
        autoHintEl.classList.add('hidden');
        autoHintEl.innerHTML = '';
        return;
      }
      const typed = String(titleInp?.value || '').trim();
      const norm = typeof normalizeTitleKey === 'function' ? normalizeTitleKey(typed) : '';
      if (!norm || norm.length < 1) {
        autoHintEl.classList.add('hidden');
        autoHintEl.innerHTML = '';
        return;
      }
      const allRep = getSongDatabaseList();
      const matches = allRep.filter(rep => {
        if (!rep) return false;
        if (typeof getCachedRepertoireComputed === 'function') {
          const { fullKey, shortKey } = getCachedRepertoireComputed(rep);
          return fullKey === norm || (shortKey && shortKey === norm);
        }
        return normalizeTitleKey(rep.title) === norm;
      }).slice(0, 3);

      if (!matches.length) {
        autoHintEl.classList.add('hidden');
        autoHintEl.innerHTML = '';
        return;
      }
      autoHintEl.classList.remove('hidden');
      autoHintEl.innerHTML = `
        <div class="p-2 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-center gap-1.5 flex-wrap">
          <span class="text-[10px] font-extrabold text-emerald-900">💡 楽曲DBに一致候補あり：</span>
          ${matches.map(rep => {
            const vb = typeof getVoicingBadgeMeta === 'function' ? getVoicingBadgeMeta(rep.voicing) : null;
            return `
            <button type="button" data-sf-hint-rep="${esc(rep.id)}"
              class="sf-hint-rep-btn px-2 py-0.5 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-extrabold transition inline-flex items-center gap-1">
              <span>🔗 ${esc(rep.title)}</span>
              ${vb ? `<span class="px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${vb.cls}">${esc(vb.label)}</span>` : (rep.voicing ? `<span>（${esc(rep.voicing)}）</span>` : '')}
              <span>を紐づける</span>
            </button>
          `;
          }).join('')}
        </div>
      `;
      autoHintEl.querySelectorAll('.sf-hint-rep-btn').forEach(b => b.addEventListener('click', () => {
        const rep = findRepById(b.dataset.sfHintRep);
        if (rep) applyRepertoireSelection(rep, { keepExistingTitle: Boolean(existingSong) });
      }));
    };

    let autoFilledFolderUrl = '';
    let autoFilledRefUrl = '';

    const applyRepertoireSelection = (rep, opts = {}) => {
      if (!rep) return;
      const inf = typeof inferSongPrefillFromRepertoire === 'function'
        ? inferSongPrefillFromRepertoire(rep)
        : { title: rep.title || '', composer: rep.composer || '', suiteName: '', suiteOrder: null, parts: workingParts, accompaniment: '', folderUrl: rep.folderUrl || '', referenceUrl: rep.referenceUrl || '' };

      linkedRepId = rep.id;
      repPickerOpen = false;

      if (titleInp && (!opts.keepExistingTitle || !titleInp.value.trim())) {
        titleInp.value = inf.title || rep.title || '';
      }
      if (compInp && (!opts.keepExistingTitle || inf.composer || rep.composer || !compInp.value.trim())) {
        compInp.value = inf.composer || rep.composer || '';
      }
      if (suiteInp && (!opts.keepExistingTitle || inf.suiteName || !suiteInp.value.trim())) {
        suiteInp.value = inf.suiteName || '';
      }
      if (suiteOrdInp && (!opts.keepExistingTitle || inf.suiteOrder || !suiteOrdInp.value.trim())) {
        suiteOrdInp.value = inf.suiteOrder || '';
      }
      if (accSel && (!opts.keepExistingTitle || inf.accompaniment || !accSel.value)) {
        accSel.value = inf.accompaniment || '';
      }
      // 候補曲を切り替えた際、前の候補曲から自動入力されたURLが残らないようクリア・上書き
      if (folderInp && (!existingSong || !folderInp.value.trim() || folderInp.value.trim() === autoFilledFolderUrl || inf.folderUrl)) {
        folderInp.value = inf.folderUrl || '';
        autoFilledFolderUrl = folderInp.value.trim();
      }
      if (refInp && (!existingSong || existingCuratedRefs.length <= 1) && (!existingSong || !refInp.value.trim() || refInp.value.trim() === autoFilledRefUrl || inf.referenceUrl)) {
        refInp.value = inf.referenceUrl || '';
        autoFilledRefUrl = refInp.value.trim();
      }
      if (!opts.keepExistingTitle && Array.isArray(inf.parts) && inf.parts.length) {
        workingParts = [...inf.parts];
        if (workingParts.some(p => p.includes('メゾ') || p.includes('バリトン'))) {
          showExtraGroups = true;
          if (extraBtn) extraBtn.textContent = 'メゾ・バリトンを隠す';
        }
        renderGroupBoxes();
      }

      updateRegisterRepVisibility();
      renderAutoMatchHint();
      renderRepSection();
      showToast(`🗄️『${rep.title}』の情報を反映・紐づけました`, 'success');
    };

    const renderRepCandidatesHTML = () => {
      const allRep = getSongDatabaseList();
      const q = repQuery.trim().toLowerCase();
      const words = q ? q.split(/[\s　]+/).filter(Boolean) : [];
      const activePool = typeof getActiveSongs === 'function' ? getActiveSongs() : [];
      const activeLookup = typeof buildSongTitleLookupMap === 'function' ? buildSongTitleLookupMap(activePool) : null;

      const filtered = allRep.filter(it => {
        if (!it) return false;
        if (repVoicing !== 'all' && !String(it.voicing || '').includes(repVoicing)) return false;
        if (words.length) {
          const hay = typeof getCachedRepertoireComputed === 'function'
            ? getCachedRepertoireComputed(it).hay
            : `${it.title || ''} ${it.composer || ''} ${it.voicing || ''} ${it.usage || ''}`.toLowerCase();
          if (!words.every(w => hay.includes(w))) return false;
        }
        return true;
      });

      const shown = filtered.slice(0, 30);
      if (!shown.length) {
        return `<p class="text-[11px] text-slate-400 text-center py-3">一致する楽曲が見つかりません（下のフォームから手入力で追加できます）</p>`;
      }

      return `
        <div class="flex items-center justify-between text-[10px] text-slate-500 px-0.5">
          <span>候補 ${filtered.length}曲${filtered.length > shown.length ? `（先頭${shown.length}曲）` : ''}</span>
          <span>タップで自動入力</span>
        </div>
        <div class="space-y-1 max-h-44 overflow-y-auto pr-0.5">
          ${shown.map(it => {
            const activeHit = (activeLookup && typeof findPracticeSongFromLookup === 'function')
              ? findPracticeSongFromLookup(it, activeLookup)
              : null;
            const isAlreadyActive = Boolean(activeHit && (!existingSong || activeHit.id !== existingSong.id));
            const vb = typeof getVoicingBadgeMeta === 'function' ? getVoicingBadgeMeta(it.voicing) : null;
            return `
              <div class="p-2 rounded-xl bg-white hover:bg-indigo-50/80 border ${linkedRepId === it.id ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-200'} flex items-center justify-between gap-2 transition">
                <button type="button" data-sf-pick-rep="${esc(it.id)}" class="sf-pick-rep-btn min-w-0 flex-1 text-left">
                  <div class="flex items-center gap-1 flex-wrap">
                    <span class="text-xs font-extrabold text-slate-900 break-words">${esc(it.title || '（無題）')}</span>
                    ${vb ? `<span class="px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${vb.cls}">${esc(vb.label)}</span>` : (it.voicing ? `<span class="px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-violet-900 text-[9px] font-extrabold">${esc(it.voicing)}</span>` : '')}
                    ${it.folderUrl ? '<span class="px-1 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[9px] font-extrabold">📁楽譜</span>' : ''}
                    ${it.referenceUrl ? '<span class="px-1 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[9px] font-extrabold">▶️音源</span>' : ''}
                    ${isAlreadyActive ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[9px] font-extrabold">練習中</span>' : ''}
                  </div>
                  <p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(it.composer || '作曲者未記載')}${it.usage ? ` ／ ${esc(it.usage)}` : ''}</p>
                </button>
                <div class="flex items-center gap-1 shrink-0">
                  ${(isAlreadyActive && !existingSong && typeof onDone === 'function') ? `
                    <button type="button" data-sf-use-existing="${esc(activeHit.id)}"
                      class="sf-use-existing-btn px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold shadow-sm">
                      そのまま追加
                    </button>
                  ` : `
                    <button type="button" data-sf-pick-rep="${esc(it.id)}"
                      class="sf-pick-rep-btn px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                      選択
                    </button>
                  `}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    };

    const bindRepCandidateClicks = container => {
      if (!container) return;
      container.querySelectorAll('.sf-pick-rep-btn').forEach(b => b.addEventListener('click', () => {
        const rep = findRepById(b.dataset.sfPickRep);
        if (rep) applyRepertoireSelection(rep);
      }));
      container.querySelectorAll('.sf-use-existing-btn').forEach(b => b.addEventListener('click', () => {
        const targetSong = (db.songs || []).find(s => s.id === b.dataset.sfUseExisting);
        if (!targetSong) return;
        closeModal(true);
        if (typeof onDone === 'function') onDone(targetSong);
        showToast(`✅ 登録済みの『${targetSong.title}』を追加しました`, 'success');
      }));
    };

    const renderRepSection = () => {
      if (!repSection || !hasRepModule) return;
      const linkedRep = findRepById(linkedRepId);
      const totalRepCount = getSongDatabaseList().length;

      if (linkedRep && !repPickerOpen) {
        repSection.innerHTML = `
          <div class="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="text-[10px] font-extrabold text-emerald-800">🔗 楽曲データベースと紐づけ中</p>
              <p class="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                <span class="truncate">${esc(linkedRep.title)}</span>
                ${(() => {
                  const vb = typeof getVoicingBadgeMeta === 'function' ? getVoicingBadgeMeta(linkedRep.voicing) : null;
                  if (vb) return `<span class="px-1.5 py-0.5 rounded border text-[10px] font-extrabold whitespace-nowrap ${vb.cls}">${esc(vb.label)}</span>`;
                  return linkedRep.voicing ? `<span class="text-[10px] font-bold text-violet-800">（${esc(linkedRep.voicing)}）</span>` : '';
                })()}
              </p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" id="sf-rep-change-btn" class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-extrabold">変更</button>
              <button type="button" id="sf-rep-unlink-btn" class="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-extrabold">解除</button>
            </div>
          </div>
        `;
        repSection.querySelector('#sf-rep-change-btn')?.addEventListener('click', () => {
          repPickerOpen = true;
          renderRepSection();
          repSection.querySelector('#sf-rep-search')?.focus();
        });
        repSection.querySelector('#sf-rep-unlink-btn')?.addEventListener('click', () => {
          linkedRepId = '';
          updateRegisterRepVisibility();
          renderAutoMatchHint();
          renderRepSection();
          showToast('楽曲DBとの紐づけを解除しました', 'info');
        });
        return;
      }

      const showList = Boolean(repPickerOpen || repQuery.trim() || repVoicing !== 'all');
      repSection.innerHTML = `
        <div class="p-2.5 rounded-2xl bg-slate-50 border border-indigo-200/90 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-extrabold text-indigo-950">🗄️ 楽曲データベースから選んで自動入力（全${totalRepCount}曲）</span>
            <button type="button" id="sf-rep-toggle-list" class="px-2 py-0.5 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[10px] font-extrabold shrink-0">
              ${showList ? '▲ 閉じる' : '▼ 一覧から選ぶ'}
            </button>
          </div>
          <div class="relative">
            <input id="sf-rep-search" type="search" value="${esc(repQuery)}"
              placeholder="🔍 曲名・作曲者・備考で検索（例：信長 / 風のうた）"
              class="w-full pl-3 pr-8 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold">
            <button type="button" id="sf-rep-clear" aria-label="楽曲DB紐づけを解除" class="${repQuery ? '' : 'hidden '}absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-extrabold">×</button>
          </div>
          <div id="sf-rep-expand-area" class="${showList ? '' : 'hidden '}space-y-2">
            <div class="flex items-center gap-1 flex-wrap">
              ${['all', '混声', '女声', '男声'].map(v => `
                <button type="button" data-sf-rep-v="${v}"
                  class="sf-rep-v-btn px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${repVoicing === v ? 'bg-violet-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}">
                  ${v === 'all' ? '編成すべて' : v}
                </button>
              `).join('')}
            </div>
            <div id="sf-rep-candidates" class="space-y-1.5">
              ${showList ? renderRepCandidatesHTML() : ''}
            </div>
          </div>
        </div>
      `;

      const searchEl = repSection.querySelector('#sf-rep-search');
      const clearEl = repSection.querySelector('#sf-rep-clear');
      const expandArea = repSection.querySelector('#sf-rep-expand-area');
      const candWrap = repSection.querySelector('#sf-rep-candidates');
      const toggleBtn = repSection.querySelector('#sf-rep-toggle-list');

      bindRepCandidateClicks(candWrap);

      toggleBtn?.addEventListener('click', () => {
        if (showList) {
          repPickerOpen = false;
          repQuery = '';
          repVoicing = 'all';
        } else {
          repPickerOpen = true;
        }
        renderRepSection();
      });

      repSection.querySelectorAll('.sf-rep-v-btn').forEach(b => b.addEventListener('click', () => {
        repVoicing = b.dataset.sfRepV || 'all';
        repPickerOpen = true;
        renderRepSection();
      }));

      let isComposing = false;
      const updatePickerQuery = val => {
        repQuery = val;
        clearEl?.classList.toggle('hidden', !val);
        const openNow = Boolean(repPickerOpen || val.trim() || repVoicing !== 'all');
        expandArea?.classList.toggle('hidden', !openNow);
        if (toggleBtn) toggleBtn.textContent = openNow ? '▲ 閉じる' : '▼ 一覧から選ぶ';
        if (openNow && candWrap) {
          candWrap.innerHTML = renderRepCandidatesHTML();
          bindRepCandidateClicks(candWrap);
        }
      };

      searchEl?.addEventListener('focus', () => {
        if (!repPickerOpen) {
          repPickerOpen = true;
          expandArea?.classList.remove('hidden');
          if (toggleBtn) toggleBtn.textContent = '▲ 閉じる';
          if (candWrap && !candWrap.innerHTML.trim()) {
            candWrap.innerHTML = renderRepCandidatesHTML();
            bindRepCandidateClicks(candWrap);
          }
        }
      });
      searchEl?.addEventListener('compositionstart', () => { isComposing = true; });
      searchEl?.addEventListener('compositionend', e => {
        isComposing = false;
        updatePickerQuery(e.target.value);
      });
      searchEl?.addEventListener('input', e => {
        if (isComposing || e.isComposing) return;
        updatePickerQuery(e.target.value);
      });

      clearEl?.addEventListener('click', () => {
        updatePickerQuery('');
        if (searchEl) {
          searchEl.value = '';
          searchEl.focus();
        }
      });
    };

    renderGroupBoxes();
    renderRepSection();
    renderAutoMatchHint();

    if (hasRepModule && !db.songDatabaseInitialized && typeof fetchAndCacheRepertoireFromSupabase === 'function') {
      fetchAndCacheRepertoireFromSupabase().then(updated => {
        if (!updated || !root.isConnected) return;
        renderRepSection();
        renderAutoMatchHint();
      });
    }

    titleInp?.addEventListener('input', () => {
      renderAutoMatchHint();
    });

    extraBtn?.addEventListener('click', () => {
      showExtraGroups = !showExtraGroups;
      extraBtn.textContent = showExtraGroups ? 'メゾ・バリトンを隠す' : '＋メゾ・バリトンを表示';
      renderGroupBoxes();
    });

    root.querySelectorAll('.sf-pick-suite').forEach(b => b.addEventListener('click', () => {
      const sn = b.dataset.pickSuite || '';
      if (suiteInp) suiteInp.value = sn;
      // 曲順が空欄の場合は、その組曲の次の番号を自動補完
      if (suiteOrdInp && !suiteOrdInp.value && sn) {
        const maxOrder = (db.songs || [])
          .filter(s => !existingSong || s.id !== existingSong.id)
          .map(s => getSongAttrs(s.id))
          .filter(a => a.suiteName === sn)
          .reduce((mx, a) => Math.max(mx, a.suiteOrder || 0), 0);
        suiteOrdInp.value = String(maxOrder + 1);
      }
    }));

    root.querySelectorAll('.sfpr-btn').forEach(b => b.addEventListener('click', () => {
      const pr = PART_PRESETS.find(x => x.id === b.dataset.sfPreset);
      if (!pr) return;
      workingParts = [...pr.parts];
      if (workingParts.some(p => p.includes('メゾ') || p.includes('バリトン'))) {
        showExtraGroups = true;
        if (extraBtn) extraBtn.textContent = 'メゾ・バリトンを隠す';
      }
      renderGroupBoxes();
    }));

    const delConfirmBox = root.querySelector('#sf-del-confirm-box');
    root.querySelector('#sf-del-song-btn')?.addEventListener('click', () => {
      delConfirmBox?.classList.toggle('hidden');
    });
    root.querySelector('#sf-del-cancel-btn')?.addEventListener('click', () => {
      delConfirmBox?.classList.add('hidden');
    });
    root.querySelector('#sf-del-exec-btn')?.addEventListener('click', async e => {
      if (!existingSong) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '削除中...';
      const ok = await deleteSongCompletely(existingSong);
      if (ok) {
        closeModal(true);
        renderView();
      } else {
        btn.disabled = false;
        btn.textContent = '🗑️ 完全に削除する';
      }
    });

    root.querySelector('#song-modal-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (!sb) return;
      const title = titleInp?.value.trim() || '';
      if (!title) {
        showToast('曲名を入力してください', 'warn');
        return;
      }
      const folderUrlRaw = folderInp?.value.trim() || '';
      if (folderUrlRaw && !/^https?:\/\//i.test(folderUrlRaw)) {
        showToast('楽譜フォルダURLは https:// から始まるリンクを入力してください', 'warn');
        return;
      }
      const refUrlRaw = refInp?.value.trim() || '';
      if (refUrlRaw && !/^https?:\/\//i.test(refUrlRaw)) {
        showToast('参考音源URLは https:// から始まるリンクを入力してください', 'warn');
        return;
      }

      const composer = compInp?.value.trim() || '未設定';
      const lyricist = root.querySelector('#sf-lyricist')?.value.trim() || '';
      const suiteName = suiteInp?.value.trim() || '';
      const parsedOrder = parseInt(suiteOrdInp?.value || '', 10);
      const suiteOrder = (suiteName && parsedOrder > 0) ? parsedOrder : null;
      const accompaniment = accSel?.value || '';
      const activeChk = root.querySelector('#sf-active');
      const active = activeChk ? Boolean(activeChk.checked) : true;
      const shouldRegisterRep = Boolean(!linkedRepId && canEditRep && registerRepChk?.checked && typeof upsertOrLinkSongToRepertoire === 'function');

      const submitBtn = root.querySelector('#sf-submit-btn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '保存中...';
      }

      const nowIso = new Date().toISOString();
      const orderedParts = orderedAllParts();

      try {
        let savedRow = null;
        if (existingSong) {
          // 既存曲の編集時は他メンバーが更新した milestones を上書きしないよう対象カラムのみ update
          const patch = {
            title,
            composer,
            active,
            parts: orderedParts,
            updated_at: nowIso
          };
          const updRes = await sb.from('songs').update(patch).eq('id', existingSong.id).select('id');
          if (updRes.error) {
            showToast(updRes.error.message, 'error');
            return;
          }
          assertAffectedRows(updRes, 1, '曲が見つからないか、更新の権限がありません');
          savedRow = { ...existingSong, ...patch };
        } else {
          const newRow = {
            id: genId('song'),
            title,
            composer,
            event_name: '本番ステージ',
            target_date: offsetDateISO(30),
            active,
            parts: orderedParts,
            milestones: [],
            updated_at: nowIso
          };
          const { error } = await sb.from('songs').upsert(newRow);
          if (error) {
            showToast(error.message, 'error');
            return;
          }
          savedRow = newRow;
        }

        const idx = db.songs.findIndex(s => s.id === savedRow.id);
        if (idx >= 0) db.songs[idx] = savedRow;
        else db.songs.push(savedRow);

        let finalRepId = linkedRepId;
        let repSyncResult = null;
        if (shouldRegisterRep) {
          try {
            repSyncResult = await upsertOrLinkSongToRepertoire({
              title,
              composer,
              lyricist,
              suiteName,
              suiteOrder,
              parts: orderedParts,
              accompaniment,
              folderUrl: folderUrlRaw,
              referenceUrl: refUrlRaw
            });
            if (repSyncResult?.item?.id) {
              finalRepId = repSyncResult.item.id;
            }
          } catch (repErr) {
            console.warn('[ChoirLog repertoire sync warning]', repErr);
          }
        }

        const finalLinkedRep = findRepById(finalRepId);
        const coveredByRep = Boolean(
          refUrlRaw &&
          finalLinkedRep &&
          (typeof getRepertoireAllReferences === 'function'
            ? getRepertoireAllReferences(finalLinkedRep).some(rr => rr.url === refUrlRaw)
            : finalLinkedRep.referenceUrl === refUrlRaw)
        );

        let nextReferences = [];
        if (existingSong) {
          if (existingCuratedRefs.length === 1) {
            if (refUrlRaw && !coveredByRep) {
              nextReferences = refUrlRaw === existingCuratedRefs[0].url
                ? [existingCuratedRefs[0]]
                : [{ ...existingCuratedRefs[0], url: refUrlRaw }];
            }
          } else {
            nextReferences = [...existingCuratedRefs];
          }
        }
        if (refUrlRaw && !coveredByRep && !nextReferences.some(r => r.url === refUrlRaw)) {
          const media = typeof parseRepertoireRefMedia === 'function'
            ? parseRepertoireRefMedia(refUrlRaw)
            : { label: '🎧 お手本参考音源' };
          nextReferences.push({
            id: genId('sref'),
            label: media.label || '🎧 お手本参考音源',
            url: refUrlRaw,
            note: ''
          });
        }

        const finalFolderUrl = (folderUrlRaw && (!finalLinkedRep || finalLinkedRep.folderUrl !== folderUrlRaw))
          ? folderUrlRaw
          : '';

        const singleAttr = {
          suiteName,
          suiteOrder,
          lyricist,
          accompaniment,
          repertoireId: finalRepId,
          folderUrl: finalFolderUrl,
          references: nextReferences
        };

        let attrWarn = false;
        try {
          if (typeof updateSingleSongAttrInSupabase === 'function') {
            await updateSingleSongAttrInSupabase(savedRow.id, singleAttr);
          } else {
            await saveSongAttrsToSupabase({ ...(db.songAttrs || {}), [savedRow.id]: singleAttr });
          }
        } catch (_) {
          attrWarn = true;
        }

        if (active) {
          ui.selectedSongId = savedRow.id;
          if (ui.songListScope === 'archived') ui.songListScope = 'active';
        } else if (ui.songListScope === 'archived' || ui.songListScope === 'all' || (existingSong && existingSong.active === false)) {
          // アーカイブ曲を編集保存した際に強制的に現役曲一覧へ戻されないよう現在の選択・スコープを維持
          ui.selectedSongId = savedRow.id;
          if (ui.songListScope !== 'all') ui.songListScope = 'archived';
        } else {
          ui.selectedSongId = getActiveSongs()[0]?.id || savedRow.id;
        }
        closeModal(true);
        renderView();
        const repMsg = repSyncResult?.mode === 'added'
          ? '（楽曲DBにも登録しました）'
          : ((repSyncResult?.mode === 'updated' || repSyncResult?.mode === 'linked') ? '（既存の楽曲DBと紐づけました）' : '');
        showToast(
          attrWarn
            ? `『${title}』を保存しました（※組曲属性の保存は顧問権限またはSQL反映後に有効）`
            : `『${title}』を保存しました！${repMsg}`,
          attrWarn ? 'warn' : 'success'
        );
        if (typeof onDone === 'function') onDone(savedRow);
      } catch (err) {
        showToast(`通信エラー：${err?.message || err}`, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = existingSong ? '✅ 曲の変更を保存する' : '🎼 この曲を登録する';
        }
      }
    });
  });
}

/**
 * 🎧 曲ごとのお手本・上手な参考音源 追加・管理モーダル
 */
function openSongReferencesModal(song) {
  if (!song || !canEditPartPlan()) {
    showToast('お手本音源の追加・管理は顧問・指導者・リーダーのみ可能です', 'warn');
    return;
  }
  let confirmDeleteId = '';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-sm font-extrabold text-slate-900 truncate">🎧 お手本・参考音源の管理：${esc(song.title)}</h2>
          <p class="text-[10px] font-bold text-slate-500">YouTube（?t=秒数指定OK）・Googleドライブ音源・動画リンクを複数登録できます</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>

      <form id="sref-add-form" class="p-3.5 rounded-2xl bg-rose-50/60 border border-rose-200 space-y-2.5">
        <p class="text-[11px] font-extrabold text-rose-950">＋ 新しいお手本・参考音源を追加</p>
        <div class="flex flex-wrap gap-1">
          ${SONG_REFERENCE_LABEL_PRESETS.map(lb => `
            <button type="button" data-sref-preset="${esc(lb)}"
              class="sref-preset-chip px-2 py-0.5 rounded-lg bg-white hover:bg-rose-100 border border-rose-200 text-rose-900 text-[10px] font-extrabold">
              ${esc(lb)}
            </button>
          `).join('')}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-1.5">
          <input id="sref-label" type="text" maxlength="60" placeholder="タイトル・演奏団体名（例：〇〇高校 全国金賞）"
            class="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs font-bold">
          <input id="sref-url" type="url" required placeholder="https://youtu.be/... または Drive共有URL *"
            class="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs">
        </div>
        <input id="sref-note" type="text" maxlength="140" placeholder="聴きどころメモ（任意・例：冒頭の母音の揃い方と35小節〜のクレッシェンドが理想！）"
          class="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs">
        <button type="submit" id="sref-submit-btn"
          class="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm transition">
          🎧 この参考音源を追加する
        </button>
      </form>

      <div class="space-y-1.5">
        <p class="text-[11px] font-extrabold text-slate-700">登録済みのお手本音源一覧</p>
        <div id="sref-list-wrap" class="space-y-2 max-h-72 overflow-y-auto"></div>
      </div>
    </div>
  `, root => {
    const listWrap = root.querySelector('#sref-list-wrap');
    const labelIn = root.querySelector('#sref-label');
    const urlIn = root.querySelector('#sref-url');
    const noteIn = root.querySelector('#sref-note');

    root.querySelectorAll('.sref-preset-chip').forEach(btn => btn.addEventListener('click', () => {
      if (labelIn) {
        labelIn.value = btn.dataset.srefPreset || '';
        labelIn.focus();
      }
    }));

    const saveCuratedReferences = async nextRefs => {
      const cur = getSongAttrs(song.id);
      const nextSingle = {
        ...cur,
        references: nextRefs
      };
      if (typeof updateSingleSongAttrInSupabase === 'function') {
        await updateSingleSongAttrInSupabase(song.id, nextSingle);
      } else {
        await saveSongAttrsToSupabase({ ...(db.songAttrs || {}), [song.id]: nextSingle });
      }
    };

    const drawRefs = () => {
      const allRefs = getCombinedSongReferences(song);
      if (!allRefs.length) {
        listWrap.innerHTML = '<p class="text-center text-xs text-slate-400 py-4">まだ登録された参考音源はありません</p>';
        return;
      }
      listWrap.innerHTML = allRefs.map(r => {
        const isConfirm = confirmDeleteId === r.id;
        return `
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2">
            <div class="min-w-0 space-y-0.5">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-extrabold text-slate-900 break-words">${esc(r.label)}</span>
                ${r.source === 'archive' ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">🗄️ デジタル書庫から自動連動</span>' : ''}
              </div>
              ${r.note ? `<p class="text-[10px] text-slate-600 break-words">💡 ${esc(r.note)}</p>` : ''}
              <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" class="block text-[10px] text-indigo-600 hover:underline truncate">${esc(r.url)}</a>
            </div>
            ${r.source === 'curated' ? `
              <button type="button" data-sref-del="${esc(r.id)}"
                class="sref-del-btn px-2.5 py-1 rounded-xl ${isConfirm ? 'bg-rose-600 text-white' : 'bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700'} text-[10px] font-extrabold shrink-0">
                ${isConfirm ? '本当に削除？' : '削除'}
              </button>
            ` : ''}
          </div>
        `;
      }).join('');

      listWrap.querySelectorAll('.sref-del-btn').forEach(btn => btn.addEventListener('click', async () => {
        const rid = btn.dataset.srefDel;
        if (confirmDeleteId !== rid) {
          confirmDeleteId = rid;
          drawRefs();
          return;
        }
        btn.disabled = true;
        try {
          const curRefs = Array.isArray(getSongAttrs(song.id).references) ? getSongAttrs(song.id).references : [];
          const nextRefs = curRefs.filter(x => x.id !== rid);
          await saveCuratedReferences(nextRefs);
          confirmDeleteId = '';
          if (ui.playingSongRefKey && ui.playingSongRefKey.endsWith(`__${rid}`)) {
            ui.playingSongRefKey = '';
          }
          drawRefs();
          renderView();
          showToast('🗑️ 参考音源を削除しました', 'info');
        } catch (err) {
          btn.disabled = false;
          showToast(`削除エラー：${err?.message || err}`, 'error');
        }
      }));
    };

    drawRefs();

    root.querySelector('#sref-add-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const u = urlIn?.value.trim() || '';
      if (!u || !/^https?:\/\//i.test(u)) {
        showToast('https:// から始まる参考音源URLを入力してください', 'warn');
        return;
      }
      const lb = labelIn?.value.trim() || '';
      const nt = noteIn?.value.trim() || '';
      const subBtn = root.querySelector('#sref-submit-btn');
      if (subBtn) { subBtn.disabled = true; subBtn.textContent = '追加中...'; }

      try {
        const curRefs = Array.isArray(getSongAttrs(song.id).references) ? getSongAttrs(song.id).references : [];
        if (curRefs.some(x => x.url === u)) {
          showToast('同じURLがすでに登録されています', 'warn');
          return;
        }
        const media = typeof parseRepertoireRefMedia === 'function' ? parseRepertoireRefMedia(u) : { label: '🎧 お手本参考音源' };
        const newItem = {
          id: genId('sref'),
          label: lb || media.label || '🎧 お手本参考音源',
          url: u,
          note: nt
        };
        await saveCuratedReferences([...curRefs, newItem]);
        if (labelIn) labelIn.value = '';
        if (urlIn) urlIn.value = '';
        if (noteIn) noteIn.value = '';
        drawRefs();
        renderView();
        showToast('🎧 お手本・参考音源を追加しました！', 'success');
      } catch (err) {
        showToast(`保存エラー：${err?.message || err}`, 'error');
      } finally {
        if (subBtn) { subBtn.disabled = false; subBtn.textContent = '🎧 この参考音源を追加する'; }
      }
    });
  });
}

/**
 * ⚙️ 曲一覧・追加・削除モーダル（一覧から連続削除＆非表示曲のワンタップ再表示に対応）
 */
function openSongManagerModal() {
  let pendingDeleteId = '';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 id="sm-modal-title" class="text-sm font-extrabold text-slate-900">🎼 曲一覧・追加・削除</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <button type="button" id="sm-new-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
        ＋ 新しい曲を追加（楽曲DB・手入力）
      </button>
      <div id="sm-list-wrap" class="space-y-2 max-h-80 overflow-y-auto"></div>
    </div>
  `, root => {
    const titleEl = root.querySelector('#sm-modal-title');
    const listWrap = root.querySelector('#sm-list-wrap');
    const canManage = canEditPartPlan();

    const drawList = () => {
      const sortedSongs = sortSongsBySuite(db.songs || []);
      if (titleEl) titleEl.textContent = `🎼 曲一覧・追加・削除（全${sortedSongs.length}曲）`;

      if (!sortedSongs.length) {
        listWrap.innerHTML = '<p class="text-center text-xs text-slate-400 py-5">曲が登録されていません</p>';
        return;
      }

      listWrap.innerHTML = sortedSongs.map(s => {
        const at = getSongAttrs(s.id);
        const acc = formatAccompanimentLabel(at.accompaniment);
        const isArchived = s.active === false;
        const isConfirming = pendingDeleteId === s.id;
        return `
          <div class="p-3 rounded-2xl ${isConfirming ? 'bg-rose-50 border-rose-300' : (isArchived ? 'bg-slate-100 opacity-80 border-slate-200' : 'bg-slate-50 border-slate-200')} border space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1 flex-wrap">
                  ${isArchived ? '<span class="px-1.5 py-0.5 rounded bg-slate-300 text-slate-700 text-[9px] font-extrabold">非表示中</span>' : ''}
                  ${at.suiteName ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-extrabold">📚 ${esc(at.suiteName)}${at.suiteOrder ? ` #${at.suiteOrder}` : ''}</span>` : ''}
                  ${acc ? `<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold">${esc(acc)}</span>` : ''}
                </div>
                <p class="text-xs font-extrabold text-slate-900 break-words mt-0.5">${esc(s.title)}</p>
                <p class="text-[10px] text-slate-500 truncate">${esc(getSongParts(s).join('・'))}</p>
              </div>
              <div class="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                ${(isArchived && canManage) ? `<button type="button" data-sm-restore="${esc(s.id)}" class="sm-restore-btn px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">🔄 再表示</button>` : ''}
                ${(!isArchived && canManage) ? `<button type="button" data-sm-archive="${esc(s.id)}" class="sm-archive-btn px-2 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold">🗂️ 履歴へ</button>` : ''}
                <button type="button" data-sm-ed="${esc(s.id)}" class="sm-ed-btn px-2.5 py-1 rounded-xl bg-white border border-slate-300 text-slate-800 text-[10px] font-extrabold">編集</button>
                ${isAdvisor() ? `<button type="button" data-sm-del="${esc(s.id)}" class="sm-del-btn px-2 py-1 rounded-xl ${isConfirming ? 'bg-slate-200 text-slate-700' : 'bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700'} text-[10px] font-extrabold">${isConfirming ? '戻す' : '🗑️ 完全削除'}</button>` : ''}
              </div>
            </div>
            ${isConfirming ? `
              <div class="pt-1.5 border-t border-rose-200 flex items-center justify-between gap-2">
                <span class="text-[10px] font-extrabold text-rose-800 break-words">『${esc(s.title)}』を完全に削除しますか？</span>
                <button type="button" data-sm-del-exec="${esc(s.id)}" class="sm-del-exec-btn px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold shrink-0 shadow-sm">本当に削除する</button>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

      listWrap.querySelectorAll('.sm-restore-btn').forEach(b => b.addEventListener('click', async () => {
        if (!sb) return;
        const target = (db.songs || []).find(s => s.id === b.dataset.smRestore);
        if (!target) return;
        b.disabled = true;
        try {
          const updRes = await sb.from('songs').update({ active: true, updated_at: new Date().toISOString() }).eq('id', target.id).select('id');
          if (updRes.error) {
            b.disabled = false;
            showToast(updRes.error.message, 'error');
            return;
          }
          assertAffectedRows(updRes, 1, '曲が見つからないか、更新の権限がありません');
          target.active = true;
          ui.selectedSongId = target.id;
          drawList();
          renderView();
          showToast(`🎼『${target.title}』を再表示しました`, 'success');
        } catch (err) {
          b.disabled = false;
          showToast(`更新エラー：${err?.message || err}`, 'error');
        }
      }));

      listWrap.querySelectorAll('.sm-archive-btn').forEach(b => b.addEventListener('click', async () => {
        if (!sb) return;
        const target = (db.songs || []).find(s => s.id === b.dataset.smArchive);
        if (!target) return;
        b.disabled = true;
        try {
          const updRes = await sb.from('songs').update({ active: false, updated_at: new Date().toISOString() }).eq('id', target.id).select('id');
          if (updRes.error) {
            b.disabled = false;
            showToast(updRes.error.message, 'error');
            return;
          }
          assertAffectedRows(updRes, 1, '曲が見つからないか、更新の権限がありません');
          target.active = false;
          drawList();
          renderView();
          showToast(`🗂️『${target.title}』を過去の曲（履歴）へ移しました`, 'info');
        } catch (err) {
          b.disabled = false;
          showToast(`更新エラー：${err?.message || err}`, 'error');
        }
      }));

      listWrap.querySelectorAll('.sm-ed-btn').forEach(b => b.addEventListener('click', () => {
        const target = (db.songs || []).find(s => s.id === b.dataset.smEd);
        if (target) openSongFormModal(target);
      }));

      listWrap.querySelectorAll('.sm-del-btn').forEach(b => b.addEventListener('click', () => {
        const id = b.dataset.smDel;
        pendingDeleteId = pendingDeleteId === id ? '' : id;
        drawList();
      }));

      listWrap.querySelectorAll('.sm-del-exec-btn').forEach(b => b.addEventListener('click', async () => {
        const target = (db.songs || []).find(s => s.id === b.dataset.smDelExec);
        if (!target) return;
        b.disabled = true;
        b.textContent = '削除中...';
        const ok = await deleteSongCompletely(target);
        pendingDeleteId = '';
        if (ok) {
          drawList();
          renderView();
        } else {
          drawList();
        }
      }));
    };

    root.querySelector('#sm-new-btn')?.addEventListener('click', () => openSongFormModal(null));
    drawList();
  });
}

// ----------------------------------------------------------------------------
// 4. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.songs = {
  title: '🎼 曲・マイルストーン',
  render: renderSongsView,
  bind: bindSongsEvents
};
// ============================================================================
// End of js/songs_events.js

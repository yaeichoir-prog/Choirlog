/** ChoirLog Tasks & Milestones Module（自動課題化・マイルストーン連携） */
// ============================================================================
// 課題一覧（tasks）／マイルストーン一覧・詳細（milestones）／AIマイルストーン提案
// 依存: core.js（db, sb, ui, esc, openModal, closeModal, showToast, refreshMilestonesAndTasks, rebuildSongMilestones）
// ============================================================================
window.ChoirViews = window.ChoirViews || {};

const TK_TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
const TK_NONE = 9999;
const TK = {
  view: 'tasks',          // 'tasks' | 'milestones'
  songId: '',
  sort: 'measure',        // 'measure' | 'tag'
  assign: 'unassigned',   // 'unassigned' | 'all'
  status: 'open',         // 'open' | 'done'
  selected: new Set(),
  openSrc: new Set(),
  msFold: new Map(),      // マイルストーンカード内の課題アコーディオン開閉状態 (id -> boolean)
  msId: '',               // マイルストーン詳細
  unprocessed: null,
  unprocessedFetchedAt: 0,
  running: false,
  memoCache: new Map(),
  lastUndo: null          // { kind: 'task_reject'|'draft_dismiss', label, task?, draft?, usedLegacyDelete? }
};

function invalidateTasksUnprocessedCount() {
  TK.unprocessed = null;
  TK.unprocessedFetchedAt = 0;
}

function resetTasksSessionState() {
  TK.view = 'tasks';
  TK.songId = '';
  TK.sort = 'measure';
  TK.assign = 'unassigned';
  TK.status = 'open';
  TK.selected = new Set();
  TK.openSrc = new Set();
  TK.msFold = new Map();
  TK.msId = '';
  TK.unprocessed = null;
  TK.unprocessedFetchedAt = 0;
  TK.running = false;
  TK.memoCache = new Map();
  TK.lastUndo = null;
}

function tkCanEdit() { return typeof canEditPartPlan === 'function' && canEditPartPlan(); }
function tkCanToggleDone(t) {
  return typeof canToggleMusicalTask === 'function' ? canToggleMusicalTask(t) : tkCanEdit();
}
function tkApprovedTasks() { return (db.tasks || []).filter(t => t && (t.review_status || 'approved') === 'approved'); }
function tkPendingReviewTasks() { return (db.tasks || []).filter(t => t && t.review_status === 'pending_review'); }
function tkRerender() { const y = window.scrollY; renderView(); window.scrollTo(0, y); }

function tkSongs() {
  const withTasks = new Set(tkApprovedTasks().map(t => t.song_id));
  return (db.songs || []).filter(s => s.active !== false || withTasks.has(s.id));
}
function tkCurrentSong() {
  const list = tkSongs();
  if (!list.find(s => s.id === TK.songId)) {
    const counts = new Map();
    tkApprovedTasks().filter(t => t.status === 'open').forEach(t => counts.set(t.song_id, (counts.get(t.song_id) || 0) + 1));
    const best = [...list].sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))[0];
    TK.songId = best ? best.id : '';
  }
  return list.find(s => s.id === TK.songId) || null;
}

// ---- データ取得 ----
async function tkFetchUnprocessed() {
  if (!sb) return;
  try {
    const { count, error } = await sb.from('memos').select('id', { count: 'exact', head: true })
      .eq('is_processed_to_task', false).eq('kind', 'song').neq('scope', 'personal').neq('scope', 'advisor_only').neq('song_id', '');
    if (!error) {
      TK.unprocessed = count || 0;
      TK.unprocessedFetchedAt = Date.now();
    }
  } catch (_) { /* 未マイグレーション時は無視 */ }
  tkUpdateBadge();
}
function tkUpdateBadge() {
  const badge = document.getElementById('tk-badge');
  const btn = document.getElementById('tk-consolidate-btn');
  if (badge) badge.textContent = TK.unprocessed == null ? '…' : `未整理 ${TK.unprocessed}件`;
  if (btn) btn.disabled = !TK.unprocessed || TK.running;
}

async function tkEnsureMemos(ids) {
  const missing = ids.filter(id => !TK.memoCache.has(id) && !(db.memos || []).some(m => m.id === id));
  if (!missing.length || !sb) return;
  const { data } = await sb.from('memos').select('*').in('id', missing);
  (data || []).forEach(m => TK.memoCache.set(m.id, m));
  missing.forEach(id => { if (!TK.memoCache.has(id)) TK.memoCache.set(id, null); });
}
function tkMemo(id) { return (db.memos || []).find(m => m.id === id) || TK.memoCache.get(id) || null; }

// ---- 表示部品 ----
function tkTagChip(t) {
  return `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">${esc(t)}</span>`;
}

function tkSourceListItemsHtml(ids) {
  return ids.map(id => {
    const m = tkMemo(id);
    if (m === undefined || (m === null && !TK.memoCache.has(id))) return '<li class="text-[11px] text-slate-400">読み込み中…</li>';
    if (!m) return '<li class="text-[11px] text-slate-400">（閲覧できない、または削除されたつぶやき）</li>';
    const when = m.created_at ? new Date(m.created_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const author = typeof displayMemoAuthor === 'function' ? displayMemoAuthor(m) : (m.author_name || '');
    return `<li class="text-xs text-slate-700 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 break-words">
      <span class="text-[10px] font-extrabold text-slate-400">${esc(when)} ${esc(author)}</span>
      <p class="mt-0.5 whitespace-pre-wrap leading-relaxed">${esc(m.raw_text || m.summary || '')}</p>
    </li>`;
  }).join('');
}

function tkUndoBarHtml() {
  const u = TK.lastUndo;
  if (!u) return '';
  return `
    <div class="px-3 py-2 rounded-2xl bg-slate-900 text-white flex items-center justify-between gap-2 shadow-md">
      <span class="text-[11px] font-bold truncate">↩️ ${esc(u.label || '直前の却下・見送りを取り消せます')}</span>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-tk="undo" class="px-2.5 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold">取り消す</button>
        <button type="button" data-tk="dismissundo" class="px-2 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[10px] font-extrabold">×</button>
      </div>
    </div>`;
}

function tkCardHtml(t, opts = {}) {
  const edit = tkCanEdit();
  const canDone = tkCanToggleDone(t);
  const done = t.status === 'done';
  const ms = t.milestone_id ? (db.milestones || []).find(m => m.id === t.milestone_id) : null;
  const srcCnt = Array.isArray(t.source_post_ids) ? t.source_post_ids.length : 0;
  const partLabel = (t.part && t.part !== '全体') ? `🎵 ${t.part}` : '';
  const subMeta = [
    partLabel,
    (Array.isArray(t.tags) && t.tags.length) ? t.tags.join('・') : '',
    (ms && opts.showMs !== false) ? `🚩 ${ms.title}` : '',
    t.detail ? '📝 詳細あり' : '',
    srcCnt ? `💭 元${srcCnt}件` : ''
  ].filter(Boolean).join(' ／ ');

  return `
    <div class="px-3 py-2.5 rounded-2xl border transition ${done ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-white border-slate-200 hover:border-indigo-300 shadow-sm'}">
      <div class="flex items-start gap-2.5">
        ${edit && opts.select !== false ? `<input type="checkbox" data-tk="sel" data-id="${esc(t.id)}" class="mt-1 w-4 h-4 shrink-0" ${TK.selected.has(t.id) ? 'checked' : ''}>` : ''}
        <button type="button" data-tk="done" data-id="${esc(t.id)}" ${canDone ? '' : 'disabled'} title="${canDone ? '完了チェック切替' : '担当パートの課題のみチェックできます'}"
          class="w-5 h-5 mt-0.5 rounded-lg border flex items-center justify-center text-xs font-extrabold shrink-0 ${done ? 'bg-emerald-600 border-emerald-600 text-white' : (canDone ? 'bg-white border-emerald-400 text-transparent hover:bg-emerald-50' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}">✓</button>
        <button type="button" data-tk="open" data-id="${esc(t.id)}" class="min-w-0 flex-1 flex items-start justify-between gap-2 text-left">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-extrabold text-slate-900 leading-snug break-words ${done ? 'line-through text-slate-500' : ''}">${t.measure ? `<span class="text-indigo-700 mr-1">${esc(t.measure)}小節</span>` : ''}${esc(t.title)}</p>
            ${subMeta ? `<p class="text-[10px] font-bold text-slate-400 truncate mt-0.5">${esc(subMeta)}</p>` : ''}
          </div>
          <span class="text-xs font-extrabold text-slate-300 shrink-0 mt-0.5">›</span>
        </button>
      </div>
    </div>`;
}

/** 小節数順 / 分野別 のセクション表示（共通） */
function tkOpts(selectable) { return { select: selectable, unlink: !selectable, showMs: selectable }; }
function tkListHtml(tasks, selectable = true) {
  if (!tasks.length) return '<p class="text-center text-xs text-slate-400 py-6">該当する課題はありません</p>';
  const edit = tkCanEdit() && selectable;
  if (TK.sort === 'tag') {
    const placed = new Set();
    const hasKnownTag = t => Array.isArray(t.tags) && t.tags.some(tg => TK_TAGS.includes(tg));
    return TK_TAGS.map(tag => {
      const list = tasks
        .filter(t => !placed.has(t.id) && ((Array.isArray(t.tags) && t.tags.includes(tag)) || (tag === 'その他' && !hasKnownTag(t))))
        .sort((a, b) => a.measure_sort - b.measure_sort);
      if (!list.length) return '';
      list.forEach(t => placed.add(t.id));
      const allSel = list.every(t => TK.selected.has(t.id));
      return `<section class="space-y-2">
        <div class="flex items-center gap-2 pt-1">
          ${edit ? `<label class="flex items-center gap-1 text-[10px] font-extrabold text-slate-600"><input type="checkbox" data-tk="selsec" data-tag="${esc(tag)}" class="w-4 h-4" ${allSel ? 'checked' : ''}>この分野を全選択</label>` : ''}
          <h4 class="text-xs font-extrabold text-indigo-900">${esc(tag)}（${list.length}）</h4>
        </div>
        ${list.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}
      </section>`;
    }).join('');
  }
  const sorted = [...tasks].sort((a, b) => a.measure_sort - b.measure_sort || String(a.created_at).localeCompare(String(b.created_at)));
  const withM = sorted.filter(t => t.measure_sort !== TK_NONE);
  const noM = sorted.filter(t => t.measure_sort === TK_NONE);
  return `${withM.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}
    ${noM.length ? `<h4 class="text-xs font-extrabold text-slate-600 pt-2">📌 小節指定なし・全体（${noM.length}）</h4>${noM.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}` : ''}`;
}

function tkSegBtn(attr, val, cur, label) {
  const on = val === cur;
  return `<button type="button" data-tk="${attr}" data-val="${val}" class="shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${on ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'}">${label}</button>`;
}

function tkDraftForSong(songId) {
  if (!songId) return null;
  const d = (db.milestoneDrafts || []).find(x => x.song_id === songId && x.status === 'pending');
  return d && Array.isArray(d.proposals) && d.proposals.length ? d : null;
}

function tkSongSelectHtml() {
  const song = tkCurrentSong();
  return `<select id="tk-song" class="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-white text-xs font-extrabold">
    ${tkSongs().map(s => `<option value="${esc(s.id)}" ${song && s.id === song.id ? 'selected' : ''}>${tkDraftForSong(s.id) ? '🌙 ' : ''}${esc(s.title)}${s.active === false ? '（過去曲）' : ''}</option>`).join('')}
  </select>`;
}

function tkHeaderHtml() {
  const pendCnt = isAdvisor() ? tkPendingReviewTasks().length : 0;
  return `
    <div class="flex items-center gap-2 flex-wrap">
      ${tkSegBtn('view', 'tasks', TK.view, '✅ 課題')}
      ${tkSegBtn('view', 'milestones', TK.view, '🚩 マイルストーン')}
      ${isAdvisor() ? tkSegBtn('view', 'review', TK.view, `🤖 顧問承認待ち${pendCnt ? ` (${pendCnt})` : ''}`) : ''}
    </div>`;
}

function tkDraftBannerHtml(song, edit) {
  const draft = song ? tkDraftForSong(song.id) : null;
  if (!draft) return '';
  const when = draft.generated_at ? new Date(draft.generated_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return `
    <div class="p-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-xs font-extrabold text-indigo-950">🌙 Museからのマイルストーン提案（${draft.proposals.length}案）</span>
        ${when ? `<span class="text-[10px] font-bold text-indigo-700">${esc(when)} 作成</span>` : ''}
      </div>
      ${draft.progress_summary ? `<p class="text-[11px] text-slate-700 leading-relaxed">${esc(draft.progress_summary)}</p>` : ''}
      ${edit ? `<div class="flex items-center gap-2 flex-wrap">
        <button type="button" data-tk="draftopen" data-id="${esc(song.id)}" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">✨ 提案を確認して採用</button>
        <button type="button" data-tk="draftdismiss" data-id="${esc(song.id)}" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-extrabold">今回は見送る</button>
      </div>` : '<p class="text-[10px] text-indigo-700">※幹部・顧問が確認して採用できます</p>'}
    </div>`;
}

function tkNightlyStatusHtml() {
  const st = db.nightlyBatchStatus;
  if (!st || !st.ran_at) return '';
  const when = new Date(st.ran_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const isErr = st.status === 'error';
  const isWarn = st.status === 'partial' || st.status === 'skipped';
  const summaryParts = [];
  if (Number(st.enqueuedClassify) > 0) summaryParts.push(`分類依頼${st.enqueuedClassify}`);
  if (Number(st.enqueuedConsolidate) > 0) summaryParts.push(`課題整理依頼${st.enqueuedConsolidate}`);
  if (Number(st.enqueuedMilestones) > 0) summaryParts.push(`MS提案依頼${st.enqueuedMilestones}曲`);
  if (Number(st.created) > 0) summaryParts.push(`課題+${st.created}`);
  if (Number(st.merged) > 0) summaryParts.push(`統合${st.merged}`);
  if (Number(st.draftedSongs) > 0) summaryParts.push(`提案${st.draftedSongs}曲`);
  const detailText = summaryParts.length ? summaryParts.join('・') : (st.message || '未処理なし');
  const cls = isErr ? 'text-rose-700' : (isWarn ? 'text-amber-800' : 'text-slate-400');
  return `<p class="text-[10px] font-bold ${cls} truncate">🌙 夜間Muse (${esc(when)})：${esc(detailText)}</p>`;
}

// ---- 課題一覧 ----
function renderTasksList() {
  const song = tkCurrentSong();
  const all = song ? tkApprovedTasks().filter(t => t.song_id === song.id) : [];
  const shown = all.filter(t => t.status === TK.status && (TK.assign === 'all' || !t.milestone_id));
  const openTasks = all.filter(t => t.status === 'open');
  const edit = tkCanEdit();
  const hasDraft = Boolean(song && tkDraftForSong(song.id));
  const pendingCnt = isAdvisor() ? tkPendingReviewTasks().length : 0;
  const sel = [...TK.selected].filter(id => all.some(t => t.id === id));
  return `
    <div class="space-y-2.5 ${sel.length ? 'pb-24' : ''}">
      ${tkHeaderHtml()}
      ${tkUndoBarHtml()}
      ${pendingCnt > 0 ? `
        <div class="px-3 py-2 rounded-2xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 shadow-sm">
          <span class="text-xs font-extrabold text-amber-950 truncate">🤖 顧問承認待ち ${pendingCnt}件</span>
          <button type="button" data-tk="view" data-val="review" class="px-2.5 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-[11px] font-extrabold shrink-0">確認 ›</button>
        </div>
      ` : ''}
      <div class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
        ${tkSongSelectHtml()}
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" style="scrollbar-width:none">
          ${tkSegBtn('status', 'open', TK.status, '未完了')}${tkSegBtn('status', 'done', TK.status, '完了済み')}
          <span class="w-px h-4 bg-slate-200 shrink-0 mx-1"></span>
          ${tkSegBtn('assign', 'unassigned', TK.assign, '未割当のみ')}${tkSegBtn('assign', 'all', TK.assign, 'すべて')}
          <span class="w-px h-4 bg-slate-200 shrink-0 mx-1"></span>
          ${tkSegBtn('sort', 'measure', TK.sort, '小節順')}${tkSegBtn('sort', 'tag', TK.sort, '分野別')}
        </div>
        <div class="flex items-center justify-between gap-1.5 flex-wrap pt-1 border-t border-slate-100">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span id="tk-badge" class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">${TK.unprocessed == null ? '…' : `未整理 ${TK.unprocessed}件`}</span>
            ${edit ? `<button type="button" id="tk-consolidate-btn" ${(!TK.unprocessed || TK.running) ? 'disabled' : ''} class="px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[10px] font-extrabold">${TK.running ? '⏳ 送信中…' : '📨 Museに整理依頼'}</button>` : '<span class="text-[10px] font-bold text-emerald-700">✓ 自パート・全体の課題を完了チェックできます</span>'}
          </div>
          ${edit ? `<button type="button" id="tk-ai-btn" ${(openTasks.length >= 1 || hasDraft) ? '' : 'disabled'} class="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[10px] font-extrabold">${hasDraft ? '🌙 MS提案を確認' : `🚩 MS案を作成 (${openTasks.length})`}</button>` : ''}
        </div>
        ${tkNightlyStatusHtml()}
      </div>
      ${tkDraftBannerHtml(song, edit)}
      <div id="tk-list" class="space-y-1.5">${tkListHtml(shown)}</div>
    </div>
    ${sel.length ? `<div class="fixed left-0 right-0 bottom-16 md:bottom-4 z-30 px-3"><div class="max-w-xl mx-auto flex items-center justify-between gap-2 bg-navy-900 text-white rounded-2xl px-4 py-2.5 shadow-xl">
      <span class="text-xs font-extrabold">${sel.length}件選択中</span>
      <div class="flex gap-2"><button type="button" data-tk="clearsel" class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-white/10">解除</button>
      <button type="button" id="tk-make-ms" class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-emerald-500">🚩 マイルストーンにする</button></div>
    </div></div>` : ''}`;
}

// ---- マイルストーン一覧・詳細 ----
function tkMsProgress(msId) {
  const list = tkApprovedTasks().filter(t => t.milestone_id === msId);
  const done = list.filter(t => t.status === 'done').length;
  return { total: list.length, done, pct: list.length ? Math.round(done / list.length * 100) : 0 };
}
function tkProgressBar(p) {
  return `<div class="space-y-0.5"><div class="h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${p.pct}%"></div></div>
    <p class="text-[10px] font-extrabold text-slate-600">${p.done} / ${p.total} 件完了</p></div>`;
}

function tkCompactTaskRow(t) {
  const done = t.status === 'done';
  const canDone = tkCanToggleDone(t);
  return `
    <div class="flex items-start gap-2 px-2.5 py-1.5 rounded-xl border transition ${done ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-white border-slate-200/90 hover:border-indigo-300'}">
      <button type="button" data-tk="done" data-id="${esc(t.id)}" ${canDone ? '' : 'disabled'}
        class="w-4 h-4 mt-0.5 rounded border flex items-center justify-center text-[10px] font-extrabold shrink-0 ${done ? 'bg-emerald-600 border-emerald-600 text-white' : (canDone ? 'bg-white border-emerald-400 text-transparent hover:bg-emerald-50' : 'bg-slate-100 border-slate-200 text-transparent cursor-not-allowed')}">✓</button>
      <button type="button" data-tk="open" data-id="${esc(t.id)}" class="min-w-0 flex-1 flex items-start justify-between gap-2 text-left">
        <p class="text-[11px] font-bold text-slate-900 leading-snug break-words ${done ? 'line-through text-slate-500' : ''}">${t.measure ? `<span class="text-indigo-700 font-extrabold mr-1">${esc(t.measure)}小節</span>` : ''}${t.part && t.part !== '全体' ? `<span class="text-violet-700 font-extrabold mr-1">[${esc(t.part)}]</span>` : ''}${esc(t.title)}</p>
        <span class="text-[11px] font-extrabold text-slate-300 shrink-0">›</span>
      </button>
    </div>`;
}

function tkIsMsExpanded(key, defaultOpen) {
  return TK.msFold.has(key) ? TK.msFold.get(key) : defaultOpen;
}

function renderMilestonesList() {
  const song = tkCurrentSong();
  const edit = tkCanEdit();
  const songTasks = song ? tkApprovedTasks().filter(t => t.song_id === song.id) : [];
  const openTasks = songTasks.filter(t => t.status === 'open');
  const hasDraft = Boolean(song && tkDraftForSong(song.id));
  const sortTasks = arr => [...arr].sort((a, b) => (a.status === 'done') - (b.status === 'done') || a.measure_sort - b.measure_sort);
  const list = song ? (db.milestones || []).filter(m => m.song_id === song.id && m.status !== 'archived')
    .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))) : [];
  const activeMsCount = list.filter(m => m.status === 'active').length;
  const quickPlan = song ? tkBuildSongConsolidationPlan(song.id, 'pillar') : { groups: [], emptyOnly: [] };
  const reducibleCnt = quickPlan.groups.reduce((s, g) => s + (g.members.length - 1), 0) + quickPlan.emptyOnly.length;
  const anyOtherSongReducible = (db.songs || []).some(s => s.active !== false && s.id !== song?.id && tkSongReducibleCount(s.id, 'pillar') > 0);
  const unassigned = sortTasks(songTasks.filter(t => !t.milestone_id));
  const unassignedDone = unassigned.filter(t => t.status === 'done').length;
  const unassignedOpen = tkIsMsExpanded('__unassigned__', false);

  return `<div class="space-y-3">${tkHeaderHtml()}
    ${tkUndoBarHtml()}
    <div class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
      ${tkSongSelectHtml()}
      ${edit ? `
        <div class="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
          <span class="text-[10px] font-bold text-slate-500">進行中MS ${activeMsCount}件 ／ 未達成課題 ${openTasks.length}件（未割当 ${unassigned.filter(t => t.status === 'open').length}件）</span>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${(activeMsCount >= 2 || reducibleCnt > 0 || anyOtherSongReducible) ? `<button type="button" data-tk="msmerge" class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[10px] font-extrabold">🧹 統合・整理${reducibleCnt > 0 ? ` (-${reducibleCnt}件案)` : ''}</button>` : ''}
            <button type="button" id="tk-ai-btn" ${(openTasks.length >= 1 || hasDraft) ? '' : 'disabled'} class="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[10px] font-extrabold">
              ${hasDraft ? '🌙 Muse提案を確認' : `⚡ 未割当課題からMS提案 (${openTasks.length})`}
            </button>
          </div>
        </div>
      ` : ''}
    </div>
    ${tkDraftBannerHtml(song, edit)}
    ${list.length ? list.map(m => {
      const p = tkMsProgress(m.id);
      const msTasks = sortTasks(songTasks.filter(t => t.milestone_id === m.id));
      const isOpen = tkIsMsExpanded(m.id, m.status !== 'completed' && msTasks.length > 0 && msTasks.length <= 4);
      return `<div class="w-full text-left p-3 rounded-2xl border ${m.status === 'completed' ? 'bg-slate-50 border-slate-200' : 'bg-emerald-50/40 border-emerald-200'} space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-600">📅 ${m.due_date ? esc(formatShortDate(m.due_date)) : '期日未定'}</span>
            ${m.status === 'completed' ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✅ 達成済</span>' : ''}
            <span class="px-1.5 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">${p.done}/${p.total} 完了</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-tk="msopen" data-id="${esc(m.id)}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold text-slate-600 hover:bg-white">詳細 ›</button>
            ${edit ? `<button type="button" data-tk="msedit" data-id="${esc(m.id)}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold text-indigo-600 hover:bg-indigo-50">✏️ 編集</button>` : ''}
          </div>
        </div>
        <button type="button" data-tk="msopen" data-id="${esc(m.id)}" class="block w-full text-left">
          <p class="text-xs font-extrabold text-slate-900 break-words">${esc(m.title)}</p>
          ${m.description ? `<p class="text-[11px] text-slate-600 mt-0.5 line-clamp-2 break-words">${esc(m.description)}</p>` : ''}
        </button>
        ${tkProgressBar(p)}
        ${msTasks.length ? `
          <div class="pt-1 border-t border-emerald-200/70 space-y-1.5">
            <button type="button" data-tk="msfold" data-id="${esc(m.id)}" data-def="${m.status !== 'completed' && msTasks.length <= 4 ? '1' : '0'}"
              class="w-full flex items-center justify-between text-[11px] font-extrabold text-emerald-900 py-0.5">
              <span>${isOpen ? '▼' : '▶'} 紐づく課題（${p.done}/${p.total} 完了）</span>
              <span class="text-[10px] text-emerald-700">${isOpen ? '閉じる' : '一覧を見る'}</span>
            </button>
            ${isOpen ? `<div class="space-y-1.5">${msTasks.map(t => tkCompactTaskRow(t, edit)).join('')}</div>` : ''}
          </div>
        ` : '<p class="text-[10px] text-slate-400">紐づく課題はまだありません</p>'}
      </div>`;
    }).join('') : '<p class="text-center text-xs text-slate-400 py-6">マイルストーンはまだありません</p>'}
    ${unassigned.length ? `
      <div class="p-3 rounded-2xl border border-slate-200 bg-white space-y-2">
        <button type="button" data-tk="msfold" data-id="__unassigned__" data-def="0"
          class="w-full flex items-center justify-between text-xs font-extrabold text-slate-700">
          <span>${unassignedOpen ? '▼' : '▶'} 📌 その他の課題（未割当・${unassignedDone}/${unassigned.length} 完了）</span>
          <span class="text-[10px] text-indigo-600">${unassignedOpen ? '閉じる' : '表示'}</span>
        </button>
        ${unassignedOpen ? `<div class="space-y-1.5">${unassigned.map(t => tkCompactTaskRow(t, edit)).join('')}</div>` : ''}
      </div>
    ` : ''}</div>`;
}

function renderMilestoneDetail(ms) {
  const edit = tkCanEdit();
  const tasks = tkApprovedTasks().filter(t => t.milestone_id === ms.id);
  const p = tkMsProgress(ms.id);
  return `<div class="space-y-3">
    <button type="button" data-tk="msback" class="text-[11px] font-extrabold text-indigo-700">← マイルストーン一覧へ</button>
    <div class="bg-white rounded-3xl border border-slate-200 p-4 space-y-2 shadow-sm">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-sm font-extrabold text-slate-900 break-words">${esc(ms.title)}</p>
          <p class="text-[11px] text-slate-600">📅 ${ms.due_date ? `${esc(formatShortDate(ms.due_date))}締切` : '期日未定'}</p>
          ${ms.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap mt-1">${esc(ms.description)}</p>` : ''}
        </div>
        ${edit ? `<div class="flex flex-col gap-1 shrink-0 items-end">
          <button type="button" data-tk="mscomplete" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${ms.status === 'completed' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'}">${ms.status === 'completed' ? '未達成に戻す' : '✅ 達成にする'}</button>
          <button type="button" data-tk="msedit" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold bg-indigo-50 text-indigo-700 hover:bg-indigo-100">✏️ 日付・内容を編集</button>
        </div>` : ''}
      </div>
      ${tkProgressBar(p)}
    </div>
    <div class="flex items-center gap-1.5">${tkSegBtn('sort', 'measure', TK.sort, '小節数順')}${tkSegBtn('sort', 'tag', TK.sort, '分野別')}</div>
    <div id="tk-list" class="space-y-2">${tkListHtml(tasks)}</div>
  </div>`;
}

function renderPendingReviewList() {
  if (!isAdvisor()) return renderTasksList();
  const pending = tkPendingReviewTasks().slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const songMap = new Map((db.songs || []).map(s => [s.id, s.title || '']));
  return `
    <div class="space-y-2.5">
      ${tkHeaderHtml()}
      ${tkUndoBarHtml()}
      <section class="bg-white rounded-3xl border border-amber-300 p-3.5 flex items-center justify-between gap-2 flex-wrap shadow-sm">
        <div class="flex items-center gap-2">
          <h3 class="text-sm font-extrabold text-slate-900">🤖 顧問承認待ち</h3>
          <span class="text-xs font-bold text-slate-400">${pending.length}件</span>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" data-jump-tab="muse" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">🤖 Muse候補 ›</button>
          ${pending.length ? `<button type="button" data-tk="approveall" class="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shadow-sm">✅ すべて承認 (${pending.length})</button>` : ''}
        </div>
      </section>
      ${pending.length ? `
        <div class="space-y-2">
          ${pending.map(t => {
            const st = songMap.get(t.song_id) || '（曲未設定）';
            const srcCnt = Array.isArray(t.source_post_ids) ? t.source_post_ids.length : 0;
            const subMeta = [
              (Array.isArray(t.tags) && t.tags.length) ? t.tags.join('・') : '',
              t.detail ? '📝 詳細あり' : '',
              srcCnt ? `💭 元${srcCnt}件` : ''
            ].filter(Boolean).join(' ／ ');
            return `
              <article class="p-3 rounded-2xl bg-white border border-amber-200 shadow-sm space-y-2">
                <button type="button" data-tk="open" data-id="${esc(t.id)}" class="w-full text-left space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-extrabold text-indigo-900 truncate">🎼 ${esc(st)}${t.measure ? ` ・ ${esc(t.measure)}小節` : ''}</span>
                    <span class="text-[10px] font-bold text-slate-400 shrink-0">${t.created_by_mode === 'cron' ? '🌙 夜間AI' : '🧹 手動'} ›</span>
                  </div>
                  <p class="text-xs font-extrabold text-slate-900 leading-snug break-words">${esc(t.title)}</p>
                  ${subMeta ? `<p class="text-[10px] font-bold text-slate-400 truncate">${esc(subMeta)}</p>` : ''}
                </button>
                <div class="flex items-center gap-2 pt-1.5 border-t border-slate-100">
                  <button type="button" data-tk="approve" data-id="${esc(t.id)}" class="flex-1 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">✅ 承認して公開</button>
                  <button type="button" data-tk="reject" data-id="${esc(t.id)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">✕ 却下</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      ` : '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">顧問承認待ちのAI課題候補はありません</div>'}
    </div>`;
}

/**
 * 課題詳細・元つぶやき・操作モーダル（第2階層）
 */
function tkOpenTaskDetailModal(taskId) {
  const renderDetail = () => {
    const t = (db.tasks || []).find(x => x.id === taskId);
    if (!t) { closeModal(); return; }
    const isPending = t.review_status === 'pending_review';
    if (isPending && !isAdvisor()) { closeModal(); return; }

    const edit = tkCanEdit();
    const canDone = tkCanToggleDone(t);
    const done = t.status === 'done';
    const song = (db.songs || []).find(s => s.id === t.song_id);
    const ms = t.milestone_id ? (db.milestones || []).find(m => m.id === t.milestone_id) : null;
    const songMilestones = (db.milestones || []).filter(m => m.song_id === t.song_id && m.status !== 'archived');
    const srcIds = Array.isArray(t.source_post_ids) ? t.source_post_ids : [];

    openModal(`
      <div class="space-y-3.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${isPending
                ? '<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-950 text-[10px] font-extrabold">⏳ 顧問承認待ち</span>'
                : (done
                  ? '<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">✅ 完了済</span>'
                  : '<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-extrabold">📌 未完了</span>')}
              ${song ? `<span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 text-[10px] font-extrabold">🎼 ${esc(song.title)}</span>` : ''}
              ${t.part && t.part !== '全体' ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-800 text-[10px] font-extrabold">🎵 ${esc(t.part)}</span>` : ''}
              ${t.measure ? `<span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">${esc(t.measure)}小節</span>` : ''}
            </div>
            <h3 class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(t.title)}</h3>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${t.detail ? `
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <p class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed break-words">${esc(t.detail)}</p>
          </div>
        ` : ''}

        ${(Array.isArray(t.tags) && t.tags.length) ? `
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-extrabold text-slate-400">分野:</span>
            ${t.tags.map(tkTagChip).join('')}
          </div>
        ` : ''}

        ${!isPending ? `
          <div class="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[11px] font-extrabold text-emerald-950">🚩 マイルストーン</span>
              ${ms ? `
                <button type="button" id="tkd-jump-ms" class="text-[11px] font-extrabold text-emerald-800 hover:underline">
                  ${esc(ms.title)}${ms.due_date ? `（${esc(formatShortDate(ms.due_date))}）` : ''} ›
                </button>
              ` : '<span class="text-[11px] font-bold text-slate-400">未割当</span>'}
            </div>
            ${edit ? `
              <div class="flex items-center gap-1.5 flex-wrap">
                <select id="tkd-ms-sel" class="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                  <option value="">（未割当）</option>
                  ${songMilestones.map(m => `<option value="${esc(m.id)}" ${t.milestone_id === m.id ? 'selected' : ''}>${esc(m.title)}${m.status === 'completed' ? ' [達成済]' : ''}</option>`).join('')}
                </select>
                <button type="button" id="tkd-ms-apply" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold">保存</button>
                <button type="button" id="tkd-ms-new" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-extrabold">＋ 新規作成</button>
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${srcIds.length ? `
          <div class="space-y-1.5">
            <p class="text-[11px] font-extrabold text-slate-500">💭 元のつぶやき（${srcIds.length}件）</p>
            <ul id="tkd-src-list" class="space-y-1.5">${tkSourceListItemsHtml(srcIds)}</ul>
          </div>
        ` : ''}

        <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 flex-wrap">
          ${isPending && isAdvisor() ? `
            <button type="button" id="tkd-approve" class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">✅ 承認して公開</button>
            <button type="button" id="tkd-reject" class="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">✕ 却下</button>
          ` : `
            ${canDone ? `
              <button type="button" id="tkd-toggle-done" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${done ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                ${done ? '↩️ 未完了に戻す' : '✅ 完了にする'}
              </button>
            ` : '<span class="text-[10px] font-bold text-slate-400">※担当パートの課題のみ完了チェック可</span>'}
            <button type="button" data-close-modal="1" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
          `}
        </div>
      </div>
    `, root => {
      if (srcIds.length) {
        tkEnsureMemos(srcIds).then(() => {
          const listEl = root.querySelector('#tkd-src-list');
          if (listEl) listEl.innerHTML = tkSourceListItemsHtml(srcIds);
        });
      }
      root.querySelector('#tkd-jump-ms')?.addEventListener('click', () => {
        if (!ms) return;
        TK.songId = t.song_id;
        TK.view = 'milestones';
        TK.msId = ms.id;
        closeModal();
        tkRerender();
      });
      root.querySelector('#tkd-ms-apply')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        const nextMsId = root.querySelector('#tkd-ms-sel').value || null;
        btn.disabled = true;
        if (await tkAssign([t.id], nextMsId)) {
          rebuildSongMilestones();
          tkRerender();
          renderDetail();
          showToast(nextMsId ? '🚩 マイルストーンを更新しました' : '紐づけを解除しました', 'success');
        } else {
          btn.disabled = false;
        }
      });
      root.querySelector('#tkd-ms-new')?.addEventListener('click', () => {
        TK.songId = t.song_id;
        TK.selected.clear();
        TK.selected.add(t.id);
        closeModal();
        tkOpenMakeMilestoneModal();
      });
      root.querySelector('#tkd-toggle-done')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = await tkToggleTaskDone(t.id, !done);
        if (res) {
          closeModal();
          tkRerender();
        } else {
          btn.disabled = false;
        }
      });
      root.querySelector('#tkd-approve')?.addEventListener('click', async e => {
        if (!isAdvisor()) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        const nowIso = new Date().toISOString();
        if (await tkUpdateTask(t.id, { review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso })) {
          closeModal();
          showToast('✅ AI仕分け課題を承認して公開しました', 'success');
          tkRerender();
        } else {
          btn.disabled = false;
        }
      });
      root.querySelector('#tkd-reject')?.addEventListener('click', async e => {
        if (!isAdvisor() || !sb) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        if (await tkRejectPendingTask(t.id)) {
          closeModal();
          tkRerender();
        } else {
          btn.disabled = false;
        }
      });
    });
  };
  renderDetail();
}

function renderTasksView() {
  let html;
  if (TK.view === 'review' && isAdvisor()) {
    html = renderPendingReviewList();
  } else if (TK.view === 'milestones') {
    const ms = TK.msId ? (db.milestones || []).find(m => m.id === TK.msId) : null;
    html = ms ? renderMilestoneDetail(ms) : renderMilestonesList();
  } else {
    html = renderTasksList();
  }
  return `<div id="tk-root">${html}</div>`;
}

// ---- 書き込み処理 ----
async function tkToggleTaskDone(id, nextDone) {
  if (typeof toggleMusicalTaskStatusInSupabase === 'function') {
    const r = await toggleMusicalTaskStatusInSupabase(id, nextDone);
    if (!r.ok) {
      showToast(r.error || '課題の更新に失敗しました', 'error');
      return false;
    }
    return true;
  }
  return tkUpdateTask(id, { status: nextDone ? 'done' : 'open' });
}

async function tkRejectPendingTask(id) {
  if (!isAdvisor() || !sb) return false;
  const target = (db.tasks || []).find(x => x.id === id);
  if (!target) return false;
  const snapshot = JSON.parse(JSON.stringify(target));
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const rpcRes = await sb.rpc('reject_ai_task_candidate_atomic', { p_task_id: id });
  let usedLegacyDelete = false;
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      showToast(rpcRes.data.error || '却下に失敗しました', 'error');
      return false;
    }
  } else {
    const errText = String(rpcRes.error?.message || rpcRes.error?.code || '');
    if (rpcRes.error && !/reject_ai_task_candidate_atomic|PGRST202|42883|schema cache/i.test(errText)) {
      showToast(rpcRes.error.message, 'error');
      return false;
    }
    usedLegacyDelete = true;
    const { error } = await sb.from('tasks').delete().eq('id', id);
    if (error) {
      showToast(error.message, 'error');
      return false;
    }
  }
  db.tasks = (db.tasks || []).filter(x => x.id !== id);
  TK.lastUndo = {
    kind: 'task_reject',
    label: `「${String(snapshot.title || '').slice(0, 26)}」を却下しました`,
    task: snapshot,
    usedLegacyDelete
  };
  showToast('✕ AI課題候補を却下しました（画面上部から取り消せます）', 'info');
  return true;
}

async function tkPerformLastUndo() {
  const u = TK.lastUndo;
  if (!u || !sb) return false;
  if (typeof markLocalWrite === 'function') markLocalWrite();
  if (u.kind === 'task_reject' && u.task) {
    if (!isAdvisor()) return false;
    if (!u.usedLegacyDelete) {
      const rpcRes = await sb.rpc('undo_reject_ai_task_candidate_atomic', { p_task_id: u.task.id });
      if (!rpcRes.error && rpcRes.data?.ok) {
        const restored = rpcRes.data.task || { ...u.task, review_status: 'pending_review', reviewed_by: null, reviewed_at: null };
        db.tasks = [...(db.tasks || []).filter(x => x.id !== restored.id), restored];
        TK.lastUndo = null;
        showToast('↩️ 却下を取り消して承認待ちに戻しました', 'success');
        return true;
      }
    }
    const restoreRow = { ...u.task, review_status: 'pending_review', reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() };
    const { data, error } = await sb.from('tasks').insert(restoreRow).select('*').single();
    if (error) {
      showToast(`取り消しエラー：${error.message}`, 'error');
      return false;
    }
    db.tasks = [...(db.tasks || []).filter(x => x.id !== (data || restoreRow).id), (data || restoreRow)];
    TK.lastUndo = null;
    showToast('↩️ 却下を取り消して承認待ちに戻しました', 'success');
    return true;
  }
  if (u.kind === 'draft_dismiss' && u.draft) {
    const stamp = new Date().toISOString();
    const { error } = await sb.from('milestone_drafts').update({ status: 'pending', updated_at: stamp }).eq('song_id', u.draft.song_id);
    if (error) {
      showToast(`取り消しエラー：${error.message}`, 'error');
      return false;
    }
    const restoredDraft = { ...u.draft, status: 'pending', updated_at: stamp };
    db.milestoneDrafts = [...(db.milestoneDrafts || []).filter(d => d.song_id !== restoredDraft.song_id), restoredDraft];
    TK.lastUndo = null;
    showToast('↩️ マイルストーン提案の見送りを取り消しました', 'success');
    return true;
  }
  if (u.kind === 'ms_consolidate') {
    const stamp = new Date().toISOString();
    if (Array.isArray(u.archivedIds) && u.archivedIds.length) {
      const { error } = await sb.from('milestones').update({ status: 'active', updated_at: stamp }).in('id', u.archivedIds);
      if (error) { showToast(`取り消しエラー：${error.message}`, 'error'); return false; }
      (db.milestones || []).forEach(m => { if (u.archivedIds.includes(m.id)) { m.status = 'active'; m.updated_at = stamp; } });
    }
    for (const kp of (u.keeperSnapshots || [])) {
      const patch = {
        title: kp.title,
        due_date: kp.due_date || null,
        description: kp.description || null,
        linked_issues: Array.isArray(kp.linked_issues) ? kp.linked_issues : [],
        updated_at: stamp
      };
      const { error } = await sb.from('milestones').update(patch).eq('id', kp.id);
      if (!error) {
        const cur = (db.milestones || []).find(m => m.id === kp.id);
        if (cur) Object.assign(cur, patch);
      }
    }
    const byOldMs = new Map();
    for (const mt of (u.movedTasks || [])) {
      const key = mt.milestone_id || '';
      if (!byOldMs.has(key)) byOldMs.set(key, []);
      byOldMs.get(key).push(mt.id);
    }
    for (const [oldMsId, tIds] of byOldMs.entries()) {
      await tkAssign(tIds, oldMsId || null);
    }
    rebuildSongMilestones();
    TK.lastUndo = null;
    showToast('↩️ マイルストーンの統合を取り消しました', 'success');
    return true;
  }
  return false;
}

async function tkUpdateTask(id, patch) {
  const t = (db.tasks || []).find(x => x.id === id);
  if (!t) return false;
  const full = { ...patch, updated_at: new Date().toISOString() };
  const { error } = await sb.from('tasks').update(full).eq('id', id);
  if (error) { showToast(error.message, 'error'); return false; }
  Object.assign(t, full);
  return true;
}

async function tkAssign(taskIds, milestoneId) {
  const stamp = new Date().toISOString();
  const { error } = await sb.from('tasks').update({ milestone_id: milestoneId, updated_at: stamp }).in('id', taskIds);
  if (error) { showToast(error.message, 'error'); return false; }
  (db.tasks || []).forEach(t => { if (taskIds.includes(t.id)) { t.milestone_id = milestoneId; t.updated_at = stamp; } });
  return true;
}

// ---- マイルストーン類似判定・大枠クラスタ統合（重複作成防止・整理モーダル） ----
const TK_MS_PILLARS = [
  {
    key: 'pitch_voice',
    label: '🎵 発声・音程・響き',
    defaultTitle: '発声・音程とハーモニーを揃える',
    tags: ['発声', '音程'],
    re: /音程|ピッチ|和音|ハーモニー|ハモ|響き|発声|声色|音色|高音|低音|支え|共鳴|ユニゾン|音取|跳躍|転調|母音統一/g
  },
  {
    key: 'rhythm_ensemble',
    label: '🥁 リズム・テンポ・縦',
    defaultTitle: 'リズム・テンポと縦の線を揃える',
    tags: ['リズム'],
    re: /リズム|テンポ|拍子|拍感|縦の|縦を|縦線|入り|アタック|切り|リリース|休符|シンコペ|付点|連符|遅れ|走り|掛け合|アンサンブル/g
  },
  {
    key: 'diction_breath',
    label: '🗣️ 言葉・ブレス・フレーズ',
    defaultTitle: '言葉・ブレスとフレーズを整える',
    tags: ['言葉'],
    re: /言葉|歌詞|子音|母音|発音|ディクション|滑舌|ブレス|息継|息の|息づかい|フレーズ|語尾|アクセント|テキスト/g
  },
  {
    key: 'expression_overall',
    label: '✨ 表現・強弱・全体仕上げ',
    defaultTitle: '強弱バランスと曲全体の表現を仕上げる',
    tags: ['表現', 'その他'],
    re: /表現|強弱|ダイナミクス|クレッシェンド|デクレッシェンド|バランス|クライマックス|盛り上|表情|歌い込|全体|通し|仕上げ|完成|構成|情景|世界観/g
  }
];
const TK_AUTO_MS_DESC_RE = /(に関わる未達成課題|に集まっている課題|残りの未達成課題)/;
const TK_NON_MEASURE_NUM_RE = /第\s*\d+\s*(?:曲|章|楽章|段階|ステップ|回|番|節)?|\d+\s*(?:分音符|分休符|拍子|連符|パート|声部|段階|ステップ|番|回|曲|章|楽章|期|年|月|日|人|件|個|つ|割|%)/g;

function tkStripSongAndNoiseNums(s, songTitle = '') {
  let t = String(s || '').normalize('NFKC');
  const st = String(songTitle || '').normalize('NFKC').trim();
  if (st) t = t.split(st).join('');
  return t.replace(TK_NON_MEASURE_NUM_RE, ' ');
}

function tkExtractMeasureRange(s, songTitle = '') {
  const cleaned = tkStripSongAndNoiseNums(s, songTitle);
  const nums = (cleaned.match(/\d+/g) || []).map(Number).filter(n => Number.isFinite(n) && n >= 1 && n <= 999);
  if (!nums.length) return null;
  return { min: Math.min(...nums), max: Math.max(...nums), nums };
}

function tkMeasureRangesCompatible(ra, rb, maxGap = 8) {
  if (!ra && !rb) return true;
  if (!ra || !rb) return false;
  return Math.max(ra.min, rb.min) <= Math.min(ra.max, rb.max) + maxGap;
}

function tkDetectTextPillar(s, songTitle = '') {
  const cleaned = tkStripSongAndNoiseNums(s, songTitle);
  let bestKey = '';
  let bestScore = 0;
  for (const p of TK_MS_PILLARS) {
    const hits = cleaned.match(p.re);
    const score = hits ? new Set(hits).size : 0;
    if (score > bestScore) {
      bestScore = score;
      bestKey = p.key;
    }
  }
  return bestKey;
}

function tkClassifyMilestonePillar(ms, msTasks, songTitle = '') {
  const scores = new Map(TK_MS_PILLARS.map(p => [p.key, 0]));
  const titleText = tkStripSongAndNoiseNums(ms?.title || '', songTitle);
  const descText = tkStripSongAndNoiseNums(ms?.description || '', songTitle);
  for (const p of TK_MS_PILLARS) {
    const tHits = titleText.match(p.re);
    if (tHits) scores.set(p.key, scores.get(p.key) + new Set(tHits).size * 4);
    const dHits = descText.match(p.re);
    if (dHits && !TK_AUTO_MS_DESC_RE.test(ms?.description || '')) {
      scores.set(p.key, scores.get(p.key) + new Set(dHits).size * 2);
    }
  }
  for (const t of (msTasks || [])) {
    const tags = Array.isArray(t.tags) ? t.tags : [];
    for (const p of TK_MS_PILLARS) {
      if (tags.some(tg => p.tags.includes(tg))) scores.set(p.key, scores.get(p.key) + 2);
      const tkHits = String(t.title || '').normalize('NFKC').match(p.re);
      if (tkHits) scores.set(p.key, scores.get(p.key) + 1);
    }
  }
  let best = TK_MS_PILLARS[3];
  let bestScore = -1;
  for (const p of TK_MS_PILLARS) {
    const sc = scores.get(p.key) || 0;
    if (sc > bestScore) {
      bestScore = sc;
      best = p;
    }
  }
  return bestScore > 0 ? best : TK_MS_PILLARS[3];
}

function tkNormTitle(s, songTitle = '') {
  const base = tkStripSongAndNoiseNums(s, songTitle)
    .toLowerCase()
    .replace(/\d+\s*(?:[~〜ー\-]\s*\d+\s*)?(?:小節(?:目|付近|周辺|前後)?)/g, '')
    .replace(/[\s\u3000、。・,.!！?？「」『』()（）\[\]【】~〜ー\-_:：\/／]/g, '');
  const stripped = base
    .replace(/^(全体|曲全体|全パート|各パート)(の|で)?/, '')
    .replace(/(の)?(重点|集中)?(目標|課題|仕上げ|チェック項目|チェック|確認|改善|強化|安定|統一|徹底|向上|精度|練習)?(を|の)?(揃える|整える|仕上げる|高める|深める|意識する|安定させる|統一する)?$/, '');
  return stripped || base;
}

function tkBigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function tkDigits(s, songTitle = '') {
  const r = tkExtractMeasureRange(s, songTitle);
  return r ? r.nums.join(',') : '';
}

function tkTitleSimilar(a, b, songTitle = '') {
  const ra = tkExtractMeasureRange(a, songTitle);
  const rb = tkExtractMeasureRange(b, songTitle);
  if (!tkMeasureRangesCompatible(ra, rb, 8)) return false;

  const pa = tkDetectTextPillar(a, songTitle);
  const pb = tkDetectTextPillar(b, songTitle);

  // 小節区間が重なる・近接(±8小節以内)し、かつ別分野でなければ同一区間目標とみなす
  if (ra && rb && ((!pa && !pb) || pa === pb)) return true;
  // 小節限定のない全般目標同士で同じ音楽分野なら同一テーマ目標とみなす
  if (!ra && !rb && pa && pb && pa === pb) return true;

  const x = tkNormTitle(a, songTitle), y = tkNormTitle(b, songTitle);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x))) return true;
  const bx = tkBigrams(x), by = tkBigrams(y);
  if (!bx.size || !by.size) return false;
  let inter = 0;
  bx.forEach(g => { if (by.has(g)) inter++; });
  return (2 * inter) / (bx.size + by.size) >= 0.45;
}

function tkSongTitleOf(songId) { return ((db.songs || []).find(s => s.id === songId) || {}).title || ''; }

function tkFindSimilarMilestone(songId, title, taskIds = []) {
  const st = tkSongTitleOf(songId);
  const active = (db.milestones || []).filter(m => m.song_id === songId && m.status === 'active');
  const direct = active.find(m => tkTitleSimilar(m.title, title, st));
  if (direct) return direct;
  // 既にアクティブMSが3件以上ある曲では、同じ大枠分野の既存MSへ優先統合して乱立を防ぐ
  if (active.length >= 3) {
    const tasksById = new Map(tkApprovedTasks().map(t => [t.id, t]));
    const propTasks = (taskIds || []).map(id => tasksById.get(id)).filter(Boolean);
    const propPillar = tkClassifyMilestonePillar({ title }, propTasks, st);
    const samePillar = active.find(m => {
      const mTasks = tkApprovedTasks().filter(t => t.milestone_id === m.id);
      return tkClassifyMilestonePillar(m, mTasks, st).key === propPillar.key;
    });
    if (samePillar) return samePillar;
  }
  return null;
}

/** 同一曲の類似アクティブマイルストーンをグループ化（2件以上のグループのみ） */
function tkFindMilestoneDupGroups(songId) {
  const list = (db.milestones || []).filter(m => m.song_id === songId && m.status === 'active')
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const st = tkSongTitleOf(songId);
  const used = new Set();
  const groups = [];
  list.forEach(m => {
    if (used.has(m.id)) return;
    const g = [m];
    used.add(m.id);
    let added = true;
    while (added) {
      added = false;
      list.forEach(o => {
        if (!used.has(o.id) && g.some(x => tkTitleSimilar(x.title, o.title, st))) {
          g.push(o);
          used.add(o.id);
          added = true;
        }
      });
    }
    if (g.length > 1) groups.push(g);
  });
  return groups;
}

function tkPickGroupKeeper(members, tasksByMs) {
  return [...members].sort((a, b) => {
    const ca = (tasksByMs.get(a.id) || []).length;
    const cb = (tasksByMs.get(b.id) || []).length;
    if (cb !== ca) return cb - ca;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  })[0];
}

function tkPickEarliestDue(members, songId) {
  const dues = members.map(m => m.due_date ? String(m.due_date).slice(0, 10) : '').filter(Boolean).sort();
  if (dues.length) return dues[0];
  return (typeof getDefaultMilestoneDueDate === 'function' ? getDefaultMilestoneDueDate(songId) : '') || '';
}

function tkMergeLinkedIssues(members) {
  const out = [];
  const seen = new Set();
  for (const m of members) {
    for (const li of (Array.isArray(m.linked_issues) ? m.linked_issues : [])) {
      if (!li) continue;
      const k = String(li.memoId || `${li.badge || ''}:${li.summary || ''}`);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(li);
    }
  }
  return out;
}

function tkMergeDescriptions(members, keeper) {
  const notes = [];
  const seen = new Set();
  for (const m of [keeper, ...members.filter(x => x.id !== keeper.id)]) {
    const d = String(m?.description || '').trim();
    if (!d || TK_AUTO_MS_DESC_RE.test(d) || seen.has(d)) continue;
    seen.add(d);
    notes.push(d);
  }
  return notes.join(' ／ ').slice(0, 500) || null;
}

/**
 * 曲単位のマイルストーン統合プランを生成
 * @param {string} songId
 * @param {'pillar'|'section'|'similar'} mode
 */
function tkBuildSongConsolidationPlan(songId, mode = 'pillar') {
  const st = tkSongTitleOf(songId);
  const active = (db.milestones || [])
    .filter(m => m.song_id === songId && m.status === 'active')
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  if (!active.length) return { songId, songTitle: st, activeCount: 0, afterCount: 0, groups: [], emptyOnly: [] };

  const songTasks = tkApprovedTasks().filter(t => t.song_id === songId);
  const tasksByMs = new Map();
  active.forEach(m => tasksByMs.set(m.id, []));
  songTasks.forEach(t => { if (t.milestone_id && tasksByMs.has(t.milestone_id)) tasksByMs.get(t.milestone_id).push(t); });

  const isEmptyMs = m => (tasksByMs.get(m.id) || []).length === 0 && (!Array.isArray(m.linked_issues) || m.linked_issues.length === 0);
  const hasNonEmpty = active.some(m => !isEmptyMs(m));
  // 自動生成された課題0件の空MSは単独でもアーカイブ候補にする
  const emptyOnly = [];
  const pool = [];
  active.forEach(m => {
    if (hasNonEmpty && isEmptyMs(m) && TK_AUTO_MS_DESC_RE.test(m.description || '')) {
      emptyOnly.push(m);
    } else {
      pool.push(m);
    }
  });

  const groups = [];

  if (mode === 'pillar') {
    const buckets = new Map(TK_MS_PILLARS.map(p => [p.key, { pillar: p, list: [] }]));
    pool.forEach(m => {
      const p = tkClassifyMilestonePillar(m, tasksByMs.get(m.id) || [], st);
      buckets.get(p.key).list.push(m);
    });
    for (const { pillar, list } of buckets.values()) {
      if (list.length < 2) continue;
      const keeper = tkPickGroupKeeper(list, tasksByMs);
      const uniqNorm = new Set(list.map(m => tkNormTitle(m.title, st)));
      const keeperHasNarrowBar = Boolean(tkExtractMeasureRange(keeper.title, st));
      const proposedTitle = (uniqNorm.size === 1 && !keeperHasNarrowBar) ? keeper.title : pillar.defaultTitle;
      groups.push({
        key: `${songId}__pillar__${pillar.key}`,
        songId,
        songTitle: st,
        badge: pillar.label,
        keeper,
        members: list,
        proposedTitle,
        proposedDue: tkPickEarliestDue(list, songId),
        taskCount: list.reduce((s, m) => s + (tasksByMs.get(m.id) || []).length, 0)
      });
    }
  } else if (mode === 'section') {
    let maxMeasure = 48;
    songTasks.forEach(t => { if (Number.isFinite(t.measure_sort) && t.measure_sort < TK_NONE) maxMeasure = Math.max(maxMeasure, t.measure_sort); });
    pool.forEach(m => { const r = tkExtractMeasureRange(m.title, st); if (r) maxMeasure = Math.max(maxMeasure, r.max); });
    const t1 = Math.max(12, Math.round(maxMeasure / 3));
    const t2 = Math.max(t1 + 12, Math.round((maxMeasure * 2) / 3));
    const secDefs = [
      { key: 'early', label: `📐 序盤（1〜${t1}小節）`, defaultTitle: `序盤（1〜${t1}小節）の集中仕上げ` },
      { key: 'mid', label: `📐 中盤（${t1 + 1}〜${t2}小節）`, defaultTitle: `中盤（${t1 + 1}〜${t2}小節）の集中仕上げ` },
      { key: 'late', label: `📐 終盤（${t2 + 1}小節〜）`, defaultTitle: `終盤（${t2 + 1}小節〜）の集中仕上げ` },
      { key: 'overall', label: '✨ 曲全体・通し', defaultTitle: '曲全体の表現・バランスの仕上げ' }
    ];
    const buckets = new Map(secDefs.map(d => [d.key, { def: d, list: [] }]));
    pool.forEach(m => {
      const r = tkExtractMeasureRange(m.title, st);
      const mTasks = (tasksByMs.get(m.id) || []).filter(t => Number.isFinite(t.measure_sort) && t.measure_sort < TK_NONE);
      let center = null;
      if (r) center = (r.min + r.max) / 2;
      else if (mTasks.length) {
        const sorted = mTasks.map(t => t.measure_sort).sort((a, b) => a - b);
        center = sorted[Math.floor(sorted.length / 2)];
      }
      const secKey = center == null ? 'overall' : (center <= t1 ? 'early' : (center <= t2 ? 'mid' : 'late'));
      buckets.get(secKey).list.push(m);
    });
    for (const { def, list } of buckets.values()) {
      if (list.length < 2) continue;
      const keeper = tkPickGroupKeeper(list, tasksByMs);
      groups.push({
        key: `${songId}__sec__${def.key}`,
        songId,
        songTitle: st,
        badge: def.label,
        keeper,
        members: list,
        proposedTitle: def.defaultTitle,
        proposedDue: tkPickEarliestDue(list, songId),
        taskCount: list.reduce((s, m) => s + (tasksByMs.get(m.id) || []).length, 0)
      });
    }
  } else {
    // 'similar': 表記ゆれ・同義テーマ・近接小節のみ
    const used = new Set();
    pool.forEach(m => {
      if (used.has(m.id)) return;
      const g = [m];
      used.add(m.id);
      let added = true;
      while (added) {
        added = false;
        pool.forEach(o => {
          if (!used.has(o.id) && g.some(x => tkTitleSimilar(x.title, o.title, st))) {
            g.push(o);
            used.add(o.id);
            added = true;
          }
        });
      }
      if (g.length < 2) return;
      const keeper = tkPickGroupKeeper(g, tasksByMs);
      const ranges = g.map(x => tkExtractMeasureRange(x.title, st)).filter(Boolean);
      let proposedTitle = keeper.title;
      if (ranges.length >= 2) {
        const minM = Math.min(...ranges.map(r => r.min));
        const maxM = Math.max(...ranges.map(r => r.max));
        const pKey = tkDetectTextPillar(keeper.title, st);
        const pLabel = TK_MS_PILLARS.find(p => p.key === pKey);
        const rangeText = minM === maxM ? `${minM}小節付近` : `${minM}〜${maxM}小節`;
        proposedTitle = pLabel && pKey !== 'expression_overall'
          ? `${rangeText}（${pLabel.tags.join('・')}）の仕上げ`
          : `${rangeText}の集中仕上げ`;
      }
      groups.push({
        key: `${songId}__sim__${keeper.id}`,
        songId,
        songTitle: st,
        badge: '🔍 類似・近接目標',
        keeper,
        members: g,
        proposedTitle,
        proposedDue: tkPickEarliestDue(g, songId),
        taskCount: g.reduce((s, x) => s + (tasksByMs.get(x.id) || []).length, 0)
      });
    });
  }

  const reduced = groups.reduce((s, g) => s + (g.members.length - 1), 0) + emptyOnly.length;
  return {
    songId,
    songTitle: st,
    activeCount: active.length,
    afterCount: Math.max(0, active.length - reduced),
    groups,
    emptyOnly
  };
}

function tkSongReducibleCount(songId, mode = 'pillar') {
  const plan = tkBuildSongConsolidationPlan(songId, mode);
  return plan.groups.reduce((s, g) => s + (g.members.length - 1), 0) + plan.emptyOnly.length;
}

/**
 * 複数の統合グループ＋空MSアーカイブを一括適用（Undoスナップショット保存つき）
 */
async function tkExecuteMilestoneConsolidation(mergeOperations, emptyArchiveIds = []) {
  if (!sb || !tkCanEdit()) return { ok: false, merged: 0 };
  const stamp = new Date().toISOString();
  const keeperSnapshots = [];
  const allArchivedIds = [];
  const movedTasks = [];
  let merged = 0;

  if (typeof markLocalWrite === 'function') markLocalWrite();

  for (const op of mergeOperations) {
    const members = (op.members || []).filter(Boolean);
    if (members.length < 2) continue;
    const keeper = op.keeper || members[0];
    const dupIds = members.filter(m => m.id !== keeper.id).map(m => m.id);
    if (!dupIds.length) continue;

    keeperSnapshots.push({
      id: keeper.id,
      title: keeper.title,
      due_date: keeper.due_date || null,
      description: keeper.description || null,
      linked_issues: Array.isArray(keeper.linked_issues) ? JSON.parse(JSON.stringify(keeper.linked_issues)) : []
    });

    const moveTargets = (db.tasks || []).filter(t => dupIds.includes(t.milestone_id));
    if (moveTargets.length) {
      const prevPairs = moveTargets.map(t => ({ id: t.id, milestone_id: t.milestone_id }));
      if (!(await tkAssign(moveTargets.map(t => t.id), keeper.id))) continue;
      movedTasks.push(...prevPairs);
    }

    const keeperPatch = {
      title: String(op.title || keeper.title).trim() || keeper.title,
      due_date: op.dueDate ? String(op.dueDate).slice(0, 10) : (keeper.due_date || null),
      description: tkMergeDescriptions(members, keeper),
      linked_issues: tkMergeLinkedIssues(members),
      updated_at: stamp
    };
    const { error: kErr } = await sb.from('milestones').update(keeperPatch).eq('id', keeper.id);
    if (kErr) { showToast(kErr.message, 'error'); continue; }
    Object.assign(keeper, keeperPatch);

    const { error: aErr } = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', dupIds);
    if (aErr) { showToast(aErr.message, 'error'); continue; }
    (db.milestones || []).forEach(m => { if (dupIds.includes(m.id)) { m.status = 'archived'; m.updated_at = stamp; } });
    allArchivedIds.push(...dupIds);
    merged += dupIds.length;
  }

  const cleanEmptyIds = (emptyArchiveIds || []).filter(id => id && !allArchivedIds.includes(id));
  if (cleanEmptyIds.length) {
    const { error: eErr } = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', cleanEmptyIds);
    if (!eErr) {
      (db.milestones || []).forEach(m => { if (cleanEmptyIds.includes(m.id)) { m.status = 'archived'; m.updated_at = stamp; } });
      allArchivedIds.push(...cleanEmptyIds);
      merged += cleanEmptyIds.length;
    } else {
      showToast(eErr.message, 'error');
    }
  }

  if (merged > 0) {
    TK.lastUndo = {
      kind: 'ms_consolidate',
      label: `マイルストーンを${merged}件統合・整理しました`,
      keeperSnapshots,
      archivedIds: allArchivedIds,
      movedTasks
    };
    rebuildSongMilestones();
  }
  return { ok: merged > 0, merged };
}

/**
 * マイルストーン統合・整理モーダル（分野別大枠／区間別／類似のみ／手動選択 ＋ この曲／現役全曲対応）
 */
function openMilestoneConsolidateModal(initialSongId = '', onDone = null) {
  if (!sb || !tkCanEdit()) return;
  const fallbackSong = tkCurrentSong();
  const baseSongId = initialSongId || fallbackSong?.id || '';
  const state = {
    scope: baseSongId ? 'single' : 'all',   // 'single' | 'all'
    songId: baseSongId,
    mode: 'pillar',                         // 'pillar' | 'section' | 'similar' | 'manual'
    manualIds: new Set(),
    manualTitle: '',
    manualDue: ''
  };

  const activeSongs = (db.songs || []).filter(s => s.active !== false);
  if (!state.songId && activeSongs[0]) state.songId = activeSongs[0].id;

  const renderModal = () => {
    const targetSongs = state.scope === 'all'
      ? activeSongs
      : (db.songs || []).filter(s => s.id === state.songId);

    const curSong = (db.songs || []).find(s => s.id === state.songId) || null;
    const curActiveMs = curSong
      ? (db.milestones || []).filter(m => m.song_id === curSong.id && m.status === 'active')
          .sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')))
      : [];

    const plans = state.mode === 'manual'
      ? []
      : targetSongs.map(s => tkBuildSongConsolidationPlan(s.id, state.mode));
    const allGroups = plans.flatMap(p => p.groups);
    const allEmpty = plans.flatMap(p => p.emptyOnly);
    const totalBefore = plans.reduce((s, p) => s + p.activeCount, 0);
    const totalAfter = plans.reduce((s, p) => s + p.afterCount, 0);
    const allSongsReducible = activeSongs.reduce((s, sg) => s + tkSongReducibleCount(sg.id, state.mode === 'manual' ? 'pillar' : state.mode), 0);

    const modeTabBtn = (val, label) => `
      <button type="button" data-msc-mode="${val}"
        class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${state.mode === val ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'}">
        ${label}
      </button>`;

    openModal(`
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">🧹 マイルストーンの統合・整理</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">増えすぎた目標を大枠テーマや区間ごとにまとめます（紐づく課題は自動で移動し、直後なら取り消しも可能です）</p>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${state.mode !== 'manual' && activeSongs.length > 1 ? `
          <div class="flex items-center gap-1.5 flex-wrap bg-slate-100 p-1 rounded-2xl">
            <button type="button" data-msc-scope="single"
              class="flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-extrabold transition ${state.scope === 'single' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
              🎼 この曲のみ${curSong ? `（${esc(curSong.title)}）` : ''}
            </button>
            <button type="button" data-msc-scope="all"
              class="flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-extrabold transition ${state.scope === 'all' ? 'bg-amber-400 text-navy-950 shadow-sm' : 'text-slate-600'}">
              🔥 現役${activeSongs.length}曲をまとめて整理${allSongsReducible ? ` (-${allSongsReducible})` : ''}
            </button>
          </div>
        ` : ''}

        <div class="flex items-center gap-1.5 flex-wrap">
          ${modeTabBtn('pillar', '🔥 分野別（最大4枠・推奨）')}
          ${modeTabBtn('section', '📐 区間別（序盤/中盤/終盤）')}
          ${modeTabBtn('similar', '🔍 類似・近接のみ')}
          ${curSong ? modeTabBtn('manual', '✋ 手動で選んで統合') : ''}
        </div>

        ${state.mode === 'manual' ? (() => {
          const tasksByMs = new Map();
          tkApprovedTasks().filter(t => t.song_id === curSong?.id).forEach(t => {
            if (!t.milestone_id) return;
            tasksByMs.set(t.milestone_id, (tasksByMs.get(t.milestone_id) || 0) + 1);
          });
          const pickedList = curActiveMs.filter(m => state.manualIds.has(m.id));
          const defTitle = state.manualTitle || (pickedList[0]?.title || '');
          const defDue = state.manualDue || tkPickEarliestDue(pickedList.length ? pickedList : curActiveMs.slice(0, 1), curSong?.id || '');
          return `
            <div class="space-y-2.5">
              <p class="text-[11px] font-bold text-slate-600">1つにまとめたいマイルストーンに2件以上チェックを入れてください（${esc(curSong?.title || '')}・現在${curActiveMs.length}件）</p>
              ${curActiveMs.length >= 2 ? `
                <div class="space-y-1.5 max-h-60 overflow-y-auto p-1">
                  ${curActiveMs.map(m => {
                    const cnt = tasksByMs.get(m.id) || 0;
                    const on = state.manualIds.has(m.id);
                    return `
                      <label class="flex items-start gap-2 p-2.5 rounded-2xl border cursor-pointer ${on ? 'bg-emerald-50/60 border-emerald-300' : 'bg-white border-slate-200'}">
                        <input type="checkbox" data-msc-man="${esc(m.id)}" class="mt-0.5 w-4 h-4 shrink-0" ${on ? 'checked' : ''}>
                        <div class="min-w-0 flex-1">
                          <p class="text-xs font-extrabold text-slate-900 break-words">${esc(m.title)}</p>
                          <p class="text-[10px] font-bold text-slate-500">課題 ${cnt}件 ／ 📅 ${m.due_date ? esc(formatShortDate(m.due_date)) : '期日未定'}</p>
                        </div>
                      </label>`;
                  }).join('')}
                </div>
                <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-600 mb-1">統合後のタイトル（${pickedList.length}件選択中）</label>
                    <input id="msc-man-title" type="text" value="${esc(defTitle)}" placeholder="統合後のマイルストーン名"
                      class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
                  </div>
                  <div>
                    <label class="block text-[10px] font-extrabold text-slate-600 mb-1">統合後の期日</label>
                    <input id="msc-man-due" type="date" value="${esc(defDue)}"
                      class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                  </div>
                </div>
                <button type="button" id="msc-man-apply" ${pickedList.length >= 2 ? '' : 'disabled'}
                  class="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-extrabold shadow-sm">
                  🧹 選択した${pickedList.length}件を1つに統合する
                </button>
              ` : '<p class="text-center text-xs text-slate-400 py-4">この曲には統合できる進行中マイルストーン（2件以上）がありません</p>'}
            </div>
          `;
        })() : (() => {
          if (!allGroups.length && !allEmpty.length) {
            return `
              <div class="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
                <p class="text-xs font-extrabold text-slate-700">このモードで自動統合できる組はありません（現在 ${totalBefore}件）</p>
                ${state.mode === 'similar' ? '<p class="text-[11px] text-slate-500">「🔥 分野別」または「📐 区間別」に切り替えると、さらに大枠へまとめられます。</p>' : (curSong && curActiveMs.length >= 2 ? '<p class="text-[11px] text-slate-500">さらに減らしたい場合は「✋ 手動で選んで統合」から自由にまとめられます。</p>' : '')}
              </div>`;
          }
          return `
            <div class="px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-extrabold text-amber-950">📊 進行中マイルストーン：${totalBefore}件 → ${totalAfter}件 に集約</span>
              <span class="text-[10px] font-bold text-amber-800">※統合後のタイトルは編集できます</span>
            </div>
            <div class="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
              ${allGroups.map((g, idx) => `
                <div class="p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-2" data-msc-grp="${idx}">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <label class="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                      <input type="checkbox" class="msc-grp-chk w-4 h-4" checked>
                      ${state.scope === 'all' ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px]">🎼 ${esc(g.songTitle)}</span>` : ''}
                      <span>${esc(g.badge)}（${g.members.length}件→1件 ／ 課題${g.taskCount}件）</span>
                    </label>
                  </div>
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <input type="text" class="msc-grp-title flex-1 min-w-[180px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold" value="${esc(g.proposedTitle)}">
                    <input type="date" class="msc-grp-due px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px]" value="${esc(g.proposedDue)}">
                  </div>
                  <ul class="text-[11px] text-slate-600 list-disc pl-4 space-y-0.5">
                    ${g.members.map(m => {
                      const cnt = tkApprovedTasks().filter(t => t.milestone_id === m.id).length;
                      return `<li>${esc(m.title)} <span class="text-[10px] text-slate-400">（課題${cnt}件${m.due_date ? `・${formatShortDate(m.due_date)}` : ''}）</span></li>`;
                    }).join('')}
                  </ul>
                </div>
              `).join('')}
              ${allEmpty.length ? `
                <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50 space-y-1.5">
                  <label class="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                    <input type="checkbox" id="msc-empty-chk" class="w-4 h-4" checked>
                    <span>🗑️ 課題0件の自動生成マイルストーンを整理（${allEmpty.length}件アーカイブ）</span>
                  </label>
                  <ul class="text-[11px] text-slate-500 list-disc pl-5">
                    ${allEmpty.map(m => `<li>${state.scope === 'all' ? `[${esc(tkSongTitleOf(m.song_id))}] ` : ''}${esc(m.title)}</li>`).join('')}
                  </ul>
                </div>
              ` : ''}
            </div>
            <button type="button" id="msc-auto-apply" class="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
              🧹 チェックした内容で統合・整理を実行する
            </button>
          `;
        })()}

        <button type="button" data-close-modal="1" class="w-full py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    `, root => {
      root.querySelectorAll('[data-msc-scope]').forEach(btn => btn.addEventListener('click', () => {
        state.scope = btn.dataset.mscScope;
        renderModal();
      }));
      root.querySelectorAll('[data-msc-mode]').forEach(btn => btn.addEventListener('click', () => {
        state.mode = btn.dataset.mscMode;
        if (state.mode === 'manual') state.scope = 'single';
        renderModal();
      }));
      root.querySelectorAll('[data-msc-man]').forEach(chk => chk.addEventListener('change', () => {
        const titleInput = root.querySelector('#msc-man-title');
        const dueInput = root.querySelector('#msc-man-due');
        if (titleInput) state.manualTitle = titleInput.value;
        if (dueInput) state.manualDue = dueInput.value;
        const id = chk.dataset.mscMan;
        if (chk.checked) state.manualIds.add(id); else state.manualIds.delete(id);
        if (!state.manualTitle && chk.checked) {
          const picked = curActiveMs.find(m => m.id === id);
          if (picked) state.manualTitle = picked.title;
        }
        renderModal();
      }));
      root.querySelector('#msc-man-apply')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        const picked = curActiveMs.filter(m => state.manualIds.has(m.id));
        if (picked.length < 2) return;
        const title = (root.querySelector('#msc-man-title')?.value || '').trim() || picked[0].title;
        const dueDate = root.querySelector('#msc-man-due')?.value || '';
        const tasksByMs = new Map();
        tkApprovedTasks().filter(t => t.song_id === curSong?.id).forEach(t => {
          if (!t.milestone_id) return;
          if (!tasksByMs.has(t.milestone_id)) tasksByMs.set(t.milestone_id, []);
          tasksByMs.get(t.milestone_id).push(t);
        });
        const keeper = tkPickGroupKeeper(picked, tasksByMs);
        btn.disabled = true;
        try {
          const res = await tkExecuteMilestoneConsolidation([{ keeper, members: picked, title, dueDate }], []);
          if (res.ok) {
            closeModal();
            if (typeof onDone === 'function') onDone(); else tkRerender();
            showToast(`🧹 ${picked.length}件を「${title}」へ統合しました`, 'success');
          }
        } finally {
          btn.disabled = false;
        }
      });
      root.querySelector('#msc-auto-apply')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        const ops = [];
        root.querySelectorAll('[data-msc-grp]').forEach(el => {
          if (!el.querySelector('.msc-grp-chk')?.checked) return;
          const g = allGroups[Number(el.dataset.mscGrp)];
          if (!g) return;
          ops.push({
            keeper: g.keeper,
            members: g.members,
            title: (el.querySelector('.msc-grp-title')?.value || '').trim() || g.proposedTitle,
            dueDate: el.querySelector('.msc-grp-due')?.value || g.proposedDue
          });
        });
        const emptyIds = root.querySelector('#msc-empty-chk')?.checked ? allEmpty.map(m => m.id) : [];
        if (!ops.length && !emptyIds.length) {
          showToast('統合する項目にチェックを入れてください', 'warn');
          return;
        }
        btn.disabled = true;
        try {
          const res = await tkExecuteMilestoneConsolidation(ops, emptyIds);
          if (res.ok) {
            closeModal();
            if (typeof onDone === 'function') onDone(); else tkRerender();
            showToast(`🧹 ${res.merged}件のマイルストーンを統合・整理しました`, 'success');
          }
        } finally {
          btn.disabled = false;
        }
      });
    }, { wide: true });
  };

  renderModal();
}
window.openMilestoneConsolidateModal = openMilestoneConsolidateModal;

async function tkMergeSimilarMilestones() {
  const song = tkCurrentSong();
  openMilestoneConsolidateModal(song?.id || '', tkRerender);
}

async function tkCreateMilestone(songId, title, due, desc) {
  const finalDue = due || (typeof getDefaultMilestoneDueDate === 'function' ? getDefaultMilestoneDueDate(songId) : '') || null;
  const { data, error } = await sb.from('milestones').insert({
    song_id: songId, title, due_date: finalDue, description: desc || null, status: 'active'
  }).select().single();
  if (error) { showToast(error.message, 'error'); return null; }
  db.milestones = [...(db.milestones || []), data];
  return data;
}

function tkOpenMakeMilestoneModal() {
  const song = tkCurrentSong();
  const ids = [...TK.selected].filter(id => tkApprovedTasks().some(t => t.id === id && t.song_id === song?.id));
  if (!song || !ids.length) return;
  const existing = (db.milestones || []).filter(m => m.song_id === song.id && m.status === 'active');
  const nextEv = typeof getNextEventForSong === 'function' ? getNextEventForSong(song.id) : null;
  const dueHint = nextEv ? `未入力なら次の本番（${formatShortDate(nextEv.date)} ${nextEv.name}）` : '未入力なら期日なし';
  openModal(`
    <div class="space-y-3">
      <h3 class="text-sm font-extrabold text-slate-900">🚩 マイルストーンにする（${ids.length}件）</h3>
      <div class="flex gap-2">
        <label class="flex items-center gap-1 text-xs font-extrabold"><input type="radio" name="tk-mode" value="new" checked>新規作成</label>
        <label class="flex items-center gap-1 text-xs font-extrabold ${existing.length ? '' : 'opacity-40'}"><input type="radio" name="tk-mode" value="exist" ${existing.length ? '' : 'disabled'}>既存に追加</label>
      </div>
      <div id="tk-new" class="space-y-2">
        <input id="tk-m-title" type="text" placeholder="タイトル（必須）" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
        <div>
          <input id="tk-m-due" type="date" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <p class="mt-0.5 text-[10px] text-slate-500">※期日：${esc(dueHint)}</p>
        </div>
        <textarea id="tk-m-desc" rows="2" placeholder="メモ（任意）" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"></textarea>
      </div>
      <div id="tk-exist" class="hidden"><select id="tk-m-exist" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">${existing.map(m => `<option value="${esc(m.id)}">${esc(m.title)}</option>`).join('')}</select></div>
      <button type="button" id="tk-m-submit" class="w-full py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold">この内容で紐づける</button>
      <button type="button" data-close-modal="1" class="w-full py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
    </div>`, root => {
    const sync = () => {
      const m = root.querySelector('input[name="tk-mode"]:checked').value;
      root.querySelector('#tk-new').classList.toggle('hidden', m !== 'new');
      root.querySelector('#tk-exist').classList.toggle('hidden', m !== 'exist');
    };
    root.querySelectorAll('input[name="tk-mode"]').forEach(r => r.addEventListener('change', sync));
    root.querySelector('#tk-m-submit').addEventListener('click', async e => {
      const btn = e.currentTarget;
      const mode = root.querySelector('input[name="tk-mode"]:checked').value;
      btn.disabled = true;
      try {
        let msId;
        if (mode === 'new') {
          const title = root.querySelector('#tk-m-title').value.trim();
          if (!title) { showToast('タイトルを入力してください', 'warn'); return; }
          const dupMs = tkFindSimilarMilestone(song.id, title);
          const ms = dupMs || await tkCreateMilestone(song.id, title, root.querySelector('#tk-m-due').value, root.querySelector('#tk-m-desc').value.trim());
          if (!ms) return;
          if (dupMs) showToast(`類似の「${dupMs.title}」に統合しました`, 'info');
          msId = ms.id;
        } else {
          msId = root.querySelector('#tk-m-exist').value;
        }
        if (!(await tkAssign(ids, msId))) return;
        rebuildSongMilestones();
        TK.selected.clear();
        closeModal();
        tkRerender();
        showToast('🚩 マイルストーンに紐づけました', 'success');
      } finally { btn.disabled = false; }
    });
  });
}

async function tkConsolidate() {
  if (TK.running || !sb) return;
  TK.running = true;
  tkUpdateBadge();
  const btn = document.getElementById('tk-consolidate-btn');
  if (btn) btn.textContent = '⏳ 送信中…';
  try {
    if (typeof enqueueMuseTaskRequest !== 'function') {
      showToast('Muse連携ヘルパーが読み込まれていません', 'error');
      return;
    }
    const res = await enqueueMuseTaskRequest('consolidate_tasks', { cooldownMs: 4000 });
    if (!res.ok) {
      showToast(res.error || 'Museへの整理依頼に失敗しました', res.code === 'EMPTY' || res.code === 'COOLDOWN' ? 'info' : 'error');
      return;
    }
    if (res.data?.reused) {
      showToast('📨 すでにMuseへ課題整理を依頼中です（処理完了後に顧問承認待ちへ届きます）', 'info');
    } else {
      showToast('📨 Museに未整理つぶやきの課題化を依頼しました！完了すると顧問承認待ちに届きます', 'success');
    }
  } catch (err) {
    showToast(err?.message || 'Muse依頼の送信に失敗しました', 'error');
  } finally {
    TK.running = false;
    await tkFetchUnprocessed();
    if (ui.tab === 'tasks') tkRerender();
  }
}

function tkBuildLocalMilestoneProposals(song, pool) {
  const unassigned = pool.filter(t => !t.milestone_id);
  const targetPool = unassigned.length >= 1 ? unassigned : pool;
  const st = song?.title || '';
  const activeMs = (db.milestones || []).filter(m => m.song_id === song.id && m.status === 'active');

  // 4大テーマ別に全未割当課題を束ね、細切れ乱立を防止（最大3〜4枠・既存MSがあれば統合先として優先提案）
  const buckets = new Map(TK_MS_PILLARS.map(p => [p.key, { pillar: p, tasks: [] }]));
  targetPool.forEach(t => {
    const p = tkClassifyMilestonePillar({ title: t.title || '' }, [t], st);
    buckets.get(p.key).tasks.push(t);
  });

  const nonEmpty = [...buckets.values()].filter(b => b.tasks.length > 0).sort((a, b) => b.tasks.length - a.tasks.length);
  // 課題1件のみの極小バケットがあり合計4枠になる場合は「表現・全体」枠へ合流して最大3枠に抑える
  if (nonEmpty.length > 3) {
    const tail = nonEmpty.pop();
    const overall = nonEmpty.find(b => b.pillar.key === 'expression_overall') || nonEmpty[nonEmpty.length - 1];
    overall.tasks.push(...tail.tasks);
  }

  return nonEmpty.map(({ pillar, tasks }) => {
    const existing = activeMs.find(m => {
      const mTasks = tkApprovedTasks().filter(t => t.milestone_id === m.id);
      return tkTitleSimilar(m.title, pillar.defaultTitle, st) || tkClassifyMilestonePillar(m, mTasks, st).key === pillar.key;
    });
    return {
      title: existing ? existing.title : pillar.defaultTitle,
      description: existing
        ? `既存の「${existing.title}」へ課題（${tasks.length}件）を追加統合します`
        : `${pillar.label.replace(/^[^\s]+\s*/, '')}に関わる未達成課題（${tasks.length}件）をまとめて仕上げる`,
      rationale: existing
        ? 'マイルストーンが増えすぎないよう、同じ分野の既存目標にまとめます'
        : `${pillar.label}の大枠で束ねることで練習計画で追いやすくします`,
      task_ids: tasks.map(t => t.id)
    };
  });
}

function tkSuggestMilestones() {
  const song = tkCurrentSong();
  if (!song) return;
  const draft = tkDraftForSong(song.id);
  if (draft) {
    tkOpenProposalModal(song, draft.proposals, { draft, allowLocalSwitch: true });
    return;
  }
  const pool = tkApprovedTasks().filter(t => t.song_id === song.id && t.status === 'open');
  if (pool.length < 1) return;
  const proposals = tkBuildLocalMilestoneProposals(song, pool);
  tkOpenProposalModal(song, proposals, { allowMuseEnqueue: true });
}

async function tkMarkDraftStatus(songId, status) {
  const prevDraft = (db.milestoneDrafts || []).find(d => d.song_id === songId) || null;
  const snapshot = prevDraft ? JSON.parse(JSON.stringify(prevDraft)) : null;
  const stamp = new Date().toISOString();
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { error } = await sb.from('milestone_drafts').update({ status, updated_at: stamp }).eq('song_id', songId);
  if (error) { showToast(error.message, 'error'); return false; }
  db.milestoneDrafts = (db.milestoneDrafts || []).filter(d => d.song_id !== songId);
  if (status === 'dismissed' && snapshot) {
    const songTitle = (db.songs || []).find(s => s.id === songId)?.title || '対象曲';
    TK.lastUndo = {
      kind: 'draft_dismiss',
      label: `「${songTitle}」のMuseマイルストーン提案を見送りました`,
      draft: snapshot
    };
  }
  return true;
}

function tkOpenProposalModal(song, rawProposals, opts = {}) {
  const byId = new Map(tkApprovedTasks().map(t => [t.id, t]));
  const msTitleById = new Map((db.milestones || []).map(m => [m.id, m.title]));
  const proposals = (Array.isArray(rawProposals) ? rawProposals : [])
    .map(p => ({ ...p, task_ids: (Array.isArray(p.task_ids) ? p.task_ids : []).filter(id => byId.has(id)) }))
    .filter(p => p.title && p.task_ids.length);
  if (!proposals.length) {
    const hasPendingForSong = tkPendingReviewTasks().some(t => t.song_id === song?.id);
    showToast(
      hasPendingForSong
        ? '対象課題が「顧問承認待ち」のため開けません。先にAI課題候補を承認してください'
        : '有効な対象課題が残っていないため提案を開けませんでした',
      'warn'
    );
    return;
  }
  const nextEv = typeof getNextEventForSong === 'function' ? getNextEventForSong(song.id) : null;
  const dueHint = nextEv ? `期日未入力は次の本番（${formatShortDate(nextEv.date)}）が自動設定されます。` : '期日は任意です。';
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="text-sm font-extrabold text-slate-900">${opts.draft ? '🌙 Museマイルストーン提案' : '⚡ マイルストーン自動グループ案'}（${esc(song.title)}）</h3>
        ${opts.allowMuseEnqueue ? `<button type="button" id="tk-p-muse-req" class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">📨 Museに詳細提案を依頼</button>` : ''}
      </div>
      ${opts.draft?.progress_summary ? `<p class="text-[11px] text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-xl px-2.5 py-2">${esc(opts.draft.progress_summary)}</p>` : ''}
      <p class="text-[11px] text-slate-500">未整理・未達成の課題からグルーピングしました。チェックを外した案は作成されません。${esc(dueHint)}</p>
      ${proposals.map((p, i) => {
        const matchExisting = tkFindSimilarMilestone(song.id, p.title, p.task_ids);
        return `
        <div class="p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-1.5" data-prop="${i}">
          <label class="flex items-center gap-2"><input type="checkbox" class="tk-p-chk w-4 h-4" checked>
            <input type="text" class="tk-p-title flex-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-extrabold" value="${esc(p.title)}"></label>
          ${matchExisting ? `<p class="text-[10px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">🔗 新規作成せず既存の「${esc(matchExisting.title)}」へ自動統合されます</p>` : ''}
          <p class="text-[11px] text-slate-700">${esc(p.description)}</p>
          <p class="text-[10px] text-slate-500">💡 ${esc(p.rationale)}</p>
          <input type="date" class="tk-p-due w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px]" value="${esc(matchExisting?.due_date ? String(matchExisting.due_date).slice(0, 10) : '')}">
          <ul class="text-[11px] text-slate-700 list-disc pl-4">${p.task_ids.map(id => {
            const t = byId.get(id);
            if (!t) return `<li>${esc(id)}</li>`;
            const curMs = t.milestone_id ? msTitleById.get(t.milestone_id) : '';
            return `<li>${esc((t.measure ? t.measure + '小節 ' : '') + t.title)}${curMs ? ` <span class="text-[10px] text-amber-700 font-bold">（現: ${esc(curMs)}）</span>` : ''}</li>`;
          }).join('')}</ul>
        </div>`;
      }).join('')}
      <button type="button" id="tk-p-submit" class="w-full py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold">この案でマイルストーンを作成</button>
      <button type="button" data-close-modal="1" class="w-full py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button>
    </div>`, root => {
    root.querySelector('#tk-p-muse-req')?.addEventListener('click', async e => {
      const mBtn = e.currentTarget;
      if (typeof enqueueMuseTaskRequest !== 'function') return;
      mBtn.disabled = true;
      mBtn.textContent = '送信中…';
      try {
        const r = await enqueueMuseTaskRequest('suggest_milestones', { songId: song.id, cooldownMs: 4000 });
        if (!r.ok) {
          showToast(r.error || 'Muse提案依頼に失敗しました', 'warn');
          return;
        }
        showToast(
          r.data?.reused
            ? `📨 「${song.title}」は既にMuse提案を依頼中です`
            : `📨 Museに「${song.title}」のマイルストーン提案を依頼しました（完了するとバナーに届きます）`,
          'success'
        );
      } finally {
        mBtn.disabled = false;
        mBtn.textContent = '📨 Museに詳細提案を依頼';
      }
    });

    root.querySelector('#tk-p-submit').addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        let made = 0;
        let mergedCnt = 0;
        for (const el of root.querySelectorAll('[data-prop]')) {
          if (!el.querySelector('.tk-p-chk').checked) continue;
          const p = proposals[Number(el.dataset.prop)];
          const title = el.querySelector('.tk-p-title').value.trim();
          if (!title) continue;
          const dupMs = tkFindSimilarMilestone(song.id, title, p.task_ids);
          const ms = dupMs || await tkCreateMilestone(song.id, title, el.querySelector('.tk-p-due').value, p.description);
          if (!ms) continue;
          if (await tkAssign(p.task_ids, ms.id)) { if (dupMs) mergedCnt++; else made++; }
        }
        if (opts.draft && (made + mergedCnt) > 0) await tkMarkDraftStatus(song.id, 'applied');
        rebuildSongMilestones();
        closeModal();
        tkRerender();
        if (made || mergedCnt) showToast(`🚩 新規${made}件作成${mergedCnt ? `・既存の類似マイルストーンへ${mergedCnt}件統合` : ''}しました`, 'success');
      } finally { btn.disabled = false; }
    });
  }, { wide: true });
}

// ---- イベント ----
function bindTasksView() {
  const root = document.getElementById('tk-root');
  if (!root) return;
  if (TK.unprocessed == null || (Date.now() - (TK.unprocessedFetchedAt || 0) > 15000)) {
    tkFetchUnprocessed();
  } else {
    tkUpdateBadge();
  }

  root.querySelector('#tk-song')?.addEventListener('change', e => {
    TK.songId = e.target.value; TK.selected.clear(); TK.msId = ''; tkRerender();
  });
  root.querySelector('#tk-consolidate-btn')?.addEventListener('click', tkConsolidate);
  root.querySelector('#tk-ai-btn')?.addEventListener('click', tkSuggestMilestones);
  root.querySelector('#tk-make-ms')?.addEventListener('click', tkOpenMakeMilestoneModal);

  root.addEventListener('click', async e => {
    const el = e.target.closest('[data-tk]');
    if (!el) return;
    const act = el.dataset.tk, id = el.dataset.id, val = el.dataset.val;
    if (act === 'view') { TK.view = val; TK.msId = ''; tkRerender(); }
    else if (act === 'sort') { TK.sort = val; tkRerender(); }
    else if (act === 'assign') { TK.assign = val; tkRerender(); }
    else if (act === 'status') { TK.status = val; tkRerender(); }
    else if (act === 'clearsel') { TK.selected.clear(); tkRerender(); }
    else if (act === 'msopen') { TK.msId = id; tkRerender(); }
    else if (act === 'msfold') {
      const cur = tkIsMsExpanded(id, el.dataset.def === '1');
      TK.msFold.set(id, !cur);
      tkRerender();
    }
    else if (act === 'msback') { TK.msId = ''; tkRerender(); }
    else if (act === 'msmerge') { await tkMergeSimilarMilestones(); }
    else if (act === 'msedit') {
      if (typeof openEditMilestoneModal === 'function') openEditMilestoneModal(id, tkRerender);
    }
    else if (act === 'draftopen') {
      const song = (db.songs || []).find(s => s.id === id);
      const draft = tkDraftForSong(id);
      if (song && draft) tkOpenProposalModal(song, draft.proposals, { draft });
    }
    else if (act === 'draftdismiss') {
      if (await tkMarkDraftStatus(id, 'dismissed')) { tkRerender(); showToast('提案を見送りました（上部バーから取り消せます）', 'info'); }
    }
    else if (act === 'undo') {
      el.disabled = true;
      if (await tkPerformLastUndo()) tkRerender(); else el.disabled = false;
    }
    else if (act === 'dismissundo') {
      TK.lastUndo = null;
      tkRerender();
    }
    else if (act === 'open') { tkOpenTaskDetailModal(id); }
    else if (act === 'src') {
      if (TK.openSrc.has(id)) TK.openSrc.delete(id); else TK.openSrc.add(id);
      tkRerender();
      const t = (db.tasks || []).find(x => x.id === id);
      if (t && TK.openSrc.has(id)) { await tkEnsureMemos(t.source_post_ids || []); if (ui.tab === 'tasks') tkRerender(); }
    }
    else if (act === 'done') {
      el.disabled = true;
      const t = (db.tasks || []).find(x => x.id === id);
      if (t && (await tkToggleTaskDone(id, t.status !== 'done'))) tkRerender(); else el.disabled = false;
    }
    else if (act === 'approve') {
      if (!isAdvisor()) return;
      el.disabled = true;
      const nowIso = new Date().toISOString();
      if (await tkUpdateTask(id, { review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso })) {
        showToast('✅ AI仕分け課題を承認して公開しました', 'success');
        tkRerender();
      } else { el.disabled = false; }
    }
    else if (act === 'approveall') {
      if (!isAdvisor() || !sb) return;
      const pendIds = tkPendingReviewTasks().map(t => t.id);
      if (!pendIds.length) return;
      el.disabled = true;
      const nowIso = new Date().toISOString();
      const { error } = await sb.from('tasks').update({
        review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso, updated_at: nowIso
      }).in('id', pendIds);
      if (error) { showToast(error.message, 'error'); el.disabled = false; return; }
      (db.tasks || []).forEach(t => {
        if (pendIds.includes(t.id)) Object.assign(t, { review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso, updated_at: nowIso });
      });
      showToast(`✅ ${pendIds.length}件のAI課題をまとめて承認しました`, 'success');
      tkRerender();
    }
    else if (act === 'reject') {
      if (!isAdvisor() || !sb) return;
      el.disabled = true;
      if (await tkRejectPendingTask(id)) tkRerender(); else el.disabled = false;
    }
    else if (act === 'unlink') {
      if (await tkAssign([id], null)) { tkRerender(); showToast('紐づけを解除しました', 'info'); }
    }
    else if (act === 'mscomplete') {
      const ms = (db.milestones || []).find(m => m.id === id);
      if (!ms) return;
      const done = ms.status !== 'completed';
      const patch = { status: done ? 'completed' : 'active', completed_at: done ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
      const { error } = await sb.from('milestones').update(patch).eq('id', id);
      if (error) { showToast(error.message, 'error'); return; }
      Object.assign(ms, patch); rebuildSongMilestones(); tkRerender();
    }
  });

  root.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset?.tk === 'sel') {
      if (el.checked) TK.selected.add(el.dataset.id); else TK.selected.delete(el.dataset.id);
      tkRerender();
    } else if (el.dataset?.tk === 'selsec') {
      const song = tkCurrentSong();
      const hasKnownTag = t => Array.isArray(t.tags) && t.tags.some(tg => TK_TAGS.includes(tg));
      tkApprovedTasks().filter(t => t.song_id === song?.id && t.status === TK.status && (TK.assign === 'all' || !t.milestone_id) && ((Array.isArray(t.tags) && t.tags.includes(el.dataset.tag)) || (el.dataset.tag === 'その他' && !hasKnownTag(t))))
        .forEach(t => { if (el.checked) TK.selected.add(t.id); else TK.selected.delete(t.id); });
      tkRerender();
    }
  });
}

window.ChoirViews.tasks = {
  title: '✅ 課題・マイルストーン',
  render: renderTasksView,
  bind: bindTasksView
};
// ============================================================================
// End of js/tasks.js

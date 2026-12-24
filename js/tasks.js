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
  const unassigned = sortTasks(songTasks.filter(t => !t.milestone_id));
  const unassignedDone = unassigned.filter(t => t.status === 'done').length;
  const unassignedOpen = tkIsMsExpanded('__unassigned__', false);

  return `<div class="space-y-3">${tkHeaderHtml()}
    ${tkUndoBarHtml()}
    <div class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
      ${tkSongSelectHtml()}
      ${edit ? `
        <div class="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
          <span class="text-[10px] font-bold text-slate-500">未達成課題 ${openTasks.length}件（未割当 ${unassigned.filter(t => t.status === 'open').length}件）</span>
          ${song && tkFindMilestoneDupGroups(song.id).length ? `<button type="button" data-tk="msmerge" class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[10px] font-extrabold">🧹 類似を統合 (${tkFindMilestoneDupGroups(song.id).length}組)</button>` : ''}
          <button type="button" id="tk-ai-btn" ${(openTasks.length >= 1 || hasDraft) ? '' : 'disabled'} class="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[10px] font-extrabold">
            ${hasDraft ? '🌙 Muse提案を確認' : `⚡ 未割当課題からMS提案 (${openTasks.length})`}
          </button>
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

// ---- マイルストーン類似判定（重複作成防止・統合） ----
function tkNormTitle(s, songTitle = '') {
  let t = String(s || '').normalize('NFKC');
  const st = String(songTitle || '').normalize('NFKC').trim();
  if (st) t = t.split(st).join('');
  return t.toLowerCase().replace(/[\s\u3000、。・,.!！?？「」『』()（）\[\]【】~〜ー\-_:：]/g, '')
    .replace(/(の)?(重点|集中)?(課題|仕上げ|チェック項目|確認|改善)?(を)?(揃える|整える|仕上げる)?$/, '');
}
function tkBigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
function tkDigits(s) { return (String(s || '').normalize('NFKC').match(/\d+/g) || []).join(','); }
function tkTitleSimilar(a, b, songTitle = '') {
  // 小節番号などの数字が異なるものは別目標として扱う
  if (tkDigits(a) !== tkDigits(b)) return false;
  const x = tkNormTitle(a, songTitle), y = tkNormTitle(b, songTitle);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
  const bx = tkBigrams(x), by = tkBigrams(y);
  if (!bx.size || !by.size) return false;
  let inter = 0;
  bx.forEach(g => { if (by.has(g)) inter++; });
  return (2 * inter) / (bx.size + by.size) >= 0.6;
}
function tkSongTitleOf(songId) { return ((db.songs || []).find(s => s.id === songId) || {}).title || ''; }
function tkFindSimilarMilestone(songId, title) {
  const st = tkSongTitleOf(songId);
  return (db.milestones || []).find(m => m.song_id === songId && m.status === 'active' && tkTitleSimilar(m.title, title, st)) || null;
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
    list.forEach(o => {
      if (!used.has(o.id) && g.some(x => tkTitleSimilar(x.title, o.title, st))) { g.push(o); used.add(o.id); }
    });
    if (g.length > 1) groups.push(g);
  });
  return groups;
}
async function tkMergeSimilarMilestones() {
  const song = tkCurrentSong();
  if (!song || !sb || !tkCanEdit()) return;
  const groups = tkFindMilestoneDupGroups(song.id);
  if (!groups.length) { showToast('統合できる類似マイルストーンはありません', 'info'); return; }
  const lines = groups.map(g => `・${g.map(m => `「${m.title}」`).join(' + ')}`).join('\n');
  if (!window.confirm(`次の類似マイルストーンを統合します（残りはアーカイブ。課題は最も古い1件へ移動）：\n${lines}\n\nよろしいですか？`)) return;
  const stamp = new Date().toISOString();
  let merged = 0;
  if (typeof markLocalWrite === 'function') markLocalWrite();
  for (const g of groups) {
    const keeper = g[0];
    const dupIds = g.slice(1).map(m => m.id);
    const moveIds = (db.tasks || []).filter(t => dupIds.includes(t.milestone_id)).map(t => t.id);
    if (moveIds.length && !(await tkAssign(moveIds, keeper.id))) continue;
    const { error } = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', dupIds);
    if (error) { showToast(error.message, 'error'); continue; }
    (db.milestones || []).forEach(m => { if (dupIds.includes(m.id)) { m.status = 'archived'; m.updated_at = stamp; } });
    merged += dupIds.length;
  }
  rebuildSongMilestones();
  tkRerender();
  showToast(`🧹 ${merged}件のマイルストーンを統合しました`, 'success');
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
  const used = new Set();
  const proposals = [];

  // 1. 分野タグ別（2件以上まとまる主要タグを優先）
  const byTag = new Map();
  targetPool.forEach(t => {
    const primaryTag = (Array.isArray(t.tags) && t.tags[0]) ? t.tags[0] : '';
    if (!primaryTag || primaryTag === 'その他') return;
    if (!byTag.has(primaryTag)) byTag.set(primaryTag, []);
    byTag.get(primaryTag).push(t);
  });
  const sortedTagEntries = [...byTag.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [tag, list] of sortedTagEntries) {
    const avail = list.filter(t => !used.has(t.id));
    if (avail.length < 2) continue;
    const picked = avail.slice(0, 6);
    picked.forEach(t => used.add(t.id));
    proposals.push({
      title: `${tag}の重点課題を揃える`,
      description: `「${tag}」に関わる未達成課題（${picked.length}件）を集中的に改善するマイルストーン`,
      rationale: `共通分野（${tag}）でまとめると1回のパート練・合わせで効率よく確認できます`,
      task_ids: picked.map(t => t.id)
    });
    if (proposals.length >= 2) break;
  }

  // 2. 小節区間別（残りの小節付き課題を近い区間でグループ化）
  const remWithMeasure = targetPool
    .filter(t => !used.has(t.id) && Number.isFinite(t.measure_sort) && t.measure_sort !== TK_NONE)
    .sort((a, b) => a.measure_sort - b.measure_sort);
  if (remWithMeasure.length >= 1) {
    const chunk = remWithMeasure.slice(0, 6);
    chunk.forEach(t => used.add(t.id));
    const minM = chunk[0].measure_sort;
    const maxM = chunk[chunk.length - 1].measure_sort;
    const rangeLabel = minM === maxM ? `${minM}小節付近` : `${minM}〜${maxM}小節`;
    proposals.push({
      title: `${rangeLabel}の集中仕上げ`,
      description: `${rangeLabel}に集まっている課題（${chunk.length}件）を通して仕上げる`,
      rationale: '小節が近い課題をまとめて練習すると曲の流れの中で定着しやすくなります',
      task_ids: chunk.map(t => t.id)
    });
  }

  // 3. 残りの未割当課題まとめ
  const rest = targetPool.filter(t => !used.has(t.id)).slice(0, 6);
  if (rest.length >= 1 && proposals.length < 4) {
    proposals.push({
      title: unassigned.length ? `${song.title} 全体・表現の仕上げ` : `${song.title} 重点チェック項目`,
      description: `残りの未達成課題（${rest.length}件）を確認・達成するマイルストーン`,
      rationale: '未割当の課題を漏れなく練習計画に組み込むためのグループです',
      task_ids: rest.map(t => t.id)
    });
  }

  return proposals;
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
      ${proposals.map((p, i) => `
        <div class="p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-1.5" data-prop="${i}">
          <label class="flex items-center gap-2"><input type="checkbox" class="tk-p-chk w-4 h-4" checked>
            <input type="text" class="tk-p-title flex-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-extrabold" value="${esc(p.title)}"></label>
          <p class="text-[11px] text-slate-700">${esc(p.description)}</p>
          <p class="text-[10px] text-slate-500">💡 ${esc(p.rationale)}</p>
          <input type="date" class="tk-p-due w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px]">
          <ul class="text-[11px] text-slate-700 list-disc pl-4">${p.task_ids.map(id => {
            const t = byId.get(id);
            if (!t) return `<li>${esc(id)}</li>`;
            const curMs = t.milestone_id ? msTitleById.get(t.milestone_id) : '';
            return `<li>${esc((t.measure ? t.measure + '小節 ' : '') + t.title)}${curMs ? ` <span class="text-[10px] text-amber-700 font-bold">（現: ${esc(curMs)}）</span>` : ''}</li>`;
          }).join('')}</ul>
        </div>`).join('')}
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
          const dupMs = tkFindSimilarMilestone(song.id, title);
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

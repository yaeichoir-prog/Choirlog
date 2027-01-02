/** ChoirLog Tasks & Milestones Module（自動課題化・マイルストーン連携） */
// ============================================================================
// 課題一覧（tasks）／マイルストーン一覧・詳細（milestones）／AIマイルストーン提案
// 依存: core.js（db, sb, ui, esc, openModal, closeModal, showToast, refreshMilestonesAndTasks, rebuildSongMilestones）
// ============================================================================
window.ChoirViews = window.ChoirViews || {};

const TK_TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
const TK_NONE = 9999;
const TK_MAX_PARENTS = typeof MAX_PARENT_MILESTONES_PER_SONG === 'number' ? MAX_PARENT_MILESTONES_PER_SONG : 3;

function tkMeasureNum(v) {
  if (v === null || v === undefined || v === '') return TK_NONE;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < TK_NONE ? n : TK_NONE;
}

function tkParseMeasureSort(measureStr) {
  const s = String(measureStr || '')
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .trim();
  if (!s) return TK_NONE;
  const m = s.match(/(\d+)/);
  if (!m) return TK_NONE;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 && n < TK_NONE ? n : TK_NONE;
}

function tkPartOptions(currentPart = '') {
  const base = (typeof memoPartOptions === 'function')
    ? memoPartOptions()
    : ['S', 'A', 'T', 'B', '女声', '男声'];
  const list = ['全体', ...base];
  const cur = String(currentPart || '').trim();
  if (cur && !list.includes(cur)) list.push(cur);
  return [...new Set(list)];
}

let _tkHierDbRef = null;
let _tkHierCache = new Map();
let _tkApprovedDbRef = null;
let _tkApprovedDbLen = -1;
let _tkApprovedList = [];
let _tkApprovedByMsId = new Map();
let _tkApprovedBySongId = new Map();
let _tkReducibleAnyKey = '';
let _tkReducibleAnyVal = false;

function tkGetApprovedIndex() {
  const src = db.tasks || [];
  if (_tkApprovedDbRef === src && _tkApprovedDbLen === src.length) {
    return { list: _tkApprovedList, byMsId: _tkApprovedByMsId, bySongId: _tkApprovedBySongId };
  }
  const list = [];
  const byMsId = new Map();
  const bySongId = new Map();
  for (let i = 0; i < src.length; i++) {
    const t = src[i];
    if (!t || (t.review_status || 'approved') !== 'approved') continue;
    list.push(t);
    if (t.milestone_id) {
      if (!byMsId.has(t.milestone_id)) byMsId.set(t.milestone_id, []);
      byMsId.get(t.milestone_id).push(t);
    }
    if (t.song_id) {
      if (!bySongId.has(t.song_id)) bySongId.set(t.song_id, []);
      bySongId.get(t.song_id).push(t);
    }
  }
  _tkApprovedDbRef = src;
  _tkApprovedDbLen = src.length;
  _tkApprovedList = list;
  _tkApprovedByMsId = byMsId;
  _tkApprovedBySongId = bySongId;
  return { list, byMsId, bySongId };
}

function tkHierarchy(songId) {
  if (!songId) return { list: [], parents: [], childrenByParent: new Map(), effectiveParentById: new Map() };
  const msArr = db.milestones || [];
  if (_tkHierDbRef !== msArr) {
    _tkHierDbRef = msArr;
    _tkHierCache = new Map();
  }
  const key = String(songId);
  if (_tkHierCache.has(key)) return _tkHierCache.get(key);
  let res;
  if (typeof buildSongMilestoneHierarchy === 'function') {
    res = buildSongMilestoneHierarchy(msArr, songId);
  } else {
    const list = msArr.filter(m => m && m.status !== 'archived' && m.song_id === songId);
    res = { list, parents: list, childrenByParent: new Map(list.map(m => [m.id, []])), effectiveParentById: new Map() };
  }
  _tkHierCache.set(key, res);
  return res;
}

function tkFormatMsBadgeLabel(ms) {
  if (!ms) return '';
  const { effectiveParentById } = tkHierarchy(ms.song_id);
  const pid = effectiveParentById.get(ms.id);
  if (!pid) return ms.title || '';
  const parent = (db.milestones || []).find(x => x.id === pid);
  return parent ? `${parent.title} › ${ms.title}` : (ms.title || '');
}

function tkBuildMilestoneOptionsHtml(songId, selectedId = '') {
  const { parents, childrenByParent } = tkHierarchy(songId);
  const out = [];
  parents.forEach(p => {
    const pDone = p.status === 'completed' ? ' [達成済]' : '';
    out.push(`<option value="${esc(p.id)}" ${selectedId === p.id ? 'selected' : ''}>🚩 ${esc(p.title)}${pDone}</option>`);
    (childrenByParent.get(p.id) || []).forEach(ch => {
      const cDone = ch.status === 'completed' ? ' [達成済]' : '';
      out.push(`<option value="${esc(ch.id)}" ${selectedId === ch.id ? 'selected' : ''}>　↳ ${esc(ch.title)}${cDone}</option>`);
    });
  });
  return out.join('');
}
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
  visibleLimit: 50,
  unprocessed: null,
  unprocessedFetchedAt: 0,
  running: false,
  memoCache: new Map(),
  memoErrors: new Set(),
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
  TK.visibleLimit = 50;
  TK.unprocessed = null;
  TK.unprocessedFetchedAt = 0;
  TK.running = false;
  TK.memoCache = new Map();
  TK.memoErrors = new Set();
  TK.lastUndo = null;
}

function tkCanEdit() { return typeof canEditPartPlan === 'function' && canEditPartPlan(); }
function tkCanToggleDone(t) {
  return typeof canToggleMusicalTask === 'function' ? canToggleMusicalTask(t) : tkCanEdit();
}
function tkApprovedTasks() { return tkGetApprovedIndex().list; }
function tkPendingReviewTasks() { return (db.tasks || []).filter(t => t && t.review_status === 'pending_review'); }
function tkRerender() { _tkHierDbRef = null; _tkApprovedDbRef = null; _tkReducibleAnyKey = ''; const y = window.scrollY; renderView(); window.scrollTo(0, y); }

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
let _tkUnprocessedSeq = 0;
async function tkFetchUnprocessed() {
  if (!sb) return;
  const seq = ++_tkUnprocessedSeq;
  try {
    let q = sb.from('memos').select('id', { count: 'exact', head: true })
      .eq('is_processed_to_task', false).eq('kind', 'song').neq('scope', 'personal').neq('scope', 'advisor_only').neq('song_id', '').neq('status', 'cleared');
    const activeSongIds = (db.songs || []).filter(s => s && s.active !== false && s.id).map(s => s.id);
    if (activeSongIds.length > 0 && typeof q.in === 'function') {
      q = q.in('song_id', activeSongIds);
    }
    const { count, error } = await q;
    if (seq !== _tkUnprocessedSeq) return;
    if (error) {
      TK.unprocessed = -1;
    } else {
      TK.unprocessed = count || 0;
      TK.unprocessedFetchedAt = Date.now();
    }
  } catch (_) {
    if (seq !== _tkUnprocessedSeq) return;
    TK.unprocessed = -1;
  }
  tkUpdateBadge();
}
function tkUpdateBadge() {
  const badge = document.getElementById('tk-badge');
  const btn = document.getElementById('tk-consolidate-btn');
  if (badge) {
    badge.textContent = TK.unprocessed == null ? '…' : (TK.unprocessed < 0 ? '取得失敗（再試行）' : `未整理 ${TK.unprocessed}件`);
    if (TK.unprocessed < 0) badge.className = 'px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-700 text-[10px] font-extrabold cursor-pointer';
    else badge.className = 'px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold';
  }
  if (btn) btn.disabled = !TK.unprocessed || TK.unprocessed < 0 || TK.running;
}

async function tkEnsureMemos(ids) {
  const missing = ids.filter(id => !TK.memoCache.has(id) && !(db.memos || []).some(m => m.id === id));
  if (!missing.length || !sb) return;
  try {
    const { data, error } = await sb.from('memos').select('*').in('id', missing);
    if (error) {
      missing.forEach(id => TK.memoErrors.add(id));
      return;
    }
    (data || []).forEach(m => {
      TK.memoErrors.delete(m.id);
      TK.memoCache.set(m.id, m);
    });
    missing.forEach(id => {
      if (!TK.memoCache.has(id)) {
        TK.memoErrors.delete(id);
        TK.memoCache.set(id, null);
      }
    });
  } catch (_) {
    missing.forEach(id => TK.memoErrors.add(id));
  }
}
function tkMemo(id) { return (db.memos || []).find(m => m.id === id) || TK.memoCache.get(id) || null; }

// ---- 表示部品 ----
function tkTagChip(t) {
  return `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">${esc(t)}</span>`;
}

function tkSourceListItemsHtml(ids) {
  return ids.map(id => {
    const m = tkMemo(id);
    if (TK.memoErrors && TK.memoErrors.has(id)) {
      return '<li class="text-[11px] font-bold text-rose-700 bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">通信エラーにより元つぶやきを取得できませんでした</li>';
    }
    if (m === undefined || (m === null && !TK.memoCache.has(id))) return '<li class="text-[11px] text-slate-500">読み込み中…</li>';
    if (!m) return '<li class="text-[11px] text-slate-500">（閲覧できない、または削除されたつぶやき）</li>';
    const when = m.created_at ? new Date(m.created_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const author = typeof displayMemoAuthor === 'function' ? displayMemoAuthor(m) : (m.author_name || '');
    return `<li class="text-xs text-slate-700 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 break-words">
      <span class="text-[10px] font-extrabold text-slate-500">${esc(when)} ${esc(author)}</span>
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
    (ms && opts.showMs !== false) ? `🚩 ${tkFormatMsBadgeLabel(ms)}` : '',
    t.detail ? '📝 詳細あり' : '',
    srcCnt ? `💭 元${srcCnt}件` : ''
  ].filter(Boolean).join(' ／ ');

  return `
    <div class="px-2 py-1.5 rounded-2xl border transition ${done ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-white border-slate-200 hover:border-indigo-300 shadow-sm'}">
      <div class="flex items-center gap-1">
        ${edit && opts.select !== false ? `<label class="min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center shrink-0 cursor-pointer"><input type="checkbox" data-tk="sel" data-id="${esc(t.id)}" class="w-4 h-4 shrink-0" ${TK.selected.has(t.id) ? 'checked' : ''}></label>` : ''}
        <button type="button" data-tk="done" data-id="${esc(t.id)}" ${canDone ? '' : 'disabled'} title="${canDone ? '完了チェック切替' : '担当パートの課題のみチェックできます'}" aria-label="${done ? '未完了に戻す' : '完了にする'}"
          class="min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center shrink-0 ${canDone ? '' : 'cursor-not-allowed'}">
          <span class="w-5 h-5 rounded-lg border flex items-center justify-center text-xs font-extrabold ${done ? 'bg-emerald-600 border-emerald-600 text-white' : (canDone ? 'bg-white border-emerald-400 text-transparent hover:bg-emerald-50' : 'bg-slate-100 border-slate-200 text-transparent')}">✓</span>
        </button>
        <button type="button" data-tk="open" data-id="${esc(t.id)}" class="min-w-0 min-h-[44px] flex-1 flex items-center justify-between gap-2 text-left py-1 pr-1">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-extrabold text-slate-900 leading-snug break-words ${done ? 'line-through text-slate-500' : ''}">${t.measure ? `<span class="text-indigo-700 mr-1">${esc(t.measure)}小節</span>` : ''}${esc(t.title)}</p>
            ${subMeta ? `<p class="text-[10px] font-bold text-slate-500 truncate mt-0.5">${esc(subMeta)}</p>` : ''}
          </div>
          <span class="text-xs font-extrabold text-slate-500 shrink-0">›</span>
        </button>
      </div>
    </div>`;
}

/** 小節数順 / 分野別 のセクション表示（共通） */
function tkOpts(selectable) { return { select: selectable, unlink: !selectable, showMs: selectable }; }
function tkListHtml(tasks, selectable = true) {
  if (!tasks.length) return '<p class="text-center text-xs text-slate-400 py-6">該当する課題はありません</p>';
  const edit = tkCanEdit() && selectable;
  const limit = selectable ? Math.max(50, Number(TK.visibleLimit) || 50) : tasks.length;
  let sortedAll;
  if (TK.sort === 'tag') {
    const placed = new Set();
    const hasKnownTag = t => Array.isArray(t.tags) && t.tags.some(tg => TK_TAGS.includes(tg));
    const grouped = [];
    TK_TAGS.forEach(tag => {
      const list = tasks
        .filter(t => !placed.has(t.id) && ((Array.isArray(t.tags) && t.tags.includes(tag)) || (tag === 'その他' && !hasKnownTag(t))))
        .sort((a, b) => tkMeasureNum(a.measure_sort) - tkMeasureNum(b.measure_sort));
      list.forEach(t => { placed.add(t.id); grouped.push({ tag, task: t }); });
    });
    const shownItems = grouped.slice(0, limit);
    const remain = Math.max(0, grouped.length - shownItems.length);
    const sections = new Map();
    shownItems.forEach(({ tag, task }) => {
      if (!sections.has(tag)) sections.set(tag, []);
      sections.get(tag).push(task);
    });
    const body = TK_TAGS.map(tag => {
      const list = sections.get(tag);
      if (!list || !list.length) return '';
      const allSel = list.every(t => TK.selected.has(t.id));
      return `<section class="space-y-2">
        <div class="flex items-center gap-2 pt-1">
          ${edit ? `<label class="flex items-center gap-1 text-[10px] font-extrabold text-slate-600"><input type="checkbox" data-tk="selsec" data-tag="${esc(tag)}" class="w-4 h-4" ${allSel ? 'checked' : ''}>この分野を全選択</label>` : ''}
          <h4 class="text-xs font-extrabold text-indigo-900">${esc(tag)}（${list.length}）</h4>
        </div>
        ${list.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}
      </section>`;
    }).join('');
    return body + (remain > 0 ? `<div class="pt-2 text-center"><button type="button" data-tk="showmore" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">▼ さらに${Math.min(50, remain)}件を表示（残り ${remain}件）</button></div>` : '');
  }
  sortedAll = [...tasks].sort((a, b) => tkMeasureNum(a.measure_sort) - tkMeasureNum(b.measure_sort) || String(a.created_at).localeCompare(String(b.created_at)));
  const shown = sortedAll.slice(0, limit);
  const remain = Math.max(0, sortedAll.length - shown.length);
  const withM = shown.filter(t => tkMeasureNum(t.measure_sort) !== TK_NONE);
  const noM = shown.filter(t => tkMeasureNum(t.measure_sort) === TK_NONE);
  return `${withM.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}
    ${noM.length ? `<h4 class="text-xs font-extrabold text-slate-600 pt-2">📌 小節指定なし・全体（${noM.length}）</h4>${noM.map(t => tkCardHtml(t, tkOpts(selectable))).join('')}` : ''}
    ${remain > 0 ? `<div class="pt-2 text-center"><button type="button" data-tk="showmore" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">▼ さらに${Math.min(50, remain)}件を表示（残り ${remain}件）</button></div>` : ''}`;
}

function tkSegBtn(attr, val, cur, label) {
  const on = val === cur;
  return `<button type="button" data-tk="${attr}" data-val="${val}" class="shrink-0 px-3 py-1 rounded-full text-[11px] font-extrabold border transition ${on ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'}">${label}</button>`;
}

function tkDraftForSong(songId) {
  if (!songId || !tkCanEdit()) return null;
  const d = (db.milestoneDrafts || []).find(x => x.song_id === songId && x.status === 'pending');
  return d && Array.isArray(d.proposals) && d.proposals.length ? d : null;
}

function tkSongSelectHtml() {
  const list = tkSongs();
  if (!list.length) {
    return `<div class="w-full px-3 py-2.5 rounded-2xl border border-amber-200 bg-amber-50 text-xs font-bold text-amber-950">先に「🎼 曲・マイルストーン」タブで曲を登録してください</div>`;
  }
  const song = tkCurrentSong();
  return `<select id="tk-song" aria-label="対象曲を選択" class="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-white text-xs font-extrabold">
    ${list.map(s => `<option value="${esc(s.id)}" ${song && s.id === song.id ? 'selected' : ''}>${tkDraftForSong(s.id) ? '🌙 ' : ''}${esc(s.title)}${s.active === false ? '（過去曲）' : ''}</option>`).join('')}
  </select>`;
}

function tkHeaderHtml() {
  const pendCnt = isAdvisor() ? tkPendingReviewTasks().length : 0;
  return `
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 flex-wrap">
          ${tkSegBtn('view', 'tasks', TK.view, '✅ 課題')}
          ${tkSegBtn('view', 'milestones', TK.view, '🚩 マイルストーン')}
          ${isAdvisor() ? tkSegBtn('view', 'review', TK.view, `🤖 顧問承認待ち${pendCnt ? ` (${pendCnt})` : ''}`) : ''}
        </div>
        <button type="button" data-jump-tab="songs" class="jump-tab-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 border border-slate-200 text-slate-700 text-[11px] font-extrabold shrink-0">🎼 曲画面で見る ›</button>
      </div>
      <p class="text-[11px] font-bold text-slate-500">つぶやきを課題・マイルストーンに整理する画面です（曲ごとの練習中は「🎼 曲画面」でも確認できます）。</p>
    </div>`;
}

function tkDraftBannerHtml(song, edit) {
  if (!edit) return '';
  const draft = song ? tkDraftForSong(song.id) : null;
  if (!draft) return '';
  const when = draft.generated_at ? new Date(draft.generated_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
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
  if (!isAdvisor()) return '';
  const st = db.nightlyBatchStatus;
  if (!st || !st.ran_at) return '';
  const when = new Date(st.ran_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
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
          <button type="button" data-tk="view" data-val="review" class="px-2.5 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[11px] font-extrabold shrink-0">確認 ›</button>
        </div>
      ` : ''}
      <div class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
        ${tkSongSelectHtml()}
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          ${tkSegBtn('status', 'open', TK.status, '未完了')}${tkSegBtn('status', 'done', TK.status, '完了済み')}
          <span class="w-px h-4 bg-slate-200 shrink-0 mx-1"></span>
          ${tkSegBtn('assign', 'unassigned', TK.assign, '未割当のみ')}${tkSegBtn('assign', 'all', TK.assign, 'すべて')}
          <span class="w-px h-4 bg-slate-200 shrink-0 mx-1"></span>
          ${tkSegBtn('sort', 'measure', TK.sort, '小節順')}${tkSegBtn('sort', 'tag', TK.sort, '分野別')}
        </div>
        <div class="flex items-center justify-between gap-1.5 flex-wrap pt-1 border-t border-slate-100">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="tk-badge" class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">${TK.unprocessed == null ? '…' : (TK.unprocessed < 0 ? '取得失敗（再試行）' : `未整理 ${TK.unprocessed}件`)}</button>
            ${edit ? `<button type="button" id="tk-consolidate-btn" ${(!TK.unprocessed || TK.unprocessed < 0 || TK.running) ? 'disabled' : ''} class="px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[10px] font-extrabold">${TK.running ? '⏳ 送信中…' : '✨ つぶやきをAI課題化'}</button>` : '<span class="text-[10px] font-bold text-emerald-700">✓ 自パート・全体の課題を完了チェックできます</span>'}
          </div>
          ${edit ? `<button type="button" id="tk-ai-btn" ${(openTasks.length >= 1 || hasDraft) ? '' : 'disabled'} class="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[10px] font-extrabold">${hasDraft ? '🚩 マイルストーン案を確認' : `🚩 マイルストーン案を作成 (${openTasks.length})`}</button>` : ''}
        </div>
        ${tkNightlyStatusHtml()}
      </div>
      ${tkDraftBannerHtml(song, edit)}
      <div id="tk-list" class="space-y-1.5 ${sel.length ? 'pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]' : ''}">${tkListHtml(shown)}</div>
    </div>
    ${sel.length ? `<div class="fixed left-0 right-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-30 px-3"><div class="max-w-xl mx-auto flex items-center justify-between gap-2 bg-navy-900 text-white rounded-2xl px-4 py-2.5 shadow-xl">
      <span class="text-xs font-extrabold">${sel.length}件選択中</span>
      <div class="flex gap-2"><button type="button" data-tk="clearsel" class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold bg-white/10">解除</button>
      <button type="button" id="tk-make-ms" class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold bg-emerald-700 hover:bg-emerald-800 text-white">🚩 マイルストーンにする</button></div>
    </div></div>` : ''}`;
}

// ---- マイルストーン一覧・詳細（親最大3枠 ＋ 小マイルストーン2階層） ----
function tkMsProgress(msId) {
  const ms = (db.milestones || []).find(m => m.id === msId);
  const { childrenByParent } = ms ? tkHierarchy(ms.song_id) : { childrenByParent: new Map() };
  const subs = childrenByParent.get(msId) || [];
  const { byMsId } = tkGetApprovedIndex();
  const directTasks = byMsId.get(msId) || [];
  let total = directTasks.length;
  let done = 0;
  for (let i = 0; i < directTasks.length; i++) if (directTasks[i].status === 'done') done++;
  for (let i = 0; i < subs.length; i++) {
    const st = byMsId.get(subs[i].id) || [];
    total += st.length;
    for (let j = 0; j < st.length; j++) if (st[j].status === 'done') done++;
  }
  const subTotal = subs.length;
  const subDone = subs.filter(s => s.status === 'completed').length;
  const pct = total
    ? Math.round(done / total * 100)
    : (subTotal ? Math.round(subDone / subTotal * 100) : (ms?.status === 'completed' ? 100 : 0));
  return { total, done, directTotal: directTasks.length, subTotal, subDone, pct };
}
function tkProgressBar(p) {
  return `<div class="space-y-0.5"><div class="h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${p.pct}%"></div></div>
    <p class="text-[10px] font-extrabold text-slate-600">${p.subTotal ? `小目標 ${p.subDone}/${p.subTotal} 達成 ・ ` : ''}課題 ${p.done} / ${p.total} 件完了</p></div>`;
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

function tkSubMilestoneRowHtml(sub, songTasks, edit, sortTasks) {
  const sp = tkMsProgress(sub.id);
  const subTasks = sortTasks(songTasks.filter(t => t.milestone_id === sub.id));
  const subDone = sub.status === 'completed';
  const isOpen = tkIsMsExpanded(sub.id, !subDone && subTasks.length > 0 && subTasks.length <= 3);
  return `
    <div class="p-2.5 rounded-xl border ${subDone ? 'bg-slate-50 border-slate-200 opacity-75' : 'bg-white border-emerald-200/90'} space-y-1.5">
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-start gap-2 min-w-0 flex-1">
          <button type="button" data-tk="mscomplete" data-id="${esc(sub.id)}" ${edit ? '' : 'disabled'}
            title="${edit ? '小マイルストーンの達成切替' : ''}"
            class="w-4 h-4 mt-0.5 rounded border flex items-center justify-center text-[10px] font-extrabold shrink-0 ${subDone ? 'bg-emerald-600 border-emerald-600 text-white' : (edit ? 'bg-white border-emerald-400 text-transparent hover:bg-emerald-50' : 'bg-slate-100 border-slate-200 text-transparent')}">✓</button>
          <button type="button" data-tk="msopen" data-id="${esc(sub.id)}" class="min-w-0 flex-1 text-left">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-100 text-[9px] font-extrabold">↳ 小目標</span>
              ${sub.due_date ? `<span class="text-[10px] font-bold text-slate-500">📅 ${esc(formatShortDate(sub.due_date))}</span>` : ''}
              ${subTasks.length ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[9px] font-extrabold">課題 ${sp.done}/${sp.total}</span>` : ''}
              ${subDone ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✅ 達成済</span>' : ''}
            </div>
            <p class="text-xs font-extrabold text-slate-900 mt-0.5 break-words ${subDone ? 'line-through text-slate-500' : ''}">${esc(sub.title)}</p>
          </button>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-tk="msopen" data-id="${esc(sub.id)}" class="px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold text-slate-500 hover:bg-slate-100">詳細 ›</button>
          ${edit ? `<button type="button" data-tk="msedit" data-id="${esc(sub.id)}" class="px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold text-indigo-600 hover:bg-indigo-50">✏️</button>` : ''}
        </div>
      </div>
      ${subTasks.length ? `
        <div class="pl-6 space-y-1">
          <button type="button" data-tk="msfold" data-id="${esc(sub.id)}" data-def="${!subDone && subTasks.length <= 3 ? '1' : '0'}"
            class="w-full flex items-center justify-between text-[10px] font-extrabold text-emerald-800 py-0.5">
            <span>${isOpen ? '▼' : '▶'} 課題（${sp.done}/${sp.total} 完了）</span>
            <span class="text-[10px] text-emerald-700">${isOpen ? '閉じる' : '開く'}</span>
          </button>
          ${isOpen ? `<div class="space-y-1">${subTasks.map(t => tkCompactTaskRow(t)).join('')}</div>` : ''}
        </div>
      ` : ''}
    </div>`;
}

function renderMilestonesList() {
  const song = tkCurrentSong();
  const edit = tkCanEdit();
  const songTasks = song ? tkApprovedTasks().filter(t => t.song_id === song.id) : [];
  const openTasks = songTasks.filter(t => t.status === 'open');
  const hasDraft = Boolean(song && tkDraftForSong(song.id));
  const sortTasks = arr => [...arr].sort((a, b) => (a.status === 'done') - (b.status === 'done') || tkMeasureNum(a.measure_sort) - tkMeasureNum(b.measure_sort));
  const { list, parents, childrenByParent } = song ? tkHierarchy(song.id) : { list: [], parents: [], childrenByParent: new Map() };
  const activeParentCount = parents.filter(m => m.status === 'active').length;
  const activeSubCount = list.filter(m => m.status === 'active').length - activeParentCount;
  const actionCnt = song ? tkSongReducibleCount(song.id, 'pillar', 'hierarchy') : 0;
  const redKey = `${(db.milestones || []).length}:${(db.songs || []).length}:${song?.id || ''}`;
  let anyOtherSongReducible;
  if (_tkReducibleAnyKey === redKey) {
    anyOtherSongReducible = _tkReducibleAnyVal;
  } else {
    anyOtherSongReducible = (db.songs || []).some(s => s.active !== false && s.id !== song?.id && tkSongReducibleCount(s.id, 'pillar', 'hierarchy') > 0);
    _tkReducibleAnyKey = redKey;
    _tkReducibleAnyVal = anyOtherSongReducible;
  }
  const unassigned = sortTasks(songTasks.filter(t => !t.milestone_id));
  const unassignedDone = unassigned.filter(t => t.status === 'done').length;
  const unassignedOpen = tkIsMsExpanded('__unassigned__', false);
  const overCap = activeParentCount > TK_MAX_PARENTS;

  return `<div class="space-y-3">${tkHeaderHtml()}
    ${tkUndoBarHtml()}
    <div class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
      ${tkSongSelectHtml()}
      ${edit ? `
        <div class="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] font-bold ${overCap ? 'text-amber-800' : 'text-slate-500'}">親MS ${activeParentCount}/${TK_MAX_PARENTS}枠${activeSubCount > 0 ? `（小目標 ${activeSubCount}件）` : ''} ／ 未達成課題 ${openTasks.length}件</span>
            ${overCap ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 text-[9px] font-extrabold">⚠️ 3枠へ整理推奨</span>` : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${(list.filter(m => m.status === 'active').length >= 2 || actionCnt > 0 || anyOtherSongReducible) ? `<button type="button" data-tk="msmerge" class="px-2.5 py-1 rounded-xl ${overCap ? 'bg-amber-400 hover:bg-amber-300 border-amber-500 text-navy-950 shadow-sm' : 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-950'} border text-[10px] font-extrabold">🧹 3枠＋小目標に整理${actionCnt > 0 ? ` (${actionCnt}件)` : ''}</button>` : ''}
            ${song ? `<button type="button" data-tk="msadd" class="px-2.5 py-1 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-extrabold">＋ 目標追加</button>` : ''}
            <button type="button" id="tk-ai-btn" ${(openTasks.length >= 1 || hasDraft) ? '' : 'disabled'} class="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[10px] font-extrabold">
              ${hasDraft ? '🌙 Muse提案を確認' : `⚡ 未割当から提案 (${openTasks.length})`}
            </button>
          </div>
        </div>
      ` : ''}
    </div>
    ${tkDraftBannerHtml(song, edit)}
    ${parents.length ? parents.map(m => {
      const p = tkMsProgress(m.id);
      const subs = childrenByParent.get(m.id) || [];
      const directTasks = sortTasks(songTasks.filter(t => t.milestone_id === m.id));
      const directDone = directTasks.filter(t => t.status === 'done').length;
      const isOpen = tkIsMsExpanded(m.id, m.status !== 'completed' && !subs.length && directTasks.length > 0 && directTasks.length <= 4);
      return `<div class="w-full text-left p-3 rounded-2xl border ${m.status === 'completed' ? 'bg-slate-50 border-slate-200' : 'bg-emerald-50/40 border-emerald-200'} space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold">🚩 親目標</span>
            <span class="text-[10px] font-extrabold text-slate-600">📅 ${m.due_date ? esc(formatShortDate(m.due_date)) : '期日未定'}</span>
            ${m.status === 'completed' ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">✅ 達成済</span>' : ''}
            ${subs.length ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">小目標 ${p.subDone}/${p.subTotal}</span>` : ''}
            <span class="px-1.5 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">課題 ${p.done}/${p.total}</span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${(edit && m.status !== 'completed') ? `<button type="button" data-tk="msaddsub" data-id="${esc(m.id)}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50">＋小目標</button>` : ''}
            <button type="button" data-tk="msopen" data-id="${esc(m.id)}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold text-slate-600 hover:bg-white">詳細 ›</button>
            ${edit ? `<button type="button" data-tk="msedit" data-id="${esc(m.id)}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold text-indigo-600 hover:bg-indigo-50">✏️ 編集</button>` : ''}
          </div>
        </div>
        <button type="button" data-tk="msopen" data-id="${esc(m.id)}" class="block w-full text-left">
          <p class="text-xs font-extrabold text-slate-900 break-words">${esc(m.title)}</p>
          ${m.description ? `<p class="text-[11px] text-slate-600 mt-0.5 line-clamp-2 break-words">${esc(m.description)}</p>` : ''}
        </button>
        ${tkProgressBar(p)}
        ${subs.length ? `
          <div class="pt-1.5 border-t border-emerald-200/70 space-y-1.5">
            <p class="text-[10px] font-extrabold text-indigo-900">↳ 小マイルストーン（${p.subDone}/${p.subTotal} 達成）</p>
            <div class="space-y-1.5">
              ${subs.map(sub => tkSubMilestoneRowHtml(sub, songTasks, edit, sortTasks)).join('')}
            </div>
          </div>
        ` : ''}
        ${directTasks.length ? `
          <div class="pt-1 border-t border-emerald-200/70 space-y-1.5">
            <button type="button" data-tk="msfold" data-id="${esc(m.id)}" data-def="${m.status !== 'completed' && !subs.length && directTasks.length <= 4 ? '1' : '0'}"
              class="w-full flex items-center justify-between text-[11px] font-extrabold text-emerald-900 py-0.5">
              <span>${isOpen ? '▼' : '▶'} ${subs.length ? '親目標に直接紐づく課題' : '紐づく課題'}（${directDone}/${directTasks.length} 完了）</span>
              <span class="text-[10px] text-emerald-700">${isOpen ? '閉じる' : '一覧を見る'}</span>
            </button>
            ${isOpen ? `<div class="space-y-1.5">${directTasks.map(t => tkCompactTaskRow(t, edit)).join('')}</div>` : ''}
          </div>
        ` : (!subs.length ? '<p class="text-[10px] text-slate-400">小マイルストーン・紐づく課題はまだありません</p>' : '')}
      </div>`;
    }).join('') : '<p class="text-center text-xs text-slate-400 py-6">マイルストーンはまだありません（1曲最大3つの親目標＋配下の小目標で管理できます）</p>'}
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
  const { childrenByParent, effectiveParentById } = tkHierarchy(ms.song_id);
  const parentId = effectiveParentById.get(ms.id);
  const parentMs = parentId ? (db.milestones || []).find(x => x.id === parentId) : null;
  const subs = !parentMs ? (childrenByParent.get(ms.id) || []) : [];
  const subIdSet = new Set(subs.map(s => s.id));
  const songTasks = tkApprovedTasks().filter(t => t.song_id === ms.song_id);
  const directTasks = songTasks.filter(t => t.milestone_id === ms.id);
  const allTasks = subs.length ? songTasks.filter(t => t.milestone_id === ms.id || subIdSet.has(t.milestone_id)) : directTasks;
  const p = tkMsProgress(ms.id);
  const sortTasks = arr => [...arr].sort((a, b) => (a.status === 'done') - (b.status === 'done') || tkMeasureNum(a.measure_sort) - tkMeasureNum(b.measure_sort));

  return `<div class="space-y-3">
    <div class="flex items-center gap-2 flex-wrap">
      <button type="button" data-tk="msback" class="text-[11px] font-extrabold text-indigo-700">← マイルストーン一覧へ</button>
      ${parentMs ? `<span class="text-xs text-slate-300">/</span><button type="button" data-tk="msopen" data-id="${esc(parentMs.id)}" class="text-[11px] font-extrabold text-emerald-800 hover:underline">🚩 親目標：${esc(parentMs.title)}</button>` : ''}
    </div>
    <div class="bg-white rounded-3xl border border-slate-200 p-4 space-y-2 shadow-sm">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded-lg ${parentMs ? 'bg-indigo-50 text-indigo-800 border border-indigo-200' : 'bg-emerald-600 text-white'} text-[10px] font-extrabold">${parentMs ? '↳ 小マイルストーン' : '🚩 親マイルストーン'}</span>
            <span class="text-[11px] font-bold text-slate-600">📅 ${ms.due_date ? `${esc(formatShortDate(ms.due_date))}締切` : '期日未定'}</span>
          </div>
          <p class="text-sm font-extrabold text-slate-900 break-words">${esc(ms.title)}</p>
          ${ms.description ? `<p class="text-[11px] text-slate-600 whitespace-pre-wrap mt-1">${esc(ms.description)}</p>` : ''}
        </div>
        ${edit ? `<div class="flex flex-col gap-1 shrink-0 items-end">
          <button type="button" data-tk="mscomplete" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold ${ms.status === 'completed' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'}">${ms.status === 'completed' ? '未達成に戻す' : '✅ 達成にする'}</button>
          ${!parentMs ? `<button type="button" data-tk="msaddsub" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100">＋ 小目標を追加</button>` : ''}
          <button type="button" data-tk="msedit" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl text-[10px] font-extrabold bg-indigo-50 text-indigo-700 hover:bg-indigo-100">✏️ 編集・階層変更</button>
        </div>` : ''}
      </div>
      ${tkProgressBar(p)}
    </div>
    ${!parentMs && subs.length ? `
      <div class="bg-white rounded-3xl border border-emerald-200 p-3.5 space-y-2 shadow-sm">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-xs font-extrabold text-indigo-950">↳ 配下の小マイルストーン（${p.subDone}/${p.subTotal} 達成）</h4>
          ${edit ? `<button type="button" data-tk="msaddsub" data-id="${esc(ms.id)}" class="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">＋ 小目標を追加</button>` : ''}
        </div>
        <div class="space-y-1.5">
          ${subs.map(sub => tkSubMilestoneRowHtml(sub, songTasks, edit, sortTasks)).join('')}
        </div>
      </div>
    ` : ''}
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <span class="text-xs font-extrabold text-slate-700">${subs.length ? '配下を含む全課題' : '紐づく課題'}（${allTasks.length}件）</span>
      <div class="flex items-center gap-1.5">${tkSegBtn('sort', 'measure', TK.sort, '小節数順')}${tkSegBtn('sort', 'tag', TK.sort, '分野別')}</div>
    </div>
    <div id="tk-list" class="space-y-2">${tkListHtml(allTasks, false)}</div>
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
          ${pending.length ? `<button type="button" data-tk="approveall" class="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">✅ すべて承認 (${pending.length})</button>` : ''}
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
                <div class="flex items-center gap-2 pt-2 border-t border-slate-100 flex-wrap">
                  <button type="button" data-tk="approve" data-id="${esc(t.id)}" class="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">✅ 承認して公開</button>
                  <button type="button" data-tk="reject" data-id="${esc(t.id)}" class="ml-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">✕ 却下</button>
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
  let editing = false;
  const renderDetail = () => {
    const t = (db.tasks || []).find(x => x.id === taskId);
    if (!t) { closeModal(); return; }
    const isPending = t.review_status === 'pending_review';
    if (isPending && !isAdvisor()) { closeModal(); return; }

    const edit = tkCanEdit();
    const canModify = edit && (!isPending || isAdvisor());
    const canDone = tkCanToggleDone(t);
    const done = t.status === 'done';
    const song = (db.songs || []).find(s => s.id === t.song_id);
    const ms = t.milestone_id ? (db.milestones || []).find(m => m.id === t.milestone_id) : null;
    const srcIds = Array.isArray(t.source_post_ids) ? t.source_post_ids : [];
    const curTags = Array.isArray(t.tags) ? t.tags : [];
    const partOpts = tkPartOptions(t.part || '全体');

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
              ${!editing && t.part && t.part !== '全体' ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-800 text-[10px] font-extrabold">🎵 ${esc(t.part)}</span>` : ''}
              ${!editing && t.measure ? `<span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">${esc(t.measure)}小節</span>` : ''}
            </div>
            <h3 class="text-sm font-extrabold text-slate-900 leading-snug break-words">${editing ? '✏️ 課題を編集' : esc(t.title)}</h3>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${editing ? `
          <form id="tkd-edit-form" class="space-y-3">
            <div>
              <label for="tkd-edit-title" class="block text-[11px] font-extrabold text-slate-600 mb-1">タイトル <span class="text-rose-500">*</span></label>
              <input id="tkd-edit-title" type="text" required value="${esc(t.title || '')}"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus:border-indigo-500">
            </div>
            <div>
              <label for="tkd-edit-detail" class="block text-[11px] font-extrabold text-slate-600 mb-1">詳細メモ</label>
              <textarea id="tkd-edit-detail" rows="4"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs text-slate-800 leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus:border-indigo-500">${esc(t.detail || '')}</textarea>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label for="tkd-edit-measure" class="block text-[11px] font-extrabold text-slate-600 mb-1">小節（任意）</label>
                <input id="tkd-edit-measure" type="text" value="${esc(t.measure || '')}" placeholder="例: 12 / 12-16"
                  class="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus:border-indigo-500">
              </div>
              <div>
                <label for="tkd-edit-part" class="block text-[11px] font-extrabold text-slate-600 mb-1">パート</label>
                <select id="tkd-edit-part" class="w-full px-2.5 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900">
                  ${partOpts.map(p => `<option value="${esc(p)}" ${(t.part || '全体') === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div>
              <p class="text-[11px] font-extrabold text-slate-600 mb-1.5">分野タグ</p>
              <div class="flex items-center gap-1.5 flex-wrap">
                ${TK_TAGS.map(tag => {
                  const checked = curTags.includes(tag);
                  return `<label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-extrabold cursor-pointer select-none ${checked ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-600'}">
                    <input type="checkbox" name="tkd-edit-tag" value="${esc(tag)}" ${checked ? 'checked' : ''} class="accent-indigo-600">
                    <span>${esc(tag)}</span>
                  </label>`;
                }).join('')}
              </div>
            </div>
            <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" id="tkd-edit-cancel" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">キャンセル</button>
              <button type="submit" id="tkd-edit-save" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">💾 保存する</button>
            </div>
          </form>
        ` : `
          ${t.detail ? `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <p class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed break-words">${esc(t.detail)}</p>
            </div>
          ` : ''}

          ${curTags.length ? `
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[10px] font-extrabold text-slate-400">分野:</span>
              ${curTags.map(tkTagChip).join('')}
            </div>
          ` : ''}

          ${!isPending ? `
            <div class="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="text-[11px] font-extrabold text-emerald-950">🚩 マイルストーン</span>
                ${ms ? `
                  <button type="button" id="tkd-jump-ms" class="text-[11px] font-extrabold text-emerald-800 hover:underline">
                    ${esc(tkFormatMsBadgeLabel(ms))}${ms.due_date ? `（${esc(formatShortDate(ms.due_date))}）` : ''} ›
                  </button>
                ` : '<span class="text-[11px] font-bold text-slate-400">未割当</span>'}
              </div>
              ${edit ? `
                <div class="flex items-center gap-1.5 flex-wrap">
                  <select id="tkd-ms-sel" class="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                    <option value="">（未割当）</option>
                    ${tkBuildMilestoneOptionsHtml(t.song_id, t.milestone_id || '')}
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

          <div class="space-y-2 pt-2 border-t border-slate-200">
            ${isPending && isAdvisor() ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button type="button" id="tkd-approve" class="min-h-[44px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">✅ 承認して公開</button>
                <button type="button" id="tkd-edit-open" class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">✏️ 編集</button>
              </div>
              <div class="pt-2 border-t border-slate-100 flex justify-end">
                <button type="button" id="tkd-reject" class="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">✕ この候補を却下</button>
              </div>
            ` : `
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-2 flex-wrap">
                  ${canDone ? `
                    <button type="button" id="tkd-toggle-done" class="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-extrabold ${done ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">
                      ${done ? '↩️ 未完了に戻す' : '✅ 完了にする'}
                    </button>
                  ` : '<span class="text-[10px] font-bold text-slate-400">※担当パートの課題のみ完了チェック可</span>'}
                  ${canModify ? `
                    <button type="button" id="tkd-edit-open" class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">✏️ 編集</button>
                  ` : ''}
                </div>
                <button type="button" data-close-modal="1" class="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
              </div>
              ${canModify ? `
                <div class="pt-2 border-t border-slate-100 flex justify-end">
                  <button type="button" id="tkd-delete" class="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">🗑️ この課題を削除</button>
                </div>
              ` : ''}
            `}
          </div>
        `}
      </div>
    `, root => {
      if (editing) {
        root.querySelectorAll('input[name="tkd-edit-tag"]').forEach(chk => {
          chk.addEventListener('change', () => {
            const lbl = chk.closest('label');
            if (!lbl) return;
            lbl.className = `inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-extrabold cursor-pointer select-none ${chk.checked ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-600'}`;
          });
        });
        root.querySelector('#tkd-edit-cancel')?.addEventListener('click', () => {
          editing = false;
          renderDetail();
        });
        root.querySelector('#tkd-edit-form')?.addEventListener('submit', async e => {
          e.preventDefault();
          if (!canModify) return;
          const title = (root.querySelector('#tkd-edit-title')?.value || '').trim();
          if (!title) { showToast('タイトルを入力してください', 'error'); return; }
          const detail = (root.querySelector('#tkd-edit-detail')?.value || '').trim();
          const measure = (root.querySelector('#tkd-edit-measure')?.value || '').trim();
          const part = (root.querySelector('#tkd-edit-part')?.value || '全体').trim() || '全体';
          const tags = [...root.querySelectorAll('input[name="tkd-edit-tag"]:checked')].map(el => el.value);
          const saveBtn = root.querySelector('#tkd-edit-save');
          if (saveBtn) saveBtn.disabled = true;
          if (typeof markLocalWrite === 'function') markLocalWrite();
          const ok = await tkUpdateTask(t.id, {
            title,
            detail: detail || null,
            measure: measure || null,
            measure_sort: tkParseMeasureSort(measure),
            part,
            tags
          });
          if (ok) {
            editing = false;
            rebuildSongMilestones();
            tkRerender();
            renderDetail();
            showToast('✏️ 課題を更新しました', 'success');
          } else if (saveBtn) {
            saveBtn.disabled = false;
          }
        });
        return;
      }

      if (srcIds.length) {
        const listInit = root.querySelector('#tkd-src-list');
        if (listInit) listInit.dataset.taskId = String(t.id);
        tkEnsureMemos(srcIds).then(() => {
          const listEl = root.querySelector('#tkd-src-list');
          if (listEl && listEl.isConnected && listEl.dataset.taskId === String(t.id)) {
            listEl.innerHTML = tkSourceListItemsHtml(srcIds);
          }
        });
      }
      root.querySelector('#tkd-edit-open')?.addEventListener('click', () => {
        if (!canModify) return;
        editing = true;
        renderDetail();
      });
      root.querySelector('#tkd-delete')?.addEventListener('click', async e => {
        if (!canModify) return;
        const okDel = await openConfirmDialog({
          title: '課題の削除',
          message: `課題「${t.title || ''}」を削除しますか？\n（削除直後は画面上部から取り消せます）`,
          confirmLabel: '🗑️ 削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okDel) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        if (await tkDeleteTask(t.id)) {
          closeModal(true);
          tkRerender();
        } else {
          btn.disabled = false;
        }
      });
      root.querySelector('#tkd-jump-ms')?.addEventListener('click', () => {
        if (!ms) return;
        TK.songId = t.song_id;
        TK.view = 'milestones';
        TK.msId = ms.id;
        closeModal(true);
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
        closeModal(true);
        tkOpenMakeMilestoneModal();
      });
      root.querySelector('#tkd-toggle-done')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const res = await tkToggleTaskDone(t.id, !done);
        if (res) {
          closeModal(true);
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
          closeModal(true);
          showToast('✅ AI仕分け課題を承認して公開しました', 'success');
          tkRerender();
        } else {
          btn.disabled = false;
        }
      });
      root.querySelector('#tkd-reject')?.addEventListener('click', async e => {
        if (!isAdvisor() || !sb) return;
        const okRej = await openConfirmDialog({
          title: 'AI課題候補の却下',
          message: `課題候補「${t.title || ''}」を却下しますか？`,
          confirmLabel: '✕ 却下する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okRej) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        if (await tkRejectPendingTask(t.id)) {
          closeModal(true);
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
  if (!sb) return false;
  try {
    if (typeof toggleMusicalTaskStatusInSupabase === 'function') {
      const r = await toggleMusicalTaskStatusInSupabase(id, nextDone);
      if (!r.ok) {
        showToast(r.error || '課題の更新に失敗しました', 'error');
        return false;
      }
      return true;
    }
    return await tkUpdateTask(id, { status: nextDone ? 'done' : 'open' });
  } catch (err) {
    showToast(formatErrorJP(err), 'error');
    return false;
  }
}

async function tkRejectPendingTask(id) {
  if (!isAdvisor() || !sb) return false;
  const target = (db.tasks || []).find(x => x.id === id);
  if (!target) return false;
  const snapshot = JSON.parse(JSON.stringify(target));
  try {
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
      const delRes = await sb.from('tasks').delete().eq('id', id).select('id');
      if (delRes.error) {
        showToast(delRes.error.message, 'error');
        return false;
      }
      assertAffectedRows(delRes, 1, '課題が見つからないか、削除の権限がありません');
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
  } catch (err) {
    showToast(formatErrorJP(err), 'error');
    return false;
  }
}

async function tkDeleteTask(id) {
  if (!tkCanEdit() || !sb) return false;
  const target = (db.tasks || []).find(x => x.id === id);
  if (!target) return false;
  const snapshot = JSON.parse(JSON.stringify(target));
  try {
    if (typeof markLocalWrite === 'function') markLocalWrite();
    const delRes = await sb.from('tasks').delete().eq('id', id).select('id');
    if (delRes.error) {
      showToast(formatErrorJP(delRes.error), 'error');
      return false;
    }
    assertAffectedRows(delRes, 1, '課題が見つからないか、削除の権限がありません');
    db.tasks = (db.tasks || []).filter(x => x.id !== id);
    TK.selected.delete(id);
    rebuildSongMilestones();
    TK.lastUndo = {
      kind: 'task_delete',
      label: `「${String(snapshot.title || '').slice(0, 26)}」を削除しました`,
      task: snapshot
    };
    showToast('🗑️ 課題を削除しました（画面上部から取り消せます）', 'info');
    return true;
  } catch (err) {
    showToast(formatErrorJP(err), 'error');
    return false;
  }
}

async function tkPerformLastUndo() {
  const u = TK.lastUndo;
  if (!u || !sb) return false;
  if (typeof markLocalWrite === 'function') markLocalWrite();
  if (u.kind === 'task_delete' && u.task) {
    if (!tkCanEdit()) return false;
    const restoreRow = { ...u.task, updated_at: new Date().toISOString() };
    const { data, error } = await sb.from('tasks').insert(restoreRow).select('*').single();
    if (error) {
      showToast(`取り消しエラー：${formatErrorJP(error)}`, 'error');
      return false;
    }
    db.tasks = [...(db.tasks || []).filter(x => x.id !== (data || restoreRow).id), (data || restoreRow)];
    rebuildSongMilestones();
    TK.lastUndo = null;
    showToast('↩️ 課題の削除を取り消しました', 'success');
    return true;
  }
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
    const updRes = await sb.from('milestone_drafts').update({ status: 'pending', updated_at: stamp }).eq('song_id', u.draft.song_id).select('song_id');
    if (updRes.error) {
      showToast(`取り消しエラー：${updRes.error.message}`, 'error');
      return false;
    }
    assertAffectedRows(updRes, 1, 'マイルストーン提案が見つからないか、更新の権限がありません');
    const restoredDraft = { ...u.draft, status: 'pending', updated_at: stamp };
    db.milestoneDrafts = [...(db.milestoneDrafts || []).filter(d => d.song_id !== restoredDraft.song_id), restoredDraft];
    TK.lastUndo = null;
    showToast('↩️ マイルストーン提案の見送りを取り消しました', 'success');
    return true;
  }
  if (u.kind === 'ms_consolidate') {
    const stamp = new Date().toISOString();
    if (Array.isArray(u.archivedIds) && u.archivedIds.length) {
      const updRes = await sb.from('milestones').update({ status: 'active', updated_at: stamp }).in('id', u.archivedIds).select('id');
      if (updRes.error) { showToast(`取り消しエラー：${formatErrorJP(updRes.error)}`, 'error'); return false; }
      assertAffectedRows(updRes, 1, 'マイルストーンの復元に失敗しました');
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
      if ('parent_id' in kp) patch.parent_id = kp.parent_id || null;
      const kpRes = await sb.from('milestones').update(patch).eq('id', kp.id).select('id');
      if (!kpRes.error && Array.isArray(kpRes.data) && kpRes.data.length > 0) {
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
    if (Array.isArray(u.createdParentIds) && u.createdParentIds.length) {
      const delRes = await sb.from('milestones').delete().in('id', u.createdParentIds).select('id');
      assertAffectedRows(delRes, 0);
      db.milestones = (db.milestones || []).filter(m => !u.createdParentIds.includes(m.id));
    }
    rebuildSongMilestones();
    TK.lastUndo = null;
    showToast('↩️ マイルストーンの統合・階層整理を取り消しました', 'success');
    return true;
  }
  return false;
}

async function tkUpdateTask(id, patch) {
  if (!sb) return false;
  const t = (db.tasks || []).find(x => x.id === id);
  if (!t) return false;
  try {
    const full = { ...patch, updated_at: new Date().toISOString() };
    const updRes = await sb.from('tasks').update(full).eq('id', id).select('id');
    if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return false; }
    assertAffectedRows(updRes, 1, '課題が見つからないか、更新の権限がありません');
    Object.assign(t, full);
    return true;
  } catch (err) {
    showToast(formatErrorJP(err), 'error');
    return false;
  }
}

async function tkAssign(taskIds, milestoneId) {
  if (!sb || !Array.isArray(taskIds) || !taskIds.length) return false;
  try {
    const stamp = new Date().toISOString();
    const updRes = await sb.from('tasks').update({ milestone_id: milestoneId, updated_at: stamp }).in('id', taskIds).select('id');
    if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return false; }
    assertAffectedRows(updRes, 1, '課題の紐づけ更新に失敗しました');
    (db.tasks || []).forEach(t => { if (taskIds.includes(t.id)) { t.milestone_id = milestoneId; t.updated_at = stamp; } });
    return true;
  } catch (err) {
    showToast(formatErrorJP(err), 'error');
    return false;
  }
}

// ---- マイルストーン類似判定・最大3枠＋小マイルストーン階層統合 ----
// 1曲あたりの親マイルストーンは最大3枠（①発声・音程・響き ／ ②リズム・言葉・縦 ／ ③表現・全体仕上げ）を基本とする
const TK_MS_PILLARS = [
  {
    key: 'pitch_voice',
    label: '🎵 発声・音程・響き',
    defaultTitle: '発声・音程とハーモニーを揃える',
    tags: ['発声', '音程'],
    re: /音程|ピッチ|和音|和声|ハーモニー|ハモ|響き|発声|声色|音色|高音|低音|支え|共鳴|ユニゾン|オクターブ|音取|跳躍|転調|母音統一|アカペラ|調性/g
  },
  {
    key: 'rhythm_diction',
    label: '🥁 リズム・言葉・縦',
    defaultTitle: 'リズム・言葉と縦の線を揃える',
    tags: ['リズム', '言葉'],
    re: /リズム|テンポ|拍子|拍感|音価|縦の|縦を|縦線|入り|アタック|切り|リリース|休符|シンコペ|付点|連符|遅れ|走り|掛け合|アンサンブル|言葉|歌詞|子音|母音|発音|語頭|語尾|ディクション|滑舌|明瞭|ブレス|息継|息の|息づかい|フレーズ|アクセント|テキスト|レガート|スタッカート/g
  },
  {
    key: 'expression_overall',
    label: '✨ 表現・全体仕上げ',
    defaultTitle: '強弱バランスと曲全体の表現を仕上げる',
    tags: ['表現', 'その他'],
    re: /表現|強弱|ダイナミクス|クレッシェンド|デクレッシェンド|バランス|クライマックス|盛り上|表情|歌い込|歌い回|全体|通し|暗譜|仕上げ|完成|構成|情景|世界観/g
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

function tkMeasureRangesCompatible(ra, rb, maxGap = 10) {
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
  let best = TK_MS_PILLARS[2];
  let bestScore = -1;
  for (const p of TK_MS_PILLARS) {
    const sc = scores.get(p.key) || 0;
    if (sc > bestScore) {
      bestScore = sc;
      best = p;
    }
  }
  return bestScore > 0 ? best : TK_MS_PILLARS[2];
}

function tkNormTitle(s, songTitle = '') {
  const base = tkStripSongAndNoiseNums(s, songTitle)
    .toLowerCase()
    .replace(/\d+\s*(?:[~〜ー\-]\s*\d+\s*)?(?:小節(?:目|付近|周辺|前後)?)/g, '')
    .replace(/(?:m|mm|bar|bars)\.?\s*\d+(?:\s*[~〜ー\-]\s*\d+)?/gi, '')
    .replace(/[\s\u3000、。・,.!！?？「」『』()（）\[\]【】~〜ー\-_:：\/／]/g, '');
  const stripped = base
    .replace(/^(全体|曲全体|全パート|各パート|冒頭|序盤|中盤|終盤)(の|で)?/, '')
    .replace(/(の)?(重点|集中)?(目標|課題|仕上げ|チェック項目|チェック|確認|改善|強化|安定|統一|徹底|向上|精度|練習|調整)?(を|の)?(揃える|整える|仕上げる|高める|深める|意識する|安定させる|統一する|合わせる)?$/, '');
  return stripped || base;
}

function tkBigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function tkDiceSimilarity(x, y) {
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;
  const bx = tkBigrams(x), by = tkBigrams(y);
  if (!bx.size || !by.size) return 0;
  let inter = 0;
  bx.forEach(g => { if (by.has(g)) inter++; });
  return (2 * inter) / (bx.size + by.size);
}

function tkTitleSimilar(a, b, songTitle = '') {
  const ra = tkExtractMeasureRange(a, songTitle);
  const rb = tkExtractMeasureRange(b, songTitle);
  const pa = tkDetectTextPillar(a, songTitle);
  const pb = tkDetectTextPillar(b, songTitle);
  const x = tkNormTitle(a, songTitle), y = tkNormTitle(b, songTitle);
  const sim = tkDiceSimilarity(x, y);

  // 両方に小節番号がある場合：区間が離れていれば別箇所の小目標なので統合しない
  if (ra && rb) {
    if (!tkMeasureRangesCompatible(ra, rb, 10)) return false;
    if ((!pa && !pb) || pa === pb) return true;
    return sim >= 0.55;
  }

  // 片方のみ小節番号がある場合：テーマ文言自体がほぼ同一（「サビ高音ピッチ」と「32〜40小節 サビ高音ピッチ」等）なら類似とみなす
  if (Boolean(ra) !== Boolean(rb)) {
    if (!x || !y) return false;
    if (x === y) return true;
    if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
    return sim >= 0.68;
  }

  // 両方とも小節限定のない全般目標：同じ3大分野なら同一テーマ目標とみなす
  if (pa && pb && pa === pb) return true;
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x))) return true;
  return sim >= (pa && pb && pa !== pb ? 0.65 : 0.42);
}

function tkSongTitleOf(songId) { return ((db.songs || []).find(s => s.id === songId) || {}).title || ''; }

/**
 * 新規マイルストーン（手動・AI提案）の配置先を判定し、親マイルストーンが1曲最大3枠を超えないよう制御する
 * @returns {{ mode: 'merge'|'sub'|'root', target?: object, parent?: object }}
 */
function tkResolveMilestonePlacement(songId, title, taskIds = [], preferredParentId = '') {
  const st = tkSongTitleOf(songId);
  const { list, parents } = tkHierarchy(songId);
  const activeAll = list.filter(m => m.status === 'active');
  const activeParents = parents.filter(m => m.status === 'active');

  if (preferredParentId) {
    const pObj = activeParents.find(p => p.id === preferredParentId);
    const dupUnderParent = activeAll.find(m => m.id !== preferredParentId && tkTitleSimilar(m.title, title, st));
    if (dupUnderParent) return { mode: 'merge', target: dupUnderParent };
    if (pObj) return { mode: 'sub', parent: pObj };
  }

  const directDup = activeAll.find(m => tkTitleSimilar(m.title, title, st));
  if (directDup) return { mode: 'merge', target: directDup };

  const tasksById = new Map(tkApprovedTasks().map(t => [t.id, t]));
  const propTasks = (taskIds || []).map(id => tasksById.get(id)).filter(Boolean);
  const propPillar = tkClassifyMilestonePillar({ title }, propTasks, st);
  const samePillarParent = activeParents.find(p => {
    const pTasks = tkApprovedTasks().filter(t => t.milestone_id === p.id);
    return tkClassifyMilestonePillar(p, pTasks, st).key === propPillar.key;
  });

  const hasNarrowRange = Boolean(tkExtractMeasureRange(title, st));
  if (samePillarParent && (hasNarrowRange || activeParents.length >= TK_MAX_PARENTS)) {
    return { mode: 'sub', parent: samePillarParent };
  }
  if (activeParents.length >= TK_MAX_PARENTS) {
    const fallbackParent = samePillarParent || activeParents[activeParents.length - 1];
    return { mode: 'sub', parent: fallbackParent };
  }
  return { mode: 'root', parent: null };
}

function tkPickGroupKeeper(members, tasksByMs) {
  return [...members].sort((a, b) => {
    const aIsRoot = !a.parent_id ? 1 : 0;
    const bIsRoot = !b.parent_id ? 1 : 0;
    const ca = (tasksByMs.get(a.id) || []).length;
    const cb = (tasksByMs.get(b.id) || []).length;
    if (cb !== ca) return cb - ca;
    if (bIsRoot !== aIsRoot) return bIsRoot - aIsRoot;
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

function tkClusterSimilarUnits(list, st, songId, tasksByMs, effectiveParentById, activeChildCountByParent) {
  const used = new Set();
  const units = [];
  const canPair = (a, b) => {
    const aHasKids = (activeChildCountByParent.get(a.id) || 0) > 0;
    const bHasKids = (activeChildCountByParent.get(b.id) || 0) > 0;
    if (aHasKids && effectiveParentById.get(b.id) === a.id) return false;
    if (bHasKids && effectiveParentById.get(a.id) === b.id) return false;
    return tkTitleSimilar(a.title, b.title, st);
  };

  list.forEach(m => {
    if (used.has(m.id)) return;
    const g = [m];
    used.add(m.id);
    let added = true;
    while (added) {
      added = false;
      list.forEach(o => {
        if (!used.has(o.id) && g.some(x => canPair(x, o))) {
          g.push(o);
          used.add(o.id);
          added = true;
        }
      });
    }
    const keeper = tkPickGroupKeeper(g, tasksByMs);
    const ranges = g.map(x => tkExtractMeasureRange(x.title, st)).filter(Boolean);
    let proposedTitle = keeper.title;
    if (g.length >= 2 && ranges.length >= 2) {
      const minM = Math.min(...ranges.map(r => r.min));
      const maxM = Math.max(...ranges.map(r => r.max));
      const pKey = tkDetectTextPillar(keeper.title, st);
      const pLabel = TK_MS_PILLARS.find(p => p.key === pKey);
      const rangeText = minM === maxM ? `${minM}小節付近` : `${minM}〜${maxM}小節`;
      proposedTitle = pLabel && pKey !== 'expression_overall'
        ? `${rangeText}（${pLabel.tags.join('・')}）の仕上げ`
        : `${rangeText}の集中仕上げ`;
    }
    units.push({
      keeper,
      members: g,
      proposedTitle,
      proposedDue: tkPickEarliestDue(g, songId),
      taskCount: g.reduce((s, x) => s + (tasksByMs.get(x.id) || []).length, 0),
      hasRange: Boolean(tkExtractMeasureRange(proposedTitle, st))
    });
  });
  return units;
}

/**
 * 曲単位のマイルストーン統合・階層整理プランを生成（親は最大3枠！）
 * @param {string} songId
 * @param {'pillar'|'section'|'similar'} mode
 * @param {'hierarchy'|'flat'} structure - 'hierarchy': 親最大3枠＋小MS収納（推奨） / 'flat': 親最大3枠へフラット統合
 */
function tkBuildSongConsolidationPlan(songId, mode = 'pillar', structure = 'hierarchy') {
  const st = tkSongTitleOf(songId);
  const { list: nonArchived, parents: curParents, childrenByParent, effectiveParentById } = tkHierarchy(songId);
  const active = nonArchived
    .filter(m => m.status === 'active')
    .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const curActiveParents = curParents.filter(m => m.status === 'active');

  if (!active.length) {
    return {
      songId, songTitle: st, structure,
      beforeParentCount: 0, afterParentCount: 0,
      beforeTotalCount: 0, afterSubCount: 0,
      mergedDupCount: 0, reparentedCount: 0, actionCount: 0,
      groups: [], emptyOnly: []
    };
  }

  const activeChildCountByParent = new Map();
  childrenByParent.forEach((chs, pid) => {
    activeChildCountByParent.set(pid, chs.filter(c => c.status === 'active').length);
  });

  const songTasks = tkApprovedTasks().filter(t => t.song_id === songId);
  const tasksByMs = new Map();
  active.forEach(m => tasksByMs.set(m.id, []));
  songTasks.forEach(t => { if (t.milestone_id && tasksByMs.has(t.milestone_id)) tasksByMs.get(t.milestone_id).push(t); });

  const isEmptyMs = m =>
    (tasksByMs.get(m.id) || []).length === 0 &&
    (!Array.isArray(m.linked_issues) || m.linked_issues.length === 0) &&
    (activeChildCountByParent.get(m.id) || 0) === 0;
  const hasNonEmpty = active.some(m => !isEmptyMs(m));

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
  let afterParentCount = 0;
  let afterSubCount = 0;
  let mergedDupCount = 0;
  let reparentedCount = 0;

  if (mode === 'similar') {
    const units = tkClusterSimilarUnits(pool, st, songId, tasksByMs, effectiveParentById, activeChildCountByParent);
    units.forEach(u => {
      const pid = effectiveParentById.get(u.keeper.id) || null;
      if (pid) afterSubCount++; else afterParentCount++;
      if (u.members.length < 2) return;
      mergedDupCount += (u.members.length - 1);
      groups.push({
        kind: 'flat_merge',
        key: `${songId}__sim__${u.keeper.id}`,
        songId,
        songTitle: st,
        badge: '🔍 類似・重複目標の統合',
        keeper: u.keeper,
        members: u.members,
        targetParentId: pid,
        proposedTitle: u.proposedTitle,
        proposedDue: u.proposedDue,
        taskCount: u.taskCount,
        childUnits: [],
        createNewParent: false,
        dupMergeCount: u.members.length - 1,
        newSubCount: 0
      });
    });
  } else {
    // 'pillar'（分野3枠）または 'section'（区間3枠）：どちらも親は最大3枠
    let bucketDefs;
    const classifyOne = m => {
      if (mode === 'pillar') {
        return tkClassifyMilestonePillar(m, tasksByMs.get(m.id) || [], st).key;
      }
      const r = tkExtractMeasureRange(m.title, st);
      const mTasks = (tasksByMs.get(m.id) || []).filter(t => tkMeasureNum(t.measure_sort) < TK_NONE);
      let center = null;
      if (r) center = (r.min + r.max) / 2;
      else if (mTasks.length) {
        const sorted = mTasks.map(t => tkMeasureNum(t.measure_sort)).sort((a, b) => a - b);
        center = sorted[Math.floor(sorted.length / 2)];
      }
      return center == null ? 'late_overall' : (center <= bucketDefs[0].maxM ? 'early' : (center <= bucketDefs[1].maxM ? 'mid' : 'late_overall'));
    };

    if (mode === 'pillar') {
      bucketDefs = TK_MS_PILLARS.map(p => ({ key: p.key, label: p.label, defaultTitle: p.defaultTitle }));
    } else {
      let maxMeasure = 48;
      songTasks.forEach(t => { const mn = tkMeasureNum(t.measure_sort); if (mn < TK_NONE) maxMeasure = Math.max(maxMeasure, mn); });
      pool.forEach(m => { const r = tkExtractMeasureRange(m.title, st); if (r) maxMeasure = Math.max(maxMeasure, r.max); });
      const t1 = Math.max(12, Math.round(maxMeasure / 3));
      const t2 = Math.max(t1 + 12, Math.round((maxMeasure * 2) / 3));
      bucketDefs = [
        { key: 'early', maxM: t1, label: `📐 ① 序盤（1〜${t1}小節）`, defaultTitle: `序盤（1〜${t1}小節）の集中仕上げ` },
        { key: 'mid', maxM: t2, label: `📐 ② 中盤（${t1 + 1}〜${t2}小節）`, defaultTitle: `中盤（${t1 + 1}〜${t2}小節）の集中仕上げ` },
        { key: 'late_overall', maxM: 9999, label: `📐 ③ 終盤・全体通し（${t2 + 1}小節〜）`, defaultTitle: `終盤（${t2 + 1}小節〜）と曲全体の通し仕上げ` }
      ];
    }

    const buckets = new Map(bucketDefs.map(d => [d.key, { def: d, list: [] }]));
    const parentBucketById = new Map();
    const poolIdSet = new Set(pool.map(m => m.id));

    // まず親（トップレベル）を3枠へ分類し、既に親に紐づいている小MSは親と同じ枠を維持して意図しない移動を防ぐ
    pool.filter(m => !effectiveParentById.get(m.id)).forEach(m => {
      const bKey = classifyOne(m);
      parentBucketById.set(m.id, bKey);
      buckets.get(bKey).list.push(m);
    });
    pool.filter(m => Boolean(effectiveParentById.get(m.id))).forEach(m => {
      const pid = effectiveParentById.get(m.id);
      const bKey = (pid && poolIdSet.has(pid) && parentBucketById.has(pid)) ? parentBucketById.get(pid) : classifyOne(m);
      buckets.get(bKey).list.push(m);
    });

    for (const { def, list } of buckets.values()) {
      if (!list.length) continue;
      afterParentCount++;

      if (structure === 'flat') {
        if (list.length < 2 && !list[0].parent_id) continue;
        const keeper = tkPickGroupKeeper(list, tasksByMs);
        const uniqNorm = new Set(list.map(m => tkNormTitle(m.title, st)));
        const keeperHasNarrowBar = Boolean(tkExtractMeasureRange(keeper.title, st));
        const proposedTitle = (list.length === 1 || (uniqNorm.size === 1 && !keeperHasNarrowBar)) ? keeper.title : def.defaultTitle;
        mergedDupCount += Math.max(0, list.length - 1);
        if (list.length === 1 && list[0].parent_id) reparentedCount++;
        groups.push({
          kind: 'flat_merge',
          key: `${songId}__flat__${def.key}`,
          songId,
          songTitle: st,
          badge: def.label,
          keeper,
          members: list,
          targetParentId: null,
          proposedTitle,
          proposedDue: tkPickEarliestDue(list, songId),
          taskCount: list.reduce((s, m) => s + (tasksByMs.get(m.id) || []).length, 0),
          childUnits: [],
          createNewParent: false,
          dupMergeCount: Math.max(0, list.length - 1),
          newSubCount: 0
        });
      } else {
        // structure === 'hierarchy': 類似を統合した上で、個別目標を親（最大3枠）配下の小マイルストーンへ収納
        const units = tkClusterSimilarUnits(list, st, songId, tasksByMs, effectiveParentById, activeChildCountByParent);
        if (units.length === 1) {
          const u = units[0];
          const needsDupMerge = u.members.length >= 2;
          const needsPromote = Boolean(u.keeper.parent_id);
          if (!needsDupMerge && !needsPromote) continue;
          if (needsDupMerge) mergedDupCount += (u.members.length - 1);
          if (needsPromote) reparentedCount++;
          groups.push({
            kind: 'single_parent',
            key: `${songId}__hier1__${def.key}`,
            songId,
            songTitle: st,
            badge: def.label,
            keeper: u.keeper,
            members: u.members,
            parentUnit: u,
            childUnits: [],
            targetParentId: null,
            proposedTitle: u.proposedTitle,
            proposedDue: u.proposedDue,
            taskCount: u.taskCount,
            createNewParent: false,
            dupMergeCount: u.members.length - 1,
            newSubCount: 0
          });
        } else {
          // 2件以上の個別目標がある枠：大枠親（既存または新設）の下に小MSとして束ねる
          const broadRoot = units.find(u => !effectiveParentById.get(u.keeper.id) && !u.hasRange);
          const broadAny = broadRoot || units.find(u => !u.hasRange) || null;

          if (broadAny) {
            const childUnits = units.filter(u => u !== broadAny);
            afterSubCount += childUnits.length;
            const dupCnt = (broadAny.members.length - 1) + childUnits.reduce((s, cu) => s + (cu.members.length - 1), 0);
            const newSubs = childUnits.filter(cu => cu.keeper.parent_id !== broadAny.keeper.id).length;
            const parentNeedsPromote = Boolean(broadAny.keeper.parent_id);
            if (dupCnt === 0 && newSubs === 0 && !parentNeedsPromote) continue;

            mergedDupCount += dupCnt;
            reparentedCount += newSubs + (parentNeedsPromote ? 1 : 0);
            groups.push({
              kind: 'hierarchy_existing_parent',
              key: `${songId}__hierp__${def.key}`,
              songId,
              songTitle: st,
              badge: def.label,
              keeper: broadAny.keeper,
              members: broadAny.members,
              parentUnit: broadAny,
              childUnits,
              targetParentId: null,
              proposedTitle: broadAny.members.length >= 2 ? def.defaultTitle : broadAny.proposedTitle,
              proposedDue: tkPickEarliestDue(list, songId),
              taskCount: units.reduce((s, u) => s + u.taskCount, 0),
              createNewParent: false,
              dupMergeCount: dupCnt,
              newSubCount: newSubs
            });
          } else {
            // すべて小節指定付きの個別目標 → 大枠の親MSを1つ作り、全件をその下の小MSとして収納
            afterSubCount += units.length;
            const dupCnt = units.reduce((s, cu) => s + (cu.members.length - 1), 0);
            mergedDupCount += dupCnt;
            reparentedCount += units.length;
            groups.push({
              kind: 'hierarchy_new_parent',
              key: `${songId}__hiern__${def.key}`,
              songId,
              songTitle: st,
              badge: def.label,
              keeper: null,
              members: [],
              parentUnit: null,
              childUnits: units,
              targetParentId: null,
              proposedTitle: def.defaultTitle,
              proposedDue: tkPickEarliestDue(list, songId),
              taskCount: units.reduce((s, u) => s + u.taskCount, 0),
              createNewParent: true,
              dupMergeCount: dupCnt,
              newSubCount: units.length
            });
          }
        }
      }
    }
  }

  const parentReduction = Math.max(0, curActiveParents.length - afterParentCount);
  const actionCount = mergedDupCount + reparentedCount + emptyOnly.length + parentReduction;
  return {
    songId,
    songTitle: st,
    structure,
    beforeParentCount: curActiveParents.length,
    afterParentCount,
    beforeTotalCount: active.length,
    afterSubCount,
    mergedDupCount,
    reparentedCount,
    actionCount: (groups.length || emptyOnly.length) ? Math.max(1, mergedDupCount + reparentedCount + emptyOnly.length) : 0,
    groups,
    emptyOnly
  };
}

function tkSongReducibleCount(songId, mode = 'pillar', structure = 'hierarchy') {
  const plan = tkBuildSongConsolidationPlan(songId, mode, structure);
  return plan.actionCount;
}

/**
 * 複数の統合・階層化グループ＋空MSアーカイブを一括適用（直前Undoスナップショット保存つき）
 */
async function tkExecuteMilestoneConsolidation(operations, emptyArchiveIds = []) {
  if (!sb || !tkCanEdit()) return { ok: false, merged: 0, reparented: 0, createdParents: 0 };
  const stamp = new Date().toISOString();
  const snapshotMap = new Map();
  const createdParentIds = [];
  const allArchivedIds = [];
  const movedTasks = [];
  let merged = 0;
  let reparented = 0;

  const recordSnapshot = ms => {
    if (!ms || snapshotMap.has(ms.id)) return;
    snapshotMap.set(ms.id, {
      id: ms.id,
      title: ms.title,
      due_date: ms.due_date || null,
      description: ms.description || null,
      parent_id: ms.parent_id || null,
      linked_issues: Array.isArray(ms.linked_issues) ? JSON.parse(JSON.stringify(ms.linked_issues)) : []
    });
  };

  const applyUnitMergeAndParent = async (unit, overrideTitle, overrideDue, nextParentId, includeParentCol) => {
    const members = (unit.members || []).filter(Boolean);
    if (!members.length) return null;
    const keeper = unit.keeper || members[0];
    const dupIds = members.filter(m => m.id !== keeper.id).map(m => m.id);
    recordSnapshot(keeper);

    if (dupIds.length) {
      const moveTargets = (db.tasks || []).filter(t => dupIds.includes(t.milestone_id));
      if (moveTargets.length) {
        const prevPairs = moveTargets.map(t => ({ id: t.id, milestone_id: t.milestone_id }));
        if (!(await tkAssign(moveTargets.map(t => t.id), keeper.id))) return { error: true };
        movedTasks.push(...prevPairs);
      }
    }

    const keeperPatch = {
      title: String(overrideTitle || unit.proposedTitle || keeper.title).trim() || keeper.title,
      due_date: overrideDue ? String(overrideDue).slice(0, 10) : (keeper.due_date || null),
      description: members.length >= 2 ? tkMergeDescriptions(members, keeper) : (keeper.description || null),
      linked_issues: members.length >= 2 ? tkMergeLinkedIssues(members) : (Array.isArray(keeper.linked_issues) ? keeper.linked_issues : []),
      updated_at: stamp
    };
    const prevParentId = keeper.parent_id || null;
    if (includeParentCol || prevParentId !== (nextParentId || null)) {
      keeperPatch.parent_id = nextParentId || null;
    }

    const kRes = await sb.from('milestones').update(keeperPatch).eq('id', keeper.id).select('id');
    if (kRes.error) {
      showToast(formatErrorJP(kRes.error), 'error');
      return { error: kRes.error };
    }
    assertAffectedRows(kRes, 1, '統合先マイルストーンが見つからないか、更新権限がありません');
    Object.assign(keeper, keeperPatch);
    if (prevParentId !== (nextParentId || null)) reparented++;

    if (dupIds.length) {
      // アーカイブされる重複MSが子を持っていた場合は統合先へ引き継ぐ
      const orphanKids = (db.milestones || []).filter(m => m.status !== 'archived' && dupIds.includes(m.parent_id) && !dupIds.includes(m.id));
      for (const ok of orphanKids) {
        recordSnapshot(ok);
        const targetPid = nextParentId || keeper.id;
        const okRes = await sb.from('milestones').update({ parent_id: targetPid, updated_at: stamp }).eq('id', ok.id).select('id');
        if (!okRes.error && Array.isArray(okRes.data) && okRes.data.length > 0) ok.parent_id = targetPid;
      }
      const aRes = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', dupIds).select('id');
      if (aRes.error) { showToast(formatErrorJP(aRes.error), 'error'); return { error: aRes.error }; }
      assertAffectedRows(aRes, 1, '重複マイルストーンのアーカイブに失敗しました');
      (db.milestones || []).forEach(m => { if (dupIds.includes(m.id)) { m.status = 'archived'; m.updated_at = stamp; } });
      allArchivedIds.push(...dupIds);
      merged += dupIds.length;
    }
    return { keeper };
  };

  if (typeof markLocalWrite === 'function') markLocalWrite();

  for (const op of operations) {
    if (op.createNewParent && Array.isArray(op.childUnits) && op.childUnits.length) {
      const parentTitle = String(op.title || op.proposedTitle || '').trim();
      if (!parentTitle) continue;
      const parentDue = op.dueDate ? String(op.dueDate).slice(0, 10) : (op.proposedDue || null);
      const createdParent = await tkCreateMilestone(op.songId, parentTitle, parentDue, null, null);
      if (!createdParent) break;
      createdParentIds.push(createdParent.id);

      let failedChild = false;
      for (const cu of op.childUnits) {
        const res = await applyUnitMergeAndParent(cu, cu.proposedTitle, cu.proposedDue, createdParent.id, true);
        if (res?.error) {
          failedChild = true;
          break;
        }
      }
      if (failedChild) {
        // parent_id 未マイグレーション等で失敗した場合は新設した空親MSをロールバック削除して中断
        const delRes = await sb.from('milestones').delete().eq('id', createdParent.id).select('id');
        assertAffectedRows(delRes, 0);
        db.milestones = (db.milestones || []).filter(m => m.id !== createdParent.id);
        createdParentIds.pop();
        break;
      }
      continue;
    }

    if (Array.isArray(op.childUnits) && op.childUnits.length && op.parentUnit) {
      const pRes = await applyUnitMergeAndParent(op.parentUnit, op.title, op.dueDate, null, Boolean(op.parentUnit.keeper?.parent_id));
      if (!pRes || pRes.error) break;
      let failedChild = false;
      for (const cu of op.childUnits) {
        const cRes = await applyUnitMergeAndParent(cu, cu.proposedTitle, cu.proposedDue, pRes.keeper.id, true);
        if (cRes?.error) { failedChild = true; break; }
      }
      if (failedChild) break;
      continue;
    }

    // flat_merge / single_parent / manual merge or reparent
    const unit = op.parentUnit || { keeper: op.keeper, members: op.members || [], proposedTitle: op.title };
    const targetPid = 'targetParentId' in op ? (op.targetParentId || null) : null;
    const res = await applyUnitMergeAndParent(unit, op.title, op.dueDate, targetPid, 'targetParentId' in op && Boolean(targetPid));
    if (res?.error) break;
  }

  const cleanEmptyIds = (emptyArchiveIds || []).filter(id => id && !allArchivedIds.includes(id));
  if (cleanEmptyIds.length) {
    const eRes = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', cleanEmptyIds).select('id');
    if (!eRes.error && Array.isArray(eRes.data) && eRes.data.length > 0) {
      const doneSet = new Set(eRes.data.map(r => r.id));
      (db.milestones || []).forEach(m => { if (doneSet.has(m.id)) { m.status = 'archived'; m.updated_at = stamp; } });
      allArchivedIds.push(...doneSet);
      merged += doneSet.size;
    } else if (eRes.error) {
      showToast(formatErrorJP(eRes.error), 'error');
    }
  }

  const totalChanged = merged + reparented + createdParentIds.length;
  if (totalChanged > 0) {
    const parts = [];
    if (merged > 0) parts.push(`統合${merged}件`);
    if (reparented > 0) parts.push(`小目標収納${reparented}件`);
    TK.lastUndo = {
      kind: 'ms_consolidate',
      label: `マイルストーンを整理しました（${parts.join('・') || '階層更新'}）`,
      keeperSnapshots: [...snapshotMap.values()],
      createdParentIds,
      archivedIds: allArchivedIds,
      movedTasks
    };
    rebuildSongMilestones();
  }
  return { ok: totalChanged > 0, merged, reparented, createdParents: createdParentIds.length };
}

/**
 * マイルストーン統合・整理モーダル（親最大3枠＋小マイルストーン階層化 ／ フラット3枠統合 ／ 類似のみ ／ 手動統合・親子移動）
 */
function openMilestoneConsolidateModal(initialSongId = '', onDone = null) {
  if (!sb || !tkCanEdit()) return;
  const fallbackSong = tkCurrentSong();
  const baseSongId = initialSongId || fallbackSong?.id || '';
  const state = {
    scope: baseSongId ? 'single' : 'all',   // 'single' | 'all'
    songId: baseSongId,
    structure: 'hierarchy',                 // 'hierarchy' (親最大3枠＋小MS・推奨) | 'flat' (小MSなし親最大3枠)
    mode: 'pillar',                         // 'pillar' (分野3枠) | 'section' (区間3枠) | 'similar' | 'manual'
    manualAction: 'merge',                  // 'merge' | 'sub'
    manualParentId: '',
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
    const curHier = curSong ? tkHierarchy(curSong.id) : { list: [], parents: [], effectiveParentById: new Map() };
    const curActiveMs = curHier.list.filter(m => m.status === 'active');
    const curActiveParents = curHier.parents.filter(m => m.status === 'active');

    const effStruct = state.mode === 'similar' ? 'flat' : state.structure;
    const plans = state.mode === 'manual'
      ? []
      : targetSongs.map(s => tkBuildSongConsolidationPlan(s.id, state.mode, effStruct));
    const allGroups = plans.flatMap(p => p.groups);
    const allEmpty = plans.flatMap(p => p.emptyOnly);
    const totalParentsBefore = plans.reduce((s, p) => s + p.beforeParentCount, 0);
    const totalParentsAfter = plans.reduce((s, p) => s + p.afterParentCount, 0);
    const totalSubsAfter = plans.reduce((s, p) => s + p.afterSubCount, 0);
    const totalDupsMerged = plans.reduce((s, p) => s + p.mergedDupCount, 0);
    const allSongsActions = activeSongs.reduce(
      (s, sg) => s + tkSongReducibleCount(sg.id, state.mode === 'manual' ? 'pillar' : state.mode, effStruct),
      0
    );

    const modeTabBtn = (val, label) => `
      <button type="button" data-msc-mode="${val}"
        class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${state.mode === val ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'}">
        ${label}
      </button>`;

    openModal(`
      <div class="space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">🧹 マイルストーンの統合・3枠階層整理</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">1曲の親マイルストーンを<strong>最大3枠</strong>に抑え、似た目標は統合し、個別箇所の目標は親の下の<strong>小マイルストーン（↳）</strong>へすっきり収納します</p>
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
              🔥 現役${activeSongs.length}曲をまとめて整理${allSongsActions ? ` (${allSongsActions}件)` : ''}
            </button>
          </div>
        ` : ''}

        <div class="flex items-center gap-1.5 flex-wrap">
          ${modeTabBtn('pillar', '🎵 分野3枠（推奨）')}
          ${modeTabBtn('section', '📐 区間3枠（序盤/中盤/終盤）')}
          ${modeTabBtn('similar', '🔍 類似・重複のみ')}
          ${curSong ? modeTabBtn('manual', '✋ 手動で統合・小目標化') : ''}
        </div>

        ${(state.mode === 'pillar' || state.mode === 'section') ? `
          <div class="grid grid-cols-2 gap-1.5 bg-emerald-50/70 p-1 rounded-2xl border border-emerald-200">
            <button type="button" data-msc-struct="hierarchy"
              class="py-1.5 px-2 rounded-xl text-[11px] font-extrabold transition ${state.structure === 'hierarchy' ? 'bg-emerald-600 text-white shadow-sm' : 'text-emerald-900 hover:bg-white/70'}">
              ↳ 親最大3枠 ＋ 小マイルストーン収納（推奨）
            </button>
            <button type="button" data-msc-struct="flat"
              class="py-1.5 px-2 rounded-xl text-[11px] font-extrabold transition ${state.structure === 'flat' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 hover:bg-white/70'}">
              🚩 小目標を作らず最大3枠へ直接統合
            </button>
          </div>
        ` : ''}

        ${state.mode === 'manual' ? (() => {
          const tasksByMs = new Map();
          tkApprovedTasks().filter(t => t.song_id === curSong?.id).forEach(t => {
            if (!t.milestone_id) return;
            tasksByMs.set(t.milestone_id, (tasksByMs.get(t.milestone_id) || 0) + 1);
          });
          const pickedList = curActiveMs.filter(m => state.manualIds.has(m.id));
          const candidateParents = curActiveParents.filter(p => !state.manualIds.has(p.id));
          if (state.manualParentId && !candidateParents.some(p => p.id === state.manualParentId)) {
            state.manualParentId = candidateParents[0]?.id || '';
          }
          if (!state.manualParentId && candidateParents[0]) state.manualParentId = candidateParents[0].id;
          const defTitle = state.manualTitle || (pickedList[0]?.title || '');
          const defDue = state.manualDue || tkPickEarliestDue(pickedList.length ? pickedList : curActiveMs.slice(0, 1), curSong?.id || '');
          const canApply = state.manualAction === 'sub'
            ? (pickedList.length >= 1 && Boolean(state.manualParentId))
            : (pickedList.length >= 2);

          return `
            <div class="space-y-2.5">
              <div class="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button type="button" data-msc-manact="merge" class="flex-1 py-1.5 rounded-lg text-[11px] font-extrabold ${state.manualAction === 'merge' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}">🧹 選んだ2件以上を1つに統合</button>
                <button type="button" data-msc-manact="sub" class="flex-1 py-1.5 rounded-lg text-[11px] font-extrabold ${state.manualAction === 'sub' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">↳ 選んだ目標を親の小目標にする</button>
              </div>
              ${curActiveMs.length >= 2 ? `
                <div class="space-y-1.5 sm:max-h-60 sm:overflow-y-auto overscroll-contain p-1">
                  ${curActiveMs.map(m => {
                    const cnt = tasksByMs.get(m.id) || 0;
                    const pid = curHier.effectiveParentById.get(m.id);
                    const pTitle = pid ? ((db.milestones || []).find(x => x.id === pid)?.title || '') : '';
                    const on = state.manualIds.has(m.id);
                    return `
                      <label class="flex items-start gap-2 p-2.5 rounded-2xl border cursor-pointer ${on ? 'bg-emerald-50/60 border-emerald-300' : 'bg-white border-slate-200'}">
                        <input type="checkbox" data-msc-man="${esc(m.id)}" class="mt-0.5 w-4 h-4 shrink-0" ${on ? 'checked' : ''}>
                        <div class="min-w-0 flex-1">
                          <p class="text-xs font-extrabold text-slate-900 break-words">${pid ? '<span class="text-indigo-700 mr-1">↳</span>' : '<span class="text-emerald-700 mr-1">🚩</span>'}${esc(m.title)}</p>
                          <p class="text-[10px] font-bold text-slate-500">${pTitle ? `親: ${esc(pTitle)} ／ ` : '親目標 ／ '}課題 ${cnt}件 ／ 📅 ${m.due_date ? esc(formatShortDate(m.due_date)) : '期日未定'}</p>
                        </div>
                      </label>`;
                  }).join('')}
                </div>
                ${state.manualAction === 'sub' ? `
                  <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
                    <label class="block text-[10px] font-extrabold text-indigo-950">収納先の親マイルストーン</label>
                    ${candidateParents.length ? `
                      <select id="msc-man-parent" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
                        ${candidateParents.map(p => `<option value="${esc(p.id)}" ${p.id === state.manualParentId ? 'selected' : ''}>🚩 ${esc(p.title)}</option>`).join('')}
                      </select>
                    ` : '<p class="text-[11px] font-bold text-rose-700">※チェックを外した親マイルストーンを1つ以上残してください</p>'}
                  </div>
                ` : `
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
                `}
                <button type="button" id="msc-man-apply" ${canApply ? '' : 'disabled'}
                  class="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-extrabold shadow-sm">
                  ${state.manualAction === 'sub' ? `↳ 選択した${pickedList.length}件を小マイルストーンに移動する` : `🧹 選択した${pickedList.length}件を1つに統合する`}
                </button>
              ` : '<p class="text-center text-xs text-slate-400 py-4">この曲には整理できる進行中マイルストーン（2件以上）がありません</p>'}
            </div>
          `;
        })() : (() => {
          if (!allGroups.length && !allEmpty.length) {
            return `
              <div class="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
                <p class="text-xs font-extrabold text-emerald-800">✅ すでに親マイルストーン最大3枠以内（現在 ${totalParentsBefore}枠${totalSubsAfter ? `・小目標 ${totalSubsAfter}件` : ''}）に整理されています</p>
                <p class="text-[11px] text-slate-500">さらに個別にまとめたい場合は「✋ 手動で統合・小目標化」または「🚩 小目標を作らず最大3枠へ直接統合」を選べます。</p>
              </div>`;
          }
          return `
            <div class="px-3 py-2 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-extrabold text-amber-950">📊 親目標：${totalParentsBefore}件 → ${totalParentsAfter}枠${effStruct === 'hierarchy' ? `（↳ 小目標 ${totalSubsAfter}件${totalDupsMerged ? `・類似統合 -${totalDupsMerged}件` : ''}）` : `（-${Math.max(0, totalDupsMerged)}件統合）`}</span>
              <span class="text-[10px] font-bold text-amber-800">※親タイトルは編集可</span>
            </div>
            <div class="space-y-2.5 sm:max-h-72 sm:overflow-y-auto overscroll-contain pr-0.5">
              ${allGroups.map((g, idx) => {
                const hasSubs = Array.isArray(g.childUnits) && g.childUnits.length > 0;
                const summaryTag = g.createNewParent
                  ? `親新設 ＋ ↳ 小目標${g.childUnits.length}件${g.dupMergeCount ? `（重複-${g.dupMergeCount}）` : ''}`
                  : (hasSubs
                    ? `親1枠 ＋ ↳ 小目標${g.childUnits.length}件${g.dupMergeCount ? `（重複-${g.dupMergeCount}）` : ''}`
                    : `${g.members.length}件→1件統合`);
                return `
                <div class="p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-2" data-msc-grp="${idx}">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <label class="flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-950">
                      <input type="checkbox" class="msc-grp-chk w-4 h-4" checked>
                      ${state.scope === 'all' ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px]">🎼 ${esc(g.songTitle)}</span>` : ''}
                      <span>${esc(g.badge)}（${esc(summaryTag)} ／ 課題${g.taskCount}件）</span>
                    </label>
                  </div>
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold shrink-0">🚩 親目標</span>
                    <input type="text" class="msc-grp-title flex-1 min-w-[180px] px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold" value="${esc(g.proposedTitle)}">
                    <input type="date" class="msc-grp-due px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px]" value="${esc(g.proposedDue)}">
                  </div>
                  ${hasSubs ? `
                    <div class="pl-3 space-y-1">
                      <p class="text-[10px] font-extrabold text-indigo-900">↳ この親の下に入る小マイルストーン（${g.childUnits.length}件）：</p>
                      <ul class="text-[11px] text-slate-700 space-y-0.5">
                        ${g.childUnits.map(cu => `
                          <li class="flex items-center gap-1.5 flex-wrap bg-white/80 px-2 py-1 rounded-lg border border-emerald-100">
                            <span class="text-indigo-700 font-extrabold">↳</span>
                            <span class="font-bold text-slate-900">${esc(cu.proposedTitle)}</span>
                            <span class="text-[10px] text-slate-500">（課題${cu.taskCount}件${cu.members.length >= 2 ? `・類似${cu.members.length}件を統合` : ''}）</span>
                          </li>
                        `).join('')}
                      </ul>
                    </div>
                  ` : `
                    <ul class="text-[11px] text-slate-600 list-disc pl-4 space-y-0.5">
                      ${(g.members || []).map(m => {
                        const cnt = tkApprovedTasks().filter(t => t.milestone_id === m.id).length;
                        return `<li>${esc(m.title)} <span class="text-[10px] text-slate-400">（課題${cnt}件${m.due_date ? `・${formatShortDate(m.due_date)}` : ''}）</span></li>`;
                      }).join('')}
                    </ul>
                  `}
                </div>`;
              }).join('')}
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
              🧹 チェックした内容で3枠＋小マイルストーンに整理する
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
      root.querySelectorAll('[data-msc-struct]').forEach(btn => btn.addEventListener('click', () => {
        state.structure = btn.dataset.mscStruct;
        renderModal();
      }));
      root.querySelectorAll('[data-msc-manact]').forEach(btn => btn.addEventListener('click', () => {
        state.manualAction = btn.dataset.mscManact;
        renderModal();
      }));
      root.querySelector('#msc-man-parent')?.addEventListener('change', e => {
        state.manualParentId = e.target.value;
      });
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
        if (state.manualAction === 'sub') {
          const targetPid = root.querySelector('#msc-man-parent')?.value || state.manualParentId;
          if (!picked.length || !targetPid) return;
          btn.disabled = true;
          try {
            // 移動対象がもし自分の小MSを持っていた場合も親をtargetPidへ揃えて2階層を維持
            const extraChildren = curActiveMs.filter(m => picked.some(pk => pk.id === m.parent_id) && !picked.some(pk => pk.id === m.id));
            const ops = [...picked, ...extraChildren].map(m => ({
              keeper: m,
              members: [m],
              title: m.title,
              dueDate: m.due_date || '',
              targetParentId: targetPid
            }));
            const res = await tkExecuteMilestoneConsolidation(ops, []);
            if (res.ok) {
              closeModal(true);
              if (typeof onDone === 'function') onDone(); else tkRerender();
              showToast(`↳ ${picked.length}件を小マイルストーンに移動しました`, 'success');
            }
          } finally {
            btn.disabled = false;
          }
          return;
        }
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
          const res = await tkExecuteMilestoneConsolidation([{
            keeper,
            members: picked,
            title,
            dueDate,
            targetParentId: keeper.parent_id || null
          }], []);
          if (res.ok) {
            closeModal(true);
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
            ...g,
            title: (el.querySelector('.msc-grp-title')?.value || '').trim() || g.proposedTitle,
            dueDate: el.querySelector('.msc-grp-due')?.value || g.proposedDue
          });
        });
        const emptyIds = root.querySelector('#msc-empty-chk')?.checked ? allEmpty.map(m => m.id) : [];
        if (!ops.length && !emptyIds.length) {
          showToast('整理する項目にチェックを入れてください', 'warn');
          return;
        }
        btn.disabled = true;
        try {
          const res = await tkExecuteMilestoneConsolidation(ops, emptyIds);
          if (res.ok) {
            closeModal(true);
            if (typeof onDone === 'function') onDone(); else tkRerender();
            const msgParts = [];
            if (res.merged > 0) msgParts.push(`類似${res.merged}件を統合`);
            if (res.reparented > 0) msgParts.push(`小目標${res.reparented}件を親枠へ収納`);
            showToast(`🧹 ${msgParts.join('・') || 'マイルストーンを整理'}しました`, 'success');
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

async function tkCreateMilestone(songId, title, due, desc, parentId = null) {
  const finalDue = due || (typeof getDefaultMilestoneDueDate === 'function' ? getDefaultMilestoneDueDate(songId) : '') || null;
  const row = {
    song_id: songId, title, due_date: finalDue, description: desc || null, status: 'active'
  };
  if (parentId) row.parent_id = parentId;
  const { data, error } = await sb.from('milestones').insert(row).select().single();
  if (error) { showToast(formatErrorJP(error), 'error'); return null; }
  db.milestones = [...(db.milestones || []), data];
  return data;
}

function tkOpenMakeMilestoneModal() {
  const song = tkCurrentSong();
  const ids = [...TK.selected].filter(id => tkApprovedTasks().some(t => t.id === id && t.song_id === song?.id));
  if (!song || !ids.length) return;
  const { list, parents } = tkHierarchy(song.id);
  const existing = list.filter(m => m.status === 'active');
  const activeParents = parents.filter(m => m.status === 'active');
  const capReached = activeParents.length >= TK_MAX_PARENTS;
  const selectedTasks = ids.map(id => tkApprovedTasks().find(t => t.id === id)).filter(Boolean);
  const suggestedPillar = tkClassifyMilestonePillar({ title: '' }, selectedTasks, song.title || '');
  const suggestedParent = activeParents.find(p => {
    const pTasks = tkApprovedTasks().filter(t => t.milestone_id === p.id);
    return tkClassifyMilestonePillar(p, pTasks, song.title || '').key === suggestedPillar.key;
  }) || activeParents[0] || null;
  const nextEv = typeof getNextEventForSong === 'function' ? getNextEventForSong(song.id) : null;
  const dueHint = nextEv ? `未入力なら次の本番（${formatShortDate(nextEv.date)} ${nextEv.name}）` : '未入力なら期日なし';
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-extrabold text-slate-900">🚩 マイルストーンにする（${ids.length}件）</h3>
        <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0">×</button>
      </div>
      <div class="flex gap-3">
        <label class="flex items-center gap-1 text-xs font-extrabold"><input type="radio" name="tk-mode" value="new" checked>新規作成</label>
        <label class="flex items-center gap-1 text-xs font-extrabold ${existing.length ? '' : 'opacity-40'}"><input type="radio" name="tk-mode" value="exist" ${existing.length ? '' : 'disabled'}>既存に追加</label>
      </div>
      <div id="tk-new" class="space-y-2">
        ${activeParents.length ? `
          <div class="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
            <label class="block text-[10px] font-extrabold text-emerald-950">階層（親マイルストーンは最大${TK_MAX_PARENTS}枠）</label>
            <select id="tk-m-parent" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
              ${!capReached ? `<option value="">🚩 親マイルストーンとして作成（現在 ${activeParents.length}/${TK_MAX_PARENTS}枠）</option>` : ''}
              ${activeParents.map(p => `<option value="${esc(p.id)}" ${(capReached && suggestedParent?.id === p.id) ? 'selected' : ''}>↳ 「${esc(p.title)}」の小マイルストーンにする</option>`).join('')}
            </select>
            ${capReached ? `<p class="text-[10px] font-bold text-amber-800">※親目標が${TK_MAX_PARENTS}枠に達しているため、親の下の小マイルストーンとして作成します</p>` : ''}
          </div>
        ` : ''}
        <input id="tk-m-title" type="text" placeholder="タイトル（必須）" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
        <div>
          <input id="tk-m-due" type="date" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
          <p class="mt-0.5 text-[10px] text-slate-500">※期日：${esc(dueHint)}</p>
        </div>
        <textarea id="tk-m-desc" rows="2" placeholder="メモ（任意）" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"></textarea>
      </div>
      <div id="tk-exist" class="hidden">
        <select id="tk-m-exist" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold">
          ${tkBuildMilestoneOptionsHtml(song.id, suggestedParent?.id || '')}
        </select>
      </div>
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
          const chosenParentId = root.querySelector('#tk-m-parent')?.value || '';
          const placement = tkResolveMilestonePlacement(song.id, title, ids, chosenParentId);
          let ms;
          if (placement.mode === 'merge' && placement.target) {
            ms = placement.target;
            showToast(`類似の「${ms.title}」に統合しました`, 'info');
          } else {
            const parentId = placement.mode === 'sub' ? (placement.parent?.id || null) : null;
            ms = await tkCreateMilestone(song.id, title, root.querySelector('#tk-m-due').value, root.querySelector('#tk-m-desc').value.trim(), parentId);
            if (ms && parentId && !chosenParentId && placement.parent) {
              showToast(`↳ 親目標「${placement.parent.title}」の小マイルストーンとして追加しました`, 'info');
            }
          }
          if (!ms) return;
          msId = ms.id;
        } else {
          msId = root.querySelector('#tk-m-exist').value;
        }
        if (!(await tkAssign(ids, msId))) return;
        rebuildSongMilestones();
        TK.selected.clear();
        closeModal(true);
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
  const { parents } = tkHierarchy(song.id);
  const activeParents = parents.filter(m => m.status === 'active');

  // 3大テーマ（①発声・音程・響き ／ ②リズム・言葉・縦 ／ ③表現・全体仕上げ）で最大3枠に束ねる
  const buckets = new Map(TK_MS_PILLARS.map(p => [p.key, { pillar: p, tasks: [] }]));
  targetPool.forEach(t => {
    const p = tkClassifyMilestonePillar({ title: t.title || '' }, [t], st);
    buckets.get(p.key).tasks.push(t);
  });

  const nonEmpty = [...buckets.values()].filter(b => b.tasks.length > 0).sort((a, b) => b.tasks.length - a.tasks.length);

  return nonEmpty.map(({ pillar, tasks }) => {
    const existingParent = activeParents.find(m => {
      const mTasks = tkApprovedTasks().filter(t => t.milestone_id === m.id);
      return tkTitleSimilar(m.title, pillar.defaultTitle, st) || tkClassifyMilestonePillar(m, mTasks, st).key === pillar.key;
    });
    // 狭い小節範囲に集中している課題群で、かつ親枠が既にある場合は小マイルストーン案としてタイトル具体化
    const measures = tasks.map(t => tkMeasureNum(t.measure_sort)).filter(n => n < TK_NONE);
    const minM = measures.length ? Math.min(...measures) : null;
    const maxM = measures.length ? Math.max(...measures) : null;
    const isFocusedSection = minM != null && maxM != null && (maxM - minM <= 16);

    if (existingParent && isFocusedSection) {
      const rangeText = minM === maxM ? `${minM}小節付近` : `${minM}〜${maxM}小節`;
      return {
        title: `${rangeText}（${pillar.tags[0]}）の集中仕上げ`,
        parent_id: existingParent.id,
        description: `親目標「${existingParent.title}」の小マイルストーンとして課題（${tasks.length}件）を整理します`,
        rationale: '親マイルストーン（最大3枠）を増やさず、重点箇所を小目標として追いやすくします',
        task_ids: tasks.map(t => t.id)
      };
    }

    return {
      title: existingParent ? existingParent.title : pillar.defaultTitle,
      description: existingParent
        ? `既存の親目標「${existingParent.title}」へ課題（${tasks.length}件）を追加統合します`
        : `${pillar.label.replace(/^[^\s]+\s*/, '')}に関わる未達成課題（${tasks.length}件）をまとめて仕上げる`,
      rationale: existingParent
        ? '親マイルストーンが3枠を超えないよう、同じ分野の既存目標にまとめます'
        : `${pillar.label}の大枠（最大3枠）で束ねることで練習計画で追いやすくします`,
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
  const updRes = await sb.from('milestone_drafts').update({ status, updated_at: stamp }).eq('song_id', songId).select('song_id');
  if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return false; }
  assertAffectedRows(updRes, 1, 'マイルストーン提案が見つからないか、更新権限がありません');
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

/**
 * 提案反映で課題を移動した後に「空になった元のマイルストーン」を抽出する。
 * - 対象曲の status === 'active' のみ（達成済・既存アーカイブは対象外）
 * - 今回の反映先（excludeIds）は除外
 * - 紐づく課題（承認済/承認待ち含む）が 0 件、linked_issues も空、かつ非アーカイブの小マイルストーンを持たないもの
 */
function tkFindEmptySourceMilestones(songId, sourceMsIds, excludeIds = []) {
  const srcSet = new Set((Array.isArray(sourceMsIds) ? sourceMsIds : []).filter(Boolean));
  if (!songId || !srcSet.size) return [];
  const exSet = new Set((Array.isArray(excludeIds) ? excludeIds : []).filter(Boolean));
  const usedMsIds = new Set();
  for (const t of (db.tasks || [])) {
    if (t && t.song_id === songId && t.milestone_id) usedMsIds.add(t.milestone_id);
  }
  const hasChildParentIds = new Set();
  for (const m of (db.milestones || [])) {
    if (m && m.song_id === songId && m.status !== 'archived' && m.parent_id) {
      hasChildParentIds.add(m.parent_id);
    }
  }
  return (db.milestones || [])
    .filter(m =>
      m &&
      m.song_id === songId &&
      m.status === 'active' &&
      srcSet.has(m.id) &&
      !exSet.has(m.id) &&
      !usedMsIds.has(m.id) &&
      !hasChildParentIds.has(m.id) &&
      (!Array.isArray(m.linked_issues) || m.linked_issues.length === 0)
    )
    .map(m => m.id);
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
        <div class="flex items-center gap-1.5 shrink-0">
          ${opts.allowMuseEnqueue ? `<button type="button" id="tk-p-muse-req" class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">📨 Museに詳細提案を依頼</button>` : ''}
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center shrink-0">×</button>
        </div>
      </div>
      ${opts.draft?.progress_summary ? `<p class="text-[11px] text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-xl px-2.5 py-2">${esc(opts.draft.progress_summary)}</p>` : ''}
      <p class="text-[11px] text-slate-500">親マイルストーン最大${TK_MAX_PARENTS}枠ルールで整理します（類似目標は既存へ統合、個別目標は小マイルストーンへ収納）。${esc(dueHint)}</p>
      ${(() => {
        let previewRootCount = (db.milestones || []).filter(m => m && m.song_id === song.id && m.status !== 'archived' && !m.parent_id).length;
        return proposals.map((p, i) => {
          const placement = tkResolveMilestonePlacement(song.id, p.title, p.task_ids, p.parent_id || '');
          let effectiveMode = placement.mode;
          if (effectiveMode === 'root') {
            if (previewRootCount >= TK_MAX_PARENTS) effectiveMode = 'sub';
            else previewRootCount++;
          }
          const preDue = effectiveMode === 'merge' && placement.target?.due_date
            ? String(placement.target.due_date).slice(0, 10)
            : (effectiveMode === 'sub' && placement.parent?.due_date ? String(placement.parent.due_date).slice(0, 10) : '');
          return `
        <div class="p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-1.5" data-prop="${i}">
          <label class="flex items-center gap-2"><input type="checkbox" class="tk-p-chk w-4 h-4" checked>
            <input type="text" class="tk-p-title flex-1 px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-extrabold" value="${esc(p.title)}"></label>
          ${effectiveMode === 'merge' && placement.target ? `<p class="text-[10px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">🔗 新規作成せず既存の「${esc(placement.target.title)}」へ自動統合されます</p>` : ''}
          ${effectiveMode === 'sub' ? `<p class="text-[10px] font-extrabold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2 py-1">↳ ${placement.parent ? `親目標「${esc(placement.parent.title)}」の` : ''}小マイルストーンとして追加されます</p>` : ''}
          ${effectiveMode === 'root' ? `<p class="text-[10px] font-extrabold text-emerald-800 bg-white border border-emerald-200 rounded-lg px-2 py-1">🚩 親マイルストーンとして新規作成（最大${TK_MAX_PARENTS}枠）</p>` : ''}
          <p class="text-[11px] text-slate-700">${esc(p.description)}</p>
          <p class="text-[10px] text-slate-500">💡 ${esc(p.rationale)}</p>
          <input type="date" class="tk-p-due w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px]" value="${esc(preDue)}">
          <ul class="text-[11px] text-slate-700 list-disc pl-4">${p.task_ids.map(id => {
            const t = byId.get(id);
            if (!t) return `<li>${esc(id)}</li>`;
            const curMs = t.milestone_id ? msTitleById.get(t.milestone_id) : '';
            return `<li>${esc((t.measure ? t.measure + '小節 ' : '') + t.title)}${curMs ? ` <span class="text-[10px] text-amber-700 font-bold">（現: ${esc(curMs)}）</span>` : ''}</li>`;
          }).join('')}</ul>
        </div>`;
        }).join('');
      })()}
      <button type="button" id="tk-p-submit" class="w-full py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold">この案でマイルストーンを反映</button>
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
        let madeRoot = 0;
        let madeSub = 0;
        let mergedCnt = 0;
        let archivedCnt = 0;
        const touchedPrevMsIds = new Set();
        const targetMsIds = new Set();
        for (const el of root.querySelectorAll('[data-prop]')) {
          if (!el.querySelector('.tk-p-chk').checked) continue;
          const p = proposals[Number(el.dataset.prop)];
          const title = el.querySelector('.tk-p-title').value.trim();
          if (!title) continue;
          for (const tid of (p.task_ids || [])) {
            const curTask = (db.tasks || []).find(t => t.id === tid);
            if (curTask?.milestone_id) touchedPrevMsIds.add(curTask.milestone_id);
          }
          const placement = tkResolveMilestonePlacement(song.id, title, p.task_ids, p.parent_id || '');
          let ms;
          if (placement.mode === 'merge' && placement.target) {
            ms = placement.target;
          } else {
            const parentId = placement.mode === 'sub' ? (placement.parent?.id || null) : null;
            ms = await tkCreateMilestone(song.id, title, el.querySelector('.tk-p-due').value, p.description, parentId);
          }
          if (!ms) continue;
          targetMsIds.add(ms.id);
          if (await tkAssign(p.task_ids, ms.id)) {
            if (placement.mode === 'merge') mergedCnt++;
            else if (placement.mode === 'sub') madeSub++;
            else madeRoot++;
          }
        }
        const emptyPrevIds = tkFindEmptySourceMilestones(song.id, [...touchedPrevMsIds], [...targetMsIds]);
        if (emptyPrevIds.length) {
          const stamp = new Date().toISOString();
          const aRes = await sb.from('milestones').update({ status: 'archived', updated_at: stamp }).in('id', emptyPrevIds).select('id');
          if (!aRes.error && Array.isArray(aRes.data) && aRes.data.length > 0) {
            const emptySet = new Set(aRes.data.map(r => r.id));
            (db.milestones || []).forEach(m => {
              if (emptySet.has(m.id)) { m.status = 'archived'; m.updated_at = stamp; }
            });
            archivedCnt = emptySet.size;
          }
        }
        if (opts.draft && (madeRoot + madeSub + mergedCnt) > 0) await tkMarkDraftStatus(song.id, 'applied');
        rebuildSongMilestones();
        closeModal(true);
        tkRerender();
        if (madeRoot || madeSub || mergedCnt || archivedCnt) {
          const msg = [
            madeRoot ? `親目標${madeRoot}件作成` : '',
            madeSub ? `小目標${madeSub}件追加` : '',
            mergedCnt ? `既存へ${mergedCnt}件統合` : '',
            archivedCnt ? `空になった旧目標${archivedCnt}件を整理` : ''
          ].filter(Boolean).join('・');
          showToast(`🚩 ${msg}しました`, 'success');
        }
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
    TK.songId = e.target.value; TK.selected.clear(); TK.msId = ''; TK.visibleLimit = 50; tkRerender();
  });
  root.querySelector('#tk-consolidate-btn')?.addEventListener('click', tkConsolidate);
  root.querySelector('#tk-badge')?.addEventListener('click', () => {
    if (TK.unprocessed < 0) {
      TK.unprocessed = null;
      tkUpdateBadge();
      tkFetchUnprocessed();
    }
  });
  root.querySelector('#tk-ai-btn')?.addEventListener('click', tkSuggestMilestones);
  root.querySelector('#tk-make-ms')?.addEventListener('click', tkOpenMakeMilestoneModal);

  root.addEventListener('click', async e => {
    const el = e.target.closest('[data-tk]');
    if (!el) return;
    const act = el.dataset.tk, id = el.dataset.id, val = el.dataset.val;
    if (act === 'view') { TK.view = val; TK.msId = ''; TK.visibleLimit = 50; if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(false); tkRerender(); }
    else if (act === 'sort') { TK.sort = val; TK.visibleLimit = 50; tkRerender(); }
    else if (act === 'assign') { TK.assign = val; TK.selected.clear(); TK.visibleLimit = 50; tkRerender(); }
    else if (act === 'status') { TK.status = val; TK.selected.clear(); TK.visibleLimit = 50; tkRerender(); }
    else if (act === 'showmore') { TK.visibleLimit = (Number(TK.visibleLimit) || 50) + 50; tkRerender(); }
    else if (act === 'clearsel') { TK.selected.clear(); tkRerender(); }
    else if (act === 'msopen') { TK.msId = id; if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(false); tkRerender(); }
    else if (act === 'msfold') {
      const cur = tkIsMsExpanded(id, el.dataset.def === '1');
      TK.msFold.set(id, !cur);
      tkRerender();
    }
    else if (act === 'msback') { TK.msId = ''; if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(false); tkRerender(); }
    else if (act === 'msmerge') { await tkMergeSimilarMilestones(); }
    else if (act === 'msadd') {
      const song = tkCurrentSong();
      if (song && typeof openAddMilestoneModal === 'function') {
        openAddMilestoneModal(song, { onSaved: tkRerender });
      }
    }
    else if (act === 'msaddsub') {
      const parentMs = (db.milestones || []).find(m => m.id === id);
      const song = parentMs ? (db.songs || []).find(s => s.id === parentMs.song_id) : tkCurrentSong();
      if (song && typeof openAddMilestoneModal === 'function') {
        openAddMilestoneModal(song, { initialParentId: id, onSaved: tkRerender });
      }
    }
    else if (act === 'msedit') {
      if (typeof openEditMilestoneModal === 'function') openEditMilestoneModal(id, tkRerender);
    }
    else if (act === 'draftopen') {
      const song = (db.songs || []).find(s => s.id === id);
      const draft = tkDraftForSong(id);
      if (song && draft) tkOpenProposalModal(song, draft.proposals, { draft });
    }
    else if (act === 'draftdismiss') {
      if (!tkCanEdit() || !sb) return;
      await withButtonLock(el, async () => {
        try {
          if (await tkMarkDraftStatus(id, 'dismissed')) { tkRerender(); showToast('提案を見送りました（上部バーから取り消せます）', 'info'); }
        } catch (err) {
          showToast(formatErrorJP(err), 'error');
        }
      });
    }
    else if (act === 'undo') {
      await withButtonLock(el, async () => {
        if (await tkPerformLastUndo()) tkRerender();
      });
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
      await withButtonLock(el, async () => {
        const t = (db.tasks || []).find(x => x.id === id);
        if (t && (await tkToggleTaskDone(id, t.status !== 'done'))) tkRerender();
      });
    }
    else if (act === 'approve') {
      if (!isAdvisor()) return;
      await withButtonLock(el, async () => {
        const nowIso = new Date().toISOString();
        if (await tkUpdateTask(id, { review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso })) {
          showToast('✅ AI仕分け課題を承認して公開しました', 'success');
          tkRerender();
        }
      });
    }
    else if (act === 'approveall') {
      if (!isAdvisor() || !sb) return;
      await withButtonLock(el, async () => {
        const pendIds = tkPendingReviewTasks().map(t => t.id);
        if (!pendIds.length) return;
        const okAll = await openConfirmDialog({
          title: 'AI課題候補をすべて承認',
          message: `承認待ちのAI課題候補 ${pendIds.length}件 をまとめて承認・公開しますか？`,
          confirmLabel: `✅ ${pendIds.length}件をすべて承認`,
          cancelLabel: 'キャンセル',
          tone: 'primary',
          stackButtons: true
        });
        if (!okAll) return;
        try {
          const nowIso = new Date().toISOString();
          const updRes = await sb.from('tasks').update({
            review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso, updated_at: nowIso
          }).in('id', pendIds).select('id');
          if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return; }
          assertAffectedRows(updRes, 1, '承認対象の課題が見つからないか、権限がありません');
          (db.tasks || []).forEach(t => {
            if (pendIds.includes(t.id)) Object.assign(t, { review_status: 'approved', reviewed_by: currentUser?.id || null, reviewed_at: nowIso, updated_at: nowIso });
          });
          showToast(`✅ ${pendIds.length}件のAI課題をまとめて承認しました`, 'success');
          tkRerender();
        } catch (err) {
          showToast(formatErrorJP(err), 'error');
        }
      });
    }
    else if (act === 'reject') {
      if (!isAdvisor() || !sb) return;
      await withButtonLock(el, async () => {
        const tRej = (db.tasks || []).find(x => x.id === id);
        const okRej = await openConfirmDialog({
          title: 'AI課題候補の却下',
          message: `課題候補「${tRej?.title || ''}」を却下しますか？`,
          confirmLabel: '✕ 却下する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okRej) return;
        if (await tkRejectPendingTask(id)) tkRerender();
      });
    }
    else if (act === 'unlink') {
      if (!tkCanEdit() || !sb || el.disabled) return;
      el.disabled = true;
      try {
        if (await tkAssign([id], null)) { tkRerender(); showToast('紐づけを解除しました', 'info'); }
      } catch (err) {
        showToast(formatErrorJP(err), 'error');
      } finally {
        if (el.isConnected) el.disabled = false;
      }
    }
    else if (act === 'mscomplete') {
      if (!tkCanEdit() || !sb || el.disabled) return;
      const ms = (db.milestones || []).find(m => m.id === id);
      if (!ms) return;
      el.disabled = true;
      try {
        const done = ms.status !== 'completed';
        const patch = { status: done ? 'completed' : 'active', completed_at: done ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
        const updRes = await sb.from('milestones').update(patch).eq('id', id).select('id');
        if (updRes.error) { showToast(formatErrorJP(updRes.error), 'error'); return; }
        assertAffectedRows(updRes, 1, 'マイルストーンが見つからないか、更新権限がありません');
        Object.assign(ms, patch); rebuildSongMilestones(); tkRerender();
      } catch (err) {
        showToast(formatErrorJP(err), 'error');
      } finally {
        if (el.isConnected) el.disabled = false;
      }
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

window.tkSongReducibleCount = tkSongReducibleCount;
window.tkFormatMsBadgeLabel = tkFormatMsBadgeLabel;

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    TK_MS_PILLARS,
    TK_MAX_PARENTS,
    tkTitleSimilar,
    tkClassifyMilestonePillar,
    tkBuildSongConsolidationPlan,
    tkResolveMilestonePlacement,
    tkFindEmptySourceMilestones,
    tkParseMeasureSort,
    tkMeasureNum,
    tkMsProgress
  });
}

window.ChoirViews.tasks = {
  title: '✅ 課題・マイルストーン',
  render: renderTasksView,
  bind: bindTasksView
};
// ============================================================================
// End of js/tasks.js

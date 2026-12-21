/** ChoirLog × Muse 連携モジュール（第1段階: 依頼キュー・候補レビュー・トークン管理） */
// ============================================================================
// 顧問専用画面（ChoirViews.muse）
// 依存: core.js（db, sb, ui, esc, isAdvisor, currentUser, openModal, closeModal, showToast, refreshMilestonesAndTasks）
// ============================================================================
window.ChoirViews = window.ChoirViews || {};

const MUSE_CONFIDENCE_THRESHOLD = 0.6;
const MUSE_BATCH_LIMIT = 50;

const MUSE_CATEGORIES = [
  { key: 'practice_report', label: '練習報告' },
  { key: 'insight', label: '気づき' },
  { key: 'personal_practice', label: '個人練習・音取り' },
  { key: 'song_question', label: '曲の相談' },
  { key: 'part_question', label: 'パート相談' },
  { key: 'music_talk', label: '音楽の話' },
  { key: 'daily', label: '日常' },
  { key: 'gratitude', label: '感謝' },
  { key: 'notice', label: '連絡・共有' },
  { key: 'other', label: 'その他' }
];

const MUSE_CATEGORY_MAP = Object.fromEntries(MUSE_CATEGORIES.map(c => [c.key, c.label]));

const MUSE_STATUS_META = {
  pending: { label: '待機中', cls: 'bg-amber-100 text-amber-900 border-amber-200' },
  processing: { label: '処理中', cls: 'bg-sky-100 text-sky-900 border-sky-200' },
  done: { label: '完了', cls: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
  failed: { label: '失敗', cls: 'bg-rose-100 text-rose-900 border-rose-200' },
  cancelled: { label: '取消', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
};

const MUSE = {
  subTab: 'review',       // 'review' | 'requests' | 'tokens'
  loading: false,
  creatingReq: false,
  unclassifiedCount: null,
  suggestions: [],
  requests: [],
  tokens: [],
  memoMap: new Map(),
  profileMap: new Map(),
  newTokenPlain: null,    // 発行直後のみ一時保持（画面切替でクリア）
  loadedOnce: false,
  loadError: ''
};

function resetMuseSessionState() {
  MUSE.subTab = 'review';
  MUSE.loading = false;
  MUSE.creatingReq = false;
  MUSE.unclassifiedCount = null;
  MUSE.suggestions = [];
  MUSE.requests = [];
  MUSE.tokens = [];
  MUSE.memoMap = new Map();
  MUSE.profileMap = new Map();
  MUSE.newTokenPlain = null;
  MUSE.loadedOnce = false;
  MUSE.loadError = '';
}

function museCatLabel(key) {
  return MUSE_CATEGORY_MAP[key] || key || 'その他';
}

function museFormatDT(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}/${mm}/${dd} ${hh}:${mi}`;
}

function museSongTitle(songId) {
  if (!songId) return '';
  const s = (db.songs || []).find(x => x.id === songId);
  return s ? s.title : songId;
}

function museApiBaseUrl() {
  const base = (typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL)
    ? SUPABASE_URL
    : (sb?.supabaseUrl || '');
  return base ? `${base.replace(/\/+$/, '')}/functions/v1/muse-api` : '/functions/v1/muse-api';
}

async function museSha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function museRerender() {
  if (ui.tab !== 'muse') return;
  const y = window.scrollY;
  renderView();
  window.scrollTo(0, y);
}

// ---- データ読み込み ----
async function museLoadAll() {
  if (!sb || !isAdvisor()) return;
  MUSE.loading = true;
  MUSE.loadError = '';
  museRerender();

  try {
    const [unclsRes, suggRes, reqRes, tokRes] = await Promise.all([
      sb.from('memos')
        .select('id', { count: 'exact', head: true })
        .is('muse_classified_at', null)
        .neq('scope', 'personal')
        .neq('scope', 'advisor_only'),
      sb.from('muse_suggestions')
        .select('*')
        .eq('status', 'pending_review')
        .order('created_at', { ascending: false })
        .limit(100),
      sb.from('muse_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      sb.from('muse_tokens')
        .select('id, name, token_prefix, scopes, created_at, last_used_at, revoked_at')
        .order('created_at', { ascending: false })
        .limit(30)
    ]);

    const firstErr = unclsRes.error || suggRes.error || reqRes.error || tokRes.error;
    if (firstErr) {
      throw firstErr;
    }

    MUSE.unclassifiedCount = unclsRes.count ?? 0;
    MUSE.suggestions = suggRes.data || [];
    MUSE.requests = reqRes.data || [];
    MUSE.tokens = tokRes.data || [];

    // 候補に紐づく元つぶやきと投稿者パートを取得
    const postIds = [...new Set(MUSE.suggestions.map(s => s.post_id).filter(Boolean))];
    if (postIds.length) {
      const { data: memos } = await sb
        .from('memos')
        .select('id, raw_text, song_id, target_part, author_id, author_name, practice_date, tags, measure_num')
        .in('id', postIds);
      const authorIds = [];
      (memos || []).forEach(m => {
        MUSE.memoMap.set(m.id, m);
        if (m.author_id) authorIds.push(m.author_id);
      });
      const uniqAuthors = [...new Set(authorIds)];
      if (uniqAuthors.length) {
        const { data: profs } = await sb
          .from('profiles')
          .select('id, part, cohort')
          .in('id', uniqAuthors);
        (profs || []).forEach(p => MUSE.profileMap.set(p.id, p));
      }
    }

    MUSE.loadedOnce = true;
  } catch (err) {
    console.error('[Muse load error]', err);
    MUSE.loadError = err?.message || 'Muse連携データの取得に失敗しました（マイグレーションSQL適用済みか確認してください）。';
  } finally {
    MUSE.loading = false;
    museRerender();
  }
}

// ---- 依頼作成（6.1） ----
async function museCreateClassifyRequest() {
  if (!sb || !isAdvisor() || MUSE.creatingReq) return;
  MUSE.creatingReq = true;
  museRerender();

  try {
    const { data: memos, error: mErr } = await sb
      .from('memos')
      .select('id')
      .is('muse_classified_at', null)
      .neq('scope', 'personal')
      .neq('scope', 'advisor_only')
      .order('created_at', { ascending: true })
      .limit(MUSE_BATCH_LIMIT);

    if (mErr) throw mErr;
    const ids = (memos || []).map(m => m.id).filter(Boolean);
    if (!ids.length) {
      showToast('未分類はありません', 'info');
      MUSE.unclassifiedCount = 0;
      return;
    }

    const sortedIds = [...ids].sort();
    const digest = await museSha256Hex('classify_posts:' + sortedIds.join(','));
    const idempotencyKey = `classify_posts:${digest.slice(0, 32)}`;

    // 同一対象の未完了依頼が既にあれば二重作成しない
    const { data: existing } = await sb
      .from('muse_requests')
      .select('id, status')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existing) {
      showToast(`同じ対象の依頼が既に存在します（状態: ${MUSE_STATUS_META[existing.status]?.label || existing.status}）`, 'info');
      MUSE.subTab = 'requests';
      await museLoadAll();
      return;
    }

    const { error: insErr } = await sb.from('muse_requests').insert({
      type: 'classify_posts',
      status: 'pending',
      payload: { post_ids: ids },
      requested_by: currentUser?.id || null,
      idempotency_key: idempotencyKey
    });

    if (insErr) {
      if (insErr.code === '23505') {
        showToast('同じ対象の依頼が既に作成されています', 'info');
      } else {
        throw insErr;
      }
    } else {
      showToast(`Museに分類を依頼しました（対象 ${ids.length}件）`, 'success');
    }

    MUSE.subTab = 'requests';
    await museLoadAll();
  } catch (err) {
    console.error('[Muse create request error]', err);
    showToast(`依頼作成に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.creatingReq = false;
    museRerender();
  }
}

// ---- 失敗依頼の再試行（6.3） ----
async function museRetryRequest(reqId) {
  if (!sb || !isAdvisor()) return;
  try {
    const { data, error } = await sb.rpc('retry_muse_request', { p_request_id: reqId });
    if (error) throw error;
    if (data) {
      showToast('依頼を待機中（pending）に戻しました', 'success');
    } else {
      showToast('再試行できる状態ではありませんでした', 'info');
    }
    await museLoadAll();
  } catch (err) {
    showToast(`再試行に失敗しました: ${err?.message || err}`, 'error');
  }
}

// ---- 候補の承認・編集承認・分類のみ承認・却下（6.2） ----
async function museApproveSuggestion(suggestion, opts) {
  if (!sb || !isAdvisor() || !suggestion) return;
  const createTask = Boolean(opts.createTask);
  const nextStatus = opts.edited ? 'edited' : 'approved';
  const category = opts.category || suggestion.category;
  const memoForSong = suggestion.post_id ? MUSE.memoMap.get(suggestion.post_id) : null;
  const songId = (opts.song_id !== undefined ? opts.song_id : (suggestion.song_id || memoForSong?.song_id)) || '';
  const part = (opts.part !== undefined ? opts.part : suggestion.part) || '';
  const taskTitle = String(opts.task_title !== undefined ? opts.task_title : (suggestion.task_title || '')).trim();
  const taskDetail = String(opts.task_detail !== undefined ? opts.task_detail : (suggestion.task_detail || '')).trim();

  if (createTask && !taskTitle) {
    showToast('課題タイトルを入力してください', 'error');
    return false;
  }
  if (createTask && !songId) {
    showToast('課題化する場合は関連曲を選択してください', 'info');
    museOpenEditModal(suggestion, true);
    return false;
  }

  try {
    const nowIso = new Date().toISOString();

    if (createTask) {
      const memo = suggestion.post_id ? MUSE.memoMap.get(suggestion.post_id) : null;
      const measureNum = memo && Number.isFinite(Number(memo.measure_num)) && Number(memo.measure_num) !== 9999
        ? Number(memo.measure_num)
        : 9999;
      const tags = Array.isArray(memo?.tags) ? memo.tags : [];

      const { error: tErr } = await sb.from('tasks').insert({
        song_id: songId,
        title: taskTitle,
        detail: taskDetail || null,
        part: part || null,
        measure: measureNum !== 9999 ? `${measureNum}小節` : null,
        measure_sort: measureNum,
        tags,
        source_post_ids: suggestion.post_id ? [suggestion.post_id] : [],
        status: 'open',
        created_by_mode: 'muse',
        source_suggestion_id: suggestion.id
      });
      if (tErr) throw tErr;
    }

    const { error: sErr } = await sb
      .from('muse_suggestions')
      .update({
        category,
        song_id: songId || null,
        part: part || null,
        task_title: taskTitle || null,
        task_detail: taskDetail || null,
        is_task_candidate: createTask,
        status: nextStatus,
        reviewed_by: currentUser?.id || null,
        reviewed_at: nowIso
      })
      .eq('id', suggestion.id);
    if (sErr) throw sErr;

    if (suggestion.post_id) {
      const { error: mErr } = await sb
        .from('memos')
        .update({
          muse_category: category,
          muse_classified_at: nowIso
        })
        .eq('id', suggestion.post_id);
      if (mErr) console.warn('[Muse memo update warn]', mErr);
    }

    if (createTask && typeof refreshMilestonesAndTasks === 'function') {
      try { await refreshMilestonesAndTasks(); } catch (_) {}
    }

    showToast(createTask ? '承認して課題を作成しました' : '分類のみ承認しました', 'success');
    await museLoadAll();
    return true;
  } catch (err) {
    console.error('[Muse approve error]', err);
    showToast(`承認処理に失敗しました: ${err?.message || err}`, 'error');
    return false;
  }
}

async function museRejectSuggestion(suggestion) {
  if (!sb || !isAdvisor() || !suggestion) return;
  try {
    const nowIso = new Date().toISOString();
    const { error } = await sb
      .from('muse_suggestions')
      .update({
        status: 'rejected',
        reviewed_by: currentUser?.id || null,
        reviewed_at: nowIso
      })
      .eq('id', suggestion.id);
    if (error) throw error;

    // 同一メモに他の未審査候補が残っていなければ分類済みにして次回バッチの再送・詰まりを防ぐ
    if (suggestion.post_id) {
      const hasOtherPending = (MUSE.suggestions || []).some(
        s => s && s.id !== suggestion.id && s.post_id === suggestion.post_id && s.status === 'pending_review'
      );
      if (!hasOtherPending) {
        const { error: mErr } = await sb
          .from('memos')
          .update({ muse_classified_at: nowIso })
          .eq('id', suggestion.post_id);
        if (mErr) console.warn('[Muse reject memo update warn]', mErr);
      }
    }

    showToast('候補を却下しました', 'info');
    await museLoadAll();
  } catch (err) {
    showToast(`却下に失敗しました: ${err?.message || err}`, 'error');
  }
}

function museOpenEditModal(suggestion, forceTask = false) {
  const memo = suggestion.post_id ? MUSE.memoMap.get(suggestion.post_id) : null;
  const songs = (db.songs || []).filter(s => s.active !== false || s.id === suggestion.song_id);
  const initCreateTask = forceTask || Boolean(suggestion.is_task_candidate);
  const initSongId = suggestion.song_id || memo?.song_id || '';

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-extrabold text-slate-900">✏️ 候補を編集して承認</h3>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>
      ${memo ? `<div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">${esc(memo.raw_text)}</div>` : ''}
      <form id="muse-edit-form" class="space-y-2.5">
        <div>
          <label class="block text-[11px] font-extrabold text-slate-700 mb-1">分類カテゴリ</label>
          <select id="muse-ed-cat" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white">
            ${MUSE_CATEGORIES.map(c => `<option value="${esc(c.key)}" ${suggestion.category === c.key ? 'selected' : ''}>${esc(c.label)}（${esc(c.key)}）</option>`).join('')}
          </select>
        </div>
        <label class="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs font-extrabold text-indigo-950">
          <input type="checkbox" id="muse-ed-istask" ${initCreateTask ? 'checked' : ''} class="w-4 h-4 accent-indigo-600">
          <span>課題として登録する</span>
        </label>
        <div id="muse-ed-task-fields" class="space-y-2.5 ${initCreateTask ? '' : 'hidden'}">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-700 mb-1">関連曲（課題化時は必須）</label>
            <select id="muse-ed-song" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white">
              <option value="">-- 曲を選択 --</option>
              ${songs.map(s => `<option value="${esc(s.id)}" ${initSongId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-700 mb-1">関連パート（任意）</label>
            <input id="muse-ed-part" type="text" value="${esc(suggestion.part || '')}" placeholder="例: ソプラノ / 全体"
              class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-700 mb-1">課題タイトル</label>
            <input id="muse-ed-title" type="text" value="${esc(suggestion.task_title || '')}" placeholder="具体的な練習課題"
              class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-700 mb-1">課題詳細</label>
            <textarea id="muse-ed-detail" rows="3" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">${esc(suggestion.task_detail || '')}</textarea>
          </div>
        </div>
        <div class="flex gap-2 pt-1">
          <button type="button" data-close-modal="1" class="flex-1 py-2.5 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-extrabold">保存して承認</button>
        </div>
      </form>
    </div>
  `);

  const chk = document.getElementById('muse-ed-istask');
  const box = document.getElementById('muse-ed-task-fields');
  chk?.addEventListener('change', () => box?.classList.toggle('hidden', !chk.checked));

  document.getElementById('muse-edit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = await museApproveSuggestion(suggestion, {
      edited: true,
      createTask: Boolean(chk?.checked),
      category: document.getElementById('muse-ed-cat')?.value || suggestion.category,
      song_id: document.getElementById('muse-ed-song')?.value || '',
      part: document.getElementById('muse-ed-part')?.value || '',
      task_title: document.getElementById('muse-ed-title')?.value || '',
      task_detail: document.getElementById('muse-ed-detail')?.value || ''
    });
    if (ok) closeModal();
  });
}

// ---- トークン発行・失効（6.4） ----
async function museIssueToken() {
  if (!sb || !isAdvisor()) return;
  const input = document.getElementById('muse-token-name');
  const name = (input?.value || '').trim() || 'Muse';
  try {
    const { data, error } = await sb.rpc('create_muse_token', { p_name: name });
    if (error) throw error;
    MUSE.newTokenPlain = data;
    showToast('新しいMuseトークンを発行しました', 'success');
    await museLoadAll();
  } catch (err) {
    showToast(`トークン発行に失敗しました: ${err?.message || err}`, 'error');
  }
}

async function museRevokeToken(tokenId, tokenName) {
  if (!sb || !isAdvisor()) return;
  if (!window.confirm(`トークン「${tokenName || 'Muse'}」を失効しますか？\n失効するとこのトークンでのMuse連携は即座に401エラーになります（ChoirLog本体には影響しません）。`)) {
    return;
  }
  try {
    const { error } = await sb.rpc('revoke_muse_token', { p_token_id: tokenId });
    if (error) throw error;
    showToast('トークンを失効しました', 'info');
    await museLoadAll();
  } catch (err) {
    showToast(`失効に失敗しました: ${err?.message || err}`, 'error');
  }
}

// ---- 描画パーツ ----
function museRenderReviewTab() {
  const list = MUSE.suggestions || [];
  if (!list.length) {
    return `
      <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-1.5">
        <p class="text-xs font-extrabold text-slate-700">レビュー待ちの候補はありません</p>
        <p class="text-[11px] text-slate-400">上部の「Museに分類を依頼」から依頼を作成し、Museの処理完了後にここへ候補が届きます。</p>
      </div>
    `;
  }

  return `<div class="space-y-3">${list.map(s => {
    const memo = s.post_id ? MUSE.memoMap.get(s.post_id) : null;
    const prof = memo?.author_id ? MUSE.profileMap.get(memo.author_id) : null;
    const authorPart = prof?.part || memo?.target_part || '';
    const confPct = Math.round(Number(s.confidence || 0) * 100);
    const isLowConf = Number(s.confidence || 0) < MUSE_CONFIDENCE_THRESHOLD;
    const songTitle = museSongTitle(s.song_id || memo?.song_id || '');

    return `
      <article class="p-4 rounded-3xl bg-white border ${isLowConf ? 'border-amber-400 ring-2 ring-amber-200/70' : 'border-slate-200'} shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center gap-1.5 justify-between">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-800 border border-indigo-200">${esc(museCatLabel(s.category))}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${isLowConf ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}">
              ${isLowConf ? '⚠️ ' : ''}自信度 ${confPct}%
            </span>
            ${s.is_task_candidate ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-violet-100 text-violet-900 border border-violet-200">📌 課題候補</span>' : '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-600">分類のみ推奨</span>'}
          </div>
          <span class="text-[10px] text-slate-400">${esc(museFormatDT(s.created_at))}</span>
        </div>

        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
          <div class="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500">
            <span>💬 元のつぶやき</span>
            ${authorPart ? `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">${esc(authorPart)}</span>` : ''}
            ${songTitle ? `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-indigo-700">🎼 ${esc(songTitle)}</span>` : ''}
            ${memo?.practice_date ? `<span>${esc(memo.practice_date)}</span>` : ''}
          </div>
          <p class="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">${esc(memo ? memo.raw_text : '(元つぶやきなし)')}</p>
        </div>

        ${s.is_task_candidate || s.task_title ? `
          <div class="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-1">
            <p class="text-[10px] font-extrabold text-indigo-800">📌 課題候補${s.part ? `（対象: ${esc(s.part)}）` : ''}</p>
            <p class="text-xs font-extrabold text-slate-900">${esc(s.task_title || '（タイトル未設定）')}</p>
            ${s.task_detail ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">${esc(s.task_detail)}</p>` : ''}
          </div>
        ` : ''}

        ${s.rationale ? `
          <div class="text-[11px] text-slate-600 leading-relaxed">
            <span class="font-extrabold text-slate-700">判断理由:</span> ${esc(s.rationale)}
          </div>
        ` : ''}

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
          <button type="button" data-muse-act="approve-task" data-sid="${esc(s.id)}"
            class="py-2 px-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">✅ 承認して課題化</button>
          <button type="button" data-muse-act="edit" data-sid="${esc(s.id)}"
            class="py-2 px-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-[11px] font-extrabold">✏️ 編集して承認</button>
          <button type="button" data-muse-act="approve-cat" data-sid="${esc(s.id)}"
            class="py-2 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold">🏷️ 分類のみ承認</button>
          <button type="button" data-muse-act="reject" data-sid="${esc(s.id)}"
            class="py-2 px-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">✕ 却下</button>
        </div>
      </article>
    `;
  }).join('')}</div>`;
}

function museRenderRequestsTab() {
  const list = MUSE.requests || [];
  if (!list.length) {
    return `<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">依頼履歴はまだありません</div>`;
  }
  return `<div class="space-y-2">${list.map(r => {
    const meta = MUSE_STATUS_META[r.status] || { label: r.status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    const count = Array.isArray(r.payload?.post_ids) ? r.payload.post_ids.length : 0;
    return `
      <div class="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.cls}">${esc(meta.label)}</span>
            <span class="text-xs font-extrabold text-slate-900 truncate">${esc(r.type)}（対象 ${count}件）</span>
          </div>
          ${r.status === 'failed' ? `<button type="button" data-muse-retry="${esc(r.id)}" class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-extrabold shrink-0">🔄 再試行</button>` : ''}
        </div>
        <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
          <span>作成: ${esc(museFormatDT(r.created_at))}</span>
          ${r.processed_at ? `<span>完了: ${esc(museFormatDT(r.processed_at))}</span>` : ''}
          <span class="font-mono text-[9px] text-slate-400">ID: ${esc(r.id.slice(0, 8))}</span>
        </div>
        ${r.error ? `<p class="p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 break-all">${esc(r.error)}</p>` : ''}
      </div>
    `;
  }).join('')}</div>`;
}

function museRenderTokensTab() {
  const tokens = MUSE.tokens || [];
  const plain = MUSE.newTokenPlain;
  return `
    <div class="space-y-3">
      <div class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-2.5">
        <p class="text-xs font-extrabold text-slate-900">🔑 新しいMuse APIトークンを発行</p>
        <p class="text-[11px] text-slate-500 leading-relaxed">
          エンドポイントURL: <code class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 break-all">${esc(museApiBaseUrl())}</code>
        </p>
        <div class="flex gap-2">
          <input id="muse-token-name" type="text" maxlength="60" placeholder="ラベル（例: Muse本番用）"
            class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
          <button type="button" id="muse-issue-token-btn"
            class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0">発行する</button>
        </div>
      </div>

      ${plain ? `
        <div class="p-4 rounded-3xl bg-amber-50 border-2 border-amber-400 space-y-2">
          <p class="text-xs font-extrabold text-amber-950">⚠️ トークンを発行しました（この画面を離れると再表示できません）</p>
          <div class="p-2.5 rounded-xl bg-white border border-amber-300 font-mono text-[11px] text-slate-900 break-all select-all">${esc(plain.token)}</div>
          <div class="flex gap-2">
            <button type="button" id="muse-copy-token-btn" class="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold">📋 トークンをコピー</button>
            <button type="button" id="muse-hide-token-btn" class="px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-extrabold">閉じる</button>
          </div>
        </div>
      ` : ''}

      <div class="space-y-2">
        ${tokens.length ? tokens.map(t => {
          const active = !t.revoked_at;
          return `
            <div class="p-3.5 rounded-2xl bg-white border ${active ? 'border-slate-200' : 'border-slate-200 opacity-60'} shadow-sm flex items-center justify-between gap-2">
              <div class="min-w-0 space-y-0.5">
                <div class="flex items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${active ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-600'}">${active ? '有効' : '失効済'}</span>
                  <span class="text-xs font-extrabold text-slate-900 truncate">${esc(t.name)}</span>
                  <code class="text-[10px] text-slate-500">${esc(t.token_prefix)}</code>
                </div>
                <p class="text-[10px] text-slate-500">
                  発行: ${esc(museFormatDT(t.created_at))} ／ 最終利用: ${esc(museFormatDT(t.last_used_at))}
                  ${t.revoked_at ? ` ／ 失効: ${esc(museFormatDT(t.revoked_at))}` : ''}
                </p>
              </div>
              ${active ? `<button type="button" data-muse-revoke="${esc(t.id)}" data-muse-tname="${esc(t.name)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold shrink-0">失効</button>` : ''}
            </div>
          `;
        }).join('') : '<div class="p-5 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">発行済みトークンはありません</div>'}
      </div>
    </div>
  `;
}

// ---- ChoirViews 登録 ----
window.ChoirViews.muse = {
  title: '🤖 Muse 連携',
  render() {
    if (!isAdvisor()) {
      return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-500">この画面は顧問のみアクセスできます。</div>';
    }

    const pendingCount = (MUSE.suggestions || []).length;
    const failedCount = (MUSE.requests || []).filter(r => r.status === 'failed').length;
    const unclsText = MUSE.unclassifiedCount == null ? '…' : `${MUSE.unclassifiedCount}件`;

    return `
      <div class="space-y-3 pb-6">
        <section class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-extrabold text-slate-900">🤖 Muse 分類・課題候補連携</h2>
              <p class="text-[11px] text-slate-500">未分類つぶやき: <strong>${esc(unclsText)}</strong>（個人メモ除外）</p>
            </div>
            <button type="button" id="muse-refresh-btn" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
              ${MUSE.loading ? '読込中…' : '🔄 更新'}
            </button>
          </div>
          <button type="button" id="muse-create-req-btn" ${MUSE.creatingReq ? 'disabled' : ''}
            class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm">
            ${MUSE.creatingReq ? '依頼を作成中…' : '📨 Museに分類を依頼（未分類つぶやき）'}
          </button>
          ${MUSE.loadError ? `<p class="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-700">${esc(MUSE.loadError)}</p>` : ''}
        </section>

        <div class="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-2xl">
          <button type="button" data-muse-tab="review" class="py-2 rounded-xl text-xs font-extrabold ${MUSE.subTab === 'review' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
            📋 候補${pendingCount ? ` (${pendingCount})` : ''}
          </button>
          <button type="button" data-muse-tab="requests" class="py-2 rounded-xl text-xs font-extrabold ${MUSE.subTab === 'requests' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
            📦 依頼${failedCount ? ` (!${failedCount})` : ''}
          </button>
          <button type="button" data-muse-tab="tokens" class="py-2 rounded-xl text-xs font-extrabold ${MUSE.subTab === 'tokens' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
            🔑 トークン
          </button>
        </div>

        ${MUSE.subTab === 'review' ? museRenderReviewTab() : ''}
        ${MUSE.subTab === 'requests' ? museRenderRequestsTab() : ''}
        ${MUSE.subTab === 'tokens' ? museRenderTokensTab() : ''}
      </div>
    `;
  },

  bind() {
    if (!isAdvisor()) return;
    if (!MUSE.loadedOnce && !MUSE.loading) {
      museLoadAll();
    }

    document.getElementById('muse-refresh-btn')?.addEventListener('click', () => museLoadAll());
    document.getElementById('muse-create-req-btn')?.addEventListener('click', () => museCreateClassifyRequest());

    document.querySelectorAll('[data-muse-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.museTab;
        if (next !== 'tokens') MUSE.newTokenPlain = null;
        MUSE.subTab = next;
        museRerender();
      });
    });

    document.querySelectorAll('[data-muse-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.sid;
        const act = btn.dataset.museAct;
        const s = (MUSE.suggestions || []).find(x => x.id === sid);
        if (!s) return;
        if (act === 'approve-task') {
          museApproveSuggestion(s, { createTask: true, edited: false });
        } else if (act === 'edit') {
          museOpenEditModal(s, false);
        } else if (act === 'approve-cat') {
          museApproveSuggestion(s, { createTask: false, edited: false });
        } else if (act === 'reject') {
          museRejectSuggestion(s);
        }
      });
    });

    document.querySelectorAll('[data-muse-retry]').forEach(btn => {
      btn.addEventListener('click', () => museRetryRequest(btn.dataset.museRetry));
    });

    document.getElementById('muse-issue-token-btn')?.addEventListener('click', () => museIssueToken());
    document.getElementById('muse-copy-token-btn')?.addEventListener('click', async () => {
      if (!MUSE.newTokenPlain?.token) return;
      try {
        await navigator.clipboard.writeText(MUSE.newTokenPlain.token);
        showToast('トークンをコピーしました', 'success');
      } catch (_) {
        showToast('コピーできませんでした。テキストを選択してコピーしてください。', 'info');
      }
    });
    document.getElementById('muse-hide-token-btn')?.addEventListener('click', () => {
      MUSE.newTokenPlain = null;
      museRerender();
    });

    document.querySelectorAll('[data-muse-revoke]').forEach(btn => {
      btn.addEventListener('click', () => museRevokeToken(btn.dataset.museRevoke, btn.dataset.museTname));
    });
  }
};

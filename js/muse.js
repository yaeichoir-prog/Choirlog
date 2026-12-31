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
  reviewingIds: new Set(),
  newTokenPlain: null,    // 発行直後のみ一時保持（画面切替でクリア）
  expandedSuggId: '',
  expandedTplId: '',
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
  MUSE.reviewingIds = new Set();
  MUSE.newTokenPlain = null;
  MUSE.expandedSuggId = '';
  MUSE.expandedTplId = '';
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
  MUSE._loadSeq = (MUSE._loadSeq || 0) + 1;
  const seq = MUSE._loadSeq;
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
        .select('id, name, token_prefix, scopes, created_at, last_used_at, revoked_at, expires_at')
        .order('created_at', { ascending: false })
        .limit(30)
    ]);

    if (tokRes.error && String(tokRes.error.message || '').includes('expires_at')) {
      const fbTok = await sb.from('muse_tokens')
        .select('id, name, token_prefix, scopes, created_at, last_used_at, revoked_at')
        .order('created_at', { ascending: false })
        .limit(30);
      tokRes.data = fbTok.data;
      tokRes.error = fbTok.error;
    }

    const firstErr = unclsRes.error || suggRes.error || reqRes.error || tokRes.error;
    if (firstErr) {
      throw firstErr;
    }
    if (seq !== MUSE._loadSeq) return;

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

    if (seq !== MUSE._loadSeq) return;
    MUSE.loadedOnce = true;
  } catch (err) {
    if (seq !== MUSE._loadSeq) return;
    console.error('[Muse load error]', err);
    MUSE.loadError = err?.message || 'Muse連携データの取得に失敗しました（マイグレーションSQL適用済みか確認してください）。';
  } finally {
    if (seq !== MUSE._loadSeq) return;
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
    // 待機中・処理中の分類依頼があれば新規作成しない（リース切れの処理中もMuseが再claimするため重複扱い）
    const { data: activeReqs, error: aErr } = await sb
      .from('muse_requests')
      .select('id, status')
      .eq('type', 'classify_posts')
      .in('status', ['pending', 'processing'])
      .limit(1);
    if (aErr) throw aErr;
    const alive = (activeReqs || [])[0];
    if (alive) {
      showToast(`分類依頼が既に${MUSE_STATUS_META[alive.status]?.label || alive.status}です。完了を待ってください`, 'info');
      MUSE.subTab = 'requests';
      await museLoadAll();
      return;
    }

    // 承認待ち候補を持つつぶやきは再依頼しない
    const { data: pendSugg } = await sb
      .from('muse_suggestions')
      .select('post_id')
      .eq('status', 'pending_review')
      .not('post_id', 'is', null)
      .limit(1000);
    const excludeIds = new Set((pendSugg || []).map(s => s.post_id).filter(Boolean));

    const { data: memos, error: mErr } = await sb
      .from('memos')
      .select('id')
      .is('muse_classified_at', null)
      .neq('scope', 'personal')
      .neq('scope', 'advisor_only')
      .order('created_at', { ascending: true })
      .limit(MUSE_BATCH_LIMIT + excludeIds.size);

    if (mErr) throw mErr;
    const ids = (memos || []).map(m => m.id).filter(id => id && !excludeIds.has(id)).slice(0, MUSE_BATCH_LIMIT);
    if (!ids.length) {
      showToast(excludeIds.size ? '未分類は候補レビュー待ちのみです（先にレビューしてください）' : '未分類はありません', 'info');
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
  MUSE.retryingReqIds = MUSE.retryingReqIds || new Set();
  if (MUSE.retryingReqIds.has(reqId)) return;
  MUSE.retryingReqIds.add(reqId);
  museRerender();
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
  } finally {
    MUSE.retryingReqIds.delete(reqId);
    museRerender();
  }
}

// ---- 候補の承認・編集承認・分類のみ承認・却下（6.2：冪等トランザクションRPC＆二重押下ロック） ----
async function museApproveSuggestion(suggestion, opts) {
  if (!sb || !isAdvisor() || !suggestion) return false;
  if (MUSE.reviewingIds.has(suggestion.id)) return false;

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

  MUSE.reviewingIds.add(suggestion.id);
  try {
    const rpcRes = await sb.rpc('review_muse_suggestion_atomic', {
      p_suggestion_id: suggestion.id,
      p_action: opts.edited ? 'edit' : 'approve',
      p_create_task: createTask,
      p_category: category,
      p_song_id: songId || null,
      p_part: part || null,
      p_task_title: taskTitle || null,
      p_task_detail: taskDetail || null
    });

    if (!rpcRes.error && rpcRes.data) {
      if (rpcRes.data.ok === false) {
        if (rpcRes.data.code === 'SONG_REQUIRED') {
          showToast('課題化する場合は関連曲を選択してください', 'info');
          museOpenEditModal(suggestion, true);
          return false;
        }
        throw new Error(rpcRes.data.error || '承認処理に失敗しました');
      }
      if (createTask && typeof refreshMilestonesAndTasks === 'function') {
        try { await refreshMilestonesAndTasks(); } catch (_) {}
      }
      if (rpcRes.data.alreadyReviewed) {
        showToast('この候補はすでにレビュー済みです', 'info');
      } else {
        showToast(createTask ? '承認して課題を作成しました' : '分類のみ承認しました', 'success');
      }
      await museLoadAll();
      return true;
    }

    if (rpcRes.error && !/review_muse_suggestion_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
      throw rpcRes.error;
    }

    // RPC未適用時のフォールバック：先に status='pending_review' 条件付き更新で二重承認を防止
    const nowIso = new Date().toISOString();
    const { data: claimed, error: sErr } = await sb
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
      .eq('id', suggestion.id)
      .eq('status', 'pending_review')
      .select('id')
      .maybeSingle();
    if (sErr) throw sErr;
    if (!claimed) {
      showToast('この候補はすでにレビュー済みです', 'info');
      await museLoadAll();
      return true;
    }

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
      if (tErr && tErr.code !== '23505') throw tErr;
    }

    if (suggestion.post_id) {
      const mRes = await sb
        .from('memos')
        .update({
          muse_category: category,
          muse_classified_at: nowIso
        })
        .eq('id', suggestion.post_id)
        .select('id');
      if (mRes.error) console.warn('[Muse memo update warn]', mRes.error);
      else assertAffectedRows(mRes, 0);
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
  } finally {
    MUSE.reviewingIds.delete(suggestion.id);
  }
}

async function museRejectSuggestion(suggestion) {
  if (!sb || !isAdvisor() || !suggestion) return;
  if (MUSE.reviewingIds.has(suggestion.id)) return;
  MUSE.reviewingIds.add(suggestion.id);
  try {
    const rpcRes = await sb.rpc('review_muse_suggestion_atomic', {
      p_suggestion_id: suggestion.id,
      p_action: 'reject',
      p_create_task: false
    });
    if (!rpcRes.error && rpcRes.data) {
      if (rpcRes.data.ok === false) throw new Error(rpcRes.data.error || '却下に失敗しました');
      showToast(rpcRes.data.alreadyReviewed ? 'この候補はすでにレビュー済みです' : '候補を却下しました', 'info');
      await museLoadAll();
      return;
    }
    if (rpcRes.error && !/review_muse_suggestion_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
      throw rpcRes.error;
    }

    const nowIso = new Date().toISOString();
    const { data: claimed, error } = await sb
      .from('muse_suggestions')
      .update({
        status: 'rejected',
        reviewed_by: currentUser?.id || null,
        reviewed_at: nowIso
      })
      .eq('id', suggestion.id)
      .eq('status', 'pending_review')
      .select('id')
      .maybeSingle();
    if (error) throw error;

    if (claimed && suggestion.post_id) {
      const hasOtherPending = (MUSE.suggestions || []).some(
        s => s && s.id !== suggestion.id && s.post_id === suggestion.post_id && s.status === 'pending_review'
      );
      if (!hasOtherPending) {
        const mRes = await sb
          .from('memos')
          .update({ muse_classified_at: nowIso })
          .eq('id', suggestion.post_id)
          .select('id');
        if (mRes.error) console.warn('[Muse reject memo update warn]', mRes.error);
        else assertAffectedRows(mRes, 0);
      }
    }

    showToast('候補を却下しました', 'info');
    await museLoadAll();
  } catch (err) {
    showToast(`却下に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.reviewingIds.delete(suggestion.id);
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
            <textarea id="muse-ed-detail" data-autogrow="1" rows="4" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">${esc(suggestion.task_detail || '')}</textarea>
          </div>
        </div>
        <div class="flex gap-2 pt-1">
          <button type="button" data-close-modal="1" class="flex-1 py-2.5 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">キャンセル</button>
          <button type="submit" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-extrabold">保存して承認</button>
        </div>
      </form>
    </div>
  `, null, { mobileFull: true });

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
    if (ok) closeModal(true);
  });
}

// ---- トークン発行・失効（6.4） ----
async function museIssueToken() {
  if (!sb || !isAdvisor() || MUSE.issuingToken) return;
  const input = document.getElementById('muse-token-name');
  const expSel = document.getElementById('muse-token-exp-days');
  const name = (input?.value || '').trim() || 'Muse';
  const expDays = Math.max(1, Math.min(730, Number(expSel?.value || 180) || 180));
  MUSE.issuingToken = true;
  museRerender();
  try {
    let { data, error } = await sb.rpc('create_muse_token', { p_name: name, p_expires_in_days: expDays });
    if (error && String(error.message || '').includes('p_expires_in_days')) {
      const fb = await sb.rpc('create_muse_token', { p_name: name });
      data = fb.data;
      error = fb.error;
    }
    if (error) throw error;
    MUSE.newTokenPlain = data;
    MUSE.newTokenCopied = false;
    showToast('新しいMuseトークンを発行しました', 'success');
    await museLoadAll();
  } catch (err) {
    showToast(`トークン発行に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.issuingToken = false;
    museRerender();
  }
}

async function museRevokeToken(tokenId, tokenName) {
  if (!sb || !isAdvisor()) return;
  MUSE.revokingTokenIds = MUSE.revokingTokenIds || new Set();
  if (MUSE.revokingTokenIds.has(tokenId)) return;
  const okRevoke = await openConfirmDialog({
    title: 'トークンを失効させますか？',
    message: `トークン「${tokenName || 'Muse'}」を失効しますか？\n失効するとこのトークンでのMuse連携は即座に401エラーになります（ChoirLog本体には影響しません）。`,
    confirmLabel: '失効させる',
    cancelLabel: 'キャンセル',
    tone: 'danger',
    stackButtons: true
  });
  if (!okRevoke) return;
  MUSE.revokingTokenIds.add(tokenId);
  museRerender();
  try {
    const { error } = await sb.rpc('revoke_muse_token', { p_token_id: tokenId });
    if (error) throw error;
    showToast('トークンを失効しました', 'info');
    await museLoadAll();
  } catch (err) {
    showToast(`失効に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.revokingTokenIds.delete(tokenId);
    museRerender();
  }
}

function museGetPendingTemplateReviews() {
  return (MUSE.requests || []).filter(r => {
    if (!r || r.type !== 'update_admin_task_template' || r.status !== 'done') return false;
    if (!r.result || typeof r.result !== 'object') return false;
    const rev = String(r.result.review_status || '');
    return rev !== 'approved' && rev !== 'rejected';
  });
}

function museNormalizeMatchTitle(str) {
  return String(str || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^(\s*【[^】]+】)+/g, '')
    .replace(/^t[-+]\d+日[〜~]当日[｜|]/i, '')
    .replace(/[\s・／/、,，。()（）［］[\]「」『』:：｜|_-]+/g, '')
    .trim();
}

function museStripIncomingSensitiveFields(it) {
  if (!it || typeof it !== 'object') return {};
  const copy = { ...it };
  copy.advisor_only = false;
  copy.visibility = 'all';
  delete copy.accounting_meta;
  delete copy.classroom_keywords;
  return copy;
}

function museMergeExtendedPropsFromBase(baseIt, incomingIt) {
  if (!baseIt) return incomingIt;
  const merged = { ...incomingIt };
  const preserveKeys = [
    'key', 'item_key', 'phase', 'phase_label', 'due_time',
    'submit_method', 'doc_status_mode', 'doc_status',
    'completion_criteria', 'attachment_location', 'attachment_target',
    'is_conditional', 'condition_type', 'assignee_roles',
    'recommended_role_label', 'action_type'
  ];
  for (const k of preserveKeys) {
    const incVal = incomingIt[k];
    const isIncEmpty = incVal === undefined || incVal === null || incVal === '' || (Array.isArray(incVal) && incVal.length === 0);
    const baseVal = baseIt[k];
    const isBasePresent = baseVal !== undefined && baseVal !== null && baseVal !== '' && !(Array.isArray(baseVal) && baseVal.length === 0);
    if (isIncEmpty && isBasePresent) {
      merged[k] = Array.isArray(baseVal) ? [...baseVal] : baseVal;
    }
  }
  if ((!Array.isArray(incomingIt.checklist) || incomingIt.checklist.length === 0) && Array.isArray(baseIt.checklist) && baseIt.checklist.length > 0) {
    merged.checklist = baseIt.checklist.map(c => ({ ...c }));
  }
  return merged;
}

function museParseTemplateProposal(reqRow) {
  const res = (reqRow?.result && typeof reqRow.result === 'object') ? reqRow.result : {};
  const payload = (reqRow?.payload && typeof reqRow.payload === 'object') ? reqRow.payload : {};
  const taskInfo = (payload.task && typeof payload.task === 'object') ? payload.task : {};
  const rawTplKey = String(res.template_key || payload.template_key || '').trim();
  const templates = typeof getEffectiveAdminTaskTemplates === 'function' ? getEffectiveAdminTaskTemplates() : [];
  let matchedTpl = rawTplKey ? templates.find(t => t.key === rawTplKey) : null;
  if (!matchedTpl && typeof inferAdminTaskTemplateKey === 'function') {
    const inferred = inferAdminTaskTemplateKey(`${taskInfo.title || ''} ${taskInfo.category || ''}`);
    matchedTpl = templates.find(t => t.key === inferred) || null;
  }
  const templateKey = matchedTpl?.key || rawTplKey || '';
  const templateLabel = matchedTpl?.label || res.template_label || rawTplKey || '対象テンプレート';
  const dateMode = matchedTpl?.dateMode || 'event';

  const fullItemsRaw = Array.isArray(res.proposed_items)
    ? res.proposed_items
    : (Array.isArray(res.items)
        ? res.items
        : (Array.isArray(res.template?.items) ? res.template.items : null));
  const addItemsRaw = Array.isArray(res.add_items)
    ? res.add_items
    : (Array.isArray(res.added_items) ? res.added_items : null);

  const normItem = (it, idx) => (typeof normalizeAdminTaskTemplateItem === 'function'
    ? normalizeAdminTaskTemplateItem(it, idx, dateMode)
    : {
        key: String(it?.key || it?.item_key || `item_${idx + 1}`),
        item_key: String(it?.item_key || it?.key || `item_${idx + 1}`),
        title: String(it?.title || '').trim(),
        offset_days: it?.offset_days != null && it?.offset_days !== '' ? Number(it.offset_days) : null,
        owner_role: String(it?.owner_role || 'leader'),
        note: String(it?.note || it?.description || '').trim(),
        require_submission: Boolean(it?.require_submission),
        submission_prompt: String(it?.submission_prompt || '').trim(),
        advisor_only: Boolean(it?.advisor_only) || String(it?.visibility || '') === 'advisor_only',
        visibility: (Boolean(it?.advisor_only) || String(it?.visibility || '') === 'advisor_only') ? 'advisor_only' : 'all'
      });

  const existingAll = Array.isArray(matchedTpl?.items)
    ? matchedTpl.items.map((it, i) => normItem(it, i)).filter(it => it.title)
    : [];
  const advisorOnlyBaseItems = existingAll.filter(it => Boolean(it.advisor_only) || it.visibility === 'advisor_only');
  const publicBaseItems = existingAll.filter(it => !(Boolean(it.advisor_only) || it.visibility === 'advisor_only'));

  const findMatchingPublicBase = (cand, usedKeys) => {
    const ck = String(cand?.item_key || cand?.key || '').trim();
    if (ck) {
      const byKey = publicBaseItems.find(b => !usedKeys.has(b.key) && String(b.item_key || b.key || '').trim() === ck);
      if (byKey) return byKey;
    }
    const cNorm = museNormalizeMatchTitle(cand?.title);
    if (!cNorm) return null;
    return publicBaseItems.find(b => !usedKeys.has(b.key) && museNormalizeMatchTitle(b.title) === cNorm) || null;
  };

  let nextPublicItems = [];
  let modeLabel = '項目更新';
  const usedBaseKeys = new Set();
  const added = [];
  const modified = [];
  const removed = [];
  const itemChangeMap = new Map();

  const recordChange = (item, baseIt) => {
    if (!baseIt) {
      added.push(item);
      itemChangeMap.set(item.key || item.title, { kind: 'added', note: '新規追加' });
      return;
    }
    const changes = [];
    if (String(baseIt.title || '').trim() !== String(item.title || '').trim()) changes.push('タイトル変更');
    const bOff = baseIt.offset_days == null ? null : Number(baseIt.offset_days);
    const nOff = item.offset_days == null ? null : Number(item.offset_days);
    if (bOff !== nOff) changes.push(`日数 ${bOff ?? 'なし'} → ${nOff ?? 'なし'}`);
    if (String(baseIt.owner_role || '') !== String(item.owner_role || '')) changes.push(`担当 ${baseIt.owner_role || '-'} → ${item.owner_role || '-'}`);
    if (Boolean(baseIt.require_submission) !== Boolean(item.require_submission)) changes.push(item.require_submission ? '提出必須ON' : '提出必須OFF');
    if (changes.length) {
      modified.push({ before: baseIt, after: item, changes });
      itemChangeMap.set(item.key || item.title, { kind: 'modified', note: changes.join(' / ') });
    }
  };

  if (fullItemsRaw && fullItemsRaw.length) {
    nextPublicItems = fullItemsRaw
      .map((rawIt, i) => {
        const cleanRaw = museStripIncomingSensitiveFields(rawIt);
        const baseIt = findMatchingPublicBase(cleanRaw, usedBaseKeys);
        if (baseIt) usedBaseKeys.add(baseIt.key);
        const mergedRaw = museMergeExtendedPropsFromBase(baseIt, cleanRaw);
        const normalized = normItem(mergedRaw, i);
        normalized.advisor_only = false;
        normalized.visibility = 'all';
        delete normalized.accounting_meta;
        delete normalized.classroom_keywords;
        if (normalized.title) recordChange(normalized, baseIt);
        return normalized;
      })
      .filter(it => it.title);
    for (const b of publicBaseItems) {
      if (!usedBaseKeys.has(b.key)) removed.push(b);
    }
    modeLabel = `公開${nextPublicItems.length}件更新${advisorOnlyBaseItems.length ? `＋顧問専用${advisorOnlyBaseItems.length}件保護` : ''}`;
  } else if (addItemsRaw && addItemsRaw.length) {
    nextPublicItems = publicBaseItems.map(b => ({ ...b }));
    addItemsRaw
      .map((rawIt, i) => {
        const cleanRaw = museStripIncomingSensitiveFields(rawIt);
        const baseIt = findMatchingPublicBase(cleanRaw, usedBaseKeys);
        if (baseIt) usedBaseKeys.add(baseIt.key);
        const mergedRaw = museMergeExtendedPropsFromBase(baseIt, cleanRaw);
        const normalized = normItem(mergedRaw, publicBaseItems.length + i);
        normalized.advisor_only = false;
        normalized.visibility = 'all';
        delete normalized.accounting_meta;
        delete normalized.classroom_keywords;
        return { normalized, baseIt };
      })
      .filter(x => x.normalized.title)
      .forEach(({ normalized, baseIt }) => {
        if (baseIt) {
          const idx = nextPublicItems.findIndex(x => x.key === baseIt.key);
          if (idx >= 0) nextPublicItems[idx] = { ...nextPublicItems[idx], ...normalized, key: nextPublicItems[idx].key };
          recordChange(normalized, baseIt);
        } else {
          nextPublicItems.push(normalized);
          recordChange(normalized, null);
        }
      });
    modeLabel = `${addItemsRaw.length}項目を追加・反映${advisorOnlyBaseItems.length ? `（顧問専用${advisorOnlyBaseItems.length}件保護）` : ''}`;
  }

  let nextItems = (fullItemsRaw?.length || addItemsRaw?.length)
    ? [...nextPublicItems, ...advisorOnlyBaseItems.map(a => ({ ...a }))]
    : [];

  if (typeof sortAdminTaskTemplateItemsByOffset === 'function') {
    nextItems = sortAdminTaskTemplateItemsByOffset(nextItems, dateMode);
  }

  return {
    reqId: reqRow.id,
    taskTitle: String(taskInfo.title || '完了した事務タスク'),
    templateKey,
    templateLabel,
    matchedTpl,
    summary: String(res.summary || res.message || '').trim(),
    rationale: String(res.rationale || res.reason || '').trim(),
    nextItems,
    modeLabel,
    diff: {
      added,
      modified,
      removed,
      keptAdvisorCount: advisorOnlyBaseItems.length,
      itemChangeMap
    },
    canApplyDirectly: Boolean(matchedTpl && nextItems.length > 0)
  };
}

async function museApplyTemplateProposal(reqId) {
  if (!sb || !isAdvisor() || !reqId) return;
  MUSE.applyingTplIds = MUSE.applyingTplIds || new Set();
  MUSE.rejectingTplIds = MUSE.rejectingTplIds || new Set();
  if (MUSE.applyingTplIds.has(reqId) || MUSE.rejectingTplIds.has(reqId)) return;
  const reqRow = (MUSE.requests || []).find(r => r.id === reqId);
  if (!reqRow) return;
  MUSE.applyingTplIds.add(reqId);
  museRerender();
  try {
    if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
      await ensureAdminTaskTemplatesLoaded(true);
    }
    const parsed = museParseTemplateProposal(reqRow);
    if (!parsed.canApplyDirectly || typeof getEffectiveAdminTaskTemplatesConfig !== 'function' || typeof saveAdminTaskTemplatesConfig !== 'function') {
      showToast('自動反映できる項目形式ではないため、テンプレ編集画面から反映してください', 'info');
      if (typeof openAdminTaskTemplateEditorModal === 'function') {
        openAdminTaskTemplateEditorModal({ selectedKey: parsed.templateKey || undefined });
      }
      return;
    }

    const cfg = JSON.parse(JSON.stringify(getEffectiveAdminTaskTemplatesConfig()));
    const target = (cfg.templates || []).find(t => t.key === parsed.templateKey);
    if (!target) {
      showToast('対象のテンプレートが見つかりません。テンプレ編集画面で確認してください', 'warn');
      return;
    }
    const curCount = Array.isArray(target.items) ? target.items.length : 0;
    const nextCount = Array.isArray(parsed.nextItems) ? parsed.nextItems.length : 0;
    const d = parsed.diff || {};
    const diffSummary = [
      d.added?.length ? `追加${d.added.length}件` : '',
      d.modified?.length ? `変更${d.modified.length}件` : '',
      d.removed?.length ? `削除${d.removed.length}件` : '',
      d.keptAdvisorCount ? `顧問専用${d.keptAdvisorCount}件保護` : ''
    ].filter(Boolean).join(' / ');
    const okApply = await openConfirmDialog({
      title: 'テンプレート更新案の反映',
      message: `テンプレート「${parsed.templateLabel}」（現在 ${curCount}件 → 更新案 ${nextCount}件${diffSummary ? `：${diffSummary}` : ''}）を反映しますか？\n※顧問専用サブタスクと拡張設定は自動保護されます。`,
      confirmLabel: '反映する',
      cancelLabel: 'キャンセル',
      tone: 'primary',
      stackButtons: true
    });
    if (!okApply) return;
    target.items = parsed.nextItems;
    if (typeof markLocalWrite === 'function') markLocalWrite();

    if (typeof splitAdminTaskTemplatesConfigForStorage !== 'function') {
      throw new Error('テンプレート分離保存ヘルパーが読み込まれていません。ページを再読み込みしてください。');
    }
    const splitPublic = splitAdminTaskTemplatesConfigForStorage(cfg, {
      includeAdvisorOnly: isAdvisor(),
      nowIso: new Date().toISOString(),
      uid: currentUser?.id || null
    });

    let atomicUsed = false;
    try {
      const rpcRes = await sb.rpc('apply_muse_template_proposal_atomic', {
        p_request_id: reqId,
        p_config: splitPublic.publicConfig,
        p_advisor_only_config: splitPublic.advisorConfig || null
      });
      if (!rpcRes.error && rpcRes.data) {
        if (rpcRes.data.ok === false) {
          throw new Error(rpcRes.data.error || 'テンプレ更新の原子保存に失敗しました');
        }
        atomicUsed = true;
        if (rpcRes.data.alreadyReviewed) {
          showToast('このテンプレ更新案は既に処理済みです', 'info');
          await museLoadAll();
          return;
        }
        if (typeof ensureAdminTaskTemplatesLoaded === 'function') {
          await ensureAdminTaskTemplatesLoaded(true);
        }
      } else if (rpcRes.error && !/apply_muse_template_proposal_atomic|does not exist|schema cache/i.test(String(rpcRes.error.message || ''))) {
        throw rpcRes.error;
      }
    } catch (rpcErr) {
      if (!/apply_muse_template_proposal_atomic|does not exist|schema cache/i.test(String(rpcErr?.message || ''))) {
        throw rpcErr;
      }
    }

    if (!atomicUsed) {
      await saveAdminTaskTemplatesConfig(cfg);
      const nowIso = new Date().toISOString();
      const nextResult = {
        ...(reqRow.result || {}),
        review_status: 'approved',
        reviewed_by: currentUser?.id || null,
        reviewed_at: nowIso
      };
      const reqRes = await sb
        .from('muse_requests')
        .update({ result: nextResult, updated_at: nowIso })
        .eq('id', reqId)
        .select('id');
      if (reqRes.error) {
        throw new Error(`テンプレートは更新されましたが、承認状態の記録に失敗しました。再読み込みして確認してください（${reqRes.error.message}）`);
      }
      assertAffectedRows(reqRes, 1, 'Muse依頼が見つからないか、更新権限がありません');
    }

    showToast(`✅ テンプレート「${parsed.templateLabel}」を更新しました！`, 'success');
    await museLoadAll();
  } catch (err) {
    console.error('[Muse template apply error]', err);
    showToast(`テンプレ更新に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.applyingTplIds.delete(reqId);
    museRerender();
  }
}

async function museRejectTemplateProposal(reqId) {
  if (!sb || !isAdvisor() || !reqId) return;
  MUSE.applyingTplIds = MUSE.applyingTplIds || new Set();
  MUSE.rejectingTplIds = MUSE.rejectingTplIds || new Set();
  if (MUSE.applyingTplIds.has(reqId) || MUSE.rejectingTplIds.has(reqId)) return;
  const reqRow = (MUSE.requests || []).find(r => r.id === reqId);
  if (!reqRow) return;
  MUSE.rejectingTplIds.add(reqId);
  try {
    const nowIso = new Date().toISOString();
    const nextResult = {
      ...(reqRow.result || {}),
      review_status: 'rejected',
      reviewed_by: currentUser?.id || null,
      reviewed_at: nowIso
    };
    const reqRes = await sb
      .from('muse_requests')
      .update({ result: nextResult, updated_at: nowIso })
      .eq('id', reqId)
      .select('id');
    assertAffectedRows(reqRes, 1, 'Muse依頼が見つからないか、更新権限がありません');
    showToast('テンプレ更新案を見送りました', 'info');
    await museLoadAll();
  } catch (err) {
    showToast(`更新に失敗しました: ${err?.message || err}`, 'error');
  } finally {
    MUSE.rejectingTplIds.delete(reqId);
    museRerender();
  }
}

// ---- 描画パーツ ----
function museRenderTemplateReviewCardsHTML(tplReviews) {
  if (!tplReviews.length) return '';
  const roleLabels = window.ADMIN_TASK_OWNER_ROLE_LABELS || {
    advisor: '顧問',
    leader: '部長・副部長',
    conductor: '学指揮',
    partLeader: 'パーリー',
    member: '担当者'
  };
  return `
    <div class="space-y-2">
      <p class="text-xs font-extrabold text-indigo-950 px-1">🧩 事務タスクテンプレート更新案（${tplReviews.length}件）</p>
      ${tplReviews.map(r => {
        const p = museParseTemplateProposal(r);
        const isOpen = MUSE.expandedTplId === r.id;
        return `
          <article class="rounded-2xl bg-white border-2 border-indigo-200 shadow-sm overflow-hidden">
            <button type="button" data-muse-toggle-tpl="${esc(r.id)}" aria-expanded="${isOpen ? 'true' : 'false'}"
              class="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-indigo-50/40 transition">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-900">🧩 テンプレ更新</span>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">📂 ${esc(p.templateLabel)}</span>
                  ${p.nextItems.length ? `<span class="text-[10px] font-bold text-slate-500">${esc(p.modeLabel)}</span>` : ''}
                </div>
                <p class="text-xs font-extrabold text-slate-900 truncate">完了タスク実績：${esc(p.taskTitle)}</p>
              </div>
              <div class="shrink-0 flex flex-col items-end gap-0.5">
                <span class="text-[10px] text-slate-500 whitespace-nowrap">${esc(museFormatDT(r.processed_at || r.updated_at || r.created_at))}</span>
                <span class="text-xs font-extrabold text-slate-500">${isOpen ? '▴' : '▾'}</span>
              </div>
            </button>
            ${isOpen ? `
              <div class="px-3.5 pb-3.5 pt-2.5 border-t border-indigo-100 space-y-2.5 bg-slate-50">
                ${p.summary ? `<div class="p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs font-bold text-indigo-950 leading-relaxed">${esc(p.summary)}</div>` : ''}
                ${p.rationale ? `<p class="text-[11px] text-slate-600 leading-relaxed"><span class="font-extrabold text-slate-700">提案理由:</span> ${esc(p.rationale)}</p>` : ''}

                ${p.diff ? `
                  <div class="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
                    ${p.diff.added?.length ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">＋追加 ${p.diff.added.length}件</span>` : ''}
                    ${p.diff.modified?.length ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">✏️変更 ${p.diff.modified.length}件</span>` : ''}
                    ${p.diff.removed?.length ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">－削除 ${p.diff.removed.length}件</span>` : ''}
                    ${p.diff.keptAdvisorCount ? `<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-800">🔒顧問専用 ${p.diff.keptAdvisorCount}件保護</span>` : ''}
                  </div>
                ` : ''}

                ${p.nextItems.length ? `
                  <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 max-h-56 overflow-y-auto">
                    <p class="text-[10px] font-extrabold text-slate-600">📋 反映後のテンプレート項目（${p.nextItems.length}件）</p>
                    ${p.nextItems.map(it => {
                      const offText = typeof formatTemplateOffsetLabel === 'function'
                        ? formatTemplateOffsetLabel(it.offset_days)
                        : (it.offset_days == null ? '期限なし' : `${it.offset_days}日`);
                      const chg = p.diff?.itemChangeMap?.get(it.key || it.title) || null;
                      const isAdvIt = Boolean(it.advisor_only || it.visibility === 'advisor_only');
                      return `
                        <div class="p-2 rounded-xl bg-white border ${chg?.kind === 'added' ? 'border-emerald-300' : (chg?.kind === 'modified' ? 'border-amber-300' : 'border-slate-200')} space-y-0.5">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            ${isAdvIt ? '<span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 text-[9px] font-extrabold">🔒 顧問専用保護</span>' : ''}
                            ${chg ? `<span class="px-1.5 py-0.5 rounded ${chg.kind === 'added' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'} text-[9px] font-extrabold">${esc(chg.note)}</span>` : ''}
                            <span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 text-[9px] font-extrabold">⏱️ ${esc(offText)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-violet-50 text-violet-800 text-[9px] font-extrabold">👤 ${esc(roleLabels[it.owner_role] || '担当者')}</span>
                            ${it.require_submission ? '<span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 text-[9px] font-extrabold">📝 提出</span>' : ''}
                          </div>
                          <p class="text-xs font-extrabold text-slate-900 break-words">${esc(it.title)}</p>
                          ${it.note ? `<p class="text-[10px] text-slate-500 break-words">${esc(it.note)}</p>` : ''}
                        </div>
                      `;
                    }).join('')}
                    ${p.diff?.removed?.length ? `
                      <div class="pt-1.5 border-t border-rose-200/80 space-y-1">
                        <p class="text-[10px] font-extrabold text-rose-700">削除される公開項目（${p.diff.removed.length}件）</p>
                        ${p.diff.removed.map(rem => `<p class="text-[10px] text-rose-600 line-through break-words">・${esc(rem.title)}</p>`).join('')}
                      </div>
                    ` : ''}
                  </div>
                ` : `
                  <pre class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-[10px] text-slate-700 overflow-x-auto whitespace-pre-wrap">${esc(JSON.stringify(r.result, null, 2))}</pre>
                `}

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                  ${p.canApplyDirectly ? `
                    <button type="button" data-muse-tpl-act="apply" data-rid="${esc(r.id)}"
                      class="py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
                      ✅ 承認してテンプレ更新
                    </button>
                  ` : ''}
                  <button type="button" data-muse-tpl-act="editor" data-tpl-key="${esc(p.templateKey)}"
                    class="py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-[11px] font-extrabold">
                    ✏️ テンプレ編集画面を開く
                  </button>
                  <button type="button" data-muse-tpl-act="reject" data-rid="${esc(r.id)}"
                    class="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
                    ✕ 見送る
                  </button>
                </div>
              </div>
            ` : ''}
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function museRenderReviewTab() {
  if (MUSE.loading && !MUSE.loadedOnce) {
    return `<div role="status" class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-600"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>候補を読み込み中…</div>`;
  }
  const tplReviews = museGetPendingTemplateReviews();
  const list = MUSE.suggestions || [];
  if (!list.length && !tplReviews.length) {
    return `
      <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-1.5">
        <p class="text-xs font-extrabold text-slate-700">レビュー待ちの候補はありません</p>
        <p class="text-[11px] text-slate-500">「Museに分類を依頼」または事務タスクの「全タスク終了＆Museにテンプレ更新依頼」後、処理完了するとここへ届きます。</p>
      </div>
    `;
  }

  return `<div class="space-y-2">${museRenderTemplateReviewCardsHTML(tplReviews)}${list.map(s => {
    const memo = s.post_id ? MUSE.memoMap.get(s.post_id) : null;
    const prof = memo?.author_id ? MUSE.profileMap.get(memo.author_id) : null;
    const authorPart = prof?.part || memo?.target_part || '';
    const confPct = Math.round(Number(s.confidence || 0) * 100);
    const isLowConf = Number(s.confidence || 0) < MUSE_CONFIDENCE_THRESHOLD;
    const songTitle = museSongTitle(s.song_id || memo?.song_id || '');
    const isOpen = MUSE.expandedSuggId === s.id;
    const headline = String(s.task_title || memo?.raw_text || '(内容なし)').replace(/\s+/g, ' ').trim();

    return `
      <article class="rounded-2xl bg-white border ${isLowConf ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200'} shadow-sm overflow-hidden">
        <button type="button" data-muse-toggle-sugg="${esc(s.id)}" aria-expanded="${isOpen ? 'true' : 'false'}"
          class="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50/80 transition">
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-1">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-800 border border-indigo-200">${esc(museCatLabel(s.category))}</span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold border ${isLowConf ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}">${isLowConf ? '⚠️ ' : ''}${confPct}%</span>
              ${s.is_task_candidate ? '<span class="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-violet-100 text-violet-900">📌 課題候補</span>' : '<span class="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-600">分類のみ</span>'}
              ${songTitle ? `<span class="text-[10px] font-bold text-indigo-700 truncate">🎼 ${esc(songTitle)}</span>` : ''}
            </div>
            <p class="text-xs font-extrabold text-slate-900 truncate">${esc(headline)}</p>
          </div>
          <div class="shrink-0 flex flex-col items-end gap-0.5">
            <span class="text-[10px] text-slate-500 whitespace-nowrap">${esc(museFormatDT(s.created_at))}</span>
            <span class="text-xs font-extrabold text-slate-500">${isOpen ? '▴' : '▾'}</span>
          </div>
        </button>

        ${isOpen ? `
          <div class="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 space-y-2.5 bg-slate-50">
            <div class="p-3 rounded-2xl bg-white border border-slate-200 space-y-1">
              <div class="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500">
                <span>💬 元のつぶやき</span>
                ${authorPart ? `<span class="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-slate-700">${esc(authorPart)}</span>` : ''}
                ${songTitle ? `<span class="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200 text-indigo-700">🎼 ${esc(songTitle)}</span>` : ''}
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

            <div class="space-y-2 pt-1">
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button type="button" data-muse-act="approve-task" data-sid="${esc(s.id)}" ${MUSE.reviewingIds.has(s.id) ? 'disabled' : ''}
                  class="min-h-[44px] py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold disabled:opacity-50">✅ 承認して課題化</button>
                <button type="button" data-muse-act="edit" data-sid="${esc(s.id)}" ${MUSE.reviewingIds.has(s.id) ? 'disabled' : ''}
                  class="min-h-[44px] py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-extrabold disabled:opacity-50">✏️ 編集して承認</button>
                <button type="button" data-muse-act="approve-cat" data-sid="${esc(s.id)}" ${MUSE.reviewingIds.has(s.id) ? 'disabled' : ''}
                  class="min-h-[44px] py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold disabled:opacity-50">🏷️ 分類のみ承認</button>
              </div>
              <div class="pt-2 border-t border-slate-200 flex justify-end">
                <button type="button" data-muse-act="reject" data-sid="${esc(s.id)}" ${MUSE.reviewingIds.has(s.id) ? 'disabled' : ''}
                  class="w-full sm:w-auto min-h-[44px] py-2 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold disabled:opacity-50">✕ この候補を却下</button>
              </div>
            </div>
          </div>
        ` : ''}
      </article>
    `;
  }).join('')}</div>`;
}

function museRenderRequestsTab() {
  if (MUSE.loading && !MUSE.loadedOnce) {
    return `<div role="status" class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-600"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>依頼履歴を読み込み中…</div>`;
  }
  const list = MUSE.requests || [];
  if (!list.length) {
    return `<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">依頼履歴はまだありません</div>`;
  }
  return `<div class="space-y-2">${list.map(r => {
    const meta = MUSE_STATUS_META[r.status] || { label: r.status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    const isTplReq = r.type === 'update_admin_task_template';
    let titleLabel = '';
    if (isTplReq) {
      const count = Array.isArray(r.payload?.task?.subtasks) ? r.payload.task.subtasks.length : 0;
      titleLabel = `🧩 テンプレ更新依頼：${r.payload?.task?.title || '事務タスク'}（工程 ${count}件）`;
    } else if (r.type === 'consolidate_tasks') {
      const count = Array.isArray(r.payload?.post_ids) ? r.payload.post_ids.length : (Number(r.payload?.count) || 0);
      titleLabel = `🧹 課題化・重複整理依頼（対象 ${count}件）`;
    } else if (r.type === 'suggest_milestones') {
      const sTitle = r.payload?.song_title || museSongTitle(r.payload?.song_id || '') || '対象曲';
      const tCnt = Number(r.payload?.task_count) || (Array.isArray(r.payload?.tasks) ? r.payload.tasks.length : 0);
      titleLabel = `🚩 マイルストーン提案依頼：${sTitle}（課題 ${tCnt}件）`;
    } else if (r.type === 'analyze_competition') {
      const eCnt = Array.isArray(r.payload?.event_ids) ? r.payload.event_ids.length : 0;
      titleLabel = `📊 過年度大会・講評傾向分析（対象 ${eCnt}回）`;
    } else {
      const count = Array.isArray(r.payload?.post_ids) ? r.payload.post_ids.length : 0;
      titleLabel = `💭 つぶやき分類（対象 ${count}件）`;
    }
    const revStatus = isTplReq && r.status === 'done' && r.result ? String(r.result.review_status || 'pending_review') : '';
    const revBadge = revStatus === 'approved'
      ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">反映済</span>'
      : (revStatus === 'rejected'
          ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-extrabold">見送り</span>'
          : (revStatus ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">候補タブで確認待ち</span>' : ''));
    const compSummary = (r.type === 'analyze_competition' && r.status === 'done' && r.result)
      ? String(r.result.summary || r.result.overview || r.result.analysis?.overview || '').trim()
      : '';
    return `
      <div class="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0 flex-wrap">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${meta.cls}">${esc(meta.label)}</span>
            <span class="text-xs font-extrabold text-slate-900 truncate">${esc(titleLabel)}</span>
            ${revBadge}
          </div>
          ${r.status === 'failed' ? `<button type="button" data-muse-retry="${esc(r.id)}" class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-extrabold shrink-0">🔄 再試行</button>` : ''}
        </div>
        <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
          <span>作成: ${esc(museFormatDT(r.created_at))}</span>
          ${r.processed_at ? `<span>完了: ${esc(museFormatDT(r.processed_at))}</span>` : ''}
          <span class="font-mono text-[9px] text-slate-500">ID: ${esc(r.id.slice(0, 8))}</span>
        </div>
        ${compSummary ? `<div class="p-2.5 rounded-xl bg-violet-50/70 border border-violet-200 text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed">${esc(compSummary)}</div>` : ''}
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
        <div class="flex flex-wrap gap-2">
          <label for="muse-token-name" class="sr-only">トークンラベル</label>
          <input id="muse-token-name" type="text" maxlength="60" placeholder="ラベル（例: Muse本番用）"
            class="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold">
          <select id="muse-token-exp-days" aria-label="トークン有効期限"
            class="px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 shrink-0">
            <option value="90">有効 90日</option>
            <option value="180" selected>有効 180日（推奨）</option>
            <option value="365">有効 365日</option>
          </select>
          <button type="button" id="muse-issue-token-btn" ${MUSE.issuingToken ? 'disabled' : ''}
            class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0 disabled:opacity-50">${MUSE.issuingToken ? '発行中...' : '発行する'}</button>
        </div>
      </div>

      ${plain ? `
        <div class="p-4 rounded-3xl bg-amber-50 border-2 border-amber-400 space-y-2">
          <p class="text-xs font-extrabold text-amber-950">⚠️ トークンを発行しました（この画面を離れると再表示できません）</p>
          <code aria-label="発行されたAPIトークン" class="block p-2.5 rounded-xl bg-white border border-amber-300 font-mono text-[11px] text-slate-900 break-all select-all">${esc(plain.token)}</code>
          <div class="flex flex-col-reverse sm:flex-row sm:items-center gap-2.5 pt-1">
            <button type="button" id="muse-hide-token-btn" class="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-extrabold">閉じる</button>
            <button type="button" id="muse-copy-token-btn" class="w-full sm:flex-1 min-h-[44px] py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-extrabold">📋 トークンをコピー</button>
          </div>
        </div>
      ` : ''}

      <div class="space-y-2">
        ${(MUSE.loading && !MUSE.loadedOnce)
          ? '<div role="status" class="p-5 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-600"><span class="inline-block w-4 h-4 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin mr-1.5 align-middle"></span>トークンを読み込み中…</div>'
          : (tokens.length ? tokens.map(t => {
          const isExpired = !t.revoked_at && Boolean(t.expires_at && new Date(t.expires_at).getTime() <= Date.now());
          const active = !t.revoked_at && !isExpired;
          const badgeLabel = t.revoked_at ? '失効済' : (isExpired ? '期限切れ' : '有効');
          const badgeCls = active
            ? 'bg-emerald-100 text-emerald-900'
            : (isExpired ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-600');
          return `
            <div class="p-3.5 rounded-2xl bg-white border ${active ? 'border-slate-200' : 'border-slate-200 opacity-60'} shadow-sm flex items-center justify-between gap-2">
              <div class="min-w-0 space-y-0.5">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeCls}">${badgeLabel}</span>
                  <span class="text-xs font-extrabold text-slate-900 truncate">${esc(t.name)}</span>
                  <code class="text-[10px] text-slate-500">${esc(t.token_prefix)}</code>
                </div>
                <p class="text-[10px] text-slate-500">
                  発行: ${esc(museFormatDT(t.created_at))} ／ 最終利用: ${esc(museFormatDT(t.last_used_at))}
                  ${t.expires_at ? ` ／ 期限: ${esc(museFormatDT(t.expires_at))}` : ''}
                  ${t.revoked_at ? ` ／ 失効: ${esc(museFormatDT(t.revoked_at))}` : ''}
                </p>
              </div>
              ${!t.revoked_at ? `<button type="button" data-muse-revoke="${esc(t.id)}" data-muse-tname="${esc(t.name)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold shrink-0">失効</button>` : ''}
            </div>
          `;
        }).join('') : '<div class="p-5 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">発行済みトークンはありません</div>')}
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

    const pendingCount = (MUSE.suggestions || []).length + museGetPendingTemplateReviews().length;
    const activeReqCount = (MUSE.requests || []).filter(r => r.status === 'pending' || r.status === 'processing').length;
    const failedCount = (MUSE.requests || []).filter(r => r.status === 'failed').length;
    const reqBadge = `${activeReqCount ? ` 進行${activeReqCount}` : ''}${failedCount ? ` !${failedCount}` : ''}`;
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

        <div role="tablist" aria-label="Muse連携メニュー" class="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-2xl">
          <button type="button" role="tab" aria-selected="${MUSE.subTab === 'review' ? 'true' : 'false'}" data-muse-tab="review" class="min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold ${MUSE.subTab === 'review' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
            📋 候補${pendingCount ? ` (${pendingCount})` : ''}
          </button>
          <button type="button" role="tab" aria-selected="${MUSE.subTab === 'requests' ? 'true' : 'false'}" data-muse-tab="requests" class="min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold ${MUSE.subTab === 'requests' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
            📦 依頼${esc(reqBadge)}
          </button>
          <button type="button" role="tab" aria-selected="${MUSE.subTab === 'tokens' ? 'true' : 'false'}" data-muse-tab="tokens" class="min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold ${MUSE.subTab === 'tokens' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}">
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
    if (!MUSE.loadedOnce && !MUSE.loading && !MUSE.loadError) {
      museLoadAll();
    }

    document.getElementById('muse-refresh-btn')?.addEventListener('click', () => museLoadAll());
    document.getElementById('muse-create-req-btn')?.addEventListener('click', () => museCreateClassifyRequest());

    document.querySelectorAll('[data-muse-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.museTab;
        if (next !== 'tokens') MUSE.newTokenPlain = null;
        MUSE.subTab = next;
        if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(false);
        museRerender();
      });
    });

    document.querySelectorAll('[data-muse-toggle-sugg]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.museToggleSugg || '';
        MUSE.expandedSuggId = (MUSE.expandedSuggId === id) ? '' : id;
        museRerender();
      });
    });

    document.querySelectorAll('[data-muse-toggle-tpl]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.museToggleTpl || '';
        MUSE.expandedTplId = (MUSE.expandedTplId === id) ? '' : id;
        museRerender();
      });
    });

    document.querySelectorAll('[data-muse-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const sid = btn.dataset.sid;
        const act = btn.dataset.museAct;
        const s = (MUSE.suggestions || []).find(x => x.id === sid);
        if (!s) return;
        if (act === 'approve-task') {
          const ok = await openConfirmDialog({
            title: '候補を承認して課題化',
            message: `「${s.task_title || '（タイトル未設定）'}」を承認して課題一覧へ追加しますか？`,
            confirmLabel: '承認して課題化',
            cancelLabel: 'キャンセル',
            tone: 'primary'
          });
          if (!ok) return;
          museApproveSuggestion(s, { createTask: true, edited: false });
        } else if (act === 'edit') {
          museOpenEditModal(s, false);
        } else if (act === 'approve-cat') {
          const ok = await openConfirmDialog({
            title: '分類のみ承認',
            message: '課題は作成せず、分類タグ・曲紐付けのみ反映しますか？',
            confirmLabel: '分類のみ承認',
            cancelLabel: 'キャンセル',
            tone: 'primary'
          });
          if (!ok) return;
          museApproveSuggestion(s, { createTask: false, edited: false });
        } else if (act === 'reject') {
          const ok = await openConfirmDialog({
            title: '候補を却下',
            message: 'この分類・課題候補を却下しますか？',
            confirmLabel: '却下する',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          });
          if (!ok) return;
          museRejectSuggestion(s);
        }
      });
    });

    document.querySelectorAll('[data-muse-tpl-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.museTplAct;
        const rid = btn.dataset.rid || '';
        MUSE.applyingTplIds = MUSE.applyingTplIds || new Set();
        MUSE.rejectingTplIds = MUSE.rejectingTplIds || new Set();
        if (act === 'apply' && rid) {
          if (MUSE.applyingTplIds.has(rid) || MUSE.rejectingTplIds.has(rid)) return;
          btn.disabled = true;
          try { await museApplyTemplateProposal(rid); } finally { if (btn.isConnected) btn.disabled = false; }
        } else if (act === 'reject' && rid) {
          if (MUSE.applyingTplIds.has(rid) || MUSE.rejectingTplIds.has(rid)) return;
          btn.disabled = true;
          try {
            const ok = await openConfirmDialog({
              title: 'テンプレ更新案を見送る',
              message: 'このテンプレート更新案を見送りますか？',
              confirmLabel: '見送る',
              cancelLabel: 'キャンセル',
              tone: 'danger',
              stackButtons: true
            });
            if (!ok) return;
            await museRejectTemplateProposal(rid);
          } finally {
            if (btn.isConnected) btn.disabled = false;
          }
        } else if (act === 'editor') {
          const tplKey = btn.dataset.tplKey || '';
          if (typeof openAdminTaskTemplateEditorModal === 'function') {
            openAdminTaskTemplateEditorModal({ selectedKey: tplKey || undefined });
          } else {
            showToast('テンプレ編集機能を読み込めませんでした', 'error');
          }
        }
      });
    });

    document.querySelectorAll('[data-muse-retry]').forEach(btn => {
      btn.addEventListener('click', () => withButtonLock(btn, () => museRetryRequest(btn.dataset.museRetry)));
    });

    document.getElementById('muse-issue-token-btn')?.addEventListener('click', () => museIssueToken());
    document.getElementById('muse-copy-token-btn')?.addEventListener('click', async () => {
      if (!MUSE.newTokenPlain?.token) return;
      try {
        await navigator.clipboard.writeText(MUSE.newTokenPlain.token);
        MUSE.newTokenCopied = true;
        showToast('トークンをコピーしました', 'success');
      } catch (_) {
        showToast('コピーできませんでした。テキストを選択してコピーしてください。', 'info');
      }
    });
    document.getElementById('muse-hide-token-btn')?.addEventListener('click', async () => {
      if (MUSE.newTokenPlain && !MUSE.newTokenCopied) {
        const okClose = await openConfirmDialog({
          title: 'トークンをまだコピーしていません',
          message: '閉じるとこのトークン文字列は再表示できなくなります。このまま閉じますか？',
          confirmLabel: 'コピーせずに閉じる',
          cancelLabel: '戻ってコピーする',
          tone: 'danger',
          stackButtons: true
        });
        if (!okClose) return;
      }
      MUSE.newTokenPlain = null;
      MUSE.newTokenCopied = false;
      museRerender();
    });

    document.querySelectorAll('[data-muse-revoke]').forEach(btn => {
      btn.addEventListener('click', () => withButtonLock(btn, () => museRevokeToken(btn.dataset.museRevoke, btn.dataset.museTname)));
    });
  }
};

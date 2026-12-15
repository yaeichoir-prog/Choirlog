// ChoirLog つぶやき：観点タグ・AI自動分割・分割プレビュー/編集モーダル・タグ絞り込み
const MEMO_TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];

function memoTagsOf(m) { return Array.isArray(m?.tags) ? m.tags.filter(t => MEMO_TAGS.includes(t)) : []; }

function memoMatchesTagFilter(m) {
  const f = ui.memoTagFilter || [];
  if (!f.length) return true;
  return memoTagsOf(m).some(t => f.includes(t));
}

/** カード内のタグバッジ（タップで絞り込み切替・タグ無しは何も出さない） */
function memoTagBadgesHTML(m) {
  const tags = memoTagsOf(m);
  if (!tags.length) return '';
  const f = ui.memoTagFilter || [];
  return `<div class="flex flex-wrap gap-1">${tags.map(t => `
    <button type="button" data-memo-tag="${esc(t)}" class="px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${f.includes(t) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-indigo-50 text-indigo-800 border-indigo-200'}">#${esc(t)}</button>`).join('')}</div>`;
}

// ---- マイルストーン：つぶやきからAIが自動グループ分けした課題一覧 ----
function memoGoalGroupsHTML(songId) {
  const list = (db.memos || []).filter(m => m.song_id === songId && (m.milestone_group || !m.analyzed_at) && m.scope !== 'personal' && m.status !== 'deleted');
  if (!list.length) return '';
  const map = new Map();
  const PENDING = '未分類（AI仕分け待ち）';
  list.forEach(m => { const g = m.milestone_group || PENDING; if (!map.has(g)) map.set(g, []); map.get(g).push(m); });
  const groups = [...map.entries()].sort((a, b) => (a[0] === PENDING) - (b[0] === PENDING) || b[1].length - a[1].length);
  return `<section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2 shadow-sm">
    <h3 class="text-xs font-extrabold text-slate-900">🤖 つぶやきからの自動課題グループ</h3>
    ${groups.map(([g, ms]) => `<details class="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
      <summary class="text-xs font-extrabold text-slate-800 cursor-pointer">🚩 ${esc(g)} <span class="text-[10px] text-slate-500">(${ms.length}件)</span></summary>
      <ul class="mt-2 space-y-1.5">${ms.map(m => `<li class="text-[11px] text-slate-700"><span class="font-bold">${esc(m.goal_text || m.summary || m.raw_text)}</span>${m.goal_text ? `<br><span class="text-slate-400">元: ${esc(m.raw_text)}</span>` : ''}${m.section && m.section !== '全体' ? ` <span class="text-slate-400">（${esc(m.section)}）</span>` : ''}</li>`).join('')}</ul>
    </details>`).join('')}
  </section>`;
}

function memoEditBtnHTML(m) {
  if (!canDeleteMemo(m)) return '';
  return `<button type="button" data-edit-memo="${esc(m.id)}" class="px-2 py-1 rounded-xl text-[10px] font-extrabold text-indigo-600 hover:bg-indigo-50">✏️ 編集</button>`;
}

/** 一覧上部：横スクロールのタグ絞り込みチップ */
function memoTagFilterBarHTML() {
  const f = ui.memoTagFilter || [];
  const chip = (label, val, on) => `<button type="button" data-memo-tag="${esc(val)}" class="shrink-0 px-3 py-1.5 rounded-full text-[11px] font-extrabold border ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200'}">${esc(label)}</button>`;
  return `<div class="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style="scrollbar-width:none">${chip('すべて', '__all__', !f.length)}${MEMO_TAGS.map(t => chip(t, t, f.includes(t))).join('')}</div>`;
}

const MEMO_EMPTY_FILTER_HTML = '<div class="md:col-span-2 p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">該当するつぶやきがありません</div>';

// ---- 投稿後の裏処理（AI分類・分割 → 課題化 → マイルストーン反映） ----
const __bgMemoQueue = [];
let __bgMemoDraining = false;

function triggerBackgroundMemoProcessing(rows, explicitPart = false) {
  if (!sb || !Array.isArray(rows) || !rows.length) return false;
  const targets = rows.filter(r =>
    r && r.id && r.kind === 'song' && String(r.raw_text || '').trim().length >= 3 && !/^🎙️/.test(String(r.raw_text || '').trim())
  );
  if (!targets.length) return false;
  __bgMemoQueue.push({
    memoIds: targets.map(r => r.id),
    explicitPartIds: explicitPart ? targets.map(r => r.id) : []
  });
  void __drainBgMemoQueue();
  return true;
}

async function __drainBgMemoQueue() {
  if (__bgMemoDraining) return;
  __bgMemoDraining = true;
  let anyUpdated = false;
  try {
    while (__bgMemoQueue.length) {
      const batch = __bgMemoQueue.shift();
      if (!batch?.memoIds?.length || !sb) continue;
      try {
        const { data, error } = await sb.functions.invoke('gemini-assist', {
          body: {
            mode: 'process_memo_bg',
            memo_ids: batch.memoIds,
            parts: memoPartOptions(),
            explicit_part_ids: batch.explicitPartIds
          }
        });
        if (error || !data?.ok) {
          console.warn('[process_memo_bg]', error || data?.error);
          continue;
        }
        if ((data.processed || 0) > 0 || (data.tasks_created || 0) > 0 || (data.tasks_merged || 0) > 0 || (data.milestones_created || 0) > 0) {
          anyUpdated = true;
        }
      } catch (err) {
        console.warn('[process_memo_bg] catch', err);
      }
    }
    if (anyUpdated && sb) {
      try {
        const [memRes] = await Promise.all([
          sb.from('memos').select('*').order('created_at', { ascending: false }).limit(500),
          typeof refreshMilestonesAndTasks === 'function' ? refreshMilestonesAndTasks() : Promise.resolve()
        ]);
        if (!memRes.error && Array.isArray(memRes.data)) {
          db.memos = memRes.data;
        }
        const activeTag = document.activeElement?.tagName;
        const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
        const hasModal = !!(document.getElementById('modal-root')?.innerHTML?.trim());
        if (!isTyping && !hasModal && typeof renderView === 'function') {
          renderView();
        }
      } catch (e) {
        console.warn('[process_memo_bg sync]', e);
      }
    }
  } finally {
    __bgMemoDraining = false;
  }
}

// ---- AI分割 ----
function memoPartOptions() {
  return [...new Set([...PARTS, ...Object.values(ALL_GROUP_PARTS).flat()])];
}

async function splitMemoWithAI(text, groups) {
  const res = await invokeGeminiAssist(
    { mode: 'split_memo', text, parts: memoPartOptions(), groups: groups || [] },
    { cooldownMs: 3000, minInputLength: 6, inputText: text, allowManualFallback: true }
  );
  if (!res.ok) throw new Error(res.error || 'AI分割を一時的に利用できませんでした。');
  const data = res.data;
  return (data.items || []).map(it => ({
    measure: Number.isFinite(Number(it.measure)) && Number(it.measure) >= 1 ? Math.floor(Number(it.measure)) : null,
    content: String(it.content || '').trim(),
    part: memoPartOptions().includes(it.part) ? it.part : '',
    tags: (it.tags || []).filter(t => MEMO_TAGS.includes(t)).slice(0, 2),
    goal_text: String(it.goal_text || '').trim(),
    group: String(it.group || '').trim()
  })).filter(it => it.content);
}

/**
 * 投稿前のAI分割。戻り値: { cancel:true } | { items:null }（元のまま） | { items:[{keep:true,tags}] }（1件・タグのみ付与） | { items:[...] }（分割）
 */
async function resolveMemoSplit(raw) {
  // 極端に短い入力はAPIを呼ばずそのまま投稿（無駄撃ち・課金防止）
  if (String(raw || '').trim().length < 6) return { items: null };
  let items;
  try {
    items = await splitMemoWithAI(raw);
    if (!items.length) throw new Error('結果が空です');
  } catch (err) {
    console.warn('[split_memo]', err);
    showToast(err?.message || 'AI分割を一時的に利用できませんでした。そのまま投稿できます。', 'warn');
    return window.confirm('AI分割を一時的に利用できませんでした。元の内容のまま投稿しますか？') ? { items: null } : { cancel: true };
  }
  if (items.length === 1) return { items: [{ keep: true, tags: items[0].tags, part: items[0].part }] };
  const res = await openMemoEditorModal({
    title: `✂️ ${items.length}件に分割しました（内容を確認）`,
    items, allowDelete: true, mode: 'split', withPart: ui.recDraftScope !== 'personal'
  });
  if (res.action === 'cancel') return { cancel: true };
  if (res.action === 'raw') return { items: null };
  return { items: res.items };
}

/** パート指定あり→パート向け、指定なし→全体（個人メモ・ユーザーが明示選択したパート公開は維持） */
function memoPartPatch(r, part, explicitPart = ui.recDraftScope === 'part') {
  if (r.scope === 'personal') return {};
  if (part) return { scope: 'part', target_part: part };
  if (r.scope === 'part' && explicitPart) return {};
  return { scope: 'all', target_part: '全体' };
}

/** 作成済みrowsに分割結果を展開する（曲のつぶやき行のみ。音源は先頭1件にだけ付与） */
function expandMemoRowsWithSplit(rows, items) {
  if (!items || !items.length) return rows;
  const out = [];
  rows.forEach(r => {
    if (r.kind !== 'song') { out.push(r); return; }
    if (items[0].keep) { out.push({ ...r, ...memoPartPatch(r, items[0].part), tags: items[0].tags }); return; }
    items.forEach((it, i) => {
      const n = it.measure;
      out.push({
        ...r,
        ...memoPartPatch(r, it.part),
        id: genId('memo'),
        section: n ? `${n}小節〜` : '全体',
        measure_num: n || 9999,
        raw_text: it.content,
        summary: it.content,
        tags: it.tags,
        audio_url: i === 0 ? r.audio_url : '',
        audio_name: i === 0 ? r.audio_name : ''
      });
    });
  });
  return out;
}

// ---- 共通エディタモーダル（分割プレビュー／編集） ----
function openMemoEditorModal({ title, items, allowDelete, mode, noMeasure, withPart, withSong }) {
  return new Promise(resolve => {
    const state = items.map(it => ({ measure: it.measure ?? null, content: it.content || '', tags: [...(it.tags || [])], part: it.part || '', song_id: it.song_id || '' }));
    const wrap = document.createElement('div');
    wrap.className = 'fixed inset-0 z-[58] bg-black/50 flex items-end sm:items-center justify-center';
    document.body.appendChild(wrap);
    const close = r => { wrap.remove(); resolve(r); };

    const draw = () => {
      wrap.innerHTML = `
        <div class="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-xl">
          <div class="px-4 pt-4 pb-2 text-sm font-extrabold text-slate-900">${esc(title)}</div>
          <div class="flex-1 overflow-y-auto px-3 pb-2 space-y-2">
            ${state.map((it, i) => `
              <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50 space-y-2" data-idx="${i}">
                <div class="flex items-center gap-2">
                  ${noMeasure ? '' : `<label class="text-[11px] font-extrabold text-slate-600 shrink-0">小節
                    <input type="number" min="1" inputmode="numeric" data-f="measure" value="${it.measure ?? ''}" placeholder="全体" class="ml-1 w-20 px-2 py-1 rounded-lg border border-slate-300 text-xs"></label>`}
                  <div class="flex-1"></div>
                  ${allowDelete ? `<button type="button" data-del="${i}" class="text-[11px] font-extrabold text-rose-500">🗑️ 削除</button>` : ''}
                </div>
                ${withSong ? `<label class="block text-[11px] font-extrabold text-slate-600">曲目
                  <select data-f="song_id" class="ml-1 max-w-[70%] px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white">
                    ${(db.songs || []).filter(s => s.active !== false || s.id === it.song_id).map(s => `<option value="${esc(s.id)}" ${it.song_id === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
                  </select></label>` : ''}
                ${withPart ? `<label class="block text-[11px] font-extrabold text-slate-600">対象
                  <select data-f="part" class="ml-1 px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white">
                    <option value="">全体向け</option>
                    ${[...new Set([...memoPartOptions(), ...(it.part ? [it.part] : [])])].map(p => `<option value="${esc(p)}" ${it.part === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
                  </select></label>` : ''}
                <div class="flex flex-wrap gap-1.5">
                  ${MEMO_TAGS.map(t => `<button type="button" data-mtag-toggle="${i}:${esc(t)}" class="px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${it.tags.includes(t) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300'}">${esc(t)}</button>`).join('')}
                </div>
                <textarea data-f="content" rows="3" class="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs">${esc(it.content)}</textarea>
              </div>`).join('') || '<p class="text-xs text-slate-500 text-center py-6">項目がありません</p>'}
          </div>
          <div class="p-3 border-t border-slate-200 space-y-2">
            <button type="button" id="mem-save" class="w-full py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-40" ${state.length ? '' : 'disabled'}>${mode === 'split' ? `この内容で保存（${state.length}件）` : '保存'}</button>
            ${mode === 'split' ? '<button type="button" id="mem-raw" class="w-full py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">分割せず元のまま1件で投稿</button>' : ''}
            <button type="button" id="mem-cancel" class="w-full py-2 rounded-2xl text-slate-500 text-xs font-extrabold">キャンセル</button>
          </div>
        </div>`;
      wrap.querySelectorAll('[data-idx]').forEach(card => {
        const i = Number(card.dataset.idx);
        card.querySelector('[data-f="measure"]')?.addEventListener('input', e => {
          const n = parseInt(e.target.value, 10);
          state[i].measure = Number.isFinite(n) && n >= 1 ? n : null;
        });
        card.querySelector('[data-f="content"]').addEventListener('input', e => { state[i].content = e.target.value; });
        card.querySelector('[data-f="part"]')?.addEventListener('change', e => { state[i].part = e.target.value; });
        card.querySelector('[data-f="song_id"]')?.addEventListener('change', e => { state[i].song_id = e.target.value; });
      });
      wrap.querySelectorAll('[data-mtag-toggle]').forEach(b => b.addEventListener('click', () => {
        const [i, t] = b.dataset.mtagToggle.split(':');
        const tags = state[Number(i)].tags;
        const at = tags.indexOf(t);
        if (at >= 0) tags.splice(at, 1); else tags.push(t);
        draw();
      }));
      wrap.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { state.splice(Number(b.dataset.del), 1); draw(); }));
      wrap.querySelector('#mem-save').addEventListener('click', () => {
        const out = state.filter(it => it.content.trim()).map(it => ({ ...it, content: it.content.trim() }));
        if (!out.length) { showToast('本文を入力してください', 'warn'); return; }
        close({ action: 'save', items: out });
      });
      wrap.querySelector('#mem-raw')?.addEventListener('click', () => close({ action: 'raw' }));
      wrap.querySelector('#mem-cancel').addEventListener('click', () => close({ action: 'cancel' }));
    };
    draw();
  });
}

async function openMemoEditModal(id) {
  const m = (db.memos || []).find(x => x.id === id);
  if (!m || !sb || !canDeleteMemo(m)) return;
  const isEx = m.kind === 'exercise' || m.scope === 'exercise';
  const cur = parseMeasureInfo(m.section).num;
  const res = await openMemoEditorModal({
    title: '✏️ つぶやきを編集',
    items: [{ measure: !isEx && cur !== 9999 ? cur : null, content: m.summary || m.raw_text || '', tags: memoTagsOf(m), part: m.scope === 'part' ? (m.target_part || '') : '', song_id: m.song_id || '' }],
    allowDelete: false, mode: 'edit', noMeasure: isEx, withPart: !isEx && m.scope !== 'personal', withSong: !isEx && !!m.song_id
  });
  if (res.action !== 'save') return;
  const it = res.items[0];
  const patch = { raw_text: it.content, summary: it.content, tags: it.tags };
  // 本文が変わったら目標文・グループをリセットし、次の定期仕分けで再解析する
  if (it.content !== (m.summary || m.raw_text || '')) Object.assign(patch, { goal_text: '', milestone_group: '', analyzed_at: null });
  if (!isEx && it.song_id && it.song_id !== m.song_id) patch.song_id = it.song_id;
  if (!isEx) { patch.section = it.measure ? `${it.measure}小節〜` : '全体'; patch.measure_num = it.measure || 9999; }
  if (!isEx && m.scope !== 'personal') {
    patch.scope = it.part ? 'part' : 'all';
    patch.target_part = it.part || '全体';
  }
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const { error } = await sb.from('memos').update(patch).eq('id', id);
  if (error) { showToast(error.message, 'error'); return; }
  Object.assign(m, patch);
  renderView();
  showToast('✏️ つぶやきを更新しました', 'success');
}

// ---- タグ・編集ボタンのイベント委譲（再描画後の再バインド不要） ----
document.addEventListener('click', e => {
  const tagBtn = e.target.closest?.('[data-memo-tag]');
  if (tagBtn) {
    e.stopPropagation();
    const t = tagBtn.dataset.memoTag;
    const cur = ui.memoTagFilter || [];
    ui.memoTagFilter = t === '__all__' ? [] : (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]);
    ui.voicesVisibleLimit = 40;
    renderView();
    return;
  }
  const editBtn = e.target.closest?.('[data-edit-memo]');
  if (editBtn) {
    e.stopPropagation();
    openMemoEditModal(editBtn.dataset.editMemo);
  }
});

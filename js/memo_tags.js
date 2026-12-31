// ChoirLog つぶやき：観点タグ・ローカル自動分類・編集モーダル・タグ絞り込み
const MEMO_TAGS = ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];

const MEMO_TAG_RULES = [
  { tag: '発声', re: /(ブレス|息|支え|横隔膜|共鳴|響き|声区|ファルセット|裏声|地声|頭声|胸声|喉|開け|脱力|声量|ハミング|リップロール|タングトリル|ロングトーン|姿勢|体幹|換声点|声質|倍音|ビブラート)/i },
  { tag: '音程', re: /(音程|ピッチ|ぶら下が|上ず|低[いくけ]|高[いくけ]|フラット|シャープ|ハーモニー|ハモ|和声|和音|純正律|ユニゾン|跳躍|半音|全音|音取り|音ズレ|音ずれ|ズレ|ずれ|3度|5度|オクターブ)/i },
  { tag: 'リズム', re: /(リズム|テンポ|拍[子感]?|アインザッツ|縦[のを]|揃[えうい]|休符|付点|シンコペ|走[るりっ]|もた[るれ]|遅れ|早[いく]|速[いく]|入り|切り|タイミング|メトロノーム|拍頭|弱起|アウフタクト)/i },
  { tag: '言葉', re: /(言葉|発音|子音|母音|ディクション|語尾|語頭|滑舌|歌詞|テキスト|フレーズ終わり|濁音|鼻濁音|くっきり|はっきり|日本語|ラテン語|ドイツ語|英語|促音|撥音|さ行|た行|か行)/i },
  { tag: '表現', re: /(表現|強弱|ダイナミクス|クレッシェンド|デクレッシェンド|ディミヌエンド|フォルテ|ピアノ|メゾ|スフォルツァンド|フレージング|フレーズ|レガート|スタッカート|テヌート|アクセント|ニュアンス|感情|表情|音楽性|盛り上|抑揚|歌い方|場面|情景|pp|ff|mf|mp|cresc|dim)/i }
];

function memoPartOptions() {
  const grpParts = (typeof ALL_GROUP_PARTS === 'object' && ALL_GROUP_PARTS)
    ? Object.values(ALL_GROUP_PARTS).flat()
    : [];
  const baseParts = Array.isArray(typeof PARTS !== 'undefined' ? PARTS : null) ? PARTS : [];
  return [...new Set([...baseParts, ...grpParts, '女声', '男声'])];
}

/** つぶやき本文から6分類タグをローカル辞書で即時自動判定（最大2件、該当なしは「その他」） */
function detectMemoTagsLocally(text) {
  const s = String(text || '').trim();
  if (!s) return ['その他'];
  const hit = [];
  for (const rule of MEMO_TAG_RULES) {
    if (rule.re.test(s)) {
      hit.push(rule.tag);
      if (hit.length >= 2) break;
    }
  }
  return hit.length ? hit : ['その他'];
}

/** つぶやき本文から明示されたパート名を長い名称優先で即時抽出 */
function detectMemoPartLocally(text) {
  const s = String(text || '');
  if (!s) return '';
  const cands = memoPartOptions().sort((a, b) => b.length - a.length);
  return cands.find(pt => pt && s.includes(pt)) || '';
}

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
  return `<div class="flex flex-wrap gap-1.5">${tags.map(t => `
    <button type="button" data-memo-tag="${esc(t)}" class="min-h-[36px] sm:min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${f.includes(t) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-indigo-50 text-indigo-800 border-indigo-200'}">#${esc(t)}</button>`).join('')}</div>`;
}

// ---- 過去の課題グループ表示（既存の milestone_group 付き公開データのみ表示） ----
function memoGoalGroupsHTML(songId) {
  const list = (db.memos || []).filter(m => isMemoQuotableToSharedPlan(m) && m.song_id === songId && m.milestone_group);
  if (!list.length) return '';
  const map = new Map();
  list.forEach(m => { const g = m.milestone_group; if (!map.has(g)) map.set(g, []); map.get(g).push(m); });
  const groups = [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  return `<section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2 shadow-sm">
    <h3 class="text-xs font-extrabold text-slate-900">🚩 つぶやき課題グループ</h3>
    ${groups.map(([g, ms]) => `<details class="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
      <summary class="text-xs font-extrabold text-slate-800 cursor-pointer">🚩 ${esc(g)} <span class="text-[10px] text-slate-500">(${ms.length}件)</span></summary>
      <ul class="mt-2 space-y-1.5">${ms.map(m => `<li class="text-[11px] text-slate-700"><span class="font-bold">${esc(m.goal_text || m.summary || m.raw_text)}</span>${m.goal_text ? `<br><span class="text-slate-500">元: ${esc(m.raw_text)}</span>` : ''}${m.section && m.section !== '全体' ? ` <span class="text-slate-500">（${esc(m.section)}）</span>` : ''}</li>`).join('')}</ul>
    </details>`).join('')}
  </section>`;
}

function canEditMemoItem(m) {
  if (!m) return false;
  if (m.scope === 'personal' || m.scope === 'advisor_only') return canDeleteMemo(m);
  return canDeleteMemo(m) || (typeof canManageMemo === 'function' && canManageMemo(m));
}

function memoEditBtnHTML(m) {
  if (!canEditMemoItem(m)) return '';
  return `<button type="button" data-edit-memo="${esc(m.id)}" class="min-h-[40px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold text-indigo-600 hover:bg-indigo-50">✏️ 編集</button>`;
}

/** 一覧上部：横スクロールのタグ絞り込みチップ */
function memoTagFilterBarHTML() {
  const f = ui.memoTagFilter || [];
  const chip = (label, val, on) => `<button type="button" data-memo-tag="${esc(val)}" class="shrink-0 min-h-[40px] px-3 py-1.5 rounded-full text-[11px] font-extrabold border transition ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'}">${esc(label)}</button>`;
  return `<div class="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1" style="scrollbar-width:none">${chip('すべて', '__all__', !f.length)}${MEMO_TAGS.map(t => chip(t, t, f.includes(t))).join('')}</div>`;
}

const MEMO_EMPTY_FILTER_HTML = '<div class="md:col-span-2 p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500">該当するつぶやきがありません</div>';

// ---- 共通エディタモーダル（編集） ----
function normalizeEditedMemoSection(secInput, content) {
  const raw = String(secInput || '').trim();
  if (!raw || raw === '全体') return detectSection(content, '');
  if (/^\d+$/.test(raw)) return `${parseInt(raw, 10)}小節〜`;
  if (/^\d+\s*[〜~\-ー]\s*\d+$/.test(raw)) return `${raw.replace(/\s+/g, '')}小節`;
  return raw;
}

function openMemoEditorModal({ title, items, allowDelete, mode, noMeasure, withPart, withSong, onSave = null }) {
  return new Promise(resolve => {
    const state = items.map(it => ({
      section: it.section !== undefined ? String(it.section || '') : (it.measure != null ? `${it.measure}小節〜` : ''),
      content: it.content || '',
      tags: [...(it.tags || [])],
      part: it.part || '',
      song_id: it.song_id || ''
    }));
    const initialSnapshot = JSON.stringify(state);
    let isSaving = false;
    const prevFocused = document.activeElement || null;
    const wrap = document.createElement('div');
    wrap.id = 'memo-editor-overlay';
    wrap.className = 'fixed inset-0 z-[58] bg-black/50 flex items-end sm:items-center justify-center overscroll-contain';
    wrap.style.zIndex = 'var(--z-memo-editor, 58)';
    document.body.appendChild(wrap);
    if (typeof lockBodyScroll === 'function') lockBodyScroll('memo-editor');
    if (typeof ensureModalA11yKeyListener === 'function') ensureModalA11yKeyListener();
    const close = r => {
      wrap.remove();
      if (typeof unlockBodyScroll === 'function') unlockBodyScroll('memo-editor');
      if (prevFocused && prevFocused.isConnected && typeof prevFocused.focus === 'function') {
        try { prevFocused.focus({ preventScroll: true }); } catch (_) {}
      }
      resolve(r);
    };
    const requestCancel = async () => {
      if (isSaving) return;
      let dirty = false;
      try { dirty = JSON.stringify(state) !== initialSnapshot; } catch (_) {}
      if (dirty) {
        const ok = await openConfirmDialog({ title: '未保存の変更', message: '編集中の内容を破棄して閉じますか？', confirmLabel: '破棄して閉じる', cancelLabel: '編集を続ける', tone: 'danger', stackButtons: true });
        if (!ok) return;
      }
      close({ action: 'cancel' });
    };
    wrap._memoEditorCancel = () => { requestCancel(); };
    wrap.addEventListener('click', e => { if (e.target === wrap) requestCancel(); });

    const draw = () => {
      wrap.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="memo-editor-title" tabindex="-1" class="w-full sm:max-w-lg max-h-[min(92dvh,var(--vvh,92dvh))] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-xl overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
          <div class="px-4 pt-4 pb-2 flex items-center justify-between gap-2">
            <span id="memo-editor-title" class="text-sm font-extrabold text-slate-900 truncate">${esc(title)}</span>
            <button type="button" id="mem-close-x" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold shrink-0 flex items-center justify-center">×</button>
          </div>
          <div class="flex-1 overflow-y-auto overscroll-contain px-3 pb-2 space-y-2">
            ${state.map((it, i) => `
              <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50 space-y-2" data-idx="${i}">
                <div class="flex items-center gap-2 flex-wrap">
                  ${noMeasure ? '' : `<label for="mem-sec-${i}" class="text-[11px] font-extrabold text-slate-600 flex-1 min-w-0 flex items-center gap-1.5"><span class="shrink-0">箇所</span>
                    <input id="mem-sec-${i}" type="text" data-f="section" value="${esc(it.section)}" placeholder="全体（例: 24〜32小節 / 練習番号B）" class="w-full min-w-0 px-2.5 py-2 rounded-lg border border-slate-300 text-base lg:text-xs bg-white"></label>`}
                  ${noMeasure ? '<div class="flex-1"></div>' : ''}
                  ${allowDelete ? `<button type="button" data-del="${i}" class="min-h-[44px] px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-extrabold text-rose-700 shrink-0">🗑️ 削除</button>` : ''}
                </div>
                ${withSong ? `<label for="mem-song-${i}" class="block text-[11px] font-extrabold text-slate-600 space-y-1"><span>曲目</span>
                  <select id="mem-song-${i}" data-f="song_id" class="w-full min-w-0 px-2.5 py-2 rounded-lg border border-slate-300 text-base lg:text-xs bg-white">
                    <option value="" ${!it.song_id ? 'selected' : ''}>（曲未指定）</option>
                    ${(db.songs || []).filter(s => s.active !== false || s.id === it.song_id).map(s => `<option value="${esc(s.id)}" ${it.song_id === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
                  </select></label>` : ''}
                ${withPart ? `<label for="mem-part-${i}" class="block text-[11px] font-extrabold text-slate-600 space-y-1"><span>対象</span>
                  <select id="mem-part-${i}" data-f="part" class="w-full min-w-0 px-2.5 py-2 rounded-lg border border-slate-300 text-base lg:text-xs bg-white">
                    <option value="">全体向け</option>
                    ${[...new Set([...memoPartOptions(), ...(it.part ? [it.part] : [])])].map(p => `<option value="${esc(p)}" ${it.part === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
                  </select></label>` : ''}
                <div class="flex flex-wrap gap-1.5">
                  ${MEMO_TAGS.map(t => `<button type="button" data-mtag-toggle="${i}:${esc(t)}" class="min-h-[38px] px-2.5 py-1.5 rounded-full text-[11px] font-extrabold border ${it.tags.includes(t) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300'}">${esc(t)}</button>`).join('')}
                </div>
                <textarea id="mem-content-${i}" aria-label="本文" data-f="content" data-autogrow="1" rows="4" class="w-full min-w-0 px-2.5 py-2 rounded-lg border border-slate-300 text-base lg:text-xs leading-relaxed">${esc(it.content)}</textarea>
              </div>`).join('') || '<p class="text-xs text-slate-500 text-center py-6">項目がありません</p>'}
          </div>
          <div class="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 space-y-2 bg-white">
            <button type="button" id="mem-save" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-40" ${state.length ? '' : 'disabled'}>${mode === 'split' ? `この内容で保存（${state.length}件）` : '保存'}</button>
            ${mode === 'split' ? '<button type="button" id="mem-raw" class="w-full min-h-[44px] py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">分割せず元のまま1件で投稿</button>' : ''}
            <button type="button" id="mem-cancel" class="w-full min-h-[44px] py-2 rounded-2xl text-slate-500 text-xs font-extrabold">キャンセル</button>
          </div>
        </div>`;
      wrap.querySelectorAll('[data-idx]').forEach(card => {
        const i = Number(card.dataset.idx);
        card.querySelector('[data-f="section"]')?.addEventListener('input', e => {
          state[i].section = e.target.value;
        });
        card.querySelector('[data-f="content"]').addEventListener('input', e => { state[i].content = e.target.value; });
        card.querySelector('[data-f="part"]')?.addEventListener('change', e => { state[i].part = e.target.value; });
        card.querySelector('[data-f="song_id"]')?.addEventListener('change', e => { state[i].song_id = e.target.value; });
      });
      wrap.querySelectorAll('[data-mtag-toggle]').forEach(b => b.addEventListener('click', () => {
        if (isSaving) return;
        const [i, t] = b.dataset.mtagToggle.split(':');
        const tags = state[Number(i)].tags;
        const at = tags.indexOf(t);
        if (at >= 0) tags.splice(at, 1); else tags.push(t);
        draw();
      }));
      wrap.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
        if (isSaving) return;
        const idx = Number(b.dataset.del);
        const target = state[idx];
        if (target && String(target.content || '').trim()) {
          const ok = await openConfirmDialog({ title: '項目の削除', message: 'この項目を削除しますか？', confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
          if (!ok) return;
        }
        state.splice(idx, 1);
        draw();
      }));
      wrap.querySelector('#mem-save').addEventListener('click', async () => {
        if (isSaving) return;
        const out = state.filter(it => it.content.trim()).map(it => ({ ...it, content: it.content.trim() }));
        if (!out.length) { showToast('本文を入力してください', 'warn'); return; }
        if (typeof onSave === 'function') {
          isSaving = true;
          const saveBtn = wrap.querySelector('#mem-save');
          const cancelBtn = wrap.querySelector('#mem-cancel');
          const rawBtn = wrap.querySelector('#mem-raw');
          const origLabel = saveBtn ? saveBtn.textContent : '保存';
          const setControlsDisabled = dis => {
            wrap.querySelectorAll('[data-mtag-toggle], [data-del], [data-f], #mem-save, #mem-cancel, #mem-raw').forEach(el => {
              el.disabled = dis;
            });
          };
          setControlsDisabled(true);
          if (saveBtn) saveBtn.textContent = '保存中...';
          try {
            const ok = await onSave(out);
            if (ok === false) {
              isSaving = false;
              setControlsDisabled(false);
              if (saveBtn) saveBtn.textContent = origLabel;
              return;
            }
          } catch (err) {
            isSaving = false;
            setControlsDisabled(false);
            if (saveBtn) saveBtn.textContent = origLabel;
            showToast(`保存エラー：${err?.message || err}`, 'error');
            return;
          }
        }
        close({ action: 'save', items: out });
      });
      wrap.querySelector('#mem-raw')?.addEventListener('click', () => { if (isSaving) return; close({ action: 'raw' }); });
      wrap.querySelector('#mem-cancel').addEventListener('click', () => requestCancel());
      wrap.querySelector('#mem-close-x')?.addEventListener('click', () => requestCancel());
      if (typeof bindAutoGrowTextareas === 'function') bindAutoGrowTextareas(wrap);
      requestAnimationFrame(() => {
        const dlg = wrap.querySelector('[role="dialog"]');
        if (dlg && !wrap.contains(document.activeElement)) {
          try { dlg.focus({ preventScroll: true }); } catch (_) {}
        }
      });
    };
    draw();
  });
}

async function openMemoEditModal(id) {
  const m = (db.memos || []).find(x => x.id === id);
  if (!m || !sb || !canEditMemoItem(m)) return;
  if (m.kind === 'event' && typeof openEventRecordEditModal === 'function') {
    openEventRecordEditModal(id);
    return;
  }
  const isEx = m.kind === 'exercise' || m.scope === 'exercise';
  const initSection = (!isEx && m.section && m.section !== '全体') ? String(m.section) : '';
  let appliedPatch = null;
  const res = await openMemoEditorModal({
    title: '✏️ つぶやきを編集',
    items: [{ section: initSection, content: m.summary || m.raw_text || '', tags: memoTagsOf(m), part: m.scope === 'part' ? (m.target_part || '') : '', song_id: m.song_id || '' }],
    allowDelete: false, mode: 'edit', noMeasure: isEx, withPart: !isEx && m.scope !== 'personal' && m.scope !== 'advisor_only', withSong: !isEx,
    onSave: async items => {
      const it = items[0];
      const resolvedTags = Array.isArray(it.tags) && it.tags.length ? it.tags.filter(t => MEMO_TAGS.includes(t)) : detectMemoTagsLocally(it.content);
      const patch = { raw_text: it.content, summary: it.content, tags: resolvedTags, analyzed_at: new Date().toISOString() };
      const songChanged = !isEx && (it.song_id || '') !== (m.song_id || '');
      if (songChanged) patch.song_id = it.song_id || '';
      // 本文や対象曲が変わったら次の課題整理・AI仕分け対象に戻す
      if ((it.content !== (m.summary || m.raw_text || '') || songChanged) && m.kind !== 'event' && m.scope !== 'advisor_only') {
        Object.assign(patch, { is_processed_to_task: false, processed_at: null });
      }
      if (!isEx) {
        const nextSec = normalizeEditedMemoSection(it.section, it.content);
        patch.section = nextSec || '全体';
        patch.measure_num = parseMeasureInfo(patch.section).num || 9999;
      }
      if (!isEx && m.scope !== 'personal' && m.scope !== 'advisor_only') {
        patch.scope = it.part ? 'part' : 'all';
        patch.target_part = it.part || '全体';
      }
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data: updatedRows, error } = await sb.from('memos').update(patch).eq('id', id).select('id');
      if (error) {
        showToast(`保存エラー：${error.message}`, 'error');
        return false;
      }
      if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
        showToast('権限不足または対象が見つからないため保存できませんでした', 'error');
        return false;
      }
      appliedPatch = patch;
      return true;
    }
  });
  if (res.action !== 'save' || !appliedPatch) return;
  Object.assign(m, appliedPatch);
  if (typeof invalidateTasksUnprocessedCount === 'function') invalidateTasksUnprocessedCount();
  if (typeof rerenderSongSubtabOrFull === 'function' && ui.tab === 'songs') rerenderSongSubtabOrFull();
  else renderView();
  showToast('✏️ つぶやきを更新しました', 'success');
}

// ---- タグ・編集ボタンのイベント委譲（再描画後の再バインド不要） ----
document.addEventListener('click', e => {
  const tagBtn = e.target.closest?.('[data-memo-tag]');
  if (tagBtn) {
    e.stopPropagation();
    const inModal = Boolean(tagBtn.closest('#modal-overlay'));
    const t = tagBtn.dataset.memoTag;
    const cur = ui.memoTagFilter || [];
    ui.memoTagFilter = t === '__all__' ? [] : (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]);
    ui.voicesVisibleLimit = 40;
    if (inModal && typeof closeModal === 'function') closeModal();
    if (typeof rerenderSongSubtabOrFull === 'function' && ui.tab === 'songs') rerenderSongSubtabOrFull();
    else renderView();
    return;
  }
  const editBtn = e.target.closest?.('[data-edit-memo]');
  if (editBtn) {
    e.stopPropagation();
    const id = editBtn.dataset.editMemo;
    if (editBtn.closest('#modal-overlay') && typeof closeModal === 'function') closeModal();
    openMemoEditModal(id);
  }
});

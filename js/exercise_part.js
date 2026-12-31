/** ChoirLog Exercise & Part Practice Module */
// ============================================================================
// ChoirLog 機能モジュール：今日の発声作成（ライブラリタブ直結）＆ パート練習作成 [v18]
// ============================================================================
// 配置先：js/exercise_part.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. 画面①：🤸 今日の発声を作る（発声・体操担当・学指揮・顧問）
// ----------------------------------------------------------------------------

function ensureExDraft() {
  const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
  ui.exDraftsByDate = ui.exDraftsByDate || {};
  if (!ui.exDraft || ui.exDraft.date !== today) {
    if (ui.exDraftsByDate[today]) {
      ui.exDraft = ui.exDraftsByDate[today];
      return ui.exDraft;
    }
    const ex = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
    try {
      const savedRaw = localStorage.getItem(`choirlog_draft_ex_${today}`);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        const dbUpd = String(ex?.updated_at || '');
        if (parsed && parsed.date === today && Array.isArray(parsed.items) && (!parsed.baseUpdatedAt || !dbUpd || parsed.baseUpdatedAt === dbUpd)) {
          ui.exDraft = { ...parsed, _dirty: true };
          ui.exDraftsByDate[today] = ui.exDraft;
          return ui.exDraft;
        }
      }
    } catch (_) {}
    const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
    const baseItems = (ex && Array.isArray(ex.items) && ex.items.length)
      ? ex.items.map(it => ({ ...it }))
      : [{ id: genId('exi'), menuId: catalog[0]?.id || 'ex_stretch', name: catalog[0]?.label || '', point: '' }];
    ui.exDraft = { date: today, baseUpdatedAt: ex?.updated_at || '', _dirty: false, items: baseItems };
  }
  ui.exDraftsByDate[today] = ui.exDraft;
  return ui.exDraft;
}

let _exDraftSaveTimer = null;
function scheduleSaveExDraft(draft) {
  if (!draft || !draft.date) return;
  draft._dirty = true;
  clearTimeout(_exDraftSaveTimer);
  _exDraftSaveTimer = setTimeout(() => {
    try { localStorage.setItem(`choirlog_draft_ex_${draft.date}`, JSON.stringify(draft)); } catch (_) {}
  }, 450);
}

function syncExerciseFormToState() {
  const draft = ensureExDraft();
  const cards = document.querySelectorAll('.cex-card');
  if (!cards.length) return draft;
  const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
  draft.items = Array.from(cards).map(card => {
    const menuId = card.querySelector('.cex-menu')?.value || '';
    const point = card.querySelector('.cex-point')?.value.trim() || '';
    if (menuId.startsWith('__custom__:')) {
      return { id: genId('exi'), menuId: '', name: menuId.replace('__custom__:', ''), point };
    }
    const cat = catalog.find(c => c.id === menuId);
    return { id: genId('exi'), menuId, name: cat?.label || '発声・体操', point };
  });
  scheduleSaveExDraft(draft);
  return draft;
}

function renderCreateExerciseView() {
  const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
  const isActualToday = today === getTodayISO();
  const dateWord = isActualToday ? '今日' : formatJPDate(today);
  const dp = typeof getPlanByDate === 'function' ? getPlanByDate(today) : getTodayPlan();
  const ex = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
  const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
  const draft = ensureExDraft();
  const items = draft.items;
  const subTab = ui.createExerciseSubTab || 'edit';
  const libCount = (db.voiceLibrary || []).length;
  const isOffToday = typeof isEffectiveOffDay === 'function' && isEffectiveOffDay(today);
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const todayWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';

  return `
    <div class="space-y-3.5 animate-fade">
      ${typeof renderPracticeDateSelectorHTML === 'function' ? renderPracticeDateSelectorHTML(today, { accent: 'emerald', showExerciseDot: true, modeLabel: '発声作成の対象日' }) : ''}
      <!-- 時間枠＆種目数サマリー -->
      <section class="p-3 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-sm flex items-center justify-between gap-2 flex-wrap">
        <div class="min-w-0">
          <p class="text-[10px] font-bold text-emerald-100">${esc(dateWord)}の体操・発声時間枠</p>
          <p class="text-sm font-extrabold mt-0.5 truncate">${isOffToday && !dp.exercise_time_range ? '🌿 定休日／練習お休み中' : `🕒 ${esc(dp.exercise_time_range || '時間枠未指定')}`}</p>
        </div>
        <span class="px-2.5 py-1 rounded-xl bg-white/15 text-[11px] font-extrabold shrink-0 whitespace-nowrap">${items.length}種目</span>
      </section>

      ${isOffToday ? `
        <div class="p-3 rounded-2xl ${isExplicitOff ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'} border text-[11px] font-bold leading-relaxed">
          ${isExplicitOff
            ? '⚠️ 本日の全体予定は「🌿 練習休み（OFF）」に設定されています。練習ありに変更する場合は「📝 今日の練習予定を作る」から時間枠を切り替えてください。'
            : `🌿 本日（${esc(todayWd)}曜）は通常の定休日です。<strong>例外・臨時練習がある日</strong>はこのまま発声メニューを作成・保存すると当日の練習計画に反映されます。`}
        </div>
      ` : ''}

      <!-- モバイル・タブレット縦画面専用：ページ内切替タブ（メニュー作成 ⇔ 参考資料ライブラリ） -->
      <div class="lg:hidden grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm sticky sticky-below-header z-20">
        <button type="button" data-cex-sub="edit"
          class="cex-subtab-btn py-2 px-2 rounded-xl text-xs font-extrabold transition ${subTab === 'edit' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          🤸 メニュー作成 (${items.length}種目)
        </button>
        <button type="button" data-cex-sub="library"
          class="cex-subtab-btn py-2 px-2 rounded-xl text-xs font-extrabold transition ${subTab === 'library' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          📚 参考資料ライブラリ (${libCount})
        </button>
      </div>

      <!-- PC・iPad横画面では左にメニュー作成・右に参考資料ライブラリを並列表示 -->
      <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start">
        <section class="${subTab === 'library' ? 'hidden ' : ''}lg:block lg:col-span-6 lg:sticky lg:top-20 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 min-w-0">
              <h2 class="text-sm font-extrabold text-slate-900 truncate">🤸 ${esc(dateWord)}の発声メニュー</h2>
              ${statusBadge(ex.status)}
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <button type="button" id="cex-copy-prev-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold whitespace-nowrap">📋 前回</button>
              <button type="button" id="ai-ex-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-extrabold whitespace-nowrap">✨ 提案</button>
              <button type="button" id="open-cat-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold whitespace-nowrap">⚙️ 種目</button>
              <button type="button" id="cex-reset-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-extrabold whitespace-nowrap">↺ 戻す</button>
            </div>
          </div>

          ${ex.advisor_comment ? `
            <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950 whitespace-pre-wrap break-words">
              🏫 顧問コメント：${esc(ex.advisor_comment)}
            </div>
          ` : ''}

          <form id="cex-form" class="space-y-3">
            <div id="cex-items-wrap" class="space-y-2">
              ${items.map((it, idx) => {
                const inCatalog = catalog.some(c => c.id === it.menuId || c.label === it.name);
                return `
                  <div class="cex-card p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                    <div class="flex items-center justify-between">
                      <span class="text-[10px] font-extrabold text-emerald-900">種目 #${idx + 1}</span>
                      ${items.length > 1 ? `<button type="button" data-cex-del="${idx}" class="cex-del-btn min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-extrabold text-rose-700">削除</button>` : ''}
                    </div>
                    <select class="cex-menu w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-extrabold">
                      ${(!inCatalog && it.name) ? `<option value="__custom__:${esc(it.name)}" selected>📚 ${esc(it.name)}</option>` : ''}
                      ${catalog.map(c => `<option value="${esc(c.id)}" ${it.menuId === c.id || it.name === c.label ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
                    </select>
                    <input type="text" class="cex-point w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs" value="${esc(it.point || '')}" placeholder="意識するポイント（任意）">
                  </div>
                `;
              }).join('')}
            </div>

            <div class="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
              <button type="button" id="cex-add-btn" class="py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold">＋ 種目を追加</button>
              <button type="button" data-cex-sub="library" class="lg:hidden cex-subtab-btn py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold">📚 資料から選ぶ</button>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button type="submit" data-cexmode="draft" class="cex-sub-btn py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold">💾 下書き</button>
              <button type="submit" data-cexmode="${canPublishDirectly() ? 'approved' : 'pending'}" class="cex-sub-btn py-3 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-md">
                ${canPublishDirectly() ? '✅ 承認・公開' : '📨 顧問へ申請'}
              </button>
            </div>
          </form>
        </section>

        <div class="${subTab !== 'library' ? 'hidden ' : ''}lg:block lg:col-span-6">
          ${typeof renderLibraryView === 'function'
            ? renderLibraryView({ embedded: true })
            : '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-500 space-y-2"><p>ライブラリモジュール（js/library.js）を読み込み中です…</p><button type="button" id="cex-reload-lib-btn" class="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold">🔄 再読込</button></div>'}
        </div>
      </div>
    </div>
  `;
}

function openExerciseCatalogModal() {
  const catalog = [...(db.catalog.length ? db.catalog : DEFAULT_CATALOG)];
  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-sm font-extrabold text-slate-900">⚙️ 発声・体操 種目リスト編集</h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="flex gap-1.5">
        <input id="cat-new-label" type="text" placeholder="新しい種目名（例：🦄 ユニコーン）" class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        <button type="button" id="cat-add-btn" class="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shrink-0">＋追加</button>
      </div>
      <div id="cat-list-wrap" class="space-y-1.5 max-h-60 overflow-y-auto"></div>
    </div>
  `, root => {
    const wrap = root.querySelector('#cat-list-wrap');
    const ensureCatalogSeededInDb = async currentList => {
      if (db.catalogFromDb) return true;
      const seedRows = currentList.map((c, i) => ({
        id: c.id || genId('excat'),
        label: c.label,
        default_min: c.default_min || 5,
        sort_order: c.sort_order || (i + 1)
      }));
      if (seedRows.length) {
        const { error } = await sb.from('exercise_catalog').upsert(seedRows);
        if (error) throw error;
      }
      db.catalogFromDb = true;
      return true;
    };

    const drawList = () => {
      wrap.innerHTML = catalog.map((c, idx) => `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <span class="text-xs font-bold text-slate-800 truncate">${idx + 1}. ${esc(c.label)}</span>
          ${catalog.length > 1 ? `<button type="button" data-cat-del="${esc(c.id)}" class="cat-del-btn min-h-[44px] px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-extrabold shrink-0">削除</button>` : ''}
        </div>
      `).join('');
      wrap.querySelectorAll('.cat-del-btn').forEach(b => b.addEventListener('click', async () => {
        if (!sb) return;
        const id = b.dataset.catDel;
        const targetItem = catalog.find(x => x.id === id);
        const ok = await openConfirmDialog({
          title: '種目を削除',
          message: `「${targetItem?.label || 'この種目'}」を共有リストから削除しますか？`,
          confirmLabel: '削除する',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
        b.disabled = true;
        try {
          if (!db.catalogFromDb) {
            const remaining = catalog.filter(x => x.id !== id);
            await ensureCatalogSeededInDb(remaining);
          } else {
        const delRes = await sb.from('exercise_catalog').delete().eq('id', id).select('id');
        assertAffectedRows(delRes, 1, '種目が見つからないか、削除権限がありません');
          }
          const idx = catalog.findIndex(x => x.id === id);
          if (idx >= 0) catalog.splice(idx, 1);
          db.catalog = [...catalog];
          drawList();
          renderView();
          showToast('種目を削除しました', 'info');
        } catch (err) {
          b.disabled = false;
          showToast(`削除エラー：${err?.message || err}`, 'error');
        }
      }));
    };
    drawList();

    root.querySelector('#cat-add-btn').addEventListener('click', async e => {
      if (!sb) return;
      const addBtn = e.currentTarget;
      const inp = root.querySelector('#cat-new-label');
      const label = inp.value.trim();
      if (!label) return;
      const row = { id: genId('excat'), label, default_min: 5, sort_order: catalog.length + 1 };
      addBtn.disabled = true;
      try {
        if (!db.catalogFromDb) {
          await ensureCatalogSeededInDb([...catalog, row]);
        } else {
          const { error } = await sb.from('exercise_catalog').insert(row);
          if (error) { showToast(error.message, 'error'); return; }
        }
        catalog.push(row);
        db.catalog = [...catalog];
        inp.value = '';
        drawList();
        renderView();
        showToast(`「${label}」を追加しました`, 'success');
      } catch (err) {
        showToast(`追加エラー：${err?.message || err}`, 'error');
      } finally {
        addBtn.disabled = false;
      }
    });
  }, {
    mobileFull: true,
    beforeClose: () => {
      const val = String(document.getElementById('cat-new-label')?.value || '').trim();
      if (!val) return true;
      return openConfirmDialog({ title: '未保存の種目名', message: '入力中の種目名を破棄して閉じますか？', confirmLabel: '破棄して閉じる', cancelLabel: '編集を続ける', tone: 'danger', stackButtons: true });
    }
  });
}

function bindCreateExerciseEvents() {
  if (typeof bindPracticeDateSelectorEvents === 'function') {
    bindPracticeDateSelectorEvents();
  }

  document.querySelectorAll('.cex-subtab-btn').forEach(b => b.addEventListener('click', () => {
    syncExerciseFormToState();
    ui.createExerciseSubTab = b.dataset.cexSub || 'edit';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  if (typeof bindLibraryEvents === 'function') {
    bindLibraryEvents();
  }
  document.getElementById('cex-reload-lib-btn')?.addEventListener('click', () => {
    if (typeof ensureTabScriptsLoaded === 'function') {
      ensureTabScriptsLoaded('library').finally(() => renderView());
    } else {
      renderView();
    }
  });

  document.getElementById('cex-reset-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmDialog({
      title: '発声メニューを保存済みに戻す',
      message: '編集中の発声メニューを破棄して、保存済みの内容を読み込み直しますか？',
      confirmLabel: '破棄して戻す',
      cancelLabel: '編集を続ける',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    if (ui.exDraftsByDate) delete ui.exDraftsByDate[today];
    ui.exDraft = null;
    try { localStorage.removeItem(`choirlog_draft_ex_${today}`); } catch (_) {}
    renderView();
    showToast('保存済みの発声メニューを読み込みました', 'info');
  });

  document.getElementById('cex-copy-prev-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const isValidEx = ex => Boolean(ex && Array.isArray(ex.items) && ex.items.length > 0);
    let prev = Object.keys(db.exercises || {})
      .filter(d => d < today)
      .sort((a, b) => b.localeCompare(a))
      .map(d => db.exercises[d])
      .find(isValidEx) || null;

    if (!prev && sb) {
      const reqDate = today;
      const reqTab = ui.tab;
      btn.disabled = true;
      try {
        const { data } = await sb
          .from('exercises')
          .select('*')
          .lt('date', today)
          .order('date', { ascending: false })
          .limit(10);
        if (Array.isArray(data)) {
          data.forEach(r => { if (r?.date) db.exercises[r.date] = r; });
          prev = data.find(isValidEx) || null;
        }
      } catch (_) {} finally {
        btn.disabled = false;
      }
      if (ui.tab !== reqTab || (typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO()) !== reqDate) return;
    }
    if (!prev) {
      showToast('コピーできる過去の発声メニューが見つかりませんでした', 'warn');
      return;
    }
    const curDraft = syncExerciseFormToState();
    if (Array.isArray(curDraft?.items) && curDraft.items.length > 0) {
      const okCopy = await openConfirmDialog({
        title: '前回の発声メニューで上書き',
        message: `現在編集中の内容を ${formatShortDate(prev.date)} の発声メニュー（${prev.items.length}種目）で上書きしますか？`,
        confirmLabel: '上書きコピーする',
        cancelLabel: 'キャンセル',
        tone: 'primary',
        stackButtons: true
      });
      if (!okCopy) return;
    }
    const copied = prev.items.map(it => ({
      id: genId('exi'),
      menuId: it.menuId || '',
      name: it.name || '発声・体操',
      point: it.point || ''
    }));
    const curEx = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
    ui.exDraft = { date: today, baseUpdatedAt: curEx?.updated_at || '', items: copied };
    ui.createExerciseSubTab = 'edit';
    renderView();
    showToast(`📋 ${formatShortDate(prev.date)} の発声メニュー（${copied.length}種目）をコピーしました`, 'success');
  });

  document.getElementById('open-cat-btn')?.addEventListener('click', () => {
    syncExerciseFormToState();
    openExerciseCatalogModal();
  });

  document.querySelectorAll('.cex-menu').forEach(sel => sel.addEventListener('change', () => {
    syncExerciseFormToState();
  }));

  document.querySelectorAll('.cex-point').forEach(inp => inp.addEventListener('input', () => {
    syncExerciseFormToState();
  }));

  document.getElementById('ai-ex-btn')?.addEventListener('click', async () => {
    const curDraft = syncExerciseFormToState();
    if (Array.isArray(curDraft?.items) && curDraft.items.some(it => String(it?.point || '').trim() || it?.name)) {
      const okSug = await openConfirmDialog({
        title: 'おすすめメニューで上書き',
        message: '現在編集中の発声メニューをおすすめ提案の内容で置き換えますか？',
        confirmLabel: '置き換える',
        cancelLabel: 'キャンセル',
        tone: 'primary',
        stackButtons: true
      });
      if (!okSug) return;
    }
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const catalog = (Array.isArray(db.catalog) && db.catalog.length ? db.catalog : DEFAULT_CATALOG)
      .filter(c => c && (c.label || c.id));
    const libPinned = (Array.isArray(db.voiceLibrary) ? db.voiceLibrary : [])
      .filter(it => it && it.title && it.pinned);
    const libPool = libPinned.length ? libPinned : (Array.isArray(db.voiceLibrary) ? db.voiceLibrary : []).filter(it => it && it.title);

    // 押すたびにパターンが切り替わるローテーション提案（同じ4件固定で変化が見えない問題を解消）
    const rot = Number(ui.exSuggestCursor || 0);
    ui.exSuggestCursor = rot + 1;

    const pointPresets = [
      '深いブレスと脱力を意識する',
      '横隔膜の支えと息の流れを均一に保つ',
      '母音の統一と響きの高さを揃える',
      'ハーモニーの響きとピッチを聴き合う'
    ];
    const picked = [];
    if (catalog.length) {
      const count = Math.min(catalog.length, libPool.length ? 3 : 4);
      const offset = catalog.length > count ? (rot % catalog.length) : 0;
      for (let i = 0; i < count; i++) {
        const c = catalog[(offset + i) % catalog.length];
        picked.push({
          id: genId('exi'),
          menuId: c.id || '',
          name: c.label || '発声・体操',
          point: pointPresets[i % pointPresets.length]
        });
      }
    }
    if (libPool.length) {
      const libItem = libPool[rot % libPool.length];
      const catMeta = typeof getCategoryMeta === 'function' && typeof getItemCategories === 'function'
        ? getCategoryMeta(getItemCategories(libItem)[0])
        : null;
      const icon = catMeta?.label?.split(' ')[0] || '📚';
      const libName = `${icon} ${libItem.title}`;
      if (!picked.some(p => p.name === libName)) {
        picked.push({
          id: genId('exi'),
          menuId: '',
          name: libName,
          point: libItem.point || libItem.summary || '資料のポイントを意識する'
        });
      }
    }
    if (!picked.length) {
      picked.push({ id: genId('exi'), menuId: 'ex_stretch', name: '🧘 動的ストレッチ', point: '深いブレスと脱力を意識する' });
    }

    const curEx = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
    ui.exDraft = { date: today, baseUpdatedAt: curEx?.updated_at || '', items: picked };
    ui.exDraftsByDate = ui.exDraftsByDate || {};
    ui.exDraftsByDate[today] = ui.exDraft;
    ui.createExerciseSubTab = 'edit';
    renderView();
    const dateLabel = today === getTodayISO() ? '今日' : formatJPDate(today);
    showToast(`✨ ${dateLabel}のおすすめメニュー（${picked.length}種目）を反映しました`, 'success');
  });

  document.getElementById('cex-add-btn')?.addEventListener('click', () => {
    const draft = syncExerciseFormToState();
    const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
    const first = catalog[0] || { id: 'ex_stretch', label: '🧘 動的ストレッチ' };
    draft.items = [...(draft.items || []), { id: genId('exi'), menuId: first.id, name: first.label, point: '' }];
    renderView();
  });

  document.querySelectorAll('.cex-del-btn').forEach(b => b.addEventListener('click', async () => {
    const draft = syncExerciseFormToState();
    const idx = Number(b.dataset.cexDel);
    const target = draft.items?.[idx];
    if (Array.isArray(draft.items) && draft.items.length > 1) {
      const okDel = await openConfirmDialog({
        title: '種目の削除',
        message: `「${target?.name || `種目 #${idx + 1}`}」をメニューから削除しますか？`,
        confirmLabel: '削除する',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!okDel) return;
      draft.items.splice(idx, 1);
    }
    renderView();
  }));

  let cexMode = 'draft';
  document.querySelectorAll('.cex-sub-btn').forEach(b => {
    const setMode = () => { cexMode = b.dataset.cexmode || 'draft'; };
    b.addEventListener('pointerdown', setMode);
    b.addEventListener('click', setMode);
  });

  document.getElementById('cex-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!(typeof canEditExercise === 'function' && canEditExercise())) {
      showToast('発声メニューの編集権限がありません', 'error');
      return;
    }
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const mode = e.submitter?.dataset?.cexmode || cexMode || 'draft';
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const draft = syncExerciseFormToState();
    const btns = document.querySelectorAll('.cex-sub-btn');
    btns.forEach(b => { b.disabled = true; });
    try {
      const existingEx = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
      const expectedUpdatedAt = String(draft.baseUpdatedAt || existingEx?.updated_at || '').trim() || null;
      const payload = {
        date: today,
        status: mode,
        items: draft.items
      };
      if (typeof markLocalWrite === 'function') markLocalWrite();
      let savedEx = null;
      const rpcRes = await sb.rpc('save_exercise_atomic', {
        p_exercise: payload,
        p_expected_updated_at: expectedUpdatedAt
      });
      if (!rpcRes.error && rpcRes.data) {
        if (rpcRes.data.ok === false) {
          if (rpcRes.data.code === 'CONFLICT' && rpcRes.data.current) {
            db.exercises[today] = rpcRes.data.current;
            if (ui.exDraftsByDate) delete ui.exDraftsByDate[today];
            ui.exDraft = null;
            renderView();
          }
          showToast(rpcRes.data.error || '発声メニューの保存に失敗しました', 'error');
          return;
        }
        savedEx = rpcRes.data.exercise || null;
      } else if (rpcRes.error && !/save_exercise_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
        showToast(rpcRes.error.message, 'error');
        return;
      } else {
        const { data: latest } = await sb.from('exercises').select('*').eq('date', today).maybeSingle();
        if (expectedUpdatedAt && latest?.updated_at && String(latest.updated_at) !== expectedUpdatedAt) {
          db.exercises[today] = latest;
          if (ui.exDraftsByDate) delete ui.exDraftsByDate[today];
          ui.exDraft = null;
          renderView();
          showToast('他の担当者が直前にこの日の発声メニューを更新しました。最新内容を表示しました', 'error');
          return;
        }
        const curRow = latest || existingEx || {};
        const finalStatus = (!canPublishDirectly() && (mode === 'approved' || (curRow.status === 'approved' && mode === 'draft')))
          ? 'pending'
          : mode;
        const row = {
          date: today,
          status: finalStatus,
          updated_by: profile?.nickname || '発声担当',
          items: draft.items,
          advisor_comment: curRow.advisor_comment || '',
          updated_at: new Date().toISOString()
        };
        const { data: upRow, error } = await sb.from('exercises').upsert(row).select('*').maybeSingle();
        if (error) { showToast(error.message, 'error'); return; }
        savedEx = upRow || row;
      }
      db.exercises[today] = savedEx;
      if (ui.exDraftsByDate) delete ui.exDraftsByDate[today];
      ui.exDraft = null;
      if (_exDraftSaveTimer) {
        clearTimeout(_exDraftSaveTimer);
        _exDraftSaveTimer = null;
      }
      try { localStorage.removeItem(`choirlog_draft_ex_${today}`); } catch (_) {}
      renderView();
      const effectiveMode = savedEx?.status || mode;
      showToast(effectiveMode === 'approved' ? `✅ ${formatJPDate(today)}の発声・体操メニューを公開しました！` : (effectiveMode === 'pending' ? `📨 顧問へ${formatJPDate(today)}の発声メニューを申請しました！` : `💾 ${formatJPDate(today)}の発声メニュー下書きを保存しました`), 'success');
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      btns.forEach(b => { b.disabled = false; });
    }
  });
}

// ----------------------------------------------------------------------------
// 2. 画面②：🎵 パート練習を作る（パーリー・学指揮・顧問）
// ----------------------------------------------------------------------------

function getPartDraftKey(dateIso, partName) {
  return `${dateIso}__${partName}`;
}

function renderCreatePartView() {
  const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
  const isActualToday = today === getTodayISO();
  const dateWord = isActualToday ? '本日' : formatJPDate(today);
  const dp = typeof getPlanByDate === 'function' ? getPlanByDate(today) : getTodayPlan();
  const targetPt = ui.createPartTarget || (PARTS.includes(profile?.part) ? profile.part : 'ソプラノ');
  ui.createPartTarget = targetPt;
  ui.partPlanDrafts = ui.partPlanDrafts || {};
  const draftKey = getPartDraftKey(today, targetPt);
  const savedTargetText = (dp.part_plans && dp.part_plans[targetPt]) || '';
  if (!Object.prototype.hasOwnProperty.call(ui.partPlanDrafts, draftKey)) {
    try {
      const savedLocal = localStorage.getItem(`choirlog_draft_part_${draftKey}`);
      if (savedLocal !== null && savedLocal !== savedTargetText) {
        ui.partPlanDrafts[draftKey] = savedLocal;
      }
    } catch (_) {}
  }
  const curText = Object.prototype.hasOwnProperty.call(ui.partPlanDrafts, draftKey)
    ? ui.partPlanDrafts[draftKey]
    : savedTargetText;
  const partIssues = (db.memos || [])
    .filter(m => isMemoQuotableToSharedPlan(m) && m.kind !== 'exercise' && m.status !== 'cleared' && m.target_part === targetPt)
    .slice(0, 5);
  const msMin = ui.partMsMin || 15;
  const msCands = [];
  (db.songs || []).forEach(s => {
    (Array.isArray(s.milestones) ? s.milestones : []).filter(x => !x.done && x.label).forEach(x => msCands.push({ song: s.title, label: x.label }));
    const gs = new Set((db.memos || []).filter(m => isMemoQuotableToSharedPlan(m) && m.song_id === s.id && m.milestone_group && m.status !== 'cleared').map(m => m.milestone_group));
    gs.forEach(g => msCands.push({ song: s.title, label: g }));
  });
  const quoteTotalCount = partIssues.length + msCands.length;
  const isQuoteOpen = Boolean(ui.partQuoteOpen);
  const quoteDrawerHTML = `
    <div class="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      <button type="button" id="cpart-toggle-quote-btn" aria-expanded="${isQuoteOpen ? 'true' : 'false'}"
        class="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition">
        <span class="text-[11px] font-extrabold text-slate-700 truncate">💡 つぶやき・🚩 マイルストーンから引用${quoteTotalCount ? `（${quoteTotalCount}件）` : ''}</span>
        <span class="text-[10px] font-extrabold text-slate-500 shrink-0 whitespace-nowrap">${isQuoteOpen ? '▲ 閉じる' : '▼ 開く'}</span>
      </button>
      ${isQuoteOpen ? `
        <div class="p-2.5 pt-2 border-t border-slate-200/80 space-y-2 bg-white">
          ${partIssues.length ? `
            <div class="p-2 rounded-xl bg-violet-50/60 border border-violet-200 space-y-1.5">
              <p class="text-[10px] font-extrabold text-violet-950">💡 ${esc(targetPt)}の未解決つぶやき（タップで引用）</p>
              <div class="flex flex-wrap gap-1">
                ${partIssues.map(m => {
                  const st = (db.songs || []).find(s => s.id === m.song_id)?.title || '';
                  const line = `・${st ? `[${st} ${parseMeasureInfo(m.section).badge}] ` : ''}${m.summary || m.raw_text}`;
                  return `<button type="button" data-cpart-quote="${esc(line)}" class="cpart-quote-btn px-2 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-[10px] font-bold text-slate-700 truncate max-w-full">＋ ${esc(line.slice(1, 28))}</button>`;
                }).join('')}
              </div>
            </div>
          ` : ''}
          <div class="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              <p class="text-[10px] font-extrabold text-emerald-950">🚩 マイルストーンから追加</p>
              <span class="text-[10px] text-slate-500">時間:</span>
              ${[5, 10, 15, 20, 30].map(n => `<button type="button" data-cpart-min="${n}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${n === msMin ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'}">${n}分</button>`).join('')}
            </div>
            ${msCands.length ? `<div class="flex flex-wrap gap-1">${msCands.map(c => `<button type="button" data-cpart-ms="${esc('・' + c.song + '「' + c.label + '」')}" class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-slate-700 max-w-full truncate">＋ ${esc(c.song)}：${esc(c.label)}</button>`).join('')}</div>` : '<p class="text-[10px] text-slate-400">候補なし（曲画面でマイルストーンを追加してください）</p>'}
          </div>
        </div>
      ` : ''}
    </div>
  `;
  const isOffToday = typeof isEffectiveOffDay === 'function' && isEffectiveOffDay(today);
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const todayWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';

  return `
    <div class="space-y-3 animate-fade">
      ${typeof renderPracticeDateSelectorHTML === 'function' ? renderPracticeDateSelectorHTML(today, { accent: 'violet', showPartDot: true, modeLabel: 'パート練の対象日' }) : ''}
      <section class="p-3 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 text-white shadow-sm flex items-center justify-between gap-2 flex-wrap">
        <div class="min-w-0">
          <p class="text-[10px] font-bold text-violet-100">${esc(dateWord)}のパート練習時間枠</p>
          <p class="text-sm font-extrabold mt-0.5 truncate">${isOffToday && !dp.part_practice_time_range ? '🌿 定休日／練習お休み中' : `🕒 ${esc(dp.part_practice_time_range || '時間枠未指定')}`}</p>
          ${dp.part_practice_note ? `<p class="text-[10px] text-violet-100 mt-0.5 truncate">${esc(dp.part_practice_note)}</p>` : ''}
        </div>
        <span class="px-2.5 py-1 rounded-xl bg-white/15 text-[11px] font-extrabold shrink-0 whitespace-nowrap">
          入力済 ${PARTS.filter(pt => Boolean((dp.part_plans && dp.part_plans[pt] || '').trim())).length}/${PARTS.length}
        </span>
      </section>

      ${isOffToday ? `
        <div class="p-3 rounded-2xl ${isExplicitOff ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'} border text-[11px] font-bold leading-relaxed">
          ${isExplicitOff
            ? `⚠️ ${esc(dateWord)}の全体予定は「🌿 練習休み（OFF）」に設定されています。練習ありに変更する場合は学指揮・顧問が「📝 今日の練習予定を作る」から切り替えます。`
            : `🌿 ${esc(dateWord)}（${esc(todayWd)}曜）は通常の定休日です。<strong>例外・臨時練習がある日</strong>はこのままパート練習メニューを保存すると当日の練習計画に反映されます。`}
        </div>
      ` : ''}

      <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start">
        <section class="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h2 class="text-sm font-extrabold text-slate-900">🎵 パート練習メニューを作る</h2>
            <button type="button" id="cpart-copy-prev-btn" class="px-2.5 py-1 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold whitespace-nowrap">📋 前回の${esc(targetPt)}をコピー</button>
          </div>
          <div class="grid grid-cols-4 gap-1.5">
            ${PARTS.map(pt => {
              const hasSaved = Boolean((dp.part_plans && dp.part_plans[pt] || '').trim());
              return `
                <button type="button" data-cpart-pt="${pt}"
                  class="cpart-pt-btn py-2 rounded-xl text-xs font-extrabold border transition ${pt === targetPt ? 'bg-violet-600 text-white border-violet-600 shadow-sm' : 'bg-slate-50 hover:bg-violet-50 text-slate-700 border-slate-200'}">
                  ${pt}${hasSaved ? ' ✓' : ''}
                </button>
              `;
            }).join('')}
          </div>

          <form id="cpart-form" class="space-y-2.5">
            <textarea id="cpart-text" data-autogrow="1" rows="6" placeholder="${esc(targetPt)}の${esc(isActualToday ? '今日' : dateWord)}のパート練習メニューを入力..."
              class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(curText)}</textarea>
            ${quoteDrawerHTML}
            <button type="submit" class="w-full py-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold shadow-md transition">✅ ${esc(targetPt)}のパート練習を保存する</button>
          </form>
        </section>

        <!-- 全4パートのメニュー一覧プレビュー（タップで編集対象パートを即切替） -->
        <section class="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2 shadow-sm">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-extrabold text-slate-900">📋 全4パートの登録状況</h3>
            <span class="text-[10px] text-slate-500">タップで切替</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
            ${PARTS.map(pt => {
              const savedTxt = String((dp.part_plans && dp.part_plans[pt]) || '').trim();
              const ptKey = getPartDraftKey(today, pt);
              const hasUnsaved = Object.prototype.hasOwnProperty.call(ui.partPlanDrafts, ptKey) && ui.partPlanDrafts[ptKey].trim() !== savedTxt;
              const previewTxt = hasUnsaved ? ui.partPlanDrafts[ptKey].trim() : savedTxt;
              const isCur = pt === targetPt;
              const badgeCls = hasUnsaved
                ? 'bg-amber-100 text-amber-900'
                : (savedTxt ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-500');
              const badgeLabel = hasUnsaved ? '未保存あり' : (savedTxt ? '登録済' : '未入力');
              return `
                <button type="button" data-cpart-pt="${pt}"
                  class="cpart-pt-btn w-full p-2.5 rounded-2xl border text-left space-y-1 transition ${isCur ? 'bg-violet-50/80 border-violet-400 ring-1 ring-violet-200' : 'bg-slate-50 hover:bg-slate-100 border-slate-200'}">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-extrabold ${isCur ? 'text-violet-950' : 'text-slate-800'}">🎵 ${esc(pt)}${isCur ? '（選択中）' : ''}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${badgeCls}">${badgeLabel}</span>
                  </div>
                  <p class="text-[11px] ${previewTxt ? 'text-slate-700' : 'text-slate-500'} leading-relaxed whitespace-pre-wrap break-words line-clamp-2">${esc(previewTxt || 'まだ入力されていません')}</p>
                </button>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    </div>
  `;
}

let _partDraftSaveTimer = null;

function bindCreatePartEvents() {
  if (typeof bindPracticeDateSelectorEvents === 'function') bindPracticeDateSelectorEvents();
  if (typeof bindAutoGrowTextareas === 'function') bindAutoGrowTextareas(document.getElementById('main-root'));

  if (_partDraftSaveTimer) {
    clearTimeout(_partDraftSaveTimer);
    _partDraftSaveTimer = null;
  }
  const syncPartTextDraft = () => {
    const area = document.getElementById('cpart-text');
    if (!area) return;
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const targetPt = ui.createPartTarget || 'ソプラノ';
    const key = getPartDraftKey(today, targetPt);
    ui.partPlanDrafts = ui.partPlanDrafts || {};
    ui.partPlanDrafts[key] = area.value;
    clearTimeout(_partDraftSaveTimer);
    _partDraftSaveTimer = setTimeout(() => {
      try { localStorage.setItem(`choirlog_draft_part_${key}`, area.value); } catch (_) {}
    }, 450);
  };

  document.getElementById('cpart-toggle-quote-btn')?.addEventListener('click', () => {
    syncPartTextDraft();
    ui.partQuoteOpen = !Boolean(ui.partQuoteOpen);
    renderView();
  });

  document.getElementById('cpart-text')?.addEventListener('input', syncPartTextDraft);

  document.getElementById('cpart-copy-prev-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    syncPartTextDraft();
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const targetPt = ui.createPartTarget || 'ソプラノ';
    const hasPartText = p => Boolean(p && p.part_plans && String(p.part_plans[targetPt] || '').trim());
    let prev = Object.keys(db.dailyPlans || {})
      .filter(d => d < today)
      .sort((a, b) => b.localeCompare(a))
      .map(d => db.dailyPlans[d])
      .find(hasPartText) || null;

    if (!prev && sb) {
      const reqDate = today;
      const reqTab = ui.tab;
      const reqPt = targetPt;
      btn.disabled = true;
      try {
        const { data } = await sb
          .from('daily_plans')
          .select('*')
          .lt('date', today)
          .order('date', { ascending: false })
          .limit(15);
        if (Array.isArray(data)) {
          data.forEach(r => { if (r?.date) db.dailyPlans[r.date] = r; });
          prev = data.find(hasPartText) || null;
        }
      } catch (_) {} finally {
        btn.disabled = false;
      }
      if (ui.tab !== reqTab || (typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO()) !== reqDate || (ui.createPartTarget || 'ソプラノ') !== reqPt) return;
    }
    if (!prev) {
      showToast(`コピーできる過去の${targetPt}メニューが見つかりませんでした`, 'warn');
      return;
    }
    const prevText = String(prev.part_plans[targetPt] || '').trim();
    const curVal = String(document.getElementById('cpart-text')?.value || '').trim();
    if (curVal && curVal !== prevText) {
      const okReplace = await openConfirmDialog({
        title: '過去のパート練習で上書き',
        message: `現在入力中の内容を ${formatShortDate(prev.date)} の${targetPt}メニューで置き換えますか？`,
        confirmLabel: '置き換える',
        cancelLabel: 'キャンセル',
        tone: 'primary',
        stackButtons: true
      });
      if (!okReplace) return;
    }
    ui.partPlanDrafts = ui.partPlanDrafts || {};
    ui.partPlanDrafts[getPartDraftKey(today, targetPt)] = prevText;
    renderView();
    showToast(`📋 ${formatShortDate(prev.date)} の${targetPt}メニューをコピーしました`, 'success');
  });

  document.querySelectorAll('.cpart-pt-btn').forEach(b => b.addEventListener('click', () => {
    syncPartTextDraft();
    ui.createPartTarget = b.dataset.cpartPt;
    renderView();
  }));

  document.querySelectorAll('.cpart-quote-btn').forEach(b => b.addEventListener('click', () => {
    const area = document.getElementById('cpart-text');
    if (!area) return;
    const q = b.dataset.cpartQuote || '';
    area.value = area.value.trim() ? `${area.value.trim()}\n${q}` : q;
    syncPartTextDraft();
    area.focus();
  }));

  document.querySelectorAll('[data-cpart-min]').forEach(b => b.addEventListener('click', () => {
    syncPartTextDraft();
    ui.partMsMin = Number(b.dataset.cpartMin);
    renderView();
  }));
  document.querySelectorAll('[data-cpart-ms]').forEach(b => b.addEventListener('click', () => {
    const area = document.getElementById('cpart-text');
    if (!area) return;
    const line = `${b.dataset.cpartMs} ${ui.partMsMin || 15}分`;
    area.value = area.value.trim() ? `${area.value.trim()}\n${line}` : line;
    syncPartTextDraft();
  }));

  document.getElementById('cpart-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const targetPt = ui.createPartTarget || 'ソプラノ';
    if (!(typeof canEditPartPlan === 'function' && canEditPartPlan(targetPt))) {
      showToast('パート練習の編集権限がありません', 'error');
      return;
    }
    const txt = document.getElementById('cpart-text')?.value.trim() || '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '保存中...'; }
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data: savedPlan, error } = await sb.rpc('save_part_plan_atomic', {
        p_date: today,
        p_part: targetPt,
        p_content: txt,
        p_updated_by: profile?.nickname || 'パーリー'
      });
      if (error) { showToast(error.message, 'error'); return; }
      if (savedPlan && typeof savedPlan === 'object') {
        db.dailyPlans[today] = savedPlan;
      } else {
        const fallback = db.dailyPlans[today] || (typeof getPlanByDate === 'function' ? getPlanByDate(today) : getTodayPlan());
        db.dailyPlans[today] = {
          ...fallback,
          date: today,
          part_plans: { ...(fallback.part_plans || {}), [targetPt]: txt },
          updated_at: new Date().toISOString()
        };
      }
      if (ui.partPlanDrafts) delete ui.partPlanDrafts[getPartDraftKey(today, targetPt)];
      if (_partDraftSaveTimer) {
        clearTimeout(_partDraftSaveTimer);
        _partDraftSaveTimer = null;
      }
      try { localStorage.removeItem(`choirlog_draft_part_${getPartDraftKey(today, targetPt)}`); } catch (_) {}
      renderView();
      const dateLabel = today === getTodayISO() ? '' : `${formatJPDate(today)}・`;
      showToast(`✅ ${dateLabel}${targetPt}のパート練習を保存しました！`, 'success');
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = `✅ ${targetPt}のパート練習を保存する`;
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 3. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.createExercise = {
  title: '🤸 今日の発声を作る',
  render: renderCreateExerciseView,
  bind: bindCreateExerciseEvents
};

window.ChoirViews.createPart = {
  title: '🎵 パート練習を作る',
  render: renderCreatePartView,
  bind: bindCreatePartEvents
};
// ============================================================================
// End of js/exercise_part.js

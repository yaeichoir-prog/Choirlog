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
  if (!ui.exDraft || ui.exDraft.date !== today) {
    const ex = typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise();
    const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
    const baseItems = (Array.isArray(ex.items) && ex.items.length)
      ? ex.items.map(it => ({ ...it }))
      : [{ id: genId('exi'), minNum: 5, min: '5分', menuId: catalog[0]?.id || 'ex_stretch', name: catalog[0]?.label || '', point: '' }];
    ui.exDraft = { date: today, items: baseItems };
  }
  return ui.exDraft;
}

function syncExerciseFormToState() {
  const draft = ensureExDraft();
  const cards = document.querySelectorAll('.cex-card');
  if (!cards.length) return draft;
  const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
  draft.items = Array.from(cards).map(card => {
    const minNum = parseInt(card.querySelector('.cex-min')?.value || '5', 10);
    const menuId = card.querySelector('.cex-menu')?.value || '';
    const point = card.querySelector('.cex-point')?.value.trim() || '';
    if (menuId.startsWith('__custom__:')) {
      return { id: genId('exi'), minNum, min: `${minNum}分`, menuId: '', name: menuId.replace('__custom__:', ''), point };
    }
    const cat = catalog.find(c => c.id === menuId);
    return { id: genId('exi'), minNum, min: `${minNum}分`, menuId, name: cat?.label || '発声・体操', point };
  });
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
  const totalMin = items.reduce((sum, it) => sum + parseMin(it.minNum || it.min), 0);
  const slotMin = parseSlotDuration(dp.exercise_time_range);
  const libCount = (db.voiceLibrary || []).length;
  const msMin = ui.partMsMin || 15;
  const msCands = [];
  (db.songs || []).forEach(s => {
    (Array.isArray(s.milestones) ? s.milestones : []).filter(x => !x.done && x.label).forEach(x => msCands.push({ song: s.title, label: x.label }));
    const gs = new Set((db.memos || []).filter(m => m.song_id === s.id && m.milestone_group && m.scope !== 'personal' && m.status !== 'deleted' && m.status !== 'cleared').map(m => m.milestone_group));
    gs.forEach(g => msCands.push({ song: s.title, label: g }));
  });
  const msPicker = `<div class="p-2.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-1.5">
    <div class="flex items-center gap-2 flex-wrap"><p class="text-[10px] font-extrabold text-emerald-950">🚩 マイルストーンから選んで追加</p>
      <span class="text-[10px] text-slate-500">時間:</span>${[5, 10, 15, 20, 30].map(n => `<button type="button" data-cpart-min="${n}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${n === msMin ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'}">${n}分</button>`).join('')}</div>
    ${msCands.length ? `<div class="flex flex-wrap gap-1">${msCands.map(c => `<button type="button" data-cpart-ms="${esc('・' + c.song + '「' + c.label + '」')}" class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-slate-700 max-w-full truncate">＋ ${esc(c.song)}：${esc(c.label)}</button>`).join('')}</div>` : '<p class="text-[10px] text-slate-400">候補なし（曲画面でマイルストーンを追加してください）</p>'}
  </div>`;
  const isOffToday = typeof isEffectiveOffDay === 'function' && isEffectiveOffDay(today);
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const todayWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';

  return `
    <div class="space-y-3.5 animate-fade">
      ${typeof renderPracticeDateSelectorHTML === 'function' ? renderPracticeDateSelectorHTML(today, { accent: 'emerald', showExerciseDot: true }) : ''}
      <!-- 時間枠＆合計時間サマリー -->
      <section class="p-4 rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-md flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p class="text-[10px] font-bold text-emerald-100">${esc(dateWord)}の体操・発声時間枠</p>
          <p class="text-lg font-extrabold mt-0.5">${isOffToday && !dp.exercise_time_range ? '🌿 定休日／練習お休み中' : `🕒 ${esc(dp.exercise_time_range || '時間枠未指定')}`}</p>
        </div>
        <div class="px-3 py-1.5 rounded-2xl bg-white/15 text-right">
          <p class="text-[10px] font-bold text-emerald-100">作成中メニュー合計</p>
          <p class="text-sm font-extrabold">
            ${items.length}種目・${totalMin}分${slotMin ? ` <span class="text-[10px] ${totalMin > slotMin ? 'text-amber-300' : 'text-emerald-100'}">/ 枠${slotMin}分</span>` : ''}
          </p>
        </div>
      </section>

      ${isOffToday ? `
        <div class="p-3 rounded-2xl ${isExplicitOff ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'} border text-[11px] font-bold leading-relaxed">
          ${isExplicitOff
            ? '⚠️ 本日の全体予定は「🌿 練習休み（OFF）」に設定されています。練習ありに変更する場合は「📝 今日の予定を作る」から時間枠を切り替えてください。'
            : `🌿 本日（${esc(todayWd)}曜）は通常の定休日です。<strong>例外・臨時練習がある日</strong>はこのまま発声メニューを作成・保存すると当日の練習計画に反映されます。`}
        </div>
      ` : ''}

      <!-- モバイル・タブレット縦画面専用：ページ内切替タブ（メニュー作成 ⇔ 参考資料ライブラリ） -->
      <div class="lg:hidden grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm sticky top-[3.65rem] z-20">
        <button type="button" data-cex-sub="edit"
          class="cex-subtab-btn py-2 px-2 rounded-xl text-xs font-extrabold transition ${subTab === 'edit' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          🤸 メニュー作成 (${items.length}種目・${totalMin}分)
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
            <div class="flex items-center gap-1.5">
              <h2 class="text-sm font-extrabold text-slate-900">🤸 ${esc(dateWord)}の発声メニュー</h2>
              ${statusBadge(ex.status)}
            </div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" id="ai-ex-btn" class="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">✨ AI提案</button>
              <button type="button" id="open-cat-btn" class="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[10px] font-extrabold">⚙️ 種目編集</button>
              <button type="button" id="cex-reset-btn" class="px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-extrabold">保存済に戻す</button>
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
                      ${items.length > 1 ? `<button type="button" data-cex-del="${idx}" class="cex-del-btn text-[10px] font-extrabold text-rose-600">削除</button>` : ''}
                    </div>
                    <div class="grid grid-cols-[88px_1fr] gap-1.5">
                      <select class="cex-min px-2 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-extrabold">${buildMinuteOptions(parseMin(it.minNum || it.min))}</select>
                      <select class="cex-menu px-2 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-extrabold">
                        ${(!inCatalog && it.name) ? `<option value="__custom__:${esc(it.name)}" selected>📚 ${esc(it.name)}</option>` : ''}
                        ${catalog.map(c => `<option value="${esc(c.id)}" ${it.menuId === c.id || it.name === c.label ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
                      </select>
                    </div>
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
              <button type="submit" data-cexmode="${canPublishDirectly() ? 'approved' : 'pending'}" class="cex-sub-btn py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md">
                ${canPublishDirectly() ? '✅ 承認・公開' : '📨 顧問へ申請'}
              </button>
            </div>
          </form>
        </section>

        <div class="${subTab !== 'library' ? 'hidden ' : ''}lg:block lg:col-span-6">
          ${typeof renderLibraryView === 'function'
            ? renderLibraryView({ embedded: true })
            : '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">ライブラリモジュール（js/library.js）を読み込み中です…</div>'}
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
        <button type="button" id="cat-add-btn" class="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold shrink-0">＋追加</button>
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
          ${catalog.length > 1 ? `<button type="button" data-cat-del="${esc(c.id)}" class="cat-del-btn px-2 py-1 rounded-lg bg-rose-50 text-rose-600 text-[10px] font-extrabold shrink-0">削除</button>` : ''}
        </div>
      `).join('');
      wrap.querySelectorAll('.cat-del-btn').forEach(b => b.addEventListener('click', async () => {
        if (!sb) return;
        const id = b.dataset.catDel;
        b.disabled = true;
        try {
          if (!db.catalogFromDb) {
            const remaining = catalog.filter(x => x.id !== id);
            await ensureCatalogSeededInDb(remaining);
          } else {
            const { error } = await sb.from('exercise_catalog').delete().eq('id', id);
            if (error) { showToast(error.message, 'error'); b.disabled = false; return; }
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

  document.getElementById('cex-reset-btn')?.addEventListener('click', () => {
    ui.exDraft = null;
    renderView();
    showToast('保存済みの発声メニューを読み込みました', 'info');
  });

  document.getElementById('open-cat-btn')?.addEventListener('click', () => {
    syncExerciseFormToState();
    openExerciseCatalogModal();
  });

  document.querySelectorAll('.cex-min').forEach(sel => sel.addEventListener('change', () => {
    syncExerciseFormToState();
    renderView();
  }));

  document.querySelectorAll('.cex-menu').forEach(sel => sel.addEventListener('change', () => {
    syncExerciseFormToState();
  }));

  document.querySelectorAll('.cex-point').forEach(inp => inp.addEventListener('input', () => {
    syncExerciseFormToState();
  }));

  document.getElementById('ai-ex-btn')?.addEventListener('click', () => {
    const targetDate = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const dp = typeof getPlanByDate === 'function' ? getPlanByDate(targetDate) : getTodayPlan();
    const targetMin = parseSlotDuration(dp.exercise_time_range) || 30;
    const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
    const picks = catalog.slice(0, 4);
    let remain = targetMin;
    const items = picks.map((c, idx) => {
      const m = idx === picks.length - 1 ? Math.max(5, remain) : Math.min(c.default_min || 5, Math.max(5, remain - 5));
      remain = Math.max(5, remain - m);
      return { id: genId('exi'), minNum: m, min: `${m}分`, menuId: c.id, name: c.label, point: '深いブレスと共鳴位置を意識する' };
    });
    const draft = ensureExDraft();
    draft.items = items;
    renderView();
    showToast(`✨ ${targetMin}分枠に合わせたおすすめメニューを提案しました`, 'success');
  });

  document.getElementById('cex-add-btn')?.addEventListener('click', () => {
    const draft = syncExerciseFormToState();
    const catalog = db.catalog.length ? db.catalog : DEFAULT_CATALOG;
    const first = catalog[0] || { id: 'ex_stretch', label: '🧘 動的ストレッチ' };
    draft.items = [...(draft.items || []), { id: genId('exi'), minNum: 5, min: '5分', menuId: first.id, name: first.label, point: '' }];
    renderView();
  });

  document.querySelectorAll('.cex-del-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncExerciseFormToState();
    if (Array.isArray(draft.items) && draft.items.length > 1) {
      draft.items.splice(Number(b.dataset.cexDel), 1);
    }
    renderView();
  }));

  let cexMode = 'draft';
  document.querySelectorAll('.cex-sub-btn').forEach(b => b.addEventListener('click', () => { cexMode = b.dataset.cexmode || 'draft'; }));

  document.getElementById('cex-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const mode = e.submitter?.dataset?.cexmode || cexMode || 'draft';
    const today = typeof getSelectedPlanDate === 'function' ? getSelectedPlanDate() : getTodayISO();
    const draft = syncExerciseFormToState();
    const btns = document.querySelectorAll('.cex-sub-btn');
    btns.forEach(b => { b.disabled = true; });
    try {
      const { data: latest } = await sb.from('exercises').select('*').eq('date', today).maybeSingle();
      const existingEx = latest || (typeof getExerciseByDate === 'function' ? getExerciseByDate(today) : getTodayExercise());
      const row = {
        date: today,
        status: mode,
        updated_by: profile?.nickname || '発声担当',
        items: draft.items,
        advisor_comment: existingEx.advisor_comment || '',
        updated_at: new Date().toISOString()
      };
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { error } = await sb.from('exercises').upsert(row);
      if (error) { showToast(error.message, 'error'); return; }
      db.exercises[today] = row;
      ui.exDraft = null;
      renderView();
      showToast(mode === 'approved' ? `✅ ${formatJPDate(today)}の発声・体操メニューを公開しました！` : (mode === 'pending' ? `📨 顧問へ${formatJPDate(today)}の発声メニューを申請しました！` : `💾 ${formatJPDate(today)}の発声メニュー下書きを保存しました`), 'success');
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
  const today = getTodayISO();
  const dp = getTodayPlan();
  const targetPt = ui.createPartTarget || (PARTS.includes(profile?.part) ? profile.part : 'ソプラノ');
  ui.createPartTarget = targetPt;
  ui.partPlanDrafts = ui.partPlanDrafts || {};
  const draftKey = getPartDraftKey(today, targetPt);
  const savedTargetText = (dp.part_plans && dp.part_plans[targetPt]) || '';
  const curText = Object.prototype.hasOwnProperty.call(ui.partPlanDrafts, draftKey)
    ? ui.partPlanDrafts[draftKey]
    : savedTargetText;
  const partIssues = (db.memos || [])
    .filter(m => m.kind !== 'exercise' && m.status !== 'cleared' && m.target_part === targetPt)
    .slice(0, 5);
  const msMin = ui.partMsMin || 15;
  const msCands = [];
  (db.songs || []).forEach(s => {
    (Array.isArray(s.milestones) ? s.milestones : []).filter(x => !x.done && x.label).forEach(x => msCands.push({ song: s.title, label: x.label }));
    const gs = new Set((db.memos || []).filter(m => m.song_id === s.id && m.milestone_group && m.scope !== 'personal' && m.status !== 'deleted' && m.status !== 'cleared').map(m => m.milestone_group));
    gs.forEach(g => msCands.push({ song: s.title, label: g }));
  });
  const msPicker = `<div class="p-2.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-1.5">
    <div class="flex items-center gap-2 flex-wrap"><p class="text-[10px] font-extrabold text-emerald-950">🚩 マイルストーンから選んで追加</p>
      <span class="text-[10px] text-slate-500">時間:</span>${[5, 10, 15, 20, 30].map(n => `<button type="button" data-cpart-min="${n}" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${n === msMin ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'}">${n}分</button>`).join('')}</div>
    ${msCands.length ? `<div class="flex flex-wrap gap-1">${msCands.map(c => `<button type="button" data-cpart-ms="${esc('・' + c.song + '「' + c.label + '」')}" class="px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-slate-700 max-w-full truncate">＋ ${esc(c.song)}：${esc(c.label)}</button>`).join('')}</div>` : '<p class="text-[10px] text-slate-400">候補なし（曲画面でマイルストーンを追加してください）</p>'}
  </div>`;
  const isOffToday = typeof isEffectiveOffDay === 'function' && isEffectiveOffDay(today);
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const todayWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';

  return `
    <div class="space-y-3.5 animate-fade">
      <section class="p-4 rounded-3xl bg-gradient-to-br from-violet-600 to-indigo-700 text-white shadow-md flex items-center justify-between gap-2 flex-wrap">
        <div>
          <p class="text-[10px] font-bold text-violet-100">本日のパート練習時間枠</p>
          <p class="text-xl font-extrabold mt-0.5">${isOffToday && !dp.part_practice_time_range ? '🌿 定休日／練習お休み中' : `🕒 ${esc(dp.part_practice_time_range || '時間枠未指定')}`}</p>
          ${dp.part_practice_note ? `<p class="text-[11px] text-violet-100 mt-1">${esc(dp.part_practice_note)}</p>` : ''}
        </div>
        <span class="px-3 py-1.5 rounded-2xl bg-white/15 text-xs font-extrabold">
          入力済 ${PARTS.filter(pt => Boolean((dp.part_plans && dp.part_plans[pt] || '').trim())).length} / ${PARTS.length} パート
        </span>
      </section>

      ${isOffToday ? `
        <div class="p-3 rounded-2xl ${isExplicitOff ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'} border text-[11px] font-bold leading-relaxed">
          ${isExplicitOff
            ? '⚠️ 本日の全体予定は「🌿 練習休み（OFF）」に設定されています。練習ありに変更する場合は学指揮・顧問が「📝 今日の予定を作る」から切り替えます。'
            : `🌿 本日（${esc(todayWd)}曜）は通常の定休日です。<strong>例外・臨時練習がある日</strong>はこのままパート練習メニューを保存すると当日の練習計画に反映されます。`}
        </div>
      ` : ''}

      <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start">
        <section class="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
          <h2 class="text-sm font-extrabold text-slate-900">🎵 パート練習メニューを作る</h2>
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

          ${partIssues.length ? `
            <div class="p-2.5 rounded-2xl bg-violet-50/60 border border-violet-200 space-y-1.5">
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

          ${msPicker}
          <form id="cpart-form" class="space-y-3">
            <textarea id="cpart-text" rows="6" placeholder="${esc(targetPt)}の今日のパート練習メニューを入力..."
              class="w-full p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(curText)}</textarea>
            <button type="submit" class="w-full py-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold shadow-md transition">✅ ${esc(targetPt)}のパート練習を保存する</button>
          </form>
        </section>

        <!-- 全4パートのメニュー一覧プレビュー（タップで編集対象パートを即切替） -->
        <section class="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-extrabold text-slate-900">📋 全4パートの登録状況</h3>
            <span class="text-[10px] text-slate-400">タップで切替</span>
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
                  class="cpart-pt-btn w-full p-3 rounded-2xl border text-left space-y-1 transition ${isCur ? 'bg-violet-50/80 border-violet-400 ring-1 ring-violet-200' : 'bg-slate-50 hover:bg-slate-100 border-slate-200'}">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-extrabold ${isCur ? 'text-violet-950' : 'text-slate-800'}">🎵 ${esc(pt)}${isCur ? '（選択中）' : ''}</span>
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-extrabold ${badgeCls}">${badgeLabel}</span>
                  </div>
                  <p class="text-[11px] ${previewTxt ? 'text-slate-700' : 'text-slate-400'} leading-relaxed whitespace-pre-wrap break-words line-clamp-3">${esc(previewTxt || 'まだ入力されていません')}</p>
                </button>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    </div>
  `;
}

function bindCreatePartEvents() {
  const syncPartTextDraft = () => {
    const area = document.getElementById('cpart-text');
    if (!area) return;
    const today = getTodayISO();
    const targetPt = ui.createPartTarget || 'ソプラノ';
    ui.partPlanDrafts = ui.partPlanDrafts || {};
    ui.partPlanDrafts[getPartDraftKey(today, targetPt)] = area.value;
  };

  document.getElementById('cpart-text')?.addEventListener('input', syncPartTextDraft);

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
    const today = getTodayISO();
    const targetPt = ui.createPartTarget || 'ソプラノ';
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
        const fallback = db.dailyPlans[today] || getTodayPlan();
        db.dailyPlans[today] = {
          ...fallback,
          date: today,
          part_plans: { ...(fallback.part_plans || {}), [targetPt]: txt },
          updated_at: new Date().toISOString()
        };
      }
      if (ui.partPlanDrafts) delete ui.partPlanDrafts[getPartDraftKey(today, targetPt)];
      renderView();
      showToast(`✅ ${targetPt}のパート練習を保存しました！`, 'success');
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

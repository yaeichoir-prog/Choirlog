/** ChoirLog Past Stage History Module */
// ============================================================================
// ChoirLog 機能モジュール：過去のステージ履歴（自動表示・横断検索・手動追記）[v20.6]
// ============================================================================
// 配置先：js/stage_history.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

function getEventFiscalYear(dateStr) {
  const s = String(dateStr || '').slice(0, 10);
  const parts = s.split('-').map(Number);
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return '';
  return parts[1] >= 4 ? parts[0] : parts[0] - 1;
}

function getManualSongsNormalized(ev) {
  if (!ev || !Array.isArray(ev.manualSongs)) return [];
  return ev.manualSongs
    .filter(x => x && String(x.title || '').trim())
    .map(x => ({
      stage: String(x.stage || '').trim(),
      title: String(x.title || '').trim(),
      composer: String(x.composer || '').trim()
    }));
}

function openStageHistoryEditorModal(existingEv = null) {
  if (!canManageStageHistory()) {
    showToast('過去ステージの追記・編集は顧問・指導・伴奏・部長・副部長のみ行えます', 'warn');
    return;
  }
  const ev = existingEv || null;
  const defaultPastDate = ev?.date || offsetDateISO(-30);
  let draftManualSongs = ev ? getManualSongsNormalized(ev) : [];

  openModal(`
    <form id="sh-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">
          ${ev ? '✏️ 過去ステージ履歴を編集' : '➕ 過去のステージ履歴を追記'}
        </h2>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div class="sm:col-span-2">
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">本番・ステージ名 *</label>
          <input id="sh-name" type="text" required maxlength="80" value="${esc(ev?.name || '')}"
            placeholder="例：第12回 定期演奏会 / 神奈川県合唱コンクール"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">開催日 *</label>
          <input id="sh-date" type="date" required value="${esc(defaultPastDate)}"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="p-2.5 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <label for="sh-venue-id" class="text-[10px] font-extrabold text-indigo-950">📍 会場データベースから選択（任意・未定も可）</label>
          <button type="button" id="sh-open-venues-btn" class="px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">📍 会場DBを開く</button>
        </div>
        ${typeof buildVenueSelectOptionsHTML === 'function' && getVenuesList('event').length ? `
          <input id="sh-venue-search" type="search" placeholder="🔍 会場名・最寄駅などで絞り込み..."
            class="w-full px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs">
          <select id="sh-venue-id" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-800">
            ${buildVenueSelectOptionsHTML(ev?.venueId || '', '（未定／会場DBから選択しない）', 'event')}
          </select>
        ` : ''}
        ${(!ev?.venueId && ev?.venue && typeof suggestVenuesForText === 'function') ? (() => {
          const cands = suggestVenuesForText(ev.venue, 'event');
          if (!cands.length) return '';
          return `
            <div class="p-2 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
              <p class="text-[10px] font-extrabold text-amber-900">💡 会場テキスト「${esc(ev.venue)}」の候補（タップで選択）：</p>
              <div class="flex flex-wrap gap-1">
                ${cands.map(cv => `<button type="button" data-sh-pick-venue="${esc(cv.id)}" data-sh-pick-vname="${esc(cv.name)}" class="sh-pick-venue-cand px-2 py-0.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">📍 ${esc(cv.name)}</button>`).join('')}
              </div>
            </div>
          `;
        })() : ''}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label class="block text-[10px] font-extrabold text-slate-700 mb-1">会場テキスト（補足・任意）</label>
            <input id="sh-venue" type="text" maxlength="80" value="${esc(ev?.venue || '')}"
              placeholder="例：神奈川県立音楽堂"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-extrabold text-slate-700 mb-1">結果・賞（任意）</label>
            <input id="sh-result" type="text" maxlength="60" value="${esc(ev?.result || '')}"
              placeholder="例：金賞・県代表 / 満席御礼"
              class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">指揮（任意）</label>
          <input id="sh-cond" type="text" maxlength="50" value="${esc(ev?.conductor || '')}"
            placeholder="例：山田 太郎"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-1">伴奏（任意）</label>
          <input id="sh-acc" type="text" maxlength="50" value="${esc(ev?.accompanist || '')}"
            placeholder="例：佐藤 花子"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">録音・動画・写真フォルダURL（任意）</label>
        <input id="sh-rec-url" type="url" value="${esc(ev?.recordingUrl || '')}"
          placeholder="https://drive.google.com/..."
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <!-- 手動曲目（システム導入前の過去本番や補足曲目） -->
      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <p class="text-[10px] font-extrabold text-slate-800">🎵 演奏曲目メモ（システム未登録の過去曲も自由に記録できます）</p>
        <div id="sh-msongs-list" class="space-y-1.5"></div>
        <div class="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
          <input id="sh-ms-stage" type="text" maxlength="20" placeholder="区分(例:1ステ)"
            class="sm:col-span-3 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <input id="sh-ms-title" type="text" maxlength="80" placeholder="曲名 *"
            class="sm:col-span-5 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <input id="sh-ms-comp" type="text" maxlength="40" placeholder="作曲者(任意)"
            class="sm:col-span-3 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <button type="button" id="sh-ms-add" class="sm:col-span-1 py-1.5 px-2 rounded-xl bg-navy-900 text-white text-[11px] font-extrabold">＋</button>
        </div>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">振り返り・引き継ぎメモ（任意）</label>
        <textarea id="sh-ref" rows="3" placeholder="当日の手応え、衣装・段取りの反省、次回に活かしたいことなど"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(ev?.reflection || '')}</textarea>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-700 mb-1">備考（任意）</label>
        <input id="sh-note" type="text" maxlength="160" value="${esc(ev?.note || '')}"
          placeholder="開場・開演時間や共催団体など"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>

      <button type="submit" id="sh-save-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
        💾 ${ev ? '履歴を更新する' : '過去ステージ履歴を保存する'}
      </button>
    </form>
  `, root => {
    const listEl = root.querySelector('#sh-msongs-list');

    root.querySelector('#sh-open-venues-btn')?.addEventListener('click', () => {
      closeModal();
      ui.tab = 'venues';
      renderView();
    });
    root.querySelector('#sh-venue-search')?.addEventListener('input', e => {
      const q = String(e.target?.value || '').trim().toLowerCase();
      const sel = root.querySelector('#sh-venue-id');
      if (!sel || typeof getVenuesList !== 'function') return;
      const curVal = sel.value || '';
      const all = getVenuesList('event');
      const filtered = q
        ? all.filter(v => String(v.id) === String(curVal) || `${v.name || ''} ${v.address || ''} ${v.access_info || ''}`.toLowerCase().includes(q))
        : all;
      const iconOf = t => (typeof VENUE_TYPE_META === 'object' && VENUE_TYPE_META?.[t]?.icon) || '📍';
      sel.innerHTML = [
        `<option value="">（未定／会場DBから選択しない）</option>`,
        ...filtered.map(v => `<option value="${esc(v.id)}" ${String(v.id) === String(curVal) ? 'selected' : ''}>${iconOf(v.venue_type)} ${esc(v.name)}</option>`)
      ].join('');
    });
    root.querySelector('#sh-venue-id')?.addEventListener('change', e => {
      const vid = e.target?.value || '';
      const vObj = vid && typeof getVenueById === 'function' ? getVenueById(vid) : null;
      const venIn = root.querySelector('#sh-venue');
      if (vObj?.name && venIn) venIn.value = vObj.name;
    });
    root.querySelectorAll('.sh-pick-venue-cand').forEach(b => b.addEventListener('click', () => {
      const vid = b.dataset.shPickVenue || '';
      const vname = b.dataset.shPickVname || '';
      const sel = root.querySelector('#sh-venue-id');
      const venIn = root.querySelector('#sh-venue');
      if (sel) sel.value = vid;
      if (venIn && vname) venIn.value = vname;
      showToast(`📍 会場「${vname}」を選択しました（保存で確定）`, 'info');
    }));

    const renderManualList = () => {
      if (!listEl) return;
      listEl.innerHTML = draftManualSongs.length ? draftManualSongs.map((ms, idx) => `
        <div class="flex items-center gap-1.5 p-1.5 rounded-xl bg-white border border-slate-200 text-[11px]">
          ${ms.stage ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-extrabold shrink-0">${esc(ms.stage)}</span>` : ''}
          <span class="font-extrabold text-slate-800 flex-1 min-w-0 truncate">${esc(ms.title)}</span>
          ${ms.composer ? `<span class="text-[10px] text-slate-500 shrink-0">${esc(ms.composer)}</span>` : ''}
          <button type="button" data-ms-del="${idx}" class="sh-ms-del px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 text-[10px] font-extrabold">×</button>
        </div>
      `).join('') : '<p class="text-[10px] text-slate-400">手動曲目は未登録です（本番管理で登録済みの曲は自動で表示されます）</p>';

      listEl.querySelectorAll('.sh-ms-del').forEach(b => b.addEventListener('click', () => {
        draftManualSongs.splice(Number(b.dataset.msDel), 1);
        renderManualList();
      }));
    };
    renderManualList();

    const addManualSong = () => {
      const stIn = root.querySelector('#sh-ms-stage');
      const tiIn = root.querySelector('#sh-ms-title');
      const cpIn = root.querySelector('#sh-ms-comp');
      const title = (tiIn?.value || '').trim();
      if (!title) return;
      draftManualSongs.push({
        stage: (stIn?.value || '').trim(),
        title,
        composer: (cpIn?.value || '').trim()
      });
      if (tiIn) tiIn.value = '';
      if (cpIn) cpIn.value = '';
      renderManualList();
    };
    root.querySelector('#sh-ms-add')?.addEventListener('click', addManualSong);
    root.querySelector('#sh-ms-title')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); addManualSong(); }
    });

    root.querySelector('#sh-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const name = (root.querySelector('#sh-name')?.value || '').trim();
      const date = String(root.querySelector('#sh-date')?.value || '').slice(0, 10);
      if (!name || !date) return;
      const saveBtn = root.querySelector('#sh-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        const recUrlRaw = String(root.querySelector('#sh-rec-url')?.value || '').trim();
        const recUrl = /^https?:\/\//i.test(recUrlRaw) ? recUrlRaw : '';
        const selectedVenueId = String(root.querySelector('#sh-venue-id')?.value || '').trim();
        const nextEv = {
          id: ev?.id || genId('ev'),
          name,
          date,
          venue: String(root.querySelector('#sh-venue')?.value || '').trim(),
          venueId: selectedVenueId,
          note: String(root.querySelector('#sh-note')?.value || '').trim(),
          stages: Array.isArray(ev?.stages) ? ev.stages : [],
          songIds: Array.isArray(ev?.songIds) ? ev.songIds : [],
          result: String(root.querySelector('#sh-result')?.value || '').trim(),
          conductor: String(root.querySelector('#sh-cond')?.value || '').trim(),
          accompanist: String(root.querySelector('#sh-acc')?.value || '').trim(),
          recordingUrl: recUrl,
          reflection: String(root.querySelector('#sh-ref')?.value || '').trim(),
          manualSongs: draftManualSongs
        };
        await mutateEventInSupabase(list => {
          const idx = list.findIndex(x => x.id === nextEv.id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...nextEv };
            return list;
          }
          return [...list, nextEv];
        });
        closeModal();
        renderView();
        showToast(ev ? '💾 過去ステージ履歴を更新しました' : '✅ 過去ステージ履歴を追加しました', 'success');
      } catch (err) {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存する'; }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });
  }, { wide: true });
}

function renderStageHistoryView() {
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const pastEvents = allEvents.filter(ev => ev?.date && daysUntil(ev.date) < 0).reverse();
  const canEdit = canManageStageHistory();

  const fyFilter = ui.stageHistoryFyFilter || 'all';
  const kw = String(ui.stageHistoryKw || '').trim().toLowerCase();

  const fiscalYears = [...new Set(pastEvents.map(ev => getEventFiscalYear(ev.date)).filter(Boolean))].sort((a, b) => b - a);

  const filtered = pastEvents.filter(ev => {
    const fy = getEventFiscalYear(ev.date);
    if (fyFilter !== 'all' && String(fy) !== String(fyFilter)) return false;
    if (kw) {
      const evSongs = typeof getEventSongs === 'function' ? getEventSongs(ev) : [];
      const manualSongs = getManualSongsNormalized(ev);
      const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
      const hay = [
        ev.name,
        ev.venue,
        vObj?.name || '',
        ev.result,
        ev.conductor,
        ev.accompanist,
        ev.reflection,
        ev.note,
        ...evSongs.map(s => `${s.title} ${s.composer || ''}`),
        ...manualSongs.map(s => `${s.stage} ${s.title} ${s.composer}`)
      ].join(' ').toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  // 年度別グループ化
  const grouped = new Map();
  filtered.forEach(ev => {
    const fy = getEventFiscalYear(ev.date) || '不明';
    if (!grouped.has(fy)) grouped.set(fy, []);
    grouped.get(fy).push(ev);
  });

  const adminTasks = Array.isArray(db.adminTasks) ? db.adminTasks : [];

  return `
    <div class="space-y-3">
      <!-- ヘッダー -->
      <section class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 to-indigo-950 text-white shadow-sm space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 class="text-base font-extrabold">🏛️ 過去のステージ履歴</h2>
            <p class="text-[11px] text-indigo-200 mt-0.5">
              終了した本番・演奏会・コンクールの記録を年度別に振り返り（全${pastEvents.length}件）
            </p>
          </div>
          ${canEdit ? `
            <button type="button" id="sh-add-btn"
              class="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[11px] font-extrabold shadow-sm shrink-0 transition">
              ＋ 過去ステージ追記
            </button>
          ` : ''}
        </div>
      </section>

      <!-- 検索・年度フィルタ -->
      <section class="p-3 rounded-2xl bg-white border border-slate-200 flex flex-wrap gap-1.5">
        <input id="sh-kw" type="search" value="${esc(ui.stageHistoryKw || '')}"
          placeholder="🔍 本番名・曲名・会場・賞・指揮者・振り返りを検索..."
          class="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        <select id="sh-fy-f" class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="all">📅 全年度 (${pastEvents.length})</option>
          ${fiscalYears.map(y => `<option value="${esc(y)}" ${String(fyFilter) === String(y) ? 'selected' : ''}>${esc(y)}年度</option>`).join('')}
        </select>
      </section>

      <!-- 年度別タイムライン -->
      ${filtered.length ? [...grouped.entries()].map(([fy, evs]) => `
        <section class="space-y-2.5">
          <div class="flex items-center gap-2 px-1">
            <span class="px-2.5 py-0.5 rounded-xl bg-navy-900 text-white text-[11px] font-extrabold">${esc(fy)}年度</span>
            <span class="text-[11px] font-bold text-slate-400">${evs.length}ステージ</span>
          </div>

          ${evs.map(ev => {
            const useStg = typeof hasEventStages === 'function' && hasEventStages(ev);
            const stagesWithSongs = useStg ? getEventStagesWithSongs(ev) : [];
            const evSongs = typeof getEventSongs === 'function' ? getEventSongs(ev) : [];
            const manualSongs = getManualSongsNormalized(ev);
            const linkedTasks = adminTasks.filter(t => t && t.event_id === ev.id);
            const linkedDiaries = typeof getDiaryPlansForEvent === 'function' ? getDiaryPlansForEvent(ev) : [];
            const evDate = String(ev.date || '').slice(0, 10);

            return `
              <article class="p-4 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0 space-y-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-extrabold">📅 ${esc(formatJPDate(ev.date))}</span>
                      ${ev.result ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">🏆 ${esc(ev.result)}</span>` : ''}
                    </div>
                    <h3 class="text-base font-extrabold text-slate-900 break-words">🎤 ${esc(ev.name)}</h3>
                    <div class="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-[11px] font-bold text-slate-600">
                      ${(() => {
                        const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
                        const vName = vObj?.name || ev.venue || '';
                        if (!vName) return '';
                        const mapUrl = vObj?.map_url && /^https?:\/\//i.test(String(vObj.map_url).trim()) ? String(vObj.map_url).trim() : '';
                        if (vObj) {
                          return `<button type="button" data-jump-venue="${esc(vObj.id)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold transition">📍 ${esc(vName)} ›</button>`
                            + (mapUrl ? `<a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold transition">🗺️ Googleマップ ↗</a>` : '');
                        }
                        return `<span>📍 ${esc(vName)}</span>`;
                      })()}
                      ${ev.conductor ? `<span>🎼 指揮：${esc(ev.conductor)}</span>` : ''}
                      ${ev.accompanist ? `<span>🎹 伴奏：${esc(ev.accompanist)}</span>` : ''}
                    </div>
                  </div>
                  ${canEdit ? `
                    <button type="button" data-sh-edit="${esc(ev.id)}"
                      class="sh-edit-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-800 text-[10px] font-extrabold shrink-0">
                      ✏️ 編集
                    </button>
                  ` : ''}
                </div>

                <!-- 演奏曲目（システム登録曲） -->
                ${useStg ? `
                  <div class="space-y-2">
                    ${stagesWithSongs.map(st => `
                      <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                        <p class="text-[11px] font-extrabold text-indigo-900">🗂️ ${esc(st.label)}${st.title ? `：${esc(st.title)}` : ''}</p>
                        <div class="space-y-1">
                          ${st.songs.map((s, idx) => `
                            <button type="button" data-sh-open-song="${esc(s.id)}"
                              class="sh-open-song-btn w-full px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
                              <span class="text-xs font-extrabold text-slate-800 truncate">${idx + 1}. ${esc(s.title)}${s.composer && s.composer !== '未設定' ? ` <span class="text-[10px] font-bold text-slate-400">/ ${esc(s.composer)}</span>` : ''}</span>
                              <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">履歴 ›</span>
                            </button>
                          `).join('')}
                        </div>
                      </div>
                    `).join('')}
                  </div>
                ` : (evSongs.length ? `
                  <div class="space-y-1">
                    ${evSongs.map((s, idx) => `
                      <button type="button" data-sh-open-song="${esc(s.id)}"
                        class="sh-open-song-btn w-full px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
                        <span class="text-xs font-extrabold text-slate-800 truncate">${idx + 1}. ${esc(s.title)}${s.composer && s.composer !== '未設定' ? ` <span class="text-[10px] font-bold text-slate-400">/ ${esc(s.composer)}</span>` : ''}</span>
                        <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">履歴 ›</span>
                      </button>
                    `).join('')}
                  </div>
                ` : '')}

                <!-- 手動記録の演奏曲目 -->
                ${manualSongs.length ? `
                  <div class="p-2.5 rounded-2xl bg-indigo-50/50 border border-indigo-100 space-y-1">
                    <p class="text-[10px] font-extrabold text-indigo-900">🎵 演奏曲目記録</p>
                    ${manualSongs.map((ms, idx) => `
                      <div class="flex items-center gap-1.5 text-xs">
                        <span class="text-[10px] font-extrabold text-indigo-500">${idx + 1}.</span>
                        ${ms.stage ? `<span class="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">${esc(ms.stage)}</span>` : ''}
                        <span class="font-extrabold text-slate-800">${esc(ms.title)}</span>
                        ${ms.composer ? `<span class="text-[10px] font-bold text-slate-500">/ ${esc(ms.composer)}</span>` : ''}
                      </div>
                    `).join('')}
                  </div>
                ` : ''}

                <!-- 振り返り・備考 -->
                ${ev.reflection ? `
                  <div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-1">
                    <p class="text-[10px] font-extrabold text-amber-900">📝 振り返り・引き継ぎメモ</p>
                    <p class="text-[11px] text-slate-700 whitespace-pre-wrap break-words">${esc(ev.reflection)}</p>
                  </div>
                ` : ''}
                ${ev.note ? `<p class="text-[11px] text-slate-500 whitespace-pre-wrap break-words">ℹ️ ${esc(ev.note)}</p>` : ''}

                <!-- 関連する練習日誌 -->
                ${linkedDiaries.length ? `
                  <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <p class="text-[10px] font-extrabold text-slate-600">📖 関連する練習日誌（${linkedDiaries.length}件）</p>
                    <div class="space-y-1">
                      ${linkedDiaries.slice(0, 3).map(dp => {
                        const pd = String(dp.date || '').slice(0, 10);
                        const isSameDay = pd === evDate;
                        const excerpt = String(dp.actual_log || dp.goal || '').trim().replace(/\s+/g, ' ').slice(0, 56);
                        return `
                          <button type="button" data-sh-open-diary="${esc(pd)}"
                            class="sh-open-diary-btn w-full px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
                            <div class="min-w-0 flex items-center gap-1.5">
                              <span class="text-[10px] font-extrabold text-slate-600 shrink-0">${esc(formatShortDate(pd))}</span>
                              ${isSameDay ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold shrink-0">当日</span>' : ''}
                              <span class="text-[11px] font-bold text-slate-700 truncate">${esc(excerpt || '日誌を見る')}</span>
                            </div>
                            <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">開く ›</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}

                <!-- フッターリンク（録音URL・関連事務タスク・当日日誌） -->
                ${(safeHttpUrl(ev.recordingUrl) || linkedTasks.length || evDate) ? `
                  <div class="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-100">
                    ${safeHttpUrl(ev.recordingUrl) ? `
                      <a href="${esc(safeHttpUrl(ev.recordingUrl))}" target="_blank" rel="noopener noreferrer"
                        class="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                        🎧 録音・動画を開く ↗
                      </a>
                    ` : ''}
                    ${linkedTasks.length ? `
                      <button type="button" data-sh-jump-tasks="${esc(ev.id)}"
                        class="sh-jump-tasks-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-amber-50 border border-slate-200 text-slate-700 text-[10px] font-extrabold">
                        📋 関連事務タスク (${linkedTasks.length}件) を見る ›
                      </button>
                    ` : ''}
                    ${evDate ? `
                      <button type="button" data-sh-open-diary="${esc(evDate)}"
                        class="sh-open-diary-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 border border-slate-200 text-slate-700 hover:text-indigo-800 text-[10px] font-extrabold">
                        📖 当日の練習日誌を開く ›
                      </button>
                    ` : ''}
                  </div>
                ` : ''}
              </article>
            `;
          }).join('')}
        </section>
      `).join('') : `
        <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
          <p class="text-sm font-extrabold text-slate-600">該当する過去のステージ履歴はありません</p>
          ${canEdit ? '<p class="text-[11px] text-slate-400">右上の「＋ 過去ステージ追記」から過去の演奏会やコンクールを記録できます。</p>' : ''}
        </div>
      `}
    </div>
  `;
}

function bindStageHistoryView() {
  document.getElementById('sh-add-btn')?.addEventListener('click', () => openStageHistoryEditorModal(null));

  let kwTimer = null;
  document.getElementById('sh-kw')?.addEventListener('input', e => {
    ui.stageHistoryKw = e.target.value;
    clearTimeout(kwTimer);
    kwTimer = setTimeout(() => renderView(), 180);
  });
  document.getElementById('sh-fy-f')?.addEventListener('change', e => {
    ui.stageHistoryFyFilter = e.target.value;
    renderView();
  });

  document.querySelectorAll('.sh-edit-btn').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.shEdit;
    const ev = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).find(x => x.id === id);
    if (ev) openStageHistoryEditorModal(ev);
  }));

  document.querySelectorAll('.sh-open-song-btn').forEach(btn => btn.addEventListener('click', () => {
    const sid = btn.dataset.shOpenSong;
    if (!sid) return;
    if (typeof openSongDetailTab === 'function') {
      openSongDetailTab(sid);
      return;
    }
    ui.selectedSongId = sid;
    ui.tab = 'songs';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('.sh-jump-tasks-btn').forEach(btn => btn.addEventListener('click', () => {
    ui.adminTaskTab = 'past';
    ui.adminTaskPastOnlyDone = false;
    ui.tab = 'adminTasks';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('.sh-open-diary-btn').forEach(btn => btn.addEventListener('click', () => {
    const d = btn.dataset.shOpenDiary;
    if (d && typeof openDiaryDateTab === 'function') openDiaryDateTab(d);
  }));
}

window.ChoirViews.stageHistory = {
  title: '🏛️ 過去ステージ履歴',
  render: renderStageHistoryView,
  bind: bindStageHistoryView
};

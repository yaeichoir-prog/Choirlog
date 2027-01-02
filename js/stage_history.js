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

function openStageHistoryEditorModal(existingEv = null, modalOpts = {}) {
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
        <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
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
          <input id="sh-date" type="date" required max="${esc(getTodayISO())}" value="${esc(defaultPastDate)}"
            class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div class="p-2.5 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          ${typeof buildVenueSelectOptionsHTML === 'function' && getVenuesList('event').length
            ? '<label for="sh-venue-id" class="text-[10px] font-extrabold text-indigo-950">📍 会場データベースから選択（任意・未定も可）</label>'
            : '<span class="text-[10px] font-extrabold text-indigo-950">📍 会場データベースから選択（任意・未定も可）</span>'}
          <button type="button" id="sh-open-venues-btn" class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-extrabold">📍 会場DBを開く</button>
        </div>
        ${typeof buildVenueSelectOptionsHTML === 'function' && getVenuesList('event').length ? `
          <input id="sh-venue-search" type="search" aria-label="会場名・最寄駅で絞り込み" placeholder="🔍 会場名・最寄駅などで絞り込み..."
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
                ${cands.map(cv => `<button type="button" data-sh-pick-venue="${esc(cv.id)}" data-sh-pick-vname="${esc(cv.name)}" class="sh-pick-venue-cand min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold">📍 ${esc(cv.name)}</button>`).join('')}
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
          <input id="sh-ms-stage" type="text" aria-label="区分" maxlength="20" placeholder="区分(例:1ステ)"
            class="sm:col-span-3 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <input id="sh-ms-title" type="text" aria-label="曲名" maxlength="80" placeholder="曲名 *"
            class="sm:col-span-5 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <input id="sh-ms-comp" type="text" aria-label="作曲者" maxlength="40" placeholder="作曲者(任意)"
            class="sm:col-span-3 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold">
          <button type="button" id="sh-ms-add" aria-label="曲目を追加" class="sm:col-span-1 min-h-[44px] min-w-[44px] py-2 px-3 rounded-xl bg-navy-900 text-white text-xs font-extrabold">＋</button>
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

      <div class="sticky bottom-0 z-10 -mx-1 px-1 bg-white/95 backdrop-blur pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200">
        <button type="submit" id="sh-save-btn" class="w-full min-h-[44px] py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          💾 ${ev ? '履歴を更新する' : '過去ステージ履歴を保存する'}
        </button>
      </div>
    </form>
  `, root => {
    const listEl = root.querySelector('#sh-msongs-list');

    root.querySelector('#sh-open-venues-btn')?.addEventListener('click', async () => {
      if (ui._modalAutoDirty) {
        const ok = await openConfirmDialog({
          title: '未保存の変更',
          message: '入力中の内容を破棄して会場DBへ移動しますか？',
          confirmLabel: '破棄して移動',
          cancelLabel: '編集を続ける',
          tone: 'danger'
        });
        if (!ok) return;
      }
      closeModal(true, { skipStack: true });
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
          <button type="button" data-ms-del="${idx}" aria-label="曲目を削除" class="sh-ms-del min-w-[44px] min-h-[44px] px-2.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold flex items-center justify-center shrink-0">×</button>
        </div>
      `).join('') : '<p class="text-[10px] text-slate-500">手動曲目は未登録です（本番管理で登録済みの曲は自動で表示されます）</p>';

      listEl.querySelectorAll('.sh-ms-del').forEach(b => b.addEventListener('click', async () => {
        const idx = Number(b.dataset.msDel);
        const target = draftManualSongs[idx];
        if (!target) return;
        const ok = await openConfirmDialog({
          title: '曲目を削除しますか？',
          message: `「${target.title}」を手動曲目リストから削除します。`,
          confirmLabel: '削除する',
          tone: 'danger'
        });
        if (!ok) return;
        draftManualSongs.splice(idx, 1);
        renderManualList();
      }));
    };
    renderManualList();

    const addManualSong = () => {
      const stIn = root.querySelector('#sh-ms-stage');
      const tiIn = root.querySelector('#sh-ms-title');
      const cpIn = root.querySelector('#sh-ms-comp');
      const title = (tiIn?.value || '').trim();
      if (!title) {
        showToast('曲名を入力してください', 'warn');
        tiIn?.focus();
        return;
      }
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
      if (date >= getTodayISO()) {
        showToast('過去ステージ履歴は昨日以前の日付を入力してください（今後・本日の予定は「本番管理」へ登録）', 'warn');
        root.querySelector('#sh-date')?.focus();
        return;
      }
      const recUrlRaw = String(root.querySelector('#sh-rec-url')?.value || '').trim();
      if (recUrlRaw && !/^https?:\/\//i.test(recUrlRaw)) {
        showToast('URLは https:// から入力してください', 'warn');
        root.querySelector('#sh-rec-url')?.focus();
        return;
      }
      const saveBtn = root.querySelector('#sh-save-btn');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中...'; }
      try {
        const recUrl = recUrlRaw;
        const selectedVenueId = String(root.querySelector('#sh-venue-id')?.value || '').trim();
        const nextEv = {
          ...ev,
          id: ev?.id || genId('ev'),
          name,
          date,
          venue: String(root.querySelector('#sh-venue')?.value || '').trim(),
          venueId: selectedVenueId,
          note: String(root.querySelector('#sh-note')?.value || '').trim(),
          seriesKey: String(ev?.seriesKey || '').trim(),
          eventType: String(ev?.eventType || '').trim(),
          scheduleUrl: String(ev?.scheduleUrl || '').trim(),
          scheduleFiles: Array.isArray(ev?.scheduleFiles) ? ev.scheduleFiles : [],
          daySchedule: ev?.daySchedule || {},
          stages: Array.isArray(ev?.stages) ? ev.stages : [],
          songIds: Array.isArray(ev?.songIds) ? ev.songIds : [],
          result: String(root.querySelector('#sh-result')?.value || '').trim(),
          conductor: String(root.querySelector('#sh-cond')?.value || '').trim(),
          accompanist: String(root.querySelector('#sh-acc')?.value || '').trim(),
          recordingUrl: recUrl,
          reflection: String(root.querySelector('#sh-ref')?.value || '').trim(),
          manualSongs: draftManualSongs
        };
        if (typeof saveSingleEventInSupabase === 'function') {
          await saveSingleEventInSupabase(nextEv, {
            expectedUpdatedAt: ev?.updatedAt || null,
            overwriteScheduleFiles: false
          });
        } else {
          await mutateEventInSupabase(list => {
            const idx = list.findIndex(x => x.id === nextEv.id);
            if (idx >= 0) {
              list[idx] = { ...list[idx], ...nextEv };
              return list;
            }
            return [...list, nextEv];
          });
        }
        closeModal(true, { popStackOnForce: Boolean(modalOpts.pushStack) });
        renderView();
        showToast(ev ? '💾 過去ステージ履歴を更新しました' : '✅ 過去ステージ履歴を追加しました', 'success');
      } catch (err) {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存する'; }
        showToast(`保存エラー：${err?.message || err}`, 'error');
      }
    });
  }, { wide: true, pushStack: modalOpts.pushStack });
}

/**
 * 過去ステージ詳細モーダル（第2階層：曲目・振り返り・関連日誌・各種導線）
 */
function openStageHistoryDetailModal(eventId) {
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const ev = allEvents.find(x => x && x.id === eventId);
  if (!ev) return;

  const canEdit = canManageStageHistory();
  const fy = getEventFiscalYear(ev.date);
  const useStg = typeof hasEventStages === 'function' && hasEventStages(ev);
  const stagesWithSongs = useStg ? getEventStagesWithSongs(ev) : [];
  const evSongs = typeof getEventSongs === 'function' ? getEventSongs(ev) : [];
  const manualSongs = getManualSongsNormalized(ev);
  const adminTasks = Array.isArray(db.adminTasks) ? db.adminTasks : [];
  const linkedTasks = adminTasks.filter(t => t && (
    String(t.event_id || '') === String(ev.id) ||
    (Array.isArray(t.event_ids) && t.event_ids.some(x => String(x) === String(ev.id)))
  ));
  const linkedDiaries = typeof getDiaryPlansForEvent === 'function' ? getDiaryPlansForEvent(ev) : [];
  const evDate = String(ev.date || '').slice(0, 10);
  const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const vName = vObj?.name || ev.venue || '';
  const mapUrl = vObj?.map_url && /^https?:\/\//i.test(String(vObj.map_url).trim()) ? String(vObj.map_url).trim() : '';
  const recHref = safeHttpUrl(ev.recordingUrl);

  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${fy ? `<span class="px-2 py-0.5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold">${esc(fy)}年度</span>` : ''}
            <span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-extrabold">📅 ${esc(formatJPDate(ev.date))}</span>
            ${ev.result ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">🏆 ${esc(ev.result)}</span>` : ''}
          </div>
          <h3 class="text-base font-extrabold text-slate-900 leading-snug break-words">🎤 ${esc(ev.name)}</h3>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${canEdit ? `
            <button type="button" id="shd-edit-btn"
              class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-800 text-xs font-extrabold">
              ✏️ 編集
            </button>
          ` : ''}
          <button type="button" data-close-modal="1" aria-label="閉じる" class="w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>
        </div>
      </div>

      ${(vName || ev.conductor || ev.accompanist) ? `
        <div class="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-xs font-bold text-slate-600">
          ${vName ? (
            vObj
              ? `<button type="button" data-jump-venue="${esc(vObj.id)}" class="shd-venue-jump inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold transition">📍 ${esc(vName)} ›</button>`
                + (mapUrl ? `<a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-extrabold transition">🗺️ 地図 ↗</a>` : '')
              : `<span>📍 ${esc(vName)}</span>`
          ) : ''}
          ${ev.conductor ? `<span>🎼 指揮：${esc(ev.conductor)}</span>` : ''}
          ${ev.accompanist ? `<span>🎹 伴奏：${esc(ev.accompanist)}</span>` : ''}
        </div>
      ` : ''}

      ${useStg ? `
        <div class="space-y-2">
          ${stagesWithSongs.map(st => `
            <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <p class="text-[11px] font-extrabold text-indigo-900">🗂️ ${esc(st.label)}${st.title ? `：${esc(st.title)}` : ''}</p>
              <div class="space-y-1">
                ${st.songs.map((s, idx) => `
                  <button type="button" data-shd-song="${esc(s.id)}"
                    class="w-full px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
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
          <p class="text-[11px] font-extrabold text-slate-500">🎵 演奏曲目</p>
          ${evSongs.map((s, idx) => `
            <button type="button" data-shd-song="${esc(s.id)}"
              class="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
              <span class="text-xs font-extrabold text-slate-800 truncate">${idx + 1}. ${esc(s.title)}${s.composer && s.composer !== '未設定' ? ` <span class="text-[10px] font-bold text-slate-400">/ ${esc(s.composer)}</span>` : ''}</span>
              <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">履歴 ›</span>
            </button>
          `).join('')}
        </div>
      ` : '')}

      ${manualSongs.length ? `
        <div class="p-2.5 rounded-2xl bg-indigo-50/50 border border-indigo-100 space-y-1">
          <p class="text-[10px] font-extrabold text-indigo-900">🎵 演奏曲目記録</p>
          ${manualSongs.map((ms, idx) => `
            <div class="flex items-center gap-1.5 text-xs flex-wrap">
              <span class="text-[10px] font-extrabold text-indigo-700">${idx + 1}.</span>
              ${ms.stage ? `<span class="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">${esc(ms.stage)}</span>` : ''}
              <span class="font-extrabold text-slate-800">${esc(ms.title)}</span>
              ${ms.composer ? `<span class="text-[10px] font-bold text-slate-500">/ ${esc(ms.composer)}</span>` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${ev.reflection ? `
        <div class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-1">
          <p class="text-[10px] font-extrabold text-amber-900">📝 振り返り・引き継ぎメモ</p>
          <p class="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed break-words">${esc(ev.reflection)}</p>
        </div>
      ` : ''}

      ${ev.note ? `<p class="text-xs text-slate-500 whitespace-pre-wrap break-words">ℹ️ ${esc(ev.note)}</p>` : ''}

      ${linkedDiaries.length ? `
        <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <p class="text-[10px] font-extrabold text-slate-600">📖 関連する練習日誌（${linkedDiaries.length}件）</p>
          <div class="space-y-1">
            ${linkedDiaries.slice(0, 5).map(dp => {
              const pd = String(dp.date || '').slice(0, 10);
              const isSameDay = pd === evDate;
              const excerpt = String(dp.actual_log || dp.goal || '').trim().replace(/\s+/g, ' ').slice(0, 56);
              return `
                <button type="button" data-shd-diary="${esc(pd)}"
                  class="w-full px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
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

      <div class="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-200">
        <div class="flex items-center gap-2 flex-wrap">
          ${recHref ? `
            <a href="${esc(recHref)}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">
              🎧 録音・動画を開く ↗
            </a>
          ` : ''}
          ${linkedTasks.length ? `
            <button type="button" id="shd-jump-tasks"
              class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-amber-50 border border-slate-200 text-slate-700 text-xs font-extrabold">
              📋 関連事務タスク (${linkedTasks.length}件) ›
            </button>
          ` : ''}
          ${evDate ? `
            <button type="button" data-shd-diary="${esc(evDate)}"
              class="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-indigo-50 border border-slate-200 text-slate-700 hover:text-indigo-800 text-xs font-extrabold">
              📖 当日の練習日誌 ›
            </button>
          ` : ''}
        </div>
        <button type="button" data-close-modal="1" class="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    </div>
  `, root => {
    root.querySelector('#shd-edit-btn')?.addEventListener('click', () => {
      openStageHistoryEditorModal(ev, { pushStack: () => openStageHistoryDetailModal(ev.id) });
    });
    root.querySelectorAll('.shd-venue-jump').forEach(btn => {
      btn.addEventListener('click', () => closeModal(true, { skipStack: true }));
    });
    root.querySelectorAll('[data-shd-song]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.shdSong;
        if (!sid) return;
        closeModal(true, { skipStack: true });
        if (typeof openSongDetailTab === 'function') {
          openSongDetailTab(sid);
          return;
        }
        ui.selectedSongId = sid;
        ui.tab = 'songs';
        renderView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    root.querySelector('#shd-jump-tasks')?.addEventListener('click', () => {
      closeModal(true, { skipStack: true });
      ui.adminTaskTab = 'past';
      ui.adminTaskPastOnlyDone = false;
      ui.tab = 'adminTasks';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    root.querySelectorAll('[data-shd-diary]').forEach(btn => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.shdDiary;
        closeModal(true, { skipStack: true });
        if (d && typeof openDiaryDateTab === 'function') openDiaryDateTab(d);
      });
    });
  }, { wide: true, dirtyGuard: false });
}

function getPastStageHistoryEvents() {
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  return allEvents.filter(ev => ev?.date && daysUntil(ev.date) < 0).reverse();
}

function renderStageHistoryResultsHTML(pastEventsArg) {
  const pastEvents = Array.isArray(pastEventsArg) ? pastEventsArg : getPastStageHistoryEvents();
  const canEdit = canManageStageHistory();
  const fyFilter = ui.stageHistoryFyFilter || 'all';
  const kw = String(ui.stageHistoryKw || '').trim().toLowerCase();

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

  const grouped = new Map();
  filtered.forEach(ev => {
    const fy = getEventFiscalYear(ev.date) || '不明';
    if (!grouped.has(fy)) grouped.set(fy, []);
    grouped.get(fy).push(ev);
  });

  const adminTasks = Array.isArray(db.adminTasks) ? db.adminTasks : [];

  if (!filtered.length) {
    const hasFilter = fyFilter !== 'all' || Boolean(kw);
    return `
      <div class="p-8 rounded-3xl bg-white border border-slate-200 text-center space-y-2.5">
        <p class="text-sm font-extrabold text-slate-600">該当する過去のステージ履歴はありません</p>
        ${hasFilter ? '<button type="button" id="sh-reset-filter-btn" class="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">🔄 検索・年度フィルタをクリア</button>' : ''}
        ${canEdit ? '<p class="text-[11px] text-slate-500">右上の「＋ 過去ステージ追記」から過去の演奏会やコンクールを記録できます。</p>' : ''}
      </div>
    `;
  }

  const fyEntries = [...grouped.entries()];
  const forceExpandAll = Boolean(kw) || fyFilter !== 'all';
  const openFySet = ui.stageHistoryOpenFys instanceof Set ? ui.stageHistoryOpenFys : null;

  return fyEntries.map(([fy, evs], fyIdx) => {
    const fyKey = String(fy);
    const isFyOpen = forceExpandAll || (openFySet ? openFySet.has(fyKey) : fyIdx < 2);
    return `
    <section class="space-y-2">
      <button type="button" data-sh-fy-toggle="${esc(fyKey)}" aria-expanded="${isFyOpen ? 'true' : 'false'}"
        class="sh-toggle-fy-btn w-full flex items-center justify-between gap-2 px-1 py-1 rounded-xl hover:bg-slate-100 transition text-left">
        <span class="flex items-center gap-2">
          <span class="px-2.5 py-0.5 rounded-xl bg-navy-900 text-white text-[11px] font-extrabold">${esc(fy)}年度</span>
          <span class="text-[11px] font-bold text-slate-500">${evs.length}ステージ</span>
        </span>
        <span class="text-[11px] font-extrabold text-slate-500">${isFyOpen ? '▲ 閉じる' : '▼ 展開'}</span>
      </button>

      ${isFyOpen ? `<div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start">
        ${evs.map(ev => {
          const useStg = typeof hasEventStages === 'function' && hasEventStages(ev);
          const stagesWithSongs = useStg ? getEventStagesWithSongs(ev) : [];
          const evSongs = typeof getEventSongs === 'function' ? getEventSongs(ev) : [];
          const manualSongs = getManualSongsNormalized(ev);
          const linkedTasks = adminTasks.filter(t => t && (
            String(t.event_id || '') === String(ev.id) ||
            (Array.isArray(t.event_ids) && t.event_ids.some(x => String(x) === String(ev.id)))
          ));
          const linkedDiaries = typeof getDiaryPlansForEvent === 'function' ? getDiaryPlansForEvent(ev) : [];
          const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
          const vName = vObj?.name || ev.venue || '';

          const subMeta = [
            vName ? `📍 ${vName}` : '',
            ev.conductor ? `指揮: ${ev.conductor}` : '',
            ev.accompanist ? `伴奏: ${ev.accompanist}` : ''
          ].filter(Boolean).join(' ・ ');

          const songTitles = [...new Set([
            ...(useStg ? stagesWithSongs.flatMap(st => st.songs.map(s => s.title)) : evSongs.map(s => s.title)),
            ...manualSongs.map(ms => ms.title)
          ].map(t => String(t || '').trim()).filter(Boolean))];
          const songPreview = songTitles.length
            ? `🎵 ${songTitles.slice(0, 2).join('、')}${songTitles.length > 2 ? ` ほか${songTitles.length - 2}曲` : ''}`
            : '';

          const footerItems = [
            ev.reflection ? '📝 振り返り' : '',
            safeHttpUrl(ev.recordingUrl) ? '🎧 音源・動画' : '',
            linkedDiaries.length ? `📖 日誌 ${linkedDiaries.length}` : '',
            linkedTasks.length ? `📋 タスク ${linkedTasks.length}` : ''
          ].filter(Boolean);

          return `
            <article data-sh-detail="${esc(ev.id)}" role="button" tabindex="0"
              class="sh-card cursor-pointer p-3.5 rounded-2xl bg-white border border-slate-200 hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm space-y-1.5 transition">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span class="text-[11px] font-bold text-slate-500">${esc(formatJPDate(ev.date))}</span>
                  ${ev.result ? `<span class="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-extrabold">🏆 ${esc(ev.result)}</span>` : ''}
                </div>
                <span class="text-xs font-extrabold text-slate-500 shrink-0">›</span>
              </div>

              <h3 class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(ev.name)}</h3>

              ${subMeta ? `<p class="text-[11px] font-bold text-slate-500 truncate">${esc(subMeta)}</p>` : ''}
              ${songPreview ? `<p class="text-xs text-slate-600 truncate">${esc(songPreview)}</p>` : ''}

              ${footerItems.length ? `
                <div class="flex items-center gap-2.5 flex-wrap pt-1 border-t border-slate-100 text-[10px] font-bold text-slate-400">
                  ${footerItems.map(item => `<span>${esc(item)}</span>`).join('')}
                </div>
              ` : ''}
            </article>
          `;
        }).join('')}
      </div>` : ''}
    </section>
  `;
  }).join('');
}

function renderStageHistoryView() {
  const allEvents = (typeof getEventsList === 'function' ? getEventsList() : (db.events || []))
    .filter(ev => !(typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev)));
  const pastEvents = allEvents.filter(ev => ev?.date && daysUntil(ev.date) < 0).reverse();
  const canEdit = canManageStageHistory();
  const fyFilter = ui.stageHistoryFyFilter || 'all';
  const fiscalYears = [...new Set(pastEvents.map(ev => getEventFiscalYear(ev.date)).filter(Boolean))].sort((a, b) => b - a);
  const upcomingCount = allEvents.filter(ev => ev?.date && daysUntil(ev.date) >= 0).length;

  return `
    <div class="space-y-3 animate-fade pb-6">
      <div class="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm flex-wrap">
        <button type="button" data-jump-tab="events" class="jump-tab-btn flex-1 py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-extrabold">
          🎤 今後の本番（${upcomingCount}）
        </button>
        <button type="button" data-jump-tab="stageHistory" class="jump-tab-btn flex-1 py-2 px-3 rounded-xl bg-navy-900 text-white text-xs font-extrabold shadow-sm">
          🏛️ 過去ステージ履歴（${pastEvents.length}）
        </button>
        ${typeof canManageEvents === 'function' && canManageEvents() ? `
          <button type="button" data-jump-tab="manageEvents" class="jump-tab-btn py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-xs font-extrabold shrink-0">
            ✏️ 本番作成・管理
          </button>
        ` : ''}
      </div>
      <!-- ヘッダー・検索・年度フィルタ一体パネル -->
      <section class="bg-white rounded-3xl border border-slate-200 p-4 space-y-2.5 shadow-sm">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-extrabold text-slate-900">🏛️ 過去のステージ履歴</h2>
            <span class="text-xs font-bold text-slate-500">${pastEvents.length}件</span>
          </div>
          ${canEdit ? `
            <button type="button" id="sh-add-btn"
              class="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shrink-0 transition">
              ＋ 過去ステージ追記
            </button>
          ` : ''}
        </div>
        <div class="flex flex-wrap gap-2">
          <input id="sh-kw" type="search" aria-label="過去ステージを検索" value="${esc(ui.stageHistoryKw || '')}"
            placeholder="🔍 本番名・曲名・会場・賞・指揮者で検索..."
            class="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <select id="sh-fy-f" aria-label="年度で絞り込み" class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="all">📅 全年度 (${pastEvents.length})</option>
            ${fiscalYears.map(y => `<option value="${esc(y)}" ${String(fyFilter) === String(y) ? 'selected' : ''}>${esc(y)}年度</option>`).join('')}
          </select>
        </div>
      </section>

      <!-- 年度別コンパクトカード一覧 -->
      <div id="sh-results-wrap" class="space-y-3">
        ${renderStageHistoryResultsHTML(pastEvents)}
      </div>
    </div>
  `;
}

function bindStageHistoryResultCards(scopeRoot) {
  const root = scopeRoot || document;
  root.querySelector('#sh-reset-filter-btn')?.addEventListener('click', () => {
    ui.stageHistoryFyFilter = 'all';
    ui.stageHistoryKw = '';
    const kwEl = document.getElementById('sh-kw');
    if (kwEl) kwEl.value = '';
    const fyEl = document.getElementById('sh-fy-f');
    if (fyEl) fyEl.value = 'all';
    renderView();
  });
  root.querySelectorAll('.sh-toggle-fy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const fyKey = btn.dataset.shFyToggle || '';
      if (!fyKey) return;
      if (!(ui.stageHistoryOpenFys instanceof Set)) {
        const pastEvs = getPastStageHistoryEvents();
        const fys = [...new Set(pastEvs.map(ev => String(getEventFiscalYear(ev.date) || '不明')))];
        ui.stageHistoryOpenFys = new Set(fys.slice(0, 2));
      }
      if (ui.stageHistoryOpenFys.has(fyKey)) ui.stageHistoryOpenFys.delete(fyKey);
      else ui.stageHistoryOpenFys.add(fyKey);
      const wrap = document.getElementById('sh-results-wrap');
      if (wrap) {
        wrap.innerHTML = renderStageHistoryResultsHTML();
        bindStageHistoryResultCards(wrap);
      } else {
        renderView();
      }
    });
  });
  root.querySelectorAll('.sh-card[data-sh-detail]').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('button, a, input, select')) return;
      openStageHistoryDetailModal(card.dataset.shDetail);
    });
    card.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button, a, input, select')) return;
      e.preventDefault();
      openStageHistoryDetailModal(card.dataset.shDetail);
    });
  });
}

function bindStageHistoryView() {
  document.getElementById('sh-add-btn')?.addEventListener('click', () => openStageHistoryEditorModal(null));

  const shKw = document.getElementById('sh-kw');
  const resultsWrap = document.getElementById('sh-results-wrap');
  const updateResultsOnly = nextVal => {
    ui.stageHistoryKw = nextVal;
    if (resultsWrap) {
      resultsWrap.innerHTML = renderStageHistoryResultsHTML();
      bindStageHistoryResultCards(resultsWrap);
    } else {
      renderView();
    }
  };
  if (shKw) {
    if (typeof bindImeSafeSearchInput === 'function') {
      bindImeSafeSearchInput(shKw, { debounceMs: 150, onSearch: updateResultsOnly });
    } else {
      shKw.addEventListener('input', e => updateResultsOnly(e.target.value));
    }
  }

  document.getElementById('sh-fy-f')?.addEventListener('change', e => {
    ui.stageHistoryFyFilter = e.target.value;
    renderView();
  });

  bindStageHistoryResultCards(resultsWrap || document);
}

window.ChoirViews.stageHistory = {
  title: '🏛️ 過去ステージ履歴',
  render: renderStageHistoryView,
  bind: bindStageHistoryView
};

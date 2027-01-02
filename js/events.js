/** ChoirLog Events & Stages Module */
// ============================================================================
// ChoirLog 機能モジュール②：本番・ステージ予定 ＆ ステージ区分・曲順管理 [v18]
// ============================================================================
// 配置先：js/events.js
// ・単一プログラム（コンクール等）と複数ステージ制（定期演奏会の1ステ・2ステ・アンコール等）の両対応
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. ステージ区分・本番逆引きヘルパー（曲画面・トップ画面からも参照）
// ----------------------------------------------------------------------------

/**
 * 本番データにステージ区分（1ステ・2ステ等）が設定されているか判定する
 */
function hasEventStages(ev) {
  return Boolean(ev && Array.isArray(ev.stages) && ev.stages.length > 0);
}

/**
 * ステージ配列から全演奏曲IDを出演順にフラット化（重複除外）して返す
 */
function flattenEventStageSongIds(stages) {
  if (!Array.isArray(stages)) return [];
  const seen = new Set();
  const result = [];
  stages.forEach(st => {
    (Array.isArray(st?.songIds) ? st.songIds : []).forEach(id => {
      if (id && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    });
  });
  return result;
}

/**
 * 本番のステージ区分ごとに解決済みの曲オブジェクト配列を添えて返す
 */
function getEventStagesWithSongs(ev, songsById = null) {
  if (!hasEventStages(ev)) return [];
  const songMap = songsById instanceof Map
    ? songsById
    : (typeof getSongByIdMap === 'function' ? getSongByIdMap() : new Map((db.songs || []).map(s => [String(s.id), s])));
  return ev.stages.map((st, idx) => {
    const ids = Array.isArray(st.songIds) ? st.songIds : [];
    const songs = ids.map(id => songMap.get(String(id))).filter(Boolean);
    return {
      id: st.id || `stg_${idx + 1}`,
      label: String(st.label || '').trim() || `第${idx + 1}ステージ`,
      title: String(st.title || '').trim(),
      songIds: songs.map(s => s.id),
      songs
    };
  });
}

/**
 * 指定した曲がその本番のどのステージ区分に入っているかラベル配列を返す
 */
function getSongStageLabelsInEvent(ev, songId) {
  if (!songId || !hasEventStages(ev)) return [];
  return ev.stages
    .map((st, idx) => ({
      hasSong: Array.isArray(st?.songIds) && st.songIds.includes(songId),
      label: String(st?.label || '').trim() || `第${idx + 1}ステージ`
    }))
    .filter(x => x.hasSong)
    .map(x => x.label);
}

/**
 * 指定した曲が演奏曲に含まれている本番一覧を返す
 */
function getEventsForSong(songId) {
  if (!songId) return [];
  return getEventsList().filter(ev => {
    if (Array.isArray(ev.songIds) && ev.songIds.includes(songId)) return true;
    if (hasEventStages(ev) && ev.stages.some(st => Array.isArray(st.songIds) && st.songIds.includes(songId))) return true;
    return false;
  });
}

// ----------------------------------------------------------------------------
// 2. 画面①：🎤 本番・ステージ予定（全員閲覧・ステージ区分表示＆曲詳細へ1タップ移動）
// ----------------------------------------------------------------------------

function renderEventSongButtonHTML(s, idx) {
  const msList = Array.isArray(s.milestones) ? s.milestones : [];
  const doneMs = msList.filter(m => m.done).length;
  const myPart = (profile?.song_parts || {})[s.id] || '';
  const isArchived = s.active === false;
  const partLabel = myPart === '__none__' ? '不参加' : (myPart ? myPart : (isArchived ? '' : 'パート未選択'));
  const attrs = getSongAttrs(s.id);

  return `
    <button type="button" data-open-song-from-ev="${esc(s.id)}"
      class="open-song-from-ev-btn w-full px-3 py-2 rounded-2xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-left flex items-center justify-between gap-2 transition">
      <div class="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
        <span class="w-5 h-5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
        <span class="text-xs font-extrabold text-slate-900 break-words">${esc(s.title)}</span>
        ${attrs.suiteName ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[9px] font-extrabold">📚 ${esc(attrs.suiteName)}${attrs.suiteOrder ? ` #${attrs.suiteOrder}` : ''}</span>` : ''}
        ${(!isNonSingingStaffProfile() && partLabel) ? `<span class="px-1.5 py-0.5 rounded ${myPart === '__none__' ? 'bg-slate-200 text-slate-600' : (myPart ? 'bg-violet-100 text-violet-900' : 'bg-amber-100 text-amber-900')} text-[9px] font-extrabold">${esc(partLabel)}</span>` : ''}
        ${isArchived ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 text-[9px] font-extrabold">過去曲</span>' : (msList.length ? `<span class="text-[10px] font-bold text-emerald-700">🚩${doneMs}/${msList.length}</span>` : '')}
      </div>
      <span class="text-[11px] font-extrabold text-indigo-600 shrink-0">${isArchived ? '履歴 ›' : '詳細 ›'}</span>
    </button>
  `;
}

function isScheduleImageFile(f) {
  const mime = String(f?.mime || '').toLowerCase();
  const url = String(f?.url || '').toLowerCase();
  const name = String(f?.name || '').toLowerCase();
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic|heif)(\?|$)/.test(url) || /\.(png|jpe?g|webp|gif|heic|heif)$/.test(name);
}

function canDeleteEventScheduleFile(f) {
  if (!f || !profile?.is_approved || !isActiveMemberProfile()) return false;
  if (canManageEvents()) return true;
  if (f.uploadedByUid && currentUser?.id) return f.uploadedByUid === currentUser.id;
  if (!f.uploadedByUid && profile?.nickname && f.uploadedBy) return f.uploadedBy === profile.nickname;
  return false;
}
window.canDeleteEventScheduleFile = canDeleteEventScheduleFile;

function renderEventScheduleSectionHTML(ev, isPast = false) {
  const files = Array.isArray(ev?.scheduleFiles) ? ev.scheduleFiles : [];
  const url = String(ev?.scheduleUrl || '').trim();
  const canUpload = Boolean(profile?.is_approved && !isPast);
  const hasRich = typeof renderRichEventDayScheduleHTML === 'function';
  if (!hasRich && !files.length && !url && !canUpload) return '';

  const richTopHtml = hasRich ? renderRichEventDayScheduleHTML(ev, isPast) : `
    <div class="pt-2 border-t border-slate-100 space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="text-[10px] font-extrabold text-slate-500">📅 当日予定表・配布資料${files.length ? `（${files.length}件）` : ''}</p>
        ${canUpload ? `
          <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold cursor-pointer focus-within:ring-2 focus-within:ring-indigo-500">
            <span>📎 予定表（画像・PDF）を追加</span>
            <input type="file" accept="image/*,application/pdf" multiple data-ev-quick-upload="${esc(ev.id)}" class="ev-quick-upload-inp sr-only">
          </label>
        ` : ''}
      </div>
      ${safeHttpUrl(url) ? `
        <a href="${esc(safeHttpUrl(url))}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[11px] font-extrabold">
          🔗 外部の予定表リンクを開く ↗
        </a>
      ` : ''}
    </div>
  `;

  return `
    ${richTopHtml}
    ${files.length ? `
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          ${files.map(f => {
            const isImg = isScheduleImageFile(f);
            const canDel = canDeleteEventScheduleFile(f);
            const delBtnHtml = canDel ? `
              <button type="button"
                data-ev-del-id="${esc(ev.id)}"
                data-ev-del-fid="${esc(f.id || '')}"
                data-ev-del-url="${esc(f.url || '')}"
                data-ev-del-name="${esc(f.name || '予定表')}"
                class="ev-schedule-del-btn px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold shrink-0">
                🗑️ 削除
              </button>
            ` : '';
            const sbRef = typeof extractSupabaseStorageRef === 'function' ? extractSupabaseStorageRef(f) : null;
            const safeFileUrl = sbRef ? '' : safeHttpUrl(f.url);
            const signedAttrs = sbRef
              ? `data-signed-bucket="${esc(sbRef.bucket)}" data-signed-path="${esc(sbRef.path)}"`
              : '';
            if (isImg) {
              const thumbSrc = sbRef ? '' : safeHttpUrl(typeof getScheduleImagePreviewUrl === 'function' ? getScheduleImagePreviewUrl(f, 800) : f.url);
              const fullSrc = sbRef ? '' : safeHttpUrl(typeof getScheduleImagePreviewUrl === 'function' ? getScheduleImagePreviewUrl(f, 2000) : f.url);
              return `
                <div class="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 hover:border-indigo-300 transition flex flex-col">
                  <button type="button" ${signedAttrs} data-preview-img="${esc(fullSrc)}" data-preview-link="${esc(safeFileUrl)}" data-preview-name="${esc(f.name || '予定表')}"
                    class="ev-img-preview-btn group text-left w-full">
                    <img ${sbRef ? `data-signed-img-bucket="${esc(sbRef.bucket)}" data-signed-img-path="${esc(sbRef.path)}"` : `src="${esc(thumbSrc)}"`} alt="${esc(f.name || '予定表')}" loading="lazy" class="w-full h-36 object-cover bg-slate-100 group-hover:opacity-95">
                  </button>
                  <div class="px-2.5 py-1.5 flex items-center justify-between gap-1.5">
                    <button type="button" ${signedAttrs} data-preview-img="${esc(fullSrc)}" data-preview-link="${esc(safeFileUrl)}" data-preview-name="${esc(f.name || '予定表')}"
                      class="ev-img-preview-btn min-w-0 flex-1 text-left flex items-center gap-1.5">
                      <span class="text-[11px] font-extrabold text-slate-800 truncate">🖼️ ${esc(f.name || '予定表画像')}</span>
                      <span class="text-[10px] font-bold text-indigo-600 shrink-0">拡大 ›</span>
                    </button>
                    ${delBtnHtml}
                  </div>
                </div>
              `;
            }
            return `
              <div class="p-2.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-indigo-50/40 hover:border-indigo-300 flex items-center justify-between gap-2 transition">
                ${sbRef ? `
                  <button type="button" ${signedAttrs} class="ev-signed-file-btn min-w-0 flex-1 flex items-center justify-between gap-2 text-left">
                    <div class="min-w-0">
                      <p class="text-xs font-extrabold text-slate-800 truncate">📄 ${esc(f.name || '予定表ファイル')}</p>
                      ${f.uploadedBy ? `<p class="text-[10px] text-slate-500 truncate">提出: ${esc(f.uploadedBy)}</p>` : ''}
                    </div>
                    <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">開く ↗</span>
                  </button>
                ` : `
                  <a href="${esc(safeFileUrl || '#')}" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="text-xs font-extrabold text-slate-800 truncate">📄 ${esc(f.name || '予定表ファイル')}</p>
                      ${f.uploadedBy ? `<p class="text-[10px] text-slate-500 truncate">提出: ${esc(f.uploadedBy)}</p>` : ''}
                    </div>
                    <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">開く ↗</span>
                  </a>
                `}
                ${delBtnHtml}
              </div>
            `;
          }).join('')}
      </div>
    ` : ''}
  `;
}

function renderEventsView() {
  const allEvents = getEventsList();
  const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
  const events = allEvents.filter(ev => !isPartialEv(ev));
  const upcoming = events.filter(ev => daysUntil(ev.date) >= 0);
  const past = events.filter(ev => daysUntil(ev.date) < 0).reverse();

  // 曲詳細画面等から過去の本番を指定して遷移した場合も隠れず表示する
  const selectedIsPast = Boolean(ui.selectedEventId && past.some(ev => ev.id === ui.selectedEventId));
  const isPastOpen = Boolean(ui.showPastEvents || selectedIsPast);

  if (!ui.openEventRecordIds) ui.openEventRecordIds = {};
  if (!ui.openEventDiaryIds) ui.openEventDiaryIds = {};
  if (!ui.expandedEventIds) ui.expandedEventIds = {};

  // O(1) 描画索引（全本番カードのN×M二重走査を排除）
  const songsById = typeof getSongByIdMap === 'function'
    ? getSongByIdMap()
    : new Map((db.songs || []).map(s => [String(s.id), s]));
  const diaryIndex = typeof buildDiariesByEventIndex === 'function' ? buildDiariesByEventIndex() : null;
  const compCountIndex = typeof buildEventVisibleRecordCountsIndex === 'function' ? buildEventVisibleRecordCountsIndex() : null;
  const adminTaskCountsByEvent = new Map();
  (db.adminTasks || []).forEach(rawTask => {
    if (!rawTask) return;
    const t = typeof normalizeAdminTask === 'function' ? normalizeAdminTask(rawTask) : rawTask;
    if (!t) return;
    const evIds = Array.isArray(t.event_ids) && t.event_ids.length
      ? t.event_ids
      : (t.event_id ? [String(t.event_id)] : []);
    evIds.forEach(eid => {
      const key = String(eid || '').trim();
      if (!key) return;
      let stat = adminTaskCountsByEvent.get(key);
      if (!stat) { stat = { total: 0, open: 0 }; adminTaskCountsByEvent.set(key, stat); }
      stat.total += 1;
      if (t.status === 'open') stat.open += 1;
    });
  });

  // 親子連動マップ（親ID -> 子予定配列、ID -> イベント：一部部員の予定 meeting も含む）
  const eventByIdMap = new Map(allEvents.map(e => [String(e.id), e]));
  const childEventsByParentId = new Map();
  allEvents.forEach(e => {
    const pid = String(e.parentEventId || '').trim();
    if (!pid) return;
    if (!childEventsByParentId.has(pid)) childEventsByParentId.set(pid, []);
    childEventsByParentId.get(pid).push(e);
  });

  // 同日開催の複数本番を束ねるための日付別件数マップ
  const upcomingDateCount = new Map();
  upcoming.forEach(ev => {
    const d = String(ev.date || '').slice(0, 10);
    upcomingDateCount.set(d, (upcomingDateCount.get(d) || 0) + 1);
  });

  const parseCalParts = iso => {
    const clean = String(iso || '').slice(0, 10);
    const p = clean.split('-').map(Number);
    const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(clean) : '';
    if (p.length !== 3 || !p[1] || !p[2]) return { year: '', monthLabel: '', dayNum: '—', wd: '' };
    return { year: String(p[0]), monthLabel: `${p[1]}月`, dayNum: String(p[2]), wd };
  };

  const renderEventCard = (ev, isPast = false, sameDayCount = 1) => {
    const dLeft = daysUntil(ev.date);
    const cd = countdownBadge(dLeft);
    const cal = parseCalParts(ev.date);
    const useStg = hasEventStages(ev);
    const stagesWithSongs = useStg ? getEventStagesWithSongs(ev, songsById) : [];
    const evSongs = getEventSongs(ev, songsById);
    const totalSongCount = useStg
      ? stagesWithSongs.reduce((sum, st) => sum + st.songs.length, 0)
      : evSongs.length;
    const countSummary = totalSongCount !== evSongs.length
      ? `全${evSongs.length}曲・延べ${totalSongCount}曲`
      : `${totalSongCount}曲`;
    const isHighlight = Boolean(ui.selectedEventId && ui.selectedEventId === ev.id);
    const evMeta = typeof getEventTypeMeta === 'function'
      ? getEventTypeMeta(ev)
      : { icon: '🎤', shortLabel: '演奏会', recordTitle: '🎤 本番記録', badgeCls: 'bg-indigo-50 border-indigo-200 text-indigo-900', hasJudges: false, hasRanking: false };

    const calTopCls = isPast
      ? 'bg-slate-200 text-slate-700'
      : (dLeft <= 7 ? 'bg-rose-600 text-white' : (dLeft <= 21 ? 'bg-amber-400 text-navy-950' : 'bg-navy-900 text-white'));
    const calBoxBorder = isPast
      ? 'border-slate-200 bg-slate-50'
      : (dLeft <= 7 ? 'border-rose-200 bg-rose-50/50' : (dLeft <= 21 ? 'border-amber-300 bg-amber-50/40' : 'border-indigo-200 bg-indigo-50/40'));

    const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
    const vName = vObj?.name || ev.venue || '';
    const mapUrl = vObj?.map_url && /^https?:\/\//i.test(String(vObj.map_url).trim()) ? String(vObj.map_url).trim() : '';
    const ds = (typeof hasEventDaySchedule === 'function' && hasEventDaySchedule(ev) && typeof normalizeEventDaySchedule === 'function')
      ? normalizeEventDaySchedule(ev)
      : null;

    const recCnt = compCountIndex
      ? compCountIndex.getRecordCount(ev.id)
      : (typeof getEventVisibleRecordCount === 'function' ? getEventVisibleRecordCount(ev.id) : 0);
    const jCnt = compCountIndex
      ? compCountIndex.getJudgeCount(ev.id)
      : (typeof getEventVisibleJudgeCount === 'function' ? getEventVisibleJudgeCount(ev.id) : 0);
    const hasUnsavedNote = Boolean(
      ui.evNoteDrafts &&
      ui.evNoteDrafts[ev.id] &&
      (String(ui.evNoteDrafts[ev.id].body || '').trim() || (Array.isArray(ui.evNoteDrafts[ev.id].files) && ui.evNoteDrafts[ev.id].files.length > 0))
    );
    const isRecOpen = ui.openEventRecordIds[ev.id] === undefined
      ? Boolean(isHighlight || hasUnsavedNote)
      : Boolean(ui.openEventRecordIds[ev.id]);
    const isDiaryOpen = Boolean(ui.openEventDiaryIds[ev.id]);
    const isCardOpen = ui.expandedEventIds[ev.id] === undefined
      ? Boolean(isHighlight || hasUnsavedNote)
      : Boolean(ui.expandedEventIds[ev.id]);

    const canAdmin = typeof canManageAdminTasks === 'function' && canManageAdminTasks();
    const taskStat = adminTaskCountsByEvent.get(String(ev.id)) || { total: 0, open: 0 };
    const linkedTaskCount = taskStat.total;
    const openTasks = taskStat.open;
    const linkedDiaries = typeof getDiaryPlansForEvent === 'function' ? getDiaryPlansForEvent(ev, diaryIndex) : [];
    const evDate = String(ev.date || '').slice(0, 10);
    const parentEvObj = ev.parentEventId ? (eventByIdMap.get(String(ev.parentEventId)) || null) : null;
    const parentOffsetLabel = parentEvObj
      ? (typeof formatParentEventOffsetLabel === 'function' ? formatParentEventOffsetLabel(ev.parentOffsetDays) : '連動')
      : '';
    const childEvents = childEventsByParentId.get(String(ev.id)) || [];

    const recSummaryParts = [];
    if (evMeta.hasJudges && jCnt > 0) recSummaryParts.push(`${evMeta.hasRanking ? '審査' : '講評'}${jCnt}名`);
    if (recCnt > 0) recSummaryParts.push(`記録${recCnt}件`);
    const recSummaryText = recSummaryParts.length ? `（${recSummaryParts.join('・')}）` : '';

    const compactMetaParts = [];
    compactMetaParts.push(vName ? `📍 ${vName}` : '📍 会場未定');
    if (evSongs.length > 0) compactMetaParts.push(`🎼 ${evSongs.length}曲`);
    if (childEvents.length > 0) compactMetaParts.push(`🔗 連動 ${childEvents.length}件`);
    if (ds && ds.status !== 'draft' && ds.gatherTime) compactMetaParts.push(`集合 ${ds.gatherTime}`);
    if (ds && ds.status !== 'draft' && ds.stageTime) compactMetaParts.push(`本番 ${ds.stageTime}`);
    if (openTasks > 0) compactMetaParts.push(`残タスク ${openTasks}`);
    if (recCnt > 0 || jCnt > 0) compactMetaParts.push(`記録 ${recCnt + jCnt}`);

    return `
      <article id="ev-card-${esc(ev.id)}" data-event-card="${esc(ev.id)}" class="${isCardOpen ? 'p-4 sm:p-5 space-y-3.5' : 'p-3 sm:p-3.5'} rounded-3xl bg-white border ${isHighlight ? 'border-indigo-400 ring-2 ring-indigo-100 shadow-md' : (isPast ? 'border-slate-200 opacity-85' : 'border-slate-200 shadow-sm')} transition">
        <!-- ヘッダー（タップで詳細を展開／折りたたみ） -->
        <button type="button" data-ev-toggle-card="${esc(ev.id)}" aria-expanded="${isCardOpen ? 'true' : 'false'}"
          class="ev-toggle-card-btn w-full text-left flex items-center gap-3">
          <div class="w-14 rounded-2xl border ${calBoxBorder} overflow-hidden text-center shrink-0">
            <div class="py-0.5 px-1 text-[10px] font-extrabold ${calTopCls}">
              ${esc(cal.monthLabel || '日程')}
            </div>
            <div class="py-1 px-1">
              <p class="text-base sm:text-lg font-extrabold text-slate-900 leading-none">${esc(cal.dayNum)}<span class="text-[10px] font-bold text-slate-600 ml-0.5">(${esc(cal.wd)})</span></p>
              <p class="text-[9px] font-extrabold mt-0.5 ${dLeft === 0 ? 'text-rose-600' : (dLeft > 0 && dLeft <= 7 ? 'text-rose-600' : 'text-slate-600')}">${esc(cd.text)}</p>
            </div>
          </div>

          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold ${evMeta.badgeCls}">${evMeta.icon} ${esc(evMeta.shortLabel)}</span>
              ${parentEvObj ? `<span class="px-1.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 text-[10px] font-extrabold">🔗 ${esc(parentEvObj.name)}の${esc(parentOffsetLabel)}</span>` : ''}
              ${sameDayCount > 1 ? '<span class="px-1.5 py-0.5 rounded-md bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">同日</span>' : ''}
              ${isPast ? `<span class="text-[10px] font-bold text-slate-500">${esc(cal.year)}年</span>` : ''}
            </div>
            <h3 class="text-sm sm:text-base font-extrabold text-slate-900 leading-snug break-words">${esc(ev.name)}</h3>
            <p class="text-[11px] font-bold text-slate-500 truncate">${esc(compactMetaParts.join(' ・ '))}</p>
          </div>

          <span class="px-2 py-1 rounded-xl ${isCardOpen ? 'bg-navy-900 text-white' : 'bg-slate-100 text-slate-600'} text-[10px] font-extrabold shrink-0 whitespace-nowrap transition">
            ${isCardOpen ? '閉じる ▲' : '詳細 ›'}
          </span>
        </button>

        ${isCardOpen ? `
        <div class="space-y-3.5 pt-2.5 border-t border-slate-100">
          <!-- 会場・時刻・編集・メモ -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                ${vName ? (vObj ? `
                  <button type="button" data-jump-venue="${esc(vObj.id)}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[11px] font-extrabold transition">
                    📍 ${esc(vName)} ›
                  </button>
                  ${mapUrl ? `<a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold transition">🗺️ 地図 ↗</a>` : ''}
                ` : `
                  <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">📍 ${esc(vName)}</span>
                `) : '<span class="text-[11px] font-bold text-slate-500">📍 会場未定</span>'}

                ${ds && ds.status !== 'draft' && ds.gatherTime ? `<span class="px-2 py-1 rounded-xl bg-indigo-600 text-white text-[10px] font-extrabold">⏰ 集合 ${esc(ds.gatherTime)}</span>` : ''}
                ${ds && ds.status !== 'draft' && ds.stageTime ? `<span class="px-2 py-1 rounded-xl bg-amber-400 text-navy-950 text-[10px] font-extrabold">🎤 本番 ${esc(ds.stageTime)}</span>` : ''}
                ${ev.seriesKey ? `<span class="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-extrabold">${esc(ev.seriesKey)}</span>` : ''}
              </div>
              ${canManageEvents() ? `
                <button type="button" data-ev-jump-edit="${esc(ev.id)}" class="ev-jump-edit-btn px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold shrink-0 whitespace-nowrap">
                  ✏️ 編集
                </button>
              ` : ''}
            </div>

            ${(ev.note && String(ev.note).trim() !== '[Googleカレンダー連携]') ? `
              <p class="text-xs text-slate-600 whitespace-pre-wrap break-words">📝 ${esc(String(ev.note).replace(/^\[Googleカレンダー連携\]\s*/, ''))}</p>
            ` : ''}

            ${childEvents.length ? `
              <div class="p-2.5 rounded-2xl bg-violet-50/50 border border-violet-200 space-y-1.5">
                <p class="text-[10px] font-extrabold text-violet-950">🔗 連動予定（${childEvents.length}件・本番日変更で一括同期）</p>
                <div class="space-y-1">
                  ${childEvents.map(ch => {
                    const chIsPartial = isPartialEv(ch);
                    const chOff = typeof formatParentEventOffsetLabel === 'function' ? formatParentEventOffsetLabel(ch.parentOffsetDays) : '連動';
                    const chVenueObj = ch.venueId && typeof getVenueById === 'function' ? getVenueById(ch.venueId) : null;
                    const chVenue = chVenueObj?.name || ch.venue || '';
                    return `
                      <div class="px-2.5 py-1.5 rounded-xl bg-white border ${chIsPartial ? 'border-violet-200' : 'border-teal-200'} flex items-center justify-between gap-2 flex-wrap">
                        <div class="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                          ${chIsPartial ? '<span class="px-1.5 py-0.5 rounded bg-violet-100 text-violet-900 text-[9px] font-extrabold shrink-0">👥 一部部員</span>' : ''}
                          <span class="px-1.5 py-0.5 rounded ${chIsPartial ? 'bg-violet-50 text-violet-800 border border-violet-200' : 'bg-teal-100 text-teal-900'} text-[9px] font-extrabold shrink-0">${esc(chOff)}</span>
                          <span class="text-[11px] font-extrabold text-slate-700 shrink-0">${esc(formatShortDate(ch.date))}</span>
                          <span class="text-[11px] font-extrabold text-slate-900 break-words">${esc(ch.name)}</span>
                          ${chVenue ? `<span class="text-[10px] font-bold text-slate-500">📍 ${esc(chVenue)}</span>` : ''}
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                          ${chIsPartial
                            ? `<button type="button" data-ev-jump-date="${esc(String(ch.date || '').slice(0, 10))}" class="ev-jump-date-btn px-2 py-0.5 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">📅 その日を見る</button>`
                            : `<button type="button" data-ev-jump-card="${esc(ch.id)}" class="ev-jump-card-btn px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">表示</button>`}
                          ${canManageEvents() ? `<button type="button" data-ev-jump-edit="${esc(ch.id)}" class="ev-jump-edit-btn px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold">編集</button>` : ''}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}
          </div>

        <!-- 演奏曲プログラム -->
        <div class="space-y-2 pt-2.5 border-t border-slate-100">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[11px] font-extrabold text-slate-700">
              ${useStg ? `🗂️ プログラム構成（${stagesWithSongs.length}ステージ・${countSummary}）` : `🎼 演奏曲プログラム（${evSongs.length}曲）`}
            </p>
          </div>

          ${useStg ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
              ${stagesWithSongs.map(st => {
                const isEncore = /アンコール|encore/i.test(st.label);
                const badgeCls = isEncore ? 'bg-amber-400 text-navy-950' : 'bg-indigo-600 text-white';
                const boxCls = isEncore ? 'bg-amber-50/40 border-amber-200' : 'bg-indigo-50/30 border-indigo-100';
                return `
                  <div class="p-3 rounded-2xl border ${boxCls} space-y-1.5">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${badgeCls} shrink-0">${esc(st.label)}</span>
                        ${st.title ? `<span class="text-xs font-extrabold text-slate-800 break-words">${esc(st.title)}</span>` : ''}
                      </div>
                      <span class="text-[10px] font-bold text-slate-500 shrink-0">${st.songs.length}曲</span>
                    </div>
                    ${st.songs.length ? `
                      <div class="space-y-1.5">
                        ${st.songs.map((s, idx) => renderEventSongButtonHTML(s, idx)).join('')}
                      </div>
                    ` : '<p class="text-[11px] text-slate-500 pl-1">演奏曲未設定</p>'}
                  </div>
                `;
              }).join('')}
            </div>
          ` : (evSongs.length ? `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-1.5">
              ${evSongs.map((s, idx) => renderEventSongButtonHTML(s, idx)).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">演奏曲はまだ設定されていません</p>')}
        </div>

        <!-- 当日スケジュール・経路・配布資料 -->
        ${renderEventScheduleSectionHTML(ev, isPast)}

        <!-- 大会運用・年度変数パック -->
        ${typeof renderEventOpsSummaryBarHTML === 'function' ? renderEventOpsSummaryBarHTML(ev) : ''}

        <!-- 下部アクション＆折りたたみバー（準備タスク・関連日誌・大会記録/講評をコンパクト集約） -->
        <div class="pt-2.5 border-t border-slate-100 space-y-2">
          <div class="flex items-center justify-between gap-1.5 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${linkedTaskCount ? `
                <button type="button" data-ev-open-atasks="${esc(ev.id)}"
                  class="ev-open-atasks-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">
                  📋 準備タスク（進行中 ${openTasks}/${linkedTaskCount}）›
                </button>
              ` : ''}
              ${canAdmin && !isPast ? `
                <button type="button" data-ev-tpl-id="${esc(ev.id)}" data-ev-tpl-name="${esc(ev.name || '')}" data-ev-tpl-date="${esc(evDate)}"
                  class="ev-create-tpl-task-btn px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold transition">
                  🧩 ${linkedTaskCount ? 'テンプレ追加' : '準備タスク作成'}
                </button>
              ` : ''}
              ${canAdmin ? `
                <button type="button" data-ev-link-atask="${esc(ev.id)}"
                  class="ev-link-atask-btn px-2 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold transition">
                  🔗 タスク紐づけ
                </button>
              ` : ''}
              ${linkedDiaries.length ? `
                <button type="button" data-ev-toggle-diary="${esc(ev.id)}"
                  class="ev-toggle-diary-btn px-2.5 py-1.5 rounded-xl ${isDiaryOpen ? 'bg-indigo-600 text-white' : 'bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900'} text-[10px] font-extrabold transition">
                  📖 関連日誌（${linkedDiaries.length}件）${isDiaryOpen ? '▲' : '▼'}
                </button>
              ` : (evDate ? `
                <button type="button" data-ev-open-diary="${esc(evDate)}"
                  class="ev-open-diary-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold transition">
                  📖 当日の日誌 ›
                </button>
              ` : '')}
            </div>

            ${typeof renderEventRecordsSectionHTML === 'function' ? `
              <button type="button" data-ev-toggle-records="${esc(ev.id)}"
                class="ev-toggle-records-btn px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition ${isRecOpen ? 'bg-navy-900 text-white border-navy-900' : ((recCnt || jCnt) ? 'bg-violet-50 hover:bg-violet-100 border-violet-200 text-violet-900' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700')}">
                ${isRecOpen ? `▲ ${esc(evMeta.recordTitle || '記録・講評')}を閉じる` : `▼ ${esc(evMeta.recordTitle || '記録・講評')}${esc(recSummaryText)}`}
              </button>
            ` : ''}
          </div>

          ${(isDiaryOpen && linkedDiaries.length) ? `
            <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-extrabold text-slate-600">📖 関連する練習日誌</span>
                ${evDate ? `<button type="button" data-ev-open-diary="${esc(evDate)}" class="ev-open-diary-btn text-[10px] font-extrabold text-indigo-600 hover:underline">本番当日の日誌を開く ›</button>` : ''}
              </div>
              ${linkedDiaries.slice(0, 5).map(dp => {
                const pd = String(dp.date || '').slice(0, 10);
                const isSameDay = pd === evDate;
                const excerpt = String(dp.actual_log || dp.goal || '').trim().replace(/\s+/g, ' ').slice(0, 60);
                return `
                  <button type="button" data-ev-open-diary="${esc(pd)}"
                    class="ev-open-diary-btn w-full px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-left flex items-center justify-between gap-2 transition">
                    <div class="min-w-0 flex items-center gap-1.5">
                      <span class="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-extrabold text-slate-700 shrink-0">${esc(formatShortDate(pd))}</span>
                      ${isSameDay ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold shrink-0">当日</span>' : ''}
                      <span class="text-[11px] font-bold text-slate-700 truncate">${esc(excerpt || '練習記録を見る')}</span>
                    </div>
                    <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">開く ›</span>
                  </button>
                `;
              }).join('')}
            </div>
          ` : ''}

          ${(isRecOpen && typeof renderEventRecordsSectionHTML === 'function') ? renderEventRecordsSectionHTML(ev) : ''}
        </div>
        </div>
        ` : ''}
      </article>
    `;
  };

  // 今後の本番を日付ごとにグループ化（同日複数本番を並列枠で明示）
  const upcomingGroups = [];
  upcoming.forEach(ev => {
    const d = String(ev.date || '').slice(0, 10);
    const last = upcomingGroups[upcomingGroups.length - 1];
    if (last && last.date === d) {
      last.items.push(ev);
    } else {
      upcomingGroups.push({ date: d, items: [ev] });
    }
  });

  const gcalImportedCount = canManageEvents() && typeof isGcalImportedEvent === 'function'
    ? events.filter(isGcalImportedEvent).length
    : 0;

  return `
    <div class="space-y-3.5 animate-fade">
      <div class="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm flex-wrap">
        <button type="button" data-jump-tab="events" class="jump-tab-btn flex-1 py-2 px-3 rounded-xl bg-navy-900 text-white text-xs font-extrabold shadow-sm">
          🎤 今後の本番（${upcoming.length}）
        </button>
        <button type="button" data-jump-tab="stageHistory" class="jump-tab-btn flex-1 py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-extrabold">
          🏛️ 過去ステージ履歴（${past.length}）
        </button>
        ${canManageEvents() ? `
          <button type="button" data-jump-tab="manageEvents" class="jump-tab-btn py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-xs font-extrabold shrink-0">
            ✏️ 本番作成・管理
          </button>
        ` : ''}
      </div>
      <section class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 via-navy-800 to-indigo-950 text-white shadow-md space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p class="text-[10px] font-bold text-indigo-200">本番日程・ステージ構成・当日スケジュール</p>
            <h2 class="text-base font-extrabold mt-0.5">🎤 本番・ステージ予定（今後 ${upcoming.length}件）</h2>
          </div>
          ${canManageEvents() ? `
            <div class="flex items-center gap-1.5 flex-wrap">
              ${gcalImportedCount > 0 ? `
                <button type="button" id="ev-open-gcal-cleanup-btn" class="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/10 border border-white/10 text-white text-[11px] font-extrabold transition">
                  🧹 カレンダー取込を整理（${gcalImportedCount}件）
                </button>
              ` : ''}
              <button type="button" data-jump-tab="manageEvents" class="jump-tab-btn px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[11px] font-extrabold shadow-sm">
                🎤 本番の予定作成・管理
              </button>
            </div>
          ` : ''}
        </div>

        ${upcoming.length >= 2 ? `
          <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-white/10">
            <span class="text-[10px] font-extrabold text-indigo-200 shrink-0">目次:</span>
            ${upcoming.map(ev => {
              const d = String(ev.date || '').slice(0, 10);
              const sameCnt = upcomingDateCount.get(d) || 1;
              return `
                <button type="button" data-ev-scroll-to="${esc(ev.id)}"
                  class="ev-scroll-to-btn shrink-0 px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-left flex items-center gap-1.5 transition">
                  <span class="text-[10px] font-extrabold text-amber-300">${esc(formatShortDate(d))}</span>
                  <span class="text-[11px] font-extrabold text-white truncate max-w-[180px]">${esc(ev.name)}</span>
                  ${sameCnt > 1 ? '<span class="px-1 py-0.5 rounded bg-violet-600 text-[9px] font-extrabold text-white">同日</span>' : ''}
                </button>
              `;
            }).join('')}
          </div>
        ` : ''}
      </section>

      ${upcomingGroups.length ? `
        <div class="space-y-3.5">
          ${upcomingGroups.map(grp => {
            if (grp.items.length > 1) {
              return `
                <section class="p-3 sm:p-4 rounded-3xl bg-violet-50/60 border-2 border-violet-200 space-y-2.5">
                  <div class="flex items-center justify-between gap-2 flex-wrap px-1">
                    <span class="text-xs font-extrabold text-violet-950">🔀 ${esc(formatJPDate(grp.date))}：同日開催の本番予定（${grp.items.length}件同時）</span>
                    <span class="text-[10px] font-bold text-violet-700">複数チーム・別会場の予定を並べて確認できます</span>
                  </div>
                  <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                    ${grp.items.map(ev => renderEventCard(ev, false, grp.items.length)).join('')}
                  </div>
                </section>
              `;
            }
            return renderEventCard(grp.items[0], false, 1);
          }).join('')}
        </div>
      ` : `
        <div class="p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2">
          <p class="text-xs font-bold text-slate-500">予定されている今後の本番ステージはまだ登録されていません</p>
          ${canManageEvents() ? `<button type="button" data-jump-tab="manageEvents" class="jump-tab-btn px-3.5 py-2 rounded-xl bg-amber-500 text-navy-950 text-xs font-extrabold">🎤 本番の予定を作成する</button>` : ''}
        </div>
      `}

      ${past.length ? `
        <section class="space-y-2 pt-2">
          <button type="button" id="toggle-past-ev-btn" class="w-full py-2 rounded-2xl bg-slate-200/80 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
            ${isPastOpen ? `▲ 終了した本番を閉じる（${past.length}件）` : `▼ 終了した本番を見る（${past.length}件）`}
          </button>
          ${isPastOpen ? `<div class="space-y-2.5">${past.map(ev => renderEventCard(ev, true, 1)).join('')}</div>` : ''}
        </section>
      ` : ''}
    </div>
  `;
}

function bindEventsEvents() {
  document.querySelectorAll('.open-song-from-ev-btn').forEach(b => b.addEventListener('click', () => {
    const sid = b.dataset.openSongFromEv;
    if (typeof openSongDetailTab === 'function') {
      openSongDetailTab(sid);
    } else {
      ui.selectedSongId = sid;
      ui.tab = 'songs';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }));

  document.querySelectorAll('.ev-jump-date-btn').forEach(b => b.addEventListener('click', () => {
    const d = String(b.dataset.evJumpDate || '').slice(0, 10);
    if (!d) return;
    ui.practiceDate = d;
    ui.tab = 'today';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('.ev-jump-card-btn').forEach(b => b.addEventListener('click', () => {
    const eid = b.dataset.evJumpCard;
    if (!eid) return;
    ui.selectedEventId = eid;
    if (!ui.expandedEventIds) ui.expandedEventIds = {};
    ui.expandedEventIds[eid] = true;
    const target = getEventsList().find(ev => ev.id === eid);
    if (target && daysUntil(target.date) < 0) ui.showPastEvents = true;
    renderView();
    setTimeout(() => {
      document.getElementById(`ev-card-${eid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  }));

  // Private Storage (event-schedules) サムネイルの署名付きURL遅延取得（既存公開URL互換）
  if (typeof resolveScheduleFileSignedUrl === 'function') {
    document.querySelectorAll('img[data-signed-img-path]').forEach(async img => {
      const bucket = img.dataset.signedImgBucket || 'event-schedules';
      const path = img.dataset.signedImgPath || '';
      if (!path) return;
      const signed = await resolveScheduleFileSignedUrl({ storage: 'supabase', bucket, path }, 120);
      if (signed && img.isConnected) img.src = signed;
    });
  }

  document.querySelectorAll('.ev-signed-file-btn').forEach(b => b.addEventListener('click', async () => {
    if (b.disabled || b.getAttribute('aria-busy') === 'true') return;
    const bucket = b.dataset.signedBucket || 'event-schedules';
    const path = b.dataset.signedPath || '';
    const fileName = b.textContent?.trim() || '予定表PDF';
    if (!path || typeof resolveScheduleFileSignedUrl !== 'function') return;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const origHtml = b.innerHTML;
    b.textContent = '読込中…';
    try {
      const signed = await resolveScheduleFileSignedUrl({ storage: 'supabase', bucket, path }, 120);
      if (!signed) {
        showToast('ファイルURLの取得に失敗しました（権限またはファイルを確認してください）', 'error');
        return;
      }
      if (typeof openSignedPdfModal === 'function') {
        openSignedPdfModal(signed, fileName);
        return;
      }
      window.open(signed, '_blank', 'noopener,noreferrer');
    } finally {
      if (b.isConnected) {
        b.disabled = false;
        b.removeAttribute('aria-busy');
        b.innerHTML = origHtml;
      }
    }
  }));

  document.querySelectorAll('.ev-img-preview-btn').forEach(b => b.addEventListener('click', async () => {
    if (b.disabled || b.getAttribute('aria-busy') === 'true') return;
    let src = safeHttpUrl(b.dataset.previewImg);
    let link = safeHttpUrl(b.dataset.previewLink) || src;
    const sbPath = b.dataset.signedPath || '';
    if (sbPath && typeof resolveScheduleFileSignedUrl === 'function') {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      try {
        const signed = await resolveScheduleFileSignedUrl({
          storage: 'supabase',
          bucket: b.dataset.signedBucket || 'event-schedules',
          path: sbPath
        }, 120);
        if (!signed) {
          showToast('画像URLの取得に失敗しました', 'error');
          return;
        }
        src = signed;
        link = signed;
      } finally {
        if (b.isConnected) {
          b.disabled = false;
          b.removeAttribute('aria-busy');
        }
      }
    }
    const name = b.dataset.previewName || '予定表';
    if (!src) return;
    openModal(`
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-extrabold text-slate-900 truncate">📅 ${esc(name)}</h3>
          <a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 text-[10px] font-extrabold shrink-0">別タブで開く ↗</a>
        </div>
        <div class="overflow-auto rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center" style="max-height:calc(var(--vvh, 100dvh) - 11rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));">
          <img src="${esc(src)}" alt="${esc(name)}" class="max-w-full h-auto">
        </div>
        <button type="button" data-close-modal="1" class="w-full min-h-[44px] py-2 rounded-2xl bg-slate-100 text-slate-700 text-xs font-extrabold">閉じる</button>
      </div>
    `, null, { wide: true, mobileFull: true, dirtyGuard: false });
  }));

  document.querySelectorAll('.ev-quick-upload-inp').forEach(inp => inp.addEventListener('change', async e => {
    const evId = inp.dataset.evQuickUpload;
    const files = Array.from(e.target.files || []);
    inp.value = '';
    if (!evId || !files.length) return;
    const targetEv = (db.events || []).find(ev => ev.id === evId);
    showToast(`📤 予定表（${files.length}件）をアップロード中…`, 'info');
    try {
      let latestList = null;
      for (const file of files) {
        const meta = await uploadEventScheduleFile(evId, file, targetEv?.name || '');
        const { data, error } = await sb.rpc('append_event_schedule_file', { p_event_id: evId, p_file: meta });
        if (error) throw new Error(error.message);
        latestList = Array.isArray(data) ? data : null;
      }
      if (latestList) {
        const target = (db.events || []).find(ev => ev.id === evId);
        if (target) target.scheduleFiles = latestList;
      }
      renderView();
      showToast(`📎 予定表（${files.length}件）を追加しました`, 'success');
    } catch (err) {
      showToast(`アップロードエラー: ${err?.message || err}`, 'error');
    }
  }));

  document.querySelectorAll('.ev-schedule-del-btn').forEach(btn => btn.addEventListener('click', async e => {
    e.stopPropagation();
    const evId = btn.dataset.evDelId || '';
    const fid = btn.dataset.evDelFid || '';
    const furl = btn.dataset.evDelUrl || '';
    const fname = btn.dataset.evDelName || '予定表';
    if (!evId || (!fid && !furl)) return;
    const ok = await openConfirmDialog({
      title: '予定表の削除',
      message: `予定表「${fname}」を削除しますか？`,
      confirmLabel: '🗑️ 削除する',
      cancelLabel: 'キャンセル',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    const targetEv = (db.events || []).find(ev => ev.id === evId);
    const removedItem = (targetEv?.scheduleFiles || []).find(f => (fid && f.id === fid) || (furl && f.url === furl));
    btn.disabled = true;
    try {
      const { data, error } = await sb.rpc('remove_event_schedule_file', {
        p_event_id: evId,
        p_file_id: fid,
        p_file_url: furl
      });
      if (error) throw new Error(error.message);
      if (removedItem?.storage === 'supabase' && removedItem?.path) {
        sb.storage.from('event-schedules').remove([removedItem.path]).catch(() => {});
      }
      if (targetEv && Array.isArray(data)) targetEv.scheduleFiles = data;
      renderView();
      showToast(`🗑️ 予定表「${fname}」を削除しました`, 'success');
    } catch (err) {
      showToast(`削除エラー: ${err?.message || err}`, 'error');
      btn.disabled = false;
    }
  }));

  document.querySelectorAll('.ev-open-diary-btn').forEach(b => b.addEventListener('click', () => {
    const d = b.dataset.evOpenDiary;
    if (d && typeof openDiaryDateTab === 'function') openDiaryDateTab(d);
  }));

  document.querySelectorAll('.ev-open-atasks-btn').forEach(b => b.addEventListener('click', () => {
    const evId = b.dataset.evOpenAtasks || '';
    ui.adminTaskEventFilter = evId || 'all';
    ui.adminTaskEventShowDone = true;
    ui.adminTaskTab = 'all';
    ui.adminTaskCatFilter = 'all';
    ui.adminTaskAssigneeFilter = 'all';
    ui.adminTaskFyFilter = 'all';
    ui.adminTaskKw = '';
    ui.tab = 'adminTasks';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('.ev-link-atask-btn').forEach(b => b.addEventListener('click', () => {
    const evId = b.dataset.evLinkAtask || '';
    if (evId && typeof openLinkExistingAdminTasksModal === 'function') {
      openLinkExistingAdminTasksModal(evId);
    }
  }));

  document.querySelectorAll('.ev-create-tpl-task-btn').forEach(b => b.addEventListener('click', () => {
    if (typeof openAdminTaskTemplateModal !== 'function') return;
    openAdminTaskTemplateModal({
      eventId: b.dataset.evTplId || '',
      eventName: b.dataset.evTplName || '',
      baseDate: b.dataset.evTplDate || '',
      redirectToAdminTasks: true
    });
  }));

  if (typeof window.bindEventDayScheduleActions === 'function') {
    window.bindEventDayScheduleActions(document);
  }

  if (typeof window.bindEventOpsActions === 'function') {
    window.bindEventOpsActions(document);
  }

  document.querySelectorAll('.ev-toggle-records-btn').forEach(b => b.addEventListener('click', () => {
    const eid = b.dataset.evToggleRecords;
    if (!eid) return;
    if (!ui.openEventRecordIds) ui.openEventRecordIds = {};
    const cur = ui.openEventRecordIds[eid] === undefined
      ? Boolean(ui.selectedEventId === eid)
      : Boolean(ui.openEventRecordIds[eid]);
    ui.openEventRecordIds[eid] = !cur;
    renderView();
  }));

  document.querySelectorAll('.ev-toggle-diary-btn').forEach(b => b.addEventListener('click', () => {
    const eid = b.dataset.evToggleDiary;
    if (!eid) return;
    if (!ui.openEventDiaryIds) ui.openEventDiaryIds = {};
    ui.openEventDiaryIds[eid] = !ui.openEventDiaryIds[eid];
    renderView();
  }));

  document.querySelectorAll('.ev-toggle-card-btn').forEach(b => b.addEventListener('click', () => {
    const eid = b.dataset.evToggleCard;
    if (!eid) return;
    if (!ui.expandedEventIds) ui.expandedEventIds = {};
    const isCurrentlyOpen = b.getAttribute('aria-expanded') === 'true';
    ui.expandedEventIds[eid] = !isCurrentlyOpen;
    if (isCurrentlyOpen && ui.selectedEventId === eid) ui.selectedEventId = '';
    renderView();
  }));

  document.querySelectorAll('.ev-scroll-to-btn').forEach(b => b.addEventListener('click', () => {
    const eid = b.dataset.evScrollTo;
    if (!eid) return;
    if (!ui.expandedEventIds) ui.expandedEventIds = {};
    ui.expandedEventIds[eid] = true;
    renderView();
    requestAnimationFrame(() => {
      const el = document.getElementById(`ev-card-${eid}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }));

  document.getElementById('ev-open-gcal-cleanup-btn')?.addEventListener('click', () => {
    if (typeof openGcalEventsCleanupModal === 'function') openGcalEventsCleanupModal();
  });

  document.getElementById('toggle-past-ev-btn')?.addEventListener('click', () => {
    const past = getEventsList().filter(ev => daysUntil(ev.date) < 0);
    const selectedIsPast = Boolean(ui.selectedEventId && past.some(ev => ev.id === ui.selectedEventId));
    if (selectedIsPast && !ui.showPastEvents) {
      // 自動展開中の過去本番を閉じられるよう選択ハイライトを解除
      ui.selectedEventId = '';
      ui.showPastEvents = false;
    } else {
      ui.showPastEvents = !ui.showPastEvents;
      if (!ui.showPastEvents && selectedIsPast) ui.selectedEventId = '';
    }
    renderView();
  });
}

// ----------------------------------------------------------------------------
// 3. 画面②：🎤 本番・演奏曲を管理する（顧問専用・1ステ/2ステ等のステージ区分＆曲順管理）
// ----------------------------------------------------------------------------

const EV_DRAFT_STORAGE_KEY = 'choirlog_ev_draft_v1';

function persistEventDraftToSession(draft) {
  try {
    if (!draft) sessionStorage.removeItem(EV_DRAFT_STORAGE_KEY);
    else sessionStorage.setItem(EV_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch (_) {}
}

function clearEventDraftSession() {
  try { sessionStorage.removeItem(EV_DRAFT_STORAGE_KEY); } catch (_) {}
}

function readEventDraftFromSession(key) {
  try {
    const raw = sessionStorage.getItem(EV_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.loadedKey === key) return parsed;
  } catch (_) {}
  return null;
}

function isEventDraftDirty(draft) {
  if (!draft) return false;
  if (!draft.loadedKey || draft.loadedKey === '__new__') {
    return Boolean(
      String(draft.name || '').trim() ||
      String(draft.venue || '').trim() ||
      String(draft.note || '').trim() ||
      (Array.isArray(draft.songIds) && draft.songIds.length > 0) ||
      (Array.isArray(draft.stages) && draft.stages.some(st => Array.isArray(st.songIds) && st.songIds.length > 0))
    );
  }
  const orig = getEventsList().find(e => e.id === draft.loadedKey);
  if (!orig) return Boolean(String(draft.name || '').trim());
  return (
    String(draft.name || '') !== String(orig.name || '') ||
    String(draft.date || '') !== String(orig.date || '') ||
    String(draft.venue || '') !== String(orig.venue || '') ||
    String(draft.note || '') !== String(orig.note || '') ||
    String(draft.seriesKey || '') !== String(orig.seriesKey || '')
  );
}

let _evBeforeUnloadBound = false;
function ensureEventDraftBeforeUnload() {
  if (_evBeforeUnloadBound || typeof window === 'undefined') return;
  _evBeforeUnloadBound = true;
  window.addEventListener('beforeunload', e => {
    if (ui.tab === 'manageEvents' && isEventDraftDirty(ui.evDraft)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function ensureEventDraft() {
  const events = getEventsList();
  const key = ui.editingEventId || '__new__';
  if (!ui.evDraft || ui.evDraft.loadedKey !== key) {
    const restored = readEventDraftFromSession(key);
    if (restored) {
      ui.evDraft = restored;
    } else {
      const editingEv = ui.editingEventId ? events.find(e => e.id === ui.editingEventId) : null;
      const rawStages = hasEventStages(editingEv)
        ? editingEv.stages.map((st, idx) => ({
            id: st.id || genId('stg'),
            label: String(st.label || '').trim() || `第${idx + 1}ステージ`,
            title: String(st.title || '').trim(),
            songIds: Array.isArray(st.songIds) ? [...st.songIds] : []
          }))
        : [];
      ui.evDraft = {
        loadedKey: key,
        baseUpdatedAt: editingEv?.updatedAt || '',
        name: editingEv?.name || '',
        date: editingEv?.date || offsetDateISO(30),
        venue: editingEv?.venue || '',
        venueId: editingEv?.venueId || '',
        note: editingEv?.note || '',
        seriesKey: editingEv?.seriesKey || '',
        eventType: editingEv
          ? (typeof resolveEventType === 'function' ? resolveEventType(editingEv) : (editingEv.eventType || 'concert'))
          : 'concert',
        parentEventId: String(editingEv?.parentEventId || '').trim(),
        parentOffsetDays: (editingEv && editingEv.parentOffsetDays !== null && editingEv.parentOffsetDays !== undefined && Number.isFinite(Number(editingEv.parentOffsetDays)))
          ? Math.trunc(Number(editingEv.parentOffsetDays))
          : null,
        scheduleUrl: editingEv?.scheduleUrl || '',
        scheduleFiles: Array.isArray(editingEv?.scheduleFiles) ? editingEv.scheduleFiles.map(f => ({ ...f })) : [],
        result: editingEv?.result || '',
        conductor: editingEv?.conductor || '',
        accompanist: editingEv?.accompanist || '',
        recordingUrl: editingEv?.recordingUrl || '',
        reflection: editingEv?.reflection || '',
        manualSongs: Array.isArray(editingEv?.manualSongs) ? [...editingEv.manualSongs] : [],
        useStages: rawStages.length > 0,
        stages: rawStages,
        activeStageId: rawStages[0]?.id || '',
        showReuseSongs: false,
        songIds: editingEv && Array.isArray(editingEv.songIds) ? [...editingEv.songIds] : []
      };
    }
  }
  if (ui.evDraft.useStages) {
    if (!Array.isArray(ui.evDraft.stages) || !ui.evDraft.stages.length) {
      const firstId = genId('stg');
      ui.evDraft.stages = [{ id: firstId, label: '第1ステージ', title: '', songIds: [...(ui.evDraft.songIds || [])] }];
      ui.evDraft.activeStageId = firstId;
    }
    if (!ui.evDraft.stages.some(st => st.id === ui.evDraft.activeStageId)) {
      ui.evDraft.activeStageId = ui.evDraft.stages[0].id;
    }
  }
  return ui.evDraft;
}

/**
 * 画面上の入力値（本番基本情報 ＋ 各ステージのラベル・サブタイトル）をドラフトへ同期する
 */
function syncEventDraftInputs() {
  const draft = ensureEventDraft();
  const nameEl = document.getElementById('ev-name');
  const dateEl = document.getElementById('ev-date');
  const venueEl = document.getElementById('ev-venue');
  const venueIdEl = document.getElementById('ev-venue-id');
  const noteEl = document.getElementById('ev-note');
  const seriesEl = document.getElementById('ev-series-key');
  const typeEl = document.getElementById('ev-event-type');
  const parentEl = document.getElementById('ev-parent-event-id');
  const parentOffEl = document.getElementById('ev-parent-offset-days');
  const schUrlEl = document.getElementById('ev-schedule-url');
  if (nameEl) draft.name = nameEl.value;
  if (dateEl) draft.date = dateEl.value;
  if (venueEl) draft.venue = venueEl.value;
  if (venueIdEl) draft.venueId = venueIdEl.value;
  if (noteEl) draft.note = noteEl.value;
  if (seriesEl) draft.seriesKey = seriesEl.value;
  if (typeEl) draft.eventType = typeEl.value;
  if (parentEl) {
    draft.parentEventId = parentEl.value || '';
    if (!draft.parentEventId) draft.parentOffsetDays = null;
  }
  if (parentOffEl && draft.parentEventId) {
    const rawOff = String(parentOffEl.value || '').trim();
    draft.parentOffsetDays = (rawOff !== '' && Number.isFinite(Number(rawOff))) ? Math.trunc(Number(rawOff)) : null;
  }
  if (schUrlEl) draft.scheduleUrl = schUrlEl.value;

  if (draft.useStages && Array.isArray(draft.stages)) {
    document.querySelectorAll('.ev-stage-card').forEach(card => {
      const stId = card.dataset.stageId;
      const target = draft.stages.find(st => st.id === stId);
      if (!target) return;
      const lblIn = card.querySelector('.ev-stg-label');
      const ttlIn = card.querySelector('.ev-stg-title');
      if (lblIn) target.label = lblIn.value;
      if (ttlIn) target.title = ttlIn.value;
    });
  }
  persistEventDraftToSession(draft);
  return draft;
}

/**
 * 曲ID配列を組曲ごとに束ね、組曲内の曲順（suiteOrder）どおりに整列して返す
 */
function sortSongIdArrayBySuite(songIds) {
  const uniqueIds = [...new Set(Array.isArray(songIds) ? songIds : [])];
  const result = [];
  const placedSuites = new Set();
  uniqueIds.forEach(sid => {
    const sn = getSongAttrs(sid).suiteName;
    if (!sn) {
      result.push(sid);
    } else if (!placedSuites.has(sn)) {
      placedSuites.add(sn);
      const sameIds = uniqueIds.filter(id => getSongAttrs(id).suiteName === sn);
      sameIds.sort((a, b) => (getSongAttrs(a).suiteOrder ?? 9999) - (getSongAttrs(b).suiteOrder ?? 9999));
      result.push(...sameIds);
    }
  });
  return result;
}

function renderManageEventsView() {
  if (!canManageEvents()) {
    return '<div class="p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs font-bold text-slate-500">この画面は顧問・指導スタッフ・学指揮・パーリー・部長・副部長専用です</div>';
  }

  const events = getEventsList();
  const allSongs = sortSongsBySuite(db.songs || []);
  const activePickerSongs = allSongs.filter(s => s.active !== false);
  const validIdSet = new Set(allSongs.map(s => s.id));
  const editingEv = ui.editingEventId ? events.find(e => e.id === ui.editingEventId) : null;
  const draft = ensureEventDraft();

  // 存在しない曲IDやステージ内重複を除外してクリーン化
  if (draft.useStages) {
    draft.stages.forEach(st => {
      st.songIds = [...new Set(Array.isArray(st.songIds) ? st.songIds : [])].filter(id => validIdSet.has(id));
    });
    draft.songIds = flattenEventStageSongIds(draft.stages);
  } else {
    draft.songIds = [...new Set(draft.songIds || [])].filter(id => validIdSet.has(id));
  }

  const activeStage = draft.useStages
    ? (draft.stages.find(st => st.id === draft.activeStageId) || draft.stages[0])
    : null;

  const assignedSet = new Set(draft.songIds);
  const selectedSongsFlat = draft.songIds.map(id => allSongs.find(s => s.id === id)).filter(Boolean);
  const unassignedSongs = activePickerSongs.filter(s => !assignedSet.has(s.id));
  const archivedPickerSongs = allSongs.filter(s => s.active === false && !assignedSet.has(s.id));

  // ステージ制のとき：他のステージに入っているが、現在の追加先ステージには入っていない曲（アンコール再掲などに利用可）
  const activeStageSongSet = new Set(activeStage ? activeStage.songIds : []);
  const reusableSongs = draft.useStages
    ? activePickerSongs.filter(s => assignedSet.has(s.id) && !activeStageSongSet.has(s.id))
    : [];
  const suites = [...new Set(activePickerSongs.map(s => getSongAttrs(s.id).suiteName).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));

  return `
    <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start animate-fade">
      <section class="lg:col-span-7 bg-white rounded-3xl border border-amber-300 p-4 md:p-5 space-y-3 shadow-sm">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-extrabold text-slate-900">${editingEv ? '✏️ 本番の予定を編集' : '🎤 本番の予定作成'}</h2>
            <p class="text-[10px] text-slate-500 mt-0.5">定期演奏会の「第1ステージ・第2ステージ・アンコール」などの区分けや曲順を自由に組めます</p>
          </div>
          ${editingEv ? `<button type="button" id="cancel-edit-ev-btn" class="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold shrink-0">新規作成に戻る</button>` : ''}
        </div>

        <form id="event-form" class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label for="ev-name" class="block text-[10px] font-extrabold text-slate-600 mb-1">本番名（演奏会・大会など）</label>
              <input id="ev-name" type="text" required value="${esc(draft.name)}" placeholder="例：定期演奏会 / 高文連 専門部大会"
                class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label for="ev-date" class="block text-[10px] font-extrabold text-slate-600 mb-1">本番日${draft.date ? `（${esc(getWeekdayJP(draft.date))}曜）` : ''}</label>
              <input id="ev-date" type="date" required value="${esc(draft.date)}"
                class="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              ${(() => {
                if (editingEv || !draft.date) return '';
                const isPast = draft.date < getTodayISO();
                const fy = typeof getFiscalYearFromISO === 'function' ? getFiscalYearFromISO(draft.date) : null;
                const curFy = typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : null;
                const isFarFy = fy && curFy && Math.abs(fy - curFy) >= 2;
                if (!isPast && !isFarFy) return '';
                return `<p class="mt-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg">${isPast ? '⚠️ 過去の日付です（登録後は過去の折りたたみ欄に入ります）' : `⚠️ 今年度（${curFy}年度）から離れた年度（${fy}年度）の日付です`}</p>`;
              })()}
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label for="ev-event-type" class="block text-[10px] font-extrabold text-slate-600 mb-1">本番形式（記録欄の表示項目を自動切替）</label>
              <select id="ev-event-type" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">
                <option value="concert" ${(draft.eventType || 'concert') === 'concert' ? 'selected' : ''}>🎤 定期演奏会・コンサート（順位・講評なし）</option>
                <option value="festival" ${draft.eventType === 'festival' ? 'selected' : ''}>🎶 合唱祭・講評会（順位なし・講評あり）</option>
                <option value="competition" ${draft.eventType === 'competition' ? 'selected' : ''}>🏆 コンクール（順位・点数・講評あり）</option>
                <option value="meeting" ${draft.eventType === 'meeting' ? 'selected' : ''}>👥 一部部員の予定（会議・説明会・本番連動可）</option>
              </select>
            </div>
            <div>
              <label for="ev-series-key" class="block text-[10px] font-extrabold text-slate-600 mb-1">シリーズ名（例：定期演奏会・高文連・任意）</label>
              <input id="ev-series-key" type="text" list="ev-series-suggestions" maxlength="40" value="${esc(draft.seriesKey || '')}" placeholder="過去回をまとめる名前（任意）"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
              <datalist id="ev-series-suggestions">
                ${[...new Set([
                  ...(events || []).map(e => String(e.seriesKey || '').trim()).filter(Boolean),
                  '高文連', '合唱コンクール', 'Nコン', '定期演奏会', '合唱祭'
                ])].map(k => `<option value="${esc(k)}"></option>`).join('')}
              </datalist>
            </div>
          </div>
          ${(() => {
            const selfId = String(editingEv?.id || '');
            const parentCandidates = (events || []).filter(e =>
              e && String(e.id) !== selfId && (!selfId || String(e.parentEventId || '') !== selfId)
            );
            const selParent = draft.parentEventId ? parentCandidates.find(e => String(e.id) === String(draft.parentEventId)) : null;
            const curOffset = (selParent && draft.parentOffsetDays !== null && draft.parentOffsetDays !== undefined)
              ? Math.trunc(Number(draft.parentOffsetDays))
              : (selParent && typeof computeEventDateOffsetDays === 'function' ? computeEventDateOffsetDays(selParent.date, draft.date) : null);
            const offLabel = (selParent && typeof formatParentEventOffsetLabel === 'function')
              ? formatParentEventOffsetLabel(curOffset)
              : '';
            return `
              <div class="p-2.5 rounded-2xl bg-teal-50/50 border border-teal-200 space-y-2">
                <div>
                  <label for="ev-parent-event-id" class="block text-[10px] font-extrabold text-teal-950 mb-1">🔗 親本番に連動（任意・生徒委員会議や説明会など）</label>
                  <select id="ev-parent-event-id" class="w-full px-3 py-2 rounded-xl bg-white border border-teal-200 text-xs font-bold text-slate-800">
                    <option value="">連動しない（単独の本番・予定）</option>
                    ${parentCandidates.map(e => `
                      <option value="${esc(e.id)}" ${String(e.id) === String(draft.parentEventId || '') ? 'selected' : ''}>${esc(e.date)} ${esc(e.name)}</option>
                    `).join('')}
                  </select>
                </div>
                ${selParent ? `
                  <div class="space-y-1.5">
                    <div class="flex items-center gap-2 flex-wrap">
                      <label for="ev-parent-offset-days" class="text-[10px] font-extrabold text-teal-900 shrink-0">親本番からの日数差</label>
                      <input id="ev-parent-offset-days" type="number" step="1" value="${curOffset !== null ? curOffset : -7}"
                        class="w-24 px-2.5 py-1.5 rounded-xl bg-white border border-teal-200 text-xs font-bold text-slate-900">
                      <span class="text-[10px] font-bold text-teal-800">日（マイナスで○日前）</span>
                    </div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      ${[
                        { v: -14, l: '-14日（2週間前）' },
                        { v: -7, l: '-7日（1週間前）' },
                        { v: -1, l: '-1日（前日）' },
                        { v: 0, l: '0日（当日）' }
                      ].map(ch => `
                        <button type="button" data-ev-parent-offset="${ch.v}"
                          class="ev-parent-offset-chip px-2 py-1 rounded-lg border text-[10px] font-extrabold transition ${curOffset === ch.v ? 'bg-teal-600 border-teal-700 text-white' : 'bg-white border-teal-200 text-teal-900 hover:bg-teal-100'}">
                          ${esc(ch.l)}
                        </button>
                      `).join('')}
                    </div>
                    <p class="text-[10px] font-bold text-teal-900">📅 連動中：「${esc(selParent.name)}（${esc(selParent.date)}）」の <strong>${esc(offLabel)}</strong> → <strong>${esc(draft.date || '未設定')}</strong>（親本番の日付変更時に自動で一括同期します）</p>
                  </div>
                ` : ''}
              </div>
            `;
          })()}
          ${typeof buildVenueSelectOptionsHTML === 'function' ? (() => {
            const eventVenues = typeof getVenuesList === 'function' ? getVenuesList('event') : [];
            const venueCands = (!draft.venueId && String(draft.venue || '').trim() && typeof suggestVenuesForText === 'function')
              ? suggestVenuesForText(draft.venue, 'event')
              : [];
            return `
              <div class="p-2.5 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <label for="ev-venue-id" class="text-[10px] font-extrabold text-indigo-950">📍 会場データベースから選択（任意・未定も可）</label>
                  <div class="flex items-center gap-1.5">
                    ${typeof canManageVenues === 'function' && canManageVenues() && typeof openVenueFormModal === 'function' ? `
                      <button type="button" id="ev-quick-add-venue-btn" class="px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">＋ 新規会場を登録</button>
                    ` : ''}
                    <button type="button" data-jump-tab="venues" class="jump-tab-btn px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">📍 会場DBを開く</button>
                  </div>
                </div>
                ${eventVenues.length ? `
                  <input id="ev-venue-search" type="search" placeholder="🔍 会場名・最寄駅などで絞り込み..."
                    class="w-full px-3 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs">
                  <select id="ev-venue-id" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold text-slate-800">
                    ${buildVenueSelectOptionsHTML(draft.venueId || '', '（未定／会場DBから選択しない）', 'event')}
                  </select>
                ` : '<p class="text-[10px] text-slate-500">会場データベースに本番会場がまだ登録されていません</p>'}
                ${venueCands.length ? `
                  <div class="p-2 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                    <p class="text-[10px] font-extrabold text-amber-900">💡 入力中の会場テキスト「${esc(draft.venue)}」に一致する候補（タップで紐づけ）：</p>
                    <div class="flex flex-wrap gap-1">
                      ${venueCands.map(cv => `
                        <button type="button" data-ev-pick-venue="${esc(cv.id)}" class="ev-pick-venue-cand px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">
                          📍 ${esc(cv.name)} を紐づける
                        </button>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          })() : ''}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input id="ev-venue" type="text" value="${esc(draft.venue)}" placeholder="会場テキスト（補足・未登録会場の手入力・任意）"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <input id="ev-note" type="text" value="${esc(draft.note)}" placeholder="メモ（開場・開演・集合時間など・任意）"
              class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          </div>

          <!-- 当日予定表ファイル（画像・PDF）・外部リンク -->
          <div class="p-3 rounded-2xl bg-sky-50/60 border border-sky-200 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p class="text-[11px] font-extrabold text-sky-950">📅 当日予定表（画像・PDFファイル / リンク）</p>
                <p class="text-[10px] text-sky-800/80">生徒が作成した予定表の写真・PDFを複数添付できます（1ファイル10MBまで）</p>
              </div>
              <label class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-extrabold cursor-pointer shrink-0 focus-within:ring-2 focus-within:ring-indigo-500">
                <span>📎 ファイルを選択して追加</span>
                <input id="ev-schedule-file-inp" type="file" accept="image/*,application/pdf" multiple class="sr-only">
              </label>
            </div>
            ${Array.isArray(draft.scheduleFiles) && draft.scheduleFiles.length ? `
              <div class="space-y-1.5">
                ${draft.scheduleFiles.map((f, idx) => {
                  const sRef = typeof extractSupabaseStorageRef === 'function' ? extractSupabaseStorageRef(f) : null;
                  const directHref = sRef ? '' : (safeHttpUrl(f.url) || '#');
                  const thumbSrc = sRef ? '' : safeHttpUrl(typeof getScheduleImagePreviewUrl === 'function' ? getScheduleImagePreviewUrl(f, 300) : f.url);
                  return `
                  <div class="p-2 rounded-xl bg-white border border-sky-200 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0 flex-1">
                      ${isScheduleImageFile(f) ? (sRef ? `<img data-sch-signed-bucket="${esc(sRef.bucket)}" data-sch-signed-path="${esc(sRef.path)}" alt="" class="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100">` : `<img src="${esc(thumbSrc)}" alt="" class="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0">`) : '<span class="w-9 h-9 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center text-sm shrink-0">📄</span>'}
                      <div class="min-w-0">
                        ${sRef
                          ? `<button type="button" data-open-signed-sch-bucket="${esc(sRef.bucket)}" data-open-signed-sch-path="${esc(sRef.path)}" class="ev-open-signed-sch-btn text-xs font-extrabold text-slate-900 hover:text-indigo-700 truncate block text-left">${esc(f.name || '予定表ファイル')}</button>`
                          : `<a href="${esc(directHref)}" target="_blank" rel="noopener noreferrer" class="text-xs font-extrabold text-slate-900 hover:text-indigo-700 truncate block">${esc(f.name || '予定表ファイル')}</a>`}
                        ${f.uploadedBy ? `<p class="text-[10px] text-slate-500">提出: ${esc(f.uploadedBy)}</p>` : ''}
                      </div>
                    </div>
                    <button type="button" data-ev-rm-sch="${idx}" class="ev-rm-sch-btn w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-xs font-extrabold shrink-0">×</button>
                  </div>
                `;
                }).join('')}
              </div>
            ` : '<p class="text-[10px] text-slate-500">まだ予定表ファイルは添付されていません</p>'}
            <input id="ev-schedule-url" type="url" value="${esc(draft.scheduleUrl || '')}" placeholder="外部リンクURL（Googleドライブ / スプレッドシート等・任意）"
              class="w-full px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs">
          </div>

          <!-- ステージ区分モード切替バー -->
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p class="text-[11px] font-extrabold text-slate-800">🗂️ プログラム構成タイプ</p>
                <p class="text-[10px] text-slate-500">${draft.useStages ? '定期演奏会向け：1ステ・2ステなどのステージ区分ごとに曲順を管理中' : 'コンクール・通常本番向け：区分なしのシンプルな曲順リスト'}</p>
              </div>
              ${draft.useStages ? `
                <button type="button" id="ev-disable-stages-btn" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-extrabold shrink-0">
                  区分を解除して1つにまとめる
                </button>
              ` : `
                <div class="flex items-center gap-1.5 flex-wrap">
                  <button type="button" id="ev-enable-stages-btn" class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
                    🗂️ ステージ区分を作る（1ステ・2ステ等）
                  </button>
                  <button type="button" id="ev-preset-concert-btn" class="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                    ✨ 定演3ステージ＋アンコールで作る
                  </button>
                </div>
              `}
            </div>
          </div>

          <!-- 1. プログラム・ステージ構成エリア -->
          ${draft.useStages ? `
            <div class="space-y-2.5">
              <div class="flex items-center justify-between gap-2 flex-wrap px-0.5">
                <p class="text-[11px] font-extrabold text-indigo-950">🗂️ ステージ区分と各曲順（${draft.stages.length}区分）</p>
                <div class="flex items-center gap-1 flex-wrap">
                  <button type="button" id="ev-add-stage-btn" class="px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">＋ ステージを追加</button>
                  <button type="button" id="ev-add-encore-btn" class="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[10px] font-extrabold">＋ アンコール枠</button>
                </div>
              </div>

              ${draft.stages.map((st, sIdx) => {
                const isTarget = Boolean(activeStage && activeStage.id === st.id);
                const stSongs = st.songIds.map(id => allSongs.find(s => s.id === id)).filter(Boolean);
                const isEncore = /アンコール|encore/i.test(st.label || '');
                return `
                  <div data-stage-id="${esc(st.id)}"
                    class="ev-stage-card p-3 rounded-2xl border-2 transition space-y-2 ${isTarget ? 'bg-indigo-50/70 border-indigo-500 shadow-sm' : (isEncore ? 'bg-amber-50/40 border-amber-200' : 'bg-white border-slate-200')}">
                    <div class="flex items-center justify-between gap-1.5 flex-wrap">
                      <div class="flex items-center gap-1.5">
                        <button type="button" data-pick-active-stg="${esc(st.id)}"
                          class="ev-pick-stg-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold transition ${isTarget ? 'bg-indigo-600 text-white shadow-sm' : 'bg-slate-100 hover:bg-indigo-100 text-slate-700'}">
                          ${isTarget ? '🎯 曲の追加先（選択中）' : '＋ ここへ曲を追加する'}
                        </button>
                        <span class="text-[10px] font-bold text-slate-500">${stSongs.length}曲</span>
                      </div>
                      <div class="flex items-center gap-1">
                        ${stSongs.length >= 2 ? `<button type="button" data-stg-sort-suite="${esc(st.id)}" class="ev-stg-sort-suite-btn px-2 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[9px] font-extrabold">📚 組曲順</button>` : ''}
                        <button type="button" data-stg-up="${sIdx}" ${sIdx === 0 ? 'disabled' : ''} class="ev-stg-up-btn w-6 h-6 rounded-lg border text-[10px] font-extrabold ${sIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                        <button type="button" data-stg-down="${sIdx}" ${sIdx === draft.stages.length - 1 ? 'disabled' : ''} class="ev-stg-down-btn w-6 h-6 rounded-lg border text-[10px] font-extrabold ${sIdx === draft.stages.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                        ${draft.stages.length > 1 ? `<button type="button" data-stg-del="${esc(st.id)}" class="ev-stg-del-btn px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-[10px] font-extrabold">枠削除</button>` : ''}
                      </div>
                    </div>

                    <!-- ステージ区分名 ＆ ステージタイトル／テーマ入力 -->
                    <div class="grid grid-cols-1 sm:grid-cols-[118px_1fr] gap-1.5">
                      <input type="text" value="${esc(st.label)}" placeholder="第1ステージ"
                        class="ev-stg-label px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-navy-900">
                      <input type="text" value="${esc(st.title)}" placeholder="ステージ名・テーマ（例：組曲ステージ / 企画ポップス・任意）"
                        class="ev-stg-title px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                    </div>

                    <!-- ステージ内の曲リスト（スマホ画面でも長い曲名が潰れないレスポンシブ配置） -->
                    ${stSongs.length ? `
                      <div class="space-y-1.5 pt-0.5">
                        ${stSongs.map((s, idx) => {
                          const at = getSongAttrs(s.id);
                          return `
                            <div class="p-2 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 shadow-sm">
                              <div class="flex items-center gap-2 min-w-0 flex-1">
                                <span class="w-5 h-5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                                <div class="min-w-0">
                                  <p class="text-xs font-extrabold text-slate-900 break-words">${esc(s.title)}</p>
                                  ${at.suiteName ? `<p class="text-[10px] font-bold text-indigo-700 truncate">📚 ${esc(at.suiteName)}${at.suiteOrder ? ` 第${at.suiteOrder}曲` : ''}</p>` : ''}
                                </div>
                              </div>
                              <div class="flex items-center justify-end gap-1.5 flex-wrap shrink-0">
                                ${draft.stages.length > 1 ? `
                                  <select data-move-from="${esc(st.id)}" data-move-song="${esc(s.id)}"
                                    class="ev-move-stg-sel w-full sm:w-auto sm:max-w-[140px] min-h-[44px] sm:min-h-[34px] px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-700"
                                    aria-label="ステージ移動">
                                    ${draft.stages.map((optSt, oIdx) => `
                                      <option value="${esc(optSt.id)}" ${optSt.id === st.id ? 'selected' : ''}>${esc(optSt.label || `第${oIdx + 1}ステ`)}</option>
                                    `).join('')}
                                  </select>
                                ` : ''}
                                <button type="button" data-stg-id="${esc(st.id)}" data-song-idx="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="上へ移動" class="ev-stg-song-up min-w-[40px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-slate-100 hover:bg-indigo-100 border-slate-200 text-slate-700'}">▲</button>
                                <button type="button" data-stg-id="${esc(st.id)}" data-song-idx="${idx}" ${idx === stSongs.length - 1 ? 'disabled' : ''} aria-label="下へ移動" class="ev-stg-song-down min-w-[40px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === stSongs.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-slate-100 hover:bg-indigo-100 border-slate-200 text-slate-700'}">▼</button>
                                <button type="button" data-stg-id="${esc(st.id)}" data-song-id="${esc(s.id)}" aria-label="曲を外す" class="ev-stg-song-rm ml-1 min-w-[40px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">×</button>
                              </div>
                            </div>
                          `;
                        }).join('')}
                      </div>
                    ` : `
                      <p class="text-[11px] ${isTarget ? 'text-indigo-700 font-bold' : 'text-slate-500'} py-1.5 text-center">
                        ${isTarget ? '👇 下の曲リストをタップすると、このステージに曲が追加されます' : 'まだ曲がありません（「＋ ここへ曲を追加する」を押して選択）'}
                      </p>
                    `}
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <!-- ステージ区分なし（従来の単一プログラム順） -->
            <div class="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <p class="text-[11px] font-extrabold text-indigo-950">🔢 演奏順・プログラム（${selectedSongsFlat.length}曲）</p>
                ${selectedSongsFlat.length >= 2 ? `<button type="button" id="ev-sort-suite-btn" class="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">📚 組曲の順にそろえる</button>` : ''}
              </div>
              ${selectedSongsFlat.length ? `
                <div class="space-y-1.5">
                  ${selectedSongsFlat.map((s, idx) => {
                    const at = getSongAttrs(s.id);
                    return `
                      <div class="p-2 rounded-xl bg-white border border-indigo-200 flex items-center justify-between gap-2 shadow-sm">
                        <div class="flex items-center gap-2 min-w-0 flex-1">
                          <span class="w-6 h-6 rounded-lg bg-navy-900 text-white text-[11px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                          <div class="min-w-0">
                            <p class="text-xs font-extrabold text-slate-900 truncate">${esc(s.title)}</p>
                            ${at.suiteName ? `<p class="text-[10px] font-bold text-indigo-700 truncate">📚 ${esc(at.suiteName)}${at.suiteOrder ? ` 第${at.suiteOrder}曲` : ''}</p>` : ''}
                          </div>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                          <button type="button" data-ev-up="${idx}" ${idx === 0 ? 'disabled' : ''} class="ev-up-btn w-7 h-7 rounded-lg border text-xs font-extrabold ${idx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-slate-100 hover:bg-indigo-100 border-slate-200 text-slate-700'}">▲</button>
                          <button type="button" data-ev-down="${idx}" ${idx === selectedSongsFlat.length - 1 ? 'disabled' : ''} class="ev-down-btn w-7 h-7 rounded-lg border text-xs font-extrabold ${idx === selectedSongsFlat.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-slate-100 hover:bg-indigo-100 border-slate-200 text-slate-700'}">▼</button>
                          <button type="button" data-ev-rm="${esc(s.id)}" class="ev-rm-btn w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-xs font-extrabold">×</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : '<p class="text-[11px] text-indigo-700/70 py-2 text-center">下の一覧からこの本番で歌う曲を追加してください</p>'}
            </div>
          `}

          <!-- 2. 曲を追加するエリア（ステージ追加先ピル切替・組曲まるごと追加対応） -->
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-[11px] font-extrabold text-slate-700">
                ${draft.useStages && activeStage ? `＋「${esc(activeStage.label || '選択中ステージ')}」へ曲を追加` : '＋ 曲を追加する'}
              </p>
              <div class="flex items-center gap-1">
                <button type="button" id="ev-quick-add-song-btn" class="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">🎼 新規・楽曲DBから登録</button>
                <button type="button" id="ev-open-song-mgr-btn" class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[10px] font-extrabold">⚙️ 曲一覧・削除</button>
              </div>
            </div>

            ${draft.useStages ? `
              <!-- スクロールせずに追加先ステージを切り替えられるピルボタン -->
              <div class="flex items-center gap-1 flex-wrap p-2 rounded-xl bg-indigo-50/70 border border-indigo-200/80">
                <span class="text-[10px] font-extrabold text-indigo-900 mr-0.5">🎯 追加先：</span>
                ${draft.stages.map((st, sIdx) => {
                  const active = Boolean(activeStage && activeStage.id === st.id);
                  return `
                    <button type="button" data-pick-active-stg="${esc(st.id)}"
                      class="ev-pick-stg-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition ${active ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white hover:bg-indigo-100 text-slate-700 border border-indigo-200'}">
                      ${esc(st.label || `第${sIdx + 1}ステージ`)}（${st.songIds.length}）
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}

            ${suites.length ? `
              <div class="flex flex-wrap gap-1">
                ${suites.map(sn => {
                  const suiteSongIds = activePickerSongs.filter(s => getSongAttrs(s.id).suiteName === sn).map(s => s.id);
                  // いずれかのステージに全曲割当済みの組曲は重複追加を防ぐため通常リストから隠す
                  const allAssignedInConcert = suiteSongIds.every(id => assignedSet.has(id));
                  if (allAssignedInConcert) return '';
                  return `<button type="button" data-add-suite="${esc(sn)}" class="ev-add-suite-btn px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 text-[10px] font-extrabold">＋ 📚 組曲『${esc(sn)}』をまとめて追加</button>`;
                }).join('')}
              </div>
            ` : ''}

            ${unassignedSongs.length ? `
              <div class="grid grid-cols-1 gap-1 max-h-44 overflow-y-auto">
                ${unassignedSongs.map(s => {
                  const at = getSongAttrs(s.id);
                  return `
                    <button type="button" data-ev-add="${esc(s.id)}" class="ev-add-btn p-2 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 flex items-center justify-between gap-2 text-left transition">
                      <div class="min-w-0 flex-1">
                        <p class="text-xs font-extrabold text-slate-900 truncate">＋ ${esc(s.title)}</p>
                        ${at.suiteName ? `<p class="text-[10px] font-bold text-indigo-600 truncate">📚 ${esc(at.suiteName)}${at.suiteOrder ? ` #${at.suiteOrder}` : ''}</p>` : ''}
                      </div>
                      <span class="text-[10px] text-slate-500 shrink-0">${esc(s.composer || '')}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : `<p class="text-[10px] text-slate-500 text-center py-1">${activePickerSongs.length ? '取り組み中の曲はすべてステージに割り当て済みです' : 'まだ曲が登録されていません'}</p>`}

            ${(draft.useStages && reusableSongs.length) ? `
              <div class="pt-1 border-t border-slate-200/80 space-y-1.5">
                <button type="button" id="ev-toggle-reuse-btn" class="text-[10px] font-extrabold text-slate-500 hover:text-indigo-700 underline">
                  ${draft.showReuseSongs ? '▲ 他ステージの曲リストを閉じる' : `▼ 他ステージに割当済みの曲を「${esc(activeStage?.label || '')}」にも再掲追加する（アンコール等）`}
                </button>
                ${draft.showReuseSongs ? `
                  <div class="grid grid-cols-1 gap-1 max-h-32 overflow-y-auto">
                    ${reusableSongs.map(s => {
                      const inLabels = draft.stages.filter(st => st.songIds.includes(s.id)).map(st => st.label).join('・');
                      return `
                        <button type="button" data-ev-add="${esc(s.id)}" class="ev-add-btn p-1.5 rounded-xl bg-white hover:bg-amber-50 border border-slate-200 flex items-center justify-between gap-2 text-left text-[11px]">
                          <span class="font-extrabold text-slate-800 truncate">＋ ${esc(s.title)}</span>
                          <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-bold shrink-0">${esc(inLabels)}で選択中</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                ` : ''}
              </div>
            ` : ''}
            ${archivedPickerSongs.length ? `
              <div class="pt-1 border-t border-slate-200/80 space-y-1.5">
                <button type="button" id="ev-toggle-archived-btn" class="text-[10px] font-extrabold text-amber-800 hover:text-amber-950 underline">
                  ${draft.showArchivedSongs ? '▲ 過去曲（アーカイブ済み）を閉じる' : `▼ 過去曲（アーカイブ済み・${archivedPickerSongs.length}曲）から追加する`}
                </button>
                ${draft.showArchivedSongs ? `
                  <div class="grid grid-cols-1 gap-1 max-h-40 overflow-y-auto">
                    ${archivedPickerSongs.map(s => {
                      const at = getSongAttrs(s.id);
                      return `
                        <button type="button" data-ev-add="${esc(s.id)}" class="ev-add-btn p-1.5 rounded-xl bg-amber-50/50 hover:bg-amber-100/70 border border-amber-200 flex items-center justify-between gap-2 text-left text-[11px]">
                          <div class="min-w-0 flex-1">
                            <p class="font-extrabold text-slate-800 truncate">＋ ${esc(s.title)}</p>
                            ${at.suiteName ? `<p class="text-[9px] font-bold text-indigo-600 truncate">📚 ${esc(at.suiteName)}${at.suiteOrder ? ` #${at.suiteOrder}` : ''}</p>` : ''}
                          </div>
                          <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold shrink-0">過去曲</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                ` : ''}
              </div>
            ` : ''}
          </div>

          <button type="submit" id="ev-submit-btn" class="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-xs font-extrabold shadow-md transition">
            ${editingEv ? '✅ 本番・ステージ構成の変更を保存する' : '🎤 この本番を登録する'}
          </button>
        </form>
      </section>

      <!-- 登録済みの本番・一部部員予定一覧（タブ分離・検索・年月グループ・コンパクトカード） -->
      ${(() => {
        const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
        const editingIsPartial = Boolean(editingEv && isPartialEv(editingEv));
        const activeListTab = ui.manageEvListTab || (editingIsPartial ? 'partial' : 'stage');
        const typeFilter = ui.manageEvTypeFilter || 'all';
        const searchQ = String(ui.manageEvSearch || '');
        const upcomingStageCount = events.filter(ev => !isPartialEv(ev) && daysUntil(ev.date) >= 0).length;
        const upcomingPartialCount = events.filter(ev => isPartialEv(ev) && daysUntil(ev.date) >= 0).length;
        const typeChips = [
          { id: 'all', label: 'すべて' },
          { id: 'concert', label: '🎤 演奏会' },
          { id: 'festival', label: '🎶 合唱祭' },
          { id: 'competition', label: '🏆 コンクール' }
        ];
        return `
          <section class="lg:col-span-5 lg:sticky lg:top-20 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 flex flex-col gap-3 shadow-sm lg:max-h-[calc(100vh-6rem)]">
            <div class="shrink-0 space-y-2.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <button type="button" data-mg-list-tab="stage"
                    class="mg-ev-list-tab-btn px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${activeListTab === 'stage' ? 'bg-navy-900 border-navy-900 text-white shadow-sm' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'}">
                    🎤 今後の本番（${upcomingStageCount}）
                  </button>
                  <button type="button" data-mg-list-tab="partial"
                    class="mg-ev-list-tab-btn px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${activeListTab === 'partial' ? 'bg-violet-700 border-violet-700 text-white shadow-sm' : 'bg-violet-50 hover:bg-violet-100 border-violet-200 text-violet-900'}">
                    👥 一部部員（${upcomingPartialCount}）
                  </button>
                </div>
                <button type="button" data-jump-tab="stageHistory" class="jump-tab-btn px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold transition shrink-0">
                  🏛️ 履歴 ›
                </button>
              </div>

              <div class="relative">
                <input id="mg-ev-search" type="search" value="${esc(searchQ)}" placeholder="名前・会場・メモで検索…"
                  class="w-full min-h-[38px] pl-3 pr-9 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 placeholder:text-slate-400">
                ${searchQ ? `<button type="button" id="mg-ev-search-clear" aria-label="検索をクリア" class="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-extrabold flex items-center justify-center">×</button>` : ''}
              </div>

              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                ${activeListTab === 'stage' ? `
                  <div class="flex items-center gap-1 flex-wrap">
                    ${typeChips.map(ch => `
                      <button type="button" data-mg-type-filter="${ch.id}"
                        class="mg-ev-type-filter-btn px-2 py-1 rounded-lg border text-[10px] font-extrabold transition ${typeFilter === ch.id ? 'bg-indigo-600 border-indigo-700 text-white' : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'}">
                        ${esc(ch.label)}
                      </button>
                    `).join('')}
                  </div>
                ` : '<span class="text-[10px] font-bold text-violet-800">練習カウント外・ホームに紫枠で表示</span>'}
                ${typeof isGcalImportedEvent === 'function' && events.some(isGcalImportedEvent) ? `
                  <button type="button" id="mg-open-gcal-cleanup-btn" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold shrink-0">
                    🧹 取込整理
                  </button>
                ` : ''}
              </div>
            </div>

            <div id="mg-ev-list-body" class="space-y-3 lg:overflow-y-auto lg:pr-1 lg:min-h-0">
              ${buildManageEventsListBodyHTML(events, editingEv?.id || '')}
            </div>
          </section>
        `;
      })()}
    </div>
  `;
}

function buildManageEventsListBodyHTML(events, editingEventId = '') {
  const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
  const editingEv = editingEventId ? events.find(e => e.id === editingEventId) : null;
  const activeListTab = ui.manageEvListTab || (editingEv && isPartialEv(editingEv) ? 'partial' : 'stage');
  const typeFilter = activeListTab === 'stage' ? (ui.manageEvTypeFilter || 'all') : 'all';
  const q = String(ui.manageEvSearch || '').trim().toLowerCase();
  const expandedMap = ui.manageEvExpandedIds || {};
  const eventByIdMap = new Map(events.map(e => [String(e.id), e]));
  const songsById = typeof getSongByIdMap === 'function'
    ? getSongByIdMap()
    : new Map((db.songs || []).map(s => [String(s.id), s]));

  const tabFiltered = events.filter(ev => activeListTab === 'partial' ? isPartialEv(ev) : !isPartialEv(ev));
  const matchesFilter = ev => {
    if (typeFilter !== 'all') {
      const et = typeof resolveEventType === 'function' ? resolveEventType(ev) : (ev.eventType || 'concert');
      if (et !== typeFilter) return false;
    }
    if (!q) return true;
    const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
    const vName = vObj?.name || ev.venue || '';
    const hay = `${ev.name || ''} ${vName} ${ev.seriesKey || ''} ${ev.note || ''}`.toLowerCase();
    return hay.includes(q);
  };

  const upcomingEvents = tabFiltered.filter(ev => daysUntil(ev.date) >= 0 && matchesFilter(ev));
  const pastEvents = tabFiltered.filter(ev => daysUntil(ev.date) < 0 && matchesFilter(ev)).reverse();
  const editingIsPast = Boolean(editingEv && pastEvents.some(ev => ev.id === editingEv.id));
  const isManagePastOpen = ui.showManagePastEvents === undefined ? editingIsPast : Boolean(ui.showManagePastEvents);

  const parseParts = iso => {
    const clean = String(iso || '').slice(0, 10);
    const p = clean.split('-').map(Number);
    const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(clean) : '';
    if (p.length !== 3 || !p[1] || !p[2]) return { groupKey: '未設定', monthLabel: '日程', dayText: '—' };
    return { groupKey: `${p[0]}年${p[1]}月`, monthLabel: `${p[1]}月`, dayText: `${p[2]}${wd ? `(${wd})` : ''}` };
  };

  const renderCard = (ev, isPast = false) => {
    const dLeft = daysUntil(ev.date);
    const cd = countdownBadge(dLeft);
    const cal = parseParts(ev.date);
    const isPartial = isPartialEv(ev);
    const isEditing = editingEventId === ev.id;
    const evMeta = typeof getEventTypeMeta === 'function'
      ? getEventTypeMeta(ev)
      : { icon: '🎤', shortLabel: '演奏会', badgeCls: 'bg-indigo-50 border-indigo-200 text-indigo-900' };
    const useStg = !isPartial && hasEventStages(ev);
    const stgList = useStg ? getEventStagesWithSongs(ev, songsById) : [];
    const evSongs = isPartial ? [] : getEventSongs(ev, songsById);
    const fromGcal = typeof isGcalImportedEvent === 'function' && isGcalImportedEvent(ev);
    const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
    const vName = vObj?.name || ev.venue || '';
    const parentEvObj = ev.parentEventId ? (eventByIdMap.get(String(ev.parentEventId)) || null) : null;
    const parentOffLabel = parentEvObj && typeof formatParentEventOffsetLabel === 'function'
      ? formatParentEventOffsetLabel(ev.parentOffsetDays)
      : '';
    const cleanNote = String(ev.note || '').replace(/^\[Googleカレンダー連携\]\s*/, '').trim();
    const hasDetail = Boolean(cleanNote || evSongs.length || stgList.length || vObj);
    const isDetailOpen = Boolean(expandedMap[ev.id]);

    const chipTopCls = isPast
      ? 'bg-slate-200 text-slate-700'
      : (isPartial
        ? 'bg-violet-600 text-white'
        : (dLeft <= 7 ? 'bg-rose-600 text-white' : (dLeft <= 21 ? 'bg-amber-400 text-navy-950' : 'bg-navy-900 text-white')));
    const chipBorderCls = isPast
      ? 'border-slate-200 bg-white'
      : (isPartial ? 'border-violet-200 bg-violet-50/60' : (dLeft <= 7 ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-white'));

    const summaryParts = [];
    summaryParts.push(vName ? `📍 ${vName}` : '📍 会場未定');
    if (!isPartial) {
      if (useStg) summaryParts.push(`🎼 ${evSongs.length}曲(${stgList.length}ステ)`);
      else if (evSongs.length > 0) summaryParts.push(`🎼 ${evSongs.length}曲`);
    }

    return `
      <article class="p-3 rounded-2xl border transition ${isEditing ? 'bg-amber-50/80 border-amber-400 ring-1 ring-amber-300' : (isPast ? 'bg-slate-50 border-slate-200 opacity-85' : (isPartial ? 'bg-violet-50/35 border-violet-200 hover:border-violet-300' : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'))} space-y-2">
        <div class="flex items-start gap-2.5">
          <div class="w-12 shrink-0 rounded-xl border ${chipBorderCls} overflow-hidden text-center">
            <div class="py-0.5 text-[9px] font-extrabold leading-tight ${chipTopCls}">${esc(cal.monthLabel)}</div>
            <div class="py-1 px-0.5">
              <p class="text-[11px] font-extrabold text-slate-900 leading-none">${esc(cal.dayText)}</p>
              <p class="text-[8px] font-extrabold mt-0.5 leading-tight ${dLeft >= 0 && dLeft <= 7 ? 'text-rose-600' : 'text-slate-500'}">${esc(cd.text)}</p>
            </div>
          </div>

          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex items-center gap-1 flex-wrap">
              <span class="px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${evMeta.badgeCls}">${evMeta.icon} ${esc(evMeta.shortLabel)}</span>
              ${parentEvObj ? `<span class="px-1.5 py-0.5 rounded bg-violet-100 border border-violet-200 text-violet-900 text-[9px] font-extrabold max-w-full truncate">🔗 ${esc(parentEvObj.name)}の${esc(parentOffLabel)}</span>` : ''}
              ${fromGcal ? '<span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[9px] font-extrabold">📅 取込</span>' : ''}
              ${isEditing ? '<span class="px-1.5 py-0.5 rounded bg-amber-400 text-navy-950 text-[9px] font-extrabold">編集中</span>' : ''}
            </div>
            <p class="text-[13px] font-extrabold text-slate-900 leading-snug break-words">${esc(ev.name)}</p>
            <p class="text-[11px] font-bold text-slate-500 truncate">${esc(summaryParts.join(' ・ '))}</p>
          </div>
        </div>

        ${(isDetailOpen && hasDetail) ? `
          <div class="pt-2 border-t border-slate-200/70 space-y-1.5 text-[10px]">
            ${vObj ? `<p class="font-bold text-indigo-700">📍 ${esc(vObj.name)} <span class="px-1 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[9px] font-extrabold">会場DB連携済</span></p>` : ''}
            ${cleanNote ? `<p class="text-slate-600 whitespace-pre-wrap break-words leading-relaxed">📝 ${esc(cleanNote)}</p>` : ''}
            ${!isPartial ? (useStg ? `
              <div class="space-y-1">
                ${stgList.map(st => `
                  <div class="flex items-center gap-1 flex-wrap">
                    <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white font-extrabold">${esc(st.label)}</span>
                    ${st.title ? `<span class="font-extrabold text-slate-700">${esc(st.title)}：</span>` : ''}
                    ${st.songs.length
                      ? st.songs.map((s, i) => `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-800 font-bold">${i + 1}. ${esc(s.title)}</span>`).join('')
                      : '<span class="text-slate-500">曲未設定</span>'}
                  </div>
                `).join('')}
              </div>
            ` : (evSongs.length ? `
              <div class="flex flex-wrap gap-1">
                ${evSongs.map((s, i) => `<span class="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-indigo-900 font-extrabold">${i + 1}. ${esc(s.title)}</span>`).join('')}
              </div>
            ` : '')) : ''}
          </div>
        ` : ''}

        <div class="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-slate-200/70">
          <button type="button" data-edit-ev="${esc(ev.id)}" class="edit-ev-btn min-h-[36px] px-2.5 py-1 rounded-xl bg-white hover:bg-amber-50 border border-slate-300 text-slate-800 text-[11px] font-extrabold">✏️ 編集</button>
          <button type="button" data-mg-day-ev="${esc(ev.id)}" class="mg-day-ev-btn min-h-[36px] px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">🗓️ 当日予定</button>
          ${hasDetail ? `<button type="button" data-mg-toggle-detail="${esc(ev.id)}" class="mg-toggle-detail-btn min-h-[36px] px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-extrabold">${isDetailOpen ? '詳細 ▲' : '詳細 ▼'}</button>` : ''}
          <button type="button" data-del-ev="${esc(ev.id)}" class="del-ev-btn ml-auto min-h-[36px] px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">削除</button>
        </div>
      </article>
    `;
  };

  const renderGrouped = (list, isPast = false) => {
    const groups = [];
    list.forEach(ev => {
      const { groupKey } = parseParts(ev.date);
      const last = groups[groups.length - 1];
      if (last && last.key === groupKey) last.items.push(ev);
      else groups.push({ key: groupKey, items: [ev] });
    });
    return groups.map(grp => `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between px-1">
          <span class="text-[11px] font-extrabold text-slate-600">${esc(grp.key)}</span>
          <span class="text-[10px] font-bold text-slate-400">${grp.items.length}件</span>
        </div>
        <div class="space-y-2">
          ${grp.items.map(ev => renderCard(ev, isPast)).join('')}
        </div>
      </div>
    `).join('');
  };

  const emptyMsg = q || typeFilter !== 'all'
    ? '条件に一致する予定はありません'
    : (activeListTab === 'partial'
      ? (pastEvents.length ? '今後の「一部部員の予定」はありません' : '「一部部員の予定」はまだ登録されていません')
      : (pastEvents.length ? '予定されている今後の本番はありません' : '本番はまだ登録されていません'));

  return `
    ${upcomingEvents.length ? renderGrouped(upcomingEvents, false) : `<p class="text-center text-xs text-slate-500 py-5">${esc(emptyMsg)}</p>`}
    ${pastEvents.length ? `
      <div class="pt-2 border-t border-slate-200/70 space-y-2">
        <button type="button" id="mg-toggle-past-ev-btn" class="w-full py-2 rounded-2xl bg-slate-200/80 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">
          ${isManagePastOpen
            ? `▲ ${activeListTab === 'partial' ? '終了した一部部員の予定' : '終了した本番'}を閉じる（${pastEvents.length}件）`
            : `▼ ${activeListTab === 'partial' ? '終了した一部部員の予定' : '終了した本番'}を表示（${pastEvents.length}件）`}
        </button>
        ${isManagePastOpen ? `<div class="space-y-3">${renderGrouped(pastEvents, true)}</div>` : ''}
      </div>
    ` : ''}
  `;
}

function bindManageEventsEvents() {
  if (!canManageEvents()) return;

  document.getElementById('mg-open-gcal-cleanup-btn')?.addEventListener('click', () => {
    if (typeof openGcalEventsCleanupModal === 'function') openGcalEventsCleanupModal();
  });

  document.querySelectorAll('.mg-ev-list-tab-btn').forEach(b => b.addEventListener('click', () => {
    syncEventDraftInputs();
    ui.manageEvListTab = b.dataset.mgListTab || 'stage';
    ui.showManagePastEvents = undefined;
    renderView();
  }));

  document.querySelectorAll('.mg-ev-type-filter-btn').forEach(b => b.addEventListener('click', () => {
    syncEventDraftInputs();
    ui.manageEvTypeFilter = b.dataset.mgTypeFilter || 'all';
    renderView();
  }));

  document.getElementById('mg-ev-search')?.addEventListener('input', e => {
    ui.manageEvSearch = String(e.target?.value || '');
    const listBody = document.getElementById('mg-ev-list-body');
    if (listBody) {
      listBody.innerHTML = buildManageEventsListBodyHTML(getEventsList(), ui.editingEventId || '');
    }
    const clearBtn = document.getElementById('mg-ev-search-clear');
    if (ui.manageEvSearch && !clearBtn) {
      const wrap = e.target.parentElement;
      if (wrap) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'mg-ev-search-clear';
        btn.setAttribute('aria-label', '検索をクリア');
        btn.className = 'absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-extrabold flex items-center justify-center';
        btn.textContent = '×';
        btn.addEventListener('click', () => {
          ui.manageEvSearch = '';
          const inp = document.getElementById('mg-ev-search');
          if (inp) inp.value = '';
          btn.remove();
          const lb = document.getElementById('mg-ev-list-body');
          if (lb) lb.innerHTML = buildManageEventsListBodyHTML(getEventsList(), ui.editingEventId || '');
        });
        wrap.appendChild(btn);
      }
    } else if (!ui.manageEvSearch && clearBtn) {
      clearBtn.remove();
    }
  });

  document.getElementById('mg-ev-search-clear')?.addEventListener('click', e => {
    ui.manageEvSearch = '';
    const inp = document.getElementById('mg-ev-search');
    if (inp) inp.value = '';
    e.currentTarget.remove();
    const lb = document.getElementById('mg-ev-list-body');
    if (lb) lb.innerHTML = buildManageEventsListBodyHTML(getEventsList(), ui.editingEventId || '');
  });

  ensureEventDraftBeforeUnload();
  document.getElementById('cancel-edit-ev-btn')?.addEventListener('click', async () => {
    if (isEventDraftDirty(ui.evDraft)) {
      const ok = await openConfirmDialog({
        title: '未保存の本番編集を破棄',
        message: '編集中の本番内容がまだ保存されていません。破棄して新規作成に戻りますか？',
        confirmLabel: '破棄して戻る',
        cancelLabel: '編集を続ける',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
    }
    ui.editingEventId = '';
    ui.evDraft = null;
    clearEventDraftSession();
    renderView();
  });

  // サイドバー移動時も入力中の本番情報が失われないようリアルタイム同期
  ['ev-name', 'ev-venue', 'ev-series-key', 'ev-note', 'ev-schedule-url'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', syncEventDraftInputs);
  });
  document.getElementById('ev-venue-search')?.addEventListener('input', e => {
    const q = String(e.target?.value || '').trim().toLowerCase();
    const sel = document.getElementById('ev-venue-id');
    if (!sel || typeof getVenuesList !== 'function') return;
    const curVal = sel.value || '';
    const all = getVenuesList('event');
    const filtered = q
      ? all.filter(v => {
          if (String(v.id) === String(curVal)) return true;
          const hay = `${v.name || ''} ${v.address || ''} ${v.access_info || ''}`.toLowerCase();
          return hay.includes(q);
        })
      : all;
    const iconOf = t => (typeof VENUE_TYPE_META === 'object' && VENUE_TYPE_META?.[t]?.icon) || '📍';
    sel.innerHTML = [
      `<option value="">（未定／会場DBから選択しない）</option>`,
      ...filtered.map(v => `<option value="${esc(v.id)}" ${String(v.id) === String(curVal) ? 'selected' : ''}>${iconOf(v.venue_type)} ${esc(v.name)}</option>`)
    ].join('');
  });
  document.getElementById('ev-venue-id')?.addEventListener('change', e => {
    const draft = syncEventDraftInputs();
    const vid = e.target.value || '';
    draft.venueId = vid;
    if (vid && typeof getVenueById === 'function') {
      const vObj = getVenueById(vid);
      if (vObj?.name) {
        draft.venue = vObj.name;
        const venueIn = document.getElementById('ev-venue');
        if (venueIn) venueIn.value = vObj.name;
      }
    }
    renderView();
  });
  document.querySelectorAll('.ev-pick-venue-cand').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const vid = b.dataset.evPickVenue || '';
    const vObj = vid && typeof getVenueById === 'function' ? getVenueById(vid) : null;
    if (!vObj) return;
    draft.venueId = vObj.id;
    draft.venue = vObj.name;
    renderView();
    showToast(`📍 会場「${vObj.name}」を選択しました（保存で確定）`, 'info');
  }));
  document.getElementById('ev-quick-add-venue-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    if (typeof openVenueFormModal === 'function') {
      openVenueFormModal(null, saved => {
        if (saved && saved.id) {
          draft.venueId = saved.id;
          draft.venue = saved.name || draft.venue;
        }
        renderView();
      });
    }
  });
  document.getElementById('ev-event-type')?.addEventListener('change', syncEventDraftInputs);
  document.getElementById('ev-parent-event-id')?.addEventListener('change', e => {
    const draft = syncEventDraftInputs();
    const pid = e.target.value || '';
    draft.parentEventId = pid;
    if (!pid) {
      draft.parentOffsetDays = null;
      persistEventDraftToSession(draft);
      renderView();
      return;
    }
    const parentEv = getEventsList().find(ev => String(ev.id) === String(pid));
    if (parentEv) {
      let nextOff = (draft.parentOffsetDays !== null && draft.parentOffsetDays !== undefined)
        ? Math.trunc(Number(draft.parentOffsetDays))
        : (typeof computeEventDateOffsetDays === 'function' ? computeEventDateOffsetDays(parentEv.date, draft.date) : null);
      if (nextOff === null || !Number.isFinite(nextOff)) nextOff = -7;
      draft.parentOffsetDays = nextOff;
      const calcDate = typeof shiftEventDateISO === 'function' ? shiftEventDateISO(parentEv.date, nextOff) : '';
      if (calcDate) draft.date = calcDate;
    }
    persistEventDraftToSession(draft);
    renderView();
  });
  document.getElementById('ev-parent-offset-days')?.addEventListener('change', e => {
    const draft = syncEventDraftInputs();
    if (!draft.parentEventId) return;
    const raw = String(e.target.value || '').trim();
    const nextOff = (raw !== '' && Number.isFinite(Number(raw))) ? Math.trunc(Number(raw)) : -7;
    draft.parentOffsetDays = nextOff;
    const parentEv = getEventsList().find(ev => String(ev.id) === String(draft.parentEventId));
    if (parentEv && typeof shiftEventDateISO === 'function') {
      const calcDate = shiftEventDateISO(parentEv.date, nextOff);
      if (calcDate) draft.date = calcDate;
    }
    persistEventDraftToSession(draft);
    renderView();
  });
  document.querySelectorAll('.ev-parent-offset-chip').forEach(btn => btn.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    if (!draft.parentEventId) return;
    const nextOff = Math.trunc(Number(btn.dataset.evParentOffset));
    if (!Number.isFinite(nextOff)) return;
    draft.parentOffsetDays = nextOff;
    const parentEv = getEventsList().find(ev => String(ev.id) === String(draft.parentEventId));
    if (parentEv && typeof shiftEventDateISO === 'function') {
      const calcDate = shiftEventDateISO(parentEv.date, nextOff);
      if (calcDate) draft.date = calcDate;
    }
    persistEventDraftToSession(draft);
    renderView();
  }));
  document.getElementById('ev-schedule-file-inp')?.addEventListener('change', async e => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const draft = syncEventDraftInputs();
    const folderId = ui.editingEventId || 'new_event';
    showToast(`📤 予定表（${files.length}件）をアップロード中…`, 'info');
    try {
      for (const file of files) {
        const meta = await uploadEventScheduleFile(folderId, file, draft.name || '');
        draft.scheduleFiles = [...(draft.scheduleFiles || []), meta];
      }
      renderView();
      showToast(`📎 予定表（${files.length}件）を添付しました（「保存する」で確定）`, 'success');
    } catch (err) {
      showToast(`アップロードエラー: ${err?.message || err}`, 'error');
    }
  });
  document.querySelectorAll('.ev-open-signed-sch-btn').forEach(btn => btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    const bucket = btn.dataset.openSignedSchBucket || '';
    const path = btn.dataset.openSignedSchPath || '';
    if (!bucket || !path || typeof resolveScheduleFileSignedUrl !== 'function') return;
    btn.disabled = true;
    try {
      const signed = await resolveScheduleFileSignedUrl({ storage: 'supabase', bucket, path }, 120);
      if (!signed) { showToast('ファイルURLの取得に失敗しました', 'error'); return; }
      window.open(signed, '_blank', 'noopener,noreferrer');
    } catch (err) {
      showToast(`表示エラー: ${err?.message || err}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  }));
  document.querySelectorAll('img[data-sch-signed-bucket][data-sch-signed-path]').forEach(img => {
    if (typeof resolveScheduleFileSignedUrl !== 'function') return;
    resolveScheduleFileSignedUrl({ storage: 'supabase', bucket: img.dataset.schSignedBucket, path: img.dataset.schSignedPath }, 180)
      .then(signed => { if (signed && img.isConnected) img.src = signed; })
      .catch(() => {});
  });
  document.querySelectorAll('.ev-rm-sch-btn').forEach(b => b.addEventListener('click', async () => {
    const draft = syncEventDraftInputs();
    const idx = Number(b.dataset.evRmSch);
    if (!Number.isInteger(idx) || idx < 0) return;
    const fItem = (draft.scheduleFiles || [])[idx];
    const ok = await openConfirmDialog({
      title: '添付予定表の削除',
      message: `予定表「${fItem?.name || '添付ファイル'}」をリストから削除しますか？`,
      confirmLabel: '削除する',
      cancelLabel: 'キャンセル',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    draft.scheduleFiles = (draft.scheduleFiles || []).filter((_, i) => i !== idx);
    persistEventDraftToSession(draft);
    renderView();
  }));
  document.getElementById('ev-date')?.addEventListener('change', () => {
    const draft = syncEventDraftInputs();
    if (draft.parentEventId) {
      const parentEv = getEventsList().find(ev => String(ev.id) === String(draft.parentEventId));
      if (parentEv && typeof computeEventDateOffsetDays === 'function') {
        const diff = computeEventDateOffsetDays(parentEv.date, draft.date);
        if (diff !== null) {
          draft.parentOffsetDays = diff;
          persistEventDraftToSession(draft);
          renderView();
        }
      }
    }
  });
  document.querySelectorAll('.ev-stg-title').forEach(inp => inp.addEventListener('input', syncEventDraftInputs));

  // ステージ区分名（第1ステージ等）は全体再描画せず該当ラベル・optionのtextContentのみ部分更新（フォーカス維持）
  document.querySelectorAll('.ev-stg-label').forEach(inp => inp.addEventListener('input', syncEventDraftInputs));
  document.querySelectorAll('.ev-stg-label').forEach(inp => inp.addEventListener('change', () => {
    const draft = syncEventDraftInputs();
    const card = inp.closest('.ev-stage-card');
    const stId = card?.dataset?.stageId || '';
    const nextLabel = String(inp.value || '').trim() || 'ステージ';
    if (stId) {
      document.querySelectorAll(`.ev-move-stg-sel option[value="${CSS.escape(stId)}"]`).forEach(opt => {
        opt.textContent = nextLabel;
      });
      document.querySelectorAll(`.ev-pick-target-btn[data-stage-id="${CSS.escape(stId)}"]`).forEach(btn => {
        btn.textContent = `🎯 ${nextLabel}`;
      });
    }
    persistEventDraftToSession(draft);
  }));

  // ステージ区分モードON（1ステ・2ステを作成）
  document.getElementById('ev-enable-stages-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const st1Id = genId('stg');
    const st2Id = genId('stg');
    const hasExistingSongs = draft.songIds.length > 0;
    draft.useStages = true;
    draft.stages = [
      { id: st1Id, label: '第1ステージ', title: '', songIds: [...draft.songIds] },
      { id: st2Id, label: '第2ステージ', title: '', songIds: [] }
    ];
    draft.activeStageId = hasExistingSongs ? st2Id : st1Id;
    renderView();
    showToast('🗂️ ステージ区分（第1・第2ステージ）を作成しました', 'info');
  });

  // 定演3ステージ＋アンコール一括プリセット
  document.getElementById('ev-preset-concert-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const st1Id = genId('stg');
    const st2Id = genId('stg');
    const st3Id = genId('stg');
    const encId = genId('stg');
    draft.useStages = true;
    draft.stages = [
      { id: st1Id, label: '第1ステージ', title: '', songIds: [...draft.songIds] },
      { id: st2Id, label: '第2ステージ', title: '', songIds: [] },
      { id: st3Id, label: '第3ステージ', title: '', songIds: [] },
      { id: encId, label: 'アンコール', title: '', songIds: [] }
    ];
    draft.activeStageId = draft.songIds.length ? st2Id : st1Id;
    renderView();
    showToast('✨ 定演用（第1〜第3ステージ＋アンコール）を作成しました！', 'success');
  });

  // ステージ区分を解除して単一リストへ統合（誤タップ防止の2段階確認付き）
  document.getElementById('ev-disable-stages-btn')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    const draft = syncEventDraftInputs();
    const hasCustomData = draft.stages.some(st => st.title || st.songIds.length > 0) && draft.stages.length > 1;
    if (hasCustomData && btn.dataset.confirmStep !== '1') {
      btn.dataset.confirmStep = '1';
      btn.textContent = '本当に解除して1つにまとめる？';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[10px] font-extrabold shrink-0';
      return;
    }
    draft.songIds = flattenEventStageSongIds(draft.stages);
    draft.useStages = false;
    draft.stages = [];
    draft.activeStageId = '';
    renderView();
    showToast('ステージ区分を解除し、1つの曲順リストにまとめました', 'info');
  });

  // ステージ枠の追加
  document.getElementById('ev-add-stage-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const normalCount = draft.stages.filter(st => !/アンコール|encore/i.test(st.label || '')).length;
    const newId = genId('stg');
    const newStage = { id: newId, label: `第${normalCount + 1}ステージ`, title: '', songIds: [] };
    // アンコール枠が末尾にある場合はその直前に挿入する
    const encIdx = draft.stages.findIndex(st => /アンコール|encore/i.test(st.label || ''));
    if (encIdx >= 0) draft.stages.splice(encIdx, 0, newStage);
    else draft.stages.push(newStage);
    draft.activeStageId = newId;
    renderView();
  });

  // アンコール枠の追加
  document.getElementById('ev-add-encore-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const newId = genId('stg');
    draft.stages.push({ id: newId, label: 'アンコール', title: '', songIds: [] });
    draft.activeStageId = newId;
    renderView();
  });

  // 曲の追加先ステージ切り替え
  document.querySelectorAll('.ev-pick-stg-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    draft.activeStageId = b.dataset.pickActiveStg;
    renderView();
  }));

  // ステージ枠自体の並べ替え・削除
  document.querySelectorAll('.ev-stg-up-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const idx = Number(b.dataset.stgUp);
    if (idx > 0 && idx < draft.stages.length) {
      [draft.stages[idx - 1], draft.stages[idx]] = [draft.stages[idx], draft.stages[idx - 1]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-stg-down-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const idx = Number(b.dataset.stgDown);
    if (idx >= 0 && idx < draft.stages.length - 1) {
      [draft.stages[idx], draft.stages[idx + 1]] = [draft.stages[idx + 1], draft.stages[idx]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-stg-del-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const stId = b.dataset.stgDel;
    const target = draft.stages.find(st => st.id === stId);
    if (!target || draft.stages.length <= 1) return;
    if ((target.songIds.length > 0 || target.title) && b.dataset.confirmStep !== '1') {
      b.dataset.confirmStep = '1';
      b.textContent = '枠を削除？';
      b.className = 'ev-stg-del-btn px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-extrabold';
      return;
    }
    draft.stages = draft.stages.filter(st => st.id !== stId);
    if (draft.activeStageId === stId) {
      draft.activeStageId = draft.stages[0]?.id || '';
    }
    renderView();
  }));

  // ステージ内の組曲順整列
  document.querySelectorAll('.ev-stg-sort-suite-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const st = draft.stages.find(x => x.id === b.dataset.stgSortSuite);
    if (!st) return;
    st.songIds = sortSongIdArrayBySuite(st.songIds);
    renderView();
    showToast(`📚「${st.label}」内の曲を組曲順に整列しました`, 'info');
  }));

  // ステージ内の曲順移動・別ステージへの移動・除外
  document.querySelectorAll('.ev-stg-song-up').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const stId = b.dataset.stgId;
    const idx = Number(b.dataset.songIdx);
    const st = draft.stages.find(x => x.id === stId);
    if (st && idx > 0 && idx < st.songIds.length) {
      [st.songIds[idx - 1], st.songIds[idx]] = [st.songIds[idx], st.songIds[idx - 1]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-stg-song-down').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const stId = b.dataset.stgId;
    const idx = Number(b.dataset.songIdx);
    const st = draft.stages.find(x => x.id === stId);
    if (st && idx >= 0 && idx < st.songIds.length - 1) {
      [st.songIds[idx], st.songIds[idx + 1]] = [st.songIds[idx + 1], st.songIds[idx]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-stg-song-rm').forEach(b => b.addEventListener('click', async () => {
    const draft = syncEventDraftInputs();
    const stId = b.dataset.stgId;
    const songId = b.dataset.songId;
    const st = draft.stages.find(x => x.id === stId);
    if (!st) return;
    const sObj = (db.songs || []).find(s => s.id === songId);
    const ok = await openConfirmDialog({
      title: 'ステージから曲を外す',
      message: `「${sObj?.title || 'この曲'}」を ${st.label || 'ステージ'} から外しますか？`,
      confirmLabel: '外す',
      cancelLabel: 'キャンセル',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    st.songIds = st.songIds.filter(id => id !== songId);
    persistEventDraftToSession(draft);
    renderView();
  }));

  document.querySelectorAll('.ev-move-stg-sel').forEach(sel => sel.addEventListener('change', () => {
    const draft = syncEventDraftInputs();
    const fromId = sel.dataset.moveFrom;
    const songId = sel.dataset.moveSong;
    const toId = sel.value;
    if (!fromId || !toId || fromId === toId) return;
    const fromSt = draft.stages.find(x => x.id === fromId);
    const toSt = draft.stages.find(x => x.id === toId);
    if (!fromSt || !toSt) return;
    fromSt.songIds = fromSt.songIds.filter(id => id !== songId);
    if (!toSt.songIds.includes(songId)) toSt.songIds.push(songId);
    draft.activeStageId = toId;
    renderView();
    showToast(`🗂️「${toSt.label}」へ移動しました`, 'info');
  }));

  document.getElementById('ev-toggle-reuse-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    draft.showReuseSongs = !draft.showReuseSongs;
    renderView();
  });

  // 新規曲のクイック登録・曲管理モーダル
  document.getElementById('ev-quick-add-song-btn')?.addEventListener('click', () => {
    syncEventDraftInputs();
    if (typeof openSongFormModal === 'function') {
      openSongFormModal(null, newSong => {
        if (!newSong || !ui.evDraft) return;
        if (ui.evDraft.useStages) {
          const target = ui.evDraft.stages.find(st => st.id === ui.evDraft.activeStageId) || ui.evDraft.stages[0];
          if (target && !target.songIds.includes(newSong.id)) target.songIds.push(newSong.id);
        } else if (!ui.evDraft.songIds.includes(newSong.id)) {
          ui.evDraft.songIds.push(newSong.id);
        }
        renderView();
      });
    }
  });

  document.getElementById('ev-open-song-mgr-btn')?.addEventListener('click', () => {
    syncEventDraftInputs();
    if (typeof openSongManagerModal === 'function') openSongManagerModal();
  });

  document.getElementById('ev-toggle-archived-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    draft.showArchivedSongs = !draft.showArchivedSongs;
    renderView();
  });

  // 曲の追加（ステージ制なら現在選択中のステージへ追加、通常ならフラット配列へ追加）
  document.querySelectorAll('.ev-add-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const sid = b.dataset.evAdd;
    if (!sid) return;
    if (draft.useStages) {
      const target = draft.stages.find(st => st.id === draft.activeStageId) || draft.stages[0];
      if (target && !target.songIds.includes(sid)) target.songIds.push(sid);
    } else if (!draft.songIds.includes(sid)) {
      draft.songIds.push(sid);
    }
    renderView();
  }));

  // 組曲まとめて追加（他ステージに未割当の曲のみ追加し、組曲内の曲順も自動整列）
  document.querySelectorAll('.ev-add-suite-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const suiteName = b.dataset.addSuite;
    const suiteSongs = sortSongsBySuite(getActiveSongs().filter(s => getSongAttrs(s.id).suiteName === suiteName));
    if (draft.useStages) {
      const target = draft.stages.find(st => st.id === draft.activeStageId) || draft.stages[0];
      if (target) {
        const otherAssigned = new Set(
          draft.stages.filter(st => st.id !== target.id).flatMap(st => st.songIds || [])
        );
        suiteSongs.forEach(s => {
          if (!target.songIds.includes(s.id) && !otherAssigned.has(s.id)) {
            target.songIds.push(s.id);
          }
        });
        target.songIds = sortSongIdArrayBySuite(target.songIds);
        renderView();
        showToast(`📚 組曲『${suiteName}』を「${target.label}」へ追加しました`, 'success');
      }
    } else {
      suiteSongs.forEach(s => {
        if (!draft.songIds.includes(s.id)) draft.songIds.push(s.id);
      });
      draft.songIds = sortSongIdArrayBySuite(draft.songIds);
      renderView();
      showToast(`📚 組曲『${suiteName}』を追加しました`, 'success');
    }
  }));

  // 単一リストモード用の曲順移動・削除・組曲整列
  document.querySelectorAll('.ev-up-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const idx = Number(b.dataset.evUp);
    if (idx > 0 && idx < draft.songIds.length) {
      [draft.songIds[idx - 1], draft.songIds[idx]] = [draft.songIds[idx], draft.songIds[idx - 1]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-down-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const idx = Number(b.dataset.evDown);
    if (idx >= 0 && idx < draft.songIds.length - 1) {
      [draft.songIds[idx], draft.songIds[idx + 1]] = [draft.songIds[idx + 1], draft.songIds[idx]];
      renderView();
    }
  }));

  document.querySelectorAll('.ev-rm-btn').forEach(b => b.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    const sid = b.dataset.evRm;
    draft.songIds = draft.songIds.filter(id => id !== sid);
    renderView();
  }));

  document.getElementById('ev-sort-suite-btn')?.addEventListener('click', () => {
    const draft = syncEventDraftInputs();
    draft.songIds = sortSongIdArrayBySuite(draft.songIds);
    renderView();
    showToast('📚 同じ組曲の曲を曲順どおりに整列しました', 'info');
  });

  // 本番データの保存（連打による重複登録防止付き）
  document.getElementById('event-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const draft = syncEventDraftInputs();
    const name = draft.name.trim();
    const date = draft.date || offsetDateISO(30);
    const venue = draft.venue.trim();
    const note = draft.note.trim();
    if (!name) {
      showToast('本番名を入力してください', 'warn');
      return;
    }

    const submitBtn = document.getElementById('ev-submit-btn');
    const isEdit = Boolean(ui.editingEventId);
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '保存中...';
    }

    const cleanedStages = draft.useStages
      ? draft.stages.map((st, idx) => ({
          id: st.id || genId('stg'),
          label: String(st.label || '').trim() || `第${idx + 1}ステージ`,
          title: String(st.title || '').trim(),
          songIds: [...new Set(Array.isArray(st.songIds) ? st.songIds : [])]
        }))
      : [];

    const songIds = draft.useStages
      ? flattenEventStageSongIds(cleanedStages)
      : [...new Set(draft.songIds)];

    const targetId = isEdit ? ui.editingEventId : genId('ev');
    const prevEventObj = isEdit ? getEventsList().find(ev => ev.id === targetId) : null;
    const prevEventDate = String(prevEventObj?.date || '').slice(0, 10);
    const cleanParentId = (draft.parentEventId && String(draft.parentEventId) !== String(targetId))
      ? String(draft.parentEventId).trim()
      : '';
    const parentEvForSave = cleanParentId ? getEventsList().find(ev => String(ev.id) === cleanParentId) : null;
    const cleanParentOffset = cleanParentId
      ? (draft.parentOffsetDays !== null && draft.parentOffsetDays !== undefined && Number.isFinite(Number(draft.parentOffsetDays))
          ? Math.trunc(Number(draft.parentOffsetDays))
          : (parentEvForSave && typeof computeEventDateOffsetDays === 'function'
              ? computeEventDateOffsetDays(parentEvForSave.date, date)
              : null))
      : null;
    const nextItem = {
      id: targetId,
      name,
      date,
      venue,
      venueId: String(draft.venueId || '').trim(),
      note,
      seriesKey: String(draft.seriesKey || '').trim(),
      eventType: String(draft.eventType || '').trim() || (typeof inferEventTypeFromName === 'function' ? inferEventTypeFromName(name, draft.seriesKey) : 'concert'),
      parentEventId: cleanParentId,
      parentOffsetDays: cleanParentOffset,
      stages: cleanedStages,
      songIds,
      scheduleFiles: Array.isArray(draft.scheduleFiles) ? draft.scheduleFiles : [],
      scheduleUrl: safeHttpUrl(draft.scheduleUrl),
      daySchedule: prevEventObj?.daySchedule || {},
      result: draft.result || '',
      conductor: draft.conductor || '',
      accompanist: draft.accompanist || '',
      recordingUrl: safeHttpUrl(draft.recordingUrl),
      reflection: draft.reflection || '',
      manualSongs: Array.isArray(draft.manualSongs) ? draft.manualSongs : []
    };

    try {
      if (typeof saveSingleEventInSupabase === 'function') {
        await saveSingleEventInSupabase(nextItem, {
          expectedUpdatedAt: isEdit ? (draft.baseUpdatedAt || prevEventObj?.updatedAt || null) : null,
          overwriteScheduleFiles: true
        });
      } else {
        await mutateEventInSupabase(current => {
          const exists = current.some(ev => ev.id === targetId);
          return (isEdit && exists)
            ? current.map(ev => ev.id === targetId ? nextItem : ev)
            : [...current, nextItem];
        });
      }
      ui.editingEventId = '';
      ui.evDraft = null;
      clearEventDraftSession();
      ui.selectedEventId = targetId;
      renderView();
      const nextEventDate = String(nextItem.date || '').slice(0, 10);
      let showedFollowupAction = false;

      if (isEdit && prevEventDate && nextEventDate && prevEventDate !== nextEventDate) {
        const linkedChildEvents = (db.events || []).filter(e =>
          e && String(e.parentEventId || '') === String(targetId)
        );
        const canSyncTasks = typeof canManageAdminTasks === 'function' && canManageAdminTasks() && typeof syncAdminTasksForEventDateChange === 'function';
        const linkedOpenCount = canSyncTasks
          ? (db.adminTasks || []).filter(t =>
              t && t.status === 'open' && (typeof isAdminTaskLinkedToEvent === 'function'
                ? isAdminTaskLinkedToEvent(t, targetId)
                : String(t.event_id || '') === String(targetId))
            ).length
          : 0;
        if (linkedOpenCount > 0 || linkedChildEvents.length > 0) {
          const pA = prevEventDate.split('-').map(Number);
          const pB = nextEventDate.split('-').map(Number);
          const diffDays = (pA.length === 3 && pB.length === 3)
            ? Math.round((Date.UTC(pB[0], pB[1] - 1, pB[2]) - Date.UTC(pA[0], pA[1] - 1, pA[2])) / 86400000)
            : 0;
          const diffLabel = diffDays > 0 ? `+${diffDays}日` : `${diffDays}日`;
          const targetParts = [];
          if (linkedChildEvents.length > 0) targetParts.push(`連動予定（${linkedChildEvents.length}件）`);
          if (linkedOpenCount > 0) targetParts.push(`未完了の事務タスク（${linkedOpenCount}件）`);
          showToast(`✅ 本番「${name}」の構成を更新しました`, 'success');
          showedFollowupAction = true;
          const syncOk = await openConfirmDialog({
            title: '🔄 連動予定・事務タスクの日程同期',
            message: `本番日が ${formatShortDate(prevEventDate)} → ${formatShortDate(nextEventDate)}（${diffLabel}）に変わりました。\n紐づく${targetParts.join('および')}を一括で同期しますか？`,
            confirmLabel: '一括同期する',
            cancelLabel: 'あとで',
            tone: 'primary',
            stackButtons: true
          });
          if (syncOk) {
            try {
              let childUpdated = 0;
              let taskUpdated = 0;
              if (linkedChildEvents.length > 0 && typeof syncChildEventsForParentDateChange === 'function') {
                const res = await syncChildEventsForParentDateChange(targetId, prevEventDate, nextEventDate);
                childUpdated = Number(res?.updatedCount || 0);
                if (canSyncTasks && Array.isArray(res?.changes)) {
                  for (const ch of res.changes) {
                    if (ch?.id && ch?.old_date && ch?.new_date && ch.old_date !== ch.new_date) {
                      taskUpdated += await syncAdminTasksForEventDateChange(ch.id, ch.old_date, ch.new_date);
                    }
                  }
                }
              }
              if (linkedOpenCount > 0 && canSyncTasks) {
                taskUpdated += await syncAdminTasksForEventDateChange(targetId, prevEventDate, nextEventDate);
              }
              if (childUpdated > 0 || taskUpdated > 0) {
                renderView();
                const doneParts = [];
                if (childUpdated > 0) doneParts.push(`連動予定 ${childUpdated}件`);
                if (taskUpdated > 0) doneParts.push(`事務タスク ${taskUpdated}件`);
                showToast(`🔄 ${doneParts.join('・')} の日程を新しい本番日に同期しました`, 'success');
              }
            } catch (syncErr) {
              showToast(`日程同期エラー：${syncErr?.message || syncErr}`, 'error');
            }
          }
        }
      }

      const skipAutoTaskToast = nextItem.eventType === 'meeting' && Boolean(nextItem.parentEventId);
      if (!isEdit && !skipAutoTaskToast && typeof canManageAdminTasks === 'function' && canManageAdminTasks() && typeof openAdminTaskTemplateModal === 'function' && typeof showActionToast === 'function') {
        showedFollowupAction = true;
        showActionToast(`🎤 本番「${name}」を登録しました`, {
          actionLabel: '🧩 準備タスクを作る',
          type: 'success',
          durationMs: 8000,
          onAction: () => {
            openAdminTaskTemplateModal({
              eventId: targetId,
              eventName: name,
              baseDate: nextEventDate,
              redirectToAdminTasks: true
            });
          }
        });
      }

      if (!showedFollowupAction) {
        showToast(isEdit ? `✅ 本番「${name}」の構成を更新しました` : `🎤 本番「${name}」を登録しました`, 'success');
      }
    } catch (err) {
      if (err?.code === 'CONFLICT' && isEdit) {
        const fresh = (db.events || []).find(x => x && String(x.id) === String(targetId));
        if (fresh?.updatedAt) draft.baseUpdatedAt = String(fresh.updatedAt);
        showToast('他の担当者が先にこの本番を更新しました。内容を確認し、問題なければもう一度「保存」を押してください。', 'warn');
        return;
      }
      showToast(`保存エラー: ${err?.message || err}`, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = isEdit ? '✅ 本番・ステージ構成の変更を保存する' : '🎤 この本番を登録する';
      }
    }
  });

  document.getElementById('mg-ev-list-body')?.addEventListener('click', async e => {
    const pastBtn = e.target.closest('#mg-toggle-past-ev-btn');
    if (pastBtn) {
      syncEventDraftInputs();
      const allEvs = getEventsList();
      const isPartialEv = ev => typeof isPartialMemberEvent === 'function' && isPartialMemberEvent(ev);
      const editingEv = ui.editingEventId ? allEvs.find(x => x.id === ui.editingEventId) : null;
      const curTab = ui.manageEvListTab || (editingEv && isPartialEv(editingEv) ? 'partial' : 'stage');
      const curOpen = ui.showManagePastEvents === undefined
        ? Boolean(editingEv && (curTab === 'partial' ? isPartialEv(editingEv) : !isPartialEv(editingEv)) && daysUntil(editingEv.date) < 0)
        : Boolean(ui.showManagePastEvents);
      ui.showManagePastEvents = !curOpen;
      const lb = document.getElementById('mg-ev-list-body');
      if (lb) lb.innerHTML = buildManageEventsListBodyHTML(allEvs, ui.editingEventId || '');
      return;
    }

    const detailBtn = e.target.closest('.mg-toggle-detail-btn');
    if (detailBtn) {
      const eid = detailBtn.dataset.mgToggleDetail;
      if (!eid) return;
      if (!ui.manageEvExpandedIds) ui.manageEvExpandedIds = {};
      ui.manageEvExpandedIds[eid] = !ui.manageEvExpandedIds[eid];
      const lb = document.getElementById('mg-ev-list-body');
      if (lb) lb.innerHTML = buildManageEventsListBodyHTML(getEventsList(), ui.editingEventId || '');
      return;
    }

    const dayBtn = e.target.closest('.mg-day-ev-btn');
    if (dayBtn) {
      const eid = dayBtn.dataset.mgDayEv;
      if (eid && typeof openEventDayScheduleBuilderModal === 'function') {
        openEventDayScheduleBuilderModal(eid);
      }
      return;
    }

    const editBtn = e.target.closest('.edit-ev-btn');
    if (editBtn) {
      const nextId = editBtn.dataset.editEv;
      if (ui.editingEventId !== nextId && isEventDraftDirty(ui.evDraft)) {
        const ok = await openConfirmDialog({
          title: '未保存の変更があります',
          message: '編集中の内容を破棄して別の本番の編集に切り替えますか？',
          confirmLabel: '切り替える',
          cancelLabel: '編集を続ける',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
      }
      ui.editingEventId = nextId;
      ui.evDraft = null;
      const targetEv = getEventsList().find(ev => ev.id === nextId);
      if (targetEv && typeof isPartialMemberEvent === 'function') {
        ui.manageEvListTab = isPartialMemberEvent(targetEv) ? 'partial' : 'stage';
      }
      clearEventDraftSession();
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const delBtn = e.target.closest('.del-ev-btn');
    if (delBtn) {
      const id = delBtn.dataset.delEv;
      const current = getEventsList();
      const target = current.find(ev => ev.id === id);
      if (!target) return;
      const linkedRecCount = (db.memos || []).filter(m => String(m.event_id || '') === String(id)).length;
      const linkedPostLinks = (db.postEventLinks || []).filter(l => String(l.event_id || '') === String(id)).length;
      const linkedJudgeCount = (db.competitionJudges || []).filter(j => String(j.event_id || '') === String(id)).length;
      const linkedNoteCount = (db.competitionNotes || []).filter(n => String(n.event_id || '') === String(id)).length;
      const hasResult = (db.competitionRecords || []).some(r => String(r.event_id || '') === String(id));
      const totalMemoLinks = linkedRecCount + linkedPostLinks;
      const details = [];
      if (hasResult) details.push('大会結果');
      if (linkedJudgeCount) details.push(`審査講評 ${linkedJudgeCount}件`);
      if (linkedNoteCount) details.push(`大会メモ ${linkedNoteCount}件`);
      if (totalMemoLinks) details.push(`紐付けつぶやき ${totalMemoLinks}件`);
      const confirmMsg = details.length
        ? `本番「${target.name}」には関連データ（${details.join('・')}）があります。\n\n削除すると大会結果・審査講評・大会メモは削除され、つぶやき本体は紐付け解除として残ります。本当に削除しますか？`
        : `本番「${target.name}」（${formatJPDate(target.date)}）を削除しますか？`;
      const ok = await openConfirmDialog({ title: '🗑️ 本番予定の削除', message: confirmMsg, confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
      if (!ok) return;
      delBtn.disabled = true;
      try {
        if (typeof deleteSingleEventInSupabase === 'function') {
          await deleteSingleEventInSupabase(id);
        } else {
          if (typeof markGcalSyncItemsIgnoredForEvents === 'function') {
            await markGcalSyncItemsIgnoredForEvents([target]);
          }
          await mutateEventInSupabase(list => list.filter(ev => ev.id !== id));
        }
        if (ui.editingEventId === id) {
          ui.editingEventId = '';
          ui.evDraft = null;
          clearEventDraftSession();
        }
        if (ui.selectedEventId === id) ui.selectedEventId = '';
        renderView();
        showToast(`「${target.name}」を削除しました`, 'info');
      } catch (err) {
        delBtn.disabled = false;
        showToast(`削除エラー: ${err?.message || err}`, 'error');
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 4. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.events = {
  title: '🎤 本番・ステージ予定',
  render: renderEventsView,
  bind: bindEventsEvents
};

window.ChoirViews.manageEvents = {
  title: '🎤 本番の予定作成・管理',
  render: renderManageEventsView,
  bind: bindManageEventsEvents
};
// ============================================================================
// End of js/events.js

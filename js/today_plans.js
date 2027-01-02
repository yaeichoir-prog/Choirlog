/** ChoirLog Today Plan & Schedule Creation Module */
// ============================================================================
// ChoirLog 機能モジュール：今日の練習計画 ＆ 全体予定作成 [v18]
// ============================================================================
// 配置先：js/today_plans.js（※発声作成・パート練習作成は js/exercise_part.js へ分離済み）
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// ----------------------------------------------------------------------------
// 1. ヘルパー：部員のメイン表示パート推定 ＆ 時刻選択範囲の安全クランプ
// ----------------------------------------------------------------------------

/**
 * プロフィールの基本パート（未設定時は曲別パート割）から4パート（ソプラノ/アルト/テノール/バス）を推定する
 */
function resolveMyBasicFourPart() {
  if (PARTS.includes(profile?.part)) {
    return { part: profile.part, source: 'basic' };
  }
  const spMap = (profile?.song_parts && typeof profile.song_parts === 'object') ? profile.song_parts : {};
  const counts = {};
  Object.values(spMap).forEach(raw => {
    const pt = String(raw || '').trim();
    if (!pt || pt === '__none__') return;
    let base = '';
    if (pt.includes('ソプラノ')) base = 'ソプラノ';
    else if (pt.includes('アルト') || pt.includes('メゾ')) base = 'アルト';
    else if (pt.includes('テノール') || pt.includes('テナー')) base = 'テノール';
    else if (pt.includes('バス') || pt.includes('バリトン')) base = 'バス';
    if (base) counts[base] = (counts[base] || 0) + 1;
  });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (top) {
    return { part: top[0], source: 'inferred' };
  }
  return { part: '', source: 'none' };
}

/**
 * 時刻を安全な範囲（05:00〜23:59・1分刻み）にクランプする
 */
function clampSelectableTime(totalMin) {
  const MIN_BOUND = 5 * 60;
  const MAX_BOUND = 23 * 60 + 59;
  const rounded = Math.round(Number(totalMin) || MIN_BOUND);
  const clamped = Math.max(MIN_BOUND, Math.min(MAX_BOUND, rounded));
  return minToTime(clamped);
}

function getSelectedPlanDate() {
  return String(ui.selectedPlanDate || getTodayISO()).slice(0, 10);
}

function parseSlotMinuteRange(slot) {
  if (!slot) return null;
  let st = slot.startTime || '';
  let ed = slot.endTime || '';
  if ((!st || !ed) && slot.time) {
    const parts = String(slot.time).split(/[〜~\-]/);
    if (!st && parts[0]) st = parts[0].trim();
    if (!ed && parts[1]) ed = parts[1].trim();
  }
  const sMin = timeToMin(st);
  const eMin = timeToMin(ed);
  if (!Number.isFinite(sMin) || !Number.isFinite(eMin) || eMin <= sMin) return null;
  return { sMin, eMin };
}

function isCurrentTimetableSlot(slot, isActualToday, nowMin = getNowJstMinutes()) {
  if (!isActualToday) return false;
  const r = parseSlotMinuteRange(slot);
  if (!r) return false;
  return nowMin >= r.sMin && nowMin < r.eMin;
}

/**
 * 分岐レーンの対象ラベル（例：女声 / 男声 / ソプラノ 等）が自分の基本4パートに該当するか判定
 */
function isBranchMatchingMyPart(groupLabel, myPart) {
  if (!myPart || !groupLabel) return false;
  const g = String(groupLabel).trim();
  if (!g) return false;
  if (g.includes(myPart)) return true;
  if ((myPart === 'ソプラノ' || myPart === 'アルト') && /女声/.test(g)) return true;
  if ((myPart === 'テノール' || myPart === 'バス') && /男声/.test(g)) return true;
  return false;
}

function normalizeSlotBranches(rawBranches) {
  if (!Array.isArray(rawBranches)) return [];
  return rawBranches
    .filter(b => b && typeof b === 'object')
    .map((b, idx) => ({
      id: String(b.id || genId('ttb')),
      groupLabel: String(b.groupLabel || '').trim() || `グループ${idx + 1}`,
      place: String(b.place || '').trim(),
      typeId: String(b.typeId || 'part'),
      songId: String(b.songId || ''),
      title: String(b.title || '').trim(),
      detail: String(b.detail || '').trim()
    }));
}

function refreshTodayNowSlotSpotlight() {
  if (ui.tab !== 'today') return;
  const selDate = getSelectedPlanDate();
  const todayIso = getTodayISO();
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
  if (ui._lastRenderedTodayIso && ui._lastRenderedTodayIso !== todayIso) {
    ui._lastRenderedTodayIso = todayIso;
    if (selDate !== todayIso && !ui.selectedPlanDateManual) ui.selectedPlanDate = todayIso;
    renderView();
    return;
  }
  ui._lastRenderedTodayIso = todayIso;
  if (selDate !== todayIso) return;
  const dp = getPlanByDate(todayIso);
  const tt = Array.isArray(dp?.timetable) ? dp.timetable : [];
  const nowMin = getNowJstMinutes();
  const nowKey = tt.map((s, idx) => (isCurrentTimetableSlot(s, true, nowMin) ? `${s.id || idx}` : '')).filter(Boolean).join(',');
  if (ui._lastTodayNowKey !== undefined && ui._lastTodayNowKey !== nowKey) {
    ui._lastTodayNowKey = nowKey;
    renderView();
  }
}
window.refreshTodayNowSlotSpotlight = refreshTodayNowSlotSpotlight;

function ensureTodayNowSlotTicker() {
  if (window._todayNowSlotTicker) return;
  ui._lastRenderedTodayIso = getTodayISO();
  window._todayNowSlotTicker = setInterval(refreshTodayNowSlotSpotlight, 30000);
}

/**
 * 今日〜数日先（＋任意日付）を切り替える共通日付バー（予定・発声・パート練の3作成画面とホームで統一）
 * @param {string} targetDate YYYY-MM-DD
 * @param {{ accent?: string, showExerciseDot?: boolean, showPartDot?: boolean, showPlanDot?: boolean, modeLabel?: string }} opts
 */
function renderPracticeDateSelectorHTML(targetDate, opts = {}) {
  const today = getTodayISO();
  const accent = opts.accent || 'indigo';
  const activeCls = accent === 'emerald'
    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
    : (accent === 'violet'
        ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
        : 'bg-navy-900 text-white border-navy-900 shadow-sm');
  const labelPrefix = opts.modeLabel || '対象日';
  const days = [];
  for (let i = 0; i < 7; i++) {
    const iso = typeof offsetDateISO === 'function' ? offsetDateISO(i) : today;
    const wd = typeof getWeekdayJP === 'function' ? getWeekdayJP(iso) : '';
    const md = `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
    const rel = i === 0 ? '今日' : (i === 1 ? '明日' : '');
    const rawDpItem = db.dailyPlans && db.dailyPlans[iso];
    const dpItem = (rawDpItem && typeof isOrphanGcalAutoDailyPlan === 'function' && isOrphanGcalAutoDailyPlan(iso, rawDpItem))
      ? null
      : rawDpItem;
    const calPractices = typeof getCalendarSyncActivitiesOnDate === 'function'
      ? getCalendarSyncActivitiesOnDate(iso, ['practice'])
      : [];
    const hasCalPractice = calPractices.length > 0;
    const isGcalPlan = Boolean(hasCalPractice || (dpItem && (
      dpItem.updated_by === 'Googleカレンダー連携' ||
      String(dpItem.source_note || '').includes('[Googleカレンダー連携]')
    )));
    const effectiveGoal = dpItem && typeof getEffectivePracticeGoal === 'function'
      ? getEffectivePracticeGoal(iso, dpItem)
      : String(dpItem?.goal || '');
    const hasPlan = Boolean(hasCalPractice || (dpItem && (
      (Array.isArray(dpItem.timetable) && dpItem.timetable.length > 0) ||
      effectiveGoal.trim() ||
      isGcalPlan
    )));
    const hasPart = Boolean(dpItem && dpItem.part_plans && PARTS.some(pt => String(dpItem.part_plans[pt] || '').trim()));
    const hasEx = Boolean(db.exercises && db.exercises[iso] && Array.isArray(db.exercises[iso].items) && db.exercises[iso].items.length > 0);
    const dayEvents = typeof getEventsOnDate === 'function' ? getEventsOnDate(iso) : [];
    const calExtras = typeof getCalendarSyncActivitiesOnDate === 'function'
      ? getCalendarSyncActivitiesOnDate(iso, ['project', 'partial'])
      : [];
    const hasCalProject = calExtras.some(x => x.item_kind === 'project');
    const hasCalPartial = calExtras.some(x => x.item_kind === 'partial');
    const isEffOff = typeof isEffectiveOffDay === 'function'
      ? isEffectiveOffDay(iso)
      : (typeof isRegularOffDay === 'function' && isRegularOffDay(iso));
    const defW = typeof getDefaultPracticeWindow === 'function'
      ? getDefaultPracticeWindow(iso)
      : { start: '15:35', end: '17:00' };
    const calTimed = calPractices.filter(it => !it.is_all_day && it.start_time && it.end_time);
    const calStart = calTimed.length ? calTimed.map(it => String(it.start_time)).sort()[0] : '';
    const calEnd = calTimed.length ? calTimed.map(it => String(it.end_time)).sort().slice(-1)[0] : '';
    const pStartLabel = dpItem?.practice_start || calStart || defW.start;
    const pEndLabel = dpItem?.practice_end || calEnd || defW.end;
    const extraSuffix = hasCalProject ? ' +🎉' : (hasCalPartial ? ' +👥' : '');
    const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
      ? getExternalOrHallPracticeInfo(iso, dpItem)
      : { isExternal: false };
    const hallPrefix = extInfo.isExternal ? '🏛️' : '';
    const subLabel = dayEvents.length > 0
      ? `🎤 本番${extraSuffix}`
      : (!isEffOff
          ? `${hallPrefix}${pStartLabel}-${pEndLabel}${extraSuffix}`
          : (hasCalProject
              ? (hasCalPartial ? '🎉企画+👥' : '🎉 企画')
              : (hasCalPartial ? '👥 一部予定' : '🌿 休み')));
    const hasDot = opts.showExerciseDot
      ? hasEx
      : (opts.showPartDot ? hasPart : (opts.showPlanDot ? hasPlan : (hasPlan || hasEx || hasPart || hasCalProject || hasCalPartial)));
    days.push({ iso, wd, md, rel, hasDot, isEffOff: isEffOff && !hasCalProject && !hasCalPartial, isGcalPlan, subLabel });
  }
  const isNotToday = targetDate !== today;
  const isPastSelected = Boolean(targetDate && targetDate < today);
  const curFy = typeof getCurrentFiscalYear === 'function' ? getCurrentFiscalYear() : null;
  const selFy = typeof getFiscalYearFromISO === 'function' ? getFiscalYearFromISO(targetDate) : curFy;
  const isOtherFy = Boolean(curFy && selFy && selFy !== curFy);
  return `
    <section class="bg-white rounded-2xl border border-slate-200 p-2 sm:p-2.5 shadow-sm space-y-1.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 min-w-0 flex-1">
          <span class="text-xs font-extrabold text-slate-800 truncate">📅 ${esc(labelPrefix)}：${esc(formatJPDate(targetDate))}${targetDate === today ? '（今日）' : ''}</span>
          ${isNotToday ? `<button type="button" data-plan-date="${esc(today)}" class="plan-date-chip shrink-0 min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-extrabold">今日</button>` : ''}
        </div>
        <input type="date" id="plan-date-picker" value="${esc(targetDate)}" aria-label="別の日付を選択"
          class="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-700">
      </div>
      ${(isPastSelected || isOtherFy) && ui.tab === 'createPlan' ? `
        <p class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-950">
          ${isOtherFy ? `⚠️ 今年度（${curFy}年度）以外の日付（${selFy}年度）が選択されています。` : '⚠️ 過去の日付が選択されています。編集・保存対象を確認してください。'}
        </p>
      ` : ''}
      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        ${days.map(d => {
          const active = d.iso === targetDate;
          const baseCls = active
            ? activeCls
            : (d.isEffOff ? 'bg-slate-50 hover:bg-slate-100 text-slate-500 border-slate-200' : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200');
          return `
            <button type="button" data-plan-date="${esc(d.iso)}"
              class="plan-date-chip shrink-0 min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition flex flex-col items-start justify-center gap-0.5 ${baseCls}">
              <span class="text-[11px] font-extrabold flex items-center gap-1">
                <span>${d.rel ? `${d.rel} ` : ''}${esc(d.md)}(${esc(d.wd)})</span>
                ${d.hasDot ? `<span class="w-1.5 h-1.5 rounded-full ${active ? 'bg-amber-300' : 'bg-emerald-500'}" title="予定あり"></span>` : ''}
              </span>
              <span class="text-[9px] font-bold ${active ? 'text-indigo-100' : (d.isEffOff ? 'text-slate-500' : 'text-indigo-700')}">${d.isGcalPlan && !d.isEffOff ? '📅 ' : ''}${esc(d.subLabel)}</span>
            </button>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

let _planDateSwitchSeq = 0;
function bindPracticeDateSelectorEvents() {
  const applyDate = async nextDate => {
    const clean = String(nextDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
    const prevDate = getSelectedPlanDate();
    if (prevDate === clean) return;
    const seq = ++_planDateSwitchSeq;
    ui.planDraftsByDate = ui.planDraftsByDate || {};
    ui.exDraftsByDate = ui.exDraftsByDate || {};
    if (ui.tab === 'createPlan' && typeof syncPlanDraftFromDOM === 'function') {
      const curPlanDraft = syncPlanDraftFromDOM();
      if (curPlanDraft?.date) ui.planDraftsByDate[curPlanDraft.date] = curPlanDraft;
    } else if (ui.planDraft?.date) {
      ui.planDraftsByDate[ui.planDraft.date] = ui.planDraft;
    }
    if (ui.tab === 'createExercise' && typeof syncExerciseFormToState === 'function') {
      const curExDraft = syncExerciseFormToState();
      if (curExDraft?.date) ui.exDraftsByDate[curExDraft.date] = curExDraft;
    } else if (ui.exDraft?.date) {
      ui.exDraftsByDate[ui.exDraft.date] = ui.exDraft;
    }
    ui.selectedPlanDate = clean;
    ui.planDraft = ui.planDraftsByDate[clean] || null;
    ui.exDraft = ui.exDraftsByDate[clean] || null;
    renderView();
    if (typeof ensurePracticeDateLoaded === 'function') {
      const hadPlanRowBefore = Boolean(db.dailyPlans?.[clean]);
      const hadExRowBefore = Boolean(db.exercises?.[clean]);
      const loaded = await ensurePracticeDateLoaded(clean);
      if (seq !== _planDateSwitchSeq || ui.selectedPlanDate !== clean) return;
      if (loaded && ui.selectedPlanDate === clean) {
        if (!hadPlanRowBefore && db.dailyPlans?.[clean] && !ui.planDraftsByDate?.[clean]?._dirty) {
          delete ui.planDraftsByDate[clean];
          ui.planDraft = null;
        } else if (!ui.planDraftsByDate?.[clean]) {
          ui.planDraft = null;
        }
        if (!hadExRowBefore && db.exercises?.[clean] && !ui.exDraftsByDate?.[clean]?._dirty) {
          delete ui.exDraftsByDate[clean];
          ui.exDraft = null;
        } else if (!ui.exDraftsByDate?.[clean]) {
          ui.exDraft = null;
        }
        renderView();
      }
    }
  };
  document.querySelectorAll('.plan-date-chip').forEach(b => b.addEventListener('click', () => {
    applyDate(b.dataset.planDate);
  }));
  document.getElementById('plan-date-picker')?.addEventListener('change', e => {
    applyDate(e.target.value);
  });
}

// ----------------------------------------------------------------------------
// 2. 画面①：🏠 今日の練習計画（今のコマ／次のコマ先頭配置・周辺カード折りたたみ）
// ----------------------------------------------------------------------------

function renderTodaySpotlightSlotHTML({ dp, today, isActualToday, isOffToday, myPart, pStart, pEnd }) {
  if (!isActualToday || isOffToday) return '';
  const tt = Array.isArray(dp?.timetable) ? dp.timetable : [];
  if (!tt.length) return '';
  const nowMin = getNowJstMinutes();

  let nowSlot = null;
  let nowRange = null;
  let nextSlot = null;
  let nextRange = null;

  for (let i = 0; i < tt.length; i++) {
    const r = parseSlotMinuteRange(tt[i]);
    if (!r) continue;
    if (!nowSlot && nowMin >= r.sMin && nowMin < r.eMin) {
      nowSlot = tt[i];
      nowRange = r;
    } else if (!nextSlot && r.sMin > nowMin) {
      nextSlot = tt[i];
      nextRange = r;
    }
  }

  const resolveSlotSummary = slot => {
    if (!slot) return null;
    const slotTime = slot.time || (slot.startTime && slot.endTime ? `${slot.startTime}-${slot.endTime}` : '');
    const branches = normalizeSlotBranches(slot.branches);
    if (branches.length > 0) {
      const myBranch = (!isNonSingingStaffProfile() && myPart)
        ? branches.find(br => isBranchMatchingMyPart(br.groupLabel, myPart))
        : null;
      const focusBr = myBranch || branches[0];
      const brSong = focusBr?.songId ? (db.songs || []).find(sg => sg.id === focusBr.songId) : null;
      const brIsEx = focusBr?.typeId === 'exercise';
      const brIsPart = focusBr?.typeId === 'part';
      const brTitle = focusBr
        ? (focusBr.title || buildSlotDisplayTitle(focusBr.typeId, focusBr.songId))
        : (slot.title || '並行コマ');
      return {
        time: slotTime,
        title: myBranch ? `${myBranch.groupLabel}：${brTitle}` : `🔀 ${branches.length}分岐：${brTitle}`,
        detail: focusBr?.detail || (focusBr?.place ? `📍 ${focusBr.place}` : ''),
        song: brSong,
        isEx: brIsEx,
        isPart: brIsPart,
        recTarget: brSong ? brSong.id : (brIsEx ? '__exercise__' : '')
      };
    }
    const songObj = slot.songId ? (db.songs || []).find(sg => sg.id === slot.songId) : null;
    const isEx = slot.typeId === 'exercise' || /体操|発声/.test(slot.title || '');
    const isPart = slot.typeId === 'part' || /パート/.test(slot.title || '');
    return {
      time: slotTime,
      title: slot.title || (songObj ? songObj.title : '練習コマ'),
      detail: slot.detail || '',
      song: songObj,
      isEx,
      isPart,
      recTarget: songObj ? songObj.id : (isEx ? '__exercise__' : '')
    };
  };

  if (nowSlot) {
    const cur = resolveSlotSummary(nowSlot);
    const nxt = resolveSlotSummary(nextSlot);
    const remMin = nowRange ? Math.max(1, nowRange.eMin - nowMin) : 0;
    return `
      <section class="p-4 rounded-3xl bg-gradient-to-br from-navy-900 via-indigo-950 to-navy-900 text-white shadow-md space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold tracking-wide animate-pulse">▶ 今のコマ</span>
            <span class="text-xs font-extrabold text-amber-300">${esc(cur.time)}</span>
            ${remMin ? `<span class="px-2 py-0.5 rounded-lg bg-white/15 text-[10px] font-extrabold text-indigo-100">残り約${remMin}分</span>` : ''}
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button"
              data-slot-rec-target="${esc(cur.recTarget)}"
              data-slot-rec-venue="${esc(dp.venue_id || '')}"
              data-slot-rec-part="${cur.isPart ? '1' : ''}"
              class="today-slot-rec-btn px-2.5 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold shadow-sm">
              🎙️ 録音・メモ
            </button>
            ${cur.song ? `<button type="button" data-today-song="${esc(cur.song.id)}" class="today-song-btn px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold">🎧 曲 ›</button>` : ''}
            ${cur.isEx ? `<button type="button" data-today-sub="exercise" class="lg:hidden today-sub-btn px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold">🤸 発声 ›</button>` : ''}
            ${cur.isPart ? `<button type="button" data-today-sub="part" class="lg:hidden today-sub-btn px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold">🎵 パート練 ›</button>` : ''}
          </div>
        </div>
        <div>
          <h2 class="text-sm sm:text-base font-extrabold leading-snug break-words">${esc(cur.title)}</h2>
          ${cur.detail ? `<p class="text-[11px] text-indigo-200 mt-0.5 line-clamp-2 whitespace-pre-wrap break-words">${esc(cur.detail)}</p>` : ''}
        </div>
        ${nxt ? `
          <div class="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
            <span class="font-bold text-indigo-200 truncate">⏭️ 次（${esc(nxt.time)}）：<strong class="text-white">${esc(nxt.title)}</strong></span>
          </div>
        ` : ''}
      </section>
    `;
  }

  if (nextSlot) {
    const nxt = resolveSlotSummary(nextSlot);
    const waitMin = nextRange ? Math.max(1, nextRange.sMin - nowMin) : 0;
    const waitLabel = waitMin <= 90 ? `あと${waitMin}分で開始` : `本日 ${pStart}〜${pEnd}`;
    return `
      <section class="p-3.5 sm:p-4 rounded-3xl bg-white border-2 border-indigo-300 shadow-sm space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">⏭️ 次のコマ</span>
            <span class="text-xs font-extrabold text-navy-900">${esc(nxt.time)}</span>
            <span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 text-[10px] font-extrabold">${esc(waitLabel)}</span>
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button"
              data-slot-rec-target="${esc(nxt.recTarget)}"
              data-slot-rec-venue="${esc(dp.venue_id || '')}"
              data-slot-rec-part="${nxt.isPart ? '1' : ''}"
              class="today-slot-rec-btn px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold">
              ✏️ メモ準備
            </button>
            ${nxt.song ? `<button type="button" data-today-song="${esc(nxt.song.id)}" class="today-song-btn px-2.5 py-1 rounded-xl bg-navy-900 text-white text-[10px] font-extrabold">🎧 曲 ›</button>` : ''}
          </div>
        </div>
        <div>
          <p class="text-sm font-extrabold text-slate-900 break-words">${esc(nxt.title)}</p>
          ${nxt.detail ? `<p class="text-[11px] text-slate-600 mt-0.5 line-clamp-2 break-words">${esc(nxt.detail)}</p>` : ''}
        </div>
      </section>
    `;
  }

  return `
    <section class="px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 shadow-sm flex items-center justify-between gap-2 flex-wrap">
      <span class="text-xs font-extrabold text-slate-700">✅ 本日のタイムテーブル終了（${esc(pStart)}〜${esc(pEnd)}）</span>
      <div class="flex items-center gap-1.5">
        <button type="button" data-jump-tab="record" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">✏️ 振り返りメモ</button>
        <button type="button" data-open-today-diary="${esc(today)}" class="open-today-diary-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">📖 日誌 ›</button>
      </div>
    </section>
  `;
}

function openTodaySlotDetailModal(slotIndex) {
  const today = getSelectedPlanDate();
  const dp = getPlanByDate(today);
  const tt = Array.isArray(dp?.timetable) ? dp.timetable : [];
  const s = tt[slotIndex];
  if (!s || typeof openModal !== 'function') return;

  const slotRange = s.time || (s.startTime && s.endTime ? `${s.startTime}-${s.endTime}` : '時間未設定');
  const slotDur = (s.startTime && s.endTime) ? formatDur(s.startTime, s.endTime) : '';
  const branches = normalizeSlotBranches(s.branches);
  const hasBranches = branches.length > 0;
  const partInfo = resolveMyBasicFourPart();
  const myPart = partInfo.part;

  const isEx = !hasBranches && (s.typeId === 'exercise' || /体操|発声/.test(s.title || ''));
  const isPart = hasBranches
    ? branches.some(b => b.typeId === 'part')
    : (s.typeId === 'part' || /パート/.test(s.title || ''));
  const slotSongObj = (!hasBranches && s.songId) ? (db.songs || []).find(sg => sg.id === s.songId) : null;
  const recTarget = slotSongObj ? slotSongObj.id : (isEx ? '__exercise__' : '');

  const bodyHtml = hasBranches
    ? `
      <div class="space-y-2.5">
        <p class="text-[11px] font-bold text-slate-500">🔀 ${branches.length}グループ同時並行</p>
        <div class="space-y-2">
          ${branches.map(br => {
            const brSong = br.songId ? (db.songs || []).find(sg => sg.id === br.songId) : null;
            const brIsEx = br.typeId === 'exercise';
            const brIsPart = br.typeId === 'part';
            const brTitle = br.title || buildSlotDisplayTitle(br.typeId, br.songId);
            const brRecTarget = brSong ? brSong.id : (brIsEx ? '__exercise__' : '');
            const isMine = !isNonSingingStaffProfile() && isBranchMatchingMyPart(br.groupLabel, myPart);
            return `
              <div class="p-3 rounded-2xl ${isMine ? 'bg-violet-50/70 border-violet-300' : 'bg-slate-50 border-slate-200'} border space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-2 py-0.5 rounded-lg ${isMine ? 'bg-violet-600 text-white' : 'bg-indigo-100 text-indigo-900'} text-[11px] font-extrabold">${esc(br.groupLabel)}</span>
                    ${isMine ? '<span class="text-[10px] font-extrabold text-violet-700">★ 自分のパート</span>' : ''}
                    ${br.place ? `<span class="text-[11px] font-bold text-slate-600">📍 ${esc(br.place)}</span>` : ''}
                  </div>
                </div>
                <p class="text-sm font-extrabold text-slate-900 break-words">${esc(brTitle)}</p>
                ${br.detail ? `<p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(br.detail)}</p>` : ''}
                <div class="flex items-center gap-1.5 flex-wrap pt-1">
                  <button type="button"
                    data-modal-rec-target="${esc(brRecTarget)}"
                    data-modal-rec-venue="${esc(dp.venue_id || '')}"
                    data-modal-rec-part="${brIsPart ? '1' : ''}"
                    class="today-modal-rec-btn px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm">
                    🎙️ 録音・メモ
                  </button>
                  ${brSong ? `<button type="button" data-modal-song="${esc(brSong.id)}" class="today-modal-song-btn px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-extrabold">🎧 曲・音源 ›</button>` : ''}
                  ${brIsEx ? `<button type="button" data-modal-sub="exercise" class="today-modal-sub-btn px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold">🤸 発声メニュー ›</button>` : ''}
                  ${brIsPart ? `<button type="button" data-modal-sub="part" class="today-modal-sub-btn px-3 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-xs font-extrabold">🎵 パート練 ›</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `
    : `
      <div class="space-y-3">
        <div class="space-y-1.5">
          <h3 class="text-base font-extrabold text-slate-900 leading-snug break-words">${esc(s.title || '練習コマ')}</h3>
          ${s.detail
            ? `<div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(s.detail)}</div>`
            : `<p class="text-xs text-slate-400">詳細メモは未登録です</p>`}
        </div>
        <div class="flex items-center gap-2 flex-wrap pt-1">
          <button type="button"
            data-modal-rec-target="${esc(recTarget)}"
            data-modal-rec-venue="${esc(dp.venue_id || '')}"
            data-modal-rec-part="${isPart ? '1' : ''}"
            class="today-modal-rec-btn flex-1 min-w-[140px] py-2.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm whitespace-nowrap">
            🎙️ 録音・✏️ メモする
          </button>
          ${slotSongObj ? `<button type="button" data-modal-song="${esc(slotSongObj.id)}" class="today-modal-song-btn py-2.5 px-3.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-extrabold">🎧 曲・音源 ›</button>` : ''}
          ${isEx ? `<button type="button" data-modal-sub="exercise" class="today-modal-sub-btn py-2.5 px-3.5 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold">🤸 発声メニュー ›</button>` : ''}
          ${isPart ? `<button type="button" data-modal-sub="part" class="today-modal-sub-btn py-2.5 px-3.5 rounded-2xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-xs font-extrabold">🎵 パート練 ›</button>` : ''}
        </div>
      </div>
    `;

  openModal(`
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-2.5 py-0.5 rounded-lg bg-navy-900 text-white text-xs font-extrabold">🕒 ${esc(slotRange)}</span>
          ${slotDur ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-extrabold">${esc(slotDur)}</span>` : ''}
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 shrink-0">×</button>
      </div>
      ${bodyHtml}
    </div>
  `, root => {
    root.querySelectorAll('.today-modal-rec-btn').forEach(b => b.addEventListener('click', () => {
      const target = String(b.dataset.modalRecTarget || '').trim();
      const venueId = String(b.dataset.modalRecVenue || '').trim();
      const isPartSlot = b.dataset.modalRecPart === '1';
      closeModal();
      ui.recPracticeDate = today;
      ui.recAutoSlotResolvedDate = today;
      ui.recAutoSlotTarget = '';
      ui.recordTargets = target ? [target] : [];
      if (venueId) ui.recVenueId = venueId;
      ui.recIsDedicatedEventMemo = false;
      if (isPartSlot && (!ui.recDraftScope || ui.recDraftScope === 'auto')) {
        ui.recDraftScope = 'part';
      }
      ui.tab = 'record';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));

    root.querySelectorAll('.today-modal-song-btn').forEach(b => b.addEventListener('click', () => {
      const sid = b.dataset.modalSong;
      closeModal();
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

    root.querySelectorAll('.today-modal-sub-btn').forEach(b => b.addEventListener('click', () => {
      const nextSub = b.dataset.modalSub || 'plan';
      closeModal();
      ui.todaySubTab = nextSub;
      renderView();
    }));
  });
}

function renderTodayView() {
  const today = getSelectedPlanDate();
  const isActualToday = today === getTodayISO();
  const dateWord = isActualToday ? '今日' : formatJPDate(today);
  const dp = getPlanByDate(today);
  const ex = getExerciseByDate(today);
  const sub = ui.todaySubTab || 'plan';
  const nextEvents = typeof getNextEvents === 'function'
    ? getNextEvents()
    : (() => {
        const one = typeof getNextEvent === 'function' ? getNextEvent() : null;
        return one ? [one] : [];
      })();
  const nextEv = nextEvents[0] || (typeof getNextEvent === 'function' ? getNextEvent() : null);
  const nextEvStages = (nextEv && typeof hasEventStages === 'function' && hasEventStages(nextEv) && typeof getEventStagesWithSongs === 'function')
    ? getEventStagesWithSongs(nextEv)
    : [];
  const nextEvSongs = nextEv ? getEventSongs(nextEv) : [];
  const cd = nextEv ? countdownBadge(daysUntil(nextEv.date)) : null;
  const defWin = typeof getDefaultPracticeWindow === 'function'
    ? getDefaultPracticeWindow(today)
    : { start: '15:35', end: '17:00' };
  const pStart = dp.practice_start || defWin.start;
  const pEnd = dp.practice_end || defWin.end;
  const durText = (pStart && pEnd) ? formatDur(pStart, pEnd) : '';
  const dayJP = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';
  const isRegOff = typeof isRegularOffDay === 'function' && isRegularOffDay(today);
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
  const isCalEmptyOff = typeof isCalendarManagedEmptyOffDay === 'function' && isCalendarManagedEmptyOffDay(today);
  const isActivePlan = typeof hasActivePracticePlan === 'function' && hasActivePracticePlan(today);
  const isOffToday = isExplicitOff || isCalEmptyOff || (isRegOff && !isActivePlan);
  const isExceptionPracticeOnOffDay = isRegOff && isActivePlan && !isExplicitOff;
  const isGcalSyncedPlan = Boolean(
    dp.updated_by === 'Googleカレンダー連携' ||
    String(dp.source_note || '').includes('[Googleカレンダー連携]')
  );

  const exItems = Array.isArray(ex.items) ? ex.items : [];

  const partPlans = (dp.part_plans && typeof dp.part_plans === 'object') ? dp.part_plans : {};
  const filledPartCount = PARTS.filter(pt => String(partPlans[pt] || '').trim()).length;

  // 全体共有・パート共有のピン留め課題のみ抽出（personal / advisor_only は除外してプライバシー保護）
  const pinnedMemos = (db.memos || [])
    .filter(m => isMemoQuotableToSharedPlan(m) && m.kind !== 'exercise' && m.status !== 'cleared' && (m.pinned || m.adopted_to_plan))
    .slice(0, 4);

  const absenceCardHtml = typeof renderDateAbsenceSummaryCard === 'function'
    ? renderDateAbsenceSummaryCard(today, `🗓️ ${dateWord}の欠席・遅刻・早退`, true)
    : '';

  const partInfo = resolveMyBasicFourPart();
  const myPart = partInfo.part;
  const otherParts = myPart ? PARTS.filter(pt => pt !== myPart) : PARTS;
  const linkedEvItems = typeof resolvePlanLinkedEvents === 'function'
    ? resolvePlanLinkedEvents(dp, today)
    : (() => {
        const one = typeof resolvePlanLinkedEvent === 'function'
          ? resolvePlanLinkedEvent(dp, today)
          : { event: null, isSameDay: false, isExplicit: false };
        return one.event ? [one] : [];
      })();
  const birthdayTodayList = typeof getBirthdayMembersOnDate === 'function'
    ? getBirthdayMembersOnDate(today)
    : [];
  const upcomingBirthdays = (isActualToday && typeof getUpcomingBirthdayMembers === 'function')
    ? getUpcomingBirthdayMembers(today, 7)
    : [];
  const myUpcomingTasks = (isActualToday && typeof getMyUpcomingAdminTaskItems === 'function')
    ? getMyUpcomingAdminTaskItems(currentUser?.id, { withinMonths: 1 })
    : [];
  const foldState = (ui.todayFold && typeof ui.todayFold === 'object') ? ui.todayFold : {};
  const spotlightSlotHtml = renderTodaySpotlightSlotHTML({
    dp, today, isActualToday, isOffToday, myPart, pStart, pEnd
  });

  return `
    <div class="space-y-3 animate-fade">
      <!-- ① 最優先：対象日セレクタ ＋「今のコマ／次のコマ」スポットライト -->
      ${renderPracticeDateSelectorHTML(today)}
      ${spotlightSlotHtml}

      <!-- 🎂 当日お誕生日（当日該当者がいる日のみコンパクトに表示） -->
      ${birthdayTodayList.length ? `
        <section class="px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-pink-700 via-rose-700 to-amber-700 text-white shadow-sm flex items-center justify-between gap-2 flex-wrap">
          <p class="text-xs sm:text-sm font-extrabold">
            🎂 ${esc(birthdayTodayList.map(m => `${m.nickname || '部員'}さん${m.cohort ? `(${m.cohort}期)` : ''}`).join('・'))}、お誕生日おめでとうございます！
          </p>
          <span class="text-[10px] font-bold text-white">${esc(formatShortDate(today))}</span>
        </section>
      ` : ''}

      <!-- Googleカレンダー連携：企画予定・一部部員の予定 -->
      ${typeof renderDateCalendarExtraActivitiesHTML === 'function' ? renderDateCalendarExtraActivitiesHTML(today) : ''}

      <!-- Googleカレンダー連携：お知らせ・外部演奏会（練習カウント外） -->
      ${typeof renderDateCalendarNoticesHTML === 'function' ? renderDateCalendarNoticesHTML(today) : ''}

      <!-- 外部講師向け：来校日の申請クイック入口 -->
      ${(typeof isExternalLecturerProfile === 'function' && isExternalLecturerProfile()) ? (() => {
        const myReqs = (db.lecturerVisitRequests || []).filter(r => r && r.lecturer_user_id === currentUser?.id);
        const myPending = myReqs.filter(r => r.status === 'pending').length;
        const myUpcomingApproved = myReqs.filter(r => r.status === 'approved' && String(r.target_date || '') >= today).length;
        return `
          <section class="p-3.5 rounded-3xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap shadow-sm">
            <div class="min-w-0 space-y-0.5">
              <p class="text-xs font-extrabold text-indigo-950">🎓 特別講師メニュー（記号：${esc(profile?.calendar_mark || '未設定')}）</p>
              <p class="text-[11px] font-bold text-indigo-800">申請中 ${myPending}件 ／ 今後の承認済来校 ${myUpcomingApproved}件</p>
            </div>
            <button type="button" id="today-open-lec-req-btn" class="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm shrink-0">
              🎓 来校日を申請する ›
            </button>
          </section>
        `;
      })() : ''}

      <!-- 顧問向け：特別講師からの来校申請アラート（承認前は非公開・未反映） -->
      ${(isAdvisor() && (db.lecturerVisitRequests || []).some(r => r && r.status === 'pending')) ? (() => {
        const pendingLecReqs = (db.lecturerVisitRequests || []).filter(r => r && r.status === 'pending');
        return `
          <section class="p-3.5 rounded-3xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap shadow-sm">
            <div class="min-w-0 space-y-0.5">
              <p class="text-xs font-extrabold text-amber-950">🎓 特別講師から来校申請が ${pendingLecReqs.length}件 届いています</p>
              <p class="text-[11px] font-bold text-amber-900">承認前はカレンダー・予定・会計・タスクに反映されません</p>
            </div>
            <button type="button" id="today-jump-lec-approval-btn" class="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-xs font-extrabold shadow-sm shrink-0">
              確認・承認へ ›
            </button>
          </section>
        `;
      })() : ''}

      <!-- 顧問・指導者用：申請中メニューのワンタップ承認＆コメント送信ボックス -->
      ${(canPublishDirectly() && (dp.status === 'pending' || ex.status === 'pending')) ? `
        <section class="p-3.5 md:p-4 rounded-3xl bg-amber-50 border border-amber-300 space-y-2.5 shadow-sm">
          <p class="text-xs font-extrabold text-amber-950">🏫 顧問承認待ちのメニューがあります（${esc(formatJPDate(today))}）</p>
          <div class="grid grid-cols-1 ${(dp.status === 'pending' && ex.status === 'pending') ? 'lg:grid-cols-2' : ''} gap-2.5">
            ${dp.status === 'pending' ? `
              <div class="p-3 rounded-2xl bg-white border border-amber-200 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-xs font-extrabold text-slate-800">📋 ${esc(dateWord)}の全体予定（作成：${esc(dp.updated_by || '学指揮')}）</span>
                </div>
                <textarea id="adv-plan-comment-in" data-autogrow="1" rows="2" placeholder="顧問コメント・修正メモ（任意：承認や修正依頼と一緒に保存されます）"
                  class="w-full px-2.5 py-2 rounded-xl bg-amber-50/50 border border-amber-200 text-xs">${esc(dp.advisor_comment || '')}</textarea>
                <div class="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                  <button type="button" data-approve-plan="revision" class="approve-plan-btn min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">↩️ 修正依頼</button>
                  <button type="button" data-approve-plan="approved" class="approve-plan-btn min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm">✅ 承認・公開</button>
                </div>
              </div>
            ` : ''}
            ${ex.status === 'pending' ? `
              <div class="p-3 rounded-2xl bg-white border border-amber-200 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-xs font-extrabold text-slate-800">🤸 発声・体操メニュー（作成：${esc(ex.updated_by || '発声担当')}）</span>
                </div>
                <textarea id="adv-ex-comment-in" data-autogrow="1" rows="2" placeholder="発声メニューへの顧問コメント（任意）"
                  class="w-full px-2.5 py-2 rounded-xl bg-amber-50/50 border border-amber-200 text-xs">${esc(ex.advisor_comment || '')}</textarea>
                <div class="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                  <button type="button" data-approve-ex="revision" class="approve-ex-btn min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">↩️ 修正依頼</button>
                  <button type="button" data-approve-ex="approved" class="approve-ex-btn min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm">✅ 承認・公開</button>
                </div>
              </div>
            ` : ''}
          </div>
        </section>
      ` : ''}

      <!-- モバイル・タブレット縦画面専用：3サブタブ切替（全体予定を最上部で即切替） -->
      <div class="lg:hidden grid grid-cols-3 gap-1 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
        <button type="button" data-today-sub="plan"
          class="today-sub-btn py-2 rounded-xl text-xs font-extrabold transition ${sub === 'plan' ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          📋 全体予定
        </button>
        <button type="button" data-today-sub="exercise"
          class="today-sub-btn min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold transition ${sub === 'exercise' ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          🤸 発声${exItems.length ? ` ${exItems.length}種目` : ''}
        </button>
        <button type="button" data-today-sub="part"
          class="today-sub-btn min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold transition ${sub === 'part' ? 'bg-violet-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
          🎵 パート練 ${filledPartCount}/${PARTS.length}
        </button>
      </div>

      <!-- レスポンシブ2カラム・ダッシュボード（モバイルでも全体予定タイムテーブルを先頭配置） -->
      <div class="flex flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:gap-5 items-start">

        <!-- 右カラム（モバイルでは下部：発声 ＋ パート練習 ＋ 欠席折りたたみ） -->
        <div class="order-2 lg:order-2 lg:col-span-5 w-full space-y-3">
          ${absenceCardHtml ? `
            <details data-today-fold="absence" ${foldState.absence ? 'open' : ''} class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <summary class="px-3.5 py-2.5 text-xs font-extrabold text-slate-800 cursor-pointer select-none flex items-center justify-between gap-2">
                <span>🗓️ ${esc(dateWord)}の欠席・遅刻・早退（${typeof getAbsencesByDate === 'function' ? getAbsencesByDate(today).length : 0}名）</span>
                <span class="text-[10px] font-bold text-indigo-600">開閉 ▾</span>
              </summary>
              <div class="p-3 pt-1 border-t border-slate-100">${absenceCardHtml}</div>
            </details>
          ` : ''}

          <!-- 今日の発声・体操（モバイルは exercise タブ選択時、PC/横画面は常時表示） -->
          <section class="${sub === 'exercise' ? '' : 'hidden '}lg:block bg-white rounded-3xl border ${isOffToday && !exItems.length ? 'border-emerald-200/80' : 'border-slate-200'} p-3.5 md:p-4 space-y-2.5 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                <h3 class="hidden lg:inline text-xs font-extrabold text-slate-900 mr-0.5">🤸 発声・体操</h3>
                ${(isOffToday && !exItems.length) ? `
                  <span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-[11px] font-extrabold">🌿 お休み</span>
                ` : `
                  <span class="px-2 py-0.5 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold">
                    🕒 ${esc(dp.exercise_time_range || '時間未設定')}
                  </span>
                  ${statusBadge(ex.status)}
                `}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button type="button" data-jump-tab="library" class="jump-tab-btn px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">
                  📚 資料
                </button>
                ${canEditExercise() ? `
                  <button type="button" data-jump-tab="createExercise" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">
                    ✏️ 編集
                  </button>
                ` : ''}
              </div>
            </div>

            ${ex.advisor_comment ? `
              <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950 whitespace-pre-wrap break-words">
                🏫 顧問コメント：${esc(ex.advisor_comment)}
              </div>
            ` : ''}

            ${exItems.length ? `
              <div class="space-y-1.5">
                ${exItems.map((it, idx) => `
                  <div class="px-3 py-2.5 rounded-2xl bg-emerald-50/40 border border-emerald-200/80 space-y-0.5">
                    <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${idx + 1}. ${esc(it.name)}</p>
                    ${it.point ? `<p class="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">${esc(it.point)}</p>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : (isOffToday ? `
              <div class="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 text-center">
                <p class="text-xs font-bold text-emerald-900">🌿 練習お休みのため発声メニューはありません</p>
              </div>
            ` : `
              <div class="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
                <p class="text-xs font-bold text-slate-500">発声・体操メニューはまだ未登録です</p>
                ${canEditExercise() ? `<button type="button" data-jump-tab="createExercise" class="jump-tab-btn px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold">🤸 発声を作成する</button>` : ''}
              </div>
            `)}

            ${(!isOffToday || exItems.length) ? `
              <button type="button" id="today-ex-feedback-btn" class="w-full py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm">
                ✏️ 発声の感想をつぶやく
              </button>
            ` : ''}
          </section>

          <!-- パート練習（モバイルは part タブ選択時、PC/横画面は常時表示） -->
          <section class="${sub === 'part' ? '' : 'hidden '}lg:block bg-white rounded-3xl border ${isOffToday && !filledPartCount ? 'border-emerald-200/80' : 'border-slate-200'} p-3.5 md:p-4 space-y-2.5 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                <h3 class="hidden lg:inline text-xs font-extrabold text-slate-900 mr-0.5">🎵 パート練習</h3>
                ${(isOffToday && !filledPartCount) ? `
                  <span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-[11px] font-extrabold">🌿 お休み</span>
                ` : `
                  <span class="px-2 py-0.5 rounded-lg bg-violet-600 text-white text-[11px] font-extrabold">
                    🕒 ${esc(dp.part_practice_time_range || '時間未設定')}
                  </span>
                `}
              </div>
              ${canEditPartPlan() ? `
                <button type="button" data-jump-tab="createPart" class="jump-tab-btn shrink-0 px-2.5 py-1 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold">
                  ✏️ 編集
                </button>
              ` : ''}
            </div>

            ${(isOffToday && !filledPartCount) ? `
              <div class="p-3 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 text-center">
                <p class="text-xs font-bold text-emerald-900">🌿 練習お休みのためパート練習はありません</p>
              </div>
            ` : `
              ${dp.part_practice_note ? `
                <p class="p-2.5 rounded-2xl bg-violet-50/60 border border-violet-200 text-xs font-bold text-violet-950 break-words">📌 ${esc(dp.part_practice_note)}</p>
              ` : ''}

              ${(!isNonSingingStaffProfile() && myPart) ? `
                <div class="p-3 rounded-2xl bg-violet-50/70 border-2 border-violet-300 space-y-1">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <span class="text-sm font-extrabold text-violet-950">
                      🎵 ${esc(myPart)}
                    </span>
                    <span class="text-[10px] font-bold text-violet-700">${partInfo.source === 'basic' ? '自分のパート' : '自動判定'}</span>
                  </div>
                  <p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(partPlans[myPart] || 'まだメニューが入力されていません')}</p>
                </div>

                <button type="button" id="toggle-other-parts-btn" class="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-extrabold">
                  ${ui.otherPartsOpen ? '▲ 他のパートを閉じる' : '▼ 他のパートも見る'}
                </button>

                ${ui.otherPartsOpen ? `
                  <div class="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-1.5">
                    ${otherParts.map(pt => `
                      <div class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-0.5">
                        <span class="text-xs font-extrabold text-slate-800">🎵 ${esc(pt)}</span>
                        <p class="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">${esc(partPlans[pt] || '未入力')}</p>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              ` : `
                ${!isNonSingingStaffProfile() ? `<p class="text-[10px] font-bold text-slate-500">※右上プロフィールで基本パートを設定すると、自分のパートが先頭に表示されます</p>` : ''}
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-1.5">
                  ${PARTS.map(pt => `
                    <div class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-0.5">
                      <span class="text-xs font-extrabold text-violet-950">🎵 ${esc(pt)}</span>
                      <p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(partPlans[pt] || '未入力')}</p>
                    </div>
                  `).join('')}
                </div>
              `}
            `}
          </section>
        </div>

        <!-- 左メインカラム：全体予定タイムテーブル（モバイルでも先頭 order-1） -->
        <div class="order-1 lg:order-1 lg:col-span-7 w-full space-y-3 ${sub === 'plan' ? '' : 'hidden '}lg:block">
          <section class="bg-white rounded-3xl border ${isOffToday ? 'border-emerald-200' : 'border-slate-200'} p-3.5 md:p-4 space-y-3 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                <h3 class="hidden lg:inline text-xs font-extrabold text-slate-900 mr-0.5">📋 全体予定</h3>
                ${isOffToday ? `
                  <span class="px-2.5 py-0.5 rounded-lg bg-emerald-700 text-white text-xs font-extrabold">
                    🌿 ${isExplicitOff ? '練習お休み（OFF）' : (isCalEmptyOff ? 'お休み（予定なし）' : `定休日（${esc(dayJP)}）`)}
                  </span>
                  ${isExplicitOff ? statusBadge(dp.status) : ''}
                ` : `
                  <span class="px-2.5 py-0.5 rounded-lg bg-navy-900 text-white text-xs font-extrabold">
                    ${isGcalSyncedPlan ? '📅 ' : '🕒 '}${esc(pStart)}〜${esc(pEnd)}${durText ? `（${esc(durText)}）` : ''}
                  </span>
                  ${isExceptionPracticeOnOffDay ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">📌 例外練習</span>` : ''}
                  ${statusBadge(dp.status)}
                `}
              </div>
              ${canEditPlan() ? `
                <button type="button" data-jump-tab="createPlan" class="jump-tab-btn shrink-0 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                  ${isOffToday ? '📝 設定' : '✏️ 編集'}
                </button>
              ` : ''}
            </div>

            ${(() => {
              const gcalPracticeItems = (typeof getCalendarSyncActivitiesOnDate === 'function' && typeof canManageEvents === 'function' && canManageEvents())
                ? getCalendarSyncActivitiesOnDate(today, ['practice'])
                : [];
              if (!gcalPracticeItems.length) return '';
              return `
                <div class="px-3 py-1.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-1">
                  ${gcalPracticeItems.map(it => `
                    <div class="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                      <span class="font-extrabold text-sky-950 truncate min-w-0 flex-1">📅 ${esc(it.summary || '練習予定')}</span>
                      <select data-quick-cal-kind="${esc(it.id)}" aria-label="カレンダー予定の種別を変更"
                        class="quick-cal-kind-sel w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-[32px] px-2 py-1 rounded-lg bg-white border border-sky-200 text-[11px] font-extrabold text-slate-700">
                        <option value="practice" selected>🎵 練習</option>
                        <option value="project">🎉 企画へ変更</option>
                        <option value="partial">👥 一部部員・宣伝へ</option>
                        <option value="event">🎤 本番へ変更</option>
                        <option value="off">🌿 休みへ変更</option>
                        <option value="other">📢 お知らせ・外部演奏会へ</option>
                      </select>
                    </div>
                  `).join('')}
                </div>
              `;
            })()}

            ${linkedEvItems.length ? `
              <div class="${linkedEvItems.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5' : 'space-y-1.5'}">
                ${linkedEvItems.map((item, idx) => `
                  <button type="button" data-today-jump-event="${esc(item.event.id)}"
                    class="today-jump-event-btn w-full px-3 py-2 rounded-xl ${item.isSameDay ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950' : 'bg-indigo-50/60 hover:bg-indigo-100/70 border-indigo-200 text-indigo-950'} border flex items-center justify-between gap-2 text-left transition">
                    <span class="text-xs font-extrabold truncate">
                      ${item.isSameDay ? (linkedEvItems.filter(x => x.isSameDay).length > 1 ? `🎉 本番当日(${idx + 1})：` : '🎉 本番当日：') : '🎤 対象本番：'}${esc(item.event.name)}（${esc(formatShortDate(item.event.date))}）
                    </span>
                    <span class="text-[11px] font-extrabold shrink-0">›</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${(() => {
              const planVenue = dp.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null;
              if (!planVenue) return '';
              return `
                <button type="button" data-jump-venue="${esc(planVenue.id)}"
                  class="w-full text-left px-3 py-2 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200 flex items-center justify-between gap-2 transition">
                  <span class="text-xs font-extrabold text-emerald-950 truncate">📍 ${esc(planVenue.name)}${planVenue.access_info ? `（${esc(planVenue.access_info)}）` : ''}</span>
                  <span class="text-[10px] font-extrabold text-emerald-800 shrink-0">地図 ›</span>
                </button>
              `;
            })()}

            ${(() => {
              const sameDayEvents = linkedEvItems.filter(item => item.isSameDay && item.event).map(item => item.event);
              if (!sameDayEvents.length || typeof renderRichEventDayScheduleHTML !== 'function') return '';
              const todayActual = getTodayISO();
              return sameDayEvents.map(ev => {
                const isPastEv = Boolean(ev.date && ev.date < todayActual);
                const html = renderRichEventDayScheduleHTML(ev, isPastEv, { hideQuickUpload: true });
                if (!html) return '';
                return `
                  <div class="p-3 rounded-2xl bg-amber-50/40 border border-amber-200/90 space-y-1">
                    ${sameDayEvents.length > 1 ? `<p class="text-[11px] font-extrabold text-amber-950">🎤 ${esc(ev.name)} の当日予定</p>` : ''}
                    ${html}
                  </div>
                `;
              }).join('');
            })()}

            ${(() => {
              const hasSameDayEv = linkedEvItems.some(item => item.isSameDay && item.event);
              const hasExplicitPlanDs = typeof hasPlanDaySchedule === 'function' && hasPlanDaySchedule(dp);
              if (hasSameDayEv && !hasExplicitPlanDs) return '';
              const hasProjectToday = typeof getCalendarSyncActivitiesOnDate === 'function'
                && getCalendarSyncActivitiesOnDate(today, ['project']).length > 0;
              return (!isOffToday || hasExplicitPlanDs || hasProjectToday) && typeof renderRichPlanDayScheduleHTML === 'function'
                ? renderRichPlanDayScheduleHTML(dp, today, { isDiary: false })
                : '';
            })()}

            ${isOffToday ? (() => {
              const dayProjects = typeof getCalendarSyncActivitiesOnDate === 'function'
                ? getCalendarSyncActivitiesOnDate(today, ['project'])
                : [];
              const dayPartials = typeof getCalendarSyncActivitiesOnDate === 'function'
                ? getCalendarSyncActivitiesOnDate(today, ['partial'])
                : [];
              const offTitleText = isExplicitOff
                ? dp.goal
                : (dayProjects.length
                    ? `🎉 ${dateWord}（${dayJP}曜）は企画予定（${dayProjects.map(x => x.summary).filter(Boolean).join('・')}）の日です（通常練習はお休み）`
                    : (dayPartials.length
                        ? `👥 ${dateWord}（${dayJP}曜）は一部部員の予定（${dayPartials.map(x => x.summary).filter(Boolean).join('・')}）のみです（全体練習はお休み）`
                        : (isCalEmptyOff
                            ? `🌿 ${dateWord}（${dayJP}曜）はGoogleカレンダーに全体練習の予定がありません（お休み）`
                            : `🌿 本日（${dayJP}曜日）は通常の定休日です`)));
              return `
              <div class="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200/90 space-y-1.5">
                <p class="text-xs md:text-sm font-extrabold text-emerald-950">
                  ${esc(offTitleText)}
                </p>
                ${dp.source_note ? `<p class="text-[11px] font-bold text-emerald-800 break-words">📌 ${esc(dp.source_note)}</p>` : `
                  <p class="text-[11px] text-emerald-800/90 leading-relaxed">
                    ${(dayProjects.length || dayPartials.length)
                      ? '企画予定・一部部員の予定の詳細は上のカードで確認できます（全体練習も追加する場合は下のボタンから作成できます）。'
                      : (isCalEmptyOff ? 'Googleカレンダーの部活予定に合わせてお休み表示になっています（臨時練習はアプリ内の予定として公開されます。カレンダー同期は年間指導計画から実行できます）。' : '木曜・日曜は原則お休みです（大会前などの例外練習がある日は、予定が公開されるとここにタイムテーブルが表示されます）。')}
                  </p>
                `}
                ${canEditPlan() ? `
                  <div class="pt-1">
                    <button type="button" data-jump-tab="createPlan" class="jump-tab-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                      📝 例外・臨時練習を作成する
                    </button>
                  </div>
                ` : ''}
              </div>
              `;
            })() : (() => {
              const effectiveGoal = typeof getEffectivePracticeGoal === 'function'
                ? getEffectivePracticeGoal(today, dp)
                : (dp.goal || '');
              return `
              <div class="px-3.5 py-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-0.5">
                <p class="text-[10px] font-extrabold text-indigo-700">🎯 今日の練習ゴール</p>
                <p class="text-sm font-extrabold text-slate-900 leading-snug whitespace-pre-wrap break-words">${esc(effectiveGoal || 'まだ今日の練習ゴールが登録されていません')}</p>
                ${dp.source_note ? `<p class="text-[11px] font-bold text-indigo-700/90 break-words">📌 ${esc(dp.source_note)}</p>` : ''}
              </div>
              `;
            })()}

            ${dp.advisor_comment ? `
              <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950 whitespace-pre-wrap break-words">
                🏫 顧問コメント：${esc(dp.advisor_comment)}
              </div>
            ` : ''}

            <!-- タイムテーブル（2階層UI：一覧は圧縮表示、タップで詳細・録音/曲導線モーダル） -->
            ${!isOffToday ? (
              (Array.isArray(dp.timetable) && dp.timetable.length) ? (() => {
                const nowMin = getNowJstMinutes();
                if (isActualToday) {
                  ui._lastTodayNowKey = dp.timetable
                    .map((s, idx) => (isCurrentTimetableSlot(s, true, nowMin) ? `${s.id || idx}` : ''))
                    .filter(Boolean)
                    .join(',');
                }
                return `
                <div class="relative pl-4 space-y-2 before:content-[''] before:absolute before:left-1.5 before:top-2.5 before:bottom-2.5 before:w-0.5 before:bg-indigo-200">
                  ${dp.timetable.map((s, idx) => {
                    const slotRange = s.time || (s.startTime && s.endTime ? `${s.startTime}-${s.endTime}` : '');
                    const slotDur = (s.startTime && s.endTime) ? formatDur(s.startTime, s.endTime) : '';
                    const branches = normalizeSlotBranches(s.branches);
                    const hasBranches = branches.length > 0;
                    const isEx = !hasBranches && (s.typeId === 'exercise' || /体操|発声/.test(s.title || ''));
                    const isPart = hasBranches
                      ? branches.some(b => b.typeId === 'part')
                      : (s.typeId === 'part' || /パート/.test(s.title || ''));
                    const slotSongObj = (!hasBranches && s.songId) ? (db.songs || []).find(sg => sg.id === s.songId) : null;
                    const isNowSlot = isCurrentTimetableSlot(s, isActualToday, nowMin);
                    const dotCls = isNowSlot
                      ? 'bg-rose-600 ring-4 ring-rose-200 animate-pulse'
                      : `${hasBranches ? 'bg-violet-600' : (isEx ? 'bg-emerald-600' : (isPart ? 'bg-violet-600' : 'bg-indigo-600'))} ring-2 ring-white`;
                    const cardCls = isNowSlot
                      ? 'bg-indigo-50/90 border-2 border-indigo-500 shadow-sm'
                      : 'bg-white hover:bg-slate-50 border border-slate-200';
                    if (hasBranches) {
                      return `
                        <div class="relative">
                          <span class="absolute -left-[13px] top-3.5 w-2.5 h-2.5 rounded-full ${dotCls}"></span>
                          <button type="button" data-today-slot-idx="${idx}"
                            class="today-slot-detail-btn w-full text-left px-3 py-2.5 rounded-2xl ${cardCls} space-y-1.5 transition">
                            <div class="flex items-center justify-between gap-2">
                              <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                                ${isNowSlot ? '<span class="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold">▶ NOW</span>' : ''}
                                <span class="text-xs font-extrabold text-navy-900">${esc(slotRange || '時間未設定')}</span>
                                ${slotDur ? `<span class="text-[10px] font-bold text-slate-500">${esc(slotDur)}</span>` : ''}
                                <span class="px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${branches.length}分岐</span>
                              </div>
                              <span class="text-sm font-bold text-slate-400 shrink-0">›</span>
                            </div>
                            <div class="space-y-1">
                              ${branches.map(br => {
                                const brTitle = br.title || buildSlotDisplayTitle(br.typeId, br.songId);
                                const isMine = !isNonSingingStaffProfile() && isBranchMatchingMyPart(br.groupLabel, myPart);
                                return `
                                  <div class="flex items-center gap-1.5 px-2 py-1 rounded-xl ${isMine ? 'bg-violet-50 border border-violet-300' : 'bg-slate-50 border border-slate-100'} min-w-0">
                                    <span class="px-1.5 py-0.5 rounded-md ${isMine ? 'bg-violet-600 text-white' : 'bg-indigo-100 text-indigo-900'} text-[10px] font-extrabold shrink-0">${esc(br.groupLabel)}</span>
                                    <span class="text-xs font-extrabold text-slate-900 truncate flex-1">${esc(brTitle)}</span>
                                    ${br.place ? `<span class="text-[10px] font-bold text-slate-500 shrink-0">📍${esc(br.place)}</span>` : ''}
                                  </div>
                                `;
                              }).join('')}
                            </div>
                          </button>
                        </div>
                      `;
                    }
                    const metaHints = [];
                    if (slotSongObj) metaHints.push('🎧 曲');
                    if (isEx) metaHints.push('🤸 発声');
                    if (isPart) metaHints.push('🎵 パート練');
                    const detailPreview = String(s.detail || '').replace(/\s+/g, ' ').trim();
                    return `
                      <div class="relative">
                        <span class="absolute -left-[13px] top-3.5 w-2.5 h-2.5 rounded-full ${dotCls}"></span>
                        <button type="button" data-today-slot-idx="${idx}"
                          class="today-slot-detail-btn w-full text-left px-3 py-2.5 rounded-2xl ${cardCls} transition flex items-center justify-between gap-2">
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              ${isNowSlot ? '<span class="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold">▶ NOW</span>' : ''}
                              <span class="text-xs font-extrabold text-navy-900">${esc(slotRange || '時間未設定')}</span>
                              ${slotDur ? `<span class="text-[10px] font-bold text-slate-500">${esc(slotDur)}</span>` : ''}
                              ${metaHints.length ? `<span class="text-[10px] font-bold text-indigo-600">${esc(metaHints.join('・'))}</span>` : ''}
                            </div>
                            <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(s.title)}</p>
                            ${detailPreview ? `<p class="text-xs text-slate-500 truncate">${esc(detailPreview)}</p>` : ''}
                          </div>
                          <span class="text-sm font-bold text-slate-400 shrink-0">›</span>
                        </button>
                      </div>
                    `;
                  }).join('')}
                </div>
                `;
              })() : `
                <div class="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
                  <p class="text-xs font-bold text-slate-500">今日のタイムテーブルはまだ作成されていません</p>
                  ${canEditPlan() ? `<button type="button" data-jump-tab="createPlan" class="jump-tab-btn px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">📝 今日の練習予定を作る</button>` : ''}
                </div>
              `
            ) : ''}
          </section>

          <!-- 周辺カード（初期折りたたみ：注目ポイント・自分の事務タスク・次の本番・誕生日予告） -->
          ${pinnedMemos.length ? `
            <details data-today-fold="pinned" ${foldState.pinned ? 'open' : ''} class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <summary class="px-3.5 py-2.5 text-xs font-extrabold text-slate-800 cursor-pointer select-none flex items-center justify-between gap-2">
                <span>⭐ 意識したい重点ポイント（${pinnedMemos.length}件）</span>
                <span class="text-[10px] font-bold text-indigo-600">開閉 ▾</span>
              </summary>
              <div class="p-3.5 pt-2 border-t border-slate-100 space-y-2">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                  ${pinnedMemos.map(m => {
                    const songTitle = (db.songs || []).find(s => s.id === m.song_id)?.title || '';
                    return `
                      <div class="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-1">
                        <div class="flex items-center gap-1.5 flex-wrap text-[10px] font-extrabold">
                          <span class="px-1.5 py-0.5 rounded bg-navy-900 text-amber-300">${esc(parseMeasureInfo(m.section).badge)}</span>
                          ${songTitle ? `<span class="text-indigo-900">${esc(songTitle)}</span>` : ''}
                          ${m.target_part && m.target_part !== '全体' ? `<span class="text-violet-700">(${esc(m.target_part)})</span>` : ''}
                        </div>
                        <p class="text-xs font-bold text-slate-800 whitespace-pre-wrap break-words">${esc(m.summary || m.raw_text)}</p>
                      </div>
                    `;
                  }).join('')}
                </div>
                <div class="text-right">
                  <button type="button" data-jump-tab="voices" class="jump-tab-btn text-[10px] font-extrabold text-indigo-600">みんなのつぶやきへ ›</button>
                </div>
              </div>
            </details>
          ` : ''}
        </div>
      </div>

      <!-- 下部折りたたみ周辺情報：高文連準備提案 ／ 自分の事務タスク ／ 次の本番カウントダウン ／ もうすぐ誕生日 -->
      <div class="space-y-2">
        ${(isActualToday && typeof renderKobunrenSeasonalPromptCardHTML === 'function') ? renderKobunrenSeasonalPromptCardHTML() : ''}
        ${myUpcomingTasks.length ? `
          <details data-today-fold="myTasks" ${foldState.myTasks ? 'open' : ''} class="rounded-2xl bg-amber-50 border border-amber-200 shadow-sm overflow-hidden">
            <summary class="px-3.5 py-2.5 text-xs font-extrabold text-amber-950 cursor-pointer select-none flex items-center justify-between gap-2">
              <span class="truncate">📋 あなたの事務タスク（期限1か月以内・${myUpcomingTasks.length}件）</span>
              <span class="text-[10px] font-extrabold text-amber-800 shrink-0">詳細 ▾</span>
            </summary>
            <div class="p-3 pt-2 border-t border-amber-200 space-y-1.5">
              ${myUpcomingTasks.slice(0, 3).map(it => {
                const b = typeof formatUpcomingAdminTaskDueBadge === 'function'
                  ? formatUpcomingAdminTaskDueBadge(it)
                  : { text: it.dueDate || '期限なし', cls: 'bg-amber-100 text-amber-900' };
                return `
                  <button type="button" class="jump-my-admin-tasks-btn w-full text-left px-2.5 py-2 rounded-xl bg-white hover:bg-amber-100 border border-amber-200/80 flex items-center justify-between gap-2 transition">
                    <div class="min-w-0 flex-1">
                      ${it.isSubtask && it.parentTitle ? `<p class="text-[9px] font-bold text-slate-500 truncate">${esc(it.parentTitle)}</p>` : ''}
                      <p class="text-xs font-extrabold text-slate-900 truncate">${esc(it.title)}</p>
                    </div>
                    <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${b.cls}">${esc(b.text)}</span>
                  </button>
                `;
              }).join('')}
              <div class="flex items-center justify-between pt-0.5">
                <span class="text-[10px] font-bold text-amber-800">${myUpcomingTasks.length > 3 ? `＋ 他 ${myUpcomingTasks.length - 3}件` : ''}</span>
                <button type="button" class="jump-my-admin-tasks-btn px-2.5 py-1 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-extrabold">事務タスクを開く ›</button>
              </div>
            </div>
          </details>
        ` : ''}

        ${nextEv ? `
          <details data-today-fold="nextEvent" ${foldState.nextEvent ? 'open' : ''} class="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
            <summary class="px-3.5 py-2.5 text-xs font-extrabold text-slate-800 cursor-pointer select-none flex items-center justify-between gap-2">
              <div class="min-w-0 flex items-center gap-1.5 flex-wrap">
                ${cd ? `<span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${cd.cls}">${esc(cd.text)}</span>` : ''}
                <span class="truncate">🎤 ${esc(nextEv.name)}${nextEvents.length > 1 ? `（同日他${nextEvents.length - 1}件）` : ''}</span>
              </div>
              <span class="text-[10px] font-bold text-indigo-600 shrink-0">曲目 ▾</span>
            </summary>
            <div class="p-3.5 pt-2.5 border-t border-slate-100 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-600 font-bold">
                <span>📅 ${esc(formatJPDate(nextEv.date))}${nextEv.venue ? ` ・ 📍${esc(nextEv.venue)}` : ''}</span>
                <button type="button" data-jump-tab="events" class="jump-tab-btn px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">本番一覧を見る ›</button>
              </div>
              ${nextEvStages.length ? `
                <div class="space-y-1.5">
                  ${nextEvStages.filter(st => st.songs.length > 0).map(st => `
                    <div class="flex items-center gap-1 flex-wrap">
                      <span class="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-900 text-[9px] font-extrabold shrink-0">${esc(st.label)}</span>
                      ${st.songs.map((s, idx) => `
                        <button type="button" data-today-song="${esc(s.id)}"
                          class="today-song-btn px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-[10px] font-extrabold text-slate-800 transition">
                          ${idx + 1}. ${esc(s.title)}
                        </button>
                      `).join('')}
                    </div>
                  `).join('')}
                </div>
              ` : (nextEvSongs.length ? `
                <div class="flex flex-wrap gap-1.5">
                  ${nextEvSongs.map((s, idx) => `
                    <button type="button" data-today-song="${esc(s.id)}"
                      class="today-song-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 text-[10px] font-extrabold text-slate-800 transition">
                      ${idx + 1}. ${esc(s.title)}
                    </button>
                  `).join('')}
                </div>
              ` : '')}
            </div>
          </details>
        ` : ''}

        ${upcomingBirthdays.length ? `
          <details data-today-fold="birthdays" ${foldState.birthdays ? 'open' : ''} class="rounded-2xl bg-pink-50/70 border border-pink-200 overflow-hidden">
            <summary class="px-3.5 py-2 text-[11px] font-extrabold text-pink-900 cursor-pointer select-none flex items-center justify-between gap-2">
              <span>🎈 もうすぐ誕生日のメンバー（${upcomingBirthdays.length}名）</span>
              <span class="text-[10px] text-pink-800">表示 ▾</span>
            </summary>
            <div class="p-3 pt-1 flex items-center gap-1.5 flex-wrap">
              ${upcomingBirthdays.map(u => `
                <span class="px-2 py-0.5 rounded-full bg-white border border-pink-200 text-pink-900 text-[10px] font-extrabold">
                  ${esc(u.md)} ${esc(u.member.nickname || '部員')}${u.member.cohort ? `(${u.member.cohort}期)` : ''}
                </span>
              `).join('')}
            </div>
          </details>
        ` : ''}
      </div>
    </div>
  `;
}

function bindTodayEvents() {
  ensureTodayNowSlotTicker();
  bindPracticeDateSelectorEvents();
  if (typeof bindPlanDayScheduleActions === 'function') bindPlanDayScheduleActions(document);
  if (typeof bindEventDayScheduleActions === 'function') bindEventDayScheduleActions(document);

  document.querySelectorAll('.quick-cal-kind-sel').forEach(sel => sel.addEventListener('change', async () => {
    const id = sel.dataset.quickCalKind || '';
    const nextKind = sel.value || '';
    if (!id || !nextKind || typeof changeCalendarSyncItemKind !== 'function') return;
    sel.disabled = true;
    const ok = await changeCalendarSyncItemKind(id, nextKind);
    if (ok) renderView();
    else sel.disabled = false;
  }));

  document.querySelectorAll('.quick-cal-kind-btn').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.quickCalBtn || '';
    const nextKind = btn.dataset.quickCalTo || '';
    if (!id || !nextKind || typeof changeCalendarSyncItemKind !== 'function') return;
    btn.disabled = true;
    const ok = await changeCalendarSyncItemKind(id, nextKind);
    if (ok) renderView();
    else btn.disabled = false;
  }));

  document.querySelectorAll('[data-today-fold]').forEach(det => det.addEventListener('toggle', () => {
    const k = det.getAttribute('data-today-fold');
    if (!k) return;
    ui.todayFold = (ui.todayFold && typeof ui.todayFold === 'object') ? ui.todayFold : {};
    ui.todayFold[k] = det.open;
  }));

  document.getElementById('today-open-lec-req-btn')?.addEventListener('click', () => {
    if (typeof navigate === 'function') navigate('lecturerRequests');
    else { ui.tab = 'lecturerRequests'; renderView(); }
  });
  document.getElementById('today-jump-lec-approval-btn')?.addEventListener('click', () => {
    window.__ADV_DOC_PREFILL__ = { jumpFromTask: true, subTab: 'lecturer' };
    if (typeof navigate === 'function') navigate('advisorDocs');
    else { ui.tab = 'advisorDocs'; renderView(); }
  });

  document.querySelectorAll('.open-today-diary-btn').forEach(b => b.addEventListener('click', () => {
    const d = b.dataset.openTodayDiary || getSelectedPlanDate();
    if (typeof openDiaryDateTab === 'function') openDiaryDateTab(d);
  }));

  document.querySelectorAll('.today-slot-detail-btn').forEach(b => b.addEventListener('click', () => {
    const idx = Number(b.dataset.todaySlotIdx);
    if (Number.isInteger(idx) && idx >= 0) openTodaySlotDetailModal(idx);
  }));

  document.querySelectorAll('.today-slot-rec-btn').forEach(b => b.addEventListener('click', () => {
    const target = String(b.dataset.slotRecTarget || '').trim();
    const venueId = String(b.dataset.slotRecVenue || '').trim();
    const isPartSlot = b.dataset.slotRecPart === '1';
    const selDate = getSelectedPlanDate();
    ui.recPracticeDate = selDate;
    ui.recAutoSlotResolvedDate = selDate;
    ui.recAutoSlotTarget = '';
    ui.recordTargets = target ? [target] : [];
    if (venueId) ui.recVenueId = venueId;
    ui.recIsDedicatedEventMemo = false;
    if (isPartSlot && (!ui.recDraftScope || ui.recDraftScope === 'auto')) {
      ui.recDraftScope = 'part';
    }
    ui.tab = 'record';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('.today-sub-btn').forEach(b => b.addEventListener('click', () => {
    ui.todaySubTab = b.dataset.todaySub || 'plan';
    renderView();
  }));
  if (typeof bindAutoGrowTextareas === 'function') bindAutoGrowTextareas(document.getElementById('main-root'));

  document.querySelectorAll('.today-song-btn').forEach(b => b.addEventListener('click', () => {
    const sid = b.dataset.todaySong;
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

  document.querySelectorAll('.jump-my-admin-tasks-btn').forEach(b => b.addEventListener('click', () => {
    ui.adminTaskTab = 'mine';
    ui.tab = 'adminTasks';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  document.querySelectorAll('[data-open-kobunren-prompt]').forEach(btn => btn.addEventListener('click', () => {
    if (typeof openAdminTaskTemplateModal === 'function') {
      openAdminTaskTemplateModal({
        templateKey: 'kobunren_chorus',
        baseDate: typeof suggestKobunrenDefaultDateISO === 'function' ? suggestKobunrenDefaultDateISO(getCurrentFiscalYear()) : '',
        autoCreateEventIfEmpty: true,
        redirectToAdminTasks: true
      });
    }
  }));
  document.querySelectorAll('[data-dismiss-kobunren-prompt]').forEach(btn => btn.addEventListener('click', () => {
    ui.hideKobunrenSeasonalPrompt = true;
    renderView();
  }));

  document.querySelectorAll('.today-jump-event-btn').forEach(b => b.addEventListener('click', () => {
    const evId = b.dataset.todayJumpEvent;
    if (evId && typeof openEventDetailTab === 'function') openEventDetailTab(evId);
  }));

  document.getElementById('toggle-other-parts-btn')?.addEventListener('click', () => {
    ui.otherPartsOpen = !ui.otherPartsOpen;
    renderView();
  });

  document.getElementById('today-ex-feedback-btn')?.addEventListener('click', () => {
    const selDate = getSelectedPlanDate();
    ui.recPracticeDate = selDate;
    ui.recAutoSlotResolvedDate = selDate;
    ui.recAutoSlotTarget = '';
    ui.recordTargets = ['__exercise__'];
    ui.tab = 'record';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const planApproveBtns = document.querySelectorAll('.approve-plan-btn');
  planApproveBtns.forEach(b => b.addEventListener('click', () => withButtonLock(planApproveBtns, async () => {
    if (!sb) return;
    const today = getSelectedPlanDate();
    const nextStatus = b.dataset.approvePlan;
    const commentIn = document.getElementById('adv-plan-comment-in');
    const cur = getPlanByDate(today);
    const nextCommentDraft = commentIn ? commentIn.value.trim() : (cur.advisor_comment || '');
    const okPlan = await openConfirmDialog({
      title: nextStatus === 'approved' ? '全体予定を承認・公開' : '修正依頼へ戻す',
      message: nextStatus === 'approved'
        ? `${formatJPDate(today)}の全体予定を承認し、全員へ公開しますか？`
        : `${formatJPDate(today)}の全体予定を「修正依頼」に戻しますか？${!nextCommentDraft ? '\n（※コメントが空欄のままです）' : ''}`,
      confirmLabel: nextStatus === 'approved' ? '✅ 承認して公開' : '↩️ 修正依頼にする',
      cancelLabel: 'キャンセル',
      tone: nextStatus === 'approved' ? 'primary' : 'danger',
      stackButtons: true
    });
    if (!okPlan) return;

    try {
      const nextComment = commentIn ? commentIn.value.trim() : (cur.advisor_comment || '');
      const nowIso = new Date().toISOString();
      if (typeof markLocalWrite === 'function') markLocalWrite();
      let savedPlan = null;
      let rpcFallback = false;
      const { data: rpcData, error: rpcErr } = await sb.rpc('review_daily_plan_atomic', {
        p_date: today,
        p_status: nextStatus,
        p_advisor_comment: nextComment
      });
      if (rpcErr) {
        if (/PGRST202|Could not find the function|does not exist/i.test(`${rpcErr.code || ''} ${rpcErr.message || ''}`)) {
          rpcFallback = true;
        } else {
          showToast(rpcErr.message, 'error');
          return;
        }
      } else if (rpcData && rpcData.ok === false) {
        showToast(rpcData.error || '更新に失敗しました', 'error');
        return;
      } else if (rpcData?.plan) {
        savedPlan = rpcData.plan;
      }
      if (rpcFallback) {
        const { data: latest } = await sb.from('daily_plans').select('*').eq('date', today).maybeSingle();
        const base = latest || cur;
        const mergedRow = {
          ...base,
          date: today,
          status: nextStatus,
          advisor_comment: nextComment,
          updated_at: nowIso
        };
        const res = latest
          ? await sb.from('daily_plans').update({ status: nextStatus, advisor_comment: nextComment, updated_at: nowIso }).eq('date', today).select('date')
          : await sb.from('daily_plans').upsert(mergedRow);
        if (latest) {
          if (res.error) { showToast(res.error.message, 'error'); return; }
          assertAffectedRows(res, 1, '全体予定が見つからないか、更新権限がありません');
        } else if (res.error) {
          showToast(res.error.message, 'error'); return;
        }
        savedPlan = mergedRow;
      }
      db.dailyPlans[today] = savedPlan || { ...cur, date: today, status: nextStatus, advisor_comment: nextComment, updated_at: nowIso };
      if (ui.planDraftsByDate) delete ui.planDraftsByDate[today];
      if (ui.planDraft && ui.planDraft.date === today) ui.planDraft = null;
      try { localStorage.removeItem(`choirlog_draft_plan_${today}`); } catch (_) {}
      renderView();
      showToast(nextStatus === 'approved' ? '✅ 今日の全体予定を承認・公開しました！' : '↩️ 全体予定を修正依頼に戻しました', 'success');
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
    }
  })));

  const exApproveBtns = document.querySelectorAll('.approve-ex-btn');
  exApproveBtns.forEach(b => b.addEventListener('click', () => withButtonLock(exApproveBtns, async () => {
    if (!sb) return;
    const today = getSelectedPlanDate();
    const nextStatus = b.dataset.approveEx;
    const commentIn = document.getElementById('adv-ex-comment-in');
    const cur = getExerciseByDate(today);
    const nextCommentDraft = commentIn ? commentIn.value.trim() : (cur.advisor_comment || '');
    const okEx = await openConfirmDialog({
      title: nextStatus === 'approved' ? '発声メニューを承認・公開' : '修正依頼へ戻す',
      message: nextStatus === 'approved'
        ? `${formatJPDate(today)}の発声・体操メニューを承認し、全員へ公開しますか？`
        : `${formatJPDate(today)}の発声・体操メニューを「修正依頼」に戻しますか？${!nextCommentDraft ? '\n（※コメントが空欄のままです）' : ''}`,
      confirmLabel: nextStatus === 'approved' ? '✅ 承認して公開' : '↩️ 修正依頼にする',
      cancelLabel: 'キャンセル',
      tone: nextStatus === 'approved' ? 'primary' : 'danger',
      stackButtons: true
    });
    if (!okEx) return;

    try {
      const nextComment = commentIn ? commentIn.value.trim() : (cur.advisor_comment || '');
      const nowIso = new Date().toISOString();
      if (typeof markLocalWrite === 'function') markLocalWrite();
      let savedEx = null;
      let rpcFallback = false;
      const { data: rpcData, error: rpcErr } = await sb.rpc('review_exercise_atomic', {
        p_date: today,
        p_status: nextStatus,
        p_advisor_comment: nextComment
      });
      if (rpcErr) {
        if (/PGRST202|Could not find the function|does not exist/i.test(`${rpcErr.code || ''} ${rpcErr.message || ''}`)) {
          rpcFallback = true;
        } else {
          showToast(rpcErr.message, 'error');
          return;
        }
      } else if (rpcData && rpcData.ok === false) {
        showToast(rpcData.error || '更新に失敗しました', 'error');
        return;
      } else if (rpcData?.exercise) {
        savedEx = rpcData.exercise;
      }
      if (rpcFallback) {
        const { data: latest } = await sb.from('exercises').select('*').eq('date', today).maybeSingle();
        const base = latest || cur;
        const mergedRow = {
          ...base,
          date: today,
          status: nextStatus,
          advisor_comment: nextComment,
          updated_at: nowIso
        };
        const res = latest
          ? await sb.from('exercises').update({ status: nextStatus, advisor_comment: nextComment, updated_at: nowIso }).eq('date', today).select('date')
          : await sb.from('exercises').upsert(mergedRow);
        if (latest) {
          if (res.error) { showToast(res.error.message, 'error'); return; }
          assertAffectedRows(res, 1, '発声メニューが見つからないか、更新権限がありません');
        } else if (res.error) {
          showToast(res.error.message, 'error'); return;
        }
        savedEx = mergedRow;
      }
      db.exercises[today] = savedEx || { ...cur, date: today, status: nextStatus, advisor_comment: nextComment, updated_at: nowIso };
      if (ui.exDraftsByDate) delete ui.exDraftsByDate[today];
      if (ui.exDraft && ui.exDraft.date === today) ui.exDraft = null;
      try { localStorage.removeItem(`choirlog_draft_ex_${today}`); } catch (_) {}
      renderView();
      showToast(nextStatus === 'approved' ? '✅ 発声・体操メニューを承認・公開しました！' : '↩️ 発声メニューを修正依頼に戻しました', 'success');
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
    }
  })));
}

// ----------------------------------------------------------------------------
// 3. 画面②：📝 今日の予定を作る（学生指揮者・顧問）
// ----------------------------------------------------------------------------

/**
 * 開始〜終了時刻（6限後 15:35〜17:00 / 7限後 16:35〜18:00 / 土日 09:30〜12:30 等）に合わせて
 * 5分刻みの初期3コマ（体操・発声 → パート練習 → 全体合わせ）を生成する
 */
function buildDefaultTimetableForWindow(startStr, endStr, defaultSongId = '') {
  const sMin = timeToMin(startStr || '15:35') || (15 * 60 + 35);
  const eMin = timeToMin(endStr || '17:00') || (17 * 60);
  const total = Math.max(15, eMin - sMin);

  if (total < 60) {
    return [
      { id: genId('tt'), startTime: clampSelectableTime(sMin), endTime: clampSelectableTime(sMin + total), typeId: 'all', songId: defaultSongId, detail: '全体合わせ・確認' }
    ];
  }

  // 土日（150分以上：例 09:30〜12:30 = 180分）は 発声35分 / パート60分 / 全体85分
  // 平日（6限 15:35〜17:00 / 7限 16:35〜18:00 = 85分）は 発声25分 / パート30分 / 全体30分
  const exDur = total >= 150 ? 35 : Math.max(15, Math.round((total * 0.3) / 5) * 5);
  const partDur = total >= 150 ? 60 : Math.max(20, Math.round((total * 0.35) / 5) * 5);
  const t1 = clampSelectableTime(sMin + exDur);
  const t2 = clampSelectableTime(Math.min(eMin - 10, sMin + exDur + partDur));
  const endClamped = clampSelectableTime(eMin);

  return [
    { id: genId('tt'), startTime: clampSelectableTime(sMin), endTime: t1, typeId: 'exercise', songId: '', detail: 'ブレス・発声基礎' },
    { id: genId('tt'), startTime: t1, endTime: t2, typeId: 'part', songId: defaultSongId, detail: '音取り・課題箇所の確認' },
    { id: genId('tt'), startTime: t2, endTime: endClamped, typeId: 'all', songId: defaultSongId, detail: '全体合わせ・通し' }
  ];
}

function isUntouchedDefaultTimetable(slots) {
  if (!Array.isArray(slots) || slots.length !== 3) return false;
  const defaultDetails = ['ブレス・発声基礎', '音取り・課題箇所の確認', '全体合わせ・通し'];
  const defaultTypes = ['exercise', 'part', 'all'];
  return slots.every((s, idx) => s.typeId === defaultTypes[idx] && (!s.detail || s.detail === defaultDetails[idx]));
}

function fitExistingSlotsToWindow(slots, newStartStr, newEndStr) {
  if (!Array.isArray(slots) || !slots.length) {
    return buildDefaultTimetableForWindow(newStartStr, newEndStr, getActiveSongs()[0]?.id || '');
  }
  if (isUntouchedDefaultTimetable(slots)) {
    const songId = slots.find(s => s.songId)?.songId || getActiveSongs()[0]?.id || '';
    return buildDefaultTimetableForWindow(newStartStr, newEndStr, songId);
  }
  const newStart = timeToMin(newStartStr);
  const newEnd = timeToMin(newEndStr);
  const newTotal = newEnd - newStart;
  if (newTotal <= slots.length * 5) return slots;

  const oldDurs = slots.map(s => Math.max(5, timeToMin(s.endTime) - timeToMin(s.startTime)));
  const oldSum = oldDurs.reduce((a, b) => a + b, 0) || newTotal;
  let cursor = newStart;
  return slots.map((s, idx) => {
    const st = clampSelectableTime(cursor);
    if (idx === slots.length - 1) {
      return { ...s, startTime: st, endTime: clampSelectableTime(newEnd) };
    }
    const remainSlots = slots.length - 1 - idx;
    const maxAllowedEnd = newEnd - remainSlots * 5;
    const scaled = Math.max(5, Math.round(((oldDurs[idx] / oldSum) * newTotal) / 5) * 5);
    cursor = Math.min(maxAllowedEnd, cursor + scaled);
    return { ...s, startTime: st, endTime: clampSelectableTime(cursor) };
  });
}

function ensurePlanDraft() {
  const today = getSelectedPlanDate();
  ui.planDraftsByDate = ui.planDraftsByDate || {};
  const calWin = typeof resolveCalendarPracticeWindow === 'function'
    ? resolveCalendarPracticeWindow(today)
    : { hasPractice: false, hasProject: false, start: '', end: '', projectWindow: null };
  const isProjectOnlyCalDay = Boolean(calWin.hasProject && !calWin.hasPractice);
  if (!ui.planDraft || ui.planDraft.date !== today) {
    if (ui.planDraftsByDate[today]) {
      ui.planDraft = ui.planDraftsByDate[today];
      return ui.planDraft;
    }
    const dp = getPlanByDate(today);
    try {
      const savedRaw = localStorage.getItem(`choirlog_draft_plan_${today}`);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (parsed && parsed.date === today && Array.isArray(parsed.timetable)) {
          const dbUpd = String(dp?.updated_at || '');
          const calTimeDrifted = Boolean(
            calWin.start && calWin.end &&
            (parsed.practice_start !== calWin.start || parsed.practice_end !== calWin.end) &&
            isUntouchedDefaultTimetable(parsed.timetable)
          );
          if (!calTimeDrifted && (!parsed.baseUpdatedAt || !dbUpd || parsed.baseUpdatedAt === dbUpd)) {
            ui.planDraft = { ...parsed, _dirty: true };
            ui.planDraftsByDate[today] = ui.planDraft;
            return ui.planDraft;
          }
        }
      }
    } catch (_) {}
    const defWin = typeof getDefaultPracticeWindow === 'function'
      ? getDefaultPracticeWindow(today)
      : { start: '15:35', end: '17:00' };
    const pStart = dp.practice_start || calWin.start || defWin.start;
    const pEnd = dp.practice_end || calWin.end || defWin.end;
    const defaultSongId = getActiveSongs()[0]?.id || '';
    const explicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(dp);
    const effGoal = (!explicitOff && typeof getEffectivePracticeGoal === 'function')
      ? getEffectivePracticeGoal(today, dp)
      : String(dp.goal || '');
    const hasExistingManualPlan = Boolean(
      (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
      effGoal.trim()
    );
    const shouldInitProjectOnly = isProjectOnlyCalDay && !hasExistingManualPlan;
    const rawTt = (explicitOff || shouldInitProjectOnly)
      ? []
      : (Array.isArray(dp.timetable) && dp.timetable.length
          ? dp.timetable.map(s => ({
              id: s.id || genId('tt'),
              startTime: s.startTime || (s.time ? String(s.time).split(/[〜~\-]/)[0]?.trim() || pStart : pStart),
              endTime: s.endTime || (s.time ? String(s.time).split(/[〜~\-]/)[1]?.trim() || pEnd : pEnd),
              typeId: s.typeId || (/体操|発声/.test(s.title || '') ? 'exercise' : (/パート/.test(s.title || '') ? 'part' : 'all')),
              songId: s.songId || '',
              detail: s.detail || '',
              branches: normalizeSlotBranches(s.branches)
            }))
          : buildDefaultTimetableForWindow(pStart, pEnd, defaultSongId));
    const sameDayEvents = typeof getEventsOnDate === 'function' ? getEventsOnDate(today) : [];
    const defaultEventId = String(dp.event_id || (sameDayEvents[0]?.id || ''));
    ui.planDraft = {
      date: today,
      baseUpdatedAt: String(dp.updated_at || ''),
      _dirty: false,
      isOffMode: Boolean(explicitOff || shouldInitProjectOnly),
      isProjectOnlyDay: Boolean(shouldInitProjectOnly),
      practice_start: pStart,
      practice_end: pEnd,
      goal: effGoal,
      source_note: dp.source_note || '',
      event_id: defaultEventId,
      venue_id: String(dp.venue_id || ''),
      selectedMilestoneId: '',
      timetable: rawTt
    };
  }
  ui.planDraftsByDate[today] = ui.planDraft;
  return ui.planDraft;
}

let _planDraftSaveTimer = null;
function scheduleSavePlanDraft(draft) {
  if (!draft || !draft.date) return;
  draft._dirty = true;
  clearTimeout(_planDraftSaveTimer);
  _planDraftSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(`choirlog_draft_plan_${draft.date}`, JSON.stringify(draft));
    } catch (_) {}
  }, 450);
}

function syncPlanDraftFromDOM() {
  const draft = ensurePlanDraft();
  const stEl = document.getElementById('cp-start');
  const edEl = document.getElementById('cp-end');
  const goalEl = document.getElementById('cp-goal');
  const noteEl = document.getElementById('cp-source');
  const evEl = document.getElementById('cp-event-id');
  const venEl = document.getElementById('cp-venue-id');
  if (stEl) draft.practice_start = stEl.value;
  if (edEl) draft.practice_end = edEl.value;
  if (goalEl) draft.goal = goalEl.value;
  if (noteEl) draft.source_note = noteEl.value;
  if (evEl) draft.event_id = evEl.value;
  if (venEl) draft.venue_id = venEl.value;

  const cards = document.querySelectorAll('.cp-slot-card');
  if (cards.length) {
    draft.timetable = Array.from(cards).map(card => {
      const brCards = card.querySelectorAll('.cp-branch-card');
      if (brCards.length) {
        const branches = Array.from(brCards).map((bc, bIdx) => ({
          id: bc.dataset.branchId || genId('ttb'),
          groupLabel: (bc.querySelector('.cp-br-group')?.value || '').trim() || `グループ${bIdx + 1}`,
          place: (bc.querySelector('.cp-br-place')?.value || '').trim(),
          typeId: bc.querySelector('.cp-br-type')?.value || 'part',
          songId: bc.querySelector('.cp-br-song')?.value || '',
          detail: bc.querySelector('.cp-br-detail')?.value || ''
        }));
        const derivedType = branches.some(b => b.typeId === 'part')
          ? 'part'
          : (branches.some(b => b.typeId === 'exercise') ? 'exercise' : (branches[0]?.typeId || 'all'));
        return {
          id: card.dataset.slotId || genId('tt'),
          startTime: card.querySelector('.cp-slot-start')?.value || '15:35',
          endTime: card.querySelector('.cp-slot-end')?.value || '16:05',
          typeId: derivedType,
          songId: branches[0]?.songId || '',
          detail: '',
          branches
        };
      }
      return {
        id: card.dataset.slotId || genId('tt'),
        startTime: card.querySelector('.cp-slot-start')?.value || '15:20',
        endTime: card.querySelector('.cp-slot-end')?.value || '15:50',
        typeId: card.querySelector('.cp-slot-type')?.value || 'all',
        songId: card.querySelector('.cp-slot-song')?.value || '',
        detail: card.querySelector('.cp-slot-detail')?.value || '',
        branches: []
      };
    });
  }
  return draft;
}

function buildSlotDisplayTitle(typeId, songId) {
  const t = PRACTICE_TYPES.find(x => x.id === typeId) || PRACTICE_TYPES[2];
  if (typeId === 'exercise' || typeId === 'meeting' || !songId) return t.label;
  const song = (db.songs || []).find(s => s.id === songId);
  return song ? `${t.label}（${song.title}）` : t.label;
}

const PLAN_MAX_MIN = 23 * 60 + 59;

function packTimetableSlotsSequentially(slots, practiceStartStr = '15:35', practiceEndStr = '') {
  const list = Array.isArray(slots) ? slots : [];
  if (!list.length) return [];
  const startBase = timeToMin(practiceStartStr) || (15 * 60 + 35);
  const firstStart = timeToMin(list[0]?.startTime);
  let cursor = firstStart > 0 ? firstStart : startBase;
  const maxMin = Math.min(PLAN_MAX_MIN, Math.max(PLAN_MAX_MIN, timeToMin(practiceEndStr) || PLAN_MAX_MIN));
  return list.map(slot => {
    const prevS = timeToMin(slot?.startTime);
    const prevE = timeToMin(slot?.endTime);
    const dur = (prevS > 0 && prevE > prevS) ? Math.max(5, prevE - prevS) : 20;
    const sMin = Math.min(maxMin - 5, cursor);
    const eMin = Math.min(maxMin, Math.max(sMin + 5, sMin + dur));
    cursor = eMin;
    return {
      ...slot,
      startTime: clampSelectableTime(sMin),
      endTime: clampSelectableTime(eMin)
    };
  });
}

function applySlotDurationMinutes(slot, minutes) {
  if (!slot || typeof slot !== 'object') return slot;
  const mins = Math.max(5, Number(minutes) || 20);
  const sMin = timeToMin(slot.startTime) || (15 * 60 + 35);
  const eMin = Math.min(PLAN_MAX_MIN, Math.max(sMin + 5, sMin + mins));
  return {
    ...slot,
    endTime: clampSelectableTime(eMin)
  };
}

function renderCreatePlanTimetableInnerHTML(draft, activeSongs, activeSongIdSet, isOverallTimeInvalid) {
  const isDraftOffMode = Boolean(
    draft.isOffMode ||
    ((!Array.isArray(draft.timetable) || draft.timetable.length === 0) &&
      typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(draft))
  );
  if (isDraftOffMode) {
    return `
      <div class="p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-center space-y-2.5">
        <p class="text-xs font-extrabold text-emerald-950">🌿「練習休み（OFF）」に設定中です</p>
        <p class="text-[11px] text-emerald-800 leading-relaxed">テスト休みや臨時休業日として部員全員に公開できます（お休みの理由メモを書いても確実にOFF日として扱われます）。</p>
        <button type="button" id="cp-resume-practice-btn" class="px-3.5 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
          🕒 練習あり（タイムテーブル作成）に戻す
        </button>
      </div>
    `;
  }

  const activeSongOptionsHtml = activeSongs.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  const buildSongSelectInner = (selectedId, emptyLabel, archivedSong) => {
    let html = `<option value="">${esc(emptyLabel)}</option>`;
    if (archivedSong) html += `<option value="${esc(archivedSong.id)}" selected>（非表示）${esc(archivedSong.title)}</option>`;
    if (selectedId && !archivedSong) {
      html += activeSongs.map(s => `<option value="${esc(s.id)}" ${selectedId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('');
    } else {
      html += activeSongOptionsHtml;
    }
    return html;
  };

  const quickAddDefs = [
    { typeId: 'exercise', label: '＋🤸 体操・発声', mins: 15, cls: 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-900' },
    { typeId: 'part', label: '＋🎵 パート練', mins: 25, cls: 'bg-violet-50 hover:bg-violet-100 border-violet-200 text-violet-900' },
    { typeId: 'all', label: '＋🎼 全体合わせ', mins: 30, cls: 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-900' },
    { typeId: 'run', label: '＋🎙️ 通し・録音', mins: 20, cls: 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-950' },
    { typeId: 'meeting', label: '＋💬 ミーティング', mins: 10, cls: 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700' }
  ];

  return `
    <div class="space-y-2">
      ${draft.timetable.map((slot, idx) => {
        const branches = Array.isArray(slot.branches) ? slot.branches : [];
        const hasBranches = branches.length > 0;
        const showSongSelect = !['exercise', 'meeting'].includes(slot.typeId);
        const slotDur = formatDur(slot.startTime, slot.endTime);
        const isSlotTimeInvalid = timeToMin(slot.endTime) <= timeToMin(slot.startTime);
        const isSlotOutOfWindow = !isSlotTimeInvalid && !isOverallTimeInvalid && (
          timeToMin(slot.startTime) < timeToMin(draft.practice_start) ||
          timeToMin(slot.endTime) > timeToMin(draft.practice_end)
        );
        const archivedSelectedSong = (!hasBranches && showSongSelect && slot.songId && !activeSongIdSet.has(slot.songId))
          ? (db.songs || []).find(s => s.id === slot.songId)
          : null;
        return `
          <div data-slot-id="${esc(slot.id)}" data-slot-idx="${idx}"
            class="cp-slot-card min-w-0 overflow-hidden p-2.5 md:p-3 rounded-2xl ${hasBranches ? 'bg-violet-50/60' : 'bg-indigo-50/40'} border ${isSlotTimeInvalid ? 'border-rose-300' : (isSlotOutOfWindow ? 'border-amber-300' : (hasBranches ? 'border-violet-300' : 'border-indigo-200/90'))} space-y-2">
            <div class="flex items-center justify-between gap-1.5 flex-wrap">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="cp-slot-meta text-[10px] font-extrabold ${isSlotTimeInvalid ? 'text-rose-700' : (isSlotOutOfWindow ? 'text-amber-800' : (hasBranches ? 'text-violet-950' : 'text-indigo-950'))}">
                  #${idx + 1}${slotDur ? `（${esc(slotDur)}）` : '（⚠️ 終了時刻を確認）'}${hasBranches ? ` 🔀${branches.length}分岐` : ''}${isSlotOutOfWindow ? ' ⚠️枠外' : ''}
                </span>
                <div class="inline-flex items-center gap-1">
                  ${[15, 20, 30].map(m => `
                    <button type="button" data-cp-dur-idx="${idx}" data-cp-dur-min="${m}"
                      class="cp-dur-btn px-1.5 py-0.5 rounded-md bg-white hover:bg-indigo-100 border border-slate-200 text-[9px] font-extrabold text-slate-600">
                      ${m}分
                    </button>
                  `).join('')}
                </div>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                ${hasBranches ? `
                  <button type="button" data-cp-br-disable="${idx}" class="cp-br-disable-btn min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-extrabold">単一へ</button>
                ` : `
                  <button type="button" data-cp-br-enable="${idx}" class="cp-br-enable-btn min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold">🔀 分岐</button>
                `}
                <div class="flex items-center gap-1">
                  <button type="button" data-cp-up="${idx}" ${idx === 0 ? 'disabled' : ''} aria-label="上へ移動" class="cp-up-btn min-w-[40px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === 0 ? 'bg-slate-50 border-slate-100 text-slate-500 opacity-60' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                  <button type="button" data-cp-down="${idx}" ${idx === draft.timetable.length - 1 ? 'disabled' : ''} aria-label="下へ移動" class="cp-down-btn min-w-[40px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === draft.timetable.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-500 opacity-60' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                </div>
                ${draft.timetable.length > 1 ? `<button type="button" data-cp-del="${idx}" aria-label="コマを削除" class="cp-del-btn ml-auto min-w-[40px] min-h-[44px] sm:h-9 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">🗑️</button>` : ''}
              </div>
            </div>

            ${hasBranches ? `
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="grid grid-cols-2 gap-1.5 w-full sm:w-auto min-w-0">
                  <input type="time" step="60" value="${esc(slot.startTime || '')}" class="cp-slot-start w-full min-w-0 px-1.5 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-extrabold">
                  <input type="time" step="60" value="${esc(slot.endTime || '')}" class="cp-slot-end w-full min-w-0 px-1.5 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-extrabold">
                </div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <button type="button" data-cp-br-preset="fm" data-cp-slot="${idx}" class="cp-br-preset-btn min-h-[40px] px-2.5 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">⚡ 女声/男声</button>
                  <button type="button" data-cp-br-preset="satb" data-cp-slot="${idx}" class="cp-br-preset-btn min-h-[40px] px-2.5 py-1 rounded-lg bg-white hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">⚡ 4パート</button>
                  <button type="button" data-cp-br-add="${idx}" class="cp-br-add-btn min-h-[40px] px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-extrabold">＋分岐</button>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${branches.map((br, bIdx) => {
                  const brShowSong = !['exercise', 'meeting'].includes(br.typeId);
                  const brArchSong = (brShowSong && br.songId && !activeSongIdSet.has(br.songId))
                    ? (db.songs || []).find(s => s.id === br.songId)
                    : null;
                  return `
                    <div data-branch-id="${esc(br.id)}" data-branch-idx="${bIdx}" class="cp-branch-card p-2.5 rounded-xl bg-white border border-violet-200 space-y-1.5 shadow-sm">
                      <div class="flex items-center justify-between gap-2">
                        <span class="px-1.5 py-0.5 rounded bg-violet-100 text-violet-900 text-[9px] font-extrabold shrink-0">分岐 ${bIdx + 1}</span>
                        <input type="text" class="cp-br-group flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-900"
                          value="${esc(br.groupLabel)}" placeholder="対象（例：女声 / ソプラノ）">
                        ${branches.length > 2 ? `<button type="button" data-cp-br-rm-slot="${idx}" data-cp-br-rm-idx="${bIdx}" aria-label="分岐を削除" class="cp-br-rm-btn min-w-[40px] min-h-[40px] px-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold shrink-0">×</button>` : ''}
                      </div>
                      <input type="text" class="cp-br-place w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]"
                        value="${esc(br.place || '')}" placeholder="📍 場所（例：音楽室 / 視聴覚室・任意）">
                      <div class="grid grid-cols-2 gap-1.5">
                        <select class="cp-br-type ${brShowSong ? '' : 'col-span-2 '}w-full min-w-0 max-w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold">
                          ${PRACTICE_TYPES.map(t => `<option value="${t.id}" ${br.typeId === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
                        </select>
                        <select class="cp-br-song ${brShowSong ? '' : 'hidden '}w-full min-w-0 max-w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold">
                          ${buildSongSelectInner(br.songId, '曲未指定', brArchSong)}
                        </select>
                      </div>
                      <textarea data-autogrow="1" rows="2" class="cp-br-detail w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                        placeholder="内容・重点ポイント（任意）">${esc(br.detail || '')}</textarea>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input type="time" step="60" value="${esc(slot.startTime || '')}" class="cp-slot-start w-full min-w-0 px-1.5 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
                <input type="time" step="60" value="${esc(slot.endTime || '')}" class="cp-slot-end w-full min-w-0 px-1.5 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
                <select class="cp-slot-type ${showSongSelect ? '' : 'col-span-2 '}w-full min-w-0 max-w-full px-2 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
                  ${PRACTICE_TYPES.map(t => `<option value="${t.id}" ${slot.typeId === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
                </select>
                <select class="cp-slot-song ${showSongSelect ? '' : 'hidden '}w-full min-w-0 max-w-full px-2 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
                  ${buildSongSelectInner(slot.songId, '曲を指定しない', archivedSelectedSong)}
                </select>
              </div>
              <textarea data-autogrow="1" rows="2" class="cp-slot-detail w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs"
                placeholder="内容・重点ポイント（例：m.8〜32 子音タイミング確認）">${esc(slot.detail || '')}</textarea>
            `}
          </div>
        `;
      }).join('')}
    </div>

    <div class="pt-1 flex flex-wrap items-center gap-1.5">
      ${quickAddDefs.map(q => `
        <button type="button" data-cp-quick-add-type="${q.typeId}" data-cp-quick-add-min="${q.mins}"
          class="cp-quick-add-btn px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold transition ${q.cls}">
          ${esc(q.label)}
        </button>
      `).join('')}
    </div>
  `;
}

function renderCreatePlanMsPanelInnerHTML(draft, activeSongs) {
  const openTasks = (db.tasks || []).filter(t => t.status === 'open' && (t.review_status || 'approved') === 'approved');
  const openTasksByMs = new Map();
  openTasks.forEach(t => {
    if (!t.milestone_id) return;
    if (!openTasksByMs.has(t.milestone_id)) openTasksByMs.set(t.milestone_id, []);
    openTasksByMs.get(t.milestone_id).push(t);
  });
  const activeMilestones = [];
  const childIdsByParentMs = new Map();
  const msParentTitleById = new Map();
  const msTitleById = new Map((db.milestones || []).map(x => [x.id, x.title || '']));
  const songTitleById = new Map((db.songs || []).map(s => [s.id, s.title || '']));

  activeSongs.forEach(sg => {
    const hier = typeof buildSongMilestoneHierarchy === 'function'
      ? buildSongMilestoneHierarchy(db.milestones || [], sg.id)
      : { parents: (db.milestones || []).filter(m => m.song_id === sg.id && m.status === 'active'), childrenByParent: new Map() };
    hier.parents.forEach(p => {
      const activeKids = (hier.childrenByParent.get(p.id) || []).filter(c => c.status === 'active');
      childIdsByParentMs.set(p.id, activeKids.map(c => c.id));
      if (p.status === 'active') activeMilestones.push(p);
      activeKids.forEach(c => {
        msParentTitleById.set(c.id, p.title);
        activeMilestones.push(c);
      });
    });
  });

  const filterSongId = String(draft.msFilterSongId || '');
  const filteredMilestones = filterSongId
    ? activeMilestones.filter(ms => ms.song_id === filterSongId)
    : activeMilestones;

  const getCombinedOpenTasksForMs = msObj => {
    if (!msObj) return [];
    const direct = openTasksByMs.get(msObj.id) || [];
    const kidIds = childIdsByParentMs.get(msObj.id) || [];
    const kidTasks = kidIds.flatMap(cid => (openTasksByMs.get(cid) || []).map(t => ({ ...t, _subMsTitle: msTitleById.get(cid) || '' })));
    return [...direct, ...kidTasks].sort((a, b) => (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999));
  };

  const selectedMs = activeMilestones.find(ms => ms.id === draft.selectedMilestoneId) || null;
  const selectedMsTasks = getCombinedOpenTasksForMs(selectedMs);
  const selectedSongUnlinkedTasks = selectedMs
    ? openTasks.filter(t => t.song_id === selectedMs.song_id && !t.milestone_id).sort((a, b) => (a.measure_sort ?? 9999) - (b.measure_sort ?? 9999))
    : [];

  const activeIssues = (db.memos || [])
    .filter(m => isMemoQuotableToSharedPlan(m) && m.kind !== 'exercise' && m.status !== 'cleared')
    .slice(0, 6);

  return `
    <div class="space-y-2.5 pt-2">
      ${activeSongs.length > 1 && activeMilestones.length > 0 ? `
        <div class="flex items-center gap-1 flex-wrap">
          <button type="button" data-cp-ms-song=""
            class="cp-ms-song-btn px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${!filterSongId ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white border-emerald-200 text-slate-700 hover:bg-emerald-50'}">
            全曲(${activeMilestones.length})
          </button>
          ${activeSongs.map(sg => {
            const cnt = activeMilestones.filter(ms => ms.song_id === sg.id).length;
            if (!cnt) return '';
            const active = filterSongId === sg.id;
            return `
              <button type="button" data-cp-ms-song="${esc(sg.id)}"
                class="cp-ms-song-btn max-w-[160px] px-2 py-0.5 rounded-lg border text-[10px] font-extrabold truncate ${active ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white border-emerald-200 text-slate-700 hover:bg-emerald-50'}">
                ${esc(sg.title)}(${cnt})
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      ${filteredMilestones.length ? `
        <div class="flex flex-wrap gap-1.5">
          ${filteredMilestones.map(ms => {
            const st = songTitleById.get(ms.song_id) || '';
            const isSel = selectedMs?.id === ms.id;
            const isSubMs = msParentTitleById.has(ms.id);
            const msOpenCount = getCombinedOpenTasksForMs(ms).length;
            return `
              <button type="button" data-cp-ms-id="${esc(ms.id)}"
                class="cp-ms-btn px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold text-left transition max-w-full flex items-center gap-1.5 ${isSel ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm' : (isSubMs ? 'bg-indigo-50/70 hover:bg-indigo-100 border-indigo-200 text-slate-800' : 'bg-white hover:bg-emerald-100 border-emerald-200 text-slate-800')}">
                <span class="truncate">${isSubMs ? '↳ ' : '🚩 '}${esc(!filterSongId && st ? `${st}：` : '')}${esc(ms.title)}</span>
                ${ms.due_date ? `<span class="shrink-0 opacity-80">(${esc(ms.due_date.slice(5))})</span>` : ''}
                ${msOpenCount ? `<span class="shrink-0 px-1.5 rounded-full text-[9px] ${isSel ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800'}">課題${msOpenCount}</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      ` : '<p class="text-[10px] text-slate-500">未完了のマイルストーンがありません（「🎼 曲」または「✅ 課題」で登録できます）</p>'}

      ${selectedMs ? `
        <div class="p-2.5 rounded-xl bg-white border border-emerald-200 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[10px] font-extrabold text-slate-800">
              📌 「${esc(selectedMs.title)}」の未達成課題
            </p>
            <span class="text-[10px] font-bold text-indigo-700">${selectedMsTasks.length}件</span>
          </div>
          ${selectedMsTasks.length ? `
            <div class="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
              ${selectedMsTasks.map(t => {
                const subLabel = `${t.measure ? `${t.measure} ` : ''}${t.title}`;
                return `
                  <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2">
                    <div class="min-w-0 flex-1">
                      <p class="text-[11px] font-bold text-slate-800 break-words">
                        ${t._subMsTitle ? `<span class="inline-block px-1.5 py-0.5 mr-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">↳ ${esc(t._subMsTitle)}</span>` : ''}${t.measure ? `<span class="inline-block px-1.5 py-0.5 mr-1 rounded bg-indigo-100 text-indigo-800 text-[9px] font-extrabold">${esc(t.measure)}</span>` : ''}${esc(t.title)}
                      </p>
                    </div>
                    <div class="flex items-center justify-end gap-1.5 shrink-0">
                      <button type="button" data-cp-task-goal="${esc(subLabel)}" class="cp-task-goal-btn px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold">＋ゴール</button>
                      <button type="button" data-cp-task-slot="${esc(subLabel)}" data-cp-task-song="${esc(selectedMs.song_id || '')}" class="cp-task-slot-btn px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">＋コマ</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-[10px] text-slate-500">このマイルストーンに紐づく未達成の課題はありません</p>'}

          ${selectedSongUnlinkedTasks.length ? `
            <details class="pt-1 border-t border-slate-100">
              <summary class="text-[10px] font-bold text-slate-500 cursor-pointer">同じ曲（${esc(songTitleById.get(selectedMs.song_id) || '')}）の未分類課題（${selectedSongUnlinkedTasks.length}件）</summary>
              <div class="mt-1.5 space-y-1 max-h-36 overflow-y-auto">
                ${selectedSongUnlinkedTasks.map(t => {
                  const subLabel = `${t.measure ? `${t.measure} ` : ''}${t.title}`;
                  return `
                    <div class="p-1.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2">
                      <span class="text-[10px] font-bold text-slate-700 break-words min-w-0 flex-1">${t.measure ? `[${esc(t.measure)}] ` : ''}${esc(t.title)}</span>
                      <div class="flex items-center justify-end gap-1.5 shrink-0">
                        <button type="button" data-cp-task-goal="${esc(subLabel)}" class="cp-task-goal-btn px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">＋ゴール</button>
                        <button type="button" data-cp-task-slot="${esc(subLabel)}" data-cp-task-song="${esc(selectedMs.song_id || '')}" class="cp-task-slot-btn px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">＋コマ</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </details>
          ` : ''}
        </div>
      ` : ''}

      ${activeIssues.length ? `
        <details class="p-2 rounded-xl bg-amber-50/50 border border-amber-200">
          <summary class="text-[10px] font-extrabold text-amber-950 cursor-pointer">💡 未解決のつぶやき課題から直接引用（${activeIssues.length}件）</summary>
          <div class="flex flex-wrap gap-1 mt-1.5">
            ${activeIssues.map(m => {
              const st = songTitleById.get(m.song_id) || '';
              const label = `${st ? `${st} ` : ''}${parseMeasureInfo(m.section).badge} ${String(m.summary || m.raw_text).slice(0, 22)}`;
              return `<button type="button" data-cp-issue="${esc(`${st ? `${st} ` : ''}${parseMeasureInfo(m.section).badge}：${m.summary || m.raw_text}`)}" class="cp-issue-chip px-2 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-200 text-[10px] font-bold text-slate-800 text-left truncate max-w-full">＋ ${esc(label)}</button>`;
            }).join('')}
          </div>
        </details>
      ` : ''}
    </div>
  `;
}

function updateCreatePlanSlotMetaDOM(card, slot, idx, draft) {
  if (!card || !slot) return;
  const hasBranches = Array.isArray(slot.branches) && slot.branches.length > 0;
  const slotDur = formatDur(slot.startTime, slot.endTime);
  const isOverallInvalid = timeToMin(draft.practice_end) <= timeToMin(draft.practice_start);
  const isSlotTimeInvalid = timeToMin(slot.endTime) <= timeToMin(slot.startTime);
  const isSlotOutOfWindow = !isSlotTimeInvalid && !isOverallInvalid && (
    timeToMin(slot.startTime) < timeToMin(draft.practice_start) ||
    timeToMin(slot.endTime) > timeToMin(draft.practice_end)
  );
  const metaEl = card.querySelector('.cp-slot-meta');
  if (metaEl) {
    metaEl.textContent = `#${idx + 1}${slotDur ? `（${slotDur}）` : '（⚠️ 終了時刻を確認）'}${hasBranches ? ` 🔀${slot.branches.length}分岐` : ''}${isSlotOutOfWindow ? ' ⚠️枠外' : ''}`;
    metaEl.classList.remove('text-rose-700', 'text-amber-800', 'text-violet-950', 'text-indigo-950');
    metaEl.classList.add(isSlotTimeInvalid ? 'text-rose-700' : (isSlotOutOfWindow ? 'text-amber-800' : (hasBranches ? 'text-violet-950' : 'text-indigo-950')));
  }
  card.classList.remove('border-rose-300', 'border-amber-300', 'border-violet-300', 'border-indigo-200/90');
  card.classList.add(isSlotTimeInvalid ? 'border-rose-300' : (isSlotOutOfWindow ? 'border-amber-300' : (hasBranches ? 'border-violet-300' : 'border-indigo-200/90')));
}

function updateCreatePlanOverallTimeDOM(draft) {
  const totalDur = formatDur(draft.practice_start, draft.practice_end);
  const isInvalid = timeToMin(draft.practice_end) <= timeToMin(draft.practice_start);
  const box = document.getElementById('cp-time-box');
  if (box) {
    box.classList.toggle('border-rose-300', !draft.isOffMode && isInvalid);
    box.classList.toggle('border-slate-200', draft.isOffMode || !isInvalid);
  }
  const badge = document.getElementById('cp-total-dur-badge');
  if (badge && !draft.isOffMode) {
    if (totalDur) {
      badge.textContent = `合計 ${totalDur}`;
      badge.className = 'px-2 py-0.5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold';
    } else {
      badge.textContent = '⚠️ 終了は開始より後にしてください';
      badge.className = 'px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 text-[10px] font-extrabold';
    }
  }
  document.querySelectorAll('.cp-preset-btn').forEach(b => {
    const active = !draft.isOffMode && draft.practice_start === b.dataset.cpPresetS && draft.practice_end === b.dataset.cpPresetE;
    b.className = `cp-preset-btn px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold transition ${active ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}`;
  });
  document.querySelectorAll('.cp-slot-card').forEach((card, idx) => {
    const slot = draft.timetable[idx];
    if (slot) updateCreatePlanSlotMetaDOM(card, slot, idx, draft);
  });
  const hasOutOfWindow = !draft.isOffMode && !isInvalid && Array.isArray(draft.timetable) && draft.timetable.some(sl =>
    sl && timeToMin(sl.endTime) > timeToMin(sl.startTime) && (
      timeToMin(sl.startTime) < timeToMin(draft.practice_start) ||
      timeToMin(sl.endTime) > timeToMin(draft.practice_end)
    )
  );
  const fitBtn = document.getElementById('cp-fit-slots-btn');
  if (fitBtn) {
    fitBtn.classList.toggle('bg-amber-400', hasOutOfWindow);
    fitBtn.classList.toggle('border-amber-500', hasOutOfWindow);
    fitBtn.classList.toggle('text-navy-950', hasOutOfWindow);
    fitBtn.classList.toggle('bg-indigo-50', !hasOutOfWindow);
    fitBtn.classList.toggle('border-indigo-200', !hasOutOfWindow);
    fitBtn.classList.toggle('text-indigo-800', !hasOutOfWindow);
  }
  const calWin = typeof resolveCalendarPracticeWindow === 'function'
    ? resolveCalendarPracticeWindow(draft.date || getSelectedPlanDate())
    : { start: '', end: '' };
  const calBar = document.getElementById('cp-cal-sync-bar');
  if (calBar && calWin.start && calWin.end) {
    const matched = !draft.isOffMode && draft.practice_start === calWin.start && draft.practice_end === calWin.end;
    calBar.className = `px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold flex items-center justify-between gap-2 flex-wrap ${matched ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-950'}`;
    calBar.innerHTML = matched
      ? `<span>📅 Googleカレンダー（${esc(calWin.start)}〜${esc(calWin.end)}）と連動中</span>`
      : `<span>⚠️ Googleカレンダーは ${esc(calWin.start)}〜${esc(calWin.end)} です</span><button type="button" id="cp-sync-cal-time-btn" class="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold shrink-0">📅 カレンダー時刻に合わせる</button>`;
  }
}

function renderCreatePlanView() {
  const today = getSelectedPlanDate();
  const isActualToday = today === getTodayISO();
  const dateWord = isActualToday ? '今日' : formatJPDate(today);
  const dp = getPlanByDate(today);
  const draft = ensurePlanDraft();
  const activeSongs = typeof sortSongsBySuite === 'function' ? sortSongsBySuite(getActiveSongs()) : getActiveSongs();
  const activeSongIdSet = new Set(activeSongs.map(s => s.id));
  const totalDur = formatDur(draft.practice_start, draft.practice_end);
  const isOverallTimeInvalid = timeToMin(draft.practice_end) <= timeToMin(draft.practice_start);

  const cpFold = (ui.cpFold && typeof ui.cpFold === 'object') ? ui.cpFold : {};
  const activeMsCount = (db.milestones || []).filter(m => m.status === 'active' && activeSongIdSet.has(m.song_id)).length;
  const absenceCount = typeof getAbsencesByDate === 'function' ? getAbsencesByDate(today).length : 0;
  const absenceCardHtml = typeof renderDateAbsenceSummaryCard === 'function'
    ? renderDateAbsenceSummaryCard(today, `🗓️ ${dateWord}の欠席・遅刻`, false)
    : '';

  const isDraftOffMode = Boolean(
    draft.isOffMode ||
    ((!Array.isArray(draft.timetable) || draft.timetable.length === 0) &&
      typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(draft))
  );
  const isTodayRegOff = typeof isRegularOffDay === 'function' && isRegularOffDay(today);
  const todayDayJP = typeof getWeekdayJP === 'function' ? getWeekdayJP(today) : '';

  const hasDs = typeof hasPlanDaySchedule === 'function' && hasPlanDaySchedule(dp);
  const extDraftInfo = typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(today, { ...dp, venue_id: draft.venue_id || dp.venue_id, goal: draft.goal || dp.goal })
    : { isExternal: false };
  const extraSetBadges = [
    draft.event_id ? '🎤本番連動' : '',
    draft.venue_id ? '📍会場設定' : '',
    hasDs ? '🗓️当日進行済' : (extDraftInfo.isExternal ? '🏛️外部会場' : '')
  ].filter(Boolean);

  const calWin = typeof resolveCalendarPracticeWindow === 'function'
    ? resolveCalendarPracticeWindow(today)
    : { hasPractice: false, hasProject: false, start: '', end: '', projectWindow: null };
  const isCalWindowMatched = Boolean(calWin.start && calWin.end && !isDraftOffMode && draft.practice_start === calWin.start && draft.practice_end === calWin.end);
  const showProjectOnlyBanner = Boolean(draft.isProjectOnlyDay && isDraftOffMode);
  const hasOutOfWinInitial = !isDraftOffMode && !isOverallTimeInvalid && Array.isArray(draft.timetable) && draft.timetable.some(sl =>
    sl && timeToMin(sl.endTime) > timeToMin(sl.startTime) && (
      timeToMin(sl.startTime) < timeToMin(draft.practice_start) ||
      timeToMin(sl.endTime) > timeToMin(draft.practice_end)
    )
  );
  const showNextExercise = typeof canEditExercise === 'function' && canEditExercise();
  const showNextPart = typeof canEditPartPlan === 'function' && canEditPartPlan();

  return `
    <div class="space-y-3 animate-fade">
      ${renderPracticeDateSelectorHTML(today, { accent: 'indigo', showPlanDot: true, modeLabel: '予定作成の対象日' })}
      ${showProjectOnlyBanner ? `
        <section class="p-3.5 rounded-3xl bg-pink-50 border border-pink-300 space-y-2 shadow-sm">
          <p class="text-xs sm:text-sm font-extrabold text-pink-950">🎉 この日は企画予定の日です（通常練習なし）</p>
          <p class="text-[11px] font-bold text-pink-900 leading-relaxed">
            移動経路・集合時刻・持ち物・当日の行程は「企画の当日予定」で管理します（練習予定側への二重入力は不要です）。
          </p>
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" data-plan-open-day-builder="${esc(today)}"
              class="plan-open-day-builder-btn min-h-[40px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
              ${hasDs ? '✏️ 企画の当日予定・経路を編集' : '🗓️ 企画の当日予定・経路をつくる'}
            </button>
            <button type="button" id="cp-add-practice-on-project-btn"
              class="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-pink-100 border border-pink-300 text-pink-950 text-xs font-extrabold">
              ＋ この日に練習予定も追加する
            </button>
          </div>
        </section>
      ` : ''}
      <form id="cplan-form" class="space-y-3 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-4 items-start">
        <!-- 左カラム：基本時間・今日のゴール ＋ 補助設定（折りたたみ） -->
        <div class="lg:col-span-5 min-w-0 space-y-3">
          <section class="min-w-0 overflow-hidden bg-white rounded-3xl border border-slate-200 p-4 space-y-3 shadow-sm">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-1.5">
                <h2 class="text-sm font-extrabold text-slate-900">📝 ${esc(dateWord)}の練習予定</h2>
                ${statusBadge(dp.status)}
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                <button type="button" id="cp-copy-prev-btn" class="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">📋 前回コピー</button>
                <button type="button" id="cp-reset-btn" class="ml-auto min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 text-[11px] font-extrabold">↺ 戻す</button>
              </div>
            </div>

            ${isTodayRegOff ? `
              <div class="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-950 leading-relaxed">
                🌿 本日（${esc(todayDayJP)}曜）は定休日です。例外練習を公開すると全員のホームに反映されます。
              </div>
            ` : ''}

            ${dp.advisor_comment ? `
              <div class="p-2.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs font-bold text-amber-950 whitespace-pre-wrap break-words">
                🏫 顧問コメント：${esc(dp.advisor_comment)}
              </div>
            ` : ''}

            <!-- 全体練習時間 ＆ ワンタッププリセット -->
            <div id="cp-time-box" class="p-3 rounded-2xl bg-slate-50 border ${(!isDraftOffMode && isOverallTimeInvalid) ? 'border-rose-300' : 'border-slate-200'} space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-extrabold text-slate-700">🕒 練習時間</span>
                <span id="cp-total-dur-badge" class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${isDraftOffMode ? 'bg-emerald-600 text-white' : (totalDur ? 'bg-navy-900 text-white' : 'bg-rose-100 text-rose-800')}">
                  ${isDraftOffMode ? '🌿 練習休み（OFF）' : (totalDur ? `合計 ${esc(totalDur)}` : '⚠️ 終了は開始より後にしてください')}
                </span>
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${PRACTICE_TIME_PRESETS.map(pr => {
                  const activePreset = !isDraftOffMode && draft.practice_start === pr.start && draft.practice_end === pr.end;
                  return `
                    <button type="button" data-cp-preset-s="${pr.start}" data-cp-preset-e="${pr.end}"
                      class="cp-preset-btn px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold transition ${activePreset ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}">
                      ${esc(pr.label)}
                    </button>
                  `;
                }).join('')}
                <button type="button" id="cp-off-preset-btn"
                  class="px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold transition ${isDraftOffMode ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'}">
                  🌿 休み（OFF）
                </button>
              </div>
              ${!isDraftOffMode ? `
                <div class="grid grid-cols-2 gap-2">
                  <div class="min-w-0">
                    <label class="block text-[10px] font-bold text-slate-500 mb-0.5">開始</label>
                    <input id="cp-start" type="time" step="60" value="${esc(draft.practice_start || '')}" class="w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
                  </div>
                  <div class="min-w-0">
                    <label class="block text-[10px] font-bold text-slate-500 mb-0.5">終了</label>
                    <input id="cp-end" type="time" step="60" value="${esc(draft.practice_end || '')}" class="w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
                  </div>
                </div>
              ` : ''}
              ${(calWin.start && calWin.end) ? `
                <div id="cp-cal-sync-bar" class="px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold flex items-center justify-between gap-2 flex-wrap ${isCalWindowMatched ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-950'}">
                  ${isCalWindowMatched
                    ? `<span>📅 Googleカレンダー（${esc(calWin.start)}〜${esc(calWin.end)}）と連動中</span>`
                    : `<span>⚠️ Googleカレンダーは ${esc(calWin.start)}〜${esc(calWin.end)} です</span><button type="button" id="cp-sync-cal-time-btn" class="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy-950 text-[10px] font-extrabold shrink-0">📅 カレンダー時刻に合わせる</button>`}
                </div>
              ` : ''}
            </div>

            <!-- 今日のゴール・逆算メモ -->
            <div class="space-y-2">
              <div>
                <label for="cp-goal" class="block text-[11px] font-extrabold text-slate-700 mb-1">
                  ${isDraftOffMode ? '🌿 お休みの理由・連絡メモ（任意）' : '🎯 今日の練習ゴール'}
                </label>
                <textarea id="cp-goal" data-autogrow="1" rows="3" placeholder="${isDraftOffMode ? '例：定期テスト1週間前のため練習休み' : '例：Salve Regina m.8〜32のブレス統一と縦のズレ解消'}"
                  class="w-full p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold leading-relaxed">${esc(draft.goal)}</textarea>
              </div>
              <textarea id="cp-source" data-autogrow="1" rows="2" placeholder="${isDraftOffMode ? '📌 補足（任意：次回持ち物・自主練連絡など）' : '📌 逆算メモ・補足（任意）'}"
                class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(draft.source_note)}</textarea>
            </div>

            <!-- 折りたたみ①：本番・会場・外部進行 -->
            <details data-cp-fold="extra" ${(cpFold.extra || extDraftInfo.isExternal) ? 'open' : ''} class="min-w-0 overflow-hidden rounded-2xl bg-slate-50 border border-slate-200 p-2.5">
              <summary class="text-[11px] font-extrabold text-slate-700 cursor-pointer select-none flex items-center justify-between gap-2">
                <span>⚙️ 本番・会場・外部進行</span>
                <span class="text-[10px] font-bold text-indigo-700">${extraSetBadges.length ? esc(extraSetBadges.join(' / ')) : '任意 ▾'}</span>
              </summary>
              <div class="pt-2.5 space-y-2">
                ${typeof buildEventSelectOptionsHTML === 'function' ? `
                  <div>
                    <label for="cp-event-id" class="block text-[10px] font-extrabold text-slate-600 mb-1">🎤 紐付ける本番日程（練習日誌と自動連動）</label>
                    <select id="cp-event-id" class="w-full min-w-0 max-w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                      ${buildEventSelectOptionsHTML(draft.event_id || '', '紐付けなし（通常の練習）')}
                    </select>
                  </div>
                ` : ''}
                ${typeof buildVenueSelectOptionsHTML === 'function' && getVenuesList('practice').length ? `
                  <div>
                    <label for="cp-venue-id" class="block text-[10px] font-extrabold text-slate-600 mb-1">📍 練習会場（会場DBの地図/設備へ連動）</label>
                    <select id="cp-venue-id" class="w-full min-w-0 max-w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                      ${buildVenueSelectOptionsHTML(draft.venue_id || '', '通常の活動場所（未指定）', 'practice')}
                    </select>
                  </div>
                ` : ''}
                ${!isDraftOffMode ? `
                  <div class="p-2 rounded-xl ${extDraftInfo.isExternal ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'} border flex items-center justify-between gap-2 flex-wrap">
                    <span class="text-[10px] font-extrabold ${extDraftInfo.isExternal ? 'text-amber-950' : 'text-slate-700'}">
                      🗓️ 外部練習・企画の当日進行${hasDs ? '（作成済）' : ''}
                    </span>
                    <button type="button" data-plan-open-day-builder="${esc(today)}"
                      class="plan-open-day-builder-btn px-2.5 py-1 rounded-xl ${hasDs ? 'bg-emerald-700 hover:bg-emerald-800 text-white' : 'bg-amber-400 hover:bg-amber-300 text-navy-950'} text-[10px] font-extrabold shadow-sm">
                      ${hasDs ? '✏️ 編集' : '🗓️ 作成'}
                    </button>
                  </div>
                ` : ''}
              </div>
            </details>

            <!-- 折りたたみ②：マイルストーン・課題から引用 -->
            ${!isDraftOffMode ? `
              <details data-cp-fold="ms" ${(cpFold.ms || draft.selectedMilestoneId) ? 'open' : ''} class="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-2.5">
                <summary class="text-[11px] font-extrabold text-emerald-950 cursor-pointer select-none flex items-center justify-between gap-2">
                  <span>🚩 マイルストーン・課題から引用</span>
                  <span class="text-[10px] font-bold text-emerald-700">${activeMsCount}件 ▾</span>
                </summary>
                <div id="cp-ms-panel-body">
                  ${renderCreatePlanMsPanelInnerHTML(draft, activeSongs)}
                </div>
              </details>
            ` : ''}

            <!-- 折りたたみ③：当日の欠席・遅刻サマリー -->
            ${absenceCardHtml ? `
              <details data-cp-fold="absence" ${cpFold.absence ? 'open' : ''} class="rounded-2xl bg-white border border-slate-200 p-2.5">
                <summary class="text-[11px] font-extrabold text-slate-700 cursor-pointer select-none flex items-center justify-between gap-2">
                  <span>🗓️ ${esc(dateWord)}の欠席・遅刻</span>
                  <span class="text-[10px] font-extrabold ${absenceCount > 0 ? 'text-rose-600' : 'text-slate-400'}">${absenceCount}名 ▾</span>
                </summary>
                <div class="pt-2">${absenceCardHtml}</div>
              </details>
            ` : ''}
          </section>
        </div>

        <!-- 右カラム：タイムテーブル編集 ＆ 保存アクション -->
        <section class="lg:col-span-7 min-w-0 overflow-hidden bg-white rounded-3xl border border-slate-200 p-4 space-y-3 shadow-sm">
          <div class="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-100">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span id="cp-slot-count" class="text-xs font-extrabold text-slate-900">⏱️ タイムテーブル（${draft.timetable.length}コマ）</span>
              ${!isDraftOffMode ? `
                <button type="button" id="cp-pack-slots-btn" class="${draft.timetable.length > 1 ? '' : 'hidden '}px-2 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">🔗 隙間なく詰める</button>
                <button type="button" id="cp-fit-slots-btn" class="${draft.timetable.length ? '' : 'hidden '}px-2 py-1 rounded-xl border text-[10px] font-extrabold ${hasOutOfWinInitial ? 'bg-amber-400 border-amber-500 text-navy-950' : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-800'}">⏱️ 枠に自動配分</button>
              ` : ''}
            </div>
            <div class="hidden sm:flex items-center gap-1.5 shrink-0">
              <button type="submit" data-cpmode="draft" class="cp-sub-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold transition">💾 下書き保存</button>
              <button type="submit" data-cpmode="${canPublishDirectly() ? 'approved' : 'pending'}" class="cp-sub-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm transition">
                ${canPublishDirectly() ? '✅ 承認・公開する' : '📨 顧問へ申請する'}
              </button>
            </div>
          </div>

          <div id="cp-timetable-wrap" class="space-y-2.5">
            ${renderCreatePlanTimetableInnerHTML(draft, activeSongs, activeSongIdSet, isOverallTimeInvalid)}
          </div>

          <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
            <button type="submit" data-cpmode="draft" class="cp-sub-btn py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition">💾 下書き保存</button>
            <button type="submit" data-cpmode="${canPublishDirectly() ? 'approved' : 'pending'}" class="cp-sub-btn py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition">
              ${canPublishDirectly() ? '✅ 承認・公開する' : '📨 顧問へ申請する'}
            </button>
          </div>
          ${(showNextExercise || showNextPart) ? `
            <div class="pt-2 border-t border-slate-100 flex items-center gap-2 flex-wrap">
              <span class="text-[10px] font-bold text-slate-500">続けて作成：</span>
              ${showNextExercise ? '<button type="button" data-cp-next-tab="createExercise" class="cp-next-tab-btn px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[11px] font-extrabold">🤸 この日の発声を作る ›</button>' : ''}
              ${showNextPart ? '<button type="button" data-cp-next-tab="createPart" class="cp-next-tab-btn px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold">🎵 パート練を作る ›</button>' : ''}
            </div>
          ` : ''}
        </section>
      </form>
    </div>
  `;
}

function bindCreatePlanEvents() {
  bindPracticeDateSelectorEvents();

  const getActiveSongsSorted = () => (typeof sortSongsBySuite === 'function' ? sortSongsBySuite(getActiveSongs()) : getActiveSongs());

  const rerenderTimetableOnly = () => {
    const wrap = document.getElementById('cp-timetable-wrap');
    if (!wrap) { renderView(); return; }
    const draft = ensurePlanDraft();
    const activeSongs = getActiveSongsSorted();
    const activeSongIdSet = new Set(activeSongs.map(s => s.id));
    const isOverallInvalid = timeToMin(draft.practice_end) <= timeToMin(draft.practice_start);
    wrap.innerHTML = renderCreatePlanTimetableInnerHTML(draft, activeSongs, activeSongIdSet, isOverallInvalid);
    if (typeof bindAutoGrowTextareas === 'function') bindAutoGrowTextareas(wrap);
    const cntEl = document.getElementById('cp-slot-count');
    if (cntEl) cntEl.textContent = `⏱️ タイムテーブル（${draft.timetable.length}コマ）`;
    document.getElementById('cp-pack-slots-btn')?.classList.toggle('hidden', draft.timetable.length < 2);
    document.getElementById('cp-fit-slots-btn')?.classList.toggle('hidden', draft.timetable.length < 1);
  };

  const rerenderMsPanelOnly = () => {
    const body = document.getElementById('cp-ms-panel-body');
    if (!body) { renderView(); return; }
    const draft = ensurePlanDraft();
    body.innerHTML = renderCreatePlanMsPanelInnerHTML(draft, getActiveSongsSorted());
  };

  document.querySelectorAll('details[data-cp-fold]').forEach(det => {
    det.addEventListener('toggle', () => {
      ui.cpFold = ui.cpFold || {};
      ui.cpFold[det.dataset.cpFold] = det.open;
    });
  });

  document.getElementById('cp-reset-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
    const draft = ensurePlanDraft();
    const hasData = (Array.isArray(draft.timetable) && draft.timetable.length > 0) || String(draft.goal || '').trim().length > 0;
    if (hasData) {
      const ok = await openConfirmDialog({
        title: '入力を保存済みの状態へ戻す',
        message: '編集中のタイムテーブルやゴールを破棄し、保存済みの状態へ戻しますか？',
        confirmLabel: '破棄して戻す',
        cancelLabel: '編集を続ける',
        tone: 'danger',
        stackButtons: true
      });
      if (!ok) return;
    }
    const curDate = getSelectedPlanDate();
    if (_planDraftSaveTimer) {
      clearTimeout(_planDraftSaveTimer);
      _planDraftSaveTimer = null;
    }
    try { localStorage.removeItem(`choirlog_draft_plan_${curDate}`); } catch (_) {}
    if (ui.planDraftsByDate) delete ui.planDraftsByDate[curDate];
    ui.planDraft = null;
    renderView();
    showToast('保存済みの予定データを読み込みました', 'info');
  }));

  document.getElementById('cp-copy-prev-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const draft = ensurePlanDraft();
    if (Array.isArray(draft.timetable) && draft.timetable.length > 0) {
      const okCopy = await openConfirmDialog({
        title: '前回の練習予定で上書き',
        message: '現在編集中のコマ・ゴールを前回の練習予定で上書きしますか？',
        confirmLabel: '上書きコピーする',
        cancelLabel: 'キャンセル',
        tone: 'primary',
        stackButtons: true
      });
      if (!okCopy) return;
    }
    const targetDate = getSelectedPlanDate();
    const isValidPlanSource = p => Boolean(
      p &&
      !(typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(p)) &&
      Array.isArray(p.timetable) &&
      p.timetable.length > 0
    );
    let prev = Object.keys(db.dailyPlans || {})
      .filter(d => d < targetDate)
      .sort((a, b) => b.localeCompare(a))
      .map(d => db.dailyPlans[d])
      .find(isValidPlanSource) || null;

    if (!prev && sb) {
      const reqDate = targetDate;
      const reqTab = ui.tab;
      btn.disabled = true;
      try {
        const { data } = await sb
          .from('daily_plans')
          .select('*')
          .lt('date', targetDate)
          .order('date', { ascending: false })
          .limit(12);
        if (Array.isArray(data)) {
          data.forEach(r => { if (r?.date) db.dailyPlans[r.date] = r; });
          prev = data.find(isValidPlanSource) || null;
        }
      } catch (_) {} finally {
        btn.disabled = false;
      }
      if (ui.tab !== reqTab || getSelectedPlanDate() !== reqDate) return;
    }
    if (!prev) {
      showToast('コピーできる過去の練習予定が見つかりませんでした', 'warn');
      return;
    }

    const defWin = typeof getDefaultPracticeWindow === 'function'
      ? getDefaultPracticeWindow(targetDate)
      : { start: '15:35', end: '17:00' };
    const nextStart = draft.practice_start || prev.practice_start || defWin.start;
    const nextEnd = (timeToMin(draft.practice_end) > timeToMin(nextStart))
      ? draft.practice_end
      : (prev.practice_end || defWin.end);

    const clonedSlots = prev.timetable.map(s => ({
      id: genId('tt'),
      startTime: s.startTime || (s.time ? String(s.time).split(/[〜~\-]/)[0]?.trim() || nextStart : nextStart),
      endTime: s.endTime || (s.time ? String(s.time).split(/[〜~\-]/)[1]?.trim() || nextEnd : nextEnd),
      typeId: s.typeId || (/体操|発声/.test(s.title || '') ? 'exercise' : (/パート/.test(s.title || '') ? 'part' : 'all')),
      songId: s.songId || '',
      detail: s.detail || '',
      branches: normalizeSlotBranches(s.branches).map(b => ({ ...b, id: genId('ttb') }))
    }));

    draft.isOffMode = false;
    draft.practice_start = nextStart;
    draft.practice_end = nextEnd;
    draft.timetable = (prev.practice_start === nextStart && prev.practice_end === nextEnd)
      ? clonedSlots
      : fitExistingSlotsToWindow(clonedSlots, nextStart, nextEnd);
    if (!draft.venue_id && prev.venue_id) draft.venue_id = String(prev.venue_id);
    if (!draft.goal.trim() && prev.goal && !(typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(prev))) {
      draft.goal = prev.goal;
    }
    renderView();
    showToast(`📋 ${formatShortDate(prev.date)} の予定構成をコピーしました`, 'success');
  });

  const switchDraftToPracticeWindow = (nextStart, nextEnd) => {
    const draft = ensurePlanDraft();
    const wasOff = Boolean(draft.isOffMode) || (typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(draft));
    draft.isOffMode = false;
    draft.practice_start = nextStart;
    draft.practice_end = nextEnd;
    if (wasOff && typeof isExplicitOffPlan === 'function' && isExplicitOffPlan({ timetable: [], goal: draft.goal })) {
      draft.goal = '';
    }
    draft.timetable = fitExistingSlotsToWindow(draft.timetable, nextStart, nextEnd);
    if (wasOff) {
      renderView();
    } else {
      const stEl = document.getElementById('cp-start');
      const edEl = document.getElementById('cp-end');
      if (stEl) stEl.value = nextStart;
      if (edEl) edEl.value = nextEnd;
      rerenderTimetableOnly();
      updateCreatePlanOverallTimeDOM(draft);
    }
    showToast(`🕒 ${nextStart}〜${nextEnd} に合わせてタイムテーブルを更新しました`, 'info');
  };

  document.querySelectorAll('.cp-preset-btn').forEach(b => b.addEventListener('click', () => {
    switchDraftToPracticeWindow(b.dataset.cpPresetS, b.dataset.cpPresetE);
  }));

  document.getElementById('cp-add-practice-on-project-btn')?.addEventListener('click', () => {
    const draft = ensurePlanDraft();
    const defWin = typeof getDefaultPracticeWindow === 'function' ? getDefaultPracticeWindow(draft.date) : { start: '15:35', end: '17:00' };
    draft.isProjectOnlyDay = false;
    draft.isOffMode = false;
    draft.practice_start = draft.practice_start || defWin.start;
    draft.practice_end = draft.practice_end || defWin.end;
    if (!Array.isArray(draft.timetable) || !draft.timetable.length) {
      draft.timetable = buildDefaultTimetableForWindow(draft.practice_start, draft.practice_end, getActiveSongsSorted()[0]?.id || '');
    }
    renderView();
  });

  document.querySelectorAll('.cp-next-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      ui.selectedPlanDate = getSelectedPlanDate();
      ui.selectedPlanDateManual = true;
      ui.tab = btn.dataset.cpNextTab || 'createExercise';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.getElementById('cp-time-box')?.addEventListener('click', e => {
    const syncBtn = e.target?.closest?.('#cp-sync-cal-time-btn');
    if (!syncBtn) return;
    const draft = ensurePlanDraft();
    const calWin = typeof resolveCalendarPracticeWindow === 'function'
      ? resolveCalendarPracticeWindow(draft.date || getSelectedPlanDate())
      : { start: '', end: '' };
    if (!calWin.start || !calWin.end) return;
    draft.isOffMode = false;
    draft.isProjectOnlyDay = false;
    draft.practice_start = calWin.start;
    draft.practice_end = calWin.end;
    const stEl = document.getElementById('cp-start');
    const edEl = document.getElementById('cp-end');
    if (stEl) stEl.value = calWin.start;
    if (edEl) edEl.value = calWin.end;
    if (Array.isArray(draft.timetable) && draft.timetable.length) {
      const totalWindow = timeToMin(calWin.end) - timeToMin(calWin.start);
      if (totalWindow >= Math.max(15, draft.timetable.length * 5)) {
        draft.timetable = fitExistingSlotsToWindow(draft.timetable, calWin.start, calWin.end);
      }
      rerenderTimetableOnly();
    }
    updateCreatePlanOverallTimeDOM(draft);
    showToast(`📅 カレンダー時刻（${calWin.start}〜${calWin.end}）に合わせました`, 'success');
  });

  document.getElementById('cp-off-preset-btn')?.addEventListener('click', async () => {
    const draft = ensurePlanDraft();
    if (!draft.isOffMode && Array.isArray(draft.timetable) && draft.timetable.length > 0) {
      const okOff = await openConfirmDialog({
        title: '練習休み（OFF）に切り替えますか？',
        message: `現在入力中のタイムテーブル（${draft.timetable.length}コマ）を消去し、練習休み（OFF）モードに切り替えます。`,
        confirmLabel: '休み（OFF）にする',
        cancelLabel: 'キャンセル',
        tone: 'danger',
        stackButtons: true
      });
      if (!okOff) return;
    }
    draft.isOffMode = true;
    if (typeof normalizeOffPlanGoal === 'function') {
      draft.goal = normalizeOffPlanGoal(draft.goal);
    } else if (!draft.goal || !draft.goal.trim().startsWith('🌿')) {
      draft.goal = '🌿 本日は練習休み（OFF）';
    }
    draft.timetable = [];
    renderView();
    showToast('🌿 練習休み（OFF）モードに切り替えました', 'info');
  });

  document.getElementById('cp-pack-slots-btn')?.addEventListener('click', () => {
    const draft = ensurePlanDraft();
    if (!Array.isArray(draft.timetable) || draft.timetable.length < 2) return;
    draft.timetable = packTimetableSlotsSequentially(draft.timetable, draft.practice_start, draft.practice_end);
    rerenderTimetableOnly();
    showToast('🔗 各コマの時刻を隙間なく連結しました', 'info');
  });

  document.getElementById('cp-fit-slots-btn')?.addEventListener('click', () => {
    const draft = ensurePlanDraft();
    const minRequired = Math.max(15, (Array.isArray(draft.timetable) ? draft.timetable.length : 1) * 5 + 5);
    const totalWindow = timeToMin(draft.practice_end) - timeToMin(draft.practice_start);
    if (totalWindow < minRequired) {
      showToast('練習時間枠が短すぎるか終了時刻が開始以前のため自動配分できません', 'warn');
      return;
    }
    draft.timetable = fitExistingSlotsToWindow(draft.timetable, draft.practice_start, draft.practice_end);
    rerenderTimetableOnly();
    showToast('⏱️ 各コマの時間を練習時間枠に合わせました', 'info');
  });

  // 全体開始・終了時刻（画面全体を再描画せずフォーカス維持）
  document.getElementById('cp-start')?.addEventListener('change', e => {
    const draft = ensurePlanDraft();
    draft.practice_start = e.target.value;
    const sMin = timeToMin(draft.practice_start);
    if (sMin > 0 && timeToMin(draft.practice_end) <= sMin) {
      draft.practice_end = clampSelectableTime(sMin + 85);
      const edEl = document.getElementById('cp-end');
      if (edEl) edEl.value = draft.practice_end;
    }
    if (!draft.isOffMode && timeToMin(draft.practice_end) > timeToMin(draft.practice_start) && isUntouchedDefaultTimetable(draft.timetable)) {
      draft.timetable = fitExistingSlotsToWindow(draft.timetable, draft.practice_start, draft.practice_end);
      rerenderTimetableOnly();
    }
    updateCreatePlanOverallTimeDOM(draft);
  });

  document.getElementById('cp-end')?.addEventListener('change', e => {
    const draft = ensurePlanDraft();
    draft.practice_end = e.target.value;
    const sMin = timeToMin(draft.practice_start);
    const eMin = timeToMin(draft.practice_end);
    if (sMin > 0 && eMin > 0 && eMin <= sMin) {
      draft.practice_end = clampSelectableTime(Math.min(PLAN_MAX_MIN, sMin + 30));
      e.target.value = draft.practice_end;
      showToast('終了時刻は開始より後の時刻に自動補正しました', 'warn');
    }
    if (!draft.isOffMode && timeToMin(draft.practice_end) > timeToMin(draft.practice_start) && isUntouchedDefaultTimetable(draft.timetable)) {
      draft.timetable = fitExistingSlotsToWindow(draft.timetable, draft.practice_start, draft.practice_end);
      rerenderTimetableOnly();
    }
    updateCreatePlanOverallTimeDOM(draft);
  });

  // 左カラムの単一フィールド直接更新（全DOM走査なし・超軽量）
  document.getElementById('cp-goal')?.addEventListener('input', e => { ensurePlanDraft().goal = e.target.value; });
  document.getElementById('cp-source')?.addEventListener('input', e => { ensurePlanDraft().source_note = e.target.value; });
  if (typeof bindAutoGrowTextareas === 'function') bindAutoGrowTextareas(document.getElementById('main-root'));
  document.getElementById('cp-event-id')?.addEventListener('change', e => { ensurePlanDraft().event_id = e.target.value; });
  document.getElementById('cp-venue-id')?.addEventListener('change', e => { ensurePlanDraft().venue_id = e.target.value; });
  if (typeof bindPlanDayScheduleActions === 'function') bindPlanDayScheduleActions(document);

  // タイムテーブル内の全イベントを1箇所に委譲（部分更新＆フォーカス維持）
  const ttWrap = document.getElementById('cp-timetable-wrap');
  if (ttWrap) {
    ttWrap.addEventListener('input', e => {
      const target = e.target;
      const card = target.closest('.cp-slot-card');
      if (!card) return;
      const draft = ensurePlanDraft();
      const idx = Number(card.dataset.slotIdx);
      const slot = draft.timetable[idx];
      if (!slot) return;
      if (target.classList.contains('cp-slot-detail')) {
        slot.detail = target.value;
        return;
      }
      const brCard = target.closest('.cp-branch-card');
      if (brCard && Array.isArray(slot.branches)) {
        const bIdx = Number(brCard.dataset.branchIdx);
        const br = slot.branches[bIdx];
        if (!br) return;
        if (target.classList.contains('cp-br-group')) br.groupLabel = target.value;
        else if (target.classList.contains('cp-br-place')) br.place = target.value;
        else if (target.classList.contains('cp-br-detail')) br.detail = target.value;
      }
    });

    ttWrap.addEventListener('change', e => {
      const target = e.target;
      const card = target.closest('.cp-slot-card');
      if (!card) return;
      const draft = ensurePlanDraft();
      const idx = Number(card.dataset.slotIdx);
      const slot = draft.timetable[idx];
      if (!slot) return;

      if (target.classList.contains('cp-slot-start')) {
        slot.startTime = target.value;
        const sMin = timeToMin(slot.startTime);
        if (sMin > 0 && timeToMin(slot.endTime) <= sMin) {
          slot.endTime = clampSelectableTime(sMin + 25);
          const endEl = card.querySelector('.cp-slot-end');
          if (endEl) endEl.value = slot.endTime;
        }
        updateCreatePlanSlotMetaDOM(card, slot, idx, draft);
        return;
      }
      if (target.classList.contains('cp-slot-end')) {
        slot.endTime = target.value;
        updateCreatePlanSlotMetaDOM(card, slot, idx, draft);
        return;
      }
      if (target.classList.contains('cp-slot-type')) {
        slot.typeId = target.value;
        const showSong = !['exercise', 'meeting'].includes(slot.typeId);
        if (!showSong) slot.songId = '';
        target.classList.toggle('col-span-2', !showSong);
        const songEl = card.querySelector('.cp-slot-song');
        if (songEl) songEl.classList.toggle('hidden', !showSong);
        return;
      }
      if (target.classList.contains('cp-slot-song')) {
        slot.songId = target.value;
        return;
      }
      const brCard = target.closest('.cp-branch-card');
      if (brCard && Array.isArray(slot.branches)) {
        const bIdx = Number(brCard.dataset.branchIdx);
        const br = slot.branches[bIdx];
        if (!br) return;
        if (target.classList.contains('cp-br-type')) {
          br.typeId = target.value;
          const showSong = !['exercise', 'meeting'].includes(br.typeId);
          if (!showSong) br.songId = '';
          target.classList.toggle('col-span-2', !showSong);
          const songEl = brCard.querySelector('.cp-br-song');
          if (songEl) songEl.classList.toggle('hidden', !showSong);
        } else if (target.classList.contains('cp-br-song')) {
          br.songId = target.value;
        }
      }
    });

    ttWrap.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const draft = ensurePlanDraft();

      if (btn.id === 'cp-resume-practice-btn') {
        const targetDate = draft.date || getSelectedPlanDate();
        const defWin = typeof getDefaultPracticeWindow === 'function'
          ? getDefaultPracticeWindow(targetDate)
          : { start: '15:35', end: '17:00' };
        const s = draft.practice_start || defWin.start;
        const eStr = (timeToMin(draft.practice_end) > timeToMin(s)) ? draft.practice_end : defWin.end;
        switchDraftToPracticeWindow(s, eStr);
        return;
      }

      if (btn.classList.contains('cp-dur-btn')) {
        const idx = Number(btn.dataset.cpDurIdx);
        const mins = Number(btn.dataset.cpDurMin);
        const slot = draft.timetable[idx];
        if (!slot) return;
        const updated = applySlotDurationMinutes(slot, mins);
        slot.endTime = updated.endTime;
        const card = btn.closest('.cp-slot-card');
        const endEl = card?.querySelector('.cp-slot-end');
        if (endEl) endEl.value = slot.endTime;
        updateCreatePlanSlotMetaDOM(card, slot, idx, draft);
        return;
      }

      if (btn.classList.contains('cp-quick-add-btn')) {
        const typeId = btn.dataset.cpQuickAddType || 'all';
        const mins = Number(btn.dataset.cpQuickAddMin) || 20;
        const last = draft.timetable[draft.timetable.length - 1];
        const practiceEndMin = timeToMin(draft.practice_end || '17:00') || (17 * 60);
        const MAX_MIN = Math.max(practiceEndMin, PLAN_MAX_MIN);
        const rawStartMin = timeToMin(last?.endTime || draft.practice_start || '15:35') || (15 * 60 + 35);
        const safeStartMin = Math.min(MAX_MIN - 10, rawStartMin);
        const desiredEnd = safeStartMin + mins;
        const candidateEndMin = (practiceEndMin > safeStartMin + 5 && desiredEnd > practiceEndMin)
          ? practiceEndMin
          : Math.min(MAX_MIN, desiredEnd);
        const defaultSongId = ['exercise', 'meeting'].includes(typeId) ? '' : (getActiveSongsSorted()[0]?.id || '');
        draft.timetable.push({
          id: genId('tt'),
          startTime: clampSelectableTime(safeStartMin),
          endTime: clampSelectableTime(Math.max(safeStartMin + 5, candidateEndMin)),
          typeId,
          songId: defaultSongId,
          detail: '',
          branches: []
        });
        rerenderTimetableOnly();
        return;
      }

      if (btn.classList.contains('cp-br-enable-btn')) {
        const slot = draft.timetable[Number(btn.dataset.cpBrEnable)];
        if (!slot) return;
        const baseType = slot.typeId === 'exercise' ? 'part' : (slot.typeId || 'part');
        const baseSong = slot.songId || getActiveSongsSorted()[0]?.id || '';
        slot.branches = [
          { id: genId('ttb'), groupLabel: '女声（S・A）', place: '', typeId: baseType, songId: baseSong, detail: slot.detail || '' },
          { id: genId('ttb'), groupLabel: '男声（T・B）', place: '', typeId: baseType, songId: baseSong, detail: '' }
        ];
        rerenderTimetableOnly();
        showToast('🔀 同時並行の分岐を作成しました', 'info');
        return;
      }

      if (btn.classList.contains('cp-br-disable-btn')) {
        const slot = draft.timetable[Number(btn.dataset.cpBrDisable)];
        if (!slot) return;
        const brCount = Array.isArray(slot.branches) ? slot.branches.length : 0;
        if (brCount > 1) {
          openConfirmDialog({
            title: '分岐を解除して単一コマに戻す',
            message: '2つ目以降の分岐内容が統合・消去されます。単一コマに戻しますか？',
            confirmLabel: '単一コマに戻す',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          }).then(ok => {
            if (!ok) return;
            const first = Array.isArray(slot.branches) ? slot.branches[0] : null;
            if (first) {
              slot.typeId = first.typeId || slot.typeId || 'all';
              slot.songId = first.songId || '';
              slot.detail = [first.groupLabel ? `[${first.groupLabel}]` : '', first.detail || ''].filter(Boolean).join(' ');
            }
            slot.branches = [];
            rerenderTimetableOnly();
          });
          return;
        }
        slot.branches = [];
        rerenderTimetableOnly();
        return;
      }

      if (btn.classList.contains('cp-br-preset-btn')) {
        const slot = draft.timetable[Number(btn.dataset.cpSlot)];
        if (!slot) return;
        const preset = btn.dataset.cpBrPreset;
        const prev = Array.isArray(slot.branches) ? slot.branches : [];
        const baseSong = prev[0]?.songId || slot.songId || getActiveSongsSorted()[0]?.id || '';
        const baseType = prev[0]?.typeId || 'part';
        const labels = preset === 'satb'
          ? ['ソプラノ', 'アルト', 'テノール', 'バス']
          : ['女声（S・A）', '男声（T・B）'];
        slot.branches = labels.map((lbl, idx) => ({
          id: prev[idx]?.id || genId('ttb'),
          groupLabel: lbl,
          place: prev[idx]?.place || '',
          typeId: prev[idx]?.typeId || baseType,
          songId: prev[idx]?.songId ?? baseSong,
          detail: prev[idx]?.detail || ''
        }));
        rerenderTimetableOnly();
        return;
      }

      if (btn.classList.contains('cp-br-add-btn')) {
        const slot = draft.timetable[Number(btn.dataset.cpBrAdd)];
        if (!slot) return;
        if (!Array.isArray(slot.branches)) slot.branches = [];
        const baseSong = slot.branches[0]?.songId || slot.songId || getActiveSongsSorted()[0]?.id || '';
        slot.branches.push({
          id: genId('ttb'),
          groupLabel: `グループ${slot.branches.length + 1}`,
          place: '',
          typeId: slot.branches[0]?.typeId || 'part',
          songId: baseSong,
          detail: ''
        });
        rerenderTimetableOnly();
        return;
      }

      if (btn.classList.contains('cp-br-rm-btn')) {
        const slot = draft.timetable[Number(btn.dataset.cpBrRmSlot)];
        const bIdx = Number(btn.dataset.cpBrRmIdx);
        if (!slot || !Array.isArray(slot.branches) || slot.branches.length <= 2) return;
        const targetBr = slot.branches[bIdx];
        openConfirmDialog({
          title: '分岐の削除',
          message: `「${targetBr?.groupLabel || `分岐 ${bIdx + 1}`}」を削除しますか？`,
          confirmLabel: '削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        }).then(ok => {
          if (!ok) return;
          slot.branches.splice(bIdx, 1);
          rerenderTimetableOnly();
        });
        return;
      }

      if (btn.classList.contains('cp-up-btn')) {
        const idx = Number(btn.dataset.cpUp);
        if (idx > 0) {
          [draft.timetable[idx - 1], draft.timetable[idx]] = [draft.timetable[idx], draft.timetable[idx - 1]];
          rerenderTimetableOnly();
        }
        return;
      }

      if (btn.classList.contains('cp-down-btn')) {
        const idx = Number(btn.dataset.cpDown);
        if (idx >= 0 && idx < draft.timetable.length - 1) {
          [draft.timetable[idx], draft.timetable[idx + 1]] = [draft.timetable[idx + 1], draft.timetable[idx]];
          rerenderTimetableOnly();
        }
        return;
      }

      if (btn.classList.contains('cp-del-btn')) {
        const idx = Number(btn.dataset.cpDel);
        if (draft.timetable.length > 1) {
          const targetSlot = draft.timetable[idx];
          openConfirmDialog({
            title: 'コマの削除',
            message: `「${targetSlot?.startTime || ''}〜${targetSlot?.endTime || ''}」のコマを削除しますか？`,
            confirmLabel: '削除する',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          }).then(ok => {
            if (!ok) return;
            draft.timetable.splice(idx, 1);
            rerenderTimetableOnly();
          });
        }
      }
    });
  }

  // マイルストーン・課題引用パネルのイベント委譲（部分更新のみ）
  const msPanel = document.getElementById('cp-ms-panel-body');
  if (msPanel) {
    msPanel.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const draft = ensurePlanDraft();

      if (btn.classList.contains('cp-ms-song-btn')) {
        draft.msFilterSongId = btn.dataset.cpMsSong || '';
        rerenderMsPanelOnly();
        return;
      }

      if (btn.classList.contains('cp-ms-btn')) {
        const msId = btn.dataset.cpMsId || '';
        const ms = (db.milestones || []).find(x => x.id === msId);
        if (!ms) return;
        draft.selectedMilestoneId = msId;
        const songTitle = (db.songs || []).find(s => s.id === ms.song_id)?.title || '';
        const goalLine = `🚩 ${songTitle ? `【${songTitle}】` : ''}${ms.title}`;
        if (!draft.goal.trim()) {
          draft.goal = goalLine;
        } else if (!draft.goal.includes(ms.title)) {
          draft.goal = `${goalLine}\n${draft.goal}`;
        }
        if (!draft.source_note.trim() || draft.source_note.startsWith('🚩 ')) {
          draft.source_note = `🚩 ${songTitle ? `${songTitle} ` : ''}「${ms.title}」${ms.due_date ? `（期日 ${ms.due_date}）` : ''}`;
        }
        const goalEl = document.getElementById('cp-goal');
        const srcEl = document.getElementById('cp-source');
        if (goalEl) goalEl.value = draft.goal;
        if (srcEl) srcEl.value = draft.source_note;
        rerenderMsPanelOnly();
        showToast(`🚩 マイルストーン「${ms.title}」を目標に設定しました`, 'info');
        return;
      }

      if (btn.classList.contains('cp-task-goal-btn')) {
        const txt = btn.dataset.cpTaskGoal || '';
        if (!txt) return;
        const item = `・${txt}`;
        if (draft.goal.includes(txt)) {
          showToast('すでにゴールに含まれています', 'info');
          return;
        }
        draft.goal = draft.goal.trim() ? `${draft.goal.trimEnd()}\n${item}` : item;
        const goalEl = document.getElementById('cp-goal');
        if (goalEl) goalEl.value = draft.goal;
        showToast('🎯 練習ゴールへ追加しました', 'success');
        return;
      }

      if (btn.classList.contains('cp-task-slot-btn')) {
        const txt = btn.dataset.cpTaskSlot || '';
        const songId = btn.dataset.cpTaskSong || '';
        if (!txt || !Array.isArray(draft.timetable) || !draft.timetable.length) return;
        const target =
          draft.timetable.find(s => !['exercise', 'meeting'].includes(s.typeId) && s.songId === songId) ||
          draft.timetable.find(s => !['exercise', 'meeting'].includes(s.typeId)) ||
          draft.timetable[0];
        if (!target) return;
        if (songId && !target.songId && !['exercise', 'meeting'].includes(target.typeId)) {
          target.songId = songId;
        }
        const item = `・${txt}`;
        if (String(target.detail || '').includes(txt)) {
          showToast('すでにタイムテーブルのコマに含まれています', 'info');
          return;
        }
        target.detail = target.detail ? `${target.detail} ／ ${item}` : item;
        rerenderTimetableOnly();
        showToast('⏱️ タイムテーブルの練習内容に追加しました', 'success');
        return;
      }

      if (btn.classList.contains('cp-issue-chip')) {
        const txt = btn.dataset.cpIssue || '';
        draft.goal = draft.goal ? `${draft.goal} ／ ${txt}` : txt;
        const goalEl = document.getElementById('cp-goal');
        if (goalEl) goalEl.value = draft.goal;
        showToast('🎯 練習ゴールへ引用しました', 'success');
      }
    });
  }

  const planFormEl = document.getElementById('cplan-form');
  if (planFormEl) {
    planFormEl.addEventListener('input', () => {
      try { scheduleSavePlanDraft(syncPlanDraftFromDOM()); } catch (_) {}
    });
    planFormEl.addEventListener('change', () => {
      try { scheduleSavePlanDraft(syncPlanDraftFromDOM()); } catch (_) {}
    });
  }

  let saveMode = 'draft';
  document.querySelectorAll('.cp-sub-btn').forEach(b => b.addEventListener('click', () => {
    saveMode = b.dataset.cpmode || 'draft';
  }));

  document.getElementById('cplan-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const mode = e.submitter?.dataset?.cpmode || saveMode || 'draft';
    const today = getSelectedPlanDate();
    const draft = syncPlanDraftFromDOM();

    const isOffSave = Boolean(
      draft.isOffMode ||
      ((!Array.isArray(draft.timetable) || draft.timetable.length === 0) &&
        typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(draft))
    );

    if (!isOffSave && timeToMin(draft.practice_end) <= timeToMin(draft.practice_start)) {
      showToast('全体練習の終了時刻は開始時刻より後に設定してください', 'warn');
      return;
    }
    if (!isOffSave) {
      const invalidSlotIdx = draft.timetable.findIndex(s => timeToMin(s.endTime) <= timeToMin(s.startTime));
      if (invalidSlotIdx >= 0) {
        showToast(`コマ #${invalidSlotIdx + 1} の終了時刻が開始時刻以前になっています`, 'warn');
        return;
      }
    }

    const btns = document.querySelectorAll('.cp-sub-btn');
    btns.forEach(b => { b.disabled = true; });
    try {
      const existing = db.dailyPlans[today] || getPlanByDate(today);
      // 楽観ロックの基準時刻はドラフト生成時の baseUpdatedAt を厳守（直前の再取得で上書きしない）
      const baseUpdatedAt = String(draft.baseUpdatedAt !== undefined ? draft.baseUpdatedAt : (db.dailyPlans[today]?.updated_at || ''));

      const timetable = isOffSave ? [] : draft.timetable.map(s => {
        const cleanBranches = Array.isArray(s.branches) && s.branches.length > 0
          ? s.branches.map((b, bIdx) => {
              const bType = b.typeId || 'part';
              const bSong = ['exercise', 'meeting'].includes(bType) ? '' : (b.songId || '');
              const bTitle = buildSlotDisplayTitle(bType, bSong);
              return {
                id: b.id || genId('ttb'),
                groupLabel: String(b.groupLabel || '').trim() || `グループ${bIdx + 1}`,
                place: String(b.place || '').trim(),
                typeId: bType,
                songId: bSong,
                title: bTitle,
                detail: String(b.detail || '').trim()
              };
            })
          : [];
        if (cleanBranches.length > 0) {
          const derivedType = cleanBranches.some(b => b.typeId === 'part')
            ? 'part'
            : (cleanBranches.some(b => b.typeId === 'exercise') ? 'exercise' : (cleanBranches[0]?.typeId || 'all'));
          const summaryTitle = `🔀 同時並行（${cleanBranches.map(b => b.groupLabel).join(' ／ ')}）`;
          return {
            id: s.id || genId('tt'),
            startTime: s.startTime,
            endTime: s.endTime,
            typeId: derivedType,
            songId: cleanBranches[0]?.songId || '',
            time: `${s.startTime}-${s.endTime}`,
            title: summaryTitle,
            detail: '',
            branches: cleanBranches
          };
        }
        const title = buildSlotDisplayTitle(s.typeId, s.songId);
        const cleanDetail = String(s.detail || '').trim();
        return {
          id: s.id || genId('tt'),
          startTime: s.startTime,
          endTime: s.endTime,
          typeId: s.typeId,
          songId: ['exercise', 'meeting'].includes(s.typeId) ? '' : (s.songId || ''),
          time: `${s.startTime}-${s.endTime}`,
          title,
          detail: cleanDetail
        };
      });

      const savedGoal = isOffSave
        ? (typeof normalizeOffPlanGoal === 'function' ? normalizeOffPlanGoal(draft.goal) : (draft.goal.trim() || '🌿 本日は練習休み（OFF）'))
        : draft.goal.trim();

      const slotMatchesType = (sl, tid) => sl.typeId === tid || (Array.isArray(sl.branches) && sl.branches.some(b => b.typeId === tid));
      const exSlots = timetable.filter(s => slotMatchesType(s, 'exercise'));
      const partSlots = timetable.filter(s => slotMatchesType(s, 'part'));

      // part_plans / actual_log / advisor_comment は他メンバーの同時編集を潰さないよう RPC ペイロードに含めない
      const rpcPlan = {
        date: today,
        status: mode,
        updated_by: profile?.nickname || '学指揮',
        ...(baseUpdatedAt ? { expected_updated_at: baseUpdatedAt } : {}),
        practice_start: draft.practice_start,
        practice_end: draft.practice_end,
        goal: savedGoal,
        source_note: draft.source_note.trim(),
        event_id: String(draft.event_id || ''),
        venue_id: String(draft.venue_id || '').trim() || null,
        timetable,
        has_exercise_slot: exSlots.length > 0,
        exercise_time_range: exSlots.map(s => `${s.startTime}〜${s.endTime}`).join(' / '),
        exercise_slot_note: exSlots.map(s => `${s.time} ${s.title}${s.detail ? `（${s.detail}）` : ''}`).join(' ／ '),
        has_part_practice: partSlots.length > 0,
        part_practice_time_range: partSlots.map(s => `${s.startTime}〜${s.endTime}`).join(' / '),
        part_practice_note: partSlots.map(s => `${s.time} ${s.title}${s.detail ? `（${s.detail}）` : ''}`).join(' ／ '),
        updated_at: new Date().toISOString()
      };
      const row = { ...existing, ...rpcPlan };

      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data: savedRow, error } = await sb.rpc('save_daily_plan_atomic', { p_plan: rpcPlan });
      if (error) {
        if (/CONFLICT|他の担当者|先に.*保存/i.test(String(error.message || ''))) {
          try {
            const { data: latestRow } = await sb.from('daily_plans').select('*').eq('date', today).maybeSingle();
            if (latestRow?.date) {
              db.dailyPlans[today] = latestRow;
            }
          } catch (_) {}
          showActionToast('他の担当者が先にこの日の予定を更新しました。最新の内容を確認してください。', {
            actionLabel: '🔄 最新を読み込む',
            type: 'warn',
            durationMs: 9000,
            onAction: () => {
              if (ui.planDraftsByDate) delete ui.planDraftsByDate[today];
              ui.planDraft = null;
              try { localStorage.removeItem(`choirlog_draft_plan_${today}`); } catch (_) {}
              renderView();
            }
          });
          return;
        }
        showToast(error.message, 'error');
        return;
      }
      const effectiveSaved = (savedRow && typeof savedRow === 'object' && savedRow.date) ? savedRow : row;
      db.dailyPlans[today] = effectiveSaved;
      if (ui.planDraftsByDate) delete ui.planDraftsByDate[today];
      ui.planDraft = null;
      if (_planDraftSaveTimer) {
        clearTimeout(_planDraftSaveTimer);
        _planDraftSaveTimer = null;
      }
      try { localStorage.removeItem(`choirlog_draft_plan_${today}`); } catch (_) {}
      renderView();
      const finalStatus = String(effectiveSaved.status || mode);
      const savedMsg = finalStatus === 'approved'
        ? `✅ ${formatJPDate(today)}の予定を公開しました！`
        : (finalStatus === 'pending'
            ? (mode === 'draft' ? `📨 公開済みの予定を更新したため顧問確認待ちとして保存しました` : `📨 顧問へ${formatJPDate(today)}の予定を申請しました！`)
            : `💾 ${formatJPDate(today)}の下書きを保存しました`);
      const nextStepTab = (typeof canEditExercise === 'function' && canEditExercise())
        ? 'createExercise'
        : ((typeof canEditPartPlan === 'function' && canEditPartPlan()) ? 'createPart' : '');
      if (nextStepTab && typeof showActionToast === 'function' && !isOffSave) {
        showActionToast(savedMsg, {
          actionLabel: nextStepTab === 'createExercise' ? '🤸 発声を作る' : '🎵 パート練を作る',
          type: 'success',
          durationMs: 7000,
          onAction: () => {
            ui.selectedPlanDate = today;
            ui.selectedPlanDateManual = true;
            ui.tab = nextStepTab;
            renderView();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      } else {
        showToast(savedMsg, 'success');
      }
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      btns.forEach(b => { b.disabled = false; });
    }
  });
}

// ----------------------------------------------------------------------------
// 4. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.today = {
  title: '🏠 今日の練習計画',
  render: renderTodayView,
  bind: bindTodayEvents
};

window.ChoirViews.createPlan = {
  title: '📝 今日の練習予定を作る',
  render: renderCreatePlanView,
  bind: bindCreatePlanEvents
};

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    packTimetableSlotsSequentially,
    applySlotDurationMinutes
  });
}
// ============================================================================
// End of js/today_plans.js

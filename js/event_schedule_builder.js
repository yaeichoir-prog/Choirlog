/** ChoirLog Event Day Schedule Builder, Reverse Time Calculator & Transit Route Helper */
// ============================================================================
// ChoirLog 機能モジュール：本番当日スケジュール逆算作成・経路検索・しおり出力 [v20.60]
// 配置先：js/event_schedule_builder.js
// ============================================================================

const DEFAULT_DAY_CALC_PARAMS = {
  anchorMode: 'stage', // 'stage' (本番時刻から逆算) | 'arrive' (必着・受付時刻から逆算)
  travelMin: 50,
  walkBufferMin: 15,
  gatherLeadMin: 10,
  checkinDressMin: 30,
  rehearsalMin: 20,
  stageWaitMin: 15,
  stagePerfMin: 15,
  afterStageMin: 60
};

const BELONGINGS_QUICK_PRESETS = [
  '楽譜（黒ファイル）',
  '衣装・制服一式',
  '黒靴・指定靴下',
  '交通系ICカード（事前チャージ済）',
  '飲み物（水・お茶）',
  '昼食・軽食',
  '学生証（生徒手帳）',
  '筆記用具・折りたたみ傘'
];

function extractStationHintFromVenue(vObj, fallbackVenueText = '') {
  const acc = String(vObj?.access_info || '').trim();
  if (acc) {
    const m = acc.match(/([^\s　、,／/()（）「」]+駅)/);
    if (m && m[1]) return m[1].replace(/^(JR|小田急線?|相鉄線?|東急\S*線|京急線?|みなとみらい線|市営地下鉄\S*)/, '').trim() || m[1];
  }
  return String(vObj?.name || fallbackVenueText || '').trim();
}

function getDefaultClubOriginPlace() {
  const fromCfg = String(db.googleSyncConfig?.defaultOriginPlace || '').trim();
  if (fromCfg) return fromCfg;
  try {
    const fromLs = String(localStorage.getItem('choirlog_default_origin') || '').trim();
    if (fromLs) return fromLs;
  } catch (_) {}
  const apMap = db.annualPlans || {};
  for (const k of Object.keys(apMap)) {
    const sn = String(apMap[k]?.school_name || '').trim();
    if (sn) return sn;
  }
  return '';
}

function normalizeDayTimelineChecks(rawChecks, prefix = 'dtc') {
  if (!Array.isArray(rawChecks)) return [];
  return rawChecks
    .filter(c => c && typeof c === 'object')
    .map((c, idx) => ({
      id: String(c.id || `${prefix}_${idx + 1}`),
      text: String(c.text ?? c.title ?? '').trim(),
      assignee: String(c.assignee || '').trim(),
      done: Boolean(c.done),
      doneBy: String(c.doneBy || '').trim(),
      doneAt: String(c.doneAt || '').trim()
    }))
    .filter(c => c.text !== '');
}
window.normalizeDayTimelineChecks = normalizeDayTimelineChecks;

function summarizeDayTimelineChecks(timeline) {
  const rows = Array.isArray(timeline) ? timeline : [];
  let total = 0;
  let done = 0;
  rows.forEach(r => {
    if (!r || typeof r !== 'object') return;
    const brs = Array.isArray(r.branches) ? r.branches : [];
    if (brs.length > 0) {
      brs.forEach(b => {
        const bChks = Array.isArray(b?.checks) ? b.checks.filter(c => c && String(c.text || '').trim()) : [];
        total += bChks.length;
        done += bChks.filter(c => c.done).length;
      });
    } else {
      const chks = Array.isArray(r.checks) ? r.checks.filter(c => c && String(c.text || '').trim()) : [];
      total += chks.length;
      done += chks.filter(c => c.done).length;
    }
  });
  return { total, done, remaining: Math.max(0, total - done) };
}
window.summarizeDayTimelineChecks = summarizeDayTimelineChecks;

function renderDayTimelineCheckProgressHTML(timeline) {
  const st = summarizeDayTimelineChecks(timeline);
  if (!st.total) return '';
  const pct = Math.round((st.done / st.total) * 100);
  const allDone = st.done >= st.total;
  return `
    <div class="p-2.5 rounded-xl ${allDone ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-indigo-200'} border space-y-1.5">
      <div class="flex items-center justify-between gap-2 flex-wrap text-[11px] font-extrabold">
        <span class="${allDone ? 'text-emerald-900' : 'text-indigo-950'}">
          ${allDone ? '🎉 当日の進行内タスクすべて完了！' : `✅ 当日進行タスク進捗：完了 ${st.done} / ${st.total} 件`}
        </span>
        <span class="px-2 py-0.5 rounded-lg ${allDone ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-950'} text-[10px]">
          ${allDone ? '100% 完了' : `残り ${st.remaining} 件`}
        </span>
      </div>
      <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
        <div class="h-full transition-all ${allDone ? 'bg-emerald-600' : 'bg-indigo-600'}" style="width:${pct}%;"></div>
      </div>
    </div>
  `;
}

function renderDayTimelineChecksListHTML(checks, { targetType, targetId, rowId, branchId = '', canCheck = false }) {
  const list = Array.isArray(checks) ? checks.filter(c => c && String(c.text || '').trim()) : [];
  if (!list.length) return '';
  return `
    <div class="pt-1.5 mt-1 border-t border-slate-100 space-y-1">
      ${list.map(chk => `
        <label class="flex items-start gap-2 px-2 py-1.5 rounded-lg border transition ${chk.done ? 'bg-emerald-50/80 border-emerald-200 text-slate-500' : 'bg-amber-50/50 hover:bg-amber-50 border-amber-200 text-slate-900'} ${canCheck ? 'cursor-pointer' : ''}">
          <input type="checkbox"
            class="ds-live-task-chk mt-0.5 rounded accent-indigo-600 shrink-0"
            data-ds-chk-type="${esc(targetType)}"
            data-ds-chk-tid="${esc(targetId)}"
            data-ds-chk-rid="${esc(rowId)}"
            data-ds-chk-bid="${esc(branchId)}"
            data-ds-chk-cid="${esc(chk.id)}"
            ${chk.done ? 'checked' : ''}
            ${canCheck ? '' : 'disabled'}>
          <span class="min-w-0 flex-1 text-[11px] leading-snug break-words">
            <span class="font-extrabold ${chk.done ? 'line-through text-slate-500' : 'text-slate-900'}">${esc(chk.text)}</span>
            ${chk.assignee ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-indigo-800">👤${esc(chk.assignee)}</span>` : ''}
            ${(chk.done && (chk.doneBy || chk.doneAt)) ? `<span class="ml-1 text-[10px] font-bold text-emerald-700">✓${esc(chk.doneAt ? ` ${chk.doneAt}` : '')}${esc(chk.doneBy ? ` ${chk.doneBy}` : '')}</span>` : ''}
          </span>
        </label>
      `).join('')}
    </div>
  `;
}

const __dsbCheckSeqMap = new Map();
const __dsbCheckInFlightKeys = new Set();

async function toggleDayScheduleCheckRemote({ targetType, targetId, rowId, branchId = '', checkId, done }) {
  if (!sb || !profile?.is_approved || !isActiveMemberProfile()) {
    showToast('現役の承認済みメンバーのみチェックできます', 'warn');
    return;
  }
  const cleanType = targetType === 'plan' ? 'plan' : 'event';
  const cleanTid = String(targetId || '').trim();
  const cleanRid = String(rowId || '').trim();
  const cleanBid = String(branchId || '').trim();
  const cleanCid = String(checkId || '').trim();
  if (!cleanTid || !cleanRid || !cleanCid) return;
  const checkLockKey = `${cleanType}:${cleanTid}:${cleanRid}:${cleanBid}:${cleanCid}`;
  if (__dsbCheckInFlightKeys.has(checkLockKey)) return;
  const targetSeqKey = `${cleanType}:${cleanTid}`;
  const reqSeq = (__dsbCheckSeqMap.get(targetSeqKey) || 0) + 1;
  __dsbCheckSeqMap.set(targetSeqKey, reqSeq);
  __dsbCheckInFlightKeys.add(checkLockKey);

  const myName = String(profile?.nickname || '部員').trim();
  const nowJst = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());

  const applyLocalToggle = (dsObj, nextDone) => {
    if (!dsObj || !Array.isArray(dsObj.timeline)) return false;
    const row = dsObj.timeline.find(r => String(r?.id) === cleanRid);
    if (!row) return false;
    const list = cleanBid
      ? (Array.isArray(row.branches) ? row.branches.find(b => String(b?.id) === cleanBid)?.checks : null)
      : row.checks;
    if (!Array.isArray(list)) return false;
    const chk = list.find(c => String(c?.id) === cleanCid);
    if (!chk) return false;
    chk.done = Boolean(nextDone);
    chk.doneBy = nextDone ? myName : '';
    chk.doneAt = nextDone ? nowJst : '';
    return true;
  };

  let targetHolder = null;
  if (cleanType === 'event') {
    targetHolder = (db.events || []).find(e => String(e.id) === cleanTid) || null;
    if (targetHolder) {
      targetHolder.daySchedule = normalizeEventDaySchedule(targetHolder);
      applyLocalToggle(targetHolder.daySchedule, done);
    }
  } else {
    db.dailyPlans = db.dailyPlans || {};
    targetHolder = db.dailyPlans[cleanTid] || null;
    if (targetHolder) {
      targetHolder.day_schedule = normalizePlanDaySchedule(targetHolder, cleanTid);
      applyLocalToggle(targetHolder.day_schedule, done);
    }
  }

  const y = window.scrollY;
  renderView();
  window.scrollTo(0, y);

  try {
    if (typeof markLocalWrite === 'function') markLocalWrite();
    const { data, error } = await sb.rpc('toggle_day_schedule_task_check', {
      p_target_type: cleanType,
      p_target_id: cleanTid,
      p_row_id: cleanRid,
      p_check_id: cleanCid,
      p_done: Boolean(done),
      p_branch_id: cleanBid || null
    });
    if (error) throw new Error(error.message);
    if (!data?.ok) throw new Error(data?.error || 'チェックの保存に失敗しました');

    if (reqSeq === __dsbCheckSeqMap.get(targetSeqKey)) {
      if (cleanType === 'event' && targetHolder && data.daySchedule) {
        targetHolder.daySchedule = data.daySchedule;
        if (data.updatedAt) targetHolder.updatedAt = String(data.updatedAt);
      } else if (cleanType === 'plan' && targetHolder && data.daySchedule) {
        targetHolder.day_schedule = data.daySchedule;
        if (data.updatedAt) targetHolder.updated_at = String(data.updatedAt);
      }
      const y2 = window.scrollY;
      renderView();
      window.scrollTo(0, y2);
    }
  } catch (err) {
    if (cleanType === 'event' && targetHolder?.daySchedule) applyLocalToggle(targetHolder.daySchedule, !done);
    if (cleanType === 'plan' && targetHolder?.day_schedule) applyLocalToggle(targetHolder.day_schedule, !done);
    const yErr = window.scrollY;
    renderView();
    window.scrollTo(0, yErr);
    const msg = String(err?.message || err);
    if (/toggle_day_schedule_task_check|does not exist|schema cache/i.test(msg)) {
      showToast('先に Supabase SQL Editor で v20.80 マイグレーションを実行してください', 'error');
    } else {
      showToast(`チェック更新エラー：${msg}`, 'error');
    }
  } finally {
    __dsbCheckInFlightKeys.delete(checkLockKey);
  }
}

function bindDayScheduleCheckActions(scopeEl = document) {
  if (!scopeEl) return;
  scopeEl.querySelectorAll('.ds-live-task-chk').forEach(chk => {
    if (chk.dataset.boundDsLiveChk) return;
    chk.dataset.boundDsLiveChk = '1';
    chk.addEventListener('change', () => {
      toggleDayScheduleCheckRemote({
        targetType: chk.dataset.dsChkType || 'event',
        targetId: chk.dataset.dsChkTid || '',
        rowId: chk.dataset.dsChkRid || '',
        branchId: chk.dataset.dsChkBid || '',
        checkId: chk.dataset.dsChkCid || '',
        done: Boolean(chk.checked)
      });
    });
  });
}

function hasEventDaySchedule(ev) {
  const ds = ev?.daySchedule;
  if (!ds || typeof ds !== 'object') return false;
  return Boolean(
    (Array.isArray(ds.timeline) && ds.timeline.length > 0) ||
    (Array.isArray(ds.program?.items) && ds.program.items.length > 0) ||
    (Array.isArray(ds.stageMaps) && ds.stageMaps.length > 0) ||
    (Array.isArray(ds.roles) && ds.roles.length > 0) ||
    (Array.isArray(ds.packing) && ds.packing.length > 0) ||
    String(ds.gatherTime || '').trim() ||
    String(ds.mustArriveTime || '').trim() ||
    String(ds.stageTime || '').trim() ||
    String(ds.routeMemo?.summary || '').trim() ||
    String(ds.belongings || '').trim()
  );
}
window.hasEventDaySchedule = hasEventDaySchedule;

function hasPlanDaySchedule(dp) {
  const ds = dp?.day_schedule;
  if (!ds || typeof ds !== 'object' || Array.isArray(ds)) return false;
  return Boolean(
    (Array.isArray(ds.timeline) && ds.timeline.length > 0) ||
    String(ds.gatherTime || '').trim() ||
    String(ds.mustArriveTime || '').trim() ||
    String(ds.stageTime || '').trim() ||
    String(ds.routeMemo?.summary || '').trim() ||
    String(ds.belongings || '').trim()
  );
}
window.hasPlanDaySchedule = hasPlanDaySchedule;

function normalizePlanDaySchedule(dp, dateIso = '') {
  const cleanDate = String(dateIso || dp?.date || '').slice(0, 10);
  const raw = (dp?.day_schedule && typeof dp.day_schedule === 'object' && !Array.isArray(dp.day_schedule))
    ? dp.day_schedule
    : {};
  const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(cleanDate, dp)
    : { venueObj: null, venueName: '', calendarItem: null };
  const dpVenueObj = dp?.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null;
  const dpVenueIsSchoolInternal = Boolean(
    dpVenueObj &&
    typeof SCHOOL_INTERNAL_VENUE_RE !== 'undefined' &&
    SCHOOL_INTERNAL_VENUE_RE.test(String(dpVenueObj.name || ''))
  );
  const vObj = extInfo.venueObj || ((!extInfo.isProject || !dpVenueIsSchoolInternal) ? dpVenueObj : null);
  const venueName = String(vObj?.name || extInfo.venueName || '').trim();
  const venueDest = String(vObj?.address ? `${venueName} ${vObj.address}` : venueName).trim();
  const stationHint = extractStationHintFromVenue(vObj, venueName);
  const cp = (raw.calcParams && typeof raw.calcParams === 'object') ? raw.calcParams : {};
  const rm = (raw.routeMemo && typeof raw.routeMemo === 'object') ? raw.routeMemo : {};
  const defOrigin = getDefaultClubOriginPlace();

  const calStart = (!extInfo.calendarItem?.is_all_day && extInfo.calendarItem?.start_time) ? String(extInfo.calendarItem.start_time).trim() : '';
  const calEnd = (!extInfo.calendarItem?.is_all_day && extInfo.calendarItem?.end_time) ? String(extInfo.calendarItem.end_time).trim() : '';
  const pStart = extInfo.isProject
    ? String(calStart || dp?.practice_start || '').trim()
    : String(dp?.practice_start || calStart || '').trim();
  const pEnd = extInfo.isProject
    ? String(calEnd || dp?.practice_end || '').trim()
    : String(dp?.practice_end || calEnd || '').trim();
  const sMin = parseDayHm(pStart);
  const eMin = parseDayHm(pEnd);
  const defaultPerfMin = (sMin !== null && eMin !== null && eMin > sMin) ? Math.min(600, Math.max(30, eMin - sMin)) : 180;

  const numOr = (val, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 && n <= 600 ? Math.round(n) : fallback;
  };

  return {
    status: raw.status === 'draft' ? 'draft' : 'published',
    originPlace: String(raw.originPlace ?? defOrigin).trim(),
    destinationPlace: String(raw.destinationPlace ?? (venueDest || venueName)).trim(),
    transitToStation: String(raw.transitToStation ?? stationHint).trim(),
    gatherTime: String(raw.gatherTime || '').trim(),
    gatherPlace: String(raw.gatherPlace || '').trim(),
    openTime: String(raw.openTime || '').trim(),
    mustArriveTime: String(raw.mustArriveTime || '').trim(),
    mustArrivePlace: String(raw.mustArrivePlace || (venueName ? `${venueName} 入館口・受付` : '')).trim(),
    stageTime: String(raw.stageTime || pStart || '').trim(),
    dismissTime: String(raw.dismissTime || '').trim(),
    dismissPlace: String(raw.dismissPlace || '').trim(),
    calcParams: {
      anchorMode: cp.anchorMode === 'arrive' ? 'arrive' : 'stage',
      travelMin: numOr(cp.travelMin, 40),
      walkBufferMin: numOr(cp.walkBufferMin, 15),
      gatherLeadMin: numOr(cp.gatherLeadMin, 10),
      checkinDressMin: numOr(cp.checkinDressMin, 15),
      rehearsalMin: numOr(cp.rehearsalMin, 0),
      stageWaitMin: numOr(cp.stageWaitMin, 0),
      stagePerfMin: numOr(cp.stagePerfMin, defaultPerfMin),
      afterStageMin: numOr(cp.afterStageMin, 20)
    },
    routeMemo: {
      summary: String(rm.summary || '').trim(),
      fare: String(rm.fare || '').trim(),
      routeUrl: typeof safeHttpUrl === 'function' ? safeHttpUrl(rm.routeUrl || '') : ''
    },
    routeSegments: normalizeRouteSegments(raw.routeSegments),
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.map((row, idx) => ({
          id: String(row?.id || `dst_${idx + 1}`),
          time: String(row?.time || '').trim(),
          endTime: String(row?.endTime || '').trim(),
          title: String(row?.title || '').trim(),
          place: String(row?.place || '').trim(),
          staff: String(row?.staff || '').trim(),
          note: String(row?.note || '').trim(),
          kind: String(row?.kind || 'normal'),
          done: Boolean(row?.done),
          doneBy: String(row?.doneBy || '').trim(),
          doneAt: String(row?.doneAt || '').trim(),
          checks: normalizeDayTimelineChecks(row?.checks, `dstc_${idx + 1}`),
          branches: Array.isArray(row?.branches)
            ? row.branches
                .filter(b => b && typeof b === 'object')
                .map((b, bIdx) => ({
                  id: String(b.id || `dstb_${idx + 1}_${bIdx + 1}`),
                  groupLabel: String(b.groupLabel || '').trim() || `グループ${bIdx + 1}`,
                  title: String(b.title || '').trim(),
                  place: String(b.place || '').trim(),
                  note: String(b.note || '').trim(),
                  done: Boolean(b.done),
                  doneBy: String(b.doneBy || '').trim(),
                  doneAt: String(b.doneAt || '').trim(),
                  checks: normalizeDayTimelineChecks(b.checks, `dstbc_${idx + 1}_${bIdx + 1}`)
                }))
            : []
        }))
      : [],
    program: typeof normalizeConcertProgram === 'function'
      ? normalizeConcertProgram(raw.program)
      : (raw.program && typeof raw.program === 'object' ? raw.program : { startTime: '13:30', items: [] }),
    stageMaps: typeof normalizeConcertStageMaps === 'function'
      ? normalizeConcertStageMaps(raw.stageMaps)
      : (Array.isArray(raw.stageMaps) ? raw.stageMaps : []),
    roles: typeof normalizeConcertRoles === 'function'
      ? normalizeConcertRoles(raw.roles)
      : (Array.isArray(raw.roles) ? raw.roles : []),
    packing: typeof normalizeConcertPacking === 'function'
      ? normalizeConcertPacking(raw.packing)
      : (Array.isArray(raw.packing) ? raw.packing : []),
    belongings: String(raw.belongings || '').trim(),
    attire: String(raw.attire || '').trim(),
    precautions: String(raw.precautions || '').trim(),
    updatedByName: String(raw.updatedByName || ''),
    updatedAt: String(raw.updatedAt || '')
  };
}
window.normalizePlanDaySchedule = normalizePlanDaySchedule;

function normalizeEventDaySchedule(ev) {
  const raw = (ev?.daySchedule && typeof ev.daySchedule === 'object' && !Array.isArray(ev.daySchedule))
    ? ev.daySchedule
    : {};
  const vObj = ev?.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(vObj?.name || ev?.venue || '').trim();
  const venueDest = String(vObj?.address ? `${venueName} ${vObj.address}` : venueName).trim();
  const stationHint = extractStationHintFromVenue(vObj, venueName);
  const cp = (raw.calcParams && typeof raw.calcParams === 'object') ? raw.calcParams : {};
  const rm = (raw.routeMemo && typeof raw.routeMemo === 'object') ? raw.routeMemo : {};
  const defOrigin = getDefaultClubOriginPlace();

  const numOr = (val, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 && n <= 600 ? Math.round(n) : fallback;
  };

  return {
    status: raw.status === 'draft' ? 'draft' : 'published',
    originPlace: String(raw.originPlace ?? defOrigin).trim(),
    destinationPlace: String(raw.destinationPlace ?? (venueDest || venueName)).trim(),
    transitToStation: String(raw.transitToStation ?? stationHint).trim(),
    gatherTime: String(raw.gatherTime || '').trim(),
    gatherPlace: String(raw.gatherPlace || '').trim(),
    openTime: String(raw.openTime || '').trim(),
    mustArriveTime: String(raw.mustArriveTime || '').trim(),
    mustArrivePlace: String(raw.mustArrivePlace || (venueName ? `${venueName} 受付` : '')).trim(),
    stageTime: String(raw.stageTime || '').trim(),
    dismissTime: String(raw.dismissTime || '').trim(),
    dismissPlace: String(raw.dismissPlace || '').trim(),
    calcParams: {
      anchorMode: cp.anchorMode === 'arrive' ? 'arrive' : 'stage',
      travelMin: numOr(cp.travelMin, DEFAULT_DAY_CALC_PARAMS.travelMin),
      walkBufferMin: numOr(cp.walkBufferMin, DEFAULT_DAY_CALC_PARAMS.walkBufferMin),
      gatherLeadMin: numOr(cp.gatherLeadMin, DEFAULT_DAY_CALC_PARAMS.gatherLeadMin),
      checkinDressMin: numOr(cp.checkinDressMin, DEFAULT_DAY_CALC_PARAMS.checkinDressMin),
      rehearsalMin: numOr(cp.rehearsalMin, DEFAULT_DAY_CALC_PARAMS.rehearsalMin),
      stageWaitMin: numOr(cp.stageWaitMin, DEFAULT_DAY_CALC_PARAMS.stageWaitMin),
      stagePerfMin: numOr(cp.stagePerfMin, DEFAULT_DAY_CALC_PARAMS.stagePerfMin),
      afterStageMin: numOr(cp.afterStageMin, DEFAULT_DAY_CALC_PARAMS.afterStageMin)
    },
    routeMemo: {
      summary: String(rm.summary || '').trim(),
      fare: String(rm.fare || '').trim(),
      routeUrl: typeof safeHttpUrl === 'function' ? safeHttpUrl(rm.routeUrl || '') : ''
    },
    routeSegments: normalizeRouteSegments(raw.routeSegments),
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.map((row, idx) => ({
          id: String(row?.id || `dst_${idx + 1}`),
          time: String(row?.time || '').trim(),
          endTime: String(row?.endTime || '').trim(),
          title: String(row?.title || '').trim(),
          place: String(row?.place || '').trim(),
          staff: String(row?.staff || '').trim(),
          note: String(row?.note || '').trim(),
          kind: String(row?.kind || 'normal'),
          done: Boolean(row?.done),
          doneBy: String(row?.doneBy || '').trim(),
          doneAt: String(row?.doneAt || '').trim(),
          checks: normalizeDayTimelineChecks(row?.checks, `dstc_${idx + 1}`),
          branches: Array.isArray(row?.branches)
            ? row.branches
                .filter(b => b && typeof b === 'object')
                .map((b, bIdx) => ({
                  id: String(b.id || `dstb_${idx + 1}_${bIdx + 1}`),
                  groupLabel: String(b.groupLabel || '').trim() || `グループ${bIdx + 1}`,
                  title: String(b.title || '').trim(),
                  place: String(b.place || '').trim(),
                  note: String(b.note || '').trim(),
                  done: Boolean(b.done),
                  doneBy: String(b.doneBy || '').trim(),
                  doneAt: String(b.doneAt || '').trim(),
                  checks: normalizeDayTimelineChecks(b.checks, `dstbc_${idx + 1}_${bIdx + 1}`)
                }))
            : []
        }))
      : [],
    program: typeof normalizeConcertProgram === 'function'
      ? normalizeConcertProgram(raw.program)
      : (raw.program && typeof raw.program === 'object' ? raw.program : { startTime: '13:30', items: [] }),
    stageMaps: typeof normalizeConcertStageMaps === 'function'
      ? normalizeConcertStageMaps(raw.stageMaps)
      : (Array.isArray(raw.stageMaps) ? raw.stageMaps : []),
    roles: typeof normalizeConcertRoles === 'function'
      ? normalizeConcertRoles(raw.roles)
      : (Array.isArray(raw.roles) ? raw.roles : []),
    packing: typeof normalizeConcertPacking === 'function'
      ? normalizeConcertPacking(raw.packing)
      : (Array.isArray(raw.packing) ? raw.packing : []),
    belongings: String(raw.belongings || '').trim(),
    attire: String(raw.attire || '').trim(),
    precautions: String(raw.precautions || '').trim(),
    updatedByName: String(raw.updatedByName || ''),
    updatedAt: String(raw.updatedAt || '')
  };
}
window.normalizeEventDaySchedule = normalizeEventDaySchedule;

function fmtDayHm(totalMin) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseDayHm(hm) {
  const m = String(hm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return h * 60 + mi;
}

function normalizeRouteSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  return rawSegments
    .filter(seg => seg && typeof seg === 'object')
    .map((seg, idx) => ({
      id: String(seg.id || `rseg_${idx + 1}`),
      label: String(seg.label || '').trim(),
      from: String(seg.from || '').trim(),
      to: String(seg.to || '').trim(),
      transit: String(seg.transit || '').trim(),
      depTime: String(seg.depTime || '').trim(),
      arrTime: String(seg.arrTime || '').trim(),
      fare: String(seg.fare || '').trim(),
      note: String(seg.note || '').trim(),
      url: typeof safeHttpUrl === 'function' ? safeHttpUrl(seg.url || '') : (/^https?:\/\//i.test(String(seg.url || '').trim()) ? String(seg.url).trim() : '')
    }))
    .filter(seg => Boolean(seg.label || seg.from || seg.to || seg.transit || seg.depTime || seg.arrTime || seg.fare || seg.note || seg.url));
}
if (typeof window !== 'undefined') window.normalizeRouteSegments = normalizeRouteSegments;

function parseLegacyRouteSummaryLines(summary, fare = '') {
  const raw = String(summary || '').trim();
  const fareRaw = String(fare || '').trim();
  if (!raw && !fareRaw) return [];
  const normalizeText = s => String(s || '').replace(/\r\n?/g, '\n').trim();
  const base = normalizeText(raw);
  let chunks = [];
  if (base) {
    if (base.includes('\n')) {
      chunks = base.split('\n');
    } else if (/【[^】]{1,12}】/.test(base)) {
      chunks = base.split(/(?=\s*[／/|｜・;；]?\s*【[^】]{1,12}】)/).map(s => s.replace(/^\s*[／/|｜・;；]+\s*/, ''));
    } else if (/(?:^|[／/|｜;；]\s*)(?:行き|往路|帰り|復路|移動|途中|帰路)\s*[:：]/.test(base)) {
      chunks = base.split(/\s*[／/|｜;；]\s*(?=(?:行き|往路|帰り|復路|移動|途中|帰路)\s*[:：])/);
    } else if (base.includes(' ／ ')) {
      chunks = base.split(/\s+／\s+/);
    } else {
      chunks = [base];
    }
  }
  const lines = chunks.map(c => c.trim()).filter(Boolean).map(line => {
    let label = '';
    let body = line;
    const bracketMatch = body.match(/^【([^】]{1,16})】\s*(.*)$/);
    if (bracketMatch) {
      label = bracketMatch[1].trim();
      body = bracketMatch[2].trim();
    } else {
      const colonMatch = body.match(/^(行き|往路|帰り|復路|帰路|途中移動|途中|移動\d*|乗り換え|乗換|区間\d*)\s*[:：]\s*(.*)$/);
      if (colonMatch) {
        label = colonMatch[1].trim();
        body = colonMatch[2].trim();
      }
    }
    return { label, text: body || line };
  });
  return lines;
}
if (typeof window !== 'undefined') window.parseLegacyRouteSummaryLines = parseLegacyRouteSummaryLines;

function parseFareNumber(fareStr) {
  const s = String(fareStr || '').replace(/,/g, '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  const m = s.match(/(\d+)\s*円?/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 200000 ? n : null;
}

function formatRouteSegmentsSummary(segments) {
  const list = normalizeRouteSegments(segments);
  if (!list.length) return { summary: '', fare: '' };
  const summaryParts = list.map(seg => {
    const prefix = seg.label ? `【${seg.label}】` : '';
    const path = [seg.from, seg.to].filter(Boolean).join(' → ');
    const time = (seg.depTime || seg.arrTime) ? `${seg.depTime || ''}${seg.arrTime ? `〜${seg.arrTime}` : ''}` : '';
    const details = [path, time, seg.transit, seg.note].filter(Boolean).join(' ');
    return `${prefix}${details}`.trim();
  }).filter(Boolean);

  let fareText = '';
  const fareNums = list.map(s => parseFareNumber(s.fare));
  const hasAnyFare = list.some(s => String(s.fare || '').trim());
  if (hasAnyFare) {
    if (list.length === 1) {
      fareText = String(list[0].fare || '').trim();
    } else if (fareNums.every(n => n !== null)) {
      const total = fareNums.reduce((a, b) => a + b, 0);
      fareText = `計 ${total.toLocaleString('ja-JP')}円`;
    } else {
      fareText = list.map(s => s.fare ? `${s.label ? `${s.label}:` : ''}${s.fare}` : '').filter(Boolean).join(' / ');
    }
  }
  return { summary: summaryParts.join(' ／ '), fare: fareText };
}
if (typeof window !== 'undefined') window.formatRouteSegmentsSummary = formatRouteSegmentsSummary;

function computeRouteSegmentsFareSummary(segments) {
  const list = normalizeRouteSegments(segments);
  if (list.length < 2) return '';
  const nums = list.map(s => parseFareNumber(s.fare));
  if (!nums.some(n => n !== null)) return '';
  if (nums.every(n => n !== null)) {
    const sum = nums.reduce((a, b) => a + b, 0);
    return `運賃合計目安：${sum.toLocaleString('ja-JP')}円`;
  }
  return '';
}

function renderDayScheduleRouteBoxHTML(ds, { links = {}, arriveTargetHm = '', venueName = '', dateIso = '' } = {}) {
  const segs = normalizeRouteSegments(ds?.routeSegments);
  const legacyLines = !segs.length ? parseLegacyRouteSummaryLines(ds?.routeMemo?.summary, ds?.routeMemo?.fare) : [];
  const hasLegacyFare = !segs.length && Boolean(ds?.routeMemo?.fare);
  const hasRouteUrl = Boolean(ds?.routeMemo?.routeUrl);
  const hasGoogle = Boolean(links?.googleUrl);
  const hasYahoo = Boolean(ds?.originPlace && (ds?.transitToStation || venueName) && links?.yahooUrl);
  if (!segs.length && !legacyLines.length && !hasLegacyFare && !hasRouteUrl && !hasGoogle && !hasYahoo) return '';

  const totalFareNote = segs.length ? computeRouteSegmentsFareSummary(segs) : '';
  const segLabelCls = lbl => {
    if (/行き|往路/.test(lbl)) return 'bg-indigo-600 text-white';
    if (/帰り|復路|帰路/.test(lbl)) return 'bg-emerald-700 text-white';
    if (/途中|移動|乗換/.test(lbl)) return 'bg-sky-600 text-white';
    return 'bg-slate-700 text-white';
  };

  return `
    <div class="px-2.5 py-2.5 rounded-xl bg-white border border-sky-200 space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-extrabold text-sky-950">🚃 移動経路・運賃${segs.length > 1 ? `（${segs.length}区間）` : ''}</span>
        ${totalFareNote
          ? `<span class="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-950 text-[10px] font-extrabold">💰 ${esc(totalFareNote)}</span>`
          : (hasLegacyFare ? `<span class="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-950 text-[10px] font-extrabold">💰 ${esc(ds.routeMemo.fare)}</span>` : '')}
      </div>

      ${segs.length ? `
        <ol class="space-y-1.5">
          ${segs.map((seg, idx) => {
            const segLinks = (seg.from || seg.to)
              ? buildTransitSearchLinks({ origin: seg.from, destination: seg.to, stationDest: seg.to, dateIso, arriveTimeHm: seg.arrTime || arriveTargetHm })
              : null;
            const segMapUrl = seg.url || (segLinks?.googleUrl || '');
            const routeTitle = (seg.from && seg.to) ? `${seg.from} → ${seg.to}` : (seg.from || seg.to || seg.transit || `区間 ${idx + 1}`);
            return `
              <li class="p-2 rounded-xl bg-sky-50/60 border border-sky-200/80 space-y-1">
                <div class="flex items-start justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-1.5 flex-wrap min-w-0">
                    ${seg.label ? `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${segLabelCls(seg.label)}">${esc(seg.label)}</span>` : `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold bg-slate-200 text-slate-700 shrink-0">${idx + 1}</span>`}
                    <span class="text-xs font-extrabold text-slate-900 break-words">${esc(routeTitle)}</span>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0 flex-wrap">
                    ${(seg.depTime || seg.arrTime) ? `<span class="px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[10px] font-extrabold text-slate-800">${esc(seg.depTime || '--:--')}${seg.arrTime ? `〜${esc(seg.arrTime)}` : ''}</span>` : ''}
                    ${seg.fare ? `<span class="px-1.5 py-0.5 rounded bg-white border border-sky-200 text-[10px] font-extrabold text-sky-900">💰 ${esc(seg.fare)}</span>` : ''}
                  </div>
                </div>
                ${(seg.transit || seg.note || segMapUrl) ? `
                  <div class="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-700">
                    <p class="break-words leading-snug min-w-0 flex-1">${[seg.transit, seg.note].filter(Boolean).map(esc).join(' ／ ')}</p>
                    ${segMapUrl ? `<a href="${esc(segMapUrl)}" target="_blank" rel="noopener noreferrer" class="px-2 py-0.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold shrink-0">${seg.url ? '🔗 ルート ↗' : '🗺️ 地図 ↗'}</a>` : ''}
                  </div>
                ` : ''}
              </li>
            `;
          }).join('')}
        </ol>
      ` : (legacyLines.length ? `
        <div class="space-y-1.5">
          ${legacyLines.map(ln => `
            <div class="px-2.5 py-1.5 rounded-xl bg-sky-50/60 border border-sky-200/80 flex items-start gap-2">
              ${ln.label ? `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 mt-0.5 ${segLabelCls(ln.label)}">${esc(ln.label)}</span>` : '<span class="text-sky-600 font-extrabold shrink-0 mt-0.5">•</span>'}
              <p class="text-xs font-bold text-slate-800 break-words leading-relaxed min-w-0 flex-1">${esc(ln.text)}</p>
            </div>
          `).join('')}
        </div>
      ` : '')}

      ${(hasRouteUrl || hasGoogle || hasYahoo) ? `
        <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
          ${hasRouteUrl ? `
            <a href="${esc(ds.routeMemo.routeUrl)}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
              🔗 指定ルート ↗
            </a>
          ` : ''}
          ${hasGoogle ? `
            <a href="${esc(links.googleUrl)}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
              🗺️ マップ経路 ↗
            </a>
          ` : ''}
          ${hasYahoo ? `
            <a href="${esc(links.yahooUrl)}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[10px] font-extrabold">
              🚃 Yahoo!乗換(${esc(arriveTargetHm)}着) ↗
            </a>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function renderDayScheduleRoutePrintHTML(ds) {
  const segs = normalizeRouteSegments(ds?.routeSegments);
  if (segs.length) {
    const totalNote = computeRouteSegmentsFareSummary(segs);
    const rowsHtml = segs.map((seg, idx) => {
      const path = (seg.from && seg.to) ? `${seg.from} → ${seg.to}` : (seg.from || seg.to || '');
      const time = (seg.depTime || seg.arrTime) ? `${seg.depTime || ''}${seg.arrTime ? `〜${seg.arrTime}` : ''}` : '';
      return `<div style="margin-top:${idx === 0 ? 0 : 3}px;"><strong>${esc(seg.label || `区間${idx + 1}`)}</strong>：${esc([path, time, seg.transit, seg.note].filter(Boolean).join(' ／ '))}${seg.fare ? `［${esc(seg.fare)}］` : ''}</div>`;
    }).join('');
    return `
      <tr>
        <th class="ap-th">移動経路・運賃</th>
        <td class="ap-td" colspan="3">${rowsHtml}${totalNote ? `<div class="ap-subtext" style="margin-top:2px;">${esc(totalNote)}</div>` : ''}</td>
      </tr>
    `;
  }
  const legacyLines = parseLegacyRouteSummaryLines(ds?.routeMemo?.summary, ds?.routeMemo?.fare);
  if (!legacyLines.length && !ds?.routeMemo?.fare) return '';
  const bodyHtml = legacyLines.map((ln, idx) =>
    `<div style="margin-top:${idx === 0 ? 0 : 2}px;">${ln.label ? `<strong>【${esc(ln.label)}】</strong>` : ''}${esc(ln.text)}</div>`
  ).join('');
  return `
    <tr>
      <th class="ap-th">移動経路・運賃</th>
      <td class="ap-td" colspan="3">${bodyHtml}${ds.routeMemo?.fare ? `<div class="ap-subtext" style="margin-top:2px;">交通費：${esc(ds.routeMemo.fare)}</div>` : ''}</td>
    </tr>
  `;
}

/**
 * Googleマップ経路検索・Yahoo!乗換案内（到着時刻指定）・ジョルダン（到着時刻指定）URLを生成
 */
function buildTransitSearchLinks({ origin, destination, stationDest, dateIso, arriveTimeHm }) {
  const cleanOrigin = String(origin || '').trim();
  const cleanDest = String(destination || stationDest || '').trim();
  const cleanStation = String(stationDest || destination || '').trim();

  const fallbackIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const dMatch = String(dateIso || fallbackIso).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
    || fallbackIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const y = dMatch ? dMatch[1] : String(new Date().getFullYear());
  const mo = dMatch ? dMatch[2] : '04';
  const d = dMatch ? dMatch[3] : '01';

  const tMin = parseDayHm(arriveTimeHm);
  const hh = tMin !== null ? String(Math.floor(tMin / 60)).padStart(2, '0') : '09';
  const mm = tMin !== null ? tMin % 60 : 30;
  const m1 = Math.floor(mm / 10);
  const m2 = mm % 10;

  const googleUrl = cleanDest
    ? `https://www.google.com/maps/dir/?api=1&${cleanOrigin ? `origin=${encodeURIComponent(cleanOrigin)}&` : ''}destination=${encodeURIComponent(cleanDest)}&travelmode=transit`
    : '';

  const yahooUrl = (cleanOrigin && cleanStation)
    ? `https://transit.yahoo.co.jp/search/result?from=${encodeURIComponent(cleanOrigin)}&to=${encodeURIComponent(cleanStation)}&y=${y}&m=${mo}&d=${d}&hh=${hh}&m1=${m1}&m2=${m2}&type=4&ticket=ic`
    : `https://transit.yahoo.co.jp/`;

  const jorudanUrl = (cleanOrigin && cleanStation)
    ? `https://www.jorudan.co.jp/norikae/cgi/nori.cgi?eki1=${encodeURIComponent(cleanOrigin)}&eki2=${encodeURIComponent(cleanStation)}&Dyy=${y}&Dmm=${Number(mo)}&Ddd=${Number(d)}&Dhh=${Number(hh)}&Dmn1=${m1}&Dmn2=${m2}&Cway=1`
    : `https://www.jorudan.co.jp/norikae/`;

  return { googleUrl, yahooUrl, jorudanUrl, hh, mmStr: `${m1}${m2}` };
}
window.buildTransitSearchLinks = buildTransitSearchLinks;

function renderDaySchedulePrintCheckListHTML(chks, parentWho = '') {
  if (typeof renderConcertPrintCheckListHTML === 'function') {
    return renderConcertPrintCheckListHTML(chks, { showAssignee: true, parentAssignee: parentWho });
  }
  const list = Array.isArray(chks)
    ? chks.map(c => ({ ...c, text: String(c?.text || '').trim() })).filter(c => c.text)
    : [];
  if (!list.length) return '';
  return `<div style="margin-top:4px;padding-top:3px;border-top:1px dashed var(--color-ink-faint,#64748b);font-weight:500;">${list.map(c => `<div style="display:flex;align-items:flex-start;gap:6px;font-size:9px;line-height:1.42;color:var(--color-ink,#0f172a);margin-top:2px;"><span style="width:11px;height:11px;border:1.2pt solid var(--color-ink-sub,#334155);border-radius:1.5px;flex-shrink:0;margin-top:1.5px;display:inline-block;background:${c.done ? 'var(--color-border,#e2e8f0)' : 'var(--color-surface,#ffffff)'};"></span><span style="flex:1 1 auto;min-width:0;word-break:break-word;">${esc(c.text)}${c.assignee && c.assignee !== parentWho ? `<span style="display:inline-block;margin-left:4px;padding:0 4px;border-radius:2px;background:var(--color-border,#e2e8f0);border:1px solid var(--color-ink,#0f172a);color:var(--color-ink,#0f172a);font-size:7.8px;font-weight:800;white-space:nowrap;">${esc(c.assignee)}</span>` : ''}</span></div>`).join('')}</div>`;
}

/**
 * 当日しおりの印刷／PDF保存用ウィンドウ出力
 */
function printEventDayScheduleSheet(ev) {
  if (!ev) return;
  const ds = normalizeEventDaySchedule(ev);
  const hasConcertExtras = Boolean(
    (Array.isArray(ds.program?.items) && ds.program.items.length > 0) ||
    (Array.isArray(ds.stageMaps) && ds.stageMaps.length > 0) ||
    (Array.isArray(ds.roles) && ds.roles.length > 0) ||
    (Array.isArray(ds.packing) && ds.packing.length > 0) ||
    ev.eventType === 'concert'
  );
  if (hasConcertExtras && typeof openConcertPrintModal === 'function') {
    openConcertPrintModal(ev, ds);
    return;
  }
  const vObj = ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(vObj?.name || ev.venue || '未定');
  const songs = typeof getEventSongs === 'function' ? getEventSongs(ev) : [];

  const sheetHtml = `
    <div class="ap-print-sheet">
      <div class="ap-header">
        <div class="ap-header-top">
          <span>合唱部 当日行動予定表（しおり）</span>
          <span>期日：${esc(formatJPDate(ev.date))}</span>
        </div>
        <h1 class="ap-title">${esc(ev.name)}　当日スケジュール</h1>
      </div>

      <table class="ap-table ap-meta-table">
        <tbody>
          <tr>
            <th class="ap-th" style="width:14%;">会場</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(venueName)}${vObj?.access_info ? `<div class="ap-subtext">${esc(vObj.access_info)}</div>` : ''}</td>
            <th class="ap-th" style="width:14%;">集合</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(ds.gatherTime || '未定')}　${esc(ds.gatherPlace || '')}</td>
          </tr>
          <tr>
            <th class="ap-th">本番出演</th>
            <td class="ap-td ap-font-bold">${esc(ds.stageTime || '—')}</td>
            <th class="ap-th">解散予定</th>
            <td class="ap-td">${esc(ds.dismissTime || '—')} ${esc(ds.dismissPlace ? `(${ds.dismissPlace})` : '')}</td>
          </tr>
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare || (Array.isArray(ds.routeSegments) && ds.routeSegments.length)) ? renderDayScheduleRoutePrintHTML(ds) : ''}
        </tbody>
      </table>

      ${ds.timeline.length ? `
        <div class="ap-section">
          <h3 class="ap-h3">1. 当日タイムスケジュール</h3>
          <table class="ap-table">
            <thead>
              <tr>
                <th class="ap-th" style="width:16%;">時刻</th>
                <th class="ap-th" style="width:34%;">行動・内容</th>
                <th class="ap-th" style="width:24%;">場所</th>
                <th class="ap-th" style="width:26%;">備考・注意点</th>
              </tr>
            </thead>
            <tbody>
              ${ds.timeline.map(r => {
                const brs = Array.isArray(r.branches) ? r.branches : [];
                const fmtPrintChks = renderDaySchedulePrintCheckListHTML;
                if (brs.length > 0) {
                  return brs.map((br, bIdx) => `
                    <tr class="ap-avoid-break">
                      <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}${bIdx === 0 ? '<div class="ap-subtext">同時並行</div>' : ''}</td>
                      <td class="ap-td ap-font-bold">${esc(br.title || br.groupLabel)}${fmtPrintChks(br.checks, br.groupLabel)}</td>
                      <td class="ap-td">${esc(br.place || '—')}</td>
                      <td class="ap-td"><strong>${esc(br.groupLabel)}</strong>${br.note ? `<br>${esc(br.note)}` : ''}</td>
                    </tr>
                  `).join('');
                }
                return `
                  <tr class="ap-avoid-break">
                    <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}</td>
                    <td class="ap-td ap-font-bold">${esc(r.title)}${fmtPrintChks(r.checks, r.staff || '')}</td>
                    <td class="ap-td">${esc(r.place || '—')}</td>
                    <td class="ap-td">${esc(r.note || r.staff || '—')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}

      <div class="ap-section ap-avoid-break">
        <h3 class="ap-h3">2. 持ち物・服装・注意事項</h3>
        <table class="ap-table">
          <tbody>
            <tr>
              <th class="ap-th" style="width:18%;">持ち物</th>
              <td class="ap-td">${esc(ds.belongings || '（未入力）').replace(/\n/g, '<br>')}</td>
            </tr>
            ${ds.attire ? `
              <tr>
                <th class="ap-th">服装・身だしなみ</th>
                <td class="ap-td">${esc(ds.attire).replace(/\n/g, '<br>')}</td>
              </tr>
            ` : ''}
            ${ds.precautions ? `
              <tr>
                <th class="ap-th">注意事項・連絡</th>
                <td class="ap-td">${esc(ds.precautions).replace(/\n/g, '<br>')}</td>
              </tr>
            ` : ''}
            ${songs.length ? `
              <tr>
                <th class="ap-th">演奏曲</th>
                <td class="ap-td">${songs.map((s, i) => `${i + 1}. ${esc(s.title)}`).join(' ／ ')}</td>
              </tr>
            ` : ''}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (typeof printHtmlViaPrintRoot === 'function') {
    printHtmlViaPrintRoot(sheetHtml, `${ev.date}_${ev.name}_当日しおり`);
    return;
  }
  window.print();
}
window.printEventDayScheduleSheet = printEventDayScheduleSheet;

/**
 * 本番カード内の「当日スケジュール・経路・配布資料」セクション描画
 */
function rawUpdatedByMatch(rawDs, uid) {
  if (!rawDs || typeof rawDs !== 'object' || !uid) return false;
  return String(rawDs.updatedByUid || '') === String(uid);
}

function renderRichEventDayScheduleHTML(ev, isPast = false, opts = {}) {
  const hideQuickUpload = Boolean(opts?.hideQuickUpload);
  const files = Array.isArray(ev?.scheduleFiles) ? ev.scheduleFiles : [];
  const extUrl = String(ev?.scheduleUrl || '').trim();
  const canPublish = typeof canPublishDaySchedule === 'function' ? canPublishDaySchedule() : canManageEvents();
  const hasDs = hasEventDaySchedule(ev);
  const ds = normalizeEventDaySchedule(ev);
  const isDraftOnly = ds.status === 'draft';
  const isDraftAuthor = Boolean(currentUser?.id && rawUpdatedByMatch(ev?.daySchedule, currentUser.id));
  const canEditSchedule = Boolean(
    isActiveMemberProfile() &&
    profile?.is_approved &&
    canPublish
  );
  const canViewDraft = Boolean(canPublish || isDraftAuthor || canEditSchedule);

  if (!hasDs && !files.length && !extUrl && !canEditSchedule) return '';

  const vObj = ev?.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(vObj?.name || ev?.venue || '').trim();
  const arriveTargetHm = ds.mustArriveTime || (() => {
    const m = parseDayHm(ds.stageTime);
    return m !== null ? fmtDayHm(m - 60) : '09:30';
  })();
  const links = buildTransitSearchLinks({
    origin: ds.originPlace,
    destination: ds.destinationPlace || venueName,
    stationDest: ds.transitToStation || venueName,
    dateIso: ev.date,
    arriveTimeHm: arriveTargetHm
  });

  if (!ui.openEventTimelineIds) ui.openEventTimelineIds = {};
  const evChkStat = summarizeDayTimelineChecks(ds.timeline);
  const canCheckTasks = Boolean(profile?.is_approved && isActiveMemberProfile());
  const isNearEventDay = typeof daysUntil === 'function' && Math.abs(daysUntil(ev.date)) <= 1;
  const isTlOpen = ui.openEventTimelineIds[ev.id] !== undefined
    ? Boolean(ui.openEventTimelineIds[ev.id])
    : Boolean(evChkStat.total > 0 && isNearEventDay);

  const kindBadgeCls = k => {
    if (k === 'stage') return 'bg-amber-400 text-navy-950';
    if (k === 'bell') return 'bg-sky-200 text-navy-950';
    if (k === 'break') return 'bg-slate-200 text-slate-800';
    if (k === 'deadline') return 'bg-rose-100 text-rose-800';
    if (k === 'gather') return 'bg-indigo-600 text-white';
    if (k === 'move') return 'bg-sky-100 text-sky-900';
    if (k === 'rehearsal') return 'bg-emerald-100 text-emerald-900';
    return 'bg-slate-200 text-slate-700';
  };

  return `
    <div class="pt-2.5 border-t border-slate-100 space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
          <p class="text-xs font-extrabold text-slate-900">🗓️ 当日予定・経路</p>
          ${hasDs ? (isDraftOnly
            ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">下書き</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">公開中</span>') : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap shrink-0">
          ${hasDs ? `
            <button type="button" data-ev-print-day="${esc(ev.id)}"
              class="ev-print-day-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold">
              🖨️ しおり
            </button>
          ` : ''}
          ${canEditSchedule ? `
            <button type="button" data-ev-open-day-builder="${esc(ev.id)}"
              class="ev-open-day-builder-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
              ${hasDs ? '✏️ 編集' : '🗓️ 作成'}
            </button>
            ${hideQuickUpload ? '' : `
            <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold cursor-pointer">
              <span>📎 資料</span>
              <input type="file" accept="image/*,application/pdf" multiple data-ev-quick-upload="${esc(ev.id)}" class="ev-quick-upload-inp hidden">
            </label>
            `}
          ` : ''}
        </div>
      </div>

      ${hasDs && (!isDraftOnly || canViewDraft) ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <!-- ひと目サマリー（集合・本番・解散） -->
          <div class="grid grid-cols-3 gap-1.5">
            <div class="px-2.5 py-2 rounded-xl bg-white border border-indigo-200 min-w-0">
              <p class="text-[10px] font-extrabold text-indigo-700">⏰ 集合</p>
              <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.gatherTime || '未定')}</p>
              ${ds.gatherPlace ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(ds.gatherPlace)}</p>` : ''}
            </div>
            <div class="px-2.5 py-2 rounded-xl bg-white border border-amber-300 min-w-0">
              <p class="text-[10px] font-extrabold text-amber-900">🎤 本番</p>
              <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.stageTime || '—')}</p>
              ${venueName ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(venueName)}</p>` : ''}
            </div>
            <div class="px-2.5 py-2 rounded-xl bg-white border border-slate-200 min-w-0">
              <p class="text-[10px] font-extrabold text-slate-600">🏠 解散</p>
              <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.dismissTime || '—')}</p>
              ${ds.dismissPlace ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(ds.dismissPlace)}</p>` : ''}
            </div>
          </div>

          <!-- 経路メモ ＆ 1タップGoogleマップ/乗換案内 -->
          ${renderDayScheduleRouteBoxHTML(ds, { links, arriveTargetHm, venueName, dateIso: ev.date })}

          <!-- 時系列タイムライン＆持ち物（初期折りたたみで視認性向上、当日タスクあり時は進捗バー＆1タップ展開） -->
          ${renderDayTimelineCheckProgressHTML(ds.timeline)}
          ${(ds.timeline.length || ds.belongings || ds.attire || ds.precautions) ? `
            <div class="space-y-2">
              <button type="button" data-ev-toggle-tl="${esc(ev.id)}"
                class="ev-toggle-tl-btn w-full py-2 px-3 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-xs font-extrabold text-indigo-800 flex items-center justify-between gap-2 transition">
                <span>${isTlOpen ? '▲ 詳細タイムラインを閉じる' : `▼ 詳細タイムライン${evChkStat.total ? `・タスク(${evChkStat.done}/${evChkStat.total})` : '・持ち物'}${ds.timeline.length ? `（${ds.timeline.length}工程）` : ''}`}</span>
                <span class="text-xs text-slate-400 shrink-0">${isTlOpen ? '▲' : '›'}</span>
              </button>
              ${isTlOpen ? `
                ${ds.timeline.length ? `
                  <div class="space-y-1.5">
                    ${ds.timeline.map(r => {
                      const brs = Array.isArray(r.branches) ? r.branches : [];
                      if (brs.length > 0) {
                        return `
                          <div class="px-3 py-2.5 rounded-2xl bg-white border border-violet-200 space-y-1.5">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${kindBadgeCls(r.kind)}">
                                ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                              </span>
                              <span class="px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${brs.length}分岐</span>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              ${brs.map(br => `
                                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                                  <div class="flex items-center gap-1 flex-wrap">
                                    <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold">${esc(br.groupLabel)}</span>
                                    ${br.place ? `<span class="text-[10px] font-bold text-indigo-700">📍${esc(br.place)}</span>` : ''}
                                  </div>
                                  <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(br.title)}</p>
                                  ${br.note ? `<p class="text-xs text-slate-500 break-words">${esc(br.note)}</p>` : ''}
                                  ${renderDayTimelineChecksListHTML(br.checks, { targetType: 'event', targetId: ev.id, rowId: r.id, branchId: br.id, canCheck: canCheckTasks })}
                                </div>
                              `).join('')}
                            </div>
                          </div>
                        `;
                      }
                      const metaParts = [
                        r.place ? `📍${r.place}` : '',
                        r.staff ? `👤${r.staff}` : ''
                      ].filter(Boolean);
                      return `
                        <div class="px-3 py-2 rounded-2xl bg-white border border-slate-200 space-y-0.5">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${kindBadgeCls(r.kind)}">
                              ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                            </span>
                            ${metaParts.length ? `<span class="text-[11px] font-bold text-slate-500 truncate">${esc(metaParts.join(' ・ '))}</span>` : ''}
                          </div>
                          <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(r.title)}</p>
                          ${r.note ? `<p class="text-xs text-slate-500 break-words">${esc(r.note)}</p>` : ''}
                          ${renderDayTimelineChecksListHTML(r.checks, { targetType: 'event', targetId: ev.id, rowId: r.id, canCheck: canCheckTasks })}
                        </div>
                      `;
                    }).join('')}
                  </div>
                ` : ''}

                ${(ds.program?.items?.length || ds.stageMaps?.length || ds.roles?.length || ds.packing?.length) ? `
                  <div class="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
                    <div class="flex items-center gap-1.5 flex-wrap text-[10px] font-extrabold text-indigo-950">
                      <span>🎼 進行表パック：</span>
                      ${ds.program?.items?.length ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-indigo-200">プログラム ${ds.program.items.filter(x => x.rowType === 'item').length}曲</span>` : ''}
                      ${ds.stageMaps?.length ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-amber-300 text-amber-950">📐 舞台図 ${ds.stageMaps.length}枚</span>` : ''}
                      ${ds.roles?.length ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-indigo-200">係分担 ${ds.roles.length}係</span>` : ''}
                      ${ds.packing?.length ? `<span class="px-2 py-0.5 rounded-lg bg-white border border-indigo-200">積込 ${ds.packing.length}点</span>` : ''}
                    </div>
                    <button type="button" data-ev-print-day="${esc(ev.id)}"
                      class="ev-print-day-btn px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                      🖨️ シート印刷/PDF
                    </button>
                  </div>
                ` : ''}

                ${ds.stageMaps?.length ? `
                  <div class="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-1.5">
                    <p class="text-[10px] font-extrabold text-amber-950">📐 舞台図・立ち位置図（${ds.stageMaps.length}枚・タップで拡大）</p>
                    <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      ${ds.stageMaps.map(sm => {
                        const isPrivateSb = typeof isSupabaseStorageScheduleFile === 'function' && isSupabaseStorageScheduleFile(sm);
                        const imgUrl = typeof resolveConcertStageMapImageUrl === 'function' ? resolveConcertStageMapImageUrl(sm) : (isPrivateSb ? '' : (sm.thumbnailUrl || ''));
                        const signedAttr = isPrivateSb ? `data-smap-signed-id="${esc(sm.id)}" data-smap-bucket="${esc(sm.bucket || 'event-schedules')}" data-smap-path="${esc(sm.path || '')}" data-smap-url="${esc(sm.url || '')}" data-smap-mime="${esc(sm.mime || '')}" data-smap-name="${esc(sm.name || '')}"` : '';
                        return `
                          <a ${signedAttr} href="${esc(isPrivateSb ? '#' : (sm.url || imgUrl || '#'))}" target="_blank" rel="noopener noreferrer"
                            class="block p-1.5 rounded-xl bg-white border border-amber-200 hover:bg-amber-50 transition space-y-1">
                            ${imgUrl ? `
                              <div style="height:6rem;" class="w-full rounded-lg overflow-hidden bg-slate-50 border border-slate-100">
                                <img src="${esc(imgUrl)}" alt="${esc(sm.title || '舞台図')}" class="w-full h-full" style="object-fit:contain;">
                              </div>
                            ` : `
                              <div style="height:6rem;" class="w-full rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center text-xs font-extrabold text-slate-600">${isPrivateSb ? '⏳ 読込中…' : '📄 舞台図を開く ↗'}</div>
                            `}
                            <p class="text-[10px] font-extrabold text-slate-900 truncate">${esc(sm.part ? `[${sm.part}] ` : '')}${esc(sm.title || '舞台図')}</p>
                            ${sm.note ? `<p class="text-[9px] text-slate-500 truncate">${esc(sm.note)}</p>` : ''}
                          </a>
                        `;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}

                ${(ds.belongings || ds.attire || ds.precautions) ? `
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                    ${ds.belongings ? `
                      <div class="p-2 rounded-xl bg-white border border-slate-200">
                        <p class="text-[10px] font-extrabold text-slate-700">🎒 持ち物</p>
                        <p class="text-[11px] text-slate-800 whitespace-pre-wrap break-words mt-0.5">${esc(ds.belongings)}</p>
                      </div>
                    ` : ''}
                    ${(ds.attire || ds.precautions) ? `
                      <div class="p-2 rounded-xl bg-white border border-slate-200 space-y-1">
                        ${ds.attire ? `<p class="text-[11px] text-slate-800 whitespace-pre-wrap break-words"><strong class="text-[10px] text-slate-700">👔 服装：</strong>${esc(ds.attire)}</p>` : ''}
                        ${ds.precautions ? `<p class="text-[11px] text-rose-800 whitespace-pre-wrap break-words"><strong class="text-[10px]">⚠️ 注意：</strong>${esc(ds.precautions)}</p>` : ''}
                      </div>
                    ` : ''}
                  </div>
                ` : ''}
              ` : ''}
            </div>
          ` : ''}
        </div>
      ` : ''}

      ${safeHttpUrl(extUrl) ? `
        <a href="${esc(safeHttpUrl(extUrl))}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[11px] font-extrabold">
          🔗 外部の予定表・しおりリンクを開く ↗
        </a>
      ` : ''}
    </div>
  `;
}
window.renderRichEventDayScheduleHTML = renderRichEventDayScheduleHTML;

function bindEventDayScheduleActions(scopeEl = document) {
  if (!scopeEl) return;
  scopeEl.querySelectorAll('.ev-open-day-builder-btn').forEach(btn => {
    if (btn.dataset.boundEvBuilder) return;
    btn.dataset.boundEvBuilder = '1';
    btn.addEventListener('click', () => {
      const eid = btn.dataset.evOpenDayBuilder || '';
      if (eid && typeof openEventDayScheduleBuilderModal === 'function') {
        openEventDayScheduleBuilderModal(eid);
      }
    });
  });
  scopeEl.querySelectorAll('.ev-print-day-btn').forEach(btn => {
    if (btn.dataset.boundEvPrint) return;
    btn.dataset.boundEvPrint = '1';
    btn.addEventListener('click', () => {
      const eid = btn.dataset.evPrintDay || '';
      const targetEv = typeof getEventsList === 'function'
        ? getEventsList().find(x => String(x.id) === String(eid))
        : null;
      if (targetEv && typeof printEventDayScheduleSheet === 'function') {
        printEventDayScheduleSheet(targetEv);
      }
    });
  });
  scopeEl.querySelectorAll('.ev-toggle-tl-btn').forEach(btn => {
    if (btn.dataset.boundEvToggleTl) return;
    btn.dataset.boundEvToggleTl = '1';
    btn.addEventListener('click', () => {
      const eid = btn.dataset.evToggleTl || '';
      if (!eid) return;
      if (!ui.openEventTimelineIds) ui.openEventTimelineIds = {};
      const curEvObj = (db.events || []).find(x => String(x.id) === String(eid));
      const curOpen = ui.openEventTimelineIds[eid] !== undefined
        ? Boolean(ui.openEventTimelineIds[eid])
        : Boolean(curEvObj && summarizeDayTimelineChecks(curEvObj.daySchedule?.timeline).total > 0 && typeof daysUntil === 'function' && Math.abs(daysUntil(curEvObj.date)) <= 1);
      ui.openEventTimelineIds[eid] = !curOpen;
      const y = window.scrollY;
      renderView();
      window.scrollTo(0, y);
    });
  });
  bindDayScheduleCheckActions(scopeEl);
  if (typeof resolveScheduleFileSignedUrl === 'function') {
    scopeEl.querySelectorAll('a[data-smap-signed-id]').forEach(async aEl => {
      if (aEl.dataset.smapSignedLoaded === '1') return;
      aEl.dataset.smapSignedLoaded = '1';
      const smRef = {
        storage: 'supabase',
        bucket: aEl.dataset.smapBucket || 'event-schedules',
        path: aEl.dataset.smapPath || '',
        url: aEl.dataset.smapUrl || ''
      };
      const signed = await resolveScheduleFileSignedUrl(smRef, 300);
      if (!signed || !aEl.isConnected) return;
      aEl.href = signed;
      const mime = String(aEl.dataset.smapMime || '').toLowerCase();
      const nameOrUrl = String(aEl.dataset.smapName || aEl.dataset.smapUrl || '');
      const isPdf = mime.includes('pdf') || /\.pdf(\?|$)/i.test(nameOrUrl);
      if (!isPdf) {
        const box = aEl.querySelector('div');
        if (box) {
          box.className = 'w-full rounded-lg overflow-hidden bg-slate-50 border border-slate-100';
          box.innerHTML = `<img src="${esc(signed)}" alt="舞台図" class="w-full h-full" style="object-fit:contain;">`;
        }
      } else {
        const box = aEl.querySelector('div');
        if (box) box.textContent = '📄 舞台図PDFを開く ↗';
      }
    });
  }
}
window.bindEventDayScheduleActions = bindEventDayScheduleActions;

/**
 * 外部練習・ホール練習・企画行事日の当日しおり印刷／PDF保存出力
 */
function printPlanDayScheduleSheet(dateIso) {
  const cleanDate = String(dateIso || '').slice(0, 10);
  if (!cleanDate) return;
  const dp = (db.dailyPlans && db.dailyPlans[cleanDate]) || (typeof getPlanByDate === 'function' ? getPlanByDate(cleanDate) : { date: cleanDate });
  const ds = normalizePlanDaySchedule(dp, cleanDate);
  const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(cleanDate, dp)
    : { venueObj: null, venueName: '', isProject: false, label: '外部練習・企画' };
  const isProj = Boolean(extInfo.isProject);
  const dpVenueObj = (dp?.venue_id && typeof getVenueById === 'function') ? getVenueById(dp.venue_id) : null;
  const dpVenueIsSchoolInternal = Boolean(
    dpVenueObj &&
    typeof SCHOOL_INTERNAL_VENUE_RE !== 'undefined' &&
    SCHOOL_INTERNAL_VENUE_RE.test(String(dpVenueObj.name || ''))
  );
  const vObj = extInfo.venueObj || ((!isProj || !dpVenueIsSchoolInternal) ? dpVenueObj : null);
  const venueName = String(vObj?.name || extInfo.venueName || ds.destinationPlace || '未定');
  const titleLabel = String(extInfo.label || (isProj ? '企画・行事' : '外部練習・企画'));
  const startWord = isProj ? '開始時刻' : '練習・企画開始';

  const planSheetHtml = `
    <div class="ap-print-sheet">
      <div class="ap-header">
        <div class="ap-header-top">
          <span>合唱部 ${isProj ? '企画・行事' : '外部練習・企画'} 当日行動予定表（しおり）</span>
          <span>期日：${esc(formatJPDate(cleanDate))}</span>
        </div>
        <h1 class="ap-title">${esc(titleLabel)}　当日スケジュール</h1>
      </div>

      <table class="ap-table ap-meta-table">
        <tbody>
          <tr>
            <th class="ap-th" style="width:14%;">場所・会場</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(venueName)}${vObj?.access_info ? `<div class="ap-subtext">${esc(vObj.access_info)}</div>` : ''}</td>
            <th class="ap-th" style="width:14%;">集合</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(ds.gatherTime || '未定')}　${esc(ds.gatherPlace || '')}</td>
          </tr>
          <tr>
            <th class="ap-th">${startWord}</th>
            <td class="ap-td ap-font-bold">${esc(ds.stageTime || '—')}</td>
            <th class="ap-th">解散予定</th>
            <td class="ap-td">${esc(ds.dismissTime || '—')} ${esc(ds.dismissPlace ? `(${ds.dismissPlace})` : '')}</td>
          </tr>
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare || (Array.isArray(ds.routeSegments) && ds.routeSegments.length)) ? renderDayScheduleRoutePrintHTML(ds) : ''}
        </tbody>
      </table>

      ${ds.timeline.length ? `
        <div class="ap-section">
          <h3 class="ap-h3">1. 当日タイムスケジュール</h3>
          <table class="ap-table">
            <thead>
              <tr>
                <th class="ap-th" style="width:16%;">時刻</th>
                <th class="ap-th" style="width:34%;">行動・内容</th>
                <th class="ap-th" style="width:24%;">場所</th>
                <th class="ap-th" style="width:26%;">備考・注意点</th>
              </tr>
            </thead>
            <tbody>
              ${ds.timeline.map(r => {
                const brs = Array.isArray(r.branches) ? r.branches : [];
                const fmtPrintChks = renderDaySchedulePrintCheckListHTML;
                if (brs.length > 0) {
                  return brs.map((br, bIdx) => `
                    <tr class="ap-avoid-break">
                      <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}${bIdx === 0 ? '<div class="ap-subtext">同時並行</div>' : ''}</td>
                      <td class="ap-td ap-font-bold">${esc(br.title || br.groupLabel)}${fmtPrintChks(br.checks, br.groupLabel)}</td>
                      <td class="ap-td">${esc(br.place || '—')}</td>
                      <td class="ap-td"><strong>${esc(br.groupLabel)}</strong>${br.note ? `<br>${esc(br.note)}` : ''}</td>
                    </tr>
                  `).join('');
                }
                return `
                  <tr class="ap-avoid-break">
                    <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}</td>
                    <td class="ap-td ap-font-bold">${esc(r.title)}${fmtPrintChks(r.checks, r.staff || '')}</td>
                    <td class="ap-td">${esc(r.place || '—')}</td>
                    <td class="ap-td">${esc(r.note || r.staff || '—')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}

      <div class="ap-section ap-avoid-break">
        <h3 class="ap-h3">2. 持ち物・服装・注意事項</h3>
        <table class="ap-table">
          <tbody>
            <tr>
              <th class="ap-th" style="width:18%;">持ち物</th>
              <td class="ap-td">${esc(ds.belongings || '（未入力）').replace(/\n/g, '<br>')}</td>
            </tr>
            ${ds.attire ? `
              <tr>
                <th class="ap-th">服装・身だしなみ</th>
                <td class="ap-td">${esc(ds.attire).replace(/\n/g, '<br>')}</td>
              </tr>
            ` : ''}
            ${ds.precautions ? `
              <tr>
                <th class="ap-th">注意事項・連絡</th>
                <td class="ap-td">${esc(ds.precautions).replace(/\n/g, '<br>')}</td>
              </tr>
            ` : ''}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (typeof printHtmlViaPrintRoot === 'function') {
    printHtmlViaPrintRoot(planSheetHtml, `${titleLabel} 当日しおり（${cleanDate}）`);
    return;
  }
  window.print();
}
window.printPlanDayScheduleSheet = printPlanDayScheduleSheet;

/**
 * ホーム・練習日誌用の「外部会場・ホール練習 当日スケジュール＆経路」カード描画
 * - 当日予定が作成済みなら集合・必着・練習開始・解散・乗換リンク・折りたたみ工程表・しおり印刷を表示
 * - 未作成かつ外部・ホール練習日と判定された場合は「当日予定・経路をつくる」「ホール練習タスク割当」バナーを表示
 */
function renderRichPlanDayScheduleHTML(dp, dateIso, { isDiary = false } = {}) {
  const cleanDate = String(dateIso || dp?.date || '').slice(0, 10);
  if (!cleanDate) return '';
  const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(cleanDate, dp)
    : { isExternal: false, isProject: false, hasSchedule: false, venueObj: null, venueName: '', label: '外部練習・企画' };
  const isProj = Boolean(extInfo.isProject);
  const hasDs = hasPlanDaySchedule(dp);
  if (!hasDs && !extInfo.isExternal) return '';

  const isPast = typeof daysUntil === 'function' && daysUntil(cleanDate) < 0;
  const canPublish = typeof canPublishDaySchedule === 'function'
    ? canPublishDaySchedule()
    : (typeof canManageEvents === 'function' && canManageEvents());
  const rawStatus = String(dp?.day_schedule?.status || 'published');
  const canEditSchedule = Boolean(
    isActiveMemberProfile() &&
    profile?.is_approved &&
    canPublish
  );
  const canAssignTasks = typeof canManageAdminTasks === 'function' && canManageAdminTasks();

  if (!hasDs) {
    if (isPast && isDiary) return '';
    return `
      <div class="p-3.5 rounded-2xl ${isProj ? 'bg-pink-50/80 border-pink-200' : 'bg-amber-50/80 border-amber-300'} border space-y-2">
        <div class="flex items-start justify-between gap-2 flex-wrap">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded-lg ${isProj ? 'bg-pink-50 border border-pink-200 text-pink-900' : 'bg-amber-400 text-navy-950'} text-[10px] font-extrabold">${isProj ? '🎉 企画・行事日' : '🏛️ 外部会場・ホール練習・企画日'}</span>
              ${extInfo.label ? `<span class="text-[11px] font-extrabold text-slate-800">${esc(extInfo.label)}</span>` : ''}
              ${extInfo.venueName ? `<span class="text-[11px] font-extrabold text-indigo-900">📍 ${esc(extInfo.venueName)}</span>` : ''}
            </div>
            <p class="text-xs font-extrabold text-slate-900 break-words">
              ${isProj ? '企画の当日進行・集合時刻・持ち物・当日タスクが未作成です' : '集合時刻・乗換経路・当日進行・持ち物の当日予定（しおり）が未作成です'}
            </p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap shrink-0">
            ${canEditSchedule ? `
              <button type="button" data-plan-open-day-builder="${esc(cleanDate)}"
                class="plan-open-day-builder-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
                🗓️ 当日予定・進行をつくる
              </button>
            ` : ''}
            ${(!isPast && canAssignTasks && !isProj) ? `
              <button type="button" data-plan-open-hall-task="${esc(cleanDate)}" data-plan-hall-label="${esc(extInfo.label)}"
                class="plan-open-hall-task-btn px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold">
                🧩 準備タスクを割当
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }

  const ds = normalizePlanDaySchedule(dp, cleanDate);
  const isDraftOnly = ds.status === 'draft';
  if (isDraftOnly && !canEditSchedule) return '';

  const dpVenueObj = (dp?.venue_id && typeof getVenueById === 'function') ? getVenueById(dp.venue_id) : null;
  const dpVenueIsSchoolInternal = Boolean(
    dpVenueObj &&
    typeof SCHOOL_INTERNAL_VENUE_RE !== 'undefined' &&
    SCHOOL_INTERNAL_VENUE_RE.test(String(dpVenueObj.name || ''))
  );
  const vObj = extInfo.venueObj || ((!isProj || !dpVenueIsSchoolInternal) ? dpVenueObj : null);
  const venueName = String(vObj?.name || extInfo.venueName || ds.destinationPlace || '').trim();
  const stageRow = Array.isArray(ds.timeline) ? ds.timeline.find(r => r && r.kind === 'stage') : null;
  const startPlace = String((isProj && stageRow?.place) || venueName || '').trim();
  const arriveTargetHm = ds.mustArriveTime || (() => {
    const m = parseDayHm(ds.stageTime);
    return m !== null ? fmtDayHm(m - 15) : '09:15';
  })();
  const links = buildTransitSearchLinks({
    origin: ds.originPlace,
    destination: ds.destinationPlace || venueName,
    stationDest: ds.transitToStation || venueName,
    dateIso: cleanDate,
    arriveTimeHm: arriveTargetHm
  });

  if (!ui.openPlanTimelineDates) ui.openPlanTimelineDates = {};
  const planChkStat = summarizeDayTimelineChecks(ds.timeline);
  const canCheckTasks = Boolean(profile?.is_approved && isActiveMemberProfile());
  const isNearPlanDay = typeof daysUntil === 'function' && Math.abs(daysUntil(cleanDate)) <= 1;
  const isTlOpen = ui.openPlanTimelineDates[cleanDate] !== undefined
    ? Boolean(ui.openPlanTimelineDates[cleanDate])
    : Boolean(isProj || (planChkStat.total > 0 && isNearPlanDay));

  const kindBadgeCls = k => {
    if (k === 'stage') return 'bg-amber-400 text-navy-950';
    if (k === 'bell') return 'bg-sky-200 text-navy-950';
    if (k === 'break') return 'bg-slate-200 text-slate-800';
    if (k === 'deadline') return 'bg-rose-100 text-rose-800';
    if (k === 'gather') return 'bg-indigo-600 text-white';
    if (k === 'move') return 'bg-sky-100 text-sky-900';
    if (k === 'rehearsal') return 'bg-emerald-100 text-emerald-900';
    return 'bg-slate-200 text-slate-700';
  };

  return `
    <div class="p-3 rounded-2xl ${isProj ? 'bg-pink-50/80 border-pink-200' : 'bg-sky-50/70 border-sky-200'} border space-y-2">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
          <p class="text-xs font-extrabold text-slate-900">${isProj ? '🎉 企画・行事 当日予定' : '🗓️ 外部練習・企画 当日予定'}</p>
          ${isDraftOnly
            ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">下書き</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">公開中</span>'}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap shrink-0">
          <button type="button" data-plan-print-day="${esc(cleanDate)}"
            class="plan-print-day-btn px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-extrabold">
            🖨️ しおり
          </button>
          ${canEditSchedule ? `
            <button type="button" data-plan-open-day-builder="${esc(cleanDate)}"
              class="plan-open-day-builder-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
              ✏️ 編集
            </button>
          ` : ''}
        </div>
      </div>

      <div class="grid grid-cols-3 gap-1.5">
        <div class="px-2.5 py-2 rounded-xl bg-white border border-indigo-200 min-w-0">
          <p class="text-[10px] font-extrabold text-indigo-700">⏰ 集合</p>
          <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.gatherTime || '未定')}</p>
          ${ds.gatherPlace ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(ds.gatherPlace)}</p>` : ''}
        </div>
        <div class="px-2.5 py-2 rounded-xl bg-white border border-amber-300 min-w-0">
          <p class="text-[10px] font-extrabold text-amber-900">${isProj ? '🎉 開始' : '🏛️ 開始'}</p>
          <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.stageTime || '—')}</p>
          ${startPlace ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(startPlace)}</p>` : ''}
        </div>
        <div class="px-2.5 py-2 rounded-xl bg-white border border-slate-200 min-w-0">
          <p class="text-[10px] font-extrabold text-slate-600">🏠 解散</p>
          <p class="text-sm font-extrabold text-slate-900 leading-tight">${esc(ds.dismissTime || '—')}</p>
          ${ds.dismissPlace ? `<p class="text-[10px] text-slate-500 truncate mt-0.5">${esc(ds.dismissPlace)}</p>` : ''}
        </div>
      </div>

      ${renderDayScheduleRouteBoxHTML(ds, { links, arriveTargetHm, venueName, dateIso: cleanDate })}

      ${renderDayTimelineCheckProgressHTML(ds.timeline)}
      ${(ds.timeline.length || ds.belongings || ds.attire || ds.precautions) ? `
        <div class="space-y-2">
          <button type="button" data-plan-toggle-tl="${esc(cleanDate)}"
            class="plan-toggle-tl-btn w-full py-2 px-3 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-xs font-extrabold text-indigo-800 flex items-center justify-between gap-2 transition">
            <span>${isTlOpen ? '▲ 当日タイムラインを閉じる' : `▼ 当日タイムライン${planChkStat.total ? `・タスク(${planChkStat.done}/${planChkStat.total})` : '・持ち物'}${ds.timeline.length ? `（${ds.timeline.length}工程）` : ''}`}</span>
            <span class="text-xs text-slate-400 shrink-0">${isTlOpen ? '▲' : '›'}</span>
          </button>
          ${isTlOpen ? `
            ${ds.timeline.length ? `
              <div class="space-y-1.5">
                ${ds.timeline.map(r => {
                  const brs = Array.isArray(r.branches) ? r.branches : [];
                  if (brs.length > 0) {
                    return `
                      <div class="px-3 py-2.5 rounded-2xl bg-white border border-violet-200 space-y-1.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${kindBadgeCls(r.kind)}">
                            ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                          </span>
                          <span class="px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${brs.length}分岐</span>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          ${brs.map(br => `
                            <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                              <div class="flex items-center gap-1 flex-wrap">
                                <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold">${esc(br.groupLabel)}</span>
                                ${br.place ? `<span class="text-[10px] font-bold text-indigo-700">📍${esc(br.place)}</span>` : ''}
                              </div>
                              <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(br.title)}</p>
                              ${br.note ? `<p class="text-xs text-slate-500 break-words">${esc(br.note)}</p>` : ''}
                              ${renderDayTimelineChecksListHTML(br.checks, { targetType: 'plan', targetId: cleanDate, rowId: r.id, branchId: br.id, canCheck: canCheckTasks })}
                            </div>
                          `).join('')}
                        </div>
                      </div>
                    `;
                  }
                  const metaParts = [
                    r.place ? `📍${r.place}` : '',
                    r.staff ? `👤${r.staff}` : ''
                  ].filter(Boolean);
                  return `
                    <div class="px-3 py-2 rounded-2xl bg-white border border-slate-200 space-y-0.5">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${kindBadgeCls(r.kind)}">
                          ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                        </span>
                        ${metaParts.length ? `<span class="text-[11px] font-bold text-slate-500 truncate">${esc(metaParts.join(' ・ '))}</span>` : ''}
                      </div>
                      <p class="text-sm font-extrabold text-slate-900 leading-snug break-words">${esc(r.title)}</p>
                      ${r.note ? `<p class="text-xs text-slate-500 break-words">${esc(r.note)}</p>` : ''}
                      ${renderDayTimelineChecksListHTML(r.checks, { targetType: 'plan', targetId: cleanDate, rowId: r.id, canCheck: canCheckTasks })}
                    </div>
                  `;
                }).join('')}
              </div>
            ` : ''}

            ${(ds.belongings || ds.attire || ds.precautions) ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                ${ds.belongings ? `
                  <div class="p-2 rounded-xl bg-white border border-slate-200">
                    <p class="text-[10px] font-extrabold text-slate-700">🎒 持ち物</p>
                    <p class="text-[11px] text-slate-800 whitespace-pre-wrap break-words mt-0.5">${esc(ds.belongings)}</p>
                  </div>
                ` : ''}
                ${(ds.attire || ds.precautions) ? `
                  <div class="p-2 rounded-xl bg-white border border-slate-200 space-y-1">
                    ${ds.attire ? `<p class="text-[11px] text-slate-800 whitespace-pre-wrap break-words"><strong class="text-[10px] text-slate-700">👔 服装：</strong>${esc(ds.attire)}</p>` : ''}
                    ${ds.precautions ? `<p class="text-[11px] text-rose-800 whitespace-pre-wrap break-words"><strong class="text-[10px]">⚠️ 注意：</strong>${esc(ds.precautions)}</p>` : ''}
                  </div>
                ` : ''}
              </div>
            ` : ''}
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}
window.renderRichPlanDayScheduleHTML = renderRichPlanDayScheduleHTML;

function bindPlanDayScheduleActions(scopeEl = document) {
  if (!scopeEl) return;
  scopeEl.querySelectorAll('.plan-open-day-builder-btn').forEach(btn => {
    if (btn.dataset.boundPlanBuilder) return;
    btn.dataset.boundPlanBuilder = '1';
    btn.addEventListener('click', () => {
      const d = btn.dataset.planOpenDayBuilder || '';
      if (d) openPlanDayScheduleBuilderModal(d);
    });
  });
  scopeEl.querySelectorAll('.plan-print-day-btn').forEach(btn => {
    if (btn.dataset.boundPlanPrint) return;
    btn.dataset.boundPlanPrint = '1';
    btn.addEventListener('click', () => {
      const d = btn.dataset.planPrintDay || '';
      if (d) printPlanDayScheduleSheet(d);
    });
  });
  scopeEl.querySelectorAll('.plan-toggle-tl-btn').forEach(btn => {
    if (btn.dataset.boundPlanToggleTl) return;
    btn.dataset.boundPlanToggleTl = '1';
    btn.addEventListener('click', () => {
      const d = btn.dataset.planToggleTl || '';
      if (!d) return;
      if (!ui.openPlanTimelineDates) ui.openPlanTimelineDates = {};
      const curDpObj = db.dailyPlans && db.dailyPlans[d];
      const curOpen = ui.openPlanTimelineDates[d] !== undefined
        ? Boolean(ui.openPlanTimelineDates[d])
        : Boolean(curDpObj && summarizeDayTimelineChecks(curDpObj.day_schedule?.timeline).total > 0 && typeof daysUntil === 'function' && Math.abs(daysUntil(d)) <= 1);
      ui.openPlanTimelineDates[d] = !curOpen;
      const y = window.scrollY;
      renderView();
      window.scrollTo(0, y);
    });
  });
  scopeEl.querySelectorAll('.plan-open-hall-task-btn').forEach(btn => {
    if (btn.dataset.boundPlanHallTask) return;
    btn.dataset.boundPlanHallTask = '1';
    btn.addEventListener('click', () => {
      const d = btn.dataset.planOpenHallTask || '';
      const lbl = btn.dataset.planHallLabel || '';
      if (d && typeof openAdminTaskTemplateModal === 'function') {
        openAdminTaskTemplateModal({
          templateKey: 'hall_practice',
          baseDate: d,
          eventName: lbl || '外部練習・企画'
        });
      }
    });
  });
  bindDayScheduleCheckActions(scopeEl);
}
window.bindPlanDayScheduleActions = bindPlanDayScheduleActions;

/**
 * 本番 または ホール・外部会場練習日 の当日スケジュール作成・逆算・経路検索ビルダー共通エンジン
 */
// ============================================================================
// 当日タイムライン編集ヘルパー [v20.68]
//  練習予定のタイムテーブルと同じく「各行の開始・終了を手で決める」方式。
//  ある行の時刻を変えても他の行は勝手に動かない（標準行程の一括作成・全体シフトは明示操作のみ）
// ============================================================================
const DAY_ROW_KIND_META = {
  gather: { icon: '⏰', label: '集合/解散' },
  move: { icon: '🚃', label: '移動' },
  deadline: { icon: '📍', label: '必着/受付' },
  rehearsal: { icon: '🎵', label: '声出/リハ' },
  bell: { icon: '🔔', label: 'ベル/開場' },
  break: { icon: '☕', label: '休憩' },
  stage: { icon: '🎤', label: '本番' },
  normal: { icon: '📋', label: 'その他' }
};
const DAY_ROW_KIND_ORDER = ['gather', 'move', 'deadline', 'rehearsal', 'bell', 'break', 'stage', 'normal'];

/** よく使う行程（ワンタップ追加用・標準行程の部品） */
function getDayRowPresets(isPlanMode, draft = {}, venueName = '', isProjectMode = false) {
  const origin = draft.originPlace || '出発地';
  const station = draft.transitToStation || venueName || '最寄駅';
  const v = venueName;
  const gather = { key: 'gather', label: '⏰ 集合', kind: 'gather', title: '集合・点呼・持ち物確認', dur: 10, place: draft.gatherPlace || '' };
  const train = { key: 'train', label: '🚃 電車移動', kind: 'move', title: '🚃 電車・バスで移動', dur: isPlanMode ? 40 : 50, place: `${origin} → ${station}` };
  const walk = { key: 'walk', label: '🚶 徒歩移動', kind: 'move', title: '🚶 駅から会場へ徒歩', dur: 15, place: v };
  const dismiss = { key: 'dismiss', label: '🏠 解散', kind: 'gather', title: '🏠 解散', dur: 0, place: draft.dismissPlace || (v ? `${v}（現地解散）` : '') };
  return isPlanMode
    ? (isProjectMode
        ? [
            gather, train, walk,
            { key: 'checkin', label: '📍 会場準備・受付', kind: 'deadline', title: '会場準備・装飾・受付設営', dur: 20, place: v },
            { key: 'reh', label: '🎬 開会・説明', kind: 'rehearsal', title: '開会・企画ルール説明', dur: 10, place: v },
            { key: 'stage', label: '🎉 企画本編', kind: 'stage', title: '🎉 企画・レクリエーション本編', dur: 120, place: v },
            { key: 'wait', label: '🍽️ 休憩・歓談', kind: 'break', title: '休憩・食事・歓談', dur: 30, place: v },
            { key: 'after', label: '🧹 片付け・原状復帰', kind: 'normal', title: '片付け・原状復帰・忘れ物チェック', dur: 20, place: v },
            dismiss
          ]
        : [
            gather, train, walk,
            { key: 'checkin', label: '📍 入館・設営', kind: 'deadline', title: '会場到着・入館受付・設営', dur: 15, place: v ? `${v} 入館口・受付` : '' },
            { key: 'reh', label: '🎵 体操・発声', kind: 'rehearsal', title: '体操・発声ウォームアップ', dur: 15, place: v },
            { key: 'stage', label: '🏛️ 練習・企画', kind: 'stage', title: '🏛️ 外部・ホール練習（企画本編）', dur: 120, place: v },
            { key: 'project', label: '🎉 企画・レク', kind: 'stage', title: '🎉 企画・レクリエーション', dur: 60, place: v },
            { key: 'wait', label: '⏳ 休憩・昼食', kind: 'normal', title: '休憩・昼食', dur: 45, place: '' },
            { key: 'after', label: '🧹 片付け・退館', kind: 'normal', title: '片付け・原状復帰・忘れ物チェック・退館', dur: 20, place: v },
            dismiss
          ])
    : [
        gather, train, walk,
        { key: 'checkin', label: '📍 受付・着替え', kind: 'deadline', title: '会場到着（必着）・受付・荷物置き・着替え', dur: 30, place: v ? `${v} 受付` : '' },
        { key: 'reh', label: '🎵 声出し・リハ', kind: 'rehearsal', title: '🎵 声出し・リハーサル', dur: 20, place: v ? `${v} リハーサル室` : 'リハーサル室' },
        { key: 'bell', label: '🔔 開場・1ベル', kind: 'bell', title: '開場 / 1ベル', dur: 30, place: v ? `${v} ホワイエ` : 'ホワイエ' },
        { key: 'break', label: '☕ 休憩', kind: 'break', title: '休憩', dur: 15, place: '' },
        { key: 'wait', label: '⏳ 待機・昼食', kind: 'normal', title: '待機・昼食・自由時間', dur: 30, place: '' },
        { key: 'wing', label: '🚪 舞台袖待機', kind: 'normal', title: '舞台袖へ移動・待機', dur: 15, place: '舞台袖' },
        { key: 'stage', label: '🎤 本番出演', kind: 'stage', title: '🎤 本番ステージ出演', dur: 15, place: v ? `${v} ホール舞台` : '' },
        { key: 'after', label: '📸 写真・片付け', kind: 'normal', title: '写真撮影・着替え・片付け・講評/表彰', dur: 30, place: v },
        dismiss
      ];
}

function makeDayRow(preset, startMin) {
  const s = Math.max(0, Math.round(startMin));
  return {
    id: genId('dst'),
    time: fmtDayHm(s),
    endTime: preset.dur > 0 ? fmtDayHm(s + preset.dur) : '',
    title: preset.title || '',
    place: preset.place || '',
    staff: '',
    note: '',
    kind: preset.kind || 'normal',
    done: false,
    doneBy: '',
    doneAt: '',
    checks: [],
    branches: []
  };
}

/** 本番（練習・企画）開始時刻を基準に、標準行程を一度だけ組み立てる（以後は各行を自由に編集） */
function buildStandardDayRows(isPlanMode, draft, venueName, stageHm, isProjectMode = false) {
  const presets = getDayRowPresets(isPlanMode, draft, venueName, isProjectMode);
  const keys = isPlanMode
    ? ['gather', 'train', 'walk', 'checkin', 'reh', 'stage', 'after', 'dismiss']
    : ['gather', 'train', 'walk', 'checkin', 'reh', 'wing', 'stage', 'after', 'dismiss'];
  const list = keys.map(k => presets.find(p => p.key === k)).filter(Boolean);
  const stageIdx = list.findIndex(p => p.kind === 'stage');
  const stageMin = parseDayHm(stageHm) ?? (isPlanMode ? 9 * 60 + 30 : 11 * 60 + 30);
  const starts = [];
  let t = stageMin;
  for (let i = stageIdx - 1; i >= 0; i--) {
    t -= list[i].dur;
    starts[i] = t;
  }
  t = stageMin;
  for (let i = stageIdx; i < list.length; i++) {
    starts[i] = t;
    t += list[i].dur;
  }
  return list.map((p, i) => makeDayRow(p, starts[i]));
}

/** 行程から集合・出発・駅着・必着・本番・解散の代表時刻と場所を取り出す */
function deriveDayKeyTimes(timeline) {
  const rows = Array.isArray(timeline) ? timeline : [];
  const firstOf = k => rows.find(r => r.kind === k && r.time) || null;
  const gatherRow = rows[0]?.kind === 'gather' ? rows[0] : firstOf('gather');
  const moveRow = firstOf('move');
  const deadlineRow = firstOf('deadline');
  const openRow = rows.find(r => {
    if (!r || !r.time) return false;
    const t = String(r.title || '');
    if (/開場/.test(t) && !/開場準備/.test(t)) return true;
    return Array.isArray(r.branches) && r.branches.some(b => /開場/.test(String(b?.title || '')) && !/開場準備/.test(String(b?.title || '')));
  }) || null;
  const stageRow = firstOf('stage');
  const last = rows.length > 1 ? rows[rows.length - 1] : null;
  const dismissRow = last && last !== gatherRow && (last.kind === 'gather' || /解散/.test(String(last.title || ''))) ? last : null;
  return {
    gatherTime: gatherRow?.time || '',
    gatherPlace: gatherRow?.place || '',
    openTime: openRow?.time || '',
    departTime: moveRow?.time || '',
    stationArriveTime: moveRow?.endTime || '',
    mustArriveTime: deadlineRow?.time || '',
    mustArrivePlace: deadlineRow?.place || '',
    stageTime: stageRow?.time || '',
    dismissTime: dismissRow?.time || '',
    dismissPlace: dismissRow?.place || ''
  };
}

function resolveBuilderReturnTab(currentTab, isPlanMode = false) {
  const t = String(currentTab || '').trim();
  if (!t || t === 'dayScheduleBuilder') return isPlanMode ? 'today' : 'events';
  return t;
}

function isDayScheduleDraftDirty(draft, initialSnapshot) {
  try {
    return JSON.stringify(draft) !== String(initialSnapshot || '');
  } catch (_) {
    return false;
  }
}

let _dsbActiveSession = null;

let _dsbBeforeUnloadBound = false;
function ensureDsbBeforeUnloadGuard() {
  if (_dsbBeforeUnloadBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  _dsbBeforeUnloadBound = true;
  window.addEventListener('beforeunload', e => {
    const sess = _dsbActiveSession;
    if (!sess || ui.tab !== 'dayScheduleBuilder') return;
    if (sess.rootEl && typeof sess.syncDomToDraft === 'function') {
      sess.syncDomToDraft(sess.rootEl);
    }
    if (isDayScheduleDraftDirty(sess.draft, sess.initialSnapshot)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function hasActiveDayScheduleBuilderSession() {
  return Boolean(_dsbActiveSession);
}
window.hasActiveDayScheduleBuilderSession = hasActiveDayScheduleBuilderSession;

function confirmLeaveDayScheduleBuilder() {
  const sess = _dsbActiveSession;
  if (!sess) return true;
  if (sess.rootEl && typeof sess.syncDomToDraft === 'function') {
    sess.syncDomToDraft(sess.rootEl);
  }
  if (isDayScheduleDraftDirty(sess.draft, sess.initialSnapshot)) {
    return false;
  }
  _dsbActiveSession = null;
  return true;
}
window.confirmLeaveDayScheduleBuilder = confirmLeaveDayScheduleBuilder;

async function confirmLeaveDayScheduleBuilderAsync() {
  const sess = _dsbActiveSession;
  if (!sess) return true;
  if (sess.rootEl && typeof sess.syncDomToDraft === 'function') {
    sess.syncDomToDraft(sess.rootEl);
  }
  if (isDayScheduleDraftDirty(sess.draft, sess.initialSnapshot)) {
    const ok = await openConfirmDialog({ title: '未保存の変更', message: '編集中の内容が保存されていません。保存せずに移動しますか？', confirmLabel: '破棄して移動', cancelLabel: '編集を続ける', tone: 'danger', stackButtons: true });
    if (!ok) return false;
  }
  _dsbActiveSession = null;
  return true;
}
window.confirmLeaveDayScheduleBuilderAsync = confirmLeaveDayScheduleBuilderAsync;

function createDayScheduleBuilderSession({ targetType = 'event', eventId = '', dateIso = '', options = {}, returnTab = '' }) {
  ensureDsbBeforeUnloadGuard();
  const isPlanMode = targetType === 'plan';
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const ev = !isPlanMode ? allEvents.find(e => String(e.id) === String(eventId)) : null;
  const cleanDate = isPlanMode ? String(dateIso || '').slice(0, 10) : String(ev?.date || '').slice(0, 10);

  if (!isPlanMode && !ev) {
    showToast('対象の本番予定が見つかりません', 'warn');
    return null;
  }
  if (isPlanMode && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    showToast('対象の練習日（YYYY-MM-DD）が不正です', 'warn');
    return null;
  }
  if (!profile?.is_approved) {
    showToast('承認済みメンバーのみ利用できます', 'warn');
    return null;
  }
  const canEditBuilder = typeof canPublishDaySchedule === 'function'
    ? canPublishDaySchedule()
    : (typeof canManageEvents === 'function' && canManageEvents());
  if (!canEditBuilder) {
    showToast('当日予定・進行表の作成・編集は顧問または幹部・パートリーダーのみ行えます', 'warn');
    return null;
  }

  const linkedTask = options.taskId
    ? (db.adminTasks || []).find(t => String(t.id) === String(options.taskId)) || null
    : null;
  const linkedSub = (linkedTask && options.subtaskId && Array.isArray(linkedTask.subtasks))
    ? linkedTask.subtasks.find(s => String(s.id) === String(options.subtaskId)) || null
    : null;

  const dp = isPlanMode
    ? ((db.dailyPlans && db.dailyPlans[cleanDate]) || (typeof getPlanByDate === 'function' ? getPlanByDate(cleanDate) : { date: cleanDate }))
    : null;
  const extInfo = isPlanMode && typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(cleanDate, dp)
    : { venueObj: null, venueName: '', isProject: false, label: '外部練習・企画' };

  const dpVenueObj = (isPlanMode && dp?.venue_id && typeof getVenueById === 'function') ? getVenueById(dp.venue_id) : null;
  const dpVenueIsSchoolInternal = Boolean(
    dpVenueObj &&
    typeof SCHOOL_INTERNAL_VENUE_RE !== 'undefined' &&
    SCHOOL_INTERNAL_VENUE_RE.test(String(dpVenueObj.name || ''))
  );
  const vObj = isPlanMode
    ? (extInfo.venueObj || ((!extInfo.isProject || !dpVenueIsSchoolInternal) ? dpVenueObj : null))
    : (ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null);
  const venueName = String(vObj?.name || (isPlanMode ? extInfo.venueName : ev.venue) || '').trim();
  const targetTitle = isPlanMode
    ? String(options.titleHint || extInfo.label || (venueName ? `${venueName} 活動` : '外部練習・企画'))
    : String(ev.name || '本番ステージ');
  const isProjectMode = isPlanMode && Boolean(
    extInfo.isProject ||
    /(企画|新歓|歓迎会|三送会|3送会|卒部|お別れ会|送別会|レク|お楽しみ会|合宿|鑑賞会|初詣|クリパ|ハロウィン|打ち上げ|親睦会|交流会)/i.test(targetTitle)
  );
  const draft = isPlanMode ? normalizePlanDaySchedule(dp, cleanDate) : normalizeEventDaySchedule(ev);
  const initialSnapshot = JSON.stringify(draft);

  let addPos = 'end';
  let genStageHm = draft.stageTime || (isPlanMode ? '09:30' : '11:30');
  let activeTab = (!isPlanMode && ['timeline', 'program', 'roles', 'packing'].includes(options.initialTab)) ? options.initialTab : 'timeline';
  let compactMode = true;
  const expandedRowIds = new Set();
  const stageWord = isPlanMode ? (isProjectMode ? '企画開始' : '練習・企画開始') : '本番出演';
  const safeReturnTab = resolveBuilderReturnTab(returnTab || (typeof ui !== 'undefined' ? ui.tab : ''), isPlanMode);

  const getCurrentEvent = () => (
    !isPlanMode
      ? (((typeof getEventsList === 'function' ? getEventsList() : db.events) || []).find(e => String(e.id) === String(ev.id)) || ev)
      : null
  );

  const kindLabel = k => {
    if (k === 'stage') return isPlanMode ? (isProjectMode ? '🎉 企画本編' : '🏛️ 練習/企画') : '🎤 本番';
    const m = DAY_ROW_KIND_META[k] || DAY_ROW_KIND_META.normal;
    return `${m.icon} ${m.label}`;
  };

  const readChecksFromContainer = (containerEl, prevChecks = []) => {
    const prevMap = new Map((Array.isArray(prevChecks) ? prevChecks : []).map(c => [String(c.id), c]));
    return Array.from(containerEl.querySelectorAll('.dsb-chk-item')).map((chkEl, cIdx) => {
      const cid = chkEl.dataset.chkId || `dtc_${cIdx + 1}`;
      const prev = prevMap.get(String(cid));
      const text = (chkEl.querySelector('.dsb-chk-text')?.value || '').trim();
      const assignee = (chkEl.querySelector('.dsb-chk-asg')?.value || '').trim();
      const done = Boolean(chkEl.querySelector('.dsb-chk-done')?.checked);
      return {
        id: cid,
        text,
        assignee,
        done,
        doneBy: done ? (prev?.done ? (prev.doneBy || '') : String(profile?.nickname || '部員')) : '',
        doneAt: done ? (prev?.done ? (prev.doneAt || '') : '') : ''
      };
    });
  };

  const syncSingleRowDomToDraft = rowEl => {
    if (!rowEl) return;
    const row = draft.timeline.find(r => String(r.id) === String(rowEl.dataset.tlId));
    if (!row) return;
    const q = s => rowEl.querySelector(s);
    if (q('.dsb-tl-time')) row.time = q('.dsb-tl-time').value.trim();
    if (q('.dsb-tl-end')) row.endTime = q('.dsb-tl-end').value.trim();
    if (q('.dsb-tl-kind')) row.kind = q('.dsb-tl-kind').value || 'normal';
    const brCards = rowEl.querySelectorAll('.dsb-tl-branch-card');
    if (brCards.length) {
      const prevBrMap = new Map((Array.isArray(row.branches) ? row.branches : []).map(b => [String(b.id), b]));
      row.branches = Array.from(brCards).map((bc, bIdx) => {
        const bid = bc.dataset.tlBrId || `dstb_${bIdx + 1}`;
        const prevBr = prevBrMap.get(String(bid));
        return {
          id: bid,
          groupLabel: (bc.querySelector('.dsb-br-group')?.value || '').trim(),
          title: (bc.querySelector('.dsb-br-title')?.value || '').trim(),
          place: (bc.querySelector('.dsb-br-place')?.value || '').trim(),
          note: (bc.querySelector('.dsb-br-note')?.value || '').trim(),
          done: Boolean(prevBr?.done),
          doneBy: String(prevBr?.doneBy || ''),
          doneAt: String(prevBr?.doneAt || ''),
          checks: readChecksFromContainer(bc, prevBr?.checks)
        };
      });
      row.title = row.branches.map(b => `${b.groupLabel}:${b.title || '別行動'}`).join(' ／ ');
      row.place = '';
      row.note = '';
    } else {
      if (q('.dsb-tl-title')) row.title = q('.dsb-tl-title').value.trim();
      if (q('.dsb-tl-place')) row.place = q('.dsb-tl-place').value.trim();
      if (q('.dsb-tl-staff')) row.staff = q('.dsb-tl-staff').value.trim();
      if (q('.dsb-tl-note')) row.note = q('.dsb-tl-note').value.trim();
      if (rowEl.querySelector('.dsb-chk-item') || Array.isArray(row.checks)) {
        if (rowEl.querySelector('.dsb-add-chk-btn')) {
          row.checks = readChecksFromContainer(rowEl, row.checks);
        }
      }
    }
  };

  const syncDomToDraft = root => {
    if (!root) return;
    const val = sel => (root.querySelector(sel)?.value || '').trim();
    if (root.querySelector('#dsb-origin')) draft.originPlace = val('#dsb-origin');
    if (root.querySelector('#dsb-dest')) draft.destinationPlace = val('#dsb-dest');
    if (root.querySelector('#dsb-station')) draft.transitToStation = val('#dsb-station');
    if (root.querySelector('#dsb-gen-stage')) genStageHm = val('#dsb-gen-stage') || genStageHm;

    if (root.querySelector('#dsb-route-summary')) {
      draft.routeMemo.summary = val('#dsb-route-summary');
      draft.routeMemo.fare = val('#dsb-route-fare');
      draft.routeMemo.routeUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(val('#dsb-route-url')) : '';
    }
    const rsegCards = root.querySelectorAll('.dsb-rseg-card');
    if (rsegCards.length) {
      draft.routeSegments = Array.from(rsegCards).map((card, idx) => ({
        id: String(card.dataset.rsegId || `rseg_${idx + 1}`),
        label: (card.querySelector('.dsb-rseg-label')?.value || '').trim(),
        from: (card.querySelector('.dsb-rseg-from')?.value || '').trim(),
        to: (card.querySelector('.dsb-rseg-to')?.value || '').trim(),
        depTime: (card.querySelector('.dsb-rseg-dep')?.value || '').trim(),
        arrTime: (card.querySelector('.dsb-rseg-arr')?.value || '').trim(),
        transit: (card.querySelector('.dsb-rseg-transit')?.value || '').trim(),
        fare: (card.querySelector('.dsb-rseg-fare')?.value || '').trim(),
        note: (card.querySelector('.dsb-rseg-note')?.value || '').trim(),
        url: typeof safeHttpUrl === 'function'
          ? safeHttpUrl((card.querySelector('.dsb-rseg-url')?.value || '').trim())
          : ''
      }));
    }

    if (root.querySelector('#dsb-belongings')) {
      draft.belongings = (root.querySelector('#dsb-belongings')?.value || '').trim();
      draft.attire = (root.querySelector('#dsb-attire')?.value || '').trim();
      draft.precautions = (root.querySelector('#dsb-precautions')?.value || '').trim();
    }

    root.querySelectorAll('.dsb-tl-row').forEach(rowEl => syncSingleRowDomToDraft(rowEl));
    if (!isPlanMode && activeTab !== 'timeline' && typeof syncConcertTabsToDraft === 'function') {
      syncConcertTabsToDraft(root, draft);
    }
  };

  const insertPresetRow = (preset, pos) => {
    const rows = draft.timeline;
    let startMin;
    if (!rows.length) {
      startMin = preset.kind === 'stage'
        ? (parseDayHm(genStageHm) ?? (isPlanMode ? 570 : 690))
        : (parseDayHm(draft.gatherTime) ?? 9 * 60);
    } else if (pos === 'top') {
      const firstStart = parseDayHm(rows[0].time) ?? 9 * 60;
      startMin = firstStart - preset.dur;
    } else {
      const last = rows[rows.length - 1];
      startMin = parseDayHm(last.endTime) ?? parseDayHm(last.time) ?? 9 * 60;
    }
    const row = makeDayRow(preset, startMin);
    if (pos === 'top') rows.unshift(row);
    else rows.push(row);
    expandedRowIds.add(String(row.id));
    return row;
  };

  const insertRowBelowIndex = (afterIdx, preset = { kind: 'normal', title: '', dur: 15, place: '' }) => {
    const rows = draft.timeline;
    const baseRow = rows[afterIdx];
    const startMin = baseRow
      ? (parseDayHm(baseRow.endTime) ?? parseDayHm(baseRow.time) ?? 9 * 60)
      : (parseDayHm(draft.gatherTime) ?? 9 * 60);
    const row = makeDayRow(preset, startMin);
    const insAt = (afterIdx >= 0 && afterIdx < rows.length) ? afterIdx + 1 : rows.length;
    rows.splice(insAt, 0, row);
    expandedRowIds.add(String(row.id));
    return row;
  };

  const getRoleNamesForPicker = () => (
    (!isPlanMode && typeof getConcertRoleNames === 'function')
      ? getConcertRoleNames(draft.roles)
      : []
  );

  const renderRoleOrTextInput = (opts) => {
    if (typeof renderConcertRolePickerHTML === 'function') {
      return renderConcertRolePickerHTML({ allowCreateRole: !isPlanMode, ...opts });
    }
    const padCls = opts.compact ? 'px-2 py-1 text-[10px] rounded-lg' : 'px-2.5 py-1.5 text-[11px] rounded-xl';
    return `<input type="text" value="${esc(opts.value || '')}" placeholder="${esc(opts.placeholder || '')}" class="${esc(opts.inputCls || '')} w-full min-w-0 ${padCls} bg-white border border-slate-200">`;
  };

  const renderChecksEditorHTML = (checks, idx, bIdx = -1) => {
    const list = Array.isArray(checks) ? checks : [];
    const roleNames = getRoleNamesForPicker();
    const addAttr = bIdx >= 0
      ? `data-dsb-add-chk-row="${idx}" data-dsb-add-chk-br="${bIdx}"`
      : `data-dsb-add-chk-row="${idx}"`;
    if (!list.length) {
      return `
        <div class="pt-1 border-t border-slate-200 flex items-center justify-between gap-2">
          <span class="text-[10px] font-bold text-slate-500">✅ 当日タスクなし</span>
          <button type="button" ${addAttr}
            class="dsb-add-chk-btn px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
            ＋ タスク追加
          </button>
        </div>
      `;
    }
    return `
      <div class="pt-1.5 border-t border-emerald-200 space-y-1.5">
        <div class="flex items-center justify-between gap-1.5 flex-wrap">
          <span class="text-[10px] font-extrabold text-emerald-900">✅ 当日タスク（${list.filter(c => c.done).length}/${list.length}）</span>
          <button type="button" ${addAttr}
            class="dsb-add-chk-btn px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
            ＋ 追加
          </button>
        </div>
        <div class="space-y-1.5">
          ${list.map((chk, cIdx) => `
            <div data-chk-id="${esc(chk.id)}" class="dsb-chk-item p-2 rounded-xl bg-white border border-emerald-200/90 space-y-1">
              <div class="flex items-center gap-1.5 min-w-0">
                <input type="checkbox" title="完了チェック" class="dsb-chk-done rounded accent-indigo-600 shrink-0" ${chk.done ? 'checked' : ''}>
                <span class="text-[10px] font-extrabold text-emerald-700 shrink-0">${cIdx + 1}.</span>
                <input type="text" value="${esc(chk.text)}" placeholder="当日やること（例：受付設営 / 鍵返却）"
                  data-dsb-chk-enter-row="${idx}" data-dsb-chk-enter-br="${bIdx}"
                  class="dsb-chk-text flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-emerald-200 text-xs font-bold text-slate-900">
                <div class="flex items-center gap-0.5 shrink-0">
                  <button type="button" title="上へ移動" data-dsb-mv-chk-row="${idx}" data-dsb-mv-chk-br="${bIdx}" data-dsb-mv-chk-idx="${cIdx}" data-dsb-mv-chk-dir="-1" ${cIdx === 0 ? 'disabled' : ''}
                    class="dsb-mv-chk-btn min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg border text-xs font-extrabold ${cIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}">▲</button>
                  <button type="button" title="下へ移動" data-dsb-mv-chk-row="${idx}" data-dsb-mv-chk-br="${bIdx}" data-dsb-mv-chk-idx="${cIdx}" data-dsb-mv-chk-dir="1" ${cIdx === list.length - 1 ? 'disabled' : ''}
                    class="dsb-mv-chk-btn min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg border text-xs font-extrabold ${cIdx === list.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}">▼</button>
                  <button type="button" title="タスクを削除" data-dsb-rm-chk-row="${idx}" data-dsb-rm-chk-br="${bIdx}" data-dsb-rm-chk-idx="${cIdx}"
                    class="dsb-rm-chk-btn ml-1.5 min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">×</button>
                </div>
              </div>
              <div class="flex items-start gap-1.5 pl-5 min-w-0">
                <span class="text-[10px] font-bold text-slate-500 shrink-0 pt-1">👤</span>
                <div class="flex-1 min-w-0">
                  ${renderRoleOrTextInput({
                    inputCls: 'dsb-chk-asg',
                    value: chk.assignee || '',
                    roleNames,
                    placeholder: roleNames.length ? '係を選択（任意）' : '担当・係（任意）',
                    allowAll: true,
                    compact: true,
                    ariaLabel: 'タスク担当・係'
                  })}
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  };

  const renderRowHTML = (row, idx, rows) => {
    const roleNames = getRoleNamesForPicker();
    const brs = Array.isArray(row.branches) ? row.branches : [];
    const hasBrs = brs.length > 0;
    const s = parseDayHm(row.time);
    const e = parseDayHm(row.endTime);
    const next = rows[idx + 1] || null;
    const ns = next ? parseDayHm(next.time) : null;
    const durMin = (s !== null && e !== null && e > s) ? e - s : null;
    const endInvalid = s !== null && e !== null && e <= s;
    const overlap = (ns !== null && e !== null && e > ns && !(ns < (s ?? 0))) ? e - ns : 0;
    const outOfOrder = ns !== null && s !== null && ns < s;
    const effEnd = e ?? s;
    const gap = (ns !== null && effEnd !== null && ns > effEnd) ? ns - effEnd : 0;
    const warn = endInvalid ? '⚠️ 終了が開始より前です' : (outOfOrder ? '⚠️ 次の行より開始が遅い（時刻順に整列推奨）' : (overlap ? `⚠️ 次の行と${overlap}分重なっています` : ''));
    const borderCls = endInvalid ? 'border-rose-300' : (warn ? 'border-amber-300' : (hasBrs ? 'border-violet-300' : 'border-indigo-200/90'));
    const isCollapsed = compactMode && !expandedRowIds.has(String(row.id));
    if (isCollapsed) {
      const timeStr = `${row.time || '--:--'}${row.endTime ? `-${row.endTime}` : ''}`;
      const chkCount = hasBrs
        ? brs.reduce((sum, b) => sum + (Array.isArray(b.checks) ? b.checks.filter(c => String(c?.text || '').trim()).length : 0), 0)
        : (Array.isArray(row.checks) ? row.checks.filter(c => String(c?.text || '').trim()).length : 0);
      const summaryTitle = hasBrs
        ? brs.map(b => `【${b.groupLabel || '分岐'}】${b.title || '別行動'}`).join(' ／ ')
        : (row.title || '（行動未入力）');
      const metaParts = [
        (!hasBrs && row.place) ? `📍${row.place}` : '',
        (!hasBrs && row.staff) ? `👤${row.staff}` : '',
        chkCount > 0 ? `✅タスク${chkCount}件` : ''
      ].filter(Boolean);
      return `
        <div data-tl-id="${esc(row.id)}" class="dsb-tl-row rounded-2xl ${hasBrs ? 'bg-violet-50/70' : (row.kind === 'stage' ? 'bg-amber-50/90' : 'bg-white')} border ${borderCls} hover:bg-slate-50 transition">
          <button type="button" data-dsb-expand-row="${esc(row.id)}"
            class="dsb-expand-row-btn w-full text-left px-3 py-2.5 flex items-center justify-between gap-2">
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-extrabold text-navy-900 shrink-0">${esc(timeStr)}</span>
                ${durMin !== null ? `<span class="text-[10px] font-bold text-slate-500">${durMin}分</span>` : ''}
                <span class="text-[10px] font-bold text-indigo-700">${esc(kindLabel(row.kind))}</span>
                ${hasBrs ? `<span class="px-1.5 py-0.5 rounded-md bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${brs.length}分岐</span>` : ''}
              </div>
              <p class="text-sm font-extrabold text-slate-900 break-words leading-snug">${esc(summaryTitle)}</p>
              ${(metaParts.length || warn) ? `
                <p class="text-[11px] font-bold ${warn ? (endInvalid ? 'text-rose-700' : 'text-amber-800') : 'text-slate-500'} truncate">
                  ${esc([metaParts.join(' ・ '), warn].filter(Boolean).join(' ｜ '))}
                </p>
              ` : ''}
            </div>
            <span class="text-sm font-bold text-slate-400 shrink-0">›</span>
          </button>
        </div>
        ${gap > 0 ? `<p class="text-center text-[10px] font-bold text-emerald-700">⏳ 空き ${gap}分</p>` : ''}
      `;
    }
    return `
      <div data-tl-id="${esc(row.id)}" class="dsb-tl-row p-3 rounded-2xl ${hasBrs ? 'bg-violet-50/60' : (row.kind === 'stage' ? 'bg-amber-50/80' : 'bg-indigo-50/50')} border ${borderCls} space-y-2">
        <div class="flex items-center justify-between gap-1.5 flex-wrap">
          <span class="text-[11px] font-extrabold ${warn ? (endInvalid ? 'text-rose-700' : 'text-amber-800') : 'text-indigo-950'}">
            #${idx + 1}${durMin !== null ? `・${durMin}分` : ''}${warn ? ` ${warn}` : ''}
          </span>
          <div class="flex items-center gap-1 flex-wrap">
            ${compactMode ? `
              <button type="button" data-dsb-collapse-row="${esc(row.id)}"
                class="dsb-collapse-row-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[10px] font-extrabold">▲ 閉じる</button>
            ` : ''}
            <button type="button" data-dsb-ins-below="${idx}" title="この行のすぐ下に新しい行程を作成"
              class="dsb-ins-below-btn px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
              ＋下
            </button>
            ${hasBrs ? `
              <button type="button" data-dsb-br-add="${idx}" class="dsb-br-add-btn min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[11px] font-extrabold">＋分岐</button>
              <button type="button" data-dsb-br-disable="${idx}" class="dsb-br-disable-btn min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-extrabold">単一</button>
            ` : `
              <button type="button" data-dsb-br-enable="${idx}" class="dsb-br-enable-btn min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[11px] font-extrabold">🔀 分岐</button>
            `}
            <div class="flex items-center gap-1">
              <button type="button" data-dsb-mv="${idx}" data-dsb-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="上へ移動"
                class="dsb-mv-btn min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
              <button type="button" data-dsb-mv="${idx}" data-dsb-dir="1" ${idx === rows.length - 1 ? 'disabled' : ''} aria-label="下へ移動"
                class="dsb-mv-btn min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 rounded-lg border text-xs font-extrabold ${idx === rows.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
            </div>
            <button type="button" data-dsb-rm-idx="${idx}" class="dsb-rm-tl-btn ml-auto min-w-[44px] min-h-[44px] sm:min-h-[34px] px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">削除</button>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          <input type="time" step="60" aria-label="開始時刻" value="${esc(row.time || '')}"
            class="dsb-tl-time w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
          <input type="time" step="60" aria-label="終了時刻（空欄可）" value="${esc(row.endTime || '')}"
            class="dsb-tl-end w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
          <select aria-label="種類" class="dsb-tl-kind col-span-2 sm:col-span-1 w-full min-w-0 px-2 py-1.5 rounded-xl bg-white border border-indigo-200 text-xs font-extrabold">
            ${DAY_ROW_KIND_ORDER.map(k => `<option value="${k}" ${row.kind === k ? 'selected' : ''}>${esc(kindLabel(k))}</option>`).join('')}
          </select>
        </div>
        ${hasBrs ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            ${brs.map((br, bIdx) => `
              <div data-tl-br-id="${esc(br.id)}" class="dsb-tl-branch-card p-2 rounded-xl bg-white border border-violet-200 space-y-1.5">
                <div class="flex items-start gap-1.5">
                  <div class="flex-1 min-w-0">
                    ${renderRoleOrTextInput({
                      inputCls: 'dsb-br-group',
                      value: br.groupLabel,
                      roleNames,
                      placeholder: roleNames.length ? '🏷️ 対象係を選択' : '対象（例：先発係 / Aチーム）',
                      allowAll: false,
                      compact: true,
                      ariaLabel: '分岐の対象係・グループ'
                    })}
                  </div>
                  ${brs.length > 2 ? `<button type="button" data-dsb-br-rm-row="${idx}" data-dsb-br-rm-idx="${bIdx}" class="dsb-br-rm-btn px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold shrink-0">×</button>` : ''}
                </div>
                <input type="text" value="${esc(br.title)}" placeholder="行動（例：楽器搬入・受付 / 全体集合）"
                  class="dsb-br-title w-full min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
                <div class="grid grid-cols-2 gap-1">
                  <input type="text" value="${esc(br.place)}" placeholder="📍場所"
                    class="dsb-br-place w-full min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                  <input type="text" value="${esc(br.note)}" placeholder="補足（任意）"
                    class="dsb-br-note w-full min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                </div>
                ${renderChecksEditorHTML(br.checks, idx, bIdx)}
              </div>
            `).join('')}
          </div>
        ` : `
          <input type="text" value="${esc(row.title)}" placeholder="行動（例：集合・点呼 / 会場受付）"
            class="dsb-tl-title w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-start">
            <input type="text" value="${esc(row.place)}" placeholder="📍場所（例：ホール / リハ室A）"
              class="dsb-tl-place w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px]">
            ${renderRoleOrTextInput({
              inputCls: 'dsb-tl-staff',
              value: row.staff || '',
              roleNames,
              placeholder: roleNames.length ? '👤 担当係を選択（任意）' : '👤担当者（例：顧問 / アナウンス係）',
              allowAll: true,
              compact: false,
              ariaLabel: '行程の担当・係'
            })}
            <input type="text" value="${esc(row.note)}" placeholder="補足メモ（任意）"
              class="dsb-tl-note w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px]">
          </div>
          ${renderChecksEditorHTML(row.checks, idx, -1)}
        `}
      </div>
      ${gap > 0 ? `<p class="text-center text-[10px] font-extrabold text-emerald-700">⏳ 空き ${gap}分</p>` : ''}
    `;
  };

  const renderTimelineToolbarHTML = rows => (rows.length ? `
    <div class="flex items-center gap-1.5 flex-wrap">
      <button type="button" id="dsb-toggle-compact-btn"
        class="px-2.5 py-1 rounded-lg border text-[10px] font-extrabold ${compactMode ? 'bg-indigo-50 text-indigo-900 border-indigo-200' : 'bg-indigo-600 text-white border-indigo-600'}">
        ${compactMode ? '✏️ 全展開' : '📋 一覧に戻す'}
      </button>
      <button type="button" id="dsb-sort-tl-btn" class="px-2 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-[10px] font-extrabold text-indigo-700">↕ 時刻順</button>
      <details class="relative">
        <summary style="list-style:none" class="cursor-pointer select-none px-2 py-1 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-[10px] font-extrabold text-slate-700">⏱️ 全体シフト ▾</summary>
        <div class="mt-1 flex items-center gap-1 flex-wrap p-1.5 rounded-xl bg-slate-50 border border-slate-200">
          <button type="button" data-dsb-shift="-5" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">−5分</button>
          <button type="button" data-dsb-shift="-1" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">−1分</button>
          <button type="button" data-dsb-shift="1" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">＋1分</button>
          <button type="button" data-dsb-shift="5" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">＋5分</button>
        </div>
      </details>
    </div>
  ` : '');

  const renderTimelineAlertsHTML = rows => {
    const dupHtml = (!isPlanMode && typeof hasDuplicateConcertTimelineRows === 'function' && hasDuplicateConcertTimelineRows(rows)) ? `
      <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap">
        <p class="text-[11px] font-extrabold text-amber-950">⚠️ 進行表に重複した行があります（プログラム反映のダブりを整理できます）</p>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${(Array.isArray(draft.program?.items) && draft.program.items.length) ? `
            <button type="button" id="dsb-resync-prog-tl-btn"
              class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
              🔄 プログラムの最新時刻で更新（重複解消）
            </button>
          ` : ''}
          <button type="button" id="dsb-dedupe-tl-btn"
            class="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">
            🧹 重複行だけ削除
          </button>
        </div>
      </div>
    ` : '';

    const roleNames = getRoleNamesForPicker();
    let roleHtml = '';
    if (!isPlanMode && roleNames.length && rows.length) {
      const conflicts = typeof detectConcertRoleConflicts === 'function'
        ? detectConcertRoleConflicts(rows, draft.roles)
        : [];
      if (!conflicts.length) {
        roleHtml = `
          <p class="px-2.5 py-1 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[10px] font-bold text-emerald-900">
            ✅ 係分担（${roleNames.length}係）と連動中・同時刻の係重複なし
          </p>
        `;
      } else {
        roleHtml = `
          <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-300 space-y-1">
            <p class="text-[11px] font-extrabold text-rose-900">⚠️ 係・兼任メンバーの同時刻重複を検出（${conflicts.length}件）</p>
            <ul class="space-y-0.5 text-[10px] font-bold text-rose-800">
              ${conflicts.slice(0, 6).map(cf => `
                <li>・<span class="px-1 py-0.5 rounded bg-white border border-rose-200">${esc(cf.timeRange)}</span> ${cf.type === 'member' ? '👤兼任重複' : '🏷️係重複'} <strong>${esc(cf.label)}</strong>：「${esc(cf.items[0])}」と「${esc(cf.items[1])}」</li>
              `).join('')}
              ${conflicts.length > 6 ? `<li class="text-rose-600">…ほか ${conflicts.length - 6} 件</li>` : ''}
            </ul>
          </div>
        `;
      }
    }
    return [dupHtml, roleHtml].filter(Boolean).join('');
  };

  const renderSummaryBarHTML = rows => {
    const keyTimes = deriveDayKeyTimes(rows);
    const summaryItems = [
      ['⏰ 集合', keyTimes.gatherTime],
      ['🚃 出発', keyTimes.departTime],
      ['🚪 開場', keyTimes.openTime],
      [isPlanMode ? (isProjectMode ? '🎉 開始' : '🏛️ 開始') : '🎤 本番', keyTimes.stageTime],
      ['🏠 解散', keyTimes.dismissTime]
    ].filter(([, t]) => t);
    if (!summaryItems.length) return '';
    return `
      <div class="p-2.5 rounded-xl bg-navy-900 text-white flex items-center gap-1.5 flex-wrap">
        ${summaryItems.map(([label, t], i) => `
          ${i > 0 ? '<span class="text-slate-500 text-xs">›</span>' : ''}
          <span class="inline-flex items-end gap-1">
            <span class="text-[10px] font-bold text-slate-300">${label}</span>
            <span class="text-sm font-extrabold">${esc(t)}</span>
          </span>
        `).join('')}
      </div>
    `;
  };

  const renderTimelineRowsWrapHTML = rows => (rows.length ? `
    <button type="button" id="dsb-add-top-btn"
      class="w-full py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-dashed border-indigo-200 text-indigo-700 text-[11px] font-extrabold">↑ 先頭に行程を追加</button>
    <div id="dsb-tl-list" class="space-y-1.5">
      ${rows.map((row, idx) => renderRowHTML(row, idx, rows)).join('')}
    </div>
  ` : '');

  const renderAttachmentsBoxHTML = () => {
    if (isPlanMode) return '';
    const curEv = getCurrentEvent();
    const files = Array.isArray(curEv?.scheduleFiles) ? curEv.scheduleFiles : [];
    return `
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-extrabold text-slate-800">📎 添付資料（要項PDF・進行表・会場案内図：${files.length}件）</span>
        <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold cursor-pointer focus-within:ring-2 focus-within:ring-indigo-500">
          <span>📤 画像・PDFを添付する</span>
          <input type="file" id="dsb-upload-inp" accept="image/*,application/pdf" multiple class="sr-only">
        </label>
      </div>
      ${files.length ? `
        <div class="flex flex-wrap gap-1.5">
          ${files.map(f => {
            const sbRef = typeof extractSupabaseStorageRef === 'function' ? extractSupabaseStorageRef(f) : null;
            return `
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-800">
              ${sbRef
                ? `<button type="button" data-signed-bucket="${esc(sbRef.bucket)}" data-signed-path="${esc(sbRef.path)}" class="dsb-signed-file-btn hover:underline truncate max-w-[200px] text-left">📄 ${esc(f.name || '資料')}</button>`
                : `<a href="${esc(safeHttpUrl(f.url) || '#')}" target="_blank" rel="noopener noreferrer" class="hover:underline truncate max-w-[200px]">📄 ${esc(f.name || '資料')}</a>`
              }
              ${(typeof canDeleteEventScheduleFile === 'function' && canDeleteEventScheduleFile(f)) ? `
                <button type="button" data-dsb-del-fid="${esc(f.id || '')}" data-dsb-del-url="${esc(f.url || '')}" class="dsb-del-file-btn text-rose-600 font-extrabold">×</button>
              ` : ''}
            </span>
          `;
          }).join('')}
        </div>
      ` : '<p class="text-[10px] text-slate-400">コンクール要項PDFや会場マップ画像などもここから一緒に添付できます</p>'}
    `;
  };

  const renderRouteSegmentsEditorHTML = () => {
    const segs = Array.isArray(draft.routeSegments) ? draft.routeSegments : [];
    if (!segs.length) {
      return '<p class="text-[11px] font-bold text-slate-500">まだ区間リストは登録されていません。下のボタンで「行き」「途中移動」「帰り」ごとに追加すると、初詣企画などの多地点移動も見やすく表示されます。</p>';
    }
    return segs.map((seg, idx) => `
      <div class="dsb-rseg-card p-2.5 rounded-xl bg-white border border-sky-200 space-y-2" data-rseg-id="${esc(seg.id || `rseg_${idx + 1}`)}" data-rseg-idx="${idx}">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 min-w-0 flex-1">
            <span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 text-[10px] font-extrabold shrink-0">区間 ${idx + 1}</span>
            <input type="text" class="dsb-rseg-label dsb-rseg-in min-w-0 flex-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold" value="${esc(seg.label || '')}" placeholder="例：行き / 途中移動 / 帰り">
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-dsb-mv-rseg="${idx}" data-dsb-rseg-dir="-1" ${idx === 0 ? 'disabled' : ''} class="dsb-mv-rseg-btn px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[10px] font-extrabold">↑</button>
            <button type="button" data-dsb-mv-rseg="${idx}" data-dsb-rseg-dir="1" ${idx === segs.length - 1 ? 'disabled' : ''} class="dsb-mv-rseg-btn px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[10px] font-extrabold">↓</button>
            <button type="button" data-dsb-rm-rseg="${idx}" class="dsb-rm-rseg-btn px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-extrabold">削除</button>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">出発</label>
            <input type="text" class="dsb-rseg-from dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" value="${esc(seg.from || '')}" placeholder="例：海老名駅">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">到着</label>
            <input type="text" class="dsb-rseg-to dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" value="${esc(seg.to || '')}" placeholder="例：町田駅">
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">発時刻</label>
            <input type="time" class="dsb-rseg-dep dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" value="${esc(seg.depTime || '')}">
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">着時刻</label>
            <input type="time" class="dsb-rseg-arr dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold" value="${esc(seg.arrTime || '')}">
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label class="block text-[10px] font-bold text-slate-600 mb-0.5">運賃（任意）</label>
            <input type="text" class="dsb-rseg-fare dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" value="${esc(seg.fare || '')}" placeholder="例：310円(IC)">
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <input type="text" class="dsb-rseg-transit dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" value="${esc(seg.transit || '')}" placeholder="路線・手段（例：小田急線 急行）">
          <input type="text" class="dsb-rseg-note dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" value="${esc(seg.note || '')}" placeholder="メモ（例：北口改札前で待機）">
        </div>
        <input type="url" class="dsb-rseg-url dsb-rseg-in w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs" value="${esc(seg.url || '')}" placeholder="この区間の乗換・マップ共有URL（任意）">
      </div>
    `).join('');
  };

  const renderTimelineTabHTML = () => {
    const curEv = getCurrentEvent();
    const files = (!isPlanMode && Array.isArray(curEv?.scheduleFiles)) ? curEv.scheduleFiles : [];
    const rows = draft.timeline;
    const keyTimes = deriveDayKeyTimes(rows);
    const searchArriveHm = keyTimes.stationArriveTime || keyTimes.mustArriveTime || '09:30';
    const links = buildTransitSearchLinks({
      origin: draft.originPlace,
      destination: draft.destinationPlace || venueName,
      stationDest: draft.transitToStation || venueName,
      dateIso: cleanDate,
      arriveTimeHm: searchArriveHm
    });
    const presets = getDayRowPresets(isPlanMode, draft, venueName, isProjectMode);
    const linkedPracticeSlots = (isPlanMode && Array.isArray(dp?.timetable)) ? dp.timetable : [];
    const rsegCount = Array.isArray(draft.routeSegments) ? draft.routeSegments.length : 0;
    const routePreviewText = rsegCount
      ? `✅ ${rsegCount}区間登録済`
      : (draft.routeMemo.summary ? `✅ ${draft.routeMemo.summary}` : 'タップで開く');
    const genPanelInner = `
      <div class="flex items-end gap-2 flex-wrap">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">${isPlanMode ? (isProjectMode ? '🎉 企画開始時刻' : '🏛️ 練習・企画開始時刻') : '🎤 本番出演時刻'}</label>
          <input id="dsb-gen-stage" type="time" step="60" value="${esc(genStageHm || '')}" class="px-2.5 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-extrabold">
        </div>
        <button type="button" id="dsb-gen-btn"
          class="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-[11px] font-extrabold shadow-sm">⚡ この時刻から標準の行程を作る</button>
      </div>
      <p class="text-[10px] font-bold text-slate-500">集合〜移動〜受付〜${isPlanMode ? (isProjectMode ? '企画本編' : '練習・企画') : 'リハ〜本番'}〜解散のたたき台を作ります。あとは各行の時刻を自由に直してください（他の行は勝手に動きません）。</p>
      <p class="text-[10px] font-bold text-indigo-800">※細かい練習メニュー（発声・曲・パート練）は「練習予定」で管理します。ここでは集合・移動・本番/企画の全体行程のみ記入してください。</p>
    `;

    return `
      ${linkedPracticeSlots.length ? `
        <section class="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-200 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-xs font-extrabold text-indigo-950">📋 この日の練習予定（練習予定作成で設定済・ここへの二重入力は不要）</p>
            ${(typeof canEditPlan === 'function' && canEditPlan()) ? `
              <button type="button" id="dsb-jump-create-plan-btn" class="px-2.5 py-1 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-[10px] font-extrabold shrink-0">📝 練習予定を編集 ›</button>
            ` : ''}
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${linkedPracticeSlots.map(s => `
              <span class="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-bold text-slate-800">
                ${esc(s.time || `${s.startTime || ''}〜${s.endTime || ''}`)} ${esc(s.title || '練習コマ')}
              </span>
            `).join('')}
          </div>
        </section>
      ` : ''}
      <!-- Step 1: 当日タイムテーブル -->
      <section class="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5 sm:space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-xs font-extrabold text-slate-900">① ⏱️ 当日タイムテーブル（<span id="dsb-tl-count">${rows.length}</span>行）</p>
          <div id="dsb-tl-toolbar">${renderTimelineToolbarHTML(rows)}</div>
        </div>

        <div id="dsb-tl-alerts" class="space-y-2">${renderTimelineAlertsHTML(rows)}</div>
        <div id="dsb-summary-bar">${renderSummaryBarHTML(rows)}</div>

        ${rows.length ? `
          <details class="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200">
            <summary class="cursor-pointer select-none text-[10px] font-extrabold text-amber-950">⚡ ${stageWord}時刻から標準の行程で作り直す（今の行程は置き換え）</summary>
            <div class="mt-2 space-y-1.5">${genPanelInner}</div>
          </details>
        ` : `
          <div class="p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2">
            <p class="text-[11px] font-extrabold text-amber-950">まずは${stageWord}時刻からたたき台を作るか、下の「よく使う行程」から1行ずつ追加してください</p>
            ${genPanelInner}
          </div>
        `}

        <details class="p-2.5 rounded-xl bg-slate-50 border border-slate-200" ${rows.length ? '' : 'open'}>
          <summary class="cursor-pointer select-none text-[10px] font-extrabold text-slate-700">＋ よく使う行程をワンタップ追加${rows.length ? '（タップで開く）' : ''}</summary>
          <div class="mt-2 space-y-2">
            <div class="inline-flex bg-white p-0.5 rounded-xl border border-slate-200 gap-0.5">
              <button type="button" data-dsb-addpos="top"
                class="dsb-addpos-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${addPos === 'top' ? 'bg-navy-900 text-white' : 'text-slate-600'}">⬆ 先頭に（逆算で組む）</button>
              <button type="button" data-dsb-addpos="end"
                class="dsb-addpos-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${addPos === 'end' ? 'bg-navy-900 text-white' : 'text-slate-600'}">⬇ 末尾に</button>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${presets.map(p => `
                <button type="button" data-dsb-preset="${esc(p.key)}"
                  class="dsb-preset-btn px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-[10px] font-extrabold text-slate-800">
                  ${esc(p.label)}${p.dur ? `<span class="text-slate-400 font-bold"> ${p.dur}分</span>` : ''}
                </button>
              `).join('')}
            </div>
            <p class="text-[10px] font-bold text-slate-500">「⬆ 先頭に」を選ぶと、いちばん上の行の開始時刻に終わるように前へ追加します（${stageWord}から前へ順に積み上げる逆算）。</p>
          </div>
        </details>

        <div id="dsb-tl-list-wrap" class="space-y-1.5">${renderTimelineRowsWrapHTML(rows)}</div>
        <button type="button" id="dsb-add-tl-btn"
          class="w-full py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">＋ 次の行程を追加</button>
      </section>

      <!-- Step 2: ルート・乗換案内 -->
      <details class="p-3 sm:p-4 rounded-2xl bg-sky-50/70 border border-sky-200" ${rsegCount > 0 ? 'open' : ''}>
        <summary class="cursor-pointer select-none flex items-center justify-between gap-2 flex-wrap text-xs font-extrabold text-slate-900">
          <span>② 🗺️ 移動経路・乗換案内（<span id="dsb-route-arrive-label">${esc(searchArriveHm)}</span> 着）</span>
          <span id="dsb-route-summary-preview" class="text-[10px] font-bold text-sky-900 truncate max-w-[220px]">${esc(routePreviewText)}</span>
        </summary>
        <div class="mt-2.5 space-y-3">
          <!-- 多区間ルートリスト（行き・途中移動・帰り） -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-[11px] font-extrabold text-sky-950">🚃 移動区間リスト（行き・途中移動・帰り）</p>
              <div class="flex items-center gap-1 flex-wrap">
                <button type="button" data-dsb-add-rseg="行き" class="dsb-add-rseg-btn px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">＋ 行き</button>
                <button type="button" data-dsb-add-rseg="途中移動" class="dsb-add-rseg-btn px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-extrabold">＋ 途中移動</button>
                <button type="button" data-dsb-add-rseg="帰り" class="dsb-add-rseg-btn px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-extrabold">＋ 帰り</button>
              </div>
            </div>
            <div id="dsb-rseg-list" class="space-y-2">${renderRouteSegmentsEditorHTML()}</div>
          </div>

          <details class="p-2.5 rounded-xl bg-white/80 border border-sky-200">
            <summary class="cursor-pointer select-none text-[11px] font-extrabold text-slate-800">🔎 乗換・マップ検索ツール＆単一行メモ（従来形式）</summary>
            <div class="mt-2 space-y-2.5">
              ${vObj?.access_info ? `<p class="text-[10px] font-bold text-sky-900">会場DB: ${esc(vObj.access_info)}</p>` : ''}

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">出発駅・学校（次回も記憶）</label>
                  <input id="dsb-origin" type="text" value="${esc(draft.originPlace)}" placeholder="例: 海老名駅"
                    class="dsb-live-in w-full px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-xs font-bold text-slate-900">
                </div>
                <div>
                  <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">到着駅（乗換案内用・会場DB補完）</label>
                  <input id="dsb-station" type="text" value="${esc(draft.transitToStation)}" placeholder="例: 日本大通り駅"
                    class="dsb-live-in w-full px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-xs font-bold text-slate-900">
                </div>
                <div>
                  <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">目的地・会場（Googleマップ用）</label>
                  <input id="dsb-dest" type="text" value="${esc(draft.destinationPlace)}" placeholder="例: 神奈川県民ホール"
                    class="dsb-live-in w-full px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-xs font-bold text-slate-900">
                </div>
              </div>

              <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
                <a id="dsb-link-yahoo" href="${esc(links.yahooUrl)}" target="_blank" rel="noopener noreferrer"
                  class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
                  🚃 Yahoo!乗換案内（<span class="dsb-arrive-hm">${esc(searchArriveHm)}</span>駅着）↗
                </a>
                <a id="dsb-link-jorudan" href="${esc(links.jorudanUrl)}" target="_blank" rel="noopener noreferrer"
                  class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-sky-300 text-sky-900 text-[11px] font-extrabold">
                  🚆 ジョルダン（<span class="dsb-arrive-hm">${esc(searchArriveHm)}</span>着）↗
                </a>
                <a id="dsb-link-gmap" href="${esc(links.googleUrl || 'https://www.google.com/maps')}" target="_blank" rel="noopener noreferrer"
                  class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-emerald-300 text-emerald-800 text-[11px] font-extrabold">
                  🗺️ Googleマップ ↗
                </a>
              </div>
              <p class="text-[10px] font-bold text-sky-900">💡 検索の到着時刻は①の「🚃 移動」行の終了時刻（なければ受付時刻）です。調べた列車に合わせて①の時刻を直してください。</p>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div class="sm:col-span-2">
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">調べた利用列車・ルートメモ（しおりに表示）</label>
                  <input id="dsb-route-summary" type="text" value="${esc(draft.routeMemo.summary)}"
                    placeholder="例: 08:38 海老名発 小田急急行 → 横浜乗換 → 09:26 日本大通り着"
                    class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-slate-600 mb-0.5">交通費メモ（任意）</label>
                  <input id="dsb-route-fare" type="text" value="${esc(draft.routeMemo.fare)}"
                    placeholder="例: 片道680円(IC)"
                    class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                </div>
              </div>
              <div>
                <input id="dsb-route-url" type="url" value="${esc(draft.routeMemo.routeUrl)}"
                  placeholder="乗換案内・Googleマップの検索結果共有URLを貼り付けると部員が1タップで開けます（任意）"
                  class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
              </div>
            </div>
          </details>
        </div>
      </details>

      <!-- Step 3: 持ち物・服装・注意事項 & 配布資料（PDF/画像）添付 -->
      <details class="p-3 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200">
        <summary class="cursor-pointer select-none flex items-center justify-between gap-2 flex-wrap text-xs font-extrabold text-slate-900">
          <span>③ 🎒 持ち物・服装・注意事項 ＆ 📎 資料添付</span>
          <span class="text-[10px] font-bold text-slate-500">${[
            draft.belongings ? '持ち物あり' : '',
            draft.attire ? '服装あり' : '',
            (!isPlanMode && files.length) ? `資料${files.length}件` : ''
          ].filter(Boolean).join('・') || 'タップで開く'}</span>
        </summary>
        <div class="mt-2.5 space-y-2.5">
          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-[10px] font-bold text-slate-500">持ち物ワンタップ追加：</span>
            ${BELONGINGS_QUICK_PRESETS.map(item => `
              <button type="button" data-dsb-add-bel="${esc(item)}"
                class="dsb-add-bel-btn px-2 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-[10px] font-bold text-slate-700">
                ＋${esc(item)}
              </button>
            `).join('')}
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">🎒 持ち物リスト</label>
              <textarea id="dsb-belongings" rows="3" placeholder="・楽譜（黒ファイル）&#10;・交通系ICカード..."
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">${esc(draft.belongings)}</textarea>
            </div>
            <div class="space-y-1.5">
              <div>
                <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">👔 服装・身だしなみ</label>
                <input id="dsb-attire" type="text" value="${esc(draft.attire)}" placeholder="例: 正装（ブレザー・ネクタイ/リボン・黒靴）"
                  class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
              </div>
              <div>
                <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">⚠️ 注意事項・緊急連絡</label>
                <textarea id="dsb-precautions" rows="2" placeholder="例: 電車遅延時は無理せずアプリ欠席連絡＆顧問へ連絡"
                  class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">${esc(draft.precautions)}</textarea>
              </div>
            </div>
          </div>

          ${!isPlanMode ? `
            <div id="dsb-attachments-box" class="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
              ${renderAttachmentsBoxHTML()}
            </div>
          ` : ''}
        </div>
      </details>
    `;
  };

  const updateTabCounters = root => {
    if (!root || isPlanMode) return;
    const setCnt = (id, n) => {
      const el = root.querySelector(`#${id}`);
      if (el) el.textContent = n > 0 ? `(${n})` : '';
    };
    setCnt('dsb-tab-cnt-timeline', draft.timeline.length);
    setCnt('dsb-tab-cnt-program', Array.isArray(draft.program?.items) ? draft.program.items.filter(x => x.rowType === 'item').length : 0);
    setCnt('dsb-tab-cnt-roles', Array.isArray(draft.roles) ? draft.roles.length : 0);
    setCnt('dsb-tab-cnt-packing', Array.isArray(draft.packing) ? draft.packing.length : 0);
    root.querySelectorAll('.dsb-tab-btn').forEach(btn => {
      const active = btn.dataset.dsbTab === activeTab;
      btn.className = `dsb-tab-btn px-2 py-2 sm:py-1.5 rounded-xl text-[11px] font-extrabold transition text-center ${active ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white'}`;
    });
  };

  const refreshSearchHrefs = root => {
    if (!root) return;
    const kt = deriveDayKeyTimes(draft.timeline);
    const stHm = kt.stationArriveTime || kt.mustArriveTime || '09:30';
    const lk = buildTransitSearchLinks({
      origin: draft.originPlace,
      destination: draft.destinationPlace || venueName,
      stationDest: draft.transitToStation || venueName,
      dateIso: cleanDate,
      arriveTimeHm: stHm
    });
    const gEl = root.querySelector('#dsb-link-gmap');
    const yEl = root.querySelector('#dsb-link-yahoo');
    const jEl = root.querySelector('#dsb-link-jorudan');
    if (gEl) gEl.href = lk.googleUrl || 'https://www.google.com/maps';
    if (yEl) yEl.href = lk.yahooUrl;
    if (jEl) jEl.href = lk.jorudanUrl;
    const arriveLbl = root.querySelector('#dsb-route-arrive-label');
    if (arriveLbl) arriveLbl.textContent = stHm;
    root.querySelectorAll('.dsb-arrive-hm').forEach(el => { el.textContent = stHm; });
  };

  const bindTimelineRolePickers = (root, scopeEl) => {
    if (typeof bindConcertRolePickerEvents !== 'function' || !scopeEl) return;
    const onCreateRoleFromTimeline = !isPlanMode ? (roleName => {
      syncDomToDraft(root);
      if (typeof ensureConcertRoleInDraft === 'function') {
        const res = ensureConcertRoleInDraft(draft, roleName);
        if (res?.created) {
          showToast(`✨ 係「${res.role.name}」を新しく作成して割り当てました`, 'success');
        }
      }
      refreshTimelineOnly(root);
    }) : null;
    bindConcertRolePickerEvents(scopeEl, () => {
      syncDomToDraft(root);
      const alertsEl = root.querySelector('#dsb-tl-alerts');
      if (alertsEl) alertsEl.innerHTML = renderTimelineAlertsHTML(draft.timeline);
    }, onCreateRoleFromTimeline);
  };

  const refreshTimelineOnly = root => {
    if (!root || activeTab !== 'timeline') return;
    const rows = draft.timeline;
    const countEl = root.querySelector('#dsb-tl-count');
    if (countEl) countEl.textContent = String(rows.length);
    const toolbarEl = root.querySelector('#dsb-tl-toolbar');
    if (toolbarEl) toolbarEl.innerHTML = renderTimelineToolbarHTML(rows);
    const alertsEl = root.querySelector('#dsb-tl-alerts');
    if (alertsEl) alertsEl.innerHTML = renderTimelineAlertsHTML(rows);
    const sumEl = root.querySelector('#dsb-summary-bar');
    if (sumEl) sumEl.innerHTML = renderSummaryBarHTML(rows);
    const listWrap = root.querySelector('#dsb-tl-list-wrap');
    if (listWrap) {
      listWrap.innerHTML = renderTimelineRowsWrapHTML(rows);
      bindTimelineRolePickers(root, listWrap);
    }
    root.querySelectorAll('.dsb-addpos-btn').forEach(b => {
      const isActive = (b.dataset.dsbAddpos === 'top') === (addPos === 'top');
      b.className = `dsb-addpos-btn px-2 py-1 rounded-lg text-[10px] font-extrabold ${isActive ? 'bg-navy-900 text-white' : 'text-slate-600'}`;
    });
    updateTabCounters(root);
    refreshSearchHrefs(root);
  };

  const renderActiveTabPanel = root => {
    if (!root) return;
    const panel = root.querySelector('#dsb-tab-panel');
    if (!panel) return;
    const curEv = getCurrentEvent();
    if (!isPlanMode && activeTab === 'program' && typeof renderConcertProgramTabHTML === 'function') {
      panel.innerHTML = renderConcertProgramTabHTML(draft, curEv);
    } else if (!isPlanMode && activeTab === 'roles' && typeof renderConcertRolesTabHTML === 'function') {
      panel.innerHTML = renderConcertRolesTabHTML(draft);
    } else if (!isPlanMode && activeTab === 'packing' && typeof renderConcertPackingTabHTML === 'function') {
      panel.innerHTML = renderConcertPackingTabHTML(draft);
    } else {
      panel.innerHTML = renderTimelineTabHTML();
      const listWrap = panel.querySelector('#dsb-tl-list-wrap');
      if (listWrap) bindTimelineRolePickers(root, listWrap);
    }

    if (!isPlanMode && activeTab !== 'timeline' && typeof bindConcertTabActions === 'function') {
      bindConcertTabActions(panel, draft, curEv, venueName, () => {
        renderActiveTabPanel(root);
      }, nextTab => {
        activeTab = nextTab || 'timeline';
        renderActiveTabPanel(root);
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    }
    updateTabCounters(root);
  };

  const leaveToReturnTab = async (force = false) => {
    if (!force && !(await confirmLeaveDayScheduleBuilderAsync())) return;
    _dsbActiveSession = null;
    ui.tab = safeReturnTab;
    renderView();
    if (typeof pushCurrentHistoryState === 'function') pushCurrentHistoryState(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const appendCheckToRowOrBranch = (rIdx, bIdx = -1) => {
    const row = draft.timeline[rIdx];
    if (!row) return null;
    const defaultAsg = (bIdx >= 0 && Array.isArray(row.branches) && row.branches[bIdx])
      ? String(row.branches[bIdx].groupLabel || '')
      : String(row.staff || '');
    const newChk = { id: genId('dtc'), text: '', assignee: defaultAsg, done: false, doneBy: '', doneAt: '' };
    if (bIdx >= 0 && Array.isArray(row.branches) && row.branches[bIdx]) {
      if (!Array.isArray(row.branches[bIdx].checks)) row.branches[bIdx].checks = [];
      row.branches[bIdx].checks.push(newChk);
    } else {
      if (!Array.isArray(row.checks)) row.checks = [];
      row.checks.push(newChk);
    }
    return newChk;
  };

    const handleSave = async (root, btn) => {
    if (!sb) return;
    syncDomToDraft(root);
    const badRowIdx = (Array.isArray(draft.timeline) ? draft.timeline : []).findIndex(r => {
      if (!r) return false;
      const s = parseDayHm(r.time);
      const e = parseDayHm(r.endTime);
      return s !== null && e !== null && e <= s;
    });
    if (badRowIdx >= 0) {
      const badRow = draft.timeline[badRowIdx];
      showToast(`行程 #${badRowIdx + 1}「${badRow.title || '無題'}」の終了時刻が開始時刻以前になっています。修正してから保存してください。`, 'warn');
      return;
    }
    const kt = deriveDayKeyTimes(draft.timeline);
    draft.gatherTime = kt.gatherTime || '';
    draft.gatherPlace = kt.gatherPlace || '';
    draft.openTime = kt.openTime || '';
    draft.mustArriveTime = kt.mustArriveTime || '';
    draft.mustArrivePlace = kt.mustArrivePlace || '';
    draft.stageTime = kt.stageTime || '';
    draft.dismissTime = kt.dismissTime || '';
    draft.dismissPlace = kt.dismissPlace || '';
    const canPublish = typeof canPublishDaySchedule === 'function' ? canPublishDaySchedule() : canManageEvents();
    const mode = btn.dataset.dsbSave || (canPublish ? 'published' : 'draft');
    const wantPublish = canPublish && mode !== 'draft';
    draft.routeSegments = normalizeRouteSegments(draft.routeSegments);
    if (draft.routeSegments.length > 0) {
      const segSum = formatRouteSegmentsSummary(draft.routeSegments);
      if (!String(draft.routeMemo?.summary || '').trim() && segSum.summary) draft.routeMemo.summary = segSum.summary;
      if (!String(draft.routeMemo?.fare || '').trim() && segSum.fare) draft.routeMemo.fare = segSum.fare;
    }
    if (wantPublish) {
      const hasAnyExplicitTime = Boolean(
        draft.gatherTime ||
        draft.mustArriveTime ||
        draft.stageTime ||
        (Array.isArray(draft.timeline) && draft.timeline.some(r => r && r.time)) ||
        (Array.isArray(draft.program?.items) && draft.program.items.length > 0) ||
        (Array.isArray(draft.roles) && draft.roles.length > 0) ||
        (Array.isArray(draft.packing) && draft.packing.length > 0)
      );
      if (!hasAnyExplicitTime) {
        showToast('公開する前に集合・本番時刻、行程、またはプログラム等を入力してください（未定の場合は「下書き保存」をご利用ください）', 'warn');
        return;
      }
    }
    draft.status = wantPublish ? 'published' : 'draft';

    if (draft.originPlace) {
      try { localStorage.setItem('choirlog_default_origin', draft.originPlace); } catch (_) {}
    }

    const curEv = getCurrentEvent();
    root.querySelectorAll('.dsb-save-btn').forEach(b => { b.disabled = true; });
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const rpcName = isPlanMode ? 'save_plan_day_schedule' : 'save_event_day_schedule';
      const expectedTs = isPlanMode
        ? (dp?.updated_at || null)
        : (curEv?.updatedAt || null);
      const rpcArgs = isPlanMode
        ? {
            p_date: cleanDate,
            p_day_schedule: draft,
            p_default_origin: draft.originPlace || null,
            p_expected_updated_at: expectedTs
          }
        : {
            p_event_id: String(curEv.id),
            p_day_schedule: draft,
            p_default_origin: draft.originPlace || null,
            p_expected_updated_at: expectedTs
          };
      let { data, error } = await sb.rpc(rpcName, rpcArgs);
      if (error && /p_expected_updated_at|function .* does not exist/i.test(String(error.message || ''))) {
        const { p_expected_updated_at: _exp, ...legacyArgs } = rpcArgs;
        const retry = await sb.rpc(rpcName, legacyArgs);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        const msg = String(error.message || '');
        if (/save_plan_day_schedule|does not exist|schema cache/i.test(msg) && isPlanMode) {
          showToast('先に Supabase SQL Editor で docs/migration_plan_branches_v20_62.sql を実行してください', 'error');
        } else if (/save_event_day_schedule|does not exist|schema cache/i.test(msg)) {
          showToast('先に Supabase SQL Editor で docs/migration_gcal_filter_v20_60.sql を実行してください', 'error');
        } else {
          showToast(`保存エラー：${msg}`, 'error');
        }
        root.querySelectorAll('.dsb-save-btn').forEach(b => { b.disabled = false; });
        return;
      }
      if (!data?.ok) {
        showToast(data?.error || '保存に失敗しました', 'error');
        root.querySelectorAll('.dsb-save-btn').forEach(b => { b.disabled = false; });
        return;
      }

      const savedSchedule = data.daySchedule || draft;
      const appliedStatus = String(data.status || savedSchedule.status || draft.status);
      if (isPlanMode) {
        db.dailyPlans = db.dailyPlans || {};
        if (data.plan && typeof data.plan === 'object') {
          db.dailyPlans[cleanDate] = data.plan;
        } else {
          const existingDp = db.dailyPlans[cleanDate] || (typeof getPlanByDate === 'function' ? getPlanByDate(cleanDate) : { date: cleanDate });
          db.dailyPlans[cleanDate] = { ...existingDp, date: cleanDate, day_schedule: savedSchedule, updated_at: data.updatedAt || existingDp.updated_at };
        }
      } else {
        const targetEvObj = (db.events || []).find(x => String(x.id) === String(curEv.id));
        if (targetEvObj) {
          targetEvObj.daySchedule = savedSchedule;
          if (data.updatedAt) targetEvObj.updatedAt = String(data.updatedAt);
        }
      }

      leaveToReturnTab(true);
      showToast(
        appliedStatus === 'draft'
          ? `💾 「${targetTitle}」の当日予定を下書き保存しました`
          : `✅ 「${targetTitle}」の当日予定を公開しました！`,
        'success'
      );

      if (mode === 'submit_task' && linkedTask && typeof openAdminTaskSubmitModal === 'function') {
        const summaryLine = [
          `【${formatShortDate(cleanDate)} ${targetTitle} 当日予定・経路作成済】`,
          draft.gatherTime ? `・集合：${draft.gatherTime}${draft.gatherPlace ? `（${draft.gatherPlace}）` : ''}` : '',
          draft.stageTime ? `・${isPlanMode ? '練習開始' : '本番出演'}：${draft.stageTime}` : '',
          draft.dismissTime ? `・解散予定：${draft.dismissTime}` : '',
          draft.routeMemo?.summary ? `・移動経路：${draft.routeMemo.summary}${draft.routeMemo.fare ? `（${draft.routeMemo.fare}）` : ''}` : ''
        ].filter(Boolean).join('\n');

        const targetTaskItem = linkedSub || linkedTask;
        if (!String(targetTaskItem.submission_note || '').trim()) {
          targetTaskItem.submission_note = summaryLine;
        }
        setTimeout(() => {
          openAdminTaskSubmitModal(linkedTask, linkedSub);
        }, 80);
      }
    } catch (err) {
      showToast(`通信エラー：${err?.message || err}`, 'error');
      root.querySelectorAll('.dsb-save-btn').forEach(b => { b.disabled = false; });
    }
  };

  const bindDelegatedEvents = root => {
    if (root.dataset.dsbBound === '1') return;
    root.dataset.dsbBound = '1';

    const blankPreset = { kind: 'normal', title: '', dur: 15, place: '' };
    const focusRowTitle = rowObj => {
      if (!rowObj) return;
      const el = root.querySelector(`[data-tl-id="${String(rowObj.id).replace(/"/g, '')}"] .dsb-tl-title`);
      if (!el) return;
      el.focus();
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
    };
    const focusCheckInput = chkObj => {
      if (!chkObj) return;
      const el = root.querySelector(`[data-chk-id="${String(chkObj.id).replace(/"/g, '')}"] .dsb-chk-text`);
      if (!el) return;
      el.focus();
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
    };

    // O(1) 入力同期（再描画ゼロ・全DOM走査ゼロ）
    root.addEventListener('input', e => {
      const t = e.target;
      if (!t || !t.tagName) return;
      const id = t.id || '';
      if (id === 'dsb-origin' || id === 'dsb-dest' || id === 'dsb-station') {
        if (id === 'dsb-origin') draft.originPlace = t.value.trim();
        else if (id === 'dsb-dest') draft.destinationPlace = t.value.trim();
        else if (id === 'dsb-station') draft.transitToStation = t.value.trim();
        refreshSearchHrefs(root);
        return;
      }
      if (id === 'dsb-gen-stage') { genStageHm = t.value.trim() || genStageHm; return; }
      if (id === 'dsb-route-summary') {
        draft.routeMemo.summary = t.value.trim();
        const pv = root.querySelector('#dsb-route-summary-preview');
        if (pv && !(Array.isArray(draft.routeSegments) && draft.routeSegments.length)) {
          pv.textContent = draft.routeMemo.summary ? `✅ ${draft.routeMemo.summary}` : 'タップで開く';
        }
        return;
      }
      if (id === 'dsb-route-fare') { draft.routeMemo.fare = t.value.trim(); return; }
      if (id === 'dsb-route-url') { draft.routeMemo.routeUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(t.value.trim()) : ''; return; }
      if (t.classList.contains('dsb-rseg-in')) {
        const card = t.closest('.dsb-rseg-card');
        if (card) {
          const idx = Number(card.dataset.rsegIdx);
          if (Array.isArray(draft.routeSegments) && draft.routeSegments[idx]) {
            const seg = draft.routeSegments[idx];
            if (t.classList.contains('dsb-rseg-label')) seg.label = t.value.trim();
            else if (t.classList.contains('dsb-rseg-from')) seg.from = t.value.trim();
            else if (t.classList.contains('dsb-rseg-to')) seg.to = t.value.trim();
            else if (t.classList.contains('dsb-rseg-dep')) seg.depTime = t.value.trim();
            else if (t.classList.contains('dsb-rseg-arr')) seg.arrTime = t.value.trim();
            else if (t.classList.contains('dsb-rseg-transit')) seg.transit = t.value.trim();
            else if (t.classList.contains('dsb-rseg-fare')) seg.fare = t.value.trim();
            else if (t.classList.contains('dsb-rseg-note')) seg.note = t.value.trim();
            else if (t.classList.contains('dsb-rseg-url')) seg.url = typeof safeHttpUrl === 'function' ? safeHttpUrl(t.value.trim()) : '';
          }
        }
        return;
      }
      if (id === 'dsb-belongings') { draft.belongings = t.value.trim(); return; }
      if (id === 'dsb-attire') { draft.attire = t.value.trim(); return; }
      if (id === 'dsb-precautions') { draft.precautions = t.value.trim(); return; }

      const rowEl = t.closest('.dsb-tl-row');
      if (rowEl && !t.classList.contains('dsb-tl-time') && !t.classList.contains('dsb-tl-end') && !t.classList.contains('dsb-tl-kind')) {
        syncSingleRowDomToDraft(rowEl);
      }
    });

    // 時刻・種別・チェックボックス・資料アップロードの change 委譲
    let _dsbUploadingFiles = false;
    root.addEventListener('change', async e => {
      const t = e.target;
      if (!t) return;

      if (t.id === 'dsb-upload-inp') {
        if (_dsbUploadingFiles) { t.value = ''; return; }
        const curEv = getCurrentEvent();
        const uploadFiles = Array.from(t.files || []);
        t.value = '';
        if (!uploadFiles.length || !sb || !curEv) return;
        _dsbUploadingFiles = true;
        t.disabled = true;
        showToast(`📤 資料（${uploadFiles.length}件）をアップロード中…`, 'info');
        let latestList = null;
        try {
          for (const file of uploadFiles) {
            const meta = await uploadEventScheduleFile(curEv.id, file, curEv.name || '');
            const { data, error } = await sb.rpc('append_event_schedule_file', { p_event_id: curEv.id, p_file: meta });
            if (error) throw new Error(error.message);
            latestList = Array.isArray(data) ? data : latestList;
          }
          showToast(`📎 資料（${uploadFiles.length}件）を添付しました`, 'success');
        } catch (err) {
          showToast(`アップロードエラー: ${err?.message || err}`, 'error');
        } finally {
          _dsbUploadingFiles = false;
          if (t.isConnected) t.disabled = false;
          if (latestList) {
            const target = (db.events || []).find(x => String(x.id) === String(curEv.id));
            if (target) target.scheduleFiles = latestList;
          }
          if (root.isConnected) {
            const box = root.querySelector('#dsb-attachments-box');
            if (box) box.innerHTML = renderAttachmentsBoxHTML();
          }
        }
        return;
      }

      const rowEl = t.closest('.dsb-tl-row');
      if (!rowEl) return;
      const row = draft.timeline.find(r => String(r.id) === String(rowEl.dataset.tlId));
      if (!row) return;

      if (t.classList.contains('dsb-tl-time')) {
        const oldS = parseDayHm(row.time);
        const oldE = parseDayHm(row.endTime);
        row.time = t.value.trim();
        const newS = parseDayHm(row.time);
        if (oldS !== null && oldE !== null && oldE > oldS && newS !== null) {
          row.endTime = fmtDayHm(newS + (oldE - oldS));
        }
        refreshTimelineOnly(root);
        return;
      }
      if (t.classList.contains('dsb-tl-end')) {
        row.endTime = t.value.trim();
        refreshTimelineOnly(root);
        return;
      }
      if (t.classList.contains('dsb-tl-kind')) {
        row.kind = t.value || 'normal';
        refreshTimelineOnly(root);
        return;
      }
      if (t.classList.contains('dsb-chk-done')) {
        syncSingleRowDomToDraft(rowEl);
      }
    });

    // Enter で進行内タスクを連続追加
    root.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const inp = e.target?.closest?.('.dsb-chk-text');
      if (!inp) return;
      e.preventDefault();
      const rowEl = inp.closest('.dsb-tl-row');
      if (rowEl) syncSingleRowDomToDraft(rowEl);
      const rIdx = Number(inp.dataset.dsbChkEnterRow);
      const bIdx = inp.dataset.dsbChkEnterBr !== undefined ? Number(inp.dataset.dsbChkEnterBr) : -1;
      const created = appendCheckToRowOrBranch(rIdx, bIdx);
      refreshTimelineOnly(root);
      focusCheckInput(created);
    });

    // 全ボタンの click 委譲
    root.addEventListener('click', async e => {
      const btn = e.target?.closest?.('button');
      if (!btn || !root.contains(btn)) return;

      if (btn.id === 'dsb-back-btn') {
        leaveToReturnTab(false);
        return;
      }
      if (btn.id === 'dsb-jump-create-plan-btn') {
        if (await confirmLeaveDayScheduleBuilderAsync()) {
          ui.selectedPlanDate = cleanDate;
          ui.selectedPlanDateManual = true;
          ui.tab = 'createPlan';
          renderView();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      if (btn.classList.contains('dsb-add-rseg-btn')) {
        syncDomToDraft(root);
        if (!Array.isArray(draft.routeSegments)) draft.routeSegments = [];
        const label = String(btn.dataset.dsbAddRseg || '').trim();
        const prev = draft.routeSegments[draft.routeSegments.length - 1] || null;
        draft.routeSegments.push({
          id: genId('rseg'),
          label,
          from: label === '行き' ? (draft.originPlace || '') : (prev?.to || ''),
          to: label === '行き' ? (draft.transitToStation || draft.destinationPlace || '') : (label === '帰り' ? (draft.originPlace || '') : ''),
          depTime: '',
          arrTime: '',
          transit: '',
          fare: '',
          note: '',
          url: ''
        });
        const listEl = root.querySelector('#dsb-rseg-list');
        if (listEl) listEl.innerHTML = renderRouteSegmentsEditorHTML();
        const pv = root.querySelector('#dsb-route-summary-preview');
        if (pv) pv.textContent = `✅ ${draft.routeSegments.length}区間登録済`;
        return;
      }
      if (btn.classList.contains('dsb-rm-rseg-btn')) {
        syncDomToDraft(root);
        const idx = Number(btn.dataset.dsbRmRseg);
        if (Array.isArray(draft.routeSegments) && idx >= 0 && idx < draft.routeSegments.length) {
          draft.routeSegments.splice(idx, 1);
          const listEl = root.querySelector('#dsb-rseg-list');
          if (listEl) listEl.innerHTML = renderRouteSegmentsEditorHTML();
          const pv = root.querySelector('#dsb-route-summary-preview');
          if (pv) pv.textContent = draft.routeSegments.length ? `✅ ${draft.routeSegments.length}区間登録済` : (draft.routeMemo.summary ? `✅ ${draft.routeMemo.summary}` : 'タップで開く');
        }
        return;
      }
      if (btn.classList.contains('dsb-mv-rseg-btn')) {
        syncDomToDraft(root);
        const idx = Number(btn.dataset.dsbMvRseg);
        const to = idx + (Number(btn.dataset.dsbRsegDir) || 0);
        if (Array.isArray(draft.routeSegments) && idx >= 0 && to >= 0 && to < draft.routeSegments.length) {
          const [moved] = draft.routeSegments.splice(idx, 1);
          draft.routeSegments.splice(to, 0, moved);
          const listEl = root.querySelector('#dsb-rseg-list');
          if (listEl) listEl.innerHTML = renderRouteSegmentsEditorHTML();
        }
        return;
      }
      if (btn.id === 'dsb-open-concert-print') {
        syncDomToDraft(root);
        const curEv = getCurrentEvent();
        if (typeof openConcertPrintModal === 'function' && curEv) {
          openConcertPrintModal(curEv, draft);
        }
        return;
      }
      if (btn.classList.contains('dsb-save-btn')) {
        await handleSave(root, btn);
        return;
      }
      if (btn.classList.contains('dsb-tab-btn')) {
        syncDomToDraft(root);
        activeTab = btn.dataset.dsbTab || 'timeline';
        renderActiveTabPanel(root);
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      if (btn.id === 'dsb-toggle-compact-btn') {
        syncDomToDraft(root);
        compactMode = !compactMode;
        if (!compactMode) expandedRowIds.clear();
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-expand-row-btn')) {
        syncDomToDraft(root);
        const rid = String(btn.dataset.dsbExpandRow || '');
        expandedRowIds.clear();
        if (rid) expandedRowIds.add(rid);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-collapse-row-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const rid = String(btn.dataset.dsbCollapseRow || '');
        if (rid) expandedRowIds.delete(rid);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.id === 'dsb-resync-prog-tl-btn') {
        if (typeof mergeProgramIntoConcertTimeline !== 'function') return;
        syncDomToDraft(root);
        draft.timeline = mergeProgramIntoConcertTimeline(draft.timeline, draft.program, venueName);
        refreshTimelineOnly(root);
        showToast('🔄 重複行を解消し、プログラムの最新時刻を進行表へ反映しました', 'success');
        return;
      }
      if (btn.id === 'dsb-dedupe-tl-btn') {
        if (typeof dedupeConcertTimelineRows !== 'function') return;
        syncDomToDraft(root);
        const before = draft.timeline.length;
        draft.timeline = dedupeConcertTimelineRows(draft.timeline);
        refreshTimelineOnly(root);
        showToast(`🧹 重複していた ${before - draft.timeline.length}行 を削除しました`, 'success');
        return;
      }
      if (btn.id === 'dsb-gen-btn') {
        syncDomToDraft(root);
        if (draft.timeline.length) {
          const okGen = await openConfirmDialog({
            title: '標準の行程で置き換えますか？',
            message: '現在の行程をすべて消去し、標準の行程たたき台に置き換えます。',
            confirmLabel: '置き換える',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          });
          if (!okGen) return;
        }
        draft.timeline = buildStandardDayRows(isPlanMode, draft, venueName, genStageHm, isProjectMode);
        renderActiveTabPanel(root);
        showToast('⚡ たたき台を作りました。各行の時刻は自由に直せます（他の行は動きません）', 'success');
        return;
      }
      if (btn.classList.contains('dsb-addpos-btn')) {
        addPos = btn.dataset.dsbAddpos === 'top' ? 'top' : 'end';
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-preset-btn')) {
        const presets = getDayRowPresets(isPlanMode, draft, venueName, isProjectMode);
        const p = presets.find(x => x.key === btn.dataset.dsbPreset);
        if (!p) return;
        insertPresetRow(p, addPos);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.id === 'dsb-add-tl-btn') {
        const r = insertPresetRow(blankPreset, 'end');
        refreshTimelineOnly(root);
        focusRowTitle(r);
        return;
      }
      if (btn.id === 'dsb-add-top-btn') {
        const r = insertPresetRow(blankPreset, 'top');
        refreshTimelineOnly(root);
        focusRowTitle(r);
        return;
      }
      if (btn.classList.contains('dsb-ins-below-btn')) {
        const afterIdx = Number(btn.dataset.dsbInsBelow);
        const r = insertRowBelowIndex(afterIdx, blankPreset);
        refreshTimelineOnly(root);
        focusRowTitle(r);
        return;
      }
      if (btn.classList.contains('dsb-add-chk-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const rIdx = Number(btn.dataset.dsbAddChkRow);
        const bIdx = btn.dataset.dsbAddChkBr !== undefined ? Number(btn.dataset.dsbAddChkBr) : -1;
        const created = appendCheckToRowOrBranch(rIdx, bIdx);
        refreshTimelineOnly(root);
        focusCheckInput(created);
        return;
      }
      if (btn.classList.contains('dsb-mv-chk-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const rIdx = Number(btn.dataset.dsbMvChkRow);
        const bIdx = Number(btn.dataset.dsbMvChkBr);
        const cIdx = Number(btn.dataset.dsbMvChkIdx);
        const dir = Number(btn.dataset.dsbMvChkDir) || 0;
        const to = cIdx + dir;
        const row = draft.timeline[rIdx];
        if (!row) return;
        const arr = (bIdx >= 0 && Array.isArray(row.branches) && row.branches[bIdx]) ? row.branches[bIdx].checks : row.checks;
        if (Array.isArray(arr) && cIdx >= 0 && to >= 0 && to < arr.length) {
          const [moved] = arr.splice(cIdx, 1);
          arr.splice(to, 0, moved);
          refreshTimelineOnly(root);
        }
        return;
      }
      if (btn.classList.contains('dsb-rm-chk-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const rIdx = Number(btn.dataset.dsbRmChkRow);
        const bIdx = Number(btn.dataset.dsbRmChkBr);
        const cIdx = Number(btn.dataset.dsbRmChkIdx);
        const row = draft.timeline[rIdx];
        if (!row) return;
        const arr = (bIdx >= 0 && Array.isArray(row.branches) && row.branches[bIdx]) ? row.branches[bIdx].checks : row.checks;
        if (Array.isArray(arr) && cIdx >= 0 && cIdx < arr.length) {
          const targetChk = arr[cIdx];
          if (targetChk && String(targetChk.text || '').trim()) {
            const ok = await openConfirmDialog({
              title: '当日タスクの削除',
              message: `「${targetChk.text}」を削除しますか？`,
              confirmLabel: '削除する',
              cancelLabel: 'キャンセル',
              tone: 'danger',
              stackButtons: true
            });
            if (!ok) return;
          }
          arr.splice(cIdx, 1);
          refreshTimelineOnly(root);
        }
        return;
      }
      if (btn.classList.contains('dsb-shift-btn')) {
        syncDomToDraft(root);
        const delta = Number(btn.dataset.dsbShift) || 0;
        if (!delta) return;
        const shiftStr = v => {
          const m = parseDayHm(v);
          return m !== null ? fmtDayHm(m + delta) : v;
        };
        draft.timeline = draft.timeline.map(r => ({ ...r, time: shiftStr(r.time), endTime: shiftStr(r.endTime) }));
        refreshTimelineOnly(root);
        showToast(`⏱️ 全体を ${delta > 0 ? `+${delta}` : delta}分 ずらしました`, 'info');
        return;
      }
      if (btn.id === 'dsb-sort-tl-btn') {
        syncDomToDraft(root);
        draft.timeline.sort((a, b) => (parseDayHm(a.time) ?? 9999) - (parseDayHm(b.time) ?? 9999));
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-mv-btn')) {
        syncDomToDraft(root);
        const idx = Number(btn.dataset.dsbMv);
        const to = idx + (Number(btn.dataset.dsbDir) || 0);
        if (idx < 0 || to < 0 || to >= draft.timeline.length) return;
        const [moved] = draft.timeline.splice(idx, 1);
        draft.timeline.splice(to, 0, moved);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-rm-tl-btn')) {
        syncDomToDraft(root);
        const idx = Number(btn.dataset.dsbRmIdx);
        if (!(idx >= 0 && idx < draft.timeline.length)) return;
        const targetRow = draft.timeline[idx];
        const ok = await openConfirmDialog({
          title: '行程行の削除',
          message: `行程 #${idx + 1}「${targetRow?.title || targetRow?.time || 'この行'}」を削除しますか？`,
          confirmLabel: '🗑️ 削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!ok) return;
        draft.timeline.splice(idx, 1);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-br-enable-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const row = draft.timeline[Number(btn.dataset.dsbBrEnable)];
        if (!row) return;
        const firstGroup = (row.staff && row.staff !== '全員' && row.staff !== 'その他') ? row.staff : '';
        row.branches = [
          { id: genId('dstb'), groupLabel: firstGroup, title: row.title || '', place: row.place || '', note: row.note || '', done: false, doneBy: '', doneAt: '', checks: Array.isArray(row.checks) ? [...row.checks] : [] },
          { id: genId('dstb'), groupLabel: 'その他', title: '', place: '', note: '', done: false, doneBy: '', doneAt: '', checks: [] }
        ];
        row.checks = [];
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-br-disable-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const row = draft.timeline[Number(btn.dataset.dsbBrDisable)];
        if (!row) return;
        if (Array.isArray(row.branches) && row.branches.length > 1) {
          const ok = await openConfirmDialog({
            title: '分岐を解除して単一行に戻す',
            message: '2つ目以降の分岐のタイトル・場所・メモが統合解除されます。単一行に戻しますか？',
            confirmLabel: '単一行に戻す',
            cancelLabel: 'キャンセル',
            tone: 'danger',
            stackButtons: true
          });
          if (!ok) return;
        }
        const first = Array.isArray(row.branches) ? row.branches[0] : null;
        if (first) {
          row.title = first.title || '';
          row.place = first.place || '';
          row.note = first.note || '';
          row.checks = Array.isArray(row.branches)
            ? row.branches.flatMap(b => Array.isArray(b.checks) ? b.checks : [])
            : [];
        }
        row.branches = [];
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-br-add-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const row = draft.timeline[Number(btn.dataset.dsbBrAdd)];
        if (!row) return;
        if (!Array.isArray(row.branches)) row.branches = [];
        row.branches.push({ id: genId('dstb'), groupLabel: `グループ${row.branches.length + 1}`, title: '', place: '', note: '', done: false, doneBy: '', doneAt: '', checks: [] });
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-br-rm-btn')) {
        const rowEl = btn.closest('.dsb-tl-row');
        if (rowEl) syncSingleRowDomToDraft(rowEl);
        const row = draft.timeline[Number(btn.dataset.dsbBrRmRow)];
        const bIdx = Number(btn.dataset.dsbBrRmIdx);
        if (!row || !Array.isArray(row.branches) || row.branches.length <= 2) return;
        row.branches.splice(bIdx, 1);
        refreshTimelineOnly(root);
        return;
      }
      if (btn.classList.contains('dsb-add-bel-btn')) {
        const item = btn.dataset.dsbAddBel || '';
        const ta = root.querySelector('#dsb-belongings');
        if (!item) return;
        const curVal = ta ? ta.value : draft.belongings;
        if (curVal.includes(item)) return;
        const nextVal = curVal.trim() ? `${curVal.trim()}\n・${item}` : `・${item}`;
        draft.belongings = nextVal;
        if (ta) ta.value = nextVal;
        return;
      }
      if (btn.classList.contains('dsb-signed-file-btn')) {
        if (btn.disabled || btn.getAttribute('aria-busy') === 'true') return;
        const bucket = btn.dataset.signedBucket || 'event-schedules';
        const path = btn.dataset.signedPath || '';
        const origHtml = btn.innerHTML;
        if (path && typeof resolveScheduleFileSignedUrl === 'function') {
          btn.disabled = true;
          btn.setAttribute('aria-busy', 'true');
          btn.textContent = '読込中…';
          try {
            const signed = await resolveScheduleFileSignedUrl({ storage: 'supabase', bucket, path }, 120);
            if (!signed) {
              showToast('資料URLの取得に失敗しました', 'error');
              return;
            }
            if (typeof openSignedPdfModal === 'function') {
              openSignedPdfModal(signed, origHtml.replace(/^📄\s*/, '').trim() || '資料');
            } else {
              window.open(signed, '_blank', 'noopener,noreferrer');
            }
          } finally {
            if (btn.isConnected) {
              btn.disabled = false;
              btn.removeAttribute('aria-busy');
              btn.innerHTML = origHtml;
            }
          }
        }
        return;
      }
      if (btn.classList.contains('dsb-del-file-btn')) {
        if (btn.disabled) return;
        const curEv = getCurrentEvent();
        if (!curEv) return;
        const fid = btn.dataset.dsbDelFid || '';
        const furl = btn.dataset.dsbDelUrl || '';
        const okFile = await openConfirmDialog({
          title: '添付資料の削除',
          message: 'この添付資料を削除しますか？',
          confirmLabel: '🗑️ 削除する',
          cancelLabel: 'キャンセル',
          tone: 'danger',
          stackButtons: true
        });
        if (!okFile) return;
        btn.disabled = true;
        try {
          const prevFiles = Array.isArray(curEv.scheduleFiles) ? curEv.scheduleFiles : [];
          const removedFile = prevFiles.find(x => (fid && String(x.id || '') === fid) || (furl && String(x.url || '') === furl)) || null;
          const { data, error } = await sb.rpc('remove_event_schedule_file', {
            p_event_id: curEv.id,
            p_file_id: fid,
            p_file_url: furl
          });
          if (error) throw new Error(error.message);
          const target = (db.events || []).find(x => String(x.id) === String(curEv.id));
          if (target && Array.isArray(data)) target.scheduleFiles = data;
          const sRef = removedFile && typeof extractSupabaseStorageRef === 'function' ? extractSupabaseStorageRef(removedFile) : null;
          if (sRef && sb?.storage) {
            try { await sb.storage.from(sRef.bucket).remove([sRef.path]); } catch (_) {}
          }
          if (root.isConnected) {
            const box = root.querySelector('#dsb-attachments-box');
            if (box) box.innerHTML = renderAttachmentsBoxHTML();
          }
          showToast('🗑️ 添付資料を削除しました', 'info');
        } catch (err) {
          if (btn.isConnected) btn.disabled = false;
          showToast(`削除エラー: ${err?.message || err}`, 'error');
        }
      }
    });
  };

  const renderPageShell = mountEl => {
    const canPublish = typeof canPublishDaySchedule === 'function' ? canPublishDaySchedule() : canManageEvents();
    mountEl.innerHTML = `
      <div id="day-schedule-builder-root" class="space-y-3 sm:space-y-4">
        <!-- ページヘッダー＆タブバー -->
        <div class="p-3 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap min-w-0">
              <button type="button" id="dsb-back-btn"
                class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold shrink-0">
                ← 戻る
              </button>
              <span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(formatJPDate(cleanDate))}</span>
              ${isPlanMode ? `<span class="px-2 py-0.5 rounded-lg ${isProjectMode ? 'bg-pink-50 border border-pink-200 text-pink-900' : 'bg-amber-100 text-amber-950'} text-[10px] font-extrabold">${isProjectMode ? '🎉 企画' : '🗓️ 外部・企画'}</span>` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              ${!isPlanMode ? `
                <button type="button" id="dsb-open-concert-print"
                  class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-extrabold shrink-0">
                  🖨️ 印刷/PDF
                </button>
              ` : ''}
              <button type="button" data-dsb-save="${canPublish ? 'published' : 'draft'}"
                class="dsb-save-btn px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-[11px] font-extrabold shadow-sm shrink-0">
                ${canPublish ? '✅ 保存・公開' : '💾 下書き保存'}
              </button>
            </div>
          </div>
          <div class="min-w-0">
            <h2 class="text-base sm:text-lg font-extrabold text-slate-900 break-words leading-snug">🗓️ ${esc(targetTitle)}</h2>
            ${venueName ? `<p class="text-[11px] font-bold text-slate-500 truncate mt-0.5">📍 ${esc(venueName)}</p>` : ''}
          </div>

          ${!isPlanMode ? `
            <div id="dsb-tabs-bar" class="dsb-tab-grid grid grid-cols-2 bg-slate-100 p-1 rounded-2xl gap-1 w-full">
              ${[
                ['timeline', '📅 進行表', 'dsb-tab-cnt-timeline'],
                ['program', '🎼 プログラム', 'dsb-tab-cnt-program'],
                ['roles', '👥 係分担', 'dsb-tab-cnt-roles'],
                ['packing', '📦 積込', 'dsb-tab-cnt-packing']
              ].map(([k, lbl, cntId]) => `
                <button type="button" data-dsb-tab="${k}"
                  class="dsb-tab-btn px-2 py-2 sm:py-1.5 rounded-xl text-[11px] font-extrabold transition text-center ${activeTab === k ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white'}">
                  ${esc(lbl)}<span id="${cntId}"></span>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        ${linkedTask ? `
          <div class="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] font-extrabold text-indigo-950">
              📋 連携中の事務タスク：${esc(linkedSub ? `${linkedTask.title} ／ ${linkedSub.title}` : linkedTask.title)}
            </p>
            <span class="text-[10px] font-bold text-indigo-700">保存後にそのまま完了報告できます</span>
          </div>
        ` : ''}

        <!-- タブ本体コンテナ（ここだけ部分切替） -->
        <div id="dsb-tab-panel" class="space-y-3 sm:space-y-4"></div>

        <!-- 下部保存バー（専用ページ版） -->
        <div class="dsb-page-savebar p-3 sm:p-3.5 rounded-2xl bg-white/95 border border-slate-200 shadow-sm space-y-1.5">
          ${!canPublish ? `
            <p class="text-[10px] font-bold text-indigo-800 bg-indigo-50/80 border border-indigo-200 px-2.5 py-1 rounded-xl">
              💡 下書き保存・タスク提出後、幹部・パーリーまたは顧問が確認して公開します
            </p>
          ` : ''}
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" data-dsb-save="draft"
              class="dsb-save-btn ${canPublish ? '' : 'flex-1 '}min-w-0 py-2.5 px-3 rounded-2xl ${canPublish ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-navy-900 hover:bg-navy-800 text-white shadow-sm'} text-xs font-extrabold transition">
              💾 下書き保存
            </button>
            ${canPublish ? `
              <button type="button" data-dsb-save="published"
                class="dsb-save-btn flex-1 min-w-[160px] py-2.5 px-3 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm transition">
                ✅ 保存・公開する
              </button>
            ` : ''}
            ${linkedTask ? `
              <button type="button" data-dsb-save="submit_task"
                class="dsb-save-btn w-full py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                📨 ${canPublish ? '公開してタスク提出へ進む ›' : '下書き保存してタスク提出へ進む ›'}
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
    const root = mountEl.querySelector('#day-schedule-builder-root');
    session.rootEl = root;
    bindDelegatedEvents(root);
    renderActiveTabPanel(root);
  };

  const session = {
    targetType,
    eventId,
    dateIso: cleanDate,
    isPlanMode,
    targetTitle,
    draft,
    initialSnapshot,
    returnTab: safeReturnTab,
    rootEl: null,
    syncDomToDraft,
    renderPageShell,
    leaveToReturnTab
  };
  return session;
}

function openUnifiedDayScheduleBuilderModal({ targetType = 'event', eventId = '', dateIso = '', options = {} }) {
  const prevTab = typeof ui !== 'undefined' ? ui.tab : '';
  const sess = createDayScheduleBuilderSession({ targetType, eventId, dateIso, options, returnTab: prevTab });
  if (!sess) return;
  _dsbActiveSession = sess;
  if (typeof closeModal === 'function') closeModal(true);
  ui.tab = 'dayScheduleBuilder';
  renderView();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderDayScheduleBuilderPage() {
  if (!_dsbActiveSession) {
    return `
      <div class="p-6 rounded-3xl bg-white border border-slate-200 shadow-sm text-center space-y-3">
        <p class="text-sm font-extrabold text-slate-900">🗓️ 編集中の当日予定・進行表がありません</p>
        <p class="text-xs font-bold text-slate-500">本番カードや「今日」画面から対象の本番・企画を選んで開いてください。</p>
        <div class="flex items-center justify-center gap-2 flex-wrap">
          <button type="button" data-jump-tab="events" class="jump-tab-btn px-4 py-2 rounded-2xl bg-navy-900 text-white text-xs font-extrabold">🎤 本番一覧へ</button>
          <button type="button" data-jump-tab="today" class="jump-tab-btn px-4 py-2 rounded-2xl bg-slate-100 text-slate-800 text-xs font-extrabold">🏠 今日の練習計画へ</button>
        </div>
      </div>
    `;
  }
  return '<div id="dsb-page-mount"></div>';
}

function bindDayScheduleBuilderPage() {
  if (!_dsbActiveSession) return;
  const mountEl = document.getElementById('dsb-page-mount');
  if (!mountEl) return;
  _dsbActiveSession.renderPageShell(mountEl);
}

window.ChoirViews = window.ChoirViews || {};
window.ChoirViews.dayScheduleBuilder = {
  getTitle: () => _dsbActiveSession ? `🗓️ ${_dsbActiveSession.targetTitle || '当日予定・進行表'}` : '🗓️ 当日予定・進行表',
  render: renderDayScheduleBuilderPage,
  bind: bindDayScheduleBuilderPage
};

function openEventDayScheduleBuilderModal(eventId, options = {}) {
  openUnifiedDayScheduleBuilderModal({ targetType: 'event', eventId, options });
}
window.openEventDayScheduleBuilderModal = openEventDayScheduleBuilderModal;

function openPlanDayScheduleBuilderModal(dateIso, options = {}) {
  // 本番がある日は「本番側の当日予定（1本番＝1つ）」へ誘導し、練習日側との二重作成を防ぐ
  const d = String(dateIso || '').slice(0, 10);
  const evsOnDay = (typeof getEventsList === 'function' ? getEventsList() : (db.events || []))
    .filter(e => e && String(e.date || '').slice(0, 10) === d);
  if (evsOnDay.length && !options.forcePlan && !hasPlanDaySchedule(db.dailyPlans?.[d])) {
    const passOpts = { taskId: options.taskId || '', subtaskId: options.subtaskId || '' };
    openModal(`
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-extrabold text-slate-900">🎤 この日は本番があります</h2>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
        </div>
        <p class="text-xs font-bold text-slate-600">当日予定（集合・経路・持ち物）は本番側に1つだけ作ると、本番カード・事務タスク・しおりのどこから開いても同じ内容になります。</p>
        <div class="space-y-2">
          ${evsOnDay.map(e => `
            <button type="button" data-pick-ev-ds="${esc(e.id)}"
              class="pick-ev-ds-btn w-full p-3 rounded-2xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-left flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold text-slate-900">${esc(e.name || '本番')}${e.venue ? ` <span class="text-[11px] font-bold text-slate-500">📍${esc(e.venue)}</span>` : ''}</span>
              <span class="text-[11px] font-extrabold text-indigo-700 shrink-0">${hasEventDaySchedule(e) ? '編集 ›' : 'つくる ›'}（推奨）</span>
            </button>
          `).join('')}
        </div>
        <button type="button" id="pick-plan-ds-anyway"
          class="w-full py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[11px] font-extrabold text-slate-700">
          本番とは別に、外部練習・企画としての当日予定をつくる
        </button>
      </div>
    `, root => {
      root.querySelectorAll('.pick-ev-ds-btn').forEach(b => b.addEventListener('click', () => {
        closeModal();
        openEventDayScheduleBuilderModal(b.dataset.pickEvDs, passOpts);
      }));
      root.querySelector('#pick-plan-ds-anyway')?.addEventListener('click', () => {
        closeModal();
        openUnifiedDayScheduleBuilderModal({ targetType: 'plan', dateIso: d, options: { ...options, forcePlan: true } });
      });
    });
    return;
  }
  openUnifiedDayScheduleBuilderModal({ targetType: 'plan', dateIso, options });
}
window.openPlanDayScheduleBuilderModal = openPlanDayScheduleBuilderModal;

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    normalizeDayTimelineChecks,
    summarizeDayTimelineChecks,
    normalizeRouteSegments,
    parseLegacyRouteSummaryLines,
    formatRouteSegmentsSummary,
    normalizeEventDaySchedule,
    normalizePlanDaySchedule,
    resolveBuilderReturnTab,
    isDayScheduleDraftDirty,
    getExternalOrHallPracticeInfo: typeof getExternalOrHallPracticeInfo === 'function' ? getExternalOrHallPracticeInfo : undefined
  });
}

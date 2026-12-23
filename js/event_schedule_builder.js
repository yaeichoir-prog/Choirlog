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

function hasEventDaySchedule(ev) {
  const ds = ev?.daySchedule;
  if (!ds || typeof ds !== 'object') return false;
  return Boolean(
    (Array.isArray(ds.timeline) && ds.timeline.length > 0) ||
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
  const vObj = extInfo.venueObj || (dp?.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null);
  const venueName = String(vObj?.name || extInfo.venueName || '').trim();
  const venueDest = String(vObj?.address ? `${venueName} ${vObj.address}` : venueName).trim();
  const stationHint = extractStationHintFromVenue(vObj, venueName);
  const cp = (raw.calcParams && typeof raw.calcParams === 'object') ? raw.calcParams : {};
  const rm = (raw.routeMemo && typeof raw.routeMemo === 'object') ? raw.routeMemo : {};
  const defOrigin = getDefaultClubOriginPlace();

  const calStart = (!extInfo.calendarItem?.is_all_day && extInfo.calendarItem?.start_time) ? String(extInfo.calendarItem.start_time).trim() : '';
  const calEnd = (!extInfo.calendarItem?.is_all_day && extInfo.calendarItem?.end_time) ? String(extInfo.calendarItem.end_time).trim() : '';
  const pStart = String(dp?.practice_start || calStart || '').trim();
  const pEnd = String(dp?.practice_end || calEnd || '').trim();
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
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.map((row, idx) => ({
          id: String(row?.id || `dst_${idx + 1}`),
          time: String(row?.time || '').trim(),
          endTime: String(row?.endTime || '').trim(),
          title: String(row?.title || '').trim(),
          place: String(row?.place || '').trim(),
          note: String(row?.note || '').trim(),
          kind: String(row?.kind || 'normal'),
          branches: Array.isArray(row?.branches)
            ? row.branches
                .filter(b => b && typeof b === 'object')
                .map((b, bIdx) => ({
                  id: String(b.id || `dstb_${idx + 1}_${bIdx + 1}`),
                  groupLabel: String(b.groupLabel || '').trim() || `グループ${bIdx + 1}`,
                  title: String(b.title || '').trim(),
                  place: String(b.place || '').trim(),
                  note: String(b.note || '').trim()
                }))
            : []
        }))
      : [],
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
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.map((row, idx) => ({
          id: String(row?.id || `dst_${idx + 1}`),
          time: String(row?.time || '').trim(),
          endTime: String(row?.endTime || '').trim(),
          title: String(row?.title || '').trim(),
          place: String(row?.place || '').trim(),
          note: String(row?.note || '').trim(),
          kind: String(row?.kind || 'normal'),
          branches: Array.isArray(row?.branches)
            ? row.branches
                .filter(b => b && typeof b === 'object')
                .map((b, bIdx) => ({
                  id: String(b.id || `dstb_${idx + 1}_${bIdx + 1}`),
                  groupLabel: String(b.groupLabel || '').trim() || `グループ${bIdx + 1}`,
                  title: String(b.title || '').trim(),
                  place: String(b.place || '').trim(),
                  note: String(b.note || '').trim()
                }))
            : []
        }))
      : [],
    belongings: String(raw.belongings || '').trim(),
    attire: String(raw.attire || '').trim(),
    precautions: String(raw.precautions || '').trim(),
    updatedByName: String(raw.updatedByName || ''),
    updatedAt: String(raw.updatedAt || '')
  };
}
window.normalizeEventDaySchedule = normalizeEventDaySchedule;

function fmtDayHm(totalMin) {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(totalMin)));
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

/**
 * 本番時刻（または練習開始時刻） または 必着（受付）時刻 から全行程の時刻を自動逆算する
 */
function computeReverseDayTimes(draft, venueName = '', opts = {}) {
  const isPlanMode = Boolean(opts && opts.isPlanMode);
  const cp = draft.calcParams || DEFAULT_DAY_CALC_PARAMS;
  const anchorMode = cp.anchorMode === 'arrive' ? 'arrive' : 'stage';

  let arriveMin = parseDayHm(draft.mustArriveTime);
  let stageMin = parseDayHm(draft.stageTime);

  if (anchorMode === 'stage') {
    if (stageMin === null) stageMin = isPlanMode ? (9 * 60 + 30) : (11 * 60 + 30);
    const preStageTotal = cp.checkinDressMin + cp.rehearsalMin + cp.stageWaitMin;
    arriveMin = stageMin - preStageTotal;
  } else {
    if (arriveMin === null) arriveMin = isPlanMode ? (9 * 60 + 15) : (9 * 60 + 30);
    if (stageMin === null || stageMin <= arriveMin) {
      stageMin = arriveMin + cp.checkinDressMin + cp.rehearsalMin + cp.stageWaitMin;
    }
  }

  const rehStartMin = arriveMin + cp.checkinDressMin;
  const wingWaitMin = stageMin - cp.stageWaitMin;
  const stageEndMin = stageMin + Math.max(5, cp.stagePerfMin);
  const dismissMin = stageEndMin + cp.afterStageMin;

  const stationArriveMin = arriveMin - cp.walkBufferMin;
  const departMin = stationArriveMin - cp.travelMin;
  const gatherMin = departMin - cp.gatherLeadMin;

  const gatherPlace = draft.gatherPlace || (draft.originPlace ? `${draft.originPlace}（集合場所）` : '集合場所');
  const arrivePlace = draft.mustArrivePlace || (venueName ? `${venueName} ${isPlanMode ? '入館口・受付' : '受付'}` : '会場受付');
  const stagePlace = venueName ? (isPlanMode ? venueName : `${venueName} ホール舞台`) : (isPlanMode ? 'ホール・練習室' : '本番ステージ');
  const dismissPlace = draft.dismissPlace || (venueName ? `${venueName}（現地解散）` : '解散場所');

  const generatedTimeline = isPlanMode
    ? [
        {
          id: genId('dst'),
          time: fmtDayHm(gatherMin),
          endTime: fmtDayHm(departMin),
          title: '集合・点呼・持ち物確認',
          place: gatherPlace,
          note: '遅刻厳禁（欠席・遅延はすぐに連絡）',
          kind: 'gather'
        },
        ...(cp.travelMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(departMin),
          endTime: fmtDayHm(arriveMin),
          title: `出発・移動（乗車 約${cp.travelMin}分＋徒歩/余裕 ${cp.walkBufferMin}分）`,
          place: `${draft.originPlace || '出発地'} → ${venueName || draft.destinationPlace || '会場'}`,
          note: draft.routeMemo?.summary || '',
          kind: 'move'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(arriveMin),
          endTime: cp.checkinDressMin > 0 ? fmtDayHm(rehStartMin) : '',
          title: '会場到着（必着）・入館受付・設営準備',
          place: arrivePlace,
          note: '譜面台・椅子・ピアノ位置の準備',
          kind: 'deadline'
        },
        ...(cp.rehearsalMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(rehStartMin),
          endTime: fmtDayHm(rehStartMin + cp.rehearsalMin),
          title: '体操・発声ウォームアップ',
          place: stagePlace,
          note: '',
          kind: 'rehearsal'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(stageMin),
          endTime: fmtDayHm(stageEndMin),
          title: '🏛️ ホール・外部会場練習',
          place: stagePlace,
          note: '時間割・曲目配分は今日の練習予定を参照',
          kind: 'stage'
        },
        ...(cp.afterStageMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(stageEndMin),
          endTime: fmtDayHm(dismissMin),
          title: '片付け・原状復帰・忘れ物チェック・退館',
          place: venueName || stagePlace,
          note: '備品返却・ゴミ持ち帰り・控室忘れ物確認',
          kind: 'normal'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(dismissMin),
          endTime: '',
          title: '解散予定',
          place: dismissPlace,
          note: '',
          kind: 'gather'
        }
      ]
    : [
        {
          id: genId('dst'),
          time: fmtDayHm(gatherMin),
          endTime: fmtDayHm(departMin),
          title: '集合・点呼・持ち物確認',
          place: gatherPlace,
          note: '遅刻厳禁（欠席・遅延はすぐに連絡）',
          kind: 'gather'
        },
        ...(cp.travelMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(departMin),
          endTime: fmtDayHm(arriveMin),
          title: `出発・移動（乗車 約${cp.travelMin}分＋徒歩/余裕 ${cp.walkBufferMin}分）`,
          place: `${draft.originPlace || '出発地'} → ${venueName || draft.destinationPlace || '会場'}`,
          note: draft.routeMemo?.summary || '',
          kind: 'move'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(arriveMin),
          endTime: cp.checkinDressMin > 0 ? fmtDayHm(rehStartMin) : '',
          title: '会場到着（必着）・受付・荷物置き・着替え',
          place: arrivePlace,
          note: '',
          kind: 'deadline'
        },
        ...(cp.rehearsalMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(rehStartMin),
          endTime: fmtDayHm(rehStartMin + cp.rehearsalMin),
          title: '声出し・リハーサル',
          place: venueName ? `${venueName} リハーサル室` : 'リハーサル室',
          note: 'ピッチ・ブレス・立ち位置確認',
          kind: 'rehearsal'
        }] : []),
        ...(cp.stageWaitMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(wingWaitMin),
          endTime: fmtDayHm(stageMin),
          title: '舞台袖移動・待機',
          place: '舞台袖',
          note: '私語厳禁・楽譜/衣装最終チェック',
          kind: 'normal'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(stageMin),
          endTime: fmtDayHm(stageEndMin),
          title: '🎤 本番ステージ出演',
          place: stagePlace,
          note: '',
          kind: 'stage'
        },
        ...(cp.afterStageMin > 0 ? [{
          id: genId('dst'),
          time: fmtDayHm(stageEndMin),
          endTime: fmtDayHm(dismissMin),
          title: '写真撮影・着替え・片付け・講評/表彰',
          place: venueName || '',
          note: '忘れ物確認',
          kind: 'normal'
        }] : []),
        {
          id: genId('dst'),
          time: fmtDayHm(dismissMin),
          endTime: '',
          title: '解散予定',
          place: dismissPlace,
          note: '',
          kind: 'gather'
        }
      ];

  return {
    gatherTime: fmtDayHm(gatherMin),
    departTime: fmtDayHm(departMin),
    stationArriveTime: fmtDayHm(stationArriveMin),
    mustArriveTime: fmtDayHm(arriveMin),
    rehearsalTime: fmtDayHm(rehStartMin),
    wingWaitTime: fmtDayHm(wingWaitMin),
    stageTime: fmtDayHm(stageMin),
    stageEndTime: fmtDayHm(stageEndMin),
    dismissTime: fmtDayHm(dismissMin),
    generatedTimeline
  };
}

/**
 * Googleマップ経路検索・Yahoo!乗換案内（到着時刻指定）・ジョルダン（到着時刻指定）URLを生成
 */
function buildTransitSearchLinks({ origin, destination, stationDest, dateIso, arriveTimeHm }) {
  const cleanOrigin = String(origin || '').trim();
  const cleanDest = String(destination || stationDest || '').trim();
  const cleanStation = String(stationDest || destination || '').trim();

  const fallbackIso = typeof getTodayISO === 'function' ? getTodayISO() : new Date().toISOString().slice(0, 10);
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

/**
 * 当日しおりの印刷／PDF保存用ウィンドウ出力
 */
function printEventDayScheduleSheet(ev) {
  if (!ev) return;
  const ds = normalizeEventDaySchedule(ev);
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
            <th class="ap-th">必着・受付</th>
            <td class="ap-td">${esc(ds.mustArriveTime || '—')}　${esc(ds.mustArrivePlace || '')}</td>
            <th class="ap-th">本番 / 解散</th>
            <td class="ap-td">本番 ${esc(ds.stageTime || '—')} ／ 解散予定 ${esc(ds.dismissTime || '—')} ${esc(ds.dismissPlace ? `(${ds.dismissPlace})` : '')}</td>
          </tr>
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare) ? `
            <tr>
              <th class="ap-th">移動経路・運賃</th>
              <td class="ap-td" colspan="3">${esc(ds.routeMemo.summary)}${ds.routeMemo.fare ? `　［交通費: ${esc(ds.routeMemo.fare)}］` : ''}</td>
            </tr>
          ` : ''}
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
                if (brs.length > 0) {
                  return brs.map((br, bIdx) => `
                    <tr class="ap-avoid-break">
                      ${bIdx === 0 ? `<td class="ap-td ap-td-center ap-font-bold" rowspan="${brs.length}">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}<div class="ap-subtext">同時並行</div></td>` : ''}
                      <td class="ap-td ap-font-bold">【${esc(br.groupLabel)}】${esc(br.title)}</td>
                      <td class="ap-td">${esc(br.place)}</td>
                      <td class="ap-td">${esc(br.note)}</td>
                    </tr>
                  `).join('');
                }
                return `
                  <tr class="ap-avoid-break">
                    <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}</td>
                    <td class="ap-td ap-font-bold">${esc(r.title)}</td>
                    <td class="ap-td">${esc(r.place)}</td>
                    <td class="ap-td">${esc(r.note)}</td>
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

function renderRichEventDayScheduleHTML(ev, isPast = false) {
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
    (canPublish || (!isPast && (!hasDs || isDraftOnly)))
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
  const isTlOpen = Boolean(ui.openEventTimelineIds[ev.id]);

  const kindBadgeCls = k => {
    if (k === 'stage') return 'bg-amber-400 text-navy-950';
    if (k === 'deadline') return 'bg-rose-100 text-rose-800';
    if (k === 'gather') return 'bg-indigo-600 text-white';
    if (k === 'move') return 'bg-sky-100 text-sky-900';
    if (k === 'rehearsal') return 'bg-emerald-100 text-emerald-900';
    return 'bg-slate-200 text-slate-700';
  };

  return `
    <div class="pt-2.5 border-t border-slate-100 space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap">
          <p class="text-[11px] font-extrabold text-slate-800">🗓️ 当日スケジュール・経路・配布資料</p>
          ${hasDs ? (isDraftOnly
            ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">下書き</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">公開中</span>') : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          ${hasDs ? `
            <button type="button" data-ev-print-day="${esc(ev.id)}"
              class="ev-print-day-btn px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-extrabold">
              🖨️ しおり印刷/PDF
            </button>
          ` : ''}
          ${canEditSchedule ? `
            <button type="button" data-ev-open-day-builder="${esc(ev.id)}"
              class="ev-open-day-builder-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
              ${hasDs ? '✏️ 当日予定・経路を編集' : '🗓️ 当日予定・経路をつくる'}
            </button>
            <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold cursor-pointer">
              <span>📎 資料追加</span>
              <input type="file" accept="image/*,application/pdf" multiple data-ev-quick-upload="${esc(ev.id)}" class="ev-quick-upload-inp hidden">
            </label>
          ` : ''}
        </div>
      </div>

      ${hasDs && (!isDraftOnly || canViewDraft) ? `
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <!-- ひと目サマリー（集合・必着・本番・解散） -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <div class="p-2 rounded-xl bg-white border border-indigo-200">
              <p class="text-[9px] font-extrabold text-indigo-700">⏰ 集合</p>
              <p class="text-xs font-extrabold text-slate-900">${esc(ds.gatherTime || '未定')}</p>
              ${ds.gatherPlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.gatherPlace)}</p>` : ''}
            </div>
            <div class="p-2 rounded-xl bg-white border border-rose-200">
              <p class="text-[9px] font-extrabold text-rose-700">📍 会場必着・受付</p>
              <p class="text-xs font-extrabold text-slate-900">${esc(ds.mustArriveTime || '—')}</p>
              ${ds.mustArrivePlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.mustArrivePlace)}</p>` : ''}
            </div>
            <div class="p-2 rounded-xl bg-white border border-amber-300">
              <p class="text-[9px] font-extrabold text-amber-900">🎤 本番出演</p>
              <p class="text-xs font-extrabold text-slate-900">${esc(ds.stageTime || '—')}</p>
              ${venueName ? `<p class="text-[10px] text-slate-600 truncate">${esc(venueName)}</p>` : ''}
            </div>
            <div class="p-2 rounded-xl bg-white border border-slate-200">
              <p class="text-[9px] font-extrabold text-slate-600">🏠 解散予定</p>
              <p class="text-xs font-extrabold text-slate-900">${esc(ds.dismissTime || '—')}</p>
              ${ds.dismissPlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.dismissPlace)}</p>` : ''}
            </div>
          </div>

          <!-- 経路メモ ＆ 1タップGoogleマップ/乗換案内 -->
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare || ds.routeMemo?.routeUrl || links.googleUrl) ? `
            <div class="p-2.5 rounded-xl bg-white border border-sky-200 space-y-1.5">
              ${(ds.routeMemo?.summary || ds.routeMemo?.fare) ? `
                <p class="text-[11px] font-bold text-slate-800 break-words">
                  🚃 ${esc(ds.routeMemo.summary || '移動ルート')}${ds.routeMemo.fare ? ` <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 text-[10px] font-extrabold">💰 ${esc(ds.routeMemo.fare)}</span>` : ''}
                </p>
              ` : ''}
              <div class="flex items-center gap-1.5 flex-wrap">
                ${ds.routeMemo?.routeUrl ? `
                  <a href="${esc(ds.routeMemo.routeUrl)}" target="_blank" rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                    🔗 指定ルートを開く ↗
                  </a>
                ` : ''}
                ${links.googleUrl ? `
                  <a href="${esc(links.googleUrl)}" target="_blank" rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
                    🗺️ Googleマップ経路 ↗
                  </a>
                ` : ''}
                ${(ds.originPlace && (ds.transitToStation || venueName)) ? `
                  <a href="${esc(links.yahooUrl)}" target="_blank" rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[10px] font-extrabold">
                    🚃 Yahoo!乗換(${esc(arriveTargetHm)}着) ↗
                  </a>
                ` : ''}
              </div>
            </div>
          ` : ''}

          <!-- 時系列タイムライン＆持ち物（初期折りたたみで視認性向上、1タップで展開） -->
          ${(ds.timeline.length || ds.belongings || ds.attire || ds.precautions) ? `
            <div class="space-y-2">
              <button type="button" data-ev-toggle-tl="${esc(ev.id)}"
                class="ev-toggle-tl-btn w-full py-1.5 px-3 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-[11px] font-extrabold text-indigo-800 flex items-center justify-between gap-2 transition">
                <span>${isTlOpen ? '▲ 詳細タイムスケジュール・持ち物を閉じる' : `▼ 詳細タイムスケジュール・持ち物を見る${ds.timeline.length ? `（${ds.timeline.length}工程）` : ''}`}</span>
                <span class="text-[10px] text-indigo-600">${isTlOpen ? '閉じる' : '開く ›'}</span>
              </button>
              ${isTlOpen ? `
                ${ds.timeline.length ? `
                  <div class="space-y-1.5">
                    ${ds.timeline.map(r => {
                      const brs = Array.isArray(r.branches) ? r.branches : [];
                      if (brs.length > 0) {
                        return `
                          <div class="p-2.5 rounded-xl bg-white border border-violet-200 space-y-1.5">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${kindBadgeCls(r.kind)}">
                                ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                              </span>
                              <span class="px-2 py-0.5 rounded-lg bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${brs.length}分岐（同時並行）</span>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              ${brs.map(br => `
                                <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                                  <div class="flex items-center gap-1 flex-wrap">
                                    <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-extrabold">${esc(br.groupLabel)}</span>
                                    ${br.place ? `<span class="text-[10px] font-bold text-indigo-700">📍${esc(br.place)}</span>` : ''}
                                  </div>
                                  <p class="text-xs font-extrabold text-slate-900 break-words">${esc(br.title)}</p>
                                  ${br.note ? `<p class="text-[10px] text-slate-500 break-words">${esc(br.note)}</p>` : ''}
                                </div>
                              `).join('')}
                            </div>
                          </div>
                        `;
                      }
                      return `
                        <div class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 flex items-start gap-2 text-xs">
                          <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${kindBadgeCls(r.kind)}">
                            ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                          </span>
                          <div class="min-w-0 flex-1">
                            <p class="font-extrabold text-slate-900 break-words">${esc(r.title)}${r.place ? ` <span class="text-[10px] font-bold text-indigo-700">📍${esc(r.place)}</span>` : ''}</p>
                            ${r.note ? `<p class="text-[10px] text-slate-500 break-words">${esc(r.note)}</p>` : ''}
                          </div>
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

/**
 * ホール練習・外部会場練習日の当日しおり印刷／PDF保存出力
 */
function printPlanDayScheduleSheet(dateIso) {
  const cleanDate = String(dateIso || '').slice(0, 10);
  if (!cleanDate) return;
  const dp = (db.dailyPlans && db.dailyPlans[cleanDate]) || (typeof getPlanByDate === 'function' ? getPlanByDate(cleanDate) : { date: cleanDate });
  const ds = normalizePlanDaySchedule(dp, cleanDate);
  const extInfo = typeof getExternalOrHallPracticeInfo === 'function'
    ? getExternalOrHallPracticeInfo(cleanDate, dp)
    : { venueObj: null, venueName: '', label: 'ホール・外部会場練習' };
  const vObj = extInfo.venueObj || (dp?.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null);
  const venueName = String(vObj?.name || extInfo.venueName || ds.destinationPlace || '未定');
  const titleLabel = String(extInfo.label || 'ホール・外部会場練習');

  const planSheetHtml = `
    <div class="ap-print-sheet">
      <div class="ap-header">
        <div class="ap-header-top">
          <span>合唱部 外部会場・ホール練習 当日行動予定表（しおり）</span>
          <span>期日：${esc(formatJPDate(cleanDate))}</span>
        </div>
        <h1 class="ap-title">${esc(titleLabel)}　当日スケジュール</h1>
      </div>

      <table class="ap-table ap-meta-table">
        <tbody>
          <tr>
            <th class="ap-th" style="width:14%;">練習会場</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(venueName)}${vObj?.access_info ? `<div class="ap-subtext">${esc(vObj.access_info)}</div>` : ''}</td>
            <th class="ap-th" style="width:14%;">集合</th>
            <td class="ap-td ap-font-bold" style="width:36%;">${esc(ds.gatherTime || '未定')}　${esc(ds.gatherPlace || '')}</td>
          </tr>
          <tr>
            <th class="ap-th">会場必着・入館</th>
            <td class="ap-td">${esc(ds.mustArriveTime || '—')}　${esc(ds.mustArrivePlace || '')}</td>
            <th class="ap-th">練習開始 / 解散</th>
            <td class="ap-td">練習開始 ${esc(ds.stageTime || '—')} ／ 解散予定 ${esc(ds.dismissTime || '—')} ${esc(ds.dismissPlace ? `(${ds.dismissPlace})` : '')}</td>
          </tr>
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare) ? `
            <tr>
              <th class="ap-th">移動経路・運賃</th>
              <td class="ap-td" colspan="3">${esc(ds.routeMemo.summary)}${ds.routeMemo.fare ? `　［交通費: ${esc(ds.routeMemo.fare)}］` : ''}</td>
            </tr>
          ` : ''}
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
                if (brs.length > 0) {
                  return brs.map((br, bIdx) => `
                    <tr class="ap-avoid-break">
                      ${bIdx === 0 ? `<td class="ap-td ap-td-center ap-font-bold" rowspan="${brs.length}">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}<div class="ap-subtext">同時並行</div></td>` : ''}
                      <td class="ap-td ap-font-bold">【${esc(br.groupLabel)}】${esc(br.title)}</td>
                      <td class="ap-td">${esc(br.place)}</td>
                      <td class="ap-td">${esc(br.note)}</td>
                    </tr>
                  `).join('');
                }
                return `
                  <tr class="ap-avoid-break">
                    <td class="ap-td ap-td-center ap-font-bold">${esc(r.time)}${r.endTime ? `〜${esc(r.endTime)}` : ''}</td>
                    <td class="ap-td ap-font-bold">${esc(r.title)}</td>
                    <td class="ap-td">${esc(r.place)}</td>
                    <td class="ap-td">${esc(r.note)}</td>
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
    printHtmlViaPrintRoot(planSheetHtml, `${cleanDate}_${titleLabel}_当日しおり`);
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
    : { isExternal: false, hasSchedule: false, venueObj: null, venueName: '', label: 'ホール・外部会場練習' };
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
    (canPublish || (!isPast && (!hasDs || rawStatus === 'draft')))
  );
  const canAssignTasks = typeof canManageAdminTasks === 'function' && canManageAdminTasks();

  if (!hasDs) {
    if (isPast && isDiary) return '';
    return `
      <div class="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-300 space-y-2">
        <div class="flex items-start justify-between gap-2 flex-wrap">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded-lg bg-amber-400 text-navy-950 text-[10px] font-extrabold">🏛️ 外部会場・ホール練習日</span>
              ${extInfo.venueName ? `<span class="text-[11px] font-extrabold text-amber-950">📍 ${esc(extInfo.venueName)}</span>` : ''}
            </div>
            <p class="text-xs font-extrabold text-slate-900 break-words">
              外部会場のため、集合時刻・乗換経路・持ち物の当日予定（しおり）が未作成です
            </p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap shrink-0">
            ${canEditSchedule ? `
              <button type="button" data-plan-open-day-builder="${esc(cleanDate)}"
                class="plan-open-day-builder-btn px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
                🗓️ 当日予定・経路をつくる
              </button>
            ` : ''}
            ${(!isPast && canAssignTasks) ? `
              <button type="button" data-plan-open-hall-task="${esc(cleanDate)}" data-plan-hall-label="${esc(extInfo.label)}"
                class="plan-open-hall-task-btn px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold">
                🧩 ホール練習タスクを割当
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

  const vObj = extInfo.venueObj || (dp?.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null);
  const venueName = String(vObj?.name || extInfo.venueName || ds.destinationPlace || '').trim();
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
  const isTlOpen = Boolean(ui.openPlanTimelineDates[cleanDate]);

  const kindBadgeCls = k => {
    if (k === 'stage') return 'bg-amber-400 text-navy-950';
    if (k === 'deadline') return 'bg-rose-100 text-rose-800';
    if (k === 'gather') return 'bg-indigo-600 text-white';
    if (k === 'move') return 'bg-sky-100 text-sky-900';
    if (k === 'rehearsal') return 'bg-emerald-100 text-emerald-900';
    return 'bg-slate-200 text-slate-700';
  };

  return `
    <div class="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap">
          <p class="text-xs font-extrabold text-slate-900">🏛️ 外部会場・ホール練習 当日スケジュール・経路</p>
          ${isDraftOnly
            ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">下書き</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold">公開中</span>'}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" data-plan-print-day="${esc(cleanDate)}"
            class="plan-print-day-btn px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[10px] font-extrabold">
            🖨️ しおり印刷/PDF
          </button>
          ${canEditSchedule ? `
            <button type="button" data-plan-open-day-builder="${esc(cleanDate)}"
              class="plan-open-day-builder-btn px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
              ✏️ 当日予定・経路を編集
            </button>
          ` : ''}
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <div class="p-2 rounded-xl bg-white border border-indigo-200">
          <p class="text-[9px] font-extrabold text-indigo-700">⏰ 集合</p>
          <p class="text-xs font-extrabold text-slate-900">${esc(ds.gatherTime || '未定')}</p>
          ${ds.gatherPlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.gatherPlace)}</p>` : ''}
        </div>
        <div class="p-2 rounded-xl bg-white border border-rose-200">
          <p class="text-[9px] font-extrabold text-rose-700">📍 会場必着・入館</p>
          <p class="text-xs font-extrabold text-slate-900">${esc(ds.mustArriveTime || '—')}</p>
          ${ds.mustArrivePlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.mustArrivePlace)}</p>` : ''}
        </div>
        <div class="p-2 rounded-xl bg-white border border-amber-300">
          <p class="text-[9px] font-extrabold text-amber-900">🏛️ 練習開始</p>
          <p class="text-xs font-extrabold text-slate-900">${esc(ds.stageTime || '—')}</p>
          ${venueName ? `<p class="text-[10px] text-slate-600 truncate">${esc(venueName)}</p>` : ''}
        </div>
        <div class="p-2 rounded-xl bg-white border border-slate-200">
          <p class="text-[9px] font-extrabold text-slate-600">🏠 解散予定</p>
          <p class="text-xs font-extrabold text-slate-900">${esc(ds.dismissTime || '—')}</p>
          ${ds.dismissPlace ? `<p class="text-[10px] text-slate-600 truncate">${esc(ds.dismissPlace)}</p>` : ''}
        </div>
      </div>

      ${(ds.routeMemo?.summary || ds.routeMemo?.fare || ds.routeMemo?.routeUrl || links.googleUrl) ? `
        <div class="p-2.5 rounded-xl bg-white border border-sky-200 space-y-1.5">
          ${(ds.routeMemo?.summary || ds.routeMemo?.fare) ? `
            <p class="text-[11px] font-bold text-slate-800 break-words">
              🚃 ${esc(ds.routeMemo.summary || '移動ルート')}${ds.routeMemo.fare ? ` <span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-900 text-[10px] font-extrabold">💰 ${esc(ds.routeMemo.fare)}</span>` : ''}
            </p>
          ` : ''}
          <div class="flex items-center gap-1.5 flex-wrap">
            ${ds.routeMemo?.routeUrl ? `
              <a href="${esc(ds.routeMemo.routeUrl)}" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                🔗 指定ルートを開く ↗
              </a>
            ` : ''}
            ${links.googleUrl ? `
              <a href="${esc(links.googleUrl)}" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
                🗺️ Googleマップ経路 ↗
              </a>
            ` : ''}
            ${(ds.originPlace && (ds.transitToStation || venueName)) ? `
              <a href="${esc(links.yahooUrl)}" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[10px] font-extrabold">
                🚃 Yahoo!乗換(${esc(arriveTargetHm)}着) ↗
              </a>
            ` : ''}
          </div>
        </div>
      ` : ''}

      ${(ds.timeline.length || ds.belongings || ds.attire || ds.precautions) ? `
        <div class="space-y-2">
          <button type="button" data-plan-toggle-tl="${esc(cleanDate)}"
            class="plan-toggle-tl-btn w-full py-1.5 px-3 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-[11px] font-extrabold text-indigo-800 flex items-center justify-between gap-2 transition">
            <span>${isTlOpen ? '▲ 当日移動タイムライン・持ち物を閉じる' : `▼ 当日移動タイムライン・持ち物を見る${ds.timeline.length ? `（${ds.timeline.length}工程）` : ''}`}</span>
            <span class="text-[10px] text-indigo-600">${isTlOpen ? '閉じる' : '開く ›'}</span>
          </button>
          ${isTlOpen ? `
            ${ds.timeline.length ? `
              <div class="space-y-1.5">
                ${ds.timeline.map(r => {
                  const brs = Array.isArray(r.branches) ? r.branches : [];
                  if (brs.length > 0) {
                    return `
                      <div class="p-2.5 rounded-xl bg-white border border-violet-200 space-y-1.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ${kindBadgeCls(r.kind)}">
                            ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                          </span>
                          <span class="px-2 py-0.5 rounded-lg bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${brs.length}分岐（同時並行）</span>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          ${brs.map(br => `
                            <div class="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                              <div class="flex items-center gap-1 flex-wrap">
                                <span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-extrabold">${esc(br.groupLabel)}</span>
                                ${br.place ? `<span class="text-[10px] font-bold text-indigo-700">📍${esc(br.place)}</span>` : ''}
                              </div>
                              <p class="text-xs font-extrabold text-slate-900 break-words">${esc(br.title)}</p>
                              ${br.note ? `<p class="text-[10px] text-slate-500 break-words">${esc(br.note)}</p>` : ''}
                            </div>
                          `).join('')}
                        </div>
                      </div>
                    `;
                  }
                  return `
                    <div class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 flex items-start gap-2 text-xs">
                      <span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${kindBadgeCls(r.kind)}">
                        ${esc(r.time || '--:--')}${r.endTime ? `-${esc(r.endTime)}` : ''}
                      </span>
                      <div class="min-w-0 flex-1">
                        <p class="font-extrabold text-slate-900 break-words">${esc(r.title)}${r.place ? ` <span class="text-[10px] font-bold text-indigo-700">📍${esc(r.place)}</span>` : ''}</p>
                        ${r.note ? `<p class="text-[10px] text-slate-500 break-words">${esc(r.note)}</p>` : ''}
                      </div>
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
      ui.openPlanTimelineDates[d] = !ui.openPlanTimelineDates[d];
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
          eventName: lbl || 'ホール練習'
        });
      }
    });
  });
}
window.bindPlanDayScheduleActions = bindPlanDayScheduleActions;

/**
 * 本番 または ホール・外部会場練習日 の当日スケジュール作成・逆算・経路検索ビルダー共通エンジン
 */
function openUnifiedDayScheduleBuilderModal({ targetType = 'event', eventId = '', dateIso = '', options = {} }) {
  const isPlanMode = targetType === 'plan';
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const ev = !isPlanMode ? allEvents.find(e => String(e.id) === String(eventId)) : null;
  const cleanDate = isPlanMode ? String(dateIso || '').slice(0, 10) : String(ev?.date || '').slice(0, 10);

  if (!isPlanMode && !ev) {
    showToast('対象の本番予定が見つかりません', 'warn');
    return;
  }
  if (isPlanMode && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    showToast('対象の練習日（YYYY-MM-DD）が不正です', 'warn');
    return;
  }
  if (!profile?.is_approved) {
    showToast('承認済みメンバーのみ利用できます', 'warn');
    return;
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
    : { venueObj: null, venueName: '', label: 'ホール・外部会場練習' };

  const vObj = isPlanMode
    ? (extInfo.venueObj || (dp?.venue_id && typeof getVenueById === 'function' ? getVenueById(dp.venue_id) : null))
    : (ev.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null);
  const venueName = String(vObj?.name || (isPlanMode ? extInfo.venueName : ev.venue) || '').trim();
  const targetTitle = isPlanMode
    ? String(options.titleHint || extInfo.label || (venueName ? `${venueName} 練習` : 'ホール・外部会場練習'))
    : String(ev.name || '本番ステージ');
  const draft = isPlanMode ? normalizePlanDaySchedule(dp, cleanDate) : normalizeEventDaySchedule(ev);

  const syncDomToDraft = root => {
    const val = sel => (root.querySelector(sel)?.value || '').trim();
    const numVal = (sel, fb) => {
      const n = Number(root.querySelector(sel)?.value);
      return Number.isFinite(n) && n >= 0 && n <= 600 ? Math.round(n) : fb;
    };
    if (root.querySelector('#dsb-origin')) draft.originPlace = val('#dsb-origin');
    if (root.querySelector('#dsb-dest')) draft.destinationPlace = val('#dsb-dest');
    if (root.querySelector('#dsb-station')) draft.transitToStation = val('#dsb-station');
    if (root.querySelector('#dsb-gather-time')) draft.gatherTime = val('#dsb-gather-time');
    if (root.querySelector('#dsb-gather-place')) draft.gatherPlace = val('#dsb-gather-place');
    if (root.querySelector('#dsb-arrive-time')) draft.mustArriveTime = val('#dsb-arrive-time');
    if (root.querySelector('#dsb-arrive-place')) draft.mustArrivePlace = val('#dsb-arrive-place');
    if (root.querySelector('#dsb-stage-time')) draft.stageTime = val('#dsb-stage-time');
    if (root.querySelector('#dsb-dismiss-time')) draft.dismissTime = val('#dsb-dismiss-time');
    if (root.querySelector('#dsb-dismiss-place')) draft.dismissPlace = val('#dsb-dismiss-place');

    if (root.querySelector('#dsb-travel-min')) {
      draft.calcParams.travelMin = numVal('#dsb-travel-min', draft.calcParams.travelMin);
      draft.calcParams.walkBufferMin = numVal('#dsb-walk-min', draft.calcParams.walkBufferMin);
      draft.calcParams.gatherLeadMin = numVal('#dsb-lead-min', draft.calcParams.gatherLeadMin);
      draft.calcParams.checkinDressMin = numVal('#dsb-checkin-min', draft.calcParams.checkinDressMin);
      draft.calcParams.rehearsalMin = numVal('#dsb-reh-min', draft.calcParams.rehearsalMin);
      draft.calcParams.stageWaitMin = numVal('#dsb-wait-min', draft.calcParams.stageWaitMin);
      draft.calcParams.stagePerfMin = numVal('#dsb-perf-min', draft.calcParams.stagePerfMin);
      draft.calcParams.afterStageMin = numVal('#dsb-after-min', draft.calcParams.afterStageMin);
    }

    if (root.querySelector('#dsb-route-summary')) {
      draft.routeMemo.summary = val('#dsb-route-summary');
      draft.routeMemo.fare = val('#dsb-route-fare');
      draft.routeMemo.routeUrl = typeof safeHttpUrl === 'function' ? safeHttpUrl(val('#dsb-route-url')) : '';
    }

    if (root.querySelector('#dsb-belongings')) {
      draft.belongings = (root.querySelector('#dsb-belongings')?.value || '').trim();
      draft.attire = (root.querySelector('#dsb-attire')?.value || '').trim();
      draft.precautions = (root.querySelector('#dsb-precautions')?.value || '').trim();
    }

    const tlRows = root.querySelectorAll('.dsb-tl-row');
    if (tlRows.length) {
      draft.timeline = Array.from(tlRows).map((rowEl, idx) => {
        const brCards = rowEl.querySelectorAll('.dsb-tl-branch-card');
        if (brCards.length) {
          const branches = Array.from(brCards).map((bc, bIdx) => ({
            id: bc.dataset.tlBrId || `dstb_${idx + 1}_${bIdx + 1}`,
            groupLabel: (bc.querySelector('.dsb-br-group')?.value || '').trim() || `グループ${bIdx + 1}`,
            title: (bc.querySelector('.dsb-br-title')?.value || '').trim(),
            place: (bc.querySelector('.dsb-br-place')?.value || '').trim(),
            note: (bc.querySelector('.dsb-br-note')?.value || '').trim()
          }));
          const summaryTitle = branches.map(b => `${b.groupLabel}:${b.title || '別行動'}`).join(' ／ ');
          return {
            id: rowEl.dataset.tlId || `dst_${idx + 1}`,
            time: (rowEl.querySelector('.dsb-tl-time')?.value || '').trim(),
            endTime: (rowEl.querySelector('.dsb-tl-end')?.value || '').trim(),
            title: summaryTitle,
            place: '',
            note: '',
            kind: (rowEl.querySelector('.dsb-tl-kind')?.value || 'normal').trim(),
            branches
          };
        }
        return {
          id: rowEl.dataset.tlId || `dst_${idx + 1}`,
          time: (rowEl.querySelector('.dsb-tl-time')?.value || '').trim(),
          endTime: (rowEl.querySelector('.dsb-tl-end')?.value || '').trim(),
          title: (rowEl.querySelector('.dsb-tl-title')?.value || '').trim(),
          place: (rowEl.querySelector('.dsb-tl-place')?.value || '').trim(),
          note: (rowEl.querySelector('.dsb-tl-note')?.value || '').trim(),
          kind: (rowEl.querySelector('.dsb-tl-kind')?.value || 'normal').trim(),
          branches: []
        };
      });
    }
  };

  const renderBuilder = root => {
    const curEv = !isPlanMode
      ? (((typeof getEventsList === 'function' ? getEventsList() : db.events) || []).find(e => String(e.id) === String(ev.id)) || ev)
      : null;
    const files = (!isPlanMode && Array.isArray(curEv?.scheduleFiles)) ? curEv.scheduleFiles : [];
    const preview = computeReverseDayTimes(draft, venueName, { isPlanMode });
    const arriveTargetHm = draft.calcParams.anchorMode === 'arrive'
      ? (draft.mustArriveTime || preview.mustArriveTime)
      : preview.mustArriveTime;
    const stationArriveHm = preview.stationArriveTime || arriveTargetHm;
    const links = buildTransitSearchLinks({
      origin: draft.originPlace,
      destination: draft.destinationPlace || venueName,
      stationDest: draft.transitToStation || venueName,
      dateIso: cleanDate,
      arriveTimeHm: stationArriveHm
    });
    const stageLabelShort = isPlanMode ? '練習開始' : '本番';
    const stageAnchorBtnLabel = isPlanMode ? '🏛️ 練習開始時刻から逆算' : '🎤 本番時刻から逆算';
    const stageInputLabel = isPlanMode ? '🏛️ 練習開始時刻' : '🎤 本番出演時刻';

    root.innerHTML = `
      <div class="space-y-4">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(formatJPDate(cleanDate))}</span>
              ${isPlanMode ? '<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-950 text-[10px] font-extrabold">🏛️ ホール・外部練習日</span>' : ''}
              ${venueName ? `<span class="text-[11px] font-bold text-slate-600">📍 ${esc(venueName)}</span>` : ''}
            </div>
            <h2 class="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 break-words">🗓️ 「${esc(targetTitle)}」当日予定・経路ビルダー</h2>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        ${linkedTask ? `
          <div class="p-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] font-extrabold text-indigo-950">
              📋 連携中の事務タスク：${esc(linkedSub ? `${linkedTask.title} ／ ${linkedSub.title}` : linkedTask.title)}
            </p>
            <span class="text-[10px] font-bold text-indigo-700">保存後にそのまま完了報告できます</span>
          </div>
        ` : ''}

        <!-- Step 1: Googleマップ & 乗換案内 1タップ自動ルート検索 -->
        <section class="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-xs font-extrabold text-slate-900">① 🗺️ ルート・乗換案内を自動検索（移動時間を調べる）</p>
            ${vObj?.access_info ? `<span class="text-[10px] font-bold text-sky-900">会場DB: ${esc(vObj.access_info)}</span>` : ''}
          </div>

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
            <a id="dsb-link-gmap" href="${esc(links.googleUrl || 'https://www.google.com/maps')}" target="_blank" rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shadow-sm">
              🗺️ Googleマップでルート検索 ↗
            </a>
            <a id="dsb-link-yahoo" href="${esc(links.yahooUrl)}" target="_blank" rel="noopener noreferrer"
              class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm">
              🚃 Yahoo!乗換案内（${esc(stationArriveHm)}駅着で自動検索）↗
            </a>
            <a id="dsb-link-jorudan" href="${esc(links.jorudanUrl)}" target="_blank" rel="noopener noreferrer"
              class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-sky-300 text-sky-900 text-[11px] font-extrabold">
              🚆 ジョルダン（${esc(stationArriveHm)}着）↗
            </a>
          </div>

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
        </section>

        <!-- Step 2: 集合〜本番〜解散 自動逆算計算機 -->
        <section class="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-xs font-extrabold text-slate-900">② ⚡ 何時集合・何時必着かを自動逆算する</p>
            <div class="inline-flex bg-white p-0.5 rounded-xl border border-amber-200 gap-1">
              <button type="button" data-dsb-anchor="stage"
                class="dsb-anchor-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${draft.calcParams.anchorMode === 'stage' ? 'bg-navy-900 text-white' : 'text-slate-600'}">
                ${stageAnchorBtnLabel}
              </button>
              <button type="button" data-dsb-anchor="arrive"
                class="dsb-anchor-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${draft.calcParams.anchorMode === 'arrive' ? 'bg-navy-900 text-white' : 'text-slate-600'}">
                ⏰ 会場必着・入館時刻から逆算
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label class="block text-[10px] font-extrabold ${draft.calcParams.anchorMode === 'stage' ? 'text-indigo-800' : 'text-slate-600'} mb-0.5">
                ${stageInputLabel} ${draft.calcParams.anchorMode === 'stage' ? '★基準' : ''}
              </label>
              <input id="dsb-stage-time" type="time" value="${esc(draft.stageTime)}"
                class="dsb-calc-trigger w-full px-2.5 py-1.5 rounded-xl bg-white border ${draft.calcParams.anchorMode === 'stage' ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-200'} text-xs font-extrabold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold ${draft.calcParams.anchorMode === 'arrive' ? 'text-rose-700' : 'text-slate-600'} mb-0.5">
                📍 会場必着・受付 ${draft.calcParams.anchorMode === 'arrive' ? '★基準' : '(自動)'}
              </label>
              <input id="dsb-arrive-time" type="time" value="${esc(draft.mustArriveTime)}"
                class="dsb-calc-trigger w-full px-2.5 py-1.5 rounded-xl bg-white border ${draft.calcParams.anchorMode === 'arrive' ? 'border-rose-400 ring-2 ring-rose-100' : 'border-slate-200'} text-xs font-extrabold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">⏰ 集合時刻</label>
              <input id="dsb-gather-time" type="time" value="${esc(draft.gatherTime)}"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold text-slate-700 mb-0.5">🏠 解散予定時刻</label>
              <input id="dsb-dismiss-time" type="time" value="${esc(draft.dismissTime)}"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold">
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">集合場所</label>
              <input id="dsb-gather-place" type="text" value="${esc(draft.gatherPlace)}" placeholder="例: 海老名駅 小田急改札前"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">必着場所（どこにいる必要があるか）</label>
              <input id="dsb-arrive-place" type="text" value="${esc(draft.mustArrivePlace)}" placeholder="例: 県民ホール 出演者受付"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">解散場所</label>
              <input id="dsb-dismiss-place" type="text" value="${esc(draft.dismissPlace)}" placeholder="例: 会場前 現地解散"
                class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
            </div>
          </div>

          <!-- 各工程の所要分数 -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">乗車(分)</label>
              <input id="dsb-travel-min" type="number" min="0" max="480" step="5" value="${draft.calcParams.travelMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">徒歩余裕</label>
              <input id="dsb-walk-min" type="number" min="0" max="180" step="5" value="${draft.calcParams.walkBufferMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">集合点呼</label>
              <input id="dsb-lead-min" type="number" min="0" max="120" step="5" value="${draft.calcParams.gatherLeadMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">${isPlanMode ? '入館・設営' : '受付着替'}</label>
              <input id="dsb-checkin-min" type="number" min="0" max="240" step="5" value="${draft.calcParams.checkinDressMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">${isPlanMode ? '発声準備' : '声出リハ'}</label>
              <input id="dsb-reh-min" type="number" min="0" max="240" step="5" value="${draft.calcParams.rehearsalMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">${isPlanMode ? '直前余裕' : '袖待機'}</label>
              <input id="dsb-wait-min" type="number" min="0" max="120" step="5" value="${draft.calcParams.stageWaitMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">${isPlanMode ? '練習時間(分)' : '本番演奏'}</label>
              <input id="dsb-perf-min" type="number" min="5" max="600" step="5" value="${draft.calcParams.stagePerfMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
            <div>
              <label class="block text-[9px] font-extrabold text-slate-600">${isPlanMode ? '片付・退館' : '終演後'}</label>
              <input id="dsb-after-min" type="number" min="0" max="360" step="5" value="${draft.calcParams.afterStageMin}" class="dsb-calc-trigger w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold">
            </div>
          </div>

          <div class="p-2.5 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-2 flex-wrap">
            ${(draft.stageTime || draft.mustArriveTime) ? `
              <p class="text-[11px] font-extrabold text-slate-800">
                計算結果：集合 <span class="text-indigo-700">${esc(preview.gatherTime)}</span> → 出発 ${esc(preview.departTime)} → 駅着 ${esc(preview.stationArriveTime)} → 会場必着 <span class="text-rose-700">${esc(preview.mustArriveTime)}</span> → ${stageLabelShort} <span class="text-amber-800">${esc(preview.stageTime)}</span> → 解散 ${esc(preview.dismissTime)}
              </p>
            ` : `
              <p class="text-[11px] font-bold text-slate-500">
                基準時刻（例：${isPlanMode ? '開始 09:30 / 必着 09:15' : '本番 11:30 / 必着 10:25'}）を入力すると集合〜解散時刻を自動逆算します
              </p>
            `}
            <button type="button" id="dsb-apply-calc-btn"
              class="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-navy-950 text-[11px] font-extrabold shadow-sm shrink-0">
              ⚡ この逆算結果で行程表を生成
            </button>
          </div>
        </section>

        <!-- Step 3: タイムスケジュール詳細編集 -->
        <section class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-xs font-extrabold text-slate-900">③ ⏱️ 当日タイムスケジュール（${draft.timeline.length}行）</p>
            <div class="flex items-center gap-1 flex-wrap">
              <button type="button" data-dsb-shift="-5" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">-5分</button>
              <button type="button" data-dsb-shift="5" class="dsb-shift-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-extrabold text-slate-700">+5分</button>
              <button type="button" id="dsb-sort-tl-btn" class="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-extrabold text-indigo-700">時刻順に整列</button>
              <button type="button" id="dsb-add-tl-btn" class="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-extrabold">＋ 行を追加</button>
            </div>
          </div>

          ${draft.timeline.length ? `
            <div class="space-y-1.5">
              ${draft.timeline.map((row, idx) => {
                const nextRow = draft.timeline[idx + 1];
                const curM = parseDayHm(row.time);
                const nextM = nextRow ? parseDayHm(nextRow.time) : null;
                const diffM = (curM !== null && nextM !== null && nextM >= curM) ? (nextM - curM) : null;
                const brs = Array.isArray(row.branches) ? row.branches : [];
                const hasBrs = brs.length > 0;
                return `
                  <div data-tl-id="${esc(row.id)}" class="dsb-tl-row p-2.5 rounded-xl ${hasBrs ? 'bg-violet-50/70 border-violet-300' : 'bg-white border-slate-200'} border space-y-1.5">
                    <div class="flex items-center justify-between gap-1.5 flex-wrap">
                      <div class="grid grid-cols-3 gap-1.5 flex-1 min-w-[240px]">
                        <input type="time" value="${esc(row.time)}" class="dsb-tl-time w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-extrabold">
                        <input type="time" value="${esc(row.endTime)}" title="終了時刻(任意)" class="dsb-tl-end w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs">
                        <select class="dsb-tl-kind w-full px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-extrabold">
                          <option value="gather" ${row.kind === 'gather' ? 'selected' : ''}>⏰集合/解散</option>
                          <option value="move" ${row.kind === 'move' ? 'selected' : ''}>🚃移動</option>
                          <option value="deadline" ${row.kind === 'deadline' ? 'selected' : ''}>📍必着/受付</option>
                          <option value="rehearsal" ${row.kind === 'rehearsal' ? 'selected' : ''}>🎵声出/リハ</option>
                          <option value="stage" ${row.kind === 'stage' ? 'selected' : ''}>🎤本番</option>
                          <option value="normal" ${row.kind === 'normal' ? 'selected' : ''}>📋その他</option>
                        </select>
                      </div>
                      <div class="flex items-center gap-1 shrink-0">
                        ${hasBrs ? `
                          <button type="button" data-dsb-br-add="${idx}" class="dsb-br-add-btn px-2 py-1 rounded-lg bg-violet-600 text-white text-[10px] font-extrabold">＋分岐追加</button>
                          <button type="button" data-dsb-br-disable="${idx}" class="dsb-br-disable-btn px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[10px] font-extrabold">単一に戻す</button>
                        ` : `
                          <button type="button" data-dsb-br-enable="${idx}" class="dsb-br-enable-btn px-2 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">🔀 分岐</button>
                        `}
                        <button type="button" data-dsb-rm-idx="${idx}" class="dsb-rm-tl-btn px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-xs font-extrabold">×</button>
                      </div>
                    </div>

                    ${hasBrs ? `
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        ${brs.map((br, bIdx) => `
                          <div data-tl-br-id="${esc(br.id)}" class="dsb-tl-branch-card p-2 rounded-xl bg-white border border-violet-200 space-y-1">
                            <div class="flex items-center gap-1.5">
                              <input type="text" value="${esc(br.groupLabel)}" placeholder="対象（例：先発係 / Aチーム）"
                                class="dsb-br-group flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-900">
                              ${brs.length > 2 ? `<button type="button" data-dsb-br-rm-row="${idx}" data-dsb-br-rm-idx="${bIdx}" class="dsb-br-rm-btn px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold shrink-0">×</button>` : ''}
                            </div>
                            <input type="text" value="${esc(br.title)}" placeholder="行動（例：楽器搬入・受付 / 全体集合）"
                              class="dsb-br-title w-full px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
                            <div class="grid grid-cols-2 gap-1">
                              <input type="text" value="${esc(br.place)}" placeholder="📍場所"
                                class="dsb-br-place px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                              <input type="text" value="${esc(br.note)}" placeholder="補足（任意）"
                                class="dsb-br-note px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                            </div>
                          </div>
                        `).join('')}
                      </div>
                    ` : `
                      <input type="text" value="${esc(row.title)}" placeholder="行動（例：集合・点呼 / 会場受付）"
                        class="dsb-tl-title w-full px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold">
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        <input type="text" value="${esc(row.place)}" placeholder="📍場所（例：海老名駅改札前 / リハ室A）"
                          class="dsb-tl-place px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                        <div class="flex items-center gap-1.5">
                          <input type="text" value="${esc(row.note)}" placeholder="補足メモ（任意）"
                            class="dsb-tl-note flex-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                          ${diffM !== null ? `<span class="text-[10px] font-extrabold text-slate-400 shrink-0">次まで${diffM}分</span>` : ''}
                        </div>
                      </div>
                    `}
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="p-4 rounded-xl bg-white border border-dashed border-slate-300 text-center text-xs font-bold text-slate-500">
              上の「⚡ この逆算結果で行程表を生成」を押すと、集合〜移動〜必着〜リハ〜本番〜解散の全行が一瞬で作られます。
            </div>
          `}
        </section>

        <!-- Step 4: 持ち物・服装・注意事項 & 配布資料（PDF/画像）添付 -->
        <section class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <p class="text-xs font-extrabold text-slate-900">④ 🎒 持ち物・服装・注意事項 ＆ 📎 資料添付</p>

          <div class="flex items-center gap-1 flex-wrap">
            <span class="text-[10px] font-bold text-slate-500">持ち物ワンタップ追加：</span>
            ${BELONGINGS_QUICK_PRESETS.map(item => `
              <button type="button" data-dsb-add-bel="${esc(item)}"
                class="dsb-add-bel-btn px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-[10px] font-bold text-slate-700">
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
            <!-- 画像・PDF資料の直接添付（本番イベント用） -->
            <div class="p-2.5 rounded-xl bg-white border border-slate-200 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <span class="text-[11px] font-extrabold text-slate-800">📎 添付資料（要項PDF・進行表・会場案内図：${files.length}件）</span>
                <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold cursor-pointer">
                  <span>📤 画像・PDFを添付する</span>
                  <input type="file" id="dsb-upload-inp" accept="image/*,application/pdf" multiple class="hidden">
                </label>
              </div>
              ${files.length ? `
                <div class="flex flex-wrap gap-1.5">
                  ${files.map(f => `
                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-800">
                      <a href="${esc(safeHttpUrl(f.url) || '#')}" target="_blank" rel="noopener noreferrer" class="hover:underline truncate max-w-[200px]">📄 ${esc(f.name || '資料')}</a>
                      ${(typeof canDeleteEventScheduleFile === 'function' && canDeleteEventScheduleFile(f)) ? `
                        <button type="button" data-dsb-del-fid="${esc(f.id || '')}" data-dsb-del-url="${esc(f.url || '')}" class="dsb-del-file-btn text-rose-600 font-extrabold">×</button>
                      ` : ''}
                    </span>
                  `).join('')}
                </div>
              ` : '<p class="text-[10px] text-slate-400">コンクール要項PDFや会場マップ画像などもここから一緒に添付できます</p>'}
            </div>
          ` : ''}
        </section>

        <!-- 保存ボタン群（一般公開は役職者・顧問のみ。一般部員は下書き保存＆タスク提出まで可能） -->
        ${(() => {
          const canPublish = typeof canPublishDaySchedule === 'function' ? canPublishDaySchedule() : canManageEvents();
          return `
            ${!canPublish ? `
              <p class="text-[10px] font-bold text-indigo-800 bg-indigo-50/80 border border-indigo-200 px-3 py-1.5 rounded-xl">
                💡 下書き保存・タスク提出後、幹部・パートリーダーまたは顧問が確認して全体へ公開します
              </p>
            ` : ''}
            <div class="flex items-center gap-2 pt-1 flex-wrap">
              <button type="button" data-dsb-save="draft"
                class="dsb-save-btn ${canPublish ? '' : 'flex-1 '}py-2.5 px-3.5 rounded-2xl ${canPublish ? 'bg-slate-100 hover:bg-slate-200 text-slate-800' : 'bg-navy-900 hover:bg-navy-800 text-white shadow-sm'} text-xs font-extrabold transition">
                💾 下書き保存
              </button>
              ${canPublish ? `
                <button type="button" data-dsb-save="published"
                  class="dsb-save-btn flex-1 py-2.5 px-3.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm transition">
                  ✅ 当日予定を保存・公開する
                </button>
              ` : ''}
              ${linkedTask ? `
                <button type="button" data-dsb-save="submit_task"
                  class="dsb-save-btn flex-1 py-2.5 px-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition">
                  📨 ${canPublish ? '公開してタスク提出・完了報告へ進む ›' : '下書き保存してタスク提出・完了報告へ進む ›'}
                </button>
              ` : ''}
            </div>
          `;
        })()}
      </div>
    `;

    // 出発地・目的地入力中に検索リンクURLをリアルタイム更新
    const refreshSearchHrefs = () => {
      syncDomToDraft(root);
      const pv = computeReverseDayTimes(draft, venueName, { isPlanMode });
      const stHm = pv.stationArriveTime || draft.mustArriveTime || '09:30';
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
      if (yEl) {
        yEl.href = lk.yahooUrl;
        yEl.textContent = `🚃 Yahoo!乗換案内（${stHm}駅着で自動検索）↗`;
      }
      if (jEl) {
        jEl.href = lk.jorudanUrl;
        jEl.textContent = `🚆 ジョルダン（${stHm}着）↗`;
      }
    };

    root.querySelectorAll('.dsb-live-in').forEach(el => {
      el.addEventListener('input', refreshSearchHrefs);
    });

    root.querySelectorAll('.dsb-anchor-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        draft.calcParams.anchorMode = btn.dataset.dsbAnchor === 'arrive' ? 'arrive' : 'stage';
        renderBuilder(root);
      });
    });

    root.querySelectorAll('.dsb-calc-trigger').forEach(el => {
      el.addEventListener('change', () => {
        syncDomToDraft(root);
        const hasAnchor = draft.calcParams.anchorMode === 'arrive'
          ? Boolean(draft.mustArriveTime)
          : Boolean(draft.stageTime);
        if (hasAnchor) {
          const pv = computeReverseDayTimes(draft, venueName, { isPlanMode });
          if (draft.calcParams.anchorMode === 'stage') {
            draft.mustArriveTime = pv.mustArriveTime;
          }
          draft.gatherTime = pv.gatherTime;
          draft.dismissTime = pv.dismissTime;
        }
        renderBuilder(root);
      });
    });

    root.querySelector('#dsb-apply-calc-btn')?.addEventListener('click', () => {
      syncDomToDraft(root);
      const hasAnchor = draft.calcParams.anchorMode === 'arrive'
        ? Boolean(draft.mustArriveTime)
        : Boolean(draft.stageTime);
      if (!hasAnchor) {
        showToast('先に基準となる時刻（本番時刻または会場必着時刻）を入力してください', 'warn');
        return;
      }
      if (draft.timeline.length > 0 && !confirm('現在のタイムラインを逆算結果で再生成（上書き）しますか？')) return;
      const pv = computeReverseDayTimes(draft, venueName, { isPlanMode });
      draft.gatherTime = pv.gatherTime;
      draft.mustArriveTime = pv.mustArriveTime;
      draft.stageTime = pv.stageTime;
      draft.dismissTime = pv.dismissTime;
      draft.timeline = pv.generatedTimeline;
      renderBuilder(root);
      showToast('⚡ 逆算タイムスケジュールを生成しました（各行の微調整も可能です）', 'success');
    });

    root.querySelectorAll('.dsb-shift-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const delta = Number(btn.dataset.dsbShift) || 0;
        if (!delta) return;
        const shiftStr = s => {
          const m = parseDayHm(s);
          return m !== null ? fmtDayHm(m + delta) : s;
        };
        draft.gatherTime = shiftStr(draft.gatherTime);
        draft.mustArriveTime = shiftStr(draft.mustArriveTime);
        draft.stageTime = shiftStr(draft.stageTime);
        draft.dismissTime = shiftStr(draft.dismissTime);
        draft.timeline = draft.timeline.map(r => ({
          ...r,
          time: shiftStr(r.time),
          endTime: shiftStr(r.endTime)
        }));
        renderBuilder(root);
        showToast(`⏱️ 全体の時刻を ${delta > 0 ? `+${delta}` : delta}分 シフトしました`, 'info');
      });
    });

    root.querySelector('#dsb-sort-tl-btn')?.addEventListener('click', () => {
      syncDomToDraft(root);
      draft.timeline.sort((a, b) => (parseDayHm(a.time) ?? 9999) - (parseDayHm(b.time) ?? 9999));
      renderBuilder(root);
    });

    root.querySelector('#dsb-add-tl-btn')?.addEventListener('click', () => {
      syncDomToDraft(root);
      const last = draft.timeline[draft.timeline.length - 1];
      const nextTime = last && parseDayHm(last.endTime || last.time) !== null
        ? fmtDayHm((parseDayHm(last.endTime || last.time) || 600) + 15)
        : '10:00';
      draft.timeline.push({
        id: genId('dst'),
        time: nextTime,
        endTime: '',
        title: '',
        place: '',
        note: '',
        kind: 'normal'
      });
      renderBuilder(root);
    });

    root.querySelectorAll('.dsb-rm-tl-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const idx = Number(btn.dataset.dsbRmIdx);
        if (idx >= 0 && idx < draft.timeline.length) {
          draft.timeline.splice(idx, 1);
          renderBuilder(root);
        }
      });
    });

    root.querySelectorAll('.dsb-br-enable-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const row = draft.timeline[Number(btn.dataset.dsbBrEnable)];
        if (!row) return;
        row.branches = [
          { id: genId('dstb'), groupLabel: 'グループA', title: row.title || '', place: row.place || '', note: row.note || '' },
          { id: genId('dstb'), groupLabel: 'グループB', title: '', place: '', note: '' }
        ];
        renderBuilder(root);
      });
    });

    root.querySelectorAll('.dsb-br-disable-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const row = draft.timeline[Number(btn.dataset.dsbBrDisable)];
        if (!row) return;
        const first = Array.isArray(row.branches) ? row.branches[0] : null;
        if (first) {
          row.title = first.title || row.title || '';
          row.place = first.place || '';
          row.note = first.note || '';
        }
        row.branches = [];
        renderBuilder(root);
      });
    });

    root.querySelectorAll('.dsb-br-add-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const row = draft.timeline[Number(btn.dataset.dsbBrAdd)];
        if (!row) return;
        if (!Array.isArray(row.branches)) row.branches = [];
        row.branches.push({
          id: genId('dstb'),
          groupLabel: `グループ${row.branches.length + 1}`,
          title: '',
          place: '',
          note: ''
        });
        renderBuilder(root);
      });
    });

    root.querySelectorAll('.dsb-br-rm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const row = draft.timeline[Number(btn.dataset.dsbBrRmRow)];
        const bIdx = Number(btn.dataset.dsbBrRmIdx);
        if (!row || !Array.isArray(row.branches) || row.branches.length <= 2) return;
        row.branches.splice(bIdx, 1);
        renderBuilder(root);
      });
    });

    root.querySelectorAll('.dsb-add-bel-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        syncDomToDraft(root);
        const item = btn.dataset.dsbAddBel || '';
        if (!item) return;
        if (!draft.belongings.includes(item)) {
          draft.belongings = draft.belongings ? `${draft.belongings}\n・${item}` : `・${item}`;
          renderBuilder(root);
        }
      });
    });

    // 資料の直接アップロード
    root.querySelector('#dsb-upload-inp')?.addEventListener('change', async e => {
      syncDomToDraft(root);
      const uploadFiles = Array.from(e.target.files || []);
      e.target.value = '';
      if (!uploadFiles.length || !sb) return;
      showToast(`📤 資料（${uploadFiles.length}件）をアップロード中…`, 'info');
      try {
        let latestList = null;
        for (const file of uploadFiles) {
          const meta = await uploadEventScheduleFile(curEv.id, file, curEv.name || '');
          const { data, error } = await sb.rpc('append_event_schedule_file', { p_event_id: curEv.id, p_file: meta });
          if (error) throw new Error(error.message);
          latestList = Array.isArray(data) ? data : null;
        }
        if (latestList) {
          const target = (db.events || []).find(x => String(x.id) === String(curEv.id));
          if (target) target.scheduleFiles = latestList;
        }
        renderBuilder(root);
        renderView();
        showToast(`📎 資料（${uploadFiles.length}件）を添付しました`, 'success');
      } catch (err) {
        showToast(`アップロードエラー: ${err?.message || err}`, 'error');
      }
    });

    root.querySelectorAll('.dsb-del-file-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        syncDomToDraft(root);
        const fid = btn.dataset.dsbDelFid || '';
        const furl = btn.dataset.dsbDelUrl || '';
        if (!confirm('この添付資料を削除しますか？')) return;
        try {
          const { data, error } = await sb.rpc('remove_event_schedule_file', {
            p_event_id: curEv.id,
            p_file_id: fid,
            p_file_url: furl
          });
          if (error) throw new Error(error.message);
          const target = (db.events || []).find(x => String(x.id) === String(curEv.id));
          if (target && Array.isArray(data)) target.scheduleFiles = data;
          renderBuilder(root);
          renderView();
          showToast('🗑️ 添付資料を削除しました', 'info');
        } catch (err) {
          showToast(`削除エラー: ${err?.message || err}`, 'error');
        }
      });
    });

    // 保存 ＆（オプション）事務タスク提出画面へ引き継ぎ
    root.querySelectorAll('.dsb-save-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!sb) return;
        syncDomToDraft(root);
        const canPublish = typeof canPublishDaySchedule === 'function' ? canPublishDaySchedule() : canManageEvents();
        const mode = btn.dataset.dsbSave || (canPublish ? 'published' : 'draft');
        const wantPublish = canPublish && mode !== 'draft';
        if (wantPublish) {
          const hasAnyExplicitTime = Boolean(
            draft.gatherTime ||
            draft.mustArriveTime ||
            draft.stageTime ||
            (Array.isArray(draft.timeline) && draft.timeline.some(r => r && r.time))
          );
          if (!hasAnyExplicitTime) {
            showToast('公開する前に集合・必着・本番時刻または行程を入力してください（未定の場合は「下書き保存」をご利用ください）', 'warn');
            return;
          }
        }
        draft.status = wantPublish ? 'published' : 'draft';

        if (draft.originPlace) {
          try { localStorage.setItem('choirlog_default_origin', draft.originPlace); } catch (_) {}
        }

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
          // 旧シグネチャ（3引数）環境への後方互換フォールバック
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

          closeModal();
          renderView();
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
              draft.mustArriveTime ? `・会場必着：${draft.mustArriveTime}${draft.mustArrivePlace ? `（${draft.mustArrivePlace}）` : ''}` : '',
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
      });
    });
  };

  openModal('<div id="day-schedule-builder-root"></div>', root => {
    renderBuilder(root.querySelector('#day-schedule-builder-root') || root);
  }, { wide: true });
}

function openEventDayScheduleBuilderModal(eventId, options = {}) {
  openUnifiedDayScheduleBuilderModal({ targetType: 'event', eventId, options });
}
window.openEventDayScheduleBuilderModal = openEventDayScheduleBuilderModal;

function openPlanDayScheduleBuilderModal(dateIso, options = {}) {
  openUnifiedDayScheduleBuilderModal({ targetType: 'plan', dateIso, options });
}
window.openPlanDayScheduleBuilderModal = openPlanDayScheduleBuilderModal;

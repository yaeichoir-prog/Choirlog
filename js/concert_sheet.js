/** ChoirLog Concert Run-of-Show Sheet Module (Program, Roles, Packing, A4 Print/PDF) */
// ============================================================================
// ChoirLog 機能モジュール：定期演奏会・本番 進行表／プログラム／係分担／積込リスト [v20.78]
// 配置先：js/concert_sheet.js
// ============================================================================

const CONCERT_PIANO_LID_OPTIONS = ['', '全開', '半開', '小', '閉', 'ピアノなし'];
const CONCERT_RISER_OPTIONS = ['', 'ひな壇3段', 'ひな壇2段', 'ひな壇1段', '平舞台'];
const CONCERT_PACKING_CATEGORIES = [
  { key: 'instruments', label: '🎹 楽器・舞台備品', short: '楽器・備品' },
  { key: 'staff', label: '📋 運営・受付・教員', short: '運営・教員' },
  { key: 'carry', label: '🎒 手持ち荷物（トラック積込外）', short: '手持ち荷物' }
];
const CONCERT_ACTION_PRESETS = [
  { key: 'choir_in', label: '部員入場', actor: '部員全員', moveFrom: '下手袖', moveTo: 'ひな壇・立ち位置', durationSec: 45, cue: '' },
  { key: 'cond_in', label: '指揮者入場', actor: '指揮者', moveFrom: '下手袖', moveTo: '舞台中央（指揮台）', durationSec: 20, cue: '' },
  { key: 'acc_in', label: '伴奏者入場', actor: '伴奏者', moveFrom: '下手袖', moveTo: 'ピアノ位置', durationSec: 15, cue: '' },
  { key: 'bow', label: '拍手・礼', actor: '指揮者・部員', moveFrom: '舞台上', moveTo: '舞台上（一礼）', durationSec: 15, cue: '指揮者の合図で一礼' },
  { key: 'mc', label: '司会・MC', actor: '司会', moveFrom: '下手袖', moveTo: '上手/下手マイク', durationSec: 60, cue: '' },
  { key: 'announce', label: '影アナ', actor: 'アナウンス係', moveFrom: '下手袖', moveTo: '袖マイク', durationSec: 30, cue: '' },
  { key: 'changeover', label: '舞台転換', actor: '舞台転換係', moveFrom: '下手袖', moveTo: '舞台上→下手袖へ捌ける', durationSec: 40, cue: '' },
  { key: 'cond_out', label: '指揮者退場', actor: '指揮者', moveFrom: '舞台中央', moveTo: '下手袖へ捌ける', durationSec: 15, cue: '' },
  { key: 'acc_out', label: '伴奏者退場', actor: '伴奏者', moveFrom: 'ピアノ位置', moveTo: '下手袖へ捌ける', durationSec: 15, cue: '' },
  { key: 'choir_out', label: '部員退場', actor: '部員全員', moveFrom: 'ひな壇', moveTo: '下手袖へ捌ける', durationSec: 45, cue: '' }
];
const CONCERT_STAGE_POSITIONS = [
  '下手袖', '上手袖', '下手袖へ捌ける', '上手袖へ捌ける',
  '下手扉', '上手扉', '舞台中央', '舞台中央（指揮台）',
  'ピアノ位置', 'ひな壇', 'ひな壇・立ち位置', '舞台上', '客席・通路', 'ホワイエ'
];
const CS_UI_STATE = { showActions: true, showImportPanel: false, showTplPanel: false, showRoleTplPanel: false };

function isConcertBell1Action(it) {
  if (!it || it.rowType !== 'action') return false;
  return /^(?:[▸・\s]*)?[1１]ベル(?:\b|[\s（(：:]|$)/.test(String(it.title || '').trim());
}

function isConcertLobbyPart(partName) {
  return /ロビー|ホワイエ|お見送り/.test(String(partName || '').trim());
}

function isConcertEncorePart(partName) {
  return /アンコール|^En\.?$/i.test(String(partName || '').trim());
}

// ----------------------------------------------------------------------------
// 1. 純粋ヘルパー・時刻自動計算エンジン（ChoirPure公開・単体テスト対象）
// ----------------------------------------------------------------------------
function parseConcertHmToSec(hm) {
  const m = String(hm || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  const s = Number(m[3] || 0);
  if (h < 0 || h > 29 || mi < 0 || mi > 59 || s < 0 || s > 59) return null;
  return h * 3600 + mi * 60 + s;
}

function fmtConcertSecToHm(totalSec) {
  if (!Number.isFinite(totalSec)) return '';
  const clamped = Math.max(0, Math.min(29 * 3600 + 59 * 60, Math.floor(totalSec)));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fmtConcertDurationSec(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (!n) return '';
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

function parseConcertDurationToSec(input) {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(0, Math.round(input));
  }
  const str = String(input || '').trim();
  if (!str) return 0;
  // "4分30秒" / "4分" / "30秒"
  const jp = str.match(/^(?:(\d+)\s*分)?\s*(?:(\d+)\s*秒)?$/);
  if (jp && (jp[1] !== undefined || jp[2] !== undefined)) {
    return (Number(jp[1] || 0) * 60) + Number(jp[2] || 0);
  }
  // "4:30"
  const colon = str.match(/^(\d+):(\d{1,2})$/);
  if (colon) {
    return (Number(colon[1]) * 60) + Number(colon[2]);
  }
  // 数値のみ（分として解釈：例 "5" -> 300秒、"4.5" -> 270秒）
  const num = Number(str);
  if (Number.isFinite(num) && num >= 0) {
    return Math.round(num * 60);
  }
  return 0;
}

function cloneConcertStageSetup(st) {
  if (!st || typeof st !== 'object') {
    return { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' };
  }
  return {
    pianoLid: String(st.pianoLid || '').trim(),
    pianoStand: Boolean(st.pianoStand),
    pageTurnChair: Boolean(st.pageTurnChair),
    riser: String(st.riser || '').trim(),
    soloStand: String(st.soloStand || '').trim(),
    mic: String(st.mic || '').trim(),
    memo: String(st.memo || '').trim()
  };
}

function propagateConcertStageSetupDown(items, fromIdx, samePartOnly = true) {
  if (!Array.isArray(items) || fromIdx < 0 || fromIdx >= items.length) return 0;
  const src = items[fromIdx];
  if (!src || src.rowType !== 'item') return 0;
  const srcPart = String(src.part || '').trim();
  const copied = cloneConcertStageSetup(src.stageSetup);
  let count = 0;
  for (let i = fromIdx + 1; i < items.length; i++) {
    const it = items[i];
    if (!it || it.rowType !== 'item') continue;
    if (samePartOnly && String(it.part || '').trim() !== srcPart) continue;
    it.stageSetup = cloneConcertStageSetup(copied);
    count += 1;
  }
  return count;
}

function normalizeConcertProgram(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const startTime = String(src.startTime || '13:30').trim() || '13:30';
  const items = Array.isArray(src.items)
    ? src.items
        .filter(it => it && typeof it === 'object')
        .map((it, idx) => {
          const st = (it.stageSetup && typeof it.stageSetup === 'object') ? it.stageSetup : {};
          const rowType = ['item', 'action', 'break', 'ending'].includes(it.rowType) ? it.rowType : 'item';
          return {
            id: String(it.id || `cp_${idx + 1}`),
            rowType,
            part: String(it.part || ((rowType === 'item' || rowType === 'action') ? '第1部' : '全体')).trim(),
            orderLabel: String(it.orderLabel ?? '').trim(),
            title: String(it.title || '').trim(),
            composer: String(it.composer || '').trim(),
            conductor: String(it.conductor || '').trim(),
            accompanist: String(it.accompanist || '').trim(),
            actor: String(it.actor || '').trim(),
            moveFrom: String(it.moveFrom || '').trim(),
            moveTo: String(it.moveTo || '').trim(),
            cue: String(it.cue || '').trim(),
            durationSec: Math.max(0, Math.round(Number(it.durationSec) || 0)),
            changeoverSec: Math.max(0, Math.round(Number(it.changeoverSec) || 0)),
            changeoverMemo: String(it.changeoverMemo || '').trim(),
            timeMode: it.timeMode === 'manual' ? 'manual' : 'auto',
            manualTime: String(it.manualTime || '').trim(),
            stageSetup: {
              pianoLid: String(st.pianoLid || '').trim(),
              pianoStand: Boolean(st.pianoStand),
              pageTurnChair: Boolean(st.pageTurnChair),
              riser: String(st.riser || '').trim(),
              soloStand: String(st.soloStand || '').trim(),
              mic: String(st.mic || '').trim(),
              memo: String(st.memo || '').trim()
            }
          };
        })
    : [];
  return { startTime, items };
}

function normalizeConcertRoles(raw) {
  if (!Array.isArray(raw)) return [];
  const parseNameList = v => (Array.isArray(v)
    ? v.map(m => String(m || '').trim()).filter(Boolean)
    : String(v || '').split(/[、,・\n]+/).map(m => m.trim()).filter(Boolean));
  return raw
    .filter(r => r && typeof r === 'object')
    .map((r, idx) => ({
      id: String(r.id || `cr_${idx + 1}`),
      name: String(r.name || '').trim(),
      gatherTime: String(r.gatherTime || '').trim(),
      gatherPlace: String(r.gatherPlace || '').trim(),
      gatherNote: String(r.gatherNote || '').trim(),
      teacher: String(r.teacher || '').trim(),
      prepTasks: String(r.prepTasks || '').trim(),
      showTasks: String(r.showTasks || '').trim(),
      cleanupTasks: String(r.cleanupTasks || '').trim(),
      note: String(r.note || '').trim(),
      shifts: Array.isArray(r.shifts)
        ? r.shifts
            .filter(s => s && typeof s === 'object')
            .map((s, sIdx) => {
              const memberIds = Array.isArray(s.memberIds)
                ? [...new Set(s.memberIds.map(id => String(id || '').trim()).filter(Boolean))]
                : [];
              const guestMembers = Array.isArray(s.guestMembers)
                ? [...new Set(parseNameList(s.guestMembers))]
                : [];
              const members = [...new Set(parseNameList(s.members))];
              return {
                id: String(s.id || `cs_${idx + 1}_${sIdx + 1}`),
                label: String(s.label || '').trim() || `担当${sIdx + 1}`,
                memberIds,
                guestMembers,
                members
              };
            })
        : []
    }));
}

function normalizeConcertPacking(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(p => p && typeof p === 'object')
    .map((p, idx) => ({
      id: String(p.id || `ck_${idx + 1}`),
      category: ['instruments', 'staff', 'carry'].includes(p.category) ? p.category : 'instruments',
      name: String(p.name || '').trim(),
      qty: String(p.qty ?? '1').trim(),
      owner: String(p.owner || '').trim(),
      place: String(p.place || '').trim(),
      note: String(p.note || '').trim(),
      checkOut: Boolean(p.checkOut),
      checkBack: Boolean(p.checkBack),
      subItems: Array.isArray(p.subItems)
        ? p.subItems
            .filter(s => s && typeof s === 'object')
            .map((s, sIdx) => ({
              id: String(s.id || `cks_${idx + 1}_${sIdx + 1}`),
              name: String(s.name || '').trim(),
              qty: String(s.qty ?? '1').trim(),
              note: String(s.note || '').trim(),
              checkOut: Boolean(s.checkOut),
              checkBack: Boolean(s.checkBack)
            }))
        : []
    }));
}

function normalizeConcertStageMaps(raw) {
  if (!Array.isArray(raw)) return [];
  const cleanUrl = u => {
    const s = String(u || '').trim();
    if (!s) return '';
    if (typeof safeHttpUrl === 'function') return safeHttpUrl(s);
    return /^https?:\/\//i.test(s) ? s : '';
  };
  return raw
    .filter(m => m && typeof m === 'object')
    .map((m, idx) => ({
      id: String(m.id || `sm_${idx + 1}`),
      title: String(m.title || '').trim(),
      part: String(m.part || '全体').trim(),
      url: cleanUrl(m.url),
      thumbnailUrl: cleanUrl(m.thumbnailUrl),
      driveFileId: String(m.driveFileId || '').trim(),
      mime: String(m.mime || '').trim(),
      name: String(m.name || '').trim(),
      note: String(m.note || '').trim(),
      storage: String(m.storage || '').trim(),
      path: String(m.path || '').trim(),
      bucket: String(m.bucket || '').trim()
    }))
    .filter(m => m.url || m.path || m.title || m.note);
}

function resolveConcertStageMapImageUrl(sm, signedUrlMap = null) {
  if (!sm || typeof sm !== 'object') return '';
  if (signedUrlMap instanceof Map && sm.id && signedUrlMap.has(sm.id)) {
    const sUrl = signedUrlMap.get(sm.id) || '';
    const mime = String(sm.mime || '').toLowerCase();
    const isPdf = mime.includes('pdf') || /\.pdf(\?|$)/i.test(String(sm.url || sm.name || sm.path || ''));
    return isPdf ? '' : sUrl;
  }
  if (typeof isSupabaseStorageScheduleFile === 'function' && isSupabaseStorageScheduleFile(sm)) {
    return '';
  }
  if (sm.thumbnailUrl) return sm.thumbnailUrl;
  const fid = sm.driveFileId || (typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(sm.url) : '');
  const mime = String(sm.mime || '').toLowerCase();
  const isPdf = mime.includes('pdf') || /\.pdf(\?|$)/i.test(String(sm.url || sm.name || ''));
  if (fid && !isPdf) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fid)}&sz=w1600`;
  }
  if (!isPdf && (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(String(sm.url || sm.name || '')))) {
    return sm.url || '';
  }
  return '';
}

async function resolveConcertStageMapsSignedUrls(stageMaps) {
  const out = new Map();
  if (!Array.isArray(stageMaps) || !stageMaps.length || typeof resolveScheduleFileSignedUrl !== 'function') return out;
  const targets = stageMaps.filter(sm => sm && typeof isSupabaseStorageScheduleFile === 'function' && isSupabaseStorageScheduleFile(sm));
  if (!targets.length) return out;
  await Promise.all(targets.map(async sm => {
    try {
      const signed = await resolveScheduleFileSignedUrl(sm, 300);
      if (signed && sm.id) out.set(sm.id, signed);
    } catch (_) {}
  }));
  return out;
}

function stripPrintAtRulesForPreview(cssHtml) {
  const src = String(cssHtml || '');
  if (!src) return '';
  let out = '';
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const m = rest.match(/^@(?:page|media\s+print)\b/);
    if (m) {
      const openIdx = src.indexOf('{', i);
      if (openIdx === -1) break;
      let depth = 1;
      let j = openIdx + 1;
      while (j < src.length && depth > 0) {
        const ch = src[j];
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        j += 1;
      }
      i = j;
      continue;
    }
    out += src[i];
    i += 1;
  }
  return out;
}

/**
 * プログラム進行表の自動時刻計算
 * - 開演時刻から 演奏時間＋転換時間 を積算し、各行の開始・終了予定時刻を算出
 * - timeMode === 'manual' の行はその時刻に固定し、以降をそこから再計算
 * - 各部（part）の開始/終了予定・曲数・演奏合計、および終演予定を返す
 */
function computeConcertProgramSchedule(program) {
  const norm = normalizeConcertProgram(program);
  let cursorSec = parseConcertHmToSec(norm.startTime);
  if (cursorSec === null) cursorSec = 13 * 3600 + 30 * 60;

  let totalPerfSec = 0;
  let totalChangeoverSec = 0;
  let autoOrderNo = 0;
  const rows = [];
  const partMap = new Map();

  for (let i = 0; i < norm.items.length; i++) {
    const it = norm.items[i];
    if (it.timeMode === 'manual' && it.manualTime) {
      const mSec = parseConcertHmToSec(it.manualTime);
      if (mSec !== null) cursorSec = mSec;
    }
    const startSec = cursorSec;
    const durSec = it.rowType === 'ending' ? 0 : Math.max(0, it.durationSec);
    const chgSec = it.rowType === 'item' ? Math.max(0, it.changeoverSec) : 0;
    const endSec = startSec + durSec;
    const nextSec = endSec + chgSec;

    if (it.rowType === 'item') {
      autoOrderNo += 1;
      totalPerfSec += durSec;
      totalChangeoverSec += chgSec;
    }

    const computedOrder = it.orderLabel
      || (it.rowType === 'break' ? '休憩'
        : (it.rowType === 'ending' ? '終演'
          : (it.rowType === 'action' ? '進行' : String(autoOrderNo))));

    const row = {
      ...it,
      computedOrder,
      startSec,
      endSec,
      startHm: fmtConcertSecToHm(startSec),
      endHm: fmtConcertSecToHm(endSec),
      durationLabel: fmtConcertDurationSec(durSec),
      changeoverLabel: fmtConcertDurationSec(chgSec)
    };
    rows.push(row);

    if ((it.rowType === 'item' || it.rowType === 'action') && it.part) {
      const existing = partMap.get(it.part);
      if (!existing) {
        // 開演前・休憩明け前の「1ベル」進行行は部の開始時刻に含めない（本ベル・入場から開始）
        if (!isConcertBell1Action(it)) {
          partMap.set(it.part, {
            part: it.part,
            startSec,
            startHm: row.startHm,
            endSec,
            endHm: row.endHm,
            count: it.rowType === 'item' ? 1 : 0,
            perfSec: it.rowType === 'item' ? durSec : 0,
            changeoverSec: it.rowType === 'item' ? chgSec : 0,
            conductors: (it.rowType === 'item' && it.conductor) ? [it.conductor] : []
          });
        }
      } else {
        existing.endSec = endSec;
        existing.endHm = row.endHm;
        if (it.rowType === 'item') {
          existing.count += 1;
          existing.perfSec += durSec;
          existing.changeoverSec += chgSec;
          if (it.conductor && !existing.conductors.includes(it.conductor)) {
            existing.conductors.push(it.conductor);
          }
        }
      }
    }

    cursorSec = nextSec;
  }

  const endingRow = rows.find(r => r.rowType === 'ending');
  const lastRow = rows.length ? rows[rows.length - 1] : null;
  const endingSec = endingRow ? endingRow.startSec : (lastRow ? lastRow.endSec : cursorSec);

  return {
    startTime: norm.startTime,
    rows,
    partSummaries: Array.from(partMap.values()).filter(ps => ps.count > 0),
    endingSec,
    endingHm: fmtConcertSecToHm(endingSec),
    totalPerfSec,
    totalChangeoverSec,
    totalDurationLabel: fmtConcertDurationSec(totalPerfSec)
  };
}

/**
 * プログラム進行表の各部・休憩・ベル・終演から、進行表（timeline）用の行配列を生成
 * - プログラム内に「1ベル」進行行がある場合はその時刻を採用（二重3分前引き防止）
 * - 各部の開始時刻は本ベル・入場（partSummaries.startHm）を採用
 * - ロビー演奏・アンコールには「本ベル」を付けず、ロビー演奏の場所はホワイエ・ロビーに設定
 */
function buildConcertTimelineRowsFromProgram(program, venueName = '') {
  const calc = computeConcertProgramSchedule(program);
  if (!calc.rows.length) return [];
  const hallPlace = venueName ? `${venueName} ホール` : 'ホール';
  const lobbyPlace = venueName ? `${venueName} ホワイエ・ロビー` : 'ホワイエ・ロビー';
  const mkSyncId = suffix => `dst_psync_${suffix}`;
  const out = [];

  const firstItemIdx = calc.rows.findIndex(r => r.rowType === 'item');
  const preOpenRows = firstItemIdx >= 0 ? calc.rows.slice(0, firstItemIdx) : calc.rows;
  const explicitOpenBell = preOpenRows.find(r => isConcertBell1Action(r));
  const firstStageStartSec = calc.partSummaries[0]?.startSec ?? calc.rows[0].startSec;
  const openBellHm = explicitOpenBell ? explicitOpenBell.startHm : fmtConcertSecToHm(firstStageStartSec - 3 * 60);

  out.push({
    id: mkSyncId('bell_open'),
    time: openBellHm,
    endTime: '',
    title: '1ベル（開演3分前アナウンス）',
    place: hallPlace,
    staff: 'アナウンス係',
    note: '',
    kind: 'bell',
    branches: []
  });

  const seenParts = new Set();
  let stagePartSeq = 0;

  for (let i = 0; i < calc.rows.length; i++) {
    const r = calc.rows[i];
    if ((r.rowType === 'item' || (r.rowType === 'action' && !isConcertBell1Action(r))) && r.part) {
      const partKey = r.part || '本番';
      if (!seenParts.has(partKey)) {
        const ps = calc.partSummaries.find(p => p.part === partKey);
        if (ps) {
          seenParts.add(partKey);
          const isLobby = isConcertLobbyPart(partKey);
          const isEncore = isConcertEncorePart(partKey);
          if (!isLobby && !isEncore) stagePartSeq += 1;
          const title = (isLobby || isEncore)
            ? `【${partKey}】`
            : `${stagePartSeq === 1 ? '開演・本ベル ' : '本ベル '}【${partKey}】`;
          const conds = Array.isArray(ps.conductors) && ps.conductors.length
            ? ps.conductors
            : (r.conductor ? [r.conductor] : []);
          out.push({
            id: mkSyncId(`part_${seenParts.size}`),
            time: ps.startHm,
            endTime: ps.endHm,
            title,
            place: isLobby ? lobbyPlace : hallPlace,
            staff: conds.length ? `指揮：${conds.join('・')}` : '',
            note: `${ps.count}曲（演奏計 ${fmtConcertDurationSec(ps.perfSec)}）`,
            kind: 'stage',
            branches: []
          });
        }
      }
    } else if (r.rowType === 'break') {
      out.push({
        id: mkSyncId(`brk_${i}`),
        time: r.startHm,
        endTime: r.endHm,
        title: `${r.title || '休憩'}${r.durationSec ? `（${Math.round(r.durationSec / 60)}分）` : ''}`,
        place: 'ホワイエ・客席',
        staff: 'ドアマン・受付',
        note: '',
        kind: 'break',
        branches: []
      });
      // 休憩直後〜次の曲までの間に明示的な1ベル進行行があるか確認
      let explicitBrkBell = null;
      for (let j = i + 1; j < calc.rows.length; j++) {
        const nr = calc.rows[j];
        if (nr.rowType === 'item' || nr.rowType === 'break' || nr.rowType === 'ending') break;
        if (isConcertBell1Action(nr)) { explicitBrkBell = nr; break; }
      }
      if (explicitBrkBell || r.durationSec >= 5 * 60) {
        out.push({
          id: mkSyncId(`bell_brk_${i}`),
          time: explicitBrkBell ? explicitBrkBell.startHm : fmtConcertSecToHm(r.endSec - 3 * 60),
          endTime: '',
          title: '1ベル（休憩終了3分前）',
          place: hallPlace,
          staff: 'アナウンス係',
          note: '',
          kind: 'bell',
          branches: []
        });
      }
    } else if (r.rowType === 'ending') {
      out.push({
        id: mkSyncId('ending'),
        time: r.startHm,
        endTime: '',
        title: r.title || '終演・お見送り',
        place: 'ホワイエ',
        staff: '全員',
        note: '',
        kind: 'gather',
        branches: []
      });
    }
  }

  // 終演行がプログラムに無かった場合は自動終演行を追加
  if (!calc.rows.some(r => r.rowType === 'ending')) {
    out.push({
      id: mkSyncId('ending_auto'),
      time: calc.endingHm,
      endTime: '',
      title: '終演・お見送り',
      place: 'ホワイエ',
      staff: '全員',
      note: '',
      kind: 'gather',
      branches: []
    });
  }

  return out;
}

/**
 * タイムライン行がプログラムからの自動反映行かどうか判定（旧バージョンで生成された行も含む）
 */
function isProgramSyncedTimelineRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (Array.isArray(row.branches) && row.branches.length > 0) return false;
  const id = String(row.id || '');
  if (id.startsWith('dst_psync_') || id.startsWith('dst_prog_')) return true;
  const t = String(row.title || '').trim();
  if (/^[1１]ベル（(?:開演|休憩終了)/.test(t)) return true;
  if (/^(?:開演・)?本ベル\s*【.+】$/.test(t)) return true;
  if (/^【.+】$/.test(t) && row.kind === 'stage' && /曲（演奏計/.test(String(row.note || ''))) return true;
  if (/^休憩（\d+分）$/.test(t) && (row.kind === 'break' || String(row.place || '').includes('ホワイエ'))) return true;
  if (t === '終演・お見送り' && row.kind === 'gather' && (row.staff === '全員' || row.place === 'ホワイエ')) return true;
  return false;
}

function getUniqueProgramTimelineSlotKey(row) {
  if (!row || typeof row !== 'object') return '';
  if (Array.isArray(row.branches) && row.branches.length > 0) return '';
  const t = String(row.title || '').trim();
  if (/^[1１]ベル（開演/.test(t)) return 'pslot::bell_open';
  const mBell = t.match(/^(?:開演・)?本ベル\s*【(.+)】$/);
  if (mBell) return `pslot::part::${mBell[1].trim()}`;
  const mPart = t.match(/^【(.+)】$/);
  if (mPart && row.kind === 'stage') return `pslot::part::${mPart[1].trim()}`;
  if (t === '終演・お見送り' && row.kind === 'gather') return 'pslot::ending';
  return '';
}

/**
 * タイムラインの重複行を除去（完全一致行およびプログラム再反映でダブった旧時刻行を最新優先で統合）
 */
function dedupeConcertTimelineRows(timeline) {
  if (!Array.isArray(timeline) || timeline.length <= 1) return Array.isArray(timeline) ? [...timeline] : [];
  // 同一の固有スロット（例: 開演・本ベル【第1部】）が複数ある場合は後ろ（より新しい反映結果）を残す
  const lastSlotIndex = new Map();
  timeline.forEach((r, idx) => {
    const sk = getUniqueProgramTimelineSlotKey(r);
    if (sk) lastSlotIndex.set(sk, idx);
  });

  const seenExact = new Set();
  const out = [];
  timeline.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;
    const sk = getUniqueProgramTimelineSlotKey(r);
    if (sk && lastSlotIndex.get(sk) !== idx) return;

    const hasBrs = Array.isArray(r.branches) && r.branches.length > 0;
    if (!hasBrs) {
      const exactKey = [
        String(r.time || '').trim(),
        String(r.endTime || '').trim(),
        String(r.title || '').trim(),
        String(r.place || '').trim(),
        String(r.kind || '').trim()
      ].join('||');
      if (seenExact.has(exactKey)) return;
      seenExact.add(exactKey);
    }
    out.push(r);
  });
  return out;
}

function hasDuplicateConcertTimelineRows(timeline) {
  if (!Array.isArray(timeline) || timeline.length <= 1) return false;
  return dedupeConcertTimelineRows(timeline).length < timeline.length;
}

/**
 * 既存の進行表（集合・リハ・搬入・解散などの手動行）を残したまま、プログラム由来の行だけを上書き更新する
 */
function mergeProgramIntoConcertTimeline(existingTimeline, program, venueName = '') {
  const generated = buildConcertTimelineRowsFromProgram(program, venueName);
  const existingArr = Array.isArray(existingTimeline) ? existingTimeline : [];
  // 再反映時に置換される同期行の当日チェック(checks)をスロットキー単位で退避して引き継ぐ
  const savedChecksBySlot = new Map();
  existingArr.forEach(r => {
    if (!isProgramSyncedTimelineRow(r)) return;
    if (!Array.isArray(r.checks) || !r.checks.length) return;
    const sk = getUniqueProgramTimelineSlotKey(r) || `pslot::title::${String(r.title || '').trim()}`;
    const prev = savedChecksBySlot.get(sk) || [];
    savedChecksBySlot.set(sk, [...prev, ...r.checks.map(c => ({ ...c }))]);
  });
  const mergedGenerated = generated.map(r => {
    const sk = getUniqueProgramTimelineSlotKey(r) || `pslot::title::${String(r.title || '').trim()}`;
    const preserved = savedChecksBySlot.get(sk);
    if (!preserved || !preserved.length) return r;
    const existingChkIds = new Set((Array.isArray(r.checks) ? r.checks : []).map(c => String(c?.id || '')));
    const mergedChecks = [...(Array.isArray(r.checks) ? r.checks : [])];
    preserved.forEach(c => {
      if (!c?.id || !existingChkIds.has(String(c.id))) mergedChecks.push(c);
    });
    return { ...r, checks: mergedChecks };
  });
  const manualKept = dedupeConcertTimelineRows(
    existingArr.filter(r => !isProgramSyncedTimelineRow(r))
  );
  const combined = [...manualKept, ...mergedGenerated].map((r, idx) => ({ r, idx }));
  combined.sort((a, b) => {
    const sa = parseConcertHmToSec(a.r.time) ?? 999999;
    const sb = parseConcertHmToSec(b.r.time) ?? 999999;
    if (sa !== sb) return sa - sb;
    return a.idx - b.idx;
  });
  return combined.map(x => x.r);
}

/**
 * 早朝誤入力（例: 05:30＝午前5:30）を午後（17:30）等へ一括シフト補正する
 */
function shiftConcertProgramHours(program, deltaHours = 12) {
  const norm = normalizeConcertProgram(program);
  const deltaSec = Math.round(Number(deltaHours) || 0) * 3600;
  const shiftHm = hm => {
    const sec = parseConcertHmToSec(hm);
    if (sec === null) return hm;
    const next = sec + deltaSec;
    if (next < 0 || next > 29 * 3600 + 59 * 60) return hm;
    return fmtConcertSecToHm(next);
  };
  return {
    startTime: shiftHm(norm.startTime),
    items: norm.items.map(it => ({
      ...it,
      manualTime: (it.timeMode === 'manual' && it.manualTime) ? shiftHm(it.manualTime) : it.manualTime,
      stageSetup: cloneConcertStageSetup(it.stageSetup)
    }))
  };
}

// ----------------------------------------------------------------------------
// 1.5 係分担連動ヘルパー（係プルダウン・重複チェック・係別時間割抽出）
// ----------------------------------------------------------------------------
function getConcertRoleNames(roles) {
  const list = normalizeConcertRoles(roles);
  const seen = new Set();
  const out = [];
  list.forEach(r => {
    const name = String(r.name || '').trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push(name);
  });
  return out;
}

function normalizeRoleTokenForMatch(raw) {
  return String(raw || '')
    .replace(/[\s　]+/g, '')
    .replace(/係$/g, '')
    .toLowerCase();
}

function isConcertOtherAssignee(raw) {
  const text = String(raw || '').trim();
  if (!text) return false;
  const normalized = text.replace(/[（(][^）)]*[）)]/g, '').trim();
  const tokens = normalized.split(/[・、,\/＆&\s　＋+]+/).map(s => s.trim()).filter(Boolean);
  return tokens.some(tk => /^(?:その他|そのほか)(?:の?係|全員|メンバー)?$|^(?:残り|それ以外|他メンバー|他の係)$/i.test(tk));
}

function matchAssigneeToConcertRoles(assigneeText, roles) {
  const text = String(assigneeText || '').trim();
  const roleNames = getConcertRoleNames(roles);
  if (!text) return { isAll: false, matchedRoleNames: [] };
  const tokens = text.split(/[・、,\/＆&\s　＋+]+/).map(s => s.trim()).filter(Boolean);
  const isAll = tokens.some(tk => /^(全員|部員全員|全体|みんな)$/i.test(tk));
  const matched = [];
  const seen = new Set();
  roleNames.forEach(rn => {
    const rnNorm = normalizeRoleTokenForMatch(rn);
    if (!rnNorm) return;
    const hit = tokens.some(tk => {
      const tkNorm = normalizeRoleTokenForMatch(tk);
      if (!tkNorm) return false;
      return tkNorm === rnNorm || tk === rn;
    }) || text === rn;
    if (hit && !seen.has(rn)) {
      seen.add(rn);
      matched.push(rn);
    }
  });
  return { isAll, matchedRoleNames: matched };
}

function getConcertRoleMemberMap(roles) {
  const list = normalizeConcertRoles(roles);
  const map = new Map();
  list.forEach(r => {
    const rn = String(r.name || '').trim();
    if (!rn) return;
    const memSet = new Set();
    (Array.isArray(r.shifts) ? r.shifts : []).forEach(sh => {
      const names = resolveConcertShiftMembers(sh).displayNames;
      names.forEach(m => {
        const clean = String(m || '').trim();
        if (clean) memSet.add(clean);
      });
    });
    map.set(rn, memSet);
  });
  return map;
}

/**
 * 進行表の同時刻帯（重なる別行または同一行の別分岐）における係・兼任メンバーの重複を検出
 */
function detectConcertRoleConflicts(timeline, roles) {
  const rows = Array.isArray(timeline) ? timeline : [];
  const normRoles = normalizeConcertRoles(roles);
  const roleNames = getConcertRoleNames(normRoles);
  if (!rows.length || !roleNames.length) return [];

  const roleMembers = getConcertRoleMemberMap(normRoles);
  const slots = [];

  const collectRoleNames = texts => {
    const set = new Set();
    texts.forEach(t => {
      const m = matchAssigneeToConcertRoles(t, normRoles);
      m.matchedRoleNames.forEach(rn => {
        if (isConcertOtherAssignee(rn)) return;
        set.add(rn);
      });
    });
    return Array.from(set);
  };

  rows.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const sSec = parseConcertHmToSec(row.time);
    if (sSec === null) return;
    const rawESec = parseConcertHmToSec(row.endTime);
    const eSec = (rawESec !== null && rawESec > sSec) ? rawESec : (sSec + 60);
    const timeLabel = `${row.time}${row.endTime ? `〜${row.endTime}` : ''}`;
    const brs = Array.isArray(row.branches) ? row.branches : [];

    if (brs.length > 0) {
      brs.forEach((br, bIdx) => {
        const texts = [br.groupLabel, ...(Array.isArray(br.checks) ? br.checks.map(c => c.assignee) : [])];
        const rns = collectRoleNames(texts);
        if (!rns.length) return;
        slots.push({
          rowIdx: rIdx,
          branchIdx: bIdx,
          startSec: sSec,
          endSec: eSec,
          timeLabel,
          title: `【${br.groupLabel || `分岐${bIdx + 1}`}】${br.title || '別行動'}`,
          roleNames: rns
        });
      });
    } else {
      const texts = [row.staff, ...(Array.isArray(row.checks) ? row.checks.map(c => c.assignee) : [])];
      const rns = collectRoleNames(texts);
      if (!rns.length) return;
      slots.push({
        rowIdx: rIdx,
        branchIdx: -1,
        startSec: sSec,
        endSec: eSec,
        timeLabel,
        title: row.title || `行#${rIdx + 1}`,
        roleNames: rns
      });
    }
  });

  const conflicts = [];
  const seenKeys = new Set();

  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      const sameRowBranches = a.rowIdx === b.rowIdx && a.branchIdx !== b.branchIdx;
      const timeOverlap = a.startSec < b.endSec && b.startSec < a.endSec;
      if (!sameRowBranches && !timeOverlap) continue;

      const overlapStart = Math.max(a.startSec, b.startSec);
      const overlapEnd = Math.min(a.endSec, b.endSec);
      const rangeStr = overlapEnd > overlapStart + 60
        ? `${fmtConcertSecToHm(overlapStart)}〜${fmtConcertSecToHm(overlapEnd)}`
        : fmtConcertSecToHm(overlapStart);

      // 1) 同じ係の重複
      a.roleNames.forEach(rn => {
        if (!b.roleNames.includes(rn)) return;
        const key = `role::${rn}::${a.rowIdx}:${a.branchIdx}::${b.rowIdx}:${b.branchIdx}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        conflicts.push({
          type: 'role',
          label: rn,
          roleNames: [rn],
          timeRange: rangeStr,
          items: [a.title, b.title]
        });
      });

      // 2) 異なる係どうしの兼任メンバー重複
      a.roleNames.forEach(rnA => {
        const memA = roleMembers.get(rnA);
        if (!memA || !memA.size) return;
        b.roleNames.forEach(rnB => {
          if (rnA === rnB) return;
          const memB = roleMembers.get(rnB);
          if (!memB || !memB.size) return;
          const shared = [...memA].filter(m => memB.has(m));
          if (!shared.length) return;
          const pairKey = [rnA, rnB].sort().join('+');
          const key = `member::${pairKey}::${a.rowIdx}:${a.branchIdx}::${b.rowIdx}:${b.branchIdx}`;
          if (seenKeys.has(key)) return;
          seenKeys.add(key);
          conflicts.push({
            type: 'member',
            label: `${shared.join('・')}（${rnA} × ${rnB}）`,
            roleNames: [rnA, rnB],
            members: shared,
            timeRange: rangeStr,
            items: [a.title, b.title]
          });
        });
      });
    }
  }

  return conflicts;
}

/**
 * 指定した係専用の時系列タイムテーブル行を抽出（係集合＋進行表＋進行内タスク＋プログラム進行行）
 */
function buildConcertRoleTimetableEntries(ds, roleName) {
  const targetRole = String(roleName || '').trim();
  if (!ds || !targetRole) return [];
  const normRoles = normalizeConcertRoles(ds.roles);
  const entries = [];

  // 1) 進行表（timeline）＋進行内タスク（集合時刻も進行表から自動導出）
  const tl = dedupeConcertTimelineRows(Array.isArray(ds.timeline) ? ds.timeline : []);
  tl.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const sSec = parseConcertHmToSec(row.time) ?? (999900 + rIdx);
    const brs = Array.isArray(row.branches) ? row.branches : [];
    if (brs.length > 0) {
      const hasDirectNonOther = brs.some(br => {
        if (isConcertOtherAssignee(br.groupLabel)) return false;
        if (matchAssigneeToConcertRoles(br.groupLabel, normRoles).matchedRoleNames.includes(targetRole)) return true;
        return (Array.isArray(br.checks) ? br.checks : []).some(c =>
          matchAssigneeToConcertRoles(c.assignee, normRoles).matchedRoleNames.includes(targetRole)
        );
      });
      brs.forEach(br => {
        const brIsOther = isConcertOtherAssignee(br.groupLabel);
        const brMatch = matchAssigneeToConcertRoles(br.groupLabel, normRoles);
        const brDirect = !brIsOther && brMatch.matchedRoleNames.includes(targetRole);
        const brAll = brMatch.isAll;
        const brOtherHit = brIsOther && !hasDirectNonOther;
        const matchedChecks = (Array.isArray(br.checks) ? br.checks : []).filter(c => {
          const cm = matchAssigneeToConcertRoles(c.assignee, normRoles);
          return cm.matchedRoleNames.includes(targetRole)
            || cm.isAll
            || (brDirect && !String(c.assignee || '').trim())
            || (brOtherHit && (!String(c.assignee || '').trim() || isConcertOtherAssignee(c.assignee)));
        });
        if (!brDirect && !brAll && !brOtherHit && !matchedChecks.length) return;
        const hasDirectChk = matchedChecks.some(c => matchAssigneeToConcertRoles(c.assignee, normRoles).matchedRoleNames.includes(targetRole));
        entries.push({
          sortSec: sSec,
          time: row.time || '',
          endTime: row.endTime || '',
          category: (brDirect || hasDirectChk) ? 'direct' : 'all',
          badge: (brDirect || hasDirectChk) ? '担当' : (brOtherHit ? 'その他' : '全体'),
          title: `【${br.groupLabel}】${br.title || ''}`,
          place: br.place || '',
          note: br.note || '',
          checks: matchedChecks
        });
      });
      return;
    }

    const stMatch = matchAssigneeToConcertRoles(row.staff, normRoles);
    const rowDirect = stMatch.matchedRoleNames.includes(targetRole);
    const rowAll = stMatch.isAll;
    const matchedChecks = (Array.isArray(row.checks) ? row.checks : []).filter(c => {
      const cm = matchAssigneeToConcertRoles(c.assignee, normRoles);
      return cm.matchedRoleNames.includes(targetRole) || cm.isAll || (rowDirect && !String(c.assignee || '').trim());
    });
    const isContextStage = row.kind === 'stage' || row.kind === 'break';

    if (!rowDirect && !rowAll && !matchedChecks.length && !isContextStage) return;
    const hasDirectCheck = matchedChecks.some(c => matchAssigneeToConcertRoles(c.assignee, normRoles).matchedRoleNames.includes(targetRole));
    entries.push({
      sortSec: sSec,
      time: row.time || '',
      endTime: row.endTime || '',
      category: (rowDirect || hasDirectCheck) ? 'direct' : (rowAll ? 'all' : 'context'),
      badge: (rowDirect || hasDirectCheck) ? '担当' : (row.kind === 'stage' ? '本番' : (row.kind === 'break' ? '休憩' : '全体')),
      title: row.title || '',
      place: row.place || '',
      note: [row.staff && !rowDirect ? `担当:${row.staff}` : '', row.note || ''].filter(Boolean).join(' ／ '),
      checks: matchedChecks
    });
  });

  // 3) プログラム進行表内の細かい進行行（rowType === 'action'）
  const progCalc = computeConcertProgramSchedule(ds.program);
  progCalc.rows.forEach((pr, pIdx) => {
    if (!pr || pr.rowType !== 'action') return;
    const am = matchAssigneeToConcertRoles(pr.actor, normRoles);
    const actDirect = am.matchedRoleNames.includes(targetRole);
    if (!actDirect && !am.isAll) return;
    const route = (pr.moveFrom || pr.moveTo) ? `動線：${pr.moveFrom || '—'} → ${pr.moveTo || '—'}` : '';
    entries.push({
      sortSec: (pr.startSec ?? (999900 + pIdx)) + 0.5,
      time: pr.startHm || '',
      endTime: '',
      category: actDirect ? 'direct' : 'all',
      badge: actDirect ? '舞台進行' : '全体進行',
      title: `${pr.part ? `[${pr.part}] ` : ''}${pr.title || '進行'}`,
      place: route,
      note: pr.cue || '',
      checks: []
    });
  });

  entries.sort((a, b) => a.sortSec - b.sortSec);
  return entries;
}

/**
 * シフトの memberIds / guestMembers / 旧 members を名簿と突合して正規化
 */
function resolveConcertShiftMembers(shift, selectableMembers = null) {
  const catalog = Array.isArray(selectableMembers) ? selectableMembers : getConcertSelectableMembers();
  const byId = new Map(catalog.map(m => [String(m.id), m]));
  const byName = new Map();
  catalog.forEach(m => {
    const key = String(m.name || '').trim();
    if (key && !byName.has(key)) byName.set(key, m);
  });

  const ids = [];
  const seenIds = new Set();
  const guests = [];
  const seenGuests = new Set();

  const rawIds = Array.isArray(shift?.memberIds) ? shift.memberIds : [];
  const rawGuests = Array.isArray(shift?.guestMembers) ? shift.guestMembers : [];
  const rawMembers = Array.isArray(shift?.members) ? shift.members : [];

  rawIds.forEach(rawId => {
    const id = String(rawId || '').trim();
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    ids.push(id);
  });

  if (rawIds.length > 0 || rawGuests.length > 0) {
    rawGuests.forEach(g => {
      const name = String(g || '').trim();
      if (!name || seenGuests.has(name)) return;
      seenGuests.add(name);
      guests.push(name);
    });
  } else {
    // 旧データ互換：members 文字列配列から名簿一致を自動ID紐づけ
    rawMembers.forEach(nameRaw => {
      const name = String(nameRaw || '').trim();
      if (!name) return;
      const hit = byName.get(name);
      if (hit && hit.id) {
        if (!seenIds.has(hit.id)) {
          seenIds.add(hit.id);
          ids.push(hit.id);
        }
      } else if (!seenGuests.has(name)) {
        seenGuests.add(name);
        guests.push(name);
      }
    });
  }

  const displayNames = [];
  const seenNames = new Set();
  ids.forEach(id => {
    const hit = byId.get(id);
    const resolved = hit?.name
      || (typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(id, '') : '')
      || '';
    const clean = String(resolved || '').trim();
    if (clean && !seenNames.has(clean)) {
      seenNames.add(clean);
      displayNames.push(clean);
    }
  });
  guests.forEach(name => {
    if (name && !seenNames.has(name)) {
      seenNames.add(name);
      displayNames.push(name);
    }
  });

  return { memberIds: ids, guestMembers: guests, displayNames };
}

/**
 * 進行表（timeline）から指定係にリンクされた当日タスク（checks）を時系列順で抽出
 */
function collectConcertRoleLinkedChecks(timeline, roles, roleName) {
  const targetRole = String(roleName || '').trim();
  if (!targetRole) return [];
  const normRoles = normalizeConcertRoles(roles);
  const rows = Array.isArray(timeline) ? timeline : [];
  const out = [];

  rows.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const sSec = parseConcertHmToSec(row.time) ?? (999900 + rIdx);
    const brs = Array.isArray(row.branches) ? row.branches : [];
    if (brs.length > 0) {
      brs.forEach((br, bIdx) => {
        const brDirect = matchAssigneeToConcertRoles(br.groupLabel, normRoles).matchedRoleNames.includes(targetRole);
        (Array.isArray(br.checks) ? br.checks : []).forEach((chk, cIdx) => {
          if (!chk || !String(chk.text || '').trim()) return;
          const cm = matchAssigneeToConcertRoles(chk.assignee, normRoles);
          const hit = cm.matchedRoleNames.includes(targetRole) || (brDirect && !String(chk.assignee || '').trim());
          if (!hit) return;
          out.push({
            sortSec: sSec + bIdx * 0.01 + cIdx * 0.0001,
            rowId: String(row.id || ''),
            branchId: String(br.id || ''),
            checkId: String(chk.id || ''),
            time: String(row.time || '').trim(),
            endTime: String(row.endTime || '').trim(),
            rowTitle: String(br.title || '').trim(),
            parentTitle: String(row.title || '').trim(),
            groupLabel: String(br.groupLabel || '').trim(),
            text: String(chk.text || '').trim(),
            assignee: String(chk.assignee || '').trim(),
            done: Boolean(chk.done),
            doneBy: String(chk.doneBy || '').trim(),
            doneAt: String(chk.doneAt || '').trim()
          });
        });
      });
      return;
    }

    const rowDirect = matchAssigneeToConcertRoles(row.staff, normRoles).matchedRoleNames.includes(targetRole);
    (Array.isArray(row.checks) ? row.checks : []).forEach((chk, cIdx) => {
      if (!chk || !String(chk.text || '').trim()) return;
      const cm = matchAssigneeToConcertRoles(chk.assignee, normRoles);
      const hit = cm.matchedRoleNames.includes(targetRole) || (rowDirect && !String(chk.assignee || '').trim());
      if (!hit) return;
      out.push({
        sortSec: sSec + cIdx * 0.0001,
        rowId: String(row.id || ''),
        branchId: '',
        checkId: String(chk.id || ''),
        time: String(row.time || '').trim(),
        endTime: String(row.endTime || '').trim(),
        rowTitle: String(row.title || '').trim(),
        groupLabel: '',
        text: String(chk.text || '').trim(),
        assignee: String(chk.assignee || '').trim(),
        done: Boolean(chk.done),
        doneBy: String(chk.doneBy || '').trim(),
        doneAt: String(chk.doneAt || '').trim()
      });
    });
  });

  out.sort((a, b) => a.sortSec - b.sortSec);
  return out;
}

/**
 * プログラム進行表から係分担表へ連動すべき項目（舞台転換・司会・ステマネ等）を時刻付きで抽出
 * - 舞台設営の差分は次曲の開始時刻ではなく、直前の「舞台転換」行への統合・休憩行への紐付け・曲間タイミングで出力
 * - ロビー演奏などステージ外区分（isConcertLobbyPart）は設営差分抽出の対象外
 * - 見出しは常に「進行内容 または 曲番. 曲名」に統一し、対象(actor)は係名と異なる場合のみ補足表示
 */
function collectConcertProgramRoleEntries(progCalc, roleName, allRoles = []) {
  const target = String(roleName || '').trim();
  const rows = Array.isArray(progCalc?.rows) ? progCalc.rows : [];
  if (!target || !rows.length) return [];

  const isStageMgr = /ステージマネージャー|ステマネ/.test(target);
  const isStageChange = !isStageMgr && /舞台転換|舞台|ステージ/.test(target);
  const isMcRole = /司会|アナウンス|MC|影アナ/i.test(target);
  const isPureMcRole = /司会|MC/i.test(target) && !/アナウンス|影アナ/.test(target);
  const isPureAnnounceRole = /アナウンス|影アナ/.test(target) && !/司会|MC/i.test(target);
  const roleList = Array.isArray(allRoles) ? allRoles : [];
  const hasSeparateMcRole = roleList.some(r => /司会|MC/i.test(String(r?.name || '')) && !/アナウンス|影アナ/.test(String(r?.name || '')));
  const hasSeparateAnnounceRole = roleList.some(r => /アナウンス|影アナ/.test(String(r?.name || '')) && !/司会|MC/i.test(String(r?.name || '')));
  const normTarget = normalizeRoleTokenForMatch(target);

  const isStageChangeActionRow = (row) => {
    if (!row || row.rowType !== 'action') return false;
    const comb = `${String(row.actor || '').trim()} ${String(row.title || '').trim()}`;
    return /舞台転換|転換|設営|ピアノ|ひな壇|譜面台/.test(comb);
  };

  // Pass 1 (舞台転換用): ステージ上の連続する曲間の設営差分を算出し、直前の転換行／休憩行／曲間へ紐付け
  const mergedActionDiffs = new Map(); // actionRowIdx -> string[]
  const breakChangeovers = new Map();  // breakRowIdx -> Array<{ time, title, text }>
  const betweenSongChangeovers = new Map(); // songRowIdx -> Array<{ time, title, text }>

  if (isStageChange) {
    let prevSongIdx = -1;
    let prevSetup = null;

    rows.forEach((r, idx) => {
      if (!r || r.rowType !== 'item') return;
      // ロビー演奏などホール舞台外のセクションは設営差分抽出の対象外
      if (isConcertLobbyPart(r.part)) return;

      const st = r.stageSetup || {};
      const diffs = [];
      if (prevSetup) {
        if (String(prevSetup.riser || '') !== String(st.riser || '') && st.riser) diffs.push(st.riser);
        if (String(prevSetup.pianoLid || '') !== String(st.pianoLid || '') && st.pianoLid) {
          diffs.push(st.pianoLid === 'ピアノなし' ? 'ピアノなし' : `蓋:${st.pianoLid}`);
        }
        if (Boolean(prevSetup.pianoStand) !== Boolean(st.pianoStand)) diffs.push(st.pianoStand ? 'Pf譜面台あり' : 'Pf譜面台撤去');
        if (Boolean(prevSetup.pageTurnChair) !== Boolean(st.pageTurnChair)) diffs.push(st.pageTurnChair ? '譜めくり椅子あり' : '譜めくり椅子撤去');
        if (String(prevSetup.soloStand || '') !== String(st.soloStand || '') && st.soloStand) diffs.push(`譜面台:${st.soloStand}`);
        if (String(prevSetup.mic || '') !== String(st.mic || '') && st.mic) diffs.push(`マイク:${st.mic}`);
      }
      const prevSong = prevSongIdx >= 0 ? rows[prevSongIdx] : null;
      const curSongLabel = `${r.computedOrder ? `${r.computedOrder}. ` : ''}${String(r.title || '').trim()}`;
      const chgMemo = String(r.changeoverMemo || '').trim();

      if (diffs.length > 0 && prevSongIdx >= 0) {
        let targetActionIdx = -1;
        let targetBreakIdx = -1;
        for (let j = idx - 1; j > prevSongIdx; j--) {
          const mid = rows[j];
          if (!mid) continue;
          if (targetActionIdx < 0 && isStageChangeActionRow(mid)) {
            targetActionIdx = j;
            break;
          }
          if (targetBreakIdx < 0 && mid.rowType === 'break') {
            targetBreakIdx = j;
          }
        }

        const diffText = `設営変更：${diffs.join(' / ')}`;
        if (targetActionIdx >= 0) {
          const arr = mergedActionDiffs.get(targetActionIdx) || [];
          arr.push(diffText);
          mergedActionDiffs.set(targetActionIdx, arr);
        } else if (targetBreakIdx >= 0) {
          const brk = rows[targetBreakIdx];
          const brkStart = normalizeConcertPrintHm(brk.startHm || '');
          const prevEnd = normalizeConcertPrintHm(prevSong?.endHm || '');
          const timeStr = (prevEnd && brkStart && prevEnd !== brkStart) ? `${prevEnd}〜${brkStart}` : (brkStart || prevEnd);
          const arr = breakChangeovers.get(targetBreakIdx) || [];
          arr.push({
            time: timeStr,
            title: `${String(brk.title || '休憩').trim()}中の舞台転換（次：${curSongLabel}）`,
            text: diffText
          });
          breakChangeovers.set(targetBreakIdx, arr);
        } else {
          const prevEnd = normalizeConcertPrintHm(prevSong?.endHm || '');
          const curStart = normalizeConcertPrintHm(r.startHm || '');
          const timeStr = (prevEnd && curStart && prevEnd !== curStart) ? `${prevEnd}〜${curStart}` : (prevEnd || curStart);
          const detailBits = [];
          if (chgMemo) detailBits.push(`転換：${chgMemo}`);
          detailBits.push(diffText);
          const arr = betweenSongChangeovers.get(idx) || [];
          arr.push({
            time: timeStr,
            title: `曲間転換（次：${curSongLabel}）`,
            text: detailBits.join(' ／ '),
            consumedMemo: Boolean(chgMemo)
          });
          betweenSongChangeovers.set(idx, arr);
        }
      }

      if (chgMemo) {
        const existingBetween = betweenSongChangeovers.get(idx) || [];
        const alreadyConsumed = existingBetween.some(x => x.consumedMemo);
        if (!alreadyConsumed) {
          const memoTime = normalizeConcertPrintHm(r.endHm || r.startHm || '');
          existingBetween.push({
            time: memoTime,
            title: `${curSongLabel} 転換`,
            text: `転換：${chgMemo}`
          });
          betweenSongChangeovers.set(idx, existingBetween);
        }
      }

      prevSongIdx = idx;
      prevSetup = {
        riser: st.riser || '',
        pianoLid: st.pianoLid || '',
        pianoStand: Boolean(st.pianoStand),
        pageTurnChair: Boolean(st.pageTurnChair),
        soloStand: st.soloStand || '',
        mic: st.mic || ''
      };
    });
  }

  // Pass 2: 時系列順にエントリを出力
  const out = [];
  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;
    const hm = normalizeConcertPrintHm(r.startHm || '');

    if (r.rowType === 'break') {
      const brkItems = breakChangeovers.get(idx);
      if (brkItems && brkItems.length) {
        brkItems.forEach((bi, bIdx) => {
          out.push({
            key: `prog_brk_${idx}_${bIdx}`,
            time: bi.time,
            roleTag: '',
            title: bi.title,
            subject: '',
            text: bi.text
          });
        });
      }
      return;
    }

    if (r.rowType === 'item') {
      const btwItems = betweenSongChangeovers.get(idx);
      if (btwItems && btwItems.length) {
        btwItems.forEach((bi, bIdx) => {
          out.push({
            key: `prog_item_${idx}_${bIdx}`,
            time: bi.time,
            roleTag: '',
            title: bi.title,
            subject: '',
            text: bi.text
          });
        });
      }
      return;
    }

    if (r.rowType === 'action') {
      const actor = String(r.actor || '').trim();
      const rawTitle = String(r.title || '').trim() || '進行';
      const combined = `${actor} ${rawTitle}`;
      const normActor = normalizeRoleTokenForMatch(actor);
      const directActorHit = Boolean(normTarget && normActor && (normActor.includes(normTarget) || normTarget.includes(normActor)));
      const actorHasMc = /司会|MC/i.test(actor);
      const isMainBell = /本ベル/.test(rawTitle) && !/[1１]ベル/.test(rawTitle);
      const isShadowAnnounce = /影アナ|アナウンス|[1１]ベル|開演前|終演後|場内放送|注意事項/.test(combined)
        || (/(?:^|[^本])ベル/.test(combined) && !isMainBell);
      const isStageMc = /司会|MC|曲紹介|挨拶|あいさつ|トーク|インタビュー/i.test(combined);

      let hit = directActorHit
        || (isStageChange && isStageChangeActionRow(r))
        || (isMcRole && (isShadowAnnounce || isStageMc))
        || (isStageMgr && /ステマネ|ステージマネージャー|進行|合図|キュー|ベル|開演|終演/.test(combined));

      // 司会とアナウンス・影アナが別係として定義されている場合は相互に分離
      if (hit && !directActorHit) {
        if (isPureMcRole && hasSeparateAnnounceRole && isShadowAnnounce && !isStageMc) hit = false;
        if (isPureAnnounceRole && hasSeparateMcRole && isStageMc && !isShadowAnnounce) hit = false;
      }

      if (!hit) return;

      let roleTag = '';
      if (isMcRole) {
        if (actorHasMc) roleTag = '司会';
        else if (isStageMc && !isShadowAnnounce) roleTag = '司会';
        else if (isShadowAnnounce) roleTag = '影アナ';
      }

      let displayTitle = rawTitle;
      if (isStageMgr && /^(?:[1１]ベル|本ベル|ベル)$/.test(rawTitle)) {
        displayTitle = `${rawTitle}（進行・合図）`;
      } else if (isMcRole && /^(?:[1１]ベル|本ベル|ベル)$/.test(rawTitle)) {
        displayTitle = `${rawTitle}（アナウンス実施）`;
      }

      const subject = (actor && normActor !== normTarget && actor !== rawTitle) ? actor : '';
      const mergedDiffs = isStageChange ? (mergedActionDiffs.get(idx) || []) : [];
      const route = (r.moveFrom && r.moveTo && r.moveFrom !== r.moveTo)
        ? `${r.moveFrom}→${r.moveTo}`
        : (r.moveTo || r.moveFrom || '');
      const detailBits = [
        subject ? `対象: ${subject}` : '',
        ...mergedDiffs,
        route,
        r.cue ? `きっかけ:${r.cue}` : ''
      ].filter(Boolean);

      out.push({
        key: `prog_act_${idx}`,
        time: hm,
        roleTag,
        title: displayTitle,
        subject,
        text: detailBits.join(' ／ ')
      });
    }
  });
  return out;
}

/**
 * 進行表（timeline）からどの登録係にも紐づかなかったタスク（「その他」・未分類等）を抽出
 */
function collectConcertUnassignedChecks(timeline, roles) {
  const normRoles = normalizeConcertRoles(roles);
  const rows = Array.isArray(timeline) ? timeline : [];
  const out = [];

  rows.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const sSec = parseConcertHmToSec(row.time) ?? (999900 + rIdx);
    const brs = Array.isArray(row.branches) ? row.branches : [];
    if (brs.length > 0) {
      brs.forEach((br, bIdx) => {
        const brMatched = matchAssigneeToConcertRoles(br.groupLabel, normRoles).matchedRoleNames;
        (Array.isArray(br.checks) ? br.checks : []).forEach((chk, cIdx) => {
          if (!chk || !String(chk.text || '').trim()) return;
          const rawAssignee = String(chk.assignee || '').trim();
          const cm = matchAssigneeToConcertRoles(rawAssignee, normRoles);
          const assignedToAnyRole = cm.matchedRoleNames.length > 0 || (!rawAssignee && brMatched.length > 0);
          if (assignedToAnyRole) return;
          out.push({
            sortSec: sSec + bIdx * 0.01 + cIdx * 0.0001,
            rowId: String(row.id || ''),
            branchId: String(br.id || ''),
            checkId: String(chk.id || ''),
            time: String(row.time || '').trim(),
            endTime: String(row.endTime || '').trim(),
            rowTitle: String(br.title || '').trim(),
            parentTitle: String(row.title || '').trim(),
            groupLabel: String(br.groupLabel || '').trim(),
            text: String(chk.text || '').trim(),
            assignee: rawAssignee || String(br.groupLabel || '').trim(),
            done: Boolean(chk.done)
          });
        });
      });
      return;
    }

    const rowMatched = matchAssigneeToConcertRoles(row.staff, normRoles).matchedRoleNames;
    (Array.isArray(row.checks) ? row.checks : []).forEach((chk, cIdx) => {
      if (!chk || !String(chk.text || '').trim()) return;
      const rawAssignee = String(chk.assignee || '').trim();
      const cm = matchAssigneeToConcertRoles(rawAssignee, normRoles);
      const assignedToAnyRole = cm.matchedRoleNames.length > 0 || (!rawAssignee && rowMatched.length > 0);
      if (assignedToAnyRole) return;
      out.push({
        sortSec: sSec + cIdx * 0.0001,
        rowId: String(row.id || ''),
        branchId: '',
        checkId: String(chk.id || ''),
        time: String(row.time || '').trim(),
        endTime: String(row.endTime || '').trim(),
        rowTitle: String(row.title || '').trim(),
        groupLabel: '',
        text: String(chk.text || '').trim(),
        assignee: rawAssignee || String(row.staff || '').trim(),
        done: Boolean(chk.done)
      });
    });
  });

  out.sort((a, b) => a.sortSec - b.sortSec);
  return out;
}

/**
 * 係分担表の連動タスク見出しを整形する（自係名重複・「別行動」・他係連結文字列を除去）
 */
function formatConcertRoleSlotTitle(groupLabel, rawTitle, roleName = '') {
  const grp = String(groupLabel || '').trim();
  const role = String(roleName || '').trim();
  let t = String(rawTitle || '').trim();
  if (!t) return '';
  // 万一「係A:〇〇 / 係B:△△」の結合文字列が残っていた場合は自係・grp部分のみ抽出
  if (/[\/／]/.test(t) && /[:：]/.test(t)) {
    const segs = t.split(/\s*[\/／]\s*/).map(s => s.trim()).filter(Boolean);
    const targetNorms = [role, grp].map(normalizeRoleTokenForMatch).filter(Boolean);
    const matchedSeg = segs.find(seg => {
      const idx = seg.search(/[:：]/);
      if (idx <= 0) return false;
      const head = normalizeRoleTokenForMatch(seg.slice(0, idx));
      return head && targetNorms.includes(head);
    });
    if (matchedSeg) {
      const idx = matchedSeg.search(/[:：]/);
      t = matchedSeg.slice(idx + 1).trim();
    } else {
      t = '';
    }
  }
  if (!t || /^(?:別行動|その他|—|-)$/.test(t)) return '';
  const tNorm = normalizeRoleTokenForMatch(t);
  const gNorm = normalizeRoleTokenForMatch(grp);
  const rNorm = normalizeRoleTokenForMatch(role);
  if (tNorm && ((gNorm && tNorm === gNorm) || (rNorm && tNorm === rNorm))) return '';
  return t;
}

/**
 * 係にリンクされた当日タスクを進行表の時間帯（行・分岐）ごとにブロック分けする
 */
function groupConcertRoleLinkedChecksBySlot(linkedChecks, roleName = '') {
  const list = Array.isArray(linkedChecks) ? linkedChecks : [];
  const map = new Map();
  list.forEach(lc => {
    if (!lc || typeof lc !== 'object') return;
    const rowId = String(lc.rowId || '');
    const branchId = String(lc.branchId || '');
    const key = `${rowId}::${branchId}`;
    let grp = map.get(key);
    if (!grp) {
      const time = String(lc.time || '').trim();
      const endTime = String(lc.endTime || '').trim();
      const timeLabel = time ? (endTime ? `${time}〜${endTime}` : time) : '時刻未定';
      const groupLabel = String(lc.groupLabel || '').trim();
      const cleanedTitle = formatConcertRoleSlotTitle(groupLabel, lc.rowTitle, roleName)
        || formatConcertRoleSlotTitle(groupLabel, lc.parentTitle, roleName);
      const slotTitle = cleanedTitle;
      grp = {
        key,
        rowId,
        branchId,
        time,
        endTime,
        timeLabel,
        groupLabel,
        rowTitle: cleanedTitle,
        slotTitle,
        checks: []
      };
      map.set(key, grp);
    }
    grp.checks.push(lc);
  });
  return Array.from(map.values());
}

/**
 * 係カードから当日タスクを追加する際の、進行表行・分岐プルダウン候補を作成
 */
function listConcertTimelineTaskTargets(timeline) {
  const rows = Array.isArray(timeline) ? timeline : [];
  const targets = [];
  rows.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const tLabel = `${row.time || '時刻未設定'}${row.endTime ? `〜${row.endTime}` : ''}`;
    const brs = Array.isArray(row.branches) ? row.branches : [];
    if (brs.length > 0) {
      brs.forEach((br, bIdx) => {
        targets.push({
          value: `${row.id}::${br.id}`,
          rowId: String(row.id || ''),
          branchId: String(br.id || ''),
          label: `${tLabel} 【${br.groupLabel || `分岐${bIdx + 1}`}】${br.title || '別行動'}`
        });
      });
    } else {
      targets.push({
        value: `${row.id}::`,
        rowId: String(row.id || ''),
        branchId: '',
        label: `${tLabel} ${row.title || `行#${rIdx + 1}`}`
      });
    }
  });
  return targets;
}

/**
 * 係分担表に割り当てられている全生徒（および外部メンバー）を一覧集計
 */
function getConcertAssignedMembers(ds, selectableMembers = null) {
  const catalog = Array.isArray(selectableMembers) ? selectableMembers : getConcertSelectableMembers();
  const byId = new Map(catalog.map(m => [String(m.id), m]));
  const normRoles = normalizeConcertRoles(ds?.roles);
  const map = new Map();

  const ensureEntry = (key, info) => {
    if (!map.has(key)) {
      map.set(key, {
        key,
        memberId: info.memberId || '',
        name: info.name || '',
        part: info.part || '',
        gen: info.gen || '',
        roleAssignments: []
      });
    }
    return map.get(key);
  };

  normRoles.forEach(r => {
    const roleName = String(r.name || '').trim();
    if (!roleName) return;
    (Array.isArray(r.shifts) ? r.shifts : []).forEach(sh => {
      const resolved = resolveConcertShiftMembers(sh, catalog);
      resolved.memberIds.forEach(id => {
        const cat = byId.get(id);
        const name = cat?.name
          || (typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(id, '') : '')
          || '';
        if (!name) return;
        const entry = ensureEntry(`id:${id}`, { memberId: id, name, part: cat?.part || '', gen: cat?.gen || '' });
        const dup = entry.roleAssignments.some(a => a.roleName === roleName && a.shiftLabel === sh.label);
        if (!dup) entry.roleAssignments.push({ roleName, shiftLabel: sh.label, roleObj: r });
      });
      resolved.guestMembers.forEach(gName => {
        const clean = String(gName || '').trim();
        if (!clean) return;
        const entry = ensureEntry(`name:${clean}`, { memberId: '', name: clean, part: '', gen: '' });
        const dup = entry.roleAssignments.some(a => a.roleName === roleName && a.shiftLabel === sh.label);
        if (!dup) entry.roleAssignments.push({ roleName, shiftLabel: sh.label, roleObj: r });
      });
    });
  });

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

/**
 * 指定した生徒専用の時系列個人予定表を自動集計（複数係の兼任・全体進行・当日タスクを1本に統合）
 */
function buildConcertMemberTimetableEntries(ds, memberKeyOrObj, selectableMembers = null) {
  if (!ds) return { memberName: '', memberId: '', key: '', part: '', gen: '', roleAssignments: [], roleDetails: [], entries: [] };
  const catalog = Array.isArray(selectableMembers) ? selectableMembers : getConcertSelectableMembers();
  const assigned = getConcertAssignedMembers(ds, catalog);
  let target = null;

  if (memberKeyOrObj && typeof memberKeyOrObj === 'object') {
    target = assigned.find(m => m.key === memberKeyOrObj.key) || memberKeyOrObj;
  } else {
    const rawKey = String(memberKeyOrObj || '').trim();
    target = assigned.find(m => m.key === rawKey || m.memberId === rawKey || m.name === rawKey) || null;
    if (!target && rawKey) {
      const cleanId = rawKey.startsWith('id:') ? rawKey.slice(3) : rawKey;
      const cat = catalog.find(m => String(m.id) === cleanId || m.name === rawKey);
      if (cat) {
        target = { key: `id:${cat.id}`, memberId: cat.id, name: cat.name, part: cat.part || '', gen: cat.gen || '', roleAssignments: [] };
      } else {
        target = { key: `name:${rawKey}`, memberId: '', name: rawKey, part: '', gen: '', roleAssignments: [] };
      }
    }
  }
  if (!target || !target.name) {
    return { memberName: '', memberId: '', key: '', part: '', gen: '', roleAssignments: [], roleDetails: [], entries: [] };
  }

  const normRoles = normalizeConcertRoles(ds.roles);
  const myRoleNames = [...new Set((target.roleAssignments || []).map(a => a.roleName).filter(Boolean))];
  const myRoleSet = new Set(myRoleNames);
  const myNameNorm = String(target.name || '').replace(/[\s　]+/g, '');
  const myGenClean = String(target.gen || '').trim();
  const myGenNum = (myGenClean.match(/^(\d+)/) || [])[1] || '';
  const roleDetails = myRoleNames
    .map(rn => normRoles.find(r => r.name === rn))
    .filter(Boolean);

  const matchMyRoles = text => {
    const rawText = String(text || '').trim();
    const m = matchAssigneeToConcertRoles(rawText, normRoles);
    const mine = m.matchedRoleNames.filter(rn => myRoleSet.has(rn));
    const tNorm = rawText.replace(/[\s　]+/g, '');
    const tokens = rawText ? rawText.split(/[・、,\/＆&\s　＋+]+/).map(s => s.trim()).filter(Boolean) : [];
    const directByName = Boolean(myNameNorm && tNorm && tokens.some(tk => tk.replace(/[\s　]+/g, '') === myNameNorm));
    let directByGen = false;
    if (myGenNum && rawText) {
      directByGen = tokens.some(tk => {
        const gm = tk.match(/^(\d+)期(?:生)?$/);
        return Boolean(gm && gm[1] === myGenNum);
      });
    }
    const tags = directByGen ? [...new Set([...mine, myGenClean])] : mine;
    return { isAll: m.isAll, myRoles: tags, isDirect: mine.length > 0 || directByName || directByGen };
  };

  const entries = [];

  // 1) 進行表（timeline）＋進行内タスク（係ごとの集合時刻も進行表から自動導出）
  const tl = dedupeConcertTimelineRows(Array.isArray(ds.timeline) ? ds.timeline : []);
  tl.forEach((row, rIdx) => {
    if (!row || typeof row !== 'object') return;
    const sSec = parseConcertHmToSec(row.time) ?? (999900 + rIdx);
    const brs = Array.isArray(row.branches) ? row.branches : [];
    if (brs.length > 0) {
      const hasDirectNonOther = brs.some(br => {
        if (isConcertOtherAssignee(br.groupLabel)) return false;
        if (matchMyRoles(br.groupLabel).isDirect) return true;
        return (Array.isArray(br.checks) ? br.checks : []).some(c => matchMyRoles(c.assignee).isDirect);
      });
      brs.forEach((br, bIdx) => {
        const brIsOther = isConcertOtherAssignee(br.groupLabel);
        const brMatch = matchMyRoles(br.groupLabel);
        const brDirect = !brIsOther && brMatch.isDirect;
        const brOtherHit = brIsOther && !hasDirectNonOther;
        const matchedChecks = (Array.isArray(br.checks) ? br.checks : []).filter(c => {
          const cm = matchMyRoles(c.assignee);
          const cIsOther = isConcertOtherAssignee(c.assignee);
          return (!cIsOther && cm.isDirect)
            || cm.isAll
            || (brDirect && !String(c.assignee || '').trim())
            || (brOtherHit && (!String(c.assignee || '').trim() || cIsOther));
        });
        const hasDirectChk = matchedChecks.some(c => !isConcertOtherAssignee(c.assignee) && matchMyRoles(c.assignee).isDirect);
        if (!brDirect && !brMatch.isAll && !brOtherHit && !matchedChecks.length) return;
        const roleTags = [...new Set([
          ...(brDirect ? brMatch.myRoles : []),
          ...matchedChecks.flatMap(c => (isConcertOtherAssignee(c.assignee) ? [] : matchMyRoles(c.assignee).myRoles))
        ])];
        entries.push({
          sortSec: sSec + bIdx * 0.01,
          time: row.time || '',
          endTime: row.endTime || '',
          category: (brDirect || hasDirectChk) ? 'direct' : 'all',
          badge: (brDirect || hasDirectChk) ? (roleTags[0] || '担当') : (brOtherHit ? 'その他' : '全体'),
          roleTags,
          title: `【${br.groupLabel}】${br.title || ''}`,
          place: br.place || '',
          note: br.note || '',
          checks: matchedChecks
        });
      });
      return;
    }

    const stMatch = matchMyRoles(row.staff);
    const matchedChecks = (Array.isArray(row.checks) ? row.checks : []).filter(c => {
      const cm = matchMyRoles(c.assignee);
      return cm.isDirect || cm.isAll || (stMatch.isDirect && !String(c.assignee || '').trim());
    });
    const hasDirectChk = matchedChecks.some(c => matchMyRoles(c.assignee).isDirect);
    const isContextRow = row.kind === 'stage' || row.kind === 'break' || !String(row.staff || '').trim();
    if (!stMatch.isDirect && !stMatch.isAll && !matchedChecks.length && !isContextRow) return;

    const roleTags = [...new Set([
      ...stMatch.myRoles,
      ...matchedChecks.flatMap(c => matchMyRoles(c.assignee).myRoles)
    ])];
    const isDirect = stMatch.isDirect || hasDirectChk;
    entries.push({
      sortSec: sSec,
      time: row.time || '',
      endTime: row.endTime || '',
      category: isDirect ? 'direct' : (stMatch.isAll || !String(row.staff || '').trim() ? 'all' : 'context'),
      badge: isDirect ? (roleTags[0] || '担当') : (row.kind === 'stage' ? '本番' : (row.kind === 'break' ? '休憩' : '全体')),
      roleTags,
      title: row.title || '',
      place: row.place || '',
      note: [row.staff && !isDirect ? `担当:${row.staff}` : '', row.note || ''].filter(Boolean).join(' ／ '),
      checks: matchedChecks
    });
  });

  // 3) プログラム進行表の細かい進行行（action）
  const progCalc = computeConcertProgramSchedule(ds.program);
  progCalc.rows.forEach((pr, pIdx) => {
    if (!pr || pr.rowType !== 'action') return;
    const am = matchMyRoles(pr.actor);
    if (!am.isDirect && !am.isAll) return;
    const route = (pr.moveFrom || pr.moveTo) ? `動線：${pr.moveFrom || '—'} → ${pr.moveTo || '—'}` : '';
    entries.push({
      sortSec: (pr.startSec ?? (999900 + pIdx)) + 0.5,
      time: pr.startHm || '',
      endTime: '',
      category: am.isDirect ? 'direct' : 'all',
      badge: am.isDirect ? (am.myRoles[0] || '舞台進行') : '全体進行',
      roleTags: am.myRoles,
      title: `${pr.part ? `[${pr.part}] ` : ''}${pr.title || '進行'}`,
      place: route,
      note: pr.cue || '',
      checks: []
    });
  });

  entries.sort((a, b) => a.sortSec - b.sortSec);
  return {
    key: target.key,
    memberId: target.memberId || '',
    memberName: target.name,
    part: target.part || '',
    gen: target.gen || '',
    roleAssignments: target.roleAssignments || [],
    roleDetails,
    entries
  };
}

/**
 * 現役部員に存在する学年（期）グループ一覧を昇順で取得（例: ['7期', '8期', '9期']）
 */
function getConcertSelectableGenerations(selectableMembers = null) {
  const catalog = Array.isArray(selectableMembers) ? selectableMembers : getConcertSelectableMembers();
  const seen = new Set();
  const out = [];
  catalog.forEach(m => {
    const g = String(m?.gen || '').trim();
    if (!g || seen.has(g)) return;
    seen.add(g);
    out.push(g);
  });
  return out.sort((a, b) => {
    const na = Number((a.match(/^(\d+)/) || [])[1]);
    const nb = Number((b.match(/^(\d+)/) || [])[1]);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.localeCompare(b, 'ja');
  });
}

/**
 * 係分担表（draft.roles）に任意の係・外部グループ（例：卒業生）を追加（既存重複はスキップ）
 */
function ensureConcertRoleInDraft(draft, roleName, opts = {}) {
  if (!draft || typeof draft !== 'object') return { created: false, role: null };
  const cleanName = String(roleName || '').trim();
  if (!cleanName) return { created: false, role: null };
  if (!Array.isArray(draft.roles)) draft.roles = [];
  const normKey = normalizeRoleTokenForMatch(cleanName);
  const existing = draft.roles.find(r => {
    const rn = String(r?.name || '').trim();
    return rn === cleanName || (normKey && normalizeRoleTokenForMatch(rn) === normKey);
  });
  if (existing) return { created: false, role: existing };
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const role = {
    id: mkId('cr'),
    name: cleanName,
    gatherTime: String(opts.gatherTime || '').trim(),
    gatherPlace: String(opts.gatherPlace || '').trim(),
    gatherNote: String(opts.gatherNote || '').trim(),
    teacher: String(opts.teacher || '').trim(),
    prepTasks: String(opts.prepTasks || '').trim(),
    showTasks: String(opts.showTasks || '').trim(),
    cleanupTasks: String(opts.cleanupTasks || '').trim(),
    shifts: [{
      id: mkId('cs'),
      label: String(opts.shiftLabel || '担当者').trim() || '担当者',
      memberIds: [],
      guestMembers: [],
      members: []
    }]
  };
  draft.roles.push(role);
  return { created: true, role };
}

/**
 * 係分担・学年（期）プルダウン＋自由入力フォールバック共通HTML
 * - inputCls で指定した <input> が常に正規値を保持するため、既存のDOM同期コードと完全互換
 */
function renderConcertRolePickerHTML({
  inputCls = '',
  value = '',
  roleNames = [],
  generationNames = null,
  placeholder = '👤 担当・係・学年（任意）',
  allowAll = true,
  allowOther = true,
  allowCreateRole = true,
  compact = false,
  inputStyle = '',
  ariaLabel = '担当・係・学年'
} = {}) {
  const val = String(value || '').trim();
  const list = Array.isArray(roleNames) ? roleNames.filter(Boolean) : [];
  const genList = Array.isArray(generationNames)
    ? generationNames.filter(Boolean)
    : getConcertSelectableGenerations();
  const padCls = compact ? 'px-2 py-1 text-[10px] rounded-lg' : 'px-2.5 py-1.5 text-[11px] rounded-xl';
  if (!list.length && !genList.length && !allowCreateRole && !allowOther) {
    return `<input type="text" value="${esc(val)}" placeholder="${esc(placeholder)}" aria-label="${esc(ariaLabel)}" ${inputStyle ? `style="${inputStyle}"` : ''} class="${esc(inputCls)} w-full min-w-0 ${padCls} bg-white border border-slate-200">`;
  }
  const presetValues = [
    ...(allowAll ? ['全員'] : []),
    ...(allowOther ? ['その他'] : []),
    ...list,
    ...genList
  ];
  const isPreset = !val || presetValues.includes(val);
  const selVal = isPreset ? val : '__custom__';
  return `
    <div data-role-picker="1" class="flex flex-col gap-1 w-full min-w-0">
      <select data-role-picker-sel="1" aria-label="${esc(ariaLabel)}"
        class="w-full min-w-0 ${padCls} bg-white border ${val ? 'border-indigo-300 text-indigo-950 font-extrabold' : 'border-slate-200 text-slate-700 font-bold'}">
        <option value="" ${selVal === '' ? 'selected' : ''}>${esc(placeholder)}</option>
        ${allowAll ? `<option value="全員" ${selVal === '全員' ? 'selected' : ''}>👥 全員</option>` : ''}
        ${allowOther ? `<option value="その他" ${selVal === 'その他' ? 'selected' : ''}>🔹 その他（他の係以外）</option>` : ''}
        ${list.length ? `<optgroup label="🏷️ 係">${list.map(rn => `<option value="${esc(rn)}" ${selVal === rn ? 'selected' : ''}>🏷️ ${esc(rn)}</option>`).join('')}</optgroup>` : ''}
        ${genList.length ? `<optgroup label="🎓 学年（期）">${genList.map(gn => `<option value="${esc(gn)}" ${selVal === gn ? 'selected' : ''}>🎓 ${esc(gn)}</option>`).join('')}</optgroup>` : ''}
        ${allowCreateRole ? '<option value="__create_role__">✨ ＋新しい係・グループを作成...</option>' : ''}
        <option value="__custom__" ${selVal === '__custom__' ? 'selected' : ''}>✏️ 自由入力...</option>
      </select>
      <input type="text" data-role-picker-in="1" value="${esc(val)}" placeholder="自由入力（例：顧問 / 卒業生 / 7期・8期）"
        class="${esc(inputCls)} w-full min-w-0 ${padCls} bg-white border border-indigo-200 text-slate-900 font-bold ${isPreset ? 'hidden' : ''}">
    </div>
  `;
}

function bindConcertRolePickerEvents(root, onChange = null, onCreateRole = null) {
  if (!root) return;
  root.querySelectorAll('[data-role-picker="1"]').forEach(wrap => {
    const sel = wrap.querySelector('[data-role-picker-sel="1"]');
    const inp = wrap.querySelector('[data-role-picker-in="1"]');
    if (!sel || !inp || sel.dataset.rpBound) return;
    sel.dataset.rpBound = '1';
    sel.addEventListener('change', async () => {
      if (sel.value === '__create_role__') {
        const entered = await openPromptDialog({
          title: '新しい係・グループを作成',
          message: '例：卒業生 / 保護者 / 外部スタッフ / 撮影係',
          label: '係・グループ名',
          placeholder: '係・グループ名を入力',
          confirmLabel: '作成する',
          required: false,
          maxLength: 40
        });
        const clean = String(entered || '').trim();
        if (!clean) {
          const prev = String(inp.value || '').trim();
          const hasOpt = Array.from(sel.options).some(o => o.value === prev);
          sel.value = hasOpt ? prev : (prev ? '__custom__' : '');
          return;
        }
        inp.value = clean;
        inp.classList.add('hidden');
        if (typeof onCreateRole === 'function') {
          onCreateRole(clean);
        } else if (typeof onChange === 'function') {
          onChange();
        }
      } else if (sel.value === '__custom__') {
        inp.classList.remove('hidden');
        inp.focus();
        inp.select();
      } else {
        inp.value = sel.value;
        inp.classList.add('hidden');
        if (typeof onChange === 'function') onChange();
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 2. 合唱部 定期演奏会向け複数テンプレート（プログラム4種・係分担2種・積込）
// ----------------------------------------------------------------------------
const CONCERT_PROGRAM_TEMPLATE_CATALOG = [
  {
    key: 'standard_3part',
    label: '🎼 標準3部構成（定番）',
    desc: '第1部:合唱 ／ 第2部:企画・ポップス ／ 第3部:メインステージ ＋ アンコール'
  },
  {
    key: 'detailed_full',
    label: '🎯 細かい進行入りフル3部構成',
    desc: '1ベル・影アナ・入退場・司会MC・花束/挨拶・お見送りまで最初から組まれた詳細版'
  },
  {
    key: 'compact_2part',
    label: '✨ 2部構成（コンパクト・ミニ定演）',
    desc: '第1部:アカペラ・合唱曲 ／ 休憩 ／ 第2部:企画・愛唱曲ステージ ＋ アンコール'
  },
  {
    key: 'grand_4part',
    label: '🏛️ 4部構成（OBOG合同・大規模定演）',
    desc: '第1部:コンクール・古典 ／ 第2部:企画劇・ポップス ／ 第3部:OBOG合同 ／ 第4部:メイン組曲'
  }
];

function buildConcertProgramTemplateByKey(tplKey = 'standard_3part', ev = null) {
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const mkSetup = (pianoLid = '半開', pianoStand = true, pageTurnChair = false, riser = 'ひな壇3段', mic = '', memo = '') => ({
    pianoLid, pianoStand, pageTurnChair, riser, soloStand: '', mic, memo
  });
  const mkSong = (part, title, durSec, chgSec, setup) => ({
    id: mkId('cp'), rowType: 'item', part, orderLabel: '', title,
    composer: '', conductor: '', accompanist: '', actor: '', moveFrom: '', moveTo: '', cue: '',
    durationSec: durSec, changeoverSec: chgSec, changeoverMemo: '', timeMode: 'auto', manualTime: '',
    stageSetup: setup || mkSetup()
  });
  const mkAct = (part, title, actor, moveFrom, moveTo, durSec, cue = '') => ({
    id: mkId('cp'), rowType: 'action', part, orderLabel: '', title,
    composer: '', conductor: '', accompanist: '', actor, moveFrom, moveTo, cue,
    durationSec: durSec, changeoverSec: 0, changeoverMemo: '', timeMode: 'auto', manualTime: '',
    stageSetup: mkSetup('', false, false, '')
  });
  const mkBreak = (min = 15, title = '休憩') => ({
    id: mkId('cp'), rowType: 'break', part: '全体', orderLabel: '休憩', title,
    composer: '', conductor: '', accompanist: '', actor: '', moveFrom: '', moveTo: '', cue: '',
    durationSec: min * 60, changeoverSec: 0, changeoverMemo: '', timeMode: 'auto', manualTime: '',
    stageSetup: mkSetup('', false, false, '')
  });
  const mkEnding = (title = '終演・お見送り') => ({
    id: mkId('cp'), rowType: 'ending', part: '全体', orderLabel: '終演', title,
    composer: '', conductor: '', accompanist: '', actor: '', moveFrom: '', moveTo: '', cue: '',
    durationSec: 0, changeoverSec: 0, changeoverMemo: '', timeMode: 'auto', manualTime: '',
    stageSetup: mkSetup('', false, false, '')
  });

  if (ev) {
    const imported = extractEventSongsForProgram(ev);
    if (imported.length) return { startTime: '13:30', items: imported };
  }

  if (tplKey === 'compact_2part') {
    return {
      startTime: '14:00',
      items: [
        mkSong('第1部', 'オープニング・アカペラ曲', 180, 30, mkSetup('ピアノなし', false, false, 'ひな壇3段')),
        mkSong('第1部', '混声/女声合唱ステージ 1曲目', 240, 30, mkSetup('半開', true, false, 'ひな壇3段')),
        mkSong('第1部', '混声/女声合唱ステージ 2曲目', 300, 30, mkSetup('半開', true, true, 'ひな壇3段')),
        mkBreak(15),
        mkSong('第2部', '企画・ポップスステージ 1曲目', 240, 45, mkSetup('全開', true, false, '平舞台', 'MC用2本')),
        mkSong('第2部', '企画・ポップスステージ 2曲目', 300, 45, mkSetup('全開', true, false, 'ひな壇3段', 'MC用1本')),
        mkSong('第2部', 'フィナーレ合唱曲', 330, 30, mkSetup('全開', true, true, 'ひな壇3段')),
        mkSong('アンコール', 'アンコール（全体合唱）', 240, 0, mkSetup('全開', true, false, 'ひな壇3段')),
        mkEnding()
      ]
    };
  }

  if (tplKey === 'grand_4part') {
    return {
      startTime: '13:30',
      items: [
        mkSong('第1部', 'コンクール課題曲・アカペラステージ', 240, 30, mkSetup('ピアノなし', false, false, 'ひな壇3段')),
        mkSong('第1部', 'コンクール自由曲', 300, 40, mkSetup('全開', true, true, 'ひな壇3段')),
        mkBreak(10, '休憩①'),
        mkSong('第2部', '企画劇・ミュージカル/ポップス前半', 600, 45, mkSetup('半開', true, false, '平舞台', 'ワイヤレス2本')),
        mkSong('第2部', '企画劇・ポップス後半', 600, 60, mkSetup('半開', true, false, '平舞台', 'ワイヤレス2本')),
        mkBreak(15, '休憩②'),
        mkSong('第3部', 'OB・OG合同ステージ 1曲目', 270, 30, mkSetup('全開', true, true, 'ひな壇3段', '挨拶用1本')),
        mkSong('第3部', 'OB・OG合同ステージ 2曲目', 300, 60, mkSetup('全開', true, true, 'ひな壇3段')),
        mkSong('第4部', 'メイン合唱組曲 第1曲〜第2曲', 540, 20, mkSetup('全開', true, true, 'ひな壇3段')),
        mkSong('第4部', 'メイン合唱組曲 終曲', 420, 40, mkSetup('全開', true, true, 'ひな壇3段')),
        mkSong('アンコール', 'アンコール（部長挨拶・全体合唱）', 360, 0, mkSetup('全開', true, false, 'ひな壇3段', '挨拶用1本')),
        mkEnding()
      ]
    };
  }

  if (tplKey === 'detailed_full') {
    return {
      startTime: '13:27',
      items: [
        mkAct('第1部', '1ベル・開演前影アナ', 'アナウンス係', '下手袖', '袖マイク', 180, '開演3分前合図で影アナ開始'),
        mkAct('第1部', '本ベル・部員入場', '部員全員', '下手袖', 'ひな壇・立ち位置', 45, '客電半減→入場'),
        mkAct('第1部', '指揮者・伴奏者入場', '指揮者・伴奏者', '下手袖', '舞台中央・ピアノ', 20, '拍手で入場・一礼'),
        mkSong('第1部', '混声合唱ステージ 1曲目', 240, 25, mkSetup('半開', true, false, 'ひな壇3段')),
        mkSong('第1部', '混声合唱ステージ 2曲目', 300, 20, mkSetup('半開', true, true, 'ひな壇3段')),
        mkAct('第1部', '第1部終了・一礼・退場', '全員', '舞台上', '下手袖へ捌ける', 45, '指揮者→伴奏者→部員の順に下手へ捌ける'),
        mkBreak(10, '休憩①'),
        mkAct('第2部', '1ベル（休憩終了3分前）', 'アナウンス係', '下手袖', '袖マイク', 180, '扉閉め準備'),
        mkAct('第2部', '企画オープニングMC・入場', '企画係・部員', '下手/上手袖', '平舞台', 60, 'BGMきっかけ'),
        mkSong('第2部', '企画・ポップスステージ', 900, 45, mkSetup('全開', true, false, '平舞台', 'MC用2本', '企画転換あり')),
        mkAct('第2部', '第2部退場・ひな壇復帰転換', '舞台転換係', '下手袖', '舞台上→下手袖', 60, '客電点灯前にマイク回収'),
        mkBreak(15, '休憩②'),
        mkAct('第3部', '1ベル（休憩終了3分前）', 'アナウンス係', '下手袖', '袖マイク', 180, ''),
        mkAct('第3部', '部員・指揮者・伴奏者入場', '全員', '下手袖', 'ひな壇・定位置', 60, ''),
        mkSong('第3部', 'メイン合唱ステージ', 1200, 30, mkSetup('全開', true, true, 'ひな壇3段')),
        mkAct('アンコール', '部長挨拶・花束贈呈', '部長・代表', 'ひな壇', '舞台前方マイク', 180, '下手からマイク・花束出し'),
        mkSong('アンコール', 'アンコール（全体合唱）', 300, 0, mkSetup('全開', true, false, 'ひな壇3段')),
        mkAct('アンコール', '終演一礼・退場・終演影アナ', '全員・アナウンス係', '舞台上', '下手袖→ホワイエ移動', 60, '拍手の中退場→ホワイエお見送りへ'),
        mkEnding()
      ]
    };
  }

  return {
    startTime: '13:30',
    items: [
      mkSong('第1部', '混声合唱ステージ 1曲目', 240, 30, mkSetup('半開', true, false, 'ひな壇3段')),
      mkSong('第1部', '混声合唱ステージ 2曲目', 300, 30, mkSetup('半開', true, false, 'ひな壇3段')),
      mkBreak(10),
      mkSong('第2部', '企画・ポップスステージ', 900, 60, mkSetup('全開', true, false, '平舞台', 'MC用2本')),
      mkBreak(15),
      mkSong('第3部', 'メイン合唱ステージ', 1200, 60, mkSetup('全開', true, true, 'ひな壇3段')),
      mkSong('アンコール', 'アンコール（全体合唱）', 300, 0, mkSetup('全開', true, false, 'ひな壇3段')),
      mkEnding()
    ]
  };
}
window.CONCERT_PROGRAM_TEMPLATE_CATALOG = CONCERT_PROGRAM_TEMPLATE_CATALOG;
window.buildConcertProgramTemplateByKey = buildConcertProgramTemplateByKey;

function buildDefaultConcertProgramTemplate(ev) {
  return buildConcertProgramTemplateByKey('standard_3part', ev);
}

function extractEventSongsForProgram(ev, songPool = null, repPool = null) {
  if (!ev) return [];
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const allSongs = Array.isArray(songPool)
    ? songPool
    : [
        ...(Array.isArray(db?.songs) ? db.songs : []),
        ...(Array.isArray(db?.archivedSongs) ? db.archivedSongs : [])
      ];
  const repList = Array.isArray(repPool)
    ? repPool
    : (typeof getSongDatabaseList === 'function'
      ? getSongDatabaseList()
      : (Array.isArray(db?.songDatabase) ? db.songDatabase : []));
  const findSong = sid => allSongs.find(s => String(s.id) === String(sid)) || null;
  const normKey = s => String(s || '').replace(/[\s　]+/g, ' ').trim().toLowerCase();
  const findRep = s => {
    if (!s) return null;
    const attrs = (typeof getSongAttrs === 'function' && s.id) ? (getSongAttrs(s.id) || {}) : {};
    const repId = s.repertoireId || attrs.repertoireId || '';
    if (repId) {
      const hit = repList.find(r => String(r.id) === String(repId));
      if (hit) return hit;
    }
    const tk = normKey(s.title);
    return repList.find(r => normKey(r.title) === tk) || null;
  };
  const buildStageSetupForSong = (sObj, rep) => {
    const attrs = (typeof getSongAttrs === 'function' && sObj?.id) ? (getSongAttrs(sObj.id) || {}) : {};
    const accInfo = `${sObj?.accompaniment || ''} ${attrs.accompaniment || ''} ${rep?.accompaniment || ''} ${rep?.voicing || ''}`;
    const isAcap = /無伴奏|ア・?カペラ|a\s*cappella|伴奏なし|ピアノなし/i.test(accInfo);
    return {
      pianoLid: isAcap ? 'ピアノなし' : '半開',
      pianoStand: !isAcap,
      pageTurnChair: false,
      riser: 'ひな壇3段',
      soloStand: '',
      mic: '',
      memo: ''
    };
  };

  const items = [];
  const seenTitles = new Set();
  const pushSongItem = (sObj, rep, partName) => {
    const title = String(sObj?.title || '').trim();
    if (!title) return;
    seenTitles.add(normKey(title));
    const durSec = parseConcertDurationToSec(sObj?.duration || rep?.duration || '') || 240;
    items.push({
      id: mkId('cp'),
      rowType: 'item',
      part: partName || '第1部',
      orderLabel: '',
      title,
      composer: String(sObj?.composer || rep?.composer || ''),
      conductor: String(ev.conductor || ''),
      accompanist: String(ev.accompanist || ''),
      durationSec: durSec,
      changeoverSec: 30,
      changeoverMemo: '',
      timeMode: 'auto',
      manualTime: '',
      stageSetup: buildStageSetupForSong(sObj, rep)
    });
  };

  const stages = Array.isArray(ev.stages) && ev.stages.length ? ev.stages : null;
  let addedStageCount = 0;

  if (stages) {
    stages.forEach((st, stIdx) => {
      // events.js は st.label（および st.title）でステージ区分名を保持する
      const rawLabel = String(st?.label || st?.name || st?.title || '').trim();
      const partName = rawLabel || `第${stIdx + 1}部`;
      const sids = Array.isArray(st?.songIds) ? st.songIds : [];
      const resolved = sids.map(sid => findSong(sid)).filter(Boolean);
      if (!resolved.length) return;
      // アンコールやロビー演奏の前には自動休憩を挟まない
      if (addedStageCount > 0 && !isConcertLobbyPart(partName) && !isConcertEncorePart(partName)) {
        items.push({
          id: mkId('cp'), rowType: 'break', part: '全体', orderLabel: '休憩', title: '休憩',
          composer: '', conductor: '', accompanist: '', durationSec: 600, changeoverSec: 0,
          changeoverMemo: '', timeMode: 'auto', manualTime: '',
          stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
        });
      }
      resolved.forEach(sObj => pushSongItem(sObj, findRep(sObj), partName));
      addedStageCount += 1;
    });
  } else if (Array.isArray(ev.songIds) && ev.songIds.length) {
    ev.songIds.forEach(sid => {
      const sObj = findSong(sid);
      if (!sObj) return;
      pushSongItem(sObj, findRep(sObj), '第1部');
    });
  }

  if (Array.isArray(ev.manualSongs) && ev.manualSongs.length) {
    ev.manualSongs.forEach(ms => {
      const title = typeof ms === 'string' ? ms.trim() : String(ms?.title || '').trim();
      if (!title || seenTitles.has(normKey(title))) return;
      seenTitles.add(normKey(title));
      const msPart = (typeof ms === 'object' && ms?.part) ? String(ms.part).trim() : '第1部';
      const rep = repList.find(r => normKey(r.title) === normKey(title)) || null;
      items.push({
        id: mkId('cp'),
        rowType: 'item',
        part: msPart || '第1部',
        orderLabel: '',
        title,
        composer: (typeof ms === 'object' && ms?.composer) ? String(ms.composer) : String(rep?.composer || ''),
        conductor: String(ev.conductor || ''),
        accompanist: String(ev.accompanist || ''),
        durationSec: parseConcertDurationToSec(rep?.duration || '') || 240,
        changeoverSec: 30,
        changeoverMemo: '',
        timeMode: 'auto',
        manualTime: '',
        stageSetup: buildStageSetupForSong(typeof ms === 'object' ? ms : null, rep)
      });
    });
  }

  if (items.length) {
    // ロビー演奏が末尾ステージにある場合は、ロビー演奏の直前に終演・お見送り行を配置
    const firstLobbyIdx = items.findIndex(it => it.rowType === 'item' && isConcertLobbyPart(it.part));
    const endingItem = {
      id: mkId('cp'), rowType: 'ending', part: '全体', orderLabel: '終演', title: '終演・お見送り',
      composer: '', conductor: '', accompanist: '', durationSec: 0, changeoverSec: 0,
      changeoverMemo: '', timeMode: 'auto', manualTime: '',
      stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
    };
    if (firstLobbyIdx > 0) items.splice(firstLobbyIdx, 0, endingItem);
    else items.push(endingItem);
  }
  return items;
}

/**
 * 既存プログラムの入力済情報（演奏時間・指揮・伴奏・転換・設営・進行行）を活かして本番登録曲を統合
 * mode: 'append_missing' | 'sync_preserve' | 'replace'
 */
function mergeImportedSongsIntoProgram(existingItems, importedItems, mode = 'sync_preserve') {
  const cur = Array.isArray(existingItems) ? existingItems : [];
  const imp = Array.isArray(importedItems) ? importedItems : [];
  if (!cur.length || mode === 'replace') return imp.map(it => ({ ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) }));

  const normKey = s => String(s || '').replace(/[\s　]+/g, ' ').trim().toLowerCase();
  const curSongBuckets = new Map();
  cur.forEach(it => {
    if (!it || it.rowType !== 'item') return;
    const k = normKey(it.title);
    if (!k) return;
    if (!curSongBuckets.has(k)) curSongBuckets.set(k, []);
    curSongBuckets.get(k).push(it);
  });

  if (mode === 'append_missing') {
    const out = cur.map(it => ({ ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) }));
    const missing = imp.filter(it => it.rowType === 'item' && !curSongBuckets.has(normKey(it.title)));
    if (!missing.length) return out;
    const endIdx = out.findIndex(it => it.rowType === 'ending');
    const insertAt = endIdx >= 0 ? endIdx : out.length;
    out.splice(insertAt, 0, ...missing.map(it => ({ ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) })));
    return out;
  }

  // 'sync_preserve': 本番の部・曲順をベースにしつつ、同名曲の入力済み情報・複数休憩・細かい進行行（action）を保持
  const existingBreaks = cur.filter(x => x && x.rowType === 'break');
  let breakCursor = 0;
  const leadingActionsByPart = new Map();
  const trailingActionsBySongKey = new Map();
  const trailingActionsByPart = new Map();
  let lastSongKey = '';
  let lastPart = '';
  cur.forEach(it => {
    if (!it) return;
    if (it.rowType === 'item') {
      lastSongKey = normKey(it.title);
      lastPart = String(it.part || '');
      return;
    }
    if (it.rowType === 'action') {
      const copy = { ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) };
      if (lastSongKey) {
        if (!trailingActionsBySongKey.has(lastSongKey)) trailingActionsBySongKey.set(lastSongKey, []);
        trailingActionsBySongKey.get(lastSongKey).push(copy);
      } else if (it.part || lastPart) {
        const pk = String(it.part || lastPart);
        if (!leadingActionsByPart.has(pk)) leadingActionsByPart.set(pk, []);
        leadingActionsByPart.get(pk).push(copy);
      } else {
        const pk = '__global__';
        if (!trailingActionsByPart.has(pk)) trailingActionsByPart.set(pk, []);
        trailingActionsByPart.get(pk).push(copy);
      }
    }
  });
  const insertedLeadParts = new Set();
  const out = [];
  imp.forEach(it => {
    if (it.rowType !== 'item') {
      if (it.rowType === 'break') {
        const existingBreak = existingBreaks[breakCursor++] || null;
        if (existingBreak) {
          out.push({ ...it, durationSec: existingBreak.durationSec || it.durationSec, title: existingBreak.title || it.title });
          return;
        }
      }
      out.push({ ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) });
      return;
    }
    const pk = String(it.part || '');
    if (pk && !insertedLeadParts.has(pk) && leadingActionsByPart.has(pk)) {
      insertedLeadParts.add(pk);
      out.push(...leadingActionsByPart.get(pk));
    }
    const sk = normKey(it.title);
    const bucket = curSongBuckets.get(sk);
    const prev = bucket && bucket.length ? bucket.shift() : null;
    if (!prev) {
      out.push({ ...it, stageSetup: cloneConcertStageSetup(it.stageSetup) });
    } else {
      out.push({
        ...prev,
        part: it.part || prev.part,
        title: it.title || prev.title,
        composer: prev.composer || it.composer,
        conductor: prev.conductor || it.conductor,
        accompanist: prev.accompanist || it.accompanist,
        durationSec: prev.durationSec > 0 ? prev.durationSec : it.durationSec,
        changeoverSec: Number.isFinite(prev.changeoverSec) ? prev.changeoverSec : it.changeoverSec,
        changeoverMemo: prev.changeoverMemo || it.changeoverMemo || '',
        stageSetup: cloneConcertStageSetup(prev.stageSetup)
      });
    }
    if (sk && trailingActionsBySongKey.has(sk)) {
      out.push(...trailingActionsBySongKey.get(sk));
      trailingActionsBySongKey.delete(sk);
    }
  });
  trailingActionsBySongKey.forEach(arr => out.push(...arr));
  leadingActionsByPart.forEach((arr, pk) => { if (!insertedLeadParts.has(pk)) out.push(...arr); });
  trailingActionsByPart.forEach(arr => out.push(...arr));
  return out;
}

function buildDefaultConcertRolesTemplate(mode = 'standard_6') {
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const base6 = [
    {
      id: mkId('cr'), name: '受付', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□ホール入口にポスターを掲示する\n□受付机・椅子を設営する\n□プログラム・チラシの挟み込み確認\n□避難誘導経路をホールスタッフと確認する',
      showTasks: '【持ち物】筆記用具・付箋・はさみ・プログラム・アンケート・回収箱\n・プログラムを手渡しする\n・お花・差し入れ預かり時は付箋に宛先と氏名を記入してもらう',
      cleanupTasks: '□プログラム配布枚数から来場者数を集計\n□掲示ポスター・看板を回収\n□受付机・ゴミの片付けと原状復帰',
      shifts: [
        { id: mkId('cs'), label: '開場前〜第1部', members: [] },
        { id: mkId('cs'), label: '休憩〜第2部', members: [] },
        { id: mkId('cs'), label: '休憩〜第3部', members: [] }
      ]
    },
    {
      id: mkId('cr'), name: 'ドアマン', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□開場前に全ての扉が開いているか確認\n□丸椅子を各扉横に配置\n□避難誘導経路を確認',
      showTasks: '・演奏中の客席出入りを制限（曲間のみ案内）\n・開演1分前／休憩終了1分前に全扉を閉める\n・休憩開始と同時に扉を開放・固定する',
      cleanupTasks: '□終演後、全扉を開放固定\n□客席1階・2階の忘れ物・ゴミ巡回\n□丸椅子を元の位置へ返却',
      shifts: [
        { id: mkId('cs'), label: '開場前〜第1部', members: [] },
        { id: mkId('cs'), label: '休憩〜第2部', members: [] },
        { id: mkId('cs'), label: '休憩〜第3部', members: [] }
      ]
    },
    {
      id: mkId('cr'), name: '舞台転換', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□進行表・プログラムの舞台設営一覧を確認\n□軍手を用意（ピアノ移動時着用）\n□袖の待機位置と合図を確認',
      showTasks: '・曲間・部間でピアノ蓋・譜面台・椅子・マイクを素早くセッティング\n・セッティング完了後、担当教員・ステージマネージャーに合図',
      cleanupTasks: '□譜面台・椅子・マイクを定位置へ片付け\n□舞台袖の忘れ物確認',
      shifts: [
        { id: mkId('cs'), label: '第1部担当', members: [] },
        { id: mkId('cs'), label: '第2部担当', members: [] },
        { id: mkId('cs'), label: '第3部担当', members: [] }
      ]
    },
    {
      id: mkId('cr'), name: 'ひな壇・バミリ', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□2人組を決めておく\n□反響板・ホールスタッフの指示後にひな壇3段を設営\n□立ち位置のバミリ貼り（色分け確認）',
      showTasks: '【持ち物】軍手・バミリテープ・はさみ\n・安全第一で声をかけ合いながら作業する',
      cleanupTasks: '□終演・客席退場後にバミリを剥がす\n□スタッフ指示に従ってひな壇を片付ける',
      shifts: [{ id: mkId('cs'), label: '担当者', members: [] }]
    },
    {
      id: mkId('cr'), name: 'アナウンス・影アナ', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□最新プログラムとアナウンス原稿の読み仮名・曲順を確認\n□マイク音量テスト（GP時）',
      showTasks: '【持ち物】アナウンス原稿・最新プログラム\n・10分前／3分前（1ベル）／開演／休憩／終演アナウンス\n・時刻は目安のため必ず担当教員の合図を待つ',
      cleanupTasks: '□原稿を受付セットへ回収',
      shifts: [
        { id: mkId('cs'), label: '開演前〜第1部', members: [] },
        { id: mkId('cs'), label: '第2部〜終演', members: [] }
      ]
    },
    {
      id: mkId('cr'), name: '鍵・楽屋・タイムキーパー', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□各楽屋・リハ室に案内掲示を貼る\n□GP・リハの計時（ストップウォッチ準備）',
      showTasks: '【持ち物】ストップウォッチ・楽屋掲示・養生テープ\n・演奏中の楽屋鍵を下手で管理',
      cleanupTasks: '□楽屋掲示を剥がす\n□全楽屋の原状復帰・忘れ物確認後に施錠し鍵を返却',
      shifts: [{ id: mkId('cs'), label: '担当者', members: [] }]
    }
  ];
  if (mode !== 'full_10') return base6;
  return [
    ...base6,
    {
      id: mkId('cr'), name: 'ステージマネージャー・袖進行', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□進行表・転換表を袖に掲示\n□ホール舞台スタッフとベル・照明きっかけ確認',
      showTasks: '【持ち物】進行表・ペンライト・インカム(会場借用時)\n・入退場キュー出し、袖の静粛管理',
      cleanupTasks: '□袖掲示の撤去・忘れ物最終点検',
      shifts: [{ id: mkId('cs'), label: '下手チーフ・上手担当', members: [] }]
    },
    {
      id: mkId('cr'), name: '花束・差し入れ受付', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□預かり札・マジック・長机と保管場所（楽屋）を準備',
      showTasks: '・宛先部員名と差出人様氏名を札に記入して貼り付け\n・休憩中・終演後に楽屋へ運搬し本人渡し漏れを防ぐ',
      cleanupTasks: '□渡し残しがないか最終確認・机の片付け',
      shifts: [{ id: mkId('cs'), label: '開場〜終演', members: [] }]
    },
    {
      id: mkId('cr'), name: '客席誘導・ロビー案内', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□招待席・関係者席・親子室の位置を確認\n□お手洗い案内ルートを確認',
      showTasks: '・空席へのご案内、ベビーカー預かり案内、終演後の規制退場・お見送り整列誘導',
      cleanupTasks: '□関係者席札の回収・ロビー忘れ物点検',
      shifts: [{ id: mkId('cs'), label: '開場前〜休憩', members: [] }]
    },
    {
      id: mkId('cr'), name: '記録撮影・広報（写真・動画）', gatherTime: '', gatherPlace: '', gatherNote: '',
      teacher: '',
      prepTasks: '□固定ビデオカメラの画角・音声レベル・バッテリー電源接続を確認\n□GP/舞台裏オフショット撮影',
      showTasks: '【持ち物】カメラ・三脚・予備バッテリー・延長コード\n・各部開始前に録画RECランプ点灯を必ず再確認',
      cleanupTasks: '□集合写真撮影準備・機材撤収・データバックアップ',
      shifts: [{ id: mkId('cs'), label: '担当者', members: [] }]
    }
  ];
}

function buildDefaultConcertPackingTemplate() {
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  return [
    { id: mkId('ck'), category: 'instruments', name: '指揮台・指揮譜面台', qty: '1', owner: '', place: '下手袖', note: '会場借用の場合は不要', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'instruments', name: '譜面台（伴奏・ソロ用）', qty: '2', owner: '', place: '下手袖', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'instruments', name: '軍手（ひな壇・運搬用）', qty: '15', owner: '', place: '楽屋前廊下', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'instruments', name: 'バミリテープ・はさみ', qty: '1式', owner: '', place: '下手袖', note: '', checkOut: false, checkBack: false },
    {
      id: mkId('ck'), category: 'staff', name: '受付セット', qty: '1式', owner: '', place: '受付・ホワイエ', note: 'コンテナ・カゴにまとめて積込', checkOut: false, checkBack: false,
      subItems: [
        { id: mkId('cks'), name: '筆記用具・油性マジック', qty: '1式', note: '', checkOut: false, checkBack: false },
        { id: mkId('cks'), name: '付箋・はさみ・テープ', qty: '1式', note: '花束・差し入れ預かり用', checkOut: false, checkBack: false },
        { id: mkId('cks'), name: 'アンケート用紙・回収箱', qty: '1式', note: '', checkOut: false, checkBack: false }
      ]
    },
    { id: mkId('ck'), category: 'staff', name: 'プログラム（お客様用・部員用）', qty: '1箱', owner: '', place: '受付・ホワイエ', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'staff', name: 'ポスター・掲示案内', qty: '1式', owner: '', place: '受付・ホワイエ', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'staff', name: 'ビデオカメラ・三脚・録音機材', qty: '1式', owner: '', place: '客席後方', note: 'バッテリー充電確認', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'carry', name: 'アナウンス原稿', qty: '2', owner: '', place: '下手袖', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'carry', name: '進行表（A3拡大掲示用）', qty: '2', owner: '', place: '楽屋廊下・下手袖', note: '', checkOut: false, checkBack: false },
    { id: mkId('ck'), category: 'carry', name: 'タイムテーブル（ホール・業者配布用）', qty: '7', owner: '', place: '楽屋1', note: 'ホール・録画・写真業者用', checkOut: false, checkBack: false }
  ];
}

// ----------------------------------------------------------------------------
// 3. 補助：部員リスト取得（係分担のクイック選択用）
// ----------------------------------------------------------------------------
function getConcertSelectableMembers() {
  const list = (typeof db !== 'undefined' && Array.isArray(db?.members)) ? db.members : [];
  return list
    .filter(m => m && m.is_approved !== false && m.member_status !== 'retired' && m.member_status !== 'withdrawn')
    .map(m => {
      const rawGen = String(m.cohort ?? m.generation ?? '').trim();
      const gen = rawGen ? (/期$/.test(rawGen) ? rawGen : `${rawGen}期`) : '';
      return {
        id: String(m.id || '').trim(),
        name: String(m.nickname || m.name || '').trim(),
        part: String(m.part || '').trim(),
        gen,
        role: String(m.role || '').trim()
      };
    })
    .filter(m => m.id && m.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

// ----------------------------------------------------------------------------
// 4. タブUI描画：プログラム進行表 / 係分担表 / 積込リスト / 印刷・PDF
// ----------------------------------------------------------------------------
function renderConcertProgramTabHTML(draft, ev) {
  const curEvId = String(ev?.id || '');
  if (CS_UI_STATE._eventId !== curEvId) {
    CS_UI_STATE._eventId = curEvId;
    CS_UI_STATE.showImportPanel = false;
    CS_UI_STATE.showTplPanel = false;
    CS_UI_STATE.showRoleTplPanel = false;
    CS_UI_STATE.showActions = true;
  }
  const calc = computeConcertProgramSchedule(draft.program);
  const rows = calc.rows;
  const actionCount = rows.filter(r => r.rowType === 'action').length;
  const showActions = CS_UI_STATE.showActions !== false;
  const stageMaps = normalizeConcertStageMaps(draft.stageMaps);
  const posDatalistId = 'cs-stage-pos-list';

  const setupBadges = st => {
    const out = [];
    if (st.riser) out.push(st.riser);
    if (st.pianoLid) out.push(st.pianoLid === 'ピアノなし' ? 'ピアノなし' : `蓋:${st.pianoLid}`);
    if (st.pianoStand) out.push('Pf譜面台');
    if (st.pageTurnChair) out.push('譜めくり椅子');
    if (st.soloStand) out.push(`譜面台:${st.soloStand}`);
    if (st.mic) out.push(`マイク:${st.mic}`);
    if (st.memo) out.push(st.memo);
    return out;
  };

  const startSec = parseConcertHmToSec(calc.startTime);
  const isEarlyMorningStart = startSec !== null && startSec >= 3600 && startSec < 8 * 3600;
  const shiftedAfternoonHm = isEarlyMorningStart ? fmtConcertSecToHm(startSec + 12 * 3600) : '';
  const hasTlDupes = hasDuplicateConcertTimelineRows(draft.timeline);
  const importedPreview = extractEventSongsForProgram(ev);
  const importedSongCount = importedPreview.filter(x => x.rowType === 'item').length;

  return `
    <div class="space-y-3">
      <datalist id="${posDatalistId}">
        ${CONCERT_STAGE_POSITIONS.map(p => `<option value="${esc(p)}"></option>`).join('')}
      </datalist>

      <!-- 舞台図・立ち位置図セクション -->
      <details class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2.5" ${stageMaps.length ? 'open' : ''}>
        <summary class="cursor-pointer select-none flex items-center justify-between gap-2 flex-wrap">
          <span class="text-xs font-extrabold text-amber-950">📐 舞台図・立ち位置図（${stageMaps.length}枚）</span>
          <span class="text-[10px] font-extrabold text-amber-800">画像・PDF・URLを登録して印刷/PDFにも同梱可 ▾</span>
        </summary>
        <div class="mt-2 pt-2 border-t border-amber-200 space-y-2.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <label class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-extrabold cursor-pointer shadow-sm focus-within:ring-2 focus-within:ring-indigo-500">
              <span>📤 画像・PDFをアップロード</span>
              <input type="file" id="cs-smap-upload" accept="image/*,application/pdf" multiple class="sr-only">
            </label>
            <button type="button" id="cs-smap-add-url"
              class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">
              🔗 URLリンクで追加
            </button>
          </div>
          ${stageMaps.length ? `
            <div class="space-y-2">
              ${stageMaps.map((sm, smIdx) => {
                const isPrivateSb = typeof isSupabaseStorageScheduleFile === 'function' && isSupabaseStorageScheduleFile(sm);
                const imgUrl = resolveConcertStageMapImageUrl(sm);
                const signedAttr = isPrivateSb ? `data-smap-signed-id="${esc(sm.id)}" data-smap-bucket="${esc(sm.bucket || 'event-schedules')}" data-smap-path="${esc(sm.path || '')}" data-smap-url="${esc(sm.url || '')}" data-smap-mime="${esc(sm.mime || '')}" data-smap-name="${esc(sm.name || '')}"` : '';
                return `
                  <div data-sm-id="${esc(sm.id)}" ${signedAttr} class="cs-smap-card p-2.5 rounded-xl bg-white border border-amber-200 flex items-start gap-2.5 flex-wrap sm:flex-nowrap">
                    <div class="shrink-0">
                      ${imgUrl ? `
                        <a href="${esc(sm.url || imgUrl)}" target="_blank" rel="noopener noreferrer" title="別タブで拡大表示"
                          style="width:6rem;height:5rem;" class="cs-sm-preview-link block rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                          <img src="${esc(imgUrl)}" alt="${esc(sm.title || '舞台図')}" class="w-full h-full" style="object-fit:contain;">
                        </a>
                      ` : `
                        <a href="${esc(isPrivateSb ? '#' : (sm.url || '#'))}" target="_blank" rel="noopener noreferrer"
                          style="width:6rem;height:5rem;" class="cs-sm-preview-link flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-[10px] font-extrabold text-center p-1 hover:bg-slate-100">
                          <span class="text-base">${isPrivateSb ? '⏳' : '📄'}</span>
                          <span>${isPrivateSb ? '読込中…' : '開く ↗'}</span>
                        </a>
                      `}
                    </div>
                    <div class="flex-1 min-w-[180px] space-y-1.5">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <input type="text" value="${esc(sm.part)}" placeholder="対象（例: 第1部 / 全体）"
                          class="cs-sm-part w-full sm:w-[7.5rem] min-w-[72px] px-2 py-1.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] font-extrabold text-slate-800">
                        <input type="text" value="${esc(sm.title)}" placeholder="舞台図タイトル（例: 第1部 ひな壇立ち位置図）"
                          class="cs-sm-title flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-extrabold text-slate-900">
                        <div class="flex items-center gap-1 shrink-0">
                          <button type="button" data-sm-mv="${smIdx}" data-sm-dir="-1" ${smIdx === 0 ? 'disabled' : ''}
                            class="cs-sm-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${smIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                          <button type="button" data-sm-mv="${smIdx}" data-sm-dir="1" ${smIdx === stageMaps.length - 1 ? 'disabled' : ''}
                            class="cs-sm-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${smIdx === stageMaps.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                          <button type="button" data-sm-rm="${smIdx}"
                            class="cs-sm-rm ml-1 min-w-[40px] min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold">削除</button>
                        </div>
                      </div>
                      <input type="text" value="${esc(sm.note)}" placeholder="メモ（例: バミリ赤＝ソプラノ、青＝アルト、指揮台は中央前など）"
                        class="cs-sm-note w-full px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      ${sm.url ? `
                        <div class="flex items-center gap-2 text-[10px] min-w-0">
                          <a href="${esc(sm.url)}" target="_blank" rel="noopener noreferrer" class="text-indigo-700 font-extrabold hover:underline truncate max-w-full">🔗 ${esc(sm.name || sm.url)} ↗</a>
                        </div>
                      ` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <p class="text-[11px] text-amber-900/80">ひな壇配置・立ち位置・ピアノ位置・入退場動線図の画像やPDFを登録しておくと、本番カードや印刷・PDFからすぐ確認できます。</p>
          `}
        </div>
      </details>

      <!-- 開演時刻・サマリー・アクション -->
      <section class="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
        <div class="flex items-end justify-between gap-2 flex-wrap">
          <div class="flex items-end gap-2 flex-wrap">
            <div>
              <label class="block text-[10px] font-extrabold text-indigo-950 mb-0.5">🎬 開演時刻（第1行開始）</label>
              <input type="time" id="cs-prog-start" value="${esc(calc.startTime)}"
                class="px-2.5 py-1.5 rounded-xl bg-white border border-indigo-300 text-xs font-extrabold text-slate-900">
            </div>
            <div class="px-3 py-1.5 rounded-xl bg-navy-900 text-white">
              <p class="text-[9px] font-bold text-slate-300">終演予定</p>
              <p class="text-sm font-extrabold">${esc(calc.endingHm || '--:--')}</p>
            </div>
            <div class="px-2.5 py-1.5 rounded-xl bg-white border border-indigo-200">
              <p class="text-[9px] font-bold text-slate-500">演奏合計</p>
              <p class="text-xs font-extrabold text-slate-900">${esc(calc.totalDurationLabel || '0分00秒')}</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="cs-prog-toggle-actions"
              class="px-2.5 py-1.5 rounded-xl border text-[10px] font-extrabold ${showActions ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white' : 'bg-white hover:bg-emerald-50 border-emerald-300 text-emerald-900'}">
              ${showActions ? `👁️ 細かい進行を表示中（${actionCount}）` : `👁️‍🗨️ 細かい進行を非表示中（${actionCount}件隠れています）`}
            </button>
            <button type="button" id="cs-prog-import-songs"
              class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-[10px] font-extrabold">
              🎵 本番登録曲を取込
            </button>
            <button type="button" id="cs-prog-load-tpl"
              class="px-2.5 py-1.5 rounded-xl ${CS_UI_STATE.showTplPanel ? 'bg-navy-900 text-white border-navy-900' : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700'} border text-[10px] font-extrabold">
              📋 定演テンプレ選択 ▾
            </button>
            ${rows.length ? `
              <button type="button" id="cs-prog-sync-timeline"
                class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
                🔄 進行表へ各部時刻を反映${hasTlDupes ? '（重複解消）' : ''}
              </button>
            ` : ''}
          </div>
        </div>

        ${isEarlyMorningStart ? `
          <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[11px] font-extrabold text-amber-950">
              ⚠️ 開演時刻が早朝（${esc(calc.startTime)}＝午前）になっています。午後の開演（${esc(shiftedAfternoonHm)}）ですか？
            </p>
            <button type="button" id="cs-prog-shift-pm"
              class="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-navy-950 text-[10px] font-extrabold shadow-sm">
              🕔 午後（${esc(shiftedAfternoonHm)}開演）へ＋12時間一括補正
            </button>
          </div>
        ` : ''}

        ${CS_UI_STATE.showTplPanel ? `
          <div class="p-3 rounded-xl bg-white border-2 border-indigo-300 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-extrabold text-indigo-950">📋 定期演奏会プログラム構成テンプレートを選択（${CONCERT_PROGRAM_TEMPLATE_CATALOG.length}種）</p>
              <button type="button" id="cs-tpl-cancel" class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">閉じる</button>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              ${CONCERT_PROGRAM_TEMPLATE_CATALOG.map(t => `
                <button type="button" data-cs-tpl-key="${esc(t.key)}"
                  class="cs-tpl-pick-btn p-2.5 rounded-xl bg-indigo-50/50 hover:bg-indigo-100 border border-indigo-200 text-left space-y-0.5 transition">
                  <p class="text-xs font-extrabold text-slate-900">${esc(t.label)}</p>
                  <p class="text-[10px] text-slate-600 leading-snug">${esc(t.desc)}</p>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${CS_UI_STATE.showImportPanel ? `
          <div class="p-3 rounded-xl bg-white border-2 border-indigo-300 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-extrabold text-indigo-950">🎵 本番登録曲（${importedSongCount}曲）の取り込み方法を選択</p>
              <button type="button" id="cs-imp-cancel" class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-extrabold">閉じる</button>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" data-cs-imp-mode="append_missing"
                class="cs-imp-exec-btn px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold">
                ➕ 未追加の曲だけ末尾に追加（細かい進行・既存設定を維持）
              </button>
              <button type="button" data-cs-imp-mode="sync_preserve"
                class="cs-imp-exec-btn px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                🔄 本番の部・曲順に整列（入力済の演奏時間・指揮・設営は引き継ぐ）
              </button>
              <button type="button" data-cs-imp-mode="replace"
                class="cs-imp-exec-btn px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 text-[10px] font-extrabold">
                🆕 初期状態で上書き
              </button>
            </div>
          </div>
        ` : ''}

        ${calc.partSummaries.length ? `
          <div class="flex flex-wrap gap-1.5 pt-0.5">
            ${calc.partSummaries.map(ps => `
              <span class="px-2.5 py-1 rounded-xl bg-white border border-indigo-200 text-[10px] font-extrabold text-slate-800">
                ${esc(ps.part)}: <span class="text-indigo-700">${esc(ps.startHm)}〜${esc(ps.endHm)}</span>
                <span class="text-slate-500 font-bold">(${ps.count}曲 / ${esc(fmtConcertDurationSec(ps.perfSec))})</span>
              </span>
            `).join('')}
          </div>
        ` : ''}

        <!-- 細かい進行タスク 1タップ追加パレット -->
        <div class="pt-2 border-t border-indigo-200/80 space-y-1.5">
          <p class="text-[10px] font-extrabold text-emerald-950">🎯 細かい進行（入退場・動線・捌け先）を末尾に1タップ追加 ※各行の「＋上/下に進行」で途中挿入も可</p>
          <div class="flex flex-wrap gap-1">
            ${CONCERT_ACTION_PRESETS.map(p => `
              <button type="button" data-cp-preset="${esc(p.key)}"
                class="cs-cp-preset-btn px-2 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">
                ＋${esc(p.label)}
              </button>
            `).join('')}
          </div>
        </div>
      </section>

      <!-- プログラム行一覧 -->
      <section class="space-y-2">
        ${rows.length ? rows.map((r, idx) => {
          const isBreak = r.rowType === 'break';
          const isEnd = r.rowType === 'ending';
          const isAction = r.rowType === 'action';
          if (isAction && !showActions) return '';
          const bgCls = isAction
            ? 'bg-emerald-50/70 border-emerald-200'
            : (isBreak ? 'bg-sky-50/80 border-sky-200' : (isEnd ? 'bg-slate-100 border-slate-300' : 'bg-white border-slate-200'));
          const timeBadgeCls = isAction
            ? 'bg-emerald-700 text-white'
            : (isBreak ? 'bg-sky-600 text-white' : (isEnd ? 'bg-slate-700 text-white' : 'bg-navy-900 text-white'));
          const badges = setupBadges(r.stageSetup || {});
          const durMin = Math.floor((r.durationSec || 0) / 60);
          const durSec = (r.durationSec || 0) % 60;
          const chgMin = Math.floor((r.changeoverSec || 0) / 60);
          const chgSec = (r.changeoverSec || 0) % 60;
          return `
            <div data-cp-id="${esc(r.id)}" ${isAction ? 'style="border-left-width:4px;"' : ''} class="cs-prog-row p-3 rounded-2xl border ${bgCls} space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-lg ${timeBadgeCls} text-[11px] font-extrabold">
                    ${esc(r.startHm)}${(!isEnd && r.endHm && r.endHm !== r.startHm) ? `〜${esc(r.endHm)}` : ''}
                  </span>
                  <span class="px-2 py-0.5 rounded-lg ${isAction ? 'bg-emerald-100 text-emerald-950' : 'bg-indigo-100 text-indigo-900'} text-[10px] font-extrabold">
                    ${isAction ? `🎯 ${esc(r.part || '全体')} / 進行` : `${esc(r.part || '全体')} / #${esc(r.computedOrder)}`}
                  </span>
                  ${r.timeMode === 'manual' ? '<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">手動固定</span>' : ''}
                </div>
                <div class="flex items-center gap-1 flex-wrap">
                  <button type="button" data-cp-ins-item="${idx + 1}" title="この行のすぐ下に新しい曲・演目を作成"
                    class="cs-cp-ins-item px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">＋下に曲作成</button>
                  <button type="button" data-cp-ins="${idx}" title="この行の直前に細かい進行を挿入"
                    class="cs-cp-ins px-1.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">＋上へ進行</button>
                  <button type="button" data-cp-ins="${idx + 1}" title="この行の直後に細かい進行を挿入"
                    class="cs-cp-ins px-1.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold">＋下へ進行</button>
                  ${rows.length > 1 ? `
                    <select data-cp-pos="${idx}" aria-label="並び順を変更"
                      class="cs-cp-pos px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-extrabold text-slate-700">
                      ${rows.map((_, pIdx) => `<option value="${pIdx}" ${pIdx === idx ? 'selected' : ''}>${pIdx + 1}番目</option>`).join('')}
                    </select>
                  ` : ''}
                  <button type="button" data-cp-mv="${idx}" data-cp-dir="-1" ${idx === 0 ? 'disabled' : ''}
                    class="cs-cp-mv px-2 py-1 rounded-lg border text-[11px] font-extrabold ${idx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}">▲上へ</button>
                  <button type="button" data-cp-mv="${idx}" data-cp-dir="1" ${idx === rows.length - 1 ? 'disabled' : ''}
                    class="cs-cp-mv px-2 py-1 rounded-lg border text-[11px] font-extrabold ${idx === rows.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white hover:bg-indigo-50 border-slate-200 text-slate-700'}">▼下へ</button>
                  <button type="button" data-cp-rm="${idx}"
                    class="cs-cp-rm ml-1 min-w-[40px] min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold">削除</button>
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input type="text" value="${esc(r.part)}" placeholder="部（例: 第1部）"
                  class="cs-cp-part w-full min-w-0 px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                <select class="cs-cp-type w-full min-w-0 px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                  <option value="item" ${r.rowType === 'item' ? 'selected' : ''}>🎵 曲・演目</option>
                  <option value="action" ${r.rowType === 'action' ? 'selected' : ''}>🎯 細かい進行</option>
                  <option value="break" ${r.rowType === 'break' ? 'selected' : ''}>☕ 休憩</option>
                  <option value="ending" ${r.rowType === 'ending' ? 'selected' : ''}>🎬 終演</option>
                </select>
                <select class="cs-cp-tmode w-full min-w-0 px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                  <option value="auto" ${r.timeMode !== 'manual' ? 'selected' : ''}>⏱️ 自動計算</option>
                  <option value="manual" ${r.timeMode === 'manual' ? 'selected' : ''}>📌 時刻手動固定</option>
                </select>
                <input type="time" value="${esc(r.manualTime || r.startHm)}" ${r.timeMode === 'manual' ? '' : 'disabled'}
                  class="cs-cp-mtime w-full min-w-0 px-2 py-1 rounded-xl border text-[11px] font-bold ${r.timeMode === 'manual' ? 'bg-amber-50 border-amber-300 text-slate-900' : 'bg-slate-100 border-slate-200 text-slate-400'}">
              </div>

              ${isAction ? `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input type="text" value="${esc(r.title)}" placeholder="進行内容（例: 指揮者入場 / 部員退場 / 司会MC）"
                    class="cs-cp-title w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs font-extrabold text-slate-900">
                  ${renderConcertRolePickerHTML({
                    inputCls: 'cs-cp-actor',
                    value: r.actor || '',
                    roleNames: getConcertRoleNames(draft.roles),
                    placeholder: '👤 誰が・係を選択（例: アナウンス係 / 舞台転換係）',
                    allowAll: true,
                    ariaLabel: '進行の担当・係'
                  })}
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-center">
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="text-[10px] font-extrabold text-emerald-900 shrink-0">出発</span>
                    <input type="text" list="${posDatalistId}" value="${esc(r.moveFrom || '')}" placeholder="どこから（例: 下手袖）"
                      class="cs-cp-mfrom flex-1 min-w-0 px-2 py-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                  </div>
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="text-[10px] font-extrabold text-emerald-900 shrink-0">→先/捌け</span>
                    <input type="text" list="${posDatalistId}" value="${esc(r.moveTo || '')}" placeholder="どこへ・捌け先（例: 上手袖へ捌ける）"
                      class="cs-cp-mto flex-1 min-w-0 px-2 py-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                  </div>
                  <div class="flex items-center gap-1 min-w-0 flex-wrap">
                    <span class="text-[10px] font-bold text-slate-600 shrink-0">所要</span>
                    <input type="number" inputmode="numeric" min="0" max="60" value="${durMin}" class="cs-cp-dmin min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-right">
                    <span class="text-[10px] text-slate-500">分</span>
                    <input type="number" inputmode="numeric" min="0" max="59" step="5" value="${durSec}" class="cs-cp-dsec min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-right">
                    <span class="text-[10px] text-slate-500">秒</span>
                  </div>
                </div>
                <input type="text" value="${esc(r.cue || '')}" placeholder="🎬 きっかけ・合図・細部メモ（例: 影アナ終了後、拍手終わりで下手へ捌ける）"
                  class="cs-cp-cue w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-[11px]">
              ` : `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input type="text" value="${esc(r.title)}" placeholder="${isBreak ? '休憩' : (isEnd ? '終演・お見送り' : '曲名・ステージ名')}"
                    class="cs-cp-title w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-900">
                  ${!isBreak && !isEnd ? `
                    <input type="text" value="${esc(r.composer)}" placeholder="作曲者・作詞者（任意）"
                      class="cs-cp-composer w-full min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                  ` : ''}
                </div>

                ${!isEnd ? `
                  <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 items-center">
                    <div class="col-span-2 sm:col-span-1 flex items-center gap-1 min-w-0">
                      <span class="text-[10px] font-bold text-slate-600 shrink-0">${isBreak ? '休憩' : '演奏'}</span>
                      <input type="number" inputmode="numeric" min="0" max="180" value="${durMin}" class="cs-cp-dmin min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                      <span class="text-[10px] text-slate-500">分</span>
                      <input type="number" inputmode="numeric" min="0" max="59" step="5" value="${durSec}" class="cs-cp-dsec min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                      <span class="text-[10px] text-slate-500">秒</span>
                    </div>
                    ${!isBreak ? `
                      <div class="col-span-2 sm:col-span-1 flex items-center gap-1 min-w-0">
                        <span class="text-[10px] font-bold text-slate-600 shrink-0">転換</span>
                        <input type="number" inputmode="numeric" min="0" max="60" value="${chgMin}" class="cs-cp-cmin min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                        <span class="text-[10px] text-slate-500">分</span>
                        <input type="number" inputmode="numeric" min="0" max="59" step="10" value="${chgSec}" class="cs-cp-csec min-w-[72px] w-20 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                        <span class="text-[10px] text-slate-500">秒</span>
                      </div>
                      <input type="text" value="${esc(r.conductor)}" placeholder="指揮（任意）"
                        class="cs-cp-cond w-full min-w-0 px-2 py-1 rounded-xl bg-white border border-slate-200 text-[11px]">
                      <input type="text" value="${esc(r.accompanist)}" placeholder="伴奏（任意）"
                        class="cs-cp-acc w-full min-w-0 px-2 py-1 rounded-xl bg-white border border-slate-200 text-[11px]">
                    ` : ''}
                  </div>
                ` : ''}

                ${(!isBreak && !isEnd && (r.changeoverSec > 0 || r.changeoverMemo)) ? `
                  <div class="p-2 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1">
                    <label class="block text-[10px] font-extrabold text-amber-950">🔄 転換指示（この曲のあと${r.changeoverSec > 0 ? `・${esc(r.changeoverLabel)}` : ''}）</label>
                    <input type="text" value="${esc(r.changeoverMemo || '')}"
                      placeholder="例：ピアノ蓋を全開→半開、譜面台2本出し、ひな壇へ移動 など"
                      class="cs-cp-cmemo w-full px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-slate-900">
                  </div>
                ` : ''}

                ${!isBreak && !isEnd ? `
                  <details class="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                    <summary class="cursor-pointer select-none text-[10px] font-extrabold text-slate-700 flex items-center justify-between gap-2 flex-wrap">
                      <span>🎹 舞台設営・転換指示${badges.length ? `：${esc(badges.join(' / '))}` : '（未設定）'}</span>
                      <span class="text-indigo-600">編集 ▾</span>
                    </summary>
                    <div class="mt-2 pt-2 border-t border-slate-200 space-y-2">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        ${rows.slice(0, idx).some(x => x.rowType === 'item') ? `
                          <button type="button" data-cp-copy-prev="${idx}"
                            class="cs-cp-copy-prev px-2 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                            ⬆ 前の曲からコピー
                          </button>
                        ` : ''}
                        ${rows.slice(idx + 1).some(x => x.rowType === 'item' && x.part === r.part) ? `
                          <button type="button" data-cp-prop-part="${idx}"
                            class="cs-cp-prop-part px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">
                            ⬇ この設定を同じ部の下へ反映
                          </button>
                        ` : ''}
                        ${rows.slice(idx + 1).some(x => x.rowType === 'item') ? `
                          <button type="button" data-cp-prop-all="${idx}"
                            class="cs-cp-prop-all px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-extrabold">
                            ⬇ 以降の全曲へ反映
                          </button>
                        ` : ''}
                      </div>
                      <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        <div class="min-w-0">
                          <label class="block text-[9px] font-bold text-slate-500">ピアノ・蓋</label>
                          <select class="cs-cp-plid w-full min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
                            ${CONCERT_PIANO_LID_OPTIONS.map(o => `<option value="${esc(o)}" ${(r.stageSetup?.pianoLid || '') === o ? 'selected' : ''}>${esc(o || '指定なし')}</option>`).join('')}
                          </select>
                        </div>
                        <div class="min-w-0">
                          <label class="block text-[9px] font-bold text-slate-500">ひな壇</label>
                          <select class="cs-cp-riser w-full min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
                            ${CONCERT_RISER_OPTIONS.map(o => `<option value="${esc(o)}" ${(r.stageSetup?.riser || '') === o ? 'selected' : ''}>${esc(o || '指定なし')}</option>`).join('')}
                          </select>
                        </div>
                        <div class="min-w-0">
                          <label class="block text-[9px] font-bold text-slate-500">ソリスト/指揮譜面台</label>
                          <input type="text" value="${esc(r.stageSetup?.soloStand || '')}" placeholder="例: ○ / 2本"
                            class="cs-cp-sstand w-full min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                        </div>
                        <div class="min-w-0">
                          <label class="block text-[9px] font-bold text-slate-500">マイク</label>
                          <input type="text" value="${esc(r.stageSetup?.mic || '')}" placeholder="例: MC用1本"
                            class="cs-cp-mic w-full min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                        </div>
                      </div>
                      <div class="flex items-center gap-3 flex-wrap">
                        <label class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                          <input type="checkbox" class="cs-cp-pstand accent-indigo-600" ${r.stageSetup?.pianoStand ? 'checked' : ''}> ピアノ譜面台
                        </label>
                        <label class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                          <input type="checkbox" class="cs-cp-ptchair accent-indigo-600" ${r.stageSetup?.pageTurnChair ? 'checked' : ''}> 譜めくり椅子
                        </label>
                        <input type="text" value="${esc(r.stageSetup?.memo || '')}" placeholder="照明・入退場・その他メモ"
                          class="cs-cp-smemo flex-1 min-w-[160px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                      </div>
                    </div>
                  </details>
                ` : ''}
              `}
            </div>
          `;
        }).join('') : `
          <div class="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
            <p class="text-xs font-extrabold text-slate-700">プログラム進行表はまだ空です</p>
            <p class="text-[11px] text-slate-500">「🎵 本番登録曲を取込」または「📋 定演テンプレ読込」、下の「＋ 曲を追加」から作成できます。</p>
          </div>
        `}
      </section>

      <div class="flex items-center gap-2 flex-wrap">
        <button type="button" data-cp-add="item" class="cs-cp-add-btn flex-1 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-extrabold">＋ 曲・演目を追加</button>
        <button type="button" data-cp-add="action" class="cs-cp-add-btn py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-extrabold">＋ 細かい進行を追加</button>
        <button type="button" data-cp-add="break" class="cs-cp-add-btn py-2 px-3 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-xs font-extrabold">＋ 休憩を追加</button>
        <button type="button" data-cp-add="ending" class="cs-cp-add-btn py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 text-xs font-extrabold">＋ 終演行</button>
      </div>
    </div>
  `;
}

function renderConcertRolesTabHTML(draft) {
  const roles = normalizeConcertRoles(draft.roles);
  const members = getConcertSelectableMembers();
  const generations = getConcertSelectableGenerations(members);
  const memberById = new Map(members.map(m => [String(m.id), m]));
  const tlTargets = listConcertTimelineTaskTargets(draft.timeline);

  return `
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="text-xs font-extrabold text-slate-900">👥 係分担表（${roles.length}係）</p>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" data-roles-tpl="standard_6"
            class="cs-roles-load-tpl-btn px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
            📋 標準6係テンプレ
          </button>
          <button type="button" data-roles-tpl="full_10"
            class="cs-roles-load-tpl-btn px-2.5 py-1.5 rounded-xl bg-white hover:bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-extrabold">
            🏛️ 大規模10係フルテンプレ
          </button>
          <button type="button" data-role-quick-add="卒業生"
            class="cs-role-quick-add-btn px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">
            🎓 ＋卒業生係
          </button>
          <button type="button" id="cs-roles-add-btn"
            class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
            ＋ 任意の係を追加
          </button>
        </div>
      </div>

      ${roles.length ? `
        <!-- 係カード -->
        <div class="space-y-2.5">
          ${roles.map((r, rIdx) => {
            const linkedChecks = r.name ? collectConcertRoleLinkedChecks(draft.timeline, roles, r.name) : [];
            const linkedGroups = groupConcertRoleLinkedChecksBySlot(linkedChecks);
            const firstDirectEntry = r.name
              ? buildConcertRoleTimetableEntries(draft, r.name).find(en => en.category === 'direct' && en.time)
              : null;
            const firstTimeBadge = firstDirectEntry?.time || linkedGroups[0]?.time || '';
            const shiftsList = r.shifts.length ? r.shifts : [{ id: `cs_tmp_${rIdx}`, label: '担当者', memberIds: [], guestMembers: [], members: [] }];
            return `
            <div data-cr-id="${esc(r.id)}" class="cs-role-card p-2.5 sm:p-3 rounded-2xl bg-white border border-slate-200 space-y-2.5">
              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                <div class="flex items-center gap-1.5 flex-1 min-w-[180px] flex-wrap sm:flex-nowrap">
                  <input type="text" value="${esc(r.name)}" placeholder="係名（例: 受付 / 舞台転換）"
                    class="cs-cr-name flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs font-extrabold text-slate-900">
                  <input type="text" value="${esc(r.teacher)}" placeholder="担当教員（任意）"
                    class="cs-cr-teacher w-full sm:w-[7.5rem] min-w-[72px] px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  ${firstTimeBadge ? `<span class="px-1.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-slate-700" title="進行表から自動参照した最初の時刻">⏰ ${esc(firstTimeBadge)}〜</span>` : ''}
                  <button type="button" data-cr-mv="${rIdx}" data-cr-dir="-1" ${rIdx === 0 ? 'disabled' : ''} aria-label="上へ"
                    class="cs-cr-mv min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg border text-xs font-extrabold ${rIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                  <button type="button" data-cr-mv="${rIdx}" data-cr-dir="1" ${rIdx === roles.length - 1 ? 'disabled' : ''} aria-label="下へ"
                    class="cs-cr-mv min-w-[40px] min-h-[44px] sm:w-8 sm:h-8 rounded-lg border text-xs font-extrabold ${rIdx === roles.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                  <button type="button" data-cr-rm="${rIdx}"
                    class="cs-cr-rm ml-1.5 min-w-[40px] min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold">削除</button>
                </div>
              </div>

              <!-- シフト・担当者割当（事務タスクと同様の生徒チップ選択UI） -->
              <div class="p-2 sm:p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-[10px] font-extrabold text-indigo-950">👤 担当者・シフト割当（個人予定表へ自動反映）</span>
                  <button type="button" data-cr-add-shift="${rIdx}"
                    class="cs-cr-add-shift px-2 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                    ＋ シフト行
                  </button>
                </div>
                ${shiftsList.map((sh, sIdx) => {
                  const resolved = resolveConcertShiftMembers(sh, members);
                  const selectedSet = new Set(resolved.memberIds);
                  const totalCount = resolved.memberIds.length + resolved.guestMembers.length;
                  return `
                  <div data-cs-id="${esc(sh.id)}" class="cs-shift-row p-2 rounded-xl bg-white border border-indigo-100 space-y-1.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <input type="text" value="${esc(sh.label)}" placeholder="時間帯/担当（例: 第1部）"
                        class="cs-sh-label w-full sm:w-[7.5rem] min-w-[72px] px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold">
                      <button type="button" class="cs-sh-picker-toggle px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold shrink-0">
                        👥 生徒 (<span class="cs-sh-count">${totalCount}</span>名)
                      </button>
                      <button type="button" class="cs-sh-guest-toggle px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold shrink-0">
                        ＋外部
                      </button>
                      <div class="cs-sh-badges flex items-center gap-1 flex-wrap flex-1 min-w-0">
                        ${resolved.memberIds.map(id => {
                          const mem = memberById.get(id);
                          const disp = mem?.name || (typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(id, '部員') : '部員');
                          return `<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(disp)}<button type="button" data-rm-mid="${esc(id)}" class="cs-sh-rm-badge ml-0.5 text-indigo-600 hover:text-rose-600 font-bold leading-none">×</button></span>`;
                        }).join('')}
                        ${resolved.guestMembers.map(gn => `<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-extrabold">${esc(gn)}<button type="button" data-rm-guest="${esc(gn)}" class="cs-sh-rm-guest ml-0.5 text-amber-700 hover:text-rose-600 font-bold leading-none">×</button></span>`).join('')}
                        ${totalCount === 0 ? '<span class="text-[10px] text-slate-400">未割当</span>' : ''}
                      </div>
                      ${r.shifts.length > 1 ? `
                        <button type="button" data-cr-rm-shift-r="${rIdx}" data-cr-rm-shift-s="${sIdx}"
                          class="cs-cr-rm-shift px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold shrink-0">×</button>
                      ` : ''}
                    </div>
                    <div class="cs-sh-guest-bar ${resolved.guestMembers.length ? '' : 'hidden'} flex items-center gap-1.5 pt-1 border-t border-amber-100 flex-wrap sm:flex-nowrap">
                      <span class="text-[9px] font-extrabold text-amber-900 shrink-0">卒業生・外部:</span>
                      <input type="text" value="${esc(resolved.guestMembers.join('、'))}"
                        placeholder="氏名を読点「、」区切り（例：〇〇先輩、△△先生）"
                        class="cs-sh-guests flex-1 min-w-0 px-2 py-1 rounded-lg bg-amber-50/60 border border-amber-200 text-[10px] font-bold text-slate-800">
                    </div>
                    <div class="cs-sh-picker hidden pt-1.5 border-t border-slate-100 space-y-1.5">
                      ${generations.length ? `
                        <div class="flex items-center gap-1 flex-wrap">
                          <span class="text-[9px] font-extrabold text-slate-500 shrink-0">🎓 学年一括:</span>
                          ${generations.map(gn => `
                            <button type="button" data-sh-gen-toggle="${esc(gn)}"
                              class="cs-sh-gen-btn px-2 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-900 text-[10px] font-extrabold">
                              ${esc(gn)} 全員
                            </button>
                          `).join('')}
                        </div>
                      ` : ''}
                      ${(() => {
                        const activeIdSet = new Set(members.map(m => m.id));
                        const archivedSelected = resolved.memberIds.filter(id => !activeIdSet.has(id)).map(id => {
                          const raw = (typeof db !== 'undefined' && Array.isArray(db?.members)) ? db.members.find(x => String(x?.id || '') === String(id)) : null;
                          const name = String(raw?.nickname || raw?.name || id).trim();
                          return { id: String(id), name };
                        });
                        const archivedHtml = archivedSelected.map(am => `
                          <label class="cs-sh-chip inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-extrabold cursor-pointer select-none transition bg-slate-600 text-white border-slate-600 focus-within:ring-2 focus-within:ring-indigo-500" data-archived-member="1">
                            <input type="checkbox" class="cs-sh-member-chk sr-only" value="${esc(am.id)}" data-member-name="${esc(am.name)}" data-archived-member="1" checked>
                            <span>${esc(am.name)}</span>
                            <span class="text-[9px] opacity-80">卒部/退部</span>
                          </label>
                        `).join('');
                        const activeHtml = members.map(m => {
                          const on = selectedSet.has(m.id);
                          return `
                            <label class="cs-sh-chip inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-extrabold cursor-pointer select-none transition focus-within:ring-2 focus-within:ring-indigo-500 ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white hover:bg-indigo-50 text-slate-700 border-slate-200'}">
                              <input type="checkbox" class="cs-sh-member-chk sr-only" value="${esc(m.id)}" data-member-name="${esc(m.name)}" data-member-gen="${esc(m.gen)}" ${on ? 'checked' : ''}>
                              <span>${esc(m.name)}</span>
                              ${m.gen ? `<span class="text-[9px] opacity-75">${esc(m.gen)}</span>` : ''}
                              ${m.part ? `<span class="text-[9px] opacity-75">${esc(m.part)}</span>` : ''}
                            </label>
                          `;
                        }).join('');
                        return (members.length || archivedSelected.length)
                          ? `<div class="flex flex-wrap gap-1 max-h-36 overflow-y-auto">${archivedHtml}${activeHtml}</div>`
                          : '<p class="text-[10px] text-slate-400">現役の承認済み部員がまだいません</p>';
                      })()}
                    </div>
                  </div>
                `;
                }).join('')}
              </div>

              <!-- 進行表とリンク中の当日タスク（時間帯ごとブロック分け・双方向連動） -->
              <div class="p-2 sm:p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-[10px] font-extrabold text-emerald-950">🔗 進行表の当日タスク（${linkedChecks.length}件${linkedGroups.length ? `・${linkedGroups.length}時間帯` : ''}）</span>
                  ${tlTargets.length === 0 ? `
                    <button type="button" class="cs-jump-tl-btn px-2 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-extrabold">
                      📅 進行表タブで行を作成 →
                    </button>
                  ` : ''}
                </div>
                ${linkedGroups.length ? `
                  <div class="space-y-2">
                    ${linkedGroups.map(grp => `
                      <div class="rounded-xl bg-white border border-emerald-200/90 overflow-hidden">
                        <div class="flex items-center justify-between gap-1.5 px-2.5 py-1.5 bg-emerald-100/70 border-b border-emerald-200/80">
                          <div class="flex items-center gap-1.5 min-w-0 flex-1 flex-wrap">
                            <span class="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[9px] font-extrabold shrink-0">⏰ ${esc(grp.timeLabel)}</span>
                            <span class="text-[11px] font-extrabold text-emerald-950 break-words">${esc(grp.slotTitle)}</span>
                          </div>
                          ${(tlTargets.length > 0 && r.name) ? `
                            <button type="button" data-cr-slot-target="${esc(grp.key)}"
                              class="cs-cr-slot-quick-add px-2 py-0.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 text-[9px] font-extrabold shrink-0">
                              ＋追加
                            </button>
                          ` : ''}
                        </div>
                        <div>
                          ${grp.checks.map((lc, lcIdx) => `
                            <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${lcIdx > 0 ? 'border-t border-slate-100' : ''}">
                              <span class="min-w-0 flex-1 break-words font-extrabold ${lc.done ? 'line-through text-slate-400' : 'text-slate-900'}">${lc.done ? '☑ ' : '□ '}${esc(lc.text)}</span>
                              <button type="button"
                                data-cr-unlink-row="${esc(lc.rowId)}" data-cr-unlink-br="${esc(lc.branchId)}" data-cr-unlink-chk="${esc(lc.checkId)}"
                                title="進行表からこのタスクを削除"
                                class="cs-cr-unlink-chk w-6 h-6 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 text-[10px] font-extrabold shrink-0">×</button>
                            </div>
                          `).join('')}
                        </div>
                      </div>
                    `).join('')}
                  </div>
                ` : `
                  <p class="text-[10px] text-emerald-900/75">
                    ${r.name ? 'まだ進行表にこの係の当日タスクがありません。下から進行表の時間帯を選んで直接追加できます。' : '先に係名を入力すると進行表の当日タスクとリンクできます。'}
                  </p>
                `}
                ${(tlTargets.length > 0 && r.name) ? `
                  <div class="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-emerald-200/70">
                    <select class="cs-cr-link-target w-full min-w-0 px-2 py-1.5 rounded-lg bg-white border border-emerald-300 text-[11px] font-bold text-slate-800" style="flex:1 1 180px;max-width:100%;">
                      ${tlTargets.map(t => `<option value="${esc(t.value)}">${esc(t.label)}</option>`).join('')}
                    </select>
                    <input type="text" placeholder="この時間帯に追加する当日タスク"
                      class="cs-cr-link-text flex-1 w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-[11px] font-bold text-slate-900" style="flex:2 1 180px;">
                    <button type="button" data-cr-link-add="${rIdx}"
                      class="cs-cr-link-add px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shrink-0">
                      ＋進行表へ追加
                    </button>
                  </div>
                ` : ''}
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : `
        <div class="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
          <p class="text-xs font-extrabold text-slate-700">係分担表はまだ空です</p>
          <p class="text-[11px] text-slate-500">「📋 標準6係テンプレ」から受付・ドアマン・舞台転換・ひな壇・アナウンス・鍵係を一括作成できます。</p>
        </div>
      `}
    </div>
  `;
}

function renderConcertPackingTabHTML(draft) {
  const items = normalizeConcertPacking(draft.packing);
  const outDone = items.filter(x => x.checkOut).length;
  const backDone = items.filter(x => x.checkBack).length;

  return `
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 flex-wrap">
          <p class="text-xs font-extrabold text-slate-900">📦 積込・持ち物リスト（${items.length}点）</p>
          ${items.length ? `
            <span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">行き ${outDone}/${items.length}</span>
            <span class="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-900 text-[10px] font-extrabold">帰り ${backDone}/${items.length}</span>
          ` : ''}
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="cs-pack-load-tpl"
            class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
            📋 定演標準リスト読込
          </button>
          <button type="button" id="cs-pack-add-btn"
            class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
            ＋ 項目を追加
          </button>
        </div>
      </div>

      ${items.length ? CONCERT_PACKING_CATEGORIES.map(cat => {
        const catItems = items.map((it, idx) => ({ it, idx })).filter(x => x.it.category === cat.key);
        return `
          <section class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-extrabold text-slate-800">${esc(cat.label)}（${catItems.length}件）</p>
              <button type="button" data-ck-add-cat="${esc(cat.key)}"
                class="cs-ck-add-cat px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-slate-300 text-slate-700 text-[10px] font-extrabold">＋追加</button>
            </div>
            ${catItems.length ? `
              <div class="space-y-1.5">
                ${catItems.map(({ it, idx }) => {
                  const subItems = Array.isArray(it.subItems) ? it.subItems : [];
                  const subOutDone = subItems.filter(s => s.checkOut).length;
                  const subBackDone = subItems.filter(s => s.checkBack).length;
                  return `
                  <div data-ck-id="${esc(it.id)}" class="cs-pack-row p-2.5 rounded-xl bg-white border ${subItems.length ? 'border-indigo-200' : 'border-slate-200'} space-y-2">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <input type="text" value="${esc(it.name)}" placeholder="項目名（例: 受付セット / 譜面台）"
                        class="cs-ck-name flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold">
                      <input type="text" inputmode="numeric" value="${esc(it.qty)}" placeholder="個数"
                        class="cs-ck-qty min-w-[72px] w-20 sm:w-16 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold text-center">
                      <input type="text" value="${esc(it.owner)}" placeholder="責任者"
                        class="cs-ck-owner w-full sm:w-[6.5rem] min-w-[72px] px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      <input type="text" value="${esc(it.place)}" placeholder="置き場（例: 下手袖）"
                        class="cs-ck-place w-full sm:w-[7.5rem] min-w-[72px] px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      <div class="flex items-center gap-2 shrink-0 ml-auto">
                        <label class="inline-flex items-center gap-1 min-h-[40px] px-1 text-[11px] font-extrabold text-emerald-800 cursor-pointer">
                          <input type="checkbox" class="cs-ck-out w-4 h-4 accent-indigo-600" ${it.checkOut ? 'checked' : ''}>行
                        </label>
                        <label class="inline-flex items-center gap-1 min-h-[40px] px-1 text-[11px] font-extrabold text-sky-800 cursor-pointer">
                          <input type="checkbox" class="cs-ck-back w-4 h-4 accent-indigo-600" ${it.checkBack ? 'checked' : ''}>帰
                        </label>
                        <button type="button" data-ck-rm="${idx}" aria-label="積込項目を削除"
                          class="cs-ck-rm ml-2 min-w-[40px] min-h-[40px] px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">×</button>
                      </div>
                    </div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <input type="text" value="${esc(it.note)}" placeholder="備考（積み込み順・注意点など・任意）"
                        class="cs-ck-note flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                      <button type="button" data-ck-add-sub="${idx}"
                        class="cs-ck-add-sub px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold shrink-0">
                        📦 ＋中身を追加${subItems.length ? ` (${subItems.length})` : ''}
                      </button>
                    </div>
                    ${subItems.length ? `
                      <div class="ml-2 pl-2.5 border-l-2 border-indigo-200 space-y-1.5 pt-0.5">
                        <div class="flex items-center justify-between gap-2 flex-wrap">
                          <span class="text-[10px] font-extrabold text-indigo-900">└ セットの中身（${subItems.length}点・行 ${subOutDone}/${subItems.length}・帰 ${subBackDone}/${subItems.length}）</span>
                        </div>
                        ${subItems.map((sub, sIdx) => `
                          <div data-cks-id="${esc(sub.id)}" class="cs-pack-sub-row p-1.5 rounded-lg bg-indigo-50/40 border border-indigo-100 space-y-1">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">└</span>
                              <input type="text" value="${esc(sub.name)}" placeholder="中身の品名（例: 筆記用具・付箋・釣銭）"
                                data-ck-sub-enter="${idx}"
                                class="cs-cks-name flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-900">
                              <input type="text" value="${esc(sub.qty)}" placeholder="個数" style="width:3.5rem;"
                                class="cs-cks-qty px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-center">
                              <div class="flex items-center gap-2 shrink-0">
                                <label class="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-emerald-800 cursor-pointer">
                                  <input type="checkbox" class="cs-cks-out accent-indigo-600" ${sub.checkOut ? 'checked' : ''}>行
                                </label>
                                <label class="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-sky-800 cursor-pointer">
                                  <input type="checkbox" class="cs-cks-back accent-indigo-600" ${sub.checkBack ? 'checked' : ''}>帰
                                </label>
                                <button type="button" data-ck-rm-sub-p="${idx}" data-ck-rm-sub-s="${sIdx}" aria-label="中身を削除"
                                  class="cs-ck-rm-sub ml-2 min-w-[40px] min-h-[40px] px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">×</button>
                              </div>
                            </div>
                            <input type="text" value="${esc(sub.note)}" placeholder="中身の備考（任意）"
                              class="cs-cks-note w-full px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-[10px] text-slate-700">
                          </div>
                        `).join('')}
                      </div>
                    ` : ''}
                  </div>
                `;
                }).join('')}
              </div>
            ` : '<p class="text-[10px] text-slate-400">項目なし</p>'}
          </section>
        `;
      }).join('') : `
        <div class="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
          <p class="text-xs font-extrabold text-slate-700">積込・持ち物リストはまだ空です</p>
          <p class="text-[11px] text-slate-500">「📋 定演標準リスト読込」または「＋ 項目を追加」から作成できます。</p>
        </div>
      `}
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 5. DOM → draft 同期（タブ切替・保存時に呼び出し）
// ----------------------------------------------------------------------------
function syncConcertTabsToDraft(root, draft) {
  if (!root || !draft) return;

  // プログラム進行表
  const progStartEl = root.querySelector('#cs-prog-start');
  if (progStartEl && draft.program) {
    draft.program.startTime = progStartEl.value.trim() || '13:30';
  }
  const progRows = root.querySelectorAll('.cs-prog-row');
  if (progRows.length && draft.program && Array.isArray(draft.program.items)) {
    progRows.forEach(rowEl => {
      const it = draft.program.items.find(x => String(x.id) === String(rowEl.dataset.cpId));
      if (!it) return;
      const q = s => rowEl.querySelector(s);
      if (q('.cs-cp-part')) it.part = q('.cs-cp-part').value.trim();
      if (q('.cs-cp-type')) it.rowType = q('.cs-cp-type').value || 'item';
      if (q('.cs-cp-tmode')) it.timeMode = q('.cs-cp-tmode').value === 'manual' ? 'manual' : 'auto';
      if (q('.cs-cp-mtime') && it.timeMode === 'manual') it.manualTime = q('.cs-cp-mtime').value.trim();
      if (q('.cs-cp-title')) it.title = q('.cs-cp-title').value.trim();
      if (q('.cs-cp-composer')) it.composer = q('.cs-cp-composer').value.trim();
      if (q('.cs-cp-cond')) it.conductor = q('.cs-cp-cond').value.trim();
      if (q('.cs-cp-acc')) it.accompanist = q('.cs-cp-acc').value.trim();
      if (q('.cs-cp-actor')) it.actor = q('.cs-cp-actor').value.trim();
      if (q('.cs-cp-mfrom')) it.moveFrom = q('.cs-cp-mfrom').value.trim();
      if (q('.cs-cp-mto')) it.moveTo = q('.cs-cp-mto').value.trim();
      if (q('.cs-cp-cue')) it.cue = q('.cs-cp-cue').value.trim();
      if (q('.cs-cp-dmin') || q('.cs-cp-dsec')) {
        const dm = Math.max(0, Number(q('.cs-cp-dmin')?.value) || 0);
        const ds = Math.max(0, Number(q('.cs-cp-dsec')?.value) || 0);
        it.durationSec = dm * 60 + ds;
      }
      if (q('.cs-cp-cmin') || q('.cs-cp-csec')) {
        const cm = Math.max(0, Number(q('.cs-cp-cmin')?.value) || 0);
        const cs = Math.max(0, Number(q('.cs-cp-csec')?.value) || 0);
        it.changeoverSec = cm * 60 + cs;
      }
      if (q('.cs-cp-cmemo')) it.changeoverMemo = q('.cs-cp-cmemo').value.trim();
      if (!it.stageSetup) it.stageSetup = {};
      if (q('.cs-cp-plid')) it.stageSetup.pianoLid = q('.cs-cp-plid').value;
      if (q('.cs-cp-riser')) it.stageSetup.riser = q('.cs-cp-riser').value;
      if (q('.cs-cp-sstand')) it.stageSetup.soloStand = q('.cs-cp-sstand').value.trim();
      if (q('.cs-cp-mic')) it.stageSetup.mic = q('.cs-cp-mic').value.trim();
      if (q('.cs-cp-pstand')) it.stageSetup.pianoStand = Boolean(q('.cs-cp-pstand').checked);
      if (q('.cs-cp-ptchair')) it.stageSetup.pageTurnChair = Boolean(q('.cs-cp-ptchair').checked);
      if (q('.cs-cp-smemo')) it.stageSetup.memo = q('.cs-cp-smemo').value.trim();
    });
  }

  // 舞台図・立ち位置図
  const smCards = root.querySelectorAll('.cs-smap-card');
  if (smCards.length && Array.isArray(draft.stageMaps)) {
    smCards.forEach(cardEl => {
      const sm = draft.stageMaps.find(x => String(x.id) === String(cardEl.dataset.smId));
      if (!sm) return;
      const q = s => cardEl.querySelector(s);
      if (q('.cs-sm-part')) sm.part = q('.cs-sm-part').value.trim();
      if (q('.cs-sm-title')) sm.title = q('.cs-sm-title').value.trim();
      if (q('.cs-sm-note')) sm.note = q('.cs-sm-note').value.trim();
    });
  }

  // 係分担表
  const roleCards = root.querySelectorAll('.cs-role-card');
  if (roleCards.length && Array.isArray(draft.roles)) {
    roleCards.forEach(cardEl => {
      const r = draft.roles.find(x => String(x.id) === String(cardEl.dataset.crId));
      if (!r) return;
      const q = s => cardEl.querySelector(s);
      const prevRoleName = String(r.name || '').trim();
      const nextRoleName = q('.cs-cr-name') ? q('.cs-cr-name').value.trim() : prevRoleName;
      if (q('.cs-cr-name')) r.name = nextRoleName;
      if (prevRoleName && nextRoleName && prevRoleName !== nextRoleName && Array.isArray(draft.timeline)) {
        const swapToken = str => String(str || '').split(/([・、,\/＆&\s　＋+]+)/).map(tk => tk === prevRoleName ? nextRoleName : tk).join('');
        draft.timeline.forEach(tr => {
          if (!tr) return;
          if (tr.staff) tr.staff = swapToken(tr.staff);
          if (Array.isArray(tr.checks)) tr.checks.forEach(c => { if (c?.assignee) c.assignee = swapToken(c.assignee); });
          if (Array.isArray(tr.branches)) tr.branches.forEach(br => {
            if (br?.groupLabel) br.groupLabel = swapToken(br.groupLabel);
            if (Array.isArray(br?.checks)) br.checks.forEach(c => { if (c?.assignee) c.assignee = swapToken(c.assignee); });
          });
        });
      }
      if (q('.cs-cr-teacher')) r.teacher = q('.cs-cr-teacher').value.trim();
      if (q('.cs-cr-gtime')) r.gatherTime = q('.cs-cr-gtime').value.trim();
      if (q('.cs-cr-gplace')) r.gatherPlace = q('.cs-cr-gplace').value.trim();
      if (q('.cs-cr-gnote')) r.gatherNote = q('.cs-cr-gnote').value.trim();
      const shRows = cardEl.querySelectorAll('.cs-shift-row');
      if (shRows.length) {
        r.shifts = Array.from(shRows).map((shEl, sIdx) => {
          const checkedEls = Array.from(shEl.querySelectorAll('.cs-sh-member-chk:checked'));
          const memberIds = [...new Set(checkedEls.map(el => String(el.value || '').trim()).filter(Boolean))];
          const checkedNames = checkedEls.map(el => String(el.dataset.memberName || '').trim()).filter(Boolean);
          const guestMembers = [...new Set(
            String(shEl.querySelector('.cs-sh-guests')?.value || '')
              .split(/[、,・\n]+/)
              .map(s => s.trim())
              .filter(Boolean)
          )];
          const members = [...new Set([...checkedNames, ...guestMembers])];
          return {
            id: shEl.dataset.csId || `cs_${sIdx + 1}`,
            label: (shEl.querySelector('.cs-sh-label')?.value || '').trim() || `担当${sIdx + 1}`,
            memberIds,
            guestMembers,
            members
          };
        });
      }
    });
  }

  // 積込リスト
  const packRows = root.querySelectorAll('.cs-pack-row');
  if (packRows.length && Array.isArray(draft.packing)) {
    packRows.forEach(rowEl => {
      const it = draft.packing.find(x => String(x.id) === String(rowEl.dataset.ckId));
      if (!it) return;
      const q = s => rowEl.querySelector(s);
      if (q('.cs-ck-name')) it.name = q('.cs-ck-name').value.trim();
      if (q('.cs-ck-qty')) it.qty = q('.cs-ck-qty').value.trim();
      if (q('.cs-ck-owner')) it.owner = q('.cs-ck-owner').value.trim();
      if (q('.cs-ck-place')) it.place = q('.cs-ck-place').value.trim();
      if (q('.cs-ck-note')) it.note = q('.cs-ck-note').value.trim();
      if (q('.cs-ck-out')) it.checkOut = Boolean(q('.cs-ck-out').checked);
      if (q('.cs-ck-back')) it.checkBack = Boolean(q('.cs-ck-back').checked);
      const subRows = rowEl.querySelectorAll('.cs-pack-sub-row');
      if (subRows.length) {
        it.subItems = Array.from(subRows).map((subEl, sIdx) => ({
          id: subEl.dataset.cksId || `cks_${sIdx + 1}`,
          name: (subEl.querySelector('.cs-cks-name')?.value || '').trim(),
          qty: (subEl.querySelector('.cs-cks-qty')?.value || '').trim(),
          note: (subEl.querySelector('.cs-cks-note')?.value || '').trim(),
          checkOut: Boolean(subEl.querySelector('.cs-cks-out')?.checked),
          checkBack: Boolean(subEl.querySelector('.cs-cks-back')?.checked)
        }));
      } else if (!Array.isArray(it.subItems)) {
        it.subItems = [];
      }
    });
  }
}

function bindConcertTabActions(root, draft, ev, venueName, onRerender, onSwitchTab) {
  if (!root || !draft) return;
  const withSync = fn => () => {
    syncConcertTabsToDraft(root, draft);
    fn();
  };
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);

  // --- 舞台図・立ち位置図 ---
  if (!Array.isArray(draft.stageMaps)) draft.stageMaps = [];
  if (typeof resolveScheduleFileSignedUrl === 'function') {
    root.querySelectorAll('.cs-smap-card[data-smap-signed-id]').forEach(async card => {
      if (card.dataset.smapSignedLoaded === '1') return;
      card.dataset.smapSignedLoaded = '1';
      const smRef = {
        storage: 'supabase',
        bucket: card.dataset.smapBucket || 'event-schedules',
        path: card.dataset.smapPath || '',
        url: card.dataset.smapUrl || ''
      };
      const signed = await resolveScheduleFileSignedUrl(smRef, 300);
      if (!signed || !card.isConnected) return;
      const linkEl = card.querySelector('.cs-sm-preview-link');
      if (!linkEl) return;
      linkEl.href = signed;
      const mime = String(card.dataset.smapMime || '').toLowerCase();
      const nameOrUrl = String(card.dataset.smapName || card.dataset.smapUrl || '');
      const isPdf = mime.includes('pdf') || /\.pdf(\?|$)/i.test(nameOrUrl);
      if (!isPdf) {
        linkEl.className = 'cs-sm-preview-link block rounded-lg overflow-hidden border border-slate-200 bg-slate-50';
        linkEl.innerHTML = `<img src="${esc(signed)}" alt="舞台図" class="w-full h-full" style="object-fit:contain;">`;
      } else {
        linkEl.innerHTML = '<span class="text-base">📄</span><span>PDF ↗</span>';
      }
    });
  }
  let _smapUploading = false;
  root.querySelector('#cs-smap-upload')?.addEventListener('change', async e => {
    if (_smapUploading) { e.target.value = ''; return; }
    syncConcertTabsToDraft(root, draft);
    const inpEl = e.target;
    const files = Array.from(inpEl.files || []);
    inpEl.value = '';
    if (!files.length) return;
    if (typeof uploadEventScheduleFile !== 'function') {
      showToast('アップロード機能が利用できません', 'error');
      return;
    }
    _smapUploading = true;
    inpEl.disabled = true;
    showToast(`📤 舞台図（${files.length}件）をアップロード中…`, 'info');
    let addedCount = 0;
    try {
      for (const file of files) {
        const meta = await uploadEventScheduleFile(ev?.id || 'draft', file, `${ev?.name || '本番'}_舞台図`);
        const baseTitle = String(file.name || '舞台図').replace(/\.[^.]+$/, '');
        draft.stageMaps.push({
          id: mkId('sm'),
          title: baseTitle,
          part: '全体',
          url: String(meta?.url || ''),
          thumbnailUrl: String(meta?.thumbnailUrl || ''),
          driveFileId: String(meta?.driveFileId || ''),
          mime: String(meta?.mime || file.type || ''),
          name: String(meta?.name || file.name || ''),
          note: '',
          storage: String(meta?.storage || ''),
          path: String(meta?.path || ''),
          bucket: String(meta?.bucket || '')
        });
        addedCount++;
      }
      if (root.isConnected) {
        syncConcertTabsToDraft(root, draft);
        onRerender();
      }
      showToast(`📐 舞台図（${addedCount}件）を追加しました（下の保存ボタンで確定してください）`, 'success');
    } catch (err) {
      if (addedCount > 0 && root.isConnected) {
        syncConcertTabsToDraft(root, draft);
        onRerender();
      }
      showToast(`舞台図アップロードエラー: ${err?.message || err}`, 'error');
    } finally {
      _smapUploading = false;
      if (inpEl.isConnected) inpEl.disabled = false;
    }
  });

  root.querySelector('#cs-smap-add-url')?.addEventListener('click', withSync(async () => {
    const rawUrl = await openPromptDialog({
      title: '舞台図のURLを追加',
      message: 'Googleドライブ・画像・Canva等の共有URLを貼り付けてください。',
      label: 'URL',
      placeholder: 'https://...',
      inputType: 'url',
      confirmLabel: '次へ',
      maxLength: 500
    });
    if (rawUrl === null) return;
    const clean = typeof safeHttpUrl === 'function' ? safeHttpUrl(rawUrl) : (String(rawUrl || '').trim());
    if (!clean) { showToast('有効な http(s) URL を入力してください', 'warn'); return; }
    const titleInput = await openPromptDialog({
      title: '舞台図のタイトル',
      label: 'タイトル',
      defaultValue: '舞台図',
      placeholder: '例：第1部 ひな壇立ち位置図',
      confirmLabel: '追加する',
      maxLength: 80
    });
    const title = titleInput ?? '舞台図';
    const fid = typeof extractGoogleDriveFileId === 'function' ? extractGoogleDriveFileId(clean) : '';
    draft.stageMaps.push({
      id: mkId('sm'),
      title: String(title || '舞台図').trim(),
      part: '全体',
      url: clean,
      thumbnailUrl: fid ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fid)}&sz=w1600` : '',
      driveFileId: fid,
      mime: '',
      name: String(title || '舞台図').trim(),
      note: '',
      storage: 'url'
    });
    onRerender();
    showToast('📐 舞台図リンクを追加しました', 'success');
  }));

  root.querySelectorAll('.cs-sm-mv').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.smMv);
      const to = idx + (Number(btn.dataset.smDir) || 0);
      if (idx < 0 || to < 0 || to >= draft.stageMaps.length) return;
      const [m] = draft.stageMaps.splice(idx, 1);
      draft.stageMaps.splice(to, 0, m);
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-sm-rm').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const idx = Number(btn.dataset.smRm);
      if (idx >= 0 && idx < draft.stageMaps.length) {
        const ok = await openConfirmDialog({ title: '舞台図の削除', message: 'この舞台図を削除しますか？', confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
        if (!ok) return;
        draft.stageMaps.splice(idx, 1);
        onRerender();
      }
    }));
  });

  // --- プログラム進行表 ---
  bindConcertRolePickerEvents(root, null, roleName => {
    syncConcertTabsToDraft(root, draft);
    const res = ensureConcertRoleInDraft(draft, roleName);
    onRerender();
    if (res.created) showToast(`✨ 係「${res.role.name}」を新しく作成して割り当てました`, 'success');
  });
  root.querySelector('#cs-prog-toggle-actions')?.addEventListener('click', withSync(() => {
    CS_UI_STATE.showActions = !(CS_UI_STATE.showActions !== false);
    onRerender();
  }));

  const makeActionItem = (preset, partName) => ({
    id: mkId('cp'),
    rowType: 'action',
    part: partName || '第1部',
    orderLabel: '',
    title: preset?.label || '',
    composer: '',
    conductor: '',
    accompanist: '',
    actor: preset?.actor || '',
    moveFrom: preset?.moveFrom || '',
    moveTo: preset?.moveTo || '',
    cue: preset?.cue || '',
    durationSec: Number.isFinite(preset?.durationSec) ? preset.durationSec : 20,
    changeoverSec: 0,
    changeoverMemo: '',
    timeMode: 'auto',
    manualTime: '',
    stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
  });

  root.querySelectorAll('.cs-cp-preset-btn').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const preset = CONCERT_ACTION_PRESETS.find(p => p.key === btn.dataset.cpPreset);
      if (!preset) return;
      CS_UI_STATE.showActions = true;
      const lastPartRow = [...draft.program.items].reverse().find(x => x.rowType === 'item' || x.rowType === 'action');
      draft.program.items.push(makeActionItem(preset, lastPartRow?.part || '第1部'));
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-cp-ins').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const insIdx = Number(btn.dataset.cpIns);
      if (!Number.isFinite(insIdx) || insIdx < 0 || insIdx > draft.program.items.length) return;
      CS_UI_STATE.showActions = true;
      const refRow = draft.program.items[insIdx] || draft.program.items[insIdx - 1];
      const partName = (refRow && (refRow.rowType === 'item' || refRow.rowType === 'action')) ? refRow.part : '第1部';
      draft.program.items.splice(insIdx, 0, makeActionItem(null, partName));
      onRerender();
    }));
  });

  root.querySelector('#cs-prog-start')?.addEventListener('change', withSync(onRerender));
  root.querySelectorAll('.cs-cp-type, .cs-cp-tmode, .cs-cp-mtime, .cs-cp-dmin, .cs-cp-dsec, .cs-cp-cmin, .cs-cp-csec').forEach(el => {
    el.addEventListener('change', withSync(onRerender));
  });

  root.querySelectorAll('.cs-cp-plid').forEach(el => {
    el.addEventListener('change', () => {
      if (el.value === 'ピアノなし') {
        const rowEl = el.closest('.cs-prog-row');
        if (rowEl) {
          const ps = rowEl.querySelector('.cs-cp-pstand');
          const pt = rowEl.querySelector('.cs-cp-ptchair');
          if (ps) ps.checked = false;
          if (pt) pt.checked = false;
        }
      }
      syncConcertTabsToDraft(root, draft);
      onRerender();
    });
  });

  root.querySelectorAll('.cs-cp-pos').forEach(sel => {
    sel.addEventListener('change', withSync(() => {
      const fromIdx = Number(sel.dataset.cpPos);
      const toIdx = Number(sel.value);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx || fromIdx >= draft.program.items.length || toIdx >= draft.program.items.length) return;
      const [m] = draft.program.items.splice(fromIdx, 1);
      draft.program.items.splice(toIdx, 0, m);
      onRerender();
    }));
  });

  root.querySelector('#cs-prog-shift-pm')?.addEventListener('click', withSync(() => {
    draft.program = shiftConcertProgramHours(draft.program, 12);
    if (Array.isArray(draft.timeline) && draft.timeline.some(isProgramSyncedTimelineRow)) {
      draft.timeline = mergeProgramIntoConcertTimeline(draft.timeline, draft.program, venueName);
    }
    onRerender();
    showToast(`🕔 開演時刻を ${draft.program.startTime}（＋12時間）へ一括補正しました`, 'success');
  }));

  root.querySelector('#cs-prog-import-songs')?.addEventListener('click', withSync(() => {
    const imported = extractEventSongsForProgram(ev);
    if (!imported.length) {
      showToast('本番に登録されている曲がありません（先に本番編集で曲を追加するか、定演テンプレをご利用ください）', 'warn');
      return;
    }
    if (!draft.program.items.length) {
      draft.program.items = imported;
      CS_UI_STATE.showImportPanel = false;
      onRerender();
      showToast(`🎵 本番登録曲（${imported.filter(x => x.rowType === 'item').length}曲）を取り込みました`, 'success');
      return;
    }
    CS_UI_STATE.showImportPanel = !CS_UI_STATE.showImportPanel;
    onRerender();
  }));

  root.querySelector('#cs-imp-cancel')?.addEventListener('click', withSync(() => {
    CS_UI_STATE.showImportPanel = false;
    onRerender();
  }));

  root.querySelectorAll('.cs-imp-exec-btn').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const mode = btn.dataset.csImpMode || 'sync_preserve';
      const imported = extractEventSongsForProgram(ev);
      if (!imported.length) return;
      if (mode === 'replace') {
        const ok = await openConfirmDialog({ title: '本番登録曲で置き換える', message: '現在の細かい進行行や設定を消去し、本番登録曲の初期状態で置き換えますか？', confirmLabel: '置き換える', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
        if (!ok) return;
      }
      const beforeCount = draft.program.items.filter(x => x.rowType === 'item').length;
      draft.program.items = mergeImportedSongsIntoProgram(draft.program.items, imported, mode);
      const afterCount = draft.program.items.filter(x => x.rowType === 'item').length;
      CS_UI_STATE.showImportPanel = false;
      onRerender();
      if (mode === 'append_missing') {
        const diff = afterCount - beforeCount;
        showToast(diff > 0 ? `➕ 未追加だった ${diff}曲 をプログラムへ追加しました` : 'すべての本番登録曲がすでに入っています', diff > 0 ? 'success' : 'info');
      } else {
        showToast('🎵 本番登録曲の構成をプログラムへ反映しました', 'success');
      }
    }));
  });

  root.querySelector('#cs-prog-load-tpl')?.addEventListener('click', withSync(() => {
    CS_UI_STATE.showTplPanel = !CS_UI_STATE.showTplPanel;
    CS_UI_STATE.showImportPanel = false;
    onRerender();
  }));
  root.querySelector('#cs-tpl-cancel')?.addEventListener('click', withSync(() => {
    CS_UI_STATE.showTplPanel = false;
    onRerender();
  }));
  root.querySelectorAll('.cs-tpl-pick-btn').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const tplKey = btn.dataset.csTplKey || 'standard_3part';
      const meta = CONCERT_PROGRAM_TEMPLATE_CATALOG.find(x => x.key === tplKey);
      if (draft.program.items.length) {
        const ok = await openConfirmDialog({ title: 'テンプレートで置き換え', message: `「${meta?.label || 'テンプレート'}」の構成で現在のプログラムを置き換えますか？`, confirmLabel: '置き換える', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
        if (!ok) return;
      }
      const tpl = buildConcertProgramTemplateByKey(tplKey, null);
      if (tplKey === 'detailed_full') CS_UI_STATE.showActions = true;
      draft.program.startTime = tpl.startTime || draft.program.startTime || '13:30';
      draft.program.items = tpl.items;
      CS_UI_STATE.showTplPanel = false;
      CS_UI_STATE.showImportPanel = false;
      onRerender();
      showToast(`📋 「${meta?.label || '定演テンプレート'}」を読み込みました`, 'success');
    }));
  });

  root.querySelectorAll('.cs-cp-ins-item').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const insIdx = Number(btn.dataset.cpInsItem);
      if (!Number.isFinite(insIdx) || insIdx < 0 || insIdx > draft.program.items.length) return;
      const refPrev = [...draft.program.items.slice(0, insIdx)].reverse().find(x => x.rowType === 'item')
        || draft.program.items[Math.max(0, insIdx - 1)]
        || null;
      const partName = (refPrev && (refPrev.rowType === 'item' || refPrev.rowType === 'action') && refPrev.part) ? refPrev.part : '第1部';
      const newItem = {
        id: mkId('cp'),
        rowType: 'item',
        part: partName,
        orderLabel: '',
        title: '',
        composer: '',
        conductor: refPrev?.conductor || String(ev?.conductor || ''),
        accompanist: refPrev?.accompanist || String(ev?.accompanist || ''),
        actor: '',
        moveFrom: '',
        moveTo: '',
        cue: '',
        durationSec: 240,
        changeoverSec: 30,
        changeoverMemo: '',
        timeMode: 'auto',
        manualTime: '',
        stageSetup: cloneConcertStageSetup(refPrev?.stageSetup)
      };
      draft.program.items.splice(insIdx, 0, newItem);
      onRerender();
      root.querySelector(`[data-cp-id="${String(newItem.id).replace(/"/g, '')}"] .cs-cp-title`)?.focus();
    }));
  });

  root.querySelector('#cs-prog-sync-timeline')?.addEventListener('click', withSync(async () => {
    const generated = buildConcertTimelineRowsFromProgram(draft.program, venueName);
    if (!generated.length) return;
    const existingSyncCount = (draft.timeline || []).filter(isProgramSyncedTimelineRow).length;
    const msg = existingSyncCount > 0
      ? `「進行表」内のプログラム反映行（旧${existingSyncCount}行・重複含む）を最新の${generated.length}行で上書き更新しますか？\n（※集合・搬入・リハ・解散などの手動行程はそのまま残ります）`
      : `プログラムの各部・休憩・ベル・終演（${generated.length}行）を「進行表」タブへ反映しますか？`;
    const ok = await openConfirmDialog({ title: '進行表へ各部時刻を反映', message: msg, confirmLabel: '反映する', cancelLabel: 'キャンセル', tone: 'primary', stackButtons: true });
    if (!ok) return;
    draft.timeline = mergeProgramIntoConcertTimeline(draft.timeline, draft.program, venueName);
    if (typeof onSwitchTab === 'function') onSwitchTab('timeline');
    else onRerender();
    showToast('🔄 進行表の各部・ベル時刻を最新に更新しました（重複解消済）', 'success');
  }));

  root.querySelectorAll('.cs-cp-add-btn').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const rType = btn.dataset.cpAdd || 'item';
      const lastItem = [...draft.program.items].reverse().find(x => x.rowType === 'item');
      if (rType === 'action') {
        CS_UI_STATE.showActions = true;
        draft.program.items.push(makeActionItem(null, lastItem?.part || '第1部'));
        onRerender();
        return;
      }
      const part = rType === 'item' ? (lastItem?.part || '第1部') : '全体';
      draft.program.items.push({
        id: mkId('cp'),
        rowType: rType,
        part,
        orderLabel: rType === 'break' ? '休憩' : (rType === 'ending' ? '終演' : ''),
        title: rType === 'break' ? '休憩' : (rType === 'ending' ? '終演・お見送り' : ''),
        composer: '',
        conductor: lastItem?.conductor || String(ev?.conductor || ''),
        accompanist: lastItem?.accompanist || String(ev?.accompanist || ''),
        actor: '',
        moveFrom: '',
        moveTo: '',
        cue: '',
        durationSec: rType === 'break' ? 600 : (rType === 'ending' ? 0 : 240),
        changeoverSec: rType === 'item' ? 30 : 0,
        changeoverMemo: '',
        timeMode: 'auto',
        manualTime: '',
        stageSetup: rType === 'item'
          ? cloneConcertStageSetup(lastItem?.stageSetup)
          : { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
      });
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-cp-copy-prev').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.cpCopyPrev);
      if (idx <= 0 || idx >= draft.program.items.length) return;
      const prevItem = [...draft.program.items.slice(0, idx)].reverse().find(x => x.rowType === 'item');
      if (!prevItem) return;
      draft.program.items[idx].stageSetup = cloneConcertStageSetup(prevItem.stageSetup);
      onRerender();
      showToast('⬆ 前の曲の舞台設定をコピーしました', 'success');
    }));
  });

  root.querySelectorAll('.cs-cp-prop-part').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.cpPropPart);
      const cnt = propagateConcertStageSetupDown(draft.program.items, idx, true);
      if (!cnt) return;
      onRerender();
      showToast(`⬇ 同じ部の下の${cnt}曲へ舞台設定を引き継ぎました`, 'success');
    }));
  });

  root.querySelectorAll('.cs-cp-prop-all').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const idx = Number(btn.dataset.cpPropAll);
      const ok = await openConfirmDialog({ title: '全曲の舞台設定を上書き', message: 'この曲より後ろの全曲（他の部を含む）の舞台設定を上書きしますか？', confirmLabel: '上書きする', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
      if (!ok) return;
      const cnt = propagateConcertStageSetupDown(draft.program.items, idx, false);
      if (!cnt) return;
      onRerender();
      showToast(`⬇ 以降の全${cnt}曲へ舞台設定を引き継ぎました`, 'success');
    }));
  });

  root.querySelectorAll('.cs-cp-mv').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.cpMv);
      const to = idx + (Number(btn.dataset.cpDir) || 0);
      if (idx < 0 || to < 0 || to >= draft.program.items.length) return;
      const [m] = draft.program.items.splice(idx, 1);
      draft.program.items.splice(to, 0, m);
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-cp-rm').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const idx = Number(btn.dataset.cpRm);
      if (idx >= 0 && idx < draft.program.items.length) {
        const it = draft.program.items[idx];
        if (it && String(it.title || '').trim()) {
          const ok = await openConfirmDialog({ title: 'プログラム行の削除', message: `「${it.title}」をプログラムから削除しますか？`, confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
          if (!ok) return;
        }
        draft.program.items.splice(idx, 1);
        onRerender();
      }
    }));
  });

  // --- 係分担表 ---
  root.querySelectorAll('.cs-roles-load-tpl-btn').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const mode = btn.dataset.rolesTpl === 'full_10' ? 'full_10' : 'standard_6';
      const label = mode === 'full_10' ? '大規模10係フルテンプレート' : '標準6係テンプレート';
      if (draft.roles.length) {
        const ok = await openConfirmDialog({ title: '係分担表をテンプレートで置き換え', message: `定期演奏会の「${label}」で現在の係分担表を置き換えますか？`, confirmLabel: '置き換える', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
        if (!ok) return;
      }
      draft.roles = buildDefaultConcertRolesTemplate(mode);
      onRerender();
      showToast(`📋 定期演奏会の${label}を読み込みました`, 'success');
    }));
  });

  root.querySelectorAll('.cs-role-quick-add-btn').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const roleName = String(btn.dataset.roleQuickAdd || '').trim();
      const res = ensureConcertRoleInDraft(draft, roleName, { shiftLabel: 'メンバー' });
      onRerender();
      if (res.created) {
        showToast(`🎓 「${res.role.name}」係を追加しました（進行表・当日タスクでも選択できます）`, 'success');
      } else {
        showToast(`「${roleName}」はすでに係分担表に登録されています`, 'info');
      }
    }));
  });

  root.querySelector('#cs-roles-add-btn')?.addEventListener('click', withSync(() => {
    draft.roles.push({
      id: mkId('cr'), name: '', gatherTime: '', gatherPlace: '', gatherNote: '', teacher: '',
      prepTasks: '', showTasks: '', cleanupTasks: '',
      shifts: [{ id: mkId('cs'), label: '担当者', memberIds: [], guestMembers: [], members: [] }]
    });
    onRerender();
  }));

  root.querySelectorAll('.cs-cr-mv').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.crMv);
      const to = idx + (Number(btn.dataset.crDir) || 0);
      if (idx < 0 || to < 0 || to >= draft.roles.length) return;
      const [m] = draft.roles.splice(idx, 1);
      draft.roles.splice(to, 0, m);
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-cr-rm').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const idx = Number(btn.dataset.crRm);
      if (idx >= 0 && idx < draft.roles.length) {
        const r = draft.roles[idx];
        const hasContent = r && (String(r.name || '').trim() || (Array.isArray(r.shifts) && r.shifts.some(sh => (sh.memberIds?.length || 0) + (sh.guestMembers?.length || 0) > 0)));
        if (hasContent) {
          const ok = await openConfirmDialog({ title: '係カードの削除', message: `係「${r.name || '名称未設定'}」とシフト割当を削除しますか？`, confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
          if (!ok) return;
        }
        draft.roles.splice(idx, 1);
        onRerender();
      }
    }));
  });

  root.querySelectorAll('.cs-cr-add-shift').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const rIdx = Number(btn.dataset.crAddShift);
      const r = draft.roles[rIdx];
      if (!r) return;
      if (!Array.isArray(r.shifts)) r.shifts = [];
      r.shifts.push({ id: mkId('cs'), label: `シフト${r.shifts.length + 1}`, members: [] });
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-cr-rm-shift').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const r = draft.roles[Number(btn.dataset.crRmShiftR)];
      const sIdx = Number(btn.dataset.crRmShiftS);
      if (r && Array.isArray(r.shifts) && r.shifts.length > 1) {
        r.shifts.splice(sIdx, 1);
        onRerender();
      }
    }));
  });

  // シフト行の生徒チップ選択UI（トグル・チェック連動・バッジ解除・外部入力）
  root.querySelectorAll('.cs-shift-row').forEach(shEl => {
    const toggleBtn = shEl.querySelector('.cs-sh-picker-toggle');
    const pickerEl = shEl.querySelector('.cs-sh-picker');
    const guestToggleBtn = shEl.querySelector('.cs-sh-guest-toggle');
    const guestBarEl = shEl.querySelector('.cs-sh-guest-bar');
    const badgesEl = shEl.querySelector('.cs-sh-badges');
    const countEl = shEl.querySelector('.cs-sh-count');
    const guestInput = shEl.querySelector('.cs-sh-guests');

    const refreshShiftBadges = () => {
      const chks = Array.from(shEl.querySelectorAll('.cs-sh-member-chk'));
      const selected = [];
      chks.forEach(chk => {
        const lbl = chk.closest('.cs-sh-chip');
        if (lbl) {
          lbl.className = `cs-sh-chip inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-extrabold cursor-pointer select-none transition focus-within:ring-2 focus-within:ring-indigo-500 ${chk.checked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white hover:bg-indigo-50 text-slate-700 border-slate-200'}`;
        }
        if (chk.checked) {
          selected.push({ id: chk.value, name: chk.dataset.memberName || '部員' });
        }
      });
      const guests = [...new Set(
        String(guestInput?.value || '')
          .split(/[、,・\n]+/)
          .map(s => s.trim())
          .filter(Boolean)
      )];
      const total = selected.length + guests.length;
      if (countEl) countEl.textContent = String(total);
      if (badgesEl) {
        badgesEl.innerHTML = [
          ...selected.map(s => `<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(s.name)}<button type="button" data-rm-mid="${esc(s.id)}" class="cs-sh-rm-badge ml-0.5 text-indigo-600 hover:text-rose-600 font-bold leading-none">×</button></span>`),
          ...guests.map(gn => `<span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-extrabold">${esc(gn)}<button type="button" data-rm-guest="${esc(gn)}" class="cs-sh-rm-guest ml-0.5 text-amber-700 hover:text-rose-600 font-bold leading-none">×</button></span>`),
          ...(total === 0 ? ['<span class="text-[10px] text-slate-400">未割当</span>'] : [])
        ].join('');
      }
    };

    toggleBtn?.addEventListener('click', () => {
      pickerEl?.classList.toggle('hidden');
    });

    guestToggleBtn?.addEventListener('click', () => {
      guestBarEl?.classList.toggle('hidden');
      if (guestBarEl && !guestBarEl.classList.contains('hidden')) {
        guestInput?.focus();
      }
    });

    shEl.querySelectorAll('.cs-sh-member-chk').forEach(chk => {
      chk.addEventListener('change', refreshShiftBadges);
    });

    shEl.querySelectorAll('.cs-sh-gen-btn').forEach(genBtn => {
      genBtn.addEventListener('click', () => {
        const targetGen = genBtn.dataset.shGenToggle || '';
        const genChks = Array.from(shEl.querySelectorAll('.cs-sh-member-chk'))
          .filter(c => (c.dataset.memberGen || '') === targetGen);
        if (!genChks.length) return;
        const allChecked = genChks.every(c => c.checked);
        genChks.forEach(c => { c.checked = !allChecked; });
        refreshShiftBadges();
      });
    });

    guestInput?.addEventListener('input', refreshShiftBadges);

    badgesEl?.addEventListener('click', e => {
      const rmBtn = e.target.closest('.cs-sh-rm-badge');
      if (rmBtn) {
        const mid = rmBtn.dataset.rmMid || '';
        const targetChk = Array.from(shEl.querySelectorAll('.cs-sh-member-chk')).find(c => c.value === mid);
        if (targetChk) {
          targetChk.checked = false;
          refreshShiftBadges();
        }
        return;
      }
      const rmGuestBtn = e.target.closest('.cs-sh-rm-guest');
      if (rmGuestBtn && guestInput) {
        const targetName = rmGuestBtn.dataset.rmGuest || '';
        const nextGuests = String(guestInput.value || '')
          .split(/[、,・\n]+/)
          .map(s => s.trim())
          .filter(s => s && s !== targetName);
        guestInput.value = nextGuests.join('、');
        refreshShiftBadges();
      }
    });
  });

  // 係カード ⇔ 進行表 当日タスク双方向リンク操作
  root.querySelectorAll('.cs-jump-tl-btn').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      if (typeof onSwitchTab === 'function') onSwitchTab('timeline');
    }));
  });

  root.querySelectorAll('.cs-cr-slot-quick-add').forEach(btn => {
    btn.addEventListener('click', () => {
      const cardEl = btn.closest('.cs-role-card');
      const sel = cardEl?.querySelector('.cs-cr-link-target');
      const inp = cardEl?.querySelector('.cs-cr-link-text');
      const targetKey = btn.dataset.crSlotTarget || '';
      if (sel && targetKey) sel.value = targetKey;
      if (inp) {
        inp.focus();
        try { inp.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
      }
    });
  });

  root.querySelectorAll('.cs-cr-link-add').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const rIdx = Number(btn.dataset.crLinkAdd);
      const r = draft.roles[rIdx];
      const cardEl = btn.closest('.cs-role-card');
      if (!r || !r.name || !cardEl) {
        showToast('先に係名を入力してください', 'warn');
        return;
      }
      const targetVal = String(cardEl.querySelector('.cs-cr-link-target')?.value || '');
      const textVal = String(cardEl.querySelector('.cs-cr-link-text')?.value || '').trim();
      if (!textVal) {
        showToast('追加する当日タスク内容を入力してください', 'warn');
        return;
      }
      const [rowId, branchId] = targetVal.split('::');
      const tlRow = (Array.isArray(draft.timeline) ? draft.timeline : []).find(x => String(x?.id) === rowId);
      if (!tlRow) {
        showToast('対象の進行表行が見つかりません', 'warn');
        return;
      }
      const newChk = { id: mkId('dtc'), text: textVal, assignee: r.name, done: false, doneBy: '', doneAt: '' };
      if (branchId) {
        const br = (Array.isArray(tlRow.branches) ? tlRow.branches : []).find(b => String(b?.id) === branchId);
        if (!br) {
          showToast('対象の進行表分岐が見つかりません', 'warn');
          return;
        }
        if (!Array.isArray(br.checks)) br.checks = [];
        br.checks.push(newChk);
      } else {
        if (!Array.isArray(tlRow.checks)) tlRow.checks = [];
        tlRow.checks.push(newChk);
      }
      onRerender();
      showToast(`🔗 「${r.name}」の当日タスクを進行表へ追加しました`, 'success');
    }));
  });

  root.querySelectorAll('.cs-cr-link-text').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        inp.closest('.cs-role-card')?.querySelector('.cs-cr-link-add')?.click();
      }
    });
  });

  root.querySelectorAll('.cs-cr-unlink-chk').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const rowId = btn.dataset.crUnlinkRow || '';
      const branchId = btn.dataset.crUnlinkBr || '';
      const checkId = btn.dataset.crUnlinkChk || '';
      const tlRow = (Array.isArray(draft.timeline) ? draft.timeline : []).find(x => String(x?.id) === rowId);
      if (!tlRow) return;
      if (branchId) {
        const br = (Array.isArray(tlRow.branches) ? tlRow.branches : []).find(b => String(b?.id) === branchId);
        if (br && Array.isArray(br.checks)) {
          br.checks = br.checks.filter(c => String(c?.id) !== checkId);
        }
      } else if (Array.isArray(tlRow.checks)) {
        tlRow.checks = tlRow.checks.filter(c => String(c?.id) !== checkId);
      }
      onRerender();
      showToast('進行表から当日タスクを削除しました', 'info');
    }));
  });

  // --- 積込リスト ---
  root.querySelector('#cs-pack-load-tpl')?.addEventListener('click', withSync(async () => {
    if (draft.packing.length) {
      const ok = await openConfirmDialog({ title: '積込リストをテンプレートで置き換え', message: '定期演奏会の標準積込リスト（11点）で置き換えますか？', confirmLabel: '置き換える', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
      if (!ok) return;
    }
    draft.packing = buildDefaultConcertPackingTemplate();
    onRerender();
    showToast('📋 定期演奏会の標準積込リストを読み込みました', 'success');
  }));

  root.querySelector('#cs-pack-add-btn')?.addEventListener('click', withSync(() => {
    draft.packing.push({ id: mkId('ck'), category: 'instruments', name: '', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false, subItems: [] });
    onRerender();
  }));

  root.querySelectorAll('.cs-ck-add-cat').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const cat = btn.dataset.ckAddCat || 'instruments';
      draft.packing.push({ id: mkId('ck'), category: cat, name: '', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false, subItems: [] });
      onRerender();
    }));
  });

  const appendSubItemToPacking = pIdx => {
    const parent = draft.packing[pIdx];
    if (!parent) return null;
    if (!Array.isArray(parent.subItems)) parent.subItems = [];
    const sub = { id: mkId('cks'), name: '', qty: '1', note: '', checkOut: false, checkBack: false };
    parent.subItems.push(sub);
    return sub;
  };
  root.querySelectorAll('.cs-ck-add-sub').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const pIdx = Number(btn.dataset.ckAddSub);
      const created = appendSubItemToPacking(pIdx);
      onRerender();
      if (created) {
        root.querySelector(`[data-cks-id="${String(created.id).replace(/"/g, '')}"] .cs-cks-name`)?.focus();
      }
    }));
  });
  root.querySelectorAll('.cs-cks-name').forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        const pIdx = Number(inp.dataset.ckSubEnter);
        syncConcertTabsToDraft(root, draft);
        const created = appendSubItemToPacking(pIdx);
        onRerender();
        if (created) {
          root.querySelector(`[data-cks-id="${String(created.id).replace(/"/g, '')}"] .cs-cks-name`)?.focus();
        }
      }
    });
  });
  root.querySelectorAll('.cs-ck-rm-sub').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const parent = draft.packing[Number(btn.dataset.ckRmSubP)];
      const sIdx = Number(btn.dataset.ckRmSubS);
      if (parent && Array.isArray(parent.subItems) && sIdx >= 0 && sIdx < parent.subItems.length) {
        const sub = parent.subItems[sIdx];
        if (sub && String(sub.name || '').trim()) {
          const ok = await openConfirmDialog({ title: 'セット中身の削除', message: `「${sub.name}」を削除しますか？`, confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
          if (!ok) return;
        }
        parent.subItems.splice(sIdx, 1);
        onRerender();
      }
    }));
  });

  root.querySelectorAll('.cs-ck-rm').forEach(btn => {
    btn.addEventListener('click', withSync(async () => {
      const idx = Number(btn.dataset.ckRm);
      if (idx >= 0 && idx < draft.packing.length) {
        const it = draft.packing[idx];
        const hasContent = it && (String(it.name || '').trim() || (Array.isArray(it.subItems) && it.subItems.length > 0));
        if (hasContent) {
          const ok = await openConfirmDialog({ title: '積込品目の削除', message: `「${it.name || 'この項目'}」${it.subItems?.length ? `（中身${it.subItems.length}点含む）` : ''}を削除しますか？`, confirmLabel: '削除する', cancelLabel: 'キャンセル', tone: 'danger', stackButtons: true });
          if (!ok) return;
        }
        draft.packing.splice(idx, 1);
        onRerender();
      }
    }));
  });
}

// ----------------------------------------------------------------------------
// 6. A4印刷・PDF出力（自動改ページ分割・高視認性デザイン・紙面プレビュー対応）
// ----------------------------------------------------------------------------
function buildConcertPrintStyles(posterMode = false) {
  const baseFont = posterMode ? '12.5px' : '10px';
  const songFont = posterMode ? '15px' : '11.8px';
  const actFont = posterMode ? '10.8px' : '9px';
  const cellPad = posterMode ? '6px 8px' : '2.5px 5px';
  const actPad = posterMode ? '3.5px 7px' : '1.8px 5px';
  const timeStartFont = posterMode ? '15px' : '11.5px';
  const timeSubFont = posterMode ? '10px' : '8.2px';
  return `
    <style>
      @page {
        size: A4 portrait;
        margin: 10mm 12mm;
        @top-left { content: " "; }
        @top-center { content: " "; }
        @top-right { content: " "; }
        @bottom-left { content: " "; }
        @bottom-center {
          content: counter(page) " / " counter(pages);
          font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif;
          font-size: 8.5pt;
          font-weight: 700;
          color: #475569;
        }
        @bottom-right { content: " "; }
      }
      .cs-sheet, .cs-sheet *, .cs-sheet *::before, .cs-sheet *::after {
        box-sizing: border-box;
        --font-sans: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important;
        font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .cs-sheet {
        --cs-ink: #0f172a;
        --cs-ink-mid: #1e293b;
        --cs-ink-sub: #334155;
        --cs-ink-muted: #475569;
        --cs-border: #cbd5e1;
        --cs-border-mid: #94a3b8;
        --cs-border-strong: #0f172a;
        --cs-bg: #ffffff;
        --cs-bg-subtle: #f8fafc;
        --cs-bg-head: #f1f5f9;
        --cs-bg-tag: #e2e8f0;
        --cs-bg-accent: #eef2ff;
        color: var(--cs-ink);
        font-size: ${baseFont};
        line-height: 1.3;
      }
      .cs-vector-sheet {
        background: var(--cs-bg);
        width: 100%;
        break-after: page;
        page-break-after: always;
      }
      .cs-vector-sheet:last-child {
        break-after: auto;
        page-break-after: auto;
      }
      .cs-num { font-variant-numeric: tabular-nums; white-space: nowrap; letter-spacing: 0; }
      .cs-nowrap { white-space: nowrap; display: inline-block; }
      .cs-empty-dash { color: var(--cs-ink-muted); font-weight: 500; }
      .cs-place-cell {
        white-space: normal;
        word-break: break-word;
        overflow-wrap: anywhere;
        overflow: visible !important;
        text-overflow: clip !important;
        line-height: 1.38;
      }
      .cs-head {
        border-bottom: 2px solid var(--cs-border-strong);
        padding-bottom: 4px;
        margin-bottom: 5px;
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        flex-wrap: nowrap;
        gap: 8px;
      }
      .cs-head-left { display: flex; align-items: baseline; gap: 10px; white-space: nowrap; flex-shrink: 0; min-width: 0; }
      .cs-doc-tag {
        display: inline-block;
        background: var(--cs-bg-tag);
        color: var(--cs-ink);
        border: 1.2px solid var(--cs-border-strong);
        font-size: ${posterMode ? '11px' : '9.2px'};
        font-weight: 800;
        padding: 1.5px 7px;
        border-radius: 3px;
        letter-spacing: 0.04em;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .cs-head-title {
        display: inline-block;
        font-size: ${posterMode ? '18.5px' : '15px'};
        font-weight: 800;
        color: #0f172a;
        margin: 0;
        line-height: 1.25;
        white-space: nowrap;
      }
      .cs-head-cont {
        font-size: ${posterMode ? '12px' : '10px'};
        font-weight: 700;
        color: #334155;
        margin-left: 4px;
      }
      .cs-head-meta {
        font-size: ${posterMode ? '11.5px' : '9.8px'};
        font-weight: 700;
        color: #1e293b;
        text-align: right;
        white-space: nowrap;
      }
      .cs-keybar {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 6px;
        margin-bottom: 6px;
      }
      .cs-keybar-5 {
        grid-template-columns: repeat(5, 1fr);
      }
      .cs-keybar-3 {
        grid-template-columns: repeat(3, 1fr);
      }
      .cs-keycell {
        border: 1.2px solid #475569;
        border-left: 3.5px solid #0f172a;
        background: #f8fafc;
        border-radius: 3px;
        padding: 4px 8px;
      }
      .cs-keycell-lbl { font-size: 8.5px; font-weight: 800; color: #334155; }
      .cs-keycell-val { font-size: ${posterMode ? '14.5px' : '12.5px'}; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; line-height: 1.25; }
      .cs-keycell-sub { font-size: 8.5px; color: #334155; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

      .cs-tbl { width: 100%; border-collapse: collapse; margin-bottom: 8px; table-layout: fixed; }
      .cs-tbl thead { display: table-header-group; }
      .cs-tbl tfoot { display: table-footer-group; }
      .cs-tbl tr { break-inside: avoid; page-break-inside: avoid; }
      .cs-tbl th {
        background: #e2e8f0;
        color: #0f172a;
        font-weight: 800;
        font-size: ${posterMode ? '11px' : '9.5px'};
        padding: 5px 6px;
        border: 1.2px solid #334155;
        text-align: left;
        letter-spacing: 0.02em;
        white-space: nowrap;
      }
      .cs-tbl td {
        padding: ${cellPad};
        border-top: 1px solid #94a3b8;
        border-bottom: 1px solid #94a3b8;
        border-left: 1px solid #cbd5e1;
        border-right: 1px solid #cbd5e1;
        vertical-align: top;
        word-break: break-word;
        overflow-wrap: break-word;
        overflow: visible !important;
        height: auto !important;
        max-height: none !important;
        color: #0f172a;
      }
      .cs-tbl tr td:first-child { border-left: 1.2px solid #475569; }
      .cs-tbl tr td:last-child { border-right: 1.2px solid #475569; }

      /* 時刻2段表示＆同時並行続き表示 */
      .cs-time-cell { text-align: center; overflow-wrap: break-word; }
      .cs-time-start {
        display: block;
        font-size: ${timeStartFont};
        font-weight: 800;
        color: #0f172a;
        line-height: 1.15;
        font-variant-numeric: tabular-nums;
      }
      .cs-time-sub {
        display: block;
        font-size: ${timeSubFont};
        font-weight: 700;
        color: #334155;
        line-height: 1.22;
        margin-top: 1px;
        font-variant-numeric: tabular-nums;
      }
      .cs-time-dur {
        display: block;
        font-size: ${posterMode ? '9.2px' : '7.8px'};
        font-weight: 700;
        color: #475569;
        line-height: 1.2;
        margin-top: 1px;
        font-variant-numeric: tabular-nums;
        white-space: normal;
        word-break: keep-all;
        overflow-wrap: break-word;
      }
      .cs-time-cont {
        display: block;
        font-size: ${timeSubFont};
        font-weight: 700;
        color: #475569;
        line-height: 1.25;
        font-variant-numeric: tabular-nums;
      }
      .cs-time-cont-lbl {
        display: inline-block;
        font-size: 7.5px;
        font-weight: 800;
        color: #334155;
        border: 1px solid #64748b;
        border-radius: 2px;
        padding: 0 3px;
        margin-top: 2px;
      }
      .cs-parallel-badge {
        display: inline-block;
        margin-top: 3px;
        padding: 0.5px 3px;
        font-size: 7.5px;
        font-weight: 800;
        color: #0f172a;
        background: #ffffff;
        border: 1px solid #0f172a;
        border-radius: 2px;
        white-space: nowrap;
        max-width: 100%;
        box-sizing: border-box;
      }

      /* 同時並行グループ行：上罫線を破線で繋ぎつつ、どの行で改ページされても独立成立 */
      .cs-tl-parallel-first td { padding-bottom: 4px; }
      .cs-tl-parallel-first td:first-child { border-left: 4px solid #334155 !important; }
      .cs-tl-parallel-cont td { border-top: 1px dashed #94a3b8 !important; padding-top: 4px; padding-bottom: 4px; }
      .cs-tl-parallel-cont td:first-child { border-left: 4px solid #64748b !important; }

      /* 空白時間（ギャップ）バッファ行 */
      .cs-tl-gap td {
        background: #f8fafc !important;
        color: #475569 !important;
        border-top: 1px dashed #cbd5e1 !important;
        border-bottom: 1px dashed #cbd5e1 !important;
        padding-top: 3px !important;
        padding-bottom: 3px !important;
        font-size: ${posterMode ? '10px' : '8.8px'};
      }
      .cs-tl-gap td:first-child { border-left: 2px dotted #64748b !important; }

      /* 進行表：モノクロ高コントラスト対応（枠線・左ボーダー太さ＋高視認性文字） */
      .cs-tl-milestone td {
        background: #eef2ff !important;
        color: #0f172a !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .cs-tl-milestone td:first-child { border-left: 5.5px solid #0f172a !important; }
      .cs-tl-stage td { background: #eef2ff !important; color: #0f172a !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      .cs-tl-stage td:first-child { border-left: 5.5px solid #0f172a !important; }
      .cs-tl-bell td { background: #ffffff !important; color: #0f172a !important; }
      .cs-tl-bell td:first-child { border-left: 3.5px dashed #334155 !important; }
      .cs-tl-break td { background: #f8fafc !important; color: #1e293b !important; }
      .cs-tl-break td:first-child { border-left: 3.5px solid #64748b !important; }
      .cs-tl-deadline td { background: #f8fafc !important; color: #0f172a !important; }
      .cs-tl-deadline td:first-child { border-left: 4.5px solid #0f172a !important; }
      .cs-tl-gather td { background: #f8fafc !important; color: #0f172a !important; }
      .cs-tl-gather td:first-child { border-left: 4px solid #334155 !important; }
      .cs-tl-rehearsal td { background: #ffffff !important; color: #0f172a !important; }
      .cs-tl-rehearsal td:first-child { border-left: 4px double #334155 !important; }

      .cs-kbadge {
        display: inline-block;
        font-size: 8px;
        font-weight: 800;
        padding: 0.5px 4.5px;
        border-radius: 2px;
        margin-right: 4px;
        vertical-align: 1px;
        white-space: nowrap;
        border: 1px solid #334155;
        background: #f8fafc;
        color: #0f172a;
      }
      .cs-kb-role { background: #e2e8f0; color: #0f172a; border: 1px solid #475569; margin-left: 5px; margin-right: 0; }
      .cs-kb-stage { background: #e2e8f0; color: #0f172a; border: 1.2px solid #0f172a; }
      .cs-kb-bell { background: #ffffff; color: #0f172a; border: 1px dashed #334155; }
      .cs-kb-break { background: #f1f5f9; color: #1e293b; border-color: #64748b; }
      .cs-kb-deadline { background: #e2e8f0; color: #0f172a; border: 1.2px solid #0f172a; }
      .cs-kb-gather { background: #f8fafc; color: #0f172a; border-color: #334155; }
      .cs-kb-rehearsal { background: #f8fafc; color: #0f172a; border-color: #334155; }

      .cs-staff-label {
        display: inline-block;
        font-weight: 800;
        color: #0f172a;
        background: #f1f5f9;
        border: 1px solid #475569;
        border-radius: 2px;
        padding: 1px 5px;
        font-size: ${posterMode ? '10.2px' : '8.5px'};
        line-height: 1.32;
        max-width: 100%;
        white-space: nowrap;
      }
      .cs-staff-label-wrap {
        white-space: normal;
        word-break: keep-all;
        overflow-wrap: anywhere;
      }
      .cs-chk-grp-hd {
        margin: 4px 0 2px;
        font-size: ${posterMode ? '9.6px' : '8.2px'};
        font-weight: 800;
        color: #0f172a;
      }
      .cs-chk-grp-hd:first-child { margin-top: 0; }
      .cs-role-chip {
        display: inline-block;
        font-size: ${posterMode ? '9.2px' : '8px'};
        font-weight: 800;
        color: #0f172a !important;
        background: #f1f5f9;
        border: 1px solid #64748b;
        border-radius: 2px;
        padding: 0 3px;
        margin-right: 0;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .cs-person-line {
        display: flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        margin-bottom: 1.5px;
      }
      .cs-person-line:last-child { margin-bottom: 0; }
      .cs-person-name {
        white-space: nowrap;
        display: inline-block;
        color: #0f172a;
      }
      .cs-pack-chk-th {
        text-align: center !important;
        white-space: nowrap !important;
        vertical-align: middle !important;
        padding: 4px 2px !important;
        border: 1px solid #334155 !important;
        overflow: visible !important;
      }
      .cs-pack-chk-td {
        text-align: center !important;
        white-space: nowrap !important;
        vertical-align: middle !important;
        padding: 4px 2px !important;
        border: 1px solid #cbd5e1 !important;
        height: auto !important;
        line-height: normal !important;
        overflow: visible !important;
      }
      .cs-pack-chk {
        display: inline-block;
        width: ${posterMode ? '13px' : '11px'};
        height: ${posterMode ? '13px' : '11px'};
        border: 1.2px solid #334155;
        border-radius: 1.5px;
        background: #ffffff;
        vertical-align: middle;
        position: relative;
      }
      .cs-pack-chk.cs-chk-box-done {
        background: #e2e8f0;
        border-color: #0f172a;
      }
      .cs-pack-chk.cs-chk-box-done::after {
        content: "";
        position: absolute;
        left: 2.5px;
        top: 0.5px;
        width: 3.5px;
        height: 6.5px;
        border: solid #0f172a;
        border-width: 0 1.6px 1.6px 0;
        transform: rotate(45deg);
      }

      /* 進行内タスク：固定CSSチェックボックス＋flex整列（2行折り返しでも頭揃え） */
      .cs-chk-list {
        margin-top: 2.5px;
        padding-top: 2px;
        border-top: 1px dashed #94a3b8;
        font-weight: 500;
      }
      .cs-chk-list-plain {
        margin-top: 1px;
        padding-top: 0;
        border-top: none;
      }
      .cs-chk-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 6px;
        width: 100%;
        font-size: ${posterMode ? '10.6px' : '9px'};
        line-height: 1.27;
        height: auto !important;
        max-height: none !important;
        padding-bottom: 0;
        color: #0f172a;
        margin-top: 1px;
        overflow: visible !important;
      }
      .cs-chk-row:first-child { margin-top: 0; }
      .cs-chk-main {
        display: flex;
        align-items: flex-start;
        gap: 5px;
        flex: 1 1 auto;
        min-width: 0;
        overflow: visible !important;
      }
      .cs-chk-svg-wrap {
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
        margin-top: 1.5px;
        overflow: visible !important;
      }
      .cs-chk-txt {
        flex: 1 1 auto;
        min-width: 0;
        white-space: normal;
        word-break: break-word;
        overflow-wrap: break-word;
        line-height: 1.27;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .cs-chk-who {
        display: inline-block;
        margin-left: 0;
        padding: 0 4px;
        border-radius: 2px;
        background: #f8fafc !important;
        border: 1px solid #94a3b8 !important;
        color: #1e293b !important;
        opacity: 1 !important;
        font-size: ${posterMode ? '9.2px' : '7.8px'};
        font-weight: 700;
        white-space: nowrap !important;
        flex: 0 0 auto !important;
        flex-shrink: 0 !important;
        max-width: none !important;
        overflow: visible !important;
      }
      .cs-chk-who-accent {
        background: #e2e8f0 !important;
        border: 1.2px solid #0f172a !important;
        color: #0f172a !important;
        opacity: 1 !important;
      }

      /* プログラム進行表：部見出し帯・曲行強調・進行行コンパクト */
      .cs-part-banner-tr {
        break-after: avoid;
        page-break-after: avoid;
      }
      .cs-part-tbody-keep, .cs-song-group-keep {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .cs-prog-break-after-page {
        break-after: page;
        page-break-after: always;
      }
      .cs-part-banner-tr td {
        background: #e2e8f0 !important;
        color: #0f172a !important;
        font-weight: 800;
        font-size: ${posterMode ? '13px' : '10.8px'};
        padding: 4.5px 8px !important;
        border-top: 1.5px solid #334155 !important;
        border-bottom: 1.5px solid #64748b !important;
        border-left: 5px solid #0f172a !important;
      }
      .cs-part-cont-tr td {
        background: #f1f5f9 !important;
        color: #1e293b !important;
        font-size: ${posterMode ? '11.5px' : '9.8px'};
        padding: 3px 8px !important;
      }
      .cs-prog-song td { background: #ffffff; padding: ${posterMode ? '7px 8px' : '5.5px 7px'}; }
      .cs-order-num {
        display: inline-block;
        min-width: 20px;
        padding: 1px 5px;
        border-radius: 3px;
        background: #f1f5f9;
        color: #0f172a;
        border: 1.2px solid #0f172a;
        font-weight: 800;
        font-size: ${posterMode ? '12px' : '10px'};
        text-align: center;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .cs-song-title { font-size: ${songFont}; font-weight: 800; color: #0f172a; line-height: 1.3; }
      .cs-song-comp { font-size: ${posterMode ? '10.5px' : '9px'}; color: #334155; margin-top: 1px; }
      .cs-prog-action td {
        background: #f8fafc !important;
        color: #1e293b;
        font-size: ${actFont};
        padding: ${actPad};
        border-top: 1px dashed #94a3b8;
        border-bottom: 1px dashed #94a3b8;
      }
      .cs-prog-action td:first-child { border-left: 3.5px solid #334155 !important; }
      .cs-act-lbl {
        display: inline-block;
        font-size: 8px;
        font-weight: 800;
        color: #0f172a !important;
        background: #ffffff !important;
        border: 1px solid #334155 !important;
        padding: 0.5px 4px;
        border-radius: 2px;
        white-space: nowrap;
        overflow: visible;
      }
      .cs-order-badge-nowrap {
        display: inline-block;
        font-size: 8.5px;
        font-weight: 800;
        white-space: nowrap;
        overflow: visible;
      }
      .cs-prog-break td {
        background: #f1f5f9 !important;
        color: #0f172a !important;
        font-weight: 800;
        padding: 5px 8px !important;
        border-left: 4px solid #475569 !important;
      }
      .cs-prog-ending td {
        background: #f1f5f9 !important;
        color: #0f172a !important;
        font-weight: 800;
        padding: 5px 8px !important;
        border-left: 5px solid #0f172a !important;
      }
      .cs-setup-tag {
        display: inline-block;
        padding: 1px 5px;
        margin: 1px 2px 1px 0;
        border-radius: 2px;
        background: #ffffff;
        border: 1px solid #64748b;
        color: #0f172a;
        font-size: ${posterMode ? '10.8px' : '9px'};
        font-weight: 700;
        white-space: nowrap;
        overflow: visible;
      }
      .cs-setup-tag-muted {
        background: #f8fafc;
        border-color: #94a3b8;
        color: #475569;
      }
      .cs-setup-tag-changed {
        background: #e2e8f0 !important;
        border: 1.4px solid #0f172a !important;
        color: #0f172a !important;
        font-weight: 800 !important;
      }
      .cs-prog-lbl {
        display: inline-block;
        padding: 0 3.5px;
        margin-right: 3px;
        border-radius: 2px;
        background: #f1f5f9;
        border: 1px solid #64748b;
        color: #0f172a;
        font-size: ${posterMode ? '9.5px' : '8px'};
        font-weight: 800;
        white-space: nowrap;
      }
      .cs-setup-line {
        margin-bottom: 1.5px;
        line-height: 1.32;
      }
      .cs-setup-line:last-child { margin-bottom: 0; }
      .cs-chg-pill {
        display: inline-block;
        margin-top: 2px;
        padding: 0.5px 4px;
        border-radius: 2px;
        background: #f8fafc;
        border: 1px solid #334155;
        color: #0f172a;
        font-size: 8.5px;
        font-weight: 800;
        white-space: nowrap;
      }
      .cs-chg-callout {
        margin-top: 3px;
        padding: 2px 6px;
        border-radius: 2px;
        background: #f8fafc;
        border: 1px solid #64748b;
        border-left: 3.5px solid #0f172a;
        color: #0f172a;
        font-weight: 800;
        font-size: ${posterMode ? '11px' : '9.2px'};
      }

      /* 係分担表・積込リスト・共通パーツ */
      .cs-sub-h {
        background: #f1f5f9;
        color: #0f172a;
        border-left: 4px solid #0f172a;
        border-top: 1px solid #64748b;
        border-right: 1px solid #64748b;
        border-bottom: 1px solid #64748b;
        font-weight: 800;
        padding: 4px 9px;
        margin: 6px 0 4px;
        font-size: ${posterMode ? '13.5px' : '11px'};
      }
      .cs-role-box {
        border: 1.2px solid #475569;
        border-radius: 3px;
        overflow: visible;
        margin-bottom: 4.5px;
        background: #ffffff;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .cs-role-box-compact {
        margin-bottom: 3.5px;
      }
      .cs-role-box-compact .cs-role-hd {
        padding: 3px 8px;
        border-bottom: none;
      }
      .cs-role-box-compact .cs-role-shifts {
        padding: 2.5px 8px;
        border-top: 1px solid #cbd5e1;
        border-bottom: none;
      }
      .cs-role-hd {
        background: #f1f5f9;
        color: #0f172a;
        border-left: 5px solid #0f172a;
        border-bottom: 1px solid #64748b;
        padding: 3.5px 8px;
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        flex-wrap: nowrap;
        gap: 8px;
        position: static !important;
        float: none !important;
      }
      .cs-role-name { font-size: ${posterMode ? '14.5px' : '11.2px'}; font-weight: 800; color: #0f172a; flex: 1 1 auto; min-width: 0; }
      .cs-role-meta { font-size: ${posterMode ? '11px' : '9px'}; font-weight: 700; color: #1e293b; flex-shrink: 0; text-align: right; white-space: nowrap; position: static !important; float: none !important; }
      .cs-role-shifts {
        display: flex;
        flex-wrap: wrap;
        gap: 3px 10px;
        padding: 3.5px 8px;
        background: #ffffff;
        border-bottom: 1px solid #94a3b8;
        font-size: ${posterMode ? '11.5px' : '9.2px'};
      }
      .cs-role-shifts:last-child { border-bottom: none; }
      .cs-shift-item { display: inline-flex; align-items: baseline; gap: 4px; margin-right: 12px; }
      .cs-shift-lbl {
        font-weight: 800;
        color: #0f172a;
        background: #e2e8f0;
        border: 1px solid #64748b;
        padding: 0.5px 5px;
        border-radius: 2px;
        white-space: nowrap;
        margin-right: 6px;
      }
      .cs-role-linked-box {
        padding: 3.5px 7px;
        border-bottom: 1px solid #cbd5e1;
        background: #f8fafc;
        font-size: ${posterMode ? '10.6px' : '8.8px'};
        color: #0f172a;
      }
      .cs-role-linked-box:last-child { border-bottom: none; }
      .cs-role-linked-slot {
        margin-bottom: 2.5px;
        padding: 2px 5px;
        border: 1px solid #94a3b8;
        border-left: 3px solid #334155;
        border-radius: 2px;
        background: #ffffff;
      }
      .cs-role-linked-slot:last-child { margin-bottom: 0; }
      .cs-shift-unassigned { color: #64748b; font-weight: 600; }
      .cs-role-grid th {
        background: #f1f5f9 !important;
        color: #0f172a !important;
        border: 1px solid #64748b !important;
        padding: 4px 7px !important;
        font-size: ${posterMode ? '11px' : '9.5px'} !important;
      }
      .cs-role-grid td {
        vertical-align: top !important;
        white-space: pre-wrap;
        line-height: 1.48;
        font-size: ${posterMode ? '11.5px' : '9.8px'};
        padding: 5px 7px !important;
      }
      .cs-note-box {
        background: #ffffff;
        border: 1px solid #64748b;
        border-left: 4px solid #0f172a;
        padding: 7px 10px;
        border-radius: 2px;
        margin-top: 6px;
        white-space: pre-wrap;
        line-height: 1.48;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .cs-page-num {
        position: absolute;
        right: 34px;
        bottom: 12px;
        font-size: 9.5px;
        font-weight: 700;
        color: #475569;
        font-variant-numeric: tabular-nums;
      }
      @media print {
        :root, html, body, body *, [class*="print"] *,
        table, th, td, div, span, p, h1, h2, h3, strong,
        #annual-plan-print-root,
        #annual-plan-print-root *,
        #annual-plan-print-root *::before,
        #annual-plan-print-root *::after,
        .cs-sheet,
        .cs-sheet *,
        .cs-sheet *::before,
        .cs-sheet *::after {
          --font-sans: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important;
          font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif !important;
          font-synthesis: none !important;
        }
        /* ネイティブBold(700)を使い合成800による文字欠落を防止 */
        .cs-sheet strong, .cs-sheet b, .cs-sheet th, .cs-sheet .cs-bold,
        .cs-sheet .cs-head-title, .cs-sheet .cs-song-title, .cs-sheet .cs-role-name,
        .cs-sheet .cs-part-banner-tr td, .cs-sheet .cs-sub-h, .cs-sheet .cs-setup-tag-changed {
          font-weight: 700 !important;
        }
        .cs-song-group-keep { break-inside: avoid !important; page-break-inside: avoid !important; }
        .cs-prog-break-after-page { break-after: page !important; page-break-after: always !important; }
        .cs-sheet td, .cs-sheet .cs-person-name, .cs-sheet .cs-chk-txt {
          color: #1e293b !important;
          opacity: 1 !important;
        }
        .cs-page-num, .no-print { display: none !important; }
        .cs-tbl { display: table !important; table-layout: fixed !important; width: 100% !important; }
        .cs-tbl,
        .cs-tbl thead,
        .cs-tbl tbody,
        .cs-tbl tfoot,
        .cs-tbl tr,
        .cs-tbl th,
        .cs-tbl td {
          position: static !important;
          float: none !important;
          transform: none !important;
          overflow: visible !important;
        }
        .cs-tbl thead { display: table-header-group !important; }
        .cs-tbl tbody { display: table-row-group !important; }
        .cs-tbl tr { display: table-row !important; break-inside: avoid !important; page-break-inside: avoid !important; }
        .cs-tbl th, .cs-tbl td { display: table-cell !important; }
        .cs-head { display: flex !important; justify-content: space-between !important; align-items: baseline !important; flex-wrap: nowrap !important; }
        .cs-head-left { display: flex !important; align-items: baseline !important; gap: 10px !important; white-space: nowrap !important; }
        .cs-part-banner-tr { break-after: avoid !important; page-break-after: avoid !important; }
        .cs-part-banner-tr td { text-align: left !important; white-space: nowrap !important; }
      }
      .cs-center { text-align: center; }
      .cs-bold { font-weight: 800; }
    </style>
  `;
}

function buildConcertDocHeadHTML(tag, title, metaHtml, isCont = false) {
  return `
    <div class="cs-head">
      <div class="cs-head-left" style="display:flex;align-items:baseline;gap:10px;white-space:nowrap;">
        <span class="cs-doc-tag">${esc(tag)}</span>
        <h1 class="cs-head-title" style="display:inline-block;margin:0;white-space:nowrap;">${esc(title)}${isCont ? '<span class="cs-head-cont">（続き）</span>' : ''}</h1>
      </div>
      <div class="cs-head-meta">${metaHtml}</div>
    </div>
  `;
}

/**
 * 論理シート配列を実DOM計測（Node時は行数フォールバック）で行・カードを切らずにA4縦（794x1123px）へ自動分割する
 * - 1ページ内に無理やり縮小圧縮せず、常に横幅100%・適正文字サイズを維持する
 */
function paginateConcertSheetsToA4Pages(logicalSheets, styleBlock, posterMode = false) {
  const A4_INNER_W = 726; // 794 - 34 * 2
  const A4_MAX_H = 1024;  // 1123 - 上30 - 下36 - ページ番号余白

  const hasDom = typeof document !== 'undefined' && Boolean(document.body);
  let host = null;
  let probe = null;
  if (hasDom) {
    host = document.createElement('div');
    host.className = 'cs-sheet';
    host.style.cssText = `position:fixed;left:0;top:0;width:${A4_INNER_W}px;visibility:hidden;pointer-events:none;z-index:-1;background:#ffffff;`;
    host.innerHTML = `${styleBlock}<div data-cs-probe="1" style="overflow:hidden;width:${A4_INNER_W}px;"></div>`;
    document.body.appendChild(host);
    probe = host.querySelector('[data-cs-probe="1"]');
  }

  const measureHtml = html => {
    if (!probe) return 44;
    probe.innerHTML = html;
    return Math.ceil(probe.getBoundingClientRect().height);
  };

  const rawPages = [];
  try {
    for (const sheet of logicalSheets) {
      if (!sheet || !Array.isArray(sheet.blocks) || !sheet.blocks.length) continue;
      const head1 = buildConcertDocHeadHTML(sheet.tag, sheet.title, sheet.metaHtml, false);
      const headCont = buildConcertDocHeadHTML(sheet.tag, sheet.title, sheet.metaHtml, true);
      const head1H = measureHtml(head1);
      const headContH = measureHtml(headCont);

      let pageParts = [head1];
      let curH = head1H;
      let hasBodyOnPage = false;

      const flush = ( startNext = false ) => {
        if (hasBodyOnPage) {
          rawPages.push(pageParts.join(''));
        }
        if (startNext) {
          pageParts = [headCont];
          curH = headContH;
          hasBodyOnPage = false;
        }
      };

      for (const blk of sheet.blocks) {
        if (!blk) continue;
        if (blk.type === 'html') {
          const bH = hasDom ? measureHtml(blk.html) : (blk.estHeight || 150);
          if (hasBodyOnPage && curH + bH > A4_MAX_H) {
            flush(true);
          }
          pageParts.push(blk.html);
          curH += bH;
          hasBodyOnPage = true;
          continue;
        }

        if (blk.type === 'table') {
          const rows = Array.isArray(blk.rows) ? blk.rows : [];
          if (!rows.length) continue;
          const tblCls = blk.tableClass || 'cs-tbl';
          const colCount = Number(blk.colCount) || 6;
          const sub1 = blk.subHeaderHtml || '';
          const subCont = blk.subHeaderContHtml || sub1;
          const sub1H = sub1 ? (hasDom ? measureHtml(sub1) : 28) : 0;
          const subContH = subCont ? (hasDom ? measureHtml(subCont) : 28) : 0;

          let theadH = posterMode ? 34 : 28;
          let rowHeights = rows.map(r => r.estHeight || (posterMode ? 44 : 34));
          if (hasDom && probe) {
            probe.innerHTML = `<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml}<tbody>${rows.map(r => r.html).join('')}</tbody></table>`;
            const thEl = probe.querySelector('thead');
            if (thEl) theadH = Math.ceil(thEl.getBoundingClientRect().height);
            const trEls = Array.from(probe.querySelectorAll('tbody > tr'));
            if (trEls.length === rows.length) {
              rowHeights = trEls.map(tr => Math.ceil(tr.getBoundingClientRect().height));
            }
          }

          let idx = 0;
          let isFirstChunk = true;
          while (idx < rows.length) {
            const subHtml = isFirstChunk ? sub1 : (blk.repeatSubHeader ? subCont : '');
            const subH = isFirstChunk ? sub1H : (blk.repeatSubHeader ? subContH : 0);
            const needContPartBanner = Boolean(!isFirstChunk && !rows[idx].isBanner && rows[idx].partName);
            const contBannerH = needContPartBanner ? (posterMode ? 30 : 24) : 0;
            const firstNeeded = subH + theadH + contBannerH + rowHeights[idx]
              + ((rows[idx].isBanner && idx + 1 < rows.length) ? rowHeights[idx + 1] : 0) + 10;

            if (hasBodyOnPage && curH + firstNeeded > A4_MAX_H) {
              flush(true);
            }

            const chunkRows = [];
            let chunkH = subH + theadH + 10;
            if (!isFirstChunk && !rows[idx].isBanner && rows[idx].partName) {
              chunkRows.push(`<tr class="cs-part-banner-tr cs-part-cont-tr"><td colspan="${colCount}">■ ${esc(rows[idx].partName)}（続き）</td></tr>`);
              chunkH += contBannerH;
            }

            let addedRealRows = 0;
            let lastAddedIsBanner = false;
            let breakPageAfter = false;
            while (idx < rows.length) {
              const rH = rowHeights[idx];
              if (addedRealRows > 0 && curH + chunkH + rH > A4_MAX_H) break;
              chunkRows.push(rows[idx].html);
              chunkH += rH;
              lastAddedIsBanner = Boolean(rows[idx].isBanner);
              const curRowBreak = Boolean(blk.groupBySongAndBreak && rows[idx].breakAfterPage);
              addedRealRows += 1;
              idx += 1;
              if (curRowBreak) {
                breakPageAfter = true;
                break;
              }
            }

            // ページ末尾に部見出し帯だけが孤立した場合は次ページ先頭へ送る
            if (lastAddedIsBanner && addedRealRows > 1 && idx < rows.length) {
              chunkRows.pop();
              idx -= 1;
              chunkH -= rowHeights[idx];
            }

            const tblHtml = `${subHtml}<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml}<tbody>${chunkRows.join('')}</tbody></table>`;
            pageParts.push(tblHtml);
            curH += chunkH;
            hasBodyOnPage = true;
            isFirstChunk = false;

            if (idx < rows.length || breakPageAfter) {
              flush(true);
            }
          }
        }
      }

      flush(false);
    }
  } finally {
    if (host) host.remove();
  }

  const total = rawPages.length;
  return rawPages.map((inner, i) => `
    <div class="ap-a4-page cs-sheet" style="width:794px;min-height:1123px;padding:30px 34px 36px;background:#ffffff;box-sizing:border-box;position:relative;">
      ${styleBlock}
      ${inner}
      ${total > 1 ? `<div class="cs-page-num">${i + 1} / ${total}</div>` : ''}
    </div>
  `);
}

/**
 * 大量シート（個人予定表・全員出力など）向けにメインスレッドを解放しつつ非同期チャンク計測する版
 */
async function paginateConcertSheetsToA4PagesAsync(logicalSheets, styleBlock, posterMode = false, opts = {}) {
  const A4_INNER_W = 726;
  const A4_MAX_H = 1024;
  const shouldCancel = typeof opts.shouldCancel === 'function' ? opts.shouldCancel : () => false;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const yieldFrame = () => new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
  const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  const hasDom = typeof document !== 'undefined' && Boolean(document.body);
  let host = null;
  let probe = null;
  if (hasDom) {
    host = document.createElement('div');
    host.className = 'cs-sheet';
    host.style.cssText = `position:fixed;left:0;top:0;width:${A4_INNER_W}px;visibility:hidden;pointer-events:none;z-index:-1;background:#ffffff;`;
    host.innerHTML = `${styleBlock}<div data-cs-probe="1" style="overflow:hidden;width:${A4_INNER_W}px;"></div>`;
    document.body.appendChild(host);
    probe = host.querySelector('[data-cs-probe="1"]');
  }

  const measureHtml = html => {
    if (!probe) return 44;
    probe.innerHTML = html;
    return Math.ceil(probe.getBoundingClientRect().height);
  };

  const rawPages = [];
  const totalSheets = logicalSheets.length;
  let sliceStart = nowMs();

  try {
    for (let si = 0; si < totalSheets; si++) {
      if (shouldCancel()) return null;
      if (onProgress) onProgress(si + 1, totalSheets);
      if (nowMs() - sliceStart >= 12) {
        await yieldFrame();
        sliceStart = nowMs();
        if (shouldCancel()) return null;
      }

      const sheet = logicalSheets[si];
      if (!sheet || !Array.isArray(sheet.blocks) || !sheet.blocks.length) continue;
      const head1 = buildConcertDocHeadHTML(sheet.tag, sheet.title, sheet.metaHtml, false);
      const headCont = buildConcertDocHeadHTML(sheet.tag, sheet.title, sheet.metaHtml, true);
      const head1H = measureHtml(head1);
      const headContH = measureHtml(headCont);

      let pageParts = [head1];
      let curH = head1H;
      let hasBodyOnPage = false;

      const flush = (startNext = false) => {
        if (hasBodyOnPage) rawPages.push(pageParts.join(''));
        if (startNext) {
          pageParts = [headCont];
          curH = headContH;
          hasBodyOnPage = false;
        }
      };

      for (let bi = 0; bi < sheet.blocks.length; bi++) {
        if (nowMs() - sliceStart >= 12) {
          await yieldFrame();
          sliceStart = nowMs();
          if (shouldCancel()) return null;
        }
        const blk = sheet.blocks[bi];
        if (!blk) continue;
        if (blk.type === 'html') {
          const bH = hasDom ? measureHtml(blk.html) : (blk.estHeight || 150);
          if (hasBodyOnPage && curH + bH > A4_MAX_H) flush(true);
          pageParts.push(blk.html);
          curH += bH;
          hasBodyOnPage = true;
          continue;
        }
        if (blk.type === 'table') {
          const rows = Array.isArray(blk.rows) ? blk.rows : [];
          if (!rows.length) continue;
          const tblCls = blk.tableClass || 'cs-tbl';
          const colCount = Number(blk.colCount) || 6;
          const sub1 = blk.subHeaderHtml || '';
          const subCont = blk.subHeaderContHtml || sub1;
          const sub1H = sub1 ? (hasDom ? measureHtml(sub1) : 28) : 0;
          const subContH = subCont ? (hasDom ? measureHtml(subCont) : 28) : 0;

          let theadH = posterMode ? 34 : 28;
          let rowHeights = rows.map(r => r.estHeight || (posterMode ? 44 : 34));
          if (hasDom && probe) {
            probe.innerHTML = `<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml}<tbody>${rows.map(r => r.html).join('')}</tbody></table>`;
            const thEl = probe.querySelector('thead');
            if (thEl) theadH = Math.ceil(thEl.getBoundingClientRect().height);
            const trEls = Array.from(probe.querySelectorAll('tbody > tr'));
            if (trEls.length === rows.length) {
              rowHeights = trEls.map(tr => Math.ceil(tr.getBoundingClientRect().height));
            }
          }

          let idx = 0;
          let isFirstChunk = true;
          while (idx < rows.length) {
            const subHtml = isFirstChunk ? sub1 : (blk.repeatSubHeader ? subCont : '');
            const subH = isFirstChunk ? sub1H : (blk.repeatSubHeader ? subContH : 0);
            const needContPartBanner = Boolean(!isFirstChunk && !rows[idx].isBanner && rows[idx].partName);
            const contBannerH = needContPartBanner ? (posterMode ? 30 : 24) : 0;
            const firstNeeded = subH + theadH + contBannerH + rowHeights[idx]
              + ((rows[idx].isBanner && idx + 1 < rows.length) ? rowHeights[idx + 1] : 0) + 10;

            if (hasBodyOnPage && curH + firstNeeded > A4_MAX_H) flush(true);

            const chunkRows = [];
            let chunkH = subH + theadH + 10;
            if (!isFirstChunk && !rows[idx].isBanner && rows[idx].partName) {
              chunkRows.push(`<tr class="cs-part-banner-tr cs-part-cont-tr"><td colspan="${colCount}">■ ${esc(rows[idx].partName)}（続き）</td></tr>`);
              chunkH += contBannerH;
            }

            let addedRealRows = 0;
            let lastAddedIsBanner = false;
            let breakPageAfter = false;
            while (idx < rows.length) {
              const rH = rowHeights[idx];
              if (addedRealRows > 0 && curH + chunkH + rH > A4_MAX_H) break;
              chunkRows.push(rows[idx].html);
              chunkH += rH;
              lastAddedIsBanner = Boolean(rows[idx].isBanner);
              const curRowBreak = Boolean(blk.groupBySongAndBreak && rows[idx].breakAfterPage);
              addedRealRows += 1;
              idx += 1;
              if (curRowBreak) {
                breakPageAfter = true;
                break;
              }
            }

            if (lastAddedIsBanner && addedRealRows > 1 && idx < rows.length) {
              chunkRows.pop();
              idx -= 1;
              chunkH -= rowHeights[idx];
            }

            const tblHtml = `${subHtml}<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml}<tbody>${chunkRows.join('')}</tbody></table>`;
            pageParts.push(tblHtml);
            curH += chunkH;
            hasBodyOnPage = true;
            isFirstChunk = false;

            if (idx < rows.length || breakPageAfter) flush(true);
          }
        }
      }

      flush(false);
    }
  } finally {
    if (host) host.remove();
  }

  const total = rawPages.length;
  return rawPages.map((inner, i) => `
    <div class="ap-a4-page cs-sheet" style="width:794px;min-height:1123px;padding:30px 34px 36px;background:#ffffff;box-sizing:border-box;position:relative;">
      ${styleBlock}
      ${inner}
      ${total > 1 ? `<div class="cs-page-num">${i + 1} / ${total}</div>` : ''}
    </div>
  `);
}

function wrapNowrapConcertTokens(text) {
  return esc(text || '').replace(
    /(\d+分\d{2}秒|\d+曲|\d{1,2}:\d{2}(?:〜\d{1,2}:\d{2})?|[(（][^()（）]{1,12}[)）]|【[^【】]{1,16}】)/g,
    '<span class="cs-nowrap">$1</span>'
  );
}

function formatConcertStaffLabelHTML(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length >= 7 && /[・\/／、,]/.test(s)) {
    const html = esc(s).replace(/([・\/／、,])/g, '$1<wbr>');
    return `<span class="cs-staff-label cs-staff-label-wrap">${html}</span>`;
  }
  return `<span class="cs-staff-label">${esc(s)}</span>`;
}

function sanitizeConcertPrintChecks(chks) {
  if (!Array.isArray(chks)) return [];
  const out = [];
  chks.forEach(c => {
    if (!c || typeof c !== 'object') return;
    const cleaned = String(c.text ?? c.title ?? '')
      .split(/\r?\n/)
      .map(line => line.replace(/^[\s　]*[□☐☑✓✔・•\-]+[\s　]*/g, '').trim())
      .filter(Boolean)
      .join(' ');
    if (!cleaned) return;
    out.push({
      ...c,
      text: cleaned,
      assignee: String(c.assignee || '').trim(),
      done: Boolean(c.done)
    });
  });
  return out;
}

function isConcertAllAssigneeToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  return /^(?:全員|部員全員|全体|みんな|全メンバー)$/i.test(s.replace(/[\s　]+/g, ''));
}

function shouldShowConcertKindBadge(badgeLabel, title) {
  const b = String(badgeLabel || '').trim();
  const t = String(title || '').trim().replace(/^[\s　・▸■【「]+/, '');
  if (!b) return false;
  if (!t) return true;
  const bNorm = b.replace(/係$/g, '');
  if (!bNorm) return false;
  if (t.startsWith(b) || t.startsWith(bNorm)) return false;
  if (bNorm === '休憩' && /^(?:お昼|昼|小)?休憩/.test(t)) return false;
  if (bNorm === 'リハ' && /^(?:全体)?(?:リハーサル|リハ|GP|ゲネ)/.test(t)) return false;
  if (bNorm === '本番' && /^(?:開演|本番|本ベル)/.test(t)) return false;
  if (bNorm === 'ベル' && /^(?:[1１]ベル|本ベル|ベル)/.test(t)) return false;
  if (bNorm === '集合' && /^(?:集合|全体集合)/.test(t)) return false;
  if (bNorm === '解散' && /^(?:解散|全体解散|現地解散)/.test(t)) return false;
  if (bNorm === '終演' && /^(?:終演)/.test(t)) return false;
  return true;
}

/**
 * サブタスクの担当バッジを表示すべきか判定（差分表示）
 * - 親担当（または同時並行の係名）と一致する場合は false（省略）
 * - サブタスク文言自体に担当名が含まれる場合（例: 「7期男子点呼」に「7期」）も false（省略）
 * - 親が「全員」系（または空）で特定の係が動く裏方タスク、または親と別係の場合は 'accent'（強調表示）
 */
function shouldShowConcertCheckAssignee(checkAssignee, parentAssignee = '', checkText = '') {
  const ca = String(checkAssignee || '').trim();
  if (!ca) return false;
  const txt = String(checkText || '').trim();
  if (txt) {
    const caBase = ca.replace(/係$/g, '').trim();
    if (caBase && caBase.length >= 2 && txt.includes(caBase)) return false;
  }
  const pa = String(parentAssignee || '').trim();
  const caIsAll = isConcertAllAssigneeToken(ca);
  const paIsAll = isConcertAllAssigneeToken(pa);

  if (caIsAll) {
    return (!pa || paIsAll) ? false : 'normal';
  }
  if (isConcertOtherAssignee(ca) && isConcertOtherAssignee(pa)) {
    return false;
  }
  if (!pa || paIsAll) {
    return 'accent';
  }
  const caNorm = normalizeRoleTokenForMatch(ca);
  const paNorm = normalizeRoleTokenForMatch(pa);
  if (caNorm && paNorm && caNorm === paNorm) return false;
  const paTokens = pa.split(/[・、,\/＆&\s　＋+]+/).map(normalizeRoleTokenForMatch).filter(Boolean);
  const caTokens = ca.split(/[・、,\/＆&\s　＋+]+/).map(normalizeRoleTokenForMatch).filter(Boolean);
  if (caTokens.length && paTokens.length && caTokens.every(tk => paTokens.includes(tk))) {
    return false;
  }
  return 'accent';
}

function shortenConcertPlaceName(place, venueName = '', enabled = true) {
  const raw = String(place || '').trim();
  if (!raw) return '';
  if (!enabled) return raw;
  const v = String(venueName || '').trim();
  if (!v) return raw;
  // 会場名全体または末尾の愛称（例: "戸塚区民文化センター さくらぷらざ" -> "さくらぷらざ"）を候補にする
  const candidates = [v];
  const parts = v.split(/[\s　]+/).map(s => s.trim()).filter(s => s.length >= 3);
  if (parts.length > 1) candidates.push(parts[parts.length - 1]);
  for (const cand of candidates) {
    if (raw === cand) return raw;
    if (raw.startsWith(cand)) {
      const rest = raw.slice(cand.length).replace(/^[\s　・／\/\-]+/, '').trim();
      if (rest) return rest;
    }
  }
  return raw;
}

function resolveConcertOpenTime(ds) {
  const explicit = String(ds?.openTime || '').trim();
  if (explicit) return explicit;
  const rows = Array.isArray(ds?.timeline) ? ds.timeline : [];
  const isOpenTitle = txt => {
    const s = String(txt || '').trim();
    if (!s) return false;
    if (/開場/.test(s) && !/開場準備|開場設営/.test(s)) return true;
    if (/(?:客入れ|お客様案内|受付開始)/.test(s) && !/準備|設営|撤去|片付/.test(s)) return true;
    return false;
  };
  for (const r of rows) {
    if (!r || !r.time) continue;
    if (isOpenTitle(r.title)) return String(r.time).trim();
    const brs = Array.isArray(r.branches) ? r.branches : [];
    if (brs.some(b => isOpenTitle(b?.title))) {
      return String(r.time).trim();
    }
  }
  return '';
}

function formatConcertDurationMinLabel(startHm, endHm) {
  const s = parseConcertHmToSec(startHm);
  const e = parseConcertHmToSec(endHm);
  if (s === null || e === null || e <= s) return '';
  const mins = Math.round((e - s) / 60);
  if (mins <= 0) return '';
  if (mins < 60) return `(${mins}分)`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `(${h}時間${m}分)` : `(${h}時間)`;
}

function resolveConcertEndingTime(ds, progCalc = null) {
  const fromProg = String(progCalc?.endingHm || '').trim();
  if (fromProg) return fromProg;
  const rows = Array.isArray(ds?.timeline) ? ds.timeline : [];
  for (const r of rows) {
    if (!r) continue;
    const t = String(r.title || '').trim();
    if (/終演/.test(t) && (r.time || r.endTime)) {
      return String(r.time || r.endTime).trim();
    }
  }
  return '';
}

function isConcertMilestoneTimelineRow(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.kind === 'stage') return true;
  const t = String(r.title || '').trim();
  if (!t) return false;
  if (/開場準備|開場設営/.test(t)) return false;
  return /^(?:開場|開演|第[1-9１-９]部|終演|ロビー演奏)|(?:開場|開演|第[1-9１-９]部|終演|ロビー演奏)/.test(t);
}

function formatConcertPrintOutputDate() {
  try {
    const d = new Date();
    const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
    const y = jst.getUTCFullYear();
    const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
    const day = String(jst.getUTCDate()).padStart(2, '0');
    return `${y}/${m}/${day}`;
  } catch (_) {
    return '';
  }
}

function formatConcertTimeCellHTML(startHm, endHm = '', opts = {}) {
  const s = String(startHm || '').trim();
  const e = String(endHm || '').trim();
  const dur = formatConcertDurationMinLabel(s, e);
  if (opts.isParallelCont) {
    const contLbl = opts.showContLabel ? '<span class="cs-time-cont-lbl">続き</span>' : '';
    return contLbl;
  }
  const startHtml = `<span class="cs-time-start">${esc(s || '—')}</span>`;
  const endHtml = e ? `<span class="cs-time-sub">〜${esc(e)}</span>` : '';
  const durHtml = dur ? `<span class="cs-time-dur">${esc(dur)}</span>` : '';
  const parHtml = opts.isParallelFirst ? '<span class="cs-parallel-badge">同時並行</span>' : '';
  return `${startHtml}${endHtml}${durHtml}${parHtml}`;
}

function detectConcertTimelineGaps(timeline, minGapMin = 5) {
  const rows = Array.isArray(timeline) ? timeline : [];
  const gaps = new Map(); // afterIndex -> { startHm, endHm, gapMin }
  for (let i = 0; i < rows.length - 1; i++) {
    const cur = rows[i];
    const nxt = rows[i + 1];
    if (!cur || !nxt || !cur.endTime || !nxt.time) continue;
    const endSec = parseConcertHmToSec(cur.endTime);
    const nextSec = parseConcertHmToSec(nxt.time);
    if (endSec === null || nextSec === null) continue;
    const diffMin = Math.round((nextSec - endSec) / 60);
    if (diffMin >= minGapMin) {
      gaps.set(i, { startHm: cur.endTime, endHm: nxt.time, gapMin: diffMin });
    }
  }
  return gaps;
}

const CONCERT_PRINT_CHK_SVG = '<svg width="11" height="11" viewBox="-1 -1 14 14" aria-hidden="true" style="display:inline-block;vertical-align:middle;flex-shrink:0;overflow:visible;"><rect x="1" y="1" width="10" height="10" fill="none" stroke="#1e293b" stroke-width="1.5" shape-rendering="crispEdges"/></svg>';
const CONCERT_PRINT_PACK_CHK_HTML = '<span style="display:inline-block;width:11px;height:11px;border:1.4px solid #0f172a;box-sizing:border-box;background:#ffffff;vertical-align:middle;margin:1px auto;"></span>';

function formatConcertPrintArrows(raw) {
  return esc(String(raw || ''))
    .replace(/(?:⇒|=&gt;|⟹)/g, '<span style="color:#0f172a !important;font-weight:700;">⇒</span>')
    .replace(/(?:→|➡\uFE0F?|➔|➜|➝|➞|⟶|-&gt;)/g, '<span style="color:#0f172a !important;font-weight:700;">→</span>');
}

function normalizeConcertPrintHm(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m1 = s.match(/^(\d{1,2}):(\d{2})$/);
  if (m1) return `${m1[1].padStart(2, '0')}:${m1[2]}`;
  const m2 = s.match(/^(\d{2})(\d{2}):?$/);
  if (m2) return `${m2[1]}:${m2[2]}`;
  return s;
}

function hasValidConcertRoleContent(val) {
  if (!val) return false;
  if (Array.isArray(val)) return val.some(item => hasValidConcertRoleContent(item));
  if (typeof val === 'object') return Object.values(val).some(v => hasValidConcertRoleContent(v));
  const stripped = String(val)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, '')
    .replace(/[\s\u3000\u200B-\u200D\uFEFF\r\n]+/g, '')
    .trim();
  if (!stripped) return false;
  return !/^[-‐‑‒–—―ー−_・□☐]+$/.test(stripped);
}

function renderConcertPrintCheckListHTML(chks, opts = {}) {
  const list = sanitizeConcertPrintChecks(chks);
  if (!list.length) return '';
  const showAssignee = opts.showAssignee !== false;
  const parentAssignee = String(opts.parentAssignee || '').trim();
  const hideAllAssignee = Boolean(opts.hideAllAssignee);
  const cls = opts.noBorderTop ? 'cs-chk-list cs-chk-list-plain' : 'cs-chk-list';

  // 各行の担当バッジ表示判定を事前計算
  const items = list.map(c => {
    let mode = false;
    if (showAssignee && c.assignee) {
      if (hideAllAssignee && isConcertAllAssigneeToken(c.assignee)) {
        mode = false;
      } else {
        mode = opts.forceAllAssignees
          ? 'normal'
          : shouldShowConcertCheckAssignee(c.assignee, parentAssignee, c.text);
      }
    }
    const normWho = mode ? normalizeRoleTokenForMatch(c.assignee) : '';
    return { c, mode, normWho };
  });

  // 同一担当者が3件以上連続する区間はグループ小見出し1つに集約
  const htmlParts = [];
  let idx = 0;
  while (idx < items.length) {
    const cur = items[idx];
    if (cur.mode && cur.normWho) {
      let runEnd = idx + 1;
      while (runEnd < items.length && items[runEnd].mode && items[runEnd].normWho === cur.normWho) {
        runEnd += 1;
      }
      if (runEnd - idx >= 3) {
        const whoCls = cur.mode === 'accent' ? 'cs-chk-who cs-chk-who-accent' : 'cs-chk-who';
        htmlParts.push(`<div class="cs-chk-grp-hd"><span class="${whoCls}" style="margin-left:0;">${esc(cur.c.assignee)}</span></div>`);
        for (let k = idx; k < runEnd; k++) {
          const item = items[k].c;
          // 印刷用の紙チェックリストとしてはアプリ上のテストチェック状態に関わらず未チェックの空SVGボックスで統一
          htmlParts.push(`<div class="cs-chk-row"><span class="cs-chk-main"><span class="cs-chk-svg-wrap">${CONCERT_PRINT_CHK_SVG}</span><span class="cs-chk-txt">${wrapNowrapConcertTokens(item.text)}</span></span></div>`);
        }
        idx = runEnd;
        continue;
      }
    }
    const item = cur.c;
    let who = '';
    if (cur.mode && item.assignee) {
      const whoCls = cur.mode === 'accent' ? 'cs-chk-who cs-chk-who-accent' : 'cs-chk-who';
      who = `<span class="${whoCls}">${esc(item.assignee)}</span>`;
    }
    htmlParts.push(`<div class="cs-chk-row"><span class="cs-chk-main"><span class="cs-chk-svg-wrap">${CONCERT_PRINT_CHK_SVG}</span><span class="cs-chk-txt">${wrapNowrapConcertTokens(item.text)}</span></span>${who}</div>`);
    idx += 1;
  }
  return `<div class="${cls}">${htmlParts.join('')}</div>`;
}

function buildConcertLogicalSheets(ev, ds, opts = {}) {
  const incTimeline = opts.timeline !== false;
  const incProgram = opts.program !== false;
  const incActions = opts.includeActions !== false;
  const incStageMaps = opts.stageMaps !== false;
  const incRoles = opts.roles !== false;
  const incRoleTimetables = Boolean(opts.roleTimetables);
  const roleTimetableTargets = Array.isArray(opts.roleTimetableTargets) ? opts.roleTimetableTargets.filter(Boolean) : [];
  const incMemberTimetables = Boolean(opts.memberTimetables);
  const memberTimetableTargets = Array.isArray(opts.memberTimetableTargets) ? opts.memberTimetableTargets.filter(Boolean) : [];
  const incPacking = opts.packing !== false;
  const posterMode = Boolean(opts.posterMode);
  const showGaps = opts.showGaps !== false;
  const omitVenuePrefix = opts.omitVenuePrefix !== false;
  const includeEmptyRoleNotes = Boolean(opts.includeEmptyRoleNotes);
  const stageMapSignedUrls = opts.stageMapSignedUrls instanceof Map ? opts.stageMapSignedUrls : null;

  const vObj = ev?.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(vObj?.name || ev?.venue || ds?.destinationPlace || '').trim();
  const dateLabel = typeof formatJPDate === 'function' ? formatJPDate(ev?.date || '') : String(ev?.date || '');
  const evTitle = String(ev?.name || '定期演奏会');
  const outputDateStr = formatConcertPrintOutputDate();
  const outputDateMeta = outputDateStr ? ` ｜ <span class="cs-num">出力日 ${esc(outputDateStr)}</span>` : '';
  const baseMetaHtml = `${esc(dateLabel)}${venueName ? ` ／ ${esc(venueName)}` : ''}${outputDateMeta}`;
  const styleBlock = buildConcertPrintStyles(posterMode);
  const logicalSheets = [];
  const progCalc = computeConcertProgramSchedule(ds?.program);

  // 1. 進行表（重複行は自動排除して出力）
  if (incTimeline) {
    const rawTl = Array.isArray(ds?.timeline) ? ds.timeline : [];
    const tl = dedupeConcertTimelineRows(rawTl);
    const tlRowInfo = r => {
      const k = r?.kind || 'normal';
      const t = String(r?.title || '');
      const milestone = isConcertMilestoneTimelineRow(r);
      const msCls = milestone ? ' cs-tl-milestone' : '';
      if (k === 'stage') {
        const lbl = /ロビー|お見送り/.test(t) ? 'ロビー' : '本番';
        return { cls: `cs-tl-stage${msCls}`, label: lbl, badgeCls: 'cs-kb-stage' };
      }
      if (k === 'bell') return { cls: `cs-tl-bell${msCls}`, label: 'ベル', badgeCls: 'cs-kb-bell' };
      if (k === 'break') return { cls: `cs-tl-break${msCls}`, label: '休憩', badgeCls: 'cs-kb-break' };
      if (k === 'deadline') return { cls: `cs-tl-deadline${msCls}`, label: '必着', badgeCls: 'cs-kb-deadline' };
      if (k === 'rehearsal') return { cls: `cs-tl-rehearsal${msCls}`, label: 'リハ', badgeCls: 'cs-kb-rehearsal' };
      if (k === 'gather') {
        const lbl = /終演/.test(t) ? '終演' : (/解散/.test(t) ? '解散' : '集合');
        return { cls: `cs-tl-gather${msCls}`, label: lbl, badgeCls: 'cs-kb-gather' };
      }
      return { cls: milestone ? 'cs-tl-milestone' : '', label: '', badgeCls: '' };
    };

    const blocks = [];
    const openTime = resolveConcertOpenTime(ds);
    const stageTimeVal = ds?.stageTime || ds?.program?.startTime || '';
    const endingTimeVal = resolveConcertEndingTime(ds, progCalc);
    const hasKeySummary = Boolean(ds?.gatherTime || openTime || stageTimeVal || endingTimeVal || ds?.dismissTime);
    if (hasKeySummary) {
      const showOpenCell = Boolean(openTime);
      const showEndCell = Boolean(endingTimeVal);
      const keyCellsCount = 3 + (showOpenCell ? 1 : 0) + (showEndCell ? 1 : 0);
      const keybarCls = keyCellsCount === 5 ? ' cs-keybar-5' : (keyCellsCount === 3 ? ' cs-keybar-3' : '');
      const formatSummarySub = rawPlace => {
        const p = String(rawPlace || '').trim();
        if (!p) return '';
        const shortened = shortenConcertPlaceName(p, venueName, omitVenuePrefix);
        if (!shortened || shortened === venueName) return '';
        return `<div class="cs-keycell-sub">${esc(shortened)}</div>`;
      };
      blocks.push({
        type: 'html',
        estHeight: 54,
        html: `
          <div class="cs-keybar${keybarCls}">
            <div class="cs-keycell">
              <div class="cs-keycell-lbl">集合時刻</div>
              <div class="cs-keycell-val">${esc(ds?.gatherTime || '—')}</div>
              ${formatSummarySub(ds?.gatherPlace)}
            </div>
            ${showOpenCell ? `
              <div class="cs-keycell">
                <div class="cs-keycell-lbl">開場時刻</div>
                <div class="cs-keycell-val">${esc(openTime)}</div>
              </div>
            ` : ''}
            <div class="cs-keycell">
              <div class="cs-keycell-lbl">開演・本番</div>
              <div class="cs-keycell-val">${esc(stageTimeVal || '—')}</div>
            </div>
            ${showEndCell ? `
              <div class="cs-keycell">
                <div class="cs-keycell-lbl">終演予定</div>
                <div class="cs-keycell-val">${esc(endingTimeVal)}</div>
              </div>
            ` : ''}
            <div class="cs-keycell">
              <div class="cs-keycell-lbl">解散予定</div>
              <div class="cs-keycell-val">${esc(ds?.dismissTime || '—')}</div>
              ${formatSummarySub(ds?.dismissPlace)}
            </div>
          </div>
        `
      });
    }

    const tlTableRows = [];
    const gapsMap = showGaps ? detectConcertTimelineGaps(tl, 5) : new Map();
    const emptyDash = '<span class="cs-empty-dash">—</span>';

    if (tl.length) {
      tl.forEach((r, rIdx) => {
        const brs = Array.isArray(r.branches) ? r.branches : [];
        if (brs.length) {
          // 同時並行は rowspan を廃止し、各係ごとに独立した <tr> として出力（改ページ時の時刻欠落・ヘッダーズレ防止）
          // 右列「担当・備考」に係名が出るため、中央列先頭には同一係バッジを重ねない
          brs.forEach((br, bIdx) => {
            const brChecks = sanitizeConcertPrintChecks(br.checks);
            const brTitle = String(br.title || '').trim();
            const grpLabel = String(br.groupLabel || '').trim();
            const displayTitle = (brTitle && !/^(?:別行動)$/.test(brTitle)) ? brTitle : (grpLabel || '—');
            const isDupRoleTitle = Boolean(
              grpLabel
              && brChecks.length > 0
              && normalizeRoleTokenForMatch(displayTitle) === normalizeRoleTokenForMatch(grpLabel)
            );
            const chkHtml = renderConcertPrintCheckListHTML(brChecks, {
              showAssignee: true,
              parentAssignee: grpLabel,
              noBorderTop: isDupRoleTitle
            });
            const rawParentTitle = String(r.title || '').trim();
            const parentCtxTitle = (bIdx === 0 && isDupRoleTitle && rawParentTitle
              && !/別行動|[\/／:：]/.test(rawParentTitle)
              && normalizeRoleTokenForMatch(rawParentTitle) !== normalizeRoleTokenForMatch(grpLabel))
              ? `<div class="cs-bold" style="color:#334155;margin-bottom:2px;">${wrapNowrapConcertTokens(rawParentTitle)}</div>`
              : '';
            // 右列「担当・備考」に担当係が表示されるため、見出し横の同一係バッジは省略
            const centerMainHtml = isDupRoleTitle
              ? `${parentCtxTitle}${chkHtml}`
              : `<div class="cs-bold">${wrapNowrapConcertTokens(displayTitle)}</div>${chkHtml}`;
            const placeTxt = shortenConcertPlaceName(br.place || r.place || '', venueName, omitVenuePrefix);
            const staffBits = [
              grpLabel ? formatConcertStaffLabelHTML(grpLabel) : '',
              br.note ? `<div style="margin-top:2px;">${wrapNowrapConcertTokens(br.note)}</div>` : ''
            ].filter(Boolean).join('');
            const isBrMilestone = isConcertMilestoneTimelineRow({ kind: r.kind, title: brTitle || r.title });
            const rowCls = (bIdx === 0 ? 'cs-tl-parallel-first' : 'cs-tl-parallel-cont') + (isBrMilestone ? ' cs-tl-milestone' : '');
            tlTableRows.push({
              estHeight: (isDupRoleTitle ? 20 : 34) + brChecks.length * 16,
              html: `
                <tr class="${rowCls}">
                  <td class="cs-time-cell">${formatConcertTimeCellHTML(r.time, r.endTime, { isParallelFirst: bIdx === 0, isParallelCont: bIdx > 0 })}</td>
                  <td>${centerMainHtml}</td>
                  <td class="cs-place-cell">${placeTxt ? esc(placeTxt) : ''}</td>
                  <td>${staffBits || ''}</td>
                </tr>
              `
            });
          });
        } else {
          const info = tlRowInfo(r);
          const rowTitle = String(r.title || '').trim();
          const badgeHtml = (info.label && shouldShowConcertKindBadge(info.label, rowTitle))
            ? `<span class="cs-kbadge ${info.badgeCls}">${esc(info.label)}</span>`
            : '';
          const rowChecks = sanitizeConcertPrintChecks(r.checks);
          const chkHtml = renderConcertPrintCheckListHTML(rowChecks, {
            showAssignee: true,
            parentAssignee: r.staff || ''
          });
          const placeTxt = shortenConcertPlaceName(r.place || '', venueName, omitVenuePrefix);
          const staffHtml = r.staff ? formatConcertStaffLabelHTML(r.staff) : '';
          const noteHtml = r.note ? `<div${staffHtml ? ' style="margin-top:2px;"' : ''}>${wrapNowrapConcertTokens(r.note)}</div>` : '';
          const combinedNote = `${staffHtml}${noteHtml}`;
          tlTableRows.push({
            estHeight: 34 + rowChecks.length * 16,
            html: `
              <tr class="${info.cls}">
                <td class="cs-time-cell">${formatConcertTimeCellHTML(r.time, r.endTime)}</td>
                <td><div class="cs-bold">${badgeHtml}${wrapNowrapConcertTokens(rowTitle)}</div>${chkHtml}</td>
                <td class="cs-place-cell">${placeTxt ? esc(placeTxt) : ''}</td>
                <td>${combinedNote || ''}</td>
              </tr>
            `
          });
        }

        // 予定間の空白時間（ギャップ）バッファ行
        const gap = gapsMap.get(rIdx);
        if (gap) {
          const gapDur = formatConcertDurationMinLabel(gap.startHm, gap.endHm);
          tlTableRows.push({
            estHeight: 24,
            html: `
              <tr class="cs-tl-gap">
                <td class="cs-time-cell cs-num">${esc(gap.startHm)}〜${esc(gap.endHm)}<span class="cs-time-sub">${esc(gapDur)}</span></td>
                <td colspan="3">予定未設定 ／ 移動・予備時間（${gap.gapMin}分）</td>
              </tr>
            `
          });
        }
      });
    } else {
      tlTableRows.push({
        estHeight: 34,
        html: '<tr><td colspan="4" class="cs-center" style="color:#64748b;">（進行表が未入力です）</td></tr>'
      });
    }

    blocks.push({
      type: 'table',
      tableClass: 'cs-tbl',
      colCount: 4,
      colgroupHtml: '<colgroup><col style="width:14%;"><col style="width:52%;"><col style="width:17%;"><col style="width:17%;"></colgroup>',
      theadHtml: `
        <thead>
          <tr>
            <th style="width:14%;" class="cs-center">時刻</th>
            <th style="width:52%;">進行・内容</th>
            <th style="width:17%;">場所</th>
            <th style="width:17%;">担当・備考</th>
          </tr>
        </thead>
      `,
      rows: tlTableRows
    });

    if (ds?.precautions || ds?.belongings || ds?.attire) {
      blocks.push({
        type: 'html',
        estHeight: 90,
        html: `
          <div class="cs-note-box">${[
            ds.precautions ? `<strong>【諸注意】</strong>\n${esc(ds.precautions)}` : '',
            ds.attire ? `<strong>【服装】</strong> ${esc(ds.attire)}` : '',
            ds.belongings ? `<strong>【持ち物】</strong>\n${esc(ds.belongings)}` : ''
          ].filter(Boolean).join('\n\n')}</div>
        `
      });
    }

    logicalSheets.push({
      tag: '進行表',
      title: evTitle,
      metaHtml: baseMetaHtml,
      blocks
    });
  }

  // 2. プログラム進行表（部見出し帯＋曲/進行の階層表現＋前曲設営差分ハイライト＋改ページ最適化）
  if (incProgram && progCalc.rows.length) {
    const progBlocks = [];
    if (progCalc.partSummaries.length) {
      progBlocks.push({
        type: 'html',
        estHeight: 34 + progCalc.partSummaries.length * 26,
        html: `
          <table class="cs-tbl" style="margin-bottom:10px;">
            <colgroup>
              <col style="width:30%;">
              <col style="width:28%;">
              <col style="width:16%;">
              <col style="width:26%;">
            </colgroup>
            <thead>
              <tr>
                <th style="width:30%;white-space:nowrap;min-width:7.5em;">ステージ・部</th>
                <th style="width:28%;white-space:nowrap;">開始 〜 終了予定</th>
                <th style="width:16%;white-space:nowrap;" class="cs-center">曲数</th>
                <th style="width:26%;white-space:nowrap;" class="cs-center">演奏時間合計</th>
              </tr>
            </thead>
            <tbody>
              ${progCalc.partSummaries.map(ps => `
                <tr>
                  <td class="cs-bold cs-nowrap">${esc(ps.part)}</td>
                  <td class="cs-bold cs-num">${esc(`${normalizeConcertPrintHm(ps.startHm)}〜${normalizeConcertPrintHm(ps.endHm)}`)}</td>
                  <td class="cs-center cs-num">${ps.count}曲</td>
                  <td class="cs-center cs-num">${esc(fmtConcertDurationSec(ps.perfSec))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `
      });
    }

    const visibleRows = progCalc.rows.filter(r => incActions || r.rowType !== 'action');
    const progTableRows = [];
    let currentPart = '';
    let prevSongSetup = null;

    visibleRows.forEach(r => {
      if (r.rowType === 'break') {
        currentPart = '';
        const brkMin = r.durationSec ? `（${Math.round(r.durationSec / 60)}分）` : '';
        progTableRows.push({
          isBanner: false,
          breakAfterPage: true,
          partName: '',
          estHeight: 32,
          html: `
            <tr class="cs-prog-break">
              <td class="cs-center"><span class="cs-order-badge-nowrap">休憩</span></td>
              <td class="cs-center cs-num">${esc(normalizeConcertPrintHm(r.startHm))}</td>
              <td colspan="2">${esc(r.title || '休憩')}${esc(brkMin)}　<span class="cs-num" style="font-weight:700;font-size:9.5px;">（${esc(`${normalizeConcertPrintHm(r.startHm)}〜${normalizeConcertPrintHm(r.endHm)}`)}）</span></td>
              <td class="cs-center cs-num">${esc(r.durationLabel || '')}</td>
              <td></td>
            </tr>
          `
        });
        return;
      }

      if (r.rowType === 'ending') {
        currentPart = '';
        progTableRows.push({
          isBanner: false,
          partName: '',
          estHeight: 32,
          html: `
            <tr class="cs-prog-ending">
              <td class="cs-center"><span class="cs-order-badge-nowrap">終演</span></td>
              <td class="cs-center cs-num">${esc(normalizeConcertPrintHm(r.startHm))}</td>
              <td colspan="4">${esc(r.title || '終演・お見送り')}</td>
            </tr>
          `
        });
        return;
      }

      const rowPart = String(r.part || '').trim();
      if (rowPart && rowPart !== currentPart) {
        currentPart = rowPart;
        const ps = progCalc.partSummaries.find(p => p.part === rowPart);
        const psMeta = ps
          ? `<span class="cs-num" style="font-weight:700;margin-left:10px;color:#334155;">${esc(`${normalizeConcertPrintHm(ps.startHm)}〜${normalizeConcertPrintHm(ps.endHm)}`)}（${ps.count}曲 ／ 演奏計 ${esc(fmtConcertDurationSec(ps.perfSec))}）</span>`
          : '';
        progTableRows.push({
          isBanner: true,
          partName: rowPart,
          estHeight: 28,
          html: `
            <tr class="cs-part-banner-tr">
              <td colspan="6" style="text-align:left;white-space:nowrap;">■ ${esc(rowPart)}${psMeta}</td>
            </tr>
          `
        });
      }

      if (r.rowType === 'action') {
        const mf = String(r.moveFrom || '').trim();
        const mt = String(r.moveTo || '').trim();
        let routeTxt = '';
        if (mf && mt && mf !== mt) {
          routeTxt = `<div class="cs-setup-line" style="color:#0f172a;"><span class="cs-prog-lbl">動線</span>${formatConcertPrintArrows(mf)} <span style="color:#0f172a !important;font-weight:700;">→</span> <strong>${formatConcertPrintArrows(mt)}</strong></div>`;
        } else if (mf) {
          routeTxt = `<div class="cs-setup-line" style="color:#0f172a;"><span class="cs-prog-lbl">配置</span>${formatConcertPrintArrows(mf)}</div>`;
        } else if (mt) {
          routeTxt = `<div class="cs-setup-line" style="color:#0f172a;"><span class="cs-prog-lbl">移動先</span><strong>${formatConcertPrintArrows(mt)}</strong></div>`;
        }
        const cueTxt = r.cue
          ? `<div class="cs-setup-line" style="color:#0f172a;"><span class="cs-prog-lbl">● きっかけ</span>${formatConcertPrintArrows(r.cue)}</div>`
          : '';
        const isExitAction = /退場|捌け|はけ/.test(String(r.title || ''));
        progTableRows.push({
          isBanner: false,
          attachToPrevSong: isExitAction,
          partName: currentPart,
          estHeight: 26,
          html: `
            <tr class="cs-prog-action">
              <td class="cs-center"><span class="cs-act-lbl">進行</span></td>
              <td class="cs-center cs-bold cs-num">${esc(r.startHm)}</td>
              <td><span class="cs-bold" style="color:#0f172a;">▸ ${wrapNowrapConcertTokens(r.title || '進行')}</span></td>
              <td style="word-break:keep-all;overflow-wrap:break-word;">${esc(r.actor || '')}</td>
              <td class="cs-center cs-num">${esc(r.durationLabel || '')}</td>
              <td style="white-space:normal !important;overflow-wrap:break-word;overflow:visible !important;max-height:none !important;height:auto !important;color:#0f172a;">${routeTxt || cueTxt ? `${routeTxt}${cueTxt}` : ''}</td>
            </tr>
          `
        });
        return;
      }

      // 曲・演目行（rowType === 'item'）：表示順を「ひな壇 → ピアノ・蓋 → 譜面台 → マイク」で統一＆前曲差分を太字ハイライト
      // ロビー演奏などステージ外区分ではデフォルトの「ひな壇3段」「ピアノなし」バッジおよび前曲差分表示を抑制
      const st = r.stageSetup || {};
      const isOffStage = isConcertLobbyPart(r.part);
      const isDiff = (key) => Boolean(!isOffStage && prevSongSetup && String(prevSongSetup[key] ?? '') !== String(st[key] ?? ''));
      const setupTag = (label, key, extraCls = '') => {
        const chgCls = isDiff(key) ? ' cs-setup-tag-changed' : '';
        return `<span class="cs-setup-tag${extraCls ? ' ' + extraCls : ''}${chgCls}">${esc(label)}</span>`;
      };
      const tagHtmlList = [];
      if (st.riser && !(isOffStage && st.riser === 'ひな壇3段')) tagHtmlList.push(setupTag(st.riser, 'riser'));
      if (st.pianoLid && !(isOffStage && st.pianoLid === 'ピアノなし')) {
        const isNoPf = st.pianoLid === 'ピアノなし';
        tagHtmlList.push(setupTag(isNoPf ? 'ピアノなし' : `蓋:${st.pianoLid}`, 'pianoLid', isNoPf ? 'cs-setup-tag-muted' : ''));
      }
      if (st.pianoStand && !(isOffStage && st.pianoLid === 'ピアノなし')) tagHtmlList.push(setupTag('Pf譜面台', 'pianoStand'));
      if (st.pageTurnChair && !(isOffStage && st.pianoLid === 'ピアノなし')) tagHtmlList.push(setupTag('譜めくり椅子', 'pageTurnChair'));
      if (st.soloStand) tagHtmlList.push(setupTag(`譜面台:${st.soloStand}`, 'soloStand'));
      if (st.mic) tagHtmlList.push(setupTag(`マイク:${st.mic}`, 'mic'));
      if (!isOffStage) {
        prevSongSetup = {
          riser: st.riser || '',
          pianoLid: st.pianoLid || '',
          pianoStand: Boolean(st.pianoStand),
          pageTurnChair: Boolean(st.pageTurnChair),
          soloStand: st.soloStand || '',
          mic: st.mic || ''
        };
      }
      const setupLineHtml = tagHtmlList.length
        ? `<div class="cs-setup-line">${tagHtmlList.join('')}</div>`
        : '';
      const memoLineHtml = st.memo
        ? `<div class="cs-setup-line" style="font-size:9px;color:#0f172a;"><span class="cs-prog-lbl">● きっかけ</span>${formatConcertPrintArrows(st.memo)}</div>`
        : '';
      const chgHtml = r.changeoverMemo
        ? `<div class="cs-chg-callout">🔄 転換：${esc(r.changeoverMemo)}</div>`
        : '';
      const condLines = [
        r.conductor ? `<div class="cs-person-line" style="display:flex;align-items:center;gap:4px;white-space:nowrap;"><span class="cs-role-chip" style="flex-shrink:0;display:inline-block;padding:0 3px;border:1px solid #64748b;color:#0f172a !important;">指</span><span class="cs-person-name cs-bold">${esc(r.conductor)}</span></div>` : '',
        r.accompanist ? `<div class="cs-person-line" style="display:flex;align-items:center;gap:4px;white-space:nowrap;"><span class="cs-role-chip" style="flex-shrink:0;display:inline-block;padding:0 3px;border:1px solid #64748b;color:#0f172a !important;">伴</span><span class="cs-person-name">${esc(r.accompanist)}</span></div>` : ''
      ].filter(Boolean).join('');

      progTableRows.push({
        isBanner: false,
        isSong: true,
        partName: currentPart,
        estHeight: 42,
        html: `
          <tr class="cs-prog-song">
            <td class="cs-center"><span class="cs-order-num">${esc(r.computedOrder)}</span></td>
            <td class="cs-center cs-bold cs-num">${esc(r.startHm)}</td>
            <td>
              <div class="cs-song-title">${esc(r.title)}</div>
              ${r.composer ? `<div class="cs-song-comp">${esc(r.composer)}</div>` : ''}
            </td>
            <td style="font-size:9.5px;line-height:1.38;">${condLines || ''}</td>
            <td class="cs-center cs-num">
              <div class="cs-bold cs-num">${esc(r.durationLabel)}</div>
              ${r.changeoverLabel ? `<span class="cs-chg-pill">+転換 ${esc(r.changeoverLabel)}</span>` : ''}
            </td>
            <td style="white-space:normal !important;overflow-wrap:break-word;overflow:visible !important;max-height:none !important;height:auto !important;color:#0f172a;">${setupLineHtml}${memoLineHtml}${chgHtml}</td>
          </tr>
        `
      });
    });

    progBlocks.push({
      type: 'table',
      tableClass: 'cs-tbl',
      colCount: 6,
      groupByBanner: false,
      groupBySongAndBreak: true,
      colgroupHtml: '<colgroup><col style="width:7%;"><col style="width:8%;"><col style="width:24%;"><col style="width:19%;"><col style="width:12%;"><col style="width:30%;"></colgroup>',
      theadHtml: `
        <thead>
          <tr>
            <th style="width:7%;" class="cs-center">順</th>
            <th style="width:8%;" class="cs-center">時刻</th>
            <th style="width:24%;">曲名 ／ 進行内容</th>
            <th style="width:19%;">指揮・伴奏 ／ 対象</th>
            <th style="width:12%;" class="cs-center">所要・転換</th>
            <th style="width:30%;">舞台設営 ／ 動線・きっかけ</th>
          </tr>
        </thead>
      `,
      rows: progTableRows
    });

    logicalSheets.push({
      tag: 'プログラム進行表',
      title: evTitle,
      metaHtml: `${esc(dateLabel)} ／ <span class="cs-num">開演 ${esc(progCalc.startTime)} → 終演予定 ${esc(progCalc.endingHm)}</span>${outputDateMeta}`,
      blocks: progBlocks
    });
  }

  // 2.5 舞台図・立ち位置図（1枚＝1ページ）
  const stageMaps = normalizeConcertStageMaps(ds?.stageMaps);
  if (incStageMaps && stageMaps.length) {
    stageMaps.forEach((sm, smIdx) => {
      const imgUrl = resolveConcertStageMapImageUrl(sm, stageMapSignedUrls);
      const dispUrl = (stageMapSignedUrls && sm.id && stageMapSignedUrls.get(sm.id)) || sm.url || '';
      logicalSheets.push({
        tag: `舞台図 ${smIdx + 1}/${stageMaps.length}`,
        title: evTitle,
        metaHtml: baseMetaHtml,
        blocks: [{
          type: 'html',
          estHeight: 600,
          html: `
            <div class="cs-sub-h">${esc(sm.part || '全体')}　${esc(sm.title || `舞台図 ${smIdx + 1}`)}</div>
            ${imgUrl ? `
              <div style="text-align:center;margin:8px 0;border:1px solid #cbd5e1;padding:6px;background:#ffffff;">
                <img src="${esc(imgUrl)}" alt="${esc(sm.title || '舞台図')}" style="max-width:100%;max-height:860px;object-fit:contain;display:inline-block;">
              </div>
            ` : `
              <div class="cs-note-box"><strong>【参照ファイル / URL】</strong>\n${esc(sm.name || sm.title || '舞台図資料')}${dispUrl ? `\n${esc(dispUrl)}` : ''}</div>
            `}
            ${sm.note ? `<div class="cs-note-box"><strong>【配置・動線メモ】</strong>\n${esc(sm.note)}</div>` : ''}
          `
        }]
      });
    });
  }

  // 3. 係分担表（係カード単位でページ分割、空欄3カラム省略＆空係コンパクト化）
  const roles = normalizeConcertRoles(ds?.roles);
  if (incRoles && roles.length) {
    const roleBlocks = [];

    roles.forEach(r => {
      const linkedChecks = r.name ? collectConcertRoleLinkedChecks(ds?.timeline, roles, r.name) : [];
      const linkedGroups = groupConcertRoleLinkedChecksBySlot(linkedChecks, r.name);
      const progEntries = r.name ? collectConcertProgramRoleEntries(progCalc, r.name, roles) : [];
      const firstDirect = r.name
        ? buildConcertRoleTimetableEntries(ds, r.name).find(en => en.category === 'direct' && en.time)
        : null;
      const firstTime = firstDirect?.time || linkedGroups[0]?.time || progEntries[0]?.time || '';
      const metaBits = [
        firstTime ? `進行表 ${esc(normalizeConcertPrintHm(firstTime))}〜` : '',
        r.teacher ? `担当教員：${esc(r.teacher)}` : ''
      ].filter(Boolean).join('　');

      const shifts = Array.isArray(r.shifts) && r.shifts.length ? r.shifts : [];
      const assignedShifts = shifts
        .map(sh => ({ label: sh.label, memTxt: resolveConcertShiftMembers(sh).displayNames.join('、') }))
        .filter(x => x.memTxt);

      const shiftsBarHtml = assignedShifts.length
        ? `
          <div class="cs-role-shifts">
            ${assignedShifts.map(sh => `
              <span class="cs-shift-item">
                <span class="cs-shift-lbl" style="margin-right:6px;">${esc(sh.label)}</span> <span class="cs-bold">${esc(sh.memTxt)}</span>
              </span>
            `).join('')}
          </div>
        `
        : (shifts.length ? '<div class="cs-role-shifts"><span class="cs-shift-unassigned">担当：—</span></div>' : '');

      const linkedChecksBarHtml = linkedGroups.length ? `
        <div class="cs-role-linked-box">
          <div style="font-weight:800;margin-bottom:3px;">進行表連動タスク（時間帯別・計${linkedChecks.length}件）</div>
          ${linkedGroups.map(grp => `
            <div class="cs-role-linked-slot">
              <div style="font-weight:800;color:#0f172a;margin-bottom:2px;"><span class="cs-num">${esc(grp.timeLabel)}</span>${grp.slotTitle ? ` ｜ ${esc(grp.slotTitle)}` : ''}</div>
              ${renderConcertPrintCheckListHTML(grp.checks, { showAssignee: false, noBorderTop: true })}
            </div>
          `).join('')}
        </div>
      ` : '';

      const progLinkedBarHtml = progEntries.length ? `
        <div class="cs-role-linked-box">
          <div style="font-weight:800;margin-bottom:3px;">プログラム連動（本番中・計${progEntries.length}件）</div>
          ${progEntries.map(pe => `
            <div class="cs-role-linked-slot">
              <span class="cs-num cs-bold">${esc(pe.time || '')}</span>${pe.title ? ` ｜ ${pe.roleTag ? `<span class="cs-kbadge">[${esc(pe.roleTag)}]</span>` : ''}<strong>${esc(pe.title)}</strong>` : ''}
              ${pe.text ? `<div style="margin-top:1px;">${formatConcertPrintArrows(pe.text)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      ` : '';

      const hasAnyLinked = linkedGroups.length > 0 || progEntries.length > 0;
      const roleMemoText = hasValidConcertRoleContent(r.note)
        ? r.note
        : (hasValidConcertRoleContent(r.gatherNote) ? r.gatherNote : '');
      const roleMemoFallbackHtml = (!hasAnyLinked && roleMemoText)
        ? `<div class="cs-role-linked-box"><strong>役割メモ：</strong>${esc(roleMemoText)}</div>`
        : '';

      const isCompactCard = !hasAnyLinked;
      const estH = isCompactCard
        ? (assignedShifts.length ? 62 : 42)
        : (68 + (linkedGroups.length ? (linkedGroups.length * 24 + linkedChecks.length * 16) : 0) + progEntries.length * 24);

      roleBlocks.push({
        type: 'html',
        estHeight: estH,
        html: `
          <div class="cs-role-box${isCompactCard ? ' cs-role-box-compact' : ''}">
            <div class="cs-role-hd">
              <span class="cs-role-name">${esc(r.name)}</span>
              <span class="cs-role-meta">${metaBits}</span>
            </div>
            ${shiftsBarHtml}
            ${linkedChecksBarHtml}
            ${progLinkedBarHtml}
            ${roleMemoFallbackHtml}
          </div>
        `
      });
    });

    // 担当が「その他」・未分類でどの係にも紐づかなかったタスクを末尾に集約（連動漏れ防止）
    const unassignedChecks = collectConcertUnassignedChecks(ds?.timeline, roles);
    if (unassignedChecks.length) {
      const unassignedGroups = groupConcertRoleLinkedChecksBySlot(unassignedChecks, 'その他・全体確認');
      roleBlocks.push({
        type: 'html',
        estHeight: 64 + unassignedGroups.length * 24 + unassignedChecks.length * 16,
        html: `
          <div class="cs-role-box">
            <div class="cs-role-hd">
              <span class="cs-role-name">その他・全体確認</span>
              <span class="cs-role-meta">全体行動・共通確認（計${unassignedChecks.length}件）</span>
            </div>
            <div class="cs-role-linked-box">
              ${unassignedGroups.map(grp => `
                <div class="cs-role-linked-slot">
                  <div style="font-weight:800;color:#0f172a;margin-bottom:2px;"><span class="cs-num">${esc(grp.timeLabel)}</span>${grp.slotTitle ? ` ｜ ${esc(grp.slotTitle)}` : ''}</div>
                  ${renderConcertPrintCheckListHTML(grp.checks, { showAssignee: true, parentAssignee: 'その他', hideAllAssignee: true, noBorderTop: true })}
                </div>
              `).join('')}
            </div>
          </div>
        `
      });
    }

    logicalSheets.push({
      tag: '係分担表',
      title: evTitle,
      metaHtml: baseMetaHtml,
      blocks: roleBlocks
    });
  }

  // 3.5 各係ごとの時間割シート（1係1シート〜自動改ページ）
  if (incRoleTimetables && roles.length) {
    const targetRoles = roleTimetableTargets.length
      ? roles.filter(r => roleTimetableTargets.includes(r.name))
      : roles;
    targetRoles.forEach(r => {
      if (!r.name) return;
      const entries = buildConcertRoleTimetableEntries(ds, r.name);
      const shifts = Array.isArray(r.shifts) ? r.shifts : [];
      const memberSummaryHtml = shifts.length
        ? shifts.map(sh => {
            const memTxt = resolveConcertShiftMembers(sh).displayNames.join('、');
            return `<span class="cs-shift-item"><span class="cs-shift-lbl">${esc(sh.label)}</span>${memTxt ? `<span class="cs-bold">${esc(memTxt)}</span>` : '<span class="cs-shift-unassigned">（未割当）</span>'}</span>`;
          }).join('')
        : '<span class="cs-shift-unassigned">（担当メンバー未登録）</span>';

      const rtBlocks = [
        {
          type: 'html',
          estHeight: 74,
          html: `
            <div class="cs-role-box" style="margin-bottom:8px;">
              <div class="cs-role-hd">
                <span class="cs-role-name">🏷️ ${esc(r.name)}　専用時間割</span>
                <span class="cs-role-meta">${[
                  r.teacher ? `担当教員：${esc(r.teacher)}` : ''
                ].filter(Boolean).join('　')}</span>
              </div>
              <div class="cs-role-shifts">${memberSummaryHtml}</div>
            </div>
          `
        },
        {
          type: 'table',
          tableClass: 'cs-tbl',
          colCount: 4,
          theadHtml: `
            <thead>
              <tr>
                <th style="width:15%;" class="cs-center">時刻</th>
                <th style="width:11%;" class="cs-center">区分</th>
                <th style="width:44%;">動き・タスク・動線</th>
                <th style="width:30%;">場所・備考</th>
              </tr>
            </thead>
          `,
          rows: entries.length
            ? entries.map(en => {
                const isDirect = en.category === 'direct';
                const rowCls = isDirect ? 'cs-tl-stage' : (en.category === 'context' ? 'cs-tl-break' : '');
                const badgeCls = isDirect ? 'cs-kb-stage' : (en.category === 'all' ? 'cs-kb-gather' : 'cs-kb-break');
                const chkHtml = renderConcertPrintCheckListHTML(en.checks, { showAssignee: true, parentAssignee: r.name });
                const placeTxt = shortenConcertPlaceName(en.place || '', venueName, omitVenuePrefix);
                return {
                  estHeight: 30 + sanitizeConcertPrintChecks(en.checks).length * 16,
                  html: `
                    <tr class="${rowCls}">
                      <td class="cs-time-cell">${formatConcertTimeCellHTML(en.time, en.endTime)}</td>
                      <td class="cs-center"><span class="cs-kbadge ${badgeCls}">${esc(en.badge)}</span></td>
                      <td><div class="${isDirect ? 'cs-bold' : ''}">${esc(en.title)}</div>${chkHtml}</td>
                      <td class="cs-place-cell">${[placeTxt ? esc(placeTxt) : '', en.note ? esc(en.note) : ''].filter(Boolean).join('<br>') || ''}</td>
                    </tr>
                  `
                };
              })
            : [{
                estHeight: 34,
                html: '<tr><td colspan="4" class="cs-center" style="color:#64748b;">（進行表にこの係の予定がまだ割り当てられていません）</td></tr>'
              }]
        }
      ];

      logicalSheets.push({
        tag: `係別時間割｜${r.name}`,
        title: evTitle,
        metaHtml: baseMetaHtml,
        blocks: rtBlocks
      });
    });
  }

  // 3.6 生徒ごとの個人予定表シート（1生徒1シート〜自動改ページ、複数係兼任も統合）
  if (incMemberTimetables) {
    const selectableCatalog = getConcertSelectableMembers();
    const assignedMembers = getConcertAssignedMembers(ds, selectableCatalog);
    let targetKeys = [];
    if (memberTimetableTargets.length === 1 && memberTimetableTargets[0] === '__all_with_unassigned__') {
      const seenK = new Set();
      targetKeys = [
        ...assignedMembers.map(m => m.key),
        ...selectableCatalog.map(m => `id:${m.id}`)
      ].filter(k => {
        if (seenK.has(k)) return false;
        seenK.add(k);
        return true;
      });
    } else if (memberTimetableTargets.length) {
      targetKeys = memberTimetableTargets;
    } else if (assignedMembers.length) {
      targetKeys = assignedMembers.map(m => m.key);
    } else {
      targetKeys = selectableCatalog.map(m => `id:${m.id}`);
    }

    targetKeys.forEach(tKey => {
      const mt = buildConcertMemberTimetableEntries(ds, tKey, selectableCatalog);
      if (!mt.memberName) return;
      const roleBadgesHtml = mt.roleAssignments.length
        ? mt.roleAssignments.map(a => `<span class="cs-shift-item"><span class="cs-shift-lbl">${esc(a.roleName)}</span><span class="cs-bold">${esc(a.shiftLabel)}</span></span>`).join('')
        : '<span class="cs-shift-unassigned">（係割当なし・全体進行のみ）</span>';
      const partGenMeta = [mt.gen, mt.part].filter(Boolean).join(' ');

      const mtBlocks = [
        {
          type: 'html',
          estHeight: 74,
          html: `
            <div class="cs-role-box" style="margin-bottom:8px;">
              <div class="cs-role-hd">
                <span class="cs-role-name">👤 ${esc(mt.memberName)}　個人予定表</span>
                <span class="cs-role-meta">${[
                  partGenMeta ? esc(partGenMeta) : '',
                  ds?.gatherTime ? `全体集合 ${esc(ds.gatherTime)}` : '',
                  ds?.stageTime ? `開演 ${esc(ds.stageTime)}` : ''
                ].filter(Boolean).join('　')}</span>
              </div>
              <div class="cs-role-shifts">${roleBadgesHtml}</div>
            </div>
          `
        },
        {
          type: 'table',
          tableClass: 'cs-tbl',
          colCount: 4,
          theadHtml: `
            <thead>
              <tr>
                <th style="width:15%;" class="cs-center">時刻</th>
                <th style="width:13%;" class="cs-center">区分・係</th>
                <th style="width:42%;">動き・担当タスク・動線</th>
                <th style="width:30%;">場所・備考</th>
              </tr>
            </thead>
          `,
          rows: mt.entries.length
            ? mt.entries.map(en => {
                const isDirect = en.category === 'direct';
                const rowCls = isDirect ? 'cs-tl-stage' : (en.category === 'context' ? 'cs-tl-break' : '');
                const badgeCls = isDirect ? 'cs-kb-stage' : (en.category === 'all' ? 'cs-kb-gather' : 'cs-kb-break');
                const chkHtml = renderConcertPrintCheckListHTML(en.checks, { showAssignee: true, parentAssignee: en.badge || '' });
                const placeTxt = shortenConcertPlaceName(en.place || '', venueName, omitVenuePrefix);
                return {
                  estHeight: 30 + sanitizeConcertPrintChecks(en.checks).length * 16,
                  html: `
                    <tr class="${rowCls}">
                      <td class="cs-time-cell">${formatConcertTimeCellHTML(en.time, en.endTime)}</td>
                      <td class="cs-center"><span class="cs-kbadge ${badgeCls}">${esc(en.badge)}</span></td>
                      <td><div class="${isDirect ? 'cs-bold' : ''}">${esc(en.title)}</div>${chkHtml}</td>
                      <td class="cs-place-cell">${[placeTxt ? esc(placeTxt) : '', en.note ? esc(en.note) : ''].filter(Boolean).join('<br>') || ''}</td>
                    </tr>
                  `
                };
              })
            : [{
                estHeight: 34,
                html: '<tr><td colspan="4" class="cs-center" style="color:#64748b;">（進行表に該当する予定がありません）</td></tr>'
              }]
        }
      ];

      logicalSheets.push({
        tag: `個人予定表｜${mt.memberName}`,
        title: evTitle,
        metaHtml: baseMetaHtml,
        blocks: mtBlocks
      });
    });
  }

  // 4. 積込・持ち物リスト（空行除外・行/帰列統一・固定CSSチェックボックス・空欄下〃抑止）
  const packing = normalizeConcertPacking(ds?.packing);
  if (incPacking && packing.length) {
    let rowNo = 0;
    const packBlocks = [];
    const emptyDashPack = '<span class="cs-empty-dash">—</span>';
    CONCERT_PACKING_CATEGORIES.forEach(cat => {
      const list = packing.filter(p => {
        if (p.category !== cat.key) return false;
        const hasName = Boolean(String(p.name || '').trim());
        const hasValidSub = Array.isArray(p.subItems) && p.subItems.some(s => s && String(s.name || '').trim());
        return hasName || hasValidSub;
      });
      if (!list.length) return;
      packBlocks.push({
        type: 'table',
        tableClass: 'cs-tbl',
        colCount: 8,
        repeatSubHeader: true,
        subHeaderHtml: `<div class="cs-sub-h">${esc(cat.label)}</div>`,
        subHeaderContHtml: `<div class="cs-sub-h">${esc(cat.label)}（続き）</div>`,
        colgroupHtml: '<colgroup><col style="width:7%;"><col style="width:35%;"><col style="width:7%;"><col style="width:13%;"><col style="width:13%;"><col style="width:13%;"><col style="width:6%;"><col style="width:6%;"></colgroup>',
        theadHtml: `
          <thead>
            <tr>
              <th style="width:7%;" class="cs-center">No.</th>
              <th style="width:35%;">項目</th>
              <th style="width:7%;" class="cs-center">個数</th>
              <th style="width:13%;">責任者</th>
              <th style="width:13%;">置き場</th>
              <th style="width:13%;">備考</th>
              <th style="width:6%;" class="cs-pack-chk-th">行</th>
              <th style="width:6%;" class="cs-pack-chk-th">帰</th>
            </tr>
          </thead>
        `,
        rows: list.flatMap(p => {
          rowNo += 1;
          const parentNo = rowNo;
          const subs = Array.isArray(p.subItems) ? p.subItems.filter(s => s && String(s.name || '').trim()) : [];
          const hasOwner = Boolean(String(p.owner || '').trim());
          const hasPlace = Boolean(String(p.place || '').trim());
          const outRows = [{
            estHeight: 30,
            html: `
              <tr${subs.length ? ' style="background:#f8fafc;"' : ''}>
                <td class="cs-center cs-num cs-bold">${parentNo}</td>
                <td class="cs-bold">${esc(p.name)}${subs.length ? ` <span class="cs-nowrap" style="font-size:8.5px;color:#475569;font-weight:700;">（中身${subs.length}点）</span>` : ''}</td>
                <td class="cs-center cs-num">${esc(p.qty || '')}</td>
                <td>${hasOwner ? esc(p.owner) : ''}</td>
                <td>${hasPlace ? esc(p.place) : ''}</td>
                <td>${p.note ? esc(p.note) : ''}</td>
                <td class="cs-pack-chk-td">${CONCERT_PRINT_PACK_CHK_HTML}</td>
                <td class="cs-pack-chk-td">${CONCERT_PRINT_PACK_CHK_HTML}</td>
              </tr>
            `
          }];
          subs.forEach((s, sIdx) => {
            outRows.push({
              estHeight: 24,
              html: `
                <tr style="background:#ffffff;">
                  <td class="cs-center cs-num" style="font-size:8.5px;color:#64748b;">${parentNo}-${sIdx + 1}</td>
                  <td style="padding-left:14px;color:#1e293b;"><span style="display:inline-block;margin-right:6px;color:#64748b;">└</span>${esc(s.name)}</td>
                  <td class="cs-center cs-num">${esc(s.qty || '')}</td>
                  <td class="cs-center" style="color:#64748b;">${hasOwner ? '〃' : ''}</td>
                  <td class="cs-center" style="color:#64748b;">${hasPlace ? '〃' : ''}</td>
                  <td style="font-size:9px;color:#475569;">${s.note ? esc(s.note) : ''}</td>
                  <td class="cs-pack-chk-td">${CONCERT_PRINT_PACK_CHK_HTML}</td>
                  <td class="cs-pack-chk-td">${CONCERT_PRINT_PACK_CHK_HTML}</td>
                </tr>
              `
            });
          });
          return outRows;
        })
      });
    });

    if (packBlocks.length) {
      logicalSheets.push({
        tag: '積込・持ち物リスト',
        title: evTitle,
        metaHtml: baseMetaHtml,
        blocks: packBlocks
      });
    }
  }

  return { logicalSheets, styleBlock, posterMode };
}

function buildConcertSheetPagesHTML(ev, ds, opts = {}) {
  const { logicalSheets, styleBlock, posterMode } = buildConcertLogicalSheets(ev, ds, opts);
  if (!logicalSheets.length) return [];
  return paginateConcertSheetsToA4Pages(logicalSheets, styleBlock, posterMode);
}

/**
 * ブラウザ標準の印刷エンジン（@media print / ベクターテキストPDF）用の完全HTMLを生成
 * - 標準 <table> + <thead style="display:table-header-group"> により全ページでヘッダーを自動反復
 * - 画像化(html2canvas)を使わずテキスト選択可能・軽量なPDFを出力
 */
function buildConcertVectorPrintHTML(ev, ds, opts = {}) {
  const { logicalSheets, styleBlock } = buildConcertLogicalSheets(ev, ds, opts);
  if (!logicalSheets.length) return '';
  const sheetsHtml = logicalSheets.map(sheet => {
    const head = buildConcertDocHeadHTML(sheet.tag, sheet.title, sheet.metaHtml, false);
    const body = (sheet.blocks || []).map(blk => {
      if (!blk) return '';
      if (blk.type === 'html') return blk.html || '';
      if (blk.type === 'table') {
        const rows = Array.isArray(blk.rows) ? blk.rows : [];
        if (!rows.length) return '';
        const tblCls = blk.tableClass || 'cs-tbl';
        const sub = blk.subHeaderHtml || '';
        if (blk.groupBySongAndBreak) {
          // プログラム進行表：曲行＋直後退場行を同一 tbody(break-inside:avoid) で分断防止し、休憩行の直後で改ページ
          const tbodies = [];
          for (let i = 0; i < rows.length; i++) {
            const cur = rows[i];
            if (cur.breakAfterPage) {
              tbodies.push(`<tbody class="cs-prog-break-after-page">${cur.html}</tbody>`);
              continue;
            }
            if (cur.isBanner && i + 1 < rows.length && rows[i + 1].isSong) {
              const bundle = [cur.html, rows[i + 1].html];
              i += 1;
              while (i + 1 < rows.length && rows[i + 1].attachToPrevSong) {
                i += 1;
                bundle.push(rows[i].html);
              }
              tbodies.push(`<tbody class="cs-song-group-keep">${bundle.join('')}</tbody>`);
              continue;
            }
            if (cur.isSong) {
              const bundle = [cur.html];
              while (i + 1 < rows.length && rows[i + 1].attachToPrevSong) {
                i += 1;
                bundle.push(rows[i].html);
              }
              tbodies.push(`<tbody class="cs-song-group-keep">${bundle.join('')}</tbody>`);
              continue;
            }
            tbodies.push(`<tbody>${cur.html}</tbody>`);
          }
          return `${sub}<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml || ''}${tbodies.join('')}</table>`;
        }
        if (blk.groupByBanner) {
          // 部見出し（■第1部、■ロビー演奏等）ごとに <tbody> を分け、少行数の部（例：見出し＋1〜2曲）は下端潰れ防止のため丸ごと改ページ
          const groups = [];
          let curGrp = [];
          rows.forEach(r => {
            if (r.isBanner && curGrp.length) {
              groups.push(curGrp);
              curGrp = [];
            }
            curGrp.push(r);
          });
          if (curGrp.length) groups.push(curGrp);
          const tbodiesHtml = groups.map(grp => {
            const keepTogether = grp[0]?.isBanner && grp.length <= 3;
            return `<tbody${keepTogether ? ' class="cs-part-tbody-keep"' : ''}>${grp.map(r => r.html).join('')}</tbody>`;
          }).join('');
          return `${sub}<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml || ''}${tbodiesHtml}</table>`;
        }
        return `${sub}<table class="${tblCls}">${blk.colgroupHtml || ''}${blk.theadHtml || ''}<tbody>${rows.map(r => r.html).join('')}</tbody></table>`;
      }
      return '';
    }).join('');
    return `<section class="cs-sheet cs-vector-sheet">${head}${body}</section>`;
  }).join('');
  return `${styleBlock}${sheetsHtml}`;
}

function openConcertPrintModal(ev, dsOverride = null, modalOpts = {}) {
  const ds = dsOverride || (typeof normalizeEventDaySchedule === 'function' ? normalizeEventDaySchedule(ev) : (ev?.daySchedule || {}));
  const hasProg = Array.isArray(ds?.program?.items) && ds.program.items.length > 0;
  const actionCount = hasProg ? ds.program.items.filter(x => x.rowType === 'action').length : 0;
  const stageMaps = normalizeConcertStageMaps(ds?.stageMaps);
  const hasStageMaps = stageMaps.length > 0;
  const hasRoles = Array.isArray(ds?.roles) && ds.roles.length > 0;
  const hasPack = Array.isArray(ds?.packing) && ds.packing.length > 0;
  const selectableCatalog = getConcertSelectableMembers();
  const assignedMembers = getConcertAssignedMembers(ds, selectableCatalog);
  const assignedKeySet = new Set(assignedMembers.map(m => m.key));
  const unassignedMembers = selectableCatalog.filter(m => !assignedKeySet.has(`id:${m.id}`));
  const hasMemberTargets = assignedMembers.length > 0 || selectableCatalog.length > 0;
  const onReturn = typeof modalOpts?.onReturn === 'function' ? modalOpts.onReturn : null;

  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">🖨️ 進行表・運営資料 印刷／テキストPDF出力</h2>
        ${onReturn
          ? '<button type="button" id="csp-return-btn" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold">← 編集へ戻る</button>'
          : '<button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>'}
      </div>
      <p class="text-[11px] font-bold text-slate-600">ベクター印刷（テキストPDF）方式で文字潰れを防ぎ軽量に出力します。資料種別ごとに分けて出力できるため、不要なページ肥大化も起きません。</p>

      <!-- 出力モード分離：全体進行表パック / 係別時間割 / 個人予定表 -->
      <div class="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200">
        <label class="csp-mode-tab cursor-pointer">
          <input type="radio" name="csp-mode" value="master" checked class="sr-only csp-opt-chk">
          <span class="csp-mode-pill block text-center py-2 px-1 rounded-xl text-[11px] font-extrabold bg-navy-900 text-white">📋 全体進行表</span>
        </label>
        <label class="csp-mode-tab ${hasRoles ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}">
          <input type="radio" name="csp-mode" value="role" ${hasRoles ? '' : 'disabled'} class="sr-only csp-opt-chk">
          <span class="csp-mode-pill block text-center py-2 px-1 rounded-xl text-[11px] font-extrabold text-slate-700">🏷️ 係別時間割</span>
        </label>
        <label class="csp-mode-tab ${hasMemberTargets ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}">
          <input type="radio" name="csp-mode" value="member" ${hasMemberTargets ? '' : 'disabled'} class="sr-only csp-opt-chk">
          <span class="csp-mode-pill block text-center py-2 px-1 rounded-xl text-[11px] font-extrabold text-slate-700">👤 個人予定表</span>
        </label>
      </div>

      <!-- モード1: 全体進行表パック -->
      <div id="csp-panel-master" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <label class="flex items-center gap-2 text-xs font-extrabold text-slate-800 cursor-pointer">
          <input type="checkbox" id="csp-inc-tl" checked class="csp-opt-chk accent-indigo-600"> 📅 全体進行表（時間・進行・場所・担当・諸注意）
        </label>
        <div class="space-y-1">
          <label ${hasProg ? '' : 'aria-disabled="true"'} class="flex items-center gap-2 text-xs font-extrabold ${hasProg ? 'text-slate-800 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}">
            <input type="checkbox" id="csp-inc-prog" ${hasProg ? '' : 'disabled'} class="csp-opt-chk accent-indigo-600">
            🎼 プログラム進行表${hasProg ? `（${ds.program.items.length}行）` : '（未入力のため選択不可）'}
          </label>
          ${actionCount > 0 ? `
            <label style="margin-left:1.25rem;" class="flex items-center gap-2 text-[11px] font-bold text-emerald-900 cursor-pointer">
              <input type="checkbox" id="csp-inc-actions" checked class="csp-opt-chk accent-indigo-600">
              🎯 細かい進行（入退場・動線・捌け先：${actionCount}件）を含める
            </label>
          ` : ''}
        </div>
        <label ${hasStageMaps ? '' : 'aria-disabled="true"'} class="flex items-center gap-2 text-xs font-extrabold ${hasStageMaps ? 'text-slate-800 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}">
          <input type="checkbox" id="csp-inc-smaps" ${hasStageMaps ? '' : 'disabled'} class="csp-opt-chk accent-indigo-600">
          📐 舞台図・立ち位置図${hasStageMaps ? `（${stageMaps.length}枚）` : '（未登録のため選択不可）'}
        </label>
        <label ${hasRoles ? '' : 'aria-disabled="true"'} class="flex items-center gap-2 text-xs font-extrabold ${hasRoles ? 'text-slate-800 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}">
          <input type="checkbox" id="csp-inc-roles" ${hasRoles ? '' : 'disabled'} class="csp-opt-chk accent-indigo-600">
          👥 係分担表${hasRoles ? `（${ds.roles.length}係）` : '（未入力のため選択不可）'}
        </label>
        <label ${hasPack ? '' : 'aria-disabled="true"'} class="flex items-center gap-2 text-xs font-extrabold ${hasPack ? 'text-slate-800 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}">
          <input type="checkbox" id="csp-inc-pack" ${hasPack ? '' : 'disabled'} class="csp-opt-chk accent-indigo-600">
          📦 積込・持ち物リスト${hasPack ? `（${ds.packing.length}点）` : '（未入力のため選択不可）'}
        </label>
      </div>

      <!-- モード2: 係別時間割 -->
      <div id="csp-panel-role" class="hidden p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2">
        <p class="text-xs font-extrabold text-emerald-950">🏷️ 係別の時間割シートを出力（1係ごとに改ページ）</p>
        ${hasRoles ? `
          <select id="csp-role-tt-target" class="csp-opt-chk w-full px-2.5 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-bold text-slate-800">
            <option value="__all__">全係まとめて出力（${ds.roles.length}係）</option>
            ${getConcertRoleNames(ds.roles).map(rn => `<option value="${esc(rn)}">${esc(rn)} のみ出力</option>`).join('')}
          </select>
        ` : '<p class="text-[11px] text-slate-500">係分担が未登録です</p>'}
      </div>

      <!-- モード3: 個人予定表 -->
      <div id="csp-panel-member" class="hidden p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
        <p class="text-xs font-extrabold text-indigo-950">👤 生徒ごとの個人予定表を出力（1名ごとに改ページ）</p>
        ${hasMemberTargets ? `
          <select id="csp-member-tt-target" class="csp-opt-chk w-full px-2.5 py-2 rounded-xl bg-white border border-indigo-300 text-xs font-bold text-slate-800">
            <option value="__all__">${assignedMembers.length ? `係割当済みの全員まとめて出力（${assignedMembers.length}名）` : `現役部員全員まとめて出力（${selectableCatalog.length}名）`}</option>
            ${(assignedMembers.length > 0 && unassignedMembers.length > 0) ? `<option value="__all_with_unassigned__">現役部員＋外部全員まとめて出力（${assignedMembers.length + unassignedMembers.length}名・係未割当含む）</option>` : ''}
            ${assignedMembers.length ? `<optgroup label="🏷️ 係割当済み">
              ${assignedMembers.map(m => `<option value="${esc(m.key)}">${esc(m.name)}（${esc([...new Set(m.roleAssignments.map(a => a.roleName))].join('・'))}）</option>`).join('')}
            </optgroup>` : ''}
            ${unassignedMembers.length ? `<optgroup label="👥 その他の現役部員（全体進行のみ）">
              ${unassignedMembers.map(m => `<option value="id:${esc(m.id)}">${esc(m.name)}${m.part ? `（${esc(m.part)}）` : ''}</option>`).join('')}
            </optgroup>` : ''}
          </select>
        ` : '<p class="text-[11px] text-slate-500">部員が未登録です</p>'}
      </div>

      <!-- 表示・レイアウト調整オプション -->
      <div class="p-2.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
        <label class="flex items-center gap-2 text-[11px] font-extrabold text-slate-800 cursor-pointer">
          <input type="checkbox" id="csp-show-gaps" checked class="csp-opt-chk accent-indigo-600">
          ⏱️ 予定間の空白時間（移動・予備時間）を薄く表示する
        </label>
        <label class="flex items-center gap-2 text-[11px] font-extrabold text-slate-800 cursor-pointer">
          <input type="checkbox" id="csp-omit-venue" checked class="csp-opt-chk accent-indigo-600">
          📍 場所欄からヘッダーと重複する会場名を省略する
        </label>
        <label class="flex items-center gap-2 text-[11px] font-extrabold text-amber-950 cursor-pointer">
          <input type="checkbox" id="csp-poster" class="csp-opt-chk accent-indigo-600">
          🔍 掲示用大きめ文字モード（舞台袖・廊下のA3拡大掲示向け）
        </label>
      </div>

      <div class="flex items-center gap-2 flex-wrap pt-1">
        <button type="button" id="csp-preview-btn"
          class="py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-extrabold">
          👁️ 紙面プレビュー
        </button>
        <button type="button" id="csp-print-btn"
          class="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          📄 PDF保存 ／ A4印刷（テキストPDF）
        </button>
      </div>
      <p class="text-[10px] font-bold text-slate-500">※ 印刷ダイアログで送信先を「PDFに保存」にすると、文字が選択でき・拡大しても潰れない軽量PDFとして保存できます。</p>

      <div id="csp-preview-wrap" class="hidden space-y-1.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p id="csp-preview-meta" class="text-[11px] font-extrabold text-indigo-900"></p>
          <button type="button" id="csp-preview-fit-toggle" class="hidden min-h-[36px] px-2.5 py-1 rounded-xl bg-white border border-indigo-200 text-indigo-800 text-[11px] font-extrabold">🔍 100%拡大</button>
        </div>
        <p class="sm:hidden text-[11px] font-bold text-slate-600">← 100%拡大時は左右にスワイプして全体を確認 →</p>
        <div id="csp-preview-scroller" class="p-3 rounded-2xl bg-slate-200/80 border border-slate-300 overflow-x-auto overflow-y-auto" style="max-height:calc(var(--vvh, 100dvh) - 11rem - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));">
          <div id="csp-preview-stage" data-a4-scale-inner="1" style="min-width:794px;"></div>
        </div>
      </div>
    </div>
  `, root => {
    const getMode = () => root.querySelector('input[name="csp-mode"]:checked')?.value || 'master';

    const updateModeUI = () => {
      const mode = getMode();
      root.querySelector('#csp-panel-master')?.classList.toggle('hidden', mode !== 'master');
      root.querySelector('#csp-panel-role')?.classList.toggle('hidden', mode !== 'role');
      root.querySelector('#csp-panel-member')?.classList.toggle('hidden', mode !== 'member');
      root.querySelectorAll('.csp-mode-tab').forEach(lbl => {
        const inp = lbl.querySelector('input[name="csp-mode"]');
        const pill = lbl.querySelector('.csp-mode-pill');
        if (!pill || !inp) return;
        const active = inp.checked;
        pill.className = `csp-mode-pill block text-center py-2 px-1 rounded-xl text-[11px] font-extrabold ${active ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white/70'}`;
      });
    };

    const getOpts = () => {
      const mode = getMode();
      const rtTarget = root.querySelector('#csp-role-tt-target')?.value || '__all__';
      const mtTarget = root.querySelector('#csp-member-tt-target')?.value || '__all__';
      const common = {
        posterMode: Boolean(root.querySelector('#csp-poster')?.checked),
        showGaps: Boolean(root.querySelector('#csp-show-gaps')?.checked),
        omitVenuePrefix: Boolean(root.querySelector('#csp-omit-venue')?.checked)
      };
      if (mode === 'role') {
        return {
          ...common,
          timeline: false,
          program: false,
          stageMaps: false,
          roles: false,
          packing: false,
          roleTimetables: true,
          roleTimetableTargets: (rtTarget && rtTarget !== '__all__') ? [rtTarget] : [],
          memberTimetables: false
        };
      }
      if (mode === 'member') {
        return {
          ...common,
          timeline: false,
          program: false,
          stageMaps: false,
          roles: false,
          packing: false,
          roleTimetables: false,
          memberTimetables: true,
          memberTimetableTargets: (mtTarget && mtTarget !== '__all__') ? [mtTarget] : []
        };
      }
      return {
        ...common,
        timeline: Boolean(root.querySelector('#csp-inc-tl')?.checked),
        program: Boolean(root.querySelector('#csp-inc-prog')?.checked),
        includeActions: root.querySelector('#csp-inc-actions') ? Boolean(root.querySelector('#csp-inc-actions').checked) : true,
        stageMaps: Boolean(root.querySelector('#csp-inc-smaps')?.checked),
        roles: Boolean(root.querySelector('#csp-inc-roles')?.checked),
        roleTimetables: false,
        memberTimetables: false,
        packing: Boolean(root.querySelector('#csp-inc-pack')?.checked)
      };
    };

    if (onReturn) {
      root.querySelector('#csp-return-btn')?.addEventListener('click', () => onReturn());
    }

    let previewOpen = false;
    let previewScaler = null;
    let previewSeq = 0;
    ui.onModalClose = () => {
      previewScaler?.destroy();
      previewScaler = null;
    };
    const syncActionCheckState = () => {
      const progChk = root.querySelector('#csp-inc-prog');
      const actChk = root.querySelector('#csp-inc-actions');
      if (!progChk || !actChk) return;
      const on = Boolean(progChk.checked);
      actChk.disabled = !on;
      const lbl = actChk.closest('label');
      if (lbl) lbl.classList.toggle('opacity-50', !on);
    };
    const refreshPreview = async () => {
      const wrap = root.querySelector('#csp-preview-wrap');
      const stage = root.querySelector('#csp-preview-stage');
      const meta = root.querySelector('#csp-preview-meta');
      const scroller = root.querySelector('#csp-preview-scroller');
      const fitBtn = root.querySelector('#csp-preview-fit-toggle');
      if (!wrap || !stage) return;
      const seq = ++previewSeq;
      if (!previewOpen) {
        wrap.classList.add('hidden');
        return;
      }
      wrap.classList.remove('hidden');
      const reqOpts = getOpts();
      if (reqOpts.stageMaps && hasStageMaps) {
        reqOpts.stageMapSignedUrls = await resolveConcertStageMapsSignedUrls(stageMaps);
        if (seq !== previewSeq || !previewOpen || !wrap.isConnected) return;
      }
      const built = buildConcertLogicalSheets(ev, ds, reqOpts);
      if (!built || !built.logicalSheets.length) {
        if (meta) meta.textContent = '出力するシートが選択されていません';
        stage.innerHTML = '';
        return;
      }
      if (meta) meta.textContent = '⏳ A4プレビューを生成中...';
      stage.innerHTML = '<div class="p-8 text-center text-xs font-bold text-slate-600">⏳ 紙面レイアウトを計算しています...</div>';
      const pages = await paginateConcertSheetsToA4PagesAsync(built.logicalSheets, built.styleBlock, built.posterMode, {
        shouldCancel: () => seq !== previewSeq || !previewOpen || !wrap.isConnected,
        onProgress: (done, total) => {
          if (meta && seq === previewSeq && total > 1) {
            meta.textContent = `⏳ プレビュー生成中... (${done}/${total})`;
          }
        }
      });
      if (!pages || seq !== previewSeq || !previewOpen || !wrap.isConnected) return;
      if (meta) meta.textContent = pages.length ? `📄 A4出力プレビュー（目安 ${pages.length} ページ・テキストPDF対応）` : '出力するシートが選択されていません';
      let injectedStyle = '';
      const strippedPages = pages.map(p => {
        const m = p.match(/<style[^>]*>[\s\S]*?<\/style>/i);
        if (m && !injectedStyle) injectedStyle = stripPrintAtRulesForPreview(m[0]);
        return p
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
          .replace('class="ap-a4-page cs-sheet"', 'class="ap-a4-page ap-a4-preview-page cs-sheet"');
      });
      stage.innerHTML = injectedStyle + strippedPages.join('');
      if (scroller && typeof bindResponsiveA4Preview === 'function') {
        if (!previewScaler) {
          previewScaler = bindResponsiveA4Preview(scroller, { baseWidth: 794, toggleBtnEl: fitBtn, defaultFit: true });
        } else {
          previewScaler.refresh();
        }
      }
    };

    root.querySelector('#csp-preview-btn')?.addEventListener('click', e => {
      previewOpen = !previewOpen;
      e.currentTarget.textContent = previewOpen ? '🙈 プレビューを閉じる' : '👁️ 紙面プレビュー';
      refreshPreview();
    });

    root.querySelectorAll('.csp-opt-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        syncActionCheckState();
        updateModeUI();
        if (previewOpen) refreshPreview();
      });
    });
    syncActionCheckState();
    updateModeUI();

    root.querySelector('#csp-print-btn')?.addEventListener('click', e => withButtonLock(e.currentTarget, async () => {
      const opts = getOpts();
      if (opts.stageMaps && hasStageMaps) {
        opts.stageMapSignedUrls = await resolveConcertStageMapsSignedUrls(stageMaps);
      }
      const vectorHtml = buildConcertVectorPrintHTML(ev, ds, opts);
      if (!vectorHtml) { showToast('出力するシートを1つ以上選択してください', 'warn'); return; }
      const mode = getMode();
      const suffix = mode === 'role' ? '係別時間割' : (mode === 'member' ? '個人予定表' : '進行表');
      const cleanDateTitle = ev?.date ? `（${ev.date}）` : '';
      const title = `${ev?.name || '定期演奏会'} ${suffix}${cleanDateTitle}`;
      if (typeof printHtmlViaPrintRoot === 'function') {
        printHtmlViaPrintRoot(vectorHtml, title);
      } else {
        try {
          if (document.fonts && typeof document.fonts.ready?.then === 'function') {
            await Promise.race([document.fonts.ready, new Promise(res => setTimeout(res, 1200))]);
          }
        } catch (_) {}
        window.print();
      }
    }, { lockKey: 'csp_print' }));
  }, { wide: true, ...(onReturn ? { lockClose: true } : {}) });
}

// ----------------------------------------------------------------------------
// 7. グローバル公開・ChoirPure登録
// ----------------------------------------------------------------------------
if (typeof window !== 'undefined') {
  window.normalizeConcertProgram = normalizeConcertProgram;
  window.normalizeConcertRoles = normalizeConcertRoles;
  window.normalizeConcertPacking = normalizeConcertPacking;
  window.normalizeConcertStageMaps = normalizeConcertStageMaps;
  window.resolveConcertStageMapImageUrl = resolveConcertStageMapImageUrl;
  window.resolveConcertStageMapsSignedUrls = resolveConcertStageMapsSignedUrls;
  window.stripPrintAtRulesForPreview = stripPrintAtRulesForPreview;
  window.computeConcertProgramSchedule = computeConcertProgramSchedule;
  window.buildConcertTimelineRowsFromProgram = buildConcertTimelineRowsFromProgram;
  window.isProgramSyncedTimelineRow = isProgramSyncedTimelineRow;
  window.dedupeConcertTimelineRows = dedupeConcertTimelineRows;
  window.hasDuplicateConcertTimelineRows = hasDuplicateConcertTimelineRows;
  window.mergeProgramIntoConcertTimeline = mergeProgramIntoConcertTimeline;
  window.shiftConcertProgramHours = shiftConcertProgramHours;
  window.getConcertRoleNames = getConcertRoleNames;
  window.matchAssigneeToConcertRoles = matchAssigneeToConcertRoles;
  window.isConcertOtherAssignee = isConcertOtherAssignee;
  window.getConcertSelectableMembers = getConcertSelectableMembers;
  window.detectConcertRoleConflicts = detectConcertRoleConflicts;
  window.buildConcertRoleTimetableEntries = buildConcertRoleTimetableEntries;
  window.resolveConcertShiftMembers = resolveConcertShiftMembers;
  window.collectConcertRoleLinkedChecks = collectConcertRoleLinkedChecks;
  window.collectConcertProgramRoleEntries = collectConcertProgramRoleEntries;
  window.collectConcertUnassignedChecks = collectConcertUnassignedChecks;
  window.groupConcertRoleLinkedChecksBySlot = groupConcertRoleLinkedChecksBySlot;
  window.listConcertTimelineTaskTargets = listConcertTimelineTaskTargets;
  window.getConcertAssignedMembers = getConcertAssignedMembers;
  window.getConcertSelectableGenerations = getConcertSelectableGenerations;
  window.ensureConcertRoleInDraft = ensureConcertRoleInDraft;
  window.buildConcertMemberTimetableEntries = buildConcertMemberTimetableEntries;
  window.renderConcertRolePickerHTML = renderConcertRolePickerHTML;
  window.bindConcertRolePickerEvents = bindConcertRolePickerEvents;
  window.extractEventSongsForProgram = extractEventSongsForProgram;
  window.mergeImportedSongsIntoProgram = mergeImportedSongsIntoProgram;
  window.renderConcertProgramTabHTML = renderConcertProgramTabHTML;
  window.renderConcertRolesTabHTML = renderConcertRolesTabHTML;
  window.renderConcertPackingTabHTML = renderConcertPackingTabHTML;
  window.syncConcertTabsToDraft = syncConcertTabsToDraft;
  window.bindConcertTabActions = bindConcertTabActions;
  window.buildConcertSheetPagesHTML = buildConcertSheetPagesHTML;
  window.buildConcertVectorPrintHTML = buildConcertVectorPrintHTML;
  window.sanitizeConcertPrintChecks = sanitizeConcertPrintChecks;
  window.shouldShowConcertKindBadge = shouldShowConcertKindBadge;
  window.shouldShowConcertCheckAssignee = shouldShowConcertCheckAssignee;
  window.shortenConcertPlaceName = shortenConcertPlaceName;
  window.resolveConcertOpenTime = resolveConcertOpenTime;
  window.detectConcertTimelineGaps = detectConcertTimelineGaps;
  window.openConcertPrintModal = openConcertPrintModal;
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    parseConcertHmToSec,
    fmtConcertSecToHm,
    fmtConcertDurationSec,
    parseConcertDurationToSec,
    cloneConcertStageSetup,
    propagateConcertStageSetupDown,
    normalizeConcertProgram,
    normalizeConcertRoles,
    normalizeConcertPacking,
    normalizeConcertStageMaps,
    resolveConcertStageMapImageUrl,
    resolveConcertStageMapsSignedUrls,
    stripPrintAtRulesForPreview,
    computeConcertProgramSchedule,
    buildConcertTimelineRowsFromProgram,
    isProgramSyncedTimelineRow,
    dedupeConcertTimelineRows,
    hasDuplicateConcertTimelineRows,
    mergeProgramIntoConcertTimeline,
    shiftConcertProgramHours,
    getConcertRoleNames,
    matchAssigneeToConcertRoles,
    isConcertOtherAssignee,
    getConcertSelectableMembers,
    detectConcertRoleConflicts,
    buildConcertRoleTimetableEntries,
    resolveConcertShiftMembers,
    collectConcertRoleLinkedChecks,
    collectConcertProgramRoleEntries,
    collectConcertUnassignedChecks,
    groupConcertRoleLinkedChecksBySlot,
    formatConcertRoleSlotTitle,
    formatConcertStaffLabelHTML,
    wrapNowrapConcertTokens,
    listConcertTimelineTaskTargets,
    getConcertAssignedMembers,
    getConcertSelectableGenerations,
    ensureConcertRoleInDraft,
    buildConcertMemberTimetableEntries,
    renderConcertRolePickerHTML,
    extractEventSongsForProgram,
    mergeImportedSongsIntoProgram,
    CONCERT_PROGRAM_TEMPLATE_CATALOG,
    buildConcertProgramTemplateByKey,
    buildDefaultConcertRolesTemplate,
    sanitizeConcertPrintChecks,
    shouldShowConcertKindBadge,
    shouldShowConcertCheckAssignee,
    shortenConcertPlaceName,
    resolveConcertOpenTime,
    formatConcertDurationMinLabel,
    formatConcertTimeCellHTML,
    detectConcertTimelineGaps,
    renderConcertPrintCheckListHTML,
    buildConcertSheetPagesHTML,
    buildConcertVectorPrintHTML
  });
}

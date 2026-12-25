/** ChoirLog Concert Run-of-Show Sheet Module (Program, Roles, Packing, A4 Print/PDF) */
// ============================================================================
// ChoirLog 機能モジュール：定期演奏会・本番 進行表／プログラム／係分担／積込リスト [v20.77]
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
const CS_UI_STATE = { showActions: true };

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
      shifts: Array.isArray(r.shifts)
        ? r.shifts
            .filter(s => s && typeof s === 'object')
            .map((s, sIdx) => ({
              id: String(s.id || `cs_${idx + 1}_${sIdx + 1}`),
              label: String(s.label || '').trim() || `担当${sIdx + 1}`,
              members: Array.isArray(s.members)
                ? s.members.map(m => String(m || '').trim()).filter(Boolean)
                : String(s.members || '').split(/[、,・\n]+/).map(m => m.trim()).filter(Boolean)
            }))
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
      checkBack: Boolean(p.checkBack)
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
      storage: String(m.storage || '').trim()
    }))
    .filter(m => m.url || m.title || m.note);
}

function resolveConcertStageMapImageUrl(sm) {
  if (!sm || typeof sm !== 'object') return '';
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
        partMap.set(it.part, {
          part: it.part,
          startSec,
          startHm: row.startHm,
          endSec,
          endHm: row.endHm,
          count: it.rowType === 'item' ? 1 : 0,
          perfSec: it.rowType === 'item' ? durSec : 0,
          changeoverSec: it.rowType === 'item' ? chgSec : 0
        });
      } else {
        existing.endSec = endSec;
        existing.endHm = row.endHm;
        if (it.rowType === 'item') {
          existing.count += 1;
          existing.perfSec += durSec;
          existing.changeoverSec += chgSec;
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
 */
function buildConcertTimelineRowsFromProgram(program, venueName = '') {
  const calc = computeConcertProgramSchedule(program);
  if (!calc.rows.length) return [];
  const place = venueName ? `${venueName} ホール` : 'ホール';
  const genRowId = suffix => (typeof genId === 'function' ? genId('dst') : `dst_prog_${suffix}_${Date.now()}`);
  const out = [];

  const firstStartSec = calc.rows[0].startSec;
  // 開演3分前の1ベル
  out.push({
    id: genRowId('bell0'),
    time: fmtConcertSecToHm(firstStartSec - 3 * 60),
    endTime: '',
    title: '1ベル（開演3分前アナウンス）',
    place,
    staff: 'アナウンス係',
    note: '',
    kind: 'bell',
    branches: []
  });

  const seenParts = new Set();
  for (let i = 0; i < calc.rows.length; i++) {
    const r = calc.rows[i];
    if (r.rowType === 'item') {
      const partKey = r.part || '本番';
      if (!seenParts.has(partKey)) {
        seenParts.add(partKey);
        const ps = calc.partSummaries.find(p => p.part === partKey);
        const isFirst = seenParts.size === 1;
        out.push({
          id: genRowId(`part_${seenParts.size}`),
          time: r.startHm,
          endTime: ps ? ps.endHm : r.endHm,
          title: `${isFirst ? '開演・本ベル ' : '本ベル '}【${partKey}】`,
          place,
          staff: r.conductor ? `指揮：${r.conductor}` : '',
          note: ps ? `${ps.count}曲（演奏計 ${fmtConcertDurationSec(ps.perfSec)}）` : '',
          kind: 'stage',
          branches: []
        });
      }
    } else if (r.rowType === 'break') {
      out.push({
        id: genRowId(`brk_${i}`),
        time: r.startHm,
        endTime: r.endHm,
        title: `${r.title || '休憩'}${r.durationSec ? `（${Math.round(r.durationSec / 60)}分）` : ''}`,
        place: 'ホワイエ・客席',
        staff: 'ドアマン・受付',
        note: '',
        kind: 'break',
        branches: []
      });
      if (r.durationSec >= 5 * 60) {
        out.push({
          id: genRowId(`bell_${i}`),
          time: fmtConcertSecToHm(r.endSec - 3 * 60),
          endTime: '',
          title: '1ベル（休憩終了3分前）',
          place,
          staff: 'アナウンス係',
          note: '',
          kind: 'bell',
          branches: []
        });
      }
    } else if (r.rowType === 'ending') {
      out.push({
        id: genRowId('end'),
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
      id: genRowId('end_auto'),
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

// ----------------------------------------------------------------------------
// 2. 合唱部 定期演奏会向けテンプレート
// ----------------------------------------------------------------------------
function buildDefaultConcertProgramTemplate(ev) {
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const items = [];
  // 本番に登録されているステージ・曲があれば取り込む
  const imported = extractEventSongsForProgram(ev);
  if (imported.length) {
    return { startTime: '13:30', items: imported };
  }
  items.push(
    { id: mkId('cp'), rowType: 'item', part: '第1部', orderLabel: '', title: '混声合唱ステージ 1曲目', composer: '', conductor: '', accompanist: '', durationSec: 240, changeoverSec: 30, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'item', part: '第1部', orderLabel: '', title: '混声合唱ステージ 2曲目', composer: '', conductor: '', accompanist: '', durationSec: 300, changeoverSec: 30, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'break', part: '全体', orderLabel: '休憩', title: '休憩', composer: '', conductor: '', accompanist: '', durationSec: 600, changeoverSec: 0, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'item', part: '第2部', orderLabel: '', title: '企画・ポップスステージ', composer: '', conductor: '', accompanist: '', durationSec: 900, changeoverSec: 60, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '全開', pianoStand: true, pageTurnChair: false, riser: '平舞台', soloStand: '', mic: 'MC用2本', memo: '' } },
    { id: mkId('cp'), rowType: 'break', part: '全体', orderLabel: '休憩', title: '休憩', composer: '', conductor: '', accompanist: '', durationSec: 900, changeoverSec: 0, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'item', part: '第3部', orderLabel: '', title: 'メイン合唱ステージ', composer: '', conductor: '', accompanist: '', durationSec: 1200, changeoverSec: 60, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '全開', pianoStand: true, pageTurnChair: true, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'item', part: 'アンコール', orderLabel: 'En', title: 'アンコール（全体合唱）', composer: '', conductor: '', accompanist: '', durationSec: 300, changeoverSec: 0, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '全開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' } },
    { id: mkId('cp'), rowType: 'ending', part: '全体', orderLabel: '終演', title: '終演・お見送り', composer: '', conductor: '', accompanist: '', durationSec: 0, changeoverSec: 0, timeMode: 'auto', manualTime: '', stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' } }
  );
  return { startTime: '13:30', items };
}

function extractEventSongsForProgram(ev) {
  if (!ev) return [];
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  const allSongs = [
    ...(Array.isArray(db?.songs) ? db.songs : []),
    ...(Array.isArray(db?.archivedSongs) ? db.archivedSongs : [])
  ];
  const repList = Array.isArray(db?.repertoire) ? db.repertoire : [];
  const findSong = sid => allSongs.find(s => String(s.id) === String(sid)) || null;
  const findRep = s => {
    if (!s) return null;
    if (s.repertoireId) {
      const hit = repList.find(r => String(r.id) === String(s.repertoireId));
      if (hit) return hit;
    }
    const t = String(s.title || '').trim();
    return repList.find(r => String(r.title || '').trim() === t) || null;
  };
  const items = [];
  const stages = Array.isArray(ev.stages) && ev.stages.length ? ev.stages : null;

  if (stages) {
    stages.forEach((st, stIdx) => {
      const partName = String(st?.name || `第${stIdx + 1}部`).trim();
      const sids = Array.isArray(st?.songIds) ? st.songIds : [];
      if (stIdx > 0 && sids.length) {
        items.push({
          id: mkId('cp'), rowType: 'break', part: '全体', orderLabel: '休憩', title: '休憩',
          composer: '', conductor: '', accompanist: '', durationSec: 600, changeoverSec: 0,
          timeMode: 'auto', manualTime: '',
          stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
        });
      }
      sids.forEach(sid => {
        const sObj = findSong(sid);
        if (!sObj) return;
        const rep = findRep(sObj);
        const durSec = parseConcertDurationToSec(rep?.duration || '') || 240;
        items.push({
          id: mkId('cp'),
          rowType: 'item',
          part: partName,
          orderLabel: '',
          title: String(sObj.title || ''),
          composer: String(sObj.composer || rep?.composer || ''),
          conductor: String(ev.conductor || ''),
          accompanist: String(ev.accompanist || ''),
          durationSec: durSec,
          changeoverSec: 30,
          timeMode: 'auto',
          manualTime: '',
          stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' }
        });
      });
    });
  } else if (Array.isArray(ev.songIds) && ev.songIds.length) {
    ev.songIds.forEach(sid => {
      const sObj = findSong(sid);
      if (!sObj) return;
      const rep = findRep(sObj);
      const durSec = parseConcertDurationToSec(rep?.duration || '') || 240;
      items.push({
        id: mkId('cp'),
        rowType: 'item',
        part: '第1部',
        orderLabel: '',
        title: String(sObj.title || ''),
        composer: String(sObj.composer || rep?.composer || ''),
        conductor: String(ev.conductor || ''),
        accompanist: String(ev.accompanist || ''),
        durationSec: durSec,
        changeoverSec: 30,
        timeMode: 'auto',
        manualTime: '',
        stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' }
      });
    });
  }

  if (Array.isArray(ev.manualSongs) && ev.manualSongs.length) {
    ev.manualSongs.forEach(ms => {
      const title = typeof ms === 'string' ? ms : String(ms?.title || '').trim();
      if (!title) return;
      items.push({
        id: mkId('cp'),
        rowType: 'item',
        part: '第1部',
        orderLabel: '',
        title,
        composer: typeof ms === 'object' ? String(ms.composer || '') : '',
        conductor: String(ev.conductor || ''),
        accompanist: String(ev.accompanist || ''),
        durationSec: 240,
        changeoverSec: 30,
        timeMode: 'auto',
        manualTime: '',
        stageSetup: { pianoLid: '半開', pianoStand: true, pageTurnChair: false, riser: 'ひな壇3段', soloStand: '', mic: '', memo: '' }
      });
    });
  }

  if (items.length) {
    items.push({
      id: mkId('cp'), rowType: 'ending', part: '全体', orderLabel: '終演', title: '終演・お見送り',
      composer: '', conductor: '', accompanist: '', durationSec: 0, changeoverSec: 0,
      timeMode: 'auto', manualTime: '',
      stageSetup: { pianoLid: '', pianoStand: false, pageTurnChair: false, riser: '', soloStand: '', mic: '', memo: '' }
    });
  }
  return items;
}

function buildDefaultConcertRolesTemplate() {
  const mkId = p => (typeof genId === 'function' ? genId(p) : `${p}_${Math.random().toString(36).slice(2, 8)}`);
  return [
    {
      id: mkId('cr'), name: '受付', gatherTime: '12:50', gatherPlace: 'ホワイエ', gatherNote: '開場前準備〜（以降は担当時間帯ごとに集合）',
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
      id: mkId('cr'), name: 'ドアマン', gatherTime: '12:50', gatherPlace: 'ホワイエ', gatherNote: '開場前準備〜（各扉配置）',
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
      id: mkId('cr'), name: '舞台転換', gatherTime: '各部5分前', gatherPlace: '下手袖', gatherNote: 'ピアノ蓋・譜面台・椅子・マイク',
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
      id: mkId('cr'), name: 'ひな壇・バミリ', gatherTime: '09:05', gatherPlace: '舞台中央', gatherNote: '軍手を持参して集合',
      teacher: '',
      prepTasks: '□2人組を決めておく\n□反響板・ホールスタッフの指示後にひな壇3段を設営\n□立ち位置のバミリ貼り（色分け確認）',
      showTasks: '【持ち物】軍手・バミリテープ・はさみ\n・安全第一で声をかけ合いながら作業する',
      cleanupTasks: '□終演・客席退場後にバミリを剥がす\n□スタッフ指示に従ってひな壇を片付ける',
      shifts: [{ id: mkId('cs'), label: '担当者', members: [] }]
    },
    {
      id: mkId('cr'), name: 'アナウンス・影アナ', gatherTime: '担当5分前', gatherPlace: '下手袖', gatherNote: '開演前・曲間・休憩・終演',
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
      id: mkId('cr'), name: '鍵・楽屋・タイムキーパー', gatherTime: '09:05', gatherPlace: '下手袖', gatherNote: '楽屋掲示・鍵管理・GP計時',
      teacher: '',
      prepTasks: '□各楽屋・リハ室に案内掲示を貼る\n□GP・リハの計時（ストップウォッチ準備）',
      showTasks: '【持ち物】ストップウォッチ・楽屋掲示・養生テープ\n・演奏中の楽屋鍵を下手で管理',
      cleanupTasks: '□楽屋掲示を剥がす\n□全楽屋の原状復帰・忘れ物確認後に施錠し鍵を返却',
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
    { id: mkId('ck'), category: 'staff', name: '受付セット（筆記具・付箋・回収箱）', qty: '1', owner: '', place: '受付・ホワイエ', note: '', checkOut: false, checkBack: false },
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
  const list = Array.isArray(db?.members) ? db.members : [];
  return list
    .filter(m => m && m.is_approved !== false && m.member_status !== 'retired' && m.member_status !== 'withdrawn')
    .map(m => ({
      name: String(m.name || '').trim(),
      part: String(m.part || '').trim(),
      gen: m.generation ? `${m.generation}期` : ''
    }))
    .filter(m => m.name)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

// ----------------------------------------------------------------------------
// 4. タブUI描画：プログラム進行表 / 係分担表 / 積込リスト / 印刷・PDF
// ----------------------------------------------------------------------------
function renderConcertProgramTabHTML(draft, ev) {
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
            <label class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-extrabold cursor-pointer shadow-sm">
              <span>📤 画像・PDFをアップロード</span>
              <input type="file" id="cs-smap-upload" accept="image/*,application/pdf" multiple class="hidden">
            </label>
            <button type="button" id="cs-smap-add-url"
              class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">
              🔗 URLリンクで追加
            </button>
          </div>
          ${stageMaps.length ? `
            <div class="space-y-2">
              ${stageMaps.map((sm, smIdx) => {
                const imgUrl = resolveConcertStageMapImageUrl(sm);
                return `
                  <div data-sm-id="${esc(sm.id)}" class="cs-smap-card p-2.5 rounded-xl bg-white border border-amber-200 flex items-start gap-2.5 flex-wrap sm:flex-nowrap">
                    <div class="shrink-0">
                      ${imgUrl ? `
                        <a href="${esc(sm.url || imgUrl)}" target="_blank" rel="noopener noreferrer" title="別タブで拡大表示"
                          style="width:6rem;height:5rem;" class="block rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
                          <img src="${esc(imgUrl)}" alt="${esc(sm.title || '舞台図')}" class="w-full h-full" style="object-fit:contain;">
                        </a>
                      ` : `
                        <a href="${esc(sm.url || '#')}" target="_blank" rel="noopener noreferrer"
                          style="width:6rem;height:5rem;" class="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-[10px] font-extrabold text-center p-1 hover:bg-slate-100">
                          <span class="text-base">📄</span>
                          <span>開く ↗</span>
                        </a>
                      `}
                    </div>
                    <div class="flex-1 min-w-[180px] space-y-1.5">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <input type="text" value="${esc(sm.part)}" placeholder="対象（例: 第1部 / 全体）" style="width:6.5rem;"
                          class="cs-sm-part px-2 py-1 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] font-extrabold text-slate-800">
                        <input type="text" value="${esc(sm.title)}" placeholder="舞台図タイトル（例: 第1部 ひな壇立ち位置図）"
                          class="cs-sm-title flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-extrabold text-slate-900">
                        <div class="flex items-center gap-1 shrink-0">
                          <button type="button" data-sm-mv="${smIdx}" data-sm-dir="-1" ${smIdx === 0 ? 'disabled' : ''}
                            class="cs-sm-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${smIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                          <button type="button" data-sm-mv="${smIdx}" data-sm-dir="1" ${smIdx === stageMaps.length - 1 ? 'disabled' : ''}
                            class="cs-sm-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${smIdx === stageMaps.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                          <button type="button" data-sm-rm="${smIdx}"
                            class="cs-sm-rm px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold">削除</button>
                        </div>
                      </div>
                      <input type="text" value="${esc(sm.note)}" placeholder="メモ（例: バミリ赤＝ソプラノ、青＝アルト、指揮台は中央前など）"
                        class="cs-sm-note w-full px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      ${sm.url ? `
                        <div class="flex items-center gap-2 text-[10px]">
                          <a href="${esc(sm.url)}" target="_blank" rel="noopener noreferrer" style="max-width:260px;" class="text-indigo-700 font-extrabold hover:underline truncate">🔗 ${esc(sm.name || sm.url)} ↗</a>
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
              class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10px] font-extrabold">
              📋 定演テンプレ読込
            </button>
            ${rows.length ? `
              <button type="button" id="cs-prog-sync-timeline"
                class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
                🔄 進行表へ各部時刻を反映
              </button>
            ` : ''}
          </div>
        </div>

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
                    class="cs-cp-rm px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-[11px] font-extrabold">削除</button>
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input type="text" value="${esc(r.part)}" placeholder="部（例: 第1部）"
                  class="cs-cp-part px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                <select class="cs-cp-type px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                  <option value="item" ${r.rowType === 'item' ? 'selected' : ''}>🎵 曲・演目</option>
                  <option value="action" ${r.rowType === 'action' ? 'selected' : ''}>🎯 細かい進行</option>
                  <option value="break" ${r.rowType === 'break' ? 'selected' : ''}>☕ 休憩</option>
                  <option value="ending" ${r.rowType === 'ending' ? 'selected' : ''}>🎬 終演</option>
                </select>
                <select class="cs-cp-tmode px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                  <option value="auto" ${r.timeMode !== 'manual' ? 'selected' : ''}>⏱️ 自動計算</option>
                  <option value="manual" ${r.timeMode === 'manual' ? 'selected' : ''}>📌 時刻手動固定</option>
                </select>
                <input type="time" value="${esc(r.manualTime || r.startHm)}" ${r.timeMode === 'manual' ? '' : 'disabled'}
                  class="cs-cp-mtime px-2 py-1 rounded-xl border text-[11px] font-bold ${r.timeMode === 'manual' ? 'bg-amber-50 border-amber-300 text-slate-900' : 'bg-slate-100 border-slate-200 text-slate-400'}">
              </div>

              ${isAction ? `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input type="text" value="${esc(r.title)}" placeholder="進行内容（例: 指揮者入場 / 部員退場 / 司会MC）"
                    class="cs-cp-title px-2.5 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs font-extrabold text-slate-900">
                  <input type="text" value="${esc(r.actor || '')}" placeholder="👤 誰が（例: 指揮者 / 伴奏者 / 部員全員 / 司会）"
                    class="cs-cp-actor px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-slate-800">
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-center">
                  <div class="flex items-center gap-1">
                    <span class="text-[10px] font-extrabold text-emerald-900 shrink-0">出発</span>
                    <input type="text" list="${posDatalistId}" value="${esc(r.moveFrom || '')}" placeholder="どこから（例: 下手袖）"
                      class="cs-cp-mfrom flex-1 min-w-0 px-2 py-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                  </div>
                  <div class="flex items-center gap-1">
                    <span class="text-[10px] font-extrabold text-emerald-900 shrink-0">→先/捌け</span>
                    <input type="text" list="${posDatalistId}" value="${esc(r.moveTo || '')}" placeholder="どこへ・捌け先（例: 上手袖へ捌ける）"
                      class="cs-cp-mto flex-1 min-w-0 px-2 py-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                  </div>
                  <div class="flex items-center gap-1">
                    <span class="text-[10px] font-bold text-slate-600 shrink-0">所要</span>
                    <input type="number" min="0" max="60" value="${durMin}" class="cs-cp-dmin w-14 px-1.5 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-right">
                    <span class="text-[10px] text-slate-500">分</span>
                    <input type="number" min="0" max="59" step="5" value="${durSec}" class="cs-cp-dsec w-14 px-1.5 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-right">
                    <span class="text-[10px] text-slate-500">秒</span>
                  </div>
                </div>
                <input type="text" value="${esc(r.cue || '')}" placeholder="🎬 きっかけ・合図・細部メモ（例: 影アナ終了後、拍手終わりで下手へ捌ける）"
                  class="cs-cp-cue w-full px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-[11px]">
              ` : `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input type="text" value="${esc(r.title)}" placeholder="${isBreak ? '休憩' : (isEnd ? '終演・お見送り' : '曲名・ステージ名')}"
                    class="cs-cp-title px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-900">
                  ${!isBreak && !isEnd ? `
                    <input type="text" value="${esc(r.composer)}" placeholder="作曲者・作詞者（任意）"
                      class="cs-cp-composer px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs">
                  ` : ''}
                </div>

                ${!isEnd ? `
                  <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 items-center">
                    <div class="flex items-center gap-1">
                      <span class="text-[10px] font-bold text-slate-600 shrink-0">${isBreak ? '休憩' : '演奏'}</span>
                      <input type="number" min="0" max="180" value="${durMin}" class="cs-cp-dmin w-14 px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                      <span class="text-[10px] text-slate-500">分</span>
                      <input type="number" min="0" max="59" step="5" value="${durSec}" class="cs-cp-dsec w-14 px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                      <span class="text-[10px] text-slate-500">秒</span>
                    </div>
                    ${!isBreak ? `
                      <div class="flex items-center gap-1">
                        <span class="text-[10px] font-bold text-slate-600 shrink-0">転換</span>
                        <input type="number" min="0" max="60" value="${chgMin}" class="cs-cp-cmin w-14 px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                        <span class="text-[10px] text-slate-500">分</span>
                        <input type="number" min="0" max="59" step="10" value="${chgSec}" class="cs-cp-csec w-14 px-1.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-bold text-right">
                        <span class="text-[10px] text-slate-500">秒</span>
                      </div>
                      <input type="text" value="${esc(r.conductor)}" placeholder="指揮（任意）"
                        class="cs-cp-cond px-2 py-1 rounded-xl bg-white border border-slate-200 text-[11px]">
                      <input type="text" value="${esc(r.accompanist)}" placeholder="伴奏（任意）"
                        class="cs-cp-acc px-2 py-1 rounded-xl bg-white border border-slate-200 text-[11px]">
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
                        <div>
                          <label class="block text-[9px] font-bold text-slate-500">ピアノ・蓋</label>
                          <select class="cs-cp-plid w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
                            ${CONCERT_PIANO_LID_OPTIONS.map(o => `<option value="${esc(o)}" ${(r.stageSetup?.pianoLid || '') === o ? 'selected' : ''}>${esc(o || '指定なし')}</option>`).join('')}
                          </select>
                        </div>
                        <div>
                          <label class="block text-[9px] font-bold text-slate-500">ひな壇</label>
                          <select class="cs-cp-riser w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
                            ${CONCERT_RISER_OPTIONS.map(o => `<option value="${esc(o)}" ${(r.stageSetup?.riser || '') === o ? 'selected' : ''}>${esc(o || '指定なし')}</option>`).join('')}
                          </select>
                        </div>
                        <div>
                          <label class="block text-[9px] font-bold text-slate-500">ソリスト/指揮譜面台</label>
                          <input type="text" value="${esc(r.stageSetup?.soloStand || '')}" placeholder="例: ○ / 2本"
                            class="cs-cp-sstand w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                        </div>
                        <div>
                          <label class="block text-[9px] font-bold text-slate-500">マイク</label>
                          <input type="text" value="${esc(r.stageSetup?.mic || '')}" placeholder="例: MC用1本"
                            class="cs-cp-mic w-full px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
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
  const memberDatalistId = 'cs-member-datalist';

  return `
    <div class="space-y-3">
      <datalist id="${memberDatalistId}">
        ${members.map(m => `<option value="${esc(m.name)}">${esc(m.gen ? `${m.gen} ` : '')}${esc(m.part)}</option>`).join('')}
      </datalist>

      <div class="flex items-center justify-between gap-2 flex-wrap">
        <p class="text-xs font-extrabold text-slate-900">👥 係分担表（${roles.length}係）</p>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" id="cs-roles-load-tpl"
            class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
            📋 定期演奏会 標準係テンプレ読込
          </button>
          <button type="button" id="cs-roles-add-btn"
            class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm">
            ＋ 係を追加
          </button>
        </div>
      </div>

      ${roles.length ? `
        <!-- 集合時刻・場所一覧サマリー -->
        <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <p class="text-[11px] font-extrabold text-slate-800">⏰ 当日の係別集合時刻・場所一覧（自動集計）</p>
          <div class="overflow-x-auto">
            <table class="w-full text-[11px]" style="border-collapse:collapse;">
              <thead>
                <tr class="bg-navy-900 text-white text-left">
                  <th class="px-2 py-1 font-extrabold">係</th>
                  <th class="px-2 py-1 font-extrabold">集合時刻</th>
                  <th class="px-2 py-1 font-extrabold">集合場所</th>
                  <th class="px-2 py-1 font-extrabold">備考</th>
                </tr>
              </thead>
              <tbody>
                ${roles.map(r => `
                  <tr class="border-b border-slate-200 bg-white">
                    <td class="px-2 py-1 font-extrabold text-slate-900">${esc(r.name || '（未設定）')}</td>
                    <td class="px-2 py-1 font-bold text-indigo-800">${esc(r.gatherTime || '全体集合')}</td>
                    <td class="px-2 py-1 text-slate-700">${esc(r.gatherPlace || '—')}</td>
                    <td class="px-2 py-1 text-slate-500">${esc(r.gatherNote || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 係カード -->
        <div class="space-y-2.5">
          ${roles.map((r, rIdx) => `
            <div data-cr-id="${esc(r.id)}" class="cs-role-card p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-1.5 flex-1 min-w-[180px]">
                  <input type="text" value="${esc(r.name)}" placeholder="係名（例: 受付 / 舞台転換）"
                    class="cs-cr-name flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs font-extrabold text-slate-900">
                  <input type="text" value="${esc(r.teacher)}" placeholder="担当教員（任意）" style="width:8.5rem;"
                    class="cs-cr-teacher px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                </div>
                <div class="flex items-center gap-1">
                  <button type="button" data-cr-mv="${rIdx}" data-cr-dir="-1" ${rIdx === 0 ? 'disabled' : ''}
                    class="cs-cr-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${rIdx === 0 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▲</button>
                  <button type="button" data-cr-mv="${rIdx}" data-cr-dir="1" ${rIdx === roles.length - 1 ? 'disabled' : ''}
                    class="cs-cr-mv w-6 h-6 rounded-lg border text-[10px] font-extrabold ${rIdx === roles.length - 1 ? 'bg-slate-50 border-slate-100 text-slate-300' : 'bg-white border-slate-200 text-slate-700'}">▼</button>
                  <button type="button" data-cr-rm="${rIdx}"
                    class="cs-cr-rm px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold">削除</button>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <input type="text" value="${esc(r.gatherTime)}" placeholder="⏰ 集合時刻（例: 12:50 / 各部5分前）"
                  class="cs-cr-gtime px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold">
                <input type="text" value="${esc(r.gatherPlace)}" placeholder="📍 集合場所（例: ホワイエ）"
                  class="cs-cr-gplace px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                <input type="text" value="${esc(r.gatherNote)}" placeholder="集合備考（任意）"
                  class="cs-cr-gnote px-2 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <div>
                  <label class="block text-[9px] font-extrabold text-slate-600 mb-0.5">事前・当日準備業務</label>
                  <textarea rows="3" class="cs-cr-prep w-full px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]" placeholder="□準備事項...">${esc(r.prepTasks)}</textarea>
                </div>
                <div>
                  <label class="block text-[9px] font-extrabold text-slate-600 mb-0.5">本番中・持ち物・備考</label>
                  <textarea rows="3" class="cs-cr-show w-full px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]" placeholder="・当日の動き・持ち物...">${esc(r.showTasks)}</textarea>
                </div>
                <div>
                  <label class="block text-[9px] font-extrabold text-slate-600 mb-0.5">片付け業務</label>
                  <textarea rows="3" class="cs-cr-clean w-full px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]" placeholder="□終演後の片付け...">${esc(r.cleanupTasks)}</textarea>
                </div>
              </div>

              <!-- シフト・担当者割当 -->
              <div class="p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[10px] font-extrabold text-indigo-950">👤 担当者・シフト割当</span>
                  <button type="button" data-cr-add-shift="${rIdx}"
                    class="cs-cr-add-shift px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold">
                    ＋ シフト行を追加
                  </button>
                </div>
                ${(r.shifts.length ? r.shifts : [{ id: `cs_tmp_${rIdx}`, label: '担当者', members: [] }]).map((sh, sIdx) => `
                  <div data-cs-id="${esc(sh.id)}" class="cs-shift-row flex items-center gap-1.5 flex-wrap">
                    <input type="text" value="${esc(sh.label)}" placeholder="時間帯/担当（例: 第1部）" style="width:9.5rem;"
                      class="cs-sh-label px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
                    <input type="text" list="${memberDatalistId}" value="${esc((sh.members || []).join('、'))}"
                      placeholder="氏名（読点「、」区切りで複数人入力可）"
                      class="cs-sh-members flex-1 min-w-[160px] px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px]">
                    ${r.shifts.length > 1 ? `
                      <button type="button" data-cr-rm-shift-r="${rIdx}" data-cr-rm-shift-s="${sIdx}"
                        class="cs-cr-rm-shift px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold">×</button>
                    ` : ''}
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
          <p class="text-xs font-extrabold text-slate-700">係分担表はまだ空です</p>
          <p class="text-[11px] text-slate-500">「📋 定期演奏会 標準係テンプレ読込」から受付・ドアマン・舞台転換・ひな壇・アナウンス・鍵係を一括作成できます。</p>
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
                ${catItems.map(({ it, idx }) => `
                  <div data-ck-id="${esc(it.id)}" class="cs-pack-row p-2 rounded-xl bg-white border border-slate-200 space-y-1.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <input type="text" value="${esc(it.name)}" placeholder="項目名（例: 譜面台）"
                        class="cs-ck-name flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-extrabold">
                      <input type="text" value="${esc(it.qty)}" placeholder="個数" style="width:3.75rem;"
                        class="cs-ck-qty px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-bold text-center">
                      <input type="text" value="${esc(it.owner)}" placeholder="責任者" style="width:6.5rem;"
                        class="cs-ck-owner px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      <input type="text" value="${esc(it.place)}" placeholder="置き場（例: 下手袖）" style="width:7.5rem;"
                        class="cs-ck-place px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
                      <div class="flex items-center gap-2 shrink-0">
                        <label class="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-emerald-800 cursor-pointer">
                          <input type="checkbox" class="cs-ck-out accent-indigo-600" ${it.checkOut ? 'checked' : ''}>行
                        </label>
                        <label class="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-sky-800 cursor-pointer">
                          <input type="checkbox" class="cs-ck-back accent-indigo-600" ${it.checkBack ? 'checked' : ''}>帰
                        </label>
                        <button type="button" data-ck-rm="${idx}"
                          class="cs-ck-rm px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-extrabold">×</button>
                      </div>
                    </div>
                    <input type="text" value="${esc(it.note)}" placeholder="備考（積み込み順・注意点など・任意）"
                      class="cs-ck-note w-full px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[10px]">
                  </div>
                `).join('')}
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
      if (q('.cs-cr-name')) r.name = q('.cs-cr-name').value.trim();
      if (q('.cs-cr-teacher')) r.teacher = q('.cs-cr-teacher').value.trim();
      if (q('.cs-cr-gtime')) r.gatherTime = q('.cs-cr-gtime').value.trim();
      if (q('.cs-cr-gplace')) r.gatherPlace = q('.cs-cr-gplace').value.trim();
      if (q('.cs-cr-gnote')) r.gatherNote = q('.cs-cr-gnote').value.trim();
      if (q('.cs-cr-prep')) r.prepTasks = q('.cs-cr-prep').value.trim();
      if (q('.cs-cr-show')) r.showTasks = q('.cs-cr-show').value.trim();
      if (q('.cs-cr-clean')) r.cleanupTasks = q('.cs-cr-clean').value.trim();
      const shRows = cardEl.querySelectorAll('.cs-shift-row');
      if (shRows.length) {
        r.shifts = Array.from(shRows).map((shEl, sIdx) => ({
          id: shEl.dataset.csId || `cs_${sIdx + 1}`,
          label: (shEl.querySelector('.cs-sh-label')?.value || '').trim() || `担当${sIdx + 1}`,
          members: String(shEl.querySelector('.cs-sh-members')?.value || '')
            .split(/[、,・\n]+/)
            .map(s => s.trim())
            .filter(Boolean)
        }));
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
  root.querySelector('#cs-smap-upload')?.addEventListener('change', async e => {
    syncConcertTabsToDraft(root, draft);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    if (typeof uploadEventScheduleFile !== 'function') {
      showToast('アップロード機能が利用できません', 'error');
      return;
    }
    showToast(`📤 舞台図（${files.length}件）をアップロード中…`, 'info');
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
          storage: String(meta?.storage || '')
        });
      }
      onRerender();
      showToast(`📐 舞台図（${files.length}件）を追加しました（下の保存ボタンで確定してください）`, 'success');
    } catch (err) {
      showToast(`舞台図アップロードエラー: ${err?.message || err}`, 'error');
    }
  });

  root.querySelector('#cs-smap-add-url')?.addEventListener('click', withSync(() => {
    const rawUrl = prompt('舞台図のURL（Googleドライブ・画像・Canva等）を貼り付けてください：', '');
    if (rawUrl === null) return;
    const clean = typeof safeHttpUrl === 'function' ? safeHttpUrl(rawUrl) : (String(rawUrl || '').trim());
    if (!clean) { showToast('有効な http(s) URL を入力してください', 'warn'); return; }
    const title = prompt('舞台図のタイトル（例：第1部 ひな壇立ち位置図）', '舞台図') ?? '舞台図';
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
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.smRm);
      if (idx >= 0 && idx < draft.stageMaps.length) {
        if (!confirm('この舞台図を削除しますか？')) return;
        draft.stageMaps.splice(idx, 1);
        onRerender();
      }
    }));
  });

  // --- プログラム進行表 ---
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

  root.querySelector('#cs-prog-import-songs')?.addEventListener('click', withSync(() => {
    const imported = extractEventSongsForProgram(ev);
    if (!imported.length) {
      showToast('本番に登録されている曲がありません（先に本番編集で曲を追加するか、定演テンプレをご利用ください）', 'warn');
      return;
    }
    if (draft.program.items.length && !confirm(`本番登録曲（${imported.filter(x => x.rowType === 'item').length}曲）を取り込みますか？現在のプログラム行は置き換わります。`)) return;
    draft.program.items = imported;
    onRerender();
    showToast('🎵 本番登録曲をプログラムへ取り込みました', 'success');
  }));

  root.querySelector('#cs-prog-load-tpl')?.addEventListener('click', withSync(() => {
    if (draft.program.items.length && !confirm('定期演奏会の標準プログラム構成で置き換えますか？')) return;
    const tpl = buildDefaultConcertProgramTemplate(null);
    draft.program.startTime = draft.program.startTime || tpl.startTime;
    draft.program.items = tpl.items;
    onRerender();
    showToast('📋 定期演奏会プログラムのたたき台を読み込みました', 'success');
  }));

  root.querySelector('#cs-prog-sync-timeline')?.addEventListener('click', withSync(() => {
    const generated = buildConcertTimelineRowsFromProgram(draft.program, venueName);
    if (!generated.length) return;
    if (!confirm(`プログラムの各部・休憩・ベル・終演（${generated.length}行）を「進行表」タブへ追加しますか？`)) return;
    draft.timeline = [...(draft.timeline || []), ...generated];
    draft.timeline.sort((a, b) => (parseConcertHmToSec(a.time) ?? 999999) - (parseConcertHmToSec(b.time) ?? 999999));
    if (typeof onSwitchTab === 'function') onSwitchTab('timeline');
    else onRerender();
    showToast('🔄 プログラムの時刻を進行表へ反映しました', 'success');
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
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.cpPropAll);
      if (!confirm('この曲より後ろの全曲（他の部を含む）の舞台設定を上書きしますか？')) return;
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
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.cpRm);
      if (idx >= 0 && idx < draft.program.items.length) {
        draft.program.items.splice(idx, 1);
        onRerender();
      }
    }));
  });

  // --- 係分担表 ---
  root.querySelector('#cs-roles-load-tpl')?.addEventListener('click', withSync(() => {
    if (draft.roles.length && !confirm('定期演奏会の標準係テンプレート（6係）を追加・読込しますか？（OKで置き換え）')) return;
    draft.roles = buildDefaultConcertRolesTemplate();
    onRerender();
    showToast('📋 定期演奏会の標準係分担表を読み込みました', 'success');
  }));

  root.querySelector('#cs-roles-add-btn')?.addEventListener('click', withSync(() => {
    draft.roles.push({
      id: mkId('cr'), name: '', gatherTime: '', gatherPlace: '', gatherNote: '', teacher: '',
      prepTasks: '', showTasks: '', cleanupTasks: '',
      shifts: [{ id: mkId('cs'), label: '担当者', members: [] }]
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
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.crRm);
      if (idx >= 0 && idx < draft.roles.length) {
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

  // --- 積込リスト ---
  root.querySelector('#cs-pack-load-tpl')?.addEventListener('click', withSync(() => {
    if (draft.packing.length && !confirm('定期演奏会の標準積込リスト（11点）で置き換えますか？')) return;
    draft.packing = buildDefaultConcertPackingTemplate();
    onRerender();
    showToast('📋 定期演奏会の標準積込リストを読み込みました', 'success');
  }));

  root.querySelector('#cs-pack-add-btn')?.addEventListener('click', withSync(() => {
    draft.packing.push({ id: mkId('ck'), category: 'instruments', name: '', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false });
    onRerender();
  }));

  root.querySelectorAll('.cs-ck-add-cat').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const cat = btn.dataset.ckAddCat || 'instruments';
      draft.packing.push({ id: mkId('ck'), category: cat, name: '', qty: '1', owner: '', place: '', note: '', checkOut: false, checkBack: false });
      onRerender();
    }));
  });

  root.querySelectorAll('.cs-ck-rm').forEach(btn => {
    btn.addEventListener('click', withSync(() => {
      const idx = Number(btn.dataset.ckRm);
      if (idx >= 0 && idx < draft.packing.length) {
        draft.packing.splice(idx, 1);
        onRerender();
      }
    }));
  });
}

// ----------------------------------------------------------------------------
// 6. A4印刷・PDF出力（4種シート選択＋掲示用大きめ文字対応）
// ----------------------------------------------------------------------------
function buildConcertPrintStyles(posterMode = false) {
  const baseFont = posterMode ? '13.5px' : '10.5px';
  const cellPad = posterMode ? '6px 8px' : '4px 6px';
  return `
    <style>
      .cs-sheet { font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif; color: #1e293b; font-size: ${baseFont}; line-height: 1.45; }
      .cs-sheet + .cs-sheet { page-break-before: always; margin-top: 14mm; }
      .cs-head { border-bottom: 2.5px solid #1B2A4A; padding-bottom: 6px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
      .cs-head-title { font-size: ${posterMode ? '20px' : '15px'}; font-weight: 800; color: #1B2A4A; margin: 0; }
      .cs-head-meta { font-size: ${posterMode ? '12px' : '10px'}; font-weight: 700; color: #475569; text-align: right; }
      .cs-tbl { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
      .cs-tbl th { background: #1B2A4A; color: #ffffff; font-weight: 800; padding: ${cellPad}; border: 1px solid #cbd5e1; text-align: left; }
      .cs-tbl td { padding: ${cellPad}; border: 1px solid #cbd5e1; vertical-align: top; }
      .cs-row-stage td { background: #2E4270 !important; color: #ffffff !important; font-weight: 800; }
      .cs-row-bell td { background: #C9D5EA !important; color: #1B2A4A !important; font-weight: 800; }
      .cs-row-break td { background: #E9EEF6 !important; color: #1e293b !important; font-weight: 700; }
      .cs-row-action td { background: #F0FDFA !important; color: #134E4A !important; }
      .cs-row-gather td { background: #EEF2FF !important; color: #1e1b4b !important; font-weight: 800; }
      .cs-note-box { background: #F4F6FA; border: 1px solid #cbd5e1; padding: 8px 10px; border-radius: 4px; margin-top: 8px; white-space: pre-wrap; }
      .cs-sub-h { background: #2E4270; color: #ffffff; font-weight: 800; padding: 4px 8px; margin: 10px 0 4px; font-size: ${posterMode ? '14px' : '11.5px'}; }
      .cs-role-box { border: 1px solid #94a3b8; margin-bottom: 10px; page-break-inside: avoid; }
      .cs-role-hd { background: #1B2A4A; color: #ffffff; padding: 5px 8px; font-weight: 800; display: flex; justify-content: space-between; }
      .cs-center { text-align: center; }
      .cs-bold { font-weight: 800; }
    </style>
  `;
}

function buildConcertSheetPagesHTML(ev, ds, opts = {}) {
  const incTimeline = opts.timeline !== false;
  const incProgram = opts.program !== false;
  const incActions = opts.includeActions !== false;
  const incStageMaps = opts.stageMaps !== false;
  const incRoles = opts.roles !== false;
  const incPacking = opts.packing !== false;
  const posterMode = Boolean(opts.posterMode);

  const vObj = ev?.venueId && typeof getVenueById === 'function' ? getVenueById(ev.venueId) : null;
  const venueName = String(vObj?.name || ev?.venue || ds?.destinationPlace || '').trim();
  const dateLabel = typeof formatJPDate === 'function' ? formatJPDate(ev?.date || '') : String(ev?.date || '');
  const evTitle = String(ev?.name || '定期演奏会');
  const styleBlock = buildConcertPrintStyles(posterMode);
  const pages = [];

  // 1. 進行表
  if (incTimeline) {
    const tl = Array.isArray(ds?.timeline) ? ds.timeline : [];
    const rowCls = k => {
      if (k === 'stage') return 'cs-row-stage';
      if (k === 'bell') return 'cs-row-bell';
      if (k === 'break') return 'cs-row-break';
      if (k === 'gather') return 'cs-row-gather';
      return '';
    };
    pages.push(`
      ${styleBlock}
      <div class="ap-a4-page cs-sheet" style="padding:12mm 11mm;background:#fff;box-sizing:border-box;">
        <div class="cs-head">
          <h1 class="cs-head-title">進行表　${esc(evTitle)}</h1>
          <div class="cs-head-meta">${esc(dateLabel)}${venueName ? ` ／ ${esc(venueName)}` : ''}</div>
        </div>
        <table class="cs-tbl">
          <thead>
            <tr>
              <th style="width:15%;">時間</th>
              <th style="width:40%;">進行・内容</th>
              <th style="width:20%;">場所</th>
              <th style="width:25%;">担当者・備考</th>
            </tr>
          </thead>
          <tbody>
            ${tl.length ? tl.map(r => {
              const brs = Array.isArray(r.branches) ? r.branches : [];
              if (brs.length) {
                return brs.map((br, bIdx) => `
                  <tr>
                    ${bIdx === 0 ? `<td class="cs-center cs-bold" rowspan="${brs.length}">${esc(r.time || '')}${r.endTime ? `〜${esc(r.endTime)}` : ''}<div style="font-size:9px;color:#64748b;">同時並行</div></td>` : ''}
                    <td class="cs-bold">【${esc(br.groupLabel)}】${esc(br.title)}</td>
                    <td>${esc(br.place || '')}</td>
                    <td>${esc(br.note || '')}</td>
                  </tr>
                `).join('');
              }
              const staffAndNote = [r.staff ? `${r.staff}` : '', r.note || ''].filter(Boolean).join(' ／ ');
              return `
                <tr class="${rowCls(r.kind)}">
                  <td class="cs-center cs-bold">${esc(r.time || '')}${r.endTime ? `〜${esc(r.endTime)}` : ''}</td>
                  <td class="cs-bold">${esc(r.title || '')}</td>
                  <td>${esc(r.place || '')}</td>
                  <td>${esc(staffAndNote)}</td>
                </tr>
              `;
            }).join('') : '<tr><td colspan="4" class="cs-center">（進行表が未入力です）</td></tr>'}
          </tbody>
        </table>
        ${(ds?.precautions || ds?.belongings || ds?.attire) ? `
          <div class="cs-note-box">
            ${ds.precautions ? `<strong>【諸注意】</strong>\n${esc(ds.precautions)}` : ''}
            ${ds.attire ? `${ds.precautions ? '\n\n' : ''}<strong>【服装】</strong> ${esc(ds.attire)}` : ''}
            ${ds.belongings ? `${(ds.precautions || ds.attire) ? '\n\n' : ''}<strong>【持ち物】</strong>\n${esc(ds.belongings)}` : ''}
          </div>
        ` : ''}
      </div>
    `);
  }

  // 2. プログラム進行表
  const progCalc = computeConcertProgramSchedule(ds?.program);
  if (incProgram && progCalc.rows.length) {
    pages.push(`
      ${styleBlock}
      <div class="ap-a4-page cs-sheet" style="padding:12mm 11mm;background:#fff;box-sizing:border-box;">
        <div class="cs-head">
          <h1 class="cs-head-title">プログラム進行表　${esc(evTitle)}</h1>
          <div class="cs-head-meta">${esc(dateLabel)} ／ 開演 ${esc(progCalc.startTime)} → 終演予定 ${esc(progCalc.endingHm)}</div>
        </div>
        ${progCalc.partSummaries.length ? `
          <table class="cs-tbl">
            <thead>
              <tr><th>部</th><th>開始〜終了予定</th><th>曲数</th><th>演奏時間合計</th></tr>
            </thead>
            <tbody>
              ${progCalc.partSummaries.map(ps => `
                <tr>
                  <td class="cs-bold">${esc(ps.part)}</td>
                  <td class="cs-bold">${esc(ps.startHm)} 〜 ${esc(ps.endHm)}</td>
                  <td class="cs-center">${ps.count}曲</td>
                  <td class="cs-center">${esc(fmtConcertDurationSec(ps.perfSec))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}
        <table class="cs-tbl">
          <thead>
            <tr>
              <th style="width:9%;">部</th>
              <th style="width:6%;">順</th>
              <th style="width:10%;">時刻</th>
              <th style="width:27%;">曲名・演目</th>
              <th style="width:14%;">指揮 / 伴奏</th>
              <th style="width:10%;">演奏/転換</th>
              <th style="width:24%;">舞台設営（蓋・ひな壇・譜面台・マイク）</th>
            </tr>
          </thead>
          <tbody>
            ${progCalc.rows.filter(r => incActions || r.rowType !== 'action').map(r => {
              if (r.rowType === 'action') {
                const routeTxt = (r.moveFrom || r.moveTo)
                  ? `${r.moveFrom || '—'} → ${r.moveTo || '—'}`
                  : '';
                const detailParts = [
                  routeTxt ? `【動線】${routeTxt}` : '',
                  r.cue ? `【きっかけ/メモ】${r.cue}` : ''
                ].filter(Boolean).join(' ／ ');
                return `
                  <tr class="cs-row-action">
                    <td class="cs-bold">${esc(r.part)}</td>
                    <td class="cs-center" style="font-size:9px;font-weight:800;">進行</td>
                    <td class="cs-center cs-bold">${esc(r.startHm)}</td>
                    <td><span class="cs-bold">▸ ${esc(r.title || '進行アクション')}</span></td>
                    <td>${esc(r.actor || '—')}</td>
                    <td class="cs-center">${esc(r.durationLabel || '—')}</td>
                    <td>${esc(detailParts || '—')}</td>
                  </tr>
                `;
              }
              const st = r.stageSetup || {};
              const setupParts = [
                st.riser ? st.riser : '',
                st.pianoLid ? (st.pianoLid === 'ピアノなし' ? 'ピアノなし' : `蓋:${st.pianoLid}`) : '',
                st.pianoStand ? 'Pf譜面台' : '',
                st.pageTurnChair ? '譜めくり椅子' : '',
                st.soloStand ? `譜面台:${st.soloStand}` : '',
                st.mic ? `マイク:${st.mic}` : '',
                st.memo || ''
              ].filter(Boolean).join(' / ');
              const chgHtml = r.changeoverMemo
                ? `<div style="margin-top:2px;font-weight:800;color:#92400e;">【転換指示】${esc(r.changeoverMemo)}</div>`
                : '';
              const cls = r.rowType === 'break' ? 'cs-row-break' : (r.rowType === 'ending' ? 'cs-row-stage' : '');
              const condAcc = [r.conductor ? `指:${r.conductor}` : '', r.accompanist ? `伴:${r.accompanist}` : ''].filter(Boolean).join(' / ');
              return `
                <tr class="${cls}">
                  <td class="cs-bold">${esc(r.part)}</td>
                  <td class="cs-center">${esc(r.computedOrder)}</td>
                  <td class="cs-center cs-bold">${esc(r.startHm)}</td>
                  <td><span class="cs-bold">${esc(r.title)}</span>${r.composer ? `<div style="font-size:9px;color:#475569;">${esc(r.composer)}</div>` : ''}</td>
                  <td>${esc(condAcc)}</td>
                  <td class="cs-center">${esc(r.durationLabel)}${r.changeoverLabel ? `<div style="font-size:9px;color:#64748b;">+${esc(r.changeoverLabel)}</div>` : ''}</td>
                  <td>${esc(setupParts)}${chgHtml}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `);
  }

  // 2.5 舞台図・立ち位置図
  const stageMaps = normalizeConcertStageMaps(ds?.stageMaps);
  if (incStageMaps && stageMaps.length) {
    stageMaps.forEach((sm, smIdx) => {
      const imgUrl = resolveConcertStageMapImageUrl(sm);
      pages.push(`
        ${styleBlock}
        <div class="ap-a4-page cs-sheet" style="padding:12mm 11mm;background:#fff;box-sizing:border-box;">
          <div class="cs-head">
            <h1 class="cs-head-title">舞台図・立ち位置図（${smIdx + 1}/${stageMaps.length}）　${esc(evTitle)}</h1>
            <div class="cs-head-meta">${esc(dateLabel)}${venueName ? ` ／ ${esc(venueName)}` : ''}</div>
          </div>
          <div class="cs-sub-h">${esc(sm.part || '全体')}　${esc(sm.title || `舞台図 ${smIdx + 1}`)}</div>
          ${imgUrl ? `
            <div style="text-align:center;margin:8px 0;border:1px solid #cbd5e1;padding:6px;background:#fff;">
              <img src="${esc(imgUrl)}" alt="${esc(sm.title || '舞台図')}" style="max-width:100%;max-height:205mm;object-fit:contain;display:inline-block;">
            </div>
          ` : `
            <div class="cs-note-box">
              <strong>【参照ファイル / URL】</strong><br>
              ${esc(sm.name || sm.title || '舞台図資料')}${sm.url ? `<br><span style="font-size:9.5px;color:#334155;word-break:break-all;">${esc(sm.url)}</span>` : ''}
            </div>
          `}
          ${sm.note ? `<div class="cs-note-box"><strong>【配置・動線メモ】</strong>\n${esc(sm.note)}</div>` : ''}
        </div>
      `);
    });
  }

  // 3. 係分担表
  const roles = normalizeConcertRoles(ds?.roles);
  if (incRoles && roles.length) {
    pages.push(`
      ${styleBlock}
      <div class="ap-a4-page cs-sheet" style="padding:12mm 11mm;background:#fff;box-sizing:border-box;">
        <div class="cs-head">
          <h1 class="cs-head-title">係分担表　${esc(evTitle)}</h1>
          <div class="cs-head-meta">${esc(dateLabel)}${venueName ? ` ／ ${esc(venueName)}` : ''}</div>
        </div>
        <div class="cs-sub-h">■ 当日の係別 集合時刻・場所一覧</div>
        <table class="cs-tbl">
          <thead>
            <tr><th style="width:20%;">係</th><th style="width:16%;">集合時刻</th><th style="width:24%;">集合場所</th><th style="width:40%;">備考</th></tr>
          </thead>
          <tbody>
            ${roles.map(r => `
              <tr>
                <td class="cs-bold">${esc(r.name)}</td>
                <td class="cs-bold cs-center">${esc(r.gatherTime || '全体集合')}</td>
                <td>${esc(r.gatherPlace || '')}</td>
                <td>${esc(r.gatherNote || '')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        ${roles.map(r => `
          <div class="cs-role-box">
            <div class="cs-role-hd">
              <span>${esc(r.name)}</span>
              <span>${r.teacher ? `担当：${esc(r.teacher)}` : ''}</span>
            </div>
            <table class="cs-tbl" style="margin-bottom:0;">
              <thead>
                <tr>
                  <th style="width:34%;background:#E9EEF6;color:#1e293b;">事前・当日準備業務</th>
                  <th style="width:33%;background:#E9EEF6;color:#1e293b;">本番中・持ち物・備考</th>
                  <th style="width:33%;background:#E9EEF6;color:#1e293b;">片付け業務</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="white-space:pre-wrap;">${esc(r.prepTasks || '—')}</td>
                  <td style="white-space:pre-wrap;">${esc(r.showTasks || '—')}</td>
                  <td style="white-space:pre-wrap;">${esc(r.cleanupTasks || '—')}</td>
                </tr>
                ${(r.shifts || []).map(sh => `
                  <tr>
                    <td class="cs-bold" style="background:#F4F6FA;">${esc(sh.label)}</td>
                    <td colspan="2">${esc((sh.members || []).join('、') || '（未割当）')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `).join('')}
      </div>
    `);
  }

  // 4. 積込・持ち物リスト
  const packing = normalizeConcertPacking(ds?.packing);
  if (incPacking && packing.length) {
    let rowNo = 0;
    pages.push(`
      ${styleBlock}
      <div class="ap-a4-page cs-sheet" style="padding:12mm 11mm;background:#fff;box-sizing:border-box;">
        <div class="cs-head">
          <h1 class="cs-head-title">積込・持ち物リスト　${esc(evTitle)}</h1>
          <div class="cs-head-meta">${esc(dateLabel)}${venueName ? ` ／ ${esc(venueName)}` : ''}</div>
        </div>
        ${CONCERT_PACKING_CATEGORIES.map(cat => {
          const list = packing.filter(p => p.category === cat.key);
          if (!list.length) return '';
          return `
            <div class="cs-sub-h">${esc(cat.label)}</div>
            <table class="cs-tbl">
              <thead>
                <tr>
                  <th style="width:6%;" class="cs-center">No.</th>
                  <th style="width:26%;">項目</th>
                  <th style="width:8%;" class="cs-center">個数</th>
                  <th style="width:14%;">責任者</th>
                  <th style="width:16%;">置き場</th>
                  <th style="width:20%;">備考</th>
                  <th style="width:5%;" class="cs-center">行</th>
                  <th style="width:5%;" class="cs-center">帰</th>
                </tr>
              </thead>
              <tbody>
                ${list.map(p => {
                  rowNo += 1;
                  return `
                    <tr>
                      <td class="cs-center">${rowNo}</td>
                      <td class="cs-bold">${esc(p.name)}</td>
                      <td class="cs-center">${esc(p.qty)}</td>
                      <td>${esc(p.owner)}</td>
                      <td>${esc(p.place)}</td>
                      <td>${esc(p.note)}</td>
                      <td class="cs-center">${p.checkOut ? '☑' : '□'}</td>
                      <td class="cs-center">${p.checkBack ? '☑' : '□'}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `;
        }).join('')}
      </div>
    `);
  }

  return pages;
}

function openConcertPrintModal(ev, dsOverride = null, modalOpts = {}) {
  const ds = dsOverride || (typeof normalizeEventDaySchedule === 'function' ? normalizeEventDaySchedule(ev) : (ev?.daySchedule || {}));
  const hasProg = Array.isArray(ds?.program?.items) && ds.program.items.length > 0;
  const actionCount = hasProg ? ds.program.items.filter(x => x.rowType === 'action').length : 0;
  const stageMaps = normalizeConcertStageMaps(ds?.stageMaps);
  const hasStageMaps = stageMaps.length > 0;
  const hasRoles = Array.isArray(ds?.roles) && ds.roles.length > 0;
  const hasPack = Array.isArray(ds?.packing) && ds.packing.length > 0;
  const onReturn = typeof modalOpts?.onReturn === 'function' ? modalOpts.onReturn : null;

  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-extrabold text-slate-900">🖨️ 進行表・運営資料 印刷／PDF出力</h2>
        ${onReturn
          ? '<button type="button" id="csp-return-btn" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold">← 編集へ戻る</button>'
          : '<button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold">×</button>'}
      </div>
      <p class="text-[11px] font-bold text-slate-600">出力するシートを選んで、A4印刷またはPDFファイル保存ができます。</p>

      <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <label class="flex items-center gap-2 text-xs font-extrabold text-slate-800 cursor-pointer">
          <input type="checkbox" id="csp-inc-tl" checked class="accent-indigo-600"> 📅 進行表（時間・進行・場所・担当者・諸注意）
        </label>
        <div class="space-y-1">
          <label class="flex items-center gap-2 text-xs font-extrabold ${hasProg ? 'text-slate-800' : 'text-slate-400'} cursor-pointer">
            <input type="checkbox" id="csp-inc-prog" ${hasProg ? 'checked' : ''} ${hasProg ? '' : 'disabled'} class="accent-indigo-600">
            🎼 プログラム進行表${hasProg ? `（${ds.program.items.length}行）` : '（未入力）'}
          </label>
          ${actionCount > 0 ? `
            <label style="margin-left:1.25rem;" class="flex items-center gap-2 text-[11px] font-bold text-emerald-900 cursor-pointer">
              <input type="checkbox" id="csp-inc-actions" checked class="accent-indigo-600">
              🎯 細かい進行（入退場・動線・捌け先：${actionCount}件）を含める
            </label>
          ` : ''}
        </div>
        <label class="flex items-center gap-2 text-xs font-extrabold ${hasStageMaps ? 'text-slate-800' : 'text-slate-400'} cursor-pointer">
          <input type="checkbox" id="csp-inc-smaps" ${hasStageMaps ? 'checked' : ''} ${hasStageMaps ? '' : 'disabled'} class="accent-indigo-600">
          📐 舞台図・立ち位置図${hasStageMaps ? `（${stageMaps.length}枚）` : '（未登録）'}
        </label>
        <label class="flex items-center gap-2 text-xs font-extrabold ${hasRoles ? 'text-slate-800' : 'text-slate-400'} cursor-pointer">
          <input type="checkbox" id="csp-inc-roles" ${hasRoles ? 'checked' : ''} ${hasRoles ? '' : 'disabled'} class="accent-indigo-600">
          👥 係分担表${hasRoles ? `（${ds.roles.length}係）` : '（未入力）'}
        </label>
        <label class="flex items-center gap-2 text-xs font-extrabold ${hasPack ? 'text-slate-800' : 'text-slate-400'} cursor-pointer">
          <input type="checkbox" id="csp-inc-pack" ${hasPack ? 'checked' : ''} ${hasPack ? '' : 'disabled'} class="accent-indigo-600">
          📦 積込・持ち物リスト${hasPack ? `（${ds.packing.length}点）` : '（未入力）'}
        </label>
      </div>

      <label class="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-extrabold text-amber-950 cursor-pointer">
        <input type="checkbox" id="csp-poster" class="accent-indigo-600">
        🔍 掲示用大きめ文字モード（舞台袖・廊下のA3拡大掲示向け）
      </label>

      <div class="flex items-center gap-2 flex-wrap pt-1">
        <button type="button" id="csp-print-btn"
          class="flex-1 py-2.5 px-3 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold shadow-sm">
          🖨️ A4印刷（ブラウザ印刷）
        </button>
        <button type="button" id="csp-pdf-btn"
          class="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
          📄 PDFファイルをダウンロード
        </button>
      </div>
    </div>
  `, root => {
    const getOpts = () => ({
      timeline: Boolean(root.querySelector('#csp-inc-tl')?.checked),
      program: Boolean(root.querySelector('#csp-inc-prog')?.checked),
      includeActions: root.querySelector('#csp-inc-actions') ? Boolean(root.querySelector('#csp-inc-actions').checked) : true,
      stageMaps: Boolean(root.querySelector('#csp-inc-smaps')?.checked),
      roles: Boolean(root.querySelector('#csp-inc-roles')?.checked),
      packing: Boolean(root.querySelector('#csp-inc-pack')?.checked),
      posterMode: Boolean(root.querySelector('#csp-poster')?.checked)
    });

    if (onReturn) {
      root.querySelector('#csp-return-btn')?.addEventListener('click', () => onReturn());
    }

    root.querySelector('#csp-print-btn')?.addEventListener('click', () => {
      const pages = buildConcertSheetPagesHTML(ev, ds, getOpts());
      if (!pages.length) { showToast('出力するシートを1つ以上選択してください', 'warn'); return; }
      const title = `${ev?.date || ''}_${ev?.name || '定期演奏会'}_進行表`;
      if (typeof printHtmlViaPrintRoot === 'function') {
        printHtmlViaPrintRoot(pages.join(''), title);
      } else {
        window.print();
      }
    });

    root.querySelector('#csp-pdf-btn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const pages = buildConcertSheetPagesHTML(ev, ds, getOpts());
      if (!pages.length) { showToast('出力するシートを1つ以上選択してください', 'warn'); return; }
      const fileName = `${ev?.date || 'concert'}_${String(ev?.name || '定期演奏会').replace(/[\\/:*?"<>|]/g, '_')}_進行表.pdf`;
      try {
        if (typeof window.exportA4PagesToPdf !== 'function' && typeof loadScriptOnce === 'function') {
          await loadScriptOnce('js/annual_plan.js');
        }
        if (typeof window.exportA4PagesToPdf === 'function') {
          await window.exportA4PagesToPdf(pages, fileName, btn);
        } else {
          showToast('PDF生成ライブラリを読み込めませんでした。「A4印刷」からPDF保存をご利用ください', 'warn');
        }
      } catch (err) {
        showToast(`PDF出力エラー：${err?.message || err}`, 'error');
      }
    });
  }, onReturn ? { lockClose: true } : {});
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
  window.computeConcertProgramSchedule = computeConcertProgramSchedule;
  window.buildConcertTimelineRowsFromProgram = buildConcertTimelineRowsFromProgram;
  window.renderConcertProgramTabHTML = renderConcertProgramTabHTML;
  window.renderConcertRolesTabHTML = renderConcertRolesTabHTML;
  window.renderConcertPackingTabHTML = renderConcertPackingTabHTML;
  window.syncConcertTabsToDraft = syncConcertTabsToDraft;
  window.bindConcertTabActions = bindConcertTabActions;
  window.buildConcertSheetPagesHTML = buildConcertSheetPagesHTML;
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
    computeConcertProgramSchedule,
    buildConcertTimelineRowsFromProgram
  });
}

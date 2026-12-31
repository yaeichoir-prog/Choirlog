/** ChoirLog Competition Records & Integrated Timeline Module */
// ============================================================================
// ChoirLog 機能モジュール：本番詳細「大会記録」統合ビュー（セクションA〜D）[v20.28]
// ============================================================================
// 配置先：js/event_records.js
// ・セクションA：同一 series_key 過去大会リンク ＋ 大会結果・他校結果メモ・総括・全体添付
// ・セクションB：演奏曲リスト（楽曲DB選択＋未登録曲名保持・区分バッジ・指揮/伴奏メモ）
// ・セクションC：審査員別点数・評価・講評スキャン添付・文字起こし・合計/平均集計
// ・セクションD：[大会記録]（直接メモ＋添付）と [つぶやき由来] の統合タイムライン＆フィルタ
// ============================================================================

const EVENT_RECORD_TAGS = [
  '会場・音響',
  'ピアノ・伴奏',
  '客席・反応',
  '進行・運営',
  '演奏・反省',
  '審査・結果',
  'その他'
];

const COMP_SONG_CATEGORIES = ['課題曲', '自由曲', '単曲', '1ステ', '2ステ', '3ステ', 'アンコール', 'その他'];

const COMP_NOTE_TYPE_META = {
  general: { label: '通常メモ', badge: '🗒️ メモ', cls: 'bg-indigo-600 text-white' },
  critique_pdf: { label: '講評カードPDF', badge: '📄 講評カードPDF', cls: 'bg-violet-600 text-white' },
  message_card_pdf: { label: '生徒メッセージPDF', badge: '💌 生徒メッセージPDF', cls: 'bg-pink-600 text-white' },
  song_reflection: { label: '曲別振り返り', badge: '🎼 曲別振り返り', cls: 'bg-emerald-700 text-white' }
};

function isKobunrenEvent(ev) {
  if (!ev) return false;
  const pk = (typeof db !== 'undefined' && db?.eventOperationPacks && ev.id) ? db.eventOperationPacks[ev.id] : null;
  if (pk && pk.pack_type === 'kobunren_chorus') return true;
  return /(高文連|県高等学校合唱祭|高等学校合唱祭|高総文祭|派遣選考)/.test(`${ev.name || ''} ${ev.seriesKey || ''}`);
}

function fmtCompactNum(val) {
  if (val === null || val === undefined || val === '') return '';
  const n = Number(val);
  if (!Number.isFinite(n)) return '';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

// ----------------------------------------------------------------------------
// 1. 権限・データ取得・集計ヘルパー
// ----------------------------------------------------------------------------

function canViewEventMemo(m) {
  if (!m || m.status === 'deleted') return false;
  if (typeof isMemoVisibleToCurrentUser === 'function') return isMemoVisibleToCurrentUser(m);
  if (m.scope === 'advisor_only') return isAdvisor();
  if (m.scope === 'personal') return Boolean(m.author_id && currentUser?.id && m.author_id === currentUser.id);
  return true;
}

function canViewVisibilityRow(row) {
  if (!row) return false;
  if (row.visibility === 'advisor_only') return isAdvisor();
  return true;
}

function isEventCompRecordLockedByAdvisor(eventId) {
  if (!eventId || isAdvisor()) return false;
  return Array.isArray(db.advisorLockedCompEventIds)
    && db.advisorLockedCompEventIds.some(id => String(id) === String(eventId));
}

function canEditCompRecord(rec = null, eventId = '') {
  if (!profile?.is_approved) return false;
  if (isAdvisor()) return true;
  if (rec && rec.visibility === 'advisor_only') return false;
  if (!rec && eventId && isEventCompRecordLockedByAdvisor(eventId)) return false;
  return typeof canManageAdminTasks === 'function' && canManageAdminTasks();
}

function canEditCompSongs() {
  if (!profile?.is_approved) return false;
  return isAdvisor() || (typeof canManageAdminTasks === 'function' && canManageAdminTasks());
}

function canEditCompJudges() {
  return Boolean(profile?.is_approved && isAdvisor());
}

function canEditCompNote(note) {
  if (!note || !profile?.is_approved) return false;
  if (isAdvisor()) return true;
  if (note.visibility === 'advisor_only') return false;
  return Boolean(note.author_id && currentUser?.id && note.author_id === currentUser.id);
}

function getCompRecordForEvent(eventId) {
  if (!eventId) return null;
  return (db.competitionRecords || []).find(r => r && String(r.event_id) === String(eventId) && canViewVisibilityRow(r)) || null;
}

function getCompSongsForEvent(eventId) {
  if (!eventId) return [];
  return (db.competitionSongs || [])
    .filter(s => s && String(s.event_id) === String(eventId))
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

/** 本番の登録曲（ステージ構成・演奏曲・手動曲目）と旧 competition_songs を統合して返す */
function getCombinedSongsForEvent(ev) {
  if (!ev || !ev.id) return [];
  const out = [];
  const seenKeys = new Set();
  const normKey = t => String(t || '').toLowerCase().replace(/[\s　「」『』()（）【】・\-_]/g, '').trim();
  const pushItem = (stageLabel, songId, title, composer, isArchived) => {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return;
    const cleanStage = String(stageLabel || '').trim();
    const k = `${cleanStage}::${songId ? `id:${songId}` : `t:${normKey(cleanTitle)}`}`;
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    out.push({
      stageLabel: cleanStage,
      songId: songId || '',
      title: cleanTitle,
      composer: String(composer || '').trim(),
      isArchived: Boolean(isArchived)
    });
  };

  if (typeof hasEventStages === 'function' && hasEventStages(ev) && typeof getEventStagesWithSongs === 'function') {
    getEventStagesWithSongs(ev).forEach(st => {
      (st.songs || []).forEach(s => pushItem(st.label, s.id, s.title, s.composer, s.active === false));
    });
  } else if (typeof getEventSongs === 'function') {
    getEventSongs(ev).forEach(s => pushItem('', s.id, s.title, s.composer, s.active === false));
  }

  if (Array.isArray(ev.manualSongs)) {
    ev.manualSongs.forEach(ms => {
      if (!ms || !String(ms.title || '').trim()) return;
      const nk = normKey(ms.title);
      const stLbl = String(ms.stage || '').trim();
      if (out.some(x => normKey(x.title) === nk && (!stLbl || x.stageLabel === stLbl))) return;
      pushItem(stLbl, '', ms.title, ms.composer || '', false);
    });
  }

  getCompSongsForEvent(ev.id).forEach(cs => {
    const title = cs.song_title_snapshot || '';
    const nk = normKey(title);
    if (!nk) return;
    if (out.some(x => (cs.song_id && x.songId === cs.song_id) || normKey(x.title) === nk)) return;
    pushItem(cs.category_label || '', cs.song_id || '', title, '', false);
  });

  return out;
}

function getCompJudgesForEvent(eventId) {
  if (!eventId) return [];
  return (db.competitionJudges || [])
    .filter(j => j && String(j.event_id) === String(eventId) && canViewVisibilityRow(j))
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

function getCompNotesForEvent(eventId) {
  if (!eventId) return [];
  return (db.competitionNotes || [])
    .filter(n => n && String(n.event_id) === String(eventId) && canViewVisibilityRow(n))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

function getCompAttachments(parentType, parentId) {
  if (!parentType || !parentId) return [];
  return (db.competitionAttachments || []).filter(
    a => a && a.parent_type === parentType && String(a.parent_id) === String(parentId)
  );
}

function getLinkedMemosForEvent(eventId) {
  if (!eventId) return [];
  const evKey = String(eventId);
  const linkedIds = new Set(
    (db.postEventLinks || [])
      .filter(l => l && String(l.event_id) === evKey)
      .map(l => String(l.memo_id))
  );
  return (db.memos || [])
    .filter(m => m && canViewEventMemo(m) && (linkedIds.has(String(m.id)) || String(m.event_id || '') === evKey))
    .sort((a, b) => String(b.created_at || b.practice_date || '').localeCompare(String(a.created_at || a.practice_date || '')));
}

/** 本番一覧カード用：閲覧権限のある記録件数（顧問のみは非顧問に一切カウントしない） */
function getEventVisibleRecordCount(eventId) {
  return getCompNotesForEvent(eventId).length + getLinkedMemosForEvent(eventId).length;
}

function getEventVisibleJudgeCount(eventId) {
  return getCompJudgesForEvent(eventId).length;
}

/**
 * 本番一覧描画用：全本番カードの可視記録数・審査員数を1パス走査で O(1) 参照可能にする索引
 */
function buildEventVisibleRecordCountsIndex() {
  const noteCounts = new Map();
  const judgeCounts = new Map();
  const memoIdSetsByEvent = new Map();
  const visibleMemoIds = new Set();

  const notes = db.competitionNotes || [];
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (!n || !n.event_id || !canViewVisibilityRow(n)) continue;
    const ek = String(n.event_id);
    noteCounts.set(ek, (noteCounts.get(ek) || 0) + 1);
  }

  const judges = db.competitionJudges || [];
  for (let i = 0; i < judges.length; i++) {
    const j = judges[i];
    if (!j || !j.event_id || !canViewVisibilityRow(j)) continue;
    const ek = String(j.event_id);
    judgeCounts.set(ek, (judgeCounts.get(ek) || 0) + 1);
  }

  const memos = db.memos || [];
  for (let i = 0; i < memos.length; i++) {
    const m = memos[i];
    if (!m || m.id == null || !canViewEventMemo(m)) continue;
    const mid = String(m.id);
    visibleMemoIds.add(mid);
    if (m.event_id) {
      const ek = String(m.event_id);
      let s = memoIdSetsByEvent.get(ek);
      if (!s) { s = new Set(); memoIdSetsByEvent.set(ek, s); }
      s.add(mid);
    }
  }

  const links = db.postEventLinks || [];
  for (let i = 0; i < links.length; i++) {
    const l = links[i];
    if (!l || !l.event_id || l.memo_id == null) continue;
    const mid = String(l.memo_id);
    if (!visibleMemoIds.has(mid)) continue;
    const ek = String(l.event_id);
    let s = memoIdSetsByEvent.get(ek);
    if (!s) { s = new Set(); memoIdSetsByEvent.set(ek, s); }
    s.add(mid);
  }

  return {
    getRecordCount(eventId) {
      const ek = String(eventId || '');
      return (noteCounts.get(ek) || 0) + (memoIdSetsByEvent.get(ek)?.size || 0);
    },
    getJudgeCount(eventId) {
      return judgeCounts.get(String(eventId || '')) || 0;
    }
  };
}

function normalizeEventSeriesKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[0-9０-９]{4}年度?/g, '')
    .replace(/第[0-9０-９一二三四五六七八九十]+回/g, '')
    .replace(/[0-9０-９]+/g, '')
    .replace(/[\s　・\-_（）()【】「」]/g, '')
    .trim();
}

/** 同一 series_key（未設定時は大会名正規化フォールバック）の過去・他回大会を新しい順に返す */
function getRelatedPastEvents(ev) {
  if (!ev || !ev.id) return [];
  const allEvents = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
  const explicitKey = String(ev.seriesKey || '').trim().toLowerCase();
  if (explicitKey) {
    return allEvents
      .filter(other => other && other.id !== ev.id && String(other.seriesKey || '').trim().toLowerCase() === explicitKey)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }
  const baseKey = normalizeEventSeriesKey(ev.name);
  if (baseKey.length < 2) return [];
  return allEvents
    .filter(other => {
      if (!other || other.id === ev.id) return false;
      const k = normalizeEventSeriesKey(other.name);
      if (!k || k.length < 2) return false;
      return k === baseKey || (baseKey.length >= 3 && (k.includes(baseKey) || baseKey.includes(k)));
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function formatScoreDisplay(score, maxScore) {
  if (score === null || score === undefined || score === '') return '';
  const s = Number(score);
  if (!Number.isFinite(s)) return '';
  const sStr = Number.isInteger(s) ? String(s) : s.toFixed(2).replace(/\.?0+$/, '');
  const m = Number(maxScore);
  if (maxScore !== null && maxScore !== undefined && maxScore !== '' && Number.isFinite(m) && m > 0) {
    const mStr = Number.isInteger(m) ? String(m) : m.toFixed(2).replace(/\.?0+$/, '');
    return `${sStr} / ${mStr}点`;
  }
  return `${sStr}点`;
}

function computeJudgeScoreSummary(judges) {
  const scored = (judges || []).filter(j => j && j.score !== null && j.score !== undefined && j.score !== '' && Number.isFinite(Number(j.score)));
  if (!scored.length) return null;
  const total = scored.reduce((sum, j) => sum + Number(j.score), 0);
  const avg = total / scored.length;
  const maxes = scored.filter(j => j.max_score !== null && j.max_score !== undefined && j.max_score !== '' && Number.isFinite(Number(j.max_score)) && Number(j.max_score) > 0);
  const totalMax = maxes.length === scored.length ? maxes.reduce((sum, j) => sum + Number(j.max_score), 0) : null;
  const fmt = n => Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
  return {
    count: scored.length,
    totalText: totalMax ? `${fmt(total)} / ${fmt(totalMax)}点` : `${fmt(total)}点`,
    avgText: `${fmt(avg)}点`
  };
}

function formatIsoShortDateTime(iso) {
  if (!iso) return '';
  const raw = String(iso).trim();
  const datePart = typeof formatShortDate === 'function' ? formatShortDate(raw) : raw.slice(0, 10);
  if (!/T\d{2}:\d{2}/.test(raw)) return datePart;
  try {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      if (typeof getJstNowParts === 'function') {
        const jp = getJstNowParts(dt.getTime());
        return `${datePart} ${String(jp.hour).padStart(2, '0')}:${String(jp.minute).padStart(2, '0')}`;
      }
      const jst = new Date(dt.getTime() + 9 * 3600000);
      return `${datePart} ${String(jst.getUTCHours()).padStart(2, '0')}:${String(jst.getUTCMinutes()).padStart(2, '0')}`;
    }
  } catch (_) {}
  return datePart;
}

function renderCompAttachmentsChipsHTML(atts) {
  if (!Array.isArray(atts) || !atts.length) return '';
  return `
    <div class="flex flex-wrap gap-1.5 pt-1">
      ${atts.map(att => {
        const isPdf = String(att.mime_type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(att.file_name || '');
        const sizeLabel = att.file_size && typeof formatBytesShort === 'function' ? ` (${formatBytesShort(att.file_size)})` : '';
        return `
          <button type="button" data-open-comp-att="${esc(att.id)}"
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold transition max-w-full">
            <span>${isPdf ? '📄' : '🖼️'}</span>
            <span class="truncate max-w-[180px]">${esc(att.file_name || '添付ファイル')}</span>
            ${sizeLabel ? `<span class="opacity-70 shrink-0">${esc(sizeLabel)}</span>` : ''}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

async function uploadCompAttachmentsBatch(eventId, parentType, parentId, files) {
  if (!Array.isArray(files) || !files.length) return { uploaded: [], warn: '' };
  const safeEv = String(eventId || 'ev').replace(/[^a-zA-Z0-9_-]/g, '_');
  const uploaded = [];
  let warn = '';
  for (const f of files) {
    try {
      const mime = typeof resolveAttachmentMime === 'function' ? resolveAttachmentMime(f) : (f.type || 'application/octet-stream');
      const ext = typeof resolveAttachmentExt === 'function' ? resolveAttachmentExt(f, mime) : 'bin';
      const path = `comp/${safeEv}/${parentType}/${parentId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const meta = await uploadPrivateAttachmentToStorage(path, f);
      const { data, error } = await sb
        .from('competition_attachments')
        .insert({
          event_id: eventId,
          parent_type: parentType,
          parent_id: parentId,
          storage_bucket: meta.storage_bucket,
          storage_path: meta.storage_path,
          file_name: meta.file_name,
          mime_type: meta.mime_type,
          file_size: meta.file_size,
          uploaded_by: currentUser?.id || null
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      if (data) uploaded.push(data);
    } catch (err) {
      warn = err?.message || '一部ファイルの添付に失敗しました';
    }
  }
  if (uploaded.length) {
    db.competitionAttachments = [...(db.competitionAttachments || []), ...uploaded];
  }
  return { uploaded, warn };
}

async function deleteCompAttachmentById(attId) {
  const att = (db.competitionAttachments || []).find(a => String(a.id) === String(attId));
  if (!att || !sb) return;
  const delRes = await sb.from('competition_attachments').delete().eq('id', att.id).select('id');
  assertAffectedRows(delRes, 1, '添付ファイルが見つからないか、削除の権限がありません');
  sb.storage.from(att.storage_bucket || COMP_ATTACHMENT_BUCKET).remove([att.storage_path]).catch(() => {});
  db.competitionAttachments = (db.competitionAttachments || []).filter(a => String(a.id) !== String(att.id));
}

async function deleteCompetitionItemAtomic(kind, itemId) {
  if (!sb || !kind || !itemId) throw new Error('削除対象が不正です');
  if (typeof markLocalWrite === 'function') markLocalWrite();
  const tableMap = {
    record: 'competition_records',
    judge: 'competition_judges',
    note: 'competition_notes'
  };
  const tableName = tableMap[kind];
  if (!tableName) throw new Error('未対応の記録種別です');

  const rpcRes = await sb.rpc('delete_competition_item_atomic', {
    p_kind: kind,
    p_id: itemId
  });
  if (!rpcRes.error && rpcRes.data) {
    if (rpcRes.data.ok === false) {
      throw new Error(rpcRes.data.error || '削除に失敗しました');
    }
    if (typeof cleanupStorageFilesPostCommit === 'function') {
      cleanupStorageFilesPostCommit(rpcRes.data.storageFiles);
    } else if (Array.isArray(rpcRes.data.storageFiles)) {
      rpcRes.data.storageFiles.forEach(f => {
        if (f?.path) sb.storage.from(f.bucket || COMP_ATTACHMENT_BUCKET).remove([f.path]).catch(() => {});
      });
    }
  } else if (rpcRes.error && !/delete_competition_item_atomic|PGRST202|42883|schema cache/i.test(String(rpcRes.error.message || rpcRes.error.code || ''))) {
    throw new Error(rpcRes.error.message);
  } else {
    const atts = getCompAttachments(kind, itemId);
    for (const a of atts) await deleteCompAttachmentById(a.id);
    const delRes = await sb.from(tableName).delete().eq('id', itemId).select('id');
    assertAffectedRows(delRes, 1, '削除対象が見つからないか、削除の権限がありません');
  }

  db.competitionAttachments = (db.competitionAttachments || []).filter(
    a => !(a && a.parent_type === kind && String(a.parent_id) === String(itemId))
  );
  if (kind === 'record') {
    db.competitionRecords = (db.competitionRecords || []).filter(x => String(x.id) !== String(itemId));
  } else if (kind === 'judge') {
    db.competitionJudges = (db.competitionJudges || []).filter(x => String(x.id) !== String(itemId));
  } else if (kind === 'note') {
    db.competitionNotes = (db.competitionNotes || []).filter(x => String(x.id) !== String(itemId));
  }
}

// ----------------------------------------------------------------------------
// 2. 本番詳細「大会記録」統合ビュー描画（セクションA〜D）
// ----------------------------------------------------------------------------

function renderEventRecordsSectionHTML(ev) {
  if (!ev || !ev.id) return '';
  const record = getCompRecordForEvent(ev.id);
  const recordAtts = record ? getCompAttachments('record', record.id) : [];
  const combinedSongs = getCombinedSongsForEvent(ev);
  const judges = getCompJudgesForEvent(ev.id);
  const judgeSummary = computeJudgeScoreSummary(judges);
  const notes = getCompNotesForEvent(ev.id);
  const linkedMemos = getLinkedMemosForEvent(ev.id);
  const relatedPast = getRelatedPastEvents(ev);

  // セクションD 統合タイムライン構築
  const timelineRaw = [
    ...notes.map(n => ({
      source: 'note',
      id: n.id,
      sortKey: String(n.created_at || ''),
      hasAtt: getCompAttachments('note', n.id).length > 0,
      isAdvisorOnly: n.visibility === 'advisor_only',
      data: n
    })),
    ...linkedMemos.map(m => ({
      source: 'memo',
      id: m.id,
      sortKey: String(m.created_at || m.practice_date || ''),
      hasAtt: (typeof getMemoAttachments === 'function' && getMemoAttachments(m.id).length > 0) || Boolean(m.audio_url),
      isAdvisorOnly: m.scope === 'advisor_only',
      data: m
    }))
  ].sort((a, b) => b.sortKey.localeCompare(a.sortKey));

  ui.evTimelineFilters = ui.evTimelineFilters || {};
  const tlFilter = ui.evTimelineFilters[ev.id] || 'all';
  const timeline = timelineRaw.filter(it => {
    if (tlFilter === 'note') return it.source === 'note';
    if (tlFilter === 'memo') return it.source === 'memo';
    if (tlFilter === 'att') return it.hasAtt;
    if (tlFilter === 'advisor') return it.isAdvisorOnly;
    if (tlFilter === 'pdf_cards') return it.source === 'note' && ['critique_pdf', 'message_card_pdf'].includes(String(it.data?.note_type || ''));
    if (tlFilter === 'song_ref') return it.source === 'note' && String(it.data?.note_type || '') === 'song_reflection';
    return true;
  });

  ui.evNoteDrafts = ui.evNoteDrafts || {};
  const noteDraft = ui.evNoteDrafts[ev.id] || { body: '', tag: '', scope: 'all', files: [], noteType: 'general', songId: '', songTitle: '', issues: '', nextActions: '' };
  const draftNoteType = COMP_NOTE_TYPE_META[noteDraft.noteType] ? noteDraft.noteType : 'general';
  const safeDraftScope = (isAdvisor() && noteDraft.scope === 'advisor_only') ? 'advisor_only' : 'all';
  const draftFiles = Array.isArray(noteDraft.files) ? noteDraft.files : [];
  const songTitleMap = new Map((db.songs || []).map(s => [s.id, s.title || '']));
  const isKobunren = isKobunrenEvent(ev);
  const hasStructuredJudgeScores = judges.some(j =>
    (j.tech_score !== null && j.tech_score !== undefined && j.tech_score !== '') ||
    (j.expr_score !== null && j.expr_score !== undefined && j.expr_score !== '') ||
    (j.judge_rank !== null && j.judge_rank !== undefined && j.judge_rank !== '')
  ) || (isKobunren && judges.length > 0);
  const evType = typeof resolveEventType === 'function' ? resolveEventType(ev) : 'competition';
  const evMeta = typeof getEventTypeMeta === 'function'
    ? getEventTypeMeta(evType)
    : {
        id: 'competition',
        icon: '🏆',
        shortLabel: 'コンクール',
        recordTitle: '🏆 大会記録・アーカイブ',
        noteLabel: '大会記録',
        hasRanking: true,
        hasJudges: true,
        hasJudgeScores: true
      };
  const showRanking = Boolean(evMeta.hasRanking);
  const showJudges = Boolean(evMeta.hasJudges);
  const showJudgeScores = Boolean(evMeta.hasJudgeScores);
  const timelineSecLabel = showJudges ? 'C' : 'B';

  return `
    <div class="pt-3 border-t border-slate-200 space-y-4" data-ev-records-root="${esc(ev.id)}">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h4 class="text-xs font-extrabold text-navy-900 flex items-center gap-1.5 flex-wrap">
          <span>${esc(evMeta.recordTitle)}</span>
          ${ev.seriesKey ? `<span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-extrabold">シリーズ: ${esc(ev.seriesKey)}</span>` : ''}
        </h4>
        ${typeof canManageEvents === 'function' && canManageEvents() ? `
          <label class="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
            <span>形式:</span>
            <select data-ev-quick-type="${esc(ev.id)}"
              class="px-2 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-slate-800 cursor-pointer">
              <option value="concert" ${evType === 'concert' ? 'selected' : ''}>🎤 演奏会・コンサート</option>
              <option value="festival" ${evType === 'festival' ? 'selected' : ''}>🎶 合唱祭（講評あり）</option>
              <option value="competition" ${evType === 'competition' ? 'selected' : ''}>🏆 コンクール</option>
            </select>
          </label>
        ` : ''}
      </div>

      <!-- ================================================================ -->
      <!-- セクションA：同一シリーズ過去回リンク ＋ 結果/総括・全体添付 -->
      <!-- ================================================================ -->
      <section class="p-3.5 rounded-2xl ${showRanking ? 'bg-amber-50/40 border-amber-200/90' : 'bg-indigo-50/30 border-indigo-200/80'} border space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-[11px] font-extrabold ${showRanking ? 'text-amber-950' : 'text-indigo-950'}">
            ${showRanking ? 'A. 大会結果・総括・過去回参照' : 'A. 本番総括・添付資料・過去回参照'}
          </p>
          ${canEditCompRecord(record, ev.id) ? `
            <div class="flex items-center gap-3 flex-wrap">
              <button type="button" data-comp-rec-edit="${esc(ev.id)}"
                class="min-h-[44px] px-3 py-2 rounded-xl ${showRanking ? 'bg-amber-500 hover:bg-amber-600' : 'bg-indigo-600 hover:bg-indigo-700'} text-white text-xs font-extrabold shadow-sm transition">
                ${record ? (showRanking ? '✏️ 結果を編集' : '✏️ 総括を編集') : (showRanking ? '🏆 大会結果を登録' : '📝 総括・添付を登録')}
              </button>
              ${record ? `<button type="button" data-comp-rec-del="${esc(record.id)}" class="ml-auto min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-extrabold">削除</button>` : ''}
            </div>
          ` : (!record && isEventCompRecordLockedByAdvisor(ev.id) ? '<span class="px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 text-[10px] font-extrabold">🔒 顧問が記録管理中</span>' : '')}
        </div>

        ${relatedPast.length ? `
          <div class="p-2.5 rounded-xl bg-white/90 border border-indigo-200/80 space-y-1.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <p class="text-[10px] font-extrabold text-indigo-900">📚 同一シリーズの過去回（${relatedPast.length}件）</p>
              <button type="button" data-ev-series-compare="${esc(ev.id)}"
                class="px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold shadow-sm transition">
                📊 過年度比較・キーワード傾向
              </button>
            </div>
            <div class="space-y-1">
              ${relatedPast.slice(0, 5).map(pev => {
                const pRec = getCompRecordForEvent(pev.id);
                const pJudges = getCompJudgesForEvent(pev.id);
                const pSum = showJudgeScores ? computeJudgeScoreSummary(pJudges) : null;
                const pCnt = getEventVisibleRecordCount(pev.id);
                const rankBadge = (showRanking && pRec) ? (pRec.rank_label || (pRec.rank_num ? `${pRec.rank_num}位` : '') || pRec.award_label || '') : '';
                return `
                  <button type="button" data-ev-jump-past="${esc(pev.id)}"
                    class="w-full px-2.5 py-1.5 rounded-xl bg-indigo-50/50 hover:bg-indigo-100/70 border border-indigo-100 text-left flex items-center justify-between gap-2 transition">
                    <div class="min-w-0 flex items-center gap-1.5 flex-wrap">
                      <span class="text-[10px] font-extrabold text-indigo-700 shrink-0">${esc(formatJPDate(pev.date))}</span>
                      <span class="text-[11px] font-extrabold text-slate-900 truncate">${esc(pev.name)}</span>
                      ${rankBadge ? `<span class="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-extrabold">🏆 ${esc(rankBadge)}</span>` : ''}
                      ${pSum ? `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 text-[9px] font-bold">平均 ${esc(pSum.avgText)}</span>` : ''}
                      <span class="text-[9px] text-slate-500">記録${pCnt}件</span>
                    </div>
                    <span class="text-[10px] font-extrabold text-indigo-600 shrink-0">開く ›</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <div class="p-2.5 rounded-xl bg-white/90 border border-slate-200/90 space-y-1.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <p class="text-[10px] font-extrabold text-slate-700">🎼 取り組んだ楽曲（${combinedSongs.length}曲）</p>
            ${!combinedSongs.length && typeof canManageEvents === 'function' && canManageEvents() ? `
              <button type="button" data-ev-jump-edit="${esc(ev.id)}" class="ev-jump-edit-btn px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold">
                ✏️ 曲を設定
              </button>
            ` : ''}
          </div>
          ${combinedSongs.length ? `
            <div class="flex flex-wrap gap-1.5">
              ${combinedSongs.map(s => {
                const badge = s.stageLabel ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[9px] font-extrabold shrink-0">${esc(s.stageLabel)}</span>` : '';
                const arch = s.isArchived ? `<span class="px-1 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold shrink-0">過去</span>` : '';
                if (s.songId) {
                  return `
                    <button type="button" data-open-song-from-ev="${esc(s.songId)}"
                      class="open-song-from-ev-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-[11px] font-extrabold text-slate-800 transition max-w-full">
                      ${badge}
                      <span class="truncate max-w-[200px]">${esc(s.title)}</span>
                      ${arch}
                      <span class="text-indigo-600 text-[10px] shrink-0">›</span>
                    </button>
                  `;
                }
                return `
                  <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-700 max-w-full">
                    ${badge}
                    <span class="truncate max-w-[200px]">${esc(s.title)}</span>
                  </span>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-[11px] text-slate-500">演奏曲はまだ登録されていません</p>'}
        </div>

        ${record ? `
          <div class="p-3 rounded-xl ${record.visibility === 'advisor_only' ? 'bg-amber-100/70 border-amber-300' : 'bg-white border-slate-200'} border space-y-2">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${(showRanking && (record.rank_label || record.rank_num)) ? `<span class="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-extrabold">🏆 ${esc(record.rank_label || `${record.rank_num}位`)}</span>` : ''}
              ${(showRanking && record.award_label) ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">🎖️ ${esc(record.award_label)}</span>` : ''}
              ${(showRanking && formatScoreDisplay(record.total_score, record.max_score)) ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold">合計点: ${esc(formatScoreDisplay(record.total_score, record.max_score))}</span>` : ''}
              ${(showRanking && fmtCompactNum(record.rank_points) !== '') ? `<span class="px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-extrabold">順位点: ${esc(fmtCompactNum(record.rank_points))}点</span>` : ''}
              ${record.visibility === 'advisor_only' ? '<span class="px-2 py-0.5 rounded-full bg-amber-700 text-white text-[9px] font-extrabold">🔒 顧問のみ</span>' : '<span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">🏫 全体公開</span>'}
            </div>
            ${(showRanking && record.other_schools_memo) ? `<p class="text-[11px] text-slate-700 whitespace-pre-wrap"><span class="font-extrabold text-slate-900">📊 他校結果メモ：</span>${esc(record.other_schools_memo)}</p>` : ''}
            ${record.summary ? `<p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(record.summary)}</p>` : (!showRanking && !recordAtts.length ? '<p class="text-[11px] text-slate-400">総括メモは未入力です</p>' : '')}
            ${renderCompAttachmentsChipsHTML(recordAtts)}
          </div>
        ` : `<p class="text-[11px] text-slate-500">${showRanking ? '大会結果・総括はまだ登録されていません' : '本番の総括・プログラム添付はまだ登録されていません'}</p>`}
      </section>

      ${showJudges ? `
      <!-- ================================================================ -->
      <!-- セクションB：審査員/講師講評（コンクール＝点数＋講評 / 合唱祭＝講評のみ） -->
      <!-- ================================================================ -->
      <section class="p-3.5 rounded-2xl bg-violet-50/40 border border-violet-200/90 space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-2 flex-wrap">
            <p class="text-[11px] font-extrabold text-violet-950">B. ${showJudgeScores ? '審査員講評・点数' : '講評'}（${judges.length}名）</p>
            ${(showJudgeScores && judgeSummary) ? `
              <span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">
                合計 ${esc(judgeSummary.totalText)} ／ 平均 ${esc(judgeSummary.avgText)}（${judgeSummary.count}名）
              </span>
            ` : ''}
          </div>
          ${canEditCompJudges() ? `
            <button type="button" data-comp-judge-add="${esc(ev.id)}"
              class="px-2.5 py-1 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[10px] font-extrabold shadow-sm transition">
              ＋ ${showJudgeScores ? '審査員講評を追加' : '講評を追加'}
            </button>
          ` : ''}
        </div>

        ${(showJudgeScores && hasStructuredJudgeScores && judges.length) ? `
          <div class="overflow-x-auto rounded-xl border border-violet-200 bg-white">
            <table class="w-full text-[11px] border-collapse">
              <thead>
                <tr class="bg-violet-100/80 text-violet-950 font-extrabold text-left">
                  <th class="px-2 py-1.5 whitespace-nowrap">審査員</th>
                  <th class="px-2 py-1.5 text-right whitespace-nowrap">技術</th>
                  <th class="px-2 py-1.5 text-right whitespace-nowrap">表現</th>
                  <th class="px-2 py-1.5 text-right whitespace-nowrap">総合</th>
                  <th class="px-2 py-1.5 text-right whitespace-nowrap">順位</th>
                </tr>
              </thead>
              <tbody>
                ${judges.map(j => `
                  <tr class="border-t border-slate-100 font-bold text-slate-800">
                    <td class="px-2 py-1.5 whitespace-nowrap">${esc(j.judge_name || '審査員')}${j.visibility === 'advisor_only' ? ' 🔒' : ''}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">${fmtCompactNum(j.tech_score) !== '' ? esc(fmtCompactNum(j.tech_score)) : '—'}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">${fmtCompactNum(j.expr_score) !== '' ? esc(fmtCompactNum(j.expr_score)) : '—'}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums font-extrabold text-indigo-800">${fmtCompactNum(j.score) !== '' ? esc(fmtCompactNum(j.score)) : '—'}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">${j.judge_rank ? `${esc(j.judge_rank)}位` : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
              ${(record && (fmtCompactNum(record.total_score) !== '' || fmtCompactNum(record.rank_points) !== '')) ? `
                <tfoot>
                  <tr class="border-t-2 border-violet-200 bg-violet-50/70 font-extrabold text-violet-950">
                    <td colspan="3" class="px-2 py-1.5">全体合計 ／ 順位点</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">${fmtCompactNum(record.total_score) !== '' ? `${esc(fmtCompactNum(record.total_score))}点` : '—'}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">${fmtCompactNum(record.rank_points) !== '' ? `${esc(fmtCompactNum(record.rank_points))}点` : '—'}</td>
                  </tr>
                </tfoot>
              ` : ''}
            </table>
          </div>
        ` : ''}

        ${judges.length ? `
          <div class="space-y-2">
            ${judges.map(j => {
              const isAdv = j.visibility === 'advisor_only';
              const jAtts = getCompAttachments('judge', j.id);
              const scoreTxt = showJudgeScores ? formatScoreDisplay(j.score, j.max_score) : '';
              const techTxt = showJudgeScores ? fmtCompactNum(j.tech_score) : '';
              const exprTxt = showJudgeScores ? fmtCompactNum(j.expr_score) : '';
              const rankTxt = showJudgeScores && j.judge_rank ? `${j.judge_rank}位` : '';
              return `
                <div class="p-3 rounded-xl ${isAdv ? 'bg-amber-50/80 border-amber-300' : 'bg-white border-slate-200'} border space-y-1.5">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-xs font-extrabold text-slate-900">👤 ${esc(j.judge_name || (showJudgeScores ? '審査員' : '講師'))}</span>
                      ${j.judge_role ? `<span class="text-[10px] text-slate-500 font-bold">(${esc(j.judge_role)})</span>` : ''}
                      ${techTxt !== '' ? `<span class="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold">技術 ${esc(techTxt)}</span>` : ''}
                      ${exprTxt !== '' ? `<span class="px-1.5 py-0.5 rounded bg-pink-50 border border-pink-200 text-pink-900 text-[10px] font-extrabold">表現 ${esc(exprTxt)}</span>` : ''}
                      ${scoreTxt ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">総合 ${esc(scoreTxt)}</span>` : ''}
                      ${rankTxt ? `<span class="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-extrabold">${esc(rankTxt)}</span>` : ''}
                      ${j.grade_label ? `<span class="px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-[10px] font-extrabold">${esc(j.grade_label)}</span>` : ''}
                      ${isAdv ? '<span class="px-2 py-0.5 rounded-full bg-amber-700 text-white text-[9px] font-extrabold">🔒 顧問のみ</span>' : '<span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold">🏫 全体公開</span>'}
                    </div>
                    ${canEditCompJudges() ? `
                      <div class="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                        <button type="button" data-comp-judge-edit="${esc(j.id)}" class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 text-xs font-extrabold">✏️ 編集</button>
                        <button type="button" data-comp-judge-del="${esc(j.id)}" class="ml-auto min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-extrabold">🗑️ 削除</button>
                      </div>
                    ` : ''}
                  </div>
                  ${j.critique_text ? `<p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(j.critique_text)}</p>` : ''}
                  ${renderCompAttachmentsChipsHTML(jAtts)}
                </div>
              `;
            }).join('')}
          </div>
        ` : `<p class="text-[11px] text-slate-500">${isAdvisor() ? (isKobunren ? '講評はまだ登録されていません（高文連の既定は「全体公開」です）' : '講評はまだ登録されていません（既定は「顧問のみ」で保護されます）') : '公開されている講評はありません'}</p>`}
      </section>
      ` : (isAdvisor() && judges.length ? `
        <p class="text-[10px] text-slate-500 px-1">※この本番には講評データ ${judges.length}名分が保存されています（形式を「コンクール」または「合唱祭」に変更すると表示されます）</p>
      ` : '')}

      <!-- ================================================================ -->
      <!-- 統合タイムライン（直接メモ ＋ [つぶやき由来]）＆ 絞り込み -->
      <!-- ================================================================ -->
      <section class="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <p class="text-[11px] font-extrabold text-slate-900">${timelineSecLabel}. 記録タイムライン（全${timelineRaw.length}件：${esc(evMeta.noteLabel)} ${notes.length} ／ つぶやき由来 ${linkedMemos.length}）</p>
          <div class="flex items-center gap-1 flex-wrap">
            ${[
              { id: 'all', label: 'すべて' },
              { id: 'note', label: evMeta.noteLabel },
              { id: 'pdf_cards', label: '講評・メッセージPDF' },
              { id: 'song_ref', label: '曲別振り返り' },
              { id: 'memo', label: 'つぶやき由来' },
              { id: 'att', label: '添付あり' },
              ...(isAdvisor() ? [{ id: 'advisor', label: '🔒顧問のみ' }] : [])
            ].map(f => `
              <button type="button" data-comp-tl-filter="${esc(ev.id)}:${f.id}"
                class="min-h-[40px] px-3 py-2 rounded-full text-[11px] font-extrabold border transition ${tlFilter === f.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-slate-50 text-slate-600 border-slate-200'}">
                ${esc(f.label)}
              </button>
            `).join('')}
          </div>
        </div>

        ${timeline.length ? `
          <div class="space-y-2">
            ${timeline.map(item => {
              if (item.source === 'note') {
                const n = item.data;
                const isAdv = n.visibility === 'advisor_only';
                const nAtts = getCompAttachments('note', n.id);
                const authorLbl = typeof resolveMemberDisplayName === 'function' ? resolveMemberDisplayName(n.author_id, n.author_name) : (n.author_name || '部員');
                const nType = COMP_NOTE_TYPE_META[n.note_type] ? n.note_type : 'general';
                const nMeta = COMP_NOTE_TYPE_META[nType];
                const sd = (n.structured_data && typeof n.structured_data === 'object') ? n.structured_data : {};
                const sdIssues = String(sd.issues || '').trim();
                const sdNext = String(sd.next_actions || '').trim();
                const isSongRef = nType === 'song_reflection';
                return `
                  <div class="p-3 rounded-2xl ${isAdv ? 'bg-amber-50/70 border-amber-200' : (isSongRef ? 'bg-emerald-50/30 border-emerald-200' : 'bg-slate-50 border-slate-200')} border space-y-1.5">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="px-2 py-0.5 rounded-full ${nMeta.cls} text-[9px] font-extrabold">${esc(nType === 'general' ? `🗒️ ${evMeta.noteLabel}` : nMeta.badge)}${isSongRef && n.song_title ? `：${esc(n.song_title)}` : ''}</span>
                        ${isAdv ? '<span class="px-2 py-0.5 rounded-full bg-amber-700 text-white text-[9px] font-extrabold">🔒 顧問のみ</span>' : ''}
                        ${n.category_tag ? `<span class="px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-[9px] font-extrabold">🏷️ ${esc(n.category_tag)}</span>` : ''}
                      </div>
                      <span class="text-[10px] text-slate-500 font-bold">${esc(authorLbl)}・${esc(formatIsoShortDateTime(n.created_at))}</span>
                    </div>
                    ${(isSongRef && (sdIssues || sdNext)) ? `
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        ${sdIssues ? `<div class="p-2 rounded-xl bg-white border border-rose-200 text-xs"><p class="text-[10px] font-extrabold text-rose-800 mb-0.5">📌 指摘事項</p><p class="whitespace-pre-wrap break-words text-slate-800">${esc(sdIssues)}</p></div>` : ''}
                        ${sdNext ? `<div class="p-2 rounded-xl bg-white border border-emerald-200 text-xs"><p class="text-[10px] font-extrabold text-emerald-800 mb-0.5">🎯 次への課題</p><p class="whitespace-pre-wrap break-words text-slate-800">${esc(sdNext)}</p></div>` : ''}
                      </div>
                    ` : (n.body ? `<p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(n.body)}</p>` : '')}
                    ${renderCompAttachmentsChipsHTML(nAtts)}
                    ${canEditCompNote(n) ? `
                      <div class="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-200/70">
                        <button type="button" data-comp-note-edit="${esc(n.id)}" class="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 text-xs font-extrabold">✏️ 編集</button>
                        <button type="button" data-comp-note-del="${esc(n.id)}" class="ml-auto min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-extrabold">🗑️ 削除</button>
                      </div>
                    ` : ''}
                  </div>
                `;
              }
              const m = item.data;
              const isAdv = m.scope === 'advisor_only';
              const authorLbl = typeof displayMemoAuthor === 'function' ? displayMemoAuthor(m) : (m.author_name || '部員');
              const songTitle = m.song_id ? (songTitleMap.get(m.song_id) || '') : '';
              const canLink = typeof canLinkMemoToEvent === 'function' && canLinkMemoToEvent(m);
              return `
                <div class="p-3 rounded-2xl ${isAdv ? 'bg-amber-50/70 border-amber-200' : 'bg-emerald-50/30 border-emerald-200'} border space-y-1.5">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-extrabold">💭 つぶやき由来</span>
                      ${isAdv ? '<span class="px-2 py-0.5 rounded-full bg-amber-700 text-white text-[9px] font-extrabold">🔒 顧問のみ</span>' : ''}
                      ${songTitle ? `<span class="px-1.5 py-0.5 rounded bg-white border border-indigo-200 text-indigo-800 text-[9px] font-extrabold">🎼 ${esc(songTitle)}</span>` : ''}
                      ${m.section && m.section !== '全体' ? `<span class="px-1.5 py-0.5 rounded bg-navy-900 text-amber-300 text-[9px] font-extrabold">${esc(m.section)}</span>` : ''}
                      ${m.event_tag ? `<span class="px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-[9px] font-extrabold">🏷️ ${esc(m.event_tag)}</span>` : ''}
                    </div>
                    <span class="text-[10px] text-slate-500 font-bold">${esc(authorLbl)}・${esc(formatIsoShortDateTime(m.created_at || m.practice_date))}</span>
                  </div>
                  <p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(m.raw_text || m.summary || '')}</p>
                  ${typeof renderPostAttachmentsHTML === 'function' ? renderPostAttachmentsHTML(m) : ''}
                  ${typeof renderMediaPlayerHTML === 'function' ? renderMediaPlayerHTML(m) : ''}
                  <div class="flex items-center justify-end gap-1.5 pt-1 border-t border-emerald-200/60 flex-wrap">
                    <button type="button" data-ev-open-voices="${esc(ev.id)}" class="px-2 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 text-[10px] font-extrabold">💭 元つぶやき一覧 ›</button>
                    ${canLink ? `<button type="button" data-link-memo-event="${esc(m.id)}" class="px-2 py-0.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold">🔗 付け替え・解除</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : '<p class="text-[11px] text-slate-500 text-center py-3">該当する記録はまだありません</p>'}

        <!-- 直接メモ投稿フォーム（competition_notes ＋ 添付最大5件） -->
        ${profile?.is_approved ? `
          <form data-comp-note-form="${esc(ev.id)}" class="p-3 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[10px] font-extrabold text-indigo-950">✏️ ${esc(evMeta.noteLabel)}を直接投稿</span>
              <div class="inline-flex rounded-xl bg-white border border-slate-200 p-0.5">
                <button type="button" data-comp-note-scope="${esc(ev.id)}:all"
                  class="min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition ${safeDraftScope !== 'advisor_only' ? 'bg-indigo-600 text-white' : 'text-slate-600'}">🏫 全体公開</button>
                ${isAdvisor() ? `
                  <button type="button" data-comp-note-scope="${esc(ev.id)}:advisor_only"
                    class="min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition ${safeDraftScope === 'advisor_only' ? 'bg-amber-600 text-white' : 'text-slate-600'}">🔒 顧問のみ</button>
                ` : ''}
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${[
                { id: 'general', label: '🗒️ 通常メモ' },
                { id: 'critique_pdf', label: '📄 講評カードPDF' },
                { id: 'message_card_pdf', label: '💌 生徒メッセージPDF' },
                { id: 'song_reflection', label: '🎼 曲別振り返り' }
              ].map(nt => `
                <button type="button" data-comp-note-type="${esc(ev.id)}:${nt.id}"
                  class="min-h-[36px] px-2.5 py-1 rounded-full text-[10px] font-extrabold border transition ${draftNoteType === nt.id ? 'bg-navy-900 text-white border-navy-900' : 'bg-white text-slate-700 border-slate-200'}">
                  ${esc(nt.label)}
                </button>
              `).join('')}
            </div>
            ${draftNoteType === 'song_reflection' ? `
              <div class="space-y-2">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select data-comp-note-song="${esc(ev.id)}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                    <option value="">（登録曲から選択）</option>
                    ${combinedSongs.map(s => {
                      const val = s.songId ? `id:${s.songId}::${s.title}` : `t::${s.title}`;
                      const selected = (noteDraft.songId && s.songId === noteDraft.songId) || (!noteDraft.songId && noteDraft.songTitle && noteDraft.songTitle === s.title);
                      return `<option value="${esc(val)}" ${selected ? 'selected' : ''}>${esc(s.title)}</option>`;
                    }).join('')}
                  </select>
                  <input type="text" data-comp-note-song-title="${esc(ev.id)}" value="${esc(noteDraft.songTitle || '')}" placeholder="曲名（手入力も可）"
                    class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
                </div>
                <textarea data-comp-note-issues="${esc(ev.id)}" rows="2" placeholder="📌 指摘事項（講評・練習で指摘されたポイント）"
                  class="w-full px-3 py-2 rounded-xl bg-white border border-rose-200 text-xs leading-relaxed">${esc(noteDraft.issues || '')}</textarea>
                <textarea data-comp-note-next="${esc(ev.id)}" rows="2" placeholder="🎯 次への課題（次回の練習・本番へ向けた具体アクション）"
                  class="w-full px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs leading-relaxed">${esc(noteDraft.nextActions || '')}</textarea>
              </div>
            ` : `
              <div class="flex flex-wrap gap-1.5">
                ${EVENT_RECORD_TAGS.map(t => {
                  const on = noteDraft.tag === t;
                  return `<button type="button" data-comp-note-tag="${esc(ev.id)}:${esc(t)}" class="min-h-[40px] px-3 py-2 rounded-full text-[11px] font-extrabold border transition ${on ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-600 border-slate-200'}">${on ? '✓ ' : ''}${esc(t)}</button>`;
                }).join('')}
              </div>
              <textarea data-comp-note-body="${esc(ev.id)}" rows="2" placeholder="${draftNoteType === 'critique_pdf' ? '講評カードPDFを添付して全体公開共有（要点メモ・補足も可）' : (draftNoteType === 'message_card_pdf' ? '生徒メッセージカードPDFを添付して全体公開共有（補足メモも可）' : '会場の響き・運営メモ・本番後の振り返りなど（添付のみ投稿も可）')}"
                class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs leading-relaxed">${esc(noteDraft.body || '')}</textarea>
            `}
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-sky-900 text-[10px] font-extrabold cursor-pointer">
                <span>📎 PDF・画像を添付（${draftFiles.length}/5）</span>
                <input type="file" data-comp-note-files="${esc(ev.id)}" accept="application/pdf,image/jpeg,image/png,image/webp" multiple class="hidden">
              </label>
              <button type="submit" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold shadow-sm shrink-0">${draftNoteType === 'song_reflection' ? '曲別振り返りを投稿' : (draftNoteType === 'general' ? 'メモを保存' : 'PDFを全体公開投稿')}</button>
            </div>
            ${draftFiles.length ? `
              <div class="space-y-1">
                ${draftFiles.map((f, idx) => `
                  <div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-sky-200 text-[10px]">
                    <span class="truncate font-bold text-slate-700">📎 ${esc(f.name)}</span>
                    <button type="button" data-comp-note-file-del="${esc(ev.id)}:${idx}" class="min-h-[44px] px-3 py-2 text-rose-600 text-xs font-extrabold shrink-0">削除</button>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </form>
        ` : ''}
      </section>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 3. モーダル群（セクションA：大会結果 / セクションB：演奏曲 / セクションC：審査員 / セクションD：メモ編集）
// ----------------------------------------------------------------------------

function openCompRecordModal(eventId) {
  const ev = (db.events || []).find(x => x.id === eventId);
  if (!ev) return;
  const existing = getCompRecordForEvent(eventId);
  if (!existing && isEventCompRecordLockedByAdvisor(eventId)) {
    showToast('この本番の結果記録は顧問が非公開で管理しています', 'info');
    return;
  }
  if (!canEditCompRecord(existing, eventId)) {
    showToast('大会結果の編集権限がありません', 'warn');
    return;
  }
  const existingAtts = existing ? getCompAttachments('record', existing.id) : [];
  let keptAttIds = new Set(existingAtts.map(a => a.id));
  let pendingFiles = [];
  const evMeta = typeof getEventTypeMeta === 'function' ? getEventTypeMeta(ev) : { hasRanking: true };
  const showRanking = Boolean(evMeta.hasRanking);

  openModal(`
    <form id="comp-rec-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">${showRanking ? '🏆 大会結果・総括' : '📝 本番総括・添付資料'}を${existing ? '編集' : '登録'}</h3>
          <p class="text-[10px] text-slate-500">${esc(ev.name)}（${esc(formatJPDate(ev.date))}）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>

      ${showRanking ? `
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">順位（数値）</label>
          <input id="cr-rank-num" type="number" min="1" inputmode="numeric" value="${existing?.rank_num ?? ''}" placeholder="例：3"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">順位表示</label>
          <input id="cr-rank-lbl" type="text" maxlength="40" value="${esc(existing?.rank_label || '')}" placeholder="例：3位"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">賞（任意）</label>
          <input id="cr-award" type="text" maxlength="40" value="${esc(existing?.award_label || '')}" placeholder="例：金賞・県代表"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">公開範囲</label>
          <select id="cr-vis" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="all" ${(existing?.visibility || 'all') === 'all' ? 'selected' : ''}>🏫 全体公開</option>
            ${isAdvisor() ? `<option value="advisor_only" ${existing?.visibility === 'advisor_only' ? 'selected' : ''}>🔒 顧問のみ</option>` : ''}
          </select>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">合計点（任意）</label>
          <input id="cr-total" type="number" step="0.01" inputmode="decimal" value="${existing?.total_score ?? ''}" placeholder="例：88.5"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">順位点（任意）</label>
          <input id="cr-rank-points" type="number" step="0.01" inputmode="decimal" value="${existing?.rank_points ?? ''}" placeholder="例：12"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">満点（任意）</label>
          <input id="cr-max" type="number" step="0.01" inputmode="decimal" value="${existing?.max_score ?? ''}" placeholder="例：100"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-600 mb-1">他校結果メモ（任意）</label>
        <textarea id="cr-other" rows="2" placeholder="例：1位 〇〇高校、2位 △△高校"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(existing?.other_schools_memo || '')}</textarea>
      </div>
      ` : `
      <div>
        <label class="block text-[10px] font-extrabold text-slate-600 mb-1">公開範囲</label>
        <select id="cr-vis" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="all" ${(existing?.visibility || 'all') === 'all' ? 'selected' : ''}>🏫 全体公開</option>
          ${isAdvisor() ? `<option value="advisor_only" ${existing?.visibility === 'advisor_only' ? 'selected' : ''}>🔒 顧問のみ</option>` : ''}
        </select>
      </div>
      `}

      <div>
        <label class="block text-[10px] font-extrabold text-slate-600 mb-1">取り組み総括・次回への申し送り（任意）</label>
        <textarea id="cr-summary" rows="3" placeholder="${showRanking ? '大会全体の手応え・反省・来年度への引き継ぎ' : '演奏会・本番全体の手応え・反省・次回への引き継ぎ'}"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">${esc(existing?.summary || '')}</textarea>
      </div>

      <div class="p-3 rounded-2xl bg-sky-50/60 border border-sky-200 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-extrabold text-sky-950">📎 全体添付（${showRanking ? '結果表・プログラム等' : 'プログラム・チラシ・進行表等'} / 最大5件・15MB）</span>
          <label class="px-2.5 py-1 rounded-xl bg-white border border-sky-300 text-sky-900 text-[10px] font-extrabold cursor-pointer">
            ＋ 追加
            <input id="cr-files" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple class="hidden">
          </label>
        </div>
        <div id="cr-files-list" class="space-y-1"></div>
      </div>

      <button type="submit" id="cr-save-btn" class="w-full py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm">
        💾 ${showRanking ? '大会結果を保存する' : '総括・添付を保存する'}
      </button>
    </form>
  `, root => {
    const listEl = root.querySelector('#cr-files-list');
    const drawFiles = () => {
      const kept = existingAtts.filter(a => keptAttIds.has(a.id));
      const items = [
        ...kept.map(a => `<div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-sky-200 text-[11px]"><span class="truncate font-bold">📎 ${esc(a.file_name)}</span><button type="button" data-rm-kept="${esc(a.id)}" class="text-[10px] font-extrabold text-rose-600">削除</button></div>`),
        ...pendingFiles.map((f, i) => `<div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-emerald-200 text-[11px]"><span class="truncate font-bold">🆕 ${esc(f.name)}</span><button type="button" data-rm-pend="${i}" class="text-[10px] font-extrabold text-rose-600">取消</button></div>`)
      ];
      listEl.innerHTML = items.length ? items.join('') : '<p class="text-[10px] text-slate-500">添付ファイルなし</p>';
      listEl.querySelectorAll('[data-rm-kept]').forEach(b => b.addEventListener('click', () => { keptAttIds.delete(b.dataset.rmKept); drawFiles(); }));
      listEl.querySelectorAll('[data-rm-pend]').forEach(b => b.addEventListener('click', () => { pendingFiles.splice(Number(b.dataset.rmPend), 1); drawFiles(); }));
    };
    drawFiles();

    root.querySelector('#cr-files')?.addEventListener('change', e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) {
        if (keptAttIds.size + pendingFiles.length >= COMP_ATTACHMENT_MAX_FILES) {
          showToast('添付ファイルは最大5件までです', 'warn');
          break;
        }
        const err = validatePrivateAttachmentFile(f);
        if (err) { showToast(err, 'warn'); continue; }
        pendingFiles.push(f);
      }
      drawFiles();
    });

    let _compRecSubmitting = false;
    root.querySelector('#comp-rec-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (_compRecSubmitting) return;
      _compRecSubmitting = true;
      const btn = root.querySelector('#cr-save-btn');
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      try {
        const rNumEl = root.querySelector('#cr-rank-num');
        const tValEl = root.querySelector('#cr-total');
        const rpValEl = root.querySelector('#cr-rank-points');
        const mValEl = root.querySelector('#cr-max');
        const visVal = root.querySelector('#cr-vis')?.value === 'advisor_only' && isAdvisor() ? 'advisor_only' : 'all';
        const nowIso = new Date().toISOString();
        const parseFinNum = el => {
          if (!el || el.value === '') return null;
          const n = Number(el.value);
          return Number.isFinite(n) ? n : null;
        };
        const payload = {
          event_id: ev.id,
          rank_num: showRanking ? (rNumEl && rNumEl.value !== '' && Number.isFinite(parseInt(rNumEl.value, 10)) ? parseInt(rNumEl.value, 10) : null) : (existing?.rank_num ?? null),
          rank_label: showRanking ? (root.querySelector('#cr-rank-lbl')?.value || '').trim() : (existing?.rank_label || ''),
          award_label: showRanking ? (root.querySelector('#cr-award')?.value || '').trim() : (existing?.award_label || ''),
          total_score: showRanking ? parseFinNum(tValEl) : (existing?.total_score ?? null),
          rank_points: showRanking ? parseFinNum(rpValEl) : (existing?.rank_points ?? null),
          max_score: showRanking ? parseFinNum(mValEl) : (existing?.max_score ?? null),
          other_schools_memo: showRanking ? (root.querySelector('#cr-other')?.value || '').trim() : (existing?.other_schools_memo || ''),
          summary: (root.querySelector('#cr-summary')?.value || '').trim(),
          visibility: visVal,
          updated_by: currentUser?.id || null,
          updated_at: nowIso
        };
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const runSave = async obj => (existing
          ? sb.from('competition_records').update(obj).eq('id', existing.id).select('*').single()
          : sb.from('competition_records').insert({ ...obj, created_by: currentUser?.id || null }).select('*').single());
        let { data, error } = await runSave(payload);
        if (error && /PGRST204|42703/i.test(`${error.code || ''} ${error.message || ''}`) && /rank_points/i.test(String(error.message || ''))) {
          if (payload.rank_points === null) {
            const legacyPayload = { ...payload };
            delete legacyPayload.rank_points;
            ({ data, error } = await runSave(legacyPayload));
          } else {
            throw new Error('順位点の保存には DBマイグレーション（v20.144）の適用が必要です');
          }
        }
        if (error) {
          if (error.code === '23505' || /duplicate key|unique constraint/i.test(String(error.message || ''))) {
            const cur = new Set(db.advisorLockedCompEventIds || []);
            cur.add(String(ev.id));
            db.advisorLockedCompEventIds = [...cur];
            closeModal(true);
            renderView();
            showToast('顧問がすでに非公開の大会記録を登録しているため新規作成できません', 'warn');
            return;
          }
          throw new Error(error.message);
        }

        // 新規レコードを先にローカルキャッシュへ反映し、添付削除失敗時は通知して不整合を防ぐ
        db.competitionRecords = upsertByIdInArray(db.competitionRecords || [], data, 'id', true);
        let attDelWarn = '';
        for (const a of existingAtts) {
          if (!keptAttIds.has(a.id)) {
            try { await deleteCompAttachmentById(a.id); } catch (eDel) { attDelWarn = eDel?.message || '添付削除失敗'; }
          }
        }
        // 新規添付アップロード
        const { warn } = await uploadCompAttachmentsBatch(ev.id, 'record', data.id, pendingFiles);
        const allWarn = [attDelWarn, warn].filter(Boolean).join(' / ');
        closeModal(true);
        renderView();
        showToast(allWarn ? `結果は保存しましたが添付エラー: ${allWarn}` : '🏆 大会結果を保存しました', allWarn ? 'warn' : 'success');
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = '💾 大会結果を保存する'; }
        showToast(`保存エラー: ${err?.message || err}`, 'error');
      } finally {
        _compRecSubmitting = false;
      }
    });
  }, { wide: true });
}

function openCompJudgeModal(eventId, existingId = '') {
  const ev = (db.events || []).find(x => x.id === eventId);
  if (!ev || !canEditCompJudges()) return;
  const existing = existingId ? (db.competitionJudges || []).find(j => String(j.id) === String(existingId)) : null;
  const existingAtts = existing ? getCompAttachments('judge', existing.id) : [];
  let keptAttIds = new Set(existingAtts.map(a => a.id));
  let pendingFiles = [];
  const evMeta = typeof getEventTypeMeta === 'function' ? getEventTypeMeta(ev) : { hasJudgeScores: true };
  const showScores = Boolean(evMeta.hasJudgeScores);
  const defaultJudgeVis = existing ? (existing.visibility || 'advisor_only') : (isKobunrenEvent(ev) ? 'all' : 'advisor_only');

  openModal(`
    <form id="comp-judge-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">👤 ${showScores ? '審査員講評' : '講評'}を${existing ? '編集' : '追加'}</h3>
          <p class="text-[10px] text-slate-500">${esc(ev.name)}（${esc(formatJPDate(ev.date))}）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">${showScores ? '審査員名' : '講師・講評者名'} *</label>
          <input id="cj-name" type="text" required maxlength="60" value="${esc(existing?.judge_name || '')}" placeholder="例：山田 太郎 先生"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">専門・担当（任意）</label>
          <input id="cj-role" type="text" maxlength="60" value="${esc(existing?.judge_role || '')}" placeholder="例：声楽 / 作曲 / 指揮"
            class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>

      ${showScores ? `
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">技術（任意）</label>
          <input id="cj-tech-score" type="number" step="0.01" inputmode="decimal" value="${existing?.tech_score ?? ''}" placeholder="例：45"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">表現（任意）</label>
          <input id="cj-expr-score" type="number" step="0.01" inputmode="decimal" value="${existing?.expr_score ?? ''}" placeholder="例：44"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">総合点（任意）</label>
          <input id="cj-score" type="number" step="0.01" inputmode="decimal" value="${existing?.score ?? ''}" placeholder="例：89"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">審査員別順位</label>
          <input id="cj-judge-rank" type="number" min="1" inputmode="numeric" value="${existing?.judge_rank ?? ''}" placeholder="例：2"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">満点（任意）</label>
          <input id="cj-max" type="number" step="0.01" inputmode="decimal" value="${existing?.max_score ?? ''}" placeholder="例：100"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">評価表記（任意）</label>
          <input id="cj-grade" type="text" maxlength="20" value="${esc(existing?.grade_label || '')}" placeholder="例：A / 優秀"
            class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
      </div>
      ` : `
      <div>
        <label class="block text-[10px] font-extrabold text-slate-600 mb-1">評価・賞表記（任意）</label>
        <input id="cj-grade" type="text" maxlength="20" value="${esc(existing?.grade_label || '')}" placeholder="例：ハーモニー賞 / 優秀"
          class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
      </div>
      `}

      <div>
        <div class="flex items-center justify-between gap-2 mb-1">
          <label class="block text-[10px] font-extrabold text-slate-600">講評テキスト</label>
          <span class="text-[9px] font-bold text-slate-500">※公開範囲を選べます</span>
        </div>
        <textarea id="cj-critique" rows="5" placeholder="講評用紙の書き起こし・要点メモを入力"
          class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(existing?.critique_text || '')}</textarea>
      </div>

      <div class="p-3 rounded-2xl bg-sky-50/60 border border-sky-200 space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[10px] font-extrabold text-sky-950">📄 講評用紙スキャン（PDF / 画像・最大5件・15MB）</span>
          <label class="px-2.5 py-1 rounded-xl bg-white border border-sky-300 text-sky-900 text-[10px] font-extrabold cursor-pointer">
            ＋ 追加
            <input id="cj-files" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple class="hidden">
          </label>
        </div>
        <div id="cj-files-list" class="space-y-1"></div>
      </div>

      <div>
        <label class="block text-[10px] font-extrabold text-slate-600 mb-1">公開範囲（${isKobunrenEvent(ev) ? '高文連既定：全体公開' : '既定：顧問のみ'}）</label>
        <select id="cj-vis" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
          <option value="all" ${defaultJudgeVis === 'all' ? 'selected' : ''}>🏫 全体公開（部員も閲覧・スキャン表示可）</option>
          <option value="advisor_only" ${defaultJudgeVis === 'advisor_only' ? 'selected' : ''}>🔒 顧問のみ（部員・生徒幹部には非表示）</option>
        </select>
      </div>

      <button type="submit" id="cj-save-btn" class="w-full py-2.5 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold shadow-sm">
        💾 審査員講評を保存する
      </button>
    </form>
  `, root => {
    const listEl = root.querySelector('#cj-files-list');

    const drawFiles = () => {
      const kept = existingAtts.filter(a => keptAttIds.has(a.id));
      const items = [
        ...kept.map(a => `<div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white border border-sky-200 text-[11px]"><span class="truncate font-bold">📎 ${esc(a.file_name)}</span><div class="flex items-center gap-1.5 shrink-0"><button type="button" data-rm-kept="${esc(a.id)}" class="text-[10px] font-extrabold text-rose-600">削除</button></div></div>`),
        ...pendingFiles.map((f, i) => `<div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white border border-emerald-200 text-[11px]"><span class="truncate font-bold">🆕 ${esc(f.name)}</span><div class="flex items-center gap-1.5 shrink-0"><button type="button" data-rm-pend="${i}" class="text-[10px] font-extrabold text-rose-600">取消</button></div></div>`)
      ];
      listEl.innerHTML = items.length ? items.join('') : '<p class="text-[10px] text-slate-500">スキャン未添付</p>';
      listEl.querySelectorAll('[data-rm-kept]').forEach(b => b.addEventListener('click', () => { keptAttIds.delete(b.dataset.rmKept); drawFiles(); }));
      listEl.querySelectorAll('[data-rm-pend]').forEach(b => b.addEventListener('click', () => { pendingFiles.splice(Number(b.dataset.rmPend), 1); drawFiles(); }));
    };
    drawFiles();

    root.querySelector('#cj-files')?.addEventListener('change', e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) {
        if (keptAttIds.size + pendingFiles.length >= COMP_ATTACHMENT_MAX_FILES) {
          showToast('添付ファイルは最大5件までです', 'warn');
          break;
        }
        const err = validatePrivateAttachmentFile(f);
        if (err) { showToast(err, 'warn'); continue; }
        pendingFiles.push(f);
      }
      drawFiles();
    });

    let _lastAutoTotal = (
      existing &&
      existing.tech_score != null && existing.tech_score !== '' &&
      existing.expr_score != null && existing.expr_score !== '' &&
      existing.score != null && existing.score !== '' &&
      Number(existing.score) === Math.round(((Number(existing.tech_score) || 0) + (Number(existing.expr_score) || 0)) * 100) / 100
    ) ? Number(existing.score) : null;
    const autoSumJudgeScore = () => {
      const tEl = root.querySelector('#cj-tech-score');
      const eEl = root.querySelector('#cj-expr-score');
      const sEl = root.querySelector('#cj-score');
      if (!tEl || !eEl || !sEl) return;
      if (tEl.value === '' && eEl.value === '') return;
      const sum = Math.round(((Number(tEl.value) || 0) + (Number(eEl.value) || 0)) * 100) / 100;
      if (sEl.value === '' || (_lastAutoTotal !== null && Number(sEl.value) === _lastAutoTotal)) {
        sEl.value = String(sum);
        _lastAutoTotal = sum;
      }
    };
    root.querySelector('#cj-tech-score')?.addEventListener('input', autoSumJudgeScore);
    root.querySelector('#cj-expr-score')?.addEventListener('input', autoSumJudgeScore);

    let _compJudgeSubmitting = false;
    root.querySelector('#comp-judge-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (_compJudgeSubmitting) return;
      _compJudgeSubmitting = true;
      const name = (root.querySelector('#cj-name')?.value || '').trim();
      if (!name) { _compJudgeSubmitting = false; showToast('審査員名を入力してください', 'warn'); return; }
      const btn = root.querySelector('#cj-save-btn');
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      try {
        const sRawEl = root.querySelector('#cj-score');
        const tRawEl = root.querySelector('#cj-tech-score');
        const eRawEl = root.querySelector('#cj-expr-score');
        const rRawEl = root.querySelector('#cj-judge-rank');
        const mRawEl = root.querySelector('#cj-max');
        const parseFinNum = el => {
          if (!el || el.value === '') return null;
          const n = Number(el.value);
          return Number.isFinite(n) ? n : null;
        };
        const curJudges = getCompJudgesForEvent(ev.id);
        const payload = {
          event_id: ev.id,
          judge_name: name,
          judge_role: (root.querySelector('#cj-role')?.value || '').trim(),
          tech_score: showScores ? parseFinNum(tRawEl) : (existing?.tech_score ?? null),
          expr_score: showScores ? parseFinNum(eRawEl) : (existing?.expr_score ?? null),
          score: showScores ? parseFinNum(sRawEl) : (existing?.score ?? null),
          judge_rank: showScores ? (rRawEl && rRawEl.value !== '' && Number.isFinite(parseInt(rRawEl.value, 10)) ? parseInt(rRawEl.value, 10) : null) : (existing?.judge_rank ?? null),
          max_score: showScores ? parseFinNum(mRawEl) : (existing?.max_score ?? null),
          grade_label: (root.querySelector('#cj-grade')?.value || '').trim(),
          critique_text: (root.querySelector('#cj-critique')?.value || '').trim(),
          visibility: root.querySelector('#cj-vis')?.value === 'all' ? 'all' : 'advisor_only',
          sort_order: existing ? existing.sort_order : curJudges.length,
          updated_by: currentUser?.id || null,
          updated_at: new Date().toISOString()
        };
        if (typeof markLocalWrite === 'function') markLocalWrite();
        const runSave = async obj => (existing
          ? sb.from('competition_judges').update(obj).eq('id', existing.id).select('*').single()
          : sb.from('competition_judges').insert({ ...obj, created_by: currentUser?.id || null }).select('*').single());
        let { data, error } = await runSave(payload);
        if (error && /PGRST204|42703/i.test(`${error.code || ''} ${error.message || ''}`) && /tech_score|expr_score|judge_rank/i.test(String(error.message || ''))) {
          if (payload.tech_score === null && payload.expr_score === null && payload.judge_rank === null) {
            const legacyPayload = { ...payload };
            delete legacyPayload.tech_score;
            delete legacyPayload.expr_score;
            delete legacyPayload.judge_rank;
            ({ data, error } = await runSave(legacyPayload));
          } else {
            throw new Error('技術点・表現点・審査員別順位の保存には DBマイグレーション（v20.144）の適用が必要です');
          }
        }
        if (error) throw new Error(error.message);

        db.competitionJudges = upsertByIdInArray(db.competitionJudges || [], data, 'id', false);
        let attDelWarn = '';
        for (const a of existingAtts) {
          if (!keptAttIds.has(a.id)) {
            try { await deleteCompAttachmentById(a.id); } catch (eDel) { attDelWarn = eDel?.message || '添付削除失敗'; }
          }
        }
        const { warn } = await uploadCompAttachmentsBatch(ev.id, 'judge', data.id, pendingFiles);
        const allWarn = [attDelWarn, warn].filter(Boolean).join(' / ');
        closeModal(true);
        renderView();
        showToast(allWarn ? `講評は保存しましたが添付エラー: ${allWarn}` : '👤 審査員講評を保存しました', allWarn ? 'warn' : 'success');
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = '💾 審査員講評を保存する'; }
        showToast(`保存エラー: ${err?.message || err}`, 'error');
      } finally {
        _compJudgeSubmitting = false;
      }
    });
  }, { wide: true });
}

function openCompNoteEditModal(noteId) {
  const n = (db.competitionNotes || []).find(x => String(x.id) === String(noteId));
  if (!n || !canEditCompNote(n)) return;
  let curTag = n.category_tag || '';
  let curVis = n.visibility === 'advisor_only' ? 'advisor_only' : 'all';
  const isSongRef = String(n.note_type || '') === 'song_reflection';
  const sd = (n.structured_data && typeof n.structured_data === 'object') ? n.structured_data : {};

  openModal(`
    <form id="comp-note-edit-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-extrabold text-slate-900">✏️ ${isSongRef ? '曲別振り返り' : '大会記録メモ'}を編集</h3>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      ${isAdvisor() ? `
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">公開範囲</label>
          <select id="cne-vis" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="all" ${curVis === 'all' ? 'selected' : ''}>🏫 全体公開</option>
            <option value="advisor_only" ${curVis === 'advisor_only' ? 'selected' : ''}>🔒 顧問のみ</option>
          </select>
        </div>
      ` : ''}
      ${isSongRef ? `
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">曲名</label>
          <input id="cne-song-title" type="text" value="${esc(n.song_title || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-rose-800 mb-1">📌 指摘事項</label>
          <textarea id="cne-issues" rows="3" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-rose-200 text-xs leading-relaxed">${esc(sd.issues || '')}</textarea>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-emerald-800 mb-1">🎯 次への課題</label>
          <textarea id="cne-next" rows="3" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-emerald-200 text-xs leading-relaxed">${esc(sd.next_actions || '')}</textarea>
        </div>
      ` : `
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">カテゴリタグ（任意）</label>
          <select id="cne-tag" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
            <option value="">（タグなし）</option>
            ${EVENT_RECORD_TAGS.map(t => `<option value="${esc(t)}" ${curTag === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-600 mb-1">本文</label>
          <textarea id="cne-body" rows="4" required class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(n.body || '')}</textarea>
        </div>
      `}
      <div class="flex gap-2">
        <button type="button" data-close-modal="1" class="flex-1 py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="cne-save" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">保存する</button>
      </div>
    </form>
  `, root => {
    let _noteEditSubmitting = false;
    root.querySelector('#comp-note-edit-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      if (_noteEditSubmitting) return;
      let patch;
      if (isSongRef) {
        const songTitle = (root.querySelector('#cne-song-title')?.value || '').trim();
        const issues = (root.querySelector('#cne-issues')?.value || '').trim();
        const nextActions = (root.querySelector('#cne-next')?.value || '').trim();
        if (!issues && !nextActions) { showToast('指摘事項または次への課題を入力してください', 'warn'); return; }
        const body = [songTitle ? `【${songTitle}】` : '', issues ? `■ 指摘事項\n${issues}` : '', nextActions ? `■ 次への課題\n${nextActions}` : ''].filter(Boolean).join('\n');
        patch = {
          song_title: songTitle,
          ...(songTitle !== String(n.song_title || '').trim() ? { song_id: null } : {}),
          structured_data: { ...sd, issues, next_actions: nextActions },
          body,
          visibility: isAdvisor() && root.querySelector('#cne-vis')?.value === 'advisor_only' ? 'advisor_only' : 'all',
          updated_at: new Date().toISOString()
        };
      } else {
        const body = (root.querySelector('#cne-body')?.value || '').trim();
        if (!body) { showToast('本文を入力してください', 'warn'); return; }
        patch = {
          body,
          category_tag: root.querySelector('#cne-tag')?.value || '',
          visibility: isAdvisor() && root.querySelector('#cne-vis')?.value === 'advisor_only' ? 'advisor_only' : 'all',
          updated_at: new Date().toISOString()
        };
      }
      _noteEditSubmitting = true;
      const btn = root.querySelector('#cne-save');
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        let updRes = await sb.from('competition_notes').update(patch).eq('id', n.id).select('id');
        if (updRes.error && /PGRST204|42703/i.test(`${updRes.error.code || ''} ${updRes.error.message || ''}`) && /note_type|song_id|song_title|structured_data/i.test(String(updRes.error.message || ''))) {
          if (!isSongRef) {
            const legacyPatch = { ...patch };
            delete legacyPatch.note_type;
            delete legacyPatch.song_id;
            delete legacyPatch.song_title;
            delete legacyPatch.structured_data;
            updRes = await sb.from('competition_notes').update(legacyPatch).eq('id', n.id).select('id');
          } else {
            throw new Error('曲別振り返りの更新には DBマイグレーション（v20.144）の適用が必要です');
          }
        }
        assertAffectedRows(updRes, 1, '大会記録メモが見つからないか、更新の権限がありません');
        Object.assign(n, patch);
        closeModal(true);
        renderView();
        showToast('✏️ 大会記録メモを更新しました', 'success');
      } catch (err) {
        _noteEditSubmitting = false;
        if (btn) { btn.disabled = false; btn.textContent = '保存する'; }
        showToast(`更新エラー: ${err?.message || err}`, 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// 4. イベント委譲（1回のみバインド）
// ----------------------------------------------------------------------------

function jumpToEventCardInEventsTab(evId) {
  if (!evId) return;
  ui.selectedEventId = evId;
  ui.showPastEvents = true;
  ui.tab = 'events';
  renderView();
  requestAnimationFrame(() => {
    const card = document.querySelector(`[data-event-card="${CSS.escape(evId)}"]`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/**
 * Phase 2-3: 同一シリーズの過年度講評・スコア横断比較＆AI傾向分析モーダル
 * （閲覧可能なデータのみ表示・AI分析はサーバー側でも advisor_only を再検証し下書き返却のみ）
 */
function openSeriesComparisonModal(eventId) {
  const baseEv = (db.events || []).find(x => x.id === eventId);
  if (!baseEv) return;
  const related = getRelatedPastEvents(baseEv);
  const seriesEvents = [baseEv, ...related]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .slice(-8);
  if (seriesEvents.length < 2) {
    showToast('比較対象の過去回が見つかりません', 'info');
    return;
  }

  const seriesTitle = baseEv.seriesKey || baseEv.name;
  const rows = seriesEvents.map(ev => {
    const rec = getCompRecordForEvent(ev.id);
    const songs = getCombinedSongsForEvent(ev);
    const judges = getCompJudgesForEvent(ev.id);
    const jSum = computeJudgeScoreSummary(judges);
    const evMeta = typeof getEventTypeMeta === 'function' ? getEventTypeMeta(ev) : { hasRanking: true, hasJudgeScores: true };
    const rankText = (evMeta.hasRanking && rec)
      ? (rec.rank_label || (rec.rank_num ? `${rec.rank_num}位` : '') || rec.award_label || '')
      : '';
    let scoreNum = null;
    let scoreMax = null;
    if (rec && rec.total_score !== null && rec.total_score !== undefined && Number.isFinite(Number(rec.total_score))) {
      scoreNum = Number(rec.total_score);
      if (rec.max_score && Number(rec.max_score) > 0) {
        scoreMax = Number(rec.max_score);
      } else if (scoreNum > 100 && judges.length > 0) {
        const sumJudgeMax = judges.reduce((s, j) => s + (Number(j.max_score) > 0 ? Number(j.max_score) : 100), 0);
        if (sumJudgeMax >= scoreNum) scoreMax = sumJudgeMax;
      } else if (scoreNum <= 100) {
        scoreMax = 100;
      }
    } else if (judges.length) {
      const scored = judges.filter(j => j.score !== null && j.score !== undefined && j.score !== '' && Number.isFinite(Number(j.score)));
      if (scored.length) {
        scoreNum = scored.reduce((s, j) => s + Number(j.score), 0) / scored.length;
        const m0 = Number(scored[0]?.max_score);
        scoreMax = (Number.isFinite(m0) && m0 > 0) ? m0 : (scoreNum <= 100 ? 100 : null);
      }
    }
    return { ev, rec, songs, judges, jSum, rankText, scoreNum, scoreMax, isCurrent: ev.id === baseEv.id };
  });

  const hasAnyScore = rows.some(r => r.scoreNum !== null);
  const maxObservedScore = hasAnyScore ? Math.max(...rows.map(r => (r.scoreNum !== null ? Math.max(r.scoreNum, r.scoreMax || 0) : 0)), 100) : 100;

  openModal(`
    <div class="space-y-4">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900">📊 過年度比較・講評横断分析</h3>
          <p class="text-[11px] font-bold text-indigo-700">${esc(seriesTitle)}（全${rows.length}回・古い順）</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold shrink-0">×</button>
      </div>

      ${hasAnyScore ? `
        <section class="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">
          <p class="text-[11px] font-extrabold text-amber-950">📈 スコア・順位推移</p>
          <div class="space-y-2">
            ${rows.map(r => {
              const denom = (r.scoreMax && r.scoreNum !== null && r.scoreMax >= r.scoreNum) ? r.scoreMax : maxObservedScore;
              const pct = r.scoreNum !== null ? Math.max(4, Math.min(100, Math.round((r.scoreNum / (denom || 100)) * 100))) : 0;
              const valLabel = r.scoreNum !== null ? `${Number.isInteger(r.scoreNum) ? r.scoreNum : r.scoreNum.toFixed(1)}点` : '点数なし';
              return `
                <div class="space-y-0.5">
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <span class="font-extrabold ${r.isCurrent ? 'text-indigo-800' : 'text-slate-800'} truncate">
                      ${esc(formatJPDate(r.ev.date))} ${esc(r.ev.name)} ${r.isCurrent ? '（今回）' : ''}
                    </span>
                    <span class="shrink-0 font-extrabold text-slate-700">
                      ${r.rankText ? `<span class="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] mr-1">🏆 ${esc(r.rankText)}</span>` : ''}${esc(valLabel)}
                    </span>
                  </div>
                  <div class="h-2.5 rounded-full bg-white border border-amber-200/80 overflow-hidden">
                    <div class="h-full rounded-full ${r.isCurrent ? 'bg-indigo-600' : 'bg-amber-500'}" style="width:${pct}%"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      ` : ''}

      <section class="p-3 rounded-2xl bg-violet-50/60 border border-violet-200 space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p class="text-[11px] font-extrabold text-violet-950">📊 過年度講評・キーワード傾向 ＆ Muse分析</p>
            <p class="text-[10px] text-violet-800/80">閲覧権限のある過年度講評から頻出キーワード傾向を集計、またはMuseへ詳細分析を依頼できます</p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" id="series-ai-analyze-btn"
              class="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-extrabold shadow-sm transition">
              🔎 キーワード傾向を表示
            </button>
            ${(typeof canEditPartPlan === 'function' && canEditPartPlan()) ? `
              <button type="button" id="series-muse-req-btn"
                class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-violet-50 border border-violet-300 text-violet-900 text-[11px] font-extrabold transition">
                📨 Muse分析を依頼
              </button>
            ` : ''}
          </div>
        </div>
        <div id="series-ai-result" class="hidden space-y-2 pt-1"></div>
      </section>

      <section class="space-y-2">
        <p class="text-[11px] font-extrabold text-slate-700">📋 各回の結果・演奏曲・講評一覧</p>
        <div class="space-y-1.5 pr-0.5">
          ${rows.slice().reverse().map(r => `
            <div class="p-3 rounded-2xl ${r.isCurrent ? 'bg-indigo-50/50 border-indigo-300' : 'bg-white border-slate-200'} border space-y-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-[10px] font-extrabold text-indigo-700">${esc(formatJPDate(r.ev.date))}</span>
                  <span class="text-xs font-extrabold text-slate-900">${esc(r.ev.name)}</span>
                  ${r.rankText ? `<span class="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-extrabold">🏆 ${esc(r.rankText)}</span>` : ''}
                  ${r.jSum ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold">審査員平均 ${esc(r.jSum.avgText)}</span>` : ''}
                </div>
                ${!r.isCurrent ? `<button type="button" data-cmp-jump-ev="${esc(r.ev.id)}" class="text-[10px] font-extrabold text-indigo-600 hover:underline">開く ›</button>` : '<span class="text-[9px] font-extrabold text-indigo-700">表示中</span>'}
              </div>
              ${r.songs.length ? `<div class="text-[11px] text-slate-700"><span class="font-extrabold">🎼 演奏曲:</span> ${r.songs.map(s => esc(`${s.stageLabel ? `[${s.stageLabel}]` : ''}${s.title}`)).join(' / ')}</div>` : ''}
              ${r.rec?.summary ? `<div class="text-[11px] text-slate-700 whitespace-pre-wrap"><span class="font-extrabold">📝 総括:</span> ${esc(r.rec.summary)}</div>` : ''}
              ${r.judges.length ? `
                <div class="space-y-1 pt-1 border-t border-slate-100">
                  ${r.judges.map(j => `
                    <div class="text-[11px] text-slate-700 bg-slate-50 rounded-xl px-2.5 py-1.5">
                      <span class="font-extrabold text-slate-900">👤 ${esc(j.judge_name || '審査員')}</span>
                      ${formatScoreDisplay(j.score, j.max_score) ? `<span class="ml-1 text-violet-800 font-bold">${esc(formatScoreDisplay(j.score, j.max_score))}</span>` : ''}
                      ${j.grade_label ? `<span class="ml-1 text-amber-800 font-bold">[${esc(j.grade_label)}]</span>` : ''}
                      ${j.critique_text ? `<p class="mt-0.5 text-[11px] text-slate-700 whitespace-pre-wrap">${esc(j.critique_text)}</p>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : '<p class="text-[10px] text-slate-500">公開中の審査員講評なし</p>'}
            </div>
          `).join('')}
        </div>
      </section>
    </div>
  `, root => {
    root.querySelectorAll('[data-cmp-jump-ev]').forEach(b => b.addEventListener('click', () => {
      closeModal();
      jumpToEventCardInEventsTab(b.dataset.cmpJumpEv);
    }));

    const btn = root.querySelector('#series-ai-analyze-btn');
    const museBtn = root.querySelector('#series-muse-req-btn');
    const resBox = root.querySelector('#series-ai-result');

    museBtn?.addEventListener('click', async () => {
      if (typeof enqueueMuseTaskRequest !== 'function') return;
      museBtn.disabled = true;
      museBtn.textContent = '送信中…';
      try {
        const r = await enqueueMuseTaskRequest('analyze_competition', {
          eventIds: seriesEvents.map(e => e.id),
          cooldownMs: 4000
        });
        if (!r.ok) {
          showToast(r.error || 'Museへの分析依頼に失敗しました', 'warn');
          return;
        }
        showToast(
          r.data?.reused
            ? '📨 すでに同じシリーズのMuse分析を依頼中です'
            : '📨 Museに過年度傾向分析を依頼しました（完了すると顧問のMuse連携画面へ届きます）',
          'success'
        );
      } finally {
        museBtn.disabled = false;
        museBtn.textContent = '📨 Muse分析を依頼';
      }
    });

    btn?.addEventListener('click', () => {
      const awardLines = rows
        .filter(r => r.rankText || r.jSum?.avgText)
        .map(r => `${String(r.ev.date || '').slice(0, 4)}年: ${[r.rankText, r.jSum?.avgText ? `平均${r.jSum.avgText}` : ''].filter(Boolean).join(' / ')}`);

      const allText = rows.map(r => [
        r.rec?.summary || '',
        ...r.judges.map(j => j.critique_text || '')
      ].join('\n')).join('\n');

      const topicDefs = [
        { label: '発声・響き・共鳴', posRe: /(響き|共鳴|伸び|豊か|自然|柔らかい|美しい声)/, issueRe: /(喉|硬い|押す|浅い|高音|換声点|支え)/, action: '換声点前後の脱力と深いブレス支えを基礎発声で統一する' },
        { label: '音程・ハーモニー', posRe: /(ハーモニー|和音|純正|透明|溶け合)/, issueRe: /(ピッチ|音程|ぶら下が|上ず|縦の和音|バランス)/, action: 'カデンツ・アカペラ和音練習でバス基準の純正な響きを揃える' },
        { label: '言葉・ディクション', posRe: /(言葉|歌詞|明瞭|伝わる|丁寧な発音)/, issueRe: /(子音|母音|滑舌|聞き取り|語尾|発音)/, action: '子音の立ち上がりと母音の響き位置をパート横断で統一する' },
        { label: 'リズム・アンサンブル', posRe: /(推進力|一体感|テンポ感|揃っ)/, issueRe: /(縦が|ずれ|重たく|遅れ|ブレス位置|アタック)/, action: 'フレーズ頭のアタックとブレスタイミングを録音で客観チェックする' },
        { label: '表現・音楽づくり', posRe: /(表現|ドラマ|構成|ダイナミクス|説得力|感動)/, issueRe: /(単調|平坦|強弱|フレーズ感|対比|クライマックス)/, action: '曲全体のダイナミクス設計とフレーズの頂点を楽譜上で共有する' }
      ];

      const strengths = [];
      const recurringIssues = [];
      const nextActions = [];
      topicDefs.forEach(tp => {
        if (tp.posRe.test(allText)) strengths.push(`${tp.label}に関する好評価が見られます`);
        if (tp.issueRe.test(allText)) {
          recurringIssues.push(`${tp.label}に関する改善指摘が見られます`);
          nextActions.push(tp.action);
        }
      });

      const a = {
        overview: `${seriesTitle}の全${rows.length}回分（講評公開${rows.reduce((s, r) => s + r.judges.length, 0)}件）を集計しました。`,
        score_trend_note: awardLines.length ? awardLines.join(' → ') : '記録済みの賞・点数データはまだありません。',
        strengths,
        recurring_issues: recurringIssues,
        next_actions: nextActions
      };

      const plainReport = [
        `【${seriesTitle} 過年度傾向まとめ】`,
        `■ 全体概要\n${a.overview}`,
        `■ 結果・点数推移\n${a.score_trend_note}`,
        a.strengths.length ? `■ 評価されている強み\n${a.strengths.map(s => `・${s}`).join('\n')}` : '',
        a.recurring_issues.length ? `■ 指摘されている課題傾向\n${a.recurring_issues.map(s => `・${s}`).join('\n')}` : '',
        a.next_actions.length ? `■ 次回に向けたアクション案\n${a.next_actions.map(s => `・${s}`).join('\n')}` : ''
      ].filter(Boolean).join('\n\n');

      if (resBox) {
        resBox.innerHTML = `
          <div class="p-3 rounded-xl bg-white border border-violet-200 space-y-2 text-xs text-slate-800">
            <p class="leading-relaxed whitespace-pre-wrap">${esc(a.overview)}</p>
            <p class="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">📈 ${esc(a.score_trend_note)}</p>
            ${a.strengths.length ? `<div><p class="text-[10px] font-extrabold text-emerald-800 mb-0.5">✅ 強み・評価キーワード</p><ul class="list-disc pl-4 space-y-0.5 text-[11px]">${a.strengths.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
            ${a.recurring_issues.length ? `<div><p class="text-[10px] font-extrabold text-rose-800 mb-0.5">⚠️ 課題キーワード</p><ul class="list-disc pl-4 space-y-0.5 text-[11px]">${a.recurring_issues.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
            ${a.next_actions.length ? `<div><p class="text-[10px] font-extrabold text-indigo-800 mb-0.5">🎯 次回への提案</p><ul class="list-disc pl-4 space-y-0.5 text-[11px]">${a.next_actions.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
            <div class="pt-1 flex justify-end">
              <button type="button" id="series-ai-copy-btn" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold">📋 まとめテキストをコピー</button>
            </div>
          </div>
        `;
        resBox.classList.remove('hidden');
        resBox.querySelector('#series-ai-copy-btn')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(plainReport);
            showToast('📋 まとめテキストをコピーしました', 'success');
          } catch (_) {
            showToast('コピーに失敗しました', 'warn');
          }
        });
      }
    });
  }, { wide: true });
}

let evRecordsDelegatedBound = false;
function bindEventRecordDelegatedEvents() {
  if (evRecordsDelegatedBound) return;
  evRecordsDelegatedBound = true;

  document.addEventListener('input', e => {
    const bodyTa = e.target.closest?.('[data-comp-note-body]');
    if (bodyTa) {
      const evId = bodyTa.dataset.compNoteBody;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      ui.evNoteDrafts[evId] = { ...(ui.evNoteDrafts[evId] || { tag: '', scope: 'all', files: [], noteType: 'general' }), body: bodyTa.value };
      return;
    }
    const songTitleIn = e.target.closest?.('[data-comp-note-song-title]');
    if (songTitleIn) {
      const evId = songTitleIn.dataset.compNoteSongTitle;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      ui.evNoteDrafts[evId] = { ...(ui.evNoteDrafts[evId] || { tag: '', scope: 'all', files: [], noteType: 'song_reflection' }), songId: '', songTitle: songTitleIn.value };
      return;
    }
    const issuesTa = e.target.closest?.('[data-comp-note-issues]');
    if (issuesTa) {
      const evId = issuesTa.dataset.compNoteIssues;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      ui.evNoteDrafts[evId] = { ...(ui.evNoteDrafts[evId] || { tag: '', scope: 'all', files: [], noteType: 'song_reflection' }), issues: issuesTa.value };
      return;
    }
    const nextTa = e.target.closest?.('[data-comp-note-next]');
    if (nextTa) {
      const evId = nextTa.dataset.compNoteNext;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      ui.evNoteDrafts[evId] = { ...(ui.evNoteDrafts[evId] || { tag: '', scope: 'all', files: [], noteType: 'song_reflection' }), nextActions: nextTa.value };
    }
  });

  document.addEventListener('change', e => {
    const fileInp = e.target.closest?.('[data-comp-note-files]');
    if (!fileInp) return;
    const evId = fileInp.dataset.compNoteFiles;
    const files = Array.from(fileInp.files || []);
    fileInp.value = '';
    if (!files.length) return;
    ui.evNoteDrafts = ui.evNoteDrafts || {};
    const cur = ui.evNoteDrafts[evId] || { body: '', tag: '', scope: 'all', files: [] };
    const nextFiles = Array.isArray(cur.files) ? [...cur.files] : [];
    for (const f of files) {
      if (nextFiles.length >= COMP_ATTACHMENT_MAX_FILES) {
        showToast('添付ファイルは最大5件までです', 'warn');
        break;
      }
      const err = validatePrivateAttachmentFile(f);
      if (err) { showToast(err, 'warn'); continue; }
      nextFiles.push(f);
    }
    ui.evNoteDrafts[evId] = { ...cur, files: nextFiles };
    renderView();
  });

  document.addEventListener('click', async e => {
    // 楽曲DBからの過去本番逆引きジャンプ
    const repEvBtn = e.target.closest?.('[data-rep-open-event]');
    if (repEvBtn) {
      e.stopPropagation();
      jumpToEventCardInEventsTab(repEvBtn.dataset.repOpenEvent);
      return;
    }

    // 過去大会リンクジャンプ
    const jumpPastBtn = e.target.closest?.('[data-ev-jump-past]');
    if (jumpPastBtn) {
      jumpToEventCardInEventsTab(jumpPastBtn.dataset.evJumpPast);
      return;
    }

    // 過年度比較・AI分析モーダル
    const cmpBtn = e.target.closest?.('[data-ev-series-compare]');
    if (cmpBtn) {
      openSeriesComparisonModal(cmpBtn.dataset.evSeriesCompare);
      return;
    }

    // 添付ファイル署名付きURLプレビュー
    const compAttBtn = e.target.closest?.('[data-open-comp-att]');
    if (compAttBtn) {
      e.stopPropagation();
      const att = (db.competitionAttachments || []).find(a => String(a.id) === String(compAttBtn.dataset.openCompAtt));
      if (att && typeof openPrivateAttachmentViewer === 'function') openPrivateAttachmentViewer(att);
      return;
    }

    // セクションA：大会結果 編集・削除
    const recEdit = e.target.closest?.('[data-comp-rec-edit]');
    if (recEdit) { openCompRecordModal(recEdit.dataset.compRecEdit); return; }

    const recDel = e.target.closest?.('[data-comp-rec-del]');
    if (recDel) {
      const id = recDel.dataset.compRecDel;
      const r = (db.competitionRecords || []).find(x => String(x.id) === String(id));
      if (!r || !canEditCompRecord(r)) return;
      const ok = await openConfirmDialog({ title: '🗑️ 大会結果の削除', message: 'この大会結果と全体添付ファイルを削除しますか？', confirmLabel: '削除する', tone: 'danger' });
      if (!ok) return;
      recDel.disabled = true;
      try {
        await deleteCompetitionItemAtomic('record', r.id);
        renderView();
        showToast('🗑️ 大会結果を削除しました', 'info');
      } catch (err) {
        recDel.disabled = false;
        showToast(`削除エラー: ${err?.message || err}`, 'error');
      }
      return;
    }

    // セクションC：審査員 追加・編集・削除
    const jAdd = e.target.closest?.('[data-comp-judge-add]');
    if (jAdd) { openCompJudgeModal(jAdd.dataset.compJudgeAdd); return; }

    const jEdit = e.target.closest?.('[data-comp-judge-edit]');
    if (jEdit) {
      const j = (db.competitionJudges || []).find(x => String(x.id) === String(jEdit.dataset.compJudgeEdit));
      if (j) openCompJudgeModal(j.event_id, j.id);
      return;
    }

    const jDel = e.target.closest?.('[data-comp-judge-del]');
    if (jDel) {
      const id = jDel.dataset.compJudgeDel;
      const j = (db.competitionJudges || []).find(x => String(x.id) === String(id));
      if (!j || !canEditCompJudges()) return;
      const ok = await openConfirmDialog({ title: '🗑️ 審査員講評の削除', message: `審査員「${j.judge_name || ''}」の講評とスキャンを削除しますか？`, confirmLabel: '削除する', tone: 'danger' });
      if (!ok) return;
      jDel.disabled = true;
      try {
        await deleteCompetitionItemAtomic('judge', j.id);
        renderView();
        showToast('🗑️ 審査員講評を削除しました', 'info');
      } catch (err) {
        jDel.disabled = false;
        showToast(`削除エラー: ${err?.message || err}`, 'error');
      }
      return;
    }

    // セクションD：タイムラインフィルタ・直接メモ操作
    const tlBtn = e.target.closest?.('[data-comp-tl-filter]');
    if (tlBtn) {
      const [evId, f] = String(tlBtn.dataset.compTlFilter || '').split(':');
      if (!evId) return;
      ui.evTimelineFilters = ui.evTimelineFilters || {};
      ui.evTimelineFilters[evId] = f || 'all';
      renderView();
      return;
    }

    const typeBtn = e.target.closest?.('[data-comp-note-type]');
    if (typeBtn) {
      const rawTypeAttr = String(typeBtn.dataset.compNoteType || '');
      const sepIdx = rawTypeAttr.lastIndexOf(':');
      const evId = sepIdx >= 0 ? rawTypeAttr.slice(0, sepIdx) : '';
      const nType = sepIdx >= 0 ? rawTypeAttr.slice(sepIdx + 1) : '';
      if (!evId || !COMP_NOTE_TYPE_META[nType]) return;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      const cur = ui.evNoteDrafts[evId] || { body: '', tag: '', scope: 'all', files: [], noteType: 'general', songId: '', songTitle: '', issues: '', nextActions: '' };
      ui.evNoteDrafts[evId] = {
        ...cur,
        noteType: nType,
        scope: (nType === 'critique_pdf' || nType === 'message_card_pdf') ? 'all' : cur.scope
      };
      renderView();
      return;
    }

    const scopeBtn = e.target.closest?.('[data-comp-note-scope]');
    if (scopeBtn) {
      const [evId, sc] = String(scopeBtn.dataset.compNoteScope || '').split(':');
      if (!evId) return;
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      const cur = ui.evNoteDrafts[evId] || { body: '', tag: '', scope: 'all', files: [] };
      ui.evNoteDrafts[evId] = { ...cur, scope: (sc === 'advisor_only' && isAdvisor()) ? 'advisor_only' : 'all' };
      renderView();
      return;
    }

    const tagBtn = e.target.closest?.('[data-comp-note-tag]');
    if (tagBtn) {
      const raw = String(tagBtn.dataset.compNoteTag || '');
      const sep = raw.indexOf(':');
      if (sep < 0) return;
      const evId = raw.slice(0, sep);
      const tag = raw.slice(sep + 1);
      ui.evNoteDrafts = ui.evNoteDrafts || {};
      const cur = ui.evNoteDrafts[evId] || { body: '', tag: '', scope: 'all', files: [] };
      ui.evNoteDrafts[evId] = { ...cur, tag: cur.tag === tag ? '' : tag };
      renderView();
      return;
    }

    const fileDelBtn = e.target.closest?.('[data-comp-note-file-del]');
    if (fileDelBtn) {
      const [evId, idxStr] = String(fileDelBtn.dataset.compNoteFileDel || '').split(':');
      if (ui.evNoteDrafts?.[evId]?.files) {
        ui.evNoteDrafts[evId].files.splice(Number(idxStr), 1);
        renderView();
      }
      return;
    }

    const noteEdit = e.target.closest?.('[data-comp-note-edit]');
    if (noteEdit) { openCompNoteEditModal(noteEdit.dataset.compNoteEdit); return; }

    const noteDel = e.target.closest?.('[data-comp-note-del]');
    if (noteDel) {
      const id = noteDel.dataset.compNoteDel;
      const n = (db.competitionNotes || []).find(x => String(x.id) === String(id));
      if (!n || !canEditCompNote(n)) return;
      const ok = await openConfirmDialog({ title: '🗑️ 大会記録メモの削除', message: 'この大会記録メモを削除しますか？', confirmLabel: '削除する', tone: 'danger' });
      if (!ok) return;
      noteDel.disabled = true;
      try {
        await deleteCompetitionItemAtomic('note', n.id);
        renderView();
        showToast('🗑️ 大会記録メモを削除しました', 'info');
      } catch (err) {
        noteDel.disabled = false;
        showToast(`削除エラー: ${err?.message || err}`, 'error');
      }
      return;
    }

    const openVoicesBtn = e.target.closest?.('[data-ev-open-voices]');
    if (openVoicesBtn) {
      ui.voicesEventId = openVoicesBtn.dataset.evOpenVoices || '';
      ui.voicesEventFilter = openVoicesBtn.dataset.evOpenVoices || '';
      ui.voicesPerspective = 'event';
      ui.tab = 'voices';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
  });

  // クイック本番形式切替（本番カード内ヘッダー）
  document.addEventListener('change', async e => {
    const typeSel = e.target.closest?.('[data-ev-quick-type]');
    if (!typeSel) return;
    const evId = typeSel.dataset.evQuickType;
    const nextType = String(typeSel.value || '').trim();
    if (!evId || !['competition', 'festival', 'concert'].includes(nextType)) return;
    if (typeof canManageEvents !== 'function' || !canManageEvents()) return;
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    typeSel.disabled = true;
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const nowIso = new Date().toISOString();
      const updRes = await sb
        .from('choir_events')
        .update({ event_type: nextType, updated_at: nowIso })
        .eq('id', evId)
        .select('id');
      assertAffectedRows(updRes, 1, '本番予定が見つからないか、更新権限がありません');
      db.events = (db.events || []).map(ev => ev.id === evId ? { ...ev, eventType: nextType } : ev);
      const meta = typeof getEventTypeMeta === 'function' ? getEventTypeMeta(nextType) : { icon: '🎤', shortLabel: nextType };
      renderView();
      showToast(`${meta.icon} 本番形式を「${meta.shortLabel}」に切り替えました`, 'success');
    } catch (err) {
      typeSel.disabled = false;
      showToast(`形式変更エラー: ${err?.message || err}`, 'error');
      renderView();
    }
  });

  // 曲別振り返り：登録曲セレクト連携
  document.addEventListener('change', e => {
    const songSel = e.target.closest?.('[data-comp-note-song]');
    if (!songSel) return;
    const evId = songSel.dataset.compNoteSong;
    if (!evId) return;
    const val = String(songSel.value || '');
    ui.evNoteDrafts = ui.evNoteDrafts || {};
    const cur = ui.evNoteDrafts[evId] || { body: '', tag: '', scope: 'all', files: [], noteType: 'song_reflection', songId: '', songTitle: '', issues: '', nextActions: '' };
    if (!val) {
      ui.evNoteDrafts[evId] = { ...cur, songId: '', songTitle: '' };
    } else if (val.startsWith('id:')) {
      const sep = val.indexOf('::');
      ui.evNoteDrafts[evId] = { ...cur, songId: val.slice(3, sep), songTitle: val.slice(sep + 2) };
    } else if (val.startsWith('t::')) {
      ui.evNoteDrafts[evId] = { ...cur, songId: '', songTitle: val.slice(3) };
    } else {
      const sep = val.indexOf('::');
      ui.evNoteDrafts[evId] = { ...cur, songId: '', songTitle: sep >= 0 ? val.slice(sep + 2) : val };
    }
    const titleInp = document.querySelector(`[data-comp-note-song-title="${CSS.escape(evId)}"]`);
    if (titleInp) titleInp.value = ui.evNoteDrafts[evId].songTitle || '';
  });

  // 直接メモ投稿フォーム送信
  document.addEventListener('submit', async e => {
    const form = e.target.closest?.('[data-comp-note-form]');
    if (!form) return;
    e.preventDefault();
    const evId = form.dataset.compNoteForm;
    if (!evId || !sb || !profile?.is_approved) return;
    const draft = (ui.evNoteDrafts && ui.evNoteDrafts[evId]) || { body: '', tag: '', scope: 'all', files: [], noteType: 'general', songId: '', songTitle: '', issues: '', nextActions: '' };
    const noteType = COMP_NOTE_TYPE_META[draft.noteType] ? draft.noteType : 'general';
    const isSongRef = noteType === 'song_reflection';
    const ta = form.querySelector(`[data-comp-note-body="${CSS.escape(evId)}"]`);
    const issuesEl = form.querySelector(`[data-comp-note-issues="${CSS.escape(evId)}"]`);
    const nextEl = form.querySelector(`[data-comp-note-next="${CSS.escape(evId)}"]`);
    const sTitleEl = form.querySelector(`[data-comp-note-song-title="${CSS.escape(evId)}"]`);
    const issues = isSongRef ? String(issuesEl ? issuesEl.value : draft.issues || '').trim() : '';
    const nextActions = isSongRef ? String(nextEl ? nextEl.value : draft.nextActions || '').trim() : '';
    const songTitle = isSongRef ? String(sTitleEl ? sTitleEl.value : draft.songTitle || '').trim() : '';
    const songId = isSongRef ? (String(draft.songId || '').trim() || null) : null;
    const rawBody = isSongRef
      ? [songTitle ? `【${songTitle}】` : '', issues ? `■ 指摘事項\n${issues}` : '', nextActions ? `■ 次への課題\n${nextActions}` : ''].filter(Boolean).join('\n')
      : String(ta ? ta.value : draft.body || '').trim();
    const files = Array.isArray(draft.files) ? [...draft.files] : [];
    if ((isSongRef ? (!issues && !nextActions) : !rawBody) && !files.length) {
      showToast(isSongRef ? '指摘事項または次への課題を入力してください' : 'メモ本文または添付ファイルを入力してください', 'warn');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    try {
      const visibility = (isAdvisor() && draft.scope === 'advisor_only') ? 'advisor_only' : 'all';
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const insertPayload = {
        event_id: evId,
        category_tag: draft.tag || '',
        note_type: noteType,
        song_id: songId,
        song_title: songTitle,
        structured_data: isSongRef ? { issues, next_actions: nextActions } : {},
        body: rawBody || `📎 ${files.map(f => f.name).join(' / ').slice(0, 120)}`,
        visibility,
        author_id: currentUser?.id || null,
        author_name: profile?.nickname || '部員'
      };
      let { data, error } = await sb
        .from('competition_notes')
        .insert(insertPayload)
        .select('*')
        .single();
      if (error && /PGRST204|42703/i.test(`${error.code || ''} ${error.message || ''}`) && /note_type|song_id|song_title|structured_data/i.test(String(error.message || ''))) {
        if (noteType === 'general') {
          const legacyPayload = { ...insertPayload };
          delete legacyPayload.note_type;
          delete legacyPayload.song_id;
          delete legacyPayload.song_title;
          delete legacyPayload.structured_data;
          ({ data, error } = await sb
            .from('competition_notes')
            .insert(legacyPayload)
            .select('*')
            .single());
        } else {
          throw new Error('講評PDF・曲別振り返りの投稿には DBマイグレーション（v20.144）の適用が必要です');
        }
      }
      if (error) throw new Error(error.message);

      const { warn } = await uploadCompAttachmentsBatch(evId, 'note', data.id, files);
      db.competitionNotes = [data, ...(db.competitionNotes || [])];
      if (ui.evNoteDrafts) ui.evNoteDrafts[evId] = { body: '', tag: '', scope: 'all', files: [], noteType: 'general', songId: '', songTitle: '', issues: '', nextActions: '' };
      try { localStorage.removeItem(`choirlog_draft_evnote_${evId}`); } catch (_) {}
      renderView();
      const doneMsg = isSongRef
        ? '🎼 曲別振り返りを投稿しました'
        : (noteType === 'critique_pdf'
            ? '📄 講評カードPDFを投稿しました'
            : (noteType === 'message_card_pdf'
                ? '💌 生徒メッセージカードPDFを投稿しました'
                : (visibility === 'advisor_only' ? '🔒 顧問のみでメモを保存しました' : '✅ 大会記録メモを保存しました')));
      showToast(warn ? `記録は保存しましたが添付エラー: ${warn}` : doneMsg, warn ? 'warn' : 'success');
    } catch (err) {
      if (btn) { btn.disabled = false; btn.textContent = isSongRef ? '曲別振り返りを投稿' : (noteType === 'general' ? 'メモを保存' : 'PDFを全体公開投稿'); }
      showToast(`保存エラー: ${err?.message || err}`, 'error');
    }
  });
}

bindEventRecordDelegatedEvents();

if (typeof window !== 'undefined') {
  window.isKobunrenEvent = isKobunrenEvent;
}
if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    isKobunrenEvent,
    COMP_NOTE_TYPE_META
  });
}

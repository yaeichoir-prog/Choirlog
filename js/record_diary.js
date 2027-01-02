/** ChoirLog Record, Voices & Diary Search Module */
// ============================================================================
// ChoirLog 機能モジュール：つぶやく・録音 / みんなのつぶやき / 練習日誌・過去検索 [v18]
// ============================================================================
// 配置先：js/record_diary.js
// ============================================================================

window.ChoirViews = window.ChoirViews || {};

// Googleドライブ（GAS経由Base64送信）の安全なファイルサイズ上限（25MB）
const MAX_DRIVE_UPLOAD_BYTES = 25 * 1024 * 1024;
// 音楽室・ホール等の弱電波環境でも高速送信＆長時間録音できるよう最適化した音声ビットレート（64kbps ≒ 約0.48MB/分）
const TARGET_AUDIO_BITS_PER_SEC = 64000;
const REC_BACKUP_DB_NAME = 'choirlog_rec_backup_db';
const REC_BACKUP_DB_VERSION = 2;
const REC_BACKUP_STORE = 'pending_recordings';
const REC_BACKUP_CHUNK_STORE = 'pending_recording_chunks';
const REC_BACKUP_LEGACY_KEY = 'latest';
const MAX_REC_BACKUP_ENTRIES = 8;
const LIVE_REC_CHUNK_FLUSH_INTERVAL_CHUNKS = 5;

let _liveRecState = null;
let _storagePersistRequested = false;

async function ensurePersistentRecStorage() {
  if (_storagePersistRequested) return Boolean(ui.recStoragePersisted);
  _storagePersistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        const already = await navigator.storage.persisted();
        if (already) {
          ui.recStoragePersisted = true;
          return true;
        }
      }
      if (typeof navigator.storage.persist === 'function') {
        const granted = await navigator.storage.persist();
        ui.recStoragePersisted = Boolean(granted);
        return Boolean(granted);
      }
    }
  } catch (_) {}
  ui.recStoragePersisted = false;
  return false;
}

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function formatRecDurationMMSS(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatLiveRecEstimateText(sec, liveBytes = 0) {
  const est = Math.max(Number(liveBytes) || 0, Math.round((Number(sec) || 0) * (TARGET_AUDIO_BITS_PER_SEC / 8)));
  return est > 0 ? `約${formatBytesShort(est)}` : '0KB';
}

function updateLiveRecordingDomIndicators() {
  const sec = Number(ui.recSeconds) || 0;
  const mmss = formatRecDurationMMSS(sec);
  const sizeTxt = formatLiveRecEstimateText(sec, ui.recLiveBytes);
  const paused = Boolean(ui.isRecPaused);
  const backupHint = ui.recLastBackupStatus === 'failed'
    ? '・⚠️自動保護不可'
    : (ui.recLastBackupStatus === 'saved' ? '・💾自動保護中' : '');

  const statusEl = document.getElementById('rec-live-status-text');
  if (statusEl) {
    statusEl.textContent = paused
      ? `⏸ 一時停止中 ${mmss}（${sizeTxt}${backupHint}）`
      : `🔴 録音中 ${mmss}（${sizeTxt}${backupHint}）`;
  }
  const pauseBtn = document.getElementById('mic-pause-btn');
  if (pauseBtn) {
    pauseBtn.textContent = paused ? '▶ 再開' : '⏸ 一時停止';
  }
  const stopBtn = document.getElementById('mic-rec-btn');
  if (stopBtn && ui.isRecording) {
    stopBtn.textContent = `⏹️ 停止 (${mmss})`;
  }

  const bar = document.getElementById('floating-rec-bar');
  if (!bar) return;
  if (!ui.isRecording || ui.tab === 'record') {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const fText = document.getElementById('floating-rec-status');
  const fPause = document.getElementById('floating-rec-pause-btn');
  if (fText) {
    fText.textContent = paused
      ? `⏸ 録音一時停止中 ${mmss} (${sizeTxt})`
      : `🔴 録音中 ${mmss} (${sizeTxt})`;
  }
  if (fPause) {
    fPause.textContent = paused ? '▶ 再開' : '⏸ 一時停止';
  }
  // ボトムナビ「つぶやく」アイコンに未送信録音ドットを表示（#161）
  document.querySelectorAll('.nav-btn[data-nav="record"]').forEach(navBtn => {
    let dot = navBtn.querySelector('.rec-unsent-dot');
    const shouldShow = Boolean(ui.recBlob && !ui.isRecording);
    if (shouldShow && !dot) {
      navBtn.classList.add('relative');
      dot = document.createElement('span');
      dot.className = 'rec-unsent-dot absolute top-1 right-2 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white';
      dot.setAttribute('aria-label', '未送信の録音あり');
      navBtn.appendChild(dot);
    } else if (!shouldShow && dot) {
      dot.remove();
    }
  });
}

function computeRecSeconds() {
  if (!ui.recStartedAtMs) return Number(ui.recSeconds) || 0;
  const end = ui.isRecPaused && ui.recPausedAtMs ? ui.recPausedAtMs : Date.now();
  return Math.max(0, Math.floor((end - ui.recStartedAtMs - (Number(ui.recPausedAccumMs) || 0)) / 1000));
}

function togglePauseActiveRecording() {
  const mr = ui.mediaRecorder;
  if (!ui.isRecording || !mr) return;
  try {
    if (mr.state === 'recording' && typeof mr.pause === 'function') {
      mr.pause();
      ui.isRecPaused = true;
      ui.recPausedAtMs = Date.now();
    } else if (mr.state === 'paused' && typeof mr.resume === 'function') {
      mr.resume();
      if (ui.recPausedAtMs) {
        ui.recPausedAccumMs = (Number(ui.recPausedAccumMs) || 0) + Math.max(0, Date.now() - ui.recPausedAtMs);
      }
      ui.recPausedAtMs = 0;
      ui.isRecPaused = false;
    }
  } catch (_) {}
  ui.recSeconds = computeRecSeconds();
  updateLiveRecordingDomIndicators();
  if (ui.tab === 'record') {
    syncRecordDraftFromDOM();
    renderView();
  }
}

function stopActiveRecording() {
  if (!ui.isRecording && !ui.recStream && !ui.mediaRecorder) return;
  if (ui.tab === 'record') syncRecordDraftFromDOM();
  clearInterval(ui.recTimer);
  ui.recTimer = null;
  ui.isRecording = false;
  ui.isRecPaused = false;
  updateLiveRecordingDomIndicators();
  const cleanupStream = () => {
    if (ui.recStream) {
      try { ui.recStream.getTracks().forEach(t => t.stop()); } catch (_) {}
      ui.recStream = null;
    }
  };
  try {
    if (ui.mediaRecorder && ui.mediaRecorder.state !== 'inactive') {
      ui.mediaRecorder.stop();
    } else {
      cleanupStream();
      ui.mediaRecorder = null;
      if (ui.tab === 'record') renderView();
    }
  } catch (_) {
    cleanupStream();
    ui.mediaRecorder = null;
    if (ui.tab === 'record') renderView();
  }
}

window.updateFloatingRecBar = updateLiveRecordingDomIndicators;

if (!window._choirFloatingRecBound) {
  window._choirFloatingRecBound = true;
  document.addEventListener('click', e => {
    if (e.target.closest?.('#floating-rec-jump-btn')) {
      ui.tab = 'record';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (e.target.closest?.('#floating-rec-pause-btn')) {
      togglePauseActiveRecording();
      return;
    }
    if (e.target.closest?.('#floating-rec-stop-btn')) {
      stopActiveRecording();
    }
  });
}

function createOptimizedMediaRecorder(stream, preferred) {
  const tryOpts = [];
  if (preferred?.mimeType) {
    tryOpts.push({ mimeType: preferred.mimeType, audioBitsPerSecond: TARGET_AUDIO_BITS_PER_SEC });
    tryOpts.push({ mimeType: preferred.mimeType });
  }
  tryOpts.push({ audioBitsPerSecond: TARGET_AUDIO_BITS_PER_SEC });
  for (const opt of tryOpts) {
    try {
      return new MediaRecorder(stream, opt);
    } catch (_) {}
  }
  return new MediaRecorder(stream);
}

function openRecBackupIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(REC_BACKUP_DB_NAME, REC_BACKUP_DB_VERSION);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(REC_BACKUP_STORE)) {
          idb.createObjectStore(REC_BACKUP_STORE);
        }
        if (!idb.objectStoreNames.contains(REC_BACKUP_CHUNK_STORE)) {
          idb.createObjectStore(REC_BACKUP_CHUNK_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

function makeRecBackupChunkRange(sessionId) {
  return IDBKeyRange.bound([String(sessionId), 0], [String(sessionId), Number.MAX_SAFE_INTEGER]);
}

function hasRecChunkStore(idb) {
  return Boolean(idb && idb.objectStoreNames && idb.objectStoreNames.contains(REC_BACKUP_CHUNK_STORE));
}

async function loadRecBackupBlobFromIDB(idb, key, record) {
  if (record?.blob) return record.blob;
  if (Array.isArray(record?.chunks) && record.chunks.length) {
    return new Blob(record.chunks, { type: record.mimeType || 'audio/webm' });
  }
  if (!hasRecChunkStore(idb)) return null;
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(REC_BACKUP_CHUNK_STORE, 'readonly');
    const st = tx.objectStore(REC_BACKUP_CHUNK_STORE);
    const req = st.getAll(makeRecBackupChunkRange(key));
    req.onsuccess = () => {
      const chunks = Array.isArray(req.result) ? req.result.filter(Boolean) : [];
      resolve(chunks.length ? new Blob(chunks, { type: record?.mimeType || 'audio/webm' }) : null);
    };
    req.onerror = () => reject(req.error);
  });
}

function makeRecBackupSummary(id, rec) {
  const blobSize = Number(rec?.size || rec?.blob?.size || 0);
  return {
    id: String(id),
    size: blobSize,
    ext: String(rec?.ext || 'webm'),
    mimeType: String(rec?.mimeType || rec?.blob?.type || 'audio/webm'),
    savedAt: String(rec?.savedAt || ''),
    durationSec: Number(rec?.durationSec) || 0,
    isPartialLive: Boolean(rec?.isPartialLive),
    draftRaw: String(rec?.draftRaw || ''),
    practiceDate: String(rec?.practiceDate || '')
  };
}

function buildRecBackupPayload(blob, sessionId, meta = {}) {
  return {
    id: sessionId,
    blob,
    mimeType: meta.mimeType || blob?.type || 'audio/webm',
    ext: meta.ext || 'webm',
    size: blob?.size || 0,
    durationSec: Number(meta.durationSec ?? ui.recSeconds ?? 0) || 0,
    isPartialLive: Boolean(meta.isPartialLive),
    practiceDate: meta.practiceDate ?? ui.recPracticeDate ?? (typeof getTodayISO === 'function' ? getTodayISO() : ''),
    draftRaw: meta.draftRaw ?? ui.recDraftRaw ?? '',
    draftSection: meta.draftSection ?? ui.recDraftSection ?? '',
    draftScope: meta.draftScope ?? ui.recDraftScope ?? 'auto',
    eventScope: meta.eventScope ?? ui.recEventScope ?? 'all',
    linkedEventId: meta.linkedEventId ?? ui.recLinkedEventId ?? '',
    venueId: meta.venueId ?? ui.recVenueId ?? '',
    recordTargets: Array.isArray(meta.recordTargets) ? [...meta.recordTargets] : [...(ui.recordTargets || [])],
    savedAt: new Date().toISOString()
  };
}

async function readAllRecBackupsFromIDB(idb, { includeBlobs = false } = {}) {
  return new Promise((resolve, reject) => {
    const entries = [];
    const tx = idb.transaction(REC_BACKUP_STORE, 'readonly');
    const store = tx.objectStore(REC_BACKUP_STORE);
    const req = store.openCursor();
    req.onsuccess = e => {
      const cursor = e.target.result;
      if (!cursor) return;
      const key = String(cursor.key || '');
      const val = cursor.value;
      if (val && (val.blob || (Array.isArray(val.chunks) && val.chunks.length) || val.chunked === true)) {
        const blob = val.blob || ((includeBlobs && Array.isArray(val.chunks) && val.chunks.length)
          ? new Blob(val.chunks, { type: val.mimeType || 'audio/webm' })
          : null);
        const size = Number(val.size || blob?.size || 0);
        entries.push({ key, record: { ...val, id: key, blob, size } });
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(entries);
    tx.onerror = () => reject(tx.error);
  });
}

async function syncRecBackupsStateFromIDB(existingIdb = null) {
  let idb = existingIdb;
  const shouldClose = !existingIdb;
  try {
    if (!idb) idb = await openRecBackupIDB();
    if (!idb) {
      ui.pendingRecBackups = [];
      ui.pendingRecBackupMeta = null;
      return [];
    }
    let entries = await readAllRecBackupsFromIDB(idb);

    // 旧単一キー 'latest' が残っていればセッションキー形式へ自動移行
    const legacyHit = entries.find(x => x.key === REC_BACKUP_LEGACY_KEY);
    if (legacyHit) {
      const migratedId = `recsess_legacy_${Date.now()}`;
      const migratedRec = { ...legacyHit.record, id: migratedId };
      await new Promise((resolve, reject) => {
        const tx = idb.transaction(REC_BACKUP_STORE, 'readwrite');
        const st = tx.objectStore(REC_BACKUP_STORE);
        st.put(migratedRec, migratedId);
        st.delete(REC_BACKUP_LEGACY_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      entries = entries.map(x => (x.key === REC_BACKUP_LEGACY_KEY ? { key: migratedId, record: migratedRec } : x));
    }

    entries.sort((a, b) => String(b.record.savedAt || '').localeCompare(String(a.record.savedAt || '')));

    // 上限（8件）を超えた古いバックアップを自動整理（録音中セッションと現在選択中セッションは保護）
    if (entries.length > MAX_REC_BACKUP_ENTRIES) {
      const protectedIds = new Set([
        _liveRecState?.sessionId || '',
        ui.recBackupSessionId || ''
      ].filter(Boolean));
      const toDelete = [];
      const kept = [];
      for (const item of entries) {
        if (kept.length < MAX_REC_BACKUP_ENTRIES || protectedIds.has(item.key)) {
          kept.push(item);
        } else {
          toDelete.push(item.key);
        }
      }
      if (toDelete.length) {
        await new Promise(resolve => {
          const stores = hasRecChunkStore(idb) ? [REC_BACKUP_STORE, REC_BACKUP_CHUNK_STORE] : [REC_BACKUP_STORE];
          const tx = idb.transaction(stores, 'readwrite');
          const st = tx.objectStore(REC_BACKUP_STORE);
          const chSt = hasRecChunkStore(idb) ? tx.objectStore(REC_BACKUP_CHUNK_STORE) : null;
          toDelete.forEach(k => {
            st.delete(k);
            if (chSt) chSt.delete(makeRecBackupChunkRange(k));
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
      entries = kept;
    }

    const activeLiveId = ui.isRecording && _liveRecState?.sessionId ? _liveRecState.sessionId : '';
    const visibleSummaries = entries
      .filter(x => x.key !== activeLiveId)
      .map(x => makeRecBackupSummary(x.key, x.record));
    ui.pendingRecBackups = visibleSummaries;
    ui.pendingRecBackupMeta = visibleSummaries[0] || null;
    return entries;
  } catch (_) {
    return [];
  } finally {
    if (shouldClose && idb) {
      try { idb.close(); } catch (_) {}
    }
  }
}

async function savePendingRecordingBackup(blob, meta = {}) {
  if (!blob || !blob.size) {
    ui.recLastBackupStatus = 'failed';
    return { ok: false, error: 'empty_blob' };
  }
  const sessionId = String(meta.sessionId || ui.recBackupSessionId || genId('recsess'));
  ui.recBackupSessionId = sessionId;
  let idb = null;
  try {
    ensurePersistentRecStorage();
    idb = await openRecBackupIDB();
    if (!idb) {
      ui.recLastBackupStatus = 'failed';
      return { ok: false, error: 'idb_unavailable' };
    }
    const payload = buildRecBackupPayload(blob, sessionId, meta);
    await new Promise((resolve, reject) => {
      const stores = hasRecChunkStore(idb) ? [REC_BACKUP_STORE, REC_BACKUP_CHUNK_STORE] : [REC_BACKUP_STORE];
      const tx = idb.transaction(stores, 'readwrite');
      tx.objectStore(REC_BACKUP_STORE).put(payload, sessionId);
      if (hasRecChunkStore(idb)) {
        tx.objectStore(REC_BACKUP_CHUNK_STORE).delete(makeRecBackupChunkRange(sessionId));
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    ui.recLastBackupStatus = 'saved';
    await syncRecBackupsStateFromIDB(idb);
    return { ok: true, id: sessionId, size: payload.size, savedAt: payload.savedAt };
  } catch (err) {
    ui.recLastBackupStatus = 'failed';
    console.warn('[ChoirLog rec backup failed]', err);
    return { ok: false, error: err?.message || String(err) };
  } finally {
    if (idb) {
      try { idb.close(); } catch (_) {}
    }
  }
}

/**
 * 録音中チャンクの即時・pagehide フラッシュ（事前オープン済みのIDB接続を使い増分チャンクのみ同期追記）
 */
function flushActiveLiveRecordingChunksSync(reason = 'periodic') {
  const st = _liveRecState;
  if (!st || !st.chunks.length) return false;
  if (reason === 'periodic' && st.flushing) return false;
  if (ui.tab === 'record') {
    try { syncRecordDraftFromDOM(); } catch (_) {}
  }
  if (reason !== 'periodic' && ui.mediaRecorder && ui.mediaRecorder.state === 'recording') {
    try { ui.mediaRecorder.requestData(); } catch (_) {}
  }
  const idb = st.idb;
  if (!idb) {
    ui.recLastBackupStatus = 'failed';
    return false;
  }
  const prevFlushed = Number(st.flushedChunkCount) || 0;
  const newChunks = st.chunks.slice(prevFlushed);
  if (!newChunks.length && reason === 'periodic') return false;
  if (!hasRecChunkStore(idb)) {
    ui.recLastBackupStatus = 'failed';
    return false;
  }
  try {
    const totalSize = Number(ui.recLiveBytes) || st.chunks.reduce((sum, ch) => sum + (ch?.size || 0), 0);
    if (!totalSize) return false;
    const payload = {
      ...buildRecBackupPayload(null, st.sessionId, {
        sessionId: st.sessionId,
        mimeType: st.mimeType,
        ext: st.ext,
        durationSec: ui.recSeconds || 0,
        isPartialLive: true
      }),
      blob: null,
      chunked: true,
      chunkCount: st.chunks.length,
      size: totalSize
    };
    const nextFlushed = prevFlushed + newChunks.length;
    st.flushing = true;
    st.dirtyChunks = 0;
    const tx = idb.transaction([REC_BACKUP_STORE, REC_BACKUP_CHUNK_STORE], 'readwrite');
    const chunkStore = tx.objectStore(REC_BACKUP_CHUNK_STORE);
    newChunks.forEach((chunk, i) => {
      chunkStore.put(chunk, [st.sessionId, prevFlushed + i]);
    });
    tx.objectStore(REC_BACKUP_STORE).put(payload, st.sessionId);
    tx.oncomplete = () => {
      st.flushedChunkCount = nextFlushed;
      st.flushing = false;
      if (ui.recLastBackupStatus !== 'saved') {
        ui.recLastBackupStatus = 'saved';
        updateLiveRecordingDomIndicators();
      }
    };
    tx.onerror = () => {
      st.flushing = false;
      ui.recLastBackupStatus = 'failed';
      updateLiveRecordingDomIndicators();
    };
    tx.onabort = () => {
      st.flushing = false;
      ui.recLastBackupStatus = 'failed';
      updateLiveRecordingDomIndicators();
    };
    return true;
  } catch (err) {
    st.flushing = false;
    ui.recLastBackupStatus = 'failed';
    console.warn('[ChoirLog live chunk flush failed]', err);
    return false;
  }
}

if (!window._choirLiveRecLifecycleBound) {
  window._choirLiveRecLifecycleBound = true;
  window.addEventListener('pagehide', () => {
    if (ui.isRecording && _liveRecState) {
      flushActiveLiveRecordingChunksSync('pagehide');
    }
  });
  window.addEventListener('beforeunload', () => {
    if (ui.isRecording && _liveRecState) {
      flushActiveLiveRecordingChunksSync('beforeunload');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && ui.isRecording && _liveRecState) {
      flushActiveLiveRecordingChunksSync('visibility_hidden');
    } else if (document.visibilityState === 'visible' && ui.isRecording) {
      if (ui.mediaRecorder && ui.mediaRecorder.state === 'inactive') {
        stopActiveRecording();
        return;
      }
      ui.recSeconds = computeRecSeconds();
      updateLiveRecordingDomIndicators();
    }
  });
}

async function loadPendingRecordingBackup(targetId = '') {
  let idb = null;
  try {
    idb = await openRecBackupIDB();
    if (!idb) return null;
    const entries = await syncRecBackupsStateFromIDB(idb);
    if (!entries.length) return null;
    const activeLiveId = ui.isRecording && _liveRecState?.sessionId ? _liveRecState.sessionId : '';
    const candidates = entries.filter(x => x.key !== activeLiveId);
    if (!candidates.length) return null;
    const hit = targetId
      ? (candidates.find(x => x.key === String(targetId)) || null)
      : candidates[0];
    if (!hit) return null;
    if (hit.record?.chunked && !hit.record.blob) {
      const rebuiltBlob = await loadRecBackupBlobFromIDB(idb, hit.key, hit.record);
      if (!rebuiltBlob || !rebuiltBlob.size) return null;
      return { ...hit.record, blob: rebuiltBlob, size: hit.record.size || rebuiltBlob.size };
    }
    return hit.record;
  } catch (_) {
    return null;
  } finally {
    if (idb) {
      try { idb.close(); } catch (_) {}
    }
  }
}

async function clearPendingRecordingBackup(targetId = '') {
  const idToDelete = String(targetId || ui.recBackupSessionId || '').trim();
  let idb = null;
  try {
    idb = await openRecBackupIDB();
    if (!idb) {
      ui.pendingRecBackupMeta = null;
      ui.pendingRecBackups = [];
      return;
    }
    if (idToDelete) {
      await new Promise((resolve, reject) => {
        const stores = hasRecChunkStore(idb) ? [REC_BACKUP_STORE, REC_BACKUP_CHUNK_STORE] : [REC_BACKUP_STORE];
        const tx = idb.transaction(stores, 'readwrite');
        tx.objectStore(REC_BACKUP_STORE).delete(idToDelete);
        if (hasRecChunkStore(idb)) {
          tx.objectStore(REC_BACKUP_CHUNK_STORE).delete(makeRecBackupChunkRange(idToDelete));
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      if (ui.recBackupSessionId === idToDelete) {
        ui.recBackupSessionId = '';
      }
    }
    await syncRecBackupsStateFromIDB(idb);
  } catch (_) {} finally {
    if (idb) {
      try { idb.close(); } catch (_) {}
    }
  }
}

async function clearAllPendingRecordingBackups() {
  if (_liveRecState?.idb) {
    try { _liveRecState.idb.close(); } catch (_) {}
    _liveRecState.idb = null;
  }
  if (_recDraftSaveTimer) {
    clearTimeout(_recDraftSaveTimer);
    _recDraftSaveTimer = null;
  }
  ui.recBackupSessionId = '';
  ui.pendingRecBackupMeta = null;
  ui.pendingRecBackups = [];
  let idb = null;
  try {
    idb = await openRecBackupIDB();
    if (!idb) return;
    await new Promise((resolve, reject) => {
      const stores = hasRecChunkStore(idb) ? [REC_BACKUP_STORE, REC_BACKUP_CHUNK_STORE] : [REC_BACKUP_STORE];
      const tx = idb.transaction(stores, 'readwrite');
      tx.objectStore(REC_BACKUP_STORE).clear();
      if (hasRecChunkStore(idb)) {
        tx.objectStore(REC_BACKUP_CHUNK_STORE).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {} finally {
    if (idb) {
      try { idb.close(); } catch (_) {}
    }
  }
}
if (typeof window !== 'undefined') {
  window.clearAllPendingRecordingBackups = clearAllPendingRecordingBackups;
}

function triggerBlobLocalDownload(blob, ext = 'm4a') {
  if (!blob) return;
  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  a.href = dlUrl;
  a.download = `choirlog_recording_${stamp}.${ext || 'm4a'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(dlUrl); } catch (_) {} }, 1500);
}

function displayMemoAuthor(m) {
  if (!m) return '部員';
  if (typeof resolveMemberDisplayName === 'function') {
    return resolveMemberDisplayName(m.author_id, m.author_name);
  }
  return m.author_name || '部員';
}

// ----------------------------------------------------------------------------
// 1. 録音・動画メディア用ヘルパー（Googleドライブ／YouTube／直リンク再生対応）
// ----------------------------------------------------------------------------

/**
 * 共有URLからメディア種別と埋め込みプレビュー用URLを判定する（不正スキーム防止付き）
 */
function parseMemoMediaUrl(url) {
  const parsed = typeof parseChoirMediaUrl === 'function' ? parseChoirMediaUrl(url) : null;
  if (!parsed || !parsed.valid) {
    return { mode: 'invalid', previewUrl: '', openUrl: '' };
  }
  if (parsed.mediaType === 'iframe') {
    return { mode: 'iframe', previewUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  if (parsed.mediaType === 'audio') {
    return { mode: 'audio', previewUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  if (parsed.mediaType === 'video') {
    return { mode: 'video', previewUrl: parsed.embedUrl, openUrl: parsed.openUrl };
  }
  return { mode: 'link_only', previewUrl: '', openUrl: parsed.openUrl };
}

/**
 * [#19] つぶやき・録音投稿時の保存データ行を組み立てる純粋関数（DOM非依存・単体テスト可能）
 */
function buildMemoSubmissionRows({
  raw = '',
  secIn = '',
  practiceDate = '',
  recordTargets = [],
  selectEventId = '',
  selectedVenueId = '',
  selectedPart = '',
  draftTags = [],
  draftScope = 'auto',
  isDedicatedEventMemo = false,
  eventTag = '',
  eventScope = 'all',
  isAdvisorUser = false,
  authorId = null,
  authorProfile = null,
  activeSongs = [],
  pendingDocNames = [],
  audioUrl = '',
  audioName = '',
  nowIso = new Date().toISOString(),
  timeLabel = typeof nowTimeStr === 'function' ? nowTimeStr() : '',
  getRowId = (_key, prefix) => `${prefix}_${Date.now()}`
} = {}) {
  const targets = Array.isArray(recordTargets) ? recordTargets : [];
  const hasExTag = targets.includes('__exercise__');
  const chipEventIds = targets
    .filter(id => String(id).startsWith('__event__:'))
    .map(id => String(id).slice('__event__:'.length));
  const targetEventIds = [...new Set([...chipEventIds, ...(selectEventId ? [selectEventId] : [])])];
  const targetSongIds = targets
    .filter(id => id !== '__exercise__' && !String(id).startsWith('__event__:'))
    .slice(0, 1);
  const isDedicatedEvent = Boolean(isDedicatedEventMemo) && targetEventIds.length > 0 && targetSongIds.length === 0 && !hasExTag;
  const exRegex = typeof EXERCISE_CUE_REGEX !== 'undefined' ? EXERCISE_CUE_REGEX : /体操|発声|ストレッチ|ブレス|腹式|リップロール|ハミング|母音/;
  const isExAuto = targetSongIds.length === 0 && !hasExTag && !isDedicatedEvent && exRegex.test(raw) && !/(\d+\s*小節|m\.\s*\d+)/i.test(raw);
  const nick = authorProfile?.nickname || '部員';
  const role = authorProfile?.role || 'member';
  const docNames = Array.isArray(pendingDocNames) ? pendingDocNames : [];
  const fallbackText = docNames.length
    ? `📎 ${docNames.map(n => n || '添付ファイル').join(' / ').slice(0, 120)}`
    : '🎙️ 録音記録';
  const effectiveText = raw || fallbackText;
  const isAttachmentOnly = !raw && docNames.length > 0;
  const safeEvScope = (isAdvisorUser && eventScope === 'advisor_only') ? 'advisor_only' : 'all';
  let rows = [];

  if (isDedicatedEvent) {
    targetEventIds.forEach(evId => {
      rows.push({
        id: getRowId(`evrec:${evId}`, 'evrec'),
        practice_date: practiceDate,
        kind: 'event',
        song_id: '',
        event_id: evId,
        event_tag: eventTag || '',
        section: '',
        measure_num: 9999,
        scope: safeEvScope,
        target_part: safeEvScope === 'advisor_only' ? '顧問' : '全体',
        author_id: authorId || null,
        author_name: nick,
        author_role: role,
        raw_text: effectiveText,
        summary: effectiveText,
        tags: [],
        analyzed_at: nowIso,
        is_processed_to_task: true,
        status: 'active',
        adopted_to_plan: false,
        pinned: false,
        audio_url: audioUrl,
        audio_name: audioName,
        time_label: timeLabel
      });
    });
  }

  if (hasExTag || isExAuto) {
    const exFinalScope = (targetEventIds.length && safeEvScope === 'advisor_only') ? 'advisor_only' : 'exercise';
    rows.push({
      id: getRowId('fb', 'fb'),
      practice_date: practiceDate,
      kind: 'exercise',
      song_id: '',
      ...(targetEventIds.length ? { event_id: targetEventIds[0], event_tag: eventTag || '' } : {}),
      section: '',
      measure_num: 9999,
      scope: exFinalScope,
      target_part: exFinalScope === 'advisor_only' ? '顧問' : '',
      author_id: authorId || null,
      author_name: authorProfile?.part ? `${nick}（${authorProfile.part}）` : nick,
      author_role: role,
      raw_text: effectiveText,
      summary: effectiveText,
      is_processed_to_task: true,
      status: 'active',
      adopted_to_plan: false,
      pinned: false,
      audio_url: audioUrl,
      audio_name: audioName,
      time_label: timeLabel
    });
  }

  if (targetSongIds.length > 0 || (!hasExTag && !isExAuto && !isDedicatedEvent)) {
    const songsByTitleLen = [...(activeSongs || [])].sort((a, b) => String(b.title || '').length - String(a.title || '').length);
    const resolvedSongId = targetSongIds[0] || (songsByTitleLen.find(s => s?.title && raw.toLowerCase().includes(String(s.title).toLowerCase()))?.id || '');
    const sec = detectSection(raw, secIn);
    const mInfo = parseMeasureInfo(sec);

    const mentionedPart = typeof detectMemoPartLocally === 'function'
      ? detectMemoPartLocally(raw)
      : [...new Set([
          ...Object.values(typeof ALL_GROUP_PARTS === 'object' ? ALL_GROUP_PARTS : {}).flat(),
          ...(typeof PARTS !== 'undefined' ? PARTS : [])
        ])].sort((a, b) => b.length - a.length).find(pt => raw.includes(pt));

    const selectedTags = Array.isArray(draftTags) && draftTags.length
      ? [...draftTags]
      : (typeof detectMemoTagsLocally === 'function' ? detectMemoTagsLocally(raw) : ['その他']);

    const chosenScope = draftScope || 'auto';
    let scope = 'all';
    if (chosenScope === 'personal') {
      scope = 'personal';
    } else if (chosenScope === 'part') {
      scope = 'part';
    } else if (chosenScope === 'all') {
      scope = 'all';
    } else {
      const isPersonalCue = /(自分の|自分に|自分用|わたし個人|私個人|個人メモ|自分の喉|自分の支え)/.test(raw) && !mentionedPart;
      scope = isPersonalCue ? 'personal' : (mentionedPart ? 'part' : 'all');
    }

    const sid = targetSongIds[0] || resolvedSongId;
    const mySongPart = (sid && authorProfile?.song_parts?.[sid] && authorProfile.song_parts[sid] !== '__none__')
      ? authorProfile.song_parts[sid]
      : '';
    const targetPart = scope === 'personal'
      ? (mySongPart || authorProfile?.part || '個人')
      : (scope === 'part' ? (selectedPart || mentionedPart || mySongPart || authorProfile?.part || 'パート') : '全体');
    const finalScope = (targetEventIds.length && safeEvScope === 'advisor_only') ? 'advisor_only' : scope;

    rows.push({
      id: getRowId(`song:${sid || '__none__'}`, 'memo'),
      practice_date: practiceDate,
      kind: 'song',
      song_id: sid,
      ...(targetEventIds.length ? { event_id: targetEventIds[0], event_tag: eventTag || '' } : {}),
      section: sec,
      measure_num: mInfo.num,
      scope: finalScope,
      target_part: finalScope === 'advisor_only' ? '顧問' : targetPart,
      author_id: authorId || null,
      author_name: nick,
      author_role: role,
      raw_text: effectiveText,
      summary: effectiveText,
      tags: selectedTags,
      analyzed_at: nowIso,
      is_processed_to_task: isAttachmentOnly || finalScope === 'advisor_only' || finalScope === 'personal',
      status: 'active',
      adopted_to_plan: false,
      pinned: false,
      audio_url: audioUrl,
      audio_name: audioName,
      time_label: timeLabel
    });
  }

  if (selectedVenueId) {
    rows = rows.map(r => ({ ...r, venue_id: selectedVenueId }));
  }

  return { rows, targetEventIds };
}

if (typeof globalThis !== 'undefined') {
  globalThis.ChoirPure = Object.assign(globalThis.ChoirPure || {}, {
    buildMemoSubmissionRows
  });
}

/**
 * つぶやき・日誌・曲詳細カード内に表示する音声／動画プレイヤーHTMLを返す
 */
function renderMediaPlayerHTML(m) {
  if (!m || !m.audio_url) return '';
  const info = parseMemoMediaUrl(m.audio_url);
  if (info.mode === 'invalid' || !info.openUrl) return '';

  const isPlaying = ui.playingMemoId === m.id;
  const canInline = info.mode !== 'link_only';

  return `
    <div class="media-player-box p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-extrabold text-indigo-950 truncate">🎙️ ${esc(m.audio_name || '添付音源・動画')}</span>
        <div class="flex items-center gap-1.5 shrink-0">
          ${canInline ? `
            <button type="button" data-toggle-play="${esc(m.id)}" class="toggle-play-btn min-h-[40px] px-2.5 py-1 rounded-xl ${isPlaying ? 'bg-slate-700 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white'} text-[10px] font-extrabold transition">
              ${isPlaying ? '⏹️ 閉じる' : '▶️ ここで再生'}
            </button>
          ` : ''}
          <a href="${esc(info.openUrl)}" target="_blank" rel="noopener noreferrer" class="min-h-[40px] inline-flex items-center px-2.5 py-1 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">🔗 開く</a>
        </div>
      </div>
      ${(isPlaying && info.mode === 'iframe') ? `
        <iframe src="${esc(info.previewUrl)}" class="w-full h-44 rounded-xl border border-indigo-200 bg-black" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>
      ` : ''}
      ${(isPlaying && info.mode === 'audio') ? `
        <audio controls autoplay src="${esc(info.previewUrl)}" class="w-full h-10"></audio>
      ` : ''}
      ${(isPlaying && info.mode === 'video') ? `
        <video controls autoplay src="${esc(info.previewUrl)}" class="w-full max-h-56 rounded-xl bg-black"></video>
      ` : ''}
    </div>
  `;
}

/**
 * つぶやきに添付された非公開PDF・画像ファイル一覧HTMLを返す（署名付きURLで閲覧）
 */
function renderPostAttachmentsHTML(m) {
  if (!m || !m.id || typeof getMemoAttachments !== 'function') return '';
  const atts = getMemoAttachments(m.id);
  if (!atts.length) return '';
  return `
    <div class="flex flex-wrap gap-1.5 pt-0.5">
      ${atts.map(att => {
        const isPdf = String(att.mime_type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(att.file_name || '');
        const sizeLabel = att.file_size ? ` (${formatBytesShort(att.file_size)})` : '';
        return `
          <button type="button" data-open-post-att="${esc(att.id)}"
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-[10px] font-extrabold transition max-w-full">
            <span>${isPdf ? '📄' : '🖼️'}</span>
            <span class="truncate max-w-[180px]">${esc(att.file_name || '添付ファイル')}</span>
            ${sizeLabel ? `<span class="opacity-70 shrink-0">${esc(sizeLabel)}</span>` : ''}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

/**
 * つぶやきカード用の関連本番バッジHTMLを返す（クリックで本番詳細へ遷移）
 */
function renderMemoEventBadgesHTML(m, eventTitleMap) {
  const evIds = typeof getMemoLinkedEventIds === 'function' ? getMemoLinkedEventIds(m) : (m?.event_id ? [m.event_id] : []);
  if (!evIds.length) return '';
  return evIds.map(evId => {
    const title = eventTitleMap ? (eventTitleMap.get(evId) || '') : ((db.events || []).find(e => e.id === evId)?.name || '');
    if (!title) return '';
    return `<button type="button" data-jump-event-from-memo="${esc(evId)}" class="px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-extrabold transition">🎤 ${esc(title)} ›</button>`;
  }).join('');
}

/**
 * つぶやき内容・対象曲・練習日から関連本番候補をローカルルールで即時算出する共通ヘルパー
 * （外部API通信なし・自動選択/自動保存せず候補配列を返すのみ）
 */
async function fetchAiEventSuggestionsForMemo({ text = '', songTitle = '', practiceDate = '', eventsList = [] }) {
  const songMap = new Map((db.songs || []).map(s => [String(s.id), String(s.title || '')]));
  const compSongsByEv = new Map();
  (db.competitionSongs || []).forEach(cs => {
    const k = String(cs.event_id || '');
    if (!k) return;
    if (!compSongsByEv.has(k)) compSongsByEv.set(k, []);
    if (cs.song_title_snapshot) compSongsByEv.get(k).push(String(cs.song_title_snapshot));
  });

  const norm = s => String(s || '').replace(/[\u3000\s]+/g, '').toLowerCase();
  const normText = norm(text);
  const normSong = norm(songTitle);
  const baseMs = practiceDate ? Date.parse(`${String(practiceDate).slice(0, 10)}T00:00:00`) : NaN;

  const scored = [];
  for (const ev of (eventsList || [])) {
    if (!ev || !ev.id) continue;
    let score = 0;
    const reasons = [];

    const evSongs = [
      ...((Array.isArray(ev.songIds) ? ev.songIds : []).map(id => songMap.get(String(id)) || '').filter(Boolean)),
      ...(compSongsByEv.get(String(ev.id)) || [])
    ];
    const uniqSongs = [...new Set(evSongs)];

    // 1. 対象曲の一致
    if (normSong && uniqSongs.some(st => {
      const n = norm(st);
      return n && (n === normSong || n.includes(normSong) || normSong.includes(n));
    })) {
      score += 60;
      reasons.push('演奏曲が一致');
    }

    // 2. 本文中に本番名・シリーズ名・会場名・曲名が含まれるか
    const evName = String(ev.name || '').trim();
    const normEvName = norm(evName);
    const shortTokens = evName
      .split(/[\s　・／/()（）【】「」第回年度0-9０-９]+/)
      .map(t => t.trim())
      .filter(t => t.length >= 2);
    if (normText && ((normEvName && normText.includes(normEvName)) || shortTokens.some(tok => normText.includes(norm(tok))))) {
      score += 45;
      reasons.push('本文キーワード一致');
    } else if (normText && ev.venue && normText.includes(norm(ev.venue))) {
      score += 30;
      reasons.push('会場名が一致');
    }

    // 3. 練習日と本番日の近さ（当日〜90日後、または直近14日前まで）
    if (!Number.isNaN(baseMs) && ev.date) {
      const evMs = Date.parse(`${String(ev.date).slice(0, 10)}T00:00:00`);
      if (!Number.isNaN(evMs)) {
        const diffDays = Math.round((evMs - baseMs) / 86400000);
        if (diffDays === 0) {
          score += 55;
          reasons.push('本番当日');
        } else if (diffDays > 0 && diffDays <= 30) {
          score += 32;
          reasons.push(`${diffDays}日後の本番`);
        } else if (diffDays > 30 && diffDays <= 90) {
          score += 18;
          reasons.push('直近シーズンの本番');
        } else if (diffDays < 0 && diffDays >= -14) {
          score += 26;
          reasons.push(`直近(${Math.abs(diffDays)}日前)の振り返り`);
        }
      }
    }

    if (score >= 25) {
      scored.push({
        event_id: ev.id,
        score,
        reason: reasons.slice(0, 2).join('・') || '時期・内容が近い候補'
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return { ok: true, suggestions: scored.slice(0, 4) };
}

/**
 * つぶやきと本番の結びつけ／付け替え／解除モーダル
 */
function openMemoEventLinkModal(memoId, modalOpts = {}) {
  const m = (db.memos || []).find(x => x.id === memoId);
  if (!m || !sb) return;
  if (typeof canLinkMemoToEvent === 'function' && !canLinkMemoToEvent(m)) {
    showToast('このつぶやきの本番連携を変更する権限がありません', 'warn');
    return;
  }
  const eventsList = (typeof getEventsList === 'function' ? getEventsList() : (db.events || []))
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const currentIds = typeof getMemoLinkedEventIds === 'function' ? getMemoLinkedEventIds(m) : (m.event_id ? [m.event_id] : []);
  const currentId = currentIds[0] || '';
  const memoSongTitle = (db.songs || []).find(s => s.id === m.song_id)?.title || '';

  openModal(`
    <form id="memo-evlink-form" class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-extrabold text-slate-900">🔗 関連する本番・大会の設定</h3>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 font-bold">×</button>
      </div>
      <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 line-clamp-3">
        ${esc(m.summary || m.raw_text || '')}
      </div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="block text-[10px] font-extrabold text-slate-600">結びつける本番・大会（複数選択可）</span>
          <button type="button" id="memo-evlink-ai-btn" class="px-2.5 py-1 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold transition">⚡ 候補を自動提案</button>
        </div>
        <div id="memo-evlink-ai-box" class="hidden p-2 rounded-xl bg-violet-50/60 border border-violet-200 space-y-1"></div>
        <div id="memo-evlink-list" class="max-h-56 overflow-y-auto space-y-1 p-2 rounded-xl bg-slate-50 border border-slate-200">
          ${eventsList.map(ev => {
            const checked = currentIds.includes(String(ev.id));
            return `
              <label class="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold cursor-pointer">
                <input type="checkbox" class="memo-evlink-chk" value="${esc(ev.id)}" ${checked ? 'checked' : ''}>
                <span class="truncate">${esc(formatShortDate(ev.date))} ${esc(ev.name)}</span>
              </label>
            `;
          }).join('') || '<p class="text-[11px] text-slate-400">本番・大会がありません</p>'}
        </div>
      </div>
      <div class="flex gap-2">
        ${currentIds.length ? `<button type="button" id="memo-evlink-clear" class="px-3 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-extrabold">連携解除</button>` : ''}
        <button type="button" data-close-modal="1" class="flex-1 py-2.5 rounded-2xl bg-slate-100 text-slate-600 text-xs font-extrabold">キャンセル</button>
        <button type="submit" id="memo-evlink-save" class="flex-1 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">保存する</button>
      </div>
    </form>
  `, root => {
    const aiBtn = root.querySelector('#memo-evlink-ai-btn');
    const aiBox = root.querySelector('#memo-evlink-ai-box');
    aiBtn?.addEventListener('click', async () => {
      aiBtn.disabled = true;
      aiBtn.textContent = '提案中…';
      try {
        const r = await fetchAiEventSuggestionsForMemo({
          text: m.raw_text || m.summary || '',
          songTitle: memoSongTitle,
          practiceDate: m.practice_date || '',
          eventsList
        });
        if (!r.ok) { showToast(r.error, 'warn'); return; }
        if (!r.suggestions.length) {
          if (aiBox) {
            aiBox.innerHTML = '<p class="text-[10px] text-slate-500">関連性が高い本番候補は見つかりませんでした</p>';
            aiBox.classList.remove('hidden');
          }
          return;
        }
        if (aiBox) {
          aiBox.innerHTML = `
            <p class="text-[10px] font-extrabold text-violet-900">⚡ 自動提案候補（タップで選択枠へ反映・保存ボタンで確定）</p>
            <div class="flex flex-wrap gap-1.5">
              ${r.suggestions.map(sg => {
                const ev = eventsList.find(e => String(e.id) === String(sg.event_id));
                if (!ev) return '';
                return `<button type="button" data-pick-ai-ev="${esc(ev.id)}" class="px-2.5 py-1 rounded-xl bg-white hover:bg-violet-100 border border-violet-300 text-violet-950 text-[10px] font-extrabold text-left">🎤 ${esc(ev.name)} <span class="text-slate-500 font-normal">(${esc(sg.reason || '候補')})</span></button>`;
              }).join('')}
            </div>
          `;
          aiBox.classList.remove('hidden');
          aiBox.querySelectorAll('[data-pick-ai-ev]').forEach(b => b.addEventListener('click', () => {
            const pickId = String(b.dataset.pickAiEv || '');
            root.querySelectorAll('.memo-evlink-chk').forEach(chk => {
              if (String(chk.value) === pickId) chk.checked = true;
            });
            showToast('選択欄に追加しました。「保存する」で確定してください', 'info');
          }));
        }
      } finally {
        aiBtn.disabled = false;
        aiBtn.textContent = '⚡ 候補を自動提案';
      }
    });
    const applyLinkChange = async nextEventIds => {
      const normalizedIds = [...new Set((Array.isArray(nextEventIds) ? nextEventIds : (nextEventIds ? [nextEventIds] : [])).map(x => String(x || '').trim()).filter(Boolean))];
      const primaryId = normalizedIds[0] || '';
      const saveBtn = root.querySelector('#memo-evlink-save');
      const clearBtn = root.querySelector('#memo-evlink-clear');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中…'; }
      if (clearBtn) clearBtn.disabled = true;
      try {
        if (typeof markLocalWrite === 'function') markLocalWrite();
        // 先に新規リンクを upsert し、成功後に不要な旧リンクのみ削除する（失敗時の全消失防止）
        let upsertedLinks = [];
        if (normalizedIds.length) {
          const payloads = normalizedIds.map(eid => ({
            memo_id: m.id,
            event_id: eid,
            linked_by: currentUser?.id || null
          }));
          const { data: insData, error: insErr } = await sb
            .from('post_event_links')
            .upsert(payloads, { onConflict: 'memo_id,event_id' })
            .select('*');
          if (insErr) throw new Error(insErr.message);
          upsertedLinks = Array.isArray(insData) ? insData : [];
        }
        const removeIds = currentIds.filter(eid => !normalizedIds.includes(String(eid)));
        if (removeIds.length) {
          const delRes = await sb.from('post_event_links').delete().eq('memo_id', m.id).in('event_id', removeIds).select('id');
          assertAffectedRows(delRes, 0);
        }

        // 後方互換: memos.event_id が存在すれば同期
        if (Object.prototype.hasOwnProperty.call(m, 'event_id')) {
          const updRes = await sb.from('memos').update({ event_id: primaryId || null }).eq('id', m.id).select('id');
          assertAffectedRows(updRes, 1, 'つぶやき本体の関連本番同期に失敗しました');
          m.event_id = primaryId || null;
        }

        db.postEventLinks = (db.postEventLinks || []).filter(l => l.memo_id !== m.id);
        if (upsertedLinks.length) db.postEventLinks = [...upsertedLinks, ...db.postEventLinks];

        closeModal(true, { popStackOnForce: Boolean(modalOpts.pushStack) });
        renderView();
        showToast(normalizedIds.length ? `🔗 関連本番（${normalizedIds.length}件）を更新しました` : '🔗 本番との連携を解除しました', 'success');
      } catch (err) {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存する'; }
        if (clearBtn) clearBtn.disabled = false;
        showToast(`更新エラー: ${err?.message || err}`, 'error');
      }
    };

    root.querySelector('#memo-evlink-clear')?.addEventListener('click', () => applyLinkChange([]));
    root.querySelector('#memo-evlink-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const pickedIds = Array.from(root.querySelectorAll('.memo-evlink-chk:checked')).map(chk => chk.value);
      applyLinkChange(pickedIds);
    });
  }, { pushStack: modalOpts.pushStack });
}

// 添付プレビュー・本番連携・本番ジャンプのグローバル委譲（1回のみ登録）
if (!window._choirPostLinkDelegated) {
  window._choirPostLinkDelegated = true;
  document.addEventListener('click', e => {
    const attBtn = e.target.closest?.('[data-open-post-att]');
    if (attBtn) {
      e.stopPropagation();
      const attId = attBtn.dataset.openPostAtt;
      const att = (db.postAttachments || []).find(a => String(a.id) === String(attId));
      if (att && typeof openPrivateAttachmentViewer === 'function') {
        openPrivateAttachmentViewer(att);
      }
      return;
    }
    const linkBtn = e.target.closest?.('[data-link-memo-event]');
    if (linkBtn) {
      e.stopPropagation();
      const memoId = linkBtn.dataset.linkMemoEvent;
      const inDetailModal = Boolean(linkBtn.closest('#modal-overlay'));
      openMemoEventLinkModal(memoId, inDetailModal ? { pushStack: () => openVoiceMemoDetailModal(memoId) } : {});
      return;
    }
    const jumpEvBtn = e.target.closest?.('[data-jump-event-from-memo]');
    if (jumpEvBtn) {
      e.stopPropagation();
      const evId = jumpEvBtn.dataset.jumpEventFromMemo;
      if (jumpEvBtn.closest('#modal-overlay') && typeof closeModal === 'function') closeModal();
      if (evId && typeof openEventDetailTab === 'function') {
        openEventDetailTab(evId);
      } else if (evId) {
        ui.selectedEventId = evId;
        ui.tab = 'events';
        renderView();
      }
    }
  });
}

/**
 * 端末ブラウザ（iOS Safari / Android Chrome / PC）に最適な録音MIMEタイプを選定する
 */
function pickSupportedAudioMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' }
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch (_) {}
  }
  return { mimeType: '', ext: 'webm' };
}

/**
 * 録音・選択ファイルを JWT検証 Edge Function (drive-upload) 経由で Googleドライブへ保存する
 */
async function uploadMediaFileToDrive(blob, fileName, mimeType) {
  if (typeof uploadMediaViaDriveEdge !== 'function') {
    throw new Error('Drive連携モジュールが読み込まれていません');
  }
  return uploadMediaViaDriveEdge({
    blob,
    fileName,
    mimeType: mimeType || blob?.type || 'audio/webm',
    category: 'recording'
  });
}

/**
 * つぶやきを削除できる権限（投稿者本人または顧問：RLSの memos_delete_owner_or_advisor と一致）
 */
function canDeleteMemo(m) {
  if (!m) return false;
  return Boolean((m.author_id && currentUser?.id && m.author_id === currentUser.id) || isAdvisor());
}

// ----------------------------------------------------------------------------
// 2. 画面①：✏️ つぶやく・録音する
// ----------------------------------------------------------------------------

function getEffectiveRecPracticeDate() {
  const cand = String(ui.recPracticeDate || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(cand) ? cand : getTodayISO();
}

function resolveAutoCurrentSlotTargetForRecord(practiceDate, activeSongs = []) {
  if (practiceDate !== getTodayISO()) return null;
  const dp = typeof getPlanByDate === 'function' ? getPlanByDate(practiceDate) : (db.dailyPlans?.[practiceDate] || null);
  const tt = Array.isArray(dp?.timetable) ? dp.timetable : [];
  if (!tt.length) return null;
  const activeIdSet = new Set((activeSongs || []).map(s => String(s.id)));
  const nowMin = typeof getNowJstMinutes === 'function'
    ? getNowJstMinutes()
    : (() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); })();
  const myPart = typeof resolveMyBasicFourPart === 'function'
    ? (resolveMyBasicFourPart().part || '')
    : (profile?.part || '');

  const parseRange = slot => {
    if (typeof parseSlotMinuteRange === 'function') return parseSlotMinuteRange(slot);
    if (!slot) return null;
    const st = slot.startTime || String(slot.time || '').split(/[〜~\-]/)[0] || '';
    const ed = slot.endTime || String(slot.time || '').split(/[〜~\-]/)[1] || '';
    const sMin = typeof timeToMin === 'function' ? timeToMin(st.trim()) : NaN;
    const eMin = typeof timeToMin === 'function' ? timeToMin(ed.trim()) : NaN;
    return (Number.isFinite(sMin) && Number.isFinite(eMin) && eMin > sMin) ? { sMin, eMin } : null;
  };

  const extractTargetFromSlot = slot => {
    const branches = Array.isArray(slot?.branches) ? slot.branches : [];
    if (branches.length) {
      const matched = myPart
        ? branches.find(b => b && typeof isBranchMatchingMyPart === 'function' && isBranchMatchingMyPart(b.groupLabel, myPart))
        : null;
      const ordered = matched ? [matched, ...branches.filter(b => b !== matched)] : branches;
      for (const br of ordered) {
        if (br?.songId && activeIdSet.has(String(br.songId))) return String(br.songId);
        if (br?.typeId === 'exercise') return '__exercise__';
      }
    }
    if (slot?.songId && activeIdSet.has(String(slot.songId))) return String(slot.songId);
    if (slot?.typeId === 'exercise' || /体操|発声/.test(String(slot?.title || ''))) return '__exercise__';
    return '';
  };

  let pickedSlot = null;
  let pickedMode = '';
  for (const s of tt) {
    const r = parseRange(s);
    if (r && nowMin >= r.sMin && nowMin < r.eMin) {
      pickedSlot = s;
      pickedMode = '今のコマ';
      break;
    }
  }
  if (!pickedSlot) {
    // コマ終了直後25分以内 または 開始15分前以内のコマを補助対象にする
    for (let i = tt.length - 1; i >= 0; i--) {
      const r = parseRange(tt[i]);
      if (r && nowMin >= r.eMin && (nowMin - r.eMin) <= 25) {
        pickedSlot = tt[i];
        pickedMode = '直前のコマ';
        break;
      }
    }
  }
  if (!pickedSlot) {
    for (const s of tt) {
      const r = parseRange(s);
      if (r && r.sMin > nowMin && (r.sMin - nowMin) <= 15) {
        pickedSlot = s;
        pickedMode = '次のコマ';
        break;
      }
    }
  }
  if (!pickedSlot) return null;
  const target = extractTargetFromSlot(pickedSlot);
  if (!target) return null;
  const rangeLabel = pickedSlot.time || (pickedSlot.startTime && pickedSlot.endTime ? `${pickedSlot.startTime}-${pickedSlot.endTime}` : '');
  return {
    target,
    slotLabel: `${pickedMode}${rangeLabel ? ` (${rangeLabel})` : ''}から自動選択`
  };
}

/**
 * 再描画（曲タグ選択・公開範囲切替・録音開始/停止・ファイル選択）の前に入力中のテキストを保護する
 */
let _recDraftSaveTimer = null;
function syncRecordDraftFromDOM() {
  const rawEl = document.getElementById('rec-raw');
  const secEl = document.getElementById('rec-section');
  const urlEl = document.getElementById('rec-drive-url');
  const partEl = document.getElementById('rec-target-part');
  const evSelEl = document.getElementById('rec-linked-event');
  const venSelEl = document.getElementById('rec-venue-id');
  const pDateEl = document.getElementById('rec-practice-date');
  if (rawEl) ui.recDraftRaw = rawEl.value;
  if (secEl) ui.recDraftSection = secEl.value;
  if (urlEl) ui.recDraftDriveUrl = urlEl.value;
  if (partEl) ui.recDraftPart = partEl.value;
  if (evSelEl) ui.recLinkedEventId = evSelEl.value;
  if (venSelEl) ui.recVenueId = venSelEl.value;
  if (pDateEl && /^\d{4}-\d{2}-\d{2}$/.test(pDateEl.value)) ui.recPracticeDate = pDateEl.value;
  clearTimeout(_recDraftSaveTimer);
  _recDraftSaveTimer = setTimeout(() => {
    try {
      const payload = {
        recDraftRaw: ui.recDraftRaw || '',
        recDraftSection: ui.recDraftSection || '',
        recDraftDriveUrl: ui.recDraftDriveUrl || '',
        recPracticeDate: ui.recPracticeDate || ''
      };
      if (payload.recDraftRaw || payload.recDraftSection || payload.recDraftDriveUrl) {
        localStorage.setItem('choirlog_draft_record_text', JSON.stringify(payload));
      } else {
        localStorage.removeItem('choirlog_draft_record_text');
      }
    } catch (_) {}
  }, 400);
}

function clearRecordDraftTimer() {
  if (_recDraftSaveTimer) {
    clearTimeout(_recDraftSaveTimer);
    _recDraftSaveTimer = null;
  }
}
if (typeof window !== 'undefined') window.clearRecordDraftTimer = clearRecordDraftTimer;

function revokeRecPreviewUrl() {
  if (ui.recUrl) {
    try { URL.revokeObjectURL(ui.recUrl); } catch (_) {}
    ui.recUrl = '';
  }
}

function renderRecordView() {
  if (!ui._recTextDraftRestored) {
    ui._recTextDraftRestored = true;
    try {
      const saved = JSON.parse(localStorage.getItem('choirlog_draft_record_text') || 'null');
      if (saved && typeof saved === 'object') {
        if (!ui.recDraftRaw && saved.recDraftRaw) ui.recDraftRaw = saved.recDraftRaw;
        if (!ui.recDraftSection && saved.recDraftSection) ui.recDraftSection = saved.recDraftSection;
        if (!ui.recDraftDriveUrl && saved.recDraftDriveUrl) ui.recDraftDriveUrl = saved.recDraftDriveUrl;
        if (!ui.recPracticeDate && /^\d{4}-\d{2}-\d{2}$/.test(saved.recPracticeDate || '')) ui.recPracticeDate = saved.recPracticeDate;
      }
    } catch (_) {}
  }
  const songs = getActiveSongs();
  const todayIso = getTodayISO();
  const practiceDate = getEffectiveRecPracticeDate();
  const isPracticeToday = practiceDate === todayIso;

  // 今日を開いた初回（手動未選択時）は現在時刻のコマ曲を1件自動選択
  if (isPracticeToday && ui.recAutoSlotResolvedDate !== practiceDate) {
    ui.recAutoSlotResolvedDate = practiceDate;
    const curNonEv = (ui.recordTargets || []).filter(t => !String(t).startsWith('__event__:'));
    if (curNonEv.length === 0) {
      const autoSlot = resolveAutoCurrentSlotTargetForRecord(practiceDate, songs);
      if (autoSlot?.target) {
        const curEv = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:'));
        ui.recordTargets = [autoSlot.target, ...curEv];
        ui.recAutoSlotTarget = autoSlot.slotLabel || '今のコマから自動選択';
      } else {
        ui.recAutoSlotTarget = '';
      }
    }
  } else if (!isPracticeToday) {
    ui.recAutoSlotTarget = '';
  }

  const eventsForRec = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const chipEventIdsRaw = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:')).map(t => String(t).slice('__event__:'.length));
  const selectedEventIds = [...new Set([...chipEventIdsRaw, ...(ui.recLinkedEventId ? [ui.recLinkedEventId] : [])])];
  const selectedNonEventTargets = (ui.recordTargets || []).filter(t => !String(t).startsWith('__event__:')).slice(0, 1);
  const pickedTarget = selectedNonEventTargets[0] || '';
  const hasEventTarget = selectedEventIds.length > 0;
  const isDedicatedEvent = Boolean(ui.recIsDedicatedEventMemo);
  const isOnlyEvent = hasEventTarget && selectedNonEventTargets.length === 0 && isDedicatedEvent;
  const isAuto = selectedNonEventTargets.length === 0 && !isOnlyEvent;
  const isOnlyEx = pickedTarget === '__exercise__';
  const pickedSongObj = (!isAuto && !isOnlyEx && !isOnlyEvent) ? songs.find(s => s.id === pickedTarget) : null;
  const draftScope = ui.recDraftScope || 'auto';
  const draftEventScope = (isAdvisor() && ui.recEventScope === 'advisor_only') ? 'advisor_only' : 'all';
  const draftEventTag = ui.recEventTag || '';
  const draftLinkedEventId = selectedEventIds[0] || '';
  const pendingDocs = Array.isArray(ui.recPendingFiles) ? ui.recPendingFiles : [];
  const draftTags = Array.isArray(ui.recDraftTags) ? ui.recDraftTags : [];
  const draftPart = ui.recDraftPart || '';
  const allParts = typeof memoPartOptions === 'function' ? memoPartOptions() : PARTS;
  const tagChoices = typeof MEMO_TAGS !== 'undefined' ? MEMO_TAGS : ['発声', '音程', 'リズム', '言葉', '表現', 'その他'];
  const evTagChoices = typeof EVENT_RECORD_TAGS !== 'undefined' ? EVENT_RECORD_TAGS : ['会場・音響', 'ピアノ・伴奏', '客席・反応', '進行・運営', '演奏・反省', '審査・結果', 'その他'];
  const isVideoPreview = String(ui.recMime || '').startsWith('video/');

  const scopeOptions = [
    { id: 'auto', label: '⚡ 自動判定' },
    { id: 'all', label: '🏫 全体共有' },
    { id: 'part', label: '🎵 パート' },
    { id: 'personal', label: '🔒 個人メモ' }
  ];

  const targetPlan = typeof getPlanByDate === 'function' ? getPlanByDate(practiceDate) : (db.dailyPlans?.[practiceDate] || {});
  const timetableSongIds = [...new Set(
    (Array.isArray(targetPlan?.timetable) ? targetPlan.timetable : [])
      .flatMap(s => [
        String(s?.songId || '').trim(),
        ...(Array.isArray(s?.branches) ? s.branches.map(b => String(b?.songId || '').trim()) : [])
      ])
      .filter(Boolean)
  )];
  const timetableIdSet = new Set(timetableSongIds);
  const todayPrioritySongs = timetableSongIds
    .map(id => songs.find(s => s.id === id))
    .filter(Boolean);
  const otherActiveSongs = songs.filter(s => !timetableIdSet.has(s.id));
  const isOtherSongSelected = Boolean(pickedSongObj && !timetableIdSet.has(pickedSongObj.id));
  const showOtherSongs = Boolean(ui.recOtherSongsOpen || isOtherSongSelected || !todayPrioritySongs.length);

  const selectedVenueObj = (ui.recVenueId && typeof getVenueById === 'function') ? getVenueById(ui.recVenueId) : null;
  const selectedEventNames = selectedEventIds
    .map(id => eventsForRec.find(e => e.id === id)?.name || '')
    .filter(Boolean);
  const advBadges = [];
  if ((ui.recDraftSection || '').trim()) advBadges.push(`📍 ${String(ui.recDraftSection).trim()}`);
  if (draftScope !== 'auto') {
    const scLabel = scopeOptions.find(o => o.id === draftScope)?.label || draftScope;
    advBadges.push(scLabel);
  }
  if (draftTags.length) advBadges.push(`#${draftTags.join(' #')}`);
  if (selectedVenueObj) advBadges.push(`📍 ${selectedVenueObj.name}`);
  if (selectedEventNames.length) advBadges.push(`🎤 ${selectedEventNames[0]}${selectedEventNames.length > 1 ? ` 他${selectedEventNames.length - 1}` : ''}`);
  if (isDedicatedEvent && hasEventTarget) advBadges.push('🏆 大会記録専用');
  if (pendingDocs.length) advBadges.push(`📎 添付${pendingDocs.length}件`);
  if ((ui.recDraftDriveUrl || '').trim()) advBadges.push('🔗 URL設定済');
  const isAdvOpen = Boolean(ui.recAdvOpen);
  const recMmSs = formatRecDurationMMSS(ui.recSeconds || 0);
  const recEstSize = formatLiveRecEstimateText(ui.recSeconds || 0, ui.recLiveBytes || 0);

  const todayRecentMemos = (db.memos || [])
    .filter(m => String(m.practice_date || '').slice(0, 10) === practiceDate
      && (m.scope !== 'advisor_only' || isAdvisor())
      && (m.scope !== 'personal' || m.author_id === currentUser?.id))
    .slice(0, 6);

  return `
    <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start animate-fade">
      <section class="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
        <div class="flex items-start justify-between gap-1.5 flex-wrap">
          <div class="min-w-0 flex-1">
            <h2 class="text-sm font-extrabold text-slate-900">✏️ つぶやく・録音する</h2>
            <p class="text-[10px] text-slate-500 mt-0.5">曲を選んで録音やひとことメモを残せます</p>
          </div>
          <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold max-w-[55%] truncate ${isAuto ? 'bg-indigo-50 text-indigo-700' : 'bg-navy-900 text-white'}">${isAuto ? '⚡ 自動仕分け' : (isOnlyEvent ? '🏆 大会記録専用' : (isOnlyEx ? '🤸 体操・発声' : `🎼 ${esc(pickedSongObj?.title || '1曲選択中')}`))}</span>
        </div>

        ${(() => {
          const backups = (Array.isArray(ui.pendingRecBackups) ? ui.pendingRecBackups : (ui.pendingRecBackupMeta ? [ui.pendingRecBackupMeta] : []))
            .filter(b => b && (!ui.recUrl || b.id !== ui.recBackupSessionId));
          if (!backups.length) return '';
          return `
            <div class="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <p class="text-[11px] font-extrabold text-amber-950">
                  💾 未送信の録音バックアップ（${backups.length}件）
                </p>
                <span class="text-[10px] font-bold text-amber-800">最大${MAX_REC_BACKUP_ENTRIES}件まで個別保持</span>
              </div>
              <p class="text-[10px] text-amber-900 leading-relaxed">電波不良や画面終了で未送信だった録音を個別に復元・端末保存できます。</p>
              <div class="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                ${backups.map((bk, idx) => {
                  const savedLabel = bk.savedAt ? new Date(bk.savedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                  const durLabel = bk.durationSec ? `・${formatRecDurationMMSS(bk.durationSec)}` : '';
                  const sizeLabel = bk.size ? `・${formatBytesShort(bk.size)}` : '';
                  const snippet = String(bk.draftRaw || '').trim().slice(0, 32);
                  return `
                    <div class="p-2 rounded-xl bg-white border border-amber-200 flex items-center justify-between gap-2 flex-wrap">
                      <div class="min-w-0 flex-1">
                        <p class="text-[11px] font-extrabold text-slate-900 truncate">
                          #${idx + 1} ${esc(savedLabel)}（${esc(bk.ext || '音声')}${esc(durLabel)}${esc(sizeLabel)}）
                          ${bk.isPartialLive ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[9px] font-extrabold">⚡中断保護</span>' : ''}
                        </p>
                        ${snippet ? `<p class="text-[10px] text-slate-500 truncate">📝 ${esc(snippet)}</p>` : ''}
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <button type="button" data-rec-restore-id="${esc(bk.id || '')}" class="rec-restore-item-btn min-h-[44px] sm:min-h-[32px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy-950 text-[11px] font-extrabold shadow-sm">🔄 復元</button>
                        <button type="button" data-rec-dl-id="${esc(bk.id || '')}" class="rec-dl-item-btn min-h-[44px] sm:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold">📥 保存</button>
                        <button type="button" data-rec-discard-id="${esc(bk.id || '')}" class="rec-discard-item-btn min-h-[44px] sm:min-h-[32px] px-2.5 py-1.5 rounded-xl text-rose-700 hover:bg-rose-50 text-[11px] font-extrabold">破棄</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        })()}

        <form id="record-form" class="space-y-2.5">
          <!-- ⓪ 練習日バー（過去日の振り返り・別日練習の追記にも対応） -->
          ${(() => {
            const diffDaysRec = typeof daysUntil === 'function' ? daysUntil(practiceDate) : 0;
            const isFutureRec = practiceDate > todayIso;
            const isFarRec = Math.abs(diffDaysRec) > 90;
            return `
              <div class="px-3 py-2 rounded-2xl ${isPracticeToday ? 'bg-slate-50 border border-slate-200' : (isFutureRec ? 'bg-rose-50 border border-rose-300' : 'bg-amber-50 border border-amber-300')} flex items-center justify-between gap-2 flex-wrap">
                <label for="rec-practice-date" class="inline-flex items-center gap-1.5 text-[11px] font-extrabold ${isPracticeToday ? 'text-slate-700' : (isFutureRec ? 'text-rose-950' : 'text-amber-950')}">
                  <span>📅 練習日:</span>
                  <input id="rec-practice-date" type="date" max="${esc(todayIso)}" value="${esc(practiceDate)}"
                    class="min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-xl bg-white border ${isPracticeToday ? 'border-slate-200 text-slate-800' : (isFutureRec ? 'border-rose-300 text-rose-950' : 'border-amber-300 text-amber-950')} text-[11px] font-extrabold">
                </label>
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${!isPracticeToday ? `
                    <span class="text-[10px] font-extrabold ${isFutureRec ? 'text-rose-800' : 'text-amber-800'}">${isFutureRec ? '⚠️ 未来の日付です' : '過去の日付として記録'}${isFarRec ? '（90日超前・後）' : ''}</span>
                    <button type="button" id="rec-reset-today-btn" class="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">今日に戻す</button>
                  ` : `<span class="text-[10px] font-bold text-slate-500">${esc(formatJPDate(practiceDate))}（今日）</span>`}
                </div>
              </div>
            `;
          })()}

          <!-- ① ファーストビュー最優先：ワンタップ録音バー（mm:ss・推定サイズ・一時停止対応） -->
          <div class="p-3 rounded-2xl ${ui.isRecording ? (ui.isRecPaused ? 'bg-amber-50 border-2 border-amber-400' : 'bg-rose-50 border-2 border-rose-400') : 'bg-indigo-50/70 border border-indigo-200'} space-y-2 transition">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span id="rec-live-status-text" class="text-[11px] font-extrabold ${ui.isRecording ? (ui.isRecPaused ? 'text-amber-900' : 'text-rose-700') : 'text-indigo-950'}">
                ${ui.isRecording
                  ? (ui.isRecPaused ? `⏸ 一時停止中 ${recMmSs}（${recEstSize}）` : `🔴 録音中 ${recMmSs}（${recEstSize}）`)
                  : '🎙️ 録音・音声ファイルを添付（任意）'}
              </span>
              <div class="flex items-center gap-1.5 flex-wrap">
                ${ui.isRecording ? `
                  <button type="button" id="mic-pause-btn" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold shadow-sm">
                    ${ui.isRecPaused ? '▶ 再開' : '⏸ 一時停止'}
                  </button>
                ` : ''}
                <button type="button" id="mic-rec-btn" ${ui.isStartingRec ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl ${ui.isRecording ? 'bg-rose-600 hover:bg-rose-700 text-white animate-rec shadow-sm' : (ui.isStartingRec ? 'bg-slate-400 text-white cursor-wait' : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm')} text-[11px] font-extrabold">
                  ${ui.isRecording ? `⏹️ 停止 (${recMmSs})` : (ui.isStartingRec ? '🎙️ マイク準備中...' : '🎙️ ここで録音')}
                </button>
                ${!ui.isRecording ? `
                  <label class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-extrabold cursor-pointer focus-within:ring-2 focus-within:ring-indigo-500">
                    📎 音声選択
                    <input id="rec-file-input" type="file" accept="audio/*,video/*" class="sr-only">
                  </label>
                ` : ''}
              </div>
            </div>
            ${ui.isRecording ? `
              <p class="text-[10px] font-bold ${ui.isRecPaused ? 'text-amber-800' : 'text-rose-700'}">
                💡 録音したまま「🎼 曲」や「🏠 今日」を開いても、画面上部の録音バーから停止・再開できます
              </p>
            ` : ''}
            ${ui.recUrl ? `
              <div class="p-2.5 rounded-xl bg-white border ${ui.recLastBackupStatus === 'failed' ? 'border-amber-300' : 'border-indigo-200'} space-y-1.5">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-[10px] font-extrabold ${ui.recLastBackupStatus === 'failed' ? 'text-amber-800' : 'text-emerald-700'} break-words">
                    ${ui.recLastBackupStatus === 'saved'
                      ? `✅ 録音準備完了（${esc(ui.recExt)}${ui.recBlob?.size ? `・${esc(formatBytesShort(ui.recBlob.size))}` : ''} ／ 端末バックアップ保護済）`
                      : (ui.recLastBackupStatus === 'failed'
                          ? `⚠️ 録音準備完了（${esc(ui.recExt)}${ui.recBlob?.size ? `・${esc(formatBytesShort(ui.recBlob.size))}` : ''} ／ 自動バックアップ不可：念のため「📥端末に保存」を推奨）`
                          : `✅ 録音準備完了（${esc(ui.recExt)}${ui.recBlob?.size ? `・${esc(formatBytesShort(ui.recBlob.size))}` : ''}）`)}
                  </span>
                  <div class="flex items-center justify-between gap-3 w-full pt-1 border-t border-slate-100">
                    <button type="button" id="rec-download-local" class="min-h-[44px] px-3 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[11px] font-extrabold text-indigo-700">📥 端末に保存</button>
                    <button type="button" id="rec-clear-audio" class="min-h-[44px] px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-extrabold text-rose-700">🗑️ 削除</button>
                  </div>
                </div>
                ${isVideoPreview
                  ? `<video controls src="${esc(ui.recUrl)}" class="w-full max-h-48 rounded-lg bg-black"></video>`
                  : `<audio controls src="${esc(ui.recUrl)}" class="w-full h-9"></audio>`}
              </div>
            ` : ''}
          </div>

          <!-- ② 対象曲ピル（単一選択で行分裂を防止・現在コマ曲を自動選択） -->
          <div class="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[10px] font-extrabold text-indigo-900">
                ${todayPrioritySongs.length ? `🕒 ${isPracticeToday ? '今日の練習曲' : `${esc(formatShortDate(practiceDate))}の練習曲`}（1曲タップで選択）` : '🎼 対象曲（未選択で自動判定）'}
              </span>
              ${ui.recAutoSlotTarget && !isAuto ? `<span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[9px] font-extrabold">🕒 ${esc(ui.recAutoSlotTarget)}</span>` : ''}
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button type="button" data-rec-chip="auto" class="rec-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border ${isAuto ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white text-slate-600 border-slate-200'}">⚡ 自動判定</button>
              <button type="button" data-rec-chip="__exercise__" class="rec-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border ${isOnlyEx ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}">${isOnlyEx ? '✓ ' : ''}🤸 体操・発声</button>
              ${todayPrioritySongs.map(s => {
                const picked = pickedTarget === s.id;
                return `<button type="button" data-rec-chip="${esc(s.id)}" class="rec-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${picked ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-indigo-50/80 hover:bg-indigo-100 text-indigo-950 border-indigo-300'}">${picked ? '✓ ' : '🕒 '}${esc(s.title)}</button>`;
              }).join('')}
              ${todayPrioritySongs.length && otherActiveSongs.length ? `
                <button type="button" id="rec-toggle-other-songs-btn" aria-expanded="${showOtherSongs ? 'true' : 'false'}" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-slate-600">
                  ${showOtherSongs ? '▲ 他曲を閉じる' : `＋ 他の曲 (${otherActiveSongs.length})`}
                </button>
              ` : ''}
            </div>
            ${showOtherSongs && otherActiveSongs.length ? `
              <div class="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/70">
                ${otherActiveSongs.map(s => {
                  const picked = pickedTarget === s.id;
                  return `<button type="button" data-rec-chip="${esc(s.id)}" class="rec-chip px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border ${picked ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white text-slate-700 border-slate-200'}">${picked ? '✓ ' : ''}🎼 ${esc(s.title)}</button>`;
                }).join('')}
              </div>
            ` : ''}
          </div>

          <!-- ③ 本文入力（シンプル1ボックス） -->
          <div>
            <textarea id="rec-raw" rows="3" placeholder="${isOnlyEx ? '例：今日のユニコーンのあと、ブレスが深くなって高音が出しやすかった！' : (isOnlyEvent ? '例：ステージ上の反響が良く、ピアニッシモの子音も客席まで届きやすかった' : '例：24小節、ソプラノの入りが遅れがち。浅く速いブレスを揃えると良くなりそう！')}"
              class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-sm leading-relaxed">${esc(ui.recDraftRaw || '')}</textarea>
          </div>

          <!-- 2階層目：詳細オプションアコーディオン（小節・公開範囲・観点タグ・会場・本番・添付・共有URL） -->
          <div class="rounded-2xl border ${advBadges.length ? 'border-indigo-300 bg-indigo-50/30' : 'border-slate-200 bg-slate-50/70'} overflow-hidden">
            <button type="button" id="rec-toggle-adv-btn" aria-expanded="${isAdvOpen ? 'true' : 'false'}"
              class="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition">
              <div class="min-w-0 flex items-center gap-1.5 flex-wrap">
                <span class="text-[11px] font-extrabold text-slate-700">${isAdvOpen ? '▲' : '＋'} 詳細設定（小節・公開範囲・タグ・本番・添付）</span>
                ${advBadges.map(b => `<span class="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[9px] font-extrabold">${esc(b)}</span>`).join('')}
              </div>
              <span class="text-[10px] font-bold text-slate-500 shrink-0">${isAdvOpen ? '閉じる' : '開く'}</span>
            </button>

            <div class="${isAdvOpen ? 'p-3 pt-2.5 border-t border-slate-200/80 space-y-2.5 bg-white' : 'hidden'}">
              ${(!isOnlyEx && !isOnlyEvent) ? `
                <div class="space-y-2 pb-2 border-b border-slate-100">
                  <div>
                    <label for="rec-section" class="block text-[10px] font-extrabold text-slate-600 mb-1">📍 小節・練習番号（本文に「24小節」等と書けば自動検出されます）</label>
                    <input id="rec-section" type="text" value="${esc(ui.recDraftSection || '')}" placeholder="例：24小節〜 / 練習番号B" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                  </div>

                  <div class="space-y-1">
                    <div class="flex items-center justify-between">
                      <span class="text-[10px] font-extrabold text-slate-600">公開範囲</span>
                      ${draftScope === 'personal' ? '<span class="text-[10px] font-bold text-indigo-700">🔒 他の部員には表示されません</span>' : ''}
                    </div>
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1.5 rounded-2xl">
                      ${scopeOptions.map(opt => `
                        <button type="button" data-rec-scope="${opt.id}"
                          class="rec-scope-btn min-h-[44px] py-2 px-1 rounded-xl text-[11px] font-extrabold transition ${draftScope === opt.id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}">
                          ${opt.label}
                        </button>
                      `).join('')}
                    </div>
                  </div>

                  ${draftScope === 'part' ? `
                    <div>
                      <label for="rec-target-part" class="block text-[10px] font-extrabold text-slate-600 mb-1">対象パート（未選択時は自動判定）</label>
                      <select id="rec-target-part" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                        <option value="">自動判定（本文 / 自分のパート）</option>
                        ${allParts.map(pt => `<option value="${esc(pt)}" ${draftPart === pt ? 'selected' : ''}>${esc(pt)}</option>`).join('')}
                      </select>
                    </div>
                  ` : ''}

                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="text-[10px] font-extrabold text-slate-500 shrink-0">🏷️ 観点:</span>
                    ${tagChoices.map(t => {
                      const on = draftTags.includes(t);
                      return `<button type="button" data-rec-tag="${esc(t)}" class="rec-tag-chip px-2.5 py-1 rounded-full text-[10px] font-extrabold border transition ${on ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white hover:bg-indigo-50 text-slate-600 border-slate-200'}">${on ? '✓ ' : '#'}${esc(t)}</button>`;
                    }).join('')}
                    ${draftTags.length ? `<button type="button" id="rec-clear-tags" class="text-[10px] font-bold text-indigo-600 underline ml-1">解除</button>` : ''}
                  </div>
                </div>
              ` : ''}
              ${typeof buildVenueSelectOptionsHTML === 'function' && getVenuesList().length ? `
                <div class="p-2.5 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 space-y-1">
                  <label for="rec-venue-id" class="block text-[10px] font-extrabold text-emerald-950">📍 関連する会場（会場DBの音響・設備ログにも表示）</label>
                  <select id="rec-venue-id" class="w-full px-3 py-2 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-slate-800">
                    ${buildVenueSelectOptionsHTML(ui.recVenueId || '', '（関連する会場なし）')}
                  </select>
                </div>
              ` : ''}

              ${eventsForRec.length ? `
                <div class="p-2.5 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-2">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <label for="rec-linked-event" class="text-[10px] font-extrabold text-amber-950">🎤 関連する本番・大会（大会記録にも連動）</label>
                    <button type="button" id="rec-ai-suggest-ev-btn" class="px-2 py-0.5 rounded-lg bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 text-[10px] font-extrabold transition">⚡ 候補を自動提案</button>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    ${eventsForRec.slice(0, 8).map(ev => {
                      const token = `__event__:${ev.id}`;
                      const picked = selectedEventIds.includes(ev.id);
                      return `<button type="button" data-rec-chip="${esc(token)}" class="rec-chip px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${picked ? 'bg-violet-600 text-white border-violet-600' : 'bg-white hover:bg-violet-50 text-violet-900 border-violet-200'}">${picked ? '✓ ' : ''}🎤 ${esc(ev.name)}<span class="opacity-75 text-[9px] ml-1">${esc(formatShortDate(ev.date))}</span></button>`;
                    }).join('')}
                  </div>
                  ${Array.isArray(ui.recAiEventSuggestions) && ui.recAiEventSuggestions.length ? `
                    <div class="p-2 rounded-xl bg-violet-50/70 border border-violet-200 space-y-1">
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-[10px] font-extrabold text-violet-900">⚡ 自動提案候補（タップで選択）</span>
                        <button type="button" id="rec-ai-ev-clear" class="text-[10px] font-bold text-slate-500">閉じる</button>
                      </div>
                      <div class="flex flex-wrap gap-1.5">
                        ${ui.recAiEventSuggestions.map(sg => {
                          const ev = eventsForRec.find(e => String(e.id) === String(sg.event_id));
                          if (!ev) return '';
                          const picked = selectedEventIds.includes(ev.id);
                          return `<button type="button" data-rec-pick-ai-ev="${esc(ev.id)}" class="rec-pick-ai-ev-btn px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition ${picked ? 'bg-violet-600 text-white border-violet-600' : 'bg-white hover:bg-violet-100 text-violet-950 border-violet-300'}">${picked ? '✓ ' : '🎤 '}${esc(ev.name)} <span class="${picked ? 'opacity-85' : 'text-slate-500'} font-normal">(${esc(sg.reason || '候補')})</span></button>`;
                        }).join('')}
                      </div>
                    </div>
                  ` : ''}
                  <select id="rec-linked-event" class="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold text-slate-800">
                    <option value="">（一覧から本番・大会を選ぶ／解除する）</option>
                    ${eventsForRec.map(ev => `<option value="${esc(ev.id)}" ${draftLinkedEventId === ev.id ? 'selected' : ''}>${esc(formatShortDate(ev.date))} ${esc(ev.name)}</option>`).join('')}
                  </select>

                  ${(hasEventTarget || draftLinkedEventId) ? `
                    <div class="p-2.5 rounded-xl bg-violet-50/80 border border-violet-200 space-y-2">
                      <div class="space-y-1">
                        <span class="text-[10px] font-extrabold text-violet-950">📌 投稿モード（曲メモ機能を残すか、大会記録専用にするか）</span>
                        <div class="grid grid-cols-2 gap-1 bg-white border border-violet-200 p-0.5 rounded-xl">
                          <button type="button" data-rec-ev-mode="linked"
                            class="rec-ev-mode-btn py-1.5 px-2 rounded-lg text-[10px] font-extrabold transition ${!isOnlyEvent ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
                            💬 通常曲メモ＋本番リンク
                          </button>
                          <button type="button" data-rec-ev-mode="event_only"
                            class="rec-ev-mode-btn py-1.5 px-2 rounded-lg text-[10px] font-extrabold transition ${isOnlyEvent ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}">
                            🏆 大会記録専用メモ
                          </button>
                        </div>
                      </div>
                      <div class="flex items-center justify-between gap-2 flex-wrap">
                        <span class="text-[10px] font-extrabold text-violet-950">🎤 ${isOnlyEvent ? '大会記録の公開範囲' : '本番連携時の顧問限定'}</span>
                        <div class="inline-flex rounded-xl bg-white border border-violet-200 p-0.5">
                          <button type="button" data-rec-ev-scope="all" class="rec-ev-scope-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${draftEventScope !== 'advisor_only' ? 'bg-indigo-600 text-white' : 'text-slate-600'}">🏫 通常公開</button>
                          ${isAdvisor() ? `<button type="button" data-rec-ev-scope="advisor_only" class="rec-ev-scope-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${draftEventScope === 'advisor_only' ? 'bg-amber-600 text-white' : 'text-slate-600'}">🔒 顧問のみ</button>` : ''}
                        </div>
                      </div>
                      <div class="space-y-1">
                        <span class="text-[10px] font-extrabold text-violet-950">🏷️ 大会記録の観点タグ（任意）</span>
                        <div class="flex flex-wrap gap-1">
                          ${evTagChoices.map(t => {
                            const on = draftEventTag === t;
                            return `<button type="button" data-rec-ev-tag="${esc(t)}" class="rec-ev-tag-chip px-2.5 py-1 rounded-full text-[10px] font-extrabold border ${on ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-slate-600 border-slate-200'}">${on ? '✓ ' : ''}${esc(t)}</button>`;
                          }).join('')}
                        </div>
                      </div>
                    </div>
                  ` : ''}
                </div>
              ` : ''}

              <!-- PDF・画像ファイル添付 -->
              <div class="p-2.5 rounded-2xl bg-sky-50/60 border border-sky-200 space-y-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span class="text-[11px] font-extrabold text-sky-950">📎 PDF・画像を添付（最大5件）</span>
                    <p class="text-[10px] text-sky-800/80">講評・配布資料など（1件15MBまで）</p>
                  </div>
                  <label class="px-2.5 py-1 rounded-xl bg-white hover:bg-sky-50 border border-sky-300 text-sky-900 text-[10px] font-extrabold cursor-pointer shrink-0 focus-within:ring-2 focus-within:ring-indigo-500">
                    ＋ ファイルを選ぶ
                    <input id="rec-doc-files" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple class="sr-only">
                  </label>
                </div>
                ${pendingDocs.length ? `
                  <div class="space-y-1">
                    ${pendingDocs.map((f, idx) => `
                      <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-sky-200 text-[11px]">
                        <span class="font-bold text-slate-800 truncate">${String(f.type || '').includes('pdf') || /\.pdf$/i.test(f.name || '') ? '📄' : '🖼️'} ${esc(f.name || 'ファイル')} <span class="text-slate-400 font-normal">(${esc(formatBytesShort(f.size))})</span></span>
                        <div class="flex items-center gap-1.5 shrink-0">
                          <button type="button" data-rec-doc-del="${idx}" class="rec-doc-del-btn min-h-[44px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-[11px] font-extrabold text-rose-700 shrink-0">削除</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                ` : ''}
              </div>

              <!-- 外部共有リンク直接貼り付け -->
              <div>
                <label for="rec-drive-url" class="block text-[10px] font-extrabold text-slate-600 mb-1">🔗 Googleドライブ・YouTube等の共有リンク（任意）</label>
                <input id="rec-drive-url" type="url" value="${esc(ui.recDraftDriveUrl || '')}" placeholder="https://drive.google.com/... または YouTube URL" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              </div>
            </div>
          </div>

          <div class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-bold text-slate-700 flex items-center justify-between gap-2 flex-wrap">
            <span>送信先：<strong class="text-slate-900">${isAuto ? '⚡ 自動仕分け' : (isOnlyEvent ? '🏆 大会記録専用' : (isOnlyEx ? '🤸 体操・発声' : `🎼 ${esc(pickedSongObj?.title || '1曲選択中')}`))}</strong></span>
            <span>公開範囲：<strong class="text-slate-900">${esc(scopeOptions.find(o => o.id === draftScope)?.label || draftScope)}</strong></span>
          </div>
          <button type="submit" id="rec-submit-btn" ${(ui.isRecording || ui.isSubmittingRec) ? 'disabled' : ''}
            class="w-full py-3.5 rounded-2xl ${(ui.isRecording || ui.isSubmittingRec) ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : (isOnlyEx ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : (isOnlyEvent ? 'bg-amber-600 hover:bg-amber-700 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white'))} text-sm font-extrabold shadow-md transition">
            ${ui.isRecording ? '🎙️ 録音中（先に停止を押してください）' : (ui.isSubmittingRec ? '⏳ 送信中...' : (isOnlyEvent ? '🏆 大会記録メモを保存する' : '✨ つぶやきを記録する'))}
          </button>
        </form>
      </section>

      <div class="lg:col-span-5 space-y-3.5">
        ${ui.lastSavedMemos.length ? `
          <section class="p-4 rounded-3xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-xs font-extrabold text-emerald-900">✅ 記録しました！（${ui.lastSavedMemos.length}件）</p>
              <button type="button" id="close-last-saved" class="text-[10px] font-bold text-emerald-700">閉じる</button>
            </div>
            ${ui.lastSavedMemos.map(m => {
              const savedSongTitle = m.song_id ? ((db.songs || []).find(s => s.id === m.song_id)?.title || '') : '';
              return `
              <div class="p-2.5 rounded-2xl bg-white border border-emerald-200 text-xs text-slate-800 space-y-1">
                <div class="flex items-center gap-1.5 flex-wrap text-[10px] font-extrabold">
                  <span class="px-1.5 py-0.5 rounded ${m.kind === 'exercise' ? 'bg-emerald-100 text-emerald-800' : (m.scope === 'personal' ? 'bg-slate-200 text-slate-700' : 'bg-indigo-50 text-indigo-800')}">
                    ${m.kind === 'exercise' ? '🤸 体操・発声' : (m.scope === 'personal' ? '🔒 個人メモ' : esc(m.target_part || '全体'))}
                  </span>
                  ${m.kind === 'song' ? `<span class="px-1.5 py-0.5 rounded ${savedSongTitle ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-600'}">${savedSongTitle ? `🎼 ${esc(savedSongTitle)}` : '💬 曲未指定'}</span>` : ''}
                  ${m.section ? `<span class="text-slate-500">${esc(m.section)}</span>` : ''}
                  ${Array.isArray(m.tags) && m.tags.length ? m.tags.map(t => `<span class="px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-extrabold">#${esc(t)}</span>`).join('') : ''}
                </div>
                <p class="whitespace-pre-wrap break-words">${esc(m.summary)}</p>
              </div>
            `;
            }).join('')}
          </section>
        ` : ''}

        <!-- PC・iPad横画面用：重複投稿防止にも役立つ「今日の最新つぶやき」プレビュー -->
        <section class="hidden lg:block bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-2.5 shadow-sm">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-extrabold text-slate-900">💭 ${isPracticeToday ? '今日' : esc(formatShortDate(practiceDate))}の最新つぶやき（${todayRecentMemos.length}件）</h3>
            <button type="button" data-jump-tab="voices" class="jump-tab-btn text-[10px] font-extrabold text-indigo-600">一覧へ ›</button>
          </div>
          ${todayRecentMemos.length ? `
            <div class="space-y-2">
              ${todayRecentMemos.map(m => {
                const st = (db.songs || []).find(s => s.id === m.song_id)?.title || '';
                return `
                  <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div class="flex items-center justify-between gap-2 flex-wrap text-[10px]">
                      <div class="flex items-center gap-1 flex-wrap font-extrabold">
                        ${m.kind === 'exercise'
                          ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">🤸 体操・発声</span>'
                          : `<span class="px-1.5 py-0.5 rounded bg-navy-900 text-amber-300">${esc(parseMeasureInfo(m.section).badge)}</span>`}
                        ${st ? `<span class="text-indigo-800">${esc(st)}</span>` : ''}
                        ${m.scope === 'personal' ? '<span class="text-slate-500">🔒個人</span>' : ''}
                      </div>
                      <span class="text-slate-400">${esc(displayMemoAuthor(m))}</span>
                    </div>
                    <p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words line-clamp-3">${esc(m.summary || m.raw_text)}</p>
                  </div>
                `;
              }).join('')}
            </div>
          ` : '<p class="text-xs text-slate-400 py-4 text-center">まだ今日のつぶやきはありません</p>'}
        </section>
      </div>
    </div>
  `;
}

function bindRecordEvents() {
  // 未送信のIndexedDB録音バックアップがあれば自動検知して復元バナーを表示
  if (!ui.recBackupChecked) {
    ui.recBackupChecked = true;
    syncRecBackupsStateFromIDB().then(entries => {
      if (entries.length && ui.tab === 'record') {
        syncRecordDraftFromDOM();
        const activeEl = document.activeElement;
        if (!activeEl || (activeEl.id !== 'rec-raw' && activeEl.id !== 'rec-section')) {
          renderView();
        }
      }
    });
  }

  document.querySelectorAll('.rec-restore-item-btn').forEach(btn => btn.addEventListener('click', async () => {
    const targetId = btn.dataset.recRestoreId || '';
    const rec = await loadPendingRecordingBackup(targetId);
    if (!rec || !rec.blob) {
      await syncRecBackupsStateFromIDB();
      renderView();
      return;
    }
    syncRecordDraftFromDOM();
    revokeRecPreviewUrl();
    ui.recBlob = rec.blob;
    ui.recMime = rec.mimeType || rec.blob.type || 'audio/webm';
    ui.recExt = rec.ext || 'webm';
    ui.recBackupSessionId = rec.id || targetId;
    ui.recLastBackupStatus = 'saved';
    ui.recUrl = URL.createObjectURL(rec.blob);
    if (rec.practiceDate && typeof ui.recPracticeDate !== 'undefined') ui.recPracticeDate = rec.practiceDate;
    if (!ui.recDraftRaw && rec.draftRaw) ui.recDraftRaw = rec.draftRaw;
    if (!ui.recDraftSection && rec.draftSection) ui.recDraftSection = rec.draftSection;
    if ((!ui.recDraftScope || ui.recDraftScope === 'auto') && rec.draftScope) ui.recDraftScope = rec.draftScope;
    if ((!ui.recEventScope || ui.recEventScope === 'all') && rec.eventScope) ui.recEventScope = rec.eventScope;
    if (!ui.recLinkedEventId && rec.linkedEventId) ui.recLinkedEventId = rec.linkedEventId;
    if (!ui.recVenueId && rec.venueId) ui.recVenueId = rec.venueId;
    if (!ui.recordTargets.length && Array.isArray(rec.recordTargets) && rec.recordTargets.length) {
      ui.recordTargets = [...rec.recordTargets];
    }
    renderView();
    showToast('🔄 未送信の録音バックアップを復元しました！', 'success');
  }));

  document.querySelectorAll('.rec-dl-item-btn').forEach(btn => btn.addEventListener('click', async () => {
    const targetId = btn.dataset.recDlId || '';
    const rec = await loadPendingRecordingBackup(targetId);
    if (rec?.blob) {
      triggerBlobLocalDownload(rec.blob, rec.ext || 'm4a');
      showToast('📥 バックアップ録音を端末に保存しました', 'success');
    }
  }));

  document.querySelectorAll('.rec-discard-item-btn').forEach(btn => btn.addEventListener('click', async () => {
    const targetId = btn.dataset.recDiscardId || '';
    if (!targetId) return;
    const ok = await openConfirmDialog({
      title: '録音バックアップの破棄',
      message: 'この未送信録音バックアップを端末から完全に破棄しますか？（元に戻せません）',
      confirmLabel: '破棄する',
      cancelLabel: 'キャンセル',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    await clearPendingRecordingBackup(targetId);
    renderView();
    showToast('未送信バックアップを破棄しました', 'info');
  }));

  // サイドバーや「一覧へ」で他画面へ移動しても入力中のつぶやき本文・小節・URL・パートが消えないようリアルタイム同期
  ['rec-raw', 'rec-section', 'rec-drive-url'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', syncRecordDraftFromDOM);
  });
  let _recDateSwitchSeq = 0;
  document.getElementById('rec-practice-date')?.addEventListener('change', async e => {
    syncRecordDraftFromDOM();
    const nextDate = String(e.target?.value || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
    const seq = ++_recDateSwitchSeq;
    ui.recPracticeDate = nextDate;
    ui.recAutoSlotTarget = '';
    if (typeof ensurePracticeDateLoaded === 'function') {
      await ensurePracticeDateLoaded(nextDate);
      if (seq !== _recDateSwitchSeq) return;
    }
    if (ui.tab === 'record') renderView();
  });
  document.getElementById('rec-reset-today-btn')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recPracticeDate = getTodayISO();
    ui.recAutoSlotResolvedDate = '';
    renderView();
  });
  document.getElementById('rec-toggle-other-songs-btn')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recOtherSongsOpen = !ui.recOtherSongsOpen;
    renderView();
  });
  document.getElementById('rec-target-part')?.addEventListener('change', syncRecordDraftFromDOM);
  document.getElementById('rec-venue-id')?.addEventListener('change', syncRecordDraftFromDOM);
  document.getElementById('rec-linked-event')?.addEventListener('change', e => {
    syncRecordDraftFromDOM();
    const val = String(e.target?.value || '').trim();
    const nonEv = (ui.recordTargets || []).filter(t => !String(t).startsWith('__event__:'));
    if (val) {
      const token = `__event__:${val}`;
      const existingEvs = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:'));
      const nextEvs = existingEvs.includes(token) ? existingEvs : [token, ...existingEvs.filter(x => x !== token)];
      ui.recordTargets = [...nonEv, ...nextEvs];
      ui.recLinkedEventId = val;
    } else {
      ui.recordTargets = nonEv;
      ui.recLinkedEventId = '';
    }
    renderView();
  });

  // Phase 2-2: つぶやき内容から関連本番AI候補を提案（自動選択なし）
  document.getElementById('rec-ai-suggest-ev-btn')?.addEventListener('click', async e => {
    syncRecordDraftFromDOM();
    const btn = e.currentTarget;
    const text = String(ui.recDraftRaw || '').trim();
    const pickedSongId = (ui.recordTargets || []).find(t => t !== '__exercise__' && !String(t).startsWith('__event__:'));
    const songTitle = pickedSongId ? ((db.songs || []).find(s => s.id === pickedSongId)?.title || '') : '';
    const eventsList = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
    if (!text && !songTitle) {
      showToast('先に本文または対象曲を入力してから候補を提案してください', 'warn');
      return;
    }
    btn.disabled = true;
    btn.textContent = '提案中…';
    try {
      const r = await fetchAiEventSuggestionsForMemo({
        text,
        songTitle,
        practiceDate: getEffectiveRecPracticeDate(),
        eventsList
      });
      if (!r.ok) { showToast(r.error, 'warn'); return; }
      ui.recAiEventSuggestions = r.suggestions || [];
      renderView();
      if (!ui.recAiEventSuggestions.length) {
        showToast('関連性が高そうな本番候補は見つかりませんでした', 'info');
      } else {
        showToast(`⚡ 関連本番の候補を${ui.recAiEventSuggestions.length}件提案しました（タップで選択できます）`, 'success');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '⚡ 候補を自動提案';
    }
  });

  document.getElementById('rec-ai-ev-clear')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recAiEventSuggestions = [];
    renderView();
  });

  document.querySelectorAll('.rec-pick-ai-ev-btn').forEach(b => b.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const evId = b.dataset.recPickAiEv || '';
    if (evId) {
      const token = `__event__:${evId}`;
      const idx = ui.recordTargets.indexOf(token);
      if (idx >= 0) {
        ui.recordTargets.splice(idx, 1);
        const rem = ui.recordTargets.find(t => String(t).startsWith('__event__:'));
        ui.recLinkedEventId = rem ? String(rem).slice('__event__:'.length) : '';
      } else {
        ui.recordTargets.push(token);
        ui.recLinkedEventId = evId;
      }
    }
    renderView();
    showToast('🎤 関連本番を選択しました（投稿ボタンで確定します）', 'info');
  }));

  document.getElementById('rec-doc-files')?.addEventListener('change', e => {
    syncRecordDraftFromDOM();
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const cur = Array.isArray(ui.recPendingFiles) ? [...ui.recPendingFiles] : [];
    for (const f of files) {
      if (cur.length >= (typeof COMP_ATTACHMENT_MAX_FILES !== 'undefined' ? COMP_ATTACHMENT_MAX_FILES : 5)) {
        showToast('添付ファイルは1回の投稿につき最大5件までです', 'warn');
        break;
      }
      const errMsg = typeof validatePrivateAttachmentFile === 'function' ? validatePrivateAttachmentFile(f) : '';
      if (errMsg) {
        showToast(errMsg, 'warn');
        continue;
      }
      cur.push(f);
    }
    ui.recPendingFiles = cur;
    renderView();
  });

  document.querySelectorAll('.rec-doc-del-btn').forEach(b => b.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const idx = Number(b.dataset.recDocDel);
    if (Array.isArray(ui.recPendingFiles)) {
      ui.recPendingFiles.splice(idx, 1);
    }
    renderView();
  }));

  document.querySelectorAll('.rec-tag-chip').forEach(btn => btn.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const t = btn.dataset.recTag || '';
    if (!t) return;
    const cur = Array.isArray(ui.recDraftTags) ? [...ui.recDraftTags] : [];
    const idx = cur.indexOf(t);
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push(t);
    ui.recDraftTags = cur;
    renderView();
  }));

  document.getElementById('rec-clear-tags')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recDraftTags = [];
    renderView();
  });

  document.querySelectorAll('.rec-chip').forEach(chip => chip.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const v = chip.dataset.recChip;
    ui.recAutoSlotTarget = '';
    ui.recAutoSlotResolvedDate = getEffectiveRecPracticeDate();
    if (v === 'auto') {
      ui.recordTargets = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:'));
    } else if (String(v).startsWith('__event__:')) {
      const evId = String(v).slice('__event__:'.length);
      const i = ui.recordTargets.indexOf(v);
      if (i >= 0) {
        ui.recordTargets.splice(i, 1);
        const rem = ui.recordTargets.find(t => String(t).startsWith('__event__:'));
        ui.recLinkedEventId = rem ? String(rem).slice('__event__:'.length) : '';
      } else {
        ui.recordTargets.push(v);
        ui.recLinkedEventId = evId;
      }
    } else {
      // 単一対象選択（複数曲同時選択による1投稿→複数行分裂を防止）
      const evTokens = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:'));
      const curNonEv = (ui.recordTargets || []).filter(t => !String(t).startsWith('__event__:'));
      const alreadyPicked = curNonEv.length === 1 && curNonEv[0] === v;
      ui.recordTargets = alreadyPicked ? evTokens : [v, ...evTokens];
      if (!alreadyPicked && ui.recIsDedicatedEventMemo) {
        ui.recIsDedicatedEventMemo = false;
      }
    }
    renderView();
  }));

  document.querySelectorAll('.rec-scope-btn').forEach(btn => btn.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recDraftScope = btn.dataset.recScope || 'auto';
    renderView();
  }));

  document.getElementById('rec-toggle-adv-btn')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recAdvOpen = !ui.recAdvOpen;
    renderView();
  });

  document.getElementById('mic-pause-btn')?.addEventListener('click', () => {
    togglePauseActiveRecording();
  });

  document.querySelectorAll('.rec-ev-mode-btn').forEach(btn => btn.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const toDedicated = btn.dataset.recEvMode === 'event_only';
    ui.recIsDedicatedEventMemo = toDedicated;
    if (toDedicated) {
      // 大会記録専用メモへ切り替えた際は曲・発声チップを解除して意図通りの専用メモにする
      ui.recordTargets = (ui.recordTargets || []).filter(t => String(t).startsWith('__event__:'));
    }
    renderView();
  }));

  document.querySelectorAll('.rec-ev-scope-btn').forEach(btn => btn.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.recEventScope = btn.dataset.recEvScope === 'advisor_only' ? 'advisor_only' : 'all';
    renderView();
  }));

  document.querySelectorAll('.rec-ev-tag-chip').forEach(btn => btn.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    const t = btn.dataset.recEvTag || '';
    ui.recEventTag = ui.recEventTag === t ? '' : t;
    renderView();
  }));

  document.getElementById('mic-rec-btn')?.addEventListener('click', async e => {
    if (ui.isStartingRec) return;
    syncRecordDraftFromDOM();
    if (ui.isRecording) {
      stopActiveRecording();
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
      showToast('お使いのブラウザはアプリ内マイク録音に対応していません（「📎 音声選択」をご利用ください）', 'error');
      return;
    }

    ui.isStartingRec = true;
    const micBtn = e.currentTarget;
    if (micBtn) {
      micBtn.disabled = true;
      micBtn.textContent = '🎙️ マイク準備中...';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // 権限ダイアログ待機中にログアウトや別ストリーム起動が起きた場合は即解放してリークを防ぐ
      if (!currentUser || ui.isRecording || ui.recStream) {
        try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        return;
      }
      ensurePersistentRecStorage();
      const preferred = pickSupportedAudioMime();
      const mr = createOptimizedMediaRecorder(stream, preferred);
      const chunks = [];
      const liveSessionId = genId('recsess');
      const liveMime = mr.mimeType || preferred.mimeType || 'audio/webm';
      const liveExt = liveMime.includes('mp4') ? 'm4a' : (liveMime.includes('ogg') ? 'ogg' : preferred.ext);
      let liveIdb = null;
      try {
        liveIdb = await openRecBackupIDB();
      } catch (_) {
        liveIdb = null;
      }
      _liveRecState = {
        sessionId: liveSessionId,
        chunks,
        mimeType: liveMime,
        ext: liveExt,
        idb: liveIdb,
        dirtyChunks: 0,
        flushedChunkCount: 0,
        flushing: false
      };
      ui.recBackupSessionId = liveSessionId;
      ui.recLastBackupStatus = liveIdb ? 'none' : 'failed';
      ui.recLiveBytes = 0;

      const closeLiveRecHandle = () => {
        if (_liveRecState && _liveRecState.sessionId === liveSessionId) {
          const handle = _liveRecState.idb;
          _liveRecState = null;
          if (handle) {
            setTimeout(() => { try { handle.close(); } catch (_) {} }, 400);
          }
        }
      };

      mr.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
          ui.recLiveBytes = (ui.recLiveBytes || 0) + ev.data.size;
          if (_liveRecState && _liveRecState.sessionId === liveSessionId) {
            _liveRecState.dirtyChunks += 1;
            if (_liveRecState.dirtyChunks >= LIVE_REC_CHUNK_FLUSH_INTERVAL_CHUNKS) {
              flushActiveLiveRecordingChunksSync('periodic');
            }
          }
          updateLiveRecordingDomIndicators();
        }
      };
      mr.onerror = () => {
        if (_liveRecState && _liveRecState.chunks.length) {
          flushActiveLiveRecordingChunksSync('error');
        }
        closeLiveRecHandle();
        clearInterval(ui.recTimer);
        ui.recTimer = null;
        ui.isRecording = false;
        ui.isRecPaused = false;
        ui.mediaRecorder = null;
        ui.recStream = null;
        updateLiveRecordingDomIndicators();
        try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        syncRecBackupsStateFromIDB().then(() => {
          if (ui.tab === 'record') renderView();
        });
        showToast('録音中にエラーが発生しました（直前までの音声はバックアップを確認してください）', 'error');
      };
      mr.onstop = async () => {
        if (ui.tab === 'record') syncRecordDraftFromDOM();
        closeLiveRecHandle();
        clearInterval(ui.recTimer);
        ui.recTimer = null;
        ui.isRecording = false;
        ui.isRecPaused = false;
        ui.mediaRecorder = null;
        ui.recStream = null;
        updateLiveRecordingDomIndicators();
        try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        revokeRecPreviewUrl();

        const actualType = mr.mimeType || preferred.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: actualType });
        ui.recBlob = blob;
        ui.recUploadedAudio = null;
        ui.recDraftRowIds = {};
        ui.recUrl = URL.createObjectURL(blob);
        ui.recMime = actualType;
        ui.recExt = actualType.includes('mp4') ? 'm4a' : (actualType.includes('ogg') ? 'ogg' : preferred.ext);
        const backupRes = await savePendingRecordingBackup(blob, {
          sessionId: liveSessionId,
          mimeType: ui.recMime,
          ext: ui.recExt,
          durationSec: ui.recSeconds || 0,
          isPartialLive: false
        });
        if (ui.tab === 'record') {
          renderView();
          if (backupRes?.ok) {
            showToast(`🎙️ 録音完了（${formatBytesShort(blob.size)}・端末バックアップ保護済）`, 'success');
          } else {
            showToast(`⚠️ 録音完了（${formatBytesShort(blob.size)}）※自動バックアップ不可のため送信前に必要に応じ「📥端末に保存」してください`, 'warn');
          }
        } else {
          showToast(
            backupRes?.ok
              ? `🎙️ 録音完了（${formatBytesShort(blob.size)}）—「✏️ つぶやく」タブから投稿できます`
              : `⚠️ 録音完了（${formatBytesShort(blob.size)}・自動バックアップ不可）— 早めに「✏️ つぶやく」タブから保存してください`,
            backupRes?.ok ? 'success' : 'warn'
          );
        }
      };

      ui.recStream = stream;
      ui.mediaRecorder = mr;
      ui.recStartedAtMs = Date.now();
      ui.recPausedAccumMs = 0;
      ui.recPausedAtMs = 0;
      ui.recSeconds = 0;
      ui.isRecPaused = false;
      ui.isRecording = true;
      // iOS Safari 等での長時間録音メモリ膨張を防ぐため 1000ms ごとにチャンク送出
      mr.start(1000);
      clearInterval(ui.recTimer);
      ui.recTimer = setInterval(() => {
        ui.recSeconds = computeRecSeconds();
        updateLiveRecordingDomIndicators();
      }, 1000);
      updateLiveRecordingDomIndicators();
      if (ui.tab === 'record') renderView();
    } catch (_) {
      if (micBtn) {
        micBtn.disabled = false;
        micBtn.textContent = '🎙️ ここで録音';
      }
      showToast('マイク権限が許可されていないか利用できません', 'error');
    } finally {
      ui.isStartingRec = false;
    }
  });

  document.getElementById('rec-file-input')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
      e.target.value = '';
      showToast('25MBを超える大きな動画・音声は、Googleドライブへ直接アップロードして共有リンクを貼り付けてください', 'warn');
      return;
    }
    syncRecordDraftFromDOM();
    revokeRecPreviewUrl();
    ui.recBlob = file;
    ui.recUploadedAudio = null;
    ui.recDraftRowIds = {};
    ui.recBackupSessionId = genId('recsess');
    ui.recUrl = URL.createObjectURL(file);
    ui.recMime = file.type || 'audio/mp4';
    ui.recExt = (file.name.split('.').pop() || 'm4a').toLowerCase();
    await savePendingRecordingBackup(file, { sessionId: ui.recBackupSessionId, mimeType: ui.recMime, ext: ui.recExt });
    renderView();
    showToast(`📎 ${file.name} を選択しました`, 'success');
  });

  document.getElementById('rec-download-local')?.addEventListener('click', () => {
    if (ui.recBlob) {
      triggerBlobLocalDownload(ui.recBlob, ui.recExt || 'm4a');
      showToast('📥 録音ファイルを端末に保存しました', 'success');
    }
  });

  document.getElementById('rec-clear-audio')?.addEventListener('click', async () => {
    const ok = await openConfirmDialog({
      title: '録音を削除しますか？',
      message: '録音プレビューと端末のバックアップデータを削除します。\n（※残したい場合は先に「📥 端末に保存」を押してください）',
      confirmLabel: '🗑️ 削除する',
      cancelLabel: 'キャンセル',
      tone: 'danger',
      stackButtons: true
    });
    if (!ok) return;
    syncRecordDraftFromDOM();
    const curSessionId = ui.recBackupSessionId;
    ui.recBlob = null;
    ui.recMime = '';
    ui.recUploadedAudio = null;
    ui.recDraftRowIds = {};
    ui.recLastBackupStatus = 'none';
    revokeRecPreviewUrl();
    if (curSessionId) {
      await clearPendingRecordingBackup(curSessionId);
    }
    renderView();
  });

  document.getElementById('close-last-saved')?.addEventListener('click', () => {
    syncRecordDraftFromDOM();
    ui.lastSavedMemos = [];
    renderView();
  });

  document.getElementById('record-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sb) { showToast('データベースに接続されていません', 'error'); return; }
    if (ui.isSubmittingRec) return;
    if (ui.isRecording) {
      showToast('先に「⏹️ 停止」を押して録音を完了してください', 'warn');
      return;
    }

    const raw = document.getElementById('rec-raw')?.value.trim() || '';
    const secIn = document.getElementById('rec-section')?.value.trim() || '';
    const manualUrl = document.getElementById('rec-drive-url')?.value.trim() || '';
    const pendingDocs = Array.isArray(ui.recPendingFiles) ? [...ui.recPendingFiles] : [];
    if (!raw && !ui.recBlob && !manualUrl && !pendingDocs.length) {
      showToast('つぶやき本文、録音、または添付ファイルを入力してください', 'warn');
      return;
    }
    if (manualUrl && !/^https?:\/\//i.test(manualUrl)) {
      showToast('共有リンクは https:// から始まるURLを入力してください', 'warn');
      return;
    }

    ui.isSubmittingRec = true;
    ui.recDraftRowIds = (ui.recDraftRowIds && typeof ui.recDraftRowIds === 'object') ? ui.recDraftRowIds : {};
    const getStickyRowId = (key, prefix) => {
      if (!ui.recDraftRowIds[key]) ui.recDraftRowIds[key] = genId(prefix);
      return ui.recDraftRowIds[key];
    };

    const btn = document.getElementById('rec-submit-btn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 送信中...'; }

    try {
      let audioUrl = manualUrl;
      let audioName = manualUrl ? '共有リンク音源' : '';
      if (ui.recBlob) {
        if (ui.recBlob.size > MAX_DRIVE_UPLOAD_BYTES) {
          showToast('録音サイズが上限（25MB）を超えています。短めに録音するかファイル共有リンクをご利用ください', 'warn');
          return;
        }
        if (ui.recUploadedAudio && ui.recUploadedAudio.blob === ui.recBlob && ui.recUploadedAudio.fileUrl) {
          audioUrl = ui.recUploadedAudio.fileUrl;
          audioName = ui.recUploadedAudio.fileName || audioName;
        } else if (typeof isDriveUploadConfigured === 'function' ? isDriveUploadConfigured() : Boolean(db.driveGasUrl && !db.driveGasUrl.includes('placeholder'))) {
          try {
            const uploaded = await uploadMediaFileToDrive(ui.recBlob, `choir_${Date.now()}.${ui.recExt}`, ui.recMime);
            if (uploaded?.fileUrl) {
              audioUrl = uploaded.fileUrl;
              audioName = uploaded.fileName || audioName;
              ui.recUploadedAudio = { blob: ui.recBlob, fileUrl: audioUrl, fileName: audioName };
            } else {
              const bkRes = await savePendingRecordingBackup(ui.recBlob, { sessionId: ui.recBackupSessionId, mimeType: ui.recMime, ext: ui.recExt, draftRaw: raw, draftSection: secIn });
              showToast(`⚠️ ドライブ保存失敗（${bkRes?.ok ? '録音は自動バックアップ済・' : ''}「📥端末に保存」または再送できます）: ${uploaded?.error || 'URL未取得'}`, 'error');
              return;
            }
          } catch (err) {
            const bkRes = await savePendingRecordingBackup(ui.recBlob, { sessionId: ui.recBackupSessionId, mimeType: ui.recMime, ext: ui.recExt, draftRaw: raw, draftSection: secIn });
            showToast(bkRes?.ok
              ? '⚠️ 通信エラーのため録音データを端末へ保護しました（電波の良い場所で再送または「📥端末に保存」してください）'
              : '⚠️ 通信エラーで送信できませんでした。録音を消さないよう先に「📥端末に保存」してください', 'error');
            return;
          }
        } else if (!manualUrl) {
          await savePendingRecordingBackup(ui.recBlob, { sessionId: ui.recBackupSessionId, mimeType: ui.recMime, ext: ui.recExt, draftRaw: raw, draftSection: secIn });
          showToast('録音保存先（Drive設定）が未登録です。「📥 端末に保存」から録音ファイルを保存できます', 'warn');
          return;
        }
      }

      const built = buildMemoSubmissionRows({
        raw,
        secIn,
        practiceDate: getEffectiveRecPracticeDate(),
        recordTargets: ui.recordTargets,
        selectEventId: document.getElementById('rec-linked-event')?.value || ui.recLinkedEventId || '',
        selectedVenueId: document.getElementById('rec-venue-id')?.value || ui.recVenueId || '',
        selectedPart: document.getElementById('rec-target-part')?.value || ui.recDraftPart || '',
        draftTags: ui.recDraftTags,
        draftScope: ui.recDraftScope || 'auto',
        isDedicatedEventMemo: Boolean(ui.recIsDedicatedEventMemo),
        eventTag: ui.recEventTag || '',
        eventScope: ui.recEventScope || 'all',
        isAdvisorUser: isAdvisor(),
        authorId: currentUser?.id || null,
        authorProfile: profile,
        activeSongs: getActiveSongs(),
        pendingDocNames: pendingDocs.map(f => f?.name || '添付ファイル'),
        audioUrl,
        audioName,
        nowIso: new Date().toISOString(),
        timeLabel: nowTimeStr(),
        getRowId: getStickyRowId
      });
      const rows = built.rows;
      const targetEventIds = built.targetEventIds;

      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { error } = await sb.from('memos').upsert(rows, { onConflict: 'id' });
      if (error) {
        showToast(error.message, 'error');
        return;
      }

      let attachWarn = '';
      const failedPendingDocs = [];

      // 関連本番リンク（post_event_links）を全生成行へ引き継いで保存
      if (targetEventIds.length && rows.length) {
        const linkPayloads = [];
        rows.forEach(r => {
          const linkEvs = r.kind === 'event' && r.event_id ? [r.event_id] : targetEventIds;
          linkEvs.forEach(evId => {
            linkPayloads.push({
              memo_id: r.id,
              event_id: evId,
              linked_by: currentUser?.id || null
            });
          });
        });
        if (linkPayloads.length) {
          const { data: linkedRows, error: linkErr } = await sb
            .from('post_event_links')
            .upsert(linkPayloads, { onConflict: 'memo_id,event_id' })
            .select('*');
          if (linkErr) {
            attachWarn = attachWarn ? `${attachWarn} / 本番連携エラー: ${linkErr.message}` : `本番連携エラー: ${linkErr.message}`;
          } else if (Array.isArray(linkedRows)) {
            db.postEventLinks = [...linkedRows, ...(db.postEventLinks || [])];
          }
        }
      }

      // 添付PDF・画像を非公開Storageへ1回ずつアップロードし、同時投稿された全行（rows）へ post_attachments を紐づけ
      if (pendingDocs.length && rows.length) {
        const hostMemoId = rows[0].id;
        const safeMemo = String(hostMemoId).replace(/[^a-zA-Z0-9_-]/g, '_');
        const uploadedAtts = [];
        const attachErrMsgs = [];
        for (const f of pendingDocs) {
          try {
            const mime = typeof resolveAttachmentMime === 'function' ? resolveAttachmentMime(f) : (f.type || 'application/octet-stream');
            const ext = typeof resolveAttachmentExt === 'function' ? resolveAttachmentExt(f, mime) : 'bin';
            const path = `post/${safeMemo}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
            const meta = await uploadPrivateAttachmentToStorage(path, f);
            const attPayloads = rows.map(r => ({
              memo_id: r.id,
              storage_bucket: meta.storage_bucket,
              storage_path: meta.storage_path,
              file_name: meta.file_name,
              mime_type: meta.mime_type,
              file_size: meta.file_size,
              uploaded_by: currentUser?.id || null
            }));
            const { data: attRows, error: attErr } = await sb
              .from('post_attachments')
              .insert(attPayloads)
              .select('*');
            if (attErr) throw new Error(attErr.message);
            if (Array.isArray(attRows) && attRows.length) uploadedAtts.push(...attRows);
          } catch (attFail) {
            failedPendingDocs.push(f);
            attachErrMsgs.push(`${f?.name || '添付ファイル'}: ${attFail?.message || '添付失敗'}`);
          }
        }
        if (attachErrMsgs.length) {
          const msg = `添付失敗(${attachErrMsgs.length}件): ${attachErrMsgs.join(' / ')}`;
          attachWarn = attachWarn ? `${attachWarn} / ${msg}` : msg;
        }
        if (uploadedAtts.length) {
          db.postAttachments = [...(db.postAttachments || []), ...uploadedAtts];
        }
      }

      const visibleInserted = rows.filter(r => r.scope !== 'advisor_only' || isAdvisor());
      const insertedIds = new Set(visibleInserted.map(r => r.id));
      db.memos = [...visibleInserted, ...(db.memos || []).filter(m => !m || !insertedIds.has(m.id))];
      if (typeof invalidateTasksUnprocessedCount === 'function') invalidateTasksUnprocessedCount();
      ui.lastSavedMemos = visibleInserted;
      ui.recDraftRaw = '';
      ui.recDraftSection = '';
      ui.recDraftDriveUrl = '';
      ui.recVenueId = '';
      ui.recDraftScope = 'auto';
      ui.recDraftTags = [];
      ui.recDraftPart = '';
      ui.recEventTag = '';
      ui.recEventScope = 'all';
      ui.recLinkedEventId = '';
      ui.recIsDedicatedEventMemo = false;
      ui.recordTargets = (ui.recordTargets || []).filter(t => !String(t).startsWith('__event__'));
      ui.recPendingFiles = failedPendingDocs;
      ui.recAiEventSuggestions = [];
      if (_recDraftSaveTimer) {
        clearTimeout(_recDraftSaveTimer);
        _recDraftSaveTimer = null;
      }
      try { localStorage.removeItem('choirlog_draft_record_text'); } catch (_) {}
      const sentBackupId = ui.recBackupSessionId;
      ui.recBlob = null;
      ui.recMime = '';
      ui.recUploadedAudio = null;
      ui.recDraftRowIds = {};
      ui.recLastBackupStatus = 'none';
      revokeRecPreviewUrl();
      if (sentBackupId) {
        await clearPendingRecordingBackup(sentBackupId);
      }
      ui.isSubmittingRec = false;
      if (ui.tab === 'record') renderView();
      if (attachWarn) {
        showToast(`記録は保存しましたが添付で一部エラー: ${attachWarn}`, 'warn');
      } else {
        showToast(`✅ ${rows.length}件記録しました！`, 'success');
      }
    } catch (err) {
      showToast(`送信エラー：${err?.message || err}`, 'error');
    } finally {
      ui.isSubmittingRec = false;
      const curBtn = document.getElementById('rec-submit-btn');
      if (curBtn && !ui.isRecording) {
        curBtn.disabled = false;
        curBtn.textContent = ui.recIsDedicatedEventMemo ? '🏆 大会記録メモを保存する' : '✨ つぶやきを記録する';
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 3. 画面②：💭 みんなのつぶやきを見る
// ----------------------------------------------------------------------------

function doesPartLabelMatchTarget(memberPart, targetPart) {
  const mp = String(memberPart || '').trim();
  const tp = String(targetPart || '').trim();
  if (!mp || mp === '__none__') return false;
  if (!tp || tp === '全体') return true;
  if (mp === tp || mp.startsWith(tp) || tp.startsWith(mp)) return true;
  if (tp.startsWith('メゾ') && (mp.startsWith('メゾ') || mp.startsWith('ソプラノ') || mp.startsWith('アルト'))) return true;
  if (mp.startsWith('メゾ') && ['ソプラノ', 'アルト', '女声'].includes(tp)) return true;
  if (tp.startsWith('バリトン') && (mp.startsWith('バリトン') || mp.startsWith('テノール') || mp.startsWith('バス'))) return true;
  if (mp.startsWith('バリトン') && ['テノール', 'バス', '男声'].includes(tp)) return true;
  if (tp === '女声' && (mp.startsWith('ソプラノ') || mp.startsWith('メゾ') || mp.startsWith('アルト'))) return true;
  if (tp === '男声' && (mp.startsWith('テノール') || mp.startsWith('バリトン') || mp.startsWith('バス'))) return true;
  return false;
}

/**
 * みんなのつぶやき：詳細・操作モーダル（第2階層）
 */
function openVoiceMemoDetailModal(memoId) {
  const m = (db.memos || []).find(x => x.id === memoId);
  if (!m || !isMemoVisibleToCurrentUser(m)) return;

  let modalMediaOpen = false;

  const renderModalContent = () => {
    const cur = (db.memos || []).find(x => x.id === memoId);
    if (!cur) { closeModal(); return; }
    const song = (db.songs || []).find(s => s.id === cur.song_id);
    const songTitle = song?.title || '';
    const eventsList = typeof getEventsList === 'function' ? getEventsList() : (db.events || []);
    const eventTitleMap = new Map(eventsList.map(ev => [ev.id, ev.name || '']));
    const venue = cur.venue_id && typeof getVenueById === 'function' ? getVenueById(cur.venue_id) : null;
    const isCleared = cur.status === 'cleared';
    const canManage = cur.kind === 'event' ? false : (typeof canManageMemo === 'function' ? canManageMemo(cur) : canEditPartPlan());
    const canDel = canDeleteMemo(cur);
    const canLink = typeof canLinkMemoToEvent === 'function' && canLinkMemoToEvent(cur);
    const measureBadge = (cur.kind !== 'event' && cur.kind !== 'exercise') ? parseMeasureInfo(cur.section).badge : '';
    const mediaInfo = cur.audio_url ? parseMemoMediaUrl(cur.audio_url) : { mode: 'invalid', openUrl: '' };
    const hasValidMedia = mediaInfo.mode !== 'invalid' && Boolean(mediaInfo.openUrl);
    const canInlineMedia = hasValidMedia && mediaInfo.mode !== 'link_only';

    openModal(`
      <div class="space-y-3.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${cur.kind === 'event' ? '<span class="px-2 py-0.5 rounded-lg bg-amber-600 text-white text-[10px] font-extrabold">🎤 大会記録</span>' : ''}
              ${cur.kind === 'exercise' ? '<span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold">🤸 体操・発声</span>' : ''}
              ${measureBadge ? `<span class="px-2 py-0.5 rounded-lg bg-navy-900 text-amber-300 text-[10px] font-extrabold">${esc(measureBadge)}</span>` : ''}
              ${songTitle ? `<span class="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 text-[10px] font-extrabold">🎼 ${esc(songTitle)}</span>` : ''}
              ${cur.scope === 'part' && cur.target_part ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 text-violet-800 text-[10px] font-extrabold">${esc(cur.target_part)}</span>` : ''}
              ${cur.scope === 'advisor_only' ? '<span class="px-2 py-0.5 rounded-lg bg-amber-700 text-white text-[10px] font-extrabold">🔒 顧問のみ</span>' : ''}
              ${cur.scope === 'personal' ? '<span class="px-2 py-0.5 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-extrabold">🔒 個人メモ</span>' : ''}
              ${cur.pinned ? '<span class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-extrabold">⭐ 重要</span>' : ''}
              ${isCleared ? '<span class="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 text-[10px] font-extrabold">✅ 解決済</span>' : ''}
            </div>
            <p class="text-[11px] font-bold text-slate-400">
              ${esc(displayMemoAuthor(cur))} ・ ${esc(cur.time_label ? `${formatJPDate(cur.practice_date)} ${cur.time_label}` : formatJPDate(cur.practice_date))}
            </p>
          </div>
          <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
        </div>

        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
          <p class="text-xs font-bold text-slate-900 leading-relaxed whitespace-pre-wrap break-words ${isCleared ? 'line-through text-slate-500' : ''}">${esc(cur.summary || cur.raw_text)}</p>
        </div>

        ${renderPostAttachmentsHTML(cur)}

        ${hasValidMedia ? `
          <div class="p-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-extrabold text-indigo-950 truncate">🎙️ ${esc(cur.audio_name || '添付音源・動画')}</span>
              <div class="flex items-center gap-1 shrink-0">
                ${canInlineMedia ? `
                  <button type="button" id="vmd-toggle-media" class="px-2.5 py-1 rounded-xl ${modalMediaOpen ? 'bg-slate-700 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white'} text-[10px] font-extrabold transition">
                    ${modalMediaOpen ? '⏹️ 閉じる' : '▶️ ここで再生'}
                  </button>
                ` : ''}
                <a href="${esc(mediaInfo.openUrl)}" target="_blank" rel="noopener noreferrer" class="px-2 py-1 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-extrabold">🔗 開く</a>
              </div>
            </div>
            <div id="vmd-media-container" class="${modalMediaOpen ? '' : 'hidden'}">
              ${(modalMediaOpen && mediaInfo.mode === 'iframe') ? `<iframe src="${esc(mediaInfo.previewUrl)}" class="w-full h-44 rounded-xl border border-indigo-200 bg-black" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>` : ''}
              ${(modalMediaOpen && mediaInfo.mode === 'audio') ? `<audio controls autoplay src="${esc(mediaInfo.previewUrl)}" class="w-full h-10"></audio>` : ''}
              ${(modalMediaOpen && mediaInfo.mode === 'video') ? `<video controls autoplay src="${esc(mediaInfo.previewUrl)}" class="w-full max-h-56 rounded-xl bg-black"></video>` : ''}
            </div>
          </div>
        ` : ''}

        ${(memoTagsOf(cur).length || renderMemoEventBadgesHTML(cur, eventTitleMap) || venue || cur.event_tag) ? `
          <div class="space-y-2 pt-1 border-t border-slate-100">
            ${memoTagsOf(cur).length ? `
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-[10px] font-extrabold text-slate-400">観点タグ:</span>
                ${memoTagBadgesHTML(cur)}
              </div>
            ` : ''}
            ${(renderMemoEventBadgesHTML(cur, eventTitleMap) || venue || cur.event_tag) ? `
              <div class="flex items-center gap-1.5 flex-wrap">
                ${renderMemoEventBadgesHTML(cur, eventTitleMap)}
                ${venue ? `<button type="button" data-jump-venue="${esc(venue.id)}" class="vmd-venue-jump px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-[10px] font-extrabold transition">📍 ${esc(venue.name)} ›</button>` : ''}
                ${cur.event_tag ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900 text-[10px] font-extrabold">🏷️ ${esc(cur.event_tag)}</span>` : ''}
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${(canManage || canDel || canLink || canEditMemoItem(cur)) ? `
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${memoEditBtnHTML(cur)}
              ${canLink ? `<button type="button" data-link-memo-event="${esc(cur.id)}" class="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-extrabold">🔗 本番連携</button>` : ''}
              ${canDel ? `<button type="button" data-del-memo="${esc(cur.id)}" class="del-memo-btn px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold text-rose-600 hover:bg-rose-50">🗑️ 削除</button>` : ''}
            </div>
            ${canManage ? `
              <div class="flex items-center gap-1.5 flex-wrap">
                <button type="button" id="vmd-pin-btn" class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${cur.pinned ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${cur.pinned ? '⭐ ピン解除' : '☆ ピン留め'}</button>
                ${cur.kind !== 'exercise' ? `<button type="button" id="vmd-clear-btn" class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold ${isCleared ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}">${isCleared ? '↩️ 未解決に戻す' : '✅ クリア済にする'}</button>` : ''}
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `, root => {
      root.querySelector('#vmd-toggle-media')?.addEventListener('click', e => {
        modalMediaOpen = !modalMediaOpen;
        const btn = e.currentTarget;
        const box = root.querySelector('#vmd-media-container');
        if (btn) {
          btn.textContent = modalMediaOpen ? '⏹️ 閉じる' : '▶️ ここで再生';
          btn.className = `px-2.5 py-1 rounded-xl ${modalMediaOpen ? 'bg-slate-700 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white'} text-[10px] font-extrabold transition`;
        }
        if (box) {
          if (!modalMediaOpen) {
            box.querySelectorAll('audio, video').forEach(el => { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (_) {} });
            box.querySelectorAll('iframe').forEach(el => { try { el.src = 'about:blank'; } catch (_) {} });
            box.innerHTML = '';
            box.classList.add('hidden');
          } else {
            box.innerHTML = mediaInfo.mode === 'iframe'
              ? `<iframe src="${esc(mediaInfo.previewUrl)}" class="w-full h-44 rounded-xl border border-indigo-200 bg-black" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe>`
              : (mediaInfo.mode === 'audio'
                  ? `<audio controls autoplay src="${esc(mediaInfo.previewUrl)}" class="w-full h-10"></audio>`
                  : (mediaInfo.mode === 'video' ? `<video controls autoplay src="${esc(mediaInfo.previewUrl)}" class="w-full max-h-56 rounded-xl bg-black"></video>` : ''));
            box.classList.remove('hidden');
          }
        }
      });
      root.querySelectorAll('.vmd-venue-jump').forEach(btn => {
        btn.addEventListener('click', () => closeModal());
      });
      root.querySelector('#vmd-pin-btn')?.addEventListener('click', async e => {
        if (!sb) return;
        const btn = e.currentTarget;
        const next = !cur.pinned;
        btn.disabled = true;
        try {
          if (typeof markLocalWrite === 'function') markLocalWrite();
          const updRes = await sb.from('memos').update({ pinned: next }).eq('id', cur.id).select('id');
          if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
          assertAffectedRows(updRes, 1, 'つぶやきが見つからないか、更新権限がありません');
          cur.pinned = next;
          btn.textContent = next ? '⭐ ピン解除' : '☆ ピン留め';
          btn.className = `px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold ${next ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;
          if (!ui.playingMemoId) renderView();
        } catch (err) {
          showToast(`更新エラー：${err?.message || err}`, 'error');
        } finally {
          btn.disabled = false;
        }
      });
      root.querySelector('#vmd-clear-btn')?.addEventListener('click', async e => {
        if (!sb) return;
        const btn = e.currentTarget;
        const next = cur.status === 'cleared' ? 'active' : 'cleared';
        btn.disabled = true;
        try {
          if (typeof markLocalWrite === 'function') markLocalWrite();
          const updRes = await sb.from('memos').update({ status: next }).eq('id', cur.id).select('id');
          if (updRes.error) { showToast(updRes.error.message, 'error'); return; }
          assertAffectedRows(updRes, 1, 'つぶやきが見つからないか、更新権限がありません');
          cur.status = next;
          const nowCleared = next === 'cleared';
          btn.textContent = nowCleared ? '↩️ 未解決に戻す' : '✅ クリア済にする';
          btn.className = `px-3 py-1.5 rounded-xl text-[11px] font-extrabold ${nowCleared ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`;
          if (!ui.playingMemoId) renderView();
        } catch (err) {
          showToast(`更新エラー：${err?.message || err}`, 'error');
        } finally {
          btn.disabled = false;
        }
      });
      bindDeleteMemoButtons(root, () => closeModal());
    }, () => {
      try {
        const mBody = document.getElementById('modal-body');
        mBody?.querySelectorAll('audio, video').forEach(el => { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (_) {} });
        mBody?.querySelectorAll('iframe').forEach(el => { try { el.src = 'about:blank'; } catch (_) {} });
      } catch (_) {}
      ui.playingMemoId = '';
      return true;
    });
  };

  renderModalContent();
}
window.openVoiceMemoDetailModal = openVoiceMemoDetailModal;

function openDiarySlotDetailModal(slot, targetDate) {
  if (!slot || typeof openModal !== 'function') return;
  const slotRange = slot.time || (slot.startTime && slot.endTime ? `${slot.startTime}〜${slot.endTime}` : '時間未設定');
  const slotDur = (slot.startTime && slot.endTime) ? formatDur(slot.startTime, slot.endTime) : '';
  const branches = Array.isArray(slot.branches) ? slot.branches.filter(b => b && typeof b === 'object') : [];
  const hasBranches = branches.length > 0;
  openModal(`
    <div class="space-y-3.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-2 py-0.5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold">🕒 ${esc(slotRange)}</span>
            ${slotDur ? `<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-extrabold">${esc(slotDur)}</span>` : ''}
            ${hasBranches ? `<span class="px-2 py-0.5 rounded-lg bg-violet-100 text-violet-900 text-[10px] font-extrabold">🔀 ${branches.length}分岐（同時並行）</span>` : ''}
          </div>
          <p class="text-[11px] font-bold text-slate-400">${esc(formatJPDate(targetDate))} の練習コマ</p>
        </div>
        <button type="button" data-close-modal="1" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 font-bold shrink-0">×</button>
      </div>
      ${hasBranches ? `
        <div class="space-y-2">
          ${branches.map(br => `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-900 text-[10px] font-extrabold">${esc(br.groupLabel || '分岐')}</span>
                ${br.place ? `<span class="text-[10px] font-bold text-slate-600">📍 ${esc(br.place)}</span>` : ''}
              </div>
              <p class="text-xs font-extrabold text-slate-900 break-words">${esc(br.title || '')}</p>
              ${br.detail ? `<p class="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">${esc(br.detail)}</p>` : ''}
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
          <h3 class="text-sm font-extrabold text-slate-900 break-words">${esc(slot.title || '（タイトルなし）')}</h3>
          ${slot.detail ? `<p class="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap break-words">${esc(slot.detail)}</p>` : '<p class="text-[11px] text-slate-400">詳細メモはありません</p>'}
        </div>
      `}
    </div>
  `);
}

function renderVoicesView() {
  const memos = (db.memos || []).filter(m => isMemoVisibleToCurrentUser(m));
  const songs = db.songs || [];
  const eventsList = (typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const eventTitleMap = new Map(eventsList.map(ev => [ev.id, ev.name || '']));
  const venueByIdMap = new Map((typeof getVenuesList === 'function' ? getVenuesList() : (db.venues || [])).map(v => [v.id, v]));
  const hasBasicPart = Boolean(profile?.part && PARTS.includes(profile.part));
  const myMainPart = hasBasicPart ? profile.part : '';
  const partTabLabel = (!isNonSingingStaffProfile() && hasBasicPart) ? myMainPart.slice(0, 3) : 'パート';
  const mySongParts = (profile?.song_parts && typeof profile.song_parts === 'object') ? profile.song_parts : {};
  const mySongPartValues = Object.values(mySongParts).filter(v => v && v !== '__none__');

  // 1パス Map インデックス構築（O(M+L) でメモ×本番逆引きと件数集計を完了）
  const memoEventIdSetMap = new Map();
  (db.postEventLinks || []).forEach(l => {
    if (!l || !l.memo_id || !l.event_id) return;
    let set = memoEventIdSetMap.get(l.memo_id);
    if (!set) { set = new Set(); memoEventIdSetMap.set(l.memo_id, set); }
    set.add(String(l.event_id));
  });
  memos.forEach(m => {
    if (m.event_id) {
      let set = memoEventIdSetMap.get(m.id);
      if (!set) { set = new Set(); memoEventIdSetMap.set(m.id, set); }
      set.add(String(m.event_id));
    }
  });
  const memoHasEvent = (m, evId) => {
    const set = memoEventIdSetMap.get(m.id);
    if (!set || set.size === 0) return false;
    return evId ? set.has(String(evId)) : true;
  };

  const allList = memos.filter(m => m.kind !== 'exercise' && (m.scope === 'all' || (m.scope === 'advisor_only' && isAdvisor())));
  const partList = memos.filter(m => {
    if (m.kind === 'exercise' || m.scope !== 'part') return false;
    if (isNonSingingStaffProfile()) return true;
    if (m.song_id && Object.prototype.hasOwnProperty.call(mySongParts, m.song_id)) {
      const assigned = mySongParts[m.song_id];
      if (assigned === '__none__') return false;
      if (assigned) return doesPartLabelMatchTarget(assigned, m.target_part);
    }
    if (hasBasicPart) return doesPartLabelMatchTarget(myMainPart, m.target_part);
    if (mySongPartValues.length) return mySongPartValues.some(sp => doesPartLabelMatchTarget(sp, m.target_part));
    return true;
  });
  const personalList = memos.filter(m => m.kind !== 'exercise' && m.scope === 'personal' && m.author_id === currentUser?.id);
  const exList = memos.filter(m => m.kind === 'exercise' || m.scope === 'exercise');
  const eventListAll = memos.filter(m => m.scope !== 'personal' && memoHasEvent(m, ''));
  const eventMemoCountMap = new Map();
  eventListAll.forEach(m => {
    const set = memoEventIdSetMap.get(m.id);
    if (set) set.forEach(evId => eventMemoCountMap.set(evId, (eventMemoCountMap.get(evId) || 0) + 1));
  });

  // 本番チップ選択（voicesEventId）と関連本番セレクト（voicesEventFilter）を単一状態に統一
  const activeEvFilter = String(ui.voicesEventFilter || ui.voicesEventId || '');
  const selectedVoicesEventId = activeEvFilter;
  const eventList = activeEvFilter
    ? eventListAll.filter(m => memoHasEvent(m, activeEvFilter))
    : eventListAll;

  const p = ui.voicesPerspective || 'all';
  const baseShown = p === 'all' ? allList : (p === 'part' ? partList : (p === 'personal' ? personalList : (p === 'event' ? eventList : exList)));
  const vEvFilter = activeEvFilter;
  const vSongFilter = ui.voicesSongFilter || '';
  const shown = baseShown.filter(m => {
    if (p !== 'event' && !memoMatchesTagFilter(m)) return false;
    if (vEvFilter && !memoHasEvent(m, vEvFilter)) return false;
    if (vSongFilter === '__none__') {
      if (m.song_id) return false;
    } else if (vSongFilter && String(m.song_id || '') !== String(vSongFilter)) return false;
    return true;
  });
  const songTitleMap = new Map(songs.map(s => [s.id, s.title || '']));
  const visibleLimit = Math.max(40, Number(ui.voicesVisibleLimit) || 40);
  let visibleShown = shown.slice(0, visibleLimit);
  if (ui.playingMemoId && shown.length > visibleLimit && !visibleShown.some(m => m.id === ui.playingMemoId)) {
    const playingItem = shown.find(m => m.id === ui.playingMemoId);
    if (playingItem) visibleShown = [...visibleShown, playingItem];
  }
  const remainingVoices = Math.max(0, shown.length - visibleShown.length);

  return `
    <div class="space-y-3 animate-fade">
      <div class="flex overflow-x-auto no-scrollbar sm:grid sm:grid-cols-5 gap-1 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
        <button type="button" data-vpersp="all" class="vpersp-btn shrink-0 min-w-[64px] min-h-[44px] py-1.5 px-2 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-none flex flex-col sm:flex-row items-center justify-center gap-1 ${p === 'all' ? 'bg-navy-900 text-white' : 'text-slate-600'}"><span>🏫</span><span class="max-w-full min-w-0 block truncate">全体(${allList.filter(m => m.status !== 'cleared').length})</span></button>
        <button type="button" data-vpersp="part" class="vpersp-btn shrink-0 min-w-[64px] min-h-[44px] py-1.5 px-2 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-none flex flex-col sm:flex-row items-center justify-center gap-1 ${p === 'part' ? 'bg-violet-600 text-white' : 'text-slate-600'}"><span>🎵</span><span class="max-w-full min-w-0 block truncate">${esc(partTabLabel)}(${partList.filter(m => m.status !== 'cleared').length})</span></button>
        <button type="button" data-vpersp="personal" class="vpersp-btn shrink-0 min-w-[64px] min-h-[44px] py-1.5 px-2 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-none flex flex-col sm:flex-row items-center justify-center gap-1 ${p === 'personal' ? 'bg-indigo-600 text-white' : 'text-slate-600'}"><span>👤</span><span class="max-w-full min-w-0 block truncate">個人(${personalList.filter(m => m.status !== 'cleared').length})</span></button>
        <button type="button" data-vpersp="exercise" class="vpersp-btn shrink-0 min-w-[64px] min-h-[44px] py-1.5 px-2 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-none flex flex-col sm:flex-row items-center justify-center gap-1 ${p === 'exercise' ? 'bg-emerald-600 text-white' : 'text-slate-600'}"><span>🤸</span><span class="max-w-full min-w-0 block truncate">体操(${exList.length})</span></button>
        <button type="button" data-vpersp="event" class="vpersp-btn shrink-0 min-w-[64px] min-h-[44px] py-1.5 px-2 rounded-xl text-[10px] sm:text-[11px] font-extrabold leading-none flex flex-col sm:flex-row items-center justify-center gap-1 ${p === 'event' ? 'bg-amber-600 text-white' : 'text-slate-600'}"><span>🎤</span><span class="max-w-full min-w-0 block truncate">本番(${eventListAll.length})</span></button>
      </div>

      ${p !== 'event' ? memoTagFilterBarHTML() : ''}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <select id="voices-song-filter" class="w-full min-w-0 max-w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
          <option value="">🎼 すべての曲</option>
          <option value="__none__" ${vSongFilter === '__none__' ? 'selected' : ''}>💬 曲未指定</option>
          ${songs.map(s => `<option value="${esc(s.id)}" ${vSongFilter === s.id ? 'selected' : ''}>${s.active === false ? '🗂️ ' : ''}${esc(s.title)}</option>`).join('')}
        </select>
        <select id="voices-event-filter" class="w-full min-w-0 max-w-full min-h-[44px] px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
          <option value="">🎤 ${p === 'event' ? `すべての本番 (${eventListAll.length})` : 'すべての関連本番'}</option>
          ${eventsList.map(ev => {
            const cnt = eventMemoCountMap.get(String(ev.id)) || 0;
            return `<option value="${esc(ev.id)}" ${vEvFilter === ev.id ? 'selected' : ''}>${esc(formatShortDate(ev.date))} ${esc(ev.name)}${cnt ? ` (${cnt})` : ''}</option>`;
          }).join('')}
        </select>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start">
        ${visibleShown.length ? visibleShown.map(m => {
          const songTitle = songTitleMap.get(m.song_id) || '';
          const isCleared = m.status === 'cleared';
          const isPlayingThis = ui.playingMemoId === m.id;
          const secInfo = (m.kind !== 'event' && m.kind !== 'exercise') ? parseMeasureInfo(m.section) : null;
          const secText = (secInfo && m.section && m.section !== '全体') ? secInfo.badge : '';
          const primaryContext = m.kind === 'event'
            ? '🎤 大会記録'
            : (m.kind === 'exercise'
              ? '🤸 体操・発声'
              : ([
                  songTitle ? `🎼 ${songTitle}` : '',
                  secText,
                  (m.scope === 'part' && m.target_part) ? m.target_part : ''
                ].filter(Boolean).join(' ・ ') || '💬 全体メモ'));

          const linkedEvIds = [...(memoEventIdSetMap.get(m.id) || [])];
          const linkedEvNames = linkedEvIds.map(id => eventTitleMap.get(id)).filter(Boolean);
          const venueName = (m.venue_id && venueByIdMap.get(m.venue_id)) ? venueByIdMap.get(m.venue_id).name : '';
          const tags = memoTagsOf(m);
          const subMetaParts = [
            tags.length ? tags.map(t => `#${t}`).join(' ') : '',
            linkedEvNames.length ? `🎤 ${linkedEvNames[0]}${linkedEvNames.length > 1 ? ` +${linkedEvNames.length - 1}` : ''}` : '',
            venueName ? `📍 ${venueName}` : '',
            m.event_tag ? `🏷️ ${m.event_tag}` : ''
          ].filter(Boolean);

          return `
            <article data-open-voice-detail="${esc(m.id)}" role="button" tabindex="0" class="voice-memo-card cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${isPlayingThis ? 'md:col-span-2 ' : ''}p-3.5 rounded-2xl bg-white border transition ${isCleared ? 'border-slate-200 opacity-65' : 'border-slate-200 hover:border-indigo-300 shadow-sm'} space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0 flex items-center gap-1.5">
                  ${m.pinned ? '<span class="text-[11px] shrink-0" title="ピン留め">⭐</span>' : ''}
                  ${m.scope === 'advisor_only' ? '<span class="px-1.5 py-0.5 rounded bg-amber-700 text-white text-[9px] font-extrabold shrink-0">🔒顧問</span>' : ''}
                  ${m.scope === 'personal' ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold shrink-0">🔒個人</span>' : ''}
                  ${isCleared ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-extrabold shrink-0">解決済</span>' : ''}
                  <span class="text-[11px] font-extrabold text-indigo-950 truncate">${esc(primaryContext)}</span>
                </div>
                <span class="text-[10px] font-bold text-slate-500 shrink-0">${esc(displayMemoAuthor(m))}・${esc(formatShortDate(m.practice_date))} ›</span>
              </div>
              <p class="text-xs font-bold text-slate-900 leading-relaxed ${isPlayingThis ? '' : 'line-clamp-3'} whitespace-pre-wrap break-words ${isCleared ? 'line-through text-slate-500' : ''}">${esc(m.summary || m.raw_text)}</p>
              ${renderPostAttachmentsHTML(m)}
              ${renderMediaPlayerHTML(m)}
              ${subMetaParts.length ? `
                <p class="text-[10px] font-bold text-slate-400 truncate pt-0.5">${esc(subMetaParts.join(' ・ '))}</p>
              ` : ''}
            </article>
          `;
        }).join('') : ((ui.memoTagFilter || []).length || vEvFilter || vSongFilter ? MEMO_EMPTY_FILTER_HTML : '<div class="md:col-span-2 p-6 rounded-3xl bg-white border border-slate-200 text-center text-xs text-slate-400">この視点のつぶやきはまだありません</div>')}
      </div>

      ${remainingVoices > 0 ? `
        <div class="flex items-center justify-center gap-2 pt-1 flex-wrap">
          <button type="button" id="voices-show-more-btn"
            class="px-4 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
            ▼ 過去のつぶやきをさらに表示（残り ${remainingVoices}件）
          </button>
          ${remainingVoices > 40 ? `
            <button type="button" id="voices-show-all-btn"
              class="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
              ＋${Math.min(80, remainingVoices)}件を表示（残り ${remainingVoices}件）
            </button>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

/**
 * メモ削除ボタン（誤タップ防止の2段階確認・本人または顧問のみ）のバインド
 */
function bindDeleteMemoButtons(scopeRoot = document, onDeleted = null) {
  scopeRoot.querySelectorAll('.del-memo-btn').forEach(b => b.addEventListener('click', async () => {
    if (!sb) return;
    if (b.dataset.confirmStep !== '1') {
      b.dataset.confirmStep = '1';
      b.textContent = '本当に削除？';
      b.className = 'del-memo-btn px-2.5 py-1 rounded-xl bg-rose-600 text-white text-[10px] font-extrabold';
      return;
    }
    const id = b.dataset.delMemo;
    b.disabled = true;
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const delRes = await sb.from('memos').delete().eq('id', id).select('id');
      if (delRes.error) {
        showToast(delRes.error.message, 'error');
        b.disabled = false;
        return;
      }
      assertAffectedRows(delRes, 1, 'つぶやきが見つからないか、削除権限がありません');
      db.memos = (db.memos || []).filter(x => x.id !== id);
      if (typeof invalidateTasksUnprocessedCount === 'function') invalidateTasksUnprocessedCount();
      db.postEventLinks = (db.postEventLinks || []).filter(l => l.memo_id !== id);
      db.postAttachments = (db.postAttachments || []).filter(a => a.memo_id !== id);
      ui.lastSavedMemos = (ui.lastSavedMemos || []).filter(x => x.id !== id);
      if (ui.playingMemoId === id) ui.playingMemoId = '';
      if (typeof onDeleted === 'function') onDeleted(id);
      renderView();
      showToast('🗑️ つぶやきを削除しました', 'info');
    } catch (err) {
      b.disabled = false;
      showToast(`削除エラー：${err?.message || err}`, 'error');
    }
  }));
}

function bindVoicesEvents() {
  document.querySelectorAll('.vpersp-btn').forEach(b => b.addEventListener('click', () => {
    ui.voicesPerspective = b.dataset.vpersp;
    ui.voicesVisibleLimit = 40;
    renderView();
  }));

  document.querySelectorAll('#voices-song-filter').forEach(el => el.addEventListener('change', e => {
    ui.voicesSongFilter = e.target.value || '';
    ui.voicesVisibleLimit = 40;
    renderView();
  }));

  document.getElementById('voices-event-filter')?.addEventListener('change', e => {
    const val = e.target.value || '';
    ui.voicesEventId = val;
    ui.voicesEventFilter = val;
    ui.voicesVisibleLimit = 40;
    renderView();
  });

  document.getElementById('voices-show-more-btn')?.addEventListener('click', () => {
    ui.voicesVisibleLimit = (Number(ui.voicesVisibleLimit) || 40) + 40;
    renderView();
  });

  document.getElementById('voices-show-all-btn')?.addEventListener('click', () => {
    ui.voicesVisibleLimit = (Number(ui.voicesVisibleLimit) || 40) + 80;
    renderView();
  });

  document.querySelectorAll('.toggle-play-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.togglePlay;
    ui.playingMemoId = ui.playingMemoId === id ? '' : id;
    renderView();
  }));

  document.querySelectorAll('.voice-memo-card[data-open-voice-detail]').forEach(card => {
    const open = () => {
      ui.playingMemoId = '';
      openVoiceMemoDetailModal(card.dataset.openVoiceDetail);
    };
    card.addEventListener('click', e => {
      if (e.target.closest('button, a, audio, video, iframe, input, select, .media-player-box')) return;
      open();
    });
    card.addEventListener('keydown', e => {
      if (e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });

  bindDeleteMemoButtons(document);
}

// ----------------------------------------------------------------------------
// 4. 画面③：📖 練習日誌・過去検索（個人メモ隔離・IME快適検索・タイムライン表示）
// ----------------------------------------------------------------------------

/**
 * 過去つぶやき・録音検索の結果リストHTMLを生成する（検索窓のDOMを壊さず部分更新できるよう分離）
 */
function renderArchiveSearchResultsHTML() {
  const songs = db.songs || [];
  const songMap = new Map(songs.map(s => [String(s.id), s]));
  const venueMap = new Map((db.venues || []).map(v => [String(v.id), v]));
  const eventsList = (typeof getEventsList === 'function' ? getEventsList() : (db.events || []));
  const eventTitleMap = new Map(eventsList.map(ev => [String(ev.id), ev.name || '']));
  const memoAttCountMap = new Map();
  (db.postAttachments || []).forEach(a => {
    const mid = String(a?.memo_id || '');
    if (!mid) return;
    memoAttCountMap.set(mid, (memoAttCountMap.get(mid) || 0) + 1);
  });
  const memoEventIdSetMap = new Map();
  (db.postEventLinks || []).forEach(l => {
    const mid = String(l?.memo_id || '');
    const eid = String(l?.event_id || '');
    if (!mid || !eid) return;
    if (!memoEventIdSetMap.has(mid)) memoEventIdSetMap.set(mid, new Set());
    memoEventIdSetMap.get(mid).add(eid);
  });
  const getLinkedIdsFast = m => {
    const set = memoEventIdSetMap.get(String(m?.id || ''));
    if (m?.event_id) {
      if (!set) return [String(m.event_id)];
      if (set.has(String(m.event_id))) return [...set];
      return [String(m.event_id), ...set];
    }
    return set ? [...set] : [];
  };
  const q = (ui.searchQuery || '').trim().toLowerCase();
  const isAdv = isAdvisor();
  const myUid = currentUser?.id || '';
  const searchEventIdStr = String(ui.searchEventId || '');

  const searchResults = (db.memos || []).filter(m => {
    if (!m) return false;
    // 顧問のみ記録は顧問以外の検索結果から除外
    if (m.scope === 'advisor_only' && !isAdv) return false;
    // 他の部員の個人メモ（scope === 'personal'）は画面共有時のプライバシー保護のため除外
    if (m.scope === 'personal' && m.author_id !== myUid) return false;
    if (!ui.searchShowCleared && m.status === 'cleared') return false;
    if (!memoMatchesTagFilter(m)) return false;
    if (ui.searchOnlyMedia && !m.audio_url && !(memoAttCountMap.get(String(m.id)) > 0)) return false;
    if (ui.searchSongId === '__none__') {
      if (m.song_id) return false;
    } else if (ui.searchSongId && m.song_id !== ui.searchSongId) return false;
    if (searchEventIdStr) {
      const linkedSet = memoEventIdSetMap.get(String(m.id));
      const directMatch = String(m.event_id || '') === searchEventIdStr;
      if (!directMatch && !(linkedSet && linkedSet.has(searchEventIdStr))) return false;
    }
    if (ui.searchPart) {
      if (ui.searchPart === '__exercise__') {
        if (m.kind !== 'exercise' && m.scope !== 'exercise') return false;
      } else if (m.target_part !== ui.searchPart && !String(m.target_part || '').startsWith(ui.searchPart)) {
        return false;
      }
    }
    if (q) {
      const st = songMap.get(String(m.song_id || ''))?.title || '';
      const venName = m.venue_id ? (venueMap.get(String(m.venue_id))?.name || '') : '';
      const evNames = getLinkedIdsFast(m).map(id => eventTitleMap.get(id) || '').join(' ');
      const resolvedAuthor = displayMemoAuthor(m);
      const hay = `${m.summary || ''} ${m.raw_text || ''} ${m.section || ''} ${m.author_name || ''} ${resolvedAuthor} ${m.target_part || ''} ${st} ${evNames} ${venName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const archLimit = Math.max(50, Number(ui.archiveSearchVisibleLimit) || 50);
  const shown = searchResults.slice(0, archLimit);
  const remainArch = Math.max(0, searchResults.length - shown.length);
  const countLabel = remainArch > 0
    ? `検索結果：${searchResults.length}件（${shown.length}件を表示中）`
    : `検索結果：${searchResults.length}件`;
  const hitLimit = Boolean(db.archiveMemosHitLimit || (db.memos || []).length >= 2000);
  const canLoadOlder = Boolean(db.archiveMemosHitLimit && db.archiveMemosHasMoreOlder !== false);
  const loadState = db.archiveMemosLoadState || (db.allMemosLoaded ? 'loaded' : 'idle');
  const statusBannerHtml = loadState === 'loading'
    ? `<div class="px-3 py-2 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-bold">⏳ 過去の全履歴を読み込み中...</div>`
    : (loadState === 'error'
      ? `<div class="px-3 py-2 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between gap-2 flex-wrap">
          <span>⚠️ 過去履歴の補完取得に失敗しました（現在キャッシュ済みの履歴のみ表示中）</span>
          <button type="button" id="arch-retry-load-btn" class="px-2.5 py-1 rounded-xl bg-white hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-extrabold shrink-0">🔄 再試行</button>
        </div>`
      : '');

  return `
    ${statusBannerHtml}
    <div class="px-1 flex items-center justify-between gap-2 flex-wrap text-[11px] font-extrabold text-slate-500">
      <span>${esc(countLabel)}</span>
      ${hitLimit ? `<span class="text-amber-700">※直近${(db.memos || []).length.toLocaleString()}件の履歴から検索中</span>` : ''}
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start">
      ${shown.length ? shown.map(m => {
        const songObj = songMap.get(String(m.song_id || '')) || null;
        const st = songObj?.title || '';
        const isArchivedSong = Boolean(songObj && songObj.active === false);
        const isEx = m.kind === 'exercise' || m.scope === 'exercise';
        const hasAtts = (memoAttCountMap.get(String(m.id)) || 0) > 0;
        const hasAudio = Boolean(m.audio_url && parseMemoMediaUrl(m.audio_url).mode !== 'invalid');
        const pracIso = String(m.practice_date || '').slice(0, 10);
        const measureBadge = !isEx && m.section ? parseMeasureInfo(m.section).badge : '';
        const metaParts = [
          m.scope === 'part' && m.target_part ? m.target_part : '',
          m.scope === 'advisor_only' ? '🔒顧問のみ' : '',
          m.scope === 'personal' ? '🔒個人' : '',
          displayMemoAuthor(m)
        ].filter(Boolean);
        return `
          <article class="arch-memo-card p-3 rounded-2xl bg-white hover:bg-slate-50/90 border border-slate-200 transition space-y-1.5 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0 flex-wrap text-[10px]">
                ${/^\d{4}-\d{2}-\d{2}$/.test(pracIso) ? `
                  <button type="button" data-arch-jump-date="${esc(pracIso)}"
                    class="arch-jump-date-btn px-2 py-0.5 rounded bg-slate-800 hover:bg-navy-900 text-white font-extrabold transition shrink-0"
                    title="この日の練習日誌を開く">
                    📅 ${formatShortDate(pracIso)}
                  </button>
                ` : `<span class="px-2 py-0.5 rounded bg-slate-800 text-white font-extrabold shrink-0">${formatShortDate(m.practice_date)}</span>`}
                ${isEx
                  ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-extrabold shrink-0">🤸 体操・発声</span>'
                  : `${st ? `<button type="button" data-arch-jump-song="${esc(m.song_id)}" class="arch-jump-song-btn px-2 py-0.5 rounded ${isArchivedSong ? 'bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950' : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800'} font-extrabold transition truncate max-w-[160px]">${isArchivedSong ? '🗂️ ' : '🎼 '}${esc(st)}</button>` : ''}
                     ${measureBadge ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 font-extrabold shrink-0">${esc(measureBadge)}</span>` : ''}`}
              </div>
              <div class="flex items-center gap-1 shrink-0 text-[10px] font-extrabold">
                ${hasAudio ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700" title="録音・動画あり">🎙️</span>' : ''}
                ${hasAtts ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700" title="添付あり">📎</span>' : ''}
                ${m.status === 'cleared' ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">✓</span>' : ''}
              </div>
            </div>
            <button type="button" data-open-arch-memo="${esc(m.id)}"
              class="arch-memo-open-btn w-full text-left flex items-end justify-between gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
              <span class="min-w-0 flex-1 space-y-1">
                <span class="block text-xs font-bold text-slate-900 leading-snug line-clamp-2 break-words ${m.status === 'cleared' ? 'line-through text-slate-500' : ''}">${esc(m.summary || m.raw_text)}</span>
                <span class="block text-[10px] font-bold text-slate-500 truncate">${esc(metaParts.join(' ・ '))}</span>
              </span>
              <span class="text-slate-500 text-xs font-extrabold shrink-0">›</span>
            </button>
          </article>
        `;
      }).join('') : `<div class="md:col-span-2 p-6 rounded-3xl bg-white border border-slate-200 text-center space-y-2.5"><p class="text-xs font-bold text-slate-500">${(ui.memoTagFilter || []).length ? '該当するつぶやきがありません' : '条件に一致するつぶやき・録音はありません'}</p><div class="flex items-center justify-center gap-2 flex-wrap"><button type="button" data-rd-cta="reset-arch" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold">条件をリセット</button><button type="button" data-rd-cta="go-record" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">✏️ つぶやきを記録する</button></div></div>`}
    </div>
    ${(remainArch > 0 || canLoadOlder) ? `
      <div class="flex items-center justify-center gap-2 pt-1 flex-wrap">
        ${remainArch > 0 ? `
          <button type="button" id="arch-show-more-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-extrabold shadow-sm transition">
            ▼ さらに${Math.min(50, remainArch)}件を表示（残り ${remainArch}件）
          </button>
        ` : ''}
        ${canLoadOlder ? `
          <button type="button" id="arch-load-older-btn" class="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition">
            📥 さらに古い履歴をサーバーから読み込む
          </button>
        ` : ''}
      </div>
    ` : ''}
  `;
}

function renderDiaryAndSearchView() {
  const targetDate = ui.diaryDate || getTodayISO();
  const rawDp = db.dailyPlans[targetDate];
  const isExplicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(rawDp);
  const isRegOff = typeof isRegularOffDay === 'function' && isRegularOffDay(targetDate);
  const hasPlan = typeof hasActivePracticePlan === 'function' ? hasActivePracticePlan(targetDate) : Boolean(rawDp);
  const isOffTarget = isExplicitOff || (isRegOff && !hasPlan);
  const isExceptionPracticeOnOffDay = isRegOff && !isOffTarget;
  const targetWd = typeof getWeekdayJP === 'function' ? getWeekdayJP(targetDate) : '';
  const defaultGoalText = isOffTarget
    ? (isExplicitOff ? (rawDp?.goal || '🌿 本日は練習休み（OFF）') : `🌿 定休日（${targetWd}曜・OFF）`)
    : 'この日の練習記録はありません';
  const dp = rawDp || { date: targetDate, goal: defaultGoalText, timetable: [], actual_log: '' };
  const displayGoal = dp.goal || defaultGoalText;
  const ex = db.exercises[targetDate] || { date: targetDate, items: [] };
  const dayMemos = (db.memos || []).filter(m =>
    String(m.practice_date || '').slice(0, 10) === targetDate &&
    (m.scope !== 'advisor_only' || isAdvisor()) &&
    (m.scope !== 'personal' || m.author_id === currentUser?.id)
  );
  const songs = db.songs || [];
  const activeSearchSongs = songs.filter(s => s.active !== false);
  const archivedSearchSongs = songs.filter(s => s.active === false);
  const selectedSearchSong = ui.searchSongId ? songs.find(s => s.id === ui.searchSongId) : null;

  const durText = (!isOffTarget && dp.practice_start && dp.practice_end) ? formatDur(dp.practice_start, dp.practice_end) : '';
  const absenceCardHtml = typeof renderDateAbsenceSummaryCard === 'function'
    ? renderDateAbsenceSummaryCard(targetDate, `🗓️ ${formatShortDate(targetDate)} の欠席・遅刻・早退`, false)
    : '';
  const linkedEvItems = typeof resolvePlanLinkedEvents === 'function'
    ? resolvePlanLinkedEvents(dp, targetDate)
    : (() => {
        const one = typeof resolvePlanLinkedEvent === 'function'
          ? resolvePlanLinkedEvent(dp, targetDate)
          : { event: null, isSameDay: false, isExplicit: false };
        return one.event ? [one] : [];
      })();
  const linkedEvInfo = linkedEvItems[0] || { event: null, isSameDay: false, isExplicit: false };
  const diarySelectedEventId = Object.prototype.hasOwnProperty.call(ui.diaryEventDrafts || {}, targetDate)
    ? ui.diaryEventDrafts[targetDate]
    : String(dp.event_id || (linkedEvInfo.isSameDay && linkedEvInfo.event ? linkedEvInfo.event.id : ''));

  return `
    <div class="space-y-3.5 animate-fade">
      <div class="grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
        <button type="button" data-diary-sub="diary" class="diary-sub-btn py-2 rounded-xl text-xs font-extrabold ${ui.diarySubTab === 'diary' ? 'bg-navy-900 text-white' : 'text-slate-600'}">📖 日別練習日誌</button>
        <button type="button" data-diary-sub="search" class="diary-sub-btn py-2 rounded-xl text-xs font-extrabold ${ui.diarySubTab === 'search' ? 'bg-indigo-600 text-white' : 'text-slate-600'}">🔍 過去つぶやき・録音検索</button>
      </div>

      ${ui.diarySubTab === 'search' ? (() => {
        const activeFilterCount = (ui.searchSongId ? 1 : 0) + (ui.searchEventId ? 1 : 0) + (ui.searchPart ? 1 : 0) + (ui.searchOnlyMedia ? 1 : 0) + (ui.searchShowCleared ? 1 : 0) + ((ui.memoTagFilter || []).length ? 1 : 0);
        const filterOpen = Boolean(ui.archFilterOpen);
        return `
        <section class="bg-white rounded-3xl border border-slate-200 p-3.5 md:p-4 space-y-2.5 shadow-sm">
          <div class="flex items-center gap-2">
            <div class="flex-1 min-w-0 relative">
              <input id="arch-q" type="text" value="${esc(ui.searchQuery)}" placeholder="🔍 キーワード（例：ブレス、24小節、子音...）"
                class="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <button type="button" id="arch-clear-q" aria-label="検索をクリア" class="${ui.searchQuery ? '' : 'hidden '}absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full text-slate-600 hover:bg-slate-200/70 text-sm font-bold flex items-center justify-center">×</button>
            </div>
            <button type="button" id="arch-toggle-filter-btn" aria-expanded="${filterOpen ? 'true' : 'false'}"
              class="px-3 py-2.5 rounded-2xl border text-xs font-extrabold shrink-0 transition ${filterOpen || activeFilterCount ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'}">
              ⚙️ 絞込${activeFilterCount ? ` (${activeFilterCount})` : ''} ${filterOpen ? '▲' : '▼'}
            </button>
          </div>
          ${selectedSearchSong ? `
            <div class="flex items-center justify-end">
              <button type="button" id="arch-open-song-detail-btn"
                class="px-3 py-1 rounded-xl ${selectedSearchSong.active === false ? 'bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950' : 'bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800'} text-[11px] font-extrabold transition">
                ${selectedSearchSong.active === false ? '🗂️' : '🎼'} 『${esc(selectedSearchSong.title)}』の履歴ページへ ›
              </button>
            </div>
          ` : ''}
          <div id="arch-filter-panel" class="${filterOpen ? 'pt-2 border-t border-slate-100 space-y-2.5' : 'hidden'}">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select id="arch-song" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="">🎼 すべての曲（過去の曲を含む）</option>
                <option value="__none__" ${ui.searchSongId === '__none__' ? 'selected' : ''}>💬 曲未指定のつぶやき</option>
                ${archivedSearchSongs.length ? `
                  <optgroup label="🔥 現在取り組み中の曲">
                    ${activeSearchSongs.map(s => `<option value="${esc(s.id)}" ${ui.searchSongId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
                  </optgroup>
                  <optgroup label="🗂️ 過去に取り組んだ曲（履歴）">
                    ${archivedSearchSongs.map(s => `<option value="${esc(s.id)}" ${ui.searchSongId === s.id ? 'selected' : ''}>🗂️ ${esc(s.title)}</option>`).join('')}
                  </optgroup>
                ` : songs.map(s => `<option value="${esc(s.id)}" ${ui.searchSongId === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
              </select>
              <select id="arch-event" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="">🎤 すべての関連本番</option>
                ${(typeof getEventsList === 'function' ? getEventsList() : (db.events || [])).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map(ev => `<option value="${esc(ev.id)}" ${ui.searchEventId === ev.id ? 'selected' : ''}>${esc(formatShortDate(ev.date))} ${esc(ev.name)}</option>`).join('')}
              </select>
              <select id="arch-part" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                <option value="">🎵 すべての対象</option>
                <option value="全体" ${ui.searchPart === '全体' ? 'selected' : ''}>🏫 全体</option>
                ${PARTS.map(pt => `<option value="${pt}" ${ui.searchPart === pt ? 'selected' : ''}>${pt}</option>`).join('')}
                <option value="__exercise__" ${ui.searchPart === '__exercise__' ? 'selected' : ''}>🤸 体操・発声</option>
              </select>
            </div>
            <div class="flex items-center gap-3 flex-wrap text-[11px] font-bold text-slate-600">
              <label class="flex items-center gap-1.5 cursor-pointer"><input id="arch-media" type="checkbox" ${ui.searchOnlyMedia ? 'checked' : ''}> 🎙️ 録音・添付ありのみ</label>
              <label class="flex items-center gap-1.5 cursor-pointer"><input id="arch-cleared" type="checkbox" ${ui.searchShowCleared ? 'checked' : ''}> ✓ 解決済の履歴も含む</label>
            </div>
            <div>${memoTagFilterBarHTML()}</div>
          </div>
        </section>

        <div id="arch-results-wrap" class="space-y-2.5">
          ${renderArchiveSearchResultsHTML()}
        </div>
      `;
      })() : (() => {
        const practiceDateSet = new Set();
        Object.entries(db.dailyPlans || {}).forEach(([d, p]) => {
          if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
          const explicitOff = typeof isExplicitOffPlan === 'function' && isExplicitOffPlan(p);
          const hasContent = (Array.isArray(p.timetable) && p.timetable.length > 0) ||
            Boolean(String(p.actual_log || '').trim()) ||
            Boolean(p.part_plans && PARTS.some(pt => String(p.part_plans[pt] || '').trim())) ||
            (typeof hasPlanDaySchedule === 'function' && hasPlanDaySchedule(p)) ||
            (!explicitOff && Boolean(String(p.goal || '').trim()));
          if (hasContent) practiceDateSet.add(d);
        });
        Object.entries(db.exercises || {}).forEach(([d, e]) => {
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Array.isArray(e?.items) && e.items.length > 0) practiceDateSet.add(d);
        });
        (db.memos || []).forEach(m => {
          if (!m) return;
          if (m.scope === 'advisor_only' && !isAdvisor()) return;
          if (m.scope === 'personal' && m.author_id !== currentUser?.id) return;
          const md = String(m.practice_date || '').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(md)) practiceDateSet.add(md);
        });
        (db.events || []).forEach(ev => {
          const ed = String(ev?.date || '').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(ed)) practiceDateSet.add(ed);
        });
        (db.calendarSyncItems || []).forEach(it => {
          if (!it || it.sync_state === 'ignored' || it.sync_state === 'calendar_deleted') return;
          if (it.item_kind === 'project' || it.item_kind === 'partial' || it.item_kind === 'practice' || it.item_kind === 'event') {
            const cd = String(it.target_date || '').slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(cd)) practiceDateSet.add(cd);
          }
        });
        const sortedPracticeDates = [...practiceDateSet].sort();
        const prevPracticeDate = [...sortedPracticeDates].reverse().find(d => d < targetDate) || '';
        const nextPracticeDate = sortedPracticeDates.find(d => d > targetDate) || '';
        const hasActualDraft = Object.prototype.hasOwnProperty.call(ui.diaryActualDrafts || {}, targetDate);
        const curActualLog = hasActualDraft ? ui.diaryActualDrafts[targetDate] : (dp.actual_log || '');
        const isFullEditOpen = Boolean(ui.diaryFullEditOpen || hasActualDraft);
        const myTagExample = profile?.nickname
          ? `【${profile.part ? `${profile.part}・` : ''}${profile.nickname}】`
          : '【氏名】';

        const isAppendOpen = typeof ui.diaryAppendOpen === 'boolean' ? ui.diaryAppendOpen : !String(dp.actual_log || '').trim();
        return `
        <section class="bg-white rounded-3xl border border-slate-200 p-3 space-y-2 shadow-sm">
          <div class="flex items-center justify-between gap-1.5 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap flex-1 justify-center sm:justify-start min-w-0">
              <button type="button" id="diary-prev-btn" class="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-extrabold text-slate-700 shrink-0" title="1日前">‹ 前日</button>
              <input id="diary-date-in" type="date" value="${esc(targetDate)}" class="flex-1 min-w-[140px] max-w-full min-h-[44px] px-2.5 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-extrabold text-indigo-950">
              ${targetDate !== getTodayISO() ? `<button type="button" id="diary-today-btn" class="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-[11px] font-extrabold shrink-0">今日</button>` : ''}
              <button type="button" id="diary-next-btn" class="min-h-[44px] px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-extrabold text-slate-700 shrink-0" title="1日後">翌日 ›</button>
            </div>
            <div class="flex items-center justify-between gap-1.5 w-full sm:w-auto">
              <button type="button" id="diary-prev-practice-btn" data-jump-pdate="${esc(prevPracticeDate)}"
                class="flex-1 sm:flex-none px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-900">
                ◀ 前の練習日${prevPracticeDate ? ` (${esc(formatShortDate(prevPracticeDate))})` : '（過去検索）'}
              </button>
              <button type="button" id="diary-next-practice-btn" data-jump-pdate="${esc(nextPracticeDate)}" ${nextPracticeDate ? '' : 'disabled'}
                class="flex-1 sm:flex-none px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition ${nextPracticeDate ? 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-900' : 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed'}">
                ${nextPracticeDate ? `(${esc(formatShortDate(nextPracticeDate))}) ` : ''}次の練習日 ▶
              </button>
            </div>
          </div>
        </section>

        ${linkedEvItems.length ? `
          <div class="space-y-2">
            ${linkedEvItems.map((item, idx) => `
              <section class="p-3.5 rounded-3xl ${item.isSameDay ? 'bg-amber-50 border-amber-300' : 'bg-indigo-50/70 border-indigo-200'} border flex items-center justify-between gap-2 flex-wrap shadow-sm">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="px-2 py-0.5 rounded-lg ${item.isSameDay ? 'bg-amber-500 text-navy-950' : 'bg-indigo-600 text-white'} text-[10px] font-extrabold">
                      ${item.isSameDay ? (linkedEvItems.filter(x => x.isSameDay).length > 1 ? `🎉 本番当日 (${idx + 1}/${linkedEvItems.filter(x => x.isSameDay).length})` : '🎉 本番当日') : '🎤 紐づく本番'}
                    </span>
                    <span class="text-[11px] font-bold text-slate-600">${esc(formatJPDate(item.event.date))}${item.event.venue ? `・📍${esc(item.event.venue)}` : ''}</span>
                  </div>
                  <p class="text-xs font-extrabold text-slate-900 mt-1 break-words">${esc(item.event.name)}</p>
                </div>
                <button type="button" data-diary-jump-event="${esc(item.event.id)}"
                  class="diary-jump-event-btn px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[10px] font-extrabold shrink-0 transition">
                  本番詳細を見る ›
                </button>
              </section>
            `).join('')}
          </div>
        ` : ''}

        ${typeof renderDateCalendarExtraActivitiesHTML === 'function' ? renderDateCalendarExtraActivitiesHTML(targetDate) : ''}

        <div class="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 items-start">
          <div class="lg:col-span-6 space-y-3.5">
            <div class="lg:hidden">${absenceCardHtml}</div>

            <section class="bg-white rounded-3xl border ${isOffTarget ? 'border-emerald-200' : 'border-slate-200'} p-4 md:p-5 space-y-3 shadow-sm">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <h3 class="text-xs font-extrabold text-slate-900">📋 ${formatJPDate(targetDate)} の予定＆時間の流れ</h3>
                <div class="flex items-center gap-1.5 flex-wrap">
                  ${isOffTarget
                    ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-[10px] font-extrabold">🌿 ${isExplicitOff ? '練習お休み（OFF）' : `定休日（${esc(targetWd)}曜・OFF）`}</span>`
                    : `${(dp.practice_start && dp.practice_end) ? `<span class="px-2 py-0.5 rounded-lg bg-navy-900 text-white text-[10px] font-extrabold">🕒 ${esc(dp.practice_start)}〜${esc(dp.practice_end)}${durText ? `（${esc(durText)}）` : ''}</span>` : ''}
                       ${isExceptionPracticeOnOffDay ? `<span class="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[10px] font-extrabold">📌 例外・臨時練習（${esc(targetWd)}）</span>` : ''}`}
                </div>
              </div>
              ${isOffTarget
                ? `<p class="text-xs font-bold text-emerald-950 bg-emerald-50/70 border border-emerald-200/80 p-3 rounded-2xl whitespace-pre-wrap break-words">${esc(displayGoal)}</p>`
                : `<p class="text-xs font-bold text-indigo-950 bg-indigo-50/70 p-3 rounded-2xl whitespace-pre-wrap break-words">🎯 ゴール：${esc(displayGoal)}</p>`}

              ${!isOffTarget && typeof renderRichPlanDayScheduleHTML === 'function' ? renderRichPlanDayScheduleHTML(dp, targetDate, { isDiary: true }) : ''}

              ${(dp.timetable && dp.timetable.length) ? `
                <div class="relative pl-4 space-y-1.5 before:content-[''] before:absolute before:left-1.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-indigo-200">
                  ${dp.timetable.map((s, slotIdx) => {
                    const slotRange = s.time || (s.startTime && s.endTime ? `${s.startTime}-${s.endTime}` : '');
                    const slotDur = (s.startTime && s.endTime) ? formatDur(s.startTime, s.endTime) : '';
                    const branches = Array.isArray(s.branches) ? s.branches.filter(b => b && typeof b === 'object') : [];
                    const hasBranches = branches.length > 0;
                    const isEx = !hasBranches && (s.typeId === 'exercise' || /体操|発声/.test(s.title || ''));
                    const isPart = hasBranches
                      ? branches.some(b => b.typeId === 'part')
                      : (s.typeId === 'part' || /パート/.test(s.title || ''));
                    const dotCls = hasBranches ? 'bg-violet-600' : (isEx ? 'bg-emerald-600' : (isPart ? 'bg-violet-600' : 'bg-indigo-600'));
                    const headline = hasBranches
                      ? `🔀 ${branches.map(b => b.groupLabel || b.title || '分岐').join(' / ')}`
                      : (s.title || '（タイトルなし）');
                    const subline = hasBranches
                      ? branches.map(b => `${b.groupLabel ? `[${b.groupLabel}]` : ''}${b.title || ''}`).join(' ・ ')
                      : (s.detail || '');
                    return `
                      <div class="relative">
                        <span class="absolute -left-[13px] top-3 w-2.5 h-2.5 rounded-full ${dotCls} ring-2 ring-white"></span>
                        <button type="button" data-diary-slot-idx="${slotIdx}"
                          class="diary-slot-open-btn w-full text-left p-2.5 rounded-2xl bg-slate-50 hover:bg-indigo-50/50 border border-slate-200/80 transition flex items-center justify-between gap-2">
                          <div class="min-w-0 flex-1 space-y-0.5">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="text-[10px] font-extrabold text-navy-900">${esc(slotRange || '時間未設定')}</span>
                              ${slotDur ? `<span class="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-extrabold text-slate-500">${esc(slotDur)}</span>` : ''}
                            </div>
                            <p class="text-xs font-extrabold text-slate-900 truncate">${esc(headline)}</p>
                            ${subline ? `<p class="text-[10px] text-slate-500 truncate">${esc(subline)}</p>` : ''}
                          </div>
                          <span class="text-slate-400 text-sm font-extrabold shrink-0">›</span>
                        </button>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : `<p class="text-[11px] ${isOffTarget ? 'text-emerald-700/80' : 'text-slate-400'}">${isOffTarget ? 'この日は練習お休み（タイムテーブルなし）です' : 'この日のタイムテーブルは登録されていません'}</p>`}

              ${(ex.items && ex.items.length) ? `
                <details class="p-2.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 text-[11px] text-emerald-950">
                  <summary class="font-extrabold cursor-pointer select-none">🤸 発声・体操メニュー（${ex.items.length}項目）</summary>
                  <p class="mt-1.5 leading-relaxed break-words">${ex.items.map(i => esc(i.name)).join(' ／ ')}</p>
                </details>
              ` : ''}
            </section>

            <section class="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 space-y-3 shadow-sm">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <h3 class="text-xs font-extrabold text-slate-900">✍️ 実施記録・振り返りメモ</h3>
                <div class="flex items-center gap-1.5">
                  <button type="button" id="toggle-diary-append-btn" aria-expanded="${isAppendOpen ? 'true' : 'false'}" class="px-2.5 py-1 rounded-xl ${isAppendOpen ? 'bg-indigo-100 text-indigo-900' : 'bg-indigo-600 hover:bg-indigo-700 text-white'} text-[10px] font-extrabold transition">
                    ${isAppendOpen ? '▲ 追記を閉じる' : '＋ 追記する'}
                  </button>
                  <button type="button" id="toggle-diary-full-edit-btn" aria-expanded="${isFullEditOpen ? 'true' : 'false'}" class="px-2.5 py-1 rounded-xl ${isFullEditOpen ? 'bg-slate-200 text-slate-800' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'} text-[10px] font-extrabold">
                    ${isFullEditOpen ? '▲ 閉じる' : '✏️ 全文修正'}
                  </button>
                </div>
              </div>

              <!-- 現在の振り返りログ表示 -->
              ${dp.actual_log ? `
                <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">${esc(dp.actual_log)}</div>
              ` : (db.fetchedDiaryDates?.[targetDate] === 'loading'
                  ? '<div role="status" class="p-3 rounded-2xl bg-slate-50 border border-slate-200 animate-pulse text-xs font-bold text-slate-500">記録を読み込み中…</div>'
                  : '<p class="text-[11px] text-slate-500 px-1">まだこの日の振り返り記録はありません。</p>')}

              <!-- 安全な「＋ 自分の振り返りを追記」クイックボックス（上書き事故防止・折りたたみ対応） -->
              <div id="diary-quick-append-wrap" class="${isAppendOpen ? 'p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2' : 'hidden'}">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <label for="diary-quick-append-in" class="text-[11px] font-extrabold text-indigo-950">＋ 自分の振り返りを追記（上書き防止）</label>
                  <span class="text-[10px] font-bold text-indigo-700">${esc(myTagExample)} 付き</span>
                </div>
                <div class="flex flex-col sm:flex-row sm:items-end gap-2">
                  <textarea id="diary-quick-append-in" data-autogrow="1" rows="3" maxlength="500" placeholder="例：通し練習で後半のテンポが走ったので次回メトロノーム確認したい"
                    class="w-full sm:flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs font-bold leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-400">${esc((() => { if (ui.diaryAppendDrafts && Object.prototype.hasOwnProperty.call(ui.diaryAppendDrafts, targetDate)) return ui.diaryAppendDrafts[targetDate]; try { return localStorage.getItem(`choirlog_draft_diary_append_${targetDate}`) || ''; } catch (_) { return ''; } })())}</textarea>
                  <button type="button" id="append-diary-log-btn" class="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shrink-0 shadow-sm transition">＋ 追記</button>
                </div>
              </div>

              <!-- 修正・削除・本番紐付け用の全文編集パネル（折りたたみで誤上書き防止） -->
              <div id="diary-full-edit-wrap" class="${isFullEditOpen ? 'pt-2 border-t border-slate-100 space-y-2.5' : 'hidden'}">
                ${typeof buildEventSelectOptionsHTML === 'function' ? `
                  <div>
                    <label for="diary-event-in" class="block text-[10px] font-extrabold text-slate-600 mb-1">🎤 紐付ける本番日程（任意）</label>
                    <select id="diary-event-in" class="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold">
                      ${buildEventSelectOptionsHTML(diarySelectedEventId, '紐付けなし（通常練習）')}
                    </select>
                  </div>
                ` : ''}
                <div>
                  <label for="diary-actual-in" class="block text-[10px] font-extrabold text-amber-800 mb-1">⚠️ 全文の直接編集（誤字修正・整理用）</label>
                  <textarea id="diary-actual-in" rows="4" placeholder="実際にやったこと・変更点・反省など"
                    class="w-full p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed">${esc(curActualLog)}</textarea>
                </div>
                <button type="button" id="save-diary-log-btn" class="w-full py-2.5 rounded-2xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-extrabold transition">💾 全文・本番紐付けを保存する</button>
              </div>
            </section>
          </div>

          <div class="lg:col-span-6 space-y-3.5">
            <div class="hidden lg:block">${absenceCardHtml}</div>

            <section class="space-y-2">
              <h3 class="px-1 text-xs font-extrabold text-slate-700">💭 この日のつぶやき・録音（${dayMemos.length}件）</h3>
              ${db.fetchedDiaryDates?.[targetDate] === 'loading' ? `
                <div role="status" class="p-6 bg-white rounded-3xl border border-slate-200 text-center space-y-2 animate-pulse">
                  <div class="h-3 rounded bg-slate-200 mx-auto" style="width:45%"></div>
                  <p class="text-xs font-bold text-slate-500">この日のつぶやきを読み込み中…</p>
                </div>
              ` : (dayMemos.length ? dayMemos.map(m => {
                const sObj = songs.find(s => s.id === m.song_id) || null;
                const hasAtts = typeof getMemoAttachments === 'function' && getMemoAttachments(m.id).length > 0;
                const hasAudio = Boolean(m.audio_url && parseMemoMediaUrl(m.audio_url).mode !== 'invalid');
                const titleLabel = sObj
                  ? `${sObj.active === false ? '🗂️ ' : '🎼 '}${sObj.title}${m.section ? ` (${m.section})` : ''}`
                  : `${m.kind === 'exercise' ? '🤸 体操・発声' : '全体'}${m.section ? ` (${m.section})` : ''}`;
                return `
                <article class="diary-memo-card p-3 rounded-2xl bg-white hover:bg-slate-50/90 border border-slate-200 transition space-y-1 shadow-sm">
                  <div class="flex items-center justify-between gap-2 text-[10px]">
                    <div class="flex items-center gap-1.5 min-w-0">
                      ${sObj ? `
                        <button type="button" data-diary-jump-song="${esc(sObj.id)}"
                          class="diary-jump-song-btn font-extrabold text-indigo-700 hover:underline text-left truncate">
                          ${esc(titleLabel)}
                        </button>
                      ` : `<span class="font-extrabold text-indigo-800 truncate">${esc(titleLabel)}</span>`}
                      ${m.scope === 'personal' ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-extrabold shrink-0">🔒</span>' : ''}
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                      ${hasAudio ? '<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-extrabold">🎙️</span>' : ''}
                      ${hasAtts ? '<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-extrabold">📎</span>' : ''}
                      <span class="text-slate-500 font-bold">${esc(displayMemoAuthor(m))}</span>
                    </div>
                  </div>
                  <button type="button" data-open-diary-memo="${esc(m.id)}"
                    class="diary-memo-open-btn w-full text-left flex items-center justify-between gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
                    <span class="text-xs text-slate-800 leading-snug line-clamp-2 break-words flex-1 min-w-0">${esc(m.summary || m.raw_text)}</span>
                    <span class="text-slate-500 text-xs font-extrabold shrink-0">›</span>
                  </button>
                </article>
                `;
              }).join('') : '<div class="text-center py-6 bg-white rounded-3xl border border-slate-200 space-y-2.5"><p class="text-xs font-bold text-slate-500">この日のつぶやきはありません</p><button type="button" data-rd-cta="go-record" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold">✏️ つぶやきを記録する</button></div>')}
            </section>
          </div>
        </div>
      `;
      })()}
    </div>
  `;
}

function bindArchiveResultActions(container) {
  if (!container) return;
  container.querySelector('#arch-retry-load-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (typeof ensureAllArchiveMemosLoaded !== 'function') return;
    btn.disabled = true;
    btn.textContent = '再取得中...';
    await ensureAllArchiveMemosLoaded({ forceRetry: true });
    const wrap = document.getElementById('arch-results-wrap');
    if (wrap) {
      wrap.innerHTML = renderArchiveSearchResultsHTML();
      bindArchiveResultActions(wrap);
    }
  });
  container.querySelector('#arch-show-more-btn')?.addEventListener('click', () => {
    ui.archiveSearchVisibleLimit = (Number(ui.archiveSearchVisibleLimit) || 50) + 50;
    container.innerHTML = renderArchiveSearchResultsHTML();
    bindArchiveResultActions(container);
  });
  container.querySelector('#arch-load-older-btn')?.addEventListener('click', async e => {
    if (typeof loadOlderArchiveMemosPage !== 'function') return;
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '読み込み中...';
    try {
      const res = await loadOlderArchiveMemosPage(500);
      if (res.added > 0) {
        ui.archiveSearchVisibleLimit = (Number(ui.archiveSearchVisibleLimit) || 50) + 50;
        showToast(`古い履歴を ${res.added} 件読み込みました`, 'success');
      } else {
        showToast('これ以上古い履歴はありません', 'info');
      }
      const wrap = document.getElementById('arch-results-wrap');
      if (wrap) {
        wrap.innerHTML = renderArchiveSearchResultsHTML();
        bindArchiveResultActions(wrap);
      }
    } catch (err) {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.textContent = '📥 さらに古い履歴をサーバーから読み込む';
      }
      showToast(`読み込み失敗：${err?.message || err}`, 'error');
    }
  });
  container.querySelectorAll('.toggle-play-btn').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.togglePlay;
    ui.playingMemoId = ui.playingMemoId === id ? '' : id;
    container.innerHTML = renderArchiveSearchResultsHTML();
    bindArchiveResultActions(container);
  }));
  container.querySelectorAll('.arch-jump-date-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const d = b.dataset.archJumpDate || '';
    if (!d) return;
    ui.diaryDate = d;
    ui.diarySubTab = 'diary';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  container.querySelectorAll('.arch-jump-song-btn').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const sid = b.dataset.archJumpSong || '';
    if (!sid) return;
    if (typeof openSongDetailTab === 'function') {
      openSongDetailTab(sid);
    } else {
      ui.selectedSongId = sid;
      ui.tab = 'songs';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }));
  container.querySelectorAll('.arch-memo-open-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.openArchMemo || '';
      if (id) openVoiceMemoDetailModal(id);
    });
  });
  container.querySelectorAll('[data-rd-cta="reset-arch"]').forEach(btn => btn.addEventListener('click', () => {
    ui.searchQuery = '';
    ui.searchSongId = '';
    ui.searchEventId = '';
    ui.searchScope = 'all';
    ui.memoTagFilter = [];
    renderView();
  }));
  container.querySelectorAll('[data-rd-cta="go-record"]').forEach(btn => btn.addEventListener('click', () => {
    ui.tab = 'record';
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
  bindDeleteMemoButtons(container);
}

/**
 * 初期ロード枠（直近90日・最新300件）より過去の日付を開いた際、オンデマンドでその日の計画・発声・つぶやきを補完取得する
 */
async function ensureDiaryDateLoaded(dateIso) {
  if (!sb || !dateIso) return;
  const d = String(dateIso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
  if (db.fetchedDiaryDates?.[d]) return;
  db.fetchedDiaryDates = db.fetchedDiaryDates || {};
  if (db.dailyPlans[d] && db.exercises[d] && db.allMemosLoaded) {
    db.fetchedDiaryDates[d] = true;
    return;
  }
  db.fetchedDiaryDates[d] = 'loading';

  try {
    const hasCalForDate = (db.calendarSyncItems || []).some(x => x && String(x.target_date || '').slice(0, 10) === d);
    const [planRes, exRes, memoRes, calRes] = await Promise.all([
      db.dailyPlans[d] ? Promise.resolve({ data: null, error: null }) : sb.from('daily_plans').select('*').eq('date', d).maybeSingle(),
      db.exercises[d] ? Promise.resolve({ data: null, error: null }) : sb.from('exercises').select('*').eq('date', d).maybeSingle(),
      db.allMemosLoaded ? Promise.resolve({ data: null, error: null }) : sb.from('memos').select('*').eq('practice_date', d).order('created_at', { ascending: false }),
      hasCalForDate ? Promise.resolve({ data: null, error: null }) : sb.from('calendar_sync_items').select('*').eq('target_date', d)
    ]);
    const hadErr = Boolean(planRes?.error || exRes?.error || memoRes?.error || calRes?.error);
    if (hadErr) {
      delete db.fetchedDiaryDates[d];
    } else {
      db.fetchedDiaryDates[d] = true;
    }
    let changed = false;
    if (!planRes?.error && planRes?.data) { db.dailyPlans[d] = planRes.data; changed = true; }
    if (!exRes?.error && exRes?.data) { db.exercises[d] = exRes.data; changed = true; }
    if (!calRes?.error && Array.isArray(calRes?.data) && calRes.data.length) {
      const mergedCal = new Map((db.calendarSyncItems || []).map(it => [it.id, it]));
      calRes.data.forEach(it => { if (it?.id) mergedCal.set(it.id, it); });
      db.calendarSyncItems = [...mergedCal.values()].sort((a, b) => String(a.target_date || '').localeCompare(String(b.target_date || '')));
      changed = true;
    }
    if (!memoRes?.error && Array.isArray(memoRes?.data) && memoRes.data.length) {
      const knownIds = new Set((db.memos || []).map(m => m.id));
      const added = memoRes.data.filter(m => m && !knownIds.has(m.id));
      if (added.length) {
        db.memos = [...(db.memos || []), ...added];
        changed = true;
      }
    }
    if (changed && ui.tab === 'diary' && ui.diarySubTab !== 'search' && (ui.diaryDate || getTodayISO()) === d) {
      renderView();
    }
  } catch (_) {
    delete db.fetchedDiaryDates[d];
  }
}

function bindDiaryAndSearchEvents() {
  if (typeof bindPlanDayScheduleActions === 'function') bindPlanDayScheduleActions(document);
  if (ui.diarySubTab !== 'search') {
    const curD = ui.diaryDate || getTodayISO();
    ui.diaryLoadedBase = ui.diaryLoadedBase || {};
    if (!Object.prototype.hasOwnProperty.call(ui.diaryActualDrafts || {}, curD)) {
      const curPlan = db.dailyPlans[curD];
      ui.diaryLoadedBase[curD] = {
        updated_at: curPlan?.updated_at || null,
        actual_log: curPlan?.actual_log ?? ''
      };
    }
    ensureDiaryDateLoaded(curD);
  } else if (typeof ensureAllArchiveMemosLoaded === 'function') {
    const wasLoaded = db.archiveMemosLoadState === 'loaded';
    ensureAllArchiveMemosLoaded().then(added => {
      if ((added || !wasLoaded) && ui.tab === 'diary' && ui.diarySubTab === 'search') {
        const wrap = document.getElementById('arch-results-wrap');
        if (wrap) {
          wrap.innerHTML = renderArchiveSearchResultsHTML();
          bindArchiveResultActions(wrap);
        }
      }
    });
  }

  document.getElementById('arch-open-song-detail-btn')?.addEventListener('click', () => {
    if (!ui.searchSongId) return;
    if (typeof openSongDetailTab === 'function') {
      openSongDetailTab(ui.searchSongId);
    } else {
      ui.selectedSongId = ui.searchSongId;
      ui.tab = 'songs';
      renderView();
    }
  });

  document.querySelectorAll('.diary-sub-btn').forEach(b => b.addEventListener('click', () => {
    ui.diarySubTab = b.dataset.diarySub;
    renderView();
  }));

  document.getElementById('diary-date-in')?.addEventListener('change', e => {
    if (e.target.value) {
      ui.diaryDate = e.target.value;
      renderView();
    }
  });

  document.getElementById('diary-prev-btn')?.addEventListener('click', () => {
    const cur = new Date((ui.diaryDate || getTodayISO()) + 'T00:00:00');
    cur.setDate(cur.getDate() - 1);
    ui.diaryDate = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    renderView();
  });

  document.getElementById('diary-today-btn')?.addEventListener('click', () => {
    ui.diaryDate = getTodayISO();
    renderView();
  });

  document.getElementById('diary-next-btn')?.addEventListener('click', () => {
    const cur = new Date((ui.diaryDate || getTodayISO()) + 'T00:00:00');
    cur.setDate(cur.getDate() + 1);
    ui.diaryDate = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    renderView();
  });

  document.getElementById('diary-prev-practice-btn')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const nextD = String(btn?.dataset?.jumpPdate || '').slice(0, 10);
    if (nextD) {
      ui.diaryDate = nextD;
      renderView();
      return;
    }
    if (!sb) return;
    const curDate = ui.diaryDate || getTodayISO();
    btn.disabled = true;
    try {
      const [pRes, mRes] = await Promise.all([
        sb.from('daily_plans').select('date').lt('date', curDate).order('date', { ascending: false }).limit(1),
        sb.from('memos').select('practice_date').lt('practice_date', curDate).order('practice_date', { ascending: false }).limit(1)
      ]);
      const cands = [
        pRes?.data?.[0]?.date ? String(pRes.data[0].date).slice(0, 10) : '',
        mRes?.data?.[0]?.practice_date ? String(mRes.data[0].practice_date).slice(0, 10) : ''
      ].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
      if (cands.length) {
        ui.diaryDate = cands[cands.length - 1];
        if (ui.tab === 'diary') renderView();
      } else {
        showToast('これより前の練習記録はありません', 'info');
      }
    } catch (err) {
      showToast(`過去日の検索に失敗しました：${err?.message || err}`, 'error');
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });
  document.getElementById('diary-next-practice-btn')?.addEventListener('click', e => {
    const nextD = String(e.currentTarget?.dataset?.jumpPdate || '').slice(0, 10);
    if (!nextD) return;
    ui.diaryDate = nextD;
    renderView();
  });

  document.getElementById('arch-toggle-filter-btn')?.addEventListener('click', () => {
    ui.archFilterOpen = !ui.archFilterOpen;
    renderView();
  });

  document.getElementById('toggle-diary-append-btn')?.addEventListener('click', () => {
    const targetDate = ui.diaryDate || getTodayISO();
    const curLog = db.dailyPlans[targetDate]?.actual_log || '';
    const curOpen = typeof ui.diaryAppendOpen === 'boolean' ? ui.diaryAppendOpen : !String(curLog).trim();
    ui.diaryAppendOpen = !curOpen;
    renderView();
  });

  document.getElementById('toggle-diary-full-edit-btn')?.addEventListener('click', () => {
    ui.diaryFullEditOpen = !ui.diaryFullEditOpen;
    renderView();
  });

  document.getElementById('diary-quick-append-in')?.addEventListener('input', e => {
    const d = ui.diaryDate || getTodayISO();
    ui.diaryAppendDrafts = ui.diaryAppendDrafts || {};
    ui.diaryAppendDrafts[d] = e.target.value;
    try {
      if (e.target.value) localStorage.setItem(`choirlog_draft_diary_append_${d}`, e.target.value);
      else localStorage.removeItem(`choirlog_draft_diary_append_${d}`);
    } catch (_) {}
  });

  document.getElementById('diary-actual-in')?.addEventListener('input', e => {
    const d = ui.diaryDate || getTodayISO();
    ui.diaryActualDrafts = ui.diaryActualDrafts || {};
    ui.diaryActualDrafts[d] = e.target.value;
  });

  document.getElementById('diary-event-in')?.addEventListener('change', e => {
    const d = ui.diaryDate || getTodayISO();
    ui.diaryEventDrafts = ui.diaryEventDrafts || {};
    ui.diaryEventDrafts[d] = e.target.value;
  });

  document.getElementById('append-diary-log-btn')?.addEventListener('click', async e => {
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const inp = document.getElementById('diary-quick-append-in');
    const rawEntry = inp?.value.trim() || '';
    if (!rawEntry) { showToast('追記する内容を入力してください', 'warn'); return; }
    const btn = e.currentTarget;
    const d = ui.diaryDate || getTodayISO();
    const event_id = document.getElementById('diary-event-in')?.value ?? null;
    const tagPrefix = profile?.nickname
      ? `【${profile.part ? `${profile.part}・` : ''}${profile.nickname}】`
      : '';
    const formattedEntry = tagPrefix && !rawEntry.startsWith('【') ? `${tagPrefix}${rawEntry}` : rawEntry;

    btn.disabled = true;
    btn.textContent = '追記中...';
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data: rpcRow, error: rpcErr } = await sb.rpc('append_daily_actual_log', {
        p_date: d,
        p_entry: formattedEntry,
        p_mode: 'append',
        p_expected_updated_at: null,
        p_prev_actual_log: null,
        p_event_id: event_id
      });
      if (rpcErr) {
        if (/append_daily_actual_log|PGRST202|42883/i.test(String(rpcErr.message || rpcErr.code || ''))) {
          const { data: latest } = await sb.from('daily_plans').select('*').eq('date', d).maybeSingle();
          const prevLog = String(latest?.actual_log || db.dailyPlans[d]?.actual_log || '').trim();
          const mergedLog = prevLog ? `${prevLog}\n${formattedEntry}` : formattedEntry;
          const { error: fbErr } = await sb.rpc('update_actual_log', { p_date: d, p_actual_log: mergedLog, p_event_id: event_id });
          if (fbErr) throw fbErr;
          db.dailyPlans[d] = { ...(latest || db.dailyPlans[d] || { date: d, status: 'draft', goal: '' }), date: d, actual_log: mergedLog, ...(event_id !== null ? { event_id } : {}), updated_at: new Date().toISOString() };
        } else {
          throw rpcErr;
        }
      } else if (rpcRow) {
        db.dailyPlans[d] = { ...(db.dailyPlans[d] || {}), ...rpcRow };
      }
      if (inp) inp.value = '';
      if (ui.diaryAppendDrafts) delete ui.diaryAppendDrafts[d];
      try { localStorage.removeItem(`choirlog_draft_diary_append_${d}`); } catch (_) {}
      if (ui.diaryActualDrafts) delete ui.diaryActualDrafts[d];
      if (ui.diaryEventDrafts) delete ui.diaryEventDrafts[d];
      ui.diaryLoadedBase = ui.diaryLoadedBase || {};
      ui.diaryLoadedBase[d] = { updated_at: db.dailyPlans[d]?.updated_at || null, actual_log: db.dailyPlans[d]?.actual_log ?? '' };
      if (ui.tab === 'diary') renderView();
      showToast('✍️ 日誌に追記しました', 'success');
    } catch (err) {
      showToast(`追記エラー：${err?.message || err}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '＋ 追記';
    }
  });

  document.getElementById('save-diary-log-btn')?.addEventListener('click', async e => {
    if (!sb) { showToast('データベース未接続です', 'error'); return; }
    const btn = e.currentTarget;
    const d = ui.diaryDate || getTodayISO();
    const actual_log = document.getElementById('diary-actual-in')?.value.trim() || '';
    const event_id = document.getElementById('diary-event-in')?.value ?? '';
    const base = ui.diaryLoadedBase?.[d] || {
      updated_at: db.dailyPlans[d]?.updated_at || null,
      actual_log: db.dailyPlans[d]?.actual_log ?? null
    };
    btn.disabled = true;
    btn.textContent = '保存中...';
    try {
      if (typeof markLocalWrite === 'function') markLocalWrite();
      const { data: rpcRow, error: rpcErr } = await sb.rpc('append_daily_actual_log', {
        p_date: d,
        p_entry: actual_log,
        p_mode: 'replace',
        p_expected_updated_at: base.updated_at || null,
        p_prev_actual_log: base.actual_log ?? null,
        p_event_id: event_id
      });
      if (rpcErr) {
        const errText = String(rpcErr.message || '');
        if (rpcErr.code === '40001' || /先に日誌メモを更新/.test(errText)) {
          const { data: latest } = await sb.from('daily_plans').select('*').eq('date', d).maybeSingle();
          if (latest) {
            db.dailyPlans[d] = latest;
            ui.diaryLoadedBase = ui.diaryLoadedBase || {};
            ui.diaryLoadedBase[d] = { updated_at: latest.updated_at || null, actual_log: latest.actual_log ?? '' };
          }
          showToast('⚠️ 他のメンバーが先に日誌を更新しました。下書きを保持したまま最新データを取り込みました（内容を確認して再保存してください）', 'warn');
          return;
        }
        if (/append_daily_actual_log|PGRST202|42883/i.test(String(rpcErr.message || rpcErr.code || ''))) {
          const { data: latest } = await sb.from('daily_plans').select('*').eq('date', d).maybeSingle();
          if (latest && base.actual_log !== null && String(latest.actual_log || '').trim() !== String(base.actual_log || '').trim()) {
            db.dailyPlans[d] = latest;
            ui.diaryLoadedBase = ui.diaryLoadedBase || {};
            ui.diaryLoadedBase[d] = { updated_at: latest.updated_at || null, actual_log: latest.actual_log ?? '' };
            showToast('⚠️ 他のメンバーが先に日誌を更新しました。内容を確認してから再保存してください', 'warn');
            return;
          }
          const { error: fbErr } = await sb.rpc('update_actual_log', { p_date: d, p_actual_log: actual_log, p_event_id: event_id });
          if (fbErr) { showToast(fbErr.message, 'error'); return; }
          const existing = latest || db.dailyPlans[d] || { date: d, status: 'draft', goal: '' };
          db.dailyPlans[d] = { ...existing, date: d, actual_log, event_id, updated_at: new Date().toISOString() };
        } else {
          showToast(errText, 'error');
          return;
        }
      } else if (rpcRow) {
        db.dailyPlans[d] = { ...(db.dailyPlans[d] || {}), ...rpcRow };
      }
      if (ui.diaryActualDrafts) delete ui.diaryActualDrafts[d];
      if (ui.diaryEventDrafts) delete ui.diaryEventDrafts[d];
      ui.diaryLoadedBase = ui.diaryLoadedBase || {};
      ui.diaryLoadedBase[d] = { updated_at: db.dailyPlans[d]?.updated_at || null, actual_log: db.dailyPlans[d]?.actual_log ?? '' };
      if (ui.tab === 'diary') renderView();
      showToast('💾 日誌メモを保存しました', 'success');
    } catch (err) {
      showToast(`保存エラー：${err?.message || err}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '💾 日誌メモ・本番紐付けを保存する';
    }
  });

  if (ui.diarySubTab !== 'search') {
    const targetDate = ui.diaryDate || getTodayISO();
    const dp = db.dailyPlans[targetDate];
    document.querySelectorAll('.diary-slot-open-btn').forEach(b => b.addEventListener('click', () => {
      const idx = Number(b.dataset.diarySlotIdx);
      const slot = Array.isArray(dp?.timetable) ? dp.timetable[idx] : null;
      if (slot) openDiarySlotDetailModal(slot, targetDate);
    }));
    document.querySelectorAll('.diary-memo-open-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.openDiaryMemo || '';
        if (id) openVoiceMemoDetailModal(id);
      });
    });
    document.querySelectorAll('[data-rd-cta="go-record"]').forEach(btn => btn.addEventListener('click', () => {
      ui.tab = 'record';
      renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
    document.querySelectorAll('.toggle-play-btn').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.togglePlay;
      ui.playingMemoId = ui.playingMemoId === id ? '' : id;
      renderView();
    }));
    document.querySelectorAll('.diary-jump-song-btn').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const sid = b.dataset.diaryJumpSong || '';
      if (!sid) return;
      if (typeof openSongDetailTab === 'function') openSongDetailTab(sid);
    }));
    document.querySelectorAll('.diary-jump-event-btn').forEach(b => b.addEventListener('click', () => {
      const evId = b.dataset.diaryJumpEvent || '';
      if (evId && typeof openEventDetailTab === 'function') openEventDetailTab(evId);
    }));
  }

  // 検索窓：入力欄のDOM自体を破棄せず結果リストのみ部分更新することで、スマホの日本語変換途切れを完全解消
  const archQ = document.getElementById('arch-q');
  const clearQBtn = document.getElementById('arch-clear-q');
  const resultsWrap = document.getElementById('arch-results-wrap');

  if (resultsWrap) {
    bindArchiveResultActions(resultsWrap);
  }

  if (archQ && resultsWrap) {
    const updateResultsOnly = val => {
      ui.searchQuery = val;
      ui.archiveSearchVisibleLimit = 50;
      clearQBtn?.classList.toggle('hidden', !val);
      resultsWrap.innerHTML = renderArchiveSearchResultsHTML();
      bindArchiveResultActions(resultsWrap);
    };
    if (typeof bindImeSafeSearchInput === 'function') {
      bindImeSafeSearchInput(archQ, { debounceMs: 120, onSearch: updateResultsOnly });
    } else {
      archQ.addEventListener('input', e => updateResultsOnly(e.target.value));
    }
  }

  clearQBtn?.addEventListener('click', () => {
    ui.searchQuery = '';
    if (archQ) {
      archQ.value = '';
      archQ.focus();
    }
    clearQBtn.classList.add('hidden');
    if (resultsWrap) {
      resultsWrap.innerHTML = renderArchiveSearchResultsHTML();
      bindArchiveResultActions(resultsWrap);
    }
  });

  document.getElementById('arch-song')?.addEventListener('change', e => { ui.searchSongId = e.target.value; ui.archiveSearchVisibleLimit = 50; renderView(); });
  document.getElementById('arch-event')?.addEventListener('change', e => { ui.searchEventId = e.target.value; ui.archiveSearchVisibleLimit = 50; renderView(); });
  document.getElementById('arch-part')?.addEventListener('change', e => { ui.searchPart = e.target.value; ui.archiveSearchVisibleLimit = 50; renderView(); });
  document.getElementById('arch-media')?.addEventListener('change', e => { ui.searchOnlyMedia = e.target.checked; ui.archiveSearchVisibleLimit = 50; renderView(); });
  document.getElementById('arch-cleared')?.addEventListener('change', e => { ui.searchShowCleared = e.target.checked; ui.archiveSearchVisibleLimit = 50; renderView(); });
}

// ----------------------------------------------------------------------------
// 5. 画面レジストリへ登録
// ----------------------------------------------------------------------------
window.ChoirViews.record = {
  title: '✏️ つぶやく・録音する',
  render: renderRecordView,
  bind: bindRecordEvents
};

window.ChoirViews.voices = {
  title: '💭 みんなのつぶやきを見る',
  render: renderVoicesView,
  bind: bindVoicesEvents
};

window.ChoirViews.diary = {
  title: '📖 練習日誌・過去検索',
  render: renderDiaryAndSearchView,
  bind: bindDiaryAndSearchEvents
};
// ============================================================================
// End of js/record_diary.js

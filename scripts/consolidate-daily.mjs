// 毎日03:00(JST) 夜間 Muse 依頼自動起票バッチ（Gemini API廃止・Muse完全一本化版）
// 必要な環境変数: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// 任意環境変数: FORCE_ALL ('true' で直近変化がない現役曲もマイルストーン提案リクエストを起票)
import crypto from 'node:crypto';
import fs from 'node:fs';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const FORCE_ALL = String(process.env.FORCE_ALL || '').toLowerCase() === 'true';

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定です');
  process.exit(1);
}

const LOCK_KEY = 'consolidate_tasks';
const LOCK_TTL_MS = 5 * 60 * 1000;
const RECENT_WINDOW_MS = 26 * 60 * 60 * 1000;
const BATCH_LIMIT = 50;
const MODE = 'cron_muse';

const HEAD = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json'
};

async function rest(method, path, body, prefer) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { ...HEAD, ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const txt = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${path.split('?')[0]} -> ${res.status} ${txt.slice(0, 240)}`);
  }
  return txt ? JSON.parse(txt) : null;
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function getJstDateISO(nowMs = Date.now()) {
  return new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

async function acquireLock() {
  await rest('POST', 'app_locks?on_conflict=lock_key', { lock_key: LOCK_KEY }, 'resolution=ignore-duplicates');
  const cutoff = new Date(Date.now() - LOCK_TTL_MS).toISOString();
  const nowIso = new Date().toISOString();
  const rows = await rest(
    'PATCH',
    `app_locks?lock_key=eq.${LOCK_KEY}&or=(locked_at.is.null,locked_at.lt.${encodeURIComponent(cutoff)})`,
    { locked_at: nowIso, locked_by: MODE },
    'return=representation'
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function releaseLock() {
  try {
    await rest('PATCH', `app_locks?lock_key=eq.${LOCK_KEY}`, { locked_at: null, locked_by: null });
  } catch (e) {
    console.warn('ロック解除警告:', e.message);
  }
}

async function saveBatchStatus(statusObj) {
  try {
    await rest(
      'POST',
      'app_meta?on_conflict=key',
      {
        key: 'nightly_batch_status',
        value: statusObj,
        updated_at: new Date().toISOString()
      },
      'resolution=merge-duplicates'
    );
  } catch (e) {
    console.warn('nightly_batch_status 保存失敗:', e.message);
  }
}

function writeJobSummary(lines) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, lines.join('\n') + '\n', 'utf8');
  } catch (_) {}
}

async function main() {
  const startedAt = new Date().toISOString();
  const locked = await acquireLock();
  if (!locked) {
    console.log('他プロセスがロック保持中のためスキップします');
    return;
  }

  let enqueuedClassify = 0;
  let enqueuedConsolidate = 0;
  let enqueuedMilestones = 0;

  try {
    const dateTag = getJstDateISO();
    const nowIso = new Date().toISOString();

    // 現在待機中・有効リース処理中の muse_requests を確認し重複起票を防止（期限切れ/NULLリースは除外）
    let activeReqs = [];
    try {
      activeReqs = (await rest(
        'GET',
        'muse_requests?select=id,type,status,payload,claim_expires_at&status=in.(pending,processing)'
      )) || [];
    } catch (e) {
      if (String(e?.message || '').includes('claim_expires_at')) {
        activeReqs = (await rest(
          'GET',
          'muse_requests?select=id,type,status,payload&status=in.(pending,processing)'
        )) || [];
      } else {
        throw e;
      }
    }

    const hasActiveType = (type, pred) =>
      activeReqs.some(r => {
        if (r.type !== type) return false;
        if (r.status === 'processing' && ('claim_expires_at' in r)) {
          if (!r.claim_expires_at || r.claim_expires_at < nowIso) return false;
        }
        return !pred || pred(r);
      });

    // 1. 未分類つぶやき（classify_posts）の起票（個人メモ・顧問専用メモは完全除外）
    if (!hasActiveType('classify_posts')) {
      // 顧問の承認待ち候補が残っているつぶやきは再依頼しない（候補の重複防止）
      const pendSugg = (await rest(
        'GET',
        'muse_suggestions?select=post_id&status=eq.pending_review&post_id=not.is.null&limit=1000'
      )) || [];
      const excludeIds = new Set(pendSugg.map(s => s.post_id).filter(Boolean));
      const unclsMemos = (await rest(
        'GET',
        `memos?select=id&muse_classified_at=is.null&scope=not.in.(personal,advisor_only)&order=created_at.asc&limit=${BATCH_LIMIT + excludeIds.size}`
      )) || [];
      const ids = unclsMemos.map(m => m.id).filter(id => id && !excludeIds.has(id)).slice(0, BATCH_LIMIT);
      if (ids.length > 0) {
        const digest = sha256Hex('classify_posts:' + [...ids].sort().join(',')).slice(0, 32);
        const idemKey = `classify_posts:${dateTag}:${digest}`;
        const existing = await rest(
          'GET',
          `muse_requests?select=id&idempotency_key=eq.${encodeURIComponent(idemKey)}&status=in.(pending,processing,done)&limit=1`
        );
        if (!Array.isArray(existing) || existing.length === 0) {
          await rest('POST', 'muse_requests', {
            type: 'classify_posts',
            status: 'pending',
            payload: { source: 'nightly_cron', post_ids: ids },
            idempotency_key: idemKey
          });
          enqueuedClassify = 1;
        }
      }
    }

    // 2. 未課題化の曲つぶやき（consolidate_tasks）の起票
    if (!hasActiveType('consolidate_tasks')) {
      const unprocMemos = (await rest(
        'GET',
        'memos?select=id&is_processed_to_task=eq.false&kind=eq.song&scope=not.in.(personal,advisor_only)&song_id=neq.&order=created_at.asc&limit=80'
      )) || [];
      const postIds = unprocMemos.map(m => m.id).filter(Boolean);
      if (postIds.length > 0) {
        const digest = sha256Hex('consolidate_tasks:' + [...postIds].sort().join(',')).slice(0, 32);
        const idemKey = `consolidate_tasks:nightly:${dateTag}:${digest}`;
        const existing = await rest(
          'GET',
          `muse_requests?select=id&idempotency_key=eq.${encodeURIComponent(idemKey)}&status=in.(pending,processing,done)&limit=1`
        );
        if (!Array.isArray(existing) || existing.length === 0) {
          await rest('POST', 'muse_requests', {
            type: 'consolidate_tasks',
            status: 'pending',
            payload: {
              source: 'nightly_cron',
              post_ids: postIds,
              count: postIds.length
            },
            idempotency_key: idemKey
          });
          enqueuedConsolidate = 1;
        }
      }
    }

    // 3. 直近変化があった現役曲のマイルストーン下書き提案（suggest_milestones）の起票
    const activeSongs = (await rest('GET', 'songs?select=id,title&active=eq.true')) || [];
    if (activeSongs.length > 0) {
      const recentCutoff = new Date(Date.now() - RECENT_WINDOW_MS).toISOString();
      const openTasks = (await rest(
        'GET',
        'tasks?select=id,song_id,title,detail,measure,measure_sort,part,tags,milestone_id,created_at,updated_at&status=eq.open&review_status=eq.approved'
      )) || [];

      const activeMs = (await rest(
        'GET',
        'milestones?select=*&status=eq.active'
      )) || [];

      const dateTag = getJstDateISO();
      const candidateKeys = [];
      const songCandidates = [];

      for (const song of activeSongs) {
        const sTasks = openTasks.filter(t => t.song_id === song.id);
        if (sTasks.length === 0) continue;

        // 未割当の未完了課題がない曲は自動起票しない（既存MSがあるのに毎晩別案が増殖するのを防止）
        const hasUnassigned = sTasks.some(t => !t.milestone_id);
        if (!FORCE_ALL && !hasUnassigned) continue;

        const hasRecentChange = FORCE_ALL || sTasks.some(t =>
          (t.updated_at && t.updated_at >= recentCutoff) ||
          (t.created_at && t.created_at >= recentCutoff)
        );
        if (!hasRecentChange) continue;

        if (hasActiveType('suggest_milestones', r => r.payload?.song_id === song.id)) {
          continue;
        }

        const taskDigest = sha256Hex(sTasks.map(t => `${t.id}:${t.milestone_id || ''}`).sort().join(',')).slice(0, 16);
        const idemKey = `suggest_milestones:${song.id}:${dateTag}:${taskDigest}`;
        candidateKeys.push(idemKey);
        songCandidates.push({ song, sTasks, idemKey });
      }

      const existingKeySet = new Set();
      if (candidateKeys.length > 0) {
        const inList = candidateKeys.map(k => `"${k.replace(/"/g, '')}"`).join(',');
        const existingRows = (await rest('GET', `muse_requests?select=idempotency_key&idempotency_key=in.(${encodeURIComponent(inList)})&status=in.(pending,processing,done)`)) || [];
        for (const r of existingRows) {
          if (r?.idempotency_key) existingKeySet.add(r.idempotency_key);
        }
      }

      for (const { song, sTasks, idemKey } of songCandidates) {
        if (existingKeySet.has(idemKey)) continue;

        await rest('POST', 'muse_requests', {
          type: 'suggest_milestones',
          status: 'pending',
          payload: {
            source: 'nightly_cron',
            song_id: song.id,
            song_title: song.title || song.id,
            task_count: sTasks.length,
            target_max_milestones: 3,
            prefer_merge_existing: true,
            support_sub_milestones: true,
            existing_milestones: activeMs
              .filter(m => m.song_id === song.id)
              .map(m => ({ id: m.id, parent_id: m.parent_id || null, title: m.title, due_date: m.due_date || null })),
            tasks: sTasks.map(t => ({
              id: t.id,
              title: t.title,
              detail: t.detail || '',
              measure: t.measure || '',
              measure_sort: t.measure_sort ?? 9999,
              part: t.part || '',
              tags: Array.isArray(t.tags) ? t.tags : [],
              milestone_id: t.milestone_id || null
            }))
          },
          idempotency_key: idemKey
        });
        enqueuedMilestones++;
      }
    }

    const totalEnqueued = enqueuedClassify + enqueuedConsolidate + enqueuedMilestones;
    const statusPayload = {
      status: 'ok',
      mode: 'muse_queue',
      ran_at: new Date().toISOString(),
      enqueuedClassify,
      enqueuedConsolidate,
      enqueuedMilestones,
      message: totalEnqueued > 0
        ? `Muse依頼を${totalEnqueued}件起票しました`
        : '新規の未整理データはありません'
    };
    await saveBatchStatus(statusPayload);

    console.log('Nightly Muse enqueue completed:', JSON.stringify(statusPayload));
    writeJobSummary([
      '### 🌙 ChoirLog Nightly Muse Queue Summary',
      `- 実行時刻: \`${statusPayload.ran_at}\``,
      `- つぶやき分類依頼 (classify_posts): **${enqueuedClassify}件**`,
      `- 課題整理依頼 (consolidate_tasks): **${enqueuedConsolidate}件**`,
      `- マイルストーン提案依頼 (suggest_milestones): **${enqueuedMilestones}曲**`
    ]);
  } catch (err) {
    console.error('Nightly Muse batch error:', err);
    await saveBatchStatus({
      status: 'error',
      mode: 'muse_queue',
      ran_at: new Date().toISOString(),
      enqueuedClassify,
      enqueuedConsolidate,
      enqueuedMilestones,
      message: String(err?.message || err).slice(0, 160)
    });
    process.exitCode = 1;
  } finally {
    await releaseLock();
  }
}

main();

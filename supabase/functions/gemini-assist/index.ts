import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const GEMINI_CONFIG = {
  primaryModel: Deno.env.get("GEMINI_MODEL_PRIMARY") || "gemini-flash-latest",
  fallbackModel: Deno.env.get("GEMINI_MODEL_FALLBACK") || "gemini-flash-lite-latest",
  maxFallbackRetries: 1,
  requestTimeoutMs: 12000,
  ocrTimeoutMs: 28000,
};

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatGeminiUserError(status: number, rawMessage = ""): string {
  if (rawMessage) console.error("[gemini-assist] upstream error:", status, rawMessage);
  if (status === 429) {
    return "AIの利用が集中しています。少し時間を置いてからお試しください（手動での入力・保存はそのまま行えます）。";
  }
  if (status === 401 || status === 403) {
    return "AIの認証設定に問題があります。顧問の先生にGemini APIキー設定をご確認ください（手動での入力・保存はそのまま行えます）。";
  }
  if (status === 400) {
    return "入力内容をAIで処理できませんでした。内容を見直すか、そのまま手動で入力・保存してください。";
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return "AIサービスが一時的に混雑・停止しています。そのまま手動で入力・保存できます。";
  }
  return "AI機能を一時的に利用できませんでした。そのまま手動で入力・保存できます。";
}

function shouldTryFallback(status: number): boolean {
  // 認証・権限・不正リクエスト(400/401/403)では無駄にリトライしない
  return status !== 400 && status !== 401 && status !== 403;
}

const VALID_CATEGORIES = [
  "breath",
  "core",
  "stretch",
  "voice",
  "solfege",
  "harmony",
  "diction",
  "other",
];

function jsonResp(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function isBlockedMetadataHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
    const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (
      !h ||
      h === "localhost" ||
      h === "metadata.google.internal" ||
      h === "metadata" ||
      h.endsWith(".localhost") ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      h.endsWith(".home.arpa")
    ) {
      return true;
    }
    // Single-integer / hex IPv4 bypass attempts (e.g. http://2130706433 or http://0x7f000001)
    if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true;
    // IPv6 loopback, unspecified, link-local, unique-local, and IPv4-mapped IPv6
    if (
      h === "::" ||
      h === "::1" ||
      h.startsWith("fe80:") ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("::ffff:")
    ) {
      return true;
    }
    // Private / loopback / link-local / CGNAT / multicast IPv4 ranges
    if (
      /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|(22[4-9]|23\d|24\d|25[0-5])\.)/.test(h)
    ) {
      return true;
    }
    return false;
  } catch (_) {
    return true;
  }
}

async function fetchUrlMetadata(rawUrl: string): Promise<string> {
  const u = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(u) || isBlockedMetadataHost(u)) return "";

  // 1. YouTube oEmbed (fast, public, no API key required)
  if (/youtu\.be\/|youtube\.com\//i.test(u)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(u)}&format=json`,
        { signal: ctrl.signal },
      );
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        return `YouTubeタイトル: ${data.title || ""}\nチャンネル名: ${data.author_name || ""}`;
      }
    } catch (_) {
      // ignore network/oembed errors
    }
  }

  // 2. Generic Web page title / meta description (skip Drive binary previews)
  if (!/drive\.google\.com/i.test(u)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(u, {
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ChoirLogBot/1.0)" },
      });
      clearTimeout(timer);
      if (res.url && isBlockedMetadataHost(res.url)) return "";
      if (res.ok && (res.headers.get("content-type") || "").includes("text/html")) {
        const html = (await res.text()).slice(0, 35000);
        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const descMatch =
          html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
        const parts: string[] = [];
        if (titleMatch?.[1]) parts.push(`Webページタイトル: ${titleMatch[1].replace(/\s+/g, " ").trim()}`);
        if (descMatch?.[1]) parts.push(`ページ概要: ${descMatch[1].replace(/\s+/g, " ").trim()}`);
        return parts.join("\n");
      }
    } catch (_) {
      // ignore
    }
  }
  return "";
}

async function callGeminiModel(apiKey: string, model: string, prompt: string) {
  try {
    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json",
          },
        }),
      },
      GEMINI_CONFIG.requestTimeoutMs,
    );
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    console.error("[gemini-assist] network/timeout error:", model, err);
    return { ok: false, status: 504, data: {} };
  }
}

async function callGeminiWithFallback(apiKey: string, prompt: string) {
  let res = await callGeminiModel(apiKey, GEMINI_CONFIG.primaryModel, prompt);
  if (!res.ok && GEMINI_CONFIG.maxFallbackRetries >= 1 && GEMINI_CONFIG.fallbackModel &&
      GEMINI_CONFIG.fallbackModel !== GEMINI_CONFIG.primaryModel && shouldTryFallback(res.status)) {
    res = await callGeminiModel(apiKey, GEMINI_CONFIG.fallbackModel, prompt);
  }
  return res;
}

/** 未件のつぶやきを曲ごとにまとめてAIに渡し、目標文(goal_text)と課題グループ(milestone_group)を保存する（バッチ） */
// deno-lint-ignore no-explicit-any
async function classifyGoalsBatch(admin: any, apiKey: string) {
  const MAX_ROWS = 90, CHUNK = 30, MAX_CALLS = 3;
  const { data: rows } = await admin
    .from("memos")
    .select("id, song_id, raw_text, summary, section")
    .is("analyzed_at", null)
    .eq("kind", "song")
    .neq("scope", "personal")
    .neq("scope", "advisor_only")
    .neq("song_id", "")
    .order("created_at", { ascending: true })
    .limit(MAX_ROWS);
  const list: Record<string, string>[] = rows || [];
  if (!list.length) return { processed: 0, calls: 0 };

  const bySong = new Map<string, Record<string, string>[]>();
  for (const r of list) {
    if (!bySong.has(r.song_id)) bySong.set(r.song_id, []);
    bySong.get(r.song_id)!.push(r);
  }
  const nowIso = new Date().toISOString();
  let calls = 0, processed = 0;

  for (const [songId, memos] of bySong) {
    // 中身のない録音のみの投稿は解析済みにする
    const blank = memos.filter((m) => !String(m.summary || m.raw_text || "").trim() || /^🎙️/.test(String(m.raw_text || "")));
    if (blank.length) {
      await admin.from("memos").update({ analyzed_at: nowIso }).in("id", blank.map((m) => m.id));
      processed += blank.length;
    }
    const targets = memos.filter((m) => !blank.includes(m)).slice(0, CHUNK);
    if (!targets.length) continue;
    if (calls >= MAX_CALLS) break;

    const { data: gRows } = await admin
      .from("memos").select("milestone_group").eq("song_id", songId).neq("milestone_group", "").limit(500);
    const existing = [...new Set((gRows || []).map((g: { milestone_group: string }) => String(g.milestone_group)))].slice(0, 30);

    const lines = targets.map((m, i) => `${i}: ${m.section && m.section !== "全体" ? `[${m.section}] ` : ""}${String(m.summary || m.raw_text).slice(0, 300)}`).join("\n");
    const prompt = `あなたは合唱部の練習メモ整理アシスタントです。以下の無番号付きメモ（1曲分）を、それぞれ「今後の目標」の文に言い換え、課題グループに分類して、JSON配列のみを返してください。
【ルール】
- goal_text: 短い一文。例「〜に気を付ける」「〜を意識する」。意味を変えず、元の文に無い情報は足さない。
- group: 課題グループ名（10文字程度）。既存グループ（${existing.join("、") || "なし"}）に近い内容は必ず既存名をそのまま使い、無い場合のみ新しい名前を付ける。課題にならない連絡事項は空文字。グループは細分化しすぎず、同じ課題はまとめる。
- 出力形式: [{"i":0,"goal_text":"...","group":"..."}, ...]（i はメモの番号）
【メモ】
${lines}`;

    const res = await callGeminiWithFallback(apiKey, prompt);
    calls++;
    if (!res.ok) continue; // 失敗時は未解析のまま次回再試行

    const txt = String(res.data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]").replace(/```(?:json)?/gi, "").trim();
    let arr: unknown = [];
    try { arr = JSON.parse(txt); } catch (_) {
      const mm = txt.match(/\[[\s\S]*\]/);
      if (mm) { try { arr = JSON.parse(mm[0]); } catch (_) { arr = []; } }
    }
    if (!Array.isArray(arr) || !arr.length) continue;

    const known = new Map(existing.map((g) => [g.toLowerCase(), g]));
    for (const it of arr as Record<string, unknown>[]) {
      const m = targets[Number(it?.i)];
      if (!m) continue;
      let g = String(it?.group || "").trim().slice(0, 30);
      const hit = known.get(g.toLowerCase());
      if (hit) g = hit; else if (g) known.set(g.toLowerCase(), g);
      const { error } = await admin.from("memos").update({
        goal_text: String(it?.goal_text || "").trim().slice(0, 200),
        milestone_group: g,
        analyzed_at: nowIso,
      }).eq("id", m.id);
      if (!error) processed++;
    }
  }
  return { processed, calls };
}

const TASK_TAGS = ["発声", "音程", "リズム", "言葉", "表現", "その他"];
const LOCK_KEY = "consolidate_tasks";
const LOCK_TTL_MS = 3 * 60 * 1000;

/** Uint8Array を安全に Base64 文字列へ変換（チャンク処理でスタック溢れ防止） */
function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Structured Outputs で Gemini を呼ぶ（マルチモーダル parts 対応・フォールバック最大1回） */
async function callGeminiStructuredParts(
  apiKey: string,
  parts: Record<string, unknown>[],
  schema: unknown,
  temperature: number,
  system?: string,
  timeoutMs = GEMINI_CONFIG.requestTimeoutMs,
) {
  const models = [GEMINI_CONFIG.primaryModel];
  if (GEMINI_CONFIG.maxFallbackRetries >= 1 && GEMINI_CONFIG.fallbackModel && GEMINI_CONFIG.fallbackModel !== GEMINI_CONFIG.primaryModel) {
    models.push(GEMINI_CONFIG.fallbackModel);
  }
  let lastErr = formatGeminiUserError(0);
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const res = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents: [{ role: "user", parts }],
            generationConfig: { temperature, responseMimeType: "application/json", responseSchema: schema },
          }),
        },
        timeoutMs,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        lastErr = formatGeminiUserError(res.status, String(data?.error?.message || ""));
        if (!shouldTryFallback(res.status)) break;
        continue;
      }
      try {
        return { ok: true, json: JSON.parse(String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "")) };
      } catch (_) {
        lastErr = "AIの応答形式を読み取れませんでした。時間を置いてお試しください。";
      }
    } catch (err) {
      console.error("[gemini-assist] structured network/timeout error:", model, err);
      lastErr = formatGeminiUserError(504);
    }
  }
  return { ok: false, json: null, error: lastErr };
}

/** Structured Outputs で Gemini を呼ぶ（テキスト専用ラッパー） */
async function callGeminiStructured(apiKey: string, prompt: string, schema: unknown, temperature: number, system?: string) {
  return callGeminiStructuredParts(apiKey, [{ text: prompt }], schema, temperature, system);
}

const CONSOLIDATE_SYSTEM = `あなたは合唱部の練習つぶやきを「練習課題」に整理するアシスタントです。
【基本方針】
- 雑談・感想・事務連絡・具体性のない発言は課題にしない。
- 1つのつぶやきに複数の小節や異なる観点がある場合は分解する。
- 複数つぶやき間で同じ小節帯・同じ技術課題は1課題に統合し、source_post_ids に該当する全IDを入れる。
- 既存の未完了課題と実質同じ内容なら必ず action="merge" とし、existing_task_id にそのIDを指定、detail には追記すべき新しい要点のみを書く（重複文は書かない）。新規のみ action="create"、existing_task_id=null。
【形式制約】
- measure: 単一 "45" または範囲 "12-16"。指定がなければ null。拍数・回数・テンポ・ページ数を小節番号と誤認しない。推測で小節番号を作らない。
- measure_sort: 開始小節の整数（指定なしは 9999）。
- tags: 「発声」「音程」「リズム」「言葉」「表現」「その他」から1〜2個。
- title: 25〜30字以内の簡潔な課題要約（1行）。
- detail: 80字以内の具体的な練習ポイント・補足。`;

const CONSOLIDATE_SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["create", "merge"] },
          existing_task_id: { type: "string", nullable: true },
          title: { type: "string" },
          detail: { type: "string" },
          measure: { type: "string", nullable: true },
          measure_sort: { type: "integer" },
          tags: { type: "array", items: { type: "string", enum: TASK_TAGS } },
          source_post_ids: { type: "array", items: { type: "string" } },
        },
        required: ["action", "existing_task_id", "title", "detail", "measure", "measure_sort", "tags", "source_post_ids"],
      },
    },
  },
  required: ["tasks"],
};

/** 未整理つぶやきを課題化（ロック制御つき）。mode: manual | cron */
// deno-lint-ignore no-explicit-any
async function consolidateTasks(admin: any, apiKey: string, mode: "manual" | "cron", maxCalls = 8) {
  const nowIso = new Date().toISOString();
  await admin.from("app_locks").upsert({ lock_key: LOCK_KEY }, { onConflict: "lock_key", ignoreDuplicates: true });
  const cutoff = new Date(Date.now() - LOCK_TTL_MS).toISOString();
  const { data: got, error: lockErr } = await admin.from("app_locks")
    .update({ locked_at: nowIso, locked_by: mode })
    .eq("lock_key", LOCK_KEY)
    .or(`locked_at.is.null,locked_at.lt.${cutoff}`)
    .select();
  if (lockErr) return { error: `ロック取得エラー: ${lockErr.message}` };
  if (!got?.length) return { skipped: true, message: "現在整理処理を実行中です" };

  const result = { created: 0, merged: 0, processed: 0, remaining: 0, failed: 0 } as Record<string, number>;
  try {
    const { data: pend, error: pErr } = await admin.from("memos")
      .select("id, song_id, section, raw_text, summary, created_at")
      .eq("is_processed_to_task", false).eq("kind", "song").neq("scope", "personal").neq("scope", "advisor_only").neq("song_id", "")
      .order("created_at", { ascending: true }).limit(300);
    if (pErr) return { error: pErr.message };
    const { data: songRows } = await admin.from("songs").select("id, title");
    const songTitle = new Map<string, string>((songRows || []).map((s: { id: string; title: string }) => [s.id, s.title]));
    const all: Record<string, string>[] = (pend || []).filter((m: { song_id: string }) => songTitle.has(m.song_id));
    if (!all.length) return { ...result, message: "未整理のつぶやきはありません" }; // finallyでロック解放

    // 中身のない投稿（録音のみ等）はAIに渡さず処理済みにする
    const text = (m: Record<string, string>) => String(m.summary || m.raw_text || "").trim();
    const blank = all.filter((m) => !text(m) || /^🎙️/.test(String(m.raw_text || "")));
    if (blank.length) {
      await admin.from("memos").update({ is_processed_to_task: true, processed_at: new Date().toISOString() }).in("id", blank.map((m) => m.id));
    }
    const targets = all.filter((m) => !blank.includes(m));
    if (!targets.length) return { ...result, message: "AIに渡す未整理つぶやきはありません" };

    const bySong = new Map<string, Record<string, string>[]>();
    targets.forEach((m) => { if (!bySong.has(m.song_id)) bySong.set(m.song_id, []); bySong.get(m.song_id)!.push(m); });

    let calls = 0;
    const CHUNK = 40;
    for (const [songId, list] of bySong) {
      for (let off = 0; off < list.length; off += CHUNK) {
        if (calls >= maxCalls) { result.remaining += list.length - off; break; }
        const chunk = list.slice(off, off + CHUNK);
        const { data: openRows } = await admin.from("tasks")
          .select("id, title, detail, measure, tags, source_post_ids, review_status").eq("song_id", songId).eq("status", "open");
        const open: Record<string, unknown>[] = openRows || [];
        const prompt = `曲: ${songTitle.get(songId)}\n\n【既存の未完了課題】\n${JSON.stringify(open.map((t) => ({ id: t.id, title: t.title, detail: String(t.detail || "").slice(0, 100), measure: t.measure })))}\n\n【未整理のつぶやき】\n${JSON.stringify(chunk.map((m) => ({ id: m.id, section: m.section || null, text: text(m).slice(0, 350) })))}`;
        calls++;
        const g = await callGeminiStructured(apiKey, prompt, CONSOLIDATE_SCHEMA, 0.2, CONSOLIDATE_SYSTEM);
        if (!g.ok || !Array.isArray(g.json?.tasks)) { result.failed += chunk.length; continue; } // 未処理のまま残す

        const chunkIds = new Set(chunk.map((m) => m.id));
        const openById = new Map(open.map((t) => [String(t.id), t]));
        let saveOk = true;
        const stamp = new Date().toISOString();
        for (const it of g.json.tasks as Record<string, unknown>[]) {
          const src = [...new Set((Array.isArray(it.source_post_ids) ? it.source_post_ids.map(String) : []).filter((id: string) => chunkIds.has(id)))];
          const title = String(it.title || "").trim().slice(0, 60);
          if (!title || !src.length) continue;
          const detail = String(it.detail || "").trim().slice(0, 200);
          const mm = String(it.measure ?? "").trim().match(/^(\d{1,4})(?:\s*[-〜~]\s*(\d{1,4}))?$/);
          const measure = mm ? (mm[2] ? `${mm[1]}-${mm[2]}` : mm[1]) : null;
          const start = mm ? parseInt(mm[1], 10) : 9999;
          const rawSort = Number(it.measure_sort);
          const measureSort = measure && Number.isInteger(rawSort) && rawSort > 0 ? rawSort : (measure && start > 0 ? start : 9999);
          const tags = [...new Set((Array.isArray(it.tags) ? it.tags.map(String) : []).filter((t: string) => TASK_TAGS.includes(t)))].slice(0, 2);
          if (!tags.length) tags.push("その他");

          const ex = it.action === "merge" && it.existing_task_id ? openById.get(String(it.existing_task_id)) : null;
          if (ex && ex.review_status === "pending_review") {
            const exDetail = String(ex.detail || "");
            const nextDetail = detail && !exDetail.includes(detail) ? (exDetail ? `${exDetail}\n${detail}` : detail) : exDetail;
            const nextSrc = [...new Set([...(ex.source_post_ids as string[] || []), ...src])];
            const { error } = await admin.from("tasks").update({ detail: nextDetail, source_post_ids: nextSrc, updated_at: stamp }).eq("id", ex.id);
            if (error) saveOk = false; else { result.merged++; ex.detail = nextDetail; ex.source_post_ids = nextSrc; }
          } else {
            const mergedDetail = ex
              ? (`【既存課題「${String(ex.title || "").slice(0, 30)}」への追記案】\n${detail}`).slice(0, 240)
              : detail;
            const { error } = await admin.from("tasks").insert({
              song_id: songId, title, detail: mergedDetail, measure, measure_sort: measureSort, tags,
              source_post_ids: src, status: "open", created_by_mode: mode, review_status: "pending_review",
            });
            if (error) saveOk = false; else result.created++;
          }
        }
        if (!saveOk) { result.failed += chunk.length; continue; }
        const { error: uErr } = await admin.from("memos")
          .update({ is_processed_to_task: true, processed_at: new Date().toISOString() }).in("id", [...chunkIds]);
        if (uErr) result.failed += chunk.length; else result.processed += chunk.length;
      }
    }
    return result;
  } catch (e) {
    return { ...result, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await admin.from("app_locks").update({ locked_at: null, locked_by: null }).eq("lock_key", LOCK_KEY);
  }
}

const PROCESS_MEMO_BG_SCHEMA = {
  type: "object",
  properties: {
    memos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          measure: { type: "integer", nullable: true },
          content: { type: "string" },
          part: { type: "string", nullable: true },
          tags: { type: "array", items: { type: "string", enum: TASK_TAGS } },
          goal_text: { type: "string" },
          milestone_group: { type: "string" },
        },
        required: ["measure", "content", "part", "tags", "goal_text", "milestone_group"],
      },
    },
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["create", "merge"] },
          existing_task_id: { type: "string", nullable: true },
          title: { type: "string" },
          detail: { type: "string" },
          measure: { type: "string", nullable: true },
          measure_sort: { type: "integer" },
          tags: { type: "array", items: { type: "string", enum: TASK_TAGS } },
          milestone_action: { type: "string", enum: ["assign", "create", "none"] },
          existing_milestone_id: { type: "string", nullable: true },
          new_milestone_title: { type: "string", nullable: true },
          new_milestone_description: { type: "string", nullable: true },
        },
        required: [
          "action",
          "existing_task_id",
          "title",
          "detail",
          "measure",
          "measure_sort",
          "tags",
          "milestone_action",
          "existing_milestone_id",
          "new_milestone_title",
          "new_milestone_description",
        ],
      },
    },
  },
  required: ["memos", "tasks"],
};

/** 投稿直後の裏処理：1回のAI呼び出しで つぶやき分類・分割 → 課題化 → マイルストーン反映 まで実行 */
// deno-lint-ignore no-explicit-any
async function processMemoBackground(
  admin: any,
  apiKey: string,
  userId: string,
  memoIds: string[],
  partList: string[],
  explicitPartIds: Set<string>,
) {
  const cleanIds = [...new Set(memoIds.map(String).filter(Boolean))].slice(0, 10);
  if (!cleanIds.length) return { processed: 0, split_added: 0, tasks_created: 0, tasks_merged: 0, milestones_created: 0 };

  const { data: rows, error: mErr } = await admin
    .from("memos")
    .select("*")
    .in("id", cleanIds)
    .eq("author_id", userId);
  if (mErr) return { error: mErr.message };

  const targetRows: Record<string, unknown>[] = (rows || []).filter((r: Record<string, unknown>) =>
    r.kind === "song" && String(r.raw_text || "").trim().length >= 3 && !/^🎙️/.test(String(r.raw_text || "").trim())
  );
  if (!targetRows.length) return { processed: 0, split_added: 0, tasks_created: 0, tasks_merged: 0, milestones_created: 0 };

  const songIds = [...new Set(targetRows.map((r) => String(r.song_id || "")).filter(Boolean))];
  const { data: songRows } = songIds.length
    ? await admin.from("songs").select("id, title").in("id", songIds)
    : { data: [] };
  const songTitleMap = new Map<string, string>((songRows || []).map((s: { id: string; title: string }) => [s.id, s.title]));

  let processed = 0;
  let splitAdded = 0;
  let tasksCreated = 0;
  let tasksMerged = 0;
  let milestonesCreated = 0;

  for (const row of targetRows) {
    const memoId = String(row.id);
    const songId = String(row.song_id || "");
    const songTitle = songTitleMap.get(songId) || "";
    const isPersonal = row.scope === "personal";
    const rawText = String(row.raw_text || row.summary || "").trim().slice(0, 3000);
    if (!rawText) continue;

    // 既存グループ・既存未完了課題・既存アクティブマイルストーンを取得
    let existingGroups: string[] = [];
    let openTasks: Record<string, unknown>[] = [];
    let activeMilestones: Record<string, unknown>[] = [];

    if (songId && !isPersonal) {
      const [gRes, tRes, msRes] = await Promise.all([
        admin.from("memos").select("milestone_group").eq("song_id", songId).neq("milestone_group", "").limit(200),
        admin.from("tasks").select("id, title, detail, measure, tags, source_post_ids, milestone_id").eq("song_id", songId).eq("status", "open").limit(80),
        admin.from("milestones").select("id, title, description, due_date").eq("song_id", songId).eq("status", "active").limit(40),
      ]);
      existingGroups = [...new Set((gRes.data || []).map((g: { milestone_group: string }) => String(g.milestone_group || "").trim()).filter(Boolean))].slice(0, 30);
      openTasks = tRes.data || [];
      activeMilestones = msRes.data || [];
    }

    const systemPrompt = `あなたは高校合唱部の練習つぶやきを裏で整理し、「つぶやき分類・分割」「練習課題化」「マイルストーン紐付け」を1回で行うアシスタントです。
【1. memos（つぶやき分類・分割）】
- 複数の小節や異なる観点・パートが含まれる場合はそれぞれ独立した要素に分割する（1内容なら1要素）。最大10件。
- measure: 小節番号（例：「10小節」「10m」「10〜12小節」）があれば開始小節の整数。拍数・回数・テンポ・ページ数を誤認しない。無ければ null。
- content: 元のニュアンスや語尾を変えず残す（重複する小節表記のみ整理してよい）。
- part: 本文中でパート（${partList.join("、")}）が明示されている場合のみ、リストの表記そのままで設定。明示が無ければ必ず null。投稿者のパートを推測しない。
- tags: 「発声」「音程」「リズム」「言葉」「表現」「その他」から1〜2個。
- goal_text: 短い「今後の目標」の一文（例：「〜を意識する」）。雑談・連絡は空文字。
- milestone_group: 10文字程度の課題グループ名。既存グループ（${existingGroups.join("、") || "なし"}）に近い内容は既存名をそのまま使う。課題でなければ空文字。

【2. tasks（練習課題化 ＋ マイルストーン反映）】
${isPersonal || !songId
  ? "- この投稿は個人メモまたは曲未設定のため、tasks は必ず空配列 [] にする。"
  : `- 雑談・感想・事務連絡・具体性のない発言は課題にせず空配列 []。
- 既存の未完了課題と実質同じ内容なら必ず action="merge" とし、existing_task_id にそのIDを指定、detail には追記すべき新しい要点のみ書く。新規のみ action="create"、existing_task_id=null。
- measure: 単一 "45" または範囲 "12-16"、無ければ null。measure_sort: 開始小節の整数（指定なしは 9999）。
- title: 25〜30字以内の簡潔な課題要約。detail: 80字以内の具体的な練習ポイント。
- マイルストーン（必ず以下のいずれかを選ぶ）:
  - 既存のアクティブマイルストーンの中に趣旨・小節帯・分野が合うものがあれば milestone_action="assign"、existing_milestone_id にそのIDを指定。
  - 合う既存マイルストーンが無ければ milestone_action="create" とし、new_milestone_title（20〜25字以内、例：「1〜32小節の音程・リズム固め」「ブレスと発声の統一」）と new_milestone_description（60字以内の1文）を設定。
  - 既存の未完了課題に merge する場合で、既に適切なマイルストーンに紐づいているときは milestone_action="none" としてよい。
  - 複数課題が同じマイルストーンに属する場合は同じ existing_milestone_id または同じ new_milestone_title を使う。`}`;

    const userPrompt = `曲: ${songTitle || "（未設定）"}
入力時の小節欄: ${String(row.section || "全体")}
つぶやき本文:
${rawText}
${!isPersonal && songId ? `
【既存の未完了課題】
${JSON.stringify(openTasks.map((t) => ({ id: t.id, title: t.title, detail: String(t.detail || "").slice(0, 80), measure: t.measure, milestone_id: t.milestone_id || null })))}

【既存のアクティブマイルストーン】
${JSON.stringify(activeMilestones.map((m) => ({ id: m.id, title: m.title, description: String(m.description || "").slice(0, 80) })))}` : ""}`;

    const g = await callGeminiStructured(apiKey, userPrompt, PROCESS_MEMO_BG_SCHEMA, 0.2, systemPrompt);
    if (!g.ok || !g.json) continue; // 失敗時は未処理のまま残し夜間バッチ等に委ねる

    const stamp = new Date().toISOString();
    const knownGroupMap = new Map(existingGroups.map((gn) => [gn.toLowerCase(), gn]));
    const rawItems = Array.isArray(g.json.memos) ? g.json.memos as Record<string, unknown>[] : [];
    const items = rawItems.map((it) => {
      const mNum = Number(it?.measure);
      const tg = [...new Set((Array.isArray(it?.tags) ? it.tags.map(String) : []).filter((t: string) => TASK_TAGS.includes(t)))].slice(0, 2);
      if (!tg.length) tg.push("その他");
      let grp = String(it?.milestone_group || "").trim().slice(0, 30);
      const hit = knownGroupMap.get(grp.toLowerCase());
      if (hit) grp = hit; else if (grp) knownGroupMap.set(grp.toLowerCase(), grp);
      const partStr = String(it?.part || "").trim();
      return {
        measure: Number.isFinite(mNum) && mNum >= 1 ? Math.floor(mNum) : null,
        content: String(it?.content || "").trim(),
        part: partList.includes(partStr) ? partStr : "",
        tags: tg,
        goal_text: String(it?.goal_text || "").trim().slice(0, 200),
        milestone_group: grp,
      };
    }).filter((it) => it.content).slice(0, 10);

    const explicitPart = explicitPartIds.has(memoId);
    const buildPartPatch = (part: string) => {
      if (isPersonal) return {};
      if (part) return { scope: "part", target_part: part };
      if (row.scope === "part" && explicitPart) return {};
      return { scope: "all", target_part: "全体" };
    };

    const producedMemoIds: string[] = [memoId];

    // 1. memos 更新（1件ならそのままタグ/目標/グループ反映、複数なら分割保存）
    if (items.length <= 1) {
      const it = items[0];
      const patch: Record<string, unknown> = {
        analyzed_at: stamp,
        is_processed_to_task: true,
        processed_at: stamp,
      };
      if (it) {
        patch.tags = it.tags;
        patch.goal_text = it.goal_text;
        patch.milestone_group = it.milestone_group;
        Object.assign(patch, buildPartPatch(it.part));
        if ((!row.section || row.section === "全体") && it.measure) {
          patch.section = `${it.measure}小節〜`;
          patch.measure_num = it.measure;
        }
      }
      await admin.from("memos").update(patch).eq("id", memoId);
      processed++;
    } else {
      const first = items[0];
      await admin.from("memos").update({
        raw_text: first.content,
        summary: first.content,
        section: first.measure ? `${first.measure}小節〜` : (row.section || "全体"),
        measure_num: first.measure || (row.measure_num || 9999),
        ...buildPartPatch(first.part),
        tags: first.tags,
        goal_text: first.goal_text,
        milestone_group: first.milestone_group,
        analyzed_at: stamp,
        is_processed_to_task: true,
        processed_at: stamp,
      }).eq("id", memoId);
      processed++;

      const extraRows = items.slice(1).map((it, idx) => {
        const newId = `memo_${Date.now()}_${idx}_${crypto.randomUUID().slice(0, 6)}`;
        producedMemoIds.push(newId);
        return {
          id: newId,
          practice_date: row.practice_date,
          kind: "song",
          song_id: songId,
          section: it.measure ? `${it.measure}小節〜` : "全体",
          measure_num: it.measure || 9999,
          scope: row.scope,
          target_part: row.target_part,
          ...buildPartPatch(it.part),
          author_id: row.author_id,
          author_name: row.author_name,
          author_role: row.author_role,
          raw_text: it.content,
          summary: it.content,
          tags: it.tags,
          goal_text: it.goal_text,
          milestone_group: it.milestone_group,
          analyzed_at: stamp,
          is_processed_to_task: true,
          processed_at: stamp,
          status: row.status || "active",
          adopted_to_plan: false,
          pinned: false,
          audio_url: "",
          audio_name: "",
          time_label: row.time_label,
        };
      });
      if (extraRows.length) {
        const { error: insErr } = await admin.from("memos").insert(extraRows);
        if (!insErr) splitAdded += extraRows.length;
      }
    }

    // 2. tasks 作成・統合 & milestones 自動反映（個人メモ・曲未設定は除外）
    if (isPersonal || !songId) continue;

    const openById = new Map(openTasks.map((t) => [String(t.id), t]));
    const msById = new Map(activeMilestones.map((m) => [String(m.id), m]));
    const msByTitleLower = new Map(activeMilestones.map((m) => [String(m.title || "").trim().toLowerCase(), String(m.id)]));

    const resolveMilestoneId = async (it: Record<string, unknown>): Promise<string | null> => {
      const mAct = String(it.milestone_action || "none");
      if (mAct === "assign" && it.existing_milestone_id) {
        const eid = String(it.existing_milestone_id);
        if (msById.has(eid)) return eid;
      }
      if (mAct === "create") {
        const mTitle = String(it.new_milestone_title || "").trim().slice(0, 60);
        if (!mTitle) return null;
        const existId = msByTitleLower.get(mTitle.toLowerCase());
        if (existId) return existId;
        const mDesc = String(it.new_milestone_description || "").trim().slice(0, 160) || null;
        const { data: createdMs, error: msErr } = await admin
          .from("milestones")
          .insert({
            song_id: songId,
            title: mTitle,
            description: mDesc,
            due_date: null,
            status: "active",
          })
          .select("id, title, description")
          .single();
        if (!msErr && createdMs?.id) {
          const cid = String(createdMs.id);
          msById.set(cid, createdMs);
          msByTitleLower.set(mTitle.toLowerCase(), cid);
          milestonesCreated++;
          return cid;
        }
      }
      return null;
    };

    const aiTasks = Array.isArray(g.json.tasks) ? g.json.tasks as Record<string, unknown>[] : [];
    for (const it of aiTasks) {
      const title = String(it.title || "").trim().slice(0, 60);
      if (!title) continue;
      const detail = String(it.detail || "").trim().slice(0, 200);
      const mm = String(it.measure ?? "").trim().match(/^(\d{1,4})(?:\s*[-〜~]\s*(\d{1,4}))?$/);
      const measure = mm ? (mm[2] ? `${mm[1]}-${mm[2]}` : mm[1]) : null;
      const start = mm ? parseInt(mm[1], 10) : 9999;
      const rawSort = Number(it.measure_sort);
      const measureSort = measure && Number.isInteger(rawSort) && rawSort > 0 ? rawSort : (measure && start > 0 ? start : 9999);
      const tags = [...new Set((Array.isArray(it.tags) ? it.tags.map(String) : []).filter((t: string) => TASK_TAGS.includes(t)))].slice(0, 2);
      if (!tags.length) tags.push("その他");

      const ex = it.action === "merge" && it.existing_task_id ? openById.get(String(it.existing_task_id)) : null;
      if (ex) {
        const exDetail = String(ex.detail || "");
        const nextDetail = detail && !exDetail.includes(detail) ? (exDetail ? `${exDetail}\n${detail}` : detail) : exDetail;
        const nextSrc = [...new Set([...(Array.isArray(ex.source_post_ids) ? ex.source_post_ids as string[] : []), ...producedMemoIds])];
        const updateObj: Record<string, unknown> = { detail: nextDetail, source_post_ids: nextSrc, updated_at: stamp };
        if (!ex.milestone_id) {
          const msId = await resolveMilestoneId(it);
          if (msId) {
            updateObj.milestone_id = msId;
            ex.milestone_id = msId;
          }
        }
        const { error } = await admin.from("tasks").update(updateObj).eq("id", ex.id);
        if (!error) {
          tasksMerged++;
          ex.detail = nextDetail;
          ex.source_post_ids = nextSrc;
        }
      } else {
        const msId = await resolveMilestoneId(it);
        const { error } = await admin.from("tasks").insert({
          song_id: songId,
          milestone_id: msId,
          title,
          detail,
          measure,
          measure_sort: measureSort,
          tags,
          source_post_ids: producedMemoIds,
          status: "open",
          created_by_mode: "cron",
        });
        if (!error) tasksCreated++;
      }
    }
  }

  return {
    processed,
    split_added: splitAdded,
    tasks_created: tasksCreated,
    tasks_merged: tasksMerged,
    milestones_created: milestonesCreated,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "POSTリクエストのみ対応しています" }, 405);
  }

  try {
    // 定期実行（pg_cron）用：合言葉ヘッダーがある場合はこちらで処理して終了
    const cronHeader = req.headers.get("x-cron-secret") || "";
    if (cronHeader) {
      const adminC = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
      const { data: cs } = await adminC.from("app_secrets").select("value").eq("key", "cron_secret").maybeSingle();
      if (!cs?.value || String(cs.value) !== cronHeader) return jsonResp({ ok: false, error: "unauthorized" }, 401);
      const { data: ks } = await adminC.from("app_secrets").select("value").eq("key", "gemini_api_key").maybeSingle();
      const key = String(ks?.value || "").trim();
      if (!key) return jsonResp({ ok: false, error: "NO_API_KEY" });
      const r = await classifyGoalsBatch(adminC, key);
      return jsonResp({ ok: true, ...r });
    }

    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!jwt) {
      return jsonResp({ ok: false, error: "ログイン認証トークンが見つかりません" });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabaseAdmin = createClient(supabaseUrl, serviceKey);

    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResp({ ok: false, error: "ログインセッションが無効です。再ログインしてお試しください" });
    }

    const { data: prof, error: profErr } = await supabaseAdmin
      .from("profiles")
      .select("id, role, cohort, member_status, is_approved")
      .eq("id", userData.user.id)
      .maybeSingle();

    const body = await req.json().catch(() => ({}));
    const allowedRoles = ["advisor", "trainer", "accompanist", "exercise", "conductor"];
    const memberAllowedModes = [
      "split_memo",
      "ocr_attachment",
      "suggest_memo_events",
      "compare_series_events",
    ];
    // 一部モードは承認済み現役メンバー利用可（各モード内で advisor_only 等の個別権限・可視性を厳密検証）
    const roleOk = memberAllowedModes.includes(String(body?.mode || "")) ||
      allowedRoles.includes(prof?.role) ||
      (["consolidate_tasks", "suggest_milestones"].includes(body?.mode) && prof?.role === "partLeader");
    if (profErr || !prof?.is_approved || prof?.member_status === "retired" || !roleOk) {
      return jsonResp({
        ok: false,
        error: "AI補完は顧問・ボイストレーナー・伴奏者・発声担当・学生指揮者のみ利用できます",
      });
    }

    const { data: secretRow } = await supabaseAdmin
      .from("app_secrets")
      .select("value")
      .eq("key", "gemini_api_key")
      .maybeSingle();

    const apiKey = String(secretRow?.value || "").trim();
    if (!apiKey) {
      return jsonResp({
        ok: false,
        code: "NO_API_KEY",
        error: "Gemini APIキーが未設定です。顧問アカウントの「🤖 Gemini AI設定」からAPIキーを登録してください。",
      });
    }

    if (body?.mode === "split_memo") {
      const text = String(body?.text || "").trim().slice(0, 3000);
      const partList: string[] = Array.isArray(body?.parts) ? body.parts.map(String).slice(0, 40) : [];
      const groupList: string[] = Array.isArray(body?.groups) ? body.groups.map(String).slice(0, 30) : [];
      if (!text) return jsonResp({ ok: false, error: "本文が空です" });
      const MEMO_TAGS = ["発声", "音程", "リズム", "言葉", "表現", "その他"];
      const memoPrompt = `あなたは合唱部の練習メモ整理アシスタントです。以下の入力を、観点・小節ごとに独立したメモへ分割し、JSON配列のみを返してください（Markdownやコードブロックは不要）。

【ルール】
- 複数の小節や異なる観点が含まれる場合、それぞれ独立したオブジェクトに分割する。
- 小節番号（例：「10小節」「10m」「10〜12小節」）があれば measure に数値で抽出（範囲は開始小節）。content からは重複する小節表記をきれいに取り除く。
- 特定の小節に紐づかない場合は measure を null にする。
- tags は次の6つから1〜2個を配列で設定（該当なしは「その他」）。
  発声（ブレス、支え、共鳴、声区、喉の開き、声量など）
  音程（ピッチ、ハーモニー、和声、音の跳躍、純正律など）
  リズム（テンポ、拍感、縦の線、アインザッツ、休符など）
  言葉（発音、子音、母音、ディクション、語尾の処理など）
  表現（強弱、フレージング、音楽性、ニュアンス、歌詞の解釈など）
  その他（姿勢、指揮を見る、メンタル、連絡事項など）
- part: 本文中でパート（${partList.join("、")}）が明示されている場合のみ、そのメモに対応するパート名を上記リストの表記そのままで設定する。パートの指定がない場合は必ず null（全体向け）にする。投稿者のパートを推測しない。複数パートに言及する場合は、パートごとに別オブジェクトへ分割する。パート名が見出しのように書かれ、その下に複数行が続く場合は、その行すべてに同じ part を付ける。
- 元のニュアンスや語尾は変えず、そのまま残す。

【出力例】
入力：「10小節 「うなずけば」の「ば」の処理\n12小節 「かぜが」の「が」の処理\nとにかく語尾やフレーズ終わりの処理を常に意識する」
出力：[{"measure":10,"content":"「うなずけば」の「ば」の処理","tags":["言葉","表現"]},{"measure":12,"content":"「かぜが」の「が」の処理","tags":["言葉","表現"]},{"measure":null,"content":"とにかく語尾やフレーズ終わりの処理を常に意識する","tags":["言葉","表現"]}]

【入力】
${text}`;
      const mRes = await callGeminiWithFallback(apiKey, memoPrompt);
      if (!mRes.ok) {
        return jsonResp({ ok: false, error: formatGeminiUserError(mRes.status, String(mRes.data?.error?.message || "")) });
      }
      const mText = String(mRes.data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]")
        .replace(/```(?:json)?/gi, "").trim();
      let arr: unknown = [];
      try {
        arr = JSON.parse(mText);
      } catch (_) {
        const mm = mText.match(/\[[\s\S]*\]/);
        if (mm) { try { arr = JSON.parse(mm[0]); } catch (_) { arr = []; } }
      }
      const items = (Array.isArray(arr) ? arr : []).map((it: Record<string, unknown>) => {
        const mNum = Number(it?.measure);
        const tg = Array.isArray(it?.tags) ? it.tags.map(String).filter((t: string) => MEMO_TAGS.includes(t)) : [];
        return {
          measure: Number.isFinite(mNum) && mNum >= 1 ? Math.floor(mNum) : null,
          content: String(it?.content || "").trim(),
          tags: [...new Set(tg)].slice(0, 2),
          part: partList.includes(String(it?.part || "")) ? String(it.part) : null,
        };
      }).filter((it: { content: string }) => it.content).slice(0, 20);
      if (!items.length) return jsonResp({ ok: false, error: "AI分割結果を解釈できませんでした" });
      return jsonResp({ ok: true, items });
    }

    if (body?.mode === "process_memo_bg") {
      // v20.16で廃止済・v20.34顧問承認制およびadvisor_only秘匿保護のため無効化
      return jsonResp({ ok: true, skipped: true, processed: 0 });
    }

    if (body?.mode === "consolidate_tasks") {
      const r = await consolidateTasks(supabaseAdmin, apiKey, "manual", 8);
      return jsonResp({ ok: !r.error, ...r });
    }

    if (body?.mode === "suggest_milestones") {
      const list: Record<string, unknown>[] = Array.isArray(body?.tasks) ? body.tasks.slice(0, 80) : [];
      const ids = new Set(list.map((t) => String(t.id)));
      if (list.length < 1) return jsonResp({ ok: false, error: "未達成の課題が1件以上必要です" });
      const prompt = `あなたは高校合唱部の練習計画アシスタントです。曲「${String(body?.songTitle || "").slice(0, 60)}」の未達成課題（未割当および既存マイルストーン内の未達成課題を含む）を、練習計画としてまとまりの良いマイルストーン案1〜3個にまとめてください（課題が1件のみの場合も、その1件で1つのマイルストーン案を必ず作成する）。
- セクション単位（例：「1〜32小節の音程・リズム固め」）や分野単位（例：「ブレスと発声の統一」）など、課題の偏りに応じて分け方を選ぶ。
- 各課題は原則1つの案にのみ含める。task_ids には与えられた id のみを使う。
- title は20〜25字以内、description は1文（60字以内）、rationale は分け方の理由を1文（60字以内）。
課題リスト(JSON):
${JSON.stringify(list.map((t) => ({ id: t.id, title: t.title, measure: t.measure ?? null, tags: t.tags ?? [], current_milestone: t.current_milestone || null })))}`;
      const schema = {
        type: "object",
        properties: {
          proposals: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
                rationale: { type: "string" },
                task_ids: { type: "array", items: { type: "string" } },
              },
              required: ["title", "description", "rationale", "task_ids"],
            },
          },
        },
        required: ["proposals"],
      };
      const g = await callGeminiStructured(apiKey, prompt, schema, 0.2);
      if (!g.ok) return jsonResp({ ok: false, error: g.error });
      const used = new Set<string>();
      const proposals = (Array.isArray(g.json?.proposals) ? g.json.proposals : []).map((p: Record<string, unknown>) => {
        const tids = (Array.isArray(p.task_ids) ? p.task_ids.map(String) : []).filter((id: string) => ids.has(id) && !used.has(id));
        tids.forEach((id: string) => used.add(id));
        return {
          title: String(p.title || "").trim().slice(0, 60),
          description: String(p.description || "").trim(),
          rationale: String(p.rationale || "").trim(),
          task_ids: tids,
        };
      }).filter((p: { title: string; task_ids: string[] }) => p.title && p.task_ids.length).slice(0, 3);
      if (!proposals.length) return jsonResp({ ok: false, error: "マイルストーン案を解釈できませんでした" });
      return jsonResp({ ok: true, proposals });
    }

    if (body?.mode === "ping") {
      const pingRes = await callGeminiWithFallback(
        apiKey,
        '{"ping":"ok"} とだけJSONで返してください。',
      );
      if (!pingRes.ok) {
        return jsonResp({ ok: false, error: formatGeminiUserError(pingRes.status, String(pingRes.data?.error?.message || "")) });
      }
      return jsonResp({ ok: true, message: "Gemini APIへの接続を確認しました" });
    }

    // ------------------------------------------------------------------------
    // Phase 2-1: 講評スキャン・配布資料PDF/画像の文字起こし（OCR）＋AI要約下書き
    // （自動確定・自動公開禁止：候補・下書きを返すのみ）
    // ------------------------------------------------------------------------
    if (body?.mode === "ocr_attachment") {
      const ALLOWED_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
      const MAX_BYTES = 10 * 1024 * 1024; // 10MB
      const purpose = String(body?.purpose || "judge_critique"); // 'judge_critique' | 'memo_doc'
      const isAdvisorUser = prof?.role === "advisor";

      if (purpose === "judge_critique" && !isAdvisorUser) {
        return jsonResp({ ok: false, error: "審査員講評のAI文字起こしは顧問のみ利用できます" });
      }

      let base64Data = "";
      let mimeType = "";
      let fileName = String(body?.file_name || "").slice(0, 120);

      if (body?.attachment_id && body?.attachment_source) {
        const src = String(body.attachment_source);
        const attId = String(body.attachment_id);
        let bucket = "competition-attachments";
        let storagePath = "";

        if (src === "competition") {
          const { data: att } = await supabaseAdmin
            .from("competition_attachments")
            .select("id, parent_type, parent_id, storage_bucket, storage_path, file_name, mime_type, file_size")
            .eq("id", attId)
            .maybeSingle();
          if (!att) return jsonResp({ ok: false, error: "対象の添付ファイルが見つかりません" });

          // 親レコードの可視性検証（advisor_only の情報漏洩防止）
          if (att.parent_type === "judge") {
            const { data: j } = await supabaseAdmin.from("competition_judges").select("visibility").eq("id", att.parent_id).maybeSingle();
            if (!j || (j.visibility === "advisor_only" && !isAdvisorUser)) {
              return jsonResp({ ok: false, error: "この添付ファイルへアクセスする権限がありません" });
            }
          } else if (att.parent_type === "record") {
            const { data: r } = await supabaseAdmin.from("competition_records").select("visibility").eq("id", att.parent_id).maybeSingle();
            if (!r || (r.visibility === "advisor_only" && !isAdvisorUser)) {
              return jsonResp({ ok: false, error: "この添付ファイルへアクセスする権限がありません" });
            }
          } else if (att.parent_type === "note") {
            const { data: n } = await supabaseAdmin.from("competition_notes").select("visibility").eq("id", att.parent_id).maybeSingle();
            if (!n || (n.visibility === "advisor_only" && !isAdvisorUser)) {
              return jsonResp({ ok: false, error: "この添付ファイルへアクセスする権限がありません" });
            }
          } else {
            return jsonResp({ ok: false, error: "不明な添付種別です" });
          }

          bucket = String(att.storage_bucket || "competition-attachments");
          storagePath = String(att.storage_path || "");
          mimeType = String(att.mime_type || "");
          fileName = String(att.file_name || fileName);
          if (Number(att.file_size || 0) > MAX_BYTES) {
            return jsonResp({ ok: false, error: "10MBを超えるファイルはAI読み取りに対応していません（手動で入力してください）" });
          }
        } else if (src === "post") {
          const { data: att } = await supabaseAdmin
            .from("post_attachments")
            .select("id, memo_id, storage_bucket, storage_path, file_name, mime_type, file_size")
            .eq("id", attId)
            .maybeSingle();
          if (!att) return jsonResp({ ok: false, error: "対象の添付ファイルが見つかりません" });

          const { data: memo } = await supabaseAdmin
            .from("memos")
            .select("scope, author_id")
            .eq("id", att.memo_id)
            .maybeSingle();
          if (!memo) return jsonResp({ ok: false, error: "元のつぶやきが見つかりません" });
          if (memo.scope === "advisor_only" && !isAdvisorUser) {
            return jsonResp({ ok: false, error: "この添付ファイルへアクセスする権限がありません" });
          }
          if (memo.scope === "personal" && memo.author_id !== userData.user.id && !isAdvisorUser) {
            return jsonResp({ ok: false, error: "この添付ファイルへアクセスする権限がありません" });
          }

          bucket = String(att.storage_bucket || "competition-attachments");
          storagePath = String(att.storage_path || "");
          mimeType = String(att.mime_type || "");
          fileName = String(att.file_name || fileName);
          if (Number(att.file_size || 0) > MAX_BYTES) {
            return jsonResp({ ok: false, error: "10MBを超えるファイルはAI読み取りに対応していません（手動で入力してください）" });
          }
        } else {
          return jsonResp({ ok: false, error: "添付ソースの指定が不正です" });
        }

        if (!ALLOWED_MIMES.includes(mimeType)) {
          return jsonResp({ ok: false, error: "PDF・JPEG・PNG・WebP形式のみAI読み取りに対応しています" });
        }

        const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(bucket).download(storagePath);
        if (dlErr || !blob) {
          return jsonResp({ ok: false, error: "ストレージからファイルを取得できませんでした" });
        }
        const ab = await blob.arrayBuffer();
        if (ab.byteLength > MAX_BYTES) {
          return jsonResp({ ok: false, error: "ファイルサイズが上限（10MB）を超えています" });
        }
        base64Data = uint8ToBase64(new Uint8Array(ab));
      } else if (body?.file_base64 && body?.mime_type) {
        mimeType = String(body.mime_type).toLowerCase().trim();
        if (!ALLOWED_MIMES.includes(mimeType)) {
          return jsonResp({ ok: false, error: "PDF・JPEG・PNG・WebP形式のみAI読み取りに対応しています" });
        }
        const rawB64 = String(body.file_base64).replace(/^data:[^;]+;base64,/, "").trim();
        // Base64 は元サイズの約4/3倍。10MB相当（約14MB文字）で制限
        if (!rawB64 || rawB64.length > 14_000_000) {
          return jsonResp({ ok: false, error: "ファイルサイズが大きすぎます（10MB以下のファイルでお試しください）" });
        }
        base64Data = rawB64;
      } else {
        return jsonResp({ ok: false, error: "読み取る添付ファイルが指定されていません" });
      }

      const ocrPrompt = purpose === "memo_doc"
        ? `あなたは高校合唱部（ChoirLog）の記録アシスタントです。添付されたPDFまたは画像（生徒メッセージカード、配布資料、練習メモなど）を読み取り、以下のJSONで返してください。
- transcription: 読み取れる文章をできるだけ正確に日本語で文字起こしする。手書きで判読困難な箇所は「[判読困難]」と明記し、推測で補完しない。
- summary: 全体の要点を部員が振り返りやすいよう箇条書き・2〜4文（200字以内）で要約する。
- keywords: 関連するキーワード（曲名・本番名・観点など）を最大5個。
ファイル名参考: ${fileName || "（不明）"}`
        : `あなたは高校合唱部（ChoirLog）の大会記録アシスタントです。添付された審査員講評用紙（PDFまたは画像）を読み取り、顧問が確認・修正するための下書きを以下のJSONで返してください。
- transcription: 講評用紙に書かれた文章を原文に忠実に日本語で文字起こしする。手書きで判読困難な箇所は「[判読困難]」と明記し、内容を創作・誇張しない。曲名・小節・評価項目が見出しになっている場合は改行で読みやすく整える。
- summary: 講評の要点（評価された点・今後の課題）を3行以内（180字以内）で簡潔にまとめる。
- keywords: 講評内の重要キーワード（例：ブレス、ハーモニー、言葉、強弱など）を最大5個。
ファイル名参考: ${fileName || "（不明）"}`;

      const ocrSchema = {
        type: "object",
        properties: {
          transcription: { type: "string" },
          summary: { type: "string" },
          keywords: { type: "array", items: { type: "string" } },
        },
        required: ["transcription", "summary", "keywords"],
      };

      const g = await callGeminiStructuredParts(
        apiKey,
        [
          { text: ocrPrompt },
          { inline_data: { mime_type: mimeType, data: base64Data } },
        ],
        ocrSchema,
        0.1,
        undefined,
        GEMINI_CONFIG.ocrTimeoutMs,
      );
      if (!g.ok) return jsonResp({ ok: false, error: g.error });

      return jsonResp({
        ok: true,
        transcription: String(g.json?.transcription || "").trim(),
        summary: String(g.json?.summary || "").trim(),
        keywords: (Array.isArray(g.json?.keywords) ? g.json.keywords : [])
          .map((k: unknown) => String(k || "").trim())
          .filter(Boolean)
          .slice(0, 5),
      });
    }

    // ------------------------------------------------------------------------
    // Phase 2-2: つぶやき内容からの関連本番AI候補提示
    // （自動紐づけ禁止：候補のみ返却し、投稿者/権限者が手動で確定）
    // ------------------------------------------------------------------------
    if (body?.mode === "suggest_memo_events") {
      const text = String(body?.text || "").trim().slice(0, 1500);
      const songTitle = String(body?.song_title || "").trim().slice(0, 100);
      const practiceDate = String(body?.practice_date || "").trim().slice(0, 20);
      const rawEvents: Record<string, unknown>[] = Array.isArray(body?.events) ? body.events.slice(0, 30) : [];
      if (!text && !songTitle) {
        return jsonResp({ ok: false, error: "つぶやき本文または対象曲を入力してから候補提案を押してください" });
      }
      if (!rawEvents.length) {
        return jsonResp({ ok: true, suggestions: [] });
      }
      const validIds = new Set(rawEvents.map((e) => String(e.id || "")));
      const compactEvents = rawEvents.map((e) => ({
        id: String(e.id || ""),
        name: String(e.name || "").slice(0, 60),
        date: String(e.date || "").slice(0, 20),
        series: String(e.series_key || "").slice(0, 40),
        songs: Array.isArray(e.songs) ? e.songs.map((s) => String(s).slice(0, 50)).slice(0, 10) : [],
      }));

      const evPrompt = `あなたは高校合唱部（ChoirLog）のアシスタントです。以下のつぶやき内容から、関連性が高そうな本番・大会の候補を最大3件選び、JSONで返してください。
【判断基準】
1. 本文中に大会名・シリーズ名・会場・本番を連想する語があれば最優先（confidence: "high"）。
2. 対象曲や本文中の曲名が、その本番の演奏曲リストに含まれていれば有力候補（"high" または "medium"）。
3. 練習日に近い今後の本番（直前〜2か月以内）または直近の過去本番（1週間以内）も参考にする。
4. 該当しそうな本番がなければ空配列 suggestions: [] を返す。
5. event_id は必ず候補一覧に含まれる id のみを使用し、reason は25字以内で簡潔に書く。

【つぶやき】
- 練習日: ${practiceDate || "不明"}
- 対象曲: ${songTitle || "未指定"}
- 本文: ${text || "（なし）"}

【本番・大会一覧(JSON)】
${JSON.stringify(compactEvents)}`;

      const evSchema = {
        type: "object",
        properties: {
          suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                event_id: { type: "string" },
                confidence: { type: "string", enum: ["high", "medium", "low"] },
                reason: { type: "string" },
              },
              required: ["event_id", "confidence", "reason"],
            },
          },
        },
        required: ["suggestions"],
      };

      const g = await callGeminiStructured(apiKey, evPrompt, evSchema, 0.1);
      if (!g.ok) return jsonResp({ ok: false, error: g.error });
      const seen = new Set<string>();
      const suggestions = (Array.isArray(g.json?.suggestions) ? g.json.suggestions : [])
        .map((s: Record<string, unknown>) => ({
          event_id: String(s?.event_id || ""),
          confidence: ["high", "medium", "low"].includes(String(s?.confidence)) ? String(s.confidence) : "medium",
          reason: String(s?.reason || "").trim().slice(0, 60),
        }))
        .filter((s: { event_id: string }) => validIds.has(s.event_id) && !seen.has(s.event_id) && (seen.add(s.event_id), true))
        .slice(0, 3);

      return jsonResp({ ok: true, suggestions });
    }

    // ------------------------------------------------------------------------
    // Phase 2-3: 過年度講評・スコアの横断比較AI分析
    // （サーバー側で visibility を再検証し advisor_only を非顧問から完全除外）
    // ------------------------------------------------------------------------
    if (body?.mode === "compare_series_events") {
      const eventIds: string[] = Array.isArray(body?.event_ids)
        ? [...new Set(body.event_ids.map(String).filter(Boolean))].slice(0, 8)
        : [];
      if (eventIds.length < 2) {
        return jsonResp({ ok: false, error: "横断比較には2回分以上の本番データが必要です" });
      }
      const isAdvisorUser = prof?.role === "advisor";

      const [{ data: evRows }, { data: recRows }, { data: songRows }, { data: judgeRows }] = await Promise.all([
        supabaseAdmin.from("choir_events").select("id, name, date, venue, series_key, event_type, result, song_ids, stages, manual_songs").in("id", eventIds),
        supabaseAdmin.from("competition_records").select("event_id, rank_num, rank_label, award_label, total_score, max_score, summary, visibility").in("event_id", eventIds),
        supabaseAdmin.from("competition_songs").select("event_id, song_id, song_title_snapshot, category_label, effort_note").in("event_id", eventIds),
        supabaseAdmin.from("competition_judges").select("event_id, judge_name, judge_role, score, max_score, grade_label, critique_text, visibility").in("event_id", eventIds),
      ]);

      const refSongIdSet = new Set<string>();
      for (const ev of (evRows || []) as Record<string, unknown>[]) {
        if (Array.isArray(ev.song_ids)) {
          for (const sid of ev.song_ids) if (sid) refSongIdSet.add(String(sid));
        }
        if (Array.isArray(ev.stages)) {
          for (const st of ev.stages as Record<string, unknown>[]) {
            const stIds = Array.isArray(st?.songIds) ? st.songIds : (Array.isArray(st?.song_ids) ? st.song_ids : []);
            for (const sid of stIds) if (sid) refSongIdSet.add(String(sid));
          }
        }
      }
      for (const cs of (songRows || []) as Record<string, unknown>[]) {
        if (cs?.song_id) refSongIdSet.add(String(cs.song_id));
      }
      const songTitleMap = new Map<string, string>();
      if (refSongIdSet.size > 0) {
        const { data: masterSongs } = await supabaseAdmin
          .from("songs")
          .select("id, title")
          .in("id", [...refSongIdSet]);
        for (const ms of (masterSongs || []) as Record<string, unknown>[]) {
          if (ms?.id && ms?.title) songTitleMap.set(String(ms.id), String(ms.title).trim());
        }
      }
      const normSongKey = (t: unknown) =>
        String(t || "").toLowerCase().replace(/[\s　「」『』()（）【】・\-_]/g, "").trim();

      const visibleRecs = (recRows || []).filter((r: Record<string, unknown>) => isAdvisorUser || r.visibility !== "advisor_only");
      const visibleJudges = (judgeRows || []).filter((j: Record<string, unknown>) => isAdvisorUser || j.visibility !== "advisor_only");

      const dataset = (evRows || [])
        .sort((a: Record<string, unknown>, b: Record<string, unknown>) => String(a.date || "").localeCompare(String(b.date || "")))
        .map((ev: Record<string, unknown>) => {
          const rec = visibleRecs.find((r: Record<string, unknown>) => String(r.event_id) === String(ev.id));
          const songs: string[] = [];
          const seenSongIds = new Set<string>();
          const seenTitleKeys = new Set<string>();
          const pushSongEntry = (stageLabel: unknown, songId: unknown, rawTitle: unknown) => {
            const sid = String(songId || "").trim();
            const title = String(rawTitle || (sid ? songTitleMap.get(sid) : "") || "").trim();
            if (!title) return;
            const tk = normSongKey(title);
            if ((sid && seenSongIds.has(sid)) || (tk && seenTitleKeys.has(tk))) return;
            if (sid) seenSongIds.add(sid);
            if (tk) seenTitleKeys.add(tk);
            const st = String(stageLabel || "").trim();
            songs.push(`${st ? `[${st}]` : ""}${title}`.trim());
          };

          const stagesArr = Array.isArray(ev.stages) ? (ev.stages as Record<string, unknown>[]) : [];
          const hasStageSongs = stagesArr.some((st) =>
            (Array.isArray(st?.songIds) && st.songIds.length > 0) || (Array.isArray(st?.song_ids) && st.song_ids.length > 0)
          );
          if (hasStageSongs) {
            stagesArr.forEach((st, idx) => {
              const lbl = String(st?.label || "").trim() || `第${idx + 1}ステージ`;
              const stIds = Array.isArray(st?.songIds) ? st.songIds : (Array.isArray(st?.song_ids) ? st.song_ids : []);
              stIds.forEach((sid: unknown) => pushSongEntry(lbl, sid, ""));
            });
          } else if (Array.isArray(ev.song_ids)) {
            ev.song_ids.forEach((sid: unknown) => pushSongEntry("", sid, ""));
          }

          if (Array.isArray(ev.manual_songs)) {
            (ev.manual_songs as Record<string, unknown>[]).forEach((ms) => {
              if (typeof ms === "string") pushSongEntry("", "", ms);
              else if (ms && typeof ms === "object") pushSongEntry(ms.stage, "", ms.title);
            });
          }

          (songRows || [])
            .filter((s: Record<string, unknown>) => String(s.event_id) === String(ev.id))
            .forEach((s: Record<string, unknown>) => {
              pushSongEntry(s.category_label, s.song_id, s.song_title_snapshot);
            });
          const judges = visibleJudges
            .filter((j: Record<string, unknown>) => String(j.event_id) === String(ev.id))
            .map((j: Record<string, unknown>) => ({
              name: String(j.judge_name || "").slice(0, 30),
              score: j.score ?? null,
              max_score: j.max_score ?? null,
              grade: String(j.grade_label || "").slice(0, 20),
              critique: String(j.critique_text || "").slice(0, 500),
            }));
          return {
            date: ev.date,
            name: ev.name,
            rank: rec ? (rec.rank_label || (rec.rank_num ? `${rec.rank_num}位` : "") || rec.award_label || "") : "",
            total_score: rec?.total_score ?? null,
            max_score: rec?.max_score ?? null,
            summary: rec ? String(rec.summary || "").slice(0, 400) : "",
            songs,
            judges,
          };
        });

      const hasAnyContent = dataset.some((d) => d.rank || d.total_score !== null || d.summary || d.judges.length > 0);
      if (!hasAnyContent) {
        return jsonResp({ ok: false, error: "比較できる結果・講評テキスト・総括がまだ登録されていません" });
      }

      const cmpPrompt = `あなたは高校合唱部（ChoirLog）の大会分析アシスタントです。同一シリーズの過年度大会データ（古い順）を横断分析し、顧問や部員が次回・来年度の練習方針を考えるための分析レポート下書きをJSONで返してください。
【分析ルール】
- 与えられた事実（順位・点数・講評・総括）のみに基づき、存在しない事実を推測しない。
- overview: 過年度を通した全体傾向・成長の変化を2〜3文（180字以内）でまとめる。
- strengths: 繰り返し評価されている強みを1〜3項目（各50字以内）。
- recurring_issues: 複数回または直近で指摘されている課題を1〜3項目（各50字以内）。
- next_actions: 次回・来年度に向けた具体的な練習・準備アクションを2〜3項目（各60字以内）。
- score_trend_note: 点数・順位・評価の推移に関する短い所感（80字以内、数値情報がなければ空文字）。

【過年度データ(JSON)】
${JSON.stringify(dataset)}`;

      const cmpSchema = {
        type: "object",
        properties: {
          overview: { type: "string" },
          strengths: { type: "array", items: { type: "string" } },
          recurring_issues: { type: "array", items: { type: "string" } },
          next_actions: { type: "array", items: { type: "string" } },
          score_trend_note: { type: "string" },
        },
        required: ["overview", "strengths", "recurring_issues", "next_actions", "score_trend_note"],
      };

      const g = await callGeminiStructured(apiKey, cmpPrompt, cmpSchema, 0.2);
      if (!g.ok) return jsonResp({ ok: false, error: g.error });

      const cleanArr = (arr: unknown) =>
        (Array.isArray(arr) ? arr : []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 4);

      return jsonResp({
        ok: true,
        analysis: {
          overview: String(g.json?.overview || "").trim(),
          strengths: cleanArr(g.json?.strengths),
          recurring_issues: cleanArr(g.json?.recurring_issues),
          next_actions: cleanArr(g.json?.next_actions),
          score_trend_note: String(g.json?.score_trend_note || "").trim(),
        },
      });
    }

    const inputTitle = String(body?.title || "").trim();
    const inputUrl = String(body?.url || "").trim();
    const inputSummary = String(body?.summary || "").trim();
    const inputPoint = String(body?.point || "").trim();
    const inputTags = Array.isArray(body?.tags) ? body.tags.map(String) : [];
    const paletteTags = Array.isArray(body?.paletteTags) ? body.paletteTags.map(String) : [];

    if (!inputTitle && !inputUrl && !inputSummary && !inputPoint) {
      return jsonResp({
        ok: false,
        error: "タイトル、動画・資料URL、または簡単なメモのいずれかを入力してからAI補完を押してください",
      });
    }

    const urlMeta = inputUrl ? await fetchUrlMetadata(inputUrl) : "";

    const prompt = `あなたは高校・中高一貫校の合唱部（ChoirLog）のボイストレーニング・発声指導アシスタントです。
部員全員が読んで実践しやすいよう、発声・体操・基礎練習の参考資料データを整理・補完し、適切なカテゴリとタグを付与してください。

【入力情報】
- 現在のタイトル: ${inputTitle || "（未入力）"}
- URL: ${inputUrl || "（なし）"}
${urlMeta ? `- URLから取得した情報:\n${urlMeta}` : ""}
- 現在の「やり方・内容メモ」下書き: ${inputSummary || "（未入力）"}
- 現在の「狙い・意識するポイント」下書き: ${inputPoint || "（未入力）"}
- 現在選択中のタグ: ${inputTags.join(", ") || "（なし）"}

【利用可能なカテゴリID一覧（1〜3個選択）】
- breath : 呼吸・ブレス（腹式呼吸、支え、ロングトーン等）
- core : 筋トレ・体幹（プランク、腹筋、ユニコーン等）
- stretch : ストレッチ・姿勢（脱力、胸郭ほぐし、首肩等）
- voice : 発声・共鳴（ハミング、母音統一、換声点、喉開け、倍音等）
- solfege : 移動ド・音程（ソルフェージュ、ピッチ、音階等）
- harmony : ハーモニー（純正律、カデンツ、3度・5度の響き等）
- diction : 子音・滑舌（語頭、リップロール、タングトリル、言葉等）
- other : 理論・その他

【推奨タグ候補（当てはまるものを優先して選び、必要なら具体的な自由タグも追加して合計4〜8個にする）】
${paletteTags.join(" / ")}

【作成ルール】
1. 下書きメモ（やり方・ポイント）が既に入力されている場合は、元の意図や用語を活かしつつ、高校生にも分かりやすく簡潔で実践的な文章に補修・肉付けしてください。未入力の場合はタイトルやURL情報から的確に作成してください。
2. summary（やり方・内容メモ）は箇条書きまたは2〜4文程度で簡潔に手順・内容をまとめること。
3. point（狙い・意識するポイント）は1〜2文で、合唱での効果や注意点を端的にまとめること。
4. defaultMin は練習1回あたりの目安分数（3, 5, 10, 15, 20 のいずれかの整数）を推定すること。
5. 以下のJSON形式のみを出力してください:
{
  "suggestedTitle": "タイトル（入力済みの場合はそれを整えたもの、未入力ならURL等から分かりやすい日本語タイトル）",
  "categories": ["voice"],
  "tags": ["ブレス持続", "母音統一"],
  "defaultMin": 5,
  "summary": "やり方・内容メモ",
  "point": "狙い・意識するポイント"
}`;

    const gemRes = await callGeminiWithFallback(apiKey, prompt);
    if (!gemRes.ok) {
      return jsonResp({ ok: false, error: formatGeminiUserError(gemRes.status, String(gemRes.data?.error?.message || "")) });
    }

    const rawText =
      gemRes.data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText);
    } catch (_) {
      const m = String(rawText).match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]);
    }

    const rawCats = Array.isArray(parsed.categories) ? parsed.categories.map(String) : [];
    const categories = rawCats.filter((c) => VALID_CATEGORIES.includes(c)).slice(0, 3);
    if (!categories.length) categories.push("voice");

    const rawTags = Array.isArray(parsed.tags) ? parsed.tags : [];
    const tags = [...new Set(
      rawTags
        .map((t) => String(t || "").replace(/^[#＃]+/, "").trim())
        .filter(Boolean),
    )].slice(0, 8);

    const minNum = Number(parsed.defaultMin);
    const defaultMin = Number.isFinite(minNum) && minNum >= 1 && minNum <= 60 ? Math.round(minNum) : 5;

    return jsonResp({
      ok: true,
      result: {
        suggestedTitle: String(parsed.suggestedTitle || inputTitle || "").trim(),
        categories,
        tags,
        defaultMin,
        summary: String(parsed.summary || inputSummary || "").trim(),
        point: String(parsed.point || inputPoint || "").trim(),
      },
    });
  } catch (err) {
    console.error("[gemini-assist] unexpected error:", err);
    return jsonResp({
      ok: false,
      error: "AI機能を一時的に利用できませんでした。そのまま手動で入力・保存できます。",
    });
  }
});

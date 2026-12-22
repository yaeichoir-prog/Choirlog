import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// ============================================================================
// ChoirLog × Muse 連携 Edge Function (muse-api)
// ============================================================================
// エンドポイント:
//   GET  /requests?status=pending&limit=20
//   POST /requests/:id/claim
//   GET  /posts?ids=id1,id2
//   GET  /context
//   POST /requests/:id/suggestions
//   POST /requests/:id/complete
//   POST /requests/:id/fail
// ============================================================================

const ALLOWED_ORIGINS = new Set([
  "https://yaeichoir-prog.github.io",
]);

const VALID_CATEGORIES = new Set([
  "practice_report",
  "insight",
  "personal_practice",
  "song_question",
  "part_question",
  "music_talk",
  "daily",
  "gratitude",
  "notice",
  "other",
]);

const VALID_REQUEST_STATUSES = new Set([
  "pending",
  "processing",
  "done",
  "failed",
  "cancelled",
]);

const RATE_LIMIT_PER_MIN = 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const base: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
  }
  return base;
}

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeadersFor(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(
  req: Request,
  status: number,
  code: string,
  message: string,
): Response {
  return jsonResponse(req, { error: { code, message } }, status);
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function extractSubPath(url: URL): string {
  let path = url.pathname;
  path = path.replace(/^\/functions\/v1\/muse-api/, "");
  path = path.replace(/^\/muse-api/, "");
  if (!path.startsWith("/")) path = "/" + path;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("cf-connecting-ip") || "").slice(0, 64);
}

function isForbiddenOperation(method: string, path: string): boolean {
  if (method === "DELETE" || method === "PUT" || method === "PATCH") return true;
  if (/^\/(users|members|profiles|admin|settings|passcodes|notifications|broadcast|send|tasks)(\/|$)/i.test(path)) {
    return true;
  }
  if (/\/(approve|reject|delete|remove|send|broadcast)(\/|$)/i.test(path)) {
    return true;
  }
  return false;
}

type TokenRecord = {
  id: string;
  scopes: string[];
  revoked_at: string | null;
};

Deno.serve(async (req: Request) => {
  const startedAt = Date.now();
  const url = new URL(req.url);
  const path = extractSubPath(url);
  const method = req.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeadersFor(req) });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return errorResponse(req, 500, "internal_error", "Server configuration is incomplete.");
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let tokenId: string | null = null;
  const writeAuditLog = async (statusCode: number, errorCode: string | null) => {
    try {
      await admin.from("muse_api_logs").insert({
        token_id: tokenId,
        method,
        endpoint: path,
        status_code: statusCode,
        error_code: errorCode,
        ip_address: getClientIp(req),
        duration_ms: Date.now() - startedAt,
      });
    } catch (_) {
      // ログ書込失敗でAPI応答自体は壊さない
    }
  };

  const respond = async (
    status: number,
    payload: Record<string, unknown>,
    errorCode: string | null = null,
  ) => {
    await writeAuditLog(status, errorCode);
    return jsonResponse(req, payload, status);
  };

  const respondErr = async (status: number, code: string, message: string) => {
    return await respond(status, { error: { code, message } }, code);
  };

  try {
    // 1. Bearer トークン認証
    const authHeader = req.headers.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const rawToken = match ? match[1].trim() : "";
    if (!rawToken || rawToken.length < 16) {
      return await respondErr(401, "unauthorized", "Missing or invalid bearer token.");
    }

    const tokenHash = await sha256Hex(rawToken);
    const { data: tokenRow, error: tokenErr } = await admin
      .from("muse_tokens")
      .select("id, scopes, revoked_at")
      .eq("token_hash", tokenHash)
      .maybeSingle<TokenRecord>();

    if (tokenErr) {
      return await respondErr(500, "internal_error", "Failed to verify token.");
    }
    if (!tokenRow || tokenRow.revoked_at) {
      return await respondErr(401, "unauthorized", "Invalid or revoked token.");
    }

    tokenId = tokenRow.id;
    const scopes = new Set(Array.isArray(tokenRow.scopes) ? tokenRow.scopes : []);

    // 2. レート制限（1分あたり60リクエスト）
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
    const { count: recentCount, error: rlErr } = await admin
      .from("muse_api_logs")
      .select("id", { count: "exact", head: true })
      .eq("token_id", tokenId)
      .gte("created_at", oneMinuteAgo);

    if (!rlErr && (recentCount ?? 0) >= RATE_LIMIT_PER_MIN) {
      return await respondErr(429, "rate_limited", "Rate limit exceeded (60 requests/min).");
    }

    // 最終利用日時を更新
    await admin
      .from("muse_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", tokenId);

    // 3. Museトークンで禁止された操作を明示的に403拒否
    if (isForbiddenOperation(method, path)) {
      return await respondErr(
        403,
        "forbidden",
        "This operation is not permitted for Muse tokens.",
      );
    }

    // ------------------------------------------------------------------------
    // GET /requests?status=pending&limit=20
    // ------------------------------------------------------------------------
    if (method === "GET" && path === "/requests") {
      if (!scopes.has("requests:read")) {
        return await respondErr(403, "forbidden", "Missing required scope: requests:read");
      }
      const statusParam = (url.searchParams.get("status") || "pending").trim();
      if (!VALID_REQUEST_STATUSES.has(statusParam)) {
        return await respondErr(400, "bad_request", "Invalid status parameter.");
      }
      const rawLimit = Number(url.searchParams.get("limit") || "20");
      const limit = Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
        : 20;

      const { data, error } = await admin
        .from("muse_requests")
        .select("id, type, status, payload, created_at")
        .eq("status", statusParam)
        .order("created_at", { ascending: true })
        .limit(limit);

      if (error) {
        return await respondErr(500, "internal_error", "Failed to fetch requests.");
      }
      return await respond(200, { requests: data || [] });
    }

    // ------------------------------------------------------------------------
    // POST /requests/:id/claim
    // ------------------------------------------------------------------------
    const claimMatch = path.match(/^\/requests\/([^/]+)\/claim$/);
    if (method === "POST" && claimMatch) {
      if (!scopes.has("requests:write")) {
        return await respondErr(403, "forbidden", "Missing required scope: requests:write");
      }
      const reqId = claimMatch[1];
      if (!UUID_RE.test(reqId)) {
        return await respondErr(400, "bad_request", "Invalid request ID.");
      }

      const nowIso = new Date().toISOString();
      const { data: claimed, error: claimErr } = await admin
        .from("muse_requests")
        .update({ status: "processing", updated_at: nowIso })
        .eq("id", reqId)
        .eq("status", "pending")
        .select("id, type, status, payload, created_at, updated_at")
        .maybeSingle();

      if (claimErr) {
        return await respondErr(500, "internal_error", "Failed to claim request.");
      }
      if (!claimed) {
        const { data: existing } = await admin
          .from("muse_requests")
          .select("id, status")
          .eq("id", reqId)
          .maybeSingle();
        if (!existing) {
          return await respondErr(404, "not_found", "Request not found.");
        }
        return await respondErr(
          409,
          "conflict",
          `Request is already in status '${existing.status}'.`,
        );
      }
      return await respond(200, { request: claimed });
    }

    // ------------------------------------------------------------------------
    // GET /posts?ids=post_1,post_2
    // ------------------------------------------------------------------------
    if (method === "GET" && path === "/posts") {
      if (!scopes.has("posts:read")) {
        return await respondErr(403, "forbidden", "Missing required scope: posts:read");
      }
      const rawIds = (url.searchParams.get("ids") || "").trim();
      const ids = [...new Set(rawIds.split(",").map((s) => s.trim()).filter(Boolean))];
      if (!ids.length) {
        return await respondErr(400, "bad_request", "Query parameter 'ids' is required.");
      }
      if (ids.length > 100) {
        return await respondErr(400, "bad_request", "Too many IDs requested (max 100).");
      }

      const { data: memos, error: memoErr } = await admin
        .from("memos")
        .select(
          "id, song_id, kind, section, measure_num, scope, target_part, author_id, raw_text, tags, practice_date, created_at",
        )
        .in("id", ids)
        .neq("scope", "personal")
        .neq("scope", "advisor_only");

      if (memoErr) {
        return await respondErr(500, "internal_error", "Failed to fetch posts.");
      }

      const authorIds = [
        ...new Set((memos || []).map((m) => m.author_id).filter(Boolean)),
      ];
      const profileMap = new Map<string, { part: string; cohort: number | null }>();
      if (authorIds.length) {
        const { data: profs } = await admin
          .from("profiles")
          .select("id, part, cohort")
          .in("id", authorIds);
        for (const p of profs || []) {
          profileMap.set(p.id, { part: p.part || "", cohort: p.cohort ?? null });
        }
      }

      // 個人情報は分類に必要な範囲（パート・期生）のみ返す
      const posts = (memos || []).map((m) => {
        const prof = m.author_id ? profileMap.get(m.author_id) : undefined;
        return {
          id: m.id,
          song_id: m.song_id || null,
          kind: m.kind,
          section: m.section || null,
          measure_num: m.measure_num === 9999 ? null : m.measure_num,
          target_part: m.target_part || null,
          raw_text: m.raw_text || "",
          tags: Array.isArray(m.tags) ? m.tags : [],
          practice_date: m.practice_date,
          created_at: m.created_at,
          author_part: prof?.part || null,
          author_cohort: prof?.cohort ?? null,
        };
      });

      return await respond(200, { posts });
    }

    // ------------------------------------------------------------------------
    // GET /context
    // ------------------------------------------------------------------------
    if (method === "GET" && path === "/context") {
      if (!scopes.has("context:read")) {
        return await respondErr(403, "forbidden", "Missing required scope: context:read");
      }

      const [songsRes, plansRes, tasksRes, tplMetaRes] = await Promise.all([
        admin
          .from("songs")
          .select("id, title, composer, event_name, target_date")
          .eq("active", true)
          .order("target_date", { ascending: true })
          .limit(50),
        admin
          .from("daily_plans")
          .select("date, goal, actual_log, ai_summary")
          .or("actual_log.neq.,goal.neq.")
          .order("date", { ascending: false })
          .limit(5),
        admin
          .from("tasks")
          .select("id, song_id, title, detail, measure, part, tags")
          .eq("status", "open")
          .eq("review_status", "approved")
          .order("created_at", { ascending: false })
          .limit(100),
        admin
          .from("app_meta")
          .select("value")
          .eq("key", "admin_task_templates")
          .maybeSingle(),
      ]);

      if (songsRes.error || plansRes.error || tasksRes.error) {
        return await respondErr(500, "internal_error", "Failed to fetch context.");
      }

      const recentDiaries = (plansRes.data || []).map((d) => ({
        date: d.date,
        goal: d.goal || "",
        actual_log_summary: (d.actual_log || "").slice(0, 400),
        ai_summary: d.ai_summary || null,
      }));

      return await respond(200, {
        songs: songsRes.data || [],
        recent_diaries: recentDiaries,
        open_tasks: tasksRes.data || [],
        categories: Array.from(VALID_CATEGORIES),
        admin_task_templates: tplMetaRes.data?.value ?? null,
      });
    }

    // ------------------------------------------------------------------------
    // POST /requests/:id/suggestions
    // ------------------------------------------------------------------------
    const suggMatch = path.match(/^\/requests\/([^/]+)\/suggestions$/);
    if (method === "POST" && suggMatch) {
      if (!scopes.has("suggestions:write")) {
        return await respondErr(403, "forbidden", "Missing required scope: suggestions:write");
      }
      const reqId = suggMatch[1];
      if (!UUID_RE.test(reqId)) {
        return await respondErr(400, "bad_request", "Invalid request ID.");
      }

      const { data: reqRow } = await admin
        .from("muse_requests")
        .select("id, status")
        .eq("id", reqId)
        .maybeSingle();
      if (!reqRow) {
        return await respondErr(404, "not_found", "Request not found.");
      }

      let rawBody: unknown;
      try {
        rawBody = await req.json();
      } catch (_) {
        return await respondErr(400, "bad_request", "Invalid JSON body.");
      }

      const items = Array.isArray(rawBody)
        ? rawBody
        : (rawBody && typeof rawBody === "object" && Array.isArray((rawBody as Record<string, unknown>).suggestions)
            ? (rawBody as Record<string, unknown>).suggestions as unknown[]
            : null);

      if (!items) {
        return await respondErr(
          400,
          "bad_request",
          "Body must be a JSON array of suggestions or { suggestions: [...] }.",
        );
      }
      if (items.length > 100) {
        return await respondErr(400, "bad_request", "Too many suggestions in one request (max 100).");
      }

      // 既存候補の post_id を取得して冪等スキップ
      const { data: existingRows } = await admin
        .from("muse_suggestions")
        .select("post_id")
        .eq("request_id", reqId);
      const existingPostIds = new Set(
        (existingRows || []).map((r) => r.post_id).filter(Boolean),
      );

      const toInsert: Record<string, unknown>[] = [];
      let skipped = 0;
      const seenInBatch = new Set<string>();

      for (let i = 0; i < items.length; i++) {
        const it = items[i] as Record<string, unknown>;
        if (!it || typeof it !== "object") {
          return await respondErr(400, "bad_request", `Suggestion at index ${i} must be an object.`);
        }
        const category = String(it.category || "").trim();
        if (!VALID_CATEGORIES.has(category)) {
          return await respondErr(
            400,
            "bad_request",
            `Invalid category '${category}' at index ${i}.`,
          );
        }
        const confidence = Number(it.confidence);
        if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
          return await respondErr(
            400,
            "bad_request",
            `Confidence must be between 0.0 and 1.0 at index ${i}.`,
          );
        }
        const postId = it.post_id ? String(it.post_id).trim() : null;
        if (postId) {
          if (existingPostIds.has(postId) || seenInBatch.has(postId)) {
            skipped++;
            continue;
          }
          seenInBatch.add(postId);
        }

        const isTaskCandidate = Boolean(it.is_task_candidate);
        toInsert.push({
          request_id: reqId,
          post_id: postId,
          category,
          confidence,
          is_task_candidate: isTaskCandidate,
          task_title: it.task_title != null ? String(it.task_title).trim().slice(0, 200) || null : null,
          task_detail: it.task_detail != null ? String(it.task_detail).trim().slice(0, 2000) || null : null,
          song_id: it.song_id ? String(it.song_id).trim() : null,
          part: it.part != null ? String(it.part).trim().slice(0, 60) || null : null,
          rationale: String(it.rationale || "").trim().slice(0, 2000),
          status: "pending_review",
        });
      }

      let insertedRows: unknown[] = [];
      if (toInsert.length > 0) {
        const { data: ins, error: insErr } = await admin
          .from("muse_suggestions")
          .insert(toInsert)
          .select("id, request_id, post_id, category, confidence, is_task_candidate, status");

        if (insErr) {
          // 並列実行等でユニーク衝突した場合は1件ずつ冪等挿入にフォールバック
          if (insErr.code === "23505") {
            for (const row of toInsert) {
              const { data: one, error: oneErr } = await admin
                .from("muse_suggestions")
                .insert(row)
                .select("id, request_id, post_id, category, confidence, is_task_candidate, status")
                .maybeSingle();
              if (oneErr && oneErr.code === "23505") {
                skipped++;
              } else if (oneErr) {
                return await respondErr(400, "bad_request", oneErr.message);
              } else if (one) {
                insertedRows.push(one);
              }
            }
          } else {
            return await respondErr(400, "bad_request", insErr.message);
          }
        } else {
          insertedRows = ins || [];
        }
      }

      return await respond(200, {
        inserted: insertedRows.length,
        skipped,
        suggestions: insertedRows,
      });
    }

    // ------------------------------------------------------------------------
    // POST /requests/:id/complete
    // ------------------------------------------------------------------------
    const completeMatch = path.match(/^\/requests\/([^/]+)\/complete$/);
    if (method === "POST" && completeMatch) {
      if (!scopes.has("requests:write")) {
        return await respondErr(403, "forbidden", "Missing required scope: requests:write");
      }
      const reqId = completeMatch[1];
      if (!UUID_RE.test(reqId)) {
        return await respondErr(400, "bad_request", "Invalid request ID.");
      }

      let bodyObj: Record<string, unknown> = {};
      try {
        const text = await req.text();
        if (text.trim()) bodyObj = JSON.parse(text);
      } catch (_) {
        return await respondErr(400, "bad_request", "Invalid JSON body.");
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await admin
        .from("muse_requests")
        .update({
          status: "done",
          result: bodyObj.result ?? (Object.keys(bodyObj).length ? bodyObj : null),
          error: null,
          processed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", reqId)
        .select("id, type, status, result, processed_at")
        .maybeSingle();

      if (updErr) {
        return await respondErr(500, "internal_error", "Failed to complete request.");
      }
      if (!updated) {
        return await respondErr(404, "not_found", "Request not found.");
      }
      return await respond(200, { request: updated });
    }

    // ------------------------------------------------------------------------
    // POST /requests/:id/fail
    // ------------------------------------------------------------------------
    const failMatch = path.match(/^\/requests\/([^/]+)\/fail$/);
    if (method === "POST" && failMatch) {
      if (!scopes.has("requests:write")) {
        return await respondErr(403, "forbidden", "Missing required scope: requests:write");
      }
      const reqId = failMatch[1];
      if (!UUID_RE.test(reqId)) {
        return await respondErr(400, "bad_request", "Invalid request ID.");
      }

      let bodyObj: Record<string, unknown> = {};
      try {
        const text = await req.text();
        if (text.trim()) bodyObj = JSON.parse(text);
      } catch (_) {
        return await respondErr(400, "bad_request", "Invalid JSON body.");
      }

      const errMsg = String(bodyObj.error || bodyObj.message || "Processing failed").slice(0, 2000);
      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await admin
        .from("muse_requests")
        .update({
          status: "failed",
          error: errMsg,
          updated_at: nowIso,
        })
        .eq("id", reqId)
        .select("id, type, status, error, updated_at")
        .maybeSingle();

      if (updErr) {
        return await respondErr(500, "internal_error", "Failed to mark request as failed.");
      }
      if (!updated) {
        return await respondErr(404, "not_found", "Request not found.");
      }
      return await respond(200, { request: updated });
    }

    return await respondErr(404, "not_found", "Endpoint not found.");
  } catch (err) {
    console.error("[muse-api] unexpected error:", err);
    return await respondErr(500, "internal_error", "Unexpected server error.");
  }
});

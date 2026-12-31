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
const GLOBAL_RATE_LIMIT_PER_MIN = 120;
const CLAIM_LEASE_MS = 15 * 60 * 1000; // 15分リース（スタック時は再claim可能）
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESERVED_ADVISOR_TEMPLATE_KEYS = new Set([
  "advisor_year_end_accounting",
  "advisor_parent_meeting",
]);

function isTruthyFlag(val: unknown): boolean {
  if (val === true) return true;
  const s = String(val ?? "").trim().toLowerCase();
  return s === "true" || s === "t" || s === "1";
}

function isAdvisorOnlyTemplateDef(rec: Record<string, unknown>): boolean {
  const key = String(rec.key || "").trim();
  return (
    isTruthyFlag(rec.advisor_only) ||
    String(rec.group || "") === "advisor" ||
    (key !== "" && RESERVED_ADVISOR_TEMPLATE_KEYS.has(key))
  );
}

function stripAdvisorFieldsFromTemplateItems(items: unknown): unknown[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => {
      if (!it || typeof it !== "object" || Array.isArray(it)) return false;
      const rec = it as Record<string, unknown>;
      return !isTruthyFlag(rec.advisor_only) && String(rec.visibility || "") !== "advisor_only";
    })
    .map((it) => {
      const copy = { ...(it as Record<string, unknown>) };
      delete copy.accounting_meta;
      delete copy.classroom_keywords;
      return copy;
    });
}

function sanitizeTemplateObjForPublic(tpl: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(tpl.items)) return tpl;
  return {
    ...tpl,
    items: stripAdvisorFieldsFromTemplateItems(tpl.items),
  };
}

function sanitizePublicAdminTaskTemplates(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw ?? null;
  const obj = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...obj };
  if (Array.isArray(obj.common_items)) {
    out.common_items = stripAdvisorFieldsFromTemplateItems(obj.common_items);
  }
  if (Array.isArray(obj.templates)) {
    out.templates = obj.templates
      .filter((t) => {
        if (!t || typeof t !== "object" || Array.isArray(t)) return false;
        return !isAdvisorOnlyTemplateDef(t as Record<string, unknown>);
      })
      .map((t) => sanitizeTemplateObjForPublic(t as Record<string, unknown>));
  }
  if (obj.template && typeof obj.template === "object" && !Array.isArray(obj.template)) {
    const t = obj.template as Record<string, unknown>;
    out.template = isAdvisorOnlyTemplateDef(t) ? null : sanitizeTemplateObjForPublic(t);
  }
  return out;
}

function extractTemplateKeysFromRequestPayload(payload: Record<string, unknown>): string[] {
  const keys = new Set<string>();
  const addKey = (v: unknown) => {
    const s = String(v ?? "").trim();
    if (s) keys.add(s);
  };
  addKey(payload.template_key);
  const taskObj = payload.task;
  if (taskObj && typeof taskObj === "object" && !Array.isArray(taskObj)) {
    addKey((taskObj as Record<string, unknown>).template_key);
  }
  const curTpl = payload.current_template;
  if (curTpl && typeof curTpl === "object" && !Array.isArray(curTpl)) {
    const ct = curTpl as Record<string, unknown>;
    addKey(ct.template_key);
    const tplDef = ct.template;
    if (tplDef && typeof tplDef === "object" && !Array.isArray(tplDef)) {
      addKey((tplDef as Record<string, unknown>).key);
    }
  }
  return Array.from(keys);
}

function isAdvisorOnlyTemplateUpdateRequest(
  row: Record<string, unknown>,
  advisorTaskIds: Set<string>,
  advisorTplKeys: Set<string>,
): boolean {
  if (String(row.type || "") !== "update_admin_task_template") return false;
  const payload = row.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const p = payload as Record<string, unknown>;
  const taskId = String(p.task_id || "").trim();
  if (taskId && advisorTaskIds.has(taskId)) return true;

  const taskObj = p.task;
  if (taskObj && typeof taskObj === "object" && !Array.isArray(taskObj)) {
    const t = taskObj as Record<string, unknown>;
    if (isTruthyFlag(t.advisor_only)) return true;
    const tid = String(t.id || "").trim();
    if (tid && advisorTaskIds.has(tid)) return true;
  }

  for (const k of extractTemplateKeysFromRequestPayload(p)) {
    if (RESERVED_ADVISOR_TEMPLATE_KEYS.has(k) || advisorTplKeys.has(k)) {
      return true;
    }
  }

  const curTpl = p.current_template;
  if (curTpl && typeof curTpl === "object" && !Array.isArray(curTpl)) {
    const tplDef = (curTpl as Record<string, unknown>).template;
    if (tplDef && typeof tplDef === "object" && !Array.isArray(tplDef)) {
      if (isAdvisorOnlyTemplateDef(tplDef as Record<string, unknown>)) return true;
    }
  }
  return false;
}

function sanitizeMuseRequestForResponse(row: Record<string, unknown>): Record<string, unknown> {
  if (String(row.type || "") !== "update_admin_task_template") return row;
  const payload = row.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return row;
  const p = { ...(payload as Record<string, unknown>) };
  if (p.current_template !== undefined) {
    p.current_template = sanitizePublicAdminTaskTemplates(p.current_template);
  }
  if (p.task && typeof p.task === "object" && !Array.isArray(p.task)) {
    const t = { ...(p.task as Record<string, unknown>) };
    if (Array.isArray(t.subtasks)) {
      t.subtasks = t.subtasks
        .filter((s) => {
          if (!s || typeof s !== "object" || Array.isArray(s)) return false;
          return !isTruthyFlag((s as Record<string, unknown>).advisor_only);
        })
        .map((s) => {
          const copy = { ...(s as Record<string, unknown>) };
          delete copy.accounting_meta;
          delete copy.classroom_keywords;
          return copy;
        });
    }
    p.task = t;
  }
  return { ...row, payload: p };
}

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

async function verifyTokenConstantTime(expected: string, provided: string): Promise<boolean> {
  const exp = String(expected || "").trim();
  const prv = String(provided || "").trim();
  if (exp.length < 32 || prv.length < 32) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(exp)),
    crypto.subtle.digest("SHA-256", enc.encode(prv)),
  ]);
  const a = new Uint8Array(h1);
  const b = new Uint8Array(h2);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ (b[i] ?? 0);
  }
  return diff === 0;
}

const FIXED_MUSE_SCOPES = new Set([
  "requests:read",
  "requests:write",
  "posts:read",
  "context:read",
  "suggestions:write",
]);

function extractSubPath(url: URL): string {
  let path = url.pathname;
  path = path.replace(/^\/functions\/v1\/muse-api/, "");
  path = path.replace(/^\/muse-api/, "");
  if (!path.startsWith("/")) path = "/" + path;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

function getClientIp(req: Request): string {
  const cfIp = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cfIp) return cfIp.slice(0, 64);
  const realIp = (req.headers.get("x-real-ip") || "").trim();
  if (realIp) return realIp.slice(0, 64);
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return "";
}

function runBackground(p: Promise<unknown>): void {
  const er = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (pr: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") {
    er.waitUntil(p);
  } else {
    p.catch(() => {});
  }
}

async function rollbackCompletedRequestToPending(
  admin: ReturnType<typeof createClient>,
  reqId: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await admin
    .from("muse_requests")
    .update({
      status: "pending",
      claim_expires_at: null,
      result: null,
      processed_at: null,
      updated_at: nowIso,
    })
    .eq("id", reqId)
    .eq("status", "done");
  if (error && String(error.message || "").includes("claim_expires_at")) {
    await admin
      .from("muse_requests")
      .update({
        status: "pending",
        result: null,
        processed_at: null,
        updated_at: nowIso,
      })
      .eq("id", reqId)
      .eq("status", "done");
  }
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
  expires_at?: string | null;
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
    // 1. Bearer トークン検証（muse_tokens SHA-256 照合優先 → 環境変数トークンへフォールバック）
    const authHeader = req.headers.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const rawToken = match ? match[1].trim() : "";
    if (!rawToken || rawToken.length < 32) {
      return await respondErr(401, "unauthorized", "Missing or invalid bearer token.");
    }

    const tokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
    const tokenHashHex = Array.from(new Uint8Array(tokenDigest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    let scopes = FIXED_MUSE_SCOPES;
    let authenticatedByDbToken = false;

    const { data: tokRow, error: tokErr } = await admin
      .from("muse_tokens")
      .select("id, scopes, revoked_at, expires_at")
      .eq("token_hash", tokenHashHex)
      .maybeSingle();

    if (!tokErr && tokRow) {
      const rec = tokRow as TokenRecord;
      if (rec.revoked_at) {
        return await respondErr(401, "unauthorized", "Token has been revoked.");
      }
      if (rec.expires_at && new Date(rec.expires_at).getTime() <= Date.now()) {
        return await respondErr(401, "unauthorized", "Token has expired.");
      }
      tokenId = rec.id;
      if (Array.isArray(rec.scopes) && rec.scopes.length > 0) {
        const filtered = rec.scopes.map((s) => String(s || "").trim()).filter((s) => FIXED_MUSE_SCOPES.has(s));
        if (filtered.length > 0) scopes = new Set(filtered);
      }
      authenticatedByDbToken = true;
      runBackground(
        Promise.resolve(
          admin.from("muse_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", rec.id),
        ).catch(() => {}),
      );
    }

    if (!authenticatedByDbToken) {
      const primaryToken = (Deno.env.get("MUSE_API_TOKEN") || "").trim();
      const previousToken = (Deno.env.get("MUSE_API_TOKEN_PREVIOUS") || "").trim();
      if (!primaryToken || primaryToken.length < 32) {
        return await respondErr(500, "internal_error", "Server token configuration is incomplete.");
      }

      const isPrimaryValid = await verifyTokenConstantTime(primaryToken, rawToken);
      const isPreviousValid = !isPrimaryValid && previousToken.length >= 32
        ? await verifyTokenConstantTime(previousToken, rawToken)
        : false;

      if (!isPrimaryValid && !isPreviousValid) {
        return await respondErr(401, "unauthorized", "Invalid or revoked token.");
      }
    }

    // 低頻度（約2%）で30日超の古い監査・配信ログを非同期クリーンアップ（waitUntilで完遂保証）
    if (Math.random() < 0.02) {
      runBackground(Promise.resolve(admin.rpc("cleanup_old_operational_logs")).catch(() => {}));
    }

    // 2. レート制限（グローバル120req/min必須評価 ＋ IP単位60req/min）
    const clientIp = getClientIp(req);
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
    const { count: globalRecentCount, error: globalRlErr } = await admin
      .from("muse_api_logs")
      .select("id", { count: "exact", head: true })
      .gte("created_at", oneMinuteAgo);

    if (!globalRlErr && (globalRecentCount ?? 0) >= GLOBAL_RATE_LIMIT_PER_MIN) {
      return await respondErr(429, "rate_limited", "Global rate limit exceeded (120 requests/min).");
    }

    if (clientIp) {
      const { count: recentCount, error: rlErr } = await admin
        .from("muse_api_logs")
        .select("id", { count: "exact", head: true })
        .eq("ip_address", clientIp)
        .gte("created_at", oneMinuteAgo);

      if (!rlErr && (recentCount ?? 0) >= RATE_LIMIT_PER_MIN) {
        return await respondErr(429, "rate_limited", "Rate limit exceeded (60 requests/min).");
      }
    }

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

      const nowIso = new Date().toISOString();
      let reqQuery = admin
        .from("muse_requests")
        .select("id, type, status, payload, created_at")
        .order("created_at", { ascending: true })
        .limit(limit);

      if (statusParam === "pending") {
        // リース期限切れ／期限NULLでスタックした processing 依頼も再取得・再claim可能に含める
        reqQuery = reqQuery.or(`status.eq.pending,and(status.eq.processing,claim_expires_at.lt.${nowIso}),and(status.eq.processing,claim_expires_at.is.null)`);
      } else {
        reqQuery = reqQuery.eq("status", statusParam);
      }

      let { data, error } = await reqQuery;
      if (error && statusParam === "pending" && String(error.message || "").includes("claim_expires_at")) {
        const fb = await admin
          .from("muse_requests")
          .select("id, type, status, payload, created_at")
          .eq("status", "pending")
          .order("created_at", { ascending: true })
          .limit(limit);
        data = fb.data;
        error = fb.error;
      }

      if (error) {
        return await respondErr(500, "internal_error", "Failed to fetch requests.");
      }

      const rawRows = (data || []) as Array<Record<string, unknown>>;
      const tplReqRows = rawRows.filter((r) => String(r.type || "") === "update_admin_task_template");
      let advisorTaskIds = new Set<string>();
      let advisorTplKeys = new Set<string>();

      if (tplReqRows.length > 0) {
        const taskIds = [...new Set(
          tplReqRows
            .map((r) => {
              const p = (r.payload && typeof r.payload === "object") ? (r.payload as Record<string, unknown>) : {};
              return String(p.task_id || "").trim();
            })
            .filter(Boolean),
        )];
        const [advTasksRes, advMetaRes] = await Promise.all([
          taskIds.length
            ? admin.from("admin_tasks").select("id, advisor_only, template_key").in("id", taskIds)
            : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
          admin.from("app_meta").select("value").eq("key", "admin_task_templates_advisor").maybeSingle(),
        ]);

        const advMetaVal = advMetaRes.data?.value;
        if (advMetaVal && typeof advMetaVal === "object" && Array.isArray((advMetaVal as Record<string, unknown>).templates)) {
          for (const elem of (advMetaVal as Record<string, unknown>).templates as unknown[]) {
            if (elem && typeof elem === "object") {
              const k = String((elem as Record<string, unknown>).key || "").trim();
              if (k) advisorTplKeys.add(k);
            }
          }
        }
        for (const t of (advTasksRes.data || []) as Array<Record<string, unknown>>) {
          const tid = String(t.id || "").trim();
          const tkey = String(t.template_key || "").trim();
          if (tid && (isTruthyFlag(t.advisor_only) || (tkey && (RESERVED_ADVISOR_TEMPLATE_KEYS.has(tkey) || advisorTplKeys.has(tkey))))) {
            advisorTaskIds.add(tid);
          }
        }
      }

      const safeRows = rawRows
        .filter((r) => !isAdvisorOnlyTemplateUpdateRequest(r, advisorTaskIds, advisorTplKeys))
        .map((r) => sanitizeMuseRequestForResponse(r));

      return await respond(200, { requests: safeRows });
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
      const leaseExpIso = new Date(Date.now() + CLAIM_LEASE_MS).toISOString();
      let { data: claimed, error: claimErr } = await admin
        .from("muse_requests")
        .update({ status: "processing", claim_expires_at: leaseExpIso, updated_at: nowIso })
        .eq("id", reqId)
        .or(`status.eq.pending,and(status.eq.processing,claim_expires_at.lt.${nowIso}),and(status.eq.processing,claim_expires_at.is.null)`)
        .select("id, type, status, payload, created_at, updated_at, claim_expires_at")
        .maybeSingle();

      if (claimErr && String(claimErr.message || "").includes("claim_expires_at")) {
        const fb = await admin
          .from("muse_requests")
          .update({ status: "processing", updated_at: nowIso })
          .eq("id", reqId)
          .eq("status", "pending")
          .select("id, type, status, payload, created_at, updated_at")
          .maybeSingle();
        claimed = fb.data as typeof claimed;
        claimErr = fb.error;
      }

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
      // 顧問専用タスク・テンプレート更新依頼は外部へ渡さず即キャンセル＆403遮断
      if (claimed.type === "update_admin_task_template") {
        const p = (claimed.payload && typeof claimed.payload === "object")
          ? (claimed.payload as Record<string, unknown>)
          : {};
        const tid = String(p.task_id || "").trim();
        const [advTaskRes, advMetaRes] = await Promise.all([
          tid
            ? admin.from("admin_tasks").select("id, advisor_only, template_key").eq("id", tid).maybeSingle()
            : Promise.resolve({ data: null as Record<string, unknown> | null }),
          admin.from("app_meta").select("value").eq("key", "admin_task_templates_advisor").maybeSingle(),
        ]);
        const advisorTplKeys = new Set<string>();
        const advMetaVal = advMetaRes.data?.value;
        if (advMetaVal && typeof advMetaVal === "object" && Array.isArray((advMetaVal as Record<string, unknown>).templates)) {
          for (const elem of (advMetaVal as Record<string, unknown>).templates as unknown[]) {
            if (elem && typeof elem === "object") {
              const k = String((elem as Record<string, unknown>).key || "").trim();
              if (k) advisorTplKeys.add(k);
            }
          }
        }
        const advisorTaskIds = new Set<string>();
        if (advTaskRes.data) {
          const td = advTaskRes.data as Record<string, unknown>;
          const tkey = String(td.template_key || "").trim();
          if (tid && (isTruthyFlag(td.advisor_only) || (tkey && (RESERVED_ADVISOR_TEMPLATE_KEYS.has(tkey) || advisorTplKeys.has(tkey))))) {
            advisorTaskIds.add(tid);
          }
        }
        if (isAdvisorOnlyTemplateUpdateRequest(claimed as Record<string, unknown>, advisorTaskIds, advisorTplKeys)) {
          let { error: cancelErr } = await admin
            .from("muse_requests")
            .update({
              status: "cancelled",
              error: "advisor_only_blocked",
              claim_expires_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", reqId);
          if (cancelErr && String(cancelErr.message || "").includes("claim_expires_at")) {
            await admin
              .from("muse_requests")
              .update({
                status: "cancelled",
                error: "advisor_only_blocked",
                updated_at: new Date().toISOString(),
              })
              .eq("id", reqId);
          }
          return await respondErr(403, "forbidden", "Advisor-only template update requests cannot be claimed.");
        }
        return await respond(200, { request: sanitizeMuseRequestForResponse(claimed as Record<string, unknown>) });
      }
      // マイルストーン提案依頼には既存の有効マイルストーンを同梱（Muse側で重複案を避けるため）
      if (claimed.type === "suggest_milestones") {
        const sid = String((claimed.payload as Record<string, unknown>)?.song_id || "").trim();
        if (sid) {
          const { data: exMs } = await admin
            .from("milestones")
            .select("id, title, due_date, status")
            .eq("song_id", sid)
            .eq("status", "active")
            .limit(50);
          return await respond(200, { request: { ...claimed, existing_milestones: exMs || [] } });
        }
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

      const [songsRes, plansRes, tasksRes, msRes, tplMetaRes] = await Promise.all([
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
          .select("id, song_id, title, detail, measure, part, tags, milestone_id")
          .eq("status", "open")
          .eq("review_status", "approved")
          .order("created_at", { ascending: false })
          .limit(150),
        admin
          .from("milestones")
          .select("id, song_id, title, due_date, status")
          .eq("status", "active")
          .order("due_date", { ascending: true })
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
        open_milestones: msRes.data || [],
        categories: Array.from(VALID_CATEGORIES),
        admin_task_templates: sanitizePublicAdminTaskTemplates(tplMetaRes.data?.value ?? null),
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
      if (reqRow.status !== "processing") {
        return await respondErr(
          409,
          "conflict",
          `Request must be in 'processing' status to write suggestions (current: '${reqRow.status}').`,
        );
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
      // 別依頼で既に顧問レビュー待ちの候補があるつぶやきも冪等スキップ（連打・夜間重複起票時の候補二重化防止）
      const batchPostIds = [...new Set(
        items
          .map((it) => (it && typeof it === "object" ? String((it as Record<string, unknown>).post_id || "").trim() : ""))
          .filter(Boolean),
      )].slice(0, 100);
      if (batchPostIds.length) {
        const { data: pendRows } = await admin
          .from("muse_suggestions")
          .select("post_id")
          .in("post_id", batchPostIds)
          .eq("status", "pending_review");
        for (const r of pendRows || []) {
          if (r.post_id) existingPostIds.add(r.post_id);
        }
      }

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

      // 候補書込中にリース期限を確実に延長（awaitで完了保証）
      const { error: leaseExtErr } = await admin
        .from("muse_requests")
        .update({ claim_expires_at: new Date(Date.now() + CLAIM_LEASE_MS).toISOString(), updated_at: new Date().toISOString() })
        .eq("id", reqId)
        .eq("status", "processing");
      if (leaseExtErr && !String(leaseExtErr.message || "").includes("claim_expires_at")) {
        console.warn("[muse-api] lease extend warn:", leaseExtErr.message);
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
      const resultPayload = (bodyObj.result && typeof bodyObj.result === "object"
        ? bodyObj.result
        : (Object.keys(bodyObj).length ? bodyObj : null)) as Record<string, unknown> | null;

      // 先に status='processing' → 'done' をアトミック遷移させ、リトライ・並行呼び出し時の二重課題作成を完全防止
      let { data: claimedDone, error: claimDoneErr } = await admin
        .from("muse_requests")
        .update({
          status: "done",
          result: resultPayload,
          error: null,
          claim_expires_at: null,
          processed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", reqId)
        .eq("status", "processing")
        .select("id, type, status, payload, result, processed_at")
        .maybeSingle();

      if (claimDoneErr && String(claimDoneErr.message || "").includes("claim_expires_at")) {
        const fb = await admin
          .from("muse_requests")
          .update({
            status: "done",
            result: resultPayload,
            error: null,
            processed_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", reqId)
          .eq("status", "processing")
          .select("id, type, status, payload, result, processed_at")
          .maybeSingle();
        claimedDone = fb.data;
        claimDoneErr = fb.error;
      }

      if (claimDoneErr) {
        return await respondErr(500, "internal_error", "Failed to complete request.");
      }
      if (!claimedDone) {
        const { data: existing } = await admin
          .from("muse_requests")
          .select("id, type, status, result, processed_at")
          .eq("id", reqId)
          .maybeSingle();
        if (!existing) {
          return await respondErr(404, "not_found", "Request not found.");
        }
        if (existing.status === "done") {
          return await respond(200, {
            request: existing,
            idempotent_replay: true,
            applied: {
              created_pending_tasks: 0,
              saved_milestone_draft_songs: 0,
            },
          });
        }
        return await respondErr(
          409,
          "conflict",
          `Request cannot be completed from status '${existing.status}'.`,
        );
      }

      // 種別別の安全な承認待ち下書き連携（単一勝者のみ実行：本番確定データを直接上書きせず pending_review / pending へ格納）
      let createdPendingTasks = 0;
      let savedDraftSongs = 0;

      if (claimedDone.type === "consolidate_tasks" && resultPayload) {
        const rawTasks = Array.isArray(resultPayload.tasks) ? resultPayload.tasks : [];
        const processedIds = new Set<string>(
          Array.isArray(resultPayload.processed_post_ids)
            ? resultPayload.processed_post_ids.map((x) => String(x || "").trim()).filter(Boolean)
            : [],
        );
        const taskRows: Record<string, unknown>[] = [];
        for (const item of rawTasks.slice(0, 80)) {
          if (!item || typeof item !== "object") continue;
          const t = item as Record<string, unknown>;
          const songId = String(t.song_id || (claimedDone.payload as Record<string, unknown>)?.song_id || "").trim();
          const title = String(t.title || "").trim().slice(0, 200);
          if (!songId || !title) continue;
          const srcIds = Array.isArray(t.source_post_ids)
            ? t.source_post_ids.map((x) => String(x || "").trim()).filter(Boolean)
            : [];
          srcIds.forEach((id) => processedIds.add(id));
          const mSort = Number.isFinite(Number(t.measure_sort)) ? Number(t.measure_sort) : 9999;
          taskRows.push({
            song_id: songId,
            title,
            detail: t.detail != null ? String(t.detail).trim().slice(0, 2000) || null : null,
            part: t.part != null ? String(t.part).trim().slice(0, 60) || null : null,
            measure: t.measure != null ? String(t.measure).trim().slice(0, 60) || null : null,
            measure_sort: mSort,
            tags: Array.isArray(t.tags) ? t.tags.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 6) : [],
            source_post_ids: srcIds,
            status: "open",
            review_status: "pending_review",
            created_by_mode: "muse",
          });
        }
        let insertedTaskIds: string[] = [];
        if (taskRows.length > 0) {
          const { data: insTasks, error: insTasksErr } = await admin.from("tasks").insert(taskRows).select("id");
          if (insTasksErr) {
            await rollbackCompletedRequestToPending(admin, reqId);
            return await respondErr(500, "internal_error", "Failed to store consolidated task drafts.");
          }
          insertedTaskIds = (insTasks || []).map((t) => String(t.id));
          createdPendingTasks = insertedTaskIds.length;
        }
        if (processedIds.size > 0) {
          const { error: memoUpdErr } = await admin
            .from("memos")
            .update({ is_processed_to_task: true })
            .in("id", Array.from(processedIds).slice(0, 200))
            .neq("scope", "personal")
            .neq("scope", "advisor_only");
          if (memoUpdErr) {
            console.error("[muse-api] memos.update failed after task insert:", memoUpdErr.message);
            if (insertedTaskIds.length > 0) {
              await admin.from("tasks").delete().in("id", insertedTaskIds);
            }
            await rollbackCompletedRequestToPending(admin, reqId);
            return await respondErr(500, "internal_error", "Failed to mark processed memos.");
          }
        }
      } else if (claimedDone.type === "suggest_milestones" && resultPayload) {
        const draftEntries: Array<{ songId: string; proposals: unknown[]; summary: string }> = [];
        if (Array.isArray(resultPayload.drafts)) {
          for (const d of resultPayload.drafts) {
            if (!d || typeof d !== "object") continue;
            const rec = d as Record<string, unknown>;
            const sid = String(rec.song_id || "").trim();
            const props = Array.isArray(rec.proposals) ? rec.proposals : [];
            if (sid && props.length > 0) {
              draftEntries.push({
                songId: sid,
                proposals: props.slice(0, 8),
                summary: String(rec.progress_summary || rec.summary || "").trim().slice(0, 600),
              });
            }
          }
        } else if (Array.isArray(resultPayload.proposals)) {
          const sid = String(
            resultPayload.song_id || (claimedDone.payload as Record<string, unknown>)?.song_id || "",
          ).trim();
          if (sid && resultPayload.proposals.length > 0) {
            draftEntries.push({
              songId: sid,
              proposals: resultPayload.proposals.slice(0, 8),
              summary: String(resultPayload.progress_summary || resultPayload.summary || "").trim().slice(0, 600),
            });
          }
        }
        const draftErrors: string[] = [];
        for (const entry of draftEntries) {
          const { error: dErr } = await admin.from("milestone_drafts").upsert(
            {
              song_id: entry.songId,
              proposals: entry.proposals,
              progress_summary: entry.summary,
              status: "pending",
              generated_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: "song_id" },
          );
          if (dErr) {
            draftErrors.push(`${entry.songId}: ${dErr.message}`);
          } else {
            savedDraftSongs++;
          }
        }
        if (draftErrors.length > 0) {
          console.error("[muse-api] milestone_drafts.upsert failed:", draftErrors.join("; "));
          await rollbackCompletedRequestToPending(admin, reqId);
          return await respondErr(500, "internal_error", "Failed to store milestone drafts.");
        }
      }

      return await respond(200, {
        request: {
          id: claimedDone.id,
          type: claimedDone.type,
          status: claimedDone.status,
          result: claimedDone.result,
          processed_at: claimedDone.processed_at,
        },
        applied: {
          created_pending_tasks: createdPendingTasks,
          saved_milestone_draft_songs: savedDraftSongs,
        },
      });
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
      let { data: updated, error: updErr } = await admin
        .from("muse_requests")
        .update({
          status: "failed",
          error: errMsg,
          claim_expires_at: null,
          updated_at: nowIso,
        })
        .eq("id", reqId)
        .in("status", ["pending", "processing"])
        .select("id, type, status, error, updated_at")
        .maybeSingle();

      if (updErr && String(updErr.message || "").includes("claim_expires_at")) {
        const fb = await admin
          .from("muse_requests")
          .update({
            status: "failed",
            error: errMsg,
            updated_at: nowIso,
          })
          .eq("id", reqId)
          .in("status", ["pending", "processing"])
          .select("id, type, status, error, updated_at")
          .maybeSingle();
        updated = fb.data;
        updErr = fb.error;
      }

      if (updErr) {
        return await respondErr(500, "internal_error", "Failed to mark request as failed.");
      }
      if (!updated) {
        const { data: existing } = await admin
          .from("muse_requests")
          .select("id, type, status, error, updated_at")
          .eq("id", reqId)
          .maybeSingle();
        if (!existing) {
          return await respondErr(404, "not_found", "Request not found.");
        }
        if (existing.status === "failed") {
          return await respond(200, { request: existing, idempotent_replay: true });
        }
        return await respondErr(
          409,
          "conflict",
          `Request cannot be marked failed from status '${existing.status}'.`,
        );
      }
      return await respond(200, { request: updated });
    }

    return await respondErr(404, "not_found", "Endpoint not found.");
  } catch (err) {
    console.error("[muse-api] unexpected error:", err);
    return await respondErr(500, "internal_error", "Unexpected server error.");
  }
});

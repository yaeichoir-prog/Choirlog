import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  "https://yaeichoir-prog.github.io",
]);

function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

const MAX_UPLOAD_BYTES = 26 * 1024 * 1024;
const GAS_TIMEOUT_MS = 45 * 1000;
const UPLOAD_RATE_LIMIT_PER_MIN = 12;

const ALLOWED_RECORDING_MIMES = new Set([
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/mpeg",
  "audio/mp3",
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/ogg",
]);

const ALLOWED_SCHEDULE_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

type DriveUploadCategory =
  | "recording"
  | "schedule"
  | "accounting_receipt"
  | "accounting_pdf"
  | "advisor_doc_pdf";

const ALLOWED_DRIVE_CATEGORIES = new Set<DriveUploadCategory>([
  "recording",
  "schedule",
  "accounting_receipt",
  "accounting_pdf",
  "advisor_doc_pdf",
]);

const ADVISOR_PRIVATE_CATEGORIES = new Set<DriveUploadCategory>([
  "accounting_receipt",
  "accounting_pdf",
  "advisor_doc_pdf",
]);

function normalizeDriveCategory(raw: unknown): DriveUploadCategory | null {
  const s = String(raw ?? "").trim();
  if (!s) return "recording";
  return ALLOWED_DRIVE_CATEGORIES.has(s as DriveUploadCategory)
    ? (s as DriveUploadCategory)
    : null;
}

function sanitizeSubFolder(raw: unknown): string {
  const text = String(raw || "").replace(/\\/g, "/").trim();
  if (!text) return "";
  const parts = text
    .split("/")
    .map((p) => p.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim())
    .filter((p) => p && p !== "." && p !== "..")
    .slice(0, 2);
  return parts.join("/").slice(0, 80);
}

const BLOCKED_EXT_REGEX = /\.(html?|xhtml|svg|js|mjs|cjs|ts|exe|dll|bat|cmd|ps1|sh|php|py|rb|jar|apk|msi)$/i;

function makeJsonResp(req: Request) {
  const headers = { ...corsHeadersFor(req), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  return (payload: Record<string, unknown>, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers });
}

function isAllowedGasBridgeUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h !== "script.google.com" && h !== "script.googleusercontent.com") return false;
    return /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/i.test(u.pathname);
  } catch (_) {
    return false;
  }
}

function normalizeAllowedMime(rawMime: string, fileName: string, category: DriveUploadCategory): string {
  const cleanMime = String(rawMime || "").split(";")[0].trim().toLowerCase();
  const lowerName = String(fileName || "").toLowerCase();
  if (BLOCKED_EXT_REGEX.test(lowerName)) return "";

  if (category === "accounting_pdf" || category === "advisor_doc_pdf") {
    if (cleanMime === "application/pdf") return "application/pdf";
    if (/\.pdf$/.test(lowerName)) return "application/pdf";
    return "";
  }

  if (category === "schedule" || category === "accounting_receipt") {
    if (ALLOWED_SCHEDULE_MIMES.has(cleanMime)) return cleanMime;
    if (/\.pdf$/.test(lowerName)) return "application/pdf";
    if (/\.jpe?g$/.test(lowerName)) return "image/jpeg";
    if (/\.png$/.test(lowerName)) return "image/png";
    if (/\.webp$/.test(lowerName)) return "image/webp";
    return "";
  }

  if (ALLOWED_RECORDING_MIMES.has(cleanMime)) return cleanMime;
  if (cleanMime.startsWith("audio/")) return cleanMime;
  if (/\.(m4a|mp4)$/.test(lowerName)) return cleanMime.startsWith("video/") ? "video/mp4" : "audio/mp4";
  if (/\.mp3$/.test(lowerName)) return "audio/mpeg";
  if (/\.webm$/.test(lowerName)) return cleanMime.startsWith("video/") ? "video/webm" : "audio/webm";
  if (/\.ogg$/.test(lowerName)) return "audio/ogg";
  if (/\.wav$/.test(lowerName)) return "audio/wav";
  if (/\.mov$/.test(lowerName)) return "video/quicktime";
  return "";
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(""));
}

Deno.serve(async (req: Request) => {
  const jsonResp = makeJsonResp(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeadersFor(req) });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResp({ ok: false, error: "サーバー環境変数が未設定です" }, 500);
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResp({ ok: false, error: "ログインが必要です" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user?.id) {
    return jsonResp({ ok: false, error: "認証セッションが無効です。再ログインしてください。" }, 401);
  }

  const uid = userData.user.id;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const { data: prof, error: profErr } = await admin
    .from("profiles")
    .select("id, nickname, role, sub_roles, cohort, member_status, is_approved")
    .eq("id", uid)
    .maybeSingle();

  if (profErr || !prof || !prof.is_approved) {
    return jsonResp({ ok: false, error: "承認済みメンバーのみアップロードできます" }, 403);
  }
  if (String(prof.member_status || "active") === "retired") {
    return jsonResp({ ok: false, error: "引退・OBアカウントからはアップロードできません" }, 403);
  }

  const subRoles = Array.isArray(prof.sub_roles) ? prof.sub_roles : [];
  const canManageEvents =
    prof.role === "advisor" ||
    prof.role === "trainer" ||
    prof.role === "conductor" ||
    prof.role === "partLeader" ||
    (prof.role === "accompanist" && prof.cohort === null) ||
    subRoles.includes("president") ||
    subRoles.includes("vicePresident");

  // app_secrets から GAS URL・共有シークレットトークンを取得（クライアントには一切返さない）
  const { data: secretRows } = await admin
    .from("app_secrets")
    .select("key, value")
    .in("key", ["drive_gas_url", "drive_gas_token"]);

  const secretMap: Record<string, string> = {};
  (secretRows || []).forEach((r: { key: string; value: string }) => {
    secretMap[r.key] = String(r.value || "").trim();
  });

  let gasUrl = secretMap["drive_gas_url"] || "";
  const gasToken = secretMap["drive_gas_token"] || "";

  // 旧 app_meta 残存時の後方互換フォールバック
  if (!gasUrl) {
    const { data: legacyMeta } = await admin
      .from("app_meta")
      .select("value")
      .eq("key", "drive_gas_url")
      .maybeSingle();
    if (typeof legacyMeta?.value === "string") {
      gasUrl = legacyMeta.value.trim();
    }
  }

  if (!gasUrl || !isAllowedGasBridgeUrl(gasUrl)) {
    return jsonResp({
      ok: false,
      code: "DRIVE_NOT_CONFIGURED",
      error: "Googleドライブ保存先（GAS URL）が未設定です。顧問アカウントの「📁 Drive保存先設定」をご確認ください。",
    }, 400);
  }
  if (gasToken.length < 16) {
    return jsonResp({
      ok: false,
      code: "DRIVE_TOKEN_NOT_CONFIGURED",
      error: "Googleドライブ保存用シークレットトークン（16文字以上）が未設定です。顧問アカウントの「📁 Drive保存先設定」から登録してください。",
    }, 503);
  }

  let category: DriveUploadCategory | null = "recording";
  let subFolder = "";
  let fileName = "";
  let rawMime = "";
  let eventId = "";
  let eventName = "";
  let base64Data = "";
  let byteLength = 0;

  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const fileEntry = form.get("file");
      if (!(fileEntry instanceof File)) {
        return jsonResp({ ok: false, error: "アップロード対象のファイルが見つかりません" }, 400);
      }
      category = normalizeDriveCategory(form.get("category"));
      if (!category) {
        return jsonResp({ ok: false, code: "INVALID_CATEGORY", error: "不正なアップロードカテゴリです" }, 400);
      }
      subFolder = sanitizeSubFolder(form.get("subFolder"));
      fileName = String(form.get("fileName") || fileEntry.name || `choir_${Date.now()}`).trim();
      rawMime = String(form.get("mimeType") || fileEntry.type || "").trim();
      eventId = String(form.get("eventId") || "").trim().slice(0, 120);
      eventName = String(form.get("eventName") || "").trim().slice(0, 120);
      byteLength = fileEntry.size;
      if (byteLength <= 0) {
        return jsonResp({ ok: false, error: "空のファイルはアップロードできません" }, 400);
      }
      if (byteLength > MAX_UPLOAD_BYTES) {
        return jsonResp({ ok: false, error: "ファイルサイズが上限（26MB）を超えています" }, 413);
      }
      const bytes = new Uint8Array(await fileEntry.arrayBuffer());
      base64Data = encodeBytesToBase64(bytes);
    } else {
      const body = await req.json();
      category = normalizeDriveCategory(body?.category);
      if (!category) {
        return jsonResp({ ok: false, code: "INVALID_CATEGORY", error: "不正なアップロードカテゴリです" }, 400);
      }
      subFolder = sanitizeSubFolder(body?.subFolder);
      fileName = String(body?.fileName || `choir_${Date.now()}`).trim();
      rawMime = String(body?.mimeType || "").trim();
      eventId = String(body?.eventId || "").trim().slice(0, 120);
      eventName = String(body?.eventName || "").trim().slice(0, 120);
      base64Data = String(body?.base64Data || "").trim().replace(/^data:[^;,]+;base64,/i, "");
      if (!base64Data) {
        return jsonResp({ ok: false, error: "ファイルデータが空です" }, 400);
      }
      if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64Data)) {
        return jsonResp({ ok: false, error: "ファイルデータのBase64形式が不正です" }, 400);
      }
      byteLength = Math.floor((base64Data.length * 3) / 4);
      if (byteLength > MAX_UPLOAD_BYTES) {
        return jsonResp({ ok: false, error: "ファイルサイズが上限（26MB）を超えています" }, 413);
      }
    }
  } catch (_) {
    return jsonResp({ ok: false, error: "アップロードリクエストの解析に失敗しました" }, 400);
  }

  if (ADVISOR_PRIVATE_CATEGORIES.has(category) && prof.role !== "advisor") {
    return jsonResp({
      ok: false,
      code: "FORBIDDEN_CATEGORY",
      error: "会計・顧問文書のGoogleドライブ保存は顧問のみ実行できます",
    }, 403);
  }
  if (category === "schedule" && !canManageEvents) {
    return jsonResp({
      ok: false,
      code: "FORBIDDEN_CATEGORY",
      error: "本番予定表のアップロードは顧問・幹部・パートリーダーのみ実行できます",
    }, 403);
  }

  const safeFileName = fileName.replace(/[\\/:*?"<>|]/g, "_").slice(0, 180) || `choir_${Date.now()}`;
  const mimeType = normalizeAllowedMime(rawMime, safeFileName, category);
  if (!mimeType) {
    return jsonResp({ ok: false, error: "許可されていないファイル形式です" }, 400);
  }

  // ユーザー単位レート制限（1分12件上限）＆監査ログ記録
  try {
    const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
    const { count: recentUploads, error: rlErr } = await admin
      .from("security_audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("actor_id", uid)
      .eq("action", "drive_upload")
      .gte("created_at", oneMinuteAgo);
    if (!rlErr && (recentUploads ?? 0) >= UPLOAD_RATE_LIMIT_PER_MIN) {
      return jsonResp({
        ok: false,
        code: "RATE_LIMITED",
        error: "アップロード回数が上限に達しました。1分ほど待ってから再試行してください。",
      }, 429);
    }
    await admin.from("security_audit_logs").insert({
      actor_id: uid,
      action: "drive_upload",
      meta: { category, subFolder, fileName: safeFileName, mimeType, byteLength, eventId },
    });
  } catch (_) {
    // 監査テーブル未整備時でも本処理を止めない
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GAS_TIMEOUT_MS);
  try {
    const gasRes = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "uploadMedia",
        category,
        subFolder,
        token: gasToken,
        eventId,
        eventName,
        fileName: safeFileName,
        mimeType,
        base64Data,
        uploadedByUid: uid,
      }),
      redirect: "follow",
      signal: ctrl.signal,
    });

    if (!gasRes.ok) {
      return jsonResp({
        ok: false,
        code: `GAS_HTTP_${gasRes.status}`,
        error: `Googleドライブ保存スクリプトとの通信に失敗しました（HTTP ${gasRes.status}）`,
      }, 502);
    }

    const txt = await gasRes.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(txt || "{}");
    } catch (_) {
      return jsonResp({
        ok: false,
        code: "GAS_NON_JSON",
        error: "GASからの応答を解析できませんでした（GASデプロイ設定「アクセスできるユーザー：全員」をご確認ください）",
      }, 502);
    }

    if (!parsed.ok || !parsed.fileUrl) {
      return jsonResp({
        ok: false,
        code: "GAS_UPLOAD_ERROR",
        error: String(parsed.error || "Googleドライブへの保存に失敗しました"),
      }, 400);
    }

    return jsonResp({
      ok: true,
      fileId: String(parsed.fileId || ""),
      fileName: String(parsed.fileName || safeFileName),
      fileUrl: String(parsed.fileUrl || ""),
      thumbnailUrl: String(parsed.thumbnailUrl || ""),
      sharingApplied: String(parsed.sharingApplied || ""),
      category,
    });
  } catch (err) {
    const isAbort = (err as Error)?.name === "AbortError";
    return jsonResp({
      ok: false,
      code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
      error: isAbort
        ? "Googleドライブ送信がタイムアウトしました（電波の良い場所で再送してください）"
        : "Googleドライブ保存サーバーへの接続に失敗しました",
    }, 504);
  } finally {
    clearTimeout(timer);
  }
});

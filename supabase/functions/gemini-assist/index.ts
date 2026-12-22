import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// ============================================================================
// ChoirLog gemini-assist (DEPRECATED / DISABLED in v20.59)
// Gemini API連携は廃止され、即時補助はフロントのローカルルール、
// 整理・分析は Muse 連携（muse-api / muse_requests）へ完全一本化されました。
// 古いキャッシュ端末からの呼び出しに対しても外部API通信を一切行わず安全に応答します。
// ============================================================================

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

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeadersFor(req) });
  }
  return new Response(
    JSON.stringify({
      ok: false,
      code: "GEMINI_DEPRECATED",
      error: "Gemini API連携は廃止され、Muse連携およびアプリ内自動補完へ統合されました。画面を再読み込みして最新版をご利用ください。",
    }),
    {
      status: 200,
      headers: {
        ...corsHeadersFor(req),
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
});

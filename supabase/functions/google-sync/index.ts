import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000; // 自動確認は15分クールダウン
const LOCK_TTL_MS = 45 * 1000;
const GAS_TIMEOUT_MS = 25 * 1000;
const MAX_PUSH_EVENTS = 3000;

const DEFAULT_EXCLUDE_KEYWORDS =
  "通知,課題,提出,締切,締め切り,アンケート,申込,申し込み,集金,回収,調査票,リマインド";

const DEFAULT_SYNC_CONFIG = {
  classroomName: "R.8年度 合唱部",
  classroomId: "",
  calendarName: "R.8年度　合唱部 2026",
  calendarId: "",
  autoSyncOnOpen: true,
  ignorePastEvents: true,
  autoCreateChoirEvents: false,
  allowClassroomCalendarFallback: false,
  treatEmptyCalendarDaysAsOff: true,
  enablePushBackToCalendar: true,
  defaultOriginPlace: "",
  excludeKeywords: DEFAULT_EXCLUDE_KEYWORDS,
  syncRangePastDays: 90,
  syncRangeFutureDays: 370,
  bridgeConfigured: false,
  syncMode: "",
  lastSyncedAt: "",
};

function jsonResp(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * SHA-256 ダイジェストを用いた定数時間トークン比較（長さ漏洩・タイミング攻撃を防止）
 */
async function verifySecretTokenConstantTime(expected: string, provided: string): Promise<boolean> {
  const exp = String(expected || "").trim();
  const prv = String(provided || "").trim();
  if (exp.length < 12 || prv.length === 0) return false;
  const enc = new TextEncoder();
  const [h1, h2] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(exp)),
    crypto.subtle.digest("SHA-256", enc.encode(prv)),
  ]);
  const a = new Uint8Array(h1);
  const b = new Uint8Array(h2);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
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

async function fetchBridgeJson(
  bridgeUrl: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!isAllowedGasBridgeUrl(bridgeUrl)) {
    return { ok: false, code: "INVALID_BRIDGE_URL", error: "連携用GAS URLの形式が不正です。顧問設定をご確認ください。" };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GAS_TIMEOUT_MS);
  try {
    const res = await fetch(bridgeUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        code: `HTTP_${res.status}`,
        error: `Google連携ブリッジとの通信に失敗しました（HTTP ${res.status}）。GASのデプロイ設定（アクセスできるユーザー：全員）をご確認ください。`,
      };
    }
    const txt = await res.text();
    try {
      const parsed = JSON.parse(txt || "{}");
      return (parsed && typeof parsed === "object") ? parsed : { ok: false, error: "応答形式が不正です" };
    } catch (_) {
      return {
        ok: false,
        code: "NON_JSON_RESPONSE",
        error: "GASからJSON応答を取得できませんでした。GASのデプロイ設定で「アクセスできるユーザー：全員」になっているかご確認ください。",
      };
    }
  } catch (err) {
    const isAbort = (err as Error)?.name === "AbortError";
    return {
      ok: false,
      code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
      error: isAbort
        ? "Googleカレンダーの読み取りがタイムアウトしました。少し時間を置いて再度お試しください。"
        : "Google連携ブリッジへ接続できませんでした。",
    };
  } finally {
    clearTimeout(timer);
  }
}

function getTodayJstIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "04";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
}

function offsetIsoDate(baseIso: string, offsetDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

function getWeekdayIdx(dateIso: string): number {
  const [y, m, d] = dateIso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function getDefaultPracticeWindow(dateIso: string): { start: string; end: string } {
  const w = getWeekdayIdx(dateIso);
  if (w === 0 || w === 6) return { start: "09:30", end: "12:30" };
  return { start: "15:35", end: "17:00" };
}

function normalizeNameKey(s: string): string {
  return String(s || "")
    .normalize("NFKC")
    .replace(/[\u3000\s]+/g, " ")
    .trim()
    .toLowerCase();
}

function parseExcludeKeywordList(raw: unknown): string[] {
  const src = typeof raw === "string" ? raw : DEFAULT_EXCLUDE_KEYWORDS;
  return src
    .split(/[,、\n\r;；]+/)
    .map((w) => normalizeNameKey(w))
    .filter((w) => w.length > 0)
    .slice(0, 60);
}

function matchesExcludeKeywords(title: string, description: string, keywords: string[]): boolean {
  const normTitle = normalizeNameKey(title);
  const normDesc = normalizeNameKey(description);
  if (!normTitle && !normDesc) return false;
  // Classroom自動生成の課題・質問投稿プレフィックスや課題リンク予定を除外
  if (/^(課題|質問|資料)\s*[:：]/.test(String(title || "").trim())) return true;
  if (normDesc.includes("classroom.google.com") && /(課題|提出|期限|締切|締め切り|アンケート)/.test(normTitle + " " + normDesc)) {
    return true;
  }
  for (const kw of keywords) {
    if (kw && normTitle.includes(kw)) return true;
  }
  return false;
}

function inferEventTypeFromName(name: string): "competition" | "festival" | "concert" {
  const src = String(name || "");
  if (/(コンクール|コンテスト|高文連|Nコン|アンサンブル|大会|予選|本選)/i.test(src)) return "competition";
  if (/(合唱祭|フェスティバル|フェス|講評|音楽祭|交流会)/i.test(src)) return "festival";
  return "concert";
}

type CalendarItemKind = "practice" | "event" | "project" | "partial" | "off" | "other";

const VALID_ITEM_KINDS = new Set<string>(["practice", "event", "project", "partial", "off", "other"]);

function classifyCalendarItem(title: string, isAllDay: boolean, description = ""): CalendarItemKind {
  const t = String(title || "").trim();
  const desc = String(description || "").trim();
  if (!t) return isAllDay ? "other" : "practice";

  // 1. 休み・OFF・テスト期間休み判定（「休み明け」「オフ明け」は除外）
  if (
    !/(休み明け|オフ明け)/i.test(t) &&
    /(練習休み|練習なし|部活休み|部活なし|活動なし|活動休止|休養日|臨時休|テスト休み|考査休み|テスト期間|考査期間|閉庁日|中止|\bOFF\b|オフ日|^OFF$|^オフ$|休み$)/i.test(t)
  ) {
    return "off";
  }

  // 2. 純粋な提出・集金・事務リマインド・保護者説明会（練習・企画・部員会合ではない事務連絡）
  if (
    /(締切|締め切り|提出|集金|回収|調査票|アンケート|申込|申し込み|通知|リマインド)/.test(t) &&
    !/(練習|リハーサル|リハ\b|企画|合宿)/.test(t)
  ) {
    return "other";
  }
  if (
    /(保護者会|保護者説明会|三者面談|部登録締切)/.test(t) &&
    !/(練習|リハーサル|リハ\b)/.test(t)
  ) {
    return "other";
  }

  // 3. 本番・ステージ行事判定（「〜説明会」「〜抽選会」「〜練習」「〜リハ」「〜会議」「〜打上げ」「〜鑑賞」等は本番から除外）
  if (
    /(コンクール|コンテスト|合唱祭|定期演奏会|定演|演奏会|コンサート|本番|大会|フェスティバル|音楽祭|文化祭|発表会|新入生歓迎(?:演奏|コンサート|ステージ|ライブ|発表)|壮行会|訪問演奏|依頼演奏|予選|本選|アンサンブルコンテスト)/i.test(t) &&
    !/(説明会|説明|保護者会|懇談会|懇親会|面談|総会|抽選会|ガイダンス|オリエンテーション|鑑賞|見学会|部活見学|体験入部|仮入部|部登録|写真撮影|卒アル|卒業アルバム|採寸|大掃除|部室掃除|搬入|搬出|設営|撤収|衣装合わせ|ゲネプロ|ステリハ|場当たり|練習|リハーサル|リハ\b|合わせ|対策|会議|ミーティング|係会|打合せ|打ち合わせ|準備|連絡|通知|課題|提出|締切|締め切り|アンケート|申込|申し込み|集金|回収|調査票|確認|配布|案内|お知らせ|パンフ|原稿|チケット|シフト|録音|音源|動画|振返り|振り返り|反省会|打上げ|打ち上げ)/i.test(t)
  ) {
    return "event";
  }

  // 4. 一部部員の予定（幹部・パーリー・係会・会議・抽選会・有志/学年別/男女別/パート別自主練・個人/伴奏合わせ・買出し等）
  if (!/(全体練習|全員参加|部員全員)/.test(t)) {
    if (
      /(幹部|部長会|副部長|パーリー会|パトリ会|パートリーダー|係会|係会議|選曲|実行委員|代表者会議|顧問会議|抽選会|総会|打合せ|打ち合わせ|ミーティング|会議|面談|引継ぎ|引き継ぎ|買出し|買い出し|チケット係|パンフ係|会計|広報|衣装採寸|採寸|写真撮影|卒アル|卒業アルバム|搬入係|先発|下見|会場見学)/i.test(t)
    ) {
      return "partial";
    }
    if (
      /(一部部員|有志|希望者|自主練|個人練|個人レッスン|ボイトレ個人|伴奏合わせ|指揮合わせ|アンコン練|アンサンブル練|重唱|[1１一]年(?:生)?(?:のみ|練)|[2２二]年(?:生)?(?:のみ|練)|[3３三]年(?:生)?(?:のみ|練)|上級生(?:のみ|練)|下級生(?:のみ|練)|新入生のみ|男声(?:のみ|練)|女声(?:のみ|練)|ソプラノ(?:のみ|練)|アルト(?:のみ|練)|テノール(?:のみ|練)|バス(?:のみ|練)|パート別)/i.test(t)
    ) {
      return "partial";
    }
    if (desc && /(幹部のみ|パーリーのみ|係のみ|希望者のみ|有志のみ|一部部員のみ|[123１２３]年(?:生)?のみ|男声のみ|女声のみ)/.test(desc)) {
      return "partial";
    }
  }

  // 5. 企画予定（初詣企画・新歓・三送会・卒部会・レク・合宿・鑑賞会・打ち上げ・親睦会・体験入部企画等）
  if (
    /(初詣|企画|新歓|歓迎会|三送会|3送会|卒部|お別れ会|送別会|クリスマス|クリパ|ハロウィン|お花見|花見|BBQ|バーベキュー|打ち上げ|打上げ|親睦会|懇親会|交流会|茶話会|忘年会|新年会|レク|レクリエーション|お楽しみ会|合宿|遠足|鑑賞会|芸術鑑賞|映画鑑賞|演奏会鑑賞|カラオケ|ボウリング|パーティー|食事会|体験入部|部活見学)/i.test(t)
  ) {
    return "project";
  }

  // 6. その他事務案内（ガイダンス・オリエンテーション・部室大掃除など練習以外の単発連絡）
  if (
    (isAllDay || !/(練習|リハーサル|リハ\b|合奏|合唱練|パート練|朝練|午後練)/.test(t)) &&
    /(説明会|ガイダンス|オリエンテーション|部登録|連絡|確認|配布|案内|お知らせ)/.test(t)
  ) {
    return "other";
  }

  // 7. それ以外の部活カレンダー予定は部活の練習予定として扱う
  return "practice";
}

function resolveEffectiveItemKind(
  ev: RawCalEvent,
  prev: Record<string, unknown> | null,
): CalendarItemKind {
  if (prev && Boolean(prev.kind_locked)) {
    const lockedKind = String(prev.item_kind || "");
    if (VALID_ITEM_KINDS.has(lockedKind)) {
      return lockedKind as CalendarItemKind;
    }
  }
  return classifyCalendarItem(ev.title, Boolean(ev.isAllDay), ev.description || "");
}

function normalizeOffPlanGoal(rawTitle: string): string {
  const clean = String(rawTitle || "").trim();
  if (!clean) return "🌿 本日は練習休み（OFF）";
  if (clean.startsWith("🌿")) return clean;
  if (/(練習なし|練習休み|部活なし|部活休み|テスト休み|臨時休|OFF\b|オフ)/i.test(clean)) {
    return `🌿 ${clean}`;
  }
  return `🌿 練習休み（${clean}）`;
}

function isGenericPracticeTitle(title: string): boolean {
  const clean = String(title || "").replace(/[\u3000\s]+/g, "").trim();
  return /^(部活|部活動|合唱部|合唱練習|練習|通常練習|放課後練習|全体練習|朝練|午前練|午後練|一日練|1日練)$/.test(clean);
}

function pad2Time(h: number, m: number): string {
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function extractTimeWindowFromText(text: string): { start: string; end: string } | null {
  const norm = String(text || "").normalize("NFKC");
  const colonMatch = norm.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*[〜~～\-ー−]\s*([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (colonMatch) {
    const sh = Number(colonMatch[1]);
    const sm = Number(colonMatch[2]);
    const eh = Number(colonMatch[3]);
    const em = Number(colonMatch[4]);
    if (eh * 60 + em > sh * 60 + sm) {
      return { start: pad2Time(sh, sm), end: pad2Time(eh, em) };
    }
  }
  const jpMatch = norm.match(/([01]?\d|2[0-3])時(?:(半)|([0-5]?\d)分?)?\s*[〜~～\-ー−]\s*([01]?\d|2[0-3])時(?:(半)|([0-5]?\d)分?)?/);
  if (jpMatch) {
    const sh = Number(jpMatch[1]);
    const sm = jpMatch[2] ? 30 : (jpMatch[3] ? Number(jpMatch[3]) : 0);
    const eh = Number(jpMatch[4]);
    const em = jpMatch[5] ? 30 : (jpMatch[6] ? Number(jpMatch[6]) : 0);
    if (eh * 60 + em > sh * 60 + sm) {
      return { start: pad2Time(sh, sm), end: pad2Time(eh, em) };
    }
  }
  if (/7限/.test(norm)) return { start: "16:35", end: "18:00" };
  if (/6限/.test(norm)) return { start: "15:35", end: "17:00" };
  if (/(午前練|AM練)/i.test(norm)) return { start: "09:00", end: "12:00" };
  if (/(午後練|PM練)/i.test(norm)) return { start: "13:00", end: "16:00" };
  if (/(一日練|1日練|終日練)/.test(norm)) return { start: "09:00", end: "16:00" };
  return null;
}

function resolvePracticeWindowForCalEvent(
  ev: RawCalEvent,
  defWin: { start: string; end: string },
): { start: string; end: string } {
  if (!ev.isAllDay && ev.startTime && ev.endTime && ev.endTime > ev.startTime) {
    return { start: ev.startTime, end: ev.endTime };
  }
  const fromTitle = extractTimeWindowFromText(ev.title) ||
    extractTimeWindowFromText(String(ev.description || "").split(/\r?\n/)[0] || "");
  if (fromTitle) return fromTitle;
  return defWin;
}

async function fetchPendingCalendarOutbox(
  admin: SupabaseClient,
  cfg: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  if (cfg.enablePushBackToCalendar === false) return [];
  try {
    const { data, error } = await admin
      .from("calendar_outbox")
      .select("*")
      .eq("status", "pending")
      .order("target_date", { ascending: true })
      .limit(60);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch (_) {
    return [];
  }
}

async function processAppliedCalendarEdits(params: {
  admin: SupabaseClient;
  calId: string;
  appliedRaw: unknown;
}): Promise<{ appliedCount: number; justPushedMap: Map<string, { entityKind: string; entityId: string }> }> {
  const { admin, calId, appliedRaw } = params;
  const justPushedMap = new Map<string, { entityKind: string; entityId: string }>();
  if (!Array.isArray(appliedRaw) || appliedRaw.length === 0) {
    return { appliedCount: 0, justPushedMap };
  }
  const okIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const item of appliedRaw.slice(0, 80)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const outboxId = String(r.id || r.outboxId || "").trim();
    if (!outboxId) continue;
    if (r.ok) {
      okIds.push(outboxId);
      const gcalEventId = String(r.gcalEventId || "").trim();
      const targetDate = String(r.targetDate || "").trim();
      const entityKind = String(r.entityKind || "");
      const entityId = String(r.entityId || "");
      if (gcalEventId && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        justPushedMap.set(`${calId}::${gcalEventId}::${targetDate}`, { entityKind, entityId });
      }
    } else {
      try {
        await admin
          .from("calendar_outbox")
          .update({
            status: "failed",
            error_message: String(r.error || "Googleカレンダー更新失敗").slice(0, 300),
            updated_at: nowIso,
          })
          .eq("id", outboxId);
      } catch (_) {}
    }
  }

  if (okIds.length > 0) {
    try {
      await admin.from("calendar_outbox").delete().in("id", okIds);
    } catch (_) {}
  }
  return { appliedCount: okIds.length, justPushedMap };
}

interface RawCalEvent {
  gcalEventId: string;
  targetDate: string;
  title: string;
  description: string;
  location: string;
  isAllDay: boolean;
  isRecurring?: boolean;
  startTime: string;
  endTime: string;
  updatedAt?: string;
}

function sanitizeIncomingEvents(rawList: unknown): RawCalEvent[] {
  if (!Array.isArray(rawList)) return [];
  const out: RawCalEvent[] = [];
  const limit = Math.min(rawList.length, MAX_PUSH_EVENTS);
  for (let i = 0; i < limit; i++) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const gcalEventId = String(r.gcalEventId || "").trim().slice(0, 300);
    const targetDate = String(r.targetDate || "").trim();
    if (!gcalEventId || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) continue;
    const isAllDay = Boolean(r.isAllDay);
    const startTime = String(r.startTime || "").trim();
    const endTime = String(r.endTime || "").trim();
    out.push({
      gcalEventId,
      targetDate,
      title: String(r.title || "").trim().slice(0, 300),
      description: String(r.description || "").trim().slice(0, 1000),
      location: String(r.location || "").trim().slice(0, 300),
      isAllDay,
      isRecurring: Boolean(r.isRecurring),
      startTime: /^\d{2}:\d{2}$/.test(startTime) ? startTime : "",
      endTime: /^\d{2}:\d{2}$/.test(endTime) ? endTime : "",
      updatedAt: String(r.updatedAt || "").trim().slice(0, 64),
    });
  }
  return out;
}

function buildContentHash(ev: RawCalEvent, kind: string): string {
  return [
    ev.targetDate,
    kind,
    ev.title.trim(),
    ev.isAllDay ? "ALLDAY" : `${ev.startTime}-${ev.endTime}`,
    ev.location.trim(),
  ].join("|");
}

function buildChangeSummary(prev: Record<string, unknown>, next: {
  summary: string;
  start_time: string;
  end_time: string;
  is_all_day: boolean;
  location: string;
  item_kind: string;
}): string {
  const diffs: string[] = [];
  const prevTitle = String(prev.summary || "");
  if (prevTitle !== next.summary) {
    diffs.push(`件名:「${prevTitle || "無題"}」→「${next.summary || "無題"}」`);
  }
  const prevTime = prev.is_all_day ? "終日" : `${prev.start_time || ""}〜${prev.end_time || ""}`;
  const nextTime = next.is_all_day ? "終日" : `${next.start_time || ""}〜${next.end_time || ""}`;
  if (prevTime !== nextTime) {
    diffs.push(`時間: ${prevTime} → ${nextTime}`);
  }
  const prevLoc = String(prev.location || "");
  if (prevLoc !== next.location) {
    diffs.push(`場所:「${prevLoc || "未設定"}」→「${next.location || "未設定"}」`);
  }
  const kindLabel: Record<string, string> = {
    practice: "部活練習",
    event: "本番予定",
    project: "企画予定",
    partial: "一部部員の予定",
    off: "休み(OFF)",
    other: "その他",
  };
  const prevKind = String(prev.item_kind || "");
  if (prevKind && prevKind !== next.item_kind) {
    diffs.push(`種別: ${kindLabel[prevKind] || prevKind} → ${kindLabel[next.item_kind] || next.item_kind}`);
  }
  return diffs.join(" / ") || "カレンダー側で予定が更新されました";
}

async function applyCalendarEventsDiff(params: {
  admin: SupabaseClient;
  cfg: Record<string, unknown>;
  syncMode: "pull" | "push";
  trigger: string;
  timeMin: string;
  timeMax: string;
  rawEvents: RawCalEvent[];
  resolvedCal: { id?: string; name?: string };
  resolvedCls: { id?: string; name?: string; calendarId?: string } | null;
  justPushedMap?: Map<string, { entityKind: string; entityId: string }>;
  appliedOutboxCount?: number;
}) {
  const { admin, cfg, syncMode, trigger, timeMin, timeMax, rawEvents, resolvedCal, resolvedCls, justPushedMap, appliedOutboxCount } = params;
  const nowIso = new Date().toISOString();

  const calId = String(resolvedCal.id || cfg.calendarId || cfg.calendarName || "default");
  const calName = String(resolvedCal.name || cfg.calendarName || "");
  const clsId = String(resolvedCls?.id || cfg.classroomId || "");
  const clsName = String(resolvedCls?.name || cfg.classroomName || "");

  // 既存データ取得（同期範囲内の calendar_sync_items / daily_plans / choir_events / venues）
  const [syncRowsRes, plansRes, eventsRes, venuesRes] = await Promise.all([
    admin
      .from("calendar_sync_items")
      .select("*")
      .eq("calendar_id", calId)
      .gte("target_date", timeMin)
      .lte("target_date", timeMax),
    admin
      .from("daily_plans")
      .select("*")
      .gte("date", timeMin)
      .lte("date", timeMax),
    admin.from("choir_events").select("*"),
    admin.from("venues").select("id, name"),
  ]);

  const prevSyncMap = new Map<string, Record<string, unknown>>();
  (syncRowsRes.data || []).forEach((r: Record<string, unknown>) => {
    prevSyncMap.set(String(r.id), r);
  });

  const planMap = new Map<string, Record<string, unknown>>();
  (plansRes.data || []).forEach((p: Record<string, unknown>) => {
    planMap.set(String(p.date).slice(0, 10), p);
  });

  const choirEvents: Record<string, unknown>[] = Array.isArray(eventsRes.data) ? [...eventsRes.data] : [];
  const venues: { id: string; name: string }[] = Array.isArray(venuesRes.data) ? venuesRes.data : [];

  const matchVenueId = (locText: string): string => {
    const cleanLoc = normalizeNameKey(locText);
    if (!cleanLoc) return "";
    const exact = venues.find((v) => normalizeNameKey(v.name) === cleanLoc);
    if (exact) return exact.id;
    const partial = venues.find((v) => {
      const vk = normalizeNameKey(v.name);
      return vk.length >= 3 && (cleanLoc.includes(vk) || vk.includes(cleanLoc));
    });
    return partial ? partial.id : "";
  };

  const seenIds = new Set<string>();
  const syncUpserts: Record<string, unknown>[] = [];
  const planUpserts = new Map<string, Record<string, unknown>>();
  const planDeletes = new Set<string>();
  const eventUpserts = new Map<string, Record<string, unknown>>();

  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let deletedDetectedCount = 0;
  let skippedPastCount = 0;
  let skippedFilteredCount = 0;

  const todayIso = getTodayJstIso();
  const ignorePastEvents = cfg.ignorePastEvents !== false;
  const autoCreateChoirEvents = Boolean(cfg.autoCreateChoirEvents);
  const excludeList = parseExcludeKeywordList(cfg.excludeKeywords);

  // 同日に複数の部活練習コマ（例：午前練＋午後練）がある場合、全体の開始〜終了時間とメモを統合する
  const practiceDayAgg = new Map<string, { start: string; end: string; notes: string[]; goals: string[]; location: string }>();
  for (const ev of rawEvents) {
    if (!ev || !ev.gcalEventId || !/^\d{4}-\d{2}-\d{2}$/.test(String(ev.targetDate || ""))) continue;
    const itemId = `${calId}::${ev.gcalEventId}::${ev.targetDate}`;
    const prev = prevSyncMap.get(itemId);
    const prevState = prev ? String(prev.sync_state || "synced") : "";
    if (prevState === "ignored" || prevState === "unlinked") continue;
    if (ignorePastEvents && ev.targetDate < todayIso) continue;
    if (matchesExcludeKeywords(ev.title, ev.description, excludeList)) continue;
    const kind = resolveEffectiveItemKind(ev, prev || null);
    if (kind !== "practice") continue;
    const win = resolvePracticeWindowForCalEvent(ev, getDefaultPracticeWindow(ev.targetDate));
    const cur = practiceDayAgg.get(ev.targetDate);
    const segLabel = `${(!ev.isAllDay && ev.startTime && ev.endTime) ? `${ev.startTime}-${ev.endTime} ` : ""}${ev.title}${ev.location ? `（@${ev.location}）` : ""}`.trim();
    if (!cur) {
      practiceDayAgg.set(ev.targetDate, {
        start: win.start,
        end: win.end,
        notes: segLabel ? [segLabel] : [],
        goals: isGenericPracticeTitle(ev.title) ? [] : [ev.title],
        location: ev.location || "",
      });
    } else {
      if (win.start < cur.start) cur.start = win.start;
      if (win.end > cur.end) cur.end = win.end;
      if (segLabel && !cur.notes.includes(segLabel)) cur.notes.push(segLabel);
      if (!isGenericPracticeTitle(ev.title) && !cur.goals.includes(ev.title)) cur.goals.push(ev.title);
      if (!cur.location && ev.location) cur.location = ev.location;
    }
  }

  for (const ev of rawEvents) {
    if (!ev || !ev.gcalEventId || !/^\d{4}-\d{2}-\d{2}$/.test(String(ev.targetDate || ""))) continue;
    const itemId = `${calId}::${ev.gcalEventId}::${ev.targetDate}`;
    if (seenIds.has(itemId)) continue;
    seenIds.add(itemId);

    const prev = prevSyncMap.get(itemId) || null;
    const prevState = prev ? String(prev.sync_state || "synced") : "";

    // ユーザーが明示的に「対象外(ignored)」または「連携解除(unlinked)」にした予定は勝手に再上書きしない
    if (prevState === "ignored" || prevState === "unlinked") {
      unchangedCount++;
      continue;
    }

    // 過去日の予定ガード（標準ON：今日より前の古い予定・通知は新規取込も再生成もしない）
    if (ignorePastEvents && ev.targetDate < todayIso) {
      if (!prev) skippedPastCount++;
      else unchangedCount++;
      continue;
    }

    // 除外キーワード・Classroom課題/通知ガード（本番にも練習にも混入させない）
    if (matchesExcludeKeywords(ev.title, ev.description, excludeList)) {
      skippedFilteredCount++;
      if (prev && !String(prev.linked_event_id || "").trim()) {
        syncUpserts.push({
          ...prev,
          sync_state: "ignored",
          change_summary: "通知・除外キーワード該当のため対象外",
          last_seen_at: nowIso,
          updated_at: nowIso,
        });
      }
      continue;
    }

    const itemKind = resolveEffectiveItemKind(ev, prev);
    const hash = buildContentHash(ev, itemKind);
    const pushedMeta = justPushedMap?.get(itemId) || null;
    const isNew = !prev;
    const prevHashWithoutKind = prev
      ? [
        String(prev.target_date || "").slice(0, 10),
        String(prev.summary || "").trim(),
        prev.is_all_day ? "ALLDAY" : `${prev.start_time || ""}-${prev.end_time || ""}`,
        String(prev.location || "").trim(),
      ].join("|")
      : "";
    const curHashWithoutKind = [
      ev.targetDate,
      ev.title.trim(),
      ev.isAllDay ? "ALLDAY" : `${ev.startTime}-${ev.endTime}`,
      ev.location.trim(),
    ].join("|");
    const kindChangedOnly = !pushedMeta && Boolean(prev && prevState !== "calendar_deleted" && prevHashWithoutKind === curHashWithoutKind && String(prev.item_kind || "") !== itemKind);
    const isChanged = !pushedMeta && !kindChangedOnly && Boolean(prev && (String(prev.content_hash || "") !== hash || prevState === "calendar_deleted"));

    let linkedPlanDate: string | null = prev?.linked_plan_date ? String(prev.linked_plan_date).slice(0, 10) : null;
    let linkedEventId = String(prev?.linked_event_id || "");
    if (pushedMeta) {
      if (pushedMeta.entityKind === "plan") linkedPlanDate = pushedMeta.entityId;
      if (pushedMeta.entityKind === "event") linkedEventId = pushedMeta.entityId;
    }
    const hadPrevLinkedEvent = Boolean(prev && linkedEventId && !pushedMeta);
    let changeSummary = pushedMeta ? "" : String(prev?.change_summary || "");
    let nextState = pushedMeta ? "synced" : (prevState || "synced");

    if (pushedMeta) {
      unchangedCount++;
    } else if (isNew) {
      nextState = "synced";
      changeSummary = "";
      addedCount++;
    } else if (isChanged) {
      nextState = "updated";
      changeSummary = prevState === "calendar_deleted"
        ? "カレンダーに予定が再登録（復活）されました"
        : buildChangeSummary(prev!, {
          summary: ev.title,
          start_time: ev.startTime || "",
          end_time: ev.endTime || "",
          is_all_day: Boolean(ev.isAllDay),
          location: ev.location || "",
          item_kind: itemKind,
        });
      updatedCount++;
    } else {
      unchangedCount++;
    }

    // 以前は練習として紐づいていた予定が「企画」や「一部部員」へ変わった場合、未編集の自動生成練習枠を整理
    if (itemKind !== "practice" && itemKind !== "off" && linkedPlanDate) {
      if (!practiceDayAgg.has(linkedPlanDate)) {
        const dp = planUpserts.get(linkedPlanDate) || planMap.get(linkedPlanDate) || null;
        const hasUserEdits = dp && (
          String(dp.updated_by || "") !== "Googleカレンダー連携" ||
          (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
          String(dp.actual_log || "").trim() !== "" ||
          (dp.part_plans && typeof dp.part_plans === "object" && Object.values(dp.part_plans as Record<string, unknown>).some((v) => String(v || "").trim() !== ""))
        );
        if (dp && !hasUserEdits) {
          planDeletes.add(linkedPlanDate);
          planUpserts.delete(linkedPlanDate);
        }
      }
      linkedPlanDate = null;
    }

    // ChoirLog 本体テーブル（daily_plans / choir_events）への安全な非破壊反映
    if (itemKind === "event") {
      const matchedVenueId = matchVenueId(ev.location || "");
      let targetEv = linkedEventId
        ? choirEvents.find((x) => String(x.id) === linkedEventId) || null
        : null;

      // 以前ChoirLogの本番に紐づいていたが本番側から削除されている場合：再作成せず自動で対象外(ignored)にロック
      if (hadPrevLinkedEvent && !targetEv) {
        syncUpserts.push({
          ...prev!,
          sync_state: "ignored",
          linked_event_id: "",
          change_summary: "本番予定から削除済（自動再取込ブロック）",
          last_seen_at: nowIso,
          updated_at: nowIso,
        });
        continue;
      }

      if (!targetEv) {
        const evKey = normalizeNameKey(ev.title);
        targetEv = choirEvents.find((x) => {
          if (String(x.date || "").slice(0, 10) !== ev.targetDate) return false;
          const xk = normalizeNameKey(String(x.name || ""));
          return xk === evKey || (xk.length >= 3 && evKey.length >= 3 && (xk.includes(evKey) || evKey.includes(xk)));
        }) || null;
      }

      if (!targetEv) {
        // autoCreateChoirEvents が明示ONのときだけ本番予定へ自動作成（標準OFFでは勝手に本番予定を汚さない）
        if (autoCreateChoirEvents) {
          const newEvId = `ev_gcal_${ev.targetDate.replace(/-/g, "")}_${Math.random().toString(36).slice(2, 7)}`;
          const newRow: Record<string, unknown> = {
            id: newEvId,
            name: ev.title || "本番・行事",
            date: ev.targetDate,
            venue: ev.location || "",
            venue_id: matchedVenueId || null,
            note: ev.description ? `[Googleカレンダー連携]\n${ev.description}` : "[Googleカレンダー連携]",
            stages: [],
            song_ids: [],
            event_type: inferEventTypeFromName(ev.title),
            updated_at: nowIso,
          };
          choirEvents.push(newRow);
          eventUpserts.set(newEvId, newRow);
          linkedEventId = newEvId;
        } else {
          linkedEventId = "";
        }
      } else {
        linkedEventId = String(targetEv.id);
        // Googleカレンダー自動作成イベントのみ変更追従（手動作成された本番名は勝手に書き換えない）
        const isGcalCreatedTarget = linkedEventId.startsWith("ev_gcal_") ||
          String(targetEv.note || "").includes("[Googleカレンダー連携]");
        if (isChanged && isGcalCreatedTarget) {
          const patched: Record<string, unknown> = {
            ...targetEv,
            name: ev.title || targetEv.name,
            date: ev.targetDate,
            venue: ev.location || targetEv.venue || "",
            venue_id: matchedVenueId || targetEv.venue_id || null,
            updated_at: nowIso,
          };
          Object.assign(targetEv, patched);
          eventUpserts.set(linkedEventId, patched);
        }
      }
    } else if (!pushedMeta && (itemKind === "practice" || itemKind === "off")) {
      const existingPlan = planUpserts.get(ev.targetDate) || planMap.get(ev.targetDate) || null;
      const dayAgg = itemKind === "practice" ? practiceDayAgg.get(ev.targetDate) : null;
      const singleWin = resolvePracticeWindowForCalEvent(ev, getDefaultPracticeWindow(ev.targetDate));
      const pStart = dayAgg ? dayAgg.start : singleWin.start;
      const pEnd = dayAgg ? dayAgg.end : singleWin.end;
      const locForVenue = (dayAgg ? dayAgg.location : ev.location) || "";
      const matchedVenueId = matchVenueId(locForVenue);
      const calNote = dayAgg && dayAgg.notes.length > 0
        ? `[Googleカレンダー連携] ${dayAgg.notes.join(" ／ ")}`
        : `[Googleカレンダー連携] ${ev.title}${ev.location ? `（@${ev.location}）` : ""}`.trim();
      const autoGoalText = dayAgg
        ? dayAgg.goals.join(" ／ ")
        : (isGenericPracticeTitle(ev.title) ? "" : ev.title);

      if (!existingPlan) {
        const newPlan: Record<string, unknown> = {
          date: ev.targetDate,
          status: "approved",
          updated_by: "Googleカレンダー連携",
          practice_start: pStart,
          practice_end: pEnd,
          goal: itemKind === "off"
            ? normalizeOffPlanGoal(ev.title)
            : autoGoalText,
          source_note: calNote,
          timetable: [],
          part_plans: {},
          venue_id: matchedVenueId || null,
          updated_at: nowIso,
        };
        planMap.set(ev.targetDate, newPlan);
        planUpserts.set(ev.targetDate, newPlan);
        planDeletes.delete(ev.targetDate);
        linkedPlanDate = ev.targetDate;
      } else {
        linkedPlanDate = ev.targetDate;
        const isAutoManagedPlan = String(existingPlan.updated_by || "") === "Googleカレンダー連携";
        const autoWindowDrifted = isAutoManagedPlan && itemKind === "practice" && (
          String(existingPlan.practice_start || "") !== pStart ||
          String(existingPlan.practice_end || "") !== pEnd ||
          String(existingPlan.source_note || "") !== calNote
        );
        if (isNew || isChanged || autoWindowDrifted) {
          const hasManualTimetable = Array.isArray(existingPlan.timetable) && existingPlan.timetable.length > 0;
          const prevGoal = String(existingPlan.goal || "");
          const isAutoOffGoal = prevGoal.startsWith("🌿");

          if (itemKind === "off") {
            if (!hasManualTimetable) {
              const patched = {
                ...existingPlan,
                goal: normalizeOffPlanGoal(ev.title),
                source_note: calNote,
                updated_at: nowIso,
              };
              planMap.set(ev.targetDate, patched);
              planUpserts.set(ev.targetDate, patched);
            } else {
              changeSummary = `${changeSummary}（※既存の練習コマがあるため自動OFF上書きを保留しました）`;
            }
          } else {
            const shouldApplyCalWindow = (!ev.isAllDay && Boolean(ev.startTime && ev.endTime)) ||
              Boolean(extractTimeWindowFromText(ev.title)) ||
              isAutoManagedPlan ||
              isAutoOffGoal;
            const patched: Record<string, unknown> = {
              ...existingPlan,
              practice_start: shouldApplyCalWindow ? pStart : (existingPlan.practice_start || pStart),
              practice_end: shouldApplyCalWindow ? pEnd : (existingPlan.practice_end || pEnd),
              goal: (isAutoOffGoal || (!prevGoal.trim() && autoGoalText))
                ? autoGoalText
                : prevGoal,
              source_note: (!String(existingPlan.source_note || "").trim() || String(existingPlan.source_note || "").startsWith("[Googleカレンダー連携]"))
                ? calNote
                : existingPlan.source_note,
              venue_id: existingPlan.venue_id || matchedVenueId || null,
              updated_at: nowIso,
            };
            planMap.set(ev.targetDate, patched);
            planUpserts.set(ev.targetDate, patched);
          }
        }
      }
    } else if (pushedMeta && (itemKind === "practice" || itemKind === "off")) {
      linkedPlanDate = ev.targetDate;
    }

    if (pushedMeta || isNew || isChanged || kindChangedOnly || String(prev?.calendar_name || "") !== calName) {
      syncUpserts.push({
        id: itemId,
        calendar_id: calId,
        calendar_name: calName,
        classroom_id: clsId,
        classroom_name: clsName,
        gcal_event_id: ev.gcalEventId,
        ical_uid: String(prev?.ical_uid || ""),
        target_date: ev.targetDate,
        item_kind: itemKind,
        kind_locked: Boolean(prev?.kind_locked),
        summary: ev.title || "",
        description: ev.description || "",
        location: ev.location || "",
        start_time: ev.startTime || "",
        end_time: ev.endTime || "",
        is_all_day: Boolean(ev.isAllDay),
        gcal_updated_at: ev.updatedAt || "",
        content_hash: hash,
        sync_state: nextState,
        change_summary: changeSummary,
        prev_snapshot: isChanged && prev
          ? {
            summary: prev.summary,
            start_time: prev.start_time,
            end_time: prev.end_time,
            is_all_day: prev.is_all_day,
            location: prev.location,
            item_kind: prev.item_kind,
          }
          : (prev?.prev_snapshot || {}),
        linked_plan_date: linkedPlanDate,
        linked_event_id: linkedEventId,
        last_seen_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  // カレンダー側で削除された予定を検知（未編集の自動生成練習枠は自動で休みへ戻し、本番や手動編集枠は保持して確認可能にする）
  for (const [id, prev] of prevSyncMap.entries()) {
    if (seenIds.has(id)) continue;
    const st = String(prev.sync_state || "synced");
    if (st === "ignored" || st === "unlinked" || st === "calendar_deleted") continue;
    const prevDate = String(prev.target_date || "").slice(0, 10);
    if (ignorePastEvents && prevDate < todayIso) continue;

    if (String(prev.item_kind || "") === "practice" && !practiceDayAgg.has(prevDate)) {
      const dp = planUpserts.get(prevDate) || planMap.get(prevDate) || null;
      const hasUserEdits = dp && (
        String(dp.updated_by || "") !== "Googleカレンダー連携" ||
        (Array.isArray(dp.timetable) && dp.timetable.length > 0) ||
        String(dp.actual_log || "").trim() !== "" ||
        (dp.part_plans && typeof dp.part_plans === "object" && Object.values(dp.part_plans as Record<string, unknown>).some((v) => String(v || "").trim() !== ""))
      );
      if (dp && !hasUserEdits) {
        planDeletes.add(prevDate);
        planUpserts.delete(prevDate);
        syncUpserts.push({
          ...prev,
          sync_state: "calendar_deleted",
          linked_plan_date: null,
          change_summary: "カレンダーの練習削除に合わせて練習なし（休み）へ自動反映しました",
          updated_at: nowIso,
        });
        continue;
      }
    }

    deletedDetectedCount++;
    syncUpserts.push({
      ...prev,
      sync_state: "calendar_deleted",
      change_summary: "Googleカレンダー側で予定が削除されました（ChoirLog側の予定は保持されています）",
      updated_at: nowIso,
    });
  }

  if (planDeletes.size > 0) {
    const delDates = [...planDeletes];
    for (let i = 0; i < delDates.length; i += 100) {
      await admin.from("daily_plans").delete().in("date", delDates.slice(i, i + 100));
    }
  }

  // DB一括書き込み（チャンク分割・新規行と既存スプレッド行の混在時もDB DEFAULTを維持）
  const eventRows = [...eventUpserts.values()];
  for (let i = 0; i < eventRows.length; i += 100) {
    const { error } = await admin
      .from("choir_events")
      .upsert(eventRows.slice(i, i + 100), { onConflict: "id", defaultToNull: false });
    if (error) throw new Error(`本番予定の反映エラー: ${error.message}`);
  }

  const planRows = [...planUpserts.values()];
  for (let i = 0; i < planRows.length; i += 150) {
    const { error } = await admin
      .from("daily_plans")
      .upsert(planRows.slice(i, i + 150), { onConflict: "date", defaultToNull: false });
    if (error) throw new Error(`練習計画の反映エラー: ${error.message}`);
  }

  for (let i = 0; i < syncUpserts.length; i += 200) {
    const { error } = await admin
      .from("calendar_sync_items")
      .upsert(syncUpserts.slice(i, i + 200), { onConflict: "id", defaultToNull: false });
    if (error) throw new Error(`同期履歴の保存エラー: ${error.message}`);
  }

  const summaryObj = {
    added: addedCount,
    updated: updatedCount,
    deletedDetected: deletedDetectedCount,
    unchanged: unchangedCount,
    skippedPast: skippedPastCount,
    skippedFiltered: skippedFilteredCount,
    pushedToCalendar: Number(appliedOutboxCount) || 0,
    totalFetched: rawEvents.length,
  };
  const nextCfg = {
    ...cfg,
    classroomId: String(cfg.classroomId || ""),
    classroomName: String(cfg.classroomName || clsName || ""),
    calendarId: String(cfg.calendarId || ""),
    calendarName: String(cfg.calendarName || calName || ""),
    resolvedCalendarId: calId,
    resolvedCalendarName: calName,
    resolvedClassroomName: clsName,
    syncedRangeMin: timeMin,
    syncedRangeMax: timeMax,
    bridgeConfigured: true,
    syncMode,
    lastSyncedAt: nowIso,
    lastSyncSummary: summaryObj,
  };
  await admin.from("app_meta").upsert({
    key: "google_sync_config",
    value: nextCfg,
    updated_at: nowIso,
  });

  return {
    ok: true,
    trigger,
    syncMode,
    config: nextCfg,
    summary: summaryObj,
    resolvedClassroom: resolvedCls,
    resolvedCalendar: { id: calId, name: calName },
    // 将来の双方向編集（ChoirLog → Googleカレンダー書き戻しキュー）予約フィールド
    pendingCalendarEdits: [],
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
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

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch (_) {
    return jsonResp({ ok: false, error: "リクエストJSONが不正です" }, 400);
  }

  const mode = String(body.mode || "sync_calendar");
  const admin = createClient(supabaseUrl, serviceRoleKey);

  // 秘匿認証情報を app_secrets からサーバー内部でのみ取得（レスポンスやログには絶対に出さない）
  const { data: secretRows } = await admin
    .from("app_secrets")
    .select("key, value")
    .in("key", ["google_sync_bridge_url", "google_sync_bridge_token"]);

  const secretMap: Record<string, string> = {};
  (secretRows || []).forEach((r: { key: string; value: string }) => {
    secretMap[r.key] = String(r.value || "").trim();
  });
  const bridgeUrl = secretMap["google_sync_bridge_url"] || "";
  const bridgeToken = secretMap["google_sync_bridge_token"] || "";
  const activeSyncMode: "pull" | "push" | "" = bridgeUrl ? "pull" : (bridgeToken ? "push" : "");

  // ==========================================================================
  // A. 学校GASからの直接Pushエンドポイント（push_ping / push_events）
  //    シークレットトークン定数時間照合で認証（Webアプリ外部公開不要）
  // ==========================================================================
  if (mode === "push_ping" || mode === "push_events") {
    if (!bridgeToken || bridgeToken.length < 12) {
      return jsonResp({
        ok: false,
        code: "TOKEN_NOT_CONFIGURED",
        error: "ChoirLog側でシークレットトークン（12文字以上）が未登録です。顧問アカウントの「⚙️ 連携設定」から秘匿保存してください。",
      }, 401);
    }
    const providedToken = String(req.headers.get("x-sync-token") || body.token || "").trim();
    const tokenValid = await verifySecretTokenConstantTime(bridgeToken, providedToken);
    if (!tokenValid) {
      return jsonResp({
        ok: false,
        code: "UNAUTHORIZED",
        error: "シークレットトークンが一致しません。ChoirLog側の連携設定とGASの SYNC_SECRET_TOKEN が同じか確認してください。",
      }, 401);
    }

    const { data: metaRow } = await admin
      .from("app_meta")
      .select("value")
      .eq("key", "google_sync_config")
      .maybeSingle();

    const cfg: Record<string, unknown> = {
      ...DEFAULT_SYNC_CONFIG,
      ...((metaRow?.value && typeof metaRow.value === "object") ? metaRow.value : {}),
      bridgeConfigured: true,
      syncMode: activeSyncMode || "push",
    };

    if (mode === "push_ping" || mode === "push_events") {
      // 学校GASから送られたカレンダー・Classroom一覧を非公開領域（app_secrets）へ保存（顧問のプルダウン選択用）
      const hasCalCatalog = Array.isArray(body.availableCalendars);
      const hasClsCatalog = Array.isArray(body.availableClassrooms);
      if (hasCalCatalog || hasClsCatalog) {
        try {
          const cleanCals = (hasCalCatalog ? (body.availableCalendars as unknown[]) : [])
            .slice(0, 120)
            .map((c) => {
              const r = (c && typeof c === "object") ? c as Record<string, unknown> : {};
              return {
                id: String(r.id || "").trim().slice(0, 200),
                name: String(r.name || "").trim().slice(0, 200),
                timeZone: String(r.timeZone || "Asia/Tokyo").trim().slice(0, 64),
              };
            })
            .filter((c) => c.id && c.name);
          const cleanCourses = (hasClsCatalog ? (body.availableClassrooms as unknown[]) : [])
            .slice(0, 120)
            .map((c) => {
              const r = (c && typeof c === "object") ? c as Record<string, unknown> : {};
              return {
                id: String(r.id || "").trim().slice(0, 120),
                name: String(r.name || "").trim().slice(0, 200),
                section: String(r.section || "").trim().slice(0, 120),
                calendarId: String(r.calendarId || "").trim().slice(0, 200),
              };
            })
            .filter((c) => c.id && c.name);
          await admin.from("app_secrets").upsert({
            key: "google_sync_resource_catalog",
            value: JSON.stringify({
              updatedAt: new Date().toISOString(),
              classroomApiEnabled: Boolean(body.classroomApiEnabled),
              calendars: cleanCals,
              courses: cleanCourses,
            }),
            updated_at: new Date().toISOString(),
          });
        } catch (_) {}
      }
    }

    if (mode === "push_ping") {
      const ignorePast = cfg.ignorePastEvents !== false;
      const pendingEdits = await fetchPendingCalendarOutbox(admin, cfg);
      return jsonResp({
        ok: true,
        mode: "push_ping",
        classroomName: String(cfg.classroomName || DEFAULT_SYNC_CONFIG.classroomName),
        classroomId: String(cfg.classroomId || ""),
        calendarName: String(cfg.calendarName || DEFAULT_SYNC_CONFIG.calendarName),
        calendarId: String(cfg.calendarId || ""),
        ignorePastEvents: ignorePast,
        allowClassroomCalendarFallback: Boolean(cfg.allowClassroomCalendarFallback),
        enablePushBackToCalendar: cfg.enablePushBackToCalendar !== false,
        syncRangePastDays: ignorePast ? 0 : (Number(cfg.syncRangePastDays) || 90),
        syncRangeFutureDays: Number(cfg.syncRangeFutureDays) || 370,
        pendingCalendarEdits: pendingEdits,
      });
    }

    const timeMin = String(body.timeMin || "").trim();
    const timeMax = String(body.timeMax || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(timeMin) || !/^\d{4}-\d{2}-\d{2}$/.test(timeMax) || timeMin > timeMax) {
      return jsonResp({ ok: false, code: "INVALID_DATE_RANGE", error: "timeMin / timeMax の日付形式（YYYY-MM-DD）が不正です" }, 400);
    }

    const lockKey = "google_calendar_sync";
    const lockNowIso = new Date().toISOString();
    try {
      const { data: existingLock } = await admin
        .from("app_locks")
        .select("lock_key, expires_at")
        .eq("lock_key", lockKey)
        .maybeSingle();
      if (existingLock?.expires_at && Date.parse(existingLock.expires_at) > Date.now()) {
        return jsonResp({ ok: true, skipped: true, reason: "in_progress" });
      }
      await admin.from("app_locks").upsert({
        lock_key: lockKey,
        locked_by: "gas_push",
        locked_at: lockNowIso,
        expires_at: new Date(Date.now() + LOCK_TTL_MS).toISOString(),
      });
    } catch (_) {}

    try {
      const rawEvents = sanitizeIncomingEvents(body.events);
      const resolvedCal = (body.resolvedCalendar && typeof body.resolvedCalendar === "object")
        ? body.resolvedCalendar as { id?: string; name?: string }
        : { id: String(cfg.calendarId || ""), name: String(cfg.calendarName || "") };
      const resolvedCls = (body.resolvedClassroom && typeof body.resolvedClassroom === "object")
        ? body.resolvedClassroom as { id?: string; name?: string; calendarId?: string }
        : null;

      const calIdForApplied = String(resolvedCal.id || cfg.calendarId || cfg.calendarName || "default");
      const appliedInfo = await processAppliedCalendarEdits({
        admin,
        calId: calIdForApplied,
        appliedRaw: body.appliedEdits,
      });

      const result = await applyCalendarEventsDiff({
        admin,
        cfg,
        syncMode: activeSyncMode || "push",
        trigger: "gas_push",
        timeMin,
        timeMax,
        rawEvents,
        resolvedCal,
        resolvedCls,
        justPushedMap: appliedInfo.justPushedMap,
        appliedOutboxCount: appliedInfo.appliedCount,
      });
      return jsonResp(result);
    } catch (err) {
      console.error("[google-sync] push_events error:", (err as Error)?.message || "unknown");
      return jsonResp({
        ok: false,
        code: "SYNC_EXCEPTION",
        error: `カレンダーPush同期中にエラーが発生しました: ${(err as Error)?.message || "不明なエラー"}`,
      }, 500);
    } finally {
      try {
        await admin.from("app_locks").delete().eq("lock_key", lockKey);
      } catch (_) {}
    }
  }

  // ==========================================================================
  // B. ChoirLog アプリ画面からのリクエスト（ログインJWT必須）
  // ==========================================================================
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
  const { data: prof, error: profErr } = await admin
    .from("profiles")
    .select("id, nickname, role, sub_roles, member_status, is_approved, cohort")
    .eq("id", uid)
    .maybeSingle();

  if (profErr || !prof || !prof.is_approved) {
    return jsonResp({ ok: false, error: "承認済みメンバーのみ利用できます" }, 403);
  }

  const isRetired = String(prof.member_status || "active") === "retired";
  const subRoles = Array.isArray(prof.sub_roles) ? prof.sub_roles : [];
  const isAdvisor = !isRetired && prof.role === "advisor";
  const isStaffOrLeader = !isRetired && (
    prof.role === "advisor" ||
    prof.role === "trainer" ||
    prof.role === "conductor" ||
    (prof.role === "accompanist" && prof.cohort === null) ||
    subRoles.includes("president") ||
    subRoles.includes("vicePresident")
  );

  if (!activeSyncMode) {
    return jsonResp({
      ok: false,
      code: "NO_BRIDGE_CONFIGURED",
      error: "Google連携が未設定です。顧問アカウントで「⚙️ 連携設定」からシークレットトークン（または連携URL）を登録してください。",
    });
  }

  const { data: metaRow } = await admin
    .from("app_meta")
    .select("value")
    .eq("key", "google_sync_config")
    .maybeSingle();

  const cfg: Record<string, unknown> = {
    ...DEFAULT_SYNC_CONFIG,
    ...((metaRow?.value && typeof metaRow.value === "object") ? metaRow.value : {}),
    bridgeConfigured: true,
    syncMode: activeSyncMode,
  };

  // 1. 接続テスト / リソース一覧取得（顧問・運営幹部のみ）
  if (mode === "ping") {
    if (!isStaffOrLeader) {
      return jsonResp({ ok: false, error: "接続テストの権限がありません" }, 403);
    }
    if (activeSyncMode === "push") {
      const lastSum = (cfg.lastSyncSummary && typeof cfg.lastSyncSummary === "object")
        ? cfg.lastSyncSummary as Record<string, unknown>
        : {};
      return jsonResp({
        ok: true,
        syncMode: "push",
        lastSyncedAt: String(cfg.lastSyncedAt || ""),
        calendarName: String(cfg.calendarName || ""),
        classroomName: String(cfg.classroomName || ""),
        totalFetched: Number(lastSum.totalFetched) || 0,
      });
    }
    const resp = await fetchBridgeJson(bridgeUrl, { action: "ping", token: bridgeToken });
    if (!resp.ok) return jsonResp({ ok: false, code: resp.code || "PING_FAILED", error: resp.error || "接続テストに失敗しました" });
    return jsonResp({
      ok: true,
      syncMode: "pull",
      classroomApiEnabled: Boolean(resp.classroomApiEnabled),
      classroomCount: Number(resp.classroomCount) || 0,
      calendarCount: Number(resp.calendarCount) || 0,
      note: String(resp.note || ""),
    });
  }

  if (mode === "list_resources") {
    if (!isStaffOrLeader && !isAdvisor) {
      return jsonResp({ ok: false, error: "一覧取得の権限がありません" }, 403);
    }
    if (activeSyncMode === "push") {
      if (!isAdvisor) {
        return jsonResp({
          ok: false,
          code: "ADVISOR_ONLY",
          error: "学校アカウントのGoogleカレンダー一覧表示は顧問アカウント専用です。",
        }, 403);
      }
      const { data: catRow } = await admin
        .from("app_secrets")
        .select("value")
        .eq("key", "google_sync_resource_catalog")
        .maybeSingle();
      let parsedCat: Record<string, unknown> | null = null;
      try {
        parsedCat = catRow?.value ? JSON.parse(String(catRow.value)) : null;
      } catch (_) {
        parsedCat = null;
      }
      if (!parsedCat || (!Array.isArray(parsedCat.calendars) && !Array.isArray(parsedCat.courses))) {
        return jsonResp({
          ok: false,
          code: "PUSH_CATALOG_EMPTY",
          error: "まだ学校GASからカレンダー一覧が届いていません。学校GASスクリプトを最新版に更新して pushCalendarToChoirLog を1回実行すると一覧から選択できます。",
        });
      }
      return jsonResp({
        ok: true,
        syncMode: "push",
        catalogUpdatedAt: String(parsedCat.updatedAt || ""),
        classroomApiEnabled: Boolean(parsedCat.classroomApiEnabled),
        classroomNote: parsedCat.classroomApiEnabled ? "" : "Classroom API未有効（Googleカレンダー一覧から直接選択できます）",
        courses: Array.isArray(parsedCat.courses) ? parsedCat.courses : [],
        calendars: Array.isArray(parsedCat.calendars) ? parsedCat.calendars : [],
      });
    }
    const resp = await fetchBridgeJson(bridgeUrl, { action: "listResources", token: bridgeToken });
    if (!resp.ok) {
      return jsonResp({ ok: false, code: resp.code || "LIST_FAILED", error: resp.error || "一覧の取得に失敗しました" });
    }
    return jsonResp({
      ok: true,
      classroomApiEnabled: Boolean(resp.classroomApiEnabled),
      classroomNote: String(resp.classroomNote || ""),
      courses: Array.isArray(resp.courses) ? resp.courses : [],
      calendars: Array.isArray(resp.calendars) ? resp.calendars : [],
    });
  }

  // 2. カレンダー予定の差分同期（mode === 'sync_calendar'）
  if (mode !== "sync_calendar") {
    return jsonResp({ ok: false, error: "未対応のモードです" }, 400);
  }

  const trigger = String(body.trigger || "manual") === "auto" ? "auto" : "manual";
  if (trigger === "manual" && !isStaffOrLeader) {
    return jsonResp({ ok: false, error: "手動同期は顧問または運営幹部のみ実行できます" }, 403);
  }

  // Pushモード時は学校GASから定期送信されるため、アプリ側は最新のDB受信状態を返す
  if (activeSyncMode === "push") {
    if (trigger === "auto") {
      return jsonResp({ ok: true, skipped: true, reason: "push_mode_passive", syncMode: "push" });
    }
    const lastSum = (cfg.lastSyncSummary && typeof cfg.lastSyncSummary === "object")
      ? cfg.lastSyncSummary as Record<string, unknown>
      : {};
    const pendingEdits = await fetchPendingCalendarOutbox(admin, cfg);
    return jsonResp({
      ok: true,
      syncMode: "push",
      passiveRefresh: true,
      pendingOutboxCount: pendingEdits.length,
      config: cfg,
      summary: lastSum,
    });
  }

  if (trigger === "auto") {
    if (cfg.autoSyncOnOpen === false) {
      return jsonResp({ ok: true, skipped: true, reason: "auto_sync_disabled" });
    }
    const lastTs = cfg.lastSyncedAt ? Date.parse(String(cfg.lastSyncedAt)) : 0;
    if (lastTs > 0 && Date.now() - lastTs < AUTO_SYNC_COOLDOWN_MS) {
      return jsonResp({ ok: true, skipped: true, reason: "recent_sync", lastSyncedAt: cfg.lastSyncedAt });
    }
  }

  const lockKey = "google_calendar_sync";
  const nowIso = new Date().toISOString();
  try {
    const { data: existingLock } = await admin
      .from("app_locks")
      .select("lock_key, expires_at")
      .eq("lock_key", lockKey)
      .maybeSingle();
    if (existingLock?.expires_at && Date.parse(existingLock.expires_at) > Date.now()) {
      return jsonResp({ ok: true, skipped: true, reason: "in_progress" });
    }
    await admin.from("app_locks").upsert({
      lock_key: lockKey,
      locked_by: uid,
      locked_at: nowIso,
      expires_at: new Date(Date.now() + LOCK_TTL_MS).toISOString(),
    });
  } catch (_) {}

  try {
    const todayIso = getTodayJstIso();
    const reqFy = Number(body.fiscalYear) || 0;
    const ignorePast = cfg.ignorePastEvents !== false;
    let timeMin = ignorePast
      ? todayIso
      : offsetIsoDate(todayIso, -(Number(cfg.syncRangePastDays) || 90));
    let timeMax = offsetIsoDate(todayIso, Number(cfg.syncRangeFutureDays) || 370);

    if (reqFy >= 2000 && reqFy <= 2100) {
      const fyStart = `${reqFy}-04-01`;
      const fyEnd = `${reqFy + 1}-03-31`;
      if (!ignorePast && fyStart < timeMin) timeMin = fyStart;
      if (fyEnd > timeMax) timeMax = fyEnd;
    }

    const pendingEdits = await fetchPendingCalendarOutbox(admin, cfg);
    const gasResp = await fetchBridgeJson(bridgeUrl, {
      action: "fetchEvents",
      token: bridgeToken,
      classroomId: cfg.classroomId || "",
      classroomName: cfg.classroomName || "",
      calendarId: cfg.calendarId || "",
      calendarName: cfg.calendarName || "",
      allowClassroomCalendarFallback: Boolean(cfg.allowClassroomCalendarFallback),
      pendingCalendarEdits: pendingEdits,
      timeMin,
      timeMax,
    });

    if (!gasResp.ok) {
      return jsonResp({
        ok: false,
        code: gasResp.code || "FETCH_FAILED",
        error: gasResp.error || "Googleカレンダーの取得に失敗しました",
      });
    }

    const resolvedCal = (gasResp.resolvedCalendar && typeof gasResp.resolvedCalendar === "object")
      ? gasResp.resolvedCalendar as { id?: string; name?: string }
      : { id: String(cfg.calendarId || ""), name: String(cfg.calendarName || "") };
    const resolvedCls = (gasResp.resolvedClassroom && typeof gasResp.resolvedClassroom === "object")
      ? gasResp.resolvedClassroom as { id?: string; name?: string; calendarId?: string }
      : null;
    const rawEvents = sanitizeIncomingEvents(gasResp.events);
    const calIdForApplied = String(resolvedCal.id || cfg.calendarId || cfg.calendarName || "default");
    const appliedInfo = await processAppliedCalendarEdits({
      admin,
      calId: calIdForApplied,
      appliedRaw: gasResp.appliedEdits,
    });

    const result = await applyCalendarEventsDiff({
      admin,
      cfg,
      syncMode: "pull",
      trigger,
      timeMin,
      timeMax,
      rawEvents,
      resolvedCal,
      resolvedCls,
      justPushedMap: appliedInfo.justPushedMap,
      appliedOutboxCount: appliedInfo.appliedCount,
    });
    return jsonResp(result);
  } catch (err) {
    console.error("[google-sync] sync error:", (err as Error)?.message || "unknown");
    return jsonResp({
      ok: false,
      code: "SYNC_EXCEPTION",
      error: `カレンダー同期中にエラーが発生しました: ${(err as Error)?.message || "不明なエラー"}`,
    });
  } finally {
    try {
      await admin.from("app_locks").delete().eq("lock_key", lockKey);
    } catch (_) {}
  }
});

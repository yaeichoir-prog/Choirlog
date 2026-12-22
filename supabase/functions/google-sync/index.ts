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

const DEFAULT_SYNC_CONFIG = {
  classroomName: "R.8年度 合唱部",
  classroomId: "",
  calendarName: "R.8年度　合唱部 2026",
  calendarId: "",
  autoSyncOnOpen: true,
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
  return String(s || "").replace(/[\u3000\s]+/g, " ").trim().toLowerCase();
}

function inferEventTypeFromName(name: string): "competition" | "festival" | "concert" {
  const src = String(name || "");
  if (/(コンクール|コンテスト|高文連|Nコン|アンサンブル|大会|予選|本選)/i.test(src)) return "competition";
  if (/(合唱祭|フェスティバル|フェス|講評|音楽祭|交流会)/i.test(src)) return "festival";
  return "concert";
}

function classifyCalendarItem(title: string, isAllDay: boolean): "practice" | "event" | "off" | "other" {
  const t = String(title || "").trim();
  if (!t) return isAllDay ? "other" : "practice";

  // 1. 休み・OFF・テスト期間休み判定（「休み明け」「オフ明け」は除外）
  if (
    !/(休み明け|オフ明け)/i.test(t) &&
    /(練習休み|練習なし|部活休み|部活なし|活動なし|活動休止|休養日|臨時休|テスト休み|考査休み|テスト期間|考査期間|閉庁日|中止|\bOFF\b|オフ日|^OFF$|^オフ$|休み$)/i.test(t)
  ) {
    return "off";
  }

  // 2. 事務締切・提出のみ（練習でも本番でもない参考予定）
  if (isAllDay && /(締切|締め切り|提出|集金|回収|調査票)/.test(t) && !/(練習|部活|本番|大会|コンクール|演奏会|合唱祭)/.test(t)) {
    return "other";
  }

  // 3. 本番・ステージ行事判定（「〜練習」「〜リハ」「〜会議」は練習扱いに残す）
  if (
    /(コンクール|コンテスト|合唱祭|定期演奏会|定演|演奏会|コンサート|本番|大会|フェスティバル|音楽祭|文化祭|発表会|新入生歓迎|壮行会|訪問演奏|依頼演奏|予選|本選|アンサンブルコンテスト)/i.test(t) &&
    !/(練習|リハーサル|リハ\b|合わせ|対策|会議|ミーティング|係会|打合せ|打ち合わせ|準備日)/.test(t)
  ) {
    return "event";
  }

  // 4. それ以外の部活カレンダー予定は練習予定として扱う
  return "practice";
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
  return /^(部活|部活動|合唱部|合唱練習|練習|通常練習|放課後練習|全体練習|朝練|午後練)$/.test(clean);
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
  const kindLabel: Record<string, string> = { practice: "部活練習", event: "本番・行事", off: "休み(OFF)", other: "その他" };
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
}) {
  const { admin, cfg, syncMode, trigger, timeMin, timeMax, rawEvents, resolvedCal, resolvedCls } = params;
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
  const eventUpserts = new Map<string, Record<string, unknown>>();

  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  let deletedDetectedCount = 0;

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

    const itemKind = classifyCalendarItem(ev.title, Boolean(ev.isAllDay));
    const hash = buildContentHash(ev, itemKind);
    const isNew = !prev;
    const isChanged = Boolean(prev && (String(prev.content_hash || "") !== hash || prevState === "calendar_deleted"));

    let linkedPlanDate: string | null = prev?.linked_plan_date ? String(prev.linked_plan_date).slice(0, 10) : null;
    let linkedEventId = String(prev?.linked_event_id || "");
    let changeSummary = String(prev?.change_summary || "");
    let nextState = prevState || "synced";

    if (isNew) {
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

    // ChoirLog 本体テーブル（daily_plans / choir_events）への安全な非破壊反映
    if (itemKind === "event") {
      const matchedVenueId = matchVenueId(ev.location || "");
      let targetEv = linkedEventId
        ? choirEvents.find((x) => String(x.id) === linkedEventId) || null
        : null;

      if (!targetEv) {
        const evKey = normalizeNameKey(ev.title);
        targetEv = choirEvents.find((x) => {
          if (String(x.date || "").slice(0, 10) !== ev.targetDate) return false;
          const xk = normalizeNameKey(String(x.name || ""));
          return xk === evKey || (xk.length >= 3 && evKey.length >= 3 && (xk.includes(evKey) || evKey.includes(xk)));
        }) || null;
      }

      if (!targetEv) {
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
        linkedEventId = String(targetEv.id);
        if (isChanged) {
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
    } else if (itemKind === "practice" || itemKind === "off") {
      const existingPlan = planUpserts.get(ev.targetDate) || planMap.get(ev.targetDate) || null;
      const defWin = getDefaultPracticeWindow(ev.targetDate);
      const pStart = (!ev.isAllDay && ev.startTime) ? ev.startTime : defWin.start;
      const pEnd = (!ev.isAllDay && ev.endTime) ? ev.endTime : defWin.end;
      const matchedVenueId = matchVenueId(ev.location || "");
      const calNote = `[Googleカレンダー連携] ${ev.title}${ev.location ? `（@${ev.location}）` : ""}`.trim();

      if (!existingPlan) {
        const newPlan: Record<string, unknown> = {
          date: ev.targetDate,
          status: "approved",
          updated_by: "Googleカレンダー連携",
          practice_start: pStart,
          practice_end: pEnd,
          goal: itemKind === "off"
            ? normalizeOffPlanGoal(ev.title)
            : (isGenericPracticeTitle(ev.title) ? "" : ev.title),
          source_note: calNote,
          timetable: [],
          part_plans: {},
          venue_id: matchedVenueId || null,
          updated_at: nowIso,
        };
        planMap.set(ev.targetDate, newPlan);
        planUpserts.set(ev.targetDate, newPlan);
        linkedPlanDate = ev.targetDate;
      } else {
        linkedPlanDate = ev.targetDate;
        if (isChanged) {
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
            const patched: Record<string, unknown> = {
              ...existingPlan,
              practice_start: (!ev.isAllDay && ev.startTime) ? ev.startTime : existingPlan.practice_start,
              practice_end: (!ev.isAllDay && ev.endTime) ? ev.endTime : existingPlan.practice_end,
              goal: (isAutoOffGoal || !prevGoal.trim())
                ? (isGenericPracticeTitle(ev.title) ? "" : ev.title)
                : prevGoal,
              source_note: calNote,
              venue_id: existingPlan.venue_id || matchedVenueId || null,
              updated_at: nowIso,
            };
            planMap.set(ev.targetDate, patched);
            planUpserts.set(ev.targetDate, patched);
          }
        }
      }
    }

    if (isNew || isChanged || String(prev?.calendar_name || "") !== calName) {
      syncUpserts.push({
        id: itemId,
        calendar_id: calId,
        calendar_name: calName,
        classroom_id: clsId,
        classroom_name: clsName,
        gcal_event_id: ev.gcalEventId,
        target_date: ev.targetDate,
        item_kind: itemKind,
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

  // カレンダー側で削除された予定を検知（勝手に消さず calendar_deleted にして確認可能にする）
  for (const [id, prev] of prevSyncMap.entries()) {
    if (seenIds.has(id)) continue;
    const st = String(prev.sync_state || "synced");
    if (st === "ignored" || st === "unlinked" || st === "calendar_deleted") continue;
    deletedDetectedCount++;
    syncUpserts.push({
      ...prev,
      sync_state: "calendar_deleted",
      change_summary: "Googleカレンダー側で予定が削除されました（ChoirLog側の予定は保持されています）",
      updated_at: nowIso,
    });
  }

  // DB一括書き込み（チャンク分割）
  const eventRows = [...eventUpserts.values()];
  for (let i = 0; i < eventRows.length; i += 100) {
    const { error } = await admin.from("choir_events").upsert(eventRows.slice(i, i + 100));
    if (error) throw new Error(`本番予定の反映エラー: ${error.message}`);
  }

  const planRows = [...planUpserts.values()];
  for (let i = 0; i < planRows.length; i += 150) {
    const { error } = await admin.from("daily_plans").upsert(planRows.slice(i, i + 150));
    if (error) throw new Error(`練習計画の反映エラー: ${error.message}`);
  }

  for (let i = 0; i < syncUpserts.length; i += 200) {
    const { error } = await admin.from("calendar_sync_items").upsert(syncUpserts.slice(i, i + 200));
    if (error) throw new Error(`同期履歴の保存エラー: ${error.message}`);
  }

  const summaryObj = {
    added: addedCount,
    updated: updatedCount,
    deletedDetected: deletedDetectedCount,
    unchanged: unchangedCount,
    totalFetched: rawEvents.length,
  };
  const nextCfg = {
    ...cfg,
    classroomId: clsId || String(cfg.classroomId || ""),
    classroomName: clsName || String(cfg.classroomName || ""),
    calendarId: calId || String(cfg.calendarId || ""),
    calendarName: calName || String(cfg.calendarName || ""),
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

    if (mode === "push_ping") {
      return jsonResp({
        ok: true,
        mode: "push_ping",
        classroomName: String(cfg.classroomName || DEFAULT_SYNC_CONFIG.classroomName),
        classroomId: String(cfg.classroomId || ""),
        calendarName: String(cfg.calendarName || DEFAULT_SYNC_CONFIG.calendarName),
        calendarId: String(cfg.calendarId || ""),
        syncRangePastDays: Number(cfg.syncRangePastDays) || 90,
        syncRangeFutureDays: Number(cfg.syncRangeFutureDays) || 370,
        pendingCalendarEdits: [],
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
      return jsonResp({
        ok: false,
        code: "PUSH_MODE_NO_PULL_LIST",
        error: "学校GAS自動送信（Push）モードでは、カレンダー名を入力して保存すると学校GAS側が自動でカレンダーを特定して送信します。",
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
    return jsonResp({
      ok: true,
      syncMode: "push",
      passiveRefresh: true,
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
    let timeMin = offsetIsoDate(todayIso, -(Number(cfg.syncRangePastDays) || 90));
    let timeMax = offsetIsoDate(todayIso, Number(cfg.syncRangeFutureDays) || 370);

    if (reqFy >= 2000 && reqFy <= 2100) {
      const fyStart = `${reqFy}-04-01`;
      const fyEnd = `${reqFy + 1}-03-31`;
      if (fyStart < timeMin) timeMin = fyStart;
      if (fyEnd > timeMax) timeMax = fyEnd;
    }

    const gasResp = await fetchBridgeJson(bridgeUrl, {
      action: "fetchEvents",
      token: bridgeToken,
      classroomId: cfg.classroomId || "",
      classroomName: cfg.classroomName || "",
      calendarId: cfg.calendarId || "",
      calendarName: cfg.calendarName || "",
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

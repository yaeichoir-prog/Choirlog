import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

async function fetchUrlMetadata(rawUrl: string): Promise<string> {
  const u = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(u)) return "";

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
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: "application/json",
      },
    }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "POSTリクエストのみ対応しています" }, 405);
  }

  try {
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
      .select("id, role, is_approved")
      .eq("id", userData.user.id)
      .maybeSingle();

    const body = await req.json().catch(() => ({}));
    const allowedRoles = ["advisor", "trainer", "accompanist", "exercise", "conductor"];
    // split_memo（つぶやき自動分割）は承認済みの全メンバーが利用可
    const roleOk = body?.mode === "split_memo" || allowedRoles.includes(prof?.role);
    if (profErr || !prof?.is_approved || !roleOk) {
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
- content は元のニュアンスや語尾を変えず、そのまま残す。
- goal_text: 各メモを「今後の目標」として使える短い一文（例：「〜に気を付ける」「〜を意識する」）に言い換える。意味を変えず、元の文に無い情報は足さない。
- group: 練習課題としての短いグループ名（10文字程度。例：「語尾の処理」「ブレス位置」）。既存グループ（${groupList.join("、") || "なし"}）に近い内容なら必ず既存名をそのまま使い、無ければ新しい名前を付ける。連絡事項などで課題にならない場合は空文字。

【出力例】
入力：「10小節 「うなずけば」の「ば」の処理\n12小節 「かぜが」の「が」の処理\nとにかく語尾やフレーズ終わりの処理を常に意識する」
出力：[{"measure":10,"content":"「うなずけば」の「ば」の処理","tags":["言葉","表現"],"goal_text":"「うなずけば」の「ば」の処理に気を付ける","group":"語尾の処理"},{"measure":12,"content":"「かぜが」の「が」の処理","tags":["言葉","表現"],"goal_text":"「かぜが」の「が」の処理に気を付ける","group":"語尾の処理"},{"measure":null,"content":"とにかく語尾やフレーズ終わりの処理を常に意識する","tags":["言葉","表現"],"goal_text":"語尾やフレーズ終わりの処理を常に意識する","group":"語尾の処理"}]

【入力】
${text}`;
      let mRes = await callGeminiModel(apiKey, "gemini-3.8-flash", memoPrompt);
      if (!mRes.ok) mRes = await callGeminiModel(apiKey, "gemini-flash-latest", memoPrompt);
      if (!mRes.ok) {
        return jsonResp({ ok: false, error: `Gemini API呼び出しエラー: ${mRes.data?.error?.message || mRes.status}` });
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
          goal_text: String(it?.goal_text || "").trim().slice(0, 200),
          group: String(it?.group || "").trim().slice(0, 30),
        };
      }).filter((it: { content: string }) => it.content).slice(0, 20);
      if (!items.length) return jsonResp({ ok: false, error: "AI分割結果を解釈できませんでした" });
      return jsonResp({ ok: true, items });
    }

    if (body?.mode === "ping") {
      const pingRes = await callGeminiModel(
        apiKey,
        "gemini-3.8-flash",
        '{"ping":"ok"} とだけJSONで返してください。',
      );
      if (!pingRes.ok) {
        const fallback = await callGeminiModel(
          apiKey,
          "gemini-flash-latest",
          '{"ping":"ok"} とだけJSONで返してください。',
        );
        if (!fallback.ok) {
          const msg = pingRes.data?.error?.message || fallback.data?.error?.message || `HTTP ${pingRes.status}`;
          return jsonResp({ ok: false, error: `Gemini API接続エラー: ${msg}` });
        }
      }
      return jsonResp({ ok: true, message: "Gemini APIへの接続を確認しました" });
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

    let gemRes = await callGeminiModel(apiKey, "gemini-3.8-flash", prompt);
    if (!gemRes.ok) {
      gemRes = await callGeminiModel(apiKey, "gemini-flash-latest", prompt);
    }
    if (!gemRes.ok) {
      const errMsg = gemRes.data?.error?.message || `HTTP ${gemRes.status}`;
      return jsonResp({ ok: false, error: `Gemini API呼び出しエラー: ${errMsg}` });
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
    return jsonResp({
      ok: false,
      error: `サーバー処理エラー: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

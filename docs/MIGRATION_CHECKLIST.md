# ChoirLog 合唱部専用アカウント環境 移行チェックリスト

対象アカウント: `Yaeichoir@gmail.com`  
新 Supabase URL: `https://hcqthvfcmbhyrhqacqwx.supabase.co`

---

## 1. 新 Supabase データベース構築（SQL Editor）
- [ ] 新 Supabase Dashboard → **SQL Editor** を開く
- [ ] `docs/supabase_setup.sql` の全文を貼り付けて **Run** を実行する（16テーブル・14インデックス・10 RPC関数・全RLSポリシー・Realtime 11テーブル・初期合言葉が作成されます）
  - ※末尾の初期合言葉（`choir2026` / `staff2026` / `advisor2026`）は実行前に変更するか、手順5の顧問ログイン後にアプリ内から必ず変更してください
- [ ] `docs/supabase_seed_data.sql` の全文を貼り付けて **Run** を実行する（楽曲DB 147曲・発声カタログ10件・曲・イベント・ライブラリ等の初期データを移行）
  - ※通常のレコードとして登録されるため、移行後もアプリ上で自由に編集・削除できます
- [ ] ※Storage バケットの作成は **不要** です（録音は Google Drive GAS 連携＋端末ローカル／IndexedDB保存）

## 2. 新 Supabase Auth 設定
- [ ] **Authentication → Providers → Email**:
  - `Enable Email provider` が **ON** であること
  - メール確認なしで部員が即時登録する運用の場合は `Confirm email` を **OFF** にする
- [ ] **Authentication → URL Configuration**:
  - `Site URL` を新 GitHub Pages URL（例: `https://<新アカウント/Org名>.github.io/choirlog_v1/`）へ設定
  - `Redirect URLs` にも同URLを追加
- [ ] （任意）パスワード保護を強化したい場合は **Leaked Password Protection** を有効化

## 3. Edge Function（`gemini-assist`）のデプロイ
発声ライブラリの Gemini AI 自動補完を使うために必須です。
- [ ] 新 Supabase Dashboard → **Edge Functions** → **Deploy a new function**（または CLI）で作成
  - Function 名（slug）: `gemini-assist`
  - ソースコード: リポジトリ内 `supabase/functions/gemini-assist/index.ts` の全文を貼り付け
- [ ] デプロイ後、Function の詳細設定で **Verify JWT（Enforce JWT Verification）を OFF** にする
  - ※関数内部で `supabaseAdmin.auth.getUser(jwt)` による認証・役職チェックを行っているため、旧環境と同じ `verify_jwt: false` に揃えます

## 4. GitHub リポジトリ移管・Pages・Actions Secrets 設定
- [ ] コード変更をコミット・プッシュする
- [ ] GitHub リポジトリを合唱部専用アカウント（または Organization）へ移管（Transfer）または新規作成して push
- [ ] **Settings → Pages**: `Deploy from a branch` / `main` / `/ (root)` が有効であることを確認
- [ ] **Settings → Secrets and variables → Actions** に以下2件を登録:
  - `SUPABASE_URL`: `https://hcqthvfcmbhyrhqacqwx.supabase.co`
  - `SUPABASE_ANON_KEY`: 新 Supabase の anon public key（`eyJ...`）
- [ ] **Actions → ChoirLog Supabase Keep-Alive → Run workflow** を手動実行し、`✅ Supabase Keep-Alive succeeded!` となることを確認

## 5. 初回ログイン・顧問初期設定・Gemini APIキー登録
- [ ] 新 GitHub Pages URL を開く
  - ※過去にテストした端末でログイン画面の接続先を手動変更していた場合は、ブラウザのサイトデータ（`localStorage` の `choirlog_sb_url` / `choirlog_sb_anon_key`）を削除してから開いてください
- [ ] 顧問アカウントを新規登録（区分: 顧問、合言葉: SQLで設定した `advisor_passcode`）
- [ ] サイドバー **「🔑 合言葉管理」** を開き、部員用・指導伴奏スタッフ用・顧問用の3段階合言葉を本番用へ変更
- [ ] サイドバー **「🤖 Gemini AI 設定」** を開き、新 Gemini APIキーを登録して **接続テスト** を実行
  - ⚠️ `gemini-assist` は Google AI Studio REST API（`generativelanguage.googleapis.com`）を呼び出します。もしキー形式エラーが出る場合は、合唱部アカウントの Google AI Studio（`aistudio.google.com`）で `AIza...` 形式のキーを発行して再登録してください
- [ ] （Google Drive 録音連携を使う場合）サイドバー **「☁️ 録音保存先設定」** に合唱部 Google Drive 側の GAS WebアプリURLを登録

## 6. 動作確認チェックリスト
- [ ] 顧問アカウントおよびテスト部員アカウントで新規登録・ログイン・ログアウトができる
- [ ] 楽曲データベース（147曲）が表示され、検索・編集・削除ができる
- [ ] 練習計画・発声メニューを作成・保存し、顧問アカウントから承認できる
- [ ] つぶやき投稿が別タブ／別端末へリアルタイム（Realtime）反映される
- [ ] 発声ライブラリで「🤖 Gemini AI アシスト」を実行し、説明文とタグが自動提案される
- [ ] GitHub Actions `ChoirLog Supabase Keep-Alive` の手動実行が成功する

## 7. 移行完了後の旧環境クリーンアップ（安定稼働後）
- [ ] 旧 Supabase プロジェクト（`vwjwrdavreykrfazbpsr`）の停止または削除
- [ ] 旧 GitHub リポジトリの GitHub Pages 無効化／アーカイブ
- [ ] 個人アカウント側の旧 Gemini APIキーの削除・無効化

## 8. スキーマ変更・トリガー更新時のデプロイ順序ルール（再発防止）
新カラム・新テーブル・新RPCを参照するフロントエンド変更やDBトリガー変更を行う際は、必ず以下の順序を守ってください。
1. **DBマイグレーション先行適用**: フロントエンド（`git push` / GitHub Pages）や Edge Function をデプロイする**前**に、本番 Supabase（`hcqthvfcmbhyrhqacqwx`）の SQL Editor で `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 等のマイグレーションを実行し、末尾で必ず `NOTIFY pgrst, 'reload schema';` を実行する。
2. **スキーマ反映確認**: `information_schema.columns` / `pg_indexes` 等で追加カラム・インデックスが存在することを確認してから、フロントエンドまたは参照側トリガーを反映する。
3. **副作用トリガーのベストエフォート原則**: 通知作成（`notify_on_memo_insert` 等）のような副次的処理を行う `AFTER INSERT/UPDATE` トリガーでは、内部を `BEGIN ... EXCEPTION WHEN OTHERS THEN RAISE WARNING ...; END;` で保護し、万が一通知側でスキーマ未反映やエラーが起きても本体の投稿・保存トランザクションをロールバックさせない。

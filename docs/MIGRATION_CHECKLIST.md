# ChoirLog 合唱部専用アカウント環境 構築・運用・マイグレーション手順書

対象アカウント: `<club-account@example.com>`  
本番 Supabase Project ID: `hcqthvfcmbhyrhqacqwx` (`https://hcqthvfcmbhyrhqacqwx.supabase.co`)

---

## 1. データベースマイグレーション体系（v20.65〜）
- **正規マイグレーション**: `supabase/migrations/` にタイムスタンプ順で格納
  - `20261211000000_baseline_setup.sql`: 初期テーブル・基本RLS・RPC構築ベースライン
  - `20261223010000_v20_63_quick_wins.sql`: Phase 1〜2 Quick Wins
  - `20261223020000_v20_64_phase3_1_security_privacy.sql`: Phase 3-1 権限・プライバシー秘匿
  - `20261223030000_v20_64_phase3_2_integrity_atomic.sql`: Phase 3-2 整合性・アトミックRPC
  - `20261223040000_v20_64_phase3_4_member_tasks.sql`: Phase 3-4 自パート課題完了RPC
  - `20261223050000_v20_65_phase4_foundation.sql`: Phase 4 足腰強化（合言葉bcrypt化＆ロックアウト・`notification_reads` 分離・Muse期限＆リース・事務タスク逆算オフセット同期・楽曲完全削除の顧問限定化・ログ自動削除）
- **適用済み履歴**: v19.10〜v20.62 の過去マイグレーションは `docs/archive/` に整理保管済

## 2. Edge Functions（全4関数・すべて `--no-verify-jwt`）
旧 `gemini-assist` は廃止され、AI/分析連携は `muse-api` に完全一本化、Googleカレンダー同期は GAS Push 方式の `google-sync` に一本化されています。

```powershell
npx supabase functions deploy send-push --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt
npx supabase functions deploy muse-api --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt
npx supabase functions deploy google-sync --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt
npx supabase functions deploy drive-upload --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt
```
- ※各関数とも内部で JWT 検証（`auth.getUser()`）、SHA-256 ハッシュ/定数時間トークン照合（Muse / GAS Push / `x-cron-secret`）を実施するため、ゲートウェイの `verify_jwt` は `false` に設定します。

## 3. GitHub リポジトリ・Pages・Actions Secrets 設定
- **Settings → Pages**: `Deploy from a branch` / `main` / `/ (root)`
- **Settings → Secrets and variables → Actions**:
  - `SUPABASE_URL`: `https://hcqthvfcmbhyrhqacqwx.supabase.co`
  - `SUPABASE_ANON_KEY`: Supabase anon public key
  - `SUPABASE_SERVICE_ROLE_KEY`: Nightly Muse 起票バッチ（`daily-consolidate.yml`）用
  - `SUPABASE_DB_URL`: 週次暗号化DBバックアップ（`weekly-db-backup.yml`）用の Postgres 接続URL（Session Pooler URI）
  - `BACKUP_PASSPHRASE`: 週次DBバックアップの AES-256 GPG 暗号化パスフレーズ（20文字以上推奨）
- **自動テスト / CI**: `push` / `pull_request` 時に `.github/workflows/ci.yml`（`npm test`）が自動実行され、純粋関数単体テスト・全JS構文・HTML重複ID・SWキャッシュ整合・Tailwind未定義クラスを検証します。

## 4. 顧問初期設定・セキュリティ運用
- **🔑 合言葉管理（bcryptハッシュ保管）**:
  - 合言葉は `app_secrets` 内に平文保存されず、bcryptハッシュ（`*_passcode_hash`）としてのみ保管されます（部員用6文字以上、指導スタッフ・顧問用8文字以上、区分間の同一合言葉禁止）。
  - 連続5回失敗すると15分間ロックアウトされ、`security_audit_logs` に監査記録されます。
- **🕊️ Muse連携トークン**:
  - `muse_tokens` には有効期限（90日 / 180日［標準］ / 365日）が設定され、期限切れトークンは自動的に `401 token_expired` で拒否されます。
- **☁️ 録音・予定表アップロード（Google Drive GAS）**:
  - GAS URL はクライアントへ露出せず `drive-upload` Edge Function 経由で安全に中継されます（`docs/drive_upload_gas.gs`）。
- **📅 Googleカレンダー同期（学校GAS Push方式）**:
  - `docs/google_classroom_calendar_gas.gs` から `google-sync` (`push_events`) へシークレットトークン認証で定期送信します（GAS Webアプリの外部全員公開は不要）。

## 5. スキーマ変更・トリガー更新時のデプロイ順序ルール（厳守）
1. **DBマイグレーション先行適用**: フロントエンド（`git push`）や Edge Function をデプロイする**前**に、本番 Supabase SQL Editor で `supabase/migrations/` の新規SQLを番号順に実行し、末尾で `NOTIFY pgrst, 'reload schema';` を実行する。
2. **Edge Functions デプロイ**: 変更のある Edge Functions をデプロイする。
3. **ローカル自動検証＆フロントエンド公開**: `npm test` が全件 PASS していることを確認してから `git commit` / `git push` で GitHub Pages へ反映する。
4. **副作用トリガーのベストエフォート原則**: 通知・Push起動などの `AFTER INSERT/UPDATE` トリガーは内部を `BEGIN ... EXCEPTION WHEN OTHERS THEN RAISE WARNING ...; END;` で保護し、本体の保存トランザクションを巻き込まない。

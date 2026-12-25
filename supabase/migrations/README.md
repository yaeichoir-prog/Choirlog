# ChoirLog Supabase Migrations

このディレクトリは ChoirLog（本番プロジェクト `hcqthvfcmbhyrhqacqwx`）の順序付きDBマイグレーションを管理します。

## 適用順序（v20.62 稼働中の本番DBへの差分適用）

必ずフロントエンド（GitHub Pages `git push`）および Edge Functions 再デプロイより**前**に、以下の番号順で Supabase SQL Editor（または `supabase db push`）にて実行してください。

1. `20261223010000_v20_63_quick_wins.sql`（Quick Wins Phase 1〜2：平文初期合言葉除去・インデックス・RLS微調整）
2. `20261223020000_v20_64_phase3_1_security_privacy.sql`（Phase 3-1：権限・欠席理由/メール秘匿・Drive Edge連携基盤）
3. `20261223030000_v20_64_phase3_2_integrity_atomic.sql`（Phase 3-2：アトミックRPC・整合性・冪等化）
4. `20261223040000_v20_64_phase3_4_member_tasks.sql`（Phase 3-4：自パート音楽課題の完了切替RPC）
5. `20261223050000_v20_65_phase4_foundation.sql`（Phase 4：合言葉bcryptハッシュ化＆ロックアウト・`notification_reads` 分離・Museトークン有効期限＆リース・事務タスク逆算オフセット同期・楽曲完全削除の顧問限定化・運用ログ30日自動削除）
6. `20261225010000_v20_70_sub_milestones.sql`（v20.70：親マイルストーン最大3枠＋小マイルストーン階層用の `milestones.parent_id` 自己参照FK・制約・インデックス追加）

## 構成メモ
- `20261211000000_baseline_setup.sql`: 初期構築ベースライン（`docs/supabase_setup.sql` と同一）。
- v19.10〜v20.62 の適用済み旧単発SQLはすべて `docs/archive/` に保管されています。

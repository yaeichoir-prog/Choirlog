# ChoirLog Supabase Migrations

このディレクトリは ChoirLog（本番プロジェクト `hcqthvfcmbhyrhqacqwx`）の順序付きDBマイグレーションを管理します。

## 適用順序（番号順・冪等適用）

必ずフロントエンド（GitHub Pages `git push`）および Edge Functions 再デプロイより**前**に、以下の番号順で Supabase SQL Editor（または `supabase db push`）にて実行してください。

1. `20261223010000_v20_63_quick_wins.sql`（Quick Wins Phase 1〜2：合言葉検証・自己昇格防止）
2. `20261223020000_v20_64_phase3_1_security_privacy.sql`（Phase 3-1：権限・欠席理由/メール秘匿・Drive Edge連携基盤）
3. `20261223030000_v20_64_phase3_2_integrity_atomic.sql`（Phase 3-2：アトミックRPC・整合性・冪等化）
4. `20261223040000_v20_64_phase3_4_member_tasks.sql`（Phase 3-4：自パート音楽課題の完了切替RPC）
5. `20261223050000_v20_65_phase4_foundation.sql`（Phase 4：合言葉bcryptハッシュ化＆ロックアウト・`notification_reads` 分離・Museトークン有効期限＆リース・事務タスク逆算オフセット同期・楽曲完全削除の顧問限定化・運用ログ30日自動削除）
6. `20261225010000_v20_70_sub_milestones.sql`（v20.70：親マイルストーン最大3枠＋小マイルストーン階層用の `milestones.parent_id` 追加）
7. `20261225020000_v20_80_schedule_roster_gcal.sql`（v20.80：カレンダー宣伝再分類・顧問専用メンバー削除RPC・当日進行チェックRPC）
8. `20261225030000_v20_81_fix_reclassify_orphan_plans.sql`（v20.81：誤分類で孤立した自動生成 `daily_plans` 整理）
9. `20261226010000_v20_82_fix_advisor_delete_rpc.sql`（v20.82：顧問専用メンバー削除RPCの参照修正）
10. `20261228010000_security_phase1_anon_and_urgent_fixes.sql`（セキュリティPhase 1：`anon`遮断・緊急修正）
11. `20261228020000_security_phase2_rls_and_storage.sql`（セキュリティPhase 2：全テーブルRLS確認・`is_advisor()`強化・`profiles`自己昇格防止・`memos`顧問専用強制・`event-schedules`非公開化）
12. `20261228030000_security_phase3_privacy_lifecycle.sql`（セキュリティPhase 3：`retired`閲覧制限・欠席理由パージRPC）
13. `20261230010000_v20_117_admin_task_advisor_only.sql`（v20.117：事務タスク「顧問のみ表示」列・RLS・保護トリガー・安全取得/切替RPC）
14. `20261230020000_v20_119_admin_task_advisor_hardening.sql`（v20.119：サブタスク/コメントRPCの顧問専用ガード＆コメント通知復元）
15. `20261230030000_v20_120_sync_admin_tasks_advisor_fix.sql`（v20.120：`sync_admin_tasks_for_event_date_atomic` 顧問専用保護）
16. `20261230040000_add_accounting.sql`（v20.120：顧問専用マルチ会計管理テーブル＆非公開Storage `accounting_receipts`）
17. `20261230050000_v20_121_visibility_hardening.sql`（v20.121：年間指導計画・当日予定・AI提案下書きの可視性厳格化）
18. `20261230060000_v20_122_advisor_office_and_accounting.sql`（v20.122：顧問事務・文書作成テーブル＆会計連携拡張）
19. `20261230070000_v20_130_lecturer_names.sql`（v20.130：講師氏名候補 `advisor_office_settings.lecturer_names` 追加）
20. `20261230080000_v20_131_lecturer_calendar_link.sql`（v20.131：`profiles.calendar_mark`・`lecturer_profiles`・`calendar_outbox` `'lecturer'` 拡張）
21. `20261230090000_v20_133_muse_advisor_only_guard.sql`（v20.133：`app_meta` 顧問専用テンプレート分離＆`request_muse_template_update` 保護強化）
22. `20261231010000_v20_134_phase0_security_hardening.sql`（v20.134：Phase 0 総合セキュリティ強化・`retired`除外正本化・最後の顧問保護・`admin_tasks`サブタスク直接露出遮断・承認改ざん防止RPC/トリガー・JST既定値・`calendar_outbox`/`muse_requests`/`app_locks`補助スキーマ）
23. `20261231020000_v20_135_phase1_integrity_and_rpcs.sql`（v20.135：Phase 1 データ整合・発声/ライブラリRLS整合・会計年度締め保護/整合トリガー・会計作成/証憑振直RPC・Museテンプレ承認RPC・`calendar_sync_items` RLS・`venues` FK `ON DELETE SET NULL` 保証）
24. `20261231030000_v20_141_parent_assembly_doc_type.sql`（v20.141：`advisor_documents.doc_type` に `'parent_assembly'` 追加）
25. `20261231040000_v20_143_event_ops_templates.sql`（v20.143：`event_operation_packs`・顧問限定 `event_advisor_secrets` 新設、`admin_tasks` サブタスクの `accounting_meta` 非顧問遮断＆提出物ステータス/時刻更新対応）
26. `20261231050000_v20_144_kobunren_and_club_trial.sql`（v20.144：高文連合唱スコア/順位/順位点・講評PDF/曲別振り返り拡張、部活動体験パック・人数顧問保護トリガー、`checklist` 更新＆未完了のみ期限再計算対応）
27. `20261231060000_v20_145_audit_fixes.sql`（v20.145：`guard_event_operation_packs_fields` の `pack_type` 変更バイパス防止・`ncon_box_recording_url` 除去、`save_admin_task_atomic` の `checklist`/`doc_status`/`ref_url` 消失防止）
28. `20261231070000_v20_147_template_review_and_muse_auth.sql`（v20.147：テンプレ見直し機能修正・二重承認防止・提案到着通知・混在親タスク保護）
29. `20261231080000_v20_148_step_a_db_security_fixes.sql`（v20.148：Step A-後半 DBセキュリティ・整合性修正10項目［`classroom_keywords` 復元・`save_admin_task_atomic` 明示更新保護・`app.choirlog_date_sync` 復元・`has_advisor_only_subtasks` 強化・`admin_tasks_update`/`event_operation_packs_delete` 顧問限定化・`choir_events` 削除保護・`enqueue_muse_task_request` 列修正・旧テーブル閉鎖・`is_active_approved_member()` 統一］）
30. `20261231090000_v20_151_step_c_indexes_purge_and_guards.sql`（v20.151：Step C パフォーマンスインデックス14本追加・`cleanup_old_operational_logs()` 自動パージ拡張［`notifications` 180日超/`security_audit_logs` 365日超］・全通知トリガーの `EXCEPTION WHEN OTHERS` ベストエフォート保護・全 `public` ユーザー定義関数 `search_path = public, pg_temp` 統一）
31. `20261231100000_v20_152_repertoire_suite_and_history.sql`（v20.152：楽曲DB `repertoire_items` に `suite_name` / `suite_order` / `performance_history` カラムを追加し、既存全レコードから組曲・曲順・演奏/コンクール実績を自動分離バックフィル）
32. `20270101010000_v20_155_accounting_books_and_wallets.sql`（v20.155：`accounting_books.book_type` CHECK制約に `student_council` / `student_council_lecturer` / `student_council_concert` / `cultural_festival` を追加）
33. `20270101020000_v20_158_accounting_vouchers.sql`（v20.158：`advisor_documents.doc_type` CHECK制約へ `voucher_7` / `voucher_8` / `voucher_8_2` / `voucher_5` を追加）
34. `20270101030000_v20_162_profiles_class_seat_and_roster_link.sql`（v20.162：`profiles` に `class_no` / `seat_no` 追加、`activate_member_profile` 拡張）
35. `20270101040000_v20_163_parent_club_fee_doc.sql`（v20.163：`advisor_office_settings` に `parent_assoc_chair` / `parent_assoc_bank` 追加、`advisor_documents.doc_type` CHECK制約へ `parent_club_fee` を追加）
36. `20270101050000_v20_164_student_council_prefectural.sql`（v20.164：`accounting_books.book_type` CHECK制約に `student_council_prefectural`（生徒会費（県費支出））を追加）
37. `20270101060000_v20_165_student_council_competition.sql`（v20.165：`accounting_books.book_type` CHECK制約に `student_council_competition`（生徒会費（大会登録補助費））を追加）
38. `20270102010000_v20_173_placeholder_members_and_claim.sql`（v20.173：`profiles` に `is_placeholder` / `auth_user_id` 追加・`absences.member_id` FK移行・通知除外・顧問専用事前作成RPC `advisor_create_placeholder_member`・`activate_member_profile` 本人紐づけ確認＆参照統合対応）
39. `20270102020000_v20_174_lecturer_visit_requests.sql`（v20.174：`lecturer_visit_requests` テーブル＆厳格RLS・外部講師記号保存RPC `save_my_lecturer_calendar_mark`・来校申請/取消RPC・承認時カレンダー/予定/会計(財布選択)/タスク一括反映RPC `review_lecturer_visit_request_atomic`）
40. `20270102030000_v20_176_linked_event_schedules.sql`（v20.176：`choir_events` に `parent_event_id` / `parent_offset_days` 追加・`event_type='meeting'` 許可・`save_choir_event_atomic` 更新・子予定一括日付同期RPC `sync_child_events_for_parent_date_atomic` 追加）
41. `20270102040000_v20_178_member_leave_and_advisor_placeholder.sql`（v20.178：休部ステータス `leave`・`leave_date` 追加、顧問事前作成・削除保護・本人紐づけ更新）
42. `20270102050000_v20_179_protect_plan_day_schedule.sql`（v20.179：`save_plan_day_schedule` の `updated_by` 編集者名設定による `day_schedule` 保護）
43. `20270102060000_v20_181_fix_placeholder_part_check.sql`（v20.181：`advisor_create_placeholder_member` の基本パート検証を日本語 `PARTS` 準拠＋英語別名正規化へ修正）

## 構成メモ
- `20261211000000_baseline_setup.sql`: 初期構築ベースライン（`docs/supabase_setup.sql` と同一。平文初期合言葉は除去済）。
- v19.10〜v20.62 の適用済み旧単発SQLはすべて `docs/archive/` に保管されています。

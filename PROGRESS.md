# ChoirLog 開発引き継ぎメモ（PROGRESS.md）

最終更新: 2026-12-11（v19.8 / コミット `8fa7bbc` `origin/main` 反映済）

## 会話切り替え・引き継ぎ運用ルール
- 1タスク完了時・同じエラー修正に2回連続失敗時・ユーザーから「引き継ぎ」指示があった時は、変更点と次のタスク（失敗時は原因候補と試したこと）を本ファイルへ3行以内で追記する。
- 追記後、切り替え提案だけで終わらず `conversations` スキルの `ConversationService/CreateConversation` を使って同プロジェクト（`$ANTIGRAVITY_PROJECT_ID`）の新規会話を自動作成する（次のタスクにブラウザ操作を含む場合・待機時は `prompt` を省略して空のまま作成し、ユーザーがウィンドウで開いてから実行できるようにする。コード作業のみを即時開始する場合のみ初回プロンプトを投入する）。
- 最後に作成した会話への移動リンク `[次の会話を開く](conversation://<id>)` を提示する。

## 1. プロジェクト・接続情報
- **ローカルパス**: `C:\Users\souht\.gemini\antigravity\scratch\choirlog_v1`（ワークスペース未設定の場合はここを開く）
- **GitHub**: `https://github.com/yaeichoir-prog/Choirlog`（公開URL: `https://yaeichoir-prog.github.io/Choirlog/`）
- **Supabase Project ID**: `hcqthvfcmbhyrhqacqwx`（合唱部専用アカウント移行対応済 / 旧: `vwjwrdavreykrfazbpsr`）
- **構成**: Vanilla JS SPA（ビルド不要、`index.html` + `js/*.js` 全10ファイル、Tailwind CDN + Supabase JS v2）

## 2. 現在の実装完了状況（〜v19.8）
- **基本練習・時間帯対応**: 6限後 `15:35〜17:00` / 7限後 `16:35〜18:00` / 土日 `09:30〜12:30`、定休日 `(木)(日)`＋臨時練習・OFF日切替対応。
- **7役職・権限・3段階合言葉**: `member`, `partLeader`, `exercise`, `conductor`, `accompanist`, `trainer`, `advisor`。部員用・指導伴奏スタッフ用・顧問用の3種パスコード分離管理（`manage_passcodes_for_advisor` RPC）、顧問BOXの生徒相談プライバシー隔離。
- **実名登録・名簿・代交代・引退管理**: 初回実名フルネーム案内、氏名変更の過去履歴への動的反映（`resolveMemberDisplayName` Mapキャッシュ）、役職変更・期単位の一括引退／現役復帰（引退者は現役曲の未選択者から自動除外・過去曲履歴には `〇期卒` 保持）。顧問による部員仮PW再設定（`advisor_reset_member_password` RPC）。
- **楽曲DB（147曲）・参考音源・過去曲アーカイブ**: `repertoire_items` 正規化移行済、お手本音源の複数登録＆インライン再生、過去曲（`active === false`）のマイルストーン・つぶやき履歴閲覧とオンデマンド取得。
- **発声ライブラリ＆Gemini自動補完**: 3軸タグパレット＋`gemini-assist` Edge Function による説明・タグ自動提案（APIキーは `public.app_secrets` 保管）。
- **録音保護・軽量化・競合防止（v19.8）**:
  - 64kbps録音圧縮＋IndexedDB自動バックアップ＋端末ローカル保存。
  - `app_meta` 旧巨大JSON削除（53.6KB → 17B）、`repertoire_items` の `localStorage` キャッシュ、O(1) Realtime差分パッチ（`applyRealtimePayloadToLocalDb`）、タブ復帰時の軽量デルタ同期。
  - 楽曲DB（48件）・つぶやき一覧（40件）の段階描画、`WeakMap` メモ化、イベント委譲、予定承認・日誌追記の部分UPDATE化による同時編集競合防止。

## 3. 主要ファイル対応表
- `index.html`: シェル・認証画面・モーダル枠（スクリプト読込 `?v=19.8`）
- `js/core.js`: 状態管理・Supabase同期・O(1) Realtimeパッチ・権限判定・録音IndexedDB保護
- `js/app.js`: ルーター・サイドバー（差分キャッシュ）・プロフィール・名簿/引退・合言葉・Gemini設定モーダル
- `js/today_plans.js`: 今日の練習計画・予定作成・顧問承認
- `js/exercise_part.js`: 発声メニュー作成・パート練習作成（`save_part_plan_atomic` RPC）
- `js/songs_events.js`: 現役曲/過去曲マイルストーン・パート割・お手本音源管理
- `js/song_database.js`: 楽曲データベース（147曲・多軸検索・CSV/シート取込）
- `js/library.js`: 発声・参考資料ライブラリ（3軸タグ・Gemini AI補助）
- `js/record_diary.js`: つぶやき投稿/録音・みんなのつぶやき・練習日誌/過去検索
- `js/events.js` / `js/absence_advisor.js`: 本番管理 / 欠席遅刻連絡・顧問BOX

## 4. 次にやるべきこと（次セッション候補）
1. **実機運用フィードバック対応**: GitHub Pages 実機（スマホ／タブレット）での部員・スタッフ登録、Gemini APIキー設定後の自動タグ付け動作、Google Drive GAS録音アップロードの疎通確認と微調整。
2. **Supabase Auth 追加保護（任意）**: Supabase Dashboard 側での Leaked Password Protection 有効化検討、および複数Permissive RLSポリシーの統合整理（必要に応じて）。
3. **新機能・UI改善要望の実装**: 実際の部活運用で出てきた追加要望（印刷/PDF出力、出欠集計、通知連携など）への対応。

## 5. 最新作業ログ（2026-12-11 合唱部専用アカウント移行準備）
- 変更点: Supabase接続先を `hcqthvfcmbhyrhqacqwx` へ切替（`js/core.js`, `index.html`, `.github/workflows/keep_alive.yml`）、新環境構築SQL（`docs/supabase_setup.sql`, `docs/supabase_seed_data.sql`）・Edge Function（`supabase/functions/gemini-assist/index.ts`）・手順書（`docs/MIGRATION_CHECKLIST.md`）を作成。
- 次のタスク: `docs/MIGRATION_CHECKLIST.md` に従い、新SupabaseでのSQL実行・Edge Functionデプロイ・GitHub移管＆Secrets登録・顧問ログイン後の合言葉＆Gemini APIキー登録・動作確認を実施する。

## 6. 最新作業ログ（2026-12-11 新GitHub・新Supabase環境構築完了）
- 変更点: 新リポジトリ `yaeichoir-prog/Choirlog` への push・Pages公開・Actions Secrets登録、新Supabase（`hcqthvfcmbhyrhqacqwx`）構築（全SQL・Auth・`gemini-assist`）に加え、旧Supabase（`vwjwrdavreykrfazbpsr`）一時停止・旧GitHub Pages＆Keep-Alive無効化を完了。
- 次のタスク: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）で顧問アカウント新規登録 → 合言葉3種の本番変更 → Gemini APIキー登録＆接続テスト・実機疎通確認を実施する。

## 7. 最新作業ログ（2026-12-12 顧問登録・Gemini接続テスト完了）
- 変更点: 顧問登録・Gemini APIキー登録を完了。`service_role` 権限付与（`docs/supabase_setup.sql` 追記＆本番実行）と `gemini-assist` モデル更新（`gemini-3.8-flash` / `gemini-flash-latest` へ変更・Deploy）で接続確認済。
- 次のタスク: 合言葉3種の本番変更、スマホ実機での部員テスト登録・録音・Realtime・顧問BOXの疎通確認。

## 8. 最新作業ログ（2026-12-12 曲追加モーダルと楽曲DBの双方向連携 v19.9）
- 変更点: 曲追加/編集モーダル（`js/songs_events.js`・`js/events.js`）に楽曲DB検索・自動入力・一致候補サジェスト・楽譜/音源URL入力・楽曲DB同時登録（重複防止つき）を追加し、`repertoireId` 優先の双方向紐づけ（`js/song_database.js`・`js/core.js`）を実装。
- 次のタスク: GitHub Pages へ push して実機で曲追加〜楽曲DB連動の動作確認、および合言葉3種の本番変更・部員疎通確認。


## 9. 最新作業ログ（2026-12-12 本番疎通確認・GRANT＆イベント保存バグ修正 v19.10）
- 変更点: v19.9の本番反映後、新Supabaseの `anon`/`authenticated` テーブル権限付与（`docs/fix_grants.sql` 実行＆`docs/supabase_setup.sql` 追記）と、`choir_events` 保存時の `updated_at` 引数ずれ修正（`js/core.js`, `index.html` `?v=19.10`）を反映し本番疎通を確認。
- 次のタスク: ①**練習日誌（実施記録・振り返りメモ `actual_log`）を一般部員も編集可能にする対応**（予定・承認状態を守る専用RPC等）、②**つぶやき投稿時の通知機能（公開範囲に応じた通知配信・未読表示、個人メモ除外）の実装**。

- [2026-12-12] 日誌メモを全承認メンバー編集可(RPC update_actual_log)、つぶやき通知(memosトリガー+js/notify.js ベルUI)を実装。
- 要: docs/migration_diary_memo_notify.sql を SQL Editor で実行。
- 次: 動作確認(一般部員で日誌保存/つぶやき通知)

- [2026-12-12] つぶやきAI分割/タグ/絞込/編集を実装(js/memo_tags.js, gemini-assist split_memo)。要: docs/migration_memo_tags_edit.sql実行 + supabase functions deploy gemini-assist。
- 次: 実機確認

## 引き継ぎ (2026-12-12)
- 完了: 日誌メモ全員編集(RPC update_actual_log) / つぶやき通知(js/notify.js, memosトリガー) / つぶやきAI分割・タグ・パート判定・絞込・編集(js/memo_tags.js, gemini-assist の split_memo)。SQLは docs/migration_*.sql、Edge Functionはデプロイ済み(パート判定版は要再デプロイ確認)。
- 次: ①アイコン変更+通知をアイコンに表示 ②AI応答の高速化/バックグラウンド処理 ③つぶやき編集で曲目変更 ④つぶやきを目標文体へ自動整形 ⑤つぶやき→マイルストーン自動反映・自動グループ分け

- 完了(2026-12-12): ③つぶやき編集で曲目(song_id)変更 (js/memo_tags.js, withSong)。
- 次: ②④⑤ split_memo拡張(goal_text/milestone_group)+非同期解析+自動グループ表示(docs/migration_memo_goal.sql) → ①PWAアイコン/バッジ

- 完了: ②④⑤ バックグラウンド解析(analyzeMemosInBackground)+goal_text/milestone_group+曲画面に自動課題グループ。要: docs/migration_memo_goal.sql実行 + Edge Function再デプロイ。
- 次: ①PWAアイコン/バッジ

- 完了: つぶやきAIを分割プレビュー(同期)方式へ戻す / 楽曲DBの編成と伴奏を分離(repertoire_items.accompaniment, docs/migration_rep_accompaniment.sql, core.js, song_database.js)。要SQL実行。
- 次: ①PWAアイコン/バッジ

- 完了: ④⑤ 裏の定期バッチ化(gemini-assist x-cron-secret+classifyGoalsBatch, docs/migration_cron_classify.sql, 30分毎, 要 deploy --no-verify-jwt)。クライアントのバックグラウンド解析は削除。
- 次: ①PWAアイコン/バッジ

- 完了: ①PWAアイコン(icons/, manifest.webmanifest, sw.js)+未読バッジ(setAppBadge)。アプリを閉じている間のプッシュ通知は未対応(Web Push要)。

- 完了(2026-12-12): ③未仕分けつぶやきを『未分類』で仮表示(memo_tags.js)、パート練習作成にマイルストーン選択+時間(5〜30分)チップ追加(exercise_part.js, v19.12)。
- 次: Web Push(承認済・設計: push_subscriptions/VAPID/send-push/sw.js)、達成マイルストーンの振り返り(songs.milestones.done_at)
- 完了(2026-12-12): 達成マイルストーンに done_at 記録+曲画面に『達成した課題の振り返り』(songs_events.js, v19.13, DB変更なし)。次: Web Push
- 実装(2026-12-12): Web Push(docs/migration_web_push.sql, supabase/functions/send-push, sw.js, notify.js v19.14, VAPID鍵はsupabase/.env.push[gitignore])。要: SQL実行→secrets set→send-pushデプロイ→push。次: 実機確認

- 実装(2026-12-12): 自動課題化+マイルストーンのテーブル化(docs/migration_tasks.sql, js/tasks.js, core.js/songs_events.js, gemini-assist consolidate_tasks/suggest_milestones, scripts/consolidate-daily.mjs, .github/workflows/daily-consolidate.yml)。
- 要: SQL実行 → `supabase functions deploy gemini-assist` → GitHub Secrets(SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/GEMINI_API_KEY) → push。
- 次: 実機確認(課題化・AI提案・夜間バッチ手動実行)

## 引き継ぎ (2026-12-12 自動課題化・マイルストーン統合)
- 完了(コード実装済・未実行/未検証): 自動課題化(手動=gemini-assist consolidate_tasks / 夜間=scripts/consolidate-daily.mjs, 23:00JST)、`app_locks`で二重実行防止(3分TTL)、AIマイルストーン案(suggest_milestones)、課題画面 js/tasks.js(タブ`tasks`)、マイルストーンを`milestones`テーブルへ統合(旧 songs.milestones JSONは残置・参照停止、core.jsの rebuildSongMilestones が song.milestones を派生生成)。
- 仕様差分: song_id/source_post_ids は text(memos.id,songs.id が text のため)。個人メモは課題化除外。課題化ロジックは index.ts と consolidate-daily.mjs の2箇所(変更時は両方)。
- 未実施(次にやること):
  1. SQL Editor で `docs/migration_tasks.sql` 実行
  2. `supabase functions deploy gemini-assist`(cron用に --no-verify-jwt を使っている場合は付ける)
  3. GitHub Secrets: SUPABASE_URL(登録済) / SUPABASE_SERVICE_ROLE_KEY / GEMINI_API_KEY を確認・追加
  4. git commit & push → Actions `daily-consolidate` を workflow_dispatch で手動実行
  5. 実機確認: 今すぐまとめる / 小節順・分野別 / 元つぶやき逆引き / マイルストーン化 / AI提案 / 既存マイルストーン(曲画面の追加・達成・削除)が移行後も動くか
- 注意点: 旧 songs.milestones への書込みは全廃。events.js・exercise_part.js は派生 song.milestones を読むだけで未変更。既存 pg_cron(classify_goals, milestone_group)はそのまま稼働。

- 完了(2026-12-12 v20.1): マイルストーン期日編集＋未入力時の次回本番日自動設定、曲詳細の「マイルストーン/課題/つぶやき」3タブ化、サイドバーの「確認する/調べる」分離＋折りたたみ対応。
- 次: GitHub Pagesへpushして実機確認（Web Push未デプロイ分の反映・合言葉本番変更を含む）。

- 完了(2026-12-13 v20.2): Safe Area対応(index.html/notify.js)、マイルストーン内アコーディオン課題一覧＆進捗即時反映(tasks.js/songs_events.js)、PWAバッジSW連携＆任意許可導線(notify.js/sw.js/send-push)、Geminiモデル定数集約＆日本語エラー・連打/クールダウン/短文ガード(gemini-assist/consolidate-daily/core.js等)。DBスキーマ変更なし。
- 要デプロイ: `supabase functions deploy gemini-assist --no-verify-jwt`、`supabase functions deploy send-push --no-verify-jwt`、および GitHub へ push。
- 次: 実機スマホ（iOS/Android PWA）でのSafe Area・バッジ・マイルストーン内課題操作・Geminiエラーフォールバックの動作確認。

- 完了(2026-12-13 v20.3): iOS PWAステータスバー重なり修正（`#app-shell #app-header` 高詳細度CSS `padding-top: calc(env(safe-area-inset-top, 0px) + 12px)`・`height: auto`・`box-sizing: border-box`、`#main-root`/各オーバーレイ余白連動）および `sw.js` キャッシュ世代管理（`choirlog-cache-v20.3`・`no-cache` 再検証）を追加。
- 完了(2026-12-14 v20.4): 曲別パート選択エラー対策（`docs/migration_song_parts_rpc.sql` / `docs/supabase_setup.sql` に `update_my_song_parts` RPC追加、`js/songs_events.js` RPC化）、予定作成画面（`js/today_plans.js`）にマイルストーン目標設定＆紐づく未達課題の小見出し選択（ゴール／コマ反映）を実装。
- 完了(2026-12-14 v20.5 / `54440b4`): 本番Supabase（`update_my_song_parts` RPC・最新テーブル・`gemini-assist` v9 / `send-push` v3）の適用確認と、スマホ幅390pxでのUI崩れ3点（ヘッダー重なり・曲詳細ヒーローカード・予定作成の未達成課題カード）を修正し公開URLで再検証済。
- 次: 生徒アカウント実機でのパート選択（`update_my_song_parts`）保存確認、iOS/Android PWAでのWeb Push・バッジ確認、合言葉3種の本番変更、および下記「次期追加機能」の実装。

## 10. 次期追加機能タスク（2026-12-14 確定要件）
1. **役職拡張（部長・副部長の兼任対応）**:
   - 既存7役職（`role`）とは別に兼任可能な役職（部長・副部長）を持てるように拡張（例：パートリーダー兼部長）。
   - 部長・副部長にも事務タスクの作成・担当割当権限を付与。
2. **事務タスク管理機能（運営・係仕事向け）**:
   - 既存の音楽的課題（`tasks`）とは別に、メンバー個人へ振り分けられる事務タスク画面を新設。
   - **表示切替**: 「全体タブ」と「個人タブ（自分担当）」で切替可能。
   - **作成・割当**: 管理者（顧問）および部長・副部長が作成し、メンバーへ複数人割当可能（誰か1人の完了でタスク完了）。
   - **サブタスク**: タスク内にサブタスクを追加でき、サブタスク単位の個別担当・完了チェックにも対応。
   - **過去タスク再利用**: 過去タスクの参照＋「1件ずつの複製」および「カテゴリ／本番単位での一括複製（例：定演タスク一式）」に対応し、来年度運用を省力化。
3. **過去のステージ履歴ページ（新設）**:
   - 本番管理（`choir_events`）の過去分を自動一覧表示・検索できる専用ページを新設。
   - 過去の本番（システム導入前の大会・演奏会等）も手動で追記・管理可能にする。

- 完了(2026-12-14 v20.6): 部長/副部長の兼任役職(`profiles.sub_roles`・名簿設定UI)、事務タスク管理(`js/admin_tasks.js`・全体/個人/過去タブ・複数担当・サブタスク・個別/一括複製)、過去ステージ履歴ページ(`js/stage_history.js`・自動表示+手動追記)を実装し全JS構文チェック済。
- 反映済(2026-12-14): `docs/migration_admin_tasks_history.sql` を本番Supabaseへ適用済、`origin/main` へ commit & push（GitHub Pages反映）。
- 完了(2026-12-14): `profiles` UPDATE RLS無限再帰修正SQLを作成（`public.my_profile_role()` 追加・`profiles_update_self_or_leader` 自己参照解消：`docs/migration_fix_profiles_rls_recursion.sql`, `docs/supabase_setup.sql`）。
- 適用済(2026-12-14): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `docs/migration_fix_profiles_rls_recursion.sql` を適用し、プロフィール更新の正常動作を確認。
- 完了(2026-12-14 v20.7): サイドバーの楽曲DB/発声ライブラリ件数削除(`app.js`)、本番予定表の画像・PDFファイル提出＆拡大プレビュー(`core.js`/`events.js`/Storageバケット`event-schedules`/RPC)、生徒編集の活動通知トリガー＆通知クリック該当箇所ジャンプ(`notify.js`/`sw.js`/`send-push`)、未達成課題を含むAIマイルストーン提案(`tasks.js`/`gemini-assist`)を実装。
- 次: `docs/migration_schedule_notify_v20_7.sql` をSupabase SQL Editorで実行 → `supabase functions deploy send-push --no-verify-jwt` & `gemini-assist --no-verify-jwt` → git push 後に実機確認。
- 完了(2026-12-14 v20.8): 30分毎pg_cron停止＆`milestone_drafts`テーブル追加(`docs/migration_nightly_review_v20_8.sql`)、深夜3時JST差分バッチ化（課題化＋重複統合＋進度要約＋マイルストーン下書き保存：`daily-consolidate.yml`/`consolidate-daily.mjs`）、プロンプト統一(`gemini-assist/index.ts`)、夜間提案バナー＆1タップ採用UI(`core.js`/`tasks.js`/`index.html`)。
- 反映済(2026-12-14 v20.8): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ v20.7適用済確認・`docs/migration_nightly_review_v20_8.sql` 適用＆検証（`milestone_drafts`作成・Realtime追加・`choirlog-classify-goals`停止）、`gemini-assist` 再デプロイ完了（`send-push` v4 反映済、`origin/main` 同期済）。
- 次: GitHub Actions `ChoirLog Nightly AI Review & Consolidate` を手動実行（`force_all: true`）し、「たましいのスケジュール」の夜間提案表示と1タップ採用を実機確認。
- 完了(2026-12-14 v20.9): 夜間バッチ手動実行・提案モーダル表示確認完了。曲詳細画面（`js/songs_events.js`）の曲セレクターを折りたたみ対応（モバイル/タブレット初期折りたたみ＋曲選択で自動収納、PC含め開閉切替可、`index.html` `?v=20.9`）。
- 完了(2026-12-14 v20.10): 公開URLで曲セレクター折りたたみ動作確認済。本番予定表（画像・PDF）のアップロード先を録音と同じGoogleドライブGAS経由へ移行（`docs/drive_upload_gas.gs`新規作成・`js/core.js`/`js/events.js`/`js/app.js`/`index.html`、Driveサムネ表示＆未設定時Supabaseフォールバック対応）。GAS反映済。
- 確認済(2026-12-14): 公開URLで本番予定表のGoogleドライブGAS経由アップロード・Driveサムネ＆拡大プレビュー表示・削除原状復帰の疎通を確認完了（GAS URL設定＆DriveApp権限修正後）。
- 完了(2026-12-15 v20.11): 本番予定表ファイル誤追加削除（`remove_event_schedule_file` RPC・削除ボタン）、今日〜数日先の予定/発声作成＆ホーム日付切替、5ステップチュートリアル（`js/tutorial.js`）、Instagramリンク編集＆表示（`save_instagram_url` RPC）を実装・全JS構文確認済。
- 完了(2026-12-15 v20.12): 課題1件からAIマイルストーン提案・夜間下書き生成に対応（`js/tasks.js`, `gemini-assist`, `consolidate-daily.mjs`, `index.html`）＋`docs/migration_v20_11.sql` に `NOTIFY pgrst, 'reload schema';` 追記。
- 反映済(2026-12-15): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `docs/migration_v20_11.sql` 適用＆RPC検証（`remove_event_schedule_file`, `save_instagram_url`）、`gemini-assist` v12 再デプロイ（`verify_jwt: false`）完了。
- 完了(2026-12-15 v20.13): 体操・発声メニューの時間配分入力・合計/分数表示を廃止しメニューのみ編集に変更（`js/exercise_part.js`, `js/today_plans.js`, `js/library.js`, `js/record_diary.js`, `index.html`）。全JS構文チェック済。
- 完了(2026-12-15 v20.14): プッシュ通知の全員ON促進ポップアップ、拒否時の端末別設定変更ガイドモーダル、画面上部＆通知パネル内の常設編集案内バナーを追加（`js/notify.js`, `index.html`）。GitHub Pages へ push 済。
- 完了(2026-12-15 v20.15): つぶやき投稿前のAI待機を廃止し即保存化、投稿直後に裏で「分類・分割→課題化→マイルストーン自動反映（既存紐付け/自動作成）」を行う `process_memo_bg` を実装（`js/record_diary.js`, `js/memo_tags.js`, `supabase/functions/gemini-assist/index.ts`, `index.html`）。全JS構文チェック済。
- 反映済(2026-12-15): `v20.15` を GitHub Pages へ push（`67d8e97`）。

## 11. 次期改修バックログ（2026-12-16 確定要件・全14項目）
- **Phase 1（完了 v20.16）**: ①発声メニュー提案ボタン不具合修正＆対象日付連携（`js/exercise_part.js`, `js/library.js`）、②つぶやき仕分けの非AI化（`process_memo_bg`廃止・6分類タグ/パート/小節UI＋ローカル辞書自動補完：`js/memo_tags.js`, `js/record_diary.js`）、③夜間AIバッチ復旧・特化（`app_secrets` APIキーフォールバック・実行結果 `app_meta.nightly_batch_status` 保存＆課題画面表示：`scripts/consolidate-daily.mjs`, `js/core.js`, `js/tasks.js`）。全JS構文チェック済。
- **Phase 2（完了 v20.17）**: ④親詳細拡大 ⑤サブタスク期限＆日付順ソート ⑥サブタスク詳細欄 ⑦サブタスク複数担当（RLS `docs/migration_admin_tasks_v20_17.sql` 作成・要SQL Editor実行） ⑧件数カウントをサブタスク基準に統一 ⑨昨年度同時期タスク自動提案（`js/admin_tasks.js`, `js/app.js`, `index.html`）。全JS構文チェック済、夜間バッチ（`49791445090`）成功確認。
- **Phase 3（完了 v20.18）**: ⑩本番日程の作成・編集・削除権限を部長・副部長へ開放（`js/core.js`, `js/events.js`） ⑪練習日誌・予定と本番日程の双方向紐付け（`daily_plans.event_id`＋本番当日自動検出＋本番/過去ステージ履歴カードからの日誌一覧＆ジャンプ：`docs/migration_phase3_v20_18.sql`, `js/core.js`, `js/events.js`, `js/today_plans.js`, `js/record_diary.js`, `js/stage_history.js`, `index.html`）。全JS構文チェック済。
- **Phase 4（完了 v20.19）**: ⑫欠席・遅刻連絡の日付UI修正（幅見切れ防止・曜日表示・クイック日付チップ：`js/absence_advisor.js`） ⑬ページ別初回ミニチュートリアル（17画面対応・既読保存・再表示ボタン：`js/tutorial.js`, `js/app.js`） ⑭メンバー誕生日記録＆お祝い表示（`profiles.birth_month`/`birth_day`・プロフィール＆名簿編集・ホーム当日お祝い＆7日以内予告バナー：`docs/migration_phase4_v20_19.sql`, `js/core.js`, `js/app.js`, `js/today_plans.js`, `index.html`）。全JS構文チェック済。
- 完了(2026-12-16 v20.20): 公開URLでPhase 2〜4の自動実機検証（API/コンソールエラー0件）を実施し、スマホ幅390pxで見つかった3点のUI崩れ（事務タスクヘッダー・ホーム欠席「予定なし」バッジ・プロフィール「開く ›」折り返し）を修正（`js/admin_tasks.js`, `js/absence_advisor.js`, `js/app.js`, `index.html`）。
- 完了(2026-12-16 v20.21): Supabase セキュリティ＆RLS整理SQLを作成（`docs/migration_security_rls_cleanup.sql`, `docs/supabase_setup.sql`）。関数 `PUBLIC`/`anon` 権限剥奪、`profiles` `sub_roles`/`member_status` 自己昇格防止、`absences`/`notifications` `WITH CHECK` 強化、8テーブルの Multiple Permissive Policies 統合、重複インデックス削除。
- 次: Supabase SQL Editor（`hcqthvfcmbhyrhqacqwx`）で `docs/migration_security_rls_cleanup.sql` 実行＆Leaked Password Protection有効化 → 実機スマホ最終確認（生徒パート選択・Web Push・誕生日・合言葉3種変更）。

- 完了(2026-12-17 v20.22): Muse連携第1段階（`docs/migration_muse_v1.sql`, `supabase/functions/muse-api/index.ts`, `js/muse.js`, `js/app.js`, `index.html`）を実装・JS構文確認済。
- 反映済(2026-12-18 v20.22 / `833620b`): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `migration_muse_v1.sql`・`migration_security_rls_cleanup.sql` 適用、`muse-api` v1 デプロイ（`verify_jwt: false`）、GitHub Pages 反映完了。公開URLで顧問画面・トークン発行/失効・無認証 `401` を確認済。
- 完了(2026-12-18 v20.23): 事務タスク＆サブタスク完了時の顧問向け通知トリガー（`docs/migration_admin_task_subtask_notify.sql`）と通知タップ時のタスクカードスクロール（`js/notify.js`, `index.html`）を実装。
- 次: 本番Supabase SQL Editor（`hcqthvfcmbhyrhqacqwx`）で `docs/migration_admin_task_subtask_notify.sql` を実行して動作確認、Muse E2E疎通（トークン設定〜`classify_posts`候補承認）、および残り実機確認（Leaked Password Protection・合言葉3種変更等）。

- 完了(2026-12-18 v20.24): 事務タスク・サブタスクに提出フォーム（報告コメント＋URL・必須設定＆案内）と顧問確認/承認ボタン（既読代わり・確認待ちバナー・通知トリガー・権限ガード）を追加（`docs/migration_admin_task_submit_verify_v20_24.sql`, `js/admin_tasks.js`, `index.html`）。
- 次: Supabase SQL Editor（`hcqthvfcmbhyrhqacqwx`）で `docs/migration_admin_task_submit_verify_v20_24.sql` を実行し、`git push` 後に実機確認。
- 完了(2026-12-18 v20.25): 事務タスク・サブタスク完了／顧問確認時の通知対象をタスク関係者全員（親担当・サブタスク担当・作成者・顧問、本人除外）へ拡張し、宛先別の重複抑止に対応（`docs/migration_admin_task_stakeholder_notify_v20_25.sql`）。
- 反映済(2026-12-18 v20.25): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `migration_admin_task_submit_verify_v20_24.sql`・`migration_admin_task_stakeholder_notify_v20_25.sql` 適用済、`origin/main` へ push 完了。
- 次: 事務タスク（提出フォーム・顧問確認・関係者通知）の実機確認、Muse E2E疎通（トークン設定〜`classify_posts`候補承認）、運用仕上げ（Leaked Password Protection・合言葉3種変更）。
- 完了(2026-12-19 v20.26): イベント別事務タスクテンプレート一括生成を実装（全13種［本番逆算11・外部指導者レッスン・日常運営］、役職自動割当、重要工程の提出必須プリセット、本番カード／登録直後からのワンタップ導線：`js/admin_task_templates.js`, `js/admin_tasks.js`, `js/events.js`, `index.html`）。全JS構文＆ロジック検証済（DB変更なし）。
- 確認済(2026-12-19 v20.26): 公開URLで全13種テンプレ生成・本番カード連動・提出フォーム（コメント＋URL）・顧問確認/承認・削除原状復帰をコンソール/HTTPエラー0件で検証完了。
- 確認済(2026-12-19): Muse E2E疎通検証を完了（テストトークン発行→`classify_posts`依頼→`muse-api`全エンドポイント［`403`禁止操作/`GET /requests`/`claim` `200`/`409`/`GET /posts` PII除外/`GET /context`/`suggestions` 冪等性/`complete`］→候補承認・未分類件数減→テストデータ削除・トークン失効後`401`確認、既存`Muse`トークン・未分類32件を維持）。
- 次: 運用仕上げ（Supabase DashboardでのLeaked Password Protection有効化・公開URL顧問画面での合言葉3種の本番変更）。
- 完了(2026-12-20): 運用仕上げ完了（Leaked Password ProtectionはSupabase Freeプラン対象外のためスキップ、合言葉3種は現行設定を本番用として確定）。
- 完了(2026-12-21 v20.27): 大会・本番ごとの記録＆審査結果（`docs/migration_event_records_and_push_fix.sql`, `js/event_records.js`, `js/events.js`, `js/record_diary.js`, `js/memo_tags.js`, `js/core.js`, `index.html`）とプッシュ通知重複修正（`send-push/index.ts`, `js/notify.js`, `sw.js`）を実装・全JS構文＆ロジック検証済。
- 完了(2026-12-21 v20.28): 大会記録本体＋つぶやき連携Phase 1（`docs/migration_competition_records_phase1.sql`, `js/core.js`, `js/record_diary.js`, `js/events.js`, `js/event_records.js`, `js/song_database.js`, `scripts/consolidate-daily.mjs`, `index.html`）を段階実装・全20JS構文検証＆RLS自己点検済。
- 完了(2026-12-21 v20.29): 本番形式3種（コンクール / 合唱祭［順位なし・講評あり］ / 定期演奏会・コンサート）の選択と表示項目コントロール、および本番カード内クイック形式切替を実装（`docs/migration_event_type.sql`, `js/core.js`, `js/events.js`, `js/event_records.js`, `index.html`）。JS構文チェック済。
- 完了(2026-12-21 v20.30): 大会記録・つぶやき連携 Phase 2（講評スキャン/PDFのAI文字起こし＆要約下書き、つぶやき関連本番AI候補提示、過年度講評・スコア横断比較＆AI傾向分析：自動確定・自動公開なし・DB変更なし）を実装・全JS構文検証済（`supabase/functions/gemini-assist/index.ts`, `js/core.js`, `js/event_records.js`, `js/record_diary.js`, `index.html`）。
- 反映・確認済(2026-12-21 v20.30): `gemini-assist` デプロイ＆Pages反映後、公開URLで v20.29（`event_type` DB適用＆3形式切替）＋ v20.30（講評OCR UI・関連本番AI提案）を実機確認。
- 修正(2026-12-21): `gemini-assist` の546対策（`AbortController` 12s/28s制限）とフォールバック先を `gemini-flash-lite-latest` へ変更・再デプロイし、接続テスト・関連本番AI提案の `200` 応答を確認済。
- 完了(2026-12-21 v20.31): 顧問BOXの顧問向け通知トリガー＋タップ時該当カード遷移、欠席連絡の複数日まとめて選択＆一括登録＋通知1通まとめ、大会記録の重複「大会演奏曲」セクション削除（`docs/migration_advisor_box_notify.sql`, `js/absence_advisor.js`, `js/notify.js`, `js/event_records.js`, `index.html`）。JS構文チェック済（`migration_advisor_box_notify.sql` 本番適用＆DBトリガー検証済、`f57e6df` にて顧問BOX・欠席一括登録分 push＆Pages反映済／`event_records.js` 分・Phase A は未push、ブラウザUI実機確認は未実施）。
- 完了(2026-12-21 v20.32 / Phase A): つぶやき投稿の先頭曲自動割当を廃止し `song_id=''`（曲未指定）許可、編集モーダルでの曲追加/変更・一覧/検索の「曲未指定」フィルタに対応（`js/record_diary.js`, `js/memo_tags.js`, `index.html`）。JS構文チェック済。
- 完了(2026-12-21 v20.33 / Phase B): 会場DB（`docs/migration_venues.sql`, `js/venues.js`）と本番・練習計画・つぶやき連携（`js/core.js`, `js/app.js`, `js/events.js`, `js/today_plans.js`, `js/record_diary.js`, `index.html`）を実装・全JS構文検証済（要 `docs/migration_venues.sql` 実行）。
- 完了(2026-12-21 v20.34 / Phase C): AI仕分けの顧問承認制統一（`tasks.review_status='pending_review'`・RLS・顧問承認待ちタブ＆一括承認UI）と承認待ち発生時の顧問向け🔔/Web Push通知トリガー3種（`muse_suggestions`/`tasks`/`milestone_drafts`）を実装・全JS/MJS構文検証済（`docs/migration_ai_approval_notify.sql`, `scripts/consolidate-daily.mjs`, `supabase/functions/gemini-assist/index.ts`, `js/tasks.js`, `js/notify.js`, `js/app.js`, `js/songs_events.js`, `js/today_plans.js`, `index.html`）。
- 修正(2026-12-21 v20.35 / 緊急): つぶやき投稿の `memos.event_id` 欠落エラーに対し、本番未選択時は `event_id`/`event_tag` を送信しない防御対応（`js/record_diary.js`, `index.html`）と専用マイグレーション（`docs/migration_fix_memos_event_id.sql`）を追加。
- 次: 実機で通常つぶやき投稿・本番紐付けつぶやき投稿・Phase A〜C の動作確認を実施。

- 修正(2026-12-21 v20.36): `applyRealtimePayloadToLocalDb` 内の未定義変数参照 `keyMap[table]` を `keyMap[tbl]` に修正（`js/core.js`, `index.html`）。
- 次: 変更を `git push` して実機で本番連携（`post_event_links` 等のRealtime反映）および Phase A〜C の動作確認を実施。

- 完了(2026-12-21 v20.37): 大会記録セクション＆過年度比較に本番登録曲・手動曲目・旧 `competition_songs` の統合表示を追加、楽曲DB逆引きにも本番登録曲を反映、本番編集画面で過去曲（アーカイブ済み）も追加可能に対応（`js/event_records.js`, `js/song_database.js`, `js/events.js`, `index.html`）。JS構文チェック済。
- 確認済(2026-12-21 v20.37 / `92e9026`): 公開URLで v20.37（大会記録の楽曲表示・楽曲DB逆引き・本番編集）と Phase A〜C（曲未指定フィルタ・会場DB・AI顧問承認待ち）の正常動作を確認（過年度比較・過去曲選択はデータ0件のためコード存在確認のみ）。
- 次: 起動時の `event_results` / `event_judge_scores` HTTP 404 解消（`docs/migration_event_records_and_push_fix.sql` 適用 または `js/core.js` の旧テーブル読込整理）と、実データ投入後の過年度比較・過去曲追加の確認。
- 完了(2026-12-21 v20.38): 未使用の旧 `event_results` / `event_judge_scores` 読込・Realtime処理を削除して起動時 HTTP 404 を解消、本番削除時の関連データ確認・ローカル同期を現行 `competition_*` / `postEventLinks` へ統一（`js/core.js`, `js/events.js`, `index.html`）。JS構文チェック済。
- 確認済(2026-12-21 v20.38 / `7507e08`): 公開URLで初期ロード全48件HTTP 200・コンソールエラー0件（`event_results`/`event_judge_scores` 404解消）、一時データでの過年度比較モーダル＆過去曲（アーカイブ済み曲）の本番追加を確認し原状復帰完了。
- 次: 実機運用で出てきた新規要望・不具合対応（未対応のバックログはなし）。

- 完了(2026-12-21 v20.39): 会場DBのGoogleマップURL一覧/詳細リンク整備（`js/venues.js`）、練習日誌の同日複数本番表示＆つぶやき本番選択の統合（`js/core.js`, `js/record_diary.js`）、事務タスクコメント欄＆関係者/顧問通知＋コメント欄直通遷移（`docs/migration_admin_task_comment_notify.sql`, `js/admin_tasks.js`, `js/notify.js`）、本番/練習予定表記統一（`js/app.js`, `js/events.js`, `js/today_plans.js`, `js/exercise_part.js`, `js/tutorial.js`, `index.html`）。
- 次: Supabase SQL Editor で `docs/migration_admin_task_comment_notify.sql` を実行 → `git commit & push`（ユーザー確認後）→ 実機確認。
- 反映済(2026-12-21): 本番会場データベース全15件（既存14件＋海老名市文化会館小ホール）のGoogleマップURL（`map_url`）を調査・記入・リロード永続化確認済（他項目無変更）。
- 完了(2026-12-21 v20.40): 会場DB連携を仕上げ（本番/過去ステージ履歴の検索付き会場DBセレクタ・新規会場登録導線・テキスト候補サジェスト・Googleマップリンク、会場詳細の本番結果表示＆「会場・音響」大会記録集約［顧問のみ除外］、会場削除時の紐づけ解除案内＆ローカル整合：`js/venues.js`, `js/events.js`, `js/stage_history.js`, `index.html`）。構文＆ロジック検証済（DB追加マイグレーション不要）。
- 次: ユーザー確認後に `git commit & push` → 公開URLで実機受け入れ確認。
- 完了(2026-12-21 v20.41 / 監査Phase 1): Web Push 2通目欠落修正(`send-push`)、`advisor_only`/`personal`メモ漏洩遮断(`gemini-assist`/`muse-api`/JS各画面)、RLS重複解消・役職/退部者/サブタスク権限整合(`docs/migration_phase1_security_push_rls_v20_41.sql`,`core.js`,`app.js`,`admin_tasks.js`)、`safeHttpUrl` XSS対策を実装（ローカル未コミット）。
- 要反映: SQL Editorで `docs/migration_phase1_security_push_rls_v20_41.sql` 実行、`send-push`/`gemini-assist`/`muse-api` 再デプロイ（`git push` 等は実行前に必ずユーザー確認を取ること）。
- 次: `C:\Users\souht\.gemini\antigravity\brain\14978fae-20cb-4d1d-b819-2fa0692b5e35\audit_and_improvement_plan.md` の **Phase 2（A-1〜A-10 機能バグ一掃＋JST日付ズレ修正）** を実装する。
- 完了(2026-12-21 v20.42 / 監査Phase 2): A-1〜A-10（発声追加null防止・会場結果バッジ・完了事務タスク通知遷移・パート練日付連動＆`save_daily_plan_atomic`修正・Muse却下滞留防止・未承認課題除外・日誌過去メモ取得・曲メモ編集/箇所保持・分野別課題欠落重複修正・過去曲遷移・伴奏保存・AI経年比較の曲統合）＋3-4 JST日付ズレを修正（全JS構文検証済・未コミット）。
- 要反映: SQL Editorで `docs/migration_phase1_security_push_rls_v20_41.sql` → `docs/migration_phase2_save_daily_plan_v20_42.sql` の順に実行し、`send-push`/`gemini-assist`/`muse-api` 再デプロイ＆ユーザー確認後に `git push`。
- 次: `C:\Users\souht\.gemini\antigravity\brain\14978fae-20cb-4d1d-b819-2fa0692b5e35\audit_and_improvement_plan.md` の **Phase 3（基盤強化：アトミックRPC・同期/状態リセット・録音保護・SWオフライン強化）** へ進む。
- 完了(2026-12-21 v20.43 / 監査Phase 3): P-1〜P-4＆3章（アトミックRPC 4種・パート通知トリガー改善 `docs/migration_phase3_atomic_v20_43.sql`、`deltaOnly`/Realtime整合・共有端末ログアウト完全初期化＆Push解除、録音連打/timeslice/タイムアウト・複数添付・日誌追記/楽観ロック、曲/書庫CSV/会場IME部分更新/Map高速化/代理欠席/得点バー、事前ビルド `css/tailwind.css`＆固定SDKオフラインSW・`#activate-form`期生保持・GAS/SSRF防御）を実装（全構文検証済・未コミット）。
- 要反映: SQL Editorで `migration_phase1_security_push_rls_v20_41.sql` → `migration_phase2_save_daily_plan_v20_42.sql` → `migration_phase3_atomic_v20_43.sql` を順実行し、`send-push`/`gemini-assist`/`muse-api` 再デプロイ（`git push`・外部デプロイは必ずユーザー確認後に実行）。
- 次: `C:\Users\souht\.gemini\antigravity\brain\14978fae-20cb-4d1d-b819-2fa0692b5e35\audit_and_improvement_plan.md` の **Phase 4（UI/UX改善：U-1〜U-7 ホーム連動・録音UI2階層化・前回コピー・曲/会場UI・オンボーディング統合）** へ進む。
- 完了(2026-12-21 v20.44 / 監査Phase 4): U-1〜U-7（ホーム `▶ NOW` ＆1タップ録音遷移、録音2階層化・一時停止/常駐バー、3作成画面日付バー＆前回コピー、日誌追記UI＆前後練習日ナビ、曲詳細圧縮・会場シート・書庫絞込ドロワー、親タスク完了確認・自分担当最上段・本番完了込絞込、欠席単日/複数トグル＆部員サジェスト、初回Push統合・ピンチズーム・5秒トースト、`css/tailwind.css`再ビルド）を実装（全22JS構文＆重複ID0件検証済・未コミット）。
- 要反映（必ずユーザー承認後）: SQL Editorで `migration_phase1_security_push_rls_v20_41.sql` → `migration_phase2_save_daily_plan_v20_42.sql` → `migration_phase3_atomic_v20_43.sql` を順実行し、`send-push`/`gemini-assist`/`muse-api` 再デプロイ＆`docs/drive_upload_gas.gs` 更新。
- 次: ローカル確認およびユーザー承認後に本番DB/Edge反映・`git commit & push`（GitHub Pages反映）→ 実機での Phase 1〜4 統合受け入れ確認。
- 反映・確認済(2026-12-21 v20.45): 本番Supabase（Phase 1〜3 SQL＆Edge Functions）反映後、GitHub Pagesへpush（`9efcd6b`）＋曲画面の `getSongsForCurrentScope` 未定義を即時修正・再push（`5252e21`）し、公開URLで全17画面＆モバイル幅390px表示をコンソール/HTTPエラー0件で統合検証完了。
- 次: GoogleドライブGAS（`docs/drive_upload_gas.gs` 未反映の場合は新バージョンデプロイ）の確認と、部活実機運用での新規要望・フィードバック対応（未対応バックログ0件）。
- 完了(2026-12-22 v20.46): GAS（`choirlg 録音・動画アップローダー`）を既存ID保持のままバージョン4へ再デプロイ完了。ブラウザ「戻る」ボタンでChromeホーム画面へ抜けないよう History API ガード＆アプリ内履歴復元（通知パネル→モーダル→ドロワー→直前タブ→ホーム留まり）を実装（`js/app.js`, `index.html`, `sw.js`）。
- 次: 実機スマホ（Chrome/PWA）で戻るボタン動作（モーダル閉じ・タブ戻り・ホーム留まり）を確認し、運用フィードバック対応。
- 完了(2026-12-22 v20.47): サイドバー事務タスク件数を期限1か月以内（超過・未設定含む）に絞り込み、ホーム画面に自分の残り事務タスクカード＋1日1回の初回起動リマインドモーダルを追加（`js/admin_tasks.js`, `js/app.js`, `js/today_plans.js`, `index.html`, `sw.js`）。
- 次: 実機でサイドバー件数絞り込み・ホーム残りタスクカード・1日1回リマインド表示と戻るボタン動作を確認。
- 完了(2026-12-22 v20.48): 本番日付更新時に紐づく未完了事務タスク（親期限・全サブタスク期限・説明文の旧本番日・年度）を差分シフトで一括同期する機能と、すでにズレている既存タスク用の1タップ同期ボタンを追加（`js/events.js`, `js/admin_tasks.js`, `index.html`, `sw.js`）。
- 次: 実機でコンクール日付ズレ既存タスクの1タップ同期および本番日付変更時の自動連動を確認。
- 修正・反映済(2026-12-22 v20.49 / 緊急): `notifications.source_memo_id` 欠落によるつぶやき投稿失敗に対し、カラム・重複防止ユニークインデックス・`push_delivery_logs` 補完＋`notify_on_memo_insert()` ベストエフォート保護（`EXCEPTION WHEN OTHERS`）を作成・本番DB適用し、全体共有投稿成功＆通知重複なしを確認（`docs/migration_fix_notifications_source_memo_id.sql`, `docs/MIGRATION_CHECKLIST.md`）。
- 次: 実機で通常運用（つぶやき投稿・本番日付同期・戻るボタン・事務タスクリマインド）の継続確認（DB先行マイグレーション順序を厳守）。
- 完了(2026-12-22 v20.50): SWの `?v=` 付き静的資産（JS/CSS/画像）をCache-First化（HTMLはNetwork-First維持）し、起動時・`deltaOnly`復帰時のSupabaseクエリを1ラウンド統合＋低頻度10クエリ（`competition_*`/`post_*`/`voice_library_items`/`exercise_catalog`）を対象タブ初回表示時の遅延取得へ移行（`sw.js`, `js/core.js`, `js/app.js`, `index.html`）。
- 次: ユーザー確認後に `git commit & push` し、実機で初回起動・2回目起動（SWキャッシュヒット）・大会記録/つぶやき/発声ライブラリ各タブ初回遷移時の自動取得を確認。
- 反映・確認済(2026-12-22 v20.50 / `39f009f`): `origin/main` へ commit & push 完了後、公開URLで `sw.js` (`choirlog-cache-v20.50`) 配信・`?v=20.50` 全21件の2回目リロード200応答・対象タブ（本番/大会記録・みんなのつぶやき・発声ライブラリ等）初回遷移時の遅延データ表示をコンソール/HTTPエラー0件で確認（CacheStorage実体は環境制約上未直接参照）。
- 次: 実機スマホ（Chrome/PWA）でのSWキャッシュヒット確認および通常運用の新規要望・フィードバック対応（未対応バックログ0件）。
- 完了(2026-12-22 v20.51): DB3画面（`js/song_database.js`, `js/library.js`, `js/venues.js`）を「最小情報の一覧カード→タップで詳細モーダル/シート」の2階層に統一し、一覧タグ・0件表示・上部フィルター群を大幅圧縮（`index.html`, `sw.js` 更新）。
- 次: ローカル/実機でDB3画面の視認性を確認し、必要に応じて他画面（つぶやき一覧・課題整理・過去ステージ履歴・メニュー階層）のタグ・情報階層整理へ進む。
- 完了(2026-12-22 v20.52): みんなのつぶやき（`js/record_diary.js`, `js/memo_tags.js`）・課題整理（`js/tasks.js`）・過去ステージ履歴（`js/stage_history.js`）の上部フィルタと一覧タグ/ボタンを削減し、タップ詳細モーダルの2階層へ整理（`index.html`, `sw.js` 更新、全JS構文＆CSSクラス検証済）。
- 次: ローカル/実機で6画面（DB3画面＋つぶやき・課題整理・過去ステージ履歴）の2階層UI動作を確認し、ユーザー確認後に `git commit & push`（必要ならメニュー階層の整理へ進む）。
- 完了(2026-12-22 v20.53): メニュー階層を5グループ（練習・日常／タスク・連絡は初期展開、書庫・検索／予定・メニュー作成／部活管理・設定は初期折りたたみ＋要対応バッジ集約＋下部ユーティリティ行）へ整理し、6画面＋メニューのPC/モバイル390px検証で発見した会場詳細シートの`fixed`見切れ（`.animate-fade`の`transform`残存修正＋シート外出し）とつぶやき5タブ文字切れを修正・全PASS確認（`js/app.js`, `js/venues.js`, `js/record_diary.js`, `index.html`, `sw.js`）。
- 反映・確認済(2026-12-22 v20.53 / `c68f454`): `origin/main` 同期済を確認し、公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）で `sw.js` (`choirlog-cache-v20.53`)・CSS/JS (`?v=20.53`) 配信・左メニュー5グループ・モバイル390px表示をエラー0件で確認。
- 完了(2026-12-22 v20.54): 事務タスクテンプレート編集機能（`app_meta.admin_task_templates` 遅延取得・保存・初期設定リセット、顧問＋部長/副部長書込許可RLS、共通タスク/イベント別テンプレの項目追加・編集・順序変更・削除・新規テンプレ作成モーダル：`docs/migration_admin_task_templates.sql`, `js/admin_task_templates.js`, `js/admin_tasks.js`, `js/core.js`, `index.html`, `sw.js`）を実装し全構文・ロジック・CSSクラス検証済。
- 次: ユーザー確認後に本番Supabaseへ `docs/migration_admin_task_templates.sql` を適用 → `git commit & push` → 公開URLでテンプレート編集・保存・初期値リセットの実機確認。
- 反映・確認済(2026-12-22 v20.54 / `8391b0c`): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `docs/migration_admin_task_templates.sql` 適用＆RLS検証後、`origin/main` へ push し、公開URLでテンプレート項目追加・保存永続化・初期設定リセット原状復帰・モバイル390px表示をエラー0件で確認完了。
- 次: 実機運用（スマホ/PWA・部長/副部長アカウントでのテンプレ編集含む）の継続確認と新規要望・フィードバック対応（未対応バックログ0件）。
- 完了(2026-12-22 v20.55): 事務タスク一覧の日付順フラット表示（初期表示）＆行事別アコーディオン切替・バッジ整理・検索部分更新、テンプレ「○月」廃止＆逆算日数順自動整列・詳細折りたたみ、決定キー誤更新防止＆未保存確認、モーダル単一スクロール化によるカーソルずれ対策を実装（`js/admin_tasks.js`, `js/admin_task_templates.js`, `js/core.js`, `index.html`, `sw.js`）。
- 反映・確認済(2026-12-22 v20.55 / `573d585`): `origin/main` へ push 後、公開URL（モバイル390x844）で `?v=20.55` 全21件配信・事務タスクの日付順/まとまり別切替・テンプレ「○月」廃止・逆算日数順自動整列・Enter誤送信防止をコンソール/HTTPエラー0件で確認完了。
- 次: 実機（スマホ/PWA・部長/副部長アカウント）での通常運用確認と新規要望・フィードバック対応（未対応バックログ0件）。
- 完了(2026-12-22 v20.56): 事務タスクの複数本番紐づけ（`admin_tasks.event_ids`・複数選択ピッカー・本番カードの「🔗 既存タスクを紐づけ」モーダル）と、全タスク終了＝Museテンプレ更新依頼連携（`request_muse_template_update` RPC・親タスク終了時の自動依頼・Muse画面での更新案レビュー＆反映・`muse-api` `/context` テンプレ同梱）を実装し全JS構文・CSSクラス検証済（`docs/migration_admin_tasks_multi_events_muse.sql`, `js/admin_tasks.js`, `js/events.js`, `js/muse.js`, `supabase/functions/muse-api/index.ts`, `index.html`, `sw.js`）。
- 修正・反映済(2026-12-22 v20.56): 本番Supabaseへ `migration_admin_tasks_multi_events_muse.sql` 適用＆`muse-api` 再デプロイ完了。サブタスク追加・テンプレ項目追加時にモーダルやピッカーが画面外へ飛ぶ/隠れるUI不具合（`#modal-overlay` の `overflow: clip`・高さバジェット修正、サブタスク追加欄の上部配置、担当者ピッカー＆追加項目の `#modal-box` 内自動スクロール、モバイル行崩れ解消：`index.html`, `js/admin_tasks.js`）を修正し `origin/main` へ push。
- 次: 実機（スマホ/PWA）で複数本番紐づけ・親タスク終了時のMuse依頼・サブタスク追加UIの通常運用確認。
- 完了(2026-12-22 v20.57): 年間指導計画（年度別編集・前年度複製・本番/大会記録/会場DB自動連動・活動日数/時間集計・管理職提出用A4印刷＆ワンボタンPDF生成）とGoogle Classroom/カレンダー読み取り連携（初期値「R.8年度 合唱部」/「R.8年度　合唱部 2026」設定可・`app_secrets`秘匿・自動確認＆手動取込・変更通知＆削除予定保留確認）を実装（`docs/migration_annual_plan_gcal.sql`, `docs/google_classroom_calendar_gas.gs`, `supabase/functions/google-sync/index.ts`, `js/annual_plan.js`, `js/core.js`, `js/app.js`, `js/tutorial.js`, `index.html`, `sw.js`）。全23ファイル構文・CSSクラス・集計ロジック検証済。
- 次（DB先行適用順序を厳守）: ①本番Supabaseで `docs/migration_annual_plan_gcal.sql` を先行実行 → ②`supabase functions deploy google-sync --no-verify-jwt` をデプロイ → ③ユーザー確認後に `git commit & push` → ④読み取り専用GAS（`docs/google_classroom_calendar_gas.gs`）デプロイ・連携登録＆実機で取込・A4 PDF出力を確認。
- 修正・確認済(2026-12-22 Nightly AIバッチ): Actions run #9失敗原因（プライマリ5分ハング`fetch failed`＋503過負荷での一部失敗`calls:2, failed:1`）を特定し、`scripts/consolidate-daily.mjs` に60秒タイムアウト・5xx/timeout再試行・ロックTTL15分＋2分毎延長・partial警告化＆Job Summary出力を実装して単体push（`0f786c4`）。`workflow_dispatch`（run `51005720320`）で `calls:6, succeededCalls:6, failed:0`（7m40s）の成功を確認済。
- 次: 上記 v20.57（年間指導計画・Googleカレンダー連携）のDB先行マイグレーション適用・`google-sync` デプロイ・フロント反映と実機確認。
- 反映・確認済(2026-12-22 v20.57.1): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `migration_annual_plan_gcal.sql` 先行適用＆検証・`google-sync` デプロイ後、`origin/main` へ push（`ca37158`）し、公開URLで年間指導計画・本番6件/活動集計連動・連携設定/Edge疎通・管理職提出用A4 PDF生成・モバイル390px表示をエラー0件で確認（初回ガイド重複表示も `annual_plan.js?v=20.57.1` で修正）。
- 次: 顧問Googleアカウントで読み取り専用GAS（`docs/google_classroom_calendar_gas.gs`）をウェブアプリとしてデプロイし、ChoirLog「📅 Classroom・カレンダー連携設定」へURL/トークンを登録して実カレンダー予定の取込を実機確認。
- 完了・反映済(2026-12-22 v20.58): 教育委員会Workspace制限（Webアプリ全員公開・外部共有不可）に対応するため、学校GAS定期送信（Push）モード（URL不要・トークン定数時間照合 `push_ping`/`push_events`、`pushCalendarToChoirLog`/`setupAutoSyncTrigger15Min`：`docs/migration_gcal_push_mode.sql`, `supabase/functions/google-sync/index.ts`, `docs/google_classroom_calendar_gas.gs`, `js/annual_plan.js`, `index.html`, `sw.js`）を本番DB・`google-sync`・GitHub Pagesへ反映。
- 次: ①学校GASへ最新 `docs/google_classroom_calendar_gas.gs` とトークンを設定して初回取込＆15分トリガー登録を確認、②**Gemini API廃止・Muse完全一本化（＋即時補助のローカルルール化）**の設計・実装へ進む。
- 完了(2026-12-22 v20.59): ①学校GAS（Push方式）初回取込・15分自動同期トリガー確認完了。②Gemini APIを全面廃止し、即時補助（発声タグ/ポイント補完・関連本番候補・マイルストーン自動グループ案・過年度集計）をローカルルール化、課題整理・マイルストーン提案・大会傾向分析・夜間バッチを `muse_requests` / `muse-api` へ完全一本化（`docs/migration_muse_unify_v20_59.sql`, `supabase/functions/muse-api/index.ts`, `supabase/functions/gemini-assist/index.ts`, `scripts/consolidate-daily.mjs`, `.github/workflows/daily-consolidate.yml`, `js/core.js`, `js/app.js`, `js/library.js`, `js/record_diary.js`, `js/tasks.js`, `js/event_records.js`, `js/muse.js`, `index.html`, `sw.js`）。全23スクリプト構文検証済。
- 次（DB先行適用順序を厳守）: ①本番Supabase（`hcqthvfcmbhyrhqacqwx`）で `docs/migration_muse_unify_v20_59.sql` を先行実行 → ②`supabase functions deploy muse-api --no-verify-jwt`（および `gemini-assist` スタブ更新または削除）をデプロイ → ③ユーザー確認後に `git commit & push` ＆公開URL実機確認（GitHub Secretsの `GEMINI_API_KEY` 削除可）。
- 反映・確認済(2026-12-22 v20.59.1): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `migration_muse_unify_v20_59.sql` 先行適用＆検証・`muse-api`/`gemini-assist` デプロイ後、`origin/main` へ push（`4b843f0`）し、公開URL（PC/モバイル390px）でGemini設定廃止・ローカル自動補完・課題整理/Muse連携表示をエラー0件で確認（`library.js` 補助文言1行も `v20.59.1` で更新）。
- 次: 実機運用（Museワーカーによる新規3種依頼処理・夜間Actions自動起票の確認、任意でGitHub Secrets `GEMINI_API_KEY` 削除）および新規要望・フィードバック対応（未対応バックログ0件）。
- 完了(2026-12-22 v20.60): ①Googleカレンダー双方向同期＆混入防止（過去・説明会/通知遮断、削除復活ブロック、不要取込一括整理、カレンダー活動日・時間の練習計画＆7日バー反映、承認済予定の `calendar_outbox` 自動書き戻し）と、②本番当日スケジュール逆算ビルダー（集合/必着逆算、Googleマップ＆到着時刻指定Yahoo!/ジョルダン乗換検索、資料添付・しおり印刷、事務タスク直結作成＆完了報告）を実装（`docs/migration_gcal_filter_v20_60.sql`, `supabase/functions/google-sync/index.ts`, `docs/google_classroom_calendar_gas.gs`, `js/event_schedule_builder.js`, `js/core.js`, `js/today_plans.js`, `js/annual_plan.js`, `js/events.js`, `js/admin_tasks.js`, `js/admin_task_templates.js`, `index.html`, `sw.js`）。
- 次（①SQL適用完了済・残り②③から即時実行）: ①本番Supabase（`hcqthvfcmbhyrhqacqwx`）で `docs/migration_gcal_filter_v20_60.sql` 適用完了済 → ②`npx supabase functions deploy google-sync --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt` デプロイ（ユーザー承認済） → ③`git commit & push`（ユーザー承認済）＆公開URL実機確認（学校GAS貼り替え案内）。
- 反映・確認済(2026-12-22 v20.60.1): `google-sync` 本番デプロイ（bulk upsert `defaultToNull: false` ＆ `ical_uid` 補完修正込み）、GitHub Pages 反映（`?v=20.60` 全7JS HTTP 200）、学校GAS（`無題のプロジェクト` / `コード.gs` 全771行・既存トークン保持）更新＆`pushCalendarToChoirLog` 双方向同期成功（カレンダー「R.8年度　合唱部 2026」取得98件・更新2件）を確認完了。
- 次: 公開URL実機で ①Googleカレンダー設定＆不要取込整理・練習計画/7日バー連動、②本番当日スケジュール逆算ビルダー（経路検索・資料・事務タスク直結）の通常運用確認（未対応バックログ0件）。
- 完了(2026-12-23 v20.61 / `d627cb6`): 「本番の予定作成・管理」右側一覧を今後の本番のみ初期表示に整理し、終了済みの本番を新しい順の初期折りたたみ（過去分編集中のみ自動展開）＋「過去ステージ履歴」導線に変更（`js/events.js`, `index.html`, `sw.js`）。`origin/main` 反映済。
- 完了(2026-12-23 v20.62): パーリー予定作成権限開放＋横浜市施設予約URL一括補完＋Googleカレンダー4種別（部活練習/本番/🎉企画/👥一部部員＋休み）拡張・既存取込再分類（`docs/migration_plan_branches_v20_62.sql`, `supabase/functions/google-sync/index.ts`, `js/core.js`, `js/venues.js`）、練習＆本番当日行程の「🔀 分岐（同時並行）」と企画/一部部員予定の7日バー・ホーム・日誌並列表示（`js/today_plans.js`, `js/record_diary.js`, `js/event_schedule_builder.js`）、本番一覧の視認性刷新（`js/events.js`）、カレンダー削除済通知一括整理＆種別手動固定UI（`js/annual_plan.js`, `index.html`, `sw.js`）を実装。全JS/TS構文・CSS・分類20ケース検証済。
- 完了(2026-12-23 v20.62 追記): サブタスクへの「🗓️ 当日予定・経路作成」明示紐づけ（本番／ホール・外部練習日対応）＋「ホール練習（外部会場練習）」逆算タスクテンプレ＋練習日用当日予定ビルダー＆保存RPC（`daily_plans.day_schedule` / `save_plan_day_schedule`）＋ホーム/日誌/予定作成での外部会場自動検知・作成促進・しおり印刷を実装（`docs/migration_plan_branches_v20_62.sql`, `js/event_schedule_builder.js`, `js/admin_tasks.js`, `js/admin_task_templates.js`, `js/core.js`, `js/today_plans.js`, `js/record_diary.js`, `index.html`）。
- 反映済(2026-12-23 v20.62): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `docs/migration_plan_branches_v20_62.sql` 先行適用・`google-sync` 本番デプロイ・GitHub Pages（`origin/main`）反映完了。
- 次: 公開URL実機で ①ホール練・外部会場の当日予定作成＆サブタスク直結提出、②カレンダー削除済31件の一括整理＆企画/一部部員予定表示、③練習/本番の同時並行「🔀 分岐」＆横浜市施設予約リンクの動作確認。

- 完了(2026-12-23 v20.63 / Quick Wins Phase 1〜2): `#10,#12,#16,#20,#25,#26(SQL削除),#28(CSV無害化),#30,#33(二重送信/冪等ID),#34,#37,#38,#42` を実装し全JS構文・HTML重複ID・CSSクラス検証済（ローカル未コミット）。
- 要反映（ユーザー確認後）: 本番Supabaseで `docs/migration_quick_wins_v20_63.sql` を先行実行し、GitHub Secrets `SUPABASE_URL`/`SUPABASE_ANON_KEY` 確認後に `git commit & push`。
- 次: **Phase 3（B. 本命アップデート：`#1〜#5,#7,#9,#27〜#29,#31〜#33[録音チャンク永続化],#36`）** → **Phase 4（C. 足腰の強化：`#6,#8,#11,#13〜#15,#17〜#24,#26[合言葉強化],#35,#39〜#41,#43`）** を順次実装。

- 完了(2026-12-23 v20.64 / Phase 3 本命アップデート): 権限・秘匿基盤(`#27〜#29` Drive Edge経由化・欠席理由/メール保護・当日予定公開/代理欠席/自動同期制限)、整合性・冪等化・録音チャンクIDB保護(`#31〜#33`)、起動スケルトン・JS遅延読込・O(1)索引(`#9,#36`)、UI簡素化＆自パート課題完了/却下Undo(`#1〜#5,#7`)を実装・全23JS/CSS検証済（未コミット）。
- 要反映（DB先行順・ユーザー確認後）: `migration_quick_wins_v20_63.sql` → `migration_phase3_1_security_privacy_v20_64.sql` → `migration_phase3_2_integrity_atomic_v20_64.sql` → `migration_phase3_4_member_tasks_v20_64.sql` 実行 → Edge Functions (`drive-upload`,`google-sync`,`muse-api`) ＆ `docs/drive_upload_gas.gs` 反映 → `git commit & push`。
- 次: **Phase 4（C. 足腰の強化：`#6,#8,#11,#13〜#15,#17〜#24,#26[合言葉ハッシュ化],#35,#39〜#41,#43`）** を実装する。

- 完了(2026-12-23 v20.65 / Phase 4 足腰の強化・全43項目完了): 合言葉bcrypt化＆ロックアウト(`#26`)・`notification_reads`分離(`#39`)・提出必須のみ顧問確認(`#6`)・Muse期限＆15分リース(`#40`)・タスク逆算オフセット同期(`#43`)・状態/JST/Realtime/SW SRI一元化(`#18〜#22,#24,#35`)・Push一本化/`gemini-assist`廃止/a11y/IME検索/CSV自動判別＆差分プレビュー(`#8,#11,#13〜#15,#41`)・`supabase/migrations`整理＆単体テストCI＆週次暗号化バックアップ(`#17,#23,#40`)を実装し `npm test` 全12スイートPASS（未コミット）。
- 要反映（DB先行順・ユーザー承認後）: `supabase/migrations/20261223010000_v20_63_quick_wins.sql` 〜 `20261223050000_v20_65_phase4_foundation.sql` を番号順実行 → Edge Functions (`send-push`,`muse-api`,`google-sync`,`drive-upload`) デプロイ＆旧 `gemini-assist` 削除 → `git commit & push`。
- 次: ユーザー承認後に本番DB・Edge Functions・GitHub Pagesへの順番反映と実機受け入れ確認（および任意でGitHub Secrets `SUPABASE_DB_URL`/`BACKUP_PASSPHRASE` 登録）。
- 反映済(2026-12-23 v20.65): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `v20.63`〜`v20.65` 全5マイグレーション適用＆RLS/bcrypt移行検証、Edge Functions 4種デプロイ＆旧 `gemini-assist` 削除、`origin/main` への `git push` を完了。
- 次: 公開URL実機（スマホ/PWA）での v20.65 受け入れ確認、録音/予定表GAS（`docs/drive_upload_gas.gs`）更新確認、任意でGitHub Secrets（`SUPABASE_DB_URL`/`BACKUP_PASSPHRASE`）登録と旧 `GEMINI_API_KEY` 削除。

- 完了(2026-12-24 v20.66→v20.67): マイルストーン類似判定（曲名除去・数字一致必須）で重複作成防止＋「🧹類似を統合」（archived化）、Muse分類依頼の重複防止（待機/処理中ガード・承認待ち候補の除外を手動/夜間/`muse-api` suggestionsの3層）、MS提案依頼へ既存MS同梱・`/context` の `open_milestones` 列誤り修正。v20.66で `core.js` の `CHOIR_APP_VERSION` 更新漏れ（遅延読込JSが旧版になる）とBOM混入を v20.67 で修正。検証: 単体/モック計26項目＋`npm test` 12件PASS（`tasks.js`, `muse.js`, `consolidate-daily.mjs`, `muse-api/index.ts`, `core.js`, `app.js`, `index.html`, `sw.js`）。
- 次: v20.67 を push → `npx supabase functions deploy muse-api --project-ref hcqthvfcmbhyrhqacqwx --no-verify-jwt` → 実機で「類似を統合」と分類依頼の連打時の挙動を確認。バージョン更新時は `core.js`/`app.js`/`sw.js`/`index.html` の4か所を必ず揃え、PowerShellではBOMなしで保存する。

- 完了(2026-12-24 v20.68): 当日予定ビルダーを練習予定タイムテーブルと同じ手動方式に変更(各行の開始/終了を選択・他行は自動で動かない・先頭/末尾へのワンタップ行程追加・標準行程は明示ボタンのみ)＋本番日の練習日予定作成を本番側へ誘導(js/event_schedule_builder.js のみ、DB変更なし)。
- 次: 実機でUI確認。任意で「今日」画面に本番の当日予定を表示(today_plans.js)。

- 完了・反映済(2026-12-25 v20.69): マイルストーン統合・整理モーダルを刷新（分野別最大4枠・区間別・近接類似・手動選択マージ・現役全曲一括整理・空MS整理・直前Undo、曲画面にも導線追加）＋提案/夜間バッチでの既存MS優先統合による乱立防止（`js/tasks.js`, `js/songs_events.js`, `scripts/consolidate-daily.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`）。`npm test` 全12件PASS、`origin/main` へ push 済。
- 次: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）の「曲・マイルストーン」または「課題・マイルストーン」の「🧹 統合・整理」から既存マイルストーンの一括統合を実機確認。

- 完了・反映済(2026-12-25 v20.70): 親マイルストーン最大3枠（分野3枠／区間3枠）＋小マイルストーン（`milestones.parent_id`）2階層・統合/小目標収納モーダル・上限3枠自動振り分け・曲/課題/予定作成UI連動・単体テストを実装（`supabase/migrations/20261225010000_v20_70_sub_milestones.sql` 本番DB適用済、`npm test` 全13件PASS、`origin/main` へ push 済）。
- 次: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）で `v20.70` の「🧹 3枠＋小目標に整理」・親配下の「＋小目標」作成/達成チェック・練習予定作成連動を実機確認。

- 完了(2026-12-25 本番MS整理): 本番DBで肥大化していた3曲のマイルストーン（計41件→12件）を整理。課題移行済の空旧世代MS 29件を `archived` 化（`冬の底で` の `linked_issues` 1件は親MSへ引き継ぎ）し、`影絵` 22→親3枠＋小目標1件、`冬の底で` 13→親3枠、`たましいのスケジュール` 4→親3枠へ統合完了。
- 次: 実機で整理後のマイルストーン表示確認。必要に応じて①Muse提案反映時に空になった旧MSの自動アーカイブ対応（`js/tasks.js`）、②重複課題（`冬の底で`3組・`Salve Regina`1組）の整理を実施。

- 完了(2026-12-25 v20.71): 更新通知バー（`#sw-update-toast`）およびアクショントーストの白文字が背景透明で見えなくなる不具合を修正（`css/tailwind.css` に `.bg-indigo-700`/`.bg-emerald-700`/`.bg-rose-700` 追加＋`js/app.js`・`js/core.js` に背景色フォールバック設定、`index.html`・`sw.js` 含め `20.71` 更新、`npm test` 全13件PASS）。
- 次: `v20.71` を `origin/main` へ push して公開URL実機で更新通知バー・整理後マイルストーンの表示を確認。

- 完了(2026-12-25 v20.72): 管理職提出用PDFの位置ずれ・見切れ修正（`html2pdf` 廃止→A4ページ自動分割＋座標`(0,0)`隔離クローンで `html2canvas`+`jsPDF` 直接出力）と、月別練習計画予定表（1日〜末日自動作成・日別微調整・考査休み一括設定・確認印欄・A4縦1枚プレビュー/PDF/印刷）を実装（`js/annual_plan.js`, `index.html`, `js/core.js`, `js/app.js`, `sw.js`、`npm test` 全13件PASS、DB変更なし）。
- 次: ユーザー確認後に `origin/main` へ commit & push し、公開URL実機（PC・スマホ）で年間指導計画PDFと月別練習計画予定表PDFのダウンロード・印刷を確認。

- 完了・反映済(2026-12-25 v20.73 / `e4cdf54`): ①Muse提案反映時に空になった旧MSの自動アーカイブ対応（`js/tasks.js`, `tests/pure.test.mjs` 全14件PASS）、②本番DB重複課題4組（`冬の底で`3組・`Salve Regina`1組）整理用のべき等SQL作成（`docs/cleanup_duplicate_tasks_20261225.sql`）、③「今日」画面への本番当日予定表示＆`today`タブ遅延依存追加（`js/today_plans.js`, `js/event_schedule_builder.js`, `js/app.js`, `js/core.js`, `sw.js`, `index.html`）を実装・pushし、公開URLで v20.72（年間指導計画PDF・月別練習計画予定表PDF）と v20.73 の正常動作をエラー0件で確認。
- 確認・完了(2026-12-25 v20.74): ①本番DB重複課題整理SQLの適用結果（`冬の底で`11件・`Salve Regina`2件・重複0件）を公開URLで確認済、②課題詳細モーダル（`js/tasks.js` `tkOpenTaskDetailModal`）へ `tkCanEdit()` 権限者向けの編集フォーム（タイトル・詳細・小節/`measure_sort`自動算出・パート・分野タグ）と削除＆`TK.lastUndo`1タップ復元を追加（`js/tasks.js`, `tests/pure.test.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`npm test` 全15件PASS）。
- 完了(2026-12-25 v20.75): 定期演奏会向け進行表パックを本番当日予定ビルダーへタブ統合（`js/concert_sheet.js` 新規作成、`js/event_schedule_builder.js` 4タブ化［進行表・プログラム自動時刻計算＆舞台設営・係分担表・積込リスト］＋担当者欄/ベル・休憩種別＋4種シート選択A4印刷/PDF・掲示用大きめ文字モード、`js/annual_plan.js` PDF関数公開、`index.html`/`js/core.js`/`js/app.js`/`sw.js` `v20.75` 更新、`npm test` 全16件PASS・DB変更なし・未push）。
- 反映・確認済(2026-12-25 v20.75 / `a302a92`): `origin/main` へ commit & push 完了後、公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）にて `concert_sheet.js?v=20.75` 遅延読込・4タブ（進行表/プログラム自動計算/係分担/積込リスト）・4種シート選択＆掲示用大きめ文字PDFダウンロード・モバイル幅390px表示をHTTP/コンソールエラー0件で確認（データ無変更）。
- 完了・反映済(2026-12-25 v20.76 / `ebe6eca`): プログラム編集の4改善（①「ピアノなし」選択＆譜面台/譜めくり自動解除、②押しやすい「▲上へ/▼下へ」＋順番直接セレクト移動、③転換時間あり行の「🔄 転換指示」欄＆印刷出力、④ビルダーモーダルの `lockClose`［背景/Esc/戻る無効化・未保存確認・印刷モーダル復帰］）を実装し `npm test` 全17件PASS、`origin/main` へ push 済（DB変更なし）。
- 完了(2026-12-25 v20.77): プログラム進行表へ細かい進行行（`rowType:'action'`：誰が／出発／行き先・捌け先／きっかけ・10種プリセット・任意上下挿入・画面＆印刷出し入れ）、舞台図・立ち位置図（画像/PDFアップロード・URL・本番カード表示・A4印刷/PDF同梱）、舞台設営の前曲自動引き継ぎ＆同部/全曲下方反映を追加（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `tests/pure.test.mjs`, `index.html`, `js/core.js`, `js/app.js`, `sw.js`、`npm test` 全18件PASS、DB変更なし）。
- 次: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）実機で `v20.77`（細かい進行の出し入れ・捌け先設定・舞台図登録/印刷・舞台設定の下方引き継ぎ）を確認し、新規要望・フィードバックへ対応。
- 完了(2026-12-25 v20.78): 本番登録曲取込（`st.label`・無伴奏判定・進行行維持マージ）と進行表反映の上書き更新・旧重複行自動除去・1ベル/本ベル/ロビー演奏時刻修正・早朝`+12時間`一括補正、およびA4横幅100%自動改ページ分割＋白基調・部見出し帯・階層強調の印刷/PDFデザイン刷新＆紙面プレビューを実装（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `tests/pure.test.mjs`, `index.html`, `js/core.js`, `js/app.js`, `sw.js`、`npm test` 全19件PASS・未push）。
- 反映・確認済(2026-12-25 v20.78 / `bfefbb6`): `origin/main` へ push 後、公開URL（`定期演奏会` ビルダー・DB無変更のメモリ上検証）にて `?v=20.78` 配信・早朝`+12時間`一括補正（`05:30→17:30`＆重複行`14→7`件解消）・進行表再反映時の重複0件・登録曲取込・白基調A4全5ページプレビュー＆PDF生成をHTTP/コンソールエラー0件で確認。
- 完了・反映済(2026-12-25 v20.79 / `0c6a050`): 当日予定・進行表ビルダー（`プログラム`・`進行表・経路`・`係分担`）のグリッド入力 `w-full min-w-0` 付与とスマホ幅での演奏/転換入力 `col-span-2 sm:col-span-1` 折り返し・保存ボタン調整を実装・pushし、公開URLモバイル390x844で横はみ出し0件（最大 `right: 347px` <= `378px`）・エラー0件を確認（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`）。
- 次: 実機で `定期演奏会` の「🕔 ＋12時間一括補正」実行＆保存による本番データ確定、および通常運用の新規要望・フィードバック対応（未対応バックログ0件）。

- 完了・反映済(2026-12-25 v20.80 / `d18b91a`): ①当日予定の「外部練習・企画日」名称統一＆企画日対応＋定演複数テンプレ（プログラム4構成・係2種）、②宣伝・挟み込み等の練習カウント除外（自動判定・既存一括再分類・ホーム1タップ種別変更）、③名簿の重複候補検出＆顧問削除RPC、④進行表/プログラムの「＋下に作成」、⑤進行内タスク＆当日1タップ完了チェックRPCを実装し、本番Supabase・`google-sync`・GitHub Pages（`origin/main`）へ反映完了（`npm test` 全20件PASS）。
- 次: 公開URL実機で ①27日の宣伝予定除外・ホーム種別変更、②名簿の重複メンバー削除、③進行表「＋下に作成」・進行内タスク完了チェック・定演複数テンプレを確認し、新規要望へ対応。

- 完了・反映済(2026-12-25 v20.81): 公開URLで v20.80 全機能を確認し、残存していた 12/27 宣伝日の自動生成練習枠（`reclassify_promo_calendar_items` 文分離修正＋フロント孤児ガード：`js/core.js`, `js/today_plans.js`, `js/annual_plan.js`）と新規サブタスク旧表記1箇所（`js/admin_tasks.js`）を修正・本番DB＆Pages反映（`npm test` 全21件PASS）。
- 完了・確認済(2026-12-26 v20.82 / `ee5e359`): ①進行内タスクの `▲`/`▼` 順序入れ替え＆縦2段コンパクトカードUI化（横はみ出し0）、②係分担プルダウン連動＋同時刻の係/兼任重複チェック＋A4配布用「係別時間割シート」印刷/PDF出力を公開URL（HTTP 200・エラー0件）で確認済、③`advisor_delete_member_profile` 本番適用後に `藤嶋千陽`（スペースなし）→ `藤嶋 千陽` 統合削除を完了（重複候補は `山川愛禮`×2 のみ）。
- 完了・反映済(2026-12-26 v20.83): 名簿一覧モーダル（`js/app.js` `openMemberRosterModal`）の視認性改善（常時フォーム露出を廃止し「コンパクト閲覧カード＋編集ボタンでインライン展開」化、指導/期生グループ見出し・氏名/パート/役職検索・役職サマリー折りたたみ・二重スクロール解消、`index.html`/`sw.js`/`js/core.js`/`js/app.js` `v20.83` 更新、`npm test` 全22件PASS、`origin/main` push済）。
- 次: 公開URL実機で名簿一覧の表示・操作を確認、`山川愛禮`×2の統合削除や追加要望へ対応。

- 完了・反映済(2026-12-26 v20.84): 定期演奏会の係分担に生徒チップ選択UI（`memberIds`＋期別一括選択・卒業生/外部の直接入力＆`×`削除・旧データ互換・`nickname`修正）、進行表当日タスクとの双方向リンク、担当プルダウンの学年（期）グループ選択＋任意係の即時創出（「卒業生」等）、生徒・外部メンバー別個人予定表A4/PDF出力を実装（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `tests/pure.test.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`node --test` 全23件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.85): 係プルダウンへ `🔹 その他（他の係以外）` を追加＆分岐ボタン初期値を「元の係／その他」化＋個人予定表/係別時間割の「その他」自動割当、学年（期）取得の `m.cohort` 参照バグ修正、係/学年指定の集合・点呼の他学年漏れ修正、個人予定表の一括出力に「係未割当含む全員」追加（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `tests/pure.test.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`node --test` 全24件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.86): 係分担の連動タスク時間帯ブロック分け＆手入力集合時刻廃止、予定作成ビルダーのスマホ最適化（フル幅・上下sticky固定バー・2×2タブ・コンパクト一覧/個別編集切替・Step2/3＆メモ折りたたみ）、積込リストの2階層セット中身（`subItems`・Enter連続追加・印刷`1-1`インデント出力：`js/concert_sheet.js`, `js/event_schedule_builder.js`, `js/core.js`, `js/app.js`, `index.html`, `sw.js`, `tests/pure.test.mjs`、`node --test` 全25件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.87): 当日進行・予定ビルダー（初詣企画・本番：`js/event_schedule_builder.js`）と練習・企画予定作成（`js/today_plans.js`）の時刻入力を `<input type="time" step="60">` による1分刻みへ変更＋ビルダーに「−1分 / ＋1分」シフトボタン追加（`index.html`, `sw.js`, `js/core.js`, `js/app.js` `v20.87` 更新、`node --test` 全25件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.88): 本番・外部練習/企画カードのひと目サマリー、しおり印刷・定演シート印刷（`.cs-keybar`）、ビルダー内サマリー・提出自動文面から固定の「会場必着・受付」枠を削除し3枠（集合／開始・本番／解散）へ整理（進行表の「必着/受付」行種別・データ互換維持：`js/event_schedule_builder.js`, `js/concert_sheet.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`node --test` 全25件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.89): 今日の練習計画の「カレンダー連携中」UIをタイトル＋種別切替プルダウン（`.quick-cal-kind-sel`）へ整理しスマホはみ出し解消、カレンダー予定タイトル（例：「初詣企画」）の練習ゴール自動混入防止＆企画のみ日の通常練習誤判定を修正（`js/today_plans.js`, `js/core.js`, `supabase/functions/google-sync/index.ts`, `tests/pure.test.mjs`, `js/app.js`, `sw.js`, `index.html`、`node --test` 全26件PASS）。
- 完了・反映済(2026-12-26 v20.90): `daily_plans` 未生成でも `item_kind === 'practice'` カレンダー予定がある日を練習あり判定＆時間帯・注記自動補完（手動OFF優先）とし、「練習お休み（カレンダー予定なし）」と「📅 部活（練習カウント対象）」の矛盾表示を解消（`js/core.js`, `js/today_plans.js`, `tests/pure.test.mjs`, `js/app.js`, `sw.js`, `index.html`、`node --test` 全27件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.91): 予定作成画面（`createPlan`）の軽量化＆UI刷新（毎キー全DOM走査廃止・イベント委譲＆部分再描画によるフォーカス維持、左カラム折りたたみ＆`sticky`見切れ解消、所要時間チップ・`🔗 隙間なく詰める`・種別ワンクリック追加・上部/下部保存バー：`js/today_plans.js`, `tests/pure.test.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`node --test` 全28件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.92): 当日予定・進行表ビルダーをモーダルから専用ページ（`ChoirViews.dayScheduleBuilder`）へ移行し、`reopenSelf` 廃止・タブ切替/戻る未保存確認・編集中Realtime保護・テキスト入力 O(1) 同期＆タイムテーブル部分再描画/イベント委譲を実装（`js/event_schedule_builder.js`, `js/app.js`, `js/core.js`, `index.html`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全29件PASS、`origin/main` push済）。
- 完了・確認済(2026-12-26 v20.93 / `6c8c8be`): 実機確認で発見した当日予定・進行表ビルダー専用ページの `undefined` 表示不具合を修正（`ChoirViews.dayScheduleBuilder` を `render` HTML文字列返却＋`bind` マウント契約へ統一、回帰テスト追加：`js/event_schedule_builder.js`, `tests/pure.test.mjs`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全30件PASS、`origin/main` push済）。公開URL（PC/スマホ390x844）で `v20.90`〜`v20.93` 全項目（1/5カレンダー連携・予定作成・ビルダー専用ページ4タブ/フォーカス維持/未保存確認）をHTTP/コンソールエラー0件で確認完了。
- 完了・反映済(2026-12-26 v20.94 / `c8e1a3d`): 当日予定の係重複判定で「その他／その他の係」設定後に別係を追加すると重複誤検出される不具合を修正（`isConcertOtherAssignee` の表記拡張、`detectConcertRoleConflicts` からの「その他」系除外、個人予定表の `!brIsOther` ガード追加：`js/concert_sheet.js`, `tests/pure.test.mjs`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`npm test` 全31件PASS、`origin/main` push済）。公開URLの定期演奏会ビルダー（分岐・別行とも）で「その他」＋別係の誤検出解消・同係どうしの正常検出・HTTP/コンソールエラー0件を確認完了（DB無変更）。
- 完了・反映済(2026-12-26 v20.95 / `0d812c4`): PDF・印刷出力（進行表・しおり・係分担表・係別時間割・個人予定表）の進行内タスクを `／` 横並びから「1タスク1行・チェックボックス縦整列（長文折り返し時も左端揃え）」へ統一し、A4改ページ高さ見積りへタスク行数を反映（`js/concert_sheet.js`, `js/event_schedule_builder.js`, `tests/pure.test.mjs`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全32件PASS、A4プレビュー4ページ視認性・はみ出し0件確認済、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.96): スマホ幅（390px）の事務タスク画面UI崩れを修正（日付順カード内ボタン群の `shrink-0` 削除による横はみ出し・横スクロール解消、3タブバーの `px-1 whitespace-nowrap text-[10px] sm:text-[11px]` による1行揃え：`js/admin_tasks.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全32件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.97): 事務タスク画面を視認性重視の2階層UIへ刷新（ヘッダー作成3ボタンを「＋ 追加」メニュー化、確認待ち・昨年度候補・検索フィルタを1行折りたたみバー/モーダル化、一覧を「チェック＋14pxタイトル＋1行メタ＋›」へ圧縮し詳細・報告・当日予定・承認・コメント・編集をタップ詳細モーダルへ集約：`js/admin_tasks.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全32件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.98): ホーム画面を2階層UIへ整理（日付バー・全体予定ヘッダー/カレンダー種別バー・発声/パート練カードを圧縮し、タイムテーブル各コマを「時刻＋14pxタイトル＋1行抜粋＋›」へ集約してタップ詳細モーダル `openTodaySlotDetailModal` から録音・曲・発声・パート練へ遷移：`js/today_plans.js`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`npm test` 全32件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.99): 当日予定ビルダーの2階層UI整理（全幅初期コンパクト一覧・タップ単一行展開・シフト折りたたみ・閲覧カード整理）および事務タスク編集モーダルの横はみ出し/サブタスク詳細折りたたみ修正（`js/event_schedule_builder.js`, `js/admin_tasks.js`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`、`npm test` 全32件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-26 v20.100): 公開URL（PC/スマホ390x844）で v20.98/v20.99 をエラー0件で確認し、検出した軽微UI崩れ2点（当日予定ビルダー上部サマリーバー `bg-slate-900`→`bg-navy-900`、ホーム詳細モーダル「🎙️ 録音・✏️ メモする」の `whitespace-nowrap`）を修正（`js/event_schedule_builder.js`, `js/today_plans.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全32件PASS、`origin/main` push済）。
- 次: 公開URL実機で `v20.100` のサマリーバー配色・ボタン折り返し解消を確認し、残りの画面整理や運用フィードバックへ対応する。

- 完了・確認済(2026-12-27 v20.101 / `ef9dcc7`): 本番・ステージ予定（`js/events.js`：コンパクト一覧＋タップ詳細展開・目次タップ自動展開）と欠席・遅刻連絡（`js/absence_advisor.js`：スマホ一覧ファースト＋連絡フォーム開閉・一覧整理）を2階層UIへ整理し `origin/main` へ push 完了。公開URL（PC 1280x800 / モバイル 390x844）で `?v=20.101` 配信・`v20.100`/`v20.101` 全項目（ホーム詳細モーダル・ビルダー上部帯・本番一覧/目次展開・欠席開閉・横はみ出し0）をコンソール/HTTPエラー0件で確認済。
- 次: 残りの画面整理（練習日誌・曲詳細・年間指導計画など）や実機運用で出た新規要望・フィードバックへ対応する（未対応バックログ0件）。

- 完了・反映済(2026-12-27 v20.102 / `5cf242d`): 練習日誌（`js/record_diary.js`）・曲詳細（`js/songs_events.js`）・年間指導計画（`js/annual_plan.js`）の2階層UI整理を `origin/main` へ push し、公開URL（PC 1280x800 / モバイル 390x844）で `?v=20.102` 配信・3画面の全折りたたみ/詳細モーダル動作・横はみ出し0件・コンソール/HTTPエラー0件を確認済。
- 完了・反映済(2026-12-27 v20.103): 残る3画面（顧問BOX `js/absence_advisor.js`・`js/notify.js`、発声/パート練習作成 `js/exercise_part.js`、Muse連携 `js/muse.js`）の2階層UI整理と `v20.103` 更新を完了し `npm test` 全32件PASS・`origin/main` へ push 済（全主要画面の2階層UI整理完了）。
- 確認済(2026-12-27 v20.103 / `0022e05`): 公開URL（PC 1280x799 / モバイル 390x844）で `?v=20.103` 全24件配信・顧問BOX・発声/パート練習作成・Muse連携の全折りたたみ/モーダル/タブ動作・横はみ出し0件・HTTP/コンソールエラー0件を確認（DB無変更）。
- 完了・確認済(2026-12-27 v20.104 / `fdfd9da`): 既存 `other` 種別を「📢 お知らせ・外部演奏会（練習カウント外）」へ整理し、練習休み・7日バー維持のままホームへコンパクト枠表示を追加、`やえいずむ`・外部演奏会案内を `other` 自動分類へ変更（`google-sync` 本番デプロイ＆`origin/main` push 済、テスト全33件PASS、実機で「やえいずむ」の種別切替確認済）。
- 完了・反映済(2026-12-28 v20.105): 進行表PDF出力を `html2canvas` 画像方式から `@media print` ベクターテキストPDFへ移行＆出力モード3分離（全体進行表/係別/個人別）、空チェックボックス除去・固定CSSボックス整列、タイトル重複抑止＆サブタスク担当の差分強調バッジ、同時並行 `rowspan` 廃止＋時刻再掲、`14/54/15/17%` 列幅・会場名省略・開場時刻4枠・空白時間バッファ行・モノクロ高コントラスト配色を実装（`npm test` 全34件PASS、`origin/main` へ push 済）。
- 完了・反映済(2026-12-28 v20.106): 進行表PDF全4パートの表示崩れ・フォント欠落・連動テキストバグを修正（`Yu Gothic`/`Hiragino`/`Meiryo` 優先フォント＆濃色枠バッジ統一、`@media print` `position:static` 解除、同時並行「続き」/係重複/3件連続担当集約、プログラム曲番・余白・動線・少曲部 `tbody` 保護、係分担の自係抽出＆空欄3カラム非表示/空係圧縮、積込リスト空行除外・CSS四角チェック・空欄下 `〃` 抑止：`npm test` 全35件PASS、`origin/main` へ push 済）。
- 完了・反映済(2026-12-29 v20.107 / `409563c`): セキュリティ監査Phase 1〜3堅牢化＋進行表PDF仕上げ修正5項目を本番完全反映済（`origin/main` push・Edge 3関数デプロイ・本番SQL 3本適用・`MUSE_API_TOKEN` 新規発行登録、本番疎通で `anon` 遮断 `401`・`muse-api` 無認証 `401` 確認済、`npm test` 全36件PASS）。
- 完了・反映済(2026-12-29 v20.108 / `009cd34`): 進行表PDF残存バグ5項目修正を `origin/main` へ push。
- 完了・反映済(2026-12-29 v20.109 / `47b630d`): 進行表PDF横断監査修正を `origin/main` へ push。
- 完了・反映済(2026-12-29 v20.110 / `e449871`): 印刷時 `--font-sans` 強制・`font-synthesis:none`/700正規化・`crispEdges` SVG を `origin/main` へ push。
- 完了・反映済(2026-12-29 v20.111 / `31866a9`): 進行表PDF仕上げ修正5項目を `origin/main` へ push（係分担空3カラム非表示・ドアマン/楽屋へ見切れ解消確認済）。
- 完了(2026-12-29 v20.112): 進行表PDF最終調整5項目（`Meiryo`最優先＆`Yu Gothic`除外＋`tabular-nums`、全体進行表2ページ完結余白調整＆担当バッジ`flex:0 0 auto`潰れ解消、積込リスト8列`7/35/7/13/13/13/6/6%`＋縦罫線＋全行`&#9744;`統一＋子項目`└`6px余白、プログラム4列目`19%`＆`[指][伴]`5px gap＆6列目見切れ防止、係分担2ページ圧縮＆大見出し1行統一：`index.html`, `js/concert_sheet.js`, `sw.js`, `js/core.js`, `js/app.js`, `tests/pure.test.mjs`、`npm test` 全36件PASS）。
- 完了(2026-12-29 v20.113): 進行表一括PDF（全7ページ版）の最終仕上げ5点を修正（印刷直前のシステムフォント `<style id="print-system-font-override">` 動的注入＋SW/アセット `20.113` 更新、プログラム部見出し `colspan=6` 固定・`[指][伴]` flex2段＆バッジ保護・`ステージ・部` 30%幅1行化・動線/きっかけ矢印の濃色 `#0f172a` 統一、積込リスト四辺HTMLボックス化＋`line-height:normal`、p.1大見出し横並び固定・`同時並行` 収まり・係分担ラベル余白＆メタ右揃え：`js/concert_sheet.js`, `js/core.js`, `sw.js`, `index.html`, `tests/pure.test.mjs`、`npm test` 全36件PASS）。
- 次: `v20.113` を `git commit & push` 後、実ブラウザでハードリロード（SW更新）して全7ページPDFの最終目視確認を実施。
- 完了・反映済(2026-12-29 v20.114): 進行表印刷/PDF出力の視認性・連動漏れ5項目を改善（印刷フォントを `Hiragino Kaku Gothic ProN / Yu Gothic / Meiryo` へ統一＋`await document.fonts.ready`・`@page @bottom-center` ページ番号・右上出力日、全体進行表5枠サマリー・同時並行重複時刻非表示＆担当バッジ・マイルストーン強調、プログラム設営順統一＆前曲差分ハイライト・休憩後改ページ・曲＋退場行分断防止、係分担の舞台転換/司会プログラム連動・末尾「その他・全体確認」枠・役割メモ表示：`js/concert_sheet.js`, `js/core.js`, `index.html`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全37件PASS、`origin/main` push済）。
- 次: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）をハードリロード（SW `v20.114` 更新）し、進行表一括PDFの出力結果を目視確認する。

- 完了・反映済(2026-12-29 v20.115): 進行表PDF出力・連動ロジック5項目を改修（舞台転換の設営差分を直前転換行統合／休憩紐付け／曲間化しロビー演奏の差分・デフォルト設営バッジ除外、プログラム連動見出し統一＆`[影アナ]`/`[司会]`・ステマネ役割整理、同時並行の重複係バッジ省略＆区切り強化・`全体行動・共通確認`改称・自係`[その他]`非表示・親タイトル補完、未入力セル`—`空欄化、`@page` Chrome自動ヘッダー抑止：`js/concert_sheet.js`, `index.html`, `js/core.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全38件PASS、`origin/main` push済）。
- 完了・反映済(2026-12-30 v20.116): 進行表PDF仕上げ3点を修正（`@page` 上部/下部左右マージンボックスを `content: " ";` 上書き、係分担「アナウンス・影アナ」の本ベル除外［対象指定時除く］＆対象「司会」優先 `[司会]` 付与、「その他・全体確認」内の「全員」バッジ省略：`js/concert_sheet.js`, `index.html`, `js/core.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全39件PASS、`origin/main` push済）。
- 次: 公開URL（`https://yaeichoir-prog.github.io/Choirlog/`）をハードリロード（SW `v20.116` 更新）し、進行表一括PDFの出力結果を目視確認する。

- 完了(2026-12-30 v20.117): 事務タスクの「🔒 顧問のみ表示」を親・サブタスク両対応で実装（DBカラム/RLS/保護トリガー/安全取得RPC `get_visible_admin_tasks`/ワンタップ切替RPC `set_admin_task_advisor_only`/通知遮断・`js/core.js`安全取得＆Realtime防御・`js/admin_tasks.js`作成/編集/詳細の切替ボタン＆一覧バッジ/クイック絞込：`supabase/migrations/20261230010000_v20_117_admin_task_advisor_only.sql`, `js/core.js`, `js/admin_tasks.js`, `index.html`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全40件PASS・未push）。
- 反映・修正・確認済(2026-12-30 v20.118 / `95fe8cd`): 本番DBへ `20261230010000_v20_117_admin_task_advisor_only.sql` 適用＆`v20.117` push 後の実機検証で見つかった `renderAdminTasksView()` ヘッダー誤挿入（`isPastMode is not defined`）を即修正し `v20.118` で push 済（`npm test` 全40件PASS）。公開URLで顧問アカウントによる事務タスク描画・絞込・作成・`get_visible_admin_tasks`/`set_admin_task_advisor_only` RPC HTTP 200・原状復帰・進行表PDFプレビューをエラー0件で確認完了。
- 確認済(2026-12-30 v20.118 非顧問DB検証): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）上でロールバック付き非破壊SQLにより実在の一般部員・部長/副部長アカウント視点で「🔒 顧問のみ表示」全項目を検証し完全PASS（RLS/RPC非表示・サブタスク除外・切替/直接更新/作成拒否・通知0件・部長編集時の顧問専用サブタスク温存＆正規化、`npm test`全40件PASS、DB無変更）。
- 完了(2026-12-30 v20.119): 新機能点検で検出した4件を修正（`update_admin_subtask_atomic`/`add_admin_task_comment` の顧問専用ガード＆非顧問返却サニタイズ、`notify_on_admin_tasks_change` コメント通知復元、一括複製2箇所の `advisor_only` 引き継ぎ、版数 `20.119` 統一：`supabase/migrations/20261230020000_v20_119_admin_task_advisor_hardening.sql`, `js/admin_tasks.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`, `tests/pure.test.mjs`、`npm test` 全41件PASS・未push）。
- 反映・確認済(2026-12-30 v20.119 / `9df6b09`): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `20261230020000_v20_119_admin_task_advisor_hardening.sql` 適用＆ロールバック付き非破壊SQL検証（非顧問拒否・返却サニタイズ・コメント通知復元・顧問専用通知0件）全PASS後、`origin/main` へ commit & push。公開URL（PC・モバイル390x844）で `?v=20.119` 配信・事務タスク作成/サブタスク完了/コメント投稿/顧問のみ切替/一括複製モーダル/削除原状復帰をエラー0件で確認完了。
- 次: 通常運用で出た新規要望・フィードバックへの対応（未対応バックログ0件）。
- 完了(2026-12-30 v20.120): 点検②の5件（`sync_admin_tasks_for_event_date_atomic` 顧問専用保護＆返却サニタイズ・`events.js` nullガード・`notify.js` フィルタリセット・`core.js` 初期状態＆印刷スタイル除去）、顧問専用「マルチ会計管理＆決算書出力」（3テーブル＋非公開Storage `accounting_receipts`＋顧問限定RLS＆年度締め保護・`js/accounting.js`・`app.js` 顧問限定メニュー＆遮断）、および定演係分担3業務メモ欄（事前準備・本番中・終演後片付け）のUI＆PDF完全撤去（`js/concert_sheet.js`）を実装（`npm test` 全44件PASS）。
- 反映済(2026-12-30 v20.120 / `608a624`): 本番Supabaseへ2本（`v20_120_sync_admin_tasks_advisor_fix`・`add_accounting`）適用済、`origin/main` push済。
- 完了(2026-12-30 v20.121): 画面・機能の可視性厳格化を実装（①年間指導計画・カレンダー連携設定を顧問専用、②当日予定ビルダー編集を権限所持者限定、③課題整理の夜間Museログを顧問のみ・AI提案下書きを編集権限者限定：`js/app.js`,`js/annual_plan.js`,`js/event_schedule_builder.js`,`js/admin_tasks.js`,`js/tasks.js`,`js/core.js`,`supabase/migrations/20261230050000_v20_121_visibility_hardening.sql`、`npm test` 全45件PASS）。
- 確認済(2026-12-30 v20.120/v20.121): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）へ `20261230050000_v20_121_visibility_hardening.sql` 適用済を確認、公開URL（PC・モバイル390x844・顧問アカウント）で `?v=20.121` 全24アセット配信・会計管理・定演係分担3メモ欄撤去・年間指導計画/カレンダー連携・課題整理（夜間Museログ）をHTTP/コンソールエラー0件・横はみ出し0件で確認（`npm test` 45/45 PASS）。
- 確認済(2026-12-30 v20.121 非顧問可視性実機＆RLS点検): テストアカウント2件（幹部 `partLeader`+`president`・一般部員 `member`）を作成し、公開URL UI点検（顧問専用6メニュー・顧問専用事務タスク・夜間Museログ非表示、一般部員での予定作成/当日予定編集/タスク作成/AI下書き非表示、エラー0件）およびDB RLS/RPC非破壊検証（会計3テーブル0件・年間指導計画0件/保存拒否・一般部員の当日予定保存拒否・`milestone_drafts`一般0件/幹部6件・`advisor_only`親/子0件）を全PASS確認後、テストアカウント2件を完全削除（残存0件）。
- 反映・確認済(2026-12-30 v20.122 / `ad585bb`): 本番Supabaseへマイグレーション＆非公開データ（`local_private/seed_2026_advisor_private.sql`・2025会計除外）適用・非顧問RLS遮断（全6テーブル0件＆書込拒否）・金額1円単位検算を完了し、`origin/main` push 後に公開URL（PC・モバイル390x844）で会計管理（2ブック/予定3件/立替166,365円/決算書）と顧問事務・文書作成（徴収7シート・保護者文書/会計差込・講師領収書・起案/回覧）をHTTP/コンソールエラー0件・横はみ出し0件で確認済。
- 完了・反映済(2026-12-30 v20.123): 新機能点検で検出した8件を修正（出納帳HTML/CSVの立替補填合計一致＆状態/区分列追加、明細モーダル仕訳区分連動＆予定行の未精算ボタン抑止、会計→領収書2回目以降プリフィル再描画、二重記帳防止、`budgetSnapshot`構造化XSS防御、起案/回覧履歴呼出＆全文書上書き/削除、年度切替ドラフト初期化、チェック部分更新＆削除エラー通知：`js/accounting.js`, `js/advisor_docs.js`, `js/core.js`, `js/app.js`, `sw.js`, `index.html`, `tests/pure.test.mjs`、`npm test` 全47件PASS、`origin/main` push済）。
- 完了・確認済(2026-12-30 v20.124 / `393ce3a`): 新機能再点検で検出した4件（未精算フィルタ予定行除外、立替仕訳時の収支区分ロック、履歴呼出のデフォルトドラフト生成、徴収チェック/入力保存失敗ロールバック）を修正し `npm test` 全48件PASS・`origin/main` push後、公開URL（PC 1280x800 / モバイル 390x844・顧問アカウント）で `v20.123`〜`v20.124` 全項目（出納帳補填合計・フィルタ・仕訳ロック・領収書2回プリフィル・会計差込・起案履歴・年度切替）をHTTP/コンソールエラー0件・横はみ出し0件・DB無変更で確認完了。
- 完了・反映済(2026-12-30 v20.125): 点検で検出した6件（異年度ブック誤記帳防止、保護者文書差込の最新会計取得＆年度/ブック切替フィルタ初期化、通常支出以外の立替精算整合、会計→講師領収書の年度引継ぎ、徴収→保護者文書の新規ドラフト化＆削除時ドラフト初期化、講師領収書合計/回数リアルタイム同期＆記帳後リンク更新エラー通知）を修正（`js/accounting.js`, `js/advisor_docs.js`, `index.html`, `js/core.js`, `js/app.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全49件PASS）。
- 完了・反映済(2026-12-30 v20.126): 再点検で検出した5件（講師領収書記帳後の`ADV_STATE.documents`再同期、履歴プルダウン空選択時のドラフト初期化、講師領収書→会計記帳時の取引日引継ぎ、保護者向け予算表の収入計/支出計予算合計出力、ブック削除時フィルタ初期化＆ログアウト時プリフィル破棄）を修正（`js/accounting.js`, `js/advisor_docs.js`, `index.html`, `js/core.js`, `js/app.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全50件PASS）。
- 完了・反映済(2026-12-30 v20.127): 公開URL（`v20.126`）実機再点検で検出したモバイル幅390pxの横はみ出し（`js/accounting.js` フィルタ4要素・`js/advisor_docs.js` 履歴プルダウン3箇所および記書き欄への `w-full min-w-0` 付与）と `buildParentBudgetTableHTML` の空文字予算セル判定を修正（`index.html`, `js/core.js`, `js/app.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全51件PASS）。
- 完了・反映済(2026-12-30 v20.128): 公開URL（`v20.127`）実機再点検で検出したモバイル幅390pxの顧問事務2点（`🎓 講師出勤簿・領収書` 活動日行の横はみ出し・`記書き欄` 見出し幅膨張による内容欄潰れ）の根本原因であった `css/tailwind.css` の `.w-20`/`.w-24`/`.w-28` 欠落を補完し、`js/advisor_docs.js` に `shrink-0 min-w-0`・`flex-wrap` を追加（`index.html`, `js/core.js`, `js/app.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全52件PASS）。
- 確認済(2026-12-30 v20.128): 公開URL（`?v=20.128` 全アセットHTTP 200・モバイル幅390x844・顧問アカウント）で `🔒 顧問事務・文書` の `🎓 講師出勤簿・領収書`（活動日行 `right: 326.67px <= 333.33px` 横はみ出し0）と `✉️ 保護者文書生成`（記書き欄見出し `96.00px`・内容欄 `157.17px` 幅回復・横はみ出し0）、HTTP/コンソールエラー0件を確認完了（DB無変更）。
- 完了・反映済(2026-12-30 v20.129): 新機能点検で検出した4件（証憑No.採番/振り直しの予定・立替除外＆予定確定時自動採番、新規明細モーダル証憑No.連動、出納帳HTML/CSVの予定行差引残高表示＆見出し折り返し防止、講師領収書の個別回数表示）を修正（`js/accounting.js`, `js/advisor_docs.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`, `tests/pure.test.mjs`、`npm test` 全53件PASS）し、出力PDF（全5頁）と元Excel（2026学校活動費出納簿）の1円単位突合一致を確認。
- 次: 通常運用で出た新規要望・フィードバックへの対応（必要に応じ2025年度会計データの取込検討）。

- 完了(2026-12-30 v20.130): 顧問事務基本設定へ講師氏名候補（`advisor_office_settings.lecturer_names`）と領収書ワンタップ選択UIを追加（`supabase/migrations/20261230070000_v20_130_lecturer_names.sql`, `js/advisor_docs.js`, `index.html`, `sw.js`, `js/core.js`, `js/app.js`、`npm test` 全53件PASS）。非公開SQL（`local_private/update_2026_advisor_v20_130.sql`）で特別会計科目短縮（謝礼・激励金・立替金）、講師候補3名登録、保存済み文書11件追加を作成。
- 次: Supabase SQL Editor で `local_private/update_2026_advisor_v20_130.sql` を実行し、承認後に公開ファイルのみ `git push` → 実機確認。
- 完了(2026-12-30 v20.131): 講師マスタ＆カレンダー記号連携（`profiles.calendar_mark`・`advisor_office_settings.lecturer_profiles`）、サッと来校登録（未払い自動蓄積＋`calendar_outbox`連携）、カレンダー自動検知、講師別未払いまとめ→領収書自動生成＆確定時未払い自動整理を実装（`supabase/migrations/20261230080000_v20_131_lecturer_calendar_link.sql`, `js/advisor_docs.js`, `js/accounting.js`, `js/app.js`, `js/core.js`, `index.html`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全54件PASS）。非公開SQL（`local_private/update_2026_advisor_v20_131.sql`）で5名マスタ登録・`profiles`自動紐付け・会計氏名一括統一を作成。
- 修正・検証済(2026-12-30 v20.131 点検修正9件): `calendar_sync_items.summary` 参照修正、`calendar_outbox` `'lecturer'` 制約拡張＋スキーマ整合、`sourceTxId` による未払い削除ガード＆削除エラー検証、基本設定と `profiles.calendar_mark` 双方向同期＆単価0円保持、異体字/別月支払/同姓誤爆/ignored除外/一括計上部分更新/複数日端数配分、伴奏者プロフィール編集解禁、非公開SQL誤紐付け防止・未使用関数削除（`npm test` 全54件PASS）。
- 完了(2026-12-30 v20.132): `google-sync` の `entityKind === "lecturer"` を `item_kind="other"`/`kind_locked:true` 隔離（`supabase/functions/google-sync/index.ts`、`docs/google_classroom_calendar_gas.gs`）、顧問専用テンプレ2種（年度末会計締め＆5月頭保護者総会・非顧問非表示＆自動補完：`js/admin_task_templates.js`, `js/admin_tasks.js`）、非公開SQLに2026年度末/2027保護者総会タスク2本を冪等追記（`local_private/update_2026_advisor_v20_131.sql`、`npm test` 全55件PASS）。
- 次: Supabase SQL Editor で `local_private/update_2026_advisor_v20_130.sql` → `local_private/update_2026_advisor_v20_131.sql` を順実行し、`google-sync` 反映確認後に公開URL/実機で再点検。
- 完了(2026-12-30 v20.133): 再点検7件＋追加監査を修正（`app_meta` 顧問専用テンプレ分離/RLS/混入除去トリガー/予約キー保護/安全boolean判定/既存`muse_requests`浄化、`muse-api` の `GET /context`・`GET /requests`・`claim` 遮断/サニタイズ、`request_muse_template_update` 全経路キー照合、`admin_task_templates` 非顧問非返却/fail-closed/2キー部分失敗保護、`advisor_docs` 空白差照合共通化・実実行テスト拡充）。
- 反映・確認済(2026-12-31 v20.133 / `04e3ca0`): SQL 3本適用済、`google-sync`・`muse-api` 本番デプロイ＆無認証 `401` 確認済、公開URL（`?v=20.133`・SW `choirlog-cache-v20.133`）で顧問UI（事務タスクテンプレ一括作成/編集での予約キー `disabled` 固定・講師出勤簿/未払いまとめ/サッと来校登録モーダル・モバイル390x844横はみ出し0）をHTTP/コンソールエラー0件で確認完了（DB無変更）。
- 次: 未反映なら学校GAS（`docs/google_classroom_calendar_gas.gs` v20.132 `entityKind === 'lecturer'` 分）の再貼り替え確認、および実機運用フィードバック対応。

- 完了(2026-12-31 v20.134 Phase 0): 監査Phase 0の全42件をローカル実装（新規SQL `20261231010000_v20_134_phase0_security_hardening.sql`、Edge 4本・`consolidate-daily.mjs`・GAS 2本・WF 4本・baseline/seed/README・フロントXSS/機密/承認RPC・版数`20.134`同期・回帰テスト追加）。
- 次: ユーザー確認後に本番DB適用→Edge/GAS反映→`git push`（GitHub Pages配信）し、新会話でPhase 1（データ整合・楽観ロック・排他・JST）へ着手。

- 完了(2026-12-31 v20.135 Phase 1): データ破損/消失防止・楽観ロック・二重送信/stale response防止・権限/JST整合を24 JSモジュールへ実装（新規SQL `20261231020000_v20_135_phase1_integrity_and_rpcs.sql`・`README.md`・版数`20.135`同期・`tests/pure.test.mjs` 全58件PASS）。
- 次: ユーザー確認後に本番DBへ Phase 0 + Phase 1 SQL を適用→Edge/GAS反映→`git push`（GitHub Pages配信）し、新会話で Phase 2（PWA/SW一元化・Tailwind再ビルド・モーダル/履歴基盤）へ着手。

- 完了(2026-12-31 v20.136 Phase 2): 版数一元化(`scripts/sync-version.mjs`)・SW厳格`install`/scope絞込・`manifest`分離、Tailwind v3再ビルド（`grid-cols-12`等生成）、`--z-*`/4辺safe-area/`100dvh`/`--vvh`仮想キーボード追従・`lockBodyScroll`・`openModal`共通`dirtyGuard`/`modalStack`/PDFモーダル・認証復帰/`SIGNED_OUT`掃除・`popstate`統一を実装（`tests/pure.test.mjs` 全59件PASS・DB無変更）。
- 次: ユーザー確認後に本番DBへ Phase 0+1 SQL適用→Edge/GAS反映→`git push`（GitHub Pages配信）し、新会話で Phase 3（片手操作UX・誤操作防止・44px化・320px崩れ・年度移行）へ着手。

- 完了(2026-12-31 v20.137 Phase 3): 全103件対応（動的期生/年度、`openConfirmDialog`/`openPromptDialog` 統一でネイティブ `prompt()` 0件・`confirm()` は同期契約1箇所のみ、44pxタップ領域・16px保護拡張・320px崩れ修正、`bindResponsiveA4Preview` 共通化、下書き退避・部分DOM更新・auto-grow、Tailwind再ビルド＆版数 `20.137` 同期・回帰テスト追加・DB無変更）。
- 次: ユーザー確認後に Phase 0+1 SQL適用→Edge/GAS反映→`git push`（GitHub Pages配信）し、新会話で Phase 4 または実機最終確認へ進む。

- 完了(2026-12-31 v20.138 Phase 4): 全38件対応（WCAG AAコントラスト改善・ARIA/フォーカストラップ/`sr-only`/入れ子解消/キーボード対応・ローディング/エラー/空状態CTA・CSS変数集約＆会計/顧問事務のプレビュー`@page`分離・Tailwind再ビルド＆版数`20.138`同期・`npm test` 全61件PASS・DB無変更）。
- 次: ユーザー確認後に Phase 0+1 SQL適用→Edge/GAS反映→`git push`（GitHub Pages配信）し、新会話で **Phase 5（長期スケール・性能最適化・設定外出し・整理：26件）** または実機最終確認へ進む。

- 完了(2026-12-31 v20.139 Phase 5): 全26件対応（`deltaOnly`差分マージ/上限・キャッシュ通知・古い履歴ページング・GPU/blur軽量化・Map索引/1パス集計/デバウンス/イベント委譲・段階表示・会計年度限定取得＆差分更新・複数ブック謝礼取得・非同期A4計測・Google連携年度除去・前年サジェスト正規化・デッドコード整理、CSS再ビルド＆版数`20.139`同期、`npm test` 全62件PASS・DB無変更）。
- 次: ユーザー確認後に Phase 0+1 SQL適用 → Edge/GAS反映 → `git push`（GitHub Pages配信）→ 公開URL実機での Phase 0〜5 統合最終確認（全423イシュー実装完了）。

- 反映・確認済(2026-12-31 v20.140): 本番Supabase（`app_secrets.supabase_project_url`登録・Phase 0/1 SQL 2本適用＆検証・Edge 4本`--no-verify-jwt`デプロイ＆無認証遮断確認）＋`v20.139`公開URL実機検証（全26アセットHTTP 200・エラー0件）で検出した `advisor_docs.js` モバイル390px和暦日付ピッカーはみ出し4箇所＆暗色ヘッダーボタン視認性を修正・`npm test` 全62件PASS。
- 次: 学校GAS（`docs/google_classroom_calendar_gas.gs` セキュリティ強化版）の貼り替え確認（`drive_upload_gas.gs` はコメント修正のみのため不要）、および通常運用の新規要望対応。

- 完了・反映済(2026-12-31 v20.141): 顧問専用「保護者会 定期総会資料」作成・A4一括印刷機能を追加し本番SQL適用済（ユーザー確認済）＆`origin/main` push 反映（表紙・活動報告/計画・決算報告・学校活動費比較表・予算案・役員・会則、前年度年度送り、会計/名簿取込、個人情報非混入：`supabase/migrations/20261231030000_v20_141_parent_assembly_doc_type.sql`, `js/parent_assembly.js`, `js/advisor_docs.js`, `js/app.js`, `sw.js`, `tests/pure.test.mjs`、`npm test` 全63件PASS）。
- 次: 公開URL（`?v=20.141`）での顧問アカウント実機確認（保護者総会資料の保存・年度送り・会計/名簿取込・A4印刷）および通常運用対応。

- 完了(2026-12-31 v20.142): 保護者総会資料の点検指摘を一括修正（会計取込の副作用除去/0円反映/予算取込/繰越誤上書き防止、プレビュー高さ追従＆リスナー解放、出力チェック双方向同期、決算A4溢れ防止＆ロゴ印刷待ち＆表記統一、表紙/決算/予算編集UI補完、名簿全角数字/0件ガード、役員空括弧抑止、年度送り継承、未保存確認、公開テストの個人情報リテラル除去：`js/accounting.js`, `js/advisor_docs.js`, `js/parent_assembly.js`, `tests/pure.test.mjs`, `css/tailwind.css`・版数`20.142`同期、`npm test` 全64件PASS・DB変更なし・未コミット）。
- 次: ① v20.142 をユーザー確認後に `git commit & push` し公開URL（`?v=20.142`）で保護者総会資料を実機確認。
  ② 次期大型タスク「Nコン業務の完全統合・機能追加・タスクテンプレート化」（仕様書全文: `local_private/ncon_implementation_spec.md`）を Step 0（既存コード/DB全件調査→統合設計サマリー提示・承認取得）から着手（公開コードへの実在校名・外部連絡先ハードコード禁止）。

- 完了・反映済(2026-12-31 v20.143 / `d7b5918`): 大会・行事テンプレート＆年度変数管理（Nコン/コーラルフェスト、別紙2ビルダー＆A4印刷、進行/しおり逆算、聴講券カウンター、顧問機密分離テーブル）を `origin/main` へ push 済（未適用なら `20261231040000_v20_143_event_ops_templates.sql` を本番SQL実行）。
- 完了・修正済(2026-12-31 v20.144): 高文連合唱＆部活動体験パックを統合実装し、点検で検出したモーダル起動 `ReferenceError`・行事別 `phaseFilter`・大会記録ジャンプキー・遅延読込・人数入力フォーカス・曲別振り返り空投稿/曲ID・SQL非顧問保護（`kobunren_award_qualifying`/`classroom_keywords`）を修正して `origin/main` へ push（`npm test` 66/66 PASS）。
- 完了・修正済(2026-12-31 v20.145 / `5a965ea`): 点検修正一式（説明会録画URLの顧問機密隔離・公開テンプレ/Muse/`filterVisibleAdminTaskRow` の `advisor_only`/`accounting_meta`/`classroom_keywords` 除去・削除キー保持・複数回開催/別イベント誤マージ防止・別紙2自由曲欄/段階アンロック保存/上書き確認/`mailto:`検証・手動曲`t::`＆`v20.144` SQL未適用フォールバック・`v20.145` SQLトリガー/RPC保護拡張、`npm test` 67/67 PASS）。
- 反映・確認済(2026-12-31 v20.145): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）の `v20.143`/`v20.144` 適用済確認＋`20261231060000_v20_145_audit_fixes.sql` 適用＆全検証PASS、`muse-api` 再デプロイ＆無認証 `401` 確認、公開URL（`?v=20.145`・SW `choirlog-cache-v20.145`・全テーブルHTTP 200・エラー0件・別紙2自由曲伴奏/譜めくり・高文連/部活動体験/Nコンテンプレ表示・390x844横はみ出し0）の非破壊実機検証完了。
- 次: 実機運用での新規要望・フィードバック対応（未対応バックログなし）。

- 完了(2026-12-31 全量コード監査): 全ファイル・SQL・Edge Functions・GASの網羅監査を実施し `AUDIT_REPORT.md` を出力（Critical 4 / High 20 / Medium 13 / Low 2 の計39件、Step A〜C ロードマップ策定、既存コード/DB無変更、`npm test` 67/67 PASS）。
- 次: `AUDIT_REPORT.md` 推奨順に従い Step A 前半（フロント緊急パッチ `v20.146`：3大検索復旧・TDZ/永久ロック/講師部分精算・ログアウト掃除・SRI/`https`・即効UI修正）→ Step A 後半（DB/RLS/RPC & `muse-api` 認証統一 `v20.147`）→ Step B → Step C を順次実装。

- 完了(2026-12-31 v20.146 Step A-前半): フロント緊急パッチ一式を実装（3大検索 `bindImeSafeSearchInput` 復旧、つぶやき送信TDZ解消＆添付失敗保持、会場保存永久ロック解除、講師領収書の部分精算残額更新、ログアウト時下書き/IndexedDB/プリフィル/`#prompt-sheet-overlay`/タイマー掃除、`html2canvas`/`jspdf` SRI付与＆接続先 `https://` 強制、顧問BOX/曲詳細/年間計画/予定リセット/しおり時刻修正、版数 `20.146` 同期・`npm test` 全68件PASS・DB無変更）。
- 次: 承認済の Step A-後半（`v20.147`：①新規SQLマイグレーション［`save_admin_task_atomic` 上書き消失・`classroom_keywords` 保護・日程同期GUC復元・`admin_tasks`/`event_operation_packs`/`choir_events` 非顧問遮断・`enqueue_muse_task_request` 列修正・旧テーブル閉鎖・`retired` 制限統一］、②`muse-api` 案A［`muse_tokens` SHA-256照合＋環境変数フォールバック接続］）を実装。

- 完了(2026-12-31 v20.147): テンプレ見直し機能修正（`splitAdminTaskTemplatesConfigForStorage`分離保存・顧問専用/拡張保護マージ・差分表示・見送り連打ロック・到着通知・二重承認防止・混在親完了保護）・`muse-api` `muse_tokens`認証統一・重複統合（`concours`→県連盟コンクール17項目/`fureai_youth`→ふれあい専用）・ホール練習(10項目)/高文連(16項目)補完・伴奏半年前(-180日)・進行中タスク一括照合＆既存期限保持マージ・ダブルタップ拡大抑止(`index.html`)を実装。
- 反映・確認済(2026-12-31 v20.148 / `f2c6068`): `AUDIT_REPORT.md` Step A-後半DB修正10項目＋`v20_147` SQL本番適用、`muse-api`再デプロイ＆無認証401、`npm test` 70/70 PASS。公開URL（`?v=20.148`・SW更新・顧問ログイン）でコンソール/HTTPエラー0・3大検索全PASS・テンプレ一括照合＆Museトークン管理UI・モバイル390x844横はみ出し0を確認済（DB無変更）。
- 完了(2026-12-31 v20.149 Step B-1): `assertAffectedRows`導入＆全JSの`.update()`/`.delete()`件数・エラー検証統一（主キー厳守）、`openConfirmDialog` 41箇所統一、会計ブック作成RPC切替・`club_trial_autumn`優先判定・聴講券サマリー重複防止・`tkMeasureNum` nullソート統一・`personal`メモ本人限定統一・公開コメント警告/Muse事前サニタイズ/各画面RBAC入口ガードを実装（版数`20.149`同期・`npm test` 71/71 PASS・DB無変更・`origin/main` push済）。
- 完了・反映済(2026-12-31 v20.150 / `26cacbf`): `withButtonLock`導入＆確認前ロック/`finally`復元、非同期`seq`競合防止・`forceFull` `eventOps`初期化・`CONFLICT`暗黙上書き抑止、事務タスク集計/担当判定/権限別WeakMapキャッシュ一元化を `origin/main` へ push 済（`npm test` 72/72 PASS）。
- 反映・確認済(2026-12-31 v20.151 / `250c146`): 本番SQL適用済・`origin/main` push済。公開URL（`?v=20.151`・`choirlog-cache-v20.151`更新確認・顧問セッション・モバイル390x844）で主要画面・楽曲DB(176曲)のHTTP/コンソールエラー0件・横はみ出し0を確認。
- 完了(2026-12-31 v20.152): 楽曲DB（`repertoire_items`）に組曲名/曲順・演奏実績カラム＆UI・組曲絞込/組曲順ソート・CSV12列/旧9列互換・DB未適用フォールバックを追加し、初期147曲・シードSQL・移行SQL（`20261231100000_v20_152_repertoire_suite_and_history.sql`）で全件自動分離。
- 完了・反映済(2026-12-31 v20.153): 楽曲DB点検修正一式（作曲者込み照合・`voicing`正規化/ID衝突防止・旧9列＋空列CSV・`V.`等正規表現ガード・キャッシュ件数/0件クリア・`db?.repertoire`/`event_records.js`連携・`updated_at`/`setup.sql`補完）、楽曲DB一覧テーブル化（PC表/モバイル罫線行）、曲マイルストーン崩れ修正（サブタブ2行統一・操作行分離・`-m-2`撤去・1列化、`npm test` 75/75 PASS）。
- 完了・反映済(2026-12-31 v20.154): 楽曲DBの編成版（`混声版`/`女声版`/`男声版`/`重唱版`）色分けバッジ＆伴奏バッジをPC表・モバイル一覧・詳細モーダル・曲追加候補へ統一追加し、詳細モーダルに同曲の別編成版ワンタップ切替（`findSiblingVoicingRepertoireItems`）を実装（`npm test` 76/76 PASS）。
- 完了・反映済(2027-01-01 v20.155): 本番会場DBへ「横浜市技能文化会館」登録（18→19件）、会場DB一覧の表形式化（`js/venues.js`）、会計改善5点（モーダル固定・講師2ルート選択/分離集計・新ブック種別4種・科目予算タブ＆削除・表形式出納帳、`npm test` 77/77 PASS）。
- 反映・確認済(2027-01-01 v20.155): 本番Supabaseへ `20270101010000_v20_155_accounting_books_and_wallets.sql` 適用＆9種CHECK制約確認、公開URL（`?v=20.155`・SW `choirlog-cache-v20.155`・PC/モバイル390x844・顧問）で会計5点・講師2ルート・会場DB表形式(19件)をHTTP/コンソールエラー0・ページ横はみ出し0・DB無変更で検証完了。
- 完了・push済(2027-01-01 v20.156 / `194aca2`): サイドメニュー（PC/モバイルドロワー）を選択中1グループのみ開くアコーディオン形式へ変更し、再描画時のスクロール位置（`scrollTop`）保持を実装（`npm test` 78/78 PASS・DB変更なし）。
- 完了(2027-01-01 v20.157): Realtime破棄済み旧チャンネルの`CLOSED`誤検知による2秒周期`⚠️`点滅ループを修正（`_rtChannelSeq`世代ガード・`_rtStableTimer`安定接続リセット・トピック名分離・`hdr-sync`同期・復帰時再接続：`js/core.js`, `tests/pure.test.mjs`, 版数`20.157`同期、`npm test` 79/79 PASS・DB変更なし・未push）。
- 完了・反映済(2027-01-01 v20.158): 生徒会費会計伝票4様式（支出7号・8号・8号-2・収入5号青印字）A4 PDF生成・履歴保存＆領収書/出力PDFのGoogleドライブ顧問専用非公開保管切替を実装（`npm test` 80/80 PASS・`drive-upload` Edge Function本番デプロイ済・`docs/drive_upload_gas.gs` 非共有マイドライブ直下対応）。
- 次: ①SQL Editorで `20270101020000_v20_158_accounting_vouchers.sql` 適用（CLI管理外24本衝突回避のため手動） ②GAS貼り替え＆`UPLOAD_SECRET_TOKEN`設定・新バージョン再デプロイ ③公開URLで伝票4様式・Drive非公開保存を実機確認。

- 完了(2027-01-01 v20.159): v20.158点検修正一式（GAS/Edgeカテゴリ拒否＆非公開フェイルクローズ、伝票計算/桁拡張/収-/フォーム/seq・assertAffectedRows、pa-doc修正・複数ページPDF分割・余白、プリフィル年度連動、Drive URL DB保存＆バナー、README追記）。
- 反映・確認済(2027-01-01 v20.159 / `2b3d489`): DB制約11種適用済確認、`drive-upload`再デプロイ（無認証401確認）、`app_secrets.drive_upload_secret`同期＆GAS v6再デプロイ、GitHub Pages配信完了。公開URL（`?v=20.159`・エラー0）で伝票4様式/自動計算/モバイル幅/DB保存削除/Drive非公開PDF保存(`.pa-doc`プレビュー込)を検証済（Drive検証PDF `令和８_支出7号_v20159_verify_temp.pdf` は任意でゴミ箱移動）。
- 次: 実機運用での新規要望・フィードバック対応（未対応バックログなし）。

- 完了・反映済(2027-01-01 v20.160): `AUDIT_REPORT.md` を `docs/audit/` へ退避し、A10-02 の未使用関数23本・到達不能コード（`venues.js` 旧シート枠・`event_records.js` `COMP_SONG_CATEGORIES`）を削除、回帰テスト追加・版数 `20.160` 同期・`origin/main` push 反映（`npm test` 82/82 PASS・DB無変更）。
- 次: 実機運用での新規要望・フィードバック対応（未対応バックログなし）。

- 完了(2027-01-01 v20.161): 会場DB一覧のPC/タブレット表を `table-fixed` 4列＋矢印（短縮区分・`line-clamp-2`・縦並びリンク・絞込件数連動）へ簡素化し、モバイル罫線・区分表記も統一、Tailwind再ビルド＆回帰テスト追加・版数 `20.161` 同期（DB変更なし・未push）。
- 次: ユーザー確認後に `git commit & push` し、公開URL（`?v=20.161`）で会場DB一覧を実機確認。

- 完了(2027-01-01): 本番アプリ（2026年度）に会計ブック「生徒会費（講師謝礼）」を作成し、2027-01-01以降の小林祇龍さん支払予定21件（¥94,500）を登録・リロード確認済（コード/DBスキーマ変更なし）。
- 次: 顧問事務の名簿（`advisor_roster`）廃止＆アプリ登録部員（`profiles`）への一元連携、および初期設定での氏名・クラス番号（年・組・番号）入力対応の設計・実装。

- 完了(2027-01-01 v20.162): 顧問事務の名簿(`advisor_roster`)ボタン・モーダル・DB読込を廃止して `db.members`（`fy - 2016 - cohort` 学年算出）へ一元連携し、初期設定・プロフィール・部員名簿管理に組(`class_no`)・出席番号(`seat_no`)を追加（`npm test` 84/84 PASS・CSS再ビルド＆版数`20.162`同期・origin/main push済）。
- 次: Supabase SQL Editor で `supabase/migrations/20270101030000_v20_162_profiles_class_seat_and_roster_link.sql` を適用 → ユーザー確認後に `git commit & push` → 公開URLで初期登録・プロフィール更新・徴収シート作成・保護者総会人数取込を実機確認。

- 完了(2027-01-01 v20.163): 保護者文書に保護者会名義・口座振込型「部費・保護者会費徴収案内(`parent_club_fee`)」を新設し、全4種で差出人「① 保護者会 ⇔ ② 学校長・顧問」切替に対応。個別集金案内(`parent_fee`)も任意品目・手書き空欄・キリトリ・取扱者印・`までに、`下線へ強化（`advisor_docs.js`, `20270101040000_v20_163_parent_club_fee_doc.sql`, `tests/pure.test.mjs`、`npm test` 85/85 PASS・CSS再ビルド＆版数`20.163`同期・origin/main push済）。
- 要DB適用: Supabase SQL Editor で `20270101040000_v20_163_parent_club_fee_doc.sql` を手動実行（MCP権限不足のため未適用）。
- 次: 「生徒会費（県費支出）」項目の追加（今年度は未使用想定・来年度予算作成用の枠を用意）。

- 完了・反映済(2027-01-01 v20.164): 会計種別「生徒会費（県費支出）」(`student_council_prefectural` / 備品専用テンプレ)と翌年度(`defFy + 1`)プルダウン選択を追加し、伝票・講師ラベル連携・版数`20.164`同期・テスト更新(86/86 PASS)・SQL適用・`origin/main` push済。
- 次: 1月ごろの次年度予算作成時に年度切替から「2027年度」を選び、「生徒会費（県費支出）」ブックを作成して動作確認。

- 完了(2027-01-01 v20.165): 合唱部会計テンプレ6種＋カスタムへ整理（大会登録補助費10万・定演会場補助費5万・文化祭1.5万目安・生徒会費（部費）へ備品科目統合）し、案件起点「会計起案・処理」3ステップモーダルを追加（生徒会系は7/8/8-2/5号へ自動分岐・非生徒会系は記帳のみで完了）。未commit/未push。
- 要DB適用: Supabase SQL Editor で `supabase/migrations/20270101060000_v20_165_student_council_competition.sql` を手動実行。
- 次: SQL適用と `git commit & push` 後、公開URLで会計起案フロー（生徒会系→伝票遷移／保護者会・文化祭→記帳完了）を確認。

- 完了・反映済(2027-01-02 v20.166 / `249fc7b`): v20.165点検修正5点（Tailwind再ビルドで`#acc-proposal-btn`視認性解消・二重送信/0円防御・非生徒会ブック「伝票」ボタン非表示・伝票品名/予算残自動転記・処理ラベル切替）、会計/顧問文書の要処理→顧問専用タスク(`advisor_only`)自動連動＆一括タスク化ボタン、`next_year_handover`テンプレート追加（`npm test` 88/88 PASS・DB変更なし）。
- 完了・確認済(2027-01-02 v20.167 / `b30407b`): カスタム保存環境への`next_year_handover`自動補完と、安全検証付き「別タスク統合（そっくり引継ぎ）」UIを追加（`npm test` 89/89 PASS・push済）。公開URLで`?v=20.167`/SW更新・エラー0件・テンプレ表示を確認し、本番の`１年生研修 準備`(4件)を`次年度引継ぎ`(4件)へ全項目保持＋①〜③フェーズ付きで統合・リロード永続確認・旧タスク削除完了（PC/モバイル390x844横はみ出し0）。
- 完了(2027-01-02 v20.168 / push済): 保護者会費「生徒数×1人あたり部費」シミュレーター（逆算・シナリオ比較・予算額反映・原案文書転記：`js/accounting.js`）、保護者文書`parent_budget`予定込着地見込＆部費原案HTML（`js/advisor_docs.js`）、総会資料⑤必要部費逆算ヘルパー（`js/parent_assembly.js`）、次年度幹部相談＆定演後早期提示テンプレ（`js/admin_task_templates.js`）を追加しCSS再ビルド・版数`20.168`同期（`npm test` 90/90 PASS・DB変更なし）。
- 完了(2027-01-02 v20.169 / push済): 会計/顧問文書未処理の差分一括自動同期（手動ボタン廃止・読込時/事務タスク表示時に自動同期＆処理済み自動完了）、講師謝礼の「講師×会計ルート」集約＆次回来校日への自動期限スライド、既存タスクのサブタスク単位クイック🔒切替＆一括仕分けモーダルを実装（CSS再ビルド・版数`20.169`同期・`npm test` 91/91 PASS・DB変更なし）。
- 完了(2027-01-02 v20.170 / 未commit・未push): 新機能点検6件を修正（顧問自動タスク既存行の楽観ロック付き直接UPDATE永続化＆完了時`due_date=null`＆`:all`クールダウン修正、自動タスクジャンプの対象履歴/異年度再読込/会計フィルタ初期化、講師予定抽出条件統一、文書/徴収/伝票削除時`removeIfOpen`掃除、部費シミュレーター部分DOM更新、サブタスク顧問のみ一括保存保護）。`npm run build:css`・版数`20.170`同期・`npm test` 92/92 PASS（追加DB変更なし）。
- 次: SQL適用確認（未実行なら `20270101040000_v20_163` / `20270101060000_v20_165`）とユーザー確認後の `git commit & push` → 公開URL実機確認。
- 修正(2027-01-02 / 未commit): 事務タスクの「🎓 講師出勤簿を開く」等（`openAdvisorAutoTaskLink`）が未定義の `navigate` 呼び出しで無反応だった不具合を、`handleNavMenuAction` / `ui.tab + renderView()` 遷移へ修正（`js/admin_tasks.js`）。
- 次: 公開URL反映用の `git commit & push` 確認、および改善項目1・2（サイドメニュー整理・会計ポップアップ固定）→ 3 → 4 → 5 の順次実装。
- 完了(2027-01-02 v20.171 / 未commit): ①サイドメニューを「👥 部員管理」「💼 会計・顧問事務」「⚙️ アプリ設定」へ分離（`js/app.js`, `index.html`）、②会計追加等の固定モーダルを `visualViewport` 座標ロック＋内部スクロール限定＋`touchmove`/`dragstart` 抑止で完全固定化（`js/core.js`, `index.html`、`npm test` 93/93 PASS）。
- 次: 改善項目3（会計：明細追加時の財布選択・全会計横断/財布列つき表形式一覧）→ 項目4 → 項目5 を順次実装後にまとめて push。
- 完了(2027-01-02 v20.172 / 未commit): 項目3（会計まわり）を実装。明細追加/編集ポップアップに財布（会計ブック）選択＆科目追加導線を追加、5候補名を標準化、全会計一覧＆「日付・財布・科目・金額」のシンプル表形式出納帳へ改善（`js/accounting.js`, `npm test` 94/94 PASS）。
- 次: 改善項目4（未登録者のアカウント事前作成＆初回登録時の本人紐づけ）の設計承認後に実装 → 項目5 → まとめて push。
- 完了(2027-01-02 v20.173 / 未commit): 項目4（未登録アカウント事前作成＆初回登録時の本人紐づけ）を実装。`profiles`拡張・事前作成RPC・本人紐づけ統合RPC（`20270102010000_v20_173_placeholder_members_and_claim.sql`）と、名簿の事前作成UI／「⏳ 本人未登録」表示／初回登録時の「これあなたですか？」確認を追加（`js/core.js`, `js/app.js`）。
- 次: 項目5（特別講師の来校申請フロー）の計画承認後に実装 → SQL適用（`v20_163`/`v20_165`/`v20_173`/`v20_174`）→ まとめて `git commit & push`。
- 完了(2027-01-02 v20.174 / 未commit): 項目5（特別講師の来校申請フロー）を実装。外部講師の記号必須ゲート、申請画面（`lecturerRequests`）、顧問承認パネル（財布選択→カレンダー/予定/会計/タスク一括反映・承認前非表示）とSQLマイグレーション（`20270102020000_v20_174_lecturer_visit_requests.sql`）を追加。
- 次: Supabase SQL Editor で未適用マイグレーション（`v20_163`/`v20_165`/`v20_173`/`v20_174`）を適用 → ユーザー確認後にまとめて `git commit & push` → 公開URLで項目1〜5＋講師出勤簿ジャンプを実機確認。
- 完了(2027-01-02 v20.175): 事務タスクの「フェーズ」UI表示3箇所（①全フェーズ絞込バー、②サブタスク行/詳細モーダルのフェーズバッジ、③テンプレ追加/タスク統合モーダルのフェーズ見出し・入力欄）を全削除し、既存DBフィールド(`phase`/`phase_label`)は保持（`js/admin_tasks.js`, `tests/pure.test.mjs`、`npm test` 97/97 PASS・版数`20.175`同期）。
- 反映済(2027-01-02 v20.175 / `f1c59bc`): `v20.170`〜`v20.175` を `origin/main` へ push 完了、本番SupabaseへのSQLマイグレーション（`v20_173`/`v20_174` 含む）実行済み。
- 次: 公開URLでの実機動作確認（項目1〜5・講師出勤簿ジャンプ・フェーズ非表示）および次期要望への対応。
- 修正(2027-01-02 / 未commit): 部員名簿モーダル（`openMemberRosterModal`）で保存・キャンセル・事前作成後も `ui._modalAutoDirty` が残り「破棄して閉じる」が出ていた不具合を修正（`dirtyGuard: false` + 編集/事前作成フォーム状態の同期・リセット、`js/app.js`, `tests/pure.test.mjs`、`npm test` 98/98 PASS）。
- 次: 必要なら版数同期（`npm run sync:version`）・`git commit & push` 後、公開URLで部員名簿の保存→閉じる動作を実機確認。

- 登録・確認済(2027-01-02): 本番アプリ（2027年度）へ `2027-12-18`（土・第3土曜）の仮本番2件（`もみの木コンサート（未確定）`／富士見小学校、`高文連（未確定）`／県立音楽堂［会場DB連携］）と各テンプレ事務タスク（14件／13件）を登録・リロード永続確認済（重複・エラーなし、コード/DB変更なし）。
- 次: 日程確定後に本番日を編集して紐づくタスク期限を一括同期（高文連の派遣選考/表彰項目は必要時追加）。
- 登録・確認済(2027-01-02): 本番アプリ（2027年度）へ `2027-12-11`（土）の仮本番 `虹の家（未確定）`（演奏会・自由入力会場 `虹の家`）と事務タスク15件（`regional_kobenren` 14件＋`30分プログラム（基本アカペラ）構成・愛唱歌の選定と準備`［期限 `2027-09-11`］）を登録・リロード永続確認済（重複・エラーなし、コード/DB変更なし）。
- 次: 日程確定後に本番日を編集して紐づくタスク期限を一括同期（必要に応じて愛唱歌のレパートリー棚卸し・選曲を実施）。
- 完了(2027-01-02 v20.176 / 未commit・未push): 本番に連動する関連予定機能（`choir_events.parent_event_id`/`parent_offset_days`・`event_type='meeting'`・`save_choir_event_atomic`更新・`sync_child_events_for_parent_date_atomic` RPC・親子UI＆日付変更時一括同期・高文連テンプレ「顧問1名必須/前回会場：柏陽高校」追記）を実装し版数`20.176`同期・CSS再ビルド・`npm test` 99/99 PASS。
- 次: Supabase SQL Editor で `supabase/migrations/20270102030000_v20_176_linked_event_schedules.sql` を適用 → `git commit & push` 後に公開アプリへ `高文連 生徒委員会議・説明会（未確定）`（`2027-12-11`・`高文連（未確定）` の `-7日` 連動・仮会場 `柏陽高校`）を登録し、既存高文連タスクの該当サブタスクも補足。
- 反映・登録確認済(2027-01-02 v20.176 / `aea4f13`): 本番SQL適用＆`origin/main` push・Pages配信確認後、公開アプリへ連動予定 `高文連 生徒委員会議・説明会（未確定）`（`2027-12-11`・`高文連（未確定）` `-7日` 連動・`柏陽高校`・`meeting`）を登録し、既存高文連タスクの生徒委員打合せサブタスクへ「顧問1名必須／前回会場：柏陽高校」を追記・リロード永続確認済（今後17件・HTTPエラー0件）。
- 次: 日程確定後に `高文連（未確定）` の本番日を変更すれば、連動予定（生徒委員会議）と双方の未完了事務タスク期限が一括同期される。
- 登録・確認済(2027-01-02): 公開アプリ（2027年度）へ仮本番 `ふれあいコンサート（未確定）`（`2027-11-09` 火・会場未定）と `fureai_youth` 事務タスク（10件・期限 `2027-05-13`〜`2027-11-14`）、および親本番 `-1日` 連動予定 `ふれあいコンサート GP（未確定）`（`2027-11-08` 月・`meeting`）を登録・リロード永続確認済（今後の本番17件・一部部員2件［計19件］、重複・エラーなし、コード/DB変更なし）。
- 次: 日程・会場確定後に `ふれあいコンサート（未確定）` を編集すれば、連動GPと紐づく事務タスク期限が一括同期される。
- 完了(2027-01-02 / 未commit・未push): 本番予定管理の「今後の本番一覧」をタブ分離（本番／一部部員）・年月グループ・検索/種別絞込・コンパクトカード（横潰れ解消・詳細折りたたみ・PC内部スクロール）へ刷新し、`event_type='meeting'` を既存の「👥 一部部員の予定（練習カウント外）」へ統合（`js/core.js`, `js/events.js`, `js/annual_plan.js`, `js/stage_history.js`, `js/app.js`, `css/tailwind.css`, `tests/pure.test.mjs`、`npm test` 100/100 PASS・DB変更なし）。
- 次: 実機またはローカルで一覧の視認性・高文連会議の一部部員表示を確認後、問題なければ版数同期・`git commit & push` で公開反映する。
- 完了・反映済(2027-01-02 v20.178 / `c2ced0e`): 休部(`leave`)＋休部日(`leave_date`)＋顧問事前作成をSQL適用・push・テスト103/103 PASSで反映。本番へ未登録12名事前作成（全員40=現役37/休部3）・講師記号(`🍉`/`👨`)紐づけ・GCal「加野さん→`👨`」5件更新＆リロード永続確認済。
- 次: 事前作成RPCの基本パート日本語値チェック修正（`PARTS` とSQLの `'Soprano'` 等不一致）と、必要に応じ他未登録部員・次期要望対応。
- 修正(2027-01-02 / 未commit・未push): `js/core.js` の `openModal` で `[data-close-modal="1"]` クリックを `#modal-body` へイベント委譲し、`aria-label="閉じる"` 付与を `onReady(body)` 後へ移動。カレンダー取込履歴など動的描画モーダルの✕ボタン無反応を解消（`tests/pure.test.mjs` 回帰テスト追加、`npm test` 101/101 PASS・DB変更なし）。
- 次: 実機でカレンダー取込履歴モーダルの✕ボタン動作を確認し、他未commit分と合わせて版数同期・`git commit & push` で公開反映する。
- 完了(2027-01-02 / 未commit・未push): 会計ブック切替UIをプルダウン（`#acc-book-sel`、`#acc-all-books-tab` 併設）へ変更し、`sortAccountingBooksParentsFirst` 導入と `ACCOUNTING_BOOK_TEMPLATES` 並び替えで「保護者会費」を先頭・初期表示化（`js/accounting.js`, `tests/pure.test.mjs`、`npm test` 102/102 PASS・DB変更なし）。
- 次: 実機またはローカルで会計ブックプルダウン・保護者会費初期表示を確認し、問題なければ版数同期・`git commit & push` で公開反映する。
- 反映済(2027-01-02 v20.177): `099f114`（本番予定一覧UI刷新・一部部員予定統合・動的モーダル閉じる委譲・会計ブック切替プルダウン＆保護者会費優先化）の版数を `20.177` へ同期し `npm test` 102/102 PASS 後 `origin/main` へ push 済。
- 次: 公開URLをハードリロード（SW `v20.177` 更新）し、会計ブックプルダウン・保護者会費初期表示・本番予定一覧・モーダル✕ボタンを実機確認する。
- 完了(2027-01-02 v20.179 / 未commit・未デプロイ): `google-sync` の `hasUserEdits` 2箇所に `day_schedule` 保護を追加、`save_plan_day_schedule` で `updated_by` を編集者名へ脱却（`20270102050000_v20_179_protect_plan_day_schedule.sql`）、企画日の校内会場/練習開始時刻の誤流用防止（`js/core.js`, `js/event_schedule_builder.js`）、`createPlan` 390px幅横はみ出し対策（`js/today_plans.js`, `css/tailwind.css`）、回帰テスト追加（`npm test` 104/104 PASS）。
- 反映・登録確認済(2027-01-02 v20.179〜v20.180 / `3e1ae15`・`f18cdf3`): SQL適用済・`google-sync`再デプロイ（`--no-verify-jwt`）・`origin/main` push済。ホーム当日予定カード＆しおり印刷の校内会場誤表示を修正（`npm test` 105/105 PASS）し、公開URL（`?v=20.180`・SW更新・エラー0・`createPlan` 390px横はみ出し0）で `2027-01-05`「初詣企画」の本番用予定（9行程・集合`09:30`/開始`11:00 しゃぶ葉 町田店`/解散`17:00 学校`・ルート/交通費/持ち物/注意事項・公開）を登録＆リロード永続確認済。
- 次: 実機運用での新規要望・フィードバック対応（未対応バックログなし）。
- 完了(2027-01-02 v20.181): 事前作成RPC `advisor_create_placeholder_member` の基本パート検証を日本語4パート（`PARTS`準拠）＋英語別名正規化へ修正（`20270102060000_v20_181_fix_placeholder_part_check.sql`, `README.md`, `tests/pure.test.mjs`、`npm test` 106/106 PASS）。
- 要DB適用・次: MCP権限エラーのためSQL未適用。Supabase SQL Editorで `20270102060000_v20_181_fix_placeholder_part_check.sql` を手動実行し、以降は実機運用での新規要望・フィードバック対応。
- 適用・確認済(2027-01-02 v20.181): 本番Supabase（`hcqthvfcmbhyrhqacqwx`）SQL Editorで `20270102060000_v20_181_fix_placeholder_part_check.sql` を適用・検証済（1行：`auth_exec=true` / `anon_exec=false` / `has_jp_parts=true` / `has_en_alias=true`）。
- 次: 未対応バックログなし（実機運用での新規要望・フィードバック対応待ち）。
- 完了(2027-01-02 v20.182 / push済): 多区間ルート(`routeSegments`・旧`routeMemo`自動分割・印刷共通化・企画日初期展開)、練習予定と当日予定の二重入力整理・企画のみ日誘導、Googleカレンダー時刻連動(`extractTimeWindowFromCalendarText`/`resolveCalendarPracticeWindow`・合わせるボタン)、会計/顧問事務ボタン整理、課題整理/メニュー/送信先確認/チュートリアル統一を実施（CSS再ビルド・版数`20.182`同期・`npm test` 107/107 PASS・DB変更なし）。
- 次: 公開URL（`?v=20.182`）で初詣企画の経路表示・予定作成カレンダー時刻連動・会計/顧問事務/チュートリアルを実機確認。

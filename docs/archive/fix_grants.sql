-- ============================================================================
-- ChoirLog: anon / authenticated テーブル権限付与（permission denied 対策）
-- Supabase Dashboard > SQL Editor で実行
-- ============================================================================

-- ① 確認（実行前の状態。authenticated の行が無い/少なければ仮説どおり）
select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privs
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee
order by table_name, grantee;

-- ② 修正（行単位の制御は既存RLSで継続）
grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 合言葉・APIキー保管テーブルはクライアントから一切触れない（RPC / service_role のみ）
revoke all on public.app_secrets from anon, authenticated;

-- 未ログイン時の期リスト表示用（RLSで key='cohorts' のみ許可）
grant select on public.app_meta to anon;

-- RLS内で使う権限判定関数
grant execute on function public.is_approved_member() to authenticated;
grant execute on function public.is_advisor() to authenticated;
grant execute on function public.has_role(text[]) to authenticated;

-- 今後追加するテーブルにも自動付与
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- ③ 再確認（authenticated に DELETE,INSERT,SELECT,UPDATE が並び、app_secrets が無ければOK）
select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privs
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee
order by table_name, grantee;

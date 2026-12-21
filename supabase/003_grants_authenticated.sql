-- Migration 003 — GRANTs de permissão para o role authenticated
-- Execute no SQL Editor do Supabase DEPOIS do schema.sql e da migration 002.
-- Sem estes grants, as políticas RLS não são suficientes: o PostgREST nega
-- o acesso mesmo com RLS configurada ("permission denied for table ...").

grant usage on schema public to authenticated;

grant select, insert, update, delete on public.members           to authenticated;
grant select, insert, update, delete on public.tasks             to authenticated;
grant select, insert, update, delete on public.content_items     to authenticated;
grant select, insert, update, delete on public.imports           to authenticated;
grant select, insert, update, delete on public.knowledge_posts   to authenticated;
grant select, insert, update, delete on public.meetings          to authenticated;

-- Sequências para UUIDs gerados pelo banco (gen_random_uuid não precisa,
-- mas mantemos seguro para futuros campos serial):
grant usage on all sequences in schema public to authenticated;

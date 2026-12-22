-- Migration 006 — ETAPA 3: Central de Conhecimento e Importação
-- Execute no SQL Editor do Supabase DEPOIS das migrations anteriores.
-- IDEMPOTENTE: seguro para rodar múltiplas vezes.

-- ============ CENTRAL DE CONHECIMENTO ============
-- Campos adicionais em knowledge_posts
alter table public.knowledge_posts add column if not exists categoria text;
alter table public.knowledge_posts add column if not exists area text;
alter table public.knowledge_posts add column if not exists arquivado boolean not null default false;
alter table public.knowledge_posts add column if not exists arquivo_url text;

-- Policies: membros ativos leem publicados não arquivados; admin gerencia tudo
drop policy if exists "knowledge_leem_publicados" on public.knowledge_posts;
drop policy if exists "knowledge_leem_ativos" on public.knowledge_posts;
create policy "knowledge_leem_ativos" on public.knowledge_posts
  for select to authenticated
  using (public.is_active_member() and (publicado or public.is_admin()) and not arquivado);
drop policy if exists "knowledge_inserem_admin" on public.knowledge_posts;
create policy "knowledge_inserem_admin" on public.knowledge_posts
  for insert to authenticated with check (public.is_admin());
drop policy if exists "knowledge_atualizam_admin" on public.knowledge_posts;
create policy "knowledge_atualizam_admin" on public.knowledge_posts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "knowledge_deletam_admin" on public.knowledge_posts;
create policy "knowledge_deletam_admin" on public.knowledge_posts
  for delete to authenticated using (public.is_admin());

-- ============ IMPORTAÇÃO ============
-- Guarda os dados extraídos do arquivo para revisão antes da aprovação
alter table public.imports add column if not exists dados_json jsonb;

-- Policies de imports: membros ativos enviam e leem; aprovação/rejeição só admin
drop policy if exists "imports_leem_ativos" on public.imports;
create policy "imports_leem_ativos" on public.imports
  for select to authenticated using (public.is_active_member());
drop policy if exists "imports_inserem_ativos" on public.imports;
create policy "imports_inserem_ativos" on public.imports
  for insert to authenticated with check (public.is_active_member());
drop policy if exists "imports_atualizam_admin" on public.imports;
create policy "imports_atualizam_admin" on public.imports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Comentário: o bucket de storage 'imports' já existe (migration original).
-- Os arquivos enviados ficam privados, acessíveis apenas a membros autenticados.

-- Migration 007 — Calendário, ganchos, roteiros, legendas e direção de arte
-- Execute no SQL Editor do Supabase DEPOIS das migrations anteriores.
-- IDEMPOTENTE: seguro para rodar múltiplas vezes.

alter table public.content_items add column if not exists referencia_externa text;
alter table public.content_items add column if not exists formato_original text;
alter table public.content_items add column if not exists pilar text;
alter table public.content_items add column if not exists objetivo text;
alter table public.content_items add column if not exists abordagem text;
alter table public.content_items add column if not exists canal text;
alter table public.content_items add column if not exists cta text;
alter table public.content_items add column if not exists captacao text;
alter table public.content_items add column if not exists responsavel_producao text;
alter table public.content_items add column if not exists proxima_skill text;
alter table public.content_items add column if not exists status_original text;
alter table public.content_items add column if not exists prazo_revisao text;

create unique index if not exists content_items_referencia_externa_idx
  on public.content_items (referencia_externa)
  where referencia_externa is not null;

alter table public.imports add column if not exists categoria text;
alter table public.imports add column if not exists conteudo_id uuid references public.content_items(id) on delete set null;

alter table public.imports drop constraint if exists imports_tipo_check;
alter table public.imports add constraint imports_tipo_check
  check (tipo in ('markdown','excel','csv','pdf'));

create table if not exists public.content_materials (
  id uuid primary key default gen_random_uuid(),
  content_id uuid references public.content_items(id) on delete cascade,
  tipo text not null check (tipo in ('gancho','roteiro','legenda','direcao_arte')),
  alternativa text,
  titulo text,
  conteudo text not null,
  dados_json jsonb not null default '{}'::jsonb,
  status text,
  import_id uuid references public.imports(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists content_materials_content_idx on public.content_materials (content_id, tipo);

alter table public.content_materials enable row level security;

drop policy if exists "materiais_leem_ativos" on public.content_materials;
create policy "materiais_leem_ativos" on public.content_materials
  for select to authenticated using (public.is_active_member());

drop policy if exists "materiais_inserem_ativos" on public.content_materials;
create policy "materiais_inserem_ativos" on public.content_materials
  for insert to authenticated with check (public.is_active_member());

drop policy if exists "materiais_atualizam_ativos" on public.content_materials;
create policy "materiais_atualizam_ativos" on public.content_materials
  for update to authenticated using (public.is_active_member()) with check (public.is_active_member());

drop policy if exists "materiais_deletam_admin" on public.content_materials;
create policy "materiais_deletam_admin" on public.content_materials
  for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.content_materials to authenticated;

-- Migration 004 — Aprovação de membros (porta de entrada com approval admin)
-- Execute no SQL Editor do Supabase DEPOIS das migrations anteriores.
-- IDEMPOTENTE: seguro para rodar múltiplas vezes (usa DROP IF EXISTS antes de CREATE).

-- 1. Coluna de status de acesso em members
alter table public.members add column if not exists status text not null default 'pendente'
  check (status in ('pendente','ativo','bloqueado'));

-- 2. Cria registro de membro PENDENTE automaticamente quando alguém se cadastra
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.members (id, nome, papel, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    'integrante',
    'pendente'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 3. Function para verificar membro ativo (usada nas policies RLS)
create or replace function public.is_active_member()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where id = auth.uid() and status = 'ativo'
  );
$$;

-- 4. Policies — DROP IF EXISTS antes de cada CREATE (idempotente)

-- members: usuário lê o próprio registro; admin gerencia todos
drop policy if exists "members_leem_autenticados" on public.members;
drop policy if exists "members_leem_proprio_ou_admin" on public.members;
create policy "members_leem_proprio_ou_admin" on public.members
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- tasks: só membros ativos
drop policy if exists "tasks_leem_autenticados" on public.tasks;
drop policy if exists "tasks_leem_ativos" on public.tasks;
create policy "tasks_leem_ativos" on public.tasks
  for select to authenticated using (public.is_active_member());
drop policy if exists "tasks_inserem_autenticados" on public.tasks;
drop policy if exists "tasks_inserem_ativos" on public.tasks;
create policy "tasks_inserem_ativos" on public.tasks
  for insert to authenticated with check (public.is_active_member());
drop policy if exists "tasks_atualizam_autenticados" on public.tasks;
drop policy if exists "tasks_atualizam_ativos" on public.tasks;
create policy "tasks_atualizam_ativos" on public.tasks
  for update to authenticated using (public.is_active_member()) with check (public.is_active_member());

-- content_items: só membros ativos
drop policy if exists "content_leem_autenticados" on public.content_items;
drop policy if exists "content_leem_ativos" on public.content_items;
create policy "content_leem_ativos" on public.content_items
  for select to authenticated using (public.is_active_member());
drop policy if exists "content_inserem_autenticados" on public.content_items;
drop policy if exists "content_inserem_ativos" on public.content_items;
create policy "content_inserem_ativos" on public.content_items
  for insert to authenticated with check (public.is_active_member());
drop policy if exists "content_atualizam_autenticados" on public.content_items;
drop policy if exists "content_atualizam_ativos" on public.content_items;
create policy "content_atualizam_ativos" on public.content_items
  for update to authenticated using (public.is_active_member()) with check (public.is_active_member());

-- imports: só membros ativos enviam/leem; aprovação só admin
drop policy if exists "imports_leem_autenticados" on public.imports;
drop policy if exists "imports_leem_ativos" on public.imports;
create policy "imports_leem_ativos" on public.imports
  for select to authenticated using (public.is_active_member());
drop policy if exists "imports_inserem_autenticados" on public.imports;
drop policy if exists "imports_inserem_ativos" on public.imports;
create policy "imports_inserem_ativos" on public.imports
  for insert to authenticated with check (public.is_active_member());

-- knowledge_posts: membros ativos leem publicados; escrita só admin
drop policy if exists "knowledge_leem_publicados" on public.knowledge_posts;
drop policy if exists "knowledge_leem_ativos" on public.knowledge_posts;
create policy "knowledge_leem_ativos" on public.knowledge_posts
  for select to authenticated using (publicado or public.is_admin() or public.is_active_member());

-- meetings: só membros ativos
drop policy if exists "meetings_leem_autenticados" on public.meetings;
drop policy if exists "meetings_leem_ativos" on public.meetings;
create policy "meetings_leem_ativos" on public.meetings
  for select to authenticated using (public.is_active_member());
drop policy if exists "meetings_inserem_autenticados" on public.meetings;
drop policy if exists "meetings_inserem_ativos" on public.meetings;
create policy "meetings_inserem_ativos" on public.meetings
  for insert to authenticated with check (public.is_active_member());
drop policy if exists "meetings_atualizam_autenticados" on public.meetings;
drop policy if exists "meetings_atualizam_ativos" on public.meetings;
create policy "meetings_atualizam_ativos" on public.meetings
  for update to authenticated using (public.is_active_member()) with check (public.is_active_member());

-- 5. Como aprovar um membro (admin executa no SQL Editor):
-- update public.members set status = 'ativo' where id = '<uuid-do-usuario>';
-- Para bloquear:
-- update public.members set status = 'bloqueado' where id = '<uuid-do-usuario>';

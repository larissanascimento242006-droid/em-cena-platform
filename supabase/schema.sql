-- EM CENA — Fundação de dados (Etapa 1)
-- Executor: SQL Editor do projeto Supabase da Larissa.
-- Seguro para rodar uma vez. Não contém credenciais.
-- Ordem importante: tabelas → function is_admin() → RLS → policies → storage.

-- ---------- Tabelas ----------
create table if not exists public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  funcao text,
  papel text not null default 'integrante' check (papel in ('admin','integrante')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  responsavel_id uuid references public.members(id) on delete set null,
  responsavel_nome text,
  concluida boolean not null default false,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now()
);

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  formato text check (formato in ('POST','REEL','STORY','AO VIVO')),
  data_publicacao date,
  status text not null default 'ideacao' check (status in
    ('ideacao','producao','revisao','pronto','publicado')),
  responsavel_id uuid references public.members(id) on delete set null,
  prazo date,
  lembrete_em timestamptz,
  origem text,
  criado_em timestamptz not null default now()
);

create table if not exists public.imports (
  id uuid primary key default gen_random_uuid(),
  arquivo_nome text not null,
  arquivo_path text,
  tipo text check (tipo in ('markdown','excel','csv')),
  enviado_por uuid references auth.users(id) on delete set null,
  status text not null default 'pendente' check (status in
    ('pendente','revisao','aprovado','rejeitado')),
  itens_criados integer not null default 0,
  criado_em timestamptz not null default now()
);

create table if not exists public.knowledge_posts (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  corpo text not null,
  publicado boolean not null default false,
  autor_id uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  realizado_em timestamptz not null,
  pauta text,
  ata text,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now()
);

-- ---------- Helper ----------
-- is_admin(): verifica papel sem disparar recursão RLS em members.
-- Criada DEPOIS das tabelas para que a referência a public.members exista.
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where id = auth.uid() and papel = 'admin' and ativo
  );
$$;

-- ---------- Row Level Security ----------
alter table public.members        enable row level security;
alter table public.tasks          enable row level security;
alter table public.content_items  enable row level security;
alter table public.imports        enable row level security;
alter table public.knowledge_posts enable row level security;
alter table public.meetings       enable row level security;

-- members: leitura para autenticados; escrita só admin.
create policy "members_leem_autenticados" on public.members
  for select to authenticated using (true);
create policy "members_inserem_admin" on public.members
  for insert to authenticated with check (public.is_admin());
create policy "members_atualizam_admin" on public.members
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "members_deletam_admin" on public.members
  for delete to authenticated using (public.is_admin());

-- tasks: equipe colabora; anônimos não acessam.
create policy "tasks_leem_autenticados" on public.tasks
  for select to authenticated using (true);
create policy "tasks_inserem_autenticados" on public.tasks
  for insert to authenticated with check (auth.uid() = criado_por);
create policy "tasks_atualizam_autenticados" on public.tasks
  for update to authenticated using (true) with check (true);
create policy "tasks_deletam_admin" on public.tasks
  for delete to authenticated using (public.is_admin());

-- content_items: equipe colabora no acompanhamento da execução.
create policy "content_leem_autenticados" on public.content_items
  for select to authenticated using (true);
create policy "content_inserem_autenticados" on public.content_items
  for insert to authenticated with check (true);
create policy "content_atualizam_autenticados" on public.content_items
  for update to authenticated using (true) with check (true);
create policy "content_deletam_admin" on public.content_items
  for delete to authenticated using (public.is_admin());

-- imports: autenticados enviam e leem; aprovação só admin.
create policy "imports_leem_autenticados" on public.imports
  for select to authenticated using (true);
create policy "imports_inserem_autenticados" on public.imports
  for insert to authenticated with check (auth.uid() = enviado_por);
create policy "imports_atualizam_admin" on public.imports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- knowledge_posts: leitura de publicados para equipe; escrita só admin.
create policy "knowledge_leem_publicados" on public.knowledge_posts
  for select to authenticated using (publicado or public.is_admin());
create policy "knowledge_inserem_admin" on public.knowledge_posts
  for insert to authenticated with check (public.is_admin());
create policy "knowledge_atualizam_admin" on public.knowledge_posts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "knowledge_deletam_admin" on public.knowledge_posts
  for delete to authenticated using (public.is_admin());

-- meetings: equipe lê e cria; ata final pode ser editada por admin.
create policy "meetings_leem_autenticados" on public.meetings
  for select to authenticated using (true);
create policy "meetings_inserem_autenticados" on public.meetings
  for insert to authenticated with check (auth.uid() = criado_por);
create policy "meetings_atualizam_autenticados" on public.meetings
  for update to authenticated using (true) with check (true);
create policy "meetings_deletam_admin" on public.meetings
  for delete to authenticated using (public.is_admin());

-- ---------- Permissões SQL (GRANTs) ----------
-- Além do RLS, o PostgREST exige grants para o role authenticated.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.members           to authenticated;
grant select, insert, update, delete on public.tasks             to authenticated;
grant select, insert, update, delete on public.content_items     to authenticated;
grant select, insert, update, delete on public.imports           to authenticated;
grant select, insert, update, delete on public.knowledge_posts   to authenticated;
grant select, insert, update, delete on public.meetings          to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ---------- Storage ----------
-- Bucket privado para importações (Markdown/Excel/CSV do Dept. de Conteúdo).
insert into storage.buckets (id, name, public)
values ('imports', 'imports', false)
on conflict (id) do nothing;

create policy "imports_storage_upload_autenticados" on storage.objects
  for insert to authenticated with check (bucket_id = 'imports');
create policy "imports_storage_leem_autenticados" on storage.objects
  for select to authenticated using (bucket_id = 'imports');
create policy "imports_storage_deletam_admin" on storage.objects
  for delete to authenticated using (bucket_id = 'imports' and public.is_admin());

-- ---------- Primeiro admin ----------
-- Depois do primeiro integrante criar a conta (Authentication → Users),
-- promova ele a admin com o comando abaixo substituindo o e-mail/id:
-- update public.members set papel = 'admin' where id = '<uuid-do-usuario>';
-- e insira o membro com:
-- insert into public.members (id, nome, papel) values ('<uuid-do-usuario>', '<nome-real>', 'admin');

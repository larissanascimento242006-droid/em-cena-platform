-- Migration 005 — ETAPA 2: Equipe (campos) e Produção (campos de demanda)
-- Execute no SQL Editor do Supabase DEPOIS das migrations anteriores.
-- IDEMPOTENTE: seguro para rodar múltiplas vezes.

-- ============ EQUIPE ============
-- Campos de áreas de atuação e disponibilidade em members
alter table public.members add column if not exists areas text;
alter table public.members add column if not exists disponibilidade text;

-- Membros ativos podem ler a lista de membros (necessário para atribuir responsáveis nas demandas)
drop policy if exists "members_leem_proprio_ou_admin" on public.members;
create policy "members_leem_ativos_ou_admin" on public.members
  for select to authenticated using (public.is_active_member() or public.is_admin());

-- ============ PRODUÇÃO ============
-- Campos de demanda em content_items
alter table public.content_items add column if not exists descricao text;
alter table public.content_items add column if not exists observacoes text;
alter table public.content_items add column if not exists evento text;
alter table public.content_items add column if not exists arquivo_url text;

-- Status do fluxo de produção (substitui os status genéricos anteriores)
update public.content_items set status = 'nao_iniciada'
  where status not in ('nao_iniciada','em_andamento','aguardando_revisao','ajustes_solicitados','aprovada','concluida');
alter table public.content_items drop constraint if exists content_items_status_check;
alter table public.content_items add constraint content_items_status_check
  check (status in ('nao_iniciada','em_andamento','aguardando_revisao','ajustes_solicitados','aprovada','concluida'));

-- Comentário: para aprovar/atualizar demanda, members ativos já têm permissão
-- (policies de content_items da migration 004). Admin também é membro ativo.

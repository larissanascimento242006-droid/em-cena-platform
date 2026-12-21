-- Migration 002 — campo de responsável em texto livre (tasks)
-- Execute no SQL Editor do Supabase DEPOIS do schema.sql original.
-- Until o cadastro real de membros (etapa Equipe & escalas), o responsável
-- é guardado como texto livre nesta coluna.
alter table public.tasks add column if not exists responsavel_nome text;

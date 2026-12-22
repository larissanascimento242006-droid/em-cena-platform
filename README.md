# EM CENA — Plataforma da Equipe de Mídia

Plataforma interna para a equipe de mídia da igreja **EM CENA**. Usa a identidade visual oficial da marca (azul `#012168` + marfim `#F4EADD`, tipografia Bricolage Grotesque + DM Sans).

## Módulos

- **Início** — resumo da semana, próximas publicações, prazos de produção e tarefas pendentes.
- **Calendário do mês** — planejamento visual com alternativa semanal; abre o detalhe de cada conteúdo com os materiais vinculados.
- **Ganchos** — alternativas de gancho de cada conteúdo, preservando recomendações e observações.
- **Roteiros** — roteiros por conteúdo, com telas, cenas, textos e pendências.
- **Legendas** — legendas por conteúdo, com CTA, hashtags e botão de cópia.
- **Produção** — demandas com responsável, formato, status, prazo de entrega e data de publicação.
- **Equipe & tarefas** — cadastro de integrantes, áreas, funções e tarefas.
- **Importação** — seleção do tipo de material e de um ou vários arquivos `.md`, `.xlsx`, `.xls`, `.csv` ou `.pdf`; calendário, ganchos, roteiros, legendas e direção de arte são vinculados pelo ID do conteúdo.
- **Conhecimento** — manuais, procedimentos, tutoriais e materiais de referência.

A interface está em português e é responsiva, com navegação lateral no computador e barra inferior no celular.

## Exportar a pauta

Na aba **Calendário do mês**, use o cartão **Exportar pauta** para baixar todos os conteúdos organizados com datas, prazos, responsável, status, evento, descrição e observações:

- PDF
- Excel (`.xlsx`)
- Markdown (`.md`)
- CSV (`.csv`)

A exportação é gerada no navegador. O Excel usa a biblioteca local `vendor/xlsx.full.min.js`; não é necessário enviar os dados a um serviço externo. A leitura de PDF também é feita localmente com `vendor/pdf.min.js`.

## Dados e Supabase

Quando o login está ativo, os dados são sincronizados com o projeto Supabase configurado em `supabase.config.js` e no fallback de `index.html`. O frontend usa somente a chave pública publishable; nunca use a chave `service_role` no navegador.

As tabelas, políticas RLS e o storage estão documentados em:

- `supabase/schema.sql`
- `supabase/002_tasks_responsavel_nome.sql`
- `supabase/003_grants_authenticated.sql`
- `supabase/004_aprovacao_membros.sql`
- `supabase/005_etapa2_equipe_producao.sql`
- `supabase/006_etapa3_conhecimento_importacao.sql`
- `supabase/007_modulos_conteudo.sql`
- `docs/banco-de-dados.md`

A migration `007_modulos_conteudo.sql` precisa ser executada antes de usar as novas abas. Ela cria os campos do calendário e a tabela `content_materials`, que guarda ganchos, roteiros, legendas e direção de arte vinculados ao conteúdo. Os arquivos originalmente importados ficam no bucket privado `imports`, quando o storage está configurado.

## Como usar

A versão publicada está em:
**https://larissanascimento242006-droid.github.io/em-cena-platform/**

## Identidade visual

- Cores: azul `#012168`, marfim `#F4EADD` e tons de apoio.
- Fontes: Bricolage Grotesque para títulos e DM Sans para textos.
- Elemento: monograma EC.

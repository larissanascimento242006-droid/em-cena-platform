# Auditoria — Plataforma EM CENA (versão atual)

Data da auditoria: 21/12/2026
Escopo: repositório `larissanascimento242006-droid/em-cena-platform`, branch `main` (pós PR #2).
Método: leitura integral do código-fonte (`index.html`, `README.md`) e análise estática de funcionamento, navegação e responsividade. **Nenhuma alteração foi feita no projeto durante esta auditoria.**

---

## A. O que já existe

**Estrutura do projeto**
- Repositório GitHub com 2 arquivos na raiz: `index.html` (aplicação completa, ~14,5 KB) e `README.md`.
- Aplicação web autocontida: HTML + CSS + JavaScript puro, sem framework, sem build, sem dependências de pacote.
- Publicação via **GitHub Pages** (branch `main`, pasta `/`), URL: `https://larissanascimento242006-droid.github.io/em-cena-platform/`.
- Histórico git com 3 entregas: versão inicial (com Estúdio de artes), tradução para pt-BR (PR #1) e remoção do Estúdio (PR #2).

**Tecnologias utilizadas**
- HTML5, CSS3 (variáveis CSS para a paleta da marca), JavaScript vanilla (ES6).
- Fontes Google Fonts: Bricolage Grotesque (títulos) e DM Sans (textos).
- Identidade visual EM CENA aplicada: azul `#012168`, marfim `#F4EADD` e tons de apoio.

**Módulos desenvolvidos**
1. **Início (dashboard)** — 4 cards de indicadores, lista "Foco de hoje" (tarefas) e lista "Próximos no ar".
2. **Pauta de conteúdo** — grade semanal de 7 dias com posts, formulário para adicionar publicação (dia, formato, título).
3. **Equipe & tarefas** — lista de tarefas com checkbox, formulário de nova tarefa com responsável, cards informativos de 4 pessoas.

## B. O que está funcionando

Funcionalidades reais (rodam no navegador, em memória):
- **Navegação entre abas** (Início / Pauta / Equipe) via JavaScript.
- **Checklist de tarefas**: marcar/desmarcar conclusão, com reflexos no dashboard e na aba de equipe.
- **Adicionar tarefa**: cria tarefa na lista em memória com responsável.
- **Adicionar publicação à pauta**: cria post no dia escolhido e re-renderiza a semana.
- **Grade semanal dinâmica**: datas calculadas a partir da data atual e destaque do dia corrente.

## C. O que está apenas demonstrativo (visual, não conectado a dados)

- Cards de indicadores do dashboard: números `8`, `5`, `24` e "Dom · 18h" são **textos fixos**, não calculados.
- Lista "Próximos no ar": HTML fixo, **não reflete** os posts da pauta.
- Rótulo "Semana de 12–18 de maio": texto fixo, contradiz o calendário dinâmico.
- Cards de pessoas (Analog, Bia, Caio, Duda): **nomes de demonstração**, sem cadastro real de equipe.
- "Artes da igreja · 24 · prontas no Canva": indicador fictício.

## D. O que precisa ser corrigido

1. **Persistência inexistente (crítico):** tasks e posts ficam apenas em Arrays JavaScript. Todo F5 **apaga todos os dados**. Não há banco de dados, backend ou armazenamento compartilhado.
2. **Instrução que não corresponde à Interface:** a pauta diz "Clique em um dia para adicionar uma publicação", mas **os dias não são clicáveis** — só o formulário abaixo funciona.
3. **Responsividade mobile quebrada (crítico):**
   - Não existe **nenhuma media query** no CSS atual (a única foi removida junto com o Estúdio).
   - Sidebar de largura fixa (230 px) em layout flex: espreme o conteúdo em celular.
   - Grade da pauta com **7 colunas fixas**: dias ilegíveis em telas estreitas.
4. **Dados fixos desconectados:** indicadores, "Próximos no ar" e rótulo de semana precisam ser ligados aos dados reais (ou removidos até haver dados reais).
5. **Nomes de equipe de demonstração** devem ser substituídos por dados reais fornecidos pela equipe — não foram inventados novos.
6. Sem autenticação, permissões, tratamento de erros, acessibilidade (ARIA) e testes.

## E. O que está faltando (para virar sistema real)

Para um sistema real com dados compartilhados, faltam:
- **Backend e banco de dados** (persistência e colaboração entre pessoas).
- **Autenticação e permissões** (login da equipe; papéis de admin/membro).
- **Armazenamento compartilhado** de arquivos e anexos.

Funcionalidades de produto solicitadas e ainda não existentes:
- Gestão de conteúdos e produção (status: ideação → produção → revisão → pronto → publicado).
- Prazos, responsáveis e **lembretes/notificações**.
- **Importação inteligente de Markdown, Excel e CSV** produzidos pelo Departamento de Conteúdo do Mistral.
- Equipe, funções e **escalas** (com dados reais).
- **Central de conhecimento**.
- **Reuniões e comunicação interna** (atas, decisões, recados).

**Diretriz de escopo:** a plataforma **não deve duplicar** as funções do Departamento de Conteúdo do Mistral. Ela organiza e **acompanha a execução** dos materiais que esse departamento produz (importa, distribui responsáveis, prazos e status).

## F. Arquitetura técnica recomendada para evoluir

Recomendação pragmática para uma equipe pequena:

- **Frontend:** evoluir o `index.html` atual (SPA em JS vanilla) — manter a identidade visual e a estrutura de abas, adicionar roteamento por hash para navegação persistente. Publicação continua no GitHub Pages.
- **Backend-as-a-Service: Supabase** (camada gratuita generosa, não exige operar servidor):
  - **Postgres** para os dados (tabelas: `members`, `tasks`, `content_items`, `production_status`, `meetings`, `knowledge_base`, `imports`).
  - **Auth** para login da equipe (magic link e/ou Google).
  - **Storage** para anexos e arquivos de importação.
  - **Realtime** para colaboração em tempo real.
- **Importação de arquivos:** parsing no frontend — Markdown (metadados + corpo), CSV (parse nativo), Excel via SheetJS (CDN) — enviando para a tabela `imports` com status de revisão antes de publicar na pauta.
- **Alternativa**, se preferir controlar a infraestrutura: Node.js + Express + PostgreSQL em Render/Railway/Fly.

## G. Plano de desenvolvimento por etapas

1. **Etapa 0 — Backup e auditoria** (esta entrega): ZIP do projeto atual + relatório.
2. **Etapa 1 — Fundação de dados:** modelo Supabase, tabelas iniciais, seed com dados reais (após confirmação pela equipe).
3. **Etapa 2 — Autenticação e permissões:** login da equipe e papéis.
4. **Etapa 3 — Correções de usabilidade e mobile:** menu mobile, dias clicáveis, indicadores conectados aos dados, remoção de textos fixos.
5. **Etapa 4 — Gestão de produção:** status, prazos, responsáveis, lembretes.
6. **Etapa 5 — Importação Markdown/CSV/Excel** do Departamento de Conteúdo.
7. **Etapa 6 — Equipe, funções e escalas** (com dados reais fornecidos).
8. **Etapa 7 — Central de conhecimento.**
9. **Etapa 8 — Reuniões e comunicação interna.**
10. **Etapa 9 — Testes, acessibilidade e deploy definitivo.**

---

**Próximo passo:** aguardando avaliação desta auditoria antes de iniciar qualquer alteração. O backup completo está em `auditoria/em-cena-platform-backup.zip` neste mesmo branch.

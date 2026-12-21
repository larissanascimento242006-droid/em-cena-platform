# EM CENA — Plataforma da Equipe de Mídia

Plataforma interna para a equipe de mídia da igreja **EM CENA**. Construída com a identidade visual oficial da marca (azul `#012168` + marfim `#F4EADD`, tipografia Bricolage Grotesque + DM Sans).

## Módulos

- **Início** — visão da semana com indicators calculados das tarefas e da pauta
- **Pauta de conteúdo** — calendário editorial semanal; toque em um dia para selecionar e adicionar publicações
- **Equipe & tarefas** — quadro de tarefas com responsável (opcional)

Interface em português, responsiva (navegação lateral no computador, barra inferior no celular).

## Como usar

Abra o `index.html` no navegador ou acesse a versão publicada:
**https://larissanascimento242006-droid.github.io/em-cena-platform/**

### Modo de dados atual (Etapa 1)

Os dados (tarefas e pauta) são salvos no **localStorage do navegador/dispositivo**. Funciona e persiste, mas **não é compartilhado** entre pessoas nem dispositivos. Nenhum integrante foi cadastrado — o cadastro real entra na etapa de Equipe & escalas.

## Fundação Supabase (preparada, aguardando credenciais)

A integração com backend compartilhado está **preparada mas não ativa**:

- `supabase/schema.sql` — tabelas, políticas RLS e storage. Executar no SQL Editor do projeto Supabase.
- `supabase/config.example.js` — template de configuração do frontend (somente `anon public key`; **nunca** `service_role`).
- `docs/banco-de-dados.md` — desenho completo: papéis (admin/integrante), permissões, autenticação, RLS, storage e limitaciones do plano gratuito.

Para ativar, é necessário criar o projeto no Supabase e fornecer Project URL + anon key (ver `docs/banco-de-dados.md`, seção 7).

## Identidade visual

Segue o manual da marca EM CENA:
- Cores: Azul `#012168`, Marfim `#F4EADD` + tons de apoio
- Fontes: Bricolage Grotesque (títulos) e DM Sans (textos)
- Elementos: recortes do monograma EC

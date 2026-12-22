# EM CENA — Fundação de dados (Etapa 1)

Documento de desenho da fundação. **Nenhuma credencial está neste repositório.** A integração real com o Supabase fica bloqueada até a criação da conta e fornecimento das credenciais (ver seção "Pendências da Larissa").

## 1. Papéis e permissões

| Permissão | Administrador | Integrante |
|---|---|---|
| Ver pauta, tarefas e dashboard | Sim | Sim |
| Criar/editar/concluir tarefas | Sim | Sim |
| Criar/editar posts na pauta | Sim | Sim |
| Gerenciar integrantes, funções e escalas | Sim | Não |
| Importar arquivos (Markdown/Excel/CSV) | Sim | Sim (envia para revisão) |
| Aprovar/rejeitar importações | Sim | Não |
| Central de conhecimento: ler | Sim | Sim |
| Central de conhecimento: publicar/editar | Sim | Não |
| Reuniões: criar atas e decisões | Sim | Sim (propõe) / Admin (publica) |

Princípio: **integrante executa o trabalho da equipe; administrador gerencia pessoas, aprovações e conteúdo da central de conhecimento.**

## 2. Autenticação

- Provedor: **Supabase Auth** (login por e-mail com magic link — sem senha para decorar — e/ou Google, a definir com a equipe).
- Cada integrante entra com o próprio e-mail; o frontend nunca vê senhas nem chaves secretas.
- Somente a **anon public key** vai no frontend. A **service_role key nunca é usada no frontend** e fica apenas no backend/ops, se algum dia for necessária.

## 3. Estrutura do banco (PostgreSQL via Supabase)

```sql
-- Integrantes da equipe (vinculado ao auth.users do Supabase)
members (
  id uuid primary key references auth.users(id),
  nome text not null,
  funcao text,              -- ex.: edição, fotos, design (preenchido com dados reais)
  papel text not null default 'integrante' check (papel in ('admin','integrante')),
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
)

-- Tarefas da equipe
tasks (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  responsavel_id uuid references members(id),  -- nulo até cadastro real de membros
  concluida boolean not null default false,
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now()
)

-- Itens de conteúdo/produção (acompanha execução dos materiais do Dept. de Conteúdo)
content_items (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  formato text check (formato in ('POST','REEL','STORY','AO VIVO')),
  data_publicacao date,
  status text not null default 'ideacao' check (status in
    ('ideacao','producao','revisao','pronto','publicado')),
  responsavel_id uuid references members(id),
  prazo date,                       -- prazo de entrega
  lembrete_em timestamptz,          -- lembrete
  origem text,                      -- ex.: 'dept-conteudo' na importação
  criado_em timestamptz not null default now()
)

-- Importações de arquivos do Departamento de Conteúdo (Markdown/Excel/CSV)
imports (
  id uuid primary key default gen_random_uuid(),
  arquivo_nome text not null,
  arquivo_path text,                -- path no Supabase Storage
  tipo text check (tipo in ('markdown','excel','csv')),
  enviado_por uuid references auth.users(id),
  status text not null default 'pendente' check (status in
    ('pendente','revisao','aprovado','rejeitado')),
  itens_criados integer not null default 0,
  criado_em timestamptz not null default now()
)

-- Central de conhecimento
knowledge_posts (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  corpo text not null,              -- markdown
  publicado boolean not null default false,
  autor_id uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
)

-- Reuniões e comunicação interna
meetings (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  realizado_em timestamptz not null,
  pauta text,
  ata text,                         -- markdown
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now()
)
```

## 4. Políticas de segurança (RLS)

Todas as tabelas têm **Row Level Security habilitado**. Regras:

- **tasks, content_items, meetings**: integrantes autenticados leem e escrevem (equipe colabora); `criado_por` preenchido automaticamente com `auth.uid()`.
- **members**: qualquer autenticado lê (para exibir responsáveis); **somente admin** insere/atualiza/remove (`papel = 'admin'` verificado através de uma function `is_admin()` com `security definer` para evitar recursão RLS).
- **imports**: autenticados inserem e leem os próprios; somente **admin** atualiza `status` para aprovado/rejeitado.
- **knowledge_posts**: autenticados leem os publicados; somente **admin** cria/edita/publica.
- **Storage (bucket `imports`)**: upload apenas autenticado; leitura autenticada; delete somente admin.
- **Anônimos (não logados): acesso negado a tudo.**

O script completo está em `supabase/schema.sql` para execução no SQL Editor do Supabase.

## 5. Armazenamento de arquivos

- Bucket Supabase Storage **`imports`** (privado): arquivos Markdown, Excel e CSV enviados pelo Departamento de Conteúdo.
- Structure: `imports/<user-id>/<timestamp>-<nome-arquivo>`.
- Arquivos são **privados** — só integrantes logados baixam. Links públicos não são gerados.
- A arte final produzida no Canva **não** é hospedada aqui por enquanto; a plataforma referencia links externos quando necessário (etapas futuras).

## 6. Limitações do plano gratuito do Supabase

- until 500 MB de banco, 1 GB de storage e 2 GB de banda/mês (suficiente para o início).
- Projects pausados após ~1 semana de inatividade (acorda no primeiro acesso).
- Auth: limites de requisições e MAU dentro da faixa grátis.
- Realtime e Edge Functions disponíveis na faixa grátis com quotas.
- **Consequência:** para o porte da equipe de mídia de uma igreja, o plano gratuito é adequado no início; acompanhar o uso no painel do Supabase.

## 7. Pendências da Larissa (bloqueiam a integração real)

1. Criar conta em [supabase.com](https://supabase.com) e um novo projeto (escolher região próxima do Brasil, ex.: `sa-east-1` se disponível).
2. No **SQL Editor** do projeto, executar o conteúdo de `supabase/schema.sql`.
3. Em **Project Settings → API**, copiar **Project URL** e **anon public key**.
4. Me enviar esses dois valores (ou me autorizar a usá-los como segredos do repositório GitHub, se preferir).
5. Em **Authentication → Providers**, habilitar o provedor de login escolhido (e-mail magic link e/ou Google).
6. Em **Storage**, o bucket `imports` será criado pelo schema.sql; conferir se a política RLS de storage foi aplicada.

**Até lá:** o frontend funciona em modo local (dados salvos no navegador do dispositivo, sem compartilhamento entre pessoas) — isso está documentado e não é apresentado como integração Supabase funcional.

## 8. Módulos de conteúdo — migration 007

O calendário continua centralizado em `content_items`, agora com `referencia_externa`, `formato_original`, `pilar`, `objetivo`, `abordagem`, `canal`, `cta`, `captacao`, `responsavel_producao`, `proxima_skill`, `status_original` e `prazo_revisao`.

A tabela `content_materials` guarda os materiais vinculados:

| Campo | Uso |
|---|---|
| `content_id` | Conteúdo do calendário; nulo somente para orientação geral de arte |
| `tipo` | `gancho`, `roteiro`, `legenda` ou `direcao_arte` |
| `alternativa` | Ex.: A1, A2, B1; preserva as alternativas de gancho |
| `conteudo` | Texto do material |
| `dados_json` | Registro original preservado para auditoria |
| `import_id` | Importação de origem |

`imports` também recebe `categoria`, `conteudo_id` e suporte a `pdf`. A RLS permite leitura e escrita por membros ativos e remoção somente por administrador. O script completo está em `supabase/007_modulos_conteudo.sql`.

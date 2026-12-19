# AnotAI

Plataforma web privada de estudos colaborativos: cursos, anotações conectadas, tarefas, calendário e um tutor de IA por disciplina.

> **Estado atual: Etapa 1 (Fundação) concluída · Etapa 2 (Biblioteca) em andamento** — veja o checklist no fim.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Supabase (Auth, Postgres, Storage) · Vercel

## Configuração

### 1. Banco de dados (Supabase)

1. Abra o projeto no painel do Supabase → **SQL Editor**.
2. Execute `supabase/migrations/20261219000100_foundation.sql` e, em seguida, `supabase/migrations/20261219000200_table_grants.sql` (a segunda é idempotente) e depois `supabase/migrations/20261219000300_library.sql` (Etapa 2: biblioteca, documentos, materiais e bucket `materials`).
   (Alternativa com a CLI: `supabase link --project-ref cgxzjmppihmvcgbeqftc` e `supabase db push`.)
3. Execute `supabase/tests/rls_foundation.sql` e `supabase/tests/rls_library.sql` — devem terminar com *"RLS da Etapa 1/2: todas as verificações passaram"*. (Ambos rodam em transação com ROLLBACK.)
4. **Authentication → URL Configuration**:
   - *Site URL*: a URL do app na Vercel (ex.: `https://anotai.vercel.app`).
   - *Redirect URLs*: adicione `https://SEU-APP.vercel.app/**` e `http://localhost:3000/**`.
5. (Opcional, para começar mais rápido) **Authentication → Providers → Email**: desative *Confirm email* enquanto testa. Em produção, mantenha ativado.

### 2. Variáveis de ambiente

Copie `.env.example` para `.env.local` e preencha. Na Vercel (**Settings → Environment Variables**) cadastre:

| Variável | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://cgxzjmppihmvcgbeqftc.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | chave `sb_publishable_...` |
| `NEXT_PUBLIC_SITE_URL` | URL pública do app |

Chaves privadas (`SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`) só serão necessárias na Etapa 5 e **nunca** devem ir para o frontend ou para o Git.

### 3. Rodar localmente

```bash
npm install
npm run dev
```

## Primeiro uso (Marco e Beto)

1. Marco cria a conta em `/cadastro` e cria o espaço de estudos.
2. Em **Configurações → Membros**, Marco convida o e-mail do Beto. O link do convite é copiado para a área de transferência (o envio por e-mail não é automático).
3. Beto cria a conta com **o mesmo e-mail convidado**, abre o link e aceita.

## Estrutura

```
src/
  app/            rotas (auth, app, convite, callback)
  components/     ui/ (design system), layout/, auth/, settings/, library/, editor/
  lib/
    supabase/     clientes browser/server e middleware de sessão
    data/         camada de acesso a dados (server)
    validations/  schemas Zod
    position.ts   ordenação fracionária (arrastar e soltar)
supabase/
  migrations/     SQL versionado
  tests/          testes de RLS
```

## Segurança

- RLS ativa em todas as tabelas; criação de espaço e aceite de convite passam por funções `security definer` com `search_path` fixo.
- A chave publicável do Supabase é pública por design; a proteção está nas políticas RLS.
- Avatares: bucket com limite de 2 MB e tipos PNG/JPG/WebP; cada usuário escreve só na própria pasta.

## Etapa 2 — Biblioteca: situação

Pronto: cursos, disciplinas (inclusive independentes), unidades e aulas com arrastar-e-soltar e renomear no lugar;
conclusão de aula **individual** e progresso por disciplina/curso; anotações com editor Tiptap (menu `/`, títulos, listas,
checklists, citações, código com realce, tabelas, caixa de destaque, links) e autosave com **controle de concorrência**
(versão otimista: um salvamento antigo nunca sobrescreve outro mais novo); materiais (upload para Storage privado com limite
de 25 MB e tipos permitidos, links, YouTube via oEmbed, visualizador de PDF/imagem/vídeo); autoria (`created_by`/`updated_by`
por trigger) e feed de atividades automático; exclusão lógica; "continuar de onde parei" por pessoa.

Ainda **não** feito nesta etapa: imagens/vídeo/PDF/fórmulas dentro do editor, links entre páginas, backlinks e tags,
mover aula entre unidades, capa do curso, restaurar itens excluídos pela interface (hoje só via banco), duração do vídeo
do YouTube (exige `YOUTUBE_API_KEY`). Edição simultânea em tempo real, comentários e histórico de versões são a Etapa 3.

## Próximas etapas

3 Colaboração · 4 Kanban e calendário · 5 IA (Gemini free tier) · 6 Ofensiva · 7 Refinamento.

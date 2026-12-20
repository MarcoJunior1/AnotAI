# AnotAI

Plataforma web privada de estudos colaborativos: cursos, anotações conectadas, tarefas, calendário e um tutor de IA por disciplina.

> **Estado atual: Etapas 1, 3 e 4 concluídas · Etapa 2 (Biblioteca) com pendências listadas abaixo.**

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Supabase (Auth, Postgres, Storage) · Vercel

## Configuração

### 1. Banco de dados (Supabase)

1. Abra o projeto no painel do Supabase → **SQL Editor**.
2. Execute `supabase/migrations/20261219000100_foundation.sql` e, em seguida, `supabase/migrations/20261219000200_table_grants.sql` (a segunda é idempotente) depois `supabase/migrations/20261219000300_library.sql` (Etapa 2: biblioteca, documentos, materiais e bucket `materials`) depois `supabase/migrations/20261219000400_collaboration.sql` (Etapa 3: edição simultânea, versões, comentários, notificações e canais Realtime privados) e, por fim, `supabase/migrations/20261219000500_productivity.sql` (Etapa 4: Kanban, calendário, sessões de foco e lembretes).
   (Alternativa com a CLI: `supabase link --project-ref cgxzjmppihmvcgbeqftc` e `supabase db push`.)
3. Execute `supabase/tests/rls_foundation.sql`, `rls_library.sql`, `rls_collab.sql` e `rls_productivity.sql` — devem terminar com *"RLS da Etapa 1/2/3/4: todas as verificações passaram"*. (Ambos rodam em transação com ROLLBACK.)
4. **Realtime (obrigatório para a Etapa 3)**: em **Project Settings → Realtime → Realtime settings**, **desative _Allow public access_**. Os canais de edição são privados e protegidos por RLS (`realtime.messages`); com o acesso público ligado, alguém com a chave publicável poderia entrar em canais públicos de mesmo nome.
5. **Authentication → URL Configuration**:
   - *Site URL*: a URL do app na Vercel (ex.: `https://anotai.vercel.app`).
   - *Redirect URLs*: adicione `https://SEU-APP.vercel.app/**` e `http://localhost:3000/**`.
6. (Opcional, para começar mais rápido) **Authentication → Providers → Email**: desative *Confirm email* enquanto testa. Em produção, mantenha ativado.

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
  components/     ui/ (design system), layout/, auth/, settings/, library/, editor/,
                  tasks/, calendar/, focus/, dashboard/
  lib/
    supabase/     clientes browser/server e middleware de sessão
    data/         camada de acesso a dados (server)
    validations/  schemas Zod
    collab/       provider Yjs sobre Supabase (+ testes)
    realtime.ts   canais postgres_changes com nome único
    position.ts   ordenação fracionária (arrastar e soltar)
    time.ts       fusos e datas civis (sem dependências)
    tasks/        regras do quadro (mover, filtros) · calendar/ layout e formulário · focus/ cronômetro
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

## Etapa 3 — Colaboração: situação

Pronto:

- **Edição simultânea** (Yjs + Tiptap): cursores e seleção coloridos por pessoa, avatares de quem está no documento, título sincronizado, desfazer/refazer só das próprias alterações. O estado é um **log append-only** em `document_updates`; cada cliente só acrescenta, então uma gravação nunca sobrescreve a de outra pessoa. O Realtime Broadcast dá a baixa latência; o log dá a durabilidade e a recuperação ao reconectar. Falhas de gravação ficam pendentes e são reenviadas; o log é compactado automaticamente.
- **Projeção do conteúdo** (`documents.content` / `content_text`) mantida por quem edita (`sync_document_content`), para busca, IA e prévias. Documentos da Etapa 2 são convertidos para Yjs na primeira abertura (com trava no banco contra duplicação).
- **Comentários em trechos** (e gerais): threads com respostas, menções com `@`, resolver/reabrir, editar/excluir o próprio, realce no texto, tempo real. Links de notificação abrem a thread.
- **Histórico de versões**: automáticas (no máx. 1 a cada 10 min, até 100), manuais com nome, prévia e **restaurar** (antes de restaurar, o estado atual é guardado; nada é perdido).
- **Notificações**: nova anotação, novo material, comentário, resposta, menção e entrada no espaço; contador em tempo real, aviso na tela, central em `/notificacoes`.
- **Atividade**: feed compartilhado em `/atividade` (filtros por pessoa e tipo, paginação por cursor, ao vivo) e no dashboard; edições entram no feed no máximo 1 vez a cada 30 min por pessoa/documento.
- Listas da biblioteca atualizam sozinhas quando outra pessoa cria ou remove itens.

Testes: `supabase/tests/rls_collab.sql` (RLS, RPCs, notificações, canais) e `npm test` (provider com backend simulado: semeadura concorrente, convergência, falha de gravação, queda do Realtime, compactação; e integração Tiptap/Yjs).

Limitações conhecidas:

- Uma atualização/estado Yjs acima de ~1,5 MB (2 milhões de caracteres em base64) é recusada pelo banco; não afeta anotações de texto normais.
- Atualizações maiores que ~150 KB não vão pelo broadcast; os demais as recebem do banco (alguns segundos).
- Restaurar uma versão substitui o texto inteiro; edições feitas por outra pessoa no mesmo instante podem ser sobrescritas (ficam na versão "antes de restaurar").
- Reordenar e renomear itens da biblioteca ainda não propagam ao vivo (criar e excluir sim).
- Notificações não têm preferências por tipo ainda (Etapa de Configurações). A cada nova thread, **todos os outros membros** são avisados.
- Se a anotação for alterada direto no banco ou por uma operação do servidor (ex.: a IA da Etapa 5), é preciso atualizar também o log Yjs (apagar `document_updates` do documento faz a próxima abertura recomeçar de `documents.content`).

## Etapa 4 — Produtividade: situação

**Tarefas (`/tarefas`)**
- Quadro com as colunas *Caixa de entrada, A fazer, Em andamento, Em revisão, Concluído* (criadas por trigger em cada espaço) e visão em lista. Arrastar e soltar por mouse, toque (segurar ~¼ s) e teclado (espaço + setas), com anúncios em português; todo campo também pode ser alterado no diálogo da tarefa (inclusive a coluna).
- Responsável (um por tarefa, sempre membro do espaço), prioridade, prazo, descrição, etiquetas, checklist, comentários, anexos (bucket `materials`) e vínculo com disciplina/aula (o curso é derivado por trigger).
- Filtros: Todas · Minhas · Atrasadas · Concluídas, mais responsável, prioridade, prazo, disciplina, etiqueta e busca. Alterações dos dois lados aparecem ao vivo. Excluir é exclusão lógica (com confirmação).
- Concluir (coluna *Concluído* ou o círculo do cartão) preenche `completed_at` **no banco**; o cliente não consegue forjá-lo.

**Calendário (`/calendario`)**
- Visões mês, semana, dia e lista (próximos / histórico, com cancelados). Tipos: chamada de estudo, sessão individual, revisão, prazo, aula e compromisso.
- Datas guardadas em UTC; cada evento guarda também o fuso em que foi criado, e a recorrência (diária, semanal por dias da semana, mensal) respeita o horário de parede desse fuso — inclusive horário de verão. Exibição no fuso do perfil (padrão `America/Sao_Paulo`).
- Toda a expansão de recorrência vive em **uma única função SQL** (`calendar_occurrences`); telas, conflitos e lembretes usam a mesma.
- Conflito de horário: aviso (não bloqueia) quando um convidado já tem algo no horário.
- Cancelar o evento, cancelar só uma ocorrência (e restaurá-la), reativar, editar a série, observações e exclusão lógica. Participantes recebem notificação de convite, mudança e cancelamento.
- **O campo "Link da chamada" guarda um link externo** (Meet, Zoom…). O AnotAI não cria sala de vídeo e a interface diz isso.
- Dashboard: *Próximas chamadas de estudo* e *Tarefas pendentes* com dados reais.

**Modo concentração (`/foco`)**
- Temporizador ou cronômetro, meta da sessão, aula/disciplina e materiais ao lado (PDF, imagem e vídeo abrem na própria tela), anotações rápidas, pausa, tela cheia e tempo contado por relógio (não por contador), então aba em segundo plano não desvia. Recarregar a página retoma a sessão (o estado fica no `localStorage` do navegador).
- Ao finalizar: resumo, e opção de salvar as anotações rápidas como anotação na aula/disciplina. Sessões com menos de 1 minuto não são registradas. Sessões são **individuais** (RLS por usuário) e a duração gravada nunca excede o tempo decorrido (constraint no banco). A meta diária vem das configurações do perfil.

**Lembretes**
- Eventos (10 min, 30 min, 1 h, 1 dia antes) e prazos de tarefas (vence amanhã / hoje / atrasada) viram notificações **dentro do app**. Enquanto o app está aberto, ele aciona `process_my_reminders()` a cada 2 min. Sem duplicar: o controle fica em `reminder_log`.
- **Para receber lembretes com o app fechado**, agende a função no banco (Database → Extensions → habilite `pg_cron`) e rode uma vez no SQL Editor:
  ```sql
  select cron.schedule('anotai-reminders', '* * * * *', $$select public._process_reminders()$$);
  ```
  Não há push do navegador nem e-mail (nenhum serviço externo é necessário).

**Limitações conhecidas (decisões desta etapa)**
- Recorrência mensal no dia 29–31 **pula** os meses que não têm o dia (como o Google Agenda). Editar uma única ocorrência não existe: edita-se a série, ou cancela-se só aquela data.
- Eventos têm no máximo 24 h se forem recorrentes e não atravessam a meia-noite pelo formulário (início e término no mesmo dia).
- Cada tarefa tem um único responsável. Colunas do Kanban podem ser renomeadas/reordenadas no banco, mas ainda não há tela para isso, nem para apagar etiquetas.
- Pedir à IA para organizar tarefas e eventos é a Etapa 5; as operações estruturadas já existem (`save_calendar_event`, inserts/updates sob RLS) para ela reutilizar com prévia e desfazer.
- A sessão de foco em andamento fica só no navegador; se o armazenamento do navegador for limpo antes de finalizar, ela se perde.
- Convites para o calendário não têm "aceitar/recusar".

## Próximas etapas

5 IA (Gemini free tier) · 6 Ofensiva · 7 Refinamento.

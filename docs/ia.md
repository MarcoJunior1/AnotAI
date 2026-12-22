# Etapa 5 — Inteligência artificial

## O que precisa ser configurado

| O quê | Onde | Observação |
|---|---|---|
| `GEMINI_API_KEY` | Vercel e `.env.local` | Gratuita no Google AI Studio. Só servidor. Sem ela as telas de IA mostram um aviso claro e nada quebra. |
| Migration `20261219000600_ai.sql` | SQL Editor do Supabase | Habilita a extensão `vector` (pgvector) no schema `extensions`. |
| `supabase/tests/rls_ai.sql` | SQL Editor | Deve terminar com "RLS da Etapa 5: todas as verificações passaram". |

Não é preciso `SUPABASE_SECRET_KEY`: nenhuma rota de IA usa a chave de serviço.

## Arquitetura

```
navegador ──► /api/ai/* (Next.js, sessão do usuário) ──► Supabase (RLS + funções) / Gemini (REST)
```

- **Cliente Gemini** (`src/lib/ai/gemini.ts`): REST puro, chave só no cabeçalho, retry em 503 e 429 curtos, erro tipado e mensagens amigáveis, streaming SSE.
- **Indexação** (`indexer.ts`): extrai texto (`extract.ts`), divide em trechos de ~1000 caracteres com sobreposição e título da seção (`chunking.ts`), gera embeddings (768 dimensões, normalizados) e grava em `ai_embeddings` via funções SQL. Cada chamada processa **um lote** e o navegador repete até concluir: respeita o limite de 60 s da Vercel e os limites por minuto do plano gratuito, e **retoma** de onde parou.
- **Impressão digital** por fonte (versão da anotação, arquivo, link ou transcrição): mudou, reindexa; igual, não gasta cota.
- **Recuperação** (`retrieval.ts`): vetor + palavra-chave (português) fundidos por RRF, com corte de relevância.
- **Isolamento por disciplina** (`ai_scope_sources`): calculado no banco, a cada consulta, com a sessão da pessoa. Mover uma aula de disciplina muda imediatamente o que cada tutor enxerga. Mesmo se o navegador pedir outra disciplina, a RLS e o escopo decidem.

## Segurança e confiança

- **Sem fonte, sem resposta inventada**: no modo Biblioteca, se nada relevante é encontrado, o modelo nem é chamado; a resposta é "não encontrei no material disponível".
- **Citações verificadas**: o modelo cita `[n]` de fontes numeradas; marcadores inexistentes são removidos no servidor e só as fontes realmente citadas são mostradas. Perguntas de questionário/flashcards com fonte inexistente são descartadas; o banco recusa fontes fora do escopo.
- **Prompt injection**: textos de materiais entram como dado, em blocos delimitados, com tags neutralizadas, e o prompt manda ignorar ordens vindas deles. No organizador, o modelo só consegue pedir operações de uma lista fechada, validadas por Zod (tipos, ids do espaço, membros, datas) e de novo pelo banco.
- **Links externos** (SSRF): só http/https nas portas 80/443, sem credenciais, IPs privados/loopback/metadados bloqueados **na conexão** (vale também contra DNS rebinding e redirecionamentos), limite de 2 MB e 10 s.
- **Documentos "não lidos"**: o painel Fontes mostra o status de cada item, e o chat avisa que fontes pendentes ainda não foram lidas.
- **Individual × compartilhado**: conversas, tentativas, perfil de aprendizagem e revisões de flashcards são visíveis só para a própria pessoa (RLS). Questionários, flashcards e o histórico de organizações são do espaço.

## Organizador

1. `POST /api/ai/organize` monta um retrato limitado do espaço (ids reais), pede o plano em JSON, valida (com uma nova tentativa guiada pelos erros) e **guarda como proposta** (`ai_actions`, status `proposed`). Nada é alterado.
2. A prévia mostra o que será criado, renomeado, movido, reordenado, as tarefas e os eventos.
3. Confirmar chama `apply_ai_action`: tudo numa transação (ou nada), com histórico passo a passo e aviso aos outros membros.
4. `undo_ai_action` reverte: criações viram exclusão lógica; renomear/mover/reordenar/tarefas voltam ao que eram. O que alguém alterou **depois** da IA é preservado e listado como "mantido".

Não existe operação de exclusão. Só quem fez a proposta pode aplicá-la; qualquer membro pode desfazer.

## Limites de custo

Por pessoa e por dia (fuso de Brasília), na tabela `ai_limits` (edite no SQL Editor): chat 80, pesquisa externa 20, questionários 10, flashcards 10, organizador 20, diagnóstico 10, trechos indexados 1500. O limite é cobrado antes da chamada. São um freio contra erros e abusos acidentais entre pessoas de confiança, não uma barreira contra um membro malicioso.

## Testes

- `npx vitest run`: unidade (chunking, citações, SSRF, plano, validação das gerações, cliente Gemini com streaming, extração real de PDF e Word, orquestração do indexador).
- `supabase/tests/rls_ai.sql`: isolamento por disciplina (inclusive ao mover aulas e excluir documentos), privacidade individual, limites, indexação retomável, propor → aplicar → desfazer, atomicidade e permissões.

## O que ainda depende de você

- Definir `GEMINI_API_KEY`. Os modelos padrão podem ser trocados por `GEMINI_MODEL`/`GEMINI_EMBEDDING_MODEL` se o Google aposentar algum.
- A qualidade das respostas e a cota gratuita dependem do provedor e **não foram exercitadas contra a API real** durante o desenvolvimento (o cliente foi testado com respostas simuladas no formato documentado). Faça um teste de ponta a ponta com sua chave antes de depender dele.

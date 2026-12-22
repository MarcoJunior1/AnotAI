-- AnotAI · Etapa 5 · Inteligência artificial
-- Índice vetorial (RAG), tutor por disciplina, questionários, flashcards, diagnóstico e organizador.
--
-- Decisões:
--  * Isolamento por disciplina é resolvido NO BANCO, a cada consulta (ai_scope_sources), a partir da
--    estrutura viva da biblioteca. Nada vindo do navegador decide o que a IA pode ler, e mover uma
--    aula de disciplina muda imediatamente o que o tutor enxerga (sem vetores "carimbados" com a
--    disciplina antiga).
--  * A busca vetorial é exata (sem índice ANN): o filtro por disciplina deixa poucos milhares de
--    trechos por consulta, e uma varredura exata é rápida e não perde resultados. Se um espaço passar
--    de ~50 mil trechos, adicionar um índice HNSW e `hnsw.iterative_scan`.
--  * Escritas de IA passam por funções SECURITY DEFINER com verificação explícita de membro e de
--    espaço; as tabelas de IA não recebem INSERT/UPDATE/DELETE diretos (exceto conversas e mensagens
--    do próprio usuário). Nenhuma função de IA exclui definitivamente: "desfazer criação" é exclusão
--    lógica, como no restante do produto.
--  * O organizador só executa operações de uma lista fechada (criar, renomear, mover, reordenar,
--    tarefas, eventos), dentro de UMA transação; qualquer erro desfaz tudo.
--  * Dados de aprendizagem (conversas, tentativas, perfil, revisões) são estritamente individuais.
--    Questionários e flashcards gerados são conteúdo compartilhado do espaço.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Controle de uso (custos)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_limits (
  kind text primary key,
  daily_limit integer not null check (daily_limit >= 0)
);
insert into public.ai_limits (kind, daily_limit) values
  ('chat', 80), ('external_search', 20), ('quiz', 10), ('flashcards', 10),
  ('organize', 20), ('diagnostic', 10), ('embed_chunks', 1500)
on conflict (kind) do nothing;

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null references public.ai_limits (kind),
  used integer not null default 0 check (used >= 0),
  primary key (user_id, day, kind)
);

create or replace function public.ai_consume(p_workspace uuid, p_kind text, p_units integer default 1)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  lim integer;
  now_used integer;
  d date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if uid is null or not public.is_workspace_member(p_workspace) then raise exception 'Sem permissão neste espaço'; end if;
  if p_units is null or p_units < 1 then raise exception 'Quantidade inválida'; end if;
  select daily_limit into lim from public.ai_limits where kind = p_kind;
  if lim is null then raise exception 'Tipo de uso desconhecido'; end if;
  if p_units > lim then raise exception 'ai_limit_exceeded' using hint = 'Pedido maior que o limite diário.'; end if;

  insert into public.ai_usage (user_id, day, kind, used) values (uid, d, p_kind, p_units)
  on conflict (user_id, day, kind) do update set used = public.ai_usage.used + excluded.used
    where public.ai_usage.used + excluded.used <= lim
  returning used into now_used;

  if now_used is null then
    raise exception 'ai_limit_exceeded' using hint = 'Limite diário de uso de IA atingido.';
  end if;
  return lim - now_used;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Índice de fontes e vetores
-- ---------------------------------------------------------------------------
create table if not exists public.ai_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  source_type text not null check (source_type in ('document', 'material')),
  source_id uuid not null,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed', 'unsupported')),
  content_hash text,          -- impressão digital do conteúdo que está sendo / foi indexado
  chunk_count integer not null default 0 check (chunk_count >= 0),
  error text check (char_length(error) <= 500),
  indexed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_type, source_id),
  unique (id, workspace_id)
);
create index if not exists ai_sources_ws_idx on public.ai_sources (workspace_id);

create table if not exists public.ai_embeddings (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  ai_source_id uuid not null,
  source_type text not null check (source_type in ('document', 'material')),
  source_id uuid not null,
  chunk_index integer not null check (chunk_index >= 0),
  page integer check (page >= 1),
  heading text check (char_length(heading) <= 200),
  content text not null check (char_length(content) between 1 and 8000),
  embedding extensions.vector(768) not null,
  fts tsvector generated always as (to_tsvector('portuguese'::regconfig, content)) stored,
  created_at timestamptz not null default now(),
  unique (ai_source_id, chunk_index),
  foreign key (ai_source_id, workspace_id) references public.ai_sources (id, workspace_id) on delete cascade
);
create index if not exists ai_embeddings_source_idx on public.ai_embeddings (workspace_id, source_type, source_id);
create index if not exists ai_embeddings_fts_idx on public.ai_embeddings using gin (fts);

-- ---------------------------------------------------------------------------
-- 2b. Transcrições coladas pela pessoa (vídeos do YouTube etc.)
-- A IA só estuda a transcrição que alguém forneceu; não há raspagem de legendas nem contorno de restrições.
-- ---------------------------------------------------------------------------
create table if not exists public.material_transcripts (
  material_id uuid primary key references public.materials (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 400000),
  created_by uuid references auth.users (id) default auth.uid(),
  updated_by uuid references auth.users (id) default auth.uid(),
  updated_at timestamptz not null default now()
);

create or replace function public.material_transcripts_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.materials m where m.id = new.material_id and m.workspace_id = new.workspace_id) then
    raise exception 'O material não pertence a este espaço';
  end if;
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.created_by := old.created_by; new.workspace_id := old.workspace_id; end if;
  return new;
end $$;
create trigger material_transcripts_guard before insert or update on public.material_transcripts
  for each row execute function public.material_transcripts_guard();

-- Remover um documento/material de vez limpa o índice (a exclusão lógica é tratada na consulta)
create or replace function public.ai_drop_source()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.ai_sources where source_type = tg_argv[0] and source_id = old.id;
  return old;
end $$;
drop trigger if exists documents_ai_drop on public.documents;
create trigger documents_ai_drop after delete on public.documents
  for each row execute function public.ai_drop_source('document');
drop trigger if exists materials_ai_drop on public.materials;
create trigger materials_ai_drop after delete on public.materials
  for each row execute function public.ai_drop_source('material');

-- Início (ou retomada) da indexação de uma fonte. Devolve o que o servidor precisa saber.
--   r_action = 'up_to_date' : nada a fazer
--   r_action = 'resume'     : continuar a partir de r_chunks (trechos já gravados)
--   r_action = 'start'      : começou do zero (vetores antigos removidos)
create or replace function public.ai_begin_index(p_type text, p_id uuid, p_hash text, p_force boolean default false)
returns table (r_source uuid, r_action text, r_chunks integer)
language plpgsql security definer set search_path = '' as $$
declare ws uuid; s public.ai_sources;
begin
  if p_type = 'document' then
    select workspace_id into ws from public.documents where id = p_id and deleted_at is null;
  elsif p_type = 'material' then
    select workspace_id into ws from public.materials where id = p_id and deleted_at is null;
  else
    raise exception 'Tipo de fonte inválido';
  end if;
  if ws is null or not public.is_workspace_member(ws) then raise exception 'Sem permissão nesta fonte'; end if;
  if p_hash is null or char_length(p_hash) < 16 then raise exception 'Impressão digital inválida'; end if;

  select * into s from public.ai_sources where source_type = p_type and source_id = p_id for update;
  if found and not p_force and s.content_hash = p_hash then
    if s.status = 'ready' then return query select s.id, 'up_to_date'::text, s.chunk_count; return; end if;
    if s.status = 'processing' then return query select s.id, 'resume'::text, s.chunk_count; return; end if;
    if s.status in ('failed', 'unsupported') then return query select s.id, 'up_to_date'::text, s.chunk_count; return; end if;
  end if;

  if found then
    delete from public.ai_embeddings where ai_source_id = s.id;
    update public.ai_sources
       set status = 'processing', content_hash = p_hash, chunk_count = 0, error = null, updated_at = now()
     where id = s.id;
    return query select s.id, 'start'::text, 0;
  else
    insert into public.ai_sources (workspace_id, source_type, source_id, status, content_hash)
    values (ws, p_type, p_id, 'processing', p_hash) returning * into s;
    return query select s.id, 'start'::text, 0;
  end if;
end $$;

-- Grava um lote de trechos. p_start precisa ser igual ao progresso atual (protege contra lote repetido).
create or replace function public.ai_save_chunks(p_ai_source uuid, p_start integer, p_chunks jsonb, p_final boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.ai_sources; n integer;
begin
  select * into s from public.ai_sources where id = p_ai_source for update;
  if not found or not public.is_workspace_member(s.workspace_id) then raise exception 'Sem permissão nesta fonte'; end if;
  if s.status <> 'processing' then raise exception 'A fonte não está em indexação'; end if;
  if s.chunk_count <> p_start then raise exception 'Lote fora de ordem'; end if;
  if jsonb_typeof(p_chunks) <> 'array' then raise exception 'Trechos inválidos'; end if;
  n := jsonb_array_length(p_chunks);
  if n > 200 or s.chunk_count + n > 2000 then raise exception 'Fonte grande demais para indexar'; end if;

  insert into public.ai_embeddings (workspace_id, ai_source_id, source_type, source_id, chunk_index, page, heading, content, embedding)
  select s.workspace_id, s.id, s.source_type, s.source_id, p_start + (t.ord - 1)::integer,
         t.page, left(t.heading, 200), t.content, t.embedding::extensions.vector
  from rows from (jsonb_to_recordset(p_chunks) as (page integer, heading text, content text, embedding text))
       with ordinality as t(page, heading, content, embedding, ord);

  update public.ai_sources
     set chunk_count = chunk_count + n,
         status = case when p_final then 'ready' else 'processing' end,
         indexed_at = case when p_final then now() else indexed_at end,
         error = null, updated_at = now()
   where id = s.id;
end $$;

create or replace function public.ai_mark_source(p_ai_source uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.ai_sources;
begin
  if p_status not in ('failed', 'unsupported') then raise exception 'Status inválido'; end if;
  select * into s from public.ai_sources where id = p_ai_source for update;
  if not found or not public.is_workspace_member(s.workspace_id) then raise exception 'Sem permissão nesta fonte'; end if;
  delete from public.ai_embeddings where ai_source_id = s.id;
  update public.ai_sources
     set status = p_status, error = left(p_error, 500), chunk_count = 0, updated_at = now()
   where id = s.id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Escopo e recuperação (RLS vale: security invoker)
-- ---------------------------------------------------------------------------
-- Fontes lidas pela IA: anotações e materiais da disciplina (diretos ou das aulas de suas unidades).
-- Com p_unit, somente as aulas daquela unidade.
create or replace function public.ai_scope_sources(p_workspace uuid, p_discipline uuid, p_unit uuid default null)
returns table (source_type text, source_id uuid)
language sql stable security invoker set search_path = '' as $$
  with live as (
    select 1 from public.disciplines di
    where di.id = p_discipline and di.workspace_id = p_workspace and di.deleted_at is null
  ), lessons_in as (
    select l.id from public.lessons l join public.units u on u.id = l.unit_id
    where l.workspace_id = p_workspace and u.discipline_id = p_discipline
      and l.deleted_at is null and u.deleted_at is null and (p_unit is null or u.id = p_unit)
  )
  select 'document'::text, d.id from public.documents d
  where exists (select 1 from live) and d.workspace_id = p_workspace and d.deleted_at is null
    and ((p_unit is null and d.discipline_id = p_discipline) or d.lesson_id in (select id from lessons_in))
  union all
  select 'material'::text, m.id from public.materials m
  where exists (select 1 from live) and m.workspace_id = p_workspace and m.deleted_at is null
    and ((p_unit is null and m.discipline_id = p_discipline) or m.lesson_id in (select id from lessons_in));
$$;

create or replace function public.ai_match_chunks(
  p_workspace uuid, p_discipline uuid, p_embedding extensions.vector, p_limit integer default 8, p_unit uuid default null
) returns table (
  embedding_id bigint, source_type text, source_id uuid, source_title text, chunk_index integer,
  page integer, heading text, content text, similarity double precision, material_kind text, mime_type text
) language sql stable security invoker set search_path = '' as $$
  select e.id, e.source_type, e.source_id, coalesce(d.title, m.title), e.chunk_index, e.page, e.heading, e.content,
         1 - (e.embedding operator(extensions.<=>) p_embedding) as similarity, m.kind::text, m.mime_type
  from public.ai_embeddings e
  join public.ai_scope_sources(p_workspace, p_discipline, p_unit) s
    on s.source_type = e.source_type and s.source_id = e.source_id
  left join public.documents d on e.source_type = 'document' and d.id = e.source_id
  left join public.materials m on e.source_type = 'material' and m.id = e.source_id
  where e.workspace_id = p_workspace
  order by e.embedding operator(extensions.<=>) p_embedding
  limit least(greatest(coalesce(p_limit, 8), 1), 50);
$$;

create or replace function public.ai_keyword_chunks(
  p_workspace uuid, p_discipline uuid, p_query text, p_limit integer default 8, p_unit uuid default null
) returns table (
  embedding_id bigint, source_type text, source_id uuid, source_title text, chunk_index integer,
  page integer, heading text, content text, rank double precision, material_kind text, mime_type text
) language sql stable security invoker set search_path = '' as $$
  select e.id, e.source_type, e.source_id, coalesce(d.title, m.title), e.chunk_index, e.page, e.heading, e.content,
         ts_rank_cd(e.fts, q.tsq)::double precision as rank, m.kind::text, m.mime_type
  from public.ai_embeddings e
  cross join (select websearch_to_tsquery('portuguese'::regconfig, coalesce(p_query, '')) as tsq) q
  join public.ai_scope_sources(p_workspace, p_discipline, p_unit) s
    on s.source_type = e.source_type and s.source_id = e.source_id
  left join public.documents d on e.source_type = 'document' and d.id = e.source_id
  left join public.materials m on e.source_type = 'material' and m.id = e.source_id
  where e.workspace_id = p_workspace and e.fts @@ q.tsq
  order by rank desc
  limit least(greatest(coalesce(p_limit, 8), 1), 50);
$$;

-- Trechos "de amostra" para gerar questionários/flashcards sem tema: espalhados pelo material
create or replace function public.ai_sample_chunks(
  p_workspace uuid, p_discipline uuid, p_unit uuid default null, p_limit integer default 24
) returns table (
  embedding_id bigint, source_type text, source_id uuid, source_title text, chunk_index integer,
  page integer, heading text, content text, material_kind text, mime_type text
) language sql stable security invoker set search_path = '' as $$
  select x.id, x.source_type, x.source_id, x.title, x.chunk_index, x.page, x.heading, x.content, x.kind, x.mime_type
  from (
    select e.id, e.source_type, e.source_id, coalesce(d.title, m.title) as title, e.chunk_index, e.page, e.heading,
           e.content, m.kind::text as kind, m.mime_type,
           row_number() over (order by e.source_id, e.chunk_index) as rn,
           count(*) over () as total
    from public.ai_embeddings e
    join public.ai_scope_sources(p_workspace, p_discipline, p_unit) s
      on s.source_type = e.source_type and s.source_id = e.source_id
    left join public.documents d on e.source_type = 'document' and d.id = e.source_id
    left join public.materials m on e.source_type = 'material' and m.id = e.source_id
    where e.workspace_id = p_workspace
  ) x
  -- amostragem uniforme: com mais trechos que o limite, pega 1 a cada N
  where x.total <= least(greatest(coalesce(p_limit, 24), 1), 60)
     or (x.rn - 1) % ceil(x.total::numeric / least(greatest(coalesce(p_limit, 24), 1), 60))::integer = 0
  order by x.source_id, x.chunk_index
  limit least(greatest(coalesce(p_limit, 24), 1), 60);
$$;

-- ---------------------------------------------------------------------------
-- 4. Conversas do tutor (individuais)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  discipline_id uuid,
  title text not null default 'Nova conversa' check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade
);
create index if not exists ai_conversations_user_idx on public.ai_conversations (user_id, discipline_id, updated_at desc) where deleted_at is null;

create table if not exists public.ai_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 60000),
  mode text not null default 'library' check (mode in ('library', 'external')),
  sources jsonb not null default '[]'::jsonb,           -- fontes da biblioteca citadas
  external_sources jsonb not null default '[]'::jsonb,  -- fontes externas (modo pesquisa externa)
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, workspace_id) references public.ai_conversations (id, workspace_id) on delete cascade
);
create index if not exists ai_messages_conv_idx on public.ai_messages (conversation_id, id);

-- ---------------------------------------------------------------------------
-- 5. Questionários, flashcards e perfil de aprendizagem
-- ---------------------------------------------------------------------------
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  discipline_id uuid not null,
  unit_id uuid,
  title text not null check (char_length(title) between 1 and 160),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  model text,
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade,
  foreign key (unit_id, workspace_id) references public.units (id, workspace_id) on delete set null (unit_id)
);
create index if not exists quizzes_discipline_idx on public.quizzes (discipline_id, created_at desc) where deleted_at is null;

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null,
  workspace_id uuid not null,
  position integer not null,
  prompt text not null check (char_length(prompt) between 5 and 800),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text not null check (char_length(explanation) <= 1500),
  concept text check (char_length(concept) <= 80),
  source_type text check (source_type in ('document', 'material')),
  source_id uuid,
  source_page integer,
  source_excerpt text check (char_length(source_excerpt) <= 600),
  unique (quiz_id, position),
  foreign key (quiz_id, workspace_id) references public.quizzes (id, workspace_id) on delete cascade
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  answers jsonb not null,
  score integer not null check (score >= 0),
  total integer not null check (total >= 1),
  details jsonb not null,
  report jsonb,
  created_at timestamptz not null default now(),
  foreign key (quiz_id, workspace_id) references public.quizzes (id, workspace_id) on delete cascade
);
create index if not exists quiz_attempts_user_idx on public.quiz_attempts (user_id, created_at desc);

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  discipline_id uuid not null,
  unit_id uuid,
  front text not null check (char_length(front) between 2 and 500),
  back text not null check (char_length(back) between 1 and 1500),
  concept text check (char_length(concept) <= 80),
  source_type text check (source_type in ('document', 'material')),
  source_id uuid,
  source_page integer,
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade,
  foreign key (unit_id, workspace_id) references public.units (id, workspace_id) on delete set null (unit_id)
);
create index if not exists flashcards_discipline_idx on public.flashcards (discipline_id) where deleted_at is null;

-- Estado de repetição espaçada por pessoa e cartão
create table if not exists public.flashcard_reviews (
  card_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null,
  ease real not null default 2.5 check (ease between 1.3 and 3.5),
  interval_days integer not null default 0 check (interval_days >= 0),
  reps integer not null default 0,
  lapses integer not null default 0,
  last_rating smallint check (last_rating between 1 and 4),
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  primary key (card_id, user_id),
  foreign key (card_id, workspace_id) references public.flashcards (id, workspace_id) on delete cascade
);
create index if not exists flashcard_reviews_due_idx on public.flashcard_reviews (user_id, due_at);

-- Estimativas individuais por disciplina: acertos e erros por conceito (não são notas definitivas)
create table if not exists public.learning_profiles (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  discipline_id uuid not null,
  concepts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, discipline_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade
);

create or replace function public._ai_bump_concept(p_ws uuid, p_user uuid, p_discipline uuid, p_concept text, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare key text := left(coalesce(nullif(btrim(p_concept), ''), 'Geral'), 80); cur jsonb; all_c jsonb;
begin
  insert into public.learning_profiles (workspace_id, user_id, discipline_id) values (p_ws, p_user, p_discipline)
  on conflict (user_id, discipline_id) do nothing;
  select concepts into all_c from public.learning_profiles where user_id = p_user and discipline_id = p_discipline for update;
  cur := coalesce(all_c -> key, jsonb_build_object('correct', 0, 'wrong', 0));
  cur := jsonb_build_object(
    'correct', (cur ->> 'correct')::integer + case when p_ok then 1 else 0 end,
    'wrong', (cur ->> 'wrong')::integer + case when p_ok then 0 else 1 end,
    'last_at', now());
  update public.learning_profiles set concepts = all_c || jsonb_build_object(key, cur), updated_at = now()
   where user_id = p_user and discipline_id = p_discipline;
end $$;
revoke all on function public._ai_bump_concept(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Salvar questionário/flashcards gerados (fontes validadas contra o escopo)
-- ---------------------------------------------------------------------------
create or replace function public._ai_source_in_scope(p_ws uuid, p_discipline uuid, p_unit uuid, p_type text, p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_type is null or p_id is null or exists (
    select 1 from public.ai_scope_sources(p_ws, p_discipline, p_unit) s where s.source_type = p_type and s.source_id = p_id
  );
$$;
revoke all on function public._ai_source_in_scope(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.ai_save_quiz(
  p_workspace uuid, p_discipline uuid, p_unit uuid, p_title text, p_difficulty text, p_model text, p_questions jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare qid uuid; q jsonb; i integer := 0; n integer;
begin
  if (select auth.uid()) is null or not public.is_workspace_member(p_workspace) then raise exception 'Sem permissão neste espaço'; end if;
  if not exists (select 1 from public.disciplines where id = p_discipline and workspace_id = p_workspace and deleted_at is null) then
    raise exception 'Disciplina não encontrada';
  end if;
  if p_unit is not null and not exists (
    select 1 from public.units where id = p_unit and discipline_id = p_discipline and workspace_id = p_workspace and deleted_at is null
  ) then raise exception 'Unidade não encontrada nesta disciplina'; end if;
  if jsonb_typeof(p_questions) <> 'array' then raise exception 'Perguntas inválidas'; end if;
  n := jsonb_array_length(p_questions);
  if n < 1 or n > 30 then raise exception 'Quantidade de perguntas inválida'; end if;

  insert into public.quizzes (workspace_id, discipline_id, unit_id, title, difficulty, model)
  values (p_workspace, p_discipline, p_unit, left(p_title, 160), p_difficulty, left(p_model, 80)) returning id into qid;

  for q in select value from jsonb_array_elements(p_questions) loop
    i := i + 1;
    if not public._ai_source_in_scope(p_workspace, p_discipline, p_unit, q ->> 'source_type', nullif(q ->> 'source_id', '')::uuid) then
      raise exception 'Fonte fora do escopo da disciplina';
    end if;
    insert into public.quiz_questions (
      quiz_id, workspace_id, position, prompt, options, correct_index, explanation, concept,
      source_type, source_id, source_page, source_excerpt
    ) values (
      qid, p_workspace, i, q ->> 'prompt', q -> 'options', (q ->> 'correct_index')::smallint, coalesce(q ->> 'explanation', ''),
      nullif(left(q ->> 'concept', 80), ''), nullif(q ->> 'source_type', ''), nullif(q ->> 'source_id', '')::uuid,
      nullif(q ->> 'source_page', '')::integer, nullif(left(q ->> 'source_excerpt', 600), '')
    );
  end loop;
  return qid;
end $$;

create or replace function public.ai_save_flashcards(p_workspace uuid, p_discipline uuid, p_unit uuid, p_cards jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare c jsonb; added integer := 0; fid uuid;
begin
  if (select auth.uid()) is null or not public.is_workspace_member(p_workspace) then raise exception 'Sem permissão neste espaço'; end if;
  if not exists (select 1 from public.disciplines where id = p_discipline and workspace_id = p_workspace and deleted_at is null) then
    raise exception 'Disciplina não encontrada';
  end if;
  if p_unit is not null and not exists (
    select 1 from public.units where id = p_unit and discipline_id = p_discipline and workspace_id = p_workspace and deleted_at is null
  ) then raise exception 'Unidade não encontrada nesta disciplina'; end if;
  if jsonb_typeof(p_cards) <> 'array' or jsonb_array_length(p_cards) not between 1 and 40 then raise exception 'Cartões inválidos'; end if;

  for c in select value from jsonb_array_elements(p_cards) loop
    if not public._ai_source_in_scope(p_workspace, p_discipline, p_unit, c ->> 'source_type', nullif(c ->> 'source_id', '')::uuid) then
      raise exception 'Fonte fora do escopo da disciplina';
    end if;
    -- não repete cartões que já existem na disciplina
    if exists (
      select 1 from public.flashcards f
      where f.workspace_id = p_workspace and f.discipline_id = p_discipline and f.deleted_at is null
        and lower(btrim(f.front)) = lower(btrim(c ->> 'front'))
    ) then continue; end if;
    insert into public.flashcards (workspace_id, discipline_id, unit_id, front, back, concept, source_type, source_id, source_page)
    values (p_workspace, p_discipline, p_unit, btrim(c ->> 'front'), btrim(c ->> 'back'), nullif(left(c ->> 'concept', 80), ''),
            nullif(c ->> 'source_type', ''), nullif(c ->> 'source_id', '')::uuid, nullif(c ->> 'source_page', '')::integer)
    returning id into fid;
    added := added + 1;
  end loop;
  return added;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Tentativas de questionário e revisão de flashcards
-- ---------------------------------------------------------------------------
-- p_answers: { "<question_id>": <índice escolhido 0..3> }. A nota é calculada aqui, nunca no navegador.
create or replace function public.submit_quiz_attempt(p_quiz uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  z public.quizzes;
  r record;
  chosen integer; ok boolean; sc integer := 0; tot integer := 0;
  det jsonb := '[]'::jsonb; aid uuid;
begin
  select * into z from public.quizzes where id = p_quiz and deleted_at is null;
  if not found or uid is null or not public.is_workspace_member(z.workspace_id) then raise exception 'Questionário não encontrado'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'Respostas inválidas'; end if;

  for r in select * from public.quiz_questions where quiz_id = p_quiz order by position loop
    tot := tot + 1;
    chosen := case when p_answers ? r.id::text and jsonb_typeof(p_answers -> r.id::text) = 'number'
                   then (p_answers ->> r.id::text)::integer else null end;
    ok := chosen is not null and chosen = r.correct_index;
    if ok then sc := sc + 1; end if;
    det := det || jsonb_build_array(jsonb_build_object(
      'question_id', r.id, 'selected', chosen, 'correct_index', r.correct_index, 'correct', ok,
      'concept', coalesce(r.concept, 'Geral'), 'explanation', r.explanation,
      'source_type', r.source_type, 'source_id', r.source_id, 'source_page', r.source_page));
    perform public._ai_bump_concept(z.workspace_id, uid, z.discipline_id, r.concept, ok);
  end loop;
  if tot = 0 then raise exception 'Questionário sem perguntas'; end if;

  insert into public.quiz_attempts (quiz_id, workspace_id, user_id, answers, score, total, details)
  values (p_quiz, z.workspace_id, uid, p_answers, sc, tot, det) returning id into aid;
  return jsonb_build_object('attempt_id', aid, 'score', sc, 'total', tot, 'details', det);
end $$;

create or replace function public.ai_save_report(p_attempt uuid, p_report jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.quiz_attempts set report = p_report
   where id = p_attempt and user_id = (select auth.uid()) and public.is_workspace_member(workspace_id);
  if not found then raise exception 'Tentativa não encontrada'; end if;
end $$;

-- Repetição espaçada (variante simplificada do SM-2). rating: 1 errei · 2 difícil · 3 bom · 4 fácil
create or replace function public.review_flashcard(p_card uuid, p_rating smallint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  f public.flashcards;
  s public.flashcard_reviews;
  new_ease real; new_interval integer; new_reps integer; new_lapses integer; due timestamptz;
begin
  if p_rating is null or p_rating not between 1 and 4 then raise exception 'Avaliação inválida'; end if;
  select * into f from public.flashcards where id = p_card and deleted_at is null;
  if not found or uid is null or not public.is_workspace_member(f.workspace_id) then raise exception 'Cartão não encontrado'; end if;

  select * into s from public.flashcard_reviews where card_id = p_card and user_id = uid;
  if not found then
    s.ease := 2.5; s.interval_days := 0; s.reps := 0; s.lapses := 0;
  end if;

  new_ease := s.ease; new_interval := s.interval_days; new_reps := s.reps; new_lapses := s.lapses;
  if p_rating = 1 then
    new_lapses := s.lapses + 1; new_reps := 0; new_interval := 0; new_ease := greatest(1.3, s.ease - 0.2);
  elsif p_rating = 2 then
    new_interval := greatest(1, round(greatest(s.interval_days, 1) * 1.2)::integer); new_reps := s.reps + 1;
    new_ease := greatest(1.3, s.ease - 0.15);
  elsif p_rating = 3 then
    new_interval := case when s.reps = 0 then 1 when s.reps = 1 then 3 else round(s.interval_days * s.ease)::integer end;
    new_reps := s.reps + 1;
  else
    new_interval := case when s.reps = 0 then 3 when s.reps = 1 then 6 else round(s.interval_days * s.ease * 1.3)::integer end;
    new_reps := s.reps + 1; new_ease := least(3.5, s.ease + 0.15);
  end if;
  new_interval := least(new_interval, 365);
  due := case when new_interval = 0 then now() + interval '10 minutes' else now() + make_interval(days => new_interval) end;

  insert into public.flashcard_reviews (card_id, user_id, workspace_id, ease, interval_days, reps, lapses, last_rating, due_at, last_reviewed_at)
  values (p_card, uid, f.workspace_id, new_ease, new_interval, new_reps, new_lapses, p_rating, due, now())
  on conflict (card_id, user_id) do update set
    ease = excluded.ease, interval_days = excluded.interval_days, reps = excluded.reps, lapses = excluded.lapses,
    last_rating = excluded.last_rating, due_at = excluded.due_at, last_reviewed_at = excluded.last_reviewed_at;

  perform public._ai_bump_concept(f.workspace_id, uid, f.discipline_id, f.concept, p_rating >= 3);
  return jsonb_build_object('interval_days', new_interval, 'due_at', due, 'ease', new_ease);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Organizador: propostas, execução e histórico
-- ---------------------------------------------------------------------------
create table if not exists public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  prompt text not null check (char_length(prompt) between 1 and 4000),
  scope jsonb not null default '{}'::jsonb,
  summary text not null default '' check (char_length(summary) <= 1000),
  plan jsonb not null,
  status text not null default 'proposed'
    check (status in ('proposed', 'applied', 'rejected', 'failed', 'undone', 'partially_undone')),
  model text,
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  undone_at timestamptz,
  unique (id, workspace_id),
  check (jsonb_typeof(plan -> 'operations') = 'array' and jsonb_array_length(plan -> 'operations') between 1 and 60)
);
create index if not exists ai_actions_ws_idx on public.ai_actions (workspace_id, created_at desc);

create table if not exists public.ai_action_history (
  id bigint generated always as identity primary key,
  action_id uuid not null,
  workspace_id uuid not null,
  step integer not null,
  op text not null check (op in ('create', 'rename', 'move', 'reorder', 'update')),
  entity_type text not null check (entity_type in ('course', 'discipline', 'unit', 'lesson', 'document', 'task', 'event')),
  entity_id uuid,
  before jsonb,
  after jsonb,
  undone boolean not null default false,
  skipped_reason text,
  created_at timestamptz not null default now(),
  foreign key (action_id, workspace_id) references public.ai_actions (id, workspace_id) on delete cascade
);
create index if not exists ai_action_history_action_idx on public.ai_action_history (action_id, step);

create or replace function public._ai_table(p_entity text)
returns text language sql immutable set search_path = '' as $$
  select case p_entity
    when 'course' then 'courses' when 'discipline' then 'disciplines' when 'unit' then 'units'
    when 'lesson' then 'lessons' when 'document' then 'documents' when 'task' then 'tasks'
    when 'event' then 'calendar_events' end;
$$;

create or replace function public._ai_ref(p_refs jsonb, p_val text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  if p_val is null or p_val = '' then return null; end if;
  if left(p_val, 1) = '$' then
    if p_refs ? p_val then return (p_refs ->> p_val)::uuid; end if;
    raise exception 'Referência desconhecida no plano: %', p_val;
  end if;
  return p_val::uuid;
end $$;

-- Garante que o item existe, está ativo e pertence ao espaço
create or replace function public._ai_assert_live(p_entity text, p_id uuid, p_ws uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare found_one integer;
begin
  execute format('select 1 from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', public._ai_table(p_entity))
    into found_one using p_id, p_ws;
  if found_one is null then raise exception 'Item não encontrado ou removido (%)', p_entity; end if;
end $$;

create or replace function public._ai_hist(
  p_action uuid, p_ws uuid, p_step integer, p_op text, p_entity text, p_id uuid, p_before jsonb, p_after jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.ai_action_history (action_id, workspace_id, step, op, entity_type, entity_id, before, after)
  values (p_action, p_ws, p_step, p_op, p_entity, p_id, p_before, p_after);
$$;
revoke all on function public._ai_table(text) from public, anon, authenticated;
revoke all on function public._ai_ref(jsonb, text) from public, anon, authenticated;
revoke all on function public._ai_assert_live(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public._ai_hist(uuid, uuid, integer, text, text, uuid, jsonb, jsonb) from public, anon, authenticated;

-- Operações permitidas (campo "op"):
--   create_course | create_discipline | create_unit | create_lesson | create_document
--   rename (curso, disciplina, unidade, aula) | move (disciplina, unidade, aula, anotação) | reorder
--   create_task | update_task | create_event
-- Referências a itens criados no mesmo plano usam "$nome" (campo "temp").
create or replace function public.apply_ai_action(p_action uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  a public.ai_actions;
  ws uuid;
  op jsonb; n integer := 0;
  refs jsonb := '{}'::jsonb;
  v_id uuid; v_parent uuid; v_col uuid; v_entity text; v_tbl text; v_title text;
  v_old jsonb; v_pos double precision; v_i integer; v_item text; v_ids uuid[]; v_before jsonb; v_after jsonb;
  v_kind text; v_lesson uuid; v_disc uuid; v_members uuid[]; v_creates integer := 0;
  v_parent_col text; v_to jsonb;
begin
  select * into a from public.ai_actions where id = p_action for update;
  if not found or uid is null or a.user_id <> uid or not public.is_workspace_member(a.workspace_id) then
    raise exception 'Sem permissão para aplicar esta ação';
  end if;
  if a.status <> 'proposed' then raise exception 'Esta proposta já foi processada'; end if;
  ws := a.workspace_id;

  for op in select value from jsonb_array_elements(a.plan -> 'operations') loop
    n := n + 1;
    case op ->> 'op'

    when 'create_course' then
      insert into public.courses (workspace_id, title, description, category)
      values (ws, op ->> 'title', nullif(op ->> 'description', ''), nullif(op ->> 'category', '')) returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'course', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'create_discipline' then
      v_parent := public._ai_ref(refs, op ->> 'course');
      if v_parent is not null then perform public._ai_assert_live('course', v_parent, ws); end if;
      insert into public.disciplines (workspace_id, course_id, title, description)
      values (ws, v_parent, op ->> 'title', nullif(op ->> 'description', '')) returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'discipline', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'create_unit' then
      v_parent := public._ai_ref(refs, op ->> 'discipline');
      if v_parent is null then raise exception 'create_unit exige disciplina'; end if;
      perform public._ai_assert_live('discipline', v_parent, ws);
      insert into public.units (workspace_id, discipline_id, title) values (ws, v_parent, op ->> 'title') returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'unit', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'create_lesson' then
      v_parent := public._ai_ref(refs, op ->> 'unit');
      if v_parent is null then raise exception 'create_lesson exige unidade'; end if;
      perform public._ai_assert_live('unit', v_parent, ws);
      insert into public.lessons (workspace_id, unit_id, title, description)
      values (ws, v_parent, op ->> 'title', nullif(op ->> 'description', '')) returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'lesson', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'create_document' then
      v_lesson := public._ai_ref(refs, op ->> 'lesson');
      v_disc := public._ai_ref(refs, op ->> 'discipline');
      if v_lesson is not null and v_disc is not null then raise exception 'Anotação pertence a aula OU disciplina'; end if;
      if v_lesson is not null then perform public._ai_assert_live('lesson', v_lesson, ws); end if;
      if v_disc is not null then perform public._ai_assert_live('discipline', v_disc, ws); end if;
      if jsonb_typeof(op -> 'content') <> 'object' or op -> 'content' ->> 'type' <> 'doc' then raise exception 'Conteúdo de anotação inválido'; end if;
      insert into public.documents (workspace_id, lesson_id, discipline_id, title, content, content_text)
      values (ws, v_lesson, v_disc, left(op ->> 'title', 160), op -> 'content', left(coalesce(op ->> 'text', ''), 500000))
      returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'document', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'rename' then
      v_entity := op ->> 'entity';
      if v_entity not in ('course', 'discipline', 'unit', 'lesson') then raise exception 'Entidade não pode ser renomeada'; end if;
      v_id := public._ai_ref(refs, op ->> 'id');
      v_tbl := public._ai_table(v_entity);
      execute format('select title from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', v_tbl)
        into v_title using v_id, ws;
      if v_title is null then raise exception 'Item não encontrado para renomear'; end if;
      execute format('update public.%I set title = $1 where id = $2 and workspace_id = $3', v_tbl) using op ->> 'title', v_id, ws;
      perform public._ai_hist(a.id, ws, n, 'rename', v_entity, v_id,
        jsonb_build_object('title', v_title), jsonb_build_object('title', op ->> 'title'));

    when 'move' then
      v_entity := op ->> 'entity';
      v_id := public._ai_ref(refs, op ->> 'id');
      v_tbl := public._ai_table(v_entity);
      perform public._ai_assert_live(v_entity, v_id, ws);
      if v_entity = 'document' then
        v_lesson := case when op ->> 'parent_kind' = 'lesson' then public._ai_ref(refs, op ->> 'parent') end;
        v_disc := case when op ->> 'parent_kind' = 'discipline' then public._ai_ref(refs, op ->> 'parent') end;
        if v_lesson is not null then perform public._ai_assert_live('lesson', v_lesson, ws); end if;
        if v_disc is not null then perform public._ai_assert_live('discipline', v_disc, ws); end if;
        select jsonb_build_object('lesson_id', lesson_id, 'discipline_id', discipline_id) into v_before
          from public.documents where id = v_id;
        update public.documents set lesson_id = null, discipline_id = null where id = v_id and workspace_id = ws;
        update public.documents set lesson_id = v_lesson, discipline_id = v_disc where id = v_id and workspace_id = ws;
        perform public._ai_hist(a.id, ws, n, 'move', 'document', v_id, v_before,
          jsonb_build_object('lesson_id', v_lesson, 'discipline_id', v_disc));
      else
        v_parent_col := case v_entity when 'discipline' then 'course_id' when 'unit' then 'discipline_id'
                                      when 'lesson' then 'unit_id' else null end;
        if v_parent_col is null then raise exception 'Entidade não pode ser movida'; end if;
        v_parent := public._ai_ref(refs, op ->> 'parent');
        if v_parent is null and v_entity <> 'discipline' then raise exception 'Destino obrigatório'; end if;
        if v_parent is not null then
          perform public._ai_assert_live(case v_entity when 'discipline' then 'course' when 'unit' then 'discipline' else 'unit' end, v_parent, ws);
        end if;
        execute format('select jsonb_build_object(''parent'', %I, ''position'', position) from public.%I where id = $1', v_parent_col, v_tbl)
          into v_before using v_id;
        execute format(
          'select coalesce(max(position), 0) + 1024 from public.%I where workspace_id = $1 and deleted_at is null and %I is not distinct from $2',
          v_tbl, v_parent_col) into v_pos using ws, v_parent;
        execute format('update public.%I set %I = $1, position = $2 where id = $3 and workspace_id = $4', v_tbl, v_parent_col)
          using v_parent, v_pos, v_id, ws;
        perform public._ai_hist(a.id, ws, n, 'move', v_entity, v_id, v_before,
          jsonb_build_object('parent', v_parent, 'position', v_pos));
      end if;

    when 'reorder' then
      v_entity := op ->> 'entity';
      if v_entity not in ('course', 'discipline', 'unit', 'lesson', 'task') then raise exception 'Entidade não pode ser reordenada'; end if;
      v_tbl := public._ai_table(v_entity);
      v_before := '{}'::jsonb; v_after := '{}'::jsonb; v_i := 0;
      for v_item in select jsonb_array_elements_text(op -> 'ids') loop
        v_i := v_i + 1;
        v_id := public._ai_ref(refs, v_item);
        execute format('select position from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', v_tbl)
          into v_pos using v_id, ws;
        if v_pos is null then raise exception 'Item não encontrado para reordenar'; end if;
        execute format('update public.%I set position = $1 where id = $2 and workspace_id = $3', v_tbl) using (v_i * 1024)::double precision, v_id, ws;
        v_before := v_before || jsonb_build_object(v_id::text, v_pos);
        v_after := v_after || jsonb_build_object(v_id::text, (v_i * 1024)::double precision);
      end loop;
      perform public._ai_hist(a.id, ws, n, 'reorder', v_entity, null, v_before, v_after);

    when 'create_task' then
      v_kind := coalesce(nullif(op ->> 'column', ''), 'todo');
      select id into v_col from public.task_columns where workspace_id = ws and kind = v_kind;
      if v_col is null then raise exception 'Coluna do quadro não encontrada: %', v_kind; end if;
      v_lesson := public._ai_ref(refs, op ->> 'lesson');
      v_disc := public._ai_ref(refs, op ->> 'discipline');
      if v_lesson is not null then perform public._ai_assert_live('lesson', v_lesson, ws); end if;
      if v_disc is not null then perform public._ai_assert_live('discipline', v_disc, ws); end if;
      insert into public.tasks (workspace_id, column_id, title, description, priority, due_date, assignee_id, discipline_id, lesson_id)
      values (ws, v_col, op ->> 'title', nullif(op ->> 'description', ''),
              coalesce(nullif(op ->> 'priority', ''), 'medium')::public.task_priority,
              nullif(op ->> 'due_date', '')::date, nullif(op ->> 'assignee', '')::uuid, v_disc, v_lesson)
      returning id into v_id;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'task', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    when 'update_task' then
      v_id := public._ai_ref(refs, op ->> 'id');
      select jsonb_build_object('priority', priority, 'due_date', due_date, 'assignee_id', assignee_id,
                                'column_id', column_id, 'position', position)
        into v_before from public.tasks where id = v_id and workspace_id = ws and deleted_at is null;
      if v_before is null then raise exception 'Tarefa não encontrada'; end if;
      v_col := (v_before ->> 'column_id')::uuid;
      v_pos := (v_before ->> 'position')::double precision;
      if op ? 'column' then
        select id into v_col from public.task_columns where workspace_id = ws and kind = op ->> 'column';
        if v_col is null then raise exception 'Coluna do quadro não encontrada'; end if;
        if v_col is distinct from (v_before ->> 'column_id')::uuid then
          select coalesce(max(position), 0) + 1024 into v_pos from public.tasks
           where workspace_id = ws and column_id = v_col and deleted_at is null;
        end if;
      end if;
      update public.tasks set
        priority = case when op ? 'priority' then (op ->> 'priority')::public.task_priority else priority end,
        due_date = case when op ? 'due_date' then nullif(op ->> 'due_date', '')::date else due_date end,
        assignee_id = case when op ? 'assignee' then nullif(op ->> 'assignee', '')::uuid else assignee_id end,
        column_id = v_col, position = v_pos
       where id = v_id and workspace_id = ws;
      select jsonb_build_object('priority', priority, 'due_date', due_date, 'assignee_id', assignee_id,
                                'column_id', column_id, 'position', position)
        into v_after from public.tasks where id = v_id;
      perform public._ai_hist(a.id, ws, n, 'update', 'task', v_id, v_before, v_after);

    when 'create_event' then
      v_disc := public._ai_ref(refs, op ->> 'discipline');
      v_parent := public._ai_ref(refs, op ->> 'unit');
      if v_disc is not null then perform public._ai_assert_live('discipline', v_disc, ws); end if;
      if v_parent is not null then perform public._ai_assert_live('unit', v_parent, ws); end if;
      insert into public.calendar_events (workspace_id, title, description, type, starts_at, ends_at, discipline_id, unit_id)
      values (ws, op ->> 'title', nullif(op ->> 'description', ''),
              coalesce(nullif(op ->> 'type', ''), 'study_call')::public.event_type,
              (op ->> 'starts_at')::timestamptz, (op ->> 'ends_at')::timestamptz, v_disc, v_parent)
      returning id into v_id;
      insert into public.event_participants (event_id, user_id, workspace_id)
      select v_id, p::uuid, ws from jsonb_array_elements_text(coalesce(op -> 'participants', '[]'::jsonb)) p
      on conflict do nothing;
      if op ->> 'temp' is not null then refs := refs || jsonb_build_object(op ->> 'temp', v_id); end if;
      perform public._ai_hist(a.id, ws, n, 'create', 'event', v_id, null, jsonb_build_object('title', op ->> 'title'));
      v_creates := v_creates + 1;

    else
      raise exception 'Operação não permitida: %', coalesce(op ->> 'op', '(vazia)');
    end case;
  end loop;

  update public.ai_actions set status = 'applied', applied_at = now(), error = null where id = a.id;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (ws, uid, 'ai.action_applied', 'ai_action', a.id, jsonb_build_object('summary', a.summary, 'steps', n));
  perform public.notify_users(ws, uid, public.workspace_member_ids(ws), 'ai.action_applied', 'ai_action', a.id,
    jsonb_build_object('summary', a.summary, 'steps', n, 'action_id', a.id));
  return jsonb_build_object('steps', n, 'created', v_creates);
end $$;

-- Registra a falha depois que a transação de apply_ai_action foi desfeita por completo
create or replace function public.ai_mark_action_failed(p_action uuid, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_actions set status = 'failed', error = left(p_error, 500)
   where id = p_action and user_id = (select auth.uid()) and status = 'proposed';
end $$;

create or replace function public.reject_ai_action(p_action uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_actions set status = 'rejected'
   where id = p_action and user_id = (select auth.uid()) and status = 'proposed';
  if not found then raise exception 'Proposta não encontrada'; end if;
end $$;

-- Desfaz o que for seguro desfazer. Itens alterados por outra pessoa depois da IA são preservados.
create or replace function public.undo_ai_action(p_action uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  a public.ai_actions;
  h public.ai_action_history;
  tbl text; cur_title text; cur_parent text; cur_pos double precision; cur jsonb;
  reverted integer := 0; skipped integer := 0; k text; ok boolean; parent_col text;
begin
  select * into a from public.ai_actions where id = p_action for update;
  if not found or uid is null or not public.is_workspace_member(a.workspace_id) then raise exception 'Sem permissão'; end if;
  if a.status not in ('applied', 'partially_undone') then raise exception 'Esta ação não pode ser desfeita'; end if;

  for h in select * from public.ai_action_history where action_id = p_action and not undone order by step desc, id desc loop
    tbl := public._ai_table(h.entity_type);
    ok := true;

    if h.op = 'create' then
      execute format('update public.%I set deleted_at = now() where id = $1 and workspace_id = $2 and deleted_at is null', tbl)
        using h.entity_id, a.workspace_id;

    elsif h.op = 'rename' then
      execute format('select title from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', tbl)
        into cur_title using h.entity_id, a.workspace_id;
      if cur_title is null or cur_title is distinct from h.after ->> 'title' then ok := false;
      else execute format('update public.%I set title = $1 where id = $2 and workspace_id = $3', tbl)
             using h.before ->> 'title', h.entity_id, a.workspace_id;
      end if;

    elsif h.op = 'move' and h.entity_type = 'document' then
      select jsonb_build_object('lesson_id', lesson_id, 'discipline_id', discipline_id) into cur
        from public.documents where id = h.entity_id and workspace_id = a.workspace_id and deleted_at is null;
      if cur is null or cur is distinct from h.after then ok := false;
      else
        update public.documents set lesson_id = null, discipline_id = null where id = h.entity_id;
        update public.documents
           set lesson_id = nullif(h.before ->> 'lesson_id', '')::uuid, discipline_id = nullif(h.before ->> 'discipline_id', '')::uuid
         where id = h.entity_id;
      end if;

    elsif h.op = 'move' then
      parent_col := case h.entity_type when 'discipline' then 'course_id' when 'unit' then 'discipline_id' else 'unit_id' end;
      execute format('select %I::text, position from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', parent_col, tbl)
        into cur_parent, cur_pos using h.entity_id, a.workspace_id;
      if cur_pos is null or cur_parent is distinct from h.after ->> 'parent' then ok := false;
      else
        -- o destino antigo precisa continuar existindo
        begin
          execute format('update public.%I set %I = $1, position = $2 where id = $3 and workspace_id = $4', tbl, parent_col)
            using nullif(h.before ->> 'parent', '')::uuid, (h.before ->> 'position')::double precision, h.entity_id, a.workspace_id;
        exception when foreign_key_violation then ok := false;
        end;
      end if;

    elsif h.op = 'reorder' then
      for k in select jsonb_object_keys(h.before) loop
        execute format('select position from public.%I where id = $1 and workspace_id = $2 and deleted_at is null', tbl)
          into cur_pos using k::uuid, a.workspace_id;
        if cur_pos is not null and cur_pos = (h.after ->> k)::double precision then
          execute format('update public.%I set position = $1 where id = $2 and workspace_id = $3', tbl)
            using (h.before ->> k)::double precision, k::uuid, a.workspace_id;
        else
          ok := false;
        end if;
      end loop;

    elsif h.op = 'update' then
      select jsonb_build_object('priority', priority, 'due_date', due_date, 'assignee_id', assignee_id,
                                'column_id', column_id, 'position', position)
        into cur from public.tasks where id = h.entity_id and workspace_id = a.workspace_id and deleted_at is null;
      if cur is null or cur is distinct from h.after then ok := false;
      else
        update public.tasks set
          priority = (h.before ->> 'priority')::public.task_priority,
          due_date = nullif(h.before ->> 'due_date', '')::date,
          assignee_id = nullif(h.before ->> 'assignee_id', '')::uuid,
          column_id = (h.before ->> 'column_id')::uuid,
          position = (h.before ->> 'position')::double precision
         where id = h.entity_id and workspace_id = a.workspace_id;
      end if;
    end if;

    if ok then
      update public.ai_action_history set undone = true, skipped_reason = null where id = h.id;
      reverted := reverted + 1;
    else
      update public.ai_action_history set skipped_reason = 'Alterado depois da IA; mantido como está.' where id = h.id;
      skipped := skipped + 1;
    end if;
  end loop;

  update public.ai_actions
     set status = case when skipped = 0 then 'undone' else 'partially_undone' end, undone_at = now()
   where id = a.id;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (a.workspace_id, uid, 'ai.action_undone', 'ai_action', a.id,
          jsonb_build_object('summary', a.summary, 'reverted', reverted, 'skipped', skipped));
  return jsonb_build_object('reverted', reverted, 'skipped', skipped);
end $$;

-- ---------------------------------------------------------------------------
-- 9. RLS e privilégios
-- ---------------------------------------------------------------------------
alter table public.ai_limits enable row level security;
alter table public.ai_usage enable row level security;
alter table public.material_transcripts enable row level security;
alter table public.ai_sources enable row level security;
alter table public.ai_embeddings enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.flashcards enable row level security;
alter table public.flashcard_reviews enable row level security;
alter table public.learning_profiles enable row level security;
alter table public.ai_actions enable row level security;
alter table public.ai_action_history enable row level security;

create policy ai_limits_select on public.ai_limits for select to authenticated using (true);
create policy ai_usage_select on public.ai_usage for select to authenticated using (user_id = (select auth.uid()));
create policy material_transcripts_select on public.material_transcripts for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy material_transcripts_insert on public.material_transcripts for insert to authenticated
  with check (public.is_workspace_member(workspace_id));
create policy material_transcripts_update on public.material_transcripts for update to authenticated
  using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy material_transcripts_delete on public.material_transcripts for delete to authenticated
  using (public.is_workspace_member(workspace_id));
grant select, insert, update, delete on public.material_transcripts to authenticated;

create policy ai_sources_select on public.ai_sources for select to authenticated using (public.is_workspace_member(workspace_id));
create policy ai_embeddings_select on public.ai_embeddings for select to authenticated using (public.is_workspace_member(workspace_id));

-- conversas e mensagens: somente a própria pessoa
create policy ai_conv_select on public.ai_conversations for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy ai_conv_insert on public.ai_conversations for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy ai_conv_update on public.ai_conversations for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy ai_msg_select on public.ai_messages for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy ai_msg_insert on public.ai_messages for insert to authenticated
  with check (
    user_id = (select auth.uid()) and public.is_workspace_member(workspace_id)
    and exists (select 1 from public.ai_conversations c where c.id = conversation_id and c.user_id = (select auth.uid()))
  );

-- questionários e flashcards: conteúdo compartilhado; progresso individual
create policy quizzes_select on public.quizzes for select to authenticated using (public.is_workspace_member(workspace_id));
create policy quiz_questions_select on public.quiz_questions for select to authenticated using (public.is_workspace_member(workspace_id));
create policy quiz_attempts_select on public.quiz_attempts for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy flashcards_select on public.flashcards for select to authenticated using (public.is_workspace_member(workspace_id));
create policy flashcard_reviews_select on public.flashcard_reviews for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy learning_profiles_select on public.learning_profiles for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));

-- o histórico de IA é transparente para todos do espaço; propostas são criadas pela própria pessoa
create policy ai_actions_select on public.ai_actions for select to authenticated using (public.is_workspace_member(workspace_id));
create policy ai_actions_insert on public.ai_actions for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'proposed' and public.is_workspace_member(workspace_id));
create policy ai_history_select on public.ai_action_history for select to authenticated using (public.is_workspace_member(workspace_id));

grant select on public.ai_limits, public.ai_usage, public.ai_sources, public.ai_embeddings,
  public.quizzes, public.quiz_questions, public.quiz_attempts, public.flashcards, public.flashcard_reviews,
  public.learning_profiles, public.ai_actions, public.ai_action_history to authenticated;
grant select, insert on public.ai_conversations, public.ai_messages to authenticated;
grant update (title, updated_at, deleted_at) on public.ai_conversations to authenticated;
grant insert on public.ai_actions to authenticated;
grant usage on all sequences in schema public to authenticated;

-- Funções expostas ao app (nenhuma é acessível a anon)
do $$
declare f text;
begin
  foreach f in array array[
    'ai_consume(uuid, text, integer)',
    'ai_begin_index(text, uuid, text, boolean)', 'ai_save_chunks(uuid, integer, jsonb, boolean)',
    'ai_mark_source(uuid, text, text)',
    'ai_scope_sources(uuid, uuid, uuid)',
    'ai_match_chunks(uuid, uuid, extensions.vector, integer, uuid)',
    'ai_keyword_chunks(uuid, uuid, text, integer, uuid)',
    'ai_sample_chunks(uuid, uuid, uuid, integer)',
    'ai_save_quiz(uuid, uuid, uuid, text, text, text, jsonb)', 'ai_save_flashcards(uuid, uuid, uuid, jsonb)',
    'submit_quiz_attempt(uuid, jsonb)', 'ai_save_report(uuid, jsonb)', 'review_flashcard(uuid, smallint)',
    'apply_ai_action(uuid)', 'ai_mark_action_failed(uuid, text)', 'reject_ai_action(uuid)', 'undo_ai_action(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke all on function public.ai_drop_source() from public, anon, authenticated;

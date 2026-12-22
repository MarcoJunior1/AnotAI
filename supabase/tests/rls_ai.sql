-- AnotAI · Teste de RLS e comportamento da Etapa 5 (IA)
-- Cole no SQL Editor do Supabase e execute. Tudo roda numa transação e termina em ROLLBACK.
-- Cobre: limites de uso, indexação, isolamento por disciplina, privacidade individual,
-- questionários/flashcards, e o ciclo propor → aplicar → desfazer do organizador.
begin;

-- ---------------------------------------------------------------------------
-- Cenário (criado sem RLS): A e B no espaço 1; C no espaço 2
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'c@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

insert into public.workspaces (id, name, created_by) values
  ('11111111-1111-1111-1111-111111111111', 'Espaço 1', '00000000-0000-0000-0000-0000000000a1'),
  ('22222222-2222-2222-2222-222222222222', 'Espaço 2', '00000000-0000-0000-0000-0000000000c3');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000b2', 'member'),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-0000000000c3', 'owner');

-- biblioteca: duas disciplinas independentes com uma unidade/aula/anotação cada
insert into public.disciplines (id, workspace_id, title) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'HTML'),
  ('d2000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'CSS');
insert into public.units (id, workspace_id, discipline_id, title) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'd1000000-0000-0000-0000-000000000001', 'U-HTML'),
  ('e2000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'd2000000-0000-0000-0000-000000000002', 'U-CSS');
insert into public.lessons (id, workspace_id, unit_id, title) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'L-HTML'),
  ('a2000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e2000000-0000-0000-0000-000000000002', 'L-CSS');
insert into public.documents (id, workspace_id, lesson_id, title, content_text) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'Doc HTML', 'tags semânticas'),
  ('f2000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a2000000-0000-0000-0000-000000000002', 'Doc CSS', 'seletores flexbox');
insert into public.documents (id, workspace_id, discipline_id, title, content_text) values
  ('f3000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'd1000000-0000-0000-0000-000000000001', 'Doc HTML direto', 'formulários');

create function pg_temp.vec(k integer) returns text language sql as $$
  select '[' || string_agg(case when i = k then '1' else '0' end, ',') || ']' from generate_series(1, 768) i
$$;
grant execute on function pg_temp.vec(integer) to authenticated;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- 1. Limites de uso
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111'; left_n integer;
begin
  left_n := public.ai_consume(ws, 'quiz', 1);
  assert left_n = 9, 'ai_consume deveria restar 9 (quiz: 10/dia)';
  -- estourar o limite
  begin
    perform public.ai_consume(ws, 'quiz', 10);
    raise exception 'passou do limite diário';
  exception when others then
    if sqlerrm like 'passou%' then raise; end if;
    assert sqlerrm = 'ai_limit_exceeded', 'erro esperado ai_limit_exceeded, veio: ' || sqlerrm;
  end;
  assert public.ai_consume(ws, 'quiz', 9) = 0, 'deveria consumir exatamente até o limite';
  begin
    perform public.ai_consume(ws, 'quiz', 1);
    raise exception 'passou do limite';
  exception when others then
    if sqlerrm like 'passou%' then raise; end if;
  end;
  -- limites são por pessoa: B ainda tem o dia inteiro
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
  assert public.ai_consume(ws, 'quiz', 1) = 9, 'o limite de A não pode afetar B';
  -- quem não é do espaço não consome
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
  begin
    perform public.ai_consume(ws, 'chat', 1);
    raise exception 'C consumiu cota no espaço de A';
  exception when others then
    if sqlerrm like 'C consumiu%' then raise; end if;
  end;
  -- ninguém grava direto na tabela de uso
  begin
    update public.ai_usage set used = 0;
    raise exception 'update direto em ai_usage';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Indexação (RPCs) e permissões
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare
  r record; sid1 uuid; sid2 uuid; sid3 uuid;
  h text := repeat('a', 64);
begin
  select * into r from public.ai_begin_index('document', 'f1000000-0000-0000-0000-000000000001', h);
  assert r.r_action = 'start' and r.r_chunks = 0, 'primeira indexação deve começar do zero';
  sid1 := r.r_source;
  insert into ids values ('src_html', sid1);

  -- lote 1 de 2 (não final), vetor = base 1
  perform public.ai_save_chunks(sid1, 0, jsonb_build_array(
    jsonb_build_object('page', null, 'heading', 'Intro', 'content', 'tags semânticas do HTML', 'embedding', pg_temp.vec(1))), false);
  select * into r from public.ai_begin_index('document', 'f1000000-0000-0000-0000-000000000001', h);
  assert r.r_action = 'resume' and r.r_chunks = 1, 'deveria retomar do trecho 1';

  -- lote repetido/fora de ordem é recusado
  begin
    perform public.ai_save_chunks(sid1, 0, jsonb_build_array(
      jsonb_build_object('content', 'x', 'embedding', pg_temp.vec(2))), true);
    raise exception 'lote fora de ordem aceito';
  exception when others then
    if sqlerrm like 'lote fora%' then raise; end if;
  end;

  perform public.ai_save_chunks(sid1, 1, jsonb_build_array(
    jsonb_build_object('page', 2, 'content', 'acessibilidade e landmarks', 'embedding', pg_temp.vec(2))), true);
  assert (select status from public.ai_sources where id = sid1) = 'ready', 'fonte deveria estar pronta';
  assert (select chunk_count from public.ai_sources where id = sid1) = 2, 'duas partes indexadas';

  select * into r from public.ai_begin_index('document', 'f1000000-0000-0000-0000-000000000001', h);
  assert r.r_action = 'up_to_date', 'mesmo conteúdo não reindexa';

  -- conteúdo mudou: recomeça e apaga os vetores antigos
  select * into r from public.ai_begin_index('document', 'f1000000-0000-0000-0000-000000000001', repeat('b', 64));
  assert r.r_action = 'start', 'hash novo deve reiniciar';
  assert (select count(*) from public.ai_embeddings where ai_source_id = sid1) = 0, 'vetores antigos devem sair';
  perform public.ai_save_chunks(sid1, 0, jsonb_build_array(
    jsonb_build_object('content', 'tags semânticas do HTML', 'embedding', pg_temp.vec(1)),
    jsonb_build_object('page', 2, 'content', 'acessibilidade e landmarks', 'embedding', pg_temp.vec(2))), true);

  -- CSS (outra disciplina) e o documento direto da disciplina HTML
  select r_source into sid2 from public.ai_begin_index('document', 'f2000000-0000-0000-0000-000000000002', h);
  perform public.ai_save_chunks(sid2, 0, jsonb_build_array(
    jsonb_build_object('content', 'seletores e flexbox em CSS', 'embedding', pg_temp.vec(3))), true);
  insert into ids values ('src_css', sid2);
  select r_source into sid3 from public.ai_begin_index('document', 'f3000000-0000-0000-0000-000000000003', h);
  perform public.ai_save_chunks(sid3, 0, jsonb_build_array(
    jsonb_build_object('content', 'formulários e validação', 'embedding', pg_temp.vec(4))), true);

  -- unsupported / failed
  perform public.ai_mark_source(sid3, 'failed', 'erro de teste');
  assert (select status from public.ai_sources where id = sid3) = 'failed', 'deveria marcar falha';
  assert (select count(*) from public.ai_embeddings where ai_source_id = sid3) = 0, 'falha limpa vetores';
  perform public.ai_begin_index('document', 'f3000000-0000-0000-0000-000000000003', h, true);   -- force
  perform public.ai_save_chunks(sid3, 0, jsonb_build_array(
    jsonb_build_object('content', 'formulários e validação', 'embedding', pg_temp.vec(4))), true);
end $$;

-- quem é de fora não indexa nem lê o índice
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.ai_sources) = 0, 'C não pode ver fontes indexadas de A';
  assert (select count(*) from public.ai_embeddings) = 0, 'C não pode ver vetores de A';
  begin
    perform public.ai_begin_index('document', 'f1000000-0000-0000-0000-000000000001', repeat('c', 64));
    raise exception 'C indexou documento de A';
  exception when others then
    if sqlerrm like 'C indexou%' then raise; end if;
  end;
  begin
    insert into public.ai_embeddings (workspace_id, ai_source_id, source_type, source_id, chunk_index, content, embedding)
    values ('11111111-1111-1111-1111-111111111111', (select v from ids where k = 'src_html'), 'document',
            'f1000000-0000-0000-0000-000000000001', 99, 'x', pg_temp.vec(5)::extensions.vector);
    raise exception 'insert direto em ai_embeddings';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.ai_match_chunks('11111111-1111-1111-1111-111111111111',
      'd1000000-0000-0000-0000-000000000001', pg_temp.vec(1)::extensions.vector, 10)) = 0,
    'C não pode recuperar trechos do espaço de A';
end $$;


-- ---------------------------------------------------------------------------
-- 2b. Transcrições: só membros do espaço, e só para materiais do próprio espaço
-- ---------------------------------------------------------------------------
reset role;
insert into public.materials (id, workspace_id, discipline_id, kind, title, url, metadata) values
  ('aa000000-0000-0000-0000-0000000000aa', '11111111-1111-1111-1111-111111111111', 'd1000000-0000-0000-0000-000000000001',
   'youtube', 'Vídeo HTML', 'https://www.youtube.com/watch?v=abc', '{"video_id":"abc"}');
insert into public.materials (id, workspace_id, kind, title, url) values
  ('bb000000-0000-0000-0000-0000000000bb', '22222222-2222-2222-2222-222222222222', 'link', 'Link do espaço 2', 'https://example.com');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
begin
  insert into public.material_transcripts (material_id, workspace_id, body)
  values ('aa000000-0000-0000-0000-0000000000aa', '11111111-1111-1111-1111-111111111111', 'transcrição colada por B');
  assert (select count(*) from public.material_transcripts) = 1, 'B salva a transcrição';
  -- espaço trocado: o gatilho barra
  begin
    insert into public.material_transcripts (material_id, workspace_id, body)
    values ('bb000000-0000-0000-0000-0000000000bb', '11111111-1111-1111-1111-111111111111', 'x');
    raise exception 'transcrição ligada a material de outro espaço';
  exception when others then
    if sqlerrm like 'transcrição ligada%' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.material_transcripts) = 0, 'C não lê transcrições de A';
  begin
    update public.material_transcripts set body = 'adulterada';
    assert (select count(*) from public.material_transcripts) = 0;
  end;
  begin
    insert into public.material_transcripts (material_id, workspace_id, body)
    values ('aa000000-0000-0000-0000-0000000000aa', '11111111-1111-1111-1111-111111111111', 'invasor');
    raise exception 'C escreveu transcrição no espaço de A';
  exception when others then
    if sqlerrm like 'C escreveu%' then raise; end if;
  end;
end $$;
reset role;
do $$ begin assert (select body from public.material_transcripts) = 'transcrição colada por B', 'transcrição de A/B intacta'; end $$;
set local role authenticated;

-- ---------------------------------------------------------------------------
-- 3. Isolamento por disciplina
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111';
        dh uuid := 'd1000000-0000-0000-0000-000000000001'; dc uuid := 'd2000000-0000-0000-0000-000000000002';
begin
  -- a consulta pelo vetor do CSS (base 3) na disciplina HTML NÃO pode devolver o CSS
  assert not exists (
    select 1 from public.ai_match_chunks(ws, dh, pg_temp.vec(3)::extensions.vector, 20) where source_title = 'Doc CSS'
  ), 'vazamento: trecho de CSS apareceu na disciplina HTML';
  assert (select count(*) from public.ai_match_chunks(ws, dh, pg_temp.vec(1)::extensions.vector, 20)) = 3,
    'HTML deveria ter 3 trechos (2 da aula + 1 direto)';
  assert (select source_title from public.ai_match_chunks(ws, dc, pg_temp.vec(3)::extensions.vector, 1)) = 'Doc CSS',
    'CSS deveria achar o próprio trecho';
  assert (select similarity from public.ai_match_chunks(ws, dh, pg_temp.vec(1)::extensions.vector, 1)) > 0.99,
    'similaridade de cosseno do vetor idêntico deveria ser ~1';

  -- escopo por unidade: só as aulas da unidade (não o documento direto da disciplina)
  assert (select count(*) from public.ai_match_chunks(ws, dh, pg_temp.vec(1)::extensions.vector, 20,
          'e1000000-0000-0000-0000-000000000001')) = 2, 'escopo de unidade deve ignorar anotação direta da disciplina';

  -- palavra-chave
  assert (select count(*) from public.ai_keyword_chunks(ws, dh, 'landmarks', 10)) = 1, 'busca por palavra-chave deveria achar 1';
  assert (select count(*) from public.ai_keyword_chunks(ws, dc, 'landmarks', 10)) = 0, 'palavra-chave não atravessa disciplinas';

  -- disciplina de outro espaço (ou inexistente) não devolve nada
  assert (select count(*) from public.ai_match_chunks(ws, gen_random_uuid(), pg_temp.vec(1)::extensions.vector, 10)) = 0,
    'disciplina inexistente não devolve trechos';
  assert (select count(*) from public.ai_sample_chunks(ws, dh, null, 24)) = 3, 'amostra da disciplina HTML';
end $$;

-- mover a aula de HTML para a unidade de CSS muda o que cada tutor enxerga, sem reindexar
reset role;
update public.lessons set unit_id = 'e2000000-0000-0000-0000-000000000002' where id = 'a1000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111';
        dh uuid := 'd1000000-0000-0000-0000-000000000001'; dc uuid := 'd2000000-0000-0000-0000-000000000002';
begin
  assert (select count(*) from public.ai_match_chunks(ws, dh, pg_temp.vec(1)::extensions.vector, 20)) = 1,
    'HTML só deveria manter o documento direto após mover a aula';
  assert exists (select 1 from public.ai_match_chunks(ws, dc, pg_temp.vec(1)::extensions.vector, 20) where source_title = 'Doc HTML'),
    'CSS deveria passar a enxergar o documento movido';
end $$;
-- volta ao estado original e testa exclusão lógica
reset role;
update public.lessons set unit_id = 'e1000000-0000-0000-0000-000000000001' where id = 'a1000000-0000-0000-0000-000000000001';
update public.documents set deleted_at = now() where id = 'f3000000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.ai_match_chunks('11111111-1111-1111-1111-111111111111',
      'd1000000-0000-0000-0000-000000000001', pg_temp.vec(4)::extensions.vector, 20) where source_title = 'Doc HTML direto'),
    'documento removido logicamente não pode ser lido pela IA';
end $$;
reset role;
update public.documents set deleted_at = null where id = 'f3000000-0000-0000-0000-000000000003';
set local role authenticated;

-- ---------------------------------------------------------------------------
-- 4. Conversas: individuais
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare cid uuid;
begin
  insert into public.ai_conversations (workspace_id, discipline_id, title)
  values ('11111111-1111-1111-1111-111111111111', 'd1000000-0000-0000-0000-000000000001', 'Dúvida de A') returning id into cid;
  insert into ids values ('conv_a', cid);
  insert into public.ai_messages (conversation_id, workspace_id, role, content)
  values (cid, '11111111-1111-1111-1111-111111111111', 'user', 'O que é HTML semântico?');
  assert (select count(*) from public.ai_messages) = 1, 'A deveria ver a própria mensagem';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.ai_conversations) = 0, 'B não pode ver conversas de A';
  assert (select count(*) from public.ai_messages) = 0, 'B não pode ver mensagens de A';
  begin
    insert into public.ai_messages (conversation_id, workspace_id, role, content)
    values ((select v from ids where k = 'conv_a'), '11111111-1111-1111-1111-111111111111', 'user', 'intruso');
    raise exception 'B escreveu na conversa de A';
  exception when others then
    if sqlerrm like 'B escreveu%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Questionários, tentativas e perfil individual
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare
  ws uuid := '11111111-1111-1111-1111-111111111111';
  dh uuid := 'd1000000-0000-0000-0000-000000000001';
  qid uuid; q1 uuid; q2 uuid; res jsonb; fc integer; st jsonb;
begin
  -- fonte do CSS num questionário de HTML é recusada
  begin
    perform public.ai_save_quiz(ws, dh, null, 'Quiz inválido', 'medium', 'm', jsonb_build_array(jsonb_build_object(
      'prompt', 'Pergunta de teste?', 'options', jsonb_build_array('a','b','c','d'), 'correct_index', 0,
      'explanation', 'x', 'concept', 'Seletores', 'source_type', 'document', 'source_id', 'f2000000-0000-0000-0000-000000000002')));
    raise exception 'quiz aceitou fonte de outra disciplina';
  exception when others then
    if sqlerrm like 'quiz aceitou%' then raise; end if;
  end;

  qid := public.ai_save_quiz(ws, dh, null, 'Quiz HTML', 'medium', 'm', jsonb_build_array(
    jsonb_build_object('prompt', 'Qual tag é semântica?', 'options', jsonb_build_array('div','span','article','b'),
      'correct_index', 2, 'explanation', 'article é semântica', 'concept', 'Semântica',
      'source_type', 'document', 'source_id', 'f1000000-0000-0000-0000-000000000001', 'source_page', 2),
    jsonb_build_object('prompt', 'Para que serve alt em img?', 'options', jsonb_build_array('estilo','acessibilidade','script','link'),
      'correct_index', 1, 'explanation', 'texto alternativo', 'concept', 'Acessibilidade')));
  insert into ids values ('quiz1', qid);
  select id into q1 from public.quiz_questions where quiz_id = qid and position = 1;
  select id into q2 from public.quiz_questions where quiz_id = qid and position = 2;

  res := public.submit_quiz_attempt(qid, jsonb_build_object(q1::text, 2, q2::text, 0));
  assert (res ->> 'score')::int = 1 and (res ->> 'total')::int = 2, 'nota deveria ser 1/2';
  assert (select count(*) from public.quiz_attempts) = 1, 'A deveria ter uma tentativa';

  st := (select concepts from public.learning_profiles where discipline_id = dh);
  assert (st -> 'Semântica' ->> 'correct')::int = 1 and (st -> 'Acessibilidade' ->> 'wrong')::int = 1,
    'perfil deveria registrar acerto em Semântica e erro em Acessibilidade';

  -- resposta fora do intervalo/ausente conta como erro e não quebra
  res := public.submit_quiz_attempt(qid, '{}'::jsonb);
  assert (res ->> 'score')::int = 0, 'sem respostas = 0';

  -- relatório individual
  perform public.ai_save_report((res ->> 'attempt_id')::uuid, '{"summary":"ok"}'::jsonb);

  -- flashcards
  fc := public.ai_save_flashcards(ws, dh, null, jsonb_build_array(
    jsonb_build_object('front', 'O que é <article>?', 'back', 'Conteúdo independente', 'concept', 'Semântica',
      'source_type', 'document', 'source_id', 'f1000000-0000-0000-0000-000000000001'),
    jsonb_build_object('front', 'o que é <article>?', 'back', 'duplicado', 'concept', 'Semântica')));
  assert fc = 1, 'cartão duplicado (ignorando caixa) deveria ser descartado';
  insert into ids select 'card1', id from public.flashcards limit 1;
end $$;

-- B enxerga o questionário e o cartão (conteúdo compartilhado) mas não a tentativa/perfil de A
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare card uuid := (select v from ids where k = 'card1'); r jsonb;
begin
  assert (select count(*) from public.quizzes) = 1, 'B vê o questionário compartilhado';
  assert (select count(*) from public.quiz_questions) = 2, 'B vê as perguntas';
  assert (select count(*) from public.flashcards) = 1, 'B vê os cartões';
  assert (select count(*) from public.quiz_attempts) = 0, 'B não vê tentativas de A';
  assert (select count(*) from public.learning_profiles) = 0, 'B não vê o perfil de A';

  -- SRS: cada pessoa tem seu próprio estado
  r := public.review_flashcard(card, 3::smallint);
  assert (r ->> 'interval_days')::int = 1, 'primeiro "bom" = 1 dia';
  r := public.review_flashcard(card, 4::smallint);
  assert (r ->> 'interval_days')::int = 6, 'segundo "fácil" = 6 dias';
  r := public.review_flashcard(card, 1::smallint);
  assert (r ->> 'interval_days')::int = 0, 'errar zera o intervalo';
  assert (select lapses from public.flashcard_reviews where card_id = card) = 1, 'uma falha registrada';
  assert (select due_at from public.flashcard_reviews where card_id = card) < now() + interval '15 minutes', 'revisar de novo em minutos';
  begin
    perform public.review_flashcard(card, 9::smallint);
    raise exception 'nota inválida aceita';
  exception when others then
    if sqlerrm like 'nota inválida%' then raise; end if;
  end;
  begin
    insert into public.flashcard_reviews (card_id, user_id, workspace_id, interval_days)
    values (card, '00000000-0000-0000-0000-0000000000b2', '11111111-1111-1111-1111-111111111111', 365);
    raise exception 'insert direto em flashcard_reviews';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.flashcard_reviews) = 0, 'A não vê as revisões de B';
end $$;
-- de fora: nada
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.quizzes) + (select count(*) from public.flashcards) + (select count(*) from public.quiz_questions) = 0,
    'C não vê questionários nem cartões de A';
  begin
    perform public.submit_quiz_attempt((select v from ids where k = 'quiz1'), '{}'::jsonb);
    raise exception 'C respondeu questionário de A';
  exception when others then
    if sqlerrm like 'C respondeu%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Organizador: propor → aplicar → desfazer
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare
  ws uuid := '11111111-1111-1111-1111-111111111111';
  plan jsonb; aid uuid; res jsonb; cid uuid; did uuid; uid_ uuid; lid uuid; docid uuid;
begin
  plan := jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'create_course', 'temp', '$c', 'title', 'Curso IA'),
    jsonb_build_object('op', 'create_discipline', 'temp', '$d', 'title', 'Disciplina IA', 'course', '$c'),
    jsonb_build_object('op', 'create_unit', 'temp', '$u', 'title', 'Unidade 1', 'discipline', '$d'),
    jsonb_build_object('op', 'create_lesson', 'temp', '$l', 'title', 'Aula 1', 'unit', '$u'),
    jsonb_build_object('op', 'create_document', 'temp', '$doc', 'title', 'Resumo', 'lesson', '$l', 'text', 'Olá',
      'content', jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph')))),
    jsonb_build_object('op', 'rename', 'entity', 'discipline', 'id', 'd1000000-0000-0000-0000-000000000001', 'title', 'HTML Avançado'),
    jsonb_build_object('op', 'move', 'entity', 'lesson', 'id', 'a1000000-0000-0000-0000-000000000001', 'parent', '$u'),
    jsonb_build_object('op', 'reorder', 'entity', 'lesson', 'ids', jsonb_build_array('$l', 'a1000000-0000-0000-0000-000000000001')),
    jsonb_build_object('op', 'create_task', 'title', 'Estudar seletores', 'column', 'todo', 'priority', 'high',
      'assignee', '00000000-0000-0000-0000-0000000000b2', 'discipline', '$d', 'due_date', '2027-01-15'),
    jsonb_build_object('op', 'create_event', 'title', 'Chamada de revisão', 'type', 'study_call',
      'starts_at', '2027-01-20T22:00:00Z', 'ends_at', '2027-01-21T00:00:00Z',
      'participants', jsonb_build_array('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2'))
  ));
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'organize', 'Organização de teste', plan)
  returning id into aid;
  insert into ids values ('act1', aid);

  -- ação não proposta por A... B não consegue aplicar (feito adiante); A aplica
  res := public.apply_ai_action(aid);
  assert (res ->> 'steps')::int = 10 and (res ->> 'created')::int = 7, 'deveria executar 10 passos e criar 7 itens';
  assert (select status from public.ai_actions where id = aid) = 'applied', 'status aplicado';
  assert (select count(*) from public.ai_action_history where action_id = aid) = 10, 'histórico completo';

  select id into cid from public.courses where title = 'Curso IA';
  select id into did from public.disciplines where title = 'Disciplina IA';
  assert did is not null and (select course_id from public.disciplines where id = did) = cid, 'disciplina ligada ao curso novo';
  select id into uid_ from public.units where title = 'Unidade 1' and discipline_id = did;
  select id into lid from public.lessons where title = 'Aula 1' and unit_id = uid_;
  assert lid is not null, 'aula criada na unidade nova';
  assert (select unit_id from public.lessons where id = 'a1000000-0000-0000-0000-000000000001') = uid_, 'aula movida';
  assert (select position from public.lessons where id = lid) = 1024 and
         (select position from public.lessons where id = 'a1000000-0000-0000-0000-000000000001') = 2048, 'reordenação aplicada';
  assert (select title from public.disciplines where id = 'd1000000-0000-0000-0000-000000000001') = 'HTML Avançado', 'renomeada';
  assert exists (select 1 from public.documents where title = 'Resumo' and lesson_id = lid and created_by = '00000000-0000-0000-0000-0000000000a1'),
    'documento criado com autoria do usuário';
  assert exists (select 1 from public.tasks where title = 'Estudar seletores' and discipline_id = did and
                 assignee_id = '00000000-0000-0000-0000-0000000000b2' and priority = 'high'), 'tarefa criada';
  assert (select course_id from public.tasks where title = 'Estudar seletores') = cid, 'tarefa herdou o curso pela disciplina';
  assert (select count(*) from public.event_participants where event_id = (select id from public.calendar_events where title = 'Chamada de revisão')) = 2,
    'evento com dois participantes';
  assert exists (select 1 from public.activity_logs where action = 'ai.action_applied' and entity_id = aid), 'registrado no feed';

  -- aplicar duas vezes não funciona
  begin
    perform public.apply_ai_action(aid);
    raise exception 'aplicou duas vezes';
  exception when others then
    if sqlerrm like 'aplicou%' then raise; end if;
  end;
end $$;

-- B recebeu notificação; B não pode aplicar propostas de A, mas lê o histórico
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111'; aid2 uuid;
begin
  assert exists (select 1 from public.notifications where type = 'ai.action_applied' and user_id = '00000000-0000-0000-0000-0000000000b2'),
    'B deveria ser notificado da alteração feita pela IA';
  assert (select count(*) from public.ai_action_history where action_id = (select v from ids where k = 'act1')) = 10, 'B lê o histórico';

  -- A propõe outra; B não aplica
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'proposta 2',
    jsonb_build_object('operations', jsonb_build_array(jsonb_build_object('op', 'create_course', 'title', 'Outro'))))
  returning id into aid2;
  insert into ids values ('act2', aid2);
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
  begin
    perform public.apply_ai_action(aid2);
    raise exception 'B aplicou proposta de A';
  exception when others then
    if sqlerrm like 'B aplicou%' then raise; end if;
  end;
  -- ninguém insere proposta já "aplicada" nem em nome de outro usuário
  begin
    insert into public.ai_actions (workspace_id, user_id, prompt, plan, status)
    values (ws, '00000000-0000-0000-0000-0000000000b2', 'x', jsonb_build_object('operations', jsonb_build_array(jsonb_build_object('op','create_course','title','x'))), 'applied');
    raise exception 'inseriu proposta já aplicada';
  exception when others then
    if sqlerrm like 'inseriu%' then raise; end if;
  end;
  begin
    update public.ai_actions set status = 'applied' where id = aid2;
    raise exception 'update direto em ai_actions';
  exception when insufficient_privilege then null;
  end;
end $$;

-- C (de fora) não vê nem usa nada do organizador
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.ai_actions) = 0 and (select count(*) from public.ai_action_history) = 0, 'C não vê ações de A';
  begin
    perform public.undo_ai_action((select v from ids where k = 'act1'));
    raise exception 'C desfez ação de A';
  exception when others then
    if sqlerrm like 'C desfez%' then raise; end if;
  end;
end $$;

-- Operação fora da lista fechada e referência inválida: tudo ou nada (nada fica pela metade)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111'; aid uuid; before_n integer;
begin
  select count(*) into before_n from public.courses;
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'delete', jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'create_course', 'title', 'Metade'),
    jsonb_build_object('op', 'delete_course', 'id', 'a1000000-0000-0000-0000-000000000001')))) returning id into aid;
  begin
    perform public.apply_ai_action(aid);
    raise exception 'operação proibida executada';
  exception when others then
    if sqlerrm like 'operação proibida%' then raise; end if;
    assert sqlerrm like 'Operação não permitida%', 'mensagem inesperada: ' || sqlerrm;
  end;
  assert (select count(*) from public.courses) = before_n, 'nada pode ter sido criado quando o plano falha';
  perform public.ai_mark_action_failed(aid, 'teste');
  assert (select status from public.ai_actions where id = aid) = 'failed', 'falha registrada';

  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'ref ruim', jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'create_unit', 'title', 'Sem pai', 'discipline', '$nao_existe')))) returning id into aid;
  begin
    perform public.apply_ai_action(aid);
    raise exception 'referência inválida aceita';
  exception when others then
    if sqlerrm like 'referência inválida%' then raise; end if;
  end;

  -- itens de outro espaço não podem ser alvo
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'outro espaço', jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'rename', 'entity', 'course', 'id', gen_random_uuid(), 'title', 'x')))) returning id into aid;
  begin
    perform public.apply_ai_action(aid);
    raise exception 'renomeou item inexistente';
  exception when others then
    if sqlerrm like 'renomeou%' then raise; end if;
  end;
  perform public.reject_ai_action(aid);
  assert (select status from public.ai_actions where id = aid) = 'rejected', 'rejeição registrada';
end $$;

-- Desfazer: B altera um item DEPOIS da IA; o desfazer preserva a alteração de B e reverte o resto
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare aid uuid := (select v from ids where k = 'act1'); res jsonb;
begin
  update public.lessons set title = 'Aula 1 (B mexeu)' where title = 'Aula 1';
  update public.disciplines set title = 'HTML do B' where id = 'd1000000-0000-0000-0000-000000000001';   -- renomeada pela IA, depois por B

  res := public.undo_ai_action(aid);
  assert (res ->> 'skipped')::int = 1, 'o rename de disciplina alterado por B deve ser preservado (1 ignorado): ' || res::text;
  assert (select status from public.ai_actions where id = aid) = 'partially_undone', 'desfazer parcial';
  assert (select title from public.disciplines where id = 'd1000000-0000-0000-0000-000000000001') = 'HTML do B', 'alteração de B preservada';
  assert (select unit_id from public.lessons where id = 'a1000000-0000-0000-0000-000000000001') = 'e1000000-0000-0000-0000-000000000001', 'aula voltou à unidade original';
  assert (select position from public.lessons where id = 'a1000000-0000-0000-0000-000000000001') = 1024, 'posição original restaurada';
  assert (select deleted_at from public.courses where title = 'Curso IA') is not null, 'curso criado pela IA foi removido (logicamente)';
  assert (select deleted_at from public.tasks where title = 'Estudar seletores') is not null, 'tarefa criada removida';
  assert (select deleted_at from public.calendar_events where title = 'Chamada de revisão') is not null, 'evento criado removido';
  assert (select deleted_at from public.documents where title = 'Resumo') is not null, 'documento criado removido (logicamente)';
  assert (select count(*) from public.courses where title = 'Curso IA') = 1, 'nada é apagado definitivamente';
end $$;

-- Desfazer de uma ação que só renomeou e moveu (sem alteração posterior) reverte por completo
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := '11111111-1111-1111-1111-111111111111'; aid uuid; res jsonb;
begin
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'renomear e atualizar tarefa', jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'rename', 'entity', 'unit', 'id', 'e1000000-0000-0000-0000-000000000001', 'title', 'Fundamentos'),
    jsonb_build_object('op', 'move', 'entity', 'document', 'id', 'f3000000-0000-0000-0000-000000000003',
                       'parent_kind', 'lesson', 'parent', 'a1000000-0000-0000-0000-000000000001'),
    jsonb_build_object('op', 'create_task', 'title', 'Tarefa X', 'column', 'inbox', 'priority', 'low'),
    jsonb_build_object('op', 'update_task', 'id', (select id from public.tasks where title = 'Tarefa X' limit 1)::text, 'priority', 'urgent')
  ))) returning id into aid;
  -- update_task referencia uma tarefa que ainda não existe: o plano inteiro falha e nada muda
  begin
    perform public.apply_ai_action(aid);
    raise exception 'plano com id nulo aceito';
  exception when others then
    if sqlerrm like 'plano com id nulo%' then raise; end if;
  end;
  assert (select title from public.units where id = 'e1000000-0000-0000-0000-000000000001') = 'U-HTML', 'rename desfeito pelo rollback do plano';
  perform public.reject_ai_action(aid);

  -- plano válido: usa a tarefa criada no mesmo plano
  insert into public.ai_actions (workspace_id, prompt, summary, plan) values (ws, 'x', 'ciclo completo', jsonb_build_object('operations', jsonb_build_array(
    jsonb_build_object('op', 'rename', 'entity', 'unit', 'id', 'e1000000-0000-0000-0000-000000000001', 'title', 'Fundamentos'),
    jsonb_build_object('op', 'move', 'entity', 'document', 'id', 'f3000000-0000-0000-0000-000000000003',
                       'parent_kind', 'lesson', 'parent', 'a1000000-0000-0000-0000-000000000001'),
    jsonb_build_object('op', 'create_task', 'temp', '$t', 'title', 'Tarefa X', 'column', 'inbox', 'priority', 'low'),
    jsonb_build_object('op', 'update_task', 'id', '$t', 'priority', 'urgent', 'column', 'doing', 'assignee', '00000000-0000-0000-0000-0000000000a1')
  ))) returning id into aid;
  res := public.apply_ai_action(aid);
  assert (select lesson_id from public.documents where id = 'f3000000-0000-0000-0000-000000000003') = 'a1000000-0000-0000-0000-000000000001'
     and (select discipline_id from public.documents where id = 'f3000000-0000-0000-0000-000000000003') is null, 'documento movido para a aula';
  assert (select priority from public.tasks where title = 'Tarefa X') = 'urgent', 'tarefa atualizada';
  assert (select completed_at from public.tasks where title = 'Tarefa X') is null, 'em andamento não é concluída';

  res := public.undo_ai_action(aid);
  assert (res ->> 'skipped')::int = 0, 'nada alterado depois: desfazer completo';
  assert (select status from public.ai_actions where id = aid) = 'undone', 'status desfeito';
  assert (select title from public.units where id = 'e1000000-0000-0000-0000-000000000001') = 'U-HTML', 'nome da unidade restaurado';
  assert (select lesson_id from public.documents where id = 'f3000000-0000-0000-0000-000000000003') is null
     and (select discipline_id from public.documents where id = 'f3000000-0000-0000-0000-000000000003') = 'd1000000-0000-0000-0000-000000000001',
    'documento voltou para a disciplina';
  assert (select deleted_at from public.tasks where title = 'Tarefa X') is not null, 'tarefa criada removida';
  -- idempotente: desfazer de novo não pode ser feito
  begin
    perform public.undo_ai_action(aid);
    raise exception 'desfez duas vezes';
  exception when others then
    if sqlerrm like 'desfez%' then raise; end if;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Limpeza do índice: excluir um documento de vez remove fontes e vetores
-- ---------------------------------------------------------------------------
reset role;
do $$
declare s uuid := (select v from ids where k = 'src_css');
begin
  assert exists (select 1 from public.ai_embeddings where ai_source_id = s), 'pré-condição: CSS indexado';
  delete from public.documents where id = 'f2000000-0000-0000-0000-000000000002';
  assert not exists (select 1 from public.ai_sources where id = s), 'fonte deve sumir com o documento';
  assert not exists (select 1 from public.ai_embeddings where ai_source_id = s), 'vetores devem sumir junto';
end $$;

do $$ begin raise notice 'RLS da Etapa 5: todas as verificações passaram'; end $$;
rollback;

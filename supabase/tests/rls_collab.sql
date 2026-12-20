-- AnotAI · Teste de RLS e regras da Etapa 3 (colaboração)
-- Pré-requisito: migrations 0100 a 0400 aplicadas.
-- Roda numa transação e termina em ROLLBACK. Se algo falhar, o script para com mensagem clara.
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'c@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

set local role authenticated;

-- A cria o espaço e a hierarquia; B é convidado e entra; C é de fora.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
create temp table ctx (ws uuid, disc uuid, unit uuid, lesson uuid, doc uuid, tok uuid, thread uuid, reply uuid, ver uuid, upd1 bigint);
grant all on ctx to authenticated;
insert into ctx (ws) select public.create_workspace('Espaço colaborativo');
with ins as (insert into public.disciplines (workspace_id, title) select ws, 'Disciplina' from ctx returning id)
update ctx set disc = (select id from ins);
with ins as (insert into public.units (workspace_id, discipline_id, title) select ws, disc, 'Unidade' from ctx returning id)
update ctx set unit = (select id from ins);
with ins as (insert into public.lessons (workspace_id, unit_id, title) select ws, unit, 'Aula' from ctx returning id)
update ctx set lesson = (select id from ins);

insert into public.invitations (workspace_id, email, invited_by)
select ws, 'b@test.dev', '00000000-0000-0000-0000-0000000000a1' from ctx;
update ctx set tok = (select token from public.invitations limit 1);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
select public.accept_invitation((select tok from ctx));

-- Entrada de B notifica A (e só A)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.notifications where type = 'member.joined') = 1, 'A deveria ser avisada da entrada de B';
end $$;

-- A cria uma anotação → B é notificado, A não
with ins as (insert into public.documents (workspace_id, lesson_id, title) select ws, lesson, 'Notas de A' from ctx returning id)
update ctx set doc = (select id from ins);
do $$
begin
  assert not exists (select 1 from public.notifications where type = 'document.created'), 'A foi notificada da própria anotação';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'document.created' and entity_id = c.doc) = 1,
    'B deveria ser notificado da nova anotação';
  assert (select count(*) from public.notifications where user_id <> '00000000-0000-0000-0000-0000000000b2') = 0,
    'B enxergou notificações de outra pessoa';
end $$;

-- ===========================================================================
-- Log de atualizações Yjs
-- ===========================================================================
do $$
declare c ctx%rowtype; first_seed boolean; second_seed boolean; n integer; ids bigint[];
begin
  select * into c from ctx;

  -- semeadura acontece uma única vez, mesmo com duas tentativas
  first_seed := public.seed_document_updates(c.doc, 'c2VlZA==');
  second_seed := public.seed_document_updates(c.doc, 'c2VlZDI=');
  assert first_seed and not second_seed, 'a semeadura deveria valer só para a primeira tentativa';
  assert (select count(*) from public.document_updates where document_id = c.doc) = 1, 'deveria haver 1 linha após a semeadura';

  -- atualização própria é aceita
  insert into public.document_updates (workspace_id, document_id, data) values (c.ws, c.doc, 'dTE=');
  insert into public.document_updates (workspace_id, document_id, data) values (c.ws, c.doc, 'dTI=');
  insert into public.document_updates (workspace_id, document_id, data) values (c.ws, c.doc, 'dTM=');

  -- não pode forjar autoria nem inserir snapshot
  begin
    insert into public.document_updates (workspace_id, document_id, data, created_by)
    values (c.ws, c.doc, 'eA==', '00000000-0000-0000-0000-0000000000a1');
    raise exception 'autoria forjada foi aceita';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.document_updates (workspace_id, document_id, data, is_snapshot) values (c.ws, c.doc, 'eA==', true);
    raise exception 'snapshot direto foi aceito';
  exception when insufficient_privilege then null;
  end;
  -- não pode apagar nem alterar direto
  begin
    delete from public.document_updates where document_id = c.doc;
    raise exception 'delete direto foi aceito';
  exception when insufficient_privilege then null;
  end;

  -- compactação troca as linhas informadas por um snapshot, atomicamente
  ids := array(select id from public.document_updates where document_id = c.doc order by id);
  assert array_length(ids, 1) = 4, 'esperava 4 linhas antes de compactar';
  assert public.compact_document_updates(c.doc, array[ids[1]], 'c25hcA==') = 0, 'compactar 1 linha não deveria fazer nada';
  n := public.compact_document_updates(c.doc, ids, 'c25hcA==');
  assert n = 4, 'deveria remover 4 linhas, removeu ' || n;
  assert (select count(*) from public.document_updates where document_id = c.doc) = 1, 'deveria restar apenas o snapshot';
  assert (select is_snapshot from public.document_updates where document_id = c.doc), 'a linha restante deveria ser snapshot';
  -- compactação não toca linhas que o cliente não listou
  insert into public.document_updates (workspace_id, document_id, data) values (c.ws, c.doc, 'bGF0ZQ==');
  perform public.compact_document_updates(c.doc, array(select id from public.document_updates where document_id = c.doc and is_snapshot) || 999999999::bigint, 'c25hcDI=');
  assert exists (select 1 from public.document_updates where document_id = c.doc and data = 'bGF0ZQ=='),
    'a atualização não listada deveria ter sido preservada';
end $$;

-- ===========================================================================
-- Projeção do conteúdo, feed e versões
-- ===========================================================================
do $$
declare c ctx%rowtype; v1 integer; v2 integer; vid uuid;
begin
  select * into c from ctx;
  v1 := public.sync_document_content(c.doc, 'Notas de A (B editou)', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"olá"}]}]}'::jsonb, 'olá');
  v2 := public.sync_document_content(c.doc, 'Notas de A (B editou)', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"olá mundo"}]}]}'::jsonb, 'olá mundo');
  assert v2 = v1 + 1, 'a versão da projeção deveria incrementar';
  assert (select updated_by from public.documents where id = c.doc) = '00000000-0000-0000-0000-0000000000b2', 'updated_by deveria ser B';
  assert (select content_text from public.documents where id = c.doc) = 'olá mundo', 'content_text não foi atualizado';

  -- feed: "editou" aparece uma vez só (limitação de 30 min)
  assert (select count(*) from public.activity_logs where action = 'document.edited' and entity_id = c.doc) = 1,
    'document.edited deveria aparecer uma única vez';
  -- versão automática: apenas uma nas últimas 10 minutos
  assert (select count(*) from public.document_versions where document_id = c.doc and reason = 'auto') = 1,
    'deveria haver exatamente 1 versão automática';

  -- conteúdo inválido é rejeitado
  begin
    perform public.sync_document_content(c.doc, 'x', '[]'::jsonb, 'x');
    raise exception 'conteúdo que não é objeto foi aceito';
  exception when others then
    if sqlerrm like 'conteúdo que%' then raise; end if;
  end;

  -- versão manual sempre cria; before_restore reaproveita se nada mudou
  vid := public.create_document_version(c.doc, 'manual', '  Fim da unidade 1  ');
  update ctx set ver = vid;
  assert (select label from public.document_versions where id = vid) = 'Fim da unidade 1', 'rótulo deveria ser aparado';
  assert public.create_document_version(c.doc, 'before_restore') = vid, 'before_restore deveria reaproveitar versão idêntica';
  perform public.create_document_version(c.doc, 'manual', null);
  assert (select count(*) from public.document_versions where document_id = c.doc and reason = 'manual') = 2, 'versões manuais deveriam acumular';

  -- motivo inválido
  begin
    perform public.create_document_version(c.doc, 'auto');
    raise exception 'motivo auto foi aceito pelo cliente';
  exception when others then
    if sqlerrm like 'motivo auto%' then raise; end if;
  end;

  -- ninguém grava versão direto
  begin
    insert into public.document_versions (workspace_id, document_id, title, content, content_hash, reason)
    values (c.ws, c.doc, 't', '{}'::jsonb, 'h', 'manual');
    raise exception 'insert direto em versões foi aceito';
  exception when insufficient_privilege then null;
  end;

  perform public.log_document_restore(vid);
  assert exists (select 1 from public.activity_logs where action = 'document.version_restored' and entity_id = c.doc),
    'restauração deveria ir para o feed';
end $$;

-- ===========================================================================
-- Comentários e notificações
-- ===========================================================================
do $$
declare c ctx%rowtype; t uuid; r uuid; anchor uuid := gen_random_uuid();
begin
  select * into c from ctx;
  -- B comenta um trecho
  insert into public.comments (workspace_id, document_id, anchor_id, quoted_text, body)
  values (c.ws, c.doc, anchor, 'olá mundo', 'Esse trecho precisa de exemplo') returning id into t;
  update ctx set thread = t;
  assert (select created_by from public.comments where id = t) = '00000000-0000-0000-0000-0000000000b2', 'autoria do comentário forjável';
  assert exists (select 1 from public.activity_logs where action = 'comment.created' and entity_id = t), 'comentário não foi para o feed';

  -- âncora única
  begin
    insert into public.comments (workspace_id, document_id, anchor_id, body) values (c.ws, c.doc, anchor, 'repetida');
    raise exception 'âncora duplicada foi aceita';
  exception when unique_violation then null;
  end;
  -- resposta não pode ter âncora
  begin
    insert into public.comments (workspace_id, document_id, parent_id, anchor_id, body) values (c.ws, c.doc, t, gen_random_uuid(), 'x');
    raise exception 'resposta ancorada foi aceita';
  exception when check_violation then null;
  end;
  -- corpo vazio
  begin
    insert into public.comments (workspace_id, document_id, body) values (c.ws, c.doc, '   ');
    raise exception 'comentário vazio foi aceito';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; r uuid; n integer;
begin
  select * into c from ctx;
  -- A foi notificada da thread nova
  assert exists (select 1 from public.notifications where type = 'comment.created' and entity_id = c.thread), 'A deveria ser notificada da thread';

  -- A responde mencionando B → B recebe só "mention" (sem duplicar com "reply")
  insert into public.comments (workspace_id, document_id, parent_id, body, mentions)
  values (c.ws, c.doc, c.thread, '@B boa ideia, vou incluir', array['00000000-0000-0000-0000-0000000000b2'::uuid]) returning id into r;
  update ctx set reply = r;

  -- resposta a resposta é proibida
  begin
    insert into public.comments (workspace_id, document_id, parent_id, body) values (c.ws, c.doc, r, 'nível 3');
    raise exception 'resposta de resposta foi aceita';
  exception when others then
    if sqlerrm like 'resposta de resposta%' then raise; end if;
  end;
  -- menção a quem não é membro não gera notificação (C é de fora)
  insert into public.comments (workspace_id, document_id, parent_id, body, mentions)
  values (c.ws, c.doc, c.thread, 'mencionando C', array['00000000-0000-0000-0000-0000000000c3'::uuid]);
  assert (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000c3') = 0, 'C (de fora) foi notificado';

  -- resolver pela RPC; update direto de colunas de resolução é negado
  begin
    update public.comments set resolved_at = now() where id = c.thread;
    raise exception 'update direto de resolved_at foi aceito';
  exception when insufficient_privilege then null;
  end;
  perform public.set_comment_resolved(c.thread, true);
  assert (select resolved_at is not null and resolved_by = '00000000-0000-0000-0000-0000000000a1' from public.comments where id = c.thread), 'thread não foi resolvida';
  assert exists (select 1 from public.activity_logs where action = 'comment.resolved' and entity_id = c.thread), 'resolução fora do feed';
  perform public.set_comment_resolved(c.thread, false);
  assert (select resolved_at is null from public.comments where id = c.thread), 'thread não foi reaberta';

  -- A não edita o comentário de B
  update public.comments set body = 'adulterado' where id = c.thread;
  assert (select body from public.comments where id = c.thread) <> 'adulterado', 'A editou o comentário de B';
  -- mas edita o próprio
  update public.comments set body = 'editado por mim' where id = r;
  assert (select body from public.comments where id = r) = 'editado por mim', 'A não conseguiu editar o próprio comentário';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; nid uuid;
begin
  select * into c from ctx;
  assert exists (select 1 from public.notifications where type = 'comment.mention' and entity_id = c.reply), 'B deveria receber a menção';
  assert not exists (select 1 from public.notifications where type = 'comment.reply' and entity_id = c.reply), 'menção e resposta duplicadas para B';
  assert exists (select 1 from public.notifications where type = 'comment.reply' and entity_id <> c.reply), 'B deveria receber a resposta sem menção';

  -- marcar como lida: própria sim; outras colunas e notificações alheias não
  select id into nid from public.notifications where type = 'comment.mention' limit 1;
  update public.notifications set read_at = now() where id = nid;
  assert (select read_at is not null from public.notifications where id = nid), 'não marcou como lida';
  begin
    update public.notifications set type = 'x' where id = nid;
    raise exception 'B alterou o tipo da notificação';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.notifications (workspace_id, user_id, type) values (c.ws, '00000000-0000-0000-0000-0000000000b2', 'forjada');
    raise exception 'B criou notificação direto';
  exception when insufficient_privilege then null;
  end;
  -- B não resolve nem edita comentário de A diretamente
  update public.comments set deleted_at = now() where id = c.reply;
  assert (select deleted_at is null from public.comments where id = c.reply), 'B apagou o comentário de A';
  -- mas apaga (logicamente) o próprio
  update public.comments set deleted_at = now() where id = c.thread;
  assert (select deleted_at is not null from public.comments where id = c.thread), 'B não apagou o próprio comentário';
end $$;

-- A não consegue marcar como lida a notificação de B
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
begin
  update public.notifications set read_at = now() where user_id = '00000000-0000-0000-0000-0000000000b2';
  assert (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b2') = 0, 'A enxergou notificações de B';
end $$;

-- ===========================================================================
-- Quem é de fora (C) não enxerga nada nem chama as RPCs
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.document_updates) = 0, 'C leu atualizações Yjs';
  assert (select count(*) from public.document_versions) = 0, 'C leu versões';
  assert (select count(*) from public.comments) = 0, 'C leu comentários';
  assert (select count(*) from public.notifications) = 0, 'C leu notificações';

  begin insert into public.document_updates (workspace_id, document_id, data) values (c.ws, c.doc, 'eA==');
    raise exception 'C inseriu atualização Yjs';
  exception when insufficient_privilege then null; end;
  begin insert into public.comments (workspace_id, document_id, body) values (c.ws, c.doc, 'intruso');
    raise exception 'C comentou';
  exception when insufficient_privilege then null; end;

  begin perform public.seed_document_updates(c.doc, 'eA=='); raise exception 'C semeou o documento';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;
  begin perform public.compact_document_updates(c.doc, array[1::bigint, 2], 'eA=='); raise exception 'C compactou o documento';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;
  begin perform public.sync_document_content(c.doc, 'hack', '{"type":"doc"}'::jsonb, 'hack'); raise exception 'C sincronizou o documento';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;
  begin perform public.create_document_version(c.doc, 'manual'); raise exception 'C criou versão';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;
  begin perform public.set_comment_resolved(c.thread, true); raise exception 'C resolveu comentário';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;
  begin perform public.log_document_restore(vid); raise exception 'C registrou restauração';
  exception when others then if sqlerrm like 'C %' then raise; end if; end;

  -- helpers internos não são chamáveis pelo app
  begin perform public.notify_users(c.ws, null, array[]::uuid[], 't', null, null, null); raise exception 'C chamou notify_users';
  exception when insufficient_privilege then null; end;
end $$;

-- ===========================================================================
-- Canais Realtime privados
-- ===========================================================================
reset role;
insert into realtime.messages (topic, extension, payload)
select 'doc:' || ws || ':' || doc, 'broadcast', '{}'::jsonb from ctx;
insert into realtime.messages (topic, extension, payload)
select 'doc:' || ws || ':' || gen_random_uuid(), 'broadcast', '{}'::jsonb from ctx;
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
select set_config('realtime.topic', 'doc:' || ws || ':' || doc, true) from ctx;
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  -- a política avalia o TÓPICO do canal ao qual a pessoa se conectou (realtime.topic()), não a linha
  assert (select count(*) from realtime.messages) > 0, 'B deveria ouvir o canal do documento do próprio espaço';
  perform set_config('realtime.topic', 'doc:' || c.ws || ':' || gen_random_uuid(), true);
  assert (select count(*) from realtime.messages) = 0, 'B ouviu canal de documento inexistente';
  perform set_config('realtime.topic', 'doc:' || c.ws || ':' || c.doc, true);
  assert public.realtime_doc_topic_ok('doc:' || c.ws || ':' || c.doc), 'tópico válido recusado';
  assert not public.realtime_doc_topic_ok('doc:' || c.ws || ':' || gen_random_uuid()), 'documento inexistente aceito';
  assert not public.realtime_doc_topic_ok('doc:abc:def'), 'tópico malformado aceito';
  assert not public.realtime_doc_topic_ok('outro:' || c.ws || ':' || c.doc), 'prefixo errado aceito';
  assert not public.realtime_doc_topic_ok(null), 'tópico nulo aceito';
  insert into realtime.messages (topic, extension, payload) values ('doc:' || c.ws || ':' || c.doc, 'broadcast', '{}'::jsonb);
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
select set_config('realtime.topic', 'doc:' || ws || ':' || doc, true) from ctx;
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from realtime.messages) = 0, 'C ouviu o canal de um espaço alheio';
  assert not public.realtime_doc_topic_ok('doc:' || c.ws || ':' || c.doc), 'C passou na checagem do tópico';
  begin
    insert into realtime.messages (topic, extension, payload) values ('doc:' || c.ws || ':' || c.doc, 'broadcast', '{}'::jsonb);
    raise exception 'C publicou no canal';
  exception when insufficient_privilege then null;
  end;
end $$;

select 'RLS da Etapa 3: todas as verificações passaram' as resultado;
rollback;

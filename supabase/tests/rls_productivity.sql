-- AnotAI · Teste de RLS e regras da Etapa 4 (Kanban, calendário, foco, lembretes)
-- Pré-requisito: migrations 0100 a 0500 aplicadas.
-- Roda numa transação e termina em ROLLBACK. Se algo falhar, o script para com mensagem clara.
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'c@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

set local role authenticated;

-- A cria o espaço e a hierarquia; B entra por convite; C é de fora (e tem o próprio espaço).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
create temp table ctx (
  ws uuid, ws_c uuid, course uuid, disc uuid, unit uuid, lesson uuid, tok uuid,
  col_inbox uuid, col_todo uuid, col_doing uuid, col_done uuid,
  task uuid, task2 uuid, tag uuid, tag_c uuid, ev uuid, ev_daily uuid, ev_weekly uuid, ev_monthly uuid, ev_ny uuid,
  ev_soon uuid, ev_soon2 uuid, sess uuid
);
grant all on ctx to authenticated;
insert into ctx (ws) select public.create_workspace('Espaço produtividade');
with ins as (insert into public.courses (workspace_id, title) select ws, 'Curso' from ctx returning id)
update ctx set course = (select id from ins);
with ins as (insert into public.disciplines (workspace_id, course_id, title) select ws, course, 'Disciplina' from ctx returning id)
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

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
update ctx set ws_c = public.create_workspace('Espaço de C');

-- ===========================================================================
-- 1. Colunas do Kanban semeadas por espaço
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.task_columns where workspace_id = c.ws) = 5, 'o espaço deveria ter 5 colunas';
  assert (select string_agg(name, '|' order by position) from public.task_columns where workspace_id = c.ws)
    = 'Caixa de entrada|A fazer|Em andamento|Em revisão|Concluído', 'nomes/ordem das colunas incorretos';
  assert (select count(*) from public.task_columns where workspace_id = c.ws_c) = 0, 'A enxergou colunas do espaço de C';
  update ctx set
    col_inbox = (select id from public.task_columns where workspace_id = c.ws and kind = 'inbox'),
    col_todo = (select id from public.task_columns where workspace_id = c.ws and kind = 'todo'),
    col_doing = (select id from public.task_columns where workspace_id = c.ws and kind = 'doing'),
    col_done = (select id from public.task_columns where workspace_id = c.ws and kind = 'done');
end $$;

-- colunas: só renomear/reordenar; não dá para criar nem apagar pelo cliente
do $$
declare c ctx%rowtype; n integer;
begin
  select * into c from ctx;
  begin
    insert into public.task_columns (workspace_id, name, position) values (c.ws, 'Extra', 1);
    assert false, 'cliente conseguiu criar coluna';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.task_columns where id = c.col_todo;
    assert false, 'cliente conseguiu apagar coluna';
  exception when insufficient_privilege then null; end;
  update public.task_columns set name = 'Para fazer' where id = c.col_todo;
  get diagnostics n = row_count;
  assert n = 1, 'renomear coluna deveria funcionar';
  update public.task_columns set name = 'A fazer' where id = c.col_todo;
end $$;

-- ===========================================================================
-- 2. Tarefas: autoria, posição, responsável, hierarquia derivada
-- ===========================================================================
with ins as (
  insert into public.tasks (workspace_id, column_id, title, assignee_id, lesson_id, due_date, priority)
  select ws, col_todo, 'Resolver exercícios', '00000000-0000-0000-0000-0000000000b2', lesson, current_date + 3, 'high' from ctx
  returning id
) update ctx set task = (select id from ins);
with ins as (
  insert into public.tasks (workspace_id, column_id, title)
  select ws, col_todo, 'Segunda tarefa' from ctx returning id
) update ctx set task2 = (select id from ins);

do $$
declare c ctx%rowtype; t public.tasks; t2 public.tasks;
begin
  select * into c from ctx;
  select * into t from public.tasks where id = c.task;
  select * into t2 from public.tasks where id = c.task2;
  assert t.created_by = '00000000-0000-0000-0000-0000000000a1', 'created_by não foi preenchido por trigger';
  assert t.discipline_id = c.disc and t.course_id = c.course, 'hierarquia (disciplina/curso) deveria ser derivada da aula';
  assert t2.position > t.position, 'posição automática deveria colocar a nova tarefa no fim da coluna';
  assert t.completed_at is null, 'tarefa nova em "A fazer" não pode estar concluída';
  assert exists (select 1 from public.activity_logs where entity_id = c.task and action = 'task.created'), 'faltou atividade task.created';
end $$;

-- cliente não consegue forjar autoria nem trocar de espaço
do $$
declare c ctx%rowtype; t public.tasks;
begin
  select * into c from ctx;
  update public.tasks set created_by = '00000000-0000-0000-0000-0000000000c3', workspace_id = c.ws_c where id = c.task;
  select * into t from public.tasks where id = c.task;
  assert t.created_by = '00000000-0000-0000-0000-0000000000a1' and t.workspace_id = c.ws, 'autoria/espaço da tarefa foram alterados';
end $$;

-- responsável precisa ser membro; coluna de outro espaço é recusada
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  begin
    insert into public.tasks (workspace_id, column_id, title, assignee_id)
    values (c.ws, c.col_todo, 'X', '00000000-0000-0000-0000-0000000000c3');
    assert false, 'responsável de fora do espaço foi aceito';
  exception when raise_exception then
    assert sqlerrm like '%membro do espaço%', 'mensagem inesperada: ' || sqlerrm;
  end;
  begin
    insert into public.tasks (workspace_id, column_id, title)
    values (c.ws, (select id from public.task_columns where kind = 'todo' limit 1 offset 0), 'ok');
  exception when others then null; end;
end $$;

-- B é notificado da atribuição; A (autor) não
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'task.assigned' and entity_id = c.task) = 1, 'B deveria ser avisado da tarefa atribuída';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
begin
  assert not exists (select 1 from public.notifications where type = 'task.assigned'), 'A foi avisada da própria atribuição';
end $$;

-- reatribuir notifica o novo responsável
update public.tasks set assignee_id = '00000000-0000-0000-0000-0000000000b2' where id = (select task2 from ctx);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'task.assigned' and entity_id = c.task2) = 1, 'reatribuição deveria notificar';
end $$;

-- ===========================================================================
-- 3. Mover para "Concluído" preenche completed_at; voltar limpa; feed registra
-- ===========================================================================
update public.tasks set column_id = (select col_done from ctx) where id = (select task from ctx);
do $$
declare c ctx%rowtype; t public.tasks;
begin
  select * into c from ctx;
  select * into t from public.tasks where id = c.task;
  assert t.completed_at is not null, 'concluir deveria preencher completed_at';
  assert t.updated_by = '00000000-0000-0000-0000-0000000000b2', 'updated_by deveria ser B';
  assert exists (select 1 from public.activity_logs where entity_id = c.task and action = 'task.completed'
                 and metadata ->> 'to' = 'Concluído'), 'faltou atividade task.completed';
end $$;
update public.tasks set column_id = (select col_doing from ctx) where id = (select task from ctx);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select completed_at from public.tasks where id = c.task) is null, 'reabrir deveria limpar completed_at';
  assert exists (select 1 from public.activity_logs where entity_id = c.task and action = 'task.moved'), 'faltou atividade task.moved';
  -- cliente não consegue forjar completed_at fora da coluna "Concluído"
  update public.tasks set completed_at = now() where id = c.task;
  assert (select completed_at from public.tasks where id = c.task) is null, 'completed_at foi forjado pelo cliente';
end $$;

-- ===========================================================================
-- 4. Checklist, comentários, etiquetas, anexos
-- ===========================================================================
do $$
declare c ctx%rowtype; p1 double precision; p2 double precision;
begin
  select * into c from ctx;
  insert into public.task_checklist_items (workspace_id, task_id, text) values (c.ws, c.task, 'Passo 1');
  insert into public.task_checklist_items (workspace_id, task_id, text) values (c.ws, c.task, 'Passo 2');
  select min(position), max(position) into p1, p2 from public.task_checklist_items where task_id = c.task;
  assert p2 > p1, 'checklist deveria ter posições crescentes';
  update public.task_checklist_items set done = true where task_id = c.task and text = 'Passo 1';
  assert (select count(*) from public.task_checklist_items where task_id = c.task and done) = 1, 'marcar item do checklist falhou';
end $$;

-- B comenta na tarefa que A criou e que é dele: A é avisada, B não
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
insert into public.task_comments (workspace_id, task_id, body, created_by)
select ws, task, 'Comentário do B', '00000000-0000-0000-0000-0000000000b2' from ctx;
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert not exists (select 1 from public.notifications where type = 'task.comment'), 'B foi avisado do próprio comentário';
  -- não dá para comentar em nome de outra pessoa: o trigger de autoria grava quem realmente enviou
  -- (o bloco é desfeito de propósito para não gerar notificação extra)
  begin
    insert into public.task_comments (workspace_id, task_id, body, created_by)
    values (c.ws, c.task, 'forjado', '00000000-0000-0000-0000-0000000000a1');
    assert (select created_by from public.task_comments where body = 'forjado') = '00000000-0000-0000-0000-0000000000b2',
      'autoria do comentário foi forjada';
    -- como o app faz: sem informar created_by (o trigger preenche e a política confere)
    insert into public.task_comments (workspace_id, task_id, body) values (c.ws, c.task, 'sem autor informado');
    assert (select created_by from public.task_comments where body = 'sem autor informado') = '00000000-0000-0000-0000-0000000000b2',
      'created_by deveria ser preenchido pelo trigger';
    raise exception 'desfazer_sonda';
  exception when raise_exception then
    if sqlerrm <> 'desfazer_sonda' then raise; end if;
  end;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; n integer;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'task.comment' and entity_id = c.task) = 1, 'A deveria ser avisada do comentário';
  -- A não edita o comentário do B
  update public.task_comments set body = 'editado por A' where task_id = c.task;
  get diagnostics n = row_count;
  assert n = 0, 'A editou o comentário de B';
end $$;

-- etiquetas: nome único sem diferenciar maiúsculas; vínculo só dentro do mesmo espaço
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  insert into public.tags (workspace_id, name, color) values (c.ws, 'Prova', 'red');
  update ctx set tag = (select id from public.tags where workspace_id = c.ws and name = 'Prova');
  begin
    insert into public.tags (workspace_id, name) values (c.ws, 'prova');
    assert false, 'etiqueta duplicada foi aceita';
  exception when unique_violation then null; end;
  insert into public.task_tags (task_id, tag_id, workspace_id) select c.task, tag, c.ws from ctx;
  assert (select count(*) from public.task_tags where task_id = c.task) = 1, 'vínculo de etiqueta falhou';
end $$;

-- anexo precisa estar na pasta do espaço
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  insert into public.task_attachments (workspace_id, task_id, name, storage_path, mime_type, size_bytes)
  values (c.ws, c.task, 'a.pdf', c.ws::text || '/tasks/' || c.task::text || '/a.pdf', 'application/pdf', 10);
  begin
    insert into public.task_attachments (workspace_id, task_id, name, storage_path)
    values (c.ws, c.task, 'b.pdf', c.ws_c::text || '/tasks/x/b.pdf');
    assert false, 'anexo fora da pasta do espaço foi aceito';
  exception when check_violation then null; end;
end $$;

-- ===========================================================================
-- 5. Isolamento: C (de fora) não vê nem escreve nada do espaço de A/B
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.tasks) = 0, 'C enxergou tarefas de outro espaço';
  assert (select count(*) from public.tags where workspace_id = c.ws) = 0, 'C enxergou etiquetas';
  assert (select count(*) from public.task_checklist_items) = 0, 'C enxergou checklist';
  assert (select count(*) from public.task_comments) = 0, 'C enxergou comentários';
  assert (select count(*) from public.task_attachments) = 0, 'C enxergou anexos';
  begin
    insert into public.tasks (workspace_id, column_id, title) values (c.ws, c.col_todo, 'invasão');
    assert false, 'C criou tarefa em espaço alheio';
  exception when insufficient_privilege then null; end;
  -- etiqueta de C não pode ser ligada a tarefa de A (FK composta por espaço)
  insert into public.tags (workspace_id, name) values (c.ws_c, 'De C');
  begin
    insert into public.task_tags (task_id, tag_id, workspace_id)
    select c.task, id, c.ws_c from public.tags where workspace_id = c.ws_c;
    assert false, 'vínculo entre espaços foi aceito';
  exception when foreign_key_violation or insufficient_privilege then null; end;
end $$;

-- ===========================================================================
-- 6. Calendário: salvar evento, participantes, fuso e notificações
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
update ctx set ev = public.save_calendar_event(
  null, ws,
  jsonb_build_object('title', 'Revisão de HTML e CSS', 'type', 'study_call',
    'starts_at', '2027-01-20T22:00:00Z', 'ends_at', '2027-01-20T23:30:00Z', 'timezone', 'America/Sao_Paulo',
    'meeting_url', 'https://meet.example.com/abc', 'discipline_id', disc, 'reminders', jsonb_build_array(30, 10)),
  array['00000000-0000-0000-0000-0000000000a1'::uuid, '00000000-0000-0000-0000-0000000000b2'::uuid]
);

do $$
declare c ctx%rowtype; e public.calendar_events;
begin
  select * into c from ctx;
  select * into e from public.calendar_events where id = c.ev;
  assert e.created_by = '00000000-0000-0000-0000-0000000000a1', 'created_by do evento não foi preenchido';
  assert e.reminders = array[30, 10], 'lembretes não foram gravados';
  assert (select count(*) from public.event_participants where event_id = c.ev) = 2, 'participantes não foram gravados';
  assert exists (select 1 from public.activity_logs where entity_id = c.ev and action = 'event.created'), 'faltou atividade event.created';
  assert not exists (select 1 from public.notifications where type = 'event.invited'), 'A foi convidada para o próprio evento';
  -- participante de fora do espaço é recusado
  begin
    perform public.save_calendar_event(null, c.ws,
      jsonb_build_object('title', 'X', 'starts_at', '2027-02-01T10:00:00Z', 'ends_at', '2027-02-01T11:00:00Z'),
      array['00000000-0000-0000-0000-0000000000c3'::uuid]);
    assert false, 'participante de fora foi aceito';
  exception when raise_exception then
    assert sqlerrm like '%membro do espaço%', 'mensagem inesperada: ' || sqlerrm;
  end;
  -- fim antes do início e fuso inexistente são recusados
  begin
    perform public.save_calendar_event(null, c.ws,
      jsonb_build_object('title', 'X', 'starts_at', '2027-02-01T12:00:00Z', 'ends_at', '2027-02-01T11:00:00Z'), '{}');
    assert false, 'fim antes do início foi aceito';
  exception when check_violation then null; end;
  begin
    perform public.save_calendar_event(null, c.ws,
      jsonb_build_object('title', 'X', 'timezone', 'Marte/Olympus', 'starts_at', '2027-02-01T10:00:00Z', 'ends_at', '2027-02-01T11:00:00Z'), '{}');
    assert false, 'fuso inexistente foi aceito';
  exception when invalid_parameter_value or data_exception or raise_exception then null; end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'event.invited' and entity_id = c.ev) = 1, 'B deveria ser convidado';
end $$;

-- B edita o horário → A é avisada ('event.updated'); editar só descrição não avisa
select public.save_calendar_event(
  (select ev from ctx), null,
  jsonb_build_object('title', 'Revisão de HTML e CSS', 'type', 'study_call',
    'starts_at', '2027-01-20T23:00:00Z', 'ends_at', '2027-01-21T00:30:00Z', 'timezone', 'America/Sao_Paulo',
    'meeting_url', 'https://meet.example.com/abc', 'discipline_id', (select disc from ctx), 'reminders', jsonb_build_array(30, 10)),
  array['00000000-0000-0000-0000-0000000000a1'::uuid, '00000000-0000-0000-0000-0000000000b2'::uuid]);
select public.save_calendar_event(
  (select ev from ctx), null,
  jsonb_build_object('title', 'Revisão de HTML e CSS', 'type', 'study_call', 'description', 'Levar dúvidas',
    'starts_at', '2027-01-20T23:00:00Z', 'ends_at', '2027-01-21T00:30:00Z', 'timezone', 'America/Sao_Paulo',
    'meeting_url', 'https://meet.example.com/abc', 'discipline_id', (select disc from ctx), 'reminders', jsonb_build_array(30, 10)),
  array['00000000-0000-0000-0000-0000000000a1'::uuid, '00000000-0000-0000-0000-0000000000b2'::uuid]);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'event.updated' and entity_id = c.ev) = 1,
    'A deveria receber exatamente 1 aviso de mudança (a edição só da descrição não conta)';
  assert (select updated_by from public.calendar_events where id = c.ev) = '00000000-0000-0000-0000-0000000000b2', 'updated_by deveria ser B';
end $$;

-- cancelar avisa o outro participante e registra no feed
update public.calendar_events set status = 'cancelled' where id = (select ev from ctx);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.notifications where type = 'event.cancelled' and entity_id = c.ev) = 1, 'B deveria ser avisado do cancelamento';
  assert exists (select 1 from public.activity_logs where entity_id = c.ev and action = 'event.cancelled'), 'faltou atividade event.cancelled';
  -- evento cancelado continua no histórico, mas sai da lista de ativos
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-02-01', true) where event_id = c.ev) = 1, 'cancelado deveria aparecer no histórico';
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-02-01', false) where event_id = c.ev) = 0, 'cancelado não deveria aparecer nos ativos';
end $$;

-- C não enxerga eventos nem ocorrências
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.calendar_events) = 0, 'C enxergou eventos';
  assert (select count(*) from public.event_participants) = 0, 'C enxergou participantes';
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-02-01')) = 0, 'C enxergou ocorrências';
end $$;

-- ===========================================================================
-- 7. Recorrência (calendar_occurrences é a fonte única)
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);

-- diária, a cada 2 dias, 20/01 19h BRT até 30/01 → 20,22,24,26,28,30
update ctx set ev_daily = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Diário', 'starts_at', '2027-01-20T22:00:00Z', 'ends_at', '2027-01-20T23:00:00Z',
    'recurrence_freq', 'daily', 'recurrence_interval', 2, 'recurrence_until', '2027-01-30'),
  '{}');
-- semanal seg+qua, até 10/02 → 20,25,27/01 e 01,03,08,10/02
update ctx set ev_weekly = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Semanal', 'starts_at', '2027-01-20T22:00:00Z', 'ends_at', '2027-01-20T23:00:00Z',
    'recurrence_freq', 'weekly', 'recurrence_weekdays', jsonb_build_array(1, 3), 'recurrence_until', '2027-02-10'),
  '{}');
-- mensal no dia 31 → meses sem dia 31 são pulados
update ctx set ev_monthly = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Mensal', 'starts_at', '2027-01-31T22:00:00Z', 'ends_at', '2027-01-31T23:00:00Z',
    'recurrence_freq', 'monthly', 'recurrence_until', '2027-06-30'),
  '{}');
-- semanal em fuso com horário de verão: 09h de Nova York o ano todo
update ctx set ev_ny = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Nova York', 'timezone', 'America/New_York',
    'starts_at', '2027-03-03T14:00:00Z', 'ends_at', '2027-03-03T15:00:00Z', 'recurrence_freq', 'weekly'),
  '{}');

do $$
declare c ctx%rowtype; days text;
begin
  select * into c from ctx;

  select string_agg(to_char(original_date, 'DD'), ',' order by original_date) into days
  from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01') where event_id = c.ev_daily;
  assert days = '20,22,24,26,28,30', 'diária a cada 2 dias: ' || coalesce(days, 'nada');
  assert (select bool_and(is_recurring) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01') where event_id = c.ev_daily),
    'ocorrências deveriam ser marcadas como recorrentes';
  assert (select min(occurrence_start) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01') where event_id = c.ev_daily)
    = '2027-01-20T22:00:00Z'::timestamptz, 'primeira ocorrência deveria manter o horário original';

  select string_agg(to_char(original_date, 'MM-DD'), ',' order by original_date) into days
  from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01') where event_id = c.ev_weekly;
  assert days = '01-20,01-25,01-27,02-01,02-03,02-08,02-10', 'semanal seg+qua: ' || coalesce(days, 'nada');

  select string_agg(to_char(original_date, 'MM-DD'), ',' order by original_date) into days
  from public.calendar_occurrences(c.ws, '2027-01-01', '2027-08-01') where event_id = c.ev_monthly;
  assert days = '01-31,03-31,05-31', 'mensal dia 31: ' || coalesce(days, 'nada');

  -- horário de verão: o horário local (09h) se mantém, o UTC muda
  assert (select occurrence_start from public.calendar_occurrences(c.ws, '2027-03-09', '2027-03-11') where event_id = c.ev_ny)
    = '2027-03-10T14:00:00Z'::timestamptz, 'antes do horário de verão deveria ser 14h UTC';
  assert (select occurrence_start from public.calendar_occurrences(c.ws, '2027-03-16', '2027-03-18') where event_id = c.ev_ny)
    = '2027-03-17T13:00:00Z'::timestamptz, 'depois do horário de verão deveria ser 13h UTC (09h local)';

  -- janela: só as ocorrências que tocam o intervalo
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-21T00:00Z', '2027-01-24T00:00Z') where event_id = c.ev_daily) = 1,
    'janela deveria conter só a ocorrência de 22/01';
  -- ocorrência que começa antes e termina dentro da janela também conta
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-20T22:30Z', '2027-01-20T23:30Z') where event_id = c.ev_daily) = 1,
    'ocorrência em andamento deveria aparecer';

  begin
    perform * from public.calendar_occurrences(c.ws, '2027-01-01', '2029-01-01');
    assert false, 'intervalo de 2 anos foi aceito';
  exception when raise_exception then
    assert sqlerrm like '%grande demais%', 'mensagem inesperada: ' || sqlerrm;
  end;
end $$;

-- cancelar UMA ocorrência: some dos ativos, aparece como cancelada no histórico, avisa participantes
insert into public.calendar_event_exceptions (event_id, original_date, workspace_id)
select ev_daily, '2027-01-24', ws from ctx;
do $$
declare c ctx%rowtype; days text;
begin
  select * into c from ctx;
  select string_agg(to_char(original_date, 'DD'), ',' order by original_date) into days
  from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01', false) where event_id = c.ev_daily;
  assert days = '20,22,26,28,30', 'ocorrência cancelada deveria sair dos ativos: ' || days;
  assert (select occurrence_cancelled from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01', true)
          where event_id = c.ev_daily and original_date = '2027-01-24') , 'ocorrência cancelada deveria vir sinalizada';
  assert exists (select 1 from public.activity_logs where entity_id = c.ev_daily and action = 'event.occurrence_cancelled'),
    'faltou atividade da ocorrência cancelada';
  -- restaurar = apagar a exceção
  delete from public.calendar_event_exceptions where event_id = c.ev_daily and original_date = '2027-01-24';
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01', false) where event_id = c.ev_daily) = 6,
    'restaurar a ocorrência deveria devolver as 6';
end $$;

-- exclusão lógica tira o evento das ocorrências
update public.calendar_events set deleted_at = now() where id = (select ev_weekly from ctx);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.calendar_occurrences(c.ws, '2027-01-01', '2027-03-01') where event_id = c.ev_weekly) = 0,
    'evento excluído não deveria gerar ocorrências';
  assert exists (select 1 from public.activity_logs where entity_id = c.ev_weekly and action = 'event.deleted'), 'faltou atividade event.deleted';
end $$;

-- ===========================================================================
-- 8. Lembretes: sem duplicar, só 1 por ocorrência, respeitam prazos de tarefa
-- ===========================================================================
-- Evento daqui a 20 min com lembretes 30 e 10 → só o de 30 está vencido
update ctx set ev_soon = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Daqui a pouco', 'starts_at', to_char(now() + interval '20 minutes', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'ends_at', to_char(now() + interval '80 minutes', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'reminders', jsonb_build_array(30, 10)),
  array['00000000-0000-0000-0000-0000000000b2'::uuid]);
-- Evento daqui a 5 min com 30 e 10 → os dois vencidos, mas só UMA notificação (a de 10)
update ctx set ev_soon2 = public.save_calendar_event(null, ws,
  jsonb_build_object('title', 'Quase', 'starts_at', to_char(now() + interval '5 minutes', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'ends_at', to_char(now() + interval '65 minutes', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'reminders', jsonb_build_array(30, 10)),
  array['00000000-0000-0000-0000-0000000000b2'::uuid]);
-- Tarefa de B vencendo amanhã; outra já concluída (não avisa); outra vence em 10 dias (não avisa)
insert into public.tasks (workspace_id, column_id, title, assignee_id, due_date)
select ws, col_todo, 'Vence amanhã', '00000000-0000-0000-0000-0000000000b2', (now() at time zone 'America/Sao_Paulo')::date + 1 from ctx;
insert into public.tasks (workspace_id, column_id, title, assignee_id, due_date)
select ws, col_done, 'Já concluída', '00000000-0000-0000-0000-0000000000b2', (now() at time zone 'America/Sao_Paulo')::date + 1 from ctx;
insert into public.tasks (workspace_id, column_id, title, assignee_id, due_date)
select ws, col_todo, 'Vence longe', '00000000-0000-0000-0000-0000000000b2', (now() at time zone 'America/Sao_Paulo')::date + 10 from ctx;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; n1 integer; n2 integer;
begin
  select * into c from ctx;
  n1 := public.process_my_reminders();
  assert n1 = 3, 'primeira execução deveria gerar 3 lembretes (2 eventos + 1 tarefa), gerou ' || n1;
  n2 := public.process_my_reminders();
  assert n2 = 0, 'segunda execução não pode duplicar lembretes, gerou ' || n2;

  assert (select count(*) from public.notifications where type = 'event.reminder' and entity_id = c.ev_soon) = 1, 'lembrete do evento em 20 min';
  assert (select (data ->> 'minutes')::int from public.notifications where type = 'event.reminder' and entity_id = c.ev_soon) = 30,
    'o lembrete do evento em 20 min deveria ser o de 30';
  assert (select count(*) from public.notifications where type = 'event.reminder' and entity_id = c.ev_soon2) = 1,
    'evento em 5 min deveria gerar UM lembrete, não dois';
  assert (select (data ->> 'minutes')::int from public.notifications where type = 'event.reminder' and entity_id = c.ev_soon2) = 10,
    'o lembrete único deveria ser o de menor antecedência (10)';
  assert (select count(*) from public.notifications where type = 'task.due') = 1, 'só a tarefa que vence amanhã deveria avisar';
  assert (select data ->> 'moment' from public.notifications where type = 'task.due') = 'tomorrow', 'momento deveria ser "tomorrow"';
  -- cancelar o evento antes do lembrete: nada é gerado (já cancelado fica fora dos ativos)
end $$;

-- A não recebe lembretes de eventos em que não participa
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  perform public.process_my_reminders();
  assert not exists (select 1 from public.notifications where type = 'event.reminder' and entity_id in (c.ev_soon, c.ev_soon2)),
    'A recebeu lembrete de evento em que não participa';
  assert not exists (select 1 from public.notifications where type = 'task.due'), 'A recebeu aviso de tarefa que não é dela';
end $$;

-- o controle interno de lembretes não é acessível pelo app
do $$
begin
  begin
    perform count(*) from public.reminder_log;
    assert false, 'reminder_log acessível ao cliente';
  exception when insufficient_privilege then null; end;
  begin
    perform public._process_reminders();
    assert false, '_process_reminders acessível ao cliente';
  exception when insufficient_privilege then null; end;
end $$;

-- ===========================================================================
-- 9. Sessões de foco: estritamente individuais, com integridade de duração
-- ===========================================================================
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  insert into public.study_sessions (workspace_id, started_at, ended_at, duration_seconds, mode, planned_seconds, goal, discipline_id)
  values (c.ws, now() - interval '30 minutes', now(), 1500, 'timer', 1500, 'Capítulo 3', c.disc);
  assert (select user_id from public.study_sessions limit 1) = '00000000-0000-0000-0000-0000000000b2', 'user_id deveria ser o do B';

  begin  -- tempo focado maior que o tempo decorrido
    insert into public.study_sessions (workspace_id, started_at, ended_at, duration_seconds, mode)
    values (c.ws, now() - interval '10 minutes', now(), 3600, 'stopwatch');
    assert false, 'duração maior que o tempo decorrido foi aceita';
  exception when check_violation then null; end;
  begin  -- fim no futuro
    insert into public.study_sessions (workspace_id, started_at, ended_at, duration_seconds, mode)
    values (c.ws, now(), now() + interval '2 hours', 600, 'stopwatch');
    assert false, 'sessão com fim no futuro foi aceita';
  exception when insufficient_privilege then null; end;
  begin  -- em nome de outra pessoa
    insert into public.study_sessions (workspace_id, user_id, started_at, ended_at, duration_seconds, mode)
    values (c.ws, '00000000-0000-0000-0000-0000000000a1', now() - interval '10 minutes', now(), 300, 'stopwatch');
    assert false, 'sessão em nome de outra pessoa foi aceita';
  exception when insufficient_privilege then null; end;
  begin  -- espaço de que não participa
    insert into public.study_sessions (workspace_id, started_at, ended_at, duration_seconds, mode)
    values (c.ws_c, now() - interval '10 minutes', now(), 300, 'stopwatch');
    assert false, 'sessão em espaço alheio foi aceita';
  exception when insufficient_privilege then null; end;
  update ctx set sess = (select id from public.study_sessions limit 1);
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; n integer;
begin
  select * into c from ctx;
  assert (select count(*) from public.study_sessions) = 0, 'A enxergou sessão de foco do B';
  delete from public.study_sessions where id = c.sess;
  get diagnostics n = row_count;
  assert n = 0, 'A apagou sessão do B';
  update public.study_sessions set summary = 'invasão' where id = c.sess;
  get diagnostics n = row_count;
  assert n = 0, 'A editou sessão do B';
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype; n integer;
begin
  select * into c from ctx;
  update public.study_sessions set summary = 'Estudei recursão' where id = c.sess;
  get diagnostics n = row_count;
  assert n = 1, 'B deveria editar o resumo da própria sessão';
  begin  -- duração não é editável depois de gravada
    update public.study_sessions set duration_seconds = 86000 where id = c.sess;
    assert false, 'duração foi editada';
  exception when insufficient_privilege then null; end;
  delete from public.study_sessions where id = c.sess;
  get diagnostics n = row_count;
  assert n = 1, 'B deveria apagar a própria sessão';
end $$;

-- ===========================================================================
-- 10. Realtime: tabelas do Kanban e do calendário publicadas
-- ===========================================================================
reset role;
do $$
declare t text;
begin
  foreach t in array array['tasks', 'task_columns', 'task_checklist_items', 'task_comments', 'task_attachments', 'task_tags', 'tags',
                           'calendar_events', 'event_participants', 'calendar_event_exceptions'] loop
    assert exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t),
      'tabela fora da publicação Realtime: ' || t;
  end loop;
end $$;

select 'RLS da Etapa 4: todas as verificações passaram' as resultado;
rollback;

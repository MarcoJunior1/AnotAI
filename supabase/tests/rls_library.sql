-- AnotAI · Teste de RLS da Etapa 2 (biblioteca, documentos, materiais, storage)
-- Pré-requisito: migrations 0100, 0200 e 0300 aplicadas.
-- Roda numa transação e termina em ROLLBACK. Se algo falhar, o script para com mensagem clara.
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'c@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

set local role authenticated;

-- A cria o espaço 1 e a hierarquia completa; B é convidado e entra
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
create temp table ctx (ws uuid, ws2 uuid, course uuid, disc uuid, unit uuid, lesson uuid, doc uuid, mat uuid, tok uuid);
grant all on ctx to authenticated;
insert into ctx (ws, ws2) select public.create_workspace('Espaço 1'), public.create_workspace('Espaço 2 (de A)');

with ins as (
  insert into public.courses (workspace_id, title, created_by) select ws, 'Curso 1', '00000000-0000-0000-0000-0000000000c3' from ctx returning id)
update ctx set course = (select id from ins);
with ins as (
  insert into public.disciplines (workspace_id, course_id, title) select ws, course, 'Disciplina 1' from ctx returning id)
update ctx set disc = (select id from ins);
with ins as (
  insert into public.units (workspace_id, discipline_id, title) select ws, disc, 'Unidade 1' from ctx returning id)
update ctx set unit = (select id from ins);
with ins as (
  insert into public.lessons (workspace_id, unit_id, title) select ws, unit, 'Aula 1' from ctx returning id)
update ctx set lesson = (select id from ins);
with ins as (
  insert into public.documents (workspace_id, lesson_id, title) select ws, lesson, 'Notas' from ctx returning id)
update ctx set doc = (select id from ins);
with ins as (
  insert into public.materials (workspace_id, lesson_id, kind, title, url)
  select ws, lesson, 'link', 'Site', 'https://exemplo.dev' from ctx returning id)
update ctx set mat = (select id from ins);

do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  -- created_by não pode ser forjado: o trigger usa auth.uid()
  assert (select created_by from public.courses where id = c.course) = '00000000-0000-0000-0000-0000000000a1',
    'created_by foi forjado pelo cliente';
  -- criação gerou atividade automática
  assert exists (select 1 from public.activity_logs where action = 'course.created' and entity_id = c.course),
    'criação do curso não foi registrada';
  -- posições automáticas: inserções na mesma transação não empatam
  insert into public.courses (workspace_id, title) values (c.ws, 'P2'), (c.ws, 'P3');
  assert (select count(distinct position) from public.courses where workspace_id = c.ws) = 3, 'posições empataram';
  assert (select position from public.courses where title = 'P3') > (select position from public.courses where title = 'P2'), 'ordem de posição incorreta';
  delete from public.courses where title in ('P2', 'P3');
  -- composta: unidade não pode apontar para disciplina de outro espaço
  begin
    insert into public.units (workspace_id, discipline_id, title) values (c.ws2, c.disc, 'Cruzada');
    raise exception 'unidade cruzou espaços';
  exception when foreign_key_violation then null;
  end;
  -- arquivo precisa estar na pasta do próprio espaço
  begin
    insert into public.materials (workspace_id, lesson_id, kind, title, storage_path)
    values (c.ws, c.lesson, 'file', 'x.pdf', c.ws2::text || '/x.pdf');
    raise exception 'material apontou para pasta de outro espaço';
  exception when check_violation then null;
  end;
  -- aula e disciplina ao mesmo tempo não é permitido em documento
  begin
    insert into public.documents (workspace_id, lesson_id, discipline_id) values (c.ws, c.lesson, c.disc);
    raise exception 'documento ligado a aula e disciplina ao mesmo tempo';
  exception when check_violation then null;
  end;
end $$;

-- A convida B; B aceita
insert into public.invitations (workspace_id, email, invited_by)
select ws, 'b@test.dev', '00000000-0000-0000-0000-0000000000a1' from ctx;
update ctx set tok = (select token from public.invitations limit 1);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
select public.accept_invitation((select tok from ctx));

do $$
declare c ctx%rowtype; v integer;
begin
  select * into c from ctx;
  -- B (membro) lê e edita tudo do espaço
  assert (select count(*) from public.courses where workspace_id = c.ws) >= 1, 'B deveria ver o curso';
  assert (select count(*) from public.lessons where workspace_id = c.ws) = 1, 'B deveria ver a aula';
  update public.courses set title = 'Curso 1 (editado por B)' where id = c.course;
  assert (select updated_by from public.courses where id = c.course) = '00000000-0000-0000-0000-0000000000b2',
    'updated_by deveria ser B';
  assert (select created_by from public.courses where id = c.course) = '00000000-0000-0000-0000-0000000000a1',
    'created_by original deveria ser preservado';
  -- B NÃO enxerga o espaço 2 de A
  assert (select count(*) from public.workspaces where id = c.ws2) = 0, 'B não deveria ver o espaço 2';

  -- concorrência: salvar com versão correta funciona; versão antiga é rejeitada
  v := public.save_document(c.doc, 1, 'Notas v2', '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb, 'texto');
  assert v = 2, 'versão deveria ir para 2';
  begin
    perform public.save_document(c.doc, 1, 'Notas velhas', '{"type":"doc","content":[]}'::jsonb, 'x');
    raise exception 'salvamento com versão antiga foi aceito';
  exception when others then
    if sqlerrm like 'salvamento com versão%' then raise; end if;
    assert sqlerrm = 'conflict', 'erro inesperado: ' || sqlerrm;
  end;
  -- autosave não gera ruído no feed
  assert (select count(*) from public.activity_logs where action like 'document.%' and entity_id = c.doc) = 1,
    'apenas document.created deveria constar';

  -- membro comum não apaga definitivamente
  delete from public.lessons where id = c.lesson;
  assert exists (select 1 from public.lessons where id = c.lesson), 'membro comum conseguiu excluir definitivamente';
  -- exclusão lógica funciona e é registrada
  update public.lessons set deleted_at = now() where id = c.lesson;
  assert exists (select 1 from public.activity_logs where action = 'lesson.deleted' and entity_id = c.lesson),
    'exclusão lógica não foi registrada';
  update public.lessons set deleted_at = null where id = c.lesson;

  -- conclusão individual
  insert into public.lesson_completions (lesson_id, user_id, workspace_id)
  values (c.lesson, '00000000-0000-0000-0000-0000000000b2', c.ws);
  begin
    insert into public.lesson_completions (lesson_id, user_id, workspace_id)
    values (c.lesson, '00000000-0000-0000-0000-0000000000a1', c.ws);
    raise exception 'B marcou conclusão em nome de A';
  exception when insufficient_privilege or others then
    if sqlerrm like 'B marcou%' then raise; end if;
  end;
end $$;

-- A não vê a conclusão de B (progresso individual)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$ begin
  assert (select count(*) from public.lesson_completions) = 0, 'A não deveria ver a conclusão de B';
end $$;

-- C (de fora) não vê nada e não escreve em nada
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert (select count(*) from public.courses) = 0, 'C viu cursos';
  assert (select count(*) from public.disciplines) = 0, 'C viu disciplinas';
  assert (select count(*) from public.units) = 0, 'C viu unidades';
  assert (select count(*) from public.lessons) = 0, 'C viu aulas';
  assert (select count(*) from public.documents) = 0, 'C viu documentos';
  assert (select count(*) from public.materials) = 0, 'C viu materiais';
  begin
    insert into public.courses (workspace_id, title) values (c.ws, 'invasor');
    raise exception 'C criou curso no espaço de A';
  exception when insufficient_privilege or check_violation then null;
  end;
  update public.documents set title = 'hack' where id = c.doc;
  assert not exists (select 1 from public.documents where title = 'hack'), 'C editou documento de A';
  begin
    perform public.save_document(c.doc, 2, 'hack', '{}'::jsonb, 'hack');
    raise exception 'C salvou documento de A';
  exception when others then
    if sqlerrm like 'C salvou%' then raise; end if;
  end;
end $$;

-- Storage: membro grava na pasta do espaço; de fora e pasta alheia são bloqueados
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  begin
    insert into storage.objects (bucket_id, name) values ('materials', c.ws::text || '/x/arquivo.pdf');
    raise exception 'C gravou no storage do espaço de A';
  exception when insufficient_privilege or others then
    if sqlerrm like 'C gravou%' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
do $$
declare c ctx%rowtype;
begin
  select * into c from ctx;
  assert not exists (select 1 from public.documents where title = 'hack'), 'C editou documento de A';
  insert into storage.objects (bucket_id, name) values ('materials', c.ws::text || '/x/arquivo.pdf');
  assert (select count(*) from storage.objects where bucket_id = 'materials') = 1, 'B deveria ver o objeto do próprio espaço';
  begin
    insert into storage.objects (bucket_id, name) values ('materials', c.ws2::text || '/x/arquivo.pdf');
    raise exception 'B gravou na pasta do espaço 2 (sem ser membro)';
  exception when insufficient_privilege or others then
    if sqlerrm like 'B gravou%' then raise; end if;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('materials', 'nao-e-uuid/arquivo.pdf');
    raise exception 'pasta que não é UUID foi aceita';
  exception when insufficient_privilege or others then
    if sqlerrm like 'pasta que%' then raise; end if;
  end;
end $$;

select 'RLS da Etapa 2: todas as verificações passaram' as resultado;
rollback;

-- AnotAI · Teste de RLS da Etapa 1
-- Cole no SQL Editor do Supabase e execute. Tudo roda numa transação e termina em ROLLBACK
-- (nenhum dado é mantido). Se qualquer verificação falhar, o script para com uma mensagem clara.
begin;

insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b2', 'b@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'c@test.dev', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

set local role authenticated;

-- A cria um espaço
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
create temp table ctx as select public.create_workspace('Espaço A') as ws;
grant all on ctx to authenticated;

do $$ begin
  assert (select count(*) from public.workspaces) = 1, 'A deveria ver seu espaço';
end $$;

-- C (de fora) não enxerga nada
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$
declare ws uuid := (select ws from ctx);
begin
  assert (select count(*) from public.workspaces) = 0, 'C não pode ver espaços de terceiros';
  assert (select count(*) from public.workspace_members) = 0, 'C não pode ver membros';
  assert (select count(*) from public.activity_logs) = 0, 'C não pode ver atividades';
  assert (select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') = 0, 'C não pode ver perfil de A';
  begin
    insert into public.invitations (workspace_id, email, invited_by)
    values (ws, 'x@test.dev', '00000000-0000-0000-0000-0000000000c3');
    raise exception 'C conseguiu criar convite no espaço de A';
  exception when insufficient_privilege or check_violation then null;
  end;
  begin
    perform public.log_activity(ws, 'x', 'x');
    raise exception 'C conseguiu registrar atividade no espaço de A';
  exception when others then
    if sqlerrm like 'C conseguiu%' then raise; end if;
  end;
end $$;

-- A convida B; B aceita
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
insert into public.invitations (workspace_id, email, invited_by)
select ws, 'b@test.dev', '00000000-0000-0000-0000-0000000000a1' from ctx;
create temp table inv as select token from public.invitations limit 1;
grant all on inv to authenticated;

-- C não consegue usar o convite de B
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c3","email":"c@test.dev","role":"authenticated"}', true);
do $$ begin
  begin
    perform public.accept_invitation((select token from inv));
    raise exception 'C aceitou convite destinado a B';
  exception when others then
    if sqlerrm like 'C aceitou%' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"b@test.dev","role":"authenticated"}', true);
select public.accept_invitation((select token from inv));
do $$ begin
  assert (select count(*) from public.workspaces) = 1, 'B deveria ver o espaço após aceitar';
  assert (select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') = 1, 'B deveria ver o perfil de A';
  assert (select count(*) from public.invitations) = 0, 'Membro comum não vê convites';
end $$;

-- Proteção do último proprietário
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"a@test.dev","role":"authenticated"}', true);
do $$ begin
  begin
    delete from public.workspace_members where user_id = '00000000-0000-0000-0000-0000000000a1';
    raise exception 'O último proprietário foi removido';
  exception when others then
    if sqlerrm like 'O último%' then raise; end if;
  end;
end $$;

select 'RLS da Etapa 1: todas as verificações passaram' as resultado;
rollback;

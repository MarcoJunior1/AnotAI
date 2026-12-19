-- AnotAI · Etapa 2 · Biblioteca, documentos e materiais
-- Cursos, disciplinas, unidades, aulas, anotações (documentos), materiais e progresso individual.
--
-- Decisões:
--  * Exclusão lógica (deleted_at). A política de SELECT NÃO filtra deleted_at: com RLS, filtrar na
--    política faz o UPDATE de exclusão lógica falhar ("new row violates row-level security policy").
--    O filtro `deleted_at is null` é feito nas consultas do app.
--  * created_by / updated_by são preenchidos por trigger (não confiáveis vindo do cliente).
--  * Chaves estrangeiras compostas (id, workspace_id) impedem ligar itens de espaços diferentes.
--  * position é double precision, calculada por trigger (último + 1024). Reordenar = média entre
--    vizinhos; o app renumera a lista só quando a diferença ficar pequena demais.
--  * Progresso de aulas é individual (lesson_completions).

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.course_status as enum ('planned', 'in_progress', 'paused', 'completed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.material_kind as enum ('file', 'link', 'youtube');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Trigger genérico de auditoria de autoria + registro de atividade
-- ---------------------------------------------------------------------------
create or replace function public.stamp_authorship()
returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if uid is not null then new.created_by := uid; new.updated_by := uid; end if;
  else
    new.created_by := old.created_by;        -- autoria original é imutável
    new.workspace_id := old.workspace_id;    -- itens não mudam de espaço
    if uid is not null then new.updated_by := uid; end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- tg_argv[0] = tipo da entidade (ex.: 'course'); tg_argv[1] = coluna com o título
create or replace function public.log_entity_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text := tg_argv[0];
  col text := tg_argv[1];
  title text := to_jsonb(new) ->> col;
  act text;
begin
  if tg_op = 'INSERT' then
    act := kind || '.created';
  elsif old.deleted_at is null and new.deleted_at is not null then
    act := kind || '.deleted';
  elsif old.deleted_at is not null and new.deleted_at is null then
    act := kind || '.restored';
  else
    return new;  -- edições comuns (inclusive autosave) não poluem o feed
  end if;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (new.workspace_id, (select auth.uid()), act, kind, new.id, jsonb_build_object('title', title));
  return new;
end $$;

-- Posição automática: fim da lista de irmãos (mesmo espaço e mesmo pai)
-- tg_argv[0] = coluna do pai ('' = sem pai, só o espaço)
create or replace function public.assign_position()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  parent_col text := coalesce(tg_argv[0], '');
  parent_val uuid;
  last_pos double precision;
begin
  if new.position is not null then return new; end if;
  if parent_col <> '' then parent_val := (to_jsonb(new) ->> parent_col)::uuid; end if;
  execute format(
    'select coalesce(max(position), 0) from public.%I where workspace_id = $1 and deleted_at is null %s',
    tg_table_name,
    case when parent_col = '' then '' else format('and %I is not distinct from $2', parent_col) end
  ) into last_pos using new.workspace_id, parent_val;
  new.position := last_pos + 1024;
  return new;
end $$;

-- ---------------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text check (char_length(description) <= 2000),
  category text check (char_length(category) <= 80),
  provider text check (char_length(provider) <= 120),
  external_url text check (external_url ~* '^https?://'),
  cover_url text,
  start_date date,
  target_end_date date,
  status public.course_status not null default 'planned',
  position double precision not null,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check (target_end_date is null or start_date is null or target_end_date >= start_date)
);
create index if not exists courses_ws_idx on public.courses (workspace_id, position) where deleted_at is null;

-- course_id nulo = disciplina independente
create table if not exists public.disciplines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  course_id uuid,
  title text not null check (char_length(title) between 1 and 160),
  description text check (char_length(description) <= 2000),
  position double precision not null,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (course_id, workspace_id) references public.courses (id, workspace_id) on delete cascade
);
create index if not exists disciplines_ws_idx on public.disciplines (workspace_id, position) where deleted_at is null;
create index if not exists disciplines_course_idx on public.disciplines (course_id, position) where deleted_at is null;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  discipline_id uuid not null,
  title text not null check (char_length(title) between 1 and 160),
  position double precision not null,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade
);
create index if not exists units_discipline_idx on public.units (discipline_id, position) where deleted_at is null;

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  unit_id uuid not null,
  title text not null check (char_length(title) between 1 and 160),
  description text check (char_length(description) <= 2000),
  position double precision not null,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (unit_id, workspace_id) references public.units (id, workspace_id) on delete cascade
);
create index if not exists lessons_unit_idx on public.lessons (unit_id, position) where deleted_at is null;

-- Conclusão de aula: individual
create table if not exists public.lesson_completions (
  lesson_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null,
  completed_at timestamptz not null default now(),
  primary key (lesson_id, user_id),
  foreign key (lesson_id, workspace_id) references public.lessons (id, workspace_id) on delete cascade
);
create index if not exists lesson_completions_user_idx on public.lesson_completions (user_id, workspace_id);

-- Anotações. Pertencem a uma aula OU a uma disciplina (ou a nenhuma: página solta do espaço).
-- content = JSON do Tiptap; content_text = texto simples (busca/IA); version = controle de concorrência.
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lesson_id uuid,
  discipline_id uuid,
  title text not null default 'Sem título' check (char_length(title) between 1 and 160),
  content jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb,
  content_text text not null default '',
  version integer not null default 1,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check (not (lesson_id is not null and discipline_id is not null)),
  foreign key (lesson_id, workspace_id) references public.lessons (id, workspace_id) on delete cascade,
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade
);
create index if not exists documents_lesson_idx on public.documents (lesson_id) where deleted_at is null;
create index if not exists documents_discipline_idx on public.documents (discipline_id) where deleted_at is null;
create index if not exists documents_ws_updated_idx on public.documents (workspace_id, updated_at desc) where deleted_at is null;

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lesson_id uuid,
  discipline_id uuid,
  kind public.material_kind not null,
  title text not null check (char_length(title) between 1 and 200),
  url text check (url ~* '^https?://'),
  storage_path text,
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  metadata jsonb not null default '{}'::jsonb,   -- youtube: video_id, channel, thumbnail_url
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (not (lesson_id is not null and discipline_id is not null)),
  check (
    (kind = 'file' and storage_path is not null and url is null)
    or (kind in ('link', 'youtube') and url is not null and storage_path is null)
  ),
  -- o arquivo precisa estar dentro da pasta do próprio espaço
  check (storage_path is null or storage_path like workspace_id::text || '/%'),
  foreign key (lesson_id, workspace_id) references public.lessons (id, workspace_id) on delete cascade,
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete cascade
);
create index if not exists materials_lesson_idx on public.materials (lesson_id) where deleted_at is null;
create index if not exists materials_discipline_idx on public.materials (discipline_id) where deleted_at is null;
create index if not exists materials_ws_idx on public.materials (workspace_id, created_at desc) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger courses_stamp before insert or update on public.courses
  for each row execute function public.stamp_authorship();
create trigger disciplines_stamp before insert or update on public.disciplines
  for each row execute function public.stamp_authorship();
create trigger units_stamp before insert or update on public.units
  for each row execute function public.stamp_authorship();
create trigger lessons_stamp before insert or update on public.lessons
  for each row execute function public.stamp_authorship();
create trigger documents_stamp before insert or update on public.documents
  for each row execute function public.stamp_authorship();
create trigger materials_stamp before insert or update on public.materials
  for each row execute function public.stamp_authorship();

create trigger courses_position before insert on public.courses
  for each row execute function public.assign_position('');
create trigger disciplines_position before insert on public.disciplines
  for each row execute function public.assign_position('course_id');
create trigger units_position before insert on public.units
  for each row execute function public.assign_position('discipline_id');
create trigger lessons_position before insert on public.lessons
  for each row execute function public.assign_position('unit_id');

create trigger courses_activity after insert or update on public.courses
  for each row execute function public.log_entity_activity('course', 'title');
create trigger disciplines_activity after insert or update on public.disciplines
  for each row execute function public.log_entity_activity('discipline', 'title');
create trigger units_activity after insert or update on public.units
  for each row execute function public.log_entity_activity('unit', 'title');
create trigger lessons_activity after insert or update on public.lessons
  for each row execute function public.log_entity_activity('lesson', 'title');
create trigger documents_activity after insert or update on public.documents
  for each row execute function public.log_entity_activity('document', 'title');
create trigger materials_activity after insert or update on public.materials
  for each row execute function public.log_entity_activity('material', 'title');

-- ---------------------------------------------------------------------------
-- Salvamento de documento com controle de concorrência otimista
-- Evita que um salvamento antigo sobrescreva silenciosamente outro mais novo.
-- (A edição simultânea em tempo real entra na Etapa 3.)
-- ---------------------------------------------------------------------------
create or replace function public.save_document(
  p_id uuid, p_expected_version integer, p_title text, p_content jsonb, p_text text
) returns integer language plpgsql security invoker set search_path = '' as $$
declare new_version integer;
begin
  update public.documents
     set title = left(coalesce(nullif(trim(p_title), ''), 'Sem título'), 160),
         content = p_content,
         content_text = left(coalesce(p_text, ''), 500000),
         version = version + 1
   where id = p_id and version = p_expected_version and deleted_at is null
  returning version into new_version;

  if new_version is null then
    raise exception 'conflict' using errcode = 'P0001',
      hint = 'O documento foi alterado por outra pessoa ou removido.';
  end if;
  return new_version;
end $$;

revoke all on function public.save_document(uuid, integer, text, jsonb, text) from public, anon;
grant execute on function public.save_document(uuid, integer, text, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: membros do espaço leem e editam; exclusão física só via exclusão lógica (UPDATE)
-- ---------------------------------------------------------------------------
alter table public.courses enable row level security;
alter table public.disciplines enable row level security;
alter table public.units enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_completions enable row level security;
alter table public.documents enable row level security;
alter table public.materials enable row level security;

do $$
declare t text;
begin
  foreach t in array array['courses', 'disciplines', 'units', 'lessons', 'documents', 'materials'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_workspace_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_workspace_member(workspace_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))', t || '_update', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

-- Reordenação de itens usa UPDATE; exclusão definitiva fica restrita a owner/admin
create policy courses_delete on public.courses for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy disciplines_delete on public.disciplines for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy units_delete on public.units for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy lessons_delete on public.lessons for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy documents_delete on public.documents for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy materials_delete on public.materials for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
grant delete on public.courses, public.disciplines, public.units, public.lessons,
  public.documents, public.materials to authenticated;

-- Conclusões: cada pessoa vê e altera somente as próprias
create policy completions_select on public.lesson_completions for select to authenticated
  using (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy completions_insert on public.lesson_completions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy completions_delete on public.lesson_completions for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.lesson_completions to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: bucket privado de materiais. Caminho = <workspace_id>/<aula-ou-disciplina>/<arquivo>
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'materials', 'materials', false, 26214400,  -- 25 MB
  array[
    'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'text/plain', 'text/markdown', 'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A primeira pasta precisa ser um UUID de espaço do qual a pessoa é membro
create or replace function public.storage_workspace_ok(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare ws uuid;
begin
  begin
    ws := ((storage.foldername(object_name))[1])::uuid;
  exception when others then
    return false;
  end;
  return public.is_workspace_member(ws);
end $$;
revoke all on function public.storage_workspace_ok(text) from public, anon;
grant execute on function public.storage_workspace_ok(text) to authenticated;

create policy materials_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'materials' and public.storage_workspace_ok(name));
create policy materials_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'materials' and public.storage_workspace_ok(name));
create policy materials_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'materials' and public.storage_workspace_ok(name));

-- AnotAI · Etapa 4 · Produtividade
-- Kanban/tarefas, calendário compartilhado, chamadas de estudo, sessões de foco e lembretes.
--
-- Decisões:
--  * Colunas do Kanban são linhas (task_columns) criadas por trigger em cada espaço novo e retroativamente
--    nos espaços existentes. `kind` dá o significado da coluna (ex.: 'done' preenche completed_at).
--  * Tarefa tem UM responsável (assignee_id), que precisa ser membro do espaço. A hierarquia curso →
--    disciplina → aula é derivada por trigger a partir do vínculo mais específico informado.
--  * Posição de tarefa/checklist = ordenação fracionária (assign_position da Etapa 2).
--  * Eventos guardam instante em UTC (starts_at/ends_at) + o fuso em que foram criados (timezone). A
--    recorrência é calculada no horário de parede desse fuso (21h continua 21h mesmo que o fuso mude o
--    deslocamento). O ÚNICO lugar que expande recorrências é calendar_occurrences(): telas, conflitos e
--    lembretes usam a mesma função, então não há duas implementações para divergirem.
--  * Recorrência: diária, semanal (dias da semana) ou mensal (mesmo dia do mês; meses sem esse dia são
--    pulados). Uma ocorrência pode ser cancelada isoladamente (calendar_event_exceptions); editar uma
--    ocorrência isolada não é suportado (edita-se a série).
--  * Lembretes: a função _process_reminders() gera notificações internas (sem duplicar, via reminder_log).
--    O app chama process_my_reminders() enquanto está aberto; para lembretes com o app fechado, agende
--    _process_reminders() com pg_cron (ver README). Não há push do navegador nem e-mail.
--  * Sessões de foco são estritamente individuais (RLS por user_id).
--  * Exclusão lógica (deleted_at) como nas etapas anteriores; o filtro `deleted_at is null` fica nas consultas.

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.event_type as enum ('study_call', 'solo_session', 'review', 'deadline', 'class', 'custom');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.event_status as enum ('scheduled', 'cancelled');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Kanban: colunas
-- ---------------------------------------------------------------------------
create table if not exists public.task_columns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  kind text check (kind in ('inbox', 'todo', 'doing', 'review', 'done')),
  position double precision not null,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index if not exists task_columns_kind_unique on public.task_columns (workspace_id, kind) where kind is not null;
create index if not exists task_columns_ws_idx on public.task_columns (workspace_id, position);

create or replace function public.seed_task_columns(p_workspace uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.task_columns (workspace_id, name, kind, position)
  select p_workspace, v.name, v.kind, v.pos
  from (values
    ('Caixa de entrada', 'inbox', 1024), ('A fazer', 'todo', 2048), ('Em andamento', 'doing', 3072),
    ('Em revisão', 'review', 4096), ('Concluído', 'done', 5120)
  ) as v (name, kind, pos)
  where not exists (select 1 from public.task_columns c where c.workspace_id = p_workspace and c.kind = v.kind);
$$;
revoke all on function public.seed_task_columns(uuid) from public, anon, authenticated;

create or replace function public.workspaces_seed_columns()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_task_columns(new.id);
  return new;
end $$;
drop trigger if exists workspaces_seed_columns on public.workspaces;
create trigger workspaces_seed_columns after insert on public.workspaces
  for each row execute function public.workspaces_seed_columns();

-- espaços que já existiam
select public.seed_task_columns(id) from public.workspaces;

-- ---------------------------------------------------------------------------
-- Etiquetas (compartilhadas; documentos usarão a mesma tabela)
-- ---------------------------------------------------------------------------
create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  color text not null default 'violet' check (color in ('violet', 'blue', 'green', 'amber', 'red', 'pink', 'gray')),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index if not exists tags_name_unique on public.tags (workspace_id, lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- Tarefas
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  column_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (char_length(description) <= 10000),
  priority public.task_priority not null default 'medium',
  due_date date,
  assignee_id uuid references auth.users (id) on delete set null,
  course_id uuid,
  discipline_id uuid,
  lesson_id uuid,
  position double precision not null,
  completed_at timestamptz,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  foreign key (column_id, workspace_id) references public.task_columns (id, workspace_id),
  foreign key (course_id, workspace_id) references public.courses (id, workspace_id) on delete set null (course_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete set null (discipline_id),
  foreign key (lesson_id, workspace_id) references public.lessons (id, workspace_id) on delete set null (lesson_id)
);
create index if not exists tasks_column_idx on public.tasks (column_id, position) where deleted_at is null;
create index if not exists tasks_ws_idx on public.tasks (workspace_id, updated_at desc) where deleted_at is null;
create index if not exists tasks_assignee_idx on public.tasks (assignee_id, due_date) where deleted_at is null and completed_at is null;
create index if not exists tasks_discipline_idx on public.tasks (discipline_id) where deleted_at is null;

create table if not exists public.task_tags (
  task_id uuid not null,
  tag_id uuid not null,
  workspace_id uuid not null,
  primary key (task_id, tag_id),
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade,
  foreign key (tag_id, workspace_id) references public.tags (id, workspace_id) on delete cascade
);
create index if not exists task_tags_tag_idx on public.task_tags (tag_id);

create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  text text not null check (char_length(btrim(text)) between 1 and 300),
  done boolean not null default false,
  position double precision not null,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade
);
create index if not exists task_checklist_task_idx on public.task_checklist_items (task_id, position) where deleted_at is null;

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade
);
create index if not exists task_comments_task_idx on public.task_comments (task_id, created_at) where deleted_at is null;

-- Anexos: o arquivo fica no bucket privado 'materials' em <workspace>/tasks/<tarefa>/<arquivo>
create table if not exists public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  name text not null check (char_length(name) between 1 and 200),
  storage_path text not null check (storage_path like workspace_id::text || '/%'),
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (task_id, workspace_id) references public.tasks (id, workspace_id) on delete cascade
);
create index if not exists task_attachments_task_idx on public.task_attachments (task_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Calendário
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text check (char_length(description) <= 4000),
  notes text check (char_length(notes) <= 4000),
  type public.event_type not null default 'study_call',
  status public.event_status not null default 'scheduled',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'America/Sao_Paulo',
  meeting_url text check (meeting_url ~* '^https?://\S+$' and char_length(meeting_url) <= 500),
  course_id uuid,
  discipline_id uuid,
  unit_id uuid,
  reminders integer[] not null default '{30}'
    check (cardinality(reminders) <= 5 and reminders <@ array[0, 5, 10, 15, 30, 60, 120, 1440, 2880]),
  recurrence_freq text check (recurrence_freq in ('daily', 'weekly', 'monthly')),
  recurrence_interval integer not null default 1 check (recurrence_interval between 1 and 60),
  recurrence_weekdays smallint[] check (recurrence_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[] and cardinality(recurrence_weekdays) between 1 and 7),
  recurrence_until date,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, workspace_id),
  check (ends_at >= starts_at),
  check (ends_at - starts_at <= interval '7 days'),
  check (recurrence_freq is null or ends_at - starts_at <= interval '24 hours'),
  check (recurrence_freq is not null or (recurrence_until is null and recurrence_weekdays is null)),
  check (recurrence_freq = 'weekly' or recurrence_weekdays is null),
  foreign key (course_id, workspace_id) references public.courses (id, workspace_id) on delete set null (course_id),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete set null (discipline_id),
  foreign key (unit_id, workspace_id) references public.units (id, workspace_id) on delete set null (unit_id)
);
create index if not exists calendar_events_ws_idx on public.calendar_events (workspace_id, starts_at) where deleted_at is null;

create table if not exists public.event_participants (
  event_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id),
  foreign key (event_id, workspace_id) references public.calendar_events (id, workspace_id) on delete cascade
);
create index if not exists event_participants_user_idx on public.event_participants (user_id);

-- Ocorrências canceladas de uma série
create table if not exists public.calendar_event_exceptions (
  event_id uuid not null,
  original_date date not null,
  workspace_id uuid not null,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (event_id, original_date),
  foreign key (event_id, workspace_id) references public.calendar_events (id, workspace_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Sessões de foco (individuais)
-- ---------------------------------------------------------------------------
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_seconds integer not null check (duration_seconds between 0 and 86400),
  mode text not null check (mode in ('timer', 'stopwatch')),
  planned_seconds integer check (planned_seconds between 60 and 86400),
  goal text check (char_length(goal) <= 300),
  summary text check (char_length(summary) <= 4000),
  quick_notes text check (char_length(quick_notes) <= 20000),
  discipline_id uuid,
  lesson_id uuid,
  document_id uuid,
  created_at timestamptz not null default now(),
  check (ended_at >= started_at),
  -- o tempo focado nunca passa do tempo decorrido (2 s de tolerância para arredondamento)
  check (duration_seconds <= extract(epoch from (ended_at - started_at)) + 2),
  foreign key (discipline_id, workspace_id) references public.disciplines (id, workspace_id) on delete set null (discipline_id),
  foreign key (lesson_id, workspace_id) references public.lessons (id, workspace_id) on delete set null (lesson_id),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete set null (document_id)
);
create index if not exists study_sessions_user_idx on public.study_sessions (user_id, started_at desc);

-- Controle interno dos lembretes já enviados (sem acesso pelo app)
create table if not exists public.reminder_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  entity_id uuid not null,
  occurrence_at timestamptz not null,
  offset_minutes integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, entity_id, occurrence_at, offset_minutes)
);

-- ---------------------------------------------------------------------------
-- Triggers: tarefas
-- ---------------------------------------------------------------------------
-- Regras que não dependem do cliente: responsável é membro; hierarquia derivada; concluída = coluna 'done'.
create or replace function public.guard_task()
returns trigger language plpgsql security definer set search_path = '' as $$
declare k text; d uuid; c uuid;
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id
  ) then
    raise exception 'O responsável precisa ser membro do espaço';
  end if;

  if new.lesson_id is not null then
    select u.discipline_id into d
    from public.lessons l join public.units u on u.id = l.unit_id
    where l.id = new.lesson_id;
    new.discipline_id := d;
  end if;
  if new.discipline_id is not null then
    select di.course_id into c from public.disciplines di where di.id = new.discipline_id;
    new.course_id := c;
  end if;

  select kind into k from public.task_columns where id = new.column_id;
  if tg_op = 'INSERT' then
    if k = 'done' then new.completed_at := now(); else new.completed_at := null; end if;
  elsif new.column_id is distinct from old.column_id then
    new.completed_at := case when k = 'done' then now() else null end;
  else
    new.completed_at := old.completed_at;
  end if;
  return new;
end $$;

create trigger tasks_stamp before insert or update on public.tasks
  for each row execute function public.stamp_authorship();
create trigger tasks_position before insert on public.tasks
  for each row execute function public.assign_position('column_id');
create trigger tasks_zguard before insert or update on public.tasks
  for each row execute function public.guard_task();
create trigger tasks_activity after insert or update on public.tasks
  for each row execute function public.log_entity_activity('task', 'title');

create or replace function public.tasks_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null then
    perform public.notify_users(new.workspace_id, new.created_by, array[new.assignee_id], 'task.assigned', 'task', new.id,
      jsonb_build_object('title', new.title, 'task_id', new.id));
  end if;
  return new;
end $$;
create trigger tasks_after_insert after insert on public.tasks
  for each row execute function public.tasks_after_insert();

create or replace function public.tasks_after_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); old_col text; new_col text; new_kind text;
begin
  if new.deleted_at is null and new.column_id is distinct from old.column_id then
    select name into old_col from public.task_columns where id = old.column_id;
    select name, kind into new_col, new_kind from public.task_columns where id = new.column_id;
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
    values (new.workspace_id, uid, case when new_kind = 'done' then 'task.completed' else 'task.moved' end, 'task', new.id,
            jsonb_build_object('title', new.title, 'from', old_col, 'to', new_col));
  end if;
  if new.deleted_at is null and new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id then
    perform public.notify_users(new.workspace_id, uid, array[new.assignee_id], 'task.assigned', 'task', new.id,
      jsonb_build_object('title', new.title, 'task_id', new.id));
  end if;
  return new;
end $$;
create trigger tasks_after_update after update on public.tasks
  for each row execute function public.tasks_after_update();

create trigger checklist_stamp before insert or update on public.task_checklist_items
  for each row execute function public.stamp_authorship();
create trigger checklist_position before insert on public.task_checklist_items
  for each row execute function public.assign_position('task_id');

create trigger task_comments_stamp before insert or update on public.task_comments
  for each row execute function public.stamp_authorship();

-- Comentário em tarefa: avisa responsável e autor da tarefa (menos quem comentou) e entra no feed
create or replace function public.task_comments_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = new.task_id;
  perform public.notify_users(
    new.workspace_id, new.created_by,
    array(select u from unnest(array[t.assignee_id, t.created_by]) u where u is not null),
    'task.comment', 'task', t.id,
    jsonb_build_object('title', t.title, 'task_id', t.id, 'excerpt', left(new.body, 140))
  );
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (new.workspace_id, new.created_by, 'task.commented', 'task', t.id,
          jsonb_build_object('title', t.title, 'excerpt', left(new.body, 140)));
  return new;
end $$;
create trigger task_comments_after_insert after insert on public.task_comments
  for each row execute function public.task_comments_after_insert();

-- ---------------------------------------------------------------------------
-- Triggers: calendário
-- ---------------------------------------------------------------------------
create or replace function public.guard_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform now() at time zone new.timezone;   -- falha se o fuso não existir
  return new;
end $$;

create trigger calendar_events_stamp before insert or update on public.calendar_events
  for each row execute function public.stamp_authorship();
create trigger calendar_events_zguard before insert or update on public.calendar_events
  for each row execute function public.guard_event();
create trigger calendar_events_activity after insert or update on public.calendar_events
  for each row execute function public.log_entity_activity('event', 'title');

-- Avisa os participantes (menos quem fez a alteração) de cancelamento ou mudança de horário/dados
create or replace function public.calendar_events_after_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); ids uuid[]; payload jsonb; cancelled boolean; changed boolean;
begin
  select coalesce(array_agg(user_id), '{}') into ids from public.event_participants where event_id = new.id;
  payload := jsonb_build_object('title', new.title, 'event_id', new.id, 'starts_at', new.starts_at,
                                'recurring', new.recurrence_freq is not null);

  cancelled := (old.status = 'scheduled' and new.status = 'cancelled')
    or (old.deleted_at is null and new.deleted_at is not null and new.status = 'scheduled'
        and (new.starts_at > now() or new.recurrence_freq is not null));

  if cancelled then
    if new.deleted_at is null then
      insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
      values (new.workspace_id, uid, 'event.cancelled', 'event', new.id, jsonb_build_object('title', new.title));
    end if;
    perform public.notify_users(new.workspace_id, uid, ids, 'event.cancelled', 'event', new.id, payload);
    return new;
  end if;

  changed := new.deleted_at is null and new.status = 'scheduled' and (
    new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
    or new.title is distinct from old.title or new.meeting_url is distinct from old.meeting_url
    or new.timezone is distinct from old.timezone or new.status is distinct from old.status
    or new.recurrence_freq is distinct from old.recurrence_freq
    or new.recurrence_interval is distinct from old.recurrence_interval
    or new.recurrence_weekdays is distinct from old.recurrence_weekdays
    or new.recurrence_until is distinct from old.recurrence_until
  );
  if changed then
    perform public.notify_users(new.workspace_id, uid, ids, 'event.updated', 'event', new.id, payload);
  end if;
  return new;
end $$;
create trigger calendar_events_after_update after update on public.calendar_events
  for each row execute function public.calendar_events_after_update();

create or replace function public.guard_event_participant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.user_id) then
    raise exception 'O participante precisa ser membro do espaço';
  end if;
  return new;
end $$;
create trigger event_participants_guard before insert on public.event_participants
  for each row execute function public.guard_event_participant();

create or replace function public.event_participants_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.calendar_events;
begin
  select * into e from public.calendar_events where id = new.event_id;
  perform public.notify_users(new.workspace_id, (select auth.uid()), array[new.user_id], 'event.invited', 'event', e.id,
    jsonb_build_object('title', e.title, 'event_id', e.id, 'starts_at', e.starts_at, 'recurring', e.recurrence_freq is not null));
  return new;
end $$;
create trigger event_participants_after_insert after insert on public.event_participants
  for each row execute function public.event_participants_after_insert();

-- Ocorrência cancelada: avisa participantes e registra no feed
create or replace function public.event_exceptions_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.calendar_events; uid uuid := (select auth.uid()); ids uuid[];
begin
  select * into e from public.calendar_events where id = new.event_id;
  select coalesce(array_agg(user_id), '{}') into ids from public.event_participants where event_id = e.id;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (new.workspace_id, uid, 'event.occurrence_cancelled', 'event', e.id,
          jsonb_build_object('title', e.title, 'date', new.original_date));
  perform public.notify_users(new.workspace_id, uid, ids, 'event.cancelled', 'event', e.id,
    jsonb_build_object('title', e.title, 'event_id', e.id, 'starts_at', e.starts_at, 'occurrence_date', new.original_date));
  return new;
end $$;
create trigger event_exceptions_after_insert after insert on public.calendar_event_exceptions
  for each row execute function public.event_exceptions_after_insert();

-- ---------------------------------------------------------------------------
-- Expansão de eventos em ocorrências (fonte única da recorrência)
-- ---------------------------------------------------------------------------
create or replace function public.calendar_occurrences(
  p_workspace uuid, p_from timestamptz, p_to timestamptz, p_include_cancelled boolean default true
) returns table (
  event_id uuid, title text, type public.event_type, status public.event_status, meeting_url text,
  course_id uuid, discipline_id uuid, unit_id uuid,
  occurrence_start timestamptz, occurrence_end timestamptz, original_date date,
  is_recurring boolean, occurrence_cancelled boolean, participant_ids uuid[]
) language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if p_to - p_from > interval '400 days' then
    raise exception 'Intervalo grande demais';
  end if;

  return query
  with ev as (
    select e.*, (e.starts_at at time zone e.timezone) as ls
    from public.calendar_events e
    where e.workspace_id = p_workspace and e.deleted_at is null
      and (p_include_cancelled or e.status = 'scheduled')
      and e.starts_at < p_to
      and (e.recurrence_freq is not null or e.ends_at > p_from or e.starts_at >= p_from)
      and (e.recurrence_until is null or e.recurrence_until >= ((p_from at time zone e.timezone)::date - 2))
  ),
  days as (
    select e.id as eid, e.ls::date as sd, e.ls::time as st, (e.ends_at - e.starts_at) as dur, e.timezone as tz,
           e.recurrence_freq as freq, e.recurrence_interval as itv, e.recurrence_weekdays as wd, g::date as d
    from ev e
    cross join lateral generate_series(
      greatest(e.ls::date, (p_from at time zone e.timezone)::date - 1)::timestamp,
      least(coalesce(e.recurrence_until, (p_to at time zone e.timezone)::date + 1), (p_to at time zone e.timezone)::date + 1)::timestamp,
      interval '1 day'
    ) as g
    where e.recurrence_freq is not null
  ),
  hits as (
    select * from days x
    where case x.freq
      when 'daily' then (x.d - x.sd) % x.itv = 0
      when 'weekly' then
        extract(dow from x.d)::int = any (coalesce(x.wd, array[extract(dow from x.sd)::smallint])::int[])
        and (((date_trunc('week', x.d::timestamp)::date - date_trunc('week', x.sd::timestamp)::date) / 7) % x.itv = 0)
      when 'monthly' then
        extract(day from x.d)::int = extract(day from x.sd)::int
        and ((extract(year from x.d)::int * 12 + extract(month from x.d)::int)
             - (extract(year from x.sd)::int * 12 + extract(month from x.sd)::int)) % x.itv = 0
      else false end
  ),
  occ as (
    select e.id as eid, e.title as t, e.type as ty, e.status as st, e.meeting_url as mu,
           e.course_id as co, e.discipline_id as di, e.unit_id as un,
           e.starts_at as s, e.ends_at as en, e.ls::date as od, false as rec, false as canc
    from ev e
    where e.recurrence_freq is null and e.starts_at < p_to and (e.ends_at > p_from or e.starts_at >= p_from)
    union all
    select e.id, e.title, e.type, e.status, e.meeting_url, e.course_id, e.discipline_id, e.unit_id,
           ((h.d + h.st) at time zone h.tz), ((h.d + h.st) at time zone h.tz) + h.dur, h.d, true,
           exists (select 1 from public.calendar_event_exceptions x where x.event_id = e.id and x.original_date = h.d)
    from hits h join ev e on e.id = h.eid
  )
  select o.eid, o.t, o.ty, o.st, o.mu, o.co, o.di, o.un, o.s, o.en, o.od, o.rec, o.canc,
         (select coalesce(array_agg(p.user_id), '{}'::uuid[]) from public.event_participants p where p.event_id = o.eid)
  from occ o
  where o.s < p_to and (o.en > p_from or o.s >= p_from)
    and (p_include_cancelled or not o.canc)
  order by o.s, o.t;
end $$;

-- ---------------------------------------------------------------------------
-- Salvar evento + participantes numa só transação (RLS vale: security invoker)
-- ---------------------------------------------------------------------------
create or replace function public.save_calendar_event(
  p_id uuid, p_workspace uuid, p_data jsonb, p_participants uuid[]
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  eid uuid := p_id;
  ws uuid;
  v_title text := p_data ->> 'title';
  v_desc text := nullif(p_data ->> 'description', '');
  v_notes text := nullif(p_data ->> 'notes', '');
  v_type public.event_type := coalesce(nullif(p_data ->> 'type', ''), 'study_call')::public.event_type;
  v_start timestamptz := (p_data ->> 'starts_at')::timestamptz;
  v_end timestamptz := (p_data ->> 'ends_at')::timestamptz;
  v_tz text := coalesce(nullif(p_data ->> 'timezone', ''), 'America/Sao_Paulo');
  v_url text := nullif(p_data ->> 'meeting_url', '');
  v_course uuid := nullif(p_data ->> 'course_id', '')::uuid;
  v_disc uuid := nullif(p_data ->> 'discipline_id', '')::uuid;
  v_unit uuid := nullif(p_data ->> 'unit_id', '')::uuid;
  v_rem integer[] := coalesce(array(select jsonb_array_elements_text(p_data -> 'reminders')::integer), '{}');
  v_freq text := nullif(p_data ->> 'recurrence_freq', '');
  v_int integer := coalesce(nullif(p_data ->> 'recurrence_interval', '')::integer, 1);
  v_wd smallint[] := case when jsonb_typeof(p_data -> 'recurrence_weekdays') = 'array'
                          then array(select jsonb_array_elements_text(p_data -> 'recurrence_weekdays')::smallint) end;
  v_until date := nullif(p_data ->> 'recurrence_until', '')::date;
begin
  if p_id is null then
    insert into public.calendar_events (
      workspace_id, title, description, notes, type, starts_at, ends_at, timezone, meeting_url,
      course_id, discipline_id, unit_id, reminders, recurrence_freq, recurrence_interval, recurrence_weekdays, recurrence_until
    ) values (
      p_workspace, v_title, v_desc, v_notes, v_type, v_start, v_end, v_tz, v_url,
      v_course, v_disc, v_unit, v_rem, v_freq, v_int, v_wd, v_until
    ) returning id, workspace_id into eid, ws;
  else
    update public.calendar_events set
      title = v_title, description = v_desc, notes = v_notes, type = v_type, starts_at = v_start, ends_at = v_end,
      timezone = v_tz, meeting_url = v_url, course_id = v_course, discipline_id = v_disc, unit_id = v_unit,
      reminders = v_rem, recurrence_freq = v_freq, recurrence_interval = v_int, recurrence_weekdays = v_wd,
      recurrence_until = v_until
    where id = p_id and deleted_at is null
    returning id, workspace_id into eid, ws;
    if eid is null then raise exception 'Evento não encontrado'; end if;
  end if;

  delete from public.event_participants
  where event_id = eid and user_id <> all (coalesce(p_participants, '{}'::uuid[]));
  insert into public.event_participants (event_id, user_id, workspace_id)
  select eid, u, ws from unnest(coalesce(p_participants, '{}'::uuid[])) u
  on conflict do nothing;
  return eid;
end $$;

-- ---------------------------------------------------------------------------
-- Lembretes (notificações internas)
-- ---------------------------------------------------------------------------
create or replace function public._process_reminders(p_only_user uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n_events integer := 0; n_tasks integer := 0;
begin
  delete from public.reminder_log where occurrence_at < now() - interval '30 days';

  -- Eventos: um lembrete por pessoa/ocorrência (o de menor antecedência já vencido); os demais são só registrados
  with due as (
    select w.id as workspace_id, o.event_id, o.title, o.occurrence_start, mins, u as user_id,
           row_number() over (partition by u, o.event_id, o.occurrence_start order by mins) as rn
    from public.workspaces w
    cross join lateral public.calendar_occurrences(w.id, now(), now() + interval '2 days', false) o
    join public.calendar_events e on e.id = o.event_id
    cross join lateral unnest(e.reminders) as mins
    cross join lateral unnest(o.participant_ids) as u
    where w.deleted_at is null
      and (p_only_user is null or u = p_only_user)
      and o.occurrence_start > now()
      and o.occurrence_start - make_interval(mins => mins) <= now()
  ),
  logged as (
    insert into public.reminder_log (user_id, kind, entity_id, occurrence_at, offset_minutes)
    select user_id, 'event', event_id, occurrence_start, mins from due
    on conflict do nothing
    returning user_id, entity_id, occurrence_at, offset_minutes
  ),
  sent as (
    insert into public.notifications (workspace_id, user_id, actor_id, type, entity_type, entity_id, data)
    select d.workspace_id, d.user_id, null, 'event.reminder', 'event', d.event_id,
           jsonb_build_object('title', d.title, 'event_id', d.event_id, 'starts_at', d.occurrence_start, 'minutes', d.mins)
    from due d
    join logged l on l.user_id = d.user_id and l.entity_id = d.event_id
                 and l.occurrence_at = d.occurrence_start and l.offset_minutes = d.mins
    where d.rn = 1
    returning 1
  )
  select count(*) into n_events from sent;

  -- Tarefas: vence amanhã, vence hoje, atrasada (até 3 dias de atraso, uma vez cada)
  with due as (
    select t.id, t.workspace_id, t.title, t.due_date, t.assignee_id as user_id,
           case t.due_date - (now() at time zone p.timezone)::date
             when 1 then 'tomorrow' when 0 then 'today' else 'overdue' end as moment
    from public.tasks t
    join public.profiles p on p.id = t.assignee_id
    where t.deleted_at is null and t.completed_at is null and t.due_date is not null
      and (p_only_user is null or t.assignee_id = p_only_user)
      and t.due_date - (now() at time zone p.timezone)::date between -3 and 1
      and exists (select 1 from public.workspace_members m where m.workspace_id = t.workspace_id and m.user_id = t.assignee_id)
  ),
  logged as (
    insert into public.reminder_log (user_id, kind, entity_id, occurrence_at, offset_minutes)
    select user_id, 'task:' || moment, id, (due_date::timestamp at time zone 'UTC'), 0 from due
    on conflict do nothing
    returning user_id, kind, entity_id
  ),
  sent as (
    insert into public.notifications (workspace_id, user_id, actor_id, type, entity_type, entity_id, data)
    select d.workspace_id, d.user_id, null, 'task.due', 'task', d.id,
           jsonb_build_object('title', d.title, 'task_id', d.id, 'due_date', d.due_date, 'moment', d.moment)
    from due d
    join logged l on l.user_id = d.user_id and l.entity_id = d.id and l.kind = 'task:' || d.moment
    returning 1
  )
  select count(*) into n_tasks from sent;

  return n_events + n_tasks;
end $$;
revoke all on function public._process_reminders(uuid) from public, anon, authenticated;

create or replace function public.process_my_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Não autenticado'; end if;
  return public._process_reminders(uid);
end $$;

-- ---------------------------------------------------------------------------
-- Privilégios de execução
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'calendar_occurrences(uuid, timestamptz, timestamptz, boolean)',
    'save_calendar_event(uuid, uuid, jsonb, uuid[])',
    'process_my_reminders()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.task_columns enable row level security;
alter table public.tags enable row level security;
alter table public.tasks enable row level security;
alter table public.task_tags enable row level security;
alter table public.task_checklist_items enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_attachments enable row level security;
alter table public.calendar_events enable row level security;
alter table public.event_participants enable row level security;
alter table public.calendar_event_exceptions enable row level security;
alter table public.study_sessions enable row level security;
alter table public.reminder_log enable row level security;   -- sem políticas: só funções internas acessam

-- membros do espaço leem e escrevem (exclusão = exclusão lógica via UPDATE)
do $$
declare t text;
begin
  foreach t in array array['tags', 'tasks', 'task_checklist_items', 'task_attachments', 'calendar_events'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_workspace_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_workspace_member(workspace_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))', t || '_update', t);
  end loop;
  -- tabelas de ligação: ver, criar e remover vínculos
  foreach t in array array['task_tags', 'event_participants', 'calendar_event_exceptions'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_workspace_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_workspace_member(workspace_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_workspace_member(workspace_id))', t || '_delete', t);
    execute format('grant select, insert, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- colunas do quadro: só renomear e reordenar
create policy task_columns_select on public.task_columns for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy task_columns_update on public.task_columns for update to authenticated
  using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
grant select on public.task_columns to authenticated;
grant update (name, position) on public.task_columns to authenticated;

grant select, insert, update on public.tasks to authenticated;
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
grant delete on public.tasks to authenticated;

grant select, insert, update on public.calendar_events to authenticated;
create policy calendar_events_delete on public.calendar_events for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
grant delete on public.calendar_events to authenticated;

-- etiquetas: qualquer membro cria, edita e apaga (apagar só desliga a etiqueta das tarefas)
create policy tags_delete on public.tags for delete to authenticated using (public.is_workspace_member(workspace_id));
grant select, insert, update, delete on public.tags to authenticated;

-- checklist e anexos: criar, alterar (inclui exclusão lógica)
grant select, insert, update on public.task_checklist_items to authenticated;
grant select, insert on public.task_attachments to authenticated;
grant update (deleted_at) on public.task_attachments to authenticated;

-- comentários: qualquer membro lê e comenta; só o autor edita ou apaga (lógico) o próprio
create policy task_comments_select on public.task_comments for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy task_comments_insert on public.task_comments for insert to authenticated
  with check (public.is_workspace_member(workspace_id) and created_by = (select auth.uid()));
create policy task_comments_update on public.task_comments for update to authenticated
  using (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id))
  with check (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
grant select, insert on public.task_comments to authenticated;
grant update (body, deleted_at) on public.task_comments to authenticated;

-- sessões de foco: estritamente individuais
create policy study_sessions_select on public.study_sessions for select to authenticated
  using (user_id = (select auth.uid()));
create policy study_sessions_insert on public.study_sessions for insert to authenticated
  with check (
    user_id = (select auth.uid()) and public.is_workspace_member(workspace_id)
    and ended_at <= now() + interval '5 minutes'
  );
create policy study_sessions_update on public.study_sessions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy study_sessions_delete on public.study_sessions for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, delete on public.study_sessions to authenticated;
grant update (goal, summary) on public.study_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (mudanças de linhas respeitam RLS)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array[
      'tasks', 'task_columns', 'task_checklist_items', 'task_comments', 'task_attachments', 'task_tags', 'tags',
      'calendar_events', 'event_participants', 'calendar_event_exceptions'
    ] loop
      if not exists (
        select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

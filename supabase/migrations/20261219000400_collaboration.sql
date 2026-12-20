-- AnotAI · Etapa 3 · Colaboração
-- Edição simultânea (Yjs), histórico de versões, comentários em trechos, notificações e feed.
--
-- Decisões:
--  * Edição em tempo real = CRDT (Yjs). O ESTADO do documento é um log append-only de atualizações
--    (document_updates). Cada cliente envia as próprias atualizações; nenhuma sobrescreve outra, então
--    não há "perda de alterações". Os clientes também trocam as atualizações por Realtime Broadcast
--    (baixa latência); o log no banco é a fonte da verdade e serve de recuperação ao reconectar.
--  * documents.content / content_text continuam existindo como PROJEÇÃO do estado (busca, IA, prévias,
--    versões). Quem edita grava a projeção com sync_document_content (sem checagem de versão, pois ela
--    deriva de um estado já convergido).
--  * Compactação do log: um cliente envia o estado completo e o banco troca as linhas antigas por um
--    único snapshot, na mesma transação.
--  * Os canais Realtime de documento são PRIVADOS e protegidos por RLS em realtime.messages.
--  * Notificações são geradas por triggers/funções security definer; o cliente só lê e marca como lida.
--  * Versões são imutáveis (só via RPC). Restaurar uma versão nunca apaga nada: o app grava antes uma
--    versão "before_restore" do estado atual.

-- ---------------------------------------------------------------------------
-- 1. Log de atualizações Yjs
-- ---------------------------------------------------------------------------
create table if not exists public.document_updates (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  document_id uuid not null,
  data text not null check (char_length(data) between 1 and 2000000),   -- atualização Yjs em base64
  is_snapshot boolean not null default false,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index if not exists document_updates_doc_idx on public.document_updates (document_id, id);

-- ---------------------------------------------------------------------------
-- 2. Histórico de versões
-- ---------------------------------------------------------------------------
create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  document_id uuid not null,
  title text not null,
  content jsonb not null,
  content_hash text not null,
  reason text not null check (reason in ('auto', 'manual', 'before_restore')),
  label text check (char_length(label) <= 120),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade
);
create index if not exists document_versions_doc_idx on public.document_versions (document_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Comentários (threads ancoradas em trechos ou gerais; respostas com 1 nível)
-- ---------------------------------------------------------------------------
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  document_id uuid not null,
  parent_id uuid,
  anchor_id uuid,                                   -- id do marcador no texto (só em comentário-raiz ancorado)
  quoted_text text check (char_length(quoted_text) <= 500),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, document_id),
  foreign key (document_id, workspace_id) references public.documents (id, workspace_id) on delete cascade,
  foreign key (parent_id, document_id) references public.comments (id, document_id) on delete cascade,
  check (parent_id is null or (anchor_id is null and quoted_text is null and resolved_at is null))
);
create index if not exists comments_doc_idx on public.comments (document_id, created_at);
create unique index if not exists comments_anchor_unique on public.comments (anchor_id) where anchor_id is not null;

-- Respostas só podem apontar para comentários-raiz
create or replace function public.guard_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is not null and exists (
    select 1 from public.comments p where p.id = new.parent_id and p.parent_id is not null
  ) then
    raise exception 'Não é possível responder a uma resposta';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Notificações internas
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,     -- destinatário
  actor_id uuid references auth.users (id) on delete set null,
  type text not null,                                                     -- ex.: 'comment.mention'
  entity_type text,
  entity_id uuid,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- ---------------------------------------------------------------------------
-- 5. Triggers de autoria
-- ---------------------------------------------------------------------------
create trigger comments_stamp before insert or update on public.comments
  for each row execute function public.stamp_authorship();
create trigger comments_guard before insert on public.comments
  for each row execute function public.guard_comment();

-- ---------------------------------------------------------------------------
-- 6. Notificações: função interna (não exposta ao app) e triggers
-- ---------------------------------------------------------------------------
create or replace function public.notify_users(
  p_workspace uuid, p_actor uuid, p_recipients uuid[], p_type text,
  p_entity_type text, p_entity_id uuid, p_data jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (workspace_id, user_id, actor_id, type, entity_type, entity_id, data)
  select p_workspace, m.user_id, p_actor, p_type, p_entity_type, p_entity_id, coalesce(p_data, '{}'::jsonb)
  from public.workspace_members m
  where m.workspace_id = p_workspace
    and m.user_id = any (p_recipients)
    and m.user_id is distinct from p_actor;      -- ninguém é notificado das próprias ações
end $$;
revoke all on function public.notify_users(uuid, uuid, uuid[], text, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.workspace_member_ids(p_workspace uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(user_id), '{}') from public.workspace_members where workspace_id = p_workspace;
$$;
revoke all on function public.workspace_member_ids(uuid) from public, anon, authenticated;

-- Novo conteúdo (anotação ou material): avisa os demais membros
create or replace function public.notify_new_content()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  kind text := tg_argv[0];
  j jsonb := to_jsonb(new);
begin
  perform public.notify_users(
    new.workspace_id, new.created_by, public.workspace_member_ids(new.workspace_id),
    kind || '.created', kind, new.id,
    jsonb_strip_nulls(jsonb_build_object(
      'title', j ->> 'title', 'lesson_id', j ->> 'lesson_id', 'discipline_id', j ->> 'discipline_id'
    ))
  );
  return new;
end $$;

create trigger documents_notify after insert on public.documents
  for each row execute function public.notify_new_content('document');
create trigger materials_notify after insert on public.materials
  for each row execute function public.notify_new_content('material');

-- Alguém entrou no espaço
create or replace function public.notify_member_joined()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify_users(
    new.workspace_id, new.user_id, public.workspace_member_ids(new.workspace_id),
    'member.joined', 'workspace', new.workspace_id, jsonb_build_object('user_id', new.user_id)
  );
  return new;
end $$;
create trigger workspace_members_notify after insert on public.workspace_members
  for each row execute function public.notify_member_joined();

-- Comentário novo: feed de atividades + notificações
--  * menções → 'comment.mention' (só para membros)
--  * thread nova → demais membros do espaço ('comment.created')
--  * resposta → participantes da thread ('comment.reply')
create or replace function public.comments_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  doc_title text;
  mentioned uuid[];
  others uuid[];
  payload jsonb;
begin
  select title into doc_title from public.documents where id = new.document_id;
  payload := jsonb_build_object(
    'document_id', new.document_id, 'document_title', doc_title,
    'comment_id', coalesce(new.parent_id, new.id), 'excerpt', left(new.body, 140)
  );

  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    new.workspace_id, new.created_by,
    case when new.parent_id is null then 'comment.created' else 'comment.replied' end,
    'comment', new.id,
    jsonb_build_object('title', doc_title, 'document_id', new.document_id, 'excerpt', left(new.body, 140))
  );

  mentioned := coalesce(new.mentions, '{}');
  perform public.notify_users(new.workspace_id, new.created_by, mentioned, 'comment.mention', 'comment', new.id, payload);

  if new.parent_id is null then
    others := array(select u from unnest(public.workspace_member_ids(new.workspace_id)) u where u <> all (mentioned));
    perform public.notify_users(new.workspace_id, new.created_by, others, 'comment.created', 'comment', new.id, payload);
  else
    others := array(
      select distinct c.created_by from public.comments c
      where (c.id = new.parent_id or c.parent_id = new.parent_id) and c.deleted_at is null and c.created_by is not null
    );
    others := array(select u from unnest(others) u where u <> all (mentioned));
    perform public.notify_users(new.workspace_id, new.created_by, others, 'comment.reply', 'comment', new.id, payload);
  end if;
  return new;
end $$;
create trigger comments_after_insert after insert on public.comments
  for each row execute function public.comments_after_insert();

-- ---------------------------------------------------------------------------
-- 7. Operações seguras expostas ao app (RPC)
-- ---------------------------------------------------------------------------

-- 7.1 Primeira abertura colaborativa de um documento antigo: grava o estado inicial UMA vez.
-- O bloqueio consultivo evita que dois clientes abrindo ao mesmo tempo dupliquem o conteúdo.
create or replace function public.seed_document_updates(p_doc uuid, p_data text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.documents where id = p_doc and deleted_at is null;
  if ws is null or not public.is_workspace_member(ws) then raise exception 'Sem permissão neste documento'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_doc::text, 0));
  if exists (select 1 from public.document_updates where document_id = p_doc) then return false; end if;
  insert into public.document_updates (workspace_id, document_id, data, is_snapshot, created_by)
  values (ws, p_doc, p_data, true, (select auth.uid()));
  return true;
end $$;

-- 7.2 Compactação: troca as linhas informadas (que o cliente aplicou) por um único snapshot.
-- Só remove os ids listados, nunca "tudo até N", para não apagar uma atualização que ainda
-- estava sendo confirmada por outra pessoa.
create or replace function public.compact_document_updates(p_doc uuid, p_ids bigint[], p_data text)
returns integer language plpgsql security definer set search_path = '' as $$
declare ws uuid; n integer;
begin
  select workspace_id into ws from public.documents where id = p_doc and deleted_at is null;
  if ws is null or not public.is_workspace_member(ws) then raise exception 'Sem permissão neste documento'; end if;
  if coalesce(array_length(p_ids, 1), 0) < 2 then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_doc::text, 0));
  with del as (
    delete from public.document_updates where document_id = p_doc and id = any (p_ids) returning 1
  ) select count(*) into n from del;
  insert into public.document_updates (workspace_id, document_id, data, is_snapshot, created_by)
  values (ws, p_doc, p_data, true, (select auth.uid()));
  return n;
end $$;

-- 7.3 Versão automática: no máximo uma a cada 10 minutos, nunca repetida, até 100 por documento.
create or replace function public._auto_document_version(p_doc uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.documents; last_v public.document_versions;
begin
  select * into d from public.documents where id = p_doc;
  if not found then return; end if;
  select * into last_v from public.document_versions where document_id = p_doc order by created_at desc limit 1;
  if found and (last_v.content_hash = md5(d.content::text) or last_v.created_at > now() - interval '10 minutes') then
    return;
  end if;
  insert into public.document_versions (workspace_id, document_id, title, content, content_hash, reason, created_by, created_at)
  values (d.workspace_id, d.id, d.title, d.content, md5(d.content::text), 'auto', (select auth.uid()), clock_timestamp());
  delete from public.document_versions
  where document_id = p_doc and reason = 'auto'
    and id in (select id from public.document_versions where document_id = p_doc and reason = 'auto'
               order by created_at desc offset 100);
end $$;
revoke all on function public._auto_document_version(uuid) from public, anon, authenticated;

-- 7.4 Grava a projeção (título, JSON, texto) do estado colaborativo. Registra "editou" no feed
-- no máximo uma vez a cada 30 minutos por pessoa e documento, e tira a versão automática.
create or replace function public.sync_document_content(p_id uuid, p_title text, p_content jsonb, p_text text)
returns integer language plpgsql security definer set search_path = '' as $$
declare ws uuid; v integer; uid uuid := (select auth.uid()); t text;
begin
  select workspace_id into ws from public.documents where id = p_id and deleted_at is null;
  if ws is null or not public.is_workspace_member(ws) then raise exception 'Sem permissão neste documento'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' then raise exception 'Conteúdo inválido'; end if;

  update public.documents
     set title = left(coalesce(nullif(trim(p_title), ''), 'Sem título'), 160),
         content = p_content,
         content_text = left(coalesce(p_text, ''), 500000),
         version = version + 1
   where id = p_id
  returning version, title into v, t;

  if not exists (
    select 1 from public.activity_logs
    where workspace_id = ws and actor_id = uid and action = 'document.edited' and entity_id = p_id
      and created_at > now() - interval '30 minutes'
  ) then
    insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
    values (ws, uid, 'document.edited', 'document', p_id, jsonb_build_object('title', t));
  end if;

  perform public._auto_document_version(p_id);
  return v;
end $$;

-- 7.5 Versão manual (com rótulo) ou de segurança antes de restaurar
create or replace function public.create_document_version(p_doc uuid, p_reason text default 'manual', p_label text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.documents; last_v public.document_versions; new_id uuid;
begin
  if p_reason not in ('manual', 'before_restore') then raise exception 'Motivo inválido'; end if;
  select * into d from public.documents where id = p_doc and deleted_at is null;
  if not found or not public.is_workspace_member(d.workspace_id) then raise exception 'Sem permissão neste documento'; end if;
  select * into last_v from public.document_versions where document_id = p_doc order by created_at desc limit 1;
  if p_reason = 'before_restore' and found and last_v.content_hash = md5(d.content::text) then
    return last_v.id;      -- o estado atual já está guardado
  end if;
  -- clock_timestamp(): "a última versão" fica bem definida mesmo com várias na mesma transação
  insert into public.document_versions (workspace_id, document_id, title, content, content_hash, reason, label, created_by, created_at)
  values (d.workspace_id, d.id, d.title, d.content, md5(d.content::text), p_reason,
          nullif(left(trim(coalesce(p_label, '')), 120), ''), (select auth.uid()), clock_timestamp())
  returning id into new_id;
  return new_id;
end $$;

-- 7.6 Registra no feed que uma versão foi restaurada (a restauração em si acontece no editor)
create or replace function public.log_document_restore(p_version uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.document_versions;
begin
  select * into v from public.document_versions where id = p_version;
  if not found or not public.is_workspace_member(v.workspace_id) then raise exception 'Sem permissão'; end if;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (v.workspace_id, (select auth.uid()), 'document.version_restored', 'document', v.document_id,
          jsonb_build_object('title', v.title, 'version_at', v.created_at));
end $$;

-- 7.7 Resolver / reabrir thread de comentários
create or replace function public.set_comment_resolved(p_id uuid, p_resolved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.comments; doc_title text; uid uuid := (select auth.uid());
begin
  select * into c from public.comments where id = p_id and parent_id is null and deleted_at is null;
  if not found or not public.is_workspace_member(c.workspace_id) then raise exception 'Sem permissão'; end if;
  update public.comments
     set resolved_at = case when p_resolved then now() else null end,
         resolved_by = case when p_resolved then uid else null end
   where id = p_id;
  select title into doc_title from public.documents where id = c.document_id;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (c.workspace_id, uid, case when p_resolved then 'comment.resolved' else 'comment.reopened' end,
          'comment', c.id, jsonb_build_object('title', doc_title, 'document_id', c.document_id, 'excerpt', left(c.body, 140)));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'seed_document_updates(uuid, text)',
    'compact_document_updates(uuid, bigint[], text)',
    'sync_document_content(uuid, text, jsonb, text)',
    'create_document_version(uuid, text, text)',
    'log_document_restore(uuid)',
    'set_comment_resolved(uuid, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------
alter table public.document_updates enable row level security;
alter table public.document_versions enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;

create policy document_updates_select on public.document_updates for select to authenticated
  using (public.is_workspace_member(workspace_id));
-- snapshots só nascem da compactação (RPC); o cliente insere apenas atualizações próprias
create policy document_updates_insert on public.document_updates for insert to authenticated
  with check (public.is_workspace_member(workspace_id) and not is_snapshot and created_by = (select auth.uid()));
grant select, insert on public.document_updates to authenticated;

create policy document_versions_select on public.document_versions for select to authenticated
  using (public.is_workspace_member(workspace_id));
grant select on public.document_versions to authenticated;

create policy comments_select on public.comments for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (public.is_workspace_member(workspace_id));
-- só o autor edita o texto ou apaga (lógico) o próprio comentário; resolver passa pela RPC
create policy comments_update_author on public.comments for update to authenticated
  using (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id))
  with check (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
grant select, insert on public.comments to authenticated;
grant update (body, mentions, deleted_at) on public.comments to authenticated;

-- notificações: cada pessoa só enxerga e altera as próprias; criação apenas por triggers
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Realtime
-- ---------------------------------------------------------------------------
-- 9.1 Mudanças de linhas (respeitam RLS): comentários, notificações e feed
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['comments', 'notifications', 'activity_logs'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- 9.2 Canais privados de edição: tópico 'doc:<workspace_id>:<document_id>'.
-- Só membros do espaço dono do documento podem ouvir ou publicar nele.
create or replace function public.realtime_doc_topic_ok(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[]; ws uuid; doc uuid;
begin
  parts := string_to_array(coalesce(topic, ''), ':');
  if array_length(parts, 1) is distinct from 3 or parts[1] <> 'doc' then return false; end if;
  begin
    ws := parts[2]::uuid; doc := parts[3]::uuid;
  exception when others then
    return false;
  end;
  return public.is_workspace_member(ws)
     and exists (select 1 from public.documents d where d.id = doc and d.workspace_id = ws and d.deleted_at is null);
end $$;
revoke all on function public.realtime_doc_topic_ok(text) from public, anon;
grant execute on function public.realtime_doc_topic_ok(text) to authenticated;

drop policy if exists doc_channel_receive on realtime.messages;
drop policy if exists doc_channel_send on realtime.messages;
create policy doc_channel_receive on realtime.messages for select to authenticated
  using (extension in ('broadcast', 'presence') and public.realtime_doc_topic_ok((select realtime.topic())));
create policy doc_channel_send on realtime.messages for insert to authenticated
  with check (extension in ('broadcast', 'presence') and public.realtime_doc_topic_ok((select realtime.topic())));

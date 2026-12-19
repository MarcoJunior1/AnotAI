-- AnotAI · Etapa 1 · Fundação
-- Perfis, espaços de trabalho, membros, convites e registro de atividades.
-- Todas as tabelas com dados privados têm RLS ativada.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.workspace_role as enum ('owner', 'admin', 'member');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Utilitário: updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  avatar_url text,
  timezone text not null default 'America/Sao_Paulo',
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  daily_goal_minutes integer not null default 30 check (daily_goal_minutes between 5 and 600),
  active_workspace_id uuid,
  last_visited jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.workspace_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists workspace_members_user_idx on public.workspace_members (user_id);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(email)),
  role public.workspace_role not null default 'member' check (role <> 'owner'),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid not null references auth.users (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create unique index if not exists invitations_pending_unique
  on public.invitations (workspace_id, email) where accepted_at is null;

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id),
  action text not null,          -- ex.: 'workspace.created', 'member.joined'
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_logs_ws_created_idx
  on public.activity_logs (workspace_id, created_at desc);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger workspaces_updated_at before update on public.workspaces
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Funções auxiliares (security definer evita recursão de RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_workspace_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_workspace_role(ws uuid, roles public.workspace_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

create or replace function public.shares_workspace_with(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
revoke all on function public.has_workspace_role(uuid, public.workspace_role[]) from public, anon;
revoke all on function public.shares_workspace_with(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.has_workspace_role(uuid, public.workspace_role[]) to authenticated;
grant execute on function public.shares_workspace_with(uuid) to authenticated;

-- Cria o perfil automaticamente quando um usuário se cadastra
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Impede remover ou rebaixar o último proprietário
create or replace function public.guard_last_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare remaining integer;
begin
  if (tg_op = 'DELETE' and old.role = 'owner')
     or (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    select count(*) into remaining from public.workspace_members
    where workspace_id = old.workspace_id and role = 'owner' and user_id <> old.user_id;
    if remaining = 0 and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      raise exception 'O espaço precisa ter ao menos um proprietário';
    end if;
  end if;
  return coalesce(new, old);
end $$;

create trigger workspace_members_guard_last_owner
  before update or delete on public.workspace_members
  for each row execute function public.guard_last_owner();

-- ---------------------------------------------------------------------------
-- Operações seguras expostas ao app (RPC)
-- ---------------------------------------------------------------------------
create or replace function public.log_activity(
  p_workspace uuid, p_action text, p_entity_type text,
  p_entity_id uuid default null, p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_workspace_member(p_workspace) then
    raise exception 'Sem permissão neste espaço';
  end if;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_workspace, (select auth.uid()), p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'));
end $$;

create or replace function public.create_workspace(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  ws uuid;
begin
  if uid is null then raise exception 'Não autenticado'; end if;
  insert into public.workspaces (name, created_by) values (trim(p_name), uid) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, uid, 'owner');
  update public.profiles set active_workspace_id = ws where id = uid;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id, metadata)
  values (ws, uid, 'workspace.created', 'workspace', ws, jsonb_build_object('name', trim(p_name)));
  return ws;
end $$;

create or replace function public.accept_invitation(p_token uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  mail text := lower((select auth.jwt() ->> 'email'));
  inv public.invitations;
begin
  if uid is null then raise exception 'Não autenticado'; end if;
  select * into inv from public.invitations
  where token = p_token and accepted_at is null and expires_at > now();
  if not found then raise exception 'Convite inválido ou expirado'; end if;
  if inv.email <> mail then raise exception 'Este convite foi enviado para outro e-mail'; end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (inv.workspace_id, uid, inv.role)
  on conflict (workspace_id, user_id) do nothing;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  update public.profiles set active_workspace_id = inv.workspace_id where id = uid;
  insert into public.activity_logs (workspace_id, actor_id, action, entity_type, entity_id)
  values (inv.workspace_id, uid, 'member.joined', 'workspace', inv.workspace_id);
  return inv.workspace_id;
end $$;

revoke all on function public.log_activity(uuid, text, text, uuid, jsonb) from public, anon;
revoke all on function public.create_workspace(text) from public, anon;
revoke all on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.log_activity(uuid, text, text, uuid, jsonb) to authenticated;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.accept_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invitations enable row level security;
alter table public.activity_logs enable row level security;

-- profiles: o próprio usuário e quem compartilha um espaço com ele
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_workspace_with(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- workspaces: membros leem; proprietário/admin editam; criação só via RPC
create policy workspaces_select on public.workspaces for select to authenticated
  using (deleted_at is null and public.is_workspace_member(id));
create policy workspaces_update on public.workspaces for update to authenticated
  using (public.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]))
  with check (public.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]));

-- membros: leem todos do espaço; owner/admin gerenciam; qualquer um pode sair
create policy members_select on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id));
create policy members_update on public.workspace_members for update to authenticated
  using (public.has_workspace_role(workspace_id, array['owner']::public.workspace_role[]))
  with check (public.has_workspace_role(workspace_id, array['owner']::public.workspace_role[]));
create policy members_delete on public.workspace_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])
  );

-- convites: somente owner/admin
create policy invitations_select on public.invitations for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy invitations_insert on public.invitations for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])
  );
create policy invitations_delete on public.invitations for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- atividades: membros leem; gravação apenas via log_activity / RPCs
create policy activity_select on public.activity_logs for select to authenticated
  using (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Storage: avatares (pasta = id do usuário)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

alter table public.profiles
  add constraint profiles_active_workspace_fk
  foreign key (active_workspace_id) references public.workspaces (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Privilégios de tabela (o RLS filtra as linhas; estes GRANTs liberam o acesso)
-- O Supabase não concede privilégios automaticamente em tabelas novas.
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;

grant select, update on public.profiles to authenticated;
grant select, update on public.workspaces to authenticated;
grant select, update, delete on public.workspace_members to authenticated;
grant select, insert, delete on public.invitations to authenticated;
grant select on public.activity_logs to authenticated;

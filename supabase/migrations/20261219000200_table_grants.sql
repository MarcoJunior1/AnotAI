-- Patch para quem já executou a migration 20261219000100 sem os GRANTs.
-- Pode ser executado com segurança mais de uma vez.
grant usage on schema public to authenticated;

grant select, update on public.profiles to authenticated;
grant select, update on public.workspaces to authenticated;
grant select, update, delete on public.workspace_members to authenticated;
grant select, insert, delete on public.invitations to authenticated;
grant select on public.activity_logs to authenticated;

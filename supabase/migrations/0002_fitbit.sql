-- The long-term Google key for Fitbit data. No rules and no rights for anyone
-- on purpose: only the function in functions/fitbit, with the server's own key,
-- can reach it.
create table if not exists public.google_tokens (
  user_id       uuid        primary key references auth.users (id) on delete cascade,
  refresh_token text        not null,
  created_at    timestamptz not null default now()
);
alter table public.google_tokens enable row level security;
alter table public.google_tokens force row level security;
revoke all on public.google_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.google_tokens to service_role;

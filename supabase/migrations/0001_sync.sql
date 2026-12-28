-- Everything the app syncs, in one table. Run this once in the SQL editor of a
-- new Supabase project. Running it again changes nothing.
--
--  * Each person only reaches their own rows (Row Level Security).
--  * Nobody can delete a row: the app sends a "deleted" mark instead.
--  * The newest change wins. The trigger drops older ones, whoever sends them.
--  * synced_at comes from the server's clock, so devices know what's new.

create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null check (char_length(kind) between 1 and 40),
  id         text        not null check (char_length(id) between 1 and 300),
  data       jsonb       not null default '{}'::jsonb,
  -- When the device changed it, in milliseconds.
  updated_at bigint      not null check (updated_at >= 0),
  -- Goes up with each change to a rehab limit or plan. Empty for the rest.
  rev        integer,
  unsure     boolean     not null default false,
  deleted_at bigint,
  synced_at  timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id)
);

create index if not exists records_new on public.records (user_id, synced_at);

create or replace function public.keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    if new.rev is not null and old.rev is not null then
      -- A limit changed knowing the version before it always counts, also when
      -- it allows more. Two changes to the same version have to be compared on
      -- a device first; what comes out of that is marked as unsure.
      if new.rev < old.rev then return null; end if;
      if new.rev = old.rev and not (new.unsure and new.updated_at > old.updated_at) then return null; end if;
    elsif new.updated_at <= old.updated_at then
      return null;
    end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists keep_newest on public.records;
create trigger keep_newest before insert or update on public.records
  for each row execute function public.keep_newest();

alter table public.records enable row level security;
alter table public.records force row level security;

drop policy if exists "read own" on public.records;
create policy "read own" on public.records for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "add own" on public.records;
create policy "add own" on public.records for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "change own" on public.records;
create policy "change own" on public.records for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.records from anon, authenticated;
grant select, insert, update on public.records to authenticated;

-- How many of each kind the account has, to compare with a phone.
create or replace function public.record_counts() returns table (kind text, count bigint)
language sql stable security invoker set search_path = '' as $$
  select r.kind, count(*) from public.records r where r.deleted_at is null and r.user_id = auth.uid() group by r.kind
$$;
revoke all on function public.record_counts() from public, anon;
grant execute on function public.record_counts() to authenticated;

-- Photos: a private bucket with a folder per person. The files themselves can be
-- deleted by their owner, so a deleted photo is really gone.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg'])
on conflict (id) do update set public = false;

drop policy if exists "photos: read own" on storage.objects;
create policy "photos: read own" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "photos: add own" on storage.objects;
create policy "photos: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "photos: change own" on storage.objects;
create policy "photos: change own" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "photos: delete own" on storage.objects;
create policy "photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

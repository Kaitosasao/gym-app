\set ana '''11111111-1111-1111-1111-111111111111'''
\set bob '''22222222-2222-2222-2222-222222222222'''
insert into auth.users values (:ana), (:bob);

create function public.is_true(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function public.refused(command text, what text) returns void language plpgsql as $$
begin
  begin execute command; exception when insufficient_privilege or check_violation then return; end;
  raise exception 'FAILED, was allowed: %', what;
end $$;
grant execute on all functions in schema public to anon, authenticated;

-- The way the app sends: insert, or replace if it's newer.
create function public.send(k text, i text, d jsonb, at bigint, r int default null, u boolean default false, gone bigint default null) returns int
language plpgsql as $$
declare n int;
begin
  insert into public.records (kind, id, data, updated_at, rev, unsure, deleted_at) values (k, i, d, at, r, u, gone)
  on conflict (user_id, kind, id) do update set data = excluded.data, updated_at = excluded.updated_at, rev = excluded.rev, unsure = excluded.unsure, deleted_at = excluded.deleted_at;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.send to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', :ana, false) \g /dev/null

-- The newest wins, and an older or equally old one is dropped.
select is_true(send('workouts', 'w', '{"v":1}', 100) = 1, 'add');
select is_true(send('workouts', 'w', '{"v":0}', 50) = 0, 'older is ignored');
select is_true(send('workouts', 'w', '{"v":9}', 100) = 0, 'same time is ignored');
select is_true((select data->>'v' from records) = '1', 'first version still there');
create temp table seen as select synced_at from records;
select is_true(send('workouts', 'w', '{"v":2}', 200) = 1, 'newer replaces');
select is_true((select synced_at from records) > (select synced_at from seen), 'synced_at moves on');
select is_true(send('workouts', 'w', '{}', 300, null, false, 300) = 1, 'deleted mark');
select is_true((select count(*) from record_counts()) = 0, 'a marked record is not counted');

-- The server sets synced_at, whatever a device says.
insert into records (kind, id, updated_at, synced_at) values ('goals', 'g', 1, '2099-01-01');
select is_true((select synced_at from records where id = 'g') < now() + interval '1 minute', 'synced_at is the server''s');

-- Limits: a version made knowing the last one counts, however old its time.
select is_true(send('rehabLimits', 'l', '{"v":50}', 100, 1) = 1, 'limit');
select is_true(send('rehabLimits', 'l', '{"v":80}', 90, 2) = 1, 'higher version counts');
select is_true(send('rehabLimits', 'l', '{"v":99}', 999, 1) = 0, 'lower version never does');
select is_true(send('rehabLimits', 'l', '{"v":99}', 999, 2) = 0, 'same version has to be compared first');
select is_true(send('rehabLimits', 'l', '{"v":50}', 1000, 2, true) = 1, 'what came out of comparing counts');

-- Nobody can delete, and nobody can write for someone else.
select refused('delete from public.records', 'delete');
select refused(format('insert into public.records (user_id, kind, id, updated_at) values (%L, ''goals'', ''x'', 1)', :bob), 'write for another');
update records set user_id = :bob where id = 'g';
select is_true((select count(*) from records where user_id = :ana and id = 'g') = 1, 'a record can''t be given away');
insert into storage.objects (bucket_id, name) values ('photos', '11111111-1111-1111-1111-111111111111/a.jpg');
select refused('insert into storage.objects (bucket_id, name) values (''photos'', ''22222222-2222-2222-2222-222222222222/a.jpg'')', 'photo in someone else''s folder');
select refused('select * from public.google_tokens', 'read Google keys');
select refused('insert into public.google_tokens (user_id, refresh_token) values (auth.uid(), ''x'')', 'write Google keys');

-- A second person sees and changes nothing of the first.
select set_config('request.jwt.claim.sub', :bob, false) \g /dev/null
select is_true((select count(*) from records) = 0, 'second user reads nothing');
select is_true((select count(*) from record_counts()) = 0, 'second user counts nothing');
select is_true((select count(*) from storage.objects) = 0, 'second user sees no photos');
with x as (update records set data = '{"hacked":true}', updated_at = 99999 returning 1) select is_true((select count(*) from x) = 0, 'second user changes nothing');
with x as (delete from storage.objects returning 1) select is_true((select count(*) from x) = 0, 'second user deletes no photos');
select is_true(send('workouts', 'w', '{"v":"bob"}', 1) = 1, 'the same id is free for a second user');

-- Without signing in there's nothing.
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
select refused('select * from public.records', 'read without signing in');
select refused('insert into public.records (user_id, kind, id, updated_at) values (''11111111-1111-1111-1111-111111111111'', ''a'', ''a'', 1)', 'write without signing in');
select is_true((select count(*) from storage.objects) = 0, 'no photos without signing in');

reset role;
select is_true((select data->>'v' from records where user_id = :ana and kind = 'workouts') is null and (select deleted_at from records where user_id = :ana and kind = 'workouts') = 300, 'the first user''s record is untouched');
set role service_role;
insert into google_tokens values (:ana, 'test');
reset role;
delete from auth.users where id = :ana;
select is_true((select count(*) from records where user_id = :ana) + (select count(*) from google_tokens) = 0, 'deleting a person deletes their data');

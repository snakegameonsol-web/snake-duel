-- Run once in Supabase SQL Editor before deploying the replay-enabled server.
alter table public.match_history
  add column if not exists replay_data jsonb not null default '{"version":1,"frames":[]}'::jsonb;

create or replace function public.trim_match_history_to_six()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.match_history as history
  where history.ctid in (
    select ranked.ctid
    from (
      select ctid, row_number() over (order by created_at desc, match_id desc) as row_number
      from public.match_history
      where user_id = new.user_id
    ) as ranked
    where ranked.row_number > 6
  );
  return new;
end;
$$;

revoke all on function public.trim_match_history_to_six() from public, anon, authenticated;
drop trigger if exists trim_match_history_to_six on public.match_history;
create trigger trim_match_history_to_six
after insert on public.match_history
for each row execute function public.trim_match_history_to_six();


-- Account-owned match history. Results are inserted only by the match server.
create table if not exists public.match_history (
  match_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  opponent_name text not null default 'Guest opponent' check (char_length(opponent_name) <= 20),
  result text not null check (result in ('VICTORY', 'DEFEAT', 'DRAW')),
  your_score integer not null default 0 check (your_score >= 0),
  opponent_score integer not null default 0 check (opponent_score >= 0),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  reason text not null default 'normal',
  replay_data jsonb not null default '{"version":1,"frames":[]}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (match_id, user_id)
);

alter table public.match_history enable row level security;
revoke all on table public.match_history from anon, authenticated;
grant select on table public.match_history to authenticated;
grant all on table public.match_history to service_role;

drop policy if exists "Players can read their own match history" on public.match_history;
create policy "Players can read their own match history"
on public.match_history
for select
to authenticated
using ((select auth.uid()) = user_id);

-- Keep only each account's six newest matches, including their replay payloads.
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


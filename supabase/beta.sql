begin;
create table public.snake_duel_beta (id integer primary key check(id=1), revision uuid not null default gen_random_uuid(), payload text not null default '', saved_at timestamptz default now());
alter table public.snake_duel_beta enable row level security;
revoke all on public.snake_duel_beta from public, anon, authenticated;
grant select, update on public.snake_duel_beta to service_role;
insert into public.snake_duel_beta(id) values(1);
commit;

begin;
create schema if not exists duel;
revoke all on schema duel from public,anon,authenticated;
create table if not exists duel.head (singleton boolean primary key check(singleton), revision uuid not null);
create table if not exists duel.backups (day date primary key default current_date, revision uuid, content jsonb);
create table if not exists duel.users (rid bigint primary key,id text unique not null,name text, icon text,blocked int);
create table if not exists duel.ledger (rid bigint primary key,id text,currency text,amount bigint,kind text,ref text,at text);
create index if not exists wallet on duel.ledger(id,currency);
create table if not exists duel.games (rid bigint primary key,ref text,id text,mode text,opponent text,result text,points int,seat int,at text,reason text,unique(ref,id));
create table if not exists duel.holds (rid bigint primary key,ref text unique,a text,b text,c text,n bigint);
create table if not exists duel.replay (rid bigint primary key,ref text unique,data text);
create table if not exists duel.support (rid bigint primary key,id text,msg text,at text,closed int,category text,ref text,reply text);
create table if not exists duel.events (rid bigint primary key,id text,event text,detail text,at text);
create table if not exists duel.settings (rid bigint primary key,fee int,minimum int,entry int,maximum int,maintenance int);
alter table duel.users enable row level security;
alter table duel.games enable row level security;
alter table duel.ledger enable row level security;
alter table duel.events enable row level security;
alter table duel.settings enable row level security;
alter table duel.head enable row level security;
alter table duel.backups enable row level security;
alter table duel.support enable row level security;
alter table duel.replay enable row level security;
alter table duel.holds enable row level security;
create or replace function public.duel_sync(expected uuid default null, target uuid default null, changes jsonb default null, source text default null, cursor_id bigint default 0)
returns jsonb language plpgsql security definer set search_path = pg_catalog,duel as $$
declare
 names text[] := array['users','ledger','games','holds','replay','support','events','settings'];
 t text; rev uuid; rows_json jsonb; snapshot jsonb := '{}'; legacy public.snake_duel_beta%rowtype;
begin
 if target is not null then perform pg_advisory_xact_lock(813726); end if;
 select revision into rev from duel.head;
 if rev is null then
   select * into strict legacy from public.snake_duel_beta where id=1 for update;
   if target is null then return jsonb_build_object('legacy',legacy.payload,'revision',legacy.revision); end if;
   if expected is distinct from legacy.revision then raise exception 'migration conflict'; end if;
   update public.snake_duel_beta set revision=target where id=1;
   revoke update on public.snake_duel_beta from service_role;
   insert into duel.head values(true,target);
 elsif target is null then
   if source is null then return jsonb_build_object('revision',rev); end if;
   if not(source=any(names)) or expected is distinct from rev then raise exception 'invalid read'; end if;
   execute format('select coalesce(jsonb_agg(r order by rid),''[]'') from (select * from duel.%I where rid>$1 order by rid limit 200) r',source) into rows_json using cursor_id;
   return rows_json;
 elsif target=rev then return to_jsonb(rev);
 elsif expected is distinct from rev then raise exception 'revision conflict';
 end if;
 foreach t in array names loop
   if changes ? t then
     execute format('delete from duel.%I where rid in (select value::bigint from jsonb_array_elements_text($1))',t) using changes->t->'ids';
     execute format('insert into duel.%I select * from jsonb_populate_recordset(null::duel.%I,$1)',t,t) using changes->t->'rows';
   end if;
 end loop;
 update duel.head set revision=target where singleton=true;
 if not exists(select 1 from duel.backups where day=current_date) then
   foreach t in array names loop
     execute format('select coalesce(jsonb_agg(r order by rid),''[]'') from duel.%I r',t) into rows_json;
     snapshot := snapshot || jsonb_build_object(t,rows_json);
   end loop;
   insert into duel.backups(revision,content) values(target,snapshot);
   delete from duel.backups where day < current_date-6;
 end if;
 return to_jsonb(target);
end $$;
revoke all on function public.duel_sync(uuid,uuid,jsonb,text,bigint) from public,anon,authenticated;
grant execute on function public.duel_sync(uuid,uuid,jsonb,text,bigint) to service_role;
commit;

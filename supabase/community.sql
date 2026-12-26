begin;
create table if not exists duel.community(rid bigint primary key,owner text not null,slot text not null,body text not null,unique(owner,slot));
alter table duel.community enable row level security;
revoke all on duel.community from public,anon,authenticated;
do $upgrade$
declare src text := pg_get_functiondef('public.duel_sync(uuid,uuid,jsonb,text,bigint)'::regprocedure);
begin
 if position('''community''' in src)=0 then
  if position('''events'',''settings'']' in src)=0 then raise exception 'Unexpected schema'; end if;
  execute replace(src,'''events'',''settings'']','''events'',''settings'',''community'']');
 end if;
end $upgrade$;
commit;
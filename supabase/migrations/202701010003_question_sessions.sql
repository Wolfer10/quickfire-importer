create extension if not exists pg_trgm with schema extensions;
create table quickfire_private.question_sessions (
 id uuid primary key, actor text not null, version int not null default 1,
 body jsonb not null, updated timestamptz not null default now()
);
alter table quickfire_private.question_sessions enable row level security;

create function public.qfs_fold(v text) returns text language sql immutable parallel safe
set search_path=pg_catalog as $$
 select regexp_replace(translate(lower(v),'áéíóöőúüűàèìòùäëïâêîôûãõñç','aeiooouuuaeiouaeiaeiouaonc'),'[^a-z0-9]','','g')
$$;
create function public.qfs_names(h text,e text,a text[]) returns text[] language sql immutable parallel safe
set search_path=pg_catalog as $$
 select array(select distinct public.qfs_fold(n) from unnest(array[h,e]||a) n where public.qfs_fold(n)<>'')
$$;
create index qfs_names_gin on public.quiz_item using gin(public.qfs_names(name_hu,name_en,accepted_names));
create index qfs_url_hash on public.quiz_item using hash(source_url);
create index qfs_hu_trgm on public.quiz_item using gin(public.qfs_fold(name_hu) extensions.gin_trgm_ops);
create index qfs_en_trgm on public.quiz_item using gin(public.qfs_fold(name_en) extensions.gin_trgm_ops);

create function public.qfs_search(p jsonb) returns jsonb language sql stable security invoker
set search_path=pg_catalog,public,extensions as $$
 with args as (
 select array(select public.qfs_fold(n) from jsonb_array_elements_text(p->'names') n) ns,
 array(select jsonb_array_elements_text(p->'keys')) ks,
 array(select jsonb_array_elements_text(p->'urls')) us
 ), hits as materialized (
 select q.stable_key,q.name_hu,q.name_en,q.accepted_names,q.source_url,q.verification,e.type_key,
 (q.stable_key=any(ks) or q.source_url=any(us)) as identity_hit,
 public.qfs_names(q.name_hu,q.name_en,q.accepted_names)&&ns as exact
 from public.quiz_item q join public.entity_type e on e.id=q.entity_type_id cross join args
 where (p->>'entity' is null or e.type_key=p->>'entity')
 and (p->>'category' is null or exists(select from public.quiz_item_category l join public.category c on c.id=l.category_id where l.item_id=q.id and c.category_key=p->>'category'))
 and (q.stable_key=any(ks) or q.source_url=any(us) or public.qfs_names(q.name_hu,q.name_en,q.accepted_names)&&ns
 or (p->>'fuzzy'='true' and (public.qfs_fold(q.name_hu) % any(ns) or public.qfs_fold(q.name_en) % any(ns))))
 )
 select jsonb_build_object('total',(select count(*) from hits),'rows',coalesce((select jsonb_agg(to_jsonb(s)) from (
 select * from hits order by identity_hit desc,exact desc,stable_key limit (p->>'limit')::int offset (p->>'offset')::int
 )s),'[]'::jsonb))
$$;

create function public.qfs_session(op text,sid uuid,who text,rev int,p jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 s quickfire_private.question_sessions;
 b jsonb; d jsonb; r jsonb; k text[]; token text; pool jsonb;
begin
 if op='create' then
  insert into quickfire_private.question_sessions(id,actor,body) values(sid,who,p) returning * into s;
 else
  select * into strict s from quickfire_private.question_sessions where id=sid and actor=who for update;
 end if;
 b:=s.body; d:=b->'draft';
 if op not in ('create','get','verify') then
  if s.version is distinct from rev then raise exception 'Session changed'; end if;
  if op='save' and b->>'stage' in ('created','collected','ready','blocked') then b:=p;
  elsif op='commit' and b->>'stage'='ready' and b->>'code'=p->>'code' then
   if jsonb_array_length(b->'fresh')>0 then
    perform pg_advisory_xact_lock(48092117);
    if exists(select from jsonb_array_elements(b->'fresh') f join public.quiz_item q on q.source_url=f->'base'->>'source_url' or q.stable_key=f->'base'->>'stable_key') then raise exception 'Refresh analysis'; end if;
    r:=public.qf_commit(d->>'type','wikipedia','[]',b->'fresh',who,'[]');
   else r:='{"count":0}'; end if;
   b:=b||jsonb_build_object('stage','committed','receipt',r);
  elsif op in ('review','publish') and b->>'stage' in ('committed','reviewed') then
   k:=array(select jsonb_array_elements_text(b->'keys'));
   if op='publish' then
    token:=p->>'code';
    if token is null or b->>'stage'<>'reviewed' or token is distinct from b->>'code' then raise exception 'Approval required'; end if;
   end if;
   r:=public.qf_publish_api_topic(d->>'topicKey',d->>'title',d->>'titleEn',d->>'prompt',d->>'type',k,token);
   if op='review' then
    b:=b||jsonb_build_object('stage','reviewed','code',r->>'reviewCode','answers',r->'answers');
   else
    b:=b||jsonb_build_object('stage','published','publication',r);
   end if;
  else raise exception 'Invalid transition'; end if;
  update quickfire_private.question_sessions set body=b,version=version+1,updated=now() where id=sid returning * into s;
 elsif op='verify' and b->>'stage'='published' then
  select jsonb_agg(to_jsonb(a)) into pool from public.game_answer_pool(d->>'topicKey') a;
  b:=b||jsonb_build_object('pool',pool,'active',exists(select from public.game_topic_catalog() t where t.topic_key=d->>'topicKey' and t.prompt=d->>'prompt' and t.category_key='general_knowledge/'||t.topic_key and t.letter_field='hu'));
 end if;
 return jsonb_build_object('version',s.version,'body',b);
end $$;
revoke all on function public.qfs_session(text,uuid,text,int,jsonb),public.qfs_search(jsonb),public.qfs_names(text,text,text[]),public.qfs_fold(text) from public,anon,authenticated;
grant execute on function public.qfs_session(text,uuid,text,int,jsonb),public.qfs_search(jsonb),public.qfs_names(text,text,text[]),public.qfs_fold(text) to service_role;
notify pgrst,'reload schema';

create function public.qfs_types() returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select jsonb_agg(type_key) from public.entity_type
$$;
revoke all on function public.qfs_types() from public,anon,authenticated;
grant execute on function public.qfs_types() to service_role;
notify pgrst,'reload schema';

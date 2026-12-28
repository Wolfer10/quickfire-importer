create or replace function quickfire_private.append_aliases(names text[], additions jsonb)
returns text[] language plpgsql set search_path=pg_catalog as $$
declare
 item jsonb;
 candidate text;
begin
 if additions is null then return names; end if;
 if jsonb_array_length(additions) not between 1 and 50 then raise exception 'Invalid aliases'; end if;
 for item in select jsonb_array_elements(additions) loop
  candidate:=normalize(btrim(regexp_replace(item#>>'{}','[[:space:]]+',' ','g')));
  if jsonb_typeof(item)<>'string' or length(candidate) not between 1 and 512 or (item#>>'{}') ~ '[[:cntrl:]]'
  then raise exception 'Invalid alias'; end if;
  if not exists (select from unnest(names) n
    where lower(normalize(btrim(regexp_replace(n,'[[:space:]]+',' ','g'))))=lower(candidate))
  then names:=array_append(names,candidate); end if;
 end loop;
 return names;
end $$;
revoke all on function quickfire_private.append_aliases(text[],jsonb) from public;

create or replace function public.qf_bulk_names(entity text, edits jsonb, administrator text, approval text)
returns jsonb language plpgsql security definer set search_path=pg_catalog
set timezone='UTC' set lock_timeout='3s' as $$
declare
 topic bigint;
 changes jsonb;
 conflicts jsonb;
 other_topics jsonb;
 revision text;
 batch bigint;
 affected integer;
begin
 select id into strict topic from public.entity_type where type_key=entity;
 if jsonb_array_length(edits) not between 1 and 500 or
    (select count(distinct e->>'id') from jsonb_array_elements(edits) e)<>jsonb_array_length(edits)
 then raise exception 'Invalid batch'; end if;
 if approval is not null then
  lock table public.quiz_item in share row exclusive mode;
 end if;

 with proposed as (
  select q.*,e->'addAliases' additions,coalesce(e->>'hu',q.name_hu) hu,coalesce(e->>'en',q.name_en) en
  from jsonb_array_elements(edits) e join public.quiz_item q on q.stable_key=e->>'id'
  where q.entity_type_id=topic
 )
 select jsonb_agg(jsonb_build_object(
   'id',stable_key,'version',updated_at,
   'before',jsonb_build_object('hu',name_hu,'en',name_en,'aliases',accepted_names),
   'after',jsonb_build_object('hu',hu,'en',en,'aliases',
     quickfire_private.append_aliases(case when (hu,en)=(name_hu,name_en) then accepted_names else
     array(select distinct a from unnest(accepted_names||array[hu,en]) a
           where a in (hu,en) or a not in (name_hu,name_en) order by a) end,additions))
 ) order by stable_key) into changes from proposed;
 if jsonb_array_length(changes) is distinct from jsonb_array_length(edits)
 then raise exception 'Missing target'; end if;

 -- Only newly introduced names can create new collisions. Keep existing aliases.
 with updated as (
  select c->>'id' k,c->'after' a,c->'before' b from jsonb_array_elements(changes) c
 ), names as (
  select q.stable_key k,q.entity_type_id t,
   lower(normalize(btrim(regexp_replace(n,'[[:space:]]+',' ','g')))) label
  from public.quiz_item q left join updated u on u.k=q.stable_key
  cross join lateral unnest(case when u.k is null then q.accepted_names||array[q.name_hu,q.name_en]
    else array(select jsonb_array_elements_text(u.a->'aliases'))||array[u.a->>'hu',u.a->>'en'] end) n
 ), matches as (
  select distinct u.k,n.k existing,n.t from updated u
  cross join lateral (
   select jsonb_array_elements_text(u.a->'aliases') as value
   union select u.a->>'hu' union select u.a->>'en'
   except select jsonb_array_elements_text(u.b->'aliases')
   except select u.b->>'hu' except select u.b->>'en'
  ) introduced
  join names n on n.k<>u.k and n.label=lower(normalize(btrim(regexp_replace(introduced.value,'[[:space:]]+',' ','g'))))
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',k,'match',existing) order by k,existing)
   filter(where t=topic),'[]'),coalesce(jsonb_agg(jsonb_build_object('id',k,'match',existing) order by k,existing)
   filter(where t<>topic),'[]') into conflicts,other_topics from matches;

 revision:=encode(sha256(convert_to(jsonb_build_array(entity,administrator,changes,other_topics)::text,'UTF8')),'hex');
 if approval is null then
  return jsonb_build_object('changes',changes,'duplicates',conflicts,'crossTopic',other_topics,
    'reviewCode',case when conflicts='[]' then revision end);
 end if;
 if approval is distinct from revision or conflicts<>'[]' or administrator='agent:quickfire'
 then raise exception 'Review changed'; end if;
 update public.quiz_item q set name_hu=c->'after'->>'hu',name_en=c->'after'->>'en',
  accepted_names=array(select jsonb_array_elements_text(c->'after'->'aliases')),updated_at=now()
 from jsonb_array_elements(changes) c
 where q.stable_key=c->>'id' and q.entity_type_id=topic
 and c->'before' is distinct from c->'after';
 get diagnostics affected=row_count;
 if affected=0 then raise exception 'No changes'; end if;
 insert into quickfire_private.name_edits(administrator,changes) values(administrator,changes) returning id into batch;
 return jsonb_build_object('batch',batch,'count',affected);
end $$;
revoke all on function public.qf_bulk_names(text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.qf_bulk_names(text,jsonb,text,text) to service_role;

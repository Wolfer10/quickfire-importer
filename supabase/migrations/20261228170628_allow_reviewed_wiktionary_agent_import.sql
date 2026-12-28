-- The hosted API authenticates the actor and checks the reviewed source revisions.
-- Keep execution restricted to the service role and preserve batch attribution.
create or replace function public.qf_dictionary_import(records jsonb, administrator text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog
set lock_timeout='5s' as $$
declare
 rec jsonb; src jsonb; def jsonb;
 wid bigint; sid bigint; gid bigint; batch bigint;
 num integer; ids bigint[] := '{}';
begin
 if coalesce(jsonb_array_length(records),0) not between 1 and 25
    or nullif(btrim(administrator),'') is null
 then raise exception 'Invalid dictionary batch'; end if;
 perform pg_advisory_xact_lock(48092117);
 insert into public.dictionary_import_batch(administrator,records)
 values(administrator,records) returning id into batch;
 for rec in select value from jsonb_array_elements(records) loop
  src:=rec->'sources'->0;
  if public.qf_hu_key(rec->>'lemma') is distinct from rec->>'id'
     or coalesce(jsonb_array_length(rec->'pos'),0)=0
  then raise exception 'Invalid headword'; end if;
  wid:=public.qf_add_hu_word(rec->>'lemma',src->>'url',
    array(select jsonb_array_elements_text(rec->'pos')),
    case when jsonb_typeof(rec->'compound')='array'
         then array(select jsonb_array_elements_text(rec->'compound')) end,
    rec->>'suffix',(src->>'edition')||'_wiktionary_hu');
  -- Require our own fresh insert. Never enrich a concurrent or existing row.
  update public.dictionary_word set import_batch_id=batch,prefix=rec->>'prefix',
    syllable_count=case when rec->>'syllablesEstimated'='false' then (rec->>'syllables')::smallint end
  where item_id=wid and import_batch_id is null and xmin=pg_current_xact_id()::xid;
  if not found then raise exception 'Dictionary preview changed'; end if;
  ids:=array_append(ids,wid);
  for src in select value from jsonb_array_elements(rec->'sources') loop
   num:=0;
   for def in select value from jsonb_array_elements(src->'senses') loop
    num:=num+1;
    gid:=null;
    if exists(select from jsonb_array_elements(def->'relations') r where r->>'kind'='synonym') then
     insert into public.dictionary_synonym_group(group_key,meaning,part_of_speech,source_url)
     values('wikt.'||wid||'.'||(src->>'edition')||'.'||num,def->>'gloss',def->>'pos',src->>'url')
     returning id into gid;
     insert into public.dictionary_synonym_member(group_id,item_id,source_url)
     values(gid,wid,src->>'url');
    end if;
    insert into public.dictionary_sense(item_id,source_url,edition,ordinal,part_of_speech,gloss,labels,synonym_group_id)
    values(wid,src->>'url',src->>'edition',num,def->>'pos',def->>'gloss',
      array(select jsonb_array_elements_text(def->'labels')),gid) returning id into sid;
    insert into public.dictionary_relation(item_id,sense_id,source_url,kind,target_spelling,label)
    select wid,sid,src->>'url',r->>'kind',public.qf_hu_key(r->>'term'),r->>'label'
    from jsonb_array_elements(def->'relations') r;
   end loop;
   insert into public.dictionary_relation(item_id,source_url,kind,target_spelling)
   select wid,src->>'url',r->>'kind',public.qf_hu_key(r->>'term')
   from jsonb_array_elements(src->'unassigned') r;
  end loop;
 end loop;

 -- Link same-batch and previously missing targets only to unverified groups.
 -- Whole-entry suggestions and antonyms are evidence only, never synonyms.
 insert into public.dictionary_synonym_member(group_id,item_id,register,relation,source_url)
 select g.id,w.item_id,case when r.label in ('formal','informal','slang','vulgar','childish',
    'archaic','technical','medical','literary','regional','emphatic') then r.label else 'neutral' end,
    'near',r.source_url
 from public.dictionary_relation r
 join public.dictionary_sense s on s.id=r.sense_id
 join public.dictionary_synonym_group g on g.id=s.synonym_group_id
 join public.dictionary_word w on w.spelling=r.target_spelling
 where r.kind='synonym' and not g.verified and w.item_id<>r.item_id
   and (r.item_id=any(ids) or w.item_id=any(ids)) and g.part_of_speech=any(w.part_of_speech)
 on conflict (group_id,item_id) do nothing;
 return jsonb_build_object('batch',batch,'count',cardinality(ids),'itemIds',ids,
   'senses',(select count(*) from public.dictionary_sense where item_id=any(ids)));
end $$;

revoke all on function public.qf_dictionary_import(jsonb,text) from public,anon,authenticated;
grant execute on function public.qf_dictionary_import(jsonb,text) to service_role;

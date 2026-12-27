-- Requires 202610120006. No source material or playable answers are seeded.
begin;
set local lock_timeout = '5s';
insert into public.source(source_key,name,source_url,license_name,license_url)
values ('hu_wiktionary_hu','Hungarian Wiktionary contributors, Hungarian entries',
 'https://hu.wiktionary.org/wiki/Kezd%C5%91lap','CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/')
on conflict (source_key) do nothing;

-- Keep the reviewed parser output for attribution, including unresolved links
-- and estimates. Separate senses per revision, never merge on gloss similarity.
create table public.dictionary_import_batch (
 id bigint generated always as identity primary key,
 administrator text not null,
 imported_at timestamptz not null default now(),
 records jsonb not null
);
alter table public.dictionary_word
 add column import_batch_id bigint references public.dictionary_import_batch(id);
create table public.dictionary_sense (
 id bigint generated always as identity primary key,
 item_id bigint not null references public.dictionary_word(item_id) on delete cascade,
 source_url text not null,
 edition text not null check(edition in ('hu','en')),
 ordinal integer not null check(ordinal>0),
 part_of_speech text not null,
 gloss text not null check(btrim(gloss)<>''),
 labels text[] not null default '{}',
 verified boolean not null default false,
 synonym_group_id bigint unique references public.dictionary_synonym_group(id) on delete set null,
 unique(item_id,source_url,ordinal),
 unique(id,item_id)
);
create table public.dictionary_relation (
 id bigint generated always as identity primary key,
 item_id bigint not null references public.dictionary_word(item_id) on delete cascade,
 sense_id bigint,
 source_url text not null,
 kind text not null check(kind in ('synonym','antonym')),
 target_spelling text collate "C" not null,
 label text,
 foreign key(sense_id,item_id) references public.dictionary_sense(id,item_id) on delete cascade
);
create index dictionary_relation_target on public.dictionary_relation(target_spelling);
create index dictionary_relation_source on public.dictionary_relation(item_id,sense_id);
alter table public.dictionary_import_batch enable row level security;
alter table public.dictionary_sense enable row level security;
alter table public.dictionary_relation enable row level security;
revoke all on public.dictionary_import_batch,public.dictionary_sense,public.dictionary_relation
 from public,anon,authenticated;
grant select,insert on public.dictionary_import_batch to service_role;
grant select,insert,update,delete on public.dictionary_sense,public.dictionary_relation to service_role;
revoke all on sequence public.dictionary_import_batch_id_seq,public.dictionary_sense_id_seq,
 public.dictionary_relation_id_seq from public,anon,authenticated;
grant usage on sequence public.dictionary_import_batch_id_seq,public.dictionary_sense_id_seq,
 public.dictionary_relation_id_seq to service_role;

create function public.qf_dictionary_existing(spellings text[]) returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(distinct w.spelling order by w.spelling),'[]'::jsonb)
 from public.dictionary_word w
 where w.language_code='hu' and w.spelling=any(spellings)
$$;

create function public.qf_dictionary_import(records jsonb, administrator text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog
set lock_timeout='5s' as $$
declare
 rec jsonb; src jsonb; def jsonb;
 wid bigint; sid bigint; gid bigint; batch bigint;
 num integer; ids bigint[] := '{}';
begin
 if coalesce(jsonb_array_length(records),0) not between 1 and 25
    or nullif(btrim(administrator),'') is null or administrator='agent:quickfire'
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

revoke all on function public.qf_dictionary_existing(text[]),public.qf_dictionary_import(jsonb,text)
 from public,anon,authenticated;
grant execute on function public.qf_dictionary_existing(text[]),public.qf_dictionary_import(jsonb,text)
 to service_role;
commit;

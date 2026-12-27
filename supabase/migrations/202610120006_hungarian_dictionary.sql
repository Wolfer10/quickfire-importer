-- Quickfire | Hungarian headwords and sense-specific synonyms
-- Run once as postgres in the Quickfire Supabase SQL Editor.
-- No dictionary entries are imported or questions activated by this migration.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog, public;

-- Do not overwrite another version of the game's topic filters.
do $check$
begin
  if (select md5(prosrc) from pg_proc
      where oid = 'public.game_answer_pool(text)'::regprocedure)
      is distinct from '6434631813d1734bd956522df6c41319' then
    raise exception 'game_answer_pool changed. Rebase this migration before applying it.';
  end if;
end $check$;

insert into public.entity_type(type_key,label_hu,label_en)
values ('dictionary_word','Szótári szó','Dictionary word');
insert into public.category(category_key,name_hu,name_en)
values ('hungarian_dictionary','Magyar szótár','Hungarian dictionary');
insert into public.source(source_key,name,source_url,license_name,license_url)
values ('en_wiktionary_hu','English Wiktionary contributors, Hungarian entries',
 'https://en.wiktionary.org/wiki/Category:Hungarian_lemmas',
 'CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/')
on conflict (source_key) do nothing;

-- Keep accents and hyphens. Fold uppercase Hungarian vowels even in a C locale.
create function public.qf_hu_key(s text) returns text
language sql immutable strict parallel safe set search_path = pg_catalog as $$
  select lower(translate(normalize(btrim(s),NFC),'ÁÉÍÓÖŐÚÜŰ','áéíóöőúüű'))
$$;

create table public.dictionary_word (
  item_id bigint primary key references public.quiz_item(id) on delete cascade,
  language_code text not null default 'hu' check (language_code='hu'),
  lemma text not null check (lemma=btrim(lemma) and lemma<>''
    and lemma is NFC normalized and lemma !~ '[[:space:][:cntrl:]]'),
  spelling text collate "C" generated always as (public.qf_hu_key(lemma)) stored,
  part_of_speech text[],
  is_compound boolean,
  compound_parts text[],
  prefix text,
  suffix text,
  syllable_count smallint check (syllable_count>0),
  -- Count Hungarian letters, not code points. Leave unknown analyses null.
  letter_count smallint check (letter_count>0),
  -- Optional reviewed orthographic letters. For example {sz,e,m}, or {a,sz,sz,o,ny}.
  letters text[],
  check (letters is null or (array_ndims(letters)=1 and cardinality(letters)>0
    and array_position(letters,null) is null and not (''=any(letters))
    and (letter_count is null or letter_count=cardinality(letters)))),
  difficulty smallint check (difficulty between 1 and 5),
  is_proper_noun boolean,
  is_archaic boolean,
  is_offensive boolean,
  source_id bigint references public.source(id),
  unique (language_code,spelling),
  unique (item_id,language_code),
  check (part_of_speech is null or (cardinality(part_of_speech)>0
    and array_ndims(part_of_speech)=1 and array_position(part_of_speech,null) is null
    and not (''=any(part_of_speech)))),
  check (compound_parts is null or (is_compound is true
    and array_ndims(compound_parts)=1 and array_lower(compound_parts,1)=1
    and cardinality(compound_parts)>=2 and array_position(compound_parts,null) is null
    and not (''=any(compound_parts)))),
  check (prefix is null or btrim(prefix,' -')<>''),
  check (suffix is null or btrim(suffix,' -')<>'')
);
create index dictionary_pos on public.dictionary_word using gin(part_of_speech);
create index dictionary_last_part on public.dictionary_word
  (public.qf_hu_key(compound_parts[cardinality(compound_parts)])) where is_compound;

-- A group identifies one sense and grammatical use. A spelling can join many groups.
create table public.dictionary_synonym_group (
  id bigint generated always as identity primary key,
  group_key text unique not null check (group_key ~ '^[a-z0-9][a-z0-9_.-]*$'),
  language_code text not null default 'hu' check (language_code='hu'),
  meaning text not null check (btrim(meaning)<>''),
  part_of_speech text not null check (btrim(part_of_speech)<>''),
  verified boolean not null default false,
  source_url text,
  unique (id,language_code)
);
create table public.dictionary_synonym_member (
  group_id bigint not null,
  item_id bigint not null,
  language_code text not null default 'hu',
  register text not null default 'neutral' check (register in
    ('neutral','formal','informal','slang','vulgar','childish','archaic',
     'technical','medical','literary','regional','emphatic')),
  relation text not null default 'exact' check (relation in ('exact','near')),
  verified boolean not null default false,
  source_url text,
  primary key(group_id,item_id),
  foreign key(group_id,language_code) references public.dictionary_synonym_group(id,language_code) on delete cascade,
  foreign key(item_id,language_code) references public.dictionary_word(item_id,language_code) on delete cascade
);
create index dictionary_member_word on public.dictionary_synonym_member(item_id);

-- These are server-side tables. No direct browser access.
alter table public.dictionary_word enable row level security;
alter table public.dictionary_synonym_group enable row level security;
alter table public.dictionary_synonym_member enable row level security;
revoke all on public.dictionary_word,public.dictionary_synonym_group,
 public.dictionary_synonym_member from public,anon,authenticated;
grant select,insert,update,delete on public.dictionary_word,public.dictionary_synonym_group,
 public.dictionary_synonym_member to service_role;
revoke all on sequence public.dictionary_synonym_group_id_seq from public,anon,authenticated;
grant usage on sequence public.dictionary_synonym_group_id_seq to service_role;

-- Insert one unverified headword atomically. A repeat returns the existing ID
-- without changing the prior analysis or verification. Supply a revision URL.
create function public.qf_add_hu_word(
  p_lemma text, p_source_url text, p_pos text[] default null,
  p_parts text[] default null, p_suffix text default null,
  p_source_key text default 'en_wiktionary_hu'
) returns bigint language plpgsql security invoker set search_path=pg_catalog as $$
declare
  label text := normalize(btrim(p_lemma),NFC);
  k text := public.qf_hu_key(label);
  word_id bigint;
  src bigint;
  cat bigint;
  typ bigint;
begin
  if nullif(btrim(p_source_url),'') is null then raise exception 'Source URL required'; end if;
  select id into strict src from public.source where source_key=p_source_key;
  select id into strict cat from public.category where category_key='hungarian_dictionary';
  select id into strict typ from public.entity_type where type_key='dictionary_word';
  insert into public.quiz_item(entity_type_id,stable_key,name_hu,name_en,accepted_names,
                               source_url,source_note,verification)
  values(typ,'DICT-hu-'||k,label,label,array[label],p_source_url,p_source_key,'human_review')
  on conflict(stable_key) do nothing returning id into word_id;
  if word_id is null then
    select w.item_id into strict word_id from public.dictionary_word w
      join public.quiz_item q on q.id=w.item_id
      where w.spelling=k and w.language_code='hu' and q.entity_type_id=typ
        and q.stable_key='DICT-hu-'||k;
    return word_id;
  end if;
  insert into public.dictionary_word(item_id,lemma,part_of_speech,is_compound,compound_parts,suffix,source_id)
  values(word_id,label,p_pos,case when p_parts is not null then true end,p_parts,p_suffix,src);
  insert into public.quiz_item_category(item_id,category_id) values(word_id,cat);
  return word_id;
end $$;

-- Standalone preview and game query. Literal comparisons never interpret % or _.
-- Synonym value is JSON text with group, prompt, optional register and include_near.
create function public.qf_hu_answers(p_kind text,p_value text)
returns table(id bigint,stable_key text,name_hu text,name_en text,accepted_names text[])
language plpgsql stable security invoker set search_path=pg_catalog as $$
declare
  v text := public.qf_hu_key(p_value);
  cfg jsonb;
  seed bigint;
  sense bigint;
begin
  if nullif(v,'') is null then return; end if;
  if p_kind='synonym' then
    cfg:=p_value::jsonb;
    select g.id,w.item_id into sense,seed
    from public.dictionary_synonym_group g
    join public.dictionary_synonym_member m on m.group_id=g.id
    join public.dictionary_word w on w.item_id=m.item_id
    join public.quiz_item q on q.id=w.item_id
    join public.entity_type e on e.id=q.entity_type_id
    join public.quiz_item_category qc on qc.item_id=q.id
    join public.category c on c.id=qc.category_id
    where g.group_key=cfg->>'group' and g.verified and m.verified and m.relation='exact'
      and w.spelling=public.qf_hu_key(cfg->>'prompt')
      and g.part_of_speech=any(w.part_of_speech)
      and e.type_key='dictionary_word' and c.category_key='hungarian_dictionary'
      and q.verification='verified';
    if seed is null then return; end if;
  end if;
  return query
    select q.id,q.stable_key,w.lemma,w.lemma,array[w.lemma]
    from public.dictionary_word w
    join public.quiz_item q on q.id=w.item_id
    join public.entity_type e on e.id=q.entity_type_id
    join public.quiz_item_category qc on qc.item_id=q.id
    join public.category c on c.id=qc.category_id
    where w.language_code='hu' and q.verification='verified'
      and e.type_key='dictionary_word' and c.category_key='hungarian_dictionary'
      and case p_kind
        when 'word_contains' then strpos(w.spelling,v)>0
        when 'word_starts_with' then starts_with(w.spelling,v)
        when 'word_ends_with' then right(w.spelling,length(v))=v
        when 'compound_starts_with' then w.is_compound and public.qf_hu_key(w.compound_parts[1])=v
        when 'compound_ends_with' then w.is_compound and
          public.qf_hu_key(w.compound_parts[cardinality(w.compound_parts)])=v
        when 'word_prefix' then public.qf_hu_key(rtrim(w.prefix,'-'))=rtrim(v,'-')
        when 'word_suffix' then public.qf_hu_key(ltrim(w.suffix,'-'))=ltrim(v,'-')
        when 'part_of_speech' then v=any(w.part_of_speech)
        when 'word_length' then coalesce(w.letter_count,cardinality(w.letters))::text=v
        when 'letter_count_exact' then w.letters is not null
          and nullif(v::jsonb->>'letter','') is not null
          and (select count(*) from unnest(w.letters) l
               where public.qf_hu_key(l)=v::jsonb->>'letter')::text=v::jsonb->>'count'
        when 'palindrome' then v='true' and w.letters is not null and
          (select array_agg(public.qf_hu_key(l) order by n)=
                  array_agg(public.qf_hu_key(l) order by n desc)
           from unnest(w.letters) with ordinality as x(l,n))
        when 'syllable_count' then w.syllable_count::text=v
        when 'vowel_count' then length(regexp_replace(w.spelling,'[^aáeéiíoóöőuúüű]','','g'))::text=v
        when 'synonym' then w.item_id<>seed and exists (
          select 1 from public.dictionary_synonym_member m
          join public.dictionary_synonym_group g on g.id=m.group_id
          where m.group_id=sense and m.item_id=w.item_id and m.verified
            and g.part_of_speech=any(w.part_of_speech)
            and (m.relation='exact' or cfg->'include_near'='true'::jsonb)
            and (not (cfg ? 'register') or m.register=cfg->>'register'))
        else false end;
end $$;
revoke all on function public.qf_hu_key(text),
  public.qf_add_hu_word(text,text,text[],text[],text,text),
  public.qf_hu_answers(text,text) from public,anon,authenticated;
grant execute on function public.qf_hu_key(text),
  public.qf_add_hu_word(text,text,text[],text[],text,text),
  public.qf_hu_answers(text,text) to service_role;

-- Keep the existing RPC signature, OID and non-dictionary filters.
CREATE OR REPLACE FUNCTION public.game_answer_pool(p_topic_key text)
 RETURNS TABLE(id bigint, stable_key text, name_hu text, name_en text, accepted_names text[])
 LANGUAGE plpgsql
 STABLE
 SET search_path TO pg_catalog, public
AS $function$
declare
  topic public.game_topic%rowtype;
begin
  select * into topic from public.game_topic where topic_key=p_topic_key and status='active';
  if not found then return; end if;
  if topic.type_key='dictionary_word' or topic.category_key='hungarian_dictionary' then
    if topic.type_key='dictionary_word' and topic.category_key='hungarian_dictionary' then
      return query select a.* from public.qf_hu_answers(topic.filter_kind,topic.filter_value) a
        order by a.stable_key;
    end if;
    return;
  end if;
  return query
  SELECT DISTINCT qi.id,qi.stable_key,qi.name_hu,qi.name_en,qi.accepted_names
  FROM public.game_topic t
  JOIN public.category c ON c.category_key=t.category_key
  JOIN public.quiz_item_category qic ON qic.category_id=c.id
  JOIN public.quiz_item qi ON qi.id=qic.item_id
  JOIN public.entity_type et ON et.id=qi.entity_type_id
  WHERE t.topic_key=p_topic_key AND t.status='active'
    AND qi.verification='verified'
    AND (t.type_key IS NULL OR et.type_key=t.type_key)
    AND CASE t.filter_kind
      WHEN 'actor_gender' THEN EXISTS (SELECT 1 FROM public.actor a WHERE a.item_id=qi.id AND a.gender_code=t.filter_value)
      WHEN 'nationality' THEN EXISTS (SELECT 1 FROM public.actor_nationality an JOIN public.country cn ON cn.item_id=an.country_item_id WHERE an.actor_item_id=qi.id AND cn.iso_alpha2=t.filter_value)
      WHEN 'book_compulsory' THEN EXISTS (SELECT 1 FROM public.book b WHERE b.item_id=qi.id AND b.is_hungarian_compulsory_reading)
      WHEN 'movie_genre' THEN EXISTS (SELECT 1 FROM public.movie_genre mg JOIN public.genre g ON g.item_id=mg.genre_item_id JOIN public.quiz_item gi ON gi.id=g.item_id WHERE mg.movie_item_id=qi.id AND (g.media_type='movie' OR g.media_type IS NULL) AND (gi.stable_key=t.filter_value OR lower(gi.name_en)=replace(t.filter_value,'_',' ')))
      WHEN 'series_genre' THEN EXISTS (SELECT 1 FROM public.series_genre sg JOIN public.genre g ON g.item_id=sg.genre_item_id JOIN public.quiz_item gi ON gi.id=g.item_id WHERE sg.series_item_id=qi.id AND (gi.stable_key=t.filter_value OR lower(gi.name_en)=replace(t.filter_value,'_',' ')))
      WHEN 'country_flag_color' THEN EXISTS (SELECT 1 FROM public.country_flag cf JOIN public.flag_color fc ON fc.flag_item_id=cf.flag_item_id JOIN public.color co ON co.item_id=fc.color_item_id WHERE cf.country_item_id=qi.id AND co.color_key=t.filter_value)
      WHEN 'has_flag' THEN EXISTS (SELECT 1 FROM public.country_flag cf WHERE cf.country_item_id=qi.id)
      WHEN 'landlocked' THEN EXISTS (SELECT 1 FROM public.country co WHERE co.item_id=qi.id AND co.landlocked=(t.filter_value='true'))
      WHEN 'animal_class' THEN EXISTS (SELECT 1 FROM public.animal_species a WHERE a.item_id=qi.id AND a.biological_class=t.filter_value)
      WHEN 'region' THEN EXISTS (SELECT 1 FROM public.country co WHERE co.item_id=qi.id AND co.continent=t.filter_value)
      WHEN 'geo_feature' THEN EXISTS (SELECT 1 FROM public.geographic_feature gf WHERE gf.item_id=qi.id AND (gf.feature_kind=t.filter_value OR (t.filter_value='mountain' AND gf.feature_kind='volcano')))
      ELSE t.filter_kind='category'
    END
  ORDER BY qi.stable_key;
end;
$function$;

revoke all on function public.game_answer_pool(text) from public,anon,authenticated;
grant execute on function public.game_answer_pool(text) to service_role;

-- Reserve unused sort positions. Keep the examples out of the active game catalog.
insert into public.game_topic(topic_key,title,prompt,category_key,type_key,
  filter_kind,filter_value,letter_field,status,sort_order)
select x.k,x.title,x.prompt,'hungarian_dictionary','dictionary_word',x.kind,x.val,
  'hu','needs_data',s.last_order+x.n
from (select coalesce(max(sort_order),0) last_order from public.game_topic) s
cross join (values
 (1,'hu_contains_seg','A „ség” betűsor','Mondj egy szót, amelyben szerepel a „ség” betűsor!',
  'word_contains','ség'),
 (2,'hu_ends_seg','„ség” végű szavak','Mondj egy szót, amely „ség”-re végződik!',
  'word_ends_with','ség'),
 (3,'hu_compound_haz','Összetett szavak','Mondj egy összetett szót, amelynek az utótagja „ház”!',
  'compound_ends_with','ház'),
 (4,'hu_synonym_kutya','Rokon értelmű szavak','Mondj egy szinonimát a „kutya” szóra az állat jelentésében!',
  'synonym','{"group":"dog.n.1","prompt":"kutya"}')
) x(n,k,title,prompt,kind,val);
commit;

-- Preview examples after data import and verification. No rows until then.
-- select * from public.qf_hu_answers('word_contains','ség');
-- select * from public.qf_hu_answers('word_suffix','-ség');
-- select * from public.qf_hu_answers('compound_ends_with','ház');
-- select * from public.qf_hu_answers('synonym','{"group":"dog.n.1","prompt":"kutya"}');
-- select * from public.qf_hu_answers('synonym','{"group":"dog.n.1","prompt":"kutya","register":"informal","include_near":true}');
-- select * from public.qf_hu_answers('letter_count_exact','{"letter":"sz","count":2}');
-- select * from public.qf_hu_answers('palindrome','true');
--
-- Optional examples ONLY. Supply the actual source revision for each entry.
-- select public.qf_add_hu_word('kávéház','<revision URL>',array['noun'],array['kávé','ház']);
-- select public.qf_add_hu_word('egészség','<revision URL>',array['noun'],null,'-ség');
-- select public.qf_add_hu_word('kutya','<revision URL>',array['noun']);
-- select public.qf_add_hu_word('eb','<revision URL>',array['noun']);
-- insert into public.dictionary_synonym_group(group_key,meaning,part_of_speech)
-- values ('dog.n.1','kutya mint háziállat','noun');
-- insert into public.dictionary_synonym_member(group_id,item_id,register,relation)
-- select g.id,w.item_id,'neutral','exact'
-- from public.dictionary_synonym_group g cross join public.dictionary_word w
-- where g.group_key='dog.n.1' and w.spelling in ('kutya','eb');
--
-- Review each quiz_item before setting verification to verified. Review both
-- group and member verified flags independently. Preview the number of eligible
-- answers before activating any game_topic. Keep topics with too few answers inactive.

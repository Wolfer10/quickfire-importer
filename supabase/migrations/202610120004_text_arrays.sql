begin;
create or replace function public.qf_catalog() returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object(
 'tables',coalesce((select jsonb_object_agg(t,cols) from (
   select table_name t,jsonb_object_agg(column_name,case when data_type='ARRAY' and udt_name='_text' then 'text[]' else data_type end) cols
   from information_schema.columns
   where table_schema='public' and (table_name in (
    'abbreviation','actor','album','animal_species','artist','artwork','athlete','author','award','book','brand',
    'chemical_element','city','color','competition','cooking_method','country','director','dish','drink','flag',
    'food_item','genre','geographic_feature','habitat','historical_event','historical_person','historical_state',
    'holiday','ingredient','invention','language','math_concept','measurement_unit','movie','music_artist',
    'national_park','organization','plant_species','profession','social_platform','song','sport','sports_team',
    'treaty','tv_series','war') or table_name in (select name from quickfire_private.lookups))
   and is_generated='NEVER'
   group by table_name
 ) c),'{}'),
 'predicates',coalesce((select jsonb_object_agg(predicate_key,value_kind) from public.predicate),'{}'),
 'saved',coalesce((select jsonb_object_agg(k,m) from (
    select distinct on (entity,provider,v->>'field') entity||':'||provider||':'||(v->>'field') k,v m
    from quickfire_private.import_log cross join lateral jsonb_array_elements(mappings) v
    order by entity,provider,v->>'field',id desc
 ) s),'{}'))
$$;

-- Only the server role can invoke this operation. SQL text is never accepted for execution.
create or replace function public.qf_import(
 entity text, provider text, mappings jsonb, records jsonb, administrator text,
 approved jsonb default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 catalog jsonb; cols jsonb; m jsonb; rec jsonb; data jsonb; v text; dest text;
 typ text; mode text; ref text; actual text; item bigint; ref_id bigint;
 statements jsonb:='[]'; used text[]:='{}'; planned text[]:='{}';
 fields text:='item_id'; expressions text:='r.item_id'; cmd text; target text;
begin
 if approved is not null then
  perform pg_advisory_xact_lock(48092117);
 end if;
 catalog:=public.qf_catalog();
 cols:=catalog->'tables'->entity;
 if entity !~ '^[a-z][a-z0-9_]{0,47}$' or entity like 'qf_ref_%'
    or not exists(select 1 from public.entity_type where type_key=entity)
    or jsonb_array_length(records) not between 1 and 10000
    or jsonb_array_length(mappings) not between 1 and 64 then
   raise exception 'Invalid import target';
 end if;
 for m in select value from jsonb_array_elements(mappings) loop
  dest:=m->>'name'; mode:=m->>'mode'; typ:=m->>'type';
  if dest is null or dest !~ '^[a-z][a-z0-9_]{0,39}$' or dest='item_id' or dest ~ '_id$'
    or typ is null or typ not in ('text','integer','bigint','numeric','boolean','date','double precision','real','smallint','character varying','text[]')
    or (typ='text[]' and mode<>'column')
    or mode is null or mode not in ('column','lookup','attribute','fact')
    or dest=any(used) then raise exception 'Invalid or repeated mapping'; end if;
  used:=array_append(used,dest);
  if mode='fact' then
   if (catalog->'predicates'->>dest) is distinct from (m->>'kind') or (m->>'kind') is null
    or (m->>'kind') not in ('integer','decimal','text','boolean','date') then raise exception 'Invalid predicate'; end if;
  end if;
  if mode in ('attribute','fact') then continue; end if;
  if cols is null or not (cols ? 'item_id') then raise exception 'Unsupported detail table'; end if;
  target:=dest;
  if mode='lookup' then
   ref:='qf_ref_'||dest; target:=dest||'_id'; typ:='bigint';
   if not exists(select 1 from quickfire_private.lookups where name=ref) then
    if to_regclass(format('public.%I',ref)) is not null then raise exception 'Reserved lookup name'; end if;
    statements:=statements||jsonb_build_array(
      format('CREATE TABLE public.%I (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, label text NOT NULL UNIQUE)',ref),
      format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',ref),
      format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',ref),
      format('GRANT SELECT ON public.%I TO service_role',ref));
    planned:=array_append(planned,ref);
   end if;
   if cols ? target and not exists(
     select 1 from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and c.conkey=array[a.attnum]
     where c.contype='f' and c.conrelid=to_regclass(format('public.%I',entity)) and a.attname=target
       and c.confrelid=to_regclass(format('public.%I',ref))
   ) then raise exception 'Unrelated foreign key'; end if;
  end if;
  actual:=cols->>target;
  if actual is null then
   statements:=statements||jsonb_build_array(format('ALTER TABLE public.%I ADD COLUMN %I %s',entity,target,typ)
     ||case when mode='lookup' then format(' REFERENCES public.%I(id)',ref) else '' end);
  elsif actual<>typ then raise exception 'Column type changed'; end if;
  fields:=fields||format(', %I',target);
  expressions:=expressions||format(', r.%I',target);
 end loop;
 if approved is null then return statements; end if;
 if approved<>statements then raise exception 'Schema changed since preview'; end if;
 for cmd in select jsonb_array_elements_text(statements) loop execute cmd; end loop;
 insert into quickfire_private.lookups select unnest(planned);
 for rec in select value from jsonb_array_elements(records) loop
  insert into public.quiz_item(entity_type_id,stable_key,name_hu,name_en,source_url,source_note,accepted_names,verification)
  select t.id,r.stable_key,r.name_hu,r.name_en,r.source_url,r.source_note,r.accepted_names,'human_review'
  from jsonb_populate_record(null::public.quiz_item,rec->'base') r
  join public.entity_type t on t.type_key=entity returning id into strict item;
  data:=jsonb_build_object('item_id',item);
  for m in select value from jsonb_array_elements(mappings) loop
   dest:=m->>'name'; mode:=m->>'mode'; v:=rec->'values'->>dest;
   if v is null then continue; end if;
   if mode='lookup' then
    ref:='qf_ref_'||dest;
    execute format('INSERT INTO public.%I(label) VALUES ($1) ON CONFLICT(label) DO NOTHING',ref) using v;
    execute format('SELECT id FROM public.%I WHERE label=$1',ref) into strict ref_id using v;
    data:=data||jsonb_build_object(dest||'_id',ref_id);
   elsif mode='column' then data:=data||jsonb_build_object(dest,rec->'values'->dest);
   else
    typ:=m->>'kind';
    if typ is null or typ not in ('integer','decimal','text','boolean','date') then raise exception 'Invalid value kind'; end if;
    if mode='attribute' then
     execute format('INSERT INTO public.item_attribute(item_id,attribute_key,%1$I) SELECT $1,$2,r.%1$I FROM jsonb_populate_record(null::public.item_attribute,$3) r','value_'||typ)
       using item,dest,jsonb_build_object('value_'||typ,v);
    else
     execute format('INSERT INTO public.fact(subject_item_id,predicate_id,value_kind,%1$I,stable_key,verification,source_note)
      SELECT $1,p.id,p.value_kind,r.%1$I,$2,''human_review'',$3 FROM public.predicate p CROSS JOIN jsonb_populate_record(null::public.fact,$4) r WHERE p.predicate_key=$5','value_'||typ)
       using item,(rec->'base'->>'stable_key')||':'||dest,rec->'base'->>'source_url',jsonb_build_object('value_'||typ,v),dest;
    end if;
   end if;
  end loop;
  if fields<>'item_id' then
   execute format('INSERT INTO public.%1$I (%2$s) SELECT %3$s FROM jsonb_populate_record(null::public.%1$I,$1) r',entity,fields,expressions) using data;
  end if;
 end loop;
 insert into quickfire_private.import_log(administrator,entity,provider,mappings,statements,imported)
 values(administrator,entity,provider,mappings,statements,jsonb_array_length(records));
 if statements<>'[]'::jsonb then notify pgrst,'reload schema'; end if;
 return jsonb_build_object('count',jsonb_array_length(records));
end $$;
revoke all on function public.qf_catalog(), public.qf_import(text,text,jsonb,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function public.qf_catalog(), public.qf_import(text,text,jsonb,jsonb,text,jsonb) to service_role;
notify pgrst,'reload schema';
-- Run as the function owner. Only trusted administrators may create objects in public.
do $fix$
begin
  if to_regclass('public.predicate') is null then
    raise exception 'Missing public.predicate. Check the project and base schema.';
  end if;
  if has_schema_privilege('anon', 'public', 'CREATE')
     or has_schema_privilege('authenticated', 'public', 'CREATE') then
    raise exception 'Unsafe public schema. Review CREATE grants before proceeding.';
  end if;
  alter function public.qf_import(text, text, jsonb, jsonb, text, jsonb)
    set search_path = pg_catalog, public, pg_temp;
end
$fix$;

commit;

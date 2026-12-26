-- Requires the original import and trigger-path migrations. No quiz rows are
-- changed by installation. Only the authenticated admin backend calls the RPCs.
begin;
do $$
begin
 if has_schema_privilege('anon','public','CREATE') or has_schema_privilege('authenticated','public','CREATE')
 then raise exception 'Review CREATE permissions on public first'; end if;
end $$;

create table if not exists quickfire_private.import_members(
 batch_id bigint not null references quickfire_private.import_log(id),
 item_id bigint not null, original jsonb not null,
 primary key(batch_id,item_id)
);
create index if not exists import_member_item on quickfire_private.import_members(item_id);
create table if not exists quickfire_private.reversal_log(
 id bigint generated always as identity primary key,
 batch_id bigint not null references quickfire_private.import_log(id),
 administrator text not null, applied_at timestamptz not null default now(),
 removed bigint[] not null, summary jsonb not null
);
create table if not exists quickfire_private.reversal_review(
 ticket uuid primary key default gen_random_uuid(), administrator text not null,
 batch_id bigint not null, expires timestamptz not null, preview jsonb not null
);
revoke all on quickfire_private.import_members,quickfire_private.reversal_review,
 quickfire_private.reversal_log from public,anon,authenticated;

-- Only entity detail tables used by the original batch are owned by it.
create or replace function quickfire_private.detail_table(b quickfire_private.import_log)
returns text language plpgsql stable set search_path=pg_catalog as $$
begin
 if not exists(select from jsonb_array_elements(b.mappings) m where m->>'mode' in ('column','lookup'))
 then return null; end if;
 if b.entity !~ '^[a-z][a-z0-9_]{0,47}$' or
    (public.qf_catalog()->'tables'->b.entity->>'item_id') is null then
  raise exception 'Unknown detail table';
 end if;
 return b.entity;
end $$;

-- Snapshot the exact row versions, including child identities. Additional
-- nullable columns created by later imports should not block an undo.
create or replace function quickfire_private.batch_state(ids bigint[], detail text)
returns table(item bigint, body jsonb)
language plpgsql stable set search_path=pg_catalog set timezone='UTC' as $$
begin
 return query execute format($query$
  with children as (
   select f.subject_item_id as owner,'facts' as kind,
          jsonb_build_array(f.xmin::text,jsonb_strip_nulls(to_jsonb(f))) as value
   from public.fact f where f.subject_item_id=any($1)
   union all
   select a.item_id,'attributes',jsonb_build_array(a.xmin::text,jsonb_strip_nulls(to_jsonb(a)))
   from public.item_attribute a where a.item_id=any($1)
   %s
  ), grouped as (
   select owner,kind,jsonb_agg(value order by value) as entries from children group by owner,kind
  ), related as (
   select owner,jsonb_object_agg(kind,entries) as payload from grouped group by owner
  )
  select q.id::bigint,jsonb_build_object('version',q.xmin::text,'base',jsonb_strip_nulls(to_jsonb(q)))
    ||coalesce(r.payload,'{}'::jsonb)
  from public.quiz_item q left join related r on r.owner=q.id where q.id=any($1)
 $query$,case when detail is null then '' else format(
  'union all select d.item_id,''details'',jsonb_build_array(d.xmin::text,jsonb_strip_nulls(to_jsonb(d)))
    from public.%I d where d.item_id=any($1)',detail) end)
 using ids;
end $$;

-- Wrap both write paths in one transaction. Reuse qf_import's own plan checks.
create or replace function public.qf_commit(entity text,provider text,mappings jsonb,
 records jsonb,administrator text,approved jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 b quickfire_private.import_log; ids bigint[]; detail text; n int; batch bigint;
begin
 perform pg_advisory_xact_lock(48092117);
 n:=jsonb_array_length(records);
 if n is null or n not between 1 and 10000 or approved is null or mappings is null
     or nullif(administrator,'') is null then raise exception 'Invalid commit'; end if;
 if mappings='[]'::jsonb then
  if approved<>'[]'::jsonb then raise exception 'Unexpected schema changes'; end if;
  with inserted as (
   insert into public.quiz_item(entity_type_id,stable_key,name_hu,name_en,source_url,source_note,accepted_names,verification)
   select t.id,r.stable_key,r.name_hu,r.name_en,r.source_url,r.source_note,r.accepted_names,'human_review'
   from jsonb_array_elements(records) v cross join lateral jsonb_populate_record(null::public.quiz_item,v->'base') r
   join public.entity_type t on t.type_key=entity returning id
  ) select array_agg(id::bigint) into ids from inserted;
  insert into quickfire_private.import_log(administrator,entity,provider,mappings,statements,imported)
  values(administrator,entity,provider,mappings,approved,n) returning * into b;
 else
  perform public.qf_import(entity,provider,mappings,records,administrator,approved);
  batch:=currval(pg_get_serial_sequence('quickfire_private.import_log','id'));
  select * into strict b from quickfire_private.import_log l where l.id=batch;
  select array_agg(q.id::bigint) into ids
  from jsonb_array_elements(records) x join public.quiz_item q on q.stable_key=x->'base'->>'stable_key'
  join quickfire_private.import_log l on l.id=batch and l.xmin=q.xmin;
 end if;
 if cardinality(ids) is distinct from n or b.imported<>n then raise exception 'Incomplete batch'; end if;
 detail:=quickfire_private.detail_table(b);
 insert into quickfire_private.import_members(batch_id,item_id,original)
 select b.id,item,body from quickfire_private.batch_state(ids,detail)
 where not exists(
  select from jsonb_array_elements(coalesce(body->'facts','[]')||coalesce(body->'attributes','[]')||coalesce(body->'details','[]')) v
  where v->>0 is distinct from body->>'version'
 );
 get diagnostics n = row_count;
 if n<>b.imported then raise exception 'Incomplete snapshot'; end if;
 return jsonb_build_object('count',n,'batch',b.id::text);
end $$;

create or replace function public.qf_history(before_id bigint default null)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',b.id::text,'date',b.applied_at,'provider',b.provider,'entity',b.entity,
   'count',b.imported,'admin',b.administrator,
   'tracked',exists(select from quickfire_private.import_members m where m.batch_id=b.id),
   'events',coalesce((select jsonb_agg(jsonb_build_object('date',r.applied_at,
    'admin',r.administrator,'count',cardinality(r.removed),'summary',r.summary,
    'ids',r.removed::text[]) order by r.id desc)
     from quickfire_private.reversal_log r where r.batch_id=b.id),'[]')
 ) order by b.id desc),'[]')
 from (select * from quickfire_private.import_log where before_id is null or id<before_id order by id desc limit 50) b
$$;

-- Collect every incoming FK, including CASCADE and SET NULL. Only the exact
-- owner links that we delete ourselves are exempt. Composite FKs use every key.
create or replace function quickfire_private.references_to(ids bigint[],detail text,locking boolean)
returns table(item bigint, dependency text)
language plpgsql set search_path=pg_catalog as $$
declare fk record; owner_col text;
begin
 for fk in
  select c.oid,c.conrelid,c.confrelid,c.conkey,c.confkey,n.nspname,t.relname,
    (select string_agg(format('s.%I=p.%I',a.attname,z.attname),' and ')
     from unnest(c.conkey,c.confkey) cols(src,dst)
     join pg_attribute a on a.attrelid=c.conrelid and a.attnum=cols.src
     join pg_attribute z on z.attrelid=c.confrelid and z.attnum=cols.dst) as cond,
    (select attname from pg_attribute where attrelid=c.conrelid and attnum=c.conkey[1]) as child_key
  from pg_constraint c join pg_class t on t.oid=c.conrelid join pg_namespace n on n.oid=t.relnamespace
  where c.contype='f' and c.confrelid in ('public.quiz_item'::regclass,'public.fact'::regclass,
    'public.item_attribute'::regclass,to_regclass(format('public.%I',coalesce(detail,'quiz_item'))))
  order by c.conrelid
 loop
  if fk.confrelid='public.quiz_item'::regclass and fk.nspname='public' and cardinality(fk.conkey)=1
   and (select attname from pg_attribute where attrelid=fk.confrelid and attnum=fk.confkey[1])='id'
   and ((fk.relname='fact' and fk.child_key='subject_item_id')
     or (fk.relname in ('item_attribute',detail) and fk.child_key='item_id')) then continue; end if;
  if locking then execute format('lock table %s in share mode nowait',fk.conrelid::regclass); end if;
  owner_col:=case fk.confrelid when 'public.quiz_item'::regclass then 'id'
    when 'public.fact'::regclass then 'subject_item_id' else 'item_id' end;
  return query execute format('select distinct p.%1$I::bigint,$2::text from %2$s p join %3$s s on %4$s where p.%1$I=any($1)',
    owner_col,fk.confrelid::regclass,fk.conrelid::regclass,fk.cond)
    using ids,fk.nspname||'.'||fk.relname;
 end loop;
end $$;

-- A legacy import has no recorded IDs. Require the exact transaction, timestamp,
-- full count, matching source metadata and an unambiguous single batch.
create or replace function quickfire_private.preview_revert(batch bigint,locking boolean)
returns jsonb language plpgsql set search_path=pg_catalog set timezone='UTC' as $$
declare
 b quickfire_private.import_log; detail text; tracked boolean; ids bigint[];
 version text; verified boolean:=true; items jsonb; removed bigint[]; problems jsonb;
begin
 select l.* into strict b from quickfire_private.import_log l where l.id=batch;
 select l.xmin::text into version from quickfire_private.import_log l where l.id=batch;
 detail:=quickfire_private.detail_table(b);
 if locking then
  lock table public.quiz_item,public.fact,public.item_attribute in share row exclusive mode nowait;
  if detail is not null then execute format('lock table public.%I in share row exclusive mode nowait',detail); end if;
 end if;
 select coalesce(array_agg(x),'{}') into removed from quickfire_private.reversal_log r,
  lateral unnest(r.removed) x where r.batch_id=batch;
 select array_agg(item_id order by item_id) into ids from quickfire_private.import_members where batch_id=batch;
 tracked:=ids is not null;
 if tracked then
  if cardinality(ids)<>b.imported then raise exception 'Incomplete membership'; end if;
 else
  select array_agg(q.id::bigint order by q.id) into ids
  from public.quiz_item q join public.entity_type t on t.id=q.entity_type_id
  where t.type_key=b.entity and q.created_at=b.applied_at
    and q.source_note like b.provider||' · %'
    and case b.provider
     when 'wikipedia' then q.stable_key='WP-'||split_part(q.source_note,' · ',2)
       and q.source_url ~ '^https://[a-z0-9-]+[.]wikipedia[.]org/wiki/'
     when 'movies' then q.stable_key='TMDB-'||split_part(q.source_note,' · ',2)
       and q.source_url='https://www.themoviedb.org/movie/'||split_part(q.source_note,' · ',2)
     when 'countries' then q.stable_key='RC-'||split_part(q.source_note,' · ',2)
       and q.source_url='https://api.restcountries.com/countries/v5/codes.alpha_2/'||split_part(q.source_note,' · ',2)
     else false end
    and not exists(select from quickfire_private.import_members m where m.item_id=q.id);
  verified:=coalesce(cardinality(ids),0)+cardinality(removed)=b.imported and version::bigint>2
   and (select count(*) from quickfire_private.import_log l where l.xmin::text=version)=1;
 end if;
 select coalesce(jsonb_object_agg(item::text,refs),'{}') into problems from (
   select item,string_agg(distinct dependency,', ' order by dependency) refs
    from quickfire_private.references_to(ids,detail,locking) group by item
 ) d;
 with candidates as (
  select i, s.body, m.original,coalesce(s.body,m.original) as display,
   case
    when s.body is null then 'Missing'
    when tracked and s.body is distinct from m.original then 'Modified or related records changed'
    when problems ? i::text then 'Referenced by '||(problems->>i::text)
    when not tracked and not verified then 'Incomplete or ambiguous legacy batch'
    when not tracked and (s.body->>'version'<>version or s.body->'base'->>'verification' is distinct from 'human_review')
     then 'Changed or transaction mismatch'
    when not tracked and exists(
     select from jsonb_array_elements(coalesce(s.body->'facts','[]')||coalesce(s.body->'attributes','[]')||coalesce(s.body->'details','[]')) v
     where v->>0<>version) then 'Related rows changed'
    when not tracked and (
     exists(select from jsonb_array_elements(s.body->'attributes') v where not exists(
      select from jsonb_array_elements(b.mappings) m1 where m1->>'mode'='attribute' and m1->>'name'=v->1->>'attribute_key'))
     or exists(select from jsonb_array_elements(s.body->'facts') v where not exists(
      select from jsonb_array_elements(b.mappings) m1 where m1->>'mode'='fact' and
        v->1->>'stable_key'=(s.body->'base'->>'stable_key')||':'||(m1->>'name')))
    ) then 'Unverified related records'
   end reason
  from unnest(ids) i left join quickfire_private.batch_state(ids,detail) s on s.item=i
  left join quickfire_private.import_members m on m.batch_id=batch and m.item_id=i
  where not (i=any(removed))
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i::text,'key',display->'base'->>'stable_key','name',display->'base'->>'name_hu',
   'url',display->'base'->>'source_url','reason',reason,
   'facts',coalesce((select jsonb_agg(concat_ws(' = ', f->1->>'stable_key',
     f->1->>('value_'||(f->1->>'value_kind')))) from jsonb_array_elements(display->'facts') f),'[]'),
   'attributes',coalesce((select jsonb_agg(concat_ws(' = ', a->1->>'attribute_key',
     coalesce(a->1->>'value_text',a->1->>'value_integer',a->1->>'value_decimal',a->1->>'value_date',a->1->>'value_boolean')))
     from jsonb_array_elements(display->'attributes') a),'[]'),
   'details',coalesce(jsonb_array_length(display->'details'),0)
  ) order by i),'[]') into items from candidates;
 return jsonb_build_object('batch',batch::text,'tracked',tracked,'entity',b.entity,
  'provider',b.provider,'date',b.applied_at,'originalCount',b.imported,'statements',b.statements,
  'mappings',b.mappings,'items',items,'verified',verified,'removed',cardinality(removed));
end $$;

create or replace function public.qf_review_reversal(batch bigint,administrator text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare review jsonb; token uuid;
begin
 review:=quickfire_private.preview_revert(batch,false);
 delete from quickfire_private.reversal_review where expires<now() or
   (batch_id=batch and reversal_review.administrator=qf_review_reversal.administrator);
 if exists(select from jsonb_array_elements(review->'items') v where v->>'reason' is null) then
  insert into quickfire_private.reversal_review(batch_id,administrator,expires,preview)
   values(batch,administrator,now()+interval '15 minutes',review) returning ticket into token;
 end if;
 return review||jsonb_build_object('ticket',token);
end $$;

create or replace function public.qf_revert(batch bigint,administrator text,ticket uuid,confirmation text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
 plan jsonb; ids bigint[]; detail text; facts int; attrs int; details int:=0; n int; result jsonb;
begin
 perform pg_advisory_xact_lock(48092117);
 select r.preview into plan from quickfire_private.reversal_review r
 where r.batch_id=batch and r.ticket=qf_revert.ticket and r.administrator=qf_revert.administrator
 and r.expires>clock_timestamp() for update;
 if plan is null then raise exception 'Review expired or unavailable'; end if;
 select array_agg((v->>'id')::bigint order by (v->>'id')::bigint) into ids
 from jsonb_array_elements(plan->'items') v where v->>'reason' is null;
 if ids is null or confirmation is distinct from
   (case when (plan->>'tracked')::boolean then 'REVERT ' else 'RECOVER ' end)||batch||' '||cardinality(ids)
 then raise exception 'Confirmation mismatch'; end if;
 if quickfire_private.preview_revert(batch,true) is distinct from plan then raise exception 'Reversal preview changed'; end if;
 select quickfire_private.detail_table(l) into detail from quickfire_private.import_log l where l.id=batch;
 if detail is not null then
  execute format('delete from public.%I where item_id=any($1)',detail) using ids;
  get diagnostics details=row_count;
 end if;
 delete from public.item_attribute where item_id=any(ids);
 get diagnostics attrs=row_count;
 delete from public.fact where subject_item_id=any(ids);
 get diagnostics facts=row_count;
 delete from public.quiz_item where id=any(ids);
 get diagnostics n=row_count;
 if n<>cardinality(ids) or exists(select from public.quiz_item where id=any(ids))
    or exists(select from public.fact where subject_item_id=any(ids))
    or exists(select from public.item_attribute where item_id=any(ids))
    or (select sum(jsonb_array_length(v->'facts'))<>facts or sum(jsonb_array_length(v->'attributes'))<>attrs
         or sum((v->>'details')::int)<>details from jsonb_array_elements(plan->'items') v where v->>'reason' is null)
 then raise exception 'Unexpected deletion count'; end if;
 result:=jsonb_build_object('count',n,'facts',facts,'attributes',attrs,'details',details,'legacy',not (plan->>'tracked')::boolean);
 insert into quickfire_private.reversal_log(batch_id,administrator,removed,summary) values(batch,administrator,ids,result);
 delete from quickfire_private.reversal_review where batch_id=batch;
 return result;
end $$;

-- Source signatures alone are insufficient evidence. Unlogged rows can
-- be inspected but can never be submitted to qf_revert.
create or replace function public.qf_unlogged(before_id bigint default null)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id::text,'date',created_at,'name',name_hu,
   'key',stable_key,'url',source_url,'entity',type_key) order by id desc),'[]')
 from (
  select q.id,q.created_at,q.name_hu,q.stable_key,q.source_url,t.type_key
  from public.quiz_item q join public.entity_type t on t.id=q.entity_type_id
  where (before_id is null or q.id<before_id)
   and q.stable_key ~ '^(WP-|TMDB-|RC-)' and q.source_note ~ '^(wikipedia|movies|countries) · '
   and not exists(select from quickfire_private.import_members m where m.item_id=q.id)
   and not exists(select from quickfire_private.import_log b where b.applied_at=q.created_at and b.entity=t.type_key)
  order by q.id desc limit 50
 ) candidates
$$;

revoke all on function quickfire_private.detail_table(quickfire_private.import_log),
 quickfire_private.batch_state(bigint[],text),quickfire_private.references_to(bigint[],text,boolean),
 quickfire_private.preview_revert(bigint,boolean) from public,anon,authenticated;
revoke all on function public.qf_commit(text,text,jsonb,jsonb,text,jsonb),public.qf_history(bigint),
 public.qf_review_reversal(bigint,text),public.qf_revert(bigint,text,uuid,text),public.qf_unlogged(bigint)
 from public,anon,authenticated;
grant execute on function public.qf_commit(text,text,jsonb,jsonb,text,jsonb),public.qf_history(bigint),
 public.qf_review_reversal(bigint,text),public.qf_revert(bigint,text,uuid,text),public.qf_unlogged(bigint)
 to service_role;
notify pgrst,'reload schema';
commit;

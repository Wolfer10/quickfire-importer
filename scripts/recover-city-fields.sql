-- Optional Supabase SQL Editor preview. Review the returned rows before
-- replacing the final ROLLBACK with COMMIT and running the entire script again.
-- Scope: Hungarian Wikipedia city items. Original data is retained.
begin;
alter table public.city add column if not exists county text,
                          add column if not exists postal_code text;
create temporary table city_values(item_id bigint, field text, val text) on commit drop;

insert into city_values
select item_id, case when attribute_key in ('county','varmegye','megye') then 'county' else 'postal_code' end,
       coalesce(value_text,value_integer::text)
from public.item_attribute
where attribute_key in ('county','varmegye','megye','postal_code','iranyitoszam','iranyitoszamok');

insert into city_values
select item_id,'postal_code',to_jsonb(c)->>'iranyitoszam' from public.city c;
do $$
begin
 if to_regclass('public.qf_ref_county') is not null then
  insert into city_values
  select c.item_id,'county',r.label from public.city c
  join public.qf_ref_county r on r.id::text=to_jsonb(c)->>'county_id';
 end if;
end $$;

-- Skip conflicting values and preserve all non-null destinations.
with candidates as (
 select item_id,field,min(val) as val from city_values
 where nullif(trim(val),'') is not null
 group by item_id,field having count(distinct val)=1
), proposed as (
 select q.id, max(v.val) filter(where field='county') as county,
              max(v.val) filter(where field='postal_code') as postal_code
 from public.quiz_item q join public.entity_type t on t.id=q.entity_type_id
 join candidates v on v.item_id=q.id
 where t.type_key='city' and q.stable_key like 'WP-%'
 and q.source_url like 'https://hu.wikipedia.org/wiki/%'
 group by q.id
)
insert into public.city as c(item_id,county,postal_code)
select id,county,postal_code from proposed
on conflict(item_id) do update
set county=coalesce(c.county,excluded.county),
    postal_code=coalesce(c.postal_code,excluded.postal_code)
where (c.county is null and excluded.county is not null)
   or (c.postal_code is null and excluded.postal_code is not null)
returning item_id,county,postal_code;
rollback;

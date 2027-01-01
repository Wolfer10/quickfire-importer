create function public.qf_publish_counties_flowers(
 p_key text, p_title text, p_title_en text, p_prompt text, p_type text, p_keys text[], p_review text default null
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 parent_key text := case p_type when 'city' then 'geography' else 'nature' end;
 cat text := parent_key||'/'||p_key;
 counties text[] := case p_key
   when 'hu_cities_west' then array['Győr-Moson-Sopron','Vas','Zala']
   when 'hu_cities_south' then array['Baranya','Somogy','Tolna']
   when 'hu_cities_north' then array['Borsod-Abaúj-Zemplén','Heves','Nógrád']
 end;
 cid bigint;
 items jsonb;
 ids bigint[];
 token text;
 active_ids bigint[];
begin
 if p_key is null or p_key !~ '^hu_[a-z0-9_]{2,56}$' or
    coalesce(length(trim(p_title)),0) not between 1 and 100 or
    coalesce(length(trim(p_title_en)),0) not between 1 and 100 or coalesce(length(trim(p_prompt)),0) not between 1 and 300 or
    p_type is null or not ((p_type='city' and counties is not null) or (p_type='plant_species' and p_key='hu_flowers')) or coalesce(cardinality(p_keys),0) not between 1 and 100 then
   raise exception 'Invalid question or selection';
 end if;
 if exists(select from public.game_topic where topic_key=p_key or category_key=cat or lower(trim(prompt))=lower(trim(p_prompt)))
    or exists(select from public.category where category_key=cat) then
   raise exception 'Question or category already exists';
 end if;
 if p_type='city' then
   perform 1 from public.city where county=any(counties) order by item_id for update;
   if (select count(*) from public.city where county=any(counties))<>cardinality(p_keys)
     then raise exception 'County membership changed'; end if;
 end if;
 select jsonb_agg(to_jsonb(s) order by s.id), array_agg(s.id order by s.id) into items,ids from (
   select q.id,q.stable_key,q.name_hu,q.name_en,q.accepted_names,q.verification,ct.county
   from public.quiz_item q join public.entity_type e on e.id=q.entity_type_id
   left join public.city ct on ct.item_id=q.id
   where q.stable_key=any(p_keys) and e.type_key=p_type and q.stable_key ~ '^WP-Q[0-9]+$'
    and (p_type='plant_species' or ct.county=any(counties))
    and q.verification in ('human_review','verified') and nullif(trim(q.name_hu),'') is not null
   order by q.id for update of q
 ) s;
 if coalesce(cardinality(ids),0)<>cardinality(p_keys) then raise exception 'Missing, duplicate or ineligible answer'; end if;
 if exists(select from public.quiz_item_category link join public.category c on c.id=link.category_id
     join public.game_topic t on t.category_key=c.category_key join public.quiz_item q on q.id=link.item_id
     where q.id=any(ids) and q.verification='human_review' and t.status='active') then
   raise exception 'Verification would affect another active topic';
 end if;
 token:=encode(sha256(convert_to(jsonb_build_array(p_key,p_title,p_title_en,p_prompt,p_type,items)::text,'UTF8')),'hex');
 if p_review is null then
   return jsonb_build_object('reviewCode',token,'answers',items,'topicKey',p_key,'prompt',p_prompt);
 end if;
 if token<>p_review then raise exception 'Question review changed'; end if;
 insert into public.category(category_key,name_hu,name_en,parent_id)
 values(cat,p_title,p_title_en,(select id from public.category where category_key=parent_key)) returning id into cid;
 insert into public.quiz_item_category(item_id,category_id) select unnest(ids),cid;
 update public.quiz_item set verification='verified' where id=any(ids) and verification='human_review';
 insert into public.game_topic(topic_key,title,prompt,category_key,type_key,filter_kind,letter_field,status,sort_order)
 select p_key,p_title,p_prompt,cat,p_type,'category','hu','active',coalesce(max(sort_order),0)+1 from public.game_topic;
 select array_agg(a.id order by a.id) into active_ids from public.game_answer_pool(p_key) a;
 if active_ids is distinct from ids then raise exception 'Unexpected playable answers'; end if;
 return jsonb_build_object('topicKey',p_key,'count',cardinality(ids),'status','active');
end
$$;
revoke all on function public.qf_publish_counties_flowers(text,text,text,text,text,text[],text) from public,anon,authenticated;
grant execute on function public.qf_publish_counties_flowers(text,text,text,text,text,text[],text) to service_role;
notify pgrst,'reload schema';

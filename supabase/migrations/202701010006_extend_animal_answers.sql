create function public.qf_extend_animal_answers(p_topic text,p_keys text[],p_review text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 cid bigint; prompt_text text; ids bigint[]; prior bigint[]; actual bigint[];
 incoming jsonb; previous jsonb; token text;
begin
 if p_topic is null or p_topic !~ '^hu_api_[a-z][a-z0-9_]{1,51}$'
 or coalesce(cardinality(p_keys),0) not between 1 and 100 then raise exception 'Invalid selection'; end if;
 select c.id,t.prompt into strict cid,prompt_text from public.game_topic t
 join public.category c using(category_key)
 where t.topic_key=p_topic and t.status='active' and t.type_key='animal_species' and t.filter_kind='category'
 and t.letter_field='hu' and t.category_key='general_knowledge/'||p_topic and t.game_category='nature'
 for update of t,c;
 if exists(select from public.game_topic where category_key='general_knowledge/'||p_topic and topic_key<>p_topic)
 then raise exception 'Category is shared'; end if;
 select array_agg(s.id order by s.id),jsonb_agg(to_jsonb(s) order by s.id) into ids,incoming from (
 select q.id,q.stable_key,q.name_hu,q.name_en,q.accepted_names,q.verification
 from public.quiz_item q join public.entity_type e on e.id=q.entity_type_id
 where q.stable_key=any(p_keys) and e.type_key='animal_species' and q.verification in ('verified','human_review')
 and nullif(trim(q.name_hu),'') is not null
 and not exists(select from public.quiz_item_category x where x.item_id=q.id and x.category_id=cid)
 and (q.verification='verified' or not exists(
 select from public.quiz_item_category x join public.category c on c.id=x.category_id
 join public.game_topic t on t.category_key=c.category_key and t.status='active' where x.item_id=q.id))
 order by q.id for update of q
 ) s;
 if cardinality(ids) is distinct from cardinality(p_keys) then raise exception 'Missing, duplicate or ineligible answer'; end if;
 select coalesce(array_agg(a.id order by a.id),'{}'),coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]')
 into prior,previous from public.game_answer_pool(p_topic) a;
 if exists(
   select 1 from (
    select a->>'stable_key' as k, regexp_replace(lower(regexp_replace(normalize(n,NFD),U&'[\0300-\036f]','','g')),'[^a-z0-9]','','g') as folded
    from jsonb_array_elements(previous||incoming) a
    cross join lateral jsonb_array_elements_text(jsonb_build_array(a->>'name_hu',a->>'name_en')||coalesce(nullif(a->'accepted_names','null'),'[]')) n
   ) names where folded<>'' group by folded having count(distinct k)>1
 ) then raise exception 'Conflicting playable aliases'; end if;
 token:=encode(sha256(convert_to(jsonb_build_array(p_topic,prompt_text,cid,previous,incoming)::text,'UTF8')),'hex');
 if p_review is null then return jsonb_build_object('topicKey',p_topic,'previous',cardinality(prior),'count',cardinality(ids),'reviewCode',token); end if;
 if token<>p_review then raise exception 'Review changed'; end if;
 insert into public.quiz_item_category(item_id,category_id) select unnest(ids),cid;
 update public.quiz_item set verification='verified' where id=any(ids) and verification='human_review';
 select array_agg(id order by id) into actual from public.game_answer_pool(p_topic);
 if actual is distinct from (select array_agg(x order by x) from unnest(prior||ids) x) then raise exception 'Unexpected answer pool'; end if;
 return jsonb_build_object('topicKey',p_topic,'count',cardinality(ids),'total',cardinality(actual));
end $$;
revoke all on function public.qf_extend_animal_answers(text,text[],text) from public,anon,authenticated;
grant execute on function public.qf_extend_animal_answers(text,text[],text) to service_role;
notify pgrst,'reload schema';

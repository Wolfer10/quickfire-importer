create or replace function public.qf_approve_board_answers(p_topic text,p_keys text[],p_review text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 cid bigint;
 ids bigint[];
 prior bigint[];
 actual bigint[];
 fingerprint text;
 token text;
 prompt_text text;
 n integer;
begin
 if p_topic is distinct from 'hu_cooperative_board_games' or coalesce(cardinality(p_keys),0) not between 1 and 10000
 then raise exception 'Invalid selection'; end if;
 select c.id,t.prompt into strict cid,prompt_text from public.game_topic t
 join public.category c on t.category_key=c.category_key
 where t.topic_key=p_topic and t.status='active' and t.type_key='board_game' and t.filter_kind='category'
 and c.category_key='pop_culture/'||p_topic for update of t,c;
 if exists(select from public.game_topic where category_key='pop_culture/'||p_topic and topic_key<>p_topic)
 then raise exception 'Category is shared'; end if;
 select array_agg(s.id order by s.id),encode(sha256(convert_to(jsonb_agg(to_jsonb(s) order by s.id)::text,'UTF8')),'hex')
 into ids,fingerprint from (
   select q.id,q.stable_key,q.name_hu,q.name_en,q.accepted_names,b.shared_outcome,b.play_styles
   from unnest(p_keys) k(key) join public.quiz_item q on q.stable_key=k.key
   join public.board_game b on b.item_id=q.id join public.entity_type e on e.id=q.entity_type_id
   where q.verification='human_review' and e.type_key='board_game' and q.stable_key='TJ-'||b.source_slug
     and 'Kooperatív'=any(b.play_styles) and nullif(trim(q.name_hu),'') is not null
     and not exists(select from public.quiz_item_category x where x.item_id=q.id)
   order by q.id for update of q,b
 ) s;
 if cardinality(ids) is distinct from cardinality(p_keys) or (select count(distinct x) from unnest(ids) x)<>cardinality(ids)
 then raise exception 'Selection differs from pending imports'; end if;
 select coalesce(array_agg(id order by id),'{}') into prior from public.game_answer_pool(p_topic);
 token:=encode(sha256(convert_to(jsonb_build_array(p_topic,prompt_text,cid,prior,fingerprint)::text,'UTF8')),'hex');
 if p_review is null then
   return jsonb_build_object('topicKey',p_topic,'prompt',prompt_text,'previous',cardinality(prior),'count',cardinality(ids),'reviewCode',token);
 end if;
 if token<>p_review then raise exception 'Review changed'; end if;
 insert into public.quiz_item_category(item_id,category_id) select unnest(ids),cid;
 update public.quiz_item q set verification='verified' from unnest(ids) i(id)
 where q.id=i.id and q.verification='human_review';
 get diagnostics n=row_count;
 select array_agg(id order by id) into actual from public.game_answer_pool(p_topic);
 if n<>cardinality(ids) or actual is distinct from (select array_agg(x order by x) from unnest(prior||ids) x)
 then raise exception 'Unexpected answer pool'; end if;
 return jsonb_build_object('topicKey',p_topic,'count',n,'total',cardinality(actual));
end
$$;
revoke all on function public.qf_approve_board_answers(text,text[],text) from public,anon,authenticated;
grant execute on function public.qf_approve_board_answers(text,text[],text) to service_role;
notify pgrst,'reload schema';

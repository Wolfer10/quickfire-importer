create function public.qfs_animal_topic_status(p_keys text[],p_status text,p_review text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare snapshot jsonb; token text; n int;
begin
 if p_status is null or p_status not in ('active','needs_data') or coalesce(cardinality(p_keys),0) not between 1 and 100
 or cardinality(p_keys)<>(select count(distinct k) from unnest(p_keys) k)
 then raise exception 'Invalid selection'; end if;
 select jsonb_agg(to_jsonb(s) order by s.topic_key) into snapshot from (
  select topic_key,prompt,status from public.game_topic
  where topic_key=any(p_keys) and topic_key ~ '^hu_api_[a-z][a-z0-9_]{1,51}$'
  and category_key='general_knowledge/'||topic_key and letter_field='hu'
  and type_key='animal_species' and game_category='nature'
  order by topic_key for update
 ) s;
 if coalesce(jsonb_array_length(snapshot),0)<>cardinality(p_keys) then raise exception 'Selection differs from animal topics'; end if;
 if p_status='active' and exists(
  select from public.game_topic t join public.category c using(category_key)
  where t.topic_key=any(p_keys) and not exists(
   select from public.quiz_item_category l join public.quiz_item q on q.id=l.item_id
   join public.entity_type e on e.id=q.entity_type_id
   where l.category_id=c.id and e.type_key='animal_species' and q.verification='verified')
 ) then raise exception 'No verified answers'; end if;
 token:=encode(sha256(convert_to(jsonb_build_array(p_status,snapshot)::text,'UTF8')),'hex');
 if p_review is null then return jsonb_build_object('topics',snapshot,'status',p_status,'reviewCode',token); end if;
 if token<>p_review then raise exception 'Review changed'; end if;
 update public.game_topic set status=p_status where topic_key=any(p_keys) and status<>p_status;
 get diagnostics n = row_count;
 return jsonb_build_object('count',n,'keys',p_keys,'status',p_status);
end $$;
revoke all on function public.qfs_animal_topic_status(text[],text,text) from public,anon,authenticated;
grant execute on function public.qfs_animal_topic_status(text[],text,text) to service_role;
notify pgrst,'reload schema';

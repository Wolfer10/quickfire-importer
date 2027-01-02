alter table public.game_topic
 add column game_category text,
 add column game_subcategory text,
 add constraint game_topic_rotation_pair check (
 (game_category is null and game_subcategory is null) or
 (game_category is not null and game_subcategory is not null and
 game_category in ('geography','science','history','language','literature','transport','sports','everyday','food','nature','entertainment','music') and game_subcategory ~ '^[a-z][a-z0-9_]{0,47}$'));

create function public.game_rotation_catalog()
returns table(topic_key text,title text,prompt text,category_key text,type_key text,letter_field text,letter_hint text,game_category text,game_subcategory text)
language sql stable security invoker set search_path=pg_catalog as $$
 select c.*,t.game_category,t.game_subcategory from public.game_topic_catalog() c
 join public.game_topic t using(topic_key) order by t.sort_order
$$;

create function public.qfs_classify(items jsonb,approval text default null)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare snapshot jsonb; token text; n int;
begin
 n:=jsonb_array_length(items);
 if n not between 1 and 200 or n<>(select count(distinct x->>'topicKey') from jsonb_array_elements(items) x)
 then raise exception 'Invalid classification selection'; end if;
 select jsonb_agg(to_jsonb(s) order by s.topic_key) into snapshot from (
  select t.topic_key,t.prompt,t.game_category,t.game_subcategory
  from public.game_topic t join jsonb_array_elements(items) x on t.topic_key=x->>'topicKey'
  where t.status='active' and t.letter_field='hu' and coalesce(t.letter_hint,'') !~* 'English names'
  order by t.topic_key for update of t
 ) s;
 if coalesce(jsonb_array_length(snapshot),0)<>n then raise exception 'Check active Hungarian topics'; end if;
 token:=encode(sha256(convert_to(jsonb_build_array(items,snapshot)::text,'UTF8')),'hex');
 if approval is null then return jsonb_build_object('count',n,'reviewCode',token,'previous',snapshot); end if;
 if approval<>token then raise exception 'Review changed'; end if;
 update public.game_topic t set game_category=x->>'category',game_subcategory=x->>'subcategory'
 from jsonb_array_elements(items) x where t.topic_key=x->>'topicKey';
 return jsonb_build_object('count',n);
end $$;

create function public.qfs_publish_rotation(sid uuid,who text,rev int,p jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare result jsonb; d jsonb;
begin
 result:=public.qfs_session('publish',sid,who,rev,p);
 d:=result->'body'->'draft';
 if d->>'category' is not null then
  update public.game_topic set game_category=d->>'category',game_subcategory=d->>'subcategory'
   where topic_key=d->>'topicKey';
  if not found then raise exception 'Missing topic'; end if;
 end if;
 return result;
end $$;
revoke all on function public.game_rotation_catalog(),public.qfs_classify(jsonb,text),public.qfs_publish_rotation(uuid,text,int,jsonb) from public,anon,authenticated;
grant execute on function public.game_rotation_catalog(),public.qfs_classify(jsonb,text),public.qfs_publish_rotation(uuid,text,int,jsonb) to service_role;
notify pgrst,'reload schema';

create function public.qfs_activation_conflicts(p_keys text[]) returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(jsonb_build_array(stable_key,topics) order by stable_key),'[]'::jsonb)
 from (
  select q.stable_key,array_agg(distinct t.topic_key order by t.topic_key) topics
  from public.quiz_item q
  join public.quiz_item_category link on link.item_id=q.id
  join public.category c on c.id=link.category_id
  join public.game_topic t on t.category_key=c.category_key
  where q.stable_key=any(p_keys) and q.verification='human_review' and t.status='active'
  group by q.stable_key
 ) conflicts
$$;
revoke all on function public.qfs_activation_conflicts(text[]) from public,anon,authenticated;
grant execute on function public.qfs_activation_conflicts(text[]) to service_role;
notify pgrst,'reload schema';

begin;
insert into public.entity_type(type_key,label_hu,label_en)
values ('board_game','Társasjáték','Board game');

create table public.board_game (
 item_id bigint primary key references public.quiz_item(id) on delete cascade,
 original_title text,
 play_styles text[],
 shared_outcome boolean,
 source_id text,
 release_year integer check (release_year between 1 and 9999)
);
comment on column public.board_game.shared_outcome is 'True when standard play has one shared win or loss. Null until rules are reviewed.';
alter table public.board_game enable row level security;
revoke all on public.board_game from public, anon, authenticated;
grant select,insert,update,delete on public.board_game to service_role;

do $migration$
declare
 ddl text := pg_get_functiondef('public.qf_catalog()'::regprocedure);
 marker text := '''book'',''brand''';
begin
 if position(marker in ddl)=0 or position('''board_game''' in ddl)>0 then
   raise exception 'Unexpected catalog allowlist';
 end if;
 execute replace(ddl,marker,'''board_game'','||marker);
 if not coalesce(public.qf_catalog()->'tables'->'board_game' @>
 '{"item_id":"bigint","play_styles":"text[]","shared_outcome":"boolean","source_id":"text","original_title":"text","release_year":"integer"}'::jsonb,false)
 then raise exception 'Board game fields missing from catalog'; end if;
end
$migration$;
notify pgrst,'reload schema';
commit;

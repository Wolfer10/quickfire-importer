alter table public.board_game rename column source_id to source_slug;
notify pgrst,'reload schema';

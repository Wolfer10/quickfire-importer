-- Run as the function owner. Only trusted administrators may create objects in public.
do $fix$
begin
  if to_regclass('public.predicate') is null then
    raise exception 'Missing public.predicate. Check the project and base schema.';
  end if;
  if has_schema_privilege('anon', 'public', 'CREATE')
     or has_schema_privilege('authenticated', 'public', 'CREATE') then
    raise exception 'Unsafe public schema. Review CREATE grants before proceeding.';
  end if;
  alter function public.qf_import(text, text, jsonb, jsonb, text, jsonb)
    set search_path = pg_catalog, public, pg_temp;
end
$fix$;

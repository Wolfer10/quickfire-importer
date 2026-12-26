// Optional disposable PostgreSQL fixture. No connection to Supabase.
import {createRequire} from 'node:module'
const {PGlite}=createRequire(process.argv[2]+'/package.json')('@electric-sql/pglite')
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
try{
await db.exec(`create role service_role;create role anon;create role authenticated;
create table entity_type(id int,type_key text); insert into entity_type values(1,'city');
create table quiz_item(id serial primary key,entity_type_id int,stable_key text unique,name_hu text,name_en text,source_url text,source_note text,accepted_names text[], verification text);
create table city(item_id int primary key,latitude numeric);
create table predicate(id serial,predicate_key text,value_kind text);insert into predicate(predicate_key,value_kind) values('population','integer');
create table fact(subject_item_id int,predicate_id int,value_kind text,value_integer bigint,stable_key text,verification text,source_note text);
create table item_attribute(item_id int,attribute_key text,value_text text);`)
await db.exec(fs.readFileSync('supabase/migrations/202610120001_import.sql','utf8'))
const maps=['lookup','column','fact','attribute','column'].map((mode,i)=>({field:'f'+i,mode,name:['county','area','population','nickname','latitude'][i],type:['text','numeric','bigint','text','numeric'][i],kind:i===2?'integer':'text'}))
const rows=[{base:{stable_key:'WP-Q1'},values:{county:'Pest',area:'123.2',population:'500',nickname:'test',latitude:25}}]
async function call(plan=null){
 return (await db.query("select qf_import('city','wikipedia',$1,$2,'test',$3) as result",[JSON.stringify(maps),JSON.stringify(rows),plan&&JSON.stringify(plan)])).rows[0].result
}
await db.exec('set role authenticated')
await assert.rejects(call(),/permission denied/)
await db.exec('reset role')
maps[0].name='bad; drop table city'
await assert.rejects(call(),/Invalid/)
maps[0].name='county'
const plan=await call()
assert.equal(plan.length,6)
await assert.rejects(call([]),/Schema changed/)
// Simulate the project's trigger resolving an unqualified predicate relation.
await db.exec(`create function validate_fact() returns trigger language plpgsql as $$
begin
 perform 1 from predicate where id=new.predicate_id;
 if not found then raise exception 'Unknown predicate'; end if;
 return new;
end $$;
create trigger validate_fact before insert on public.fact for each row execute function validate_fact();`)
await assert.rejects(call(plan),{code:'42P01',message:'relation "predicate" does not exist'})
assert.equal((await db.query('select * from public.quiz_item')).rows.length,0)
const fix=fs.readFileSync('supabase/migrations/202610120002_import_trigger_path.sql','utf8')
await db.exec('grant create on schema public to authenticated')
await assert.rejects(db.exec(fix),/Unsafe public schema/)
await db.exec('revoke create on schema public from authenticated')
await db.exec(fix)
await db.exec(fix)
await db.exec('set role authenticated')
await assert.rejects(call(),/permission denied/)
await db.exec('reset role')
assert.deepEqual(await call(),plan)
rows.push(rows[0])
await assert.rejects(call(plan),/duplicate key/)
assert.equal((await db.query("select to_regclass('public.qf_ref_county') as t")).rows[0].t,null)
rows.pop()
await call(plan)
assert.deepEqual(await call(),[])
const join=await db.query('select label,area,value_integer,value_text from city join qf_ref_county on county_id=id join fact on subject_item_id=city.item_id join item_attribute using(item_id)')
assert.deepEqual(join.rows,[{label:'Pest',area:'123.2',value_integer:500,value_text:'test'}])
assert.equal((await db.query('select * from quickfire_private.import_log')).rows.length,1)
const catalog=(await db.query('select public.qf_catalog() as data')).rows[0].data
assert.equal(catalog.saved['city:wikipedia:f0'].name,'county')
assert.equal(catalog.tables.city.area,'numeric')
console.log('Verified permissions, SQL validation, stale plan rejection, rollback, relational writes, catalog and history.')
}catch(e){console.error(e);process.exitCode=1}
await db.close()

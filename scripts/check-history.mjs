import {createRequire} from 'node:module'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const {PGlite}=createRequire(process.argv[2]+'/package.json')('@electric-sql/pglite')
const db=new PGlite()
async function scalar(sql,params=[]){
 return (await db.query('select '+sql+' as result',params)).rows[0].result
}
try{
await db.exec(`create role service_role;create role anon;create role authenticated;
create table entity_type(id int primary key,type_key text); insert into entity_type values(1,'city');
create table quiz_item(id serial primary key,entity_type_id int,stable_key text unique,name_hu text,name_en text,source_url text,source_note text,accepted_names text[], verification text,created_at timestamptz default now());
create table city(item_id int primary key references quiz_item on delete cascade,latitude numeric);
create table predicate(id serial,predicate_key text,value_kind text);insert into predicate(predicate_key,value_kind) values('population','integer');
create table fact(id serial primary key,subject_item_id int references quiz_item on delete cascade,predicate_id int,value_kind text,value_integer bigint,stable_key text,verification text,source_note text);
create table item_attribute(item_id int references quiz_item on delete cascade,attribute_key text,value_text text);
create table favorites(item_id int references quiz_item on delete cascade);
create table evidence(fact_id int references fact on delete set null);
insert into quiz_item(stable_key,entity_type_id,source_note) values('WP-Q0',1,'wikipedia · Q0');`)
const migrations='supabase/migrations/'
for(const file of fs.readdirSync(migrations).sort())await db.exec(fs.readFileSync(migrations+file,'utf8'))
const maps=['lookup','column','fact','attribute'].map((mode,i)=>({field:'f'+i,mode,name:['county','area','population','nickname'][i],type:['text','numeric','bigint','text'][i],kind:i===2?'integer':'text'}))
const row=n=>({base:{stable_key:'WP-Q'+n,name_hu:'City '+n,source_url:'https://hu.wikipedia.org/wiki/City_'+n,source_note:'wikipedia · Q'+n},values:{county:'Pest',area:'123.2',population:'500',nickname:'test'}})
const run=(fn,records,approved=null,mappings=maps)=>scalar(fn+"('city','wikipedia',$1,$2,'test',$3)",[JSON.stringify(mappings),JSON.stringify(records),approved&&JSON.stringify(approved)])
const review=id=>scalar("qf_review_reversal($1,'test')",[id])
const revert=(p,phrase,actor='test')=>scalar('qf_revert($1,$2,$3,$4)',[p.batch,actor,p.ticket,phrase])
const history=()=>scalar('qf_history()')
const initial=[row(1),row(2),row(3),row(4),row(5)]
const plan=await run('qf_import',initial)
const batch=await run('qf_commit',initial,plan)
const {batch:id}=batch
assert.equal((await history())[0].tracked,true)
assert.equal((await scalar('qf_unlogged()')).length,1)
let p=await review(id)
assert.equal(p.items.length,5)
assert.equal(p.items[0].reason,null)
assert.deepEqual(p.items[0].facts,['WP-Q1:population = 500'])
assert.equal(p.items[0].details,1)
assert.deepEqual(p.items[0].attributes,['nickname = test'])
await assert.rejects(revert(p,'no'),/Confirmation/)
await assert.rejects(revert(p,'REVERT '+id+' 5','other'),/unavailable/)
await db.exec(`update quiz_item set name_hu='modified' where id=2;
update city set area=5 where item_id=3;
insert into favorites values(4);
insert into evidence select id from fact where subject_item_id=5;`)
await assert.rejects(revert(p,'REVERT '+id+' 5'),/changed/)
assert.equal(await scalar('(select count(*)::int from quiz_item)'),6)
p=await review(id)
assert.match(p.items[0].reason,/Modified/)
assert.match(p.items[1].reason,/Modified/)
assert.match(p.items[2].reason,/favorites/)
assert.match(p.items[3].reason,/evidence/)
assert.equal(p.items[4].reason,null)
await db.exec(`create function fail_delete() returns trigger language plpgsql as $$
 begin raise exception 'Delete denied'; end $$;
 create trigger deny_delete before delete on quiz_item for each row execute function fail_delete();`)
await assert.rejects(revert(p,'REVERT '+id+' 1'),/Delete denied/)
for(const table of ['city','fact','item_attribute'])assert.equal(await scalar('(select count(*)::int from '+table+')'),5)
assert.equal((await history())[0].events.length,0)
await db.exec('drop trigger deny_delete on quiz_item; set role service_role')
const result=await revert(p,'REVERT '+id+' 1')
await db.exec('reset role')
assert.deepEqual(result,{count:1,details:1,facts:1,attributes:1,legacy:false})
await assert.rejects(revert(p,'REVERT '+id+' 1'),/unavailable/)
assert.equal(await scalar('(select count(*)::int from quiz_item)'),5)
assert.equal(await scalar('(select count(*)::int from qf_ref_county)'),1)
assert.deepEqual((await history())[0].events[0].ids,['6'])
const base=await run('qf_commit',[row(6)],[],[])
p=await review(base.batch)
assert.equal((await revert(p,'REVERT '+base.batch+' 1')).count,1)
await run('qf_import',[row(7)],[])
const legacy=(await history())[0]
assert.equal(legacy.tracked,false)
p=await review(legacy.id)
assert.equal(p.items[0].reason,null)
assert.equal((await revert(p,'RECOVER '+legacy.id+' 1')).legacy,true)
await run('qf_import',[row(8)],[])
await db.exec("update quiz_item set name_hu='preserve' where stable_key='WP-Q8'")
assert.equal((await review((await history())[0].id)).ticket,null)
await run('qf_import',[row(9),row(10)],[])
await db.exec("delete from quiz_item where stable_key='WP-Q9'")
p=await review((await history())[0].id)
assert.equal(p.verified,false)
assert.equal(p.ticket,null)
assert.match(p.items[0].reason,/Incomplete/)
await db.exec('set role authenticated')
await assert.rejects(history(),/permission denied/)
await assert.rejects(review(id),/permission denied/)
await assert.rejects(revert(p,'RECOVER '+legacy.id+' 1'),/permission denied/)
await db.exec('reset role')
const shared=['nationality','occupation'].map((name,i)=>({name,field:'Manual · '+name,mode:'column',type:i?'text':'text[]',kind:'text'}))
const example=[{base:row(9999).base,values:{nationality:['Hungarian','American'],occupation:'inventor'}}]
const ddl=await run('qf_import',example,null,shared)
assert.equal(ddl.length,2)
await run('qf_commit',example,ddl,shared)
assert.deepEqual((await db.query('select nationality,occupation from city where occupation is not null')).rows,[example[0].values])
assert.deepEqual(await run('qf_import',example,null,shared),[])
console.log('Verified history, modified rows, CASCADE and SET NULL blockers, stale and replayed tickets, basic and mapped undo, legacy recovery, audit and role restrictions.')
}catch(e){console.error(e.message,e.where,e.position,e.internalQuery,e.stack?.slice(0,350));process.exitCode=1}
await db.close()

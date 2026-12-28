// Optional disposable PostgreSQL fixture. No connection to Supabase.
import {createRequire} from 'node:module'
const {PGlite}=createRequire(process.argv[2]+'/package.json')('@electric-sql/pglite')
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema quickfire_private;
 create table entity_type(id bigint,type_key text);
 insert into entity_type values(1,'general_item'),(2,'other');
 create table quiz_item(stable_key text primary key,entity_type_id bigint,name_hu text,name_en text,accepted_names text[],updated_at timestamptz default now());
 insert into quiz_item values ('a',1,'Cat','Cat',array['Cat','old']),('b',1,'Dog','Dog',array['Dog']),('c',2,'Fox','Fox',array['Fox']);
`)
for(const file of ['202610120005_bulk_names','202612280001_bulk_aliases','202612280002_agent_aliases'])
 await db.exec(fs.readFileSync('supabase/migrations/'+file+'.sql','utf8'))
const run=async(edits,code=null)=>(await db.query("select qf_bulk_names('general_item',$1,'admin',$2) result",[JSON.stringify(edits),code])).rows[0].result
const edits=[{id:'a',addAliases:['kitty',' KITTY ','old','Fox']}]
const preview=await run(edits)
assert.equal(preview.crossTopic.length,1)
assert.deepEqual(preview.changes[0].after,{hu:'Cat',en:'Cat',aliases:['Cat','old','kitty','Fox']})
assert.equal((await run([{id:'a',addAliases:['dog']}])).reviewCode,null)
assert.equal((await run([...edits,{id:'b',addAliases:['Kitty']}])).duplicates.length,2)
assert.equal((await run(edits,preview.reviewCode)).count,1)
await assert.rejects(run(edits,preview.reviewCode),/Review changed/)
await assert.rejects(run(edits,(await run(edits)).reviewCode),/No changes/)
assert.deepEqual((await run([{id:'a',hu:'Macska',addAliases:['cica']}])).changes[0].after.aliases.sort(),['Cat','Macska','old','kitty','Fox','cica'].sort())
const agentRun=async(edits,code=null)=>(await db.query("select qf_bulk_names('general_item',$1,'agent:quickfire',$2) result",[JSON.stringify(edits),code])).rows[0].result
const aliases=[{id:'a',addAliases:['cica']}]
await assert.rejects(agentRun(aliases,(await run(aliases)).reviewCode),/Review changed/)
const rename=[{id:'a',hu:'Macska',addAliases:['cica']}]
await assert.rejects(agentRun(rename,(await agentRun(rename)).reviewCode),/Review changed/)
assert.equal((await agentRun(aliases,(await agentRun(aliases)).reviewCode)).count,1)
await db.close()
console.log('Alias checks passed')

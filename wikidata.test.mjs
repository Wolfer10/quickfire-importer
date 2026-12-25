import test from 'node:test'
import assert from 'node:assert/strict'
import {build,presets} from './query.mjs'
import {runQuery} from './wikidata.mjs'

test('all templates build bounded queries with both labels',()=>{
 for(const filters of Object.values(presets)){
   const query=build(filters,'both',10)
   assert.match(query,/SELECT DISTINCT \?item \?en \?hu/)
   assert.match(query,/LIMIT 10$/)
   assert.doesNotMatch(query,/OPTIONAL/)
 }
})
test('missing translation filter, typed conditions and external IDs',()=>{
 const q=build([['P577','year>','1999'],['P17','≠','Q28']],'missing',50,'P4947')
 assert.match(q,/YEAR\(\?v0\) > 1999/)
 assert.match(q,/FILTER NOT EXISTS/)
 assert.match(q,/!BOUND\(\?hu\)/)
 assert.match(q,/wdt:P4947/)
 assert.throws(()=>build([['P17','=','Hungary']],'any',10))
 assert.throws(()=>build([['P17','missing','']],'any',10))
})
test('preview respects column order, blanks and row cap',async()=>{
 await assert.rejects(runQuery('DELETE WHERE {}'),/SELECT/)
 const result=await runQuery('SELECT * WHERE {}',async()=>({ok:true,json:async()=>({
   head:{vars:['en','hu']},results:{bindings:Array(501).fill({en:{value:'Hungary'}})}
 })}))
 assert.deepEqual(result.rows[0],['Hungary',''])
 assert.equal(result.rows.length,500)
 assert.equal(result.truncated,true)
})
import {fetchActors} from './actors.mjs'
test('category follows continuation, deduplicates pages and retains unlinked actors',async()=>{
 let count=0
 const rows=await fetchActors(async url=>{
   const params=new URL(url).searchParams
   assert.equal(params.get('gcmtitle'),'Kategória:Magyar színészek')
   if(count++)assert.equal(params.get('gcmcontinue'),'next')
   const page={pageid:1,title:'Z',pageprops:{wikibase_item:'Q1'}}
   return {ok:true,json:async()=>count===1?{query:{pages:[page]},continue:{gcmcontinue:'next'}}:
     {query:{pages:[page,{pageid:2,title:'A'}]}}}
 })
 assert.deepEqual(rows,[['A','',2],['Z','Q1',1]])
})
import {titles} from './actors.mjs'
test('table names ignore headquarters and repeated terms, accepting both bold styles',()=>{
 assert.deepEqual(titles('hu-parks','{|\n|[[Park]]||[[Town]]\n|}'),['Park'])
 assert.deepEqual(titles('hu-leaders',"== Lista ==\n|'''[[One]]'''\n|[[Two|'''Name''']]\n|'''[[One]]'''"),['One','Two'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {games,parseGames} from './board-games.mjs'
import {reviewImport} from './imports.mjs'
import {run} from './scripts/quickfire.mjs'

const card=path=>'<h3 itemprop="name"><a href="/tarsasjatek/'+path+'" itemprop="url">Árnyék &amp; fény társasjáték</a></h3>'
const html=card('example-2020').repeat(2)+card('example/kiegeszito/other')+
 '<a href="/tarsasjatek/mechanizmus/kooperativ/2">Következő oldal</a></boardgame-search>'
const result=parseGames(html,1)
test('cooperative discovery preserves provenance and holds uncertain paths',async()=>{
 const data=await games({q:'kooperativ'},async(url,options)=>{
  assert.equal(url,'https://tarsasjatekok.com/tarsasjatek/mechanizmus/kooperativ')
  assert.equal(options.redirect,'error')
  return new Response(html)
 })
 assert.equal(data.next,2)
 assert.equal(data.held.length,1)
 assert.equal(data.rows.length,1)
 assert.equal(data.rows[0].hu,'Árnyék & fény')
 assert.deepEqual(data.rows[0].fields,{source_slug:'example-2020',play_styles:['Kooperatív']})
 await assert.rejects(games({q:'https://example.org'}),/kooperativ/)
 assert.throws(()=>parseGames('changed layout',1),/layout/)
})
test('board games retain their provider and require valid source links',async()=>{
 const env={SUPABASE_SECRET_KEY:'mock'}
 const input={source:'tarsasjatekok',rows:result.rows,entity:'board_game'}
 const types=[{id:1,type_key:'board_game'}]
 const mock=async url=>Response.json(url.includes('entity_type?')?types:[])
 const preview=await reviewImport(input,false,env,mock)
 assert.equal(preview.samples[0].stable_key,'TJ-example-2020')
 await assert.rejects(reviewImport({...input,rows:[{...input.rows[0],url:'https://example.org'}]},false,env,mock),/identity/)
 await assert.rejects(reviewImport(input,true,env,mock),/Map board/)
 const report=await run({agent:true,origin:'mock',post:async(route,body)=>{
  assert.equal(body.source,input.source)
  if(route==='/search')return result
  if(route==='/preview')return preview
  if(route==='/catalog')return {tracking:true,catalog:{tables:{board_game:{item_id:'bigint',source_slug:'text',play_styles:'text[]'}},saved:{},predicates:{}}}
  assert.equal(route,'/plan')
  assert.deepEqual(body.mappings.map(m=>m.name),['source_slug','play_styles'])
  return {statements:[],token:'a'.repeat(64)}
 }},'review',{source:input.source,q:'kooperativ',entity:'board_game'})
 assert.equal(report.held.length,1)
 assert.equal(report.next,2)
 assert.equal(report.reviewCode.length,64)
})

test('hosted page batches stop at the last link and keep single-page mode',async()=>{
 const fetchPage=async url=>new Response(url.endsWith('/2')?card('second')+'</boardgame-search>':html)
 const batch=await games({q:'kooperativ',allPages:true},fetchPage)
 assert.deepEqual(batch.pages.map(p=>p.stats.page),[1,2])
 assert.equal(batch.next,null)
 assert.equal((await games({q:'kooperativ'},fetchPage)).next,2)
})
test('full search follows continuations, deduplicates and rejects loops',async()=>{
 const options={source:'tarsasjatekok',q:'kooperativ',allPages:true}
 const second={...result,stats:{page:2},rows:[...result.rows,{id:'second'}],held:[],next:null}
 const api={post:async(_,input)=>input.page===1?{pages:[result],next:2}:{pages:[second],next:null}}
 const all=await run(api,'search',options)
 assert.deepEqual(all.stats,{pages:2,candidates:2,held:1,repeated:2})
 assert.equal(all.rows[1].sourcePage,2)
 second.next=2
 await assert.rejects(run(api,'search',options),/pagination/)
 second.next=null
 second.held=result.held
 second.rows=result.rows
 await assert.rejects(run(api,'search',options),/Repeated/)
})

test('large previews use bounded hosted checks and retain global duplicate indices',async()=>{
 const rows=Array.from({length:5001},(_,i)=>({id:String(i),hu:'Game '+i,en:''}))
 rows.at(-1).hu='GAME 0'
 const calls=[]
 const api={post:async(route,input)=>{
   if(route==='/search')return {pages:[{rows,stats:{page:1},held:[],next:null}],next:null}
   assert.equal(route,'/preview')
   calls.push(input.rows.length)
   const duplicates=calls.length===1?[{i:1,match:'Incoming row 1'}]:[]
   return {fresh:input.rows.map((_,i)=>i).filter(i=>!duplicates.length||i!==1),duplicates}
 }}
 const config={source:'tarsasjatekok',q:'kooperativ',allPages:true,entity:'board_game'}
 const preview=await run(api,'review',config)
 assert.deepEqual(calls,[5000,1])
 assert.equal(preview.duplicates[0].i,5000)
 assert.equal(preview.fresh.length,5000)
 assert.equal(preview.reviewCode,undefined)
 await assert.rejects(run(api,'confirm',config),/preview only/)
})

test('only explicit empty results beyond the last linked page end a scan',()=>{
 const empty=page=>'searchResult: '+JSON.stringify({data:[],filtered_total:'13',limit:12,page}).replaceAll('"','&quot;')+', usePager: true</boardgame-search>'
 assert.equal(parseGames(empty(3),3).stats.sourceTotal,13)
 assert.throws(()=>parseGames(empty(2),2),/No game cards/)
 assert.throws(()=>parseGames(empty(3),4),/No game cards/)
 assert.throws(()=>parseGames('</boardgame-search>',3),/No game cards/)
})

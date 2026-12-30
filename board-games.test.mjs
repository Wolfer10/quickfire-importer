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

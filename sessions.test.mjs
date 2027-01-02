import test from 'node:test'
import assert from 'node:assert/strict'
import {lint,similar,sessionRequest} from './sessions.mjs'
const row={stable_key:'WP-Q1',name_hu:'Mérleg',name_en:'Libra',accepted_names:['mérleg']}
test('scope collisions to normalized playable names in this selection',()=>{
 assert.equal(lint([row],1).errors.length,0)
 const r=lint([row,{...row,stable_key:'another',name_hu:'MER-LEG'}],3)
 assert.ok(r.errors.some(e=>e[0]==='coverage'))
 assert.ok(r.errors.some(e=>e[0]==='alias-collision'))
 assert.ok(lint([{...row,name_hu:'Ω'}],1).errors.length)
 assert.ok(lint([row,row],2).errors.length)
})
test('similarity ignores accents',()=>{
 assert.equal(similar('Merleg',[{topic_key:'x',prompt:'Mondj egy mérleget!',title:'Mérleg'}])[0].score,1)
})
test('session collects paginated sources, blocks stale approval and reports existing names',async()=>{
 let body,version=0
 const rpc=async(name,p)=>{
  if(name==='qfs_types')return ['general_item']
  if(name==='game_topic_catalog')return []
  if(name==='qfs_search')return {rows:p.p.names?[row]:[]}
  if(p.op==='create')body=p.p
  return {version:++version,body}
 }
 const provider=async({cursor})=>({rows:[{id:cursor?'Q3':'Q2',title:cursor?'Kos':'Mérleg',hu:cursor?'Kos':'Mérleg',en:cursor?'Aries':'Libra',url:'https://hu.wikipedia.org/wiki/'+(cursor?'Kos':'Merleg')}],next:cursor?null:'more'})
 const d={topicKey:'hu_api_example',type:'general_item',title:'Teszt',titleEn:'Test',prompt:'Mondj egy csillagképet!'}
 const run=(action,x)=>sessionRequest('/import-session/'+action,x,'agent',rpc,provider)
 const r=await run('prepare',{draft:d,expected:2,source:{q:'test'}})
 assert.equal(r.stage,'ready')
 assert.equal(r.externalNames,1)
 assert.equal(r.new,2)
 await assert.rejects(run('commit',{sessionId:r.sessionId,reviewCode:'bad'}))
 const blocked=await run('prepare',{draft:d,expected:3,source:{q:'test'}})
 assert.equal(blocked.stage,'blocked')
 assert.equal(blocked.reviewCode,undefined)
})

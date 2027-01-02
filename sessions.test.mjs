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

test('compact catalog and independent manifest reconciliation',async()=>{
 const rpc=async (name,p)=>name==='qfs_session'?{version:1,body:p.p}:name==='game_topic_catalog'?[{topic_key:'old',prompt:'Old',title:'Title'}]:
  name==='qfs_types'?['general_item']:name==='qfs_search'?{rows:[{...row,type_key:'general_item'}],total:1}:null
 assert.deepEqual(await sessionRequest('/questions-compact',{},'agent',rpc),{questions:[['old','Old']]})
 const draft={topicKey:'hu_api_example',type:'general_item',title:'Teszt',titleEn:'Test',prompt:'Mondj egy csillagképet!'}
 const item={draft,names:['missing'],expected:1}
 const call=items=>sessionRequest('/import-session/batch',{action:'prepare',items},'agent',rpc)
 assert.equal((await call([item])).results[0].issues[0][0],'missing')
 await assert.rejects(call([item,item]))
 await assert.rejects(call(Array(11).fill(item)))
 assert.equal((await call([{...item,draft:{...draft,keys:['WP-Q1']}}])).results[0].stage,'blocked')
})
test('batch isolates failures, preserves order and shares catalog reads',async()=>{
 let reads=0
 const rpc=async(name,p)=>{
  if(name==='game_topic_catalog'){reads++;return []}
  if(name==='qfs_types')return ['general_item']
  if(name==='qfs_search')return {rows:[{...row,type_key:'general_item'}],total:1}
  if(name==='qfs_session')return {version:1,body:p.p}
 }
 const items=Array.from({length:10},(_,i)=>({draft:{topicKey:'hu_api_q'+i,type:'general_item',title:'Teszt',titleEn:'Test',prompt:'Prompt '+i},names:[i===1?'unknown':'merleg'],expected:1}))
 const {results}=await sessionRequest('/import-session/batch',{action:'prepare',items},'agent',rpc)
 assert.equal(reads,1)
 assert.equal(results.length,10)
 assert.equal(results[1].stage,'blocked')
 assert.equal(results.filter(r=>r.stage==='ready').length,9)
 assert.ok(results[0].reviewCode)
 assert.equal(results[0].rows,undefined)
})

test('pending answers linked to live topics block preparation before import',async()=>{
 let linked=true,checks=0
 const rpc=async(name,p)=>{
  if(name==='game_topic_catalog')return []
  if(name==='qfs_types')return ['general_item']
  if(name==='qfs_search')return {rows:[{...row,type_key:'general_item',verification:'human_review'}],total:1}
  if(name==='qfs_activation_conflicts'){
   checks++
   assert.deepEqual(p.p_keys,[row.stable_key])
   return linked?[[row.stable_key,['old_topic']]]:[]
  }
  assert.equal(p.op,'create')
  return {version:1,body:p.p}
 }
 const item={draft:{topicKey:'hu_api_example',type:'general_item',title:'Teszt',titleEn:'Test',prompt:'Teszt kérdés?',keys:[row.stable_key]},expected:1}
 const blocked=await sessionRequest('/import-session/prepare',item,'agent',rpc)
 assert.equal(blocked.stage,'blocked')
 assert.equal(blocked.reviewCode,undefined)
 assert.deepEqual(blocked.issues[0],['cross-topic-activation',row.stable_key,['old_topic']])
 linked=false
 const batch=await sessionRequest('/import-session/batch',{items:[item],action:'prepare'},'agent',rpc)
 assert.equal(batch.results[0].stage,'ready')
 assert.equal(checks,2)
})

test('rotation updates require explicit valid pairs, unique topics and a separate review',async()=>{
 const items=[{topicKey:'hu_sports',category:'sports',subcategory:'disciplines'}]
 const call=(op,input)=>sessionRequest('/rotation-'+op,input,'agent',(name,p)=>p)
 assert.deepEqual((await call('review',{items})).items,items)
 await assert.rejects(call('confirm',{items}))
 await assert.rejects(call('review',{items:[...items,...items]}))
 await assert.rejects(call('review',{items:[{...items[0],category:'bad'}]}))
 assert.equal((await call('confirm',{items,reviewCode:'a'.repeat(64)})).approval,'a'.repeat(64))
})

test('batch resolves alternate titles, reuses legacy bilingual identities and holds ambiguity',async()=>{
 const item={draft:{topicKey:'hu_api_example',type:'book',title:'Könyv',titleEn:'Books',prompt:'Könyv?'},expected:1,names:['Mérleg'],source:{q:'test',titles:['A-b']}}
 let duplicates=false
 const rpc=async(name,p)=>{
  if(name==='game_topic_catalog')return []
  if(name==='qfs_types')return ['book']
  if(name==='qfs_search'){
   const r={...row,stable_key:'legacy',type_key:'book',verification:'verified'}
   return {rows:p.p.entity?[r,...duplicates?[{...r,stable_key:'other'}]:[]]:[]}
  }
  return {version:1,body:p.p}
 }
 const provider=async({titles})=>({rows:titles.includes('A-B')?[{id:'Q3',original:'A-B',title:'A–B',hu:'Mérleg',en:'Libra',url:'https://hu.wikipedia.org/wiki/A'}]:[]})
 const run=async()=> (await sessionRequest('/import-session/batch',{action:'prepare',items:[item]},'agent',rpc,provider)).results[0]
 const ok=await run()
 assert.equal(ok.stage,'ready')
 assert.equal(ok.new,0)
 duplicates=true
 assert.equal((await run()).stage,'blocked')
})
test('batch verification compares live labels and reads the catalog once',async()=>{
 let reads=0
 const items=['a','b'].map(c=>({sessionId:c.repeat(36)}))
 const rpc=async(name,p)=>{
  if(name==='game_rotation_catalog'){
   reads++
   return items.map(({sessionId},i)=>({topic_key:sessionId,game_category:'music',game_subcategory:i?'artists':'albums'}))
  }
  return {version:1,body:{active:true,stage:'published',expected:1,keys:[row.stable_key],pool:[row],answers:[row],
   draft:{topicKey:p.sid,category:'music',subcategory:'albums'}}}
 }
 const {results}=await sessionRequest('/import-session/batch',{action:'verify',items},'agent',rpc)
 assert.equal(reads,1)
 assert.equal(results[0].verified,true)
 assert.equal(results[1].verified,false)
 assert.deepEqual(results[1].rotation,['music','artists'])
})

test('animal topic deactivation checks the exact scope and approval',async()=>{
 const input={keys:['hu_api_bears'],status:'needs_data'}
 const rpc=(name,p)=>{assert.equal(name,'qfs_animal_topic_status');return p}
 const call=(op,p)=>sessionRequest('/animal-topic-status-'+op,p,'agent',rpc)
 assert.equal((await call('review',input)).p_review,null)
 await assert.rejects(call('confirm',input))
 await assert.rejects(call('review',{...input,keys:['hu_api_bears','hu_api_bears']}))
 assert.equal((await call('confirm',{...input,reviewCode:'a'.repeat(64)})).p_status,'needs_data')
})

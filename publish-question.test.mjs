import test from 'node:test'
import assert from 'node:assert/strict'
import {publishQuestion} from './publish-question.mjs'
const draft={topicKey:'hu_test',title:'Teszt',titleEn:'Test',prompt:'Mondj egy játékot!',type:'board_game',keys:['TJ-example']}
test('question approval cannot be smuggled into review or omitted from publish',async()=>{
 const rpc=(name,args)=>{assert.equal(name,'qf_publish_question');return args}
 const reviewCode='a'.repeat(64)
 assert.equal((await publishQuestion(draft,false,rpc)).p_review,null)
 assert.equal((await publishQuestion({...draft,reviewCode},true,rpc)).p_review,reviewCode)
 await assert.rejects(publishQuestion({...draft,reviewCode},false,rpc))
 await assert.rejects(publishQuestion(draft,true,rpc))
 for(const fields of [{keys:[]},{keys:['TJ-a','TJ-a']},{keys:['WP-a']},{type:'city'},{prompt:' '},{status:'active'}])
   await assert.rejects(publishQuestion({...draft,...fields},false,rpc))
})

import {approveAnswers} from './publish-question.mjs'
test('bulk answer approval requires a scoped explicit review',async()=>{
 const input={topicKey:'hu_cooperative_board_games',keys:Array.from({length:9149},(_,i)=>'TJ-game-'+i)}
 const rpc=(name,args)=>{assert.equal(name,'qf_approve_board_answers');return args}
 const reviewCode='b'.repeat(64)
 assert.equal((await approveAnswers(input,false,rpc)).p_review,null)
 assert.equal((await approveAnswers({...input,reviewCode},true,rpc)).p_keys.length,9149)
 await assert.rejects(approveAnswers(input,true,rpc))
 await assert.rejects(approveAnswers({...input,reviewCode},false,rpc))
 for(const fields of [{topicKey:'hu_other'},{keys:[]},{keys:['TJ-x','TJ-x']},{keys:['WP-a']},{keys:Array(10001).fill('TJ-a')}])
   await assert.rejects(approveAnswers({...input,...fields},false,rpc))
})

test('city and flower publishing restricts topic and source while preserving board game checks',async()=>{
 const rpc=(name,args)=>{assert.equal(name,'qf_publish_counties_flowers');return args}
 for(const [type,topicKey] of [['city','hu_cities_west'],['city','hu_cities_south'],['city','hu_cities_north'],['plant_species','hu_flowers']]){
  const input={...draft,type,topicKey,keys:['WP-Q123']}
  assert.equal((await publishQuestion(input,false,rpc)).p_type,type)
  await assert.rejects(publishQuestion({...input,keys:['TJ-game']},false,rpc))
  await assert.rejects(publishQuestion({...input,topicKey:'hu_other'},false,rpc))
  await assert.rejects(publishQuestion({...input,keys:['WP-Q123','WP-Q123']},false,rpc))
 }
})

test('topic selection restricts types and Olympic keys',async()=>{
 for(const [type,topicKey] of [['sport','hu_sports'],['language','hu_spoken_languages'],['profession','hu_professions']]){
  const input={...draft,type,topicKey,keys:['WP-Q123']}
  const rpc=name=>name
  assert.equal(await publishQuestion(input,false,rpc),'qf_publish_topic_selection')
  await assert.rejects(publishQuestion({...input,topicKey:'hu_test'},false,rpc))
  input.keys=['quickfire-olympics:úszás']
  if(type==='sport')assert.equal(await publishQuestion(input,false,rpc),'qf_publish_topic_selection')
  else await assert.rejects(publishQuestion(input,false,rpc))
 }
})

test('API topics bind one catalog type and exact saved keys to review',async()=>{
 const input={...draft,topicKey:'hu_api_singers',type:'singer',keys:['artist:Ági','WP-Q42']}
 const rpc=(name,args)=>{assert.equal(name,'qf_publish_api_topic');return args}
 assert.equal((await publishQuestion(input,false,rpc)).p_review,null)
 const reviewCode='b'.repeat(64)
 const result=await publishQuestion({...input,reviewCode},true,rpc)
 assert.deepEqual(result.p_keys,input.keys)
 assert.equal(result.p_review,reviewCode)
 for(const invalid of [{type:'dictionary_word'},{type:'Bad type'},{topicKey:'hu_api_'},{keys:[' ']},{keys:['x','x']},{reviewCode}])
  await assert.rejects(publishQuestion({...input,...invalid},false,rpc))
 await assert.rejects(publishQuestion(input,true,rpc))
})

test('existing animal questions route to guarded review and approval',async()=>{
 const {approveAnswers}=await import('./publish-question.mjs')
 const request={topicKey:'hu_api_desert_animals',keys:['WP-Q123','legacy:fox']}
 const rpc=(name,args)=>{assert.equal(name,'qf_extend_animal_answers');return args}
 assert.equal((await approveAnswers(request,false,rpc)).p_review,null)
 const reviewCode='b'.repeat(64)
 assert.equal((await approveAnswers({...request,reviewCode},true,rpc)).p_review,reviewCode)
 await assert.rejects(approveAnswers(request,true,rpc))
 await assert.rejects(approveAnswers({...request,keys:['WP-Q123','WP-Q123']},false,rpc))
})

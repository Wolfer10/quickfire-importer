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

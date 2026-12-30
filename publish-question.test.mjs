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

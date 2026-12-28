import test from 'node:test'
import assert from 'node:assert/strict'
import {browseQuestions} from './questions.mjs'
import handler from './hosted.mjs'
import {run} from './scripts/quickfire.mjs'

const env={SUPABASE_SECRET_KEY:'sb_secret_mock'}
const result=(rows,range,status=200)=>Response.json(rows,{status,headers:{'Content-Range':range}})

test('agent lists questions with exact counts independent of page length',async t=>{
 const origin='https://example.github.io'
 const key='x'.repeat(32)
 Object.assign(process.env,env,{PAGES_ORIGIN:origin,QUICKFIRE_AGENT_KEY:key})
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   assert.equal(options.headers.Prefer,'count=exact')
   assert.equal(options.headers.Authorization,undefined)
   const params=Object.fromEntries(url.searchParams)
   if(url.pathname.endsWith('/game_topic_catalog')){
     assert.deepEqual(params,{order:'topic_key.asc',offset:'2',limit:'2'})
     return result([{topic_key:'movies'},{topic_key:'other'}],'2-3/7',206)
   }
   assert.deepEqual(params,{select:'id',limit:'1'})
   return JSON.parse(options.body).p_topic_key==='movies'?result([{id:4}],'0-0/5300',206):result([],'*/0')
 })
 const api={post:(route,input)=>handler({method:'POST',headers:{origin,authorization:'Quickfire '+key},body:{route,input}},
   {setHeader(){},status(code){throw Error(String(code))},json(data){return data}})}
 const data=await run(api,'questions',{page:2,pageSize:2})
 assert.deepEqual(data.questions,[{topic_key:'movies',answerCount:5300},{topic_key:'other',answerCount:0}])
 assert.equal(data.totalPages,4)
 assert.equal(data.hasMore,true)
})

test('answer pages use stable ordering and preserve aliases on the last page',async()=>{
 const answer={id:7,name_hu:'Alma',name_en:'Apple',accepted_names:['alma']}
 const api={post:(route,input)=>browseQuestions(route,input,env,async(url,options)=>{
   assert.equal(url.pathname,'/rest/v1/rpc/game_answer_pool')
   assert.deepEqual(JSON.parse(options.body),{p_topic_key:'fruits'})
   assert.deepEqual(Object.fromEntries(url.searchParams),{order:'id.asc',offset:'4',limit:'2'})
   return result([answer],'4-4/5',206)
 })}
 const input={topicKey:'fruits',page:3,pageSize:2}
 assert.deepEqual(await run(api,'answers',input),{...input,answers:[answer],total:5,totalPages:3,hasMore:false})
})

test('invalid inputs fail before lookup, out-of-range pages are empty and missing counts fail',async()=>{
 for(const input of [{topicKey:null},{topicKey:' '},{page:0},{pageSize:101},{page:1.2},{page:'1'},{page:Number.MAX_SAFE_INTEGER}]){
   await assert.rejects(browseQuestions('/answers',{topicKey:'movies',...input},env),/topicKey|page/)
 }
 const data=await browseQuestions('/answers',{topicKey:'movies',page:2},env,async()=>result({},'*/3',416))
 assert.deepEqual(data.answers,[])
 assert.equal(data.total,3)
 await assert.rejects(browseQuestions('/questions',{},env,async()=>result([],'*/*')),/exact count/)
})

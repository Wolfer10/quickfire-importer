import {ImportError} from './imports.mjs'

export async function browseQuestions(route,input,env=process.env,request=fetch){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new ImportError('Expected an input object.')
 const listing=route==='/questions'
 const {page=1,pageSize=listing?20:50,topicKey}=input
 const max=listing?50:100
 const offset=(page-1)*pageSize
 if(!Number.isSafeInteger(page)||page<1||!Number.isInteger(pageSize)||pageSize<1||pageSize>max||!Number.isSafeInteger(offset+pageSize))
   throw new ImportError('Use a positive integer page and a pageSize from 1 to '+max+'.')
 if(!listing&&(typeof topicKey!=='string'||!topicKey.trim()||topicKey.length>200))
   throw new ImportError('Provide a topicKey from /questions.')
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)throw Error('Configure the Supabase server key.')
 const headers={apikey:key,'Content-Type':'application/json',Prefer:'count=exact'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 const signal=AbortSignal.timeout(45000)

 async function read(name,args,query){
   const url=new URL('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/rpc/'+name)
   url.search=new URLSearchParams(query)
   const response=await request(url,{method:'POST',headers,body:JSON.stringify(args),signal,redirect:'error'})
   const range=response.headers.get('content-range')
   const count=range?.match(/\/(\d+)$/)
   if(!count||!Number.isSafeInteger(Number(count[1])))throw Error('Missing exact count from '+name)
   const total=Number(count[1])
   if(response.status===416&&query.offset>=total)return {total,rows:[]}
   if(!response.ok)throw Error('Supabase lookup failed for '+name)
   return {total,rows:await response.json()}
 }
 const info=total=>({page,pageSize,total,totalPages:Math.ceil(total/pageSize),hasMore:offset+pageSize<total})
 if(!listing){
   const {total,rows}=await read('game_answer_pool',{p_topic_key:topicKey},{order:'id.asc',offset,limit:pageSize})
   return {topicKey,answers:rows,...info(total)}
 }
 const {total,rows}=await read('game_topic_catalog',{},{order:'topic_key.asc',offset,limit:pageSize})
 const questions=[]
 // Request only one ID per count and bound concurrent database work.
 for(let i=0;i<rows.length;i+=5){
   const batch=await Promise.all(rows.slice(i,i+5).map(async topic=>{
     const pool=await read('game_answer_pool',{p_topic_key:topic.topic_key},{select:'id',limit:1})
     return {...topic,answerCount:pool.total}
   }))
   questions.push(...batch)
 }
 return {questions,...info(total)}
}

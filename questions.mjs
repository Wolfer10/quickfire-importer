import {ImportError} from './imports.mjs'

const fold=text=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()

function matches(row,listing,term){
 const fields=listing?[row.topic_key,row.title,row.prompt]:[row.name_hu,row.name_en,...(row.accepted_names??[])]
 return fields.some(field=>typeof field==='string'&&fold(field).includes(term))
}

export async function browseQuestions(route,input,env=process.env,request=fetch){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new ImportError('Expected an input object.')
 const listing=route==='/questions'
 const {page=1,pageSize=listing?20:50,topicKey,search=''}=input
 if(typeof search!=='string'||search.length>200)throw new ImportError('Use a search string of up to 200 characters.')
 const term=fold(search.trim())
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
 // Filter before paging. The RPCs return unfiltered totals and may cap each
 // response, so advance by the actual batch length and retain only this page.
 async function readPage(name,args,order){
   if(!term)return read(name,args,{order,offset,limit:pageSize})
   const rows=[]
   let start=0,total=0
   for(;;){
     const batch=await read(name,args,{order,offset:start,limit:1000})
     for(const row of batch.rows){
       if(!matches(row,listing,term))continue
       if(total>=offset&&rows.length<pageSize)rows.push(row)
       total++
     }
     start+=batch.rows.length
     if(start>=batch.total)return {rows,total}
     if(!batch.rows.length)throw Error('Incomplete search results from '+name)
   }
 }

 const info=total=>({page,pageSize,total,totalPages:Math.ceil(total/pageSize),hasMore:offset+pageSize<total})
 if(!listing){
   const {total,rows}=await readPage('game_answer_pool',{p_topic_key:topicKey},'id.asc')
   return {topicKey,answers:rows,...info(total)}
 }
 const {total,rows}=await readPage('game_topic_catalog',{},'topic_key.asc')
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

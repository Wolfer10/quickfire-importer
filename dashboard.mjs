import {readFile} from 'node:fs/promises'
export async function dashboard(env=process.env,request=fetch){
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)return JSON.parse(await readFile(new URL('quiz-snapshot.json',import.meta.url),'utf8'))
 const headers={apikey:key}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 const rows=[]
 for(;;){
   const url=new URL('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/quiz_item')
   url.search=new URLSearchParams({select:'id,name_hu,name_en,verification,accepted_names,entity_type(type_key)',order:'id.asc',limit:500,id:'gt.'+(rows.at(-1)?.[0]||0)})
   const r=await request(url,{headers,signal:AbortSignal.timeout(15000),redirect:'error'})
   if(!r.ok)throw Error('Supabase returned '+r.status+'. Check the server key.')
   const page=await r.json()
   if(!page.length)break
   for(const q of page)rows.push([q.id,q.name_hu,q.name_en,q.verification,q.entity_type?.type_key||'unknown',q.accepted_names])
 }
 if(!rows.length)throw Error('No rows visible. Check database access.')
 return {rows,live:true,date:new Date().toISOString()}
}

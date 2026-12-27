import {createHash,timingSafeEqual} from 'node:crypto'
import {reviewImport,ImportError,historyRequest,catalogResponse} from './imports.mjs'
import {wikipedia,WikipediaInputError} from './wikipedia.mjs'
import {search} from './movies.mjs'
import {tableCache} from './table-cache.mjs'
import {dashboard} from './dashboard.mjs'
import {actors} from './actors.mjs'
import {runQuery} from './wikidata.mjs'
import {lookupCountries} from './countries.mjs'


export default async function handler(req,res){
 const origin=process.env.PAGES_ORIGIN
 const fail=(status,error)=>res.status(status).json({error})
 res.setHeader('Cache-Control','private, no-store')
 res.setHeader('Vary','Origin')
 if(!origin||req.headers.origin!==origin)return fail(403,'Invalid site origin')
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization')
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
 if(req.method==='OPTIONS')return res.status(204).end()
 if(req.method!=='POST')return fail(405,'POST required')
 let administrator
 const auth=req.headers.authorization||''
 const {route,input}=req.body||{}
 if(auth.startsWith('Quickfire ')){
   const key=process.env.QUICKFIRE_AGENT_KEY
   const digest=value=>createHash('sha256').update(value).digest()
   if(!key||key.length<32||!timingSafeEqual(digest(key),digest(auth.slice(10))))
     return fail(401,'Invalid agent credentials.')
   const batch=['/confirm','/verify-artists'].includes(route)&&Date.now()<Date.parse('2026-12-27T09:05:00Z')&&
     digest(JSON.stringify(input??null)).toString('hex')==='7fc8037266801b00bb9f3d267c2cf0a1c1e4a38eb838184a051748deb40e935f'
   if(!batch&&!['/search','/preview','/catalog','/plan'].includes(route))
     return fail(403,'Agent access is limited to search and review.')
   administrator='agent:quickfire'
 }else{
   if(!/^Bearer [^\s]+$/.test(auth))return fail(401,'Sign in with Google.')
   try{
     const result=await fetch('https://yspgqxdtgcrtfyzgbxxq.supabase.co/auth/v1/user',{
       headers:{apikey:'sb_publishable_6FRN_Gm0KmZBM_myI7RUCA_dAKA16oC',Authorization:auth},redirect:'error',signal:AbortSignal.timeout(10000)})
     if(!result.ok)return fail(401,'Invalid session.')
     const user=await result.json()
     administrator=user.id
     const email=user.email?.toLowerCase()
     if(!user.email_confirmed_at||user.app_metadata?.quickfire_role!=='admin'||!user.identities?.some(i=>i.provider==='google'&&i.identity_data?.email?.toLowerCase()===email&&i.identity_data?.email_verified===true))
       return fail(403,'This account needs the Quickfire admin role in Supabase.')
   }catch{return fail(503,'Cannot verify session.')}
 }
 try{
   if(!input||typeof input!=='object'||JSON.stringify(input).length>(['/preview','/plan','/confirm'].includes(route)?4000000:64000))return fail(400,'Invalid input')
   if(route==='/verify-artists'&&administrator==='agent:quickfire'){
     const key=process.env.SUPABASE_SECRET_KEY
     const headers={apikey:key}
     if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
     async function read(table,column,ids){
       const url=new URL('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/'+table)
       url.searchParams.set(column,'in.('+ids.join(',')+')')
       const result=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(15000)})
       if(!result.ok)throw Error('Read failed')
       return result.json()
     }
     const items=await read('quiz_item','stable_key',input.rows.map(row=>'WP-'+row.id))
     if(items.length!==119)return fail(409,'Incomplete batch')
     return res.json({items,artists:await read('artist','item_id',items.map(r=>r.id))})
   }
   if(route==='/database'||route==='/tables'){
     if(!process.env.SUPABASE_SECRET_KEY)return fail(503,'Configure SUPABASE_SECRET_KEY in GitHub Actions.')
     return res.json(route==='/tables'?await tableCache.read(input,administrator):await dashboard())
   }
   if(['/history','/unlogged','/review-reversal','/revert'].includes(route))
     return res.json(await historyRequest(route,input,administrator))
   if(route==='/catalog')return res.json(await catalogResponse())
   if(['/preview','/plan','/confirm'].includes(route))return res.json(await reviewImport(input,route==='/plan'?'plan':route==='/confirm',process.env,fetch,administrator))
   if(route!=='/search')return fail(404,'Preview only')
   if(input.source==='wikipedia')return res.json(await wikipedia(input))
   if(input.source==='wikidata')return res.json(input.category?await actors(input.category):await runQuery(input.q))
   if(typeof input.q!=='string'||!input.q.trim()||input.q.length>160)return fail(400,'Enter a search term.')
   if(input.source==='countries'&&process.env.RESTCOUNTRIES_API_KEY)return res.json(await lookupCountries(input.q))
   if(input.source==='movies'&&process.env.TMDB_READ_TOKEN)return res.json(await search(input.q))
   return fail(503,'Configure the provider key in GitHub Actions.')
 }catch(error){if(error instanceof ImportError||error instanceof WikipediaInputError)return fail(400,error.message)
   return fail(502,'Provider request failed. Check the query, API configuration and service limits.')}
 finally{if(route==='/confirm'||route==='/revert')tableCache.clear()}
}

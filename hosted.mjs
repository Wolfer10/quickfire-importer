import {search} from './server.mjs'
import {tableView} from './tables.mjs'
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
 const auth=req.headers.authorization||''
 if(!/^Bearer [^\s]+$/.test(auth))return fail(401,'Sign in with Google.')
 const allowed=(process.env.ADMIN_EMAILS||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean)
 if(!allowed.length)return fail(403,'Set ADMIN_EMAILS in the github-pages environment.')
 try{
   const result=await fetch('https://yspgqxdtgcrtfyzgbxxq.supabase.co/auth/v1/user',{
     headers:{apikey:'sb_publishable_6FRN_Gm0KmZBM_myI7RUCA_dAKA16oC',Authorization:auth},redirect:'error',signal:AbortSignal.timeout(10000)})
   if(!result.ok)return fail(401,'Invalid session.')
   const user=await result.json()
   const email=user.email?.toLowerCase()
   if(!user.email_confirmed_at||!allowed.includes(email)||!user.identities?.some(i=>i.provider==='google'&&i.identity_data?.email?.toLowerCase()===email&&i.identity_data?.email_verified===true))
     return fail(403,'This account is not approved.')
 }catch{return fail(503,'Cannot verify session.')}
 try{
   const {route,input}=req.body||{}
   if(!input||typeof input!=='object'||JSON.stringify(input).length>64000)return fail(400,'Invalid input')
   if(route==='/database'||route==='/tables'){
     if(!process.env.SUPABASE_SECRET_KEY)return fail(503,'Configure SUPABASE_SECRET_KEY in GitHub Actions.')
     return res.json(route==='/tables'?await tableView(input.table):await dashboard())
   }
   if(route!=='/search')return fail(404,'Preview only')
   if(input.source==='wikidata')return res.json(input.category?await actors(input.category):await runQuery(input.q))
   if(typeof input.q!=='string'||!input.q.trim()||input.q.length>160)return fail(400,'Enter a search term.')
   if(input.source==='countries'&&process.env.RESTCOUNTRIES_API_KEY)return res.json(await lookupCountries(input.q))
   if(input.source==='movies'&&process.env.TMDB_READ_TOKEN)return res.json(await search(input.q))
   return fail(503,'Configure the provider key in GitHub Actions.')
 }catch{return fail(502,'Provider request failed. Check the query, API configuration and service limits.')}
}

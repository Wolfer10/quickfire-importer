import {timingSafeEqual,createHash} from 'node:crypto'
import {search} from './server.mjs'
import {tableView} from './tables.mjs'
import {dashboard} from './dashboard.mjs'
import {actors} from './actors.mjs'
import {runQuery} from './wikidata.mjs'
import {lookupCountries} from './countries.mjs'

const digest=s=>createHash('sha256').update(s).digest()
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
 const password=process.env.DASHBOARD_PASSWORD
 if(!password||password.length<20)return fail(503,'Configure a strong dashboard password.')
 if(!timingSafeEqual(digest(req.headers.authorization||''),digest('Bearer '+password)))return fail(401,'Incorrect dashboard password.')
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

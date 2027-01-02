import {sessionRequest,sessionRoutes} from './sessions.mjs'
import {publishQuestion,approveAnswers} from './publish-question.mjs'
import {games} from './board-games.mjs'
import {searchTable} from './table-search.mjs'
import {browseQuestions} from './questions.mjs'
import {dictionaryRequest} from './wiktionary.mjs'
import {bulkEdit} from './bulk-edit.mjs'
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
   const trackedImport=route==='/confirm'&&['wikipedia','movies','countries','tarsasjatekok'].includes(input?.source)&&
     !input.allowLegacy&&(input.mappings===undefined||Array.isArray(input.mappings)&&(
       !input.mappings.length||input.mappings.length<=64&&input.mappings.every(m=>m?.mode==='column')&&
       typeof input.approval==='string'&&/^[a-f0-9]{64}$/.test(input.approval)))
   const dictionaryImport=route==='/confirm'&&input?.source==='wiktionary'&&
     typeof input.reviewCode==='string'&&input.reviewCode.length===64&&
     Object.keys(input).every(k=>['source','edition','category','cursor','words','ids','reviewCode','mappings'].includes(k))&&
     (input.mappings===undefined||(Array.isArray(input.mappings)&&!input.mappings.length))
   const aliasConfirm=route==='/bulk-edit/confirm'&&Array.isArray(input?.edits)&&input.edits.length>0&&
     input.edits.every(edit=>edit&&Array.isArray(edit.addAliases)&&!Object.hasOwn(edit,'hu')&&!Object.hasOwn(edit,'en'))
   if(!sessionRoutes.includes(route)&&!trackedImport&&!dictionaryImport&&!aliasConfirm&&!['/review-answers','/approve-answers','/review-question','/publish-question','/table-search','/questions','/answers','/search','/preview','/catalog','/plan','/bulk-edit','/bulk-edit/preview'].includes(route))
     return fail(403,'Agent access is limited to search, review, tracked base or reviewed column imports, reviewed Wiktionary imports and alias additions.')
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
   if(!input||typeof input!=='object'||JSON.stringify(input).length>(['/review-answers','/approve-answers','/bulk-edit','/bulk-edit/preview','/bulk-edit/confirm','/preview','/plan','/confirm'].includes(route)?4000000:64000))return fail(400,'Invalid input')
   if(sessionRoutes.includes(route))return res.json(await sessionRequest(route,input,administrator))
   if(input.source==='wiktionary'&&['/search','/preview','/confirm'].includes(route))
     return res.json(await dictionaryRequest(route,input,administrator))
   if(route==='/review-answers'||route==='/approve-answers')return res.json(await approveAnswers(input,route==='/approve-answers'))
   if(route==='/review-question'||route==='/publish-question')return res.json(await publishQuestion(input,route==='/publish-question'))
   if(route==='/table-search')return res.json(await searchTable(input))
   if(route==='/questions'||route==='/answers')return res.json(await browseQuestions(route,input))
   if(route==='/database'||route==='/tables'){
     if(!process.env.SUPABASE_SECRET_KEY)return fail(503,'Configure SUPABASE_SECRET_KEY in GitHub Actions.')
     return res.json(route==='/tables'?await tableCache.read(input,administrator):await dashboard())
   }
   if(['/history','/unlogged','/review-reversal','/revert'].includes(route))
     return res.json(await historyRequest(route,input,administrator))
   if(['/bulk-edit','/bulk-edit/preview','/bulk-edit/confirm'].includes(route))
     return res.json(await bulkEdit(route,input,administrator))
   if(route==='/catalog')return res.json(await catalogResponse())
   if(['/preview','/plan','/confirm'].includes(route))return res.json(await reviewImport(input,route==='/plan'?'plan':route==='/confirm',process.env,fetch,administrator))
   if(route!=='/search')return fail(404,'Preview only')
   if(input.source==='tarsasjatekok')return res.json(await games(input))
   if(input.source==='wikipedia')return res.json(await wikipedia(input))
   if(input.source==='wikidata')return res.json(input.category?await actors(input.category):await runQuery(input.q))
   if(typeof input.q!=='string'||!input.q.trim()||input.q.length>160)return fail(400,'Enter a search term.')
   if(input.source==='countries'&&process.env.RESTCOUNTRIES_API_KEY)return res.json(await lookupCountries(input.q))
   if(input.source==='movies'&&process.env.TMDB_READ_TOKEN)return res.json(await search(input.q))
   return fail(503,'Configure the provider key in GitHub Actions.')
 }catch(error){if(error instanceof ImportError||error instanceof WikipediaInputError)return fail(400,error.message)
   return fail(502,'Provider request failed. Check the query, API configuration and service limits.')}
 finally{if(route==='/animal-topic-status-confirm'||route==='/import-session/batch'&&['commit','publish'].includes(input?.action)||route==='/import-session/commit'||route==='/import-session/publish'||route==='/approve-answers'||route==='/publish-question'||route==='/bulk-edit/confirm'||route==='/confirm'||route==='/revert')tableCache.clear()}
}

import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {scanTables,tableSummary,tableRows} from '../table-rows.mjs'
import {listGroups} from '../sources.mjs'
import {suggestUnique,describePlan} from '../mapping.mjs'

const local='http://127.0.0.1:4317'
export function client(env=process.env,request=fetch){
 const agent=env.QUICKFIRE_AGENT_KEY
 const hosted=env.QUICKFIRE_API_ORIGIN||(agent?'https://quickfire-importer-api.vercel.app':undefined)
 const origin=hosted?new URL(hosted).origin:local
 const headers={'Content-Type':'application/json',Origin:hosted?'https://wolfer10.github.io':local}
 if(hosted){
  if(!origin.startsWith('https://')||origin!==hosted.replace(/\/$/,'')||(!agent&&!env.QUICKFIRE_ACCESS_TOKEN))
   throw Error('Set QUICKFIRE_API_ORIGIN to an HTTPS origin and provide an agent key or admin session token.')
  headers.Authorization=agent?'Quickfire '+agent:'Bearer '+env.QUICKFIRE_ACCESS_TOKEN
 }
 async function post(route,input){
  const body=JSON.stringify(hosted?{route,input}:input)
  const response=await request(origin+(hosted?'/api':route),{
   method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(120000)
  })
  const data=await response.json().catch(()=>{throw Error(route+' returned HTTP '+response.status+' without JSON.')})
  if(!response.ok)throw Error(route+' · '+(data.error||response.status))
  return data
 }
 return {origin,post,agent:!!agent}
}

async function resolveTitles(post,q,fields){
 const titles=[...fields.keys()]
 if(!titles.length||titles.length>10000)throw Error('Choose between 1 and 10,000 article titles.')
 const rows=[]
 for(let i=0;i<titles.length;i+=50){
  const batch=titles.slice(i,i+50)
  const page=await post('/search',{source:'wikipedia',q,titles:batch})
  const pending=new Set(batch)
  for(const row of page.rows){
   const key=row.original||row.title
   if(!pending.delete(key))throw Error('Unexpected Wikipedia title '+key)
   rows.push({...row,fields:fields.get(key)})
  }
  if(pending.size)throw Error('Missing or merged Wikipedia titles. Check '+[...pending].join(', '))
 }
 return rows
}

// Keep equal source titles in one preview so the hosted duplicate check sees
// all editions. Different source slugs have distinct keys and URLs.
async function largeGamePreview(post,config,result,origin){
 const {rows,held,stats}=result
 const groups=new Map()
 for(const [i,row] of rows.entries()){
   const key=row.hu.trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase()
   if(!groups.has(key))groups.set(key,[])
   groups.get(key).push(i)
 }
 const batches=[]
 let indices=[],size=0
 for(const group of groups.values()){
   const bytes=Buffer.byteLength(JSON.stringify(group.map(i=>rows[i])))
   if(bytes>2500000||group.length>5000)throw Error('Too many editions of one game for a single preview.')
   if(size+bytes>2500000||indices.length+group.length>5000){
     batches.push(indices)
     indices=[]
     size=0
   }
   indices.push(...group)
   size+=bytes
 }
 if(indices.length)batches.push(indices)
 const fresh=[],duplicates=[],crossTopic=[]
 for(const ids of batches){
   const part=await post('/preview',{source:config.source,entity:config.entity,rows:ids.map(i=>rows[i])})
   if(part.fresh.length+part.duplicates.length!==ids.length)throw Error('Incomplete game preview.')
   fresh.push(...part.fresh.map(i=>ids[i]))
   for(const dup of part.duplicates){
     const match=dup.match.replace(/^Incoming row (\d+)/,(_,n)=>'Incoming row '+(ids[Number(n)-1]+1))
     duplicates.push({...dup,i:ids[dup.i],match})
   }
   for(const entry of part.crossTopic??[])crossTopic.push({...entry,i:ids[entry.i]})
 }
 fresh.sort((a,b)=>a-b)
 return {origin,stats:{...stats,previewBatches:batches.length},rows,held,next:null,fresh,duplicates,crossTopic,
   missingTranslations:fresh.filter(i=>!rows[i].hu||!rows[i].en),previewOnly:true}
}

export async function collectGames(post,config){
 const {source,q}=config
 if(!config.allPages)return post('/search',{source,q,page:config.page??1})
 if(config.page!==undefined&&config.page!==1)throw Error('Full review starts on page 1.')
 const rows=[],held=[],seen=new Set(),signatures=new Set()
 let page=1,repeated=0,sourceTotal
 do{
   const batch=await post('/search',{source,q,page,allPages:true})
   if(!batch.pages?.length)throw Error('Missing game pages at '+page)
   for(const part of batch.pages){
     if(page===null||part.stats?.page!==page||!(part.next===null||part.next===page+1))
       throw Error('Unexpected game pagination at '+page)
     if(part.stats.terminal){
       if(part.next!==null||part.rows.length||part.held.length)throw Error('Invalid terminal page')
       sourceTotal=part.stats.sourceTotal
       page=null
       continue
     }
     repeated+=part.stats.repeated??0
     const signature=JSON.stringify([...part.rows.map(r=>r.id),...part.held.map(h=>h.path)].sort())
     if(signatures.has(signature))throw Error('Repeated game page '+page)
     signatures.add(signature)
     for(const row of part.rows){
       if(seen.has(row.id)){repeated++;continue}
       seen.add(row.id)
       rows.push({...row,sourcePage:page})
     }
     for(const entry of part.held)held.push({...entry,sourcePage:page})
     page=part.next
   }
   if(batch.next!==page)throw Error('Incomplete game batch')
 }while(page!==null)
 return {rows,held,next:null,stats:{...(sourceTotal===undefined?{}:{sourceTotal}),pages:signatures.size,candidates:rows.length,held:held.length,repeated}}
}

async function articles(post,config){
 const {source='wikipedia',q,term,language,mode='subject',groups,articleColumn}=config
 if(source==='tarsasjatekok')return collectGames(post,config)
 if(source==='wikidata'){
  const result=await post('/search',{source,q})
  if(!articleColumn)return result
  const index=result.columns.indexOf(articleColumn)
  if(index<0||result.truncated)throw Error('Check articleColumn and limit the query to 500 rows.')
  const fields=new Map()
  let page
  for(const values of result.rows){
   const url=new URL(values[index])
   if(!/^https:\/\/[a-z][a-z0-9-]*\.wikipedia\.org\/wiki\/.+/.test(url.href)||url.search||url.hash||page&&url.origin!==page.origin)
    throw Error('Select Wikipedia article URLs from one language.')
   page=url
   const title=decodeURIComponent(url.pathname.slice(6)).replaceAll('_',' ')
   if(fields.has(title))throw Error('Return one row per Wikipedia article. Repeated title: '+title)
   const record=Object.fromEntries(result.columns.map((k,i)=>[k,values[i]]))
   delete record[articleColumn]
   fields.set(title,record)
  }
  return {rows:page?await resolveTitles(post,page.href,fields):[]}
 }
 if(source!=='wikipedia')throw Error('Use wikipedia or wikidata.')
 if(term!==undefined)return post('/search',{source,term,language})
 if(mode==='list'||mode==='table'){
  const {JSDOM}=await import('jsdom').catch(()=>{throw Error('For list or table mode run npm install --no-save jsdom@26.1.0')})
  if(mode==='table'){
   const document=new JSDOM('').window.document
   const load=async url=>scanTables(await post('/search',{source,q:url,scan:true,tableRows:true}),document)
   const scan=await load(q)
   if(!config.table||!config.name)return {tables:tableSummary(scan)}
   const translation=config.join?await load(config.join.q):undefined
   return tableRows(scan,config,translation)
  }
  const scan=await post('/search',{source,q,scan:true})
  const available=listGroups(scan,new JSDOM('').window.document)
  if(!groups)return {groups:available.map(({label,titles,suggested},i)=>({number:i+1,label,suggested,count:titles.length,sample:titles.slice(0,5)}))}
  const fields=new Map()
  for(const number of groups){
   const group=available[number-1]
   if(!group)throw Error('Unknown group '+number)
   for(const title of group.titles)fields.set(title,{...fields.get(title),...group.fields?.get(title)})
  }
  return {rows:await resolveTitles(post,q,fields)}
 }
 if(!['subject','links'].includes(mode))throw Error('Use subject, links, list or table mode.')
 const rows=[],seen=new Set()
 let cursor
 do{
  const page=await post('/search',{source,q,links:mode==='links',cursor})
  rows.push(...page.rows)
  cursor=page.next
  if(seen.has(cursor)||rows.length>10000)throw Error('Incomplete Wikipedia search. Narrow the selection.')
  seen.add(cursor)
 }while(cursor)
 return {rows}
}

export async function run(api,action,config,approval){
 if(action==='questions'||action==='answers')return api.post('/'+action,config)
 if(action==='edit-review'||action==='edit-confirm'){
  const commit=action==='edit-confirm'
  if(commit&&!approval)throw Error('Review code required.')
  return api.post(commit?'/bulk-edit/confirm':'/bulk-edit/preview',{entity:config.entity,edits:config.edits,reviewCode:approval})
 }
 if(!['search','review','confirm'].includes(action))throw Error('Use questions, answers, search, review, confirm, edit-review or edit-confirm.')
 const {post,origin}=api
 if(config.source==='wiktionary'){
  if(action==='confirm'&&!approval)throw Error('Dictionary review code required.')
  const route=action==='review'?'/preview':'/'+action
  return post(route,{...config,reviewCode:approval})
 }
 const result=await articles(post,config)
 if(action==='search')return result
 if(!result.rows?.length||result.columns)throw Error('Choose Wikipedia articles, list groups, a table and name column or a Wikidata articleColumn first.')
 const source=config.source==='tarsasjatekok'?config.source:'wikipedia'
 const rows=result.stats?result.rows:result.rows.map(row=>({...row,fields:{...row.fields,wikidata_id:row.id.startsWith('Q')?row.id:null}}))
 if(source==='tarsasjatekok'&&config.allPages&&(rows.length>5000||Buffer.byteLength(JSON.stringify(rows))>2500000)){
   if(action!=='review'||config.ids||config.manual||config.edits||config.mappings)
     throw Error('Large game catalogs support preview only. Review smaller selections by page.')
   return largeGamePreview(post,config,result,origin)
 }
 const manual=(config.manual||[]).map(({name,type='text',value})=>{
  const field='Manual · '+name
  for(const row of rows){
   if(Object.hasOwn(row.fields,field))throw Error('Duplicate field '+field)
   row.fields[field]=value
  }
  return {field,name,type,mode:'column'}
 })
 const check=config.edits===undefined?await post('/preview',{source,rows,entity:config.entity}):
  await post('/bulk-edit',{rows,entity:config.entity,edits:config.edits})
 if(check.rows)for(const [i,row] of check.rows.entries())rows[i]=row
 const {types,revision,duplicates,crossTopic=[],fresh}=check
 const missingTranslations=fresh.filter(i=>!rows[i].hu||!rows[i].en)
 const report={origin,held:result.held,next:result.next,editsApplied:check.changes,stats:result.stats,rows,duplicates,crossTopic,fresh,missingTranslations,types}
 if(!fresh.length||!config.entity){
  if(action==='confirm')throw Error('No new rows or missing entity.')
  return report
 }
 const type=types.find(t=>t.type_key===config.entity)
 if(!type)throw Error('Unknown entity. Choose from '+types.map(t=>t.type_key).join(', '))
 const {catalog,tracking}=await post('/catalog',{source})
 if(config.ids!==undefined&&!Array.isArray(config.ids))throw Error('Use an array of article IDs.')
 const ids=new Set(config.ids)
 const selected=config.ids===undefined?fresh:fresh.filter(i=>ids.has(rows[i].id))
 if(config.ids!==undefined&&(!selected.length||selected.length!==config.ids.length||ids.size!==selected.length))
  throw Error('Select unique, fresh article IDs from the preview.')
 const used=new Set()
 const fields=[...new Set(selected.flatMap(i=>Object.keys(rows[i].fields)))].sort((a,b)=>Number(a==='wikidata_id')-Number(b==='wikidata_id'))
 const suggestions=[]
 for(const field of fields){
  if(manual.some(m=>m.field===field))continue
  const values=selected.map(i=>rows[i].fields[field]).filter(v=>v!=null&&v!=='')
  if(values.length&&catalog)suggestions.push({field,...suggestUnique(field,values,config.entity,source,catalog,used,!!result.stats)})
 }
 const boardDefaults=[{field:'source_slug',name:'source_slug',mode:'column',type:'text'},{field:'play_styles',name:'play_styles',mode:'column',type:'text[]'}]
 const mappings=source==='tarsasjatekok'&&config.mappings===undefined?boardDefaults:config.mappings===undefined?suggestions.filter(m=>m.mode!=='ignore'):structuredClone(config.mappings)
 if(!Array.isArray(mappings)||mappings.some(m=>!fields.includes(m.field))||mappings.length&&!catalog)
  throw Error('Check mappings against the selected fields and installed catalog.')
 mappings.push(...manual)
 const payload={source,rows,revision,selected,type:String(type.id),mappings}
 const plan=mappings.length?await post('/plan',payload):{statements:[]}
 if(mappings.length&&!plan.token)throw Error('Backend did not return a plan approval token.')
 const changes=catalog?describePlan(config.entity,catalog,mappings).additions:[]
 const permitted=!api.agent||mappings.every(m=>m.mode==='column')
 const reviewCode=createHash('sha256').update(JSON.stringify([origin,payload,plan,tracking,changes])).digest('hex')
 if(action==='review')return {...report,entity:config.entity,tracking,selected,suggestions,mappings,changes,
  statements:plan.statements,samples:plan.samples,reviewCode:tracking&&permitted?reviewCode:undefined}
 if(!permitted)throw Error('Agent confirmation supports column mappings only.')
 if(!tracking||approval!==reviewCode)throw Error('Tracking unavailable or review changed. Review again before confirming.')
 return post('/confirm',{...payload,approval:plan.token})
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const [action,file,code]=process.argv.slice(2)
  if(!file)throw Error('Usage: node scripts/quickfire.mjs questions|answers|search|review|confirm|edit-review|edit-confirm config.json [reviewCode]')
  const config=JSON.parse(await readFile(file,'utf8'))
  console.log(JSON.stringify(await run(client(),action,config,code),null,2))
 }catch(error){
  console.error(error.message,error.cause?.message||'')
  if(process.argv[2]==='confirm')console.error('Check import history before retrying.')
  process.exitCode=1
 }
}

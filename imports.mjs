import {tableIdentity} from './table-rows.mjs'
import {createHash} from 'node:crypto'

export class ImportError extends Error {}
const normalize=value=>value.trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase()

export function candidate(source,row){
 const id=String(row.id)
 let source_url
 let source_note=source+' · '+id
 if(source==='tarsasjatekok'&&/^[a-z0-9][a-z0-9-]{0,179}$/.test(id)){
  source_url='https://tarsasjatekok.com/tarsasjatek/'+id
  if(row.url!==source_url||row.fields?.source_slug!==id)throw new ImportError('Invalid board game source identity.')
 }else if(source==='movies'&&/^\d+$/.test(id)){
  source_url='https://www.themoviedb.org/movie/'+id
 }else if(source==='countries'&&/^[A-Z]{2}$/.test(id)){
  source_url='https://api.restcountries.com/countries/v5/codes.alpha_2/'+id
 }else if(source==='wikipedia'&&/^row:[a-f0-9]{64}$/.test(id)){
  const valid=url=>typeof url==='string'&&url.length<=4096&&/^https:\/\/[a-z][a-z0-9-]*\.wikipedia\.org\/wiki\/[^\s?#]+$/.test(url)
  if(!valid(row.url)||!row.title||![row.hu,row.en].includes(row.title))throw new ImportError('Invalid Wikipedia table row.')
  let identity
  try{identity=tableIdentity(row.url,row.pageid,row.key)}
  catch{throw new ImportError('Invalid Wikipedia table identifier.')}
  if(id!=='row:'+createHash('sha256').update(identity).digest('hex'))throw new ImportError('Table row identity changed. Scan again.')
  source_url=row.url
  if(row.translationUrl!=null){
   if(!valid(row.translationUrl))throw new ImportError('Invalid translation URL.')
   source_note+=' · '+row.translationUrl
  }
 }else if(source==='wikipedia'&&/^(Q\d+|wiki:[a-z0-9-]+:\d+)$/.test(id)&&
          /^https:\/\/[a-z0-9-]+\.wikipedia\.org\/wiki\/[^\s]+$/.test(row.url)){
  source_url=row.url
 }else throw new ImportError('Invalid source record.')
 const title=source==='wikipedia'?row.title:''
 if(![row.en,row.hu,title].every(s=>typeof s==='string'&&s.length<=512)||source_url.length>4096)
  throw new ImportError('Invalid name or source URL.')
 const name_hu=row.hu.trim()||row.en.trim()||title.trim()
 const name_en=row.en.trim()||name_hu
 if(!name_hu)throw new ImportError('A name is required.')
 return {stable_key:sourceKey(source,id),name_hu,name_en,source_url,source_note,
  accepted_names:[...new Set([name_hu,name_en,title.trim()].filter(Boolean))],verification:'human_review'}
}

function keys(row){
 const names=[row.name_hu,row.name_en,...(row.accepted_names||[])]
 // The URL identifies the entire article for table rows, not an individual answer.
 const shared=/^WP-row:[a-f0-9]{64}$/.test(row.stable_key)
 return ['key:'+row.stable_key,...(row.source_url&&!shared?['url:'+row.source_url]:[]),
  ...names.filter(s=>typeof s==='string'&&s.trim()).map(s=>'name:'+normalize(s))]
}

export async function reviewImport(input,commit,env=process.env,request=fetch,administrator='local'){
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)throw new ImportError('Configure the server Supabase key to compare and import.')
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>10000)
  throw new ImportError('Preview between 1 and 10,000 entries.')
 const rows=input.rows.map(row=>candidate(input.source,row))
 const headers={apikey:key,'Content-Type':'application/json'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 const signal=AbortSignal.timeout(45000)
 async function db(path,body){
  const options={headers,signal,redirect:'error'}
  if(body)Object.assign(options,{method:'POST',body:JSON.stringify(body),headers:{...headers,Prefer:'return=minimal'}})
  const response=await request('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/'+path,options)
  if(!response.ok)throw new ImportError('Supabase returned '+response.status+'. Check permissions and constraints, then refresh the preview.')
  if(!body)return response.json()
 }
 const types=await db('entity_type?select=id,type_key&order=type_key')
 if(!types.length)throw new ImportError('No entity types available.')
 const type=types.find(t=>input.type!=null?String(t.id)===input.type:t.type_key===input.entity)
 if((input.type!=null||input.entity!=null)&&(!type||(input.entity!=null&&type.type_key!==input.entity)))
  throw new ImportError('Select a valid entity type.')
 if(input.source==='tarsasjatekok'){
  if(type&&type.type_key!=='board_game')throw new ImportError('Select the board_game entity.')
  if(commit&&(!Array.isArray(input.mappings)||!input.mappings.some(m=>m.field==='source_slug'&&m.name==='source_slug'&&m.mode==='column')||
     !input.mappings.some(m=>m.field==='play_styles'&&m.name==='play_styles'&&m.mode==='column')))
    throw new ImportError('Map board game source_slug and play_styles before import.')
 }
 const topics=new Map(types.map(t=>[String(t.id),t.type_key]))
 const index=new Map(),otherNames=new Map()
 let last=0
 for(;;){
  const page=await db('quiz_item?select=id,entity_type_id,stable_key,name_hu,name_en,source_url,accepted_names&order=id.asc&limit=1000&id=gt.'+last)
  if(!page.length)break
  for(const item of page){
   const topic=topics.get(String(item.entity_type_id))
   const match='#'+item.id+' '+(item.name_hu||item.name_en)
   for(const k of keys(item)){
    if(type&&topic&&topic!==type.type_key&&k.startsWith('name:')){
     if(!otherNames.has(k))otherNames.set(k,new Map())
     otherNames.get(k).set(item.id,{match,topic})
    }else index.set(k,match)
   }
  }
  if(!(page.at(-1).id>last))throw new ImportError('Incomplete database scan.')
  last=page.at(-1).id
 }
 const duplicates=[],fresh=[],crossTopic=[]
 rows.forEach((row,i)=>{
  const tokens=keys(row)
  const match=tokens.find(k=>index.has(k))
  if(match)duplicates.push({i,match:index.get(match),reason:match.split(':')[0]})
  else{
   fresh.push(i)
   const other=new Map()
   for(const k of tokens)for(const [id,entry] of otherNames.get(k)||[])other.set(id,entry)
   if(other.size)crossTopic.push({i,matches:[...other.values()]})
   for(const k of tokens)index.set(k,'Incoming row '+(i+1)+' · '+row.name_hu)
  }
 })
 const revision=createHash('sha256').update(JSON.stringify({rows,fresh,types,topic:type?.type_key,crossTopic})).digest('hex')
 if(!commit)return {types,duplicates,crossTopic,fresh,revision,samples: fresh.slice(0,5).map(i=>rows[i])}
 if(input.revision!==revision)throw new ImportError('Preview changed. Run the preview again before confirming.')
 const allowed=new Set(fresh)
 const selected=input.selected
 if(!type||!Array.isArray(selected)||!selected.length||selected.some(i=>!allowed.delete(i)))
  throw new ImportError('Select a valid entity type and new entries.')
 if(input.mappings?.length){
  if(!Array.isArray(input.mappings)||input.mappings.length>64)throw new ImportError('Choose up to 64 fields.')
  return mapped(input,type.type_key,rows,commit==='plan',administrator,env,request)
 }
 if(commit==='plan'||input.approval)throw new ImportError('Missing mappings.')
 if(input.allowLegacy!==true)return commitImport({entity:type.type_key,provider:input.source,mappings:[],
  records:selected.map(i=>({base:rows[i],values:{}})),administrator,approved:[]},env,request)
 if((await schemaRPC('qf_history',{before_id:0},env,request))!==null)throw new ImportError('Tracking is enabled. Refresh the preview.')
 await db('quiz_item',selected.map(i=>({...rows[i],entity_type_id:type.id})))
 return {count:selected.length}
}

import {sourceKey,convert,fieldTypes} from './mapping.mjs'

export async function schemaRPC(name,args,env=process.env,request=fetch){
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)throw new ImportError('Missing Supabase server key.')
 const headers={apikey:key,'Content-Type':'application/json'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 const res=await request('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/rpc/'+name,{
  method:'POST',headers,body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(45000)})
 if(!res.ok){
  const error=await res.json().catch(()=>null)
  const code=typeof error?.code==='string'&&/^(PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(error.code)?error.code:''
  if(res.status===404&&name==='qf_catalog'&&code==='PGRST202')return null
  if(code==='PGRST202'&&name==='qf_history'&&args.before_id===0)return null
  if(code==='PGRST202'&&['qf_history','qf_unlogged','qf_review_reversal','qf_revert','qf_commit'].includes(name))
   throw new ImportError('Install the import history migration (202610120003) in Supabase, then refresh.')
  if(name.startsWith('qf_dictionary_')){
   if(code==='PGRST202')throw new ImportError('Install the dictionary and Wiktionary migrations, then refresh.')
   throw new ImportError('Dictionary request failed ('+code+'). Check saved words and refresh the preview before retrying.')
  }
  if(name==='qf_bulk_names'){
   const known=['Review changed','Missing target','No changes','Invalid batch']
   throw new ImportError((known.includes(error?.message)?error.message:'Bulk edit failed ('+code+')')+'. Check the entity, names and stable keys and review again.')
  }
  if(name==='qf_revert'||name==='qf_review_reversal'){
   const known=['Review expired or unavailable','Confirmation mismatch','Reversal preview changed','Incomplete membership','Unknown detail table','Unexpected deletion count']
   const reason=known.includes(error?.message)?error.message:code==='55P03'?'A table is busy':'Database refused the reversal operation'
   throw new ImportError(reason+(code?' ('+code+')':'')+'. Check history and open a fresh preview.')
  }
  const phase=name==='qf_catalog'?'catalog':args.approved==null?'SQL review':'confirmed write'
  const prefix=name+' · '+phase+' · HTTP '+res.status+(code?' · '+code:'')+'. '
  // Only surface identifiers from standard PostgreSQL diagnostics. Details can contain row data.
  const message=typeof error?.message==='string'?error.message:''
  const object=message.match(/^(?:relation|column|function|operator) "?([a-zA-Z_][a-zA-Z0-9_.]{0,126})["( ]/)?.[1]
  const reason={
   PGRST202:'Supabase could not resolve the function signature. Check the installed import migration and reload the PostgREST schema cache.',
   '42P01':'Missing or inaccessible relation. Check the referenced table and the search path of its triggers.',
   '42883':'Undefined function or operator. Check the database functions, argument types and trigger dependencies.',
   '42703':'Unknown database column. Check the destination columns against the live schema.',
   '42501':'Insufficient database permissions. Check the server role and function grants.',
   '23502':'A required column is empty. Check the selected values and required detail fields.',
   '23503':'A referenced record is missing. Check the relationship mapping.',
   '23505':'A unique value already exists. Preview again to check for duplicates.',
   '23514':'A database check constraint rejected a value. Check the selected fields and types.',
   '22P02':'A value does not match the database type. Check the mapped values.'
  }[code]
  throw new ImportError(prefix+(reason||'Supabase rejected the request. Check the API and database logs.')+(object?' Object: '+object+'.':''))
 }
 return res.json()
}

async function mapped(input,entity,rows,planning,administrator,env,request){
 const catalog=await schemaRPC('qf_catalog',{},env,request)
 if(!catalog)throw new ImportError('Install the Quickfire import migration in Supabase first.')
 const mappings=input.mappings.map(({mode,field,name,type})=>{
  if(typeof field!=='string'||!field||field.length>256||!fieldTypes.includes(type)||
    typeof name!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(name)||name.endsWith('_id')||
    !['column','lookup','attribute','fact'].includes(mode))throw new ImportError('Check the mapping for '+String(field).slice(0,80)+'. Choose a supported type and a lowercase destination (1–40 characters, starting with a letter, no _id ending), or choose Ignore.')
  if(type==='text[]'&&mode!=='column')throw new ImportError('Text arrays require a detail column.')
  if(mode==='lookup')type='text'
  const kind=type==='boolean'||type==='date'?type:type.includes('int')?'integer':
    ['numeric','real','double precision'].includes(type)?'decimal':'text'
  if(mode==='fact'&&catalog.predicates[name]!==kind)throw new ImportError('Choose an existing '+kind+' predicate for '+field+'.')
  if(['column','lookup'].includes(mode)&&!catalog.tables[entity]?.item_id)throw new ImportError('No supported detail table for '+entity+'. Use attributes or facts.')
  return {mode,field,name,type,kind}
 })
 const repeated=mappings.find((m,i)=>mappings.findIndex(other=>other.name===m.name)!==i)
 if(repeated)throw new ImportError('Multiple fields map to '+repeated.name+'. Rename the destination for '+repeated.field+' or choose Ignore.')
 const records=input.selected.map(i=>{
  const values={}
  for(const {field,name,type} of mappings){
   const fields=input.rows[i].fields||{}
   try{values[name]=convert(Object.hasOwn(fields,field)?fields[field]:null,type)}
   catch(error){throw new ImportError(rows[i].name_hu+' · '+field+' · '+error.message)}
  }
  return {base:rows[i],values}
 })
 for(const m of mappings)if(!records.some(r=>r.values[m.name]!=null))throw new ImportError('No selected values for '+m.field+'. Ignore this field.')
 const args={entity,provider:input.source,mappings,records,administrator}
 // Use the same named arguments in both phases. Only SQL NULL selects the read-only branch.
 const statements=await schemaRPC('qf_import',{...args,approved:null},env,request)
 if(!Array.isArray(statements)||!statements.every(s=>typeof s==='string'))
  throw new ImportError('Unexpected qf_import preview response. Check the installed migration.')
 const token=createHash('sha256').update(JSON.stringify([args,statements])).digest('hex')
 if(planning)return {statements,token,samples:records.slice(0,5),mappings}
 if(input.approval!==token)throw new ImportError('The import or schema changed. Review the SQL again.')
 if(input.allowLegacy!==true)return commitImport({...args,approved:statements},env,request)
 if((await schemaRPC('qf_history',{before_id:0},env,request))!==null)throw new ImportError('Tracking is enabled. Refresh the preview.')
 const result=await schemaRPC('qf_import',{...args,approved:statements},env,request)
 if(result?.count!==records.length)throw new ImportError('Unexpected qf_import result. Verify the database before retrying.')
 return result
}

export async function historyRequest(route,input,administrator,env=process.env,request=fetch){
 if(!administrator)throw new ImportError('Missing administrator identity.')
 const validId=value=>typeof value==='string'&&/^[1-9]\d{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n
 if(route==='/history'||route==='/unlogged'){
  if(input.before!=null&&!validId(input.before))throw new ImportError('Invalid history cursor.')
  return schemaRPC(route==='/history'?'qf_history':'qf_unlogged',{before_id:input.before??null},env,request)
 }
 if(!validId(input.batch))throw new ImportError('Invalid import ID.')
 const args={batch:input.batch,administrator}
 if(route==='/review-reversal')return schemaRPC('qf_review_reversal',args,env,request)
 if(route!=='/revert'||typeof input.ticket!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.ticket)||
    typeof input.confirmation!=='string'||!new RegExp('^(REVERT|RECOVER) '+input.batch+' [1-9][0-9]{0,4}$').test(input.confirmation))
  throw new ImportError('Review the import and type the exact confirmation phrase.')
 return schemaRPC('qf_revert',{...args,ticket:input.ticket,confirmation:input.confirmation},env,request)
}

export async function catalogResponse(){
 const catalog=await schemaRPC('qf_catalog',{})
 // An empty page checks capability without fetching past administrators or rows.
 const tracking=catalog&&await schemaRPC('qf_history',{before_id:0})
 return {catalog,tracking:Array.isArray(tracking)}
}

async function commitImport(args,env,request){
 const result=await schemaRPC('qf_commit',args,env,request)
 if(!result?.batch||result.count!==args.records.length)
  throw new ImportError('Unexpected commit result. Check Import history before retrying.')
 return result
}

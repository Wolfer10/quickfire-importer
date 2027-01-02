import {createHash,randomUUID} from 'node:crypto'
import {candidate,ImportError,schemaRPC} from './imports.mjs'
import {wikipedia} from './wikipedia.mjs'

const fail=message=>{throw new ImportError(message)}
const clean=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ')
const fold=s=>clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const unique=a=>[...new Set(a)]
function strings(a=[],max=100){
 if(!Array.isArray(a)||a.length>max||a.some(s=>typeof s!=='string'||!s.trim()||s.length>512))fail('Invalid list of names or identifiers.')
 return a
}
const steps=['create','collect','analyze','resolve','prepare','commit','review','publish','verify','status']
const categories=["geography","science","history","language","literature","transport","sports","everyday","food","nature","entertainment","music"]
function rotation(d){
 const defaults=new Map(Object.entries({
  country:'geography/countries',city:'geography/cities',flag:'geography/countries',
  chemical_element:'science/chemistry',math_concept:'science/mathematics',
  historical_person:'history/people',historical_event:'history/events',castle:'history/landmarks',
  actor:'entertainment/film',movie:'entertainment/film',board_game:'entertainment/games',
  language:'language/languages',book:'literature/books',author:'literature/authors',
  music_artist:'music/artists',song:'music/songs',drink:'food/drinks',dish:'food/dishes',food_item:'food/dishes',
  animal_species:'nature/animals',plant_species:'nature/plants',sport:'sports/disciplines',
  athlete:'sports/athletes',profession:'everyday/work'
 }))
 if(d.category===undefined&&d.subcategory===undefined){
  const [category,subcategory]=(defaults.get(d.type)||'everyday/general').split('/')
  return {category,subcategory}
 }
 if(!categories.includes(d.category)||typeof d.subcategory!=='string'||!/^[a-z][a-z0-9_]{0,47}$/.test(d.subcategory))fail('Choose a valid gameplay category and subcategory.')
 return {category:d.category,subcategory:d.subcategory}
}
async function classify(route,input,rpc){
 if(route==='/rotation-catalog'){
  const topics=await rpc('game_rotation_catalog',{})
  return {rows:topics.filter(t=>t.letter_field==='hu'&&!/English names/i.test(t.letter_hint||'')).map(t=>[t.topic_key,t.game_category,t.game_subcategory])}
 }
 const confirm=route==='/rotation-confirm'
 if(!Array.isArray(input.items)||!input.items.length||input.items.length>200||
   (confirm?!/^[a-f0-9]{64}$/.test(input.reviewCode||''):input.reviewCode!==undefined))fail('Check rotation selection and approval.')
 const items=input.items.map(x=>{
  if(!x?.category||typeof x.topicKey!=='string'||!x.topicKey.trim())fail('Explicit category and topic required.')
  return {topicKey:x.topicKey,...rotation(x)}
 })
 if(unique(items.map(x=>x.topicKey)).length!==items.length)fail('Duplicate topic.')
 return rpc('qfs_classify',{items,approval:confirm?input.reviewCode:null})
}
async function animalStatus(route,input,rpc){
 const confirm=route==='/animal-topic-status-confirm'
 const {keys,status,reviewCode}=input
 if(!['active','needs_data'].includes(status)||!Array.isArray(keys)||!keys.length||keys.length>100||
   unique(keys).length!==keys.length||!keys.every(k=>typeof k==='string'&&/^hu_api_[a-z][a-z0-9_]{1,51}$/.test(k))||
   (confirm?!/^[a-f0-9]{64}$/.test(reviewCode||''):reviewCode!==undefined))fail('Check topics, status and approval.')
 return rpc('qfs_animal_topic_status',{p_keys:keys,p_status:status,p_review:confirm?reviewCode:null})
}
export const sessionRoutes=['/animal-topic-status-review','/animal-topic-status-confirm','/rotation-catalog','/rotation-review','/rotation-confirm','/questions-compact','/import-session/batch','/search-answers','/search-questions',...steps.map(s=>'/import-session/'+s)]

async function search(p,rpc){
 const {names=[],keys=[],urls=[],ids=[],entity,category,fuzzy=false,page=1,pageSize=25,countOnly=false}=p
 const all=unique([...strings(keys),...strings(ids).map(id=>'WP-'+id)])
 if(!strings(names).length&&!all.length&&!strings(urls).length)fail('Supply names, keys, IDs or URLs.')
 strings(urls)
 if(!Number.isInteger(page)||page<1||page>100000||!Number.isInteger(pageSize)||pageSize<1||pageSize>100)fail('Invalid page.')
 const v=await rpc('qfs_search',{p:{names,keys:all,urls,entity,category,fuzzy,limit:countOnly?0:pageSize,offset:(page-1)*pageSize}})
 return {total:v.total,page,hasMore:page*pageSize<v.total,rows:v.rows.map(r=>p.compact===false?r:
  {key:r.stable_key,hu:r.name_hu,en:r.name_en,type:r.type_key,match:r.identity_hit?'source':r.exact?'name':'fuzzy'})}
}
export function similar(query,topics){
 const tokens=s=>new Set(clean(s).split(' ').map(fold).filter(w=>w.length>2&&!['mondj','egy','egyet','name','the'].includes(w)))
 const words=tokens(query),q=fold(query)
 if(!q)fail('Supply a question or title.')
 return topics.map(t=>{
  const other=tokens(t.prompt+' '+t.title)
  const score=Math.max(...[t.prompt,t.title,t.topic_key].map(v=>fold(v)===q?1:fold(v).includes(q)?.85:0),
   [...words].filter(w=>other.has(w)).length/Math.max(1,words.size)*.9)
  return {key:t.topic_key,prompt:t.prompt,score}
 }).filter(t=>t.score>=.45).sort((a,b)=>b.score-a.score).slice(0,8)
}
export function lint(rows,expected){
 const errors=[],warnings=[],owners=new Map(),ids=new Set()
 let checks=0
 if(rows.length!==expected)errors.push(['coverage',rows.length,expected])
 if(rows.length<10)warnings.push(['small-pool'])
 for(const r of rows){
  const k=r.stable_key
  if(ids.has(k))errors.push(['duplicate-id',k])
  ids.add(k)
  if(!fold(r.name_hu))errors.push(['missing-playable-hu',k])
  if(!r.name_en)warnings.push(['missing-en',k])
  if(r.verification&&!['verified','human_review'].includes(r.verification))errors.push(['ineligible',k])
  if(/egyértelműsítő lap|disambiguation/i.test(r.name_hu))errors.push(['disambiguation',k])
  const bare=r.name_hu?.split(' (')[0]
  const names=unique([r.name_hu,r.name_en,...r.accepted_names??[]].filter(Boolean))
  if(bare&&!names.includes(bare))warnings.push(['missing-short-name',k,bare])
  for(const name of names){
   const value=fold(name)
   if(!value){warnings.push(['unsupported-script',k,name]);continue}
   if(name.length>80)warnings.push(['long-name',k])
   if(owners.has(value)&&owners.get(value)!==k)errors.push(['alias-collision',k,owners.get(value),name])
   owners.set(value,k)
   checks++
  }
 }
 return {errors,warnings,checks,distinct:ids.size,normalizedNames:owners.size}
}

const titleKey=s=>clean(String(s??'').replaceAll('_',' ')).replace(/[–—]/g,'-').replace(/[’‘]/g,"'").toLowerCase()
async function titleBatch(q,titles,provider){
 const rows=(await provider({q,titles})).rows
 const missing=titles.filter(t=>!rows.some(r=>[r.original,r.title].includes(t)))
 // Try typographical alternatives only. Never pick a fuzzy search result.
 const variants=new Map()
 for(const t of missing){
  const basic=clean(t.replaceAll('_',' ')).replace(/[’‘]/g,"'").replace(/[–—]/g,'-')
  const capped=basic.replace(/-(\p{Ll})/gu,(_,c)=>'-'+c.toUpperCase())
  for(const name of unique([basic,capped,basic.replaceAll('-','–'),capped.replaceAll('-','–'),basic.replaceAll("'","’")])){
   if(name!==t&&!titles.includes(name))variants.set(name,t)
  }
 }
 const extra=[],list=[...variants.keys()]
 for(let i=0;i<list.length;i+=50)extra.push(...(await provider({q,titles:list.slice(i,i+50)})).rows)
 for(const t of missing){
  const hits=[...rows.filter(r=>titleKey(r.original||r.title)===titleKey(t)),...extra.filter(r=>variants.get(r.original||r.title)===t)]
  if(unique(hits.map(r=>r.id)).length!==1)continue
  if(!rows.includes(hits[0]))rows.push({...hits[0],original:t})
  else if(!titles.includes(hits[0].original||hits[0].title))hits[0].original=t
 }
 return rows
}
function localizedCandidate(row,edits,manifest){
 const edit=edits[row.id]??edits[row.original]??edits[row.title]??{}
 const base=localize(row,edit)
 for(const field of ['name_hu','name_en']){
  const bare=base[field].split(' (')[0]
  if(bare&&bare!==base[field]&&manifest?.some(n=>fold(n)===fold(bare)))base.accepted_names=unique([...base.accepted_names,bare])
 }
 return base
}
async function discover(candidates,d,saved,rpc,issues){
 const pending=candidates.filter(c=>!saved.has(c.stable_key))
 if(!pending.length)return new Map()
 const names=unique(pending.flatMap(r=>[r.name_hu,r.name_en]).filter(Boolean))
 const pool=new Map(),reuse=new Map()
 for(let i=0;i<names.length;i+=40){
  const m=await rpc('qfs_search',{p:{names:names.slice(i,i+40),entity:d.type,limit:201,offset:0}})
  if(m.total>m.rows.length)fail('Too many saved matches. Narrow the selection.')
  for(const r of m.rows)if(r.type_key===d.type)pool.set(r.stable_key,r)
 }
 for(const c of pending){
  const hits=[...pool.values()].filter(r=>r.source_url===c.source_url||
    (!r.stable_key.startsWith('WP-')&&!r.stable_key.startsWith('codex_hungarian_words_')&&fold(c.name_hu)&&fold(c.name_en)&&
    fold(r.name_hu)===fold(c.name_hu)&&fold(r.name_en)===fold(c.name_en)))
  if(hits.length>1)issues.push(['ambiguous-saved',c.stable_key,...hits.map(r=>r.stable_key)])
  else if(hits.length===1){
   reuse.set(c.stable_key,hits[0])
   saved.set(hits[0].stable_key,hits[0])
  }
 }
 return reuse
}

async function collect(b,provider){
 const {q,titles,links}=b.source
 const rows=[],seen=new Set()
 if(titles){
  for(let i=0;i<titles.length;i+=50)rows.push(...await titleBatch(q,titles.slice(i,i+50),provider))
 }else if(q){
  let cursor
  do{
   const page=await provider({q,links,cursor})
   rows.push(...page.rows)
   cursor=page.next
   if(rows.length>100||seen.has(cursor)||seen.size>=10)fail('Narrow the source. Pagination exceeded the session limit or repeated.')
   seen.add(cursor)
  }while(cursor)
 }
 if(rows.length>100)fail('At most 100 answers per topic.')
 return {...b,rows,stage:'collected'}
}
function localize(row,edit={}){
 const base=candidate('wikipedia',row)
 const hu=clean(edit.hu??row.hu),en=clean(edit.en??row.en)
 const aliases=unique([hu,en,row.title,row.hu,row.en,...strings(edit.aliases,40)].map(clean).filter(Boolean))
 if(aliases.some(a=>a.length>512))fail('Name too long.')
 return {...base,name_hu:hu,name_en:en,accepted_names:aliases}
}
async function analyze(b,rpc){
 const {draft:d,rows,edits,expected}=b
 const keys=strings(d.keys)
 const excluded=new Set(b.exclude)
 const candidates=rows.filter(r=>!excluded.has(r.id)).map(r=>localizedCandidate(r,edits,b.names))
 if(keys.length+candidates.length>100)fail('Choose up to 100 answers.')
 const topics=await rpc('game_topic_catalog',{})
 const types=await rpc('qfs_types',{})
 if(!types.includes(d.type))fail('Unknown catalog entity type.')
 const issues=[],warnings=[],fresh=[],answers=[],matches=[]
 const existing=topics.find(t=>t.topic_key===d.topicKey||fold(t.prompt)===fold(d.prompt))
 if(existing)issues.push(['existing-topic',existing.topic_key])
 const related=similar(d.prompt,topics)
 if(related.length)warnings.push(['similar-topics',related])
 const all=[...keys,...candidates.map(r=>r.stable_key)]
 const found=all.length?await rpc('qfs_search',{p:{keys:all,urls:candidates.map(r=>r.source_url),limit:201,offset:0}}):{rows:[]}
 if(found.total>200)fail('Ambiguous source URLs.')
 const saved=new Map(found.rows.map(r=>[r.stable_key,r]))
 for(const k of keys){
  if(!saved.has(k))issues.push(['missing-key',k])
  else answers.push(saved.get(k))
 }
 const reuse=await discover(candidates,d,saved,rpc,issues)
 for(const item of candidates){
  const hit=saved.get(item.stable_key)??reuse.get(item.stable_key)
  if(hit)answers.push(hit)
  else if(found.rows.some(r=>r.source_url===item.source_url))issues.push(['source-id-conflict',item.stable_key])
  else {fresh.push({base:item,values:{}});answers.push(item)}
 }
 for(const a of answers)if(a.type_key&&a.type_key!==d.type)issues.push(['wrong-type',a.stable_key,a.type_key])
 if(fresh.length){
  const names=unique(fresh.flatMap(f=>f.base.accepted_names))
  for(let i=0;i<names.length;i+=100){
   const m=await rpc('qfs_search',{p:{names:names.slice(i,i+100),limit:100,offset:0}})
   matches.push(...m.rows.map(r=>r.stable_key))
  }
 }
 const pending=answers.filter(a=>a.verification==='human_review'&&saved.has(a.stable_key)).map(a=>a.stable_key)
 if(pending.length){
  const conflicts=await rpc('qfs_activation_conflicts',{p_keys:unique(pending)})
  if(!Array.isArray(conflicts))fail('Unable to verify cross-topic activation.')
  for(const [key,topics] of conflicts)issues.push(['cross-topic-activation',key,topics])
 }
 const report=lint(answers,expected)
 report.errors.push(...issues)
 if(b.names?.length)report.errors.push(...compareManifest(b.names,answers))
 report.warnings.push(...warnings)
 if(d.category==='everyday'&&d.subcategory==='general')report.warnings.push(['check-rotation'])
 if(b.source.titles){
  const seen=new Set(rows.flatMap(r=>[r.title,r.original]).map(clean))
  const missing=b.source.titles.filter(t=>!seen.has(clean(t.replaceAll('_',' '))))
  if(missing.length)report.errors.push(['unresolved-titles',missing])
 }
 const next={...b,answers,fresh,keys:answers.map(a=>a.stable_key),report,externalNames:unique(matches).length,
  stage:report.errors.length?'blocked':'ready'}
 next.code=next.stage==='ready'?hash([d,answers,expected,report]):null
 return next
}

function summary(sessionId,b,input){
 const {stage,expected,receipt,publication,report,answers=[],fresh=[],externalNames}=b
 const result={sessionId,stage,rotation:[b.draft.category,b.draft.subcategory],topicKey:b.draft.topicKey,expected,found:answers.length||b.rows?.length||0,
  existing:answers.length-fresh.length,new:fresh.length,externalNames,receipt,publication}
 if(report){
  const {errors,warnings,checks,normalizedNames}=report
  Object.assign(result,{errors:errors.length,warnings:warnings.length,checks,normalizedNames,
   issues:[...errors,...warnings].slice(0,10)})
  if(input.details==='issues')result.issues=[...errors,...warnings]
  if(!errors.length&&['ready','reviewed'].includes(stage))result.reviewCode=b.code
 }
 if(input.details==='rows'){
  const page=input.page??1
  if(!Number.isInteger(page)||page<1)fail('Invalid page.')
  result.rows=(answers.length?answers:b.rows??[]).slice((page-1)*25,page*25)
 }
 return result
}
export async function sessionRequest(route,input,who,rpc=schemaRPC,provider=wikipedia){
 if(route.startsWith('/animal-topic-status-'))return animalStatus(route,input,rpc)
 if(route.startsWith('/rotation-'))return classify(route,input,rpc)
 if(route==='/questions-compact'){
  const topics=await rpc('game_topic_catalog',{})
  return {questions:topics.map(t=>[t.topic_key,t.prompt])}
 }
 if(route==='/import-session/batch')return batchRequest(input,who,rpc,provider)
 if(route==='/search-answers')return search(input,rpc)
 if(route==='/search-questions')return {matches:similar(input.query,await rpc('game_topic_catalog',{}))}
 const action=route.split('/').pop()
 const start=['prepare','create'].includes(action)
 const sid=start?randomUUID():input.sessionId
 if(!who||typeof sid!=='string'||!/^[a-f0-9-]{36}$/.test(sid))fail('Session ID required.')
 let rev=0
 const call=async(op,p={})=>{
  const v=op==='publish'&&p.code?await rpc('qfs_publish_rotation',{sid,who,rev,p}):await rpc('qfs_session',{op,sid,who,rev,p})
  rev=v.version
  return v.body
 }
 let b
 if(start){
  const {draft:d,source={},expected,edits={}}=input
  if(!d||!/^hu_api_[a-z][a-z0-9_]{1,51}$/.test(d.topicKey)||!(/^[a-z][a-z0-9_]{0,47}$/.test(d.type))||
   ['board_game','dictionary_word'].includes(d.type)&&source.q||d.type==='dictionary_word'||
   ![d.title,d.titleEn,d.prompt].every((v,i)=>typeof v==='string'&&clean(v)&&v.length<=(i===2?300:100))||
   !Number.isInteger(expected)||expected<1||expected>100)fail('Check draft, catalog type and expected count.')
  if(source.titles&&(!strings(source.titles).length||!source.q||unique(source.titles).length!==source.titles.length))fail('Supply unique Wikipedia titles and article URL.')
  if(source.q&&source.source&&source.source!=='wikipedia')fail('Use a Wikipedia source or saved keys.')
  b={draft:{...rotation(d),topicKey:d.topicKey,type:d.type,title:clean(d.title),titleEn:clean(d.titleEn),prompt:clean(d.prompt),keys:strings(d.keys)},
   source,expected,edits,names:strings(input.names),exclude:[],stage:'created'}
  if(action==='prepare')b=await analyze(await collect(b,provider),rpc)
  b=await call('create',b)
 }else{
  b=await call(action==='verify'?'verify':'get')
  if(['collect','analyze','resolve'].includes(action)){
   if(!['created','collected','ready','blocked'].includes(b.stage))fail('Session already committed.')
   if(action==='collect')b=await collect(b,provider)
   else{
    if(!b.rows)fail('Collect first.')
    if(action==='resolve'){
     b.edits={...b.edits,...input.edits}
     b.exclude=strings(input.exclude??b.exclude)
    }
    b=await analyze(b,rpc)
   }
   b=await call('save',b)
  }else if(['commit','publish','review'].includes(action)){
   if(action!=='review'){
    if(b.stage!==(action==='commit'?'ready':'reviewed')||!b.code||input.reviewCode!==b.code||b.report.errors.length||(action==='publish'&&lint(b.answers,b.expected).errors.length))
     fail('Review changed or blocked. Check session status.')
   }
   if(action==='commit'){
    b=await call('commit',{code:b.code})
    b=await call('review')
   }else b=await call(action,{code:input.reviewCode})
  }
 }
 if(['reviewed','published'].includes(b.stage)){
  const rows=action==='verify'?b.pool??[]:b.answers
  b.report=lint(rows,b.expected)
  const byKey=new Map(rows.map(r=>[r.stable_key,r]))
  if(b.keys.some(k=>!byKey.has(k)))b.report.errors.push(['membership'])
  if(action==='verify'){
   if(!b.active)b.report.errors.push(['inactive-or-ineligible'])
   for(const a of b.answers){
    const r=byKey.get(a.stable_key)
    if(!r||a.name_hu!==r.name_hu||a.name_en!==r.name_en||JSON.stringify(a.accepted_names)!==JSON.stringify(r.accepted_names))
     b.report.errors.push(['changed-answer',a.stable_key])
   }
   const live=(await rpc('game_rotation_catalog',{})).find(t=>t.topic_key===b.draft.topicKey)
   const rotation=[live?.game_category??null,live?.game_subcategory??null]
   if(!live||b.draft.category&&(rotation[0]!==b.draft.category||rotation[1]!==b.draft.subcategory))b.report.errors.push(['rotation-mismatch'])
   return {...summary(sid,b,input),rotation,verified:!b.report.errors.length}
  }
 }
 return summary(sid,b,input)
}

// Reconcile the caller's independent manifest against final saved or proposed names.
export function compareManifest(names,answers){
 const issues=[],used=new Set()
 for(const name of names){
  const matches=answers.filter(a=>[a.name_hu,a.name_en,...a.accepted_names??[]].some(n=>fold(n)===fold(name)))
  if(matches.length!==1||!fold(name))issues.push([matches.length?'ambiguous':'missing',name,...matches.map(m=>m.stable_key)])
  else if(used.has(matches[0].stable_key))issues.push(['repeated-entity',name])
  else used.add(matches[0].stable_key)
 }
 for(const a of answers)if(!used.has(a.stable_key))issues.push(['unexpected',a.stable_key])
 return issues
}
async function resolveNames(item,rpc){
 const names=strings(item.names)
 if(!names.length)return item
 if(names.length!==item.expected)fail('Manifest length differs from expected.')
 if(item.source?.q||item.draft?.keys?.length)return item
 const {rows,total}=await rpc('qfs_search',{p:{names,entity:item.draft?.type,limit:201,offset:0}})
 if(total>rows.length)fail('Too many matches. Supply explicit keys.')
 const issues=compareManifest(names,rows)
 if(issues.length)return {blocked:issues.filter(x=>x[0]!=='unexpected')}
 return {...item,draft:{...item.draft,keys:rows.map(r=>r.stable_key)}}
}

async function batchRequest({action,items},who,rpc,provider){
 if(!['prepare','commit','review','status','publish','verify'].includes(action)||
  !Array.isArray(items)||!items.length||items.length>10)fail('Choose a batch action and 1–10 questions.')
 const preparing=action==='prepare'
 const ids=items.map(x=>preparing?x?.draft?.topicKey:x?.sessionId)
 if(ids.some(x=>typeof x!=='string')||unique(ids).length!==ids.length)fail('Supply distinct topics or sessions.')
 if(preparing&&unique(items.map(x=>fold(x.draft.prompt))).length!==items.length)fail('Duplicate batch prompts.')
 const cache=new Map()
 const shared=(name,args)=>{
  if(!['game_topic_catalog','game_rotation_catalog','qfs_types'].includes(name))return rpc(name,args)
  if(!cache.has(name))cache.set(name,rpc(name,args))
  return cache.get(name)
 }
 const results=[]
 async function run(item){
  try{
   const next=preparing?await resolveNames(item,shared):{sessionId:item.sessionId,reviewCode:item.reviewCode}
   if(preparing&&Array.isArray(next.blocked))return {stage:'blocked',issues:next.blocked}
   const r=await sessionRequest('/import-session/'+action,next,who,shared,provider)
   const {stage,sessionId,found,reviewCode,receipt,verified,issues,errors,warnings}=r
   return {stage,...preparing&&{sessionId,new:r.new,rotation:r.rotation},found,reviewCode,verified,
    ...action==='verify'&&{rotation:r.rotation},
    ...receipt?.batch&&action==='commit'&&{batch:receipt.batch},
    ...issues?.length&&{issues,errors,warnings}}
  }catch(e){
   return {stage:preparing?'blocked':'check-status',error:e instanceof ImportError?e.message:'Check provider or session status.'}
  }
 }
 for(let i=0;i<items.length;i+=3)results.push(...await Promise.all(items.slice(i,i+3).map(run)))
 return {results}
}

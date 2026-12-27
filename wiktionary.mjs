import {createHash} from 'node:crypto'
import {ImportError,schemaRPC} from './imports.mjs'

const key=s=>s.trim().normalize('NFC').toLowerCase()
const unique=list=>[...new Set(list)]
const word=/^\p{L}[\p{L}\p{M}]*(?:-\p{L}[\p{L}\p{M}]*)*$/u
const valid=s=>typeof s==='string'&&s.length<=100&&word.test(s)
const positions=new Set('noun verb adjective adverb pronoun numeral conjunction interjection postposition particle determiner'.split(' '))
const huPOS=new Map(Object.entries({
 hunfn:'noun',hunige:'verb',hunige2:'verb',huntni:'verb',huntgy:'verb',hunmell:'adjective',
 hunhat:'adverb',főnév:'noun',ige:'verb',melléknév:'adjective',határozószó:'adverb'
}))
const register=new Map(Object.entries({bizalmas:'informal',vulgáris:'vulgar',régies:'archaic',szleng:'slang',irodalmi:'literary',colloquial:'informal'}))
const labels=new Set('formal informal vulgar archaic slang literary dated offensive derogatory childish regional medical technical rare dialectal obsolete'.split(' '))
function plain(s){
 s=s.replace(/<ref\b[^>]*>.*?<\/ref>/gi,'').replace(/<[^>]*>/g,'').replace(/'{2,}/g,'')
 for(let n=0;n<5;n++)s=s.replace(/\{\{([^{}]+)\}\}/g,(_,body)=>{
  const [name,a,b]=body.split('|')
  if(['l','m','link','mention','w'].includes(name))return name==='w'?a||'':b||''
  if(['gl','gloss','non-gloss definition'].includes(name))return '('+a+')'
  return ''
 })
 return s.replace(/\[\[([^\]]+)\]\]/g,(_,t)=>t.split('|').at(-1).split('#')[0])
  .replace(/\s+/g,' ').replace(/^[\s,:;]+/,'').trim().slice(0,1200)
}
function tags(s){
 const out=[]
 for(const m of s.matchAll(/\{\{([^{}]+)\}\}/g)){
  const [name,lang,...rest]=m[1].split('|')
  if(register.has(name))out.push(register.get(name))
  if(['label','lb','lbl'].includes(name)&&lang==='hu')for(const v of rest){
   if(labels.has(v)||register.has(v))out.push(register.get(v)||v)
  }
 }
 return unique(out)
}
function terms(line,lemma){
 const found=[]
 for(const m of line.matchAll(/\{\{(syn|synonyms?|ant|antonyms?)\|hu\|([^{}]+)\}\}/gi)){
  const parts=m[2].split('|'),values=parts.filter(s=>!s.includes('='))
  values.forEach((value,i)=>{
   const term=value.split('<')[0].trim()
   if(!valid(term)||key(term)===key(lemma))return
   const label=parts.find(v=>v.startsWith('q'+(i+1)+'='))?.split('=')[1]||value.match(/<(?:q|l):([^>]+)>/)?.[1]
   found.push({kind:m[1].startsWith('a')?'antonym':'synonym',term,label:label||null})
  })
 }
 return found
}

// Read headword sections only. Never assign a whole section's links to
// the last sense: the gloss must explicitly own its synonyms.
export function parseEntry(page,edition){
 const rev=page.revisions?.[0]
 if(!rev?.revid||!valid(page.title))return null
 const content=rev.slots?.main?.content?.normalize('NFC').replace(/<!--[\s\S]*?-->/g,'')||''
 const chunks=content.split(/^==(?!=)\s*([^=\n]+?)\s*==\s*$/m)
 const index=chunks.findIndex((v,i)=>i%2===1&&['hungarian','magyar','{{-hu-}}'].includes(key(v)))
 const text=index>0?chunks[index+1]:edition==='hu'?chunks[0]:''
 const senses=[],unassigned=[],parts=[],prefixes=[],suffixes=[],posSet=new Set()
 let pos=null,current=null,section='',syllables=null,hasForm=false
 for(const raw of text.split('\n')){
  const line=raw.trim()
  const heading=line.match(/^={3,}\s*([^=]+?)\s*={3,}$/)
  if(heading){
   section=key(heading[1])
   current=null
   pos=positions.has(section)?section:edition==='hu'?huPOS.get(section):null
   continue
  }
  if(edition==='hu'){
   const marker=line.match(/^\{\{([^}|]+)/)?.[1]?.trim().toLowerCase()
   if(marker==='hunl')break
   if(huPOS.has(marker)){pos=huPOS.get(marker);posSet.add(pos);section='';current=null}
   else if(marker==='hunsyn'||marker==='hunant'||marker?.startsWith('-')||marker==='hunl'){
    section=marker;pos=null;current=null
   }
  }
  if(/\{\{head\|hu\|[^|}]*\b(?:forms?|alakok)\b/i.test(line)){
   pos=null;current=null;hasForm=true;continue
  }
  if(pos&&/^#+(?![#*:])/.test(line)){
   current=null
   if(/\{\{(?:inflection of|infl of|plural of|form of|hu-inflection of|verb form of)\|/i.test(line)){hasForm=true;continue}
   const gloss=plain(line.replace(/^#+/,''))
   posSet.add(pos)
   if(/\p{L}/u.test(gloss)&&!gloss.includes('{{')){
    current={pos,gloss,labels:tags(line),relations:terms(line,page.title)}
    senses.push(current)
   }
   continue
  }
  if(current&&/^#+:/.test(line)){current.relations.push(...terms(line,page.title));continue}
  if(['hunsyn','hunant','synonyms','antonyms','szinonimák','ellentétek'].includes(section)&&line.startsWith('*')){
   const kind=['hunant','antonyms','ellentétek'].includes(section)?'antonym':'synonym'
   for(const m of line.matchAll(/\[\[([^#|\]]+)|\{\{(?:l|m|link)\|hu\|([^|}]+)/g)){
    const term=m[1]||m[2]
    if(valid(term)&&key(term)!==key(page.title))unassigned.push({kind,term})
   }
  }
  if(line.startsWith('#'))continue
  const count=line.match(/\{\{hu-syll\|([^{}]+)\}\}/)?.[1]?.split('|').length||
   Number(line.match(/\{\{rhymes?\|hu\|[^}]*?\|s=(\d+)\b/)?.[1])
  if(count>0&&count<=page.title.length)syllables=count
  if(!section.startsWith('etymology')&&section!=='-etim-'&&edition!=='hu')continue
  for(const m of line.matchAll(/\{\{(?:(af|affix|compound|com|prefix|suffix)\|hu\||összeetim\|)([^{}]+)\}\}/g)){
   const values=m[2].split('|').filter(x=>!x.includes('=')).map(x=>x.trim())
   if(!m[1]&&values.at(-1)==='magyar')values.pop()
   if(values.length<2)continue
   if(values.every(valid)&&key(values.join(''))===key(page.title)&&!['prefix','suffix'].includes(m[1]))parts.push(values)
   const start=values[0],end=values.at(-1)
   if((start.endsWith('-')||m[1]==='prefix')&&valid(start.replace(/-$/,'')))prefixes.push(start.replace(/-$/,'')+'-')
   if((end.startsWith('-')||m[1]==='suffix')&&valid(end.replace(/^-/,'') ))suffixes.push('-'+end.replace(/^-/,''))
  }
 }
 if(!posSet.size||senses.length>100)return null
 return {edition,url:'https://'+edition+'.wiktionary.org/w/index.php?oldid='+rev.revid+'#'+(edition==='en'?'Hungarian':'Magyar'),
  pos:[...posSet],senses,unassigned,parts,prefixes,suffixes,syllables,hasForm,multipleEtymologies:/^===Etymology 2/m.test(text)}
}

export function mergeEntries(lemma,sources){
 const warnings=[]
 function one(field,items){
  const values=unique(items.filter(Boolean).map(x=>JSON.stringify(x)))
  if(values.length>1){warnings.push('Conflicting '+field);return null}
  return values.length?JSON.parse(values[0]):null
 }
 const pos=unique(sources.flatMap(s=>s.pos))
 const compound=one('compound',sources.flatMap(s=>s.parts))
 const prefix=one('prefix',sources.flatMap(s=>s.prefixes))
 const suffix=one('suffix',sources.flatMap(s=>s.suffixes))
 const syllables=one('syllables',sources.map(s=>s.syllables))
 const ambiguous=sources.some(s=>s.hasForm)||pos.length>1||sources.some(s=>s.multipleEtymologies)
 if(ambiguous)warnings.push('Multiple analyses. Check morphology.')
 const vowels=lemma.match(/[aáeéiíoóöőuúüű]/giu)?.length
 return {id:key(lemma),lemma,pos,compound:ambiguous?null:compound,prefix:ambiguous?null:prefix,
  suffix:ambiguous?null:suffix,syllables:syllables||vowels||null,syllablesEstimated:!syllables&&!!vowels,
  letterEstimate:lemma.toLowerCase().replace(/-/g,'').replace(/ddzs|ccs|ddz|ggy|lly|nny|ssz|tty|zzs/g,'XX')
   .replace(/dzs|cs|dz|gy|ly|ny|sz|ty|zs/g,'X').length,
  warnings,sources}
}

const categories=['Hungarian nouns','Hungarian verbs','Hungarian adjectives','Hungarian compound nouns','Hungarian lemmas']
async function query(edition,params,request){
 const url='https://'+edition+'.wiktionary.org/w/api.php?'+new URLSearchParams({
  action:'query',format:'json',formatversion:2,...params})
 const response=await request(url,{headers:{'User-Agent':'QuickfireImporter/1.0 (https://github.com/Wolfer10/quickfire-importer)'},
  redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!response.ok)throw new ImportError(edition+' Wiktionary returned HTTP '+response.status+'. Retry later.')
 const data=await response.json()
 if(data.error||!data.query||data.warnings?.result)throw new ImportError('Incomplete Wiktionary response. Try a smaller batch.')
 return data
}
export async function searchWords({words,category,cursor,edition='both'},request=fetch){
 if(!['en','hu','both'].includes(edition))throw new ImportError('Choose en, hu or both editions.')
 let next
 if(category){
  if(words||!categories.includes(category)||cursor!=null&&(typeof cursor!=='string'||cursor.length>1000))
   throw new ImportError('Choose one supported Wiktionary category.')
  const result=await query('en',{list:'categorymembers',cmtitle:'Category:'+category,cmnamespace:0,
   cmlimit:25,...(cursor?{cmcontinue:cursor}:{})},request)
  words=result.query.categorymembers.map(m=>m.title)
  next=result.continue?.cmcontinue
  if(!words.length)return {rows:[],skipped:[],next}
 }
 if(!Array.isArray(words)||!words.length||words.length>25||words.some(w=>typeof w!=='string'||w.length>256))
  throw new ImportError('Supply 1–25 Hungarian headwords.')
 const seen=new Set(),skipped=[],titles=[]
 for(const raw of words){
  const title=key(raw)
  if(!valid(title)||seen.has(title)){
   skipped.push({title:raw,reason:valid(title)?'Repeated spelling':'Expected a single headword'})
  }else{titles.push(title);seen.add(title)}
 }
 const entries=new Map(titles.map(t=>[t,[]]))
 if(titles.length)await Promise.all((edition==='both'?['en','hu']:[edition]).map(async lang=>{
  const result=await query(lang,{prop:'revisions',rvprop:'content|ids',rvslots:'main',titles:titles.join('|')},request)
  if(result.query.pages.length!==titles.length)throw new ImportError('Incomplete page list. Retry with fewer words.')
  for(const page of result.query.pages){
   const source=parseEntry(page,lang)
   if(source)entries.get(key(page.title))?.push(source)
  }
 }))
 const rows=[]
 for(const [title,sources] of entries){
  if(!sources.length)skipped.push({title,reason:'Missing or unsupported Hungarian headword or inflection'})
  else rows.push(mergeEntries(title,sources.sort((a,b)=>a.edition.localeCompare(b.edition))))
 }
 return {rows,skipped,next}
}

export async function dictionaryRequest(route,input,actor,env=process.env,request=fetch){
 const commit=route==='/confirm'
 if(!['/search','/preview','/confirm'].includes(route)||commit&&actor==='agent:quickfire')
  throw new ImportError('Administrator confirmation required.')
 const report=await searchWords(input,request)
 if(route==='/search')return report
 const {rows}=report
 const existing=rows.length?await schemaRPC('qf_dictionary_existing',{spellings:rows.map(r=>r.id)},env,request):[]
 const duplicates=rows.filter(r=>existing.includes(r.id)).map(r=>r.id)
 const fresh=rows.map(r=>r.id).filter(k=>!duplicates.includes(k))
 const ids=input.ids??fresh
 if(!Array.isArray(ids)||ids.some(id=>!fresh.includes(id))||new Set(ids).size!==ids.length)
  throw new ImportError('Selection changed. Choose unique new words and review again.')
 const records=rows.filter(r=>ids.includes(r.id))
 const reviewCode=createHash('sha256').update(JSON.stringify([actor,records,duplicates])).digest('hex')
 if(!commit)return {...report,duplicates,fresh,selected:ids,
  reviewCode:records.length&&actor!=='agent:quickfire'?reviewCode:undefined}
 if(!records.length||input.reviewCode!==reviewCode)throw new ImportError('Source or selection changed. Review again.')
 return schemaRPC('qf_dictionary_import',{records,administrator:actor},env,request)
}

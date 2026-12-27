import {initDictionary} from './dictionary.js'
import {tablePicker} from './table-picker.js'
import {listGroups} from './sources.mjs'
import {sourceKey,fieldTypes,suggestUnique,describePlan} from './mapping.mjs'
import {initBuilder} from './builder.mjs'
const find=s=>document.querySelector(s)
const form=find('form'),list=find('main'),save=find('#save'),statusLine=find('#status')
const extract=find('#extract'),columns=find('#columns')
const picker=find('#provider'),builder=find('#builder'),term=form.querySelector('input')
const all=find('#all'),type=find('#type'),review=find('#review'),csv=find('#csv')
const mapper=find('#mapper'),mapping=find('#mapping'),plan=find('#plan'),approve=find('#approve')
let source,preview,approval,step=1,running=false
const local=()=>csv.checked&&!find('#local').hidden
const entryRows=()=>preview?preview.entries||[]:Array.from(list.children)
const selected=()=>entryRows().filter(el=>el.querySelector('input').checked)
const next=find('#next'),back=find('#back'),actions=find('#actions')
const entity=()=>type.selectedOptions[0]?.text
const headlines=['Choose a source','Select entries','Check column mappings','Confirm import']
const tables=tablePicker(find('#tablePicker'),request,busy)
initBuilder(post)
const resetDictionary=initDictionary(request,busy)

function duplicateCount(){
 const count=preview.duplicates.length
 return count+(count===1?' duplicate':' duplicates')
}
function clear(){
 preview=null
 step=1
 list.removeAttribute('id')
 list.replaceChildren()
 mapping.replaceChildren()
 type.replaceChildren()
 invalidate()
 find('#duplicates').open=false
}
function stage(n,scroll=true){
 step=n
 const query=source==='wikidata',csvMode=local()
 find('footer').hidden=source!=='movies'||n!==1
 find('#approveBox').hidden=n!==4||!approval
 find('#steps').hidden=query||csvMode
 for(const [i,el] of [...find('#steps').children].entries()){
  if(i+1===n)el.setAttribute('aria-current','step')
  else el.removeAttribute('aria-current')
  el.classList.toggle('done',i+1<n)
 }
 find('h1').textContent=query?'Wikidata query builder':csvMode?'Local CSV review':headlines[n-1]
 find('#sourceBox').hidden=n!==1
 review.hidden=n!==2
 mapping.hidden=n!==3&&!(n===2&&preview&&!preview.fresh.length&&type.value)
 find('#changes').hidden=n!==3
 const choosing=(n===2||n===3)&&!!preview?.entries
 find('#selectionBar').hidden=!choosing
 find('#tableNote').hidden=!choosing
 list.hidden=!choosing&&!query&&!csvMode
 mapper.hidden=n!==4
 actions.hidden=n===1&&!(csvMode&&list.childElementCount)
 back.hidden=n===1
 next.hidden=n!==2||!preview?.fresh.length
 plan.hidden=n!==3
 save.hidden=n!==4&&!csvMode
 statusLine.classList.remove('error')
 if(n===2)statusLine.textContent=preview.rows.length+' found · '+(preview.topic?
  preview.fresh.length+' new · '+duplicateCount()+' · '+(preview.crossTopic||[]).length+' allowed across topics':'Choose a type to finalize duplicates')
 if(n===3)statusLine.textContent=entity()+' · Open a field to change where it will be saved.'
 if(n===4)statusLine.textContent='Review the selected data before writing to Supabase.'
 if(scroll){
  window.scrollTo(0,0)
  find('h1').focus({preventScroll:true})
 }
 update()
}
function configure(){
 resetColumns()
 extract.value='subject'
 source=picker.value
 clear()
 resetDictionary(source==='wiktionary')
 const wiki=source==='wikipedia',query=source==='wikidata',country=source==='countries'
 form.hidden=query
 builder.hidden=!query
 find('#wikiOptions').hidden=!wiki
 find('#local').hidden=wiki||query||!!window.callImporter
 form.reset()
 stage(1,false)
 if(source==='wiktionary'){
  form.hidden=true
  find('#steps').hidden=find('#local').hidden=true
  find('h1').textContent='Hungarian dictionary'
  find('#intro').textContent='Preview headwords and their meanings from Wiktionary. All imports start in human review.'
  statusLine.textContent=''
  return
 }
 if(query){
  find('#intro').textContent='Combine conditions to find quiz answers. All conditions must match.'
  statusLine.textContent='Preview only · No API key required'
  if(find('#template').value.startsWith('hu-'))find('#load').click()
  return
 }
 find('#intro').textContent=wiki?'Paste an article or category URL. For a page of cities, choose List or table entries.':
  local()?'Select entries to add to your review CSV.':'Search by '+(country?'country name or code.':'English or Hungarian movie title.')
 term.maxLength=wiki?2048:160
 term.placeholder=wiki?'https://hu.wikipedia.org/wiki/…':country?'Try Hungary':'Try Son of Saul'
 term.setAttribute('aria-label',wiki?'Wikipedia URL':country?'Country':'Movie title')
 form.querySelector('button').textContent=local()?'Search':'Preview entries'
 statusLine.textContent=local()?'Check both names before saving.':'We’ll check for duplicates before you choose a type.'
 save.textContent=local()?'Add to review':'Confirm import'
}
picker.onchange=configure
csv.onchange=configure
function resetColumns(){
 tables.reset()
 columns.replaceChildren()
 columns.hidden=true
 find('#previewList').hidden=true
 form.querySelector('button').hidden=false
}
term.oninput=extract.onchange=()=>{
 clear()
 stage(1,false)
 resetColumns()
 if(source==='wikipedia'&&extract.value==='table'){
  find('#intro').textContent='Choose a table and a name column. Plain text and linked cells are both included.'
  form.querySelector('button').textContent='Find tables'
  statusLine.textContent=''
  return
 }
 const scan=source==='wikipedia'&&extract.value==='list'
 if(source==='wikipedia')find('#intro').textContent=scan?'Choose the name column after scanning. Other columns will be available for mapping.':'Paste an article or category URL.'
 form.querySelector('button').textContent=scan?'Find lists':local()?'Search':'Preview entries'
 statusLine.textContent=''
}
columns.onchange=()=>{clear();updateListCount()}
function updateListCount(){
 const count=new Set(Array.from(columns.querySelectorAll(':checked'),box=>box.titles).flat()).size
 const button=find('#previewList')
 button.disabled=!count
 button.textContent=count?'Preview '+count+' '+(count===1?'entry':'entries'):'Preview import'
 statusLine.textContent=count?'Preview checks for duplicates in Supabase. Nothing will be imported yet.':'Select a name column or list to continue.'
}
function showGroups(groups){
 const ranked=groups.filter(g=>g.suggested).sort((a,b)=>b.titles.length-a.titles.length)
 const primary=ranked.length===1||ranked[0]?.titles.length>ranked[1]?.titles.length?ranked[0]:null
 const other=document.createElement('details')
 const summary=document.createElement('summary')
 const options=document.createElement('div')
 other.append(summary,options)
 for(const group of groups){
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox'
  box.titles=group.titles
  box.fields=group.fields
  box.header=group.header
  box.checked=group===primary
  const heading=document.createElement('strong')
  heading.textContent=group.label+' · '+group.titles.length+' linked '+(group.titles.length===1?'name':'names')
  const sample=document.createElement('small')
  sample.textContent=group.titles.slice(0,3).join(', ')
  label.append(box,heading,sample)
  if(group.fields){
   const fields=new Set()
   for(const values of group.fields.values())for(const key of Object.keys(values))fields.add(key)
   const extra=document.createElement('small')
   extra.textContent=fields.size?'Also available for mapping · '+[...fields].join(', '):'No additional table fields found.'
   label.append(extra)
  }
  const secondary=primary?group!==primary:!group.fields&&groups.some(g=>g.fields)
  ;(secondary?options:columns).append(label)
 }
 if(options.children.length){
  summary.textContent='Other columns and lists ('+options.children.length+')'
  columns.append(other)
 }
 columns.hidden=false
 form.querySelector('button').hidden=true
 find('#previewList').hidden=false
 updateListCount()
}

function update(){
 if(source==='wikidata')return
 const n=selected().length
 find('#count').textContent=n+' of '+entryRows().length+' selected'
 all.textContent=n&&n===entryRows().length?'Clear selection':'Select all'
 const mapped=choices().length>0
 if(preview?.entries)showChanges()
 const help=find('#saveHelp')
 let reason=''
 if(local())reason=n?'':'Select at least one entry.'
 else if(step===2){
  reason=!type.value?'Choose an entity type to check for duplicates.':
   !preview.fresh.length?'All entries match existing records for this selection.':!n?'Select at least one new entry.':''
  next.disabled=!!reason
 }else if(step===3){
  reason=!n?'Select at least one entry.':''
  plan.disabled=!!reason
  plan.textContent=mapped?'Review changes and SQL':'Review import'
 }else if(step===4&&mapped&&(!approval||!approve.checked))reason='Check the approval box to enable import.'
 help.classList.toggle('blocked',!!reason)
 help.textContent=reason||(local()?n+' selected':step===2?n+' selected · '+entity():
  step===3&&!mapped?'Only base fields will be saved to quiz_item.':n+' selected · '+entity())
 save.disabled=!!reason||!n||(!local()&&(step!==4||!type.value))
}
list.onchange=()=>{invalidate();update()}
type.onchange=()=>busy(async()=>{
 const previous=preview.topic||''
 const topic=type.value
 const unchecked=new Set(preview.fresh.filter((_,i)=>!preview.entries[i].querySelector('input').checked))
 invalidate()
 try{
  const result=await request('/preview',{rows:preview.rows,type:topic||undefined})
  Object.assign(preview,result,{topic})
 }catch(error){type.value=previous;throw error}
 displayPreview()
 preview.fresh.forEach((index,i)=>{
  if(unchecked.has(index))preview.entries[i].querySelector('input').checked=false
 })
 renderMappings()
 stage(2,false)
},'Checking names and aliases for this type…')
next.onclick=()=>stage(3)
back.onclick=()=>{
 invalidate()
 if(step===2){
  clear()
  stage(1)
  if(!columns.hidden)updateListCount()
  else statusLine.textContent='Edit the source and preview again.'
 }else stage(step-1)
}
approve.onchange=update
mapping.onchange=mapping.oninput=()=>{invalidate();update()}
all.onclick=()=>{
 invalidate()
 const check=selected().length!==entryRows().length
 for(const el of entryRows())el.querySelector('input').checked=check
 update()
}
async function request(path,data){
 const body=JSON.stringify({...data,source})
 if(new Blob([body]).size>4000000)throw Error('Too much data. Choose a smaller category or search.')
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body})
 const result=await response.json().catch(()=>{throw Error('The server did not return data. Check your connection.')})
 if(!response.ok)throw Error(result.error||'Request failed.')
 return result
}
async function busy(task,message='Loading results…'){
 if(running)return
 running=true
 const parts=['#sourceBox','#builder','#review','#mapping','#selectionBar','main','#mapper','#actions']
 for(const selector of parts)find(selector).inert=true
 statusLine.className='loading'
 statusLine.textContent=message
 if(statusLine.getBoundingClientRect().top<0)window.scrollTo(0,0)
 try{await task()}catch(e){
  statusLine.className='error'
  statusLine.textContent=e.message
  statusLine.scrollIntoView({block:'center'})
 }finally{
  statusLine.classList.remove('loading')
  for(const selector of parts)find(selector).inert=false
  running=false
  update()
 }
}
function post(path,data,done){
 return busy(async()=>done(await request(path,data)))
}
form.onsubmit=e=>{
 e.preventDefault()
 busy(async()=>{
  clear()
  const q=term.value
  statusLine.textContent=source==='wikipedia'?'Reading Wikipedia…':'Searching '+picker.selectedOptions[0].text+'…'
  let stats,rows=[],nameField=source==='wikipedia'?'Article title':'Name'
  if(source==='wikipedia'){
   if(extract.value==='table'){
    if(find('#tablePicker').hidden){
     await tables.scan(q)
     form.querySelector('button').hidden=true
     statusLine.textContent='Check the first three rows and choose the name column.'
     return
    }
    const result=await tables.read()
    rows=result.rows
    stats=result.stats
    nameField=result.nameField
   }else if(extract.value==='list'){
    if(columns.hidden){
     const groups=listGroups(await request('/search',{q,scan:true}))
     if(!groups.length)throw Error('No linked entries found in tables or lists.')
     showGroups(groups)
     return
    }
    const groups=Array.from(columns.querySelectorAll(':checked'))
    nameField=[...new Set(groups.map(box=>box.header||'List entry'))].join(' / ')
    const fields=new Map()
    for(const box of groups)for(const title of box.titles){
     const values=box.fields?.get(title)||{}
     fields.set(title,{...fields.get(title),...values})
    }
    const titles=[...fields.keys()]
    if(!titles.length||titles.length>10000)throw Error('Select between 1 and 10,000 linked entries.')
    for(let i=0;i<titles.length;i+=50){
     statusLine.textContent='Resolving Wikipedia entries · '+i+' of '+titles.length
     const page=await request('/search',{q,titles:titles.slice(i,i+50)})
     for(const row of page.rows)rows.push({...row,fields:fields.get(row.title)||fields.get(row.original)||{}})
    }
   }else{
   let cursor
   const visited=new Set()
   do{
    const page=await request('/search',{q,links:extract.value==='links',cursor})
    rows.push(...page.rows)
    cursor=page.next
    statusLine.textContent=rows.length+' entries loaded from Wikipedia…'
    if(visited.has(cursor)||rows.length>10000)throw Error('Could not load the complete list. Try a smaller category.')
    visited.add(cursor)
   }while(cursor)
   }
  }else rows=await request('/search',{q})
  if(!rows.length){statusLine.textContent='No entries found.';return}
  if(local()){
   appendRows(rows)
   stage(1,false)
   statusLine.textContent=rows.length+' results. Check both names before saving.'
   return
  }
  for(const row of rows){
   if(source==='movies')row.fields={year:row.year,...row.details}
   if(source==='countries')row.fields={iso_alpha2:row.id,iso3:row.iso3,numeric:row.numeric,landlocked:row.landlocked}
   if(source==='wikipedia'&&!stats)row.fields={wikidata_id:row.id.startsWith('Q')?row.id:null,...row.fields}
  }
  statusLine.textContent='Comparing '+rows.length+' entries with Supabase…'
  const result=await request('/preview',{rows})
  statusLine.textContent='Loading table columns and saved mappings…'
  const {catalog,tracking}=await request('/catalog',{})
  find('#trackingWarning').hidden=!!tracking
  preview={rows,...result,catalog,nameField,tracking,stats}
  displayPreview()
  stage(2)
 })
}
function displayPreview(){
  const {fresh,duplicates,types,rows,topic}=preview
  find('#duplicates summary').textContent=duplicateCount()+(topic?' skipped':' pending type selection')
  find('#duplicates ul').replaceChildren(...duplicates.map(({i,match,reason})=>{
   const li=document.createElement('li')
   li.textContent=(rows[i].title||rows[i].hu||rows[i].en)+' → '+match+' ('+reason+')'
   return li
  }))
  review.hidden=false
  type.replaceChildren(new Option('Choose entity type',''),...types.map(t=>new Option(t.type_key,t.id)))
  type.value=topic||''
  find('#typeHelp').textContent=topic?'Matching names in other topics are allowed and marked below.':'Choose an entity type to recheck names and aliases within that topic.'
  find('#review label span').textContent='Required'
  find('#duplicates').hidden=!duplicates.length
  preview.indices=fresh.length?fresh:rows.map((_,i)=>i)
  preview.fields=[...new Set(preview.indices.flatMap(i=>Object.keys(rows[i].fields)))].sort((a,b)=>Number(a==='wikidata_id')-Number(b==='wikidata_id'))
  list.replaceChildren()
  preview.entries=null
  if(fresh.length)renderEntries()
}
function destinations(mappings){
 const tables=new Set()
 if(mappings.some(m=>['column','lookup'].includes(m.mode)))tables.add(entity())
 tables.add('quiz_item')
 for(const m of mappings){
  if(m.mode==='fact')tables.add('fact')
  if(m.mode==='attribute')tables.add('item_attribute')
 }
 return [...tables]
}
save.onclick=()=>{
 if(local())return saveCSV()
 if(step!==4||!preview||!type.value||running)return
 const payload=selection()
 if(payload.mappings.length&&(!approval||!approve.checked))return
 if(!preview.tracking){
  if(!confirm('History tracking is unavailable. This import may not be reversible. Continue without tracking?'))return
  payload.allowLegacy=true
 }
 if(!payload.selected.length||!confirm('Import '+payload.selected.length+' entries as '+entity()+' into Supabase for review?'))return
 busy(async()=>{
  let result
  try{
   result=await request('/confirm',{...payload,approval})
  }catch(error){
   invalidate()
   stage(3)
   throw Error(error.message+' Verify the database and preview again before retrying.')
  }
  window.tableVersion?.(true)
  const tables=destinations(payload.mappings)
  const url=new URL('./tables.html',location.href)
  url.searchParams.set('table',tables[0])
  try{
   const keys=payload.selected.map(i=>sourceKey(source,payload.rows[i].id))
   const token=crypto.randomUUID()
   sessionStorage.setItem('quickfire-receipt',JSON.stringify({token,tables,keys,batch:result.batch}))
   url.searchParams.set('receipt',token)
  }catch{
   url.searchParams.set('saved',String(result.count))
  }
  clear()
  actions.hidden=true
  mapper.hidden=true
  statusLine.textContent=result.count+' imported. Opening '+tables[0]+'…'
  location.replace(url.href)
 },'Checking duplicates and saving '+payload.selected.length+' entries…')
}
function appendRows(rows){
    for(const row of rows){
      const el=document.createElement('article')
      el.innerHTML='<div><label><input type="checkbox"> <span></span></label><br><a target="_blank" rel="noopener">TMDB ↗</a></div><label>English<input type="text"></label><label>Hungarian<input type="text"></label>'
      el.querySelector('span').textContent=row.year||'Undated'
      el.querySelector('a').href='https://www.themoviedb.org/movie/'+row.id
      const [,en,hu]=el.querySelectorAll('input')
      en.value=row.en
      hu.value=row.hu
      if(source==='countries'){
        el.querySelector('span').textContent=row.id+' / '+row.iso3
        const link=el.querySelector('a')
        link.href='https://restcountries.com/docs/countries'
        link.textContent='API docs ↗'
        const info=document.createElement('small')
        info.style.gridColumn='1/-1'
        info.textContent='ISO '+row.numeric+' · Landlocked: '+(row.landlocked??'unknown')+(row.existing?' · Already saved as '+row.existing:' · New code')
        el.append(info)
        if(local()&&row.existing)el.querySelectorAll('input').forEach(input=>input.disabled=true)
      }
      el.readRow=()=>({...row,en:en.value,hu:hu.value})
      list.append(el)
    }
}
function saveCSV(){
  const rows=selected().map(el=>el.readRow())
  post('/import',{rows},result=>{
    statusLine.textContent=result.count+' added to answers.csv for review. '+(rows.length-result.count)+' skipped due to matching codes, IDs or names.'
    selected().forEach(el=>el.querySelector('input').checked=false)
  })
}

// Keep Wikipedia markup inert. Only text and article titles leave the template.
function invalidate(){
 approval=null
 approve.checked=false
 find('#approval').hidden=true
}
function choices(){
 return Array.from(mapping.querySelectorAll('.mapping'),row=>row.read()).filter(m=>m.mode!=='ignore')
}
function selection(){
 const {rows,revision,fresh}=preview
 const selected=fresh.filter((_,i)=>preview.entries[i].querySelector('input').checked)
 const manual=Array.from(mapping.querySelectorAll('.manual'),row=>row.read())
 if(manual.some(m=>preview.fields.includes(m.field)))throw Error('Manual field conflicts with a source field.')
 const values=Object.fromEntries(manual.map(m=>[m.field,m.value]))
 return {rows:manual.length?rows.map(row=>({...row,fields:{...row.fields,...values}})):rows,
  revision,selected,type:type.value,mappings:choices().map(({value,...m})=>m)}
}
function renderMappings(){
 invalidate()
 mapping.replaceChildren()
 if(!preview)return
 mapping.hidden=false
 const {catalog,fields,rows,indices,nameField}=preview
 const entity=preview.types.find(t=>String(t.id)===type.value)?.type_key
 const heading=document.createElement('h2')
 heading.textContent=(source==='wikipedia'?'Wikipedia':'API')+' → Database'
 const help=document.createElement('p')
 help.textContent=!catalog?'Base fields only. Install the Supabase import migration to map extra fields.':
  !entity?'Choose an entity type above to map the remaining fields.':
  !preview.fresh.length?'All rows are duplicates. These suggestions do not change existing records.':
  preview.stats?'New columns start as ignored. Open a field to choose a destination.':
  'Check each destination. New columns are created only after approval.'
 const base=document.createElement('details')
 base.innerHTML='<summary>Automatic name and source fields</summary>'
 mapping.append(heading,help,base)
 function fixed(from,to){
  const line=document.createElement('div')
  line.className='fixed'
  const title=document.createElement('strong')
  title.textContent=from
  const destination=document.createElement('span')
  destination.textContent='→ '+to
  line.append(title,destination)
  base.append(line)
 }
 fixed(preview.stats?'Hungarian name':nameField+' · Hungarian','quiz_item.name_hu')
 fixed(source==='wikipedia'&&!preview.stats?'English article title':'English name','quiz_item.name_en')
 fixed('Source URL','quiz_item.source_url')
 if(!entity||!catalog){
  for(const field of fields)fixed(field,catalog?'Choose entity type':'Ignored')
  return
 }
 const cols=catalog.tables[entity]||{}
 if(cols.item_id)fixed('Generated quiz_item.id',entity+'.item_id · automatic link')
 const used=new Set()
 for(const field of fields){
  const values=indices.map(i=>rows[i].fields[field]).filter(v=>v!=null&&v!=='')
  if(!values.length){fixed(field,'No values · ignored');continue}
  const proposed=suggestUnique(field,values,entity,source,catalog,used,!!preview.stats)
  const row=document.createElement('details')
  row.className='mapping'
  row.innerHTML='<summary><span class="route"></span><small></small></summary><div class="editor"><strong></strong><label>Store as<select></select></label><label>Destination name<input placeholder="Destination"></label><label>Data type<select></select></label></div>'
  const label=row.querySelector('strong'),name=row.querySelector('input')
  const [mode,kind]=row.querySelectorAll('select')
  const route=row.querySelector('.route')
  const previous=catalog.saved[entity+':'+source+':'+field]
  if(previous){
   const history=document.createElement('small')
   history.textContent='Last import mapping · '+destination(previous.mode,previous.name)
   label.append(history)
  }
  label.prepend(field)
  const sample=document.createElement('small')
  sample.textContent=String(values[0]).slice(0,80)+' · '+values.length+' values'
  label.append(sample)
  for(const [control,role] of [[mode,'Mapping'],[name,'Destination'],[kind,'Type']])control.setAttribute('aria-label',role+' for '+field)
  for(const [value,text] of Object.entries({ignore:'Ignore',column:'Table column',lookup:'Lookup + FK',attribute:'Item attribute',fact:'Existing fact'})){
   if(!cols.item_id&&['lookup','column'].includes(value))continue
   mode.add(new Option(text,value))
  }
  for(const value of fieldTypes)kind.add(new Option(value,value))
  mode.value=proposed.mode
  name.value=proposed.name
  kind.value=proposed.type
  const hint=document.createElement('small')
  label.append(hint)
  const options=document.createElement('datalist')
  options.id='targets-'+mapping.children.length
  name.setAttribute('list',options.id)
  row.append(options)
  function destination(action,key){
   return {
    column:entity+'.'+key,lookup:entity+'.'+key+'_id → qf_ref_'+key+'.label',
    attribute:'item_attribute.attribute_key = '+key,
    fact:'fact → predicate.'+key,ignore:'Ignored'
   }[action]
  }
  function refresh(){
   const existing=mode.value==='column'&&Object.hasOwn(cols,name.value)
   const fact=mode.value==='fact'&&catalog.predicates[name.value]
   if(existing)kind.value=cols[name.value]
   else if(!kind.value)kind.value=proposed.type
   if(fact)kind.value=fact==='decimal'?'numeric':fact
   if(mode.value==='lookup')kind.value='text'
   name.disabled=mode.value==='ignore'
   kind.disabled=name.disabled||existing||!!fact||mode.value==='lookup'
   const dest=name.value.trim()
   const target=destination(mode.value,dest)
   route.textContent=field+' → '+target
   row.querySelector('summary small').textContent=String(values[0]).slice(0,48)+' · '+(mode.value==='ignore'?'Ignored':kind.value)
   hint.textContent=mode.value==='ignore'&&field==='wikidata_id'?'Included in quiz_item.stable_key':
    existing&&!kind.value?'Unsupported column type ('+cols[name.value]+'). Choose another destination.':
    mode.value==='column'?(existing?'Existing column':'New column'):''
   const targets=mode.value==='fact'?catalog.predicates:mode.value==='column'?cols:{}
   options.replaceChildren(...Object.keys(targets).filter(k=>!k.endsWith('_id')).map(k=>new Option(k,k)))
  }
  kind.onchange=mode.onchange=name.oninput=refresh
  refresh()
  row.read=()=>({field,mode:mode.value,name:name.value.trim(),type:kind.value})
  if(!preview.fresh.length)for(const control of [mode,name,kind])control.disabled=true
  mapping.append(row)
 }
 if(!cols.item_id||!preview.fresh.length)return
 const add=document.createElement('button')
 add.type='button'
 add.textContent='Add shared column value'
 mapping.append(add)
 add.onclick=()=>{
  const row=document.createElement('div')
  row.className='mapping manual'
  row.innerHTML='<div class="editor"><strong>Manual value for all selected entries</strong><label>Column name<input placeholder="occupation" autocapitalize="none"></label><label>Data type<select></select></label><label>Shared value<input placeholder="inventor"></label><button type="button">Remove</button></div>'
  const [name,value]=row.querySelectorAll('input')
  const kind=row.querySelector('select')
  for(const t of fieldTypes)kind.add(new Option(t==='text[]'?'Text list (comma-separated)':t,t))
  name.oninput=()=>{
   const existing=cols[name.value.trim()]
   if(fieldTypes.includes(existing))kind.value=existing
   kind.disabled=fieldTypes.includes(existing)
  }
  row.read=()=>({field:'Manual · '+name.value.trim(),name:name.value.trim(),type:kind.value,mode:'column',value:value.value})
  row.querySelector('button').onclick=()=>{row.remove();invalidate();update()}
  add.before(row)
  invalidate()
  update()
  name.focus()
 }
}
plan.onclick=()=>busy(async()=>{
 invalidate()
 const payload=selection()
 const mapped=payload.mappings.length>0
 const result=mapped?await request('/plan',payload):null
 const indices=payload.selected.slice(0,5)
 const table=find('#samples')
 table.replaceChildren()
 const fields=payload.mappings.map(m=>m.name)
 const header=table.createTHead().insertRow()
 for(const label of ['name_hu',...fields,'name_en','source_url']){
  const th=document.createElement('th')
  th.textContent=label
  header.append(th)
 }
 const body=table.createTBody()
 for(const [j,i] of indices.entries()){
  const row=payload.rows[i],sample=result?.samples[j]
  const hu=row.hu||row.en||row.title
  const tr=body.insertRow()
  const url=source==='wikipedia'?row.url:source==='movies'?'https://www.themoviedb.org/movie/'+row.id:
   'https://api.restcountries.com/countries/v5/codes.alpha_2/'+row.id
  for(const value of [hu,...fields.map(key=>sample.values[key]),row.en||hu])tr.insertCell().textContent=value??'—'
  const link=document.createElement('a')
  link.textContent='Source ↗'
  link.href=url
  link.target='_blank'
  link.rel='noopener'
  tr.insertCell().append(link)
 }
 const destinationsList=destinations(payload.mappings)
 find('#summary').textContent=entity()+' · '+payload.selected.length+' selected · '+duplicateCount()+(topic?' skipped':' pending type selection')
 const detail=document.createElement('p')
 detail.textContent='Saving to '+destinationsList.join(', ')+'.'+(indices.length<payload.selected.length?' First five selected rows shown.':'')
 find('#summary').append(detail)
 if(mapped){
  approval=result.token
  const mappings=result.mappings.map(m=>{
   const target={column:entity()+'.'+m.name,lookup:entity()+'.'+m.name+'_id',attribute:'item_attribute · '+m.name,fact:'fact · '+m.name}[m.mode]
   return m.field+' → '+target+' ('+m.type+')'
  })
  find('#ddl').textContent=mappings.join('\n')+'\n\n'+
   (result.statements.length?result.statements.map(s=>s+';').join('\n'):'No schema changes.')
  find('#payload').textContent=JSON.stringify(result.samples,null,2)
  find('#approval').hidden=false
 }
 stage(4)
},'Validating selected rows and checking schema changes…')

function renderEntries(){
 const {fresh,rows,fields}=preview
 const note=find('#tableNote')
 note.hidden=false
 const hasDetails=fields.some(field=>field!=='wikidata_id')
 note.textContent=(hasDetails?'Scroll across to check source values.':
  'Only names and source identifiers were found. No other source fields were extracted.')
 if(preview.stats){
  const s=preview.stats
  note.textContent=s.total+' table rows · '+s.blankNames+' blank names skipped · '+s.translated+' translations · '+s.unmatched+' unmatched · '+s.ambiguous+' ambiguous. Missing translations reuse the source name.'
 }
 const table=document.createElement('table')
 table.setAttribute('aria-label','New entries and source values')
 const header=table.createTHead().insertRow()
 preview.hints=new Map()
 function heading(label,hint){
  const cell=document.createElement('th')
  cell.scope='col'
  cell.textContent=label
  const description=document.createElement('small')
  description.textContent=hint
  cell.append(description)
  header.append(cell)
  return description
 }
 heading('Hungarian','quiz_item.name_hu')
 for(const field of fields)preview.hints.set(field,heading(field,''))
 heading('English','quiz_item.name_en')
 heading('Source','quiz_item.source_url')
 const body=table.createTBody()
 const other=new Map((preview.crossTopic||[]).map(({i,matches})=>[i,matches]))
 preview.entries=fresh.map(i=>{
  const row=rows[i]
  const tr=body.insertRow()
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox'
  box.checked=true
  label.append(box,row.hu||row.en||row.title)
  const cell=tr.insertCell()
  cell.append(label)
  if(row.ambiguous){
   const note=document.createElement('small')
   note.textContent='Multiple matches · translation skipped'
   cell.append(document.createElement('br'),note)
  }
  if(other.has(i)){
   const note=document.createElement('small')
   note.textContent='Allowed · also matches '+other.get(i).map(x=>x.topic+' '+x.match).join(', ')
   cell.append(document.createElement('br'),note)
  }
  for(const field of fields){
   const value=Object.hasOwn(row.fields,field)?row.fields[field]:null
   tr.insertCell().textContent=value==null||value===''?'—':String(value)
  }
  tr.insertCell().textContent=row.en||row.hu||row.title
  const link=document.createElement('a')
  link.href=source==='wikipedia'?row.url:source==='movies'?'https://www.themoviedb.org/movie/'+row.id:
   'https://api.restcountries.com/countries/v5/codes.alpha_2/'+row.id
  link.target='_blank'
  link.rel='noopener'
  link.textContent=(row.title||row.id)+' ↗'
  const sourceCell=tr.insertCell()
  sourceCell.append(link)
  if(row.translationUrl){
   const translation=link.cloneNode()
   translation.href=row.translationUrl
   translation.textContent='Translation ↗'
   sourceCell.append(document.createElement('br'),translation)
  }
  return tr
 })
 list.id='entries'
 list.replaceChildren(table)
 list.scrollTop=list.scrollLeft=0
}

function showChanges(){
 const panel=find('#changes')
 panel.hidden=step!==3
 const entity=preview.types.find(t=>String(t.id)===type.value)?.type_key
 const ready=entity&&preview.catalog
 const {additions,destinations}=ready?describePlan(entity,preview.catalog,choices()):{additions:[],destinations:new Map()}
 for(const [field,hint] of preview.hints){
  hint.textContent=destinations.get(field)||(ready?'Ignored':'Source value')
 }
 const title=document.createElement('strong')
 title.textContent=!preview.catalog?'Base fields only · Schema mapping unavailable':
  !entity?'Choose an entity type above to see proposed columns':
  !additions.length?'No new columns or tables proposed':'Proposed changes in execution order'
 panel.replaceChildren(title)
 if(additions.length){
  const steps=document.createElement('ol')
  for(const text of additions){
   const li=document.createElement('li')
   li.textContent=text
   steps.append(li)
  }
  panel.append(steps)
 }
}

configure()
find('#workflow').inert=false

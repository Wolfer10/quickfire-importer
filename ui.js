import {fieldTypes,suggest,describePlan} from './mapping.mjs'
import {initBuilder} from './builder.mjs'
const find=s=>document.querySelector(s)
const form=find('form'),list=find('main'),save=find('#save'),statusLine=find('#status')
const extract=find('#extract'),columns=find('#columns')
const picker=find('header select'),builder=find('#builder'),term=form.querySelector('input')
const all=find('#all'),type=find('#type'),review=find('#review'),csv=find('#csv')
const mapper=find('#mapper'),mapping=find('#mapping'),plan=find('#plan'),approve=find('#approve')
let source,preview,approval
const local=()=>csv.checked&&!find('#local').hidden
const entryRows=()=>preview?preview.entries||[]:Array.from(list.children)
const selected=()=>entryRows().filter(el=>el.querySelector('input').checked)
initBuilder(post)

function clear(){
 preview=null
 find("#saveHelp").hidden=true
 list.removeAttribute("id")
 find("#changes").hidden=find("#tableNote").hidden=true
 mapper.hidden=mapping.hidden=true
 mapping.replaceChildren()
 invalidate()
 list.replaceChildren()
 review.hidden=find('section').hidden=true
 find('#duplicates').open=false
}
function configure(){
 resetColumns()
 extract.value='subject'
 source=picker.value
 clear()
 const wiki=source==='wikipedia',query=source==='wikidata',country=source==='countries'
 form.hidden=query
 builder.hidden=!query
 find('#wikiOptions').hidden=!wiki
 find('#local').hidden=wiki||query||!!window.callImporter
 form.reset()
 if(query){
  find('h1').textContent='Wikidata query builder'
  find('p').textContent='Combine conditions to find quiz answers. All conditions must match.'
  statusLine.textContent='Preview only · No API key required'
  if(find('#template').value.startsWith('hu-'))find('#load').click()
  return
 }
 find('h1').textContent=wiki?'Import from Wikipedia':country?'Import countries':'Import movie titles'
 find('p').textContent=wiki?'Paste an article or category URL. Categories include all direct articles.':
  local()?'Select entries to add to the local review CSV.':'Search the API and compare the results with your Supabase answer bank.'
 term.maxLength=wiki?2048:160
 term.placeholder=wiki?'https://hu.wikipedia.org/wiki/Kategória:Magyar_színészek':country?'Try Hungary':'Try Son of Saul'
 term.setAttribute('aria-label',wiki?'Wikipedia URL':country?'Country':'Movie title')
 form.querySelector('button').textContent=local()?'Search':'Preview import'
 statusLine.textContent=local()?'Check both names before saving.':'Nothing is written until you confirm.'
 all.hidden=local()
 save.textContent=local()?'Add to review':'Confirm import'
}
picker.onchange=configure
csv.onchange=configure
configure()
function resetColumns(){
 columns.replaceChildren()
 columns.hidden=true
 find('#previewList').hidden=true
 form.querySelector('button').hidden=false
}
term.oninput=extract.onchange=()=>{
 clear()
 resetColumns()
 const scan=source==='wikipedia'&&extract.value==='list'
 if(source==='wikipedia')find('p').textContent=scan?'Choose the column containing the names. Other fields from each row are included for mapping.':'Paste an article or category URL. Categories include all direct articles.'
 form.querySelector('button').textContent=scan?'Find lists':local()?'Search':'Preview import'
 statusLine.textContent=scan?'Choose the column containing the names after scanning.':'Run a new search to refresh results.'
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
 find('#count').textContent=n+(local()?' selected':' to import')
 all.textContent=n&&n===entryRows().length?'Clear selection':'Select all'
 const mapped=choices().length>0
 if(preview?.entries)showChanges()
 plan.hidden=!mapped
 plan.disabled=!n
 const help=find('#saveHelp')
 help.hidden=!preview?.entries
 help.textContent=!n?'Select at least one entry.':!type.value?'Choose an entity type above.':
  !mapped?'Only the base fields will be imported.':!approval?'Review the changes and SQL above to enable confirmation.':
  !approve.checked?'Check the approval box above to enable confirmation.':'Ready to import '+n+' selected entries.'
 save.disabled=!n||(!local()&&(!type.value||!preview||mapped&&(!approval||!approve.checked)))
}
list.onchange=()=>{invalidate();update()}
type.onchange=()=>{renderMappings();update()}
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
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Request failed.')
 return result
}
async function busy(task){
 if(picker.disabled)return
 picker.disabled=mapping.inert=mapper.inert=builder.inert=form.inert=list.inert=review.inert=csv.disabled=find('#wikiOptions').inert=find('section').inert=true
 statusLine.textContent='Working…'
 try{await task()}catch(e){statusLine.textContent=e.message}
 finally{
  picker.disabled=mapping.inert=mapper.inert=builder.inert=form.inert=list.inert=review.inert=csv.disabled=find('#wikiOptions').inert=find('section').inert=false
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
  let rows=[],nameField=source==='wikipedia'?'Article title':'Name'
  if(source==='wikipedia'){
   if(extract.value==='list'){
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
   find('section').hidden=false
   statusLine.textContent=rows.length+' results. Check both names before saving.'
   return
  }
  for(const row of rows){
   if(source==='movies')row.fields={year:row.year,...row.details}
   if(source==='countries')row.fields={iso_alpha2:row.id,iso3:row.iso3,numeric:row.numeric,landlocked:row.landlocked}
   if(source==='wikipedia')row.fields={wikidata_id:row.id.startsWith('Q')?row.id:null,...row.fields}
  }
  statusLine.textContent='Comparing '+rows.length+' entries with Supabase…'
  const result=await request('/preview',{rows})
  const {catalog,tracking}=await request('/catalog',{})
  find('#trackingWarning').hidden=!!tracking
  preview={rows,...result,catalog,nameField,tracking}
  const {fresh,duplicates,types}=result
  const skipped=duplicates.length+(duplicates.length===1?' duplicate':' duplicates')
  statusLine.textContent=rows.length+' found · '+fresh.length+' new · '+skipped
  find('#duplicates summary').textContent=skipped+' skipped'
  find('#duplicates ul').replaceChildren(...duplicates.map(({i,match,reason})=>{
   const li=document.createElement('li')
   li.textContent=(rows[i].title||rows[i].hu||rows[i].en)+' → '+match+' ('+reason+')'
   return li
  }))
  review.hidden=false
  type.replaceChildren(new Option('Choose entity type',''),...types.map(t=>new Option(t.type_key,t.id)))
  type.disabled=false
  showSamples()
  if(fresh.length)renderEntries()
  find('section').hidden=!fresh.length
 })
}
save.onclick=()=>{
 if(local())return saveCSV()
 if(!preview||!type.value)return
 const payload=selection()
 const {selected}=payload
 if(payload.mappings.length&&(!approval||!approve.checked))return
 if(!preview.tracking){
  if(!confirm('History tracking is unavailable. This import may not be reversible. Continue without tracking?'))return
  payload.allowLegacy=true
 }
 if(!selected.length||!confirm('Import '+selected.length+' entries as '+type.selectedOptions[0].text+' into Supabase for review?'))return
 busy(async()=>{
  try{
   const result=await request('/confirm',{...payload,approval})
   statusLine.textContent=result.count+' imported into Supabase for review.'+(result.batch?' Import #'+result.batch+' recorded in Import history.':'')
   const destinations=new Set()
   for(const {mode} of payload.mappings){
    destinations.add(mode==='fact'?'fact':mode==='attribute'?'item_attribute':type.selectedOptions[0].text)
   }
   destinations.add('quiz_item')
   for(const name of destinations){
    const link=document.createElement('a')
    link.href='./tables.html?table='+encodeURIComponent(name)
    link.textContent='View '+name
    statusLine.append(' · ',link)
   }
   clear()
   statusLine.scrollIntoView({block:'center'})
  }catch(error){
   invalidate()
   feedback(error.message+(error.message.includes('SQL review')?' The write was not sent.':' Check the database and refresh the preview before retrying.'),true)
   throw error
  }
 })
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
function listGroups({html,origin}){
 const template=document.createElement('template')
 template.innerHTML=html
 const doc=template.content
 for(const node of doc.querySelectorAll('.navbox,.infobox,.metadata,.reflist,.references,.toc,.mw-editsection,sup,script,style,nav'))node.remove()
 function firstTitle(cell){
  for(const a of cell.querySelectorAll('a[href]')){
   if(!a.textContent.trim()||a.matches('.new,.external')||a.closest('td,th,li')!==cell)continue
   try{
    const url=new URL(a.getAttribute('href'),origin+'/wiki/')
    if(url.origin!==origin||!url.pathname.startsWith('/wiki/'))continue
    const title=decodeURIComponent(url.pathname.slice(6)).replaceAll('_',' ').trim()
    if(title&&!title.includes(':')&&!/^\d+$/.test(title))return title
   }catch{continue}
  }
 }
 const groups=[]
 function add(label,values,suggested=false,fields,header){
  const titles=[...new Set(values.filter(Boolean))]
  if(titles.length)groups.push({label,titles,suggested,fields,header})
 }
 let n=0
 for(const table of doc.querySelectorAll('table')){
  if(table.parentElement?.closest('table'))continue
  n++
  const headers=[],values=[],occupied=[],cells=[]
  for(const row of table.rows){
   const heading=!row.querySelector('td')
   let i=0
   for(const cell of row.cells){
    while(occupied[i]>row.rowIndex)i++
    for(let j=i;j<i+cell.colSpan;j++)occupied[j]=row.rowIndex+cell.rowSpan
    if(cell.colSpan===1){
     if(heading)headers[i]=cell.textContent.trim().replace(/\s+/g,' ')
     else{
      const title=firstTitle(cell)
      ;(values[i]??=[])[row.rowIndex]=title
      for(let j=0;j<cell.rowSpan;j++){
       const record=cells[row.rowIndex+j]??=[]
       record[i]=cell.textContent.trim().replace(/\s+/g,' ')
      }
     }
    }
    i+=cell.colSpan
   }
  }
  values.forEach((items,i)=>{
   const name=headers[i]||'Column '+(i+1)
   const fields=new Map()
   items.forEach((title,index)=>{
    if(!title||fields.has(title))return
    const entries=[]
    cells[index].forEach((value,j)=>{
     if(j===i||!value)return
     const label=headers[j]||'Column '+(j+1)
     entries.push([headers.indexOf(label)===j||!headers[j]?label:label+' '+(j+1),value])
    })
    fields.set(title,Object.fromEntries(entries))
   })
   add('Table '+n+' · '+name,items,/^(név|name|(?:város|település|city|town)(?: neve| name)?)$/i.test(name),fields,name)
  })
 }
 let k=0
 for(const list of doc.querySelectorAll('ul,ol')){
  if(list.closest('table'))continue
  add('List '+(++k),Array.from(list.querySelectorAll(':scope > li'),firstTitle))
 }
 return groups
}

function feedback(message,error=false){
 const el=find('#feedback')
 el.textContent=message
 el.classList.toggle('error',error)
 el.hidden=false
 el.scrollIntoView({block:'center'})
}
function invalidate(){
 find('#feedback').hidden=true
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
 return {rows,revision,selected,type:type.value,mappings:choices()}
}
function showSamples(){
 mapper.hidden=!preview.fresh.length
 const table=find('#samples')
 table.replaceChildren()
 const {rows,samples,fresh}=preview
 preview.indices=fresh.length?fresh:rows.map((_,i)=>i)
 preview.fields=[...new Set(preview.indices.flatMap(i=>Object.keys(rows[i].fields)))].sort((a,b)=>Number(a==='wikidata_id')-Number(b==='wikidata_id'))
 const records=samples.map(sample=>Object.values(sample))
 for(const values of [Object.keys(samples[0]||{}),...records]){
  const tr=table.insertRow()
  for(const value of values)tr.insertCell().textContent=value??'—'
 }
 renderMappings()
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
  'Check each destination. New columns are created only after approval.'
 mapping.append(heading,help)
 function fixed(from,to){
  const line=document.createElement('div')
  line.className='fixed'
  const title=document.createElement('strong')
  title.textContent=from
  const destination=document.createElement('span')
  destination.textContent='→ '+to
  line.append(title,destination)
  mapping.append(line)
 }
 fixed(nameField+' · Hungarian','quiz_item.name_hu')
 fixed(source==='wikipedia'?'English article title':'English name','quiz_item.name_en')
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
  const proposed=suggest(field,values,entity,source,catalog)
  if(used.has(proposed.name)){
   const year=field.match(/(?:19|20)\d{2}/)?.[0]
   if(year&&proposed.mode==='column')proposed.name=proposed.name.slice(0,35)+'_'+year
   if(used.has(proposed.name))proposed.mode='ignore'
  }
  if(proposed.mode!=='ignore')used.add(proposed.name)
  const row=document.createElement('div')
  row.className='mapping'
  row.innerHTML='<div class="route"></div><strong></strong><label>Store as<select></select></label><label>Destination name<input placeholder="Destination"></label><label>Data type<select></select></label>'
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
   if(fact)kind.value=fact==='decimal'?'numeric':fact
   if(mode.value==='lookup')kind.value='text'
   name.disabled=mode.value==='ignore'
   kind.disabled=name.disabled||existing||!!fact||mode.value==='lookup'
   const dest=name.value.trim()
   const target=destination(mode.value,dest)
   route.textContent=field+' → '+target
   hint.textContent=mode.value==='ignore'&&field==='wikidata_id'?'Included in quiz_item.stable_key':
    mode.value==='column'?(existing?'Existing column':'New column'):''
   const targets=mode.value==='fact'?catalog.predicates:mode.value==='column'?cols:{}
   options.replaceChildren(...Object.keys(targets).filter(k=>!k.endsWith('_id')).map(k=>new Option(k,k)))
  }
  mode.onchange=name.oninput=refresh
  refresh()
  row.read=()=>({field,mode:mode.value,name:name.value.trim(),type:kind.value})
  if(!preview.fresh.length)for(const control of [mode,name,kind])control.disabled=true
  mapping.append(row)
 }
}
plan.onclick=()=>busy(async()=>{
 invalidate()
 feedback('Checking selected values and preparing the SQL preview…')
 plan.textContent='Reviewing…'
 plan.disabled=true
 try{
  const payload=selection()
  const result=await request('/plan',payload)
  approval=result.token
  find('#summary').textContent=payload.selected.length+' selected · '+result.mappings.length+' mapped fields · '+result.statements.length+' SQL statements'
  find('#ddl').textContent=result.mappings.map(m=>m.field+' → '+m.mode+' · '+m.name+' ('+m.type+')').join('\n')+'\n\n'+
   (result.statements.length?result.statements.map(s=>s+';').join('\n'):'No schema changes.')
  find('#payload').textContent=JSON.stringify(result.samples,null,2)
  find('#feedback').hidden=true
  find('#approval').hidden=false
  find('#approval').scrollIntoView({block:'start'})
  statusLine.textContent='Review the plan before confirming. Nothing has been written.'
 }catch(error){
  feedback(error.message,true)
  throw error
 }finally{plan.textContent='Review changes and SQL'}
})

function renderEntries(){
 const {fresh,rows,fields}=preview
 const note=find('#tableNote')
 note.hidden=false
 const hasDetails=fields.some(field=>field!=='wikidata_id')
 note.textContent=fresh.length+' new entries · '+(hasDetails?'Scroll across for all fields. Change mappings above the table.':
  'Only names and source identifiers were found. No other source fields were extracted.')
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
 preview.entries=fresh.map(i=>{
  const row=rows[i]
  const tr=body.insertRow()
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox'
  box.checked=true
  label.append(box,row.hu||row.en||row.title)
  tr.insertCell().append(label)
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
  tr.insertCell().append(link)
  return tr
 })
 list.id='entries'
 list.replaceChildren(table)
 list.scrollTop=list.scrollLeft=0
}

function showChanges(){
 const panel=find('#changes')
 panel.hidden=false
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

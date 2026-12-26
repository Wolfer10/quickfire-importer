const $=s=>document.querySelector(s)
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
const collator=new Intl.Collator('hu',{numeric:true,sensitivity:'base'})
const provider={wikipedia:'Wikipedia',movies:'TMDB',countries:'REST Countries'}
const search=$('#search'),scope=$('#scope'),chooser=$('#chooser'),grid=$('main')
let counts=[],names=new Map(),selected,columns=[],records=[],page=0,sort,requestID=0
const info=$('#info')
const query=new URLSearchParams(location.search)
let receipt,importedIds=new Set(),databaseLabel='',loadingTable=''
const failed=new Set()
try{
 const saved=JSON.parse(sessionStorage.getItem('quickfire-receipt'))
 if(saved?.token&&saved.token===query.get('receipt'))receipt=saved
}catch{}
function loadState(state,text){
 info.textContent=text
 info.classList.toggle('loading',state==='loading')
 info.dataset.state=state
 grid.setAttribute('aria-busy',String(state==='loading'))
}
function pendingReceipt(name,failed=false){
 const area=$('#receipt')
 area.hidden=!receipt?.tables.includes(name)
 if(!area.hidden){
  area.textContent='Import complete · '+receipt.keys.length+' saved. '+(failed?
   'Could not verify the rows. Refresh before importing again.':'Checking saved rows…')
 }
}
function showReceipt(rows,fields){
 const area=$('#receipt')
 area.replaceChildren()
 const filtered=receipt?.tables.includes(selected)
 const url=new URL(location.href)
 if(!filtered){
  area.hidden=true
  if((url.searchParams.has('receipt')&&!receipt)||url.searchParams.has('saved')){
   area.hidden=false
   area.textContent='Showing all rows. Import details are unavailable in this tab. Check Import history before retrying.'
  }
  return rows
 }
 area.hidden=false
 const column=fields.indexOf(selected==='quiz_item'?'id':selected==='fact'?'subject_item_id':'item_id')
 const matched=rows.filter(row=>importedIds.has(row[column]))
 const unique=new Set(matched.map(row=>row[column]))
 const title=document.createElement('strong')
 title.textContent='Import'+(receipt.batch?' #'+receipt.batch:'')+' complete · '+receipt.keys.length+' saved'
 const check=document.createElement('p')
 check.textContent='Found '+unique.size+' of '+receipt.keys.length+' in '+selected+'.'
 if(unique.size!==receipt.keys.length){
  check.className='warning'
  check.textContent+=['fact','item_attribute'].includes(selected)?' Empty values are skipped.':' Refresh to verify missing entries.'
 }
 const buttons=document.createElement('div')
 for(const name of receipt.tables){
  if(!counts.some(([table])=>name===table))continue
  const b=document.createElement('button')
  b.textContent=name
  b.setAttribute('aria-pressed',name===selected)
  b.onclick=()=>openTable(name)
  buttons.append(b)
 }
 const show=document.createElement('button')
 show.textContent='Show all rows'
 show.onclick=()=>{
  receipt=null
  url.searchParams.delete('receipt')
  history.replaceState(null,'',url)
  search.value=''
  openTable(selected)
 }
 buttons.append(show)
 area.append(title,check,buttons)
 return matched
}
function inspect(row){
 const dialog=$('#inspect'),fields=$('#fields')
 fields.replaceChildren()
 const item=row.find(cell=>cell.label)
 $('#rowTitle').textContent=item?.label||row[columns[0].i].text||selected
 for(const c of columns){
  const cell=row[c.i]
  const line=document.createElement('div')
  const label=document.createElement('dt')
  label.textContent=[c.name,c.type,...c.sources.map(s=>s.field)].filter(Boolean).join(' · ')
  const value=document.createElement('dd')
  if(cell.raw==null||cell.text===''){
   value.className='empty'
   value.textContent=cell.raw==null?'No value (NULL)':'Empty text'
  }else if(/^https:\/\//.test(cell.text)){
   const link=document.createElement('a')
   link.href=cell.text
   link.target='_blank'
   link.rel='noopener noreferrer'
   link.textContent=cell.text
   value.append(link)
  }else value.textContent=cell.label?cell.label+' · #'+cell.text:cell.text
  line.append(label,value)
  fields.append(line)
 }
 dialog.showModal()
 dialog.scrollTop=0
}
const hidden=new Set()
const paginate=makePager(index=>{
 page=index
 render()
 if(grid.getBoundingClientRect().top<0)grid.scrollIntoView({block:'start'})
})
let cacheVersion
const readTable=window.createTableReader(async(table,cacheVersion)=>{
 const res=await fetch('/tables',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({table,cacheVersion})})
 const data=await res.json().catch(()=>{throw Error('The server did not return table data.')})
 if(!res.ok)throw Error(data.error||'Unable to load table data.')
 return data
})
function read(table){return readTable(table,cacheVersion)}
function menu(){
 const box=$('aside')
 const q=norm($('#filter').value.trim()).replaceAll(' ','_')
 const scroll=box.scrollTop
 box.replaceChildren()
 for(const [name,n] of counts){
  if((n===0&&!$('#empty').checked&&!q&&name!==selected)||!name.includes(q))continue
  const button=document.createElement('button'),total=document.createElement('b')
  if(loadingTable===name)button.classList.add('loading')
  if(failed.has(name))button.dataset.error='true'
  total.textContent=loadingTable===name?'':failed.has(name)?'Failed':n==null?'':n.toLocaleString()
  button.append(name,total)
  button.setAttribute('aria-pressed',name===selected)
  button.onclick=()=>{
   toggleList(false)
   openTable(name)
  }
  box.append(button)
 }
 if(!box.children.length)box.textContent='No matching tables'
 box.scrollTop=scroll
}
function toggleList(open){
 $('#tableList').classList.toggle('open',open)
 $('#toggle').setAttribute('aria-expanded',open)
 $('#toggle').textContent=open?'Close list':'Change table'
 if(open)$('#filter').focus()
}
$('#toggle').onclick=()=>toggleList(!$('#tableList').classList.contains('open'))
function message(text){
 $('#message').textContent=text
 $('#message').hidden=!text
}
function visible(){return columns.filter(c=>!hidden.has(c.name))}
function reset(){page=0;render()}
function drawColumns(){
 const shown=visible()
 const previous=scope.value
 scope.replaceChildren(new Option('All visible columns',''))
 for(const c of shown)scope.add(new Option(c.name,c.name))
 if(shown.some(c=>c.name===previous))scope.value=previous
 search.placeholder=scope.value?'Search '+scope.value:'Search rows'
 if(!shown.some(c=>c===sort?.column))sort=null
 $('#stats').textContent=records.length.toLocaleString()+(records.length===1?' row · ':' rows · ')+
  (hidden.size?shown.length+' of ':'')+columns.length+' columns'
 $('#showAll').disabled=!hidden.size
 for(const c of columns){
  c.box.checked=!hidden.has(c.name)
  c.box.disabled=shown.length===1&&c.box.checked
 }
 $('thead').replaceChildren()
 const header=$('thead').insertRow()
 for(const c of shown){
  const th=document.createElement('th')
  th.scope='col'
  const button=document.createElement('button')
  button.textContent=c.name
  button.setAttribute('aria-label','Sort by '+c.name)
  button.onclick=()=>{
   sort=sort?.column!==c?{column:c,dir:1}:sort.dir===1?{column:c,dir:-1}:null
   for(const cell of header.cells)cell.removeAttribute('aria-sort')
   if(sort)th.setAttribute('aria-sort',sort.dir===1?'ascending':'descending')
   reset()
  }
  th.append(button)
  if(sort?.column===c)th.setAttribute('aria-sort',sort.dir===1?'ascending':'descending')
  if(c.type){
   const type=document.createElement('small')
   type.textContent=c.type
   th.append(type)
  }
  for(const source of c.sources){
   const note=document.createElement('small')
   note.className='source'
   note.textContent=(provider[source.provider]||source.provider)+' · '+source.field
   th.append(note)
  }
  header.append(th)
 }
 grid.scrollLeft=0
 reset()
}
function configureColumns(data){
 $('#checks').replaceChildren()
 columns=data.columns.map((name,i)=>{
  const label=document.createElement('label')
  const box=document.createElement('input')
  box.type='checkbox'
  box.onchange=()=>{
   if(box.checked)hidden.delete(name)
   else hidden.add(name)
   drawColumns()
  }
  label.append(box,name)
  return {name,i,box,label,type:data.types?.[name],sources:data.sources?.[name]||[],
   linked:/(^|_)item_id$|^neighboring_country_id$/.test(name)}
 })
 // Keep the item identifier first and put mapped fields within reach on phones.
 if(selected==='quiz_item'){
  const priority=['name_hu','name_en','verification','stable_key']
  const rank=c=>priority.includes(c.name)?priority.indexOf(c.name):priority.length
  columns.sort((a,b)=>rank(a)-rank(b))
 }else if(columns[0]?.name==='item_id'){
  const rank=c=>c.i===0?0:c.sources.length?1:2
  columns.sort((a,b)=>rank(a)-rank(b))
 }
 $('#checks').replaceChildren(...columns.map(c=>c.label))
 for(const key of hidden)if(!data.columns.includes(key))hidden.delete(key)
 if(!visible().length)hidden.clear()
 if(sort)sort.column=columns.find(c=>c.name===sort.column.name)
 records=data.rows.map(row=>{
  const cells=[]
  for(const c of columns){
   const raw=row[c.i]
   const text=raw==null?'':typeof raw==='object'?JSON.stringify(raw):String(raw)
   const label=c.linked?names.get(raw):null
   cells[c.i]={raw,text,label,search:norm(label?text+' '+label:text)}
  }
  return cells
 })
 drawColumns()
}
function render(){
 const shown=visible()
 const term=norm(search.value.trim())
 const targets=scope.value?shown.filter(c=>c.name===scope.value):shown
 const found=records.filter(row=>!term||targets.some(c=>row[c.i].search.includes(term)))
 if(sort){
  const {column:{i},dir}=sort
  found.sort((a,b)=>{
   const x=a[i],y=b[i]
   if(x.raw==null||y.raw==null)return Number(x.raw==null)-Number(y.raw==null)
   if(typeof x.raw==='number'&&typeof y.raw==='number')return dir*(x.raw-y.raw)
   return dir*collator.compare(x.text,y.text)
  })
 }
 const size=paginate(page,found.length)
 const start=page*size,body=$('tbody')
 body.replaceChildren()
 for(const row of found.slice(start,start+size)){
  const tr=body.insertRow()
  tr.onclick=()=>inspect(row)
  for(const {i} of shown){
   const {raw,text,label}=row[i]
   const div=document.createElement('div')
   div.textContent=label||text
   if(raw==null){div.textContent='—';div.className='muted'}
   if(label){
    const id=document.createElement('small')
    id.textContent='#'+text
    div.append(id)
   }
   const cell=tr.insertCell()
   if(cell.cellIndex===0){
    const button=document.createElement('button')
    button.className='openRow'
    button.setAttribute('aria-label','View all fields for '+(label||text||'row'))
    button.append(div)
    cell.append(button)
   }else cell.append(div)
  }
 }
 grid.scrollTop=0
 message(found.length?'':records.length?'No matches. Try another search or column.':receipt?.tables.includes(selected)?'No matching imported rows.':'Empty table')
 $('nav small').textContent=found.length?(start+1)+'–'+Math.min(start+size,found.length)+' of '+found.length:'0 rows'
}
async function openTable(name){
 const id=++requestID
 if(selected!==name){
  search.value=''
  scope.value=''
  hidden.clear()
  sort=null
 }
 selected=name
 loadingTable=name
 menu()
 const url=new URL(location.href)
 url.searchParams.set('table',name)
 history.replaceState(null,'',url)
 $('#title').textContent=name
 $('#stats').textContent='Loading rows…'
 chooser.open=false
 $('.tools').inert=true
 pendingReceipt(name)
 $('#recover').hidden=true
 $('nav').hidden=true
 $('thead').replaceChildren()
 $('tbody').replaceChildren()
 $('#message').className='loading'
 message('Reading columns and rows from '+name+'…')
 loadState('loading','Loading '+name+'…')
 try{
  const data=await read(name)
  if(id!==requestID)return
  const total=data.rows.length
  data.rows=showReceipt(data.rows,data.columns)
  $('#message').className=''
  configureColumns(data)
  counts.find(([key])=>key===name)[1]=total
  failed.delete(name)
  try{sessionStorage.setItem('quickfire-last-table',name)}catch{}
  $('.tools').inert=false
  $('nav').hidden=records.length<=10
  const time=new Date(data.cache?.time??Date.now()).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
  loadState('loaded',databaseLabel+(data.cache?.hit?' · Cached ':' · Loaded ')+time)
 }catch(e){
  if(id!==requestID)return
  pendingReceipt(name,true)
  failed.add(name)
  $('#stats').textContent='Rows unavailable'
  $('#message').className='error'
  message(e.message)
  $('#recover').hidden=false
  loadState('error','Could not load '+name+'.')
 }finally{
  if(id===requestID){loadingTable='';menu()}
 }
}
let refreshID
async function refresh(renew=false){
 cacheVersion=window.tableVersion?.(renew)
 $('#inspect').close()
 const id=++requestID
 refreshID=id
 $('#refresh').disabled=true
 $('.layout').inert=true
 pendingReceipt(selected||query.get('table'))
 $('#recover').hidden=true
 $('nav').hidden=true
 $('thead').replaceChildren()
 $('tbody').replaceChildren()
 $('#stats').textContent=''
 message('Fetching the table list…')
 loadState('loading','Loading tables and item names…')
 try{
  const data=await read()
  if(id!==requestID)return
  counts=data.counts.map(pair=>[...pair]).sort(([a],[b])=>a.localeCompare(b))
  names=new Map(data.names.map(([id,hu,en])=>[id,[...new Set([hu,en].filter(Boolean))].join(' / ')]))
  if(receipt){
   const keys=new Set(receipt.keys)
   importedIds=new Set(data.names.filter(row=>keys.has(row[3])).map(row=>row[0]))
  }
  databaseLabel=data.live?'Supabase':'Snapshot · '+data.date
  $('#empty').parentElement.hidden=data.live
  if(!selected)$('#empty').checked=data.live
  let last
  try{last=sessionStorage.getItem('quickfire-last-table')}catch{}
  const requested=selected||query.get('table')||last
  const name=counts.some(([key])=>key===requested)?requested:'quiz_item'
  $('.layout').hidden=false
  await openTable(name)
  const current=$('aside [aria-pressed=true]')
  if(current)$('aside').scrollTop+=current.getBoundingClientRect().top-$('aside').getBoundingClientRect().top
 }catch(e){
  if(id!==refreshID)return
  $('.layout').hidden=true
  pendingReceipt(selected||query.get('table'),true)
  loadState('error','Tables unavailable. '+e.message+' Use Refresh to try again.')
 }finally{if(id===refreshID){$('#refresh').disabled=false;$('.layout').inert=false}}
}
$('#recover').onclick=()=>refresh(true)
window.addEventListener('pageshow',event=>{if(event.persisted)refresh()})
$('#refresh').onclick=()=>refresh(true)
window.addEventListener('storage',event=>{
 if(event.key==='quickfire-table-version'&&event.newValue!==cacheVersion)refresh()
})
$('#filter').oninput=$('#empty').onchange=menu
search.oninput=reset
scope.onchange=()=>{
 chooser.open=false
 search.placeholder=scope.value?'Search '+scope.value:'Search rows'
 search.focus()
 reset()
}
$('#showAll').onclick=()=>{hidden.clear();drawColumns()}
document.addEventListener('click',event=>{if(!chooser.contains(event.target))chooser.open=false})
chooser.onkeydown=event=>{if(event.key==='Escape'){chooser.open=false;chooser.querySelector('summary').focus()}}
refresh()

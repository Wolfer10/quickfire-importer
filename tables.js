const $=s=>document.querySelector(s)
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
const collator=new Intl.Collator('hu',{numeric:true,sensitivity:'base'})
const provider={wikipedia:'Wikipedia',movies:'TMDB',countries:'REST Countries'}
const search=$('#search'),scope=$('#scope'),chooser=$('#chooser'),grid=$('main')
let counts=[],names=new Map(),selected,columns=[],records=[],page=0,sort,requestID=0
const hidden=new Set()
const paginate=makePager(index=>{
 page=index
 render()
 if(grid.getBoundingClientRect().top<0)grid.scrollIntoView({block:'start'})
})
async function read(table){
 const res=await fetch('/tables',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({table})})
 const data=await res.json()
 if(!res.ok)throw Error(data.error||'Unable to load table data.')
 return data
}
function menu(){
 const box=$('aside')
 const q=norm($('#filter').value.trim()).replaceAll(' ','_')
 const scroll=box.scrollTop
 box.replaceChildren()
 for(const [name,n] of counts){
  if((n===0&&!$('#empty').checked&&!q&&name!==selected)||!name.includes(q))continue
  const button=document.createElement('button'),total=document.createElement('b')
  total.textContent=n==null?'':n.toLocaleString()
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
 if(!shown.some(c=>c===sort?.column))sort=null
 $('#stats').textContent=records.length.toLocaleString()+' rows · '+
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
 if(columns[0]?.name==='item_id'){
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
   tr.insertCell().append(div)
  }
 }
 grid.scrollTop=0
 message(found.length?'':records.length?'No matches. Try another search or column.':'Empty table')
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
 menu()
 const url=new URL(location.href)
 url.searchParams.set('table',name)
 history.replaceState(null,'',url)
 $('#title').textContent=name
 $('#stats').textContent=''
 chooser.open=false
 $('.tools').inert=true
 $('nav').hidden=true
 $('thead').replaceChildren()
 $('tbody').replaceChildren()
 message('Loading '+name+'…')
 try{
  const data=await read(name)
  if(id!==requestID)return
  configureColumns(data)
  counts.find(([key])=>key===name)[1]=records.length
  menu()
  $('.tools').inert=false
  $('nav').hidden=false
 }catch(e){
  if(id===requestID)message(e.message+' Try refreshing the tables.')
 }
}
async function refresh(){
 $('#refresh').disabled=true
 $('.layout').inert=true
 $('#info').textContent='Refreshing tables…'
 ++requestID
 try{
  const data=await read()
  counts=data.counts.sort(([a],[b])=>a.localeCompare(b))
  names=new Map(data.names.map(([id,hu,en])=>[id,[...new Set([hu,en].filter(Boolean))].join(' / ')]))
  $('#info').textContent=(data.live?'Live Supabase':'Snapshot · '+data.date)+' · '+counts.length+' tables · Read only'
  $('#empty').parentElement.hidden=data.live
  if(!selected)$('#empty').checked=data.live
  const requested=selected||new URLSearchParams(location.search).get('table')
  const name=counts.some(([key])=>key===requested)?requested:'quiz_item'
  $('.layout').hidden=false
  await openTable(name)
  const current=$('aside [aria-pressed=true]')
  if(current)$('aside').scrollTop+=current.getBoundingClientRect().top-$('aside').getBoundingClientRect().top
 }catch(e){$('#info').textContent='Refresh failed. '+e.message}
 finally{$('#refresh').disabled=false;$('.layout').inert=false}
}
window.addEventListener('pageshow',event=>{if(event.persisted)refresh()})
$('#refresh').onclick=refresh
$('#filter').oninput=$('#empty').onchange=menu
search.oninput=scope.onchange=reset
$('#showAll').onclick=()=>{hidden.clear();drawColumns()}
document.addEventListener('click',event=>{if(!chooser.contains(event.target))chooser.open=false})
chooser.onkeydown=event=>{if(event.key==='Escape'){chooser.open=false;chooser.querySelector('summary').focus()}}
refresh()

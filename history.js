const $=id=>document.getElementById(id)
const batches=$('batches'),review=$('review'),statusLine=$('status')
const date=value=>new Date(value).toLocaleString()
const provider=key=>({wikipedia:'Wikipedia',movies:'TMDB',countries:'REST Countries'})[key]||key
let older=false,before=null,pending=null,running=false
function element(tag,text,cls){
 const node=document.createElement(tag)
 if(text!=null)node.textContent=text
 if(cls)node.className=cls
 return node
}
async function request(path,data){
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Request failed.')
 return result
}
function closeReview(){
 pending=null
 review.hidden=true
 $('verify').value=''
 $('remove').disabled=true
}
async function run(message,action){
 if(running)return
 running=true
 document.querySelector('main').inert=true
 statusLine.className=''
 statusLine.textContent=message
 $('setup').hidden=true
 try{await action()}catch(error){
  closeReview()
  statusLine.className='error'
  statusLine.textContent=error.message
  $('setup').hidden=!error.message.includes('202610120003')
  statusLine.scrollIntoView({block:'center'})
 }finally{
  running=false
  document.querySelector('main').inert=false
 }
}
function itemLabel(item){
 const cell=element('div')
 cell.append(element('strong',item.name||item.key),element('small','#'+item.id+' · '+item.key))
 if(/^https:\/\//.test(item.url)){
  const link=element('a','Source ↗')
  link.href=item.url
  link.target='_blank'
  link.rel='noopener'
  cell.append(link)
 }
 return cell
}
function batchCard(batch){
 const card=element('article')
 const line=element('div',null,'line')
 const info=element('div')
 const removed=batch.events.reduce((sum,event)=>sum+event.count,0)
 const state=removed===batch.count?'Reverted':removed?'Partially reverted':batch.tracked?'Completed':'Legacy import'
 info.append(element('strong','#'+batch.id+' · '+provider(batch.provider)+' / '+batch.entity),
  element('time',date(batch.date)),element('small',batch.count+' imported · '+removed+' removed'))
 line.append(info,element('span',state,'badge'))
 if(removed<batch.count){
  const button=element('button',batch.tracked?'Preview reversal':'Review recovery','primary')
  button.onclick=()=>openReview(batch.id)
  line.append(button)
 }
 card.append(line)
 const events=element('details')
 events.append(element('summary','Audit trail'),element('p','Imported by '+batch.admin))
 for(const event of batch.events){
  const s=event.summary
  events.append(element('p',date(event.date)+' · '+event.admin+' removed '+event.count+' entries, '+s.details+' detail rows, '+s.facts+' facts and '+s.attributes+' attributes.'))
  const ids=element('details')
  ids.append(element('summary','Removed item IDs'),element('p',event.ids.join(', ')))
  events.append(ids)
 }
 card.append(events)
 return card
}
async function load(append=false){
 closeReview()
 if(!append){
  batches.replaceChildren()
  before=null
  $('more').hidden=true
 }
 $('logged').setAttribute('aria-pressed',String(!older))
 $('older').setAttribute('aria-pressed',String(older))
 const results=await request(older?'/unlogged':'/history',{before})
 for(const row of results){
  if(older){
   const card=element('article')
   card.append(itemLabel(row),element('small',row.entity+' · '+date(row.date)))
   batches.append(card)
  }else batches.append(batchCard(row))
 }
 before=results.at(-1)?.id
 $('more').hidden=results.length<50
 statusLine.textContent=older?
  'Possible older imports without an exact batch record. Read only. Source and date alone cannot establish ownership.':
  'Tracked batches use saved row IDs. Older logged imports require additional checks.'
 if(!batches.childElementCount)statusLine.textContent+=' No records found.'
}
function rowsFor(id,items,title){
 $(id+'Title').textContent=title+' ('+items.length+')'
 const table=element('table')
 const header=table.createTHead().insertRow()
 for(const label of ['Entry','Status','Details','Facts','Attributes'])header.append(element('th',label))
 const body=table.createTBody()
 for(const item of items){
  const tr=body.insertRow()
  tr.insertCell().append(itemLabel(item))
  tr.insertCell().textContent=item.reason||'Will delete'
  tr.insertCell().textContent=item.details
  tr.insertCell().textContent=item.facts.join(', ')||'—'
  tr.insertCell().textContent=item.attributes.join(', ')||'—'
 }
 $(id).replaceChildren(table)
 $(id).parentElement.hidden=!items.length
}
function openReview(batch){
 closeReview()
 run('Checking changes and dependencies…',async()=>{
  const data=await request('/review-reversal',{batch})
  const eligible=data.items.filter(item=>!item.reason)
  const blocked=data.items.filter(item=>item.reason)
  const total=fn=>eligible.reduce((count,row)=>count+fn(row),0)
  $('heading').textContent=(data.tracked?'Revert':'Recover')+' #'+batch+' · '+data.entity
  $('explain').textContent=data.tracked?'Only unchanged records from this import can be removed.':
   data.verified?'Legacy match based on transaction, creation time, source and batch size. Verify these entries manually.':
   'The original batch could not be verified in full. No deletion is available.'
  $('totals').textContent='To remove · '+eligible.length+' entries · '+total(x=>x.details)+' detail rows · '+
    total(x=>x.facts.length)+' facts · '+total(x=>x.attributes.length)+' attributes'
  $('schemaTitle').textContent='Original mappings and schema changes · '+data.statements.length+' SQL statements'
  const mappings=data.mappings.map(m=>{
   const target={
    column:data.entity+'.'+m.name,
    lookup:data.entity+'.'+m.name+'_id → qf_ref_'+m.name+'.id',
    attribute:'item_attribute.value_'+m.kind+' ('+m.name+')',
    fact:'fact.value_'+m.kind+' ('+m.name+')'
   }[m.mode]
   return m.field+' → '+target
  })
  $('schema').textContent=mappings.concat(data.statements).join('\n')||'Base fields only'
  rowsFor('blocked',blocked,'Protected or missing')
  rowsFor('eligible',eligible,'Entries to delete')
  $('confirmBox').hidden=!data.ticket||!eligible.length
  if(!$('confirmBox').hidden){
   const confirmation=(data.tracked?'REVERT ':'RECOVER ')+batch+' '+eligible.length
   pending={batch,ticket:data.ticket,confirmation}
   $('phrase').textContent=confirmation
  }
  statusLine.textContent='Review ready. No quiz data changed.'
  review.hidden=false
  review.scrollIntoView({block:'start'})
 })
}
$('verify').oninput=()=>{$('remove').disabled=!pending||$('verify').value!==pending.confirmation}
$('remove').onclick=()=>{
 if(!pending||$('verify').value!==pending.confirmation||!confirm('Permanently remove the eligible entries and the listed related data?'))return
 const payload=pending
 closeReview()
 run('Rechecking the batch and applying the reversal…',async()=>{
  const result=await request('/revert',payload)
  window.tableVersion?.(true)
  const message='Removed '+result.count+' entries from import #'+payload.batch+'.'
  try{await load()}catch{statusLine.textContent=message+' Refresh history to see the audit entry.';return}
  statusLine.textContent=message+' The reversal is recorded in the audit trail.'
  statusLine.scrollIntoView({block:'center'})
 })
}
$('cancel').onclick=()=>{closeReview();statusLine.textContent='Preview closed. Nothing was deleted.'}
$('more').onclick=()=>run('Loading…',()=>load(true))
$('reload').onclick=()=>run('Loading…',()=>load())
$('older').onclick=()=>{older=true;$('reload').click()}
$('logged').onclick=()=>{older=false;$('reload').click()}
$('reload').click()

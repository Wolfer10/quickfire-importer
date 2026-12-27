const find=id=>document.getElementById(id)
function add(parent,tag,text){
 const element=document.createElement(tag)
 element.textContent=text
 parent.append(element)
 return element
}
function showRelations(el,relations){
 for(const r of relations)add(el,'small',r.kind+' · '+r.term+(r.label?' ('+r.label+')':''))
}
function wordCard(parent,row,duplicate,checked){
 const card=add(parent,'details','')
 const head=add(card,'summary','')
 const box=add(head,'input','')
 box.type='checkbox'
 box.disabled=duplicate
 box.checked=checked
 box.value=row.id
 box.setAttribute('aria-label','Select '+row.lemma)
 head.append(row.lemma+' · '+(duplicate?'Already saved':row.pos.join(', ')))
 const attributes=[row.compound?.join(' + '),row.prefix,row.suffix,
  row.syllables?(row.syllablesEstimated?'≈ ':'')+row.syllables+' syllables':null,
  '≈ '+row.letterEstimate+' letters']
 add(card,'small',attributes.filter(Boolean).join(' · '))
 for(const warning of row.warnings)add(card,'p',warning)
 for(const source of row.sources){
  const link=add(card,'a',source.edition.toUpperCase()+' Wiktionary ↗')
  link.href=source.url
  link.target='_blank'
  link.rel='noopener'
  const list=add(card,'ol','')
  for(const s of source.senses){
   const line=add(list,'li',[s.pos,...s.labels,s.gloss].join(' · '))
   showRelations(line,s.relations)
  }
  if(!source.senses.length)add(card,'small','No supported definition found.')
  if(source.unassigned.length){
   add(card,'strong','Unassigned suggestions')
   showRelations(card,source.unassigned)
  }
 }
}
export function initDictionary(request,busy){
 const root=find('dictionary'),words=find('dictWords'),category=find('dictCategory'),edition=find('dictEdition')
 const review=find('dictReview'),next=find('dictNext'),output=find('dictResult'),status=find('status')
 const approval=find('dictApproval'),check=find('dictCheck'),save=find('dictSave')
 let query,cursor,token
 function invalidate(){
  token=null
  approval.hidden=true
  check.checked=false
  save.disabled=true
 }
 function clear(){
  invalidate()
  output.replaceChildren()
  next.hidden=review.hidden=true
  find('dictInput').hidden=!!category.value
  status.textContent=''
  query=cursor=null
 }
 words.oninput=category.onchange=edition.onchange=clear
 const ids=()=>Array.from(output.querySelectorAll('input:checked'),el=>el.value)
 output.onchange=()=>{
  invalidate()
  review.disabled=!ids().length
  status.textContent=ids().length+' selected · Review again after any change.'
 }
 async function load(input,final=false){
  invalidate()
  const report=await request('/preview',input)
  query=input
  cursor=report.next
  next.hidden=!cursor
  const {fresh,duplicates,skipped,rows,selected}=report
  output.replaceChildren()
  status.textContent=fresh.length+' new · '+duplicates.length+' saved · '+skipped.length+' skipped'
  for(const s of skipped)add(output,'small',s.title+' · '+s.reason)
  if(rows.length)add(output,'p','Open a word to check meanings and proposed links. Estimated counts stay in the review record. Synonyms never become aliases.')
  for(const row of rows)wordCard(output,row,duplicates.includes(row.id),selected.includes(row.id))
  review.hidden=!fresh.length
  review.disabled=!selected.length
  if(final&&report.reviewCode){
   token=report.reviewCode
   approval.hidden=false
   find('dictSummary').textContent=selected.length+' words · '+selected.join(', ')+'. Synonym groups remain inactive.'
   approval.scrollIntoView({block:'center'})
  }
 }
 function scan(after){
  const input={edition:edition.value,...(category.value?{category:category.value,cursor:after}:
    {words:words.value.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean)})}
  clear()
  return busy(()=>load(input),'Reading Wiktionary and checking spellings…')
 }
 find('dictPreview').onclick=()=>scan()
 next.onclick=()=>scan(cursor)
 review.onclick=()=>busy(()=>load({...query,ids:ids()},true),'Refreshing selected entries…')
 check.onchange=()=>{save.disabled=!check.checked}
 save.onclick=()=>busy(async()=>{
  if(!token||!check.checked)return
  const reviewCode=token
  invalidate()
  const result=await request('/confirm',{...query,reviewCode})
  output.replaceChildren()
  review.hidden=true
  status.textContent=result.count+' words and '+result.senses+' senses saved · Dictionary batch '+result.batch+' · Awaiting verification'
 },'Saving reviewed words…')
 return active=>{root.hidden=!active;clear()}
}

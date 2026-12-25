const $=s=>document.querySelector(s)
const labels={'':'All answers',verified:'Verified',human_review:'Needs review',rejected:'Rejected'}
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
const fmt=n=>n.toLocaleString('en-US')
let rows=[],page=0,statusFilter=''

const paginate=makePager(index=>{
 page=index
 render()
 const table=$('main')
 if(table.getBoundingClientRect().top<0)table.scrollIntoView({block:'start'})
})
function render(){
 const term=normalize($('input').value.trim())
 const found=rows.filter(([id,hu,en,status,type,aliases])=>
   (!statusFilter||statusFilter===status)&&(!$('select').value||$('select').value===type)&&
   normalize([id,hu,en,...aliases].join(' ')).includes(term))
 const size=paginate(page,found.length)
 const start=page*size
 const body=$('tbody')
 body.replaceChildren()
 for(const [id,hu,en,status,type,aliases] of found.slice(start,start+size)){
   const row=body.insertRow()
   for(const text of [id,hu,en,type.replaceAll('_',' ')])row.insertCell().textContent=text
   if(aliases.length){
     const details=document.createElement('details')
     const summary=document.createElement('summary')
     summary.textContent='Aliases ('+aliases.length+')'
     details.append(summary,aliases.join(', '))
     row.cells[1].append(details)
   }
   const badge=document.createElement('span')
   badge.className=status
   badge.textContent=labels[status]||status
   row.insertCell().append(badge)
 }
 $('small').textContent=found.length?fmt(start+1)+'–'+fmt(Math.min(start+size,found.length))+' of '+fmt(found.length):'No matches'


 for(const button of $('#stats').children)button.setAttribute('aria-pressed',button.value===statusFilter)
}
function reset(){page=0;render()}
$('input').oninput=$('select').onchange=reset


async function load(){
 $('#refresh').disabled=true
 $('#info').textContent='Loading…'
 try{
   const response=await fetch('/database',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
   const data=await response.json()
   if(!response.ok)throw Error(data.error)
   rows=data.rows
   $('#info').textContent=(data.live?'Live Supabase · Retrieved '+new Date(data.date).toLocaleString():'Local snapshot · '+data.date+' · Reload reads the saved copy')+' · Read only'
   $('#stats').replaceChildren()
   for(const [key,label] of Object.entries(labels)){
     const button=document.createElement('button')
     const total=document.createElement('strong')
     total.textContent=fmt(rows.filter(r=>!key||r[3]===key).length)
     button.value=key
     button.append(label,total)
     button.onclick=()=>{statusFilter=key;reset()}
     $('#stats').append(button)
   }
   const type=$('select'),previous=type.value
   type.length=1
   for(const k of [...new Set(rows.map(r=>r[4]))].sort())type.add(new Option(k.replaceAll('_',' '),k))
   type.value=previous
   reset()
 }catch(e){$('#info').textContent='Could not load data. '+e.message}
 finally{$('#refresh').disabled=false}
}
$('#refresh').onclick=load
load()

const $=s=>document.querySelector(s)
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
let counts,names,selected,records=[],page=0
async function read(table){
 const res=await fetch('/tables',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({table})})
 const data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}
function menu(){
 const box=$('aside')
 box.replaceChildren()
 const q=$('#filter').value.trim().toLowerCase()
 for(const [name,n] of counts){
   if((!n&&!$('#empty').checked&&!q)||!name.includes(q))continue
   const button=document.createElement('button'),total=document.createElement('b')
   total.textContent=n==null?'':n.toLocaleString()
   button.append(name,total)
   button.setAttribute('aria-pressed',name===selected)
   button.onclick=()=>openTable(name)
   box.append(button)
 }
 if(!box.children.length)box.textContent='No matching tables'
}
const paginate=makePager(index=>{
 page=index
 render()
 const table=$('main')
 if(table.getBoundingClientRect().top<0)table.scrollIntoView({block:'start'})
})
function render(){
 const term=norm($('#search').value.trim())
 const found=records.filter(row=>norm(row.join(' ')).includes(term))
 const size=paginate(page,found.length)
 const start=page*size,body=$('tbody')
 body.replaceChildren()
 for(const row of found.slice(start,start+size)){
   const tr=body.insertRow()
   for(const text of row){
     const div=document.createElement('div')
     div.textContent=text
     tr.insertCell().append(div)
   }
 }
 $('main').scrollTop=0


 $('small').textContent=found.length?(start+1)+'–'+Math.min(start+size,found.length)+' of '+found.length:records.length?'No matches':'Empty table'
}
async function openTable(name){
 selected=name
 menu()
 $('h2').textContent=name
 $('#search').value=''
 records=[]
 page=0
 render()
 $('thead').replaceChildren()
 $('small').textContent='Loading…'
 try{
   const {columns,rows}=await read(name)
   if(selected!==name)return
   const header=$('thead').insertRow()
   for(const c of columns){
     const th=document.createElement('th')
     th.textContent=c
     header.append(th)
   }
   records=rows.map(row=>row.map((v,i)=>{
     if(v==null)return '—'
     if(/(^|_)item_id$|^neighboring_country_id$/.test(columns[i])&&names.has(v))return v+' · '+names.get(v)
     return typeof v==='object'?JSON.stringify(v):String(v)
   }))
   $('main').scrollLeft=0
   render()
 }catch(e){if(selected===name)$('small').textContent=e.message}
}
read().then(data=>{
 counts=data.counts.sort((a,b)=>Number(!a[1])-Number(!b[1]))
 names=new Map(data.names.map(([id,hu,en])=>[id,hu===en?hu:hu+' / '+en]))
 $('#info').textContent=data.live?'Live Supabase · '+counts.length+' tables · Read only':'Read-only snapshot · '+data.date+' · '+counts.filter(r=>r[1]).length+' populated tables out of '+counts.length
 $('#empty').checked=data.live
 $('#filter').oninput=$('#empty').onchange=menu
 $('#search').oninput=()=>{page=0;render()}


 openTable('quiz_item')
}).catch(e=>$('#info').textContent=e.message)

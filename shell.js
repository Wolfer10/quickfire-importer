{
 const header=document.querySelector('header')
 header.innerHTML=`
 <a class="brand" href="./" aria-label="Quickfire home">
 <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#4548c8"/><path d="M17 5 7 18h8l-1 9 11-14h-9l2-8" fill="white"/></svg>
 <b>Quickfire</b></a>
 <a href="./tables.html">Tables</a><a href="./import.html">Import</a>
 <details id="moreMenu"><summary aria-label="More options">More</summary>
 <div><a href="./history.html">Import history</a><a href="./database.html">Answer bank</a>
 <a href="https://supabase.com/dashboard/project/yspgqxdtgcrtfyzgbxxq/editor" rel="noopener" target="_blank">Supabase ↗</a></div>
 </details>`
 const page=location.pathname.split('/').pop()
 const current=!page||page==='index.html'?'tables.html':page
 for(const link of header.querySelectorAll('a')){
  if(link.href.endsWith('/'+current))link.setAttribute('aria-current','page')
 }
 const menu=header.querySelector('details')
 document.addEventListener('click',event=>{if(!menu.contains(event.target))menu.open=false})
 menu.onkeydown=event=>{if(event.key==='Escape'){menu.open=false;menu.querySelector('summary').focus()}}
}

// Share only an opaque version across tabs, never the table data.
window.tableVersion=(renew=false)=>{
 try{
  const key='quickfire-table-version'
  const previous=localStorage.getItem(key)
  if(previous&&!renew)return previous
  const version=crypto.randomUUID()
  localStorage.setItem(key,version)
  return version
 }catch{return undefined}
}

// Keep large reads in memory and smaller ones across same-tab navigation.
window.createTableReader=load=>{
 const entries=new Map(),pending=new Map()
 const prefix='quickfire-rows:'
 let bytes=0
 function remember(key,raw){
  const limit=16*1024*1024
  if(raw.length>limit)return
  while(entries.size>=32||bytes+raw.length>limit){
   const oldest=entries.keys().next().value
   bytes-=entries.get(oldest).length
   entries.delete(oldest)
  }
  entries.set(key,raw)
  bytes+=raw.length
 }
 return async(table,version)=>{
  const admin=window.tableAdmin?await window.tableAdmin():'local'
  if(!version||!admin)return load(table,version)
  const scope=prefix+JSON.stringify([admin,version])+':'
  const key=scope+JSON.stringify(table??null)
  let raw=entries.get(key)
  if(raw){
   bytes-=raw.length
   entries.delete(key)
  }
  try{
   raw??=sessionStorage.getItem(key)
   if(raw){
    const data=JSON.parse(raw)
    const age=Date.now()-data.cache.time
    if(age>=0&&age<60000){
     remember(key,raw)
     data.cache.hit=true
     return data
    }
    sessionStorage.removeItem(key)
   }
  }catch{}
  if(pending.has(key))return {...await pending.get(key)}
  const task=load(table,version).then(data=>{
   if(data.cache&&!window.signingOut&&window.tableVersion()===version){
    const raw=JSON.stringify(data)
    remember(key,raw)
    try{
     // Leave space for auth, receipts and import state.
     let size=raw.length
     for(const id of Object.keys(sessionStorage)){
      if(!id.startsWith(prefix))continue
      const value=sessionStorage.getItem(id)
      if(!id.startsWith(scope)||
         Date.now()-JSON.parse(value).cache.time>=60000)sessionStorage.removeItem(id)
      else size+=value.length
     }
     if(size<=1500000)sessionStorage.setItem(key,raw)
    }catch{}
   }
   return data
  }).finally(()=>pending.delete(key))
  pending.set(key,task)
  return {...await task}
 }
}

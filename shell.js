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

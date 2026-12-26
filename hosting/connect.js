const authClient=window.supabase.createClient('https://yspgqxdtgcrtfyzgbxxq.supabase.co','sb_publishable_6FRN_Gm0KmZBM_myI7RUCA_dAKA16oC',{
 auth:{flowType:'pkce',storageKey:'quickfire-auth',storage:sessionStorage}
})
const home=new URL('./',location.href).href
function login(message){
 const box=document.createElement('dialog')
 box.style.cssText='max-width:90%;border:0;border-radius:16px;padding:24px'
 box.innerHTML='<h2>Quickfire</h2><p></p><button>Sign in with Google</button>'
 box.querySelector('p').textContent=message
 box.oncancel=e=>e.preventDefault()
 box.querySelector('button').onclick=async()=>{
   const {error}=await authClient.auth.signInWithOAuth({provider:'google',options:{redirectTo:home}})
   if(error)box.querySelector('p').textContent=error.message
 }
 document.body.append(box)
 box.showModal()
}
const ready=new Promise(resolve=>document.addEventListener('DOMContentLoaded',async()=>{
 const {data:{session}}=await authClient.auth.getSession()
 if(!session){
   sessionStorage.setItem('quickfire-return',location.pathname)
   const table=new URLSearchParams(location.search).get('table')
   if(table&&location.pathname===new URL('tables.html',home).pathname)
     sessionStorage.setItem('quickfire-table',table)
   else sessionStorage.removeItem('quickfire-table')
   login('Sign in with Google. Dashboard access requires admin approval.')
   return
 }
 const previous=sessionStorage.getItem('quickfire-return')
 sessionStorage.removeItem('quickfire-return')
 const table=sessionStorage.getItem('quickfire-table')
 sessionStorage.removeItem('quickfire-table')
 if(previous&&['database.html','tables.html','history.html','import.html'].some(p=>new URL(p,home).pathname===previous)&&previous!==location.pathname){
   const destination=new URL(previous,home)
   if(table&&previous===new URL('tables.html',home).pathname)destination.searchParams.set('table',table)
   location.replace(destination.href)
   return
 }
 const out=document.createElement('button')
 out.textContent='Sign out'
 out.onclick=async()=>{
   window.signingOut=true
   for(const key of Object.keys(sessionStorage))if(key.startsWith('quickfire-rows:'))sessionStorage.removeItem(key)
   sessionStorage.removeItem('quickfire-receipt')
   sessionStorage.removeItem('quickfire-last-table')
   await authClient.auth.signOut({scope:'local'})
   location.replace(home)
 }
 document.querySelector('#moreMenu>div').append(out)
 const {data,error}=await authClient.auth.getUser()
 if(error||data.user?.app_metadata?.quickfire_role!=='admin'){
   const message=document.createElement('p')
   message.textContent=error?'Unable to verify your account. Sign in again.':'Signed in. Ask the administrator to approve your Supabase account, then reload this page.'
   document.querySelector('header').after(message)
   document.querySelectorAll('#workflow,main,form,section,nav,#builder,.tools,.layout,#stats,#info,#status,header select').forEach(el=>el.hidden=true)
   return
 }
 resolve(data.user.id)
}))
window.tableAdmin=async()=>{
 const id=await ready
 const {data:{session}}=await authClient.auth.getSession()
 if(!session||session.user.id!==id)throw Error('Sign in again to continue.')
 return id
}
window.callImporter=async(route,options)=>{
 await ready
 const {data:{session}}=await authClient.auth.getSession()
 if(!session)throw Error('Sign in again to continue.')
 const endpoint=document.querySelector('meta[name=api-origin]').content+'/api'
 const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({route,input:JSON.parse(options.body)})})
 if(response.status===401)login('Session expired. Please sign in again.')
 return response
}

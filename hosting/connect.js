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
   login('Use an approved Google account.')
   return
 }
 const previous=sessionStorage.getItem('quickfire-return')
 sessionStorage.removeItem('quickfire-return')
 if(previous&&['database.html','tables.html'].some(p=>new URL(p,home).pathname===previous)&&previous!==location.pathname){
   location.replace(previous)
   return
 }
 const out=document.createElement('button')
 out.textContent='Sign out'
 out.onclick=async()=>{await authClient.auth.signOut({scope:'local'});location.replace(home)}
 document.querySelector('header').append(out)
 resolve()
}))
window.callImporter=async(route,options)=>{
 await ready
 const {data:{session}}=await authClient.auth.getSession()
 if(!session)throw Error('Sign in again to continue.')
 const endpoint=document.querySelector('meta[name=api-origin]').content+'/api'
 const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({route,input:JSON.parse(options.body)})})
 if(response.status===401)login('Session expired. Please sign in again.')
 return response
}

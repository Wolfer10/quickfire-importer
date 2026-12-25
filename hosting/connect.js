let access=''
function unlock(){
 const dialog=document.createElement('dialog')
 dialog.style.cssText='max-width:90%;border:0;border-radius:16px;padding:24px'
 dialog.innerHTML='<h2>Unlock Quickfire</h2><p>Enter the dashboard password for this page.</p><input type="password" aria-label="Dashboard password" autocomplete="current-password"><button>Unlock</button>'
 document.body.append(dialog)
 const input=dialog.querySelector('input')
 return new Promise(resolve=>{
   dialog.querySelector('button').onclick=()=>{if(input.value){access=input.value;dialog.close()}}
   input.onkeydown=e=>{if(e.key==='Enter')dialog.querySelector('button').click()}
   dialog.onclose=()=>{dialog.remove();resolve(access)}
   dialog.showModal()
 })
}
window.callImporter=async(route,options)=>{
 const endpoint=document.querySelector('meta[name=api-origin]').content+'/api'
 while(true){
   if(!access&&!await unlock())throw Error('Locked. Reload to try again.')
   const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},body:JSON.stringify({route,input:JSON.parse(options.body)})})
   if(response.status!==401)return response
   access=''
 }
}

function makePager(change){
 const nav=document.querySelector('nav')
 nav.setAttribute('aria-label','Pagination')
 nav.innerHTML='<small role="status"></small><label>Rows <select aria-label="Rows per page"><option>10</option><option selected>25</option><option>50</option><option>100</option></select></label><div class="pages"></div>'
 const size=nav.querySelector('select')
 const buttons=nav.querySelector('.pages')
 size.onchange=()=>change(0)
 return (page,total)=>{
   const limit=Number(size.value)
   const last=Math.max(0,Math.ceil(total/limit)-1)
   const start=Math.max(0,Math.min(page-2,last-4))
   const focused=buttons.contains(document.activeElement)?document.activeElement.textContent:null
   buttons.replaceChildren()
   function add(label,target,disabled,current=false){
     const b=document.createElement('button')
     b.textContent=label
     b.disabled=disabled
     if(current)b.setAttribute('aria-current','page')
     b.onclick=()=>change(target)
     buttons.append(b)
   }
   add('First',0,!page)
   add('Previous',page-1,!page)
   for(let i=start;i<=Math.min(last,start+4);i++)add(String(i+1),i,!total,i===page)
   add('Next',page+1,page===last)
   add('Last',last,page===last)
   if(focused){
     const next=[...buttons.children].find(b=>!b.disabled&&b.textContent===focused)
     ;(next||buttons.querySelector('[aria-current]')).focus({preventScroll:true})
   }
   return limit
 }
}

import {sources} from './sources.mjs'
import {build,properties,entities,presets} from './query.mjs'

export function initBuilder(post){
 const $=s=>document.querySelector(s)
 const panel=$('#builder')
 panel.innerHTML=`
 <div class="bar"><label>Template<select id="template"></select></label>
 <button id="load">Load</button><button id="store">Save as…</button><button id="remove">Delete saved</button></div>
 <div id="actors" hidden>
 <p><span id="scope"></span> <a id="origin" target="_blank" rel="noopener"></a></p>
 <div class="bar"><button id="browse">Load all actors</button><input id="filterActors" type="search" placeholder="Filter by name or Q ID" aria-label="Filter articles" disabled></div>
 </div><div id="visual"><datalist id="properties"></datalist><datalist id="entities"></datalist>
 <div id="rules"></div>
 <button id="add">+ Condition</button>
 <div class="bar">
 <label>Labels<select id="lang"><option value="any">English + Hungarian</option><option value="both">Require both</option><option value="en">English only</option><option value="hu">Hungarian only</option><option value="missing">Missing Hungarian</option></select></label>
 <label>Extra column<input list="properties" id="extra" placeholder="Optional property"></label>
 <label>Row limit<select id="limit"><option>10</option><option selected>50</option><option>100</option><option>250</option><option>500</option></select></label></div>
 <small>Use the suggestions or enter any Wikidata property (P) and item (Q) IDs. Matches use direct statements. Historical entities may appear.</small>
 <details><summary>SPARQL query</summary>
 <p><input type="checkbox" id="manual"> <label for="manual" style="display:inline">Edit SELECT manually (replaces visual settings until unchecked)</label></p>
 <textarea rows="9" aria-label="SPARQL" readonly></textarea></details>
 <div class="bar"><button id="run">Run query</button><button id="copy">Copy SPARQL</button><a href="https://www.wikidata.org/wiki/Wikidata:List_of_properties" target="_blank" rel="noopener">Property directory ↗</a></div>
 <small id="notice" role="status"></small></div>`
 const rules=$('#rules'),editor=$('#builder textarea'),manual=$('#manual'),menu=$('#template'),notice=$('#notice')
 const label=(dict,k)=>dict[k]?k+' · '+dict[k]:k
 for(const [name,dict] of Object.entries({properties,entities}))
   for(const k in dict)$('#'+name).append(new Option(dict[k],label(dict,k)))
 function add([p,op,v]=['','=','']){
   const rule=document.createElement('div')
   rule.className='rule'
   rule.innerHTML='<input aria-label="Property" list="properties" placeholder="Property or P ID"><select aria-label="Operator"></select><input aria-label="Value"><button aria-label="Remove condition">×</button>'
   const [property,operator,value,remove]=rule.children
   property.value=label(properties,p)
   value.value=label(entities,v)
   for(const [key,text] of Object.entries({'=':'is','≠':'is not',exists:'has value',missing:'missing',text:'exact text','>':'number >','<':'number <','year=':'year is','year>':'year after','year<':'year before'}))
     operator.add(new Option(text,key))
   operator.value=op
   function adjust(){
     const entity=['=','≠'].includes(operator.value)
     value.disabled=['exists','missing'].includes(operator.value)
     value.placeholder=value.disabled?'—':entity?'Item or Q ID':'Value'
     value.setAttribute('list',entity?'entities':'')
   }
   adjust()
   operator.onchange=()=>{value.value='';adjust();refresh()}
   remove.onclick=()=>{rule.remove();refresh()}
   rules.append(rule)
 }
 function state(){
   return {filters:Array.from(rules.children,r=>Array.from(r.children).slice(0,3).map(c=>c.value)),
     language:$('#lang').value,limit:$('#limit').value,extra:$('#extra').value,custom:manual.checked?editor.value:null}
 }
 function refresh(){
   const s=state()
   for(const el of panel.querySelectorAll('#rules,#add,#lang,#limit,#extra'))el.inert=manual.checked
   editor.readOnly=!manual.checked
   notice.textContent=''
   try{
     if(!manual.checked)editor.value=build(s.filters,s.language,s.limit,s.extra)
   }catch(e){editor.value='';notice.textContent=e.message}
   $('#copy').disabled=$('#run').disabled=!editor.value.trim()
 }
 let saved={}
 const key='quickfire.wikidata.templates'
 try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
 function options(){
   menu.replaceChildren()
   for(const k of Object.keys(presets)){
     if(k.startsWith('Hungarian actors'))for(const [id,[name]] of Object.entries(sources))menu.add(new Option(name+' · Wikipedia',id))
     menu.add(new Option(k,k))
   }
   for(const k of Object.keys(saved))menu.add(new Option('Saved · '+k,'saved:'+k))
 }
 const filter=$('#filterActors')
 let articles=[]
 function displayActors(){
   const normalize=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
   const term=normalize(filter.value.trim())
   const matches=articles.filter(([title,id])=>normalize(title+' '+id).includes(term))
   const table=document.createElement('table')
   table.innerHTML='<thead><tr><th>Hungarian Wikipedia</th><th>Wikidata</th></tr></thead>'
   const body=table.createTBody()
   for(const [title,id,page] of matches){
     const row=body.insertRow()
     for(const [text,href] of [[title,'https://hu.wikipedia.org/?curid='+page],[id,'https://www.wikidata.org/wiki/'+id]]){
       const cell=row.insertCell()
       if(!text){cell.textContent='—';continue}
       const link=document.createElement('a')
       Object.assign(link,{textContent:text,href,target:'_blank',rel:'noopener'})
       cell.append(link)
     }
   }
   $('main').replaceChildren(table)
   $('main').scrollTop=0
   $('#status').textContent=matches.length+' of '+articles.length+' articles · '+articles.filter(r=>!r[1]).length+' without a Wikidata link'
 }
 filter.oninput=displayActors
 $('#browse').onclick=()=>post('/search',{category:menu.value},rows=>{
   articles=rows
   filter.disabled=false
   displayActors()
 })
 function load(){
   const category=Object.hasOwn(sources,menu.value)
   $('#visual').hidden=category
   $('#actors').hidden=!category
   $('#store').hidden=$('#remove').hidden=category
   $('main').replaceChildren()
   $('#status').textContent='Preview only · No API key required'
   if(category){
     const [name,title]=sources[menu.value]
     if(filter.dataset.source!==menu.value){articles=[];filter.disabled=true;filter.dataset.source=menu.value}
     $('#origin').href='https://hu.wikipedia.org/wiki/'+encodeURIComponent(title.replaceAll(' ','_'))
     $('#origin').textContent=title
     $('#scope').textContent=title.startsWith('Kategória:')?'Direct articles only, excluding subcategories.':'Unique linked entries from the Hungarian list.'
     $('#browse').textContent='Load '+name.toLowerCase()
     filter.value=''
     if(articles.length)displayActors()
     return
   }
   const s=menu.value.startsWith('saved:')?saved[menu.value.slice(6)]:{filters:presets[menu.value]}
   rules.replaceChildren()
   s.filters.forEach(add)
   $('#lang').value=s.language||'any'
   $('#limit').value=s.limit||'50'
   $('#extra').value=s.extra||''
   manual.checked=s.custom!=null
   editor.value=s.custom||''
   $('details').open=manual.checked
   $('#remove').disabled=!menu.value.startsWith('saved:')
   refresh()
 }
 options();load()
 menu.onchange=$('#load').onclick=load
 $('#store').onclick=()=>{
   const name=prompt('Save template as')?.trim()
   if(!name||name==='__proto__'||(Object.hasOwn(saved,name)&&!confirm('Replace this template?')))return
   saved[name]=state()
   localStorage.setItem(key,JSON.stringify(saved))
   options();menu.value='saved:'+name;$('#remove').disabled=false
   notice.textContent='Saved in this browser.'
 }
 $('#remove').onclick=()=>{
   if(!confirm('Delete this saved template?'))return
   delete saved[menu.value.slice(6)]
   localStorage.setItem(key,JSON.stringify(saved))
   options();load()
 }
 panel.oninput=e=>{if(e.target!==menu&&e.target!==filter)refresh()}
 $('#add').onclick=()=>{add();refresh()}
 $('#copy').onclick=async()=>{
   try{await navigator.clipboard.writeText(editor.value);notice.textContent='Query copied.'}
   catch{$('details').open=true;editor.select();notice.textContent='Press Ctrl+C to copy.'}
 }
 $('#run').onclick=()=>{
   $('main').replaceChildren()
   post('/search',{q:editor.value},({columns,rows,truncated})=>{
     const table=document.createElement('table')
     const head=table.createTHead().insertRow()
     for(const name of columns){
       const th=document.createElement('th')
       th.textContent=properties[name]||({item:'Item',en:'English',hu:'Hungarian'})[name]||name
       head.append(th)
     }
     const body=table.createTBody()
     for(const row of rows){
       const tr=body.insertRow()
       for(const value of row){
         const cell=tr.insertCell()
         const match=value.match(/^https?:\/\/www\.wikidata\.org\/entity\/([QP]\d+)$/)
         if(match){
           const a=document.createElement('a')
           a.href='https://www.wikidata.org/wiki/'+match[1]
           a.target='_blank';a.rel='noopener';a.textContent=match[1];cell.append(a)
         }else cell.textContent=value||'—'
       }
     }
     $('#status').textContent=rows.length?'Last query · '+rows.length+' rows shown'+(truncated?' (preview capped)':'')+' · A dash means no value.':'No matches. Try fewer conditions.'
     $('main').replaceChildren(table)
   })
 }
}

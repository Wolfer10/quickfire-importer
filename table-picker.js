import {scanTables,tableRows} from './table-rows.mjs'

const option=(text,value)=>new Option(text,value)
function tableOptions(scan){
 return scan.tables.map(({number,caption,rows,columns})=>{
  const label=caption||columns.slice(0,3).join(' / ')
  return option('Table '+number+' · '+rows.length+' rows · '+label.slice(0,90),number)
 })
}

export function tablePicker(root,request,busy){
 const find=selector=>root.querySelector(selector)
 const primary=find('#primaryTable'),name=find('#primaryName'),language=find('#nameLanguage')
 const key=find('#rowKey'),mode=find('#tableTranslation'),other=find('#otherName')
 const url=find('#translationUrl'),secondary=find('#secondaryTable'),translation=find('#translatedName')
 const on=find('#primaryMatch'),target=find('#secondaryMatch'),format=find('#matchFormat')
 const preview=document.querySelector('#previewList')
 let first,second
 const load=async q=>scanTables(await request('/search',{q,scan:true,tableRows:true}))
 function update(){
  const join=mode.value==='join'
  find('#localTranslation').hidden=mode.value!=='same'
  find('#joinSettings').hidden=!join
  find('#joinColumns').hidden=!second
  preview.disabled=join&&!second||mode.value==='same'&&(!other.value||other.value===name.value)
  preview.textContent='Preview table rows'
  find('#otherLanguage').textContent=language.value==='en'?'Hungarian name':'English name'
 }
 function fill(table,controls,sample){
  const populated=table.columns.filter((_,i)=>table.rows.some(row=>row[i]))
  for(const control of controls){
   control.replaceChildren(...populated.map(col=>option(col,col)))
  }
  const grid=document.createElement('table')
  for(const values of [table.columns,...table.rows.slice(0,3)]){
   const tr=grid.insertRow()
   for(const [i,col] of table.columns.entries()){
    if(!populated.includes(col))continue
    const cell=document.createElement(values===table.columns?'th':'td')
    cell.textContent=values[i]||'—'
    tr.append(cell)
   }
  }
  sample.replaceChildren(grid)
 }
 function showPrimary(){
  const table=first.tables[primary.value-1]
  fill(table,[name,key,other,on],find('#primarySample'))
  const best=table.columns.find(c=>/^(name|név|html name|angol név)$/i.test(c))
  if(best&&Array.from(name.options).some(o=>o.value===best))name.value=best
  key.prepend(option('Use the name column',''))
  key.value=''
  other.prepend(option('Choose a column',''))
  other.value=''
  update()
 }
 function showSecondary(){
  fill(second.tables[secondary.value-1],[translation,target],find('#secondarySample'))
  update()
 }
 primary.onchange=showPrimary
 secondary.onchange=showSecondary
 root.onchange=update
 url.oninput=()=>{second=null;update()}
 find('#scanTranslation').onclick=()=>busy(async()=>{
  if(!url.value.trim())throw Error('Enter a second Wikipedia URL.')
  second=await load(url.value.trim())
  secondary.replaceChildren(...tableOptions(second))
  showSecondary()
  document.querySelector('#status').textContent='Choose the translation and the matching columns.'
 },'Reading the translation table…')
 return {
  reset(){
   root.hidden=true
   first=second=null
   url.value=''
   mode.value='none'
   for(const el of root.querySelectorAll('.scroll'))el.replaceChildren()
  },
  async scan(q){
   first=await load(q)
   primary.replaceChildren(...tableOptions(first))
   primary.value=first.tables.reduce((a,b)=>a.rows.length>=b.rows.length?a:b).number
   language.value=new URL(first.url).hostname.startsWith('hu.')?'hu':'en'
   root.hidden=false
   preview.hidden=false
   showPrimary()
  },
  async read(){
   const selected={table:Number(primary.value),name:name.value,key:key.value||name.value,language:language.value}
   if(mode.value==='same')selected.otherName=other.value
   if(mode.value==='join')selected.join={table:Number(secondary.value),name:translation.value,
    key:target.value,on:on.value,format:format.value}
   return {...await tableRows(first,selected,second),nameField:name.value}
  }
 }
}

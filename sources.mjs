export const sources={
 'hu-actors':['Hungarian actors','Kategória:Magyar színészek'],
 'hu-cities':['Hungarian cities','Magyarország városai'],
 'hu-inventors':['Hungarian inventors','Kategória:Magyar feltalálók'],
 'hu-inventions':['Hungarian inventions','Kategória:Magyar találmányok'],
 'hu-leaders':['Hungarian heads of government','Magyarország kormányfőinek listája'],
 'hu-parks':['Hungarian national parks','Nemzeti park']
}

export function listGroups({html,origin},document=globalThis.document){
 const template=document.createElement('template')
 template.innerHTML=html
 const doc=template.content
 for(const node of doc.querySelectorAll('.navbox,.infobox,.metadata,.reflist,.references,.toc,.mw-editsection,sup,script,style,nav'))node.remove()
 function firstTitle(cell){
  for(const a of cell.querySelectorAll('a[href]')){
   if(!a.textContent.trim()||a.matches('.new,.external')||a.closest('td,th,li')!==cell)continue
   try{
    const url=new URL(a.getAttribute('href'),origin+'/wiki/')
    if(url.origin!==origin||!url.pathname.startsWith('/wiki/'))continue
    const title=decodeURIComponent(url.pathname.slice(6)).replaceAll('_',' ').trim()
    if(title&&!title.includes(':')&&!/^\d+$/.test(title))return title
   }catch{continue}
  }
 }
 const groups=[]
 function add(label,values,suggested=false,fields,header){
  const titles=[...new Set(values.filter(Boolean))]
  if(titles.length)groups.push({label,titles,suggested,fields,header})
 }
 let n=0
 for(const table of doc.querySelectorAll('table')){
  if(table.parentElement?.closest('table'))continue
  n++
  const headers=[],values=[],occupied=[],cells=[]
  for(const row of table.rows){
   const heading=!row.querySelector('td')
   let i=0
   for(const cell of row.cells){
    while(occupied[i]>row.rowIndex)i++
    for(let j=i;j<i+cell.colSpan;j++)occupied[j]=row.rowIndex+cell.rowSpan
    if(cell.colSpan===1){
     if(heading)headers[i]=cell.textContent.trim().replace(/\s+/g,' ')
     else{
      const title=firstTitle(cell)
      ;(values[i]??=[])[row.rowIndex]=title
      for(let j=0;j<cell.rowSpan;j++){
       const record=cells[row.rowIndex+j]??=[]
       record[i]=cell.textContent.trim().replace(/\s+/g,' ')
      }
     }
    }
    i+=cell.colSpan
   }
  }
  values.forEach((items,i)=>{
   const name=headers[i]||'Column '+(i+1)
   const fields=new Map()
   items.forEach((title,index)=>{
    if(!title||fields.has(title))return
    const entries=[]
    cells[index].forEach((value,j)=>{
     if(j===i||!value)return
     const label=headers[j]||'Column '+(j+1)
     entries.push([headers.indexOf(label)===j||!headers[j]?label:label+' '+(j+1),value])
    })
    fields.set(title,Object.fromEntries(entries))
   })
   add('Table '+n+' · '+name,items,/^(név|name|(?:város|település|city|town)(?: neve| name)?)$/i.test(name),fields,name)
  })
 }
 let k=0
 for(const list of doc.querySelectorAll('ul,ol')){
  if(list.closest('table'))continue
  add('List '+(++k),Array.from(list.querySelectorAll(':scope > li'),firstTitle))
 }
 return groups
}

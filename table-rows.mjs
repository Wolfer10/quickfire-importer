// Shared by the browser and the CLI. Keep Wikipedia's markup in an inert template.
const clean=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim()
const text=node=>clean(node?.textContent||'')
const normalized=s=>clean(s).toLowerCase()

export function scanTables({html,url,pageid},document=globalThis.document){
 if(!url||!pageid)throw Error('Missing page identity. Update the Quickfire backend and scan again.')
 const template=document.createElement('template')
 template.innerHTML=html
 const doc=template.content
 for(const el of doc.querySelectorAll('.navbox,.infobox,.metadata,.reflist,.references,.toc,.mw-editsection,.sortkey,.mw-cite-backlink,.noprint,nav,script,style,sup.reference,[hidden],tfoot'))el.remove()
 for(const br of doc.querySelectorAll('br'))br.replaceWith(' ')
 const tables=[]
 // Visit inner tables first so a layout wrapper cannot absorb its child tables.
 const nodes=Array.from(doc.querySelectorAll('table'))
 for(const table of nodes.slice().reverse())table.remove()
 for(const table of nodes){
  let caption=text(table.caption)
  const headers=[],rows=[],spans=[]
  let width=0
  for(const [rowIndex,tr] of Array.from(table.rows).entries()){
   const cells=Array.from(tr.cells)
   const heading=cells.every(c=>c.tagName==='TH')
   if(cells.length===1&&cells[0].colSpan>1){
    if(!rows.length&&!caption)caption=text(cells[0])
    continue
   }
   const values=[]
   let i=0
   function carry(){
    while(spans[i]?.end>rowIndex){
     const span=spans[i]
     if(!span.heading)values[i]=span.value
     i++
    }
   }
   for(const cell of cells){
    carry()
    if(i+cell.colSpan>256)throw Error('Table exceeds 256 columns.')
    const value=text(cell)
    for(let n=0;n<cell.colSpan;n++,i++){
     if(cell.rowSpan!==1)spans[i]={value,heading,end:cell.rowSpan?rowIndex+cell.rowSpan:Infinity}
     if(heading){
      if(!rows.length&&value){
      const parts=headers[i]??=[]
      if(parts.at(-1)!==value)parts.push(value)
     }
     }else values[i]=n===0?value:''
    }
   }
   carry()
   if(!heading&&values.some(Boolean)){
    rows.push(values)
    width=Math.max(width,values.length)
   }
  }
  if(!rows.length)continue
  const used=new Set()
  const columns=Array.from({length:width},(_,i)=>{
   const label=headers[i]?.join(' / ')||'Column '+(i+1)
   let name=label,n=2
   while(used.has(name))name=label+' ('+(n++)+')'
   used.add(name)
   return name
  })
  tables.push({number:tables.length+1,caption,columns,rows})
 }
 if(!tables.length)throw Error('No data tables found on this page.')
 return {url,pageid,tables}
}

export function tableSummary(scan){
 return scan.tables.map(({number,caption,columns,rows})=>({number,caption,columns,
  count:rows.length,sample:rows.slice(0,3)}))
}

function choose(scan,number){
 const table=scan.tables.find(t=>t.number===number)
 if(!table)throw Error('Choose a table from the scan.')
 return table
}
function column(table,name){
 const index=table.columns.indexOf(name)
 if(index<0)throw Error('Unknown column in table '+table.number+' · '+String(name||'Choose a column'))
 return index
}

function joinKey(value,format){
 const s=normalized(value||'')
 if(format==='hex'){
  const hex=s.replace(/^#/,'').replace(/\s/g,'')
  return /^[a-f0-9]{6}$/.test(hex)?hex:''
 }
 return s
}

// Only unique matches are safe to translate. In particular, different color
// names can share a hex code on either side of the join.
function lookup(table,index,format){
 const result=new Map()
 for(const row of table.rows){
  const key=joinKey(row[index],format)
  if(key)result.set(key,result.has(key)?null:row)
 }
 return result
}

export function tableIdentity(url,pageid,key){
 if(!Number.isSafeInteger(pageid)||pageid<1||typeof key!=='string'||!key.trim()||key.length>512)
  throw Error('A table identifier must have 1–512 characters and a valid page ID.')
 const origin=new URL(url).origin
 return JSON.stringify([origin,pageid,normalized(key)])
}

async function makeId(url,pageid,key){
 const bytes=new TextEncoder().encode(tableIdentity(url,pageid,key))
 const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes)
 return 'row:'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}

export async function tableRows(scan,config,translation){
 const {url,pageid}=scan
 const table=choose(scan,config.table)
 const lang=config.language|| (new URL(url).hostname.startsWith('hu.')?'hu':'en')
 if(!['en','hu'].includes(lang))throw Error('Choose en or hu for the name language.')
 const name=column(table,config.name)
 const id=column(table,config.key??config.name)
 const second=lang==='hu'?'en':'hu'
 const opposite=config.otherName?column(table,config.otherName):-1
 const join=config.join
 let primary,translations,match,translatedName
 if(opposite===name)throw Error('Choose a different column for the translation.')
 if(join){
  if(join.format!==undefined&&!['text','hex'].includes(join.format))throw Error('Choose text or hex for the match format.')
  if(opposite!==-1)throw Error('Use either a second name column or a translation table.')
  if(!translation)throw Error('Scan the translation table first.')
  const target=choose(translation,join.table)
  match=column(table,join.on)
  translatedName=column(target,join.name)
  primary=lookup(table,match,join.format)
  translations=lookup(target,column(target,join.key),join.format)
 }
 const rows=[],stats={total:table.rows.length,blankNames:0,translated:0,unmatched:0,ambiguous:0}
 for(const values of table.rows){
  const title=values[name]
  if(!title){stats.blankNames++;continue}
  if(rows.length>=10000)throw Error('Select a smaller table (up to 10,000 names).')
  const key=values[id]
  if(!key)throw Error('Missing identifier for '+title+'. Choose a populated column.')
  let alternate=values[opposite]||'',ambiguous=false
  if(join){
   const k=joinKey(values[match],join.format)
   const found=translations.get(k)
   if(found===null||primary.get(k)===null)ambiguous=true
   else if(found)alternate=found[translatedName]||''
  }
  if(ambiguous)stats.ambiguous++
  else if(alternate)stats.translated++
  else if(join||opposite!==-1)stats.unmatched++
  const fields=Object.fromEntries(table.columns.flatMap((label,i)=>
   i===name||i===opposite||!values[i]?[]:[[label,values[i]]]))
  const row={title,[lang]:title,[second]:alternate,url,pageid,key,fields}
  if(join&&alternate)row.translationUrl=translation.url
  if(ambiguous)row.ambiguous=true
  rows.push(row)
 }
 if(!rows.length)throw Error('No names in this column. Choose another column.')
 await Promise.all(rows.map(async row=>{row.id=await makeId(url,pageid,row.key)}))
 return {rows,stats}
}

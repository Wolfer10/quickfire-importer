export function sourceKey(source,id){
 return {wikipedia:'WP-',movies:'TMDB-',countries:'RC-',tarsasjatekok:'TJ-'}[source]+id
}

export const fieldTypes=['text','integer','bigint','numeric','date','boolean','double precision','smallint','real','character varying','text[]']
const names={iranyitoszam:'postal_code',iranyitoszamok:'postal_code',varmegye:'county',megye:'county',nepesseg:'population',lakossag:'population',terulet:'area_km2',szelesseg:'latitude',hosszusag:'longitude',iso3:'iso_alpha3',numeric:'iso_numeric',year:'release_year'}
export function suggest(field,samples,entity,source,catalog){
 const slug=field.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')
 const stem=slug.split('_')[0]
 const base=Object.hasOwn(names,stem)?names[stem]:slug
 const safe=/^[a-z]/.test(base)?base:'field_'+base
 const name=safe.slice(0,40).replace(/_id$/, '_ref').slice(0,40)
 const cols=catalog.tables[entity]||{}
 const saved=catalog.saved[entity+':'+source+':'+field]
 // Previous lookup/attribute/fact suggestions require explicit opt-in.
 if(saved?.mode==='column'&&cols.item_id&&!(entity==='city'&&['postal_code','county'].includes(name)))return {...saved}
 // The base Wikipedia stable key already contains the QID.
 if(source==='wikipedia'&&field==='wikidata_id')return {mode:'ignore',name:'wikidata_qid',type:'text'}
 if(!slug||field.length>256)return {mode:'ignore',name:'extra_field',type:'text'}
 const values=samples.map(v=>String(v).trim()).filter(Boolean)
 let type='text'
 if(values.length&&!['iso_numeric','postal_code','county'].includes(name)){
  if(values.every(v=>/^(true|false)$/i.test(v)))type='boolean'
  else if(values.every(v=>/^\d{4}-\d\d-\d\d$/.test(v)))type='date'
  else if(values.every(v=>/^-?\d+$/.test(v.replace(/\s/g,''))))type='bigint'
  else if(values.every(v=>/^-?\d+[.,]\d+$/.test(v.replace(/\s/g,''))))type='numeric'
 }
 if(Object.hasOwn(cols,name))return fieldTypes.includes(cols[name])?
  {mode:'column',name,type:cols[name]}:{mode:'ignore',name,type:'text'}
 return {mode:cols.item_id?'column':'ignore',name,type}
}

export function convert(value,type){
 if(value==null||String(value).trim()==='')return null
 if(type==='text[]'){
  const items=Array.isArray(value)?value:String(value).split(',')
  if(!items.length||items.some(x=>typeof x!=='string'||!x.trim()))throw Error('Use nonempty text entries.')
  return [...new Set(items.map(x=>x.trim()))]
 }
 const s=String(value).trim()
 if(type==='text'||type==='character varying')return s
 if(type==='boolean'&&/^(true|false)$/i.test(s))return s.toLowerCase()
 if(type==='date'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s))return s
 const n=s.replace(/^(\-?\d{1,3})(?:[ \u00a0\u202f]\d{3})+(?=[.,]|$)/,part=>part.replace(/\s/g,'')).replace(',','.')
 if(['numeric','real','double precision'].includes(type)&&/^-?\d+(\.\d+)?$/.test(n)&&Number.isFinite(Number(n)))return n
 if(['smallint','integer','bigint'].includes(type)&&/^-?\d+$/.test(n)){
  const limit=2n**BigInt({smallint:15,integer:31,bigint:63}[type])
  if(BigInt(n)>=-limit&&BigInt(n)<limit)return n
 }
 throw Error('Expected '+type+', received '+s.slice(0,60))
}

// Preserve mapping order, including lookup creation before its foreign key.
export function describePlan(entity,catalog,mappings){
 const columns=catalog.tables[entity]||{}
 const additions=[],destinations=new Map()
 for(const {field,mode,name,type} of mappings){
  if(mode==='attribute'||mode==='fact'){
   destinations.set(field,(mode==='fact'?'Fact':'Attribute')+' · '+name)
   continue
  }
  const lookup=mode==='lookup'
  const column=lookup?name+'_id':name
  const target=entity+'.'+column
  const ref='qf_ref_'+name
  if(lookup&&!Object.hasOwn(catalog.tables,ref))additions.push('Create table '+ref+' (id, label)')
  const exists=Object.hasOwn(columns,column)
  if(!exists)additions.push('Add '+target+' · '+(lookup?'bigint → '+ref+'.id':type))
  destinations.set(field,(exists?'Existing':'New')+' · '+target)
 }
 return {additions,destinations}
}

export function suggestUnique(field,values,entity,source,catalog,used,existingOnly=false){
  const proposed=suggest(field,values,entity,source,catalog)
  if(used.has(proposed.name)){
   const year=field.match(/(?:19|20)\d{2}/)?.[0]
   if(year&&proposed.mode==='column')proposed.name=proposed.name.slice(0,35)+'_'+year
   if(used.has(proposed.name))proposed.mode='ignore'
  }
  if(existingOnly&&!Object.hasOwn(catalog.tables[entity]||{},proposed.name))proposed.mode='ignore'
  if(proposed.mode!=='ignore')used.add(proposed.name)
  return proposed
}

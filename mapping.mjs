export const fieldTypes=['text','integer','bigint','numeric','date','boolean','double precision','smallint','real','character varying']
const names={varmegye:'county',megye:'county',nepesseg:'population',lakossag:'population',terulet:'area_km2',szelesseg:'latitude',hosszusag:'longitude',iso3:'iso_alpha3',numeric:'iso_numeric',year:'release_year'}
export function suggest(field,samples,entity,source,catalog){
 const slug=field.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')
 const name=(Object.hasOwn(names,slug.split('_')[0])?names[slug.split('_')[0]]:slug).slice(0,40)
 const cols=catalog.tables[entity]||{}
 const saved=catalog.saved[entity+':'+source+':'+field]
 if(saved)return saved
 const kind=catalog.predicates[name]
 const values=samples.map(v=>String(v).trim()).filter(Boolean)
 let type='text'
 if(values.length&&name!=='iso_numeric'){
  if(values.every(v=>/^(true|false)$/i.test(v)))type='boolean'
  else if(values.every(v=>/^\d{4}-\d\d-\d\d$/.test(v)))type='date'
  else if(values.every(v=>/^-?\d+$/.test(v.replace(/\s/g,''))))type='bigint'
  else if(values.every(v=>/^-?\d+[.,]\d+$/.test(v.replace(/\s/g,''))))type='numeric'
 }
 if(Object.hasOwn(cols,name))return {mode:'column',name,type:cols[name]}
 if(['integer','decimal','text','boolean','date'].includes(kind))return {mode:'fact',name,type:kind==='decimal'?'numeric':kind}
 if(cols.item_id&&['county','region','province','district','state'].includes(name))return {mode:'lookup',name,type:'text'}
 return {mode:cols.item_id&&type!=='text'?'column':'attribute',name,type}
}

export function convert(value,type){
 if(value==null||String(value).trim()==='')return null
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

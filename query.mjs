export const properties = {
 P31:'Instance of',P17:'Country',P27:'Citizenship',P106:'Occupation',P30:'Continent',
 P19:'Birthplace',P57:'Director',P161:'Cast',P136:'Genre',P50:'Author',P166:'Award',
 P569:'Birth date',P577:'Publication date',P1082:'Population',P18:'Image',P345:'IMDb ID',
 P4947:'TMDB movie ID',P297:'ISO country code',P36:'Capital',P47:'Shares border'
}
export const entities = {
 Q6256:'Country',Q5:'Human',Q11424:'Film',Q515:'City',Q571:'Book',Q11344:'Chemical element',
 Q28:'Hungary',Q46:'Europe',Q33999:'Actor',Q36180:'Writer',Q2526255:'Film director',Q38:'Italy'
}
export const presets={
 'European countries':[['P31','=','Q6256'],['P30','=','Q46']],
 'Hungarian actors · direct statements':[['P27','=','Q28'],['P106','=','Q33999']],
 'Hungarian cities':[['P17','=','Q28'],['P31','=','Q515']],
 'Films with TMDB IDs':[['P31','=','Q11424'],['P4947','exists','']],
 'Chemical elements':[['P31','=','Q11344']]
}
function id(value,type){
 const code=value.trim().split(/\s/)[0].toUpperCase()
 if(!new RegExp('^'+type+'[1-9][0-9]*$').test(code))throw Error('Choose a suggestion or enter a '+type+' ID.')
 return code
}
export function build(filters,language,limit,extra=''){
 const lines=[]
 filters.forEach(([property,op,value],i)=>{
  const p='wdt:'+id(property,'P'),v='?v'+i
  const triple='?item '+p+' '
  if(op==='='||op==='≠'){
   const pattern=triple+'wd:'+id(value,'Q')+' .'
   lines.push(op==='='?pattern:'FILTER NOT EXISTS { '+pattern+' }')
  }else if(op==='missing')lines.push('FILTER NOT EXISTS { '+triple+v+' }')
  else{
   lines.push(triple+v+' .')
   if(op==='exists')return
   if(op==='text')lines.push('FILTER(STR('+v+') = '+JSON.stringify(value)+')')
   else{
    if(!/^-?\d+(\.\d+)?$/.test(value))throw Error('Enter a number or year.')
    const operand=op.startsWith('year')?'YEAR('+v+')':v
    lines.push('FILTER('+operand+' '+op.replace('year','')+' '+value+')')
   }
  }
 })
 if(!lines.some(line=>line.startsWith('?item')))throw Error('Add at least one positive condition.')
 const cols=['?item']
 for(const lang of ['en','hu']){
  if(language==='en'&&lang==='hu'||language==='hu'&&lang==='en')continue
  cols.push('?'+lang)
  const pattern='?item rdfs:label ?'+lang+' . FILTER(LANG(?'+lang+') = "'+lang+'")'
  lines.push(language==='both'||language===lang?pattern:'OPTIONAL { '+pattern+' }')
 }
 if(language==='missing')lines.push('FILTER(!BOUND(?hu))')
 if(extra.trim()){
  const prop=id(extra,'P')
  cols.push('?'+prop)
  lines.push('OPTIONAL { ?item wdt:'+prop+' ?'+prop+' }')
 }
 return 'SELECT DISTINCT '+cols.join(' ')+' WHERE {\n  '+lines.join('\n  ')+'\n}\nLIMIT '+limit
}

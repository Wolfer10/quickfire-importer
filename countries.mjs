import {answerFile} from './quiz-paths.mjs'
import {readFile} from 'node:fs/promises'
export const countries=answerFile('Geography','Countries and Territories')
const base='https://api.restcountries.com/countries/v5'
const hungarian=new Intl.DisplayNames('hu',{type:'region',fallback:'none'})
export function indexCountries(csv){
  const map=new Map()
  for(const line of csv.split(/\r?\n/).slice(1)){
    const fields=Array.from(line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g),m=>m[1].replace(/^"|"$/g,'').replaceAll('""','"'))
    for(const code of [fields[3]?.split(';')[0],fields[9]].filter(Boolean))
      map.set(code,fields[2]+' / '+fields[1])
  }
  return map
}
export async function lookupCountries(q,key=process.env.RESTCOUNTRIES_API_KEY,request=fetch,bank=countries){
  if(!key)throw Error('Set RESTCOUNTRIES_API_KEY in importer/.env and restart the importer.')
  const params=new URLSearchParams({q,limit:20,response_fields:'names.common,codes.alpha_2,codes.alpha_3,codes.ccn3,landlocked'})
  const response=await request(base+'?'+params,{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error('REST Countries returned '+response.status+'. Check your key or retry later.')
  const existing=indexCountries(await readFile(bank,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error}))
  return (await response.json()).data.objects.map(({names,codes,landlocked})=>{
    const {alpha_2:id,alpha_3:iso3,ccn3}=codes
    if(!/^[A-Z]{2}$/.test(id)||!/^[A-Z]{3}$/.test(iso3))return null
    return {id,iso3,numeric:ccn3==null?'':String(ccn3).padStart(3,'0'),en:names.common,
      hu:hungarian.of(id)||'',landlocked,existing:existing.get(id)||existing.get(iso3)}
  }).filter(Boolean)
}
export function countryFields({id,iso3,numeric,landlocked},hu,en){
  if(!/^[A-Z]{2}$/.test(id)||!/^[A-Z]{3}$/.test(iso3)||!/^([0-9]{3})?$/.test(numeric))
    throw Error('Invalid ISO codes')
  const url=base+'/codes.alpha_2/'+id
  // The quiz builder attributes nonblank landlocked values to another dataset by default.
  const note='REST Countries v5. Hungarian suggestion from Intl.DisplayNames. Landlocked: '+(landlocked??'unknown')
  return ['RC-'+id,hu,en,id+';'+iso3,'','',url,'human_review',note,iso3,numeric,'']
}

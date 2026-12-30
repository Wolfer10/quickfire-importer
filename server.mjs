import {dictionaryRequest} from './wiktionary.mjs'
import {bulkEdit} from './bulk-edit.mjs'
import {games} from './board-games.mjs'
import {searchTable} from './table-search.mjs'
import {browseQuestions} from './questions.mjs'
import {reviewImport,ImportError,historyRequest,catalogResponse} from './imports.mjs'
import {wikipedia} from './wikipedia.mjs'
import {answerFile} from './quiz-paths.mjs'
import {tableCache} from './table-cache.mjs'
import {dashboard} from './dashboard.mjs'
import {actors} from './actors.mjs'
import {runQuery} from './wikidata.mjs'
import {countries,indexCountries,lookupCountries,countryFields} from './countries.mjs'
import {createServer} from 'node:http'
import {readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const bank=answerFile('Movies','Movie Titles and Release Years')
const host='127.0.0.1:4317'
const token=process.env.TMDB_READ_TOKEN
import {search} from './movies.mjs'
export {search}
const clean=s=>String(s??'').trim().replace(/[\r\n]+/g,' ')
const norm=s=>clean(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
export function merge(csv,rows,country=false){
  const codes=country?indexCountries(csv):new Map()
  const ids=new Set(),titles=new Set()
  for(const line of csv.split(/\r?\n/)){
    const fields=Array.from(line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g),m=>m[1].replace(/^"|"$/g,'').replaceAll('""','"'))
    ids.add(fields[0])
    fields.slice(1,3).forEach(t=>titles.add(norm(t)))
  }
  const added=[]
  for(const row of rows){
    const {id}=row,hu=clean(row.hu),en=clean(row.en)
    if((!country&&(!Number.isSafeInteger(id)||id<1))||!hu||!en||[hu,en].some(t=>/^[=+@-]/.test(t))) throw Error('Check both names and the record ID.')
    const key=(country?'RC-':'TMDB-')+id
    if(country&&(codes.has(id)||codes.has(row.iso3)))continue
    if(country){codes.set(id,true);codes.set(row.iso3,true)}
    if(ids.has(key)||titles.has(norm(hu))||titles.has(norm(en))) continue
    ids.add(key)
    titles.add(norm(hu))
    titles.add(norm(en))
    const year=/^\d{4}$/.test(row.year)?row.year:''
    added.push((country?countryFields(row,hu,en):[key,hu,en,'','','','https://www.themoviedb.org/movie/'+id,'human_review','TMDB '+year])
      .map(s=>'"'+s.replaceAll('"','""')+'"').join(','))
  }
  return {count:added.length,data:csv.trimEnd()+'\n'+added.join('\n')+'\n'}
}
let busy=false
async function save(rows,country){
  const target=country?countries:bank
  if(busy) throw Error('Import already running.')
  busy=true
  const tmp=fileURLToPath(target)+'.'+randomUUID()
  try{
    const csv=await readFile(target,'utf8')
    const {count,data}=merge(csv,rows,country)
    if(count){
      await writeFile(tmp,data,{flag:'wx'})
      if(await readFile(target,'utf8')!==csv) throw Error('File changed. Retry import.')
      await rename(tmp,target)
    }
    return {count}
  }finally{busy=false;await unlink(tmp).catch(()=>{})}
}
export const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
  try{
    if(req.headers.host!==host) throw Error('Invalid host')
    const asset=req.url.split('?')[0]
    if(req.method==='GET' && ['/','/index.html','/import.html','/app.css','/shell.js','/ui.js','/mapping.mjs','/query.mjs','/builder.mjs','/sources.mjs','/table-rows.mjs','/table-picker.js','/dictionary.js','/history.html','/history.js','/database.html','/database.js','/tables.html','/tables.js','/table-match.mjs','/pager.js'].includes(asset)){
      const html=asset==='/'||asset.endsWith('.html')
      res.setHeader('Content-Type',html?'text/html; charset=utf-8':asset.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8')
      return res.end(await readFile(new URL(asset==='/'||asset==='/index.html'?'tables.html':asset.slice(1),import.meta.url)))
    }
    res.setHeader('Content-Type','application/json')
    if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json') throw Error('Invalid request')
    let body=''
    req.setEncoding('utf8')
    for await(const part of req){body+=part;if(body.length>(['/bulk-edit','/bulk-edit/preview','/bulk-edit/confirm','/preview','/plan','/confirm'].includes(req.url)?4000000:64000))throw Error('Request too large')}
    if(req.url==='/database')return res.end(JSON.stringify(await dashboard()))
    const input=JSON.parse(body)
    if(input?.source==='wiktionary'&&['/search','/preview','/confirm'].includes(req.url))
      return res.end(JSON.stringify(await dictionaryRequest(req.url,input,'local')))
    if(['/history','/unlogged','/review-reversal','/revert'].includes(req.url))
      return res.end(JSON.stringify(await historyRequest(req.url,input,'local')))
    if(req.url==='/table-search')return res.end(JSON.stringify(await searchTable(input)))
    if(req.url==='/tables')return res.end(JSON.stringify(await tableCache.read(input,'local')))
    if(['/bulk-edit','/bulk-edit/preview','/bulk-edit/confirm'].includes(req.url))
      return res.end(JSON.stringify(await bulkEdit(req.url,input,'local')))
    if(req.url==='/questions'||req.url==='/answers')return res.end(JSON.stringify(await browseQuestions(req.url,input)))
    if(req.url==='/catalog')return res.end(JSON.stringify(await catalogResponse()))
    if(['/preview','/plan','/confirm'].includes(req.url))return res.end(JSON.stringify(await reviewImport(input,req.url==='/plan'?'plan':req.url==='/confirm')))
    if(req.url==='/search'&&input.source==='tarsasjatekok')return res.end(JSON.stringify(await games(input)))
    if(input.source==='wikipedia'){
      if(req.url!=='/search')throw Error('Use the preview and confirmation flow.')
      return res.end(JSON.stringify(await wikipedia(input)))
    }
    if(input.source==='wikidata'){
      if(req.url!=='/search')throw Error('Wikidata is preview only.')
      if(input.category)return res.end(JSON.stringify(await actors(input.category)))
      return res.end(JSON.stringify(await runQuery(input.q)))
    }
    if(req.url==='/search'&&clean(input.q)){
      if(input.source==='countries')return res.end(JSON.stringify(await lookupCountries(clean(input.q))))
      if(!token) throw Error('Set TMDB_READ_TOKEN in importer/.env and restart the importer.')
      return res.end(JSON.stringify(await search(clean(input.q))))
    }
    if(req.url==='/import'&&Array.isArray(input.rows)&&input.rows.length<=20)
      return res.end(JSON.stringify(await save(input.rows,input.source==='countries')))
    throw Error('Invalid request')
  }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.message}))}
  finally{if(req.url==='/bulk-edit/confirm'||req.url==='/confirm'||req.url==='/revert')tableCache.clear()}
})
if(process.argv[1]===fileURLToPath(import.meta.url)) server.listen(4317,'127.0.0.1',()=>console.log('http://'+host))


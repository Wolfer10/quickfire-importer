import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises'
const origin=new URL(process.env.API_ORIGIN||'https://example.vercel.app')
if(origin.protocol!=='https:'||!origin.hostname.endsWith('.vercel.app')||origin.origin!==process.env.API_ORIGIN?.trim().replace(/\/$/,''))throw Error('Set API_ORIGIN to your production https://project.vercel.app origin with or without a trailing slash.')
await mkdir('_site',{recursive:true})
for(const file of ['index.html','database.html','tables.html','database.js','tables.js','pager.js','ui.js','mapping.mjs','builder.mjs','query.mjs','sources.mjs']){
 let content=await readFile(file,'utf8')
 if(file.endsWith('.html'))content=content.replaceAll('href="/','href="./').replaceAll('src="/','src="./')
   .replace('<header>',`<meta name="api-origin" content="${origin.origin}"><script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.js" integrity="sha384-l7yJnh/cWKcqeTC5adHUdc5b+J4Kb2QTGRSkCQehn1YT5xEFlrgwnXOYuvrtI1F6" crossorigin="anonymous"></script><script src="./connect.js"></script><header>`)
 else content=content.replaceAll('await fetch(','await window.callImporter(')
 await writeFile('_site/'+file,content)
}
await copyFile('hosting/connect.js','_site/connect.js')
await mkdir('_backend/api',{recursive:true})
for(const file of ['movies.mjs','hosted.mjs','actors.mjs','wikipedia.mjs','imports.mjs','mapping.mjs','sources.mjs','quiz-paths.mjs','wikidata.mjs','tables.mjs','dashboard.mjs','schema.mjs','countries.mjs'])await copyFile(file,'_backend/'+file)
await writeFile('_backend/package.json',JSON.stringify({private:true,type:'module'}))
await writeFile('_backend/api/index.js',"export {default} from '../hosted.mjs'\n")
await writeFile('_backend/vercel.json',JSON.stringify({framework:null,buildCommand:'',functions:{'api/index.js':{maxDuration:60}},outputDirectory:'public'}))
await mkdir('_backend/public',{recursive:true})
await writeFile('_backend/public/index.html','Quickfire API')

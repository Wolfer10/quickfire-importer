import test from 'node:test'
import assert from 'node:assert/strict'
import handler from './hosted.mjs'
import {tableView} from './tables.mjs'
test('hosted API denies untrusted origins, anonymous reads and CSV writes',async()=>{
 const origin='https://example.github.io'
 process.env.PAGES_ORIGIN=origin
 process.env.DASHBOARD_PASSWORD='test-only-placeholder-value'
 async function call(site,auth,route){
   const res={setHeader(){},status(code){this.code=code;return this},json(){return this.code}}
   return handler({method:'POST',headers:{origin:site,authorization:auth},body:{route,input:{}}},res)
 }
 const token='Bearer '+process.env.DASHBOARD_PASSWORD
 assert.equal(await call('https://other.invalid',token,'/tables'),403)
 assert.equal(await call(origin,'','/database'),401)
 assert.equal(await call(origin,token,'/import'),404)
 delete process.env.SUPABASE_SECRET_KEY
 assert.equal(await call(origin,token,'/database'),503)
})
test('live table access uses an allowlist and needs no snapshot',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 await assert.rejects(tableView('../unknown',env),/Unknown/)
 const data=await tableView('actor',env,async()=>Response.json([{item_id:12}],{headers:{'content-range':'0-0/1'}}))
 assert.equal(data.rows[0][0],12)
})

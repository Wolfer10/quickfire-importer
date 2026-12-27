import test from 'node:test'
import assert from 'node:assert/strict'
import {client,run} from './scripts/quickfire.mjs'

test('hosted search uses the Pages envelope and follows continuation safely',async()=>{
 const q='https://hu.wikipedia.org/wiki/Kategória:Városok'
 const env={QUICKFIRE_API_ORIGIN:'https://example.vercel.app',QUICKFIRE_ACCESS_TOKEN:'fixture'}
 const calls=[]
 const api=client(env,async(url,{headers,body,redirect})=>{
  assert.equal(url,env.QUICKFIRE_API_ORIGIN+'/api')
  assert.equal(headers.Authorization,'Bearer fixture')
  assert.equal(headers.Origin,'https://wolfer10.github.io')
  assert.equal(redirect,'error')
  const {route,input}=JSON.parse(body)
  assert.equal(route,'/search')
  assert.equal(input.source,'wikipedia')
  calls.push(input.cursor)
  return Response.json({rows:[{id:calls.length}],next:calls.length===1?'more':null})
 })
 assert.equal((await run(api,'search',{q})).rows.length,2)
 assert.deepEqual(calls,[undefined,'more'])
 await assert.rejects(run(client(env,async()=>Response.json({rows:[],next:'same'})),'search',{q}),/Incomplete/)
 assert.throws(()=>client({...env,QUICKFIRE_API_ORIGIN:'http://example.org'}),/HTTPS/)
})

test('no confirmation for all duplicates or when history is unavailable',async()=>{
 const config={q:'https://en.wikipedia.org/wiki/Szeged',entity:'city'}
 let fresh=[]
 const api={post:async route=>{
  if(route==='/search')return {rows:[{id:'Q1'}]}
  if(route==='/preview')return {fresh,types:[{id:1,type_key:'city'}]}
  if(route==='/catalog')return {catalog:null,tracking:false}
  assert.fail(route)
 }}
 await assert.rejects(run(api,'confirm',config),/No new rows/)
 fresh=[0]
 assert.equal((await run(api,'review',config)).reviewCode,undefined)
 await assert.rejects(run(api,'confirm',config),/Tracking unavailable/)
})

import {wikipedia} from './wikipedia.mjs'
test('keyword search validates Wikipedia language and encodes the topic',async()=>{
 const result=await wikipedia({term:'Város & vidék',language:'hu'},async url=>{
  const parsed=new URL(url)
  assert.equal(parsed.origin,'https://hu.wikipedia.org')
  assert.equal(parsed.searchParams.get('srsearch'),'Város & vidék')
  return Response.json({query:{search:[{title:'Város és vidék'}]}})
 })
 assert.equal(result.matches[0].url,'https://hu.wikipedia.org/wiki/V%C3%A1ros_%C3%A9s_vid%C3%A9k')
 await assert.rejects(wikipedia({term:'test',language:'example.org/'}),/language/)
})

import {convert} from './mapping.mjs'
test('shared values support native arrays and comma-separated input',()=>{
 assert.deepEqual(convert('Hungarian, American, Hungarian','text[]'),['Hungarian','American'])
 assert.deepEqual(convert(['a,b','c'],'text[]'),['a,b','c'])
 assert.throws(()=>convert(['one',3],'text[]'))
})

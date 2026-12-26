import {readdir,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const expected=['index.html','history.html','history.js','tables.html','database.html','database.js','tables.js','pager.js','ui.js','mapping.mjs','builder.mjs','query.mjs','sources.mjs','connect.js']
assert.deepEqual((await readdir('_site')).sort(),expected.sort())
for(const page of expected.filter(name=>name.endsWith('.html'))){
 const html=await readFile('_site/'+page,'utf8')
 assert.match(html,/src="\.\/connect\.js"/)
 assert.doesNotMatch(html,/(src|href)="\//)
}
const {default:handler}=await import('../_backend/api/index.js')
assert.equal(typeof handler,'function')
console.log('Verified static asset allowlist, Pages paths and API entry point')

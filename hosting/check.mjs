import {readdir,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const expected=['index.html','import.html','app.css','shell.js','history.html','history.js','tables.html','database.html','database.js','tables.js','table-match.mjs','pager.js','ui.js','mapping.mjs','builder.mjs','query.mjs','sources.mjs','table-rows.mjs','table-picker.js','dictionary.js','connect.js']
assert.deepEqual((await readdir('_site')).sort(),expected.sort())
for(const page of expected.filter(name=>name.endsWith('.html'))){
 const html=await readFile('_site/'+page,'utf8')
 assert.match(html,/src="\.\/connect\.js"/)
 assert.doesNotMatch(html,/(src|href)="\//)
}
assert.equal(await readFile('_site/index.html','utf8'),await readFile('_site/tables.html','utf8'))
assert.match(await readFile('_site/import.html','utf8'),/id="steps"/)
const {default:handler}=await import('../_backend/api/index.js')
assert.equal(typeof handler,'function')
console.log('Verified static asset allowlist, Pages paths and API entry point')

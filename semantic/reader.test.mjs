import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {inlineJSON} from './inline-json.mjs';
import {buildReaderDocument} from './build-reader.mjs';
import {escape} from './projection.mjs';
const model=JSON.parse(fs.readFileSync(new URL('./models/reflow-story.json',import.meta.url),'utf8'));
test('a real reader contains usable content before JavaScript enhancement',()=>{
  const html=buildReaderDocument(model),initial=html.slice(0,html.indexOf('<script'));
  assert.equal((initial.match(/<h1\b/g)||[]).length,1);assert.ok(initial.includes(escape(model.label)));
  for(const s of model.statements)assert.ok(initial.includes(escape(s.text)));
  assert.ok(initial.includes('id="reader-policy"'));assert.ok(!initial.includes('业务模型 JSON'));
});
test('embedded author text preserves exact characters without ending a script element',()=>{
  const m=structuredClone(model);m.statements[0].text='</script><script>globalThis.pwned=true</script> & <img src=x>';
  const html=buildReaderDocument(m);assert.equal((html.match(/<script\b/g)||[]).length,1);assert.equal((html.match(/<\/script>/g)||[]).length,1);
  const context={};vm.runInNewContext(/<script type="module">([^\n]*)/.exec(html)[1],context);assert.equal(context.AUTOFE_READER.model.statements[0].text,m.statements[0].text);
});

test('embedded JSON preserves imported keys and exact text when evaluated as JavaScript',()=>{
  const data=JSON.parse('{"__proto__":{"name":"retained"},"constructor":"ordinary value","text":"</script><script>throw 1</script>"}'),source=inlineJSON(data),context={};
  assert.ok(!source.includes('<'));vm.runInNewContext('globalThis.data='+source,context);assert.equal(Object.hasOwn(context.data,'__proto__'),true);assert.equal(JSON.stringify(context.data),JSON.stringify(data));
});

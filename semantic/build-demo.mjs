import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inlineJSON} from './inline-json.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const models=['ni-rates','bank-holidays','earthquake-events','reflow-story','quake-snapshot-story'].map(n=>JSON.parse(read('models/'+n+'.json')));
const data={models,audit:JSON.parse(read('legacy-audit.json'))};
const modules=['ui-text.mjs','temporal.mjs','core.mjs','resources.mjs','discourse-projection.mjs','projection.mjs','lab/app.mjs'].map(p=>read(p).replace(/^import .*?;\r?\n/gm,'').replace(/^export /gm,''));
const js='globalThis.AUTOFE_DATA='+inlineJSON(data)+';\n'+modules.join('\n');
// One offline file, no bundler or dependency installation; safe script termination.
const html=read('lab/index.html').replace('<link rel="stylesheet" href="./style.css">',()=>'<style>'+read('lab/style.css')+'</style>').replace('<script type="module" src="./app.mjs"></script>',()=>'<script type="module">'+js.replace(/<\/script/gi,'<\\/script')+'</script>');
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
fs.writeFileSync(path.join(root,'dist/index.html'),html);
fs.writeFileSync(path.join(root,'dist/build.json'),JSON.stringify({sha256:crypto.createHash('sha256').update(html).digest('hex'),bytes:Buffer.byteLength(html),models:models.map(m=>m.id)},null,2)+'\n');
console.log('Built offline semantic/dist/index.html ('+Buffer.byteLength(html)+' bytes)');

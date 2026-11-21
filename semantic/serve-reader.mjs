// A local HTTP reader for an existing model and its verified content directory.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createApp} from './workflow/server.mjs';
import {createReadOnlyDomain} from './workflow/read-only-domain.mjs';
const option=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
if(!option('--model'))throw Error('Provide --model <knowledge.json> and, for content, --artifacts <directory>');
const model=JSON.parse(await fs.readFile(path.resolve(option('--model')),'utf8')),domain=createReadOnlyDomain(model),app=await createApp({domain,presentation:'reader',port:Number(option('--port')??4192),directory:path.resolve('.cache/publication-sessions',domain.id),contentDirectory:option('--artifacts')?path.resolve(option('--artifacts')):undefined});
console.log('Read-only publication: '+app.origin);let closing=false;for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{if(closing)return;closing=true;await app.close();process.exit();});

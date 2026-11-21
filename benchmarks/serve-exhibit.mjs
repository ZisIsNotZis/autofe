import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../semantic/artifact-host.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),pointer=JSON.parse(await fs.readFile(path.resolve(root,'../.cache/benchmark-exhibits/current.json'),'utf8'));
const expected=path.resolve(root,'../.cache/benchmark-exhibits',pointer.identity);if(!/^[a-f0-9]{64}$/.test(pointer.identity)||path.resolve(pointer.directory)!==expected)throw Error('Invalid local exhibit pointer');
const host=await createArtifactHost({bundleRoot:expected,port:Number(process.env.AUTOFE_EXHIBIT_PORT??4189)});console.log('Read-only benchmark comparison: '+host.origin);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>host.close().then(()=>process.exit()));

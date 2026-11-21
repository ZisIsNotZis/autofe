import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from '../../workflow/server.mjs';
import {supportDomain} from './domain.mjs';
const index=process.argv.indexOf('--port'),port=index<0?4177:Number(process.argv[index+1]);
const app=await createApp({domain:supportDomain,directory:path.join(path.dirname(fileURLToPath(import.meta.url)),'.data'),port});
console.log('AutoFE support reference: '+app.origin);
let closing=false;const close=async()=>{if(closing)return;closing=true;await app.close();process.exit(0);};process.on('SIGINT',close);process.on('SIGTERM',close);

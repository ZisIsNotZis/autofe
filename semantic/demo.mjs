// Demo composition belongs outside the generic browser engine and HTTP host.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs/promises';
import {createApp} from './workflow/server.mjs';
import {createArtifactHost} from './artifact-host.mjs';
import {equipmentDomain} from './workflow/domain.mjs';
import {supportDomain} from './experiments/support/domain.mjs';
import {reservationDomain} from './experiments/reservations/domain.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),apps=[];
const index=process.argv.indexOf('--port-base'),base=index<0?4176:Number(process.argv[index+1]);
if(!Number.isInteger(base)||base<1024||base>65532)throw Error('Invalid base port');
let assetsDirectory=path.join(root,'compat/v05/workflow');
try{
  const pointer=JSON.parse(await fs.readFile(path.join(root,'dist/runtime/current.json'),'utf8'));if(!/^[a-f0-9]{64}$/.test(pointer.release))throw Error('Invalid local asset release identity');
  assetsDirectory=path.join(root,'dist/runtime',pointer.release,'workflow');
}catch(error){if(error.code!=='ENOENT')throw error;}
if(process.argv.includes('--source'))assetsDirectory=undefined;
try{
  for(const [i,domain]of [equipmentDomain,supportDomain,reservationDomain].entries()){
    const directory=domain===supportDomain?path.join(root,'experiments/support/.data'):undefined;
    const app=await createApp({domain,directory,port:base+i,assetsDirectory});apps.push(app);console.log(domain.id+': '+app.origin+' (data: '+app.store.file+')');
  }
  if(assetsDirectory){
    const bundleRoot=path.dirname(assetsDirectory);
    const available=await fs.access(path.join(bundleRoot,'lab.html')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    if(available){const lab=await createArtifactHost({bundleRoot,port:base+3});apps.push(lab);console.log('semantic-lab: '+lab.origin);}
  }
}catch(error){for(const app of apps)await app.close();throw error;}
let closing=false;const close=async()=>{if(closing)return;closing=true;for(const app of apps)await app.close();process.exit(0);};process.on('SIGINT',close);process.on('SIGTERM',close);

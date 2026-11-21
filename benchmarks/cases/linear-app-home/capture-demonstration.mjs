// Source adapter only. These selectors never enter the semantic model or engine.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),browser=await launchBrowser();
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:'https://linear.app/'});await browser.wait('[...document.querySelectorAll("h3")].some(e=>e.textContent==="Faster app launch")');
  const rectangle=await browser.evaluate(`(()=>{
    let e=[...document.querySelectorAll('h3')].find(e=>e.textContent==='Faster app launch');for(let i=0;i<7;i++)e=e.parentElement;
    scrollTo(0,0);const r=e.getBoundingClientRect();return {x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1};
  })()`);
  if(rectangle.width<1000||rectangle.width>1440||rectangle.height<400||rectangle.height>1000)throw Error('Demonstration boundary changed; inspect before capturing');
  await browser.wait(`(()=>{let e=[...document.querySelectorAll('h3')].find(e=>e.textContent==='Faster app launch');if(document.readyState!=='complete')return false;while(e){const s=getComputedStyle(e);if(Number(s.opacity)<0.99||s.visibility==='hidden'||s.display==='none')return false;e=e.parentElement;}return true;})()`);
  await sleep(350);
  const dom=await browser.evaluate('document.documentElement.outerHTML'),domHash=crypto.createHash('sha256').update(dom).digest('hex');
  const {data}=await browser.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:rectangle}),bytes=Buffer.from(data,'base64'),hash=crypto.createHash('sha256').update(bytes).digest('hex');
  const directory=path.resolve(root,'../../artifacts');await fs.mkdir(directory,{recursive:true});
  const target=path.join(directory,hash+'.png');try{await fs.writeFile(target,bytes,{flag:'wx'});}catch(error){if(error.code!=='EEXIST'||!Buffer.from(await fs.readFile(target)).equals(bytes))throw error;}
  const report={id:'product-workspace-demonstration',uri:'sha256:'+hash,mediaType:'image/png',artifact:'artifacts/'+hash+'.png',sourceURL:'https://linear.app/',at:new Date().toISOString(),gpu:'disabled',scope:'Only the source product workspace example. Not the entire page, visitor state, or executable controls.',witness:{heading:'Faster app launch',ancestorLevels:7,rectangle,domSHA256:domHash,domArtifact:'demonstration-dom-'+domHash+'.html'}};
  await fs.writeFile(path.join(root,report.witness.domArtifact),dom);await fs.writeFile(path.join(root,'artifacts.json'),JSON.stringify([report],null,2)+'\n');
  console.log(JSON.stringify({ok:true,uri:report.uri,bytes:bytes.length,rectangle}));
}finally{await browser.close();}

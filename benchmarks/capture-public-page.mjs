// Public source observation, deliberately independent from the semantic models.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),id=process.argv[2];
const inventory=JSON.parse(await fs.readFile(path.join(root,'inventory.json'),'utf8'));
const entry=inventory.entries.find(e=>e.id===id);if(!entry)throw Error('Choose an exact registered exemplar ID');
const browser=await launchBrowser(),capture={id,url:entry.url,at:new Date().toISOString(),gpu:'disabled',views:[],scope:'Current public source snapshot, not a replay of the historical model or proof of complete business coverage.',captureScriptSHA256:crypto.createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex')};
const key=id.replaceAll('/','-'),base=path.join(root,'captures',key,'browser-'+capture.at.replace(/[:.]/g,'-'));await fs.mkdir(base,{recursive:true});
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:entry.url});await browser.wait('document.body&&document.readyState!=="loading"&&document.body.innerText.trim().length>40',{timeout:30000});
  // Source positions are witnesses, never layout directives for the new model.
  const observeSource=()=>browser.evaluate(`(()=>{
    const path=e=>{const p=[];while(e&&e!==document.documentElement){p.unshift(e.tagName.toLowerCase()+':nth-child('+([...e.parentElement.children].indexOf(e)+1)+')');e=e.parentElement;}return 'html>'+p.join('>');};
    const text=e=>e.textContent.replace(/\\s+/g,' ').trim();
    const accessible=e=>{const copy=e.cloneNode(true);copy.querySelectorAll('[aria-hidden=true]').forEach(e=>e.remove());return text(copy);};
    return {title:document.title,url:location.href,headings:[...document.querySelectorAll('h1,h2,h3')].map(e=>({level:Number(e.tagName.slice(1)),text:text(e),accessibleText:accessible(e),witness:path(e)})),links:[...document.querySelectorAll('a[href]')].map(e=>({text:text(e),href:e.href,witness:path(e)})),media:[...document.querySelectorAll('img,video')].map(e=>({kind:e.tagName.toLowerCase(),url:e.currentSrc||e.src,alt:e.alt??null,width:e.naturalWidth??e.videoWidth,height:e.naturalHeight??e.videoHeight,witness:path(e)})),text:document.body.innerText};
  })()`);
  for(const width of [1440,390]){
    await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});
    let y=0,steps=0;
    for(;steps<60;steps++){
      const height=await browser.evaluate('document.documentElement.scrollHeight');if(y>=height)break;
      await browser.evaluate('scrollTo(0,'+y+')');await sleep(140);y+=750;
    }
    if(steps===60)throw Error('Source scrolling exceeded capture limit; do not claim complete capture');
    await browser.evaluate('scrollTo(0,0)');await sleep(350);
    const html=await browser.evaluate('document.documentElement.outerHTML'),domArtifact='dom-'+width+'.html';await fs.writeFile(path.join(base,domArtifact),html);
    if(width===1440)capture.content=await observeSource();
    // A fixed-width source can have a wider CSS layout viewport on a real
    // emulated phone. That is source behavior, not failed device emulation.
    const metrics=await browser.evaluate('({layoutWidth:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,fullHeight:document.documentElement.scrollHeight,fonts:document.fonts.status,visualViewport:{width:visualViewport.width,height:visualViewport.height,scale:visualViewport.scale}})');
    const screenshot=await browser.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
    const bytes=Buffer.from(screenshot.data,'base64'),artifact='source-'+width+'.png';await fs.writeFile(path.join(base,artifact),bytes);
    capture.views.push({width,...metrics,emulation:{width,height:1000,mobile:width===390,deviceScaleFactor:1},imageWidth:bytes.readUInt32BE(16),imageHeight:bytes.readUInt32BE(20),scrollPasses:steps,artifact,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),document:{artifact:domArtifact,sha256:crypto.createHash('sha256').update(html).digest('hex'),bytes:Buffer.byteLength(html)}});
  }
  capture.ok=true;console.log(JSON.stringify({ok:true,id,directory:path.relative(root,base),headings:capture.content.headings.length,links:capture.content.links.length,media:capture.content.media.length}));
}catch(error){capture.ok=false;capture.error=error.stack;capture.failurePage=await browser.evaluate('({url:location.href,title:document.title,text:document.body?.innerText.slice(0,1500)})').catch(()=>null);throw error;}
finally{await browser.close();await fs.writeFile(path.join(base,'capture.json'),JSON.stringify(capture,null,2)+'\n');}

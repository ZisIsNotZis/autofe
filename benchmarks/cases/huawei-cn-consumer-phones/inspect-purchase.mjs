// Observe only the first public continuation; never fill or submit an order.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),at=new Date().toISOString(),directory=path.join(root,'source-observations','purchase-'+at.replace(/[:.]/g,'-')),report={ok:false,at,scope:'One native public purchase-path click, no login, cart, order or payment submission.',gpu:'disabled',artifacts:{}};
await fs.mkdir(directory,{recursive:true});const browser=await launchBrowser();
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:'https://consumer.huawei.com/cn/phones/'});await browser.wait('Boolean(document.querySelector(".product-list .product-wrap .global-buy-button"))',{timeout:30000});
  await browser.evaluate('(()=>{const button=[...document.querySelectorAll(".global-buy-button")].find(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden");if(!button)throw Error("No visible purchase continuation");globalThis.observedPurchaseButton=button;button.scrollIntoView({block:"center"})})()');await sleep(500);
  const position=await browser.evaluate('(()=>{const button=observedPurchaseButton,r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!button.contains(document.elementFromPoint(x,y)))throw Error("Purchase button is obstructed by "+document.elementFromPoint(x,y)?.outerHTML.slice(0,500));return {x,y,text:button.textContent,href:button.href,publishedPath:button.dataset.ecbuylink,product:button.closest("[data-ecproductid]")?.dataset.mktname}})()');report.before={url:await browser.evaluate('location.href'),...position};assert.ok(position.text.includes('购买'));
  await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:position.x,y:position.y,button:'left',clickCount:1});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:position.x,y:position.y,button:'left',clickCount:1});await sleep(2000);
  const deadline=Date.now()+30000;let targets=[];do{targets=(await browser.send('Target.getTargets')).targetInfos.filter(t=>t.type==='page');if(targets.some(t=>t.url&&t.url!==report.before.url&&t.url!=='about:blank'))break;await sleep(250);}while(Date.now()<deadline);report.continuationTargetObserved=targets.some(t=>t.url&&t.url!==report.before.url&&t.url!=='about:blank');
  report.after={targets:(await browser.send('Target.getTargets')).targetInfos.filter(t=>t.type==='page').map(t=>({url:t.url,title:t.title})),current:await browser.evaluate('({url:location.href,title:document.title,text:document.body.innerText.slice(0,1500)})')};
  const html=await browser.evaluate('document.documentElement.outerHTML');await fs.writeFile(path.join(directory,'after.html'),html);report.artifacts['after.html']=crypto.createHash('sha256').update(html).digest('hex');
  const shot=await browser.send('Page.captureScreenshot',{format:'png'}),bytes=Buffer.from(shot.data,'base64');await fs.writeFile(path.join(directory,'after.png'),bytes);report.artifacts['after.png']=crypto.createHash('sha256').update(bytes).digest('hex');report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await browser.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(directory,'observation.json'),JSON.stringify(report,null,2)+'\n');await fs.writeFile(path.join(root,'purchase-inspection.json'),JSON.stringify({observation:path.relative(root,path.join(directory,'observation.json')).replaceAll('\\','/'),ok:report.ok},null,2)+'\n');}
console.log(JSON.stringify({ok:report.ok,directory,after:report.after}));

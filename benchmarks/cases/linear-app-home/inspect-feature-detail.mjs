// Observe a read-only source disclosure before defining its business mapping.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),browser=await launchBrowser();
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:'https://linear.app/'},{timeout:30000});await browser.wait('document.querySelectorAll("section h2").length>=4',{timeout:30000});await sleep(1000);
  const before=await browser.evaluate('[...document.querySelectorAll("a[href]")].map(a=>a.href)');
  const point=await browser.evaluate(`(()=>{const section=[...document.querySelectorAll('section')].find(s=>s.querySelector('h2')?.textContent.replace(/\\s/g,'')==='Intakeandintegrations');const button=[...section.querySelectorAll('button')].find(b=>b.textContent.replace(/\\s/g,'')==='LinearAgent+');button.scrollIntoView({block:'center',behavior:'instant'});const r=button.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  const beforeText=await browser.evaluate('document.body.innerText');await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});await sleep(500);
  const hit=await browser.evaluate(`(()=>{const e=document.elementFromPoint(${point.x},${point.y});return {tag:e?.tagName,text:e?.textContent?.slice(0,120),parent:e?.parentElement?.textContent?.slice(0,160)};})()`);
  const hover=await browser.evaluate('({text:document.body.innerText,expanded:[...document.querySelectorAll("[aria-expanded=true],[data-state=open]")].map(e=>({tag:e.tagName,role:e.getAttribute("role"),text:e.innerText})),links:[...document.querySelectorAll("a[href]")].map(a=>({text:a.innerText,href:a.href}))})');
  const hovered=await browser.send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(root,'feature-hover.png'),Buffer.from(hovered.data,'base64'));
  await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await sleep(500);
  const observation=await browser.evaluate(`({url:location.href,dialogs:[...document.querySelectorAll('[role=dialog]')].map(e=>({text:e.innerText,headings:[...e.querySelectorAll('h1,h2,h3')].map(e=>e.innerText),paragraphs:[...e.querySelectorAll('p')].map(e=>e.innerText),links:[...e.querySelectorAll('a[href]')].map(a=>({text:a.textContent,href:a.href}))})),headings:[...document.querySelectorAll('h1,h2,h3')].slice(-6).map(e=>e.innerText),links:[...document.querySelectorAll('a[href]')].map(a=>a.href)})`);
  const html=await browser.evaluate('document.documentElement.outerHTML'),digest=crypto.createHash('sha256').update(html).digest('hex');
  const clickedText=await browser.evaluate('document.body.innerText');
  const clicked=await browser.send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(root,'feature-clicked.png'),Buffer.from(clicked.data,'base64'));
  const report={sourceURL:'https://linear.app/',at:new Date().toISOString(),readOnlyInteraction:'Intake / Linear Agent disclosure',point,hit,document:{artifact:'feature-detail-'+digest+'.html',sha256:digest},...observation,beforeText,hover,clickedText,newTargets:observation.links.filter(u=>!before.includes(u))};
  await fs.writeFile(path.join(root,report.document.artifact),html);await fs.writeFile(path.join(root,'feature-inspection.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({url:report.url,hit:report.hit,dialogs:report.dialogs,hoverExpanded:report.hover.expanded,hoverNewTargets:report.hover.links.filter(a=>!before.includes(a.href)),newTargets:report.newTargets}));
}finally{await browser.close();}

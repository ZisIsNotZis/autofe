// Extract only the source's illustrative product examples, never page sections.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),browser=await launchBrowser(),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const existing=JSON.parse(await fs.readFile(path.join(root,'artifacts.json'),'utf8')).filter(a=>a.id==='product-workspace-demonstration');
const definitions=[['Intake and integrations','需求进入与分流','把对话和反馈转化为可分派事项的产品示例。'],['Planning and monitoring','规划与监控','项目规划、进度和分析的产品示例。'],['AI and automations','人与代理协作','由代理参与团队任务处理的产品示例。'],['Build, review, and ship','评审与交付','关联事项、代码差异和评审的产品示例。']];
const attempt={at:new Date().toISOString(),ok:false,readiness:[],captured:[]};
try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:'https://linear.app/'});
  const deadline=Date.now()+30000;
  while(true){
    const state=await browser.evaluate('({url:location.href,title:document.title,ready:document.readyState,sections:document.querySelectorAll("section h2").length,fonts:document.fonts.status})');attempt.readiness.push(state);
    if(state.sections>=4&&state.fonts==='loaded')break;
    if(Date.now()>deadline)throw Error('Source did not expose required content: '+JSON.stringify(state));await sleep(500);
  }
  for(const [i,[heading,label,description]]of definitions.entries()){
    const expression=`(()=>{const clean=x=>x.replace(/\\s+/g,'').trim();const section=[...document.querySelectorAll('section')].find(s=>clean(s.querySelector('h2')?.textContent??'')===clean(${JSON.stringify(heading)}));if(!section)throw Error('Source capability not found');const node=section.children[1];node.scrollIntoView({block:'center',behavior:'instant'});return node;})()`;
    await browser.evaluate(expression+';true');await sleep(700);
    const rectangle=await browser.evaluate(`(()=>{const e=${expression};const r=e.getBoundingClientRect();return {x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height,scale:1};})()`);
    if(rectangle.width<1000||rectangle.width>1440||rectangle.height<300||rectangle.height>900)throw Error('Inspect changed source illustration boundary');
    const dom=await browser.evaluate('document.documentElement.outerHTML'),domSHA256=hash(dom),domArtifact='demonstration-dom-'+domSHA256+'.html';
    const shot=await browser.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:rectangle}),bytes=Buffer.from(shot.data,'base64'),digest=hash(bytes),artifact='artifacts/'+digest+'.png';
    await fs.writeFile(path.resolve(root,'../..',artifact),bytes);await fs.writeFile(path.join(root,domArtifact),dom);
    existing.push({id:'capability-example-'+(i+1),subject:{statement:'capability-'+(i+1)},label,description:description+'这是原站展示的静态演示，不是访客当前的业务状态或可执行控件。',uri:'sha256:'+digest,mediaType:'image/png',artifact,sourceURL:'https://linear.app/',at:new Date().toISOString(),gpu:'disabled',scope:'Only the illustrative product example; heading, marketing explanation and next-step controls remain structured content.',witness:{heading,illustrationChild:1,rectangle,domSHA256,domArtifact},visualInspection:'pending'});
    attempt.captured.push({heading,artifact,bytes:bytes.length});
  }
  await fs.writeFile(path.join(root,'artifacts.json'),JSON.stringify(existing,null,2)+'\n');attempt.ok=true;console.log(JSON.stringify({ok:true,examples:existing.length,visualInspection:'pending'}));
}catch(error){attempt.error=error.stack;throw error;}
finally{await browser.close();await fs.writeFile(path.join(root,'capability-capture-attempt.json'),JSON.stringify(attempt,null,2)+'\n');}

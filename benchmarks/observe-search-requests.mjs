// Observe anonymous public search traffic; no credentials or request headers.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {launchBrowser} from '../semantic/test-browser.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),at=new Date().toISOString(),directory=path.join(root,'captures/36kr-com-search-ai','requests-'+at.replace(/[:.]/g,'-')),report={ok:false,at,url:'https://36kr.com/search/articles/%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD',gpu:'disabled',scope:'Anonymous page-load and bounded scroll search requests. Decoded response text, not encrypted wire bytes or a full external corpus.',responses:[]};await fs.mkdir(directory,{recursive:true});const browser=await launchBrowser();
try{
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
    globalThis.searchObservations=[];
    const relevant=url=>{try{const u=new URL(url,location.href);return (u.hostname==='36kr.com'||u.hostname.endsWith('.36kr.com'))&&/search/i.test(u.pathname)}catch{return false}};
    const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open=function(method,url,...rest){const observation={method,url:String(url)};this.__searchObservation=observation;if(relevant(url))this.addEventListener('loadend',()=>{try{observation.status=this.status;const text=this.responseType==='json'?JSON.stringify(this.response):this.responseText;observation.responseText=text.slice(0,1000000);observation.truncated=text.length>1000000;if(searchObservations.length<12)searchObservations.push(observation)}catch(error){observation.error=String(error);searchObservations.push(observation)}},{once:true});return Reflect.apply(open,this,[method,url,...rest]);};
    XMLHttpRequest.prototype.send=function(body){if(this.__searchObservation&&relevant(this.__searchObservation.url))this.__searchObservation.body=typeof body==='string'?body.slice(0,65536):null;return Reflect.apply(send,this,[body]);};
    const fetch=globalThis.fetch;globalThis.fetch=async function(input,options){const response=await Reflect.apply(fetch,this,arguments),url=typeof input==='string'?input:input.url;if(relevant(url)){response.clone().text().then(text=>{if(searchObservations.length<12)searchObservations.push({method:options?.method??'GET',url,status:response.status,body:typeof options?.body==='string'?options.body.slice(0,65536):null,responseText:text.slice(0,1000000),truncated:text.length>1000000})}).catch(()=>{});}return response;};
  })();`});
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await browser.send('Page.navigate',{url:report.url});await browser.wait('document.body&&document.body.innerText.length>100',{timeout:30000});for(let y=0;y<7500;y+=750){await browser.evaluate('scrollTo(0,'+y+')');await sleep(200);}await browser.wait('searchObservations.length>0',{timeout:30000});
  const responses=await browser.evaluate('searchObservations');for(const [i,response]of responses.entries()){const {responseText,...metadata}=response;if(responseText!==undefined){const artifact='response-'+i+'.txt';await fs.writeFile(path.join(directory,artifact),responseText);report.responses.push({...metadata,artifact,sha256:crypto.createHash('sha256').update(responseText).digest('hex')});}else report.responses.push(metadata);}
  report.page=await browser.evaluate('({url:location.href,title:document.title,text:document.body.innerText.slice(0,1200)})');report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await browser.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.writeFile(path.join(directory,'observation.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({ok:report.ok,directory,responses:report.responses.map(r=>({url:r.url,status:r.status,body:r.body,truncated:r.truncated,artifact:r.artifact}))}));

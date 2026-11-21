// Local read-only delivery of verified static artifacts; outside business APIs.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {listenBrowserHTTP} from './http-listener.mjs';
export async function createArtifactHost({bundleRoot,port=0}){
  const manifest=JSON.parse(await fs.readFile(path.join(bundleRoot,'manifest.json'),'utf8')),documents=new Map(),images=new Map();
  for(const file of Object.keys(manifest.files).filter(file=>file==='lab.html'||/^readers\/[a-z][a-z0-9-]*\.html$/.test(file)||/^images\/[a-f0-9]{64}\.png$/.test(file))){
    const bytes=await fs.readFile(path.join(bundleRoot,file));if(crypto.createHash('sha256').update(bytes).digest('hex')!==manifest.files[file])throw Error('Verified artifact bytes changed: '+file);
    if(file.startsWith('images/')){if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid PNG artifact');images.set('/'+file,bytes);continue;}
    documents.set(file==='lab.html'?'/':'/'+file,bytes);if(file==='lab.html')documents.set('/index.html',bytes);
  }
  if(!documents.has('/'))throw Error('Verified lab is missing');let origin;
  const hash=text=>"'sha256-"+crypto.createHash('sha256').update(text.replace(/\r\n?/g,'\n')).digest('base64')+"'";
  const server=http.createServer((req,res)=>{
    const pathname=req.url.split('?')[0],document=documents.get(pathname),image=images.get(pathname);if(req.headers.host!==new URL(origin).host||req.method!=='GET'||(!document&&!image)){res.writeHead(404);res.end();return;}
    if(image){res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'});res.end(image);return;}
    const html=document.toString('utf8'),script=/<script type="module">([\s\S]*?)<\/script>/.exec(html)?.[1],style=/<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if(!script||!style){res.writeHead(500);res.end('Artifact is not self-contained');return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; img-src 'self' data:; script-src "+hash(script)+'; style-src '+hash(style)+"; base-uri 'none'; frame-ancestors 'none'"});res.end(document);
  });
  await listenBrowserHTTP(server,{port});origin='http://127.0.0.1:'+server.address().port;
  return {origin,close:()=>new Promise((ok,no)=>{server.closeAllConnections();server.close(error=>error?no(error):ok());})};
}

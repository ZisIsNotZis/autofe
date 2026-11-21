import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createStore} from './store.mjs';
import {equipmentDomain} from './domain.mjs';
import {Rejection} from './protocol.mjs';
import {canonical} from '../core.mjs';
import {listenBrowserHTTP} from '../http-listener.mjs';
import {artifactFile,verifyArtifact} from '../artifacts.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
export async function createApp({directory,port=0,clock=()=>new Date().toISOString(),seed=true,domain=equipmentDomain,assetsDirectory=root,contentDirectory,presentation='workbench'}={}){
  if(!['workbench','reader'].includes(presentation))throw Error('Unknown runtime presentation');
  if(!domain||!/^[a-z][a-z0-9-]*$/.test(domain.id)||['initialState','assertState','execute','modelFor','snapshot','actorRoster'].some(k=>typeof domain[k]!=='function')||typeof domain.policy!=='string')throw Error('Invalid domain adapter');
  directory??=domain.id===equipmentDomain.id?path.join(root,'.data'):path.join(root,'.data',domain.id);
  const store=await createStore(directory,{clock,seed,domain}),sessions=new Map();let origin;
  const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
  const staticFiles=new Map([
    ['/',presentation==='reader'?'reader.html':'index.html'],['/app.mjs',presentation==='reader'?'reading-client.mjs':'app.mjs'],['/style.css',presentation==='reader'?'reader-runtime.css':'style.css'],['/contract.mjs','contract.mjs'],['/command-renderer.mjs','command-renderer.mjs'],
    ['/reader.css','../reader.css'],['/lab.css','../lab/style.css'],
    ['/runtime-artifacts.mjs','runtime-artifacts.mjs'],
    ['/reader-query.mjs','../reader-query.mjs'],['/ui-text.mjs','../ui-text.mjs'],['/semantic/ui-text.mjs','../ui-text.mjs'],
    ['/activity.mjs','activity.mjs'],['/attention.mjs','attention.mjs'],['/instant-input.mjs','instant-input.mjs'],
    ['/rules.mjs','rules.mjs'],['/temporal.mjs','../temporal.mjs'],['/semantic/temporal.mjs','../temporal.mjs'],
    ['/semantic/core.mjs','../core.mjs'],['/semantic/projection.mjs','../projection.mjs'],['/semantic/lab/style.css','../lab/style.css'],
    ['/resources.mjs','../resources.mjs'],['/semantic/resources.mjs','../resources.mjs'],['/core.mjs','../core.mjs'],['/projection.mjs','../projection.mjs'],
    ['/discourse-projection.mjs','../discourse-projection.mjs'],['/semantic/discourse-projection.mjs','../discourse-projection.mjs'],
  ]);
  const server=http.createServer(async(req,res)=>{
    const send=(status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));};
    let session,requestActor,requestCSRF;
    try{
      if(req.headers.host!==new URL(origin).host)return send(403,{error:{code:'HOST_DENIED',message:'仅允许本机演示地址。'}});
      const url=new URL(req.url,origin);
      if(req.method==='GET'&&staticFiles.has(url.pathname)){
        const file=path.join(assetsDirectory,staticFiles.get(url.pathname));return send(200,await fs.readFile(file),types[path.extname(file)]);
      }
      if(req.method==='GET'&&url.pathname==='/policy')return send(200,domain.policy,'text/plain; charset=utf-8');
      // Cookies are scoped by hostname, not port; isolate simultaneous local domains.
      const cookiePrefix='autofe-session-'+domain.id+'-'+new URL(origin).port+'=';
      const token=(req.headers.cookie??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookiePrefix))?.slice(cookiePrefix.length);
      session=token?sessions.get(token):undefined;
      if(!session&&req.method==='GET'&&url.pathname==='/api/model'){
        const state=await store.read();if(!domain.actorRoster(state).some(a=>a.id===domain.defaultActor))throw Error('Invalid default session actor');
        const sid=crypto.randomBytes(24).toString('hex');session={actor:domain.defaultActor,csrf:crypto.randomBytes(24).toString('hex')};sessions.set(sid,session);res.setHeader('Set-Cookie',cookiePrefix+sid+'; HttpOnly; SameSite=Strict; Path=/');
      }
      if(!session)return send(401,{error:{code:'NO_SESSION',message:'请重新载入本地演示。'}});
      if(req.method==='GET'&&/^\/artifacts\/[a-f0-9]{64}$/.test(url.pathname)){
        // Being content-addressed is identity, not authorization. Serve only
        // content declared in this session actor's current readable model.
        const actor=requestActor=session.actor,state=await store.read(),model=domain.modelFor(state,actor,clock(),origin),uri='sha256:'+url.pathname.slice('/artifacts/'.length),assets=model.knowledge.assets??[],asset=assets.find(a=>a.uri===uri);
        if(!asset)return send(404,{error:{code:'NOT_FOUND',message:'当前资料不包含该素材。'}});
        if(assets.some(a=>a.uri===uri&&a.mediaType!==asset.mediaType))throw Error('Conflicting artifact media types');
        const bytes=verifyArtifact(asset,await fs.readFile(artifactFile(asset,contentDirectory)));return send(200,bytes,asset.mediaType);
      }
      const response=async(extra={})=>{const state=await store.read();return {model:domain.modelFor(state,session.actor,clock(),origin),session:{csrf:session.csrf,actors:domain.actorRoster(state)},...extra};};
      if(req.method==='GET'&&url.pathname==='/api/model')return send(200,await response());
      if(req.method==='GET'&&url.pathname==='/api/snapshot')return send(200,canonical(domain.snapshot(await store.read(),session.actor)));
      if(req.method!=='POST'||!['/api/commands','/api/demo/session'].includes(url.pathname))return send(404,{error:{code:'NOT_FOUND',message:'接口不存在。'}});
      if(req.headers.origin!==origin||req.headers['x-csrf-token']!==session.csrf)return send(403,{error:{code:'REQUEST_ORIGIN',message:'提交来源或会话校验失败。'}});
      if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(415,{error:{code:'CONTENT_TYPE',message:'只接受 JSON 命令。'}});
      // Authentication belongs to admission, before even the request body can
      // yield. Another tab may switch the demo session while bytes arrive.
      requestActor=session.actor;requestCSRF=session.csrf;
      let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>32768)throw new Rejection('TOO_LARGE','命令过长。',413);}
      let body;try{body=JSON.parse(raw);}catch{throw new Rejection('BAD_JSON','JSON 无法解析。',400);}
      if(url.pathname==='/api/demo/session'){
        const state=await store.read();if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!domain.actorRoster(state).some(a=>a.id===body.actor))throw new Rejection('BAD_ACTOR','未知演示身份。',400);
        session.actor=body.actor;session.csrf=crypto.randomBytes(24).toString('hex');return send(200,await response());
      }
      const actor=requestActor;
      const result=await store.apply(actor,body);
      // Response uses the same actor as this command, even if the demo session switched meanwhile.
      // Keep the response token bound to its model's actor. Handing an old view
      // a later actor's token could authorize its next command under that actor.
      return send(200,{model:domain.modelFor(result.state,actor,clock(),origin),session:{csrf:requestCSRF,actors:domain.actorRoster(result.state)},receipt:result.receipt});
    }catch(e){
      const known=e instanceof Rejection,status=known?e.status:500;
      const error={code:known?e.code:'INTERNAL_ERROR',message:known?e.message:'服务端未完成请求；没有确认成功，请重载状态或重试。',fields:known?e.fields:[]};
      let model;if(session)try{model=domain.modelFor(await store.read(),requestActor??session.actor,clock(),origin);}catch{}
      send(status,{error,...(model?{model}:{} )});
    }
  });
  try{await listenBrowserHTTP(server,{port});}
  catch(e){await store.close();throw e;}
  origin='http://127.0.0.1:'+server.address().port;
  return {origin,store,close:async()=>{server.closeAllConnections();await new Promise((ok,no)=>server.close(e=>e?no(e):ok()));await store.close();}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const index=process.argv.indexOf('--port'),port=index>=0?Number(process.argv[index+1]):4176;
  const app=await createApp({port});console.log('AutoFE Workflow: '+app.origin);console.log('Local demo data: '+app.store.file);
  let closing=false;const close=async()=>{if(closing)return;closing=true;await app.close();process.exit(0);};process.on('SIGINT',close);process.on('SIGTERM',close);
}

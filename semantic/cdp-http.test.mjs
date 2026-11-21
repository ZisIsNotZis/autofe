import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readDebugTargets,waitForDebugPort} from './cdp-http.mjs';
test('debug discovery works on a valid local HTTP port that browser fetch refuses',async()=>{
  const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify([{type:'page',webSocketDebuggerUrl:'ws://127.0.0.1:10080/devtools/page/test'}]));});
  await new Promise((ok,no)=>{server.once('error',no);server.listen(10080,'127.0.0.1',ok);});
  try{await assert.rejects(fetch('http://127.0.0.1:10080/json/list'));const targets=await readDebugTargets(10080);assert.equal(targets[0].type,'page');}finally{await new Promise(ok=>server.close(ok));}
});
test('startup observes the same live browser while its readiness file is locked or partially written',async()=>{
  let reads=0;const port=await waitForDebugPort('owned-profile/DevToolsActivePort',process,{timeout:1000,interval:1,read:async()=>{
    reads++;if(reads===1)throw Object.assign(Error('temporarily locked'),{code:'EBUSY'});if(reads===2)return '123';return '12345\n/devtools/browser/owned-browser\n';
  }});assert.equal(port,'12345');assert.equal(reads,3);
});
test('terminal browser or permanent file errors fail rather than polling an unrelated process',async()=>{
  await assert.rejects(waitForDebugPort('owned-profile',{exitCode:1,signalCode:null}),/exited/);
  await assert.rejects(waitForDebugPort('owned-profile',process,{read:async()=>{throw Object.assign(Error('unreadable'),{code:'EACCES'});}}),/unreadable/);
});

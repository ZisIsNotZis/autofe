import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {listenBrowserHTTP,isBrowserPort} from './http-listener.mjs';
const close=server=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});
test('web listener rejects explicit blocked or invalid ports before listening',async()=>{
  for(const port of [4190,10080,6667,0,-1,65536,1.5]){assert.equal(isBrowserPort(port),false);if(port===0)continue;const server=http.createServer();await assert.rejects(listenBrowserHTTP(server,{port}),/port/);assert.equal(server.listening,false);}
  for(const port of [4176,4179,4189,4276,49152,65535])assert.equal(isBrowserPort(port),true);
});
test('OS-assigned web port can be fetched without bypassing browser port restrictions',async()=>{
  const server=http.createServer((req,res)=>res.end('ready'));try{await listenBrowserHTTP(server);const url='http://127.0.0.1:'+server.address().port;assert.equal(isBrowserPort(server.address().port),true);assert.equal(await(await fetch(url)).text(),'ready');}finally{await close(server);}
});
test('an actual first bind on a blocked port is closed and replaced before publication',async()=>{
  const server=http.createServer((req,res)=>res.end('ready')),listen=server.listen.bind(server),addresses=[];
  server.listen=(port,host,callback)=>listen(addresses.length===0?4190:port,host,()=>{addresses.push(server.address().port);callback();});
  try{await listenBrowserHTTP(server);assert.equal(addresses[0],4190);assert.equal(addresses.length,2);assert.equal(isBrowserPort(addresses[1]),true);assert.equal(await(await fetch('http://127.0.0.1:'+addresses[1])).text(),'ready');}finally{await close(server);}
});

// Build-time resource boundary: verified bytes, separate from business meaning.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const formats={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
export function artifactFile(asset,directory){
  if(!directory)throw Error('An artifact directory is required for content assets');
  if(!/^sha256:[a-f0-9]{64}$/.test(asset.uri)||!Object.hasOwn(formats,asset.mediaType))throw Error('Invalid content artifact contract');
  return path.join(directory,asset.uri.slice(7)+'.'+formats[asset.mediaType]);
}
export function verifyArtifact(asset,bytes){
  if(!/^sha256:[a-f0-9]{64}$/.test(asset.uri)||!Object.hasOwn(formats,asset.mediaType))throw Error('Invalid content artifact contract');
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==asset.uri.slice(7))throw Error('Artifact bytes disagree with identity: '+asset.uri);
  const valid=asset.mediaType==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):asset.mediaType==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
  if(!valid)throw Error('Artifact bytes disagree with media type');return bytes;
}
export function loadArtifacts(assets=[],directory){
  if(!assets.length)return {};
  if(!directory)throw Error('An artifact directory is required for content assets');
  const artifacts={};
  for(const asset of assets){
    const bytes=verifyArtifact(asset,fs.readFileSync(artifactFile(asset,directory)));
    artifacts[asset.uri]={mediaType:asset.mediaType,url:'data:'+asset.mediaType+';base64,'+bytes.toString('base64')};
  }
  return {artifacts};
}

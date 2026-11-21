// Transport context, never part of the business model. Inline verified bytes
// reuse exactly the same resource rendering/observation as offline readers.
export async function loadRuntimeArtifacts(assets=[],previous={}){
  const artifacts={},declared=new Map(),controller=new AbortController();
  for(const asset of assets){if(declared.has(asset.uri)&&declared.get(asset.uri).mediaType!==asset.mediaType)throw Error('同一内容身份的格式声明互相冲突。');declared.set(asset.uri,asset);}
  try{await Promise.all([...declared.values()].map(async asset=>{
    if(!/^sha256:[a-f0-9]{64}$/.test(asset.uri)||!['image/png','image/jpeg','image/webp'].includes(asset.mediaType))throw Error('不支持的素材身份或格式。');
    const old=previous[asset.uri];if(old?.mediaType===asset.mediaType){artifacts[asset.uri]=old;return;}
    const response=await fetch('/artifacts/'+asset.uri.slice(7),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
    if(!response.ok||response.headers.get('content-type')!==asset.mediaType)throw Error('内容素材未能取得。');
    const bytes=new Uint8Array(await response.arrayBuffer()),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==asset.uri.slice(7))throw Error('素材字节与声明身份不符。');
    let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    const url='data:'+asset.mediaType+';base64,'+btoa(binary),image=new Image();image.src=url;await image.decode();
    if(!image.naturalWidth||!image.naturalHeight)throw Error('素材没有可读取的图像内容。');artifacts[asset.uri]={mediaType:asset.mediaType,url};
  }));}finally{controller.abort();}
  return {artifacts};
}

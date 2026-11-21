// Content artifacts and externally owned tasks. No domain or layout vocabulary.
import {escape} from './projection.mjs';
export function assertContentReachable(element){
  if(!element||element.closest('[inert]'))throw Error('Business content is not operable');
  for(let node=element;node;node=node.parentElement){
    const style=node.ownerDocument.defaultView.getComputedStyle(node);
    if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)throw Error('Business content is hidden');
  }
  if(!element.getClientRects().length&&!element.closest('details:not([open])'))throw Error('Business content has no reachable presentation');
}
export function resolveArtifact(asset,context={}){
  const resolved=context.artifacts?.[asset.uri];
  if(!resolved||resolved.mediaType!==asset.mediaType||typeof resolved.url!=='string')throw Error('Unresolved content artifact: '+asset.uri);
  if(!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(resolved.url)&&!/^https?:\/\//.test(resolved.url)&&!/^\/artifacts\/[a-f0-9]{64}$/.test(resolved.url))throw Error('Invalid artifact transport');
  return resolved.url;
}
export function renderResources(plan,kind,id,context={},types=['assets','actions']){
  const belongs=a=>a.subject[kind]===id&&(kind!=='record'||a.subject.collection===plan.collection.id);
  return (types.includes('assets')?(plan.assets??[]):[]).filter(belongs).map(a=>`<figure class="content-artifact" data-asset="${escape(a.id)}" data-artifact-uri="${escape(a.uri)}" data-media-type="${escape(a.mediaType)}" data-source="${escape(a.source)}"><img src="${escape(resolveArtifact(a,context))}" alt="${escape(a.description)}"><figcaption><strong data-artifact-label>${escape(a.label)}</strong><span data-artifact-description>${escape(a.description)}</span></figcaption></figure>`).join('')+(types.includes('actions')?(plan.actions??[]):[]).filter(belongs).map(a=>`<div class="external-handoff" data-handoff="${escape(a.id)}" data-source="${escape(a.source)}"><a href="${escape(a.target)}" data-handoff-purpose ${/^https?:/i.test(a.target)?'target="_blank" ':''}rel="noreferrer"><span data-handoff-label>${escape(a.purpose)}</span> <span aria-hidden="true">↗</span></a><p data-handoff-effect>${escape(a.effect.description)}</p></div>`).join('');
}
export function observeResources(root,context={}){
  const projection=root.matches('.projection')?root:root.querySelector('.projection'),owned=selector=>[...root.querySelectorAll(selector)].filter(el=>el.closest('.projection')===projection);
  for(const part of owned('[data-artifact-label],[data-artifact-description],[data-handoff-label],[data-handoff-effect]'))assertContentReachable(part);
  const owner=el=>{
    const container=el.closest('[data-semantic-owner]');if(!container)throw Error('Resource has no semantic owner');
    const kind=container.dataset.semanticOwner,id=container.dataset.semanticOwnerId;
    if(kind==='record'){
      const collection=container.dataset.semanticOwnerCollection;
      if(container.dataset.record!==id||container.closest('.projection')?.dataset.collectionId!==collection)throw Error('Resource owner disagrees with actual record');
      return {collection,record:id};
    }
    if(kind==='statement'&&container.querySelector('[data-story-statement],[data-statement]')?.getAttribute(container.querySelector('[data-story-statement]')?'data-story-statement':'data-statement')!==id)throw Error('Resource owner disagrees with visible statement');
    if(!['statement','task'].includes(kind)||!id)throw Error('Unsupported resource owner');
    return {[kind]:id};
  };
  const assets=owned('[data-asset]').map(el=>{
    const image=el.querySelector('img'),a={id:el.dataset.asset,subject:owner(el),label:el.querySelector('[data-artifact-label]')?.textContent,description:el.querySelector('[data-artifact-description]')?.textContent,uri:el.dataset.artifactUri,mediaType:el.dataset.mediaType,source:el.dataset.source};
    if(!image||image.getAttribute('src')!==resolveArtifact(a,context)||image.alt!==a.description||!image.complete||image.naturalWidth===0)throw Error('Visible content artifact mismatch or unavailable');
    assertContentReachable(image);
    return a;
  }).sort((a,b)=>a.id.localeCompare(b.id,'en'));
  const actions=owned('[data-handoff]').map(el=>{
    const anchor=el.querySelector('[data-handoff-purpose]');
    assertContentReachable(anchor);if(anchor.getAttribute('aria-disabled')==='true'||anchor.ownerDocument.defaultView.getComputedStyle(anchor).pointerEvents==='none')throw Error('External handoff is disabled');
    return {id:el.dataset.handoff,subject:owner(el),purpose:anchor?.querySelector('[data-handoff-label]')?.textContent,target:anchor?.getAttribute('href'),effect:{kind:'handoff',description:el.querySelector('[data-handoff-effect]')?.textContent},source:el.dataset.source};
  }).sort((a,b)=>a.id.localeCompare(b.id,'en'));
  return {...(assets.length?{assets}:{}),...(actions.length?{actions}:{})};
}

// Expected answer for the frozen candidate, re-derived from the frozen source DOM by structure only.
//
// The task under test: "show me the phones whose reference starting price is at or below X".
// This file contains NO product name, NO price figure and NO record id. Everything it returns comes
// out of source/dom-1440.html: one row per `class="product-wrap"` card, identified by the tail of the
// `product-title` href and priced by the number inside `class="price-origin"`.
//
// Two mistakes this extractor already made once and now guards against, both recorded in #1249:
//   1. matching only `<a>Text</a>` missed a title whose text sat in a nested <div>  -> 53 of 54 cards.
//   2. matching `(compare-)?price-origin` let the last catalogue card inherit the price shown by the
//      comparison swiper that follows it, inventing "a priced row the source never prices".
// So: match `class="product-title"` (any prefix) on an anchor, and `class="price-origin"` exactly.
const clean=text=>text.replace(/<[^>]*>/g,'').replace(/[\u2060\u200b\ufeff]/g,'').trim();

export function sourceRows(html){
  const rows=[];
  for(const card of html.split('class="product-wrap"').slice(1)){
    const anchor=card.match(/<a\b[^>]*class="product-title[^"]*"[^>]*>[\s\S]*?<\/a>/);
    if(!anchor)continue;
    const href=anchor[0].match(/href="([^"]*)"/),priceTag=card.match(/class="price-origin"[^>]*>([^<]*)</);
    const quotation=priceTag?clean(priceTag[1]):null,figure=quotation===null?null:quotation.match(/[￥¥]\s*([\d,]+)/);
    rows.push({id:href[1].replace(/\/+$/,'').split('/').pop(),price:figure?Number(figure[1].replace(/,/g,'')):null});
  }
  const ids=rows.map(row=>row.id);
  if(new Set(ids).size!==ids.length)throw Error('duplicate identity among frozen source cards: '+ids.filter((id,i)=>ids.indexOf(id)!==i).join(', '));
  if(!rows.length)throw Error('the frozen source DOM yielded no product cards; the extractor or the file is wrong');
  return rows;
}

export function expectedFor(rows,threshold){
  return rows.filter(row=>row.price!==null&&row.price<=threshold).map(row=>row.id).sort();
}

export const THRESHOLDS=[2000,3000,5000,10000];

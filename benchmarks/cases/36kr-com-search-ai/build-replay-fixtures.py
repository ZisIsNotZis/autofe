"""Freeze observed public result data for offline integration tests, not live-search claims."""
from pathlib import Path
from urllib.parse import urljoin
from datetime import datetime, timezone
import hashlib
import json
import shutil
import sys
ROOT=Path(__file__).resolve().parent
PROJECT=ROOT.parents[2]
BENCHMARK=ROOT.parent.parent
sys.path.insert(0,str(BENCHMARK))
from source_dom import Tree
target=ROOT/'fixtures';target.mkdir(exist_ok=True)
def digest(data): return hashlib.sha256(data).hexdigest()
def preserve(raw,suffix):
    name=digest(raw)+suffix
    file=target/name
    if file.exists(): assert file.read_bytes()==raw
    else: file.write_bytes(raw)
    return name
def write(name,value):
    raw=(json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()
    file=target/name
    # These named files are derived fixtures, not original observations. Raw
    # content-addressed observations above remain immutable and independently checked.
    assert file.parent==target and not name.startswith('.')
    file.write_bytes(raw)
    return {'file':name,'sha256':digest(raw)}

# The failed *later sorting step* does not erase the already captured successful
# first-page and continuation observations. Each original artifact is preserved.
probe=json.loads((PROJECT/'.cache/article-search-probe/probe.json').read_text(encoding='utf8'))
assert len(probe['steps'])>=2 and [s['operation'] for s in probe['steps'][:2]]==['search','next']
ai=[]
for step in probe['steps'][:2]:
    source=step['source'];raw=Path(source['artifact']).read_bytes()
    assert digest(raw)==source['sha256']
    metadata=json.loads(raw)
    assert metadata['term']=='人工智能' and metadata['ordering']=='relevance'
    original=preserve(raw,'.json');dom=(Path(source['artifact']).parent/metadata['document']['artifact']).read_bytes()
    assert digest(dom)==metadata['document']['sha256'];preserve(dom,'.html')
    ai.append({'items':metadata['items'],'reportedTotal':metadata['reportedTotal'],'moreOffered':metadata['moreOffered'],
               'source':{**source,'artifact':str((target/original).relative_to(PROJECT)).replace('\\','/')},'originalObservation':original})
assert not {r['id'] for r in ai[0]['items']} & {r['id'] for r in ai[1]['items']}

# Another original exemplar query: expose only its recorded corpus. Splitting
# this observed set into two test batches is a replay mechanism, not an assertion
# about the source's page API or the completeness of its external result set.
capture_path=BENCHMARK/'captures/36kr-com-search-viz/browser-2026-11-13T08-02-50-341Z/capture.json'
if not capture_path.exists():
    status=json.loads((BENCHMARK/'browser-source-status.json').read_text(encoding='utf8'))
    capture_path=BENCHMARK/next(e['evidence'] for e in status['entries'] if e['id']=='36kr-com/search-viz')
capture=json.loads(capture_path.read_text(encoding='utf8'));document=next(v['document'] for v in capture['views'] if v['width']==1440)
raw=(capture_path.parent/document['artifact']).read_bytes();assert digest(raw)==document['sha256'];preserve(raw,'.html')
tree=Tree();tree.feed(raw.decode('utf8'))
def has(n,token): return token in n.attrs.get('class','').split()
items=[]
for a in tree.root.descendants('a'):
    if not has(a,'article-item-title'):continue
    item=a
    while item is not None and not has(item,'kr-flow-article-item'):item=item.parent
    assert item is not None
    summary=next(n for n in item.descendants() if has(n,'article-item-description'))
    date=next(n for n in item.descendants() if has(n,'kr-flow-bar-time'))
    url=urljoin(capture['content']['url'],a.attrs['href'])
    items.append({'id':url.rstrip('/').split('/')[-1],'title':a.text(),'summary':summary.text(),'publishedLabel':date.text(),'url':url,'imageURL':None})
assert len(items)>=20
source={'url':capture['content']['url'],'sha256':document['sha256'],'retrievedAt':capture['at'],
        'artifact':str((target/(digest(raw)+'.html')).relative_to(PROJECT)).replace('\\','/'),
        'scope':'录制的原站结果快照，分批仅用于回放测试；不能据此称为实时检索或完整外部语料。'}
source_more=any(has(n,'kr-loading-more-button') and has(n,'show') for n in tree.root.descendants())
viz=[{'items':items[i:i+20],'reportedTotal':None,'moreOffered':source_more,'source':source} for i in range(0,len(items),20)]

empty_raw=(BENCHMARK/'captures/36kr-empty-probe/dom.html').read_bytes();empty_file=preserve(empty_raw,'.html')
tree=Tree();tree.feed(empty_raw.decode('utf8'));empty=next(n for n in tree.root.descendants() if has(n,'kr-search-nodata'))
empty_term='AutoFE-no-results-20261113-7f3b';assert empty_term in empty.text()
empty_at=datetime.fromtimestamp((BENCHMARK/'captures/36kr-empty-probe/dom.html').stat().st_mtime,timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
empty_page={'items':[],'reportedTotal':0,'moreOffered':False,'emptyMessage':empty.text(),
            'source':{'url':'https://36kr.com/search/articles/'+empty_term,'sha256':digest(empty_raw),'retrievedAt':empty_at,
                      'artifact':str((target/empty_file).relative_to(PROJECT)).replace('\\','/'),
                      'scope':'原生浏览器明确显示此检索词没有结果；时间依据该次保存文件的修改时间，未取得独立捕获时钟。'}}
index={'mode':'recorded','scope':'Frozen public observations for offline integration; unsupported inputs are rejected, never fabricated as empty.',
       'cases':[{'term':'人工智能','ordering':'relevance','batches':[write('ai-'+str(i+1)+'.json',p) for i,p in enumerate(ai)]},
                {'term':'数据可视化','ordering':'relevance','batches':[write('viz-'+str(i+1)+'.json',p) for i,p in enumerate(viz)]},
                {'term':empty_term,'ordering':'relevance','batches':[write('explicit-empty.json',empty_page)]}]}
write('index.json',index)
print(json.dumps({'ok':True,'cases':len(index['cases']),'observedAI':sum(len(p['items']) for p in ai),'observedVisualization':len(items)}))

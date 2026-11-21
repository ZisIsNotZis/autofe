"""Extract frozen official guidance independently of the curated reference model."""
from pathlib import Path
from urllib.parse import urljoin
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0,str(BENCHMARK))
from source_dom import Tree, Node
definition = json.loads((ROOT/'case.json').read_text(encoding='utf8'))
capture = json.loads((BENCHMARK/definition['source']['capture']).read_text(encoding='utf8'))
document = next(v['document'] for v in capture['views'] if v['width']==1440)
raw = (BENCHMARK/Path(definition['source']['capture']).parent/document['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == document['sha256']
tree=Tree();tree.feed(raw.decode('utf8'))
main=next(tree.root.descendants('main'))
body=next(n for n in main.descendants() if 'gem-c-govspeak' in n.attrs.get('class','').split())
sections=[{'heading':'Local registration and certificates','blocks':[]}]
for node in [n for n in body.children if isinstance(n,Node)]:
    if node.tag in ('h2','h3'): sections.append({'heading':node.text(),'blocks':[]})
    elif node.text(): sections[-1]['blocks'].append({'tag':node.tag,'text':node.text(),
        **({'items':[item.text() for item in node.children if isinstance(item,Node) and item.tag=='li']} if node.tag in ('ul','ol') else {})})
links=[{'label':a.text(),'target':urljoin(capture['content']['url'],a.attrs['href'])} for a in body.descendants('a') if a.attrs.get('href')]
assert len(sections)==6
assert any(a['target']=='https://register-a-birth-abroad.service.gov.uk/' for a in links)
assert any(a['target']=='mailto:Overseas.RegistrationUnit@fcdo.gov.uk' for a in links)
report={'sourceDocumentSHA256':document['sha256'],'url':capture['content']['url'],'title':next(main.descendants('h1')).text(),
        'sections':sections,'links':links,'completeGuidanceText':body.text(),
        'scope':'All current main guidance blocks; navigation, survey and global service directories are not the registration task.'}
(ROOT/'source-oracle.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'ok':True,'sections':len(sections),'links':len(links)}))

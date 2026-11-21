"""Preserve explicitly registered public raster assets verbatim, with provenance."""
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, ProxyHandler
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
import argparse
import hashlib
import json

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('case')
parser.add_argument('--proxy')
args = parser.parse_args()
case = (ROOT/'cases'/args.case).resolve()
assert case.parent == (ROOT/'cases').resolve() and case.is_dir()
requests = json.loads((case/'asset-requests.json').read_text(encoding='utf8'))
assert len({r['id'] for r in requests}) == len(requests)
prior = json.loads((case/'artifacts.json').read_text(encoding='utf8')) if (case/'artifacts.json').exists() else []
def fetch(item):
    url = urlsplit(item['url'])
    assert url.scheme in ('https','http') and not url.username and not url.password
    opener = build_opener(ProxyHandler({'https':args.proxy,'http':args.proxy})) if args.proxy else build_opener()
    request = Request(item['url'],headers={'User-Agent':'Mozilla/5.0','Referer':item['referer'],'Accept':'image/webp,image/png,image/jpeg'})
    with opener.open(request,timeout=25) as response:
        body = response.read(8*1024*1024+1)
        assert response.status == 200 and len(body) <= 8*1024*1024
        if body.startswith(b'\x89PNG\r\n\x1a\n'): media_type,extension = 'image/png','png'
        elif body.startswith(b'\xff\xd8\xff'): media_type,extension = 'image/jpeg','jpg'
        elif body[:4] == b'RIFF' and body[8:12] == b'WEBP': media_type,extension = 'image/webp','webp'
        else: raise ValueError('Unsupported original raster bytes: '+item['id'])
        digest = hashlib.sha256(body).hexdigest()
        target = ROOT/'artifacts'/(digest+'.'+extension)
        target.parent.mkdir(parents=True,exist_ok=True)
        if target.exists(): assert target.read_bytes() == body
        else: target.write_bytes(body)
        old = next((p for p in prior if p['id']==item['id'] and p['uri']=='sha256:'+digest),{})
        return {**item,'sourceURL':item['url'],'responseURL':response.url,'mediaType':media_type,'uri':'sha256:'+digest,
                'bytes':len(body),'artifact':target.relative_to(ROOT).as_posix(),
                'at':datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),
                'visualInspection':old.get('visualInspection','pending')}
with ThreadPoolExecutor(max_workers=4) as pool:
    assets = list(pool.map(fetch,requests))
(case/'artifacts.json').write_text(json.dumps(assets,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'ok':True,'assets':len(assets),'pending':sum(a['visualInspection']=='pending' for a in assets)}))

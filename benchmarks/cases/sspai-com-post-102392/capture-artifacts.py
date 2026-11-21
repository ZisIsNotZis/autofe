"""Preserve the four source images verbatim; visual inspection is a separate step."""
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler
from datetime import datetime, timezone
import argparse
import hashlib
import json

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--proxy')
args = parser.parse_args()
oracle = json.loads((ROOT / 'source-oracle.json').read_text(encoding='utf8'))
opener = build_opener(ProxyHandler({'https':args.proxy,'http':args.proxy})) if args.proxy else build_opener()
assets = []
for method_index, method in enumerate(oracle['methods']):
    for image_index, image in enumerate(method['images']):
        request = Request(image['url'], headers={'Referer':'https://sspai.com/post/102392','User-Agent':'Mozilla/5.0','Accept':'image/webp,image/png,image/jpeg'})
        with opener.open(request, timeout=30) as response:
            body = response.read(8*1024*1024+1)
            assert response.status == 200 and len(body) <= 8*1024*1024
            if body.startswith(b'\x89PNG\r\n\x1a\n'): media_type, extension = 'image/png', 'png'
            elif body.startswith(b'\xff\xd8\xff'): media_type, extension = 'image/jpeg', 'jpg'
            elif body[:4] == b'RIFF' and body[8:12] == b'WEBP': media_type, extension = 'image/webp', 'webp'
            else: raise ValueError('Unsupported source image bytes')
            digest = hashlib.sha256(body).hexdigest()
            file = BENCHMARK / 'artifacts' / (digest+'.'+extension)
            if file.exists(): assert file.read_bytes() == body
            else: file.write_bytes(body)
            assets.append({'id':'method-'+str(method_index+1)+'-image-'+str(image_index+1),
                           'method':method['heading'], 'purpose':'syntax' if image_index == 0 else 'result',
                           'uri':'sha256:'+digest, 'mediaType':media_type, 'bytes':len(body),
                           'sourceURL':image['url'], 'responseURL':response.url,
                           'at':datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),
                           'caption':image['caption'], 'sourceDocumentSHA256':oracle['sourceDocumentSHA256'],
                           'artifact':str(file.relative_to(BENCHMARK)).replace('\\','/'), 'visualInspection':'pending'})
target = ROOT / 'artifacts.json'
if target.exists():
    prior = json.loads(target.read_text(encoding='utf8'))
    for asset in assets:
        old = next((a for a in prior if a['id'] == asset['id'] and a['uri'] == asset['uri']), None)
        if old: asset['visualInspection'] = old['visualInspection']
target.write_text(json.dumps(assets, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'ok':True, 'assets':len(assets), 'pending':sum(a['visualInspection']=='pending' for a in assets)}))

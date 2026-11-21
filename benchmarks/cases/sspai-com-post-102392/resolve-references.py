"""Verify the official URLs already encoded in the article's redirect links."""
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError
from datetime import datetime, timezone
import argparse
import hashlib
import json

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--proxy')
args = parser.parse_args()
oracle = json.loads((ROOT / 'source-oracle.json').read_text(encoding='utf8'))
opener = build_opener(ProxyHandler({'http':args.proxy,'https':args.proxy})) if args.proxy else build_opener()
directory = ROOT / 'reference-responses'; directory.mkdir(exist_ok=True)
reports = []
for link in oracle['links']:
    if link['label'] != 'VLOOK 简介' and '参考手册' not in link['label']: continue
    chain, current = [link['target']], link['target']
    for _ in range(6):
        parsed = urlparse(current)
        if parsed.hostname not in ('sspai.com','link.zhihu.com'): break
        target = parse_qs(parsed.query).get('target', [])
        if not target: break
        current = target[0]; chain.append(current)
    assert urlparse(current).scheme == 'https' and urlparse(current).hostname == 'madmaxchow.github.io', 'Inspect unexpected reference ownership'
    report = {'label':link['label'], 'observedTarget':link['target'], 'publishedTargetChain':chain,
              'requestedURL':current, 'at':datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'), 'verified':False}
    try:
        request = Request(current, headers={'User-Agent':'Mozilla/5.0','Accept':'text/html'})
        try: response = opener.open(request, timeout=30)
        except HTTPError as error: response = error
        with response:
            body = response.read(6*1024*1024+1)
            assert len(body) <= 6*1024*1024
            digest = hashlib.sha256(body).hexdigest(); file = directory / (digest+'.html')
            if file.exists(): assert file.read_bytes() == body
            else: file.write_bytes(body)
            report.update(status=response.status, finalURL=response.url, sha256=digest,
                          artifact=str(file.relative_to(ROOT)).replace('\\','/'), bytes=len(body),
                          verified=200 <= response.status < 300)
    except Exception as error: report['error'] = str(error)
    reports.append(report)
(ROOT / 'resolved-references.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'references':len(reports), 'verified':sum(r['verified'] for r in reports),
                  'results':[{k:r[k] for k in ('label','requestedURL','status','finalURL','error') if k in r} for r in reports]},ensure_ascii=True))

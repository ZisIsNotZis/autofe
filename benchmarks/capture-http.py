"""Acquire source bytes for the entire original inventory; never a website pass.

Browser-dependent content and source changes remain explicit inspection needs.
Existing captures are append-only. --proxy is a per-run transport option.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError
from urllib.parse import urlparse
import argparse
import hashlib
import json
import threading
import time

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--proxy')
parser.add_argument('--id', action='append', dest='ids')
args = parser.parse_args()
inventory = json.loads((ROOT / 'inventory.json').read_text(encoding='utf8'))
entries = [e for e in inventory['entries'] if not args.ids or e['id'] in args.ids]
if args.ids and set(args.ids) != {e['id'] for e in entries}:
    raise ValueError('Use exact registered inventory identifiers')
at = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
stamp = at.replace(':', '-').replace('.', '-')
locks = {urlparse(e['url']).hostname: threading.Lock() for e in entries}

def capture(entry):
    parsed = urlparse(entry['url'])
    if parsed.scheme not in ('http', 'https') or parsed.username or parsed.password:
        raise ValueError('Invalid public source URL')
    directory = ROOT / 'captures' / 'http' / entry['id'] / stamp
    directory.mkdir(parents=True, exist_ok=False)
    report = {'id': entry['id'], 'requestedURL': entry['url'], 'at': at,
              'websitePassed': False, 'scope': 'HTTP source bytes only; not browser or task validation.'}
    with locks[parsed.hostname]:
        try:
            opener = build_opener(ProxyHandler({'http': args.proxy, 'https': args.proxy})) if args.proxy else build_opener()
            request = Request(entry['url'], headers={'User-Agent': 'Mozilla/5.0 AutoFE-public-source-review/0.9', 'Accept': 'text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.1'})
            try:
                response = opener.open(request, timeout=25)
            except HTTPError as error:
                response = error
            with response:
                # Do not silently record truncated evidence as complete source bytes.
                body = response.read(12 * 1024 * 1024 + 1)
                if len(body) > 12 * 1024 * 1024:
                    raise ValueError('Source exceeds bounded capture size')
                report.update(status=response.status, finalURL=response.url,
                              contentType=response.headers.get('Content-Type'),
                              bytes=len(body), sha256=hashlib.sha256(body).hexdigest(), artifact='response.bin')
            (directory / 'response.bin').write_bytes(body)
            report['statusClass'] = 'response-needs-inspection' if 200 <= report['status'] < 300 else 'http-failure'
        except Exception as error:
            report.update(statusClass='transport-failure', error=str(error))
        finally:
            time.sleep(0.5)
    (directory / 'response.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    summary = {k: report[k] for k in ('id', 'statusClass', 'status', 'bytes', 'error') if k in report}
    summary['evidence'] = str((directory / 'response.json').relative_to(ROOT)).replace('\\', '/')
    print(json.dumps(summary, ensure_ascii=True), flush=True)
    return summary

with ThreadPoolExecutor(max_workers=4) as executor:
    results = list(executor.map(capture, entries))
index = {'at': at, 'websitePassed': False, 'scope': 'Current HTTP availability for original registered URLs; 200 does not prove meaningful content.', 'entries': results}
target = ROOT / 'captures' / 'http' / ('index-' + stamp + '.json')
target.write_text(json.dumps(index, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'index': str(target.relative_to(ROOT)).replace('\\', '/'), 'count': len(results), 'websitePassed': False}))

#!/usr/bin/env python3
"""给 english_core.json 里要读出来的英语生成真人感 MP3。
  python3 scripts/english_core/audio.py --out /tmp/english_core_audio            # 只在本机生成
  python3 scripts/english_core/audio.py --out /tmp/english_core_audio --limit 5  # 先试 5 条
已经上传过的（在 english_core_audio.json 里）不重做。生成后先抽听，再测容量、报给家长、上传。
  python3 scripts/english_core/audio.py --out /tmp/english_core_audio --publish  # 上传并核对网址以后，才更新录音清单
没上传就更新清单，网站会去放不存在的录音，结果没有声音。文件名由文字算出，改了文字才会重做。"""
import argparse
import hashlib
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VOICE, RATE = 'en-GB-SoniaNeural', '-12%'
ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--limit', type=int, default=0)
ap.add_argument('--root', default=str(ROOT))
ap.add_argument('--publish', action='store_true')
a = ap.parse_args()
banks = Path(a.root) / 'frontend/public/question_banks'
bank = json.loads((banks / 'english_core.json').read_text('utf-8'))
texts = [t for w in bank['words'] for t in (w['en'], w['ex'])]
for q in bank['items'] + bank['placement']:
    texts += [q.get('listen'), (q.get('followUp') or {}).get('listen')]
texts = list(dict.fromkeys(t for t in texts if t))
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
listing = banks / 'english_core_audio.json'
uploaded = json.loads(listing.read_text('utf-8')) if listing.exists() else {}
index = {x: hashlib.md5(f'{VOICE}|{RATE}|{x}'.encode()).hexdigest()[:16] + '.mp3' for x in texts}
todo = [x for x in texts if uploaded.get(x) != index[x]][: a.limit or None]


def make(x):
    f = out / index[x]
    if f.exists() and f.stat().st_size >= 1000:
        return 0
    if a.publish:
        raise SystemExit(f'还没有生成：{x}')
    # 语音服务偶尔断一下，多试两次
    for left in (2, 1, 0):
        r = subprocess.run(['edge-tts', '--voice', VOICE, f'--rate={RATE}', '--text', x, '--write-media', str(f)], capture_output=True)
        if r.returncode == 0:
            break
        f.unlink(missing_ok=True)
        if not left:
            raise SystemExit(f'生成失败：{x}\n{r.stderr.decode()[-300:]}')
    if f.stat().st_size < 1000:
        raise SystemExit(f'生成失败：{x}')
    return 1


with ThreadPoolExecutor(4) as pool:
    made = sum(pool.map(make, todo))
if a.publish:
    listing.write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), 'utf-8')
size = sum((out / index[x]).stat().st_size for x in todo) / 1e6
print(f'一共 {len(index)} 条，还没上传 {len(todo)} 条（这次新生成 {made} 条），{size:.2f} MB，目录 {out}')

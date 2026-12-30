#!/usr/bin/env python3
"""给 english_core.json 里要读出来的英语生成真人感 MP3。
  python3 scripts/english_core/audio.py --out /tmp/english_core_audio            # 只在本机生成
  python3 scripts/english_core/audio.py --out /tmp/english_core_audio --limit 5  # 先试 5 条
生成后先抽听，再按规划里的步骤测容量、上传。文件名由文字算出，改了文字才会重做。"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VOICE, RATE = 'en-GB-SoniaNeural', '-12%'
ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--limit', type=int, default=0)
ap.add_argument('--root', default=str(ROOT))
a = ap.parse_args()
banks = Path(a.root) / 'frontend/public/question_banks'
bank = json.loads((banks / 'english_core.json').read_text('utf-8'))
texts = [t for w in bank['words'] for t in (w['en'], w['ex'])]
for q in bank['items'] + bank['placement']:
    texts += [q.get('listen'), (q.get('followUp') or {}).get('listen')]
texts = list(dict.fromkeys(t for t in texts if t))
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
index, made = {}, 0
for t in texts[: a.limit or None]:
    name = hashlib.md5(f'{VOICE}|{RATE}|{t}'.encode()).hexdigest()[:16] + '.mp3'
    f = out / name
    if not f.exists() or f.stat().st_size < 1000:
        subprocess.run(['edge-tts', '--voice', VOICE, f'--rate={RATE}', '--text', t, '--write-media', str(f)], check=True, capture_output=True)
        made += 1
    if f.stat().st_size < 1000:
        raise SystemExit(f'生成失败：{t}')
    index[t] = name
if not a.limit:
    (banks / 'english_core_audio.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')), 'utf-8')
size = sum((out / n).stat().st_size for n in index.values()) / 1e6
print(f'{len(index)} 条，新生成 {made} 条，共 {size:.1f} MB，目录 {out}')

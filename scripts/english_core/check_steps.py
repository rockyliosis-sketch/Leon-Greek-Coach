#!/usr/bin/env python3
"""讲解里引用的英语原句（4 个词以上）必须真的在题目里，防止改了题忘了改讲解。"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
bank = json.loads((ROOT / 'frontend/public/question_banks/english_core.json').read_text('utf-8'))
norm = lambda s: re.sub(r'[^a-z0-9]+', ' ', s.lower().replace("'", '')).strip()
bad = 0
for q in bank['items']:
    if q['kind'] not in ('listen', 'read', 'pattern'):
        continue
    for tag, face, step in (('', q, q['explanation']['stepByStepZh']), ('（变式）', q['followUp'], q['followUp']['explanationZh'])):
        text = norm(' '.join([face.get('listen', ''), face['promptEl'], *face['options']]))
        filled = norm(face['promptEl'].replace('____', face['expectedAnswer']))
        for part in re.findall(r"[A-Za-z][A-Za-z0-9 ,.'!?’-]+", step):
            if len(part.split()) >= 4 and norm(part) not in text and norm(part) not in filled:
                bad += 1
                print(f"{q['id']}{tag}：{part.strip()}")
print(f'共 {bad} 处')
sys.exit(1 if bad else 0)

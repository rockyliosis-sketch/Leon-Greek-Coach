#!/usr/bin/env python3
"""把练习册数学图解编成 frontend/public/question_banks/visuals/<书>.json。

每小节一个文件（UNIT + ITEMS）。同一题按「题干|答案」的指纹认，题目改过、图解没跟着改，
网页就不会配错图。改完跑 node scripts/tests/test_workbook_visuals.mjs。
"""
import importlib
import json
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
BANKS = HERE.parents[1] / 'frontend/public/question_banks'


def fingerprint(text):
    """和 frontend/src/lib/remedy.ts 的 hashStr 一致（按 UTF-16 逐个算）"""
    h = 0x811C9DC5
    raw = text.encode('utf-16-le')
    for i in range(0, len(raw), 2):
        h = ((h ^ int.from_bytes(raw[i:i + 2], 'little')) * 16777619) & 0xFFFFFFFF
    return str(h)


def visual(v):
    d, steps, extra = v[:3]
    o = list(range(len(steps)))
    if len(v) > 3:
        for i in v[3]:
            o[i] = min(v[3])
    return {'d': d, 's': [list(s) for s in steps], 'x': extra, 'o': o}


questions = {}
for f in sorted(BANKS.glob('*.json')):
    for q in json.loads(f.read_text('utf-8')).get('questions', []):
        questions[q['id']] = q

retired = set(json.loads((BANKS / 'challenge_l4.json').read_text('utf-8'))['retired'])  # 已经不出的题不用做
out = defaultdict(dict)
for f in sorted(HERE.glob('g*_u*.py')):
    mod = importlib.import_module(f.stem)
    want = {i for i in questions if i.startswith(mod.UNIT + '-') and i not in retired}
    got = {f'{mod.UNIT}-{k}' for k in mod.ITEMS}
    assert want == got, f'{f.name} 缺 {sorted(want - got)}，多 {sorted(got - want)}'
    for key, (main, follow) in mod.ITEMS.items():
        q = questions[f'{mod.UNIT}-{key}']
        marks = [fingerprint(f"{x['promptEl']}|{x['expectedAnswer']}") for x in (q, q['followUp'])]
        assert marks[0] != marks[1], q['id']
        out[q['bookId']][q['id']] = {marks[0]: visual(main), marks[1]: visual(follow)}

(BANKS / 'visuals').mkdir(exist_ok=True)
for book, data in out.items():
    (BANKS / 'visuals' / f'{book}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf-8')
    print(book, len(data), '题', len(data) * 2, '份图解')

#!/usr/bin/env python3
"""把 items.py、items_rest.py（合起来覆盖整本课本 10 个单元）编成 frontend/public/question_banks/english_sync.json，并逐条检查。原英语题库不改动。"""
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import items  # noqa: E402
import items_rest  # noqa: E402

LISTEN, READ, WRITE = (getattr(items, k) + getattr(items_rest, k) for k in ('LISTEN', 'READ', 'WRITE'))

BOOK = json.loads((HERE.parents[1] / 'frontend/public/question_banks/g4-agglika.json').read_text('utf-8'))['questions']
PAGES = {}
for u in range(1, 11):
    for i, pg in enumerate(sorted({(q['fromPage'], q['toPage']) for q in BOOK if q['unit'] == u})):
        PAGES[f'{u}.{i + 1}'] = pg
errors, out = [], []


def face(seed, el, zh, opts):
    ans = opts[0]
    if len(opts) != 4 or len({o.lower() for o in opts}) != 4:
        errors.append(f'{seed}: 选项必须是 4 个不同的')
    if len(ans) - max(map(len, opts[1:])) > 5:
        errors.append(f'{seed}: 正确项明显最长')
    mixed = sorted(opts, key=lambda o: hashlib.md5(f'{seed}|{o}'.encode()).hexdigest())
    return dict(qType='choice', promptEl=el, promptZh=zh, options=mixed, answerIndex=mixed.index(ans),
                expectedAnswer=ans, acceptableAnswers=[ans])


def head(kind, sec, topic, n):
    a, b = PAGES[sec]
    return dict(id=f'en-{kind}-{sec.replace(".", "_")}-{n}', kind=kind, sec=sec, subject='agglika', grade=4, tier='extension',
                bookId='g4-agglika', fromPage=a, toPage=b, conceptSlug=f'en-{kind}', topicZh=topic)


count = Counter()
for kind, rows in (('listen', LISTEN), ('read', READ)):
    for sec, topic, src, q, zh, opts, rule, step, trap, terms, fu in rows:
        count[kind, sec] += 1
        h = head(kind, sec, topic, count[kind, sec])
        fsrc, fq, fzh, fopts, fstep = fu
        if kind == 'listen':
            main = {**face(h['id'], q, zh, opts), 'listen': src}
            follow = {**face(h['id'] + 'f', fq, fzh, fopts), 'listen': fsrc}
        else:
            main = face(h['id'], f'{src}\n\n{q}', zh, opts)
            follow = face(h['id'] + 'f', f'{fsrc}\n\n{fq}', fzh, fopts)
            for s in (src, fsrc):
                if not 15 <= len(s.split()) <= 60:
                    errors.append(f'{h["id"]}: 短文长度 {len(s.split())} 词')
        if opts[0].lower() in trap.lower():
            errors.append(f'{h["id"]}: 提示里带出了答案')
        if re.search(r'[A-D]\s*项|选\s*[A-D]', rule + step + trap + fstep):
            errors.append(f'{h["id"]}: 讲解里不许写选项字母')
        if len(terms) < 3:
            errors.append(f'{h["id"]}: 关键词要 3 个')
        out.append({**h, **main, 'keyTerms': [dict(el=e, zh=z) for e, z in terms],
                    'explanation': dict(coreRuleZh=rule, stepByStepZh=step, trapTipZh=trap),
                    'followUp': {**follow, 'explanationZh': fstep}})
for sec, topic, el, zh, must, sample, helps in WRITE:
    count['write', sec] += 1
    out.append({**head('write', sec, topic, count['write', sec]), 'qType': 'short_en', 'promptEl': el, 'promptZh': zh,
                'options': [], 'answerIndex': -1, 'expectedAnswer': sample, 'acceptableAnswers': [sample],
                'mustZh': must, 'helpWords': helps, 'explanation': dict(coreRuleZh=must, stepByStepZh='', trapTipZh='')})

for sec in PAGES:
    for kind, need in (('listen', 4), ('read', 2), ('write', 3)):
        if count[kind, sec] < need:
            errors.append(f'{sec} {kind} 只有 {count[kind, sec]} 道')
if len({q['id'] for q in out}) != len(out):
    errors.append('题号重复')
if errors:
    print('\n'.join(errors))
    sys.exit(1)
dst = HERE.parents[1] / 'frontend/public/question_banks/english_sync.json'
dst.write_text(json.dumps(dict(questions=out), ensure_ascii=False, separators=(',', ':')), 'utf-8')
pos = Counter(q['answerIndex'] for q in out if q['qType'] == 'choice')
print(f'{len(out)} 道，正确项位置分布 {dict(pos)}，{dst.stat().st_size // 1024} KB')

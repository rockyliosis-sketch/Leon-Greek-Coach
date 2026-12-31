#!/usr/bin/env python3
"""列出每周内容里孩子还没学过的词，要逐个处理：优先换成学过的词，换不掉才写进 terms；人名、地名加进 SMALL。
  python3 scripts/english_core/check_words.py        # 全部周
  python3 scripts/english_core/check_words.py 2 3    # 只看第 2、3 周
没学过 = 不在下面的小词表，不是当天或以前的新词，也没写进这道题的 terms。
例句旁边有中文，允许带 1 个生词；跟读、写句的英文要求旁边也有中文，不查。
有一处没处理就返回失败。"""
import json
import re
import sys
from pathlib import Path

SMALL = set("""a an the and but or is are am be i you he she it we they my your his her our their me him them us
this that these those what where who how when many in on at to of for with do does don't doesn't not no yes
have has got can can't isn't aren't there here one two three four five six seven eight nine ten hello hi
did see then about english let's oh eva zig coco mei london england leon sam nikos maria anna peter sofia mr ok greece athens china italy africa""".split())
IRREGULAR = {'men': 'man', 'women': 'woman', 'children': 'child', 'people': 'person', 'leaves': 'leaf', 'teeth': 'tooth'}
only = {int(x) for x in sys.argv[1:]}


def tokens(text):
    # 单个字母是在教字母，不算生词
    return [t for t in re.findall(r"[a-z]+(?:'[a-z]+)?", text.lower().replace('’', "'")) if len(t) > 1]


def known(word, pool):
    base = re.sub(r"'s$", '', word)
    forms = {word, base}
    for end in ('s', 'es', 'ing'):
        if base.endswith(end):
            forms |= {base[: -len(end)], base[: -len(end)] + 'e'}
    if base.endswith("n't"):
        forms.add(base[:-3])
    if base.endswith('ies'):
        forms.add(base[:-3] + 'y')
    if re.search(r'([a-z])\1ing$', base):  # running → run
        forms.add(base[:-4])
    # 过去式第 19 周教，比较级第 21 周教；在那以前不要用
    for end in ('ed', 'er', 'est'):
        if base.endswith(end) and len(base) > len(end) + 2:
            stem = base[: -len(end)]
            forms |= {stem, stem + 'e', stem[:-1] if stem[-1] == stem[-2] else stem, stem[:-1] + 'y' if stem[-1] == 'i' else stem}
    forms |= {IRREGULAR[base]} if base in IRREGULAR else set()
    return bool(forms & pool)


learned, total = set(SMALL), 0
for path in sorted((Path(__file__).resolve().parent / 'weeks').glob('w*.json')):
    week = json.loads(path.read_text('utf-8'))
    show = not only or week['week'] in only
    for day in range(1, 6):
        for w in (x for x in week['words'] if x['day'] == day):
            learned |= set(tokens(w['en']))
        rows = [(f"例句 {w['en']}", w['ex'], set()) for w in week['words'] if w['day'] == day]
        for q in (x for x in week['items'] if x['day'] == day):
            terms = set(tokens(' '.join(a for a, _ in q.get('terms', []))))
            for tag, f in (('', q), ('（变式）', q.get('followUp') or {})):
                text = ' '.join([f.get('listen', ''), '' if q['kind'] in ('speak', 'write') else f.get('promptEl', ''), f.get('answer', ''), *f.get('options', []), *f.get('help', [])])
                rows.append((f"{q['kind']} {q['topicZh']}{tag}", text, terms))
        for name, text, terms in rows:
            new = [t for t in dict.fromkeys(tokens(text)) if not known(t, learned | terms)]
            if show and len(new) > (1 if name.startswith('例句') else 0):
                total += len(new)
                print(f"第 {week['week']} 周第 {day} 课 · {name}：{', '.join(new)}")
print(f'共 {total} 处')
sys.exit(1 if total else 0)

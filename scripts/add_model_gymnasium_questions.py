#!/usr/bin/env python3
"""把新写的启蒙题和数学图解写进题库（可重复运行，按题号更新）。

顺序：build_*（旧题，一般不用再跑）→ revise_model_gymnasium_bank_2026_12.py → 本脚本。
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from model_gym_new_greek import GREEK  # noqa: E402
from model_gym_new_math import G3, G4  # noqa: E402
from model_gym_visuals import NEW, OLD  # noqa: E402

DATA = os.path.join(HERE, '..', 'frontend', 'src', 'data')
BLANK = re.compile(r'\[\[([^\]|]*)[^\]]*\]\]')

# 两步谁先谁后都行的题（步骤下标）
TIES = {k: [(0, 1)] for k in '''g3_014 g3_025 g3_026 g3_027 g3_033 g3_039 g3_044 g3_047 g3_048 g3_054 g4_001 g4_002 g4_003 g4_004
 g4_010 g4_034 g4_037 g4_040 g4_043 g4_044 g4_047 g4_055 g4_059 g4_062x g4_066 g4_069 g4_071 g4_076 g4_081 g4_083 g4_084 g4_087 g4_090 g3_064'''.split()}
TIES['g4_011'] = [(0, 1, 2)]
TIES['g4_053'] = [(1, 2)]

TERMS = [('περισσεύουν', 'περισσεύουν', '剩下'), ('ρέστα', 'τα ρέστα', '找回的钱'), ('διπλάσι', 'διπλάσιος', '两倍的'), ('τριπλάσι', 'τριπλάσιος', '三倍的'),
         ('το λιγότερο', 'το λιγότερο', '至少'), ('φράχτη', 'ο φράχτης', '围栏'), ('περίμετρο', 'η περίμετρος', '周长'), ('ψηφί', 'το ψηφίο', '数字'),
         ('λιγότερ', 'λιγότερος', '更少的'), ('περισσότερ', 'περισσότερος', '更多的'), ('ζυγίζ', 'ζυγίζω', '重（多少）'), ('άδειο', 'άδειος', '空的'),
         ('άδειες', 'άδειος', '空的'), ('ανάμεσα', 'ανάμεσα', '在……中间'), ('κομμάτ', 'το κομμάτι', '一块、一段'), ('σειρές', 'η σειρά', '排'),
         ('αποταμιεύει', 'αποταμιεύω', '存钱'), ('σκεπάζει', 'σκεπάζω', '盖住'), ('κοντ', 'κοντά / κοντός', '近 / 矮'), ('συνολικά', 'συνολικά', '一共'),
         ('το καθένα', 'το καθένα', '每一个'), ('στη μέση', 'στη μέση', '在正中间'), ('δεκάδες', 'η δεκάδα', '十'), ('επιβάτες', 'ο επιβάτης', '乘客')]


def visual(key, v):
    d, steps, extra = v
    o = list(range(len(steps)))
    for tie in TIES.get(key, []):
        for i in tie:
            o[i] = tie[0]
    return {'d': d, 's': [list(s) for s in steps], 'x': extra, 'o': o}


def step_text(v):
    return [f'{a}：{BLANK.sub(lambda m: m.group(1), b)}' for a, b in v[1]]


def number(s):
    return float(re.sub(r'[^\d,]', '', s).replace(',', '.'))


def place(options, i):
    """正确项轮流放在不同位置，每次运行都一样"""
    at = (2, 0, 3, 1)[i % 4]
    out = options[1:]
    out.insert(at, options[0])
    assert len(set(out)) == 4, options
    return out, at


def follow(el, zh, options, i, why):
    opts, at = place(options, i)
    return dict(qType='choice', promptEl=el, promptZh=zh, options=opts, answerIndex=at, expectedAnswer=options[0], acceptableAnswers=[options[0]], explanationZh=why)


def checked(q):
    """答案由验算式独立算出，必须等于正确项"""
    el, zh, options, calc, steps = q
    got = calc()
    ok = got == options[0] if isinstance(got, str) else abs(got - number(options[0])) < 1e-6
    assert ok, (el, got, options[0])
    for s in steps:  # 讲解里的每个算式也要对
        for l, r in re.findall(r'(?<![\d,:/])([(\d][\d,\s()+\-×÷]*[+\-×÷][\d,\s()+\-×÷]*) = ([\d,]*\d)(?![/\d:])', s):
            left = eval(re.sub(r'(\d),(\d)', r'\1.\2', l).replace('×', '*').replace('÷', '/'))
            assert abs(left - float(r.replace(',', '.'))) < 1e-6, s
    return q


def math_rows():
    for grade, rows in ((4, G4), (3, G3)):
        for i, (key, pages, topic, tier, main, fu, trap, wrong, take) in enumerate(rows):
            el, zh, options, _, _ = checked(main)
            fel, fzh, foptions, _, _ = checked(fu)
            opts, at = place(options, i)
            vm, vf = NEW[key]
            f = follow(fel, fzh, foptions, i + 1, '\n'.join(step_text(vf)))
            f['visual'] = visual(key, vf)
            yield dict(id=f'mg_math_{key}', subject='math', grade=grade, bookId=f'g{grade}-math', pageRange=list(pages),
                       unitTitle='Μαθηματικά ' + ('Δ΄' if grade == 4 else 'Γ΄') + ' · Προβλήματα', topic=topic, tier=tier, greekStem=el, zhStem=zh,
                       keyTerms=[dict(el=a, zh=b) for k, a, b in TERMS if k in el][:3], options=opts, answerIndex=at, svgDiagram='',
                       explanation=dict(zhBreakdown=zh, trapWarning=trap, stepByStep=step_text(vm), wrongOptionsNote=wrong, takeaway=take),
                       followUp=f, visual=visual(key, vm))


def greek_rows():
    for i, (n, grade, book, pages, unit, topic, tier, main, fu, trap, wrong, take, terms) in enumerate(GREEK):
        el, zh, options, why = main
        opts, at = place(options, i)
        yield dict(id=f'mg_gr_{n}', subject='greek', grade=grade, bookId=book, pageRange=list(pages),
                   unitTitle='Γλώσσα ' + ('Δ΄' if grade == 4 else 'Γ΄') + f' · {unit}', topic=topic, tier=tier, greekStem=el, zhStem=zh,
                   keyTerms=[dict(el=a, zh=b) for a, b in terms], options=opts, answerIndex=at, svgDiagram='',
                   explanation=dict(zhBreakdown=zh, trapWarning=trap, stepByStep=[why], wrongOptionsNote=wrong, takeaway=take),
                   followUp=follow(fu[0], fu[1], fu[2], i + 1, fu[3]))


def merge(name, rows):
    path = os.path.join(DATA, f'model_gymnasium_{name}.json')
    bank = json.load(open(path, encoding='utf-8'))
    new = {q['id']: q for q in rows}
    bank = [q for q in bank if q['id'] not in new]
    if name == 'math':
        for q in bank:
            v = OLD[q['id'][8:]]
            q['visual'] = visual(q['id'][8:], v)
            q['explanation']['stepByStep'] = step_text(v)
    bank += new.values()
    # 图解很大，每题写成一行，文件小一半
    with open(path, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(json.dumps(q, ensure_ascii=False, separators=(',', ':')) for q in bank) + '\n]\n')
    print(name, len(bank), '题，新增', len(new))


merge('math', list(math_rows()))
merge('greek', list(greek_rows()))

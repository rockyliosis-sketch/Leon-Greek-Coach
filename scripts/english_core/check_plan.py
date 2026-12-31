#!/usr/bin/env python3
"""检查 wordplan.txt：每周 5 行、每行 6 个词，全表和第 1～8 周都不重复；已写好的周要和总词表一致。"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_plan():
    plan, week = {}, 0
    for line in (HERE / 'wordplan.txt').read_text('utf-8').splitlines():
        head = re.match(r'## (\d+) \| (.+?) \| (.+?) \| (.+)', line)
        if head:
            week = int(head[1])
            plan[week] = dict(theme=head[2], phonics=head[3], pattern=head[4], days=[])
        elif line.strip() and not line.startswith('#'):
            plan[week]['days'].append([w.strip() for w in line.split(',')])
    return plan


if __name__ == '__main__':
    bad, seen, plan = [], {}, load_plan()
    weeks = {int(p.stem[1:]): json.loads(p.read_text('utf-8')) for p in sorted((HERE / 'weeks').glob('w*.json'))}
    for n in range(1, 9):
        for w in weeks[n]['words']:
            seen[w['en'].lower()] = n
    if list(plan) != list(range(9, 33)):
        bad.append(f'周数不对：{list(plan)}')
    for n, p in plan.items():
        if [len(d) for d in p['days']] != [6] * 5:
            bad.append(f'第 {n} 周每课词数：{[len(d) for d in p["days"]]}')
        for w in (x for d in p['days'] for x in d):
            if w.lower() in seen:
                bad.append(f'第 {n} 周 {w}：第 {seen[w.lower()]} 周出过')
            seen[w.lower()] = n
        if n in weeks:
            real = [[w['en'] for w in weeks[n]['words'] if w['day'] == d] for d in range(1, 6)]
            if real != p['days']:
                bad.append(f'第 {n} 周的内容和总词表不一致')
    print('\n'.join(bad) or f'总词表通过：{len(seen)} 个词，已写到第 {max(weeks)} 周')
    sys.exit(1 if bad else 0)

#!/usr/bin/env python3
"""把 src/wNN.txt（好写、好核对）转成 weeks/wNN.json。写法：
W|课|英语|中文|图标或空|例句|例句中文
L|课|题目名|生词 a=甲,b=乙,c=丙|规则|提醒      听力（P 句型、R 阅读同样写法）
> 听力原文或空 | 题干 | 中文要求 | 正确项;错1;错2;错3 | 讲解      原题
> 同上                                                            变式（阅读的题干写 ^ 开头，沿用原文）
阅读的短文写在 > 第一格，会并进题干，不读出来。
S|课|题目名|原句|要求      跟读
T|课|题目名|英文要求|中文要求|参考句|要做到|可用词,用逗号隔开      写句
extra/wNN.txt 是后来加厚的题（没有 W 行），接在这一周旧题后面，旧题的编号不变。"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from check_plan import load_plan  # noqa: E402



def parse(src):
    words, items = [], []
    lines = [x for x in src.read_text('utf-8').splitlines() if x.strip() and not x.startswith('#')]
    for n, line in enumerate(lines):
        c = [x.strip() for x in line.split('|')]
        if c[0] == 'W':
            words.append(dict(day=int(c[1]), en=c[2], zh=c[3], ex=c[5], exZh=c[6], **({'emoji': c[4]} if c[4] else {})))
        elif c[0] in ('L', 'P', 'R'):
            faces, passage = [], ''
            for raw in lines[n + 1:n + 3]:
                assert raw.startswith('>'), f'{src.name}: {c[2]} 缺原题或变式'
                text, el, zh, opts, step = [x.strip() for x in raw[1:].split('|')]
                f = dict(promptEl=el, promptZh=zh, options=[o.strip() for o in opts.split(';')])
                if c[0] == 'R':
                    passage = text or passage
                    f['promptEl'] = f'{passage}\n\n{el.lstrip("^").strip()}'
                elif text:
                    f['listen'] = text
                faces.append((f, step))
            (main, step), (fu, step2) = faces
            items.append(dict(kind=dict(L='listen', P='pattern', R='read')[c[0]], day=int(c[1]), topicZh=c[2], **main,
                              terms=[t.split('=') for t in c[3].split(',')], explain=dict(rule=c[4], step=step, trap=c[5]), followUp=dict(**fu, step=step2)))
        elif c[0] == 'S':
            items.append(dict(kind='speak', day=int(c[1]), topicZh=c[2], promptEl='Listen and say it.', promptZh='先听，再录下你自己说的。', answer=c[3], mustZh=c[4]))
        elif c[0] == 'T':
            items.append(dict(kind='write', day=int(c[1]), topicZh=c[2], promptEl=c[3], promptZh=c[4], answer=c[5], mustZh=c[6], help=[h.strip() for h in c[7].split(',')]))
        elif not re.match(r'>', line):
            sys.exit(f'{src.name}: 看不懂这一行：{line[:60]}')
    return words, items


plan = load_plan()
for week in sorted({int(p.stem[1:]) for d in ('src', 'extra') for p in (HERE / d).glob('w*.txt')}):
    dst = HERE / 'weeks' / f'w{week:02d}.json'
    src, extra = HERE / 'src' / dst.with_suffix('.txt').name, HERE / 'extra' / dst.with_suffix('.txt').name
    if src.exists():
        words, items = parse(src)
        out = dict(week=week, themeZh=plan[week]['theme'], phonicsZh=plan[week]['phonics'], words=words, items=items)
    else:
        out = json.loads(dst.read_text('utf-8'))
        out['items'] = [q for q in out['items'] if not q.get('extra')]
    if extra.exists():
        out['items'] += [{**q, 'extra': 1} for q in parse(extra)[1]]
    dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', 'utf-8')
print('转好了')

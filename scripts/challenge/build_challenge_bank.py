#!/usr/bin/env python3
"""把第 4 级综合题编成 frontend/public/question_banks/challenge_l4.json，并逐条检查。
加题：改 math_items / glossa_items / istoria_items，再跑一遍本脚本。
原 16 册题库不改动；换下的旧题只在 retired 里登记，闯关不再出。撤回时清空本文件即可。"""
import hashlib
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import glossa_items  # noqa: E402
import istoria_items  # noqa: E402
import math_items  # noqa: E402

BANKS = HERE.parents[1] / 'frontend/public/question_banks'
cache, errors = {}, []


def bank(book):
    if book not in cache:
        cache[book] = json.loads((BANKS / f'{book}.json').read_text('utf-8'))['questions']
    return cache[book]


def bare(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^\w]+', ' ', s).strip()


def face(qtype, el, zh, ans, extra, seed):
    if qtype == 'choice':
        opts = [ans] + list(extra)
        if len(opts) != 4 or len(set(map(bare, opts))) != 4:
            errors.append(f'{seed}: 选项必须是 4 个不同的')
        longest = max(map(len, extra))
        if len(ans) > longest * 1.25 and len(ans) - longest > 8:
            errors.append(f'{seed}: 正确项明显最长 {len(ans)} > {longest}')
        opts.sort(key=lambda o: hashlib.md5(f'{seed}|{o}'.encode()).hexdigest())
        return dict(qType=qtype, promptEl=el, promptZh=zh, options=opts, answerIndex=opts.index(ans),
                    expectedAnswer=ans, acceptableAnswers=[ans])
    return dict(qType=qtype, promptEl=el, promptZh=zh, options=[], answerIndex=-1,
                expectedAnswer=ans, acceptableAnswers=list(dict.fromkeys([ans, *extra])))


def main():
    rows = []
    for it in math_items.ITEMS:
        (ae, az, aa, ast), (be, bz, ba, bst) = it['a'], it['b']
        if aa == ba:
            errors.append(f"{it['topic']}: 换新题答案和原题一样")
        for v in (aa, ba):
            if v <= 0:
                errors.append(f"{it['topic']}: 答案不是正数")
        rows.append(('math_input', it['sec'], it['retire'], it['topic'], ae, az, math_items.n(aa), [], it['core'], ast,
                     it['trap'], it['terms'], (be, bz, math_items.n(ba), [], bst)))
    rows += glossa_items.ITEMS + istoria_items.ITEMS

    out, retired, seq = [], [], defaultdict(int)
    for qtype, sec, ret, topic, el, zh, ans, extra, core, step, trap, terms, fu in rows:
        book, u, p = sec.split(':')
        unit, (fp, tp) = int(u[1:]), map(int, p[1:].split('-'))
        same = [q for q in bank(book) if (q['unit'], q['fromPage'], q['toPage']) == (unit, fp, tp)]
        ext = [q for q in same if q['tier'] == 'extension']
        old = next((q['id'] for q in ext if q['id'].endswith(ret) or q['id'].endswith(ret.replace('e-', 'ext-'))), None)
        if not old:
            errors.append(f'{sec} {ret}: 要换下的旧题不存在')
            continue
        if old in retired:
            errors.append(f'{old}: 换下了两次')
        retired.append(old)
        seq[sec] += 1
        qid = f'{book}-u{unit}-p{fp}_{tp}-x-{seq[sec]:02d}'
        main_face = face(qtype, el, zh, ans, extra, qid)
        fu_face = face(qtype, *fu[:4], f'{qid}_fu')
        for f, tag in ((main_face, qid), (fu_face, qid + '_fu')):
            if re.search(r'[\u4e00-\u9fff]', f['promptEl'] + ''.join(f['options'])):
                errors.append(f'{tag}: 希腊语题面里有中文')
            if re.search(r'[A-Za-z][Ͱ-Ͽ]|[Ͱ-Ͽ][A-Za-z]', f['promptEl'] + f['expectedAnswer'] + ''.join(f['options'])):
                errors.append(f'{tag}: 希腊字母里混了拉丁字母')
            if qtype == 'short_el' and len(f['expectedAnswer'].split()) <= 3 and f' {bare(f["expectedAnswer"])} ' in f' {bare(f["promptEl"])} ':
                errors.append(f'{tag}: 题面里直接出现了答案')
        if bare(main_face['promptEl']) == bare(fu_face['promptEl']):
            errors.append(f'{qid}: 换新题和原题一样')
        out.append(dict(id=qid, tier='extension', hard=True, subject=same[0]['subject'], grade=same[0]['grade'], bookId=book,
                        unit=unit, unitTitle=same[0]['unitTitle'], fromPage=fp, toPage=tp,
                        conceptSlug=f'{book}-u{unit}-l4-{seq[sec]:02d}', topicZh=topic, **main_face,
                        keyTerms=[dict(el=a, zh=b) for a, b in terms],
                        explanation=dict(coreRuleZh=core, stepByStepZh=step, trapTipZh=trap),
                        followUp=dict(**fu_face, explanationZh=fu[4])))
    if errors:
        sys.exit('\n'.join(errors))
    data = dict(schemaVersion='1.0', retired=sorted(retired), questions=out)
    (BANKS / 'challenge_l4.json').write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', 'utf-8')
    kinds = defaultdict(int)
    for q in out:
        kinds[(q['subject'], q['qType'])] += 1
    print(f'{len(out)} 题，{len(seq)} 节', dict(kinds))


main()

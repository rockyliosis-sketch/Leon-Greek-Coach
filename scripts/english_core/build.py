#!/usr/bin/env python3
"""把 scripts/english_core/weeks/w*.json 和 placement.json 检查后合成 frontend/public/question_banks/english_core.json。
有一条不合格就不写文件。选项第一个是正确答案，合成时自动打乱。"""
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parents[1]
errors, words, items, placement = [], [], [], []
NEED = {'listen': 4, 'pattern': 4, 'read': 2, 'write': 2, 'speak': 2}
# 第 9 周起每课 6 个新词、每周 20 道题
NEED_9 = {'listen': 6, 'pattern': 6, 'read': 3, 'write': 2, 'speak': 3}
# 2026-12-31 家长嫌内容太薄：第 5～12 周加厚到每课 6 道题（第 1～4 周他摸底跳过了，旧题当复习）。
# 第 13 周起先按每课 4 道收，排课会用做过的题的变式补满；最好也加到 6 道
PER_DAY, THICK_WEEKS = 6, range(5, 13)
bad = errors.append


def norm(s):
    return re.sub(r'[^a-z0-9 ]+', '', s.lower()).strip()


def face(seed, f):
    opts, qtype = f.get('options') or [], f.get('qType', 'choice')
    for k in ('promptEl', 'promptZh'):
        if k not in f:
            bad(f'{seed}: 缺 {k}')
    if qtype == 'choice':
        if len(opts) != 4 or len({o.lower() for o in opts}) != 4:
            bad(f'{seed}: 选项必须是 4 个不同的')
            return {}
        if len(opts[0]) - max(map(len, opts[1:])) > 5:
            bad(f'{seed}: 正确项明显最长')
        mixed = sorted(opts, key=lambda o: hashlib.md5(f'{seed}|{o}'.encode()).hexdigest())
        ans, idx, accept = opts[0], mixed.index(opts[0]), [opts[0]]
    elif qtype == 'short_en':
        ans, idx, mixed = f['answer'], -1, []
        accept = list(dict.fromkeys([ans, *f.get('accept', [])]))
    else:
        bad(f'{seed}: qType 只能是 choice 或 short_en')
        return {}
    if f.get('listen') and norm(f['listen']) and norm(f['listen']) in norm(f['promptEl']):
        bad(f'{seed}: 听力原文露在题目里')
    out = dict(qType=qtype, promptEl=f['promptEl'], promptZh=f['promptZh'], options=mixed, answerIndex=idx, expectedAnswer=ans, acceptableAnswers=accept)
    return {**out, 'listen': f['listen']} if f.get('listen') else out


def explain(seed, q):
    e = q.get('explain') or {}
    for k in ('rule', 'step', 'trap'):
        if len(e.get(k, '')) < 6:
            bad(f'{seed}: 讲解 {k} 太短或没写')
    text = ''.join(e.values()) + (q.get('followUp') or {}).get('step', '')
    if re.search(r'[A-D]\s*项|选\s*[A-D](?![a-z])', text):
        bad(f'{seed}: 讲解里不许写选项字母')
    ans = (q.get('options') or [q.get('answer', '')])[0]
    if ans and norm(ans) and re.search(rf'\b{re.escape(norm(ans))}\b', norm(e.get('trap', ''))):
        bad(f'{seed}: 提示里带出了答案')
    return dict(coreRuleZh=e.get('rule', ''), stepByStepZh=e.get('step', ''), trapTipZh=e.get('trap', ''))


# 连词成句时，除了例句本身，还说得通的语序
ALT = json.loads((HERE / 'alt_orders.json').read_text('utf-8'))
seen_en = {}
for path in sorted((HERE / 'weeks').glob('w*.json')):
    data = json.loads(path.read_text('utf-8'))
    week = int(path.stem[1:])
    if data.get('week') != week:
        bad(f'{path.name}: week 和文件名不一致')
    per_day = Counter(w['day'] for w in data['words'])
    each = 4 if week < 9 else 6
    if len(data['words']) != each * 5 or any(per_day[d] != each for d in range(1, 6)):
        bad(f'{path.name}: 第 1～5 天每天要 {each} 个新词，现在是 {dict(per_day)}')
    for n, w in enumerate(data['words'], 1):
        wid = f'ew-{week:02d}-{n:02d}'
        key = w['en'].lower()
        if key in seen_en:
            bad(f'{wid}: {w["en"]} 在 {seen_en[key]} 出过了')
        seen_en[key] = wid
        if not re.search(rf'\b{re.escape(w["en"])}\b', w['ex'], re.I):
            bad(f'{wid}: 例句里没有原样出现 {w["en"]}')
        if len(w['ex'].split()) > 9:
            bad(f'{wid}: 例句超过 9 个词')
        if not re.search(r'[\u4e00-\u9fff]', w['zh']) or not re.search(r'[\u4e00-\u9fff]', w['exZh']):
            bad(f'{wid}: 中文没写')
        words.append(dict(id=wid, week=week, **{k: w[k] for k in ('day', 'en', 'zh', 'ex', 'exZh')}, **({'emoji': w['emoji']} if w.get('emoji') else {}), **({'alt': ALT[wid]} if wid in ALT else {})))
        for x in ALT.get(wid, []):
            if sorted(norm(x).split()) != sorted(norm(w['ex']).split()) or norm(x) == norm(w['ex']):
                bad(f'{wid}: 另一种语序和例句的词对不上：{x}')
    count = Counter()
    for q in data['items']:
        kind = q['kind']
        count[kind] += 1
        qid = f'ec-{kind}-{week:02d}-{count[kind]}'
        head = dict(id=qid, kind=kind, week=week, day=q['day'], subject='agglika', tier='base', topicZh=q['topicZh'], keyTerms=[dict(el=a, zh=b) for a, b in q.get('terms', [])])
        if not 1 <= q['day'] <= 5:
            bad(f'{qid}: day 只能是 1～5，第 6 天是周测')
        if kind in ('write', 'speak'):
            if not q.get('mustZh') or (kind == 'write' and len(q.get('help', [])) < 3):
                bad(f'{qid}: 缺 mustZh 或 help 不足 3 个')
            items.append({**head, 'qType': 'short_en', 'promptEl': q['promptEl'], 'promptZh': q['promptZh'], 'options': [], 'answerIndex': -1, 'expectedAnswer': q['answer'], 'acceptableAnswers': [q['answer']], 'mustZh': q.get('mustZh', ''), 'helpWords': q.get('help', []), 'explanation': dict(coreRuleZh=q.get('mustZh', ''), stepByStepZh='', trapTipZh=''), **({'listen': q['answer']} if kind == 'speak' else {})})
            continue
        if kind == 'listen' and not (q.get('listen') and q.get('followUp', {}).get('listen')):
            bad(f'{qid}: 听力题和变式都要有 listen')
        if len(head['keyTerms']) < 3:
            bad(f'{qid}: 关键词要 3 个')
        fu = q.get('followUp')
        if not fu:
            bad(f'{qid}: 缺变式题 followUp')
            continue
        if norm(fu['promptEl'] + fu.get('listen', '')) == norm(q['promptEl'] + q.get('listen', '')):
            bad(f'{qid}: 变式和原题一样')
        if norm((q.get('options') or [q.get('answer', '')])[0]) == norm((fu.get('options') or [fu.get('answer', '')])[0]):
            bad(f'{qid}: 变式的答案和原题一样，照抄就能过')
        items.append({**head, **face(qid, q), 'explanation': explain(qid, q), 'followUp': {**face(qid + 'f', fu), 'explanationZh': fu.get('step', '')}})
    if week in THICK_WEEKS:
        per_item_day = Counter(q['day'] for q in data['items'])
        if any(per_item_day[d] < PER_DAY for d in range(1, 6)):
            bad(f'{path.name}: 每课至少 {PER_DAY} 道题，现在是 {dict(per_item_day)}')
    for kind, n in (NEED if week < 9 else NEED_9).items():
        if count[kind] < n:
            bad(f'{path.name}: {kind} 只有 {count[kind]} 道，要 {n} 道')

src = HERE / 'placement.json'
if src.exists():
    for n, q in enumerate(json.loads(src.read_text('utf-8')), 1):
        pid = f'ep-{q["tier4"]}-{n:02d}'
        placement.append(dict(id=pid, tier4=q['tier4'], subject='agglika', tier='base', topicZh=q['topicZh'], **face(pid, q), explanation=dict(coreRuleZh='', stepByStepZh='', trapTipZh='')))
    for t in range(1, 5):
        if sum(p['tier4'] == t for p in placement) != 6:
            bad(f'placement: 第 {t} 档要正好 6 题')
weeks = sorted({w['week'] for w in words})
if weeks != list(range(1, len(weeks) + 1)):
    bad(f'周数不连续：{weeks}')
if errors:
    print('\n'.join(errors))
    print(f'\n不合格 {len(errors)} 处，没有写文件')
    sys.exit(1)
dst = ROOT / 'frontend/public/question_banks/english_core.json'
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text(json.dumps(dict(words=words, items=items, placement=placement), ensure_ascii=False, separators=(',', ':')), 'utf-8')
print(f'{len(weeks)} 周，{len(words)} 词，{len(items)} 道题，摸底 {len(placement)} 题，{dst.stat().st_size // 1024} KB')

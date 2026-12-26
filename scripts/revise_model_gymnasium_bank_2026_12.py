#!/usr/bin/env python3
"""2026-12-26 修订示范中学启蒙题：家长要求内容和难度不超出三、四年级，且不能和封存真卷太像。

直接改 frontend/src/data/model_gymnasium_{math,greek}.json，可重复运行。
⚠️ 两个 build_model_gymnasium_*_bank.py 会重新生成旧版 240 题；真要重跑，跑完必须再跑本脚本。
停用的题直接移出题库（旧作答记录不动），题号不再使用。
"""
import json
import os
import re

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'frontend', 'src', 'data')
HAN = re.compile('[\u4e00-\u9fff]')

RETIRED = {
    # 三、四年级课本没教
    'mg_math_g4_009': '最大公约数',
    'mg_math_g4_018': '平均数', 'mg_math_g4_019': '平均数反推', 'mg_math_g4_057': '平均数',
    'mg_math_g4_022': '概率',
    'mg_math_g4_026': '角的度数', 'mg_math_g4_027': '角的度数', 'mg_math_g4_028': '三角形内角和',
    'mg_math_g4_054': '百分数', 'mg_math_g4_060': '百分数混合',
    'mg_gr_093': '从句作主语，且同 2026 第 10 题',
    # 和封存的 2025、2026 年真卷太像
    'mg_math_g4_007': '同 2025 第 22 题', 'mg_math_g4_030': '同 2025 第 29 题', 'mg_math_g4_045': '同 2025 第 35 题',
    'mg_gr_013': '同 2026 第 15 题词根', 'mg_gr_014': '同 2026 第 16 题词根',
    'mg_gr_059': '同 2026 第 9 题', 'mg_gr_060': '同 2026 第 18 题', 'mg_gr_104': '同 2026 第 8 题',
}

# 命令式、主语宾语、夸张是四年级课本才教的
TO_GRADE4 = ['mg_gr_049', 'mg_gr_050', 'mg_gr_052', 'mg_gr_055', 'mg_gr_056', 'mg_gr_077', 'mg_gr_078', 'mg_gr_100']


def x(zh, trap, steps, wrong, take):
    return dict(zhBreakdown=zh, trapWarning=trap, stepByStep=steps, wrongOptionsNote=wrong, takeaway=take)


REWRITE = {
    'mg_math_g3_028': dict(options=['4,19', '4,3', '4,09', '4,29']),
    'mg_math_g3_040': dict(
        topic='沿边走一圈有多长',
        greekStem='Ένα μυρμήγκι περπατάει γύρω γύρω, πάνω στις πλευρές του παρακάτω ορθογωνίου, και γυρίζει εκεί που ξεκίνησε. Πόσα εκατοστά περπάτησε;',
        zhStem='一只蚂蚁沿着下面这个长方形的四条边走一整圈，回到出发点。它一共走了多少厘米？'),
    'mg_math_g3_041': dict(
        topic='沿边走一圈有多长',
        greekStem='Από ένα ορθογώνιο με μήκος 10 εκ. και πλάτος 8 εκ. κόψαμε από μια γωνία ένα μικρό ορθογώνιο, όπως στο σχήμα. Θέλουμε να κολλήσουμε κορδέλα γύρω γύρω στο καινούριο σχήμα. Πόσα εκατοστά κορδέλα χρειαζόμαστε;',
        zhStem='从一个长 10 厘米、宽 8 厘米的长方形的一个角剪去一个小长方形，如图。沿新图形的边贴一圈彩带，需要多少厘米彩带？'),
    'mg_math_g3_057': dict(
        topic='图形拼合走一圈',
        greekStem='Βάζουμε δύο τετράγωνα με πλευρά 5 εκ. το ένα δίπλα στο άλλο και φτιάχνουμε ένα ορθογώνιο. Πόσα εκατοστά κορδέλα χρειαζόμαστε, για να την κολλήσουμε γύρω γύρω στο ορθογώνιο;',
        zhStem='把两个边长 5 厘米的正方形并排拼成一个长方形，沿长方形的边贴一圈彩带，需要多少厘米？'),
    'mg_math_g4_015': dict(
        topic='降价四分之一',
        greekStem='Ένα μπλουζάκι κόστιζε 40 €. Στις εκπτώσεις η τιμή του μειώθηκε κατά το 1/4. Πόσα ευρώ κοστίζει τώρα;',
        zhStem='一件 T 恤原价 40 欧元，打折时价格减少了 1/4。现在卖多少欧元？',
        explanation=x('一件 T 恤原价 40 欧元，打折时价格减少了 1/4。现在卖多少欧元？',
                      '题目问的是「现在的价格」，不是减少了多少！',
                      ['第一步：减少的钱 = 40 ÷ 4 = 10 欧元。', '第二步：现在的价格 = 40 - 10 = 30 欧元。'],
                      '10 是减掉的钱，不是现在的价格。', '减少几分之一：先算出那一份，再从原价里减掉。')),
    'mg_math_g4_042': dict(
        topic='由周长求第三条边',
        greekStem='Ένα τρίγωνο έχει περίμετρο 26 εκ. Οι δύο πλευρές του είναι ίσες και καθεμία είναι 9 εκ. Πόσα εκατοστά είναι η τρίτη πλευρά;',
        zhStem='一个三角形周长是 26 厘米，其中两条边相等，每条都是 9 厘米。第三条边是多少厘米？',
        explanation=x('一个三角形周长是 26 厘米，其中两条边相等，每条都是 9 厘米。第三条边是多少厘米？',
                      '相等的边有两条，两条都要减！',
                      ['第一步：两条相等的边一共 9 + 9 = 18 厘米。', '第二步：第三条边 = 26 - 18 = 8 厘米。'],
                      '17 只减了一条 9 厘米的边。', '周长减去已知的边，剩下的就是没告诉你的那条边。')),
    'mg_math_g4_047': dict(
        topic='每小时走多远',
        greekStem='Ένα τρένο διανύει 80 χιλιόμετρα σε κάθε ώρα. Πόσα χιλιόμετρα θα διανύσει σε 2 ώρες και 30 λεπτά;',
        zhStem='一列火车每小时走 80 千米。2 小时 30 分钟能走多少千米？'),
    'mg_math_g3_042': dict(greekStem='Πόσα τετραγωνάκια έχει η χρωματισμένη περιοχή;',
                           zhStem='涂色的部分一共有多少个小方格？'),
    'mg_math_g4_052': dict(greekStem='Σε ένα συρτάρι υπάρχουν 6 μαύρες, 5 μπλε και 4 άσπρες κάλτσες ανακατεμένες. Πόσες κάλτσες πρέπει να τραβήξουμε με κλειστά μάτια το λιγότερο, για να είμαστε σίγουροι ότι έχουμε ένα ζευγάρι ίδιου χρώματος;'),
    'mg_math_g4_056': dict(options=['Κίτρινη', 'Μπλε', 'Πράσινη', 'Κόκκινη']),
}

# 只换讲解里的几句话
PATCH_EXPLANATION = {
    'mg_math_g3_028': dict(trapWarning='位数多不代表数大！4,3 = 4,30，比 4,29 大。',
                           wrongOptionsNote='4,19 和 4,29 的数字更多，但十分位只有 1 和 2，都比 4,3 小。'),
    'mg_math_g3_040': dict(trapWarning='走一整圈要走四条边，不是只走一条长和一条宽（19）！',
                           takeaway='沿边走一整圈的长度 = (长 + 宽) × 2，这个长度叫周长。'),
    'mg_math_g4_010': dict(trapWarning='不要用 6 + 8 = 14。要找 6 和 8 都能数到的第一个数！',
                           stepByStep=['第一步：公交车在第 6、12、18、24 分钟来；电车在第 8、16、24 分钟来。',
                                       '第二步：第一个相同的数是 24，所以是 09:00 + 24 分钟 = 09:24。'],
                           wrongOptionsNote='09:48 它们也会同时来，但那不是第一次；09:14 错用了相加。',
                           takeaway='两样东西什么时候再碰到一起：分别列出倍数，找第一个相同的数。'),
}

CLAUSE = {'Τελική': 'Σκοπό', 'Υποθετική': 'Προϋπόθεση', 'Αιτιολογική': 'Αιτία', 'Χρονική': 'Χρόνο', 'Αποτελεσματική': 'Αποτέλεσμα'}
CLAUSE_ZH = {'Σκοπό': '目的', 'Προϋπόθεση': '条件', 'Αιτία': '原因', 'Χρόνο': '时间', 'Αποτέλεσμα': '结果'}


def scrub(s):
    """去掉「真题 / 2025 第几题」这类说法，不留封存卷线索。"""
    s = re.sub(r'（[^（）]*202[1-6][^（）]*）', '', s)
    s = re.sub(r'(示范中学\s*)?(2025\s*[/&]\s*)?202[1-6][^，。！!：:；;「」]{0,24}(真题|第\s*\d+\s*题|示范中学|必考)[^，。！!：:；;「」]{0,16}[！!：:，。]\s*', '', s)
    return s


def scrub_all(v):
    if isinstance(v, str):
        return scrub(v)
    if isinstance(v, list):
        return [scrub_all(i) for i in v]
    if isinstance(v, dict):
        return {k: (w if k == 'svgDiagram' else scrub_all(w)) for k, w in v.items()}
    return v


def strip_zh_options(q):
    """选项只留希腊语；中文意思挪到讲解，答完才看得到。"""
    pairs = []
    plain = []
    for o in q['options']:
        m = re.match(r'^(.*?)\s*[（(]([^（）()]*[\u4e00-\u9fff][^（）()]*)[）)]\s*$', o)
        plain.append(m.group(1) if m else o)
        if m:
            pairs.append(f'{m.group(1)} = {m.group(2)}')
    if pairs:
        q['options'] = plain
        e = q['explanation']
        e['wrongOptionsNote'] = (e['wrongOptionsNote'].rstrip() + ' 选项意思：' + '；'.join(pairs) + '。').strip()


def revise(name):
    path = os.path.join(DATA, f'model_gymnasium_{name}.json')
    bank = [scrub_all(q) for q in json.load(open(path, encoding='utf-8')) if q['id'] not in RETIRED]
    for q in bank:
        q.update(REWRITE.get(q['id'], {}))
        if q['id'] in REWRITE and 'explanation' not in REWRITE[q['id']]:
            q['explanation']['zhBreakdown'] = q['zhStem']
        q['explanation'].update(PATCH_EXPLANATION.get(q['id'], {}))
        q['keyTerms'] = [t for t in q['keyTerms'] if 'αμβλεία' not in t['el']]  # 角的分类题已停用
        q['explanation']['takeaway'] = q['explanation']['takeaway'].replace('示范中学语法三大送分必背：无人称动词(πρέπει)+να做主语、材质/国籍形容词无比较级、连词定从句！', '材料类形容词（木头的、金的）没有比较级；看连接词，就知道后半句说的是原因、时间、条件还是目的。')
        if q['id'] in TO_GRADE4:
            q['grade'] = 4
            q['bookId'] = 'g4-glossa-a'
            q['unitTitle'] = q['unitTitle'].replace('Γλώσσα Γ΄', 'Γλώσσα Δ΄')
        strip_zh_options(q)
        if q['id'] in ('mg_gr_087', 'mg_gr_088', 'mg_gr_089', 'mg_gr_090') and q['options'][0] in CLAUSE:
            quoted = re.findall('«[^»]*»', q['greekStem'])
            q['greekStem'] = f'Στην πρόταση {quoted[0]}, τι δηλώνουν οι λέξεις {quoted[1]};'
            q['options'] = [CLAUSE[o] for o in q['options']]
            q['zhStem'] = f'在句子 {quoted[0]} 中，{quoted[1]} 表示什么？'
            q['explanation']['zhBreakdown'] = q['zhStem']
            q['explanation']['stepByStep'][-1] = f'第三步：所以选「{q["options"][q["answerIndex"]]}」。'
            q['explanation']['wrongOptionsNote'] = '选项意思：' + '；'.join(f'{o} = {CLAUSE_ZH[o]}' for o in q['options']) + '。'
            q['explanation']['takeaway'] = '看连接词：γιατί 说原因，όταν 说时间，αν 说条件，για να 说目的。'
            q['keyTerms'] = []
    ids = [q['id'] for q in bank]
    assert len(ids) == len(set(ids))
    for q in bank:
        assert len(q['options']) == 4 == len(set(q['options'])), q['id']
        assert 0 <= q['answerIndex'] < 4 and q['greekStem'] and q['zhStem'], q['id']
        assert not any(HAN.search(o) for o in q['options']) and not HAN.search(q['greekStem']), q['id']
        assert not re.search('真题|202[1-6]', json.dumps({k: v for k, v in q.items() if k != 'svgDiagram'}, ensure_ascii=False)), (q['id'], q)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(json.dumps(bank, ensure_ascii=False, indent=2) + "\n")
    print(name, len(bank), '题；三年级', sum(q['grade'] == 3 for q in bank), '四年级', sum(q['grade'] == 4 for q in bank))


for n in ('math', 'greek'):
    revise(n)

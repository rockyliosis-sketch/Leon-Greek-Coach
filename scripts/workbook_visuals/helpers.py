"""练习册数学图解的常用写法。基本图形（线段图、数轴、倒推图……）沿用 model_gym_visuals.py。"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from model_gym_visuals import B, C, F, G, L, R, T  # noqa: E402,F401


def tie(v, *same):
    """same 里的几步谁先谁后都行（步骤下标，从 0 数）"""
    return (*v, same)


def _d(n):
    return [n // 100, n // 10 % 10, n % 10]


def vadd(a, b):
    """竖式加法（三位数以内）：个位 → 十位 → 百位"""
    (a1, a2, a3), (b1, b2, b3), s = _d(a), _d(b), a + b
    c1 = (a3 + b3) // 10
    c2 = (a2 + b2 + c1) // 10
    assert s < 1000
    show = lambda n: [str(x) if n >= p else '' for x, p in zip(_d(n), (100, 10, 0))]  # noqa: E731
    rows = [['', '百', '十', '个']]
    if c1 or c2:
        rows.append(['进位', '1@2' if c2 else '', '1@1' if c1 else '', ''])
    rows += [['', *show(a)], ['+', *show(b)], ['=', f'{s // 100}@3', f'{s // 10 % 10}@2', f'{s % 10}@1']]
    carry = '。满十了，向前一位进 1'
    top = [str(x) for x in (a1, b1) if x] + (['1'] if c2 else [])
    last = f'{" + ".join(top)} = {s // 100}' if len(top) > 1 else f'只有 {top[0]}，不变'
    return (T(*rows), [
        ('先加个位', f'{a3} + {b3} = [[{a3 + b3}]]' + (carry if c1 else '')),
        ('再加十位', (f'别忘了进来的 1：{a2} + {b2} + 1' if c1 else f'{a2} + {b2}') + f' = [[{a2 + b2 + c1}]]' + (carry if c2 else '')),
        ('最后看百位', f'百位{"" if len(top) == 1 else "："}{last}。从左往右读，结果是 [[{s}]]'),
    ], '从左边的百位开始加')


def vsub(a, b):
    """竖式减法（三位数以内），会写出借位；不处理向 0 借位"""
    (a1, a2, a3), (b1, b2, b3), r = _d(a), _d(b), a - b
    k1 = a3 < b3
    t2 = a2 - k1
    assert t2 >= 0, (a, b)
    k2 = t2 < b2
    t1 = a1 - k2
    rows = [['', '百', '十', '个'], ['', str(a1), str(a2), str(a3)]]
    if k1 or k2:
        rows.append(['借位后', f'{t1}@2' if k2 else '', f'{t2 + 10 * k2}@{2 if k2 else 1}' if k1 or k2 else '', f'{a3 + 10}@1' if k1 else ''])
    rows += [['-', str(b1) if b1 else '', str(b2) if b >= 10 else '', str(b3)],
             ['=', f'{r // 100}@3' if r >= 100 else '', f'{r // 10 % 10}@2', f'{r % 10}@1']]
    s1 = (f'{a3} 不够减 {b3}，向十位借 1：{a3 + 10} - {b3}' if k1 else f'{a3} - {b3}') + f' = [[{a3 + 10 * k1 - b3}]]'
    lent = f'{a2} 借走 1，剩 {t2}' if k1 else ''
    s2 = (f'{lent + "，" if lent else str(t2)}不够减 {b2}，向百位借 1：{t2 + 10} - {b2}' if k2 else f'{lent + "：" if lent else ""}{t2} - {b2}') + f' = [[{t2 + 10 * k2 - b2}]]'
    lent1 = f'{a1} 借走 1，剩 {t1}' if k2 else ''
    s3 = (f'{lent1 + "：" if lent1 else "百位："}{t1} - {b1} = {t1 - b1}' if b1 else lent1 or f'百位只有 {a1}，不变') + f'。从左往右读，结果是 [[{r}]]'
    return (T(*rows), [('先减个位', s1), ('再减十位', s2), ('最后看百位', s3)], '不够减时，用大数字减小数字' if k1 or k2 else '从左边的百位开始减')

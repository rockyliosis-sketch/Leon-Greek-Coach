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
    s2 = (f'{lent + "，" if lent else str(t2) + ' '}不够减 {b2}，向百位借 1：{t2 + 10} - {b2}' if k2 else f'{lent + "：" if lent else ""}{t2} - {b2}') + f' = [[{t2 + 10 * k2 - b2}]]'
    lent1 = f'{a1} 借走 1，剩 {t1}' if k2 else ''
    s3 = (f'{lent1 + "：" if lent1 else "百位："}{t1} - {b1} = {t1 - b1}' if b1 else lent1 or f'百位只有 {a1}，不变') + f'。从左往右读，结果是 [[{r}]]'
    return (T(*rows), [('先减个位', s1), ('再减十位', s2), ('最后看百位', s3)], '不够减时，用大数字减小数字' if k1 or k2 else '从左边的百位开始减')


def q(d, x, *steps, same=()):
    """一份图解：图、用不上的一步、步骤（写成「思路名::讲解」）；same 是谁先谁后都行的几步"""
    v = (d, [tuple(s.split('::')) for s in steps], x)
    return (*v, same) if same else v


# ── 自由画（宽 360）──
def D(h, *items):
    es = []
    for i in items:
        es += i if isinstance(i, list) else [i]
    return {'k': 'draw', 'h': h, 'e': es}


def ln(x1, y1, x2, y2, c='', n=0, d=False):
    return {'t': 'l', 'a': [x1, y1, x2, y2], **({'c': c} if c else {}), **({'n': n} if n else {}), **({'d': True} if d else {})}


def ci(x, y, r, f='', c=''):
    return {'t': 'c', 'a': [x, y, r], **({'f': f} if f else {}), **({'c': c} if c else {})}


def po(*pts, f='#dbeafe'):
    return {'t': 'p', 'a': list(pts), 'f': f}


def tx(x, y, s):
    return {'t': 'x', 'a': [x, y], 's': s}


def ra(x, y, dx, dy, n=0):
    """直角记号：角在 (x, y)，朝 dx、dy 方向"""
    s = 11
    return [ln(x + dx * s, y, x + dx * s, y + dy * s, '#c2410c', n), ln(x, y + dy * s, x + dx * s, y + dy * s, '#c2410c', n)]


def box(x, y, w, h, n=0, f='#dbeafe'):
    """长方形，四个角带直角记号"""
    return [po(x, y, x + w, y, x + w, y + h, x, y + h, f=f), *ra(x, y, 1, 1, n), *ra(x + w, y, -1, 1, n), *ra(x, y + h, 1, -1, n), *ra(x + w, y + h, -1, -1, n)]


def tri(x, y, w, h, n=0):
    """直角三角形，直角在左下"""
    return [po(x, y, x, y + h, x + w, y + h, f='#fde68a'), *ra(x, y + h, 1, -1, n)]


def cross(x, y, r, n=0):
    return [ln(x - r, y, x + r, y), ln(x, y - r, x, y + r), *[e for a in (1, -1) for b in (1, -1) for e in ra(x, y, a, b, n)]]


# ── 乘除 ──
def sp(a, b, k, u=''):
    """(a + b) × k：拆开乘"""
    n = a + b
    return q(T(['×', str(a), str(b)], [str(k), f'{a * k}@1', f'{b * k}@2']), f'把 {n} 和 {k} 加起来',
             f'先乘整十::{n} 拆成 {a} 和 {b}：{a} × {k} = [[{a * k}]]', f'再乘剩下的::{b} × {k} = [[{b * k}]]', f'最后加起来::{a * k} + {b * k} = [[{n * k}]]{u}', same=(0, 1))


def shop(rows, u, last=None, heads=('', '几份', '每份', '一共')):
    """几样东西各乘一次再加起来"""
    p = [a * b for _, a, b in rows]
    return q(T(list(heads), *[[n, str(a), str(b), f'{a * b}@{i + 1}'] for i, (n, a, b) in enumerate(rows)]), '只算其中一样',
             *[f'算{n}::{a} × {b} = [[{a * b}]]{u}' for n, a, b in rows], last or f'最后加起来::{" + ".join(map(str, p))} = [[{sum(p)}]]{u}', same=tuple(range(len(rows))))


def dv(n, k, p=5):
    """整除：先分 p 份，再分剩下的"""
    r = n - p * k
    return q(B((f'{n} 分成一份 {k} 个', [(max(p * k, n // 2), f'{p} 份是 {p * k}'), (max(r, n // 5), f'剩 {r}@1')], str(n))), f'用 {n} 减 {k}',
             f'先分 {p} 份::{p} × {k} = {p * k}，还剩 {n} - {p * k} = [[{r}]]', f'再分剩下的::{r} ÷ {k} = [[{r // k}]] 份', f'最后合起来::{p} + {r // k} = [[{n // k}]]')


def rem(n, k, ask, *more, u='', x=None, what='全部'):
    """带余数的除法。ask 里 q=求商，r=求余数；more 是后面再加的步骤"""
    m = n // k * k
    r = n - m
    st = [f'先找 {k} 的倍数::{k} 的倍数里，不超过 {n} 的最大是 [[{m}|{m + k}|{m - k}]]']
    if 'q' in ask:
        st.append(f'看够分几份::{m} ÷ {k} = [[{m // k}]]')
    if 'r' in ask:
        st.append(f'看剩下多少::{n} - {m} = [[{r}]]{u}')
    a = len(st) if 'r' in ask else 9
    seg2 = f'剩 {r}@{a}' if 'r' in ask else '剩下的'
    return q(B((what, [(max(m, 3 * n // 4), f'分掉 {m}@1'), (max(r, n // 4), seg2)], str(n))), x or f'用 {n} 减 {k} 就停', *st, *more, same=(1, 2) if ask == 'qr' and not more else ())


def chain(boxes, ops, x, *steps, back=None):
    return q(F(boxes, ops, back or [''] * len(ops)), x, *steps)


# ── 小数和单位 ──
def num(c, places=2):
    """c 是多少个百分之一（places=2）"""
    b = 10 ** places
    return f'{c // b},{c % b:0{places}d}'


def two(a, m, b, op1, op2, x, s1, s2, order=None):
    """数轴上走两步：a → m → b；order 是三个点从左到右的位置"""
    pa, pm, pb = order or (0, 5, 8)
    pts = sorted([(pa, a, 0), (pm, m, 1), (pb, b, 2)])
    at = {k: i for i, (_, _, k) in enumerate(pts)}
    return q(L([(p, t) for p, t, _ in pts], [(at[0], at[1], op1), (at[1], at[2], op2)]), x, s1, s2)


def upto(lo, mid, hi, d1, d2, tot, u=''):
    """从小的数往上补：lo → mid → hi"""
    return q(L([(0, lo), (4, mid), (11, hi)], [(0, 1, f'{d1}@1'), (1, 2, f'{d2}@2')]), f'把 {lo} 和 {hi} 加起来',
             f'先补到 {mid}::从 {lo} 到 {mid}，要补 [[{d1}]]', f'再补到 {hi}::{hi} - {mid} = [[{d2}]]', f'最后把补的加起来::{d1} + {d2} = [[{tot}]]{u}')


def spots(heads, *rows):
    return T(list(heads), *[list(r) for r in rows])


D2 = ['十', '个', ',', '十分位', '百分位']
D3 = ['个位', ',', '十分位', '百分位', '千分位']

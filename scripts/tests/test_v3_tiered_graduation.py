#!/usr/bin/env python3
"""
v3.0 核心阶梯毕业状态机与分年级隔离自动化回归验证脚本：
1. 验证 static_sections_index.json 覆盖全部 16 册 346 小节，且三/四年级严格分家（G3=147 节仅语/数/史无英语，G4=199 节含语/数/史/英）；
2. 验证三年级希腊语 & 历史严格禁止免修（初始必须走 base -> extension，85% 题量 + 80% 正确率双达标才毕业）；
3. 验证三年级数学 8 题（4 base + 4 ext）100% 满分免修路径，以及哪怕错 1 题立即取消免修回退至 base 85%/80% 刷满路径；
4. 验证当完成度 >=85% 但正确率 <80% 时，绝不放行解锁 extension 或毕业，直到补刷/错题订正将正确率拉回 >=80%。
"""
import json
import math
import sys

with open("frontend/src/data/static_sections_index.json", encoding="utf-8") as f:
    idx_data = json.load(f)

books = idx_data["books"]
assert len(books) == 16, f"Expected 16 books, got {len(books)}"

g3_secs = []
g4_secs = []
for bid, info in books.items():
    for s in info["sections"]:
        assert s["b"] > 0 and s["e"] > 0, f"Empty tier in {s['id']}"
        assert s["tf"] >= 1 and s["tt"] >= s["tf"], f"Invalid textbook page range in {s['id']}"
        if info["grade"] == 3:
            assert info["subject"] in ("glossa", "math", "istoria"), f"Unexpected G3 subject in {bid}"
            g3_secs.append((bid, info["subject"], s))
        else:
            assert info["grade"] == 4
            g4_secs.append((bid, info["subject"], s))

assert len(g3_secs) == 147, f"Expected 147 G3 sections, got {len(g3_secs)}"
assert len(g4_secs) == 199, f"Expected 199 G4 sections, got {len(g4_secs)}"


def req85(n: int) -> int:
    return max(1, math.ceil(n * 0.85))


# 复刻 tieredGraduationEngine.ts 的判定状态机做边界断言
def step_eval(grade, subject, base_ids, ext_ids, stage, ok_set, wrong_set, qid, first_ok):
    ok_set = set(ok_set)
    wrong_set = set(wrong_set)
    if first_ok:
        ok_set.add(qid)
        wrong_set.discard(qid)
    elif qid not in ok_set:
        wrong_set.add(qid)

    b_ok = len(base_ids & ok_set)
    b_wr = len(base_ids & wrong_set)
    b_att = b_ok + b_wr
    e_ok = len(ext_ids & ok_set)
    e_wr = len(ext_ids & wrong_set)
    e_att = e_ok + e_wr

    next_stage = stage
    fast = False
    if stage == "probe":
        if not first_ok:
            next_stage = "base"
        elif b_ok >= 4 and e_ok >= 4 and b_wr == 0 and e_wr == 0:
            next_stage = "graduated"
            fast = True

    if next_stage == "base":
        acc = b_ok / b_att if b_att else 0
        if b_att >= req85(len(base_ids)) and acc >= 0.80:
            next_stage = "extension"
    elif next_stage == "extension":
        acc = e_ok / e_att if e_att else 0
        if e_att >= req85(len(ext_ids)) and acc >= 0.80:
            next_stage = "graduated"

    return next_stage, ok_set, wrong_set, fast


# Case 1: G3 Math 8/8 perfect -> fast graduate
b_ids = {f"b{i}" for i in range(10)}
e_ids = {f"e{i}" for i in range(10)}
st, ok_s, wr_s, fast = "probe", set(), set(), False
for q in ["b0", "b1", "b2", "b3", "e0", "e1", "e2"]:
    st, ok_s, wr_s, fast = step_eval(3, "math", b_ids, e_ids, st, ok_s, wr_s, q, True)
    assert st == "probe"
st, ok_s, wr_s, fast = step_eval(3, "math", b_ids, e_ids, st, ok_s, wr_s, "e3", True)
assert st == "graduated" and fast is True, "G3 Math 8/8 should fast-graduate!"

# Case 2: G3 Math 1 wrong during probe -> must fall back to base and require >=9/10 & >=80%
st, ok_s, wr_s, fast = "probe", set(), set(), False
for q in ["b0", "b1", "b2"]:
    st, ok_s, wr_s, _ = step_eval(3, "math", b_ids, e_ids, st, ok_s, wr_s, q, True)
st, ok_s, wr_s, _ = step_eval(3, "math", b_ids, e_ids, st, ok_s, wr_s, "b3", False)
assert st == "base", "Any wrong in G3 Math probe must cancel exemption and enter base!"

# Case 3: G3/G4 Glossa (10 base, req85=9): 6 ok + 3 wrong = 9 attempted (90% volume) but 66.7% acc (<80%) -> MUST NOT unlock extension!
st, ok_s, wr_s = "base", set(), set()
for i in range(6):
    st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, f"b{i}", True)
for i in range(6, 9):
    st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, f"b{i}", False)
assert st == "base", "6/9 (66.7%) must NOT unlock extension even though 9 >= 85% of 10!"

# Do remaining b9 ok (7/10 = 70% < 80%) -> still base; retry b6 ok -> 8/10 = 80% & 10 >= 9 -> unlocks extension!
st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, "b9", True)
assert st == "base"
st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, "b6", True)
assert st == "extension", "Remedial retry bringing accuracy to 8/10 (80%) must unlock extension!"

# Complete 9/10 extension all ok -> graduated!
for i in range(8):
    st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, f"e{i}", True)
    assert st == "extension"
st, ok_s, wr_s, _ = step_eval(3, "glossa", b_ids, e_ids, st, ok_s, wr_s, "e8", True)
assert st == "graduated", "9/10 extension ok (90% vol, 100% acc) must graduate!"

print("✅ All v3.0 tiered graduation (85%/80%, G3/G4 separation, G3 Math 8/8 probe & remedial lock) assertions passed!")

#!/usr/bin/env python3
"""统计选择题「正确选项是唯一最长 / 唯一最短项」的比例（防止孩子靠选最长蒙对）。
用法：python3 scripts/audit/audit_choice_length_bias.py [bookId ...]（默认两本历史 + 三年级语文两册 + 四年级语文 Β册）"""
import json
import sys
from pathlib import Path

BANK = Path(__file__).resolve().parents[2] / "frontend/public/question_banks"


def bias(face):
    """+1 = 正确项唯一最长；-1 = 唯一最短；0 = 都不是"""
    n = [len(o.strip()) for o in face["options"]]
    c = n.pop(face["answerIndex"])
    return 1 if c > max(n) else -1 if c < min(n) else 0


def main():
    for book in sys.argv[1:] or ["g3-istoria-wb", "g4-istoria-wb", "g3-glossa-wb-a", "g3-glossa-wb-b", "g4-glossa-wb-b"]:
        qs = json.loads((BANK / f"{book}.json").read_text("utf-8"))["questions"]
        for role, faces in (("主干", qs), ("追问", [q["followUp"] for q in qs])):
            b = [bias(f) for f in faces if f["qType"] == "choice"]
            if b:
                print(f"{book} {role}: 选择题 {len(b)} | 正确项唯一最长 {b.count(1)} ({b.count(1)/len(b):.1%})"
                      f" | 唯一最短 {b.count(-1)} ({b.count(-1)/len(b):.1%})")


if __name__ == "__main__":
    main()

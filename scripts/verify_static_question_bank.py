#!/usr/bin/env python3
"""Deterministic QA Verifier, Manifest Builder & Markdown Exporter for Static Workbook Banks."""

from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
BANK_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"
MD_DIR = REPO_ROOT / "materials" / "question_banks"

GREEK_RE = re.compile(r"[\u0370-\u03FF\u1F00-\u1FFF]")
EN_RE = re.compile(r"[A-Za-z]{2,}")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")
MIXED_SCRIPT_RE = re.compile(r"(?:[A-Za-z][\u0370-\u03FF\u1F00-\u1FFF]|[\u0370-\u03FF\u1F00-\u1FFF][A-Za-z])")
POLYTONIC_RE = re.compile(r"[\u1F00-\u1FFF]")

EXPECTED_SPECS = {
    "g4-glossa-wb-a": {
        "subject": "glossa",
        "minTotal": 490,
        "expectedUnits": [1, 2, 4, 5, 6, 7],
        "minPerUnit": 60,
    },
    "g4-glossa-wb-b": {
        "subject": "glossa",
        "minTotal": 450,
        "expectedUnits": [9, 10, 11, 13, 14, 16],
        "minPerUnit": 60,
    },
    "g4-math-wb-a": {
        "subject": "math",
        "minTotal": 320,
        "expectedUnits": list(range(1, 17)),
        "minPerUnit": 18,
    },
    "g4-math-wb-b": {
        "subject": "math",
        "minTotal": 300,
        "expectedUnits": list(range(15, 30)),
        "minPerUnit": 18,
    },
    "g4-math-wb-g": {
        "subject": "math",
        "minTotal": 340,
        "expectedUnits": list(range(30, 47)),
        "minPerUnit": 18,
    },
    "g4-math-wb-d": {
        "subject": "math",
        "minTotal": 400,
        "expectedUnits": list(range(47, 67)),
        "minPerUnit": 18,
    },
    "g4-istoria-wb": {
        "subject": "istoria",
        "minTotal": 380,
        "expectedUnits": list(range(1, 48)),
        "minPerUnit": 8,
    },
    "g4-agglika": {
        "subject": "agglika",
        "minTotal": 290,
        "expectedUnits": list(range(1, 12)),
        "minPerUnit": 14,
    },
    "g4-agglika-wb": {
        "subject": "agglika",
        "grade": 4,
        "minTotal": 310,
        "expectedUnits": list(range(1, 12)),
        "minPerUnit": 14,
    },
    "g3-glossa-wb-a": {
        "subject": "glossa",
        "grade": 3,
        "minTotal": 430,
        "expectedUnits": [1, 2, 3, 4, 6, 7],
        "minPerUnit": 40,
    },
    "g3-math-wb-a": {
        "subject": "math",
        "grade": 3,
        "minTotal": 250,
        "expectedUnits": list(range(1, 14)),
        "minPerUnit": 18,
    },
    "g3-math-wb-b": {
        "subject": "math",
        "grade": 3,
        "minTotal": 230,
        "expectedUnits": [*range(14, 21), *range(22, 27)],
        "minPerUnit": 18,
    },
    "g3-math-wb-g": {
        "subject": "math",
        "grade": 3,
        "minTotal": 350,
        "expectedUnits": [*range(27, 39), *range(40, 46)],
        "minPerUnit": 18,
    },
    "g3-math-wb-d": {
        "subject": "math",
        "grade": 3,
        "minTotal": 270,
        "expectedUnits": list(range(46, 60)),
        "minPerUnit": 18,
    },
    "g3-glossa-wb-b": {
        "subject": "glossa",
        "grade": 3,
        "minTotal": 410,
        "expectedUnits": [8, 9, 11, 12, 13],
        "minPerUnit": 60,
    },
    "g3-istoria-wb": {
        "subject": "istoria",
        "grade": 3,
        "minTotal": 410,
        "expectedUnits": list(range(1, 52)),
        "minPerUnit": 8,
    },
}


def norm_key(s: str) -> str:
    return re.sub(r"[\s.,;:!?;«»\"'()\[\]…—–-]+", " ", (s or "").strip().lower()).strip()


def check_subq(
    sub: dict[str, Any],
    qid: str,
    role: str,
    subject: str,
    errors: list[str],
    warnings: list[str],
    answer_idx_counter: Counter[int],
) -> None:
    qt = sub.get("qType")
    if qt not in {"choice", "short_el", "short_zh", "short_en", "math_input"}:
        errors.append(f"[{qid}.{role}] invalid qType: {qt!r}")
        return

    p_el = str(sub.get("promptEl") or "").strip()
    p_zh = str(sub.get("promptZh") or "").strip()
    exp = str(sub.get("expectedAnswer") or "").strip()
    acc = sub.get("acceptableAnswers")
    opts = sub.get("options")
    a_idx = sub.get("answerIndex")

    if subject == "agglika":
        if not p_el or not EN_RE.search(p_el):
            errors.append(f"[{qid}.{role}] agglika promptEl missing English text: {p_el!r}")
    else:
        if not p_el or not GREEK_RE.search(p_el):
            errors.append(f"[{qid}.{role}] promptEl missing Greek text: {p_el!r}")
    if not p_zh or not ZH_RE.search(p_zh):
        errors.append(f"[{qid}.{role}] promptZh missing Chinese text: {p_zh!r}")
    if "|−" in p_el or "|-" in p_el or "|−" in p_zh or "|-" in p_zh:
        errors.append(f"[{qid}.{role}] absolute-value notation leak inappropriate for G3-4: {p_el!r}")
    if not exp:
        errors.append(f"[{qid}.{role}] empty expectedAnswer")
        return

    if not isinstance(acc, list) or exp not in acc:
        errors.append(f"[{qid}.{role}] acceptableAnswers must contain expectedAnswer")

    # Check accidental answer leak inside promptZh (when expected answer isn't already given in promptEl)
    if (
        len(exp) >= 2
        and GREEK_RE.search(exp)
        and exp.lower() in p_zh.lower()
        and exp.lower() not in p_el.lower()
    ):
        errors.append(f"[{qid}.{role}] answer leak in promptZh (absent from promptEl): exp={exp!r}")
    if (
        qt == "short_en"
        and len(exp) >= 2
        and re.search(rf"\b{re.escape(exp)}\b", p_zh, re.I)
        and exp.lower() not in p_el.lower()
    ):
        errors.append(f"[{qid}.{role}] English answer leak in promptZh: exp={exp!r}")

    if qt == "choice":
        if not isinstance(opts, list) or len(opts) != 4:
            errors.append(f"[{qid}.{role}] choice must have 4 options, got {len(opts) if isinstance(opts, list) else type(opts)}")
            return
        cleaned = [str(o).strip() for o in opts]
        if any(not o for o in cleaned) or len(set(cleaned)) != 4:
            errors.append(f"[{qid}.{role}] choice options must be 4 distinct non-empty strings: {cleaned}")
            return
        if not isinstance(a_idx, int) or not (0 <= a_idx <= 3):
            errors.append(f"[{qid}.{role}] invalid answerIndex {a_idx!r}")
            return
        if cleaned[a_idx] != exp:
            errors.append(f"[{qid}.{role}] options[{a_idx}]={cleaned[a_idx]!r} != expectedAnswer={exp!r}")
            return
        answer_idx_counter[a_idx] += 1
    else:
        if opts != []:
            errors.append(f"[{qid}.{role}] non-choice question must have empty options [], got {opts!r}")
        if a_idx != -1:
            errors.append(f"[{qid}.{role}] non-choice question must have answerIndex=-1, got {a_idx!r}")
        if qt == "short_el":
            if not GREEK_RE.search(exp):
                errors.append(f"[{qid}.{role}] short_el expectedAnswer missing Greek: {exp!r}")
            if len(exp.split()) > 5:
                errors.append(f"[{qid}.{role}] short_el expectedAnswer too long (>5 words): {exp!r}")
        elif qt == "short_en":
            if not re.search(r"[A-Za-z]", exp):
                errors.append(f"[{qid}.{role}] short_en expectedAnswer missing English letters: {exp!r}")
            if len(exp.split()) > 5:
                errors.append(f"[{qid}.{role}] short_en expectedAnswer too long (>5 words): {exp!r}")
        elif qt == "short_zh":
            if not ZH_RE.search(exp):
                errors.append(f"[{qid}.{role}] short_zh expectedAnswer missing Chinese: {exp!r}")
            if len(exp) > 24:
                errors.append(f"[{qid}.{role}] short_zh expectedAnswer too long (>24 chars): {exp!r}")
        elif qt == "math_input":
            if not re.search(r"\d", exp):
                errors.append(f"[{qid}.{role}] math_input expectedAnswer has no digit: {exp!r}")


def verify_book(book_id: str, allow_partial: bool = False) -> tuple[dict[str, Any], list[str], list[str]]:
    path = BANK_DIR / f"{book_id}.json"
    errors: list[str] = []
    warnings: list[str] = []
    if not path.exists():
        return {}, [f"Missing bank JSON: {path}"], []

    data = json.loads(path.read_text(encoding="utf-8"))
    qs = data.get("questions")
    if not isinstance(qs, list):
        return {}, [f"{book_id}: missing 'questions' array"], []

    spec = EXPECTED_SPECS[book_id]
    if not allow_partial and len(qs) < spec["minTotal"]:
        errors.append(f"{book_id}: totalQuestions={len(qs)} < required {spec['minTotal']}")

    seen_ids: set[str] = set()
    seen_prompts: set[str] = set()
    seen_fu_prompts: set[str] = set()
    tier_counts: Counter[str] = Counter()
    unit_counts: Counter[int] = Counter()
    unit_tier_counts: dict[int, Counter[str]] = {}
    qtype_counts: Counter[str] = Counter()
    main_idx_dist: Counter[int] = Counter()
    fu_idx_dist: Counter[int] = Counter()

    for idx, q in enumerate(qs):
        qid = str(q.get("id") or f"idx-{idx}")
        if qid in seen_ids:
            errors.append(f"[{qid}] duplicate id")
        seen_ids.add(qid)

        if q.get("bookId") != book_id or q.get("grade") != spec.get("grade", 4) or q.get("subject") != spec["subject"]:
            errors.append(f"[{qid}] invalid bookId/grade/subject metadata")

        tier = str(q.get("tier") or "")
        if tier not in {"base", "extension"}:
            errors.append(f"[{qid}] invalid tier {tier!r}")
        else:
            tier_counts[tier] += 1

        unit = q.get("unit")
        if not isinstance(unit, int):
            errors.append(f"[{qid}] invalid unit {unit!r}")
        else:
            unit_counts[unit] += 1
            unit_tier_counts.setdefault(unit, Counter())[tier] += 1

        q_blob = json.dumps(q, ensure_ascii=False)
        if MIXED_SCRIPT_RE.search(q_blob):
            errors.append(f"[{qid}] Latin+Greek homoglyph mix detected: {MIXED_SCRIPT_RE.findall(q_blob)}")
        if POLYTONIC_RE.search(q_blob):
            errors.append(f"[{qid}] Polytonic Greek char detected: {POLYTONIC_RE.findall(q_blob)}")

        pk = norm_key(str(q.get("promptEl") or ""))
        if pk in seen_prompts:
            errors.append(f"[{qid}] duplicate main promptEl: {q.get('promptEl')!r}")
        seen_prompts.add(pk)

        qtype_counts[str(q.get("qType") or "")] += 1
        check_subq(q, qid, "main", spec["subject"], errors, warnings, main_idx_dist)

        exp_obj = q.get("explanation")
        if not isinstance(exp_obj, dict):
            errors.append(f"[{qid}] missing explanation object")
        else:
            for k in ("coreRuleZh", "stepByStepZh", "trapTipZh"):
                val = str(exp_obj.get(k) or "").strip()
                if len(val) < 6 or not ZH_RE.search(val):
                    errors.append(f"[{qid}] invalid explanation.{k}: {val!r}")

        fu = q.get("followUp")
        if not isinstance(fu, dict):
            errors.append(f"[{qid}] missing followUp")
        else:
            check_subq(fu, qid, "followUp", spec["subject"], errors, warnings, fu_idx_dist)
            fuk = norm_key(str(fu.get("promptEl") or ""))
            if fuk == pk:
                errors.append(f"[{qid}] followUp promptEl identical to main")
            if fuk in seen_fu_prompts:
                errors.append(f"[{qid}] duplicate followUp promptEl: {fu.get('promptEl')!r}")
            seen_fu_prompts.add(fuk)
            fu_exp = str(fu.get("explanationZh") or "").strip()
            if len(fu_exp) < 8 or not ZH_RE.search(fu_exp):
                errors.append(f"[{qid}] invalid followUp.explanationZh: {fu_exp!r}")

    total = len(qs)
    if total > 0:
        base_ratio = tier_counts["base"] / total
        if not (0.45 <= base_ratio <= 0.55):
            errors.append(f"{book_id}: base ratio {base_ratio:.3f} outside [0.45, 0.55]")

    for label, dist in (("main", main_idx_dist), ("followUp", fu_idx_dist)):
        tot_choice = sum(dist.values())
        if tot_choice >= 20:
            for opt_i in range(4):
                ratio = dist[opt_i] / tot_choice
                if not (0.20 <= ratio <= 0.30):
                    errors.append(
                        f"{book_id} ({label}): choice index {opt_i} ratio={ratio:.3f} ({dist[opt_i]}/{tot_choice}) outside [0.20, 0.30]"
                    )

    if not allow_partial:
        for u in spec["expectedUnits"]:
            uc = unit_counts[u]
            if uc < spec["minPerUnit"]:
                errors.append(f"{book_id} Unit {u}: count={uc} < {spec['minPerUnit']}")
            if unit_tier_counts.get(u, Counter())["base"] == 0 or unit_tier_counts.get(u, Counter())["extension"] == 0:
                errors.append(f"{book_id} Unit {u}: missing base or extension tier")

    stats = {
        "bookId": book_id,
        "subject": data.get("subject", "glossa"),
        "grade": data.get("grade", 4),
        "shortTitle": data.get("shortTitle", book_id),
        "zhTitle": data.get("zhTitle", book_id),
        "totalQuestions": total,
        "totalFaces": total * 2,
        "baseCount": tier_counts["base"],
        "extensionCount": tier_counts["extension"],
        "qTypes": dict(qtype_counts),
        "mainChoiceDist": {str(i): main_idx_dist[i] for i in range(4)},
        "followUpChoiceDist": {str(i): fu_idx_dist[i] for i in range(4)},
        "units": [
            {
                "unit": u,
                "total": unit_counts[u],
                "base": unit_tier_counts.get(u, Counter())["base"],
                "extension": unit_tier_counts.get(u, Counter())["extension"],
            }
            for u in sorted(unit_counts.keys())
        ],
        "jsonBytes": path.stat().st_size,
    }
    return stats, errors, warnings


def export_markdown(book_id: str, stats: dict[str, Any]) -> Path:
    data = json.loads((BANK_DIR / f"{book_id}.json").read_text(encoding="utf-8"))
    qs = data["questions"]

    MD_DIR.mkdir(parents=True, exist_ok=True)
    md_path = MD_DIR / f"{book_id}.md"

    lines: list[str] = [
        f"# {data.get('zhTitle', book_id)} ({book_id}) · 静默双倍离线题库",
        "",
        f"> 生成时间：`{data.get('generatedAt', '')}` | 主练题：**{len(qs)} 道**（含变式巩固共 **{len(qs)*2} 题面**）| 校内基础 `base`: **{stats['baseCount']}** · 示范校拔高 `extension`: **{stats['extensionCount']}**",
        "",
        "## 单元分布总览",
        "",
        "| 单元 | 基础巩固 (`base`) | 拔高拓展 (`extension`) | 合计主练题 |",
        "| --- | ---: | ---: | ---: |",
    ]
    for u in stats["units"]:
        lines.append(f"| Ενότητα {u['unit']} | {u['base']} | {u['extension']} | {u['total']} |")
    lines.append("")

    prompt_lang_label = "英语" if data.get("subject") == "agglika" else "希腊语"
    cur_unit = None
    for q in qs:
        if q["unit"] != cur_unit:
            cur_unit = q["unit"]
            lines.append(f"## {q['unitTitle']}")
            lines.append("")

        tier_label = "基础强化 base" if q["tier"] == "base" else "名校拔高 extension"
        lines.append(f"### `{q['id']}` · [{tier_label}] · p.{q['fromPage']}–{q['toPage']} · {q['topicZh']}")
        lines.append("")
        lines.append(f"- **题干（{prompt_lang_label}）**：{q['promptEl']}")
        lines.append(f"- **中文引导**：{q['promptZh']}")
        if q["qType"] == "choice":
            opts_fmt = " / ".join(f"**{chr(65+i)}.** {o}" for i, o in enumerate(q["options"]))
            lines.append(f"- **选项**：{opts_fmt}")
            lines.append(f"- **标准答案**：**{chr(65 + q['answerIndex'])}.** `{q['expectedAnswer']}`")
        else:
            lines.append(f"- **题型**：`{q['qType']}` | **标准答案**：`{q['expectedAnswer']}` | **容错接受**：{', '.join(f'`{a}`' for a in q['acceptableAnswers'])}")

        exp = q["explanation"]
        lines.append(f"- **核心规则**：{exp['coreRuleZh']}")
        lines.append(f"- **分步解析**：{exp['stepByStepZh']}")
        lines.append(f"- **易错提醒**：{exp['trapTipZh']}")

        fu = q["followUp"]
        if fu["qType"] == "choice":
            fu_ans = f"**{chr(65 + fu['answerIndex'])}.** `{fu['expectedAnswer']}`"
            fu_opts = " / ".join(f"{chr(65+i)}. {o}" for i, o in enumerate(fu["options"]))
            lines.append(f"- **变式巩固 (`followUp`)**：{fu['promptEl']}（{fu['promptZh']}） | 选项：{fu_opts} | 答案：{fu_ans} | 解析：{fu['explanationZh']}")
        else:
            lines.append(f"- **变式巩固 (`followUp`, `{fu['qType']}`)**：{fu['promptEl']}（{fu['promptZh']}） | 答案：`{fu['expectedAnswer']}` | 解析：{fu['explanationZh']}")
        lines.append("")

    md_path.write_text("\n".join(lines), encoding="utf-8")
    return md_path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--books",
        nargs="+",
        default=[
            "g4-glossa-wb-a",
            "g4-glossa-wb-b",
            "g4-math-wb-a",
            "g4-math-wb-b",
            "g4-math-wb-g",
            "g4-math-wb-d",
            "g4-istoria-wb",
            "g4-agglika",
            "g4-agglika-wb",
            "g3-glossa-wb-a",
            "g3-glossa-wb-b",
            "g3-math-wb-a",
            "g3-math-wb-b",
            "g3-math-wb-g",
            "g3-math-wb-d",
            "g3-istoria-wb",
        ],
    )
    parser.add_argument("--allow-partial", action="store_true")
    parser.add_argument("--no-export", action="store_true")
    args = parser.parse_args()

    all_errors: list[str] = []
    all_warnings: list[str] = []
    manifest_books: dict[str, Any] = {}
    total_main = 0

    for book_id in args.books:
        stats, errs, warns = verify_book(book_id, allow_partial=args.allow_partial)
        all_errors.extend(errs)
        all_warnings.extend(warns)
        if stats:
            manifest_books[book_id] = stats
            total_main += stats["totalQuestions"]
            print(
                f"[QA] {book_id}: total={stats['totalQuestions']} ({stats['totalFaces']} faces), "
                f"base={stats['baseCount']}, ext={stats['extensionCount']}, "
                f"choiceDist(main)={stats['mainChoiceDist']}, choiceDist(fu)={stats['followUpChoiceDist']}, "
                f"json={stats['jsonBytes']/1024:.1f}KB"
            )
            for u in stats["units"]:
                print(f"     Unit {u['unit']:2d}: total={u['total']:3d} (base={u['base']}, ext={u['extension']})")
            if not args.no_export:
                md_p = export_markdown(book_id, stats)
                print(f"     -> Exported Markdown: {md_p.relative_to(REPO_ROOT)} ({md_p.stat().st_size/1024:.1f}KB)")

    if not args.allow_partial and len(args.books) == 16 and total_main < 5960:
        all_errors.append(f"Combined Batch 1-8 total={total_main} < required 5960")
    elif not args.allow_partial and len(args.books) == 15 and total_main < 5540:
        all_errors.append(f"Combined Batch 1-7 total={total_main} < required 5540")
    elif not args.allow_partial and len(args.books) == 11 and total_main < 4400:
        all_errors.append(f"Combined Batch 1-6 total={total_main} < required 4400")
    elif not args.allow_partial and len(args.books) == 9 and total_main < 3560:
        all_errors.append(f"Combined Batch 1-5 total={total_main} < required 3560")
    elif not args.allow_partial and len(args.books) == 7 and total_main < 2960:
        all_errors.append(f"Combined Batch 1+2+3+4 total={total_main} < required 2960")
    elif not args.allow_partial and len(args.books) == 6 and total_main < 2480:
        all_errors.append(f"Combined Batch 1+2+3 total={total_main} < required 2480")
    elif not args.allow_partial and len(args.books) == 4 and total_main < 1700:
        all_errors.append(f"Combined Batch 1+2 total={total_main} < required 1700")
    elif not args.allow_partial and set(args.books) == {"g4-glossa-wb-a", "g4-glossa-wb-b"} and total_main < 960:
        all_errors.append(f"Combined Batch 1 total={total_main} < required 960")

    if not args.no_export and manifest_books:
        manifest_path = BANK_DIR / "manifest.json"
        manifest_path.write_text(
            json.dumps(
                {
                    "schemaVersion": "1.0",
                    "updatedAt": datetime.now(timezone.utc).isoformat(),
                    "totalMainQuestions": total_main,
                    "totalFaces": total_main * 2,
                    "books": manifest_books,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
        print(f"[QA] Updated manifest: {manifest_path.relative_to(REPO_ROOT)}")

    if all_warnings:
        print(f"\n[WARNINGS: {len(all_warnings)}]")
        for w in all_warnings[:20]:
            print("  WARN:", w)

    if all_errors:
        print(f"\n[ERRORS: {len(all_errors)}]", file=sys.stderr)
        for e in all_errors[:40]:
            print("  ERR:", e, file=sys.stderr)
        return 1

    print("\n[QA PASS] 0 errors across all checked static workbook banks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

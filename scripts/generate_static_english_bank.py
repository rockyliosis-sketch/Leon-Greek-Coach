#!/usr/bin/env python3
"""Offline Context Extractor, Validator & Assembler for Static Grade 4 English Banks (Batch 5).

Builds balanced 2x question banks (1x base + 1x A2/Flyers-bridge extension) for
both Pupil's Book (g4-agglika: 300 Qs) and Activity Book (g4-agglika-wb: 320 Qs).
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import random
import re
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
CKPT_DIR = Path(
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch/batch5_ckpt"
)
TEXTBOOK_DIR = REPO_ROOT / "frontend" / "public" / "textbooks"
CATALOG_PATH = REPO_ROOT / "frontend" / "src" / "data" / "school_textbooks_catalog.json"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"

EN_RE = re.compile(r"[A-Za-z]{2,}")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")
MIXED_SCRIPT_RE = re.compile(r"(?:[A-Za-z][\u0370-\u03FF\u1F00-\u1FFF]|[\u0370-\u03FF\u1F00-\u1FFF][A-Za-z])")
POLYTONIC_RE = re.compile(r"[\u1F00-\u1FFF]")

WINDOWS_BY_BOOK: dict[str, list[dict[str, Any]]] = {
    "g4-agglika": [
        {"unit": 1, "fromPage": 9, "toPage": 13, "targetPerTier": 7, "unitTitle": "Unit 1 · Lesson 1: A new student in class"},
        {"unit": 1, "fromPage": 14, "toPage": 20, "targetPerTier": 7, "unitTitle": "Unit 1 · Lesson 2-3: My timetable & Self-Assessment"},
        {"unit": 2, "fromPage": 21, "toPage": 25, "targetPerTier": 7, "unitTitle": "Unit 2 · Lesson 1: My favourite sport"},
        {"unit": 2, "fromPage": 26, "toPage": 32, "targetPerTier": 7, "unitTitle": "Unit 2 · Lesson 2-3: Have you got a hobby? & Self-Assessment"},
        {"unit": 3, "fromPage": 33, "toPage": 37, "targetPerTier": 7, "unitTitle": "Unit 3 · Lesson 1: My country"},
        {"unit": 3, "fromPage": 38, "toPage": 44, "targetPerTier": 7, "unitTitle": "Unit 3 · Lesson 2-3: My city & Self-Assessment"},
        {"unit": 4, "fromPage": 45, "toPage": 49, "targetPerTier": 7, "unitTitle": "Unit 4 · Lesson 1: Happy Birthday!"},
        {"unit": 4, "fromPage": 50, "toPage": 56, "targetPerTier": 7, "unitTitle": "Unit 4 · Lesson 2-3: What's the weather like? & Self-Assessment"},
        {"unit": 5, "fromPage": 57, "toPage": 61, "targetPerTier": 7, "unitTitle": "Unit 5 · Lesson 1: It's only a dream! (Habits)"},
        {"unit": 5, "fromPage": 62, "toPage": 68, "targetPerTier": 7, "unitTitle": "Unit 5 · Lesson 2-3: British customs & Self-Assessment"},
        {"unit": 6, "fromPage": 69, "toPage": 73, "targetPerTier": 7, "unitTitle": "Unit 6 · Lesson 1: My pet"},
        {"unit": 6, "fromPage": 74, "toPage": 80, "targetPerTier": 7, "unitTitle": "Unit 6 · Lesson 2-3: Sea Turtle Rescue & Self-Assessment"},
        {"unit": 7, "fromPage": 81, "toPage": 85, "targetPerTier": 7, "unitTitle": "Unit 7 · Lesson 1: Helping around the house"},
        {"unit": 7, "fromPage": 86, "toPage": 92, "targetPerTier": 7, "unitTitle": "Unit 7 · Lesson 2-3: What do you do? & Self-Assessment"},
        {"unit": 8, "fromPage": 93, "toPage": 97, "targetPerTier": 7, "unitTitle": "Unit 8 · Lesson 1: At the park"},
        {"unit": 8, "fromPage": 98, "toPage": 104, "targetPerTier": 7, "unitTitle": "Unit 8 · Lesson 2-3: Road safety & Self-Assessment"},
        {"unit": 9, "fromPage": 105, "toPage": 109, "targetPerTier": 7, "unitTitle": "Unit 9 · Lesson 1: At the supermarket"},
        {"unit": 9, "fromPage": 110, "toPage": 116, "targetPerTier": 7, "unitTitle": "Unit 9 · Lesson 2-3: Let's make some sandwiches & Self-Assessment"},
        {"unit": 10, "fromPage": 117, "toPage": 121, "targetPerTier": 7, "unitTitle": "Unit 10 · Lesson 1: Our yearbook"},
        {"unit": 10, "fromPage": 122, "toPage": 129, "targetPerTier": 7, "unitTitle": "Unit 10 · Lesson 2-3: Dairy the fairy & Self-Assessment"},
        {"unit": 11, "fromPage": 130, "toPage": 160, "targetPerTier": 10, "unitTitle": "Appendix I–III · Work at Your Own Pace & My Grammar Corner"},
    ],
    "g4-agglika-wb": [
        {"unit": 1, "fromPage": 7, "toPage": 10, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 1 Lesson 1"},
        {"unit": 1, "fromPage": 11, "toPage": 14, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 1 Lesson 2-3"},
        {"unit": 2, "fromPage": 15, "toPage": 17, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 2 Lesson 1"},
        {"unit": 2, "fromPage": 18, "toPage": 21, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 2 Lesson 2-3"},
        {"unit": 3, "fromPage": 22, "toPage": 24, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 3 Lesson 1"},
        {"unit": 3, "fromPage": 25, "toPage": 29, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 3 Lesson 2-3"},
        {"unit": 4, "fromPage": 30, "toPage": 34, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 4 Lesson 1"},
        {"unit": 4, "fromPage": 35, "toPage": 38, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 4 Lesson 2-3"},
        {"unit": 5, "fromPage": 39, "toPage": 42, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 5 Lesson 1"},
        {"unit": 5, "fromPage": 43, "toPage": 46, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 5 Lesson 2-3"},
        {"unit": 6, "fromPage": 47, "toPage": 50, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 6 Lesson 1"},
        {"unit": 6, "fromPage": 51, "toPage": 54, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 6 Lesson 2-3"},
        {"unit": 7, "fromPage": 55, "toPage": 57, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 7 Lesson 1"},
        {"unit": 7, "fromPage": 58, "toPage": 61, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 7 Lesson 2-3"},
        {"unit": 8, "fromPage": 62, "toPage": 65, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 8 Lesson 1"},
        {"unit": 8, "fromPage": 66, "toPage": 69, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 8 Lesson 2-3"},
        {"unit": 9, "fromPage": 70, "toPage": 73, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 9 Lesson 1"},
        {"unit": 9, "fromPage": 74, "toPage": 77, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 9 Lesson 2-3"},
        {"unit": 10, "fromPage": 78, "toPage": 79, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 10 Lesson 1"},
        {"unit": 10, "fromPage": 80, "toPage": 83, "targetPerTier": 7, "unitTitle": "Activity Book · Unit 10 Lesson 2-3"},
        {"unit": 11, "fromPage": 84, "toPage": 93, "targetPerTier": 10, "unitTitle": "Activity Book · Appendix I (Units 1–5)"},
        {"unit": 11, "fromPage": 94, "toPage": 103, "targetPerTier": 10, "unitTitle": "Activity Book · Appendix I (Units 6–10)"},
    ],
}

FORBIDDEN_DANGLING_EN_RE = re.compile(
    r"(?:look\s+at\s+the\s+(?:picture|pictures|photo|map|flags?|clocks?|signs?)\b|"
    r"\blisten\s+and\s+(?:tick|circle|match|write|sing|number)\b|"
    r"\bmatch\s+the\s+pictures?\s+to\b|"
    r"\bon\s+page\s+\d+\b|\bin\s+exercise\s+\d+\b)",
    re.I,
)

FORBIDDEN_PERSONAL_EN_RE = re.compile(
    r"(?:what\s+does\s+your\s+(?:mother|father|mum|dad)\s+do\?|"
    r"when\s+is\s+your\s+birthday\?|"
    r"what\s+is\s+there\s+in\s+your\s+(?:town|area|classroom|school)\?|"
    r"write\s+about\s+yourself\b|make\s+a\s+poster\s+about)",
    re.I,
)

CONTRACTION_PAIRS: list[tuple[str, str]] = [
    ("don't", "do not"),
    ("doesn't", "does not"),
    ("didn't", "did not"),
    ("isn't", "is not"),
    ("aren't", "are not"),
    ("wasn't", "was not"),
    ("weren't", "were not"),
    ("can't", "cannot"),
    ("cannot", "can not"),
    ("mustn't", "must not"),
    ("haven't", "have not"),
    ("hasn't", "has not"),
    ("won't", "will not"),
    ("i'm", "i am"),
    ("you're", "you are"),
    ("he's", "he is"),
    ("she's", "she is"),
    ("it's", "it is"),
    ("we're", "we are"),
    ("they're", "they are"),
    ("there's", "there is"),
    ("what's", "what is"),
    ("let's", "let us"),
]

UK_US_PAIRS: list[tuple[str, str]] = [
    ("favourite", "favorite"),
    ("colour", "color"),
    ("colours", "colors"),
    ("centre", "center"),
    ("theatre", "theater"),
    ("travelling", "traveling"),
    ("programme", "program"),
    ("mum", "mom"),
    ("maths", "math"),
    ("grey", "gray"),
    ("organisation", "organization"),
    ("organisations", "organizations"),
    ("o'clock", "oclock"),
]

NUMBER_WORDS: dict[str, str] = {
    "twenty": "20", "thirty": "30", "forty": "40", "fifty": "50",
    "sixty": "60", "seventy": "70", "eighty": "80", "ninety": "90",
    "one hundred": "100", "a hundred": "100",
}


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def normalize_text(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def norm_key(s: str) -> str:
    return re.sub(r"[\s.,;:!?;«»\"'()\[\]…—–-]+", " ", (s or "").strip().lower()).strip()


def clean_str_list(items: Any) -> list[str]:
    if not isinstance(items, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for it in items:
        txt = normalize_text(str(it))
        if txt and txt not in seen:
            seen.add(txt)
            out.append(txt)
    return out


def enrich_english_acceptable(
    q_type: str, expected: str, acceptable: list[str], prompt_el: str = ""
) -> list[str]:
    out: list[str] = []
    words_only = q_type == "short_en" and "word" in prompt_el.lower() and not re.fullmatch(r"\d+", expected.strip())
    for x in [expected, *acceptable]:
        nx = normalize_text(x).replace("’", "'").replace("‘", "'")
        if words_only and re.fullmatch(r"\d+", nx):
            continue
        if nx and nx not in out:
            out.append(nx)

    if q_type == "short_en":
        seeds = list(out)
        for s in seeds:
            low = s.lower()
            if low not in out:
                out.append(low)
            hyphen_space = re.sub(r"\s+", " ", re.sub(r"\s*-\s*", " ", low)).strip()
            if hyphen_space and hyphen_space not in out:
                out.append(hyphen_space)
            no_punct = re.sub(r"\s+", " ", re.sub(r"[,;:.!?]+", "", low)).strip()
            if no_punct and no_punct not in out:
                out.append(no_punct)
            for short_c, long_c in CONTRACTION_PAIRS:
                v1 = re.sub(rf"\b{re.escape(short_c)}\b", long_c, low)
                v2 = re.sub(rf"\b{re.escape(long_c)}\b", short_c, low)
                for v in (v1, v2):
                    if v != low and v not in out:
                        out.append(v)
            for uk, us in UK_US_PAIRS:
                v1 = re.sub(rf"\b{re.escape(uk)}\b", us, low)
                v2 = re.sub(rf"\b{re.escape(us)}\b", uk, low)
                for v in (v1, v2):
                    if v != low and v not in out:
                        out.append(v)
            if not words_only and low in NUMBER_WORDS and NUMBER_WORDS[low] not in out:
                out.append(NUMBER_WORDS[low])
    elif q_type == "short_zh":
        stripped = re.sub(r"[（(][^）)]*[）)]", "", expected).strip()
        if stripped and stripped not in out:
            out.append(stripped)
    return out


def validate_subquestion(raw: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    q_type = str(raw.get("qType") or "").strip()
    if q_type not in {"choice", "short_en", "short_zh"}:
        return None, f"bad_qType_{q_type!r}"

    prompt_el = normalize_text(str(raw.get("promptEl") or ""))
    prompt_zh = normalize_text(str(raw.get("promptZh") or ""))
    expected = normalize_text(str(raw.get("expectedAnswer") or ""))

    if len(prompt_el) < 6 or len(prompt_zh) < 4 or not expected:
        return None, "empty_prompt_or_answer"
    if not EN_RE.search(prompt_el):
        return None, "promptEl_no_english"
    if not ZH_RE.search(prompt_zh):
        return None, "promptZh_no_zh"
    if FORBIDDEN_DANGLING_EN_RE.search(prompt_el):
        return None, f"forbidden_dangling_visual:{FORBIDDEN_DANGLING_EN_RE.findall(prompt_el)}"
    if FORBIDDEN_PERSONAL_EN_RE.search(prompt_el):
        return None, f"forbidden_personal:{FORBIDDEN_PERSONAL_EN_RE.findall(prompt_el)}"

    # Answer leaks in promptZh
    if (
        q_type == "short_en"
        and len(expected) >= 2
        and re.search(rf"\b{re.escape(expected)}\b", prompt_zh, re.I)
        and expected.lower() not in prompt_el.lower()
    ):
        return None, f"en_answer_leak_in_promptZh:{expected!r}"
    if (
        q_type == "short_zh"
        and len(expected) >= 2
        and expected in prompt_zh
    ):
        return None, f"zh_answer_leak_in_promptZh:{expected!r}"
    if len(expected) > 100:
        return None, "expected_too_long"

    acceptable = enrich_english_acceptable(
        q_type, expected, clean_str_list(raw.get("acceptableAnswers")), prompt_el
    )

    if q_type == "choice":
        opts = clean_str_list(raw.get("options"))
        if len(opts) != 4:
            return None, f"choice_opts_count_{len(opts)}"
        idx = raw.get("answerIndex")
        if expected in opts:
            actual_idx = opts.index(expected)
        elif isinstance(idx, int) and 0 <= idx < 4:
            expected = opts[idx]
            actual_idx = idx
            if expected not in acceptable:
                acceptable.insert(0, expected)
        else:
            return None, "choice_expected_not_in_opts"
        if any(len(o) > 110 or ("以上" in o and len(o) <= 6) for o in opts):
            return None, "choice_degenerate_opt"
        return {
            "qType": "choice",
            "promptEl": prompt_el,
            "promptZh": prompt_zh,
            "options": opts,
            "answerIndex": actual_idx,
            "expectedAnswer": expected,
            "acceptableAnswers": acceptable,
        }, "ok"

    if q_type == "short_en":
        if not re.search(r"[A-Za-z]", expected):
            return None, f"short_en_no_ascii:{expected!r}"
        if len(expected.split()) > 5:
            return None, f"short_en_too_long:{expected!r}"
        if not any(ch in prompt_el for ch in ("____", "→", ":", ";", "?")):
            return None, "short_en_unclear_cloze"
    elif q_type == "short_zh":
        if not ZH_RE.search(expected):
            return None, "short_zh_no_zh"
        if len(expected) > 24:
            return None, f"short_zh_too_long:{expected!r}"

    return {
        "qType": q_type,
        "promptEl": prompt_el,
        "promptZh": prompt_zh,
        "options": [],
        "answerIndex": -1,
        "expectedAnswer": expected,
        "acceptableAnswers": acceptable,
    }, "ok"


def validate_and_normalize_item(
    raw: dict[str, Any],
    book_id: str,
    win: dict[str, Any],
    tier: str,
) -> tuple[dict[str, Any] | None, str]:
    main_norm, reason = validate_subquestion(raw)
    if not main_norm:
        return None, f"main:{reason}"

    fu_raw = raw.get("followUp")
    if not isinstance(fu_raw, dict):
        return None, "no_followup"
    fu_norm, fu_reason = validate_subquestion(fu_raw)
    if not fu_norm:
        return None, f"fu:{fu_reason}"
    if norm_key(main_norm["promptEl"]) == norm_key(fu_norm["promptEl"]):
        return None, "fu_same_as_main"

    fu_exp_zh = normalize_text(str(fu_raw.get("explanationZh") or ""))
    if len(fu_exp_zh) < 10 or not ZH_RE.search(fu_exp_zh):
        return None, "bad_fu_explanationZh"
    fu_norm["explanationZh"] = fu_exp_zh

    exp_raw = raw.get("explanation") or {}
    core = normalize_text(str(exp_raw.get("coreRuleZh") or ""))
    step = normalize_text(str(exp_raw.get("stepByStepZh") or ""))
    trap = normalize_text(str(exp_raw.get("trapTipZh") or ""))
    if any(len(x) < 8 or not ZH_RE.search(x) for x in (core, step, trap)):
        return None, "bad_explanation"

    key_terms: list[dict[str, str]] = []
    for kt in raw.get("keyTerms") or []:
        if isinstance(kt, dict) and kt.get("el") and kt.get("zh"):
            el_t = normalize_text(str(kt["el"]))
            zh_t = normalize_text(str(kt["zh"]))
            if EN_RE.search(el_t) and ZH_RE.search(zh_t):
                key_terms.append({"el": el_t, "zh": zh_t})
    key_terms = key_terms[:5]

    slug = re.sub(r"[^a-z0-9-]+", "-", str(raw.get("conceptSlug") or "").strip().lower()).strip("-")
    if not slug:
        slug = f"{book_id}-u{win['unit']:02d}-{tier[:4]}-{abs(hash(main_norm['promptEl'])) % 9999:04d}"
    topic_zh = normalize_text(str(raw.get("topicZh") or "英语核心巩固"))
    if not ZH_RE.search(topic_zh):
        return None, f"bad_topicZh:{topic_zh!r}"

    item: dict[str, Any] = {
        "tier": tier,
        "subject": "agglika",
        "grade": 4,
        "bookId": book_id,
        "unit": win["unit"],
        "unitTitle": win["unitTitle"],
        "fromPage": win["fromPage"],
        "toPage": win["toPage"],
        "conceptSlug": slug[:72],
        "topicZh": topic_zh[:32],
        "qType": main_norm["qType"],
        "promptEl": main_norm["promptEl"],
        "promptZh": main_norm["promptZh"],
        "options": main_norm["options"],
        "answerIndex": main_norm["answerIndex"],
        "expectedAnswer": main_norm["expectedAnswer"],
        "acceptableAnswers": main_norm["acceptableAnswers"],
        "keyTerms": key_terms,
        "explanation": {
            "coreRuleZh": core,
            "stepByStepZh": step,
            "trapTipZh": trap,
        },
        "followUp": fu_norm,
    }

    blob = json.dumps(item, ensure_ascii=False)
    if MIXED_SCRIPT_RE.search(blob):
        return None, f"mixed_script:{MIXED_SCRIPT_RE.findall(blob)}"
    if POLYTONIC_RE.search(blob):
        return None, f"polytonic:{POLYTONIC_RE.findall(blob)}"

    return item, "ok"


def ckpt_filename(book_id: str, win: dict[str, Any], tier: str) -> str:
    return f"{book_id}_u{win['unit']:02d}_p{win['fromPage']}_{win['toPage']}_{tier}.json"


def dump_unit_mode(u_start: int, u_end: int) -> int:
    tb_pages = load_json(TEXTBOOK_DIR / "g4-agglika.json").get("pages", {})
    wb_pages = load_json(TEXTBOOK_DIR / "g4-agglika-wb.json").get("pages", {})
    for u in range(u_start, u_end + 1):
        print("=" * 72)
        print(f"GRADE 4 ENGLISH UNIT {u:02d}")
        for bid, pages_map in (("g4-agglika", tb_pages), ("g4-agglika-wb", wb_pages)):
            wins = [w for w in WINDOWS_BY_BOOK[bid] if w["unit"] == u]
            for w in wins:
                print(
                    f"--- {bid} | p.{w['fromPage']}-{w['toPage']} | targetPerTier={w['targetPerTier']} "
                    f"| ckpt={ckpt_filename(bid, w, 'base')} & _extension.json ---"
                )
                for p in range(w["fromPage"], w["toPage"] + 1):
                    txt = (pages_map.get(str(p)) or "").strip()
                    if txt:
                        print(f"[{bid} p.{p}]\n{txt}")
    return 0


def validate_ckpt_mode(ckpt_path_str: str) -> int:
    ckpt_path = Path(ckpt_path_str)
    if not ckpt_path.exists():
        print(f"FAIL: Missing file {ckpt_path}", file=sys.stderr)
        return 1
    data = load_json(ckpt_path)
    book_id = str(data.get("bookId") or "")
    unit = int(data.get("unit") or 0)
    from_page = int(data.get("fromPage") or 0)
    to_page = int(data.get("toPage") or 0)
    tier = str(data.get("tier") or "")
    raw_qs = data.get("questions") or []

    if book_id not in WINDOWS_BY_BOOK or tier not in {"base", "extension"}:
        print(f"FAIL: Invalid bookId/tier ({book_id!r}, {tier!r})", file=sys.stderr)
        return 1
    win = next(
        (w for w in WINDOWS_BY_BOOK[book_id] if w["unit"] == unit and w["fromPage"] == from_page and w["toPage"] == to_page),
        None,
    )
    if not win:
        print(f"FAIL: Window mismatch ({book_id}, u={unit}, p={from_page}-{to_page})", file=sys.stderr)
        return 1

    valid_qs: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    seen_fu_prompts: set[str] = set()
    rejected: list[str] = []

    for idx, raw in enumerate(raw_qs):
        if not isinstance(raw, dict):
            rejected.append(f"idx={idx}: not_dict")
            continue
        item, reason = validate_and_normalize_item(raw, book_id, win, tier)
        if not item:
            rejected.append(f"idx={idx}: {reason}")
            continue
        pk = norm_key(item["promptEl"])
        fuk = norm_key(item["followUp"]["promptEl"])
        if pk in seen_prompts or fuk in seen_fu_prompts:
            rejected.append(f"idx={idx}: duplicate_prompt")
            continue
        seen_prompts.add(pk)
        seen_fu_prompts.add(fuk)
        valid_qs.append(item)

    if rejected:
        for r in rejected:
            print(f"  REJECTED {r}")

    target = int(win["targetPerTier"])
    if len(valid_qs) < target:
        print(f"FAIL: valid={len(valid_qs)} < required={target} ({ckpt_path.name})", file=sys.stderr)
        return 1

    sample = valid_qs[:target]
    choice_cnt = sum(1 for q in sample if q["qType"] == "choice")
    short_cnt = len(sample) - choice_cnt
    min_choice = 6 if target >= 10 else 4
    min_short = 3 if target >= 10 else 2
    if choice_cnt < min_choice or short_cnt < min_short:
        print(
            f"FAIL: {ckpt_path.name} mix invalid for first {target} items: choice={choice_cnt} (need >={min_choice}), short={short_cnt} (need >={min_short})",
            file=sys.stderr,
        )
        return 1

    ckpt_path.write_text(
        json.dumps(
            {
                "bookId": book_id,
                "unit": unit,
                "fromPage": from_page,
                "toPage": to_page,
                "tier": tier,
                "generatedAt": data.get("generatedAt") or datetime.now(timezone.utc).isoformat(),
                "questions": valid_qs,
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        encoding="utf-8",
    )
    print(f"VALIDATED OK: {len(valid_qs)}/{target} (choice={choice_cnt}, short={short_cnt}) ({ckpt_path.name})")
    return 0


def balance_choice_options(questions: list[dict[str, Any]]) -> None:
    slot_pool_main = [0, 1, 2, 3]
    slot_pool_fu = [0, 1, 2, 3]
    main_idx = 0
    fu_idx = 0

    for q in questions:
        rng = random.Random(hashlib.md5(q["id"].encode("utf-8")).hexdigest())
        if q["qType"] == "choice" and len(q["options"]) == 4:
            if main_idx % 4 == 0:
                rng.shuffle(slot_pool_main)
            target_slot = slot_pool_main[main_idx % 4]
            main_idx += 1
            correct = q["expectedAnswer"]
            distractors = [o for i, o in enumerate(q["options"]) if i != q["answerIndex"]]
            rng.shuffle(distractors)
            q["options"] = distractors[:target_slot] + [correct] + distractors[target_slot:]
            q["answerIndex"] = target_slot

        fu = q["followUp"]
        if fu["qType"] == "choice" and len(fu["options"]) == 4:
            if fu_idx % 4 == 0:
                rng.shuffle(slot_pool_fu)
            target_slot = slot_pool_fu[fu_idx % 4]
            fu_idx += 1
            correct = fu["expectedAnswer"]
            distractors = [o for i, o in enumerate(fu["options"]) if i != fu["answerIndex"]]
            rng.shuffle(distractors)
            fu["options"] = distractors[:target_slot] + [correct] + distractors[target_slot:]
            fu["answerIndex"] = target_slot


def assemble_book(book_id: str, seen_cross_book_prompts: set[str], seen_cross_book_fu: set[str]) -> int:
    catalog = load_json(CATALOG_PATH)
    book_meta = next((b for b in catalog.get("books", []) if b["id"] == book_id), {})
    final_questions: list[dict[str, Any]] = []
    missing: list[str] = []

    for win in WINDOWS_BY_BOOK[book_id]:
        u, a, b = win["unit"], win["fromPage"], win["toPage"]
        target = int(win["targetPerTier"])
        for tier in ("base", "extension"):
            fn = ckpt_filename(book_id, win, tier)
            ckpt_file = CKPT_DIR / fn
            if not ckpt_file.exists():
                missing.append(fn)
                continue
            qs = load_json(ckpt_file).get("questions") or []
            tier_tag = "b" if tier == "base" else "e"
            seq = 1
            taken = 0
            for q in qs:
                if taken >= target:
                    break
                pk = norm_key(q["promptEl"])
                fuk = norm_key(q["followUp"]["promptEl"])
                if pk in seen_cross_book_prompts or fuk in seen_cross_book_fu:
                    continue
                seen_cross_book_prompts.add(pk)
                seen_cross_book_fu.add(fuk)
                item = dict(q)
                item["id"] = f"{book_id}-u{u:02d}-p{a}_{b}-{tier_tag}-{seq:02d}"
                seq += 1
                taken += 1
                final_questions.append(item)
            if taken < target:
                print(f"FAIL: {fn} yielded only {taken}/{target} globally unique items", file=sys.stderr)
                return 1

    if missing:
        print(f"Missing checkpoint files for {book_id} ({len(missing)}): {missing[:12]}", file=sys.stderr)
        return 1

    balance_choice_options(final_questions)

    base_count = sum(1 for q in final_questions if q["tier"] == "base")
    ext_count = sum(1 for q in final_questions if q["tier"] == "extension")

    unit_summary: dict[int, dict[str, Any]] = {}
    for q in final_questions:
        u = q["unit"]
        if u not in unit_summary:
            unit_summary[u] = {
                "unit": u,
                "unitTitle": q["unitTitle"],
                "fromPage": q["fromPage"],
                "toPage": q["toPage"],
                "baseCount": 0,
                "extensionCount": 0,
                "totalCount": 0,
            }
        us = unit_summary[u]
        us["fromPage"] = min(us["fromPage"], q["fromPage"])
        us["toPage"] = max(us["toPage"], q["toPage"])
        us["baseCount"] += 1 if q["tier"] == "base" else 0
        us["extensionCount"] += 1 if q["tier"] == "extension" else 0
        us["totalCount"] += 1

    payload = {
        "schemaVersion": "1.0",
        "bookId": book_id,
        "subject": "agglika",
        "grade": 4,
        "shortTitle": book_meta.get("shortTitle", book_id),
        "zhTitle": book_meta.get("zhTitle", book_id),
        "origTitle": book_meta.get("origTitle", ""),
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "totalQuestions": len(final_questions),
        "baseCount": base_count,
        "extensionCount": ext_count,
        "units": [unit_summary[k] for k in sorted(unit_summary.keys())],
        "questions": final_questions,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f"{book_id}.json"
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"=== Assembled {out_path.relative_to(REPO_ROOT)}: total={len(final_questions)} (base={base_count}, ext={ext_count}) ===")
    return 0


def assemble_only_mode(books: list[str]) -> int:
    seen_p: set[str] = set()
    seen_fu: set[str] = set()
    for bid in books:
        if bid not in WINDOWS_BY_BOOK:
            print(f"Unknown book: {bid}", file=sys.stderr)
            return 2
        rc = assemble_book(bid, seen_p, seen_fu)
        if rc != 0:
            return rc
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--books", nargs="+", default=["g4-agglika", "g4-agglika-wb"])
    parser.add_argument("--dump-unit", nargs=2, type=int, metavar=("U_START", "U_END"))
    parser.add_argument("--validate-ckpt", metavar="CKPT_JSON_PATH")
    parser.add_argument("--assemble-only", action="store_true")
    args = parser.parse_args()

    CKPT_DIR.mkdir(parents=True, exist_ok=True)

    if args.dump_unit:
        return dump_unit_mode(args.dump_unit[0], args.dump_unit[1])
    if args.validate_ckpt:
        return validate_ckpt_mode(args.validate_ckpt)
    if args.assemble_only:
        return assemble_only_mode(args.books)

    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Helper, Validator & Assembler for Static Grade 3 Greek Workbook Banks (Batch 6).

Supports:
- --dump-unit BOOK_ID UNIT_INT : Inspect exact workbook text + paired textbook pages.
- --validate-ckpt PATH         : Strictly validate and normalize a checkpoint JSON.
- --assemble-only              : Assemble g3-glossa-wb-a.json & g3-glossa-wb-b.json.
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
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch/batch6_ckpt"
)
TEXTBOOK_DIR = REPO_ROOT / "frontend" / "public" / "textbooks"
CATALOG_PATH = REPO_ROOT / "frontend" / "src" / "data" / "school_textbooks_catalog.json"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"

WINDOWS_BY_BOOK: dict[str, list[dict[str, Any]]] = {
    "g3-glossa-wb-a": [
        {"unit": 1, "unitTitle": "Ενότητα 1 · Πάλι μαζί!", "fromPage": 6, "toPage": 9, "targetPerTier": 11},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Πάλι μαζί!", "fromPage": 10, "toPage": 12, "targetPerTier": 11},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Πάλι μαζί!", "fromPage": 13, "toPage": 15, "targetPerTier": 11},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Πάλι μαζί!", "fromPage": 16, "toPage": 18, "targetPerTier": 11},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Στο σπίτι και στη γειτονιά", "fromPage": 20, "toPage": 21, "targetPerTier": 11},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Στο σπίτι και στη γειτονιά", "fromPage": 22, "toPage": 24, "targetPerTier": 11},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Στο σπίτι και στη γειτονιά", "fromPage": 25, "toPage": 28, "targetPerTier": 11},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Στο σπίτι και στη γειτονιά", "fromPage": 29, "toPage": 32, "targetPerTier": 11},
        {"unit": 3, "unitTitle": "Ενότητα 3 · Στη γη και στη θάλασσα", "fromPage": 34, "toPage": 35, "targetPerTier": 11},
        {"unit": 3, "unitTitle": "Ενότητα 3 · Στη γη και στη θάλασσα", "fromPage": 36, "toPage": 38, "targetPerTier": 11},
        {"unit": 3, "unitTitle": "Ενότητα 3 · Στη γη και στη θάλασσα", "fromPage": 39, "toPage": 41, "targetPerTier": 11},
        {"unit": 3, "unitTitle": "Ενότητα 3 · Στη γη και στη θάλασσα", "fromPage": 42, "toPage": 44, "targetPerTier": 11},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Ο κόσμος γύρω μας", "fromPage": 46, "toPage": 48, "targetPerTier": 11},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Ο κόσμος γύρω μας", "fromPage": 49, "toPage": 51, "targetPerTier": 11},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Ο κόσμος γύρω μας", "fromPage": 52, "toPage": 54, "targetPerTier": 11},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Πολιτείες ντυμένες στα λευκά", "fromPage": 56, "toPage": 58, "targetPerTier": 11},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Πολιτείες ντυμένες στα λευκά", "fromPage": 59, "toPage": 61, "targetPerTier": 11},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Πολιτείες ντυμένες στα λευκά", "fromPage": 62, "toPage": 64, "targetPerTier": 11},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Ιστορίες του χειμώνα", "fromPage": 66, "toPage": 68, "targetPerTier": 11},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Ιστορίες του χειμώνα", "fromPage": 69, "toPage": 71, "targetPerTier": 11},
    ],
    "g3-glossa-wb-b": [
        {"unit": 8, "unitTitle": "Ενότητα 8 · Έλα στην παρέα μας!", "fromPage": 8, "toPage": 10, "targetPerTier": 11},
        {"unit": 8, "unitTitle": "Ενότητα 8 · Έλα στην παρέα μας!", "fromPage": 11, "toPage": 12, "targetPerTier": 11},
        {"unit": 8, "unitTitle": "Ενότητα 8 · Έλα στην παρέα μας!", "fromPage": 13, "toPage": 15, "targetPerTier": 11},
        {"unit": 8, "unitTitle": "Ενότητα 8 · Έλα στην παρέα μας!", "fromPage": 16, "toPage": 20, "targetPerTier": 11},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Άνθρωποι και μηχανές", "fromPage": 22, "toPage": 24, "targetPerTier": 11},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Άνθρωποι και μηχανές", "fromPage": 25, "toPage": 27, "targetPerTier": 11},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Άνθρωποι και μηχανές", "fromPage": 28, "toPage": 30, "targetPerTier": 11},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Άνθρωποι και μηχανές", "fromPage": 31, "toPage": 34, "targetPerTier": 11},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Ήτανε μια φορά...", "fromPage": 36, "toPage": 37, "targetPerTier": 11},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Ήτανε μια φορά...", "fromPage": 38, "toPage": 39, "targetPerTier": 11},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Ήτανε μια φορά...", "fromPage": 40, "toPage": 42, "targetPerTier": 11},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Ήτανε μια φορά...", "fromPage": 43, "toPage": 46, "targetPerTier": 11},
        {"unit": 12, "unitTitle": "Ενότητα 12 · Του κόσμου το ψωμί", "fromPage": 48, "toPage": 50, "targetPerTier": 11},
        {"unit": 12, "unitTitle": "Ενότητα 12 · Του κόσμου το ψωμί", "fromPage": 51, "toPage": 53, "targetPerTier": 11},
        {"unit": 12, "unitTitle": "Ενότητα 12 · Του κόσμου το ψωμί", "fromPage": 54, "toPage": 55, "targetPerTier": 11},
        {"unit": 12, "unitTitle": "Ενότητα 12 · Του κόσμου το ψωμί", "fromPage": 56, "toPage": 58, "targetPerTier": 11},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι μια αγκαλιά", "fromPage": 60, "toPage": 61, "targetPerTier": 11},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι μια αγκαλιά", "fromPage": 62, "toPage": 63, "targetPerTier": 11},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι μια αγκαλιά", "fromPage": 64, "toPage": 70, "targetPerTier": 11},
    ],
}

GREEK_RE = re.compile(r"[\u0370-\u03FF]")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")
POLYTONIC_RE = re.compile(r"[\u1F00-\u1FFF]")
MIXED_SCRIPT_RE = re.compile(r"(?:[A-Za-z][\u0370-\u03FF\u1F00-\u1FFF]|[\u0370-\u03FF\u1F00-\u1FFF][A-Za-z])")

FORBIDDEN_META_RE = re.compile(
    r"(?:σελίδα\s*\d+|σελ\.\s*\d*|διπλανή(?:ς)?\s+σελίδα(?:ς)?|προηγούμενη(?:ς)?\s+άσκηση(?:ς)?|"
    r"παρατήρησε\s+την\s+εικόνα|παρατήρησε\s+τη(?:\s+διπλανή)?\s+φωτογραφία|"
    r"με\s+την\s+ομάδα\s+σου|με\s+τον\s+διπλανό\s+σου|στο\s+τετράδιό\s+σου|\[✏️)",
    re.I,
)
FORBIDDEN_PERSONAL_RE = re.compile(
    r"(?:γράψε\s+τις\s+δικές\s+σου|φαντάσου\s+και\s+γράψε|ζωγράφισε|κόλλησε)",
    re.I,
)
CAP_TEST_RE = re.compile(r"(?:κεφαλαί|αρχικό\s+γράμμα|πρώτο\s+γράμμα|με\s+κεφαλαίο)", re.I)

TYPE_B_VERB_PAIRS: list[tuple[str, str]] = [
    ("αγαπάω", "αγαπώ"),
    ("ρωτάω", "ρωτώ"),
    ("μιλάω", "μιλώ"),
    ("τραγουδάω", "τραγουδώ"),
    ("περπατάω", "περπατώ"),
    ("πετάω", "πετώ"),
    ("γελάω", "γελώ"),
    ("ξυπνάω", "ξυπνώ"),
    ("πηδάω", "πηδώ"),
    ("απαντάω", "απαντώ"),
    ("βοηθάω", "βοηθώ"),
    ("βουτάω", "βουτώ"),
    ("γυρνάω", "γυρνώ"),
    ("διψάω", "διψώ"),
    ("ζητάω", "ζητώ"),
    ("κρατάω", "κρατώ"),
    ("μετράω", "μετρώ"),
    ("νικάω", "νικώ"),
    ("πεινάω", "πεινώ"),
    ("περνάω", "περνώ"),
    ("πουλάω", "πουλώ"),
    ("προσπαθάω", "προσπαθώ"),
    ("σταματάω", "σταματώ"),
    ("συναντάω", "συναντώ"),
    ("τιμάω", "τιμώ"),
    ("τολμάω", "τολμώ"),
    ("τραβάω", "τραβώ"),
    ("φιλώ", "φιλάω"),
    ("φοράω", "φορώ"),
    ("φυσάω", "φυσώ"),
    ("χαλάω", "χαλώ"),
    ("χαιρετάω", "χαιρετώ"),
    ("χτυπάω", "χτυπώ"),
    ("ψάχνω", "ψάχνω"),
]
TYPE_B_MAP: dict[str, str] = {}
for _a, _b in TYPE_B_VERB_PAIRS:
    if _a != _b:
        TYPE_B_MAP[_a] = _b
        TYPE_B_MAP[_b] = _a

THIRD_PL_ALT_PAIRS: list[tuple[str, str]] = [
    ("αγαπάνε", "αγαπούν"),
    ("ρωτάνε", "ρωτούν"),
    ("μιλάνε", "μιλούν"),
    ("τραγουδάνε", "τραγουδούν"),
    ("περπατάνε", "περπατούν"),
    ("πετάνε", "πετούν"),
    ("γελάνε", "γελούν"),
    ("πηδάνε", "πηδούν"),
    ("απαντάνε", "απαντούν"),
    ("βοηθάνε", "βοηθούν"),
    ("ζητάνε", "ζητούν"),
    ("κρατάνε", "κρατούν"),
    ("περνάνε", "περνούν"),
    ("πουλάνε", "πουλούν"),
    ("σταματάνε", "σταματούν"),
    ("φοράνε", "φορούν"),
    ("χτυπάνε", "χτυπούν"),
]
THIRD_PL_MAP: dict[str, str] = {}
for _a, _b in THIRD_PL_ALT_PAIRS:
    THIRD_PL_MAP[_a] = _b
    THIRD_PL_MAP[_b] = _a


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def normalize_text(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def norm_key(s: str) -> str:
    return re.sub(r"[\s.,;:!?;«»\"'()\[\]…—–-]+", " ", (s or "").strip().lower()).strip()


def ckpt_filename(book_id: str, win: dict[str, Any], tier: str) -> str:
    return f"{book_id}_u{win['unit']:02d}_p{win['fromPage']}_{win['toPage']}_{tier}.json"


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


def enrich_greek_acceptable(
    q_type: str,
    expected: str,
    acceptable: list[str],
    prompt_el: str,
    prompt_zh: str,
) -> list[str]:
    out: list[str] = []
    for x in [expected, *acceptable]:
        orig = normalize_text(x)
        straight = orig.replace("’", "'").replace("‘", "'")
        for cand in (orig, straight):
            if cand and cand not in out:
                out.append(cand)

    if q_type == "short_el":
        testing_cap = bool(CAP_TEST_RE.search(prompt_el) or CAP_TEST_RE.search(prompt_zh))
        seeds = list(out)
        for s in seeds:
            if not testing_cap:
                low = s.lower()
                cap = s[0].upper() + s[1:] if len(s) > 1 else s.upper()
                for v in (low, cap):
                    if v and v not in out:
                        out.append(v)
            words = s.split()
            for idx, w in enumerate(words):
                wl = w.lower()
                alt = TYPE_B_MAP.get(wl) or THIRD_PL_MAP.get(wl)
                if alt:
                    if w[0].isupper() and len(alt) > 1:
                        alt_cased = alt[0].upper() + alt[1:]
                    else:
                        alt_cased = alt
                    new_words = list(words)
                    new_words[idx] = alt_cased
                    cand = " ".join(new_words)
                    if cand not in out:
                        out.append(cand)
                    if not testing_cap and cand.lower() not in out:
                        out.append(cand.lower())
        if (
            2 <= len(expected.split()) <= 3
            and (prompt_el.count("____") >= 2 or "κενό" in prompt_el or "χωρισμέν" in prompt_el)
        ):
            multi_seeds = list(out)
            for s in multi_seeds:
                wds = s.split()
                if 2 <= len(wds) <= 3:
                    for sep in (", ", " / "):
                        joined = sep.join(wds)
                        for v in (joined, joined.lower() if not testing_cap else joined):
                            if v and v not in out:
                                out.append(v)
    elif q_type == "short_zh":
        stripped = re.sub(r"[（(][^）)]*[）)]", "", expected).strip()
        if stripped and stripped not in out:
            out.append(stripped)
    return out


def validate_and_normalize_subq(
    raw: dict[str, Any],
) -> tuple[dict[str, Any] | None, str]:
    q_type = str(raw.get("qType") or "").strip()
    if q_type not in {"choice", "short_el", "short_zh"}:
        return None, f"bad_qType:{q_type!r}"

    prompt_el = normalize_text(str(raw.get("promptEl") or ""))
    prompt_zh = normalize_text(str(raw.get("promptZh") or ""))
    expected = normalize_text(str(raw.get("expectedAnswer") or ""))

    if len(prompt_el) < 6 or len(prompt_zh) < 4 or not expected:
        return None, "empty_prompt_or_answer"
    if not GREEK_RE.search(prompt_el):
        return None, "promptEl_no_greek"
    if not ZH_RE.search(prompt_zh):
        return None, "promptZh_no_zh"

    blob = json.dumps(raw, ensure_ascii=False)
    if POLYTONIC_RE.search(blob):
        return None, f"polytonic_greek:{POLYTONIC_RE.findall(blob)}"
    if MIXED_SCRIPT_RE.search(blob):
        return None, f"mixed_script:{MIXED_SCRIPT_RE.findall(blob)}"
    if FORBIDDEN_META_RE.search(prompt_el):
        return None, f"forbidden_meta:{FORBIDDEN_META_RE.findall(prompt_el)}"
    if FORBIDDEN_PERSONAL_RE.search(prompt_el):
        return None, f"forbidden_personal:{FORBIDDEN_PERSONAL_RE.findall(prompt_el)}"

    if (
        len(expected) >= 2
        and GREEK_RE.search(expected)
        and expected.lower() in prompt_zh.lower()
        and expected.lower() not in prompt_el.lower()
    ):
        return None, f"greek_answer_leak_in_promptZh:{expected!r}"
    if q_type == "short_zh" and len(expected) >= 2 and expected in prompt_zh:
        return None, f"zh_answer_leak_in_promptZh:{expected!r}"
    if len(expected) > 95:
        return None, "expected_too_long"

    acceptable = enrich_greek_acceptable(
        q_type,
        expected,
        clean_str_list(raw.get("acceptableAnswers")),
        prompt_el,
        prompt_zh,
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
        if any(len(o) > 105 or ("以上" in o and len(o) <= 6) for o in opts):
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

    if q_type == "short_el":
        if not GREEK_RE.search(expected):
            return None, "short_el_no_greek"
        if len(expected.split()) > 5:
            return None, f"short_el_too_many_words:{expected!r}"
        if not any(ch in prompt_el for ch in ("____", "→", ":", ";", "?")):
            return None, "short_el_unclear_cloze"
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
    main_norm, reason = validate_and_normalize_subq(raw)
    if not main_norm:
        return None, f"main:{reason}"

    fu_raw = raw.get("followUp")
    if not isinstance(fu_raw, dict):
        return None, "no_followup"
    fu_norm, fu_reason = validate_and_normalize_subq(fu_raw)
    if not fu_norm:
        return None, f"fu:{fu_reason}"

    if norm_key(main_norm["promptEl"]) == norm_key(fu_norm["promptEl"]):
        return None, "fu_same_prompt"
    if (
        norm_key(main_norm["expectedAnswer"]) == norm_key(fu_norm["expectedAnswer"])
        and main_norm["qType"] == fu_norm["qType"]
        and main_norm["promptEl"][:25] == fu_norm["promptEl"][:25]
    ):
        return None, "fu_trivial_clone"

    fu_exp_zh = normalize_text(str(fu_raw.get("explanationZh") or ""))
    if len(fu_exp_zh) < 10 or not ZH_RE.search(fu_exp_zh):
        return None, "fu_bad_exp"

    exp_raw = raw.get("explanation")
    if not isinstance(exp_raw, dict):
        return None, "no_explanation"
    core_zh = normalize_text(str(exp_raw.get("coreRuleZh") or ""))
    step_zh = normalize_text(str(exp_raw.get("stepByStepZh") or ""))
    trap_zh = normalize_text(str(exp_raw.get("trapTipZh") or ""))
    if min(len(core_zh), len(step_zh), len(trap_zh)) < 8:
        return None, "short_explanation"
    if not (ZH_RE.search(core_zh) and ZH_RE.search(step_zh) and ZH_RE.search(trap_zh)):
        return None, "explanation_no_zh"

    unit = int(win["unit"])
    unit_title = str(win["unitTitle"])
    from_page = int(win["fromPage"])
    to_page = int(win["toPage"])

    concept_slug = re.sub(r"[^a-z0-9-]+", "-", str(raw.get("conceptSlug") or "").lower()).strip("-")
    if len(concept_slug) < 4:
        concept_slug = f"g3-u{unit:02d}-{tier}-{abs(hash(main_norm['promptEl'])) % 9999:04d}"
    topic_zh = normalize_text(str(raw.get("topicZh") or ""))
    if len(topic_zh) < 3 or not ZH_RE.search(topic_zh):
        return None, f"bad_topicZh:{topic_zh!r}"

    key_terms: list[dict[str, str]] = []
    if isinstance(raw.get("keyTerms"), list):
        for kt in raw["keyTerms"][:5]:
            if isinstance(kt, dict):
                el_k = normalize_text(str(kt.get("el") or ""))
                zh_k = normalize_text(str(kt.get("zh") or ""))
                if el_k and zh_k and GREEK_RE.search(el_k) and ZH_RE.search(zh_k):
                    key_terms.append({"el": el_k, "zh": zh_k})
    if not key_terms:
        key_terms = [{"el": unit_title.split("·")[-1].strip(), "zh": topic_zh}]

    return {
        "tier": tier,
        "subject": "glossa",
        "grade": 3,
        "bookId": book_id,
        "unit": unit,
        "unitTitle": unit_title,
        "fromPage": from_page,
        "toPage": to_page,
        "conceptSlug": concept_slug[:72],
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
            "coreRuleZh": core_zh,
            "stepByStepZh": step_zh,
            "trapTipZh": trap_zh,
        },
        "followUp": {
            **fu_norm,
            "explanationZh": fu_exp_zh,
        },
    }, "ok"


def build_textbook_context_map() -> dict[tuple[str, int, int, int], str]:
    catalog = load_json(CATALOG_PATH)
    tb_cache: dict[str, dict[str, str]] = {}
    win_tb_map: dict[tuple[str, int, int, int], str] = {}

    for tb_id in ("g3-glossa-a", "g3-glossa-b", "g3-glossa-g"):
        tb_file = TEXTBOOK_DIR / f"{tb_id}.json"
        if tb_file.exists():
            tb_cache[tb_id] = load_json(tb_file).get("pages", {})
        else:
            tb_cache[tb_id] = {}

    for book_id, windows in WINDOWS_BY_BOOK.items():
        for win in windows:
            chunks: list[str] = []
            for tb_id in ("g3-glossa-a", "g3-glossa-b", "g3-glossa-g"):
                pages = tb_cache[tb_id]
                for link in catalog.get("workbookLinks", {}).get(tb_id, []):
                    if link.get("wbId") != book_id:
                        continue
                    wb_start, wb_end = link["wb"]
                    if wb_end < win["fromPage"] or wb_start > win["toPage"]:
                        continue
                    tb_start, tb_end = link["tb"]
                    title = link.get("title", "")
                    chunks.append(f"### 对应主课本章节：{title} ({tb_id} p.{tb_start}-{tb_end} <-> wb p.{wb_start}-{wb_end})")
                    for p in range(tb_start, tb_end + 1):
                        txt = (pages.get(str(p)) or "").strip()
                        if txt:
                            chunks.append(f"[课本 {tb_id} p.{p}] {txt[:900]}")
            win_tb_map[(book_id, win["unit"], win["fromPage"], win["toPage"])] = "\n".join(chunks)[:5500]
    return win_tb_map


def dump_unit_mode(book_id: str, unit_int: int) -> int:
    if book_id not in WINDOWS_BY_BOOK:
        print(f"Unknown book: {book_id}", file=sys.stderr)
        return 2
    unit_wins = [w for w in WINDOWS_BY_BOOK[book_id] if w["unit"] == unit_int]
    if not unit_wins:
        print(f"No windows found for {book_id} unit {unit_int}", file=sys.stderr)
        return 2
    wb_pages = load_json(TEXTBOOK_DIR / f"{book_id}.json").get("pages", {})
    tb_ctx_map = build_textbook_context_map()

    print(f"=== {book_id} | {unit_wins[0]['unitTitle']} ===")
    print("WINDOWS:")
    for w in unit_wins:
        print(
            f"  - p.{w['fromPage']}-{w['toPage']} (targetPerTier={w['targetPerTier']} base + {w['targetPerTier']} extension)"
        )

    min_p = min(w["fromPage"] for w in unit_wins)
    max_p = max(w["toPage"] for w in unit_wins)
    print("\nWORKBOOK PAGES:")
    for p in range(min_p, max_p + 1):
        txt = (wb_pages.get(str(p)) or "").strip()
        if txt:
            print(f"\n--- Page {p} ---\n{txt}")

    print(f"\n=== PAIRED TEXTBOOK CONTEXT ({book_id} Unit {unit_int}) ===")
    seen_tb_headers: set[str] = set()
    for w in unit_wins:
        ctx = tb_ctx_map.get((book_id, w["unit"], w["fromPage"], w["toPage"]), "")
        for block in ctx.split("\n### "):
            block = block.strip()
            if not block:
                continue
            hdr = block.splitlines()[0]
            if hdr in seen_tb_headers:
                continue
            seen_tb_headers.add(hdr)
            print(f"\n### {block}" if not block.startswith("### ") else f"\n{block}")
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

    if book_id not in WINDOWS_BY_BOOK:
        print(f"FAIL: Invalid bookId {book_id!r}", file=sys.stderr)
        return 1
    win = next(
        (w for w in WINDOWS_BY_BOOK[book_id] if w["unit"] == unit and w["fromPage"] == from_page and w["toPage"] == to_page),
        None,
    )
    if not win or tier not in {"base", "extension"}:
        print(f"FAIL: Window mismatch ({book_id}, u={unit}, p={from_page}-{to_page}, tier={tier!r})", file=sys.stderr)
        return 1

    target = int(win["targetPerTier"])
    valid_qs: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    rejected: list[str] = []

    for idx, raw in enumerate(raw_qs):
        if not isinstance(raw, dict):
            rejected.append(f"idx={idx}: not_dict")
            continue
        item, reason = validate_and_normalize_item(raw=raw, book_id=book_id, win=win, tier=tier)
        if not item:
            rejected.append(f"idx={idx}: {reason}")
            continue
        pk = norm_key(item["promptEl"])
        if pk in seen_prompts:
            rejected.append(f"idx={idx}: duplicate_promptEl")
            continue
        seen_prompts.add(pk)
        valid_qs.append(item)

    if rejected:
        for r in rejected:
            print(f"  REJECTED {r}")

    choice_cnt = sum(1 for q in valid_qs if q["qType"] == "choice")
    short_cnt = sum(1 for q in valid_qs if q["qType"] in {"short_el", "short_zh"})
    if len(valid_qs) < target:
        print(f"FAIL: valid={len(valid_qs)} < required={target} ({ckpt_path.name})")
        return 1
    if choice_cnt < 6 or short_cnt < 3:
        print(
            f"FAIL: qType mix choice={choice_cnt} (need >=6), short={short_cnt} (need >=3) ({ckpt_path.name})"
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
                "questions": valid_qs[:target],
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"VALIDATED OK: {target}/{target} (choice={choice_cnt}, short={short_cnt}) ({ckpt_path.name})")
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
        "subject": "glossa",
        "grade": 3,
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
    parser.add_argument("--books", nargs="+", default=["g3-glossa-wb-a", "g3-glossa-wb-b"])
    parser.add_argument("--dump-unit", nargs=2, metavar=("BOOK_ID", "UNIT_INT"))
    parser.add_argument("--validate-ckpt", metavar="CKPT_JSON_PATH")
    parser.add_argument("--assemble-only", action="store_true")
    args = parser.parse_args()

    CKPT_DIR.mkdir(parents=True, exist_ok=True)

    if args.dump_unit:
        return dump_unit_mode(args.dump_unit[0], int(args.dump_unit[1]))
    if args.validate_ckpt:
        return validate_ckpt_mode(args.validate_ckpt)
    if args.assemble_only:
        return assemble_only_mode(args.books)

    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

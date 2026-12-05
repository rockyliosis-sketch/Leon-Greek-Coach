#!/usr/bin/env python3
"""Offline Gemini Batch Generator for Static Grade 4 Greek Workbook Banks (Batch 1).

Generates balanced 2x question banks (1x base workbook + 1x Protypa extension)
with distinct followUp questions, deterministic A/B/C/D balance, and checkpointing.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import random
import re
import sys
import time
from typing import Any
import urllib.error
import urllib.request

REPO_ROOT = Path(__file__).resolve().parents[1]
MAIN_ENV_PATH = Path("/Users/johnsmacbook/Documents/Codex/Leon-Greek-Coach/.env")
LOCAL_ENV_PATH = REPO_ROOT / ".env"
CKPT_DIR = Path(
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch/batch1_ckpt"
)
TEXTBOOK_DIR = REPO_ROOT / "frontend" / "public" / "textbooks"
CATALOG_PATH = REPO_ROOT / "frontend" / "src" / "data" / "school_textbooks_catalog.json"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"

# Primary Gemini model discovered from generativelanguage v1beta/models
DEFAULT_MODEL = "gemini-3.5-flash"

WINDOWS_BY_BOOK: dict[str, list[dict[str, Any]]] = {
    "g4-glossa-wb-a": [
        {"unit": 1, "unitTitle": "Ενότητα 1 · Ένα ακόμα σκαλί", "fromPage": 7, "toPage": 10, "targetPerTier": 12},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Ένα ακόμα σκαλί", "fromPage": 11, "toPage": 13, "targetPerTier": 12},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Ένα ακόμα σκαλί", "fromPage": 14, "toPage": 16, "targetPerTier": 12},
        {"unit": 1, "unitTitle": "Ενότητα 1 · Ένα ακόμα σκαλί", "fromPage": 17, "toPage": 20, "targetPerTier": 12},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Ρώτα το νερό... τι τρέχει", "fromPage": 21, "toPage": 24, "targetPerTier": 12},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Ρώτα το νερό... τι τρέχει", "fromPage": 25, "toPage": 27, "targetPerTier": 12},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Ρώτα το νερό... τι τρέχει", "fromPage": 28, "toPage": 30, "targetPerTier": 12},
        {"unit": 2, "unitTitle": "Ενότητα 2 · Ρώτα το νερό... τι τρέχει", "fromPage": 31, "toPage": 33, "targetPerTier": 12},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Εμένα με νοιάζει...", "fromPage": 34, "toPage": 37, "targetPerTier": 12},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Εμένα με νοιάζει...", "fromPage": 38, "toPage": 40, "targetPerTier": 12},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Εμένα με νοιάζει...", "fromPage": 41, "toPage": 43, "targetPerTier": 12},
        {"unit": 4, "unitTitle": "Ενότητα 4 · Εμένα με νοιάζει...", "fromPage": 44, "toPage": 46, "targetPerTier": 12},
        {"unit": 5, "unitTitle": "Ενότητα 5 · Ασφαλώς... κυκλοφορώ", "fromPage": 47, "toPage": 50, "targetPerTier": 12},
        {"unit": 5, "unitTitle": "Ενότητα 5 · Ασφαλώς... κυκλοφορώ", "fromPage": 51, "toPage": 53, "targetPerTier": 12},
        {"unit": 5, "unitTitle": "Ενότητα 5 · Ασφαλώς... κυκλοφορώ", "fromPage": 54, "toPage": 56, "targetPerTier": 12},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Ιστορίες παιδιών", "fromPage": 57, "toPage": 60, "targetPerTier": 12},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Ιστορίες παιδιών", "fromPage": 61, "toPage": 63, "targetPerTier": 12},
        {"unit": 6, "unitTitle": "Ενότητα 6 · Ιστορίες παιδιών", "fromPage": 64, "toPage": 66, "targetPerTier": 12},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Η ελιά", "fromPage": 67, "toPage": 70, "targetPerTier": 12},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Η ελιά", "fromPage": 71, "toPage": 73, "targetPerTier": 12},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Η ελιά", "fromPage": 74, "toPage": 76, "targetPerTier": 12},
        {"unit": 7, "unitTitle": "Ενότητα 7 · Η ελιά", "fromPage": 77, "toPage": 80, "targetPerTier": 12},
    ],
    "g4-glossa-wb-b": [
        {"unit": 9, "unitTitle": "Ενότητα 9 · Η παράσταση αρχίζει", "fromPage": 7, "toPage": 10, "targetPerTier": 13},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Η παράσταση αρχίζει", "fromPage": 11, "toPage": 13, "targetPerTier": 13},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Η παράσταση αρχίζει", "fromPage": 14, "toPage": 16, "targetPerTier": 13},
        {"unit": 9, "unitTitle": "Ενότητα 9 · Η παράσταση αρχίζει", "fromPage": 17, "toPage": 20, "targetPerTier": 13},
        {"unit": 10, "unitTitle": "Ενότητα 10 · Λέξεις φτερουγίζουν πέρα...", "fromPage": 21, "toPage": 23, "targetPerTier": 13},
        {"unit": 10, "unitTitle": "Ενότητα 10 · Λέξεις φτερουγίζουν πέρα...", "fromPage": 24, "toPage": 26, "targetPerTier": 13},
        {"unit": 10, "unitTitle": "Ενότητα 10 · Λέξεις φτερουγίζουν πέρα...", "fromPage": 27, "toPage": 29, "targetPerTier": 13},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Γελάσαμε με την ψυχή μας", "fromPage": 30, "toPage": 33, "targetPerTier": 13},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Γελάσαμε με την ψυχή μας", "fromPage": 34, "toPage": 37, "targetPerTier": 13},
        {"unit": 11, "unitTitle": "Ενότητα 11 · Γελάσαμε με την ψυχή μας", "fromPage": 38, "toPage": 40, "targetPerTier": 13},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι διαφορετικοί, όλοι ίδιοι", "fromPage": 41, "toPage": 44, "targetPerTier": 13},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι διαφορετικοί, όλοι ίδιοι", "fromPage": 45, "toPage": 47, "targetPerTier": 13},
        {"unit": 13, "unitTitle": "Ενότητα 13 · Όλοι διαφορετικοί, όλοι ίδιοι", "fromPage": 48, "toPage": 50, "targetPerTier": 13},
        {"unit": 14, "unitTitle": "Ενότητα 14 · Το ανθρώπινο θαύμα", "fromPage": 51, "toPage": 54, "targetPerTier": 13},
        {"unit": 14, "unitTitle": "Ενότητα 14 · Το ανθρώπινο θαύμα", "fromPage": 55, "toPage": 58, "targetPerTier": 13},
        {"unit": 14, "unitTitle": "Ενότητα 14 · Το ανθρώπινο θαύμα", "fromPage": 59, "toPage": 61, "targetPerTier": 13},
        {"unit": 16, "unitTitle": "Ενότητα 16 · Ταξίδια στην Ελλάδα", "fromPage": 62, "toPage": 65, "targetPerTier": 13},
        {"unit": 16, "unitTitle": "Ενότητα 16 · Ταξίδια στην Ελλάδα", "fromPage": 66, "toPage": 68, "targetPerTier": 13},
        {"unit": 16, "unitTitle": "Ενότητα 16 · Ταξίδια στην Ελλάδα", "fromPage": 69, "toPage": 72, "targetPerTier": 13},
    ],
}

GREEK_RE = re.compile(r"[\u0370-\u03FF\u1F00-\u1FFF]")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")

RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "questions": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "conceptSlug": {"type": "STRING"},
                    "topicZh": {"type": "STRING"},
                    "qType": {"type": "STRING", "enum": ["choice", "short_el", "short_zh"]},
                    "promptEl": {"type": "STRING"},
                    "promptZh": {"type": "STRING"},
                    "options": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "answerIndex": {"type": "INTEGER"},
                    "expectedAnswer": {"type": "STRING"},
                    "acceptableAnswers": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "keyTerms": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "properties": {
                                "el": {"type": "STRING"},
                                "zh": {"type": "STRING"},
                            },
                            "required": ["el", "zh"],
                        },
                    },
                    "explanation": {
                        "type": "OBJECT",
                        "properties": {
                            "coreRuleZh": {"type": "STRING"},
                            "stepByStepZh": {"type": "STRING"},
                            "trapTipZh": {"type": "STRING"},
                        },
                        "required": ["coreRuleZh", "stepByStepZh", "trapTipZh"],
                    },
                    "followUp": {
                        "type": "OBJECT",
                        "properties": {
                            "qType": {"type": "STRING", "enum": ["choice", "short_el", "short_zh"]},
                            "promptEl": {"type": "STRING"},
                            "promptZh": {"type": "STRING"},
                            "options": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "answerIndex": {"type": "INTEGER"},
                            "expectedAnswer": {"type": "STRING"},
                            "acceptableAnswers": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "explanationZh": {"type": "STRING"},
                        },
                        "required": [
                            "qType",
                            "promptEl",
                            "promptZh",
                            "options",
                            "answerIndex",
                            "expectedAnswer",
                            "acceptableAnswers",
                            "explanationZh",
                        ],
                    },
                },
                "required": [
                    "conceptSlug",
                    "topicZh",
                    "qType",
                    "promptEl",
                    "promptZh",
                    "options",
                    "answerIndex",
                    "expectedAnswer",
                    "acceptableAnswers",
                    "keyTerms",
                    "explanation",
                    "followUp",
                ],
            },
        }
    },
    "required": ["questions"],
}


def load_gemini_api_key() -> str:
    for path in (LOCAL_ENV_PATH, MAIN_ENV_PATH):
        if path.exists():
            for raw_line in path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if line.startswith("GEMINI_API_KEY="):
                    val = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
    raise RuntimeError("GEMINI_API_KEY not found in .env")


def load_json(path: Path) -> dict[str, Any]:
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


def validate_and_normalize_subq(
    raw: dict[str, Any],
    is_followup: bool = False,
) -> tuple[dict[str, Any] | None, str]:
    q_type = str(raw.get("qType") or "").strip()
    if q_type not in {"choice", "short_el", "short_zh"}:
        return None, "bad_qType"

    prompt_el = normalize_text(str(raw.get("promptEl") or ""))
    prompt_zh = normalize_text(str(raw.get("promptZh") or ""))
    expected = normalize_text(str(raw.get("expectedAnswer") or ""))

    if len(prompt_el) < 6 or len(prompt_zh) < 4 or not expected:
        return None, "empty_prompt_or_answer"
    if not GREEK_RE.search(prompt_el):
        return None, "promptEl_no_greek"
    if not ZH_RE.search(prompt_zh):
        return None, "promptZh_no_zh"
    if (
        len(expected) >= 2
        and GREEK_RE.search(expected)
        and expected.lower() in prompt_zh.lower()
        and expected.lower() not in prompt_el.lower()
    ):
        return None, "answer_leak_in_promptZh"
    if len(expected) > 90:
        return None, "expected_too_long"

    acceptable = clean_str_list(raw.get("acceptableAnswers"))
    if expected not in acceptable:
        acceptable.insert(0, expected)

    if q_type == "choice":
        opts = clean_str_list(raw.get("options"))
        if len(opts) != 4:
            return None, f"choice_opts_count_{len(opts)}"
        # Ensure expected matches exactly one option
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
        # Check no meta/degenerate options
        if any(len(o) > 100 or "以上" in o and len(o) <= 6 for o in opts):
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

    # short_el or short_zh
    if q_type == "short_el":
        if not GREEK_RE.search(expected):
            return None, "short_el_no_greek"
        # Should be concise (1-4 words) and avoid open-ended sentence instructions without blank unless asking morphological form
        if len(expected.split()) > 5:
            return None, "short_el_too_many_words"
        if "____" not in prompt_el and "→" not in prompt_el and ":" not in prompt_el and ";" not in prompt_el and "?" not in prompt_el:
            return None, "short_el_unclear_cloze"
    elif q_type == "short_zh":
        if not ZH_RE.search(expected):
            return None, "short_zh_no_zh"
        if len(expected) > 24:
            return None, "short_zh_too_long"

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
    unit: int,
    unit_title: str,
    from_page: int,
    to_page: int,
    tier: str,
) -> tuple[dict[str, Any] | None, str]:
    main_norm, reason = validate_and_normalize_subq(raw, is_followup=False)
    if not main_norm:
        return None, f"main:{reason}"

    fu_raw = raw.get("followUp")
    if not isinstance(fu_raw, dict):
        return None, "no_followup"
    fu_norm, fu_reason = validate_and_normalize_subq(fu_raw, is_followup=True)
    if not fu_norm:
        return None, f"fu:{fu_reason}"

    if norm_key(main_norm["promptEl"]) == norm_key(fu_norm["promptEl"]):
        return None, "fu_same_prompt"
    if norm_key(main_norm["expectedAnswer"]) == norm_key(fu_norm["expectedAnswer"]) and main_norm["qType"] == fu_norm["qType"]:
        # Allow if surface sentence clearly differs, reject if too trivially identical
        if main_norm["promptEl"][:25] == fu_norm["promptEl"][:25]:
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

    concept_slug = re.sub(r"[^a-z0-9-]+", "-", str(raw.get("conceptSlug") or "").lower()).strip("-")
    if len(concept_slug) < 4:
        concept_slug = f"g4-u{unit}-{tier}"
    topic_zh = normalize_text(str(raw.get("topicZh") or ""))
    if len(topic_zh) < 3 or not ZH_RE.search(topic_zh):
        return None, "bad_topicZh"

    key_terms: list[dict[str, str]] = []
    if isinstance(raw.get("keyTerms"), list):
        for kt in raw["keyTerms"][:4]:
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
        "grade": 4,
        "bookId": book_id,
        "unit": unit,
        "unitTitle": unit_title,
        "fromPage": from_page,
        "toPage": to_page,
        "conceptSlug": concept_slug,
        "topicZh": topic_zh,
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


def build_prompt(
    book_id: str,
    unit: int,
    unit_title: str,
    from_page: int,
    to_page: int,
    tier: str,
    count: int,
    wb_excerpt: str,
    tb_excerpt: str,
    avoid_prompts: list[str],
) -> str:
    tier_spec = (
        """【题层定位：base（校内练习册原题基础强化 1x）】
- 紧扣上方 ΤΕΤΡΑΔΙΟ ΕΡΓΑΣΙΩΝ 练习册原文中的词汇、句型、词法变形（名词性数格、动词人称与时态 αόριστος/ενεστώτας/παρατατικός、反义前缀/同族词、连接词、标点与拼写规范）。
- 把练习册中的开放性手写练习/填表题，改造为可直接在线作答的精准小题（choice / short_el / short_zh）。
- 难度契合希腊公立小学四年级常规练习册水平，确保题干清晰无歧义。"""
        if tier == "base"
        else """【题层定位：extension（Protypa 示范校拔高拓展 1x）】
- 基于本单元核心语法点与高频词汇，按希腊 Πρότυπα Σχολεία / 私立名校四年级拔高水准命题！
- 重点考察：同源词家族深度推导（动词↔抽象名词↔形容词↔副词）、主动语态与被动/中动语态（-ω vs -ομαι / -α vs -ηκα）语境辨析、易混同音词拼写（πιο/ποιο, ό,τι/ότι, της/τις, ε-/αι-, ι/η/υ/ει/οι）、复合句逻辑连接词（αν, όταν, ενώ, επειδή, για να, ώστε να）、修辞/比喻义 vs 字面义（κυριολεκτικά vs μεταφορικά）及短句语境精读推断。
- 选项必须具有高区分度的语法干扰项，禁止一眼看出答案的弱智干扰项。"""
    )

    avoid_block = ""
    if avoid_prompts:
        sample = "\n".join(f"- {p}" for p in avoid_prompts[:18])
        avoid_block = f"\n【严禁与以下已生成题干重复】\n{sample}\n"

    n_choice = max(1, round(count * 0.67))
    n_short_el = max(1, round(count * 0.25))
    n_short_zh = max(1, count - n_choice - n_short_el)
    if n_choice + n_short_el + n_short_zh != count:
        n_choice = count - n_short_el - n_short_zh

    return f"""你是希腊雅典顶尖小学语文名师兼双语命题专家，正在为中国四年级学生 Leon 编写校内《Γλώσσα Δ' Δημοτικού · Τετράδιο Εργασιών》静默离线题库（供“先测后教 / 48小时留存复测”使用）。

【教材窗口】
- 练习册：{book_id} | {unit_title} | 第 {from_page}–{to_page} 页
- 严格要求生成数量：共 {count} 道独立主练题（每道必须附带 1 道紧扣同一考点、但换用不同例词/不同句子的 `followUp` 变式巩固题）。
- 题型分布建议：约 {n_choice} 道 `choice`（四选一），约 {n_short_el} 道 `short_el`（希腊语词形填空/变位，1–3个希腊词，题干必须含 `____` 空位或 `→` 转换箭头），约 {n_short_zh} 道 `short_zh`（希腊词句精准中译或语法功能命名）。

{tier_spec}

【每道题的硬性质量红线】
1. 希腊语 100% 使用规范现代希腊语单调正字法（Μονοτονικό σύστημα），严禁错漏重音符号、严禁夹杂英文或乱码。
2. 中文题干（`promptZh`）与解析（`explanation`）必须使用地道、简洁、鼓励性的简体中文，**在考拼写、重音、大小写或词形填空的题目（含 `followUp`）中，`promptZh` 只写中文释义（如“八月”），严禁在 `promptZh` 中出现目标希腊语词形泄露答案**！
3. `choice` 题：
   - `options` 必须是 4 个互不相同、语法结构与长度接近的选项；
   - `expectedAnswer` 必须与 `options[answerIndex]` 完全一字不差；
   - `acceptableAnswers` 至少包含 `[expectedAnswer]`。
4. `short_el` 题：
   - `options` 必须是 `[]`，`answerIndex` 必须是 `-1`；
   - 答案必须唯一明确（1–3个希腊词，不可出开放造句题），`promptEl` 中用 `____` 明确标出要填的位置；
   - 若答案是 `-άω/-ώ` 动词（如 συζητάω / συζητώ），务必把两种合法变体都放进 `acceptableAnswers`。
5. `short_zh` 题：
   - `options` 必须是 `[]`，`answerIndex` 必须是 `-1`；
   - `expectedAnswer` 控制在 2–12 个汉字，`acceptableAnswers` 列出常见等价中文表达。
6. `followUp` 变式巩固题：
   - 考察同一个 `conceptSlug` 知识点，但必须换新例句/新词形，严禁与主练题 `promptEl` 相同或只改标点！
   - 若主练题是 `choice`，`followUp` 可用 `choice` 或 `short_el`；两者字段都必须完整合法。
7. `explanation` 必须写透：`coreRuleZh`（一句话点破核心语法/词汇规则）、`stepByStepZh`（结合本题题干逐字拆解推导）、`trapTipZh`（提醒四年级学生最容易踩的坑）。
8. `topicZh` 简明中文考点名；`conceptSlug` 用小写英文 kebab-case（如 `g4-u{unit}-passive-present`）。
9. 严守现代希腊语语法事实，严禁套用英语/法语规则编造伪规则（例如：希腊语中月份与星期 Δευτέρα–Κυριακή 首字母均大写，只有四季 χειμώνας/άνοιξη/καλοκαίρι/φθινόπωρο 小写；单音节词除 ή / πού / πώς 外不标重音；ό,τι 带逗号等于 οτιδήποτε，ότι 不带逗号引导宾语从句）。

{avoid_block}
【练习册本窗口原文（{book_id} p.{from_page}-{to_page}）】
{wb_excerpt}

【主课本同单元参考上下文】
{tb_excerpt}
"""


def call_gemini(
    api_key: str,
    model: str,
    prompt: str,
    temperature: float = 0.65,
) -> list[dict[str, Any]]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
            "responseSchema": RESPONSE_SCHEMA,
        },
    }
    data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data_bytes,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"HTTP {e.code}: {err_body}") from e
    cands = body.get("candidates") or []
    if not cands:
        raise RuntimeError(f"Empty Gemini candidates: {str(body)[:300]}")
    parts = cands[0].get("content", {}).get("parts") or []
    text_out = ""
    for part in parts:
        if "text" in part and not part.get("thought"):
            text_out += part["text"]
    if not text_out.strip():
        raise RuntimeError("Empty Gemini JSON text output")
    parsed = json.loads(text_out)
    qs = parsed.get("questions")
    if not isinstance(qs, list):
        raise RuntimeError("Missing 'questions' list in Gemini JSON")
    return qs


def build_textbook_context_map() -> dict[tuple[str, int], str]:
    catalog = load_json(CATALOG_PATH)
    tb_cache: dict[str, dict[str, str]] = {}
    unit_tb_map: dict[tuple[str, int], str] = {}

    for tb_id, links in catalog.get("workbookLinks", {}).items():
        if not tb_id.startswith("g4-glossa-"):
            continue
        if tb_id not in tb_cache:
            tb_file = TEXTBOOK_DIR / f"{tb_id}.json"
            if tb_file.exists():
                tb_cache[tb_id] = load_json(tb_file).get("pages", {})
            else:
                tb_cache[tb_id] = {}
        pages = tb_cache[tb_id]
        for link in links:
            wb_id = link["wbId"]
            title = link.get("title", "")
            m = re.search(r"Ενότητα\s+(\d+)", title)
            if not m:
                continue
            unit = int(m.group(1))
            tb_start, tb_end = link["tb"]
            chunks: list[str] = []
            for p in range(tb_start, tb_end + 1):
                txt = (pages.get(str(p)) or "").strip()
                if txt:
                    chunks.append(f"[课本 p.{p}] {txt[:700]}")
            joined = "\n".join(chunks)
            unit_tb_map[(wb_id, unit)] = joined[:4200]
    return unit_tb_map


def process_window_tier(
    api_key: str,
    model: str,
    book_id: str,
    wb_pages: dict[str, str],
    tb_context: str,
    win: dict[str, Any],
    tier: str,
    force: bool = False,
) -> tuple[str, list[dict[str, Any]]]:
    u = win["unit"]
    a = win["fromPage"]
    b = win["toPage"]
    target = int(win["targetPerTier"])
    ckpt_file = CKPT_DIR / f"{book_id}_u{u}_p{a}_{b}_{tier}.json"

    collected: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    avoid_list: list[str] = []

    if ckpt_file.exists() and not force:
        cached = load_json(ckpt_file)
        cached_qs = cached.get("questions") or []
        if len(cached_qs) >= max(8, target - 1):
            return f"{ckpt_file.stem} (cached:{len(cached_qs)})", cached_qs
        for item in cached_qs:
            pk = norm_key(item.get("promptEl", ""))
            if pk and pk not in seen_prompts:
                seen_prompts.add(pk)
                avoid_list.append(item["promptEl"])
                collected.append(item)

    wb_chunks: list[str] = []
    for p in range(a, b + 1):
        t = (wb_pages.get(str(p)) or "").strip()
        if t:
            wb_chunks.append(f"=== Τετράδιο Εργασιών Σελίδα {p} ===\n{t}")
    wb_excerpt = "\n\n".join(wb_chunks)
    if len(wb_excerpt) > 8500:
        wb_excerpt = wb_excerpt[:8500]

    last_err = ""

    for attempt in range(3):
        need = target - len(collected)
        if need <= 0:
            break
        ask_n = min(14, max(need + 1, 4)) if attempt > 0 else need
        prompt = build_prompt(
            book_id=book_id,
            unit=u,
            unit_title=win["unitTitle"],
            from_page=a,
            to_page=b,
            tier=tier,
            count=ask_n,
            wb_excerpt=wb_excerpt,
            tb_excerpt=tb_context,
            avoid_prompts=avoid_list,
        )
        for net_try in range(4):
            try:
                raw_qs = call_gemini(api_key, model, prompt, temperature=0.55 + 0.1 * attempt)
                break
            except Exception as exc:
                last_err = str(exc)
                time.sleep(min(20.0, 3.0 * (2 ** net_try)))
        else:
            continue

        for raw in raw_qs:
            item, reason = validate_and_normalize_item(
                raw=raw,
                book_id=book_id,
                unit=u,
                unit_title=win["unitTitle"],
                from_page=a,
                to_page=b,
                tier=tier,
            )
            if not item:
                continue
            pk = norm_key(item["promptEl"])
            if pk in seen_prompts:
                continue
            seen_prompts.add(pk)
            avoid_list.append(item["promptEl"])
            collected.append(item)
            if len(collected) >= target:
                break

    if not collected and last_err:
        raise RuntimeError(f"Failed {ckpt_file.stem}: {last_err}")

    ckpt_file.write_text(
        json.dumps(
            {
                "bookId": book_id,
                "unit": u,
                "fromPage": a,
                "toPage": b,
                "tier": tier,
                "generatedAt": datetime.now(timezone.utc).isoformat(),
                "questions": collected,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return f"{ckpt_file.stem} (fresh:{len(collected)})", collected


def balance_choice_options(questions: list[dict[str, Any]]) -> None:
    """Deterministically rotate/shuffle choice options so A/B/C/D each appear ~25%."""
    slot_pool_main = [0, 1, 2, 3]
    slot_pool_fu = [0, 1, 2, 3]
    main_idx = 0
    fu_idx = 0

    for q in questions:
        rng = random.Random(hashlib.md5(q["id"].encode("utf-8")).hexdigest())
        if main_idx % 4 == 0:
            rng.shuffle(slot_pool_main)
        if q["qType"] == "choice" and len(q["options"]) == 4:
            target_slot = slot_pool_main[main_idx % 4]
            main_idx += 1
            correct = q["expectedAnswer"]
            distractors = [o for i, o in enumerate(q["options"]) if i != q["answerIndex"]]
            rng.shuffle(distractors)
            new_opts = distractors[:target_slot] + [correct] + distractors[target_slot:]
            q["options"] = new_opts
            q["answerIndex"] = target_slot

        fu = q["followUp"]
        if fu_idx % 4 == 0:
            rng.shuffle(slot_pool_fu)
        if fu["qType"] == "choice" and len(fu["options"]) == 4:
            target_slot = slot_pool_fu[fu_idx % 4]
            fu_idx += 1
            correct = fu["expectedAnswer"]
            distractors = [o for i, o in enumerate(fu["options"]) if i != fu["answerIndex"]]
            rng.shuffle(distractors)
            new_opts = distractors[:target_slot] + [correct] + distractors[target_slot:]
            fu["options"] = new_opts
            fu["answerIndex"] = target_slot


def assemble_book(book_id: str, windows: list[dict[str, Any]], all_results: dict[tuple[int, int, int, str], list[dict[str, Any]]]) -> Path:
    catalog = load_json(CATALOG_PATH)
    book_meta = next((b for b in catalog.get("books", []) if b["id"] == book_id), {})

    final_questions: list[dict[str, Any]] = []
    seen_global_prompts: set[str] = set()

    for win in windows:
        u = win["unit"]
        a = win["fromPage"]
        b = win["toPage"]
        for tier in ("base", "extension"):
            tier_tag = "b" if tier == "base" else "e"
            qs = all_results.get((u, a, b, tier), [])
            seq = 1
            for q in qs:
                pk = norm_key(q["promptEl"])
                if pk in seen_global_prompts:
                    continue
                seen_global_prompts.add(pk)
                qid = f"{book_id}-u{u}-p{a}_{b}-{tier_tag}-{seq:02d}"
                seq += 1
                item = dict(q)
                item["id"] = qid
                final_questions.append(item)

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
        if q["tier"] == "base":
            us["baseCount"] += 1
        else:
            us["extensionCount"] += 1
        us["totalCount"] += 1

    payload = {
        "schemaVersion": "1.0",
        "bookId": book_id,
        "subject": "glossa",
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
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path


def dump_unit_mode(book_id: str, unit_int: int) -> int:
    if book_id not in WINDOWS_BY_BOOK:
        print(f"Unknown book: {book_id}", file=sys.stderr)
        return 2
    unit_wins = [w for w in WINDOWS_BY_BOOK[book_id] if w["unit"] == unit_int]
    if not unit_wins:
        print(f"No windows found for {book_id} unit {unit_int}", file=sys.stderr)
        return 2
    wb_data = load_json(TEXTBOOK_DIR / f"{book_id}.json")
    wb_pages = wb_data.get("pages", {})
    tb_context_map = build_textbook_context_map()

    print(f"=== {book_id} | {unit_wins[0]['unitTitle']} ===")
    print("WINDOWS:")
    min_p = min(w["fromPage"] for w in unit_wins)
    max_p = max(w["toPage"] for w in unit_wins)
    for w in unit_wins:
        print(
            f"  - p.{w['fromPage']}-{w['toPage']} (targetPerTier={w['targetPerTier']} base + {w['targetPerTier']} extension)"
        )
    print("\nWORKBOOK PAGES:")
    for p in range(min_p, max_p + 1):
        txt = (wb_pages.get(str(p)) or "").strip()
        if txt:
            print(f"\n--- Page {p} ---\n{txt}")
    tb_ctx = tb_context_map.get((book_id, unit_int), "")
    if tb_ctx:
        print(f"\n=== PAIRED TEXTBOOK CONTEXT ({book_id} Unit {unit_int}) ===\n{tb_ctx}")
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
    unit_title = str(win["unitTitle"])
    valid_qs: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    rejected: list[str] = []

    for idx, raw in enumerate(raw_qs):
        if not isinstance(raw, dict):
            rejected.append(f"idx={idx}: not_dict")
            continue
        item, reason = validate_and_normalize_item(
            raw=raw,
            book_id=book_id,
            unit=unit,
            unit_title=unit_title,
            from_page=from_page,
            to_page=to_page,
            tier=tier,
        )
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
        ),
        encoding="utf-8",
    )

    if len(valid_qs) < target:
        print(f"FAIL: valid={len(valid_qs)} < required={target} ({ckpt_path.name})")
        return 1
    print(f"VALIDATED OK: {len(valid_qs)}/{target} ({ckpt_path.name})")
    return 0


def assemble_only_mode(books: list[str]) -> int:
    missing: list[str] = []
    for book_id in books:
        if book_id not in WINDOWS_BY_BOOK:
            print(f"Unknown book: {book_id}", file=sys.stderr)
            return 2
        windows = WINDOWS_BY_BOOK[book_id]
        results: dict[tuple[int, int, int, str], list[dict[str, Any]]] = {}
        for w in windows:
            u, a, b = w["unit"], w["fromPage"], w["toPage"]
            for tier in ("base", "extension"):
                ckpt_file = CKPT_DIR / f"{book_id}_u{u}_p{a}_{b}_{tier}.json"
                if not ckpt_file.exists():
                    missing.append(ckpt_file.name)
                    continue
                data = load_json(ckpt_file)
                results[(u, a, b, tier)] = data.get("questions") or []
        if missing:
            print(f"Missing checkpoint files for {book_id}: {missing}", file=sys.stderr)
            return 1
        out_path = assemble_book(book_id, windows, results)
        assembled = load_json(out_path)
        print(
            f"=== Assembled {out_path.relative_to(REPO_ROOT)}: "
            f"total={assembled['totalQuestions']} (base={assembled['baseCount']}, ext={assembled['extensionCount']}) ==="
        )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--books", nargs="+", default=["g4-glossa-wb-a", "g4-glossa-wb-b"])
    parser.add_argument("--workers", type=int, default=5)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--limit-windows", type=int, default=0, help="Debug limit per book")
    parser.add_argument("--force", action="store_true", help="Ignore checkpoints")
    parser.add_argument("--dump-unit", nargs=2, metavar=("BOOK_ID", "UNIT_INT"))
    parser.add_argument("--validate-ckpt", metavar="CKPT_JSON_PATH")
    parser.add_argument("--assemble-only", action="store_true")
    args = parser.parse_args()

    if args.dump_unit:
        return dump_unit_mode(args.dump_unit[0], int(args.dump_unit[1]))
    if args.validate_ckpt:
        return validate_ckpt_mode(args.validate_ckpt)
    if args.assemble_only:
        return assemble_only_mode(args.books)

    CKPT_DIR.mkdir(parents=True, exist_ok=True)
    api_key = load_gemini_api_key()
    tb_context_map = build_textbook_context_map()

    for book_id in args.books:
        if book_id not in WINDOWS_BY_BOOK:
            print(f"Unknown book: {book_id}", file=sys.stderr)
            return 2
        wb_data = load_json(TEXTBOOK_DIR / f"{book_id}.json")
        wb_pages = wb_data.get("pages", {})
        windows = WINDOWS_BY_BOOK[book_id]
        if args.limit_windows > 0:
            windows = windows[: args.limit_windows]

        tasks: list[tuple[dict[str, Any], str]] = []
        for w in windows:
            tasks.append((w, "base"))
            tasks.append((w, "extension"))

        print(f"=== Generating {book_id}: {len(windows)} windows ({len(tasks)} calls) via {args.model} ===", flush=True)
        results: dict[tuple[int, int, int, str], list[dict[str, Any]]] = {}
        t0 = time.time()

        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futs = {}
            for w, tier in tasks:
                tb_ctx = tb_context_map.get((book_id, w["unit"]), "")
                fut = pool.submit(
                    process_window_tier,
                    api_key,
                    args.model,
                    book_id,
                    wb_pages,
                    tb_ctx,
                    w,
                    tier,
                    args.force,
                )
                futs[fut] = (w, tier)

            done_cnt = 0
            failed_tasks: list[tuple[dict[str, Any], str]] = []
            for fut in as_completed(futs):
                w, tier = futs[fut]
                done_cnt += 1
                try:
                    msg, qs = fut.result()
                    results[(w["unit"], w["fromPage"], w["toPage"], tier)] = qs
                    print(f"  [{done_cnt}/{len(tasks)}] {msg}", flush=True)
                except Exception as exc:
                    failed_tasks.append((w, tier))
                    print(f"  [{done_cnt}/{len(tasks)}] WARN FAILED u{w['unit']} p{w['fromPage']}-{w['toPage']} {tier}: {exc}", flush=True)

        if failed_tasks:
            print(f"  Retrying {len(failed_tasks)} failed window(s) sequentially...", flush=True)
            for w, tier in failed_tasks:
                tb_ctx = tb_context_map.get((book_id, w["unit"]), "")
                msg, qs = process_window_tier(
                    api_key,
                    args.model,
                    book_id,
                    wb_pages,
                    tb_ctx,
                    w,
                    tier,
                    args.force,
                )
                results[(w["unit"], w["fromPage"], w["toPage"], tier)] = qs
                print(f"  [retry] {msg}", flush=True)

        out_path = assemble_book(book_id, windows, results)
        elapsed = time.time() - t0
        assembled = load_json(out_path)
        print(
            f"=== Saved {out_path.relative_to(REPO_ROOT)} in {elapsed:.1f}s: "
            f"total={assembled['totalQuestions']} (base={assembled['baseCount']}, ext={assembled['extensionCount']}) ===",
            flush=True,
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

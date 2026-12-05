#!/usr/bin/env python3
"""Offline Helper & Exact Arithmetic Verifier for Grade 4 Math Workbook Banks (Batch 2).

Supports:
  --dump-spreads <book_id> <from_unit> <to_unit>
  --validate-ckpt <ckpt_json_path>
  --assemble-only [--books g4-math-wb-a g4-math-wb-b]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from decimal import Decimal
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import random
import re
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
CKPT_ROOT = Path(
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch"
)
CKPT_DIR_MAP: dict[str, Path] = {
    "g4-math-wb-a": CKPT_ROOT / "batch2_ckpt",
    "g4-math-wb-b": CKPT_ROOT / "batch2_ckpt",
    "g4-math-wb-g": CKPT_ROOT / "batch3_ckpt",
    "g4-math-wb-d": CKPT_ROOT / "batch3_ckpt",
    "g3-math-wb-a": CKPT_ROOT / "batch7_ckpt",
    "g3-math-wb-b": CKPT_ROOT / "batch7_ckpt",
    "g3-math-wb-g": CKPT_ROOT / "batch7_ckpt",
    "g3-math-wb-d": CKPT_ROOT / "batch7_ckpt",
}
CKPT_DIR = CKPT_ROOT / "batch3_ckpt"


def get_ckpt_dir(book_id: str) -> Path:
    d = CKPT_DIR_MAP.get(book_id, CKPT_DIR)
    d.mkdir(parents=True, exist_ok=True)
    return d
TEXTBOOK_DIR = REPO_ROOT / "frontend" / "public" / "textbooks"
IMAGE_DIR = REPO_ROOT / "frontend" / "public" / "images" / "math_pages"
CATALOG_PATH = REPO_ROOT / "frontend" / "src" / "data" / "school_textbooks_catalog.json"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"

GREEK_RE = re.compile(r"[\u0370-\u03FF\u1F00-\u1FFF]")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")
MIXED_SCRIPT_RE = re.compile(
    r"(?:[A-Za-z][\u0370-\u03FF\u1F00-\u1FFF]|[\u0370-\u03FF\u1F00-\u1FFF][A-Za-z])"
)
POLYTONIC_RE = re.compile(r"[\u1F00-\u1FFF]")
FORBIDDEN_MATH_META_RE = re.compile(
    r"(?:παρακάτω\s+εικόνα|διπλανή\s+εικόνα|παρατήρησε\s+το\s+σχήμα|βάλε\s+Χ\s+στο\s+κουτάκι|"
    r"ένωσε\s+με\s+μια\s+γραμμή|χρωματίζω|σελίδα\s*\d+|σελ\.\s*\d*|\[✏️|\|−|\|-)",
    re.I,
)

SPREADS_BY_BOOK: dict[str, list[dict[str, Any]]] = {
    "g4-math-wb-a": [
        {"unit": 1, "unitTitle": "Κεφ. 1 · Θυμάμαι ό,τι έμαθα από την Γ΄ τάξη", "fromPage": 6, "toPage": 7, "tbFrom": 8, "tbTo": 9, "targetPerTier": 10},
        {"unit": 2, "unitTitle": "Κεφ. 2 · Διαχειρίζομαι αριθμούς ως το 10.000", "fromPage": 8, "toPage": 9, "tbFrom": 10, "tbTo": 11, "targetPerTier": 10},
        {"unit": 3, "unitTitle": "Κεφ. 3 · Γνωρίζω τους αριθμούς ως το 20.000", "fromPage": 10, "toPage": 11, "tbFrom": 12, "tbTo": 13, "targetPerTier": 10},
        {"unit": 4, "unitTitle": "Κεφ. 4 · Αναλύω και συγκρίνω αριθμούς ως το 20.000", "fromPage": 12, "toPage": 13, "tbFrom": 14, "tbTo": 15, "targetPerTier": 10},
        {"unit": 5, "unitTitle": "Κεφ. 5 · Μαθαίνω για τα πολύγωνα", "fromPage": 14, "toPage": 15, "tbFrom": 16, "tbTo": 17, "targetPerTier": 10},
        {"unit": 6, "unitTitle": "Κεφ. 6 · Οργάνωση δεδομένων και πληροφοριών", "fromPage": 16, "toPage": 17, "tbFrom": 18, "tbTo": 19, "targetPerTier": 10},
        {"unit": 7, "unitTitle": "Κεφ. 7 · Αξιολογώ και οργανώνω πληροφορίες", "fromPage": 18, "toPage": 19, "tbFrom": 20, "tbTo": 21, "targetPerTier": 10},
        {"unit": 8, "unitTitle": "1η Επανάληψη (Κεφ. 1–7)", "fromPage": 20, "toPage": 21, "tbFrom": 22, "tbTo": 23, "targetPerTier": 10},
        {"unit": 9, "unitTitle": "Κεφ. 8 · Προσθέτω και αφαιρώ", "fromPage": 22, "toPage": 23, "tbFrom": 24, "tbTo": 25, "targetPerTier": 10},
        {"unit": 10, "unitTitle": "Κεφ. 9 · Πολλαπλασιάζω με διάφορους τρόπους", "fromPage": 24, "toPage": 25, "tbFrom": 26, "tbTo": 27, "targetPerTier": 10},
        {"unit": 11, "unitTitle": "Κεφ. 10 · Επιλύω προβλήματα", "fromPage": 26, "toPage": 27, "tbFrom": 28, "tbTo": 29, "targetPerTier": 10},
        {"unit": 12, "unitTitle": "Κεφ. 11 · Πολλαπλασιάζω και διαιρώ", "fromPage": 28, "toPage": 29, "tbFrom": 30, "tbTo": 31, "targetPerTier": 10},
        {"unit": 13, "unitTitle": "Κεφ. 12 · Διαιρώ με διάφορους τρόπους", "fromPage": 30, "toPage": 31, "tbFrom": 32, "tbTo": 33, "targetPerTier": 10},
        {"unit": 14, "unitTitle": "Κεφ. 13 · Τέλεια και ατελής διαίρεση", "fromPage": 32, "toPage": 33, "tbFrom": 34, "tbTo": 35, "targetPerTier": 10},
        {"unit": 15, "unitTitle": "Κεφ. 14 · Διαχειρίζομαι προβλήματα", "fromPage": 34, "toPage": 35, "tbFrom": 36, "tbTo": 37, "targetPerTier": 10},
        {"unit": 16, "unitTitle": "2η Επανάληψη (Κεφ. 8–14)", "fromPage": 36, "toPage": 37, "tbFrom": 38, "tbTo": 39, "targetPerTier": 10},
    ],
    "g4-math-wb-b": [
        {"unit": 15, "unitTitle": "Κεφ. 15 · Θυμάμαι τους δεκαδικούς αριθμούς", "fromPage": 6, "toPage": 7, "tbFrom": 40, "tbTo": 41, "targetPerTier": 10},
        {"unit": 16, "unitTitle": "Κεφ. 16 · Νομίσματα και δεκαδικοί αριθμοί", "fromPage": 8, "toPage": 9, "tbFrom": 42, "tbTo": 43, "targetPerTier": 10},
        {"unit": 17, "unitTitle": "Κεφ. 17 · Μετρώ και εκφράζω το μήκος", "fromPage": 10, "toPage": 11, "tbFrom": 44, "tbTo": 45, "targetPerTier": 10},
        {"unit": 18, "unitTitle": "Κεφ. 18 · Μετρώ το βάρος", "fromPage": 12, "toPage": 13, "tbFrom": 46, "tbTo": 47, "targetPerTier": 10},
        {"unit": 19, "unitTitle": "Κεφ. 19 · Προσθέτω και αφαιρώ δεκαδικούς αριθμούς (1)", "fromPage": 14, "toPage": 15, "tbFrom": 48, "tbTo": 49, "targetPerTier": 10},
        {"unit": 20, "unitTitle": "Κεφ. 20 · Προσθέτω και αφαιρώ δεκαδικούς αριθμούς (2)", "fromPage": 16, "toPage": 17, "tbFrom": 50, "tbTo": 51, "targetPerTier": 10},
        {"unit": 21, "unitTitle": "3η Επανάληψη (Κεφ. 15–20)", "fromPage": 18, "toPage": 19, "tbFrom": 52, "tbTo": 53, "targetPerTier": 10},
        {"unit": 22, "unitTitle": "Συνοπτικό Α΄ Περιόδου", "fromPage": 20, "toPage": 21, "tbFrom": 54, "tbTo": 55, "targetPerTier": 10},
        {"unit": 23, "unitTitle": "Κεφ. 21 · Γνωρίζω καλύτερα τους δεκαδικούς", "fromPage": 22, "toPage": 23, "tbFrom": 56, "tbTo": 57, "targetPerTier": 10},
        {"unit": 24, "unitTitle": "Κεφ. 22 · Διαχειρίζομαι δεκαδικούς αριθμούς", "fromPage": 24, "toPage": 25, "tbFrom": 58, "tbTo": 59, "targetPerTier": 10},
        {"unit": 25, "unitTitle": "Κεφ. 23 · Υπολογίζω με συμμιγείς και δεκαδικούς", "fromPage": 26, "toPage": 27, "tbFrom": 60, "tbTo": 61, "targetPerTier": 10},
        {"unit": 26, "unitTitle": "Κεφ. 24 · Διαιρώ με 10, 100, 1000", "fromPage": 28, "toPage": 29, "tbFrom": 62, "tbTo": 63, "targetPerTier": 10},
        {"unit": 27, "unitTitle": "Κεφ. 25 · Επιλύω προβλήματα", "fromPage": 30, "toPage": 31, "tbFrom": 64, "tbTo": 65, "targetPerTier": 10},
        {"unit": 28, "unitTitle": "Κεφ. 26 · Διαχειρίζομαι δεκαδικούς αριθμούς", "fromPage": 32, "toPage": 33, "tbFrom": 66, "tbTo": 67, "targetPerTier": 10},
        {"unit": 29, "unitTitle": "4η Επανάληψη (Κεφ. 21–26)", "fromPage": 34, "toPage": 35, "tbFrom": 68, "tbTo": 69, "targetPerTier": 10},
    ],
    "g4-math-wb-g": [
        {"unit": 30, "unitTitle": "Κεφ. 27 · Γνωρίζω τις παράλληλες και τις τεμνόμενες ευθείες", "fromPage": 6, "toPage": 7, "tbFrom": 70, "tbTo": 71, "targetPerTier": 10},
        {"unit": 31, "unitTitle": "Κεφ. 28 · Σχεδιάζω κάθετες μεταξύ τους ευθείες", "fromPage": 8, "toPage": 9, "tbFrom": 72, "tbTo": 73, "targetPerTier": 10},
        {"unit": 32, "unitTitle": "Κεφ. 29 · Σχεδιάζω παράλληλες μεταξύ τους ευθείες", "fromPage": 10, "toPage": 11, "tbFrom": 74, "tbTo": 75, "targetPerTier": 10},
        {"unit": 33, "unitTitle": "Κεφ. 30 · Διακρίνω το περίγραμμα από την επιφάνεια", "fromPage": 12, "toPage": 13, "tbFrom": 76, "tbTo": 77, "targetPerTier": 10},
        {"unit": 34, "unitTitle": "Κεφ. 31 · Μετρώ την επιφάνεια, βρίσκω το εμβαδόν", "fromPage": 14, "toPage": 15, "tbFrom": 78, "tbTo": 79, "targetPerTier": 10},
        {"unit": 35, "unitTitle": "Κεφ. 32 · Μαθαίνω για τα παραλληλόγραμμα", "fromPage": 16, "toPage": 17, "tbFrom": 80, "tbTo": 81, "targetPerTier": 10},
        {"unit": 36, "unitTitle": "Κεφ. 33 · Υπολογίζω περιμέτρους και εμβαδά", "fromPage": 18, "toPage": 19, "tbFrom": 82, "tbTo": 83, "targetPerTier": 10},
        {"unit": 37, "unitTitle": "Κεφ. 34 · Επεξεργάζομαι συμμετρικά σχήματα", "fromPage": 20, "toPage": 21, "tbFrom": 84, "tbTo": 85, "targetPerTier": 10},
        {"unit": 38, "unitTitle": "5η Επανάληψη (Κεφ. 27–34)", "fromPage": 22, "toPage": 23, "tbFrom": 86, "tbTo": 87, "targetPerTier": 10},
        {"unit": 39, "unitTitle": "Κεφ. 35 · Διαχειρίζομαι αριθμούς ως το 20.000", "fromPage": 24, "toPage": 25, "tbFrom": 88, "tbTo": 89, "targetPerTier": 10},
        {"unit": 40, "unitTitle": "Κεφ. 36 · Γνωρίζω τους αριθμούς ως το 100.000", "fromPage": 26, "toPage": 27, "tbFrom": 90, "tbTo": 91, "targetPerTier": 10},
        {"unit": 41, "unitTitle": "Κεφ. 37 · Γνωρίζω τους αριθμούς ως το 200.000", "fromPage": 28, "toPage": 29, "tbFrom": 92, "tbTo": 93, "targetPerTier": 10},
        {"unit": 42, "unitTitle": "Κεφ. 38 · Διαχειρίζομαι προβλήματα", "fromPage": 30, "toPage": 31, "tbFrom": 94, "tbTo": 95, "targetPerTier": 10},
        {"unit": 43, "unitTitle": "Κεφ. 39 · Εκτιμώ και υπολογίζω με τον νου", "fromPage": 32, "toPage": 33, "tbFrom": 96, "tbTo": 97, "targetPerTier": 10},
        {"unit": 44, "unitTitle": "Κεφ. 40 · Πολλαπλασιάζω και διαιρώ", "fromPage": 34, "toPage": 35, "tbFrom": 98, "tbTo": 99, "targetPerTier": 10},
        {"unit": 45, "unitTitle": "6η Επανάληψη (Κεφ. 35–40)", "fromPage": 36, "toPage": 37, "tbFrom": 100, "tbTo": 101, "targetPerTier": 10},
        {"unit": 46, "unitTitle": "Συνοπτικό Β΄ Περιόδου", "fromPage": 38, "toPage": 39, "tbFrom": 102, "tbTo": 103, "targetPerTier": 10},
    ],
    "g4-math-wb-d": [
        {"unit": 47, "unitTitle": "Κεφ. 41 · Πολλαπλασιάζω με τριψήφιο πολλαπλασιαστή", "fromPage": 6, "toPage": 7, "tbFrom": 104, "tbTo": 105, "targetPerTier": 10},
        {"unit": 48, "unitTitle": "Κεφ. 42 · Διαιρώ με διψήφιο διαιρέτη", "fromPage": 8, "toPage": 9, "tbFrom": 106, "tbTo": 107, "targetPerTier": 10},
        {"unit": 49, "unitTitle": "Κεφ. 43 · Αντίστροφα προβλήματα", "fromPage": 10, "toPage": 11, "tbFrom": 108, "tbTo": 109, "targetPerTier": 10},
        {"unit": 50, "unitTitle": "Κεφ. 44 · Μαθαίνω για την αναγωγή στη μονάδα", "fromPage": 12, "toPage": 13, "tbFrom": 110, "tbTo": 111, "targetPerTier": 10},
        {"unit": 51, "unitTitle": "Κεφ. 45 · Διαχειρίζομαι σύνθετα προβλήματα", "fromPage": 14, "toPage": 15, "tbFrom": 112, "tbTo": 113, "targetPerTier": 10},
        {"unit": 52, "unitTitle": "Κεφ. 46 · Διατυπώνω και επιλύω προβλήματα", "fromPage": 16, "toPage": 17, "tbFrom": 114, "tbTo": 115, "targetPerTier": 10},
        {"unit": 53, "unitTitle": "7η Επανάληψη (Κεφ. 41–46)", "fromPage": 18, "toPage": 19, "tbFrom": 116, "tbTo": 117, "targetPerTier": 10},
        {"unit": 54, "unitTitle": "Κεφ. 47 · Γνωρίζω τους αριθμούς ως το 1.000.000", "fromPage": 20, "toPage": 21, "tbFrom": 118, "tbTo": 119, "targetPerTier": 10},
        {"unit": 55, "unitTitle": "Κεφ. 48 · Διαχειρίζομαι αριθμούς ως το 1.000.000", "fromPage": 22, "toPage": 23, "tbFrom": 120, "tbTo": 121, "targetPerTier": 10},
        {"unit": 56, "unitTitle": "Κεφ. 49 · Διαχειρίζομαι προβλήματα με μεγάλους αριθμούς", "fromPage": 24, "toPage": 25, "tbFrom": 122, "tbTo": 123, "targetPerTier": 10},
        {"unit": 57, "unitTitle": "Κεφ. 50 · Μετρώ τον χρόνο (1)", "fromPage": 26, "toPage": 27, "tbFrom": 124, "tbTo": 125, "targetPerTier": 10},
        {"unit": 58, "unitTitle": "Κεφ. 51 · Μετρώ τον χρόνο (2)", "fromPage": 28, "toPage": 29, "tbFrom": 126, "tbTo": 127, "targetPerTier": 10},
        {"unit": 59, "unitTitle": "8η Επανάληψη (Κεφ. 47–51)", "fromPage": 30, "toPage": 31, "tbFrom": 128, "tbTo": 129, "targetPerTier": 10},
        {"unit": 60, "unitTitle": "Κεφ. 52 · Μαθαίνω για τα στερεά σώματα", "fromPage": 32, "toPage": 33, "tbFrom": 130, "tbTo": 131, "targetPerTier": 10},
        {"unit": 61, "unitTitle": "Κεφ. 53 · Κατασκευάζω στερεά", "fromPage": 34, "toPage": 35, "tbFrom": 132, "tbTo": 133, "targetPerTier": 10},
        {"unit": 62, "unitTitle": "Κεφ. 54 · Μαθαίνω για τη χωρητικότητα", "fromPage": 36, "toPage": 37, "tbFrom": 134, "tbTo": 135, "targetPerTier": 10},
        {"unit": 63, "unitTitle": "Κεφ. 55 · Μοτίβα", "fromPage": 38, "toPage": 39, "tbFrom": 136, "tbTo": 137, "targetPerTier": 10},
        {"unit": 64, "unitTitle": "Κεφ. 56 · Διαχειρίζομαι πληροφορίες", "fromPage": 40, "toPage": 41, "tbFrom": 138, "tbTo": 139, "targetPerTier": 10},
        {"unit": 65, "unitTitle": "9η Επανάληψη (Κεφ. 52–56)", "fromPage": 42, "toPage": 43, "tbFrom": 140, "tbTo": 141, "targetPerTier": 10},
        {"unit": 66, "unitTitle": "Συνοπτικό Γ΄ Περιόδου", "fromPage": 44, "toPage": 45, "tbFrom": 142, "tbTo": 143, "targetPerTier": 10},
    ],
    "g3-math-wb-a": [
        {"unit": 1, "unitTitle": "Κεφ. 1 · Αριθμοί μέχρι το 1.000", "fromPage": 10, "toPage": 11, "tbFrom": 12, "tbTo": 13, "targetPerTier": 10},
        {"unit": 2, "unitTitle": "Κεφ. 2 · Προσθέσεις διψήφιων και τριψήφιων αριθμών", "fromPage": 12, "toPage": 13, "tbFrom": 14, "tbTo": 15, "targetPerTier": 10},
        {"unit": 3, "unitTitle": "Κεφ. 3 · Γεωμετρικά σχήματα και στερεά σώματα", "fromPage": 14, "toPage": 15, "tbFrom": 16, "tbTo": 17, "targetPerTier": 10},
        {"unit": 4, "unitTitle": "Κεφ. 4 · Πολλαπλασιασμός, προπαίδεια (Ι)", "fromPage": 16, "toPage": 17, "tbFrom": 18, "tbTo": 19, "targetPerTier": 10},
        {"unit": 5, "unitTitle": "Κεφ. 5 · Πολλαπλασιασμός, προπαίδεια (ΙΙ)", "fromPage": 18, "toPage": 19, "tbFrom": 20, "tbTo": 21, "targetPerTier": 10},
        {"unit": 6, "unitTitle": "Κεφ. 6 · Πολλαπλασιασμός και διαίρεση", "fromPage": 20, "toPage": 21, "tbFrom": 22, "tbTo": 23, "targetPerTier": 10},
        {"unit": 7, "unitTitle": "Κεφ. 7 · Επαναληπτικό μάθημα (Ενότητα 1)", "fromPage": 22, "toPage": 23, "tbFrom": 24, "tbTo": 25, "targetPerTier": 10},
        {"unit": 8, "unitTitle": "Κεφ. 8 · Μέτρηση μηκών με εκατοστά και χιλιοστά", "fromPage": 24, "toPage": 25, "tbFrom": 28, "tbTo": 29, "targetPerTier": 10},
        {"unit": 9, "unitTitle": "Κεφ. 9 · Στερεά σώματα – Αναπτύγματα", "fromPage": 26, "toPage": 27, "tbFrom": 30, "tbTo": 31, "targetPerTier": 10},
        {"unit": 10, "unitTitle": "Κεφ. 10 · Αφαιρέσεις διψήφιων και τριψήφιων αριθμών", "fromPage": 28, "toPage": 29, "tbFrom": 32, "tbTo": 33, "targetPerTier": 10},
        {"unit": 11, "unitTitle": "Κεφ. 11 · Πολλαπλασιασμός διψήφιου με μονοψήφιο αριθμό", "fromPage": 30, "toPage": 31, "tbFrom": 34, "tbTo": 35, "targetPerTier": 10},
        {"unit": 12, "unitTitle": "Κεφ. 12 · Προβλήματα (Ενότητα 2)", "fromPage": 32, "toPage": 33, "tbFrom": 36, "tbTo": 37, "targetPerTier": 10},
        {"unit": 13, "unitTitle": "Κεφ. 13 · Επαναληπτικό μάθημα (Ενότητα 2)", "fromPage": 34, "toPage": 35, "tbFrom": 38, "tbTo": 39, "targetPerTier": 10},
    ],
    "g3-math-wb-b": [
        {"unit": 14, "unitTitle": "Κεφ. 14 · Αριθμοί μέχρι το 3.000", "fromPage": 10, "toPage": 11, "tbFrom": 42, "tbTo": 43, "targetPerTier": 10},
        {"unit": 15, "unitTitle": "Κεφ. 15 · Προσθέσεις και αφαιρέσεις τριψήφιων αριθμών", "fromPage": 12, "toPage": 13, "tbFrom": 44, "tbTo": 45, "targetPerTier": 10},
        {"unit": 16, "unitTitle": "Κεφ. 16 · Χαράξεις με διαβήτη και χάρακα – Ορθές γωνίες", "fromPage": 14, "toPage": 15, "tbFrom": 46, "tbTo": 47, "targetPerTier": 10},
        {"unit": 17, "unitTitle": "Κεφ. 17 · Πολλαπλασιασμοί", "fromPage": 16, "toPage": 17, "tbFrom": 48, "tbTo": 49, "targetPerTier": 10},
        {"unit": 18, "unitTitle": "Κεφ. 18 · Διαιρέσεις", "fromPage": 18, "toPage": 19, "tbFrom": 50, "tbTo": 51, "targetPerTier": 10},
        {"unit": 19, "unitTitle": "Κεφ. 19 · Προβλήματα (Ενότητα 3)", "fromPage": 20, "toPage": 21, "tbFrom": 52, "tbTo": 53, "targetPerTier": 10},
        {"unit": 20, "unitTitle": "Κεφ. 20 · Επαναληπτικό μάθημα (Ενότητα 3)", "fromPage": 22, "toPage": 23, "tbFrom": 54, "tbTo": 55, "targetPerTier": 10},
        {"unit": 22, "unitTitle": "Κεφ. 22 · Εισαγωγή στα κλάσματα", "fromPage": 24, "toPage": 25, "tbFrom": 58, "tbTo": 59, "targetPerTier": 10},
        {"unit": 23, "unitTitle": "Κεφ. 23 · Οι κλασματικές μονάδες", "fromPage": 26, "toPage": 27, "tbFrom": 60, "tbTo": 61, "targetPerTier": 10},
        {"unit": 24, "unitTitle": "Κεφ. 24 · Οι κλασματικές μονάδες και οι απλοί κλασματικοί αριθμοί", "fromPage": 28, "toPage": 29, "tbFrom": 62, "tbTo": 63, "targetPerTier": 10},
        {"unit": 25, "unitTitle": "Κεφ. 25 · Ισοδύναμα κλάσματα", "fromPage": 30, "toPage": 31, "tbFrom": 64, "tbTo": 65, "targetPerTier": 10},
        {"unit": 26, "unitTitle": "Κεφ. 26 · Επαναληπτικό μάθημα (Ενότητα 4)", "fromPage": 32, "toPage": 33, "tbFrom": 66, "tbTo": 67, "targetPerTier": 10},
    ],
    "g3-math-wb-g": [
        {"unit": 27, "unitTitle": "Κεφ. 27 · Προσθέσεις και αφαιρέσεις με τετραψήφιους αριθμούς", "fromPage": 10, "toPage": 11, "tbFrom": 70, "tbTo": 71, "targetPerTier": 10},
        {"unit": 28, "unitTitle": "Κεφ. 28 · Προς τον πολλαπλασιασμό (Ι)", "fromPage": 12, "toPage": 13, "tbFrom": 72, "tbTo": 73, "targetPerTier": 10},
        {"unit": 29, "unitTitle": "Κεφ. 29 · Προς τον πολλαπλασιασμό (ΙΙ)", "fromPage": 14, "toPage": 15, "tbFrom": 74, "tbTo": 75, "targetPerTier": 10},
        {"unit": 30, "unitTitle": "Κεφ. 30 · Ο αλγόριθμος του πολλαπλασιασμού", "fromPage": 16, "toPage": 17, "tbFrom": 76, "tbTo": 77, "targetPerTier": 10},
        {"unit": 31, "unitTitle": "Κεφ. 31 · Προβλήματα (Ενότητα 5)", "fromPage": 18, "toPage": 19, "tbFrom": 78, "tbTo": 79, "targetPerTier": 10},
        {"unit": 32, "unitTitle": "Κεφ. 32 · Επαναληπτικό μάθημα (Ενότητα 5)", "fromPage": 20, "toPage": 21, "tbFrom": 80, "tbTo": 81, "targetPerTier": 10},
        {"unit": 33, "unitTitle": "Κεφ. 33 · Πολλαπλασιασμός και διαίρεση με το 10, το 100 και το 1.000", "fromPage": 22, "toPage": 23, "tbFrom": 84, "tbTo": 85, "targetPerTier": 10},
        {"unit": 34, "unitTitle": "Κεφ. 34 · Δεκαδικά κλάσματα", "fromPage": 24, "toPage": 25, "tbFrom": 86, "tbTo": 87, "targetPerTier": 10},
        {"unit": 35, "unitTitle": "Κεφ. 35 · Δεκαδικά κλάσματα και δεκαδικοί αριθμοί", "fromPage": 26, "toPage": 27, "tbFrom": 88, "tbTo": 89, "targetPerTier": 10},
        {"unit": 36, "unitTitle": "Κεφ. 36 · Δεκαδικοί αριθμοί", "fromPage": 28, "toPage": 29, "tbFrom": 90, "tbTo": 91, "targetPerTier": 10},
        {"unit": 37, "unitTitle": "Κεφ. 37 · Πρόσθεση και αφαίρεση με δεκαδικούς αριθμούς", "fromPage": 30, "toPage": 31, "tbFrom": 92, "tbTo": 93, "targetPerTier": 10},
        {"unit": 38, "unitTitle": "Κεφ. 38 · Επαναληπτικό μάθημα (Ενότητα 6)", "fromPage": 32, "toPage": 33, "tbFrom": 94, "tbTo": 95, "targetPerTier": 10},
        {"unit": 40, "unitTitle": "Κεφ. 40 · Αριθμοί μέχρι το 7.000", "fromPage": 34, "toPage": 35, "tbFrom": 98, "tbTo": 99, "targetPerTier": 10},
        {"unit": 41, "unitTitle": "Κεφ. 41 · Μέτρηση μάζας", "fromPage": 36, "toPage": 37, "tbFrom": 100, "tbTo": 101, "targetPerTier": 10},
        {"unit": 42, "unitTitle": "Κεφ. 42 · Παζλ, πλακόστρωτα και μωσαϊκά", "fromPage": 38, "toPage": 39, "tbFrom": 102, "tbTo": 103, "targetPerTier": 10},
        {"unit": 43, "unitTitle": "Κεφ. 43 · Η συμμετρία", "fromPage": 40, "toPage": 41, "tbFrom": 104, "tbTo": 105, "targetPerTier": 10},
        {"unit": 44, "unitTitle": "Κεφ. 44 · Προβλήματα (Ενότητα 7)", "fromPage": 42, "toPage": 43, "tbFrom": 106, "tbTo": 107, "targetPerTier": 10},
        {"unit": 45, "unitTitle": "Κεφ. 45 · Επαναληπτικό μάθημα (Ενότητα 7)", "fromPage": 44, "toPage": 45, "tbFrom": 108, "tbTo": 109, "targetPerTier": 10},
    ],
    "g3-math-wb-d": [
        {"unit": 46, "unitTitle": "Κεφ. 46 · Πολλαπλασιασμοί", "fromPage": 10, "toPage": 11, "tbFrom": 112, "tbTo": 113, "targetPerTier": 10},
        {"unit": 47, "unitTitle": "Κεφ. 47 · Διαιρέσεις", "fromPage": 12, "toPage": 13, "tbFrom": 114, "tbTo": 115, "targetPerTier": 10},
        {"unit": 48, "unitTitle": "Κεφ. 48 · Μοτίβα", "fromPage": 14, "toPage": 15, "tbFrom": 116, "tbTo": 117, "targetPerTier": 10},
        {"unit": 49, "unitTitle": "Κεφ. 49 · Μέτρηση του χρόνου", "fromPage": 16, "toPage": 17, "tbFrom": 118, "tbTo": 119, "targetPerTier": 10},
        {"unit": 50, "unitTitle": "Κεφ. 50 · Μέτρηση της επιφάνειας", "fromPage": 18, "toPage": 19, "tbFrom": 120, "tbTo": 121, "targetPerTier": 10},
        {"unit": 51, "unitTitle": "Κεφ. 51 · Προβλήματα (Ενότητα 8)", "fromPage": 20, "toPage": 21, "tbFrom": 122, "tbTo": 123, "targetPerTier": 10},
        {"unit": 52, "unitTitle": "Κεφ. 52 · Επαναληπτικό μάθημα (Ενότητα 8)", "fromPage": 22, "toPage": 23, "tbFrom": 124, "tbTo": 125, "targetPerTier": 10},
        {"unit": 53, "unitTitle": "Κεφ. 53 · Αριθμοί μέχρι το 10.000", "fromPage": 24, "toPage": 25, "tbFrom": 128, "tbTo": 129, "targetPerTier": 10},
        {"unit": 54, "unitTitle": "Κεφ. 54 · Επαναληπτικό μάθημα στη γεωμετρία", "fromPage": 26, "toPage": 27, "tbFrom": 130, "tbTo": 131, "targetPerTier": 10},
        {"unit": 55, "unitTitle": "Κεφ. 55 · Διαιρέσεις (Ι)", "fromPage": 28, "toPage": 29, "tbFrom": 132, "tbTo": 133, "targetPerTier": 10},
        {"unit": 56, "unitTitle": "Κεφ. 56 · Διαιρέσεις (ΙΙ)", "fromPage": 30, "toPage": 31, "tbFrom": 134, "tbTo": 135, "targetPerTier": 10},
        {"unit": 57, "unitTitle": "Κεφ. 57 · Κλάσματα και δεκαδικοί", "fromPage": 32, "toPage": 33, "tbFrom": 136, "tbTo": 137, "targetPerTier": 10},
        {"unit": 58, "unitTitle": "Κεφ. 58 · Προβλήματα (Ενότητα 9)", "fromPage": 34, "toPage": 35, "tbFrom": 138, "tbTo": 139, "targetPerTier": 10},
        {"unit": 59, "unitTitle": "Κεφ. 59 · Επαναληπτικό μάθημα (Ενότητα 9)", "fromPage": 36, "toPage": 37, "tbFrom": 140, "tbTo": 141, "targetPerTier": 10},
    ],
}

UNIT_PATTERN = (
    r"(?:τετραγωνικά\s*χιλιόμετρα|τετραγωνικά\s*μέτρα|τετραγωνικά\s*εκατοστά|χιλιοστόλιτρα|δευτερόλεπτα|γραμμάρια|χιλιόμετρα|εβδομάδες|χιλιοστά|δεκατόμετρα|εκατοστά|ημέρες|μέρες|μήνες|χρόνια|αιώνες|αιώνας|λεπτά|λεπτα|μέτρα|μετρα|κιλά|κιλα|λίτρα|λίτρο|ωρες|ώρες|τόνοι|τόνους|μοίρες|μοιρες|ευρώ|ευρω|έτη|γραμμ\.?|τ\.χλμ\.?|χλμ\.?|τ\.μ\.?|τ\.εκ\.?|δευτ\.?|χιλ\.?|δεκ\.?|εκ\.?|γρ\.?|χρ\.?|μ\.?|λ\.?|cm²|m²|km²|ml|€|°|平方厘米|平方米|平方千米|分米|毫米|毫升|千米|公里|千克|小时|分钟|厘米|世纪|星期|米|升|吨|克|元|欧|度|个|只|人|页|天|周|年|月|秒|%)"
)
UNIT_SUFFIX_RE = re.compile(rf"(?:\s*{UNIT_PATTERN})+\s*$", re.IGNORECASE)
LEADING_CUR_RE = re.compile(r"^\s*€\s*", re.IGNORECASE)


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


def parse_math_number(raw: str) -> float | None:
    s = LEADING_CUR_RE.sub("", str(raw or "").strip())
    s = UNIT_SUFFIX_RE.sub("", s).strip()
    s = re.sub(r"(\d+)\s+και\s+(\d+\/\d+)", r"\1 \2", s, flags=re.IGNORECASE).strip()
    if not s:
        return None
    m_mixed = re.match(r"^(-?\d+)\s+(\d+)/(\d+)$", s)
    if m_mixed:
        w, n, d = int(m_mixed.group(1)), int(m_mixed.group(2)), int(m_mixed.group(3))
        if d == 0:
            return None
        return float(w + n / d) if w >= 0 else float(w - n / d)
    c = re.sub(r"\s+", "", s)
    m_frac = re.match(r"^(-?\d+(?:[.,]\d+)?)/(-?\d+(?:[.,]\d+)?)$", c)
    if m_frac:
        num = float(m_frac.group(1).replace(",", "."))
        den = float(m_frac.group(2).replace(",", "."))
        return None if den == 0 else num / den
    if re.match(r"^-?[1-9]\d{0,2}(\.\d{3})+,\d+$", c):
        norm = c.replace(".", "").replace(",", ".")
    elif re.match(r"^-?[1-9]\d{0,2}(\.\d{3})+$", c):
        norm = c.replace(".", "")
    elif re.match(r"^-?\d+,\d+$", c):
        norm = c.replace(",", ".")
    else:
        norm = c.replace(",", "")
    if not re.match(r"^-?\d+(\.\d+)?$", norm):
        return None
    return float(norm)


def eval_verify_expr(expr: str) -> float:
    safe_ns = {
        "Decimal": Decimal,
        "Fraction": Fraction,
        "abs": abs,
        "min": min,
        "max": max,
        "round": round,
        "sum": sum,
        "int": int,
        "float": float,
    }
    val = eval(expr, {"__builtins__": {}}, safe_ns)
    return float(val)


def enrich_math_acceptable(expected: str, acceptable: list[str], computed_val: float) -> list[str]:
    is_int = abs(computed_val - round(computed_val)) < 1e-6
    iv = int(round(computed_val)) if is_int else 0

    out: list[str] = []
    seen: set[str] = set()

    def add_variant(v: str) -> None:
        v = v.strip()
        if v and v not in seen:
            seen.add(v)
            out.append(v)

    add_variant(expected)
    for it in acceptable:
        if is_int and abs(iv) >= 1000 and "," in it:
            continue
        add_variant(it)

    base_no_unit = UNIT_SUFFIX_RE.sub("", expected).strip()
    if base_no_unit and base_no_unit != expected:
        add_variant(base_no_unit)

    check_target = base_no_unit or expected
    if is_int:
        add_variant(str(iv))
        if abs(iv) >= 1000:
            sign = "-" if iv < 0 else ""
            grouped = f"{abs(iv):,}".replace(",", ".")
            add_variant(f"{sign}{grouped}")
        return out

    # Genuine non-integer decimal or fraction
    if "/" in check_target:
        dec_str = f"{computed_val:.6f}".rstrip("0").rstrip(".")
        if "." in dec_str and abs(Fraction(dec_str) - Fraction(str(computed_val)).limit_denominator(10000)) < 1e-6:
            add_variant(dec_str.replace(".", ","))
            add_variant(dec_str)
        return out

    if re.match(r"^-?[1-9]\d{0,2}(\.\d{3})+,\d+$", check_target):
        plain_dot = check_target.replace(".", "").replace(",", ".")
        plain_comma = plain_dot.replace(".", ",")
        add_variant(plain_comma)
        add_variant(plain_dot)
        stripped_dot = plain_dot.rstrip("0").rstrip(".")
        if stripped_dot and stripped_dot != plain_dot:
            add_variant(stripped_dot.replace(".", ","))
            add_variant(stripped_dot)
    elif re.match(r"^-?\d+,\d+$", check_target):
        add_variant(check_target.replace(",", "."))
        stripped = check_target.rstrip("0").rstrip(",")
        if stripped and stripped != check_target:
            add_variant(stripped)
            add_variant(stripped.replace(",", "."))
    elif re.match(r"^-?\d+\.\d+$", check_target):
        add_variant(check_target.replace(".", ","))
        stripped = check_target.rstrip("0").rstrip(".")
        if stripped and stripped != check_target:
            add_variant(stripped)
            add_variant(stripped.replace(".", ","))

    return out


def validate_and_normalize_subq(raw: dict[str, Any], role: str) -> tuple[dict[str, Any] | None, str]:
    qt = str(raw.get("qType") or "").strip()
    if qt not in {"choice", "math_input", "short_el", "short_zh"}:
        return None, f"{role}:bad_qType_{qt}"

    p_el = normalize_text(str(raw.get("promptEl") or ""))
    p_zh = normalize_text(str(raw.get("promptZh") or ""))
    exp = normalize_text(str(raw.get("expectedAnswer") or ""))

    if len(p_el) < 6 or len(p_zh) < 4 or not exp:
        return None, f"{role}:empty_prompt_or_answer"
    if not GREEK_RE.search(p_el):
        return None, f"{role}:promptEl_no_greek"
    if not ZH_RE.search(p_zh):
        return None, f"{role}:promptZh_no_zh"
    if FORBIDDEN_MATH_META_RE.search(p_el):
        return None, f"{role}:forbidden_meta({FORBIDDEN_MATH_META_RE.findall(p_el)})"
    if len(exp) > 95:
        return None, f"{role}:expected_too_long"

    if (
        len(exp) >= 2
        and GREEK_RE.search(exp)
        and exp.lower() in p_zh.lower()
        and exp.lower() not in p_el.lower()
    ):
        return None, f"{role}:answer_leak_in_promptZh"

    acceptable = clean_str_list(raw.get("acceptableAnswers"))
    if exp not in acceptable:
        acceptable.insert(0, exp)

    verify_expr = raw.get("verifyExpr")
    parsed_exp = parse_math_number(exp)

    if qt == "math_input":
        if parsed_exp is None:
            return None, f"{role}:math_input_not_numeric_{exp!r}"
        if not isinstance(verify_expr, str) or not verify_expr.strip():
            return None, f"{role}:missing_verifyExpr"
        try:
            computed = eval_verify_expr(verify_expr)
        except Exception as exc:
            return None, f"{role}:verifyExpr_eval_err({exc})"
        if abs(computed - parsed_exp) > 1e-6:
            return None, f"{role}:math_mismatch(expr={verify_expr}->{computed} != exp={parsed_exp})"
        acceptable = enrich_math_acceptable(exp, acceptable, computed)
        return {
            "qType": "math_input",
            "promptEl": p_el,
            "promptZh": p_zh,
            "options": [],
            "answerIndex": -1,
            "expectedAnswer": exp,
            "acceptableAnswers": acceptable,
            "verifyExpr": verify_expr.strip(),
        }, "ok"

    if qt == "choice":
        opts = clean_str_list(raw.get("options"))
        if len(opts) != 4:
            return None, f"{role}:choice_opts_count_{len(opts)}"
        idx = raw.get("answerIndex")
        if exp in opts:
            actual_idx = opts.index(exp)
        elif isinstance(idx, int) and 0 <= idx < 4:
            exp = opts[idx]
            actual_idx = idx
            if exp not in acceptable:
                acceptable.insert(0, exp)
        else:
            return None, f"{role}:choice_expected_not_in_opts"
        if isinstance(verify_expr, str) and verify_expr.strip() and parsed_exp is not None:
            try:
                computed = eval_verify_expr(verify_expr)
            except Exception as exc:
                return None, f"{role}:choice_verifyExpr_err({exc})"
            if abs(computed - parsed_exp) > 1e-6:
                return None, f"{role}:choice_math_mismatch({computed} != {parsed_exp})"
        # Auto-reject mathematically equal numerical distractors in choice options
        if not any(re.search(r"\d\s+[^\d\s]+\s+\d", o) or "," in re.sub(r"\d,\d", "", o) for o in opts):
            parsed_opts = [parse_math_number(o) for o in opts]
            if all(v is not None for v in parsed_opts):
                if len({round(v, 6) for v in parsed_opts}) < 4:
                    return None, f"{role}:choice_duplicate_numeric_value({opts})"
        out_sub: dict[str, Any] = {
            "qType": "choice",
            "promptEl": p_el,
            "promptZh": p_zh,
            "options": opts,
            "answerIndex": actual_idx,
            "expectedAnswer": exp,
            "acceptableAnswers": acceptable,
        }
        if isinstance(verify_expr, str) and verify_expr.strip():
            out_sub["verifyExpr"] = verify_expr.strip()
        return out_sub, "ok"

    # short_el / short_zh
    if qt == "short_el":
        if not GREEK_RE.search(exp) or len(exp.split()) > 5:
            return None, f"{role}:bad_short_el"
    elif qt == "short_zh":
        if not ZH_RE.search(exp) or len(exp) > 24:
            return None, f"{role}:bad_short_zh"

    return {
        "qType": qt,
        "promptEl": p_el,
        "promptZh": p_zh,
        "options": [],
        "answerIndex": -1,
        "expectedAnswer": exp,
        "acceptableAnswers": acceptable,
    }, "ok"


def validate_item(
    raw: dict[str, Any],
    book_id: str,
    unit: int,
    unit_title: str,
    from_page: int,
    to_page: int,
    tier: str,
) -> tuple[dict[str, Any] | None, str]:
    blob = json.dumps(raw, ensure_ascii=False)
    if MIXED_SCRIPT_RE.search(blob):
        return None, f"homoglyph:{MIXED_SCRIPT_RE.findall(blob)}"
    if POLYTONIC_RE.search(blob):
        return None, f"polytonic:{POLYTONIC_RE.findall(blob)}"

    main_norm, reason = validate_and_normalize_subq(raw, "main")
    if not main_norm:
        return None, reason

    fu_raw = raw.get("followUp")
    if not isinstance(fu_raw, dict):
        return None, "no_followup"
    fu_norm, fu_reason = validate_and_normalize_subq(fu_raw, "fu")
    if not fu_norm:
        return None, fu_reason

    if norm_key(main_norm["promptEl"]) == norm_key(fu_norm["promptEl"]):
        return None, "fu_same_prompt"
    if norm_key(main_norm["expectedAnswer"]) == norm_key(fu_norm["expectedAnswer"]) and main_norm["promptEl"][:25] == fu_norm["promptEl"][:25]:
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

    item_grade = 3 if book_id.startswith("g3-") else 4
    concept_slug = re.sub(r"[^a-z0-9-]+", "-", str(raw.get("conceptSlug") or "").lower()).strip("-")
    if len(concept_slug) < 4:
        concept_slug = f"g{item_grade}-math-u{unit}-{tier}"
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
        key_terms = [{"el": "υπολογισμός", "zh": topic_zh}]

    out_item: dict[str, Any] = {
        "tier": tier,
        "subject": "math",
        "grade": item_grade,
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
            "qType": fu_norm["qType"],
            "promptEl": fu_norm["promptEl"],
            "promptZh": fu_norm["promptZh"],
            "options": fu_norm["options"],
            "answerIndex": fu_norm["answerIndex"],
            "expectedAnswer": fu_norm["expectedAnswer"],
            "acceptableAnswers": fu_norm["acceptableAnswers"],
            "explanationZh": fu_exp_zh,
        },
    }
    if "verifyExpr" in main_norm:
        out_item["verifyExpr"] = main_norm["verifyExpr"]
    if "verifyExpr" in fu_norm:
        out_item["followUp"]["verifyExpr"] = fu_norm["verifyExpr"]
    return out_item, "ok"


def dump_spreads_mode(book_id: str, from_unit: int, to_unit: int) -> int:
    if book_id not in SPREADS_BY_BOOK:
        print(f"Unknown book: {book_id}", file=sys.stderr)
        return 2
    tb_book_id = "g3-math" if book_id.startswith("g3-") else "g4-math"
    wb_pages = load_json(TEXTBOOK_DIR / f"{book_id}.json").get("pages", {})
    tb_pages = load_json(TEXTBOOK_DIR / f"{tb_book_id}.json").get("pages", {})
    spreads = [s for s in SPREADS_BY_BOOK[book_id] if from_unit <= s["unit"] <= to_unit]
    if not spreads:
        print(f"No spreads for {book_id} units {from_unit}..{to_unit}", file=sys.stderr)
        return 2

    print(f"=== {book_id} | Units {from_unit}..{to_unit} ({len(spreads)} spreads) ===")
    for s in spreads:
        a, b = s["fromPage"], s["toPage"]
        ta, tb = s["tbFrom"], s["tbTo"]
        img_a = IMAGE_DIR / book_id / f"p{a}.webp"
        img_b = IMAGE_DIR / book_id / f"p{b}.webp"
        tb_img_a = IMAGE_DIR / tb_book_id / f"p{ta}.webp"
        tb_img_b = IMAGE_DIR / tb_book_id / f"p{tb}.webp"
        print(f"\n====================================================")
        print(f"SPREAD unit={s['unit']} | {s['unitTitle']} | wb p.{a}-{b} (targetPerTier={s['targetPerTier']})")
        u_num = s["unit"]
        ckpt_dir = get_ckpt_dir(book_id)
        print(f"CHECKPOINT FILES TO AUTHOR:")
        print(f"  - {ckpt_dir / f'{book_id}_u{u_num}_p{a}_{b}_base.json'}")
        print(f"  - {ckpt_dir / f'{book_id}_u{u_num}_p{a}_{b}_extension.json'}")
        print(f"MANDATORY VISUAL SCAN IMAGES (call read_file):")
        print(f"  WB: {img_a} (exists={img_a.exists()}), {img_b} (exists={img_b.exists()})")
        print(f"  TB: {tb_img_a} (exists={tb_img_a.exists()}), {tb_img_b} (exists={tb_img_b.exists()})")
        for p in range(a, b + 1):
            print(f"\n--- WB {book_id} p.{p} ---\n{(wb_pages.get(str(p)) or '').strip()}")
        for p in range(ta, tb + 1):
            print(f"\n--- Paired TB {tb_book_id} p.{p} ---\n{(tb_pages.get(str(p)) or '').strip()[:1500]}")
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

    if book_id not in SPREADS_BY_BOOK:
        print(f"FAIL: Invalid bookId {book_id!r}", file=sys.stderr)
        return 1
    spread = next(
        (s for s in SPREADS_BY_BOOK[book_id] if s["unit"] == unit and s["fromPage"] == from_page and s["toPage"] == to_page),
        None,
    )
    if not spread or tier not in {"base", "extension"}:
        print(f"FAIL: Spread mismatch ({book_id}, u={unit}, p={from_page}-{to_page}, tier={tier!r})", file=sys.stderr)
        return 1

    target = int(spread["targetPerTier"])
    unit_title = str(spread["unitTitle"])
    valid_qs: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    rejected: list[str] = []

    for idx, raw in enumerate(raw_qs):
        if not isinstance(raw, dict):
            rejected.append(f"idx={idx}: not_dict")
            continue
        item, reason = validate_item(raw, book_id, unit, unit_title, from_page, to_page, tier)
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

    math_input_cnt = sum(1 for q in valid_qs if q["qType"] == "math_input")
    choice_cnt = sum(1 for q in valid_qs if q["qType"] == "choice")
    if len(valid_qs) < target:
        print(f"FAIL: valid={len(valid_qs)} < required={target} ({ckpt_path.name})")
        return 1
    if math_input_cnt < 3 or choice_cnt < 5:
        print(f"FAIL: qType mix math_input={math_input_cnt} (need >=3), choice={choice_cnt} (need >=5) ({ckpt_path.name})")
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

    print(f"VALIDATED OK: {target}/{target} (choice={choice_cnt}, math_input={math_input_cnt}) ({ckpt_path.name})")
    return 0


def balance_choice_options(questions: list[dict[str, Any]]) -> None:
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
            q["options"] = distractors[:target_slot] + [correct] + distractors[target_slot:]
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
            fu["options"] = distractors[:target_slot] + [correct] + distractors[target_slot:]
            fu["answerIndex"] = target_slot


def strip_internal_keys(q: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in q.items() if k != "verifyExpr"}
    out["followUp"] = {k: v for k, v in q["followUp"].items() if k != "verifyExpr"}
    return out


def assemble_only_mode(books: list[str]) -> int:
    catalog = load_json(CATALOG_PATH)
    seen_prompts: set[str] = set()
    seen_fu_prompts: set[str] = set()
    for book_id in books:
        if book_id not in SPREADS_BY_BOOK:
            print(f"Unknown book: {book_id}", file=sys.stderr)
            return 2
        spreads = SPREADS_BY_BOOK[book_id]
        ckpt_dir = get_ckpt_dir(book_id)
        missing: list[str] = []
        raw_results: dict[tuple[int, int, int, str], list[dict[str, Any]]] = {}
        for s in spreads:
            u, a, b = s["unit"], s["fromPage"], s["toPage"]
            for tier in ("base", "extension"):
                ckpt_file = ckpt_dir / f"{book_id}_u{u}_p{a}_{b}_{tier}.json"
                if not ckpt_file.exists():
                    missing.append(ckpt_file.name)
                    continue
                raw_results[(u, a, b, tier)] = load_json(ckpt_file).get("questions") or []
        if missing:
            print(f"Missing checkpoint files for {book_id}: {missing}", file=sys.stderr)
            return 1

        final_questions: list[dict[str, Any]] = []

        for s in spreads:
            u, a, b = s["unit"], s["fromPage"], s["toPage"]
            target = int(s["targetPerTier"])
            for tier in ("base", "extension"):
                tier_tag = "b" if tier == "base" else "e"
                seq = 1
                taken = 0
                for q in raw_results[(u, a, b, tier)]:
                    if taken >= target:
                        break
                    pk = norm_key(q["promptEl"])
                    fuk = norm_key(q["followUp"]["promptEl"])
                    if pk in seen_prompts or fuk in seen_fu_prompts:
                        continue
                    seen_prompts.add(pk)
                    seen_fu_prompts.add(fuk)
                    clean_q = strip_internal_keys(q)
                    clean_q["id"] = f"{book_id}-u{u}-p{a}_{b}-{tier_tag}-{seq:02d}"
                    seq += 1
                    taken += 1
                    final_questions.append(clean_q)
                if taken < target:
                    print(
                        f"FAIL: {book_id}_u{u}_p{a}_{b}_{tier}.json yielded only {taken}/{target} globally unique items",
                        file=sys.stderr,
                    )
                    return 1

        balance_choice_options(final_questions)

        base_count = sum(1 for q in final_questions if q["tier"] == "base")
        ext_count = sum(1 for q in final_questions if q["tier"] == "extension")
        book_meta = next((bk for bk in catalog.get("books", []) if bk["id"] == book_id), {})
        unit_summary: dict[int, dict[str, Any]] = {}
        for q in final_questions:
            u = q["unit"]
            us = unit_summary.setdefault(
                u,
                {
                    "unit": u,
                    "unitTitle": q["unitTitle"],
                    "fromPage": q["fromPage"],
                    "toPage": q["toPage"],
                    "baseCount": 0,
                    "extensionCount": 0,
                    "totalCount": 0,
                },
            )
            us["baseCount"] += 1 if q["tier"] == "base" else 0
            us["extensionCount"] += 1 if q["tier"] == "extension" else 0
            us["totalCount"] += 1

        payload = {
            "schemaVersion": "1.0",
            "bookId": book_id,
            "subject": "math",
            "grade": 3 if book_id.startswith("g3-") else 4,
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
        print(
            f"=== Assembled {out_path.relative_to(REPO_ROOT)}: "
            f"total={len(final_questions)} (base={base_count}, ext={ext_count}) ==="
        )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--books", nargs="+", default=["g4-math-wb-a", "g4-math-wb-b"])
    parser.add_argument("--dump-spreads", nargs=3, metavar=("BOOK_ID", "FROM_UNIT", "TO_UNIT"))
    parser.add_argument("--validate-ckpt", metavar="CKPT_JSON_PATH")
    parser.add_argument("--assemble-only", action="store_true")
    args = parser.parse_args()

    CKPT_DIR.mkdir(parents=True, exist_ok=True)
    if args.dump_spreads:
        return dump_spreads_mode(args.dump_spreads[0], int(args.dump_spreads[1]), int(args.dump_spreads[2]))
    if args.validate_ckpt:
        return validate_ckpt_mode(args.validate_ckpt)
    if args.assemble_only:
        return assemble_only_mode(args.books)

    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

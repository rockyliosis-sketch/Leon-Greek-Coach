#!/usr/bin/env python3
"""Offline Context Extractor, Validator & Assembler for Static Grade 4 History Workbook Bank (Batch 4).

Builds balanced 2x question bank (1x base workbook + 1x Protypa extension)
aligned with Greek Grade 4 History textbook (g4-istoria), workbook (g4-istoria-wb),
and History Story Hall glossary (history_vocab_index.json).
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
BATCH4_CKPT_DIR = Path(
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch/batch4_ckpt"
)
BATCH8_CKPT_DIR = Path(
    "/Users/johnsmacbook/.gemini/antigravity/brain/feb66c3e-69b4-4785-a728-5f5ef33cac3e/scratch/batch8_ckpt"
)
TEXTBOOK_DIR = REPO_ROOT / "frontend" / "public" / "textbooks"
CATALOG_PATH = REPO_ROOT / "frontend" / "src" / "data" / "school_textbooks_catalog.json"
HISTORY_VOCAB_PATH = REPO_ROOT / "frontend" / "src" / "data" / "history_vocab_index.json"
OUT_DIR = REPO_ROOT / "frontend" / "public" / "question_banks"

GREEK_RE = re.compile(r"[\u0370-\u03FF\u1F00-\u1FFF]")
ZH_RE = re.compile(r"[\u4e00-\u9fff]")
MIXED_SCRIPT_RE = re.compile(r"(?:[A-Za-z][\u0370-\u03FF\u1F00-\u1FFF]|[\u0370-\u03FF\u1F00-\u1FFF][A-Za-z])")
POLYTONIC_RE = re.compile(r"[\u1F00-\u1FFF]")
ENG_WORD_RE = re.compile(r"\b[A-Za-z]{2,}\b")

# Grade 4 workbook units mapped to textbook pages, target count per tier, and Story Hall keys
G4_UNITS_SPEC: list[dict[str, Any]] = [
    {"unit": 1, "wb": (5, 5), "tb": (6, 8), "targetPerTier": 4, "storyKeys": ["g4_u1_l1"], "unitTitle": "Κεφ. 1 · Η κάθοδος των Δωριέων"},
    {"unit": 2, "wb": (6, 6), "tb": (9, 10), "targetPerTier": 4, "storyKeys": ["g4_u1_l2"], "unitTitle": "Κεφ. 2 · Οι Έλληνες δημιουργούν αποικίες"},
    {"unit": 3, "wb": (7, 7), "tb": (11, 13), "targetPerTier": 4, "storyKeys": ["g4_u1_l3"], "unitTitle": "Κεφ. 3 · Η ποίηση και η θρησκεία των Ελλήνων"},
    {"unit": 4, "wb": (8, 8), "tb": (14, 15), "targetPerTier": 4, "storyKeys": ["g4_u1_l4"], "unitTitle": "Κεφ. 4 · Η τέχνη και η γραφή"},
    {"unit": 5, "wb": (9, 9), "tb": (16, 16), "targetPerTier": 5, "storyKeys": ["g4_u1_l1", "g4_u1_l2", "g4_u1_l3", "g4_u1_l4"], "unitTitle": "Ενότητα 1 · Γεωμετρικά Χρόνια — Επαναληπτικό"},
    {"unit": 6, "wb": (10, 10), "tb": (17, 20), "targetPerTier": 4, "storyKeys": ["g4_u2_l1"], "unitTitle": "Κεφ. 5 · Νέες αποικίες των Ελλήνων"},
    {"unit": 7, "wb": (11, 11), "tb": (21, 23), "targetPerTier": 4, "storyKeys": ["g4_u2_l2"], "unitTitle": "Κεφ. 6 · Τα πολιτεύματα στην αρχαϊκή Ελλάδα"},
    {"unit": 8, "wb": (12, 12), "tb": (24, 26), "targetPerTier": 4, "storyKeys": ["g4_u2_l3"], "unitTitle": "Κεφ. 7 · Οι δεσμοί που ένωναν τους Έλληνες"},
    {"unit": 9, "wb": (13, 13), "tb": (27, 29), "targetPerTier": 4, "storyKeys": ["g4_u2_l4"], "unitTitle": "Κεφ. 8 · Η τέχνη της αρχαϊκής εποχής"},
    {"unit": 10, "wb": (14, 14), "tb": (30, 31), "targetPerTier": 4, "storyKeys": ["g4_u2_l5"], "unitTitle": "Κεφ. 9 · Τα γράμματα"},
    {"unit": 11, "wb": (15, 15), "tb": (32, 34), "targetPerTier": 4, "storyKeys": ["g4_u2_l6"], "unitTitle": "Κεφ. 10 · Σπάρτη: Η κοινωνία και το πολίτευμα"},
    {"unit": 12, "wb": (16, 16), "tb": (35, 37), "targetPerTier": 4, "storyKeys": ["g4_u2_l7"], "unitTitle": "Κεφ. 11 · Σπάρτη: Η ζωή στην πόλη"},
    {"unit": 13, "wb": (17, 17), "tb": (38, 39), "targetPerTier": 4, "storyKeys": ["g4_u2_l8"], "unitTitle": "Κεφ. 12 · Το παλιό πολίτευμα της Αθήνας"},
    {"unit": 14, "wb": (18, 18), "tb": (40, 41), "targetPerTier": 4, "storyKeys": ["g4_u2_l9"], "unitTitle": "Κεφ. 13 · Οι νόμοι του Σόλωνα. Ο Πεισίστρατος γίνεται τύραννος"},
    {"unit": 15, "wb": (19, 19), "tb": (42, 44), "targetPerTier": 4, "storyKeys": ["g4_u2_l10"], "unitTitle": "Κεφ. 14 · Ο Κλεισθένης θεμελιώνει τη Δημοκρατία"},
    {"unit": 16, "wb": (20, 21), "tb": (45, 45), "targetPerTier": 5, "storyKeys": ["g4_u2_l1", "g4_u2_l2", "g4_u2_l6", "g4_u2_l9", "g4_u2_l10"], "unitTitle": "Ενότητα 2 · Αρχαϊκά Χρόνια — Επαναληπτικό"},
    {"unit": 17, "wb": (22, 22), "tb": (46, 49), "targetPerTier": 4, "storyKeys": ["g4_u3_l1"], "unitTitle": "Κεφ. 15 · Το περσικό κράτος και οι Έλληνες της Μ. Ασίας"},
    {"unit": 18, "wb": (23, 23), "tb": (50, 52), "targetPerTier": 4, "storyKeys": ["g4_u3_l2"], "unitTitle": "Κεφ. 16 · Ο περσικός κίνδυνος"},
    {"unit": 19, "wb": (24, 24), "tb": (53, 55), "targetPerTier": 4, "storyKeys": ["g4_u3_l3"], "unitTitle": "Κεφ. 17 · Η μάχη των Θερμοπυλών"},
    {"unit": 20, "wb": (25, 25), "tb": (56, 58), "targetPerTier": 4, "storyKeys": ["g4_u3_l4"], "unitTitle": "Κεφ. 18 · Η ναυμαχία της Σαλαμίνας"},
    {"unit": 21, "wb": (26, 26), "tb": (59, 62), "targetPerTier": 4, "storyKeys": ["g4_u3_l5"], "unitTitle": "Κεφ. 19 · Η μάχη των Πλαταιών και η ναυμαχία της Μυκάλης"},
    {"unit": 22, "wb": (27, 27), "tb": (63, 65), "targetPerTier": 4, "storyKeys": ["g4_u3_l6"], "unitTitle": "Κεφ. 20 · Η Αθήνα γίνεται η πιο ισχυρή πόλη"},
    {"unit": 23, "wb": (28, 28), "tb": (66, 68), "targetPerTier": 4, "storyKeys": ["g4_u3_l7"], "unitTitle": "Κεφ. 21 · Το πολίτευμα και η κοινωνία της Αθήνας στα χρόνια του Περικλή"},
    {"unit": 24, "wb": (29, 29), "tb": (69, 71), "targetPerTier": 4, "storyKeys": ["g4_u3_l8"], "unitTitle": "Κεφ. 22 · Η καθημερινή ζωή και η εκπαίδευση των Αθηναίων"},
    {"unit": 25, "wb": (30, 30), "tb": (72, 74), "targetPerTier": 4, "storyKeys": ["g4_u3_l9"], "unitTitle": "Κεφ. 23 · Ο «χρυσός αιώνας» της τέχνης"},
    {"unit": 26, "wb": (31, 31), "tb": (75, 77), "targetPerTier": 4, "storyKeys": ["g4_u3_l10"], "unitTitle": "Κεφ. 24 · Η Αθήνα γίνεται «σχολείο της Ελλάδας»"},
    {"unit": 27, "wb": (32, 32), "tb": (78, 80), "targetPerTier": 4, "storyKeys": ["g4_u3_l11"], "unitTitle": "Κεφ. 25 · Αιτίες και αφορμές του πολέμου"},
    {"unit": 28, "wb": (33, 33), "tb": (81, 83), "targetPerTier": 4, "storyKeys": ["g4_u3_l12"], "unitTitle": "Κεφ. 26 · Οι κυριότερες φάσεις του πολέμου"},
    {"unit": 29, "wb": (34, 34), "tb": (84, 87), "targetPerTier": 4, "storyKeys": ["g4_u3_l13"], "unitTitle": "Κεφ. 27 · Η ηγεμονία της Σπάρτης"},
    {"unit": 30, "wb": (35, 35), "tb": (88, 90), "targetPerTier": 4, "storyKeys": ["g4_u3_l14"], "unitTitle": "Κεφ. 28 · Η Θήβα και η βοιωτική συμμαχία"},
    {"unit": 31, "wb": (36, 36), "tb": (91, 94), "targetPerTier": 4, "storyKeys": ["g4_u3_l15"], "unitTitle": "Κεφ. 29 · Η ηγεμονία της Θήβας"},
    {"unit": 32, "wb": (37, 37), "tb": (95, 97), "targetPerTier": 4, "storyKeys": ["g4_u3_l16"], "unitTitle": "Κεφ. 30 · Η Μακεδονία, μια νέα ελληνική δύναμη"},
    {"unit": 33, "wb": (38, 38), "tb": (98, 100), "targetPerTier": 4, "storyKeys": ["g4_u3_l17"], "unitTitle": "Κεφ. 31 · Ο Μ. Αλέξανδρος καταλαμβάνει τη Μ. Ασία και την Αίγυπτο"},
    {"unit": 34, "wb": (39, 39), "tb": (101, 103), "targetPerTier": 4, "storyKeys": ["g4_u3_l18"], "unitTitle": "Κεφ. 32 · Η πορεία προς την Ινδία. Το τέλος της εκστρατείας"},
    {"unit": 35, "wb": (40, 40), "tb": (104, 105), "targetPerTier": 4, "storyKeys": ["g4_u3_l19"], "unitTitle": "Κεφ. 33 · Ο θάνατος του Μ. Αλεξάνδρου"},
    {"unit": 36, "wb": (41, 42), "tb": (106, 106), "targetPerTier": 5, "storyKeys": ["g4_u3_l2", "g4_u3_l3", "g4_u3_l7", "g4_u3_l11", "g4_u3_l17"], "unitTitle": "Ενότητα 3 · Κλασικά Χρόνια — Επαναληπτικό"},
    {"unit": 37, "wb": (43, 43), "tb": (107, 109), "targetPerTier": 4, "storyKeys": ["g4_u4_l1"], "unitTitle": "Κεφ. 34 · Η αυτοκρατορία του Μ. Αλεξάνδρου χωρίζεται"},
    {"unit": 38, "wb": (44, 44), "tb": (110, 112), "targetPerTier": 4, "storyKeys": ["g4_u4_l2"], "unitTitle": "Κεφ. 35 · Ο Πύρρος, ο βασιλιάς της Ηπείρου"},
    {"unit": 39, "wb": (45, 45), "tb": (113, 114), "targetPerTier": 4, "storyKeys": ["g4_u4_l3"], "unitTitle": "Κεφ. 36 · Η καθημερινή ζωή στα ελληνιστικά χρόνια"},
    {"unit": 40, "wb": (46, 46), "tb": (115, 117), "targetPerTier": 4, "storyKeys": ["g4_u4_l4"], "unitTitle": "Κεφ. 37 · Οι τέχνες και τα γράμματα στα ελληνιστικά χρόνια"},
    {"unit": 41, "wb": (47, 47), "tb": (118, 120), "targetPerTier": 4, "storyKeys": ["g4_u4_l5"], "unitTitle": "Κεφ. 38 · Το ρωμαϊκό κράτος"},
    {"unit": 42, "wb": (48, 48), "tb": (121, 123), "targetPerTier": 4, "storyKeys": ["g4_u4_l6"], "unitTitle": "Κεφ. 39 · Η Καρχηδόνα συγκρούεται με τη Ρώμη"},
    {"unit": 43, "wb": (49, 49), "tb": (124, 125), "targetPerTier": 4, "storyKeys": ["g4_u4_l7"], "unitTitle": "Κεφ. 40 · Η υποταγή του ελληνικού κόσμου"},
    {"unit": 44, "wb": (50, 50), "tb": (126, 126), "targetPerTier": 5, "storyKeys": ["g4_u4_l1", "g4_u4_l2", "g4_u4_l4", "g4_u4_l6", "g4_u4_l7"], "unitTitle": "Ενότητα 4 · Ελληνιστικά Χρόνια — Επαναληπτικό"},
    {"unit": 45, "wb": (51, 51), "tb": (127, 129), "targetPerTier": 4, "storyKeys": ["g4_u5_l1", "g4_u5_l2"], "unitTitle": "Κεφ. 41 · Αρχαίο θέατρο & Η ελληνική γλώσσα"},
    {"unit": 46, "wb": (52, 52), "tb": (130, 136), "targetPerTier": 4, "storyKeys": ["g4_u5_l3"], "unitTitle": "Κεφ. 42 · Μια μέρα στην αρχαία Ολυμπία"},
    {"unit": 47, "wb": (53, 54), "tb": (137, 142), "targetPerTier": 5, "storyKeys": ["g4_u6_l1"], "unitTitle": "Κεφ. 43 · Η ιστορία του τόπου μου (Ρέθυμνο)"},
]

# Grade 3 workbook units (51 sections = 420 main Qs / 840 faces)
G3_UNITS_SPEC: list[dict[str, Any]] = [
    {"unit": 1, "wb": (5, 5), "tb": (7, 10), "targetPerTier": 4, "storyKeys": ["g3_u1_l1"], "unitTitle": "Εν. 1.1 · Η Τιτανομαχία"},
    {"unit": 2, "wb": (6, 6), "tb": (11, 14), "targetPerTier": 4, "storyKeys": ["g3_u1_l2"], "unitTitle": "Εν. 1.2 · Οι θεοί του Ολύμπου"},
    {"unit": 3, "wb": (7, 7), "tb": (15, 18), "targetPerTier": 4, "storyKeys": ["g3_u1_l3"], "unitTitle": "Εν. 1.3 · Οι θεές του Ολύμπου"},
    {"unit": 4, "wb": (8, 8), "tb": (19, 20), "targetPerTier": 4, "storyKeys": ["g3_u1_l4"], "unitTitle": "Εν. 1.4 · Ο Προμηθέας, η Πανδώρα, ο Δευκαλίωνας και η Πύρρα"},
    {"unit": 5, "wb": (9, 9), "tb": (20, 20), "tbCtx": (7, 20), "targetPerTier": 5, "storyKeys": ["g3_u1_l1", "g3_u1_l2", "g3_u1_l3", "g3_u1_l4"], "unitTitle": "Ενότητα 1 · Η δημιουργία του κόσμου — Επαναληπτικό"},
    {"unit": 6, "wb": (10, 10), "tb": (21, 25), "targetPerTier": 4, "storyKeys": ["g3_u2_l1"], "unitTitle": "Εν. 2.1 · Η γέννηση του Ηρακλή"},
    {"unit": 7, "wb": (11, 11), "tb": (26, 27), "targetPerTier": 4, "storyKeys": ["g3_u2_l2"], "unitTitle": "Εν. 2.2 · Το λιοντάρι της Νεμέας"},
    {"unit": 8, "wb": (12, 12), "tb": (28, 29), "targetPerTier": 4, "storyKeys": ["g3_u2_l3"], "unitTitle": "Εν. 2.3 · Η Λερναία Ύδρα και ο κάπρος του Ερύμανθου"},
    {"unit": 9, "wb": (13, 13), "tb": (30, 32), "targetPerTier": 4, "storyKeys": ["g3_u2_l4"], "unitTitle": "Εν. 2.4 · Το ελάφι με τα χρυσά κέρατα, οι Στυμφαλίδες όρνιθες, οι στάβλοι του Αυγεία"},
    {"unit": 10, "wb": (14, 14), "tb": (33, 35), "targetPerTier": 4, "storyKeys": ["g3_u2_l5"], "unitTitle": "Εν. 2.5 · Κι άλλοι άθλοι"},
    {"unit": 11, "wb": (15, 15), "tb": (36, 37), "targetPerTier": 4, "storyKeys": ["g3_u2_l6"], "unitTitle": "Εν. 2.6 · Ο Κέρβερος του Άδη και τα χρυσά μήλα των Εσπερίδων"},
    {"unit": 12, "wb": (16, 16), "tb": (38, 40), "targetPerTier": 4, "storyKeys": ["g3_u2_l7"], "unitTitle": "Εν. 2.7 · Το τέλος του Ηρακλή"},
    {"unit": 13, "wb": (17, 17), "tb": (41, 44), "targetPerTier": 4, "storyKeys": ["g3_u3_l1"], "unitTitle": "Εν. 3.1 · Θησέας, το βασιλόπουλο της Τροιζήνας"},
    {"unit": 14, "wb": (18, 18), "tb": (45, 46), "targetPerTier": 4, "storyKeys": ["g3_u3_l2"], "unitTitle": "Εν. 3.2 · Ο Θησέας σκοτώνει τον Μινώταυρο"},
    {"unit": 15, "wb": (19, 19), "tb": (47, 48), "targetPerTier": 4, "storyKeys": ["g3_u3_l3"], "unitTitle": "Εν. 3.3 · Ο Θησέας επιστρέφει στην Αθήνα"},
    {"unit": 16, "wb": (20, 20), "tb": (49, 51), "targetPerTier": 4, "storyKeys": ["g3_u4_l1"], "unitTitle": "Εν. 4.1 · Ο Φρίξος, η Έλλη και το χρυσόμαλλο δέρας"},
    {"unit": 17, "wb": (21, 21), "tb": (52, 53), "targetPerTier": 4, "storyKeys": ["g3_u4_l2"], "unitTitle": "Εν. 4.2 · Πελίας και Ιάσονας"},
    {"unit": 18, "wb": (22, 22), "tb": (54, 56), "targetPerTier": 4, "storyKeys": ["g3_u4_l3"], "unitTitle": "Εν. 4.3 · Η Αργοναυτική εκστρατεία"},
    {"unit": 19, "wb": (23, 23), "tb": (56, 56), "tbCtx": (23, 56), "targetPerTier": 5, "storyKeys": ["g3_u2_l2", "g3_u2_l6", "g3_u3_l2", "g3_u4_l1", "g3_u4_l3"], "unitTitle": "Ενότητες 2, 3, 4 · Ήρωες της Μυθολογίας — Επαναληπτικό"},
    {"unit": 20, "wb": (24, 24), "tb": (57, 60), "targetPerTier": 4, "storyKeys": ["g3_u5_l1"], "unitTitle": "Εν. 5.1 · Το μήλο της Έριδας"},
    {"unit": 21, "wb": (25, 25), "tb": (61, 63), "targetPerTier": 4, "storyKeys": ["g3_u5_l2"], "unitTitle": "Εν. 5.2 · Η θυσία της Ιφιγένειας"},
    {"unit": 22, "wb": (26, 26), "tb": (64, 66), "targetPerTier": 4, "storyKeys": ["g3_u5_l3"], "unitTitle": "Εν. 5.3 · Οι Αχαιοί φτάνουν στην Τροία"},
    {"unit": 23, "wb": (27, 27), "tb": (67, 69), "targetPerTier": 4, "storyKeys": ["g3_u5_l4"], "unitTitle": "Εν. 5.4 · Ο θυμός του Αχιλλέα"},
    {"unit": 24, "wb": (28, 28), "tb": (70, 72), "targetPerTier": 4, "storyKeys": ["g3_u5_l5"], "unitTitle": "Εν. 5.5 · Ο θάνατος του Πάτροκλου"},
    {"unit": 25, "wb": (29, 29), "tb": (73, 75), "targetPerTier": 4, "storyKeys": ["g3_u5_l6"], "unitTitle": "Εν. 5.6 · Ο Αχιλλέας σκοτώνει τον Έκτορα"},
    {"unit": 26, "wb": (30, 30), "tb": (76, 77), "targetPerTier": 4, "storyKeys": ["g3_u5_l7"], "unitTitle": "Εν. 5.7 · Το τέλος του Αχιλλέα"},
    {"unit": 27, "wb": (31, 31), "tb": (78, 80), "targetPerTier": 4, "storyKeys": ["g3_u5_l8"], "unitTitle": "Εν. 5.8 · Ο Δούρειος ίππος και η καταστροφή της Τροίας"},
    {"unit": 28, "wb": (32, 32), "tb": (81, 84), "targetPerTier": 4, "storyKeys": ["g3_u6_l1"], "unitTitle": "Εν. 6.1 · Στους Κίκονες, στους Λωτοφάγους και στους Κύκλωπες"},
    {"unit": 29, "wb": (33, 33), "tb": (85, 86), "targetPerTier": 4, "storyKeys": ["g3_u6_l2"], "unitTitle": "Εν. 6.2 · Στον Αίολο, στους Λαιστρυγόνες και στο νησί της Κίρκης"},
    {"unit": 30, "wb": (34, 34), "tb": (87, 88), "targetPerTier": 4, "storyKeys": ["g3_u6_l3"], "unitTitle": "Εν. 6.3 · Στον Άδη, στις Σειρήνες, στη Σκύλλα και στη Χάρυβδη"},
    {"unit": 31, "wb": (35, 35), "tb": (89, 91), "targetPerTier": 4, "storyKeys": ["g3_u6_l4"], "unitTitle": "Εν. 6.4 · Στο νησί του Ήλιου, της Καλυψώς και των Φαιάκων"},
    {"unit": 32, "wb": (36, 36), "tb": (92, 93), "targetPerTier": 4, "storyKeys": ["g3_u6_l5"], "unitTitle": "Εν. 6.5 · Ο Οδυσσέας στην Ιθάκη"},
    {"unit": 33, "wb": (37, 37), "tb": (94, 95), "targetPerTier": 4, "storyKeys": ["g3_u6_l6"], "unitTitle": "Εν. 6.6 · Ο Οδυσσέας σκοτώνει τους μνηστήρες"},
    {"unit": 34, "wb": (38, 39), "tb": (96, 96), "tbCtx": (58, 95), "targetPerTier": 5, "storyKeys": ["g3_u5_l1", "g3_u5_l6", "g3_u5_l8", "g3_u6_l1", "g3_u6_l6"], "unitTitle": "Ενότητες 5, 6 · Τρωικός Πόλεμος & Οδύσσεια — Επαναληπτικό"},
    {"unit": 35, "wb": (40, 40), "tb": (97, 100), "targetPerTier": 4, "storyKeys": ["g3_u7_l1"], "unitTitle": "Εν. 7.1 · Παλαιολιθική εποχή"},
    {"unit": 36, "wb": (41, 41), "tb": (101, 103), "targetPerTier": 4, "storyKeys": ["g3_u7_l2"], "unitTitle": "Εν. 7.2 · Νεολιθική εποχή"},
    {"unit": 37, "wb": (42, 42), "tb": (104, 106), "targetPerTier": 4, "storyKeys": ["g3_u7_l3"], "unitTitle": "Εν. 7.3 · Η Νεολιθική εποχή στην Ελλάδα"},
    {"unit": 38, "wb": (43, 43), "tb": (107, 110), "targetPerTier": 4, "storyKeys": ["g3_u8_l1"], "unitTitle": "Εν. 8.1 · Η ζωή των Κυκλαδιτών"},
    {"unit": 39, "wb": (44, 44), "tb": (111, 114), "targetPerTier": 4, "storyKeys": ["g3_u8_l2"], "unitTitle": "Εν. 8.2 · Η τέχνη των Κυκλαδιτών"},
    {"unit": 40, "wb": (45, 45), "tb": (114, 114), "tbCtx": (98, 114), "targetPerTier": 5, "storyKeys": ["g3_u7_l1", "g3_u7_l2", "g3_u7_l3", "g3_u8_l1", "g3_u8_l2"], "unitTitle": "Ενότητες 7, 8 · Λίθος & Κυκλαδικός Πολιτισμός — Επαναληπτικό"},
    {"unit": 41, "wb": (46, 46), "tb": (115, 116), "targetPerTier": 4, "storyKeys": ["g3_u9_l1"], "unitTitle": "Εν. 9.1 · Η Μινωική Κρήτη"},
    {"unit": 42, "wb": (47, 47), "tb": (117, 119), "targetPerTier": 4, "storyKeys": ["g3_u9_l2"], "unitTitle": "Εν. 9.2 · Το ανάκτορο της Κνωσού"},
    {"unit": 43, "wb": (48, 48), "tb": (120, 122), "targetPerTier": 4, "storyKeys": ["g3_u9_l3"], "unitTitle": "Εν. 9.3 · Η καθημερινή ζωή των Μινωιτών"},
    {"unit": 44, "wb": (49, 49), "tb": (123, 126), "targetPerTier": 4, "storyKeys": ["g3_u9_l4"], "unitTitle": "Εν. 9.4 · Η θρησκεία και η γραφή των Μινωιτών"},
    {"unit": 45, "wb": (50, 50), "tb": (127, 130), "targetPerTier": 4, "storyKeys": ["g3_u9_l5"], "unitTitle": "Εν. 9.5 · Η τέχνη των Μινωιτών"},
    {"unit": 46, "wb": (51, 51), "tb": (131, 134), "targetPerTier": 5, "storyKeys": ["g3_u10_l1", "g3_u10_l2"], "unitTitle": "Εν. 10.1–2 · Αχαιοί, οι πρώτοι Έλληνες & Η Κύπρος"},
    {"unit": 47, "wb": (52, 52), "tb": (135, 137), "targetPerTier": 4, "storyKeys": ["g3_u10_l3"], "unitTitle": "Εν. 10.3 · Η ακρόπολη των Μυκηνών"},
    {"unit": 48, "wb": (53, 53), "tb": (138, 141), "targetPerTier": 4, "storyKeys": ["g3_u10_l4"], "unitTitle": "Εν. 10.4 · Η καθημερινή ζωή των Μυκηναίων"},
    {"unit": 49, "wb": (54, 54), "tb": (142, 144), "targetPerTier": 4, "storyKeys": ["g3_u10_l5"], "unitTitle": "Εν. 10.5 · Η θρησκεία και η γραφή των Μυκηναίων"},
    {"unit": 50, "wb": (55, 55), "tb": (145, 146), "targetPerTier": 4, "storyKeys": ["g3_u10_l6"], "unitTitle": "Εν. 10.6 · Η τέχνη των Μυκηναίων"},
    {"unit": 51, "wb": (56, 57), "tb": (147, 149), "tbCtx": (115, 149), "targetPerTier": 5, "storyKeys": ["g3_u9_l1", "g3_u9_l2", "g3_u9_l4", "g3_u10_l1", "g3_u10_l3", "g3_u10_l5"], "unitTitle": "Ενότητες 9, 10 · Μινωικός & Μυκηναϊκός Πολιτισμός — Επαναληπτικό"},
]

BOOK_CONFIGS: dict[str, dict[str, Any]] = {
    "g4-istoria-wb": {
        "grade": 4,
        "tb_id": "g4-istoria",
        "ckpt_dir": BATCH4_CKPT_DIR,
        "units_spec": G4_UNITS_SPEC,
        "unit_by_num": {u["unit"]: u for u in G4_UNITS_SPEC},
        "default_short_title": "四年级历史 · 练习册",
        "default_zh_title": "希腊小学四年级历史练习册（Στα αρχαία χρόνια）",
        "default_orig_title": "Ιστορία Δ΄ Δημοτικού · Τετράδιο Εργασιών",
    },
    "g3-istoria-wb": {
        "grade": 3,
        "tb_id": "g3-istoria",
        "ckpt_dir": BATCH8_CKPT_DIR,
        "units_spec": G3_UNITS_SPEC,
        "unit_by_num": {u["unit"]: u for u in G3_UNITS_SPEC},
        "default_short_title": "三年级历史 · 练习册",
        "default_zh_title": "希腊小学三年级历史练习册（Από τη Μυθολογία στην Ιστορία）",
        "default_orig_title": "Ιστορία Γ΄ Δημοτικού · Τετράδιο Εργασιών",
    },
}

FORBIDDEN_OPEN_PERSONAL_RE = re.compile(
    r"(?:όπου\s+κατοικείς|το\s+επίθετό\s+σου|του\s+τόπου\s+σου|τη\s+δική\s+σου\s+επίσκεψη|"
    r"φτιάξεις\s+ένα\s+κολάζ|στην\s+περιοχή\s+σου|ζωγράφισε\s+το|στον\s+δήμο\s+σου|"
    r"τι\s+θα\s+ήθελες\s+να\s+κάνει\s+για\s+σένα|όνειρα\s+κάνουν\s+οι\s+δικοί\s+σας|"
    r"ζωγραφίζω|παντομίμα|εργαστήριο\s+των\s+ηλεκτρονικών\s+υπολογιστών)",
    re.I,
)

FORBIDDEN_DANGLING_VIS_RE = re.compile(
    r"(?:παρακάτω\s+εικόν|παρακάτω\s+χάρτ|παρακάτω\s+αγγεί|παρακάτω\s+πίνακ|παρακάτω\s+σχεδιάγραμ|"
    r"παρατήρησε\s+την\s+εικόνα|παρατήρησε\s+τις\s+δύο\s+εικόνες|παρατήρησε\s+το\s+αγγείο|"
    r"παρατήρησε\s+τον\s+χάρτη|σημείωσε\s+με\s+κόκκινα\s+βέλη|χρωμάτισε\s+στον\s+χάρτη|"
    r"στην\s+εικόνα\b|στο\s+κείμενο\s+[1-4]\b|στο\s+παραπάνω|στον\s+παραπάνω\s+μύθο)",
    re.I,
)

FORBIDDEN_PAGE_META_RE_EL = re.compile(
    r"(?:\bTB\b|σελ\.|σελίδα|βιβλίο\s+εργασιών|τετραδίου\s+εργασιών|σταυρόλεξο\s+της)",
    re.I,
)

FORBIDDEN_PAGE_META_RE_ZH = re.compile(
    r"(?:课本第\s*\d+|练习册第\s*\d+|Παράθεμα)",
)

GREEK_HIST_ALIASES: dict[str, list[str]] = {
    "Σόλωνας": ["Σόλων", "ο Σόλωνας", "ο Σόλων"],
    "Σόλων": ["Σόλωνας", "ο Σόλωνας", "ο Σόλων"],
    "Πλάτωνας": ["Πλάτων", "ο Πλάτωνας", "ο Πλάτων"],
    "Πλάτων": ["Πλάτωνας", "ο Πλάτωνας", "ο Πλάτων"],
    "Απόλλωνας": ["Απόλλων", "ο Απόλλωνας", "ο Απόλλων"],
    "Απόλλων": ["Απόλλωνας", "ο Απόλλωνας", "ο Απόλλων"],
    "Ποσειδώνας": ["Ποσειδών", "ο Ποσειδώνας", "ο Ποσειδών"],
    "Ποσειδών": ["Ποσειδώνας", "ο Ποσειδώνας", "ο Ποσειδών"],
    "Δίας": ["Ζευς", "ο Δίας"],
    "Μέγας Αλέξανδρος": ["Μ. Αλέξανδρος", "Αλέξανδρος", "ο Μέγας Αλέξανδρος", "ο Μ. Αλέξανδρος"],
    "Μ. Αλέξανδρος": ["Μέγας Αλέξανδρος", "Αλέξανδρος", "ο Μέγας Αλέξανδρος"],
    "Αλέξανδρος": ["Μέγας Αλέξανδρος", "Μ. Αλέξανδρος"],
    "Φίλιππος Β΄": ["Φίλιππος", "ο Φίλιππος", "Φίλιππος Β'"],
    "Φίλιππος": ["Φίλιππος Β΄", "ο Φίλιππος"],
    "Περικλής": ["ο Περικλής"],
    "Κλεισθένης": ["ο Κλεισθένης"],
    "Πεισίστρατος": ["ο Πεισίστρατος"],
    "Λεωνίδας": ["ο Λεωνίδας"],
    "Θεμιστοκλής": ["ο Θεμιστοκλής"],
    "Μιλτιάδης": ["ο Μιλτιάδης"],
    "Επαμεινώνδας": ["ο Επαμεινώνδας"],
    "Πελοπίδας": ["ο Πελοπίδας"],
    "Πύρρος": ["ο Πύρρος"],
    "Εκκλησία του δήμου": ["η Εκκλησία του δήμου", "Εκκλησία του Δήμου"],
    "Ηλιαία": ["η Ηλιαία"],
    "Άρειος Πάγος": ["ο Άρειος Πάγος"],
    "Παρθενώνας": ["ο Παρθενώνας", "Παρθενών"],
    "Φορτέτζα": ["Φορτέτσα", "η Φορτέτζα", "η Φορτέτσα"],
    "Φορτέτσα": ["Φορτέτζα", "η Φορτέτσα", "η Φορτέτζα"],
    "Ισθμό": ["Ισθμός", "ο Ισθμός", "Ισθμό της Κορίνθου", "Ισθμός της Κορίνθου"],
    "μισθό": ["μισθός", "ο μισθός", "χρήματα", "αμοιβή"],
    "Κύπρο": ["Κύπρος", "η Κύπρος", "στην Κύπρο"],
    "Καβάφης": ["Κ. Π. Καβάφης", "Κωνσταντίνος Καβάφης", "ο Καβάφης"],
    "Κρόνος": ["ο Κρόνος"],
    "Προμηθέας": ["Προμηθεύς", "ο Προμηθέας"],
    "Δευκαλίωνας": ["Δευκαλίων", "ο Δευκαλίωνας"],
    "Πλούτωνας": ["Πλούτων", "Άδης", "ο Πλούτωνας", "ο Άδης"],
    "Άδης": ["Πλούτωνας", "ο Άδης", "ο Πλούτωνας"],
    "Ήφαιστος": ["ο Ήφαιστος"],
    "Ερμής": ["ο Ερμής"],
    "Άρης": ["ο Άρης"],
    "Αθηνά": ["η Αθηνά"],
    "Ήρα": ["η Ήρα"],
    "Δήμητρα": ["η Δήμητρα"],
    "Αφροδίτη": ["η Αφροδίτη"],
    "Άρτεμη": ["Άρτεμις", "η Άρτεμη", "η Άρτεμις"],
    "Εστία": ["η Εστία"],
    "Ηρακλής": ["ο Ηρακλής"],
    "Ευρυσθέας": ["ο Ευρυσθέας"],
    "Ιόλαος": ["ο Ιόλαος"],
    "Θησέας": ["ο Θησέας"],
    "Αιγέας": ["ο Αιγέας"],
    "Μίνωας": ["Μίνως", "ο Μίνωας"],
    "Μινώταυρος": ["ο Μινώταυρος"],
    "Αριάδνη": ["η Αριάδνη"],
    "Δαίδαλος": ["ο Δαίδαλος"],
    "Ίκαρος": ["ο Ίκαρος"],
    "Ιάσονας": ["Ιάσων", "ο Ιάσονας"],
    "Πελίας": ["ο Πελίας"],
    "Μήδεια": ["η Μήδεια"],
    "Φρίξος": ["ο Φρίξος"],
    "Έλλη": ["η Έλλη"],
    "Αχιλλέας": ["Αχιλλεύς", "ο Αχιλλέας"],
    "Έκτορας": ["Έκτωρ", "ο Έκτορας"],
    "Πάτροκλος": ["ο Πάτροκλος"],
    "Αγαμέμνονας": ["Αγαμέμνων", "ο Αγαμέμνονας"],
    "Μενέλαος": ["ο Μενέλαος"],
    "Πρίαμος": ["ο Πρίαμος"],
    "Πάρης": ["ο Πάρης"],
    "Οδυσσέας": ["Οδυσσεύς", "ο Οδυσσέας"],
    "Πηνελόπη": ["η Πηνελόπη"],
    "Τηλέμαχος": ["ο Τηλέμαχος"],
    "Πολύφημος": ["ο Πολύφημος"],
    "Αίολος": ["ο Αίολος"],
    "Κίρκη": ["η Κίρκη"],
    "Καλυψώ": ["η Καλυψώ"],
    "Ναυσικά": ["η Ναυσικά"],
    "Εύμαιος": ["ο Εύμαιος"],
    "Δούρειος ίππος": ["ο Δούρειος ίππος", "Δούρειος Ίππος"],
    "αχίλλειος πτέρνα": ["η αχίλλειος πτέρνα", "Αχίλλειος πτέρνα"],
    "χρυσόμαλλο δέρας": ["το χρυσόμαλλο δέρας"],
    "μίτος της Αριάδνης": ["ο μίτος της Αριάδνης"],
    "Γραμμική Α΄": ["Γραμμική Α'", "Γραμμική Α", "η Γραμμική Α΄", "Γραμμική γραφή Α΄"],
    "Γραμμική Β΄": ["Γραμμική Β'", "Γραμμική Β", "η Γραμμική Β΄", "Γραμμική γραφή Β΄"],
    "Κνωσός": ["Κνωσσός", "η Κνωσός"],
    "Μυκήνες": ["οι Μυκήνες"],
    "οψιανός": ["οψιδιανός", "ο οψιανός"],
    "κυκλώπεια τείχη": ["τα κυκλώπεια τείχη"],
    "Πύλη των Λεόντων": ["η Πύλη των Λεόντων"],
    "θολωτός τάφος": ["θολωτοί τάφοι", "ο θολωτός τάφος"],
}

ZH_HIST_SYNONYMS: list[tuple[str, list[str]]] = [
    ("希洛人", ["黑劳士", "斯巴达奴隶"]),
    ("黑劳士", ["希洛人"]),
    ("公民大会", ["雅典公民大会"]),
    ("雅典公民大会", ["公民大会"]),
    ("陶片放逐法", ["陶片放逐制", "贝壳放逐法"]),
    ("陶片放逐制", ["陶片放逐法"]),
    ("波希战争", ["希波战争"]),
    ("希波战争", ["波希战争"]),
    ("伯罗奔尼撒同盟", ["伯罗奔尼撒联盟"]),
    ("伯罗奔尼撒联盟", ["伯罗奔尼撒同盟"]),
    ("提洛同盟", ["雅典海上同盟"]),
    ("雅典海上同盟", ["提洛同盟"]),
    ("亚历山大大帝", ["马其顿的亚历山大", "亚历山大"]),
    ("亚历山大", ["亚历山大大帝", "马其顿的亚历山大"]),
    ("元老院", ["罗马元老院"]),
    ("贵族", ["贵族阶层"]),
    ("民主制", ["民主政体", "雅典民主制"]),
    ("寡头制", ["寡头政体"]),
    ("僭主制", ["僭主政治"]),
    ("米太亚得", ["米尔提亚德", "米尔提阿得斯"]),
    ("庇西特拉图", ["庇西特拉妥"]),
    ("马尔多尼乌斯", ["玛尔多尼乌斯", "马多尼乌斯"]),
    ("欧律比亚德斯", ["欧里比亚德斯"]),
    ("阿里斯提德", ["阿里斯泰德"]),
    ("佩尔狄卡斯", ["帕迪卡斯"]),
    ("塔兰托", ["他林敦"]),
    ("推罗", ["泰尔"]),
    ("高加米拉", ["高伽米拉"]),
    ("喀罗尼亚", ["凯罗尼亚"]),
    ("格拉尼库斯河", ["格拉尼卡斯河"]),
    ("五百人议事会", ["五百人会议", "500人议事会"]),
    ("泛雅典娜节", ["泛雅典娜赛会"]),
    ("爱奥尼亚柱式", ["爱奥尼柱式"]),
    ("黄金时代", ["黄金世纪"]),
    ("内战", ["同族战争"]),
    ("西西里远征", ["远征西西里"]),
    ("安塔尔基达斯和约", ["大王和约"]),
    ("斜线方阵", ["斜行方阵"]),
    ("萨拉皮斯", ["塞拉皮斯"]),
    ("阿里斯塔克", ["阿里斯塔克罗斯"]),
    ("埃托利亚同盟", ["埃托利亚联盟"]),
    ("希腊化时期", ["希腊化时代"]),
    ("古典时期", ["古典时代"]),
    ("罗马统治时期", ["罗马统治时代"]),
    ("金象牙雕像", ["黄金象牙雕像"]),
    ("阿开亚人", ["亚该亚人"]),
    ("亚该亚人", ["阿开亚人"]),
    ("赫拉克勒斯", ["海格力斯", "赫丘利"]),
    ("忒修斯", ["提修斯"]),
    ("米诺陶洛斯", ["牛头人身怪", "牛头怪", "弥诺陶洛斯"]),
    ("米诺斯文明", ["克里特文明", "米诺文明"]),
    ("迈锡尼文明", ["迈锡尼文化"]),
    ("基克拉泽斯文明", ["基克拉迪文明", "基克拉泽斯文化"]),
    ("伊阿宋", ["杰森"]),
    ("阿尔戈号", ["阿耳戈号"]),
    ("阿喀琉斯", ["阿基里斯"]),
    ("阿喀琉斯之踵", ["阿基里斯之踵", "致命弱点"]),
    ("特洛伊木马", ["木马计"]),
    ("赫克托耳", ["赫克托尔", "赫克托"]),
    ("帕特罗克洛斯", ["帕特洛克勒斯"]),
    ("墨涅拉俄斯", ["墨涅拉奥斯"]),
    ("伊菲革涅亚", ["伊菲格涅亚"]),
    ("奥德修斯", ["尤利西斯"]),
    ("佩涅洛佩", ["珀涅罗珀"]),
    ("波吕斐摩斯", ["独眼巨人波吕斐摩斯"]),
    ("伊萨卡", ["伊塔卡", "伊萨卡岛"]),
    ("施里曼", ["海因里希·施里曼", "谢里曼"]),
    ("海因里希·施里曼", ["施里曼", "谢里曼"]),
    ("伊文思", ["亚瑟·伊文思", "伊文斯", "亚瑟·伊文斯"]),
    ("亚瑟·伊文思", ["伊文思", "伊文斯"]),
    ("文特里斯", ["迈克尔·文特里斯"]),
    ("线形文字A", ["线性文字A"]),
    ("线形文字B", ["线性文字B"]),
    ("旧石器时代", ["旧石器时期"]),
    ("新石器时代", ["新石器时期"]),
    ("青铜时代", ["青铜时期"]),
    ("黑曜石", ["黑曜岩"]),
    ("圆顶墓", ["蜂巢墓", "圆顶王陵"]),
    ("独眼巨人城墙", ["巨石城墙"]),
    ("狮子门", ["迈锡尼狮子门"]),
    ("阿里阿德涅之线", ["阿里阿德涅的线团"]),
    ("潘多拉魔盒", ["潘多拉的罐子", "潘多拉之盒"]),
]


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


def build_zh_vocab_lookup() -> dict[str, list[str]]:
    """Map normalized Greek Story Hall term -> list of reviewed Chinese glosses."""
    out: dict[str, list[str]] = {}
    if not HISTORY_VOCAB_PATH.exists():
        return out
    vocab = load_json(HISTORY_VOCAB_PATH)
    for entries in vocab.values():
        if not isinstance(entries, list):
            continue
        for e in entries:
            el = normalize_text(str(e.get("el") or ""))
            zh = normalize_text(str(e.get("zh") or ""))
            if not el or not zh:
                continue
            zh_clean = re.sub(r"[（(][^）)]*[）)]", "", zh).strip()
            candidates = [c.strip() for c in re.split(r"[/、；;]+", zh_clean) if c.strip()]
            for key in (el, re.sub(r"^(?:ο|η|το|οι|τα|τον|την|του|της|των)\s+", "", el, flags=re.I)):
                nk = key.lower()
                bucket = out.setdefault(nk, [])
                for c in [zh, zh_clean, *candidates]:
                    if c and c not in bucket:
                        bucket.append(c)
    return out


def enrich_istoria_acceptable(
    q_type: str,
    expected: str,
    acceptable: list[str],
    prompt_el: str,
    key_terms: list[dict[str, str]],
    zh_vocab_lookup: dict[str, list[str]],
) -> list[str]:
    out: list[str] = []
    for x in [expected, *acceptable]:
        nx = normalize_text(x)
        if nx and nx not in out:
            out.append(nx)

    if q_type == "short_el":
        bare = re.sub(r"^(?:ο|η|το|οι|τα)\s+", "", expected, flags=re.I).strip()
        if bare and bare != expected and bare not in out:
            out.append(bare)
        for alias in GREEK_HIST_ALIASES.get(expected, []) + GREEK_HIST_ALIASES.get(bare, []):
            if alias not in out:
                out.append(alias)
        if "΄" in expected or "’" in expected:
            straight = expected.replace("΄", "'").replace("’", "'")
            nokeraia = expected.replace("΄", "").replace("’", "'").strip()
            for v in (straight, nokeraia):
                if v and v not in out:
                    out.append(v)
        # If expected starts with Ο / Η / Το vs lowercase variant, add bare capitalized form
        if bare:
            for art in ("ο", "η", "το", "οι"):
                pref = f"{art} {bare}"
                if pref in GREEK_HIST_ALIASES.get(bare, []) and pref not in out:
                    out.append(pref)

    elif q_type == "short_zh":
        # Strip parenthetical note inside expected answer as acceptable alternative
        stripped = re.sub(r"[（(][^）)]*[）)]", "", expected).strip()
        if stripped and stripped not in out:
            out.append(stripped)
        # Synonym pairs
        for base_zh, syns in ZH_HIST_SYNONYMS:
            if expected == base_zh or stripped == base_zh:
                for s in syns:
                    if s not in out:
                        out.append(s)
        # Cross-match Story Hall Greek terms mentioned in keyTerms or promptEl
        for kt in key_terms:
            kel = normalize_text(str(kt.get("el") or "")).lower()
            kbare = re.sub(r"^(?:ο|η|το|οι|τα|τον|την|του|της|των)\s+", "", kel, flags=re.I)
            for cand_k in (kel, kbare):
                for gloss in zh_vocab_lookup.get(cand_k, []):
                    # Only attach Story Hall gloss if it shares the same expected answer root
                    if expected in gloss or gloss in expected or stripped in gloss:
                        if gloss not in out:
                            out.append(gloss)
    return out


def validate_subquestion(
    raw: dict[str, Any],
    is_followup: bool,
    key_terms: list[dict[str, str]],
    zh_vocab_lookup: dict[str, list[str]],
) -> tuple[dict[str, Any] | None, str]:
    q_type = str(raw.get("qType") or "").strip()
    if q_type not in {"choice", "short_el", "short_zh"}:
        return None, f"bad_qType_{q_type!r}"

    prompt_el = normalize_text(str(raw.get("promptEl") or ""))
    prompt_zh = normalize_text(str(raw.get("promptZh") or ""))
    expected = normalize_text(str(raw.get("expectedAnswer") or ""))

    if len(prompt_el) < 8 or len(prompt_zh) < 4 or not expected:
        return None, "empty_prompt_or_answer"
    if not GREEK_RE.search(prompt_el):
        return None, "promptEl_no_greek"
    if not ZH_RE.search(prompt_zh):
        return None, "promptZh_no_zh"
    if ENG_WORD_RE.search(prompt_zh):
        return None, f"english_in_promptZh:{ENG_WORD_RE.findall(prompt_zh)}"
    if FORBIDDEN_OPEN_PERSONAL_RE.search(prompt_el):
        return None, f"forbidden_open_personal:{FORBIDDEN_OPEN_PERSONAL_RE.findall(prompt_el)}"
    if FORBIDDEN_DANGLING_VIS_RE.search(prompt_el):
        return None, f"forbidden_dangling_visual:{FORBIDDEN_DANGLING_VIS_RE.findall(prompt_el)}"
    if FORBIDDEN_PAGE_META_RE_EL.search(prompt_el):
        return None, f"forbidden_page_meta_el:{FORBIDDEN_PAGE_META_RE_EL.findall(prompt_el)}"
    if FORBIDDEN_PAGE_META_RE_ZH.search(prompt_zh):
        return None, f"forbidden_page_meta_zh:{FORBIDDEN_PAGE_META_RE_ZH.findall(prompt_zh)}"
    if (
        len(expected) >= 2
        and GREEK_RE.search(expected)
        and expected.lower() in prompt_zh.lower()
        and expected.lower() not in prompt_el.lower()
    ):
        return None, f"answer_leak_in_promptZh:{expected!r}"
    if len(expected) > 100:
        return None, "expected_too_long"

    acceptable = enrich_istoria_acceptable(
        q_type=q_type,
        expected=expected,
        acceptable=clean_str_list(raw.get("acceptableAnswers")),
        prompt_el=prompt_el,
        key_terms=key_terms,
        zh_vocab_lookup=zh_vocab_lookup,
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

    if q_type == "short_el":
        if not GREEK_RE.search(expected):
            return None, "short_el_no_greek"
        if len(expected.split()) > 4:
            return None, f"short_el_too_many_words:{expected!r}"
        if not any(ch in prompt_el for ch in ("____", "→", ":", ";", "?")):
            return None, "short_el_unclear_cloze"
    elif q_type == "short_zh":
        if not ZH_RE.search(expected):
            return None, "short_zh_no_zh"
        if ENG_WORD_RE.search(expected):
            return None, f"english_in_short_zh:{expected!r}"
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
    unit_spec: dict[str, Any],
    tier: str,
    zh_vocab_lookup: dict[str, list[str]],
    book_id: str,
    grade: int,
) -> tuple[dict[str, Any] | None, str]:
    key_terms: list[dict[str, str]] = []
    for kt in raw.get("keyTerms") or []:
        if isinstance(kt, dict) and kt.get("el") and kt.get("zh"):
            el_t = normalize_text(str(kt["el"]))
            zh_t = normalize_text(str(kt["zh"]))
            if GREEK_RE.search(el_t) and ZH_RE.search(zh_t):
                key_terms.append({"el": el_t, "zh": zh_t})
    key_terms = key_terms[:5]

    main_norm, reason = validate_subquestion(raw, False, key_terms, zh_vocab_lookup)
    if not main_norm:
        return None, f"main:{reason}"

    fu_raw = raw.get("followUp")
    if not isinstance(fu_raw, dict):
        return None, "no_followup"
    fu_norm, fu_reason = validate_subquestion(fu_raw, True, key_terms, zh_vocab_lookup)
    if not fu_norm:
        return None, f"fu:{fu_reason}"
    if norm_key(main_norm["promptEl"]) == norm_key(fu_norm["promptEl"]):
        return None, "fu_same_as_main"

    fu_exp_zh = normalize_text(str(fu_raw.get("explanationZh") or ""))
    if len(fu_exp_zh) < 10 or not ZH_RE.search(fu_exp_zh):
        return None, "bad_fu_explanationZh"
    if ENG_WORD_RE.search(fu_exp_zh):
        return None, f"english_in_fu_exp:{ENG_WORD_RE.findall(fu_exp_zh)}"
    fu_norm["explanationZh"] = fu_exp_zh

    exp_raw = raw.get("explanation") or {}
    core = normalize_text(str(exp_raw.get("coreRuleZh") or ""))
    step = normalize_text(str(exp_raw.get("stepByStepZh") or ""))
    trap = normalize_text(str(exp_raw.get("trapTipZh") or ""))
    if any(len(x) < 8 or not ZH_RE.search(x) for x in (core, step, trap)):
        return None, "bad_explanation"
    for field_name, field_val in (("coreRuleZh", core), ("stepByStepZh", step), ("trapTipZh", trap)):
        if ENG_WORD_RE.search(field_val):
            return None, f"english_in_{field_name}:{ENG_WORD_RE.findall(field_val)}"

    slug = re.sub(r"[^a-z0-9-]+", "-", str(raw.get("conceptSlug") or "").strip().lower()).strip("-")
    if not slug:
        slug = f"g{grade}-istoria-u{unit_spec['unit']:02d}-{tier[:4]}-{abs(hash(main_norm['promptEl'])) % 9999:04d}"
    topic_zh = normalize_text(str(raw.get("topicZh") or "历史核心巩固"))
    if not ZH_RE.search(topic_zh) or ENG_WORD_RE.search(topic_zh):
        return None, f"bad_topicZh:{topic_zh!r}"

    wb_from, wb_to = unit_spec["wb"]
    item: dict[str, Any] = {
        "tier": tier,
        "subject": "istoria",
        "grade": grade,
        "bookId": book_id,
        "unit": unit_spec["unit"],
        "unitTitle": unit_spec["unitTitle"],
        "fromPage": wb_from,
        "toPage": wb_to,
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


def dump_unit_context_mode(book_id: str, u_start: int, u_end: int) -> int:
    cfg = BOOK_CONFIGS[book_id]
    wb_pages = load_json(TEXTBOOK_DIR / f"{book_id}.json").get("pages", {})
    tb_pages = load_json(TEXTBOOK_DIR / f"{cfg['tb_id']}.json").get("pages", {})
    vocab = load_json(HISTORY_VOCAB_PATH) if HISTORY_VOCAB_PATH.exists() else {}

    for spec in cfg["units_spec"]:
        u = spec["unit"]
        if not (u_start <= u <= u_end):
            continue
        wb_a, wb_b = spec["wb"]
        tb_a, tb_b = spec.get("tbCtx", spec["tb"])
        print("=" * 72)
        print(f"UNIT {u:02d} | {spec['unitTitle']} | wb=p.{wb_a}-{wb_b} | tb=p.{tb_a}-{tb_b} | targetPerTier={spec['targetPerTier']}")
        print(f"Checkpoints: {book_id}_u{u:02d}_p{wb_a}_{wb_b}_base.json & _extension.json")
        print("--- WORKBOOK TEXT ---")
        for p in range(wb_a, wb_b + 1):
            print(f"[WB p.{p}]\n{(wb_pages.get(str(p)) or '').strip()}")
        print("--- PAIRED TEXTBOOK TEXT ---")
        tb_span = tb_b - tb_a
        if tb_span <= 6:
            for p in range(tb_a, tb_b + 1):
                print(f"[TB p.{p}]\n{(tb_pages.get(str(p)) or '').strip()}")
        else:
            key_ps = sorted(set([*range(spec["tb"][0], spec["tb"][1] + 1), *range(tb_a, tb_b + 1, 3)]))
            for p in key_ps:
                txt = (tb_pages.get(str(p)) or "").strip()
                limit = 1600 if spec["tb"][0] <= p <= spec["tb"][1] else 500
                print(f"[TB p.{p}]\n{txt[:limit]}")
        print("--- STORY HALL GLOSSARY (history_vocab_index.json) ---")
        seen_k = set()
        terms = []
        for sk in spec["storyKeys"]:
            for e in vocab.get(sk, []):
                el = e.get("el", "")
                zh = e.get("zh", "")
                if el and (el, zh) not in seen_k:
                    seen_k.add((el, zh))
                    terms.append(f"{el}={zh}")
        print(" | ".join(terms))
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

    if book_id not in BOOK_CONFIGS or tier not in {"base", "extension"}:
        print(f"FAIL: Invalid metadata ({book_id}, u={unit}, p={from_page}-{to_page}, tier={tier!r})", file=sys.stderr)
        return 1
    cfg = BOOK_CONFIGS[book_id]
    unit_by_num = cfg["unit_by_num"]
    if unit not in unit_by_num:
        print(f"FAIL: Unknown unit {unit} for {book_id}", file=sys.stderr)
        return 1
    spec = unit_by_num[unit]
    if (from_page, to_page) != spec["wb"]:
        print(f"FAIL: Unit {unit} expects wb={spec['wb']}, got {(from_page, to_page)}", file=sys.stderr)
        return 1

    zh_vocab_lookup = build_zh_vocab_lookup()
    valid_qs: list[dict[str, Any]] = []
    seen_prompts: set[str] = set()
    seen_fu_prompts: set[str] = set()
    rejected: list[str] = []

    for idx, raw in enumerate(raw_qs):
        if not isinstance(raw, dict):
            rejected.append(f"idx={idx}: not_dict")
            continue
        item, reason = validate_and_normalize_item(raw, spec, tier, zh_vocab_lookup, book_id, cfg["grade"])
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

    target = int(spec["targetPerTier"])
    choice_cnt = sum(1 for q in valid_qs[:target] if q["qType"] == "choice")
    non_choice_cnt = len(valid_qs[:target]) - choice_cnt
    if choice_cnt < 2 or non_choice_cnt < 1:
        print(
            f"FAIL: {ckpt_path.name} mix invalid for first {target} items: choice={choice_cnt} (need >=2), short_el/short_zh={non_choice_cnt} (need >=1)",
            file=sys.stderr,
        )
        return 1

    if len(valid_qs) < target:
        print(f"FAIL: valid={len(valid_qs)} < required={target} ({ckpt_path.name})", file=sys.stderr)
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

    print(f"VALIDATED OK: {len(valid_qs)}/{target} (choice={choice_cnt}, short={non_choice_cnt}) ({ckpt_path.name})")
    return 0


def balance_choice_options(questions: list[dict[str, Any]]) -> None:
    """Deterministically rotate choice options so A/B/C/D each appear ~25%."""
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


def assemble_only_mode(book_id: str) -> int:
    cfg = BOOK_CONFIGS[book_id]
    ckpt_dir = cfg["ckpt_dir"]
    catalog = load_json(CATALOG_PATH)
    book_meta = next((b for b in catalog.get("books", []) if b["id"] == book_id), {})

    final_questions: list[dict[str, Any]] = []
    seen_global_prompts: set[str] = set()
    seen_global_fu: set[str] = set()
    missing: list[str] = []

    for spec in cfg["units_spec"]:
        u = spec["unit"]
        a, b = spec["wb"]
        target = int(spec["targetPerTier"])
        for tier in ("base", "extension"):
            ckpt_file = ckpt_dir / f"{book_id}_u{u:02d}_p{a}_{b}_{tier}.json"
            if not ckpt_file.exists():
                missing.append(ckpt_file.name)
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
                if pk in seen_global_prompts or fuk in seen_global_fu:
                    continue
                seen_global_prompts.add(pk)
                seen_global_fu.add(fuk)
                item = dict(q)
                item["id"] = f"{book_id}-u{u:02d}-p{a}_{b}-{tier_tag}-{seq:02d}"
                seq += 1
                taken += 1
                final_questions.append(item)
            if taken < target:
                print(f"FAIL: {ckpt_file.name} yielded only {taken}/{target} unique items", file=sys.stderr)
                return 1

    if missing:
        print(f"Missing checkpoint files ({len(missing)}): {missing[:15]}", file=sys.stderr)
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
        us["baseCount"] += 1 if q["tier"] == "base" else 0
        us["extensionCount"] += 1 if q["tier"] == "extension" else 0
        us["totalCount"] += 1

    payload = {
        "schemaVersion": "1.0",
        "bookId": book_id,
        "subject": "istoria",
        "grade": cfg["grade"],
        "shortTitle": book_meta.get("shortTitle", cfg["default_short_title"]),
        "zhTitle": book_meta.get("zhTitle", cfg["default_zh_title"]),
        "origTitle": book_meta.get("origTitle", cfg["default_orig_title"]),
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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--book", choices=sorted(BOOK_CONFIGS.keys()), default="g4-istoria-wb")
    parser.add_argument("--dump-unit-context", nargs=2, type=int, metavar=("U_START", "U_END"))
    parser.add_argument("--validate-ckpt", metavar="CKPT_JSON_PATH")
    parser.add_argument("--assemble-only", action="store_true")
    args = parser.parse_args()

    BOOK_CONFIGS[args.book]["ckpt_dir"].mkdir(parents=True, exist_ok=True)

    if args.dump_unit_context:
        return dump_unit_context_mode(args.book, args.dump_unit_context[0], args.dump_unit_context[1])
    if args.validate_ckpt:
        return validate_ckpt_mode(args.validate_ckpt)
    if args.assemble_only:
        return assemble_only_mode(args.book)

    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())

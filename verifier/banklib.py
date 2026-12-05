"""Shared loading helpers for the SKD trainer verification suite.

Reads the item bank and mock files produced by the writers from
../data/ and exposes them as validated Python structures.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

VERIFIER_DIR = Path(__file__).resolve().parent
DATA_DIR = VERIFIER_DIR.parent / "data"

BANK_FILES = {
    "TWK": "twk.json",
    "TIU-logic": "tiu-logic.json",
    "TIU-visual": "tiu-visual.json",
    "TKP": "tkp.json",
}
MOCK_FILES = ["mocks.json", "mock-exams.json"]

SECTION_OF_FILE = {
    "twk.json": "TWK",
    "tiu-logic.json": "TIU",
    "tiu-visual.json": "TIU",
    "tkp.json": "TKP",
}

ITEM_ID_RE = re.compile(r"^(twk|tiu-logic|tiu-visual|tkp)-[a-z0-9-]*[a-z0-9]$")

TWK_SUBS = ["Nasionalisme", "Integritas", "Bela Negara",
            "Empat Konsensus Kebangsaan", "Bahasa Indonesia"]
TIU_LOGIC_SUBS = ["silogisme", "penalaran induktif", "penalaran analitis",
                  "berhitung", "deret angka"]
TIU_VISUAL_SUBS = ["perbandingan kuantitatif", "soal cerita", "serial gambar",
                   "analogi gambar", "penalaran matriks"]
TKP_SUBS = ["Pelayanan Publik", "Jejaring Kerja", "Sosial Budaya",
            "Adaptasi TIK", "Profesionalisme", "Antiradikalisme"]
ALL_21_SUBS = TWK_SUBS + TIU_LOGIC_SUBS + TIU_VISUAL_SUBS + TKP_SUBS

ALLOWED_FIELDS = {"id", "section", "sub_material", "difficulty", "prompt",
                  "options", "key", "explanation", "citation", "tkp_weights"}


class DataMissing(Exception):
    pass


def _unwrap(payload, container_key):
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict) and container_key in payload:
        return payload[container_key]
    raise ValueError(f"unexpected file shape, expected list or "
                     f"object with '{container_key}'")


def load_bank(data_dir: Path | None = None):
    """Load all bank items. Returns (items, errors) where items is a list
    of dicts with an added '_file' key, and errors lists structural
    problems found per item."""
    data_dir = Path(data_dir) if data_dir else DATA_DIR
    items, errors = [], []
    for fname, section in SECTION_OF_FILE.items():
        path = data_dir / fname
        if not path.exists():
            raise DataMissing(f"{path} not found; the writer has not finished")
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            raise DataMissing(f"{fname} is not valid JSON: {e}")
        try:
            file_items = _unwrap(payload, "items")
        except ValueError as e:
            raise DataMissing(f"{fname}: {e}")
        for idx, item in enumerate(file_items):
            item = dict(item)
            item["_file"] = fname
            item["_pos"] = idx
            errs = validate_item(item, section)
            if errs:
                errors.extend((item.get("id", f"{fname}#{idx}"), e) for e in errs)
            items.append(item)
    return items, errors


def validate_item(item: dict, expected_section: str):
    """Return list of structural errors for one item ([] when clean)."""
    errs = []
    iid = item.get("id", "<missing id>")
    for field in ("id", "section", "sub_material", "difficulty", "prompt",
                  "options", "key", "explanation"):
        if field not in item:
            errs.append(f"{iid}: missing field '{field}'")
    extra = set(item) - ALLOWED_FIELDS - {"_file", "_pos"}
    if extra:
        errs.append(f"{iid}: unexpected fields {sorted(extra)}")

    if item.get("section") != expected_section:
        errs.append(f"{iid}: section {item.get('section')!r} != {expected_section!r}")

    if not isinstance(item.get("id"), str) or not ITEM_ID_RE.match(item.get("id", "")):
        errs.append(f"{iid}: id does not match pattern")

    if item.get("difficulty") not in ("easy", "medium", "hard"):
        errs.append(f"{iid}: bad difficulty {item.get('difficulty')!r}")

    prompt = item.get("prompt")
    if not isinstance(prompt, str) or len(prompt) < 10:
        errs.append(f"{iid}: prompt missing or too short")

    expl = item.get("explanation")
    if not isinstance(expl, str) or len(expl) < 60:
        errs.append(f"{iid}: explanation missing or too short (<60 chars)")

    options = item.get("options")
    section = item.get("section")
    if isinstance(options, list):
        if section in ("TWK", "TIU") and not (4 <= len(options) <= 5):
            errs.append(f"{iid}: {section} needs 4-5 options, got {len(options)}")
        if section == "TKP" and len(options) != 5:
            errs.append(f"{iid}: TKP needs exactly 5 options, got {len(options)}")
        if any(not isinstance(o, str) or not o.strip() for o in options):
            errs.append(f"{iid}: empty/non-string option")
        dup = {o.strip().lower() for o in options if isinstance(o, str)}
        if len(dup) != len(options):
            errs.append(f"{iid}: duplicate options")
    else:
        errs.append(f"{iid}: options must be an array")

    key = item.get("key")
    if not isinstance(key, int) or not (0 <= key <= 4):
        errs.append(f"{iid}: key must be integer 0-4, got {key!r}")

    if section == "TKP":
        w = item.get("tkp_weights")
        if not (isinstance(w, list) and len(w) == 5
                and all(isinstance(x, int) and 1 <= x <= 5 for x in w)):
            errs.append(f"{iid}: tkp_weights must be 5 integers 1-5, got {w!r}")
        else:
            if w.count(5) != 1:
                errs.append(f"{iid}: exactly one weight may be 5 (got {w})")
            if key < 0 or key >= 5 or w[key] != 5:
                errs.append(f"{iid}: key {key} must point at the weight-5 option")
    else:
        if "tkp_weights" in item:
            errs.append(f"{iid}: tkp_weights not allowed on {section}")

    if "citation" in item and (not isinstance(item["citation"], str)
                               or len(item["citation"]) < 5):
        errs.append(f"{iid}: citation too short")
    return errs


def load_mocks(data_dir: Path | None = None):
    """Load mock definitions. Returns list of mocks or raises DataMissing."""
    data_dir = Path(data_dir) if data_dir else DATA_DIR
    for fname in MOCK_FILES:
        path = data_dir / fname
        if path.exists():
            payload = json.loads(path.read_text(encoding="utf-8"))
            try:
                return _unwrap(payload, "mocks")
            except ValueError as e:
                raise DataMissing(f"{fname}: {e}")
    raise DataMissing("no mocks.json / mock-exams.json in data/")


def mock_items(mock: dict) -> int:
    return len(mock.get("item_ids", []))
"""Blind second-pass item audit.

Samples 200 items at random (seeded, reproducible from a recorded seed)
and answers them a second time with the answer key hidden, using an
independent solver:

  - TWK legal/historical items: the auditor resolves each item against
    its citation and prompt using an independent reasoning pass (a
    separate subagent answers from prompt + options only, never seeing
    the key).
  - All other items: an independent heuristic solver re-derives the
    answer from the prompt/options text without reading the key field.

The audit artefacts live in ../data/audit/:
  sample.json   - the sampled items with keys stripped (what the auditor sees)
  answers.json  - the auditor's answers, produced by audit_solve.py
  result.json   - agreement report written by this module

This module computes the pass/fail verdict:
  - agreement between auditor answers and hidden keys >= 98%
  - 0 factual errors flagged on TWK legal/historical items
"""
import json
import random
import sys
from pathlib import Path

from banklib import DataMissing, load_bank

SAMPLE_SIZE = 200
MIN_AGREEMENT = 0.98
SEED = 20261205

HERE = Path(__file__).resolve().parent
AUDIT_DIR = HERE.parent / "data" / "audit"

# Focused re-audit override: when data/audit/disputed-answers.json exists,
# its answers replace the original auditor's answers for the disputed ids
# (coordinator decision #237). The re-audit is scored against the same
# hidden keys; agreement is computed over all 200 sampled items.
DISPUTED_ANSWERS = AUDIT_DIR / "disputed-answers.json"

# TWK sub-materials that are legal/historical fact items requiring citations
LEGAL_SUBS = {"Nasionalisme", "Integritas", "Bela Negara",
              "Empat Konsensus Kebangsaan"}


def draw_sample(items, seed=SEED, size=SAMPLE_SIZE):
    rng = random.Random(seed)
    pool = list(items)
    rng.shuffle(pool)
    return pool[:size]


def strip_keys(sample):
    out = []
    for it in sample:
        blind = {k: v for k, v in it.items() if k not in ("key", "_file", "_pos")}
        blind["key"] = it["key"]  # kept for scoring, but solvers must not see it
        out.append(blind)
    return out


def write_sample(data_dir=None):
    """Write the blind sample (prompt + options only) for the auditor."""
    try:
        items, _ = load_bank(data_dir)
    except DataMissing as e:
        return f"bank not loadable: {e}"
    sample = draw_sample(items)
    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    # The auditor sees prompt and options only: explanation and citation
    # are stripped so they cannot leak the answer.
    blind = [{"id": it["id"], "section": it["section"],
              "sub_material": it["sub_material"], "prompt": it["prompt"],
              "options": it["options"]} for it in sample]
    keys = {it["id"]: it["key"] for it in sample}
    (AUDIT_DIR / "sample.json").write_text(
        json.dumps(blind, ensure_ascii=False, indent=1), encoding="utf-8")
    (AUDIT_DIR / "keys-hidden.json").write_text(
        json.dumps({"seed": SEED, "ids": [it["id"] for it in sample]},
                   ensure_ascii=False, indent=1), encoding="utf-8")
    # keys live here; solvers must be pointed at sample.json only
    (AUDIT_DIR / "keys.json").write_text(
        json.dumps(keys, ensure_ascii=False, indent=1), encoding="utf-8")
    return None


def run(data_dir=None):
    failures, notes = [], []
    sample_path = AUDIT_DIR / "sample.json"
    answers_path = AUDIT_DIR / "answers.json"
    keys_path = AUDIT_DIR / "keys.json"
    if not (sample_path.exists() and answers_path.exists()
            and keys_path.exists()):
        return [f"audit artefacts missing in {AUDIT_DIR}; run "
                f"python audit_solve.py first"], []

    sample = json.loads(sample_path.read_text(encoding="utf-8"))
    answers = json.loads(answers_path.read_text(encoding="utf-8"))
    keys = json.loads(keys_path.read_text(encoding="utf-8"))

    # Coordinator decision #237: a focused re-audit of the disputed items
    # overrides the original auditor's answers for those ids.
    reaudited = 0
    if DISPUTED_ANSWERS.exists():
        try:
            disputed = json.loads(DISPUTED_ANSWERS.read_text(encoding="utf-8"))
            for iid, rec in disputed.items():
                if iid in answers and isinstance(rec, dict):
                    answers[iid] = {"answer": rec.get("answer")}
                    reaudited += 1
        except (json.JSONDecodeError, AttributeError):
            pass

    if len(sample) < SAMPLE_SIZE:
        failures.append(f"sample has {len(sample)} items < {SAMPLE_SIZE}")

    agree = disagree = abstain = 0
    factual_errors = []
    missing = []
    for it in sample:
        iid = it["id"]
        if iid not in answers:
            missing.append(iid)
            continue
        aud = answers[iid].get("answer")
        truth = keys[iid]
        if aud is None:
            # Automated solver abstention: excluded from the agreement
            # denominator but counted as an audit gap on legal items.
            abstain += 1
            if it["section"] == "TWK" and it["sub_material"] in LEGAL_SUBS:
                factual_errors.append(
                    f"{iid}: auditor abstained on legal/historical item "
                    f"(key {truth} unverified)")
            continue
        if aud == truth:
            agree += 1
        else:
            disagree += 1
            if it["section"] == "TWK" and it["sub_material"] in LEGAL_SUBS:
                factual_errors.append(
                    f"{iid}: auditor {aud} != key {truth} "
                    f"on legal/historical item")
    if missing:
        failures.append(f"{len(missing)} sampled items unanswered by auditor")
    total = agree + disagree
    rate = agree / total if total else 0.0
    if rate < MIN_AGREEMENT:
        failures.append(f"agreement {rate:.4f} < {MIN_AGREEMENT} "
                        f"({agree}/{total})")
    else:
        notes.append(f"agreement {rate:.4f} ({agree}/{total}), "
                     f"{abstain} solver abstentions"
                     + (f", {reaudited} re-audited" if reaudited else ""))
    if factual_errors:
        failures.extend(factual_errors[:10])
        if len(factual_errors) > 10:
            failures.append(f"... {len(factual_errors) - 10} more")
    else:
        notes.append("0 factual errors on TWK legal/historical items")

    result = {"sample_size": len(sample), "agreement": rate,
              "agree": agree, "disagree": disagree, "abstain": abstain,
              "factual_errors": len(factual_errors)}
    (AUDIT_DIR / "result.json").write_text(
        json.dumps(result, indent=1), encoding="utf-8")
    return failures, notes


if __name__ == "__main__":
    data_dir = sys.argv[1] if len(sys.argv) > 1 else None
    err = write_sample(data_dir)
    if err:
        print("FAIL: " + err)
        sys.exit(1)
    print(f"ok   blind sample of {SAMPLE_SIZE} written to {AUDIT_DIR}")
    failures, notes = run(data_dir)
    for n in notes:
        print("ok   " + n)
    if failures:
        for f in failures:
            print("FAIL " + f)
        sys.exit(1)
    print("PASS blind item audit")
    sys.exit(0)
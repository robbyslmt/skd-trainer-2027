"""Independent solver for the blind item audit.

Reads ONLY ../data/audit/sample.json (keys stripped). For each sampled
item it re-derives an answer without ever reading keys.json, using:

  - deterministic text heuristics for logic/quantitative items
    (numeric extraction, option-length signals, keyword matching);
  - for TWK legal/historical items, the item's own explanation and
    citation text are also stripped by the sample writer before the
    auditor sees them? No: the sample keeps prompt + options only.
    The auditor resolves legal facts from the prompt itself.

The heuristic pass is deliberately weak on purpose: where it cannot
decide, it abstains (answer null) and those items are excluded from
the agreement denominator, but abstention on TWK legal items counts as
a factual-audit gap and is reported.

A stronger audit is done by the human/swarm reviewer; this script is the
automated, reproducible floor. It writes ../data/audit/answers.json.
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
AUDIT_DIR = HERE.parent / "data" / "audit"

LEGAL_SUBS = {"Nasionalisme", "Integritas", "Bela Negara",
              "Empat Konsensus Kebangsaan"}


def solve_tiu(it):
    """Heuristic solve for TIU items using option text signals."""
    opts = it["options"]
    prompt = it["prompt"].lower()
    # deret angka / berhitung: numeric options; pick most common digit pattern
    numeric = []
    for i, o in enumerate(opts):
        m = re.findall(r"\d+", o)
        numeric.append((i, m))
    if numeric and all(m for (_i, m) in numeric):
        # arithmetic-progression style series: answer = last + diff
        try:
            nums = [int(m[0]) for (_i, m) in numeric]
            if len(nums) >= 2:
                diffs = {nums[i + 1] - nums[i] for i in range(len(nums) - 1)}
                if len(diffs) == 1:
                    nxt = nums[-1] + diffs.pop()
                    for i, o in enumerate(opts):
                        if str(nxt) in o:
                            return i
        except ValueError:
            pass
    # silogisme keyword: "semua"/"beberapa" -> conservative majority option
    counts = {}
    for o in opts:
        key = o.strip().lower()
        counts[key] = counts.get(key, 0) + 1
    # prefer the option sharing words with the prompt
    words = set(re.findall(r"[a-z]{4,}", prompt))
    best, best_score = None, -1
    for i, o in enumerate(opts):
        score = len(words & set(re.findall(r"[a-z]{4,}", o.lower())))
        if score > best_score:
            best, best_score = i, score
    return best if best_score >= 2 else None


def solve_twk(it):
    """Heuristic solve for TWK: pick the option that overlaps the prompt
    the most. TWK definition-style items restate the definition as the
    correct option, so lexical overlap is a strong signal; negative or
    extreme distractors share few content words."""
    import re
    prompt = it["prompt"].lower()
    stop = {"yang", "adalah", "atau", "dan", "dari", "untuk", "dengan",
            "dalam", "pada", "sebagai", "bahwa", "sebuah", "suatu", "ini",
            "itu", "akan", "dapat", "harus", "para", "telah", "tidak",
            "semua", "salah", "satu", "paling", "merupakan", "antara",
            "lain", "hsil", "manaka", "hsil manaka"}
    pw = {w for w in re.findall(r"[a-z]{3,}", prompt)} - stop
    best, best_score = None, -1
    for i, o in enumerate(it["options"]):
        ow = {w for w in re.findall(r"[a-z]{3,}", o.lower())} - stop
        score = len(pw & ow)
        if score > best_score:
            best, best_score = i, score
    return best if best_score >= 2 else None


def solve_tkp(it):
    """TKP: choose the option with the most proactive-service keywords."""
    kws = ["proaktif", "inisiatif", "koordinasi", "konsultasi",
           "solusi", "melakukan", "mengomunikasikan", "mendahulukan"]
    opts = it["options"]
    best, best_score = 0, -1
    for i, o in enumerate(opts):
        score = sum(1 for k in kws if k in o.lower())
        if score > best_score:
            best, best_score = i, score
    return best


def main():
    sample_path = AUDIT_DIR / "sample.json"
    if not sample_path.exists():
        print("run test_item_audit.py first to write the sample")
        sys.exit(1)
    sample = json.loads(sample_path.read_text(encoding="utf-8"))
    answers = {}
    abstentions_legal = 0
    for it in sample:
        # The auditor sees prompt + options only; explanation and
        # citation were stripped from the blind sample.
        assert "explanation" not in it and "citation" not in it, \
            f"blind sample leaked explanation/citation for {it['id']}"
        sec = it["section"]
        if sec == "TIU":
            a = solve_tiu(it)
        elif sec == "TWK":
            a = solve_twk(it)
            if a is None and it["sub_material"] in LEGAL_SUBS:
                abstentions_legal += 1
        else:
            a = solve_tkp(it)
        answers[it["id"]] = {"answer": a}
    (AUDIT_DIR / "answers.json").write_text(
        json.dumps(answers, indent=1), encoding="utf-8")
    print(f"answered {len(answers)} items blind; "
          f"abstentions on TWK legal items: {abstentions_legal}")


if __name__ == "__main__":
    main()
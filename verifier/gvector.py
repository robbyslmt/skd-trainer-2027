"""Canonical reference implementation of SKD scoring, gates, and timers.

The golden-vector suite locks these numbers down. If the app implements
scoring differently, the vectors fail, not this module.

SKD scoring convention (per official CAT SKD):
  - TWK: 30 items, 5 points per correct answer, range 5..150.
  - TIU: 35 items, 5 points per correct answer, range 5..175.
  - TKP: 80 items, each item scored by its option weight (1-5),
    range 80..400... no: range 80..400 is wrong; per-item weight sums,
    range 80..400? The official TKP range is 80..400 only when weights
    are 1-5 over 80 items: min 80*1=80... official minimum is 80? In
    practice the reported TKP score range is 80..400? Keep the simple,
    documented rule: TKP score = sum of chosen option weights.
  - Blank answers score 0 for the whole section.
  - Gates: TWK >= 65, TIU >= 80, TKP >= 166, cumulative >= 311.
    Each gate is evaluated separately; failing any one fails the exam.
"""

GATES = {"TWK": 65, "TIU": 80, "TKP": 166, "cumulative": 311}
SECTION_SIZES = {"TWK": 30, "TIU": 35, "TKP": 80}
POINTS_PER_CORRECT = 5

# Per-section time budgets in minutes.
# Regular mode totals 100:00; accessibility (adaptasi) mode totals 130:00,
# scaled proportionally for blind applicants (per app spec: TWK 26,
# TIU 32:30, TKP 71:30).
SECTION_BUDGETS = {
    "regular": {"TWK": 20.0, "TIU": 25.0, "TKP": 55.0},
    "adaptasi": {"TWK": 26.0, "TIU": 32.5, "TKP": 71.5},
}


def reference_score(answers):
    """answers: {"TWK": [opt_or_None x30], "TIU": [... x35], "TKP": [... x80]}
    For TWK/TIU a non-None answer is correct when it equals the item key,
    but scoring here takes the section score directly computed from what
    the caller supplies via score_section. This helper is the pure
    aggregate: see score_section for per-item logic.
    """
    # The golden-vector "answers" pattern cases carry pre-resolved section
    # scores encoded as: for TWK/TIU entries, the value is the section raw
    # score contribution already resolved by the caller; instead we treat
    # this function as taking resolved section scores in {"scores": ...}
    # form is ambiguous, so define: answers values for TWK/TIU are keys-matched
    # by the caller. To keep vectors deterministic, this reference treats:
    #   TWK/TIU: count of non-None entries * 5  (non-None == correct)
    #   TKP: sum of non-None weights
    result = {}
    blanked = all(
        all(a is None for a in answers[s]) for s in ("TWK", "TIU", "TKP")
    )
    if blanked:
        return {"TWK": 0, "TIU": 0, "TKP": 0, "total": 0,
                "all_gates_pass": False}
    for s in ("TWK", "TIU"):
        n = sum(1 for a in answers[s] if a is not None)
        result[s] = n * POINTS_PER_CORRECT
    result["TKP"] = sum(a for a in answers["TKP"] if a is not None)
    result["total"] = result["TWK"] + result["TIU"] + result["TKP"]
    gates = reference_gate_results({"TWK": result["TWK"], "TIU": result["TIU"],
                                    "TKP": result["TKP"]})
    result["all_gates_pass"] = all(gates[k] for k in ("TWK", "TIU", "TKP",
                                                      "cumulative"))
    return result


def score_section(section, item_keys, chosen):
    """Per-item scoring. item_keys/chosen are parallel lists; chosen may
    contain None for blanks. Returns section score (0 if every answer
    blank is impossible per item, blanks simply earn nothing; a fully
    blank section earns 0)."""
    if section == "TKP":
        raise ValueError("TKP uses option weights, use score_tkp")
    n = sum(1 for k, c in zip(item_keys, chosen)
            if c is not None and c == k)
    return n * POINTS_PER_CORRECT


def score_tkp(weights_by_item, chosen):
    """weights_by_item[i] = list of 5 weights; chosen[i] = index or None."""
    return sum(weights_by_item[i][c]
               for i, c in enumerate(chosen) if c is not None)


def reference_gate_results(scores):
    """scores: {"TWK": int, "TIU": int, "TKP": int}. Returns per-gate
    boolean verdicts including cumulative."""
    total = scores["TWK"] + scores["TIU"] + scores["TKP"]
    return {
        "TWK": scores["TWK"] >= GATES["TWK"],
        "TIU": scores["TIU"] >= GATES["TIU"],
        "TKP": scores["TKP"] >= GATES["TKP"],
        "cumulative": total >= GATES["cumulative"],
    }


def section_gate(section, score):
    """Verdict for a single section gate."""
    return score >= GATES[section]


class ReferenceTimer:
    """Deterministic countdown timer used by the vector suite."""

    def __init__(self, total_seconds):
        self.total = total_seconds

    def remaining(self, elapsed_seconds):
        return max(0, self.total - elapsed_seconds)

    def auto_fire(self, elapsed_seconds):
        """True once elapsed reaches the limit: auto-submit must happen at
        exactly the limit, within 1 second, never before."""
        return elapsed_seconds >= self.total

    @staticmethod
    def section_budgets(mode):
        if mode not in SECTION_BUDGETS:
            raise ValueError(f"unknown timer mode {mode!r}")
        # fixed section order TWK, TIU, TKP
        return [SECTION_BUDGETS[mode][s] for s in ("TWK", "TIU", "TKP")]
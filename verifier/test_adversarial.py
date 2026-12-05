"""Adversarial bot and key-position uniformity tests.

Bots (deterministic, seeded):
  - bot-c: always picks option C (index 2 when 5 options, 2 of 4 too;
    uses the canonical letter C position).
  - bot-longest: always picks the longest option text.

Requirement: neither bot may beat chance on TWK and TIU by more than
10 percentage points on any of the 20 mocks. Chance = 1/n_options for
uniform random guessing; we compare each bot's per-mock accuracy to the
expected accuracy under uniform key distribution over the item's option
count, averaged appropriately. Concretely: per mock, bot accuracy minus
chance accuracy (mean of 1/len(options) over that mock's TWK/TIU items)
must be <= +0.10.

Key-position uniformity: across the whole bank, the distribution of
correct-key positions must be uniform within 3 percentage points per
position, chi-square tested at alpha = 0.01.

These tests read the real bank (../data/). They fail loudly until the
writers deliver.
"""
import math
import sys

from banklib import DataMissing, load_bank, load_mocks

MAX_EDGE = 0.10          # max accuracy edge over chance, per mock
UNIFORM_TOLERANCE = 0.03  # max deviation per key position (3 pp)
CHI_ALPHA = 0.01

# chi-square critical values (upper tail alpha)
CHI2_CRIT = {  # degrees of freedom -> critical value
    1: 6.635, 2: 9.210, 3: 11.345, 4: 13.277,
}


def bot_c_pick(options):
    """Always pick option C. With 4 options C is index 2; with 5 options
    the letter C is the third option, index 2."""
    idx = 2
    return min(idx, len(options) - 1)


def bot_longest_pick(options):
    """Always pick the longest option text; ties broken by first."""
    best, best_len = 0, -1
    for i, o in enumerate(options):
        if len(o) > best_len:
            best, best_len = i, len(o)
    return best


def chance_accuracy(items):
    return sum(1.0 / len(it["options"]) for it in items) / len(items) if items else 0.0


def run(data_dir=None):
    failures, notes = [], []

    try:
        items, _ = load_bank(data_dir)
        mocks = load_mocks(data_dir)
    except DataMissing as e:
        return [f"bank/mocks not loadable: {e}"], []

    by_id = {it["id"]: it for it in items}
    obj_items = [it for it in items if it["section"] in ("TWK", "TIU")]

    # --- adversarial bots over the 20 mocks --------------------------------
    if len(mocks) != 20:
        failures.append(f"expected 20 mocks, found {len(mocks)}")
    for m in mocks:
        mid = m.get("mock_id", "?")
        mock_obj = [by_id[i] for i in m.get("item_ids", [])
                    if i in by_id and by_id[i]["section"] in ("TWK", "TIU")]
        if not mock_obj:
            failures.append(f"{mid}: no TWK/TIU items")
            continue
        chance = chance_accuracy(mock_obj)
        for bot_name, picker in (("bot-c", bot_c_pick),
                                 ("bot-longest", bot_longest_pick)):
            hits = sum(1 for it in mock_obj
                       if picker(it["options"]) == it["key"])
            acc = hits / len(mock_obj)
            edge = acc - chance
            if edge > MAX_EDGE:
                failures.append(
                    f"{mid} {bot_name}: accuracy {acc:.3f} beats chance "
                    f"{chance:.3f} by {edge:.3f} > {MAX_EDGE}")
    notes.append("adversarial bots checked on every mock")

    # --- key position uniformity --------------------------------------------
    # Positions 0..4. For 4-option items position 4 cannot occur, so we
    # test uniformity over observed positions per option-count group.
    for n_opts in (4, 5):
        group = [it for it in obj_items if len(it["options"]) == n_opts]
        if not group:
            continue
        k = n_opts
        observed = [0] * k
        for it in group:
            observed[it["key"]] += 1
        n = len(group)
        exp = n / k
        chi2 = sum((o - exp) ** 2 / exp for o in observed)
        df = k - 1
        crit = CHI2_CRIT.get(df)
        if crit is None:
            crit = df + 2 * math.sqrt(2 * df)  # rough fallback
        pct_dev = [abs(o / n - 1 / k) for o in observed]
        worst = max(pct_dev)
        if worst > UNIFORM_TOLERANCE:
            failures.append(
                f"key positions ({n_opts}-option items): worst deviation "
                f"{worst:.3f} > {UNIFORM_TOLERANCE}; distribution {observed}")
        if chi2 > crit:
            failures.append(
                f"key positions ({n_opts}-option items): chi-square "
                f"{chi2:.2f} > critical {crit} (df={df}, alpha={CHI_ALPHA})")
        else:
            notes.append(f"key positions ({n_opts}-opt): chi2 {chi2:.2f} "
                         f"<= {crit}, worst deviation {worst:.3f}")

    # TKP keys are weight-5 positions, exempt from answer-key uniformity.
    return failures, notes


if __name__ == "__main__":
    data_dir = sys.argv[1] if len(sys.argv) > 1 else None
    failures, notes = run(data_dir)
    for n in notes:
        print("ok   " + n)
    if failures:
        for f in failures:
            print("FAIL " + f)
        sys.exit(1)
    print("PASS adversarial bots + key uniformity")
    sys.exit(0)
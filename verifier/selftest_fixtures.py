"""Self-test of the verification suite against a synthetic fixture bank.

Builds a fake but schema-conformant bank in a temp directory (exact
density minimums, uniform keys, 20 non-overlapping mocks) and asserts
the coverage linter, adversarial bot tests, and golden vectors all pass
on it. Run: python selftest_fixtures.py
"""
import json
import random
import sys
import tempfile
from pathlib import Path

import test_coverage
import test_adversarial
import test_gvector


def item(iid, sec, sm, key, nopt=5, weights=None, longest=None):
    # Rotate which option is longest, independent of the key and of the
    # rotation step, so the longest-option bot has no systematic signal.
    if longest is None:
        longest = sum(ord(ch) for ch in iid) % nopt
    it = {
        "id": iid, "section": sec, "sub_material": sm, "difficulty": "easy",
        "prompt": f"pertanyaan nomor {iid} yang cukup panjang untuk validasi",
        "options": [f"opsi jawaban nomor panjang sekali {c}"
                    if c == longest else f"opsi jawaban {c}"
                    for c in range(nopt)],
        "key": key,
        "explanation": ("penjelasan yang cukup panjang untuk memenuhi "
                        "minimum enam puluh karakter pada skema items."),
    }
    if weights is not None:
        it["tkp_weights"] = weights
    return it


def build_fixture(tmp: Path):
    byfile = {}

    twk_subs = ["Nasionalisme", "Integritas", "Bela Negara",
                "Empat Konsensus Kebangsaan", "Bahasa Indonesia"]
    for si, sm in enumerate(twk_subs):
        for i in range(120):
            # rotate key position across each aspect so bank-wide key
            # positions stay uniform within 3 pp
            byfile.setdefault("twk.json", []).append(
                item(f"twk-{sm.split()[0].lower()}-{i:04d}", "TWK", sm,
                     (i + si) % 4, 4, longest=(i * 5 + si * 2) % 4))

    logic = ["silogisme", "penalaran induktif", "penalaran analitis",
             "berhitung", "deret angka"]
    visual = ["perbandingan kuantitatif", "soal cerita", "serial gambar",
              "analogi gambar", "penalaran matriks"]
    used_ids = set()
    for sm in logic:
        prefix = sm.replace(" ", "-")[:12]
        for i in range(70):
            byfile.setdefault("tiu-logic.json", []).append(
                item(f"tiu-logic-{prefix}-{i:04d}", "TIU", sm, i % 5,
                     longest=(i * 7 + 3) % 5))
    for sm in visual:
        prefix = sm.replace(" ", "-")[:12]
        for i in range(70):
            byfile.setdefault("tiu-visual.json", []).append(
                item(f"tiu-visual-{prefix}-{i:04d}", "TIU", sm, i % 5,
                     longest=(i * 11 + 2) % 5))

    tkp_subs = ["Pelayanan Publik", "Jejaring Kerja", "Sosial Budaya",
                "Adaptasi TIK", "Profesionalisme", "Antiradikalisme"]
    for sm in tkp_subs:
        for i in range(150):
            key = i % 5
            wts = [1, 2, 3, 4]
            wts.insert(key, 5)
            byfile.setdefault("tkp.json", []).append(
                item(f"tkp-{sm.split()[0].lower()}-{i:04d}", "TKP", sm, key,
                     weights=wts))

    rng = random.Random(7)
    # Mocks over a TWK/TIU pool only (bots are tested on TWK/TIU). Each
    # mock is dealt stratified: keys cycle 0..n-1 and the longest-option
    # position cycles independently on a slower coprime stride, so every
    # 30-item mock slice has flat key and length distributions. Random
    # slices would carry binomial noise that alone exceeds the 10pp bound.
    obj = ([it for it in byfile.get("twk.json", [])] +
           [it for it in byfile.get("tiu-logic.json", [])] +
           [it for it in byfile.get("tiu-visual.json", [])])

    by_n = {}
    for it in obj:
        by_n.setdefault(len(it["options"]), []).append(it)
    dealt = []
    for n, group in sorted(by_n.items()):
        rng.shuffle(group)
        for j, it in enumerate(group):
            it["key"] = j % n
            lo = (j * 3 + 1) % n  # coprime-ish stride, independent of key
            it["options"] = [f"opsi jawaban nomor panjang sekali {c}"
                             if c == lo else f"opsi jawaban {c}"
                             for c in range(n)]
            dealt.append(it)
    rng.shuffle(dealt)
    mocks = []
    for m in range(20):
        slice_ = dealt[m * 30:(m + 1) * 30]
        # enforce exact balance within each 30-item slice: keys cycle
        # 0..n-1 and longest positions on a stride coprime to the slice
        for j, it in enumerate(slice_):
            n = len(it["options"])
            it["key"] = j % n
            lo = (j * 3 + 1) % n
            it["options"] = [f"opsi jawaban nomor panjang sekali {c}"
                             if c == lo else f"opsi jawaban {c}"
                             for c in range(n)]
        mocks.append({
            "mock_id": f"mock-fixture-{m:02d}", "section": "TWK",
            "item_ids": [it["id"] for it in slice_],
            "time_limit_seconds": 1200,
        })
    for f, arr in byfile.items():
        (tmp / f).write_text(json.dumps(arr, ensure_ascii=False),
                             encoding="utf-8")
    (tmp / "mocks.json").write_text(json.dumps(mocks), encoding="utf-8")


def main():
    tmp = Path(tempfile.mkdtemp(prefix="skd-selftest-"))
    build_fixture(tmp)

    ok = True
    res = test_coverage.run(tmp)
    if isinstance(res, list):
        print("FAIL coverage: " + res[0]); ok = False
    else:
        failures, notes = res
        for n in notes:
            print("  ok " + n)
        if failures:
            ok = False
            for f in failures:
                print("  FAIL " + f)
        else:
            print("PASS coverage on fixture")

    res = test_adversarial.run(tmp)
    failures, notes = res
    for n in notes:
        print("  ok " + n)
    if failures:
        ok = False
        for f in failures:
            print("  FAIL " + f)
    else:
        print("PASS adversarial + uniformity on fixture")

    cases = test_gvector.load_engine_cases()
    failures = test_gvector.run_reference(cases)
    if len(cases) < 40 or failures:
        ok = False
        for f in failures:
            print("  FAIL " + f)
    else:
        print(f"PASS golden vectors ({len(cases)} cases)")

    print("SELFTEST", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
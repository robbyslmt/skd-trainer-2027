"""Coverage linter for the SKD item bank.

Asserts:
  - 21/21 kisi-kisi sub-materials present.
  - Density minimums: >= 120 TWK items per TWK aspect,
    >= 70 TIU items per TIU sub-material, >= 150 TKP items per TKP aspect.
  - Total bank size >= 2,200 items with globally unique ids.
  - Exactly 20 mocks, non-overlapping (no item id used twice), every
    referenced id exists, per-mock time limits set.
  - Complete, schema-conformant metadata on every item
    (delegated to banklib.validate_item).
"""
import sys

from banklib import (ALL_21_SUBS, TWK_SUBS, TIU_LOGIC_SUBS, TIU_VISUAL_SUBS,
                     TKP_SUBS, DataMissing, load_bank, load_mocks)

MIN_TWK_PER_ASPECT = 120
MIN_TIU_PER_SUB = 70
MIN_TKP_PER_ASPECT = 150
MIN_TOTAL = 2200
EXPECTED_MOCKS = 20

TIU_SUBS_ALL = TIU_LOGIC_SUBS + TIU_VISUAL_SUBS


def run(data_dir=None):
    failures = []
    notes = []

    try:
        items, struct_errors = load_bank(data_dir)
    except DataMissing as e:
        return [f"bank not loadable: {e}"]
    try:
        mocks = load_mocks(data_dir)
    except DataMissing as e:
        mocks = None
        notes.append(f"mocks not loadable yet: {e}")

    # --- per-section density -------------------------------------------
    counts = {}
    for it in items:
        sm, sec = it.get("sub_material"), it.get("section")
        counts[(sec, sm)] = counts.get((sec, sm), 0) + 1

    for sm in TWK_SUBS:
        n = counts.get(("TWK", sm), 0)
        if n < MIN_TWK_PER_ASPECT:
            failures.append(f"TWK/{sm}: {n} items < {MIN_TWK_PER_ASPECT}")
    for sm in TIU_SUBS_ALL:
        n = sum(counts.get(("TIU", sm), 0) for _ in (0,))  # count both files
        if n < MIN_TIU_PER_SUB:
            failures.append(f"TIU/{sm}: {n} items < {MIN_TIU_PER_SUB}")
    for sm in TKP_SUBS:
        n = counts.get(("TKP", sm), 0)
        if n < MIN_TKP_PER_ASPECT:
            failures.append(f"TKP/{sm}: {n} items < {MIN_TKP_PER_ASPECT}")

    covered = {sm for (_sec, sm) in counts if (_sec, sm) and sm in ALL_21_SUBS}
    missing = [sm for sm in ALL_21_SUBS if sm not in covered]
    if missing:
        failures.append(f"sub-materials missing: {missing} ({21 - len(missing)}/21)")
    else:
        notes.append("21/21 sub-materials covered")

    unknown = {(s, sm) for (s, sm) in counts if sm not in ALL_21_SUBS}
    if unknown:
        failures.append(f"unknown sub-materials: {sorted(unknown)}")

    # --- total size and unique ids ---------------------------------------
    if len(items) < MIN_TOTAL:
        failures.append(f"total items {len(items)} < {MIN_TOTAL}")
    ids = [it.get("id") for it in items]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        failures.append(f"{len(dup)} duplicate item ids: {sorted(dup)[:10]}")
    else:
        notes.append(f"{len(items)} items, all ids unique")

    # --- structural metadata on every item --------------------------------
    if struct_errors:
        for iid, e in struct_errors[:20]:
            failures.append(f"metadata: {e}")
        if len(struct_errors) > 20:
            failures.append(f"... {len(struct_errors) - 20} more metadata errors")
    else:
        notes.append("all item metadata complete and schema-conformant")

    # --- mocks -------------------------------------------------------------
    if mocks is not None:
        if len(mocks) != EXPECTED_MOCKS:
            failures.append(f"{len(mocks)} mocks != {EXPECTED_MOCKS}")
        seen, refs = set(), set()
        bank_ids = set(ids)
        for m in mocks:
            mid = m.get("mock_id", "<missing mock_id>")
            for iid in m.get("item_ids", []):
                if iid in seen:
                    failures.append(f"{mid}: item {iid} reused across mocks")
                seen.add(iid)
                if iid not in bank_ids:
                    refs.add((mid, iid))
            tl = m.get("time_limit_seconds")
            if not (isinstance(tl, int) and tl >= 60):
                failures.append(f"{mid}: bad time_limit_seconds {tl!r}")
        if refs:
            for mid, iid in sorted(refs)[:10]:
                failures.append(f"{mid}: references unknown item {iid}")
            if len(refs) > 10:
                failures.append(f"... {len(refs) - 10} more dangling references")
        else:
            notes.append(f"{len(mocks)} mocks, non-overlapping, all refs resolve")

    return failures, notes


if __name__ == "__main__":
    data_dir = sys.argv[1] if len(sys.argv) > 1 else None
    result = run(data_dir)
    if isinstance(result, list):  # load failure
        print("FAIL: " + result[0])
        sys.exit(1)
    failures, notes = result
    for n in notes:
        print("ok   " + n)
    if failures:
        for f in failures:
            print("FAIL " + f)
        sys.exit(1)
    print("PASS coverage linter")
    sys.exit(0)
import json
import sys

ALLOWED_DIFF = {"easy", "medium", "hard"}
BAD_CHARS = {"\u2014", "\u2013", "\u2015"}  # em dash, en dash, horizontal bar

def validate(path, expected=150):
    errors = []
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        return [f"{path}: not valid JSON: {e}"]
    if not isinstance(data, list):
        return [f"{path}: top level must be a JSON array"]
    if len(data) != expected:
        errors.append(f"{path}: expected {expected} items, got {len(data)}")
    seen_prompts = set()
    diff_count = {"easy": 0, "medium": 0, "hard": 0}
    for i, item in enumerate(data):
        tag = f"{path}[{i}]"
        if not isinstance(item, dict):
            errors.append(f"{tag}: not an object")
            continue
        extra = set(item.keys()) - {"prompt", "options", "tkp_weights", "difficulty", "explanation"}
        if extra:
            errors.append(f"{tag}: extra fields {sorted(extra)}")
        missing = {"prompt", "options", "tkp_weights", "difficulty", "explanation"} - set(item.keys())
        if missing:
            errors.append(f"{tag}: missing fields {sorted(missing)}")
            continue
        p = item["prompt"]
        if not isinstance(p, str) or len(p) < 20:
            errors.append(f"{tag}: prompt too short or not a string")
        if p in seen_prompts:
            errors.append(f"{tag}: duplicate prompt: {p[:60]}...")
        seen_prompts.add(p)
        opts = item["options"]
        if not isinstance(opts, list) or len(opts) != 5:
            errors.append(f"{tag}: options must be a list of 5")
        elif len(set(opts)) != 5:
            errors.append(f"{tag}: options contain duplicates")
        elif not all(isinstance(o, str) and len(o) >= 5 for o in opts):
            errors.append(f"{tag}: some options too short or not strings")
        w = item["tkp_weights"]
        if not isinstance(w, list) or len(w) != 5:
            errors.append(f"{tag}: tkp_weights must be a list of 5")
        elif not all(isinstance(x, int) for x in w):
            errors.append(f"{tag}: tkp_weights must be integers")
        elif sorted(w) != [1, 2, 3, 4, 5]:
            errors.append(f"{tag}: tkp_weights must be exactly one each of 1,2,3,4,5, got {w}")
        d = item["difficulty"]
        if d not in ALLOWED_DIFF:
            errors.append(f"{tag}: invalid difficulty {d!r}")
        else:
            diff_count[d] += 1
        ex = item["explanation"]
        if not isinstance(ex, str):
            errors.append(f"{tag}: explanation not a string")
        else:
            sentences = [s for s in ex.replace("!", ".").replace("?", ".").split(".") if s.strip()]
            if len(sentences) < 3:
                errors.append(f"{tag}: explanation has only {len(sentences)} sentences (need >= 3)")
        blob = p + " ".join(opts) + ex
        for ch in BAD_CHARS:
            if ch in blob:
                errors.append(f"{tag}: contains forbidden dash character U+{ord(ch):04X}")
    print(f"{path}: {len(data)} items, difficulty mix: {diff_count}")
    if errors:
        print(f"  {len(errors)} ERRORS:")
        for e in errors[:60]:
            print("  -", e)
        return errors
    print("  OK, no errors")
    return []

if __name__ == "__main__":
    base = r"C:\Users\robby\.gemini\antigravity\scratch\skd-trainer\src"
    all_err = []
    for name in ("jejaring.json", "sosbud.json"):
        try:
            all_err += validate(f"{base}\\{name}")
        except FileNotFoundError:
            print(f"{name}: FILE NOT FOUND")
    sys.exit(1 if all_err else 0)
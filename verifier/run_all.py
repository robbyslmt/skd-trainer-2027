"""One-command test runner for the SKD trainer verification suite.

Usage:
    python run_all.py            # run everything against ../data
    python run_all.py --quick    # skip headless browser tests

Exit code 0 when nothing fails (skips allowed and reported),
1 when any test fails.
"""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

PYTHON_TESTS = [
    ("fixture self-test", "selftest_fixtures.py"),
    ("coverage linter", "test_coverage.py"),
    ("golden vectors", "test_gvector.py"),
    ("adversarial bots + key uniformity", "test_adversarial.py"),
    ("blind item audit", "test_item_audit.py"),
]
BROWSER_TEST = ("auto-submit timing", "test_autosubmit.py")


def main():
    quick = "--quick" in sys.argv
    data_dir = None
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if args:
        data_dir = args[0]

    results = []
    for label, script in PYTHON_TESTS:
        cmd = [sys.executable, str(HERE / script)]
        if data_dir:
            cmd.append(data_dir)
        proc = subprocess.run(cmd, capture_output=True, text=True,
                              cwd=str(HERE), timeout=600)
        results.append((label, proc.returncode, proc.stdout.strip()))

    if not quick:
        proc = subprocess.run([sys.executable, str(HERE / BROWSER_TEST[1])],
                              capture_output=True, text=True,
                              cwd=str(HERE), timeout=300)
        results.append((BROWSER_TEST[0], proc.returncode, proc.stdout.strip()))
    n_pass = n_fail = n_skip = 0
    print("=" * 60)
    print("SKD verification suite results")
    print("=" * 60)
    for label, rc, out in results:
        if rc == 0 and "SKIP" in out.upper():
            status = "SKIP"
            n_skip += 1
        elif rc == 0:
            status = "PASS"
            n_pass += 1
        else:
            status = "FAIL"
            n_fail += 1
        print(f"[{status}] {label}")
        for line in out.splitlines():
            print("    " + line)
    print("-" * 60)
    print(f"{n_pass} passed, {n_fail} failed, {n_skip} skipped")
    sys.exit(1 if n_fail else 0)


if __name__ == "__main__":
    main()
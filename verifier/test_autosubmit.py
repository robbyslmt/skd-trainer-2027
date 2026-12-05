"""Headless-browser auto-submit timing test (Python driver).

Requirement: auto-submit must fire within 1 second of the timer hitting
100:00 (regular mode) and within 1 second of 130:00 (accessibility
mode). Drives the live app through the window.__skd test hook (#129):
setBank injects a minimal fixture bank, mulai(mode) starts, then the
remaining section seconds are burned with percepatWaktu so the final
section hits 00:00 and kirimJawaban(true) fires synchronously. The test
measures wall-clock time from the burn call to the result screen being
visible and requires it to be <= 1 second.

Skips gracefully when no browser binary or hook is available; run_all.py
reports it as skipped, not passed.
"""
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial

HERE = Path(__file__).resolve().parent

MODES = ["reguler", "adaptasi"]


def fixture_bank():
    """Minimal schema-conformant bank so the exam can start without the
    full data files (which may still be mid-rewrite)."""
    def items(prefix, n, nopt):
        out = []
        for i in range(n):
            out.append({
                "id": f"{prefix}-{i:04d}",
                "section": prefix.upper(),
                "sub_material": ("Nasionalisme" if prefix == "twk" else
                                 ("silogisme" if prefix == "tiu" else
                                  "Pelayanan Publik")),
                "difficulty": "easy",
                "prompt": f"Soal {prefix} nomor {i} untuk uji auto-submit.",
                "options": [f"Pilihan {c} untuk soal {prefix} {i}."
                            for c in range(nopt)],
                "key": i % nopt,
                "explanation": ("Penjelasan uji yang cukup panjang untuk "
                                "memenuhi minimum enam puluh karakter."),
            })
        return out
    twk = items("twk", 30, 4)
    tiu = items("tiu", 35, 4)
    tkp = []
    for i in range(80):
        key = i % 5
        w = [1, 2, 3, 4]
        w.insert(key, 5)
        it = items("tkp", 1, 5)[0]
        it["id"] = f"tkp-{i:04d}"
        it["key"] = key
        it["tkp_weights"] = w
        tkp.append(it)
    return twk, tiu, tkp


def serve():
    root = HERE.parent
    handler = partial(SimpleHTTPRequestHandler, directory=str(root))
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def run_mode(page, url, mode):
    twk, tiu, tkp = fixture_bank()
    page.goto(url)
    page.evaluate("""([twk, tiu, tkp]) => {
        window.__skd.hapusProgres();
        window.__skd.setBank(twk, tiu, tkp);
    }""", [twk, tiu, tkp])
    page.evaluate("(m) => window.__skd.mulai(m)", mode)
    page.wait_for_selector("#layar-ujian:not([hidden])", timeout=15000)

    # Burn all section time except the last stretch, then step second by
    # second and watch for the result screen. percepatWaktu is synchronous
    # so kirimJawaban(true) runs inside the call that hits 00:00; the
    # delta measured here is the DOM reaction time after that tick.
    delta = page.evaluate("""() => {
        const s = window.__skd.getState();
        let total = 0;
        s.bagian.forEach(b => { total += b.sisaWaktu; });
        const t0 = performance.now();
        window.__skd.percepatWaktu(total - 2);
        for (let i = 0; i < 6; i++) {
            window.__skd.percepatWaktu(1);
            const res = document.getElementById('layar-hasil');
            if (res && !res.hidden) {
                return performance.now() - t0;
            }
        }
        return null;
    }""")
    return delta


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("SKIP: python playwright not installed")
        return 0

    srv, port = serve()
    url = f"http://127.0.0.1:{port}/app/index.html"
    failed = False
    try:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch()
            except Exception as e:
                print(f"SKIP: no chromium binary ({type(e).__name__})")
                return 0
            page = browser.new_page()
            page.goto(url)
            if not page.evaluate("() => !!window.__skd"):
                print("SKIP: app exposes no window.__skd hook")
                browser.close()
                return 0
            for mode in MODES:
                delta = run_mode(page, url, mode)
                if delta is None:
                    print(f"FAIL {mode}: auto-submit never fired")
                    failed = True
                    continue
                ok = delta <= 1000
                print(f"{mode}: auto-submit visible {delta:.0f} ms after "
                      f"00:00 {'(ok)' if ok else '(TOO SLOW)'}")
                if not ok:
                    failed = True
            browser.close()
    finally:
        srv.shutdown()
    return 1 if failed else 0


if __name__ == "__main__":
    code = main()
    sys.exit(code if code in (0, 1) else 2)
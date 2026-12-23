"""Runs tests/browser.html in a headless browser and prints the result.

Starts a local server on 127.0.0.1, loads the page, reads the JSON summary the
page writes into <pre id="result">, and exits 1 if any test failed.

Usage: python tools/run_browser_tests.py
"""

from __future__ import annotations

import html
import json
import re

from _local import run_headless, serving

RESULT = re.compile(r'<pre id="result"[^>]*>(.*?)</pre>', re.DOTALL)


def main() -> None:
    with serving() as base:
        dom = run_headless(f"{base}/tests/browser.html", "--virtual-time-budget=30000", "--dump-dom")

    match = RESULT.search(dom)
    if not match or not match.group(1).strip():
        raise SystemExit("The test page produced no result. Open tests/browser.html in a browser to see why.")
    summary = json.loads(html.unescape(match.group(1)))

    print(
        f"browser runner: {summary['passed']} passed, {summary['failed']} failed, "
        f"{summary['skipped']} skipped"
    )
    for failure in summary["failures"]:
        print(f"  FAIL {failure['test']}: {failure['message']}")
    if summary["failed"] or summary["passed"] == 0:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

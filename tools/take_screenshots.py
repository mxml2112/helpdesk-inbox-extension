"""Takes the README screenshots of the demo with a headless browser.

  docs/img/before.png  the mock inbox with the layer off
  docs/img/after.png   the same page with the layer on

Usage: python tools/take_screenshots.py
"""

from __future__ import annotations

from _local import ROOT, run_headless, serving

SHOTS = (
    ("before.png", "/docs/index.html?demo=off"),
    ("after.png", "/docs/index.html"),
)


def main() -> None:
    target = ROOT / "docs" / "img"
    target.mkdir(parents=True, exist_ok=True)
    with serving() as base:
        for name, path in SHOTS:
            image = target / name
            image.unlink(missing_ok=True)
            run_headless(
                base + path,
                "--window-size=1440,1000",
                "--virtual-time-budget=5000",
                f"--screenshot={image}",
            )
            if not image.is_file():
                raise SystemExit(f"The browser did not write {image}")
            print(f"wrote docs/img/{name} ({image.stat().st_size} bytes)")


if __name__ == "__main__":
    main()

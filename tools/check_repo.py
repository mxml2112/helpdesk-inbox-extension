"""Repository checks that need no browser. Run in CI and before a commit.

1. extension/manifest.json is valid JSON, is Manifest V3, asks only for the
   documented permissions and site patterns, and every file it names exists.
2. The generated files in docs/ are identical to their sources.

Usage: python tools/check_repo.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_demo  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
EXTENSION = ROOT / "extension"

ALLOWED_PERMISSIONS = {"storage", "sidePanel"}
ALLOWED_SITES = {
    "http://127.0.0.1/*",
    "http://localhost/*",
    "https://mxml2112.github.io/helpdesk-inbox-extension/*",
}
# web_accessible_resources only accepts whole-origin patterns.
ALLOWED_RESOURCE_ORIGINS = {
    "http://127.0.0.1/*",
    "http://localhost/*",
    "https://mxml2112.github.io/*",
}


def check_manifest() -> list[str]:
    path = EXTENSION / "manifest.json"
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        return [f"manifest.json is not valid JSON: {error}"]

    found: list[str] = []
    if manifest.get("manifest_version") != 3:
        found.append("manifest_version must be 3")
    for key in ("name", "version", "description"):
        if not manifest.get(key):
            found.append(f"manifest.json has no {key}")

    extra = set(manifest.get("permissions", [])) - ALLOWED_PERMISSIONS
    if extra:
        found.append(f"undocumented permissions: {sorted(extra)}")
    if manifest.get("optional_permissions") or manifest.get("optional_host_permissions"):
        found.append("optional permissions are not expected")

    sites = set(manifest.get("host_permissions", []))
    for script in manifest.get("content_scripts", []):
        sites.update(script.get("matches", []))
    if sites - ALLOWED_SITES:
        found.append(f"site access outside the allowed patterns: {sorted(sites - ALLOWED_SITES)}")
    for entry in manifest.get("web_accessible_resources", []):
        extra_origins = set(entry.get("matches", [])) - ALLOWED_RESOURCE_ORIGINS
        if extra_origins:
            found.append(f"web_accessible_resources exposed to: {sorted(extra_origins)}")

    named = [
        manifest.get("background", {}).get("service_worker"),
        manifest.get("side_panel", {}).get("default_path"),
        manifest.get("options_ui", {}).get("page"),
        *manifest.get("icons", {}).values(),
        *manifest.get("action", {}).get("default_icon", {}).values(),
    ]
    for script in manifest.get("content_scripts", []):
        named.extend(script.get("js", []))
        named.extend(script.get("css", []))
    for name in named:
        if not name:
            found.append("manifest.json is missing a file reference")
        elif not (EXTENSION / name).is_file():
            found.append(f"manifest.json names a missing file: {name}")
    return found


def main() -> None:
    found = check_manifest()
    print("manifest.json: " + ("ok" if not found else "problems"))
    demo = build_demo.problems()
    print("docs/ copies:  " + ("identical to their sources" if not demo else "problems"))
    for line in found + demo:
        print(f"  - {line}")
    if found or demo:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

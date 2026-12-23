"""Shared helpers for the local tools: a static file server and a headless browser.

Nothing here touches the network beyond 127.0.0.1.
"""

from __future__ import annotations

import contextlib
import functools
import os
import shutil
import subprocess
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = "127.0.0.1"
FIRST_PORT = 8871
LAST_PORT = 8899

BROWSER_CANDIDATES = (
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
)
BROWSER_COMMANDS = ("google-chrome", "chromium", "chromium-browser", "microsoft-edge", "msedge", "chrome")


class Handler(SimpleHTTPRequestHandler):
    """Static files with explicit MIME types.

    On Windows the registry can map .js to text/plain, and browsers refuse to
    load ES modules served that way.
    """

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".html": "text/html",
        ".png": "image/png",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002 - signature of the base class
        if getattr(self.server, "verbose", False):
            super().log_message(format, *args)


def make_server(port: int | None = None, verbose: bool = False) -> ThreadingHTTPServer:
    """Binds the repository root to 127.0.0.1 on `port`, or on the first free port in the range."""
    handler = functools.partial(Handler, directory=str(ROOT))
    ports = [port] if port else range(FIRST_PORT, LAST_PORT + 1)
    last_error: OSError | None = None
    for candidate in ports:
        try:
            server = ThreadingHTTPServer((HOST, candidate), handler)
        except OSError as error:
            last_error = error
            continue
        server.verbose = verbose
        return server
    raise SystemExit(f"No free port on {HOST}: {last_error}")


@contextlib.contextmanager
def serving():
    """Serves the repository in a background thread for the duration of the block."""
    server = make_server()
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://{HOST}:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def find_browser() -> str:
    """Returns a Chromium-based browser: $BROWSER_BIN, a known install path, or one on PATH."""
    override = os.environ.get("BROWSER_BIN")
    if override:
        return override
    for path in BROWSER_CANDIDATES:
        if Path(path).is_file():
            return path
    for command in BROWSER_COMMANDS:
        found = shutil.which(command)
        if found:
            return found
    raise SystemExit("No Chromium-based browser found. Set BROWSER_BIN to the browser executable.")


def run_headless(url: str, *flags: str, timeout: int = 120) -> str:
    """Runs the browser headless against `url` with a throwaway profile and returns its stdout."""
    with tempfile.TemporaryDirectory(prefix="hie-profile-", ignore_cleanup_errors=True) as profile:
        command = [
            find_browser(),
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            "--force-device-scale-factor=1",
            "--blink-settings=preferredColorScheme=1",
            f"--user-data-dir={profile}",
            *flags,
            url,
        ]
        done = subprocess.run(command, capture_output=True, timeout=timeout, check=False)
        return done.stdout.decode("utf-8", errors="replace")

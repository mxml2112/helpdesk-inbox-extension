"""Serves the repository on http://127.0.0.1:8875 for local use.

ES modules do not load from file URLs, so the mock inbox, the demo and the
browser test page all need a local web server. This one binds to 127.0.0.1
only and sends the right MIME type for .js on every platform.

Usage: python tools/serve.py [port]
"""

import sys

from _local import HOST, make_server

DEFAULT_PORT = 8875


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    server = make_server(port, verbose=True)
    base = f"http://{HOST}:{port}"
    print(f"Mock inbox    {base}/mock-helpdesk/")
    print(f"Demo          {base}/docs/")
    print(f"Browser tests {base}/tests/browser.html")
    print("Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

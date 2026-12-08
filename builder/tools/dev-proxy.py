#!/usr/bin/env python3
"""Tiny local proxy for when a browser blocks xAI or fal.ai.

The page sends your key in the Authorization header. This process
forwards that header and does not print it. It only allows the
picture and shape hosts below. Bind address is localhost.

    python builder/tools/dev-proxy.py
    # then in Advanced, set the proxy to http://127.0.0.1:8787

Do not expose this to the public internet. It will spend a key
that the browser sends.
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

HOST = "127.0.0.1"
PORT = 8787
ALLOWED_SUFFIXES = (".fal.run", ".fal.media", ".fal.ai")
ALLOWED_HOSTS = {"api.x.ai", "queue.fal.run", "fal.run"}


def allowed(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    if host in ALLOWED_HOSTS:
        return True
    return any(host.endswith(suffix) for suffix in ALLOWED_SUFFIXES)


class Handler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self._cors(204)
        self.end_headers()

    def do_GET(self):
        self._forward()

    def do_POST(self):
        self._forward()

    def _forward(self):
        target = (parse_qs(urlparse(self.path).query).get("url") or [""])[0]
        if not allowed(target):
            body = b'{"error":"host is not allowed"}'
            self._cors(400)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        length = int(self.headers.get("Content-Length") or 0)
        payload = self.rfile.read(length) if length else None
        headers = {}
        if self.headers.get("Authorization"):
            headers["Authorization"] = self.headers["Authorization"]
        if self.headers.get("Content-Type"):
            headers["Content-Type"] = self.headers["Content-Type"]
        request = Request(target, data=payload, headers=headers, method=self.command)
        try:
            with urlopen(request, timeout=180) as response:
                data = response.read()
                self._cors(response.status)
                content_type = response.headers.get("Content-Type")
                if content_type:
                    self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        except HTTPError as error:
            data = error.read()
            self._cors(error.code)
            self.send_header("Content-Type", error.headers.get("Content-Type", "application/json"))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except URLError as error:
            body = str(error.reason).encode("utf-8")
            self._cors(502)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def _cors(self, status):
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def log_message(self, fmt, *args):
        # Path may contain the target URL. It must not include the key.
        print("%s %s" % (self.command, urlparse(self.path).path))


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Proxy on http://{HOST}:{PORT}")
    server.serve_forever()

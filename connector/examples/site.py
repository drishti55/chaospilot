import json
import os
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        print(self.headers.get("X-Request-ID"), self.path, flush=True)
        try:
            data = {"ready": True}
            if self.path != "/health":
                if "BACKEND" in os.environ:
                    with urllib.request.urlopen(
                        urllib.request.Request(
                            os.environ["BACKEND"],
                            headers={
                                "X-Request-ID": self.headers.get("X-Request-ID", "")
                            },
                        ),
                        timeout=0.8,
                    ) as r:
                        data = json.load(r)
                else:
                    data = {"available": True}
            self.send_response(200)
        except OSError:
            data = {"available": False}
            self.send_response(502)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())


HTTPServer(("0.0.0.0", 8000), Handler).serve_forever()

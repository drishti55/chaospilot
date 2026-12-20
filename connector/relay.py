"""Dedicated staging TCP relay. Fixed upstream, local monotonic fault expiry."""

import asyncio
import json
import os
import secrets
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Thread

host, port = os.environ["UPSTREAM"].rsplit(":", 1)
token = os.environ["RELAY_TOKEN"]
if len(token) < 32 or os.environ.get("ENVIRONMENT") != "staging":
    raise RuntimeError("Dedicated staging relay and token required")
lock = Lock()
lease = ""
until = 0
mode = ""
first_connection = 0
counts = {"connections": 0, "affected": 0, "forwarded": 0, "requests": 0, "stalled": 0}


class Control(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        global lease, until, mode, first_connection
        if not secrets.compare_digest(
            self.headers.get("Authorization", ""), "Bearer " + token
        ):
            return self.send_error(403)
        with lock:
            now = time.monotonic()
            owner = self.headers.get("X-Lease", "")
            if self.path != "/status":
                if not owner or (now < until and owner != lease):
                    return self.send_error(409)
                if self.path == "/clear":
                    until = 0
                elif (
                    self.path
                    in (
                        "/latency",
                        "/disconnect",
                        "/dependency",
                        "/stall",
                        "/intermittent",
                    )
                    and now >= until
                ):
                    first_connection = counts["connections"]
                    mode = self.path[1:]
                    lease = owner
                    until = now + 8
                else:
                    return self.send_error(409)
            body = json.dumps(
                dict(counts, active=mode if now < until else None, upstream=host)
            ).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)


async def pipe(reader, writer, outbound=False):
    while chunk := await reader.read(65536):
        if outbound:
            with lock:
                counts["requests"] += 1
                blocked = mode == "stall" and time.monotonic() < until
                if blocked:
                    counts["stalled"] += 1
            while blocked:
                await asyncio.sleep(0.01)
                with lock:
                    blocked = mode == "stall" and time.monotonic() < until
        writer.write(chunk)
        await writer.drain()
    if writer.can_write_eof():
        writer.write_eof()


async def forward(reader, writer):
    upstream = None
    try:
        with lock:
            counts["connections"] += 1
            fault = mode if time.monotonic() < until else None
            if fault == "intermittent":
                fault = (
                    "disconnect"
                    if (counts["connections"] - first_connection) % 2
                    else None
                )
            if fault:
                counts["affected"] += 1
        if fault in ("disconnect", "dependency"):
            return
        if fault == "latency":
            await asyncio.sleep(0.35)
        async with asyncio.timeout(30):
            incoming, upstream = await asyncio.open_connection(host, int(port))
            with lock:
                counts["forwarded"] += 1
            async with asyncio.TaskGroup() as group:
                group.create_task(pipe(reader, upstream, True))
                group.create_task(pipe(incoming, writer))
    except Exception:
        pass
    finally:
        writer.close()
        if upstream:
            upstream.close()


async def main():
    Thread(
        target=ThreadingHTTPServer(("0.0.0.0", 8081), Control).serve_forever,
        daemon=True,
    ).start()
    server = await asyncio.start_server(
        forward, "0.0.0.0", int(os.getenv("LISTEN_PORT", "8080"))
    )
    await server.serve_forever()


asyncio.run(main())

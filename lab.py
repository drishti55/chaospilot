import asyncio, socket, secrets, statistics, math
from time import perf_counter as now
from contextlib import asynccontextmanager
import httpx, uvicorn
from fastapi import FastAPI, Response, HTTPException
from typing import Literal

links = {
    "gateway": ["order"],
    "order": ["user", "inventory", "payment"],
    "user": [],
    "inventory": [],
    "payment": [],
}
Fault = Literal["latency", "error", "offline", "intermittent", "duplicate", "timeout"]
Policy = Literal["deadline", "backoff", "breaker", "idempotency"]
configs = {
    "deadline": {"timeout_ms": 90, "graceful": True},
    "backoff": {"retries": 1, "backoff_ms": 25},
    "breaker": {"breaker": True, "graceful": True},
    "idempotency": {"deduplicate": True},
}
defaults = dict(
    timeout_ms=900,
    retries=5,
    backoff_ms=0,
    breaker=False,
    deduplicate=False,
    graceful=False,
)
labs = {}
urls = {}


class Lab:
    def __init__(self):
        self.key = secrets.token_hex(16)
        labs[self.key] = self
        self.config = defaults.copy()
        self.reset()

    def reset(self):
        self.rows = []
        self.paid = set()
        self.done = set()
        self.dupes = self.attempts = self.retries = 0
        self.open_until = 0
        self.fault = None

    async def call(self, name, oid, source, timeout=2):
        start = now()
        rows = self.rows
        try:
            r = await client.post(
                urls[name] + "/" + self.key + "/" + oid, timeout=timeout
            )
            status = r.status_code
        except httpx.TimeoutException:
            status = 504
        except httpx.HTTPError:
            status = 502
        rows.append(
            dict(
                service=name,
                source=source,
                id=oid,
                status=status,
                ms=round((now() - start) * 1000, 2),
            )
        )
        return status

    async def handle(self, name, oid):
        c = self.config
        if name == "gateway":
            return await self.call("order", oid, name)
        if name == "payment":
            self.attempts += 1
            f = self.fault
            if f in ("offline", "error") or (f == "intermittent" and self.attempts % 2):
                return 500 if f == "error" else 503
            paid = self.paid
            if f in ("latency", "timeout"):
                await asyncio.sleep(0.32 if f == "latency" else 1.1)
            if paid is self.paid:
                if oid in paid:
                    self.dupes += 1
                paid.add(oid)
        if name == "order":
            if c["deduplicate"] and oid in self.done:
                return 200
            for service in ("user", "inventory"):
                if await self.call(service, oid, name) != 200:
                    return 502
            if now() < self.open_until:
                return 503
            for i in range(c["retries"] + 1):
                if i:
                    self.retries += 1
                    await asyncio.sleep(c["backoff_ms"] * 2 ** (i - 1) / 1000)
                code = await self.call("payment", oid, name, c["timeout_ms"] / 1000)
                if code == 200:
                    self.done.add(oid)
                    return 200
                if code == 504 or (c["breaker"] and i >= 1):
                    break
            if c["breaker"]:
                self.open_until = now() + 1.2
            return 503 if c["graceful"] else code
        return 200

    async def run(self, fault=None):
        self.reset()
        self.fault = fault
        try:
            async with asyncio.timeout(7):
                ids = [secrets.token_hex(4) for _ in range(4)]
                if fault == "duplicate":
                    ids[1] = ids[0]
                for oid in ids:
                    await asyncio.sleep(0.2)
                    await self.call("gateway", oid, "client")
                # Allow late payment completions to enter the measurement window.
                if fault in ("latency", "timeout"):
                    await asyncio.sleep(1.12)
                traces = self.rows.copy()
                result = metrics(traces)
                result.update(
                    late_charges=len(self.paid - self.done),
                    duplicates=self.dupes,
                    retries=self.retries,
                    timeouts=sum(
                        r["status"] == 504 and r["service"] == "payment" for r in traces
                    ),
                    traces=traces,
                    services={n: metrics(traces, n) for n in links},
                )
                self.fault = None
                start = now()
                await asyncio.sleep(max(0, self.open_until - now()))
                ok = await self.call("gateway", secrets.token_hex(4), "client") == 200
                result["recovery_ms"] = round((now() - start) * 1000, 2) if ok else None
                return result
        finally:
            self.fault = None


def metrics(rows, name="gateway"):
    a = [r for r in rows if r["service"] == name]
    if not a:
        return {}
    t = sorted(r["ms"] for r in a)
    n = len(a)
    k = sum(r["status"] == 200 for r in a)
    return dict(
        count=n,
        success=k,
        failed=n - k,
        error_pct=100 * (n - k) / n,
        availability=100 * k / n,
        mean=round(statistics.mean(t), 2),
        p50=statistics.median(t),
        p95=t[math.ceil(0.95 * n) - 1],
    )


def service(name):
    app = FastAPI(title=name)

    @app.get("/health")
    async def health():
        return {"name": name, "dependencies": links[name]}

    @app.post("/{key}/{oid}")
    async def request(key: str, oid: str):
        if key not in labs:
            raise HTTPException(404)
        return Response(status_code=await labs[key].handle(name, oid))

    return app


class Server(uvicorn.Server):
    @__import__("contextlib").contextmanager
    def capture_signals(self):
        yield


@asynccontextmanager
async def cluster():
    global client
    servers = []
    async with httpx.AsyncClient(trust_env=False) as client:
        for name in links:
            sock = socket.socket()
            sock.bind(("127.0.0.1", 0))
            urls[name] = "http://127.0.0.1:" + str(sock.getsockname()[1])
            s = Server(
                uvicorn.Config(
                    service(name), access_log=False, log_level="error", lifespan="off"
                )
            )
            servers.append((s, asyncio.create_task(s.serve(sockets=[sock]))))
        try:
            await asyncio.sleep(0.05)
            yield
        finally:
            for s, _ in servers:
                s.should_exit = True
            await asyncio.gather(*(t for _, t in servers))


async def discover():
    return {
        name: dict(
            (await client.get(url + "/health")).json(),
            paths=list((await client.get(url + "/openapi.json")).json()["paths"]),
        )
        for name, url in urls.items()
    }

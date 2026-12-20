"""Managed ParcelFlow subset. Only loopback services can resolve a per-run capability."""

import asyncio
import secrets
import time
from contextlib import asynccontextmanager
import socket

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException
from lab import Server

links = {"tracking": ["shipments", "carrier"], "shipments": [], "carrier": []}
addresses = {}
sessions = {}
shipment = {
    "id": "PF-1048",
    "destination": "Delhi",
    "status": "In transit",
    "carrier": "north",
}
eta = {"name": "Northline", "eta_hours": 18, "status": "On schedule"}


def service(name):
    app = FastAPI(docs_url=None, openapi_url=None)

    @app.get("/health")
    async def health():
        return {"name": name, "dependencies": links[name]}

    @app.get("/{key}/{resource}/{item}")
    async def read(key: str, resource: str, item: str):
        run = sessions.get(key)
        if run is None:
            raise HTTPException(404)
        if name == "shipments" and (resource, item) == ("shipments", shipment["id"]):
            return shipment
        if name == "carrier" and (resource, item) == ("eta", "north"):
            if run.fault == "latency":
                await asyncio.sleep(0.35)
            if run.fault == "dependency":
                raise HTTPException(503, "Carrier unavailable")
            return eta
        if name == "tracking" and (resource, item) == ("track", shipment["id"]):
            package = await run.read("shipments", "shipments/" + item)
            if not package:
                raise HTTPException(502)
            if not run.cache or time.monotonic() >= run.until:
                data = await run.read("carrier", "eta/" + package["carrier"])
                if not data:
                    raise HTTPException(502, "ETA unavailable")
                if run.cache:
                    run.cached = data
                    run.until = time.monotonic() + 30
            else:
                data = run.cached
                run.hits += 1
            return {**package, "tracking": data}
        raise HTTPException(404)

    return app


@asynccontextmanager
async def cluster():
    servers = []
    global client
    async with httpx.AsyncClient(trust_env=False, timeout=2) as client:
        try:
            for name in links:
                sock = socket.socket()
                sock.bind(("127.0.0.1", 0))
                addresses[name] = "http://127.0.0.1:" + str(sock.getsockname()[1])
                server = Server(
                    uvicorn.Config(
                        service(name),
                        access_log=False,
                        lifespan="off",
                        log_level="error",
                    )
                )
                servers.append(
                    (server, asyncio.create_task(server.serve(sockets=[sock])))
                )
            async with asyncio.timeout(5):
                while not all(s.started for s, _ in servers):
                    await asyncio.sleep(0.02)
            yield
        finally:
            for s, _ in servers:
                s.should_exit = True
            await asyncio.gather(*(job for _, job in servers), return_exceptions=True)


async def discover():
    nodes = {}
    edges = []
    for name, url in addresses.items():
        try:
            r = await client.get(url + "/health")
            r.raise_for_status()
            info = r.json()
            nodes[name] = {"health": "healthy"}
            edges.extend(
                dict(source=name, target=t, kind="declared")
                for t in info["dependencies"]
            )
        except httpx.HTTPError:
            nodes[name] = {"health": "offline"}
    return dict(
        nodes=nodes,
        edges=edges,
        target="carrier",
        routes=["GET /track/PF-1048"]*2,
        budgets=[200,200],
        faults=["latency", "dependency"],
        workload="GET /track/PF-1048 · warm once then repeat twice · require Northline, In transit, 200 and ≤200 ms per lookup",
    )


class Parcel:
    def __init__(self):
        self.key = secrets.token_hex(24)
        sessions[self.key] = self
        self.cache = False
        self.fault = None

    def reset(self):
        self.fault = None
        self.cache = False
        sessions.pop(self.key, None)

    async def read(self, name, path):
        t = time.monotonic()
        trace = secrets.token_hex(12)
        r = await client.get(
            f"{addresses[name]}/{self.key}/{path}", headers={"X-Request-ID": trace}
        )
        self.requests.append(
            dict(
                service=name,
                path=path,
                status=r.status_code,
                ms=round((time.monotonic() - t) * 1000, 2),
                trace=trace,
            )
        )
        return r.json() if r.status_code == 200 else None

    async def measure(self, fault):
        self.requests = []
        self.hits = self.until = 0
        rows = []
        try:
            async with asyncio.timeout(7):
                warm = await self.read("tracking", "track/PF-1048")
                if warm != {**shipment, "tracking": eta}:
                    raise ValueError("Warm-up failed")
                self.fault = fault
                await self.read("carrier", "eta/north")
                witness = self.requests[-1]
                for i in range(2):
                    data = await self.read("tracking", "track/PF-1048")
                    row = self.requests[-1]
                    correct = data == {**shipment, "tracking": eta}
                    rows.append(
                        dict(
                            row,
                            probe=i,
                            correct=correct,
                            passed=correct and row["ms"] <= 200,
                        )
                    )
                valid = witness["status"] == (
                    503 if fault == "dependency" else 200
                ) and (fault != "latency" or witness["ms"] >= 350)
                return dict(
                    valid=valid,
                    passed=sum(r["passed"] for r in rows),
                    total=len(rows),
                    rows=rows,
                    requests=self.requests,
                    cache_hits=self.hits,
                    witness=witness,
                )
        finally:
            self.fault = None

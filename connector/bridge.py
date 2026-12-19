"""Outbound staging worker. Only the local policy defines routes and fault scope."""

import asyncio
import os
import re
import hashlib
import secrets
import time
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Literal


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Edge(Strict):
    source: str
    target: str
    kind: Literal["declared", "inferred"]


class Inventory(Strict):
    scope: str = Field(pattern=r"^[0-9a-f]{64}$")
    services: list[str] = Field(min_length=1, max_length=25)
    edges: list[Edge] = Field(max_length=150)
    target: str
    faults: list[Literal["latency", "disconnect", "dependency", "stall"]] = Field(
        min_length=1, max_length=4
    )
    budgets: list[int] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def check(self):
        if any(
            not re.fullmatch(r"[A-Za-z0-9_.-]{1,255}", name) for name in self.services
        ):
            raise ValueError("Invalid Compose service name")
        if self.target not in self.services or any(
            e.source not in self.services or e.target not in self.services
            for e in self.edges
        ):
            raise ValueError("Out of scope")
        return self


class Reading(Strict):
    probe: int
    status: int | None
    ms: float = Field(ge=0)
    trace: str = Field(pattern=r"^[0-9a-f]{32}$")
    correct: bool
    passed: bool
    error: str | None = Field(default=None, pattern=r"^[A-Za-z_][A-Za-z0-9_]{0,79}$")


class Result(Strict):
    rows: list[Reading] = Field(min_length=1, max_length=6)
    valid: bool
    affected: int
    connections: int
    stalled_chunks: int


class Command(Strict):
    id: str
    run: str
    expires: float
    fault: Literal["latency", "disconnect", "dependency", "stall"] | None


async def serve(adapter, url):
    u = urlsplit(url)
    if (
        u.username
        or u.query
        or u.fragment
        or not (
            u.scheme == "https" or (u.scheme == "http" and u.hostname == "127.0.0.1")
        )
    ):
        raise ValueError("Use the dashboard HTTPS application URL or local loopback")
    p = adapter.p
    if any(x.method not in ("GET", "HEAD") for x in p.probes) or p.log_services:
        raise ValueError("Browser mode requires read-only probes and log_services=[]")
    topology = adapter.discover()
    inventory = Inventory(
        scope=hashlib.sha256(
            p.model_dump_json(exclude={"config_context"}).encode()
        ).hexdigest(),
        services=p.services,
        target=p.target,
        edges=topology["edges"],
        faults=p.faults,
        budgets=[x.max_ms for x in p.probes],
    )
    print(p.model_dump_json(exclude={"config_context"}, indent=2))
    print(
        "Authorize browser-triggered GET/HEAD probes and listed relay faults for up to one hour. Service names, budgets and measurements go to the dashboard and its hosted model. No logs or bodies."
    )
    if input("Type staging project to connect: ") != p.project:
        return
    headers = {"X-Pilot": "1", "Authorization": "Bearer " + os.environ["PILOT_TOKEN"]}
    async with httpx.AsyncClient(headers=headers, trust_env=False, timeout=5) as client:

        async def post(action, **body):
            r = await client.post(url.rstrip("/") + "/bridge/" + action, json=body)
            r.raise_for_status()
            return r.json()

        lease = (await post("register", **inventory.model_dump()))["lease"]
        print("Connected. Keep this terminal open. Ctrl+C disconnects.")
        seen = set()
        deadline = time.monotonic() + 3550
        while time.monotonic() < deadline:
            reply = await post("poll", lease=lease)
            if not reply:
                await asyncio.sleep(1.5)
                continue
            job = Command.model_validate(reply)
            if (
                job.id in seen
                or not 0 < job.expires - time.time() <= 45
                or (job.fault and job.fault not in p.faults)
            ):
                raise ValueError("Invalid job")
            seen.add(job.id)
            key = dict(lease=lease, id=job.id, run=job.run)
            if not (await post("ack", **key))["accepted"]:
                continue
            current = await asyncio.to_thread(adapter.discover)
            if current["nodes"].keys() != topology["nodes"].keys() or any(
                node["container"] != topology["nodes"][name]["container"]
                for name, node in current["nodes"].items()
            ):
                raise RuntimeError("Reconnect after changing staging deployment")
            if (
                time.time() >= job.expires
                or not (await post("active", **key))["active"]
            ):
                continue
            task = asyncio.create_task(adapter.measure(topology, job.fault))
            try:
                while not task.done():
                    await asyncio.wait([task], timeout=0.6)
                    if (
                        time.time() >= job.expires
                        or not (await post("active", **key))["active"]
                    ):
                        break
                if task.done() and time.time() < job.expires:
                    data = task.result()
                    evidence = Result(**{k: data[k] for k in Result.model_fields})
                    await post("result", **key, result=evidence.model_dump())
            finally:
                if not task.done():
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)

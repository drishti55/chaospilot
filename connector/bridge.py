"""Outbound staging worker. Only the local policy defines routes and fault scope."""

import asyncio
import os
import re
import hashlib
import time
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Literal


StagingFault = Literal["latency", "disconnect", "dependency", "stall", "intermittent"]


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
    faults: list[StagingFault] = Field(min_length=1, max_length=4)
    components: dict[
        str, Literal["postgres", "mysql", "mariadb", "mongo", "redis", "gitea"]
    ] = Field(default_factory=dict, max_length=25)
    relay: str | None = None
    routes: list[str] = Field(default_factory=list, max_length=6)
    budgets: list[int] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def check(self):
        if any(
            not re.fullmatch(r"[A-Za-z0-9_.-]{1,255}", name) for name in self.services
        ):
            raise ValueError("Invalid Compose service name")
        if (
            not set(self.components) <= set(self.services)
            or len(set(self.faults)) != len(self.faults)
            or len(self.faults) > 3
        ):
            raise ValueError("Invalid service or test set")
        if self.relay and (
            self.relay not in self.services or self.relay == self.target
        ):
            raise ValueError("Unknown relay")
        if self.routes and (
            len(self.routes) != len(self.budgets)
            or any(
                not re.fullmatch(r"(GET|HEAD) /[a-zA-Z0-9_./-]{0,120}", x)
                for x in self.routes
            )
        ):
            raise ValueError("Use simple public route paths or omit --share-paths")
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


class Bundle(Strict):
    profiles: list[Inventory] = Field(min_length=2, max_length=6)

    @model_validator(mode="after")
    def check(self):
        routes = self.profiles
        if (
            len({r.scope for r in routes}) != len(routes)
            or len({r.relay for r in routes if r.relay}) != len(routes)
            or any(set(r.services) != set(routes[0].services) for r in routes)
        ):
            raise ValueError(
                "Use unique policies and relays within one Compose deployment"
            )
        return self


class Command(Strict):
    scope: str | None = None
    id: str
    run: str
    expires: float
    fault: StagingFault | None


def describe(adapter, share_paths):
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
        relay=p.relay,
        components={
            k: n["component"]
            for k, n in topology["nodes"].items()
            if n.get("component")
        }
        if share_paths
        else {},
        routes=[x.method + " " + urlsplit(x.url).path for x in p.probes]
        if share_paths
        else [],
        edges=topology["edges"],
        faults=p.faults,
        budgets=[x.max_ms for x in p.probes],
    )
    print("Local scope:", p.project, p.target, p.faults)
    if inventory.routes:
        print(
            "Public paths and component types shared with dashboard and model:",
            inventory.routes,
            inventory.components,
        )
    else:
        print("Review local endpoints in the policy file before connecting.")
    return inventory, topology


async def serve(adapter, url, share_paths=False, additional=()):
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
    adapters = [adapter, *additional]
    if any(x.p.project != p.project for x in adapters):
        raise ValueError("Policies must share a staging project")
    entries = [describe(x, share_paths) for x in adapters]
    inventory = (
        Bundle(profiles=[i for i, _ in entries]) if additional else entries[0][0]
    )
    bindings = {i.scope: (x, t) for x, (i, t) in zip(adapters, entries)}
    if any(
        {k: n["container"] for k, n in t["nodes"].items()}
        != {k: n["container"] for k, n in entries[0][1]["nodes"].items()}
        for _, t in entries[1:]
    ):
        raise ValueError("Different containers across policies")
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

        payload = inventory.model_dump()
        try:
            registration = await post("register", **payload)
        except httpx.HTTPStatusError as exc:
            if additional or share_paths or exc.response.status_code != 422:
                raise
            # Older brokers reject the optional topology fields.
            payload.pop("components")
            payload.pop("routes")
            payload.pop("relay")
            registration = await post("register", **payload)
        lease = registration["lease"]
        print("Connected. Keep this terminal open. Ctrl+C disconnects.")
        seen = set()
        deadline = time.monotonic() + 3550
        while time.monotonic() < deadline:
            reply = await post("poll", lease=lease)
            if not reply:
                await asyncio.sleep(1.5)
                continue
            job = Command.model_validate(reply)
            scope = (
                job.scope
                if additional or job.scope is not None
                else entries[0][0].scope
            )
            if scope not in bindings:
                raise ValueError("Unknown test route")
            adapter, topology = bindings[scope]
            p = adapter.p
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

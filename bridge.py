"""Single-worker lease and job exchange. No command inputs from model text."""

import asyncio
import secrets
import time
from fastapi import HTTPException
from connector.bridge import Command, Inventory, Result, Strict

connections = {}


class Poll(Strict):
    lease: str


class Receipt(Poll):
    id: str
    run: str


class Delivery(Receipt):
    result: Result


class Link:
    def __init__(self, inventory):
        self.info = inventory
        self.lease = secrets.token_urlsafe(32)
        self.until = time.monotonic() + 3600
        self.seen = time.monotonic()
        self.job = None
        self.ack = False

    def online(self):
        return time.monotonic() < self.until and time.monotonic() - self.seen < 15

    def topology(self):
        return dict(
            scope=self.info.scope,
            relay=self.info.relay,
            routes=self.info.routes,
            budgets=self.info.budgets,
            nodes={
                s: {"health": "discovered", "component": self.info.components.get(s)}
                for s in self.info.services
            },
            edges=[e.model_dump() for e in self.info.edges]
            + (
                [
                    dict(
                        source=self.info.relay,
                        target=self.info.target,
                        kind="test route",
                    )
                ]
                if self.info.relay
                else []
            ),
            target=self.info.target,
            faults=self.info.faults,
            workload=f"Local read-only checks · budgets in ms {self.info.budgets}",
        )

    def reset(self):
        self.job = None

    async def measure(self, fault):
        if not self.online() or self.job or (fault and fault not in self.info.faults):
            raise RuntimeError("Connector unavailable")
        self.job = Command(
            id=secrets.token_hex(16),
            run=self.run.id,
            expires=time.time() + 35,
            fault=fault,
        )
        self.future = asyncio.get_running_loop().create_future()
        self.ack = False
        try:
            async with asyncio.timeout(35):
                data = await self.future
            rows = data.rows
            if len(rows) != len(self.info.budgets) or any(
                x.probe != i or x.passed != (x.correct and x.ms <= self.info.budgets[i])
                for i, x in enumerate(rows)
            ):
                raise ValueError("Probe mismatch")
            return dict(
                data.model_dump(), total=len(rows), passed=sum(x.passed for x in rows)
            )
        finally:
            self.job = None


def exchange(uid, action, body):
    link = connections.get(uid)
    if action == "register":
        if link and link.online():
            raise HTTPException(409, "Already connected")
        for key, old in list(connections.items()):
            if not old.online():
                connections.pop(key, None)
        connections[uid] = link = Link(Inventory.model_validate(body))
        return dict(lease=link.lease)
    msg = {"poll": Poll, "ack": Receipt, "active": Receipt, "result": Delivery}[
        action
    ].model_validate(body)
    if (
        not link
        or not link.online()
        or not secrets.compare_digest(link.lease, msg.lease)
    ):
        raise HTTPException(403, "Reconnect locally")
    link.seen = time.monotonic()
    job = link.job
    ready = job and job.expires > time.time() and not link.future.done()
    if action == "poll":
        return job.model_dump() if ready and not link.ack else {}
    match = bool(ready and msg.id == job.id and msg.run == job.run)
    if action == "active":
        return dict(active=match and link.ack)
    if not match:
        raise HTTPException(409)
    if action == "ack":
        if link.ack:
            raise HTTPException(409)
        link.ack = True
        link.run.event("Connector acknowledged job", job=job.id)
    else:
        if not link.ack:
            raise HTTPException(409)
        link.future.set_result(msg.result)
    return dict(accepted=True)

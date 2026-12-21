"""Session-owned staging applications. Authenticated outbound connectors can claim only their own jobs."""

import time
import hashlib
import bridge, parcel
import secrets
from datetime import UTC, datetime

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError
from typing import Literal
from sqlalchemy import JSON, Column, String, Table, select, func


class Registration(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class Evidence(BaseModel, extra="allow"):
    rows: list[dict]
    passed: int
    total: int


class Topology(BaseModel, extra="allow"):
    nodes: dict[str, dict]
    edges: list[dict]
    probes: list[dict]


class Observation(BaseModel, extra="allow"):
    project: str
    environment: Literal["staging"]
    verdict: str
    topology: Topology
    baseline: Evidence
    experiment: Evidence | None = None
    recovery: Evidence | None = None
    plan: dict | None = None
    finding: dict | None = None


def install(app, meta, db, runs, active):
    apps = Table(
        "applications",
        meta,
        Column("id", String, primary_key=True),
        Column("owner", String, index=True),
        Column("name", String),
        Column("digest", String),
    )
    records = Table(
        "observations",
        meta,
        Column("id", String, primary_key=True),
        Column("application", String, index=True),
        Column("created", String),
        Column("data", JSON),
    )

    @app.post("/api/apps")
    def register(req: Request, body: Registration):
        key = secrets.token_urlsafe(32)
        uid = secrets.token_hex(12)
        with db.begin() as c:
            c.execute(
                apps.insert().values(
                    id=uid,
                    name=body.name,
                    owner=req.state.owner,
                    digest=hashlib.sha256(key.encode()).hexdigest(),
                )
            )
        return dict(id=uid, token=key)

    @app.get("/api/apps")
    def applications(req: Request):
        with db.connect() as c:
            return [
                dict(row)
                for row in c.execute(
                    select(apps.c.id, apps.c.name).where(
                        apps.c.owner == req.state.owner
                    )
                ).mappings()
            ]

    @app.post("/api/apps/{uid}/regenerate-token")
    async def regenerate_token(req: Request, uid: str, response: Response):
        match = (apps.c.id == uid) & (apps.c.owner == req.state.owner)
        with db.begin() as c:
            if not c.scalar(select(apps.c.id).where(match).with_for_update()):
                raise HTTPException(404, "Application unavailable.")
            if any(r.state.get("application") == uid for r in active.values()):
                raise HTTPException(409, "Finish or stop the investigation first.")
            key = secrets.token_urlsafe(32)
            c.execute(
                apps.update()
                .where(match)
                .values(digest=hashlib.sha256(key.encode()).hexdigest())
            )
        bridge.connections.pop(uid, None)
        response.headers["Cache-Control"] = "no-store"
        return dict(id=uid, token=key)

    @app.post("/api/apps/{uid}/remove")
    async def remove(req: Request, uid: str, confirm: int | None = None):
        owner = req.state.owner
        match = (apps.c.id == uid) & (apps.c.owner == owner)
        reports = (runs.c.owner == owner) & (
            runs.c.report["state"]["application"].as_string() == uid
        )
        imports = records.c.application == uid
        with db.begin() as c:
            if not c.scalar(select(apps.c.id).where(match).with_for_update()):
                raise HTTPException(404, "This registration is no longer available.")
            if any(r.state.get("application") == uid for r in active.values()):
                raise HTTPException(
                    409,
                    "Stop the active investigation before removing this application.",
                )
            count = c.scalar(
                select(func.count()).select_from(runs).where(reports)
            ) + c.scalar(select(func.count()).select_from(records).where(imports))
            if confirm is None:
                return {"count": count}
            if count != confirm:
                raise HTTPException(
                    409, "The report count changed. Review the removal again."
                )
            c.execute(runs.delete().where(reports))
            c.execute(records.delete().where(imports))
            c.execute(apps.delete().where(match))
        bridge.connections.pop(uid, None)
        return {"removed": True}

    @app.get("/api/apps/{uid}")
    def history(req: Request, uid: str):
        with db.connect() as c:
            if not c.scalar(
                select(apps.c.id).where(
                    apps.c.id == uid, apps.c.owner == req.state.owner
                )
            ):
                raise HTTPException(404)
            return [
                dict(row)
                for row in c.execute(
                    select(records.c.id, records.c.created, records.c.data)
                    .where(records.c.application == uid)
                    .order_by(records.c.created.desc())
                    .limit(30)
                ).mappings()
            ]

    def authenticate(req, uid):
        digest = hashlib.sha256(
            req.headers.get("authorization", "").removeprefix("Bearer ").encode()
        ).hexdigest()
        with db.connect() as c:
            if not c.scalar(
                select(apps.c.id).where(apps.c.id == uid, apps.c.digest == digest)
            ):
                raise HTTPException(403)

    @app.post("/api/apps/{uid}/bridge/{action}")
    async def channel(
        req: Request,
        uid: str,
        action: Literal["register", "poll", "ack", "active", "result"],
    ):
        if not 0 < int(req.headers.get("content-length", "0")) <= 32000:
            raise HTTPException(413)
        try:
            payload = await req.json()
            authenticate(req, uid)
            return bridge.exchange(uid, action, payload)
        except (ValueError, ValidationError):
            raise HTTPException(422, "Invalid connector message")

    async def resolve(req: Request, uid: str):
        if uid == "parcel":
            topology = await parcel.discover()
            return dict(
                online=all(
                    n["health"] == "healthy" for n in topology["nodes"].values()
                ),
                topology=topology,
            )
        with db.connect() as c:
            if not c.scalar(
                select(apps.c.id).where(
                    apps.c.id == uid, apps.c.owner == req.state.owner
                )
            ):
                raise HTTPException(404)
        link = bridge.connections.get(uid)
        return dict(
            online=bool(link and link.online()),
            last_seen=(datetime.now(UTC).timestamp() - (time.monotonic() - link.seen))
            if link
            else None,
            targets=[link.topology(k) for k in link.profiles]
            if link and link.online()
            else [],
            topology=link.topology() if link and link.online() else None,
        )

    app.get("/api/apps/{uid}/status")(resolve)

    @app.post("/api/apps/{uid}/reports")
    async def publish(req: Request, uid: str):
        length = req.headers.get("content-length", "0")
        if not length.isdecimal() or len(length) > 6 or not 0 < int(length) <= 256000:
            raise HTTPException(413)
        try:
            data = Observation.model_validate_json(await req.body()).model_dump()
        except ValidationError as exc:
            raise HTTPException(422, "Invalid staging report") from exc
        key = secrets.token_hex(12)
        authenticate(req, uid)
        with db.begin() as c:
            c.execute(
                records.insert().values(
                    id=key,
                    application=uid,
                    created=datetime.now(UTC).isoformat(),
                    data=data,
                )
            )
        return {"id": key}

    @app.get("/api/connector.zip")
    def bundle():
        from io import BytesIO
        from pathlib import Path
        from zipfile import ZipFile, ZIP_DEFLATED
        from fastapi import Response

        out = BytesIO()
        with ZipFile(out, "w", ZIP_DEFLATED) as z:
            for name in (
                "requirements.txt",
                "CONNECTOR.md",
                "connector/__init__.py",
                "connector/__main__.py",
                "connector/relay.py",
                "connector/compose.py",
                "connector/bridge.py",
                "connector/investigate.py",
                "connector/review.py",
                "connector/setup.py",
            ):
                z.write(Path(__file__).parent / name, name)
            for p in (Path(__file__).parent / "connector/examples").glob("*"):
                if p.is_file() and p.suffix in {".py", ".yaml", ".json"}:
                    z.write(p, "connector/examples/" + p.name)
            z.write(Path(__file__).parent / "connector/check.py", "connector/check.py")
        return Response(
            out.getvalue(),
            media_type="application/zip",
            headers={"Content-Disposition": "attachment; filename=chaospilot.zip"},
        )

    return resolve

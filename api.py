import asyncio, os, json, secrets, time, re
import httpx
from contextlib import asynccontextmanager
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import (
    create_engine,
    Column,
    String,
    JSON,
    Table,
    MetaData,
    select,
    update,
)
from connected import install
from investigation import Investigation, credential
from typing import Literal
from connector.bridge import StagingFault
import parcel, bridge
from pydantic import StrictBool, Field
from engine import Run, Schema
from lab import cluster, discover, metrics, links

load_dotenv()
db = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///pilot.db").replace(
        "postgresql://", "postgresql+psycopg://"
    ),
    pool_pre_ping=True,
)
meta = MetaData()
runs = Table(
    "investigations",
    meta,
    Column("id", String, primary_key=True),
    Column("owner", String, index=True),
    Column("created", String),
    Column("status", String),
    Column("report", JSON),
)
active = {}
limits = {}


@asynccontextmanager
async def lifespan(app):
    meta.create_all(db)
    with db.begin() as c:
        c.execute(
            update(runs).where(runs.c.status == "Running").values(status="Interrupted")
        )
    async with cluster(), parcel.cluster():
        yield
        tasks = [r.task for r in active.values()]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(lifespan=lifespan)


class Report(Schema):
    id: str
    state: dict
    events: list[dict]
    pending: dict | None
    live: dict


class Created(Schema):
    id: str


def clean_request(text):
    if not text.strip() or credential.search(text):
        raise HTTPException(422, "Describe a test without tokens or passwords.")
    return text.strip()


class Plan(Schema):
    scopes: list[str] = Field(default_factory=list, max_length=6)
    request_text: str = Field(default="", max_length=500)
    tests: list[StagingFault] = Field(default_factory=list, max_length=5)
    memory: StrictBool = False
    mode: Literal["guided", "custom", "quick", "describe"] = "guided"


class Summary(Created):
    summary: dict = Field(default_factory=dict)
    created: str
    status: str


def snapshot(r):
    return dict(
        id=r.id,
        state=r.state,
        events=r.events,
        pending=r.pending,
        live={}
        if isinstance(r, Investigation)
        else dict(
            fault=r.lab.fault,
            config=r.lab.config,
            services={n: metrics(r.lab.rows, n) for n in links},
        ),
    )


def save(r):
    with db.begin() as c:
        c.execute(
            update(runs)
            .where(runs.c.id == r.id)
            .values(status=r.state["status"], report={**snapshot(r), "pending": None})
        )


@app.middleware("http")
async def session(req: Request, next):
    if req.method == "POST" and req.headers.get("x-pilot") != "1":
        return Response(status_code=403)
    key = req.cookies.get("pilot")
    req.state.owner = key or secrets.token_hex(32)
    resp = await next(req)
    if not key and req.url.path in ("/", "/api/system"):
        resp.set_cookie(
            "pilot",
            req.state.owner,
            httponly=True,
            samesite="strict",
            secure=os.getenv("SECURE_COOKIE") == "1",
            max_age=2592000,
        )
    return resp


@app.get("/health")
async def health() -> dict:
    return {"ok": True}


# Temporary overrides belong to the browser session, never the run snapshot.
session_keys = {}
groq_url = "https://api.groq.com/openai/v1"


def session_key(owner):
    entry = session_keys.get(owner)
    if entry and entry[0] > time.time():
        return entry[1]
    session_keys.pop(owner, None)
    return None


def key_status(owner):
    personal = bool(session_key(owner))
    return dict(
        personal=personal,
        expires=session_keys[owner][0] if personal else None,
        configured=personal
        or bool(os.getenv("MODEL_KEY") or os.getenv("GROQ_API_KEY")),
    )


@app.get("/api/settings/key")
async def key_info(req: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return key_status(req.state.owner)


async def verify_groq(key):
    try:
        async with httpx.AsyncClient(
            timeout=8, follow_redirects=False, trust_env=False
        ) as client:
            result = await client.get(
                groq_url + "/models", headers={"Authorization": "Bearer " + key}
            )
    except httpx.HTTPError:
        raise HTTPException(503, "Groq could not be reached. Try again.") from None
    if result.status_code in (401, 403):
        raise HTTPException(400, "Groq rejected this key. Check it and try again.")
    if result.status_code != 200:
        raise HTTPException(503, "Groq could not verify this key right now.")
    if not any(
        m.get("id") == os.getenv("MODEL", "openai/gpt-oss-120b")
        for m in result.json().get("data", [])
    ):
        raise HTTPException(400, "This key does not list the configured model.")


@app.post("/api/settings/key")
async def change_key(req: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    owner = req.state.owner
    if not req.cookies.get("pilot"):
        raise HTTPException(403, "Open the dashboard first.")
    size = req.headers.get("content-length", "")
    if not size.isdecimal() or not 0 < int(size) <= 512:
        raise HTTPException(413)
    try:
        body = await req.json()
    except ValueError:
        raise HTTPException(400, "Invalid request.") from None
    if body == {"remove": True}:
        session_keys.pop(owner, None)
    else:
        key = body.get("key") if isinstance(body, dict) else None
        if not isinstance(key, str) or not re.fullmatch(
            r"gsk_[A-Za-z0-9_-]{16,200}", key
        ):
            raise HTTPException(400, "Enter a Groq API key starting with gsk_.")
        await verify_groq(key)
        session_keys[owner] = (time.time() + 3600, key)
        asyncio.get_running_loop().call_later(3600, session_key, owner)
    return key_status(owner)


@app.get("/api/system")
async def system() -> dict:
    return dict(
        services=await discover(),
        configured=bool((os.getenv("MODEL_KEY") or os.getenv("GROQ_API_KEY"))),
        model=os.getenv("MODEL", "openai/gpt-oss-120b"),
    )


@app.get("/api/runs", response_model=list[Summary])
async def history(req: Request, application: str | None = None) -> list[dict]:
    key = runs.c.report["state"]["application"].as_string()
    with db.connect() as c:
        return [
            dict(
                id=x.id,
                status=x.status,
                created=x.created,
                summary={
                    k: x.summary.get(k)
                    for k in ("objective", "queue", "outcome", "phase", "replay_of")
                },
            )
            for x in c.execute(
                select(
                    runs.c.id,
                    runs.c.status,
                    runs.c.created,
                    runs.c.report["state"].label("summary"),
                )
                .where(runs.c.owner == req.state.owner, key == application)
                .order_by(runs.c.created.desc())
                .limit(50)
            ).mappings()
        ]


def recent_findings(owner, application, objective, scope):
    state = runs.c.report["state"]
    query = (
        select(state)
        .where(
            runs.c.owner == owner,
            runs.c.status == "Completed",
            state["application"].as_string() == application,
            state["objective"].as_string() == objective,
        )
        .order_by(runs.c.created.desc(), runs.c.id.desc())
        .limit(3)
    )
    records = []
    with db.connect() as c:
        for report in c.scalars(query):
            for item in reversed(report.get("results") or [report]):
                if (
                    item.get("topology", report["topology"]).get("scope") == scope
                    and item.get("finding")
                    and item.get("plan")
                ):
                    records.append(
                        dict(
                            fault=item["plan"]["fault"],
                            cause=item["finding"]["cause"],
                            outcome=item.get("outcome"),
                            repair_verdict=(item.get("verification") or {}).get(
                                "verdict"
                            ),
                        )
                    )
    return records[:3]


@app.post("/api/runs", response_model=Created)
async def start(
    req: Request,
    application: str | None = None,
    replay: str | None = None,
    plan: Plan = Plan(),
    item: int | None = None,
    objective: Literal["availability", "latency", "correctness"] = "availability",
) -> dict:
    if plan.mode != "quick" and not key_status(req.state.owner)["configured"]:
        raise HTTPException(503, "Add a Groq API key in Settings first.")
    owner = req.state.owner
    if not req.cookies.get("pilot"):
        raise HTTPException(403, "Load the dashboard first")
    if plan.mode == "describe":
        if not application or replay or plan.tests:
            raise HTTPException(422, "Describe one new application test.")
        plan.request_text = clean_request(plan.request_text)
    if plan.mode == "quick" and (
        not application or application == "parcel" or replay or plan.tests
    ):
        raise HTTPException(
            422, "Quick checks require a staging connector and no faults."
        )
    prior = None
    if replay:
        if not application or application == "parcel":
            raise HTTPException(409, "Only staging reports can be replayed manually")
        prior = read(req, replay)["state"]
        if item is not None:
            results = prior.get("results", [])
            if not 0 <= item < len(results):
                raise HTTPException(409, "Unknown queue entry")
            prior = {**prior, **results[item]}
        objective = prior.get("objective", objective)
        if (
            prior.get("application") != application
            or prior["status"] != "Completed"
            or not prior.get("experiment")
        ):
            raise HTTPException(
                409, "Select a completed investigation from this application"
            )
    if application:
        info = await resolve(req, application)
        if not info["online"]:
            raise HTTPException(409, "Connect the staging worker first.")
        catalog = {t["scope"]: t for t in info.get("targets", [])}
        requested = [prior["topology"]["scope"]] if prior else plan.scopes
        if (
            len(requested) != len(set(requested))
            or not set(requested) <= catalog.keys()
            or (len(catalog) > 1 and not requested)
        ):
            raise HTTPException(
                409,
                "Select connected routes again. Replay requires the original staging policy.",
            )
        targets = [catalog[k] for k in requested] or [info["topology"]]
        info["topology"] = targets[0]
        allowed = {f for t in targets for f in t["faults"]}
        if (
            len(set(plan.tests)) != len(plan.tests)
            or not set(plan.tests) <= set(allowed)
            or (plan.mode == "custom" and not plan.tests)
        ):
            raise HTTPException(
                422, "Choose distinct tests allowed by the current connector."
            )
        if prior and (not prior.get("plan") or prior["plan"]["fault"] not in allowed):
            raise HTTPException(409, "Original test no longer permitted")
        if prior and prior["topology"].get("scope") != info["topology"]["scope"]:
            raise HTTPException(409, "Replay requires the original staging policy")
    if (
        application
        and application != "parcel"
        and any(
            set(getattr(r, "targets", {})) & {t.get("scope") for t in targets}
            for r in active.values()
        )
    ):
        raise HTTPException(
            409, "This staging policy already has a running investigation."
        )
    if len(active) >= 3 or any(r.owner == owner for r in active.values()):
        raise HTTPException(
            409, "Sandbox busy. Finish the active run or retry shortly."
        )
    hour = int(time.time() / 3600)
    if hour not in limits:
        limits.clear()
        limits[hour] = {}
    counts = limits[hour]
    buckets = [("all", 30), ("ip:" + req.client.host, 8), ("session:" + owner, 6)]
    for key, cap in buckets:
        if counts.get(key, 0) >= cap:
            raise HTTPException(429, "Hourly limit reached")
    for key, _ in buckets:
        counts[key] = counts.get(key, 0) + 1
    id = secrets.token_hex(12)
    if application:
        adapter = (
            parcel.Parcel()
            if application == "parcel"
            else bridge.connections[application]
        )
        r = Investigation(
            id,
            save,
            application,
            adapter,
            info["topology"],
            objective,
            history=(
                lambda: recent_findings(
                    owner, application, objective, r.state["topology"].get("scope")
                )
            )
            if plan.memory and not prior
            else None,
            selected=[prior["plan"]["fault"]] if prior else plan.tests,
            mode=plan.mode,
            targets=targets,
        )
        if plan.mode == "describe":
            r.state["request_text"] = plan.request_text
        if prior:
            r.prior = prior
            r.state.update(
                objective=prior.get("objective", objective),
                replay_of=replay,
                prior_rows=prior["experiment"]["rows"],
            )
    else:
        r = Run(id, save)
    r.owner = owner
    r.key_source = lambda: session_key(owner)
    with db.begin() as c:
        c.execute(
            runs.insert().values(
                id=id,
                owner=owner,
                created=time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
                status="Running",
                report=snapshot(r),
            )
        )
    active[id] = r
    r.task = asyncio.create_task(r.run())
    r.task.add_done_callback(lambda _: active.pop(id, None))
    return {"id": id}


def read(req, id):
    if id in active and active[id].owner == req.state.owner:
        return snapshot(active[id])
    with db.connect() as c:
        row = c.execute(
            select(runs.c.report, runs.c.status).where(
                runs.c.id == id, runs.c.owner == req.state.owner
            )
        ).first()
    if not row:
        raise HTTPException(404)
    data, status = row
    if status == "Interrupted":
        data["pending"] = None
        data["state"]["status"] = status
    return data


@app.get("/api/runs/{id}", response_model=Report)
async def report(req: Request, id: str) -> dict:
    return read(req, id)


@app.get("/api/runs/{id}/events")
async def events(req: Request, id: str):
    read(req, id)

    async def stream():
        last = None
        while True:
            data = json.dumps(read(req, id))
            if data != last:
                yield "data: " + data + "\n\n"
            else:
                yield ": alive\n\n"
            if id not in active:
                return
            last = data
            await asyncio.sleep(0.35)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class Decision(Schema):
    revision: str | None = Field(default=None, max_length=500)
    token: str
    approve: StrictBool
    skip: StrictBool = False


@app.post("/api/runs/{id}/decision")
async def decision(req: Request, id: str, d: Decision) -> dict:
    read(req, id)
    r = active.get(id)
    if not r or not r.pending or r.pending["token"] != d.token:
        raise HTTPException(409, "Approval expired")
    if d.revision is not None:
        if (
            d.approve
            or d.skip
            or r.pending["kind"] != "experiment"
            or r.state.get("mode") != "describe"
            or r.state.get("edits", 0) >= 3
        ):
            raise HTTPException(422, "This plan cannot be revised.")
        d.revision = clean_request(d.revision)
    if d.skip and (
        d.approve
        or r.pending["kind"] != "experiment"
        or not isinstance(r, Investigation)
    ):
        raise HTTPException(422, "Only an unapproved test can be skipped")
    if (
        d.approve
        and isinstance(r, Investigation)
        and not r.managed
        and not r.lab.online()
    ):
        raise HTTPException(
            409, "Connector expired. Stop and reconnect before starting again."
        )
    r.pending = None
    r.event("Human decision", approve=d.approve, skip=d.skip)
    r.answer.put_nowait(
        {"revision": d.revision}
        if d.revision is not None
        else "skip"
        if d.skip
        else d.approve
    )
    return {"accepted": True}


@app.post("/api/runs/{id}/stop")
async def stop(req: Request, id: str) -> dict:
    read(req, id)
    if id in active:
        t = active[id].task
        t.cancel()
        await asyncio.gather(t, return_exceptions=True)
    return read(req, id)


preview_lock = asyncio.Lock()
preview_cache = {}


@app.get("/api/preview")
async def preview() -> dict:
    from lab import Lab, labs

    async with preview_lock:
        if time.time() - preview_cache.get("time", 0) > 10:
            l = Lab()
            try:
                preview_cache.update(time=time.time(), metrics=await l.run())
            finally:
                labs.pop(l.key, None)
        return preview_cache


@app.get("/api/runs/{id}/experiments/{experiment}")
async def experiment_detail(req: Request, id: str, experiment: str) -> dict:
    for h in read(req, id)["state"]["history"]:
        if h["id"] == experiment:
            return h
    raise HTTPException(404)


@app.get("/api/runs/{id}/findings")
async def findings(req: Request, id: str) -> list[dict]:
    return [h["finding"] for h in read(req, id)["state"]["history"] if "finding" in h]


@app.get("/api/runs/{id}/verification")
async def verification(req: Request, id: str) -> dict:
    return read(req, id)["state"].get("verification", {})


resolve = install(app, meta, db, runs, active)

if os.path.isdir("dist"):
    app.mount("/", StaticFiles(directory="dist", html=True))

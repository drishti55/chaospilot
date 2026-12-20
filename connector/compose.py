"""Local operator policy and Compose adapter. No remote commands."""

import asyncio
import json
import os
import secrets
import subprocess
import time
import uuid
from datetime import UTC
from typing import Literal
from connector.bridge import StagingFault
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Probe(Strict):
    service: str
    url: str
    stall_status: int | None = Field(default=None, ge=100, le=599)
    stall_contains: str | None = None
    status: int = Field(default=200, ge=100, le=599)
    equals: dict = {}
    method: Literal["GET", "HEAD", "POST", "PUT", "PATCH"] = "GET"
    body: dict | list | None = None
    contains: str | None = None

    @model_validator(mode="after")
    def safe_body(self):
        if self.method in ("GET", "HEAD") and self.body is not None:
            raise ValueError("GET/HEAD cannot carry a body")
        if len(json.dumps(self.body)) > 65536:
            raise ValueError("Body too large")
        return self

    max_ms: int = Field(default=1000, ge=1, le=2000)
    kind: Literal["health", "business"] = "business"


class Policy(Strict):
    environment: Literal["staging"]
    project: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]+$")
    services: list[str] = Field(min_length=1, max_length=25)
    relay: str
    control: str
    target: str
    source: str | None = None
    probes: list[Probe] = Field(min_length=1, max_length=6)
    faults: list[StagingFault] = Field(min_length=1)
    log_services: list[str] = []
    config_context: dict[str, str] = {}

    @model_validator(mode="after")
    def validate_scope(self):
        scope = set(self.services)
        if (
            len(scope) != len(self.services)
            or self.target == self.relay
            or self.source in (self.relay, self.target)
        ):
            raise ValueError("Expected distinct staging services")
        if urlsplit(self.control).path or urlsplit(self.control).query:
            raise ValueError("Control must be a bare origin")
        if not any(x.service == (self.source or self.relay) for x in self.probes):
            raise ValueError("Probe the selected route")
        if (
            not {
                self.target,
                self.relay,
                *self.log_services,
                *(p.service for p in self.probes),
            }
            <= scope
        ):
            raise ValueError("Service outside local policy")
        if self.source and self.source not in scope:
            raise ValueError("Unauthorized caller")
        if any(
            (f in ("stall", "dependency") and not self.source)
            or (f == "disconnect" and self.source)
            for f in self.faults
        ):
            raise ValueError(
                "Use dependency for internal edges, disconnect for ingress"
            )
        if "intermittent" in self.faults and (
            self.source
            or len(self.probes) < 2
            or any(
                x.service != self.relay or x.method not in ("GET", "HEAD")
                for x in self.probes
            )
        ):
            raise ValueError(
                "Alternating interruptions need at least two read-only checks through the ingress relay"
            )
        for url in [self.control, *(p.url for p in self.probes)]:
            u = urlsplit(url)
            if (
                u.scheme != "http"
                or u.hostname != "127.0.0.1"
                or not u.port
                or u.username is not None
                or u.fragment
            ):
                raise ValueError("Only explicit loopback HTTP ports")
        return self


def docker(*args):
    return subprocess.check_output(
        ["docker", *args], timeout=12, text=True, stderr=subprocess.DEVNULL
    )


class Compose:
    def __init__(self, policy, manifest):
        self.p = policy
        self.manifest = manifest
        self.overlays = []
        self.lease = secrets.token_hex(16)

    def control(self, action):
        token = os.environ["RELAY_TOKEN"]
        r = httpx.post(
            self.p.control + "/" + action,
            headers={"Authorization": "Bearer " + token, "X-Lease": self.lease},
            timeout=2,
            trust_env=False,
        )
        r.raise_for_status()
        return r.json()

    def discover(self):
        p = self.p
        endpoint = docker(
            "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"
        ).strip()
        if not endpoint.startswith("unix://") or not os.getenv(
            "DOCKER_HOST", "unix://"
        ).startswith("unix://"):
            raise ValueError("Local Unix Docker context required")
        overlay_args = []
        for overlay in self.overlays:
            overlay_args.extend(["-f", overlay])
        config = json.loads(
            docker(
                "compose",
                "-p",
                p.project,
                "-f",
                self.manifest,
                *overlay_args,
                "config",
                "--format",
                "json",
            )
        )["services"]
        nodes = {}
        edges = []
        ports = {}
        for name in p.services:
            spec = config[name]
            if spec.get("labels", {}).get("chaospilot.environment") != "staging":
                raise ValueError("Missing manifest staging authorization")
            ids = docker(
                "ps",
                "-q",
                "--filter",
                "label=com.docker.compose.project=" + p.project,
                "--filter",
                "label=com.docker.compose.service=" + name,
            ).split()
            if len(ids) != 1:
                raise ValueError(f"Expected one running staging container for {name}")
            item = json.loads(docker("inspect", ids[0]))[0]
            if (
                item["Config"]["Labels"].get("chaospilot.environment") != "staging"
                or not item["State"]["Running"]
            ):
                raise ValueError("Missing runtime staging authorization")
            for key, bindings in item["NetworkSettings"]["Ports"].items():
                for b in bindings or []:
                    if name == p.relay and b["HostIp"] != "127.0.0.1":
                        raise ValueError("Relay ports must be loopback only")
                    if b["HostIp"] == "127.0.0.1" and key.endswith("/tcp"):
                        ports[int(b["HostPort"])] = (name, key)
            image = spec.get("image", "").split("/")[-1].split(":")[0].split("@")[0]
            nodes[name] = dict(
                component=image
                if image in {"postgres", "mysql", "mariadb", "mongo", "redis", "gitea"}
                else None,
                container=ids[0],
                health=item["State"].get("Health", {}).get("Status", "running"),
                healthcheck=bool(spec.get("healthcheck")),
                ports=[x["target"] for x in spec.get("ports", [])],
            )
            for dep in spec.get("depends_on", {}):
                if dep in p.services:
                    edges.append(dict(source=name, target=dep, kind="declared"))
        if ports.get(urlsplit(p.control).port) != (p.relay, "8081/tcp"):
            raise ValueError("Control must belong to the authorized relay")
        for probe in p.probes:
            owner, key = ports[urlsplit(probe.url).port]
            if owner != probe.service or (owner == p.relay and key != "8080/tcp"):
                raise ValueError("Probe port outside service scope")
        state = self.control("status")
        names = {p.target}
        for network in config[p.target].get("networks", {}).values():
            names.update((network or {}).get("aliases", []))
        if state["active"] or state["upstream"] not in names:
            raise ValueError("Busy relay or wrong upstream")
        if p.source:
            edges.append(dict(source=p.source, target=p.relay, kind="inferred"))
        return dict(
            nodes=nodes,
            edges=edges,
            relay=p.relay,
            target=p.target,
            probes=[
                dict(
                    service=x.service,
                    path=urlsplit(x.url).path,
                    kind=x.kind,
                    status=x.status,
                    stall_status=x.stall_status,
                    fields=list(x.equals),
                    method=x.method,
                    checks_text=x.contains is not None,
                    max_ms=x.max_ms,
                )
                for x in p.probes
            ],
        )

    def logs(self, topology, since):
        result = {}
        for name in self.p.log_services:
            raw = subprocess.run(
                [
                    "docker",
                    "logs",
                    "--since",
                    since,
                    "--tail",
                    "40",
                    topology["nodes"][name]["container"],
                ],
                capture_output=True,
                timeout=5,
                check=True,
            )
            result[name] = (raw.stdout + raw.stderr).decode(errors="replace")[-2000:]
        return result

    async def measure(self, topology, fault=None):
        from datetime import datetime

        since = datetime.now(UTC).isoformat()
        rows = []
        start = self.control("status")
        if start["active"]:
            raise RuntimeError("Relay busy")
        began = time.monotonic()
        try:
            if fault:
                if fault not in self.p.faults:
                    raise ValueError("Unauthorized fault")
                start = self.control(fault)
            async with httpx.AsyncClient(
                trust_env=False, follow_redirects=False, timeout=1.0
            ) as client:
                for index, probe in enumerate(self.p.probes):
                    stalled = fault == "stall" and probe.stall_status is not None
                    expected = probe.stall_status if stalled else probe.status
                    contains = probe.stall_contains if stalled else probe.contains
                    trace = uuid.uuid4().hex
                    t = time.monotonic()
                    row = dict(probe=index, trace=trace, status=None, correct=False)
                    try:
                        async with asyncio.timeout(1.1):
                            async with client.stream(
                                probe.method,
                                probe.url,
                                json=probe.body,
                                headers={
                                    "Connection": "close",
                                    "X-Request-ID": trace,
                                    "traceparent": f"00-{trace}-{secrets.token_hex(8)}-01",
                                    "Accept-Encoding": "identity",
                                },
                            ) as response:
                                row["status"] = response.status_code
                                data = bytearray()
                                async for chunk in response.aiter_bytes():
                                    data.extend(chunk)
                                    if len(data) > 262144:
                                        raise ValueError("Response too large")
                                body = json.loads(data) if probe.equals else {}
                                row["correct"] = (
                                    response.status_code == expected
                                    and (contains is None or contains.encode() in data)
                                    and all(
                                        isinstance(body, dict)
                                        and k in body
                                        and type(body[k]) == type(v)
                                        and body[k] == v
                                        for k, v in probe.equals.items()
                                    )
                                )
                    except (httpx.HTTPError, TimeoutError, ValueError) as exc:
                        row["error"] = type(exc).__name__
                    row["ms"] = round((time.monotonic() - t) * 1000, 2)
                    row["passed"] = row["correct"] and row["ms"] <= probe.max_ms
                    rows.append(row)
        finally:
            if fault == "stall":
                await asyncio.sleep(max(0, 2 - (time.monotonic() - began)))
            end = self.control("clear" if fault else "status")
        delta = end["connections"] - start["connections"]
        affected = end["affected"] - start["affected"]
        forwarded = end["forwarded"] - start["forwarded"]
        valid = delta > 0 and (
            affected == delta and time.monotonic() - began < 8
            if fault
            else forwarded > 0 and affected == 0
        )
        if fault == "intermittent":
            valid = (
                delta == len(rows)
                and affected == (delta + 1) // 2
                and forwarded == delta // 2
                and time.monotonic() - began < 8
            )
        if "stall" in self.p.faults:
            traffic = end["requests"] - start["requests"]
            blocked = end["stalled"] - start["stalled"]
            if fault == "stall":
                valid = blocked > 0 and time.monotonic() - began < 8
                await asyncio.sleep(1)
            elif not fault:
                valid = traffic > 0 and blocked == 0 and affected == 0
        return dict(
            stalled_chunks=end.get("stalled", 0) - start.get("stalled", 0),
            rows=rows,
            passed=sum(x["passed"] for x in rows),
            total=len(rows),
            connections=delta,
            affected=affected,
            forwarded=forwarded,
            valid=valid,
            logs=self.logs(topology, since),
        )

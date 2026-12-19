"""Generate local staging files without deploying infrastructure."""

import json
import sys
import shlex
from pathlib import Path
from .compose import docker, Policy


def main():
    manifest = Path(sys.argv[1]).resolve(strict=True)
    cfg = json.loads(
        docker("compose", "-f", str(manifest), "config", "--format", "json")
    )
    print("Services:", ", ".join(cfg["services"]))
    target = input("Dedicated staging service name: ")
    if target not in cfg["services"] or "pilot-relay" in cfg["services"]:
        raise ValueError("Unknown service or pilot-relay already exists")
    project = input("Staging project name: ")
    port = int(input("Internal HTTP port: "))
    if not 0 < port < 65536:
        raise ValueError("Invalid port")
    path = input("Safe GET path [/]: ") or "/"
    if not path.startswith("/"):
        raise ValueError("Expected a path")
    expected = input("Expected response substring (optional): ") or None
    budget = int(input("Latency budget in ms [250]: ") or "250")
    relay = Path(__file__).with_name("relay.py").resolve()
    policy = Policy(
        environment="staging",
        project=project,
        services=[target, "pilot-relay"],
        target=target,
        relay="pilot-relay",
        control="http://127.0.0.1:18981",
        faults=["latency", "disconnect"],
        probes=[
            dict(
                service="pilot-relay",
                url="http://127.0.0.1:18980" + path,
                contains=expected,
                max_ms=budget,
            )
        ],
    )
    labels = {"chaospilot.environment": "staging"}
    overlay = {
        "services": {
            target: {"labels": labels},
            "pilot-relay": dict(
                image="python:3.11-slim",
                labels=labels,
                command=["python", "/relay.py"],
                volumes=[f"{relay}:/relay.py:ro"],
                ports=["127.0.0.1:18980:8080", "127.0.0.1:18981:8081"],
                environment=dict(
                    UPSTREAM=f"{target}:{port}",
                    ENVIRONMENT="staging",
                    RELAY_TOKEN="${RELAY_TOKEN:?required}",
                ),
            ),
        }
    }
    for file, data in [
        ("pilot.override.yaml", overlay),
        ("staging.json", policy.model_dump()),
    ]:
        with open(file, "x") as f:
            json.dump(data, f, indent=2)
    print(
        "Review both files and the original manifest. Existing ports, mounts and dependencies remain active. Apply only to a dedicated staging deployment."
    )
    print(
        shlex.join(
            [
                "docker",
                "compose",
                "-p",
                project,
                "-f",
                str(manifest),
                "-f",
                str(Path("pilot.override.yaml").resolve()),
                "up",
                "-d",
                target,
                "pilot-relay",
            ]
        )
    )
    print(
        shlex.join(
            [
                "python",
                "-m",
                "connector",
                str(manifest),
                "staging.json",
                "--overlay",
                "pilot.override.yaml",
                "--ai",
            ]
        )
    )


if __name__ == "__main__":
    main()

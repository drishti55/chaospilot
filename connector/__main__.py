import argparse
import asyncio
import hashlib
import json
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from .compose import Compose, Policy
from .investigate import investigate


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("manifest")
    parser.add_argument("policy")
    parser.add_argument("--overlay", action="append", default=[])
    parser.add_argument("--repo")
    parser.add_argument("--source", action="append", default=[])
    parser.add_argument("--ai", action="store_true")
    parser.add_argument("--replay", type=Path)
    parser.add_argument(
        "--connect", help="Serve read-only dashboard jobs for this application URL"
    )
    parser.add_argument(
        "--share-paths",
        action="store_true",
        help="Share reviewed public probe paths with dashboard and model",
    )
    parser.add_argument("--publish", help="Dashboard application URL")
    parser.add_argument(
        "--also",
        action="append",
        default=[],
        help="Additional relay policy for this staging application",
    )
    args = parser.parse_args()
    if args.also and (not args.connect or len(args.also) > 5):
        parser.error("--also requires --connect and allows five additional policies")
    policy = Policy.model_validate_json(Path(args.policy).read_text())
    adapter = Compose(policy, args.manifest)
    adapter.overlays = args.overlay
    if args.connect:
        from .bridge import serve

        extra = [
            Compose(Policy.model_validate_json(Path(path).read_text()), args.manifest)
            for path in args.also
        ]
        for other in extra:
            other.overlays = args.overlay
        return await serve(adapter, args.connect, args.share_paths, extra)
    from .review import inspect_repo, patch

    if args.source and not (args.repo and args.ai):
        parser.error("--source needs --repo and --ai")
    sources = inspect_repo(args.repo, args.source) if args.source else {}
    context = {"sources": sources, "configuration": policy.config_context}
    if sources:
        print(json.dumps(sources, indent=2))
        if (
            input("Review for secrets. Type share to send these files to the model: ")
            != "share"
        ):
            return
    if any(p.method not in ("GET", "HEAD") for p in policy.probes):
        print(policy.model_dump_json(exclude={"config_context"}))
        if (
            input(
                "These requests may mutate staging data repeatedly. Type repeat to authorize: "
            )
            != "repeat"
        ):
            return
    fingerprint = hashlib.sha256(
        policy.model_dump_json(exclude={"config_context"}).encode()
    ).hexdigest()
    previous = json.loads(args.replay.read_text()) if args.replay else None
    if previous and (
        previous["scope"] != fingerprint or not previous.get("experiment")
    ):
        raise ValueError(
            "Replay requires the same local policy and an executed experiment"
        )
    print(policy.model_dump_json(indent=2, exclude={"config_context"}))
    if args.ai:
        print(
            "Model receives service metadata, paths, metrics and reviewed excerpts:",
            repr(policy.config_context),
        )
    if (
        input("Confirm dedicated staging network and workload. Type project name: ")
        != policy.project
    ):
        return

    def approve(plan):
        print(
            json.dumps(plan),
            "Target",
            policy.target,
            "ALL pooled and new client traffic through"
            if plan["fault"] == "stall"
            else "ALL new connections through",
            policy.relay,
            "up to 8s",
        )
        return input("Approve this one fault by typing its name: ") == plan["fault"]

    report = await investigate(
        adapter, policy.faults, approve, args.ai, previous, context
    )
    report.update(
        environment="staging",
        scope=fingerprint,
        project=policy.project,
        id=secrets.token_hex(12),
    )
    if previous:
        report.update(replay_of=previous["id"], prior=previous["experiment"]["rows"])
    if report.get("finding"):
        diff = patch(sources, report["finding"].pop("change", None))
        if diff:
            print(json.dumps(diff))
            if (
                input("Save untrusted proposal locally for review? Type save: ")
                == "save"
            ):
                with open("staging-" + report["id"] + ".patch", "x") as f:
                    f.write(diff)
        print(json.dumps(report["finding"], indent=2))
        report["recommendation_accepted"] = (
            input("Mark for manual review? Type review: ") == "review"
        )
    path = "staging-" + report["id"] + ".json"
    with os.fdopen(
        os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w"
    ) as f:
        json.dump(report, f, indent=2)
    print(report["verdict"], path, report["usage"], report["tools"])
    if args.publish:
        u = urlsplit(args.publish)
        if u.scheme != "https" and not (
            u.scheme == "http" and u.hostname == "127.0.0.1"
        ):
            raise ValueError("Use HTTPS or local loopback")
        if input("Review report including logs. Type publish to upload: ") == "publish":
            r = httpx.post(
                args.publish.rstrip("/") + "/reports",
                json=report,
                headers={
                    "X-Pilot": "1",
                    "Authorization": "Bearer " + os.environ["PILOT_TOKEN"],
                },
                trust_env=False,
            )
            r.raise_for_status()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (KeyboardInterrupt, EOFError):
        print("Stopped. Check the relay before rerunning.")
    except Exception as exc:
        raise SystemExit(
            f"{type(exc).__name__}. Check the policy, credentials, staging services and relay. Review any saved report before retrying."
        ) from None

"""Opt-in smoke check for disposable cpfixture1 and cpfixture2 only."""

import asyncio
from pathlib import Path

from .compose import Compose, Policy
from .investigate import investigate


async def check():
    for i in (1, 2):
        root = Path(__file__).parent / "examples"
        policy = Policy.model_validate_json((root / f"{i}.policy.json").read_text())
        assert policy.project == f"cpfixture{i}"
        adapter = Compose(policy, str(root / f"{i}.compose.yaml"))
        for fault in policy.faults:
            report = await investigate(
                adapter, [fault], lambda plan: plan["fault"] == fault
            )
            assert report["verdict"] == "Criteria violated", report
            assert report["recovery"]["passed"] == 2
            print(i, fault, report["experiment"]["rows"])
        replay = await investigate(
            adapter, [fault], lambda plan: plan["fault"] == fault, previous=report
        )
        assert replay["verdict"] == "No improvement"
        rejected = await investigate(adapter, [fault], lambda plan: False)
        assert (
            rejected["verdict"] == "Rejected"
            and not adapter.control("status")["active"]
        )
    adapter.control("latency")
    await asyncio.sleep(8.2)
    assert not adapter.control("status")["active"]
    return report


if __name__ == "__main__":
    asyncio.run(check())

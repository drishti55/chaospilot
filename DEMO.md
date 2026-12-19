# Four-minute face-cam demo

Keep your face visible from the first frame through the last. Pin the camera away from approval controls. Open the [workspace](https://chaospilot-production-b97cffab.up.railway.app), [Run.consume and MCP tools](engine.py), [recorded results](case-study/RESULTS.md) and [reviewed diff](case-study/proposal.patch) before recording. Keep a completed run in the same browser session as a backup. Hide secrets and notifications. Replace bracketed cues with the values on screen. The recording must last 2–5 minutes. Verify playback while signed out, with Drive sharing set to Anyone with the link, Viewer.

## 0:00–0:25 · Introduce yourself and click Try Interactive Demo

Hi, I’m Drishti, a final-year computer science student. Imagine checkout starts responding three times faster, but the payment still goes through after the customer sees an error. Would you ship that change?

I built ChaosPilot to help developers answer that question by testing a failure, reviewing the evidence and repeating the test after a change.

## 0:25–0:55 · Click Start Resilience Investigation and open an analyst event

This sandbox sends real HTTP requests through five services. The orders and payments are synthetic. You can try this without installing anything.

The timeline is updating as the investigation runs. Here’s the read tool the model picked, [tool name]. If I open the matching result, I can see [one actual field]. The model call also shows its timing and reported token usage.

## 0:55–1:25 · Show Competing hypotheses and approve the displayed experiment

The analyst proposed several explanations. This one predicts [brief prediction]. The backend ranks the tests using expected information, impact and uncertainty, with penalties for cost and risk. Those estimates can be wrong.

Here’s the actual fault, [name and intensity]. I’m approving this experiment once. I can stop the run here if I need to.

## 1:25–1:55 · Show Findings, then review the next gate

The investigator compares the baseline and the fault traces. This request shows [observed result]. If the evidence is weak, the graph can ask for another experiment.

Now the engineer is proposing [policy]. Here’s exactly what changes. I’ll approve that separately so the sandbox can replay the fault. On a customer system the connector leaves deployment to the operator.

## 1:55–2:30 · Show Run.consume and execute_approved_experiment in engine.py

Here’s a small piece of code I’d like to show you. This tool calls consume before it runs anything. The stored approval has to match both the action and the selected fault. Otherwise Python raises an error. Then it clears the grant, so the same permission can’t be reused.

I could have relied on the model prompt to ask for permission. I chose a backend check because a mistaken model response shouldn’t authorize an experiment.

## 2:30–3:00 · Return to Repair & verification

The verdict here is [verdict]. The main measurement changed from [before] to [after]. I also check successful orders and late charges because a better response time can hide a worse customer outcome.

In one recorded deadline test, P95 dropped from 335 to 113 milliseconds. All four orders failed and four payments completed late. I wouldn’t ship that deadline change alone.

## 3:00–3:40 · Switch to the recorded external results and patch

Here’s a separate staging investigation using Docker’s Flask and MongoDB example. We stalled a database connection for two seconds. All three original requests timed out at the observer.

I used AI to help write and review the repair. Its first suggestion limited how long the driver spent choosing a server. That missed a connection already waiting for a reply. After review, the approved patch also bounded socket waits and returned a clear 503.

We applied it only to a disposable copy. All three replays returned the expected error within 510 milliseconds, and five normal greetings stayed identical.

## 3:40–4:00 · Face camera

That’s a faster, clearer failure. The database was still unavailable. Separate timeouts can add up, so these trials don’t guarantee an 800 millisecond deadline. What I can defend is the original observation, the reviewed change and the result of testing it under the same conditions.

**If the run differs** — Approve each additional proposal only after reading it. If the provider is slow, show the live retry event and say “I’m switching to a completed run from this browser to show verification.” Use a second tab for History if the run is active. Stop the active run before switching reports. Never present a recorded result as live.

## Interview preparation for the checkout sandbox

| Likely question | Answer to defend | Code to open |
|---|---|---|
| What does the model actually control? | Each role chooses an allowlisted read tool and returns a typed decision. The analyst proposes tests, the investigator requests more evidence or diagnoses, and the engineer selects a policy. The graph ranks proposals and dispatches bounded writes. | [Run.ask and server](engine.py) |
| What makes the plan adaptive? | New measurements enter history. Weak evidence routes back to planning. Tried faults are removed. Confidence changes by 0.2 according to a metric threshold. A single successful experiment alone cannot demonstrate replanning. | [Run.graph](engine.py) |
| How do you stop a prompt injection from becoming an action? | Treat tool output as data. Only read functions are selectable. Validate arguments, check session ownership and consume a matching one-use grant inside the MCP action. Prompt instructions alone are insufficient. | [decision and stop](api.py), [Run.consume](engine.py) |
| Why measure duplicates and late charges separately? | A client timeout can leave the downstream payment running. A duplicate is an additional charge for the same ID. A late charge belongs to an order that never completed. A deadline may shorten waits while leaving a financial side effect in the synthetic ledger. | [Lab.handle and Lab.run](lab.py) |
| Who decides if the repair worked? | Deterministic code compares retries, duplicates or gateway P95, depending on the fault. It also considers recovery, errors and late charges. For example, the local deadline test lowered P95 from 343.21 to 98.15 ms but left four late charges. | [compare](engine.py) |

**Architecture follow-ups**

- **Why MCP in memory?** The SDK negotiates a session, lists tools and exchanges typed requests in process. It avoids exposing an extra public endpoint. It does not provide process-level isolation.
- **Why SSE?** The server sends progress in one direction. Approvals and cancellation are ordinary POST requests. The browser can reopen the stream and receive a current snapshot.
- **What survives a restart?** SQL stores reports. Live tasks, grants, counters and interrupt checkpoints are process-local. One replica is required. Interrupted runs cannot resume after a restart.
- **What would you change at scale?** Move work to isolated workers, persist checkpoints, centralize quotas, and use larger repeated samples with confidence intervals. Four requests cannot establish a production SLO.
- **What AI-generated code did you fix?** Explain the retry-counting error in [DEV_NOTES.md](DEV_NOTES.md). Reused order IDs made inferred counts unreliable. The order service now counts actual retries in the loop.

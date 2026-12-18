# ChaosPilot · Three-minute face-cam demo

Keep your camera in the top-right corner, clear of the approval controls. Open Overview in a fresh session. Keep a second tab with a completed, genuine report from this deployment if available. Close developer tools, account pages and terminals containing credentials.

**Before recording:** confirm Settings shows a configured model, the public investigation reaches both approvals, and the report reopens from History. If any check fails, use the fallback below. Replace bracketed prompts with what you actually see.

**Suggested face-cam example.** “All four checkouts succeeded both times, but the first run charged one order twice. Idempotency removed the extra charge. If I had monitored only HTTP success, I would have missed the bug.” Use this only with the duplicate scenario.

**Rehearsal example from production.** If showing the recorded latency result, say “The fault raised P95 from 23 to 336 milliseconds. A shorter deadline got it down to 108, but every checkout timed out and four payments still went through. I would not ship that change alone.” If your live run differs, read its actual results instead. The observed outage run reduced retries from 20 to 1 without restoring checkout availability.

## 0:00–0:20 · Face camera, then share Overview

“Hi, I’m Drishti. I built ChaosPilot to answer a question about checkout failures. If a payment service slows down, can we protect the order service without creating another problem, like charging a customer after their order fails?”

## 0:20–0:40 · Sample normal traffic and select Payment

“This sandbox has five services making real HTTP requests. The gateway sends checkout to Orders, which checks the user and inventory before payment. Solid edges show calls we observed. Here are four normal orders and the slowest part of this sample.”

Read the measured gateway P95. With four orders the nearest-rank P95 is the maximum.

## 0:40–1:05 · Start investigation and open the analyst trace

“Groq selected [read tool]. Here are its arguments and the result from the MCP server. The analyst proposed [two competing explanations]. ChaosPilot scores each candidate using estimated information gain, impact and uncertainty, then subtracts cost and risk. These scores are heuristics.”

Show the top two scores. Only describe a change of plan if another selection actually occurred.

## 1:05–1:30 · Review and approve one experiment

“The top test targets [service] with [fault]. The hypothesis predicts [expected effect]. My approval authorizes that one test, with four sequential orders and a seven-second workload cap. I can stop the investigation from here.”

Approve on screen. While it runs, show the timeline. Don't press Stop during the main recording.

## 1:30–1:55 · Inspect evidence

“[Metric] changed from [baseline] to [fault value]. This request ID ties together the gateway and downstream calls. The investigator concluded [finding]. The main uncertainty is [contradiction or limitation].”

If the graph requests more evidence, show which test it excluded and why. If timing is tight, switch to a previously completed real report and explicitly say so.

## 1:55–2:25 · Review the configuration diff

“The resilience engineer recommends [policy] because [reason]. Here is the exact setting that changes. My second approval applies that configuration in this sandbox and authorizes one replay. The model can’t run shell commands or change production systems.”

Show the changed fields and approve. Point to the replay tool in the timeline.

## 2:25–2:50 · Compare replay and recovery

“The same fault produced [before] before the change and [after] after it. The verifier returned [verdict]. The recovery probe [result]. I also check errors and late charges, because a faster response could still leave the customer worse off.”

Select the objective metric in the chart. Show any negative outcome even if latency improved.

## 2:50–3:00 · Return to face camera

“I can reopen the report or export its evidence. The important part is that the recommendation has to pass a measured replay before I trust it.”

**Fallback if AI is unavailable:** Show the public normal workload, then say “The hosted model is unavailable. I’ll explain a local measurement and distinguish it from live AI execution.” Use the README’s measured latency example. Do not present this fallback as a completed live investigation.

# Interview preparation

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

# ChaosPilot · Four-minute face-cam walkthrough

**Before recording** — Keep your camera visible in a corner. Open the [interactive demo](https://chaospilot-production-b97cffab.up.railway.app/?demo), [recorded checkout results](README.md#final-browser-check), [upstream route](https://github.com/docker/awesome-compose/blob/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/nginx-flask-mongo/flask/server.py#L9-L17), [baseline](case-study/baseline.json), [patch](case-study/proposal.patch) and [results](case-study/RESULTS.md) in separate tabs. Use the saved measurements throughout. The screen cues leave time for clicks and pauses.

## 0:00–0:25 · Face camera

Hi, I’m Drishti. If I showed you a checkout that responds three times faster, would you ship it? I’d want to know whether the order actually went through and whether the customer got charged.

That’s the question behind ChaosPilot. When a dependency fails, how do we tell whether a proposed fix actually helps?

## 0:25–0:55 · Share the interactive demo and open System topology

This is the checkout sandbox. The gateway calls the order service. It checks the user and inventory before it calls payments.

Those are real HTTP calls using synthetic orders. If payments slow down, how long should checkout wait?

## 0:55–1:30 · Switch to the recorded checkout table and point to the three columns

Here’s a completed investigation. We added a 320 millisecond delay to payments. The proposed repair shortened the order service’s deadline to 90 milliseconds. The experiment and the change each needed approval.

Response time dropped from 335 milliseconds to 113. All four checkouts failed, and all four payments still completed. The order service stopped waiting. The payment service kept working.

I wouldn’t ship that change on its own.

## 1:30–2:00 · Show the upstream repository and highlight todo()

Next I tried an app I didn’t write. I ran a pinned copy of Docker’s Flask and MongoDB example in staging.

This route checks MongoDB before it returns a greeting. If the check throws an exception, the handler returns a message saying the server isn’t available. There’s no error status here, so Flask would still send a 200.

## 2:00–2:35 · Show the baseline plan, then the experiment row

Before testing, I set a rule. If MongoDB stalls, the caller should get a clear 503 within 800 milliseconds. When the database is healthy, the original greeting must stay exactly the same.

Groq considered delaying a new connection. But this app reuses connections, so that test could miss the problem. It chose to stall traffic on the existing connection for two seconds.

LangGraph coordinated the steps. The connector ran the approved test through MCP tools. Here’s the actual result. The client gave up after about a second.

## 2:35–3:10 · Show the approved diff

Groq first suggested limiting how long the driver spends choosing a server. But what if the driver had already chosen one and was waiting for a reply?

After feedback, Groq generated this patch. It sets separate limits for selecting a server, connecting and waiting on the socket. It also returns a 503 when the database driver reports an error.

Once I had approval, I applied that exact patch only to the disposable copy.

## 3:10–3:45 · Show the replay table and normal controls

We kept the same fault, the same request and the same 800 millisecond limit. The original missed the deadline three times. After the patch, all three requests returned the expected 503. The slowest took 509 milliseconds.

All five normal checks returned the exact same greeting. Recovery was a little slower, so I’ve included that too.

The database was still unavailable. The caller just got a clear answer sooner.

## 3:45–4:00 · Return to face camera

Those timeout limits can add up, so three passes don’t guarantee a deadline. What I can show you is the original failure, the reviewed change and the evidence from replaying it. That’s ChaosPilot.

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

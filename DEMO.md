# ChaosPilot · Three-minute face-cam demo

Keep your camera clear of the approval panel. Start on [Overview](https://chaospilot-production-b97cffab.up.railway.app). The script follows the verified browser run. Use the values on your screen. Keep a completed investigation from your own session in History for longer provider delays.

## 0:00–0:20 · Face camera

“Hi, I’m Drishti. Would you ship a checkout change that cuts waiting time by two thirds? I almost would, until I looked at what happened to the payments. I built ChaosPilot to test changes like that before they reach customers.”

## 0:20–0:40 · Share Overview, click Sample normal traffic, then Start Resilience Investigation

“These five services make real HTTP calls inside a sandbox. The orders and payments are synthetic. Here’s the normal checkout path. I’ll start a fresh investigation so we can see what the system decides to test.”

## 0:40–1:05 · Open the analyst event and Competing hypotheses

“The timeline is updating live. Groq asked the MCP server which experiments were available. The analyst estimates what each test could teach us. The application ranks those estimates against cost and risk. I can inspect the decision and the tool result here.”

## 1:05–1:25 · Review the proposal and click Approve experiment

“This test adds 320 milliseconds to each payment. It’s limited to four orders and seven seconds of workload. I’m approving just that experiment. If I need to interrupt it, Stop clears the fault.”

## 1:25–1:55 · Show Findings and expand a request trace

“Watch this request ID. It connects what the gateway saw to the payment call underneath it. In this run, P95 went from about 38 milliseconds to 335. All four orders still completed. The order service was willing to wait 900 milliseconds, so that delay passed straight through to the customer.”

## 1:55–2:20 · Show the configuration change and click Approve repair

“The proposed fix is a much shorter deadline, 90 milliseconds. That needs a separate approval. Now ChaosPilot repeats the same delay with the new setting. Before we call this a success, I want to know two things. Did checkout finish, and did the customer get charged?”

## 2:20–2:50 · Open Repair & verification and compare P95 with late_charges

“P95 fell to 113 milliseconds. That looks great until you see zero successful checkouts and four late charges. The order service stopped waiting, but the payment service kept working. That’s why the verdict is only partially improved. I wouldn’t ship this deadline change by itself.”

## 2:50–3:00 · Show JSON and History, then face camera

“I can share the report and reopen the evidence. That’s the question ChaosPilot helps me answer. Did the change actually make checkout safer?”

### If the live run differs

- **Duplicate requests.** Compare duplicates and successful orders. In the verified replay, all four checkouts succeeded both times, but idempotency removed the extra charge.
- **Payment outage.** Compare retries and recovery. The earlier breaker test cut retries from 20 to one while checkout remained unavailable.
- **Provider delay or another test.** Show the actual retry or next proposal. If switching reports, say “I’ll open a completed run from this session to show the outcome.” A fresh browser cannot see another session’s history.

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

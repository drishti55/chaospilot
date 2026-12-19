# ChaosPilot

ChaosPilot helps developers test how a staging application handles dependency failures. An AI planner proposes a fault, a human approves it, and the connector measures the application's response. After a reviewed change, the same workload and acceptance criteria determine whether the repair helped.

[Application workspace](https://chaospilot-production-b97cffab.up.railway.app) · [Interactive checkout demo](https://chaospilot-production-b97cffab.up.railway.app/?demo) · [Four-minute walkthrough](DEMO.md) · [Compose connector guide](CONNECTOR.md)

## Try the agent without installing anything

1. Open the [workspace](https://chaospilot-production-b97cffab.up.railway.app) and choose **Try Interactive Demo**. No account or personal model key is needed. Keep the same browser session.
2. Select **Start Resilience Investigation**. On **Investigation**, expand a model event and its MCP result. Compare the hypotheses and review the selected target, enforced intensity and limits. AI predictions can be wrong.
3. Choose **Approve experiment** or **Reject**. Inspect **Findings**. The investigator can ask for another test. Review the proposed configuration and choose **Approve repair** to replay the same fault once.
4. Open **Repair & verification**. Compare completed orders and payment side effects alongside the primary metric. **Stop investigation** cancels an active run. **History** reopens reports for this browser.

![ChaosPilot workspace with separate hosted demo and staging paths](overview.png)

![Actual sandbox investigation with approval and live trace](investigation.png)

## How it works

```mermaid
flowchart TD
  UI[React and TypeScript] -->|Start, approve, stop| API[FastAPI]
  API -->|SSE snapshots| UI
  API --> G[LangGraph investigation]
  G <-->|LangChain tool calls| L[Groq]
  G --> M[In-process MCP server]
  M --> S[Isolated five-service HTTP sandbox]
  S --> V[Python metric comparison]
  V --> API
  API --> D[(SQLite or PostgreSQL)]
  C[Customer CLI with local approvals] --> R[Staging relay and Compose app]
  C -->|Reviewed reports only| API
```

The hosted path starts in [api.py](api.py). In [engine.py](engine.py), the analyst proposes competing tests, Python ranks them, the investigator weighs traces and the engineer recommends a predefined policy. Each role uses the same configured model and selects an allowed read tool. Python checks approvals and executes MCP writes. The graph can collect further evidence before proposing a repair. [lab.py](lab.py) owns simulated business state and actual HTTP traffic.

**Connect an Application** registers a separate staging workspace. Download the connector, run `python -m connector.setup /absolute/path/to/compose.yaml`, inspect the generated overlay and follow [the operator guide](CONNECTOR.md). The CLI uses the operator’s own key for optional AI analysis and local consent for execution. It sends no Docker socket access to the dashboard. The connector graph dispatches tools according to the selected fault. It can propose a local diff. A person reviews and deploys any repair separately.

## External case study — Flask and MongoDB

**Can the application tell its caller that MongoDB is unavailable within 800 ms?** We tested Docker’s [pinned Awesome Compose application](https://github.com/docker/awesome-compose/blob/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/nginx-flask-mongo/flask/server.py#L9-L17) in an isolated staging copy. The relay held traffic on an established MongoDB connection for two seconds. We required a 503 containing “Server not available” during the stall and the original 200 greeting when healthy.

| Measured outcome | Original | Approved repair |
|---|---:|---:|
| Correct 503 within 800 ms | 0/3 | **3/3** |
| Stalled request | Client timed out after ~1,003 ms | 503 in 503.54–509.22 ms |
| Normal checks with identical 200 body | 5/5 | 5/5 |
| Median normal latency | 1.57 ms | 1.76 ms |
| Median recovery latency | 4.58 ms | 7.86 ms |

Groq proposed the experiment and analyzed the evidence through a LangGraph workflow with MCP tools. Review caught two proposals that limited server selection alone. The [approved patch](case-study/proposal.patch) also bounded connection and socket waits, caught PyMongo errors and returned HTTP 503. We applied it only to the disposable copy. The replays used the original policy without asking the model to judge its own repair.

The repair improved **graceful failure** in these three trials. Database service remained unavailable during the stall. The client timeout obscures the original server completion time, and the separate 500 ms limits can accumulate. These trials establish no universal 800 ms guarantee.

[Full results and replay traces](case-study/RESULTS.md) · [Experiment setup and AI review history](case-study/README.md) · [Original baseline](case-study/baseline.json) · [Acceptance criteria](case-study/policy.json)

## What the demo measures

In a recorded checkout run, shortening the deadline reduced gateway P95 from 335.13 to 113.19 ms. All four orders failed and four simulated payments completed late. The verdict was partially improved. A faster error was not a successful checkout. New runs can select other faults.

In a signed-out browser run, Groq selected a duplicate-request experiment. The timeline received 18 SSE updates and eight MCP results. Six successful model calls reported 8,195 tokens. Both approvals succeeded once, and replaying either decision returned HTTP 409. A separate cancellation cleared the pending action and fault.

## Other staging observations

| Application | Baseline / fault / recovery (ms) | Observation |
|---|---|---|
| [Docker Flask example](https://github.com/docker/awesome-compose/tree/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/flask) | 2.77 / 357.95 / 3.96 | A 350 ms ingress delay explained the missed 250 ms budget. An unchanged replay took 356.09 ms. No source repair was justified. |
| ParcelFlow tracking | 14.40 / 361.10 / 7.22 | Carrier delay exceeded 30 ms. Shipment PF-1048 and Northline were correct. |
| DeskOps ticket lookup | 3.72 / 362.45 / 3.77 | SLA delay exceeded 20 ms. Ticket 1 still returned Incident response. |

ParcelFlow and DeskOps were separate AI-assisted evaluation apps. Each received a 350 ms internal delay. Their illustrative budgets were four times the largest of five normal reads, rounded up to 10 ms. Each window used one GET. The results show a budget miss, not a verified application defect or repair.

## Engineering decisions

| Problem | Choice and alternative | Evidence and trade-off |
|---|---|---|
| Which fault is worth testing? | Let the model propose hypotheses instead of always following a script. Python ranks the candidates. | See Competing hypotheses. Scores are heuristic and no superiority over rules has been established. |
| Can the agent judge its own repair? | Compare metrics in Python instead of relying on model prose. | Late payments expose a downside that latency alone hides. Rules only see collected metrics. |
| How do pauses and replanning work? | LangGraph interrupts and conditional edges instead of nested callbacks. | Approvals and follow-up tests are visible. Active checkpoints are process-local. |
| Why MCP? | Discover typed tools over an in-memory client/server session instead of custom direct calls. | Execution traces show arguments and results. More plumbing, no process isolation. |
| Why three roles? | Separate planning, diagnosis and repair schemas instead of one broad prompt. | Role-specific events make failures easier to locate. Extra calls cost time and tokens. |
| Who can change state? | Human gates and single-use grants instead of automatic writes. | Replay of an approval returns 409. An operator must be present. |
| Why a local connector? | Local allowlists and loopback probes instead of remote Docker control. | Real dependency traffic, with setup overhead and trusted local Docker privileges. |
| Why staging only? | Dedicated relay routes instead of injecting into production. | Limits exposure but cannot establish production behavior. Labels are operator attestations. |
| Why review patches? | Show a diff instead of executing generated code. | The initial MongoDB proposal limited selection alone and missed pooled sockets. Review takes time. |
| Why keep the lab? | A hosted reproducible workflow alongside customer onboarding. | Reviewers need no infrastructure. Four sequential orders cannot establish a production SLO. |
| Why FastAPI and SSE? | Async handlers and one-way updates with ordinary POST controls instead of a WebSocket protocol. | Inspect the events response. These are changing report snapshots, not token deltas. |

## Run locally

Use Python 3.11 and Node 22 or 24. From this directory run

```sh
cp -n .env.example .env
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npm run build
.venv/bin/python -m uvicorn api:app --port 8090
```

Open http://127.0.0.1:8090/?demo and choose **Sample normal traffic**. This runs four HTTP orders with a ten-second preview cache. For investigations, set MODEL_KEY to a Groq key in .env and restart. No secrets go in frontend code. Missing keys disable investigations with an explicit error.

Use SQLite by default or set DATABASE_URL for PostgreSQL. The hosted service uses one worker. For local Compose set POSTGRES_PASSWORD in the private .env and run `docker compose up --build`. Keep keys, reports and connector tokens out of Git.

## Verification and limits

Run `.venv/bin/python -m pytest -q test_app.py` for the existing scripted graph, HTTP, permission and session checks. They require loopback sockets. Use `npm run build` to type-check and bundle. For a live check try the hosted steps above, inspect a result and stop a second run.

The demo permits three experiments, twenty model requests and ten minutes including approval waits. Quotas, provider failures and browser session loss can interrupt work. Saved reports are history, not cross-session model memory. The dashboard is not an enterprise identity system. Review staging logs before sharing. Instruction isolation and tool restrictions reduce prompt-injection risk but cannot guarantee correct model advice.

## AI-assisted development

AI assisted with implementation, review, debugging, test design and documentation. One generated retry calculation inferred attempts by matching order IDs. Duplicate requests reuse IDs, so two rows could match one payment and produce a negative retry count. The corrected [Lab.handle](lab.py) increments a counter only when another attempt begins. The [existing tests](test_app.py) check the counter under outages and intermittent failures. Another correction in [Run.ask](engine.py) returns each tool result as a ToolMessage tied to the original call ID instead of passing it as a new user instruction.

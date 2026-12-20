# ChaosPilot

ChaosPilot helps developers test how a staging application handles dependency failures. An AI planner proposes a fault, a human approves it, and the connector measures the application's response. After a reviewed change, the same workload and acceptance criteria determine whether the repair helped.

[Application workspace](https://chaospilot-production-b97cffab.up.railway.app) · [Four-minute walkthrough](DEMO.md) · [Compose connector guide](CONNECTOR.md)

## Try the agent without installing anything

1. Open the workspace in a fresh browser session. Select **ParcelFlow**, a managed testing environment adapted from the staging tracking app. No Docker installation, account or personal model key is required.
2. In **Test planner**, choose a goal. Leave the guided selection empty for one recommendation or select permitted tests. **Custom order** keeps your chosen sequence. Previous findings are optional and off by default.
3. Start the investigation. Review the normal checks, predictions and scope. Approve, skip or reject each test separately. **Technical details** contains the model and MCP activity.
4. Compare the three measurement windows. If offered, approve the temporary cache separately and inspect the same-fault replay. Reopen saved reports under **History**. See [the connector guide](CONNECTOR.md) for local Gitea.


## How it works

```mermaid
flowchart TD
  UI[React and TypeScript] -->|Start, approve, stop| API[FastAPI]
  API -->|SSE snapshots| UI
  API --> G[LangGraph investigation]
  G <-->|LangChain tool calls| L[Groq]
  G --> M[In-process MCP server]
  M --> S[Managed ParcelFlow HTTP services]
  S --> V[Python metric comparison]
  V --> API
  API --> D[(SQLite or PostgreSQL)]
  C[Outbound connector] --> R[Staging relay and Compose app]
  C <-->|Poll, acknowledge, return measurements| API
  M --> B[Restricted job queue]
  API --> B
```

[Workspace.tsx](Workspace.tsx) starts a session-bound run in [api.py](api.py). [Investigation.graph](investigation.py) measures a baseline and requests structured hypotheses from Groq. Python ranks them by information gain, impact and uncertainty minus cost and risk. The investigator reviews actual evidence. [Run.decide](engine.py) limits model-selected reads. Separate human decisions authorize the experiment and any supported change.

[ParcelFlow](parcel.py) uses three loopback HTTP services in the Railway process. Each run has separate fault and cache state. This is logical isolation within a shared process. No privileged Docker access is required.

For Compose, select **Connect an application** and follow the [connector guide](CONNECTOR.md). The [worker](connector/bridge.py) polls [the broker](bridge.py) outbound for bounded probes against a locally approved route. Browser mode uses the hosted model. Engineers review and deploy changes independently before replay. The standalone CLI also supports local source inspection.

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

## Signed-out Railway verification

Run `a629462c79b70fbe7b090e29` produced nine SSE updates, four successful model responses and six MCP results. Both approvals rejected duplicate submissions with HTTP 409. The report reopened after reload and a separate cancellation cleared its pending action.

| Tracking condition | HTTP responses | Duration (ms) |
|---|---|---|
| Healthy | 200, 200 | 48.70, 91.08 |
| Carrier unavailable | 502, 502 | 48.76, 91.52 |
| Recovery | 200, 200 | 89.60, 48.47 |
| Same outage with approved cache | 200, 200 | 51.44, 47.77 |

Both replay reads passed the shipment, state, ETA and 200 ms checks while the direct carrier probe returned 503. The 30-second cache can serve stale estimates. Cold reads remain exposed and two warm lookups cannot establish a production SLO.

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
| Which fault is worth testing? | Let the model propose hypotheses instead of always following a script. Python ranks the candidates. | See Compare AI predictions. Scores are heuristic and no superiority over rules has been established. |
| Can the agent judge its own repair? | Compare metrics in Python instead of relying on model prose. | A quick 502 still fails tracking. Rules only see collected metrics. |
| How do pauses and replanning work? | LangGraph interrupts and conditional edges instead of nested callbacks. | Approvals and follow-up tests are visible. Active checkpoints are process-local. |
| Why MCP? | Discover typed tools over an in-memory client/server session instead of custom direct calls. | Execution traces show arguments and results. More plumbing, no process isolation. |
| Why separate roles? | Separate planning and finding schemas instead of one broad prompt. | Role-specific events make failures easier to locate. Extra calls cost time and tokens. |
| Who can change state? | Human gates and single-use grants instead of automatic writes. | Replay of an approval returns 409. An operator must be present. |
| Why a local connector? | Local allowlists and loopback probes instead of remote Docker control. | Real dependency traffic, with setup overhead and trusted local Docker privileges. |
| Why staging only? | Dedicated relay routes instead of injecting into production. | Limits exposure but cannot establish production behavior. Labels are operator attestations. |
| Why review patches? | Show a diff instead of executing generated code. | The initial MongoDB proposal limited selection alone and missed pooled sockets. Review takes time. |
| Why keep the lab? | A hosted reproducible workflow alongside customer onboarding. | Reviewers need no infrastructure. Shared hosting limits isolation. |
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

Open http://127.0.0.1:8090/. For investigations, set MODEL_KEY to a Groq key in .env and restart. No secrets go in frontend code. Missing keys disable investigations with an explicit error.

Use SQLite by default or set DATABASE_URL for PostgreSQL. The hosted service uses one worker. For local Compose set POSTGRES_PASSWORD in the private .env and run `docker compose up --build`. Keep keys, reports and connector tokens out of Git.

## Verification and limits

Run `.venv/bin/python -m pytest -q test_app.py` for the existing scripted graph, HTTP, permission and session checks. They require loopback sockets. Use `npm run build` to type-check and bundle. For a live check try the hosted steps above, inspect a result and stop a second run.

The queue permits at most three distinct tests, the largest compatible Compose policy. Each has a fresh baseline and its own single-use approval. A run retains the ten-minute and twenty-model-request caps. Managed cache replay requires another approval and resets before the next test. Inconclusive fault evidence or unsuccessful recovery halts the queue. Inspect staging and start a new run after resolving the issue. Quotas, provider failures and browser session loss can interrupt work. When enabled the planner retrieves up to three findings from the last three completed reports through MCP for the same browser session, application, objective and connector policy. It receives a short prior finding, fault, outcome and available repair verdict as untrusted hints. A fresh baseline and new approvals are required. A different session cookie has separate history. The dashboard is not an enterprise identity system. Review staging logs before sharing. The planner treats retrieved text as untrusted data. The backend restricts model calls to allowed reads and validates structured responses before use. Write tools require scoped authorization. Credential-pattern checks cover recognizable formats only. Embedded instructions can still influence model advice, so review the evidence before approving any action.

## AI-assisted development

AI assisted with implementation, review, debugging, test design and documentation. One generated retry calculation inferred attempts by matching order IDs. Duplicate requests reuse IDs, so two rows could match one payment and produce a negative retry count. The corrected [Lab.handle](lab.py) increments a counter only when another attempt begins. The [existing tests](test_app.py) check the counter under outages and intermittent failures. Another correction in [Run.ask](engine.py) returns each tool result as a ToolMessage tied to the original call ID instead of passing it as a new user instruction.

## Adaptive staging investigations

The [Gitea profiles](CONNECTOR.md#expanded-gitea-investigations) separate incoming traffic tests from PostgreSQL tests. Guided queues reconsider the remaining selection after each fresh baseline using measured results from the same run. The memory switch controls prior reports independently. A suggested follow-up opens a new plan only when the connected policy still matches. Suggested coverage outside that policy requires operator setup.

## How a connected staging investigation works

The staging workflow uses three tool-using roles on one configured model. LangGraph runs them in sequence. A quick check ends after the baseline. A replay reuses the original plan.

| Role | Work | Output |
| --- | --- | --- |
| Service analyst | Reviews the authorized inventory and normal checks once per new investigation | Service questions and one missing check. Python drops unknown services, duplicates and the relay. |
| System analyst | Compares allowed scenarios using the objective, service review, fresh measurements and optional prior findings | Ranked hypotheses. Python scores gain + impact + uncertainty − cost − risk and respects custom ordering. |
| Failure investigator | Compares normal, disrupted and recovery readings after each approved experiment | Likely cause, uncertainty, repair options and an optional follow-up |

Each role first selects a read-only MCP tool, then returns a schema-validated result. A successful one-test path normally takes six model responses. Open AI activity to see actual calls. Technical details includes tool events. A model response alone never grants permission to inject a fault. The graph pauses for approval, consumes a matching one-use grant and sends the bounded job to an outbound staging worker. The worker checks local policy. Recovery is measured separately. Changes to a customer app require manual review and deployment, followed by a replay. Only the managed parcel example supports the temporary cache change.

### Getting more coverage

Use Applications to check a single HTTPS page from your browser. Publish the displayed verification code and allow cross-origin access to the file and page. A HEAD response measures reachability only. This check stays in the browser.

For staging, download the connector and run setup in a fresh directory. Select up to six safe GET paths. Include a feature and a comparison check, such as repository search and app version. Setup can include already staging-labelled direct Compose dependencies on the map with explicit selection. They are visible for suggestions only. Each fault target needs its own approved relay configuration. Share paths and component types only after reviewing them with the connector's optional --share-paths flag. Without it the hosted service receives less context. A connected Quick check runs the approved read-only workload once without model calls or fault injection.

The map covers reported services and links. No automatic discovery of hidden endpoints, load generation, process restarts, resource exhaustion, or production writes are provided.

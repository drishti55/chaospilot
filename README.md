# ChaosPilot

ChaosPilot helps developers test how an application behaves when a dependency slows down or stops responding. A user describes a failure scenario, reviews the proposed experiment and decides whether to run it. ChaosPilot compares the same checks before, during and after the disruption so the team can see which features failed and whether they recovered.

[Open ChaosPilot on Railway](https://chaospilot-production-b97cffab.up.railway.app) · [Demo walkthrough](DEMO.md) · [Staging connector setup](CONNECTOR.md) · [Flask and MongoDB case study](case-study/RESULTS.md)

## Try the hosted demo

1. Open the workspace and select **ParcelFlow**. This managed demo runs without local Docker. AI planning requires a configured model key. If the workspace has no key, add a Groq key in **Settings**.
2. Open **Test planner**, choose a goal and select **AI-guided**. Leave the test selection empty for a recommendation or choose specific faults.
3. Review the proposed scope in **Investigations**. Approve, skip or reject the experiment. Open **AI activity** to inspect the model calls.
4. Open **Findings and fixes** and compare the responses across all three measurement windows. If a temporary cache is offered, approve it separately to replay the same outage. Saved reports are available in **History**.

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

Open [the local dashboard](http://127.0.0.1:8090). The backend serves the built frontend. Run `npm run build` again after editing the frontend.

| Setting | Purpose |
|---|---|
| `MODEL_KEY` or `GROQ_API_KEY` | Server-side Groq key for AI investigations. Set it in your private `.env` and restart the server. |
| `MODEL` | Defaults to `openai/gpt-oss-120b`. |
| `DATABASE_URL` | Defaults to local SQLite in `pilot.db`. A PostgreSQL URL enables PostgreSQL storage through SQLAlchemy and psycopg. |
| `POSTGRES_PASSWORD` | Required for the Docker Compose installation below. Choose a URL-safe password. |

**Docker alternative.** To run the dashboard and PostgreSQL together, copy `.env.example` to `.env`, set `POSTGRES_PASSWORD` and run `docker compose up --build` from the repository root. Both installation methods use port 8090, so run only one at a time. The Compose stack hosts ChaosPilot itself. A separate staging application is required for external fault testing.

Keep API keys, connector tokens, local databases and private reports out of Git.

## Connect a staging application

Use a disposable test deployment with sample data. The [connector guide](CONNECTOR.md) includes a bundled Gitea example and instructions for adding your own Docker Compose project.

1. In **Applications → Add application**, register the application once. Save the connector token and application ID from the dashboard you intend to use. Local and Railway registrations are separate.
2. On the staging host, configure a relay and policy for each route. Start the outbound connector using the same application ID and token. Add policies with `--also` as shown in [multi-route setup](CONNECTOR.md#one-registration-for-multiple-routes). Keep the terminal open.
3. In **Test planner**, choose **Whole application** or individual routes. Run **Quick check** to establish a read-only baseline without an AI call or disruption.
4. Choose **Failure test → Custom test** and describe a scenario. For a Nextcloud deployment with PostgreSQL and Redis routes, try the following request.

> Delay PostgreSQL connections, then block new Redis connections in a separate experiment. Check which operations fail and whether they recover.

Each experiment requires its own approval. A service visible on the map can receive a fault only if the operator configured a matching relay and policy. The external Nextcloud lab is separate from this repository.

## Architecture and implementation

```mermaid
flowchart TD
  UI[React and TypeScript workspace] -->|Start, approve, edit or stop| API[FastAPI]
  API -->|Server-sent events| UI
  API --> DB[(SQLite or PostgreSQL)]
  API --> G[LangGraph investigation]
  G <-->|LangChain structured calls| AI[Groq inference]
  G --> M[In-process MCP tools]
  M --> P[Managed ParcelFlow services]
  M --> B[Staging job broker]
  C[Local connector] <-->|Outbound polling and results| B
  C --> R[Configured relay and Compose services]
```

The [React workspace](Workspace.tsx) uses Vite and TypeScript. [Evidence.tsx](Evidence.tsx) renders the React Flow service map and measurement comparisons. [FastAPI](api.py) accepts commands, streams investigation snapshots and stores reports through SQLAlchemy. [ParcelFlow](parcel.py) runs three loopback HTTP services in the dashboard process. For external deployments the [connector](connector/bridge.py) polls the [broker](bridge.py), checks the local policy and returns measurements. The hosted dashboard does not need access to the staging Docker socket.

### How the four AI roles work together

[Investigation.graph](investigation.py) coordinates four roles using conditional transitions and shared state. The roles use one configured model with different instructions and Pydantic output schemas. A run invokes the roles appropriate to its mode.

| Stage | Role | What the next stage receives |
|---|---|---|
| Understand | Service Analyst | Reviews the reported services and baseline readings. Returns questions about user-facing features and a possible gap in coverage. |
| Plan a custom request | Test Interpreter | Maps the request to allowed route and fault pairs. Reports unsupported requests for review. |
| Plan guided or ordered tests | System Analyst | Proposes hypotheses. Python scores the candidates using gain, impact, uncertainty, cost and risk. Custom order preserves the user's sequence. |
| Analyse | Failure Investigator | Uses baseline, fault and recovery readings to explain likely causes, uncertainties and possible fixes. |

The two planning rows are alternative paths. A quick check ends after baseline collection. A replay uses the original fault and requires the original staging policy. Optional history supplies prior findings as hints. Each new experiment still needs fresh measurements and approval.

### Code walkthrough — one approval, one experiment

1. In [investigation.py](investigation.py), `gate()` calls LangGraph's `interrupt()` with the proposal. The workflow pauses while the user reviews it.
2. [api.py](api.py) checks the pending decision token. [engine.py](engine.py) resumes the graph with the answer. An edit returns to planning, a rejection skips execution and approval creates a single-use grant.
3. The MCP tool `test_dependency()` consumes the grant and checks the fault against the active route. The connector checks its local allowlist and verifies the deployment before execution.
4. After cleanup the workflow measures recovery. Python compares the results against the configured assertions and timing budgets. `finish()` retains the route with the evidence and halts the queue if the experiment is invalid or recovery fails.

## Key decisions, alternatives and trade-offs

| Decision | Alternative considered | Why this choice and what it costs |
|---|---|---|
| LangGraph with conditional transitions | A linear chain of model calls | Approval, edits and recovery checks have explicit paths. State management is more complex and active checkpoints are process-local. |
| Typed MCP tools and separate AI roles | One broad prompt with direct function calls | Each role has a constrained task and observable tool calls. Additional requests increase latency and token use. In-process MCP provides no process isolation. |
| Python evaluates measurements | Ask the model to decide whether a test passed | A fast HTTP 502 still fails a check expecting 200. Deterministic rules are reproducible but miss anything the probes do not assert. |
| Sequential faults with separate approvals | Run multiple faults concurrently | Each result can be linked to one disruption and recovery can be checked before proceeding. Larger test plans take longer and require an operator. |
| Outbound staging connector | Give the hosted dashboard remote Docker access | Operators control the permitted routes locally. Each deployment requires relay setup and a trusted connector host. |
| Server-sent events and HTTP commands | Bidirectional WebSockets | The UI needs a stream of reports and occasional decisions. The simpler protocol sends repeated snapshots and does not stream individual model tokens. |

## Verification

Run these commands from the repository root. The Python tests need permission to open loopback sockets.

```sh
.venv/bin/python -m pytest -q test_app.py
npm run build
```

[The test suite](test_app.py) covers approval handling, browser session isolation, HTTP behaviour, multi-route ordering and recovery stops. The frontend build runs TypeScript checks before bundling. The recorded experiments below provide separate evidence from staging services.

## Known limitations

- One connector can advertise up to six policies with up to three permitted faults each. **Whole application** covers those routes and their configured probes. It cannot establish that every endpoint or user journey works.
- Browser-controlled staging checks use GET or HEAD. A connection fault may miss an existing pooled connection. Response budgets are scoring thresholds. A successful response alone does not establish data integrity.
- Active workflow checkpoints, connector leases and pending approvals live in one server process. Restarting it can interrupt a run. Stored reports require persistent database storage. Browser cookies separate workspaces and losing a cookie can prevent access to earlier reports.
- Model quotas, the model-call budget and connector expiry can interrupt planning. Review generated advice against measurements. External repairs require manual review and deployment. Only the managed demo supports the temporary cache change.
- The hosted demo shares a process across runs. Use dedicated staging deployments for experiments that could interrupt other users.

## AI assistance during development

I used AI assistance for implementation, debugging, test design and documentation. One example was the retry counter in [lab.py](lab.py). The generated logic inferred retries by matching order IDs. Duplicate requests can reuse the same ID, so two order records could match a single payment and produce a negative retry count.

The fix moved the counter into the payment attempt loop in `Lab.handle()`. It increments only when an additional attempt begins. The `test_http` cases in [test_app.py](test_app.py) check retry counts during outages and intermittent failures.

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

## Recorded Railway demo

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

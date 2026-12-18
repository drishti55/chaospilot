# ChaosPilot

[Open the Railway demo](https://chaospilot-production-b97cffab.up.railway.app) · [Public repository](https://github.com/drishti55/chaospilot)

Discover failures. Diagnose causes. Verify improvements.

[Three-minute face-cam script and interview guide](DEMO.md)

## Production verification · 19 December 2026

**Live Groq investigation completed on Railway.** The provider is Groq, serving openai/gpt-oss-120b. The smoke client used a new browser-style session, read SSE events, then sent separate approvals for the bounded experiment and the proposed policy. No fixture or model substitution was used. The public demo uses the server's key.

| Production check | Observed result |
|---|---|
| Health and discovery | HTTP 200 and five services. Four normal orders completed. |
| Live tool selection | The analyst selected inspect_configuration. The investigator and engineer selected get_traces. Three further structured calls submitted Plan, Diagnosis and Repair. |
| Selection | Latency scored 1.55, HTTP errors 1.50 and duplicates 1.20. The latency run completed in 35.98 s with automated approval clicks. |
| Streaming and observability | 24 SSE snapshots. Six successful model calls reported 8,839 total tokens. One HTTP 400 and two 429s were recorded and recovered. |
| PostgreSQL | The service used the Railway PostgreSQL connection. After deployment a completed investigation's full state and all 35 events matched the saved report. |
| Cancellation | An independent session could not approve. A reused approval returned 409. Stop during active HTTP 500 injection returned Cancelled with no remaining fault. Four subsequent normal preview orders succeeded. |
| Deployment | The application was deployed from GitHub main. Push-triggered deployment is tracked separately from manual releases. |

### Latest production run · e036fba

Groq ranked duplicate checkout (1.40) above latency (1.35). The analyst called list_experiments, the investigator called get_traces, and the engineer called inspect_configuration. The engineer selected idempotency. Replay eliminated the duplicate charge (1 → 0), with four of four successful orders in each phase. Gateway P95 was 14.84 ms at baseline, 20.21 ms during duplication and 18.43 ms after repair. Recovery took 6.91 ms. The verifier returned **Improved**. The run streamed 18 updates over 38.48 seconds. Six successful responses reported 9,292 tokens. Two HTTP 400 and two HTTP 429 responses recovered within the call budget.

**Adaptive follow-up check.** Separately, I resumed the graph locally at the observation boundary with real production HTTP 500 traces, excluding the earlier model conclusions. All four orders had failed despite 20 retries. The live Groq investigator requested traces. The graph flagged an evidence gap, the analyst inspected available tests and selected intermittent payment failures to learn whether retries ever rescue orders. The graph paused for approval. This was a live-model replay of recorded evidence, not a second fault within the hosted duplicate run.

### Earlier production latency run

| Gateway metric | Normal | Payment delay | Same delay after deadline change |
|---|---:|---:|---:|
| P95 latency | 23.05 ms | 336.09 ms | 107.73 ms |
| Successful orders | 4/4 | 4/4 | 0/4 |
| Late charges | 0 | 0 | 4 |

**Partially improved.** The 320 ms payment delay originally fit inside the 900 ms timeout. The 90 ms policy shortened waits but left four late charges. The generated recommendation confused the proposed deadline with the starting value. The measured configuration diff is authoritative. The agent input now explicitly separates the current settings from proposed changes.

A separate HTTP 500 experiment cut retries from 20 to 1 with a circuit breaker. All four orders still failed under sustained outage and recovery took 586.12 ms. The verdict applies to retry amplification only. The original text misplaced the injection at Order. Per-service response counts and explicit injection targets were subsequently added to the investigator input.

The assignment checklist below separates local test results from production evidence.

A checkout can return quickly and still charge the customer after a timeout. ChaosPilot measures both gateway outcomes and synthetic payment side effects, then replays an approved fault to test a proposed policy.

![Local dashboard with a measured normal workload](overview.png)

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

Open http://127.0.0.1:8090 and choose **Sample normal traffic**. This runs four HTTP orders with a ten-second preview cache. For investigations, set MODEL_KEY to a Groq key in .env and restart. No secrets go in frontend code. Missing keys disable investigations with an explicit error.

| Variable | Use |
|---|---|
| MODEL_KEY | Server-side Groq key. GROQ_API_KEY is accepted as a fallback. |
| MODEL_URL, MODEL | Default Groq OpenAI-compatible endpoint and openai/gpt-oss-120b. Alternative endpoints need required function calls and parallel_tool_calls=false. |
| DATABASE_URL | Defaults to SQLite. Use postgresql+psycopg:// with a managed database for deployment. |
| POSTGRES_PASSWORD | URL-safe local Compose password |
| SECURE_COOKIE | 1 on public HTTPS, 0 locally |
| PORT | Docker HTTP port, default 8090 |

For Compose, set POSTGRES_PASSWORD in .env and run `docker compose up --build`. Stop a local server occupying the same port first.

## Design

```mermaid
flowchart TD
  UI[React + TypeScript] <-->|REST and SSE| API[FastAPI]
  API --> DB[(PostgreSQL or SQLite)]
  API --> G[LangGraph]
  G <--> L[LangChain + Groq]
  G --> C[MCP client]
  C <-->|in-memory MCP session| M[FastMCP server]
  M --> Gateway
  Gateway --> Order
  Order --> User
  Order --> Inventory
  Order --> Payment
```

Vite builds the Tailwind, Lucide, React Flow and Recharts dashboard. One FastAPI process serves it and five loopback ASGI servers on ephemeral ports. Separate containers would improve isolation but complicate a small hosted demo. Actual HTTP requests, service manifests and OpenAPI drive discovery and measurements. A random routing key partitions each lab's configuration, ledger and request traces.

1. Survey the registry and collect a clean baseline. The **system analyst** chooses an MCP read tool and supplies competing Pydantic candidates. The graph ranks untested faults by heuristic gain + impact + uncertainty − cost − risk. Uncertainty is 1 − |2p − 1|. Estimates are heuristic, not calibrated probabilities.
2. A LangGraph interrupt pauses for approval. The API checks the session and single-use interrupt token. The MCP action independently consumes the approved fault grant. Faults cover latency, HTTP 500, outage, alternating 503s, duplicate checkout and response timeout. Timeout uses a stalled response, not a TCP handshake failure.
3. The **failure investigator** selects a read tool and compares correlated rows. A rise in retries or duplicate effects, or a P95 increase above 100 ms, raises the tested hypothesis confidence by 0.2. Otherwise it drops by 0.2. Untested alternatives stay open. Weak evidence routes back to planning. No positive score ends the run.
4. The **resilience engineer** inspects evidence and chooses a bounded policy. A second approval permits configuration changes and one equivalent replay. Policies include deadlines with controlled rejection, bounded retries with exponential backoff, a circuit breaker and sequential idempotency. The lab restores prior settings on exit.
5. Deterministic verification compares the selected objective, errors, duplicate effects, late charges and the first normal recovery probe. A reduction over 20% can qualify as improved. Additional failures or late charges limit that verdict to partial. Missing recovery, increased duplicates or objective deterioration above 10% trigger regression when there was an initial signal. Four samples illustrate behavior and cannot establish production percentiles.

The MCP server runs per investigation through the Python SDK's connected client/server session. Only read tools are model-selectable. The graph dispatches write tools after validation. Model-visible input uses bounded synthetic records and treats retrieved text as untrusted. No shell, external target, Docker socket, or arbitrary code path is available.

## Operations

GET /health, /api/system and /api/preview expose liveness, discovery and a sample. POST /api/runs starts an investigation. GET /api/runs returns session history. GET /api/runs/{id} is the JSON export. Append /events for SSE, /experiments/{experiment}, /findings or /verification for details. POST /decision with token and approve, or /stop, under that run. Writes require X-Pilot set to 1 and the browser session. Reset cancels an active lab or clears the current view. History remains.

The investigation ID doubles as a trace ID. Execution traces record model tools, arguments, usage when supplied, elapsed times, decision summaries, approval events, MCP results and failures. SQLAlchemy initializes one table with indexed owner and JSON reports containing nested hypotheses, experiments, observations, approvals, findings, policies, verification and events. This simplifies export at the cost of rewriting snapshots and limited SQL analytics.

Limits per run are 3 experiments, 20 model requests, 24 graph steps per invocation and 10 minutes including approvals. Each workload is sequential, capped at 7 seconds. One active run per browser, three globally. Hourly start caps are 6 per session, 8 per client address and 30 globally. Limits and interrupt checkpoints are process-local. Use one worker and one replica. Restarted runs are marked interrupted. Session cookies are bearer credentials, with no login or cross-device recovery.

## Public deployment

Use a Railway project with a PostgreSQL service and a Dockerfile web service. From an authenticated Railway CLI in this directory, link to the intended project, then deploy to the web service.

```sh
railway link
railway up --service chaospilot
```

Name the web service chaospilot. Before deployment set DATABASE_URL from the PostgreSQL service's private connection string, MODEL_KEY from the provider, and SECURE_COOKIE=1. Keep one replica, set the health path to /health and generate an HTTPS domain. Serve both UI and API at that origin. No cross-origin access is needed. Keep streaming unbuffered and configure an appropriate proxy timeout. Set a provider spending cap and verify forwarded client IP handling before sharing.

Check `curl -fsS "$PUBLIC_URL/health"` and open a fresh browser. Verify discovery, streaming, approvals, replay and JSON download. The hosted application passed health, browser asset, discovery, session history and normal workload checks. The first public preview completed four orders with an 11.14 ms P95. The production image and PostgreSQL have passed local checks. Reviewers use the server's model key. Never place it in a Vite variable or commit .env. See [Railway deployment configuration](https://docs.railway.com/config-as-code/reference) and [Groq API fields](https://console.groq.com/docs/api-reference).

## Verification and interview guide

Run `.venv/bin/python -m pytest -q` and `npm run build`. Tests bind loopback sockets. Scripted model outputs exist only in tests. Live runs require Groq credentials on the server.

| Local measurement | Before | After | Outcome |
|---|---:|---:|---|
| Duplicate effects, sequential idempotency | 1 | 0 | Improved |
| Outage retries, breaker | 20 | 1 | Improved |
| HTTP 500 retries, backoff | 20 | 4 | Improved |
| Latency P95, deadline | 343.21 ms | 98.15 ms | Partial, four late payments |
| Timeout P95, deadline | 908.65 ms | 98.53 ms | Partial, four late payments |

The duplicate run used browser controls and test-only model choices. Other rows came from direct HTTP lab and verifier checks. Results vary by machine.

### Submission checklist

The local production image built successfully. Both Compose services passed health checks. The app stored measured JSON in PostgreSQL, read it back using a new connection and removed the isolated check record. The container preview completed 4/4 orders with a 7.4 ms P95. All 11 tests passed. The production frontend builds with a large JavaScript bundle warning.

| Nebula9 requirement | Evidence and remaining check |
|---|---|
| A · Model-selected tools | Three live Groq roles selected MCP reads and returned typed decisions. |
| B · MCP | Real SDK client and server exchanged calls. Unauthorized execution, repair and replay failed. |
| C · Orchestration | LangGraph interrupted and resumed for each approval. In a test, 20 retries triggered a scripted request for more evidence. The graph excluded the outage and selected duplicate checkout next. Live Groq also selected intermittent failure after the recorded production outage, as detailed above. |
| D · Structured output | Pydantic validates hypotheses, decisions, measurements and policies. Invalid policies fail closed. |
| E · Observability | Run IDs link MCP arguments, results, failures and timings. The model adapter logs latency and usage metadata when returned. The production run above captured provider token counts, call durations, errors and retries. |
| F · Guardrails | An instruction-like service argument failed validation. Authorization grants, allowlists and resource limits remain enforced outside prompts. Model resistance to adversarial text has not been evaluated live. |
| G · Frontend | React, TypeScript, Tailwind, React Flow, Recharts and Lucide passed the production build. |
| H · Streaming and cancellation | Public SSE delivered both gates. A separate production stop cleared an active fault. |
| I · Transparency | Timeline exposes decisions and measured traces. JSON download worked in Chrome. |
| J · Approval | Live experiment and repair gates, isolation and stale-token rejection passed. Explicit rejection was checked locally. |
| K · Usability | Chrome visited all nine populated pages at 1366 and 360 px with test decisions. All nine empty views passed against Docker at 390 px. |
| Public deployment | railway.toml selects the Dockerfile, one replica and /health. Public app, PostgreSQL report persistence and live replay verified. Automatic deployment remains pending. |

### Three-minute demo script

Use a live configured deployment. Wait for evidence before describing a result.

| Time | Show and say |
|---|---|
| 0:00–0:30 | Sample normal traffic and select Payment. “The dotted connections come from service declarations. Solid connections came from actual checkout requests.” |
| 0:30–1:00 | Start an investigation. Open the analyst call and candidate list. “The model estimates impact and information gain. The graph penalizes cost and risk and excludes completed tests.” |
| 1:00–1:30 | Read the chosen fault and limits. Approve it. “This permission applies once to this experiment in my sandbox.” |
| 1:30–2:00 | Open a finding and its request IDs. Compare baseline and fault measurements. If another experiment is proposed, explain which uncertainty remains and review its separate approval. |
| 2:00–2:35 | Inspect the policy diff and approve it if justified. “The verifier replays the same workload and probes normal recovery. Faster errors can still leave a payment side effect.” |
| 2:35–3:00 | Read the actual verdict and supporting numbers. Show the trace, export JSON and reopen the report in History. If evidence is insufficient, show why the graph stopped. |

### Five code sections to explain

1. [Lab.handle and Lab.run](lab.py) implement service calls, retry counting, payment side effects and cleanup.
2. [Run.ask and server](engine.py) connect LangChain decisions to MCP reads and enforce one-use action grants.
3. [Run.graph](engine.py) ranks candidates, checkpoints approvals and routes insufficient evidence back to planning.
4. [compare](engine.py) scores replay against the objective and accounts for late charges and recovery.
5. [start, events, decision and stop](api.py) isolate sessions, stream reports and cancel live work.

Limitations include single-process checkpoints, sequential replay, small samples and a stalled-response timeout simulation. A2A and retrieval are outside this implementation.

AI assisted with implementation, debugging, testing and documentation. See [DEV_NOTES.md](DEV_NOTES.md) for a real correction.

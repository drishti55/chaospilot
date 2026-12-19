# Guided installation for a staging operator

Register at the Applications page and download the connector zip. Keep the tab open until you copy the token. Run these commands in Bash on the Docker host. Use a dedicated disposable staging project, a trusted manifest and a fresh directory. Python 3.11+, Docker Compose and Git for optional source review are required.

```bash
unzip chaospilot.zip -d chaospilot
cd chaospilot
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
read -rsp 'Paste workspace token: ' PILOT_TOKEN; echo; export PILOT_TOKEN
read -rsp 'Paste your Groq key: ' GROQ_API_KEY; echo; export GROQ_API_KEY
export RELAY_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(40))')"
python -m connector.setup /absolute/path/to/compose.yaml
```

Choose the service name, staging project, internal HTTP port, GET path, optional expected text and latency budget. Keep the terminal and secret available during testing. Inspect staging.json and pilot.override.yaml before running the generated Compose command. It can recreate the target and start dependencies. Existing ports, mounts and credentials remain in effect. Never point this at production. The wizard uses the default network and loopback ports 18980 and 18981. Custom networks require manual relay configuration.

Copy the command shown in the workspace, substitute the same manifest path, then confirm your project and each proposed fault. Inspect the local report before publication. Click Refresh history. For local-only use omit --publish and for the deterministic first fault omit --ai. Remove the standalone relay and restore your original staging configuration through your normal deployment process when done.

## Optional source review and verification

Append `--repo /path/to/local/git/checkout --source app/main.py --source config.yaml`. Up to five explicitly selected tracked files of 12 KB each are supported. Current working tree contents, including local edits, are shown before sharing. Decline if they contain secrets. Only Python function names and lines are checked against parsed definitions. Model prose may still be wrong. No shell, repository write, GitHub or Docker control is granted to the model.

For a matching unique replacement, the connector can save a proposed local diff on consent. Inspect it manually. No patch is applied or submitted. If you independently approve and deploy a change to staging, rerun the same invocation with `--replay staging-ORIGINAL_ID.json`. Keep the same policy, review the new source if applicable and approve the same fault again. Compare each assertion in Evidence. A replay does not establish causality.

Probes support GET, HEAD, POST, PUT and PATCH. For example, a read-only search operation can use the following object inside probes.

```json
{"service":"pilot-relay","url":"http://127.0.0.1:18980/search","method":"POST","body":{"query":"lamp"},"status":200,"equals":{"available":true},"contains":"lamp","max_ms":250}
```

All assertions must pass. Use repeatable, safe test data. Non-GET/HEAD probes require additional approval because they run multiple times, including during recovery. The connector cannot undo application writes.

# Investigate an existing Compose deployment

The browser owns registration and evidence review. The local operator owns discovery, the test definition, approvals and execution. The server has no Docker credentials, command channel or ability to trigger a run. The existing synthetic lab lives at `/?demo`.

## Run locally

Use Python 3.11+, Docker with Compose v2 or later on a local Unix socket, and a current Node installation. In the repository, activate a virtual environment and run the following.

```sh
python -m pip install -r requirements.txt
npm ci
npm run build
python -m uvicorn api:app --host 127.0.0.1 --port 8090
```

Visit http://127.0.0.1:8090 and register a staging application. Save its write-only token in PILOT_TOKEN using a secret manager or hidden terminal input. The workspace is tied to the current browser cookie. Use the same browser for history. The token only authorizes uploads to that application. Use a private deployment with trusted operators. There are no organization accounts, token rotation or audit-grade report signatures.

## Try two disposable deployments

In a second terminal with the same Python environment, generate a dedicated secret. Use unused project names cpfixture1 and cpfixture2 and free ports 18710/11 and 18720/21. Do not run the smoke check against customer applications.

```sh
export RELAY_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(40))')"
docker compose -f connector/examples/1.compose.yaml up -d
docker compose -f connector/examples/2.compose.yaml up -d
python -m connector.check
```

The smoke check preauthorizes only these disposable fixtures. The first routes the test client through a relay into a catalog. The second routes a frontend through a relay into a cache. Its health endpoint bypasses the cache. The check executes real traffic, verifies cleanup, tests rejection and repeats a latency scenario. The examples use JSON syntax, which Compose accepts as YAML. FIXTURE_IMAGE can override the Python image.

Run an interactive investigation with the exact application URL shown by the dashboard. Omit the publish flag to work entirely locally.

```sh
python -m connector connector/examples/2.compose.yaml connector/examples/2.policy.json --publish http://127.0.0.1:8090/api/apps/APP_ID
```

Confirm the project and type the proposed fault name to approve once. Review the local staging-*.json file before typing publish. Refresh history. Remove only these disposable projects after use.

```sh
docker compose -f connector/examples/1.compose.yaml down
docker compose -f connector/examples/2.compose.yaml down
```

## Adapt your staging application

1. Use an isolated staging copy with test data, no production routes or credentials, and no unrelated traffic. Trust and inspect the local manifest before passing it to Docker Compose. The connector reads the resolved configuration locally. Never submit untrusted Compose files.
2. Add the label `chaospilot.environment: staging` to each authorized service and to the relay. Apply the changes through your normal staging deployment process. The connector checks the manifest and container labels, project name, single running container per authorized service and loopback port mappings. Labels are operator attestations. They cannot prove network isolation.
3. Copy the relay definition from either fixture. Mount connector/relay.py read-only, adjust the mount path, set UPSTREAM to the exact target service name and internal TCP port, and give this relay its own random RELAY_TOKEN. Keep the admin port 8081 published exclusively on 127.0.0.1 and isolate the relay network. Do not share it across tenants. The relay holds no Docker socket.
4. For ingress, publish relay port 8080 on loopback and probe it. For a dependency, configure just the selected caller to use relay:8080 instead of its normal dependency address. Probe the caller's loopback port. The staging operator must put the relay in the traffic path. Remove the route when retiring the connector.
5. Copy the matching policy JSON outside the repository. Set project, services, relay, control origin, target, optional source, faults and probes. Supply one to six safe, idempotent HTTP probes. Each probe checks status, optional exact top-level JSON fields and a millisecond budget. Each has a hard 1.1 second deadline and a 256 KiB response limit. No redirects, or authentication flows. Keep secrets out of paths and queries. Set log_services to an empty list unless authorized to read and disclose those logs.
6. Run the connector from the repository using your manifest and policy. The default selects the first allowed fault. Add --ai only after reviewing the data-sharing scope. The connector reads GROQ_API_KEY from the process environment, with optional MODEL and MODEL_URL overrides. It does not load the dashboard's .env. The model receives topology, probe paths, metrics, trace IDs and any manually reviewed source or configuration excerpts in the optional config_context string map. Raw logs and response bodies are excluded from model prompts. Model output is untrusted advice. An invalid plan stops execution. A passing test can lead to one more separately approved experiment.
7. Review the finding and linked trace. Manually review and deploy any approved change through your normal staging process. The connector never writes application code or config. Run again with `--replay staging-ORIGINAL_ID.json` using a trusted original report and identical policy. A new approval is required. The replay compares per-probe correctness and budget compliance with the previous fault window. A healthy recovery alone does not count as a repair. Changes outside the policy and natural variance can confound comparisons.

## Evidence and operational limits

- Each run measures baseline, fault and recovery with the same probes. W3C traceparent and X-Request-ID are sent for correlation with existing instrumentation. These are client measurements, not a distributed tracing backend. Optional Docker log tails may contain secrets. Review before publication. Reports are stored locally with owner-only permissions and uploaded only on consent. The dashboard lists the latest 30 per app.
- Declared edges come from depends_on. A configured caller is inferred. Observed relay traffic requires an actual upstream connection. Relay counters measure the whole route and cannot attribute an individual caller. A failed baseline, missing traffic or expired experiment yields inconclusive evidence. Long-lived pooled connections may bypass faults.
- Latency delays establishment of new upstream connections by 350 ms. Disconnect and dependency close new inbound connections on the selected route. Existing connections remain untouched. No containers are killed. The connector clears faults in finally and the relay independently stops admitting faults after eight seconds. In-flight delays can finish afterward. Relay failure itself disrupts its route. Use a dedicated temporary route and restore the original routing manually if the relay fails.
- The CLI runs with the operator's Docker privileges. Its Docker calls use fixed argument lists for local inspection and logs. Protect the host and credentials. A stolen relay token permits repeated faults on its route. The model has no Docker or shell channel. The dashboard accepts operator-provided evidence and does not attest its integrity.

## Opt-in pooled dependency stall

For dedicated staging routes with a named source, the optional stall fault holds all client-to-upstream traffic including existing pooled connections for the workload window (minimum two seconds, eight-second relay lease). It requires a matching updated relay. Only use it on isolated read-only workloads. Held writes might execute after a caller times out. The optional stall_status and stall_contains fields set a separate failure-response contract. Other criteria still apply. LISTEN_PORT can override the relay data port for internal dependencies. See the repository's case-study directory.

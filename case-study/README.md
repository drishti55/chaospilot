# When a warm MongoDB connection stops responding

[Final results and measured recovery](RESULTS.md) · [Approved staging patch](proposal.patch)

## Upstream and scope

Docker [Awesome Compose, nginx-flask-mongo](https://github.com/docker/awesome-compose/tree/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/nginx-flask-mongo) at commit `2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959` is an independent teaching application. This is a staging resilience test against a stated availability contract. It makes no claim that the upstream project promised that contract.

[server.py lines 9–17](https://github.com/docker/awesome-compose/blob/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/nginx-flask-mongo/flask/server.py#L9-L17) constructs a MongoClient without an explicit application deadline. In todo(), a synchronous admin command must complete before the healthy greeting is returned. A bare exception handler returns a plain failure string, which Flask would serve with status 200. The measured stalled request timed out at the observer. We did not observe the eventual upstream HTTP status on that request.

The untouched file SHA-256 was `f730d6ce15416e096f46bb1f06ae7db96893ee8ddd18b68dad03a042540c386e`. A separate copy retained upstream Flask 3.1.3 and PyMongo 4.20.1. The [overlay](overlay.yaml) excludes the nginx frontend and binds Flask to host loopback. The Mongo hostname on the isolated client network points to the relay. Only the relay connects to MongoDB via its database alias on the storage network. No real customer data was involved.

## Predefined acceptance criteria

- Normal and recovery GET / must return 200 with the MongoDB greeting within 800 ms. Additional controls check the complete greeting, including the trailing newline.
- During a two-second interruption, the same GET must return 503 containing Server not available within 800 ms. This measures graceful failure. A 503 does not deliver normal service.
- The connector holds client-to-database bytes on existing and new sockets. It releases them on cleanup and independently expires the fault after eight seconds if the connector disappears. The probes use a one-second HTTP read timeout within a 1.1-second overall deadline. Timeout measurements are censored client waits. Recovery is sampled one second after clearing the fault.
- The alternative 350 ms new-connection delay can miss a pooled socket. The route was prewarmed. All three Groq plans selected the stall. Relay chunk counts include background traffic and cannot identify individual MongoDB commands.

## Investigation and model review

The local harness called the existing LangGraph investigate function with a grant restricted to the two listed faults on this disposable stack. The graph made four real in-memory MCP calls per run, in order, discover_services, workload, execute_approved_experiment and workload. Groq served openai/gpt-oss-120b. The model proposed the experiment and finding while Python performed measurements. See the JSON files for structured model outputs, trace IDs, measurements and usage.

| Run | Plan + finding tokens | Normal / stall / recovery (ms) | Review |
|---|---:|---|---|
| [Initial](initial.json) | 1,601 + 2,809 | 2.81 / timeout 1,002.61 / 6.22 | [Selection timeout only](initial.patch) leaves established sockets uncovered. |
| [Second](second.json) | 1,814 + 2,948 | 4.31 / timeout 1,002.41 / 3.77 | [Narrower catch](second.patch) still limits only selection. |
| [Final baseline](baseline.json) | 1,717 + 3,091 | 3.43 / timeout 1,002.51 / 4.58 | [Third draft](third.patch) adds socket and connection limits but drops the greeting newline. |

The planner considered a stall, new-connection latency and an already unhealthy backend. Normal requests argued against the last explanation. The first model prediction of an on-time 503 was contradicted. After two inadequate drafts the reviewer supplied PyMongo-specific timeout guidance in [policy.json](policy.json). The final [Groq review](review.json) consumed another 3,207 tokens through LangChain and restored the original response bytes. This was assisted refinement. The model's rationale overstates the guarantee. Separate 500 ms phase limits can accumulate and do not impose a single 800 ms endpoint deadline.

[Reviewable proposal](proposal.patch) SHA-256 `1cd76d44145b88e63a26f6da0215019d72335ca04c4d2766506a208c17864564`. The operator approved this version for the disposable copy only. The normal controls are in [normal-before.json](normal-before.json).

## Reproduce on a dedicated staging host

Use the ChaosPilot repository root with its Python environment activated. Keep a clean checkout separate from the disposable copy. Use free ports 18941 and 18942 and a fresh project named cpindependent. The upstream Flask debugger is enabled. Keep this stack isolated.

```bash
export WORK="$(mktemp -d)"
git clone --filter=blob:none --sparse https://github.com/docker/awesome-compose.git "$WORK/upstream"
git -C "$WORK/upstream" sparse-checkout set nginx-flask-mongo
git -C "$WORK/upstream" checkout 2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959
cp -R "$WORK/upstream/nginx-flask-mongo" "$WORK/app"
export RELAY_FILE="$PWD/connector/relay.py"
export RELAY_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(40))')"
stack=(docker compose -p cpindependent -f "$WORK/app/compose.yaml" -f "$PWD/case-study/overlay.yaml")
"${stack[@]}" up -d --build
curl --max-time 3 http://127.0.0.1:18941/
run=(python -m connector "$WORK/app/compose.yaml" case-study/policy.json --overlay case-study/overlay.yaml)
"${run[@]}" --ai --repo "$WORK/upstream" --source nginx-flask-mongo/flask/server.py
```

Set GROQ_API_KEY privately before the AI call. Review the selected files and approve each staging fault locally. The model can choose differently. For a deterministic first-fault run omit the AI and source flags. Replay your own CLI report with the same policy using `"${run[@]}" --replay staging-ORIGINAL_ID.json`. The checked-in JSON files are graph traces, not CLI envelopes. Apply a reviewed diff only with explicit human approval and only in the disposable copy. To remove this disposable project and its anonymous test data run `"${stack[@]}" down -v`.

Image digests observed during the run were mongo@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c and python@sha256:9d944bbbe74e157fd2489f44c5217fdf29c5edde90a11f1a99626570ae0ce193. Mutable tags and build dependencies may change. These are sequential local probes with no load, authentication or write transactions. A healthy greeting checks this application's actual read path only.

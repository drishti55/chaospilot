# An explicit failure within budget on a stalled MongoDB connection

**The approved patch improved graceful failure in three isolated replays.** Each request under fault returned HTTP 503 containing “Server not available” within the original 800 ms budget. None served the normal greeting during the outage. This is evidence of timely error reporting, not continued successful database service.

[Original source, hypotheses, rejected drafts, AI traces, network layout and reproduction instructions](README.md) · [Approved diff](proposal.patch) · [Policy](policy.json)

After explicit human approval, the operator checked the diff hash, compared the staging source with the pristine upstream file and applied only the approved diff using git apply -p2 inside the disposable app copy. The upstream checkout stayed clean. Its source SHA-256 matched the original after replay. The unchanged Compose project was restarted with the patched file mounted. No changes were made to the original application repository or production during this replay.

The published replay files omit local container IDs. Request trace IDs and measurements are retained for comparison.

## Measurements

Each row used one normal GET, one GET during a two-second pooled-connection stall and one recovery GET. Times are milliseconds. The initial experiments were live Groq investigations. The three replays loaded the same final baseline plan through LangGraph, used the same four MCP calls and did not ask the model to replan or judge success.

| Evidence | Healthy 200 | During fault | Recovery 200 |
|---|---:|---:|---:|
| [Original 1](initial.json) | 2.81 | Read timeout 1002.61 | 6.22 |
| [Original 2](second.json) | 4.31 | Read timeout 1002.41 | 3.77 |
| [Original 3](baseline.json) | 3.43 | Read timeout 1002.51 | 4.58 |
| [Replay 1](after1.json) | 2.87 | 503 in 504.88 | 7.86 |
| [Replay 2](after2.json) | 2.22 | 503 in 509.22 | 5.99 |
| [Replay 3](after3.json) | 2.16 | 503 in 503.54 | 15.15 |

The observed stall contract pass count rose from 0/3 to 3/3. The smallest remaining margin was 290.78 ms. Original requests timed out on the client, so exact original server completion times and a percentage speedup are unknown. Each replay recorded at least one stalled data chunk. The same workload and acceptance criteria applied throughout, although model review feedback evolved during baseline investigation.

Five extra [before](normal-before.json) and five [after](normal-after.json) controls all returned 200 with byte-identical greeting and final newline. Median normal latency moved from 1.57 to 1.76 ms. Median recovery latency moved from 4.58 to 7.86 ms and the maximum from 6.22 to 15.15 ms. No correctness or budget regression was observed. The sample cannot distinguish scheduling noise from a reconnect cost.

## Limits and operational decision

The warm-socket fault primarily exercises a read timeout. Connection establishment, server selection and socket timeouts each have separate 500 ms limits. Sequential waits or retries could still exceed 800 ms. A slow cold connection, failover, concurrent load and writes were not tested. No hard end-to-end deadline or general availability claim follows. The disposable stack and its database volume were removed. No production rollout is implied.

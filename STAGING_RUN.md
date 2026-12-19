# External staging investigation

On 19 December 2026 the generic connector ran against [Docker Awesome Compose Flask](https://github.com/docker/awesome-compose/tree/2fee7d3e736cd8a6576bdbc8ac8b85508b5f5959/flask) in a disposable Compose project. The upstream image was built from its original Dockerfile. An additional Compose file supplied staging labels, a loopback binding and the TCP relay. No upstream source changes were made.

The operator harness authorized only latency and disconnect on this isolated project. It called the connector graph directly with the tracked public file flask/app/app.py. Groq served openai/gpt-oss-120b. The plan used 893 tokens and the finding used 2072. The four MCP calls were discover_services, workload, execute_approved_experiment and workload.

| Window | GET via relay | Result |
|---|---:|---|
| Baseline | 2.77 ms | Pass |
| 350 ms injected delay | 357.95 ms | Budget exceeded |
| Recovery | 3.96 ms | Pass |
| Unchanged CLI replay | 356.09 ms | No improvement |

The GET body contained Hello World! and returned 200 during injection. The direct HEAD probe took 5.87 ms during injection. The model cited hello at line 5. The delay occurred before the upstream connection. There was no evidence of a handler defect and no justified source patch. Retrying a successful response would not resolve this latency budget violation.

The CLI replay used the same policy and a fresh approval. The original report ID was 46b733af6ba50faca6b07c8f and the replay ID was cb35f6596a17dd44923101bc. Raw reports stay outside Git. Each window used one request per probe. These observations cannot establish a production latency distribution or prove a successful repair.

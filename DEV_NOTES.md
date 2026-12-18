# AI-assisted development notes

The first generated retry calculation subtracted an inferred number of initial calls from total payment attempts. It scanned order rows for a payment with the same order ID. I spotted a flaw during review. Replayed requests intentionally reuse IDs. After deduplication two order rows can match a single payment, making the inferred retry count negative.

I replaced the inference with a counter in the order service's retry loop. It increments only when another payment attempt begins. The outage test now checks 20 real retries across four orders. The intermittent test checks four retries. The duplicate replay test independently checks side effects.

A separate verification issue arose in the browser smoke test. The text “Approval required” appeared in both the decision panel and the event log. The check now locates the specific approval button by role. The next run completed both approval gates and confirmed Stop on a second investigation.

## Final integration pass

The generated metrics view read s.history.length before the first investigation existed. The populated browser check missed this because every report includes a history array. I changed the empty case to use a zero count and opened all nine pages against a fresh browser session on the Compose application. Chrome reported no page errors.

The initial agent sent MCP results as a new human message. I changed the adapter to preserve the assistant tool call and return a ToolMessage with its call ID. The Groq request disables parallel calls because the decision loop accepts one call per step. The graph tests use scripted decisions, so a live provider check is still needed.

I also changed rate limiting to check all applicable quotas before incrementing any counter. Previously a rejected session could use up another visitor's shared budget.

## Railway deployment

Railway deployed the GitHub main branch with a PostgreSQL service and secure cookies. A fresh public HTTP session fetched the production JavaScript, discovered all five services, read its empty history and completed four synthetic orders. The preview uses no model calls. This check does not establish live Groq execution.

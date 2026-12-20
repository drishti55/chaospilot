# Four-minute face-cam demo

Keep your face visible from the first frame through the last. Pin the camera away from approval controls. Open the [workspace](https://chaospilot-production-b97cffab.up.railway.app), [Run.consume and MCP tools](engine.py), [recorded results](case-study/RESULTS.md) and [reviewed diff](case-study/proposal.patch) before recording. Keep a completed run in the same browser session as a backup. Hide secrets and notifications. Replace bracketed cues with the values on screen. The recording must last 2–5 minutes. Verify playback while signed out, with Drive sharing set to Anyone with the link, Viewer.

## 0:00–0:30 · Open Overview and start ParcelFlow

Hi, I’m Drishti. Imagine you’re tracking a parcel. The company still has your shipment record, but the carrier’s estimate service goes offline. Can you still see where your parcel is?

I built ChaosPilot to test questions like that. I’ll open Test planner, select Availability and let AI recommend one test. I can also queue authorized tests in a custom order. Each needs its own approval. ParcelFlow is a disposable testing environment running on Railway. You can try it yourself without installing Docker or supplying a key.

## 0:30–1:05 · Inspect the service map and Technical details

The tracking service needs shipment data and a carrier estimate. We warm it up once, then ask twice about the same shipment. Each response needs the right shipment details and estimate within 200 milliseconds. A fast error still fails.

Here’s the baseline. LangGraph coordinates the investigation. Groq proposes competing explanations and can ask for evidence through MCP. Expand a model call to see its timing and token use, then open the tool result to see what came back.

## 1:05–1:40 · Review the experiment

The proposed test today is [read the fault and reason]. Python ranks the options using the model’s estimates of impact, information gain and uncertainty, with penalties for cost and risk.

The workflow pauses here. I can reject the proposal or stop the run. I’ll approve this specific experiment. The backend checks my decision and consumes it once. The model can’t type a shell command or choose an arbitrary target.

## 1:40–2:15 · Inspect the evidence

During the fault, [read the response codes and passing count]. After cleanup, [read the recovery results]. Look at the direct carrier request too. That tells us whether the fault actually reached the dependency.

Here’s the investigator’s explanation. I’m checking it against the requests because the model can be wrong. If the evidence supports a temporary cache, I get a second decision.

## 2:15–2:55 · Review and verify

[If offered, approve the cache. Otherwise open a completed report and identify it as a previous run.]

For 30 seconds, tracking can reuse a recent carrier estimate. We repeat the warm-up, fault and checks. Here are the passing counts before and after [read both]. Did the carrier still show the fault? That matters because the dependency recovering on its own would give us a misleading result.

There’s a trade-off. The estimate could be stale, and a first-time lookup has nothing cached. I’d want to review those cases before shipping.

## 2:55–3:40 · Show the connector and recorded MongoDB evidence

For a developer’s own Compose app, a local connector polls for approved jobs. The operator chooses the route and workload. Source changes stay under human review.

Here’s a separate recorded investigation using Docker’s Flask and MongoDB example. We stalled an existing database connection. The original client timed out in all three trials. The first AI proposal only limited server selection, which missed that open connection.

The reviewed patch also bounded socket and connection waits. In an isolated copy, all three trials returned a graceful 503 within 510 milliseconds. All five healthy checks preserved the original greeting. Those separate timeouts can add up, so the 800 millisecond target still needs testing under other failures.

## 3:40–4:00 · Reopen history

I can reopen the report here and see what we approved, what actually ran and what changed. That’s the question I want ChaosPilot to answer before a release. When a dependency fails, what can our users still do, and what evidence do we have?

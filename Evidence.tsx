import { useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
} from "@xyflow/react";
import {
  Server,
  Database,
  Route,
  Expand,
  Shrink,
  Clock,
  Unplug,
  CloudOff,
  Hourglass,
} from "lucide-react";

export const goals = {
  availability: ["Availability", "Can people still reach this feature?"],
  latency: ["Response time", "Will requests finish within the agreed limit?"],
  correctness: [
    "Response correctness",
    "Do replies still meet the configured checks?",
  ],
};
export const catalog = {
  latency: [
    "Slow connection",
    "Add 350 ms to each new test connection.",
    "Requests may take too long.",
    Clock,
  ],
  disconnect: [
    "Connection interruption",
    "Close new connections through the test relay.",
    "Callers may get no reply.",
    Unplug,
  ],
  dependency: [
    "Dependency interruption",
    "Close new connections to the dependency through the relay.",
    "A dependent feature may stop responding.",
    CloudOff,
  ],
  stall: [
    "Pause traffic",
    "Hold traffic on the dependency route for at least two seconds, until the probe batch finishes or the relay expires.",
    "Waiting requests may time out.",
    Hourglass,
  ],
};
export function name(f: string) {
  return catalog[f]?.[0] || f;
}
export function Scope({ t, f }: any) {
  const managed = !t.scope;
  return (
    <>
      <p>
        {managed
          ? f === "latency"
            ? "Delay each carrier response by 350 ms."
            : "Return a temporary 503 error from the carrier."
          : catalog[f]?.[1]}{" "}
        {catalog[f]?.[2]}
      </p>
      <small>
        {managed
          ? "Managed evaluation · Carrier only · Two warm tracking checks · 7 s maximum per batch"
          : "Staging · " +
            (t.relay || "Local relay") +
            " → " +
            t.target +
            " · All traffic on this route during one batch · 8 s maximum"}
      </small>
    </>
  );
}
export function Routes({ t }: any) {
  return (
    <div className="routes">
      {t.scope
        ? t.budgets?.map((ms, i) => (
            <div key={i}>
              {t.routes?.[i] ||
                "Local check " +
                  (i + 1) +
                  " · Confirm private path in staging.json"}{" "}
              <b>≤ {ms} ms</b>
            </div>
          ))
        : t.workload}
    </div>
  );
}
export function MapView({ t, active, recovery }: any) {
  const [selected, pick] = useState(""),
    [big, expand] = useState(false);
  if (!t) return <p>Connect to discover the authorized services.</p>;
  const ids = Object.keys(t.nodes),
    focus = ids.includes(selected) ? selected : t.target;
  const levels = new Map(ids.map((id) => [id, 0]));
  const remaining = new Set(ids);
  for (let l = 0; remaining.size; l++) {
    const ready = [...remaining].filter(
      (id) => !t.edges.some((e) => e.target === id && remaining.has(e.source)),
    );
    for (const id of ready.length ? ready : [...remaining]) {
      levels.set(id, l);
      remaining.delete(id);
    }
  }
  const nodes = ids.map((id) => {
    const layer = levels.get(id),
      group = ids.filter((k) => levels.get(k) === layer);
    const relay = id === t.relay || (!t.relay && id === "pilot-relay");
    const Icon = relay
      ? Route
      : /^(postgres|mysql|mongodb|database|redis)/i.test(id)
        ? Database
        : Server;
    return {
      id,
      position: {
        x: layer * 285,
        y: (group.indexOf(id) - (group.length - 1) / 2) * 115,
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        label: (
          <>
            <b>
              <Icon size={16} />
              {id}
            </b>
            <small>
              {relay
                ? "Testing infrastructure"
                : t.nodes[id].health === "offline"
                  ? "Unavailable"
                  : t.nodes[id].health === "healthy"
                    ? "Healthy"
                    : "Discovered"}
            </small>
          </>
        ),
      },
      className:
        (focus === id ? "picked " : "") +
        (id === t.target ? "target " : "") +
        (relay ? "relay" : ""),
    };
  });
  const edges = t.edges.map((e, i) => {
    const hit =
      active && e.target === t.target && (!t.relay || e.source === t.relay);
    const color = hit ? "#be5615" : "#7389a6";
    return {
      ...e,
      id: String(i),
      animated: !!hit,
      label: e.kind,
      markerEnd: { type: MarkerType.ArrowClosed, color },
      style: {
        stroke: color,
        strokeWidth: 2,
        strokeDasharray: e.kind === "inferred" ? "5 4" : undefined,
      },
    };
  });
  return (
    <section className={big ? "expanded" : ""}>
      <header>
        <h2>Service map</h2>
        <button onClick={() => expand(!big)}>
          {big ? <Shrink /> : <Expand />}
          {big ? "Close" : "Expand"}
        </button>
      </header>
      <div className="map">
        <ReactFlow
          key={String(big) + ids.join()}
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ maxZoom: 1.15, padding: 0.2 }}
          nodesDraggable={false}
          nodesConnectable={false}
          onNodeClick={(_, n) => pick(n.id)}
        >
          <Background color="#ced8e3" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <small>
        Teal outline · Test target　 Dashed box · Test relay　 Discovered ·
        Health unmeasured
      </small>
      <p>
        <strong>{focus}</strong> ·{" "}
        {focus === t.target || focus === t.relay
          ? t.faults.map(name).join(" / ")
          : "No direct tests authorized"}{" "}
        {active && " · Testing " + t.target}
      </p>
      {recovery && <p>Recovery checks · {score(recovery)}</p>}
      {t.scope && (
        <small>
          Only authorized services and reported links are visible. Other
          dependencies may exist.
        </small>
      )}
    </section>
  );
}
export function score(m: any) {
  return !m
    ? "Not measured"
    : !m.valid
      ? "Inconclusive"
      : m.passed + " / " + m.total + " passed";
}
function explain(r: any) {
  if (r.error)
    return /timeout/i.test(r.error)
      ? "Timeout · deadline reached"
      : r.error + " · request failed";
  return (
    {
      200: "Request succeeded",
      502: "Upstream error",
      503: "Temporarily unavailable",
      504: "Gateway timed out",
    }[r.status] ||
    (!r.status
      ? "No response"
      : r.status >= 400
        ? "Request error"
        : "Response received")
  );
}
export function Comparison({ samples, t }: any) {
  const max = Math.max(
    1,
    ...samples.flatMap(([, m]) => m?.rows.map((r) => r.ms) || []),
  );
  return (
    <div className="grid">
      {samples.map(([title, m]) => (
        <article key={title}>
          <h3>{title}</h3>
          {!m ? (
            <p>Not measured</p>
          ) : (
            <>
              <strong
                className={m.valid && m.total === m.passed ? "good" : "warn"}
              >
                {score(m)}
              </strong>
              <small>
                {m.rows.filter((r) => r.correct).length} correct ·{" "}
                {m.total - m.passed} failed ·{" "}
                {Math.round((100 * m.passed) / m.total)}% passed
              </small>
              {m.rows.map((r, i) => (
                <div className="sample" key={i}>
                  <small>{r.path || t.routes?.[i] || "Check " + (i + 1)}</small>
                  <b>
                    {r.ms} ms {r.error ? "elapsed" : ""}
                  </b>{" "}
                  {t.budgets?.[i] && <small>Limit {t.budgets[i]} ms</small>}
                  <div className="track">
                    <div
                      style={{
                        width: (100 * r.ms) / max + "%",
                        background: r.passed ? "#098372" : "#cc651e",
                      }}
                    />
                  </div>
                  {r.status} {explain(r)}
                  <small className={!r.passed ? "warn" : ""}>
                    {!r.correct
                      ? "Response criteria missed"
                      : !r.passed
                        ? "Time limit exceeded"
                        : "Within criteria"}
                  </small>
                </div>
              ))}
              {m.witness && (
                <small>
                  Direct carrier check · HTTP {m.witness.status} ·{" "}
                  {m.witness.ms} ms
                </small>
              )}
              {m.affected != null && (
                <small>
                  {m.affected} affected connections · {m.stalled_chunks} stalled
                  chunks
                </small>
              )}
            </>
          )}
        </article>
      ))}
    </div>
  );
}
export function Result({ s, t, replay, findingsFirst }: any) {
  const f = s.finding,
    x = s.experiment,
    v = s.verification;
  const old = s.prior_rows;
  const valid = x?.valid && s.recovery?.valid;
  const evidence = (
    <>
      {" "}
      {s.decision && !x ? (
        <p>{s.decision} · No fault applied.</p>
      ) : (
        <p>
          Normal checks establish the comparison before a failure. Bars show
          elapsed time per request. Recovery checks follow cleanup and do not
          verify a repair.
        </p>
      )}
      <Routes t={t} />
      <Comparison
        t={t}
        samples={[
          ["Before failure", s.baseline],
          ["During failure", x],
          ["After cleanup", s.recovery],
        ]}
      />
    </>
  );
  return (
    <section>
      <header>
        <h2>
          {s.experiment || s.decision
            ? name(s.plan?.fault)
            : "How your application works normally"}
        </h2>
        <b>{s.outcome}</b>
      </header>
      {findingsFirst && f ? (
        <details>
          <summary>Compare normal, failure and recovery checks</summary>
          {evidence}
        </details>
      ) : (
        evidence
      )}
      {f && x && (
        <>
          <h3>What this means for your business</h3>
          <p>
            {!valid
              ? "The measurements are inconclusive."
              : x.passed === x.total
                ? "All sampled requests met the configured checks under this fault."
                : x.total -
                  x.passed +
                  " of " +
                  x.total +
                  " checks missed the criteria. " +
                  (t.scope
                    ? "Callers of the tested route could see delays or unusable replies. Other features were not tested."
                    : "People checking this shipment could see a delay or lose access to its estimate.")}{" "}
            No customer traffic was measured.
          </p>
          <h3>AI assessment</h3>
          <p>
            {f.cause || f.diagnosis} {f.evidence}
          </p>
          <small>Uncertainty · {f.uncertainty}</small>
          <h3>Findings and fixes</h3>
          <p>{f.recommendation}</p>
          {t.scope && (
            <p>
              Injected network effects alone do not establish a code defect. An
              engineer must review and deploy any change locally.
            </p>
          )}
          {!!f.alternatives?.length && (
            <div className="grid">
              {f.alternatives.map((a, i) => (
                <article key={i}>
                  <b>{a.name}</b>
                  {i === 0 && f.alternatives.length > 1 && (
                    <small className="good">
                      AI first choice · Review required
                    </small>
                  )}
                  <p>{a.approach}</p>
                  {a.benefit}
                  <p>Trade-off · {a.tradeoff}</p>
                  <small>
                    {a.effort} estimated effort · Engineering review
                  </small>
                </article>
              ))}
            </div>
          )}
          {s.applied && (
            <p>
              Temporary 30-second ETA cache · Warm reads can return stale
              estimates. Cold reads remain exposed.
            </p>
          )}
          {s.decision && x && <p>Repair {s.decision.toLowerCase()}</p>}
          {replay && (
            <button onClick={replay}>Verify after deployment →</button>
          )}
        </>
      )}
      {(v || (old && x)) && (
        <>
          <h3>Same test, same criteria · {v?.verdict || s.outcome}</h3>
          <Comparison
            t={t}
            samples={[
              [
                "Original failure",
                v
                  ? x
                  : {
                      rows: old,
                      valid: true,
                      total: old.length,
                      passed: old.filter((r) => r.passed).length,
                    },
              ],
              ["Replay under failure", v?.experiment || x],
            ]}
          />
          <div className="metrics">
            <table>
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Original</th>
                  <th>Replay</th>
                  <th>Elapsed change</th>
                </tr>
              </thead>
              <tbody>
                {(v ? x.rows : old).map((a, i) => {
                  const b = (v?.experiment || x).rows[i];
                  if (!b) return null;
                  return (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>
                        {a.passed ? "Pass" : "Fail"} · {a.ms} ms
                      </td>
                      <td>
                        {b.passed ? "Pass" : "Fail"} · {b.ms} ms
                      </td>
                      <td>
                        {a.error || b.error
                          ? "Incomplete reply"
                          : (b.ms - a.ms).toFixed(2) + " ms"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            {v
              ? "Cache hits during fault · " +
                v.experiment.cache_hits +
                " · Recovery " +
                score(v.recovery)
              : "The connector cannot verify which code was deployed."}
          </p>
        </>
      )}
    </section>
  );
}
const actions = {
  recent_findings: "Retrieved previous findings",
  get_traces: "Read measurements",
  inspect_configuration: "Inspected configuration",
  list_experiments: "Checked permitted tests",
  baseline: "Measured normal requests",
  test_dependency: "Tested the approved failure",
  apply_policy: "Applied temporary cache",
  replay: "Repeated the workload",
};
export function Technical({ run }: any) {
  const [tab, filter] = useState("All");
  const group = (e) =>
    e.error
      ? "Errors"
      : e.call_number
        ? "Model"
        : e.parameters || e.result
          ? "MCP"
          : "Activity";
  return (
    <details className="panel">
      <summary>Technical details · {run.events.length} events</summary>
      <p>
        Ranking inputs are heuristics, not probabilities. Model usage and tool
        measurements appear when reported.
      </p>
      <div className="row">
        {["All", "Activity", "Model", "MCP", "Errors"].map((k) => (
          <button
            key={k}
            className={tab === k ? "chosen" : ""}
            onClick={() => filter(k)}
          >
            {k} ·{" "}
            {run.events.filter((e) => k === "All" || group(e) === k).length}
          </button>
        ))}
      </div>
      {run.events
        .filter((e) => tab === "All" || group(e) === tab)
        .map((e, i) => (
          <details key={tab + i}>
            <summary>
              {e.time}s ·{" "}
              {e.error
                ? "Error"
                : e.call_number
                  ? "Model"
                  : e.parameters || e.result
                    ? "MCP"
                    : "Event"}{" "}
              · {actions[e.label.split(" · ")[0]] || e.label}{" "}
              {e.result ? "· result" : ""}{" "}
              {e.ms != null && " · " + e.ms + " ms"}{" "}
              {e.usage?.total_tokens &&
                " · " + e.usage.total_tokens + " tokens"}
            </summary>
            <pre>{JSON.stringify(e, null, 2)}</pre>
          </details>
        ))}
      <details>
        <summary>Configuration, predictions and raw evidence</summary>
        <pre>{JSON.stringify(run.state, null, 2)}</pre>
      </details>
    </details>
  );
}

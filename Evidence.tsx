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
  correctness: ["Correct answers", "Does the app give the right answer?"],
};
export const catalog = {
  latency: [
    "Slow connection",
    "We’ll delay each new connection by 350 ms.",
    "The app may respond late.",
    Clock,
  ],
  disconnect: [
    "Lost connection",
    "We’ll block new connections to the app.",
    "Requests may get no reply.",
    Unplug,
  ],
  dependency: [
    "Service unavailable",
    "We’ll block new connections to the service.",
    "Features that need it may stop working.",
    CloudOff,
  ],
  intermittent: [
    "Unstable connection",
    "We’ll block every other new connection, starting with the first.",
    "Some requests may fail.",
    Unplug,
  ],
  stall: [
    "Paused traffic",
    "We’ll pause data for at least 2 seconds.",
    "The app may stop responding.",
    Hourglass,
  ],
};
export function name(f: string) {
  return catalog[f]?.[0] || f;
}
export function outcome(value: string) {
  return (
    {
      "Criteria violated": "Test failed",
      "Criteria met": "Test passed",
      Inconclusive: "Not enough evidence",
      "Recovery failed": "Recovery check failed",
      "Partially improved": "Some improvement",
      Regression: "Worse than before",
    }[value] || value
  );
}
function feature(t: any, i: number) {
  const route = t.routes?.[i];
  return (
    {
      "GET /api/v1/repos/search": "Repository search",
      "GET /api/v1/version": "App version",
      "GET /track/PF-1048": "Package tracking",
    }[route] ||
    route ||
    "Check " + (i + 1)
  );
}
export function Scope({ t, f }: any) {
  const managed = !t.scope;
  const target =
    t.nodes?.[t.target]?.component === "postgres" ? "PostgreSQL" : t.target;
  return (
    <>
      <p>
        {managed
          ? (f === "latency"
              ? "We’ll delay each delivery estimate by 350 ms."
              : "We’ll make the delivery estimate unavailable.") +
            " Tracking may slow down or fail."
          : catalog[f]?.[1] + " " + catalog[f]?.[2]}
      </p>
      <small>
        {managed
          ? "Carrier only · Up to 7 seconds"
          : "All traffic on the test route to " + target + " · Up to 8 seconds"}
      </small>
    </>
  );
}
export function Routes({ t }: any) {
  const limits = t.budgets || [];
  if (!limits.length) return <small>{t.workload}</small>;
  const labels = limits.map((_, i) => feature(t, i));
  return (
    <div className="routes">
      {new Set(limits).size === 1 ? (
        <div>
          <span>{[...new Set(labels)].join(" · ")}</span>
          <b>Time limit {limits[0]} ms</b>
        </div>
      ) : (
        labels.map((label, i) => (
          <div key={i}>
            {label}
            <b>Time limit {limits[i]} ms</b>
          </div>
        ))
      )}
    </div>
  );
}
export function TestDetails({ t }: any) {
  return (
    <>
      <p>
        {t.scope ? (t.relay || "Local relay") + " → " + t.target : t.workload}
      </p>
      {t.scope &&
        (t.routes?.length ? (
          t.routes.map((route, i) => (
            <small key={i}>
              {route} · {t.budgets[i]} ms
            </small>
          ))
        ) : (
          <small>Private addresses. Check staging.json before approving.</small>
        ))}
    </>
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
      : /^(postgres|mysql|mariadb|mongo|database|redis)/i.test(
            t.nodes[id].component || id,
          )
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
              {t.nodes[id].component === "postgres"
                ? "PostgreSQL (" + id + ")"
                : id}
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
function reply(r: any) {
  if (r.error)
    return /timeout/i.test(r.error)
      ? "Timed out"
      : r.status
        ? "Incomplete reply"
        : "No reply";
  if (!r.correct) return r.status >= 500 ? "Service error" : "Unexpected reply";
  return r.passed ? "Passed" : "Too slow";
}
export function summary(s: any) {
  const x = s.experiment,
    r = s.recovery;
  if (!x) return "";
  if (!x.valid) return "We couldn’t confirm the test worked.";
  const failed = x.rows.filter((row) => !row.passed);
  const during = !failed.length
    ? "All checks passed during the test."
    : failed.length === x.total &&
        failed.every((row) => row.error && !row.status)
      ? "We got no reply during the test."
      : failed.every((row) => row.correct)
        ? "The app took too long to reply."
        : x.total === 1
          ? "The app didn’t give the expected reply."
          : failed.length +
            " of " +
            x.total +
            " checks failed during the test.";
  const after = !r
    ? ""
    : !r.valid
      ? " Recovery is unconfirmed."
      : r.passed !== r.total
        ? " The app didn’t pass all checks afterward."
        : failed.length
          ? r.total === 1
            ? " The next check passed."
            : " All checks passed afterward."
          : " Checks also passed afterward.";
  return during + after;
}
export function Comparison({ samples, t }: any) {
  const max = Math.max(
    1,
    ...samples.flatMap(
      ([, m]) => m?.rows.filter((r) => !r.error).map((r) => r.ms) || [],
    ),
  );
  return (
    <div className="grid">
      {samples.map(([title, m]) => (
        <article key={title}>
          <h3>{title}</h3>
          {!m ? (
            <small>Not measured</small>
          ) : (
            <>
              <strong
                className={m.valid && m.total === m.passed ? "good" : "warn"}
              >
                {!m.valid
                  ? "Unconfirmed"
                  : m.total === 1
                    ? reply(m.rows[0])
                    : score(m)}
              </strong>
              {m.rows.map((r, i) => (
                <div className="sample" key={i}>
                  {m.total > 1 && (
                    <small className={r.passed ? "" : "warn"}>
                      {feature(t, i)} · {reply(r)}
                    </small>
                  )}
                  {r.error ? (
                    <small>
                      {/timeout/i.test(r.error) ? "Waited " : "Failed after "}
                      {r.ms} ms
                    </small>
                  ) : (
                    <>
                      <b>{r.ms} ms</b>
                      <div className="track">
                        <div
                          style={{
                            width: (100 * r.ms) / max + "%",
                            background: r.passed ? "#098372" : "#cc651e",
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              ))}
            </>
          )}
        </article>
      ))}
    </div>
  );
}
export function Result({ s, t, replay, findingsFirst, followUp }: any) {
  const f = s.finding,
    x = s.experiment,
    v = s.verification;
  const old = s.prior_rows;
  if (!x)
    return (
      <section>
        <header>
          <h2>{s.decision ? name(s.plan?.fault) : "Before the test"}</h2>
          <b>{s.decision || score(s.baseline)}</b>
        </header>
        {!s.decision &&
          s.baseline?.rows.map((r, i) => (
            <small key={i}>
              {feature(t, i)} · {reply(r)} · {r.ms} ms
            </small>
          ))}
      </section>
    );
  const evidence = (
    <>
      <Routes t={t} />
      <Comparison
        t={t}
        samples={[
          ["Before", s.baseline],
          ["During the test", x],
          ["After", s.recovery],
        ]}
      />
    </>
  );
  const missed = x.rows.findIndex((r) => !r.passed);
  const search = t.routes?.[missed] === "GET /api/v1/repos/search";
  return (
    <section>
      <header>
        <h2>{name(s.plan?.fault) || "Test results"}</h2>
        <b className={x.valid && x.passed === x.total ? "good" : "warn"}>
          {outcome(s.outcome)}
        </b>
      </header>
      <p className="takeaway">{summary(s)}</p>
      {findingsFirst ? (
        <details>
          <summary>See all three checks</summary>
          {evidence}
        </details>
      ) : (
        evidence
      )}
      {x.valid && missed >= 0 && (
        <p>
          {search
            ? "People might have trouble finding repositories."
            : !t.scope
              ? "People might struggle to track a package."
              : "People using this feature may see a delay or an error."}{" "}
          This was a test.
        </p>
      )}
      <details>
        <summary>Check details</summary>
        <TestDetails t={t} />
        {[s.baseline, x, s.recovery].map(
          (m, i) =>
            m && (
              <div key={i}>
                <b>
                  {["Before", "During", "After"][i]} · {score(m)}
                </b>
                {m.rows.map((r, j) => (
                  <small key={j}>
                    {feature(t, j)} · {r.error || "HTTP " + r.status} · {r.ms}{" "}
                    ms ·{" "}
                    {r.correct
                      ? "Expected reply"
                      : "Unexpected or missing reply"}
                  </small>
                ))}
                {m.witness && (
                  <small>
                    Carrier · HTTP {m.witness.status} · {m.witness.ms} ms
                  </small>
                )}
                {m.affected != null && (
                  <small>
                    Connections affected · {m.affected}　Data blocks paused ·{" "}
                    {m.stalled_chunks}
                  </small>
                )}
              </div>
            ),
        )}
      </details>
      {f && (
        <>
          {f.next_test && (
            <article>
              <b>Suggested next test · {name(f.next_test)}</b>
              {followUp && (
                <button onClick={followUp}>Review in planner →</button>
              )}
            </article>
          )}
          {f.recommendation && (
            <>
              <h3>What to do next</h3>
              <p>
                {f.recommendation.length <= 145 &&
                !/pilot-relay|probe|transient|latency|endpoint|staging.json/i.test(
                  f.recommendation,
                )
                  ? f.recommendation
                  : !x.valid
                    ? "Check the test setup before trying again."
                    : s.supported
                      ? "Try saving recent delivery estimates, then repeat the test."
                      : missed < 0
                        ? "Try another test to check a different risk."
                        : "Review the failed checks with your team before making changes."}
              </p>
            </>
          )}
          <details>
            <summary>AI explanation and possible fixes</summary>
            <p>
              {f.cause || f.diagnosis} {f.evidence}
            </p>
            <small>{f.uncertainty}</small>
            <p>{f.recommendation}</p>
            {f.next_reason && <p>{f.next_reason}</p>}
            {f.configuration_advice && t.scope && (
              <p>Requires setup · {f.configuration_advice}</p>
            )}
            {t.scope && (
              <small>Your team reviews and applies any changes.</small>
            )}
            {!!f.alternatives?.length && (
              <div className="grid">
                {f.alternatives.map((a, i) => (
                  <article key={i}>
                    <b>{a.name}</b>
                    {!i && f.alternatives.length > 1 && (
                      <small>AI first choice</small>
                    )}
                    <p>{a.approach}</p>
                    {a.benefit}
                    <p>Trade-off · {a.tradeoff}</p>
                    <small>{a.effort} effort</small>
                  </article>
                ))}
              </div>
            )}
          </details>
          {s.applied && (
            <p>
              Temporary 30-second ETA cache · Warm reads can return stale
              estimates. Cold reads remain exposed.
            </p>
          )}
          {s.decision && x && <p>Repair {s.decision.toLowerCase()}</p>}
          {replay && <button onClick={replay}>Test again after a fix →</button>}
        </>
      )}
      {(v || (old && x)) && (
        <>
          <h3>Did the change help? · {outcome(v?.verdict || s.outcome)}</h3>
          <Comparison
            t={t}
            samples={[
              [
                "Original test",
                v
                  ? x
                  : {
                      rows: old,
                      valid: true,
                      total: old.length,
                      passed: old.filter((r) => r.passed).length,
                    },
              ],
              ["Repeat test", v?.experiment || x],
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

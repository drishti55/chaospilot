import { useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
} from "@xyflow/react";
import {
  ArrowRight,
  CircleCheck,
  CircleX,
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
    "Blocked service connection",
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
      "Criteria violated": "Some checks failed",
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
function scenario(t: any, f: string) {
  const target = serviceLabel(t, t.target);
  const search = t.routes?.includes("GET /api/v1/repos/search");
  const db = ["postgres", "mysql", "mongo", "mariadb"].includes(
    t.nodes?.[t.target]?.component,
  );
  const subject = search
    ? "project search"
    : !t.scope
      ? "package tracking"
      : "the app";
  const slow = f === "latency";
  const delay = slow ? "responds slowly" : "is unavailable";
  const question = !t.scope
    ? "Will tracking work if the carrier " + delay + "?"
    : f === "intermittent"
      ? "What happens if the connection keeps dropping?"
      : f === "stall"
        ? "What if " + target + " stops receiving data?"
        : f === "dependency"
          ? "What if the app can’t connect to " +
            (db ? "its database" : target) +
            "?"
          : slow
            ? "What if connecting to " + target + " takes longer?"
            : "What if the connection to " + target + " drops?";
  const action = !t.scope
    ? slow
      ? "Delay delivery estimates by 350 ms."
      : "Make delivery estimates unavailable."
    : f === "dependency" || f === "disconnect"
      ? "Block new connections to " + target + "."
      : slow
        ? "Add 350 ms to each new connection to " + target + "."
        : f === "stall"
          ? "Pause data going to " + target + " for at least 2 seconds."
          : "Block every other new connection, starting with the first.";
  const risk = slow
    ? "Replies may arrive late."
    : f === "stall"
      ? "Requests may time out."
      : "Some requests may fail.";
  const why =
    search && db && t.routes.includes("GET /api/v1/version")
      ? "Search needs the database. The version check may still work. We’ll compare both."
      : slow
        ? "We’ll check whether " +
          subject +
          " still responds within the time limit."
        : !t.scope
          ? "We’ll check whether people can still see their shipment details."
          : "We’ll see whether " +
            subject +
            " still works and how it handles a lost connection.";
  return { question, action, risk, why };
}

export function ApprovalStory({ s, t, repair, proposal }: any) {
  const plan = repair ? s.plan : (proposal ?? s.plan);
  const { question, action, risk, why } = scenario(t, plan.fault);
  const before = repair ? s.experiment : s.baseline;
  const others = (s.ranking || []).filter((x) => x.fault !== plan.fault);
  const budgets = t.budgets || [];
  const common =
    budgets.length && new Set(budgets).size === 1 ? budgets[0] : null;
  return (
    <>
      <h2>
        {repair
          ? "Would a saved delivery estimate keep tracking working?"
          : question}
      </h2>
      <p>
        {repair
          ? "We’ll reuse an estimate for 30 seconds. It may be out of date, and first visits can still fail."
          : why}
      </p>
      <ol className="preview-steps">
        <li>
          <b>{repair ? "Last test" : "Before the test"}</b>
          <strong
            className={
              before?.valid && before.passed === before.total ? "good" : "warn"
            }
          >
            {score(before)}
          </strong>
          {before?.rows?.map((r, i) => (
            <small key={i}>
              {feature(t, i)} · {r.error ? reply(r) : r.ms + " ms"}
              {!common && budgets[i] ? " / " + budgets[i] + " ms" : ""}
            </small>
          ))}
        </li>
        <li>
          <b>{repair ? "Retest once" : "If you approve"}</b>
          {action}
          <small>{risk}</small>
        </li>
        <li>
          <b>After the test</b>We’ll remove the disruption and run the same
          checks again.
          <small>
            {common
              ? "Each reply must be correct and arrive within " +
                common +
                " ms."
              : "We’ll compare each reply with its original limits."}
          </small>
        </li>
      </ol>
      <p className="scope-note">
        {t.scope
          ? "All traffic on this test route · Up to 8 seconds"
          : "Carrier only · Up to 7 seconds"}
        {plan.history_used ? " · AI used earlier findings" : ""}
      </p>
      {!repair && others.length > 0 && (
        <details>
          <summary>Other tests considered</summary>
          {others.map((x) => (
            <p key={x.fault}>
              <b>{name(x.fault)}</b>{" "}
              {scenario(t, x.fault).action} {scenario(t, x.fault).risk}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Technical details and AI predictions</summary>
        <TestDetails t={t} />
        {[plan, ...others].map((x) => (
          <p key={x.fault}>
            <b>{name(x.fault)}</b>{" "}
            {x.hypothesis} {x.reason}
          </p>
        ))}
      </details>
    </>
  );
}
export function Scope({ t, f }: any) {
  const { action, risk } = scenario(t, f);
  return (
    <>
      <p>
        {action} {risk}
      </p>
      <small>
        {t.scope
          ? "All traffic on this test route · Up to 8 seconds"
          : "Carrier only · Up to 7 seconds"}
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
function serviceLabel(t: any, id: string) {
  const component = t.nodes?.[id]?.component;
  if (component === "postgres") return "PostgreSQL";
  if (component === "gitea" || id === "gitea") return "Gitea";
  if (id === t.relay) return "Test relay";
  return id;
}
export function MapView({ t, active, recovery }: any) {
  const [selected, pick] = useState(""),
    [big, expand] = useState(false);
  if (!t || !Object.keys(t.nodes || {}).length)
    return <p>No service details yet. Check the connector.</p>;
  const ids = Object.keys(t.nodes),
    focus = ids.includes(selected) ? selected : t.target;
  // Compose and the connector may both report the same dependency.
  const links = t.edges.filter(
    (e, i, arr) =>
      ids.includes(e.source) &&
      ids.includes(e.target) &&
      arr.findIndex(
        (other) => other.source === e.source && other.target === e.target,
      ) === i,
  );
  const levels = new Map<string, number>();
  const remaining = new Set(ids);
  for (let depth = 0; remaining.size; depth++) {
    const ready = [...remaining].filter(
      (id) => !links.some((e) => e.target === id && remaining.has(e.source)),
    );
    for (const id of ready.length ? ready : [...remaining]) {
      levels.set(id, depth);
      remaining.delete(id);
    }
  }
  const ordered = [...levels.keys()];
  const chain =
    links.length === ids.length - 1 &&
    ordered
      .slice(1)
      .every((id, i) =>
        links.some((e) => e.source === ordered[i] && e.target === id),
      );
  const hit = (e) =>
    e.target === t.target && (!t.relay || e.source === t.relay);
  const nodes = ordered.map((id) => {
    const layer = levels.get(id),
      group = ordered.filter((k) => levels.get(k) === layer);
    const relay = id === t.relay || (!t.relay && id === "pilot-relay");
    const Icon = relay
      ? Route
      : /^(postgres|mysql|mariadb|mongo|database|redis)/i.test(
            t.nodes[id].component || id,
          )
        ? Database
        : Server;
    const status = relay
      ? "Simulates problems"
      : t.nodes[id].health === "offline"
        ? "Unavailable"
        : t.nodes[id].health === "healthy"
          ? "Healthy"
          : "Discovered";
    const label = (
      <>
        <b>
          <Icon />
          {serviceLabel(t, id)}
        </b>
        <small>
          {id === t.target ? (active ? "Testing now" : "Test target") : status}
        </small>
      </>
    );
    return {
      id,
      position: { x: layer * 300, y: group.indexOf(id) * 130 },
      width: 186,
      height: 82,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: { label },
      className: [
        focus === id ? "picked" : "",
        id === t.target ? "target" : "",
        relay ? "relay" : "",
      ].join(" "),
    };
  });
  const edges = links.map((e, i) => {
    const on = active && hit(e),
      color = on ? "#be5615" : "#7389a6";
    return {
      ...e,
      id: String(i),
      animated: !!on,
      label: hit(e) ? "Test route" : e.kind,
      markerEnd: { type: MarkerType.ArrowClosed, color },
      style: { stroke: color, strokeWidth: 2 },
    };
  });
  const nodeButton = (n) => (
    <button
      type="button"
      key={n.id}
      className={"service " + n.className}
      aria-pressed={n.id === focus}
      onClick={() => pick(n.id)}
    >
      {n.data.label}
    </button>
  );
  return (
    <section className={big ? "expanded" : ""}>
      <header>
        <h2>Service map</h2>
        <button onClick={() => expand(!big)}>
          {big ? <Shrink /> : <Expand />}
          {big ? "Close" : "Expand"}
        </button>
      </header>
      <div className="paths">
        {chain ? (
          <div className="path">
            {nodes.map((n, i) => (
              <div className="hop" key={n.id}>
                {i > 0 && (
                  <ArrowRight
                    className={active && n.id === t.target ? "warn" : ""}
                  />
                )}
                {nodeButton(n)}
              </div>
            ))}
          </div>
        ) : (
          <>
            {links.map((e, i) => (
              <div className="path" key={i}>
                {nodeButton(nodes.find((n) => n.id === e.source))}
                <ArrowRight className={active && hit(e) ? "warn" : ""} />
                {nodeButton(nodes.find((n) => n.id === e.target))}
              </div>
            ))}
            {nodes
              .filter(
                (n) => !links.some((e) => [e.source, e.target].includes(n.id)),
              )
              .map(nodeButton)}
          </>
        )}
      </div>
      {big && (
        <div className="map">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            minZoom={0.1}
            fitViewOptions={{ maxZoom: 1.15, padding: 0.2 }}
            nodesDraggable={false}
            nodesConnectable={false}
            onNodeClick={(_, n) => pick(n.id)}
          >
            <Background color="#ced8e3" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      )}
      <small>
        <strong>{serviceLabel(t, focus)}</strong> ·{" "}
        {focus === t.target || focus === t.relay
          ? t.faults.map(name).join(" / ")
          : "No direct tests selected for this service"}
      </small>
      {t.scope && (
        <small>
          Only shared services are shown. Discovery does not confirm health.
        </small>
      )}
      {recovery && <small>After the test · {score(recovery)}</small>}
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
                      {t.budgets?.[i] && new Set(t.budgets).size > 1
                        ? " / " + t.budgets[i] + " ms allowed"
                        : ""}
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
function TestStory({ s, t }: any) {
  const x = s.experiment,
    after = s.recovery,
    fault = s.plan?.fault;
  const rows = x.rows;
  const misses = rows.map((r, i) => (r.passed ? -1 : i)).filter((i) => i >= 0);
  const slow = misses.length > 0 && misses.every((i) => rows[i].correct);
  const target = serviceLabel(t, t.target) || "the service";
  const database = ["postgres", "mysql", "mongo", "mariadb"].includes(
    t.nodes?.[t.target]?.component,
  );
  const search = misses.some(
    (i) => t.routes?.[i] === "GET /api/v1/repos/search",
  );
  const names = (pass: boolean) =>
    [
      ...new Set(
        rows.flatMap((r, i) => (r.passed === pass ? [feature(t, i)] : [])),
      ),
    ]
      .filter(
        (label) =>
          !rows.some((r, i) => r.passed !== pass && feature(t, i) === label),
      )
      .join(", ");
  const failed = names(false),
    worked = names(true);
  const safe = after?.valid && after.passed === after.total;
  const limits = misses.map((i) => t.budgets?.[i]);
  const why = {
    dependency: t.scope
      ? "We blocked new connections to " + target + "."
      : "We made the delivery service unavailable.",
    disconnect: "We blocked new connections to " + target + ".",
    intermittent: "We blocked every other new connection to " + target + ".",
    stall: "We paused data going to " + target + ".",
    latency:
      slow && limits.every((ms) => ms && ms < 350) && new Set(limits).size === 1
        ? "The added 350 ms delay alone exceeded the " +
          limits[0] +
          " ms limit."
        : t.scope
          ? "We added 350 ms to new connections to " + target + "."
          : "We delayed each delivery estimate by 350 ms.",
  }[fault];
  const result = !x.valid
    ? "We couldn’t verify the disruption."
    : !misses.length
      ? "All checks passed during the test."
      : failed
        ? failed +
          (slow ? " took too long." : " failed.") +
          (worked ? " " + worked + " still worked." : "")
        : misses.length + " of " + rows.length + " checks failed.";
  const impact = search
    ? slow
      ? "People may have to wait longer to find a project."
      : "People may be unable to find a project through search."
    : !t.scope
      ? "People may struggle to track a package."
      : slow
        ? "People may have to wait for this feature."
        : "People may see an error when using this feature.";
  let next = "Test another scenario before drawing wider conclusions.";
  if (!x.valid)
    next =
      "Check that requests went through the test route, then repeat the test.";
  else if (!after)
    next = "Check that the connection is back before running another test.";
  else if (!safe)
    next =
      "Pause testing. Restore the connection and repeat the normal checks.";
  else if (s.verification || s.prior_rows)
    next = "Check the repeat test below to see whether the change helped.";
  else if (misses.length) {
    if (s.supported)
      next =
        "Try showing the last known delivery estimate. Warn people it may be out of date.";
    else if (database || fault === "dependency" || fault === "stall")
      next =
        slow || rows.some((r) => /timeout/i.test(r.error))
          ? "Limit how long the app waits. If it takes too long, show a retry option."
          : search && database
            ? "If the database is unavailable, show “Search is temporarily unavailable” with a Retry button."
            : "Handle the outage with a clear message and a retry option.";
    else if (slow)
      next =
        "Check where the delay starts. This simulated delay alone doesn’t show a bug in the app.";
    else
      next =
        "Check that the app offers a retry when the connection returns. A blocked connection alone doesn’t prove a bug.";
  }
  return (
    <>
      <p className="takeaway">{result}</p>
      {t.budgets?.length > 0 && new Set(t.budgets).size === 1 && (
        <small>Time limit per check · {t.budgets[0]} ms</small>
      )}
      <div
        className="check-matrix"
        style={{ "--rows": rows.length + 1 } as React.CSSProperties}
      >
        {["Before", "During", "After"].map((label, j) => {
          const m = [s.baseline, x, after][j];
          return (
            <div className="phase" key={label}>
              <div className="phase-title">
                {label}
                <small>{score(m)}</small>
              </div>
              {rows.map((_, i) => {
                const r = m?.rows[i];
                if (!r)
                  return (
                    <div className="reading" key={i}>
                      No result
                    </div>
                  );
                const Icon = r.passed ? CircleCheck : CircleX;
                const label =
                  !r.correct && r.status >= 400 && !r.error
                    ? "Error " + r.status
                    : reply(r);
                return (
                  <div
                    key={i}
                    className={
                      "reading " +
                      (!m.valid ? "unknown" : r.passed ? "pass" : "miss")
                    }
                  >
                    <small>{feature(t, i)}</small>
                    <b>
                      <Icon />
                      {label}
                    </b>
                    <small>
                      {r.error ? "Waited " : ""}
                      {r.ms} ms
                      {t.budgets?.[i] && new Set(t.budgets).size > 1
                        ? " / " + t.budgets[i] + " ms allowed"
                        : ""}
                    </small>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="story">
        {x.valid && why && (
          <div>
            <b>What we tested</b>
            <span>{why}</span>
          </div>
        )}
        {x.valid && !!misses.length && (
          <div>
            <b>Why it failed</b>
            <span>
              {search && database && !slow
                ? "Search needs the database. The error suggests it couldn’t fetch the project list."
                : slow
                  ? "The reply was correct but arrived too late."
                  : misses.every((i) => rows[i].error && !rows[i].status)
                    ? "No reply reached the test app."
                    : misses.some((i) => rows[i].status >= 500)
                      ? "The server returned an error instead of the expected data."
                      : "The reply didn’t match what the app was expected to return."}
            </span>
          </div>
        )}
        {x.valid && !!misses.length && (
          <div>
            <b>Possible impact</b>
            <span>{impact}</span>
          </div>
        )}
        <div>
          <b>After the test</b>
          <span>
            {safe
              ? misses.length
                ? s.verification || s.replay_of || s.prior_rows
                  ? "All checks passed again. See the repeat test below."
                  : "All checks passed again. A fix still needs a separate test."
                : "All checks still passed."
              : !after
                ? "Recovery hasn’t been measured."
                : after.valid
                  ? "Some checks still failed."
                  : "We couldn’t confirm recovery."}
          </span>
        </div>
        <div>
          <b>
            {misses.length &&
            safe &&
            x.valid &&
            !s.verification &&
            !s.prior_rows
              ? "Suggested fix"
              : "Next step"}
          </b>
          <span>{next}</span>
        </div>
      </div>
    </>
  );
}

export function Result({ s, t, replay, followUp }: any) {
  const f = s.finding,
    x = s.experiment,
    v = s.verification;
  const old = s.prior_rows;
  if (!x)
    return (
      <section>
        <header>
          <h2>{s.mode === "quick" ? "Quick check" : s.decision ? name(s.plan?.fault) : "Before the test"}</h2>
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
  return (
    <section>
      <header>
        <h2>{name(s.plan?.fault) || "Test results"}</h2>
        <b className={x.valid && x.passed === x.total ? "good" : "warn"}>
          {!x.valid
            ? "Unconfirmed"
            : x.passed === x.total
              ? "All checks passed"
              : x.passed > 0
                ? "Partial failure"
                : x.rows.every((r) => r.correct)
                  ? "Too slow"
                  : "No checks passed"}
        </b>
      </header>
      {s.analysis_unavailable && (
        <p role="status">AI couldn’t explain this test. The measured results are shown below.</p>
      )}
      <TestStory s={s} t={t} />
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

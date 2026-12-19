import Workspace from "./Workspace";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlow, Background, Controls, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  Orbit,
  LayoutDashboard,
  Workflow,
  Activity,
  FlaskConical,
  ScanSearch,
  Wrench,
  History,
  Settings,
  SquareTerminal,
  Play,
  RotateCcw,
  ArrowRight,
  Download,
  Square,
  Server,
  Menu,
} from "lucide-react";
import "./style.css";
const pages = [
  "Overview",
  "System topology",
  "Investigation",
  "Experiments",
  "Findings",
  "Repair & verification",
  "Execution traces",
  "History",
  "Settings",
];
const icons = [
  LayoutDashboard,
  Workflow,
  Activity,
  FlaskConical,
  ScanSearch,
  Wrench,
  SquareTerminal,
  History,
  Settings,
];
const names: any = {
  gateway: "API Gateway",
  order: "Order",
  payment: "Payment",
  inventory: "Inventory",
  user: "User",
};
const desc: any = {
  gateway: "Accepts synthetic checkout requests",
  order: "Validates and coordinates checkout",
  payment: "Records synthetic charges",
  inventory: "Checks stock",
  user: "Validates synthetic accounts",
};
async function api(path: string, body?: any) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Pilot": "1" },
          body: JSON.stringify(body),
        },
  );
  if (!r.ok) throw Error((await r.json()).detail || r.statusText);
  return r.json();
}
function Raw({ value, title = "View data" }: any) {
  return (
    <details>
      <summary>{title}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
function Panel({ title, children, action }: any) {
  return (
    <section>
      <header>
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}
function Topology({ sys, run, base }: any) {
  const [node, pick] = useState("order");
  const live = run?.live,
    fault = live?.fault;
  const edges: any[] = [],
    coords: any = {
      gateway: [0, 115],
      order: [225, 115],
      payment: [460, 0],
      inventory: [460, 115],
      user: [460, 230],
    };
  const traces = base?.traces || [];
  const nodes = Object.keys(sys.services).map((id) => {
    const [x, y] = coords[id],
      m = live?.services[id]?.count ? live.services[id] : base?.services?.[id];
    const status =
      fault && (fault === "duplicate" ? "gateway" : "payment") === id
        ? "Under experiment"
        : m?.error_pct === 100
          ? "Unavailable"
          : m?.failed || m?.p95 > 200
            ? "Degraded"
            : "Healthy";
    sys.services[id].dependencies.forEach((target: string) => {
      const seen = traces.some(
        (r: any) => r.service === target && r.source === id,
      );
      edges.push({
        id: id + target,
        source: id,
        target,
        type: "smoothstep",
        animated: !!fault,
        markerEnd: { type: MarkerType.ArrowClosed, color: "#9785ff" },
        style: {
          stroke: seen ? "#9983ff" : "#677082",
          strokeDasharray: seen ? "" : "5 5",
          strokeWidth: 1.6,
        },
      });
    });
    return {
      id,
      position: { x, y },
      sourcePosition: "right" as any,
      targetPosition: "left" as any,
      data: {
        label: (
          <div className="text-left">
            <b className="flex gap-2 items-center">
              <Server size={15} />
              {names[id]}
            </b>
            <small
              style={{ color: status === "Healthy" ? "#59d5ac" : "#ffb458" }}
            >
              ● {status}
            </small>
          </div>
        ),
      },
      style: {
        borderColor: id === node ? "#a892ff" : "#39404e",
        background: "#20232e",
        color: "white",
        borderRadius: 9,
        width: 155,
        padding: 13,
      },
    };
  });
  let m = live?.services[node]?.count
    ? live.services[node]
    : base?.services?.[node];
  return (
    <Panel
      title="Service dependencies"
      action={<small>┄ Declared　 ━ Observed</small>}
    >
      <div className="map">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          nodesDraggable={false}
          nodesConnectable={false}
          onNodeClick={(_, n) => pick(n.id)}
        >
          <Background color="#424354" gap={19} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="p-4">
        <b>{names[node]}</b> · {desc[node]}
        <p>
          Calls{" "}
          {sys.services[node].dependencies.join(", ") ||
            "no downstream services"}
          　 ·　P95 {m?.p95 ?? (node === "gateway" ? base?.p95 : null) ?? "—"}{" "}
          ms　 ·　Errors {m?.failed ?? "—"}　 ·　Fault {fault || "none"}
        </p>
        {live && <Raw value={live.config} title="Order policy" />}
      </div>
    </Panel>
  );
}
function Metrics({ s }: any) {
  const [metric, set] = useState("p95");
  const rows = [
    s.baseline,
    ...(s.history || []).map((h: any) => h.metrics),
    s.verification?.metrics,
  ]
    .map((r, i) => ({
      ...r,
      name:
        i === 0
          ? "Baseline"
          : i > (s.history?.length ?? 0)
            ? "Replay"
            : "Test " + i,
    }))
    .filter((r) => r.count);
  if (!rows.length) return <p>Waiting for measured orders.</p>;
  return (
    <Panel
      title="Measured outcomes"
      action={
        <select
          aria-label="Metric"
          value={metric}
          onChange={(e) => set(e.target.value)}
        >
          {[
            "p95",
            "p50",
            "mean",
            "availability",
            "error_pct",
            "retries",
            "timeouts",
            "duplicates",
            "late_charges",
            "recovery_ms",
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      }
    >
      <ResponsiveContainer width="100%" height={205}>
        <BarChart data={rows} margin={{ top: 22, right: 30 }}>
          <XAxis dataKey="name" />
          <YAxis />
          <Tooltip contentStyle={{ background: "#161821" }} cursor={false} />
          <Bar dataKey={metric} maxBarSize={60} radius={[5, 5, 0, 0]}>
            {rows.map((r, i) => (
              <Cell
                key={i}
                fill={
                  i === 0
                    ? "#9083fd"
                    : r.name === "Replay"
                      ? "#54c9aa"
                      : "#edaa65"
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="p-4">
        Latency in ms · Availability and errors in % · Four orders per sample
        {rows.map((r) => (
          <Raw
            key={r.name}
            title={
              r.name +
              " · " +
              r.success +
              "/4 successful · " +
              r.p95 +
              " ms P95"
            }
            value={r}
          />
        ))}
      </div>
    </Panel>
  );
}
function App() {
  const [page, go] = useState(0),
    [sys, system] = useState<any>(),
    [run, show] = useState<any>(),
    [list, history] = useState<any[]>([]),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [base, sample] = useState<any>(),
    [open, toggle] = useState(false);
  const s = run?.state || {},
    pending = run?.pending,
    running = s.status === "Running",
    tests = s.history || [];
  async function act(fn: () => Promise<any>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const refresh = async () => history(await api("runs"));
  const load = () =>
    act(async () => {
      system(await api("system"));
      const l = await api("runs");
      history(l);
      show(l.length ? await api("runs/" + l[0].id) : undefined);
    });
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!running) return;
    const es = new EventSource("/api/runs/" + run.id + "/events");
    es.onmessage = (e) => {
      const r = JSON.parse(e.data);
      show(r);
      warn("");
      if (r.state.status !== "Running") {
        es.close();
        refresh().catch((e) => warn(e.message));
      }
    };
    es.onerror = () => warn("Stream interrupted. Reconnecting…");
    return () => es.close();
  }, [run?.id, running]);
  const start = () =>
    act(async () => {
      const { id } = await api("runs", {});
      show(await api("runs/" + id));
      go(2);
      await refresh();
    });
  const stop = () =>
    act(async () => {
      show(await api("runs/" + run.id + "/stop", {}));
      await refresh();
    });
  const decide = (approve: boolean) =>
    act(async () => {
      await api("runs/" + run.id + "/decision", {
        approve,
        token: pending.token,
      });
      show(await api("runs/" + run.id));
    });
  const topology = sys && (
    <Topology sys={sys} run={run} base={s.baseline || base} />
  );
  const recent = (
    <Panel title="Recent investigations">
      {!list.length && (
        <p className="p-6">
          No investigations yet. Start a run to collect evidence.
        </p>
      )}
      {list.map((r) => (
        <button
          className="row w-full"
          key={r.id}
          disabled={running && r.id !== run.id}
          onClick={() =>
            act(async () => {
              show(await api("runs/" + r.id));
              go(2);
            })
          }
        >
          <code>{r.id.slice(0, 8)}</code>
          {r.created}
          <b>{r.status}</b>
          <ArrowRight size={15} />
        </button>
      ))}
    </Panel>
  );
  const timeline = (
    <Panel
      title="Execution timeline"
      action={<small>{run?.id.slice(0, 8)}</small>}
    >
      {!run?.events.length && (
        <p className="p-5">Agent and tool activity will appear here.</p>
      )}
      {run?.events
        .slice()
        .reverse()
        .map((e: any, i: number) => (
          <div
            key={run.id + "-" + (run.events.length - i)}
            className="row event"
          >
            <small>
              {e.error
                ? "ERROR"
                : e.call_number
                  ? "LLM · " + e.call_number
                  : e.result || e.parameters
                    ? "MCP"
                    : "EVENT " + (run.events.length - i)}
            </small>
            <code>{e.time}s</code>
            <Raw
              title={
                e.label +
                (e.usage?.total_tokens != null
                  ? " · " + e.usage.total_tokens + " tokens"
                  : "") +
                (e.ms != null ? " · " + e.ms + " ms" : "")
              }
              value={e}
            />
            {e.tools?.length > 0 && (
              <p>Requested {e.tools.map((t: any) => t.name).join(", ")}</p>
            )}
            {e.result && (
              <p>
                {e.result.count != null
                  ? e.result.success +
                    "/" +
                    e.result.count +
                    " successful · " +
                    e.result.p95 +
                    " ms P95"
                  : e.result.verdict ||
                    Object.keys(e.result).slice(0, 5).join(" · ")}
              </p>
            )}
          </div>
        ))}
    </Panel>
  );
  const proposals = (
    <Panel title="Competing hypotheses" action={<small>Heuristic score</small>}>
      {!s.ranking?.length && (
        <p className="p-5">Waiting for the analyst to rank experiments.</p>
      )}
      {s.ranking?.map((c: any, i: number) => (
        <article key={i}>
          <b>
            {i ? "" : "Selected · "}
            {c.fault}　 {c.score}
          </b>
          <div className="score">
            <span
              style={{
                width: Math.max(0, Math.min(100, (c.score / 3) * 100)) + "%",
              }}
            />
          </div>
          <h3>{c.hypothesis}</h3>
          <p>{c.reason}</p>
          <small>
            Gain {c.gain} · Impact {c.impact} · Uncertainty{" "}
            {c.uncertainty.toFixed(2)} · Cost {c.cost} · Risk {c.risk}
          </small>
          <Raw title="Expected signal & scoring inputs" value={c} />
        </article>
      ))}
    </Panel>
  );
  const findings = (
    <Panel title="Evidence & findings">
      {!tests.length && <p className="p-5">No experiments completed.</p>}
      {tests.map((h: any) => (
        <article key={h.id}>
          <b>
            {h.target} / {h.fault} · {h.finding?.severity}
          </b>
          <h3>
            {h.finding?.title ||
              (running ? "Collecting evidence" : "No diagnosis recorded")}
          </h3>
          <p>{h.finding?.description}</p>
          {h.finding && (
            <>
              Confidence {Math.round(h.finding.confidence * 100)}% ·{" "}
              {h.id === s.diagnosis?.experiment
                ? s.repair?.policy || "Pending"
                : "Exploratory"}{" "}
              ·{" "}
              {h.id === s.diagnosis?.experiment
                ? s.verification?.verdict || "Unverified"
                : "Unverified"}
              <Raw
                title="Supporting and conflicting evidence"
                value={h.finding}
              />
            </>
          )}
          <Raw title="Experiment & HTTP traces" value={h} />
        </article>
      ))}
    </Panel>
  );
  const original = tests.at(-1)?.metrics;
  const repair = (
    <Panel title="Repair & verification">
      <article>
        {s.repair ? (
          <>
            <h3>
              {s.repair.policy} ·{" "}
              {s.verification?.verdict ||
                (running ? "Awaiting verification" : "Unverified")}
            </h3>
            <p>{s.repair.reason}</p>
            <Raw title="Configuration changes" value={s.repair} />
            {s.verification && original && (
              <>
                <p>
                  Primary measure · {s.verification.objective} ·{" "}
                  {s.verification.before} → {s.verification.after}
                </p>
                <table className="compare">
                  <thead>
                    <tr>
                      <th>Same fault</th>
                      <th>Before</th>
                      <th>Replay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries({
                      success: "Successful orders",
                      p95: "P95 (ms)",
                      duplicates: "Duplicate charges",
                      late_charges: "Late charges",
                      retries: "Retries",
                      recovery_ms: "Recovery (ms)",
                    }).map(([field, label]) => (
                      <tr key={field}>
                        <td>{label}</td>
                        <td>{original[field] ?? "Failed"}</td>
                        <td>{s.verification.metrics[field] ?? "Failed"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>
                  Four orders per test. Check side effects before accepting the
                  result.
                </p>
              </>
            )}
          </>
        ) : (
          "No repair proposed yet."
        )}
      </article>
    </Panel>
  );
  const metrics = <Metrics s={s} />;
  const p = pending?.proposal;
  return (
    <>
      <aside className={open ? "visibleNav" : ""}>
        <h1>
          <Orbit color="#a38aff" size={30} />
          ChaosPilot
        </h1>
        <a href="/">← Applications</a>
        <small>INTERACTIVE DEMO</small>
        {pages.map((n, i) => {
          const Icon = icons[i];
          return (
            <button
              key={n}
              className={page === i ? "current" : ""}
              onClick={() => {
                go(i);
                toggle(false);
              }}
            >
              <Icon size={17} />
              {n}
              {i === 2 && pending ? " •" : ""}
            </button>
          );
        })}
        <footer>
          {sys?.configured
            ? "● Cloud model configured"
            : "○ Model key required"}
          <p>{sys?.model}</p>
        </footer>
      </aside>
      <main>
        <nav>
          <button
            aria-label="Menu"
            className="mobile"
            onClick={() => toggle(!open)}
          >
            <Menu />
          </button>
          <span>Resilience lab　 /　 {pages[page]}</span>
          <b style={{ marginLeft: "auto" }}>Commerce sandbox</b>
          <button
            disabled={busy || running}
            onClick={() =>
              running
                ? stop()
                : act(async () => {
                    show(undefined);
                    sample(undefined);
                    system(await api("system"));
                    go(0);
                  })
            }
          >
            <RotateCcw size={15} />
            Reset
          </button>
        </nav>
        <div className="content">
          <div className="flex justify-between gap-4 flex-wrap items-center mb-6">
            <div>
              <h1>{pages[page]}</h1>
              <p>
                {page === 0
                  ? "Start a guided investigation. Review each proposal before the sandbox changes."
                  : s.status || "Commerce sandbox"}
              </p>
            </div>
            <div className="flex gap-2 flex-wrap">
              {run && (
                <a href={"/api/runs/" + run.id} download="investigation.json">
                  <Download size={16} />
                  JSON
                </a>
              )}
              {running ? (
                <button className="danger" disabled={busy} onClick={stop}>
                  <Square size={14} />
                  Stop investigation
                </button>
              ) : (
                <button disabled={busy} className="primary" onClick={start}>
                  <Play size={15} />
                  {s.status === "Failed"
                    ? "Retry investigation"
                    : "Start Resilience Investigation"}
                </button>
              )}
            </div>
          </div>
          {busy && <progress aria-label="Working" />}
          {run && (
            <div className="runbar" role="status">
              <b
                className={
                  pending ? "pending" : s.status === "Failed" ? "bad" : "ok"
                }
              >
                {pending ? "Waiting for your approval" : s.status}
              </b>
              <span>
                {s.steps} steps ·{" "}
                {run.events.filter((e: any) => e.result).length} MCP results
              </span>
              <span>{run.events.at(-1)?.label}</span>
              {s.verification && (
                <button onClick={() => go(5)}>
                  View verdict · {s.verification.verdict} →
                </button>
              )}
            </div>
          )}
          {(error || s.error) && (
            <article role="alert">
              {error || s.error}
              <button onClick={load}>Refresh</button>
            </article>
          )}
          {pending && (
            <section
              className="approval"
              role="region"
              aria-label="Approval required"
            >
              <article>
                <b>Approval required · {pending.kind}</b>
                <h3>
                  {p.fault || p.policy}　{p.target || "order"}　{p.intensity}
                </h3>
                <p>
                  {p.hypothesis && (
                    <>
                      <strong>AI prediction · unverified</strong> {p.hypothesis}
                      <br />
                    </>
                  )}{" "}
                  {p.reason}
                </p>
                <p>
                  {p.expected}{" "}
                  {p.limits && (
                    <>
                      <br />
                      <strong>Enforced limits · {p.intensity}</strong> ·{" "}
                      {p.limits}
                    </>
                  )}
                </p>
                {p.changes && (
                  <>
                    <p>Replay {p.replay} once under the same limits</p>
                    {Object.keys(p.changes).map((k) => (
                      <div key={k}>
                        {k}　{String(p.before[k])} → {String(p.changes[k])}
                      </div>
                    ))}
                  </>
                )}
                <div className="flex flex-wrap gap-3 mt-4">
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() => decide(true)}
                  >
                    Approve {pending.kind}
                  </button>
                  <button disabled={busy} onClick={() => decide(false)}>
                    Reject
                  </button>
                </div>
              </article>
            </section>
          )}
          {sys &&
            [
              <>
                <div className="stats">
                  {[
                    ["Active services", Object.keys(sys.services).length],
                    ["Experiments", tests.length],
                    [
                      "Findings",
                      tests.filter((h: any) => h.finding && !h.finding.more)
                        .length,
                    ],
                    ["Pending approvals", pending ? 1 : 0],
                  ].map(([k, v]) => (
                    <section key={k}>
                      <p>{k}</p>
                      <h1>{v}</h1>
                    </section>
                  ))}
                </div>
                <div className="split">
                  {topology}
                  <div>
                    <Panel title="System health">
                      <article>
                        <h3>
                          {run?.live?.fault
                            ? "Experiment active"
                            : Object.keys(sys.services).length +
                              " services responding"}
                        </h3>
                        <p>
                          {s.verification?.verdict || "No verified assessment"}
                        </p>
                        <button
                          disabled={busy}
                          onClick={() =>
                            act(async () =>
                              sample((await api("preview")).metrics),
                            )
                          }
                        >
                          Sample normal traffic <Activity size={16} />
                        </button>
                        {base && (
                          <Raw
                            title={
                              base.success +
                              "/4 orders · " +
                              base.p95 +
                              " ms P95"
                            }
                            value={base}
                          />
                        )}
                      </article>
                    </Panel>
                    {recent}
                  </div>
                </div>
              </>,
              topology,
              <>
                <div className="split">
                  <div>
                    {topology}
                    {proposals}
                    {findings}
                    {repair}
                    {metrics}
                  </div>
                  {timeline}
                </div>
              </>,
              <>
                {proposals}
                {metrics}
                {findings}
              </>,
              <>
                {findings}
                {repair}
                {metrics}
              </>,
              <>
                {repair}
                {metrics}
              </>,
              timeline,
              recent,
              <Panel title="Sandbox settings">
                <article>
                  Model · {sys.model}
                  <p>
                    {sys.configured
                      ? "Configured"
                      : "Set MODEL_KEY in the server environment."}
                  </p>
                  3 experiments · 20 model requests · 10 minutes including
                  approvals
                  <p>
                    Stop cancels the current run. Reset clears the view and
                    preserves history. Finished runs roll back automatically.
                  </p>
                </article>
              </Panel>,
            ][page]}
        </div>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  new URLSearchParams(location.search).has("demo") ? <App /> : <Workspace />,
);

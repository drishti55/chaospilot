import React, { useState, useEffect } from "react";
import { ReactFlow, Background, Controls, MarkerType } from "@xyflow/react";
import {
  Orbit,
  Plus,
  RefreshCw,
  Play,
  Network,
  ArrowUpRight,
} from "lucide-react";

async function request(path = "", body?: object) {
  const r = await fetch(
    "/api/apps" + path,
    body
      ? {
          method: "POST",
          headers: { "X-Pilot": "1", "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) throw Error("Could not access application (" + r.status + ")");
  return r.json();
}
function Graph({ t }: { t: any }) {
  const entries = Object.entries<any>(t.nodes);
  const nodes = entries.map(([id, n], i) => ({
    id,
    position: {
      x:
        Math.cos((i * 2 * Math.PI) / entries.length) *
        Math.max(230, entries.length * 45),
      y:
        Math.sin((i * 2 * Math.PI) / entries.length) *
        Math.max(120, entries.length * 30),
    },
    data: {
      label: (
        <>
          <b>{id}</b>
          <p>{n.health}</p>
        </>
      ),
    },
    style: {
      background: "#222338",
      color: "white",
      border: "1px solid #8274cb",
      borderRadius: 10,
    },
  }));
  const edges = t.edges.map((e: any, i: number) => ({
    ...e,
    id: String(i),
    label: e.kind,
    markerEnd: { type: MarkerType.ArrowClosed },
    style: {
      stroke: e.kind.startsWith("observed") ? "#47e3c0" : "#aea4ed",
      strokeWidth: 2,
      strokeDasharray: e.kind === "inferred" ? "5 5" : undefined,
    },
  }));
  return (
    <>
      <div style={{ height: 310 }}>
        <ReactFlow
          nodes={nodes}
          edges={edges.filter(
            (e: any, i: number) =>
              !edges
                .slice(i + 1)
                .some(
                  (z: any) => z.source === e.source && z.target === e.target,
                ),
          )}
          fitView
          nodesConnectable={false}
          colorMode="dark"
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>
      {edges.map((e: any) => (
        <p key={e.id}>
          {e.source} → {e.target} · {e.kind}
        </p>
      ))}
    </>
  );
}
export default function Workspace() {
  const [apps, setApps] = useState<any[]>([]),
    [id, select] = useState(""),
    [rows, setRows] = useState<any[]>([]),
    [index, pick] = useState(0),
    [key, setKey] = useState<any>(),
    [err, error] = useState(""),
    [loading, load] = useState(true),
    [saving, save] = useState(false),
    [copied, copy] = useState(false),
    [tick, refresh] = useState(0);
  useEffect(() => {
    load(true);
    error("");
    request()
      .then((a) => {
        setApps(a);
        select(a[0]?.id || "");
      })
      .catch((e) => error(e.message))
      .finally(() => load(false));
  }, []);
  useEffect(() => {
    let current = true;
    setRows([]);
    pick(0);
    if (id) {
      load(true);
      error("");
      request("/" + id)
        .then((r) => {
          if (current) setRows(r);
        })
        .catch((e) => {
          if (current) error(e.message);
        })
        .finally(() => {
          if (current) load(false);
        });
    }
    return () => {
      current = false;
    };
  }, [id, tick]);
  const data = rows[index]?.data;
  return (
    <div className="workspace">
      <nav>
        <Orbit color="#b197ff" /> <b>ChaosPilot</b>
        <span style={{ flex: 1 }} />{" "}
        <a
          href="https://github.com/drishti55/chaospilot"
          target="_blank"
          rel="noreferrer"
        >
          Source <ArrowUpRight size={15} />
        </a>
      </nav>
      <div className="desk">
        <div className="intro">
          <small>RESILIENCE INVESTIGATIONS</small>
          <h1>What happens when a dependency fails?</h1>
          <p>
            Test a failure, follow the evidence and replay the same conditions
            to check a repair.
          </p>
        </div>
        <div className="choices">
          <section>
            <Play size={22} />
            <h2>Explore the checkout sandbox</h2>
            <p>
              Watch three AI roles plan and investigate a fault. You approve the
              experiment and repair. No setup or API key.
            </p>
            <a className="primary" href="?demo">
              Try Interactive Demo →
            </a>
          </section>
          <section>
            <Network size={22} />
            <h2>Investigate your own services</h2>
            <p>
              Use a dedicated Docker Compose staging stack. Keep execution and
              approvals on your machine.
            </p>
            <a
              href="#connect"
              onClick={() => document.getElementById("appname")?.focus()}
            >
              Connect an Application →
            </a>
          </section>
        </div>
        <a
          className="recording"
          href="https://github.com/drishti55/chaospilot/blob/36d90c5/case-study/RESULTS.md"
          target="_blank"
          rel="noreferrer"
        >
          <small>RECORDED CASE STUDY</small>
          <b>Flask + MongoDB</b> Timely 503 responses under stall · 0/3 → 3/3{" "}
          <ArrowUpRight size={16} />
        </a>
        <h2 id="connect">Staging applications</h2>
        {loading && <p role="status">Loading workspace…</p>}
        {!loading && !apps.length && !err && (
          <p>
            Register your first application to get a connector token and setup
            instructions.
          </p>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const name = String(new FormData(form).get("name")).trim();
            if (!name || saving) return;
            save(true);
            error("");
            copy(false);
            try {
              const k = await request("", { name });
              setApps((old) => [...old, { id: k.id, name }]);
              setKey(k);
              select(k.id);
              form.reset();
            } catch (e) {
              error(String(e));
            } finally {
              save(false);
            }
          }}
        >
          <input
            id="appname"
            required
            maxLength={80}
            placeholder="Application name"
            aria-label="Application name"
            name="name"
          />
          <button disabled={loading || saving} className="primary">
            <Plus size={16} />{" "}
            {saving ? "Registering…" : "Register application"}
          </button>
        </form>
        {err && (
          <div role="alert">
            {err}{" "}
            <button onClick={() => location.reload()}>
              Retry loading workspace
            </button>
          </div>
        )}
        {id && (
          <>
            <div className="row">
              <select
                aria-label="Application"
                value={id}
                onChange={(e) => select(e.target.value)}
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button onClick={() => refresh(tick + 1)}>
                <RefreshCw size={14} /> Refresh history
              </button>
            </div>
            {!data && !loading && !err && (
              <p>
                No published reports yet. Follow the steps below, then refresh
                history.
              </p>
            )}
            <details open={!data}>
              <summary>Connect your staging environment</summary>
              <p>
                1. Download and inspect the connector on your staging machine.
                Use Python 3.11+, Docker Compose and a dedicated test
                deployment.
              </p>
              <a href="/api/connector.zip" download>
                Download connector (.zip)
              </a>
              <pre>{`unzip chaospilot.zip -d chaospilot
cd chaospilot
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export RELAY_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(40))')"
python -m connector.setup /absolute/path/to/compose.yaml`}</pre>
              <p>
                2. Review staging.json and pilot.override.yaml. Run the
                generated Compose command only on your dedicated staging stack.
                Keep this terminal open.
              </p>
              <p>
                3. Save this write-only token as PILOT_TOKEN. It disappears on
                reload. Set GROQ_API_KEY locally for AI analysis.
              </p>
              {key?.id === id && (
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(key.token);
                      copy(true);
                    } catch {
                      error(
                        "Clipboard unavailable. Allow clipboard access and try again.",
                      );
                    }
                  }}
                >
                  {copied ? "Token copied" : "Copy connector token"}
                </button>
              )}
              <p>
                4. Replace the manifest path below. Approve each test locally,
                review the report before publishing and refresh history here.
              </p>
              <pre>
                python -m connector /absolute/path/to/compose.yaml staging.json
                --overlay pilot.override.yaml --ai --publish {location.origin}
                /api/apps/{id}
              </pre>
              <p>
                For source review, append --repo /path/to/repo --source
                relative/file.py. After a manual repair, append --replay
                staging-ORIGINAL_ID.json with the original policy.
              </p>
            </details>
            {data && (
              <>
                <h2>
                  {data.project} · Recorded{" "}
                  {new Date(rows[index].created).toLocaleString()}
                </h2>
                <select
                  aria-label="Investigation history"
                  value={index}
                  onChange={(e) => pick(Number(e.target.value))}
                >
                  {rows.map((r, i) => (
                    <option key={r.id} value={i}>
                      {new Date(r.created).toLocaleString()} ·{" "}
                      {r.data.plan?.fault || "Baseline"} · {r.data.verdict}
                    </option>
                  ))}
                </select>
                <section>
                  <small>
                    PUBLISHED REPORT · {data.plan?.fault || "BASELINE"}
                  </small>
                  <h1>{data.verdict}</h1>
                  {data.replay_of && (
                    <p>
                      Replay of {data.replay_of} ·{" "}
                      {data.prior.filter((x: any) => x.passed).length}/
                      {data.prior.length} previously passed
                    </p>
                  )}
                  <p>{data.plan?.hypothesis}</p>
                  <div className="phases">
                    {["baseline", "experiment", "recovery"].map(
                      (k) =>
                        data[k] && (
                          <div className="phase" key={k}>
                            <b>
                              {k} · {data[k].passed}/{data[k].total} passed
                            </b>
                            {data[k].rows.map((r: any, i: number) => (
                              <p key={i}>
                                {data.topology.probes[i].path} ·{" "}
                                {r.status ?? r.error} · {r.ms} ms ·{" "}
                                <strong className={r.passed ? "ok" : "bad"}>
                                  {r.passed ? "Pass" : "Fail"}
                                </strong>
                              </p>
                            ))}
                          </div>
                        ),
                    )}
                  </div>
                  {data.usage?.length > 0 && (
                    <details>
                      <summary>Model and MCP calls</summary>
                      {data.usage.map((u: any, i: number) => (
                        <p key={i}>
                          {u.role} · {u.tokens ?? "unreported"} tokens ·{" "}
                          {u.ms != null ? u.ms + " ms" : "timing unavailable"}{" "}
                          {u.error}
                        </p>
                      ))}
                      {data.calls?.map((c: any, i: number) => (
                        <p key={i}>
                          {c.tool} · {c.ms} ms {c.error}
                        </p>
                      ))}
                    </details>
                  )}
                  {data.finding && (
                    <>
                      <h3>Investigation notes</h3>
                      <p>
                        {data.finding.diagnosis} {data.finding.uncertainty}
                      </p>
                      {data.finding.path && (
                        <code>
                          {data.finding.path}:{data.finding.line}{" "}
                          {data.finding.function}
                        </code>
                      )}
                      <h3>Suggested repair · manual review</h3>
                      <p>
                        {data.finding.recommendation ||
                          "No recommendation available."}
                      </p>
                    </>
                  )}
                </section>
                <section>
                  <h2>Service topology</h2>
                  <Graph key={rows[index].id} t={data.topology} />
                </section>
                <details>
                  <summary>Evidence, traces and logs</summary>
                  <pre>{JSON.stringify(data, null, 2)}</pre>
                </details>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

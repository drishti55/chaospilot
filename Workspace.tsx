import React, { useState, useEffect } from "react";
import { ReactFlow, Background, Controls, MarkerType } from "@xyflow/react";
import { Orbit, Plus, Play, ArrowUpRight } from "lucide-react";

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
async function api(path: string, body?: object) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "X-Pilot": "1", "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) {
    const detail = await r.json().catch(() => ({}));
    throw Error(
      typeof detail.detail === "string"
        ? detail.detail
        : "Request failed (" + r.status + ")",
    );
  }
  return r.json();
}
function Measurement({ label, m }: any) {
  if (!m) return null;
  return (
    <div className="reading">
      <b>{label}</b>
      <span
        className={!m.valid ? "pending" : m.passed === m.total ? "ok" : "bad"}
      >
        {!m.valid ? "Inconclusive" : m.passed + " / " + m.total + " passed"}
      </span>
      <p>
        {m.rows
          .map(
            (x: any) =>
              (x.status ?? x.error ?? "No response") + " · " + x.ms + " ms",
          )
          .join("   /   ")}
      </p>
    </div>
  );
}
function Investigation({ id }: { id: string }) {
  const [system, setSystem] = useState<any>(),
    [history, setHistory] = useState<any[]>([]),
    [run, setRun] = useState<any>(),
    [objective, setObjective] = useState("availability"),
    [err, warn] = useState(""),
    [busy, setBusy] = useState(true),
    [connection, setConnection] = useState("");
  const s = run?.state || {},
    pending = run?.pending,
    running = s.status === "Running",
    managed = id === "parcel",
    t = s.topology || system?.topology;
  const path = "runs?application=" + id;
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function load() {
    const list = await api(path);
    setHistory(list);
    if (list.length) setRun(await api("runs/" + list[0].id));
  }
  useEffect(() => {
    let live = true;
    const check = () =>
      api("apps/" + id + "/status")
        .then((x) => {
          if (live) setSystem(x);
        })
        .catch(() => {
          if (live) setSystem({ online: false });
        });
    check();
    const timer = setInterval(check, 10000);
    action(load);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);
  useEffect(() => {
    if (!running) return;
    const es = new EventSource("/api/runs/" + run.id + "/events");
    es.onmessage = (e) => {
      const next = JSON.parse(e.data);
      setConnection("");
      setRun(next);
      if (next.state.status !== "Running") {
        es.close();
        api(path)
          .then(setHistory)
          .catch((e) => warn(e.message));
      }
    };
    es.onerror = () => setConnection("Live stream interrupted. Reconnecting…");
    return () => es.close();
  }, [run?.id, running]);
  const decide = (approve: boolean) =>
    action(async () => {
      await api("runs/" + run.id + "/decision", {
        approve,
        token: pending.token,
      });
      setRun(await api("runs/" + run.id));
    });
  const start = () =>
    action(async () => {
      const job = await api(path + "&objective=" + objective, {});
      setRun(await api("runs/" + job.id));
    });
  const stop = () =>
    action(async () => {
      setRun(await api("runs/" + run.id + "/stop", {}));
      setHistory(await api(path));
    });
  const last = run?.events.at(-1)?.label;
  const waiting = last?.includes("retrying")
    ? last
    : pending
      ? "Your approval is required"
      : s.applied
        ? "Replaying the same fault"
        : s.experiment
          ? "Reviewing evidence"
          : s.experiment_approved
            ? "Measuring the fault and recovery"
            : s.baseline
              ? "Comparing possible failures"
              : "Measuring normal behavior";
  return (
    <>
      <section className="control">
        <div className="spread">
          <b className={system?.online ? "ok" : "pending"}>
            {system?.online
              ? "● Connected"
              : system
                ? "○ Offline"
                : "Checking connection…"}
          </b>
          <small>
            {managed ? "MANAGED TEST ENVIRONMENT" : "CUSTOMER STAGING"}
          </small>
        </div>
        <p>
          {system?.topology?.workload ||
            "Start the local connector to enable investigations."}
        </p>
        <div className="spread">
          <label>
            Investigate{" "}
            <select
              aria-label="Objective"
              value={objective}
              disabled={running || busy}
              onChange={(e) => setObjective(e.target.value)}
            >
              <option value="availability">Availability</option>
              <option value="latency">Response time</option>
              <option value="correctness">Response correctness</option>
            </select>
          </label>
          {running ? (
            <button className="danger" disabled={busy} onClick={stop}>
              Stop investigation
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy || !system?.online}
              onClick={start}
            >
              <Play size={16} />
              Start investigation
            </button>
          )}
        </div>
        {t && (
          <details>
            <summary>
              Service topology · {Object.keys(t.nodes).join(" / ")}
            </summary>
            <Graph t={t} />
          </details>
        )}
      </section>
      {busy && <progress aria-label="Loading" />}
      {err && (
        <div role="alert">
          {err}
          <button onClick={() => action(load)}>Retry loading</button>
        </div>
      )}
      {connection && <p role="alert">{connection}</p>}
      {history.length > 0 && (
        <label>
          Investigation history　
          <select
            aria-label="Investigation history"
            disabled={busy || running}
            value={run?.id || ""}
            onChange={(e) => {
              const target = e.target.value;
              action(async () => setRun(await api("runs/" + target)));
            }}
          >
            {running && !history.some((h) => h.id === run.id) && (
              <option value={run.id}>Live investigation</option>
            )}
            {history.map((h) => (
              <option key={h.id} value={h.id}>
                {h.created} · {h.status} · {h.id.slice(0, 6)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!run && !busy && !err && (
        <p>
          No investigations yet. Choose what matters most and start with a
          normal workload.
        </p>
      )}
      {run && (
        <section className="journey">
          <div className="spread">
            <small>
              {s.objective} · {run.id.slice(0, 8)}
            </small>
            <b role="status">{running ? waiting : s.status}</b>
          </div>
          {s.error && (
            <p role="alert">
              {s.error}. Check connection and provider availability, then start
              a new investigation.
            </p>
          )}
          <ol>
            <li>
              <h3>Normal behavior</h3>
              <Measurement label="Baseline" m={s.baseline} />
              {s.status === "Baseline failed" && (
                <p>
                  Normal checks did not pass or the relay saw no traffic. No
                  fault was applied.
                </p>
              )}
            </li>
            {s.plan && (
              <li>
                <h3>What could go wrong?</h3>
                <p>{s.plan.hypothesis}</p>
                <b>
                  Selected experiment · {s.plan.effect} on {s.topology.target}
                </b>
                <p>{s.plan.reason}</p>
                <details>
                  <summary>Compare hypotheses and scores</summary>
                  {s.ranking.map((x: any) => (
                    <article key={x.fault}>
                      <b>
                        {x.fault} · {x.score}
                      </b>
                      <p>{x.hypothesis}</p>Gain {x.gain} + impact {x.impact} +
                      uncertainty {x.uncertainty} − cost {x.cost} − risk{" "}
                      {x.risk}
                    </article>
                  ))}
                </details>
                {pending?.kind === "experiment" && (
                  <div className="consent">
                    <b>Approve one experiment?</b>
                    <p>
                      {managed
                        ? "Only this disposable run is affected. Two repeated lookups after warm-up."
                        : "All traffic on the authorized staging relay may be affected for up to eight seconds."}
                    </p>
                    <div className="spread">
                      <button
                        disabled={busy}
                        className="primary"
                        onClick={() => decide(true)}
                      >
                        Approve experiment
                      </button>
                      <button disabled={busy} onClick={() => decide(false)}>
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </li>
            )}
            {s.experiment && (
              <li>
                <h3>What happened?</h3>
                <Measurement label="During fault" m={s.experiment} />
                <Measurement label="After cleanup" m={s.recovery} />
                <b>
                  {s.replay_of ? "Compared to previous test · " : ""}
                  {s.outcome}
                </b>
                {s.replay_of && (
                  <p>
                    Compared with {s.replay_of.slice(0, 8)}. Any deployment was
                    external and has not been independently confirmed.
                  </p>
                )}
              </li>
            )}
            {s.finding && (
              <li>
                <h3>Likely cause</h3>
                <p>{s.finding.cause}</p>
                <p>{s.finding.evidence}</p>
                <p>Uncertainty · {s.finding.uncertainty}</p>
                <h3>Recommended change</h3>
                <p>{s.finding.recommendation}</p>
                {s.supported ? (
                  <>
                    <p>
                      Proposed scope · cache successful carrier estimates for 30
                      seconds. A warm response can be stale. Cold lookups remain
                      exposed.
                    </p>
                    {pending?.kind === "repair" && (
                      <div className="consent">
                        <b>
                          Enable the cache temporarily and repeat this test
                          once?
                        </b>
                        <div className="spread">
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() => decide(true)}
                          >
                            Approve repair
                          </button>
                          <button disabled={busy} onClick={() => decide(false)}>
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                    <p>
                      {s.applied
                        ? "Applied to disposable copy" +
                          (!running ? " · reset after run" : "")
                        : s.repair_approved
                          ? "Approved · application not confirmed"
                          : "Proposed only"}
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      Manual review only. No automatic change applied. Review
                      and deploy changes separately before replay.
                    </p>
                    {!managed && s.status === "Completed" && (
                      <button
                        disabled={busy || !system?.online}
                        onClick={() =>
                          action(async () => {
                            const job = await api(
                              path + "&replay=" + run.id,
                              {},
                            );
                            setRun(await api("runs/" + job.id));
                          })
                        }
                      >
                        Replay original test
                      </button>
                    )}
                  </>
                )}
              </li>
            )}
            {s.verification && (
              <li>
                <h3>Verification · {s.verification.verdict}</h3>
                <Measurement label="Before" m={s.experiment} />
                <Measurement label="Replay" m={s.verification.experiment} />
                <Measurement label="Recovery" m={s.verification.recovery} />
                <p>
                  {s.verification.experiment.cache_hits} cache hits. Direct
                  carrier probe during replay · HTTP{" "}
                  {s.verification.experiment.witness.status} in{" "}
                  {s.verification.experiment.witness.ms} ms.
                </p>
              </li>
            )}
          </ol>
          <details>
            <summary>
              Execution steps, AI calls and MCP results · {run.events.length}{" "}
              events
            </summary>
            {run.events.map((e: any, i: number) => (
              <details key={i}>
                <summary>
                  {e.time}s · {e.label}{" "}
                  {e.ms != null ? " · " + e.ms + " ms" : ""}{" "}
                  {e.usage?.total_tokens
                    ? " · " + e.usage.total_tokens + " tokens"
                    : ""}
                </summary>
                <pre>{JSON.stringify(e, null, 2)}</pre>
              </details>
            ))}
          </details>
          <details>
            <summary>Configuration, evidence and traces</summary>
            <pre>{JSON.stringify(s, null, 2)}</pre>
          </details>
        </section>
      )}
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
        select("parcel");
      })
      .catch((e) => error(e.message))
      .finally(() => load(false));
  }, []);
  useEffect(() => {
    let current = true;
    setRows([]);
    pick(0);
    if (id && id !== "parcel") {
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
          <small>RESILIENCE WORKSPACE</small>
          <h1>Applications</h1>
          <p>
            Find out how a service handles failure. Approve the test, inspect
            the evidence and check a repair.
          </p>
        </div>
        <div className="spread">
          <label>
            Application　
            <select
              aria-label="Application"
              value={id}
              onChange={(e) => select(e.target.value)}
            >
              <option value="parcel">ParcelFlow · managed evaluation</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · staging
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              const d = document.getElementById("add") as HTMLDetailsElement;
              d.open = true;
              document.getElementById("appname")?.focus();
            }}
          >
            <Plus size={16} />
            Connect an application
          </button>
        </div>
        <details id="add">
          <summary>Register a staging connector</summary>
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
                (document.getElementById("add") as HTMLDetailsElement).open =
                  false;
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
        </details>
        {loading && <progress />}
        {err && (
          <div role="alert">
            {err}{" "}
            <button onClick={() => location.reload()}>
              Retry loading workspace
            </button>
          </div>
        )}
        {id === "parcel" && (
          <p>
            Disposable shipment tracker · Testing only. No installation or API
            key required. All changes reset after each run.
          </p>
        )}
        {id && <Investigation key={id} id={id} />}
        {id && id !== "parcel" && (
          <>
            <details open={key?.id === id}>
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
                3. Store the private application token locally as PILOT_TOKEN.
                Copy it before reloading. Never share it.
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
                4. Authorize only read-only staging probes, no logs. Start this
                outbound worker once. Review the scope in your terminal. The
                dashboard will show Connected within ten seconds.
              </p>
              <pre>
                python -m connector /absolute/path/to/compose.yaml staging.json
                --overlay pilot.override.yaml --connect {location.origin}
                /api/apps/{id}
              </pre>
              <p>
                Keep this terminal open. Reconnect after one hour. The browser
                controls approved investigations. Review and deploy any code
                changes locally.
              </p>
            </details>
            <button onClick={() => refresh(tick + 1)}>
              Refresh imported CLI reports
            </button>
            {data && (
              <>
                <h2>
                  {data.project} · Recorded{" "}
                  {new Date(rows[index].created).toLocaleString()}
                </h2>
                <select
                  aria-label="Imported reports"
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
        <a href="?demo">Previous checkout sandbox</a>{" "}
      </div>
    </div>
  );
}

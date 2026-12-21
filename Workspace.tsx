import Home from "./Home";
import WebsiteCheck from "./WebsiteCheck";
import { useState, useEffect, Children } from "react";
import {
  Network,
  Server,
  Trash2,
  Orbit,
  LayoutDashboard,
  Boxes,
  ListChecks,
  Activity,
  Wrench,
  History,
  Settings,
  ArrowRight,
  Copy,
  ChevronUp,
  ChevronDown,
  Square,
} from "lucide-react";
import {
  catalog,
  goals,
  MapView,
  Scope,
  ApprovalStory,
  outcome,
  summary,
  Routes,
  Result,
  Technical,
  score,
  name,
} from "./Evidence";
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
function KeySettings() {
  const [status, update] = useState<any>(null);
  const [busy, wait] = useState(false);
  const [message, notify] = useState("");
  useEffect(() => {
    let live = true;
    const check = () =>
      api("settings/key")
        .then((v) => {
          if (live) update(v);
        })
        .catch(() => {
          if (live) notify("Couldn’t load key settings.");
        });
    check();
    const timer = setInterval(check, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  async function change(form?: HTMLFormElement) {
    if (busy) return;
    wait(true);
    notify("");
    const input = form?.querySelector("input");
    try {
      const next = await api(
        "settings/key",
        input ? { key: input.value.trim() } : { remove: true },
      );
      update(next);
      notify(
        input
          ? "Key verified. The next AI step will use it. Finished runs won’t restart."
          : "Personal key removed.",
      );
    } catch (e) {
      notify(e.message);
    } finally {
      if (input) input.value = "";
      wait(false);
    }
  }
  return (
    <div className="request-box">
      <b>Groq API key</b>
      <span>
        {!status
          ? "Checking…"
          : status.personal
            ? "Personal key active until " +
              new Date(status.expires * 1000).toLocaleTimeString()
            : status.configured
              ? "Using the workspace key"
              : "No key configured"}
      </span>
      <small>
        Use your own Groq account for this browser session. ChaosPilot keeps the
        key in server memory for up to an hour or until restart. Groq usage
        limits and charges apply.
      </small>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          change(e.currentTarget);
        }}
      >
        <input
          type="password"
          aria-label="Groq API key"
          maxLength={204}
          placeholder="gsk_…"
          required
          autoComplete="off"
          disabled={busy}
        />
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Verify and use key"}
        </button>
        {status?.personal && (
          <button type="button" disabled={busy} onClick={() => change()}>
            Remove my key
          </button>
        )}
      </form>
      <span role="status">{message}</span>
    </div>
  );
}

const pages = [
  "Overview",
  "Applications",
  "Test planner",
  "Investigations",
  "Findings and fixes",
  "History",
  "Settings",
];
const paths = [
  "overview",
  "applications",
  "planner",
  "investigations",
  "findings",
  "history",
  "settings",
];
function route() {
  if (!location.hash || location.hash === "#/home")
    return { page: -1, tab: undefined };
  if (location.hash === "#/workspace") return { page: -2, tab: undefined };
  const [slug, tab] = location.hash.slice(2).split("/");
  return { page: Math.max(0, paths.indexOf(slug)), tab };
}
function go(page: number, tab = "") {
  location.hash = "/" + paths[page] + (tab ? "/" + tab : "");
}
const icons = [
  LayoutDashboard,
  Boxes,
  ListChecks,
  Activity,
  Wrench,
  History,
  Settings,
];
function CopyLine({ value, secret = false, label = "" }: any) {
  const [state, set] = useState("");
  return (
    <div className={label ? "copy-action" : "line"}>
      {!label && !secret && <code>{value}</code>}
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
            setTimeout(() => set(""), 1600);
          } catch {
            set("Allow clipboard access");
          }
        }}
      >
        <Copy />
        {state || label || (secret ? "Copy connector token" : "Copy")}
      </button>
    </div>
  );
}
function Setup({ name, id, token, online, rotate, busy }: any) {
  const hosted =
    location.origin === "https://chaospilot-production-b97cffab.up.railway.app";
  const url = location.origin + "/api/apps/" + id;
  const [step, next] = useState(1);
  const steps = ["Install", "Review", "Connect"];
  const demo =
    (hosted || location.origin === "http://127.0.0.1:8090") &&
    /^gitea database$/i.test(name.trim()) &&
    /^[a-f0-9]{24}$/.test(id);
  const command =
    "bash gitea-demo/profile.sh database " + id + (hosted ? " railway" : "");
  return (
    <section className="connector-card">
      <h2>{online ? "Connector active" : "Staging connector"}</h2>
      {token && (
        <p>Save your token before refreshing. You’ll need it to reconnect.</p>
      )}
      {online ? (
        <p>Keep the connector running while you test.</p>
      ) : demo ? (
        <p>
          Using the Gitea database demo? Run the command in your project
          terminal with Docker running. Paste your token when prompted and leave
          the terminal open.
        </p>
      ) : (
        <p>
          Restart the connector on your staging host with your saved token. For
          a first install, open Advanced setup.
        </p>
      )}
      <div className="row">
        {online && (
          <button className="primary" onClick={() => go(2)}>
            Open test planner <ArrowRight />
          </button>
        )}
        {!online && demo && (
          <CopyLine value={command} label="Copy Gitea reconnect command" />
        )}
        {token && <CopyLine value={token} secret />}
        {!online && !demo && (
          <CopyLine value={url} label="Copy connection URL" />
        )}
        <button disabled={busy} onClick={rotate}>
          Regenerate token
        </button>
      </div>
      <details>
        <summary>Advanced setup</summary>
        <p>
          Use a separate staging environment. Running tests on production can
          interrupt customers. The connector polls for approved tests and
          returns measurements.
        </p>
        <small>Application ID</small>
        <CopyLine value={id} />
        {(hosted || location.origin === "http://127.0.0.1:8090") && (
          <details>
            <summary>Using the bundled Gitea demo?</summary>
            <p>
              With Docker Desktop running, use the project directory. This
              checks the app version. Paste your saved token when prompted and
              confirm gitea-demo. Leave the terminal open.
            </p>
            <CopyLine
              value={"bash gitea-demo/demo.sh " + id + (hosted ? "" : " local")}
            />
            <h3>Repository search and version checks</h3>
            <p>
              Use a separate registration for each isolated profile. Both share
              public paths and known service types. Review and confirm the
              project name in Terminal.
            </p>
            <b>Gitea and PostgreSQL · gitea-database</b>
            <CopyLine
              value={
                "bash gitea-demo/profile.sh database " +
                id +
                (hosted ? " railway" : "")
              }
            />
            <b>Incoming traffic · gitea-traffic</b>
            <CopyLine
              value={
                "bash gitea-demo/profile.sh traffic " +
                id +
                (hosted ? " railway" : "")
              }
            />
          </details>
        )}
        <div className="row">
          {steps.map((x, i) => (
            <button
              key={x}
              className={i + 1 === step ? "chosen" : ""}
              onClick={() => next(i + 1)}
            >
              {x}
            </button>
          ))}
        </div>
        {step === 1 && (
          <>
            <p>
              Use Bash, Python 3.11+ and Docker Compose in a fresh folder.
              Inspect the download first.
            </p>
            <a href="/api/connector.zip">Download connector ↓</a>
            {[
              "unzip chaospilot.zip -d chaospilot",
              "cd chaospilot",
              "python3 -m venv .venv",
              "source .venv/bin/activate",
              "python -m pip install -r requirements.txt",
            ].map((v) => (
              <CopyLine key={v} value={v} />
            ))}
          </>
        )}
        {step === 2 && (
          <>
            <p>
              Replace the path with your test deployment’s Compose file. Choose
              a safe read-only route and review staging.json and
              pilot.override.yaml before running the printed Docker Compose
              command. Keep this terminal open.
            </p>
            <CopyLine
              value={
                "export RELAY_TOKEN=\"$(python -c 'import secrets; print(secrets.token_urlsafe(40))')\""
              }
            />
            <CopyLine value="python -m connector.setup /absolute/path/to/compose.yaml" />
          </>
        )}
        {step === 3 && (
          <>
            <p>
              Paste the saved token at the hidden prompt. Confirm the local
              project name after reviewing scope. Service names, timing limits
              and measurements go to the dashboard and hosted model. Add
              --share-paths only for reviewed public paths. Logs and response
              bodies stay local.
            </p>
            <CopyLine
              value={
                'read -rsp "Connector token: " PILOT_TOKEN; echo; export PILOT_TOKEN'
              }
            />
            <CopyLine
              value={
                "python -m connector /absolute/path/to/compose.yaml staging.json --overlay pilot.override.yaml --connect " +
                url
              }
            />
            <p>
              Keep this terminal running. Reconnect after an hour or a
              deployment change. If offline, check the token and application ID,
              then restart the worker.
            </p>
          </>
        )}
        <header>
          {step < 3 && (
            <button className="primary" onClick={() => next(step + 1)}>
              Next <ArrowRight />
            </button>
          )}
        </header>
      </details>
    </section>
  );
}
export default function Workspace() {
  const [apps, setApps] = useState([{ id: "parcel", name: "ParcelFlow" }]),
    [id, pick] = useState(""),
    [loading, setLoading] = useState(true),
    [{ page, tab }, navigate] = useState(route),
    [keys, save] = useState({}),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    const sync = () => {
      const target = route();
      if (target.page < 0) pick("");
      navigate(target);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    document.title =
      (page === -1
        ? "Resilience testing"
        : page === -2
          ? "Choose a project"
          : pages[page]) + " · ChaosPilot";
  }, [page]);
  useEffect(() => {
    api("apps")
      .then((a) => setApps((old) => [old[0], ...a]))
      .catch((e) => warn(e.message))
      .finally(() => setLoading(false));
  }, []);
  function select(v: string) {
    pick(v);
    if (page === 1 && v !== "parcel") go(1, "connector");
    else go(0);
  }
  async function remove(a: { id: string; name: string }) {
    const path = "apps/" + a.id + "/remove";
    wait(true);
    warn("");
    try {
      const { count } = await api(path, {});
      if (
        !window.confirm(
          "Remove " +
            a.name +
            " (" +
            a.id.slice(-6) +
            ") from ChaosPilot?\n\nThis permanently deletes " +
            count +
            " saved report" +
            (count === 1 ? "" : "s") +
            " and revokes the connector token. Your local application and database stay intact. This cannot be undone.",
        )
      )
        return;
      await api(path + "?confirm=" + count, {});
      setApps((old) => old.filter((x) => x.id !== a.id));
      save((old) => {
        const next = { ...old };
        delete next[a.id];
        return next;
      });
      if (id === a.id) {
        pick("");
        location.hash = "/workspace";
      }
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const app = apps.find((a) => a.id === id);
  if (page === -1) return <Home />;
  const registration = (
    <section>
      <h2>Connect an application</h2>
      <p>
        Register a dedicated Docker Compose test deployment. You’ll need an
        engineer with access to the staging host.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const label = String(
            new FormData(e.currentTarget).get("name"),
          ).trim();
          if (!label || busy) return;
          wait(true);
          try {
            const k = await api("apps", { name: label });
            save({ ...keys, [k.id]: k.token });
            setApps([...apps, { name: label, id: k.id }]);

            pick(k.id);
            go(1, "connector");
            warn("");
          } catch (e) {
            warn(e.message);
          } finally {
            wait(false);
          }
        }}
      >
        <input
          required
          maxLength={80}
          placeholder="Application name"
          aria-label="Application name"
          name="name"
        />
        <button className="primary" disabled={busy || loading}>
          Register application
        </button>
      </form>
    </section>
  );
  if (!app || page === -2) {
    const add = page === 1 && tab === "new",
      website = page === 1 && tab === "website";
    const open = (value: string) => {
      pick(value);
      if (page === -2) go(0);
      else if (page === 1 && value === "parcel") go(1);
    };
    return (
      <div className="workspace chooser">
        <div className="desk-mast">
          <div className="desk-bar">
            <a className="brand" href="#/home">
              <Orbit />
              ChaosPilot
            </a>
            <a href={add || website ? "#/workspace" : "#/home"}>
              {add || website ? "All projects" : "Home"}
            </a>
          </div>
        </div>
        <main className="content">
          <header>
            <div>
              <small className="context">Workspace</small>
              <h1>
                {add
                  ? "New project"
                  : website
                    ? "Website check"
                    : "Choose a project"}
              </h1>
            </div>
            {!add && !website && (
              <button className="primary" onClick={() => go(1, "new")}>
                Connect new application <ArrowRight />
              </button>
            )}
          </header>
          {error && <p role="alert">{error}</p>}
          {add ? (
            registration
          ) : website ? (
            <WebsiteCheck />
          ) : (
            <>
              <section>
                <h2>Saved projects</h2>
                {loading ? (
                  <p role="status">Loading projects…</p>
                ) : apps.length === 1 && !error ? (
                  <p>
                    No saved projects yet. Connect an application or try the
                    demo below.
                  </p>
                ) : null}
                {apps.slice(1).map((a) => (
                  <button
                    key={a.id}
                    className="list"
                    onClick={() => open(a.id)}
                  >
                    <Boxes />
                    <span>
                      {a.name}
                      <small>Staging · {a.id.slice(-6)}</small>
                    </span>
                    <ArrowRight />
                  </button>
                ))}
              </section>
              <button className="try-demo" onClick={() => open("parcel")}>
                <Orbit />
                <span>
                  Explore ParcelFlow
                  <small>Demo project · No installation required</small>
                </span>
                <ArrowRight />
              </button>
            </>
          )}
        </main>
      </div>
    );
  }
  return (
    <>
      <div className="desk-mast">
        <div className="desk-bar">
          <a className="brand" href="#/home">
            <Orbit /> ChaosPilot
          </a>
          <label className="desk-switch">
            <Boxes />
            <select
              aria-label="Application"
              value={id}
              onChange={(e) => select(e.target.value)}
            >
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.id === "parcel" ? "Demo" : "Staging"}
                </option>
              ))}
            </select>
          </label>
          <a
            aria-label="Settings"
            aria-current={page === 6 ? "page" : undefined}
            href="#/settings"
          >
            <Settings />
            <span>Settings</span>
          </a>
        </div>
        <nav aria-label="Workspace">
          {pages.slice(0, -1).map((p, i) => {
            const Icon = icons[i];
            return (
              <a
                href={"#/" + paths[i]}
                key={p}
                aria-current={page === i ? "page" : undefined}
              >
                <Icon />
                {p}
              </a>
            );
          })}
        </nav>
      </div>
      <main className="workspace">
        {error && <p role="alert">{error} · Reload to retry</p>}
        <Desk
          key={id}
          app={app}
          page={page}
          tab={tab}
          go={go}
          token={keys[id]}
          saveToken={(value: string) =>
            save((old) => ({ ...old, [id]: value }))
          }
        >
          <section>
            <h2>Saved applications</h2>
            {apps.map((a) => (
              <div key={a.id} className="app-entry">
                <button className="list" onClick={() => select(a.id)}>
                  {a.name}{" "}
                  <small>
                    {a.id === "parcel"
                      ? "Demo · Ready to use"
                      : "Staging · " + a.id.slice(-6)}
                  </small>
                  <ArrowRight />
                </button>
                {a.id !== "parcel" && (
                  <button
                    className="danger remove-app"
                    disabled={busy}
                    onClick={() => remove(a)}
                    aria-label={"Remove " + a.name + " " + a.id.slice(-6)}
                  >
                    <Trash2 />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            ))}
          </section>
          <WebsiteCheck />
          {registration}
        </Desk>
      </main>
    </>
  );
}
function Elapsed({ run }: any) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (run.state.status !== "Running") return;
    const timer = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(timer);
  }, [run.state.status]);
  let wait = 0,
    from = null;
  const end =
    run.state.status === "Running" && run.state.started
      ? Math.max(0, Date.now() / 1000 - run.state.started)
      : run.events.at(-1)?.time || 0;
  for (const e of run.events) {
    if (e.label === "Approval required") from = e.time;
    if (e.label === "Human decision" && from != null) {
      wait += e.time - from;
      from = null;
    }
  }
  if (from != null) wait += Math.max(0, end - from);
  return (
    <small>
      {Math.round(Math.max(0, end - wait))}s processing · {Math.round(wait)}s
      awaiting decisions
    </small>
  );
}
function Desk({ app, page, tab, go, token, saveToken, children }: any) {
  const { id } = app,
    managed = id === "parcel",
    path = "runs?application=" + id;
  const [system, setSystem] = useState<any>(),
    [history, setHistory] = useState<any[]>([]),
    [run, setRun] = useState<any>(),
    [latest, setLatest] = useState<any>(),
    [imports, setImports] = useState<any[]>([]),
    [objective, goal] = useState("availability"),
    [memory, remember] = useState(false),
    [requestText, writeRequest] = useState(""),
    [edit, setEdit] = useState<any>(null),
    [mode, choose] = useState("guided"),
    [tests, set] = useState<string[]>([]),
    [err, warn] = useState(""),
    [busy, wait] = useState(true),
    [connection, message] = useState("");
  const [picked, pick] = useState<string[] | null>(null);
  const [mapScope, showRoute] = useState("");
  const routes: any[] = system?.targets || [];
  const chosen = routes.filter((r) => !picked || picked.includes(r.scope));
  const scopes = chosen.map((r) => r.scope);
  const routeName = (r: any) => r.relay + " → " + r.target;
  const mapRoute = routes.find((r) => r.scope === mapScope) || system?.topology;
  const s = run?.state || {},
    pending = run?.pending,
    running = s.status === "Running",
    t = chosen[0] || system?.topology,
    online = system?.online,
    top = s.topology || t;
  const list = routes.length
      ? [...new Set<string>(chosen.flatMap((r) => r.faults))]
      : t?.faults || [],
    selected = tests.filter((f) => list.includes(f)),
    results = s.results || [],
    q = s.queue || [],
    current = q[results.length];
  async function act(fn: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  function rotate() {
    if (
      !window.confirm(
        "Regenerate the connector token for " +
          app.name +
          "? The old token will stop working immediately and the connector will disconnect. Your ID and reports will stay.",
      )
    )
      return;
    act(async () => {
      const result = await api("apps/" + id + "/regenerate-token", {});
      saveToken(result.token);
      setSystem({ online: false });
    });
  }
  async function refresh() {
    const l = await api(path);
    setHistory(l);
    if (l.length) {
      const r = await api("runs/" + l[0].id);
      setRun(r);
      setLatest(r);
    }
  }
  useEffect(() => {
    let live = true;
    const check = () =>
      api("apps/" + id + "/status")
        .then((v) => {
          if (live) setSystem(v);
        })
        .catch(() => {
          if (live) setSystem({ online: false, error: true });
        });
    check();
    const timer = setInterval(check, 6000);
    act(refresh);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (page === 5 && !managed)
      api("apps/" + id)
        .then(setImports)
        .catch((e) => warn(e.message));
  }, [page]);
  useEffect(() => {
    if (!running) return;
    const es = new EventSource("/api/runs/" + run.id + "/events");
    es.onmessage = (e) => {
      const r = JSON.parse(e.data);
      message("");
      setRun(r);
      setLatest(r);
      if (r.state.status !== "Running") {
        es.close();
        api(path)
          .then(setHistory)
          .catch((e) => warn(e.message));
      }
    };
    es.onerror = () => message("Live updates interrupted. Reconnecting…");
    return () => es.close();
  }, [run?.id, running]);
  function start(index?: number, quick = false) {
    act(async () => {
      const replay = index != null;
      const job = await api(
        path +
          "&objective=" +
          objective +
          (replay
            ? "&replay=" + run.id + (index >= 0 ? "&item=" + index : "")
            : ""),
        quick
          ? { scopes, mode: "quick", tests: [], memory: false }
          : replay
            ? { memory: false }
            : mode === "describe"
              ? { scopes, mode, memory, request_text: requestText.trim() }
              : { scopes, mode, memory, tests: selected },
      );
      go(3);
      const r = await api("runs/" + job.id);
      setRun(r);
      setLatest(r);
      setHistory(await api(path));
    });
  }
  function decide(approve: boolean, skip = false, revision?: string) {
    act(async () => {
      await api("runs/" + run.id + "/decision", {
        token: pending.token,
        revision,
        approve,
        skip,
      });
      setEdit(null);
      setRun(await api("runs/" + run.id));
    });
  }
  const appViews = [
    ["directory", "All apps"],
    ["new", "Add application"],
    ["website", "Website check"],
    ...(!managed ? [["connector", "Connector"]] : []),
  ];
  const view = appViews.some(([k]) => k === tab) ? tab : "directory";
  const panels = Children.toArray(children);
  const rows = (limit: number) => (
    <section>
      <header>
        <h2>
          {limit === 3 ? "Recent investigations" : "Investigation history"}
        </h2>
        {limit === 3 && <button onClick={() => go(5)}>View all →</button>}
      </header>
      {!history.length && (
        <p>No saved investigations in this browser for {app.name}.</p>
      )}
      {history.slice(0, limit).map((h) => (
        <button
          key={h.id}
          className="list"
          disabled={busy || (running && h.id !== run.id)}
          onClick={() =>
            act(async () => {
              setRun(await api("runs/" + h.id));
              go(3);
            })
          }
        >
          <span>
            <b>{goals[h.summary?.objective]?.[0] || "Investigation"}</b>
            <small>{h.created}</small>
          </span>
          <span>
            {limit === 3 && h.summary?.queue?.length > 0 ? (
              <small>
                {h.summary.queue.some((x) => x.relay)
                  ? h.summary.queue.length +
                    " tests across " +
                    new Set(h.summary.queue.map((x) => x.relay)).size +
                    " routes"
                  : h.summary.queue.map((x) => name(x.fault)).join(" · ")}
              </small>
            ) : (
              h.summary?.queue?.map((x) => (
                <small key={(x.scope || "") + x.fault}>
                  {x.relay && routeName(x) + " · "}
                  {name(x.fault)} · {x.status} {outcome(x.outcome)}{" "}
                  {x.recovery != null &&
                    (x.recovery ? " · Recovered" : " · Recovery failed")}{" "}
                  {x.verdict ||
                    (x.status === "Completed" ? " · Repair unverified" : "")}
                </small>
              ))
            )}
          </span>
          <span data-status={h.status} className="run-status">
            {h.status}
          </span>
          <ArrowRight />
        </button>
      ))}
    </section>
  );
  const planner = (
    <button
      className="primary"
      onClick={() => (running ? go(3) : online ? go(2) : go(1, "connector"))}
    >
      {running
        ? "View investigation"
        : online
          ? "Plan a test"
          : "Connect staging"}{" "}
      <ArrowRight />
    </button>
  );
  const last = latest?.state,
    proposal = pending?.proposal,
    repair = pending?.kind === "repair";
  const finding =
    last?.results
      ?.slice()
      .reverse()
      .find((x) => x.finding) || last;
  const complete = results.length && results.length === q.length;
  const report = (r, i) => (
    <Result
      key={i}
      followUp={
        online &&
        !running &&
        s.status === "Completed" &&
        (managed ||
          routes.some((x) => x.scope === (r.topology || top)?.scope)) &&
        (r.topology || top)?.faults.includes(r.finding?.next_test)
          ? () => {
              if (!managed) pick([(r.topology || top).scope]);
              set([r.finding.next_test]);
              choose("custom");
              goal(s.objective);
              go(2);
            }
          : null
      }
      s={{ ...r, prior_rows: s.prior_rows }}
      t={r.topology || top}
      replay={
        !managed &&
        online &&
        !running &&
        !busy &&
        s.status === "Completed" &&
        r.experiment &&
        r.recovery?.valid &&
        r.recovery.passed === r.recovery.total
          ? () => start(i)
          : null
      }
    />
  );
  return (
    <div className="content">
      <header className={page === 0 ? "desk-banner" : "desk-heading"}>
        {page === 0 && (
          <svg
            className="contours"
            aria-hidden="true"
            viewBox="0 0 800 200"
            preserveAspectRatio="none"
          >
            {Array.from({ length: 32 }, (_, i) => (
              <path
                key={i}
                d={`M0 ${210 + i * 4} C200 ${195 - i * 8} 240 ${-135 + i * 12} 420 ${65 + i * 5} S650 ${160 - i * 10} 820 ${-80 + i * 8}`}
              />
            ))}
          </svg>
        )}
        <div>
          <small className="context">
            {page === 0 ? (managed ? "Demo" : "Staging") : app.name}
            <strong className={online ? "good" : "warn"}>
              {!system
                ? "Checking…"
                : online
                  ? "● Connected"
                  : system.error
                    ? "Status unavailable"
                    : "Offline"}
            </strong>
          </small>
          <h1>{page === 0 ? app.name : pages[page]}</h1>
          {page === 0 && (
            <p>
              {managed
                ? "Explore resilience testing with a sample delivery app."
                : "Track service dependencies, test results and recovery."}
            </p>
          )}
        </div>
        {page === 0 && !running && (online || !system) && planner}
        {running && (
          <div className="row">
            {page !== 3 && (
              <button onClick={() => go(3)}>
                {pending ? "Review decision" : "View live run"}
              </button>
            )}
            <button
              disabled={busy}
              className="danger"
              onClick={() =>
                act(async () => {
                  const r = await api("runs/" + run.id + "/stop", {});
                  setRun(r);
                  setLatest(r);
                  setHistory(await api(path));
                })
              }
            >
              <Square /> Stop investigation
            </button>
          </div>
        )}
      </header>
      {busy && <progress aria-label="Loading" />}
      {(err || connection) && (
        <section role="alert">
          {err || connection}{" "}
          <button onClick={() => act(refresh)}>Retry</button>
        </section>
      )}
      {!online && system && page !== 1 && (
        <section>
          <p>
            {managed
              ? "Evaluation services are unavailable. Retrying automatically."
              : "No active connector. Restart the worker on the staging host and keep its terminal open."}
          </p>
          <button onClick={() => go(1, "connector")}>Connection setup</button>
        </section>
      )}
      {page === 0 && (
        <>
          <section className="overview">
            <div>
              <Activity />
              <small>Latest baseline</small>
              <b>
                {score(
                  last?.checks?.reduce(
                    (m, c) => ({
                      valid: m.valid && c.baseline.valid,
                      passed: m.passed + c.baseline.passed,
                      total: m.total + c.baseline.total,
                    }),
                    { valid: true, passed: 0, total: 0 },
                  ) || last?.baseline,
                )}
              </b>
            </div>
            <div>
              <Network />
              <small>Services</small>
              <b>{t ? Object.keys(t.nodes).length : "Not measured"}</b>
            </div>
            <div>
              <Server />
              <small>{managed ? "Environment" : "Last connected"}</small>
              <b>
                {managed
                  ? "Isolated run"
                  : system?.last_seen
                    ? new Date(system.last_seen * 1000).toLocaleString()
                    : "Not recorded"}
              </b>
            </div>
          </section>
          {finding?.outcome && (
            <section>
              <header>
                <h2>
                  {outcome(finding.verification?.verdict || finding.outcome)}
                </h2>
                <button
                  onClick={() => {
                    setRun(latest);
                    go(4);
                  }}
                >
                  Open findings →
                </button>
              </header>
              {summary(finding)}
            </section>
          )}
          {routes.length > 1 && (
            <div className="row">
              {routes.map((r) => (
                <button
                  key={r.scope}
                  className={mapRoute.scope === r.scope ? "chosen" : ""}
                  aria-pressed={mapRoute.scope === r.scope}
                  onClick={() => showRoute(r.scope)}
                >
                  {routeName(r)}
                </button>
              ))}
            </div>
          )}
          {mapRoute && (
            <MapView
              key={mapRoute.scope}
              t={mapRoute}
              active={
                current?.status === "Running" && mapRoute.scope === top?.scope
              }
              recovery={
                mapRoute.scope === last?.topology?.scope
                  ? last?.recovery
                  : undefined
              }
            />
          )}
          {rows(3)}
        </>
      )}
      {page === 1 && (
        <>
          <div className="subpages">
            {appViews.map(([key, label]) => (
              <a
                key={key}
                href={"#/applications/" + key}
                aria-current={key === view ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </div>
          {view === "connector" && (
            <Setup
              name={app.name}
              id={id}
              token={token}
              online={online}
              rotate={rotate}
              busy={busy || running}
            />
          )}
          <div hidden={view !== "directory"}>{panels[0]}</div>
          <div hidden={view !== "website"}>{panels[1]}</div>
          <div hidden={view !== "new"}>{panels[2]}</div>
        </>
      )}
      {page === 2 && t && (
        <>
          {!managed && (
            <div className="subpages">
              <a
                href="#/planner"
                aria-current={tab !== "quick" ? "page" : undefined}
              >
                Failure test
              </a>
              <a
                href="#/planner/quick"
                aria-current={tab === "quick" ? "page" : undefined}
              >
                Quick check
              </a>
            </div>
          )}
          {routes.length > 1 && (
            <section>
              <header>
                <h2>Test scope</h2>
                <button
                  className={chosen.length === routes.length ? "chosen" : ""}
                  aria-pressed={chosen.length === routes.length}
                  onClick={() => pick(null)}
                >
                  Whole application
                </button>
              </header>
              <div className="grid">
                {routes.map((r) => (
                  <label
                    key={r.scope}
                    className={chosen.includes(r) ? "chosen" : ""}
                  >
                    <b>
                      <input
                        type="checkbox"
                        checked={chosen.includes(r)}
                        onChange={() =>
                          pick(
                            chosen.includes(r)
                              ? scopes.filter((k) => k !== r.scope)
                              : [...scopes, r.scope],
                          )
                        }
                      />
                      {routeName(r)}
                    </b>
                    <small>
                      {r.budgets.length} checks ·{" "}
                      {r.faults.map(name).join(" · ")}
                    </small>
                  </label>
                ))}
              </div>
              <p>
                {chosen.length} of {routes.length} configured routes selected.{" "}
                {tab === "quick"
                  ? "Read-only checks run on each selected route."
                  : "Each fault needs approval. We check recovery before moving to the next test."}
              </p>
            </section>
          )}
          {!managed && tab === "quick" ? (
            <section>
              <header>
                <h2>Quick check</h2>
                <button
                  disabled={
                    !online ||
                    busy ||
                    running ||
                    (routes.length > 0 && !chosen.length)
                  }
                  onClick={() => start(undefined, true)}
                >
                  Check now
                </button>
              </header>
              <p>
                Check the connected features once without slowing or
                interrupting traffic.
              </p>
              <small>
                For a failure test, choose a goal below. AI will review the
                connected services before you approve anything.
              </small>
            </section>
          ) : (
            <div className="plan-layout">
              <section className="goal-panel">
                <h2>
                  <span className="plan-number">01</span>Test goal
                </h2>
                <div className="grid">
                  {Object.entries(goals).map(([k, v]) => (
                    <button
                      key={k}
                      className={objective === k ? "chosen" : ""}
                      aria-pressed={objective === k}
                      onClick={() => goal(k)}
                    >
                      <b>{v[0]}</b>
                      <small>{v[1]}</small>
                    </button>
                  ))}
                </div>
                <p>
                  Every test also checks recovery. Correctness covers only the
                  configured assertions.
                </p>
                {routes.length > 1 ? (
                  chosen.map((r) => (
                    <details key={r.scope}>
                      <summary>{routeName(r)}</summary>
                      <Routes t={r} />
                    </details>
                  ))
                ) : (
                  <Routes t={t} />
                )}
                {!managed && (
                  <details>
                    <summary>What else could we test?</summary>
                    {!list.includes("stall") && (
                      <p>
                        To test database traffic, ask the staging operator to
                        place a relay between the application and its database
                        and authorize dependency tests. An incoming connection
                        test cannot establish database behavior.
                      </p>
                    )}
                    {!list.includes("intermittent") && (
                      <p>
                        Alternating interruptions require a dedicated incoming
                        relay with repeated read-only checks. Existing database
                        connections use a separate policy.
                      </p>
                    )}
                    <small>
                      Only tests enabled by the current local policy can run.
                      Changing the policy requires reconnecting.
                    </small>
                  </details>
                )}
              </section>
              <section>
                <h2>
                  <span className="plan-number">02</span>Choose your tests
                </h2>
                <div className="row">
                  {["guided", "describe", "custom"].map((k) => (
                    <button
                      key={k}
                      aria-pressed={mode === k}
                      className={mode === k ? "chosen" : ""}
                      onClick={() => choose(k)}
                    >
                      {k === "guided"
                        ? "AI-guided"
                        : k === "describe"
                          ? "Custom test"
                          : "Custom order"}
                    </button>
                  ))}
                </div>
                {mode === "describe" ? (
                  <div className="request-box">
                    <label htmlFor="request-text">
                      What would you like to test?
                    </label>
                    <textarea
                      id="request-text"
                      maxLength={500}
                      rows={3}
                      placeholder={
                        managed
                          ? "What if delivery estimates are slow?"
                          : "Connection slow ho jaye toh app kaam karegi?"
                      }
                      value={requestText}
                      onChange={(e) => writeRequest(e.target.value)}
                    />
                    <small>
                      List one or more tests in English or Hinglish. Approve
                      each separately. Your text goes to the AI and is saved in
                      the report. Leave out passwords and tokens.
                    </small>
                    <p>
                      Available for{" "}
                      {routes.length > 1 ? chosen.length + " routes" : t.target}{" "}
                      · {list.map(name).join(" · ")}
                    </p>
                    <small>
                      We’ll check normal responses first. You review the plan
                      before any interruption.
                    </small>
                  </div>
                ) : (
                  <>
                    <p>
                      {mode === "guided"
                        ? chosen.length > 1
                          ? "AI ranks all permitted tests per route unless you select specific tests."
                          : "Let AI pick one test or choose several for AI to put in order."
                        : "Pick your tests and set their order."}{" "}
                      Each test requires your approval.
                    </p>
                    <header>
                      <b>
                        {routes.length > 1
                          ? "Tests by route"
                          : "Target · " + t.target}
                      </b>
                      <button
                        onClick={() =>
                          set(selected.length === list.length ? [] : list)
                        }
                      >
                        {selected.length === list.length
                          ? "Clear selection"
                          : "Select all available tests"}
                      </button>
                    </header>
                    {!list.length && (
                      <p>No permitted tests. Review the connector policy.</p>
                    )}
                    <div className="grid">
                      {list.map((f) => {
                        const Icon = catalog[f][3];
                        return (
                          <label
                            key={f}
                            className={selected.includes(f) ? "chosen" : ""}
                          >
                            <b>
                              <Icon />
                              {name(f)}
                              <input
                                type="checkbox"
                                checked={selected.includes(f)}
                                onChange={() =>
                                  set(
                                    selected.includes(f)
                                      ? selected.filter((v) => v !== f)
                                      : [...selected, f],
                                  )
                                }
                              />
                            </b>
                            {routes.length > 1 ? (
                              <small>
                                {chosen
                                  .filter((r) => r.faults.includes(f))
                                  .map(routeName)
                                  .join(" · ")}
                              </small>
                            ) : (
                              <Scope t={t} f={f} />
                            )}
                          </label>
                        );
                      })}
                    </div>
                    {selected.map((f, i) => (
                      <div className="line" key={f}>
                        {i + 1}　{name(f)}
                        {mode === "custom" && (
                          <span>
                            {[-1, 1].map((d) => (
                              <button
                                key={d}
                                aria-label={
                                  (d < 0 ? "Move up " : "Move down ") + name(f)
                                }
                                disabled={!selected[i + d]}
                                onClick={() => {
                                  const copy = [...selected];
                                  copy.splice(i + d, 0, ...copy.splice(i, 1));
                                  set(copy);
                                }}
                              >
                                {d < 0 ? <ChevronUp /> : <ChevronDown />}
                              </button>
                            ))}
                          </span>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </section>
              <section>
                <h2>
                  <span className="plan-number">03</span>Planning preferences
                </h2>
                <label>
                  <input
                    type="checkbox"
                    checked={memory}
                    onChange={(e) => remember(e.target.checked)}
                  />{" "}
                  Use previous investigation findings
                </label>
                <p>
                  {memory
                    ? "Up to three matching reports can guide planning. New measurements are still required."
                    : "Start fresh. Reports stay saved and available for review."}
                </p>
                <header>
                  <button onClick={() => go(5)}>
                    View previous investigations
                  </button>
                  <button
                    className="primary"
                    disabled={
                      !online ||
                      busy ||
                      running ||
                      !list.length ||
                      (mode === "describe" && !requestText.trim()) ||
                      (mode === "custom" && !selected.length)
                    }
                    onClick={() => start()}
                  >
                    {mode === "describe"
                      ? "Create AI plan"
                      : "Start investigation"}{" "}
                    <ArrowRight />
                  </button>
                </header>
              </section>
            </div>
          )}
        </>
      )}
      {page === 5 && (
        <>
          {rows(50)}
          {imports.map((h) => (
            <div key={h.id}>
              <h2>
                Imported report · {h.created} · {h.data.verdict}
              </h2>
              <Result
                s={h.data}
                t={{
                  ...h.data.topology,
                  scope: "import",
                  routes: h.data.topology.probes.map(
                    (p) => p.method + " " + p.path,
                  ),
                  budgets: h.data.topology.probes.map((p) => p.max_ms),
                }}
              />
              <details className="panel">
                <summary>Imported technical details</summary>
                <pre>
                  {JSON.stringify(
                    {
                      usage: h.data.usage,
                      tools: h.data.tools,
                      plan: h.data.plan,
                    },
                    null,
                    2,
                  )}
                </pre>
              </details>
            </div>
          ))}
          <a href="https://github.com/drishti55/chaospilot/blob/36d90c5/case-study/RESULTS.md">
            Recorded case study · Flask and MongoDB ↗
          </a>
        </>
      )}
      {page === 6 && (
        <section>
          <h2>Workspace settings</h2>
          <KeySettings />
          <label>
            <input
              type="checkbox"
              checked={memory}
              onChange={(e) => remember(e.target.checked)}
            />{" "}
            Use previous investigation findings for the next plan
          </label>
          <p>
            Reports belong to this browser session. History use starts off for
            each new workspace. Change it in the planner.
          </p>
          <p>
            One active run per session · 10 minutes including approvals · 20
            model requests maximum. Staging connections expire after one hour.
          </p>
          <div className="row">
            <button onClick={() => go(1)}>Manage applications</button>
            <a
              href="https://github.com/drishti55/chaospilot"
              target="_blank"
              rel="noreferrer"
            >
              Project source ↗
            </a>
          </div>
        </section>
      )}
      {(page === 3 || page === 4) &&
        (!run ? (
          <section>
            <p>Start an investigation to collect evidence.</p>
            {planner}
          </section>
        ) : (
          <>
            {page === 3 && (
              <section>
                <header>
                  <div role="status">
                    <small>
                      {goals[s.objective]?.[0]} · {s.status}
                    </small>
                    <h2>
                      {pending
                        ? "Ready for review"
                        : running
                          ? s.phase || "Starting…"
                          : s.status === "Paused"
                            ? s.phase
                            : s.status}
                    </h2>
                    <Elapsed run={run} />
                  </div>
                  {!running && (
                    <a
                      href={"/api/runs/" + run.id}
                      download="investigation.json"
                    >
                      Export JSON ↓
                    </a>
                  )}
                </header>
                {s.request_text && (
                  <div className="request-box">
                    <b>Your request</b>
                    <span>{s.request_text}</span>
                    {s.excluded && (
                      <span>
                        <b>Outside this test plan</b> · {s.excluded}
                      </span>
                    )}
                    {s.clarification && (
                      <>
                        <strong>No matching test ran</strong>
                        <span>{s.clarification}</span>
                        <button
                          onClick={() => {
                            writeRequest(s.request_text);
                            choose("describe");
                            go(2);
                          }}
                        >
                          Edit request
                        </button>
                      </>
                    )}
                    {s.plan && (
                      <>
                        <b>AI plan · {name(s.plan.fault)}</b>
                        <span>{s.plan.reason}</span>
                      </>
                    )}
                  </div>
                )}
                {s.analysis_unavailable && !s.ai_limited && (
                  <p role="status">
                    The test ran. AI couldn’t finish the explanation, so we
                    saved the measurements for review.
                  </p>
                )}
                {s.cleanup_notice && <p role="alert">{s.cleanup_notice}</p>}
                {(s.ai_limited || s.error?.includes("RateLimit")) && (
                  <div className="request-box" role="status">
                    <b>AI reached its usage limit</b>
                    <details>
                      <summary>Change API key</summary>
                      <KeySettings />
                    </details>
                    {running && q.length ? (
                      <span>
                        We’ll use the selected tests without AI advice. Each
                        test still needs your approval.
                      </span>
                    ) : (
                      <>
                        <span>
                          {s.experiment || results.length
                            ? "Review the recorded checks in Findings."
                            : "No failure test ran. You can select tests manually."}
                        </span>
                        {!running && (
                          <button
                            onClick={() => {
                              choose("custom");
                              set(
                                q
                                  .slice(results.length)
                                  .map((x) => x.fault)
                                  .filter((f) => list.includes(f)),
                              );
                              go(2);
                            }}
                          >
                            Choose tests manually
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
                {s.error && !s.error.includes("RateLimit") && (
                  <p role="alert">
                    {(s.error === "ValidationError" ||
                      s.error.includes("InvalidRequest") ||
                      s.error === "BadRequestError") &&
                    s.experiment &&
                    s.recovery &&
                    !s.finding
                      ? "The test and recovery check ran. AI couldn’t finish the explanation. See Findings and fixes for the recorded results."
                      : s.error +
                        " · Review technical details before retrying."}
                  </p>
                )}
                {s.mode === "quick" ? (
                  <p>Read-only check · No interruption</p>
                ) : (
                  <ol className="steps">
                    {[
                      "Normal checks",
                      "Plan",
                      "Decision",
                      "Test",
                      "Recovery",
                      s.analysis_unavailable ? "Results only" : "Analysis",
                    ].map((label, i) => {
                      const done = [
                        s.baseline,
                        s.plan,
                        s.experiment_approved || s.decision,
                        s.experiment,
                        s.recovery,
                        s.finding || s.analysis_unavailable,
                      ];
                      const next = done.findIndex((v) => !v);
                      return (
                        <li
                          key={label}
                          className={
                            done[i]
                              ? "done"
                              : running && next === i
                                ? "now"
                                : ""
                          }
                        >
                          {done[i] ? "✓ " : i + 1 + " "}
                          {label}
                        </li>
                      );
                    })}
                  </ol>
                )}
                {run.events.some((e) => e.call_number && e.model) && (
                  <details>
                    <summary>
                      AI activity ·{" "}
                      {
                        run.events.filter((e) => e.call_number && e.model)
                          .length
                      }{" "}
                      model responses
                    </summary>
                    {run.events
                      .filter((e) => e.call_number && e.model)
                      .map((e) => (
                        <div className="line" key={e.call_number}>
                          <b>{e.label}</b>
                          <span>
                            {e.tools?.map((t) => t.name).join(", ") ||
                              "No tool selected"}
                          </span>
                          <small>
                            {e.model} · {e.ms} ms
                          </small>
                        </div>
                      ))}
                  </details>
                )}
                {s.coverage && (
                  <details className="coverage">
                    <summary>AI service suggestions</summary>
                    <small>
                      AI suggestions based on the services and checks you shared
                    </small>
                    <div className="grid">
                      {s.coverage.services.map((item) => (
                        <article key={item.service}>
                          <small>
                            {item.target
                              ? "Current test target"
                              : "Needs separate setup"}
                          </small>
                          <b>{item.service}</b>
                          <span>{item.purpose}</span>
                          <strong>{item.question}</strong>
                        </article>
                      ))}
                    </div>
                    <p>
                      <b>Consider adding</b> · {s.coverage.missing_check}
                    </p>
                  </details>
                )}
                {q.length > 0 && (
                  <small>
                    {results.length} of {q.length} reviewed ·{" "}
                    {s.ai_limited
                      ? "AI paused"
                      : s.mode === "describe"
                        ? "Custom test"
                        : s.mode === "custom"
                          ? "Custom order"
                          : "AI-guided"}
                  </small>
                )}
                {q.map((x, i) => (
                  <div className="line" key={i}>
                    <b>
                      {i + 1}　{x.relay && routeName(x) + " · "}
                      {name(x.fault)}
                    </b>
                    {outcome(x.outcome)} {x.status}{" "}
                    {x.repair && " · Repair " + x.repair}
                  </div>
                ))}
                {s.memory && (
                  <details>
                    <summary>
                      Previous findings shared for planning ·{" "}
                      {s.previous?.length || 0}
                    </summary>
                    {s.previous?.length
                      ? s.previous.map((x, i) => (
                          <p key={i}>
                            {name(x.fault)} · {x.cause}
                          </p>
                        ))
                      : "No matching findings retrieved."}
                  </details>
                )}
                {page === 3 && (
                  <details>
                    <summary>Full investigation timeline</summary>
                    {run.events
                      .filter(
                        (e) =>
                          (!e.call_number || !e.model) &&
                          !e.parameters &&
                          !e.result &&
                          !e.job,
                      )
                      .map((e, i) => (
                        <small key={i}>
                          {e.time}s　{e.label}
                        </small>
                      ))}
                  </details>
                )}
              </section>
            )}
            {page === 3 && results.length > 0 && (
              <div className="report-link">
                <span>
                  {results.length} of {q.length} reviewed
                </span>
                <button onClick={() => go(4)}>
                  View results <ArrowRight />
                </button>
              </div>
            )}
            {page === 3 && pending && (
              <section
                className="approval"
                role="region"
                aria-label="Decision required"
              >
                <small>
                  {app.name} · {managed ? "Demo" : "Test environment"}
                  {!repair &&
                  !s.replay_of &&
                  s.ranking?.[0]?.fault === proposal.fault
                    ? " · AI pick"
                    : ""}
                </small>
                {top?.relay && <h3>{routeName(top)}</h3>}
                <ApprovalStory
                  t={top}
                  s={s}
                  repair={repair}
                  proposal={proposal}
                />
                {edit && edit.token === pending.token && !repair ? (
                  <div className="request-box">
                    <label htmlFor="edit-test">Change your request</label>
                    <textarea
                      id="edit-test"
                      rows={3}
                      maxLength={500}
                      value={edit.text}
                      onChange={(e) =>
                        setEdit({ ...edit, text: e.target.value })
                      }
                    />
                    <small>
                      Replace the remaining tests. Finished tests stay saved.
                      We’ll check normal responses again and ask for fresh
                      approval.
                    </small>
                    <div className="row">
                      <button
                        className="primary"
                        disabled={busy || !online || !edit.text.trim()}
                        onClick={() => decide(false, false, edit.text.trim())}
                      >
                        Update AI plan
                      </button>
                      <button disabled={busy} onClick={() => setEdit(null)}>
                        Cancel edit
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="row">
                    <button
                      disabled={busy || !online}
                      className="primary"
                      onClick={() => decide(true)}
                    >
                      {repair ? "Try fix and retest" : "Approve test"}
                    </button>
                    {!repair && s.mode === "describe" && (s.edits || 0) < 3 && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          setEdit({
                            token: pending.token,
                            text: s.request_text,
                          })
                        }
                      >
                        Change
                      </button>
                    )}
                    <button disabled={busy} onClick={() => decide(false)}>
                      Reject
                    </button>
                    {!repair && s.mode !== "describe" && (
                      <button
                        disabled={busy}
                        onClick={() => decide(false, true)}
                      >
                        Skip
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
            {s.checks?.map((c) => (
              <section key={c.topology.scope}>
                <h2>
                  {routeName(c.topology)} · {score(c.baseline)}
                </h2>
                {report({ ...c, mode: "quick" }, -1)}
              </section>
            ))}
            {page === 3 && top && (
              <MapView
                key={top.scope}
                t={top}
                active={current?.status === "Running"}
                recovery={s.recovery}
              />
            )}
            {page === 4 && (
              <>
                <div className="report-link">
                  <button onClick={() => go(3)}>View investigation</button>
                  {!running && (
                    <a
                      href={"/api/runs/" + run.id}
                      download="investigation.json"
                    >
                      Export JSON ↓
                    </a>
                  )}
                </div>
                {!results.length && pending && !s.experiment && (
                  <section>
                    Review the proposed test in Investigations to collect
                    results.
                  </section>
                )}
                {!results.length && !s.baseline && !s.checks && (
                  <section>
                    {running
                      ? "Waiting for the first checks."
                      : "This run has no measurements."}
                  </section>
                )}
                {q.some((x) => x.relay) && (
                  <section>
                    <h2>Application results</h2>
                    {q.map((x, i) => (
                      <div className="line" key={i}>
                        <b>
                          {routeName(x)} · {name(x.fault)}
                        </b>
                        <span>
                          {outcome(x.outcome)} {x.status}
                        </span>
                        <span>
                          {x.recovery == null
                            ? ""
                            : x.recovery
                              ? "Recovered"
                              : "Recovery failed"}
                        </span>
                      </div>
                    ))}
                  </section>
                )}
                {results.map((r, i) => (
                  <div key={i}>
                    {r.topology?.relay && <h3>{routeName(r.topology)}</h3>}
                    {report(r, i)}
                  </div>
                ))}
              </>
            )}
            {(page === 4 || !results.length) &&
              !complete &&
              s.baseline &&
              (!pending || s.experiment) &&
              report(s, -1)}
            {page === 3 && <Technical run={run} />}
            {!running && planner}
          </>
        ))}
    </div>
  );
}

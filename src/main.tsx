import { startLogin, completeLogin } from "./signin";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Search,
  SlidersHorizontal,
  ExternalLink,
  TriangleAlert,
  CircleCheck,
  Clock3,
  Layers,
  LogOut,
  X,
  ChevronRight,
  Settings2,
  ArrowUpRight,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import data from "./runs.json";
import {
  defaults,
  counts,
  labels,
  latest,
  evaluate,
  type Rules,
  type Run,
} from "./health";
const preview = import.meta.env.PROD && !import.meta.env.VITE_API_URL;
const api = import.meta.env.VITE_API_URL || "/api";
const tokenKey = "b-testops:session";
const runsAt = (anchor: number) =>
  data.map((r) => ({
    ...r,
    completed: r.minutesAgo === null ? null : anchor - r.minutesAgo * 60000,
  }));
type Dashboard = {
  anchor: number;
  login: string;
  uid: string;
  admin: boolean;
  members: { uid: string; login: string }[];
  owners: { project: string; uid: string }[];
  rules: Record<string, Rules>;
};
const demo: Dashboard = {
  anchor: Date.now(),
  login: "Public demo",
  uid: "guest",
  admin: false,
  members: [],
  owners: [],
  rules: { org: defaults },
};
const unique = (a: string[]) => [...new Set(a)];
function App() {
  const [token, setToken] = useState(
    preview ? "" : sessionStorage.getItem(tokenKey) || "",
  );
  const [env, setEnv] = useState("Staging"),
    [account, setInfo] = useState<Dashboard>(),
    [error, setError] = useState("");
  const info = preview ? demo : account;
  const [search, setSearch] = useState(""),
    [filters, setFilters] = useState<string[]>([]),
    [editing, setEditing] = useState("");
  const [now, setNow] = useState(Date.now()),
    [refresh, setRefresh] = useState(0);
  function login(value: string) {
    sessionStorage.setItem(tokenKey, value);
    setInfo(undefined);
    setToken(value);
    setEditing("");
    setError("");
  }
  useEffect(() => {
    if (preview || import.meta.env.DEV) return;
    completeLogin(api)
      .then((value) => {
        if (value) login(value);
      })
      .catch(() => setError("Sign-in canceled or expired. Try again."));
  }, []);
  async function logout() {
    login("");
    try {
      const res = await fetch(api + "/logout", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
      });
      if (!res.ok && res.status !== 401) throw Error();
    } catch {
      setError("Signed out locally. Could not confirm server sign-out.");
    }
  }
  async function request(path: string, body?: unknown) {
    const response = await fetch(api + path, {
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      method: body === undefined ? "GET" : "PUT",
      body: JSON.stringify(body),
    });
    if (response.status === 401) login("");
    if (!response.ok)
      throw Error("Request failed. Check permissions and try again.");
    return response.json();
  }
  useEffect(() => {
    if (preview || !token) return;
    let active = true;
    async function load() {
      try {
        const result = await request("/dashboard/" + env);
        if (active) {
          setInfo(result);
          setNow(Date.now());
          setError("");
        }
      } catch {
        if (active) setError("Could not refresh. Check your connection.");
      }
    }
    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, env, refresh]);
  const brand = (
    <div className="brand">
      <i>
        <Activity size={22} />
      </i>
      B TestOps
    </div>
  );
  if (!preview && !token)
    return (
      <main className="login">
        <article>
          {brand}
          <h1>Regression health</h1>
          <p>Sign in to review your latest test results.</p>
          {import.meta.env.DEV ? (
            <>
              <h3>Local demo</h3>
              {["Viewer", "Owner", "Administrator"].map((name) => (
                <button
                  className="primary"
                  key={name}
                  onClick={async () => {
                    try {
                      const res = await fetch(api + "/demo/" + name, {
                        method: "POST",
                      });
                      if (!res.ok) throw Error();
                      login((await res.json()).token);
                    } catch {
                      setError("Start the demo API and retry.");
                    }
                  }}
                >
                  Sign in as {name}
                  <ArrowUpRight />
                </button>
              ))}
            </>
          ) : (
            <button
              className="primary"
              onClick={() =>
                startLogin(api).catch(() =>
                  setError("Allow browser storage to sign in."),
                )
              }
            >
              Sign in with GitHub <ArrowUpRight />
            </button>
          )}
          <p role="alert">{error}</p>
        </article>
      </main>
    );
  if (!info)
    return (
      <main>
        {error || "Loading results…"} <button onClick={logout}>Sign out</button>
      </main>
    );
  const { admin, uid, owners, rules } = info;
  const role = admin
    ? "Administrator"
    : owners.length
      ? "Project Owner"
      : "Viewer";
  const all = latest(runsAt(info.anchor), env).map((r) => ({
    ...r,
    ...evaluate(r, rules[r.project] ?? rules.org, now),
  }));
  const groups = {
    Portfolio: unique(all.map((r) => r.portfolio)),
    Team: unique(all.map((r) => r.team)),
    Trigger: unique(all.map((r) => r.trigger)),
    Health: ["Needs attention", "Healthy"],
  };
  const visible = all.filter(
    (r) =>
      [r.project, r.team, r.portfolio, r.trigger]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()) &&
      Object.values(groups).every((options) => {
        const selected = options.filter((o) => filters.includes(o));
        return (
          !selected.length ||
          selected.some((o) =>
            [
              r.portfolio,
              r.team,
              r.trigger,
              r.reasons.length ? "Needs attention" : "Healthy",
            ].includes(o),
          )
        );
      }),
  );
  function reset() {
    setFilters([]);
    setSearch("");
  }
  return (
    <>
      <header>
        {brand}
        <div className="grow" />
        <label className="env">
          <Layers /> <span>Environment</span>
          <select
            aria-label="Environment"
            value={env}
            onChange={(e) => {
              setInfo(undefined);
              setEnv(e.target.value);
            }}
          >
            {unique(data.map((r) => r.environment)).map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <div className="user">
          <b>{info.login[0].toUpperCase()}</b>
          <span>
            {info.login}
            <small>{role}</small>
          </span>
        </div>
        {!preview && (
          <button aria-label="Sign out" onClick={logout}>
            <LogOut />
          </button>
        )}
      </header>
      <main>
        <div className="row wrap">
          <div className="grow">
            <h1>Regression health</h1>
            <p>
              Latest completed runs across {all.length} projects · Mock data
              {preview && " · Read-only demo"}
            </p>
          </div>
          {admin && (
            <button className="bordered" onClick={() => setEditing("org")}>
              <Settings2 /> Organization defaults
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="layout">
          <aside>
            <div className="row">
              <SlidersHorizontal />
              <strong className="grow">Filters</strong>
              <button className="green" onClick={reset}>
                Reset
              </button>
            </div>
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="Search projects"
                placeholder="Search projects"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {Object.entries(groups).map(([name, options]) => (
              <fieldset key={name}>
                <legend>{name}</legend>
                {options.map((o) => (
                  <label key={o}>
                    <input
                      type="checkbox"
                      checked={filters.includes(o)}
                      onChange={(e) =>
                        setFilters(
                          e.target.checked
                            ? [...filters, o]
                            : filters.filter((v) => v !== o),
                        )
                      }
                    />
                    {o}
                  </label>
                ))}
              </fieldset>
            ))}
          </aside>
          <div className="results">
            {!visible.length && (
              <article>
                No matching projects.{" "}
                <button className="green" onClick={reset}>
                  Clear filters
                </button>
              </article>
            )}
            {[true, false].map((bad) => {
              const list = visible.filter((r) => !!r.reasons.length === bad);
              return list.length ? (
                <section key={String(bad)} className={bad ? "bad" : "good"}>
                  <h2>
                    {bad ? <TriangleAlert /> : <CircleCheck />}
                    {bad ? "Needs attention" : "Healthy"} <em>{list.length}</em>
                  </h2>
                  {unique(list.map((r) => r.portfolio)).map((portfolio) => {
                    const part = list.filter((r) => r.portfolio === portfolio);
                    return unique(part.map((r) => r.team)).map((team) => (
                      <div key={portfolio + team}>
                        <h3>
                          {portfolio} <ChevronRight />
                          {team}
                        </h3>
                        {part
                          .filter((r) => r.team === team)
                          .map((r) => (
                            <Card
                              key={r.id}
                              run={r}
                              edit={
                                admin ||
                                owners.some(
                                  (o) =>
                                    o.project === r.project && o.uid === uid,
                                )
                                  ? () => setEditing(r.project)
                                  : undefined
                              }
                            />
                          ))}
                      </div>
                    ));
                  })}
                </section>
              ) : null;
            })}
          </div>
        </div>
      </main>
      {editing && (
        <Editor
          project={editing}
          info={info}
          env={env}
          close={() => setEditing("")}
          save={async (path, value) => {
            await request(path, value);
            setRefresh((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
function Card({
  run: r,
  edit,
}: {
  run: Run & ReturnType<typeof evaluate>;
  edit?(): void;
}) {
  return (
    <article>
      <div className="row wrap">
        <h4 className="grow">{r.project}</h4>
        {edit && (
          <button onClick={edit} aria-label={"Thresholds for " + r.project}>
            <Settings2 />
            Thresholds
          </button>
        )}
      </div>
      <div className="stats">
        <div>
          <strong>
            {r.rate === null ? "Unavailable" : +r.rate.toFixed(2) + "%"}
          </strong>
          Pass rate
        </div>
        {counts.map((k) => (
          <div key={k}>
            <strong>{r[k]}</strong>
            <span>
              <i className={k} />
              {k}
            </span>
          </div>
        ))}
      </div>
      {!!r.reasons.length && (
        <div className="reason">
          <TriangleAlert />
          {r.reasons.join(" · ")}
        </div>
      )}
      <footer className="row wrap">
        <Clock3 />
        {new Date(r.completed!).toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}{" "}
        · {r.trigger}
        <div className="grow" />
        <a href={r.execution} target="_blank" rel="noreferrer">
          Execution #{r.id}
          <ArrowUpRight />
        </a>
        <a href={r.report} target="_blank" rel="noreferrer">
          Report <ExternalLink />
        </a>
      </footer>
    </article>
  );
}
function Editor({
  project,
  env,
  info,
  close,
  save,
}: {
  project: string;
  env: string;
  info: Dashboard;
  close(): void;
  save: (path: string, value: unknown) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const org = project === "org",
    rules = info.rules[project] ?? info.rules.org;
  async function update(value: unknown, assignment = false) {
    setBusy(true);
    setError("");
    try {
      await save(
        assignment
          ? "/owners/" + encodeURIComponent(project)
          : "/policy/" + env + "/" + encodeURIComponent(project),
        value,
      );
      if (!assignment) close();
    } catch {
      setError("Unable to save. Check your access and values.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} onCancel={close} aria-labelledby="title">
      <div className="row">
        <h2 id="title" className="grow">
          {org ? "Organization defaults" : project}
        </h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <p>
        {env} ·{" "}
        {org
          ? "Applies to projects without overrides"
          : info.rules[project]
            ? "Project override"
            : "Using organization defaults"}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          update(
            Object.fromEntries(
              Array.from(new FormData(e.currentTarget), ([k, v]) => [
                k,
                Number(v),
              ]),
            ),
          );
        }}
      >
        {(Object.keys(labels) as (keyof Rules)[]).map((k) => (
          <label key={k}>
            {labels[k]}
            <input
              name={k}
              type="number"
              required
              min={k === "hours" ? 1 : 0}
              max={k === "pass" ? 100 : 1000000}
              step={k === "pass" ? 0.01 : 1}
              defaultValue={rules[k]}
            />
          </label>
        ))}
        <div className="row wrap">
          {!org && info.rules[project] && (
            <button type="button" disabled={busy} onClick={() => update(null)}>
              Use defaults
            </button>
          )}
          <div className="grow" />
          <button className="primary" disabled={busy}>
            Save thresholds
          </button>
        </div>
      </form>
      {info.admin && !org && (
        <fieldset>
          <legend>Project owners · all environments</legend>
          {info.members
            .filter((m) => m.uid !== info.uid)
            .map((m) => (
              <label key={m.uid}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={info.owners.some(
                    (o) => o.project === project && o.uid === m.uid,
                  )}
                  onChange={(e) =>
                    update({ uid: m.uid, grant: e.target.checked }, true)
                  }
                />
                {m.login} · GitHub ID {m.uid}
              </label>
            ))}
        </fieldset>
      )}
      <p role="alert">{error}</p>
    </dialog>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

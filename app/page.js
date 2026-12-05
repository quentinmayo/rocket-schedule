"use client";
import { RegistryIcon, IconEditor } from "./icons";
import AirflowControls from "./airflow-controls";
import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  CalendarDays,
  CopyCheck,
  GitCompareArrows,
  KeyRound,
  Layers3,
  LayoutList,
  LogOut,
  Network,
  Plus,
  RadioTower,
  RefreshCw,
  Search,
  UserRound,
  Waypoints,
} from "lucide-react";
import { fields, statuses, permissions } from "../lib/model";
import {
  Brand,
  Badge,
  ErrorLine,
  Field,
  Modal,
  request,
  useAction,
} from "./ui";
import { AccessForm, Details, JobForm, SourceForm } from "./forms";

function Login({ onLogin }) {
  const { error, busy, run } = useAction();
  return (
    <main className="login">
      <section className="intro">
        <Brand />
        <div className="intro-inner">
          <div className="kicker">
            <i /> THE ROCKETS FRAMEWORK
          </div>
          <h1>
            Scheduled work,
            <br />
            in one place<span>.</span>
          </h1>
          <p>Track what runs, where it lives, and who owns it.</p>
          <div className="framework">
            {fields.map(([k, v], i) => (
              <div key={k}>
                <b className={"letter l" + i}>{"ROCKETS"[i]}</b>
                <span>{v}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="login-right">
        <form
          className="login-form"
          onSubmit={(e) => {
            e.preventDefault();
            const b = Object.fromEntries(new FormData(e.target));
            run(async () => onLogin(await request("login", "POST", b)));
          }}
        >
          <div className="login-symbol">
            <KeyRound size={24} />
          </div>
          <h2>Workspace sign in</h2>
          <p>Sign in to your schedule registry.</p>
          <Field label="Username">
            <input name="username" required autoComplete="username" />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </Field>
          <ErrorLine error={error} />
          <button className="login-submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
const views = [
  ["Schedules", CalendarDays],
  ["Sources", Waypoints],
  ["Duplicate review", GitCompareArrows],
  ["Access", KeyRound],
];
const emptyData = {
  jobs: [],
  sources: [],
  duplicates: [],
  keys: [],
  viewers: [],
};
function Blank({ icon: Icon, title, description, children }) {
  return (
    <div className="blank">
      <div className="blank-icon">
        <Icon size={25} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}
function Stat({ icon: Icon, label, value, tone, onClick }) {
  return (
    <button className="stat" onClick={onClick}>
      <span className={"stat-icon " + tone}>
        <Icon size={19} />
      </span>
      <span>
        <small>{label}</small>
        <strong>{value}</strong>
      </span>
    </button>
  );
}
function Workspace({ user, onLogout }) {
  const admin = user.role === "admin",
    [data, setData] = useState(emptyData),
    [view, setView] = useState("Schedules"),
    [modal, setModal] = useState(""),
    [selected, select] = useState(null),
    [filter, setFilter] = useState(""),
    [sourceId, setSource] = useState(""),
    [status, setStatus] = useState(""),
    [sort, setSort] = useState("Updated"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [revoke, setRevoke] = useState(null);
  const { run, busy, error: actionError } = useAction();
  const refresh = useCallback(async () => {
    try {
      const endpoints = [
        "jobs",
        "sources",
        "duplicates",
        ...(admin ? ["keys", "viewers"] : []),
      ];
      const results = await Promise.all(endpoints.map((path) => request(path)));
      setData({
        ...emptyData,
        ...Object.fromEntries(endpoints.map((key, i) => [key, results[i]])),
      });
      setError("");
    } catch (e) {
      if (e.status === 401) onLogout();
      else setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [admin, onLogout]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30000);
    return () => clearInterval(t);
  }, [refresh]);
  const { sources, jobs, duplicates, keys, viewers } = data;
  const bySource = new Map(sources.map((s) => [s.id, s])),
    byJob = new Map(jobs.map((j) => [j.id, j]));
  const visible = jobs.filter(
    (j) =>
      (!sourceId || j.source === sourceId) &&
      (!status || j.status === status) &&
      [
        j.title,
        j.responsibility,
        j.cadence,
        j.externalId,
        bySource.get(j.source)?.name,
      ]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  if (sort === "Next run")
    visible.sort((a, b) => (a.nextRun || "z").localeCompare(b.nextRun || "z"));
  const close = () => setModal(""),
    show = (j) => {
      select(j.id);
      setModal("details");
    },
    current = byJob.get(selected);
  const sourceButton = (
    <button onClick={() => setModal("source")}>
      <Plus size={17} />
      Add source
    </button>
  );
  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav>
          {views
            .filter(([v]) => v !== "Access" || admin)
            .map(([v, I]) => (
              <button
                key={v}
                className={v === view ? "nav current" : "nav"}
                onClick={() => setView(v)}
              >
                <I size={19} />
                {v}
                {v === "Duplicate review" && duplicates.length > 0 && (
                  <em>{duplicates.length}</em>
                )}
              </button>
            ))}
        </nav>
        <div className="account">
          <div className="avatar">
            <UserRound size={18} />
          </div>
          <div>
            <b>{user.username}</b>
            <small>{admin ? "Administrator" : "Read-only viewer"}</small>
          </div>
          <button
            className="icon"
            aria-label="Sign out"
            onClick={() =>
              run(async () => {
                await request("logout", "POST");
                onLogout();
              })
            }
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <span>
            <Layers3 size={16} /> Workspace <i>/</i> <b>{view}</b>
          </span>
          <button
            className="icon"
            aria-label="Refresh workspace"
            onClick={refresh}
          >
            <RefreshCw size={16} />
          </button>
        </header>
        <div className="content">
          <div className="pagehead">
            <div>
              <h1>{view === "Schedules" ? "Schedule registry" : view}</h1>
              <p>
                {
                  {
                    Schedules:
                      "Scheduled tasks across your tools and machines.",
                    Sources:
                      "The schedulers, tools, and machines that own your work.",
                    "Duplicate review":
                      "Review schedules that may be doing the same work.",
                    Access: "Manage read-only viewers and integration keys.",
                  }[view]
                }
              </p>
            </div>
            {admin &&
              view === "Schedules" &&
              (sources.length ? (
                <button
                  onClick={() => {
                    select(null);
                    setModal("job");
                  }}
                >
                  <Plus size={17} />
                  Add schedule
                </button>
              ) : (
                sourceButton
              ))}
            {admin && view === "Sources" && sourceButton}
            {view === "Access" && (
              <button onClick={() => setModal("viewer")}>
                <Plus size={17} />
                Add viewer
              </button>
            )}
          </div>
          <ErrorLine error={error || actionError} />
          {loading ? (
            <p>Loading workspace…</p>
          ) : view === "Schedules" ? (
            <>
              <div className="stats">
                <Stat
                  icon={LayoutList}
                  tone="orange"
                  label="Total schedules"
                  value={jobs.length}
                  onClick={() => {
                    setFilter("");
                    setSource("");
                    setStatus("");
                  }}
                />
                <Stat
                  icon={Activity}
                  tone="green"
                  label="Active schedules"
                  value={jobs.filter((j) => j.status === "Active").length}
                  onClick={() => {
                    setFilter("");
                    setSource("");
                    setStatus("Active");
                  }}
                />
                <Stat
                  icon={RadioTower}
                  tone="blue"
                  label="Sources"
                  value={sources.length}
                  onClick={() => setView("Sources")}
                />
                <Stat
                  icon={CopyCheck}
                  tone="purple"
                  label="Possible duplicates"
                  value={duplicates.length}
                  onClick={() => setView("Duplicate review")}
                />
              </div>
              <section className="card">
                <div className="card-title">
                  <h2>
                    All schedules <em>{visible.length}</em>
                  </h2>
                  <select
                    aria-label="Sort schedules"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option>Updated</option>
                    <option>Next run</option>
                  </select>
                </div>
                <div className="filters">
                  <div className="search">
                    <Search size={17} />
                    <input
                      aria-label="Search schedules"
                      placeholder="Search schedules…"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  </div>
                  <select
                    aria-label="Filter by source"
                    value={sourceId}
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value="">All sources</option>
                    {sources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {statuses.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                {visible.length ? (
                  <div className="tablewrap">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Task",
                            "Origin source",
                            "Cadence",
                            "Next run",
                            "Status",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((j) => (
                          <tr key={j.id}>
                            <td>
                              <button
                                className="text-btn"
                                onClick={() => show(j)}
                              >
                                <RegistryIcon
                                  item={j.icon ? j : bySource.get(j.source)}
                                  type={j.icon ? "jobs" : "sources"}
                                />
                                {j.title}
                              </button>
                              {j.externalId && <small>{j.externalId}</small>}
                            </td>
                            <td>
                              {bySource.get(j.source)?.name}
                              <small>{bySource.get(j.source)?.kind}</small>
                            </td>
                            <td>
                              <code>{j.cadence || "—"}</code>
                              {j.timezone && <small>{j.timezone}</small>}
                            </td>
                            <td>
                              {j.nextRun
                                ? new Date(j.nextRun).toLocaleString()
                                : "—"}
                            </td>
                            <td>
                              <Badge status={j.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Blank
                    icon={CalendarDays}
                    title={
                      jobs.length ? "No matching schedules" : "No schedules yet"
                    }
                    description={
                      jobs.length
                        ? "Try another search, source, or status."
                        : sources.length
                          ? "Add a schedule or let an integration report its first job."
                          : admin
                            ? "Add the first source to start tracking its schedules."
                            : "Your administrator can connect a source to get started."
                    }
                  />
                )}
              </section>
            </>
          ) : view === "Sources" ? (
            <div className="sourcegrid">
              {sources.map((s) => (
                <article className="card source" key={s.id}>
                  <div className="stat-icon blue">
                    {s.icon ? (
                      <RegistryIcon item={s} type="sources" />
                    ) : (
                      <Network size={20} />
                    )}
                  </div>
                  <small>{s.kind}</small>
                  <h2>{s.name}</h2>
                  {s.machine && <p>{s.machine}</p>}
                  {admin && (
                    <IconEditor item={s} type="sources" refresh={refresh} />
                  )}
                  <button
                    className="secondary"
                    onClick={() => {
                      setSource(s.id);
                      setStatus("");
                      setFilter("");
                      setView("Schedules");
                    }}
                  >
                    View schedules (
                    {jobs.filter((j) => j.source === s.id).length})
                  </button>
                  {s.kind === "Airflow" && (
                    <AirflowControls
                      source={s}
                      admin={admin}
                      refresh={refresh}
                    />
                  )}
                </article>
              ))}
              {!sources.length && (
                <section className="card">
                  <Blank
                    icon={Waypoints}
                    title="No sources yet"
                    description="A source can be a single laptop, a scheduler, or an agent instance."
                  />
                </section>
              )}
            </div>
          ) : view === "Duplicate review" ? (
            <section className="card">
              <div className="card-title">
                <h2>
                  Possible duplicates <em>{duplicates.length}</em>
                </h2>
              </div>
              {duplicates.length ? (
                duplicates.map((p) => (
                  <article className="pair" key={p.left + p.right}>
                    <div className="pair-jobs">
                      {[p.left, p.right].map((id) => {
                        const j = byJob.get(id);
                        return j ? (
                          <div key={id}>
                            <button
                              className="text-btn"
                              onClick={() => show(j)}
                            >
                              {j.title}
                            </button>
                            <small>
                              {bySource.get(j.source)?.name} ·{" "}
                              {j.cadence || "Cadence unspecified"} {j.timezone}
                            </small>
                          </div>
                        ) : null;
                      })}
                    </div>
                    <div className="reasons">
                      {p.reasons.map((r) => (
                        <span key={r}>{r}</span>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <Blank
                  icon={GitCompareArrows}
                  title="No duplicate candidates"
                  description="Schedules with matching identifiers, names, or similar responsibilities will appear here."
                />
              )}
            </section>
          ) : (
            <div className="access-grid">
              <section className="card">
                <div className="card-title">
                  <h2>
                    Integration keys <em>{keys.length}</em>
                  </h2>
                  <button
                    className="secondary"
                    onClick={() => setModal(sources.length ? "key" : "source")}
                  >
                    {sources.length ? "Create key" : "Add source"}
                  </button>
                </div>
                {keys.map((k) => (
                  <div className="access-row" key={k.id}>
                    <KeyRound size={18} />
                    <div>
                      <b>{k.label}</b>
                      <small>
                        {bySource.get(k.source)?.name} · {permissions[k.scope]}
                      </small>
                    </div>
                    <button
                      className="secondary"
                      onClick={() =>
                        setRevoke({ path: "keys/" + k.id, label: k.label })
                      }
                    >
                      Revoke
                    </button>
                  </div>
                ))}
                {!keys.length && (
                  <p className="emptyline">No API keys issued.</p>
                )}
              </section>
              <section className="card">
                <div className="card-title">
                  <h2>
                    Read-only viewers <em>{viewers.length}</em>
                  </h2>
                </div>
                {viewers.map((v) => (
                  <div className="access-row" key={v.username}>
                    <UserRound size={18} />
                    <b>{v.username}</b>
                    <button
                      className="secondary"
                      onClick={() =>
                        setRevoke({
                          path: "viewers/" + encodeURIComponent(v.username),
                          label: v.username,
                        })
                      }
                    >
                      Revoke
                    </button>
                  </div>
                ))}
                {!viewers.length && (
                  <p className="emptyline">No viewer accounts created.</p>
                )}
              </section>
            </div>
          )}
        </div>
      </main>
      {modal === "source" && <SourceForm close={close} refresh={refresh} />}
      {(modal === "viewer" || modal === "key") && (
        <AccessForm
          mode={modal}
          sources={sources}
          close={close}
          refresh={refresh}
        />
      )}
      {modal === "job" && (
        <JobForm
          job={current}
          sources={sources}
          close={close}
          refresh={refresh}
        />
      )}
      {modal === "details" && current && (
        <Details
          job={current}
          source={bySource.get(current.source)}
          admin={admin}
          close={close}
          edit={() => setModal("job")}
          refresh={refresh}
        />
      )}
      {revoke && (
        <Modal title="Revoke access?" onClose={() => setRevoke(null)}>
          <p>
            Access for <strong>{revoke.label}</strong> will end immediately.
          </p>
          <ErrorLine error={actionError} />
          <footer>
            <button className="secondary" onClick={() => setRevoke(null)}>
              Cancel
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request(revoke.path, "DELETE");
                  setRevoke(null);
                  await refresh();
                })
              }
            >
              Revoke access
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
export default function Page() {
  const [user, setUser] = useState(undefined),
    [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    request("me")
      .then(setUser)
      .catch((e) => (e.status === 401 ? setUser(null) : setError(e.message)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const logout = useCallback(() => setUser(null), []);
  if (error)
    return (
      <main className="splash">
        <Brand />
        <ErrorLine error={error} />
        <button onClick={load}>Retry</button>
      </main>
    );
  if (user === undefined)
    return (
      <main className="splash">
        <Brand />
        <p>Opening workspace…</p>
      </main>
    );
  return user ? (
    <Workspace user={user} onLogout={logout} />
  ) : (
    <Login onLogin={setUser} />
  );
}

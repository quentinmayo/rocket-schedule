"use client";
import { useListLocation, Toolbar, Pager } from "./list-controls";
import { listHref, filterRows, paginate } from "../lib/list-view";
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
    [modal, setModal] = useState(""),
    [selected, select] = useState(null),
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
  const route = useListLocation(admin);
  const { view, values, navigate, update } = route;
  const rows = filterRows(view, values, data, bySource, byJob);
  const list = paginate(rows, values);
  useEffect(() => {
    if (loading || error) return;
    if (
      (values.page !== undefined && values.page !== String(list.page)) ||
      (values.size !== undefined && values.size !== String(list.size))
    ) {
      navigate(view, { ...values, page: list.page, size: list.size }, true);
    }
  }, [loading, error, values, list.page, list.size, navigate, view]);
  useEffect(() => {
    const closeDialogs = () => {
      setModal("");
      setRevoke(null);
    };
    window.addEventListener("popstate", closeDialogs);
    return () => window.removeEventListener("popstate", closeDialogs);
  }, []);
  const sourceFilter = {
    key: "source",
    label: "Filter by source",
    all: "All sources",
    options: sources.map((s) => [s.id, s.name]),
  };
  const names = (items) => [...new Set(items)].sort().map((v) => [v, v]);
  const filters = {
    Schedules: [
      sourceFilter,
      {
        key: "status",
        label: "Filter by status",
        all: "All statuses",
        options: statuses.map((s) => [s, s]),
      },
    ],
    Sources: [
      {
        key: "kind",
        label: "Filter by tool",
        all: "All tools",
        options: names(sources.map((s) => s.kind)),
      },
    ],
    "Duplicate review": [
      sourceFilter,
      {
        key: "reason",
        label: "Filter by match reason",
        all: "All match reasons",
        options: names(duplicates.flatMap((p) => p.reasons)),
      },
    ],
    Access: [
      {
        key: "type",
        label: "Filter by access type",
        all: "All access types",
        options: [
          ["key", "Integration keys"],
          ["viewer", "Read-only viewers"],
        ],
      },
      sourceFilter,
    ],
  };
  const toolbar = <Toolbar route={route} filters={filters[view]} />;
  const pager = <Pager list={list} update={update} />;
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
              <a
                key={v}
                href={listHref(v)}
                aria-current={v === view ? "page" : undefined}
                className={v === view ? "nav current" : "nav"}
                onClick={(e) => {
                  if (
                    e.button === 0 &&
                    !e.ctrlKey &&
                    !e.metaKey &&
                    !e.shiftKey &&
                    !e.altKey
                  ) {
                    e.preventDefault();
                    navigate(v);
                  }
                }}
              >
                <I size={19} />
                {v}
                {v === "Duplicate review" && duplicates.length > 0 && (
                  <em>{duplicates.length}</em>
                )}
              </a>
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
                  onClick={() => navigate("Schedules", { size: values.size })}
                />
                <Stat
                  icon={Activity}
                  tone="green"
                  label="Active schedules"
                  value={jobs.filter((j) => j.status === "Active").length}
                  onClick={() =>
                    navigate("Schedules", {
                      status: "Active",
                      size: values.size,
                    })
                  }
                />
                <Stat
                  icon={RadioTower}
                  tone="blue"
                  label="Sources"
                  value={sources.length}
                  onClick={() => navigate("Sources")}
                />
                <Stat
                  icon={CopyCheck}
                  tone="purple"
                  label="Possible duplicates"
                  value={duplicates.length}
                  onClick={() => navigate("Duplicate review")}
                />
              </div>
              <section className="card">
                <div className="card-title">
                  <h2>
                    All schedules <em>{list.total}</em>
                  </h2>
                  <select
                    aria-label="Sort schedules"
                    value={values.sort || ""}
                    onChange={(e) => update({ sort: e.target.value })}
                  >
                    <option value="">Updated</option>
                    <option value="next">Next run</option>
                  </select>
                </div>
                {toolbar}
                {list.total ? (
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
                        {list.items.map((j) => (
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
                {pager}
              </section>
            </>
          ) : view === "Sources" ? (
            <section className="source-list">
              {toolbar}
              <div className="sourcegrid">
                {list.items.map((s) => (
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
                      onClick={() => navigate("Schedules", { source: s.id })}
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
                {!list.total && (
                  <section className="card">
                    <Blank
                      icon={Waypoints}
                      title={
                        sources.length
                          ? "No matching sources"
                          : "No sources yet"
                      }
                      description={
                        sources.length
                          ? "Try another search or tool."
                          : "A source can be a single laptop, a scheduler, or an agent instance."
                      }
                    />
                  </section>
                )}
              </div>
              {pager}
            </section>
          ) : view === "Duplicate review" ? (
            <section className="card">
              <div className="card-title">
                <h2>
                  Possible duplicates <em>{list.total}</em>
                </h2>
              </div>
              {toolbar}
              {list.total ? (
                list.items.map((p) => (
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
                  title={
                    duplicates.length
                      ? "No matching candidates"
                      : "No duplicate candidates"
                  }
                  description={
                    duplicates.length
                      ? "Try another search, source, or match reason."
                      : "Schedules with matching identifiers, names, or similar responsibilities will appear here."
                  }
                />
              )}
              {pager}
            </section>
          ) : (
            <section className="card">
              <div className="card-title">
                <h2>
                  Workspace access <em>{list.total}</em>
                </h2>
                <button
                  className="secondary"
                  onClick={() => setModal(sources.length ? "key" : "source")}
                >
                  {sources.length ? "Create key" : "Add source"}
                </button>
              </div>
              {toolbar}
              {list.items.map((entry) => (
                <div key={entry.path} className="access-row">
                  {entry.type === "key" ? (
                    <KeyRound size={18} />
                  ) : (
                    <UserRound size={18} />
                  )}
                  <div>
                    <b>{entry.label}</b>
                    <small>
                      {entry.type === "key"
                        ? [
                            bySource.get(entry.source)?.name,
                            permissions[entry.scope],
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "Read-only viewer"}
                    </small>
                  </div>
                  <button
                    className="secondary"
                    onClick={() =>
                      setRevoke({ path: entry.path, label: entry.label })
                    }
                  >
                    Revoke
                  </button>
                </div>
              ))}
              {!list.total && (
                <p className="emptyline">
                  {keys.length || viewers.length
                    ? "No access entries match these filters."
                    : "No integration keys or viewers yet."}
                </p>
              )}
              {pager}
            </section>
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

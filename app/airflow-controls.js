"use client";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { request, ErrorLine, useAction } from "./ui";
export default function AirflowControls({ source: s, admin, refresh }) {
  const { run, busy, error } = useAction();
  const [setup, setSetup] = useState(false);
  const url = "sources/" + s.id + "/sync";
  const connected = Number(s.sync_seen) > 0;
  const stale = connected && Date.now() - Number(s.sync_seen) > 180000;
  const running = Number(s.sync_expires) > Date.now();
  const queued = Number(s.sync_queued) > 0;
  const minutes = s.sync_minutes ?? 15;
  return (
    <section className="airflow-sync" aria-label="Airflow sync">
      <h3>Airflow sync</h3>
      <p role="status">
        {running
          ? "Sync in progress"
          : queued
            ? "Queued for the connector"
            : !connected
              ? "Waiting for a connector"
              : stale
                ? "Connector offline"
                : "Connector online"}
      </p>
      {!!Number(s.sync_success) && (
        <small>
          Last synced {new Date(Number(s.sync_success)).toLocaleString()}
        </small>
      )}
      {s.sync_result && <small>{s.sync_result}</small>}
      {admin ? (
        <>
          <label>
            Check for changes{" "}
            <select
              value={minutes}
              disabled={busy}
              onChange={(e) => {
                const minutes = Number(e.target.value);
                run(async () => {
                  await request(url, "PATCH", { minutes });
                  await refresh();
                });
              }}
            >
              {[0, 5, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n ? "Every " + n + " minutes" : "Manual only"}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || queued || running}
            onClick={() =>
              run(async () => {
                await request(url, "POST");
                await refresh();
              })
            }
          >
            <RefreshCw size={15} />
            Sync now
          </button>
          <button
            className="secondary"
            onClick={() => setSetup(!setup)}
            aria-expanded={setup}
          >
            Connector setup
          </button>
          {setup && (
            <p>
              Generate a “Write own schedules” key in Access, store it in the
              Airflow connection, and install the connector DAG.{" "}
              <a
                href="https://github.com/quentinmayo/rocket-schedule#airflow-sync"
                target="_blank"
                rel="noreferrer"
              >
                Setup guide
              </a>
            </p>
          )}
          <ErrorLine error={error} />
        </>
      ) : (
        <small>
          {minutes
            ? "Checks every " + minutes + " minutes"
            : "Manual sync only"}
        </small>
      )}
    </section>
  );
}

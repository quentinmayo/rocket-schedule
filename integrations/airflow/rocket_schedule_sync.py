"""Publish Airflow 2.10 schedule metadata to Rocket Schedule using a source key."""
from datetime import timedelta
from urllib.parse import quote, urlsplit

import pendulum
import requests
from airflow.decorators import dag, task
from airflow.hooks.base import BaseHook
from airflow.models import DagModel, DagRun
from airflow.models.serialized_dag import SerializedDagModel
from airflow.utils.session import create_session
from sqlalchemy import func


def origin(value):
    parsed = urlsplit(value or "")
    if (parsed.scheme not in ("http", "https") or not parsed.hostname or
            parsed.username or parsed.password or parsed.query or parsed.fragment or
            parsed.path not in ("", "/")):
        raise ValueError("Configure a complete HTTP(S) origin in the Airflow connection.")
    return value.rstrip("/")


def stamp(value):
    return pendulum.instance(value).in_timezone("UTC").isoformat(timespec="milliseconds").replace("+00:00", "Z") if value else ""


def inventory(airflow_url):
    """Finish collecting all DAGs before reconciling a missing upstream row."""
    rows = {}
    with create_session() as db:
        dags = db.query(DagModel).filter(DagModel.is_active.is_(True), DagModel.is_subdag.is_(False)).all()
        for d in dags:
            id = d.dag_id
            serialized = db.query(SerializedDagModel).filter_by(dag_id=id).first()
            metadata = serialized.data.get("dag", {}) if serialized else {}
            runs = db.query(DagRun).filter_by(dag_id=id)
            latest = runs.order_by(func.coalesce(DagRun.start_date, DagRun.queued_at, DagRun.execution_date).desc(), DagRun.id.desc()).first()
            counts = dict(runs.with_entities(DagRun.state, func.count()).filter(DagRun.state.in_(["queued", "running"])).group_by(DagRun.state).all())
            proof = f"Airflow reports {counts.get('running', 0)} running and {counts.get('queued', 0)} queued. "
            if latest:
                when = stamp(latest.end_date or latest.start_date or latest.queued_at)
                proof += f"Latest {latest.run_type} run: {latest.state}" + (f" at {when}." if when else ".")
            else:
                proof += "No DAG run recorded."
            if d.has_import_errors:
                proof += " Airflow reports import errors."
            cadence = d.schedule_interval
            row = {
                "title": (d.dag_display_name or id)[:200],
                "status": "Paused" if d.is_paused else "Blocked" if d.has_import_errors else "Active",
                "cadence": str(cadence if isinstance(cadence, (str, timedelta)) else d.timetable_description or "Manual or event-triggered")[:4000],
                "nextRun": "" if d.is_paused else stamp(d.next_dagrun_create_after),
                "proof": proof,
                "link": f"{airflow_url}/dags/{quote(id, safe='')}/grid",
            }
            if isinstance(metadata.get("timezone"), str):
                row["timezone"] = metadata["timezone"]
            if d.description:
                row["responsibility"] = d.description[:4000]
            rows[id] = row
    return rows


@dag(dag_id="rocket_schedule_sync", schedule="* * * * *", start_date=pendulum.datetime(2024, 1, 1, tz="UTC"),
     catchup=False, max_active_runs=1, dagrun_timeout=timedelta(minutes=9),
     description="Check for Rocket Schedule sync requests and publish Airflow schedule changes.")
def rocket_schedule_sync():
    @task(execution_timeout=timedelta(minutes=8), do_xcom_push=False)
    def check_for_sync():
        conn = BaseHook.get_connection("rocket_schedule")
        base = origin(conn.host)
        upstream = origin(conn.extra_dejson.get("airflow_url"))
        with requests.Session() as client:
            client.headers["Authorization"] = "Bearer " + conn.password
            def api(method, path, data=None):
                response = client.request(method, base + "/api/v1/" + path, json=data,
                                          allow_redirects=False, timeout=(5, 20))
                if not 200 <= response.status_code < 300:
                    raise RuntimeError(f"Rocket Schedule {method} {path} returned HTTP {response.status_code}")
                return response.json()
            identity = api("GET", "me")
            if identity.get("role") != "key" or identity.get("scope") != "own":
                raise ValueError("Use a Write own schedules key for the Airflow source.")
            source = identity["source"]
            prefix = "sources/" + quote(source, safe="")
            lease = api("POST", prefix + "/sync/claim")["lease"]
            if not lease:
                return
            try:
                rows = inventory(upstream)
                existing = {row["externalId"]: row for row in api("GET", "jobs")
                            if row["source"] == source and row["externalId"]}
                updates = 0
                for id, row in rows.items():
                    old = existing.get(id)
                    if old is None or any(old.get(k) != v for k, v in row.items()):
                        if old:
                            row["version"] = old["version"]
                        api("PUT", prefix + "/jobs/" + quote(id, safe=""), row)
                        updates += 1
                for id in existing.keys() - rows.keys():
                    old = existing[id]
                    removed = {"status":"Paused", "nextRun":"", "proof":"DAG absent from the latest Airflow inventory."}
                    if old["link"] == f"{upstream}/dags/{quote(id, safe='')}/grid" and any(old[k] != v for k,v in removed.items()):
                        api("PATCH", "jobs/" + old["id"], {**removed, "version": old["version"]})
                        updates += 1
                api("POST", prefix + "/sync/finish", {"lease": lease, "ok":True, "count":len(rows), "changes":updates})
            except Exception:
                api("POST", prefix + "/sync/finish", {"lease":lease, "ok":False})
                raise
    check_for_sync()


rocket_schedule_sync()

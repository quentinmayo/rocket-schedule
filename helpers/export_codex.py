"""Export installed Codex automations without exporting their prompts."""
import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
import socket
import sqlite3


def stamp(value):
    return datetime.fromtimestamp(value / 1000, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z") if value else ""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--output", required=True, type=Path)
    args = p.parse_args()
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
    installed = {f.parent.name for f in (home / "automations").glob("*/automation.toml")}
    jobs = []
    with sqlite3.connect((home / "sqlite/codex.db").as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        for a in db.execute("SELECT id,name,status,rrule,next_run_at,last_run_at,target_thread_id FROM automations ORDER BY name"):
            if a["id"] not in installed:
                continue
            states = {"ACTIVE": "Active", "PAUSED": "Paused"}
            if a["status"] not in states:
                raise ValueError("Unrecognized Codex status: " + a["status"])
            thread = a["target_thread_id"]
            if not thread:
                run = db.execute("SELECT thread_id FROM automation_runs WHERE automation_id=? ORDER BY created_at DESC LIMIT 1",(a["id"],)).fetchone()
                thread = run[0] if run else None
            jobs.append(dict(title=a["name"], externalId=a["id"], status=states[a["status"]], cadence=a["rrule"],
                             timezone=os.getenv("TZ") or "", nextRun=stamp(a["next_run_at"]) if a["status"]=="ACTIVE" else "",
                             link="codex://threads/" + thread if thread else "", localOnly=bool(thread),
                             proof="Last scheduler dispatch: " + stamp(a["last_run_at"]) if a["last_run_at"] else "No dispatch recorded in the Codex scheduler."))
    args.output.write_text(json.dumps([dict(name="Codex · " + socket.gethostname(), kind="Codex", machine=socket.gethostname(), jobs=jobs)], indent=2))


if __name__ == "__main__":
    main()

"""Export visible Grok Bot routines and their displayed avatars on macOS."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def roster_files():
    folder = Path.home() / "Library/Application Support/Grok Bot/sand-client-persistence"
    for path in folder.glob("*.blob"):
        try:
            key = base64.b32decode(path.stem.upper() + "=" * (-len(path.stem) % 8)).decode()
        except (ValueError, UnicodeError):
            continue
        if key.endswith(".roster.last-roster"):
            yield path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--roster", type=Path, help="Select one roster when multiple accounts are present.")
    args = parser.parse_args()
    files = [args.roster] if args.roster else list(roster_files())
    if len(files) != 1:
        parser.error("Open Grok Bot and select one account roster with --roster when needed.")
    rows = json.loads(files[0].read_text())["value"]["rows"]
    visible = [r for r in rows if not r.get("isHiddenFromSidebar") and not r.get("isRemovedFromSidebar")]
    names = [r["name"] for r in visible]
    if len(set(names)) != len(names):
        parser.error("Two visible bots share a name. Resolve the ambiguity before exporting.")
    sources = []
    with tempfile.TemporaryDirectory() as tmp:
        reader = str(Path(tmp) / "grok-reader")
        subprocess.run(["swiftc", "-parse-as-library", str(Path(__file__).with_name("grok-reader.swift")), "-o", reader], check=True)
        for row in visible:
            raw = subprocess.check_output([reader, row["name"]], timeout=30)
            panel = json.loads(raw)
            if panel["name"] != row["name"]:
                raise RuntimeError("Bot panel changed during export.")
            jobs = []
            for task in panel["routines"]:
                # The routine list exposes the title and cadence, but no stable routine ID.
                external = "routine-" + hashlib.sha256((row["id"] + "\n" + task["name"]).encode()).hexdigest()[:32]
                jobs.append(dict(externalId=external, title=task["name"], cadence=task["cadence"],
                                 status=task["status"], proof="Schedule and enabled state read from the Grok Bot Activity panel."))
            if len({job["externalId"] for job in jobs}) != len(jobs):
                raise RuntimeError("Duplicate routine names in " + row["name"])
            if jobs:
                sources.append(dict(name=row["name"], kind="Grok Bot", machine="Grok Bot " + row["id"],
                                    icon=panel.get("icon"), jobs=jobs))
            print(f'{row["name"]}: {len(jobs)} routines', file=sys.stderr)
    args.output.write_text(json.dumps(sources, indent=2))


if __name__ == "__main__":
    main()

"""Preview or import a schedule manifest into a Rocket Schedule workspace."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import getpass
import http.cookiejar
import json
import os
from pathlib import Path
from urllib.parse import quote, urlsplit
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Registry:
    def __init__(self, origin):
        self.origin = origin.rstrip("/")
        parsed = urlsplit(self.origin)
        if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            raise ValueError("Use the Rocket Schedule origin, including its scheme and port.")
        self.opener = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, method, path, body=None):
        request = urllib.request.Request(self.origin + "/api/v1/" + path, method=method,
            headers={"Origin": self.origin, "Content-Type": "application/json"},
            data=None if body is None else json.dumps(body).encode())
        with self.opener.open(request, timeout=30) as response:
            return json.load(response)

    def sync(self, groups, replace_icons=False):
        sources = self.call("GET", "sources")
        known = self.call("GET", "jobs")
        result = []
        for group in groups:
            matches = [s for s in sources if s["kind"] == group["kind"] and s["machine"] == group["machine"] and (s["name"] == group["name"] or group["kind"] == "Grok Bot")]
            if len(matches) > 1:
                raise ValueError("Ambiguous source: " + group["name"])
            s = matches[0] if matches else self.call("POST", "sources", {k: group[k] for k in ("name", "kind", "machine")})
            prefix = "sources/" + s["id"]
            if group.get("icon") and (replace_icons or not s.get("icon")):
                self.call("PUT", prefix + "/icon", {"image": group["icon"]})
            existing = {j["externalId"]: j for j in known if j["source"] == s["id"]}

            def upsert(job):
                old = existing.get(job["externalId"])
                if old and all(old.get(k) == v for k, v in job.items()):
                    return "unchanged"
                data = dict(job)
                if old:
                    data["version"] = old["version"]
                self.call("PUT", prefix + "/jobs/" + quote(job["externalId"], safe=""), data)
                return "updated" if old else "created"

            with ThreadPoolExecutor(max_workers=4) as pool:
                states = list(pool.map(upsert, group["jobs"]))
            result.append((s["id"], group))
            print(group["name"], {k:states.count(k) for k in sorted(set(states))}, flush=True)
        actual = {(j["source"], j["externalId"]): j for j in self.call("GET", "jobs")}
        for source, group in result:
            for expected in group["jobs"]:
                row = actual[source, expected["externalId"]]
                if any(row.get(k) != v for k, v in expected.items()):
                    raise RuntimeError("Read-back differs: " + expected["title"])
        print("Verified", sum(len(g["jobs"]) for g in groups), "schedules.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--url", default=os.getenv("ROCKET_URL"))
    parser.add_argument("--username", default=os.getenv("ROCKET_USERNAME", "admin"))
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--replace-icons", action="store_true")
    args = parser.parse_args()
    groups = json.loads(args.manifest.read_text())
    if not args.apply:
        for g in groups:
            print(g["kind"], g["name"], len(g["jobs"]), "schedules")
        return
    if not args.url:
        parser.error("--url or ROCKET_URL is required")
    registry = Registry(args.url)
    registry.call("POST", "login", {"username": args.username, "password": os.getenv("ROCKET_PASSWORD") or getpass.getpass()})
    try:
        registry.sync(groups, args.replace_icons)
    finally:
        registry.call("POST", "logout", {})


if __name__ == "__main__":
    main()

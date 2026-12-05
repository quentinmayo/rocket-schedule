import { createHash, randomBytes, randomUUID } from "node:crypto";
import { database, passwordHash, passwordMatches } from "./db.js";
import { normalizeIcon } from "./icons.js";
import { airflowSync } from "./airflow-sync.js";
import { candidates, fields, permissions, statuses } from "./model.js";

class Failure extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new Failure(status, message);
}
const digest = (value) => createHash("sha256").update(value).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
function json(value, status = 200, headers = {}) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}
function string(value, label, limit = 200, required = false) {
  if (value === undefined && !required) return "";
  if (
    typeof value !== "string" ||
    value.length > limit ||
    (required && !value.trim())
  )
    fail(400, "Invalid " + label + ".");
  return value.trim();
}
async function body(request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    fail(415, "Send application/json.");
  const reader = request.body?.getReader();
  if (!reader) fail(400, "JSON object required.");
  const chunks = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 65536) {
      await reader.cancel();
      fail(413, "Request too large.");
    }
    chunks.push(value);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    fail(400, "Invalid JSON.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    fail(400, "JSON object required.");
  return data;
}
const cookieToken = (req) =>
  req.headers.get("cookie")?.match(/(?:^|;\s*)rs_session=([\w-]+)/)?.[1];
async function actor(q, req) {
  const auth = req.headers.get("authorization");
  if (auth) {
    const token = auth.match(/^Bearer (rs_[\w-]+)$/i)?.[1];
    const [key] = token
      ? await q("SELECT source,scope FROM tokens WHERE digest=$1", [
          digest(token),
        ])
      : [];
    if (key) return { ...key, role: "key" };
  } else if (cookieToken(req)) {
    const [user] = await q(
      "SELECT u.username,u.role FROM users u JOIN sessions s ON u.username=s.username WHERE digest=$1 AND expires>$2",
      [digest(cookieToken(req)), Date.now()],
    );
    if (user) return user;
  }
  fail(401, "Sign in or supply a valid API key.");
}
function admin(a) {
  if (a.role !== "admin") fail(403, "Administrator access required.");
}
function canWrite(a, source) {
  if (
    a.role === "admin" ||
    a.scope === "all" ||
    (a.scope === "own" && a.source === source)
  )
    return;
  fail(403, "This credential cannot change this schedule.");
}
const attempts = new Map();
function loginThrottle(name) {
  const now = Date.now();
  for (const [key, entry] of attempts)
    if (entry.until <= now) attempts.delete(key);
  if (attempts.size >= 1000 && !attempts.has(name))
    fail(429, "Try again in 15 minutes.");
  const entry = attempts.get(name) || { count: 0, until: now + 900000 };
  if (entry.count >= 10) fail(429, "Try again in 15 minutes.");
  entry.count++;
  attempts.set(name, entry);
}
function cookie(req, value, age) {
  const secure = process.env.APP_ORIGIN
    ? process.env.APP_ORIGIN.startsWith("https://")
    : new URL(req.url).protocol === "https:";
  return (
    "rs_session=" +
    value +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    age +
    (secure ? "; Secure" : "")
  );
}
function job(row) {
  return {
    ...JSON.parse(row.data),
    id: row.id,
    source: row.source,
    externalId: row.external_id || "",
    icon: row.icon || "",
    version: row.version,
    updated: row.updated,
  };
}
const jobFields = [
  "title",
  ...fields.map((f) => f[0]),
  "status",
  "timezone",
  "link",
  "localOnly",
  "nextRun",
];
function jobData(input, previous = {}) {
  const data = {};
  for (const key of jobFields) {
    const value = input[key] ?? previous[key];
    if (key === "localOnly") {
      if (value !== undefined && typeof value !== "boolean")
        fail(400, "localOnly must be true or false.");
      data[key] = value ?? false;
    } else
      data[key] = string(
        value ?? (key === "status" ? "Proposed" : ""),
        key,
        key === "title" ? 200 : 4000,
        key === "title",
      );
  }
  if (!statuses.includes(data.status)) fail(400, "Unknown status.");
  if (data.timezone)
    try {
      new Intl.DateTimeFormat("en", { timeZone: data.timezone });
    } catch {
      fail(400, "Use an IANA time zone.");
    }
  if (data.nextRun) {
    if (
      !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(data.nextRun) ||
      !Number.isFinite(Date.parse(data.nextRun))
    )
      fail(400, "Use an ISO next run with timezone.");
    data.nextRun = new Date(data.nextRun).toISOString();
  }
  if (data.link) {
    let url;
    try {
      url = new URL(data.link);
    } catch {
      fail(400, "Invalid origin link.");
    }
    const web = ["https:", "http:"].includes(url.protocol);
    if (
      url.username ||
      url.password ||
      (!web &&
        !["codex:", "cursor:", "vscode:", "obsidian:", "slack:"].includes(
          url.protocol,
        ))
    )
      fail(400, "Unsupported origin link.");
    if (!web) data.localOnly = true;
  }
  return data;
}
async function hasSource(q, id) {
  if (!(await q("SELECT id FROM sources WHERE id=$1", [id])).length)
    fail(404, "Source not found.");
}
async function saveJob(q, a, b, current) {
  const source = current?.source || b.source || a.source;
  canWrite(a, source);
  await hasSource(q, string(source, "source", 100, true));
  if (current && b.source !== undefined && source !== b.source)
    fail(400, "Source ownership is fixed.");
  if (
    current &&
    b.externalId !== undefined &&
    b.externalId !== current.externalId
  )
    fail(400, "External job ID is fixed.");
  const data = JSON.stringify(jobData(b, current));
  const updated = new Date().toISOString();
  if (!current) {
    const external = string(b.externalId, "external ID") || null;
    const [row] = await q(
      "INSERT INTO jobs VALUES ($1,$2,$3,$4,1,$5) RETURNING *",
      [randomUUID(), source, external, data, updated],
    );
    return json(job(row), 201);
  }
  if (b.version !== undefined && b.version !== current.version)
    fail(409, "This row changed. Refresh and retry.");
  const [row] = await q(
    "UPDATE jobs SET data=$1, updated=$2, version=version+1 WHERE id=$3 AND version=$4 RETURNING *",
    [data, updated, current.id, current.version],
  );
  if (!row) fail(409, "This row changed. Refresh and retry.");
  return json(job(row));
}
async function handle(req, path) {
  const method = req.method,
    [route, id, sub, external] = path;
  if (method !== "GET" && !req.headers.has("authorization")) {
    const origin = req.headers.get("origin");
    const expected = process.env.APP_ORIGIN;
    if (
      !origin ||
      (expected
        ? origin !== expected
        : new URL(origin).host !== req.headers.get("host"))
    )
      fail(403, "Use the configured website origin.");
  }
  const q = await database();
  if (route === "health" && path.length === 1 && method === "GET") {
    await q("SELECT 1");
    return json({ ok: true });
  }
  if (route === "login" && path.length === 1 && method === "POST") {
    const b = await body(req),
      name = string(b.username, "username", 100, true);
    if (typeof b.password !== "string" || b.password.length > 1024)
      fail(400, "Invalid password.");
    loginThrottle(name);
    const [u] = await q("SELECT * FROM users WHERE username=$1", [name]);
    const valid = await passwordMatches(
      b.password,
      u?.password || "00000000000000000000000000000000." + "00".repeat(64),
    );
    if (!u || !valid) fail(401, "Incorrect username or password.");
    attempts.delete(name);
    const token = secret();
    await q("DELETE FROM sessions WHERE expires<=$1", [Date.now()]);
    await q("INSERT INTO sessions VALUES ($1,$2,$3)", [
      digest(token),
      name,
      Date.now() + 43200000,
    ]);
    return json({ username: name, role: u.role }, 200, {
      "Set-Cookie": cookie(req, token, 43200),
    });
  }
  const a = await actor(q, req);
  if (
    path.length === 3 &&
    ["sources", "jobs"].includes(route) &&
    sub === "icon"
  ) {
    const isSource = route === "sources";
    const table = isSource ? "source_icons" : "job_icons";
    if (method === "GET") {
      const [icon] = await q("SELECT data FROM " + table + " WHERE id=$1", [
        id,
      ]);
      if (!icon) fail(404, "Icon not found.");
      return new Response(Buffer.from(icon.data, "base64"), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (isSource) {
      await hasSource(q, id);
      canWrite(a, id);
    } else {
      const [j] = await q("SELECT source FROM jobs WHERE id=$1", [id]);
      if (!j) fail(404, "Schedule not found.");
      canWrite(a, j.source);
    }
    if (method === "DELETE") {
      await q("DELETE FROM " + table + " WHERE id=$1", [id]);
      return json({ icon: "" });
    }
    if (method === "PUT") {
      const b = await body(req);
      let icon;
      try {
        icon = await normalizeIcon(b.image);
      } catch {
        fail(400, "Use a resized PNG, JPEG, or WebP image.");
      }
      await q(
        "INSERT INTO " +
          table +
          " (id,data,revision) VALUES ($1,$2,$3) ON CONFLICT(id) DO UPDATE SET data=excluded.data,revision=excluded.revision",
        [id, icon.data, icon.revision],
      );
      return json({ icon: icon.revision });
    }
    fail(405, "Unsupported method.");
  }
  if (
    route === "sources" &&
    sub === "sync" &&
    (path.length === 3 || path.length === 4)
  ) {
    return json(
      await airflowSync({
        q,
        a,
        id,
        action: external,
        method,
        read: () => body(req),
        fail,
      }),
    );
  }
  if (path.length === 1) {
    if (route === "me" && method === "GET") return json(a);
    if (route === "logout" && method === "POST") {
      if (cookieToken(req))
        await q("DELETE FROM sessions WHERE digest=$1", [
          digest(cookieToken(req)),
        ]);
      return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "", 0) });
    }
    if (route === "sources" && method === "GET")
      return json(
        await q(
          "SELECT s.*, i.revision AS icon, f.minutes AS sync_minutes, f.seen AS sync_seen, f.queued AS sync_queued, f.expires AS sync_expires, f.success AS sync_success, f.result AS sync_result FROM sources s LEFT JOIN source_icons i ON i.id=s.id LEFT JOIN airflow_sync f ON s.id=f.source ORDER BY s.name",
        ),
      );
    if (route === "sources" && method === "POST") {
      admin(a);
      const b = await body(req);
      const [row] = await q(
        "INSERT INTO sources VALUES ($1,$2,$3,$4) RETURNING *",
        [
          randomUUID(),
          string(b.name, "name", 100, true),
          string(b.kind, "tool", 100, true),
          string(b.machine, "machine"),
        ],
      );
      return json(row, 201);
    }
    if (route === "jobs" && method === "POST")
      return saveJob(q, a, await body(req));
    if (["jobs", "duplicates"].includes(route) && method === "GET") {
      const rows = (
        await q(
          "SELECT j.*, i.revision AS icon FROM jobs j LEFT JOIN job_icons i ON i.id=j.id ORDER BY j.updated DESC,j.id",
        )
      ).map(job);
      return json(route === "duplicates" ? candidates(rows) : rows);
    }
    if (route === "keys") {
      admin(a);
      if (method === "GET")
        return json(
          await q("SELECT id,label,source,scope FROM tokens ORDER BY label"),
        );
      if (method === "POST") {
        const b = await body(req),
          scope = b.scope ?? "own",
          token = "rs_" + secret();
        if (!Object.hasOwn(permissions, scope))
          fail(400, "Unknown permission.");
        await hasSource(q, string(b.source, "source", 100, true));
        const [row] = await q(
          "INSERT INTO tokens VALUES ($1,$2,$3,$4,$5) RETURNING id,label,source,scope",
          [
            randomUUID(),
            digest(token),
            b.source,
            scope,
            string(b.label, "key label", 100, true),
          ],
        );
        return json({ ...row, token }, 201);
      }
    }
    if (route === "viewers") {
      admin(a);
      if (method === "GET")
        return json(
          await q(
            "SELECT username FROM users WHERE role='viewer' ORDER BY username",
          ),
        );
      if (method === "POST") {
        const b = await body(req),
          name = string(b.username, "username", 100, true);
        if (
          typeof b.password !== "string" ||
          b.password.length < 12 ||
          b.password.length > 1024
        )
          fail(400, "Use a password between 12 and 1024 characters.");
        await q("INSERT INTO users VALUES ($1,'viewer',$2)", [
          name,
          await passwordHash(b.password),
        ]);
        return json({ username: name }, 201);
      }
    }
  }
  if (
    path.length === 2 &&
    method === "DELETE" &&
    ["keys", "viewers"].includes(route)
  ) {
    admin(a);
    const removed =
      route === "keys"
        ? await q("DELETE FROM tokens WHERE id=$1 RETURNING id", [id])
        : await q(
            "DELETE FROM users WHERE username=$1 AND role='viewer' RETURNING username",
            [id],
          );
    if (!removed.length) fail(404, "Entry not found.");
    return json({ ok: true });
  }
  if (
    path.length === 4 &&
    route === "sources" &&
    sub === "jobs" &&
    method === "PUT"
  ) {
    canWrite(a, id);
    const b = await body(req);
    const [row] = await q(
      "SELECT * FROM jobs WHERE source=$1 AND external_id=$2",
      [id, external],
    );
    return saveJob(
      q,
      a,
      { ...b, source: id, externalId: external },
      row && job(row),
    );
  }
  if (path.length === 2 && route === "jobs") {
    const [row] = await q(
      "SELECT j.*, i.revision AS icon FROM jobs j LEFT JOIN job_icons i ON i.id=j.id WHERE j.id=$1",
      [id],
    );
    if (!row) fail(404, "Schedule not found.");
    if (method === "GET") return json(job(row));
    canWrite(a, row.source);
    if (method === "PATCH") return saveJob(q, a, await body(req), job(row));
    if (method === "DELETE") {
      await q("DELETE FROM jobs WHERE id=$1", [id]);
      return json({ ok: true });
    }
  }
  fail(404, "Endpoint not found.");
}
export async function api(req, ctx) {
  try {
    return await handle(req, (await ctx.params).path);
  } catch (e) {
    if (e instanceof Failure) return json({ error: e.message }, e.status);
    if (
      e.code === "23505" ||
      (e.code === "ERR_SQLITE_ERROR" && e.message.includes("UNIQUE constraint"))
    )
      return json(
        {
          error:
            "An entry with this identifier already exists. Refresh and retry.",
        },
        409,
      );
    console.error("Request failed:", e.code || e.name);
    return json(
      { error: "Registry unavailable. Check the server configuration." },
      503,
    );
  }
}

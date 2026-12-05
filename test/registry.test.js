import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { api } from "../lib/api.js";

test("registering and reviewing scheduled work across permission levels", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rocket-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Opt into an isolated, disposable PostgreSQL database explicitly.
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "";
  process.env.SQLITE_PATH = join(dir, "test.sqlite");
  process.env.ADMIN_USERNAME = "test-admin";
  process.env.ADMIN_PASSWORD = randomUUID();
  process.env.APP_ORIGIN = "http://localhost:3000";
  const base = process.env.APP_ORIGIN;
  async function call(method, path, data, auth = {}, status = 200) {
    const headers = {
      origin: base,
      host: "localhost:3000",
      "content-type": "application/json",
      ...auth,
    };
    const req = new Request(base + "/api/v1/" + path, {
      method,
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const res = await api(req, {
      params: Promise.resolve({
        path: path.split("/").map(decodeURIComponent),
      }),
    });
    const body = await res.json();
    assert.equal(
      res.status,
      status,
      method + " " + path + " " + (body.error || ""),
    );
    return { body, cookie: res.headers.get("set-cookie")?.split(";")[0] };
  }
  await call("GET", "jobs", undefined, {}, 401);
  const { cookie } = await call("POST", "login", {
    username: "test-admin",
    password: process.env.ADMIN_PASSWORD,
  });
  const admin = { cookie };
  await call(
    "POST",
    "sources",
    { name: "bad", kind: "Cron" },
    { cookie, origin: "https://other.invalid" },
    403,
  );
  const source = async (name, kind) =>
    (await call("POST", "sources", { name, kind }, admin, 201)).body.id;
  const a = await source("Analytics", "Airflow"),
    b = await source("Nightly cron", "Cron");
  async function key(source, scope) {
    const r = (
      await call("POST", "keys", { source, scope, label: scope }, admin, 201)
    ).body;
    return { auth: { authorization: "Bearer " + r.token }, id: r.id };
  }
  const own = await key(a, "own"),
    read = await key(b, "read"),
    global = await key(b, "all");
  const sync = "sources/" + a + "/sync";
  await call("POST", sync, undefined, admin);
  await call("PATCH", sync, { minutes: 0 }, admin);
  await call("POST", sync + "/claim", undefined, read.auth, 403);
  await call("POST", sync + "/claim", undefined, global.auth, 403);
  await call("POST", "sources/" + b + "/sync/claim", undefined, own.auth, 403);
  const lease = (await call("POST", sync + "/claim", undefined, own.auth)).body
    .lease;
  assert.ok(lease);
  assert.equal(
    (await call("POST", sync + "/claim", undefined, own.auth)).body.lease,
    null,
  );
  await call(
    "POST",
    sync + "/finish",
    { lease: "stale", ok: true, count: 1, changes: 0 },
    own.auth,
    409,
  );
  await call(
    "POST",
    sync + "/finish",
    { lease, ok: true, count: 1, changes: 0 },
    own.auth,
  );
  assert.equal(
    (await call("POST", sync + "/claim", undefined, own.auth)).body.lease,
    null,
  );
  const synced = (await call("GET", "sources", undefined, admin)).body.find(
    (s) => s.id === a,
  );
  assert.ok(Number(synced.sync_success) > 0);
  assert.equal(synced.sync_minutes, 0);
  const input = {
    title: "Warehouse snapshot",
    cadence: "@daily",
    timezone: "UTC",
    responsibility: "Back up warehouse orders",
    status: "Active",
  };
  const endpoint = "sources/" + a + "/jobs/warehouse";
  const first = (await call("PUT", endpoint, input, own.auth, 201)).body;
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a39sAAAAASUVORK5CYII=";
  const sourceIcon = "sources/" + a + "/icon",
    jobIcon = "jobs/" + first.id + "/icon";
  await call("PUT", sourceIcon, { image: "invalid" }, own.auth, 400);
  await call("PUT", sourceIcon, { image: png }, read.auth, 403);
  // A generated fixture avoids depending on a particular PNG encoder.
  const { default: sharp } = await import("sharp");
  const image = (
    await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#448877" },
    })
      .png()
      .toBuffer()
  ).toString("base64");
  await call("PUT", sourceIcon, { image }, own.auth);
  await call("PUT", jobIcon, { image }, own.auth);
  assert.ok(
    (await call("GET", "jobs/" + first.id, undefined, read.auth)).body.icon,
  );
  const file = await api(
    new Request(base + "/api/v1/" + jobIcon, { headers: read.auth }),
    { params: Promise.resolve({ path: jobIcon.split("/") }) },
  );
  assert.equal(file.headers.get("content-type"), "image/png");
  assert.equal(
    (await sharp(Buffer.from(await file.arrayBuffer())).metadata()).width,
    96,
  );
  await call("DELETE", jobIcon, undefined, own.auth);
  assert.equal(
    (await call("GET", "jobs/" + first.id, undefined, admin)).body.icon,
    "",
  );
  assert.ok(
    (await call("GET", "sources", undefined, admin)).body.find(
      (s) => s.id === a,
    ).icon,
  );
  const modified = (
    await call("PUT", endpoint, { proof: "Snapshot verified" }, own.auth)
  ).body;
  assert.equal(first.id, modified.id);
  assert.equal(modified.title, input.title);
  await call(
    "PATCH",
    "jobs/" + first.id,
    { version: 1, status: "Done" },
    own.auth,
    409,
  );
  const other = (
    await call(
      "POST",
      "jobs",
      { ...input, source: b, cadence: "0 0 * * *", externalId: "warehouse" },
      global.auth,
      201,
    )
  ).body;
  await call(
    "POST",
    "jobs",
    {
      title: "Rotate log files",
      source: b,
      cadence: "0 0 * * *",
      timezone: "UTC",
    },
    admin,
    201,
  );
  const pairs = (await call("GET", "duplicates", undefined, read.auth)).body;
  assert.equal(pairs.length, 1);
  assert.ok(pairs[0].reasons.includes("Same cron and time zone"));
  await call("POST", "jobs", { title: "Foreign", source: b }, own.auth, 403);
  await call("PATCH", "jobs/" + other.id, { status: "Done" }, own.auth, 403);
  await call("DELETE", "jobs/" + other.id, undefined, own.auth, 403);
  await call("PUT", endpoint, input, read.auth, 403);
  await call("DELETE", "jobs/" + first.id, undefined, read.auth, 403);
  await call(
    "POST",
    "keys",
    { source: a, scope: "all", label: "no" },
    own.auth,
    403,
  );
  await call("PATCH", "jobs/" + first.id, { source: b }, global.auth, 400);
  await call(
    "PATCH",
    "jobs/" + first.id,
    { link: "javascript:void(0)" },
    own.auth,
    400,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        "jobs/" + first.id,
        { link: "cursor://workspace/job" },
        own.auth,
      )
    ).body.localOnly,
    true,
  );
  await call("PATCH", "jobs/" + first.id, { status: "Done" }, global.auth);
  assert.deepEqual(
    (await call("GET", "duplicates", undefined, read.auth)).body,
    [],
  );
  const viewer = { username: "auditor", password: randomUUID() };
  await call("POST", "viewers", viewer, admin, 201);
  const v = { cookie: (await call("POST", "login", viewer)).cookie };
  assert.equal((await call("GET", "jobs", undefined, v)).body.length, 3);
  await call("DELETE", "jobs/" + first.id, undefined, v, 403);
  await call("GET", "keys", undefined, v, 403);
  await call("DELETE", "viewers/auditor", undefined, admin);
  await call("GET", "jobs", undefined, v, 401);
  await call("DELETE", "keys/" + read.id, undefined, admin);
  await call("GET", "jobs", undefined, read.auth, 401);
  await call("DELETE", "jobs/" + first.id, undefined, own.auth);
});

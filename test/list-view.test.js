import assert from "node:assert/strict";
import test from "node:test";
import { filterRows, listHref, paginate, readList } from "../lib/list-view.js";

test("filtered links round-trip and access links respect the user's role", () => {
  const values = { q: "Cron + Airflow & Co", size: "25", page: "2" };
  const url = new URL(listHref("Access", values), "https://registry.example");
  assert.deepEqual(readList(url, true), { view: "Access", values });
  assert.deepEqual(readList(url, false), { view: "Schedules", values: {} });
  assert.equal(listHref("Sources", { size: 10, page: 1 }), "/sources");
});

test("pagination clamps stale and invalid page numbers", () => {
  const rows = Array.from({ length: 27 }, (_, i) => i);
  const last = paginate(rows, { page: "9", size: "25" });
  assert.deepEqual(last.items, [25, 26]);
  assert.equal(last.page, 2);
  assert.equal(last.total, 27);
  assert.equal(paginate(rows, { page: "-1", size: "0" }).size, 10);
  assert.equal(paginate(rows, { page: "2.5" }).page, 1);
  assert.deepEqual(paginate([], { page: 2 }).items, []);
});

test("duplicate search and source filters consider both schedules", () => {
  const jobs = new Map([
    ["j1", { title: "Nightly backup", source: "s1" }],
    ["j2", { title: "Copy reports", source: "s2" }],
  ]);
  const sources = new Map([["s2", { name: "Warehouse", kind: "Cron" }]]);
  const pair = { left: "j1", right: "j2", reasons: ["Similar responsibility"] };
  const filter = (values) =>
    filterRows("Duplicate review", values, { duplicates: [pair] }, sources, jobs);
  assert.deepEqual(filter({ source: "s1", q: "warehouse" }), [pair]);
  assert.deepEqual(filter({ source: "s2", reason: pair.reasons[0] }), [pair]);
  assert.deepEqual(filter({ source: "s3" }), []);
});

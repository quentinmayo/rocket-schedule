import { permissions } from "./model.js";

export const tabPaths = {
  Schedules: "/schedules",
  Sources: "/sources",
  "Duplicate review": "/duplicates",
  Access: "/access",
};

export const pageSizes = [10, 25, 50];

export function listHref(view, values = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (
      value &&
      !(key === "page" && Number(value) === 1) &&
      !(key === "size" && Number(value) === pageSizes[0])
    ) {
      params.set(key, String(value));
    }
  }
  const search = params.toString();
  return tabPaths[view] + (search ? "?" + search : "");
}

export function readList(url, admin) {
  const view =
    Object.keys(tabPaths).find((key) => tabPaths[key] === url.pathname) ||
    "Schedules";
  if (view === "Access" && !admin) return { view: "Schedules", values: {} };
  const values = Object.fromEntries(url.searchParams);
  return { view, values };
}

export function paginate(rows, values) {
  const size = pageSizes.includes(Number(values.size))
    ? Number(values.size)
    : pageSizes[0];
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const requested = Number(values.page);
  const page = Number.isSafeInteger(requested)
    ? Math.min(pages, Math.max(1, requested))
    : 1;
  const offset = (page - 1) * size;
  return {
    items: rows.slice(offset, offset + size),
    total: rows.length,
    offset,
    page,
    pages,
    size,
  };
}

export function filterRows(view, values, data, bySource, byJob) {
  const query = (values.q || "").trim().toLowerCase();
  const matches = (...fields) => fields.join(" ").toLowerCase().includes(query);
  const accepts = (key, value) => !values[key] || values[key] === value;
  function jobText(job) {
    const source = bySource.get(job.source);
    return [
      job.title,
      job.externalId,
      job.responsibility,
      job.cadence,
      job.status,
      source?.name,
      source?.kind,
    ];
  }

  if (view === "Sources") {
    return data.sources.filter(
      (s) => accepts("kind", s.kind) && matches(s.name, s.kind, s.machine),
    );
  }
  if (view === "Duplicate review") {
    return data.duplicates.filter((pair) => {
      const jobs = [byJob.get(pair.left), byJob.get(pair.right)].filter(
        Boolean,
      );
      return (
        (!values.reason || pair.reasons.includes(values.reason)) &&
        jobs.some((j) => accepts("source", j.source)) &&
        matches(...pair.reasons, ...jobs.flatMap(jobText))
      );
    });
  }
  if (view === "Access") {
    const entries = [
      ...data.keys.map((k) => ({
        type: "key",
        label: k.label,
        source: k.source,
        scope: k.scope,
        path: "keys/" + k.id,
      })),
      ...data.viewers.map((v) => ({
        type: "viewer",
        label: v.username,
        path: "viewers/" + encodeURIComponent(v.username),
      })),
    ];
    return entries
      .filter(
        (e) =>
          accepts("type", e.type) &&
          accepts("source", e.source) &&
          matches(
            e.label,
            bySource.get(e.source)?.name,
            e.type === "key" ? permissions[e.scope] : "Read-only viewer",
          ),
      )
      .sort(
        (a, b) =>
          a.label.localeCompare(b.label) || a.path.localeCompare(b.path),
      );
  }
  const jobs = data.jobs.filter(
    (j) =>
      accepts("source", j.source) &&
      accepts("status", j.status) &&
      matches(...jobText(j)),
  );
  if (values.sort === "next")
    jobs.sort(
      (a, b) =>
        (a.nextRun || "z").localeCompare(b.nextRun || "z") ||
        a.id.localeCompare(b.id),
    );
  return jobs;
}

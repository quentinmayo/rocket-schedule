export const fields = [
  [
    "responsibility",
    "Responsibility",
    "What work happens and what outcome is expected?",
  ],
  [
    "operations",
    "Operations and scope",
    "What can run independently and what needs approval?",
  ],
  [
    "cadence",
    "Cadence and triggers",
    "When does it run? Include its cron expression or event.",
  ],
  ["keyResult", "Key result", "How do you know the work succeeded?"],
  ["engagement", "Engagement", "Who should hear about results, and where?"],
  ["term", "Term", "When should the work stop or come up for review?"],
  [
    "proof",
    "Status and execution",
    "Record the last result or a reference to execution evidence.",
  ],
];
export const statuses = ["Proposed", "Active", "Blocked", "Paused", "Done"];
export const types = [
  "Airflow",
  "Cron",
  "Windows Task Scheduler",
  "macOS launchd",
  "Dot",
  "Grap bot",
  "Cursor",
  "Custom",
];
export const permissions = {
  read: "Read all schedules",
  own: "Write own schedules",
  all: "Write all schedules",
};
const aliases = {
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
};
function normalize(s) {
  return (s || "").toLowerCase().trim().replace(/\s+/g, " ");
}
function words(s) {
  return new Set(
    normalize(s)
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter(
        (w) =>
          w.length > 2 &&
          !["the", "and", "for", "with", "every", "run"].includes(w),
      ),
  );
}
function similar(a, b) {
  const intersection = [...a].filter((w) => b.has(w)).length;
  return intersection >= 2 && intersection / new Set([...a, ...b]).size >= 0.65;
}
export function candidates(rows) {
  const jobs = rows
    .filter((j) => j.status !== "Done")
    .map((j) => {
      const cadence = normalize(j.cadence);
      const cron =
        aliases[cadence] ||
        (/^[\d*,/\-]+(?: [\d*,/\-]+){4}$/.test(cadence) ? cadence : "");
      return {
        j,
        title: normalize(j.title),
        words: words(j.responsibility || j.title),
        cron,
      };
    });
  const pairs = [];
  for (let i = 0; i < jobs.length; i++)
    for (let k = i + 1; k < jobs.length; k++) {
      const a = jobs[i],
        b = jobs[k],
        reasons = [];
      if (a.j.externalId && a.j.externalId === b.j.externalId)
        reasons.push("Same external job ID");
      if (a.title === b.title) reasons.push("Same task name");
      if (similar(a.words, b.words)) reasons.push("Similar responsibility");
      if (!reasons.length) continue;
      if (
        a.cron &&
        a.cron === b.cron &&
        a.j.timezone &&
        a.j.timezone === b.j.timezone
      )
        reasons.push("Same cron and time zone");
      pairs.push({ left: a.j.id, right: b.j.id, reasons });
    }
  return pairs;
}

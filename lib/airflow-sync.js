import { randomUUID } from "node:crypto";

// The connector claims work over an outbound connection. The database lease also
// lets another worker resume after a scheduler restart or interrupted inventory.
export async function airflowSync({ q, a, id, action, method, read, fail }) {
  const worker = action === "claim" || action === "finish";
  if (
    worker
      ? a.role !== "key" || a.source !== id || a.scope !== "own"
      : a.role !== "admin"
  )
    fail(403, "This credential cannot manage this sync.");
  const [source] = await q("SELECT kind FROM sources WHERE id=$1", [id]);
  if (source?.kind !== "Airflow") fail(404, "Airflow source not found.");
  await q(
    "INSERT INTO airflow_sync(source) VALUES ($1) ON CONFLICT(source) DO NOTHING",
    [id],
  );
  const now = Date.now();
  if (!action && method === "POST") {
    await q("UPDATE airflow_sync SET queued=1 WHERE source=$1", [id]);
    return { queued: true };
  }
  if (!action && method === "PATCH") {
    const { minutes } = await read();
    if (![0, 5, 15, 30, 60].includes(minutes))
      fail(400, "Select a supported sync interval.");
    await q("UPDATE airflow_sync SET minutes=$1,next_poll=$2 WHERE source=$3", [
      minutes,
      now + minutes * 60000,
      id,
    ]);
    return { minutes };
  }
  if (action === "claim" && method === "POST") {
    await q("UPDATE airflow_sync SET seen=$1 WHERE source=$2", [now, id]);
    const lease = randomUUID();
    const [row] = await q(
      "UPDATE airflow_sync SET lease=$1, expires=$2, queued=0 WHERE source=$3 AND expires<=$4 AND (queued=1 OR (lease<>'') OR (minutes>0 AND next_poll<=$4)) RETURNING source",
      [lease, now + 10 * 60000, id, now],
    );
    return { lease: row ? lease : null };
  }
  if (action === "finish" && method === "POST") {
    const { lease, ok, count, changes } = await read();
    if (
      typeof lease !== "string" ||
      !lease ||
      typeof ok !== "boolean" ||
      (ok && ![count, changes].every((n) => Number.isSafeInteger(n) && n >= 0))
    )
      fail(400, "Invalid sync result.");
    const result = ok
      ? count + " DAGs checked · " + changes + " rows updated"
      : "Sync failed. See the connector task log in Airflow.";
    const [row] = await q(
      "UPDATE airflow_sync SET lease='',expires=0,success=CASE WHEN $1=1 THEN $2 ELSE success END, next_poll=CAST($2 AS BIGINT)+minutes*60000, result=$3 WHERE source=$4 AND lease=$5 AND expires>$2 RETURNING source",
      [ok ? 1 : 0, now, result, id, lease],
    );
    if (!row) fail(409, "This sync lease has expired.");
    return { ok };
  }
  fail(404, "Unknown sync action.");
}

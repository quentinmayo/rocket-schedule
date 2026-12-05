import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes, scrypt as derive, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
const scrypt = promisify(derive);
export async function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + (await scrypt(password, salt, 64)).toString("hex");
}
export async function passwordMatches(password, hash) {
  const [salt, expected] = hash.split(".");
  return timingSafeEqual(
    await scrypt(password, salt, 64),
    Buffer.from(expected, "hex"),
  );
}
async function connect() {
  let query;
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 8,
    });
    query = async (sql, params = []) => (await pool.query(sql, params)).rows;
  } else {
    const path = process.env.SQLITE_PATH || "./data/schedules.sqlite";
    mkdirSync(dirname(path), { recursive: true });
    const sqlite = new DatabaseSync(path);
    sqlite.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000",
    );
    query = async (sql, params = []) => {
      const values = [];
      const stmt = sqlite.prepare(
        sql.replace(/\$(\d+)/g, (_, n) => {
          values.push(params[Number(n) - 1]);
          return "?";
        }),
      );
      return stmt.all(...values);
    };
  }
  for (const sql of [
    "CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, role TEXT NOT NULL, password TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE, expires BIGINT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, machine TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, source TEXT NOT NULL REFERENCES sources(id), scope TEXT NOT NULL, label TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS airflow_sync (source TEXT PRIMARY KEY REFERENCES sources(id), minutes INTEGER NOT NULL DEFAULT 15, queued INTEGER NOT NULL DEFAULT 0, seen BIGINT NOT NULL DEFAULT 0, lease TEXT NOT NULL DEFAULT '', expires BIGINT NOT NULL DEFAULT 0, next_poll BIGINT NOT NULL DEFAULT 0, success BIGINT NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '')",
    "CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, source TEXT NOT NULL REFERENCES sources(id), external_id TEXT, data TEXT NOT NULL, version INTEGER NOT NULL, updated TEXT NOT NULL, UNIQUE(source,external_id))",
    "CREATE TABLE IF NOT EXISTS source_icons (id TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE, data TEXT NOT NULL, revision TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS job_icons (id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, data TEXT NOT NULL, revision TEXT NOT NULL)",
  ])
    await query(sql);
  if (
    !(await query("SELECT username FROM users WHERE role='admin' LIMIT 1"))
      .length
  ) {
    const name = process.env.ADMIN_USERNAME?.trim(),
      pass = process.env.ADMIN_PASSWORD;
    if (!name || !pass || pass.length < 12)
      throw new Error(
        "Set ADMIN_USERNAME and ADMIN_PASSWORD (12+ characters) to initialize the database.",
      );
    await query(
      "INSERT INTO users VALUES ($1,'admin',$2) ON CONFLICT(username) DO NOTHING",
      [name, await passwordHash(pass)],
    );
  }
  return query;
}
export function database() {
  globalThis.rocketDB ??= connect().catch((error) => {
    delete globalThis.rocketDB;
    throw error;
  });
  return globalThis.rocketDB;
}

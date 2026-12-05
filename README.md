# Rocket Schedule

Rocket Schedule is an open-source registry for scheduled work. See the Airflow DAG that refreshes a report, the Windows task that delivers it, and the agent that checks it in one dashboard. Each row records the originating tool, what the task should accomplish, its cadence, and the latest execution evidence.

Your existing schedulers continue to execute the work. A human, a script, or an agent reports changes to the registry. The dashboard refreshes every 30 seconds and supports search, source and status filters, and sorting by the next run reported by each source.

## Run locally with Docker

Requires Docker with Compose.

1. Clone the repository and open its directory.
2. Copy the example settings. Set a unique administrator password of at least 12 characters in the local `.env` file. Set `ADMIN_USERNAME` to your preferred login.
3. Build and start the application.

```sh
git clone https://github.com/quentinmayo/rocket-schedule.git
cd rocket-schedule
cp .env.example .env
chmod 600 .env
# Edit .env before starting.
docker compose up -d --build
```

Open [the local workspace](http://localhost:3147). The default port binds to loopback. SQLite stores schedules, account hashes, sessions, and key digests in the named `schedules` volume. Use `docker compose down` to stop while retaining the database. Adding `-v` deletes that volume.

## Register your first schedule

1. Sign in and select **Add source**. Give the instance a recognizable name such as “Warehouse Airflow” or “Build Mac mini”. Choose a tool and optionally record its computer or environment. Different instances of the same tool can have different keys.
2. Choose **Finish without a key** for manual entry, or issue a key. The wizard displays its secret once and supplies instructions you can copy to an agent. Store the key in the source's secret manager.
3. Select **Add schedule**, or use the API below. Enter one row per upstream job. Include its external identifier so that a repeated sync can find the same row.
4. Open the row to see its ROCKETS fields, origin link, and evidence. Device-specific links carry a source-computer label. An update or removal prompt identifies the exact upstream job and registry row. For removal, confirm the upstream change before deleting the row.

| Field                    | What to record                                            |
| ------------------------ | --------------------------------------------------------- |
| **R**esponsibility       | The work and intended outcome                             |
| **O**perations and scope | Allowed actions and approval boundaries                   |
| **C**adence and triggers | A cron expression, event, or human-readable schedule      |
| **K**ey result           | What success looks like and how to verify it              |
| **E**ngagement           | Who hears about results and when                          |
| **T**erm                 | A stopping condition or review date                       |
| **S**tatus and execution | Proposed, Active, Blocked, Paused, or Done, plus evidence |

The framework was inspired by Riley Brown's [walkthrough of ChatGPT Dots](https://www.youtube.com/watch?v=djB-2L5STiA&t=357s).

## Custom icons and import helpers

In **Sources**, select **Add icon** to upload a PNG, JPEG, or WebP for a group. Each schedule inherits its source icon. Open a schedule and select **Add icon** for a task-specific override. Removing that override restores the source icon. Images are stored in the registry database and served to signed-in readers.

The [helpers folder](helpers/README.md) includes a Grok Bot routine and avatar exporter for macOS, a Codex automation exporter, and a previewable importer. Export a snapshot, review its source and job counts, and apply it to your private workspace.

## Access and duplicate review

The administrator can manage schedules, sources, viewers and API keys. **Access → Add viewer** creates a username/password account that can browse all schedules and possible duplicates. Revoking the viewer invalidates their sessions. API keys have one of three permissions.

| Permission                    | Read                                       | Create, update, delete           |
| ----------------------------- | ------------------------------------------ | -------------------------------- |
| Read all schedules            | All sources, jobs and duplicate candidates | None                             |
| Write own schedules (default) | All sources, jobs and duplicate candidates | Rows owned by the issuing source |
| Write all schedules           | All sources, jobs and duplicate candidates | Rows across the workspace        |

Only an administrator session can issue or revoke keys. Keys have 256 bits of random secret material and are stored as SHA-256 digests. Passwords use salted scrypt hashes. Browser sessions use expiring HTTP-only cookies, with the Secure flag when `APP_ORIGIN` uses HTTPS. All accounts and keys share read access to job metadata, so put references to secrets in rows and keep the secrets in a dedicated store.

**Duplicate review** compares unfinished rows for identical external IDs, matching normalized titles, and overlap in responsibility words. Each candidate shows both rows, their sources, and its match reasons. Matching numeric five-field cron text or a common alias such as `@daily` adds evidence when the time zones agree. A common firing time by itself produces no match. Review the underlying jobs before deciding whether to consolidate them. Candidates are advisory and never trigger changes.

## Report from an integration

Set `ROCKET_URL` to the site origin, `SOURCE_ID` to the ID in the wizard's instructions, and `ROCKET_SCHEDULE_KEY` to the integration's secret. An external ID is unique within its source. URL-encode identifiers, especially Windows task paths. Repeat this request with the same source and external ID to update the existing row. A newly created row requires a title. Omitted fields on an existing row retain their previous values.

```sh
curl --fail-with-body -X PUT \
  "$ROCKET_URL/api/v1/sources/$SOURCE_ID/jobs/warehouse_snapshot" \
  -H "Authorization: Bearer $ROCKET_SCHEDULE_KEY" \
  -H "Content-Type: application/json" \
  --data '{"title":"Archive warehouse orders","responsibility":"Snapshot the orders table","cadence":"0 2 * * *","timezone":"America/Chicago","keyResult":"Snapshot row counts match","status":"Active","proof":"Latest snapshot verified"}'
```

For **Airflow**, use the DAG ID as the external ID, record its timetable and time zone, link to the DAG view, and report proof from a completion callback. For **Linux cron** and **macOS launchd**, use a stable job name or launchd label and send updates from the job wrapper. For **Windows Task Scheduler**, a PowerShell step can report its observed run result.

```powershell
$task = Get-ScheduledTask -TaskPath '\' -TaskName 'Warehouse snapshot'
$info = $task | Get-ScheduledTaskInfo
$id = [Uri]::EscapeDataString($task.TaskPath + $task.TaskName)
$body = @{
  title = $task.TaskName
  status = if ($task.State -eq 'Disabled') { 'Paused' } else { 'Active' }
  proof = "Last result $($info.LastTaskResult) at $($info.LastRunTime.ToString('o'))"
  nextRun = if ($info.NextRunTime -gt (Get-Date)) { $info.NextRunTime.ToUniversalTime().ToString('o') } else { '' }
} | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri "$env:ROCKET_URL/api/v1/sources/$env:SOURCE_ID/jobs/$id" `
  -Headers @{Authorization = "Bearer $env:ROCKET_SCHEDULE_KEY"} -ContentType 'application/json' -Body $body
```

For **Dot, Grap bot, Cursor, or a custom harness**, paste the wizard's setup instructions and make the key available to that integration. A source must be able to reach the private registry. With a desktop-only agent, store its chat or project deep link and enable the source-computer flag.

### Airflow sync

For Airflow **2.10.x**, install the [connector DAG](integrations/airflow/rocket_schedule_sync.py) in the DAG folder shared by your scheduler and workers. It uses the existing Airflow metadata session and an outbound connection to Rocket Schedule.

1. In **Sources**, add or reuse the Airflow source. In **Access**, create a **Write own schedules** key for that source. The connector reads its source ID from the key.
2. In Airflow **Admin → Connections**, add an HTTP connection named `rocket_schedule`. Set **Host** to your complete Rocket Schedule origin, **Password** to the source key, and **Extra** to `{"airflow_url":"https://your-airflow-host"}`. Use the Airflow browser origin in that field. Airflow also supports storing the connection in its secrets backend. [Airflow connection guide](https://airflow.apache.org/docs/apache-airflow/2.10.2/howto/connection.html)
3. Enable the `rocket_schedule_sync` DAG. In **Sources**, choose **Sync now** or change **Check for changes**. The connector checks the queue every minute, including in manual-only mode. Automatic inventory checks default to 15 minutes and run while the dashboard is closed.

The source card shows the connector heartbeat, last successful check, and number of changed rows. Each inventory includes the connector DAG itself. It updates rows by DAG ID, preserves fields the connector does not supply, and records the latest run result. A DAG that disappears from a complete inventory has its existing linked row marked paused. Airflow continues to own its execution. Rotate the connection password when replacing a source key.

### HTTP API

All paths below start at `/api/v1`. Send JSON bodies and an `Authorization: Bearer …` header. The read-only health endpoint is `GET /health`.

| Method | Path                                  | Result                                                    |
| ------ | ------------------------------------- | --------------------------------------------------------- |
| GET    | `/me`                                 | Current identity and permission                           |
| GET    | `/sources`                            | Source IDs, names, types and machines                     |
| GET    | `/jobs`, `/jobs/{id}`                 | Schedule list or one row                                  |
| PUT    | `/sources/{source}/jobs/{externalId}` | Create or update by stable upstream ID                    |
| POST   | `/jobs`                               | Create a row. A source key defaults to its issuing source |
| PATCH  | `/jobs/{id}`                          | Update specified fields                                   |
| DELETE | `/jobs/{id}`                          | Remove the registry entry                                 |
| GET    | `/duplicates`                         | Candidate row ID pairs and reasons                        |

Job fields are `title`, `source`, `externalId`, `responsibility`, `operations`, `cadence`, `keyResult`, `engagement`, `term`, `status`, `proof`, `timezone`, `nextRun`, `link`, and `localOnly`. Use an IANA time zone and an ISO timestamp with a UTC offset or Z for the next run. Reporting sources supply next-run times. Web links support HTTP and HTTPS. Desktop links support codex, cursor, vscode, obsidian and slack schemes. Source ownership and external IDs are fixed after creation.

A successful create returns 201. Reads and updates return 200. Include the last observed integer `version` on updates to detect stale edits. On 409, re-read the row before retrying. A missing or revoked credential returns 401 and insufficient access returns 403.

## Private deployment on Coolify and Tailscale

Create a Coolify application from this public Git repository. Select the **Docker Compose** build pack, branch `main`, and compose file `/compose.yaml`. Set the runtime environment variables from `.env.example`. Leave public domains empty. Set `BIND_IP` to loopback for a host-local proxy or to the server's specific private interface address. Set `HOST_PORT` to an available port and `APP_ORIGIN` to the exact browser origin (scheme, host and optional port, without a trailing slash). Deploy and confirm that `/api/v1/health` returns `{"ok":true}`.

For encrypted tailnet access, run Tailscale on the Docker host, keep `BIND_IP=127.0.0.1`, and configure [Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve) to proxy the local port. Set `APP_ORIGIN` to the resulting HTTPS tailnet origin and restrict access with tailnet grants. This application is intended for an internal network. Keep the service off public proxies, public port forwards, and Tailscale Funnel.

**Storage.** SQLite is the default for a single application replica. Back up the volume with the application stopped, or use SQLite's online backup mechanism. For PostgreSQL, set `DATABASE_URL` to the connection URI for a dedicated database. The app creates its tables on first access. Use PostgreSQL backups for that deployment. Switching backends selects a separate database and requires a separate data migration to retain existing rows.

**Initial credentials.** The first startup creates the admin account from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Later restarts use the stored password hash. Keep the bootstrap credentials in the deployment secret store. The API and dashboard report scheduler state supplied by humans and integrations. Running the registry does not automatically discover or alter an existing scheduler.

## Development and contributions

Use Node.js 24 or later. Copy `.env.example` to `.env.local`, set your bootstrap credentials, and change `APP_ORIGIN` to `http://localhost:3000`. Run `npm ci` and `npm run dev`. Run `npm test` for the SQLite integration checks and `npm run build` for a production build. To exercise PostgreSQL, point `TEST_DATABASE_URL` at a new disposable database before running the tests.

Contributions and feedback are welcome. Open an issue with the scheduler you use, an example of the work you need to track, and the pain point you hit. Reports of missed duplicates and false positives are particularly helpful. Use fictional job names, hostnames, and execution evidence in public issues. Pull requests for integrations, accessibility, and duplicate matching are welcome under the [MIT license](LICENSE).

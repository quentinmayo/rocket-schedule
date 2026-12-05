# Import schedules from other tools

These scripts take a point-in-time inventory. Run an exporter again to pick up changes. Inspect the manifest locally before importing it into a shared registry.

## Grok Bot on macOS

Open Grok Bot and leave the bot sidebar visible. The helper uses Python 3, the Swift compiler from Xcode Command Line Tools, and macOS Accessibility permission for the calling app. Screen Recording permission on macOS 14 or later enables avatar capture.

```sh
python3 helpers/export_grok.py --output /tmp/grok-schedules.json
python3 helpers/import_schedules.py /tmp/grok-schedules.json
python3 helpers/import_schedules.py /tmp/grok-schedules.json --apply --url https://your-registry --username admin
```

The helper matches the local roster's bot IDs and names to the visible Activity panels. It reads routine titles, switch states, and displayed cadences. For each bot with routines it captures the avatar button's image, including the bot's photo or colored shape. Chat messages and prompts are excluded. Keep the bot window open and unobscured by dialogs during capture. The helper can still export schedules when macOS denies avatar capture.

Grok's routine list supplies a display name rather than an addressable routine ID. The exporter derives an external identifier from the bot ID and routine name. Schedule edits keep that identifier. A renamed routine can appear as a new row. Review the old row before removing it. Hidden bots and personal grok.com tasks are outside the desktop roster export.

## Codex on this computer

```sh
python3 helpers/export_codex.py --output /tmp/codex-schedules.json
python3 helpers/import_schedules.py /tmp/codex-schedules.json --apply --url https://your-registry
```

Codex's installed automation definitions and local scheduler database provide the external ID, recurrence, status and dispatch times. A thread link is included when the scheduler records one. Set `TZ` to the scheduler's IANA time zone to label local recurrence rules.

## Other exporters

A manifest is a JSON array. Each source has `name`, `kind`, `machine`, and `jobs`. An optional `icon` contains a base64-encoded raster image (96 pixels recommended, up to 46 KB before encoding). Each job needs a stable `externalId` and `title`. Include any observed API fields such as `cadence`, `timezone`, `status`, or `link`. Omitted job fields retain their current values on update.

Without `--apply` the importer prints counts. Applying requires an administrator login to provision sources. The password is prompted locally, or can be supplied through `ROCKET_PASSWORD` from a secret store. It compares existing rows, updates by source and external ID, and verifies the result. Absent schedules are retained for review. Existing custom source icons are preserved unless you specify `--replace-icons`.

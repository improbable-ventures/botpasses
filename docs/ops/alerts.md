# Alerts

The hosted process writes one JSON object per line to stderr; Fly ships it to `fly logs` and to any configured log drain. Backups run in GitHub Actions. Server and browser errors on botpasses.com open a ticket through the shared error collector, described below. The other log events page nobody until you wire them up.

## Log events worth an alert

| `event` | Meaning | Action |
| --- | --- | --- |
| `kek_raw_fallback` | A plane booted with raw `VAULT_KEK` instead of the KMS-wrapped KEK. The KMS cutover regressed or a secret was unset. | Page. Check `fly secrets list -a <app>` for `VAULT_KEK_WRAPPED`, `VAULT_KMS_KEY_ID`, `AWS_ROLE_ARN`; see [kek-rotation.md](kek-rotation.md). |
| `hosted_boot_failed`, `uncaught_exception`, `unhandled_rejection` | The process exited 1 and Fly is restarting it. The error is sent to the collector first (2.5 s at most). | Page if repeated. |
| `shutdown_forced` | A deploy or restart could not drain within the 25 s deadline plus margin. | Investigate held connections. |
| `sweep_failed` | Hourly expiry sweep threw. Tables grow until it succeeds. | Ticket. |
| `aad_rebind_unreadable` | At boot an item envelope opened under neither the item-bound AAD nor the legacy `orgId` AAD. The row is left in place at `aad_version` 0 and the org cannot inject it. | Ticket. The item needs to be re-entered by its operator; `aad_rebind` carries the counts. |
| `aad_rebind_failed` | The post-listen item AAD rebind threw (for example the pool dropped). The process keeps serving; rows not yet rebound fail closed at inject and the pass resumes on the next boot. | Ticket; restart the Machine once the database is healthy. |
| `kek_previous_loaded` | The process booted with `VAULT_KEK_PREVIOUS` set: a KEK rotation is in progress. | Expected during a rotation; see [kek-rotation.md](kek-rotation.md). Ticket if it persists after the rotation was closed out. |
| `email_backup_used` | Resend refused a sign-in code or couldn't be reached, so it went through Amazon. `reason` is Resend's status or the network error; `delivered` says whether Amazon took it. The first use, then at most one an hour per Machine, is reported as `EmailBackupUsed`, which opens a ticket in production. | Check the Resend account. See [Sign-in codes through Amazon](botpasses-cutover.md#sign-in-codes-through-amazon). |
| `email_backup_failed` | With `BACKUP_SES_FORCE=1`, Amazon didn't take a sign-in code and the person saw "Email delivery failed". `reason` is Amazon's status or the network error. The first failure, then at most one an hour per Machine, is reported as `EmailBackupFailed`, which opens a ticket in production. | Check the Amazon account, or go back to Resend. See [Sign-in codes through Amazon](botpasses-cutover.md#sign-in-codes-through-amazon). |
| `email_backup_config_incomplete` | Only some of the `BACKUP_SES_*` secrets are set, so the backup is off. | Set all three. |
| `sentry_send_failed` | Sentry envelope POST failed or timed out. | Ticket if sustained. |
| `auth_otp_locked`, `auth_totp_locked`, repeated `auth_otp_failed` / `auth_totp_failed` for one `email_hash` | Brute force against an operator account. | Review; rate limits already apply. |
| `collector_send_failed` | A report to the error collector failed. `status` 401 means it doesn't know our `ERRORS_KEY`. | Ticket if sustained. |
| `sentry_dsn_missing` | A plane booted with neither `ERRORS_KEY` nor `SENTRY_DSN`; `captureException` only logs. | Set one of them. Ticket. |
| `request_error_after_headers`, `static_stream_failed` | A handler or a site file stream failed after the status line went out; the response was cut. | Ticket if repeated. `request_error_after_headers` has the `request_id`; `static_stream_failed` doesn't. |
| `schema_bootstrap` | `PostgresStore.migrate()` created the schema from `schema.ts` because `schema_migrations` did not exist. Expected only for dev and test databases. | On a plane this means the release_command did not run: check `fly releases` and `DATABASE_URL_DIRECT`. |

Requests are logged as `event: "request"` with `method`, `path`, `status`, `ms`, `request_id`. A 5xx rate or p95 `ms` alert can be built from these. The same `request_id` (the `Fly-Request-Id` the Fly proxy set, so it matches the Fly log line; a UUID off Fly; an inbound `x-request-id` is client-chosen and never reused) is on the `request_error` line, the `x-request-id` response header, the 500 body, and the Sentry event's `request_id` tag, so one value finds everything about a failed request.

### Finding the cause of a request error

`request_error`, `request_error_after_headers`, `exception`, `ledger_persist_failed`, `client_last_seen_failed`, `static_stream_failed`, `unhandled_rejection` and `uncaught_exception` log the error's type (`error`), `file` and `line`. They leave out its message, because it can quote what a customer sent.

1. If the line has a `request_id`, search the logs for it. The `request` line has the method, path and status. `request_error` and `request_error_after_headers` always have one, and so does the `exception` line logged with a `request_error`. The other five events don't, so look at the `request` lines around the same time.
2. Check out the running release and open `file` at `line`. That is the first line of our code in the stack, or the dependency's line if none of ours is in it.
3. The type narrows it down: `TypeError` is usually our bug, and lowercase `error` with a file in `src/store/` comes from Postgres.
4. If that isn't enough, send the same kind of request to `npm run hosted:dev` with made-up data and debug it there.

`static_stream_failed` has no file or line; its `errno` (such as `ENOENT`) says what went wrong. A failed boot, shutdown, sweep or re-encryption job still logs its message, because no customer request is involved.

### Error collector

`captureException`, the process guards and a failed boot post to `https://errors.infiniteimprobability.com/server` when `ERRORS_KEY` is set. A report holds the error type, file, line, route pattern (`/api/items/:id`), request ID, plane and release. The error's message is left out, because it can quote what someone typed. One production error opens a ticket; staging errors and errors whose message contains `[TEST]` are only logged.

The console, collect, sign-in and marketing pages load `/assets/browser-errors.js` before any other script. It sends the error type, script, line and page name, with no message, query or form text. The script and its `connect-src` entry work only on botpasses.com and staging.botpasses.com, so a self-hosted install sends nothing. `src/hosted/vendor/browser-errors.js` is a copy of the shared script in agent-fleet; to update it, replace the whole file.

`ERRORS_KEY` is a Fly secret on both apps. The collector stores only its SHA-256.

### Fly

Fly has no built-in log alerting. Ship logs to a drain (Grafana Cloud Loki, Datadog, Axiom, Better Stack; `fly logs` shows the same lines) with the `fly-log-shipper` app or the platform's native drain, then create a query alert per row above, for example Loki:

```
count_over_time({app="botpasses-prod"} |= `"event":"kek_raw_fallback"` [5m]) > 0
```

With `SENTRY_DSN` set, Sentry also receives every `captureException` as an envelope with `release=botpasses@<package.json version>` and `environment=<plane>`; turn on Sentry issue alerts for new issues in `production`.

## Backup failure

`backup-prod.yml` fails closed: missing R2 secrets, a failed `pg_dump`, a failed upload, or a `backup-verify` job that cannot download, decrypt and restore the object all fail the run. Failures notify only if someone is listening:

1. GitHub, Settings (personal), Notifications, Actions: enable "Send notifications for failed workflows only" for email and, if used, the mobile app. This covers scheduled runs of the repository owner.
2. For a team channel, add a final step to the `backup-verify` job with `if: failure()` that POSTs to a Slack or PagerDuty webhook stored as an Actions secret.
3. A run that never starts produces no failure. Since 2026-12-04 the owner's `fleet botpasses` check looks for the nightly run every day and notifies the owner when it is missing. The `default-branch` job in `ci.yml` also fails every push to `dev` while the default branch is not `dev` ([default-branch.md](default-branch.md)).

Check the last successful object monthly: `botpasses-<stamp>.dump.enc` in the R2 bucket with a stamp from the previous night.

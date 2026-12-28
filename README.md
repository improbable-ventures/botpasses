# Botpasses

Botpasses keeps API credentials for AI agents. You store a named credential once. When an agent uses it, the key goes to the runtime: the child process env (`vault run`), the hosted connector (`http_request`), or a trusted app calling `POST /runtime/resolve`. No tool returns a stored value, so it never enters the chat.

There is no browser autofill, TOTP, passkeys, or sharing secrets with other people. The tests fail if a canary secret shows up in a mocked agent conversation after store, grant, or use.

Hosted origins: **https://botpasses.com** (prod) and **https://staging.botpasses.com**. MCP collect URLs, CLI login, OAuth resource, and emails use those origins only. Process env names stay `VAULT_*`.

An existing local sqlite tree at `~/.agent-vault` is ignored unless you set `VAULT_HOME` to that path.

## Product intent

An agent asks to use a credential by name or by API host, and you authorize it with a policy: once, for a session, or as a standing approval.

Local CLI (`VAULT_MODE` unset) stays a single-operator sqlite kernel for `vault run`. Hosted (`VAULT_MODE=hosted`) is the multi-user product: first-party operator accounts (email OTP + TOTP), same-origin OAuth, Postgres (Neon on the reference stack; any Postgres 16 for self-host), Fly (one Machine), Cloudflare WAF. Laptop hosted kernel: `npm run hosted:dev` (`VAULT_DEPLOY_PLANE=dev`, sqlite-hosted, loopback).

## v1 local path

1. `vault set NAME`: store encrypted at rest. Output is `NAME ••••last4`.
2. Agent calls MCP `request_grant` for a named secret and named tool.
3. Operator approves with `vault grant` (once or session) or the loopback console.
4. `vault run --with NAME --agent AGENT --tool TOOL -- command` injects the value into the child env.
5. `vault revoke` and `vault audit`: operator only. MCP does not revoke.
6. Listen port is **8788** (not 8787; that port is reserved for Cursor MCP OAuth).

## Hosted path

Operators create an account on this origin (email OTP, then TOTP) and store `secret` or `login` items per vault environment (`staging` | `production`). Model clients (Grok, Claude, ChatGPT, Cursor) use remote MCP: `find_items`, `list_items`, `request_grant`, `list_grants`, `setup`, `http_request`. Ask the agent to set up a provider, or call an API; `find_items` matches an exact `item_name` and/or exact API `host` (for example `api.spotify.com`). If nothing matches, MCP returns a path-only `collect_url` on Botpasses. Sign in there and type the secret. Never paste it into chat. Standing policies skip the inbox. Trusted apps call `POST /runtime/resolve` with an `avt_…` key. Model tokens cannot resolve. Connector `http_request` uses the item's exact `allowed_hosts`, rejects IP literals, DNS-pins to public addresses, and does not follow redirects. Revoke clients, grants, and sessions from the console Access panel.

Connector display name for Claude: **Botpasses** (ASCII). MCP `serverInfo.name` is `botpasses`.

### Vendor connect

Connect a client to `https://botpasses.com/mcp`. There is nothing to install. For a self-hosted plane, use your own origin.

[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=botpasses&config=%7B%22url%22%3A%22https%3A%2F%2Fbotpasses.com%2Fmcp%22%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D)

| Client | How |
| --- | --- |
| Grok Bot | Custom connector URL `https://<origin>/mcp`. Authorize in the browser, or send `Authorization: Bearer avm_…` (issue from the operator console) to skip the card. Grok Bot is a cloud VM; local stdio MCP is not reachable. After it is connected, ask in plain language (get my Spotify profile). Grok should call `http_request` in the same turn. You approve in the inbox if asked. You do not need to name Botpasses tools. |
| Grok Build | `grok mcp add --transport http botpasses https://<origin>/mcp --header "Authorization: Bearer ${BOTPASSES_MODEL_TOKEN}"` |
| Claude | Remote connector named `Botpasses` + OAuth |
| ChatGPT | Remote MCP requires OAuth 2.1 + Dynamic Client Registration on this origin |
| Cursor | Remote MCP URL `https://botpasses.com/mcp`, or the local vault over [stdio](#mcp-stdio) |
| Kiro | Use the Add to Kiro button above, or add `https://botpasses.com/mcp` as a remote server in Kiro's `mcp.json`. Kiro opens the browser to sign in |

The CLI is not on npm; the npm package named `vault` is someone else's. Run ours from a clone of this repo with `npm run vault -- <command>`.

### Hosted MCP stdio

Sign in at `/sign-in`, then open `/console`. Device login is `/device`. Connect MCP to this origin (it is the authorization server):

```bash
export VAULT_PUBLIC_URL=https://staging.botpasses.com
npm run vault -- login
export VAULT_USER_JWT=eyJ...
node bin/vault.js mcp --user-jwt
```

### Grant policies

| Policy | Behavior |
| --- | --- |
| `prompt` | One connector call or resolve, then consumed |
| `session` | Active until TTL (8h) or revoke |
| `item_standing` | Later `request_grant` / `http_request` for that client+item is already active when the call fits the standing scope. Inbox **Always approve for this agent**. Clear anytime. |
| `folder_standing` | Owner only. Requires `confirm_name`. Later requests in that folder/env auto-activate |

Approve via the web inbox, the email sent to every org member (magic link), or the 8-digit code returned by `request_grant`. The MCP tool was named `http.request` before; that name is an alias for one release.

## What this is not

- A LastPass / 1Password / Bitwarden clone. Botpasses is a **grant-vault**: the hosted process decrypts at inject. The vendor can read keys if it has the KMS role and the database. We do not claim otherwise.
- Browser login filling, TOTP, or passkeys as a product
- An MCP/API tool that returns plaintext to the model (`get_secret` does not exist)
- Two Fly Machines in v1 (MCP Streamable HTTP is stateless per request)

## Threat model

Full table: [docs/security/threat-model.md](docs/security/threat-model.md). Decisions: [0006](docs/adr/0006-grant-vault-trust-model.md), [0007](docs/adr/0007-kms-wrapped-kek.md), [0008](docs/adr/0008-security-hardening.md).

| Surface | Sees secret value? |
| --- | --- |
| MCP tools (`find_items`, `list_items` / `list_secrets`, `request_grant`, `list_grants`, `setup`, `http_request`) | **No**. Names, last-4, username, grant status, `collect_url`, redacted origin body |
| Operator console / HTTP JSON (except trusted resolve) | **No** after submit. Name + last-4 |
| CLI `list` / `grant` / `audit` | **No** |
| Audit table | **No**. No secret column |
| Items table | Ciphertext only (AES-256-GCM) |
| `vault run` child env / trusted `/runtime/resolve` / connector origin | **Yes**. That is the inject |
| Hosted Fly process / KMS role (after unwrap) | **Yes** at inject. Required for `http_request`. |
| Botpasses staff without KMS + DB | **No** |
| Neon dump without the platform KEK / KMS | **No** |
| Model context / chat transcript | **Must not.** Tests fail if a canary appears |

## Hard rules

- No MCP/API tool returns secret **values** to the model.
- MCP may list **names**, find by name or host, request a grant, report grant status, call `http_request`. On a miss it returns a Botpasses `collect_url` (no HMAC). The operator types the secret on that origin.
- Revoke is operator-only (`POST /api/grants/:id/revoke` or `vault revoke`).
- Values stay in the vault process until inject.
- Tests prove a mocked conversation cannot contain the stored secret after store, grant, or use.

## Requirements

- Node.js 22.14+ for the local CLI and the laptop hosted kernel (`npm run hosted:dev`, no site build needed). Node.js 22.23.4+ to build the site, run `npm test`, or run the hosted kernel on staging or production (`npm run hosted`), all of which need `site/dist`
- Local: `VAULT_MASTER_KEY`: 32 bytes as **64 hex characters** (preferred) or standard base64
- Hosted: Neon `DATABASE_URL` plus `VAULT_KEK_WRAPPED` (after cutover) or raw `VAULT_KEK` (pre-cutover fallback)

## How to run locally

```bash
npm install
export VAULT_HOME="$PWD/.botpasses"
npm run vault -- init
printf '%s' 'sk_test_example_not_real' | npm run vault -- set STRIPE_KEY
npm run vault -- list
npm run vault -- grant --secret STRIPE_KEY --agent invoicer --tool stripe --once
npm run vault -- run --with STRIPE_KEY --agent invoicer --tool stripe -- \
  node -e 'console.log("injected", Boolean(process.env.STRIPE_KEY), "last4", (process.env.STRIPE_KEY||"").slice(-4))'
npm run vault -- audit
npm run vault -- revoke --secret STRIPE_KEY --agent invoicer --tool stripe
```

Default home when `VAULT_HOME` is unset is `$HOME/.botpasses`.

### Operator console + HTTP + MCP (one process)

```bash
npm run vault -- serve --host 127.0.0.1 --port 8788
```

- Console: `http://127.0.0.1:8788/` (store, approve, revoke, audit).
- JSON: `/api/secrets` (also as `/api/items`), `/api/grants`, `/api/audit`: metadata only.
- MCP JSON-RPC: `POST /mcp`
- `GET /health`: `{ ok, product: "botpasses" }` with **no** key fingerprint

`vault serve` prints two loopback bearers, both HMACs of the master key with different labels. The **operator** bearer is the `Authorization` for `/api/*` and the console (paste it there). The **model** bearer is the `Authorization` for `POST /mcp` and is what `vault mcp --remote` sends. Neither opens the other surface: an MCP client holding the model bearer cannot approve its own grants through `/api`. The server answers only to a loopback `Host`. Each MCP client's `initialize` opens its own session (`Mcp-Session-Id`, echoed on later frames), so several clients on one `vault serve` keep separate agent ids and approvals.

### MCP (stdio)

```json
{
  "mcpServers": {
    "botpasses": {
      "command": "node",
      "args": ["/absolute/path/botpasses/bin/vault.js", "mcp"],
      "env": {
        "VAULT_HOME": "/absolute/path/.botpasses",
        "VAULT_MASTER_KEY": "set-me"
      }
    }
  }
}
```

| Tool (local) | Returns |
| --- | --- |
| `list_items` | names, last-4, hosts, inject mode, username (`list_secrets` accepted as an alias for one release) |
| `find_items` | one item by exact name or API host, or `need_item` |
| `request_grant` | pending grant metadata |
| `list_grants` | grant status for this agent |
| `http_request` | redacted origin response after an active grant for `(item, agent, http_request)`; never the value |

There is no `get_secret` / `read_value` / `revoke_grant` on MCP. Approval and revoke are operator surfaces.

## CLI

| Command | Purpose |
| --- | --- |
| `vault init` | Create `$VAULT_HOME` + SQLite schema; generate key if needed |
| `vault set NAME [--host H]... [--inject MODE] [--username USER]` | Encrypt and store. Reads the value from stdin, or prompts without echo on a terminal; there is no `--value` (argv is visible in `ps`). Hosts, inject mode (hosted vocabulary), and username drive `http_request`. Prints name + last-4 |
| `vault list` | Names + last-4 |
| `vault grant --secret NAME --agent A --tool T [--once\|--session [--ttl 8h]]` | Human approval. `--ttl` applies to `--session` only; `--once` and `--session` exclude each other |
| `vault revoke --id GRANT_ID` | Stop future injects |
| `vault audit` | Grant/revoke/store/inject events, no values |
| `vault run --with NAME --agent A --tool T -- CMD` | Inject into child env without printing |
| `vault serve` | Loopback HTTP + operator console + `/mcp` (port 8788). Prints two HMAC loopback bearers: operator (`/api`, console) and model (`POST /mcp`). |
| `vault login` | Print `/sign-in`, `/console`, and `/device` on the hosted origin |
| `vault mcp` | MCP stdio (local sqlite). `vault mcp --remote` forwards stdio to a running `vault serve` with the model bearer. `vault mcp --user-jwt` proxies hosted MCP over an access token |

`VAULT_MODE=hosted` on `vault serve` starts the hosted process (Postgres on staging/production; sqlite-hosted on plane `dev` when `DATABASE_URL` is unset). Do not set `VAULT_HOME` in that mode (exit 78). `npm run hosted:dev` is the laptop path.

## Encryption

Local: AES-256-GCM envelope with `VAULT_MASTER_KEY` (AAD is the secret name). Hosted: AWS KMS unwraps the platform KEK at boot (`VAULT_KEK_WRAPPED`); that KEK wraps a per-org DEK (AAD `org_id`); each item is encrypted under the org DEK with AAD `org_id|item_id|allowed_hosts_json|inject`, so a database writer cannot swap ciphertexts between items or edit an item's hosts or inject mode without breaking the envelope. Rows written before that binding are re-encrypted once at boot (`aad_rebind`, tracked by `items.aad_version`); the inject path never accepts the old `org_id`-only binding. Before cutover, raw `VAULT_KEK` still boots (`VAULT_KEK_REQUIRE_KMS` unset). After cutover, set `VAULT_KEK_REQUIRE_KMS=1` and unset the raw key. Rotation runs without a maintenance window: the process accepts `VAULT_KEK_PREVIOUS` (or `VAULT_KEK_PREVIOUS_WRAPPED`) next to the new KEK and re-wraps each org DEK on first use. Runbook: [docs/ops/kek-rotation.md](docs/ops/kek-rotation.md).

## Hosted deploy (Fly + Neon + Cloudflare)

Two Fly apps (`botpasses-staging`, `botpasses-prod`), **one Machine each** in `iad`. Hosted data is Neon Postgres, not Machine sqlite. Staging and production must be **separate Neon projects**. Do not branch prod from staging. Cloudflare orange-cloud DNS + WAF, SSL Full (strict). Cutover: [docs/ops/botpasses-cutover.md](docs/ops/botpasses-cutover.md). Restore and offsite dumps: [docs/ops/restore.md](docs/ops/restore.md). Identity: [0001](docs/adr/0001-botpasses-identity.md), origins [0002](docs/adr/0002-botpasses-com-origin.md), operator auth [0003](docs/adr/0003-first-party-operator-identity.md), OAuth [0004](docs/adr/0004-same-origin-oauth-as.md), Access [0005](docs/adr/0005-access-ledger.md).

**DNS:** orange-cloud `A`/`AAAA` for `botpasses.com` and `staging.botpasses.com`, plus grey-cloud `_fly-ownership` TXT. `www.botpasses.com` is a Cloudflare 301 to the apex (no Fly cert).

**Fly secrets (names only):** `VAULT_KEK_WRAPPED`, `VAULT_KMS_KEY_ID`, `AWS_ROLE_ARN`, `VAULT_KEK_REQUIRE_KMS` (set `1` after wrap is confirmed), raw `VAULT_KEK` (pre-cutover fallback only), `DATABASE_URL` (Neon pooled `-pooler` host, used by the app), `DATABASE_URL_DIRECT` (Neon direct host, used by the migration release command and the backup job; falls back to `DATABASE_URL`), `VAULT_SESSION_SECRET` (32+ bytes), `VAULT_OIDC_PRIVATE_JWK` (RS256 private JWK; `VAULT_OIDC_PREVIOUS_JWK` only while rotating it, see [docs/ops/oidc-key-rotation.md](docs/ops/oidc-key-rotation.md)), `VAULT_BOOTSTRAP_TOKEN` (32+ chars; break-glass; a plane boots with it only while `VAULT_BOOTSTRAP_ALLOW_PLANE=1`, and every use is logged), `RESEND_API_KEY` (sending-access, domain-scoped), `VAULT_EMAIL_FROM` (`Botpasses <noreply@staging.botpasses.com>` on staging, `Botpasses <noreply@botpasses.com>` on production), `VAULT_PUBLIC_URL`, `VAULT_APPROVAL_HMAC`, `ERRORS_KEY` (our error collector; see [docs/ops/alerts.md](docs/ops/alerts.md)), `SENTRY_DSN` (optional), `VAULT_PLAN_LIMITS_JSON` (optional; overrides the free-tier plan limits: `credentials`, `agents`, `members`, `calls`, `orgs`), `VAULT_TRUST_PROXY` (optional; `1` trusts the last `X-Forwarded-For` hop for client addresses behind your own proxy; Fly implies it and is the only place `Fly-Client-IP` counts). Every variable, with which plane needs it, is tabulated in [.env.example](.env.example). Hosted boot exits 78 if `RESEND_API_KEY` is set and `VAULT_EMAIL_FROM` is empty, if the session secret is short, if the JWK is missing, if `site/dist/index.html` is missing, or if Postgres cannot be opened.

**Schema:** `migrations/NNN_*.sql` is applied by `scripts/migrate.ts` as the Fly `release_command` (advisory lock, one transaction per file, recorded in `schema_migrations`). Boot runs no DDL once that table exists. Runbook: [docs/ops/migrations.md](docs/ops/migrations.md).

**GitHub Actions secrets for `backup-prod.yml`:** `DATABASE_URL_DIRECT`, `BACKUP_KEY` (32-byte hex, not the vault KEK), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. They are environment secrets of the `backup` environment; `FLY_API_TOKEN` lives in `staging` and `production` (app-scoped deploy tokens, `-a <app>` on every `flyctl deploy`). Nothing is a repository secret. Missing R2 fails the job. Setup: [docs/ops/default-branch.md](docs/ops/default-branch.md).

Every plane must set `VAULT_DEPLOY_PLANE` (`staging` or `production`); an unset plane is exit 78, not a silent production default. Behind Cloudflare the visitor address for rate limits comes from `CF-Connecting-IP`, read only when the address Fly saw is inside `VAULT_TRUSTED_PROXY_CIDRS` (default: Cloudflare's published ranges). A plane with neither `ERRORS_KEY` nor `SENTRY_DSN` logs `sentry_dsn_missing` at boot. Staging Fly app sets `VAULT_DEPLOY_PLANE=staging` and refuses vault environment `production`. Rollback: `fly releases rollback` on that app; Neon PITR if data is wrong. **One Machine per app.** TOTP enrollment state and per-IP limiters live in process memory; do not `fly scale count` above 1 until they are store-backed (plan task 1.5).

`ci.yml` runs lint, typecheck, gitleaks, `npm audit` (root and `site/`), migrations twice against Postgres 16, and the suite with an 80 percent line-coverage gate. `deploy-staging.yml` deploys the SHA that `ci` just passed on `dev`. `deploy-prod.yml` is `workflow_dispatch` behind the `production` environment (deploys from `dev` only, no required reviewer: standing owner approval, BOTP-31) and refuses a `staging_sha` that is not on `dev` or that has no successful `deploy-staging` run. `backup-prod.yml` (`0 4 * * *` UTC plus `workflow_dispatch`) dumps via `DATABASE_URL_DIRECT` with PGDG `pg_dump` 16, encrypts with `BACKUP_KEY` (not the vault KEK), uploads to R2, then a `backup-verify` job downloads and decrypts the object. GitHub only runs `schedule` and `workflow_dispatch` from the default branch; that branch must be `dev`, and `ci` fails on `dev` pushes until it is ([docs/ops/default-branch.md](docs/ops/default-branch.md)). Alerts: [docs/ops/alerts.md](docs/ops/alerts.md).

## Documentation

Public (this origin after `site` build):

- [MCP tools](site/src/content/docs/reference/mcp-tools.md)
- [HTTP API](site/src/content/docs/reference/http-api.md)
- [CLI](site/src/content/docs/reference/cli.md)

Internal (engineers, file pointers, local vs hosted):

- [SECURITY.md](SECURITY.md) (report a vulnerability: security@botpasses.com)
- [docs/reference/mcp.md](docs/reference/mcp.md)
- [docs/reference/http-api.md](docs/reference/http-api.md)

## Privacy and support

- [Privacy policy](https://botpasses.com/privacy)
- Support: [support@botpasses.com](mailto:support@botpasses.com)

## Tests

```bash
npm ci
npm --prefix site ci && npm run site:build   # once; hosted tests serve site/dist
npm test
npm run typecheck
npm run lint
```

`npm test` fails fast with "run npm run site:build first" when `site/dist/index.html` is missing. Isolation tests store a canary value and fail if it appears in MCP, REST model payloads, audit JSON, email HTML, or connector tool results. Postgres tests (store parity, migrations, sweeps, AC-10/AC-11) run when `DATABASE_URL` points at Postgres 16 and skip otherwise.

| Script | Does |
| --- | --- |
| `npm test` | Node test runner over `test/*.test.ts` (after `pretest`) |
| `npm run test:pg` | Same, with `DATABASE_URL` defaulting to `postgres://vault:vault@localhost:5432/vault` |
| `npm run test:coverage` | Suite with `--experimental-test-coverage`, fails under 80 percent lines |
| `npm run lint` | eslint (typescript-eslint type-checked; `no-explicit-any`, `no-floating-promises`, `switch-exhaustiveness-check`) |
| `npm run typecheck` | `tsc --noEmit` over `src`, `test`, `scripts` |
| `npm run site:build` | Astro build plus Pagefind into `site/dist` |
| `npm run migrate` | Apply `migrations/` to `DATABASE_URL_DIRECT` or `DATABASE_URL` |
| `npm run dev` | Local `vault serve` with `--watch` |
| `npm run hosted` | Hosted process (`VAULT_MODE=hosted` env required; exits 78 without it) |
| `npm run hosted:dev` | Laptop hosted kernel: loopback, sqlite-hosted, printed OTP. `--check` does not listen. One process per sqlite file (SQLITE_BUSY otherwise) |

## Layout

```
src/           local kernel, hosted kernel, stores, MCP, HTTP
test/          isolation, MCP, CLI, HTTP, hosted ACs, migrations
migrations/    hosted Postgres DDL, applied by scripts/migrate.ts (release_command)
scripts/       migrate.ts, hosted-backup.ts (dump envelope), pretest.ts, hosted-dev.ts
docs/ops/      runbooks: cutover, KEK rotation, migrations, restore, default branch, alerts
fly.staging.toml / fly.prod.toml
```

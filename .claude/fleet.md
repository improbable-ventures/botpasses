<!-- fleet-setup v2 · refresh with: fleet setup <account> <project> -->
# Fleet setup: botpasses

Facts the coordinator, ticket loop and workers rely on. The process itself lives in
~/projects/agent-fleet (user-level skills and rules); this file holds only what's specific to
this repo. Keep it short and true.

- **Linear:** workspace Improbable Ventures, team `BOTP` (no project filter), via the repo's `linear-server` MCP
- **Branches:** work branches from `dev` (the GitHub default); production is `main`; promote by a PR `dev` → `main` (merge commit), then the `deploy-prod` workflow with the staging-green SHA
- **Merging:** the coordinator merges PRs into `dev` with `gh pr merge --squash`; promotion PRs into `main` with `--merge`. PR branches may be rebased and pushed with `--force-with-lease` by their owner or the coordinator: yes
- **Verify before READY:** `npm run lint && npm test && npm run typecheck` (fresh worktree: `npm ci && npm --prefix site ci && npm run site:build` first) + `npm run test:pg` for store/migration changes, `npm run test:smoke` for console or site UI; regenerate the console bundle (`scripts/build-client.ts`) when `src/hosted/client/` changes
- **Required checks:** none enforced by branch protection; treat `ci` jobs `secrets-scan`, `lint`, `test`, `image`, `audit`, `smoke` as required · if GitHub Actions is down: the verify line above on the exact head
- **Staging:** deploys automatically (`deploy-staging`) after `ci` passes on `dev` → https://staging.botpasses.com
- **Production:** `deploy-prod` workflow_dispatch with `staging_sha` (must be green on staging) · standing owner approval: a reviewed SHA that is green on staging goes to production, then the coordinator reports. Owner card STANDING-PROD-APPROVAL (2026-12-20): "Stop asking you before each production release on the last five projects?" His answer: "Stop for BotPasses, naffis.com and infiniteimprobability.com" (it means stop asking). The GitHub `production` environment has no required reviewer, only the `dev` branch policy. A promote hold the owner set himself (BOTP-28) still stands until he lifts it
- **Never without the owner:** new spending, deleting customer data, outside-facing copy changes to pricing, terms or privacy, giving people or outside apps more access, and destroying a KEK or key with no copy kept. A reversible prod secret, key, setting or data change that a ticket needs goes ahead: save the old value first and record the change on the ticket (rules/decide.md, owner 2026-12-20)
- **Big files:** none in the checkout today; any dumps, restore drills or render output go in `/Volumes/Extreme/botpasses-data/` (or `$WORK_SCRATCH`) · Docker caches are bind mounts under `/Volumes/Extreme/cache/botpasses/`, not named volumes
- **Worktrees:** `/Volumes/Extreme/botpasses-worktrees/<name>` via `git worktree add` or `claude --worktree`
- **Follow also:** CLAUDE.md hard rules and definition of done, AGENTS.md (stack, commands, conventions), `docs/ops/` runbooks

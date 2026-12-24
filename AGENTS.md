# AGENTS.md

## Project

Topten is a high-score service for browser games. TypeScript with Hono, SQLite
when self-hosted and D1 on Cloudflare Workers.

## Quality Gate

Before finishing any code change, run:

```bash
pnpm run ok  # => typecheck + lint:fix + test
```

`pnpm run qa` is the same without `--fix`; CI runs it. There is no build step:
Node runs the TypeScript sources directly. `TOPTEN_URL=<address> pnpm run test`
runs the contract tests against a running service instead of a local one.

`tools/check-deploy.sh` runs the Compose setup behind a real Traefik in Docker,
with the contract tests, the rate limit and a restore. CI runs it too; run it
locally when the container, `compose.yaml` or the backups change.

## Ground Rules

- **Two targets, one codebase.** Routes, rules and token signing run unchanged on
  Node and on Workers. Only the Node entry point and the SQLite store may import
  Node modules; signing uses WebCrypto.
- **All database access goes through one small async `Store` interface.**
- **The contract tests run against a URL**, so every target passes the same ones.
- **The client is never trusted.** Anything a game's page holds is public. Every
  rule is enforced on the server.
- **Little personal data.** No IP addresses in the database, and a player's
  scores can be deleted by player id.
- **Build what the first game needs.** Every score carries a game id, but no
  accounts, tenants or plugin system.
- Never commit secrets or a database.

## Working Agreement

- After the first commit, every change lands through a pull request against
  `main`, squash-merged once the local checks and CI are green. Never push to
  `main` directly, never force-push.
- Deploying to a server is a separate step that needs the operator's go-ahead.
- Keep modules small and explicit. No speculative abstractions, no dead code.

## Style

TypeScript strict mode, Allman braces, 4-space indent, double quotes, semicolons
and trailing commas on multiline, explicit `.ts` import paths.

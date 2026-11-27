# TaskFlow Docker Troubleshooting Checklist

## Safety rules
- Diagnose before changing anything.
- Never run `docker compose down -v`, delete volumes, reset the DB, or drop tables as a first fix.
- Never paste database passwords or full connection URLs into chat or screenshots.
- Confirm which database is targeted (local Docker vs. Neon) before any database command.
- Prefer read-only checks first. Ask before applying migrations, rebuilding, restarting, or changing files.

## 1. Check container status
**Location:** Git Bash, repo root (`~/Desktop/taskflow`)

```bash
docker compose ps
```

Check that `api`, `web`, and `db` are running/healthy.

## 2. Check recent logs
**Location:** Git Bash, repo root

```bash
docker compose logs api --tail=50
docker compose logs web --tail=50
docker compose logs db --tail=50
```

For fresh API logs only:

```bash
docker compose logs api --since=2m
```
No output means no logs were emitted in that time window—not proof that the service has no errors.

## 3. Confirm which database the API is configured to use
- Inspect the API container's DB host/port/database name without printing secrets.
- Docker Compose service-to-service connections should typically use the DB service name (e.g. `db`) and container port `5432`.
- Local host access commonly uses the mapped port (TaskFlow: `5433`).
- Do not use or modify Neon while troubleshooting local Docker unless explicitly intended.

## 4. Check migration status (read-only)
**Location:** Git Bash, `~/Desktop/taskflow/apps/api`

```bash
DB_URL=$(grep '^DATABASE_URL=' .env.docker | cut -d= -f2- | sed 's/@db:5432/@localhost:5433/') && yarn prisma migration status --db "$DB_URL" --ascii
```

Expected when synchronized: `Up to date`, with no pending migrations.

## 5. Preview migrations before applying
**Location:** Git Bash, `~/Desktop/taskflow/apps/api`

```bash
export DATABASE_URL="$(grep '^DATABASE_URL=' .env.docker | cut -d= -f2- | sed 's/@db:5432/@localhost:5433/')"
yarn prisma db migrate --show
```

This is a read-only preview. Review what will run before applying.

## 6. Apply migrations — only after review and approval
**Location:** Git Bash, `~/Desktop/taskflow/apps/api`

```bash
DB_URL=$(grep '^DATABASE_URL=' .env.docker | cut -d= -f2- | sed 's/@db:5432/@localhost:5433/') && yarn prisma db migrate --db "$DB_URL" --yes
```

This changes the local Docker database schema. Do not run it against Neon by accident.

## 7. Verify after migration
- Re-run migration status and confirm `Up to date`.
- Check `docker compose ps`.
- Test the relevant page/feature in the browser.
- Check fresh API logs: `docker compose logs api --since=2m`.

## 8. If a column/table error persists
1. Confirm the API's actual DB target (host, port, database)—without exposing credentials.
2. Verify the exact column/table exists in the Docker DB using `information_schema` or `psql`.
3. Compare migration status and the DB marker.
4. Only then investigate API container build/code staleness or restart/rebuild needs.

## 9. Check repository changes before cleanup
**Location:** Git Bash, repo root

```bash
git status --short
git diff -- docker-compose.yml
```

Do not discard or revert pre-existing/intentional changes. If `git diff` is empty, check whether the change is staged or already committed before assuming it disappeared.

## Quick triage order
1. `docker compose ps`
2. Recent service logs
3. Confirm DB target
4. Read-only migration status
5. Read-only migration preview
6. Verify DB schema directly if needed
7. Apply only reviewed migrations with explicit approval
8. Browser smoke test + fresh logs
9. `git status --short` (preserve intentional changes)

# Security remediation rollout

Changes are not deployed automatically. Back up PostgreSQL before migration and retain the backup under the existing access policy.

## Existing Compose volumes: rotate credentials before restarting the app

`POSTGRES_PASSWORD` initializes an empty PostgreSQL volume; it does **not** rotate a role in an existing volume. Do not delete `postgres-data` to make the new setting work.

1. Schedule a maintenance window. Stop the app and all jobs/writers using the database or Redis.
2. Generate distinct URL-safe random PostgreSQL and Redis passwords in your secret manager. Avoid shell command arguments/history when handling them.
3. While the existing PostgreSQL container is still running, open its local administrative client:
   ```sh
   docker exec -it whoami-postgres psql -U whoami -d whoami
   ```
   Use `\password whoami` interactively to enter the new database password twice. If local socket authentication is customized, use the deployment's established administrative access instead. Do not paste passwords into SQL commands.
4. Set matching `POSTGRES_PASSWORD` and `REDIS_PASSWORD` in the deployment's protected Compose environment/secret store. Both must be URL-safe because they are embedded in connection URLs. Update other legitimate consumers too.
5. Recreate PostgreSQL/Redis with the existing volumes retained, then restart the app and jobs. Redis now requires authentication and uses persistent quota counters with `noeviction`. Confirm database **authentication**, not just `pg_isready`, succeeds from the application environment.
6. If rollback is needed, coordinate the database role password and app environment together; restoring an old Compose file alone cannot undo a role-password change. Never remove volumes as a rollback shortcut.

Fresh installs need the two environment variables before `docker compose up`.

## Application migration and data reconciliation

Apply `prisma/migrations/20260917120000_submission_accounting_source/migration.sql` before running the new application. Existing submission source snapshots intentionally remain unknown: reconcile active legacy submissions from historical Hackatime/Ari evidence, not mutable project links. Unknown active sources fail closed to prevent duplicate rewards.

## Uploads

Image uploads now use authenticated server POSTs and reencode raster images as static WebP. The presigned mint endpoint returns 410. Previously issued URLs expire naturally; rotate storage credentials if immediate revocation is required.

Redis must retain quota counters. Each user has 20 upload attempts per daily window and each IP has 30 per hour; attempts consume quota even when validation/storage fails. These are request/byte bounds, not a lifetime account storage allowance.

Run `scripts/cleanup-uploads.ts` separately for journals and thumbnails. It defaults to dry run. Review candidates, preserve continuation cursors, and pause all content writes before explicitly enabling deletion. Reference discovery covers current application fields only; external consumers are not detected. See script flags before running. Schedule the retention job separately; deployment does not start scheduled jobs automatically.

## Validation scope

Use only disposable database/Redis endpoints for integration scripts. `tests/security-database.integration.ts` resets its target schema and requires explicit acknowledgement; never point it at application data. Unit tests use dummy endpoints and isolated doubles. Actual production credential rotation and migration are operator deployment steps, not actions taken by the coding agent.

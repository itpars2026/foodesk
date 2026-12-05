# Production Deployment Runbook

## Deployment status

Production database hardening completed successfully
on 2026-12-05.

Production and Staging run release:

    685300c9ca10b6b217c14a1d6a73d1a7b01dfd6d

Production workflow run: 47528129942
Staging workflow run: 47527474554

Both deployment gates are disabled by default.

## Infrastructure

- Application directory: /opt/food
- Staging directory: /opt/food-staging
- Reverse proxy directory: /opt/nginx
- Release archives: /opt/foodesk-releases
- Production backups: /opt/food/backups
- Compose project: food-reservation
- Database volume: food-reservation_postgres_data
- Database: food_reservation

## Deployment approvals

Production deployment requires:

- ENABLE_PRODUCTION_DEPLOY=true

Deployments with pending migrations additionally require:

- PRODUCTION_MIGRATIONS_APPROVED_SHA

The first database hardening deployment also requires:

- PRODUCTION_BOOTSTRAP_APPROVED_SHA

Both approval SHA values must match the exact target release.

Use the manual Production deployment workflow for the
initial bootstrap.

Keep automatic Production deployment disabled until
the initial release has been verified.

## Database role states

LEGACY:

Neither restricted application role exists.
Explicit bootstrap and migration approvals are required.

HARDENED:

Both restricted roles exist and allow login.
Full database security validation is still required.

INCOMPLETE:

Role configuration is incomplete.
Stop deployment and perform manual investigation.

## Bootstrap prerequisites

- Successful GitHub Actions checks.
- Verified release archives and image identifiers.
- Clean main branch matching the approved release.
- Successful Staging operational acceptance.
- Healthy Production containers.
- Verified database backup and recovery rehearsal.
- Prepared runtime and migrator password files.
- Validated maintenance configuration.
- No unresolved recovery guard.
- An approved maintenance window.

Generate the new password files using:

    bash scripts/database/create-role-secrets.sh secrets

Do not overwrite existing password files.

The expected permissions are:

    0400
    UID 100
    GID 101

Never print password contents or commit secret files.

## Bootstrap execution

The deployment runner performs the following operations:

1. Acquire the Production deployment lock.
2. Validate release identity and approvals.
3. Detect the current database role state.
4. Verify restricted role secret availability.
5. Enable maintenance mode.
6. Stop frontend and backend application writers.
7. Check remaining database client connections.
8. Create and validate the database backup.
9. Preserve the environment configuration.
10. Apply database role and ownership hardening.
11. Configure SCRAM passwords and activate restricted roles.
12. Verify database permissions and migration state.
13. Disable runtime login while applying migrations.
14. Execute migrations using the restricted migrator.
15. Restore runtime login.
16. Verify that no target migrations remain pending.
17. Deploy the target application images.
18. Verify container health and image identities.
19. Persist the target release SHA.
20. Disable maintenance mode and clear the recovery guard.

## Maintenance mode

Maintenance flag:

    /opt/nginx/maintenance/enabled

Status command:

    bash scripts/production-maintenance.sh status

Maintenance mode blocks public application and API
requests with HTTP 503.

The reverse proxy health endpoint remains available.

Do not reopen the application while recovery is pending.

## Recovery guard

The persistent recovery guard is located at:

    /opt/food/backups/.migration-in-progress

Its presence blocks subsequent deployment attempts.

Never remove the guard merely to retry a failed deployment.

First verify:

- The database role state.
- The migration state.
- The runtime login state.
- The active application image identifiers.
- The persisted release SHA.
- The backup archive and checksum.
- The maintenance state.

## Rollback policy

Automatic application rollback is permitted only
for ordinary deployments before release persistence,
provided no migration or bootstrap operation has started.

Automatic rollback is blocked after:

- Database ownership changes begin.
- Migration execution begins.
- Maintenance operations fail.
- Release persistence begins and subsequently fails.

Database recovery is never performed automatically.

The legacy application is not guaranteed to be compatible
with the hardened database and newer holiday schema.

Prefer a reviewed forward fix.

Any database restore requires explicit authorization
and an assessment of potential data loss.

## Post-deployment verification

Verify:

- All Production containers are healthy.
- All Staging containers remain healthy.
- Backend and frontend image identifiers match the release.
- The persisted release SHA matches the running images.
- Runtime and migrator roles have restricted privileges.
- No migrations remain pending.
- Public application and API requests succeed.
- Reservation and financial totals are preserved.
- Holiday and notification behavior is correct.
- Maintenance mode is disabled.
- The recovery guard is absent.

Reset deployment approvals after verification.

## Final verification

- All six application containers healthy.
- All 54 database migrations applied.
- All three holiday protection triggers enabled.
- Both restricted database roles verified.
- Runtime and migrator SCRAM authentication verified.
- Final pre-deployment database backup restored successfully.
- All 1,433 reservations preserved.
- All 1,893 reservation revisions preserved.
- Reservation and reservation-history fingerprints matched.
- No financial difference in the before/after SQL audit.
- Maintenance mode disabled.
- Recovery guard absent.
- Temporary deployment approvals removed.
- Main CI/CD workflow re-enabled.
- Production and Staging deployment gates disabled.

## Verification limitations

Complete infrastructure disaster recovery, media recovery,
secret recovery and off-site backup validation remain
separate tasks.

The existing administrative credential remains unchanged
by operational decision.

# Production Deployment Runbook

## Deployment status

Production database hardening has been implemented
and rehearsed in two isolated recovery environments.

The live Production database has not yet been converted
to the restricted three-role architecture.

Production deployment remains disabled by default.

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

## Administrative password rotation

Rotate the original database administrative password
after the initial cutover has been verified.

Coordinate PostgreSQL password rotation with the
administrative password secret file.

Verify authentication before removing the previous
protected recovery material.

Do not rotate credentials through an unreviewed
automatic deployment step.

## Verification limitations

Recovery rehearsals validated database restoration,
role separation, migrations and data integrity.

Deployment E2E tests use simulated Docker operations.

The complete Production bootstrap with actual Production
secrets has not yet been executed.

Database recovery alone does not demonstrate complete
infrastructure disaster recovery.

Media, secret recovery, off-site backup availability
and full server reconstruction require separate validation.

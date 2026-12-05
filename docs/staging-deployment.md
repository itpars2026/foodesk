# Staging Deployment

## Environment

| Property | Value |
|---|---|
| Directory | /opt/food-staging |
| Compose project | food-staging |
| Database | food_staging |
| PostgreSQL | 17 |
| Frontend binding | 127.0.0.1:18080 |

## Services

- db: PostgreSQL
- backend: Django and Gunicorn
- frontend: Nginx and compiled React application
- migrator: On-demand Django migration service

The migrator service belongs to the migration Compose profile.

Staging must use independent database, media and static volumes.

The active Staging Compose configuration is currently maintained
outside the application repository.

## Networks

- staging_db_net
- staging_app_net
- staging_access_net

Do not attach Staging database containers to Production networks.

## Deployment implementation

Repository deployment components:

- .github/workflows/staging-deploy.yml
- scripts/deploy-staging.sh
- scripts/deploy-staging-run.sh

Use the approved deployment workflow and immutable release SHA.

The migration service must use the same candidate backend image
as the application service.

The deployment workflow must verify the candidate configuration,
create a database backup, inspect the migration plan, apply migrations
through migrator and verify application health.

## Read-only checks

Run from the Staging directory:

    cd /opt/food-staging
    docker compose ps
    docker compose --profile migration config --services
    docker compose exec -T backend python manage.py migrate --check

Health endpoint:

    curl -fsS http://127.0.0.1:18080/api/v1/health

## Release gates

- Backend and frontend CI must pass.
- Strict OpenAPI validation must pass.
- Backup recoverability must be verified.
- Candidate migration compatibility must be reviewed.
- Staging smoke tests must pass before Production approval.
- Automatic Production deployment must remain disabled
  until explicitly approved.

## Rollback

Application image rollback does not automatically reverse
database schema changes.

Review schema compatibility before rolling back an image.

Never assume successful image rollback implies successful
database rollback.

See backup-restore.md for recovery requirements.

## Verification status

Runtime and migrator role separation has been configured.

The candidate holiday migrations have passed isolated database tests.

Migrations food.0014 through food.0021 were successfully
executed using the restricted migrator in an isolated
restored Staging database.

Runtime migration checks, DDL restrictions, default privileges,
financial operations and holiday triggers were verified.

Actual deployment of the candidate image to Staging remains pending.

CI/CD integration and E2E tests use simulated deployments.
They do not replace a real Staging deployment.

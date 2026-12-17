# Production: new host and existing deployment

Reference layout: `/opt/food` (app), `/opt/nginx` (edge), `/opt/food-staging` (optional), `/opt/foodesk-releases` (release archives). Install Docker Engine/Compose v2, Git, OpenSSL, Python 3 and a certificate/ACME client. Configure DNS, firewall 80/443 and controlled SSH. Clone your repository at the approved SHA; use `/opt/food` initially because media and release scripts are hard-coded. Copy `deploy/production/.env.example` to `.env` only for a new installation. Prepare [secrets](configuration.md), create `/opt/food/media` and `/opt/food/backups`, check ownership for Django, create `shared_net` if absent. For a fresh installation only:

```sh
docker compose config --quiet
docker compose up -d db redis
docker compose build backend frontend
# Complete fresh role bootstrap in database.md before migration.
docker compose --profile migration run --rm migrator python manage.py migrate --plan
docker compose --profile migration run --rm migrator python manage.py migrate
# Apply post-migration privilege checks/revocation in database.md first.
docker compose up -d --no-build backend celery frontend
docker compose ps
docker compose exec -T backend python manage.py migrate --check
```

For GHCR instead of build, pull the exact backend/frontend tags and set image variables; never deploy mutable latest to an established Production. Configure edge following [Nginx](nginx.md), verify API health over HTTPS, `/admin` redirect, login/CSRF, worker health and backups. Create a superuser interactively only on a fresh instance. Existing Production releases must use reviewed CI/CD and manual approval, not this bootstrap sequence. Existing host recovery guards and deployment locks must be respected. See [original operational runbook](../production-deployment.md). For different paths/repository names see [portability](portability.md).

# Isolated development

Use a separate Docker Engine: fixed container/project names collide with Production. Install Git, Docker Engine + Compose v2, OpenSSL; local non-container tooling is Python 3.13/uv and Node 22/corepack/pnpm. Copy `.env.example` to `.env`; prepare the four development secrets following [configuration](configuration.md). Create `shared_net` and `/opt/food/media` (or change the dev bind path after review). Start db and redis first, then build backend and migrate explicitly before starting all services:

```sh
docker compose -f docker-compose.dev.yml up -d db redis
docker compose -f docker-compose.dev.yml build backend frontend
docker compose -f docker-compose.dev.yml run --rm backend python manage.py migrate
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml ps
```

Frontend localhost:5173, backend localhost:8000. For quality gates use the CI commands in [CI/CD](ci-cd.md); never run test databases against production credentials. Create a test superuser only in this isolated environment.

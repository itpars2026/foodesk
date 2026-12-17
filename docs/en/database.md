# Database bootstrap and migrations

For a NEW empty database only, prepare admin/runtime/migrator secrets and start only db and redis. Build or pull the intended backend image before using migrator (`pull_policy: never`). Use a private administrative `psql` session to create the two non-superuser roles with LOGIN, no CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS, and set their passwords interactively with `\password`; they must match secret files. In the target database revoke PUBLIC database/schema privileges, grant CONNECT to both roles, USAGE on public to runtime, USAGE/CREATE to migrator; configure ALTER DEFAULT PRIVILEGES FOR ROLE foodesk_migrator IN SCHEMA public to grant CRUD on tables and USAGE/SELECT on sequences to runtime. Apply migrations with migrator, then revoke runtime INSERT/UPDATE/DELETE on public.django_migrations. Verify ownership and privileges; consult `scripts/database/harden-production.sql` and `verify-production.sql`. The hardening script is for an existing legacy DB and assumes django_migrations exists; do not blindly use it on empty DB or Staging. See [fresh SQL example](../../deploy/database/fresh-roles.sql). No password literals in SQL files or shell history.

For existing databases: use approved runner, verify backup and restore, inspect `migrate --plan`, stop writers including Celery, respect recovery guard and exact SHA approvals. Never migrate as runtime. Never automate a DB rollback or drop data; use reviewed recovery. `docker compose --profile migration run --rm migrator python manage.py migrate --plan` is a plan, not an apply. See [original role runbook](../database-security.md).

## Example invocation (new Production only)

From the checkout after db is healthy:

```sh
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U food_reservation -d food_reservation < deploy/database/fresh-roles.sql
docker compose exec db psql -X -U food_reservation -d food_reservation
```

In private interactive psql run `SET password_encryption='scram-sha-256';`, `\password foodesk_runtime`, `\password foodesk_migrator`, then `ALTER ROLE foodesk_runtime LOGIN; ALTER ROLE foodesk_migrator LOGIN;` and `\q`. Use matching secret values. For Staging use its own directory, `-U foodesk_staging -d food_staging`, and the reviewed SQL example path. After migration, run `REVOKE INSERT,UPDATE,DELETE ON public.django_migrations FROM foodesk_runtime;` in administrative psql. Validate ownership, role flags, runtime access and migration state before ingress. Never rerun on an existing DB.

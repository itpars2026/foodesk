# PostgreSQL Security Architecture

## Current deployment status

The three-role database architecture is active in Staging.

Production migration to this architecture is pending.
Do not assume Production already uses restricted database roles.

## Database roles

| Role | Purpose |
|---|---|
| foodesk_staging | Database administration and recovery |
| foodesk_migrator | Schema migrations and application object ownership |
| foodesk_runtime | Django application runtime |

## Runtime role

The runtime role:

- Can connect to the application database.
- Has USAGE on the public schema.
- Has application table CRUD permissions.
- Has required sequence permissions.
- Has read-only access to django_migrations.
- Cannot create databases or roles.
- Cannot create application schema objects.
- Cannot disable application triggers.
- Is not a superuser.
- Does not bypass row-level security.
- Does not own application tables.

Runtime CRUD permissions remain broad.
Further table-level privilege reduction is a separate security task.

## Migrator role

The migrator role:

- Owns application database objects.
- Can create and alter application schema objects.
- Can execute Django migrations.
- Is not a PostgreSQL superuser.
- Cannot create databases or roles.
- Has no replication or BYPASSRLS privilege.

Default privileges must grant the required application permissions
to the runtime role when migrations create new objects.

## Secret isolation

Staging uses the following PostgreSQL password files:

- secrets/postgres_password.txt
- secrets/postgres_runtime_password.txt
- secrets/postgres_migrator_password.txt

The PostgreSQL administrative password is mounted only in db.

The runtime password is mounted only in backend.

The migrator password is mounted only in migrator.

The Django secret key is shared by backend and migrator
as required by Django settings.

Never commit actual secrets.

Docker Compose secrets do not encrypt their source files at rest.

## Operational rules

- Never grant superuser access to the application runtime.
- Never grant CREATEDB or CREATEROLE to runtime.
- Do not execute schema migrations through runtime.
- Do not mount administrative credentials in backend.
- Verify object ownership after migrations.
- Verify default privileges after ownership changes.
- Keep PostgreSQL isolated from public networks.
- Run tests against a dedicated test database.
- Never use Production as a Django test database server.

## Remaining work

- Deploy the candidate image using the restricted Staging migrator.
- Verify full Production infrastructure recovery.
- Apply and validate equivalent role separation in Production.
- Review table-specific runtime privileges.

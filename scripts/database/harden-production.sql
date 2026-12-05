
\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
    IF current_database() <> 'food_reservation' THEN
        RAISE EXCEPTION 'Invalid target database';
    END IF;

    IF current_user <> 'food_reservation' THEN
        RAISE EXCEPTION 'Invalid administrative role';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname IN (
            'foodesk_runtime',
            'foodesk_migrator'
        )
    ) THEN
        RAISE EXCEPTION 'Target roles already exist';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tableowner <> 'food_reservation'
    ) THEN
        RAISE EXCEPTION 'Unexpected table ownership';
    END IF;
END;
$$;

CREATE ROLE foodesk_runtime
    NOLOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT;

CREATE ROLE foodesk_migrator
    NOLOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT;

REVOKE ALL ON DATABASE food_reservation FROM PUBLIC;

GRANT CONNECT ON DATABASE food_reservation
TO foodesk_runtime, foodesk_migrator;

REVOKE ALL ON SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public
TO foodesk_runtime;

GRANT USAGE, CREATE ON SCHEMA public
TO foodesk_migrator;

SELECT format(
    'ALTER TABLE %I.%I OWNER TO foodesk_migrator;',
    schemaname,
    tablename
)
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename
\gexec

SELECT format(
    'ALTER SEQUENCE %I.%I OWNER TO foodesk_migrator;',
    schemaname,
    sequencename
)
FROM pg_sequences
WHERE schemaname = 'public'
ORDER BY sequencename
\gexec

GRANT SELECT, INSERT, UPDATE, DELETE
ON ALL TABLES IN SCHEMA public
TO foodesk_runtime;

GRANT USAGE, SELECT
ON ALL SEQUENCES IN SCHEMA public
TO foodesk_runtime;

REVOKE INSERT, UPDATE, DELETE
ON TABLE public.django_migrations
FROM foodesk_runtime;

ALTER DEFAULT PRIVILEGES
FOR ROLE foodesk_migrator
IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLES TO foodesk_runtime;

ALTER DEFAULT PRIVILEGES
FOR ROLE foodesk_migrator
IN SCHEMA public
GRANT USAGE, SELECT
ON SEQUENCES TO foodesk_runtime;

COMMIT;

\echo PRODUCTION_DATABASE_ROLE_SETUP=SUCCESS


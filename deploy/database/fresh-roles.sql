-- NEW EMPTY database only. Run as the target administrative role with psql.
-- Example is intentionally not an automatic migration or credential writer.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('foodesk_runtime','foodesk_migrator')) OR EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public') THEN RAISE EXCEPTION 'Not a clean target'; END IF;
 IF current_database() NOT IN ('food_reservation','food_staging') THEN RAISE EXCEPTION 'Unexpected database'; END IF;
END $$;
CREATE ROLE foodesk_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
CREATE ROLE foodesk_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC',current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO foodesk_runtime, foodesk_migrator',current_database()) \gexec
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO foodesk_runtime;
GRANT USAGE,CREATE ON SCHEMA public TO foodesk_migrator;
ALTER DEFAULT PRIVILEGES FOR ROLE foodesk_migrator IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO foodesk_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE foodesk_migrator IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO foodesk_runtime;
COMMIT;
-- In private interactive psql: SET password_encryption='scram-sha-256';
-- \password foodesk_runtime
-- \password foodesk_migrator
-- ALTER ROLE foodesk_runtime LOGIN; ALTER ROLE foodesk_migrator LOGIN;
-- After migrations: REVOKE INSERT,UPDATE,DELETE ON public.django_migrations FROM foodesk_runtime;


\set ON_ERROR_STOP on

DO $$
BEGIN

    IF current_database() <> 'food_reservation' THEN
        RAISE EXCEPTION 'Invalid target database';
    END IF;

    IF (
        SELECT count(*)
        FROM pg_roles
        WHERE rolname IN (
            'foodesk_runtime',
            'foodesk_migrator'
        )
    ) <> 2 THEN
        RAISE EXCEPTION 'Missing database roles';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname IN (
            'foodesk_runtime',
            'foodesk_migrator'
        )
        AND (
            rolsuper OR
            rolcreatedb OR
            rolcreaterole OR
            rolreplication OR
            rolbypassrls OR
            rolinherit
        )
    ) THEN
        RAISE EXCEPTION 'Unsafe role privileges';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tableowner <> 'foodesk_migrator'
    ) THEN
        RAISE EXCEPTION 'Unexpected table owner';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_sequences
        WHERE schemaname = 'public'
          AND sequenceowner <> 'foodesk_migrator'
    ) THEN
        RAISE EXCEPTION 'Unexpected sequence owner';
    END IF;

    IF has_schema_privilege(
        'foodesk_runtime', 'public', 'CREATE'
    ) THEN
        RAISE EXCEPTION 'Runtime can create schema objects';
    END IF;

    IF NOT has_schema_privilege(
        'foodesk_migrator', 'public', 'CREATE'
    ) THEN
        RAISE EXCEPTION 'Migrator cannot create schema objects';
    END IF;

    IF has_table_privilege(
        'foodesk_runtime',
        'public.django_migrations',
        'INSERT,UPDATE,DELETE,TRUNCATE'
    ) THEN
        RAISE EXCEPTION 'Runtime can modify migration history';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_auth_members
        WHERE member IN (
            SELECT oid
            FROM pg_roles
            WHERE rolname IN (
                'foodesk_runtime',
                'foodesk_migrator'
            )
        )
    ) THEN
        RAISE EXCEPTION 'Unexpected role membership';
    END IF;

END;
$$;

SELECT
    rolname,
    rolcanlogin,
    rolsuper,
    rolcreatedb,
    rolcreaterole,
    rolbypassrls
FROM pg_roles
WHERE rolname IN (
    'food_reservation',
    'foodesk_runtime',
    'foodesk_migrator'
)
ORDER BY rolname;

SELECT tableowner, count(*)
FROM pg_tables
WHERE schemaname = 'public'
GROUP BY tableowner;

SELECT sequenceowner, count(*)
FROM pg_sequences
WHERE schemaname = 'public'
GROUP BY sequenceowner;

\echo DATABASE_SECURITY_VERIFICATION=SUCCESS


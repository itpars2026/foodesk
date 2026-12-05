\set ON_ERROR_STOP on

SELECT CASE
    WHEN current_database() <> 'food_reservation'
        THEN 'INVALID_DATABASE'

    WHEN current_user <> 'food_reservation'
        THEN 'INVALID_ADMIN'

    WHEN count(*) = 0
        THEN 'LEGACY'

    WHEN count(*) = 2 AND bool_and(rolcanlogin)
        THEN 'HARDENED'

    ELSE 'INCOMPLETE'
END
FROM pg_roles
WHERE rolname IN (
    'foodesk_runtime',
    'foodesk_migrator'
);

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.db.migrations.executor import MigrationExecutor

REQUIRED_TRIGGERS = (
    'food_monthly_food_price_guard',
    'food_monthly_side_price_guard',
    'food_monthly_drink_price_guard',
    'food_pricing_period_identity_guard',
    'food_pricing_audit_log_guard',
    'food_reserved_menu_identity_guard',
    'food_reservation_identity_guard',
    'food_pricing_period_financial_guard',
    'food_reservation_delete_guard',
    'food_reservation_pricing_period_guard',
    'food_reservation_snapshot_guard',
    'food_reservation_side_snapshot_guard',
    'food_reservation_drink_snapshot_guard',
    'food_reservation_snapshot_seal_required',
    'food_revision_reservation_lock',
    'food_reservation_current_revision_required',
    'food_revision_current_state_required',
)


CHECKS = {
    'RESERVATIONS_WITHOUT_LOCKED_PRICES': """
        SELECT COUNT(*)
        FROM public.food_reservation r
        JOIN public.food_menu m ON m.id = r.menu_id
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.food_pricingperiod p
            JOIN public.food_foodprice fp
                ON fp.period_id = p.id
                AND fp.food_id = m.food_id
            WHERE p.is_locked
                AND m.date >= p.gregorian_start
                AND m.date < p.gregorian_end_exclusive
        )
    """,
    'INVALID_CURRENT_REVISIONS': """
        SELECT COUNT(*)
        FROM public.food_reservation r
        WHERE (
            SELECT COUNT(*)
            FROM public.food_reservationitem ri
            WHERE ri.reservation_id = r.id
                AND ri.is_current
        ) <> 1
    """,
    'UNSEALED_REVISIONS': """
        SELECT COUNT(*)
        FROM public.food_reservationitem
        WHERE NOT is_sealed
    """,
    'INVALID_REVISION_STATUS': """
        SELECT COUNT(*)
        FROM public.food_reservation r
        JOIN public.food_reservationitem ri
            ON ri.reservation_id = r.id
            AND ri.is_current
        WHERE ri.is_cancelled IS DISTINCT FROM
            (r.status = 'can')
    """,
    'INVALID_PERIOD_BOUNDARIES': """
        SELECT COUNT(*)
        FROM public.food_pricingperiod
        WHERE gregorian_start IS NULL
            OR gregorian_end_exclusive IS NULL
            OR gregorian_start >= gregorian_end_exclusive
            OR gregorian_start IS DISTINCT FROM
                public.food_jalali_month_boundary(
                    jalali_year, jalali_month, 0
                )
            OR gregorian_end_exclusive IS DISTINCT FROM
                public.food_jalali_month_boundary(
                    jalali_year, jalali_month, 1
                )
    """,
    'INVALID_LOCK_METADATA': """
        SELECT COUNT(*)
        FROM public.food_pricingperiod
        WHERE is_locked
            AND (
                locked_at IS NULL
                OR locked_by_id IS NULL
            )
    """,
}


class Command(BaseCommand):
    help = 'Verify financial database integrity without modifying data.'

    def add_arguments(self, parser):
        parser.add_argument('--expected-database')
        parser.add_argument(
            '--require-runtime-role',
            action='store_true',
        )

    def handle(self, *args, **options):
        if connection.vendor != 'postgresql':
            raise CommandError('PostgreSQL is required.')

        if connection.in_atomic_block:
            raise CommandError('Financial verification requires an independent transaction.')

        failures = []

        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
            cursor.execute("SET LOCAL statement_timeout = '60s'")
            cursor.execute("SET LOCAL lock_timeout = '5s'")

            cursor.execute('SELECT current_database(), current_user, session_user')

            database, role, session_role = cursor.fetchone()

            expected = options['expected_database']

            if expected and database != expected:
                raise CommandError('Unexpected database identity.')

            self.stdout.write(f'DATABASE={database}')
            self.stdout.write(f'DATABASE_ROLE={role}')

            if options['require_runtime_role']:
                if role != 'foodesk_runtime' or session_role != role:
                    raise CommandError('Unexpected runtime identity.')

                cursor.execute("""
                        SELECT
                            rolsuper,
                            rolcreatedb,
                            rolcreaterole,
                            rolreplication,
                            rolbypassrls,
                            rolinherit,
                            has_schema_privilege(
                                current_user, 'public', 'CREATE'
                            ),
                            has_table_privilege(
                                current_user,
                                'public.django_migrations',
                                'INSERT,UPDATE,DELETE,TRUNCATE'
                            )
                        FROM pg_roles
                        WHERE rolname = current_user
                    """)

                privileges = cursor.fetchone()

                if privileges is None or any(privileges):
                    raise CommandError('Unsafe runtime privileges.')

                cursor.execute("""
                        SELECT COUNT(*)
                        FROM pg_auth_members
                        WHERE member = (
                            SELECT oid
                            FROM pg_roles
                            WHERE rolname = current_user
                        )
                    """)

                if cursor.fetchone()[0] != 0:
                    raise CommandError('Unexpected runtime membership.')

                self.stdout.write('RUNTIME_ROLE=VERIFIED')

            executor = MigrationExecutor(connection)

            executor.loader.check_consistent_history(connection)

            unknown = set(executor.loader.applied_migrations) - set(executor.loader.disk_migrations)

            if unknown:
                raise CommandError('Unknown applied migrations.')

            if executor.migration_plan(executor.loader.graph.leaf_nodes()):
                raise CommandError('Pending database migrations.')

            self.stdout.write('PENDING_MIGRATIONS=0')

            cursor.execute("""
                    SELECT t.tgname
                    FROM pg_trigger t
                    JOIN pg_class c ON c.oid = t.tgrelid
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE NOT t.tgisinternal
                        AND n.nspname = 'public'
                        AND t.tgenabled IN ('O', 'A')
                """)

            enabled = {name for (name,) in cursor.fetchall()}

            missing = set(REQUIRED_TRIGGERS) - enabled

            self.stdout.write(f'FINANCIAL_TRIGGERS={len(REQUIRED_TRIGGERS) - len(missing)}/{len(REQUIRED_TRIGGERS)}')

            if missing:
                failures.append(f'Missing or disabled triggers: {sorted(missing)}')

            for name, sql in CHECKS.items():
                cursor.execute(sql)
                count = cursor.fetchone()[0]

                self.stdout.write(f'{name}={count}')

                if count:
                    failures.append(f'{name}: {count}')

        if failures:
            raise CommandError('; '.join(failures))

        self.stdout.write(self.style.SUCCESS('FINANCIAL_INTEGRITY=SUCCESS'))

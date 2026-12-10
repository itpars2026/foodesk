from django.db import migrations

from typing import ClassVar

FORWARD_SQL = """
LOCK TABLE
    public.food_menu,
    public.food_reservation,
    public.food_pricingperiod,
    public.food_foodprice
IN SHARE ROW EXCLUSIVE MODE;

-- Existing reservations must belong to a locked,
-- fully priced period before enforcement is enabled.

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.food_reservation AS reservation
        JOIN public.food_menu AS menu
          ON menu.id = reservation.menu_id
        WHERE NOT EXISTS (
            SELECT 1
            FROM public.food_pricingperiod AS period
            JOIN public.food_foodprice AS price
              ON price.period_id = period.id
             AND price.food_id = menu.food_id
            WHERE period.gregorian_start <= menu.date
              AND period.gregorian_end_exclusive > menu.date
              AND period.is_locked
        )
    ) THEN
        RAISE EXCEPTION
            'Existing reservations require locked monthly pricing'
            USING ERRCODE = '23514';
    END IF;
END;
$$;


CREATE OR REPLACE FUNCTION
public.food_guard_reservation_pricing_period()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    service_date date;
    service_food_id bigint;
    target_period_id bigint;
    period_locked boolean;
BEGIN
    SELECT menu.date, menu.food_id
    INTO service_date, service_food_id
    FROM public.food_menu AS menu
    WHERE menu.id = NEW.menu_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reservation menu does not exist'
            USING ERRCODE = '23503';
    END IF;

    SELECT period.id, period.is_locked
    INTO target_period_id, period_locked
    FROM public.food_pricingperiod AS period
    WHERE period.gregorian_start <= service_date
      AND period.gregorian_end_exclusive > service_date
    ORDER BY period.id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reservation requires a monthly pricing period'
            USING ERRCODE = '23514';
    END IF;

    IF NOT period_locked THEN
        RAISE EXCEPTION
            'Reservation requires a locked pricing period'
            USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.food_foodprice AS price
        WHERE price.period_id = target_period_id
          AND price.food_id = service_food_id
    ) THEN
        RAISE EXCEPTION
            'Reservation requires a monthly food price'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;
"""


REVERSE_SQL = """
CREATE OR REPLACE FUNCTION
public.food_guard_reservation_pricing_period()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    service_date date;
BEGIN
    SELECT menu.date
    INTO service_date
    FROM public.food_menu AS menu
    WHERE menu.id = NEW.menu_id
    FOR UPDATE;

    PERFORM period.id
    FROM public.food_pricingperiod AS period
    WHERE period.gregorian_start <= service_date
      AND period.gregorian_end_exclusive > service_date
    ORDER BY period.id
    FOR UPDATE;

    RETURN NEW;
END;
$$;
"""


class Migration(migrations.Migration):
    atomic = True

    dependencies: ClassVar[list] = [
        ('food', '0029_bootstrap_monthly_pricing'),
    ]

    operations: ClassVar[list] = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

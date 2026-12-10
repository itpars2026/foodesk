from django.db import migrations


FORWARD_SQL = """
CREATE FUNCTION public.food_guard_pricing_period_financial()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    period_start date;
    period_end date;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NOT (OLD.is_locked AND NOT NEW.is_locked) THEN
            RETURN NEW;
        END IF;
    END IF;

    period_start := public.food_jalali_month_boundary(
        OLD.jalali_year::integer,
        OLD.jalali_month::integer,
        0
    );

    period_end := public.food_jalali_month_boundary(
        OLD.jalali_year::integer,
        OLD.jalali_month::integer,
        1
    );

    IF EXISTS (
        SELECT 1
        FROM public.food_reservation AS reservation
        JOIN public.food_menu AS menu
          ON menu.id = reservation.menu_id
        WHERE menu.date >= period_start
          AND menu.date < period_end
    ) THEN
        RAISE EXCEPTION
            'Pricing period has reservation history'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_pricing_period_financial_guard
BEFORE UPDATE OR DELETE
ON public.food_pricingperiod
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_pricing_period_financial();


CREATE FUNCTION public.food_guard_reservation_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    RAISE EXCEPTION
        'Reservation history cannot be physically deleted'
        USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER food_reservation_delete_guard
BEFORE DELETE
ON public.food_reservation
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_delete();


CREATE FUNCTION public.food_guard_reservation_pricing_period()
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

CREATE TRIGGER food_reservation_pricing_period_guard
BEFORE INSERT
ON public.food_reservation
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_pricing_period();
"""


REVERSE_SQL = """
DROP TRIGGER food_reservation_pricing_period_guard
ON public.food_reservation;

DROP FUNCTION public.food_guard_reservation_pricing_period();

DROP TRIGGER food_reservation_delete_guard
ON public.food_reservation;

DROP FUNCTION public.food_guard_reservation_delete();

DROP TRIGGER food_pricing_period_financial_guard
ON public.food_pricingperiod;

DROP FUNCTION public.food_guard_pricing_period_financial();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0025_pricing_period_boundaries'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

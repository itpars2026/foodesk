from django.db import migrations


FORWARD_SQL = """DROP TRIGGER IF EXISTS food_holiday_cancellation_guard ON food_holiday;

CREATE OR REPLACE FUNCTION food_protect_holiday_cancellation_state()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.is_active = FALSE
           OR NEW.cancelled_by_id IS NOT NULL
           OR NEW.cancelled_at IS NOT NULL THEN
            RAISE EXCEPTION 'New holiday must be active without cancellation audit data'
                USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
    END IF;

    IF OLD.is_active = FALSE THEN
        IF NEW.is_active IS DISTINCT FROM OLD.is_active
           OR NEW.cancelled_by_id IS DISTINCT FROM OLD.cancelled_by_id
           OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
            RAISE EXCEPTION 'Cancelled holiday state is immutable'
                USING ERRCODE = '23514';
        END IF;

    ELSIF NEW.is_active = FALSE THEN
        IF EXISTS (
            SELECT 1
            FROM public.food_reservationitem
            WHERE cancelled_by_holiday_id = OLD.id
              AND is_current = TRUE
              AND is_cancelled = TRUE
        ) THEN
            RAISE EXCEPTION 'Holiday reservations must be restored before cancellation'
                USING ERRCODE = '23514';
        END IF;

        IF NEW.cancelled_by_id IS NULL OR NEW.cancelled_at IS NULL THEN
            RAISE EXCEPTION 'Holiday cancellation requires actor and timestamp'
                USING ERRCODE = '23514';
        END IF;

    ELSE
        IF NEW.cancelled_by_id IS NOT NULL
           OR NEW.cancelled_at IS NOT NULL THEN
            RAISE EXCEPTION 'Active holiday cannot contain cancellation audit data'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_holiday_cancellation_guard
BEFORE INSERT OR UPDATE ON food_holiday
FOR EACH ROW
EXECUTE FUNCTION food_protect_holiday_cancellation_state();
"""

REVERSE_SQL = """DROP TRIGGER IF EXISTS food_holiday_cancellation_guard ON food_holiday;

CREATE OR REPLACE FUNCTION food_protect_holiday_cancellation_state()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF OLD.is_active = FALSE THEN
        IF NEW.is_active IS DISTINCT FROM OLD.is_active
           OR NEW.cancelled_by_id IS DISTINCT FROM OLD.cancelled_by_id
           OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
            RAISE EXCEPTION 'Cancelled holiday state is immutable'
                USING ERRCODE = '23514';
        END IF;

    ELSIF NEW.is_active = FALSE THEN
        IF NEW.cancelled_by_id IS NULL OR NEW.cancelled_at IS NULL THEN
            RAISE EXCEPTION 'Holiday cancellation requires actor and timestamp'
                USING ERRCODE = '23514';
        END IF;

    ELSE
        IF NEW.cancelled_by_id IS NOT NULL
           OR NEW.cancelled_at IS NOT NULL THEN
            RAISE EXCEPTION 'Active holiday cannot contain cancellation audit data'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_holiday_cancellation_guard
BEFORE UPDATE ON food_holiday
FOR EACH ROW
EXECUTE FUNCTION food_protect_holiday_cancellation_state();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0020_unique_active_holiday_date'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

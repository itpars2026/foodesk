from django.db import migrations


CREATE_GUARD = """
CREATE FUNCTION food_protect_holiday_cancellation_state()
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

DROP_GUARD = """
DROP TRIGGER IF EXISTS food_holiday_cancellation_guard ON food_holiday;
DROP FUNCTION IF EXISTS food_protect_holiday_cancellation_state();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0018_protect_holiday_deletion'),
    ]

    operations = [
        migrations.RunSQL(
            sql=CREATE_GUARD,
            reverse_sql=DROP_GUARD,
        ),
    ]

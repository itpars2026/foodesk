from django.db import migrations


CREATE_TRIGGER = """
CREATE OR REPLACE FUNCTION food_protect_holiday_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.date IS DISTINCT FROM OLD.date THEN
        RAISE EXCEPTION 'Holiday date is immutable'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.created_by_id IS DISTINCT FROM OLD.created_by_id THEN
        RAISE EXCEPTION 'Holiday creator is immutable'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_holiday_identity_guard
BEFORE UPDATE ON food_holiday
FOR EACH ROW
EXECUTE FUNCTION food_protect_holiday_identity();
"""

DROP_TRIGGER = """
DROP TRIGGER IF EXISTS food_holiday_identity_guard ON food_holiday;
DROP FUNCTION IF EXISTS food_protect_holiday_identity();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0014_holiday_created_by'),
    ]

    operations = [
        migrations.RunSQL(
            sql=CREATE_TRIGGER,
            reverse_sql=DROP_TRIGGER,
        ),
    ]

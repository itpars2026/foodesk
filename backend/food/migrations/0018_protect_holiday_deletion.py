from django.db import migrations


CREATE_GUARD = """
CREATE FUNCTION food_prevent_holiday_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Holiday records cannot be physically deleted'
        USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER food_holiday_delete_guard
BEFORE DELETE ON food_holiday
FOR EACH ROW
EXECUTE FUNCTION food_prevent_holiday_delete();
"""

DROP_GUARD = """
DROP TRIGGER IF EXISTS food_holiday_delete_guard ON food_holiday;
DROP FUNCTION IF EXISTS food_prevent_holiday_delete();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0017_reservation_holiday_cancellation'),
    ]

    operations = [
        migrations.RunSQL(
            sql=CREATE_GUARD,
            reverse_sql=DROP_GUARD,
        ),
    ]

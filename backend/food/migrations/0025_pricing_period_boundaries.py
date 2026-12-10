from django.db import migrations, models


FORWARD_SQL = """
CREATE FUNCTION public.food_jalali_month_boundary(
    input_year integer,
    input_month integer,
    boundary_offset integer
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
DECLARE
    jy integer;
    jm integer;
    cycles integer;
    remainder integer;
    month_days integer;
    day_offset integer;
BEGIN
    IF input_year NOT BETWEEN 1 AND 9376
       OR input_month NOT BETWEEN 1 AND 12
       OR boundary_offset NOT IN (0, 1)
    THEN
        RAISE EXCEPTION
            'Invalid Jalali pricing period boundary'
            USING ERRCODE = '23514';
    END IF;

    jm := input_month + boundary_offset;
    jy := input_year;

    IF jm = 13 THEN
        jy := jy + 1;
        jm := 1;
    END IF;

    jy := jy - 979;

    -- Python // uses floor division, including negative values.
    cycles := floor(jy::numeric / 33)::integer;
    remainder := jy - cycles * 33;

    IF jm <= 7 THEN
        month_days := (jm - 1) * 31;
    ELSE
        month_days := 186 + (jm - 7) * 30;
    END IF;

    -- Calendar contract derived from the installed
    -- jdatetime 6.1.1 / jalali_core conversion algorithm.
    day_offset :=
        365 * jy
        + cycles * 8
        + (remainder + 3) / 4
        + month_days
        + 79;

    RETURN DATE '1600-01-01' + day_offset;
END;
$$;
"""


REVERSE_SQL = """
DROP FUNCTION public.food_jalali_month_boundary(
    integer,
    integer,
    integer
);
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0024_protect_reservation_identity'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
        migrations.RemoveConstraint(
            model_name='pricingperiod',
            name='pricing_period_valid_year',
        ),
        migrations.AddConstraint(
            model_name='pricingperiod',
            constraint=models.CheckConstraint(
                condition=models.Q(
                    jalali_year__gte=1,
                    jalali_year__lte=9376,
                ),
                name='pricing_period_valid_year',
            ),
        ),
        migrations.AddField(
            model_name='pricingperiod',
            name='gregorian_start',
            field=models.GeneratedField(
                expression=models.Func(
                    models.F('jalali_year'),
                    models.F('jalali_month'),
                    models.Value(0),
                    function='public.food_jalali_month_boundary',
                    output_field=models.DateField(),
                ),
                output_field=models.DateField(),
                db_persist=True,
            ),
        ),
        migrations.AddField(
            model_name='pricingperiod',
            name='gregorian_end_exclusive',
            field=models.GeneratedField(
                expression=models.Func(
                    models.F('jalali_year'),
                    models.F('jalali_month'),
                    models.Value(1),
                    function='public.food_jalali_month_boundary',
                    output_field=models.DateField(),
                ),
                output_field=models.DateField(),
                db_persist=True,
            ),
        ),
        # Django's schema editor omits NOT NULL for GeneratedField.
        migrations.RunSQL(
            sql="""
                ALTER TABLE public.food_pricingperiod
                    ALTER COLUMN gregorian_start SET NOT NULL,
                    ALTER COLUMN gregorian_end_exclusive SET NOT NULL;
            """,
            reverse_sql="""
                ALTER TABLE public.food_pricingperiod
                    ALTER COLUMN gregorian_start DROP NOT NULL,
                    ALTER COLUMN gregorian_end_exclusive DROP NOT NULL;
            """,
        ),
    ]

from django.db import migrations


FORWARD_SQL = """
CREATE FUNCTION food_guard_monthly_price()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    affected_periods bigint[];
BEGIN
    IF TG_OP = 'INSERT' THEN
        affected_periods := ARRAY[NEW.period_id];
    ELSIF TG_OP = 'DELETE' THEN
        affected_periods := ARRAY[OLD.period_id];
    ELSE
        affected_periods := ARRAY[OLD.period_id, NEW.period_id];
    END IF;

    PERFORM id
    FROM food_pricingperiod
    WHERE id = ANY(affected_periods)
    ORDER BY id
    FOR UPDATE;

    IF EXISTS (
        SELECT 1
        FROM food_pricingperiod
        WHERE id = ANY(affected_periods)
          AND is_locked
    ) THEN
        RAISE EXCEPTION
            'Monthly pricing period is locked'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_monthly_food_price_guard
BEFORE INSERT OR UPDATE OR DELETE
ON food_foodprice
FOR EACH ROW
EXECUTE FUNCTION food_guard_monthly_price();

CREATE TRIGGER food_monthly_side_price_guard
BEFORE INSERT OR UPDATE OR DELETE
ON food_sideprice
FOR EACH ROW
EXECUTE FUNCTION food_guard_monthly_price();

CREATE TRIGGER food_monthly_drink_price_guard
BEFORE INSERT OR UPDATE OR DELETE
ON food_drinkprice
FOR EACH ROW
EXECUTE FUNCTION food_guard_monthly_price();

CREATE FUNCTION food_guard_pricing_period_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.is_locked THEN
            RAISE EXCEPTION
                'Locked pricing periods cannot be deleted'
                USING ERRCODE = '23514';
        END IF;

        RETURN OLD;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.jalali_year IS DISTINCT FROM OLD.jalali_year
       OR NEW.jalali_month IS DISTINCT FROM OLD.jalali_month
    THEN
        RAISE EXCEPTION
            'Pricing period identity is immutable'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_pricing_period_identity_guard
BEFORE UPDATE OR DELETE
ON food_pricingperiod
FOR EACH ROW
EXECUTE FUNCTION food_guard_pricing_period_identity();

CREATE FUNCTION food_guard_pricing_audit_log()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Pricing audit records are immutable'
        USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER food_pricing_audit_log_guard
BEFORE UPDATE OR DELETE
ON food_pricingauditlog
FOR EACH ROW
EXECUTE FUNCTION food_guard_pricing_audit_log();
"""


REVERSE_SQL = """
DROP TRIGGER food_pricing_audit_log_guard
ON food_pricingauditlog;

DROP FUNCTION food_guard_pricing_audit_log();

DROP TRIGGER food_pricing_period_identity_guard
ON food_pricingperiod;

DROP FUNCTION food_guard_pricing_period_identity();

DROP TRIGGER food_monthly_drink_price_guard
ON food_drinkprice;

DROP TRIGGER food_monthly_side_price_guard
ON food_sideprice;

DROP TRIGGER food_monthly_food_price_guard
ON food_foodprice;

DROP FUNCTION food_guard_monthly_price();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0022_monthly_pricing_models'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

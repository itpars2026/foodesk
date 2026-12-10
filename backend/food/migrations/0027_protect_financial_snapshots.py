from django.db import migrations, models


FORWARD_SQL = """
CREATE FUNCTION public.food_guard_reservation_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION
            'Reservation snapshot cannot be physically deleted'
            USING ERRCODE = '23514';
    END IF;

    IF (
        to_jsonb(NEW)
        - 'is_current'
        - 'is_sealed'
        - 'datetime_modified'
    ) IS DISTINCT FROM (
        to_jsonb(OLD)
        - 'is_current'
        - 'is_sealed'
        - 'datetime_modified'
    ) THEN
        RAISE EXCEPTION
            'Reservation snapshot financial data is immutable'
            USING ERRCODE = '23514';
    END IF;

    IF OLD.is_sealed AND NOT NEW.is_sealed THEN
        RAISE EXCEPTION
            'Sealed reservation snapshot cannot be reopened'
            USING ERRCODE = '23514';
    END IF;

    IF NOT OLD.is_current AND NEW.is_current THEN
        RAISE EXCEPTION
            'Historical reservation snapshot cannot be reactivated'
            USING ERRCODE = '23514';
    END IF;

    IF OLD.datetime_modified IS DISTINCT FROM NEW.datetime_modified
       AND OLD.is_current = NEW.is_current
       AND OLD.is_sealed = NEW.is_sealed
    THEN
        RAISE EXCEPTION
            'Reservation snapshot timestamp cannot be rewritten'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.datetime_modified < OLD.datetime_modified THEN
        RAISE EXCEPTION
            'Reservation snapshot timestamp cannot move backwards'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_reservation_snapshot_guard
BEFORE UPDATE OR DELETE
ON public.food_reservationitem
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_snapshot();


CREATE FUNCTION public.food_guard_reservation_snapshot_child()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    parent_sealed boolean;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION
            'Reservation snapshot child data is immutable'
            USING ERRCODE = '23514';
    END IF;

    SELECT item.is_sealed
    INTO parent_sealed
    FROM public.food_reservationitem AS item
    WHERE item.id = NEW.reservation_item_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reservation snapshot parent does not exist'
            USING ERRCODE = '23503';
    END IF;

    IF parent_sealed THEN
        RAISE EXCEPTION
            'Cannot append items to sealed reservation snapshot'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_reservation_side_snapshot_guard
BEFORE INSERT OR UPDATE OR DELETE
ON public.food_reservationsideitem
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_snapshot_child();

CREATE TRIGGER food_reservation_drink_snapshot_guard
BEFORE INSERT OR UPDATE OR DELETE
ON public.food_reservationdrinkitem
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_snapshot_child();


CREATE FUNCTION public.food_require_sealed_reservation_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.food_reservationitem AS item
        WHERE item.id = NEW.id
          AND NOT item.is_sealed
    ) THEN
        RAISE EXCEPTION
            'Reservation snapshot must be sealed before commit'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER food_reservation_snapshot_seal_required
AFTER INSERT OR UPDATE
ON public.food_reservationitem
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.food_require_sealed_reservation_snapshot();
"""


REVERSE_SQL = """
DROP TRIGGER food_reservation_snapshot_seal_required
ON public.food_reservationitem;

DROP FUNCTION public.food_require_sealed_reservation_snapshot();

DROP TRIGGER food_reservation_drink_snapshot_guard
ON public.food_reservationdrinkitem;

DROP TRIGGER food_reservation_side_snapshot_guard
ON public.food_reservationsideitem;

DROP FUNCTION public.food_guard_reservation_snapshot_child();

DROP TRIGGER food_reservation_snapshot_guard
ON public.food_reservationitem;

DROP FUNCTION public.food_guard_reservation_snapshot();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0026_protect_financial_lock'),
    ]

    operations = [
        migrations.AddField(
            model_name='reservationitem',
            name='is_sealed',
            field=models.BooleanField(
                default=True,
                editable=False,
            ),
        ),
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

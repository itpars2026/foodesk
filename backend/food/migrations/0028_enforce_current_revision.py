from django.db import migrations


FORWARD_SQL = """
-- Prevent concurrent writes while validating existing records
-- and installing the new invariant.

LOCK TABLE
    public.food_reservation,
    public.food_reservationitem
IN SHARE ROW EXCLUSIVE MODE;


DO $$
DECLARE
    invalid_count bigint;
BEGIN
    SELECT count(*)
    INTO invalid_count
    FROM public.food_reservation AS reservation
    LEFT JOIN public.food_reservationitem AS item
        ON item.reservation_id = reservation.id
        AND item.is_current
    WHERE item.id IS NULL
       OR reservation.status NOT IN ('res', 'can')
       OR item.is_cancelled IS DISTINCT FROM
          (reservation.status = 'can')
       OR NOT item.is_sealed;

    IF invalid_count > 0 THEN
        RAISE EXCEPTION
            'Current revision migration blocked: % invalid reservations',
            invalid_count
            USING ERRCODE = '23514';
    END IF;
END;
$$;


CREATE FUNCTION public.food_lock_revision_reservation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    PERFORM reservation.id
    FROM public.food_reservation AS reservation
    WHERE reservation.id = NEW.reservation_id
    FOR NO KEY UPDATE;

    RETURN NEW;
END;
$$;


CREATE FUNCTION public.food_require_current_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    target_reservation_id bigint;
    reservation_status varchar(3);
    revision_id bigint;
    revision_cancelled boolean;
BEGIN
    IF TG_TABLE_NAME = 'food_reservation' THEN
        target_reservation_id := NEW.id;
    ELSE
        target_reservation_id := NEW.reservation_id;
    END IF;

    SELECT reservation.status
    INTO reservation_status
    FROM public.food_reservation AS reservation
    WHERE reservation.id = target_reservation_id
    FOR NO KEY UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reservation does not exist'
            USING ERRCODE = '23503';
    END IF;

    IF reservation_status NOT IN ('res', 'can') THEN
        RAISE EXCEPTION
            'Invalid reservation status'
            USING ERRCODE = '23514';
    END IF;

    SELECT item.id, item.is_cancelled
    INTO revision_id, revision_cancelled
    FROM public.food_reservationitem AS item
    WHERE item.reservation_id = target_reservation_id
      AND item.is_current;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Reservation must have a current revision'
            USING ERRCODE = '23514';
    END IF;

    IF revision_cancelled IS DISTINCT FROM
       (reservation_status = 'can') THEN
        RAISE EXCEPTION
            'Reservation status does not match current revision'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;


CREATE TRIGGER food_revision_reservation_lock
BEFORE INSERT OR UPDATE OF is_current
ON public.food_reservationitem
FOR EACH ROW
EXECUTE FUNCTION public.food_lock_revision_reservation();


CREATE CONSTRAINT TRIGGER food_reservation_current_revision_required
AFTER INSERT OR UPDATE OF status
ON public.food_reservation
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.food_require_current_revision();


CREATE CONSTRAINT TRIGGER food_revision_current_state_required
AFTER INSERT OR UPDATE OF is_current
ON public.food_reservationitem
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.food_require_current_revision();
"""


REVERSE_SQL = """
DROP TRIGGER food_revision_current_state_required
ON public.food_reservationitem;

DROP TRIGGER food_reservation_current_revision_required
ON public.food_reservation;

DROP TRIGGER food_revision_reservation_lock
ON public.food_reservationitem;

DROP FUNCTION public.food_require_current_revision();

DROP FUNCTION public.food_lock_revision_reservation();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0027_protect_financial_snapshots'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

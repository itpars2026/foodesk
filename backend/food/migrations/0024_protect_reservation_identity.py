from django.db import migrations


FORWARD_SQL = """
CREATE FUNCTION public.food_guard_reserved_menu_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF (
        NEW.date IS DISTINCT FROM OLD.date
        OR NEW.food_id IS DISTINCT FROM OLD.food_id
        OR NEW.category_id IS DISTINCT FROM OLD.category_id
        OR NEW.id IS DISTINCT FROM OLD.id
    ) AND EXISTS (
        SELECT 1
        FROM public.food_reservation
        WHERE menu_id = OLD.id
    ) THEN
        RAISE EXCEPTION
            'Menu identity cannot change after reservation'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_reserved_menu_identity_guard
BEFORE UPDATE
ON public.food_menu
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reserved_menu_identity();


CREATE FUNCTION public.food_guard_reservation_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        PERFORM id
        FROM public.food_menu
        WHERE id = NEW.menu_id
        FOR UPDATE;

        RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.menu_id IS DISTINCT FROM OLD.menu_id
    THEN
        RAISE EXCEPTION
            'Reservation identity is immutable'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER food_reservation_identity_guard
BEFORE INSERT OR UPDATE
ON public.food_reservation
FOR EACH ROW
EXECUTE FUNCTION public.food_guard_reservation_identity();
"""


REVERSE_SQL = """
DROP TRIGGER food_reservation_identity_guard
ON public.food_reservation;

DROP FUNCTION public.food_guard_reservation_identity();

DROP TRIGGER food_reserved_menu_identity_guard
ON public.food_menu;

DROP FUNCTION public.food_guard_reserved_menu_identity();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('food', '0023_protect_monthly_pricing'),
    ]

    operations = [
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

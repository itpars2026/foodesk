from django.db import migrations, models


FORWARD_SQL = """
CREATE FUNCTION core_guard_user_auth_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.auth_version := GREATEST(
        OLD.auth_version,
        NEW.auth_version
    );

    IF OLD.is_active AND NOT NEW.is_active THEN
        NEW.auth_version := GREATEST(
            NEW.auth_version,
            OLD.auth_version + 1
        );
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER core_user_auth_version_guard
BEFORE UPDATE ON core_customuser
FOR EACH ROW
EXECUTE FUNCTION core_guard_user_auth_version();
"""


REVERSE_SQL = """
DROP TRIGGER IF EXISTS core_user_auth_version_guard
ON core_customuser;

DROP FUNCTION IF EXISTS core_guard_user_auth_version();
"""


class Migration(migrations.Migration):
    dependencies = [
        ('core', '0016_custom_user_manager'),
    ]

    operations = [
        migrations.AddField(
            model_name='customuser',
            name='auth_version',
            field=models.PositiveBigIntegerField(
                default=0,
                editable=False,
            ),
        ),
        migrations.RunSQL(
            sql=FORWARD_SQL,
            reverse_sql=REVERSE_SQL,
        ),
    ]

from django.db import migrations


PERMISSIONS = (
    'view_monthly_pricing',
    'manage_monthly_pricing',
    'lock_monthly_pricing',
)


def grant_monthly_pricing_permissions(apps, schema_editor):
    Group = apps.get_model('auth', 'Group')
    Permission = apps.get_model('auth', 'Permission')

    alias = schema_editor.connection.alias

    group, _ = Group.objects.using(alias).get_or_create(
        name='hrFood',
    )

    permissions = Permission.objects.using(alias).filter(
        content_type__app_label='food',
        content_type__model='pricingperiod',
        codename__in=PERMISSIONS,
    )

    group.permissions.add(*permissions)


class Migration(migrations.Migration):
    dependencies = [
        ('core', '0017_customuser_auth_version'),
        ('food', '0022_monthly_pricing_models'),
    ]

    operations = [
        migrations.RunPython(
            grant_monthly_pricing_permissions,
            migrations.RunPython.noop,
        ),
    ]

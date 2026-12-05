from typing import ClassVar

from django.db import migrations
from django.db.models import Q, Value
from django.db.models.functions import Replace


def fix_holiday_notification_text(apps, schema_editor):
    notification = apps.get_model('core', 'Notification')
    alias = schema_editor.connection.alias

    notification.objects.using(alias).filter(
        Q(event_key__startswith='holiday:') | Q(event_key__startswith='holiday-cancelled:'),
        source='system',
        message__contains=r'\n',
    ).update(
        message=Replace(
            'message',
            Value(r'\n'),
            Value(' '),
        ),
    )


class Migration(migrations.Migration):
    dependencies: ClassVar[list] = [
        ('core', '0014_alter_sitesettings_site_name'),
    ]

    operations: ClassVar[list] = [
        migrations.RunPython(
            fix_holiday_notification_text,
            migrations.RunPython.noop,
        ),
    ]

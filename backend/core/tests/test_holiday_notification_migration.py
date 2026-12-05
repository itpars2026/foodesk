from django.apps import apps
from django.db import connection
from django.test import TestCase
from django.utils import timezone

from importlib import import_module

from core.models import CustomUser, Notification, NotificationRecipient

migration = import_module('core.migrations.0015_fix_holiday_notification_text')


class HolidayNotificationMigrationTests(TestCase):
    def test_only_holiday_system_messages_are_normalized(self):
        user = CustomUser.objects.create_user(
            username='migration-test-user',
            password='test-password',
        )

        cases = (
            ('holiday:101', 'system', True, True),
            ('holiday-cancelled:102', 'system', False, True),
            ('other:103', 'system', True, False),
            ('holiday:104', 'manual', True, False),
        )

        snapshots = []

        for event_key, source, active, should_change in cases:
            notification = Notification.objects.create(
                event_key=event_key,
                title='Test notification',
                message=r'First sentence.\nSecond sentence.',
                source=source,
                is_active=active,
                send_to_all=True,
            )

            recipient = NotificationRecipient.objects.create(
                notification=notification,
                user=user,
                read_at=timezone.now(),
            )

            snapshots.append(
                (
                    notification,
                    recipient,
                    should_change,
                )
            )

        with connection.schema_editor(atomic=False) as schema_editor:
            migration.fix_holiday_notification_text(
                apps,
                schema_editor,
            )

            # Repeated execution must remain safe.
            migration.fix_holiday_notification_text(
                apps,
                schema_editor,
            )

        for original, recipient, should_change in snapshots:
            current = Notification.objects.get(pk=original.pk)

            expected = original.message.replace(r'\n', ' ') if should_change else original.message

            self.assertEqual(current.message, expected)
            self.assertEqual(current.title, original.title)
            self.assertEqual(current.source, original.source)
            self.assertEqual(current.is_active, original.is_active)
            self.assertEqual(current.starts_at, original.starts_at)
            self.assertEqual(current.datetime_modified, original.datetime_modified)

            self.assertEqual(
                NotificationRecipient.objects.get(pk=recipient.pk).read_at,
                recipient.read_at,
            )

        self.assertEqual(Notification.objects.count(), 4)
        self.assertEqual(NotificationRecipient.objects.count(), 4)

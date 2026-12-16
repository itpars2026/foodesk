from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.db import transaction
from django.test import TestCase
from django.utils import timezone

from core.models import CustomUser, Notification, NotificationRecipient, Profile
from core.notifications.manual import (
    deactivate_notification,
    publish_manual_notification,
)
from core.notifications.system import (
    deactivate_system_notification,
    publish_system_notification,
)
from core.roles import EMPLOYEE_ROLE, ROLE_NAMES


class SystemNotificationRegressionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = CustomUser.objects.create_user(
            username='refactor_notification_user',
            password='test-password',
        )
        cls.inactive = CustomUser.objects.create_user(
            username='refactor_notification_inactive',
            password='test-password',
            is_active=False,
        )

    def publish(self, **overrides):
        payload = {
            'event_key': 'test:refactor',
            'title': 'Test notification',
            'message': 'Test message',
        }
        payload.update(overrides)
        return publish_system_notification(**payload)

    def test_repeated_publication_is_idempotent(self):
        first = self.publish()
        second = self.publish()

        self.assertEqual(first.pk, second.pk)
        self.assertEqual(
            Notification.objects.filter(
                event_key='test:refactor',
            ).count(),
            1,
        )
        self.assertEqual(first.recipients.count(), 1)

    def test_unchanged_publication_preserves_read_status(self):
        notification = self.publish()
        recipient = notification.recipients.get(user=self.user)

        read_at = timezone.now()
        recipient.read_at = read_at
        recipient.save(update_fields=['read_at'])

        self.publish()

        recipient.refresh_from_db()
        self.assertEqual(recipient.read_at, read_at)

    def test_changed_publication_resets_read_status(self):
        notification = self.publish()
        recipient = notification.recipients.get(user=self.user)

        recipient.read_at = timezone.now()
        recipient.save(update_fields=['read_at'])

        self.publish(message='Updated message')

        recipient.refresh_from_db()
        notification.refresh_from_db()

        self.assertIsNone(recipient.read_at)
        self.assertEqual(notification.message, 'Updated message')

    def test_publication_excludes_inactive_users(self):
        notification = self.publish()

        self.assertFalse(
            notification.recipients.filter(
                user=self.inactive,
            ).exists()
        )

    def test_group_targeted_publication(self):
        group = Group.objects.get(name=EMPLOYEE_ROLE)
        self.user.groups.add(group)

        notification = self.publish(
            send_to_all=False,
            group_names=(EMPLOYEE_ROLE,),
        )

        self.assertEqual(
            set(
                notification.recipients.values_list(
                    'user_id',
                    flat=True,
                )
            ),
            {self.user.pk},
        )

    def test_deactivation_preserves_recipients(self):
        notification = self.publish()

        deactivate_system_notification('test:refactor')

        notification.refresh_from_db()

        self.assertFalse(notification.is_active)
        self.assertEqual(notification.recipients.count(), 1)

    def test_reactivation_reuses_notification(self):
        notification = self.publish()

        deactivate_system_notification('test:refactor')

        reactivated = self.publish()

        self.assertEqual(notification.pk, reactivated.pk)
        self.assertTrue(reactivated.is_active)
        self.assertEqual(reactivated.recipients.count(), 1)

    def test_system_key_cannot_replace_manual_notification(self):
        notification = Notification.objects.create(
            event_key='test:refactor',
            title='Manual notification',
            message='Original message',
            source=Notification.NotificationSource.MANUAL,
        )

        with self.assertRaises(ValidationError):
            self.publish()

        notification.refresh_from_db()

        self.assertEqual(notification.message, 'Original message')
        self.assertEqual(
            notification.source,
            Notification.NotificationSource.MANUAL,
        )

    def test_manual_operations_reject_system_notifications(self):
        notification = self.publish()

        with self.assertRaises(ValidationError):
            publish_manual_notification(notification.pk)

        with self.assertRaises(ValidationError):
            deactivate_notification(notification.pk)

        notification.refresh_from_db()
        self.assertTrue(notification.is_active)

    def test_transaction_rollback_removes_notification(self):
        with self.assertRaises(RuntimeError), transaction.atomic():
            self.publish()
            raise RuntimeError('Rollback test')

        self.assertFalse(
            Notification.objects.filter(
                event_key='test:refactor',
            ).exists()
        )
        self.assertEqual(NotificationRecipient.objects.count(), 0)


class CoreSignalRegistrationTests(TestCase):
    def test_user_profile_is_created_and_synchronized(self):
        user = CustomUser.objects.create_user(
            username='signal_profile_old',
            password='test-password',
        )

        self.assertEqual(
            Profile.objects.get(user=user).personnel_number,
            'signal_profile_old',
        )

        user.username = 'signal_profile_new'
        user.save(update_fields=['username'])

        self.assertEqual(
            Profile.objects.get(user=user).personnel_number,
            'signal_profile_new',
        )
        self.assertEqual(
            Profile.objects.filter(user=user).count(),
            1,
        )

    def test_system_roles_are_provisioned(self):
        self.assertEqual(
            set(
                Group.objects.filter(
                    name__in=ROLE_NAMES,
                ).values_list('name', flat=True)
            ),
            set(ROLE_NAMES),
        )

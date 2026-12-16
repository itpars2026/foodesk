from django.db.models import Q
from django.test import TestCase
from django.utils import timezone

from datetime import timedelta

from core.models import (
    CustomUser,
    MonthlySubsidyPreference,
    Notification,
    NotificationRecipient,
)
from core.querysets import (
    MonthlySubsidyPreferenceQuerySet,
    NotificationRecipientQuerySet,
)


class NotificationRecipientQuerySetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = CustomUser.objects.create_user(
            username='notification-queryset-owner',
        )

        cls.other = CustomUser.objects.create_user(
            username='notification-queryset-other',
        )

        cls.now = timezone.now()

        cls.visible = cls.create_recipient(
            'Visible',
            starts_at=cls.now - timedelta(hours=1),
        )

        cls.read_recipient = cls.create_recipient(
            'Read',
            starts_at=cls.now - timedelta(hours=1),
            read_at=cls.now,
        )

        cls.expired = cls.create_recipient(
            'Expired',
            starts_at=cls.now - timedelta(hours=2),
            expires_at=cls.now - timedelta(hours=1),
        )

        cls.exact_expiry = cls.create_recipient(
            'Exact expiry',
            starts_at=cls.now - timedelta(hours=1),
            expires_at=cls.now,
        )

        cls.future = cls.create_recipient(
            'Future',
            starts_at=cls.now + timedelta(hours=1),
        )

        cls.exact_start = cls.create_recipient(
            'Exact start',
            starts_at=cls.now,
        )

        cls.inactive = cls.create_recipient(
            'Inactive',
            starts_at=cls.now - timedelta(hours=1),
            is_active=False,
        )

        cls.other_recipient = NotificationRecipient.objects.create(
            user=cls.other,
            notification=cls.visible.notification,
        )

    @classmethod
    def create_recipient(
        cls,
        title,
        *,
        starts_at,
        expires_at=None,
        is_active=True,
        read_at=None,
    ):
        notification = Notification.objects.create(
            title=title,
            message='QuerySet regression test',
            starts_at=starts_at,
            expires_at=expires_at,
            is_active=is_active,
        )

        return NotificationRecipient.objects.create(
            notification=notification,
            user=cls.owner,
            read_at=read_at,
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            NotificationRecipient.objects.all(),
            NotificationRecipientQuerySet,
        )

    def test_default_manager_preserves_all_records(self):
        self.assertEqual(
            NotificationRecipient.objects.count(),
            NotificationRecipient._base_manager.count(),
        )

        self.assertTrue(
            NotificationRecipient.objects.filter(
                pk=self.expired.pk,
            ).exists()
        )

    def test_owner_filter_excludes_other_users(self):
        queryset = NotificationRecipient.objects.for_user(self.owner)

        self.assertFalse(queryset.filter(pk=self.other_recipient.pk).exists())

        self.assertEqual(queryset.count(), 7)

    def test_unread_filter(self):
        queryset = NotificationRecipient.objects.for_user(self.owner).unread()

        self.assertEqual(queryset.count(), 6)

    def test_read_filter(self):
        self.assertEqual(
            NotificationRecipient.objects.for_user(self.owner).read().get(),
            self.read_recipient,
        )

    def test_visible_notifications(self):
        queryset = NotificationRecipient.objects.for_user(self.owner).visible_at(self.now)

        self.assertSetEqual(
            set(queryset.values_list('pk', flat=True)),
            {
                self.visible.pk,
                self.read_recipient.pk,
                self.exact_start.pk,
            },
        )

    def test_expiry_boundary_is_exclusive(self):
        queryset = NotificationRecipient.objects.visible_at(self.now)

        self.assertFalse(queryset.filter(pk=self.exact_expiry.pk).exists())

    def test_start_boundary_is_inclusive(self):
        queryset = NotificationRecipient.objects.visible_at(self.now)

        self.assertTrue(queryset.filter(pk=self.exact_start.pk).exists())

    def test_visible_unread_filters_are_chainable(self):
        queryset = NotificationRecipient.objects.for_user(self.owner).visible_at(self.now).unread()

        self.assertSetEqual(
            set(queryset.values_list('pk', flat=True)),
            {
                self.visible.pk,
                self.exact_start.pk,
            },
        )

    def test_visibility_matches_original_filter(self):
        original = NotificationRecipient.objects.filter(
            user=self.owner,
            notification__is_active=True,
            notification__starts_at__lte=self.now,
        ).filter(Q(notification__expires_at__isnull=True) | Q(notification__expires_at__gt=self.now))

        updated = NotificationRecipient.objects.for_user(self.owner).visible_at(self.now)

        self.assertSetEqual(
            set(original.values_list('pk', flat=True)),
            set(updated.values_list('pk', flat=True)),
        )

    def test_queryset_is_lazy(self):
        with self.assertNumQueries(0):
            queryset = NotificationRecipient.objects.for_user(self.owner).visible_at(self.now).unread()

        with self.assertNumQueries(1):
            self.assertEqual(len(list(queryset)), 2)


class MonthlySubsidyPreferenceQuerySetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = CustomUser.objects.create_user(
            username='subsidy-queryset-owner',
        )

        cls.other = CustomUser.objects.create_user(
            username='subsidy-queryset-other',
        )

        cls.profile = cls.owner.profile
        cls.other_profile = cls.other.profile

        cls.first = MonthlySubsidyPreference.objects.create(
            profile=cls.profile,
            jalali_year=1405,
            jalali_month=8,
            receive_subsidy=True,
        )

        cls.second = MonthlySubsidyPreference.objects.create(
            profile=cls.profile,
            jalali_year=1405,
            jalali_month=9,
            receive_subsidy=False,
        )

        cls.other_preference = MonthlySubsidyPreference.objects.create(
            profile=cls.other_profile,
            jalali_year=1405,
            jalali_month=9,
            receive_subsidy=True,
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            MonthlySubsidyPreference.objects.all(),
            MonthlySubsidyPreferenceQuerySet,
        )

    def test_default_manager_preserves_all_records(self):
        self.assertEqual(
            MonthlySubsidyPreference.objects.count(),
            MonthlySubsidyPreference._base_manager.count(),
        )

    def test_for_profile(self):
        queryset = MonthlySubsidyPreference.objects.for_profile(self.profile)

        self.assertSetEqual(
            set(queryset.values_list('pk', flat=True)),
            {self.first.pk, self.second.pk},
        )

    def test_for_month(self):
        queryset = MonthlySubsidyPreference.objects.for_month(1405, 9)

        self.assertSetEqual(
            set(queryset.values_list('pk', flat=True)),
            {self.second.pk, self.other_preference.pk},
        )

    def test_profile_and_month_are_chainable(self):
        self.assertEqual(
            MonthlySubsidyPreference.objects.for_profile(self.profile).for_month(1405, 9).get(),
            self.second,
        )

    def test_explicit_false_preference_is_preserved(self):
        value = (
            MonthlySubsidyPreference.objects.for_profile(self.profile)
            .for_month(1405, 9)
            .values_list('receive_subsidy', flat=True)
            .first()
        )

        self.assertIs(value, False)

    def test_missing_preference_does_not_create_record(self):
        before = MonthlySubsidyPreference.objects.count()

        self.assertIsNone(MonthlySubsidyPreference.objects.for_profile(self.profile).for_month(1405, 10).first())

        self.assertEqual(
            MonthlySubsidyPreference.objects.count(),
            before,
        )

    def test_reverse_related_manager(self):
        self.assertEqual(
            self.profile.subsidy_preferences.for_month(1405, 9).get(),
            self.second,
        )

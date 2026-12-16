from django.contrib.auth.models import Group, UserManager
from django.test import TestCase

from core.managers import CustomUserManager, SiteSettingsManager
from core.models import CustomUser, SiteSettings


class CustomUserManagerTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.active_user = CustomUser.objects.create_user(
            username='manager-active',
            password='test-password',
        )
        cls.inactive_user = CustomUser.objects.create_user(
            username='manager-inactive',
            password='test-password',
            is_active=False,
        )
        cls.superuser = CustomUser.objects.create_superuser(
            username='manager-superuser',
            password='test-password',
        )

        cls.first_group = Group.objects.create(name='Manager test one')
        cls.second_group = Group.objects.create(name='Manager test two')

        cls.active_user.groups.add(
            cls.first_group,
            cls.second_group,
        )

    def test_preserves_django_user_manager(self):
        self.assertIsInstance(
            CustomUser.objects,
            UserManager,
        )
        self.assertIsInstance(
            CustomUser.objects,
            CustomUserManager,
        )

    def test_create_user_preserves_password_hashing(self):
        self.assertTrue(self.active_user.check_password('test-password'))
        self.assertFalse(self.active_user.is_staff)
        self.assertFalse(self.active_user.is_superuser)

    def test_create_superuser_preserves_permissions(self):
        self.assertTrue(self.superuser.is_staff)
        self.assertTrue(self.superuser.is_superuser)
        self.assertTrue(self.superuser.check_password('test-password'))

    def test_natural_key_lookup(self):
        self.assertEqual(
            CustomUser.objects.get_by_natural_key(self.active_user.username),
            self.active_user,
        )

    def test_default_manager_preserves_inactive_users(self):
        self.assertTrue(CustomUser.objects.filter(pk=self.inactive_user.pk).exists())
        self.assertTrue(CustomUser._base_manager.filter(pk=self.inactive_user.pk).exists())

    def test_active_and_inactive_filters(self):
        ids = (
            self.active_user.pk,
            self.inactive_user.pk,
        )

        queryset = CustomUser.objects.filter(pk__in=ids)

        self.assertEqual(
            queryset.active().get(),
            self.active_user,
        )
        self.assertEqual(
            queryset.inactive().get(),
            self.inactive_user,
        )

    def test_having_profile_matches_original_filter(self):
        self.assertEqual(
            str(CustomUser.objects.having_profile().query),
            str(CustomUser.objects.filter(profile__isnull=False).query),
        )

    def test_with_profile_prevents_additional_query(self):
        with self.assertNumQueries(1):
            user = CustomUser.objects.with_profile().get(pk=self.active_user.pk)

            self.assertEqual(
                user.profile.personnel_number,
                user.username,
            )

    def test_group_filter_removes_duplicate_users(self):
        result = list(
            CustomUser.objects.active().in_groups(
                [
                    self.first_group.name,
                    self.second_group.name,
                ]
            )
        )

        self.assertEqual(result, [self.active_user])

    def test_user_queryset_is_lazy(self):
        with self.assertNumQueries(0):
            queryset = CustomUser.objects.active().having_profile().with_profile().filter(pk=self.active_user.pk)

        with self.assertNumQueries(1):
            self.assertEqual(
                list(queryset),
                [self.active_user],
            )


class SiteSettingsManagerTests(TestCase):
    def test_manager_registration(self):
        self.assertIsInstance(
            SiteSettings.objects,
            SiteSettingsManager,
        )

    def test_missing_configuration_returns_none(self):
        SiteSettings.objects.all().delete()

        with self.assertNumQueries(1):
            self.assertIsNone(SiteSettings.objects.get_config())

        self.assertFalse(SiteSettings.objects.exists())

    def test_existing_configuration(self):
        SiteSettings.objects.all().delete()

        config = SiteSettings.objects.create(
            site_name='Manager test site',
        )

        with self.assertNumQueries(1):
            self.assertEqual(
                SiteSettings.objects.get_config(),
                config,
            )

        self.assertEqual(config.pk, 1)

    def test_manager_does_not_create_configuration(self):
        SiteSettings.objects.all().delete()

        SiteSettings.objects.get_config()

        self.assertEqual(
            SiteSettings.objects.count(),
            0,
        )

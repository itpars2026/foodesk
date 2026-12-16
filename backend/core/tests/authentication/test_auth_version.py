from django.contrib.auth import HASH_SESSION_KEY, SESSION_KEY
from django.contrib.auth.base_user import AbstractBaseUser
from django.test import Client, TestCase, override_settings
from django.utils.crypto import salted_hmac

from core.models import CustomUser
from core.services.employees import update_employee


class AuthVersionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = CustomUser.objects.create_user(
            username='auth-version-test',
            password='Original-Password-2026!',
            must_change_password=False,
        )

    def fresh_user(self):
        return CustomUser.objects.get(pk=self.user.pk)

    def authenticated_client(self):
        client = Client()
        client.force_login(self.fresh_user())
        return client

    def request_session(self, client):
        # AuthenticationMiddleware must evaluate request.user.
        response = client.get('/')

        return response.wsgi_request.user

    def test_existing_users_start_at_version_zero(self):
        self.assertEqual(self.fresh_user().auth_version, 0)

    def test_version_zero_preserves_legacy_hash(self):
        user = self.fresh_user()

        legacy_hash = salted_hmac(
            'django.contrib.auth.models.AbstractBaseUser.get_session_auth_hash',
            user.password,
            algorithm='sha256',
        ).hexdigest()

        self.assertEqual(user.get_session_auth_hash(), legacy_hash)

    def test_version_zero_preserves_django_hash_contract(self):
        user = self.fresh_user()

        self.assertEqual(
            user._get_session_auth_hash(),
            AbstractBaseUser._get_session_auth_hash(user),
        )

    def test_increasing_auth_version_changes_hash(self):
        user = self.fresh_user()
        previous_hash = user.get_session_auth_hash()

        CustomUser.objects.filter(pk=user.pk).update(auth_version=1)

        self.assertNotEqual(
            self.fresh_user().get_session_auth_hash(),
            previous_hash,
        )

    def test_deactivation_increments_version(self):
        user = self.fresh_user()
        user.is_active = False
        user.save(update_fields=['is_active'])

        user.refresh_from_db()

        self.assertFalse(user.is_active)
        self.assertEqual(user.auth_version, 1)

    def test_queryset_update_increments_version(self):
        CustomUser.objects.filter(pk=self.user.pk).update(
            is_active=False,
        )

        self.assertEqual(self.fresh_user().auth_version, 1)

    def test_bulk_update_increments_version(self):
        user = self.fresh_user()
        user.is_active = False

        CustomUser.objects.bulk_update([user], ['is_active'])

        self.assertEqual(self.fresh_user().auth_version, 1)

    def test_repeated_deactivation_does_not_increment_version(self):
        queryset = CustomUser.objects.filter(pk=self.user.pk)

        queryset.update(is_active=False)
        queryset.update(is_active=False)

        self.assertEqual(self.fresh_user().auth_version, 1)

    def test_reactivation_preserves_version(self):
        queryset = CustomUser.objects.filter(pk=self.user.pk)

        queryset.update(is_active=False)
        queryset.update(is_active=True)

        user = self.fresh_user()

        self.assertTrue(user.is_active)
        self.assertEqual(user.auth_version, 1)

    def test_second_deactivation_increments_again(self):
        queryset = CustomUser.objects.filter(pk=self.user.pk)

        queryset.update(is_active=False)
        queryset.update(is_active=True)
        queryset.update(is_active=False)

        self.assertEqual(self.fresh_user().auth_version, 2)

    def test_auth_version_cannot_decrease(self):
        queryset = CustomUser.objects.filter(pk=self.user.pk)

        queryset.update(auth_version=5)
        queryset.update(auth_version=0)

        self.assertEqual(self.fresh_user().auth_version, 5)

    def test_stale_model_cannot_restore_previous_version(self):
        stale = self.fresh_user()

        CustomUser.objects.filter(pk=stale.pk).update(
            auth_version=3,
        )

        stale.first_name = 'Updated'
        stale.save()

        user = self.fresh_user()

        self.assertEqual(user.first_name, 'Updated')
        self.assertEqual(user.auth_version, 3)

    def test_service_deactivation_increments_version(self):
        update_employee(self.fresh_user(), is_active=False)

        self.assertEqual(self.fresh_user().auth_version, 1)

    def test_service_name_edit_preserves_version(self):
        update_employee(self.fresh_user(), first_name='Updated')

        self.assertEqual(self.fresh_user().auth_version, 0)

    def test_deactivation_preserves_password(self):
        password = self.fresh_user().password

        update_employee(self.fresh_user(), is_active=False)

        self.assertEqual(self.fresh_user().password, password)

    def test_old_session_invalid_after_reactivation(self):
        client = self.authenticated_client()

        self.assertIn(SESSION_KEY, client.session)

        queryset = CustomUser.objects.filter(pk=self.user.pk)

        # No request between deactivation and reactivation.
        queryset.update(is_active=False)
        queryset.update(is_active=True)

        user = self.request_session(client)

        self.assertFalse(user.is_authenticated)
        self.assertNotIn(SESSION_KEY, client.session)

    def test_new_session_valid_after_reactivation(self):
        queryset = CustomUser.objects.filter(pk=self.user.pk)

        queryset.update(is_active=False)
        queryset.update(is_active=True)

        client = self.authenticated_client()

        self.assertEqual(
            client.session[HASH_SESSION_KEY],
            self.fresh_user().get_session_auth_hash(),
        )

        self.assertTrue(
            self.request_session(client).is_authenticated,
        )

    def test_name_edit_does_not_invalidate_session(self):
        client = self.authenticated_client()

        update_employee(self.fresh_user(), first_name='Updated')

        self.assertTrue(
            self.request_session(client).is_authenticated,
        )

    @override_settings(SECRET_KEY_FALLBACKS=['previous-test-secret'])
    def test_fallback_hash_includes_auth_version(self):
        user = self.fresh_user()

        previous_hash = next(
            user.get_session_auth_fallback_hash(),
        )

        CustomUser.objects.filter(pk=user.pk).update(
            auth_version=1,
        )

        current_hash = next(
            self.fresh_user().get_session_auth_fallback_hash(),
        )

        self.assertNotEqual(previous_hash, current_hash)

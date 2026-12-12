from rest_framework.test import APIRequestFactory, force_authenticate

from django.contrib.auth import HASH_SESSION_KEY
from django.test import Client, TransactionTestCase
from django.urls import reverse

from core.models import CustomUser
from core.services.employees import reset_employee_password
from core.views.auth import AuthViewSet


class PasswordChangeSecurityTests(TransactionTestCase):
    ORIGINAL = 'Original-Meal-2026!'
    TEMPORARY = 'Temporary-Meal-2026!'
    REPLACEMENT = 'Replacement-Meal-2026!'

    def setUp(self):
        self.employee = CustomUser.objects.create_user(
            username='password-security-001',
            password=self.ORIGINAL,
            must_change_password=False,
        )

    def fresh_employee(self):
        return CustomUser.objects.get(
            pk=self.employee.pk,
        )

    def change_payload(self, old_password=None):
        return {
            'old_password': old_password or self.ORIGINAL,
            'new_password': self.REPLACEMENT,
            'new_password_confirm': self.REPLACEMENT,
        }

    def stale_request(self, user):
        request = APIRequestFactory().post(
            reverse('auth-change-password'),
            self.change_payload(),
            format='json',
        )

        force_authenticate(request, user=user)

        return request

    def execute_request(self, request):
        view = AuthViewSet.as_view(
            {'post': 'change_password'},
        )

        return view(request)

    def test_stale_request_cannot_overwrite_admin_reset(self):
        stale = self.fresh_employee()
        request = self.stale_request(stale)

        reset_employee_password(
            self.fresh_employee(),
            new_password=self.TEMPORARY,
        )

        response = self.execute_request(request)

        self.assertEqual(response.status_code, 403)

        employee = self.fresh_employee()

        self.assertTrue(
            employee.check_password(self.TEMPORARY),
        )

        self.assertTrue(employee.must_change_password)
        self.assertEqual(employee.auth_version, 1)

    def test_stale_request_after_deactivation_is_rejected(self):
        request = self.stale_request(
            self.fresh_employee(),
        )

        CustomUser.objects.filter(
            pk=self.employee.pk,
        ).update(is_active=False)

        response = self.execute_request(request)

        self.assertEqual(response.status_code, 403)

        self.assertTrue(
            self.fresh_employee().check_password(
                self.ORIGINAL,
            ),
        )

    def test_stale_request_after_reactivation_is_rejected(self):
        request = self.stale_request(
            self.fresh_employee(),
        )

        queryset = CustomUser.objects.filter(
            pk=self.employee.pk,
        )

        queryset.update(is_active=False)
        queryset.update(is_active=True)

        response = self.execute_request(request)

        self.assertEqual(response.status_code, 403)

        self.assertEqual(
            self.fresh_employee().auth_version,
            1,
        )

    def test_stale_request_after_other_password_change_is_rejected(self):
        request = self.stale_request(
            self.fresh_employee(),
        )

        user = self.fresh_employee()
        user.set_password(self.TEMPORARY)
        user.save(update_fields=['password'])

        response = self.execute_request(request)

        self.assertEqual(response.status_code, 403)

        self.assertTrue(
            self.fresh_employee().check_password(
                self.TEMPORARY,
            ),
        )

    def test_change_temporary_password_preserves_current_session(self):
        reset_employee_password(
            self.fresh_employee(),
            new_password=self.TEMPORARY,
        )

        client = Client()
        client.force_login(self.fresh_employee())

        response = client.post(
            reverse('auth-change-password'),
            self.change_payload(self.TEMPORARY),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)

        employee = self.fresh_employee()

        self.assertFalse(employee.must_change_password)
        self.assertEqual(employee.auth_version, 1)

        self.assertTrue(
            employee.check_password(self.REPLACEMENT),
        )

        self.assertEqual(
            client.session[HASH_SESSION_KEY],
            employee.get_session_auth_hash(),
        )

        session = client.get(
            reverse('auth-session'),
        ).json()

        self.assertEqual(session['id'], employee.pk)
        self.assertFalse(session['must_change_password'])

    def test_other_sessions_invalid_after_personal_password_change(self):
        first = Client()
        second = Client()

        first.force_login(self.fresh_employee())
        second.force_login(self.fresh_employee())

        response = first.post(
            reverse('auth-change-password'),
            self.change_payload(),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200)

        response = second.get(
            reverse('auth-session'),
        )

        self.assertEqual(
            response.json(),
            {'authenticated': False},
        )

    def test_invalid_password_change_preserves_version(self):
        client = Client()
        client.force_login(self.fresh_employee())

        response = client.post(
            reverse('auth-change-password'),
            self.change_payload('Incorrect-Password!'),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 400)

        employee = self.fresh_employee()

        self.assertEqual(employee.auth_version, 0)
        self.assertTrue(
            employee.check_password(self.ORIGINAL),
        )

"""Integration tests for the monthly subsidy feature flag."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse

from types import SimpleNamespace
from unittest.mock import patch

from core.models import MonthlySubsidyPreference, Profile
from core.services.subsidies import current_and_next_jalali_month


class MonthlySubsidyFeatureFlagTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(
            username='flag-test-101',
            password='TestPassword123!',
        )
        cls.user.must_change_password = False
        cls.user.save(update_fields=['must_change_password'])
        cls.profile, _ = Profile.objects.get_or_create(user=cls.user)

    def setUp(self):
        self.client.force_login(self.user)
        self.preferences_url = reverse('auth-subsidy-preferences')
        self.history_url = reverse('reservation-history-subsidies')

    def test_public_config_both_states_without_site_settings(self):
        with patch('core.views.SiteSettings.objects.filter') as query:
            query.return_value.first.return_value = None

            for enabled in (False, True):
                with self.subTest(enabled=enabled), override_settings(MONTHLY_SUBSIDY_ENABLED=enabled):
                    response = self.client.get(reverse('config-list'))
                    self.assertEqual(response.status_code, 200)
                    self.assertIs(
                        response.json()['features']['monthly_subsidy_enabled'],
                        enabled,
                    )

    def test_public_config_with_existing_site_settings(self):
        config = SimpleNamespace(
            site_name='Test',
            site_name_en='Foodesk',
            site_description='Test description',
            logo=None,
            favicon=None,
        )

        with patch('core.views.SiteSettings.objects.filter') as query:
            query.return_value.first.return_value = config

            for enabled in (False, True):
                with self.subTest(enabled=enabled), override_settings(MONTHLY_SUBSIDY_ENABLED=enabled):
                    response = self.client.get(reverse('config-list'))
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.json()['site_name'], 'Test')
                    self.assertIs(
                        response.json()['features']['monthly_subsidy_enabled'],
                        enabled,
                    )

    @override_settings(MONTHLY_SUBSIDY_ENABLED=False)
    def test_disabled_endpoints_return_404_and_preserve_data(self):
        year, month = current_and_next_jalali_month()[1]
        preference = MonthlySubsidyPreference.objects.create(
            profile=self.profile,
            jalali_year=year,
            jalali_month=month,
            receive_subsidy=False,
        )

        self.assertEqual(
            self.client.get(self.preferences_url).status_code,
            404,
        )

        response = self.client.patch(
            self.preferences_url,
            {
                'jalali_year': year,
                'jalali_month': month,
                'receive_subsidy': True,
            },
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.get(self.history_url).status_code, 404)

        preference.refresh_from_db()
        self.assertFalse(preference.receive_subsidy)
        self.assertEqual(
            MonthlySubsidyPreference.objects.filter(profile=self.profile).count(),
            1,
        )

    @override_settings(MONTHLY_SUBSIDY_ENABLED=True)
    def test_enabled_endpoints_remain_available(self):
        response = self.client.get(self.preferences_url)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(response.json()['months']), 2)

        response = self.client.get(self.history_url)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn('months', response.json())

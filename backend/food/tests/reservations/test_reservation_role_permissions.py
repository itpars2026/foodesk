from django.contrib.auth.models import Group
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from datetime import date, datetime
from io import BytesIO
from unittest.mock import patch

from openpyxl import load_workbook

from core.models import Building, CustomUser
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE
from food.models import Food, Menu, MenuCategory, Reservation
from food.tests import prepare_monthly_prices


@override_settings(MONTHLY_SUBSIDY_ENABLED=False)
class ReservationRolePermissionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.employee_group = Group.objects.get(name=EMPLOYEE_ROLE)
        cls.viewer_group = Group.objects.get(name=VIEWER_ROLE)
        cls.hr_group = Group.objects.get(name=HR_FOOD_ROLE)

        cls.owner = CustomUser.objects.create_user(
            username='9876511',
            must_change_password=False,
        )

        cls.owner.groups.add(cls.employee_group)

        cls.viewer = CustomUser.objects.create_user(
            username='9876512',
            must_change_password=False,
        )

        cls.viewer.groups.add(cls.viewer_group)

        cls.building = Building.objects.create(number='2101')

        cls.category = MenuCategory.objects.create(
            name='Role test category',
            slug='role-test-category',
        )

        cls.food = Food.objects.create(
            name='Role test food',
            price=100_000,
            container_price=10_000,
        )

        cls.menu = Menu.objects.create(
            category=cls.category,
            date=date(2099, 1, 3),
            food=cls.food,
        )

        prepare_monthly_prices(cls.menu)

    def setUp(self):
        self.client.force_login(self.owner)

    def payload(self):
        return {
            'reservations': [
                {
                    'menu': self.menu.pk,
                    'building': self.building.pk,
                },
            ],
        }

    def reserve(self):
        response = self.client.post(
            reverse('reservation-list'),
            self.payload(),
            content_type='application/json',
        )

        self.assertEqual(
            response.status_code,
            201,
            response.content,
        )

        return Reservation.objects.get(
            pk=response.json()[0]['id'],
        )

    def make_viewer_only(self):
        self.owner.groups.add(self.viewer_group)
        self.owner.groups.remove(self.employee_group)

    def detail_url(self, reservation):
        return reverse(
            'reservation-detail',
            kwargs={'pk': reservation.pk},
        )

    def cancel_url(self, reservation):
        return reverse(
            'reservation-cancel',
            kwargs={'pk': reservation.pk},
        )

    def financial_state(self, reservation):
        reservation.refresh_from_db()

        return {
            'status': reservation.status,
            'total': reservation.total_price,
            'revisions': list(
                reservation.items.order_by('pk').values(),
            ),
        }

    def report_client(self):
        client = Client()
        client.force_login(self.viewer)
        return client

    def report_params(self):
        return {
            'from': '2099-01-03',
            'to': '2099-01-03',
        }

    def report_state(self):
        client = self.report_client()

        result = {}

        for endpoint in (
            'daily-report-list',
            'daily-report-buildings',
        ):
            response = client.get(
                reverse(endpoint),
                self.report_params(),
            )

            self.assertEqual(
                response.status_code,
                200,
                response.content,
            )

            result[endpoint] = response.json()

        return result

    def excel_state(self):
        response = self.report_client().get(
            reverse('daily-report-export'),
            self.report_params(),
        )

        self.assertEqual(response.status_code, 200)

        workbook = load_workbook(
            BytesIO(response.content),
            read_only=True,
        )

        try:
            return {sheet.title: list(sheet.values) for sheet in workbook.worksheets}
        finally:
            workbook.close()

    def test_viewer_only_cannot_create_reservation(self):
        self.client.force_login(self.viewer)

        response = self.client.post(
            reverse('reservation-list'),
            self.payload(),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 403)

        self.assertFalse(
            Reservation.objects.filter(
                user=self.viewer,
            ).exists(),
        )

    def test_viewer_only_cannot_update_existing_reservation(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)

        self.make_viewer_only()

        response = self.client.patch(
            self.detail_url(reservation),
            {'food_quantity': 2},
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.financial_state(reservation), before)

    def test_viewer_only_cannot_cancel_existing_reservation(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)

        self.make_viewer_only()

        response = self.client.post(
            self.cancel_url(reservation),
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.financial_state(reservation), before)

    def test_employee_viewer_can_create_reservation(self):
        self.owner.groups.add(self.viewer_group)

        reservation = self.reserve()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

    def test_employee_viewer_can_update_reservation(self):
        reservation = self.reserve()

        self.owner.groups.add(self.viewer_group)

        response = self.client.patch(
            self.detail_url(reservation),
            {'food_quantity': 2},
            content_type='application/json',
        )

        self.assertEqual(
            response.status_code,
            200,
            response.content,
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.current_item.food_quantity,
            2,
        )

    def test_employee_viewer_can_cancel_reservation(self):
        reservation = self.reserve()

        self.owner.groups.add(self.viewer_group)

        response = self.client.post(
            self.cancel_url(reservation),
        )

        self.assertEqual(
            response.status_code,
            200,
            response.content,
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )

    def test_viewer_only_can_read_personal_history(self):
        reservation = self.reserve()

        self.make_viewer_only()

        response = self.client.get(
            reverse('reservation-list'),
        )

        self.assertEqual(response.status_code, 200)

        detail = self.client.get(
            self.detail_url(reservation),
        )

        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()['id'], reservation.pk)

    def test_viewer_only_cannot_read_other_users_history(self):
        reservation = self.reserve()

        self.client.force_login(self.viewer)

        response = self.client.get(
            self.detail_url(reservation),
        )

        self.assertEqual(response.status_code, 404)

    def test_viewer_only_can_export_personal_history(self):
        self.reserve()

        self.make_viewer_only()

        response = self.client.get(
            reverse('reservation-history-export'),
        )

        self.assertEqual(response.status_code, 200)

        workbook = load_workbook(
            BytesIO(response.content),
            read_only=True,
        )

        try:
            self.assertIn('خلاصه ماهانه', workbook.sheetnames)
        finally:
            workbook.close()

    def test_viewer_without_reservation_is_not_in_daily_details(self):
        self.reserve()

        records = self.excel_state()['جزئیات رزرو']

        personnel_numbers = {str(row[2]) for row in records[1:]}

        self.assertIn(self.owner.username, personnel_numbers)

        self.assertNotIn(
            self.viewer.username,
            personnel_numbers,
        )

    def test_viewer_role_preserves_financial_snapshots(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)

        self.owner.groups.add(self.viewer_group)

        self.assertEqual(
            self.financial_state(reservation),
            before,
        )

        self.owner.groups.remove(self.viewer_group)

        self.assertEqual(
            self.financial_state(reservation),
            before,
        )

    def test_role_change_preserves_existing_daily_report(self):
        reservation = self.reserve()

        before = self.report_state()
        financial_before = self.financial_state(reservation)

        self.make_viewer_only()

        self.assertEqual(self.report_state(), before)

        self.assertEqual(
            self.financial_state(reservation),
            financial_before,
        )

    def test_role_change_preserves_existing_daily_excel(self):
        self.reserve()

        before = self.excel_state()

        self.make_viewer_only()

        self.assertEqual(
            self.excel_state(),
            before,
        )

    def test_deactivation_preserves_future_reservation_and_reports(self):
        reservation = self.reserve()

        financial_before = self.financial_state(reservation)
        reports_before = self.report_state()
        excel_before = self.excel_state()

        CustomUser.objects.filter(
            pk=self.owner.pk,
        ).update(is_active=False)

        self.assertEqual(
            self.financial_state(reservation),
            financial_before,
        )

        self.assertEqual(
            self.report_state(),
            reports_before,
        )

        self.assertEqual(
            self.excel_state(),
            excel_before,
        )

    def test_inactive_employee_cannot_create_reservation(self):
        CustomUser.objects.filter(
            pk=self.owner.pk,
        ).update(is_active=False)

        response = self.client.post(
            reverse('reservation-list'),
            self.payload(),
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 403)

        self.assertFalse(
            Reservation.objects.filter(
                user=self.owner,
            ).exists(),
        )

    def test_viewer_role_removal_preserves_employee_reservation_access(self):
        self.owner.groups.add(self.viewer_group)
        self.owner.groups.remove(self.viewer_group)

        reservation = self.reserve()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

    def test_employee_without_viewer_cannot_read_management_report(self):
        response = self.client.get(
            reverse('daily-report-list'),
            self.report_params(),
        )

        self.assertEqual(response.status_code, 403)

    def test_employee_viewer_can_read_management_report(self):
        self.owner.groups.add(self.viewer_group)

        response = self.client.get(
            reverse('daily-report-list'),
            self.report_params(),
        )

        self.assertEqual(response.status_code, 200)

    def test_hr_with_viewer_preserves_reservation_access(self):
        self.owner.groups.remove(self.employee_group)

        self.owner.groups.add(
            self.hr_group,
            self.viewer_group,
        )

        reservation = self.reserve()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

    def test_legacy_user_without_groups_preserves_reservation_access(self):
        self.owner.groups.clear()

        reservation = self.reserve()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

    def weekly(self):
        now = timezone.make_aware(
            datetime(2099, 1, 1, 8),
            timezone.get_default_timezone(),
        )

        with patch(
            'food.services.deadlines._local_now',
            return_value=now,
        ):
            response = self.client.get(
                reverse('reservation-weekly'),
                {'start': self.menu.date.isoformat()},
            )

        self.assertEqual(
            response.status_code,
            200,
            response.content,
        )

        return next(row for row in response.json() if row['id'] == self.menu.pk)

    def test_weekly_viewer_only_cannot_reserve(self):
        self.client.force_login(self.viewer)

        row = self.weekly()

        self.assertFalse(row['can_reserve'])
        self.assertIsNone(row['reservation'])
        self.assertEqual(row['pricing_status'], 'ready')

    def test_weekly_employee_can_reserve(self):
        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_employee_viewer_can_reserve(self):
        self.owner.groups.add(self.viewer_group)

        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_hr_viewer_can_reserve(self):
        self.owner.groups.set(
            [self.hr_group, self.viewer_group],
        )

        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_legacy_user_can_reserve(self):
        self.owner.groups.clear()

        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_superuser_can_reserve(self):
        self.owner.groups.set([self.viewer_group])

        self.owner.is_superuser = True
        self.owner.save(update_fields=['is_superuser'])

        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_role_change_is_visible_in_existing_session(self):
        self.assertTrue(self.weekly()['can_reserve'])

        self.make_viewer_only()

        self.assertFalse(self.weekly()['can_reserve'])

        self.owner.groups.add(self.employee_group)

        self.assertTrue(self.weekly()['can_reserve'])

    def test_weekly_viewer_preserves_existing_reservation(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)

        self.make_viewer_only()

        row = self.weekly()

        self.assertFalse(row['can_reserve'])
        self.assertEqual(
            row['reservation']['id'],
            reservation.pk,
        )
        self.assertEqual(
            row['reservation']['total_price'],
            before['total'],
        )
        self.assertEqual(
            self.financial_state(reservation),
            before,
        )

from rest_framework.test import APIClient

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase

from datetime import date
import logging
from time import perf_counter

from core.models import Building, Notification, NotificationRecipient
from core.roles import HR_FOOD_ROLE
from food.models import Food, Holiday, Menu, MenuCategory, Reservation
from food.services import ReservationService


class HolidayManagementAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user_model = get_user_model()

        cls.hr = user_model.objects.create_user(
            username='holiday-manager',
            password='test-password',
            must_change_password=False,
        )
        group, _ = Group.objects.get_or_create(name=HR_FOOD_ROLE)
        cls.hr.groups.add(group)

        cls.employee = user_model.objects.create_user(
            username='holiday-employee',
            password='test-password',
            must_change_password=False,
        )

        cls.day = date(2099, 1, 5)
        cls.building = Building.objects.create(
            number='07',
            is_active=True,
        )
        food = Food.objects.create(
            name='Holiday management food',
            price=100_000,
            container_price=10_000,
        )
        category = MenuCategory.objects.create(
            name='Holiday management',
            slug='holiday-management',
        )
        cls.menu = Menu.objects.create(
            date=cls.day,
            food=food,
            category=category,
        )

    def test_employee_cannot_manage_holidays(self):
        client = APIClient()
        client.force_authenticate(user=self.employee)

        self.assertEqual(
            client.get('/api/v1/menus/holidays').status_code,
            403,
        )
        self.assertEqual(
            client.get(
                '/api/v1/menus/holidays/preview',
                {
                    'date': self.day.isoformat(),
                },
            ).status_code,
            403,
        )
        self.assertEqual(
            client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'Unauthorized',
                },
                format='json',
            ).status_code,
            403,
        )
        self.assertFalse(Holiday.objects.exists())

    def test_preview_counts_active_reservations_and_cost(self):
        ReservationService.create(
            self.employee,
            [{'menu': self.menu, 'building': self.building}],
            cutoff_hour=10,
        )

        client = APIClient()
        client.force_authenticate(user=self.hr)

        response = client.get(
            '/api/v1/menus/holidays/preview',
            {
                'date': self.day.isoformat(),
            },
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['reservation_count'], 1)
        self.assertEqual(response.data['affected_users'], 1)
        self.assertEqual(response.data['total_toman'], 110_000)
        self.assertFalse(response.data['is_holiday'])

    def test_manager_creates_holiday_cancels_reservation_and_notifies(self):
        reservation = ReservationService.create(
            self.employee,
            [{'menu': self.menu, 'building': self.building}],
            cutoff_hour=10,
        )[0]

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with self.captureOnCommitCallbacks(execute=True):
            response = client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'تعطیلی سازمانی آزمایشی',
                },
                format='json',
            )

        self.assertEqual(response.status_code, 201, response.data)

        reservation.refresh_from_db()
        self.assertEqual(reservation.status, Reservation.Status.CANCELLED)
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)

        notification = Notification.objects.get(
            event_key=f'holiday:{response.data["id"]}',
        )
        self.assertTrue(notification.is_active)
        self.assertTrue(
            NotificationRecipient.objects.filter(
                notification=notification,
                user=self.employee,
            ).exists()
        )

    def test_unrelated_integrity_error_is_not_masked(self):
        from django.db import IntegrityError

        from unittest.mock import patch

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with (
            patch(
                'food.views.Holiday.objects.create',
                side_effect=IntegrityError('Unrelated database constraint'),
            ),
            self.assertRaises(IntegrityError),
        ):
            client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'Database failure test',
                },
                format='json',
            )

    def test_date_unique_violation_returns_validation_error(self):
        from django.db import IntegrityError

        from types import SimpleNamespace
        from unittest.mock import patch

        driver_error = Exception('Duplicate holiday date')
        driver_error.sqlstate = '23505'
        driver_error.diag = SimpleNamespace(
            constraint_name='food_holiday_date_key',
        )

        database_error = IntegrityError('duplicate key')
        database_error.__cause__ = driver_error

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with patch(
            'food.views.Holiday.objects.create',
            side_effect=database_error,
        ):
            response = client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'Duplicate date test',
                },
                format='json',
            )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('date', response.data)

    def test_holiday_cancels_200_reservations_and_preserves_history(self):
        from django.contrib.auth import get_user_model

        started = perf_counter()
        user_model = get_user_model()
        employees = [
            user_model.objects.create_user(
                username=f'holiday-load-{index:03d}',
                password=None,
                must_change_password=False,
            )
            for index in range(200)
        ]

        users_ready = perf_counter()

        for employee in employees:
            ReservationService.create(
                employee,
                [{'menu': self.menu, 'building': self.building}],
                cutoff_hour=10,
            )

        reservations_ready = perf_counter()

        active = Reservation.objects.filter(
            menu=self.menu,
            status=Reservation.Status.RESERVED,
        )

        self.assertEqual(active.count(), 200)
        self.assertEqual(
            sum(reservation.total_price for reservation in active),
            22_000_000,
        )

        client = APIClient()
        client.force_authenticate(user=self.hr)

        holiday_started = perf_counter()
        with self.captureOnCommitCallbacks(execute=True):
            response = client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'تعطیلی سازمانی تست ۲۰۰ رزرو',
                },
                format='json',
            )

        holiday_finished = perf_counter()

        logging.getLogger(__name__).warning(
            'HOLIDAY LOAD TIMINGS: users=%.2fs reservations=%.2fs holiday_api_and_notifications=%.2fs',
            users_ready - started,
            reservations_ready - users_ready,
            holiday_finished - holiday_started,
        )

        self.assertEqual(response.status_code, 201, response.data)

        reservations = Reservation.objects.filter(menu=self.menu)

        self.assertEqual(reservations.count(), 200)
        self.assertEqual(
            reservations.filter(status=Reservation.Status.CANCELLED).count(),
            200,
        )
        self.assertEqual(
            sum(reservation.total_price for reservation in reservations),
            0,
        )

        self.assertEqual(
            Reservation.objects.filter(
                menu=self.menu,
                items__is_current=True,
                items__is_cancelled=True,
            )
            .distinct()
            .count(),
            200,
        )

        for reservation in reservations:
            self.assertEqual(reservation.items.count(), 2)
            self.assertEqual(reservation.current_item.total_price, 0)

        notification = Notification.objects.get(
            event_key=f'holiday:{response.data["id"]}',
        )

        self.assertTrue(notification.is_active)

        notified_ids = set(
            NotificationRecipient.objects.filter(
                notification=notification,
            ).values_list('user_id', flat=True)
        )

        self.assertTrue({employee.pk for employee in employees}.issubset(notified_ids))

        self.assertEqual(
            NotificationRecipient.objects.filter(
                notification=notification,
                user_id__in=[employee.pk for employee in employees],
            ).count(),
            200,
        )

    def test_duplicate_holiday_is_rejected(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        payload = {
            'date': self.day.isoformat(),
            'description': 'تعطیلی آزمایشی',
        }

        first = client.post('/api/v1/menus/holidays', payload, format='json')
        second = client.post('/api/v1/menus/holidays', payload, format='json')

        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(second.status_code, 400, second.data)
        self.assertEqual(Holiday.objects.filter(date=self.day).count(), 1)

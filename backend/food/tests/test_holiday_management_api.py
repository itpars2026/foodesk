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
from food.tests import prepare_monthly_prices


class HolidayManagementAPITests(TestCase):
    def setUp(self):
        from unittest.mock import patch

        # The existing 2099 test fixtures must be in the simulated past.
        clock = patch(
            'django.utils.timezone.localdate',
            return_value=date(2100, 1, 1),
        )
        clock.start()
        self.addCleanup(clock.stop)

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

        prepare_monthly_prices(cls.menu)

    def test_holiday_list_pagination_and_descending_order(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        records = [
            Holiday.objects.create(
                date=date(2099, 2, day),
                description=f'Holiday {day}',
                created_by=self.hr,
            )
            for day in (3, 1, 7, 2, 6, 4, 5)
        ]

        expected = sorted(
            records,
            key=lambda holiday: (holiday.date, holiday.pk),
            reverse=True,
        )

        url = '/api/v1/menus/holidays'

        first = client.get(url)
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data['count'], 7)
        self.assertEqual(len(first.data['results']), 5)
        self.assertIsNotNone(first.data['next'])
        self.assertIsNone(first.data['previous'])

        self.assertEqual(
            [row['id'] for row in first.data['results']],
            [holiday.pk for holiday in expected[:5]],
        )

        second = client.get(url, {'page': 2})
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data['count'], 7)
        self.assertIsNone(second.data['next'])
        self.assertIsNotNone(second.data['previous'])

        self.assertEqual(
            [row['id'] for row in second.data['results']],
            [holiday.pk for holiday in expected[5:]],
        )

        invalid_page = client.get(url, {'page': 3})
        self.assertEqual(invalid_page.status_code, 404)

        fixed_size = client.get(url, {'page_size': 100})
        self.assertEqual(len(fixed_size.data['results']), 5)

    def test_holiday_list_status_filters_and_same_date_order(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        client = APIClient()
        client.force_authenticate(user=self.hr)

        url = '/api/v1/menus/holidays'
        day = date(2099, 2, 10)

        old = Holiday.objects.create(
            date=day,
            description='Original holiday',
            created_by=self.hr,
        )

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
        ):
            cancellation = client.post(
                f'{url}/{old.pk}/cancel',
                {},
                format='json',
            )

        self.assertEqual(cancellation.status_code, 200, cancellation.data)

        new = Holiday.objects.create(
            date=day,
            description='Recreated holiday',
            created_by=self.hr,
        )

        for value, expected_ids in (
            ('all', [new.pk, old.pk]),
            ('active', [new.pk]),
            ('cancelled', [old.pk]),
        ):
            with self.subTest(status=value):
                response = client.get(url, {'status': value})

                self.assertEqual(response.status_code, 200, response.data)

                self.assertEqual(response.data['count'], len(expected_ids))

                self.assertEqual(
                    [row['id'] for row in response.data['results']],
                    expected_ids,
                )

    def test_holiday_list_rejects_invalid_status(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        response = client.get(
            '/api/v1/menus/holidays',
            {'status': 'invalid'},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('status', response.data)

    def test_empty_holiday_list_is_paginated(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        response = client.get('/api/v1/menus/holidays')

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['count'], 0)
        self.assertEqual(response.data['results'], [])
        self.assertIsNone(response.data['next'])
        self.assertIsNone(response.data['previous'])

    def test_future_holiday_dates_are_rejected_by_api(self):
        from unittest.mock import patch

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with patch(
            'django.utils.timezone.localdate',
            return_value=date(2098, 1, 1),
        ):
            preview = client.get(
                '/api/v1/menus/holidays/preview',
                {'date': self.day.isoformat()},
            )
            creation = client.post(
                '/api/v1/menus/holidays',
                {
                    'date': self.day.isoformat(),
                    'description': 'Future holiday not allowed',
                },
                format='json',
            )

        self.assertEqual(preview.status_code, 400, preview.data)
        self.assertEqual(creation.status_code, 400, creation.data)
        self.assertFalse(Holiday.objects.filter(date=self.day).exists())

    def test_database_rejects_invalid_holiday_state_updates(self):
        from django.db import DatabaseError, transaction
        from django.utils import timezone

        from datetime import date

        holiday = Holiday.objects.create(
            date=date(2020, 1, 2),
            description='State integrity test',
            created_by=self.hr,
        )

        invalid_updates = [
            {'is_active': False},
            {'cancelled_by': self.hr},
            {'cancelled_at': timezone.now()},
            {'is_active': False, 'cancelled_by': self.hr},
            {'is_active': False, 'cancelled_at': timezone.now()},
        ]

        for update_values in invalid_updates:
            with self.subTest(update=update_values), self.assertRaises(DatabaseError), transaction.atomic():
                Holiday.objects.filter(pk=holiday.pk).update(**update_values)

        holiday.refresh_from_db()
        self.assertTrue(holiday.is_active)
        self.assertIsNone(holiday.cancelled_by_id)
        self.assertIsNone(holiday.cancelled_at)

        # A valid state transition is allowed by the database.
        # The production API must still use the restoration service.
        Holiday.objects.filter(pk=holiday.pk).update(
            is_active=False,
            cancelled_by=self.hr,
            cancelled_at=timezone.now(),
        )

        with self.assertRaises(DatabaseError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                is_active=True,
            )

        with self.assertRaises(DatabaseError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                cancelled_by=None,
            )

        with self.assertRaises(DatabaseError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                cancelled_at=timezone.now(),
            )

        holiday.refresh_from_db()
        self.assertFalse(holiday.is_active)
        self.assertEqual(holiday.cancelled_by_id, self.hr.pk)
        self.assertIsNotNone(holiday.cancelled_at)

    def test_database_rejects_invalid_holiday_insert(self):
        from django.db import IntegrityError, transaction
        from django.utils import timezone

        invalid_states = [
            {'is_active': False},
            {
                'is_active': False,
                'cancelled_by': self.hr,
                'cancelled_at': timezone.now(),
            },
            {'cancelled_by': self.hr},
            {'cancelled_at': timezone.now()},
        ]

        for values in invalid_states:
            with (
                self.subTest(values=values),
                self.assertRaises(IntegrityError) as error,
                transaction.atomic(),
            ):
                Holiday.objects.bulk_create(
                    [
                        Holiday(
                            date=self.day,
                            description='Invalid holiday state',
                            created_by=self.hr,
                            **values,
                        ),
                    ]
                )

            self.assertEqual(
                error.exception.__cause__.sqlstate,
                '23514',
            )

        self.assertFalse(Holiday.objects.filter(date=self.day).exists())

    def test_database_rejects_cancellation_before_restoration(self):
        from django.db import IntegrityError, transaction
        from django.utils import timezone

        from datetime import UTC, datetime
        from unittest.mock import patch

        from food.services import restore_reservations_for_cancelled_holiday

        reservation = ReservationService.create(
            self.employee,
            [
                {
                    'menu': self.menu,
                    'building': self.building,
                },
            ],
            cutoff_hour=10,
        )[0]

        original_total = reservation.total_price

        holiday = Holiday.objects.create(
            date=self.day,
            description='Database financial guard',
            created_by=self.hr,
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(
            reservation.current_item.cancelled_by_holiday_id,
            holiday.pk,
        )

        with self.assertRaises(IntegrityError) as error, transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                is_active=False,
                cancelled_by=self.hr,
                cancelled_at=timezone.now(),
            )

        self.assertEqual(
            error.exception.__cause__.sqlstate,
            '23514',
        )

        holiday.refresh_from_db()
        reservation.refresh_from_db()

        self.assertTrue(holiday.is_active)
        self.assertIsNone(holiday.cancelled_by_id)
        self.assertIsNone(holiday.cancelled_at)
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
        ):
            restored_count = restore_reservations_for_cancelled_holiday(
                holiday.pk,
                cancelled_by=self.hr,
            )

        self.assertEqual(restored_count, 1)

        holiday.refresh_from_db()
        reservation.refresh_from_db()

        self.assertFalse(holiday.is_active)
        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )
        self.assertEqual(reservation.total_price, original_total)
        self.assertEqual(reservation.items.count(), 3)
        self.assertIsNone(reservation.current_item.cancelled_by_holiday_id)

    def test_database_rejects_physical_holiday_deletion(self):
        from django.db import DatabaseError, connection, transaction

        from datetime import date

        holiday = Holiday.objects.create(
            date=date(2020, 1, 1),
            description='Protected audit record',
            created_by=self.hr,
        )

        with self.assertRaises(DatabaseError), transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(
                'DELETE FROM food_holiday WHERE id = %s',
                [holiday.pk],
            )

        self.assertTrue(Holiday.objects.filter(pk=holiday.pk).exists())

    def test_admin_cannot_delete_holiday(self):
        from django.contrib import admin
        from django.test import RequestFactory

        holiday_admin = admin.site._registry[Holiday]
        request = RequestFactory().get('/admin/food/holiday/')
        request.user = self.hr

        self.assertFalse(holiday_admin.has_delete_permission(request))
        self.assertFalse(holiday_admin.has_delete_permission(request, None))

    def test_admin_form_rejects_future_holiday(self):
        from unittest.mock import patch

        from common.jalali import format_jalali_date
        from food.forms import HolidayAdminForm

        with patch(
            'django.utils.timezone.localdate',
            return_value=date(2098, 1, 1),
        ):
            form = HolidayAdminForm(
                data={
                    'date': format_jalali_date(self.day),
                    'description': 'Future admin holiday',
                }
            )
            self.assertFalse(form.is_valid())

        self.assertIn('date', form.errors)

    def test_api_records_authenticated_holiday_creator(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        response = client.post(
            '/api/v1/menus/holidays',
            {
                'date': self.day.isoformat(),
                'description': 'Creator verification',
                'created_by': self.employee.pk,
                'created_by_id': self.employee.pk,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.data)

        holiday = Holiday.objects.get(pk=response.data['id'])
        self.assertEqual(holiday.created_by_id, self.hr.pk)

    def test_admin_records_authenticated_holiday_creator(self):
        from django.contrib import admin

        from types import SimpleNamespace

        holiday_admin = admin.site._registry[Holiday]
        request = SimpleNamespace(user=self.hr)
        holiday = Holiday(
            date=self.day,
            description='Admin creator verification',
        )

        holiday_admin.save_model(request, holiday, None, False)

        holiday.refresh_from_db()
        self.assertEqual(holiday.created_by_id, self.hr.pk)
        self.assertIn('created_by', holiday_admin.readonly_fields)

    def test_holiday_creator_cannot_be_changed(self):
        from django.core.exceptions import ValidationError

        holiday = Holiday.objects.create(
            date=self.day,
            description='Original description',
            created_by=self.hr,
        )

        holiday.created_by = self.employee

        with self.assertRaises(ValidationError):
            holiday.save()

        holiday.refresh_from_db()
        self.assertEqual(holiday.created_by_id, self.hr.pk)

    def test_holiday_description_can_change_without_changing_creator(self):
        holiday = Holiday.objects.create(
            date=self.day,
            description='Old description',
            created_by=self.hr,
        )

        holiday.description = 'Updated description'
        holiday.save()
        holiday.refresh_from_db()

        self.assertEqual(holiday.description, 'Updated description')
        self.assertEqual(holiday.created_by_id, self.hr.pk)

    def test_creator_protected_from_deletion_and_legacy_null_preserved(self):
        from django.core.exceptions import ValidationError
        from django.db.models.deletion import ProtectedError

        holiday = Holiday.objects.create(
            date=self.day,
            description='Protected creator',
            created_by=self.hr,
        )

        with self.assertRaises(ProtectedError):
            self.hr.delete()

        self.assertTrue(Holiday.objects.filter(pk=holiday.pk).exists())

        holiday.created_by = None

        with self.assertRaises(ValidationError):
            holiday.save()

        legacy = Holiday.objects.create(
            date=date(2099, 1, 6),
            description='Legacy holiday',
        )

        self.assertIsNone(legacy.created_by_id)

        legacy.description = 'Updated legacy description'
        legacy.save()
        legacy.refresh_from_db()

        self.assertIsNone(legacy.created_by_id)

    def test_holiday_api_returns_creator_for_new_and_legacy_records(self):
        client = APIClient()
        client.force_authenticate(user=self.hr)

        response = client.post(
            '/api/v1/menus/holidays',
            {
                'date': self.day.isoformat(),
                'description': 'Creator API response',
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            response.data['created_by'],
            {
                'id': self.hr.pk,
                'username': self.hr.username,
                'full_name': self.hr.get_full_name() or self.hr.username,
            },
        )

        Holiday.objects.create(
            date=date(2099, 1, 6),
            description='Legacy holiday',
        )

        listing = client.get('/api/v1/menus/holidays')
        self.assertEqual(listing.status_code, 200, listing.data)

        rows = {row['date']: row for row in listing.data['results']}

        self.assertEqual(
            rows[self.day.isoformat()]['created_by'],
            response.data['created_by'],
        )
        self.assertIsNone(rows['2099-01-06']['created_by'])

    def test_database_rejects_holiday_identity_updates(self):
        from django.db import IntegrityError, transaction

        holiday = Holiday.objects.create(
            date=self.day,
            description='Database identity guard',
            created_by=self.hr,
        )

        with self.assertRaises(IntegrityError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                created_by=self.employee,
            )

        with self.assertRaises(IntegrityError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                date=date(2099, 1, 7),
            )

        holiday.refresh_from_db()
        self.assertEqual(holiday.created_by_id, self.hr.pk)
        self.assertEqual(holiday.date, self.day)

    def test_database_allows_description_but_protects_legacy_creator(self):
        from django.db import IntegrityError, transaction

        holiday = Holiday.objects.create(
            date=self.day,
            description='Original description',
        )

        self.assertIsNone(holiday.created_by_id)

        updated = Holiday.objects.filter(pk=holiday.pk).update(
            description='Updated description',
        )
        self.assertEqual(updated, 1)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Holiday.objects.filter(pk=holiday.pk).update(
                created_by=self.hr,
            )

        holiday.refresh_from_db()
        self.assertEqual(holiday.description, 'Updated description')
        self.assertIsNone(holiday.created_by_id)

    def test_cancel_holiday_preview_is_read_only_and_uses_snapshot(self):
        from datetime import date
        from unittest.mock import patch

        reservation = ReservationService.create(
            self.employee,
            [{'menu': self.menu, 'building': self.building}],
            cutoff_hour=10,
        )[0]

        original_total = reservation.total_price

        holiday = Holiday.objects.create(
            date=self.day,
            description='Preview historical restoration',
            created_by=self.hr,
        )

        Food.objects.filter(pk=self.menu.food_id).update(
            price=900_000,
        )

        reservation.refresh_from_db()
        self.assertEqual(reservation.status, Reservation.Status.CANCELLED)
        self.assertEqual(reservation.items.count(), 2)

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with patch(
            'django.utils.timezone.localdate',
            return_value=date(2100, 1, 1),
        ):
            response = client.get(f'/api/v1/menus/holidays/{holiday.pk}/cancel-preview')

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['id'], holiday.pk)
        self.assertEqual(response.data['date'], self.day.isoformat())
        self.assertEqual(response.data['reservation_count'], 1)
        self.assertEqual(response.data['affected_users'], 1)
        self.assertEqual(response.data['total_toman'], original_total)

        holiday.refresh_from_db()
        reservation.refresh_from_db()

        self.assertTrue(holiday.is_active)
        self.assertIsNone(holiday.cancelled_by_id)
        self.assertIsNone(holiday.cancelled_at)

        self.assertEqual(reservation.status, Reservation.Status.CANCELLED)
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)

        current = reservation.current_item
        self.assertTrue(current.is_cancelled)
        self.assertEqual(current.cancelled_by_holiday_id, holiday.pk)

    def test_cancel_holiday_api_restores_reservation(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        reservation = ReservationService.create(
            self.employee,
            [{'menu': self.menu, 'building': self.building}],
            cutoff_hour=10,
        )[0]

        holiday = Holiday.objects.create(
            date=self.day,
            description='Holiday cancellation API',
            created_by=self.hr,
        )

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
        ):
            response = client.post(
                f'/api/v1/menus/holidays/{holiday.pk}/cancel',
                {},
                format='json',
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['restored_count'], 1)

        holiday.refresh_from_db()
        reservation.refresh_from_db()

        self.assertFalse(holiday.is_active)
        self.assertEqual(holiday.cancelled_by_id, self.hr.pk)
        self.assertEqual(reservation.status, Reservation.Status.RESERVED)
        self.assertEqual(reservation.items.count(), 3)

    def test_cancel_holiday_publishes_notification_after_commit(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        from core.notifications import publish_system_notification

        reservation = ReservationService.create(
            self.employee,
            [{'menu': self.menu, 'building': self.building}],
            cutoff_hour=10,
        )[0]

        holiday = Holiday.objects.create(
            date=self.day,
            description='Holiday notification verification',
            created_by=self.hr,
        )

        original_notification = publish_system_notification(
            event_key=f'holiday:{holiday.pk}',
            title='اطلاعیه تعطیلی',
            message='روز تعطیل اعلام شده است.',
            send_to_all=True,
        )

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
            ),
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = client.post(
                f'/api/v1/menus/holidays/{holiday.pk}/cancel',
                {},
                format='json',
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['restored_count'], 1)

        original_notification.refresh_from_db()
        self.assertFalse(original_notification.is_active)

        notification = Notification.objects.get(
            event_key=f'holiday-cancelled:{holiday.pk}',
        )

        self.assertTrue(notification.is_active)
        self.assertTrue(notification.send_to_all)
        self.assertIn('لغو', notification.title)
        self.assertIn('بازگردانده', notification.message)

        self.assertTrue(
            NotificationRecipient.objects.filter(
                notification=notification,
                user=self.employee,
            ).exists()
        )

        holiday.refresh_from_db()
        reservation.refresh_from_db()

        self.assertFalse(holiday.is_active)
        self.assertEqual(reservation.status, Reservation.Status.RESERVED)

    def test_employee_cannot_cancel_holiday(self):
        holiday = Holiday.objects.create(
            date=self.day,
            description='Permission verification',
            created_by=self.hr,
        )

        client = APIClient()
        client.force_authenticate(user=self.employee)

        response = client.post(
            f'/api/v1/menus/holidays/{holiday.pk}/cancel',
            {},
            format='json',
        )

        self.assertEqual(response.status_code, 403)

        holiday.refresh_from_db()
        self.assertTrue(holiday.is_active)

    def test_holiday_state_cannot_change_via_direct_save(self):
        from django.core.exceptions import ValidationError

        holiday = Holiday.objects.create(
            date=self.day,
            description='State protection',
            created_by=self.hr,
        )

        holiday.is_active = False
        with self.assertRaises(ValidationError):
            holiday.save()

        holiday.refresh_from_db()
        self.assertTrue(holiday.is_active)

        holiday.cancelled_by = self.hr
        with self.assertRaises(ValidationError):
            holiday.save()

        holiday.refresh_from_db()
        self.assertIsNone(holiday.cancelled_by_id)

        holiday.description = 'Updated description'
        holiday.save()
        holiday.refresh_from_db()

        self.assertEqual(holiday.description, 'Updated description')
        self.assertTrue(holiday.is_active)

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
                'food.views.holidays.Holiday.objects.create',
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
            constraint_name='unique_active_holiday_date',
        )

        database_error = IntegrityError('duplicate key')
        database_error.__cause__ = driver_error

        client = APIClient()
        client.force_authenticate(user=self.hr)

        with patch(
            'food.views.holidays.Holiday.objects.create',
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

    def test_api_can_recreate_revoked_holiday(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        client = APIClient()
        client.force_authenticate(user=self.hr)

        url = '/api/v1/menus/holidays'

        payload = {
            'date': self.day.isoformat(),
            'description': 'تعطیلی اول',
        }

        first = client.post(url, payload, format='json')

        self.assertEqual(first.status_code, 201, first.data)
        first_id = first.data['id']

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
        ):
            cancelled = client.post(
                f'{url}/{first_id}/cancel',
                {},
                format='json',
            )

        self.assertEqual(cancelled.status_code, 200, cancelled.data)

        preview = client.get(
            f'{url}/preview',
            {'date': self.day.isoformat()},
        )

        self.assertEqual(preview.status_code, 200)
        self.assertFalse(preview.data['is_holiday'])

        payload['description'] = 'تعطیلی دوم'

        second = client.post(url, payload, format='json')

        self.assertEqual(second.status_code, 201, second.data)
        second_id = second.data['id']

        self.assertNotEqual(first_id, second_id)

        duplicate = client.post(url, payload, format='json')
        self.assertEqual(duplicate.status_code, 400, duplicate.data)

        first_holiday = Holiday.objects.get(pk=first_id)
        second_holiday = Holiday.objects.get(pk=second_id)

        self.assertFalse(first_holiday.is_active)
        self.assertTrue(second_holiday.is_active)
        self.assertEqual(first_holiday.cancelled_by_id, self.hr.pk)

        self.assertEqual(
            Holiday.objects.filter(date=self.day).count(),
            2,
        )

        self.assertEqual(
            Holiday.objects.filter(
                date=self.day,
                is_active=True,
            ).count(),
            1,
        )

        history = client.get(url)
        self.assertEqual(history.status_code, 200)

        rows = {row['id']: row for row in history.data['results']}

        self.assertFalse(rows[first_id]['is_active'])
        self.assertTrue(rows[second_id]['is_active'])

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

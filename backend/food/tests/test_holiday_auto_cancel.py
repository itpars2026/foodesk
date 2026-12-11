from rest_framework.exceptions import ValidationError

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.test import TestCase

from datetime import UTC, date

from core.models import Building
from food.models import (
    Drink,
    Food,
    Holiday,
    Menu,
    MenuCategory,
    Reservation,
    Side,
)
from food.services import (
    ReservationService,
    is_reservation_window_open,
)
from food.tests import prepare_monthly_prices


class HolidayAutoCancelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.day = date(2099, 1, 5)
        cls.user = get_user_model().objects.create_user(
            username='holiday-test',
            password='test-password',
        )
        cls.building = Building.objects.create(
            number='07',
            is_active=True,
        )
        cls.food = Food.objects.create(
            name='Holiday test food',
            price=100_000,
            container_price=10_000,
        )
        cls.side = Side.objects.create(
            name='Holiday test side',
            price=20_000,
        )
        cls.drink = Drink.objects.create(
            name='Holiday test drink',
            price=15_000,
        )
        cls.second_side = Side.objects.create(
            name='Holiday second side',
            price=12_000,
        )
        cls.second_drink = Drink.objects.create(
            name='Holiday second drink',
            price=8_000,
        )

        cls.menus = [
            Menu.objects.create(
                category=MenuCategory.objects.create(
                    name=f'Holiday category {i}',
                    slug=f'holiday-category-{i}',
                ),
                date=cls.day,
                food=cls.food,
            )
            for i in range(2)
        ]

        prepare_monthly_prices(*cls.menus)

    def create_reservations(self):
        return ReservationService.create(
            self.user,
            [
                {
                    'menu': menu,
                    'building': self.building,
                    'side': self.side,
                    'drink': self.drink,
                }
                for menu in self.menus
            ],
            cutoff_hour=10,
        )

    def test_holiday_cancels_every_category_and_zeroes_cost(self):
        reservations = self.create_reservations()

        for reservation in reservations:
            self.assertEqual(reservation.total_price, 145_000)

        Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        for reservation in reservations:
            reservation.refresh_from_db()

            self.assertEqual(
                reservation.status,
                Reservation.Status.CANCELLED,
            )
            self.assertEqual(reservation.total_price, 0)
            self.assertEqual(reservation.items.count(), 2)

            current = reservation.current_item
            self.assertTrue(current.is_cancelled)
            self.assertEqual(current.total_price, 0)
            self.assertEqual(current.side_items.count(), 1)
            self.assertEqual(current.drink_items.count(), 1)
            self.assertEqual(current.food_price, 110_000)

    def test_auto_cancel_records_its_holiday(self):
        reservations = self.create_reservations()
        holiday = Holiday.objects.create(
            date=self.day,
            description='Holiday attribution',
        )

        for reservation in reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.status, Reservation.Status.CANCELLED)
            self.assertEqual(reservation.items.count(), 2)

            original = reservation.items.filter(is_current=False).get()
            cancelled = reservation.items.get(is_current=True)

            self.assertIsNone(original.cancelled_by_holiday_id)
            self.assertTrue(cancelled.is_cancelled)
            self.assertEqual(cancelled.cancelled_by_holiday_id, holiday.pk)

    def restore_past_holiday(self, holiday):
        from datetime import datetime
        from unittest.mock import patch

        from food.services import restore_reservations_for_cancelled_holiday

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
        ):
            return restore_reservations_for_cancelled_holiday(
                holiday.pk,
                cancelled_by=self.user,
            )

    def test_repeated_holiday_cycles_preserve_financial_history(self):
        manual, automatic = self.create_reservations()

        ReservationService.revise(
            manual,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        manual.refresh_from_db()
        manual_item_id = manual.current_item.pk

        self.assertEqual(manual.total_price, 0)
        self.assertEqual(automatic.total_price, 145_000)

        holiday_ids = []

        for cycle in range(2):
            holiday = Holiday.objects.create(
                date=self.day,
                description=f'Holiday cycle {cycle + 1}',
                created_by=self.user,
            )

            holiday_ids.append(holiday.pk)

            automatic.refresh_from_db()

            self.assertEqual(
                automatic.status,
                Reservation.Status.CANCELLED,
            )
            self.assertEqual(automatic.total_price, 0)
            self.assertEqual(
                automatic.current_item.cancelled_by_holiday_id,
                holiday.pk,
            )
            self.assertEqual(
                automatic.items.count(),
                2 + cycle * 2,
            )

            Food.objects.filter(pk=self.food.pk).update(price=900_000)
            Side.objects.filter(pk=self.side.pk).update(price=90_000)
            Drink.objects.filter(pk=self.drink.pk).update(price=80_000)

            self.assertEqual(self.restore_past_holiday(holiday), 1)

            holiday.refresh_from_db()
            automatic.refresh_from_db()
            manual.refresh_from_db()

            self.assertFalse(holiday.is_active)
            self.assertEqual(holiday.cancelled_by_id, self.user.pk)
            self.assertIsNotNone(holiday.cancelled_at)

            self.assertEqual(
                automatic.status,
                Reservation.Status.RESERVED,
            )
            self.assertEqual(automatic.total_price, 145_000)
            self.assertEqual(
                automatic.items.count(),
                3 + cycle * 2,
            )

            current = automatic.current_item

            self.assertFalse(current.is_cancelled)
            self.assertIsNone(current.cancelled_by_holiday_id)
            self.assertEqual(current.food_price, 110_000)
            self.assertEqual(current.building_id, self.building.pk)
            self.assertEqual(current.side_items.count(), 1)
            self.assertEqual(current.drink_items.count(), 1)
            self.assertEqual(current.side_items.get().unit_price, 20_000)
            self.assertEqual(current.drink_items.get().unit_price, 15_000)

            self.assertEqual(manual.total_price, 0)
            self.assertEqual(manual.items.count(), 2)
            self.assertEqual(manual.current_item.pk, manual_item_id)
            self.assertEqual(
                manual.status,
                Reservation.Status.CANCELLED,
            )

        self.assertEqual(len(set(holiday_ids)), 2)

        self.assertEqual(
            Holiday.objects.filter(date=self.day).count(),
            2,
        )

        self.assertFalse(
            Holiday.objects.filter(
                date=self.day,
                is_active=True,
            ).exists()
        )

        self.assertEqual(automatic.items.count(), 5)
        self.assertEqual(
            automatic.items.filter(is_current=True).count(),
            1,
        )

        self.assertSetEqual(
            set(
                automatic.items.filter(
                    is_cancelled=True,
                ).values_list(
                    'cancelled_by_holiday_id',
                    flat=True,
                )
            ),
            set(holiday_ids),
        )

    def test_restore_holiday_preserves_original_snapshot(self):
        reservations = self.create_reservations()

        holiday = Holiday.objects.create(
            date=self.day,
            description='Holiday to restore',
        )

        Food.objects.filter(pk=self.food.pk).update(price=900_000)
        Side.objects.filter(pk=self.side.pk).update(price=90_000)
        Drink.objects.filter(pk=self.drink.pk).update(price=80_000)

        restored_count = self.restore_past_holiday(holiday)
        self.assertEqual(restored_count, 2)

        holiday.refresh_from_db()
        self.assertFalse(holiday.is_active)
        self.assertEqual(holiday.cancelled_by_id, self.user.pk)
        self.assertIsNotNone(holiday.cancelled_at)

        for reservation in reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.status, Reservation.Status.RESERVED)
            self.assertEqual(reservation.items.count(), 3)
            self.assertEqual(reservation.total_price, 145_000)

            current = reservation.current_item
            self.assertFalse(current.is_cancelled)
            self.assertIsNone(current.cancelled_by_holiday_id)
            self.assertEqual(current.food_price, 110_000)
            self.assertEqual(current.building_id, self.building.pk)
            self.assertEqual(current.side_items.count(), 1)
            self.assertEqual(current.drink_items.count(), 1)
            self.assertEqual(current.side_items.first().unit_price, 20_000)
            self.assertEqual(current.drink_items.first().unit_price, 15_000)

    def test_restore_holiday_does_not_restore_manual_cancellation(self):
        reservations = self.create_reservations()

        ReservationService.revise(
            reservations[0],
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        holiday = Holiday.objects.create(
            date=self.day,
            description='Mixed cancellations',
        )

        restored_count = self.restore_past_holiday(holiday)
        self.assertEqual(restored_count, 1)

        reservations[0].refresh_from_db()
        reservations[1].refresh_from_db()

        self.assertEqual(
            reservations[0].status,
            Reservation.Status.CANCELLED,
        )
        self.assertEqual(reservations[0].items.count(), 2)
        self.assertEqual(reservations[0].total_price, 0)

        self.assertEqual(
            reservations[1].status,
            Reservation.Status.RESERVED,
        )
        self.assertEqual(reservations[1].items.count(), 3)

    def test_restore_holiday_rolls_back_on_partial_failure(self):
        from unittest.mock import patch

        from food.models import ReservationItem

        reservations = self.create_reservations()
        holiday = Holiday.objects.create(
            date=self.day,
            description='Rollback verification',
        )

        original_create = ReservationItem.objects.create
        create_count = 0

        def fail_on_second_revision(*args, **kwargs):
            nonlocal create_count
            create_count += 1
            if create_count == 2:
                raise RuntimeError('Simulated restoration failure')
            return original_create(*args, **kwargs)

        with (
            patch(
                'food.services.holidays.ReservationItem.objects.create',
                side_effect=fail_on_second_revision,
            ),
            self.assertRaises(RuntimeError),
        ):
            self.restore_past_holiday(holiday)

        self.assertEqual(create_count, 2)

        holiday.refresh_from_db()
        self.assertTrue(holiday.is_active)
        self.assertIsNone(holiday.cancelled_by_id)
        self.assertIsNone(holiday.cancelled_at)

        for reservation in reservations:
            reservation.refresh_from_db()

            self.assertEqual(
                reservation.status,
                Reservation.Status.CANCELLED,
            )
            self.assertEqual(reservation.total_price, 0)
            self.assertEqual(reservation.items.count(), 2)

            current = reservation.current_item
            self.assertTrue(current.is_current)
            self.assertTrue(current.is_cancelled)
            self.assertEqual(
                current.cancelled_by_holiday_id,
                holiday.pk,
            )

    def test_failed_restore_does_not_publish_cancellation_notification(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        from core.models import Notification
        from core.notifications import publish_system_notification
        from food.services import restore_reservations_for_cancelled_holiday

        reservations = self.create_reservations()

        holiday = Holiday.objects.create(
            date=self.day,
            description='Failed restoration notification check',
        )

        original_notification = publish_system_notification(
            event_key=f'holiday:{holiday.pk}',
            title='اطلاعیه تعطیلی',
            message='تعطیلی سازمانی',
            send_to_all=True,
        )

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=datetime(2100, 1, 1, 12, tzinfo=UTC),
            ),
            patch(
                'food.services.holidays.ReservationItem.objects.create',
                side_effect=RuntimeError('Simulated database failure'),
            ),
            self.captureOnCommitCallbacks(execute=True) as callbacks,
            self.assertRaises(RuntimeError),
        ):
            restore_reservations_for_cancelled_holiday(
                holiday.pk,
                cancelled_by=self.user,
            )

        self.assertEqual(callbacks, [])

        original_notification.refresh_from_db()
        self.assertTrue(original_notification.is_active)

        self.assertFalse(
            Notification.objects.filter(
                event_key=f'holiday-cancelled:{holiday.pk}',
            ).exists()
        )

        holiday.refresh_from_db()
        self.assertTrue(holiday.is_active)
        self.assertIsNone(holiday.cancelled_by_id)
        self.assertIsNone(holiday.cancelled_at)

        for reservation in reservations:
            reservation.refresh_from_db()
            self.assertEqual(
                reservation.status,
                Reservation.Status.CANCELLED,
            )
            self.assertEqual(reservation.items.count(), 2)

    def test_restore_holiday_cannot_run_twice(self):
        from rest_framework.exceptions import ValidationError

        reservations = self.create_reservations()

        holiday = Holiday.objects.create(
            date=self.day,
            description='Single restoration',
        )

        self.assertEqual(self.restore_past_holiday(holiday), 2)

        with self.assertRaises(ValidationError):
            self.restore_past_holiday(holiday)

        for reservation in reservations:
            self.assertEqual(reservation.items.count(), 3)

    def test_repeated_holiday_save_does_not_duplicate_revisions(self):
        reservations = self.create_reservations()

        holiday = Holiday.objects.create(
            date=self.day,
            description='تعطیلی',
        )

        holiday.description = 'تعطیلی سازمان'
        holiday.save()

        for reservation in reservations:
            self.assertEqual(reservation.items.count(), 2)

    def test_holiday_blocks_new_reservations(self):
        Holiday.objects.create(
            date=self.day,
            description='تعطیلی',
        )

        self.assertFalse(is_reservation_window_open(self.menus[0], 10))

        with self.assertRaises(ValidationError):
            self.create_reservations()

        self.assertEqual(Reservation.objects.count(), 0)

    def test_weekly_api_exposes_holiday_status(self):
        from django.urls import reverse

        self.client.force_login(self.user)

        Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        response = self.client.get(
            reverse('reservation-weekly'),
            {'start': self.day.isoformat()},
        )

        self.assertEqual(response.status_code, 200)

        rows = response.json()

        self.assertEqual(len(rows), 2)
        self.assertTrue(all(row['is_holiday'] for row in rows))
        self.assertTrue(all(row['holiday_description'] == 'تعطیلی سازمان' for row in rows))
        self.assertTrue(all(not row['can_reserve'] for row in rows))
        self.assertTrue(all(row['status'] == 'hol' for row in rows))

        holiday = Holiday.objects.get(
            date=self.day,
            is_active=True,
        )

        self.restore_past_holiday(holiday)

        response = self.client.get(
            reverse('reservation-weekly'),
            {'start': self.day.isoformat()},
        )

        self.assertEqual(response.status_code, 200)

        rows = response.json()

        self.assertEqual(len(rows), 2)
        self.assertTrue(all(row['status'] == 'avl' for row in rows))
        self.assertTrue(all(not row['is_holiday'] for row in rows))
        self.assertTrue(all(row['holiday_description'] is None for row in rows))

    def test_existing_holiday_date_cannot_be_changed(self):
        holiday = Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        holiday.date = date(2099, 1, 6)

        with self.assertRaises(DjangoValidationError):
            holiday.save()

        holiday.refresh_from_db()
        self.assertEqual(holiday.date, self.day)
        self.assertFalse(Holiday.objects.filter(date=date(2099, 1, 6)).exists())

    def test_holiday_admin_form_locks_existing_date(self):
        from food.forms import HolidayAdminForm

        holiday = Holiday.objects.create(
            date=self.day,
            description='تعطیلی اولیه',
        )

        edit_form = HolidayAdminForm(instance=holiday)

        self.assertTrue(edit_form.fields['date'].disabled)
        self.assertFalse(edit_form.fields['description'].disabled)

        # A forged POST must not change the stored holiday date.
        form = HolidayAdminForm(
            data={
                'date': '1405/09/12',
                'description': 'توضیحات ویرایش‌شده',
            },
            instance=holiday,
        )

        self.assertTrue(form.is_valid(), form.errors)

        saved = form.save()
        saved.refresh_from_db()

        self.assertEqual(saved.date, self.day)
        self.assertEqual(
            saved.description,
            'توضیحات ویرایش‌شده',
        )

    def test_new_holiday_admin_form_allows_date_selection(self):
        from food.forms import HolidayAdminForm

        form = HolidayAdminForm()

        self.assertFalse(form.fields['date'].disabled)

    def test_holiday_removes_cost_from_management_report(self):
        from types import SimpleNamespace

        from food.views import DailyReportViewSet

        closed_reservations = self.create_reservations()

        next_day = date(2099, 1, 6)
        next_menu = Menu.objects.create(
            category=self.menus[0].category,
            date=next_day,
            food=self.food,
        )

        active_reservation = ReservationService.create(
            self.user,
            [
                {
                    'menu': next_menu,
                    'building': self.building,
                    'side': self.side,
                    'drink': self.drink,
                }
            ],
            cutoff_hour=10,
        )[0]

        Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        request = SimpleNamespace(
            query_params={
                'from': self.day.isoformat(),
                'to': next_day.isoformat(),
            }
        )

        rows = DailyReportViewSet()._report_data(request)

        closed_rows = [row for row in rows if row['date'] == self.day]
        active_rows = [row for row in rows if row['date'] == next_day]

        self.assertEqual(len(closed_rows), 2)
        self.assertEqual(
            sum(row['total_toman'] for row in closed_rows),
            0,
        )
        self.assertEqual(
            sum(row['food_quantity'] for row in closed_rows),
            0,
        )
        self.assertEqual(
            sum(row['cancelled_count'] for row in closed_rows),
            2,
        )

        self.assertEqual(len(active_rows), 1)
        self.assertEqual(active_rows[0]['total_toman'], 145_000)

        active_reservation.refresh_from_db()
        self.assertEqual(
            active_reservation.status,
            Reservation.Status.RESERVED,
        )
        self.assertEqual(active_reservation.total_price, 145_000)

        for reservation in closed_reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.total_price, 0)

    def test_holiday_effective_menu_status_and_daily_excel(self):
        from django.test import override_settings

        from datetime import timedelta
        from io import BytesIO

        from openpyxl import load_workbook

        from food.excel.exports.daily import export_daily_excel
        from food.menu_status import effective_menu_status
        from food.models import MenuStatus

        def assert_reserved_excel():
            with override_settings(MONTHLY_SUBSIDY_ENABLED=False):
                response = export_daily_excel(self.day, self.day)

            workbook = load_workbook(
                BytesIO(response.content),
                read_only=True,
                data_only=True,
            )

            try:
                sheets = (
                    ('جزئیات رزرو', 5),
                    ('سفارش', 3),
                    ('تحویل ساختمان‌ها', 4),  # noqa: RUF001
                )

                for sheet_name, quantity_index in sheets:
                    with self.subTest(sheet=sheet_name):
                        rows = list(workbook[sheet_name].values)

                        self.assertEqual(rows[0][-1], 'وضعیت رزرو')
                        self.assertGreater(len(rows), 1)
                        self.assertTrue(all(row[-1] == 'رزرو شده' for row in rows[1:]))
                        self.assertEqual(
                            sum(row[quantity_index] for row in rows[1:]),
                            2,
                        )
            finally:
                workbook.close()

        reservations = self.create_reservations()
        assert_reserved_excel()

        holiday = Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        empty_day = self.day + timedelta(days=1)

        Holiday.objects.create(
            date=empty_day,
            description='تعطیلی بدون منو',
        )

        for menu in self.menus:
            menu.refresh_from_db()

            self.assertEqual(menu.status, MenuStatus.AVAILABLE)
            self.assertEqual(
                effective_menu_status(menu),
                MenuStatus.HOLIDAY,
            )

        with override_settings(MONTHLY_SUBSIDY_ENABLED=False):
            response = export_daily_excel(
                self.day,
                empty_day,
            )

        workbook = load_workbook(
            BytesIO(response.content),
            read_only=True,
            data_only=True,
        )

        try:
            sheets = (
                ('جزئیات رزرو', 5),
                ('سفارش', 3),
                ('تحویل ساختمان‌ها', 4),  # noqa: RUF001
            )

            for sheet_name, quantity_index in sheets:
                with self.subTest(sheet=sheet_name):
                    rows = list(
                        workbook[sheet_name].iter_rows(
                            values_only=True,
                        )
                    )

                    self.assertEqual(
                        rows[0][-1],
                        'وضعیت رزرو',
                    )

                    # Two menu categories and one day without menu.
                    self.assertEqual(len(rows), 4)

                    for row in rows[1:]:
                        self.assertEqual(
                            row[-1],
                            'تعطیل سازمانی',
                        )

                        self.assertTrue(all(value == 0 for value in row[quantity_index:-1]))

                    self.assertTrue(any('بدون منو' in row for row in rows[1:]))

        finally:
            workbook.close()

        for reservation in reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.total_price, 0)

        self.restore_past_holiday(holiday)

        for menu in self.menus:
            menu.refresh_from_db()
            self.assertEqual(
                effective_menu_status(menu),
                MenuStatus.AVAILABLE,
            )

        for reservation in reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.total_price, 145_000)

        assert_reserved_excel()

    def test_holiday_history_excel_preserves_cancellation_reason(self):
        from django.test import override_settings

        from io import BytesIO

        from openpyxl import load_workbook

        from food.excel.exports.history import export_full_history

        reservations = self.create_reservations()

        manual = reservations[0]
        automatic = reservations[1]

        ReservationService.revise(
            manual,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        holiday = Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        def export_workbook():
            with override_settings(MONTHLY_SUBSIDY_ENABLED=False):
                response = export_full_history(
                    Reservation.objects.filter(user=self.user),
                    str(self.user.pk),
                )

            return load_workbook(
                BytesIO(response.content),
                read_only=True,
                data_only=True,
            )

        workbook = export_workbook()

        try:
            summary = list(workbook['خلاصه ماهانه'].values)
            totals = dict(zip(summary[0], summary[1], strict=True))

            self.assertEqual(totals['رزرو لغوشده'], 2)
            self.assertEqual(totals['لغوشده به علت تعطیلی'], 1)
            self.assertEqual(totals['جمع کل (تومان)'], 0)

            details = list(workbook['جزئیات رزروها'].values)

            reasons = {row[1]: row[-1] for row in details[1:]}

            self.assertEqual(
                reasons[automatic.pk],
                'تعطیل سازمانی',
            )
            self.assertEqual(
                reasons[manual.pk],
                'علت ثبت نشده',
            )

        finally:
            workbook.close()

        self.restore_past_holiday(holiday)

        workbook = export_workbook()

        try:
            summary = list(workbook['خلاصه ماهانه'].values)
            totals = dict(zip(summary[0], summary[1], strict=True))

            self.assertEqual(totals['رزرو فعال'], 1)
            self.assertEqual(totals['رزرو لغوشده'], 1)
            self.assertEqual(totals['لغوشده به علت تعطیلی'], 0)
            self.assertEqual(totals['جمع کل (تومان)'], 145_000)

            versions = list(
                workbook['تاریخچه ویرایش‌ها'].values  # noqa: RUF001
            )

            self.assertTrue(any(row[1] == automatic.pk and row[-1] == 'تعطیل سازمانی' for row in versions[1:]))

        finally:
            workbook.close()

    def test_holiday_monthly_excel_excludes_cancelled_costs(self):
        from django.test import override_settings

        from io import BytesIO

        from openpyxl import load_workbook

        from food.excel.exports.history import export_full_history

        # Two reservations on the day that will be closed.
        closed_reservations = self.create_reservations()

        # One reservation remains active on another day.
        next_day = date(2099, 1, 6)
        next_menu = Menu.objects.create(
            category=self.menus[0].category,
            date=next_day,
            food=self.food,
        )

        active = ReservationService.create(
            self.user,
            [
                {
                    'menu': next_menu,
                    'building': self.building,
                    'side': self.side,
                    'drink': self.drink,
                }
            ],
            cutoff_hour=10,
        )[0]

        Holiday.objects.create(
            date=self.day,
            description='تعطیلی سازمان',
        )

        # Test the real Excel export without requiring subsidy settings.
        with override_settings(MONTHLY_SUBSIDY_ENABLED=False):
            response = export_full_history(
                Reservation.objects.filter(user=self.user),
                str(self.user.pk),
            )

        self.assertEqual(response.status_code, 200)

        workbook = load_workbook(
            BytesIO(response.content),
            read_only=True,
            data_only=True,
        )

        try:
            self.assertEqual(
                workbook.sheetnames,
                [
                    'خلاصه ماهانه',
                    'جزئیات رزروها',
                    'تاریخچه ویرایش‌ها',  # noqa: RUF001
                ],
            )

            summary = workbook['خلاصه ماهانه']
            rows = list(summary.iter_rows(values_only=True))

            # Header plus one Jalali month.
            self.assertEqual(len(rows), 2)

            values = dict(zip(rows[0], rows[1], strict=True))

            self.assertEqual(values['رزرو فعال'], 1)
            self.assertEqual(values['رزرو لغوشده'], 2)
            self.assertEqual(values['تعداد غذا'], 1)

            self.assertEqual(values['مبلغ غذا (تومان)'], 110_000)
            self.assertEqual(values['مبلغ پیش‌غذا (تومان)'], 20_000)
            self.assertEqual(values['مبلغ نوشیدنی (تومان)'], 15_000)
            self.assertEqual(values['جمع مخلفات (تومان)'], 35_000)
            self.assertEqual(values['جمع کل (تومان)'], 145_000)

            # Three current reservations must remain visible.
            details = list(workbook['جزئیات رزروها'].iter_rows(values_only=True))
            self.assertGreaterEqual(len(details), 4)

            # Historical revisions must not be deleted.
            versions = list(workbook['تاریخچه ویرایش‌ها'].iter_rows(values_only=True))  # noqa: RUF001
            self.assertGreaterEqual(len(versions), 6)

        finally:
            workbook.close()

        for reservation in closed_reservations:
            reservation.refresh_from_db()
            self.assertEqual(reservation.total_price, 0)
            self.assertEqual(reservation.items.count(), 2)

        active.refresh_from_db()
        self.assertEqual(
            active.status,
            Reservation.Status.RESERVED,
        )
        self.assertEqual(active.total_price, 145_000)

    def test_weekly_holidays_api_includes_days_without_menu(self):
        from django.urls import reverse

        from datetime import timedelta

        self.client.force_login(self.user)

        closed_day = self.day + timedelta(days=1)

        self.assertFalse(Menu.objects.filter(date=closed_day).exists())

        Holiday.objects.create(
            date=closed_day,
            description='تعطیلی بدون منو',
        )

        response = self.client.get(
            reverse('reservation-weekly-holidays'),
            {'start': self.day.isoformat()},
        )

        self.assertEqual(
            response.status_code,
            200,
            response.content,
        )

        self.assertEqual(
            response.json(),
            [
                {
                    'date': closed_day.isoformat(),
                    'description': 'تعطیلی بدون منو',
                }
            ],
        )

    def test_holiday_preserves_multi_selection_snapshots(self):
        second_side = self.second_side
        second_drink = self.second_drink

        reservation = ReservationService.create(
            self.user,
            [
                {
                    'menu': self.menus[0],
                    'building': self.building,
                    'sides': [
                        {'side': self.side, 'quantity': 2},
                        {'side': second_side, 'quantity': 1},
                    ],
                    'drinks': [
                        {'drink': self.drink, 'quantity': 1},
                        {'drink': second_drink, 'quantity': 2},
                    ],
                }
            ],
            cutoff_hour=10,
        )[0]

        before = reservation.current_item

        expected_sides = sorted(before.side_items.values_list('side_id', 'quantity', 'unit_price'))
        expected_drinks = sorted(before.drink_items.values_list('drink_id', 'quantity', 'unit_price'))

        Holiday.objects.create(
            date=self.day,
            description='تعطیلی چندانتخابی',
        )

        reservation.refresh_from_db()
        current = reservation.current_item

        self.assertEqual(reservation.status, Reservation.Status.CANCELLED)
        self.assertTrue(current.is_cancelled)
        self.assertEqual(current.total_price, 0)
        self.assertEqual(reservation.total_price, 0)

        self.assertEqual(
            sorted(current.side_items.values_list('side_id', 'quantity', 'unit_price')),
            expected_sides,
        )
        self.assertEqual(
            sorted(current.drink_items.values_list('drink_id', 'quantity', 'unit_price')),
            expected_drinks,
        )
        before.refresh_from_db()
        self.assertFalse(before.is_current)
        self.assertEqual(reservation.items.count(), 2)

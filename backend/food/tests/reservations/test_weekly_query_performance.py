from rest_framework.test import APIClient

from django.contrib.auth.models import Group
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from datetime import date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import patch

from core.models import Building, CustomUser
from core.roles import VIEWER_ROLE
from food.models import (
    Drink,
    Food,
    Holiday,
    Menu,
    MenuCategory,
    MenuStatus,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.selectors.menus import (
    weekly_menus,
    weekly_reservation_windows,
)
from food.serializers.weekly import WeeklyMenuSerializer
from food.services.deadlines import is_reservation_window_open
from food.tests import prepare_monthly_prices

DAY = date(2099, 1, 5)


class WeeklyQueryPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = CustomUser.objects.create_user(
            username='weekly-performance-owner',
        )
        cls.other = CustomUser.objects.create_user(
            username='weekly-performance-other',
        )
        cls.building = Building.objects.create(number='2101')

        cls.food = Food.objects.create(
            name='Weekly food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Weekly side',
            price=20000,
        )

        cls.drink = Drink.objects.create(
            name='Weekly drink',
            price=10000,
        )

        cls.menus = []

        for index in range(12):
            category = MenuCategory.objects.create(
                name=f'Weekly category {index}',
                slug=f'weekly-performance-{index}',
                sort_order=index,
            )

            cls.menus.append(
                Menu.objects.create(
                    date=DAY,
                    food=cls.food,
                    category=category,
                )
            )

        prepare_monthly_prices(*cls.menus)

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)
        self.now = timezone.make_aware(
            datetime(2099, 1, 1, 8),
            timezone.get_default_timezone(),
        )

    def make_revision(self, reservation, quantity):
        item = ReservationItem.objects.create(
            reservation=reservation,
            building=self.building,
            building_number_snapshot=self.building.number,
            food_price=110000,
            food_quantity=quantity,
            is_sealed=False,
        )

        ReservationSideItem.objects.create(
            reservation_item=item,
            side=self.side,
            quantity=2,
            unit_price=20000,
        )

        ReservationDrinkItem.objects.create(
            reservation_item=item,
            drink=self.drink,
            quantity=1,
            unit_price=10000,
        )

        item.is_sealed = True
        item.save(update_fields=('is_sealed',))

        return item

    def make_reservation(self, menu, user=None):
        reservation = Reservation.objects.create(
            user=user or self.owner,
            menu=menu,
        )

        previous = self.make_revision(reservation, 1)

        previous.is_current = False
        previous.save(
            update_fields=('is_current', 'datetime_modified'),
        )

        self.make_revision(reservation, 2)

        return reservation

    def get_weekly(self, start=DAY):
        return self.client.get(
            reverse('reservation-weekly'),
            {'start': start.isoformat()},
        )

    def context(self):
        return {'request': SimpleNamespace(user=self.owner)}

    def test_one_six_and_twelve_menus_use_six_queries(self):
        with patch(
            'food.services.deadlines._local_now',
            return_value=self.now,
        ):
            previous = 0

            for size in (1, 6, 12):
                for menu in self.menus[previous:size]:
                    self.make_reservation(menu)

                previous = size

                queryset = weekly_menus(self.owner, DAY).filter(
                    pk__in=[menu.pk for menu in self.menus[:size]],
                )

                with self.subTest(size=size), self.assertNumQueries(6):
                    menus = list(queryset)

                    windows = weekly_reservation_windows(menus, 10)

                    result = WeeklyMenuSerializer(
                        menus,
                        many=True,
                        context={
                            **self.context(),
                            'weekly_reservation_windows': windows,
                        },
                    ).data

                    self.assertEqual(len(result), size)

    def test_weekly_endpoint_uses_seven_queries(self):
        for menu in self.menus:
            self.make_reservation(menu)

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=self.now,
            ),
            self.assertNumQueries(7),
        ):
            response = self.get_weekly()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 12)

        for row in response.json():
            self.assertTrue(row['can_reserve'])
            self.assertEqual(row['reservation']['total_price'], 270000)
            self.assertEqual(len(row['reservation']['history']), 2)

    def test_serializer_matches_original_prefetch_path(self):
        for menu in self.menus:
            self.make_reservation(menu)

        self.make_reservation(
            self.menus[0],
            user=self.other,
        )

        with patch(
            'food.services.deadlines._local_now',
            return_value=self.now,
        ):
            original = weekly_menus(self.owner, DAY).prefetch_related(None).prefetch_related('reservations__items')

            before = WeeklyMenuSerializer(
                original,
                many=True,
                context=self.context(),
            ).data

            menus = list(weekly_menus(self.owner, DAY))
            windows = weekly_reservation_windows(menus, 10)

            with self.assertNumQueries(0):
                after = WeeklyMenuSerializer(
                    menus,
                    many=True,
                    context={
                        **self.context(),
                        'weekly_reservation_windows': windows,
                    },
                ).data

        self.assertEqual(before, after)

    def test_other_users_are_not_prefetched(self):
        own = self.make_reservation(self.menus[0])

        for index in range(10):
            user = CustomUser.objects.create_user(
                username=f'weekly-other-{index}',
            )
            self.make_reservation(self.menus[0], user=user)

        with self.assertNumQueries(5):
            menu = weekly_menus(
                self.owner,
                DAY,
            ).get(pk=self.menus[0].pk)

        with self.assertNumQueries(0):
            self.assertEqual(
                [row.pk for row in menu.weekly_user_reservations],
                [own.pk],
            )

            self.assertEqual(
                len(menu.weekly_user_reservations[0].history_read_items),
                2,
            )

            self.assertNotIn(
                'reservations',
                menu._prefetched_objects_cache,
            )

    def test_user_without_reservation_does_not_load_other_users(self):
        self.make_reservation(
            self.menus[0],
            user=self.other,
        )

        with self.assertNumQueries(2):
            menu = weekly_menus(
                self.owner,
                DAY,
            ).get(pk=self.menus[0].pk)

        self.assertEqual(menu.weekly_user_reservations, [])

        with self.assertNumQueries(0):
            result = WeeklyMenuSerializer(
                context=self.context(),
            ).get_reservation(menu)

        self.assertIsNone(result)

    def test_cancelled_reservation_history_is_preserved(self):
        from food.services import revise_reservation

        reservation = self.make_reservation(self.menus[0])

        with patch(
            'food.services.deadlines._local_now',
            return_value=self.now,
        ):
            revise_reservation(
                reservation,
                {},
                cancelled=True,
                cutoff_hour=10,
            )

            response = self.get_weekly()

        self.assertEqual(response.status_code, 200)

        row = next(row for row in response.json() if row['id'] == self.menus[0].pk)

        result = row['reservation']

        self.assertEqual(result['status'], Reservation.Status.CANCELLED)
        self.assertEqual(result['total_price'], 0)
        self.assertTrue(result['current_item']['is_cancelled'])
        self.assertEqual(len(result['history']), 3)

    def test_calendar_matches_existing_deadline_service(self):
        dates = [date(2099, 1, 1) + timedelta(days=index) for index in range(14)]

        Holiday.objects.create(
            date=date(2099, 1, 1),
            description='Thursday closure',
        )

        Holiday.objects.create(
            date=date(2099, 1, 3),
            description='Saturday closure',
        )

        Holiday.objects.create(
            date=date(2099, 1, 4),
            description='Sunday closure',
        )

        menus = [
            SimpleNamespace(
                date=day,
                pricing_status='ready',
                effective_status=MenuStatus.AVAILABLE,
            )
            for day in dates
        ]

        for cutoff in (9, 10, 11):
            for day in (
                date(2098, 12, 31),
                date(2099, 1, 1),
                date(2099, 1, 4),
                date(2099, 1, 5),
            ):
                for hour, minute in (
                    (8, 59),
                    (9, 0),
                    (9, 59),
                    (10, 0),
                    (10, 59),
                    (11, 0),
                ):
                    now = timezone.make_aware(
                        datetime.combine(
                            day,
                            datetime(2099, 1, 1, hour, minute).time(),
                        ),
                        timezone.get_default_timezone(),
                    )

                    with (
                        self.subTest(
                            cutoff=cutoff,
                            day=day,
                            hour=hour,
                            minute=minute,
                        ),
                        patch(
                            'food.services.deadlines._local_now',
                            return_value=now,
                        ),
                    ):
                        expected = {menu.date: is_reservation_window_open(menu, cutoff) for menu in menus}

                        with self.assertNumQueries(1):
                            result = weekly_reservation_windows(
                                menus,
                                cutoff,
                            )

                        self.assertEqual(
                            {menu.date: result.get(menu.date, False) for menu in menus},
                            expected,
                        )

    def test_long_consecutive_holidays_do_not_open_window(self):
        for index in range(14):
            Holiday.objects.create(
                date=DAY - timedelta(days=index + 1),
                description=f'Long closure {index}',
            )

        now = timezone.make_aware(
            datetime(2099, 1, 1, 8),
            timezone.get_default_timezone(),
        )

        menu = SimpleNamespace(
            date=DAY,
            pricing_status='ready',
            effective_status=MenuStatus.AVAILABLE,
        )

        with patch(
            'food.services.deadlines._local_now',
            return_value=now,
        ):
            with self.assertNumQueries(1):
                result = weekly_reservation_windows([menu], 10)

            self.assertFalse(result[DAY])
            self.assertFalse(is_reservation_window_open(menu, 10))

    @override_settings(RESERVATION_CUTOFF_HOUR=10)
    def test_exact_cutoff_boundary(self):
        menu = SimpleNamespace(
            date=date(2099, 1, 3),
            pricing_status='ready',
            effective_status=MenuStatus.AVAILABLE,
        )

        for hour, minute, expected in (
            (9, 59, True),
            (10, 0, False),
            (10, 1, False),
        ):
            now = timezone.make_aware(
                datetime(2099, 1, 1, hour, minute),
                timezone.get_default_timezone(),
            )

            with patch(
                'food.services.deadlines._local_now',
                return_value=now,
            ):
                result = weekly_reservation_windows([menu], 10)

            self.assertEqual(result[menu.date], expected)

    def test_empty_and_past_calendar_requires_no_queries(self):
        past = SimpleNamespace(
            date=self.now.date() - timedelta(days=1),
            pricing_status='ready',
            effective_status=MenuStatus.AVAILABLE,
        )

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=self.now,
            ),
            self.assertNumQueries(0),
        ):
            self.assertEqual(weekly_reservation_windows([], 10), {})
            self.assertEqual(weekly_reservation_windows([past], 10), {})

    def test_unavailable_pricing_and_holidays_skip_calendar(self):
        cases = [
            SimpleNamespace(
                date=DAY,
                pricing_status='period_missing',
                effective_status=MenuStatus.AVAILABLE,
            ),
            SimpleNamespace(
                date=DAY,
                pricing_status='period_unlocked',
                effective_status=MenuStatus.AVAILABLE,
            ),
            SimpleNamespace(
                date=DAY,
                pricing_status='price_missing',
                effective_status=MenuStatus.AVAILABLE,
            ),
            SimpleNamespace(
                date=DAY,
                pricing_status='ready',
                effective_status=MenuStatus.HOLIDAY,
            ),
            SimpleNamespace(
                date=DAY,
                pricing_status='ready',
                effective_status=MenuStatus.CANCELLED,
            ),
        ]

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=self.now,
            ),
            self.assertNumQueries(0),
        ):
            self.assertEqual(
                weekly_reservation_windows(cases, 10),
                {},
            )

    def test_weekly_viewer_endpoint_uses_six_queries(self):
        self.owner.groups.add(
            Group.objects.get(name=VIEWER_ROLE),
        )

        for menu in self.menus:
            self.make_reservation(menu)

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=self.now,
            ),
            self.assertNumQueries(6),
        ):
            response = self.get_weekly()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 12)

        for row in response.json():
            self.assertFalse(row['can_reserve'])
            self.assertEqual(
                row['reservation']['total_price'],
                270000,
            )
            self.assertEqual(
                len(row['reservation']['history']),
                2,
            )

    def test_weekly_endpoint_query_count_does_not_scale_with_menus(self):
        previous = 0

        for size in (1, 6, 12):
            for menu in self.menus[previous:size]:
                self.make_reservation(menu)

            previous = size

            selected = weekly_menus(
                self.owner,
                DAY,
            ).filter(
                pk__in=[menu.pk for menu in self.menus[:size]],
            )

            with (
                self.subTest(size=size),
                patch(
                    'food.views.reservations.weekly_menus',
                    return_value=selected,
                ),
                patch(
                    'food.services.deadlines._local_now',
                    return_value=self.now,
                ),
                self.assertNumQueries(7),
            ):
                response = self.get_weekly()

            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.json()), size)
            self.assertTrue(
                all(row['can_reserve'] for row in response.json()),
            )

    def test_weekly_viewer_skips_deadline_calculation(self):
        self.owner.groups.add(
            Group.objects.get(name=VIEWER_ROLE),
        )

        with patch(
            'food.views.reservations.weekly_reservation_windows',
        ) as calculate_windows:
            response = self.get_weekly()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 12)
        calculate_windows.assert_not_called()

        self.assertTrue(
            all(not row['can_reserve'] for row in response.json()),
        )

    def test_denied_serializer_context_requires_no_queries(self):
        serializer = WeeklyMenuSerializer(
            context={
                'can_modify_reservations': False,
            },
        )

        with self.assertNumQueries(0):
            self.assertFalse(
                serializer.get_can_reserve(self.menus[0]),
            )

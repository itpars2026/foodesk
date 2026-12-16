from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase

from datetime import date
from threading import Event, Thread

from core.models import Building
from food.models import Food, Holiday, Menu, MenuCategory, Reservation
from food.services import ReservationService
from food.tests import prepare_monthly_prices


class HolidayConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.day = date(2099, 1, 5)
        self.user = get_user_model().objects.create_user(
            username='holiday-concurrency',
            password='test-password',
        )
        self.building = Building.objects.create(
            number='07',
            is_active=True,
        )
        self.food = Food.objects.create(
            name='Concurrency food',
            price=100_000,
            container_price=10_000,
        )
        self.category = MenuCategory.objects.create(
            name='Concurrency category',
            slug='concurrency-category',
        )
        self.menu = Menu.objects.create(
            date=self.day,
            food=self.food,
            category=self.category,
        )

        prepare_monthly_prices(self.menu)

    def test_holiday_waits_for_in_progress_reservation_and_cancels_it(self):
        started = Event()
        finished = Event()
        errors = []

        def declare_holiday():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5000ms'")

                started.set()
                Holiday.objects.create(
                    date=self.day,
                    description='تعطیلی هم‌زمان',
                )
            except Exception as exc:
                errors.append(exc)
            finally:
                finished.set()
                connection.close()

        worker = Thread(target=declare_holiday, daemon=True)

        with transaction.atomic():
            Menu.objects.select_for_update().get(pk=self.menu.pk)

            worker.start()
            self.assertTrue(started.wait(timeout=5))

            # Holiday.save() cannot finish while the menu lock is held.
            self.assertFalse(finished.wait(timeout=0.2))

            reservations = ReservationService.create(
                self.user,
                [
                    {
                        'menu': self.menu,
                        'building': self.building,
                    }
                ],
                cutoff_hour=10,
            )

            reservation_id = reservations[0].pk

        # The menu lock has been released by the committed transaction.
        worker.join(timeout=8)

        self.assertFalse(worker.is_alive(), 'Holiday worker did not finish')
        self.assertEqual(errors, [])
        self.assertTrue(Holiday.objects.filter(date=self.day).exists())

        reservation = Reservation.objects.get(pk=reservation_id)
        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)
        self.assertTrue(reservation.current_item.is_cancelled)

    def test_reservation_waits_for_holiday_commit_and_is_rejected(self):
        from rest_framework.exceptions import ValidationError

        started = Event()
        finished = Event()
        errors = []

        def create_reservation():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5000ms'")

                started.set()

                ReservationService.create(
                    self.user,
                    [
                        {
                            'menu': self.menu,
                            'building': self.building,
                        }
                    ],
                    cutoff_hour=10,
                )
            except Exception as exc:
                errors.append(exc)
            finally:
                finished.set()
                connection.close()

        worker = Thread(target=create_reservation, daemon=True)

        with transaction.atomic():
            Holiday.objects.create(
                date=self.day,
                description='تعطیلی قبل از رزرو',
            )

            worker.start()
            self.assertTrue(started.wait(timeout=5))

            # Reservation must wait for the holiday transaction.
            self.assertFalse(finished.wait(timeout=0.2))

        worker.join(timeout=8)

        self.assertFalse(worker.is_alive())
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], ValidationError)

        self.assertTrue(Holiday.objects.filter(date=self.day).exists())
        self.assertFalse(
            Reservation.objects.filter(
                menu=self.menu,
                status=Reservation.Status.RESERVED,
            ).exists()
        )

    def test_revision_waits_for_holiday_commit_and_is_rejected(self):
        from rest_framework.exceptions import ValidationError

        reservation = ReservationService.create(
            self.user,
            [
                {
                    'menu': self.menu,
                    'building': self.building,
                }
            ],
            cutoff_hour=10,
        )[0]

        started = Event()
        finished = Event()
        errors = []

        def revise_reservation():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5000ms'")

                started.set()

                ReservationService.revise(
                    reservation,
                    {'food_quantity': 2},
                    cutoff_hour=10,
                )
            except Exception as exc:
                errors.append(exc)
            finally:
                finished.set()
                connection.close()

        worker = Thread(target=revise_reservation, daemon=True)

        with transaction.atomic():
            Holiday.objects.create(
                date=self.day,
                description='تعطیلی هنگام ویرایش',
            )

            worker.start()
            self.assertTrue(started.wait(timeout=5))
            self.assertFalse(finished.wait(timeout=0.2))

        worker.join(timeout=8)

        self.assertFalse(worker.is_alive(), 'Revision worker did not finish')
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], ValidationError)

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )
        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)

        current = reservation.current_item
        self.assertTrue(current.is_cancelled)
        self.assertEqual(current.food_quantity, 1)

        self.assertFalse(
            Reservation.objects.filter(
                menu=self.menu,
                status=Reservation.Status.RESERVED,
            ).exists()
        )

    def test_concurrent_holidays_allow_only_one_active_record(self):
        from django.db import IntegrityError

        started = Event()
        finished = Event()
        errors = []

        def declare_second_holiday():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5000ms'")

                started.set()

                Holiday.objects.create(
                    date=self.day,
                    description='تعطیلی دوم هم‌زمان',
                )
            except Exception as exc:
                errors.append(exc)
            finally:
                finished.set()
                connection.close()

        worker = Thread(
            target=declare_second_holiday,
            daemon=True,
        )

        with transaction.atomic():
            first = Holiday.objects.create(
                date=self.day,
                description='تعطیلی اول هم‌زمان',
            )

            worker.start()
            self.assertTrue(started.wait(timeout=5))
            self.assertFalse(finished.wait(timeout=0.2))

        worker.join(timeout=8)

        self.assertFalse(worker.is_alive())
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], IntegrityError)

        cause = errors[0].__cause__

        self.assertEqual(cause.sqlstate, '23505')
        self.assertEqual(
            cause.diag.constraint_name,
            'unique_active_holiday_date',
        )

        self.assertEqual(
            Holiday.objects.filter(
                date=self.day,
                is_active=True,
            ).count(),
            1,
        )

        self.assertEqual(
            Holiday.objects.get(
                date=self.day,
                is_active=True,
            ).pk,
            first.pk,
        )

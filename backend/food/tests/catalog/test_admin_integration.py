from django.contrib import admin
from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.db import connection, transaction
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import reverse

from datetime import UTC, date, datetime, timedelta

from common.admin.fields import JalaliDateField, JalaliDateTimeField
from core.models import Notification, NotificationRecipient
from food.models import Food, Menu, MenuCategory, MenuStatus, Reservation, ReservationItem
from food.tests import prepare_monthly_prices


@override_settings(
    TIME_ZONE='Asia/Tehran',
    USE_TZ=True,
)
class JalaliAdminPageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user_model = get_user_model()

        cls.actor = user_model.objects.create_superuser(
            username='jalali-admin',
            password='test-password',
        )

        cls.employee = user_model.objects.create_user(
            username='jalali-employee',
            password='test-password',
        )

        cls.staff = user_model.objects.create_user(
            username='jalali-staff',
            password='test-password',
            is_staff=True,
        )

        cls.category = MenuCategory.objects.create(
            name='Integration category',
            slug='integration-category',
        )

        cls.food = Food.objects.create(
            name='Integration food',
            price=1000,
            container_price=100,
        )

        cls.menu = Menu.objects.create(
            date=date(2026, 12, 11),
            category=cls.category,
            food=cls.food,
        )

        prepare_monthly_prices(
            cls.menu,
            Menu(date=date(2026, 12, 22)),
        )

        cls.reservation = cls.create_reservation(
            user=cls.employee,
            menu=cls.menu,
        )

        cls.timestamp = datetime(
            2026,
            12,
            11,
            13,
            15,
            0,
            123456,
            tzinfo=UTC,
        )

        cls.notification = Notification.objects.create(
            title='Integration notification',
            message='Integration message',
            starts_at=cls.timestamp,
            send_to_all=True,
        )

        cls.recipient = NotificationRecipient.objects.create(
            notification=cls.notification,
            user=cls.employee,
            read_at=cls.timestamp,
        )

    @staticmethod
    @transaction.atomic
    def create_reservation(user, menu):
        reservation = Reservation.objects.create(
            user=user,
            menu=menu,
        )

        ReservationItem.objects.create(
            reservation=reservation,
            food_price=menu.food.total_price,
            food_quantity=1,
            is_current=True,
            is_cancelled=False,
            is_sealed=True,
        )

        return reservation

    def setUp(self):
        self.client.force_login(self.actor)

    @staticmethod
    def admin_url(model, action, obj=None):
        opts = model._meta
        name = f'admin:{opts.app_label}_{opts.model_name}_{action}'

        return reverse(
            name,
            args=[obj.pk] if obj is not None else [],
        )

    def get_page(self, model, action, obj=None, data=None):
        response = self.client.get(
            self.admin_url(model, action, obj),
            data=data or {},
        )

        self.assertEqual(response.status_code, 200)

        return response

    def test_menu_changelist_displays_jalali_date(self):
        response = self.get_page(Menu, 'changelist')

        self.assertContains(
            response,
            '1405/09/20',
        )

    def test_menu_add_form_has_jalali_field(self):
        response = self.get_page(Menu, 'add')

        field = response.context['adminform'].form.fields['date']

        self.assertIsInstance(field, JalaliDateField)

        self.assertContains(
            response,
            'foodesk-jalali-date',
        )

        self.assertContains(
            response,
            'js/admin/jalali-datepicker.js',
        )

    def test_menu_change_form_has_jalali_initial_value(self):
        response = self.get_page(Menu, 'change', self.menu)

        self.assertContains(
            response,
            '1405/09/20',
        )

        self.assertContains(
            response,
            'data-jalali-time-zone="Asia/Tehran"',
        )

    def test_menu_add_saves_gregorian_date(self):
        response = self.client.post(
            self.admin_url(Menu, 'add'),
            {
                'date': '1405/09/21',
                'food': self.food.pk,
                'category': self.category.pk,
                'food_price': '1100',
                'status': MenuStatus.AVAILABLE,
                '_save': 'Save',
            },
        )

        self.assertEqual(response.status_code, 302)

        menu = Menu.objects.get(
            category=self.category,
            date=date(2026, 12, 12),
        )

        self.assertEqual(
            menu.date.isoformat(),
            '2026-12-12',
        )

    def test_menu_change_saves_gregorian_date(self):
        editable_menu = Menu.objects.create(
            date=date(2026, 12, 12),
            category=self.category,
            food=self.food,
        )

        response = self.client.post(
            self.admin_url(Menu, 'change', editable_menu),
            {
                'date': '1405/09/22',
                'food': self.food.pk,
                'category': self.category.pk,
                'food_price': '1100',
                'status': MenuStatus.AVAILABLE,
                '_save': 'Save',
            },
        )

        self.assertEqual(response.status_code, 302)

        editable_menu.refresh_from_db()

        self.assertEqual(
            editable_menu.date,
            date(2026, 12, 13),
        )

        self.menu.refresh_from_db()

        self.assertEqual(
            self.menu.date,
            date(2026, 12, 11),
        )

    def test_invalid_jalali_date_is_rejected(self):
        response = self.client.post(
            self.admin_url(Menu, 'add'),
            {
                'date': '1404/12/30',
                'food': self.food.pk,
                'category': self.category.pk,
                'food_price': '1100',
                'status': MenuStatus.AVAILABLE,
                '_save': 'Save',
            },
        )

        self.assertEqual(response.status_code, 200)

        self.assertIn(
            'date',
            response.context['adminform'].form.errors,
        )

        self.assertEqual(Menu.objects.count(), 1)

    def test_menu_month_filter_uses_gregorian_boundaries(self):
        outside = Menu.objects.create(
            date=date(2026, 12, 22),
            category=self.category,
            food=self.food,
        )

        response = self.get_page(
            Menu,
            'changelist',
            data={
                'date__gte': '2026-11-22',
                'date__lt': '2026-12-22',
            },
        )

        ids = set(response.context['cl'].queryset.values_list('pk', flat=True))

        self.assertIn(self.menu.pk, ids)
        self.assertNotIn(outside.pk, ids)

    def test_menu_sorting_is_chronological(self):
        earlier = Menu.objects.create(
            date=date(2026, 11, 30),
            category=self.category,
            food=self.food,
        )

        later = Menu.objects.create(
            date=date(2026, 12, 22),
            category=self.category,
            food=self.food,
        )

        response = self.get_page(
            Menu,
            'changelist',
            data={'o': '1'},
        )

        ids = [obj.pk for obj in response.context['cl'].result_list]

        self.assertEqual(
            ids,
            [earlier.pk, self.menu.pk, later.pk],
        )

    def test_menu_date_filter_supports_facets(self):
        response = self.get_page(
            Menu,
            'changelist',
            data={'_facets': '1'},
        )

        self.assertContains(response, '1405/09/20')

    def test_reservation_changelist_displays_jalali_date(self):
        response = self.get_page(
            Reservation,
            'changelist',
        )

        self.assertContains(
            response,
            '1405/09/20',
        )

    def test_reservation_related_date_filter(self):
        response = self.get_page(
            Reservation,
            'changelist',
            data={
                'menu__date__gte': '2026-11-22',
                'menu__date__lt': '2026-12-22',
            },
        )

        ids = set(response.context['cl'].queryset.values_list('pk', flat=True))

        self.assertEqual(ids, {self.reservation.pk})

    def test_reservation_add_is_forbidden(self):
        response = self.client.get(self.admin_url(Reservation, 'add'))

        self.assertEqual(response.status_code, 403)

    def test_reservation_change_view_is_readonly(self):
        response = self.get_page(
            Reservation,
            'change',
            self.reservation,
        )

        self.assertFalse(response.context['has_change_permission'])

        self.assertContains(
            response,
            '1405/09/20',
        )

    def test_reservation_post_is_forbidden(self):
        response = self.client.post(
            self.admin_url(
                Reservation,
                'change',
                self.reservation,
            ),
            {'status': Reservation.Status.CANCELLED},
        )

        self.assertEqual(response.status_code, 403)

        self.reservation.refresh_from_db()

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.RESERVED,
        )

    def test_reservation_delete_is_forbidden(self):
        response = self.client.post(
            self.admin_url(
                Reservation,
                'delete',
                self.reservation,
            ),
            {'post': 'yes'},
        )

        self.assertEqual(response.status_code, 403)

        self.assertTrue(Reservation.objects.filter(pk=self.reservation.pk).exists())

    def test_notification_datetime_fields(self):
        response = self.get_page(
            Notification,
            'change',
            self.notification,
        )

        fields = response.context['adminform'].form.fields

        for name in ('starts_at', 'expires_at'):
            with self.subTest(field=name):
                self.assertIsInstance(
                    fields[name],
                    JalaliDateTimeField,
                )

        self.assertContains(
            response,
            '16:45:00.123456',
        )

    def test_notification_changelist_has_jalali_timestamp(self):
        response = self.get_page(
            Notification,
            'changelist',
        )

        self.assertContains(
            response,
            '1405/09/20 16:45:00',
        )

    def test_notification_recipient_readonly_timestamp(self):
        response = self.get_page(
            NotificationRecipient,
            'change',
            self.recipient,
        )

        self.assertContains(
            response,
            '1405/09/20 16:45:00',
        )

        self.assertFalse(response.context['has_change_permission'])

    def test_notification_recipient_datetime_filter(self):
        response = self.get_page(
            NotificationRecipient,
            'changelist',
            data={
                'read_at__gte': '2026-11-22 00:00:00+03:30',
                'read_at__lt': '2026-12-22 00:00:00+03:30',
            },
        )

        ids = set(response.context['cl'].queryset.values_list('pk', flat=True))

        self.assertEqual(ids, {self.recipient.pk})

    def test_user_change_form_date_fields(self):
        response = self.get_page(
            get_user_model(),
            'change',
            self.employee,
        )

        fields = response.context['adminform'].form.fields

        for name in ('last_login', 'date_joined'):
            with self.subTest(field=name):
                self.assertIsInstance(
                    fields[name],
                    JalaliDateTimeField,
                )

    def test_staff_cannot_access_notification_admin(self):
        self.staff.user_permissions.add(
            Permission.objects.get(
                content_type__app_label='core',
                codename='view_notification',
            )
        )

        self.client.force_login(self.staff)

        response = self.client.get(self.admin_url(Notification, 'changelist'))

        self.assertEqual(response.status_code, 403)

    def create_log(self, user=None, label='Integration log'):
        entry = LogEntry.objects.create(
            user=user or self.actor,
            content_type=ContentType.objects.get_for_model(Menu),
            object_id=str(self.menu.pk),
            object_repr=label,
            action_flag=CHANGE,
            change_message='Integration change',
        )

        LogEntry.objects.filter(pk=entry.pk).update(
            action_time=self.timestamp,
        )

        return entry

    def test_object_history_displays_jalali_timestamp(self):
        self.create_log()

        response = self.get_page(Menu, 'history', self.menu)

        self.assertContains(
            response,
            '1405/09/20 16:45:00',
        )

        self.assertContains(
            response,
            'Integration change',
        )

    def test_recent_actions_displays_jalali_timestamp(self):
        self.create_log(label='Own integration action')

        response = self.client.get(reverse('admin:index'))

        self.assertEqual(response.status_code, 200)

        self.assertContains(
            response,
            'Own integration action',
        )

        self.assertContains(
            response,
            '1405/09/20 16:45:00',
        )

    def test_recent_actions_preserves_user_scope(self):
        self.create_log(label='Own integration action')

        self.create_log(
            user=self.staff,
            label='Other integration action',
        )

        response = self.client.get(reverse('admin:index'))

        self.assertEqual(response.status_code, 200)

        self.assertContains(
            response,
            'Own integration action',
        )

        self.assertNotContains(
            response,
            'Other integration action',
        )

    def test_reservation_list_has_no_related_label_n_plus_one(self):
        for index in range(12):
            menu = Menu.objects.create(
                date=date(2026, 12, 12) + timedelta(days=index),
                category=self.category,
                food=self.food,
            )

            self.create_reservation(
                menu=menu,
                user=self.employee,
            )

        response = self.get_page(
            Reservation,
            'changelist',
        )

        changelist = response.context['cl']

        # Evaluate a fresh queryset, then measure label access.
        reservations = list(changelist.queryset.all())

        self.assertEqual(len(reservations), 13)

        model_admin = admin.site.get_model_admin(Reservation)

        with CaptureQueriesContext(connection) as queries:
            labels = [str(reservation.menu) for reservation in reservations]

            dates = [model_admin.menu_date(reservation) for reservation in reservations]

        self.assertEqual(len(labels), 13)
        self.assertEqual(len(dates), 13)

        self.assertEqual(
            len(queries),
            0,
            '\n'.join(query['sql'] for query in queries.captured_queries),
        )

    def test_group_history_displays_jalali_timestamp(self):
        group = Group.objects.create(name='Jalali history group')

        entry = LogEntry.objects.create(
            user=self.actor,
            content_type=ContentType.objects.get_for_model(Group),
            object_id=str(group.pk),
            object_repr=str(group),
            action_flag=CHANGE,
            change_message='Group history integration',
        )

        LogEntry.objects.filter(pk=entry.pk).update(
            action_time=self.timestamp,
        )

        response = self.client.get(
            self.admin_url(Group, 'history', group),
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, '1405/09/20 16:45:00')
        self.assertContains(response, 'Group history integration')
        self.assertTemplateUsed(response, 'admin/object_history.html')

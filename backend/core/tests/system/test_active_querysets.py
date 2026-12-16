from django.test import TestCase

from core.models import Building, Department
from food.models import MenuCategory


class ActiveQuerySetTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.active_building = Building.objects.create(
            number='9101',
            is_active=True,
        )
        cls.inactive_building = Building.objects.create(
            number='9102',
            is_active=False,
        )

        cls.active_department = Department.objects.create(
            number='901',
            is_active=True,
        )
        cls.inactive_department = Department.objects.create(
            number='902',
            is_active=False,
        )

        cls.active_category = MenuCategory.objects.create(
            name='Active queryset category',
            slug='active-queryset-category',
            is_active=True,
        )
        cls.inactive_category = MenuCategory.objects.create(
            name='Inactive queryset category',
            slug='inactive-queryset-category',
            is_active=False,
        )

    def cases(self):
        return (
            (
                Building,
                self.active_building,
                self.inactive_building,
            ),
            (
                Department,
                self.active_department,
                self.inactive_department,
            ),
            (
                MenuCategory,
                self.active_category,
                self.inactive_category,
            ),
        )

    def test_default_manager_preserves_all_records(self):
        for model, active, inactive in self.cases():
            with self.subTest(model=model.__name__):
                ids = (active.pk, inactive.pk)

                self.assertEqual(
                    model.objects.filter(pk__in=ids).count(),
                    2,
                )
                self.assertEqual(
                    model._base_manager.filter(pk__in=ids).count(),
                    2,
                )

    def test_active_filter(self):
        for model, active, inactive in self.cases():
            with self.subTest(model=model.__name__):
                ids = (active.pk, inactive.pk)

                self.assertEqual(
                    list(model.objects.active().filter(pk__in=ids).values_list('pk', flat=True)),
                    [active.pk],
                )

    def test_inactive_filter(self):
        for model, active, inactive in self.cases():
            with self.subTest(model=model.__name__):
                ids = (active.pk, inactive.pk)

                self.assertEqual(
                    list(model.objects.inactive().filter(pk__in=ids).values_list('pk', flat=True)),
                    [inactive.pk],
                )

    def test_queryset_methods_are_chainable(self):
        for model, active, inactive in self.cases():
            with self.subTest(model=model.__name__):
                queryset = model.objects.filter(pk__in=(active.pk, inactive.pk))

                self.assertEqual(
                    queryset.active().first(),
                    active,
                )

                self.assertEqual(
                    queryset.inactive().first(),
                    inactive,
                )

    def test_filter_does_not_execute_query_early(self):
        for model, active, _inactive in self.cases():
            with self.subTest(model=model.__name__):
                with self.assertNumQueries(0):
                    queryset = model.objects.active().filter(pk=active.pk)

                with self.assertNumQueries(1):
                    self.assertEqual(
                        list(queryset),
                        [active],
                    )

    def test_custom_filters_match_original_filters(self):
        for model, _active, _inactive in self.cases():
            with self.subTest(model=model.__name__):
                self.assertEqual(
                    str(model.objects.active().query),
                    str(model.objects.filter(is_active=True).query),
                )

                self.assertEqual(
                    str(model.objects.inactive().query),
                    str(model.objects.filter(is_active=False).query),
                )

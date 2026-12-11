from django.test import SimpleTestCase, TestCase

from core.models import Building, CustomUser, Department


class EmployeeQueryStructureTests(SimpleTestCase):
    def test_existing_profile_queryset_is_preserved(self):
        actual = CustomUser.objects.with_profile()
        expected = CustomUser.objects.select_related('profile')

        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_employee_details_queryset_matches_explicit_joins(self):
        actual = CustomUser.objects.with_employee_details()

        expected = CustomUser.objects.select_related(
            'profile',
            'profile__building',
            'profile__department',
        )

        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_employee_details_does_not_filter_users(self):
        self.assertEqual(
            CustomUser.objects.with_employee_details().query.where,
            CustomUser.objects.all().query.where,
        )


class EmployeeQueryPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.building = Building.objects.create(number='2101')
        cls.department = Department.objects.create(number='107')

        cls.user_ids = []

        for index in range(50):
            user = CustomUser.objects.create_user(
                username=f'980{index:04d}',
                is_active=index % 2 == 0,
            )

            profile = user.profile
            profile.building = cls.building
            profile.department = cls.department

            profile.save(
                update_fields=('building', 'department'),
            )

            cls.user_ids.append(user.pk)

    def test_employee_details_queryset_is_lazy(self):
        with self.assertNumQueries(0):
            queryset = CustomUser.objects.having_profile().with_employee_details().filter(pk__in=self.user_ids)

        self.assertIsNotNone(queryset)

    def test_single_employee_uses_one_query(self):
        with self.assertNumQueries(1):
            user = CustomUser.objects.with_employee_details().get(pk=self.user_ids[0])

            self.assertEqual(
                user.profile.building.number,
                '2101',
            )

            self.assertEqual(
                user.profile.department.number,
                '107',
            )

    def test_fifty_employees_use_one_query(self):
        with self.assertNumQueries(1):
            users = list(CustomUser.objects.having_profile().with_employee_details().filter(pk__in=self.user_ids))

            self.assertEqual(len(users), 50)

            for user in users:
                self.assertEqual(
                    user.profile.building.number,
                    '2101',
                )

                self.assertEqual(
                    user.profile.department.number,
                    '107',
                )

    def test_employee_details_preserves_inactive_users(self):
        queryset = CustomUser.objects.having_profile().with_employee_details().filter(pk__in=self.user_ids)

        self.assertEqual(queryset.count(), 50)
        self.assertEqual(queryset.active().count(), 25)
        self.assertEqual(queryset.inactive().count(), 25)

    def test_nullable_organization_relations(self):
        user = CustomUser.objects.create_user(
            username='9899999',
        )

        profile = user.profile
        profile.building = None
        profile.department = None

        profile.save(
            update_fields=('building', 'department'),
        )

        with self.assertNumQueries(1):
            loaded = CustomUser.objects.with_employee_details().get(pk=user.pk)

            self.assertIsNone(loaded.profile.building)
            self.assertIsNone(loaded.profile.department)

    def test_optimized_and_original_results_match(self):
        original = CustomUser.objects.having_profile().with_profile().filter(pk__in=self.user_ids).order_by('pk')

        optimized = (
            CustomUser.objects.having_profile().with_employee_details().filter(pk__in=self.user_ids).order_by('pk')
        )

        def serialize(queryset):
            return [
                (
                    user.pk,
                    user.username,
                    user.is_active,
                    user.profile.personnel_number,
                    user.profile.building.number,
                    user.profile.department.number,
                )
                for user in queryset
            ]

        self.assertEqual(
            serialize(original),
            serialize(optimized),
        )

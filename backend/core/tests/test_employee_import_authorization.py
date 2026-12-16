from django.contrib.auth.models import Group, Permission
from django.core.exceptions import ValidationError
from django.test import TestCase

from unittest.mock import patch

from core.excel.imports.employees import EmployeeImportRow
from core.models import CustomUser
from core.services.employee_import import apply_employee_rows


class EmployeeImportAuthorizationTests(TestCase):
    def row(self, username, *, active=True, first_name=''):
        return EmployeeImportRow(
            row_number=2,
            personnel_number=username,
            national_id='0012345678',
            building_number='2101',
            department_number='107',
            is_active=active,
            first_name=first_name,
        )

    @classmethod
    def setUpTestData(cls):
        cls.actor = CustomUser.objects.create_user(
            username='990001',
            password='test-password',
            must_change_password=False,
        )
        cls.actor.groups.add(Group.objects.get(name='hrFood'))

    def make_target(self, username):
        apply_employee_rows([self.row(username)])
        return CustomUser.objects.get(username=username)

    def test_hrfood_can_create_and_update_without_password_reset(self):
        rows = [self.row('990002')]
        self.assertEqual(apply_employee_rows(rows, dry_run=True, actor_id=self.actor.pk), 1)
        self.assertFalse(CustomUser.objects.filter(username='990002').exists())
        self.assertEqual(apply_employee_rows(rows, actor_id=self.actor.pk), 1)
        target = CustomUser.objects.get(username='990002')
        old_hash = target.password
        target.groups.add(Group.objects.get(name='Viewer'))
        apply_employee_rows([self.row('990002', first_name='Ali')], actor_id=self.actor.pk)
        target.refresh_from_db()
        self.assertEqual(target.first_name, 'Ali')
        self.assertEqual(target.password, old_hash)
        self.assertEqual(set(target.groups.values_list('name', flat=True)), {'Employee', 'Viewer'})

    def test_protected_targets_reject_entire_workbook(self):
        staff = self.make_target('990002')
        CustomUser.objects.filter(pk=staff.pk).update(is_staff=True)
        admin = self.make_target('990003')
        CustomUser.objects.filter(pk=admin.pk).update(is_superuser=True)
        manager = self.make_target('990004')
        manager.groups.add(Group.objects.get(name='hrFood'))
        custom = self.make_target('990005')
        custom.groups.add(Group.objects.create(name='Custom operator'))
        direct = self.make_target('990006')
        direct.user_permissions.add(
            Permission.objects.get(content_type__app_label='core', codename='view_customuser'),
        )
        for target in (staff, admin, manager, custom, direct, self.actor):
            for dry_run in (True, False):
                with self.subTest(target=target.username, dry_run=dry_run):
                    with self.assertRaisesRegex(ValidationError, 'Protected account'):
                        apply_employee_rows(
                            [self.row('990099'), self.row(target.username, active=False)],
                            dry_run=dry_run,
                            actor_id=self.actor.pk,
                        )
                    self.assertFalse(CustomUser.objects.filter(username='990099').exists())
                    target.refresh_from_db()
                    self.assertTrue(target.is_active)

    def test_missing_role_or_permission_denies_import(self):
        group = Group.objects.get(name='hrFood')
        self.actor.groups.remove(group)
        with self.assertRaisesRegex(ValidationError, 'not authorized'):
            apply_employee_rows([self.row('990002')], actor_id=self.actor.pk)
        self.actor.groups.add(group)
        group.permissions.remove(
            Permission.objects.get(content_type__app_label='core', codename='change_customuser'),
        )
        with self.assertRaisesRegex(ValidationError, 'not authorized'):
            apply_employee_rows([self.row('990002')], actor_id=self.actor.pk)
        self.assertFalse(CustomUser.objects.filter(username='990002').exists())

    def test_actor_revalidated_after_password_preparation(self):
        original = CustomUser.set_password

        def revoke_actor(user, password):
            original(user, password)
            CustomUser.objects.filter(pk=self.actor.pk).update(is_active=False)

        with (
            patch.object(CustomUser, 'set_password', revoke_actor),
            self.assertRaisesRegex(ValidationError, 'not authorized'),
        ):
            apply_employee_rows([self.row('990002')], actor_id=self.actor.pk)
        self.assertFalse(CustomUser.objects.filter(username='990002').exists())

    def test_superadmin_cannot_deactivate_self(self):
        actor = self.make_target('990002')
        CustomUser.objects.filter(pk=actor.pk).update(is_superuser=True, must_change_password=False)
        with self.assertRaisesRegex(ValidationError, 'Protected account'):
            apply_employee_rows([self.row(actor.username, active=False)], actor_id=actor.pk)
        actor.refresh_from_db()
        self.assertTrue(actor.is_active)

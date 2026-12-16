from rest_framework.test import APITransactionTestCase

from django.conf import settings
from django.contrib.auth.models import Group, Permission
from django.core.files.base import ContentFile
from django.core.files.storage import storages
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone

from datetime import timedelta
from io import BytesIO
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from openpyxl import Workbook, load_workbook
from uuid6 import uuid7

from core.models import CustomUser, EmployeeImportJob
from core.roles import HR_FOOD_ROLE
from core.services.employee_import_jobs import cleanup_orphan_imports, process_employee_import, workbook_key


class EmployeeImportAPITests(APITransactionTestCase):
    url = '/api/v1/employee-imports'

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        storage_settings = override_settings(
            STORAGES={
                **settings.STORAGES,
                'employee_imports': {
                    'BACKEND': 'core.storage.PrivateEmployeeImportStorage',
                    'OPTIONS': {'location': directory.name},
                },
            }
        )
        storage_settings.enable()
        self.addCleanup(storage_settings.disable)
        self.storage = storages['employee_imports']
        self.actor = CustomUser.objects.create_user(username='import-manager', password='test-password')
        self.actor.groups.add(Group.objects.get(name=HR_FOOD_ROLE))
        self.actor.must_change_password = False
        self.actor.save(update_fields=['must_change_password'])
        self.client.force_authenticate(self.actor)
        self.publisher = patch('core.tasks.run_employee_import.apply_async')
        self.publish = self.publisher.start()
        self.addCleanup(self.publisher.stop)

    def workbook(self, filename='employees.xlsx'):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = 'Employees'
        sheet.append(['personnel_number', 'national_id', 'building_number', 'department_number', 'is_active'])
        sheet.append(['980001', '0012345678', '2101', '107', True])
        stream = BytesIO()
        workbook.save(stream)
        workbook.close()
        return SimpleUploadedFile(filename, stream.getvalue())

    def upload(self, file=None):
        return self.client.post(self.url, {'file': file if file is not None else self.workbook()}, format='multipart')

    def test_hrfood_can_download_template(self):
        response = self.client.get(f'{self.url}/template')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Cache-Control'], 'no-store')
        workbook = load_workbook(BytesIO(response.content))
        self.addCleanup(workbook.close)
        self.assertEqual(workbook.sheetnames, ['Employees'])
        self.assertEqual(
            next(iter(workbook.active.values)),
            (
                'personnel_number',
                'national_id',
                'building_number',
                'department_number',
                'is_active',
                'first_name',
                'last_name',
            ),
        )
        self.assertEqual(workbook.active.max_row, 1)
        self.assertEqual(workbook.active.column_dimensions['B'].number_format, '@')

    def test_upload_publishes_only_committed_job_id_then_worker_can_process(self):
        def observe(*, args):
            from django.db import connection

            self.assertFalse(connection.in_atomic_block)
            job = EmployeeImportJob.objects.get(pk=args[0])
            self.assertTrue(self.storage.exists(workbook_key(job.pk)))
            self.assertEqual(job.status, 'pending')

        self.publish.side_effect = observe
        response = self.upload()
        self.assertEqual(response.status_code, 202, response.data)
        job = EmployeeImportJob.objects.get(pk=response.data['id'])
        self.publish.assert_called_once_with(args=[str(job.pk)])
        self.assertEqual(job.created_by_id, self.actor.pk)
        self.assertNotIn('attempt_token', response.data)
        self.assertNotIn('created_by', response.data)
        self.assertNotIn('file', response.data)
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())
        process_employee_import(job.pk)
        result = self.client.get(f'{self.url}/{job.pk}')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data['status'], 'completed', result.data)
        self.assertEqual(result.data['processed_rows'], 1)
        self.assertFalse(self.storage.exists(workbook_key(job.pk)))

    def test_active_job_conflict(self):
        self.assertEqual(self.upload().status_code, 202)
        self.assertEqual(self.upload().status_code, 409)
        self.assertEqual(EmployeeImportJob.objects.count(), 1)
        self.publish.assert_called_once()

    def test_jobs_are_owner_scoped_even_for_superuser(self):
        own = EmployeeImportJob.objects.create(created_by=self.actor)
        other = CustomUser.objects.create_superuser(username='other-admin', password='test-password')
        foreign = EmployeeImportJob.objects.create(created_by=other)
        for actor, visible, hidden in ((self.actor, own, foreign), (other, foreign, own)):
            self.client.force_authenticate(actor)
            response = self.client.get(self.url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual([item['id'] for item in response.data['results']], [str(visible.pk)])
            self.assertEqual(self.client.get(f'{self.url}/{hidden.pk}').status_code, 404)
            self.assertEqual(self.client.get(f'{self.url}/{uuid4()}').status_code, 404)

    def test_unauthorized_users_cannot_use_any_endpoint(self):
        employee = CustomUser.objects.create_user(username='ordinary-employee')
        viewer = CustomUser.objects.create_user(username='ordinary-viewer')
        viewer.groups.add(Group.objects.get(name='Viewer'))
        custom = CustomUser.objects.create_user(username='custom-operator')
        custom.user_permissions.add(
            *Permission.objects.filter(
                content_type__app_label='core',
                codename__in=('add_customuser', 'change_customuser'),
            )
        )
        for actor in (employee, viewer, custom):
            self.client.force_authenticate(actor)
            self.assertEqual(self.upload().status_code, 403)
            self.assertEqual(self.client.get(self.url).status_code, 403)
            self.assertEqual(self.client.get(f'{self.url}/template').status_code, 403)
        self.client.force_authenticate(user=None)
        self.assertIn(self.upload().status_code, (401, 403))
        self.assertFalse(EmployeeImportJob.objects.exists())
        self.publish.assert_not_called()

    def test_hrfood_without_both_permissions_is_denied(self):
        group = Group.objects.get(name=HR_FOOD_ROLE)
        permission = Permission.objects.get(content_type__app_label='core', codename='change_customuser')
        group.permissions.remove(permission)
        self.assertEqual(self.upload().status_code, 403)
        self.publish.assert_not_called()

    def test_initial_password_or_inactive_actor_is_denied(self):
        self.actor.must_change_password = True
        self.assertEqual(self.upload().status_code, 403)
        self.actor.must_change_password = False
        self.actor.is_active = False
        self.assertEqual(self.upload().status_code, 403)
        self.publish.assert_not_called()

    @override_settings(EMPLOYEE_IMPORT_MAX_BYTES=16)
    def test_invalid_uploads_are_rejected_without_jobs(self):
        for file in (
            SimpleUploadedFile('bad.xls', b'abc'),
            SimpleUploadedFile('large.xlsx', b'x' * 17),
            SimpleUploadedFile('empty.xlsx', b''),
        ):
            self.assertEqual(self.upload(file).status_code, 400)
        self.assertEqual(self.client.post(self.url, {}, format='multipart').status_code, 400)
        self.assertFalse(EmployeeImportJob.objects.exists())
        self.publish.assert_not_called()

    def test_broker_failure_fails_pending_job_and_cleans_file(self):
        self.publish.side_effect = OSError('private broker details')
        response = self.upload()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private broker details', str(response.data))
        job = EmployeeImportJob.objects.get()
        self.assertEqual(job.status, 'failed')
        self.assertFalse(self.storage.exists(workbook_key(job.pk)))
        self.publish.side_effect = None
        self.assertEqual(self.upload().status_code, 202)

    def test_ambiguous_publish_failure_does_not_invalidate_claimed_job(self):
        from core.services.employee_import_jobs import _claim

        def claim_then_fail(*, args):
            _claim(args[0])
            raise OSError('ambiguous publish')

        self.publish.side_effect = claim_then_fail
        response = self.upload()
        self.assertEqual(response.status_code, 202)
        job = EmployeeImportJob.objects.get()
        self.assertEqual(job.status, 'processing')
        self.assertTrue(self.storage.exists(workbook_key(job.pk)))

    def test_storage_failure_does_not_publish_or_leave_active_job(self):
        with patch.object(self.storage, 'save', side_effect=OSError('private file path')):
            response = self.upload()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('private file path', str(response.data))
        self.assertFalse(EmployeeImportJob.objects.exists())
        self.publish.assert_not_called()

    def test_orphan_cleanup_preserves_active_and_recent_files(self):
        active = EmployeeImportJob.objects.create(created_by=self.actor)
        old_orphan, recent_orphan = workbook_key(uuid7()), workbook_key(uuid7())
        active_key = workbook_key(active.pk)
        for name in (old_orphan, recent_orphan, active_key, 'unrelated.xlsx'):
            self.storage.save(name, ContentFile(b'test'))

        def modified(name):
            return timezone.now() - timedelta(hours=25) if name != recent_orphan else timezone.now()

        with patch.object(self.storage, 'get_modified_time', side_effect=modified):
            self.assertEqual(cleanup_orphan_imports(), 1)
        self.assertFalse(self.storage.exists(old_orphan))
        self.assertTrue(self.storage.exists(recent_orphan))
        self.assertTrue(self.storage.exists(active_key))
        self.assertTrue(self.storage.exists('unrelated.xlsx'))

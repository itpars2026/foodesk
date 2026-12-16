from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import storages
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from datetime import timedelta
from io import BytesIO
from tempfile import TemporaryDirectory
from unittest.mock import patch

from openpyxl import Workbook

from core.models import CustomUser, EmployeeImportJob
from core.services.employee_import import apply_employee_rows
from core.services.employee_import_jobs import expire_employee_imports, process_employee_import, workbook_key


class EmployeeImportWorkerTests(TransactionTestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        settings = override_settings(
            STORAGES={
                'employee_imports': {
                    'BACKEND': 'core.storage.PrivateEmployeeImportStorage',
                    'OPTIONS': {'location': self.directory.name},
                },
            }
        )
        settings.enable()
        self.addCleanup(settings.disable)
        self.actor = CustomUser.objects.create_superuser(username='worker-admin', password='test-password')
        self.job = EmployeeImportJob.objects.create(created_by=self.actor)
        self.key = workbook_key(self.job.pk)

    def save_workbook(self, rows):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = 'Employees'
        sheet.append(['personnel_number', 'national_id', 'building_number', 'department_number', 'is_active'])
        for row in rows:
            sheet.append(row)
        stream = BytesIO()
        workbook.save(stream)
        workbook.close()
        storages['employee_imports'].save(self.key, ContentFile(stream.getvalue()))

    def valid_workbook(self):
        self.save_workbook([['980001', '0012345678', '2101', '107', True]])

    def test_completed_and_duplicate_delivery(self):
        self.valid_workbook()
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'completed', self.job.errors)
        self.assertEqual(self.job.processed_rows, 1)
        self.assertFalse(storages['employee_imports'].exists(self.key))
        with patch('core.services.employee_import_jobs.apply_employee_rows') as importer:
            process_employee_import(self.job.pk)
            importer.assert_not_called()
        self.assertTrue(CustomUser.objects.get(username='980001').check_password('0012345678'))

    def test_invalid_workbook_has_no_partial_writes_or_raw_values(self):
        self.save_workbook(
            [
                ['980001', '0012345678', '2101', '107', True],
                ['980001', '0098765432', '2101', '107', True],
            ]
        )
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertIn('Employees!3', str(self.job.errors))
        self.assertNotIn('980001', str(self.job.errors))
        self.assertNotIn('0098765432', str(self.job.errors))
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())
        self.assertFalse(storages['employee_imports'].exists(self.key))

    def test_revoked_actor_is_rejected(self):
        self.valid_workbook()
        CustomUser.objects.filter(pk=self.actor.pk).update(is_active=False)
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())

    def test_deleted_actor_cannot_use_trusted_cli_path(self):
        self.valid_workbook()
        self.actor.delete()
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())

    def test_finalization_failure_rolls_back_employees(self):
        self.valid_workbook()

        def fail_finalization(rows, **kwargs):
            if kwargs.get('dry_run'):
                return apply_employee_rows(rows, **kwargs)

            original = kwargs.pop('on_persist')

            def finalize(count):
                original(count)
                raise ValidationError('finalization failure')

            return apply_employee_rows(rows, **kwargs, on_persist=finalize)

        with patch('core.services.employee_import_jobs.apply_employee_rows', side_effect=fail_finalization):
            process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertEqual(self.job.processed_rows, 0)
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())

    @override_settings(EMPLOYEE_IMPORT_RECOVERY_TIMEOUT=2700)
    def test_expired_processing_job_is_not_replayed(self):
        self.valid_workbook()
        EmployeeImportJob.objects.filter(pk=self.job.pk).update(
            status='processing',
            started_at=timezone.now() - timedelta(hours=1),
        )
        self.assertEqual(expire_employee_imports(), 1)
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertFalse(CustomUser.objects.filter(username='980001').exists())
        self.assertFalse(storages['employee_imports'].exists(self.key))

    def test_invalid_archive(self):
        storages['employee_imports'].save(self.key, ContentFile(b'not an Excel archive'))
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertEqual(self.job.errors, ['Invalid workbook archive.'])
        self.assertFalse(storages['employee_imports'].exists(self.key))

    def test_active_processing_delivery_does_not_duplicate(self):
        self.valid_workbook()
        EmployeeImportJob.objects.filter(pk=self.job.pk).update(
            status='processing',
            started_at=timezone.now(),
        )
        with patch('core.services.employee_import_jobs.apply_employee_rows') as importer:
            process_employee_import(self.job.pk)
            importer.assert_not_called()
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'processing')
        self.assertTrue(storages['employee_imports'].exists(self.key))

    @override_settings(EMPLOYEE_IMPORT_MAX_ROWS=1)
    def test_row_limit(self):
        self.save_workbook(
            [
                ['980001', '0012345678', '2101', '107', True],
                ['980002', '0098765432', '2101', '107', True],
            ]
        )
        process_employee_import(self.job.pk)
        self.job.refresh_from_db()
        self.assertEqual(self.job.status, 'failed')
        self.assertFalse(CustomUser.objects.filter(username__in=['980001', '980002']).exists())

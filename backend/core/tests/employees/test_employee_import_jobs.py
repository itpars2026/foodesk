from django.core.files.base import ContentFile
from django.core.files.storage import storages
from django.db import IntegrityError, transaction
from django.test import SimpleTestCase, TestCase, override_settings

from tempfile import TemporaryDirectory

from core.models import CustomUser, EmployeeImportJob


class EmployeeImportJobTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.actor = CustomUser.objects.create_user(username='job-operator')

    def test_only_one_active_job_per_actor(self):
        job = EmployeeImportJob.objects.create(created_by=self.actor)
        for status in (EmployeeImportJob.Status.PENDING, EmployeeImportJob.Status.PROCESSING):
            with self.subTest(status=status), self.assertRaises(IntegrityError), transaction.atomic():
                EmployeeImportJob.objects.create(created_by=self.actor, status=status)

        job.status = EmployeeImportJob.Status.FAILED
        job.save(update_fields=['status'])
        EmployeeImportJob.objects.create(created_by=self.actor)

    def test_different_actors_can_have_active_jobs(self):
        other = CustomUser.objects.create_user(username='other-operator')
        EmployeeImportJob.objects.create(created_by=self.actor)
        EmployeeImportJob.objects.create(created_by=other)
        self.assertEqual(EmployeeImportJob.objects.count(), 2)

    def test_uncommitted_rows_cannot_be_reported_as_processed(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            EmployeeImportJob.objects.create(created_by=self.actor, total_rows=2, processed_rows=1)

    def test_completed_job_requires_all_rows(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            EmployeeImportJob.objects.create(
                created_by=self.actor, status=EmployeeImportJob.Status.COMPLETED, total_rows=2, processed_rows=1
            )
        job = EmployeeImportJob.objects.create(
            created_by=self.actor, status=EmployeeImportJob.Status.COMPLETED, total_rows=2, processed_rows=2
        )
        self.assertEqual(job.processed_rows, 2)

    def test_invalid_status_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            EmployeeImportJob.objects.create(created_by=self.actor, status='invalid')

    def test_deleted_actor_is_not_replaced(self):
        job = EmployeeImportJob.objects.create(created_by=self.actor)
        self.actor.delete()
        job.refresh_from_db()
        self.assertIsNone(job.created_by_id)

    def test_job_identifier_is_uuid7(self):
        job = EmployeeImportJob.objects.create(created_by=self.actor)
        self.assertEqual(job.pk.version, 7)


class EmployeeImportStorageTests(SimpleTestCase):
    def test_private_storage_roundtrip_and_no_public_url(self):
        with (
            TemporaryDirectory() as directory,
            override_settings(
                STORAGES={
                    'employee_imports': {
                        'BACKEND': 'core.storage.PrivateEmployeeImportStorage',
                        'OPTIONS': {
                            'location': directory,
                            'file_permissions_mode': 0o600,
                            'directory_permissions_mode': 0o700,
                        },
                    },
                }
            ),
        ):
            storage = storages['employee_imports']
            name = storage.save('test.xlsx', ContentFile(b'test'))
            with storage.open(name, 'rb') as file:
                self.assertEqual(file.read(), b'test')
            with self.assertRaises(NotImplementedError):
                storage.url(name)
            storage.delete(name)
            self.assertFalse(storage.exists(name))

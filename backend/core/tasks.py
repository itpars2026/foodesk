from django.conf import settings

from celery import shared_task

from core.services.employee_import_jobs import process_employee_import


@shared_task(
    acks_late=True,
    reject_on_worker_lost=True,
    soft_time_limit=settings.EMPLOYEE_IMPORT_SOFT_TIMEOUT,
    time_limit=settings.EMPLOYEE_IMPORT_HARD_TIMEOUT,
    ignore_result=True,
)
def run_employee_import(job_id):
    process_employee_import(job_id)

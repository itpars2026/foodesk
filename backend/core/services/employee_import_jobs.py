"""Private employee import lifecycle. PostgreSQL is the source of truth."""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.storage import storages
from django.db import transaction
from django.utils import timezone
from django.views.decorators.debug import sensitive_variables

import contextlib
from datetime import timedelta
from io import BytesIO
import re
from uuid import UUID, uuid4
from zipfile import BadZipFile, ZipFile

from core.excel.imports.employees import WorkbookValidationError, read_employee_rows
from core.models import CustomUser, EmployeeImportJob
from core.services.employee_import import _require_import_actor, apply_employee_rows

Status = EmployeeImportJob.Status
PENDING_TIMEOUT = timedelta(hours=24)
ORPHAN_TIMEOUT = timedelta(hours=24)
MAX_ARCHIVE_BYTES = 16 * 1024 * 1024
MAX_ARCHIVE_MEMBERS = 256


def workbook_key(job_id):
    return f'{UUID(str(job_id))}.xlsx'


class ActiveEmployeeImport(Exception):
    """The actor already has a pending or processing import."""


class EmployeeImportStorageUnavailable(Exception):
    """The private workbook could not be saved."""


@sensitive_variables()
def submit_employee_import(*, actor_id, uploaded_file):
    """Persist the private workbook before publishing its committed job ID."""
    storage = storages['employee_imports']
    job = None
    key = None
    saved_key = None
    owns_key = False
    try:
        # Durable prevents publishing while a surrounding transaction is open.
        with transaction.atomic(durable=True):
            actor = CustomUser.objects.select_for_update().filter(pk=actor_id).first()
            _require_import_actor(actor)
            if EmployeeImportJob.objects.filter(
                created_by=actor, status__in=(Status.PENDING, Status.PROCESSING)
            ).exists():
                raise ActiveEmployeeImport
            job = EmployeeImportJob.objects.create(created_by=actor)
            key = workbook_key(job.pk)
            try:
                if storage.exists(key):
                    raise EmployeeImportStorageUnavailable
                owns_key = True
                saved_key = storage.save(key, uploaded_file)
                if saved_key != key:
                    raise EmployeeImportStorageUnavailable
            except OSError:
                raise EmployeeImportStorageUnavailable from None
    except Exception:
        # File storage is not transactional. Compensate a rolled-back submission.
        # Never delete a pre-existing object belonging to another submission.
        for name in {saved_key, key if owns_key else None} - {None}:
            with contextlib.suppress(OSError):
                storage.delete(name)
        raise

    # Local import avoids a service/task import cycle. Only the UUID is sent.
    from core.tasks import run_employee_import

    try:
        run_employee_import.apply_async(args=[str(job.pk)])
    except Exception:
        # A publish error may be ambiguous: do not invalidate a claimed job.
        failed = EmployeeImportJob.objects.filter(pk=job.pk, status=Status.PENDING).update(
            status=Status.FAILED,
            errors=['Could not queue employee import. Submit a new workbook.'],
            finished_at=timezone.now(),
        )
        if failed:
            _cleanup(job.pk)
        job.refresh_from_db()
        return job, bool(failed)
    job.refresh_from_db()
    return job, False


def _cleanup(job_id):
    # A failed deletion is retried by the maintenance command.
    try:
        storage = storages['employee_imports']
        key = workbook_key(job_id)
        if not storage.exists(key):
            return False
        storage.delete(key)
    except OSError:
        return False
    return True


def _terminal(job_id, token, errors):
    updated = EmployeeImportJob.objects.filter(
        pk=job_id,
        status=Status.PROCESSING,
        attempt_token=token,
    ).update(status=Status.FAILED, errors=errors, finished_at=timezone.now(), attempt_token=None)
    if updated:
        _cleanup(job_id)


@transaction.atomic
def _claim(job_id):
    job = EmployeeImportJob.objects.select_for_update().filter(pk=job_id).first()
    if job is None or job.status != Status.PENDING:
        return None
    job.status = Status.PROCESSING
    job.attempt_token = uuid4()
    job.started_at = timezone.now()
    job.save(update_fields=['status', 'attempt_token', 'started_at'])
    return job


@sensitive_variables()
def _read_rows(job_id):
    with storages['employee_imports'].open(workbook_key(job_id), 'rb') as source:
        payload = source.read(settings.EMPLOYEE_IMPORT_MAX_BYTES + 1)
    if len(payload) > settings.EMPLOYEE_IMPORT_MAX_BYTES:
        raise WorkbookValidationError(['Workbook exceeds the size limit.'])
    stream = BytesIO(payload)
    # Bound expanded ZIP data before openpyxl reads XML or shared strings.
    with ZipFile(stream) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_ARCHIVE_MEMBERS or sum(item.file_size for item in entries) > MAX_ARCHIVE_BYTES:
            raise WorkbookValidationError(['Workbook exceeds the archive limit.'])
        if len({item.filename for item in entries}) != len(entries):
            raise WorkbookValidationError(['Invalid workbook archive.'])
        expanded = 0
        for item in entries:
            with archive.open(item) as member:
                previous = b''
                while chunk := member.read(65536):
                    expanded += len(chunk)
                    if expanded > MAX_ARCHIVE_BYTES:
                        raise WorkbookValidationError(['Workbook exceeds the archive limit.'])
                    scan = (previous + chunk).replace(b'\x00', b'').upper()
                    if b'<!DOCTYPE' in scan or b'<!ENTITY' in scan:
                        raise WorkbookValidationError(['Invalid workbook archive.'])
                    previous = chunk[-64:]
    stream.seek(0)
    return read_employee_rows(stream, max_rows=settings.EMPLOYEE_IMPORT_MAX_ROWS)


def _safe_errors(messages):
    # Never persist raw cell values, exception text, paths or credentials.
    allowed = {
        'Protected account or insufficient permissions.',
        'national_id is required for new employees',
        'Existing employee has no profile',
        'Building is inactive.',
        'Department is inactive.',
        'national_id must be stored as Excel text',
        'formulas are not allowed',
        'use TRUE or FALSE',
        'value is required',
    }
    result = []
    for message in messages[:100]:
        match = re.match(r'^Employees!(\d{1,8}): (.*)$', str(message))
        if match:
            reason = match[2]
            if reason.startswith('duplicate personnel_number:'):
                reason = 'Duplicate personnel number.'
            elif reason not in allowed:
                reason = 'Invalid row data.'
            result.append(f'Employees!{match[1]}: {reason}')
        elif message in {
            'Workbook exceeds the size limit.',
            'Workbook exceeds the archive limit.',
            'Workbook exceeds the allowed dimensions.',
            'Invalid workbook archive.',
            'Employee import is not authorized.',
            'Missing required sheet: Employees',
            'Employees: no data rows found',
        }:
            result.append(message)
        else:
            result.append('Workbook validation or authorization failed.')
    return result or ['Workbook validation failed.']


@sensitive_variables()
def process_employee_import(job_id):
    job = _claim(job_id)
    if job is None:
        # Redelivery of a terminal task can retry file cleanup safely.
        if EmployeeImportJob.objects.filter(pk=job_id, status__in=(Status.COMPLETED, Status.FAILED)).exists():
            _cleanup(job_id)
        return
    token = job.attempt_token
    try:
        # Never pass a missing owner as None to the trusted CLI import path.
        _require_import_actor(CustomUser.objects.filter(pk=job.created_by_id).first())
        rows = _read_rows(job.pk)
        # Validate permissions/targets before hashing, then recheck on write.
        apply_employee_rows(rows, dry_run=True, actor_id=job.created_by_id)
        updated = EmployeeImportJob.objects.filter(
            pk=job.pk,
            status=Status.PROCESSING,
            attempt_token=token,
        ).update(total_rows=len(rows))
        if not updated:
            return

        def finalize(count):
            # Called INSIDE the import transaction. A lost claim rolls back all writes.
            updated = EmployeeImportJob.objects.filter(
                pk=job.pk,
                status=Status.PROCESSING,
                attempt_token=token,
            ).update(
                status=Status.COMPLETED,
                total_rows=count,
                processed_rows=count,
                errors=[],
                finished_at=timezone.now(),
                attempt_token=None,
            )
            if not updated:
                raise ValidationError('Employee import claim expired.')

        apply_employee_rows(rows, actor_id=job.created_by_id, on_persist=finalize)
    except BadZipFile:
        _terminal(job.pk, token, ['Invalid workbook archive.'])
    except WorkbookValidationError as exc:
        _terminal(job.pk, token, _safe_errors(exc.errors))
    except ValidationError as exc:
        _terminal(job.pk, token, _safe_errors(exc.messages))
    except Exception:
        # Unexpected exceptions may include workbook values or SQL parameters.
        # Do not expose them in task logs or persisted error messages.
        _terminal(job.pk, token, ['Employee import failed. Submit a new workbook.'])
    else:
        _cleanup(job.pk)


def expire_employee_imports():
    """Fail abandoned jobs, without replaying potentially outdated employee edits."""
    now = timezone.now()
    expired = 0
    for status, field, timeout in (
        (Status.PENDING, 'created_at', PENDING_TIMEOUT),
        (Status.PROCESSING, 'started_at', timedelta(seconds=settings.EMPLOYEE_IMPORT_RECOVERY_TIMEOUT)),
    ):
        expired += EmployeeImportJob.objects.filter(
            status=status,
            **{f'{field}__lt': now - timeout},
        ).update(
            status=Status.FAILED,
            finished_at=now,
            attempt_token=None,
            errors=['Employee import expired. Submit a new workbook.'],
        )
    return expired


def cleanup_terminal_imports():
    cleaned = 0
    for job_id in (
        EmployeeImportJob.objects.filter(
            status__in=(Status.COMPLETED, Status.FAILED),
        )
        .values_list('pk', flat=True)
        .iterator()
    ):
        cleaned += int(_cleanup(job_id))
    return cleaned


def cleanup_orphan_imports():
    """Remove old canonical workbook keys whose job was never committed."""
    storage = storages['employee_imports']
    cutoff = timezone.now() - ORPHAN_TIMEOUT
    cleaned = 0
    try:
        _, filenames = storage.listdir('')
    except OSError:
        return 0
    for name in filenames:
        try:
            job_id = UUID(name.removesuffix('.xlsx'))
            if job_id.version != 7 or name != workbook_key(job_id):
                continue
        except ValueError:
            continue
        try:
            if storage.get_modified_time(name) >= cutoff:
                continue
        except OSError:
            continue
        if not EmployeeImportJob.objects.filter(pk=job_id).exists():
            cleaned += int(_cleanup(job_id))
    return cleaned

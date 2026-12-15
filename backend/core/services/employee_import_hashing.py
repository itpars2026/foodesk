"""Bounded credential preparation; never perform database writes in threads."""

from django.conf import settings
from django.views.decorators.debug import sensitive_variables

from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
import os
from pathlib import Path
import sys

from core.models import CustomUser

MAX_HASH_THREADS = 4
CGROUP_ROOT = Path('/sys/fs/cgroup')
CGROUP_MEMBERSHIP = Path('/proc/self/cgroup')


def _affinity_cpus():
    if hasattr(os, 'sched_getaffinity'):
        with suppress(OSError):
            return max(1, len(os.sched_getaffinity(0)))
    return os.process_cpu_count() or 1


def _cgroup_cpus():
    """Use visible cgroup limits; unknown Linux layouts fall back to one CPU."""
    try:
        # Docker cgroup namespaces normally expose the container as '/'.
        # Inspect the visible ancestors as well for non-namespaced cgroup v2.
        membership = CGROUP_MEMBERSHIP.read_text().splitlines()
        relative = next((line[3:] for line in membership if line.startswith('0::')), None)
        if relative is not None:
            group = (CGROUP_ROOT / relative.lstrip('/')).resolve()
            if not group.is_relative_to(CGROUP_ROOT) or not (group / 'cpu.max').is_file():
                return 1
            limits = []
            for path in (group, *group.parents):
                if path != CGROUP_ROOT and CGROUP_ROOT not in path.parents:
                    break
                quota_file = path / 'cpu.max'
                if quota_file.is_file():
                    quota, period = quota_file.read_text().split()
                    if quota != 'max':
                        limits.append(max(1, int(quota) // int(period)))
            return min(limits, default=MAX_HASH_THREADS)
    except (OSError, ValueError, ZeroDivisionError):
        return 1
    # Unverified cgroup v1 or other Linux layouts are deliberately conservative.
    return 1


def resolve_hash_threads(configured):
    requested = MAX_HASH_THREADS if configured == 'auto' else int(configured)
    if requested == 1:
        return 1
    capacity = _affinity_cpus()
    if sys.platform.startswith('linux'):
        capacity = min(capacity, _cgroup_cpus())
    return max(1, min(requested, MAX_HASH_THREADS, capacity))


@sensitive_variables()
def _hash_employee_password(row):
    # Keep Django's password algorithm, salt generation and work factor intact.
    user = CustomUser(username=row.personnel_number)
    user.set_password(row.national_id)
    return row.personnel_number, user.password


@sensitive_variables()
def prepare_password_hashes(rows, existing_ids, *, parallel=False):
    new_rows = tuple(row for row in rows if row.personnel_number not in existing_ids)
    if not new_rows:
        return {}
    threads = resolve_hash_threads(settings.EMPLOYEE_IMPORT_HASH_THREADS) if parallel else 1
    threads = min(threads, len(new_rows))
    if threads == 1:
        return dict(map(_hash_employee_password, new_rows))

    hashes = {}
    with ThreadPoolExecutor(max_workers=threads) as executor:
        # Keep at most one batch in flight. On a soft timeout or hashing error,
        # executor shutdown must not wait for the rest of a large workbook.
        for offset in range(0, len(new_rows), threads):
            hashes.update(executor.map(_hash_employee_password, new_rows[offset : offset + threads]))
    return hashes

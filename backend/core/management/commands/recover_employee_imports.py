from django.core.management.base import BaseCommand

from core.services.employee_import_jobs import cleanup_orphan_imports, cleanup_terminal_imports, expire_employee_imports


class Command(BaseCommand):
    help = 'Expire abandoned employee import jobs and remove terminal workbook files.'

    def handle(self, *args, **options):
        expired = expire_employee_imports()
        cleaned = cleanup_terminal_imports()
        orphans = cleanup_orphan_imports()
        self.stdout.write(f'EXPIRED={expired} CLEANUP_SUCCEEDED={cleaned} ORPHANS_CLEANED={orphans}')

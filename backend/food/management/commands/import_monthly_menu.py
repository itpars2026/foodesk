from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError, CommandParser

from pathlib import Path
from typing import Any

from food.excel.imports.menus import MenuWorkbookValidationError, import_monthly_menu


class Command(BaseCommand):
    help = 'Import daily menus and monthly Toman prices from an .xlsx workbook.'

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument('workbook', type=Path)
        parser.add_argument(
            '--actor',
            required=True,
            help='Username of the authorized monthly pricing operator.',
        )
        parser.add_argument(
            '--dry-run', action='store_true', help='Validate the workbook and roll back all imported records.'
        )

    def handle(self, *args: Any, **options: Any) -> None:
        user_model = get_user_model()

        try:
            actor = user_model.objects.get(
                username=options['actor'],
            )
        except user_model.DoesNotExist as exc:
            raise CommandError('Import actor does not exist.') from exc

        try:
            counts = import_monthly_menu(
                options['workbook'],
                actor=actor,
                dry_run=options['dry_run'],
            )
        except MenuWorkbookValidationError as exc:
            raise CommandError(str(exc)) from exc

        mode = 'validated' if options['dry_run'] else 'imported'
        summary = ', '.join(f'{key}: {count}' for key, count in counts.items())
        self.stdout.write(self.style.SUCCESS(f'Successfully {mode} monthly menus ({summary}).'))

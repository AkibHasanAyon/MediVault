from django.core.management.base import BaseCommand

from apps.accounts.deletion import GRACE_DAYS, due_for_purge, purge_due_accounts


class Command(BaseCommand):
    help = (f"Carry out patient account deletions whose {GRACE_DAYS}-day grace period has ended (T10.100). "
            "The same job runs daily under Celery Beat; use this where Beat is not running.")

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='Only list the accounts that are due.')

    def handle(self, *args, dry_run=False, **options):
        due = list(due_for_purge())
        if dry_run:
            for user in due:
                self.stdout.write(f"due: {user.id} (requested {user.deletion_requested_at:%Y-%m-%d %H:%M})")
            self.stdout.write(f"{len(due)} account(s) due.")
            return
        self.stdout.write(f"{purge_due_accounts()} account(s) deleted.")

import logging

from celery import shared_task

from .deletion import purge_due_accounts

logger = logging.getLogger('medivault.accounts')


@shared_task
def purge_due_account_deletions():
    """Daily (Celery Beat): carry out account deletions whose 14-day grace period has ended (T10.100)."""
    count = purge_due_accounts()
    logger.info("Account deletions carried out: %d", count)
    return count

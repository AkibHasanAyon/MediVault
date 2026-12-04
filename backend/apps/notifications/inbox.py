"""Create in-app notifications. Never raises: a notice must not break the action that caused it."""
import logging

logger = logging.getLogger('medivault.notifications')


def notify(user, kind, title, body='', link=''):
    if user is None:
        return None
    try:
        from .models import Notification
        return Notification.objects.create(user=user, kind=kind, title=title[:200], body=body, link=link[:200])
    except Exception:
        logger.exception("Could not create in-app notification %s for user %s", kind, getattr(user, 'id', None))
        return None

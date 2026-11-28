import calendar
import logging
import re
import unicodedata
from datetime import date, timedelta
from django.utils import timezone

from apps.appointments.models import FollowUpReminder
from apps.prescriptions.models import Prescription

logger = logging.getLogger('medivault.prescriptions')

_BN_DIGITS = str.maketrans('০১২৩৪৫৬৭৮৯', '0123456789')
_NUMBER_WORDS = {
    'one': 1, 'a': 1, 'an': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6,
    'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10, 'eleven': 11, 'twelve': 12,
    'এক': 1, 'দুই': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'ছয়': 6, 'সাত': 7, 'আট': 8,
    'নয়': 9, 'দশ': 10,
}
_UNIT_DAYS = {'day': 1, 'days': 1, 'দিন': 1, 'week': 7, 'weeks': 7, 'wk': 7, 'wks': 7, 'সপ্তাহ': 7}
_MONTH_UNITS = {'month': 1, 'months': 1, 'mo': 1, 'mon': 1, 'মাস': 1, 'year': 12, 'years': 12, 'বছর': 12}
_INTERVAL_RE = re.compile(
    # Whole words only: "data month" is not "a month", "2 more" is not "2 mo".
    r'(?<!\w)(?P<n>\d{1,3}|' + '|'.join(sorted(map(re.escape, _NUMBER_WORDS), key=len, reverse=True)) + r')\s*'
    r'(?P<unit>days?|weeks?|wks?|wk|months?|mon|mo|years?|দিন|সপ্তাহ|মাস|বছর)(?!\w)',
    re.IGNORECASE,
)


def _add_months(d: date, months: int) -> date:
    month_index = d.month - 1 + months
    year, month = d.year + month_index // 12, month_index % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def parse_follow_up_date(notes: str, from_date: date | None = None) -> date | None:
    """
    Reads a follow-up interval from the doctor's notes (PRD APT-2), e.g. "Review after 3 months",
    "follow up in 2 weeks", "৩ মাস পর আসবেন". Returns None when no interval is stated:
    a follow-up date is never guessed.
    """
    if not notes:
        return None
    text = unicodedata.normalize('NFC', notes).translate(_BN_DIGITS)
    match = _INTERVAL_RE.search(text)
    if not match:
        return None
    raw_n, unit = match.group('n').lower(), match.group('unit').lower()
    n = int(raw_n) if raw_n.isdigit() else _NUMBER_WORDS.get(raw_n)
    if not n:
        return None
    start = from_date or timezone.localdate()
    if unit in _MONTH_UNITS:
        months = n * _MONTH_UNITS[unit]
        return _add_months(start, months) if 0 < months <= 36 else None
    days = n * _UNIT_DAYS.get(unit, 0)
    return start + timedelta(days=days) if 0 < days <= 1100 else None

class FollowUpService:
    """
    Manages follow-up memory and milestone escalation reminders:
    - Milestone 1: early notice 2.5 months after the visit (long-interval follow-ups only)
    - Milestone 2: 1 week before
    - Milestone 3: Due date
    """

    @classmethod
    def schedule_follow_up_milestones(cls, prescription: Prescription) -> list[FollowUpReminder]:
        if not prescription.follow_up_date:
            return []

        due_date = prescription.follow_up_date
        today = timezone.localdate()
        days_ahead = (due_date - today).days

        created_reminders = []

        # 1. Milestone 1: early notice 2.5 months (75 days) AFTER the visit, per Feature List
        #    "2.5 months -> 1 week -> due" (e.g. a 3-month review: +75, +83, +90 days).
        #    Only meaningful if it lands before the 1-week reminder.
        visit_date = timezone.localdate(prescription.created_at) if prescription.created_at else today
        early_date = visit_date + timedelta(days=75)
        if early_date < due_date - timedelta(days=7):
            r1, _ = FollowUpReminder.objects.get_or_create(
                prescription=prescription,
                milestone_stage=FollowUpReminder.Milestone.TWO_MONTHS_BEFORE,
                defaults={
                    "patient": prescription.patient,
                    "doctor": prescription.doctor,
                    "due_date": early_date,
                    "is_dispatched": False,
                }
            )
            created_reminders.append(r1)

        # 2. Milestone 2: 1 Week Before (if follow-up is at least 8 days away)
        if days_ahead >= 8:
            week_date = due_date - timedelta(days=7)
            r2, _ = FollowUpReminder.objects.get_or_create(
                prescription=prescription,
                milestone_stage=FollowUpReminder.Milestone.ONE_WEEK_BEFORE,
                defaults={
                    "patient": prescription.patient,
                    "doctor": prescription.doctor,
                    "due_date": week_date,
                    "is_dispatched": False,
                }
            )
            created_reminders.append(r2)

        # 3. Milestone 3: Exact Due Date
        r3, _ = FollowUpReminder.objects.get_or_create(
            prescription=prescription,
            milestone_stage=FollowUpReminder.Milestone.DUE_DATE,
            defaults={
                "patient": prescription.patient,
                "doctor": prescription.doctor,
                "due_date": due_date,
                "is_dispatched": False,
            }
        )
        created_reminders.append(r3)

        logger.info(
            "Scheduled %d follow-up milestone reminders for prescription %s (Due: %s)",
            len(created_reminders), prescription.id, due_date
        )
        return created_reminders


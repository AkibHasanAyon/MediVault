import re
from datetime import time
from typing import List, Tuple
from django.db import transaction

from apps.medications.models import Medication, MedicationReminder

class ScheduleBuilder:
    """
    Parses clinical frequency patterns commonly used in Bangladesh and South Asia
    (e.g. '1+0+1', '1+1+1', '0+0+1') and constructs appropriate reminder alarm slots.
    """

    # Standard default times for dose patterns in Asia/Dhaka
    TIME_MORNING = time(8, 0)      # 08:00 AM
    TIME_NOON = time(14, 0)        # 02:00 PM
    TIME_EVENING = time(18, 0)     # 06:00 PM
    TIME_NIGHT = time(21, 0)       # 09:00 PM

    # Slot times for each position of an N-part "a+b+c" pattern.
    POSITION_SLOTS = {
        1: [(TIME_MORNING, "Daily Dose")],
        2: [(TIME_MORNING, "Morning Dose"), (TIME_NIGHT, "Night Dose")],
        3: [(TIME_MORNING, "Morning Dose"), (TIME_NOON, "Noon Dose"), (TIME_NIGHT, "Night Dose")],
        4: [(time(8, 0), "Morning Dose"), (time(12, 0), "Noon Dose"),
            (time(18, 0), "Evening Dose"), (time(22, 0), "Night Dose")],
    }

    # Common prescription abbreviations / phrases -> equivalent position pattern.
    WORD_PATTERNS = {
        'od': '1', 'qd': '1', 'oncedaily': '1', 'once': '1', 'daily': '1',
        'hs': '0+0+1', 'atnight': '0+0+1', 'atbedtime': '0+0+1', 'bedtime': '0+0+1',
        'bd': '1+0+1', 'bid': '1+0+1', 'twicedaily': '1+0+1', 'twice': '1+0+1',
        'tds': '1+1+1', 'tid': '1+1+1', 'thricedaily': '1+1+1', 'threetimesdaily': '1+1+1',
        'qds': '1+1+1+1', 'qid': '1+1+1+1', 'fourtimesdaily': '1+1+1+1',
    }

    _PART_RE = re.compile(r'^(?:\d+(?:\.\d+)?|\d+/\d+|½|¼|¾)$')

    @staticmethod
    def _is_nonzero(part: str) -> bool:
        if part in ('½', '¼', '¾'):
            return True
        if '/' in part:
            num, _, den = part.partition('/')
            return int(den) != 0 and int(num) != 0
        return float(part) != 0

    @classmethod
    def parse_dosage_pattern(cls, pattern: str) -> List[Tuple[time, str]]:
        """
        Interprets a dosage pattern into reminder slots. Every position is honoured:
          '1+0+1'   -> 08:00, 21:00          '1+0'     -> 08:00 only
          '0+1'     -> 21:00 only            '1+0+0+1' -> 08:00, 22:00
          '½+0+½'   -> 08:00, 21:00          'BD'      -> 08:00, 21:00
        An unrecognised or empty pattern yields NO reminders (PRD PR3: never invent a dose
        schedule); the patient sets reminder times explicitly instead (MED-3).
        """
        if not pattern:
            return []
        as_word = re.sub(r'[\s\-_.]+', '', pattern.lower())
        compact = cls.WORD_PATTERNS.get(as_word) or pattern.replace(' ', '')

        parts = compact.split('+')
        if not (1 <= len(parts) <= 4) or not all(cls._PART_RE.match(p) for p in parts):
            return []

        return [
            slot for part, slot in zip(parts, cls.POSITION_SLOTS[len(parts)])
            if cls._is_nonzero(part)
        ]

    @classmethod
    @transaction.atomic
    def generate_reminders_for_medication(cls, medication: Medication, enabled: bool = True) -> List[MedicationReminder]:
        """
        Generates and persists MedicationReminder schedule for the given Medication.
        Existing reminders are preserved if already configured. Pass enabled=False to create
        the schedule in the 'not activated' state pending patient review (PRD §7.4).
        """
        if medication.reminders.exists():
            return list(medication.reminders.all())

        parsed_slots = cls.parse_dosage_pattern(medication.dosage_pattern)
        reminders = []
        for reminder_time, label in parsed_slots:
            reminder = MedicationReminder.objects.create(
                medication=medication,
                reminder_time=reminder_time,
                label=label,
                is_enabled=enabled
            )
            reminders.append(reminder)

        return reminders


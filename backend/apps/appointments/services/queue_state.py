"""
Chamber queue finite state machine (PRD AS-5 / §7.2).

Every state change — from the assistant desk or the doctor's chamber — goes through
`transition_entry`, which enforces the allowed transitions, keeps timestamps honest,
allows at most one CALLED_IN patient per doctor queue, and writes an audit row.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.appointments.models import QueueEntry, QueueStateChange
from apps.common.i18n import msg, tr

S = QueueEntry.State

# Shown inside error messages. English keeps the state codes the desk already shows.
STATE_TEXT = {
    'WAITING': msg('WAITING'), 'CALLED_IN': msg('CALLED_IN'), 'IN_CHAMBER': msg('IN_CHAMBER'),
    'SKIPPED': msg('SKIPPED'), 'NO_SHOW': msg('NO_SHOW'), 'DONE': msg('DONE'),
}


def _state(value):
    return tr(STATE_TEXT[value]) if value in STATE_TEXT else value

ALLOWED_TRANSITIONS = {
    S.WAITING: {S.CALLED_IN, S.SKIPPED, S.NO_SHOW},
    # CALLED_IN -> WAITING is "Undo Call In".
    S.CALLED_IN: {S.WAITING, S.IN_CHAMBER, S.DONE, S.SKIPPED, S.NO_SHOW},
    S.IN_CHAMBER: {S.DONE},
    S.SKIPPED: {S.WAITING, S.CALLED_IN, S.NO_SHOW},
    # A no-show who turns up late can be re-queued or called straight in.
    S.NO_SHOW: {S.WAITING, S.CALLED_IN},
    S.DONE: set(),  # terminal
}

# Fallback per-patient consultation length when there is no completed visit to learn from.
DEFAULT_CONSULT_MINUTES = 7
HISTORY_DAYS = 30


class QueueTransitionError(Exception):
    def __init__(self, message: str, status_code: int = 409):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def _other_called_in(entry):
    return QueueEntry.objects.filter(
        clinic_id=entry.clinic_id, doctor_id=entry.doctor_id, queue_date=entry.queue_date,
        state=S.CALLED_IN,
    ).exclude(id=entry.id)


def transition_entry(entry: QueueEntry, new_state: str, user=None) -> QueueEntry:
    """Moves a queue entry to new_state or raises QueueTransitionError (nothing is changed)."""
    with transaction.atomic():
        locked = QueueEntry.objects.select_for_update().get(id=entry.id)
        old_state = locked.state
        if new_state == old_state:
            raise QueueTransitionError(tr("Token {0} is already {1}.", locked.token_display, _state(old_state)))
        if new_state not in ALLOWED_TRANSITIONS.get(old_state, set()):
            raise QueueTransitionError(
                tr("Cannot change token {0} from {1} to {2}.", locked.token_display, _state(old_state), _state(new_state))
            )
        if new_state == S.CALLED_IN:
            other = _other_called_in(locked).first()
            if other is not None:
                raise QueueTransitionError(
                    tr("Token {0} is already called in. Start, finish, mark no-show or undo that call before calling another patient.", other.token_display)
                )

        now = timezone.now()
        is_undo = old_state == S.CALLED_IN and new_state == S.WAITING
        previous_called_at = locked.called_at

        locked.state = new_state
        if new_state == S.CALLED_IN:
            locked.called_at = now
        elif new_state == S.WAITING:
            # Back in the lobby: the earlier call no longer counts towards wait/consult metrics.
            locked.called_at = None
        if new_state == S.DONE:
            locked.completed_at = now
        locked.save(update_fields=['state', 'called_at', 'completed_at', 'updated_at'])

        QueueStateChange.objects.create(
            entry=locked, from_state=old_state, to_state=new_state,
            changed_by=user if (user is not None and user.is_authenticated) else None,
            is_undo=is_undo,
            previous_called_at=previous_called_at if previous_called_at != locked.called_at else None,
        )
    entry.refresh_from_db()
    return entry


def _consult_durations(qs):
    durations = []
    for called_at, completed_at in qs.values_list('called_at', 'completed_at'):
        seconds = (completed_at - called_at).total_seconds()
        if seconds > 0:
            durations.append(seconds / 60)
    return durations


def consult_stats(clinic_id, doctor_id, on_date=None):
    """
    (average minutes, number of visits it is based on, basis) for this doctor's completed visits:
    today's first, then the last HISTORY_DAYS days. (None, 0, 'NONE') with nothing to learn from.
    """
    on_date = on_date or timezone.localdate()
    base = QueueEntry.objects.filter(
        clinic_id=clinic_id, doctor_id=doctor_id, state=S.DONE,
        called_at__isnull=False, completed_at__isnull=False,
    )
    for basis, qs in (
        ('TODAY', base.filter(queue_date=on_date)),
        ('LAST_30_DAYS', base.filter(queue_date__gte=on_date - timedelta(days=HISTORY_DAYS), queue_date__lte=on_date)),
    ):
        durations = _consult_durations(qs)
        if durations:
            return sum(durations) / len(durations), len(durations), basis
    return None, 0, 'NONE'


def wait_estimate(clinic_id, doctor_id, on_date=None) -> dict:
    """
    Honest wait estimate for a new token (PRD AS-4, design A04/A04a): minutes is None when there
    are no completed visits to base it on, instead of inventing a number.
    """
    on_date = on_date or timezone.localdate()
    ahead = QueueEntry.objects.filter(
        clinic_id=clinic_id, doctor_id=doctor_id, queue_date=on_date,
    ).filter(Q(state=S.WAITING) | Q(state=S.CALLED_IN) | Q(state=S.IN_CHAMBER)).count()
    per_patient, samples, basis = consult_stats(clinic_id, doctor_id, on_date)
    minutes = min(int(round(ahead * per_patient)), 32767) if per_patient is not None else None
    return {
        "minutes": minutes,
        "patients_ahead": ahead,
        "per_patient_minutes": round(per_patient, 1) if per_patient is not None else None,
        "samples": samples,
        "basis": basis,
    }


def average_consult_minutes(clinic_id, doctor_id, on_date=None):
    """
    Average consultation length (called -> completed) for this doctor's completed visits:
    today's first, then the last HISTORY_DAYS days. None when there is nothing to learn from.
    """
    on_date = on_date or timezone.localdate()
    base = QueueEntry.objects.filter(
        clinic_id=clinic_id, doctor_id=doctor_id, state=S.DONE,
        called_at__isnull=False, completed_at__isnull=False,
    )
    for qs in (
        base.filter(queue_date=on_date),
        base.filter(queue_date__gte=on_date - timedelta(days=HISTORY_DAYS), queue_date__lte=on_date),
    ):
        durations = _consult_durations(qs)
        if durations:
            return sum(durations) / len(durations)
    return None


def estimate_wait_minutes(clinic_id, doctor_id, on_date=None) -> int:
    """
    Estimated wait for a newly issued token (PRD AS-4): patients ahead (waiting, called or with
    the doctor) multiplied by the average completed-visit duration.
    """
    on_date = on_date or timezone.localdate()
    ahead = QueueEntry.objects.filter(
        clinic_id=clinic_id, doctor_id=doctor_id, queue_date=on_date,
    ).filter(Q(state=S.WAITING) | Q(state=S.CALLED_IN) | Q(state=S.IN_CHAMBER)).count()
    per_patient = average_consult_minutes(clinic_id, doctor_id, on_date) or DEFAULT_CONSULT_MINUTES
    return min(int(round(ahead * per_patient)), 32767)

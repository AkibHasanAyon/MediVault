import logging
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import BloodGlucoseLog, BloodPressureLog
from .alert_engine import DangerAlertEngine
from .tasks import dispatch_danger_alert_task

logger = logging.getLogger('medivault.alerts')


def _only_flag_update(update_fields, flag: str) -> bool:
    """True for the internal save that just persists the danger flag (avoids recursion)."""
    return bool(update_fields) and set(update_fields) <= {flag, 'updated_at'}


@receiver(post_save, sender=BloodGlucoseLog)
def on_glucose_logged(sender, instance, created, update_fields=None, **kwargs):
    """
    Evaluates a glucose reading against clinical danger thresholds on create AND on edit (ALR-1).
    - Becomes dangerous (new reading or edited into range): create alert + emergency dispatch.
    - Edited out of the danger range: clear the reading's flag. The historical alert is kept;
      we never assume the patient is "cured" (ALR-4).
    """
    if _only_flag_update(update_fields, 'is_danger'):
        return

    from .ranges import effective
    r = effective(instance.patient, instance.family_member_id)["values"]  # personal ranges if a doctor set them
    is_danger_now = DangerAlertEngine.is_glucose_danger(instance.glucose_value_mmol, r)

    if is_danger_now and (created or not instance.is_danger):
        alert = DangerAlertEngine.evaluate_glucose(instance, r)
        if alert:
            instance.is_danger = True
            instance.save(update_fields=['is_danger'])
            dispatch_danger_alert_task.delay(str(alert.id))
    elif not is_danger_now and instance.is_danger:
        instance.is_danger = False
        instance.save(update_fields=['is_danger'])


@receiver(post_save, sender=BloodPressureLog)
def on_blood_pressure_logged(sender, instance, created, update_fields=None, **kwargs):
    """
    Evaluates BP against Hypertensive Crisis thresholds (Systolic > 180 OR Diastolic > 120)
    on create AND on edit, with the same flag semantics as glucose.
    """
    if _only_flag_update(update_fields, 'is_crisis'):
        return

    from .ranges import effective
    r = effective(instance.patient, instance.family_member_id)["values"]
    is_crisis_now = DangerAlertEngine.is_bp_crisis(instance.systolic_mmHg, instance.diastolic_mmHg, r)

    if is_crisis_now and (created or not instance.is_crisis):
        alert = DangerAlertEngine.evaluate_blood_pressure(instance, r)
        if alert:
            instance.is_crisis = True
            instance.save(update_fields=['is_crisis'])
            dispatch_danger_alert_task.delay(str(alert.id))
    elif not is_crisis_now and instance.is_crisis:
        instance.is_crisis = False
        instance.save(update_fields=['is_crisis'])

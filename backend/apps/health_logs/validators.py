from decimal import Decimal
from django.core.exceptions import ValidationError
from apps.common.i18n import tr

# Hard physiological limits (reject typos outside human survivability / measurement plausibility)
MIN_GLUCOSE_MMOL = Decimal('0.5')
MAX_GLUCOSE_MMOL = Decimal('60.0')

MIN_SYSTOLIC = 40
MAX_SYSTOLIC = 300

MIN_DIASTOLIC = 30
MAX_DIASTOLIC = 200

MIN_PULSE_BPM = 30
MAX_PULSE_BPM = 250

MIN_WEIGHT_KG = Decimal('1.0')
MAX_WEIGHT_KG = Decimal('400.0')

def validate_glucose_value(value):
    if value < MIN_GLUCOSE_MMOL or value > MAX_GLUCOSE_MMOL:
        raise ValidationError(
            tr("Plausible blood glucose range is {0} to {1} mmol/L. Value {2} is out of physiological bounds.", MIN_GLUCOSE_MMOL, MAX_GLUCOSE_MMOL, value)
        )

def validate_systolic_value(value):
    if value < MIN_SYSTOLIC or value > MAX_SYSTOLIC:
        raise ValidationError(
            tr("Plausible systolic blood pressure is {0} to {1} mmHg.", MIN_SYSTOLIC, MAX_SYSTOLIC)
        )

def validate_diastolic_value(value):
    if value < MIN_DIASTOLIC or value > MAX_DIASTOLIC:
        raise ValidationError(
            tr("Plausible diastolic blood pressure is {0} to {1} mmHg.", MIN_DIASTOLIC, MAX_DIASTOLIC)
        )

def validate_pulse_value(value):
    if value is not None and (value < MIN_PULSE_BPM or value > MAX_PULSE_BPM):
        raise ValidationError(
            tr("Plausible pulse rate is {0} to {1} bpm.", MIN_PULSE_BPM, MAX_PULSE_BPM)
        )

def validate_weight_value(value):
    if value < MIN_WEIGHT_KG or value > MAX_WEIGHT_KG:
        raise ValidationError(
            tr("Plausible weight is {0} to {1} kg.", MIN_WEIGHT_KG, MAX_WEIGHT_KG)
        )


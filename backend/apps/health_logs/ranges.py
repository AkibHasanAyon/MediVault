"""
Alert ranges: when a reading shows a warning, and when it raises an emergency alert.

Universal defaults apply to everyone. A doctor may set different ranges for one patient (or one
family profile) during a consultation, i.e. while holding an active QR share (product decision
2026-12). Emergency thresholds can only be made MORE sensitive by a doctor, never less: the
low-sugar emergency can move up from 3.9, the high-sugar and BP-crisis levels can only move down.

Meaning of each value:
  *_low / glucose_low ......... warn when the reading is BELOW it
  *_high ...................... warn when the reading is AT OR ABOVE it
  glucose_danger_low .......... emergency alert BELOW it
  glucose_danger_high / bp_crisis_* ... emergency alert ABOVE it
"""
from decimal import Decimal, InvalidOperation

from apps.common.i18n import msg, tr

# key: (default, kind, min allowed, max allowed, label, unit)
FIELDS = {
    'glucose_low': (Decimal('4.0'), 'dec', Decimal('3.5'), Decimal('6.0'), 'Low blood glucose warning (below)', 'mmol/L'),
    'glucose_fasting_high': (Decimal('5.6'), 'dec', Decimal('5.0'), Decimal('10.0'), 'High fasting glucose warning (at or above)', 'mmol/L'),
    'glucose_after_meal_high': (Decimal('7.8'), 'dec', Decimal('6.0'), Decimal('14.0'), 'High after-meal / random glucose warning (at or above)', 'mmol/L'),
    'glucose_danger_low': (Decimal('3.9'), 'dec', Decimal('3.9'), Decimal('5.0'), 'Low-sugar emergency (below)', 'mmol/L'),
    'glucose_danger_high': (Decimal('16.0'), 'dec', Decimal('11.1'), Decimal('16.0'), 'High-sugar emergency (above)', 'mmol/L'),
    'bp_systolic_high': (121, 'int', 110, 160, 'High systolic warning (at or above)', 'mmHg'),
    'bp_diastolic_high': (81, 'int', 70, 100, 'High diastolic warning (at or above)', 'mmHg'),
    'bp_systolic_low': (90, 'int', 80, 110, 'Low systolic warning (below)', 'mmHg'),
    'bp_diastolic_low': (60, 'int', 50, 70, 'Low diastolic warning (below)', 'mmHg'),
    'bp_crisis_systolic': (180, 'int', 160, 180, 'BP crisis emergency, systolic (above)', 'mmHg'),
    'bp_crisis_diastolic': (120, 'int', 100, 120, 'BP crisis emergency, diastolic (above)', 'mmHg'),
}
DEFAULTS = {k: v[0] for k, v in FIELDS.items()}
EMERGENCY_FIELDS = {'glucose_danger_low', 'glucose_danger_high', 'bp_crisis_systolic', 'bp_crisis_diastolic'}


def effective(patient, family_member=None) -> dict:
    """{'values': merged ranges, 'custom': {field: value} set by a doctor, 'override': row or None}."""
    from .models import AlertRangeOverride
    fm_id = getattr(family_member, 'id', family_member)
    override = (
        AlertRangeOverride.objects.filter(patient=patient, family_member_id=fm_id, is_active=True)
        .select_related('set_by__user').order_by('-created_at').first()
    )
    values, custom = dict(DEFAULTS), {}
    if override:
        for key in FIELDS:
            v = getattr(override, key)
            if v is not None:
                values[key] = v
                custom[key] = v
    return {"values": values, "custom": custom, "override": override}


def _num(v):
    return float(v) if isinstance(v, Decimal) else v


def describe(eff) -> dict:
    """API shape shared by the patient and doctor endpoints."""
    ov = eff["override"]
    return {
        "values": {k: _num(v) for k, v in eff["values"].items()},
        "defaults": {k: _num(v) for k, v in DEFAULTS.items()},
        "custom_fields": sorted(eff["custom"]),
        "is_custom": bool(eff["custom"]),
        "fields": [
            {"key": k, "label": f[4], "unit": f[5], "min": _num(f[2]), "max": _num(f[3]), "emergency": k in EMERGENCY_FIELDS}
            for k, f in FIELDS.items()
        ],
        "set_by_name": ov.set_by.user.full_name if ov and ov.set_by else None,
        "set_at": ov.created_at.isoformat() if ov else None,
        "reason": ov.reason if ov else "",
    }


def clean_override(data) -> tuple:
    """Validate a doctor's ranges. Returns (cleaned {field: value or None}, errors {field: [msg]})."""
    cleaned, errors = {}, {}
    for key, (default, kind, lo, hi, label, unit) in FIELDS.items():
        if key not in data:
            continue
        raw = data.get(key)
        if raw in (None, ''):
            cleaned[key] = None  # back to the universal default
            continue
        try:
            v = Decimal(str(raw)).quantize(Decimal('0.1')) if kind == 'dec' else int(str(raw))
        except (InvalidOperation, ValueError):
            errors[key] = [tr("Enter a number in {0}.", unit)]
            continue
        if not (lo <= v <= hi):
            if key in EMERGENCY_FIELDS:
                errors[key] = [tr("Emergency alerts can only be made more sensitive: use {0}–{1} {2} (general level {3}).", lo, hi, unit, default)]
            else:
                errors[key] = [tr("Use a value between {0} and {1} {2}.", lo, hi, unit)]
            continue
        cleaned[key] = None if v == default else v
    if errors:
        return cleaned, errors

    m = dict(DEFAULTS)
    m.update({k: v for k, v in cleaned.items() if v is not None})
    checks = [
        ('glucose_low', m['glucose_danger_low'] <= m['glucose_low'], msg("The low warning cannot be below the low-sugar emergency level.")),
        ('glucose_fasting_high', m['glucose_low'] < m['glucose_fasting_high'] < m['glucose_danger_high'],
         msg("The fasting high warning must sit between the low warning and the high-sugar emergency.")),
        ('glucose_after_meal_high', m['glucose_low'] < m['glucose_after_meal_high'] <= m['glucose_danger_high'],
         msg("The after-meal high warning must sit between the low warning and the high-sugar emergency.")),
        ('bp_systolic_high', m['bp_systolic_low'] < m['bp_systolic_high'] <= m['bp_crisis_systolic'],
         msg("Systolic: low warning < high warning ≤ crisis level.")),
        ('bp_diastolic_high', m['bp_diastolic_low'] < m['bp_diastolic_high'] <= m['bp_crisis_diastolic'],
         msg("Diastolic: low warning < high warning ≤ crisis level.")),
    ]
    for key, ok, text in checks:
        if not ok:
            errors.setdefault(key, []).append(tr(text))
    return cleaned, errors

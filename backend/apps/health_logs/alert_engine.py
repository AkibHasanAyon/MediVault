import logging
from decimal import Decimal
from typing import Optional

from .models import BloodGlucoseLog, BloodPressureLog, DangerAlert
from apps.common.i18n import in_language_of, tr

logger = logging.getLogger('medivault.alerts')

class DangerAlertEngine:
    """
    Algorithmic Clinical Rule Engine for MediVault.
    Evaluates vitals against validated physiological thresholds and creates
    unambiguous, actionable emergency alerts without diagnostic speculation.
    """

    HYPOGLYCEMIA_THRESHOLD_MMOL = Decimal('3.9')
    HYPERGLYCEMIA_THRESHOLD_MMOL = Decimal('16.0')
    CRISIS_SYSTOLIC_THRESHOLD = 180
    CRISIS_DIASTOLIC_THRESHOLD = 120

    @staticmethod
    def _r(ranges):
        # `ranges` = ranges.effective(...)['values']; None = universal defaults.
        from .ranges import DEFAULTS
        return ranges or DEFAULTS

    @classmethod
    def is_glucose_danger(cls, val, ranges=None) -> bool:
        r = cls._r(ranges)
        return val is not None and (val < r['glucose_danger_low'] or val > r['glucose_danger_high'])

    @classmethod
    def is_bp_crisis(cls, sys, dia, ranges=None) -> bool:
        r = cls._r(ranges)
        return (sys is not None and sys > r['bp_crisis_systolic']) or (
            dia is not None and dia > r['bp_crisis_diastolic']
        )

    @classmethod
    def evaluate_glucose(cls, log: BloodGlucoseLog, ranges=None) -> Optional[DangerAlert]:
        r = cls._r(ranges)
        val = log.glucose_value_mmol
        alert_type = None
        instruction = ""

        # The instruction is stored with the alert: write it in the patient's saved language.
        with in_language_of(log.patient.user):
            if val < r['glucose_danger_low']:
                alert_type = DangerAlert.AlertType.HYPOGLYCEMIA
                instruction = tr(
                    "Take 15g fast-acting sugar immediately (1/2 cup fruit juice or 3 candies). "
                    "Rest and re-check blood glucose in 15 minutes. "
                    "Call National Emergency 999 if feeling faint or unresponsive."
                )
            elif val > r['glucose_danger_high']:
                alert_type = DangerAlert.AlertType.HYPERGLYCEMIA
                instruction = tr(
                    "Critical high blood glucose level (> {0} mmol/L). "
                    "Drink plenty of water to prevent severe dehydration, monitor for ketones, "
                    "and contact your physician immediately. If vomiting, call 999.", r['glucose_danger_high']
                )

        if alert_type:
            alert = DangerAlert.objects.create(
                patient=log.patient,
                family_member=log.family_member,
                alert_type=alert_type,
                trigger_value=f"{val} mmol/L",
                instruction_text=instruction
            )
            logger.warning("🚨 Triggered %s danger alert for patient %s (Value: %s)", alert_type, log.patient.user.phone_number, val)
            return alert

        return None

    @classmethod
    def evaluate_blood_pressure(cls, log: BloodPressureLog, ranges=None) -> Optional[DangerAlert]:
        """
        Evaluates Hypertensive Crisis using standardized AHA / Bangladesh Clinical Protocol.
        Standard OR logic: Systolic > 180 OR Diastolic > 120 triggers crisis.
        """
        sys = log.systolic_mmHg
        dia = log.diastolic_mmHg

        r = cls._r(ranges)
        if cls.is_bp_crisis(sys, dia, r):
            with in_language_of(log.patient.user):
                instruction = tr(
                    "Hypertensive Crisis detected! Rest calmly for 5 minutes and repeat measurement. "
                    "If reading remains above {0}/{1} or you experience severe headache, blurred vision, "
                    "chest discomfort or breathlessness, call National Emergency 999 or proceed to nearest hospital emergency room immediately.",
                    r['bp_crisis_systolic'], r['bp_crisis_diastolic'],
                )
            alert = DangerAlert.objects.create(
                patient=log.patient,
                family_member=log.family_member,
                alert_type=DangerAlert.AlertType.HYPERTENSIVE_CRISIS,
                trigger_value=f"{sys}/{dia} mmHg",
                instruction_text=instruction
            )
            logger.warning(
                "🚨 Triggered HYPERTENSIVE_CRISIS alert for patient %s (Reading: %s/%s mmHg)",
                log.patient.user.phone_number, sys, dia
            )
            return alert

        return None

    @staticmethod
    def _who(eff):
        ov = eff.get("override") if eff else None
        name = ov.set_by.user.full_name if ov and ov.set_by else tr("your doctor")
        return name

    @classmethod
    def assess_glucose_personal(cls, val, reading_type, eff) -> dict:
        r, who = eff["values"], cls._who(eff)
        val = Decimal(str(val))
        ctx = (reading_type or 'FASTING').upper()
        base = {"range_source": "DOCTOR", "range_set_by": who}
        if val < r['glucose_danger_low']:
            return {**base, "is_out_of_range": True, "severity": "CRITICAL", "status": "CRITICAL_HYPOGLYCEMIA",
                    "warning_title": tr("Severe Low Blood Sugar (Hypoglycemia Danger)"),
                    "warning_message": tr("Your blood sugar ({0} mmol/L) is below {1} mmol/L, the emergency level {2} set for you.", val, r['glucose_danger_low'], who),
                    "recommendation": tr("Take 15g fast-acting sugar immediately (1/2 cup fruit juice, 3 candies, or 1 tablespoon honey/sugar). Rest quietly and re-check blood sugar in 15 minutes. Call National Emergency 999 if feeling faint or unresponsive."),
                    "is_emergency": True}
        if val > r['glucose_danger_high']:
            return {**base, "is_out_of_range": True, "severity": "CRITICAL", "status": "CRITICAL_HYPERGLYCEMIA",
                    "warning_title": tr("Severe High Blood Sugar (Hyperglycemia Crisis)"),
                    "warning_message": tr("Your blood sugar ({0} mmol/L) is above {1} mmol/L, the emergency level {2} set for you.", val, r['glucose_danger_high'], who),
                    "recommendation": tr("Drink plenty of plain water, monitor for ketones, and contact your physician or nearest emergency clinic immediately. If vomiting or breathing rapidly, call 999."),
                    "is_emergency": True}
        if val < r['glucose_low']:
            return {**base, "is_out_of_range": True, "severity": "WARNING", "status": "LOW_GLUCOSE",
                    "warning_title": tr("Below your target range"),
                    "warning_message": tr("Your blood sugar ({0} mmol/L) is below {1} mmol/L, the lower limit {2} set for you.", val, r['glucose_low'], who),
                    "recommendation": tr("Have a light snack with carbohydrates and watch for trembling, dizziness or sweating. Follow the plan your doctor gave you."),
                    "is_emergency": False}
        high = r['glucose_fasting_high'] if ctx == 'FASTING' else r['glucose_after_meal_high']
        label = tr("fasting") if ctx == 'FASTING' else tr("after-meal / random")
        if val >= high:
            return {**base, "is_out_of_range": True, "severity": "WARNING", "status": "ABOVE_TARGET",
                    "warning_title": tr("Above your target range"),
                    "warning_message": tr("Your {0} reading ({1} mmol/L) is at or above {2} mmol/L, the limit {3} set for you.", label, val, high, who),
                    "recommendation": tr("Follow your doctor's plan for high readings, take medicines as prescribed, and mention repeated high readings at your next visit."),
                    "is_emergency": False}
        return {**base, "is_out_of_range": False, "severity": "NORMAL", "status": "WITHIN_TARGET",
                "warning_title": tr("Within your target range"),
                "warning_message": tr("Your {0} reading ({1} mmol/L) is within the range {2} set for you.", label, val, who),
                "recommendation": tr("Keep following your plan."), "is_emergency": False}

    @classmethod
    def assess_blood_pressure_personal(cls, sys, dia, pulse, eff) -> dict:
        r, who = eff["values"], cls._who(eff)
        base = {"range_source": "DOCTOR", "range_set_by": who}
        pulse_warning = ""
        if pulse and pulse < 50:
            pulse_warning = tr(" Pulse of {0} bpm is slow (bradycardia).", pulse)
        elif pulse and pulse > 100:
            pulse_warning = tr(" Pulse of {0} bpm is fast (tachycardia).", pulse)
        if sys > r['bp_crisis_systolic'] or dia > r['bp_crisis_diastolic']:
            return {**base, "is_out_of_range": True, "severity": "CRITICAL", "status": "HYPERTENSIVE_CRISIS",
                    "warning_title": tr("Blood pressure crisis (> {0} / {1} mmHg)", r['bp_crisis_systolic'], r['bp_crisis_diastolic']),
                    "warning_message": tr("Your blood pressure ({0}/{1} mmHg) is above the emergency level {2} set for you.{3}", sys, dia, who, pulse_warning),
                    "recommendation": tr("Rest calmly in a seated position for 5 minutes and repeat the measurement. If it stays this high or you have severe headache, blurred vision, chest discomfort or shortness of breath, call 999 or go to the nearest hospital emergency room."),
                    "is_emergency": True}
        if sys >= r['bp_systolic_high'] or dia >= r['bp_diastolic_high']:
            return {**base, "is_out_of_range": True, "severity": "WARNING", "status": "ABOVE_TARGET",
                    "warning_title": tr("Above your target range"),
                    "warning_message": tr("Your blood pressure ({0}/{1} mmHg) is at or above {2}/{3} mmHg, the limit {4} set for you.{5}", sys, dia, r['bp_systolic_high'], r['bp_diastolic_high'], who, pulse_warning),
                    "recommendation": tr("Rest for 15 minutes and measure again. Take prescribed medicines as directed and mention repeated high readings to your doctor."),
                    "is_emergency": False}
        if sys < r['bp_systolic_low'] or dia < r['bp_diastolic_low']:
            return {**base, "is_out_of_range": True, "severity": "WARNING", "status": "BELOW_TARGET",
                    "warning_title": tr("Below your target range"),
                    "warning_message": tr("Your blood pressure ({0}/{1} mmHg) is below {2}/{3} mmHg, the lower limit {4} set for you.{5}", sys, dia, r['bp_systolic_low'], r['bp_diastolic_low'], who, pulse_warning),
                    "recommendation": tr("Sit or lie down, drink fluids and avoid standing up quickly. Contact your doctor if you feel dizzy or faint."),
                    "is_emergency": False}
        return {**base, "is_out_of_range": bool(pulse_warning), "severity": "WARNING" if pulse_warning else "NORMAL",
                "status": "WITHIN_TARGET", "warning_title": tr("Within your target range"),
                "warning_message": tr("Your blood pressure ({0}/{1} mmHg) is within the range {2} set for you.{3}", sys, dia, who, pulse_warning),
                "recommendation": tr("Keep following your plan."), "is_emergency": False}

    @classmethod
    def assess_glucose(cls, val: Decimal, reading_type: str = 'FASTING', eff=None) -> dict:
        if val is not None and eff and eff.get("custom"):
            return cls.assess_glucose_personal(val, reading_type, eff)
        """
        Evaluates a blood glucose value against clinical guidelines (ADA / WHO / Bangladesh Clinical Guidelines).
        Returns whether the value is out of normal range, severity level, warning message, and actionable recommendation.
        """
        if val is None:
            return {
                "is_out_of_range": False,
                "severity": "NORMAL",
                "status": "UNKNOWN",
                "warning_title": "",
                "warning_message": "",
                "recommendation": "",
                "is_emergency": False,
            }

        val = Decimal(str(val))
        reading_type = (reading_type or 'FASTING').upper()

        # 1. Critical Hypoglycemia (< 3.9 mmol/L)
        if val < cls.HYPOGLYCEMIA_THRESHOLD_MMOL:
            return {
                "is_out_of_range": True,
                "severity": "CRITICAL",
                "status": "CRITICAL_HYPOGLYCEMIA",
                "warning_title": tr("Severe Low Blood Sugar (Hypoglycemia Danger)"),
                "warning_message": tr("Your blood sugar ({0} mmol/L) is critically low (< 3.9 mmol/L). Danger of fainting, severe weakness, or loss of consciousness.", val),
                "recommendation": tr("Take 15g fast-acting sugar immediately (1/2 cup fruit juice, 3 candies, or 1 tablespoon honey/sugar). Rest quietly and re-check blood sugar in 15 minutes. Call National Emergency 999 if feeling faint or unresponsive."),
                "is_emergency": True,
            }

        # 2. Critical Hyperglycemia (> 16.0 mmol/L)
        if val > cls.HYPERGLYCEMIA_THRESHOLD_MMOL:
            return {
                "is_out_of_range": True,
                "severity": "CRITICAL",
                "status": "CRITICAL_HYPERGLYCEMIA",
                "warning_title": tr("Severe High Blood Sugar (Hyperglycemia Crisis)"),
                "warning_message": tr("Your blood sugar ({0} mmol/L) is dangerously high (> 16.0 mmol/L). High risk of severe dehydration and ketoacidosis/hyperosmolar crisis.", val),
                "recommendation": tr("Drink plenty of plain water immediately to prevent severe dehydration, monitor for ketones, and contact your physician or nearest emergency clinic immediately. If vomiting or breathing rapidly, call 999."),
                "is_emergency": True,
            }

        # 3. Mild Low Glucose (< 4.0 mmol/L)
        if val < Decimal('4.0'):
            return {
                "is_out_of_range": True,
                "severity": "WARNING",
                "status": "LOW_GLUCOSE",
                "warning_title": tr("Low Blood Sugar (< 4.0 mmol/L)"),
                "warning_message": tr("Your blood sugar ({0} mmol/L) is below the recommended physiological lower limit (4.0 mmol/L).", val),
                "recommendation": tr("Have a light balanced snack or meal with complex carbohydrates and protein. Avoid skipping meals and watch for trembling, dizziness, or sweating."),
                "is_emergency": False,
            }

        # 4. Context-Specific Clinical Bands
        if reading_type == 'FASTING':
            if val <= Decimal('5.5'):
                return {
                    "is_out_of_range": False,
                    "severity": "NORMAL",
                    "status": "NORMAL",
                    "warning_title": tr("Normal Fasting Glucose"),
                    "warning_message": tr("Fasting blood glucose ({0} mmol/L) is within the optimal healthy target range (4.0 – 5.5 mmol/L).", val),
                    "recommendation": tr("Keep up your balanced diet, healthy morning routine, and regular physical activity."),
                    "is_emergency": False,
                }
            elif val <= Decimal('6.9'):
                return {
                    "is_out_of_range": True,
                    "severity": "ELEVATED",
                    "status": "ELEVATED_PREDIABETES",
                    "warning_title": tr("Elevated Fasting Glucose (Pre-diabetic Range)"),
                    "warning_message": tr("Fasting reading ({0} mmol/L) is elevated above the standard normal limit (< 5.6 mmol/L).", val),
                    "recommendation": tr("Moderate dietary carbohydrates, eliminate sweetened beverages, aim for at least 30 minutes of daily brisk walking, and consult your physician for an HbA1c screening."),
                    "is_emergency": False,
                }
            else: # 7.0 - 16.0
                return {
                    "is_out_of_range": True,
                    "severity": "HIGH",
                    "status": "HIGH_FASTING",
                    "warning_title": tr("High Fasting Blood Sugar"),
                    "warning_message": tr("Fasting reading ({0} mmol/L) is significantly above the 7.0 mmol/L diabetic threshold.", val),
                    "recommendation": tr("Drink plenty of water, adhere strictly to prescribed diabetes medications or insulin, avoid high-glycemic foods, and consult your healthcare provider to review treatment."),
                    "is_emergency": False,
                }

        elif reading_type == 'POST_MEAL':
            if val < Decimal('7.8'):
                return {
                    "is_out_of_range": False,
                    "severity": "NORMAL",
                    "status": "NORMAL",
                    "warning_title": tr("Normal Post-Meal Glucose"),
                    "warning_message": tr("Your 2-hour post-meal glucose ({0} mmol/L) is within the healthy target range (< 7.8 mmol/L).", val),
                    "recommendation": tr("Great job! Continue mindful portion sizes and balanced meals."),
                    "is_emergency": False,
                }
            elif val <= Decimal('11.0'):
                return {
                    "is_out_of_range": True,
                    "severity": "ELEVATED",
                    "status": "ELEVATED_POST_MEAL",
                    "warning_title": tr("Elevated Post-Meal Glucose"),
                    "warning_message": tr("Your 2-hour post-meal glucose ({0} mmol/L) is above standard target (< 7.8 mmol/L).", val),
                    "recommendation": tr("Moderate portion sizes of white rice, roti, and sweets. A light 10–15 minute walk after meals significantly lowers post-meal blood sugar surges."),
                    "is_emergency": False,
                }
            else: # 11.1 - 16.0
                return {
                    "is_out_of_range": True,
                    "severity": "HIGH",
                    "status": "HIGH_POST_MEAL",
                    "warning_title": tr("High Post-Meal Blood Sugar"),
                    "warning_message": tr("Your 2-hour post-meal glucose ({0} mmol/L) exceeds 11.1 mmol/L (diabetic post-prandial hyperglycemia).", val),
                    "recommendation": tr("Drink water to assist renal clearance, take your diabetes medication as prescribed, log meal components, and review this pattern with your doctor."),
                    "is_emergency": False,
                }

        else: # BEDTIME or RANDOM
            if val <= Decimal('7.7'):
                return {
                    "is_out_of_range": False,
                    "severity": "NORMAL",
                    "status": "NORMAL",
                    "warning_title": tr("Normal Blood Glucose"),
                    "warning_message": tr("Your blood glucose ({0} mmol/L) is within expected normal reference parameters (< 7.8 mmol/L).", val),
                    "recommendation": tr("Continue following your healthy lifestyle and balanced diet."),
                    "is_emergency": False,
                }
            elif val <= Decimal('11.0'):
                return {
                    "is_out_of_range": True,
                    "severity": "ELEVATED",
                    "status": "ELEVATED_RANDOM",
                    "warning_title": tr("Elevated Blood Glucose"),
                    "warning_message": tr("Blood glucose ({0} mmol/L) is higher than standard normal daytime targets.", val),
                    "recommendation": tr("Stay well hydrated, avoid sugary snacks, and maintain regular meal schedules."),
                    "is_emergency": False,
                }
            else: # 11.1 - 16.0
                return {
                    "is_out_of_range": True,
                    "severity": "HIGH",
                    "status": "HIGH_RANDOM",
                    "warning_title": tr("High Blood Glucose"),
                    "warning_message": tr("Blood glucose ({0} mmol/L) is elevated in the diabetic hyperglycemia range (>= 11.1 mmol/L).", val),
                    "recommendation": tr("Drink plenty of water, adhere to your prescribed medical regimen, and schedule a follow-up with your doctor if readings stay elevated."),
                    "is_emergency": False,
                }

    @classmethod
    def assess_blood_pressure(cls, sys: int, dia: int, pulse: Optional[int] = None, eff=None) -> dict:
        """
        Evaluates blood pressure readings against standardized AHA and Bangladesh National Guidelines,
        or against the personal ranges a doctor set (`eff` from ranges.effective()).
        """
        if sys is not None and dia is not None and eff and eff.get("custom"):
            return cls.assess_blood_pressure_personal(sys, dia, pulse, eff)
        if sys is None or dia is None:
            return {
                "is_out_of_range": False,
                "severity": "NORMAL",
                "status": "UNKNOWN",
                "warning_title": "",
                "warning_message": "",
                "recommendation": "",
                "is_emergency": False,
            }

        pulse_note = ""
        pulse_warning = ""
        if pulse:
            if pulse < 50:
                pulse_note = tr(", Pulse: {0} bpm (Bradycardia)", pulse)
                pulse_warning = tr(" Pulse of {0} bpm indicates bradycardia (slow heart rate).", pulse)
            elif pulse > 100:
                pulse_note = tr(", Pulse: {0} bpm (Tachycardia)", pulse)
                pulse_warning = tr(" Pulse of {0} bpm indicates tachycardia (elevated resting heart rate).", pulse)

        # 1. Hypertensive Crisis (Systolic > 180 OR Diastolic > 120)
        if sys > cls.CRISIS_SYSTOLIC_THRESHOLD or dia > cls.CRISIS_DIASTOLIC_THRESHOLD:
            return {
                "is_out_of_range": True,
                "severity": "CRITICAL",
                "status": "HYPERTENSIVE_CRISIS",
                "warning_title": tr("Hypertensive Crisis Alert (> 180 / 120 mmHg)"),
                "warning_message": tr("Critical blood pressure detected: {0}/{1} mmHg{2}. Extremely high vascular pressure.{3}", sys, dia, pulse_note, pulse_warning),
                "recommendation": tr("Rest calmly in a seated position for 5 minutes and repeat measurement. If reading remains above 180/120 mmHg or you experience severe headache, blurred vision, chest discomfort, or shortness of breath, call National Emergency 999 or proceed immediately to the nearest hospital emergency room."),
                "is_emergency": True,
            }

        # 2. Stage 2 Hypertension (Systolic >= 140 OR Diastolic >= 90)
        if sys >= 140 or dia >= 90:
            return {
                "is_out_of_range": True,
                "severity": "HIGH",
                "status": "STAGE_2_HYPERTENSION",
                "warning_title": tr("Stage 2 Hypertension (>= 140/90 mmHg)"),
                "warning_message": tr("Your blood pressure ({0}/{1} mmHg{2}) is classified as Stage 2 Hypertension.{3}", sys, dia, pulse_note, pulse_warning),
                "recommendation": tr("Rest calmly for 15 minutes and retake reading. Take any prescribed antihypertensive medication as directed. Avoid table salt, caffeine, and smoking. Consult your physician promptly for clinical management."),
                "is_emergency": False,
            }

        # 3. Hypotension / Low BP (Systolic < 90 OR Diastolic < 60)
        if sys < 90 or dia < 60:
            return {
                "is_out_of_range": True,
                "severity": "WARNING",
                "status": "HYPOTENSION",
                "warning_title": tr("Low Blood Pressure / Hypotension (< 90/60 mmHg)"),
                "warning_message": tr("Your blood pressure ({0}/{1} mmHg{2}) is lower than standard physiological limits (90/60 mmHg).{3}", sys, dia, pulse_note, pulse_warning),
                "recommendation": tr("Sit or lie down with legs slightly elevated. Drink fluids or oral rehydration saline (ORS). Avoid sudden standing. If experiencing dizziness, cold clammy skin, or lightheadedness, rest and contact your healthcare provider."),
                "is_emergency": False,
            }

        # 4. Normal Blood Pressure (Systolic <= 120 AND Diastolic <= 80, including standard 120/80 mmHg)
        if sys <= 120 and dia <= 80:
            return {
                "is_out_of_range": False,
                "severity": "NORMAL",
                "status": "NORMAL",
                "warning_title": tr("Normal Blood Pressure (120/80 mmHg Target)"),
                "warning_message": tr("Optimal blood pressure ({0}/{1} mmHg{2}). Reading is within healthy target guidelines.{3}", sys, dia, pulse_note, pulse_warning),
                "recommendation": tr("Great job! Maintain your balanced low-salt diet, regular physical exercise, and restorative sleep habits."),
                "is_emergency": False,
            }

        # 5. Elevated BP (Systolic 121-129 AND Diastolic <= 80)
        if (120 < sys <= 129) and dia <= 80:
            return {
                "is_out_of_range": True,
                "severity": "ELEVATED",
                "status": "ELEVATED",
                "warning_title": tr("Elevated Blood Pressure (121-129 / <=80 mmHg)"),
                "warning_message": tr("Systolic pressure ({0} mmHg{1}) is slightly elevated above 120 mmHg.{2}", sys, pulse_note, pulse_warning),
                "recommendation": tr("Adopt heart-healthy nutrition (DASH diet rich in vegetables, fruits, and potassium), limit sodium intake, stay active, and monitor your BP weekly."),
                "is_emergency": False,
            }

        # 6. Stage 1 Hypertension (Systolic 130-139 OR Diastolic 81-89)
        if (130 <= sys <= 139) or (80 < dia <= 89):
            return {
                "is_out_of_range": True,
                "severity": "WARNING",
                "status": "STAGE_1_HYPERTENSION",
                "warning_title": tr("Stage 1 Hypertension (130-139 / 81-89 mmHg)"),
                "warning_message": tr("Your blood pressure ({0}/{1} mmHg{2}) is in Stage 1 Hypertension.{3}", sys, dia, pulse_note, pulse_warning),
                "recommendation": tr("Focus on lifestyle modifications: reduce dietary salt/sodium, engage in 30 minutes of daily aerobic exercise, manage stress, and maintain a daily morning/evening BP log to review with your doctor."),
                "is_emergency": False,
            }

        # Default fallback
        return {
            "is_out_of_range": False,
            "severity": "NORMAL",
            "status": "NORMAL",
            "warning_title": tr("Normal Blood Pressure"),
            "warning_message": tr("Blood pressure ({0}/{1} mmHg{2}) recorded.", sys, dia, pulse_note),
            "recommendation": tr("Continue healthy lifestyle habits."),
            "is_emergency": False,
        }

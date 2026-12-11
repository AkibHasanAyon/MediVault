import type { AlertRanges } from '../api/alertRanges';
import { t } from '../i18n';

export interface ClinicalAssessment {
  isOutOfRange: boolean;
  severity: 'NORMAL' | 'ELEVATED' | 'WARNING' | 'HIGH' | 'CRITICAL';
  status: string;
  warningTitle: string;
  warningMessage: string;
  recommendation: string;
  isEmergency?: boolean;
}

/**
 * Assesses blood glucose reading against ADA / WHO / Bangladesh Clinical Guidelines
 */
export function assessGlucose(
  valueMmol: number | null | undefined,
  context: 'FASTING' | 'POST_MEAL' | 'BEDTIME' | 'RANDOM' | string = 'FASTING',
  ranges?: AlertRanges | null
): ClinicalAssessment | null {
  if (valueMmol === null || valueMmol === undefined || isNaN(valueMmol) || valueMmol <= 0) {
    return null;
  }
  if (ranges?.is_custom) return assessGlucosePersonal(Number(valueMmol.toFixed(1)), context, ranges);

  const val = Number(valueMmol.toFixed(1));
  const ctx = (context || 'FASTING').toUpperCase();

  // 1. Critical Hypoglycemia (< 3.9 mmol/L)
  if (val < 3.9) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'CRITICAL_HYPOGLYCEMIA',
      warningTitle: t('Severe Low Blood Sugar (Hypoglycemia Danger)'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is critically low (< 3.9 mmol/L). Immediate action is required to prevent fainting or loss of consciousness.', val),
      recommendation:
        t('Take 15g of fast-acting sugar immediately (1/2 cup fruit juice, 3 candies, or 1 tablespoon honey/sugar). Rest and re-check blood glucose in 15 minutes. Call National Emergency 999 if feeling faint or unresponsive.'),
      isEmergency: true,
    };
  }

  // 2. Critical Hyperglycemia (> 16.0 mmol/L)
  if (val > 16.0) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'CRITICAL_HYPERGLYCEMIA',
      warningTitle: t('Severe High Blood Sugar (Hyperglycemia Crisis)'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is critically elevated (> 16.0 mmol/L). High risk of severe dehydration and hyperosmolar/ketoacidosis crisis.', val),
      recommendation:
        t('Drink plenty of plain water immediately to prevent severe dehydration, monitor for ketones, and contact your physician or visit the nearest emergency room immediately. If vomiting or breathing heavily, call 999.'),
      isEmergency: true,
    };
  }

  // 3. Mild Low Glucose (< 4.0 mmol/L)
  if (val < 4.0) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'LOW_GLUCOSE',
      warningTitle: t('Low Blood Sugar (< 4.0 mmol/L)'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is below the recommended physiological lower limit (4.0 mmol/L).', val),
      recommendation:
        t('Have a light balanced snack or meal with complex carbohydrates and protein. Avoid skipping meals and monitor for trembling, dizziness, or sweating.'),
      isEmergency: false,
    };
  }

  // 4. Context specific
  if (ctx === 'FASTING') {
    if (val <= 5.5) {
      return {
        isOutOfRange: false,
        severity: 'NORMAL',
        status: 'NORMAL',
        warningTitle: t('Normal Fasting Glucose (4.0 – 5.5 mmol/L)'),
        warningMessage: t('Fasting blood glucose ({0} mmol/L) is within the optimal healthy target range.', val),
        recommendation: t('Keep up your balanced nutrition, healthy morning routine, and regular physical exercise.'),
        isEmergency: false,
      };
    } else if (val <= 6.9) {
      return {
        isOutOfRange: true,
        severity: 'ELEVATED',
        status: 'ELEVATED_PREDIABETES',
        warningTitle: t('Elevated Fasting Glucose (Pre-diabetic Range: 5.6 – 6.9 mmol/L)'),
        warningMessage: t('Fasting reading ({0} mmol/L) is elevated above the standard normal limit (< 5.6 mmol/L).', val),
        recommendation:
          t('Moderate dietary carbohydrates, eliminate sweetened drinks, aim for at least 30 minutes of daily brisk walking, and consult your physician for an HbA1c test.'),
        isEmergency: false,
      };
    } else {
      return {
        isOutOfRange: true,
        severity: 'HIGH',
        status: 'HIGH_FASTING',
        warningTitle: t('High Fasting Blood Sugar (≥ 7.0 mmol/L)'),
        warningMessage: t('Fasting reading ({0} mmol/L) is above the 7.0 mmol/L diabetic threshold.', val),
        recommendation:
          t('Drink plenty of water, adhere strictly to prescribed diabetes medications or insulin, avoid high-glycemic foods, and consult your healthcare provider to review treatment.'),
        isEmergency: false,
      };
    }
  } else if (ctx === 'POST_MEAL') {
    if (val < 7.8) {
      return {
        isOutOfRange: false,
        severity: 'NORMAL',
        status: 'NORMAL',
        warningTitle: t('Normal Post-Meal Glucose (< 7.8 mmol/L)'),
        warningMessage: t('Your 2-hour post-meal glucose ({0} mmol/L) is within the healthy target range.', val),
        recommendation: t('Great job! Continue mindful portion sizes and balanced meals.'),
        isEmergency: false,
      };
    } else if (val <= 11.0) {
      return {
        isOutOfRange: true,
        severity: 'ELEVATED',
        status: 'ELEVATED_POST_MEAL',
        warningTitle: t('Elevated Post-Meal Glucose (7.8 – 11.0 mmol/L)'),
        warningMessage: t('Your 2-hour post-meal glucose ({0} mmol/L) is above standard target (< 7.8 mmol/L).', val),
        recommendation:
          t('Moderate portion sizes of white rice, roti, and sweets. A light 10–15 minute walk after meals significantly lowers post-meal blood sugar surges.'),
        isEmergency: false,
      };
    } else {
      return {
        isOutOfRange: true,
        severity: 'HIGH',
        status: 'HIGH_POST_MEAL',
        warningTitle: t('High Post-Meal Blood Sugar (≥ 11.1 mmol/L)'),
        warningMessage: t('Your 2-hour post-meal glucose ({0} mmol/L) exceeds 11.1 mmol/L (diabetic post-prandial hyperglycemia).', val),
        recommendation:
          t('Drink water to assist renal clearance, take your diabetes medication as prescribed, log meal components, and review this pattern with your doctor.'),
        isEmergency: false,
      };
    }
  } else {
    // Bedtime or Random
    if (val <= 7.7) {
      return {
        isOutOfRange: false,
        severity: 'NORMAL',
        status: 'NORMAL',
        warningTitle: t('Normal Blood Glucose (< 7.8 mmol/L)'),
        warningMessage: t('Your blood glucose ({0} mmol/L) is within expected normal reference parameters.', val),
        recommendation: t('Continue following your healthy lifestyle and balanced diet.'),
        isEmergency: false,
      };
    } else if (val <= 11.0) {
      return {
        isOutOfRange: true,
        severity: 'ELEVATED',
        status: 'ELEVATED_RANDOM',
        warningTitle: t('Elevated Blood Glucose (7.8 – 11.0 mmol/L)'),
        warningMessage: t('Blood glucose ({0} mmol/L) is higher than standard normal daytime targets.', val),
        recommendation: t('Stay well hydrated, avoid sugary snacks, and maintain regular meal schedules.'),
        isEmergency: false,
      };
    } else {
      return {
        isOutOfRange: true,
        severity: 'HIGH',
        status: 'HIGH_RANDOM',
        warningTitle: t('High Blood Glucose (≥ 11.1 mmol/L)'),
        warningMessage: t('Blood glucose ({0} mmol/L) is elevated in the diabetic hyperglycemia range (≥ 11.1 mmol/L).', val),
        recommendation:
          t('Drink plenty of water, adhere to your prescribed medical regimen, and schedule a follow-up with your doctor if readings stay elevated.'),
        isEmergency: false,
      };
    }
  }
}

/**
 * Assesses blood pressure reading against AHA and Bangladesh National Guidelines
 */
export function assessBloodPressure(
  systolic: number | null | undefined,
  diastolic: number | null | undefined,
  pulse?: number | null | undefined,
  ranges?: AlertRanges | null
): ClinicalAssessment | null {
  if (
    systolic === null ||
    systolic === undefined ||
    diastolic === null ||
    diastolic === undefined ||
    isNaN(systolic) ||
    isNaN(diastolic) ||
    systolic <= 0 ||
    diastolic <= 0
  ) {
    return null;
  }

  const sys = Math.round(systolic);
  const dia = Math.round(diastolic);
  const pls = pulse && !isNaN(pulse) ? Math.round(pulse) : undefined;
  if (ranges?.is_custom) return assessBloodPressurePersonal(sys, dia, pls, ranges);

  let pulseNote = '';
  let pulseWarning = '';
  if (pls) {
    if (pls < 50) {
      pulseNote = t(', Pulse: {0} bpm (Bradycardia)', pls);
      pulseWarning = t(' Pulse of {0} bpm indicates bradycardia (slow heart rate).', pls);
    } else if (pls > 100) {
      pulseNote = t(', Pulse: {0} bpm (Tachycardia)', pls);
      pulseWarning = t(' Pulse of {0} bpm indicates tachycardia (elevated resting heart rate).', pls);
    }
  }

  // 1. Hypertensive Crisis (Systolic > 180 OR Diastolic > 120)
  if (sys > 180 || dia > 120) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'HYPERTENSIVE_CRISIS',
      warningTitle: t('Hypertensive Crisis Alert (> 180 / 120 mmHg)'),
      warningMessage: t('Critical blood pressure detected: {0}/{1} mmHg{2}. Extremely high vascular pressure.{3}', sys, dia, pulseNote, pulseWarning),
      recommendation:
        t('Rest calmly in a seated position for 5 minutes and repeat measurement. If reading remains above 180/120 mmHg or you experience severe headache, blurred vision, chest discomfort, or shortness of breath, call National Emergency 999 or proceed immediately to the nearest hospital emergency room.'),
      isEmergency: true,
    };
  }

  // 2. Stage 2 Hypertension (Systolic >= 140 OR Diastolic >= 90)
  if (sys >= 140 || dia >= 90) {
    return {
      isOutOfRange: true,
      severity: 'HIGH',
      status: 'STAGE_2_HYPERTENSION',
      warningTitle: t('Stage 2 Hypertension (≥ 140/90 mmHg)'),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg{2}) is classified as Stage 2 Hypertension.{3}', sys, dia, pulseNote, pulseWarning),
      recommendation:
        t('Rest calmly for 15 minutes and retake reading. Take any prescribed antihypertensive medication as directed. Avoid table salt, caffeine, and smoking. Consult your physician promptly for clinical management.'),
      isEmergency: false,
    };
  }

  // 3. Hypotension / Low BP (Systolic < 90 OR Diastolic < 60)
  if (sys < 90 || dia < 60) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'HYPOTENSION',
      warningTitle: t('Low Blood Pressure / Hypotension (< 90/60 mmHg)'),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg{2}) is lower than standard physiological limits (90/60 mmHg).{3}', sys, dia, pulseNote, pulseWarning),
      recommendation:
        t('Sit or lie down with legs slightly elevated. Drink fluids or oral rehydration saline (ORS). Avoid sudden standing. If experiencing dizziness, cold clammy skin, or lightheadedness, rest and contact your healthcare provider.'),
      isEmergency: false,
    };
  }

  // 4. Normal Blood Pressure (Systolic <= 120 AND Diastolic <= 80, including standard 120/80 mmHg)
  if (sys <= 120 && dia <= 80) {
    return {
      isOutOfRange: false,
      severity: 'NORMAL',
      status: 'NORMAL',
      warningTitle: t('Normal Blood Pressure (120/80 mmHg Target)'),
      warningMessage: t('Optimal blood pressure ({0}/{1} mmHg{2}). Reading is within healthy target guidelines.{3}', sys, dia, pulseNote, pulseWarning),
      recommendation:
        t('Great job! Maintain your balanced low-salt diet, regular physical exercise, and restorative sleep habits.'),
      isEmergency: false,
    };
  }

  // 5. Elevated BP (Systolic 121-129 AND Diastolic <= 80)
  if (sys > 120 && sys <= 129 && dia <= 80) {
    return {
      isOutOfRange: true,
      severity: 'ELEVATED',
      status: 'ELEVATED',
      warningTitle: t('Elevated Blood Pressure (121-129 / ≤80 mmHg)'),
      warningMessage: t('Systolic pressure ({0} mmHg{1}) is slightly elevated above 120 mmHg.{2}', sys, pulseNote, pulseWarning),
      recommendation:
        t('Adopt heart-healthy nutrition (DASH diet rich in vegetables, fruits, and potassium), limit sodium intake, stay active, and monitor your BP weekly.'),
      isEmergency: false,
    };
  }

  // 6. Stage 1 Hypertension (Systolic 130-139 OR Diastolic 81-89)
  if ((sys >= 130 && sys <= 139) || (dia > 80 && dia <= 89)) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'STAGE_1_HYPERTENSION',
      warningTitle: t('Stage 1 Hypertension (130-139 / 81-89 mmHg)'),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg{2}) is in Stage 1 Hypertension.{3}', sys, dia, pulseNote, pulseWarning),
      recommendation:
        t('Focus on lifestyle modifications: reduce dietary salt/sodium, engage in 30 minutes of daily aerobic exercise, manage stress, and maintain a daily morning/evening BP log to review with your doctor.'),
      isEmergency: false,
    };
  }

  // Default fallback
  return {
    isOutOfRange: false,
    severity: 'NORMAL',
    status: 'NORMAL',
    warningTitle: t('Normal Blood Pressure'),
    warningMessage: t('Blood pressure ({0}/{1} mmHg{2}) recorded.', sys, dia, pulseNote),
    recommendation: t('Continue maintaining healthy lifestyle habits.'),
    isEmergency: false,
  };
}


/*
 * Personal ranges a doctor set during a visit (same rules as backend DangerAlertEngine.*_personal).
 * Used only when `ranges.is_custom`; otherwise the general guideline grading above applies.
 */
const who = (r: AlertRanges) => r.set_by_name || t('your doctor');

function assessGlucosePersonal(val: number, context: string, r: AlertRanges): ClinicalAssessment {
  const v = r.values;
  const ctx = (context || 'FASTING').toUpperCase();
  if (val < v.glucose_danger_low) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'CRITICAL_HYPOGLYCEMIA',
      isEmergency: true,
      warningTitle: t('Severe Low Blood Sugar (Hypoglycemia Danger)'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is below {1} mmol/L, the emergency level {2} set for you.', val, v.glucose_danger_low, who(r)),
      recommendation:
        t('Take 15g of fast-acting sugar immediately (1/2 cup fruit juice, 3 candies, or 1 tablespoon honey/sugar). Rest and re-check in 15 minutes. Call 999 if feeling faint or unresponsive.'),
    };
  }
  if (val > v.glucose_danger_high) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'CRITICAL_HYPERGLYCEMIA',
      isEmergency: true,
      warningTitle: t('Severe High Blood Sugar (Hyperglycemia Crisis)'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is above {1} mmol/L, the emergency level {2} set for you.', val, v.glucose_danger_high, who(r)),
      recommendation:
        t('Drink plenty of plain water, monitor for ketones, and contact your physician or the nearest emergency clinic. If vomiting or breathing rapidly, call 999.'),
    };
  }
  if (val < v.glucose_low) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'LOW_GLUCOSE',
      isEmergency: false,
      warningTitle: t('Below your target range'),
      warningMessage: t('Your blood sugar ({0} mmol/L) is below {1} mmol/L, the lower limit {2} set for you.', val, v.glucose_low, who(r)),
      recommendation: t('Have a light snack with carbohydrates and watch for trembling, dizziness or sweating. Follow the plan your doctor gave you.'),
    };
  }
  const high = ctx === 'FASTING' ? v.glucose_fasting_high : v.glucose_after_meal_high;
  const label = ctx === 'FASTING' ? t('fasting') : t('after-meal / random');
  if (val >= high) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'ABOVE_TARGET',
      isEmergency: false,
      warningTitle: t('Above your target range'),
      warningMessage: t('Your {0} reading ({1} mmol/L) is at or above {2} mmol/L, the limit {3} set for you.', label, val, high, who(r)),
      recommendation: t('Follow your doctor\'s plan for high readings, take medicines as prescribed, and mention repeated high readings at your next visit.'),
    };
  }
  return {
    isOutOfRange: false,
    severity: 'NORMAL',
    status: 'WITHIN_TARGET',
    isEmergency: false,
    warningTitle: t('Within your target range'),
    warningMessage: t('Your {0} reading ({1} mmol/L) is within the range {2} set for you.', label, val, who(r)),
    recommendation: t('Keep following your plan.'),
  };
}

function assessBloodPressurePersonal(sys: number, dia: number, pulse: number | undefined, r: AlertRanges): ClinicalAssessment {
  const v = r.values;
  const pulseWarning =
    pulse && pulse < 50 ? t(' Pulse of {0} bpm is slow (bradycardia).', pulse) : pulse && pulse > 100 ? t(' Pulse of {0} bpm is fast (tachycardia).', pulse) : '';
  if (sys > v.bp_crisis_systolic || dia > v.bp_crisis_diastolic) {
    return {
      isOutOfRange: true,
      severity: 'CRITICAL',
      status: 'HYPERTENSIVE_CRISIS',
      isEmergency: true,
      warningTitle: t('Blood pressure crisis (> {0} / {1} mmHg)', v.bp_crisis_systolic, v.bp_crisis_diastolic),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg) is above the emergency level {2} set for you.{3}', sys, dia, who(r), pulseWarning),
      recommendation:
        t('Rest calmly for 5 minutes and measure again. If it stays this high or you have severe headache, blurred vision, chest discomfort or shortness of breath, call 999 or go to the nearest hospital emergency room.'),
    };
  }
  if (sys >= v.bp_systolic_high || dia >= v.bp_diastolic_high) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'ABOVE_TARGET',
      isEmergency: false,
      warningTitle: t('Above your target range'),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg) is at or above {2}/{3} mmHg, the limit {4} set for you.{5}', sys, dia, v.bp_systolic_high, v.bp_diastolic_high, who(r), pulseWarning),
      recommendation: t('Rest for 15 minutes and measure again. Take prescribed medicines as directed and mention repeated high readings to your doctor.'),
    };
  }
  if (sys < v.bp_systolic_low || dia < v.bp_diastolic_low) {
    return {
      isOutOfRange: true,
      severity: 'WARNING',
      status: 'BELOW_TARGET',
      isEmergency: false,
      warningTitle: t('Below your target range'),
      warningMessage: t('Your blood pressure ({0}/{1} mmHg) is below {2}/{3} mmHg, the lower limit {4} set for you.{5}', sys, dia, v.bp_systolic_low, v.bp_diastolic_low, who(r), pulseWarning),
      recommendation: t('Sit or lie down, drink fluids and avoid standing up quickly. Contact your doctor if you feel dizzy or faint.'),
    };
  }
  return {
    isOutOfRange: Boolean(pulseWarning),
    severity: pulseWarning ? 'WARNING' : 'NORMAL',
    status: 'WITHIN_TARGET',
    isEmergency: false,
    warningTitle: t('Within your target range'),
    warningMessage: t('Your blood pressure ({0}/{1} mmHg) is within the range {2} set for you.{3}', sys, dia, who(r), pulseWarning),
    recommendation: t('Keep following your plan.'),
  };
}

import re
import logging
from django.utils import timezone
from apps.medications.models import Medication
from apps.medications.services.schedule_builder import ScheduleBuilder

logger = logging.getLogger('medivault.medications')


def parse_medication_fields(name: str, value_str: str, snippet: str = ""):
    combined = f"{value_str} {snippet}".strip()

    # 1. Extract strength (e.g. 500mg, 500 mg, 665 mg, 60 mg/ml, 10mg, 20%)
    strength_match = re.search(r'([0-9]+(?:\.[0-9]+)?\s*(?:mg/ml|mcg|mg|gm|g|ml|iu|%))', combined, re.IGNORECASE)
    strength = strength_match.group(1).strip() if strength_match else ""

    # Remove strength to avoid number collisions when matching dosage frequency
    remaining = combined
    if strength:
        remaining = remaining.replace(strength, " ")

    # 2. Extract dosage pattern (e.g. 1+0+1, 0+0+1, 1+1+1, 1+0+0, 1+1+1+1, 0+1+0)
    pattern_match = re.search(r'\b([0-9\./]+\+[0-9\./]+(?:\+[0-9\./]+)?(?:\+[0-9\./]+)?)\b', remaining)
    if pattern_match:
        pattern = pattern_match.group(1).strip()
    else:
        # Check single daily dose like '1'
        single_match = re.search(r'\b([0-9]+)\b', remaining)
        pattern = single_match.group(1).strip() if single_match else "1+0+1"

    return strength, pattern


def sync_prescription_medications(document) -> list:
    """
    Synchronizes extracted medications from a MedicalDocument (Prescription)
    into the patient's active Medication schedule.
    Creates or updates Medication rows and generates daily reminder slots.
    """
    from apps.documents.models import DocumentEntity

    patient = getattr(document, 'patient', None)
    if not patient:
        return []

    family_member = getattr(document, 'family_member', None)
    start_date = getattr(document, 'document_date', None) or timezone.localdate()

    med_entities = document.extracted_entities.filter(
        entity_type=DocumentEntity.EntityType.MEDICATION
    )

    if not med_entities.exists():
        return []

    synced_medications = []

    for ent in med_entities:
        brand_name = (ent.entity_name or "").strip()
        if not brand_name or brand_name.lower() in ['unnamed medicine', 'medicine']:
            continue

        strength, dosage_pattern = parse_medication_fields(
            name=brand_name,
            value_str=ent.entity_value or "",
            snippet=ent.raw_snippet or ""
        )

        # Check if already exists for this patient
        med, created = Medication.objects.get_or_create(
            patient=patient,
            family_member=family_member,
            name=brand_name,
            defaults={
                'strength': strength or 'Standard Dose',
                'dosage_pattern': dosage_pattern,
                'is_active': True,
                'start_date': start_date,
                'provenance': Medication.Provenance.OCR_EXTRACTED,
                'refill_remaining_doses': 30,
            }
        )

        if not created:
            # Update fields if refreshed
            med.is_active = True
            if strength and not med.strength:
                med.strength = strength
            if dosage_pattern and med.dosage_pattern != dosage_pattern:
                med.dosage_pattern = dosage_pattern
                # Re-generate reminders if dosage pattern changed
                med.reminders.all().delete()
            med.save()

        # Ensure reminders exist
        ScheduleBuilder.generate_reminders_for_medication(med)
        synced_medications.append(med)

    logger.info("Synchronized %d medications from prescription document %s", len(synced_medications), document.id)
    return synced_medications


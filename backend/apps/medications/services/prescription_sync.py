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

    # 2. Extract dosage pattern (e.g. 1+0+1, 0+0+1, 1+1+1, 1+0+0, 1+1+1+1, 0+1+0).
    # If the document states no recognisable pattern, return "" — never invent one (PRD PR3).
    pattern_match = re.search(r'\b([0-9\./]+\+[0-9\./]+(?:\+[0-9\./]+)?(?:\+[0-9\./]+)?)\b', remaining)
    pattern = pattern_match.group(1).strip() if pattern_match else ""

    return strength, pattern


def sync_prescription_medications(document) -> list:
    """
    Synchronizes medications extracted from an uploaded MedicalDocument into the patient's
    medication list, following the PRD review-first rule (MED-1, §7.4):

    - Document NOT yet confirmed by the patient: medications are recorded as
      PENDING_REVIEW, inactive, with no reminders.
    - Document confirmed: this document's pending medications become active + CONFIRMED and
      get reminders (only if the dosage pattern is known). Pending medications whose entity
      was removed during review are discarded.
    - A medication the patient already confirmed (from any source) is never silently
      re-activated or re-scheduled by a document sync.
    """
    from apps.documents.models import DocumentEntity

    patient = getattr(document, 'patient', None)
    if not patient:
        return []

    family_member = getattr(document, 'family_member', None)
    start_date = getattr(document, 'document_date', None) or timezone.localdate()
    confirmed = bool(getattr(document, 'user_confirmed', False))

    med_entities = document.extracted_entities.filter(entity_type=DocumentEntity.EntityType.MEDICATION)

    synced_medications = []
    seen_names = set()

    for ent in med_entities:
        brand_name = (ent.entity_name or "").strip()
        if not brand_name or brand_name.lower() in ['unnamed medicine', 'medicine']:
            continue
        seen_names.add(brand_name)

        strength, dosage_pattern = parse_medication_fields(
            name=brand_name,
            value_str=ent.entity_value or "",
            snippet=ent.raw_snippet or ""
        )

        # Already on the patient's confirmed list (e.g. manual entry or an earlier document)?
        # Leave the patient's own decision (active or stopped) untouched.
        already_confirmed = Medication.objects.filter(
            patient=patient, family_member=family_member, name=brand_name,
            review_status=Medication.ReviewStatus.CONFIRMED,
        ).exclude(source_document=document).exists()
        if already_confirmed:
            continue

        med, created = Medication.objects.get_or_create(
            patient=patient,
            family_member=family_member,
            name=brand_name,
            source_document=document,
            defaults={
                'strength': strength or 'Not recorded',
                'dosage_pattern': dosage_pattern,
                'is_active': False,
                'review_status': Medication.ReviewStatus.PENDING_REVIEW,
                'start_date': start_date,
                'provenance': Medication.Provenance.OCR_EXTRACTED,
            }
        )

        if med.review_status == Medication.ReviewStatus.PENDING_REVIEW:
            # Keep unconfirmed data in step with the (possibly re-extracted / edited) entity.
            changed_pattern = dosage_pattern != med.dosage_pattern
            med.dosage_pattern = dosage_pattern
            if strength:
                med.strength = strength
            if changed_pattern:
                med.reminders.all().delete()

            if confirmed:
                med.is_active = True
                med.review_status = Medication.ReviewStatus.CONFIRMED
                med.save()
                # Reminders only when the schedule is actually known.
                ScheduleBuilder.generate_reminders_for_medication(med)
            else:
                med.is_active = False
                med.save()

        synced_medications.append(med)

    if confirmed:
        # Entities the patient removed during review: drop their never-confirmed medications.
        Medication.objects.filter(
            source_document=document, review_status=Medication.ReviewStatus.PENDING_REVIEW,
        ).exclude(name__in=seen_names).delete()

    logger.info(
        "Synchronized %d medications from document %s (confirmed=%s)",
        len(synced_medications), document.id, confirmed,
    )
    return synced_medications


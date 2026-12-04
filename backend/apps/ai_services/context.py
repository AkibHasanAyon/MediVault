"""
What Ask AI may know about the person a conversation is for (T10.35).

- RECORDS mode: that person's profile, confirmed medicines, latest readings and recent records —
  never another family profile's data.
- DOCUMENT mode ("Explain this record"): only the chosen record.
- GENERAL mode: nothing personal at all.
"""
from apps.documents.models import MedicalDocument, DocumentEntity


def person_label(patient, family_member=None):
    return family_member.full_name if family_member else patient.user.full_name


def profile_documents(patient, family_member=None):
    qs = MedicalDocument.objects.filter(patient=patient)
    return qs.filter(family_member=family_member) if family_member else qs.filter(family_member__isnull=True)


def build_profile_context(patient, family_member=None) -> str:
    from apps.medications.models import Medication
    from apps.health_logs.models import BloodGlucoseLog, BloodPressureLog, WeightLog

    fm_filter = {"family_member": family_member} if family_member else {"family_member__isnull": True}
    who = family_member or patient
    lines = [f"Person: {person_label(patient, family_member)}"]
    if family_member:
        lines.append(f"Relationship to account holder: {family_member.get_relationship_display()}")
    if getattr(who, 'gender', None):
        lines.append(f"Gender: {who.get_gender_display()}")
    if getattr(who, 'date_of_birth', None):
        lines.append(f"Date of birth: {who.date_of_birth}")
    if getattr(who, 'blood_group', None) and who.blood_group != 'UNKNOWN':
        lines.append(f"Blood group: {who.blood_group}")
    if not family_member and patient.known_allergies and patient.known_allergies != 'None reported':
        lines.append(f"Reported allergies: {patient.known_allergies}")

    meds = Medication.objects.filter(patient=patient, is_active=True, review_status='CONFIRMED', **fm_filter)[:10]
    if meds:
        lines.append("Medicines the person confirmed taking:\n" + "\n".join(
            f"- {m.name} {m.strength} {m.dosage_pattern}".strip() for m in meds))

    g = BloodGlucoseLog.objects.filter(patient=patient, **fm_filter).order_by('-recorded_at').first()
    if g:
        lines.append(f"Latest blood glucose: {g.glucose_value_mmol} mmol/L ({g.get_reading_type_display()}) on {g.recorded_at:%d %b %Y}")
    bp = BloodPressureLog.objects.filter(patient=patient, **fm_filter).order_by('-recorded_at').first()
    if bp:
        pulse = f", pulse {bp.pulse_bpm}" if bp.pulse_bpm else ""
        lines.append(f"Latest blood pressure: {bp.systolic_mmHg}/{bp.diastolic_mmHg} mmHg{pulse} on {bp.recorded_at:%d %b %Y}")
    from apps.health_logs.models import PulseLog
    hr = PulseLog.objects.filter(patient=patient, **fm_filter).order_by('-recorded_at').first()
    if hr:
        lines.append(f"Latest heart rate: {hr.pulse_bpm} bpm on {hr.recorded_at:%d %b %Y}")
    w = WeightLog.objects.filter(patient=patient, **fm_filter).order_by('-recorded_at').first()
    if w:
        lines.append(f"Latest weight: {w.weight_kg} kg on {w.recorded_at:%d %b %Y}")

    docs = list(profile_documents(patient, family_member).order_by('-document_date')[:5])
    if docs:
        lines.append("Recent records:\n" + "\n".join(
            f"- {d.title or d.get_document_type_display()} ({d.document_date})"
            + (f" by {d.issuing_doctor_name}" if d.issuing_doctor_name else "")
            + ("" if d.user_confirmed else " [AI-extracted, not yet checked by the patient]")
            for d in docs))
        entities = DocumentEntity.objects.filter(document__in=profile_documents(patient, family_member)) \
            .select_related('document').order_by('-document__document_date', 'entity_name')[:30]
        if entities:
            lines.append("Values read from those records:\n" + "\n".join(_entity_line(e, with_source=True) for e in entities))
    return "\n".join(lines)


def _entity_line(e, with_source=False):
    unit = f" {e.unit}" if e.unit else ""
    ref = f" (reference range: {e.reference_range})" if e.reference_range else " (reference range not provided by the source)" \
        if e.entity_type == DocumentEntity.EntityType.LAB_TEST else ""
    flag = " [marked outside range on the document]" if e.is_abnormal else ""
    src = f" [from {e.document.title or 'a record'}, {e.document.document_date}]" if with_source else ""
    value = f": {e.entity_value}{unit}" if e.entity_value else ""
    return f"- {e.get_entity_type_display()} — {e.entity_name}{value}{ref}{flag}{src}"


def build_document_context(doc) -> str:
    entities = list(doc.extracted_entities.all())
    head = (
        f"Record: {doc.title or doc.get_document_type_display()}\n"
        f"Type: {doc.get_document_type_display()} · Date on the document: {doc.document_date}"
        + (f" · Doctor: {doc.issuing_doctor_name}" if doc.issuing_doctor_name else "")
        + (f" · Clinic/lab: {doc.issuing_clinic_name}" if doc.issuing_clinic_name else "")
        + ("\nStatus: details checked by the patient" if doc.user_confirmed else "\nStatus: AI-extracted, not yet checked by the patient")
    )
    body = "\n".join(_entity_line(e) for e in entities) or "No structured values were extracted."
    text = (doc.raw_ocr_text or "").strip()
    if text:
        body += "\n\nText read from the page (may contain reading errors):\n" + text[:3000]
    return head + "\n\nExtracted values:\n" + body


def _plain_value_line(e) -> str:
    """'- **Total cholesterol**: 5.4 mmol/L (reference range not provided by the source)' for a reader."""
    unit = f" {e.unit}" if e.unit else ""
    value = f": {e.entity_value}{unit}" if e.entity_value else ""
    if e.entity_type == DocumentEntity.EntityType.LAB_TEST:
        ref = f" (reference range: {e.reference_range})" if e.reference_range else " (reference range not provided by the source)"
    else:
        ref = ""
    flag = " — marked outside the range on the document" if e.is_abnormal else ""
    return f"- **{e.entity_name}**{value}{ref}{flag}"


def offline_document_answer(doc, english=True) -> str:
    """Plain restatement of the record when the AI service is unavailable — no interpretation."""
    entities = list(doc.extracted_entities.all())
    title = doc.title or doc.get_document_type_display()
    if english:
        lines = [f"The AI service is not available right now, so here is what was read from **{title}** ({doc.document_date}), without interpretation:", ""]
        lines += [_plain_value_line(e) for e in entities] or ["No values were extracted from this record."]
        lines += ["", "Ask your doctor what these values mean for you."]
    else:
        lines = [f"এই মুহূর্তে AI পরিষেবা পাওয়া যাচ্ছে না। **{title}** ({doc.document_date}) থেকে যা পড়া হয়েছে, ব্যাখ্যা ছাড়াই:", ""]
        lines += [_plain_value_line(e) for e in entities] or ["এই রেকর্ড থেকে কোনো মান পাওয়া যায়নি।"]
        lines += ["", "এই মানগুলোর অর্থ আপনার ডাক্তারের কাছ থেকে জেনে নিন।"]
    return "\n".join(lines)

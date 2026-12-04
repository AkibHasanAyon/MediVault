"""
Doctor-built patient report (T10.66, design D13): a PDF of what the patient shares with this doctor
right now, for a chosen period — readings (within the pass's 90-day window), confirmed medicines,
shared records with their extracted values, and this doctor's prescriptions. Nothing outside the
pass is read; the report says what is and is not included.
"""
import io
from datetime import timedelta
from statistics import mean
from xml.sax.saxutils import escape

from django.utils import timezone


def _stats(values):
    return (len(values), round(mean(values), 1), min(values), max(values)) if values else (0, None, None, None)


def build_doctor_report(share, doctor, start, end) -> tuple:
    """Returns (pdf_bytes, summary dict)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    from apps.documents.models import MedicalDocument
    from apps.health_logs.models import BloodGlucoseLog, BloodPressureLog, PulseLog, WeightLog
    from apps.medications.models import Medication
    from apps.prescriptions.models import Prescription
    from apps.sharing.services.scope import ShareScope
    from apps.sharing.views import _scan_subject

    scope = ShareScope(share)
    patient = share.patient
    person = _scan_subject(patient, share.permitted_scope or {})
    fm_filter = {"family_member_id": scope.family_member_id} if scope.family_member_id else {"family_member__isnull": True}
    today = timezone.localdate()
    vit_start = max(start, today - timedelta(days=89))  # the pass shares 90 days of readings

    readings = {}
    if scope.allows_vitals and vit_start <= end:
        rng = {"recorded_at__date__gte": vit_start, "recorded_at__date__lte": end, "patient": patient, **fm_filter}
        readings["Blood glucose (mmol/L)"] = [float(g.glucose_value_mmol) for g in BloodGlucoseLog.objects.filter(**rng)]
        bps = list(BloodPressureLog.objects.filter(**rng))
        readings["Systolic BP (mmHg)"] = [b.systolic_mmHg for b in bps]
        readings["Diastolic BP (mmHg)"] = [b.diastolic_mmHg for b in bps]
        readings["Weight (kg)"] = [float(w.weight_kg) for w in WeightLog.objects.filter(**rng)]
        readings["Heart rate (bpm)"] = [p.pulse_bpm for p in PulseLog.objects.filter(**rng)] + [b.pulse_bpm for b in bps if b.pulse_bpm]
    meds = list(Medication.objects.filter(patient=patient, is_active=True, review_status='CONFIRMED', **fm_filter)) if scope.allows_medications else []
    docs = list(MedicalDocument.objects.filter(scope.documents_q(), document_date__gte=start, document_date__lte=end)
                .prefetch_related('extracted_entities').order_by('document_date'))
    rxs = list(Prescription.objects.filter(doctor=doctor, patient=patient, created_at__date__gte=start, created_at__date__lte=end, **fm_filter)
               .prefetch_related('medications').order_by('created_at'))

    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=A4, leftMargin=36, rightMargin=36, topMargin=36, bottomMargin=36,
                            title=f"Patient report — {person['name']}")
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle('h1', parent=ss['Heading1'], fontSize=17, textColor=colors.HexColor('#16324F'))
    h2 = ParagraphStyle('h2', parent=ss['Heading2'], fontSize=12, textColor=colors.HexColor('#087E8B'), spaceBefore=10)
    body = ParagraphStyle('b', parent=ss['Normal'], fontSize=9.5, leading=13)
    small = ParagraphStyle('s', parent=body, fontSize=8, textColor=colors.HexColor('#617486'))
    P = lambda t, s=body: Paragraph(escape(str(t)), s)  # noqa: E731
    grid = TableStyle([('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#E2EAF0')),
                       ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#F6F9FB')),
                       ('FONTSIZE', (0, 0), (-1, -1), 8.5), ('VALIGN', (0, 0), (-1, -1), 'TOP')])

    who = person['name'] + (f" ({person['family_member']['relationship']} on {person['account_holder_name']}'s account)" if person.get('family_member') else "")
    facts = " · ".join(x for x in [f"{person['age']} years" if person.get('age') is not None else None,
                                   person.get('gender'), f"Blood group {person['blood_group']}" if person.get('blood_group') not in (None, 'UNKNOWN') else None] if x)
    story = [P("MediVault — patient report", h1), P(who, ParagraphStyle('who', parent=body, fontSize=11)), P(facts or "Age and gender not recorded", small),
             Spacer(1, 4),
             P(f"Period {start:%d %b %Y} – {end:%d %b %Y} · prepared {timezone.localtime():%d %b %Y %H:%M} by {doctor.user.full_name}"
               f"{' (BM&DC ' + doctor.bmdc_number + ')' if getattr(doctor, 'bmdc_number', None) else ''}", small)]

    shared_bits = ["records: all" if scope.all_documents else f"records: {len(scope.specific_document_ids)} selected" if scope.specific_document_ids else "records: none",
                   "readings (last 90 days)" if scope.allows_vitals else "readings: not shared",
                   "medicines" if scope.allows_medications else "medicines: not shared"]
    story += [P("What this report is based on", h2),
              P("Only what the patient shared with this pass: " + "; ".join(shared_bits) + ". Other records, other family profiles "
                "and anything outside the period are not included. Values are copied from the patient's entries and documents; "
                "this report is not a diagnosis.")]

    story.append(P("Readings", h2))
    if not scope.allows_vitals:
        story.append(P("Readings were not shared."))
    elif not any(readings.values()):
        story.append(P(f"No readings between {vit_start:%d %b} and {end:%d %b %Y}."))
    else:
        days = (end - vit_start).days + 1
        rows = [["Measure", "Readings", "Mean", "Lowest", "Highest"]]
        for k, vals in readings.items():
            n, avg, lo, hi = _stats(vals)
            rows.append([k, str(n), "—" if avg is None else str(avg), "—" if lo is None else str(lo), "—" if hi is None else str(hi)])
        t = Table(rows, colWidths=[170, 70, 70, 70, 70]); t.setStyle(grid); story.append(t)
        story.append(P(f"Over {days} day(s) from {vit_start:%d %b %Y}. Days without a reading are not filled in.", small))

    story.append(P("Medicines the patient confirmed taking", h2))
    if not scope.allows_medications:
        story.append(P("The medicine list was not shared."))
    elif not meds:
        story.append(P("None."))
    else:
        t = Table([["Medicine", "Strength", "Pattern", "Since"]] + [[m.name, m.strength, m.dosage_pattern, str(m.start_date)] for m in meds],
                  colWidths=[170, 90, 90, 100]); t.setStyle(grid); story.append(t)

    story.append(P("Shared records in this period", h2))
    if not docs:
        story.append(P("None."))
    for d in docs:
        state = "checked by the patient" if d.user_confirmed else "AI-extracted, not yet checked by the patient"
        story.append(P(f"{d.document_date} · {d.title or d.get_document_type_display()}"
                       f"{' · ' + d.issuing_clinic_name if d.issuing_clinic_name else ''} ({state})", ParagraphStyle('dt', parent=body, fontName='Helvetica-Bold')))
        ents = list(d.extracted_entities.all())
        if ents:
            rows = [["Item", "Value", "Reference range"]] + [
                [Paragraph(escape(e.entity_name), body), Paragraph(escape(f"{e.entity_value} {e.unit}".strip() + (' (marked outside range)' if e.is_abnormal else '')), body),
                 Paragraph(escape(e.reference_range or ('not provided by source' if e.entity_type == 'LAB_TEST' else '')), body)] for e in ents]
            t = Table(rows, colWidths=[180, 160, 150]); t.setStyle(grid); story.append(t)
        story.append(Spacer(1, 4))

    story.append(P(f"Your prescriptions in this period ({len(rxs)})", h2))
    if not rxs:
        story.append(P("None."))
    for r in rxs:
        lines = "; ".join(f"{m.brand_name} {m.strength} {m.frequency}".strip() for m in r.medications.all()) or "no medicines"
        story.append(P(f"{timezone.localdate(r.created_at):%d %b %Y} · {r.diagnosis or 'No diagnosis recorded'} · {lines}"
                       f"{' · follow-up ' + str(r.follow_up_date) if r.follow_up_date else ''}"))

    story += [Spacer(1, 10), P("Generated from the patient's MediVault records under a time-limited consultation pass. "
                                "Handle as confidential health information.", small)]
    pdf.build(story)
    return buf.getvalue(), {"documents": len(docs), "prescriptions": len(rxs), "readings": sum(len(v) for v in readings.values())}

import os, sys, json
from datetime import date
import pytest
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile

from tests.qa.qa_common import *  # noqa
from apps.documents.models import MedicalDocument, DocumentEntity
from apps.medications.models import Medication, MedicationReminder

pytestmark = pytest.mark.django_db
D = "/api/v1/documents/"

RX_LINES = [
    "Dr. Karim Hossain MBBS FCPS  Popular Medical Center  Date: 2025-09-14",
    "Rx  Diagnosis: Diabetes",
    "Tab. Metfo 500mg - 1+0+1",
    "Tab. Seclo 20mg",
    "Advice: review after 3 months. Fasting Blood Glucose: 7.4 mmol/L",
]


@pytest.fixture
def pc(client):
    u = make_patient()
    auth(client, u)
    client.user = u
    return client


def up(pc, name, data, ctype="application/octet-stream", **extra):
    return pc.post(D, {"file": SimpleUploadedFile(name, data, content_type=ctype), **extra}, format="multipart")


@pytest.mark.parametrize("name,maker", [("a.jpg", jpeg_bytes), ("a.png", png_bytes), ("a.pdf", pdf_bytes), ("a.heic", heic_bytes)])
def test_upload_valid_types(pc, name, maker):
    r = up(pc, name, maker())
    assert r.status_code == 202, (name, r.status_code, r.content[:300])
    doc = MedicalDocument.objects.get(id=r.data["data"]["document_id"])
    if name.endswith(".heic"):
        assert doc.file.name.endswith(".jpg"), doc.file.name


@pytest.mark.parametrize("label,name,data", [
    ("exe-bytes-as-jpg", "x.jpg", b"MZ\x90\x00" + b"\x00" * 64),
    ("gif-ext", "x.gif", b"GIF89a" + b"\x00" * 64),
    ("pdf-bytes-named-jpg (polyglot/mismatch)", "scan.jpg", None),
    ("jpeg-bytes-named-pdf (mismatch)", "scan.pdf", "jpeg"),
    ("RIFF-WAVE-named-webp", "x.webp", b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 64),
    ("html-ext", "x.html", b"<html><script>alert(1)</script></html>"),
    ("over-10MB", "big.jpg", "big"),
], ids=["exe-bytes-as-jpg", "gif-ext", "pdf-bytes-named-jpg", "jpeg-bytes-named-pdf", "riff-wave-named-webp", "html-ext", "over-10MB"])
def test_upload_invalid_rejected(pc, label, name, data):
    if data is None:
        data = pdf_bytes()
    elif data == "jpeg":
        data = jpeg_bytes()
    elif data == "big":
        data = b"\xff\xd8\xff" + b"0" * (10 * 1024 * 1024 + 1)
    r = up(pc, name, data)
    assert r.status_code == 400, f"{label}: {r.status_code} {str(r.content[:200])}"


def test_upload_exactly_10mb_accepted(pc):
    data = jpeg_bytes()
    data = data + b"\x00" * (10 * 1024 * 1024 - len(data))
    r = up(pc, "edge.jpg", data)
    assert r.status_code == 202, r.status_code


def test_multi_file_combine_valid(pc):
    files = [SimpleUploadedFile("p1.jpg", jpeg_bytes(), "image/jpeg"), SimpleUploadedFile("p2.png", png_bytes(), "image/png")]
    r = pc.post(D, {"files": files, "combine": "true"}, format="multipart")
    assert r.status_code == 202, r.content[:300]
    doc = MedicalDocument.objects.get(id=r.data["data"]["document_id"])
    assert doc.file.name.endswith(".pdf")


def test_multi_file_combine_with_invalid_member(pc):
    files = [SimpleUploadedFile("p1.jpg", jpeg_bytes(), "image/jpeg"), SimpleUploadedFile("evil.jpg", b"MZ\x90\x00" * 20, "image/jpeg")]
    try:
        r = pc.post(D, {"files": files, "combine": "true"}, format="multipart")
        status = r.status_code
    except Exception as exc:  # APIClient re-raises server exceptions
        status = f"500 ({type(exc).__name__}: {str(exc)[:120]})"
    assert status == 400, f"combine with invalid member -> {status}"


def test_multi_file_batch_partial_persist(pc):
    files = [SimpleUploadedFile("ok.jpg", jpeg_bytes(), "image/jpeg"), SimpleUploadedFile("bad.jpg", b"MZ\x90\x00" * 20, "image/jpeg")]
    r = pc.post(D, {"files": files, "combine": "false"}, format="multipart")
    n = MedicalDocument.objects.count()
    assert r.status_code == 400 and n == 0, f"batch with 1 bad file -> {r.status_code}, documents persisted={n}"


def test_image_with_no_ocr_text_status(pc):
    """§7.1: OCR producing no text should surface ocr_failed (retry), not a completed extraction."""
    r = up(pc, "blank.jpg", jpeg_bytes())
    doc = MedicalDocument.objects.get(id=r.data["data"]["document_id"])
    assert doc.processing_status != "COMPLETED", f"status={doc.processing_status}, raw_ocr_text={doc.raw_ocr_text!r}, entities={doc.extracted_entities.count()}, error={doc.error_message!r}"


def _upload_rx(pc):
    r = up(pc, "rx.pdf", pdf_bytes(RX_LINES), document_type="PRESCRIPTION")
    assert r.status_code == 202, r.content
    return MedicalDocument.objects.get(id=r.data["data"]["document_id"])


def test_pdf_pipeline_extracts_entities(pc):
    doc = _upload_rx(pc)
    ents = list(doc.extracted_entities.values_list("entity_type", "entity_name", "entity_value"))
    print("PIPELINE", doc.processing_status, doc.document_type, doc.document_date, doc.issuing_doctor_name, ents)
    assert doc.processing_status == "COMPLETED"
    assert any(e[0] == "MEDICATION" and e[1] == "Metfo" for e in ents)


def test_unconfirmed_extracted_meds_not_active_before_review(pc):
    """MED-1 / §7.4: OCR-extracted meds must stay unverified (no active reminders) until patient review."""
    doc = _upload_rx(pc)
    assert doc.user_confirmed is False
    meds = list(Medication.objects.filter(patient=pc.user.patient_profile).values_list("name", "is_active", "dosage_pattern", "provenance"))
    rem = MedicationReminder.objects.filter(medication__patient=pc.user.patient_profile, is_enabled=True).count()
    assert not any(m[1] for m in meds) and rem == 0, f"before confirm: meds={meds}, enabled reminders={rem}"


def test_extracted_med_without_pattern_not_defaulted(pc):
    """PR3 / §8: missing dosage pattern must stay null/unverified, never default to 1+0+1."""
    _upload_rx(pc)
    seclo = Medication.objects.filter(name="Seclo").first()
    ent = DocumentEntity.objects.filter(entity_name="Seclo").first()
    assert seclo is None or seclo.dosage_pattern in ("", None), f"Seclo (no pattern on paper) -> medication pattern={seclo.dosage_pattern!r}, entity_value={ent.entity_value if ent else None!r}, reminders={[str(r.reminder_time) for r in seclo.reminders.all()]}"


def test_review_metadata_only_keeps_entities(pc):
    doc = _upload_rx(pc)
    before = doc.extracted_entities.count()
    r = pc.patch(f"{D}{doc.id}/review/", {"title": "Dr Karim Rx"}, format="json")
    assert r.status_code == 200, r.content
    after = DocumentEntity.objects.filter(document=doc).count()
    assert after == before, f"PATCH review with only a title: entities {before} -> {after}"


def test_confirm_and_retry_keep_confirmed(pc):
    doc = _upload_rx(pc)
    r = pc.post(f"{D}{doc.id}/confirm/")
    assert r.status_code == 200
    doc.refresh_from_db()
    assert doc.user_confirmed
    assert set(doc.extracted_entities.values_list("provenance", flat=True)) == {"PATIENT_CONFIRMED"}
    n_conf = doc.extracted_entities.count()
    r = pc.post(f"{D}{doc.id}/retry/")
    assert r.status_code == 200
    doc.refresh_from_db()
    n_after = doc.extracted_entities.count()
    meds = Medication.objects.filter(patient=pc.user.patient_profile, name="Metfo").count()
    print("RETRY", n_conf, n_after, doc.processing_status, doc.user_confirmed, meds)
    assert doc.extracted_entities.filter(provenance="PATIENT_CONFIRMED").count() == n_conf
    assert n_after == n_conf, f"retry after confirm duplicated entities: confirmed={n_conf}, now={n_after}"
    assert meds == 1


def test_timeline_order_and_filter(pc):
    pat = pc.user.patient_profile
    for t, d in [("LAB_REPORT", date(2024, 1, 1)), ("PRESCRIPTION", date(2025, 6, 1)), ("LAB_REPORT", date(2023, 3, 3))]:
        MedicalDocument.objects.create(patient=pat, document_type=t, document_date=d, file="x.pdf", processing_status="COMPLETED")
    r = pc.get(f"{D}timeline/")
    dates = [x["document_date"] for x in r.data["data"]]
    assert dates == ["2025-06-01", "2024-01-01", "2023-03-03"], dates
    r = pc.get(f"{D}timeline/?document_type=LAB_REPORT")
    assert [x["document_type"] for x in r.data["data"]] == ["LAB_REPORT", "LAB_REPORT"]


def test_delete_document_cleans_rag_cache_and_meds(pc):
    doc = _upload_rx(pc)
    cache_dir = os.path.join(settings.BASE_DIR, "data")
    os.makedirs(cache_dir, exist_ok=True)
    cache_file = os.path.join(cache_dir, "vector_cache.json")
    with open(cache_file, "w", encoding="utf-8") as f:
        json.dump({str(doc.id): {"patient_id": str(doc.patient.id), "title": "rx", "embedding": [0.1] * 4, "summary": "Metfo"}}, f)
    file_path = doc.file.path
    r = pc.delete(f"{D}{doc.id}/")
    assert r.status_code == 204
    hard_deleted = not MedicalDocument.all_objects.filter(id=doc.id).exists()
    with open(cache_file, encoding="utf-8") as f:
        in_cache = str(doc.id) in json.load(f)
    file_left = os.path.exists(file_path)
    meds_active = list(Medication.objects.filter(patient=doc.patient, is_active=True).values_list("name", flat=True))
    print("DELETE", {"hard_deleted": hard_deleted, "rag_cache_entry_left": in_cache, "file_left_on_disk": file_left, "active_meds_from_deleted_doc": meds_active})
    assert not in_cache, "RAG vector_cache entry not removed on delete"
    assert not file_left, "stored file left on disk after delete"
    assert not Medication.objects.filter(patient=doc.patient, source_document_id=doc.id).exists()
    assert not Medication.objects.filter(patient=doc.patient, review_status="PENDING_REVIEW").exists(), "unconfirmed meds from the deleted document were kept"

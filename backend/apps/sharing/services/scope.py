"""
Enforcement of what a consultation QR share actually grants (PRD PR2, QR-1, QR-5, FAM-5).

A share's `permitted_scope` is the patient's explicit choice:
    all_documents        bool   share every document of the selected profile
    specific_document_ids [ids] share ONLY these documents (takes precedence)
    vitals_90d           bool   share glucose / BP / danger alerts
    active_medications   bool   share the medication list
    family_member_id     id     the ONE profile shared; absent = the account holder only

Every doctor-facing read (scan response, brief, documents API) must go through ShareScope so
the scope is enforced server-side, not just in one response.
"""
import hashlib
import json

from django.db.models import Q
from django.utils import timezone

from apps.sharing.models import ConsultationShare


class ShareScope:
    def __init__(self, share: ConsultationShare):
        self.share = share
        scope = share.permitted_scope or {}
        self.all_documents = bool(scope.get('all_documents', True))
        self.specific_document_ids = [str(x) for x in (scope.get('specific_document_ids') or [])]
        self.allows_vitals = bool(scope.get('vitals_90d', True))
        self.allows_medications = bool(scope.get('active_medications', True))
        fm = scope.get('family_member_id')
        self.family_member_id = str(fm) if fm else None

    @property
    def fingerprint(self) -> str:
        """Stable key for caching scope-dependent data (e.g. the doctor brief)."""
        raw = json.dumps({
            "share": str(self.share.id), "docs": self.all_documents, "ids": sorted(self.specific_document_ids),
            "vitals": self.allows_vitals, "meds": self.allows_medications, "fm": self.family_member_id,
        }, sort_keys=True)
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    # ── Building blocks ──────────────────────────────────────────────────

    def _profile_q(self, prefix: str = '') -> Q:
        """Records of the shared patient AND only the selected profile (never the whole family)."""
        q = Q(**{f'{prefix}patient_id': self.share.patient_id})
        if self.family_member_id:
            q &= Q(**{f'{prefix}family_member_id': self.family_member_id})
        else:
            q &= Q(**{f'{prefix}family_member__isnull': True})
        return q

    def documents_q(self) -> Q:
        q = self._profile_q()
        if self.specific_document_ids:
            return q & Q(id__in=self.specific_document_ids)
        if self.all_documents:
            return q
        return Q(pk__in=[])  # nothing

    # ── Queryset filters ─────────────────────────────────────────────────

    def filter_documents(self, qs):
        return qs.filter(self.documents_q())

    def filter_vitals(self, qs):
        return qs.filter(self._profile_q()) if self.allows_vitals else qs.none()

    def filter_medications(self, qs):
        return qs.filter(self._profile_q()) if self.allows_medications else qs.none()


def active_shares_for_doctor(doctor_profile):
    return ConsultationShare.objects.filter(
        doctor=doctor_profile, is_active=True, expires_at__gt=timezone.now()
    )


def active_share_for(doctor_profile, patient_id):
    return active_shares_for_doctor(doctor_profile).filter(patient_id=patient_id).order_by('-created_at').first()


def documents_visible_to_doctor(doctor_profile):
    """Q matching exactly the documents this doctor may currently read across all active shares."""
    q = Q(pk__in=[])
    for share in active_shares_for_doctor(doctor_profile):
        q |= ShareScope(share).documents_q()
    # Plus results the patient attached to this doctor's lab orders (T10.64): an explicit share.
    from apps.prescriptions.models import LabOrder
    linked = LabOrder.objects.filter(doctor=doctor_profile, result_document__isnull=False,
                                     status__in=[LabOrder.Status.RESULT_LINKED, LabOrder.Status.REVIEWED]
                                     ).values_list('result_document_id', flat=True)
    q |= Q(pk__in=list(linked))
    return q

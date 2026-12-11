from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import permissions, status, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .models import FamilyMember
from .serializers import FamilyMemberSerializer
from apps.common.i18n import tr


class FamilyMemberViewSet(viewsets.ModelViewSet):
    """
    /api/v1/patients/family-members/ — profiles a patient manages (children, parents, ...).
    Each profile has its own readings, documents, medicines and shares (PRD FAM-1..5).
    """
    serializer_class = FamilyMemberSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if not hasattr(user, 'patient_profile'):
            return FamilyMember.objects.none()
        return FamilyMember.objects.filter(primary_account=user.patient_profile)

    def create(self, request, *args, **kwargs):
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Only patients can add family profiles.")}, status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        try:
            serializer.save(primary_account=self.request.user.patient_profile)
        except DjangoValidationError as exc:  # e.g. the MAX_FAMILY_MEMBERS limit in FamilyMember.clean()
            raise ValidationError({"non_field_errors": exc.messages})

    def perform_update(self, serializer):
        try:
            serializer.save()
        except DjangoValidationError as exc:
            raise ValidationError({"non_field_errors": exc.messages})

    def destroy(self, request, *args, **kwargs):
        """
        Only an empty profile can be removed. Every health record points at its family member
        with SET_NULL, so deleting a profile that has data would silently re-file that data
        (a child's glucose readings, medicines, documents) as the account holder's own.
        """
        member = self.get_object()
        linked = {}
        for rel in FamilyMember._meta.related_objects:
            count = rel.related_model._default_manager.filter(**{rel.field.name: member}).count()
            if count:
                linked[rel.related_model._meta.verbose_name_plural.title()] = count
        if linked:
            return Response({
                "code": "PROFILE_HAS_RECORDS",
                "error": tr("{0}'s profile still has health records, so it cannot be removed.", member.full_name),
                "linked_records": linked,
            }, status=status.HTTP_409_CONFLICT)
        member.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

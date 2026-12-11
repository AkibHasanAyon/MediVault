from django.utils import timezone
from rest_framework import serializers

from .models import FamilyMember
from apps.common.i18n import tr


class FamilyMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = FamilyMember
        fields = [
            'id',
            'full_name',
            'relationship',
            'date_of_birth',
            'gender',
            'blood_group',
            'known_allergies',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def validate_full_name(self, value):
        value = (value or '').strip()
        if len(value) < 2:
            raise serializers.ValidationError(tr("Enter the family member's name."))
        return value

    def validate_date_of_birth(self, value):
        if value and value > timezone.localdate():
            raise serializers.ValidationError(tr("Date of birth cannot be in the future."))
        return value

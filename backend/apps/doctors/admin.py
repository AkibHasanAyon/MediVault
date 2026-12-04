from django.contrib import admin, messages

from apps.accounts.approvals import approve_doctor, revoke_doctor
from .models import DoctorProfile


@admin.register(DoctorProfile)
class DoctorProfileAdmin(admin.ModelAdmin):
    """Approve doctors after checking their BM&DC registration (T10.52)."""
    list_display = ('user', 'bmdc_registration_number', 'primary_specialty', 'is_verified_practitioner',
                    'verified_at', 'verified_by', 'created_at')
    search_fields = ('user__phone_number', 'user__email', 'user__full_name', 'bmdc_registration_number', 'primary_specialty')
    list_filter = ('is_verified_practitioner', 'primary_specialty')
    readonly_fields = ('is_verified_practitioner', 'verified_at', 'verified_by')
    ordering = ('is_verified_practitioner', '-created_at')
    actions = ('approve_selected', 'revoke_selected')

    @admin.action(description="Approve selected doctors (BM&DC registration checked)")
    def approve_selected(self, request, queryset):
        n = sum(approve_doctor(p, request.user) for p in queryset.select_related('user'))
        self.message_user(request, f"{n} doctor(s) approved and notified.", messages.SUCCESS)

    @admin.action(description="Revoke verification of selected doctors")
    def revoke_selected(self, request, queryset):
        n = sum(revoke_doctor(p, request.user) for p in queryset)
        self.message_user(request, f"{n} doctor(s) set back to pending.", messages.WARNING)

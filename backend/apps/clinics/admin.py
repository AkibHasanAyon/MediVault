from django.contrib import admin, messages

from apps.accounts.approvals import approve_assistant, deactivate_assistant
from .models import Clinic, ClinicAssistantProfile, ClinicDoctorAssociation

@admin.register(Clinic)
class ClinicAdmin(admin.ModelAdmin):
    list_display = ('name', 'branch', 'contact_phone', 'is_active', 'created_at')
    search_fields = ('name', 'branch', 'contact_phone')
    list_filter = ('is_active',)

@admin.register(ClinicAssistantProfile)
class ClinicAssistantProfileAdmin(admin.ModelAdmin):
    """Approve clinic assistants once their clinic confirms them (T10.52)."""
    list_display = ('user', 'clinic', 'desk_serial', 'is_active', 'approved_at', 'approved_by', 'created_at')
    search_fields = ('user__full_name', 'user__phone_number', 'user__email', 'clinic__name')
    list_filter = ('is_active', 'clinic')
    readonly_fields = ('is_active', 'approved_at', 'approved_by')
    ordering = ('is_active', '-created_at')
    actions = ('approve_selected', 'deactivate_selected')

    @admin.action(description="Approve selected assistants (clinic confirmed)")
    def approve_selected(self, request, queryset):
        n = sum(approve_assistant(p, request.user) for p in queryset.select_related('user', 'clinic'))
        self.message_user(request, f"{n} assistant(s) approved and notified.", messages.SUCCESS)

    @admin.action(description="Deactivate selected assistants' desks")
    def deactivate_selected(self, request, queryset):
        n = sum(deactivate_assistant(p, request.user) for p in queryset)
        self.message_user(request, f"{n} desk(s) deactivated.", messages.WARNING)

@admin.register(ClinicDoctorAssociation)
class ClinicDoctorAssociationAdmin(admin.ModelAdmin):
    list_display = ('clinic', 'doctor', 'chamber_number', 'session_days', 'session_start_time', 'session_end_time')


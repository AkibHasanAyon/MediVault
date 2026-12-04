"""
MediVault URL Configuration
"""
from django.contrib import admin
from apps.prescriptions.lab_views import PatientLabOrdersView, PatientLabOrderAttachView
from apps.reports.share_views import PublicReportView
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from apps.appointments.views.display_views import ClinicQueueDisplayView

urlpatterns = [
    # Django Admin
    path('admin/', admin.site.urls),

    # Authentication & User Management
    path('api/v1/auth/', include('apps.accounts.urls', namespace='auth')),

    # Medical Document Management & OCR Ingestion
    path('api/v1/documents/', include('apps.documents.urls', namespace='documents')),

    # Daily Health Logs & Danger Alerts (Phase 4)
    path('api/v1/health-logs/', include('apps.health_logs.urls')),

    # Active Medications & Adherence Engine (Phase 4)
    path('api/v1/medications/', include('apps.medications.urls')),

    # AI Clinical Intelligence, RAG & Ask AI (Phase 5)
    path('api/v1/ai/', include('apps.ai_services.urls')),

    # Appointments & Pre-Intake Summaries (Phase 5)
    path('api/v1/appointments/', include('apps.appointments.urls')),

    # Clinic & doctor directory for booking
    path('api/v1/clinics/', include('apps.clinics.urls')),

    # Family profiles managed by a patient
    path('api/v1/patients/', include('apps.patients.urls')),

    # In-app notification centre
    path('api/v1/notifications/', include('apps.notifications.urls')),

    # Tests doctors ordered (patient side) and public temporary report links
    path('api/v1/lab-orders/', PatientLabOrdersView.as_view(), name='patient-lab-orders'),
    path('api/v1/lab-orders/<uuid:pk>/attach/', PatientLabOrderAttachView.as_view(), {'action': 'attach'}, name='patient-lab-order-attach'),
    path('api/v1/lab-orders/<uuid:pk>/detach/', PatientLabOrderAttachView.as_view(), {'action': 'detach'}, name='patient-lab-order-detach'),
    path('api/v1/public/reports/<str:token>/', PublicReportView.as_view(), name='public-report'),

    # Clinic Assistant Chamber Queue Desk (Phase 7)
    path('api/v1/assistant/queue/', include('apps.appointments.assistant_urls')),

    # Doctor Pre-Consultation 10-Second Brief & Live Queue (Phase 5 & 7)
    path('api/v1/doctor/', include('apps.doctors.urls')),

    # Waiting Room TV & LED Display (Phase 7)
    path('api/v1/queue/display/<uuid:clinic_id>/', ClinicQueueDisplayView.as_view(), name='clinic-queue-display'),

    # Monthly Health Reports & Vector PDF (Phase 5)
    path('api/v1/reports/', include('apps.reports.urls')),

    # Ephemeral Scoped QR Consultation & Sharing (Phase 6)
    path('api/v1/sharing/', include('apps.sharing.urls')),

    # Digital Prescriptions & Drug Interactions (Phase 6)
    path('api/v1/prescriptions/', include('apps.prescriptions.urls')),

    # Interactive API Documentation (OpenAPI 3.1 & Swagger)
    path('api/v1/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/v1/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/v1/redoc/', SpectacularRedocView.as_view(url_name='schema'), name='redoc'),
]

# Static files in development. Media (patient uploads, PDFs) is deliberately NOT served here:
# originals go through authenticated endpoints such as /api/v1/documents/{id}/file/.
if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)

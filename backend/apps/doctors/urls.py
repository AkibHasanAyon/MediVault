from django.urls import path, include
from .views import DoctorPatientBriefView
from apps.sharing.views import DoctorScanQRView
from apps.appointments.views.follow_up_views import DoctorFollowUpsDueView
from apps.health_logs.views import DoctorAlertRangesView
from apps.appointments.views.registry_views import DoctorPatientRegistryView, DoctorPatientHistoryView
from apps.prescriptions.lab_views import DoctorLabOrdersView, DoctorLabOrderDetailView
from .report_views import DoctorPatientReportView

urlpatterns = [
    path('patients/', DoctorPatientRegistryView.as_view(), name='doctor-patient-registry'),
    path('patients/<uuid:patient_id>/history/', DoctorPatientHistoryView.as_view(), name='doctor-patient-history'),
    path('patients/<uuid:patient_id>/report/', DoctorPatientReportView.as_view(), name='doctor-patient-report'),
    path('lab-orders/', DoctorLabOrdersView.as_view(), name='doctor-lab-orders'),
    path('lab-orders/<uuid:pk>/', DoctorLabOrderDetailView.as_view(), name='doctor-lab-order'),
    path('lab-orders/<uuid:pk>/review/', DoctorLabOrderDetailView.as_view(), {'action': 'review'}, name='doctor-lab-order-review'),
    path('lab-orders/<uuid:pk>/cancel/', DoctorLabOrderDetailView.as_view(), {'action': 'cancel'}, name='doctor-lab-order-cancel'),
    path('patients/<uuid:patient_id>/brief/', DoctorPatientBriefView.as_view(), name='doctor-patient-brief'),
    path('patients/<uuid:patient_id>/alert-ranges/', DoctorAlertRangesView.as_view(), name='doctor-alert-ranges'),
    path('consultation/scan-qr/', DoctorScanQRView.as_view(), name='doctor-consultation-scan-qr'),
    path('prescriptions/', include('apps.prescriptions.urls')),
    path('queue/', include('apps.appointments.doctor_urls')),
    path('follow-ups/', DoctorFollowUpsDueView.as_view(), name='doctor-follow-ups'),
]

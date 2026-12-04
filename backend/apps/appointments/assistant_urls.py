from django.urls import path
from .views.assistant_views import (
    AssignQueueTokenView,
    TodayQueueRosterView,
    UpdateQueueStatusView,
    DailyQueueSummaryView,
    PatientLookupView,
    QueueMessageView,
)
from .views.registry_views import AssistantAppointmentsView, AssistantPatientRegistryView

urlpatterns = [
    path('assign-token/', AssignQueueTokenView.as_view(), name='assistant-queue-assign-token'),
    path('today/', TodayQueueRosterView.as_view(), name='assistant-queue-today'),
    path('<uuid:pk>/message/', QueueMessageView.as_view(), name='assistant-queue-message'),
    path('<uuid:pk>/status/', UpdateQueueStatusView.as_view(), name='assistant-queue-status-update'),
    path('daily-summary/', DailyQueueSummaryView.as_view(), name='assistant-queue-daily-summary'),
    path('patients/lookup/', PatientLookupView.as_view(), name='assistant-patient-lookup'),
    path('patients/', AssistantPatientRegistryView.as_view(), name='assistant-patient-registry'),
    path('appointments/', AssistantAppointmentsView.as_view(), name='assistant-appointments'),
]


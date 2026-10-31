from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import MedicationViewSet

router = DefaultRouter()
router.register('', MedicationViewSet, basename='medications')

urlpatterns = [
    path('reminders/<uuid:reminder_id>/action/', MedicationViewSet.as_view({'post': 'record_reminder_action'}), name='reminder-action'),
    path('', include(router.urls)),
]


from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import AppointmentViewSet
from .views.follow_up_views import PatientFollowUpsView

router = DefaultRouter()
router.register('', AppointmentViewSet, basename='appointments')

urlpatterns = [
    # Before the router: otherwise 'follow-ups' would be taken as an appointment id.
    path('follow-ups/', PatientFollowUpsView.as_view(), name='patient-follow-ups'),
    path('', include(router.urls)),
]


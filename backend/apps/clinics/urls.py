from django.urls import path

from .views import ClinicDirectoryView

urlpatterns = [
    path('directory/', ClinicDirectoryView.as_view(), name='clinic-directory'),
]

from django.urls import path

from .views import ClinicDirectoryView, PublicClinicListView

urlpatterns = [
    path('directory/', ClinicDirectoryView.as_view(), name='clinic-directory'),
    path('public/', PublicClinicListView.as_view(), name='clinic-public-list'),
]

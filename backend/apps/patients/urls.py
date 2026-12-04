from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import FamilyMemberViewSet

router = DefaultRouter()
router.register('family-members', FamilyMemberViewSet, basename='family-members')

urlpatterns = [
    path('', include(router.urls)),
]

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import MonthlyHealthReportViewSet
from .share_views import ReportShareLinksView, RevokeReportShareLinkView

router = DefaultRouter()
router.register('', MonthlyHealthReportViewSet, basename='monthly-reports')

urlpatterns = [
    path('share-links/<uuid:link_id>/revoke/', RevokeReportShareLinkView.as_view(), name='report-share-link-revoke'),
    path('<uuid:pk>/share-links/', ReportShareLinksView.as_view(), name='report-share-links'),
    path('', include(router.urls)),
]


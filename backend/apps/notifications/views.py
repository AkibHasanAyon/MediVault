from django.utils import timezone
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Notification
from .serializers import NotificationSerializer


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    GET  /api/v1/notifications/            latest 50 + unread_count
    POST /api/v1/notifications/{id}/read/  mark one read
    POST /api/v1/notifications/read-all/   mark all read
    """
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user)

    def list(self, request, *args, **kwargs):
        qs = self.get_queryset()
        return Response({
            "success": True,
            "unread_count": qs.filter(is_read=False).count(),
            "data": NotificationSerializer(qs[:50], many=True).data,
        })

    @action(detail=True, methods=['post'])
    def read(self, request, pk=None):
        n = self.get_object()
        if not n.is_read:
            n.is_read, n.read_at = True, timezone.now()
            n.save(update_fields=['is_read', 'read_at'])
        return Response({"success": True, "data": NotificationSerializer(n).data})

    @action(detail=False, methods=['post'], url_path='read-all')
    def read_all(self, request):
        updated = self.get_queryset().filter(is_read=False).update(is_read=True, read_at=timezone.now())
        return Response({"success": True, "marked_read": updated}, status=status.HTTP_200_OK)

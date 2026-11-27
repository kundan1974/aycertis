import logging

from django.contrib.auth import get_user_model
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from .permissions import IsAdminRole
from .serializers import UserProfileSerializer, UserRegistrationSerializer

User = get_user_model()
logger = logging.getLogger(__name__)


class UserRegistrationView(generics.CreateAPIView):
    """
    Create a new user account.
    Restricted to Admin users to prevent unauthorized self-registration or role escalation.
    """

    queryset = User.objects.all()
    serializer_class = UserRegistrationSerializer
    permission_classes = [IsAdminRole]


class UserProfileView(generics.RetrieveUpdateAPIView):
    """Retrieve or update basic profile fields of the authenticated user."""

    serializer_class = UserProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user


class LogoutView(generics.GenericAPIView):
    """Blacklist the supplied JWT refresh token on logout."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        refresh_token = request.data.get("refresh")
        if not refresh_token:
            return Response(
                {"detail": "Refresh token is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
            logger.info("User %s logged out and blacklisted refresh token.", request.user.pk)
            return Response(status=status.HTTP_205_RESET_CONTENT)
        except TokenError:
            logger.warning("Logout failed for user %s due to invalid/expired refresh token.", request.user.pk)
            return Response(
                {"detail": "Invalid or expired refresh token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

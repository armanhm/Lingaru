from django.contrib.auth import get_user_model
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .account_deletion import StaffAccount, delete_account
from .data_export import export_filename, export_language, export_zip
from .serializers import RegisterSerializer, UserSerializer

User = get_user_model()


class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    permission_classes = (permissions.AllowAny,)
    serializer_class = RegisterSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        # Account is created inactive, admin must approve via Django admin
        # before login is allowed. Don't return tokens or full user fields:
        # the frontend should display a "pending approval" message instead
        # of acting as if the user is signed in.
        return Response(
            {
                "status": "pending_approval",
                "detail": (
                    "Your account has been created and is awaiting admin "
                    "approval. You'll be able to log in once an administrator "
                    "activates it."
                ),
                "username": user.username,
                "email": user.email,
            },
            status=status.HTTP_202_ACCEPTED,
        )


class ApprovalAwareTokenObtainPairSerializer(TokenObtainPairSerializer):
    """SimpleJWT login that returns a friendlier error message when the user
    exists and the password is correct but the account is awaiting admin
    approval (is_active=False). Falls back to default behaviour for every
    other auth-failure case."""

    def validate(self, attrs):
        username_field = self.username_field
        username = attrs.get(username_field)
        password = attrs.get("password", "")
        if username:
            try:
                user = User.objects.get(**{username_field: username})
            except User.DoesNotExist:
                user = None
            if user is not None and not user.is_active and user.check_password(password):
                raise exceptions.AuthenticationFailed(
                    "Your account is awaiting admin approval. "
                    "Try again once an administrator has activated it.",
                    code="pending_approval",
                )
        return super().validate(attrs)


class ApprovalAwareTokenObtainPairView(TokenObtainPairView):
    serializer_class = ApprovalAwareTokenObtainPairSerializer
    # Login attempts per client address ("login" in DEFAULT_THROTTLE_RATES).
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "login"


class CalmTokenRefreshSerializer(TokenRefreshSerializer):
    """A token of a deleted account is refused like any other bad token."""

    def validate(self, attrs):
        try:
            return super().validate(attrs)
        except User.DoesNotExist:
            raise exceptions.AuthenticationFailed(
                self.error_messages["no_active_account"], "no_active_account"
            ) from None


class CalmTokenRefreshView(TokenRefreshView):
    serializer_class = CalmTokenRefreshSerializer


def _gone():
    """The answer to a save that found no row: the account was deleted meanwhile."""
    return exceptions.AuthenticationFailed("User not found", code="user_not_found")


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_object(self):
        return self.request.user

    def perform_update(self, serializer):
        try:
            serializer.save()
        except User.NotUpdated:
            raise _gone() from None


class ChangePasswordView(generics.UpdateAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def update(self, request, *args, **kwargs):
        user = request.user
        old_password = request.data.get("old_password")
        new_password = request.data.get("new_password")

        if not user.check_password(old_password):
            return Response({"old_password": "Wrong password."}, status=400)

        if len(new_password or "") < 8:
            return Response(
                {"new_password": "Password must be at least 8 characters."},
                status=400,
            )

        user.set_password(new_password)
        try:
            user.save()
        except User.NotUpdated:
            raise _gone() from None
        return Response({"detail": "Password updated successfully."})


class ExportView(APIView):
    """GET: everything of the signed-in learner as a ZIP, streamed while it is made
    (data_export.py). Nothing is kept on the server."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "account_export"

    def get(self, request):
        language = export_language(request.user, request.query_params.get("lang"))
        now = timezone.now()
        response = StreamingHttpResponse(
            export_zip(request.user, language, now), content_type="application/zip"
        )
        response["Content-Disposition"] = f'attachment; filename="{export_filename(now)}"'
        response["Cache-Control"] = "no-store, private"
        return response


class DeleteAccountView(APIView):
    """POST: delete the signed-in learner's account for good (account_deletion.py).

    Confirmed with the current password. An account without one (made by the Telegram
    bot) confirms with its user name. A refusal is never a 401, which the app would
    take for a session that ended.
    """

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "account_delete"

    def post(self, request):
        user = request.user
        if user.is_staff or user.is_superuser:
            return self._staff()
        if user.has_usable_password():
            if not self._same_password(user, request.data.get("password")):
                return Response({"code": "wrong_password"}, status=status.HTTP_400_BAD_REQUEST)
        elif request.data.get("username") != user.username:
            return Response({"code": "wrong_username"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            delete_account(user.pk)
        except StaffAccount:  # made staff in this very moment
            return self._staff()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @staticmethod
    def _same_password(user, given) -> bool:
        return isinstance(given, str) and bool(given) and user.check_password(given)

    @staticmethod
    def _staff():
        return Response({"code": "staff_account"}, status=status.HTTP_403_FORBIDDEN)

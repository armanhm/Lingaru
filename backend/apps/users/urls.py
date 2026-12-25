from django.urls import path

from . import views

app_name = "users"

urlpatterns = [
    path("register/", views.RegisterView.as_view(), name="register"),
    path("login/", views.ApprovalAwareTokenObtainPairView.as_view(), name="token_obtain"),
    path("token/refresh/", views.CalmTokenRefreshView.as_view(), name="token_refresh"),
    path("me/", views.MeView.as_view(), name="me"),
    path("me/export/", views.ExportView.as_view(), name="export"),
    path("me/delete/", views.DeleteAccountView.as_view(), name="delete_account"),
    path("change-password/", views.ChangePasswordView.as_view(), name="change_password"),
]

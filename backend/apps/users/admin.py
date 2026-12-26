from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.contrib.auth.forms import UserChangeForm

from .account_deletion import delete_account
from .models import User


class LingaruUserChangeForm(UserChangeForm):
    """The admin change form; an emptied preferences box saves {} (the column is NOT NULL)."""

    class Meta(UserChangeForm.Meta):
        model = User

    def clean_preferences(self):
        value = self.cleaned_data.get("preferences")
        return {} if value in (None, "") else value


@admin.action(description="Approve selected accounts (set is_active=True)")
def approve_users(modeladmin, request, queryset):
    updated = queryset.filter(is_active=False).update(is_active=True)
    messages.success(request, f"Approved {updated} account(s).")


@admin.action(description="Suspend selected accounts (set is_active=False)")
def suspend_users(modeladmin, request, queryset):
    # Don't let an admin lock themselves out via bulk-suspend.
    qs = queryset.exclude(pk=request.user.pk).filter(is_active=True)
    updated = qs.update(is_active=False)
    messages.warning(request, f"Suspended {updated} account(s).")


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    form = LingaruUserChangeForm
    list_display = (
        "username",
        "email",
        "is_active",
        "is_staff",
        "target_language",
        "target_level",
        "mode",
        "telegram_id",
        "date_joined",
    )
    list_filter = (
        "is_active",
        "is_staff",
        "target_language",
        "target_level",
        "mode",
        "proficiency_level",
        "ui_language",
    )

    def delete_model(self, request, obj):
        # As the learner's own deletion: the files, the sessions and the cached values too.
        delete_account(obj.pk, allow_staff=True)

    def delete_queryset(self, request, queryset):
        for pk in list(queryset.values_list("pk", flat=True)):
            delete_account(pk, allow_staff=True)

    # Pending approvals (is_active=False) come first, easy to spot.
    ordering = ("is_active", "-date_joined")
    list_per_page = 50
    actions = (approve_users, suspend_users)
    # To look at: the learner's settings check them.
    readonly_fields = ("timezone", "tcf_target_nclc", "tcf_exam_date")

    fieldsets = BaseUserAdmin.fieldsets + (
        (
            "Lingaru",
            {
                "fields": (
                    "telegram_id",
                    "target_language",
                    "native_language",
                    "ui_language",
                    "target_level",
                    "proficiency_level",
                    "mode",
                    "daily_goal_minutes",
                    "preferences",
                    "timezone",
                    "tcf_target_nclc",
                    "tcf_exam_date",
                )
            },
        ),
    )

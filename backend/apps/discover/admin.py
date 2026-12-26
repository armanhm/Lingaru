from django.contrib import admin

from .models import DiscoverCard, TriviaTemplate, UserDiscoverHistory


@admin.register(DiscoverCard)
class DiscoverCardAdmin(admin.ModelAdmin):
    list_display = ("id", "type", "language", "title", "generated_at", "expires_at")
    list_filter = ("language", "type")
    search_fields = ("title", "summary")


@admin.register(UserDiscoverHistory)
class UserDiscoverHistoryAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "card", "seen_at", "interacted")
    list_filter = ("interacted",)


@admin.register(TriviaTemplate)
class TriviaTemplateAdmin(admin.ModelAdmin):
    list_display = ("slug", "language", "title", "category", "level", "is_active")
    list_filter = ("language", "is_active", "category")
    search_fields = ("slug", "title")

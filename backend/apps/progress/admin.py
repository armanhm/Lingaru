from django.contrib import admin

from .models import MistakeEntry, ReviewLog, SRSCard


@admin.register(SRSCard)
class SRSCardAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "vocabulary",
        "word",
        "language",
        "stability",
        "difficulty",
        "interval_days",
        "next_review_at",
        "repetitions",
    )
    list_filter = ("language", "user")
    raw_id_fields = ("user", "vocabulary")


@admin.register(ReviewLog)
class ReviewLogAdmin(admin.ModelAdmin):
    list_display = ("user", "card_id", "rating", "day", "counted", "reviewed_at", "undone_at")
    list_filter = ("rating", "counted")
    list_select_related = ("user",)
    raw_id_fields = ("card", "user")

    def get_queryset(self, request):
        return ReviewLog.with_undone.order_by("-pk")


@admin.register(MistakeEntry)
class MistakeEntryAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "user_answer",
        "correct_answer",
        "mistake_type",
        "source",
        "language",
        "created_at",
        "reviewed",
    )
    list_filter = ("language", "mistake_type", "source", "reviewed")
    raw_id_fields = ("user", "question", "vocabulary")

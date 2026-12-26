from django.contrib import admin

from .models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
    TopicVideo,
)


@admin.register(GrammarCategory)
class GrammarCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "language", "icon", "order")
    list_filter = ("language",)
    prepopulated_fields = {"slug": ("name",)}


@admin.register(GrammarTopic)
class GrammarTopicAdmin(admin.ModelAdmin):
    list_display = ("title", "category", "language", "cefr_level", "is_active", "order")
    list_filter = ("language", "category", "cefr_level", "is_active")
    search_fields = ("title", "summary")
    prepopulated_fields = {"slug": ("title",)}


@admin.register(TopicVideo)
class TopicVideoAdmin(admin.ModelAdmin):
    """To look at and to delete. `load_lesson_videos` makes the rows, so what a row says
    about its file is always true."""

    list_display = ("topic", "seconds", "updated_at")
    list_select_related = ("topic",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(GrammarDrillItem)
class GrammarDrillItemAdmin(admin.ModelAdmin):
    list_display = ("topic", "language", "type", "prompt", "difficulty")
    list_filter = ("language", "type", "topic__category")
    search_fields = ("prompt", "correct_answer")


@admin.register(GrammarMastery)
class GrammarMasteryAdmin(admin.ModelAdmin):
    list_display = ("user", "topic", "mastery_score", "attempts", "next_review_at")
    list_filter = ("topic__category",)
    raw_id_fields = ("user", "topic")


@admin.register(GrammarSession)
class GrammarSessionAdmin(admin.ModelAdmin):
    list_display = ("user", "topic", "mode", "score", "total", "completed_at")
    list_filter = ("mode",)
    raw_id_fields = ("user", "topic")


@admin.register(GrammarAnswer)
class GrammarAnswerAdmin(admin.ModelAdmin):
    list_display = ("session", "drill_item", "is_correct", "answered_at")
    # A session's name shows its learner, a drill item's its topic.
    list_select_related = ("session__user", "drill_item__topic")
    raw_id_fields = ("session", "drill_item")

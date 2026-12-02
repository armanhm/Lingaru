from django.contrib import admin

from .models import Attempt, MapPoint, Trap


@admin.register(MapPoint)
class MapPointAdmin(admin.ModelAdmin):
    list_display = ("key", "kind", "label_fr", "cefr_level", "tcf_weight")
    list_filter = ("kind",)
    search_fields = ("key", "label_fr", "label_en")
    raw_id_fields = ("topic", "grammar_topic")


@admin.register(Attempt)
class AttemptAdmin(admin.ModelAdmin):
    list_display = ("user", "source", "source_ref", "skill", "is_correct", "created_at")
    list_filter = ("source", "skill", "is_correct")
    search_fields = ("source_ref", "points__key", "points__label_fr")
    raw_id_fields = ("user",)


@admin.register(Trap)
class TrapAdmin(admin.ModelAdmin):
    list_display = ("point", "trap_kind", "title", "active")
    list_filter = ("trap_kind", "active")
    search_fields = ("point__key", "title")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

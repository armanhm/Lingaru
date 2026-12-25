"""For the admin page of a table with learners' files."""

from . import leftover_files


class DeletesFiles:
    """Mix in before ModelAdmin: a row deleted here, alone or with others, takes its file along."""

    def delete_model(self, request, obj):
        leftover_files.delete_with_files(type(obj)._base_manager.filter(pk=obj.pk))

    def delete_queryset(self, request, queryset):
        leftover_files.delete_with_files(queryset)

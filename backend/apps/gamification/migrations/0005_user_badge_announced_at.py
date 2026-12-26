from django.db import migrations, models
from django.utils import timezone


def announce_earlier_badges(apps, schema_editor):
    """The badges earned before the app told of them: nobody gets them all at once."""
    UserBadge = apps.get_model("gamification", "UserBadge")
    UserBadge.objects.using(schema_editor.connection.alias).filter(announced_at=None).update(
        announced_at=timezone.now()
    )


class Migration(migrations.Migration):
    dependencies = [
        ("gamification", "0004_mini_game_result"),
    ]

    operations = [
        migrations.AddField(
            model_name="userbadge",
            name="announced_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(announce_earlier_badges, migrations.RunPython.noop),
    ]

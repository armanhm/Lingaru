from django.db import migrations


def settle_existing_sessions(apps, schema_editor):
    """Mark every session from before the learner model as settled.

    Otherwise the first build after deploy would replay all past sessions into
    interests and difficulty at once (Ruling 8).
    """
    DailySession = apps.get_model("core", "DailySession")
    DailySession.objects.filter(settled=False).update(settled=True)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0005_learner_state"),
    ]

    operations = [
        migrations.RunPython(settle_existing_sessions, migrations.RunPython.noop),
    ]

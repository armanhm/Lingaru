from django.core.management.base import BaseCommand

from apps.core.traps import load_traps

COLUMNS = ("key", "kind", "level", "title", "wrong to right", "questions")


def _cell(text: str) -> str:
    """Escape what Markdown would read as a column break or emphasis (the ___ gaps)."""
    return text.replace("\\", "\\\\").replace("|", "\\|").replace("_", "\\_").replace("\n", " ")


def _pairs(trap: dict) -> str:
    return "<br>".join(f"{p['wrong']} -> {p['right']} ({p['lang']})" for p in trap["pairs"])


def _question(q: dict) -> str:
    text = f"{q['prompt']} = {q['correct']}"
    if q["kind"] == "mcq":
        return f"{text} (options: {'; '.join(q['options'])})"
    others = [a for a in q["accept"] if a != q["correct"]]
    return f"{text} (also accepted: {'; '.join(others)})" if others else text


def _questions(trap: dict) -> str:
    return "<br>".join(_question(q) for q in trap["questions"])


class Command(BaseCommand):
    help = "Print the traps as a Markdown table, for the owner to check."

    def handle(self, *args, **options):
        self.stdout.write("| " + " | ".join(COLUMNS) + " |")
        self.stdout.write("|" + "---|" * len(COLUMNS))
        for t in load_traps():
            cells = (t["kind"], t["level"], t["title"], _pairs(t), _questions(t))
            self.stdout.write(f"| {t['key']} | " + " | ".join(_cell(c) for c in cells) + " |")

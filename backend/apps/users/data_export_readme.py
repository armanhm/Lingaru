"""The README of the export, in the learner's interface language."""

from datetime import datetime

from .data_map import AREAS

TEXT = {
    "en": {
        "title": "Your Lingaru data",
        "made": "Made on {date} (UTC).",
        "intro": (
            "This is a copy of what Lingaru keeps about you. The .json files are plain text: "
            "any text editor opens them. Times are in UTC."
        ),
        "what": "What is in it",
        "rows": "entries: {count}",
        "profile": "your name, e-mail address, city and Telegram link",
        "settings": "the languages, the goal and the choices you made in Settings",
        "files": "files/: your documents, pictures and recordings ({count})",
        "links": (
            'How it fits together: most entries have an "id". A message names its conversation '
            "by that number, an answer its session or card."
        ),
        "missing": "These files could not be read, or not to the end, so they are missing or cut:",
        "not_in": "What is not in it",
        "not_in_text": (
            "Your password (Lingaru only keeps a code made from it), keys, and technical "
            "values of the app. Recordings are kept for a limited time, so older ones are gone. "
            "A deleted recording has no file in practice.json."
        ),
        "read_aloud": (
            "Also not in it: the audio of texts that were read aloud, and the text that was read. "
            "Lingaru keeps both without a link to you, so it cannot tell which were yours. They "
            "stay when you delete your account, until nobody has played them for a while."
        ),
        "private": "This file is private. Keep it in a safe place.",
        "areas": {
            "words": "your flashcards, when each comes back, and every answer you gave",
            "practice": "quizzes, grammar, lessons, pronunciation, games, and how well you know each point",
            "daily_sessions": "your daily sessions, reviews, texts, questions and interests",
            "exams": "your exam practice, your texts and their marking",
            "chats": "your conversations with the assistant and the agents",
            "notes": "your own notes",
            "memory": "what the assistant remembers about you",
            "mistakes": "your mistake journal",
            "progress": "XP, streaks and badges",
            "documents": "the documents you uploaded",
            "discover": "the news and cards you opened",
        },
    },
    "fr": {
        "title": "Tes données Lingaru",
        "made": "Créé le {date} (UTC).",
        "intro": (
            "Voici une copie de ce que Lingaru garde sur toi. Les fichiers .json sont du texte "
            "simple : n'importe quel éditeur de texte les ouvre. Les heures sont en UTC."
        ),
        "what": "Ce qu'il y a dedans",
        "rows": "entrées : {count}",
        "profile": "ton nom, ton adresse e-mail, ta ville et ton lien Telegram",
        "settings": "les langues, l'objectif et tes choix dans les Réglages",
        "files": "files/ : tes documents, tes images et tes enregistrements ({count})",
        "links": (
            'Comment tout se relie : la plupart des entrées ont un "id". Un message indique sa '
            "conversation par ce numéro, une réponse sa séance ou sa carte."
        ),
        "missing": (
            "Ces fichiers n'ont pas pu être lus, ou pas jusqu'au bout : ils manquent ou sont coupés."
        ),
        "not_in": "Ce qu'il n'y a pas dedans",
        "not_in_text": (
            "Ton mot de passe (Lingaru n'en garde qu'un code), les clés et les valeurs "
            "techniques de l'application. Les enregistrements sont gardés un temps limité : les "
            "plus anciens ne sont plus là. Un enregistrement supprimé n'a pas de fichier dans "
            "practice.json."
        ),
        "read_aloud": (
            "Il n'y a pas non plus l'audio des textes lus à voix haute, ni le texte qui a été lu. "
            "Lingaru garde les deux sans lien avec toi et ne peut donc pas savoir lesquels "
            "viennent de toi. Ils restent si tu supprimes ton compte, jusqu'à ce que personne ne "
            "les ait écoutés depuis un moment."
        ),
        "private": "Ce fichier est privé. Garde-le en lieu sûr.",
        "areas": {
            "words": "tes cartes, la date où chacune revient et toutes tes réponses",
            "practice": "quiz, grammaire, leçons, prononciation, jeux, et ce que tu sais de chaque point",
            "daily_sessions": "tes séances du jour, révisions, textes, questions et centres d'intérêt",
            "exams": "tes examens d'entraînement, tes textes et leur correction",
            "chats": "tes conversations avec l'assistant et les agents",
            "notes": "tes propres notes",
            "memory": "ce que l'assistant retient de toi",
            "mistakes": "ton journal d'erreurs",
            "progress": "XP, séries et badges",
            "documents": "les documents que tu as envoyés",
            "discover": "les actualités et les cartes que tu as ouvertes",
        },
    },
}


def readme(
    language: str, now: datetime, counts: dict[str, int], files: int, missing: list[str]
) -> str:
    t = TEXT[language]
    colon = " : " if language == "fr" else ": "
    lines = [
        t["title"],
        "",
        t["made"].format(date=f"{now:%Y-%m-%d %H:%M}"),
        "",
        t["intro"],
        "",
        t["what"],
        "",
        f"- profile.json{colon}{t['profile']}",
        f"- settings.json{colon}{t['settings']}",
        *(
            f"- {area}.json{colon}{t['areas'][area]} ({t['rows'].format(count=counts[area])})"
            for area in AREAS
        ),
        f"- {t['files'].format(count=files)}",
        "",
        t["links"],
        "",
    ]
    if missing:
        lines += [t["missing"], "", *(f"- {path}" for path in missing), ""]
    lines += [t["not_in"], "", t["not_in_text"], "", t["read_aloud"], "", t["private"], ""]
    # Windows line ends: Notepad on an old system shows one long line otherwise.
    return "\r\n".join(lines)

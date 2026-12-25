"""seed_conjugations asks the forms of data/conjugations_fr.json, and puts right in place
what an older seed wrote without accents (issue #348)."""

import json
from io import StringIO
from pathlib import Path

import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question
from apps.core.models import Attempt, LearnerPointState, MapPoint
from apps.progress.models import MistakeEntry

User = get_user_model()
TABLES = json.loads(
    (Path(settings.BASE_DIR).parent / "data" / "conjugations_fr.json").read_text(encoding="utf-8")
)["verbs"]
TENSES = {
    "present": "Présent",
    "imparfait": "Imparfait",
    "passe_compose": "Passé composé",
    "futur_simple": "Futur simple",
    "conditionnel": "Conditionnel présent",
}
KEYS = {"être": "etre", "écrire": "ecrire", "connaître": "connaitre"}


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def learner(db):
    return User.objects.create_user(username="lina", email="lina@example.com", password="x")


@pytest.fixture
def client(learner):
    client = APIClient()
    client.force_authenticate(user=learner)
    return client


def seed() -> str:
    out = StringIO()
    call_command("seed_conjugations", stdout=out)
    return out.getvalue()


def question(verb, tense, pronoun) -> Question:
    return Question.objects.get(prompt=f"Conjugate {verb} ({tense}, {pronoun})")


def check(client, verb, tense, pronoun, answer):
    response = client.post(
        "/api/progress/conjugation/check/",
        {"verb": verb, "tense": tense, "subject": pronoun, "answer": answer},
        format="json",
    )
    assert response.status_code == 200
    return response.data


@pytest.mark.django_db
def test_every_answer_is_the_form_of_the_tables():
    seed()
    expected = {
        f"Conjugate {KEYS.get(entry['verb'], entry['verb'])} ({key}, {pronoun})": (
            form.replace("(e)", "").replace("(s)", "s")
        )
        for entry in TABLES
        for key, name in TENSES.items()
        for pronoun, form in entry["tenses"][name].items()
    }
    assert len(expected) == 36 * 5 * 6
    rows = Question.objects.filter(type="conjugation")
    assert dict(rows.values_list("prompt", "correct_answer")) == expected
    assert rows.count() == len(expected)
    assert question("etre", "passe_compose", "j'").correct_answer == "ai été"
    assert question("etre", "passe_compose", "j'").explanation == "j'ai été (être, passé composé)"
    assert question("aller", "passe_compose", "vous").correct_answer == "êtes allés"
    assert (
        question("aller", "passe_compose", "vous").explanation
        == "vous êtes allé(e)(s) (aller, passé composé)"
    )


@pytest.fixture
def old_bank(db):
    """The bank as the older seed left it: "aimer" without accents and without its
    conditionnel, "aller" with one plain form, and questions that are not the seed's."""
    seed()
    lesson = Lesson.objects.get(title="Verb Conjugation Drills")
    for verb, tense, pronoun, answer in (
        ("aimer", "passe_compose", "j'", "ai aime"),
        ("aimer", "passe_compose", "tu", "as aime"),
        ("aller", "passe_compose", "je", "suis alle"),
        ("etre", "present", "vous", "etes"),
    ):
        row = question(verb, tense, pronoun)
        row.correct_answer = answer
        row.explanation = f"{pronoun} {answer} ({verb}, {tense})"
        row.save()
    Question.objects.filter(prompt__startswith="Conjugate aimer (conditionnel").delete()
    other = Lesson.objects.create(
        topic=lesson.topic, type="grammar", title="Autre", content={}, order=2, difficulty=2
    )
    for of, prompt in (
        (lesson, "Conjugate 'etre' for 'nous':"),
        (other, "Conjugate aimer (passe_compose, tu)"),
    ):
        Question.objects.create(
            lesson=of,
            type="conjugation",
            prompt=prompt,
            correct_answer="laisse",
            difficulty=2,
        )
    return lesson


def _bank() -> list:
    return list(
        Question.objects.order_by("pk").values_list(
            "pk", "lesson_id", "prompt", "correct_answer", "explanation"
        )
    )


@pytest.mark.django_db
def test_a_filled_bank_is_corrected_in_place(old_bank):
    before = {row[0]: row for row in _bank()}
    out = seed()
    after = {row[0]: row for row in _bank()}

    assert set(before) <= set(after)
    assert len(after) == len(before) + 6
    assert "Created 6" in out and "corrected 4" in out
    lesson_rows = Question.objects.filter(lesson=old_bank)
    assert lesson_rows.get(prompt="Conjugate aimer (passe_compose, tu)").correct_answer == "as aimé"
    assert question("etre", "present", "vous").explanation == "vous êtes (être, présent)"
    assert lesson_rows.filter(prompt__startswith="Conjugate aimer (conditionnel").count() == 6
    # Not the seed's: another prompt, or another lesson.
    assert Question.objects.filter(correct_answer="laisse").count() == 2

    out = seed()
    assert {row[0]: row for row in _bank()} == after
    assert "Created 0" in out and "corrected 0" in out


@pytest.mark.django_db
def test_the_list_of_the_drill_is_asked_again_after_a_seed(client, old_bank):
    url = "/api/progress/conjugation/verbs/"
    assert "conditionnel" not in client.get(url).data["conjugations"]["aimer"]
    seed()
    assert "conditionnel" in client.get(url).data["conjugations"]["aimer"]


@pytest.mark.django_db
def test_the_learners_mistakes_follow(learner, old_bank):
    asked = question("etre", "present", "vous")
    je = question("aller", "passe_compose", "je")

    def mistake(of, given, right, **more):
        return MistakeEntry.objects.create(
            user=learner,
            question=of,
            user_answer=given,
            correct_answer=right,
            mistake_type="conjugation",
            **more,
        )

    was_right = mistake(asked, "êtes", "etes")
    was_wrong = mistake(asked, "sommes", "etes")
    other_copy = mistake(asked, "êtes", "autre")
    agreement = mistake(je, "suis allée", "suis alle")
    untouched = mistake(None, "êtes", "etes")
    seed()
    rows = {m.pk: (m.user_answer, m.correct_answer, m.reviewed) for m in MistakeEntry.objects.all()}
    assert rows == {
        was_right.pk: ("êtes", "êtes", True),
        was_wrong.pk: ("sommes", "êtes", False),
        other_copy.pk: ("êtes", "autre", False),
        agreement.pk: ("suis allée", "suis allé", True),
        untouched.pk: ("êtes", "etes", False),
    }


@pytest.mark.django_db
def test_the_learners_attempts_follow(learner, old_bank):
    """The map and the assistant read them: a right answer no longer counts against its verb."""
    verb = MapPoint.objects.create(kind="word", key="word:être", label_fr="être")
    trap = MapPoint.objects.create(kind="trap", key="trap:essai", label_fr="essai")
    prompt = "Conjugate etre (present, vous)"

    def attempt(ref, given, right, ok, points):
        row = Attempt.objects.create(
            user=learner,
            source="conjugation",
            source_ref=ref,
            skill="structures",
            is_correct=ok,
            score=float(ok),
            prompt=prompt,
            user_answer=given,
            expected_answer=right,
        )
        row.points.set(points)
        return row

    was_right = attempt("a", "êtes", "etes", False, [verb, trap])
    was_wrong = attempt("b", "sommes", "etes", False, [verb])
    accepted = attempt("c", "etes", "etes", True, [verb])
    for point, attempts, correct in ((verb, 3, 1), (trap, 1, 0)):
        LearnerPointState.objects.create(
            user=learner, point=point, attempts=attempts, correct=correct
        )
    seed()
    rows = {
        a.pk: (a.expected_answer, a.is_correct, a.score) for a in Attempt.objects.order_by("pk")
    }
    assert rows == {
        was_right.pk: ("êtes", True, 1.0),
        was_wrong.pk: ("êtes", False, 0.0),
        # Marked right at the time: it stays so.
        accepted.pk: ("êtes", True, 1.0),
    }
    assert list(was_right.points.all()) == [verb]
    state = LearnerPointState.objects.get(user=learner, point=verb)
    assert (state.attempts, state.correct) == (3, 2)
    assert not LearnerPointState.objects.filter(point=trap).exists()


@pytest.mark.django_db
class TestTheCheckAfterTheSeed:
    def test_accents_count(self, client):
        seed()
        assert check(client, "aimer", "passe_compose", "j'", "ai aimé")["is_correct"] is True
        assert check(client, "aimer", "passe_compose", "j'", "j'ai aimé")["is_correct"] is True
        wrong = check(client, "aimer", "passe_compose", "j'", "ai aime")
        assert wrong["is_correct"] is False
        assert wrong["correct_answer"] == "ai aimé"

    @pytest.mark.parametrize(
        "pronoun,right,wrong",
        [
            ("je", ["suis allé", "suis allée", "je suis allée"], ["suis allés", "suis allé(e)"]),
            ("il/elle", ["est allé", "est allée", "elle est allée", "il est allé"], ["est allés"]),
            ("il/elle", [], ["elle est allé", "il est allée"]),
            ("nous", ["sommes allés", "sommes allées"], ["sommes allé", "sommes allée"]),
            ("vous", ["êtes allé", "êtes allée", "êtes allés", "êtes allées"], ["etes allés"]),
            (
                "ils/elles",
                ["sont allés", "sont allées", "elles sont allées"],
                ["sont allé", "elles sont allés", "ils sont allées"],
            ),
        ],
    )
    def test_each_agreement_the_tables_allow(self, client, learner, pronoun, right, wrong):
        seed()
        for answer in right:
            assert check(client, "aller", "passe_compose", pronoun, answer)["is_correct"], answer
        for answer in wrong:
            found = check(client, "aller", "passe_compose", pronoun, answer)
            assert not found["is_correct"], answer
        # A mistake keeps the plain form, which other places can compare.
        kept = MistakeEntry.objects.filter(user=learner).values_list("correct_answer", flat=True)
        assert not any("(" in text for text in kept)

    def test_the_result_shows_both_agreements(self, client):
        seed()
        shown = check(client, "aller", "passe_compose", "je", "vais")["correct_answer"]
        assert shown == "suis allé(e)"

    def test_the_verbs_have_their_accents_as_labels(self, client):
        seed()
        data = client.get("/api/progress/conjugation/verbs/").data
        assert data["labels"] == {"connaitre": "connaître", "ecrire": "écrire", "etre": "être"}
        assert "etre" in data["verbs"] and "être" not in data["verbs"]

import re

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.progress.models import MistakeEntry

User = get_user_model()


@pytest.fixture(autouse=True)
def _clear_cache():
    from django.core.cache import cache

    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="conjuser",
        email="conj@example.com",
        password="testpass123!",
    )


@pytest.fixture
def authenticated_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def conjugation_questions(db):
    topic = Topic.objects.create(
        name_fr="Conjugaison",
        name_en="Conjugation",
        description="",
        icon="pen",
        order=1,
        difficulty_level=2,
    )
    lesson = Lesson.objects.create(
        topic=topic,
        type="grammar",
        title="Verb Drills",
        content={},
        order=1,
        difficulty=2,
    )
    q1 = Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate manger (present, je)",
        correct_answer="mange",
        wrong_answers=[],
        explanation="je mange (manger, present)",
        difficulty=2,
    )
    q2 = Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate avoir (present, nous)",
        correct_answer="avons",
        wrong_answers=[],
        explanation="nous avons (avoir, present)",
        difficulty=2,
    )
    return [q1, q2]


@pytest.mark.django_db
class TestConjugationCheck:
    def test_correct_answer(self, authenticated_client, conjugation_questions):
        response = authenticated_client.post(
            "/api/progress/conjugation/check/",
            {"verb": "manger", "tense": "present", "subject": "je", "answer": "mange"},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["is_correct"] is True

    def test_wrong_answer(self, authenticated_client, conjugation_questions, user):
        response = authenticated_client.post(
            "/api/progress/conjugation/check/",
            {"verb": "manger", "tense": "present", "subject": "je", "answer": "mangez"},
            format="json",
        )
        assert response.status_code == 200
        assert response.data["is_correct"] is False
        assert response.data["correct_answer"] == "mange"
        # Should auto-record mistake
        assert MistakeEntry.objects.filter(user=user, mistake_type="conjugation").count() == 1
        assert MistakeEntry.objects.get(user=user).source == "conjugation"

    def test_answer_needs_its_accents(self, authenticated_client, conjugation_questions):
        lesson = conjugation_questions[0].lesson
        Question.objects.create(
            lesson=lesson,
            type="conjugation",
            prompt="Conjugate parler (passe compose, j'ai)",
            correct_answer="parlé",
            wrong_answers=[],
            explanation="j'ai parlé",
            difficulty=2,
        )
        body = {"verb": "parler", "tense": "passe compose", "subject": "j'ai"}
        wrong = authenticated_client.post(
            "/api/progress/conjugation/check/", {**body, "answer": "parle"}, format="json"
        )
        right = authenticated_client.post(
            "/api/progress/conjugation/check/", {**body, "answer": "Parlé"}, format="json"
        )
        assert wrong.data["is_correct"] is False
        assert right.data["is_correct"] is True

    def test_missing_fields(self, authenticated_client, conjugation_questions):
        response = authenticated_client.post(
            "/api/progress/conjugation/check/",
            {"verb": "manger"},
            format="json",
        )
        assert response.status_code == 400

    def test_unknown_verb(self, authenticated_client, conjugation_questions):
        response = authenticated_client.post(
            "/api/progress/conjugation/check/",
            {"verb": "dormir", "tense": "present", "subject": "je", "answer": "dors"},
            format="json",
        )
        assert response.status_code == 404


@pytest.mark.django_db
class TestConjugationList:
    def test_returns_verbs_and_tenses(self, authenticated_client, conjugation_questions):
        response = authenticated_client.get("/api/progress/conjugation/verbs/")
        assert response.status_code == 200
        assert "manger" in response.data["verbs"]
        assert "avoir" in response.data["verbs"]
        assert "present" in response.data["tenses"]


@pytest.fixture
def colliding_questions(conjugation_questions):
    lesson = conjugation_questions[0].lesson
    rows = [
        ("Conjugate avoir (present, tu)", "as", "fr"),
        ("Conjugate voir (present, tu)", "vois", "fr"),
        ("Conjugate prendre (present, je)", "prends", "fr"),
        ("Conjugate comprendre (present, je)", "comprends", "fr"),
        ("Conjugate manger (futur_simple, tu)", "mangeras", "fr"),
        ("Conjugate manger (present, tu)", "manges", "fr"),
        ("Conjugate voir (present, tu)", "EN-voir", "en"),
    ]
    for prompt, answer, lang in rows:
        Question.objects.create(
            lesson=lesson,
            type="conjugation",
            prompt=prompt,
            correct_answer=answer,
            wrong_answers=[],
            explanation="",
            difficulty=2,
            language=lang,
        )


@pytest.mark.django_db
class TestConjugationExactMatch:
    def _check(self, client, verb, tense, subject, answer):
        return client.post(
            "/api/progress/conjugation/check/",
            {"verb": verb, "tense": tense, "subject": subject, "answer": answer},
            format="json",
        )

    def test_voir_does_not_resolve_avoir(self, authenticated_client, colliding_questions, user):
        response = self._check(authenticated_client, "voir", "present", "tu", "vois")
        assert response.status_code == 200
        assert response.data["is_correct"] is True
        assert MistakeEntry.objects.filter(user=user).count() == 0

    def test_prendre_does_not_resolve_comprendre(self, authenticated_client, colliding_questions):
        response = self._check(authenticated_client, "prendre", "present", "je", "prends")
        assert response.data["is_correct"] is True
        assert response.data["correct_answer"] == "prends"

    def test_tu_futur_simple_does_not_match_other_tense(
        self, authenticated_client, colliding_questions
    ):
        response = self._check(authenticated_client, "manger", "present", "tu", "manges")
        assert response.data["is_correct"] is True

    def test_partial_verb_is_404(self, authenticated_client, colliding_questions):
        response = self._check(authenticated_client, "oir", "present", "tu", "x")
        assert response.status_code == 404

    def test_lookup_filters_by_user_language(self, authenticated_client, colliding_questions, user):
        user.target_language = "en"
        user.save()
        response = self._check(authenticated_client, "voir", "present", "tu", "EN-voir")
        assert response.status_code == 200
        assert response.data["is_correct"] is True


@pytest.mark.django_db
class TestConjugationListCached:
    def test_second_call_hits_cache(
        self, authenticated_client, conjugation_questions, django_assert_num_queries
    ):
        authenticated_client.get("/api/progress/conjugation/verbs/")
        with django_assert_num_queries(0):
            response = authenticated_client.get("/api/progress/conjugation/verbs/")
        assert "manger" in response.data["verbs"]

    def test_list_is_per_language(self, authenticated_client, conjugation_questions, user):
        authenticated_client.get("/api/progress/conjugation/verbs/")
        user.target_language = "en"
        user.save()
        response = authenticated_client.get("/api/progress/conjugation/verbs/")
        assert response.data["verbs"] == []


def _ask(lesson, prompt, answer, language="fr"):
    return Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt=prompt,
        correct_answer=answer,
        wrong_answers=[],
        difficulty=2,
        language=language,
    )


@pytest.fixture
def elided_questions(conjugation_questions):
    """Written out of order, as a bank may hold them."""
    lesson = conjugation_questions[0].lesson
    _ask(lesson, "Conjugate avoir (present, ils/elles)", "ont")
    _ask(lesson, "Conjugate avoir (present, tu)", "as")
    _ask(lesson, "Conjugate avoir (present, j')", "ai")
    _ask(lesson, "Conjugate avoir (imparfait, il/elle)", "avait")
    return lesson


@pytest.mark.django_db
class TestConjugationForms:
    URL = "/api/progress/conjugation/verbs/"

    def test_each_verb_has_its_tenses_and_their_pronouns(
        self, authenticated_client, elided_questions, django_assert_num_queries
    ):
        # A text that is not verb, tense and pronoun cannot be checked, so it is not offered.
        _ask(elided_questions, "Conjugate 'etre' for 'nous':", "sommes")
        _ask(elided_questions, "Conjugate partir (je)", "pars")
        with django_assert_num_queries(1):
            response = authenticated_client.get(self.URL)
        assert response.data == {
            "verbs": ["avoir", "manger"],
            "tenses": ["imparfait", "present"],
            "conjugations": {
                "avoir": {
                    "imparfait": ["il/elle"],
                    "present": ["j'", "tu", "nous", "ils/elles"],
                },
                "manger": {"present": ["je"]},
            },
            "labels": {},
            "tense_labels": {"present": "présent"},
        }

    def test_an_answer_cached_before_the_forms_is_not_used(
        self, authenticated_client, elided_questions
    ):
        from django.core.cache import cache

        cache.set("conjugation_verbs:fr", {"verbs": ["avoir"], "tenses": ["present"]}, 60)
        assert "avoir" in authenticated_client.get(self.URL).data["conjugations"]

    def test_a_learner_of_english_gets_their_own_verbs(
        self, authenticated_client, elided_questions, user
    ):
        for subject, answer in (("she", "goes"), ("I", "go")):
            _ask(elided_questions, f"Conjugate go (present, {subject})", answer, language="en")
        user.target_language = "en"
        user.save()
        response = authenticated_client.get(self.URL)
        assert response.data["verbs"] == ["go"]
        # Not French pronouns: in the bank's own order.
        assert response.data["conjugations"] == {"go": {"present": ["she", "I"]}}

    def test_the_seeded_bank_is_offered_whole_and_nothing_else(self, authenticated_client):
        call_command("seed_conjugations")
        conjugations = authenticated_client.get(self.URL).data["conjugations"]
        offered = {
            f"Conjugate {verb} ({tense}, {subject})"
            for verb, tenses in conjugations.items()
            for tense, subjects in tenses.items()
            for subject in subjects
        }
        assert offered == set(
            Question.objects.filter(type="conjugation").values_list("prompt", flat=True)
        )
        assert conjugations["avoir"]["passe_compose"][0] == "j'"
        assert conjugations["aimer"]["present"] == [
            "j'",
            "tu",
            "il/elle",
            "nous",
            "vous",
            "ils/elles",
        ]


@pytest.mark.django_db
class TestConjugationElision:
    def _check(self, client, verb, subject, answer, tense="present"):
        return client.post(
            "/api/progress/conjugation/check/",
            {"verb": verb, "tense": tense, "subject": subject, "answer": answer},
            format="json",
        )

    def test_je_and_j_are_the_same_pronoun(self, authenticated_client, elided_questions, user):
        for verb, subject, answer in (
            ("avoir", "je", "ai"),
            ("avoir", "j'", "ai"),
            ("manger", "je", "mange"),
            ("manger", "j'", "mange"),
        ):
            response = self._check(authenticated_client, verb, subject, answer)
            assert response.status_code == 200, (verb, subject)
            assert response.data["is_correct"] is True, (verb, subject)
        assert not MistakeEntry.objects.filter(user=user).exists()

    def test_the_pronoun_typed_with_its_form_is_right_too(
        self, authenticated_client, elided_questions, user
    ):
        for verb, subject, answer, tense in (
            ("avoir", "j'", "j'ai", "present"),
            ("avoir", "je", "J\u2019ai", "present"),
            ("avoir", "nous", "nous avons", "present"),
            ("avoir", "il/elle", "elle avait", "imparfait"),
            ("manger", "je", "je mange", "present"),
        ):
            response = self._check(authenticated_client, verb, subject, answer, tense)
            assert response.data["is_correct"] is True, answer
        # Another pronoun, or another form, is still wrong.
        for subject, answer in (("nous", "tu avons"), ("j'", "j'as"), ("j'", "je ai")):
            response = self._check(authenticated_client, "avoir", subject, answer)
            assert response.data["is_correct"] is False, answer
        kept = MistakeEntry.objects.filter(user=user).values_list("user_answer", flat=True)
        assert set(kept) == {"tu avons", "j'as", "je ai"}

    def test_an_unknown_combination_stays_a_404(self, authenticated_client, elided_questions):
        for verb, subject, tense in (
            ("avoir", "je", "imparfait"),
            ("avoir", "vous", "present"),
            ("avoir", "j'", "conditionnel"),
        ):
            response = self._check(authenticated_client, verb, subject, "x", tense)
            assert response.status_code == 404, (verb, subject, tense)


@pytest.mark.parametrize("answer", ["a" * 2001, 5, ["ai"], {"ai": 1}])
def test_an_answer_that_is_no_short_text_is_refused(
    authenticated_client, conjugation_questions, answer
):
    question = Question.objects.filter(type="conjugation").first()
    verb, tense, subject = re.match(r"Conjugate (.+) \((.+), (.+)\)$", question.prompt).groups()
    response = authenticated_client.post(
        "/api/progress/conjugation/check/",
        {"verb": verb, "tense": tense, "subject": subject, "answer": answer},
        format="json",
    )
    assert response.status_code == 400
    assert not MistakeEntry.objects.exists()

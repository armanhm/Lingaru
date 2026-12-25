"""Tests for maybe_extract_note. The LLM router is mocked end-to-end;
we never make a real network call."""

from datetime import timedelta
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone

from apps.memory.models import MemoryExtractionLog, MemoryNote
from services.llm import quota
from services.llm.base import LLMResponse
from services.llm.catalog import enabled_models
from services.llm.errors import ProviderTimeout
from services.llm.factory import clear_shared_providers
from services.memory.extractor import (
    DAILY_EXTRACTION_CAP,
    maybe_extract_note,
)

User = get_user_model()


def _llm_response(text: str) -> LLMResponse:
    return LLMResponse(content=text, provider="groq", tokens_used=42)


@pytest.mark.django_db
def test_explicit_remember_saves_note_and_log(user):
    """LLM returns remember=true: a note is created, a log row is written."""
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": "User is preparing for the TCF on June 15", "category": "goal"}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="Remember I'm prepping for TCF June 15",
            assistant_response="Got it, I'll keep that in mind.",
        )

    assert note is not None
    assert note.content == "User is preparing for the TCF on June 15"
    assert note.category == "goal"
    assert note.source == "assistant_detected"
    assert note.is_active is True

    log = MemoryExtractionLog.objects.get(user=user)
    assert log.extracted is True
    assert log.note == note


@pytest.mark.django_db
def test_extractor_uses_the_background_share_and_a_short_deadline(user, settings):
    """It holds up the chat reply, so it has a few seconds in all."""
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response('{"remember": false}')

    with mock.patch(
        "services.memory.extractor.create_llm_router", return_value=fake_router
    ) as factory:
        maybe_extract_note(
            user=user, user_message="Souviens-toi de mon examen", assistant_response="Promis !"
        )

    assert factory.call_args.args == ("memory", "background")
    assert factory.call_args.kwargs["in_request"] is True
    assert settings.AI_POOL_MEMORY_DEADLINE_SECONDS == 4
    assert factory.call_args.kwargs["deadline"] == 4


@pytest.fixture
def asked(settings, monkeypatch):
    """The real pool over fake models that all time out: (model id, limit) per send."""
    settings.GEMINI_API_KEY = "fake-g"
    settings.GROQ_API_KEY = "fake-q"
    sent = []

    def build(spec):
        def generate(messages, system_prompt, *, timeout, json=False):
            sent.append((spec.id, timeout))
            raise ProviderTimeout("slow")

        return mock.Mock(generate=generate)

    monkeypatch.setattr("services.llm.factory.build_provider", build)
    clear_shared_providers()
    cache.clear()
    yield sent
    clear_shared_providers()
    cache.clear()


@pytest.mark.django_db
def test_out_of_time_is_skipped_quietly_and_parks_no_chat_model(user, asked):
    note = maybe_extract_note(user=user, user_message="remember I like jazz", assistant_response="")

    assert note is None
    assert MemoryExtractionLog.objects.get(user=user).extracted is False
    assert asked[0][0] == "gemini-3.1-flash-lite"
    assert all(limit <= 4 for _, limit in asked)
    models = enabled_models()
    assert not any(quota.parked(models[name], timezone.now()) for name, _ in asked)


@pytest.mark.django_db
def test_the_last_requests_of_the_day_stay_for_live_answers(user, asked):
    """A model with only the live reserve left is not asked for a note."""
    spec = enabled_models()["gemini-3.1-flash-lite"]
    now = timezone.now()
    cache.set(quota._dkey(spec, "requests", now), 350, 3600)  # 70 percent of 500

    maybe_extract_note(user=user, user_message="remember I like jazz", assistant_response="")

    assert asked and "gemini-3.1-flash-lite" not in [name for name, _ in asked]


@pytest.mark.django_db
def test_model_says_no_returns_none_and_logs(user):
    """LLM returns remember=false: no note, but a log row is still written."""
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": false, "content": null, "category": null}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="I can never remember the gender of nouns.",
            assistant_response="Let's practise a few.",
        )

    assert note is None
    assert MemoryNote.objects.filter(user=user).count() == 0
    log = MemoryExtractionLog.objects.get(user=user)
    assert log.extracted is False


@pytest.mark.django_db
def test_malformed_json_returns_none_and_logs(user):
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response("this is not json")

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember something",
            assistant_response="ok",
        )

    assert note is None
    log = MemoryExtractionLog.objects.get(user=user)
    assert log.extracted is False
    assert "this is not json" in log.raw_output


@pytest.mark.django_db
def test_router_failure_returns_none_and_logs(user):
    fake_router = mock.Mock()
    fake_router.generate.side_effect = RuntimeError("groq exploded")

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember something",
            assistant_response="ok",
        )

    assert note is None
    log = MemoryExtractionLog.objects.get(user=user)
    assert log.extracted is False
    assert "groq exploded" in log.raw_output


@pytest.mark.django_db
def test_daily_cap_prevents_new_extractions(user):
    """Once DAILY_EXTRACTION_CAP successful extractions in the last 24h
    exist, no new ones are created. A log row is still written to record
    that the cap blocked us."""
    for i in range(DAILY_EXTRACTION_CAP):
        MemoryExtractionLog.objects.create(user=user, extracted=True, raw_output="prior")

    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": "should not be saved", "category": "other"}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember X",
            assistant_response="ok",
        )

    assert note is None
    # The router was not called (cap short-circuits before the LLM call)
    fake_router.generate.assert_not_called()
    # Cap-block is recorded
    cap_log = MemoryExtractionLog.objects.filter(extracted=False, user=user).last()
    assert cap_log is not None
    assert "cap" in cap_log.raw_output.lower()


@pytest.mark.django_db
def test_cap_only_counts_last_24h(user):
    """Old extractions outside the 24h window do not count against the cap."""
    old_time = timezone.now() - timedelta(hours=25)
    for _ in range(DAILY_EXTRACTION_CAP + 5):
        log = MemoryExtractionLog.objects.create(user=user, extracted=True, raw_output="ancient")
        MemoryExtractionLog.objects.filter(pk=log.pk).update(created_at=old_time)

    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": "User likes mornings", "category": "preference"}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember I prefer mornings",
            assistant_response="ok",
        )

    assert note is not None


@pytest.mark.django_db
def test_remember_true_but_missing_content_returns_none(user):
    """Defensive: LLM said remember=true but didn't give us content. Skip."""
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": null, "category": "goal"}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember",
            assistant_response="ok",
        )

    assert note is None
    log = MemoryExtractionLog.objects.get(user=user)
    assert log.extracted is False


@pytest.mark.django_db
def test_extractor_uses_the_pool(user):
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": "User likes jazz", "category": "preference"}'
    )

    with mock.patch(
        "services.memory.extractor.create_llm_router", return_value=fake_router
    ) as factory:
        note = maybe_extract_note(
            user=user,
            user_message="remember I like jazz",
            assistant_response="ok",
        )

    assert note is not None
    assert factory.call_args.args == ("memory", "background")
    check = factory.call_args.kwargs["check"]
    assert check('```json\n{"remember": false}\n```') is True
    assert check("this is not json") is False


@pytest.mark.django_db
def test_message_without_memory_intent_skips_the_model_call(user, django_assert_num_queries):
    """A volunteered fact cannot be saved (the prompt rejects it): no call, no log, no query."""
    with mock.patch("services.memory.extractor.create_llm_router") as factory:
        with django_assert_num_queries(0):
            note = maybe_extract_note(
                user=user,
                user_message="I love jazz, by the way.",
                assistant_response="Cool, what's your favorite album?",
            )

    assert note is None
    factory.assert_not_called()
    assert not MemoryExtractionLog.objects.filter(user=user).exists()


@pytest.mark.django_db
def test_sample_turns_skip_the_model_call_unless_they_may_ask_to_remember(user):
    """Over the made-up sample, the model is called for every ask and few other turns."""
    from .turn_samples import ASK_TO_REMEMBER, EVERYDAY_TURNS

    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response('{"remember": false}')

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        for message in ASK_TO_REMEMBER:
            maybe_extract_note(user=user, user_message=message, assistant_response="ok")
        asks_called = fake_router.generate.call_count
        for message in EVERYDAY_TURNS:
            maybe_extract_note(user=user, user_message=message, assistant_response="ok")
        everyday_called = fake_router.generate.call_count - asks_called

    assert asks_called == len(ASK_TO_REMEMBER)
    assert everyday_called == 8  # of 58: the eight that hold a trigger word
    # A log row only for a turn the extractor ran on.
    assert MemoryExtractionLog.objects.filter(user=user).count() == asks_called + everyday_called


@pytest.mark.django_db
def test_a_learner_with_another_native_language_is_not_filtered(user):
    """An ask in the learner's own language (here Spanish) still reaches the extractor."""
    user.native_language = "es"
    user.save()
    fake_router = mock.Mock()
    fake_router.generate.return_value = _llm_response(
        '{"remember": true, "content": "User has the exam on June 15", "category": "goal"}'
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="Recuerda que mi examen es el 15 de junio",
            assistant_response="Entendido.",
        )

    assert note is not None
    fake_router.generate.assert_called_once()

"""Tests for video lesson task helpers."""

import json
from unittest.mock import MagicMock, patch

import pytest
from celery.exceptions import Retry

from apps.content import tasks
from apps.content.models import (
    Lesson,
    Question,
    Topic,
    VideoExpression,
    VideoLesson,
    VideoVocabulary,
)
from apps.content.tasks import _extract_youtube_id
from services.llm.errors import ProviderFailed
from services.llm.pool import PoolExhausted


class TestExtractYoutubeId:
    def test_standard_watch_url(self):
        assert _extract_youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_short_url(self):
        assert _extract_youtube_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_embed_url(self):
        assert _extract_youtube_id("https://www.youtube.com/embed/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_shorts_url(self):
        assert _extract_youtube_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_url_with_extra_params(self):
        assert (
            _extract_youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")
            == "dQw4w9WgXcQ"
        )

    def test_invalid_url_returns_none(self):
        assert _extract_youtube_id("https://vimeo.com/123456") is None

    def test_empty_string_returns_none(self):
        assert _extract_youtube_id("") is None


class TestExtractContent:
    """The transcript reply is read with services.llm.json_reply (#86)."""

    def _extract(self, reply):
        from apps.content.tasks import _extract_content_from_transcript

        with patch("apps.content.tasks._call_llm", return_value=reply):
            return _extract_content_from_transcript("Bonjour.", "Lesson", "fr")

    def test_plain_and_fenced_json(self):
        assert self._extract('{"key": "value"}') == {"key": "value"}
        assert self._extract('```json\n{"key": "value"}\n```') == {"key": "value"}
        assert self._extract('```\n{"key": "value"}\n```') == {"key": "value"}

    def test_a_list_or_invalid_json_raises(self):
        with pytest.raises(tasks.PermanentVideoError):
            self._extract("[1, 2, 3]")
        with pytest.raises(tasks.PermanentVideoError):
            self._extract("not valid json")


class TestCallLlm:
    def test_transcript_extraction_asks_for_writing_background_with_a_json_check(self):
        from apps.content.tasks import _call_llm

        with patch("services.llm.factory.create_llm_router") as factory:
            factory.return_value.generate.return_value = MagicMock(content="{}")
            _call_llm("prompt")

        assert factory.call_args.args == ("writing", "background")
        check = factory.call_args.kwargs["check"]
        assert check('```json\n{"vocabulary": []}\n```') is True
        assert check("not valid json") is False
        # The task reads keys of an object: a list or a number is no answer (#86).
        assert check("[1, 2, 3]") is False
        assert check('Voici: {"vocabulary": []}') is True
        assert factory.return_value.generate.call_args.kwargs["json"] is True


# --- process_video_lesson end to end (#97): no YouTube, no AI ---------------

SECRET_TRANSCRIPT = "SECRET-TRANSCRIPT-TEXT"
SECRET_REPLY = "SECRET-MODEL-REPLY"


def _video(language="fr", url="https://www.youtube.com/watch?v=abcdefghijk"):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="video", title="Video", order=1, difficulty=1, language=language
    )
    return VideoLesson.objects.create(lesson=lesson, youtube_url=url, language=language)


def _reply(tag="a", questions=2):
    return json.dumps(
        {
            "vocabulary": [
                {"french": f"mot{tag}", "english": f"word{tag}", "example_sentence": "ex"}
            ],
            "expressions": [{"expression_fr": f"expr{tag}", "expression_en": f"idiom{tag}"}],
            "questions": [
                {
                    "type": "mcq",
                    "prompt": f"Q{tag}{i}",
                    "correct_answer": "yes",
                    "wrong_answers": ["no"],
                    "explanation": "",
                }
                for i in range(questions)
            ],
        }
    )


def _run(video, *, transcript=("text", ""), reply=None, fetch_exc=None, llm_exc=None, retries=0):
    fetch = patch.object(
        tasks,
        "_fetch_transcript",
        side_effect=fetch_exc,
        return_value=transcript,
    )
    llm = patch.object(
        tasks,
        "_call_llm",
        side_effect=llm_exc,
        return_value=reply if reply is not None else _reply(),
    )
    with fetch as f, llm as m:
        result = tasks.process_video_lesson.apply(args=[video.id], retries=retries, throw=False)
    video.refresh_from_db()
    return result, f, m


@pytest.mark.django_db
class TestLanguage:
    def test_french_lesson_end_to_end(self):
        video = _video("fr")
        _, fetch, llm = _run(video, transcript=("Bonjour le monde", "Hello world"))

        assert video.status == "ready"
        assert video.error_message == ""
        assert fetch.call_args.args == ("abcdefghijk", "fr")
        assert video.transcript_fr == "Bonjour le monde"
        assert video.transcript_en == "Hello world"
        prompt = llm.call_args.args[0]
        assert "French video transcript" in prompt
        questions = Question.objects.filter(lesson=video.lesson)
        assert questions.count() == 2
        assert set(questions.values_list("language", flat=True)) == {"fr"}
        assert set(questions.values_list("source", "prompt")) == {
            ("video", "Qa0"),
            ("video", "Qa1"),
        }
        assert VideoVocabulary.objects.filter(video_lesson=video).count() == 1
        assert VideoExpression.objects.filter(video_lesson=video).count() == 1

    def test_english_lesson_end_to_end(self):
        video = _video("en")
        reply = json.dumps(
            {
                "vocabulary": [{"french": "le mot", "english": "word"}],
                "expressions": [{"expression_fr": "le truc", "expression_en": "the thing"}],
                "questions": [],
            }
        )
        _, fetch, llm = _run(video, transcript=("Hello world", "Bonjour le monde"), reply=reply)

        assert video.status == "ready"
        assert fetch.call_args.args == ("abcdefghijk", "en")
        assert video.transcript_en == "Hello world"
        assert video.transcript_fr == "Bonjour le monde"
        prompt = llm.call_args.args[0]
        assert "English video transcript" in prompt
        assert '"english": "the word"' in prompt
        assert '"french": "le mot"' in prompt
        assert '"expression_en": "to have trouble with"' in prompt
        assert "French video transcript" not in prompt
        questions = Question.objects.filter(lesson=video.lesson)
        assert set(questions.values_list("language", flat=True)) <= {"en"}
        # Each field holds its own language, as the frontend reads them by name.
        entry = VideoVocabulary.objects.get(video_lesson=video)
        assert (entry.english, entry.french) == ("word", "le mot")
        assert VideoExpression.objects.get(video_lesson=video).expression_en == "the thing"

    def test_system_prompt_follows_the_language(self):
        with patch("services.llm.factory.create_llm_router") as factory:
            factory.return_value.generate.return_value = MagicMock(content="{}")
            tasks._call_llm("p", "en")
            tasks._call_llm("p", "fr")
        en, fr = (c.kwargs["system_prompt"] for c in factory.return_value.generate.call_args_list)
        assert "English" in en and "French" not in en
        assert "French" in fr

    def test_the_lessons_language_wins_over_a_stale_video_language(self):
        video = _video("en")
        VideoLesson.objects.filter(pk=video.pk).update(language="fr")
        video.refresh_from_db()
        _run(video, transcript=("Hello", ""))
        assert video.status == "ready"
        assert video.language == "en"
        assert Question.objects.get(lesson=video.lesson, prompt="Qa0").language == "en"


@pytest.mark.django_db
class TestAtomicWrites:
    def test_rerun_replaces_the_previous_generated_content(self):
        video = _video("fr")
        other = Question.objects.create(
            lesson=video.lesson,
            type="mcq",
            prompt="Hand written",
            correct_answer="x",
            difficulty=1,
            language="fr",
        )
        _run(video, reply=_reply("a", questions=3))
        _run(video, reply=_reply("b", questions=2))

        prompts = set(Question.objects.filter(lesson=video.lesson).values_list("prompt", flat=True))
        assert prompts == {"Hand written", "Qb0", "Qb1"}
        assert other.pk in Question.objects.values_list("pk", flat=True)
        assert list(video.vocabulary.values_list("french", flat=True)) == ["motb"]
        assert list(video.expressions.values_list("expression_fr", flat=True)) == ["exprb"]

    def test_a_failure_mid_write_rolls_everything_back(self):
        video = _video("fr")
        _run(video, reply=_reply("a", questions=2))
        before = set(Question.objects.filter(lesson=video.lesson).values_list("pk", flat=True))

        with patch.object(
            Question.objects, "bulk_create", side_effect=RuntimeError("disk on fire")
        ):
            _run(video, reply=_reply("b", questions=2))

        assert video.status == "failed"
        assert video.error_message == "internal_error"
        assert (
            set(Question.objects.filter(lesson=video.lesson).values_list("pk", flat=True)) == before
        )
        assert list(video.vocabulary.values_list("french", flat=True)) == ["mota"]
        assert list(video.expressions.values_list("expression_fr", flat=True)) == ["expra"]

    def test_an_unknown_question_type_falls_back_to_mcq(self):
        video = _video("fr")
        reply = json.dumps({"questions": [{"type": "weird", "prompt": "Q", "correct_answer": "a"}]})
        _run(video, reply=reply)
        assert Question.objects.get(lesson=video.lesson).type == "mcq"


@pytest.mark.django_db
class TestErrorClassification:
    @pytest.mark.parametrize(
        "code",
        ["no_captions", "captions_disabled", "video_unavailable"],
    )
    def test_permanent_fetch_errors_fail_at_once_without_retry(self, code):
        video = _video("fr")
        with patch.object(tasks.process_video_lesson, "retry") as retry:
            _, fetch, llm = _run(video, fetch_exc=tasks.PermanentVideoError(code))
        assert video.status == "failed"
        assert video.error_message == code
        assert fetch.call_count == 1
        retry.assert_not_called()
        llm.assert_not_called()

    def test_a_bad_url_is_permanent(self):
        video = _video("fr", url="https://vimeo.com/1")
        with patch.object(tasks.process_video_lesson, "retry") as retry:
            _run(video)
        assert (video.status, video.error_message) == ("failed", "bad_url")
        retry.assert_not_called()

    def test_a_malformed_reply_is_permanent(self):
        video = _video("fr")
        with patch.object(tasks.process_video_lesson, "retry") as retry:
            _run(video, reply=f"{SECRET_REPLY} not json")
        assert (video.status, video.error_message) == ("failed", "bad_reply")
        retry.assert_not_called()
        assert not Question.objects.filter(lesson=video.lesson).exists()

    @pytest.mark.parametrize(
        "exc",
        [PoolExhausted("writing"), ProviderFailed("HTTP 503 SECRET-PROVIDER-TEXT")],
    )
    def test_ai_errors_are_transient_and_retry_with_backoff(self, exc):
        video = _video("fr")
        with patch.object(tasks.process_video_lesson, "retry", side_effect=Retry()) as retry:
            result, _, _ = _run(video, llm_exc=exc)
        assert retry.call_args.kwargs["countdown"] == 60
        assert retry.call_args.kwargs["exc"] is not None
        # Still processing while a retry is pending, not flipping to failed.
        assert video.status == "processing"
        assert result.state == "RETRY"

    def test_a_network_error_is_transient(self):
        video = _video("fr")
        with patch.object(tasks.process_video_lesson, "retry", side_effect=Retry()) as retry:
            _run(video, fetch_exc=tasks.TransientVideoError("fetch_failed"))
        retry.assert_called_once()
        assert video.status == "processing"

    def test_backoff_grows_and_retries_are_bounded(self):
        video = _video("fr")
        assert tasks.process_video_lesson.max_retries == 3
        assert [tasks._backoff(n) for n in range(3)] == [60, 120, 240]

        # Retries used up: failed with a fixed code, no further retry.
        with patch.object(tasks.process_video_lesson, "retry") as retry:
            _run(video, llm_exc=PoolExhausted("writing"), retries=3)
        retry.assert_not_called()
        assert (video.status, video.error_message) == ("failed", "ai_unavailable")

    def test_retries_then_succeeds(self):
        """A blip leaves it processing; the retry (a second run) ends ready."""
        video = _video("fr")
        with patch.object(tasks.process_video_lesson, "retry", side_effect=Retry()):
            first, _, _ = _run(video, llm_exc=PoolExhausted("writing"))
        assert (first.state, video.status) == ("RETRY", "processing")
        _run(video, retries=1)
        assert video.status == "ready"
        assert Question.objects.filter(lesson=video.lesson).count() == 2

    def test_no_transcript_or_reply_text_reaches_logs_or_status(self, caplog):
        video = _video("fr")
        caplog.set_level("DEBUG")
        _run(
            video,
            transcript=(SECRET_TRANSCRIPT, ""),
            reply=f"{SECRET_REPLY} not json",
        )
        with patch.object(tasks.process_video_lesson, "retry", side_effect=Retry()):
            _run(video, transcript=(SECRET_TRANSCRIPT, ""), llm_exc=ProviderFailed(SECRET_REPLY))
        assert SECRET_REPLY not in caplog.text
        assert SECRET_TRANSCRIPT not in caplog.text
        assert SECRET_REPLY not in video.error_message


class TestFetchTranscript:
    """The caption fetcher maps youtube_transcript_api errors to codes."""

    def _api(self, *, list_exc=None, languages=("fr",), fetch_exc=None, tracks=None):
        import youtube_transcript_api as yta

        class Seg:
            def __init__(self, text):
                self.text = text

        class T:
            def __init__(self, lang, generated=False):
                self.language_code = lang
                self.is_generated = generated

            def fetch(self):
                if fetch_exc:
                    raise fetch_exc
                kind = "auto" if self.is_generated else "manual"
                return [Seg(f"{kind}-{self.language_code}")]

        specs = tracks if tracks is not None else [(lang, False) for lang in languages]
        built = [T(lang, generated) for lang, generated in specs]

        class TList:
            def __iter__(self):
                return iter(built)

        api = MagicMock()
        if list_exc:
            api.list.side_effect = list_exc
        else:
            api.list.return_value = TList()
        return patch("youtube_transcript_api.YouTubeTranscriptApi", return_value=api)

    def test_each_language_reads_its_own_captions(self):
        with self._api(languages=("fr", "en")):
            assert tasks._fetch_transcript("abcdefghijk", "fr") == ("manual-fr", "manual-en")
            assert tasks._fetch_transcript("abcdefghijk", "en") == ("manual-en", "manual-fr")

    def test_regional_variants_match_and_manual_beats_generated(self):
        with self._api(tracks=[("en-GB", True), ("en-US", False), ("fr-CA", True)]):
            assert tasks._fetch_transcript("abcdefghijk", "en") == ("manual-en-US", "auto-fr-CA")
        with self._api(tracks=[("fr", True), ("de", False)]):
            assert tasks._fetch_transcript("abcdefghijk", "fr") == ("auto-fr", "")

    def test_age_restricted_unplayable_and_invalid_id_are_permanent(self):
        import youtube_transcript_api as yta

        cases = [
            (yta.AgeRestricted("v"), "video_unavailable"),
            (yta.VideoUnplayable("v", "reason", []), "video_unavailable"),
            (yta.InvalidVideoId("v"), "bad_url"),
        ]
        for exc, code in cases:
            with self._api(list_exc=exc):
                with pytest.raises(tasks.PermanentVideoError) as info:
                    tasks._fetch_transcript("abcdefghijk", "fr")
            assert info.value.code == code

    def test_no_captions_in_the_lessons_language_is_permanent(self):
        with self._api(languages=("fr",)):
            with pytest.raises(tasks.PermanentVideoError) as info:
                tasks._fetch_transcript("abcdefghijk", "en")
        assert info.value.code == "no_captions"

    def test_disabled_and_unavailable_are_permanent_and_others_transient(self):
        import youtube_transcript_api as yta

        cases = [
            (yta.TranscriptsDisabled("v"), tasks.PermanentVideoError, "captions_disabled"),
            (yta.VideoUnavailable("v"), tasks.PermanentVideoError, "video_unavailable"),
            (ConnectionError("down"), tasks.TransientVideoError, "fetch_failed"),
        ]
        for exc, kind, code in cases:
            with self._api(list_exc=exc):
                with pytest.raises(kind) as info:
                    tasks._fetch_transcript("abcdefghijk", "fr")
            assert info.value.code == code

    def test_a_failed_caption_download_is_transient(self):
        with self._api(fetch_exc=ConnectionError("reset")):
            with pytest.raises(tasks.TransientVideoError):
                tasks._fetch_transcript("abcdefghijk", "fr")

"""voice_video makes the voice of a lesson video; the Gemini client is always a fake."""

import json
import wave
from io import StringIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from django.core.management import CommandError, call_command
from google.genai import errors

from apps.media.management.commands import voice_video
from apps.media.models import AudioClip
from services.tts import video_voice
from services.tts.keys import GEMINI_VOICE

RATE = 24000
SCRIPT = {
    "slug": "essai",
    "scenes": [
        {"type": "example", "lines": ["Il pleuvait.", "Je lisais."]},
        {"type": "question", "lines": ["Et toi ?"], "answerLines": ["Je dormais."]},
    ],
}
LINES = ["Il pleuvait.", "Je lisais.", "Et toi ?", "Je dormais."]


def quota_error():
    message = "You exceeded your current quota.\n* Quota exceeded for metric: requests, limit: 3"
    return errors.ClientError(
        429,
        {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": message, "details": []}},
    )


class FakeModels:
    """Answers each call with its own length of sound, so recordings can be told apart."""

    def __init__(self):
        self.calls = []
        self.fail_on = None
        self.error = quota_error()
        self.samples = b"\x10\x00"

    def generate_content(self, **kwargs):
        text = kwargs["contents"][0].parts[0].text
        self.calls.append(kwargs)
        if text == self.fail_on:
            raise self.error
        samples = self.samples * (RATE + 240 * len(self.calls))
        blob = SimpleNamespace(data=samples, mime_type=f"audio/L16;codec=pcm;rate={RATE}")
        content = SimpleNamespace(parts=[SimpleNamespace(inline_data=blob)])
        return SimpleNamespace(candidates=[SimpleNamespace(content=content)])

    @property
    def texts(self):
        return [call["contents"][0].parts[0].text for call in self.calls]


@pytest.fixture
def video(tmp_path, monkeypatch):
    (tmp_path / "scripts").mkdir()
    monkeypatch.setattr(voice_video, "VIDEO_DIR", tmp_path)
    write_script(tmp_path, SCRIPT)
    return tmp_path


@pytest.fixture
def gemini(monkeypatch, settings):
    settings.GEMINI_API_KEY = "test-key"
    models = FakeModels()

    def client(**kwargs):
        models.client_options = kwargs
        return SimpleNamespace(models=models)

    monkeypatch.setattr(video_voice.genai, "Client", client)
    return models


def write_script(video, script):
    path = video / "scripts" / f"{script['slug']}.json"
    path.write_text(json.dumps(script), encoding="utf-8")


def with_line(text):
    """The script with another second line."""
    first, *rest = SCRIPT["scenes"]
    return {**SCRIPT, "scenes": [{**first, "lines": ["Il pleuvait.", text]}, *rest]}


def voice(video):
    return json.loads((video / "voice" / "essai" / "voice.json").read_text(encoding="utf-8"))


def run(*args):
    out = StringIO()
    call_command("voice_video", "essai", *args, stdout=out)
    return out.getvalue()


def test_the_first_run_makes_one_call_per_line_and_the_second_none(video, gemini):
    run()
    assert gemini.texts == LINES

    before = voice(video)
    run()
    assert gemini.texts == LINES
    assert voice(video) == before


def test_voice_json_lists_every_line_in_order_with_the_length_of_its_wav(video, gemini):
    run()
    lines = voice(video)["lines"]

    assert [line["text"] for line in lines] == LINES
    for line in lines:
        assert line["file"] == f"{line['key']}.wav"
        with wave.open(str(video / "voice" / "essai" / line["file"])) as wav:
            assert line["seconds"] == wav.getnframes() / wav.getframerate()
    assert len({line["seconds"] for line in lines}) == len(LINES)


def test_a_changed_line_makes_one_call(video, gemini):
    run()
    write_script(video, with_line("Tu lisais."))
    run()

    assert gemini.texts == [*LINES, "Tu lisais."]
    assert [line["text"] for line in voice(video)["lines"]][1] == "Tu lisais."


def test_the_same_words_twice_make_one_call(video, gemini):
    write_script(video, with_line("Il pleuvait."))
    run()

    assert gemini.texts.count("Il pleuvait.") == 1
    assert len(voice(video)["lines"]) == 4


@pytest.mark.parametrize(
    "change",
    [
        lambda settings, monkeypatch: setattr(settings, "GEMINI_TTS_MODEL", "another-model"),
        lambda settings, monkeypatch: monkeypatch.setattr(video_voice, "GEMINI_VOICE", "Kore"),
        lambda settings, monkeypatch: monkeypatch.setattr(video_voice, "STYLE", "whispered"),
    ],
    ids=["model", "voice", "style"],
)
def test_another_model_voice_or_style_makes_the_lines_again(
    video, gemini, settings, monkeypatch, change
):
    run()
    change(settings, monkeypatch)
    run()
    assert gemini.texts == LINES * 2


def test_retake_asks_again_for_that_line_only_and_replaces_its_recording(video, gemini):
    run()
    before = voice(video)["lines"]
    run("--retake", "3")
    after = voice(video)["lines"]

    assert gemini.texts == [*LINES, "Et toi ?"]
    assert after[2]["seconds"] != before[2]["seconds"]
    assert [after[i] for i in (0, 1, 3)] == [before[i] for i in (0, 1, 3)]


@pytest.mark.parametrize("number", ["0", "5", "-1"])
def test_retake_refuses_a_line_that_does_not_exist(video, gemini, number):
    with pytest.raises(CommandError, match="4 lines"):
        run(f"--retake={number}")
    assert gemini.calls == []


def test_a_failure_stops_keeps_the_lines_made_and_the_next_run_goes_on(video, gemini):
    gemini.fail_on = "Et toi ?"
    with pytest.raises(CommandError, match=r'line 3 \("Et toi \?"\).*429'):
        run()
    assert gemini.texts == LINES[:3]
    assert len(list((video / "voice" / "essai").glob("*.wav"))) == 2
    assert not (video / "voice" / "essai" / "voice.json").exists()

    gemini.fail_on = None
    gemini.calls.clear()
    run()
    assert gemini.texts == LINES[2:]
    assert len(voice(video)["lines"]) == 4


def test_a_failed_retake_keeps_the_old_recording(video, gemini):
    run()
    before = voice(video)
    old = (video / "voice" / "essai" / before["lines"][2]["file"]).read_bytes()
    gemini.fail_on = "Et toi ?"
    with pytest.raises(CommandError):
        run("--retake", "3")

    assert voice(video) == before
    assert (video / "voice" / "essai" / before["lines"][2]["file"]).read_bytes() == old


def test_a_reply_without_sound_is_a_failure(video, gemini, monkeypatch):
    monkeypatch.setattr(gemini, "generate_content", lambda **kwargs: SimpleNamespace(candidates=[]))
    with pytest.raises(CommandError, match="line 1 .*no audio"):
        run()
    assert not list((video / "voice" / "essai").glob("*.wav"))


@pytest.mark.parametrize("samples", [b"", b"\x00\x00"], ids=["no samples", "only zeros"])
def test_a_silent_recording_is_a_failure_and_is_not_kept(video, gemini, samples):
    gemini.samples = samples
    with pytest.raises(CommandError, match="line 1 .*(silent|no audio)"):
        run()
    assert not list((video / "voice" / "essai").iterdir())


def test_a_silent_retake_keeps_the_old_recording(video, gemini):
    run()
    path = video / "voice" / "essai" / voice(video)["lines"][0]["file"]
    old = path.read_bytes()
    gemini.samples = b"\x00\x00"
    with pytest.raises(CommandError):
        run("--retake", "1")
    assert path.read_bytes() == old


def test_the_limit_of_gemini_is_waited_for(video, gemini):
    """The free plan takes three requests a minute."""
    run()
    retry = gemini.client_options["http_options"].retry_options

    assert retry.http_status_codes == [429]
    assert retry.attempts == 3
    assert retry.initial_delay == 30
    # Both waits together go past the minute the limit counts.
    assert retry.initial_delay * (1 + retry.exp_base) > 60


def test_the_limit_reached_is_said_shortly(video, gemini):
    gemini.fail_on = "Il pleuvait."
    with pytest.raises(CommandError) as failure:
        run()
    message = str(failure.value)

    assert "429 RESOURCE_EXHAUSTED: You exceeded your current quota." in message
    assert "Wait a minute" in message and "today's limit is used up" in message
    assert "metric" not in message and "{" not in message


def test_another_error_of_gemini_is_said_without_the_advice_for_the_limit(video, gemini):
    gemini.fail_on = "Il pleuvait."
    gemini.error = errors.ClientError(
        400, {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "Bad voice\nmore"}}
    )
    with pytest.raises(CommandError, match="400 INVALID_ARGUMENT: Bad voice") as failure:
        run()
    assert "minute" not in str(failure.value) and "more" not in str(failure.value)


def test_the_pauses_are_announced_once(video, gemini):
    out = run()
    assert out.count("pauses of") == 1
    assert out.index("pauses of") < out.index("Il pleuvait.")


def test_after_a_retake_that_worked_the_advice_is_to_go_on_without_it(video, gemini):
    run()
    write_script(
        video, {**SCRIPT, "scenes": [*SCRIPT["scenes"], {"type": "outro", "lines": ["Fin."]}]}
    )
    gemini.fail_on = "Fin."
    with pytest.raises(CommandError, match="again without --retake"):
        run("--retake", "1")


@pytest.mark.parametrize("failing", ["Il pleuvait.", "Je lisais."])
def test_before_the_retake_has_worked_the_advice_keeps_it(video, gemini, failing):
    gemini.fail_on = failing
    with pytest.raises(CommandError, match="same command again") as failure:
        run("--retake", "2")
    assert "without" not in str(failure.value)


def test_the_other_voice_is_never_used(video, gemini, monkeypatch):
    def never(*args, **kwargs):
        raise AssertionError("gTTS was called")

    monkeypatch.setattr("services.tts.gtts_provider.gTTS", never)
    gemini.fail_on = "Il pleuvait."
    with pytest.raises(CommandError):
        run()


def test_the_request_asks_for_calm_french_and_says_only_the_line(video, gemini, settings):
    """Gemini 3.8 reads the text word for word: the instruction must not be in it."""
    run()
    call = gemini.calls[0]
    part = call["contents"][0].parts[0]
    speech = call["config"].speech_config

    assert part.text == "Il pleuvait."
    assert part.speech_metadata.style == video_voice.STYLE
    for word in ("French", "France", "calm", "teacher"):
        assert word in video_voice.STYLE
    assert speech.language_code == "fr-FR"
    assert speech.voice_config.prebuilt_voice_config.voice_name == GEMINI_VOICE
    assert call["config"].response_modalities == ["AUDIO"]
    assert call["model"] == settings.GEMINI_TTS_MODEL


@pytest.mark.django_db
def test_the_app_audio_is_untouched(video, gemini, settings, tmp_path_factory):
    media = tmp_path_factory.mktemp("media")
    settings.MEDIA_ROOT = str(media)
    run()

    assert list(media.iterdir()) == []
    assert AudioClip.objects.count() == 0


def test_the_output_gives_each_number_length_and_text(video, gemini):
    out = run()
    assert "1  made" in out and "Il pleuvait." in out
    assert "1  kept" in run()


def test_an_unknown_video_or_a_missing_key_is_an_error(video, gemini, settings):
    with pytest.raises(CommandError, match='no script "autre"'):
        call_command("voice_video", "autre")
    with pytest.raises(CommandError, match="no script"):
        call_command("voice_video", "../scripts/essai")

    settings.GEMINI_API_KEY = ""
    with pytest.raises(CommandError, match="GEMINI_API_KEY"):
        run()
    assert gemini.calls == []


def test_no_key_is_needed_when_every_line_is_made(video, gemini, settings):
    run()
    settings.GEMINI_API_KEY = ""
    run()
    assert gemini.texts == LINES


def test_the_command_writes_into_the_video_folder_of_the_repo():
    repo = Path(__file__).resolve().parents[4]
    assert voice_video.VIDEO_DIR == repo / "video"

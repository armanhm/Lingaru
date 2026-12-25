"""voice_video makes the voice of a lesson video; Gemini and Groq are always fakes."""

import array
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
from services.stt.base import HeardWord
from services.tts import video_voice
from services.tts.keys import GEMINI_VOICE
from services.tts.take import PAUSE

RATE = 24000
SCRIPT = {
    "slug": "essai",
    "scenes": [
        {"type": "example", "lines": ["Il pleuvait.", "Je lisais."]},
        {"type": "question", "lines": ["Et toi ?"], "answerLines": ["Je dormais."]},
    ],
}
LINES = ["Il pleuvait.", "Je lisais.", "Et toi ?", "Je dormais."]


TAKE = f"\n\n{PAUSE}\n\n".join(LINES)


def quota_error(limit=None, delay=None):
    message = "You exceeded your current quota.\n* Quota exceeded for metric: requests, limit: 3"
    details = []
    if limit:
        quota = f"GenerateRequestsPer{limit}PerProjectPerModel-FreeTier"
        details.append({"@type": "google.rpc.QuotaFailure", "violations": [{"quotaId": quota}]})
    if delay:
        details.append({"@type": "google.rpc.RetryInfo", "retryDelay": delay})
    error = {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": message, "details": details}
    return errors.ClientError(429, {"error": error})


class FakeModels:
    """Reads the words of a text one by one, and rests at each pause tag.

    Each call speaks a little more slowly, so recordings can be told apart.
    """

    def __init__(self):
        self.calls = []
        self.errors = []
        self.samples = b"\xa0\x0f\x60\xf0"
        self.said = []

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if self.errors:
            raise self.errors.pop(0)
        sound, self.said = b"", []
        for line in self.texts[-1].split(PAUSE):
            if sound:
                sound += b"\x00\x00" * (RATE // 2)
            for word in line.split():
                start = len(sound) / 2 / RATE
                sound += self.samples * (RATE // 8 + 240 * len(self.calls))
                if any(letter.isalnum() for letter in word):
                    self.said.append(HeardWord(word, start, len(sound) / 2 / RATE))
        blob = SimpleNamespace(data=sound, mime_type=f"audio/L16;codec=pcm;rate={RATE}")
        content = SimpleNamespace(parts=[SimpleNamespace(inline_data=blob)])
        return SimpleNamespace(candidates=[SimpleNamespace(content=content)])

    @property
    def texts(self):
        return [call["contents"][0].parts[0].text for call in self.calls]


class FakeGroq:
    """Hears what the fake Gemini said, unless a test makes it hear something else."""

    def __init__(self, models):
        self.models = models
        self.takes = 0
        self.error = None
        self.mishears = {}

    def hear_words(self, audio_file, language):
        assert language == "fr" and audio_file.name.endswith(".wav")
        self.takes += 1
        if self.error:
            raise self.error
        heard = []
        for word in self.models.said:
            text = self.mishears.get(word.text, word.text)
            if text:
                heard.append(HeardWord(text, word.start, word.end))
        return heard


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


@pytest.fixture(autouse=True)
def groq(gemini, monkeypatch, settings):
    settings.GROQ_API_KEY = "test-key"
    fake = FakeGroq(gemini)
    monkeypatch.setattr(video_voice, "GroqWhisperProvider", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def waits(monkeypatch):
    waited = []
    monkeypatch.setattr(video_voice.time, "sleep", waited.append)
    return waited


def write_script(video, script):
    path = video / "scripts" / f"{script['slug']}.json"
    path.write_text(json.dumps(script), encoding="utf-8")


def with_line(text):
    """The script with another second line."""
    first, *rest = SCRIPT["scenes"]
    return {**SCRIPT, "scenes": [{**first, "lines": ["Il pleuvait.", text]}, *rest]}


def voice(video):
    return json.loads((video / "voice" / "essai" / "voice.json").read_text(encoding="utf-8"))


def folder(video):
    return video / "voice" / "essai"


def recordings(video):
    """The WAV of each line made, without the takes."""
    return {p.name: p.read_bytes() for p in folder(video).glob("*.wav") if "take" not in p.name}


def loud_seconds(path):
    with wave.open(str(path)) as wav:
        samples = array.array("h", wav.readframes(wav.getnframes()))
    return sum(abs(sample) > 100 for sample in samples) / RATE


def run(*args):
    out = StringIO()
    call_command("voice_video", "essai", *args, stdout=out)
    return out.getvalue()


def test_the_first_run_makes_one_request_and_the_second_none(video, gemini, groq):
    run()
    assert gemini.texts == [TAKE]

    before = voice(video)
    run()
    assert gemini.texts == [TAKE] and groq.takes == 1
    assert voice(video) == before


def test_every_line_gets_its_own_words(video, gemini):
    run()
    lengths = [loud_seconds(folder(video) / line["file"]) for line in voice(video)["lines"]]
    # A word is 0.27 s in the first call; "Et toi ?" has a third sound, its question mark.
    assert lengths == pytest.approx([0.54, 0.54, 0.81, 0.54], abs=0.02)


def test_voice_json_lists_every_line_in_order_with_the_length_of_its_wav(video, gemini):
    run()
    lines = voice(video)["lines"]

    assert [line["text"] for line in lines] == LINES
    for line in lines:
        assert line["file"] == f"{line['key']}.wav"
        with wave.open(str(video / "voice" / "essai" / line["file"])) as wav:
            assert line["seconds"] == wav.getnframes() / wav.getframerate()


def test_only_the_missing_lines_go_into_a_take(video, gemini):
    run()
    before = recordings(video)
    script = with_line("Tu lisais.")
    script["scenes"].append({"type": "outro", "lines": ["Au revoir."]})
    write_script(video, script)
    run()

    assert gemini.texts == [TAKE, f"Tu lisais.\n\n{PAUSE}\n\nAu revoir."]
    texts = [line["text"] for line in voice(video)["lines"]]
    assert texts == ["Il pleuvait.", "Tu lisais.", "Et toi ?", "Je dormais.", "Au revoir."]
    assert before.items() <= recordings(video).items()


def test_one_missing_line_is_asked_for_alone_and_needs_no_cut(video, gemini, groq):
    run()
    write_script(video, with_line("Tu lisais."))
    run()
    assert gemini.texts == [TAKE, "Tu lisais."]
    assert groq.takes == 1


def test_the_same_words_twice_are_said_once(video, gemini):
    write_script(video, with_line("Il pleuvait."))
    run()
    assert gemini.texts[0].count("Il pleuvait.") == 1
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
    assert gemini.texts == [TAKE] * 2


def test_retake_asks_again_for_that_line_only_and_replaces_its_recording(video, gemini):
    run()
    before = voice(video)["lines"]
    run("--retake", "3")
    after = voice(video)["lines"]

    assert gemini.texts == [TAKE, "Et toi ?"]
    assert after[2]["seconds"] != before[2]["seconds"]
    assert [after[i] for i in (0, 1, 3)] == [before[i] for i in (0, 1, 3)]


@pytest.mark.parametrize("number", ["0", "5", "-1"])
def test_retake_refuses_a_line_that_does_not_exist(video, gemini, number):
    with pytest.raises(CommandError, match="4 lines"):
        run(f"--retake={number}")
    assert gemini.calls == []


def test_all_makes_every_line_again_in_one_take(video, gemini):
    run()
    before = recordings(video)
    out = run("--all")
    after = recordings(video)

    assert gemini.texts == [TAKE, TAKE]
    assert before.keys() == after.keys()
    assert all(before[name] != after[name] for name in before)
    assert out.count("made") == 4


def test_all_and_retake_do_not_go_together(video, gemini):
    with pytest.raises(CommandError, match="not allowed with"):
        run("--all", "--retake=1")


def test_the_number_of_requests_is_said_first(video, gemini):
    assert run().startswith("Requests to Gemini: 1, for 4 lines.")
    assert run().startswith("Requests to Gemini: 0.")
    write_script(video, with_line("Tu lisais."))
    assert run("--retake", "1").startswith("Requests to Gemini: 2, for 2 lines.")


def test_a_failed_request_keeps_everything_and_the_next_run_goes_on(video, gemini):
    run()
    before, listed = recordings(video), voice(video)
    write_script(video, with_line("Tu lisais."))
    gemini.errors = [quota_error("Day")]
    with pytest.raises(CommandError):
        run()
    assert recordings(video) == before and voice(video) == listed

    run()
    assert len(voice(video)["lines"]) == 4


@pytest.mark.parametrize("which", ["--retake=3", "--all"])
def test_a_failed_new_take_keeps_the_old_recordings(video, gemini, which):
    run()
    before, listed = recordings(video), voice(video)
    gemini.errors = [quota_error("Day")]
    with pytest.raises(CommandError):
        run(which)
    assert recordings(video) == before and voice(video) == listed


def test_a_reply_without_sound_is_a_failure(video, gemini, monkeypatch):
    monkeypatch.setattr(gemini, "generate_content", lambda **kwargs: SimpleNamespace(candidates=[]))
    with pytest.raises(CommandError, match="no audio"):
        run()
    assert not list(folder(video).iterdir())


@pytest.mark.parametrize("samples", [b"", b"\x00\x00"], ids=["no samples", "only zeros"])
def test_a_silent_recording_is_a_failure_and_is_not_kept(video, gemini, samples):
    gemini.samples = samples
    with pytest.raises(CommandError, match="silent|no audio"):
        run()
    assert not list(folder(video).iterdir())


def test_a_silent_retake_keeps_the_old_recording(video, gemini):
    run()
    before = recordings(video)
    gemini.samples = b"\x00\x00"
    with pytest.raises(CommandError):
        run("--retake", "1")
    assert recordings(video) == before


# --- Cutting a take ----------------------------------------------------------------------


def test_a_line_that_was_not_said_stops_the_command_and_the_others_are_kept(video, gemini, groq):
    groq.mishears = {"Et": "", "toi": ""}
    with pytest.raises(CommandError) as failure:
        run()
    message = str(failure.value)
    assert 'Line 3 ("Et toi ?")' in message and "was not heard" in message
    assert "Line 2" not in message and "in 1 request" in message
    assert len(recordings(video)) == 3
    assert not (folder(video) / "voice.json").exists()

    groq.mishears = {}
    run()
    assert gemini.texts == [TAKE, "Et toi ?"]
    assert len(voice(video)["lines"]) == 4


def test_a_word_that_is_not_in_the_script_stops_the_command(video, gemini, groq):
    groq.mishears = {"lisais.": "lisais bien"}
    with pytest.raises(CommandError, match=r'Line 2 \("Je lisais."\): "bien" was heard'):
        run()


def test_a_word_heard_wrongly_is_kept_with_a_line_to_listen_to(video, gemini, groq):
    groq.mishears = {"dormais.": "dormirais."}
    out = run()
    assert 'Listen to line 4: "dormirais" was heard for "dormais".' in out
    assert len(voice(video)["lines"]) == 4


def test_a_take_of_no_use_is_not_asked_for_again_without_all(video, gemini, groq):
    groq.mishears = dict.fromkeys(["Il", "pleuvait.", "Je", "lisais.", "Et", "toi", "dormais."], "")
    for _ in range(2):
        with pytest.raises(CommandError, match="--all"):
            run()
    assert len(gemini.calls) == 1

    groq.mishears = {}
    run("--all")
    assert len(gemini.calls) == 2 and len(voice(video)["lines"]) == 4


def test_with_all_a_line_that_cannot_be_cut_keeps_its_old_recording(video, gemini, groq):
    run()
    before = recordings(video)
    groq.mishears = {"lisais.": ""}
    with pytest.raises(CommandError, match=r"Still the old recording: 2\..*--retake N"):
        run("--all")
    after = recordings(video)
    kept = voice(video)["lines"][1]["file"]
    assert [name for name in before if before[name] == after[name]] == [kept]


def no_key(groq, settings):
    settings.GROQ_API_KEY = ""


def no_answer(groq, settings):
    groq.error = RuntimeError("Connection error.")


@pytest.mark.parametrize("which", [[], ["--all"]])
@pytest.mark.parametrize("broken,reason", [(no_key, "GROQ_API_KEY"), (no_answer, "Connection")])
def test_without_groq_the_take_is_kept_and_cut_later(
    video, gemini, groq, settings, broken, reason, which
):
    broken(groq, settings)
    with pytest.raises(CommandError, match=f"kept.*{reason}.*same command again"):
        run(*which)
    assert len(list(folder(video).glob("take-*.wav"))) == 1 and not recordings(video)

    settings.GROQ_API_KEY, groq.error = "test-key", None
    out = run(*which)
    assert out.startswith("Requests to Gemini: 0. The take of these 4 lines is on disk.")
    assert len(gemini.calls) == 1 and len(voice(video)["lines"]) == 4


def test_a_take_is_cut_again_without_any_request(video, gemini, groq):
    run()
    before = recordings(video)
    for name in before:
        (folder(video) / name).unlink()
    run()
    assert len(gemini.calls) == 1 and groq.takes == 1
    assert recordings(video) == before


# --- The limits of Gemini ----------------------------------------------------------------


def test_the_limit_of_a_minute_is_waited_for(video, gemini, waits):
    gemini.errors = [quota_error("Minute"), quota_error("Minute", delay="41.5s")]
    out = run()
    assert waits == [30, 60] and out.count("waiting") == 2
    assert len(gemini.calls) == 3 and len(voice(video)["lines"]) == 4


def test_a_longer_wait_that_the_reply_names_is_used(video, gemini, waits):
    gemini.errors = [quota_error("Minute", delay="52s")]
    run()
    assert waits == [52]


def test_after_two_waits_the_command_stops(video, gemini, waits):
    gemini.errors = [quota_error("Minute")] * 3
    with pytest.raises(CommandError) as failure:
        run()
    message = str(failure.value)
    assert len(gemini.calls) == 3 and len(waits) == 2
    assert "429 RESOURCE_EXHAUSTED: You exceeded your current quota." in message
    assert "a few minutes" in message
    assert "metric" not in message and "{" not in message


@pytest.mark.parametrize(
    "delay,hours", [("18000s", "5 h"), ("34s", r"\d+ h"), (None, r"\d+ h")]
)
def test_the_limit_of_a_day_is_not_tried_again(video, gemini, waits, delay, hours):
    gemini.errors = [quota_error("Day", delay)]
    with pytest.raises(CommandError, match=f"today's requests.*in about {hours}$"):
        run()
    assert len(gemini.calls) == 1 and waits == []


def test_the_sdk_does_not_try_again_by_itself(video, gemini):
    run()
    assert gemini.client_options["http_options"].retry_options is None


def test_another_error_of_gemini_is_not_tried_again(video, gemini, waits):
    error = {"code": 400, "status": "INVALID_ARGUMENT", "message": "Bad voice\nmore"}
    gemini.errors = [errors.ClientError(400, {"error": error})]
    with pytest.raises(CommandError, match="400 INVALID_ARGUMENT: Bad voice") as failure:
        run()
    assert "minute" not in str(failure.value) and "more" not in str(failure.value)
    assert len(gemini.calls) == 1 and waits == []


def test_the_other_voice_is_never_used(video, gemini, monkeypatch):
    def never(*args, **kwargs):
        raise AssertionError("gTTS was called")

    monkeypatch.setattr("services.tts.gtts_provider.gTTS", never)
    gemini.errors = [quota_error("Day")]
    with pytest.raises(CommandError):
        run()


def test_the_request_asks_for_calm_french_and_says_only_the_lines(video, gemini, settings):
    """Gemini 3.8 reads the text word for word: the instruction must not be in it."""
    run()
    call = gemini.calls[0]
    part = call["contents"][0].parts[0]
    speech = call["config"].speech_config

    assert part.text.replace(PAUSE, "").split("\n\n") == [
        "Il pleuvait.", "", "Je lisais.", "", "Et toi ?", "", "Je dormais."
    ]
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
    settings.GEMINI_API_KEY = settings.GROQ_API_KEY = ""
    run()
    assert gemini.texts == [TAKE]


def test_the_command_writes_into_the_video_folder_of_the_repo():
    repo = Path(__file__).resolve().parents[4]
    assert voice_video.VIDEO_DIR == repo / "video"

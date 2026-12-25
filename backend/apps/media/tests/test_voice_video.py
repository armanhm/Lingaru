"""voice_video makes the voice of a lesson video; Gemini and Groq are always fakes."""

import array
import json
import wave
from io import StringIO
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from django.core.management import CommandError, call_command
from google.genai import errors, types
from groq import RateLimitError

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


def groq_limit(retry_after=None):
    headers = {"retry-after": retry_after} if retry_after else {}
    request = httpx.Request("POST", "https://groq.test")
    response = httpx.Response(429, headers=headers, request=request)
    return RateLimitError("Error code: 429 - {'error': 1}", response=response, body=None)


def reply(*parts):
    """What Gemini sends: bytes are sound, strings are text."""
    mime_type = f"audio/L16;codec=pcm;rate={RATE}"
    made = [
        types.Part(text=part)
        if isinstance(part, str)
        else types.Part(inline_data=types.Blob(data=part, mime_type=mime_type))
        for part in parts
    ]
    return types.GenerateContentResponse(
        candidates=[types.Candidate(content=types.Content(role="model", parts=made))]
    )


# Every word is a sound of its own level, so that the fake Groq can tell them apart.
LEVELS = {}


def level(word):
    return LEVELS.setdefault(word, 3000 + 40 * len(LEVELS))


class FakeModels:
    """Reads the words of a text one by one, and rests at each pause tag.

    Each call speaks a little more slowly, so recordings can be told apart.
    """

    def __init__(self):
        self.calls = []
        self.errors = []
        self.silent = False
        self.says = {}
        self.wrap = reply

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        if self.errors:
            raise self.errors.pop(0)
        sound = array.array("h")
        for line in self.texts[-1].split(PAUSE):
            if sound:
                sound.extend([0] * (RATE // 2))
            for word in line.split():
                for said in self.says.get(word, word).split():
                    if any(letter.isalnum() for letter in said):
                        loud = 0 if self.silent else level(said)
                        sound.extend([loud, -loud] * (RATE // 8 + 240 * len(self.calls)))
                        sound.extend([0] * (RATE // 100))
        return self.wrap(sound.tobytes())

    @property
    def texts(self):
        return [call["contents"][0].parts[0].text for call in self.calls]


class FakeGroq:
    """Hears the words by their level, unless a test makes it hear something else."""

    def __init__(self):
        self.lengths = []
        self.errors = []
        self.mishears = {}
        self.mishears_alone = {}

    def hear_words(self, audio_file, language):
        assert language == "fr" and audio_file.name.endswith(".wav")
        with wave.open(audio_file) as wav:
            samples = array.array("h", wav.readframes(wav.getnframes()))
        self.lengths.append(len(samples) / RATE)
        if self.errors:
            error = self.errors.pop(0)
            if error:
                raise error
        spelled = {number: word for word, number in LEVELS.items()}
        runs = []
        # The fade at the edges makes levels of its own: they belong to no word.
        for at, sample in enumerate(samples):
            word = spelled.get(abs(sample))
            if word and runs and runs[-1][0] == word and at - runs[-1][2] < 5:
                runs[-1][2] = at
            elif word:
                runs.append([word, at, at])
        mishears = {**self.mishears, **(self.mishears_alone if len(self.lengths) > 1 else {})}
        heard = [
            HeardWord(mishears.get(word, word), start / RATE, end / RATE)
            for word, start, end in runs
            if end - start > RATE / 20
        ]
        return [word for word in heard if word.text]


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
def groq(monkeypatch, settings):
    settings.GROQ_API_KEY = "test-key"
    fake = FakeGroq()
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


def with_line(second, third="Et toi ?", more=()):
    """The script with other lines."""
    example, question = SCRIPT["scenes"]
    scenes = [
        {**example, "lines": ["Il pleuvait.", second]},
        {**question, "lines": [third]},
        *({"type": "outro", "lines": [line]} for line in more),
    ]
    return {**SCRIPT, "scenes": scenes}


def voice(video):
    return json.loads((video / "voice" / "essai" / "voice.json").read_text(encoding="utf-8"))


def folder(video):
    return video / "voice" / "essai"


def recordings(video):
    """The WAV of each line made, without the takes."""
    return {p.name: p.read_bytes() for p in folder(video).glob("*.wav") if "take" not in p.name}


def is_take(path):
    return path.name.startswith("take-")


def rests(waits):
    """The waits for a limit, without the short rest between two requests to Groq."""
    return [wait for wait in waits if wait != video_voice.GROQ_REST]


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
    assert gemini.texts == [TAKE]
    # The take, then each of its four lines alone.
    assert len(groq.lengths) == 5
    assert voice(video) == before


def test_every_line_gets_its_own_words(video, gemini):
    run()
    lengths = [loud_seconds(folder(video) / line["file"]) for line in voice(video)["lines"]]
    assert lengths == pytest.approx([0.54] * 4, abs=0.02)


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
    write_script(video, with_line("Tu lisais.", more=["Au revoir."]))
    run()

    assert gemini.texts == [TAKE, f"Tu lisais.\n\n{PAUSE}\n\nAu revoir."]
    texts = [line["text"] for line in voice(video)["lines"]]
    assert texts == ["Il pleuvait.", "Tu lisais.", "Et toi ?", "Je dormais.", "Au revoir."]
    assert before.items() <= recordings(video).items()


def test_one_missing_line_is_asked_for_alone_and_heard_once(video, gemini, groq):
    run()
    groq.lengths.clear()
    write_script(video, with_line("Tu lisais."))
    run()
    assert gemini.texts == [TAKE, "Tu lisais."]
    assert len(groq.lengths) == 1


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
    out = run("--retake", "1")
    assert out.startswith("Requests to Gemini: 1, for 1 line.")
    assert "Still missing: line 2." in out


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
    monkeypatch.setattr(gemini, "wrap", lambda sound: reply("Je ne peux pas."))
    with pytest.raises(CommandError, match="no audio"):
        run()
    assert not list(folder(video).iterdir())


def test_a_silent_recording_is_a_failure_and_is_not_kept(video, gemini):
    gemini.silent = True
    with pytest.raises(CommandError, match="silent"):
        run()
    assert not list(folder(video).iterdir())


def test_a_silent_retake_keeps_the_old_recording(video, gemini):
    run()
    before = recordings(video)
    gemini.silent = True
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
    assert "Line 2" not in message
    assert "Still missing: line 3." in message and "in 1 request" in message
    assert len(recordings(video)) == 3
    assert not (folder(video) / "voice.json").exists()

    groq.mishears = {}
    run()
    assert gemini.texts == [TAKE, "Et toi ?"]
    assert len(voice(video)["lines"]) == 4


@pytest.mark.parametrize("command", [[], ["--retake=3"]])
def test_a_line_made_alone_is_heard_before_it_replaces_the_old_one(video, gemini, groq, command):
    run()
    if not command:
        write_script(video, with_line("Je lisais.", "Et vous ?"))
    before = recordings(video)
    gemini.says = {"Et": "Et Et"}
    with pytest.raises(CommandError, match=r'Line 3 .*"Et" was heard') as failure:
        run(*command)
    assert recordings(video) == before
    assert "--all" not in str(failure.value) and "voice_video essai --retake 3" in str(failure.value)


def test_a_small_second_take_that_fails_is_not_answered_with_all(video, gemini):
    run()
    write_script(video, with_line("Tu lisais.", "Et vous ?"))
    gemini.says = {"Tu": "Tu Tu", "Et": "Et Et"}
    with pytest.raises(CommandError) as failure:
        run()
    message = str(failure.value)
    assert "--all" not in message
    assert "voice_video essai --retake 2" in message and "voice_video essai --retake 3" in message


def test_each_piece_is_heard_again_alone_and_a_wrong_one_is_refused(video, gemini, groq):
    groq.mishears_alone = {"lisais.": ""}
    with pytest.raises(CommandError, match=r'Line 2 .*heard alone.*"lisais" was not heard'):
        run()
    assert max(groq.lengths[1:]) < 1 < groq.lengths[0]
    assert len(recordings(video)) == 3


def test_groq_is_asked_one_after_the_other_with_a_rest(video, gemini, groq, waits):
    run()
    assert waits == [video_voice.GROQ_REST] * 4
    # Groq's limit for this model is 10 requests a minute.
    assert 60 / video_voice.GROQ_REST < 10


def test_the_limit_of_groq_is_waited_for(video, gemini, groq, waits):
    groq.errors = [None, groq_limit("41"), groq_limit()]
    out = run()
    assert rests(waits) == [41, 60] and "Groq" in out
    assert len(gemini.calls) == 1 and len(voice(video)["lines"]) == 4


def test_a_long_limit_of_groq_stops_and_the_next_run_goes_on_where_it_was(
    video, gemini, groq, waits
):
    groq.errors = [None, None, groq_limit("1800")]
    with pytest.raises(CommandError, match="limit.*30 min.*same command again") as failure:
        run()
    assert "{" not in str(failure.value)
    assert rests(waits) == [] and not recordings(video)

    groq.lengths.clear()
    run()
    # The take and its first line were heard before.
    assert len(gemini.calls) == 1 and len(groq.lengths) == 3
    assert len(voice(video)["lines"]) == 4


def test_a_sound_without_a_word_is_pointed_out(video, gemini, groq):
    gemini.says = {"lisais.": "euh lisais."}
    groq.mishears = {"euh": ""}
    out = run()
    assert "Listen to line 2: 0.3 s of sound without a word" in out


def test_the_length_and_the_speed_of_each_line_are_said(video, gemini):
    out = run()
    seconds = voice(video)["lines"][0]["seconds"]
    speed = f"{len('Il pleuvait.') / seconds:.1f}"
    assert f" 1  made      {seconds:.1f} s  {speed} c/s  Il pleuvait." in out
    assert f"Line 1 is fast: {speed} characters a second (8.5 to 14.5 is usual)." in out


@pytest.mark.parametrize("seconds,said", [(1.6, "slow"), (1.2, None), (0.8, "fast")])
def test_a_line_outside_the_usual_speed_is_pointed_out(seconds, said):
    line = video_voice.Line(1, "Il pleuvait.", seconds, True)
    assert line.pace == said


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
    with pytest.raises(CommandError, match=r"Still the old recording: line 2\..*--retake 2"):
        run("--all")
    after = recordings(video)
    kept = voice(video)["lines"][1]["file"]
    assert [name for name in before if before[name] == after[name]] == [kept]


def no_key(groq, settings):
    settings.GROQ_API_KEY = ""


def no_answer(groq, settings):
    groq.errors = [RuntimeError("Connection error.")]


@pytest.mark.parametrize("which", [[], ["--all"]])
@pytest.mark.parametrize("broken,reason", [(no_key, "GROQ_API_KEY"), (no_answer, "Connection")])
def test_without_groq_the_take_is_kept_and_cut_later(
    video, gemini, groq, settings, broken, reason, which
):
    broken(groq, settings)
    with pytest.raises(CommandError, match=f"kept.*{reason}.*same command again"):
        run(*which)
    assert len(list(folder(video).glob("take-*.wav"))) == 1 and not recordings(video)

    settings.GROQ_API_KEY = "test-key"
    out = run(*which)
    assert out.startswith("Requests to Gemini: 0. The take of 4 lines on disk is cut.")
    assert len(gemini.calls) == 1 and len(voice(video)["lines"]) == 4


def test_a_take_is_cut_again_without_any_request(video, gemini, groq):
    run()
    before = recordings(video)
    for name in before:
        (folder(video) / name).unlink()
    run()
    assert len(gemini.calls) == 1 and len(groq.lengths) == 5
    assert recordings(video) == before


# --- The reply and the take on disk ------------------------------------------------------


def test_the_reply_is_saved_before_it_is_read(video, gemini, monkeypatch):
    def broken(*args):
        raise ValueError("cannot read this")

    with monkeypatch.context() as patch:
        patch.setattr(video_voice, "gemini_audio_pcm", broken)
        with pytest.raises(CommandError, match="reply is kept.*cannot read this"):
            run()
    run()
    assert len(gemini.calls) == 1 and len(voice(video)["lines"]) == 4


def test_all_the_sound_of_a_reply_is_joined_and_its_text_is_left_out(video, gemini):
    run()
    whole = recordings(video)
    for path in folder(video).iterdir():
        path.unlink()
    gemini.calls.clear()
    # The second cut is in the middle of a sample.
    gemini.wrap = lambda sound: reply("Voici.", sound[:20000], sound[20000:50001], sound[50001:])
    run()
    assert recordings(video) == whole


def test_a_script_that_changes_before_the_take_is_cut(video, gemini, groq):
    groq.errors = [RuntimeError("Connection error.")]
    with pytest.raises(CommandError):
        run()
    write_script(video, with_line("Tu lisais."))
    out = StringIO()
    with pytest.raises(CommandError, match=r"Still missing: line 2\..*1 request"):
        call_command("voice_video", "essai", stdout=out)

    assert out.getvalue().startswith("Requests to Gemini: 0.")
    assert 'line 2 ("Tu lisais.") is not in it' in out.getvalue()
    assert 'It has "Je lisais."' in out.getvalue()
    assert len(gemini.calls) == 1 and len(recordings(video)) == 3

    run()
    assert gemini.texts == [TAKE, "Tu lisais."]
    assert len(voice(video)["lines"]) == 4


def test_a_script_that_changes_before_a_take_of_all_is_cut(video, gemini, groq):
    run()
    groq.errors = [RuntimeError("Connection error.")]
    with pytest.raises(CommandError):
        run("--all")
    write_script(video, with_line("Tu lisais."))
    with pytest.raises(CommandError, match=r"Still missing: line 2\."):
        run("--all")
    assert gemini.texts == [TAKE, TAKE]


def test_an_uncut_line_that_left_the_script_is_named_before_a_new_request(video, gemini, groq):
    run()
    write_script(video, with_line("Tu lisais."))
    groq.errors = [RuntimeError("Connection error.")]
    with pytest.raises(CommandError):
        run()
    write_script(video, with_line("Vous lisiez."))
    out = run()
    assert 'The take of "Tu lisais." is not used' in out
    assert gemini.texts == [TAKE, "Tu lisais.", "Vous lisiez."]


def test_an_uncut_retake_is_cut_by_the_next_run(video, gemini, groq):
    run()
    before = recordings(video)
    groq.errors = [RuntimeError("Connection error.")]
    with pytest.raises(CommandError):
        run("--retake", "3")
    assert recordings(video) == before
    run("--retake", "3")
    assert len(gemini.calls) == 2 and recordings(video) != before


# --- The limits of Gemini ----------------------------------------------------------------


def test_the_limit_of_a_minute_is_waited_for(video, gemini, waits):
    gemini.errors = [quota_error("Minute"), quota_error("Minute", delay="41.5s")]
    out = run()
    assert rests(waits) == [30, 60] and out.count("waiting") == 2
    assert len(gemini.calls) == 3 and len(voice(video)["lines"]) == 4


def test_a_longer_wait_that_the_reply_names_is_used(video, gemini, waits):
    gemini.errors = [quota_error("Minute", delay="52s")]
    run()
    assert rests(waits) == [52]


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
    with pytest.raises(CommandError, match=rf"today's requests.*in about {hours}\.$"):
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

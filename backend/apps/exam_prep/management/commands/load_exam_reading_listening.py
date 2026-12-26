"""Load the reading and listening exercises of practice from data/exam_reading_listening_fr.json.

The same loader as load_exam_speaking_writing. It makes no recording: run warm_exam_audio
after it, or the short listening test answers 409 `audio_not_ready` for a new passage.
"""

from apps.exam_prep.practice_bank import READING_LISTENING

from .load_exam_speaking_writing import Command as PracticeCommand


class Command(PracticeCommand):
    bank = READING_LISTENING
    help = (
        "Load the reading and listening exercises of practice "
        "(data/exam_reading_listening_fr.json). Safe to run again."
    )

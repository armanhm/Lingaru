"""Which clips a dictation is made of."""

from apps.content.models import Vocabulary
from services.tts.keys import normalise_for_key
from services.tts.service import strip_markdown

from .models import AudioClip


def is_course_clip(clip: AudioClip) -> bool:
    """Whether the clip reads an example sentence of the course in its language.

    Those are the only clips DictationStartView gives. The clip's id is enough
    to know it, so a page open since before an update can finish its round.
    """
    sentences = (
        Vocabulary.objects.filter(language=clip.language)
        .exclude(example_sentence="")
        .values_list("example_sentence", flat=True)
    )
    if sentences.filter(example_sentence=clip.text_content).exists():
        return True
    # Compared as the clip cache does: a sentence is given the clip made earlier for
    # the same text, whatever its markdown, spacing or Unicode form.
    text = normalise_for_key(clip.text_content)
    return any(normalise_for_key(strip_markdown(s)) == text for s in sentences.iterator())

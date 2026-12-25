from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass
class STTResult:
    transcription: str
    provider: str
    language: str


@dataclass(frozen=True)
class HeardWord:
    """A word in a recording, with its times in seconds."""

    text: str
    start: float
    end: float


class BaseSTTProvider(ABC):
    @abstractmethod
    def transcribe(self, audio_file, language: str) -> STTResult:
        """Transcribe an audio file to text.

        Args:
            audio_file: A file-like object containing audio data.
            language: BCP-47 language code hint.

        Returns:
            STTResult with the transcription, provider name, and detected language.
        """

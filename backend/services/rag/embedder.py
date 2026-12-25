import logging

from django.conf import settings
from google import genai
from google.genai import types

from services.llm.gemini import http_options

logger = logging.getLogger(__name__)


class GeminiEmbedder:
    """Generate text embeddings using Gemini's embedding API.

    The model and the vector size default to GEMINI_EMBEDDING_MODEL and
    GEMINI_EMBEDDING_DIMENSIONS. Every call asks for the same size, so
    document and query vectors can always be compared.
    """

    def __init__(
        self,
        api_key: str,
        model: str | None = None,
        dimensions: int | None = None,
    ):
        self.model = model or settings.GEMINI_EMBEDDING_MODEL
        self.dimensions = dimensions or settings.GEMINI_EMBEDDING_DIMENSIONS
        self._client = genai.Client(api_key=api_key)

    def _config(self, task_type: str) -> types.EmbedContentConfig:
        return types.EmbedContentConfig(task_type=task_type, output_dimensionality=self.dimensions)

    def embed(self, text: str) -> list[float]:
        result = self._client.models.embed_content(
            model=self.model,
            contents=text,
            config=self._config("RETRIEVAL_DOCUMENT"),
        )
        embedding = result.embeddings[0].values
        logger.debug("Generated embedding: %d dimensions", len(embedding))
        return list(embedding)

    def embed_query(self, text: str) -> list[float]:
        """A chat question; the answer waits for it, so it has a short limit."""
        config = self._config("RETRIEVAL_QUERY")
        config.http_options = http_options(settings.RAG_QUERY_TIMEOUT_SECONDS)
        result = self._client.models.embed_content(
            model=self.model,
            contents=text,
            config=config,
        )
        return list(result.embeddings[0].values)

    def embed_batch(self, texts: list[str]) -> list[list[float]]:
        result = self._client.models.embed_content(
            model=self.model,
            contents=texts,
            config=self._config("RETRIEVAL_DOCUMENT"),
        )
        embeddings = [list(e.values) for e in result.embeddings]
        logger.info("Generated %d embeddings in batch", len(embeddings))
        return embeddings

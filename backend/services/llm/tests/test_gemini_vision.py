from unittest.mock import MagicMock, patch

from django.test import TestCase

from services.llm.base import LLMResponse
from services.llm.gemini import GeminiProvider


def _contents_sent(MockClient, messages):
    """The contents a picture turn with ``messages`` hands to Gemini."""
    client = MockClient.return_value
    client.models.generate_content.return_value = MagicMock(text="ok", usage_metadata=None)
    GeminiProvider(api_key="fake-key", model="gemini-2.0-flash").generate_with_image(
        messages=messages,
        image_data=b"picture",
        image_mime_type="image/png",
        system_prompt="Analyze.",
    )
    return client.models.generate_content.call_args.kwargs["contents"]


class TestGeminiVisionGeneration(TestCase):
    """Test generate_with_image on GeminiProvider."""

    @patch("services.llm.gemini.genai.Client")
    def test_generate_with_image_returns_response(self, MockClient):
        """Image + text prompt returns an LLMResponse with extracted content."""
        mock_client = MagicMock()
        MockClient.return_value = mock_client

        mock_response = MagicMock()
        mock_response.text = "This is a French menu. It says 'Plat du jour: Poulet roti'."
        mock_response.usage_metadata = MagicMock(total_token_count=150)
        mock_client.models.generate_content.return_value = mock_response

        provider = GeminiProvider(api_key="fake-key", model="gemini-2.0-flash")

        messages = [{"role": "user", "content": "What does this menu say?"}]
        image_data = b"fake-image-bytes"

        result = provider.generate_with_image(
            messages=messages,
            image_data=image_data,
            image_mime_type="image/jpeg",
            system_prompt="Analyze this French image.",
        )

        self.assertIsInstance(result, LLMResponse)
        self.assertEqual(result.provider, "gemini")
        self.assertIn("French menu", result.content)
        self.assertEqual(result.tokens_used, 150)
        mock_client.models.generate_content.assert_called_once()

    @patch("services.llm.gemini.genai.Client")
    def test_generate_with_image_no_question(self, MockClient):
        """Image with empty messages still works (just image analysis)."""
        mock_client = MagicMock()
        MockClient.return_value = mock_client

        mock_response = MagicMock()
        mock_response.text = "A French street sign reading 'Rue de la Paix'."
        mock_response.usage_metadata = MagicMock(total_token_count=80)
        mock_client.models.generate_content.return_value = mock_response

        provider = GeminiProvider(api_key="fake-key", model="gemini-2.0-flash")

        result = provider.generate_with_image(
            messages=[],
            image_data=b"fake-image-bytes",
            image_mime_type="image/jpeg",
            system_prompt="Analyze this French image.",
        )

        self.assertIn("Rue de la Paix", result.content)

    @patch("services.llm.gemini.genai.Client")
    def test_the_earlier_messages_go_along_with_the_picture(self, MockClient):
        contents = _contents_sent(
            MockClient,
            [
                {"role": "user", "content": "Bonjour"},
                {"role": "assistant", "content": "Salut"},
                {"role": "user", "content": "C'est quoi ?"},
            ],
        )

        self.assertEqual([c.role for c in contents], ["user", "model", "user"])
        self.assertEqual([p.text for p in contents[0].parts], ["Bonjour"])
        self.assertEqual([p.text for p in contents[1].parts], ["Salut"])
        picture, question = contents[2].parts
        self.assertEqual(picture.inline_data.data, b"picture")
        self.assertEqual(picture.inline_data.mime_type, "image/png")
        self.assertEqual(question.text, "C'est quoi ?")

    @patch("services.llm.gemini.genai.Client")
    def test_a_picture_without_a_question_is_the_last_content_alone(self, MockClient):
        contents = _contents_sent(
            MockClient,
            [
                {"role": "user", "content": "Bonjour"},
                {"role": "assistant", "content": "Salut"},
                {"role": "user", "content": ""},
            ],
        )

        self.assertEqual([c.role for c in contents], ["user", "model", "user"])
        (picture,) = contents[2].parts
        self.assertEqual(picture.inline_data.data, b"picture")

    @patch("services.llm.gemini.genai.Client")
    def test_no_messages_sends_the_picture_alone(self, MockClient):
        (content,) = _contents_sent(MockClient, [])

        self.assertEqual(content.role, "user")
        (picture,) = content.parts
        self.assertEqual(picture.inline_data.data, b"picture")

    @patch("services.llm.gemini.genai.Client")
    def test_generate_with_image_token_count_fallback(self, MockClient):
        """Handles missing usage_metadata gracefully."""
        mock_client = MagicMock()
        MockClient.return_value = mock_client

        mock_response = MagicMock()
        mock_response.text = "Some response"
        mock_response.usage_metadata = None
        mock_client.models.generate_content.return_value = mock_response

        provider = GeminiProvider(api_key="fake-key", model="gemini-2.0-flash")

        result = provider.generate_with_image(
            messages=[{"role": "user", "content": "What is this?"}],
            image_data=b"fake-bytes",
            image_mime_type="image/png",
            system_prompt="Analyze.",
        )

        self.assertEqual(result.tokens_used, 0)

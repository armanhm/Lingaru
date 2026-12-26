import logging

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import text_field
from apps.dictionary.cache import CacheMissResult, WordNotFound
from apps.dictionary.lookup import VERB_MAX, WORD_MAX, conjugate_verb, lookup_word

logger = logging.getLogger(__name__)


def _not_found():
    return Response(
        {"detail": "No entry found.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND
    )


class DictionaryLookupView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        word = text_field(request, "word").lower()
        if not word:
            return Response({"detail": "word is required."}, status=status.HTTP_400_BAD_REQUEST)
        if len(word) > WORD_MAX:
            return Response({"detail": "word is too long."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            payload = lookup_word(
                word,
                request.user.target_language,
                default_cefr=getattr(request.user, "target_level", None),
            )
        except WordNotFound:
            return _not_found()
        except CacheMissResult:
            return Response(
                {"detail": "Could not parse dictionary response. Try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception as exc:
            # The word is learner text: the error type only.
            logger.error("Dictionary lookup failed: %s", type(exc).__name__)
            return Response(
                {"detail": "Dictionary lookup failed. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(payload)


class VerbConjugatorView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        if request.user.target_language == "en":
            return Response(
                {
                    "detail": "Conjugation drills are not yet available for English.",
                    "code": "feature_unavailable_for_language",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        verb = text_field(request, "verb").lower()
        if not verb:
            return Response({"detail": "verb is required."}, status=status.HTTP_400_BAD_REQUEST)
        if len(verb) > VERB_MAX:
            return Response({"detail": "verb is too long."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            payload = conjugate_verb(
                verb,
                request.user.target_language,
                default_cefr=getattr(request.user, "target_level", None),
            )
        except WordNotFound:
            return _not_found()
        except CacheMissResult:
            return Response(
                {"detail": "Could not parse conjugation response. Try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except Exception as exc:
            logger.error("Conjugation failed: %s", type(exc).__name__)
            return Response(
                {"detail": "Conjugation failed. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(payload)

import logging

from django.db import transaction
from django.db.models import Count, Max
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.practice.chat_recording import undo_chat_correction
from services.memory import is_memory_enabled, maybe_extract_note
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.service import get_or_create_audio, speakable

from .corrections import public_corrections, should_check
from .engine import Picture, ReplyFailed, Turn, prepare, run_turn, send, store
from .level import automatic_level
from .mentions import MENTION_MODES, without_mentions
from .models import Conversation, Message
from .pictures import keeping_picture
from .send_once import remember_turn, send_once, send_state
from .serializers import (
    ChatRequestSerializer,
    ConversationDetailSerializer,
    ConversationListSerializer,
    ImageQueryRequestSerializer,
    MessagePageQuerySerializer,
    MessageSerializer,
    VoiceChatRequestSerializer,
)
from .system_prompt import prompt_language
from .titles import image_title, message_title, voice_title

logger = logging.getLogger(__name__)


def _conversation(user, conversation_id, new_title: str) -> Conversation:
    """The learner's conversation, or a new one, saved with the turn once the reply is there."""
    if not conversation_id:
        return Conversation(user=user, title=new_title)
    try:
        return Conversation.objects.get(pk=conversation_id, user=user)
    except Conversation.DoesNotExist:
        raise NotFound("Conversation not found.") from None


def _chosen_level(user, conversation: Conversation) -> str:
    """The level the learner chose for this chat, "" when it is automatic. A learner of English
    has no choice, whatever the chat keeps from when they learned French."""
    return conversation.level if prompt_language(user) == "fr" else ""


def _level_after(user, reply: Message) -> str:
    """The chat's choice once the turn is stored. Read again, as another send may have changed
    it while the AI was answering. Never raises: the reply is stored by now. When it cannot be
    read, the level the conversation in memory has is told."""
    if prompt_language(user) != "fr":
        return ""
    try:
        return Conversation.objects.values_list("level", flat=True).get(pk=reply.conversation_id)
    except Exception as exc:
        logger.warning("Reading a chat's level again failed: %s", type(exc).__name__)
    try:
        # In memory after a turn. For a repeated send it is one more read.
        return reply.conversation.level
    except Exception as exc:
        logger.warning("Reading a chat's level failed: %s", type(exc).__name__)
        return ""


class ChatView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @send_once
    def post(self, request):
        serializer = ChatRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user_message = serializer.validated_data["message"]
        mode = serializer.validated_data["mode"]
        agent_slug = serializer.validated_data.get("agent_slug") or None

        # An @-mention (#106) sets the mode and adds its instruction to the system prompt. The
        # model reads the message without it, unless nothing else was written; what is stored
        # is what the learner wrote.
        mention = serializer.validated_data.get("mention")
        asked = user_message
        if mention:
            mode = MENTION_MODES[mention]
            asked = without_mentions(user_message) or user_message

        conversation = _conversation(
            request.user,
            serializer.validated_data.get("conversation_id"),
            message_title(user_message),
        )

        agent = self._agent(agent_slug)
        # A first message to an agent begins a session of it, in the agent's list once the
        # reply is stored.
        begins = agent is not None and conversation.pk is None
        if begins:
            conversation.context = f"agent:{agent.slug}"

        # A typed message that qualifies is checked in the background once it is stored.
        checked = should_check(
            request.user,
            text=user_message,
            mode=mode,
            agent_slug=agent_slug,
            conversation=conversation,
            check_mistakes=serializer.validated_data["check_mistakes"],
            mention=mention,
        )

        # The steps of `run_turn` one by one: what a repeated send is answered with, kept as
        # the turn is stored, says whether the documents were read.
        prepared = prepare(
            Turn(
                user=request.user,
                conversation=conversation,
                said=user_message,
                asked=asked,
                mode=mode,
                agent=agent,
                mention=mention,
                checked=checked,
                level=serializer.validated_data.get("level"),
                question_shown=serializer.validated_data["question_shown"],
            )
        )
        rag_used = prepared.rag_used
        try:
            reply = send(prepared)
        except Exception as exc:
            logger.error("LLM call failed: %s", type(exc).__name__)
            return Response(
                {"detail": "AI service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        def also(*messages):
            if begins:
                agent.runs.create(user=request.user, conversation=conversation)
            remember_turn(request, *messages, rag_used=rag_used)

        user_msg, assistant_message = store(prepared, reply, also=also)

        memory_saved = self._save_note(request.user, user_message, assistant_message)
        response_body = self.answer(request, user_msg, assistant_message, rag_used=rag_used)
        if memory_saved is not None:
            response_body["memory_saved"] = memory_saved
        return Response(response_body)

    def _agent(self, slug):
        """The active agent, if any. Its persona replaces the mode prompt."""
        if not slug:
            return None
        try:
            from apps.agents.models import Agent

            return Agent.objects.filter(slug=slug, is_active=True).first()
        except Exception as exc:  # pragma: no cover, defensive
            # The slug comes from the page and can hold any text.
            logger.warning(
                "Agent lookup failed for a slug of %d characters: %s",
                len(slug),
                type(exc).__name__,
            )
            return None

    def _save_note(self, user, user_message, reply):
        """Memory layer (Phase B): post-turn extraction. Synchronous: one more AI call inside
        this request, made only when the message may ask to remember something (#87). Never
        raises: maybe_extract_note swallows exceptions and writes a MemoryExtractionLog row."""
        if not is_memory_enabled():
            return None
        try:
            note = maybe_extract_note(
                user=user,
                user_message=user_message,
                assistant_response=reply.content,
                message=reply,
            )
        except Exception as exc:
            logger.warning("maybe_extract_note unexpectedly raised: %s", type(exc).__name__)
            return None
        if note is None:
            return None
        return {"id": note.id, "content": note.content, "category": note.category}

    def answer(self, request, user_message, reply, *, rag_used):
        return {
            "reply": reply.content,
            "blocks": reply.blocks,
            "conversation_id": reply.conversation_id,
            "provider": reply.provider,
            "tokens_used": reply.tokens_used,
            "rag_used": rag_used,
            "user_message_id": user_message.pk,
            "corrections_pending": bool(user_message.correction_status),
            "level": _level_after(request.user, reply),
        }


class ImageQueryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @send_once
    def post(self, request):
        serializer = ImageQueryRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        image_file = serializer.validated_data["image"]
        question = serializer.validated_data["question"]
        conversation = _conversation(
            request.user,
            serializer.validated_data.get("conversation_id"),
            image_title(request.user, question),
        )
        turn = Turn(
            user=request.user,
            conversation=conversation,
            said=f"[Image uploaded] {question}" if question else "[Image uploaded for analysis]",
            asked=question,
            mode=serializer.validated_data["mode"],
            picture=Picture(image_file.read(), image_file.content_type or "image/jpeg"),
            level=serializer.validated_data.get("level"),
        )

        image_query = None

        try:
            with keeping_picture() as keep:

                def keep_picture(user_message, reply):
                    nonlocal image_query
                    image_query = keep(
                        user=request.user,
                        conversation=conversation,
                        image_file=image_file,
                        question=question,
                        ai_response=reply.content,
                    )
                    remember_turn(request, user_message, reply, image_query_id=image_query.pk)

                _, user_message, reply = run_turn(turn, also=keep_picture)
        except ReplyFailed:
            return Response(
                {"detail": "AI vision service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(self.answer(request, user_message, reply, image_query_id=image_query.pk))

    def answer(self, request, user_message, reply, *, image_query_id):
        return {
            "image_query_id": image_query_id,
            "ai_response": reply.content,
            "blocks": reply.blocks,
            "conversation_id": reply.conversation_id,
            "provider": reply.provider,
            "tokens_used": reply.tokens_used,
            "level": _level_after(request.user, reply),
        }


class VoiceChatView(APIView):
    """Voice conversation: audio in -> STT -> LLM -> TTS -> audio out."""

    permission_classes = (permissions.IsAuthenticated,)

    @send_once
    def post(self, request):
        serializer = VoiceChatRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # 1. STT: transcribe user audio
        try:
            stt = GroqWhisperProvider()
            stt_result = stt.transcribe(
                audio_file=serializer.validated_data["audio"],
                language=request.user.target_language,
            )
        except Exception as exc:
            logger.error("STT failed in voice chat: %s", type(exc).__name__)
            return Response(
                {"detail": "Speech recognition is temporarily unavailable."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        user_text = stt_result.transcription
        if not user_text.strip():
            return Response(
                {"detail": "No words could be heard in this recording."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        # 2. The turn, stored before the speech is made: a request that ends there has its turn.
        turn = Turn(
            user=request.user,
            conversation=_conversation(
                request.user,
                serializer.validated_data.get("conversation_id"),
                voice_title(request.user, user_text),
            ),
            said=user_text,
            mode=serializer.validated_data["mode"],
            level=serializer.validated_data.get("level"),
        )
        try:
            _, user_message, reply = run_turn(
                turn, also=lambda *messages: remember_turn(request, *messages)
            )
        except ReplyFailed:
            # What was heard goes back to the learner, who can send it again as text.
            return Response(
                {
                    "detail": "AI service is temporarily unavailable.",
                    "transcription": user_text,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(self.answer(request, user_message, reply))

    def answer(self, request, user_message, reply):
        # 3. TTS: generate audio of the response (made once, then read from the cache)
        try:
            clip = get_or_create_audio(
                text=speakable(reply.content), language=request.user.target_language
            )
            audio_url = request.build_absolute_uri(clip.audio_file.url)
        except Exception as exc:
            # The type only: a provider error can quote the text it was given.
            logger.warning("TTS failed in voice chat: %s", type(exc).__name__)
            audio_url = None
        return {
            "transcription": user_message.content,
            "ai_response_text": reply.content,
            "blocks": reply.blocks,
            "ai_response_audio_url": audio_url,
            "conversation_id": reply.conversation_id,
            "provider": reply.provider,
            "tokens_used": reply.tokens_used,
            "level": _level_after(request.user, reply),
        }


class LevelView(APIView):
    """The level the tutor speaks at in a chat whose learner chose none (#127)."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response({"automatic": automatic_level(request.user)})


class SendStateView(APIView):
    """What became of a send whose answer the page never got (#84)."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, key):
        try:
            return Response(send_state(request.user, key))
        except Exception as exc:
            logger.warning("Reading a chat send failed: %s", type(exc).__name__)
            return Response(status=status.HTTP_503_SERVICE_UNAVAILABLE)


class ConversationListView(generics.ListAPIView):
    serializer_class = ConversationListSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        # The newest activity first. Ordered here: Django drops Meta.ordering from a query
        # that groups by an aggregate (#116).
        return (
            Conversation.objects.filter(user=self.request.user)
            .annotate(
                message_count=Count("messages"),
                last_activity=Max("messages__created_at"),
            )
            # Opening an agent's page makes a conversation: it is one to come back to only
            # once something was said in it.
            .filter(message_count__gt=0)
            .order_by("-last_activity", "-id")
        )


class ConversationDetailView(APIView):
    """One conversation with a page of its messages (#79): the newest page by default, oldest
    first within it; ``?before=<message id>`` gives the page before that message and
    ``?limit=`` its size (MESSAGE_PAGE_SIZE, at most MESSAGE_PAGE_MAX). ``has_more`` says
    whether older messages exist and ``next_before`` is the cursor for them."""

    permission_classes = (permissions.IsAuthenticated,)
    MESSAGE_PAGE_SIZE = 50
    MESSAGE_PAGE_MAX = 100

    def get(self, request, pk):
        conversation = get_object_or_404(Conversation, pk=pk, user=request.user)
        query = MessagePageQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        before = query.validated_data.get("before")
        limit = min(
            query.validated_data.get("limit") or self.MESSAGE_PAGE_SIZE, self.MESSAGE_PAGE_MAX
        )

        rows = Message.objects.filter(conversation=conversation)
        if before is not None:
            rows = rows.filter(pk__lt=before)
        page = list(rows.order_by("-pk")[: limit + 1])
        has_more = len(page) > limit
        page = page[:limit]
        page.reverse()

        body = ConversationDetailSerializer(conversation).data
        body["level"] = _chosen_level(request.user, conversation)
        body["messages"] = MessageSerializer(page, many=True).data
        body["has_more"] = has_more
        body["next_before"] = page[0].pk if has_more else None
        return Response(body)


class MessageCorrectionsView(APIView):
    """Where the check of one of the learner's own messages stands, and what it found."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        message = get_object_or_404(Message, pk=pk, role="user", conversation__user=request.user)
        return Response(
            {"status": message.correction_status, "corrections": public_corrections(message)}
        )


class CorrectionDetailView(APIView):
    """The learner's "Not a mistake": one correction of their own message goes, with what it
    recorded in the journal and the learner model."""

    permission_classes = (permissions.IsAuthenticated,)

    def delete(self, request, pk, cid):
        with transaction.atomic():
            message = get_object_or_404(
                Message.objects.select_for_update(),
                pk=pk,
                role="user",
                conversation__user=request.user,
            )
            items = message.corrections or []
            correction = next(
                (item for item in items if isinstance(item, dict) and item.get("id") == cid), None
            )
            if correction is None:
                raise Http404
            undo_chat_correction(request.user, message.pk, correction)
            message.corrections = [item for item in items if item is not correction]
            message.save(update_fields=["corrections"])
        return Response({"corrections": public_corrections(message)})

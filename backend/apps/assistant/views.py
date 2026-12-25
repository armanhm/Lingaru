import logging

from django.db import transaction
from django.db.models import Count, Max
from django.db.models.functions import Coalesce
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.practice.chat_recording import undo_chat_correction
from services.llm.factory import create_llm_router
from services.llm.prompts import get_system_prompt
from services.memory import (
    assemble_user_context,
    is_memory_enabled,
    maybe_extract_note,
)
from services.rag.context import retrieve_context_for_query
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.service import get_or_create_audio, speakable

from .corrections import public_corrections, should_check
from .history import build_history
from .models import Conversation, Message
from .send_once import send_once
from .serializers import (
    ChatRequestSerializer,
    ConversationDetailSerializer,
    ConversationListSerializer,
    MessagePageQuerySerializer,
    MessageSerializer,
)
from .summary import queue_summary_if_due
from .system_prompt import compose_system_prompt
from .tasks import queue_check

logger = logging.getLogger(__name__)


class ChatView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @send_once
    def post(self, request):
        serializer = ChatRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user_message = serializer.validated_data["message"]
        mode = serializer.validated_data["mode"]
        conversation_id = serializer.validated_data.get("conversation_id")
        agent_slug = serializer.validated_data.get("agent_slug") or None
        check_mistakes = serializer.validated_data["check_mistakes"]

        # The learner's conversation, or a new one, saved with the turn once the reply is there.
        if conversation_id:
            try:
                conversation = Conversation.objects.get(
                    pk=conversation_id,
                    user=request.user,
                )
            except Conversation.DoesNotExist:
                return Response(
                    {"detail": "Conversation not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
        else:
            # Auto-generate title from first message
            title = user_message[:50] + ("..." if len(user_message) > 50 else "")
            conversation = Conversation(user=request.user, title=title)

        # A typed message that qualifies is checked in the background once it is stored.
        corrections_pending = should_check(
            request.user,
            text=user_message,
            mode=mode,
            agent_slug=agent_slug,
            conversation=conversation,
            check_mistakes=check_mistakes,
        )

        # The newest messages within the history budget, and the rolling summary (#79).
        history = build_history(conversation, new_message=user_message)

        # The active agent, if any. Its persona replaces the mode prompt.
        agent = None
        if agent_slug:
            try:
                from apps.agents.models import Agent

                agent = Agent.objects.filter(slug=agent_slug, is_active=True).first()
            except Exception as exc:  # pragma: no cover, defensive
                logger.warning("Agent lookup failed for slug=%s: %s", agent_slug, exc)

        # RAG: retrieve the learner's document excerpts for conversation mode
        # (skipped when an agent is in charge, agents have their own focused brief).
        documents = None
        if mode == "conversation" and agent is None:
            try:
                documents = retrieve_context_for_query(
                    user_id=request.user.id,
                    query=user_message,
                )
            except Exception as exc:
                # The type only: an embedding error can quote the query it was given.
                logger.warning(
                    "RAG retrieval failed, using standard prompt: %s", type(exc).__name__
                )
        rag_used = bool(documents)

        # Memory layer (Phase B): the user's LEARNER CONTEXT block.
        # The call-site try/except is a deliberate belt-and-suspenders
        # guard: assemble_user_context already swallows internally, but
        # "memory cannot break a chat turn" is a hard invariant pinned by
        # test_assembler_failure_does_not_break_chat. Gated on the flag.
        learner_context = ""
        if is_memory_enabled():
            try:
                learner_context = assemble_user_context(request.user)
            except Exception as exc:
                logger.warning("assemble_user_context unexpectedly raised: %s", exc)

        # One composer for every path, so no part can be dropped (#78).
        system_prompt = compose_system_prompt(
            request.user,
            mode=mode,
            agent=agent,
            documents=documents,
            learner_context=learner_context,
            summary=history.summary,
        )

        # Call LLM
        try:
            router = create_llm_router("chat", "live")
            llm_response = router.generate(
                messages=history.messages,
                system_prompt=system_prompt,
            )
        except Exception as exc:
            logger.error("LLM call failed: %s", exc)
            return Response(
                {"detail": "AI service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Extract structured render blocks (audio, vocab_card, expression,
        # conjugation_table, quiz) emitted by the LLM in a fenced segment.
        # Falls back to (raw, []) if no fence, backwards-compatible.
        from apps.assistant.blocks import extract_blocks, mix_quizzes

        prose, blocks = extract_blocks(llm_response.content)
        blocks = mix_quizzes(blocks, prose)

        # The whole turn is stored together, only now: a reply that failed leaves nothing (#84).
        with transaction.atomic():
            if conversation.pk is None:
                conversation.save()
            user_msg = Message.objects.create(
                conversation=conversation,
                role="user",
                content=user_message,
                correction_status="pending" if corrections_pending else "",
            )
            if corrections_pending:
                queue_check(user_msg)
            # With the blocks attached for the frontend.
            assistant_message = Message.objects.create(
                conversation=conversation,
                role="assistant",
                content=prose,
                blocks=blocks,
                provider=llm_response.provider,
                tokens_used=llm_response.tokens_used,
            )
        # Once the window is cut, or this reply fills it, the summary is refreshed in the
        # background.
        queue_summary_if_due(conversation, history, prose)

        # Memory layer (Phase B): post-turn extraction. Synchronous: one
        # more AI call inside this request, made only when the message may
        # ask to remember something (#87). Never raises -- maybe_extract_note
        # swallows exceptions and writes a MemoryExtractionLog row instead.
        memory_saved = None
        if is_memory_enabled():
            try:
                note = maybe_extract_note(
                    user=request.user,
                    user_message=user_message,
                    assistant_response=prose,
                    message=assistant_message,
                )
            except Exception as exc:
                logger.warning("maybe_extract_note unexpectedly raised: %s", exc)
                note = None
            if note is not None:
                memory_saved = {
                    "id": note.id,
                    "content": note.content,
                    "category": note.category,
                }

        # --- Gamification: award XP for 5+ exchange conversations ---
        user_message_count = Message.objects.filter(
            conversation=conversation,
            role="user",
        ).count()
        if user_message_count == 5:
            # Award exactly once when hitting the 5-message threshold
            from apps.gamification.services import award_xp, safe_check_streak

            award_xp(
                request.user,
                activity_type="ai_conversation",
                xp_amount=15,
                source_id=f"conversation_{conversation.id}",
            )
            safe_check_streak(request.user)

        response_body = {
            "reply": prose,
            "blocks": blocks,
            "conversation_id": conversation.id,
            "provider": llm_response.provider,
            "tokens_used": llm_response.tokens_used,
            "rag_used": rag_used,
            "user_message_id": user_msg.pk,
            "corrections_pending": corrections_pending,
        }
        if memory_saved is not None:
            response_body["memory_saved"] = memory_saved
        return Response(response_body)


class ImageQueryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    @send_once
    def post(self, request):
        from .serializers import ImageQueryRequestSerializer

        serializer = ImageQueryRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        image_file = serializer.validated_data["image"]
        question = serializer.validated_data.get("question", "")
        conversation_id = serializer.validated_data.get("conversation_id")

        # The learner's conversation, or a new one, saved with the turn once the reply is there.
        if conversation_id:
            try:
                conversation = Conversation.objects.get(
                    pk=conversation_id,
                    user=request.user,
                )
            except Conversation.DoesNotExist:
                return Response(
                    {"detail": "Conversation not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
        else:
            title = f"Image: {question[:40]}" if question else "Image query"
            conversation = Conversation(user=request.user, title=title)

        # Read image bytes
        image_data = image_file.read()
        image_mime_type = image_file.content_type or "image/jpeg"

        # Build messages
        messages = []
        if question:
            messages.append({"role": "user", "content": question})

        # Call Gemini Vision
        try:
            router = create_llm_router("vision", "live")
            llm_response = router.generate_with_image(
                messages=messages,
                image_data=image_data,
                image_mime_type=image_mime_type,
                system_prompt=get_system_prompt(request.user.target_language, "image_query"),
            )
        except Exception as exc:
            logger.error("Vision LLM call failed: %s", exc)
            return Response(
                {"detail": "AI vision service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        image_query = self._store(request, conversation, image_file, question, llm_response)
        return Response(
            {
                "image_query_id": image_query.id,
                "ai_response": llm_response.content,
                "conversation_id": conversation.id,
                "provider": llm_response.provider,
                "tokens_used": llm_response.tokens_used,
            }
        )

    @transaction.atomic
    def _store(self, request, conversation, image_file, question, llm_response):
        """The whole turn together, only once it is answered: a reply that failed leaves
        nothing (#84)."""
        if conversation.pk is None:
            conversation.save()

        # Save ImageQuery record
        from .models import ImageQuery

        image_query = ImageQuery.objects.create(
            user=request.user,
            conversation=conversation,
            image_file=image_file,
            question=question,
            ai_response=llm_response.content,
        )

        # Also save as messages in the conversation for continuity
        if question:
            Message.objects.create(
                conversation=conversation,
                role="user",
                content=f"[Image uploaded] {question}",
            )
        else:
            Message.objects.create(
                conversation=conversation,
                role="user",
                content="[Image uploaded for analysis]",
            )

        Message.objects.create(
            conversation=conversation,
            role="assistant",
            content=llm_response.content,
            provider=llm_response.provider,
            tokens_used=llm_response.tokens_used,
        )
        return image_query


class VoiceChatView(APIView):
    """Voice conversation: audio in -> STT -> LLM -> TTS -> audio out."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        from .serializers import VoiceChatRequestSerializer

        serializer = VoiceChatRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        audio_file = serializer.validated_data["audio"]
        conversation_id = serializer.validated_data.get("conversation_id")
        mode = serializer.validated_data.get("mode", "conversation")
        language = request.user.target_language

        # 1. STT: transcribe user audio
        try:
            stt = GroqWhisperProvider()
            stt_result = stt.transcribe(audio_file=audio_file, language=language)
        except Exception as exc:
            logger.error("STT failed in voice chat: %s", exc)
            return Response(
                {"detail": "Speech recognition is temporarily unavailable."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        user_text = stt_result.transcription

        # The learner's conversation, or a new one, saved with the turn once the reply is there.
        if conversation_id:
            try:
                conversation = Conversation.objects.get(
                    pk=conversation_id,
                    user=request.user,
                )
            except Conversation.DoesNotExist:
                return Response(
                    {"detail": "Conversation not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
        else:
            title = f"Voice: {user_text[:40]}..." if len(user_text) > 40 else f"Voice: {user_text}"
            conversation = Conversation(user=request.user, title=title)

        # The bounded history and the rolling summary, as in the text chat (#79).
        history = build_history(conversation, new_message=user_text)

        # Same composer as the text chat, so spoken requests like "show me
        # the news" can invoke widgets too. Voice has no agent, documents or
        # learner context.
        system_prompt = compose_system_prompt(request.user, mode=mode, summary=history.summary)

        # 2. LLM: generate response
        try:
            router = create_llm_router("chat", "live")
            llm_response = router.generate(
                messages=history.messages,
                system_prompt=system_prompt,
            )
        except Exception as exc:
            logger.error("LLM call failed in voice chat: %s", exc)
            # What was heard goes back to the learner, who can send it again as text.
            return Response(
                {
                    "detail": "AI service is temporarily unavailable.",
                    "transcription": user_text,
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Strip any block fence from the prose so the spoken audio doesn't
        # narrate raw JSON. Voice replies don't usually emit blocks but the
        # parser is cheap and idempotent.
        from apps.assistant.blocks import extract_blocks, mix_quizzes

        prose, blocks = extract_blocks(llm_response.content)
        blocks = mix_quizzes(blocks, prose)

        # 3. TTS: generate audio of the response
        try:
            clip = get_or_create_audio(text=speakable(prose), language=language)
            audio_url = request.build_absolute_uri(clip.audio_file.url)
        except Exception as exc:
            # The type only: a provider error can quote the text it was given.
            logger.warning("TTS failed in voice chat: %s", type(exc).__name__)
            audio_url = None

        # The whole turn is stored together, only now, as in the text chat (#84).
        with transaction.atomic():
            if conversation.pk is None:
                conversation.save()
            Message.objects.create(
                conversation=conversation,
                role="user",
                content=user_text,
            )
            Message.objects.create(
                conversation=conversation,
                role="assistant",
                content=prose,
                blocks=blocks,
                provider=llm_response.provider,
                tokens_used=llm_response.tokens_used,
            )
        queue_summary_if_due(conversation, history, prose)

        # Gamification: XP for voice conversation at 5+ exchanges
        user_msg_count = Message.objects.filter(
            conversation=conversation,
            role="user",
        ).count()
        if user_msg_count == 5:
            from apps.gamification.services import award_xp, safe_check_streak

            award_xp(
                request.user,
                activity_type="ai_conversation",
                xp_amount=15,
                source_id=f"conversation_{conversation.id}",
            )
            safe_check_streak(request.user)

        return Response(
            {
                "transcription": user_text,
                "ai_response_text": prose,
                "blocks": blocks,
                "ai_response_audio_url": audio_url,
                "conversation_id": conversation.id,
                "provider": llm_response.provider,
                "tokens_used": llm_response.tokens_used,
            }
        )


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
                last_activity=Coalesce(Max("messages__created_at"), "created_at"),
            )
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

import logging

from django.db import transaction
from django.db.models import Count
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
from .models import Conversation, Message
from .serializers import (
    ChatRequestSerializer,
    ConversationDetailSerializer,
    ConversationListSerializer,
)
from .tasks import queue_check

logger = logging.getLogger(__name__)


class ChatView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = ChatRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user_message = serializer.validated_data["message"]
        mode = serializer.validated_data["mode"]
        conversation_id = serializer.validated_data.get("conversation_id")
        agent_slug = serializer.validated_data.get("agent_slug") or None
        check_mistakes = serializer.validated_data["check_mistakes"]

        # Resolve or create conversation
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
            conversation = Conversation.objects.create(
                user=request.user,
                title=title,
            )

        # Save user message; a typed message that qualifies is checked in the background,
        # beside the reply.
        corrections_pending = should_check(
            request.user,
            text=user_message,
            mode=mode,
            agent_slug=agent_slug,
            conversation=conversation,
            check_mistakes=check_mistakes,
        )
        user_msg = Message.objects.create(
            conversation=conversation,
            role="user",
            content=user_message,
            correction_status="pending" if corrections_pending else "",
        )
        if corrections_pending:
            queue_check(user_msg)

        # Build message history for the LLM
        prior_messages = Message.objects.filter(
            conversation=conversation,
        ).order_by("created_at")
        messages = [{"role": msg.role, "content": msg.content} for msg in prior_messages]

        # Get system prompt, agent's prompt wins when one is supplied;
        # otherwise fall back to the language+mode default.
        agent = None
        if agent_slug:
            try:
                from apps.agents.models import Agent

                agent = Agent.objects.filter(slug=agent_slug, is_active=True).first()
            except Exception as exc:  # pragma: no cover, defensive
                logger.warning("Agent lookup failed for slug=%s: %s", agent_slug, exc)

        if agent:
            # When the user is learning EN AND the agent has an EN prompt,
            # use the EN one. Otherwise fall back to the agent's primary
            # (FR) prompt. If even that is empty, use the mode default.
            agent_prompt = (
                agent.system_prompt_en
                if request.user.target_language == "en" and agent.system_prompt_en
                else agent.system_prompt
            )
            if agent_prompt:
                system_prompt = agent_prompt
            else:
                system_prompt = get_system_prompt(request.user.target_language, mode)
        else:
            system_prompt = get_system_prompt(request.user.target_language, mode)

        # Agentic mode users get an extra footer that documents the
        # `action` and `feature_widget` block types so the LLM knows it
        # can invoke features inline. Other modes don't see this, keeps
        # the general/exam chat focused on pedagogy, not navigation.
        if getattr(request.user, "mode", None) == "agentic":
            from apps.assistant.agentic_prompt import append_agentic_footer

            system_prompt = append_agentic_footer(system_prompt, request.user.target_language)

        # RAG: retrieve relevant context for conversation mode
        # (skipped when an agent is in charge, agents have their own focused brief).
        rag_used = False
        if mode == "conversation" and agent is None:
            try:
                context = retrieve_context_for_query(
                    user_id=request.user.id,
                    query=user_message,
                )
                if context:
                    system_prompt = get_system_prompt(
                        request.user.target_language, "rag_conversation"
                    ).format(context=context)
                    rag_used = True
            except Exception as exc:
                logger.warning("RAG retrieval failed, using standard prompt: %s", exc)

        # Memory layer (Phase B): prepend the user's LEARNER CONTEXT block.
        # Placed AFTER the RAG block so that when RAG fires (which fully
        # replaces system_prompt with the rag_conversation template) the
        # memory context is preserved on top, not overwritten.
        # The call-site try/except is a deliberate belt-and-suspenders
        # guard: assemble_user_context already swallows internally, but
        # "memory cannot break a chat turn" is a hard invariant pinned by
        # test_assembler_failure_does_not_break_chat. Gated on the flag.
        if is_memory_enabled():
            try:
                learner_context = assemble_user_context(request.user)
            except Exception as exc:
                logger.warning("assemble_user_context unexpectedly raised: %s", exc)
                learner_context = ""
            if learner_context:
                system_prompt = f"{learner_context}\n\n{system_prompt}"

        # Call LLM
        try:
            router = create_llm_router("chat", "live")
            llm_response = router.generate(
                messages=messages,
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
        from apps.assistant.blocks import extract_blocks

        prose, blocks = extract_blocks(llm_response.content)

        # Save assistant response (with blocks attached for the frontend)
        assistant_message = Message.objects.create(
            conversation=conversation,
            role="assistant",
            content=prose,
            blocks=blocks,
            provider=llm_response.provider,
            tokens_used=llm_response.tokens_used,
        )

        # Memory layer (Phase B): post-turn extraction. Synchronous: one
        # more AI call inside this request. Never raises -- maybe_extract_note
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
            from apps.gamification.services import award_xp, check_streak

            award_xp(
                request.user,
                activity_type="ai_conversation",
                xp_amount=15,
                source_id=f"conversation_{conversation.id}",
            )
            check_streak(request.user)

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

    def post(self, request):
        from .serializers import ImageQueryRequestSerializer

        serializer = ImageQueryRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        image_file = serializer.validated_data["image"]
        question = serializer.validated_data.get("question", "")
        conversation_id = serializer.validated_data.get("conversation_id")

        # Resolve or create conversation
        conversation = None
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
            conversation = Conversation.objects.create(
                user=request.user,
                title=title,
            )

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

        return Response(
            {
                "image_query_id": image_query.id,
                "ai_response": llm_response.content,
                "conversation_id": conversation.id,
                "provider": llm_response.provider,
                "tokens_used": llm_response.tokens_used,
            }
        )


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

        # Resolve or create conversation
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
            conversation = Conversation.objects.create(
                user=request.user,
                title=title,
            )

        # Save user message (transcribed text)
        Message.objects.create(
            conversation=conversation,
            role="user",
            content=user_text,
        )

        # Build message history
        prior_messages = Message.objects.filter(
            conversation=conversation,
        ).order_by("created_at")
        messages = [{"role": msg.role, "content": msg.content} for msg in prior_messages]

        system_prompt = get_system_prompt(request.user.target_language, mode)

        # Agentic mode: same footer the text chat gets, so spoken requests
        # like "hey show me the news" can invoke widgets too.
        if getattr(request.user, "mode", None) == "agentic":
            from apps.assistant.agentic_prompt import append_agentic_footer

            system_prompt = append_agentic_footer(system_prompt, request.user.target_language)

        # 2. LLM: generate response
        try:
            router = create_llm_router("chat", "live")
            llm_response = router.generate(
                messages=messages,
                system_prompt=system_prompt,
            )
        except Exception as exc:
            logger.error("LLM call failed in voice chat: %s", exc)
            return Response(
                {"detail": "AI service is temporarily unavailable."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Strip any block fence from the prose so the spoken audio doesn't
        # narrate raw JSON. Voice replies don't usually emit blocks but the
        # parser is cheap and idempotent.
        from apps.assistant.blocks import extract_blocks

        prose, blocks = extract_blocks(llm_response.content)

        # Save assistant message
        Message.objects.create(
            conversation=conversation,
            role="assistant",
            content=prose,
            blocks=blocks,
            provider=llm_response.provider,
            tokens_used=llm_response.tokens_used,
        )

        # 3. TTS: generate audio of the response
        try:
            clip = get_or_create_audio(text=speakable(prose), language=language)
            audio_url = request.build_absolute_uri(clip.audio_file.url)
        except Exception as exc:
            # The type only: a provider error can quote the text it was given.
            logger.warning("TTS failed in voice chat: %s", type(exc).__name__)
            audio_url = None

        # Gamification: XP for voice conversation at 5+ exchanges
        user_msg_count = Message.objects.filter(
            conversation=conversation,
            role="user",
        ).count()
        if user_msg_count == 5:
            from apps.gamification.services import award_xp, check_streak

            award_xp(
                request.user,
                activity_type="ai_conversation",
                xp_amount=15,
                source_id=f"conversation_{conversation.id}",
            )
            check_streak(request.user)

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
        return Conversation.objects.filter(
            user=self.request.user,
        ).annotate(message_count=Count("messages"))


class ConversationDetailView(generics.RetrieveAPIView):
    serializer_class = ConversationDetailSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Conversation.objects.filter(
            user=self.request.user,
        ).prefetch_related("messages")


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

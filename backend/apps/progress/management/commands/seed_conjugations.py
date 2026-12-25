"""Seed the conjugation drill from the hand-checked tables.

Source: `data/conjugations_fr.json`, the five tenses of `apps.progress.conjugation.TENSES`.
Each form is one question of the lesson "Verb Conjugation Drills", found by its prompt.

Idempotent. A question that exists keeps its id and gets the answer and the explanation of
the tables; a missing one is created; any other question is left alone. Where an answer was
corrected, the learners' copies of it follow: a mistake or an attempt gets the right form,
and one that was right after all is marked reviewed (a mistake) or right (an attempt).
"""

from collections import defaultdict

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.content.models import Lesson, Question, Topic
from apps.core.learner.state import replay_points
from apps.core.models import Attempt
from apps.progress import conjugation
from apps.progress.models import MistakeEntry

# Where a conjugation question is asked, and so where an attempt may hold its answer.
ATTEMPT_SOURCES = ("conjugation", "lesson_quiz")


def wanted_questions() -> dict[str, tuple[str, str]]:
    """Prompt to (answer, explanation), from the tables."""
    wanted = {}
    for key, entry in conjugation.tables().items():
        for tense, name in conjugation.TENSES.items():
            for pronoun, form in entry["tenses"][name].items():
                said = f"{pronoun}{form}" if pronoun.endswith("'") else f"{pronoun} {form}"
                wanted[conjugation.prompt_for(key, tense, pronoun)] = (
                    conjugation.plain_form(form),
                    f"{said} ({entry['verb']}, {name.lower()})",
                )
    return wanted


class Command(BaseCommand):
    help = (
        "Seed the conjugation drill from data/conjugations_fr.json. "
        "Idempotent: corrects the questions that exist in place."
    )

    def handle(self, *args, **options):
        wanted = wanted_questions()
        with transaction.atomic():
            lesson = self._lesson()
            asked = Question.objects.filter(lesson=lesson, type="conjugation", prompt__in=wanted)
            old_answers, corrected, explanations = {}, [], 0
            for question in asked:
                answer, explanation = wanted[question.prompt]
                if question.correct_answer != answer:
                    old_answers[question.pk] = question.correct_answer
                explanations += question.explanation != explanation
                if (question.correct_answer, question.explanation) != (answer, explanation):
                    question.correct_answer, question.explanation = answer, explanation
                    corrected.append(question)
            missing = wanted.keys() - {question.prompt for question in asked}
            Question.objects.bulk_update(
                corrected, ["correct_answer", "explanation"], batch_size=200
            )
            Question.objects.bulk_create(
                Question(
                    lesson=lesson,
                    type="conjugation",
                    prompt=prompt,
                    correct_answer=answer,
                    explanation=explanation,
                    difficulty=2,
                )
                for prompt, (answer, explanation) in wanted.items()
                if prompt in missing
            )
            changed = [question for question in corrected if question.pk in old_answers]
            mistakes, reviewed = self._correct_mistakes(changed, old_answers)
            attempts, right = self._correct_attempts(changed, old_answers)
        conjugation.forget_list("fr")

        self.stdout.write(
            self.style.SUCCESS(
                f"Created {len(missing)} conjugation questions, corrected {len(changed)} answers "
                f"and {explanations} explanations."
            )
        )
        self.stdout.write(
            f"Learners' copies: {mistakes} mistakes ({reviewed} were right, now reviewed), "
            f"{attempts} attempts ({right} were right, now counted so)."
        )

    def _lesson(self) -> Lesson:
        topic, _ = Topic.objects.get_or_create(
            name_fr="Conjugaison",
            defaults={
                "name_en": "Conjugation",
                "description": "French verb conjugation drills",
                "icon": "✏️",
                "order": 100,
                "difficulty_level": 2,
            },
        )
        lesson, _ = Lesson.objects.get_or_create(
            topic=topic,
            title="Verb Conjugation Drills",
            defaults={"type": "grammar", "content": {}, "order": 1, "difficulty": 2},
        )
        return lesson

    def _correct_mistakes(self, questions, old_answers) -> tuple[int, int]:
        """The mistakes that hold the old answer; how many, and how many were right."""
        by_id = {question.pk: question for question in questions}
        rows = [
            row
            for row in MistakeEntry.objects.filter(question__in=by_id)
            if row.correct_answer == old_answers[row.question_id]
        ]
        right = 0
        for row in rows:
            question = by_id[row.question_id]
            row.correct_answer = question.correct_answer
            if conjugation.is_right(question, row.user_answer):
                row.reviewed = True
                right += 1
        MistakeEntry.objects.bulk_update(rows, ["correct_answer", "reviewed"], batch_size=200)
        return len(rows), right

    def _correct_attempts(self, questions, old_answers) -> tuple[int, int]:
        """The same for the attempts, which name their question by its prompt. One that was
        right no longer counts against its points, nor on the traps it seemed to fall for."""
        by_prompt = {question.prompt: question for question in questions}
        rows = [
            row
            for row in Attempt.objects.filter(
                source__in=ATTEMPT_SOURCES, prompt__in=by_prompt
            ).select_related("user")
            if row.expected_answer == old_answers[by_prompt[row.prompt].pk]
        ]
        right = []
        for row in rows:
            question = by_prompt[row.prompt]
            row.expected_answer = question.correct_answer
            if row.is_correct is False and conjugation.is_right(question, row.user_answer):
                row.is_correct, row.score = True, 1.0
                right.append(row)
        Attempt.objects.bulk_update(
            rows, ["expected_answer", "is_correct", "score"], batch_size=200
        )
        points_of = defaultdict(set)
        for row in right:
            points = list(row.points.all())
            points_of[row.user].update(points)
            row.points.remove(*(point for point in points if point.kind == "trap"))
        for user, points in points_of.items():
            replay_points(user, points)
        return len(rows), len(right)

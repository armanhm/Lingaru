# Exam mode 2c: the level engine

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every exam attempt counts in the TCF report by how close it is to the real exam, and a single writing task never shows more than it can.

**Architecture:** One module, `apps/exam_prep/levels.py`, holds the weights, the ceilings and the pass rule. Sessions store their weight when they close. The report's pure rules in `core/report/bands.py` add weights instead of counting tests.

**Tech Stack:** Django 6.1, DRF, React 19, i18next. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-22-exam-mode-phase2-design.md`, "Step 2c" (approved).

## Global Constraints

- Weights (owner): full test with timer 3; full test without timer 2; one writing task or a short test with timer 2, without timer 1; practice mode (mock included) 0.5. Pauses change nothing.
- A level is confirmed when the weights of passes at that level or above reach **4**. An estimate shows once the weights of all tests reach **3**.
- Ceilings for one writing task alone: task 1 up to B1, task 2 up to B2, task 3 none. A full test has none.
- The weekly exam count and the memory context keep counting attempts, not weights.
- Learners of English: nothing changes. House rules: no em-dash or en-dash, no emoji, French UI in "tu". Tests never call real AI. Never log learner text. Never use `config.settings.local`.

## Rulings (gaps found in the spec while planning)

1. **What a pass is.** Practice at a level the learner picked: 70% or more, as today. An exam-mode test has no picked level: its level is what the score shows (50% is A2). It therefore always counts as a pass at that level. With the 70% rule on top, an A1 or A2 result could never confirm its own level, and three A2 results would read "below A2".
2. **Between 3 and 4.** One passed full test weighs 3: enough to show, not to confirm. The report shows the level as "to confirm". Without this it would read "below" the level just reached. The highest level that reaches 3 is the one shown, even when a lower one reaches 4: passing something easier never lowers the report (changed in review). The section's status follows ruling 6.
3. **"Below".** Shown only when the weight of failed tests is greater than the weight of passed ones. Otherwise there is not enough yet.
4. **The hub's estimate** follows the best percentage, so 18 out of 20 on task 1 alone would show C1 there. It must respect the ceiling too.
5. **The grader is told the context but does not mark by it.** The report already weighs the attempt; if the marker did too, it would count twice.
6. **"Behind" rests on evidence** (review). In this order: at the target when the passes there or above weigh 4, whatever is shown; not enough when no level is shown, or the one shown is at the target or above; behind when the tests that show less than the target weigh 4, or the failed ones among them 3; otherwise not enough. A task held at its ceiling (its score alone gives a higher level) does not show less.
7. **"Below" names what was failed** (review). It is the lowest failed level above the highest level an exam-mode test showed; if there is none, there is no band.

## Review Focus

- A test closed by the cleanup or replaced by a new one gets its weight like any other (Task 1).
- A test taken before 2c, single tasks included, has the right weight and ceiling after the migration (Task 1).
- A learner with only old practice tests: three of them no longer reach an estimate (1.5), and the text must not still say "3 needed" (Task 4).
- 20 out of 20 on task 1 shows B1: the result page says why (Task 4).
- An exam under 30% has no level and stays out of the estimate, as today (Task 2).

---

### Task 1: weights and ceilings

**Files:**
- Create: `backend/apps/exam_prep/levels.py`, `backend/apps/exam_prep/migrations/0012_session_weight.py`
- Modify: `backend/apps/exam_prep/models.py`, `exam_mode.py`, `writing.py`, `views.py`, `admin.py`
- Test: `backend/apps/exam_prep/tests/test_levels.py`

**Interfaces (produces):**
- `attempt_weight(kind: str, timed: bool) -> float`
- `capped_level(level: str, task_number: int | None) -> str`; `None` means no ceiling; an empty level stays empty.
- `higher_level(a: str, b: str) -> str`; an empty level is the lowest.
- `ExamSession.weight`, a FloatField with default 0.5.

- [ ] **Step 1: failing tests**

```python
@pytest.mark.parametrize("kind,timed,weight", [
    ("exam_full", True, 3), ("exam_full", False, 2),
    ("exam_short", True, 2), ("exam_short", False, 1),
    ("practice", True, 0.5), ("practice", False, 0.5),
])
def test_attempt_weight(kind, timed, weight): ...

@pytest.mark.parametrize("level,task,expected", [
    ("C1", 1, "B1"), ("B1", 1, "B1"), ("A2", 1, "A2"), ("C2", 2, "B2"),
    ("C2", 3, "C2"), ("C1", None, "C1"), ("", 1, ""),
])
def test_capped_level(level, task, expected): ...
```

Session tests: a CE short test, a full writing test and a single task each store their weight when they close (by the learner, by the deadline, by the cleanup, and when a new test replaces them); a pause does not change it; a single task 1 marked 20/20 gives `cefr_level` "B1" and a full test marked 20/20 "C2"; the hub's `estimated_cefr` after that task 1 is "B1", stays "B1" after a weaker practice session, and is never lowered.

- [ ] **Step 2: write it.** The weight is saved with the other closing fields, for every way a session closes. `finalize_writing` applies the ceiling when one task was drawn. The hub estimate becomes the higher of the old one and this session's level, for exams and for practice (where the level comes from the score, as now).
- [ ] **Step 3: the migration**, with a frozen copy of both rules: completed and open rows get their weight; completed single writing tasks get their ceiling, from the drawn exercise's `content.task_number`. Test it with rows of every kind, and with a drawn exercise that no longer exists. Reverse is a no-op.
- [ ] **Step 4: run the exam tests, ruff, `makemigrations --check`. Commit.**

### Task 2: the weighted report

**Files:**
- Modify: `backend/apps/core/report/bands.py`, `build.py`, `staff.py`, `backend/apps/core/templates/core/tcf_report.html`
- Test: `backend/apps/core/tests/test_report_bands.py`, `test_report_language.py`, `test_home_api.py` where their data changes

**Interfaces (produces):**
- `ExamTest(level: str, passed: bool, weight: float, full: bool)`, a NamedTuple in `bands.py`.
- `exam_band(tests: list[ExamTest]) -> {"band", "below", "confirmed", "tests", "full"}`; `tests` and `full` are counts.
- Constants `CONFIRM_WEIGHT = 4`, `SHOW_WEIGHT = 3`, next to `PASS_RATIO`. `MIN_EXAM_SESSIONS` and `MIN_EXAM_PASSES` go away.

- [ ] **Step 1: failing tests.** The rule, in this order: total weight under 3, no band; the highest level whose passes at or above reach 3, `confirmed` true when they reach 4; failed weight greater than passed weight, the level of ruling 7 with `below` true; otherwise no band.
  - one full timed test at B2: B2, not confirmed
  - that plus one untimed single task at B1: still B2, not confirmed (4 at B1 or above, 3 at B2)
  - that plus one untimed short test at B2: B2 confirmed
  - two timed short tests at A2, scored 55%: A2 confirmed
  - three practice tests passed at B2: no band (1.5); eight: B2 confirmed
  - six practice tests failed at B2: below B2
  - `section_status` follows ruling 6
- [ ] **Step 2: write it.** `build.py` sets `passed` by ruling 1. The staff page shows "B2, to confirm" and how many tests, of which full.
- [ ] **Step 3: tests and ruff pass. Commit.**

### Task 3: the grader knows the context

**Files:**
- Modify: `backend/apps/exam_prep/tasks.py`
- Test: `backend/apps/exam_prep/tests/test_writing_finish.py`

- [ ] **Step 1: failing tests** on the message sent to a fake router. For an exam writing task it also has `Attempt: full test, three tasks in one sitting` or `Attempt: one task on its own`; `Timer: on` or `Timer: off`; and one sentence: `Mark this text against what its task asks. The attempt and the timer are context for the feedback only: do not raise or lower the score for them.` Practice writing keeps its message exactly.
- [ ] **Step 2: write it. Tests pass. Commit.**

### Task 4: the report and the result page

**Files:**
- Modify: `frontend/src/components/core/report/SectionTile.jsx`, `frontend/src/components/exam/WritingReview.jsx`, any other reader of `exam.band` (the Today readiness widget), `frontend/src/locales/{fr,en}.json`, `frontend/src/kit/fixtures/core.js`
- Modify docs: `docs/specs/exam-prep.md`, `docs/specs/core.md`
- Test: the tests beside each component

| Case | French | English |
|---|---|---|
| Based on | Estimé sur 5 épreuves, dont 1 complète | Based on 5 tests, 1 of them full |
| No full test | Estimé sur 5 épreuves | Based on 5 tests |
| Not confirmed | B2, à confirmer | B2, to confirm |
| Not enough | 2 épreuves, pas encore assez pour estimer ton niveau | 2 tests, not enough yet to estimate your level |
| Ceiling, task 1 or 2 alone | Une tâche 1 seule peut montrer au plus le niveau B1. | Task 1 on its own can show B1 at most. |

- [ ] **Step 1: failing tests** for each row in both languages, singular and plural (1 épreuve; 2 complètes), and no "3 needed" text left anywhere. The ceiling line shows beside the level for a single task 1 (B1) or 2 (B2), never for task 3 or a full test.
- [ ] **Step 2: write it.** Nothing else in the tile changes.
- [ ] **Step 3: full gates:** backend `pytest` for exam_prep, core, progress and services/memory; ruff; `makemigrations --check`; vitest (`--maxWorkers=2`), unit tests, lint, build, check:build, kit:build. Commit.

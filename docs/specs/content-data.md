# Spec: Content Data (banks and seed commands)

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Content Data Pipeline](../wiki/Content-Data-Pipeline.md)

## 1. Purpose & scope

**In scope:**
- The repo-tracked content banks in `data/`.
- The management commands that load banks or Python-literal content into the database.
- The contracts those loaders must honour: keys, idempotency and language.

**Out of scope:**
- The runtime behaviour of the apps that read this content. See [content](content.md), [grammar-booster](grammar-booster.md), [discover-news](discover-news.md), [dictionary](dictionary.md), [exam-prep](exam-prep.md) and [notes](notes.md).
- Agent prompt content (see [agents](agents.md)).

## 2. Requirements

| ID | Requirement |
|---|---|
| FR-1 | Every bank in `data/` has exactly one loader command and can be loaded with no network or LLM access, except `dictionary_seed_fr.csv`, whose loader fills the cache from the LLM. |
| FR-2 | Loaders find `data/` relative to the repo root (`BASE_DIR.parent` or `__file__.parents[5]`), which is `/data` in the Docker image. Every bank loader except `import_notes` (which takes only `--path`) also supports `--dry-run`, and all of them accept `--path`. |
| FR-3 | JSON loaders validate required keys before writing and raise `CommandError` on invalid JSON, a missing file or missing keys. |
| FR-4 | Loaders are idempotent: re-running with an unchanged bank creates no duplicates. Each upserts on the stable key listed in §3. |
| FR-5 | By default, loaders skip rows that already exist. `--force` overwrites them. Notes always replace. Dictionary rows are never overwritten. `load_exam_tcf_ee` and `load_exam_tcf_bank` always update existing rows in place, matched by `bank_id`; `load_exam_tcf_bank` leaves `is_active` alone and unchecks the rows whose item is gone from its file. `seed_journal_fr`, `load_exam_speaking_writing` and `load_exam_reading_listening` always update changed rows in place. |
| FR-6 | `--reset` (topics, grammar booster) deletes only content belonging to the bank's own taxonomy and language, inside a transaction for grammar. |
| FR-7 | Every row written by a FR bank loader has `language="fr"`, and `import_notes` writes `language="en"` (`load_notes_fr` writes the French notes). |
| FR-8 | `seed_dictionary_fr` derives `cefr_level` from frequency rank (see [dictionary](dictionary.md)), writes `source="seed"`, and writes failed lemmas to `data/dictionary_seed_failures.log` for `--retry-failed`. |

## 3. Data model (bank schemas)

### `data/topics_fr_<level>.json` (`level` ∈ `a1, a2, b1, b2, c1c2`)

```text
{
  _meta: {language: "fr", cefr_level, title, description},
  topics: [{
    name_fr*,            # stable key with language
    name_en, icon, order, difficulty_level, description,
    vocabulary: [{french*, english, gender (m|f|n|a), part_of_speech, example_sentence, pronunciation?}],
    phrases: [...],      # stored in Lesson.content.phrases
    reading: {title, content_fr, content_en, comprehension_questions[]},
    cultural_note: str   # stored in Lesson.content.cultural_note
  }]
}
```

Each topic produces up to 3 lessons, ordered 10, 20, 30:

| Lesson | Source | Title | Content |
|---|---|---|---|
| `vocab` | `vocabulary` | "Vocabulaire : <name_fr>" | rows bulk-created into `Vocabulary` |
| `text` | `reading` | the reading title | one `ReadingText` |
| `grammar` | `phrases` and `cultural_note` | "Expressions clés : <name_fr>" | JSON in `Lesson.content` |

### `data/grammar_booster_fr.json`

```text
{
  _meta: {language, title, note},
  categories: [{slug*, name*, icon, order, topics*: [{title*, slug*, cefr_level*, explanation* (markdown), summary, formula, examples[{fr, en}],
    exceptions[], common_mistakes[{wrong, right, note}], order,
    drills[{type*, prompt*, correct_answer*, explanation*, difficulty, options}]}]}]
}
```

- Topic `order` is a whole number, 0 or more. Without it the loader uses the topic's position in its category × 10; every topic in the file states it.
- `drills` is optional. Each drill is a `GrammarDrillItem`: `type` is `fill_blank`, `mcq`, `transform`, `error_detect` or `reorder`; `difficulty` is 1 to 5; `options` belong to `mcq` only, with exactly one equal to `correct_answer`; a `fill_blank` prompt holds `_____`; prompts are unique per topic; no en or em dash. The full rules are in [grammar-booster.md 5a](grammar-booster.md).
- Drills are keyed by prompt inside their topic: a reload updates a changed drill in place (keeping its id and answer history), creates new ones and deletes the ones no longer listed. A topic without `drills` keeps the drills it has; on a topic with `drills`, admin-added or admin-edited drills are replaced, and `"drills": []` removes them all. Unknown drill keys are an error.

### `data/discover_trivia_fr.json`

```text
{
  _meta: {language, title, description},
  entries: [{slug* (unique in file), title*, fact_fr*, fact_en, summary, level, category, is_active (default true)}]
}
```

### `data/journal_fr.json`

```text
{
  _meta: {language, title, description},
  entries: [{slug* (unique in file), topic*, level*, title*, summary* (English), article_fr*, article_en*,
             vocabulary*: 6 to 8 of {french, english, pos, example_fr},
             expressions*: 2 to 4 of {fr, en, note},
             grammar_points*: 1 or 2 of {title, explanation, example_fr}}]
}
```

- Every `french` and every `fr` occurs word for word in `article_fr`. No other keys, no en or em dash. Entries go by level, then by topic: articles loaded in one run keep this order in the News list within their level; one added later comes before them.

### `data/dictionary_seed_fr.csv`

- Header `rank,lemma,part_of_speech`.
- `rank` is an integer of 1 or more.
- `lemma` is lowercased by the loader.
- Rows are sorted by rank before processing.

### `data/structured_notes.json`

```text
{notes: [{note_number*, date* (ISO), title|null, words[{word, definition|null, example|null}]}]}
```

### `data/notes_fr.json`

```text
{notes: [{note_number*, title*, words*[{word*, definition*, english*, example*}]}]}
```

No other key is allowed. 40 notes, 590 words. See [notes](notes.md) for how the English meaning is stored.

### `data/exam_training_fr.json`

```text
{
  writing*: {"1"*, "2"*, "3"*: {
    starters*, phrases*: [{use_fr*, use_en*, items*: [{fr* (at most 10 words), en*}]}],
    tips*: one or two {fr*, en*}
  }},
  questions*: {CE*, CO*: {<type of question>*: {fr*, en*}}}
}
```

- The help of training mode (exam prep). Read by the server from the file, never loaded in the database. Checked by `training.validate_training` in a test: no en dash, em dash or ellipsis, no phrase twice in a task, a tip for every type of question.

### `data/exam_tcf_ee_fr.json`

```text
[{
  set_id* ("tcf-ee-NNN", unique),
  checked* (bool; only checked sets are drawn in exam mode),
  tasks*: [{
    task_number* (1, 2, 3, in that order),
    word_min*, word_max*   # exactly 60/120, 120/150, 120/180
    title*, prompt_fr* (15 to 120 words, ends with "(min à max mots)"), rubric* (English, for the grader),
    documents             # task 3 only, exactly two {title*, text* (40 to 120 words)}; tasks 1 and 2 have no key
  }]
}]
```

- The TCF writing test (expression écrite): six sets, `tcf-ee-001` to `tcf-ee-006`. Prompts address the candidate with "vous", like the real exam.
- No en dash or em dash in any string; `validate_bank` rejects the whole file otherwise.
- Each task becomes one `ExamExercise` (section `EE`, levels A2, B1, B2 for tasks 1 to 3) with `bank_id = "<set_id>-t<n>"`. Rows with a `bank_id` are exam-only: never listed, started or counted in practice mode.

### `data/exam_speaking_writing_fr.json`

```text
{
  _meta: {language, title, description},
  exercises*: [{
    slug* (unique, "<section>-<level>-some-words"), section* ("EO" or "EE"), cefr_level*, title* (unique in its level),
    instructions_fr*, instructions_en*, prompt_fr* (20 to 80 words), prompt_en*,
    duration_seconds* (EO only) or word_limit* (EE only), time_limit_seconds*,
    rubric* (English, for the grader, starts with "<level> level: ")
  }]
}
```

- Practice exercises: at each level five for speaking and five for writing. Prompts address the learner with "vous", like the real exams.
- `validate_bank` in `practice_bank.py` rejects the whole file on one problem: other keys, sizes and times out of the range of the level, French typography, a long dash or an emoji in any text.
- Each one becomes an `ExamExercise` without a `bank_id`, so practice lists it and exam mode never draws it.

### `data/exam_reading_listening_fr.json`

```text
{
  _meta: {language, title, description},
  exercises*: [{
    slug* (unique, "<section>-<level>-some-words"), section* ("CE" or "CO"), cefr_level*, title* (unique in its level),
    text_fr* (CE) or passage_fr* (CO, 1000 characters at most), text_en* (CE at A1, A2 and B1 only),
    questions*: [{prompt*, options* (four), correct_answer* (one of them), explanation*}]
  }]
}
```

- Practice exercises: at each level three for reading (4 questions each, 5 at most) and three for listening (3 questions, 4 at most). A passage is read by one voice, so it is never a dialogue.
- `practice_questions.py` holds the checks: words per level, and for each question those of the TCF bank below (four different options, the right one neither copied from the text alone nor standing out by its length, French typography). Each explanation must quote the text between « and », word for word. Instructions and time limits come from the level, not from the file.
- The tests also check the whole file: the right answers are spread evenly over the four places, at most a quarter of them are the longest option, and no text or question is nearly the same as one of the seeded exercises or of the TCF bank.
- Each one becomes an `ExamExercise` without a `bank_id`, so practice lists it and the short test may draw it. New passages need `warm_exam_audio`.

### `data/exam/tcf/<ce|co>_<level>.json`

```text
{
  section* ("CE" or "CO"), cefr_level* (A1 to C2),
  items*: [{
    bank_id* ("tcf-ce-a1-NNN", unique, never reused),
    checked* (bool; false until a person has read the item),
    title*, text_fr* (CE) or passage_fr* (CO, at most 1000 characters),
    questions*: [{prompt*, options* (four), correct_answer* (one of them), explanation*}]
  }]
}
```

- The TCF reading and listening bank: 117 questions per section, enough for three full tests of 39 (4 A1, 8 A2, 10 B1, 9 B2, 5 C1, 3 C2).
- One question per item; a reading text from B2 up may carry two.
- `validate_bank` in `question_bank.py` rejects the whole bank on one problem: lengths per level, choices, copied or outstanding right answers, near duplicates, typography, English left in.
- Each item becomes one `ExamExercise`, exam-only like the writing tasks. The short test does not draw it.

### Loader keys

| Loader | Key | Language |
|---|---|---|
| `seed_topics_fr` | `Topic(name_fr, language)` | `fr` |
| `seed_grammar_booster_fr` | `GrammarCategory.slug`, `GrammarTopic.slug` (unique per language) | `fr` |
| `seed_discover_trivia_fr` | `TriviaTemplate(slug, language)` | `fr` |
| `seed_journal_fr` | `DiscoverCard.content_json.magazine_slug` | `fr` |
| `seed_dictionary_fr` | `DictionaryCache(kind="lookup", language, key=lemma)` | `fr` |
| `seed_conjugations_fr` | `DictionaryCache(kind="conjugation", language, key=infinitive)` | `fr` |
| `import_notes` | `Note(language, note_number)` | `en` |
| `load_exam_speaking_writing`, `load_exam_reading_listening` | `ExamExercise.content.practice_slug` | `fr` |
| `load_exam_speaking_writing` | `ExamExercise.content.practice_slug` | `fr` |
| `load_notes_fr` | `Note(language, note_number)`, then the word inside its note | `fr` |
| `load_exam_tcf_ee` | `ExamExercise.bank_id` (`<set_id>-t<n>`) | `fr` |
| `load_exam_tcf_bank` | `ExamExercise.bank_id` | `fr` |

## 4. API contract (command-line)

| Command | Flags | Effect |
|---|---|---|
| `seed_topics_fr` | `--level {a1,a2,b1,b2,c1c2,all}` (default all), `--force`, `--reset`, `--dry-run`, `--path` | Upserts topics. New topics get lessons. `--force` deletes and recreates an existing topic's FR lessons. `--reset` wipes the lessons of the file's topics up front. A missing level file is skipped with a warning. |
| `seed_grammar_booster_fr` | `--path`, `--force`, `--reset`, `--dry-run` | Upserts categories and topics in one transaction. Existing topic slugs are skipped unless `--force`. `--reset` keeps any topic with learner history (mastery, sessions or answers), rewriting it in place. Each topic's `drills` are validated, then synced by prompt even for a skipped topic. |
| `seed_discover_trivia_fr` | `--path`, `--force`, `--dry-run` | Upserts templates. Existing slugs are skipped unless `--force`. Not wrapped in a transaction. |
| `seed_journal_fr` | `--path`, `--dry-run` | One transaction. Creates the magazine articles of the News page and updates changed ones in place (see [discover-news](discover-news.md), FR-17). |
| `seed_dictionary_fr` | `--path`, `--limit N`, `--dry-run`, `--retry-failed`, `--sleep S` | One LLM call per uncached lemma |
| `seed_conjugations_fr` | `--path`, `--force`, `--dry-run` | Caches the conjugation tables of `data/conjugations_fr.json`. Cached keys are skipped unless `--force`. No LLM call. |
| `import_notes` | `--path`, `--force` (no-op) | One transaction. Upserts notes and replaces their words. |
| `load_notes_fr` | `--path`, `--dry-run` | Loads only when the whole file is valid. One transaction. Updates changed text in place and keeps ids; `is_active` and notes missing from the file are left alone. No LLM call, no cards. |
| `seed_content` | none | FR starter content. No-op if any `Topic` exists. |
| `seed_demo_data` | none | FR topics 3-8 and 12 Discover cards. Per-topic skip by `name_fr`. |
| `seed_extended_content` | none | FR topics 9-20. Per-topic skip. |
| `seed_content_en` | none | EN topics, lessons and vocabulary. No-op if any EN `Topic` exists. |
| `seed_questions_en` | none | One MCQ per EN vocabulary item, skipping lessons that already have questions |
| `seed_conjugations` | none | "Conjugaison" topic, lesson and questions, from `data/conjugations_fr.json`. One transaction. Corrects in place: a question that exists keeps its id and takes the answer and explanation of the tables, a missing one is created, others are left alone. The learners' mistakes and attempts follow, for every question of the drill: a corrected answer, and right answers that were marked wrong. |
| `seed_exam_exercises`, `seed_exam_all_levels` | none | `get_or_create(section, cefr_level, title)`. `seed_exam_all_levels` then runs `load_exam_tcf_ee`, `load_exam_tcf_bank`, `load_exam_speaking_writing` and `load_exam_reading_listening`. |
| `load_exam_speaking_writing` | `--path`, `--dry-run` | Loads `data/exam_speaking_writing_fr.json` only when the whole file passes `validate_bank` (otherwise prints each problem and exits non-zero). One transaction. Creates the new exercises and updates the changed ones in place, `is_active` aside; one that left the file stays and is named. No LLM call. |
| `load_exam_reading_listening` | `--path`, `--dry-run` | The same for `data/exam_reading_listening_fr.json`. No LLM or TTS call: run `warm_exam_audio` after it. |
| `load_exam_tcf_ee` | `--path`, `--dry-run` | Loads `data/exam_tcf_ee_fr.json` only when the whole file passes `validate_bank` (otherwise prints each problem and exits non-zero). Updates existing rows in place, one transaction, no LLM call. A missing file loads nothing. |
| `load_exam_tcf_bank` | `--dir`, `--dry-run`, `--sample N`, `--read`, `--section`, `--level`, `--unchecked` | Loads `data/exam/tcf/*.json` only when every file passes `validate_bank`. Prints the count per section and level and how many full tests they make. `--sample N` prints N random items per file with the right answer marked, `--read` prints them all in order, and `--section`, `--level` and `--unchecked` narrow both; they write nothing. Updates in place, one transaction, no LLM or TTS call. |
| `check_exam_tcf_bank` | `<bank_id or file>...`, `--uncheck`, `--dir` | Sets `checked` in `data/exam/tcf/*.json` with a hash of the content (`checked_hash`), once a person has read the items. `validate_bank` refuses a checked item whose content no longer matches. Writes nothing to the DB. |
| `seed_agents` / `seed_agents_en` | `--clear` / `--force` | Agent gallery |
| `seed_badges` | none | Badge definitions |
| `seed_flashcards` | `--username` | SRS card per vocabulary item per user |
| `seed_news`, `generate_feed`, `fetch_news` | see [discover-news](discover-news.md) | Discover and news cards |

## 5. Business rules & invariants

- **Stable keys are the identity of authored content.** Renaming a key in a bank creates a new row, and the old row stays.
- **Removals are not propagated.** Dropping an entry from a bank does not delete or deactivate its database row. The drills of a grammar topic are the exception: they follow the file.
- **Order constraints for a fresh database:**
  - `seed_content` must run before any other topic-creating command.
  - `seed_content_en` must run before any EN topic exists, including the "Our Notes" topic created at runtime.
  - `generate_feed` needs Vocabulary, GrammarRule and the trivia bank.
  - The full recommended order is in the wiki.
- **No secrets or personal data in banks.** `structured_notes.json` holds only vocabulary.
- **No em-dashes in new prose.** This is a repository convention. Existing banks use French typography.

## 6. Background jobs

- No Celery tasks load banks.
- Loaders are run manually after deploy. The deploy workflow (`.github/workflows/deploy.yml`) runs only `migrate`.
- Migration `content/0004_drop_legacy_icon_named_topics` is a data migration that removes two legacy FR topics.

## 7. Dependencies

- Django ORM models in `content`, `grammar`, `discover`, `dictionary`, `notes`, `exam_prep`, `progress`, `agents` and `gamification`.
- The LLM router (`seed_dictionary_fr`, `seed_news`, `fetch_news`).
- `scripts/build_dictionary_seed_fr.py` (offline CSV builder).

## 8. Deviations / open questions

| # | Deviation |
|---|---|
| D-1 | About 7000 lines of authored content remain as Python literals in `seed_content`, `seed_demo_data`, `seed_extended_content`, `seed_content_en` and `seed_exam_*`. This contradicts the "JSON bank + loader" pattern. Helper functions are duplicated across `seed_demo_data` and `seed_extended_content`. |
| D-2 | `seed_exam_exercises` and `seed_exam_all_levels` duplicate their loader logic and use `get_or_create`, so content edits never apply. |
| D-3 | Resolved (#100): the starter grammar topics and their drills moved from the Python literals of `seed_grammar` (retired) to `grammar_booster_fr.json`, which carries drills for all of its 59 topics. |
| D-4 | JSON loaders hard-code `language="fr"` and ignore `_meta.language`. There are no EN banks yet. |
| D-5 | `seed_discover_trivia_fr` is not transactional. A mid-run failure leaves a partial load. |
| D-6 | `seed_content` and `seed_content_en` use global "any topic exists" guards instead of per-topic keys. |
| D-7 | Resolved: `DictionaryCache` has a `language` column and `(kind, language, key)` is unique, so an EN bank would not collide with FR rows. |
| D-8 | There are two `data/` path conventions and no `settings.DATA_DIR`. No CI job dry-runs the banks. |
| D-9 | Content plan (`docs/superpowers/plans/2026-06-27-content-and-cache-plan.md`) status: Phase 1 is done; Phase 2 (conjugation pre-warm) is done (#129, `seed_conjugations_fr`); Phase 3 is partial (trivia only, 100 of a planned ~200; no WOTD or culture bank); Phase 4 (`data/exam_prep_fr.json`) is not started; Phase 5 is not started. The plan header still says "Phase 1 starting next". |

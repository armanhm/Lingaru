# Content Data Pipeline

> Most of Lingaru's learning content is authored by hand and checked into the repo. Some lives as JSON or CSV "banks" in `data/`, some as Python literals inside seed commands. Management commands load it into the database. This page lists every bank and seed command, the order to seed a fresh database, and how to add content for a new level or a new target language.

**Code:** `data/`, `backend/apps/*/management/commands/`, `scripts/build_dictionary_seed_fr.py` · **Spec:** [specs/content-data.md](../specs/content-data.md)

## Overview

```mermaid
flowchart LR
    subgraph data/ [data/ - JSON & CSV banks]
      T[topics_fr_*.json]
      GB[grammar_booster_fr.json]
      TR[discover_trivia_fr.json]
      JF[journal_fr.json]
      DC[dictionary_seed_fr.csv]
      CJ[conjugations_fr.json]
      SN[structured_notes.json]
      NF[notes_fr.json]
    end
    subgraph py [Python-literal seeds]
      L1[seed_content / seed_demo_data / seed_extended_content / seed_content_en]
      L2[seed_exam_* / seed_agents / seed_badges]
    end
    T -- seed_topics_fr --> C[(content: Topic, Lesson, Vocabulary, ReadingText)]
    GB -- seed_grammar_booster_fr --> G[(grammar: Category, Topic, DrillItem)]
    TR -- seed_discover_trivia_fr --> D[(discover: TriviaTemplate)]
    JF -- seed_journal_fr --> D2[(discover: DiscoverCard, magazine)]
    DC -- seed_dictionary_fr + LLM --> X[(dictionary: DictionaryCache)]
    CJ -- seed_conjugations_fr --> X
    CJ -- seed_conjugations --> C
    SN -- import_notes --> N[(notes: Note, NoteWord)]
    NF -- load_notes_fr --> N
    L1 --> C
    L2 --> O[(exam exercises, questions, agents, badges)]
```

**Direction of travel.** The canonical pattern, settled in the Grammar Booster refactor, is:

```
data/<feature>_<lang>.json  ->  seed_<feature>_<lang>.py  ->  update_or_create on a stable key
```

The JSON is reviewed in git, re-seeding costs nothing, and no LLM runs at seed time. The exception is the dictionary pre-warm, which fills a cache from the LLM by design. The content-and-cache plan (`docs/superpowers/plans/2026-06-27-content-and-cache-plan.md`) is moving the remaining Python-literal and LLM-generated content to this pattern.

## Key concepts

| Term | Meaning |
|---|---|
| Bank | A JSON or CSV file in `data/` that is the source of truth for one content type and language |
| Loader | A `seed_*` or `import_*` management command that reads a bank |
| Stable key | The field the loader upserts on (slug, `name_fr`, `note_number`, lemma). Never rename one casually. |
| `language` discriminator | Every content row carries `language` (`fr` or `en`). Loaders set it explicitly or rely on the model default (`fr`). |
| `_meta` | Header object in JSON banks (`language`, `title`, `description`, optional `cefr_level`). Loaders currently ignore it. |

## How it works

### Banks in `data/`

| File | Size | Shape | Loader | Upsert key | Target |
|---|---|---|---|---|---|
| `topics_fr_a1.json` … `topics_fr_c1c2.json` | 58 topics (12/11/13/12/10) | `{_meta{language, cefr_level, ...}, topics[{name_fr, name_en, icon, order, difficulty_level, description, vocabulary[], phrases[], reading{}, cultural_note}]}` | `seed_topics_fr` | `(name_fr, "fr")` | `content` Topic + Lessons (vocab, text, phrases) + Vocabulary + ReadingText |
| `grammar_booster_fr.json` | 8 categories, 59 topics | `{_meta, categories[{slug, name, icon, order, topics[{title, slug, cefr_level, summary, formula, explanation, examples, exceptions, common_mistakes, order, drills}]}]}` | `seed_grammar_booster_fr` | category slug, topic slug; drill prompt inside its topic | `grammar` Category + Topic, and DrillItem for the 27 topics with `drills` |
| `discover_trivia_fr.json` | 100 entries | `{_meta, entries[{slug, category, level, title, summary, fact_fr, fact_en, is_active?}]}` | `seed_discover_trivia_fr` | `(slug, "fr")` | `discover.TriviaTemplate` |
| `journal_fr.json` | 36 articles | `{_meta, entries[{slug, topic, level, title, summary, article_fr, article_en, vocabulary[], expressions[], grammar_points[]}]}` | `seed_journal_fr` | `content_json.magazine_slug` | `discover.DiscoverCard` (magazine articles of the News page) |
| `conjugations_fr.json` | 36 verbs | `{_meta, verbs[{verb, auxiliary, past_participle, present_participle, tenses{<tense>{<person>: form}}}]}` | `seed_conjugations_fr` (no LLM call) and `seed_conjugations` (the drill) | `("conjugation", "fr", infinitive)`; the drill: lesson and prompt | `dictionary.DictionaryCache`, `content.Question` |
| `dictionary_seed_fr.csv` | 3000 rows | `rank,lemma,part_of_speech` | `seed_dictionary_fr` (one LLM call per new lemma) | `("lookup", lemma)` | `dictionary.DictionaryCache` |
| `exam_speaking_writing_fr.json` | 60 exercises | `{_meta, exercises[{slug, section, cefr_level, title, instructions_fr, instructions_en, prompt_fr, prompt_en, duration_seconds or word_limit, time_limit_seconds, rubric}]}` | `load_exam_speaking_writing` | `content.practice_slug` | `exam_prep.ExamExercise` (practice) |
| `exam_reading_listening_fr.json` | 36 exercises, 126 questions | `{_meta, exercises[{slug, section, cefr_level, title, text_fr or passage_fr, text_en up to B1 in reading, questions[{prompt, options, correct_answer, explanation}]}]}` | `load_exam_reading_listening` | `content.practice_slug` | `exam_prep.ExamExercise` (practice and short test) |
| `exam/tcf/<ce\|co>_<level>.json` | 12 files, 234 questions | `{section, cefr_level, items[{bank_id, checked, checked_hash once checked, title, text_fr or passage_fr, questions[{prompt, options, correct_answer, explanation}]}]}` | `load_exam_tcf_bank` (see [The TCF question bank](#the-tcf-question-bank)) | `bank_id` | `exam_prep.ExamExercise` (exam only) |
| `structured_notes.json` | 80 notes, 1275 words | `{notes[{note_number, date, title, words[{word, definition, example}]}]}` | `import_notes` | `("en", note_number)` | `notes.Note` + `NoteWord` |
| `notes_fr.json` | 40 notes, 590 words | `{notes[{note_number, title, words[{word, definition, english, example}]}]}` | `load_notes_fr` | `("fr", note_number)`, then the word | `notes.Note` + `NoteWord` |

### Locating `data/`

- Loaders use either `Path(settings.BASE_DIR).parent / "data"` (topics, trivia, dictionary) or `Path(__file__).parents[5] / "data"` (grammar booster, notes).
- Both resolve to the repo root locally and to `/data` in Docker. The `Dockerfile` copies `backend/` to `/app`, `data/` to `/data` and `video/scripts/` to `/video/scripts/`.
- Most loaders accept `--path` to point at another file.

### Python-literal seed commands

| Command | App | Seeds | Re-run behaviour |
|---|---|---|---|
| `seed_content` | content | 2 FR starter topics (vocab, grammar rules, reading, questions) | Skips entirely if **any** `Topic` exists |
| `seed_demo_data` | content | FR topics 3-8, plus 12 Discover cards | Skips topics whose `name_fr` exists |
| `seed_extended_content` | content | FR topics 9-20 | Skips topics whose `name_fr` exists |
| `seed_content_en` | content | 5 EN topics, 25 lessons | Skips entirely if **any** EN `Topic` exists |
| `seed_questions_en` | content | One MCQ per EN vocab item | Skips lessons that already have questions |
| `seed_conjugations` | progress | "Conjugaison" topic plus 1080 conjugation questions, from `data/conjugations_fr.json` | Corrects in place: a question that exists keeps its id and takes the answer and explanation of the tables, a missing one is created, others are left alone. The learners' mistakes and attempts follow, for every question of the drill: a corrected answer, and right answers that were marked wrong |
| `seed_exam_exercises`, `seed_exam_all_levels` | exam_prep | CE/CO/EE/EO exercises A1-C2; the second one also loads the two practice files (`exam_speaking_writing_fr.json`, `exam_reading_listening_fr.json`) and the TCF banks | `get_or_create(section, level, title)`; edits are not applied (the banks update in place) |
| `seed_agents` (`--clear`), `seed_agents_en` (`--force`) | agents | Agent gallery and its EN fields | `update_or_create` by slug / fills empty `_en` fields |
| `seed_badges` | gamification | Badge definitions | `get_or_create` |
| `seed_news [--language fr\|en]` | discover | One news card per topic from that language's RSS sources (RSS only, nothing invented) | adds; a topic with no fresh item is skipped |
| `seed_flashcards [--username]` | progress | An SRS card for **every** vocabulary item for every user (or one user) | `get_or_create` |

### Seeding a fresh database (recommended order)

Run each command with `python manage.py <cmd>`, or `docker compose exec django python manage.py <cmd>` in Docker.

| # | Command | Why this position |
|---|---|---|
| 1 | `migrate` | Schema (some migrations also clean legacy data) |
| 2 | `createsuperuser` | Admin access |
| 3 | `seed_badges` | Gamification needs badge definitions before XP is awarded |
| 4 | `seed_agents` then `seed_agents_en` | Agent gallery (web and `/agents` in the bot) |
| 5 | *(optional)* `seed_content` | Must run **before** any other topic exists, or it skips |
| 6 | `seed_topics_fr --level all` | Canonical FR topics A1-C2 |
| 7 | *(optional)* `seed_demo_data`, `seed_extended_content` | Extra FR topics 3-20 (legacy) |
| 8 | `seed_conjugations` | Conjugation questions for practice. Run it again after a change of `conjugations_fr.json`: it corrects in place |
| 9 | `seed_content_en` then `seed_questions_en` | EN content. Run before anyone uses Our Notes add-to-srs or quiz, because those create an EN "Our Notes" topic and `seed_content_en` would then skip. |
| 10 | `seed_grammar_booster_fr` | Grammar lessons and drills, all from the JSON |
| 11 | `seed_exam_exercises` then `seed_exam_all_levels` | Exam content |
| 12 | `import_notes` then `load_notes_fr` | Our Notes library, English and French |
| 13 | `seed_discover_trivia_fr` then `seed_journal_fr` | Trivia bank and the magazine articles of the News page |
| 14 | `generate_feed` | First Discover cards; needs Vocabulary, GrammarRule and the trivia bank |
| 15 | `fetch_news --max 10` (or `seed_news`) | First news cards (network + LLM) |
| 16 | `seed_conjugations_fr` then `seed_dictionary_fr` (optionally with `--limit`) | The conjugation tables need no LLM call; the dictionary makes about 3000 calls and takes about 30 min, so it can run later or in stages |
| 17 | *(optional, per user)* `seed_flashcards --username <u>` | Puts every vocabulary item in a user's SRS deck |

The lesson videos are not in the repository, so no seed command brings them: see [Load a lesson video](#load-a-lesson-video).

After that, Celery beat keeps the Discover feed and news fresh. See [Discover and News](Discover-and-News.md).

## Data model

| Bank | Writes to |
|---|---|
| topics | `content.Topic`, `content.Lesson` (`vocab`, `text`, `grammar` for phrases), `content.Vocabulary`, `content.ReadingText` |
| grammar booster | `grammar.GrammarCategory`, `grammar.GrammarTopic`, `grammar.GrammarDrillItem` |
| trivia | `discover.TriviaTemplate` |
| journal | `discover.DiscoverCard` (magazine articles) |
| dictionary CSV | `dictionary.DictionaryCache(kind="lookup", source="seed")` |
| structured notes, French notes | `notes.Note`, `notes.NoteWord` |

For the per-model detail, see [Content and Lessons](Content-and-Lessons.md), [Grammar Booster](Grammar-Booster.md), [Discover and News](Discover-and-News.md), [Dictionary and Conjugator](Dictionary-and-Conjugator.md) and [Notes and My Notes](Notes-and-My-Notes.md).

## Configuration

| Item | Effect |
|---|---|
| `BASE_DIR` (settings) | Determines where `data/` is resolved |
| `GEMINI_*`, `GROQ_*` | Needed only for `seed_dictionary_fr`, `seed_news` and `fetch_news` |

## Working on it

### Add content at a new CEFR level (FR topics)

1. Create `data/topics_fr_<level>.json` with the same `_meta` and `topics[]` shape as the existing files.
2. Add the level code to `LEVELS` in `seed_topics_fr.py` (currently `a1, a2, b1, b2, c1c2`).
3. Run `seed_topics_fr --level <level> --dry-run`, then without `--dry-run`.
4. Use `--force` to rebuild the lessons of existing topics, or `--reset` to wipe the lessons of every topic in the file first.

### Add trivia, grammar lessons or notes

Edit the bank and re-run its loader:

| Bank | Re-run |
|---|---|
| Trivia | `seed_discover_trivia_fr` (`--force` to update existing slugs) |
| News magazine | `seed_journal_fr` (updates changed articles by itself) |
| Exam speaking and writing | `load_exam_speaking_writing` (updates changed exercises by itself) |
| Exam reading and listening | `load_exam_reading_listening` (the same), then `warm_exam_audio` for new passages |
| Grammar | `seed_grammar_booster_fr --force` (drills alone need no `--force`) |
| Notes, English | `import_notes` (always replaces words) |
| Notes, French | `load_notes_fr` (`--dry-run` first; keeps ids) |

Keep keys stable. Renaming a slug creates a new row and leaves the old one in place.

**`seed_grammar_booster_fr --force` empties what the file leaves out.** It writes every lesson field from the file, so `exceptions` and `common_mistakes` added in the admin are emptied on a topic whose entry in the file has none. A plain run does not touch an existing lesson.

**Before a grammar load on a database with learners,** list the drills the load will delete. The file owns the drills of every topic it lists with `drills`, and a drill is known by its prompt, so a drill added or reworded in the admin, or reworded in the file, is deleted and the answers to it lose their link. This prints each one with its number of answers and writes nothing:

```bash
python manage.py shell -c "
from apps.grammar.management.commands.seed_grammar_booster_fr import load_categories
from apps.grammar.models import GrammarDrillItem
for topic in [t for c in load_categories() for t in c['topics'] if 'drills' in t]:
    drills = GrammarDrillItem.objects.filter(topic__slug=topic['slug'], topic__language='fr')
    for d in drills.exclude(prompt__in=[x['prompt'] for x in topic['drills']]):
        print(topic['slug'], d.id, d.answers.count(), d.prompt)
"
```

If one of them matters, add it to the file first.

### The TCF question bank

`data/exam/tcf/` holds the reading (`ce_*.json`) and listening (`co_*.json`) questions for the full TCF practice test: one file per section and level, enough for three tests of 39 questions per section without a repeat (4 at A1, 8 at A2, 10 at B1, 9 at B2, 5 at C1, 3 at C2 in each test). Every text is original.

```bash
cd backend
python manage.py load_exam_tcf_bank --dry-run    # check and count, write nothing
python manage.py load_exam_tcf_bank --sample 2   # print two random items per file to read, write nothing
python manage.py load_exam_tcf_bank --read --section CE --level C1 --unchecked   # print items in order, write nothing
python manage.py check_exam_tcf_bank tcf-ce-c1-001 ce_c2   # mark items, or a whole file, as checked in the JSON
python manage.py load_exam_tcf_bank              # load; safe to run again
```

- **The checks are code** (`apps/exam_prep/question_bank.py`): four different choices, one right; lengths per level; a right answer that is not the only one copied from the text and does not stand out by its length; no two texts or questions that are nearly the same; French typography, no English. One problem anywhere and nothing is loaded.
- **`checked` is false until a person has read the item.** Read with `--read` (`--section`, `--level` and `--unchecked` narrow it), run `check_exam_tcf_bank` with the ids or files you read, commit the JSON and load again. No exam draws an unchecked item, and `warm_exam_audio` makes no clip for it.
- **A check belongs to one content.** `check_exam_tcf_bank` stores a hash of the id, title, text and questions in `checked_hash`. If any of them changes later, the bank is refused and the message names the item: read it again and check it again, or run the command with `--uncheck`. Checking a whole file also approves its changed items; the command names them, so read those again. Do not set `checked` by hand.
- **The JSON decides about the text and about `checked`.** Every load writes them again, so a change made to them in the admin is lost. Only `is_active` is left as it is: switch it off in the admin to hold an item back at once.
- **A listening text is at most 1000 characters** (`TTS_MAX_CHARS`) and is read by one voice, so it must be clear without hearing who speaks.
- **Bank rows never show in practice mode or in the short test.** The full test that will draw them is not switched on yet.
- **Never reuse a `bank_id`.** To retire an item, set it to unchecked (`check_exam_tcf_bank <bank_id> --uncheck`) and load. Never delete its row in the admin: that also deletes the answers learners gave to it. An item removed from its file keeps its row, and the next load sets the row to unchecked and prints how many there were. Never delete a whole file: a load only looks at the levels it has a file for, so the rows of a deleted file would stay checked.

### Load a lesson video

Our own videos are rendered in [`video/`](../../video/README.md) and are not in git: the MP4 and its cover live in the app's media store. After `npm run render -- <slug>`, put the video on its grammar topic:

```bash
cd backend
python manage.py load_lesson_videos ../video/out --dry-run     # what would be done
python manage.py load_lesson_videos ../video/out               # every script
python manage.py load_lesson_videos ../video/out --only <slug> # one script
```

For each `video/scripts/<slug>.json` it takes `<slug>-16x9.mp4` and `<slug>-16x9-cover.jpg` from the folder or a subfolder, finds the French topic named by the script's `lesson`, and reads the transcript from the script. The length and the size come from the video itself.

- **Safe to run again.** The same files change nothing. A new version replaces the old one, and the old files go once the new ones are saved. Topics the scripts do not name are never touched.
- **It never guesses.** Two versions of a file in the folder, a video and a cover from two folders, two scripts for one topic, a missing topic or file, a cut file or one that is not 16:9: each is named and skipped, the others are loaded, and the command ends with an error. If only one video is rendered, use `--only`.
- **The migrations and the grammar topics come first** (`migrate`, `seed_grammar_booster_fr`).

In Docker the image holds the scripts (`/video/scripts`), not the videos, so copy those into the container first. Build the image after a script changed: the transcript comes from the script in the image.

```bash
docker compose cp video/out django:/tmp/lesson-videos
docker compose exec django python manage.py load_lesson_videos /tmp/lesson-videos
```

To take a video off a topic, delete its row in the admin (Topic videos); its files go with it.

### Add a new target language (for example `es`)

1. Add the code to `LANGUAGE_CHOICES` in `backend/apps/users/constants.py`. Check every model whose `language` has `max_length=2`.
2. Add per-language prompts to `SYSTEM_PROMPTS` in `services/llm/prompts.py`.
3. Create the banks: `data/topics_<lang>_<level>.json`, `data/grammar_booster_<lang>.json`, `data/discover_trivia_<lang>.json`.
4. Write the loaders. The current loaders hard-code `language="fr"` and `fr` filenames. Either generalise them with a `--language` flag (preferred: one loader per content type) or copy them as `seed_<feature>_<lang>.py`.
5. Exam content is still Python literals and needs a bank first (plan Phase 4).
6. Check language-agnostic gaps: `DictionaryCache` rows are per language (unique `(kind, language, key)`), so write the new language's rows with its code; some bot commands do not filter by language.

### Regenerate the dictionary lemma list

```bash
python scripts/build_dictionary_seed_fr.py   # see script docstring for its venv
git add data/dictionary_seed_fr.csv
```

### Validate a bank before committing

Every JSON loader supports `--dry-run`. It parses the file, validates the required keys (and, for trivia, unique slugs) and prints a preview without writing.

## Known gaps

- About 7000 lines of content are still Python literals: `seed_content`, `seed_demo_data`, `seed_extended_content`, `seed_content_en` and `seed_exam_*`. `_topic_exists`, `_bulk_vocab` and `_bulk_questions` are copy-pasted between `seed_demo_data` and `seed_extended_content`.
- `seed_exam_exercises` and `seed_exam_all_levels` have identical loader logic, and edits never update existing rows.
- `seed_content` and `seed_content_en` skip globally if any (EN) topic exists, so the order matters.
- JSON loaders ignore `_meta.language` and hard-code `fr`. There are no EN banks.
- Removing an entry from a bank does not deactivate or delete its row.
- Two conventions locate `data/`. A single `settings.DATA_DIR` would be clearer.
- No CI step runs the loaders' `--dry-run` against the banks.
- `seed_topics_fr --level all` is not yet part of the deploy workflow; new content needs a manual run after deploy.
- Content plan status: Phase 1 (dictionary) is done; Phase 3 (Discover bank) is partial (trivia only); Phases 2, 4 and 5 are not started.

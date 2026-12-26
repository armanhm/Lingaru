# Spec: Grammar Booster

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Grammar Booster](../wiki/Grammar-Booster.md)

## 1. Purpose & scope

**In scope:**
- `backend/apps/grammar/`:
  - the grammar taxonomy (categories, topics)
  - drill items
  - drill and diagnostic sessions
  - SM-2 mastery
  - XP
  - the `seed_grammar_booster_fr` command
  - our lesson videos on topics, and the `load_lesson_videos` command
  - `data/grammar_booster_fr.json`

**Out of scope:**
- The legacy `content.GrammarRule` (used by Discover).
- XP and streak internals.
- Frontend rendering.

## 2. Requirements

| ID | Requirement |
|---|---|
| FR-1 | All taxonomy reads are scoped to `request.user.target_language` and to `is_active=True` topics. |
| FR-2 | The hub lists every category in the user's language that has at least one active topic. For each it gives `topic_count`, `mastered_count` (status `mastered`) and `avg_mastery` (mean of the user's mastery scores, with 0 for unstarted topics, rounded to 1 dp). |
| FR-3 | The hub picks `recommended_topic` as the first of: the earliest-due `GrammarMastery` (`next_review_at <= now`); the non-mastered mastery record with the lowest score; the first active topic in the user's language the user has not started; otherwise `null`. |
| FR-4 | The topic list supports filtering by `category` (slug) and `level`. Each item includes `drill_count` and the requesting user's `mastery` and `status`. |
| FR-5 | Topic detail is looked up by slug within the user's language and returns 404 if not found. It includes `drill_count`, so a client offers a drill only when the topic has drills (the topic page shows a calm line instead of the drill button when `drill_count` is 0). |
| FR-6 | Starting a drill session requires `topic_id` (400 otherwise), a topic in the user's language (404 otherwise) and at least one drill (400 otherwise). It returns at most 10 randomly ordered drills and records `mastery_before`. Each drill's `options` are mixed in this reply (`sampling.mixed`; also for a diagnostic), since the authored ones mostly list the right option first. The page keeps the reply, so a reload shows the same order. |
| FR-7 | Starting a diagnostic session uses up to 12 active topics at `user.target_level`. If there are fewer than 5, it uses 12 random active topics of any level. It returns one random drill per topic that has drills, and 400 if none do. |
| FR-8 | Submitting an answer to an owned, open session checks it on the server (see 5b), stores a `GrammarAnswer` with the verdict, and increments `session.score` when it is right. An `is_correct` sent by an old page is ignored. A drill item counts once per session: a repeat (a retry after a lost reply, a replay after a reload) is checked and answered, but neither stored nor scored. It returns 404 for another user's session or an unknown drill item, and 400 for a completed session. |
| FR-9 | Completing a session sets `completed_at`. For drill sessions it applies `update_mastery` and stores `mastery_after`. It awards XP when greater than 0 and marks the day (`record_activity`). Completing an already-completed session returns the stored summary without side effects. The session row is locked, here and when an answer is stored, so completing twice at the same moment also counts once. |
| FR-10 | `seed_grammar_booster_fr` validates the JSON and upserts categories by slug (`language="fr"`). It skips topics whose slug exists unless `--force`. `--reset` deletes the FR topics of the file's categories, except every topic with learner history (a `GrammarMastery` or `GrammarSession` row, which a delete would cascade away, or a `GrammarAnswer` to one of its drills, which would lose its link); the topics it keeps are rewritten in place from the JSON, as `--force` would. `--dry-run` writes nothing. The reset and the load run in one transaction. |
| FR-10a | A JSON topic may carry a `drills` list (see 5a). `seed_grammar_booster_fr` validates every drill before writing anything, then syncs each listed topic's drills whether the lesson was skipped or written: drills are matched by prompt inside their topic, a changed drill is updated in place (it keeps its id and its answer history), a new one is created and one no longer listed is deleted. A topic without a `drills` key keeps the drills it has. So the file owns the drills of every topic it lists with `drills`: drills added or edited in the admin on such a topic are replaced on the next run, and `"drills": []` removes them all. |
| FR-11 | The 11 starter topics that the retired `seed_grammar` command used to load (`passe-compose-avoir`, `passe-compose-etre`, `imparfait`, `futur-simple`, `direct-object-pronouns`, `indirect-object-pronouns`, `subjunctive-present`, `ne-pas`, `questions`, `definite-articles`, `partitive-articles`) are in the JSON with the same slug, category and order. A database that command filled keeps its topic ids, the id of every drill whose prompt did not change, and every mastery, session and answer row. 27 of the 90 starter drills were reworded, so they are new rows and answers to the old ones lose their link (tested with a frozen copy of the old data, which names them). |
| FR-12 | Migration `grammar.0003_fold_starter_topics_into_french_categories` moves the starter topics out of the 6 English-named categories (`tenses`, `pronouns`, `articles`, `negation`, `moods`, `structure`) into the French ones with French lessons, rewrites their English drill prompts in place (and the matching past `core.Attempt` prompts, so trap spotting still skips old spot-the-error answers), keeps topic and drill ids with all mastery, session and answer rows, and deletes the old categories once empty. Reverse is a no-op. |
| FR-13 | Topic detail includes `video`: our own lesson video, or `null`. The topic list does not mention it and costs no extra query; the detail costs the same number of queries with and without a video. |
| FR-14 | `load_lesson_videos <folder> [--only <slug>] [--dry-run]` puts finished videos on their French topics. It checks everything before it writes (both files there exactly once and in one folder, a whole 16:9 MP4, a whole JPEG, the topic, the script), names and skips what fails, loads the rest and then ends with an error. The same files again change nothing. New files are saved before the row names them, and the old ones are deleted after that, unless another topic's row names them. Deleting a row, or its topic, deletes its files under the same condition. |

## 3. Data model

| Model (table) | Field | Type | Constraints / notes |
|---|---|---|---|
| `GrammarCategory` (`grammar_categories`) | `name` | Char(100) | |
| | `slug` | Slug(120) | unique per `(slug, language)` |
| | `description` | Text | |
| | `icon` | Char(10) | emoji |
| | `order` | PositiveInt | |
| | `language` | Char(8) | fr or en, default fr, indexed |
| | *Meta* | | ordering `order, name` |
| `GrammarTopic` (`grammar_topics`) | `category` | FK GrammarCategory | cascade, related `topics` |
| | `title` | Char(200) | |
| | `slug` | Slug(200) | unique per `(slug, language)` |
| | `cefr_level` | Char(2) | A1..C2, default A2 |
| | `summary` | Char(300) | |
| | `explanation` | Text | markdown |
| | `formula` | Char(400) | |
| | `examples` | JSON list | `[{fr, en}]` |
| | `exceptions` | JSON list | |
| | `common_mistakes` | JSON list | `[{wrong, right, note}]` |
| | `order` | PositiveInt | |
| | `is_active` | Bool | |
| | `created_at` | DateTime | |
| | `language` | Char(8) | indexed |
| | *Meta* | | ordering `category__order, order, cefr_level` |
| `TopicVideo` (`grammar_topic_videos`) | `topic` | OneToOne | cascade, related `video` |
| | `video`, `cover` | File, Image | `lesson_videos/<slug>-<12 characters of the content's hash>.mp4` or `.jpg` |
| | `seconds`, `width`, `height` | PositiveSmallInt | read from the MP4's header |
| | `transcript` | JSON list | what is said, one line per caption |
| | `updated_at` | DateTime | |
| `GrammarDrillItem` (`grammar_drill_items`) | `topic` | FK | cascade, related `drills` |
| | `type` | Char(15) | `fill_blank`, `mcq`, `transform`, `error_detect`, `reorder` |
| | `prompt`, `correct_answer` | Text | |
| | `options` | JSON list | MCQ |
| | `explanation` | Text | |
| | `difficulty` | PositiveSmallInt | 1-5 |
| | `language` | Char(8) | indexed |
| `GrammarMastery` (`grammar_mastery`) | `user`, `topic` | FK | unique `(user, topic)` |
| | `attempts`, `correct_count` | PositiveInt | |
| | `mastery_score` | Float | 0-100 |
| | `last_drilled_at`, `next_review_at` | DateTime null | |
| | `interval_days` | Float | default 1.0 |
| | `ease_factor` | Float | default 2.5 |
| `GrammarSession` (`grammar_sessions`) | `user` | FK | |
| | `topic` | FK null | null for diagnostic |
| | `mode` | Char(12) | `drill` or `diagnostic` |
| | `score`, `total` | PositiveInt | |
| | `mastery_before`, `mastery_after` | Float null | |
| | `started_at`, `completed_at` | DateTime | ordering `-started_at` |
| | `items` | JSON null | `[{id, options}]`: the questions in order, with their choices as shown; null for a session begun before they were kept |
| `GrammarAnswer` (`grammar_answers`) | `session` | FK | cascade |
| | `drill_item` | FK | SET_NULL |
| | `user_answer` | Text | |
| | `is_correct` | Bool | |
| | `answered_at` | DateTime | |

JSON bank (`data/grammar_booster_fr.json`): `{_meta, categories: [{slug, name, icon?, order?, topics: [{title, slug, cefr_level, explanation, summary?, formula?, examples?, exceptions?, common_mistakes?, order?, drills?}]}]}`. `order` is a whole number (0 or more) and defaults to the topic's position in its category × 10; every topic in the file states it, and the file lists them in that order. `--force` writes every lesson field from the file, so a field the file leaves out is emptied.

## 4. API contract

Base path `/api/grammar/`. Every endpoint requires `IsAuthenticated`. None are paginated: the lists are complete. An unknown `category` or `level` matches nothing.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `hub/` | n/a | 200 `{categories: [{id, name, slug, icon, topic_count, mastered_count, avg_mastery}], recommended_topic: TopicList \| null, total_topics, total_mastered, due_for_review}` |
| GET | `categories/` | n/a | 200 `[{id, name, slug, description, icon, order, topic_count}]` |
| GET | `topics/?category=<slug>&level=<A1..C2>` | n/a | 200 `TopicList[]` |
| GET | `topics/<slug>/` | n/a | 200 `TopicDetail`; 404 `{"detail": "Topic not found."}` |
| POST | `sessions/start/` | `{topic_id?: int \| null, mode?: "drill" \| "diagnostic"}` | 201 `{session_id, mode, topic: TopicList \| null, items: DrillItem[]}`; 400 (missing topic_id, no drills); 404 (topic) |
| GET | `sessions/<session_id>/` | n/a | A session opened again. Open: 200 `{completed: false, session_id, mode, topic, position, score, items: [{id, type, prompt, options, difficulty, answer}]}`, in the order of the start; `answer` is null, or `{user_answer, correct, correct_answer, explanation}`; `position` is the first item without one, null when all have one. Finished: 200 `{completed: true, session_id, mode, topic, result}` (`result` as `complete/`, without `xp_earned`). `topic` is `{id, title, slug, cefr_level}` or null. 404 `session_not_found` when unknown or not the owner's; 410 `{code: "not_resumable", mode, topic}` when its questions were not kept or none is left |
| POST | `sessions/<session_id>/answer/` | `{drill_item_id: int, user_answer: str (blank ok, at most 2000 characters)}` | 200 `{ok: true, correct, spelling, running_score, user_answer, already_answered, correct_answer, explanation}` (`spelling`: the right spelling when the answer only missed accents, else null; for an item answered before, the first answer with its verdict, and `already_answered: true` when that was another answer than the one sent); 400 `code: session_over` when completed; 404 `code: session_not_found` or `item_gone` (also an item the session does not hold) |
| POST | `sessions/<session_id>/complete/` | n/a | 200 `{id, mode, score, total, accuracy, mastery_before, mastery_after, mastery_delta, new_status, completed_at, xp_earned?}` (`xp_earned` only on the first completion); 404; 410 `not_resumable`, as `GET sessions/<session_id>/`, when none of its items is left |

Shapes:

| Shape | Fields |
|---|---|
| TopicList | `id, title, slug, summary, cefr_level, formula, category_name, category_slug, category_icon, drill_count, mastery (0-100, 1 dp), status` |
| TopicDetail | TopicList + `explanation, examples, exceptions, common_mistakes, video` (TopicVideo \| null) |
| TopicVideo | `url, cover_url` (full addresses), `seconds, width, height, transcript` (list of lines) |
| DrillItem | `id, type, prompt, correct_answer, options, explanation, difficulty` |

## 5. Business rules & invariants

### 5a. Drills in `data/grammar_booster_fr.json`

A topic's optional `drills` list holds objects shaped like `GrammarDrillItem`:

```text
drills: [{type*, prompt*, correct_answer*, explanation*, difficulty, options}]
```

| Field | Rule |
|---|---|
| `type` | One of `fill_blank`, `mcq`, `transform`, `error_detect`, `reorder` |
| `prompt` | Non-empty; unique inside the topic (it is the drill's identity); a `fill_blank` prompt holds the blank `_____` |
| `correct_answer` | Non-empty |
| `explanation` | Non-empty, in French, speaking to the learner with "tu" |
| `difficulty` | Whole number 1 to 5 (default 1); the authored drills use 1 to 3 |
| `options` | `mcq` only: at least two distinct options, exactly one equal to `correct_answer` (the loader compares them with case, accents, spacing and a final stop left out), and `correct_answer` among them exactly as written (the Today session builder keeps an mcq only then); other types carry none (`null` is stored as an empty list) |

No other key is allowed (a misspelt key such as `dificulty` is an error). No en or em dash in any drill text. An invalid drill stops the load before anything is written.

A typed answer that only misses accents is right (5b), so a drill about an accent that 5b does not count as another word is authored as an `mcq`. The authored drills also keep every answer with a cedilla an `mcq` (a test checks it).

### 5b. Checking an answer

One check decides, on the server: `check_typed_grammar` and `check_choice` in `apps/core/grading.py`. The drill endpoint uses it, and so do Today and review for a question on a grammar point (see [core.md](core.md)), so a drill gets the same verdict in both places (#309). The drill page shows the verdict in the reply and checks nothing itself.

| Rule | Detail |
|---|---|
| Never matters | Case, outer and repeated spaces, final punctuation (`. , ; : ! ? …`), curly or straight apostrophes |
| Only accents differ | Right. `spelling` holds the right spelling (without its final punctuation), shown in one line: "Bien. Avec les accents : reçois." |
| The accent makes another word or form | Wrong, whichever side has the accent: a final `é`, `ée`, `és` or `ées` against the same letters without the accent ("mange" for "mangé"), and the pairs a/à, ou/où, la/là, du/dû, sur/sûr, des/dès. Checked for each word of the answer; an elided word is a word of its own ("qu'a" for "qu'à" is wrong) |
| Inside a hyphenated word | Each part is checked, one way only. An accent the learner adds that makes another word or form is wrong ("arrivé-t-il" for "arrive-t-il", "À-t-il" for "A-t-il", "Donne-là-moi" for "Donne-la-moi"). An accent left out is right, with the spelling shown ("la-bas" for "là-bas", "celui-la" for "celui-là") |
| Several blanks | An answer of single words split by commas ("ne, pas") takes the same words in the same order, split by spaces or commas, and nothing else; each word follows the rules above. A sentence that holds a comma is not such a list |
| `mcq` | The right option exactly: an accent counts. No `spelling` |

The page keeps its 350 ms pause before a verdict; the request runs inside it, so the learner waits longer only when the reply is slower than that. Focus goes to the card as the answer is sent, and after 1 second a quiet status line says the answer is being checked. The request gives up after 15 seconds.

What a failed answer does on the page:

| Reply | Page |
|---|---|
| None (offline, timeout) or a server error | An error with Retry, which sends the same answer |
| 400 `session_over`, 404 `session_not_found` | The drill has expired |
| 404 `item_gone`, or any other 400 or 404 | The question cannot be checked: the learner goes on with the others and can complete the drill. A removed item is not in `total`; one refused for another reason stays there and counts as not right |

### 5c. Scores and mastery

| Rule | Value |
|---|---|
| XP | `3 × score`, +10 when `total > 0 and score == total`; `activity_type = "grammar_<mode>"`; nothing awarded at 0 |
| Mastery delta | `+5 × correct − 3 × wrong`, clamped to [0, 100] |
| Status | `mastered`: score ≥ 80 and attempts ≥ 10; `practiced`: ≥ 50; `learning`: below 50 with attempts > 0; `not_started`: no attempts |
| SM-2 quality | `round(accuracy × 5)` |
| Interval | q < 3: 1 day; first session: 2 days; interval < 6: 6 days; otherwise `round(interval × ease, 1)` with the ease before the session (shared `sm2_update` in `apps/core/sm2.py`), at most 36,500 days |
| Ease | `max(1.3, ease + 0.1 − (5−q)(0.08 + (5−q) × 0.02))` |
| Drill session size | at most 10 items; diagnostic: at most 12 |
| Accuracy (response) | `round(score / total × 100, 1)` or 0 |

## 6. Background jobs

There are no Celery tasks.

| Command | Flags | Notes |
|---|---|---|
| `seed_grammar_booster_fr` | `--path`, `--force`, `--reset`, `--dry-run` | Loads `data/grammar_booster_fr.json` (path resolved relative to the repo root), and syncs the drills of each topic that has a `drills` list. `--dry-run` prints each topic's drill count. |

## 7. Dependencies

- `gamification.services.record_activity` and `safe_check_streak`.
- `users.User.target_language` and `target_level`.
- `data/grammar_booster_fr.json`.

## 8. Deviations / open questions

| # | Deviation |
|---|---|
| D-1 | Resolved (#100): the JSON is the only source of lessons and drills. All 59 topics have drills (442 in all, at least 6 a topic; a test checks that none is left without). The topic page still hides its drill button for a topic with none. |
| D-2 | Resolved (#90): category and topic slugs are unique per `(slug, language)` (migration `grammar.0004`), and the seed looks rows up in French only. |
| D-3 | Resolved (#90): the hub reads `GrammarMastery` filtered by `topic__language`. |
| D-4 | Resolved (#309, #128): the server checks the answers, counts a drill item once per session, and takes only the session's own items; at the end `score` and `total` count those that still exist. A session begun before `items` was kept still takes any item. |
| D-5 | Resolved (#94): the hub uses a filtered topics prefetch, `categories/` annotates its topic count, and diagnostic prefetches drills in one query. Each has a query-count test. |
| D-6 | `seed_grammar_booster_fr` deletes the drills no longer listed for a topic, which sets `GrammarAnswer.drill_item` to NULL in their history. A drill whose wording changes is a new drill (identity is the prompt). |
| D-7 | Resolved: `GrammarMastery.status` calls `scoring.status_for`, the one place for the thresholds. |
| D-8 | The `StartSessionView` docstring says "Returns 8-12 drill items", but the code caps at 10 (drill) or 12 (diagnostic). |

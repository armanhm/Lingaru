# Download your data and delete your account

Date: 2026-12-25. Solves issue #125. Settings had a dead button, "Delete account (coming soon)", and no way to get a copy of one's own work.

## What the learner sees

- **Settings, Security, "Your data":** one button. It saves a ZIP with readable JSON files, the learner's own files and a README in the language of the app.
- **Settings, Security, "Danger zone":** "Delete my account" opens the app's dialog. Step 1 lists what goes and what stays, and offers the download first. Step 2 asks for the current password and says once more that there is no way back. Then the account is gone, every device is signed out, and the sign-in page says so.

## Where a learner's data is

The code keeps this list too, in `backend/apps/users/data_map.py`. A test walks every model of the project and fails when a model, a field or a file is missing from it.

### Tables

| Area (file in the ZIP) | Tables | Export | Deletion |
|---|---|---|---|
| `profile.json`, `settings.json` | `users` | Everything but the password hash and the staff flags | Row deleted. This also unlinks the Telegram bot, whose only link is `telegram_id` |
| `words.json` | `progress_srs_cards`, `progress_review_log` (answers taken back included) | Words, meanings, schedule, every answer | Deleted |
| `practice.json` | `core_attempts`, `core_learner_point_states`, `practice_quiz_sessions`, `practice_quiz_answers`, `grammar_mastery`, `grammar_sessions`, `grammar_answers`, `progress_lesson_completions`, `media_pronunciation_attempts`, `gamification_mini_game_results` | Yes | Deleted |
| `daily_sessions.json` | `core_daily_sessions`, `core_practice_answers`, `core_review_sessions`, `core_followups`, `core_learner_profiles`, `core_topic_interests` | Yes | Deleted |
| `exams.json` | `exam_prep_sessions`, `exam_prep_responses`, `exam_prep_progress` | Texts with their marking. A failed marking says only that it failed, not the technical error | Deleted |
| `chats.json` | `assistant_conversations`, `assistant_messages`, `assistant_image_queries`, `agents_run`, `agents_coach_sessions`, `agents_coach_rounds` | Yes | Deleted |
| `notes.json` | `my_notes_mynote` | Yes | Deleted, a note shared by its address too |
| `memory.json` | `memory_notes`, `memory_extraction_log` | Notes, and when the app looked for one. Not the model's raw reply, which can hold an error text | Deleted |
| `mistakes.json` | `progress_mistakes` | Yes | Deleted |
| `progress.json` | `gamification_user_stats`, `gamification_xp_transactions`, `gamification_user_badges` | XP, streak, badges | Deleted |
| `documents.json` | `documents_document` | Title, type, dates, the file | Deleted |
| none | `documents_chunk` (text pieces and their embeddings: the app's vector store) | No: a machine copy of the document, which is given | Deleted |
| `discover.json` | `discover_user_history`, `discover_user_trivia_seen` | Which cards were seen, and when | Deleted |
| none | `django_admin_log` | No: the notes of the staff | Entries made by the account go with it. Entries about the learner's rows stay as the staff's log, without the name or text they quoted. So do entries about any learner's row that was deleted before: nothing tells whose it was |
| none | `django_session` | No | The account's sessions deleted |
| none | links to groups and permissions | No | Deleted |

### Files

| Where | What | Export | Deletion |
|---|---|---|---|
| `media/documents/` | Uploaded documents | Yes | Deleted |
| `media/image_queries/` | Pictures sent to the assistant or the bot | Yes | Deleted |
| `media/pronunciation/` | Recordings (kept 30 days) | Yes | Deleted |
| `media/audio/` | Spoken audio, shared by all learners. A clip knows its text and voice, not who asked for it | No | **Stays**, with the text that was read (the dialog and the README say so), and is pruned 90 days after it was last played |
| `media/lesson_videos/` | Course material | No | Stays |

### Caches, queues, memory of a process

| Where | What | Deletion |
|---|---|---|
| `memory:context:*` | The assembled learner context, 60 seconds | Deleted |
| `core:ai-learner:*` | "This day's AI call was used", 2 days | Deleted |
| `throttle_*` | Times of requests, an hour at most | Deleted |
| `core:practice-queue:*` | A number, 3 minutes | Runs out |
| Weather, dictionary, conjugation and AI quota caches | Shared, no learner in them | Stay |
| Celery queue | Messages carry row ids only | A task that finds no row stops quietly |
| Celery results | The exam marking used to return its feedback, which was kept for a day | No longer stored: nothing reads it |
| The bot's process | Ids of the open chat or quiz | Point at nothing. The next message says the chat is lost |
| Container logs | Row ids and counts, never learner text. `/start` in the bot logged the user name and the Telegram id: now the row id only | Rotate |

### On the learner's device

Tokens, the session storage, unsent flashcard answers, the word of the day and the cached weather are removed on the device the account is deleted from. Another device loses its access at its next request.

### Outside the app

Texts already sent to an AI or voice provider, and messages in Telegram, cannot be taken back from here. The nightly database backups are deleted after 14 days by default (`docs/wiki/Deployment-and-Operations.md`), and those made before a deploy are kept by number. So the dialog says that backups may hold the data until newer ones replace them.

## The export

`GET /api/users/me/export/` streams the ZIP while it is made. Nothing is stored on the server.

- **Memory:** rows come from the database in portions and files in pieces of 64 KB.
- **Time:** the web worker is stopped when it gives no sign of life for 30 seconds. The export gives one with every piece (`config/heartbeat.py`, `gunicorn.conf.py`). nginx takes the stream as fast as it comes, so a slow connection does not hold a worker.
- **Only one's own:** every query starts at the learner's own id, and the fields given are listed by name. A new field is therefore never given by accident; the test asks for a decision.
- **A missing file** is named in the README, which is written last.
- **An export that breaks off** has already answered 200, so it looks like a success. The page saves the file only when the ZIP has its end (`lib/wholeZip.js`), otherwise it says that no file was saved, and the last step of the deletion says it once more.
- **5 an hour** per account.

| Approach | Trade-off |
|---|---|
| **Stream it (chosen)** | Nothing private lies on the server and no clean-up is needed. One request is busy as long as it runs. |
| Make it in the background and keep it for a day | Survives a lost connection, but a full copy of a person's data lies on the disk and needs its own access check, clean-up and message. |

## The deletion

`POST /api/users/me/delete/` with `password`. Success is 204.

1. Refused for staff and superusers (403). A wrong password is a 400 with a code, not a 401, so the browser does not take it for a lost session. 10 tries an hour per account.
2. One transaction: lock the user row, write the names of the learner's files into `users_leftover_files`, clear the quotes in the staff's log, delete the rows. The lock makes any request that is adding a row at that moment wait, and then fail on its missing learner. If one slipped in before, the database refuses the commit and the deletion is tried again, up to three times.
3. After the commit: delete the files, then their names from the list. Every upload has a name of its own, so a new file is never taken for an old one. What cannot be deleted stays on the list, is tried again every hour, and is reported in the log by number. `manage.py leftover_files` shows the list to the operator.
4. Tokens carry the user's id. Without the row no token is good, on any device, from the next request on. The refresh endpoint answers 401 for a deleted account (it answered 500).

**Without a password.** An account made by the bot has none, and cannot sign in on the web. If such an account ever has a web session, it confirms by typing its user name.

**Work in progress.** `User.save()` never inserts a row that existed before: Django would otherwise bring back an account deleted while a request was saving it. The document task now updates its row instead of saving it, for the same reason. An upload whose row is refused takes its file with it. The exam tasks stop quietly when their session is gone.

**A lost answer.** The deletion worked and the answer never came. The next try gets a 401 with the code `user_not_found`, and the client loads the sign-in page anew. A note in the session storage, without a name in it, survives that, is shown once and is dropped when someone signs in. Any other 401 leaves no note.

**The admin** uses the same deletion, so files do not stay behind there either. Deleting a document or a picture there takes its file along too, one or many.

**Files without a row.** `manage.py leftover_files --orphans --remove` deletes nothing when the database knows no file of a folder that has some: it may be an empty or a wrong one. `--trust-database` says that it is right.

**The media volume.** Only the web container had it. The hourly retry runs in the worker, and the bot stores pictures, so both get it in `docker-compose.yml`.

## Not in this step

Export or deletion from the Telegram bot, a waiting period with undo, choosing parts of the export, importing a ZIP.

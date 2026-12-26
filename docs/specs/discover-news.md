# Spec: Discover and News

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Discover and News](../wiki/Discover-and-News.md)

## 1. Purpose & scope

**In scope:**
- `backend/apps/discover/`:
  - the Discover feed (word, grammar and trivia cards)
  - the trivia bank
  - the News surface (RSS pipeline, LLM rewrite) and its magazine articles
  - interaction tracking and XP
  - Celery tasks and management commands
- The routes mounted at `/api/discover/` and `/api/news/`.

**Out of scope:**
- Vocabulary and GrammarRule authoring (the `content` app).
- LLM provider internals.
- The Telegram `/news` formatter (see [telegram-bot.md](telegram-bot.md)).

## 2. Requirements

| ID | Requirement |
|---|---|
| FR-1 | `cards.generate_daily_cards()` (the daily task) produces, for every distinct `User.target_language` (or `["fr"]` when there are no users), at most one `word`, one `grammar` and one `trivia` card. A generator that raises or returns `None` is skipped and logged. |
| FR-2 | Word cards come from a random `content.Vocabulary` with `language=lang`. The headword is `english` for `en` and `french` otherwise. The summary is `"<headword>, <translation>"`. |
| FR-3 | Grammar cards come from a random `content.GrammarRule` with `language=lang`. The summary is the first 200 characters of the explanation. |
| FR-4 | Trivia cards are copied from a random active `TriviaTemplate` with `language=lang` that is not already in the feed (a trivia card of that language with the same `content_json.template_id`, or, for older cards without it, the same title). No LLM is called. When the bank for `lang` is empty, no trivia card is made. When every template is in the feed, the daily card (`generate_daily_trivia_card`) takes the active template whose last card is oldest; generate-more makes none. |
| FR-5 | Word, grammar and trivia cards expire 24 h after generation. News cards expire 7 days after generation. |
| FR-6 | The feed lists every non-news card in the user's `target_language`, whether expired or not. Each card carries `seen` and `interacted` booleans for the requesting user. Ordering is `seen` ascending, then `generated_at` descending. |
| FR-7 | A user's first interaction with a card creates or updates `UserDiscoverHistory(interacted=True)` and awards 3 XP. Later interactions award 0. The page sends it once, and again the next time the card is turned when it failed. |
| FR-8 | `fetch_real_news()` reads each configured RSS source (each item carries its source's `language`) and skips entries with no link, no title, or a link already stored as a news `source_url`. It takes at most 3 items from a `preferred` source and 1 from any other (or `limit_per_source` when given), then shuffles the result. |
| FR-9 | `adapt_news_for_learners(item)` sends the headline and summary to the LLM with `ADAPT_SYSTEM_PROMPT` (French items) or `ADAPT_SYSTEM_PROMPT_EN` (English items; same keys, with `article_en` as the text and `article_fr` its French translation). Code fences are stripped before parsing the JSON. It returns `None` on an LLM or parse failure. |
| FR-10 | `save_adapted_card()` stores a `news` card in the item's language with `source_url` and `content_json` containing `article_fr, article_en, vocabulary, expressions, grammar_points, source_name, source_id, source_domain, published_at` (the feed date, ISO 8601 UTC, or null). The topic must be in `NEWS_TOPIC_SLUGS`, else the source default. The level must be a CEFR level (A1 to C2, uppercased, first 2 characters): the LLM's, else the source's, else `B1`. The title is clamped to 300 characters and falls back to the headline (first 90 characters) when missing or not text. |
| FR-11 | `run_news_pipeline(max_total)` processes at most `max_total` fresh items per language and returns `(created, skipped)`. |
| FR-12 | `news.generate_news_cards(language=, topic=, count=)` is RSS only. For a language with no RSS sources it returns `[]` without fetching (`fr` and `en` have sources). Otherwise it reads only that language's sources, once, up to `count` items per source: `sources_for(language, topic)`, the topic's sources in that language, or all of them when the topic is missing, unknown or matches no source of the language; then rewrites fresh items in order until `count` cards are saved, trying at most `2 * count` items. A feed error, no fresh item or a failed rewrite yields fewer cards or `[]`; nothing is invented. Errors are logged by type only. |
| FR-13 | News list and detail are limited to `type="news"` and the user's `target_language`. The list also excludes expired cards. Opening the detail view marks the card seen and awards no XP. Order of the list: unseen before seen, whatever the dates; in each of the two, real news first, the newest first, then the magazine articles (FR-17), nearest the learner's level first (`learner_level`), then the latest loaded. Articles loaded in one run keep the order of the file; one added to the file later comes before the older ones of its level. |
| FR-14 | `seed_discover_trivia_fr` loads `data/discover_trivia_fr.json` into `TriviaTemplate`, keyed on `(slug, "fr")`. It skips existing slugs unless `--force`. It validates the required keys and that slugs are unique within the file. |
| FR-15 | `pick_trivia_template(user, lang)` picks among active templates not in the feed (FR-4): one the user has not seen when one exists, otherwise any of them, or `None`. `generate_trivia_card_from_bank` re-checks the feed in a transaction with `select_for_update()` on the template (no card if it is now in the feed) and records `UserTriviaSeen`. |
| FR-16 | `cards.generate_learner_cards(user, rounds)` (generate-more) makes `rounds` of word, grammar and trivia cards in `user.target_language` only, with trivia from `generate_trivia_card_from_bank`. It does not scan other learners' languages. |
| FR-17 | **Magazine.** `seed_journal_fr` loads `data/journal_fr.json`: 36 timeless articles written by AI for Lingaru, one per topic (all but `misc`) at A2, B1, B2 and C1. Each is a `news` card in French with no expiry, no `source_url` and its slug in `content_json.magazine_slug`, which is what tells it from real news (`magazine.is_magazine`). The loader checks the whole file first (exact keys, topic, level, list sizes, no en or em dash, unique slugs, every word and expression occurs in the article) and writes nothing when something is wrong. It finds a card by its slug, updates changed fields in place (the id, `generated_at` and learners' history stay), never touches other cards, and keeps and names a card whose entry left the file. |
| FR-18 | The API gives `is_magazine` in the list and the detail. The list shows "Background" ("Article de fond") after the topic; the article shows "Background article, written by AI for Lingaru" ("Article de fond, écrit par une IA pour Lingaru") where news has its source, and no day; the daily session shows the same line under the article's title (`is_magazine` in its `article`); the chat widget is titled "Article de fond" and says "Écrit par une IA"; the bot shows the same line as the article. |
| FR-19 | Other readers. The daily session takes a fresh article when there is one, else a magazine article at the level nearest the learner's (`magazine.nearest_level`), not used in the last 14 days. The bot's `/news` picks an unseen live article, else an unseen magazine article nearest the learner's level, else what it picked before. The fetcher's dedupe reads `source_url` only, so the magazine never holds back a fresh item. The nightly prune skips cards without an expiry, and `seed_news --clear` and `fetch_news --clear` spare the magazine. |

## 3. Data model

### `DiscoverCard` (`discover_cards`)

| Field | Type | Constraints / notes |
|---|---|---|
| `type` | Char(10) | choices `news`, `word`, `grammar`, `trivia` |
| `title` | Char(300) | |
| `summary` | Text | default "" |
| `content_json` | JSON | default `{}`; shape depends on type (below) |
| `source_url` | URL(500) | null; RSS news only |
| `image_url` | URL(500) | null |
| `generated_at` | DateTime | default now |
| `expires_at` | DateTime | null: never expires (magazine articles) |
| `topic` | Char(12) | choices `politics, sports, culture, economy, science, tech, society, environ, world, misc`; blank allowed |
| `level` | Char(2) | CEFR hint, blank allowed |
| `language` | Char(8) | choices `fr`, `en`; default `fr`; **indexed** |

Meta: ordering `-generated_at`. Property: `is_expired`.

`content_json` shapes:

| type | keys |
|---|---|
| word | `french, english, pronunciation, example, gender, part_of_speech` |
| grammar | `explanation, formula, examples, exceptions` |
| trivia | `fact_fr, fact_en, template_id` (`template_id` from #99 on) |
| news | `article_fr, article_en, vocabulary[{french, english, pos, example_fr}], expressions[{fr, en, note}], grammar_points[{title, explanation, example_fr}]`, plus `source_name, source_id, source_domain` for RSS cards and `published_at` from #99 on; `magazine_slug` instead of these for a magazine article |

### `TriviaTemplate` (`discover_trivia_templates`)

| Field | Type | Notes |
|---|---|---|
| `slug` | Slug(100) | indexed |
| `language` | Char(8) | indexed, default `fr` |
| `title` | Char(300) | |
| `summary` | Text | |
| `fact_fr` | Text | required |
| `fact_en` | Text | |
| `level` | Char(2) | CEFR |
| `category` | Char(40) | free-form |
| `is_active` | Bool | indexed, default true |
| `created_at` / `updated_at` | DateTime | |

Unique `(slug, language)` (`unique_trivia_slug_per_lang`). Ordering `language, slug`.

### `UserTriviaSeen` (`discover_user_trivia_seen`)

- Fields: `user` FK (cascade, related `trivia_seen`), `template` FK (cascade, related `seen_by`), `seen_at`.
- Unique `(user, template)`.

### `UserDiscoverHistory` (`discover_user_history`)

- Fields: `user` FK (cascade, related `discover_history`), `card` FK (cascade, related `view_history`), `seen_at`, `interacted` Bool.
- Unique `(user, card)`.

## 4. API contract

All endpoints require JWT authentication (`IsAuthenticated`). All are language-scoped by `request.user.target_language` unless noted otherwise.

### `GET /api/discover/feed/`

- **Query:** `page`.
- **200:** `{count, next, previous, results: DiscoverCard[]}`, 20 per page.
- **DiscoverCard fields:** `id, type, title, summary, content_json, source_url, image_url, generated_at, expires_at, topic, level, language, seen, interacted`.
- **Scope:** excludes `type="news"`.

### `POST /api/discover/generate-more/`

- **Body:** `{"rounds": int}` (optional, default 3, clamped to 1..5; invalid values become 3).
- **200:** `{generated: int, rounds: int, cards: DiscoverCard[]}`.
- **Language:** the requester's `target_language` only (FR-16).

### `POST /api/discover/cards/<card_id>/interact/` (alias `POST /api/news/<card_id>/interact/`)

- **Body:** none.
- **404:** the card is not in the user's language.
- **200, first time:** `{"already_interacted": false, "xp_earned": 3, "total_xp": int}`.
- **200, repeat:** `{"already_interacted": true, "xp_earned": 0}`.

### `GET /api/news/`

- **Query:** `topic` (optional slug), `page`.
- **Scope:** `type=news`, language-scoped, `expires_at` null or in the future.
- **200:** `{count, next, previous, results: NewsList[], topics: [{topic, count}]}`, 24 per page: the usual page, with `topics` beside it.
- **NewsList fields:** `id, title, summary, topic, level, source_url, source_name, source_domain, is_magazine, image_url, generated_at, read_minutes, seen, interacted, in_today_session`. `source_name` and `source_domain` are empty for a magazine article.
- `read_minutes` = max(1, round(words in `article_fr` / 130)).
- `topics` counts the same live (non-expired) news cards as the list, before the topic filter.

### `GET /api/news/<pk>/`

- **200:** NewsDetail with `id, title, summary, topic, level, source_url, source_name, source_domain, is_magazine, image_url, generated_at, article_fr, article_en, vocabulary, expressions, grammar_points, read_minutes, seen, interacted`.
- **404:** `{"detail": "Not found."}`.
- **Side effect:** creates a `UserDiscoverHistory` row (seen).

### `POST /api/news/generate/`

- **Body:**
  - `topic`: optional; a known slug reads that topic's RSS sources in the learner's language, anything else reads all of that language's sources.
  - `count`: default 3, clamped to 1..5 (invalid values become 3).
- **201:** `{generated: int, cards: NewsDetail[]}`.
- **503:** `{"detail": "No new articles from the news sources right now."}` when no card was created (nothing fresh, feed or rewrite failure, or a language with no sources).
- **Language:** `request.user.target_language`, passed explicitly to `generate_news_cards`.

## 5. Business rules & invariants

| Rule | Value |
|---|---|
| Discover interaction XP | 3, once per (user, card), `activity_type="discover_interact"`, `source_id=str(card.pk)` |
| Card expiry | word, grammar, trivia: 24 h; news: 7 days; magazine articles: never |
| News dedupe | by exact `source_url` among existing news cards (no DB constraint) |
| RSS per-source cap | `preferred`: 3, others: 1 |
| LLM input caps | title ≤ 280 characters, summary ≤ 1200 characters |
| Pipeline batch size | `max_total=10` per scheduled run |
| Valid news topics | `politics, sports, culture, economy, science, tech, society, environ, world, misc` |
| Magazine content | explainers, not news: only well established facts, no recent events, no office holders, no figures that change every year, no invented people, quotes or sources; politics neutral |
| Magazine length (`article_fr`) | A2 120 to 150 words, B1 180 to 230, B2 260 to 330, C1 350 to 430 |
| Trivia seed idempotency | keyed on `(slug, "fr")`; `--force` overwrites; removing an entry from the JSON does not deactivate it |

## 6. Background jobs

| Name | Type | Schedule / usage | What it does |
|---|---|---|---|
| `discover.generate_daily_feed` | Celery task | 03:15 UTC (beat crontab) | `generate_daily_cards()`; returns the count |
| `discover.fetch_real_news_pipeline` | Celery task | 07:00 and 19:00 UTC, `max_total=10` | `run_news_pipeline`; returns `{created, skipped}` |
| `generate_feed` | mgmt cmd | manual | same as the daily task |
| `fetch_news [--max N] [--clear]` | mgmt cmd | manual | runs the RSS pipeline; `--clear` deletes the news cards first, but not the magazine |
| `seed_news [--language fr\|en] [--clear]` | mgmt cmd | manual | `generate_news_cards(language=..., topic=t, count=1)` per topic except `misc` (default `fr`); a topic with no fresh item is skipped; `--clear` deletes that language's news cards first, but not the magazine |
| `seed_discover_trivia_fr [--path] [--force] [--dry-run]` | mgmt cmd | after deploy | loads the trivia bank |
| `seed_journal_fr [--path] [--dry-run]` | mgmt cmd | after deploy, and after a change of the file | loads the magazine articles (FR-17) |

## 7. Dependencies

- **Apps:** `content` (`Vocabulary`, `GrammarRule`), `users` (`target_language`), `gamification` (`record_activity`).
- **Services:** `services.llm.factory.create_llm_router` (the news rewrite, with `ADAPT_SYSTEM_PROMPT`).
- **Libraries:** `feedparser`.
- **External:** the 16 RSS endpoints in `apps/discover/sources.py` (11 French, 5 English: BBC News and NPR).
- **Data:** `data/discover_trivia_fr.json`, `data/journal_fr.json`.

## 8. Deviations / open questions

| # | Deviation |
|---|---|
| D-1 | Resolved (#95): `discover.prune_old_cards` deletes cards 30 days after expiry (`RETENTION_DISCOVER_CARD_DAYS`), keeping cards a daily session points at and news a learner opened. See [Retention](../wiki/Deployment-and-Operations.md#retention). |
| D-2 | Resolved (#99): `generate-more` makes cards in the requester's language only. |
| D-3 | Resolved (#99): generate-more uses the per-user picker, and both pickers skip templates already in the feed. The per-user path re-checks under a row lock, so simultaneous requests do not copy the same template. |
| D-4 | Resolved (#99): `POST /api/news/generate/` passes `request.user.target_language`. |
| D-5 | Resolved (#99): news is RSS only (the magazine of FR-17 is reviewed in git, labelled and is not news); the LLM-synthetic layer, the curated mock articles, the `news_generator` prompts and `seed_news_en` are gone. English learners get news from five English feeds (BBC News, NPR). |
| D-6 | Resolved (#99): the synthetic layer is gone. |
| D-7 | Resolved (#99): see FR-10. |
| D-8 | Resolved (#99): topic counts leave out expired cards. |
| D-9 | Resolved (#250 and the fetcher dedupe): `discover_news_idx`, `discover_lang_gen_idx` and `discover_type_url_idx` exist, and the fetcher looks up only the candidate URLs. |
| D-10 | The interact endpoint uses get-or-create and a separate award without a transaction, so concurrent first interactions may award twice. |
| D-11 | There is no EN trivia bank. `seed_discover_trivia_fr` hard-codes `language="fr"` and ignores `_meta.language`. |
| D-12 | Resolved (#99): `seed_news` is RSS only and says so. |
| D-13 | The News page asks for the first 24 articles only. With the whole magazine loaded, the rest is reached through the topic chips. English learners have no magazine. |

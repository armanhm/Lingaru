# Discover and News

> Discover is the "Explore" feed of bite-sized cards: Word of the Day, Grammar Tip and Trivia. News is a separate reading surface that takes real headlines from curated RSS feeds in the learner's language (French or English) and has an LLM rewrite them at B1-B2, with vocabulary, expressions and grammar points pulled out. When the headlines have expired, 36 timeless magazine articles keep every topic filled for learners of French. Both are stored as `DiscoverCard` rows, shared by every learner of a given target language.

**Code:** `backend/apps/discover/` · **Spec:** [specs/discover-news.md](../specs/discover-news.md)

## Overview

```mermaid
flowchart TB
    subgraph Sources
      V[(content.Vocabulary)]
      G[(content.GrammarRule)]
      T[(TriviaTemplate<br/>from data/discover_trivia_fr.json)]
      MAG[(Magazine articles<br/>data/journal_fr.json)]
      RSS[16 curated RSS feeds, 11 FR and 5 EN<br/>sources.py]
    end
    subgraph Generators
      W[generate_word_card]
      GR[generate_grammar_card]
      TR[trivia.generate_daily_trivia_card]
      NF[news_fetcher: fetch + LLM rewrite]
    end
    V --> W
    G --> GR
    T --> TR
    RSS --> NF
    W & GR & TR --> DC[(DiscoverCard)]
    NF --> DC
    MAG -- seed_journal_fr --> DC
    DC --> FEED[/api/discover/feed/]
    DC --> NEWS[/api/news/]
    DC --> BOT[/news Telegram command/]
```

| Surface | Card types | Endpoint prefix |
|---|---|---|
| Discover feed | `word`, `grammar`, `trivia` | `/api/discover/` |
| News | `news` | `/api/news/` |

## Key concepts

| Term | Meaning |
|---|---|
| `DiscoverCard` | One displayable card. Global (not per-user) and scoped by `language`. |
| Daily feed | One word, one grammar and one trivia card per active target language, made by Celery at 03:15 UTC |
| Trivia bank | Hand-authored `TriviaTemplate` rows loaded from JSON. A template is copied into a `DiscoverCard` when picked. |
| News pipeline | RSS fetch, then LLM rewrite, then save as a `news` card. Runs twice a day in Celery or on demand. News is RSS only: no article is invented. |
| Magazine | 36 background articles written by AI for Lingaru and reviewed in git: explainers, not news. They never expire, say where they come from and come after real news. |
| History | `UserDiscoverHistory(user, card)` records which cards a user has seen or interacted with. It drives "unseen first" ordering and the one-time XP award. |

## How it works

### Discover feed generation (`cards.py`)

`generate_daily_cards()` collects the distinct `User.target_language` values, falling back to `["fr"]` if there are none. For each language it runs three generators:

| Generator | Source | Card content (`content_json`) | Expiry |
|---|---|---|---|
| `generate_word_card(lang)` | random `content.Vocabulary` in `lang` | `french, english, pronunciation, example, gender, part_of_speech`. The title is the target-language headword (English for `en`, French otherwise). | 24 h |
| `generate_grammar_card(lang)` | random legacy `content.GrammarRule` in `lang` | `explanation, formula, examples, exceptions`; summary is the first 200 characters of the explanation | 24 h |
| `generate_trivia_card(lang)` | `trivia.generate_daily_trivia_card`: random active `TriviaTemplate` in `lang` that is not already in the feed, else the one whose last card is oldest | `fact_fr, fact_en, template_id`; the card also copies the template's `title`, `summary` and `level` | 24 h |

- A failing generator is logged and skipped.
- If a language has no trivia bank (EN today), its trivia card is skipped. When every template is already in the feed (the shared bank is used up), the daily card takes the template shown longest ago, so it keeps coming.
- None of these generators call an LLM.

### Feed reading

- `GET /api/discover/feed/` returns every non-news card in the user's language. Expired cards are included on purpose, so the feed does not look empty.
- Each card is annotated with `seen` and `interacted` from `UserDiscoverHistory`.
- Ordering is unseen first, then `-generated_at`. Pages hold 20 cards.
- `POST /api/discover/generate-more/` runs `generate_learner_cards(user, rounds)`: `rounds` (default 3, clamped to 1..5) of word, grammar and trivia cards in the requester's language only, and returns the new cards. Its trivia goes through the per-user picker.
- On the frontend, Discover (`/discover`) is a Library page on the sky: a header with "Generate more" under it, then the postcards ([Frontend Design System](Frontend-Design-System.md)).

### Interacting

`POST /api/discover/cards/<id>/interact/` (also mounted as `/api/news/<id>/interact/`):

1. Get-or-create the history row with `interacted=True`.
2. The first interaction awards 3 XP (`activity_type="discover_interact"`).
3. Later calls return `already_interacted: true` with 0 XP.

### Trivia bank (Phase 3 of the content plan)

- `data/discover_trivia_fr.json` holds 100 entries, loaded with `python manage.py seed_discover_trivia_fr`. See [Content Data Pipeline](Content-Data-Pipeline.md).
- The feed is shared, so generate-more never copies a template into a second card while its card is still there (only the daily fallback above may). A trivia card stores `content_json["template_id"]`; older cards without it are matched on the title.
- `trivia.pick_trivia_template(user, lang)` picks among templates not in the feed, preferring ones the user has not seen (`UserTriviaSeen`). It returns `None` when every template is in the feed.
- `generate_trivia_card_from_bank(user, lang)` copies the template into a card and records it as seen. It re-checks the feed inside a transaction with `select_for_update()` on the template, so two requests at once cannot copy it twice. generate-more uses it; the daily task uses `generate_daily_trivia_card` (same feed check plus the fallback, no per-user tracking).

### News pipeline (`news_fetcher.py`)

```mermaid
sequenceDiagram
    participant B as Celery beat (07:00, 19:00 UTC)
    participant P as run_news_pipeline
    participant F as RSS feeds
    participant L as LLM router
    participant DB as DiscoverCard
    B->>P: fetch_real_news_pipeline(max_total=10)
    P->>F: feedparser.parse(each source)
    P->>DB: skip links already stored as news source_url
    loop each fresh item (<= max_total)
        P->>L: ADAPT_SYSTEM_PROMPT + headline + summary
        L-->>P: JSON {title, summary, topic, level, article_fr, article_en, vocabulary, expressions, grammar_points}
        P->>DB: create news card (7-day expiry, source_url, source_name, source_domain)
    end
```

- **Sources:** 16 feeds in `sources.py`. Each has a `language` (the learners it serves), a default `topic` (a slug of `NEWS_TOPIC_SLUGS`) and a `level`. A `preferred` source contributes up to 3 items per run; the others contribute 1.

  | Language | Feeds |
  |---|---|
  | `fr` (11) | France Info (preferred), Le Monde (Une, International, Politique, Economie, Sciences, Planete, Culture, Pixels), France 24, L'Equipe |
  | `en` (5) | BBC News World (preferred), BBC News Science & Environment, BBC News Technology, BBC News Entertainment & Arts, NPR News |

  Every source is used the same way: only the feed's headline and short summary are read, the model rewrites them, and the card keeps `source_url` so the learner can read the original. No article body is copied. The English feeds were checked by hand on 2026-12-19; VOA Learning English was left out because its feed stopped in March 2025.
- **Rewrite prompt by language:** `ADAPT_SYSTEM_PROMPT` for French items, `ADAPT_SYSTEM_PROMPT_EN` for English ones (learners of English whose first language is French). Both fill the same keys: for an English card `article_en` is the English text and `article_fr` its French translation, which is how the News page and the bot read it.
- **Batch size:** `max_total` caps the items of each language, so a scheduled run rewrites up to 10 French and up to 10 English items (in practice fewer: one item per source, three from a preferred one).
- **Item cleanup:** HTML is stripped from titles and summaries with a regex. Titles are capped at 280 characters and summaries at 1200 before they go to the LLM.
- **Checks on the rewrite:** the topic from the LLM is used if it is in `NEWS_TOPIC_SLUGS`, otherwise the source default. The level must be a CEFR level (A1 to C2): the LLM's, else the source's, else `B1`. The title is clamped to the 300-character column and falls back to the headline. The feed's published date is kept as `content_json["published_at"]` (ISO 8601, UTC, or null).

### On-demand news (`POST /api/news/generate/`)

`news.generate_news_cards(language=, topic=, count=)` gets the learner's `target_language` from the view and `count` (default 3, clamped to 1..5). It reads the language's RSS sources once (`sources_for(language, topic)`: the topic's sources in that language, or all of the language's sources for no, an unknown or an uncovered topic), taking up to `count` items from each source (so a topic with one source per language can still fill the request), then rewrites fresh items one by one until `count` cards are saved, with at most `2 * count` rewrite attempts.

This is real news only (Phase 3 of the content plan). Nothing is invented:

- A language with no RSS sources gets no card (today `fr` and `en` both have sources).
- When no item is fresh, the feed fails, or the rewrite fails, no card is made.
- The endpoint then returns 503 `{"detail": "No new articles from the news sources right now."}`; the News page shows a toast and keeps the articles it has (or its empty state).

### Magazine articles (`magazine.py`)

RSS articles expire after 7 days, so without a fetch the News page would be empty. `data/journal_fr.json` holds one timeless article per topic at A2, B1, B2 and C1 (how a two-round election works, why flamingos are pink), and `python manage.py seed_journal_fr` loads them as French news cards.

- **What makes one:** `content_json["magazine_slug"]`. It has no expiry date, no source and no `source_url`. `MAGAZINE` and `REAL_NEWS` are the two filters, `is_magazine(card)` the check.
- **Loading again** changes nothing, or updates a changed text in place: the card keeps its id and what learners have seen. RSS cards are never touched. An article taken out of the file stays in the database; the command names it.
- **Order:** unread news, then unread magazine articles, then what was read (news before the magazine again). Magazine articles go by level, nearest the learner's first, the topics in turn. The chat widget (the first of the list) and the bot's `/news` follow the same order.
- **Label:** "Background" after the topic in the list, "Background article, written by AI for Lingaru" on the article, in place of the source and the day. The daily session (under the title), the chat widget and the bot say it too.
- **Daily session and `/news`:** a fresh article wins; a magazine article near the learner's level is the fallback.

### News reading

- `GET /api/news/?topic=` lists non-expired news cards in the user's language, unseen first, real news before the magazine, 24 per page (`{count, next, previous, results}`), with the topic counts beside them as `topics`.
- `GET /api/news/<id>/` returns the full article and marks it seen (no XP).
- On the frontend, News (`/news`) is a Library page on the sky (the header holds the title, the level and the French topic chips, over the newsprint front page), and an article (`/news/:id`) is a Reading page whose marked words offer Look it up and Save to flashcards ([Frontend Design System](Frontend-Design-System.md)).

## Data model

| Model | Purpose | Key fields |
|---|---|---|
| `DiscoverCard` | Any displayable card | `type` (news, word, grammar, trivia), `title`, `summary`, `content_json`, `source_url`, `image_url`, `generated_at`, `expires_at`, `topic`, `level`, `language` |
| `TriviaTemplate` | Hand-authored trivia bank row | `slug`+`language` unique, `title`, `summary`, `fact_fr`, `fact_en`, `level`, `category`, `is_active` |
| `UserTriviaSeen` | Templates a user has seen | `user`+`template` unique, `seen_at` |
| `UserDiscoverHistory` | Seen and interacted state per card | `user`+`card` unique, `seen_at`, `interacted` |

## Configuration

| Setting | Effect |
|---|---|
| `CELERY_BEAT_SCHEDULE["generate-daily-discover-feed"]` | `crontab(hour=3, minute=15)` UTC |
| `CELERY_BEAT_SCHEDULE["discover-prune-old-cards"]` | `crontab(hour=4, minute=50)` UTC (retention, #95) |
| `CELERY_BEAT_SCHEDULE["fetch-real-news-morning" / "-evening"]` | `crontab(7:00)` and `crontab(19:00)` UTC, `max_total=10` |
| `GEMINI_*`, `GROQ_*` | LLM router used for the news rewrite |
| `sources.RSS_SOURCES` | code constant: the feed list, topics and preferred flag |
| `CARD_EXPIRY_HOURS = 24`, `NEWS_CARD_LIFETIME_DAYS = 7` | module constants |

## Working on it

| Task | Command |
|---|---|
| Seed the trivia bank | `python manage.py seed_discover_trivia_fr [--dry-run] [--force]` |
| Load the magazine articles | `python manage.py seed_journal_fr [--dry-run]` |
| Make today's feed now | `python manage.py generate_feed` |
| Pull real news now | `python manage.py fetch_news [--max 10] [--clear]` |
| Seed one article per topic | `python manage.py seed_news [--language LANG] [--clear]` (`LANG` is `fr`, the default, or `en`): one card per topic from that language's RSS sources (network and LLM needed); a topic with no fresh item is skipped. `--clear` deletes that language's news first (never the magazine). |
| Tests | `pytest apps/discover` |

- **Adding trivia:** append entries to `data/discover_trivia_fr.json` with a unique `slug`, then re-run the seed. Use `--force` to update existing slugs.
- **Writing or changing a magazine article:** edit `data/journal_fr.json` and run `pytest apps/discover/tests/test_journal_bank.py`: it checks the shape, the length for the level, the typography, and that every word and expression occurs in the article (the page marks them there). Keep the slug: a new one makes a second card. Only facts that will still be true in ten years; no recent events, no office holders, nothing invented. Then load it again.
- **Adding an RSS feed:** add a dict to `RSS_SOURCES` with `id`, `name`, `topic`, `url`, `level` and an optional `preferred`.
- **New card type:** add it to `DiscoverCard.TYPE_CHOICES`, write a generator, add it to the tuple in `generate_daily_cards`, then update the frontend `DiscoverCard.jsx`.

## Known gaps

- The feed shows expired cards; they go with the nightly prune 30 days after expiry (#95).
- There is no EN trivia bank and no EN magazine. EN learners get no trivia cards, and an empty News page when their articles have expired.
- The News page asks for the first 24 articles only; with the whole magazine loaded, the rest is reached through the topic chips.
- Articles invented before #99 (no `source_url`) stay listed until they expire, within 7 days.
- English sources cover world, science, tech, culture and society only; other topics read all English sources.
- Generation (`generate-more`, `news/generate`) runs synchronously in the request rather than as a background job.

Related: [Telegram Bot](Telegram-Bot.md) (`/news`), [Content Data Pipeline](Content-Data-Pipeline.md).

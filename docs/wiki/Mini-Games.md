# Mini Games

> Six short vocabulary games (Word Scramble, Match Pairs, Gender Snap, Speed Round, Missing Letter, Listening Challenge) that turn the user's vocabulary bank into quick, scored rounds that award XP. Each game also has a one-round "inline" variant that the assistant can embed in chat in agentic mode.

**Code:** `frontend/src/pages/{MiniGames,WordScramble,MatchPairs,GenderSnap,SpeedRound,MissingLetter,ListeningChallenge}.jsx`, `frontend/src/components/games/` (`useMiniGame`, `GameShell`, `GameResults`, `GameTimer`, `useCountdown`, `useSwipe`, `SwipeOverlay`), `frontend/src/components/games/{GameCard,HostMark}.jsx`, `frontend/src/lib/{games,gameHosts,text,media}.js`, `frontend/src/components/blocks/inline/`, `frontend/src/components/blocks/FeatureWidgetBlock.jsx`; backend `backend/apps/gamification/views.py` (`MiniGameScoreView`, `MiniGameResultsView`), `backend/apps/gamification/mini_games.py`, `backend/apps/content/views.py` (`RandomVocabularyView`), `backend/apps/progress/views.py` (`MistakeListView.post`, the round's mistakes) · **Spec:** [specs/frontend.md](../specs/frontend.md) · **Related:** [Frontend Architecture](Frontend-Architecture.md)

## Overview

```mermaid
sequenceDiagram
  participant P as Game page
  participant C as GET /api/content/vocabulary/random/
  participant G as POST /api/gamification/mini-game/score/
  participant M as POST /api/progress/mistakes/
  P->>C: count=N, single_word=true [, gendered=true]
  C-->>P: vocab items (id, french, english, gender, ...)
  Note over P: phase: loading → (countdown/preview) → playing → done
  P->>G: {game, score, total}
  Note over G: keeps the round as the game's last result
  G-->>P: {xp_earned, total_xp}
  P->>M: {source: game, mistakes} (only when some answer was wrong)
  Note over P: the end card; Again starts a new round in place
```

The hub at `/mini-games` (`MiniGames.jsx`) lists the six games as cards on the Library pattern, on the sky (see "The hub" below). Each game is a page on the Exercise pattern (`<Surface sky focus>`): the exercise bar ("4 of 12", Leave), one card for the board, and the end on `ExerciseEnd`. Gender Snap is wrapped in `ComingSoonBadge` when `isAvailable("gender_snap", target_language)` is false; it is French-only today.

## Key concepts

| Term | Meaning |
|---|---|
| **Phase** | The round's state in `useMiniGame`: `loading` (or `error`, `short` when there are too few words) → `playing` → `done`; a page adds its own count-in or look before play. |
| **Round** | One play-through of a game, as `useMiniGame` counts it: the configured number of items (words, questions or pairs), one after another, then the end. Again starts a new round. |
| **Item** | One word, question or pair in a round; each gets exactly one answer. |
| **Score** | Count of items answered right in a round. Match Pairs uses a moves-based formula instead. Sent to the backend on completion. |
| **Inline variant** | A one-item version rendered inside a chat reply via a `feature_widget` block. It awards no XP and links to the full page. |
| **Accents: mostly right** | Typed or built answers are compared by `compareWord` (`lib/games.js`): `exact` (case and spaces around aside), `accent` (the same word once accents are stripped, so `demenager` for `déménager`) or `wrong`. On the game pages (Word Scramble, Missing Letter, Listening Challenge) an `accent` answer counts as right but shows as "Mostly right" in the warning colour (amber, `text-warn`), with the letters to mind and what was written (`ExerciseFeedback`'s `mostly`); the end list marks it in amber with the words "Mostly right". The inline widgets still accept it as plain right (`sameWord`, `heardRight`). |

## How it works

### The six games

| Game (route) | Mechanic | Data request | Default length | Controls |
|---|---|---|---|---|
| **Word Scramble** (`/mini-games/word-scramble`) | Rebuild the word from shuffled letter tiles; the leading article is stripped and shown as a hint. Has a per-word countdown. The answer slots and the tiles are sized from the letter count and the card's width (`tileLayout` in `lib/games.js`): 44 px when the word fits, never below 28 px for up to 10 letters or 32 px beyond, and a word that cannot fit one line splits into balanced lines, both rows alike. | `count=rounds, single_word` | 8 words, 30 s each | Type letters, Backspace, Enter/Space for next, or the letter tiles (buttons in the tab order, #113) |
| **Match Pairs** (`/mini-games/match-pairs`) | Memory grid of French and English cards. A preview shows all cards, then they flip face-down. Timed (elapsed clock). | `count=pairs, single_word` | 6 pairs, 3 s preview | The cards are buttons (Tab, Enter or a click); Esc leaves |
| **Gender Snap** (`/mini-games/gender-snap`) | Swipe or arrow-key a noun: right = masculine (le), left = feminine (la). Swipe threshold 60 px (`useSwipe`); a drag mostly up or down, or one the browser takes over to scroll, answers nothing. | `count=rounds, single_word, gendered` | 10 words | The le and la buttons, keys 1 and 2, ←/→, or a swipe |
| **Speed Round** (`/mini-games/speed-round`) | True or false: is the shown translation correct? About 40% of questions show a wrong translation borrowed from another word. A 3-2-1 countdown, then one global timer. | `count=questions*2, single_word` (server caps at 20) | 12 questions, 45 s | The buttons, keys 1 and 2, ←/F = false, →/T/V = true, or a swipe of the card (right true, left false, 60 px as Gender Snap's, `useSwipe`); a touch screen's hint line names the swipe instead of the keys |
| **Missing Letter** (`/mini-games/missing-letter`) | About 40% of letters blanked (the first letter stays visible); fill in the blanks. Three lives; a wrong answer costs one. The word is one row of equal cells, given letters and blanks alike, sized and split into balanced lines as Word Scramble's circles (`tileLayout`); a blank's letter is never under 16 px, so a phone does not zoom in. | `count=rounds, single_word` | 8 words, 3 lives | Each blank is a one-letter field, so a phone's keyboard types into it; typing moves on, Backspace in an empty blank goes back |
| **Listening Challenge** (`/mini-games/listening-challenge`) | Hear the word (TTS through `POST /media/tts/`) and type it. Progressive hints: first letter, then first and last letters with the length. | `count=rounds, single_word` | 8 words | Type + Enter, replay audio |

### The hub

Each game is one glass card (`GameCard`), one link, in a grid of one column on a phone, two from `sm` and three from `lg` (six games make two rows of three; eight or nine still fit). From `sm` the rows are equal (`sm:auto-rows-fr`, each card `h-full`, the result line at the bottom with `mt-auto`); a phone's single column keeps each card's own height. A card holds:

- **The host**, one of the app's agents for now (a later characters project gives the games their own): its monogram (two letters of its name) on a disc of its colour (`HostMark`), and "with <name>" / "avec <name>" under the game's title. The pairing is in one place, `lib/gameHosts.js`: `GAME_HOSTS` (game id to agent slug) and `HOST_TONES` (agent slug to a Sky ramp: accent, ok or warn). The hub reads the agents from `GET /api/agents/`; an agent that is not there (inactive, not seeded) or a failed request gives a neutral disc with the games icon and no "with" line. The disc is decoration (`aria-hidden`): the host is named in words.

  | Game | Host | Tone | Why |
  |---|---|---|---|
  | Word Scramble | Idiom Hunter | warn | finds the word hidden in the letters |
  | Match Pairs | Vocab Explorer | ok | French and English words side by side |
  | Gender Snap | Grammar Coach | accent | le or la is grammar |
  | Speed Round | Translation Lab | accent | is this the right translation? |
  | Missing Letter | Writing Editor | warn | spelling, letter by letter |
  | Listening Challenge | Pronunciation Buddy | ok | hearing a word and writing it down |

- **Three keywords** as pills in a pale wash of the host's tone: the skill, the round's length as the learner set it in Settings (else the game's default: "8 words", "6 pairs", "45 seconds") and the input ("Tap or type", "Flip cards", "Swipe or keys", "True or false", "Typing").
- **The last result**, from `GET /api/gamification/mini-game/results/`: "Last time: 7 of 10, yesterday" / "La dernière fois : 7 sur 10, hier" (the time through `formatRelative`), or "Not played yet" / "Pas encore joué". Match Pairs' score counts moves, not pairs, so its line says what its own end said: "Last time: all 6 pairs in 14 moves, yesterday" / "La dernière fois : les 6 paires en 14 coups, hier" (pairs = total / 2; "all 6 pairs" alone for a round saved without moves). While it loads, or if it fails, the line keeps its room and says nothing.

The cards show at once; the hosts and the results fill in when they arrive. The disc leans a little (lifts and turns 6 degrees, 200 ms) when its card is hovered or focused, and only then; under reduced motion it stays still. By day the disc is the ramp's 600 with white letters, by night its 300 with the darkest surface's letters, all 5:1 or more (`rampContrastPairs`).

### Scoring and XP

- On `done`, each page calls `submitMiniGameScore(game, score, total)` → `POST /api/gamification/mini-game/score/`. `score` and `total` must be whole numbers (7.0 is, 7.5 is not), the score from 0 and the total from 1, both at most 1000, or the request is refused (400). Match Pairs also sends `moves` (its `finish` gets them from the board and `useMiniGame` forwards them only when given), a whole number from 1 to 1000. The last result and the XP are saved in one transaction.
- Every accepted round, a score of 0 included, becomes the game's **last result** (`MiniGameResult`, one row per learner, target language and game, replaced each time; a score over the total, which Match Pairs' bonus allows, is kept as the total). `GET /api/gamification/mini-game/results/` returns `{results: {<game>: {score, total, moves, played_at}}}` (`moves` null but for Match Pairs) for the learner's current target language, only the games played, in one query.
- The backend awards **2 XP per score point** (`XP_PER_CORRECT = 2`) and records an XP transaction of type `mini_game_<game>`. A score of 0 or less returns `{xp_earned: 0}`.
- The backend allows these `game` values (`MiniGameScoreView.VALID_GAMES`): `word_scramble`, `match_pairs`, `gender_snap`, `speed_round`, `missing_letter`, `listening_challenge`.
- Match Pairs score = `pairs + max(0, pairs + 4 - moves)`: a base score plus up to 4 bonus points for finishing in few moves.
- `useMiniGame` sends the score once, at the end (a timer running out sends the answers given so far, the real score); a failure says so in a toast. The end card (`GameResults` on `ExerciseEnd`) shows the counts, the XP earned and each answer of the round; Again asks for new words and starts a new round in place, with no reload.

### Mistakes go to the journal

- At the end of a round, `useMiniGame` sends the round's wrong answers to the mistake journal: one request (`saveGameMistakes`, `POST /api/progress/mistakes/`), next to the score. Nothing is sent when every answer was right.
- This is for learners of French only. New features are French-only; learners of English keep the games as they were, and nothing is sent for them.
- `gameMistake(game, result)` in `lib/games.js` turns one answer into an entry: the word's id, what the game asked, what the learner gave and the right answer. `uniqueMistakes` keeps each word once and clips long text.
- Each game has one type:

| Game | Type | What is saved |
|---|---|---|
| Word Scramble | spelling | the meaning shown, the letters placed, the word |
| Missing Letter | spelling | the meaning shown, the word as filled in (`_` for an empty blank), the word |
| Listening Challenge | spelling | the meaning, the guess, the word |
| Gender Snap | gender | the meaning, the form chosen ("la pont"), the right one |
| Speed Round | meaning | the French word, the meaning taken (empty when the right one was turned down), the right meaning |
| Match Pairs | meaning | the French card, the wrong English card turned with it, the right meaning |

- Match Pairs has no per-answer results: the page collects its misses and passes them to `finish(score, mistakes)`. Two cards of one language are a slip of memory and are not saved.
- Match Pairs mistakes stay in the journal only. Most misses in a memory game are about where a card lay, so they never weigh on the core.
- A skip or the time running out saves an empty answer; the journal shows "No answer".
- Mostly right (accents only) counts as right and is not saved.
- A failed save keeps the end screen as it is. The console gets one warning with the error's kind only, never the learner's words.
- Each mistake on a known word (except Match Pairs) also becomes a wrong attempt on that word, so the daily session and reviews bring it back. See [Progress, SRS and Conjugation](Progress-SRS-and-Conjugation.md) for the endpoint.

### Settings that apply

These are stored in `user.preferences` and edited in Settings → Games:

| Preference | Game | Range |
|---|---|---|
| `word_scramble_rounds`, `word_scramble_timer` | Word Scramble | 3-20 words, 10-60 s |
| `match_pairs_count`, `match_pairs_preview` | Match Pairs | 4-10 pairs, 1-10 s |
| `gender_snap_rounds` | Gender Snap | 5-20 |
| `speed_round_questions`, `speed_round_timer` | Speed Round | 5-30 questions, 15-120 s |
| `missing_letter_rounds` | Missing Letter | 3-20 |
| `listening_challenge_rounds` | Listening Challenge | 3-20 |

### Inline chat variants

In agentic chat, the backend may return `{"type": "feature_widget", "widget": "<slug>", "config": {...}}`. The backend validates `widget` against `ALLOWED_FEATURE_WIDGETS` in `backend/apps/assistant/blocks.py`. `FeatureWidgetBlock.jsx` then maps the slug to a component, and every component renders inside the shared `InlineRoundWidget` shell (header, score chip, "Encore" button, "open full session" link).

| Widget slug | Component | Difference from the full page |
|---|---|---|
| `word_scramble` | `WordScrambleInline` | One word, no timer or streak |
| `match_pairs` | `MatchPairsInline` | 4 pairs in a 2×4 grid, no preview phase |
| `gender_snap` | `GenderSnapInline` | One noun, two buttons instead of swipe |
| `speed_round` | `SpeedRoundInline` | One question (fetches 4 words to build a distractor) |
| `missing_letter` | `MissingLetterInline` | One word, exactly one blank |
| `listening_challenge` | `ListeningChallengeInline` | One word, no hints or lives |
| `dictation`, `flashcard`, `conjugation`, `grammar_topic` | `*Inline` | Non-game widgets that use the same shell |
| `minigame` | `MiniGameWidget` | A preview card with a deep link |

Inline widgets do not submit scores or award XP.

### Shared vs duplicated logic

| Concern | Shared? | Where |
|---|---|---|
| Vocab fetch | Yes | The pages call `getRandomWords` (`api/content.js`), which unwraps the response with `normalizeVocabResponse`, as the inline widgets do. |
| Phase machine, the move to the next item, score, XP submit | Yes | `useMiniGame` (`components/games/`): one answer per item however fast keys come, the score sent once, late answers after leaving dropped |
| The bar, loading and error states, the end, "Again" | Yes | `GameShell` and `GameResults` on the Exercise pattern. Again starts a new round in place. |
| `shuffle()`, `stripAccents()` and the game rules | Yes | `lib/text.js` (`shuffle`, `stripAccents`, `stripArticle`) and `lib/games.js` (`sameWord`, `pickBlanks`, `buildSpeedQuestions`, `buildPairCards`, `pairScore`, ...), used by the pages and the widgets |
| TTS URL resolution | Yes | `resolveMediaUrl` (`lib/media.js`) |
| Keyboard handling | Yes | `useExerciseKeys` (the Exercise pattern): the bar owns Escape, the answer buttons the digits, the page the rest |
| Timers | Yes | `useCountdown` and `GameTimer`; timers, sound and the microphone stop on leaving and on every next item |
| Inline card chrome | Yes | `components/blocks/InlineRoundWidget.jsx` |
| Round logic between page and inline variant | **No** | Each game's rules exist twice: once in the page, once in the widget |

## Data model

One small table, `MiniGameResult` (`gamification_mini_game_results`, migration `gamification/0004_mini_game_result`): `user`, `game`, `language`, `score`, `total`, `moves` (nullable, Match Pairs only), `played_at`, unique on (user, language, game). A round's wrong answers are `MistakeEntry` rows (`source` is the game). The games read `Vocabulary` through `GET /api/content/vocabulary/random/`:

| Param | Effect |
|---|---|
| `count` | Number of items, capped at 20 server-side |
| `single_word` | Only single-word entries |
| `gendered` | Only nouns with a gender |

When `count=1` the response is a bare object; otherwise it is an array. Completion writes an XP transaction through `award_xp()` in the gamification app.

## Configuration

- User preferences: see the table above. Defaults are constants at the top of each page (`DEFAULT_ROUNDS`, `DEFAULT_TIMER`, ...).
- Feature availability per target language: `frontend/src/lib/featureAvailability.js`.

## Working on it

- **Run:** start the backend with seeded vocabulary, then `npm run dev` and open `/mini-games`. A game shows "Not enough vocabulary" if the random endpoint returns fewer items than it needs.
- **Add a game:**
  1. Add the page on `useMiniGame`, `GameShell` and `GameResults` (it keeps only its board), and its route in `App.jsx` as `<Surface sky focus>`.
  2. Add a card to `GAMES` in `MiniGames.jsx` (its route, the name its score is sent under and its length preference), its keywords in `miniGames.card.skills` and `miniGames.card.inputs`, and its host in `GAME_HOSTS` (`lib/gameHosts.js`).
  3. Add the slug to `GAMES` in `backend/apps/gamification/mini_games.py` (the score endpoint's and the results' list), and to `GAME_MISTAKE_TYPES` (backend), `GAME_MISTAKE_TYPE` and `gameMistake` (`lib/games.js`), `MistakeEntry.SOURCE_CHOICES` (a migration) and the journal's `GAME_NAMES` (its `miniGames.names` key).
  4. Add a preference to Settings → Games if the length should be configurable.
  5. Optionally add an `*Inline` widget, plus its slug in both `FeatureWidgetBlock` and `ALLOWED_FEATURE_WIDGETS`.
- **Refactor direction:** make each game's round component reusable by both the page and its inline variant.
- **Gotcha:** state updaters must be pure. StrictMode runs them twice in dev, so a side effect inside `setTimeLeft(t => ...)` fires twice. `useCountdown` keeps its updaters pure and ends once (#110).

## Known gaps

- Only wrong answers reach the core. A word missed in a game and then got right in a game still counts as missed until other practice (Today, a review, flashcards) gets it right.
- Gender Snap, Match Pairs and Speed Round mistakes become wrong attempts on the word as a whole. The map has no gender or meaning point of its own for a word yet.
- Speed Round requests `questions × 2` words, but the server caps at 20, so `speed_round_questions` above 20 always fails with "Not enough vocabulary".
- Each game's round still exists twice, once in the page and once in its inline widget (the rules themselves are shared in `lib/games.js`).
- The rest of the app's fields keep the shared glass edge (`--glass-edge`), below 3:1 against glass; the word games' letter circles and blanks have their own edge (`GAME_EDGE` in `components/games/styles.js`, the ink at 50 % by day and 40 % at night, gated at 3:1 in the token tests). Whether the shared edge should follow is the owner's choice.

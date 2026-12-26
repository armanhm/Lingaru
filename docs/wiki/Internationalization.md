# Internationalization

> Lingaru separates two language settings. The **UI language** is the language the app chrome is shown in (buttons, nav, settings). The **target language** is the language the user is learning (French or English), and it drives content, prompts and feature availability. This page explains the i18next setup, how the two settings interact, current coverage, and how to add strings or a locale.

**Code:** `frontend/src/i18n.js`, `frontend/src/locales/{en,fr}.json`, `frontend/src/contexts/LanguageContext.jsx`, `frontend/src/lib/featureAvailability.js`; backend `backend/apps/users/models.py` (`ui_language`, `target_language`) · **Spec:** [specs/frontend.md](../specs/frontend.md) · **Related:** [Frontend Architecture](Frontend-Architecture.md)

## Overview

```mermaid
flowchart LR
  subgraph Boot
    LS[localStorage lingaru-ui-language] --> D[i18next LanguageDetector]
    NAV[navigator.language] --> D
    D --> I[i18n.language]
  end
  U[user.ui_language from /users/me/] -->|LanguageContext| I
  I --> H[html lang attribute]
  I --> T["t('key') in components"]
  TL[user.target_language] --> S[Server: content and LLM prompts]
  TL --> FA[featureAvailability: ComingSoonBadge]
  TL --> C[Client: scenario, quote and word sets, greetings]
```

## Key concepts

| Concept | Field | Values | Controls |
|---|---|---|---|
| **UI language** | `user.ui_language` (nullable) | `en`, `fr` | Strings rendered through `t()`; `<html lang>` |
| **Target language** | `user.target_language` | `fr` (default), `en` | Which content rows the API returns (each content model has a `language` discriminator), which LLM prompt set is used, which features are available, plus some client-side content (roleplay scenarios, prompt starters, daily quotes, greetings) |
| **Native language** | `user.native_language` | default `en` | Stored, not used by the frontend |
| **Learning content** | n/a | n/a | Vocabulary, lessons, grammar explanations and so on are **never** translated by i18n. They are served in the target language by the API. |

The two are independent once the learner has chosen an interface language:

- **The interface-language picker** in Settings saves `ui_language` at once. That is a choice, and it stays whatever language is learned.
- **Changing the target language** in Settings PATCHes `target_language`, then reloads the page. For a learner who never chose an interface language (`ui_language` is null) it sets `ui_language` to the same language, with `preferences.ui_language_follows_target: true`, so the next change takes the interface along again. Choosing in the picker removes that preference. An account from before the preference that has a `ui_language` counts as one that chose.
- **The first questions** (`OnboardingModal`) save only `target_language`; the interface stays in the browser's language.

## How it works

### Setup (`i18n.js`)

- Plugins: `i18next-browser-languagedetector` and `initReactI18next`.
- Resources are bundled statically: `en` and `fr` JSON files imported at build time, with no lazy loading.
- Detection order is `localStorage` (key `lingaru-ui-language`), then `navigator`. The result is cached back to localStorage.
- `fallbackLng: "en"`, `supportedLngs: ["en","fr"]`, `nonExplicitSupportedLngs: true` (so `fr-FR` maps to `fr`).
- `interpolation.escapeValue: false` (React escapes), `returnEmptyString: false`.
- Exports: `SUPPORTED_LANGUAGES`, `DEFAULT_LANGUAGE`, and the `i18n` instance.

### Runtime sync (`LanguageContext.jsx`)

- When `user.ui_language` is set and supported, the context calls `i18n.changeLanguage(user.ui_language)`, so the server value wins over browser detection after login.
- It sets `<html lang>` whenever `i18n.language` changes.
- Before login (Login and Register pages), the detected browser or localStorage language applies.

### Using strings

```jsx
const { t } = useTranslation();
t("settings.memory.title");
t("assistant.drawer.messagesCount", { count: n });   // {{count}} interpolation
t("today.line.done");                                  // "You're done for today. Something extra?"
```

Keys are nested by feature namespace. Newer copy uses i18next plural suffix keys (`_one`/`_other`, chosen by `count`), for example `today.line.start_one` / `start_other` and `today.stats.streak_one` / `streak_other`; both files carry the same suffixed keys. Older copy still picks between two explicit keys, for example `assistant.bubble.correctionOne` / `correctionOther`.

### Locale files

Both files have the same keys (a test checks it: `scripts/checks/locales.test.mjs`), about 2,600 of them, nested by feature. `_meta` holds `{name, code}`.

### Coverage

Every page and shared component reads its texts through `t()`: headings, buttons, labels, `aria-label`, `title`, `placeholder`, `alt`, toasts, errors and empty states. The cards in a chat reply are included (`chat.quiz`, `chat.blocks`, `chat.rounds`).

Not translated, on purpose:

| What | Why |
|---|---|
| Learning content, and what an agent or a character says | It is in the target language |
| Names: Lingaru, TCF, TEF, NCLC, agent names | Names |
| French the design wants for everyone: the words inside the badge marks, "Le Journal de Lingaru", "Ton rapport TCF", the exam's section names and "Mode examen" | See [the design system](../specs/design-system.md); the element carries `lang="fr"` |
| Staff and admin pages, the kit gallery | Not for learners |

### Messages of the server

The backend answers with English sentences and has no translations. A page that shows such a sentence passes it through `serverText()` (`frontend/src/lib/serverText.js`):

- In an English interface the server's words are shown as they came.
- In another language the sentence is looked up among the English texts of `serverErrors` and shown in the interface language, with its numbers and names.
- A sentence that is not in the list gives `""`, and the page shows its own translated line: `serverText(data?.detail) || t("auth.invalidCredentials")`.

A new sentence that a learner should read needs a key in `serverErrors` in both files, with the server's exact words as the English text.

The title of a new agent, voice or image conversation is written by the backend in the learner's `ui_language` (`backend/apps/assistant/titles.py`; English when it is null). Stored titles stay as they are.

### Target-language-specific content in the client

These switch on `user.target_language`, not on the UI language:

| Where | What switches |
|---|---|
| `Assistant.jsx`, `assistant/content.js` | Roleplay scenarios (`ROLEPLAY_SCENARIOS_FR` / `_EN`), prompt starters |
| `Today.jsx`, `components/today/` | Greeting by time of day, the line under it, date locale, the word of the day |
| `Dictionary.jsx` | Quick-word chips |
| `lib/featureAvailability.js` | `exam_prep`, `grammar_booster`, `gender_snap` and `conjugation` are available for `fr` only; they show `ComingSoonBadge` for `en` |
| `hubItemsFor()` (`components/shell/places.js`) | Hub items may declare a `languages` allow-list (today only items for `fr` learners, such as the review and the TCF report) |

## Data model

| Model.field | Type | Notes |
|---|---|---|
| `User.ui_language` | `CharField(4)`, nullable, choices `en`/`fr` | Null means "use browser detection" |
| `User.target_language` | `CharField(8)`, default `fr` | Learning language; scopes content queries server-side |
| `User.native_language` | `CharField(10)`, default `en` | Unused by the frontend |

## Configuration

| Setting | Location |
|---|---|
| Supported UI languages | `SUPPORTED_LANGUAGES` in `i18n.js` |
| Fallback language | `DEFAULT_LANGUAGE` / `fallbackLng` in `i18n.js` |
| Detector cache key | `lingaru-ui-language` |
| Per-language feature flags | `lib/featureAvailability.js` |

## Working on it

### Add a string

1. Pick or create a namespace that matches the feature (for example `games.wordScramble.title`).
2. Add the key to **both** `locales/en.json` and `locales/fr.json`. Keep parity; a missing key falls back to English.
3. Use `t("namespace.key")` in the component, with `{ var }` for `{{var}}` interpolation.
4. Do not translate learning content. It comes from the API in the target language.
5. Write `--` or `:` rather than em-dashes in user-facing strings (repo convention).

### Add a UI locale

1. Copy `locales/en.json` to `locales/<code>.json`, translate it, and set `_meta`.
2. Import it in `i18n.js`, add it to `resources`, and add the code to `SUPPORTED_LANGUAGES`.
3. Add the choice to `User.UI_LANGUAGE_CHOICES` (backend migration) and to `UI_LANGUAGE_OPTIONS` in `pages/settings/ProfileSection.jsx`.

### Add a target language

This is a cross-stack change, not just i18n:

- Backend: content `language` choices, LLM prompt variants and seed data.
- Frontend: `LearningLanguageFlag` `FLAG_FOR`, the Settings target-language `<select>`, the `featureAvailability` rows, and the client content sets listed above.

### Check parity

```bash
cd frontend/src && python3 -c "
import json
def f(d,p=''):
  return {k2 for k,v in d.items() for k2 in (f(v,p+k+'.') if isinstance(v,dict) else {p+k})}
e,r=f(json.load(open('locales/en.json'))),f(json.load(open('locales/fr.json')))
print('missing in fr:',e-r,'missing in en:',r-e)"
```

### The guard against hard-coded texts

`scripts/checks/hardcoded-text.test.mjs` (in `npm run test:unit`) reads the syntax tree of every file in `src/` and fails on a text in an element, in a label attribute or its default, or in a sentence given to a toast or an error. A text that is French on purpose passes when it, or an element around it, has `lang="fr"`. The few texts that are the same in every language stand in the test with their reason. It does not see words in a plain table (`{ label: "Mot" }`) or in a variable.

## Known gaps

- Plural suffix keys (`_one`/`_other`) are used only in newer copy (Today, Progress and others); older `{{count}}` strings without them do not pluralise correctly in all cases.
- Some older French texts say "vous" where the interface says "tu" (for example `today.yourAnswer`, `review.startError`, `grammar.noCategories`).
- A server message that is not in `serverErrors` is replaced by the page's general line in a French interface, so the exact reason is lost.

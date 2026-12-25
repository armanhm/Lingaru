# Lesson videos, step 1: the video kit and the pilot

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lingaru's first own lesson video, "passé composé ou imparfait ?", made from a script file in landscape and portrait.

**Architecture:** A separate `video/` package (Remotion, React). A JSON script is checked, turned into a timeline of frames by pure functions, and drawn by one component per scene type. The voice is made by a Django command that writes WAV files and their lengths; without them the timeline uses assumed lengths.

**Tech Stack:** Node 22, Remotion 4 (`remotion`, `@remotion/cli`), React 19, `@fontsource-variable/onest`, node:test. Backend: Django command, the existing `google-genai` client.

**Spec:** `docs/superpowers/specs/2026-12-24-lesson-videos-design.md`

## Global Constraints

- **Hard stop after Task 3:** the owner approves the stills before any voice is made. Tasks 4 and 5 wait.
- Only the main session calls the real voice service. Builders, reviewers and tests never do. Never use `config.settings.local`.
- Nothing in `frontend/` or in the app's audio changes. The app does not depend on `video/`.
- French only; the viewer is "tu". No em-dash, no en-dash, no emoji, no ruled lines or grid, no music.
- Look: the app's Sky (day phase), Onest, colours read from `frontend/src/design/tokens.json`.
- Portrait keeps content out of the top 12% and the bottom 22%, and 64 px from the sides. Landscape: 5% on every side.
- Text on screen is at least 44 px in both shapes (1920x1080 and 1080x1920, 30 fps).
- The finished pilot is 45 to 60 seconds; over 60 is an error.
- All `remotion` packages are pinned to one exact version.
- Generated files (`video/out/`, `video/voice/`) are ignored by git.

## Review Focus

- A long sentence in portrait: it wraps inside the panel, never cut or shrunk below 44 px (Task 2).
- A script whose on-screen sentence differs from the spoken one: refused, naming the scene (Task 1).
- Voice files older than the script: a changed line is reported as missing, never spoken with old words (Tasks 1 and 4).
- A missing accent or letter in the font (É, œ, «, ’): shown in Onest, not a fallback font (Task 2).
- A script file with a typo in a field name: an error, not a silently ignored field (Task 1).

---

### Task 1: the package, the script check and the timeline

**Files:**
- Create: `video/package.json`, `video/package-lock.json`, `video/.nvmrc`, `video/scripts/passe-compose-imparfait.json`, `video/src/script/check.mjs`, `video/src/script/marks.mjs`, `video/src/script/timeline.mjs`
- Modify: `.gitignore` (`video/out/`, `video/voice/`)
- Test: `video/src/script/*.test.mjs`

**Interfaces (produces):**
- `checkScript(script, name) -> string[]`: the errors, each starting with `<name>, scene <n> (<type>):`; empty when valid.
- `parseMarks(show, defaultTense) -> [{text, tense|null}]` and `plainText(show) -> string`.
- `buildTimeline(script, voice|null) -> {fps: 30, frames, seconds, scenes: [{index, type, scene, from, frames, lines: [{text, from, frames, file|null}], answerFrom?}]}`; frames are integers, a line's `from` counts from the start of its scene.
- `voice` is `{lines: [{text, file, seconds}]}`.

**The script format.** Every scene has `type` and `lines` (what is said). `show` is the on-screen sentence, with the key words in brackets: `[ait]`, or `[a sonné|passe-compose]` to name the tense.

| Type | Other fields |
|---|---|
| `hook` | `options` (2 strings) |
| `rule` | `tense` (`imparfait` or `passe-compose`) |
| `example` | `tense`, `show`, `translation` |
| `timeline` | `show` (the labels of the signs come from the theme) |
| `question` | `options` (2), `answer` (0 or 1), `answerTense`, `think` (seconds, 3), `answerLines` |
| `outro` | none |

Top level: `slug` (equal to the file name), `title`, `level`, `lesson` (a slug in `data/grammar_booster_fr.json`), `scenes`.

- [ ] **Step 1: failing tests for the marks and the check**

```js
assert.deepEqual(parseMarks("Il pleuv[ait].", "imparfait"),
  [{text: "Il pleuv", tense: null}, {text: "ait", tense: "imparfait"}, {text: ".", tense: null}]);
assert.equal(plainText("Je [lisais|imparfait] quand il [a sonné|passe-compose]."), "Je lisais quand il a sonné.");
assert.deepEqual(checkScript(pilot, "passe-compose-imparfait"), []);
```

One test per refusal: an unknown type, an unknown field, a missing or empty field, `plainText(show)` different from `lines.join(" ")`, an em-dash or en-dash, an emoji, an unclosed bracket, a wrong tense name, `answer` out of range, `slug` different from the file name, a `lesson` that is not in the grammar file.

- [ ] **Step 2: run `npm test` in `video/`; it fails because the modules do not exist.**
- [ ] **Step 3: write `marks.mjs`, `check.mjs` and the pilot script** with the exact lines of the spec's pilot table. `show` for the examples: `Il pleuv[ait]. Je lis[ais].` and `Le téléphone [a sonné].`; for the timeline: `Je [lisais|imparfait] quand le téléphone [a sonné|passe-compose].`
- [ ] **Step 4: failing tests for the timeline**
  - With voice lengths of 2 s each: a line lasts 60 frames, 0.35 s follow each line and 0.5 s end each scene; scenes follow each other without a gap or an overlap; `frames` is their sum.
  - Without voice: a line lasts `max(1.2, characters / 14)` seconds.
  - `question`: `answerFrom` is the end of the question lines plus `think`.
  - A voice file whose text is not in the script's line: an error naming the line.
  - More than 60 seconds: an error with the length. The pilot with assumed lengths is between 40 and 60 seconds.
- [ ] **Step 5: write `timeline.mjs`; `npm test` passes. Commit.**

### Task 2: the look, the scenes and the stills

**Files:**
- Create: `video/src/index.jsx`, `video/src/Root.jsx`, `video/src/Video.jsx`, `video/src/theme.mjs`, `video/src/parts/{Sky,Panel,Caption,Marked}.jsx`, `video/src/scenes/{Hook,Rule,Example,Timeline,Question,Outro}.jsx`, `video/bin/stills.mjs`
- Test: `video/src/theme.test.mjs`

**Interfaces:**
- Consumes: `checkScript`, `buildTimeline`, `parseMarks`.
- Produces: compositions `<slug>-16x9` and `<slug>-9x16`; `npm run stills -- <slug>` writes `video/out/stills/<slug>/<NN>-<type>-<shape>.png` and one overview per shape, `sheet-<shape>.png`. A `question` gives two stills, while asking and with the answer.

- [ ] **Step 1: failing theme tests:** the sky, text and accent colours equal those in `tokens.json`; both tense colours have a contrast of at least 4.5 on the panel; passé composé is the app's accent, imparfait a warm colour clearly different from it; the safe areas give the numbers in Global Constraints.
- [ ] **Step 2: write `theme.mjs`; tests pass.**
- [ ] **Step 3: write the parts and the six scenes.** Imparfait is always a bar, passé composé always a point, each with its colour and its name. Captions show one line at a time below the content and are absent in `example` and `timeline`. The answer to a question is shown by a visible change of state (the other choice fades, the right one gets its bar), not by colour alone. Motion only where it explains: the bar grows, the point lands. Every scene has settled at its last frame.
- [ ] **Step 4: write `bin/stills.mjs`.** It runs the script check first and stops on errors. Run it for the pilot.
- [ ] **Step 5: look at every still in both shapes** and fix what is wrong: cut or overflowing text, weak hierarchy, empty areas, content in the reserved areas, a wrong font. Also render one still with a sentence of 90 characters and one with `ÉÀÇ œ « ’ »`, to check wrapping and the font, and delete them after.
- [ ] **Step 6: commit.**

### Task 3: CI, updates and the guide

**Files:**
- Create: `video/README.md`
- Modify: `.github/workflows/ci.yml`, `.github/dependabot.yml`

- [ ] **Step 1:** a `video` CI job (`npm ci`, `npm test`, `npm run check`, which checks every script) that runs only when `video/`, the token file or the grammar file changes. It does not render. Changes only in `video/` do not start the backend or frontend jobs.
- [ ] **Step 2:** Dependabot covers `/video`, with all Remotion packages updated together.
- [ ] **Step 3:** the guide: how to add a video step by step, the script format, the commands, the rules (French, captions, safe areas), and the Remotion licence (free up to 3 people).
- [ ] **Step 4:** check the workflow file parses; `npm ci && npm test && npm run check` pass from a clean install. Commit.

**STOP. The owner looks at the stills.**

### Task 4: the voice command (after the owner approves the stills)

**Files:**
- Create: `backend/services/tts/video_voice.py`, `backend/apps/media/management/commands/voice_video.py`
- Test: `backend/apps/media/tests/test_voice_video.py`

**Interfaces (produces):** `manage.py voice_video <slug> [--retake <line number>]` writes `video/voice/<slug>/<key>.wav` and `voice.json` (`{lines: [{text, file, seconds, key}]}`), where `key` is a hash of text, voice, model and reading instruction.

- [ ] **Step 1: failing tests with a fake client:** one call per line the first time and none the second; one call after one line changed; `--retake 3` calls again and replaces that recording; a failure stops the command, keeps the lines already made, and never calls gTTS; the request carries the instruction to read in French; `MEDIA_ROOT` and `AudioClip` are untouched; `seconds` is the length of the WAV.
- [ ] **Step 2: write it,** reusing `gemini_audio_to_wav`, `write_atomically` and `GEMINI_VOICE`. Tests and ruff pass. Commit.

### Task 5: the finished pilot

**Files:** Create `video/bin/render.mjs`. Modify `video/README.md`.

- [ ] **Step 1:** `npm run render -- <slug>` needs a complete `voice.json`, then writes both MP4s and a cover for each into `video/out/`.
- [ ] **Step 2 (main session):** make the voice, listen for misread lines by checking each length against its text, retake where needed, render.
- [ ] **Step 3:** check with ffprobe: size, 45 to 60 seconds, an audio track that is not silent. Look at frames taken from the MP4s.
- [ ] **Step 4:** commit the code.

**STOP. The owner watches both videos.** When approved, copy them with their voice files to `.private/videos/<slug>/`.

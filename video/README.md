# Lesson videos

Lingaru's own short lesson videos, made with [Remotion](https://www.remotion.dev). One script file gives two videos in the same look: landscape (1920x1080) and portrait (1080x1920). The app's pages do not depend on this folder; one command, `load_lesson_videos`, reads `scripts/` and `out/`.

The design is in [`docs/superpowers/specs/2026-12-24-lesson-videos-design.md`](../docs/superpowers/specs/2026-12-24-lesson-videos-design.md).

## Add a video

1. Copy `scripts/passe-compose-imparfait.json` to `scripts/<slug>.json`. Set `slug` (the file name), `title`, `level` and `lesson` (the slug of a topic in `data/grammar_booster_fr.json`).
2. Write the scenes (see [the script](#the-script)).
3. `npm run check`. It lists every error with its file and scene, and gives the length the video will have, from assumed line lengths.
4. `npm run stills -- <slug>`. Look at every picture in `out/stills/<slug>/`, in both shapes. Start with `sheet-16x9.png` and `sheet-9x16.png`, the overviews.
5. Have the French read by someone who can judge it as a teacher would.
6. Make the voice (see [the voice](#the-voice)), and listen to every line.
7. `npm run render -- <slug>`, and watch both videos to the end, with sound.
8. Put it on its grammar topic in the app: `python manage.py load_lesson_videos ../video/out --only <slug>` in `backend/` (see [Load a lesson video](../docs/wiki/Content-Data-Pipeline.md#load-a-lesson-video)).

A new video needs a new script and no new code, as long as it is about the imparfait and the passé composé. Two things are not in the script yet: only these two tenses have a name, a colour and a sign (`src/theme.mjs`), and the outro always shows their bar and point (`src/scenes/Outro.jsx`). A video on another subject needs code for both.

## Commands

Run them in `video/`, with Node 22 or later, after `npm ci`.

| Command | What it does |
|---|---|
| `npm run check` | Checks every script. CI runs it |
| `npm test` | The tests. CI runs them |
| `npm run stills -- <slug>` | One picture per scene and shape, taken when the scene has settled (two for a question: asking, answered), and one overview per shape. The first run downloads Remotion's own browser, about 140 MB. No window opens |
| `npm run render -- <slug>` | `out/<slug>-16x9.mp4`, `out/<slug>-9x16.mp4` and a cover for each (`-cover.jpg`: the hook, with both signs in place). It needs the voice of every line, and says which one is missing. It also sets the level of the voice (see [the voice](#the-voice)) and prints how loud each video is |

For a test, `--out <folder>` (stills and render) writes somewhere else than `out/`, and `--voice <folder>` (render) takes the recordings from another folder.

`out/` and `voice/` are ignored by git.

## The voice

A Django command makes it, with the app's Gemini voice. Run it on the computer, not in Docker, in `backend/`, with the backend's Python and `GEMINI_API_KEY` set as for the app:

```sh
python manage.py voice_video <slug>             # makes the lines that are missing
python manage.py voice_video <slug> --retake 3  # makes line 3 again
```

It writes one WAV per line and `voice.json` in `voice/<slug>/`, and lists the lines with their numbers and lengths. A line is kept as long as its text, the voice, the model and the reading instruction (`STYLE` in `backend/services/tts/video_voice.py`) are the same, so changing one line costs one call. Gemini's free plan takes about 3 lines a minute, so the command waits when it is refused, twice at most. If Gemini still fails, the command stops and says so: run it again to go on from there. A silent recording counts as a failure and is not kept. No other voice ever steps in. The app's own audio does not change.

**The level.** Gemini reads one line louder than the next, and all of them quieter than the social apps play. The render gives each line one gain, the same from its start to its end, so that all are at about -14 LUFS, and lowers the few peaks above -1.5 dB (`bin/level.mjs`). The recordings in `voice/` are not changed.

## The script

Every scene has a `type` and `lines`: what the voice says, one recording per line. The lines are also the captions, so the two cannot differ.

| Type | Shows | Other fields |
|---|---|---|
| `hook` | The two forms the video compares | `options`: two texts, with marks |
| `rule` | The name of a tense and its sign | `tense` |
| `example` | A sentence with its key words marked, and its meaning | `tense`, `show`, `translation` (English) |
| `timeline` | Both tenses in one sentence: the point lands on the bar | `show`, with both tenses marked. The labels of the signs are the names of the tenses |
| `question` | Two choices, time to think, the answer | `options` (two texts, no marks), `answer` (0 or 1), `answerTense`, `think` (seconds), `answerLines` (said after the pause). Optional: `context`, the clue shown above the choices, in the words of the voice (`Quand Paul est arrivé…`) |
| `outro` | The name Lingaru | none |

A tense is `imparfait` or `passe-compose`.

**Marks.** In `show`, and in the `options` of a hook, put the key words in brackets: `Il pleuv[ait].` takes the tense of the scene, `Je [lisais|imparfait]` names its own. Without its brackets, `show` must be exactly the lines joined by a space, and an option must be part of what is said.

**What the check cannot see.** `answerTense` is the tense of the right option. The check does not know French, so read it again: with the wrong tense, the answer gets the wrong name and sign. It does check that `answerLines` say the right option and not the other.

**Spaces and apostrophes.** Write plain ones. The screen gets no-break spaces and curled apostrophes by itself (`src/script/typography.mjs`).

## Rules

- French, and the viewer is "tu". Only `translation` is in English.
- No dashes as punctuation (nor a hyphen between spaces), no emoji. The check refuses them.
- At most 60 seconds. The check refuses more.
- Captions are 60 px, because many people watch on a phone without sound. A caption has room for two lines in landscape and three in portrait. The check refuses a longer line: split it in two.
- The other texts take the biggest size that fits. The check refuses one that does not fit at 44 px in both shapes, and a `context` of more than one line.
- `example` and `timeline` have no caption, because the big sentence is the caption. (`OWN_CAPTION` in `src/theme.mjs`; `backend/apps/grammar/lesson_videos.py` has the same list for the transcript.)
- Imparfait is always a bar and passé composé always a point, each in its own colour. Colour is never the only sign. Words in the imparfait are underlined; the point is only drawn big, on a line of time, because a small one under a letter reads as an accent.
- Motion explains something (the bar grows, the point lands) or it is not there.
- Text is at least 44 px. In portrait, nothing goes in the top 12% or the bottom 22%, where the social apps put their own text and buttons, nor within 64 px of the sides. In landscape, 5% stays free on every side. The boxes are in `src/theme.mjs`, with tests.

## Where things are

| Path | Content |
|---|---|
| `scripts/` | One file per video |
| `bin/` | The commands |
| `src/script/` | The check, the marks, the timings, and reading the files. No Remotion |
| `src/theme.mjs` | Colours (read from the app's `tokens.json`), the two tenses, both shapes, the address for the outro |
| `src/fit.mjs` | How big a text can be in its room |
| `src/layout.mjs` | How much room each text has. The scenes and the check both use it |
| `src/sound.mjs` | The level and the peaks of the voice |
| `src/parts/` | What scenes share: the sky, the panel, captions, marked words, the line of time |
| `src/scenes/` | One component per scene type |

**The address.** The outro shows only the name. When the app is online, set `ADDRESS` in `src/theme.mjs`.

**Updating Remotion.** All `remotion` and `@remotion/*` packages must have the same exact version; a test checks it. After an update, make the stills again and look at them.

## Licence of Remotion

Remotion is not open source. It is free for individuals and for companies of up to 3 people. If Lingaru becomes a company of 4 or more people, it needs a paid licence: see [remotion.dev/license](https://www.remotion.dev/license).

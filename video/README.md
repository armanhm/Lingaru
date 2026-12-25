# Lesson videos

Lingaru's own short lesson videos, made with [Remotion](https://www.remotion.dev). One script file gives two videos in the same look: landscape (1920x1080) and portrait (1080x1920). The app's pages do not depend on this folder; one command, `load_lesson_videos`, reads `scripts/` and `out/`.

The design is in [`docs/superpowers/specs/2026-12-24-lesson-videos-design.md`](../docs/superpowers/specs/2026-12-24-lesson-videos-design.md).

## Add a video

1. Copy `scripts/passe-compose-imparfait.json` to `scripts/<slug>.json`. Set `slug` (the file name), `title`, `level` and `lesson` (the slug of a topic in `data/grammar_booster_fr.json`).
2. Write the scenes (see [the script](#the-script)).
3. `npm run check`. It lists every error with its file and scene, and gives the length the video will have, from assumed line lengths (the speeds of the pilot's voice: slower for questions, faster for long lines). Above 57 s it warns, because the voice may pass the limit of 60 s.
4. `npm run stills -- <slug>`. Look at every picture in `out/stills/<slug>/`, in both shapes. Start with `sheet-16x9.png` and `sheet-9x16.png`, the overviews.
5. Have the French read by someone who can judge it as a teacher would.
6. Make the voice (see [the voice](#the-voice)), and listen to every line.
7. `npm run render -- <slug>`, and watch both videos to the end, with sound.
8. Put it on its grammar topic in the app: `python manage.py load_lesson_videos ../video/out --only <slug>` in `backend/` (see [Load a lesson video](../docs/wiki/Content-Data-Pipeline.md#load-a-lesson-video)).

A video that compares two ideas needs a script and no code, as long as one of the [pairs of signs](#the-two-ideas) says what the two ideas are about and the [scene types](#the-script) can tell it. A new pair of signs, a new scene type, or a video about one idea or three needs code.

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

A Django command makes it, with the app's Gemini voice. Run it on the computer, not in Docker, in `backend/`, with the backend's Python, and `GEMINI_API_KEY` and `GROQ_API_KEY` set as for the app:

```sh
python manage.py voice_video <slug>             # makes the lines that are missing
python manage.py voice_video <slug> --retake 3  # makes line 3 again, alone
python manage.py voice_video <slug> --all       # makes every line again, for the most even voice
```

It writes one WAV per line and `voice.json` in `voice/<slug>/`, and lists the lines with their numbers and lengths. A line is kept as long as its text, the voice, the model and the reading instruction (`STYLE` in `backend/services/tts/video_voice.py`) are the same. A silent recording counts as a failure and is not kept. No other voice ever steps in. The app's own audio does not change.

**One take.** Gemini's free plan allows about 10 voice requests a day, and the app's own audio shares them. So all missing lines are one request, with a pause between them, and the command says first how many requests it will make. The recording is then cut into its lines (`backend/services/tts/take.py`): Groq's Whisper says which word is heard when, the words are matched to the script, and each cut is made in the pause between two lines.

**Every line is heard alone** before it is kept, or replaces an old recording: Groq gets each piece again, and a piece whose words are not those of its line is refused. Groq takes only a few requests a minute, so this goes one by one, about 7 s a line.

**When a line is not right.** The command never guesses. It stops and names the line when a word is missing, extra or said twice, or when there is no clear pause next to it. The other lines are kept, and the message ends with the command that costs least from there.

**What to listen to.** Lines the command keeps, but is not sure about, are listed at the end. Use `--retake 4` if line 4 is bad.

- A word that sounds different: Whisper may be wrong, or the voice. Another spelling of the same sound is fine and not listed.
- A sound without a word, like an "euh". This can be a false alarm. An "euh" spoken right against a word may be missed.
- A line slower than 8.5 or faster than 14.5 characters a second. The list gives the length and the speed of every line.

**The take stays** in the folder: Gemini's reply (`take-….reply.json`), its sound (`.wav`), and its lines with the words heard (`.json`). If Groq is not set up, fails or has had enough, run the same command again later: it goes on from there, without a new request to Gemini. If the script changed in the meantime, the command cuts that take first, keeps the lines that are still in the script, and names the line that is missing.

**The limits.** A limit of a minute is waited out, twice at most, for Gemini and for Groq. A longer one is not. For Gemini's limit of a day, the command says in about how many hours it starts again (midnight in California, unless the reply says otherwise).

**The level.** Gemini reads one line louder than the next, and all of them quieter than the social apps play. The render gives each line one gain, the same from its start to its end, so that all are at about -14 LUFS, and lowers the few peaks above -1.5 dB (`bin/level.mjs`). The recordings in `voice/` are not changed. A line that would need more than 15 dB stops the render, with its number and its text: make it again.

## The script

Every scene has a `type` and `lines`: what the voice says, one recording per line. The lines are also the captions, so the two cannot differ.

| Type | Shows | Other fields |
|---|---|---|
| `hook` | The two forms the video compares, joined by the "ou" or "et" the voice says | `options`: two texts, each with a mark of its own idea |
| `rule` | The name of an idea and its sign. The voice says the name (a "+" is not said) | `idea` |
| `example` | A sentence with its key words marked, and its meaning | `idea`, `show`, `translation` (English) |
| `swap` | A group of words gives way to a small one | `idea`, `from` and `to` (the two sentences, one line each, with one mark each and the same words around it), `translation` (English, of the second sentence) |
| `both` | Both ideas in one or two sentences, their signs in one drawing. Each line said starts a line on the screen | `show`, with both ideas marked. Optional: `note`, a short remark, said last |
| `mistake` | A common mistake, struck through under "On ne dit pas" and a cross, then the right words under "On dit" and a tick | `idea`, `wrong` (no mark), `right` (with a mark). Its two lines are exactly `On ne dit pas : <wrong>.` and `On dit : <right>.` |
| `question` | Two choices, time to think, the answer | `options` (two texts, no marks), `answer` (0 or 1), `answerIdea`, `think` (seconds), `answerLines` (said after the pause). Optional: `context`, the clue shown above the choices, in the words of the voice (`Quand Paul est arrivé…`); `mark`, the words of the right option to mark in the answer (`me la`). Without it, all that differs from the other option is marked |
| `outro` | The name Lingaru, over the two signs | none |

### The two ideas

`ideas` names the two things the video compares: `{ "id": "en", "label": "en", "sign": "out" }`. The scenes use the `id`, the screen shows the `label`. Each idea keeps one colour (the first is warm, the second blue) and one sign through the whole video. Signs come in pairs (`src/ideas.mjs`):

| Signs | Say | Used for |
|---|---|---|
| `bar` and `point` | On a line of time: what was going on, what happened | imparfait, passé composé |
| `in` and `out` | Something goes to a place, something comes out of it | y, en |
| `act` and `move` | The one who acts reaches a thing, the one who acts moves | avoir, être |
| `open` and `imagined` | A road that is there, a road that is only imagined | si + présent, si + imparfait; indicatif, subjonctif; the real past, the imagined past |
| `act` and `via` | The one who acts reaches a thing straight away, or through a small word in between | le, lui |
| `act` and `acted` | The one who acts, the thing someone acts on: the coloured one is the one we speak of | qui, que; mieux, meilleur; gérondif, participe présent |
| `after` and `before` | The thing comes afterwards and changes nothing, the thing comes first and passes something on | the participle with avoir, and of verbs with se |
| `some` and `none` | Some of a thing, only its empty places | du, pas de |
| `earlier` and `next` | On a line of time, what had happened before a moment, what happened after it | plus-que-parfait, passé composé |
| `soon` and `later` | On a line of time that starts now, what is near and what is far | futur proche, futur simple; si + présent and its result in the futur |
| `ahead` and `behind` | A small word before a wide one, a small word after it | pronouns with the impératif, the place of the adjective |
| `chosen` and `nameless` | One thing among others of its kind, a thing without a name | celui qui, ce qui |
| `act` and `anyone` | Someone acts, nobody says who acts | il faut que, il faut |
| `act` and `blocked` | What is done reaches its thing, what is done is stopped before it | grâce à, à cause de |

All pairs but the first share one alphabet: a disc moves, acts or happens, a ring is a place, a square is a thing, an upright mark is a small word in between or another moment, dashes are only imagined or not there. Two blocks are two words, the small one beside the wide one.

**Marks.** In `show`, and in the `options` of a hook, put the key words in brackets: `Il pleuv[ait].` takes the idea of the scene, `Je [lisais|imparfait]` names its own. Without its brackets, `show` must be exactly the lines joined by a space, and an option must be part of what is said.

**What the check cannot see.** It does not know French, so read these again:

- `idea` and `answerIdea`: with the wrong idea, a right sentence gets the wrong name, colour and sign. For a `rule`, the check does ask that the voice says the name of the idea.
- The marks: whether the words in brackets are the ones that matter, and of the idea they name.
- `answer`: whether that option is right. The check only asks that `answerLines` say it and not the other.
- `wrong` and `right` in a mistake: whether the one is wrong and the other right.
- `translation`: whether it means the same.

**Spaces and apostrophes.** Write plain ones. The screen gets no-break spaces and curled apostrophes by itself (`src/script/typography.mjs`).

## Rules

- French, and the viewer is "tu". Only `translation` is in English.
- No dashes as punctuation (nor a hyphen between spaces), no emoji. The check refuses them.
- At most 60 seconds. The check refuses more.
- Captions are 60 px, because many people watch on a phone without sound. A caption has room for two lines in landscape and three in portrait. The check refuses a longer line: split it in two.
- The other texts take the biggest size that fits. The check refuses one that does not fit at 44 px in both shapes, a `context` of more than one line, and the `label` of an idea that would meet the other label or its sign.
- `example`, `swap`, `both` and `mistake` have no caption, because the big sentence is the caption. (`OWN_CAPTION` in `src/theme.mjs`; `backend/apps/grammar/lesson_videos.py` has the same list for the transcript.)
- No quotation marks in what is said: the voice may read them.
- A wrong sentence is only ever shown in `mistake`, or as an option of a question.
- Colour is never the only sign of an idea. Marked words are underlined, in dashes when they are only imagined or not there. The words of a point are not underlined: a small one under a letter reads as an accent, so it is only drawn big, on the line of time.
- Motion explains something (the bar grows, the point lands, the words move to the one that replaces them) or it is not there.
- Text is at least 44 px. In portrait, nothing goes in the top 12% or the bottom 22%, where the social apps put their own text and buttons, nor within 64 px of the sides. In landscape, 5% stays free on every side. The boxes are in `src/theme.mjs`, with tests.

## Where things are

| Path | Content |
|---|---|
| `scripts/` | One file per video |
| `bin/` | The commands |
| `src/script/` | The check, the marks, the timings, and reading the files. No Remotion |
| `src/theme.mjs` | Colours (read from the app's `tokens.json`), the two colours of the ideas, both shapes, the address for the outro |
| `src/ideas.mjs` | The pairs of signs, and how two signs share a line |
| `src/fit.mjs` | How big a text can be in its room |
| `src/layout.mjs` | How much room each text has. The scenes and the check both use it |
| `src/sound.mjs` | The level and the peaks of the voice |
| `src/parts/` | What scenes share: the sky, the panel, captions, marked words, the signs |
| `src/scenes/` | One component per scene type |

**The address.** The outro shows only the name. When the app is online, set `ADDRESS` in `src/theme.mjs`.

**Updating Remotion.** All `remotion` and `@remotion/*` packages must have the same exact version; a test checks it. After an update, make the stills again and look at them.

## Licence of Remotion

Remotion is not open source. It is free for individuals and for companies of up to 3 people. If Lingaru becomes a company of 4 or more people, it needs a paid licence: see [remotion.dev/license](https://www.remotion.dev/license).

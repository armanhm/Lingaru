# Lingaru videos: design

Date: 2026-12-24. Status: approved by the owner on 2026-12-24.

## Intent

Lingaru makes its own short lesson videos, from code in this repo, in one recognisable look. The same videos teach inside the app and, posted on YouTube, Instagram and YouTube Shorts, make the app known. Today the app can only embed other people's YouTube videos.

The lesson texts stay as they are. This is not a content overhaul.

## Goals

1. One brand template: every video looks and sounds like the same channel.
2. A new video is mostly a new script file, not new code.
3. Each script gives an MP4 in landscape (16:9) and one in portrait (9:16).
4. The video makes sense with the sound off (captions) and lets you hear the French (voice).
5. A pilot the owner can judge before more are made.

## Non-goals (for now)

- Uploading to YouTube or Instagram. The owner posts the files.
- Videos made on demand by learners, or a video editor in the app.
- Videos for learners of English (new features are French only).
- Music, and characters who present. Both can be added to the template later.

## Anti-goals

- A video that teaches something wrong, or whose captions differ from what is said.
- A video that looks like a generic template and not like the app.
- Slowing the app down: nothing here goes into the app's bundle.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Remotion (chosen by the owner)** | React, like the app, so colours and type carry over. Handles timing, sound and rendering. Not open source: free for individuals and companies of up to 3 people, paid from 4. |
| Motion Canvas or Revideo | Open source, but not React: the look would be rebuilt by hand. |
| Our own recorder (HTML, headless browser, ffmpeg) | Full control, but timing, sound sync and rendering would be ours to build and keep. |

## How it works

    script (JSON) -> voice (one WAV per spoken line) -> timings -> scenes -> MP4 16:9 and 9:16

1. **Script.** One file per video, `video/scripts/<slug>.json`: a title, the CEFR level and an ordered list of scenes. A scene has a type, the spoken lines, what is on screen, and optional pauses. The spoken line is also the caption, so the two cannot differ.
2. **Voice.** A Django command, `voice_video <slug>`, asks the app's Gemini voice for all missing lines in one request, cuts the recording into its lines and writes the WAV files and a `voice.json` with the length of each.
   - It tells the voice what the app's audio does not: read this in French from France, calmly, as a teacher. Otherwise the tone can change from one short line to the next.
   - Gemini reads its text word for word, so the reading instruction goes in the request's speech style, beside the text.
   - A line is kept as long as its text, voice, model and reading instruction are the same, so changing one line makes one new call.
   - One take, because the free plan allows about 10 voice requests a day. Groq's Whisper gives the time of each word, the words are matched to the script, and the cuts are made in the pauses between lines. A line that cannot be placed for sure stops the command. The take stays on disk, so cutting again costs no request.
   - `--retake <line>` asks again for a line that was read badly. It must not get the old recording back: the app's voice code returns the stored file for a text it has seen, so the command does not go through that store.
   - If Gemini fails, the command stops and says so. It never falls back to the app's other voice (gTTS), because a video must not change voice halfway.
   - It runs on the computer, not in Docker (the container does not see `video/`). The app's own audio does not change.
3. **Timings.** Scene lengths come from the measured lines plus the pauses. Nobody types frame numbers.
4. **Render.** `npm run render -- <slug>` in `video/` checks the script, then writes `video/out/<slug>-16x9.mp4`, `<slug>-9x16.mp4` and a cover image for each. It brings the voice to about -14 LUFS, the level of the social apps, with a true peak under -1 dB: one gain per line, so the voice cannot pump. A `stills` command writes one image per scene in both shapes, and works before any voice exists, with assumed lengths.

The code is in a new top-level folder, `video/`, with its own `package.json`. The app does not depend on it. Voice files and rendered videos are not committed. Because a voice line cannot be made again exactly, an approved video is copied with its voice files to `.private/videos/<slug>/` on the owner's computer, which is also ignored by git.

## The template

**Look.** The app's current look, Sky: the daytime sky behind, content on a light panel with rounded corners, the Onest typeface, the app's blue. The app's colours are read from its `tokens.json`, not copied. No emoji, no ruled lines or grid, no dashes used as punctuation.

**Scene types for the pilot:**

| Type | What it shows |
|---|---|
| `hook` | The question the video answers, in large type |
| `rule` | One idea in one sentence, with its name (for example "imparfait") |
| `example` | A French sentence with the key words marked, and a small English translation |
| `swap` | A group of words moves and becomes a small word, such as "en" or "y" |
| `both` | Both ideas in one or two sentences, and their two signs in one drawing |
| `mistake` | A common mistake, struck through under "On ne dit pas", then the right words under "On dit" |
| `question` | A question to the viewer, a pause of 3 seconds, then the answer |
| `outro` | The name Lingaru and one line inviting the viewer to the app |

**The two ideas** a video compares are named in its script. They have a colour each, the same in every scene, and also a sign, so colour is never the only sign. The app has no such pair of colours, so they are defined in the video theme, with a test for their contrast. The app's own colours do not change.

**Two shapes from one script.** Each scene lays itself out for both. In portrait the content stays in the middle, clear of the top and of the lower part where the social apps put their buttons and text. Captions sit above that area.

**Captions** are part of the picture, since most people watch social videos without sound. There is no separate caption file, which would show the words twice. In `example`, `swap`, `both` and `mistake` the large sentence on screen is itself the caption, so it is not repeated below.

They change line by line, not word by word: the voice service gives the sound but not the time of each word, and guessed times would drift.

**Motion** explains something (the bar grows, the point lands, the ending changes) or it is not there. No flashing.

**Length.** The pilot is between 45 and 60 seconds. The render stops with an error above 60 seconds.

## The pilot: passé composé ou imparfait ?

Level B1, from the existing grammar lesson. Voice and captions in French, addressing the viewer as "tu". Examples have a small English translation.

| Scene | Said, and shown | On screen |
|---|---|---|
| `hook` | Le téléphone sonnait, ou le téléphone a sonné ? Les deux sont possibles. Voici comment choisir. | The two forms side by side |
| `rule` | L'imparfait plante le décor : une description, une habitude, ou une action déjà en cours. | "imparfait", a bar that grows |
| `example` | Il pleuvait. Je lisais. | The endings marked. "It was raining. I was reading." |
| `rule` | Le passé composé raconte un événement : ce qui arrive et qui fait avancer l'histoire. | "passé composé", a point that lands |
| `example` | Le téléphone a sonné. | "a sonné" marked. "The phone rang." |
| `both` | Je lisais quand le téléphone a sonné. | The point lands on the bar |
| `question` | À toi. Quand Paul est arrivé, Claire dormait ou Claire a dormi ? (3 seconds) Claire dormait : l'action était déjà en cours. | "Quand Paul est arrivé…", both choices, then the right one stays, on its bar |
| `outro` | Retrouve la leçon et les exercices sur Lingaru. | The name |

A reviewer reads every script as a French teacher before its voice is made.

## Steps

**Step 1: the video kit and the pilot.** The `video/` folder, the voice command, the six scene types, the pilot in both shapes. Work stops twice for the owner: first on the still images, before any voice is made, and then on the finished videos. The voice is made by Claude in the main session with the owner's existing Gemini key, never by a helper agent: about 10 calls for the pilot, plus retakes. Nothing changes in the app. The owner decides here whether the look and the voice are right.

**Step 2: our videos in the app.** Grammar pages have no video today; only lessons do, and only as a YouTube link. This step adds our own file to a grammar topic, in a normal video player that never starts by itself, with the script as a written transcript below it. It gets its own short design once the pilot is approved.

**Step 3: more videos.** The next grammar topics, then the TCF introduction. Topics are chosen with the owner.

This document covers step 1. The plan covers step 1 only.

## Tests

- The script check: unknown scene types, missing text, dashes and emoji are refused, with the file and scene named.
- Timings from given voice lengths, including the pauses and the 60 second limit.
- The voice command with a fake voice: one call for all missing lines, cuts only where the words are certain, a retake that really asks again, stopping on failure, no fallback voice. Tests never call the real service.
- CI checks the `video/` code and tests but does not render videos.
- Before the owner sees them: every scene looked at as a still in both shapes, and the finished files checked for length, size and sound.

## Risks

- **Voice quality and limits.** The free Gemini voice has a daily limit, and a line may be read oddly. All missing lines are one call, and one file per line keeps a retake to one call. The limit is shared with the app's own audio.
- **Licence.** If Lingaru becomes a company of 4 or more people, Remotion needs a paid licence. `video/README.md` says so.
- **Rules of the platforms.** YouTube and Instagram have rules on labelling AI-made content. The owner checks them when posting.
- **No public address.** The app is not online at the moment (its server is off), so a viewer cannot reach it. The outro shows only the name. The address is one setting in the template, to fill in when the app is back online. It is worth having it online before posting.

## Left to the builder

Exact motion and spacing, the internal layout of `video/`, how the script check is written, and the Remotion setup, as long as the rules above hold. A short guide, `video/README.md`, explains how to add a video, so a person or Claude can do it the same way each time.

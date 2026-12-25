# Our lesson videos on the grammar pages

Date: 2026-12-25. Step 2 of `2026-12-24-lesson-videos-design.md`. The owner approved the place and the look from pictures.

## Why

The first video is finished, but a learner cannot watch it in the app. A grammar topic with a video should show it where the learner reads about that topic.

## What the learner sees

- On a grammar topic page, under the title and the summary and above "Explanation": the video in 16:9 with rounded corners, its cover, a round play button at the bottom left and its length at the bottom right.
- It never starts by itself and nothing of the video file loads before play. After play: the browser's own controls (pause, position, sound, full screen).
- Below it, "Read what is said" opens and closes the spoken French, one line per caption. Closed at first.
- If the file cannot be played, a calm line says so and the transcript opens. The rest of the page never depends on the video.
- A topic without a video looks exactly as today. French topics only.

## Approaches

| Approach | Trade-off |
|---|---|
| **The file in the app's media store, loaded by a command (chosen)** | No outside service, no tracking, works offline from YouTube. The owner's server delivers about 4 MB per play. |
| The file in the repository | Simple to deploy, but the repository grows by 4 MB for every version of every video. |
| YouTube on the page | No traffic for us, but ads, tracking and other videos beside our own. |

## How it works

- **Data:** `TopicVideo` in `apps/grammar`: one per topic, the video, the cover, the length in seconds, the width and height, the transcript (a list of lines). It goes when its topic goes.
- **Command:** `load_lesson_videos <folder> [--only <slug>] [--dry-run]`. For each `video/scripts/<slug>.json` it looks for `<slug>-16x9.mp4` and `<slug>-16x9-cover.jpg` in the folder or in a subfolder of it, finds the topic by the script's `lesson`, and takes the transcript from the script's spoken lines, so it cannot differ from the captions. Loading the same files again changes nothing; a new version replaces the old one, and the old files go after the new ones are saved. A missing topic or file is named and skipped; the command then ends with an error.
- **File names** carry a short hash of the content, so a browser never keeps an old version.
- **API:** the topic detail gets `video`: null, or the addresses, length, size and transcript. The topic list does not change and costs no extra query.
- **Range requests:** a player needs them to jump, and Safari needs them to play at all. nginx answers them. Django's development server does not, so in development the media address gets a small view that does.

## Not in this step

Counting views, XP for watching, videos in lessons or in the daily session, the 9:16 version, subtitles as a separate track (the captions are in the picture).

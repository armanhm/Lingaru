<div align="center">

# Lingaru

**Learn French a little every day, from A1 to C2, and see how far you have come.**

A calm, open-source web app with a daily session, real exam practice, a memory model that knows when you are about to forget a word, and a tutor you can ask anything.

[![Checks](https://github.com/armanhm/Lingaru/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/armanhm/Lingaru/actions/workflows/ci.yml) [![Latest release](https://img.shields.io/github/v/release/armanhm/Lingaru?label=release)](https://github.com/armanhm/Lingaru/releases/latest) [![License: MIT](https://img.shields.io/github/license/armanhm/Lingaru)](LICENSE)

[What it does](#what-it-does) · [Try it](#try-it-on-your-computer) · [How it is built](#how-it-is-built) · [What's new](https://github.com/armanhm/Lingaru/releases/latest) · [Documentation](docs/README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/evolution/2026-12/dashboard-night.png">
  <img src="docs/evolution/2026-12/dashboard-day.png" width="900" alt="The first page: a path from your start to your goal, today's session, a compass of your skills and a calendar of the days you practised">
</picture>

<sub>The first page. The path shows where you started, where you are and where you are going. The sky follows the time and the weather in your city.</sub>

</div>

## What it does

### A session made for today

Eight questions, a short text to write and a minute to speak, built around what you find hard right now. About fifteen minutes, and tomorrow's is different.

### Lessons that fit in a minute

Short videos of our own for the points everyone mixes up: *en* or *y*, *passé composé* or *imparfait*, *le* or *lui*. Each has captions, a French voice, a question to answer and the text to read. They sit on top of 59 grammar topics, with 442 exercises, at least six on each.

<div align="center">
<img src="docs/readme/lesson-video.gif" width="640" alt="Part of the lesson on en and y: Lyon ? J'y vais lundi. J'en reviens jeudi.">
</div>

### Words that come back at the right moment

A memory model (FSRS) works out when you are about to forget a word and brings it back then. You review a short set each day, and see how well you know your words.

| | |
|---|---|
| ![A flashcard](docs/evolution/2026-12/flashcards-day.png) | ![How well you know your words](docs/readme/words.png) |

### Real exam practice

TCF reading, listening and writing, with the timer of the real test or without it. Your writing gets a mark, feedback and corrections. In training you also get useful phrases, hints and an "I'm stuck" button. The report shows a level only when there is enough behind it.

<div align="center">
<img src="docs/evolution/2026-12/training-writing.png" width="640" alt="Writing practice with useful phrases and hints beside the text">
</div>

### A tutor, and much more

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/chat-night.png">
  <img src="docs/readme/chat-day.png" width="760" alt="A conversation with the assistant, with a correction under the learner's message">
</picture>
</div>

- **Ask anything,** by text, voice or picture. Specialised tutors help with one skill at a time.
- **Practise:** dictation, pronunciation, conjugation and six small games.
- **Read:** news at your level, short daily articles, and a dictionary one click away.
- **On your phone:** the web app fits a small screen, and there is a Telegram bot.
- **Learning English?** Lingaru teaches that too, with fewer features for now.

### Made to be looked at every day

Nine fixed looks and a living sky, glass panels, and a menu at the bottom, at the top or on the left. Everything works by keyboard and respects reduced motion.

| | |
|---|---|
| ![The Garden theme](docs/readme/theme-garden.png) | ![The Forest theme](docs/readme/theme-forest.png) |

### Your data is yours

Download everything Lingaru keeps about you as one ZIP file, or delete your account with all your data. You can also run the whole app yourself.

## Try it on your computer

You need [Docker](https://docs.docker.com/get-docker/). The AI features also need a free [Gemini](https://aistudio.google.com/apikey) or [Groq](https://console.groq.com/keys) key; the rest works without one.

```bash
git clone https://github.com/armanhm/Lingaru.git && cd Lingaru
cp .env.example .env      # set DJANGO_SECRET_KEY, and your AI keys if you have them
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
docker compose exec django python manage.py migrate
docker compose exec django python manage.py createsuperuser
```

Then open http://localhost. A new database is empty: [Content Data Pipeline](docs/wiki/Content-Data-Pipeline.md) says how to load the lessons, words and exercises that come with the repository. [Getting Started](docs/wiki/Getting-Started.md) also shows how to run it without Docker.

## How it is built

| Part | With |
|---|---|
| **Backend** | Django 6.1, Django REST Framework, Celery, PostgreSQL 16, Redis |
| **Frontend** | React 19, Vite 8, Tailwind CSS 4, in English and French |
| **AI** | Gemini, Groq and other providers behind one layer that spreads the work over their free plans and falls back when one fails |
| **Reviews** | FSRS, an open memory model |
| **Lesson videos** | Made from code with Remotion, in [`video/`](video/) |
| **Quality** | Thousands of automatic tests, accessibility and contrast checks, and screenshots compared on every change |

Read more:

| Page | What you find there |
|---|---|
| [Architecture](docs/wiki/Architecture.md) | How the parts fit together |
| [Specs](docs/README.md#specs) | Every endpoint and rule, domain by domain |
| [Deployment and Operations](docs/wiki/Deployment-and-Operations.md) | Running it on a server: settings, backups, monitoring |
| [Telegram Bot](docs/wiki/Telegram-Bot.md) | Setup and commands |
| [How Lingaru grew](docs/evolution.md) | The story so far, with pictures and lessons learned |

## Take part

Ideas, bug reports and corrections of our French are welcome in the [issues](https://github.com/armanhm/Lingaru/issues). [CONTRIBUTING.md](CONTRIBUTING.md) explains how to work on the code, and [SECURITY.md](SECURITY.md) how to report a security problem in private.

**If Lingaru helps you learn, a star helps others find it.**

## License

[MIT](LICENSE). Remotion, used only in `video/`, has its own license.

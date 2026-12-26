# The tutor's reply appears word by word

**Draft, not approved.** For the owner to decide on. Nothing is built. It covers the first part of #124: the typed chat on the web. The live voice tutor stays in #124.

**Why.** The learner looks at three dots until the whole reply is there, up to 20 seconds. The models write a reply piece by piece, but we wait for the last piece before we show the first. The total time stays the same; the learner starts to read much sooner.

**What the learner sees.** They send a message and see the dots. The first words appear, and the text grows to its end, with the dots under it until all is there. Cards, "from your documents" and the button to listen come when the text is complete. Send is a Stop button while the text grows. When nothing goes wrong, the finished message is the same as today's.

**Goals.** The first words as soon as a model writes them. A turn is still stored whole, once. No extra AI request when all goes well. No new service to run.

**Not goals.** Voice messages, pictures and Telegram: they answer whole, as today. Shorter replies or another prompt. Reading aloud while the text grows. Going on with a half reply after a reload.

## What the owner decides

| | Question | Proposal |
|---|---|---|
| 1 | A model fails while the learner is reading. What now? | The next model starts a new reply. The half text stays until the first new words replace it. If no model is left: as today, nothing is stored and the learner's words go back to the field. If only the cards were missing, the text is kept without them. |
| 2 | A Stop button? | Yes. The text shown at that moment is kept as the reply, without cards. |
| 3 | The learner leaves the page in the middle | As today: the reply is finished and stored, and is there when they return. |
| 4 | Agents' pages too? | Yes, after Ask. The server part is the same; their page sends in its own way and needs its own change. |
| 5 | Learners of English too? | Yes: only the way the text appears changes, not what the tutor says. |
| 6 | Before or after the lookups (#381)? | After. Both change the same function, and that plan is ready. |
| 7 | Threads in the production server? | Yes, before the app goes online. Django's own server has them already. |

## Three ways to do it

1. **The answer to the same request is sent in pieces** (recommended). Django sends one line of JSON for each piece, and the page reads them as they come. It costs a second way through the AI pool, care for repeated messages, and one header for nginx. A reply holds a web worker while it is written, as today, but for up to 40 seconds instead of 20 in the worst case. Three replies at once fill the three workers, as today.
2. **An async server (ASGI).** One process could hold hundreds of open replies. But the AI pool, the database code and the memory step are all ordinary blocking code: they would move to threads or be rewritten, and the server would change locally and in production. Too much for the number of learners we have.
3. **A background job writes the reply, and the page asks for news every half second.** It survives a reload and frees the web worker. But it needs Celery and Redis running, and locally Celery runs inside the request. It also adds many small requests and stores half replies.

## What was tried

No AI service was called. A made-up provider on the same computer spoke the two formats, and the app's own client packages read it.

| Question | Result |
|---|---|
| Gemini and Gemma (`google-genai` 3.12.0) | yes, `generate_content_stream`. Google's page on Gemma does not mention pieces: check by hand |
| Groq, Cloudflare, OpenRouter (`httpx` 0.28.1) | yes, `client.stream` with `"stream": true`. Cloudflare's page does not say if it gives the token count |
| A line that ends too early | both can end **without an error**. Only the finish reason in the last piece says that a reply is complete |
| Django's own server, gunicorn, Vite's proxy, Chromium | pieces arrive one by one |
| nginx as configured | all at once, at the end. With the header `X-Accel-Buffering: no`: one by one |
| A 37-second answer from a sync worker | complete, because each piece calls `heartbeat.beat()` |
| Leaving after 3 pieces | Django calls `close()` on the answer; the turn was finished and stored there |
| Four at once with three sync workers | the fourth waited for a free worker. With `--threads 4`, six ran together |
| axios 1.22 with its `fetch` adapter | reads pieces and keeps our interceptors (token, sign-in) |

The try used the real `prepare` and `store`, a throwaway database and a small view. It is not in the repository. Stop was not tried.

**Found on the way, a bug of today:** `google-genai` now sends through `httpx2`, but `services/llm/gemini.py` catches the errors of `httpx`. So a Gemini timeout counts as an unknown error, and a model that only our own deadline cut short is parked for 3 minutes. This should be fixed first, on its own.

## How it works

**Providers** (`services/llm/base.py`). A new method `stream(messages, system_prompt, *, silence, total, tools=None)` gives pieces of text and returns the usual `LLMResponse` at the end. A provider without its own version gives the whole text as one piece.

- `silence` goes to the HTTP client. `total` goes into Gemini's `X-Server-Timeout`, which would otherwise end a long reply early.
- A chunk without text (a model that thinks first) gives an empty piece, so that the clock and the sign of life go on.
- Pieces that end without a finish reason, or an error among them, raise `ProviderFailed`. Without a token count, the pool keeps its estimate.

**The pool** (`pool.py`). `AIPool.stream(...)` keeps today's order, limits, parking and log rows, and at most three sends. When a model fails, the next one is asked. If the failed one had given any text, the pool first says `Restart`; the engine passes that on only when the learner had seen something.

Time needs new rules, because a timeout in both packages means "silent for so long", not "the whole reply":

| Rule | Seconds |
|---|---|
| A model may be silent, before its first words or between two pieces | 15, or what is left of the 20 when it is asked |
| The first words must be there, whichever model writes them | 20, as today |
| A reply that is flowing is ended | 40 |

All count from the start of the pool's work. The pool looks at the clock at each piece, empty ones too, and calls `heartbeat.beat()` there and before each send: gunicorn stops a worker that is silent for 30 seconds. A reply ended at 40 seconds counts as failed.

**The engine** (`engine.py`). `send_pieces(prepared)` stands beside `send`. It collects the raw text and gives only what is safe to show. A new function in `blocks.py`, `shown_so_far(raw)`, holds back the cards, with or without their ` ``` ` fence, a last line that starts with `[` (perhaps a copied card line), and spaces, backticks and long dashes at the very end. Then it applies `strip_em_dashes` and `drop_card_notes`. A trial version was run letter by letter over 75 replies, most of them from the existing tests: what was shown was always the beginning of the final text. If a model fails after the cards have begun, the engine asks no other and stores the text. At the end `extract_blocks` reads the whole reply, as today, and `store` is not changed.

**The view** (`views.py`). The page adds `"stream": true` to the same request. The view waits for the first line before it answers, so a refusal (400, 404, 409) or "no model" (503) keeps its status. Then come these lines, as `application/x-ndjson`:

```
{"type": "text", "text": "Bonjour ! "}      more text, to add at the end
{"type": "restart"}                          a new reply begins (decision 1)
{"type": "done", "reply": "...", "blocks": [...], ...}   stored: all of today's answer
{"type": "note", "memory_saved": {...}}      a note was saved
{"type": "failed", "status": 503}            nothing was stored
```

- `done` holds the whole text, and the page shows that one.
- **The memory step** runs after `done`, so it no longer holds back the reply. Its line comes up to 4 seconds later, if there is a note.
- The answer is an object with `close()`, not a generator: `close()` on a generator that has not started runs nothing. `close()` finishes the reply, stores it, runs the memory step and never raises.
- **A new badge** is announced in a header today, and headers are gone by then. The middleware has also stopped listening, so the answer object collects the badges itself while it stores. `done` carries `"new_badges": true` instead.
- A setting, `CHAT_STREAM`, turns it off without a release: the view then answers whole.

**A message sent twice** (`send_once.py`). Today the key is freed when the view returns. With pieces, the view returns before the turn is stored, so a second send would be answered again. The answer object therefore keeps the key until the turn is stored or has failed. `RUNNING_SECONDS` goes from 60 to 90.

**Stop.** The page freezes the text at once and sends `POST /api/assistant/sends/<key>/stop/`. That leaves a mark in the cache for 90 seconds, under the learner's own name. The engine looks for it between pieces (at most every 0.3 seconds), after a failure and before each send. It stores the last text shown, whichever model wrote it, with that model's provider name and 0 tokens. The log says "answered", and no model is parked. `done` then brings the stored text.

- A closed line cannot mean Stop, because leaving the page looks the same.
- The button shows only once there are words, and only in the chat of that reply.
- A silent model delays the end of a Stop by up to 15 seconds. When all workers are busy, the Stop waits too: one more reason for decision 7.

**With the lookups (#381).** There, most first requests go out with tools, and a reply without a call is the answer. This is why `stream` takes tools. That plan's budget of requests and seconds stays in charge, with the 40 seconds added for a flowing answer. A beginning that looks like a call written as text is held back. The names of the lookups can travel as lines in the typed chat; a "no model" after such a line comes as `failed`.

## On the page

- **The growing text** is a piece of its own (`WritingReply`), so the thread above is not drawn again. It takes new text at most ten times a second: drawing 2,000 characters of markdown took about 5 ms here, 4,000 about 8. A `**` not closed yet is hidden. At `done` the usual message takes its place.
- **Screen reader.** The thread is a `log`, which reads out what is added. The growing text is hidden from it (`aria-hidden`, links as plain text), and the "Thinking…" of today stays. At `done` the finished message is read once.
- **Reduced motion.** The text grows by whole sentences, and nothing slides.
- **Scrolling.** The thread follows the text until the reply's first line is at the top, then stays, so that the learner reads in peace. If they scroll, it stops following. `done` moves nothing.
- **Another chat opened meanwhile.** Ask reads on in the background and shows nothing, as today (`threadRef`, `readAgain`). The field there stays off until the reply is done, also as today, but that can now take 40 seconds.

## What can go wrong

| Case | What happens |
|---|---|
| The line drops | The text stays, with "Connection lost". The page asks `GET sends/<key>/` every 3 seconds, and the field is off. Stored: the chat is read again. Unknown, or no answer after 90 seconds: the words go back to the field and stay kept on the device, as today. |
| The worker is stopped (a new release) | The same. Nothing was stored; the key runs out after 90 seconds. |
| The turn cannot be stored | `failed` with 500: the text goes, the words come back. |
| Something else in front of nginx collects the pieces | The reply comes whole at the end, as today. |
| Many learners at once | They wait for a worker, as today: decision 7. With threads, each has its own database connection (12 at most), and gunicorn no longer stops a single hanging request: our own time limits must do it. |

Logs keep to the types of errors, never the text.

## How we know it works

- **Server tests**, without a network: every case of the made-up provider (complete, thinking first, silent, stuck, cut, ended too early, refused), the three time rules with a test clock, Stop, leaving early, the same key twice, a new badge, the setting off. `shown_so_far` runs letter by letter over all replies in the tests. The tests of the whole answer stay as they are.
- **Page tests:** restart, failure, lost line, Stop, another chat, scrolling, reduced motion, one message in the screen reader's log. One smoke test in a real browser.
- **By hand, before the merge:** each chat model once, with and without cards, and a look at the free limits. The time to the first words is written down beside the total time, so that the gain is a number.

## Order

First the `httpx2` fix. Then three pull requests: the server with `CHAT_STREAM` off; Ask, shown to the owner before it is merged; Stop and the agents' pages.

# One chat engine, and a tutor that fits the learner's level

**Why.** The tutor speaks at "B1-B2" to everyone, hears "grammar, 5 times" but not which rule, and repeats corrections that already stand under the learner's message. Only the typed chat knows the learner's notes and documents: voice, pictures and Telegram do not. The owner chose on 26 December 2026: the level adapts by itself, the learner has the last word in the chat, and corrections stay under the message.

**Goals.** Answers the learner understands and can grow from. The same tutor wherever they talk to it. No extra AI request per message.

**Not goals.** Replies word by word (#124, later). A second AI that judges each reply (longer waits, twice the free requests). A new placement test. Any change to how the daily session finds its level. Learners of English keep the tutor they have; step 1 serves them too, step 2 is for French.

## Step 1. One engine (#84)

One service answers a turn for the web chat, an agent, voice, a picture and Telegram (`/chat` with its photos and voice, and `/agents`). It builds the instructions and the history, asks the AI, reads the cards, stores the turn, and gives points. The views and the bot only translate to and from it.

| | Today | After |
|---|---|---|
| Voice | no notes, no documents | both, as in the typed chat |
| Picture | no earlier messages, no notes | both; no documents |
| Telegram chat | no notes, no documents, no points | all three; it reads notes and saves none, as Telegram has no "undo"; no cards, which it cannot show |
| Telegram, a reply that fails | the learner's message stays without an answer | nothing is stored, as on the web |
| Telegram agents | answer one message, stored nowhere | the same |

- **What stays:** the addresses and the shape of every answer, one send stored once (`send_once.py`), the time limits, notes saved from typed messages only, corrections under typed web messages only. A part that fails (notes, documents, points) never costs the learner the reply.
- **A picture's earlier messages** go along as text; an earlier picture itself does not. The Gemini adapter sends only the last message with a picture today (`gemini.py`), so it learns to send them all.
- **A role play stays one.** The page sends its mode or scene with a voice message and a picture too. Today both are answered by the ordinary tutor.
- **Cards.** A picture's reply may carry cards, as others do: its answer gains a `blocks` field. The history sent to the AI names the cards and quizzes a reply had, in one short line each, so the tutor knows what it gave. This closes #84.
- **"No extra request"** means none for the chat itself. Looking into documents needs one small search request, only for a learner who has some, as on the web today.
- **An agent's session** takes its first question as its title, as a chat does. Today they are all called "new session".

## Step 2. The level (#127)

**Which level.** The one the daily session already uses (`effective_level`): the level in Settings, or one below the target when none is set, moved by one step after two sessions in a row that were too easy or too hard.

**The control.** In the chat's bar, a button with the level. It opens a small panel:

```
Claire speaks at B1
Follows your daily sessions

[ Simpler ]   [ Harder ]
Back to automatic
```

- One press is one level, from A1 to C2. It counts from the next message.
- The choice is a level, not a distance ("this chat speaks A2"). It belongs to this chat: it is kept with it (one new column, empty for automatic), whatever mode or scene follows, and is there when the learner comes back. A new chat starts automatic. The daily session is not touched.
- When a chat has a choice, the button shows it, and "Back to automatic" is there. Otherwise that line is not.
- **A role play** follows the learner's level too, with the same button in place of the scene's fixed level. The level in the list of scenes stays, as a hint of how hard the scene is.
- Agents follow the level too, without the button, except where the task is the learner's own text (correcting, translating): only the explanations follow it. An agent's stored text may say "B1-B2"; the level part says that it goes before that.
- Voice and pictures follow the chat they are in. Telegram is always automatic.

**What a level means.** Fixed instructions, one per level, in one place:

| | French | Help |
|---|---|---|
| A1 | very short sentences, present tense, everyday words | the English of a hard word in brackets; a rule in English |
| A2 | short sentences, passé composé and near future | the same, less often; a rule in simple French, then English |
| B1 | usual tenses, common linking words | a hard word explained in simple French |
| B2 | all usual tenses, subjunctive, some idioms | rare words only |
| C1, C2 | natural French, nuance, register | none, unless asked |

**Weak points.** The instructions name up to three points the learner has missed lately, by name ("accord du participe passé"), from the learner model. They are a part of their own beside the level, so they work with notes switched off too, and the line that only counts kinds of mistakes goes. The tutor uses them when the subject allows, without announcing it and without turning the chat into a quiz.

**Corrections.** In a free conversation or a role play:

- **The check runs under the message:** the reply does not repeat it. It answers what was said. It explains a mistake in one sentence only when the meaning is unclear, or when it is one of the weak points.
- **Nothing shows under the message** (voice, Telegram, the check turned off, a message too short for it): the reply may name one mistake, the most important, in one sentence.
- **The learner asks** ("corrige", the correction mode, @correct): everything is corrected, as today.

## Approaches

1. **The level from the daily session, with two buttons in the chat** (chosen): adapts by itself, the learner has the last word, no extra request.
2. Fully automatic: nothing to learn on the page, and no way out on a day when it is too hard.
3. A second AI reads each reply and has it rewritten: surer, but slower and twice the free requests.

For the engine: one service for all (chosen); or adding the level in each of the five places, which is quicker now and lets them drift apart again.

## How we know it works

- Tests hold the instructions for each level, chat, scene, agent and channel, and that English is unchanged.
- No test calls a real AI. Before step 2 is merged, the same six learner messages are answered at A2, B1 and C1 by the real models, on a throwaway database, and the owner reads them side by side.

## Order

Two pull requests: the engine first, where nothing changes on the web page except the titles of agent sessions; then the level with its button, shown to the owner before it is merged.

**Later.** Replies word by word on the same engine. A level that also learns from the chat's own mistakes and from exams. A voice for each character.

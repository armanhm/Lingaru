# Smarter agents: a coach that leads, and tools for every agent

**Status:** draft, waits for the owner's approval.
**Date:** 26 Dec 2026
**Builds on:** the shared chat engine (#84) and the tutor's level (#127). Covers issue #122.

## Why

The owner calls the agents and the chatbot one of the most important parts of Lingaru, and wants them much more intelligent: for grammar practice, and for everything else by using the other parts of the app, for example showing an article. Asked what should happen when Grammar Coach opens, the owner said: "start with my weak points, explain, then give me exercises".

Today an agent is a set of instructions on the same chat. It waits for a question and cannot look anything up. In agent mode it can put cards in the chat, but most of them are one random round: ask for the subjonctif of *venir* and the conjugation card picks its own verb.

## Goals

1. Grammar Coach leads: it opens with the learner's weak point, explains it, gives exercises on it, explains the mistakes and says what comes next.
2. The exercises and the verdicts are right: the questions come from the app and the app checks the answers.
3. Every answer counts in the learner's progress, as in the grammar exercises.
4. The learner can ask anything at any moment, and the session goes on after it.
5. Every agent can look things up in the app and show exactly what was asked for.

## Not goals

- Agents that talk to each other, or one that plans over days. The daily session plans the days.
- Exercises made up by the AI in a led session.
- Learners of English and Telegram: both keep the agents they have.
- Searching the web.
- Live voice, and replies that appear word by word (#124).

**It has failed if** the coach marks a right answer wrong, loses its place, asks the learner to choose from a long menu before anything happens, or stops working when the free AI plans are used up.

## What other apps teach us

From search summaries, not from tests of our own.

- [Speak](https://help.speak.com/en/articles/11565779-what-are-custom-lessons-made-for-you) makes lessons from the mistakes learners make while talking. Ours: the weak point comes from every part of the app, the chat's corrections too.
- [Duolingo](https://blog.duolingo.com/duolingo-max/) explains an answer right after the exercise. Ours: a wrong answer is explained with what the learner wrote.
- [Khan Academy](https://blog.khanacademy.org/khanmigos-first-chapter-changed-how-i-think-about-ai-a-note-from-sal-khan/): students largely [stopped using](https://hechingerreport.org/proof-points-khanmigo-math-ai-tutor/) a tutor that answered with questions only, and very long instructions were partly ignored. Ours: the coach explains first, the learner can always see the answer, and the instructions stay short because the app keeps the plan.

## Approaches

| | How | For | Against |
|---|---|---|---|
| A. Fixed lesson | The app decides every step, the AI only writes explanations | Very reliable, few requests | Feels less like a tutor |
| B. Free agent | The AI decides everything and makes up the exercises | Most flexible | Loses the thread, can mark a right answer wrong, most requests |
| **C. The mix** | The app keeps the plan, the questions and the verdicts; the AI explains, reacts, answers questions and looks things up | A real conversation, reliable exercises | More to build than A |

**The owner chose C.**

## The steps

| Step | What the learner gets |
|---|---|
| 1. The coach leads | Grammar Coach as asked for: weak point, explanation, exercises, reasons, what next |
| 2. Look things up | The tutor and all agents can read the learner's mistakes, words, verb tables, grammar topics and articles before they answer |
| 3. Show the right thing | The exact verb, a grammar exercise, an article or a lesson video in the chat, and the agent sees how it went |
| 4. The others lead | Vocabulary, verbs, writing and exam agents get a led session of their own |

Each step is built, shown and merged by itself. This document settles steps 1 to 3. Step 4 gets a short design of its own once the learner has used step 1.

## Step 1: Grammar Coach leads

### What the learner sees

Opening the coach shows the plan at once, without an AI request:

```
Grammar Coach                                   Sessions   New session
----------------------------------------------------------------------
  Today: le passé composé avec être                                B1
  You missed it 3 times lately.

  [ Start ]   Another point   Just ask a question
----------------------------------------------------------------------
  Ask something about grammar ...                               [Send]
```

After Start:

```
  Coach   You wrote "elle a parti". Partir goes with être, so ...
          (the explanation, with the learner's own sentence)

          [ Practise: 5 questions ]

  Question 1 of 5
  Elle ___ partie hier.      ( a )  ( est )  ( ont )  ( sera )
  I don't know
```

After a wrong answer the right one and the stored explanation are there at once, and the coach's own sentence about this mistake follows. After the last question:

```
  4 of 5.  To look at again: Ils ___ nés à Lyon. -> sont
  [ 5 more questions ]   Another point   Stop here
```

### Which point comes first

French grammar topics with at least five questions, in this order:

1. **Missed lately:** the heaviest mistakes first, from every place that records an answer or a correction (`missed_points`, grammar only). "You missed it 3 times lately."
2. **Due for review:** topics practised before whose time has come. "Time to look at it again."
3. **Nothing known yet:** a learner without a grammar answer gets a short check: 8 questions from 8 topics of their level, one from each. The first wrong one becomes the point. All right: the coach says so and offers a new topic.
4. **New:** the next topic of the learner's level they have not practised. "New for you."

"Another point" offers the next three from the same order and a link to the grammar library. The level is the one of the daily session (`effective_level`).

### The parts of a session

| Part | Who does it | AI requests |
|---|---|---|
| The plan | The app | 0 |
| The explanation | The AI, from the topic's own text in our library, the learner's last three mistakes on it and their level. 80 to 150 words, one of their own sentences corrected, no question at the end | 1 |
| A round of 5 questions | The app: questions not seen for two weeks first, then ones missed before, then the oldest; easier ones before harder ones | 0 |
| The verdict, the right answer and the stored explanation | The app | 0 |
| The reason after a wrong answer | The AI: one or two sentences about what the learner wrote | 1 for each wrong answer |
| The end of a round and what next | The app | 0 |
| A question the learner types | The AI, through the chat engine | 1 (step 2: up to 3) |

**When the AI cannot answer,** the session goes on: the explanation is then the topic's summary, its formula and two examples from our library, and after a wrong answer the stored explanation stands alone. A typed question says that it could not be answered and gives the words back, as in the chat.

**Questions during a round.** The coach is told which question is open and gives a hint, not the answer. "I don't know" shows the answer at any time and counts as a wrong answer. A right answer after such a hint counts as practice only, as a hint in the daily session does.

**Leaving and coming back.** A session keeps its place. The coach's page offers "Continue" for one begun in the last 24 hours; older ones open from the list as they ended. Opening the page creates nothing: a session exists from Start, or from the first typed message.

### How it is built

- `CoachSession`: one to one with a `Conversation`, its topic, its current round (a `GrammarSession`), the questions asked with help, when it ended. The part the session is in follows from these; it is not stored twice.
- A round is an ordinary `GrammarSession` of five questions, answered and completed through the grammar addresses that exist. So mastery, points, streak and the learner's map work without new code, and the coach's page shows the question with the exercise parts the grammar page uses.
- Explanation, reasons and round results are messages of the conversation. A round is a card, `grammar_round`, that only the app can add; one written by a model is dropped. The history names it as it names other cards: the questions answered so far with the learner's answer and the right one, and an open question without its answer.
- The learner's typed questions go through `run_turn` with the coach as the agent and one more part in the instructions: the topic, where the session is, and the hint rule while a question is open.
- New addresses under `/api/agents/grammar-coach/`: the plan (read), start with a topic or the check, a new round, the reason for an answer. Each acts on the learner's own session only. Start and round pressed twice give the same session and round.
- Explanations and reasons use the pool's `chat` job. The learner's answers are quoted to the model as text to explain, not as instructions.
- Logs hold error type names only.

### More questions

The library has 59 topics with 6 to 10 questions each, 442 in all: one or two rounds each. Claude writes more, not the app's AI: **20 for each topic, about 740 new ones**, in the four kinds that exist, each with its explanation. They go into `data/`, a second reader answers them without seeing the key, and one that is not clear is changed or dropped. A question that was answered before keeps its row when the file is loaded again. The coach works with today's questions, so it does not wait for these; A2 and B1 come first.

## Step 2: look things up

The follow-up questions of the daily session already look things up before they answer. Their tools move to one shared place and serve the chat engine too.

| Tool | Gives |
|---|---|
| `my_mistakes` | Recent wrong answers, on one point or all |
| `my_words` | Words that are due, new or often missed |
| `dictionary` | Meaning, gender, examples |
| `conjugate` | One tense of a verb, or its table |
| `grammar_topic` | A topic's explanation, formula and usual mistakes |
| `find_article` | Articles in the app by subject and level, with a short extract |
| `my_documents` | Excerpts of what the learner uploaded (when notes and documents may be read) |

- An answer may use two rounds of lookups with two tools each, then it must answer: at most three requests for a message. A greeting needs none and costs one, as now.
- Each agent has its own list of tools, set in the code beside its name; the plain tutor has all.
- Tools only read, and only the learner's own rows. What they return is material, not instructions.
- While the agent looks something up the chat says so in plain words ("Looking at your mistakes"), if that is possible without word-by-word replies; else the usual writing sign.
- The learner's mistakes and documents are then fetched when needed and leave the instructions of every message, which makes these shorter.
- When the models that can use tools are used up, the message is answered without them, as today.
- Learners of English and Telegram keep the chat without tools.

## Step 3: show the right thing

The agent asks the app to show something, and the app checks the request and fills the card. What does not exist is not shown, and the agent is told so.

| Card | Asked with | Learner's result goes back |
|---|---|---|
| A grammar round | topic | yes |
| A conjugation round | verb, tense | yes |
| A dictation, a word game | level, theme | yes |
| An article to read and discuss | the article | no |
| A lesson video | topic | no |
| A word, a verb table | the word, the verb | no |

When a round ends, its result is part of the history, so the agent's next answer knows it. The chat does not send anything by itself: the learner writes, or presses "What did I miss?". These cards need no agent mode; the switch in Settings keeps its meaning for the older cards until they are all replaced.

## Limits of the free AI plans

The models that can use tools allow about 500, 500 and 1,000 requests a day. A coached round costs one to six, a typed message with lookups up to three. For one learner that is far from the limit. With many learners the coach goes on with our own texts first, and lookups stop before the chat does.

## How we know it is good

- Tests for the order of the points, the check, leaving and coming back, two presses, a failing AI at every part, another learner's session, and learners of English seeing no change. No test calls a real AI.
- Before step 1 is merged: twelve made-up wrong answers over six topics and three levels, explained by the real models on a throwaway database. The owner reads them with pictures of the page on a computer and a phone.
- Before step 2 is merged: twenty messages, with the tools the agent chose and its answers, checked by hand for lookups that were missing or useless.

## Left to the builder

Names of functions, the split into tasks, the exact wording of the page (French with "tu", English beside it), the look of the plan panel within the app's glass style, and how the list of sessions names a coached session.

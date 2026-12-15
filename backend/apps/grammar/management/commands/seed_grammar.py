"""Seed the drilled starter topics of the French Grammar Booster.

Eleven topics that come with drill items, filed in the French categories of
data/grammar_booster_fr.json (the categories' names, icons and order come from
that file). Ten lessons are authored here. `futur-simple` is also a JSON lesson:
its lesson comes from the JSON and only its drills come from here.

Drill items are matched by prompt inside their topic, so a reseed keeps their
ids (and the answer history that points at them). Idempotent.
"""

from django.core.management.base import BaseCommand

from apps.grammar.management.commands.seed_grammar_booster_fr import (
    DEFAULT_JSON_PATH,
    load_categories,
)
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

TOPICS = [
    # ── Les temps et modes verbaux ─────────────────────────────────
    {
        "category": "temps-modes-verbaux",
        "slug": "passe-compose-avoir",
        "order": 2,
        "title": "Le passé composé avec avoir",
        "cefr_level": "A2",
        "summary": (
            "Le temps du passé le plus courant : l'auxiliaire avoir au présent "
            "+ le participe passé, pour la plupart des verbes."
        ),
        "explanation": (
            "Le passé composé raconte une action **terminée** dans le passé. La grande majorité "
            "des verbes le forment avec l'auxiliaire **avoir**.\n\n"
            "### Quand l'utiliser ?\n"
            "- Pour un événement précis et terminé. *Hier, j'ai vu un bon film.*\n"
            "- Pour une suite d'actions qui font avancer le récit. *J'ai fermé la porte, "
            "j'ai pris mes clés et j'ai quitté la maison.*\n"
            "- Pour un fait passé qui compte encore maintenant. *J'ai perdu mes lunettes.*\n\n"
            "### Comment le former ?\n"
            "- **avoir** conjugué au présent (*j'ai, tu as, il a, nous avons, vous avez, ils ont*) "
            "+ **participe passé** du verbe.\n"
            "- Verbes en *-er* → *-é* : *parler → parlé*.\n"
            "- Verbes en *-ir* (type *finir*) → *-i* : *finir → fini*.\n"
            "- Verbes en *-re* (type *vendre*) → *-u* : *vendre → vendu*.\n"
            "- Participes irréguliers fréquents, à apprendre par cœur : *avoir → eu, être → été, "
            "faire → fait, prendre → pris, mettre → mis, dire → dit, écrire → écrit, voir → vu, "
            "lire → lu, boire → bu, pouvoir → pu, vouloir → voulu*.\n\n"
            "### À la forme négative\n"
            "- *Ne... pas* encadre l'auxiliaire : *Je n'ai pas mangé.*"
        ),
        "formula": "avoir (au présent) + participe passé",
        "examples": [
            {"fr": "J'ai mangé une pomme.", "en": "I ate an apple."},
            {"fr": "Tu as fini ton travail.", "en": "You finished your work."},
            {"fr": "Elle a vu le film hier.", "en": "She saw the film yesterday."},
        ],
        "exceptions": [
            "Certains verbes se conjuguent avec être et non avec avoir : "
            "voir « Le passé composé avec être ».",
            "Le participe passé s'accorde avec un COD placé avant le verbe : "
            "« la pomme que j'ai mangée ».",
        ],
        "common_mistakes": [
            {
                "wrong": "J'ai allé au cinéma.",
                "right": "Je suis allé au cinéma.",
                "note": "Aller se conjugue avec être, pas avec avoir.",
            },
        ],
        "drills": [
            {
                "type": "fill_blank",
                "prompt": "Hier, je _____ (manger) une pizza.",
                "correct_answer": "ai mangé",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu _____ (finir) tes devoirs ?",
                "correct_answer": "as fini",
            },
            {
                "type": "fill_blank",
                "prompt": "Elle _____ (voir) ce film deux fois.",
                "correct_answer": "a vu",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « Nous _____ acheté du pain. »",
                "options": ["avons", "sommes", "ont", "est"],
                "correct_answer": "avons",
            },
            {
                "type": "mcq",
                "prompt": "Quel est le participe passé de « prendre » ?",
                "options": ["pris", "prendu", "prené", "prit"],
                "correct_answer": "pris",
            },
            {
                "type": "mcq",
                "prompt": "Quel est le participe passé de « écrire » ?",
                "options": ["écrit", "écriu", "écrivé", "écrivi"],
                "correct_answer": "écrit",
            },
            {
                "type": "transform",
                "prompt": "Mets au passé composé : « Je mange du chocolat. »",
                "correct_answer": "J'ai mangé du chocolat.",
            },
            {
                "type": "transform",
                "prompt": "Mets au passé composé : « Tu finis le livre. »",
                "correct_answer": "Tu as fini le livre.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Hier, j'ai allé au marché. »",
                "correct_answer": "ai allé",
                "explanation": "Aller se conjugue avec être : je suis allé.",
            },
            {
                "type": "fill_blank",
                "prompt": "Ils _____ (faire) leurs devoirs ce matin.",
                "correct_answer": "ont fait",
            },
        ],
    },
    {
        "category": "temps-modes-verbaux",
        "slug": "passe-compose-etre",
        "order": 4,
        "title": "Le passé composé avec être",
        "cefr_level": "A2",
        "summary": (
            "Les verbes de mouvement et les verbes pronominaux prennent être, "
            "et le participe s'accorde avec le sujet."
        ),
        "explanation": (
            "Une petite liste de verbes forme le passé composé avec **être** au lieu de *avoir*. "
            "Ce sont surtout des verbes de **mouvement** ou de **changement d'état**.\n\n"
            "### Quels verbes ?\n"
            "- *aller, venir, arriver, partir, entrer, sortir, monter, descendre, passer, "
            "retourner, tomber, rester, naître, mourir, devenir*, et leurs dérivés "
            "(*revenir, rentrer, repartir...*).\n"
            "- **Tous les verbes pronominaux** : *se lever, s'habiller, se promener...* "
            "*Elle s'est levée tôt.*\n\n"
            "### Comment le former ?\n"
            "- **être** conjugué au présent (*je suis, tu es, il est, nous sommes, vous êtes, "
            "ils sont*) + **participe passé**.\n"
            "- **Règle d'or** : le participe passé **s'accorde avec le sujet** en genre et en "
            "nombre : *-e* au féminin, *-s* au pluriel, *-es* au féminin pluriel.\n"
            "- *Il est allé. Elle est allée. Ils sont allés. Elles sont allées.*\n"
            "- Pour les verbes pronominaux, l'accord suit d'autres règles : voir "
            "« Accord du participe des verbes pronominaux ».\n\n"
            "### Pièges fréquents\n"
            "- Avec le *vous* de politesse, on accorde selon la personne réelle : "
            "*Madame, vous êtes arrivée en avance.*\n"
            "- *Monter, descendre, sortir, rentrer, passer* prennent **avoir** quand ils ont un "
            "COD : *Elle est sortie*, mais *Elle a sorti la poubelle.*"
        ),
        "formula": "être (au présent) + participe passé (accordé avec le sujet)",
        "examples": [
            {"fr": "Il est allé au parc.", "en": "He went to the park."},
            {"fr": "Elle est allée au parc.", "en": "She went to the park."},
            {"fr": "Nous sommes arrivés hier.", "en": "We arrived yesterday."},
            {"fr": "Elles sont venues ensemble.", "en": "They (f.) came together."},
        ],
        "exceptions": [
            "Les verbes pronominaux se conjuguent toujours avec être : « Elle s'est levée tôt. »",
        ],
        "common_mistakes": [
            {
                "wrong": "Elle est allé.",
                "right": "Elle est allée.",
                "note": "Avec être, le participe s'accorde avec le sujet féminin.",
            },
        ],
        "drills": [
            {
                "type": "fill_blank",
                "prompt": "Marie _____ (aller) au cinéma hier.",
                "correct_answer": "est allée",
            },
            {
                "type": "fill_blank",
                "prompt": "Les enfants _____ (rester) à la maison.",
                "correct_answer": "sont restés",
            },
            {
                "type": "fill_blank",
                "prompt": "Nous _____ (partir) à 8 heures.",
                "correct_answer": "sommes partis",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « Sophie est _____ (arriver) à l'heure. »",
                "options": ["arrivée", "arrivé", "arrivés", "arrivant"],
                "correct_answer": "arrivée",
            },
            {
                "type": "mcq",
                "prompt": "Quel verbe se conjugue avec être ?",
                "options": ["aller", "manger", "regarder", "écouter"],
                "correct_answer": "aller",
            },
            {
                "type": "transform",
                "prompt": "Mets au passé composé : « Elle vient avec nous. »",
                "correct_answer": "Elle est venue avec nous.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Elles sont arrivés tard. »",
                "correct_answer": "arrivés",
                "explanation": "Le sujet est féminin pluriel : il faut « arrivées ».",
            },
            {
                "type": "fill_blank",
                "prompt": "Mes amis _____ (venir) me voir.",
                "correct_answer": "sont venus",
            },
        ],
    },
    {
        "category": "temps-modes-verbaux",
        "slug": "imparfait",
        "order": 6,
        "title": "L'imparfait",
        "cefr_level": "A2",
        "summary": "Le temps du passé pour décrire, raconter une habitude ou une action en cours.",
        "explanation": (
            "L'imparfait présente une action passée **sans en marquer le début ni la fin**. "
            "C'est le temps du décor et de l'habitude.\n\n"
            "### Quand l'utiliser ?\n"
            "- Pour une **habitude** passée. *Le dimanche, je mangeais chez mes grands-parents.*\n"
            "- Pour un **état** ou une **description**. *Il faisait beau. J'avais dix ans.*\n"
            "- Pour une **action en cours** à un moment du passé. "
            "*Je dormais quand tu as appelé.*\n\n"
            "### Comment le former ?\n"
            "- Prends la forme **nous** du présent, enlève *-ons*, puis ajoute les terminaisons "
            "*-ais, -ais, -ait, -ions, -iez, -aient*.\n"
            "- *parler → nous parlons → je parlais, tu parlais, il parlait, nous parlions, "
            "vous parliez, ils parlaient*\n"
            "- *finir → nous finissons → je finissais*\n"
            "- *faire → nous faisons → je faisais*\n\n"
            "### Pièges fréquents\n"
            "- Les verbes en *-cer* et *-ger* gardent leur son : *je commençais, je mangeais* "
            "(mais *nous commencions, nous mangions*).\n"
            "- Pour l'événement ponctuel qui interrompt le décor, on passe au passé composé "
            "(voir « Passé composé / imparfait : le contraste »)."
        ),
        "formula": "radical de « nous » au présent + -ais, -ais, -ait, -ions, -iez, -aient",
        "examples": [
            {
                "fr": "Quand j'étais petit, je jouais au foot.",
                "en": "When I was little, I played football.",
            },
            {"fr": "Il pleuvait toute la journée.", "en": "It was raining all day."},
            {"fr": "Nous habitions à Paris.", "en": "We used to live in Paris."},
        ],
        "exceptions": [
            "Être est le seul verbe irrégulier : j'étais, tu étais, il était, nous étions, "
            "vous étiez, ils étaient.",
        ],
        "common_mistakes": [
            {
                "wrong": "Je étais.",
                "right": "J'étais.",
                "note": "« Je » s'élide toujours devant une voyelle.",
            },
        ],
        "drills": [
            {
                "type": "fill_blank",
                "prompt": "Quand j'_____ (être) jeune, je jouais au tennis.",
                "correct_answer": "étais",
            },
            {
                "type": "fill_blank",
                "prompt": "Il _____ (faire) très chaud cet été-là.",
                "correct_answer": "faisait",
            },
            {
                "type": "fill_blank",
                "prompt": "Nous _____ (manger) toujours à 19h.",
                "correct_answer": "mangions",
            },
            {
                "type": "mcq",
                "prompt": "Choisis l'imparfait : « Elle _____ une belle robe. »",
                "options": ["portait", "porte", "a porté", "portera"],
                "correct_answer": "portait",
            },
            {
                "type": "mcq",
                "prompt": "Quand emploie-t-on surtout l'imparfait ?",
                "options": [
                    "Pour une habitude passée",
                    "Pour un événement unique et terminé",
                    "Pour un projet futur",
                    "Pour donner un ordre",
                ],
                "correct_answer": "Pour une habitude passée",
            },
            {
                "type": "transform",
                "prompt": "Mets à l'imparfait : « Je mange du chocolat. »",
                "correct_answer": "Je mangeais du chocolat.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Quand j'avais 10 ans, j'ai habité à Lyon. »",
                "correct_answer": "ai habité",
                "explanation": "Une situation qui dure dans le passé demande l'imparfait : « j'habitais ».",
            },
            {
                "type": "fill_blank",
                "prompt": "Hier, tu _____ (avoir) raison.",
                "correct_answer": "avais",
            },
        ],
    },
    {
        # The lesson is the JSON's (seed_grammar_booster_fr); only the drills live here.
        "category": "temps-modes-verbaux",
        "slug": "futur-simple",
        "lesson_from_json": True,
        "drills": [
            {
                "type": "fill_blank",
                "prompt": "Demain, je _____ (parler) avec lui.",
                "correct_answer": "parlerai",
            },
            {
                "type": "fill_blank",
                "prompt": "Nous _____ (être) à Paris la semaine prochaine.",
                "correct_answer": "serons",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu _____ (avoir) ton diplôme bientôt.",
                "correct_answer": "auras",
            },
            {
                "type": "mcq",
                "prompt": "Choisis le futur simple : « Elle _____ chez nous. »",
                "options": ["viendra", "vient", "venait", "venir"],
                "correct_answer": "viendra",
            },
            {
                "type": "mcq",
                "prompt": "Quel est le radical de « faire » au futur simple ?",
                "options": ["fer-", "fais-", "faisi-", "faiss-"],
                "correct_answer": "fer-",
            },
            {
                "type": "transform",
                "prompt": "Mets au futur simple : « Je vais au marché. »",
                "correct_answer": "J'irai au marché.",
            },
            {
                "type": "fill_blank",
                "prompt": "Ils _____ (pouvoir) le faire demain.",
                "correct_answer": "pourront",
            },
            {
                "type": "fill_blank",
                "prompt": "Vous _____ (voir) la différence.",
                "correct_answer": "verrez",
            },
        ],
    },
    # ── Les pronoms ────────────────────────────────────────────────
    {
        "category": "pronoms",
        "slug": "direct-object-pronouns",
        "order": 4,
        "title": "Les pronoms COD (le, la, les)",
        "cefr_level": "A2",
        "summary": "Le, la, l' et les remplacent un complément d'objet direct (COD) et se placent avant le verbe.",
        "explanation": (
            "Le pronom COD remplace un **complément d'objet direct**, c'est-à-dire un nom relié "
            "au verbe **sans préposition**. Il répond à la question *qui ?* ou *quoi ?*\n\n"
            "### Les formes\n"
            "- **le** : masculin singulier. *Le film ? Je le regarde.*\n"
            "- **la** : féminin singulier. *Marie ? Je la connais.*\n"
            "- **l'** : devant une voyelle ou un h muet. *Cette chanson ? Je l'adore.*\n"
            "- **les** : pluriel, masculin ou féminin. *Les enfants ? Je les attends.*\n"
            "- *me, te, nous, vous* pour les autres personnes : *Tu me vois ?*\n\n"
            "### Place du pronom\n"
            "- **Avant le verbe** conjugué : *Je le vois.*\n"
            "- Avant l'**auxiliaire** au passé composé : *Je l'ai vu.*\n"
            "- Avant l'**infinitif** : *Je vais le voir.*\n"
            "- À l'**impératif affirmatif**, après le verbe avec un trait d'union : "
            "*Regarde-le !*\n\n"
            "### Accord au passé composé\n"
            "- Le participe passé s'accorde avec le COD placé avant lui : "
            "*La lettre ? Je l'ai écrite.*"
        ),
        "formula": "sujet + me/te/le/la/nous/vous/les + verbe",
        "examples": [
            {
                "fr": "Tu vois le chat ? Oui, je le vois.",
                "en": "Do you see the cat? Yes, I see it.",
            },
            {"fr": "J'aime cette chanson. Je l'adore.", "en": "I like this song. I love it."},
            {"fr": "Les enfants ? Je les attends.", "en": "The kids? I'm waiting for them."},
        ],
        "exceptions": [
            "À l'impératif négatif, le pronom reste avant le verbe : « Ne le regarde pas ! »",
        ],
        "common_mistakes": [
            {
                "wrong": "Je vois le.",
                "right": "Je le vois.",
                "note": "Le pronom COD se place avant le verbe.",
            },
        ],
        "drills": [
            {
                "type": "mcq",
                "prompt": "Remplace par un pronom : « Je regarde le film. »",
                "options": [
                    "Je le regarde.",
                    "Je la regarde.",
                    "Je les regarde.",
                    "Je lui regarde.",
                ],
                "correct_answer": "Je le regarde.",
            },
            {
                "type": "mcq",
                "prompt": "Remplace par un pronom : « Tu connais Marie ? »",
                "options": [
                    "Tu la connais ?",
                    "Tu le connais ?",
                    "Tu lui connais ?",
                    "Tu les connais ?",
                ],
                "correct_answer": "Tu la connais ?",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu aimes les pommes ? Oui, je _____ aime.",
                "correct_answer": "les",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu vois Paul ? Oui, je _____ vois.",
                "correct_answer": "le",
            },
            {
                "type": "transform",
                "prompt": "Utilise un pronom : « J'écoute la radio. »",
                "correct_answer": "Je l'écoute.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Je vois lui chaque jour. »",
                "correct_answer": "vois lui",
                "explanation": "« Voir » demande un pronom COD, avant le verbe : « Je le vois chaque jour. »",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu prépares le dîner ? Oui, je _____ prépare.",
                "correct_answer": "le",
            },
            {
                "type": "mcq",
                "prompt": "Remplace par un pronom : « J'achète les livres. »",
                "options": ["Je les achète.", "Je l'achète.", "Je leur achète.", "J'en achète."],
                "correct_answer": "Je les achète.",
            },
        ],
    },
    {
        "category": "pronoms",
        "slug": "indirect-object-pronouns",
        "order": 6,
        "title": "Les pronoms COI (lui, leur)",
        "cefr_level": "B1",
        "summary": "Lui et leur remplacent « à + une personne » et se placent avant le verbe.",
        "explanation": (
            "Le pronom COI remplace un **complément d'objet indirect** introduit par **à** et qui "
            "désigne une **personne**. Il répond à la question *à qui ?*\n\n"
            "### Quand l'utiliser ?\n"
            "- Avec les verbes construits avec *à* + personne : *parler à, téléphoner à, "
            "écrire à, donner à, offrir à, répondre à, demander à...*\n"
            "- *Je parle à Marie → Je lui parle.*\n"
            "- *Tu donnes le livre aux enfants ? → Tu leur donnes le livre ?*\n\n"
            "### Les formes\n"
            "- *me, te, nous, vous* : les mêmes que pour le COD.\n"
            "- **lui** : à lui **ou** à elle (pas de différence de genre).\n"
            "- **leur** : à eux ou à elles. Comme pronom, *leur* ne prend **jamais** de *-s*.\n\n"
            "### Place du pronom\n"
            "- Comme le COD : avant le verbe conjugué, avant l'auxiliaire, avant l'infinitif. "
            "*Je lui ai écrit. Je vais leur répondre.*\n"
            "- Au passé composé, le participe ne s'accorde **pas** avec un COI : "
            "*Je leur ai parlé.*"
        ),
        "formula": "sujet + me/te/lui/nous/vous/leur + verbe",
        "examples": [
            {"fr": "Je parle à Marie. → Je lui parle.", "en": "I talk to Marie. → I talk to her."},
            {
                "fr": "Tu donnes le livre aux enfants ? → Tu leur donnes le livre ?",
                "en": "Are you giving the book to the kids? → Are you giving them the book?",
            },
        ],
        "exceptions": [
            "Pour une chose introduite par « à », on emploie y : « Je pense à mon travail. » "
            "→ « J'y pense. »",
            "Avec penser à, songer à ou faire attention à + personne, on garde à + pronom "
            "tonique : « Je pense à lui. »",
        ],
        "common_mistakes": [
            {
                "wrong": "Je leurs parle.",
                "right": "Je leur parle.",
                "note": "Le pronom « leur » ne prend jamais de -s.",
            },
            {
                "wrong": "Je le parle.",
                "right": "Je lui parle.",
                "note": "« Parler à » demande un pronom COI.",
            },
        ],
        "drills": [
            {
                "type": "mcq",
                "prompt": "Remplace par un pronom : « Je parle à Paul. »",
                "options": ["Je lui parle.", "Je le parle.", "Je leur parle.", "Je la parle."],
                "correct_answer": "Je lui parle.",
            },
            {
                "type": "mcq",
                "prompt": "Remplace par un pronom : « Elle écrit à ses parents. »",
                "options": [
                    "Elle leur écrit.",
                    "Elle leurs écrit.",
                    "Elle les écrit.",
                    "Elle lui écrit.",
                ],
                "correct_answer": "Elle leur écrit.",
            },
            {
                "type": "fill_blank",
                "prompt": "Je _____ téléphone tous les soirs (à ma mère).",
                "correct_answer": "lui",
            },
            {
                "type": "fill_blank",
                "prompt": "Tu _____ as donné le cadeau ? (aux enfants)",
                "correct_answer": "leur",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Je leurs ai parlé hier. »",
                "correct_answer": "leurs",
                "explanation": "Le pronom « leur » ne prend jamais de -s.",
            },
            {
                "type": "transform",
                "prompt": "Utilise un pronom : « Il offre des fleurs à sa femme. »",
                "correct_answer": "Il lui offre des fleurs.",
            },
            {
                "type": "mcq",
                "prompt": "« Téléphoner » se construit avec...",
                "options": ["un COD", "un COI (à)", "aucun complément", "les deux"],
                "correct_answer": "un COI (à)",
            },
            {
                "type": "fill_blank",
                "prompt": "Nous _____ avons écrit une lettre. (à nos amis)",
                "correct_answer": "leur",
            },
        ],
    },
    # ── Le subjonctif : ses déclencheurs ───────────────────────────
    {
        "category": "subjonctif-declencheurs",
        "slug": "subjunctive-present",
        "order": 5,
        "title": "Les déclencheurs du subjonctif : vue d'ensemble",
        "cefr_level": "B1",
        "summary": (
            "Nécessité, émotion, doute, volonté : les quatre grandes familles d'expressions "
            "qui appellent le subjonctif."
        ),
        "explanation": (
            "Le subjonctif apparaît presque toujours après **que**, dans une proposition qui "
            "dépend d'une expression qui le **déclenche**. Reconnaître ces déclencheurs, c'est "
            "déjà la moitié du travail.\n\n"
            "### Les quatre grandes familles\n"
            "- **Nécessité** : *il faut que, il est important que, il est nécessaire que...* "
            "*Il faut que tu fasses tes devoirs.*\n"
            "- **Émotion** : *je suis content que, j'ai peur que, c'est dommage que...* "
            "*Je suis content que tu sois là.*\n"
            "- **Doute** : *je doute que, il est possible que, je ne pense pas que...* "
            "*Je doute qu'elle ait raison.*\n"
            "- **Volonté** : *je veux que, je souhaite que, j'aimerais que...* "
            "*Je veux qu'il vienne avec nous.*\n\n"
            "### Rappel de la formation\n"
            "- Prends la forme **ils** du présent, enlève *-ent*, puis ajoute "
            "*-e, -es, -e, -ions, -iez, -ent*.\n"
            "- *parler → ils parlent → que je parle, que tu parles, qu'il parle, "
            "que nous parlions, que vous parliez, qu'ils parlent*\n"
            "- La formation est détaillée dans la fiche « Subjonctif présent ».\n\n"
            "### Pièges fréquents\n"
            "- *Je pense que, je crois que, je sais que, il est vrai que* à la forme affirmative "
            "sont suivis de l'**indicatif** : *Je pense qu'il vient.*\n"
            "- Si le sujet est le même dans les deux parties, on emploie l'infinitif : "
            "*Je veux partir* (et non *je veux que je parte*)."
        ),
        "formula": "déclencheur + que + sujet + verbe au subjonctif",
        "examples": [
            {"fr": "Il faut que tu fasses tes devoirs.", "en": "You need to do your homework."},
            {"fr": "Je veux qu'il vienne avec nous.", "en": "I want him to come with us."},
            {"fr": "Je suis content que tu sois là.", "en": "I'm glad you're here."},
        ],
        "exceptions": [
            "Irréguliers fréquents : être (que je sois, que nous soyons), avoir (que j'aie, "
            "que nous ayons), aller (que j'aille, que nous allions), faire (que je fasse), "
            "pouvoir (que je puisse), savoir (que je sache), vouloir (que je veuille).",
        ],
        "common_mistakes": [
            {
                "wrong": "Il faut que tu fais.",
                "right": "Il faut que tu fasses.",
                "note": "« Il faut que » déclenche le subjonctif.",
            },
        ],
        "drills": [
            {
                "type": "fill_blank",
                "prompt": "Il faut que tu _____ (être) à l'heure.",
                "correct_answer": "sois",
            },
            {
                "type": "fill_blank",
                "prompt": "Je veux qu'il _____ (venir).",
                "correct_answer": "vienne",
            },
            {
                "type": "fill_blank",
                "prompt": "Il est important que nous _____ (faire) attention.",
                "correct_answer": "fassions",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « Je doute qu'elle _____ raison. »",
                "options": ["ait", "a", "aura", "avait"],
                "correct_answer": "ait",
            },
            {
                "type": "mcq",
                "prompt": "Quelle expression déclenche le subjonctif ?",
                "options": [
                    "il faut que",
                    "je sais que",
                    "je pense que (forme affirmative)",
                    "il est vrai que",
                ],
                "correct_answer": "il faut que",
            },
            {
                "type": "transform",
                "prompt": "Relie les deux parties : « Il faut + tu pars maintenant. »",
                "correct_answer": "Il faut que tu partes maintenant.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Je veux que tu vas au marché. »",
                "correct_answer": "vas",
                "explanation": "Après « je veux que », il faut le subjonctif : « ailles ».",
            },
            {
                "type": "fill_blank",
                "prompt": "Je suis content que vous _____ (être) là.",
                "correct_answer": "soyez",
            },
        ],
    },
    # ── Autres points fréquents ────────────────────────────────────
    {
        "category": "autres-points-frequents",
        "slug": "ne-pas",
        "order": 5,
        "title": "La négation simple : ne... pas",
        "cefr_level": "A1",
        "summary": "La négation de base : ne et pas encadrent le verbe.",
        "explanation": (
            "Pour mettre une phrase à la forme négative, on place **ne** avant le verbe et "
            "**pas** après.\n\n"
            "### Comment la former ?\n"
            "- *ne* + verbe conjugué + *pas* : *Je ne parle pas anglais.*\n"
            "- Devant une voyelle ou un h muet, *ne* devient **n'** : *Il n'aime pas le café.*\n"
            "- Aux temps composés, *ne... pas* encadre **l'auxiliaire** : *Je n'ai pas mangé.*\n"
            "- Devant un infinitif, *ne pas* se place en bloc : *Je préfère ne pas répondre.*\n"
            "- Les pronoms restent collés au verbe, à l'intérieur de la négation : "
            "*Je ne le vois pas.*\n\n"
            "### À l'oral\n"
            "- On laisse souvent tomber le *ne* : *J'sais pas. Il vient pas.* "
            "À l'écrit, garde-le toujours."
        ),
        "formula": "ne (n') + verbe + pas",
        "examples": [
            {"fr": "Je ne parle pas anglais.", "en": "I don't speak English."},
            {"fr": "Il n'aime pas le café.", "en": "He doesn't like coffee."},
            {"fr": "Nous n'avons pas fini.", "en": "We haven't finished."},
        ],
        "exceptions": [
            "Après une négation, les articles indéfinis et partitifs deviennent « de » : "
            "« Je n'ai pas de voiture. »",
        ],
        "common_mistakes": [
            {
                "wrong": "Je pas mange.",
                "right": "Je ne mange pas.",
                "note": "Il faut ne et pas, de part et d'autre du verbe.",
            },
        ],
        "drills": [
            {
                "type": "transform",
                "prompt": "Mets à la forme négative : « Je parle français. »",
                "correct_answer": "Je ne parle pas français.",
            },
            {
                "type": "transform",
                "prompt": "Mets à la forme négative : « Il aime le thé. »",
                "correct_answer": "Il n'aime pas le thé.",
            },
            {
                "type": "fill_blank",
                "prompt": "Je _____ comprends _____ .",
                "correct_answer": "ne, pas",
            },
            {
                "type": "mcq",
                "prompt": "Mets à la forme négative : « Nous mangeons. »",
                "options": [
                    "Nous ne mangeons pas.",
                    "Nous pas mangeons.",
                    "Nous mangeons pas.",
                    "Ne nous mangeons pas.",
                ],
                "correct_answer": "Nous ne mangeons pas.",
            },
            {
                "type": "transform",
                "prompt": "Mets à la forme négative : « J'ai mangé. »",
                "correct_answer": "Je n'ai pas mangé.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Je ne mange. »",
                "correct_answer": "ne mange",
                "explanation": "Il manque « pas » après le verbe : « Je ne mange pas. »",
            },
            {
                "type": "transform",
                "prompt": "Mets à la forme négative : « Elle a une voiture. »",
                "correct_answer": "Elle n'a pas de voiture.",
            },
            {
                "type": "mcq",
                "prompt": "Après une négation, « du » devient...",
                "options": ["de", "des", "le", "reste du"],
                "correct_answer": "de",
            },
        ],
    },
    {
        "category": "autres-points-frequents",
        "slug": "questions",
        "order": 25,
        "title": "Poser une question : intonation, est-ce que, inversion",
        "cefr_level": "A2",
        "summary": "Trois façons de poser une question, de la plus familière à la plus soutenue.",
        "explanation": (
            "Pour une question à laquelle on répond par *oui* ou par *non*, le français propose "
            "**trois structures**.\n\n"
            "### Les trois structures\n"
            "1. **L'intonation** (familier) : la voix monte à la fin. *Tu viens ?*\n"
            "2. **Est-ce que** (neutre, très courant) : *Est-ce que tu viens ?*\n"
            "3. **L'inversion** (soutenu) : le verbe passe devant le sujet, avec un trait "
            "d'union. *Viens-tu ?*\n\n"
            "### Avec un mot interrogatif\n"
            "- Place le mot (*où, quand, comment, pourquoi, qui, que...*) avant *est-ce que* ou "
            "avant le verbe inversé.\n"
            "- *Où est-ce que tu vas ?*\n"
            "- *Pourquoi as-tu fait ça ?*\n\n"
            "### Pour aller plus loin\n"
            "- Les registres et tous les mots interrogatifs sont détaillés dans la fiche "
            "« L'interrogation »."
        ),
        "formula": "Tu viens ? / Est-ce que tu viens ? / Viens-tu ?",
        "examples": [
            {"fr": "Tu veux du café ?", "en": "Do you want some coffee?"},
            {"fr": "Est-ce que vous êtes prêts ?", "en": "Are you ready?"},
            {"fr": "Parlez-vous français ?", "en": "Do you speak French?"},
            {"fr": "Quand est-ce qu'il arrive ?", "en": "When does he arrive?"},
        ],
        "exceptions": [
            "À l'inversion avec il, elle ou on, ajoute un -t- si le verbe finit par une voyelle : "
            "« A-t-il fini ? », « Où va-t-elle ? »",
        ],
        "common_mistakes": [
            {
                "wrong": "A il fini ?",
                "right": "A-t-il fini ?",
                "note": (
                    "Un -t- se glisse entre un verbe qui finit par une voyelle et il, elle ou on."
                ),
            },
        ],
        "drills": [
            {
                "type": "transform",
                "prompt": "Pose la question avec est-ce que : « Tu parles français. »",
                "correct_answer": "Est-ce que tu parles français ?",
            },
            {
                "type": "transform",
                "prompt": "Pose la question avec l'inversion : « Vous êtes français. »",
                "correct_answer": "Êtes-vous français ?",
            },
            {
                "type": "mcq",
                "prompt": "Quelle forme est correcte ?",
                "options": ["A-t-il mangé ?", "A il mangé ?", "A-il mangé ?", "Mangé-il a ?"],
                "correct_answer": "A-t-il mangé ?",
            },
            {
                "type": "fill_blank",
                "prompt": "_____ tu viens avec nous ?",
                "correct_answer": "Est-ce que",
            },
            {
                "type": "transform",
                "prompt": "Demande « quand », en registre soutenu : « Il arrive. »",
                "correct_answer": "Quand arrive-t-il ?",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Va il à Paris ? »",
                "correct_answer": "Va il",
                "explanation": "Il faut un -t- et des traits d'union : « Va-t-il à Paris ? »",
            },
            {
                "type": "mcq",
                "prompt": "Quelle est la façon la plus neutre de poser une question ?",
                "options": [
                    "Est-ce que",
                    "L'inversion",
                    "L'intonation",
                    "Le mot interrogatif seul",
                ],
                "correct_answer": "Est-ce que",
            },
            {
                "type": "fill_blank",
                "prompt": "_____ -tu (vouloir) un café ?",
                "correct_answer": "Veux",
            },
        ],
    },
    {
        "category": "autres-points-frequents",
        "slug": "definite-articles",
        "order": 42,
        "title": "Les articles définis (le, la, l', les)",
        "cefr_level": "A1",
        "summary": "L'équivalent de « the » : il s'accorde en genre et en nombre avec le nom.",
        "explanation": (
            "L'article défini présente une chose **connue**, **précise**, ou une idée "
            "**générale**.\n\n"
            "### Les formes\n"
            "- **le** + nom masculin singulier : *le chien*\n"
            "- **la** + nom féminin singulier : *la maison*\n"
            "- **l'** + nom singulier qui commence par une voyelle ou un h muet : "
            "*l'ami, l'eau, l'hôtel*\n"
            "- **les** + nom pluriel, masculin ou féminin : *les chiens, les maisons*\n\n"
            "### Quand l'utiliser ?\n"
            "- Pour une chose précise ou déjà connue. *Passe-moi le sel.*\n"
            "- Pour une **généralité**, notamment après les verbes de goût (*aimer, adorer, "
            "détester, préférer*). *J'aime le café.*\n\n"
            "### Contractions avec à et de\n"
            "- *à + le = au, à + les = aux* : *Je vais au marché.*\n"
            "- *de + le = du, de + les = des* : *le livre du professeur*"
        ),
        "formula": "le / la / l' / les + nom",
        "examples": [
            {"fr": "Le chat dort sur la table.", "en": "The cat is sleeping on the table."},
            {"fr": "L'enfant joue avec les jouets.", "en": "The child plays with the toys."},
            {"fr": "J'aime la musique.", "en": "I like music."},
        ],
        "exceptions": [
            "Devant un h aspiré, pas d'élision : « le héros », « la honte » "
            "(mais « l'homme », « l'hôpital »).",
        ],
        "common_mistakes": [
            {"wrong": "Le école", "right": "L'école", "note": "On élide devant une voyelle."},
        ],
        "drills": [
            {
                "type": "mcq",
                "prompt": "Choisis : « ___ chat est noir. »",
                "options": ["Le", "La", "L'", "Les"],
                "correct_answer": "Le",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « ___ étudiante travaille. »",
                "options": ["L'", "La", "Le", "Les"],
                "correct_answer": "L'",
            },
            {
                "type": "fill_blank",
                "prompt": "_____ enfants jouent au parc.",
                "correct_answer": "Les",
            },
            {
                "type": "fill_blank",
                "prompt": "J'aime _____ musique classique.",
                "correct_answer": "la",
            },
            {"type": "fill_blank", "prompt": "_____ amour est important.", "correct_answer": "L'"},
            {
                "type": "mcq",
                "prompt": "Quelle forme est correcte ?",
                "options": ["l'hôtel", "le hibou", "la heure", "les amis"],
                "correct_answer": "l'hôtel",
            },
            {
                "type": "transform",
                "prompt": "Mets au pluriel : « le livre »",
                "correct_answer": "les livres",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « Le école est grande. »",
                "correct_answer": "Le école",
                "explanation": "Il faut l'élision : « L'école ».",
            },
        ],
    },
    {
        "category": "autres-points-frequents",
        "slug": "partitive-articles",
        "order": 46,
        "title": "Les articles partitifs (du, de la, de l', des)",
        "cefr_level": "A2",
        "summary": (
            "Pour une quantité qu'on ne précise pas : nourriture, boissons, choses abstraites."
        ),
        "explanation": (
            "L'article partitif exprime une **quantité indéterminée** : une partie d'un tout "
            "qu'on ne compte pas. L'anglais dit souvent *some*, ou rien du tout.\n\n"
            "### Les formes\n"
            "- **du** + nom masculin : *du pain, du café*\n"
            "- **de la** + nom féminin : *de la confiture, de la patience*\n"
            "- **de l'** + nom qui commence par une voyelle ou un h muet : "
            "*de l'eau, de l'argent*\n"
            "- **des** + nom pluriel : *des pommes, des épinards*\n\n"
            "### Quand l'utiliser ?\n"
            "- Pour la nourriture et les boissons. *Je bois du thé.*\n"
            "- Pour les notions abstraites. *Il faut de la patience.*\n"
            "- Avec *faire* pour les activités : *faire du sport, faire de la musique.*\n\n"
            "### Quand il devient « de »\n"
            "- **Après une négation** : *Je ne mange pas de pain.*\n"
            "- **Après une expression de quantité** : *beaucoup de pain, un kilo de pommes, "
            "un peu d'eau.*"
        ),
        "formula": "du / de la / de l' / des, mais « de » après une négation ou une quantité",
        "examples": [
            {"fr": "Je voudrais du café, s'il vous plaît.", "en": "I'd like some coffee, please."},
            {"fr": "Elle boit de l'eau.", "en": "She drinks water."},
            {"fr": "Il n'y a pas de pain.", "en": "There's no bread."},
            {"fr": "J'ai beaucoup d'amis.", "en": "I have a lot of friends."},
        ],
        "exceptions": [
            "Avec être, l'article ne change pas à la forme négative : "
            "« Ce n'est pas du vin, c'est du jus. »",
        ],
        "common_mistakes": [
            {
                "wrong": "Je ne mange pas du pain.",
                "right": "Je ne mange pas de pain.",
                "note": "Après une négation, du, de la et des deviennent « de ».",
            },
        ],
        "drills": [
            {
                "type": "mcq",
                "prompt": "Choisis : « Je voudrais ___ pain. »",
                "options": ["du", "de la", "des", "le"],
                "correct_answer": "du",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « Tu bois ___ eau ? »",
                "options": ["de l'", "de la", "du", "des"],
                "correct_answer": "de l'",
            },
            {"type": "fill_blank", "prompt": "Elle achète _____ pommes.", "correct_answer": "des"},
            {
                "type": "fill_blank",
                "prompt": "Il y a _____ confiture sur la table.",
                "correct_answer": "de la",
            },
            {
                "type": "transform",
                "prompt": "Mets à la forme négative : « Je mange du fromage. »",
                "correct_answer": "Je ne mange pas de fromage.",
            },
            {
                "type": "error_detect",
                "prompt": "Trouve l'erreur : « J'ai beaucoup du temps. »",
                "correct_answer": "du",
                "explanation": "Après « beaucoup », on emploie « de » : beaucoup de temps.",
            },
            {
                "type": "fill_blank",
                "prompt": "Nous n'avons pas _____ argent.",
                "correct_answer": "d'",
            },
            {
                "type": "mcq",
                "prompt": "Choisis : « Un kilo ___ pommes. »",
                "options": ["de", "des", "du", "le"],
                "correct_answer": "de",
            },
        ],
    },
]

LESSON_FIELDS = (
    "title",
    "cefr_level",
    "summary",
    "explanation",
    "formula",
    "examples",
    "exceptions",
    "common_mistakes",
)


def sync_drills(topic, specs):
    """Make the topic's drills match `specs`, matched by prompt: kept rows keep their id."""
    existing = {d.prompt: d for d in topic.drills.all()}
    keep, created = [], 0
    for spec in specs:
        values = {
            "type": spec["type"],
            "correct_answer": spec["correct_answer"],
            "options": spec.get("options", []),
            "explanation": spec.get("explanation", ""),
            "difficulty": spec.get("difficulty", 1),
            "language": "fr",
        }
        drill = existing.get(spec["prompt"])
        if drill is None:
            drill = GrammarDrillItem.objects.create(topic=topic, prompt=spec["prompt"], **values)
            created += 1
        elif any(getattr(drill, k) != v for k, v in values.items()):
            for k, v in values.items():
                setattr(drill, k, v)
            drill.save()
        keep.append(drill.pk)
    topic.drills.exclude(pk__in=keep).delete()
    return created


class Command(BaseCommand):
    help = "Seed the drilled starter grammar topics into the French Grammar Booster categories."

    def add_arguments(self, parser):
        parser.add_argument(
            "--path",
            type=str,
            default=None,
            help="Override the booster JSON path (default: data/grammar_booster_fr.json).",
        )

    def handle(self, *args, **options):
        categories = {c["slug"]: c for c in load_categories(options["path"] or DEFAULT_JSON_PATH)}
        json_topics = {
            t["slug"]: (index, t)
            for c in categories.values()
            for index, t in enumerate(c["topics"], start=1)
        }

        cat_map = {}
        for slug in dict.fromkeys(t["category"] for t in TOPICS):
            spec = categories[slug]
            cat_map[slug], _ = GrammarCategory.objects.update_or_create(
                slug=slug,
                defaults={
                    "name": spec["name"],
                    "icon": spec.get("icon", ""),
                    "order": spec.get("order", 0),
                    "language": "fr",
                },
            )

        created_topics = created_drills = 0
        for t in TOPICS:
            category = cat_map[t["category"]]
            if t.get("lesson_from_json"):
                index, lesson = json_topics[t["slug"]]
                topic, created = GrammarTopic.objects.get_or_create(
                    slug=t["slug"],
                    defaults={
                        "category": category,
                        "title": lesson["title"],
                        "cefr_level": lesson["cefr_level"],
                        "summary": lesson.get("summary", ""),
                        "explanation": lesson["explanation"],
                        "formula": lesson.get("formula", ""),
                        "examples": lesson.get("examples", []),
                        "order": index * 10,
                        "language": "fr",
                    },
                )
            else:
                topic, created = GrammarTopic.objects.update_or_create(
                    slug=t["slug"],
                    defaults={
                        "category": category,
                        "order": t["order"],
                        "language": "fr",
                        **{field: t[field] for field in LESSON_FIELDS},
                    },
                )
            created_topics += created
            created_drills += sync_drills(topic, t["drills"])

        drill_total = sum(len(t["drills"]) for t in TOPICS)
        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {len(TOPICS)} topics ({created_topics} new) in {len(cat_map)} categories, "
                f"{drill_total} drill items ({created_drills} new)."
            )
        )

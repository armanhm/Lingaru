"""Fold the English-named starter grammar categories into the French ones.

The starter set (seed_grammar) filed 11 drilled topics under 6 English-named
categories (tenses, pronouns, articles, negation, moods, structure). Each topic
moves to its French category with its lesson written in French, keeping its id,
slug, drill items, mastery and session rows. Drill prompts, options and
explanations that were in English are rewritten in place (same rows), and the
past Attempts that stored an old prompt get the new one, so trap spotting still
recognises old spot-the-error answers. The old categories are then deleted once
empty.

Forward is idempotent and safe on a database that never had the starter set:
only topics still filed under an old category get the new lesson, drills are
matched by their old English prompt, and missing rows are skipped. Reverse is a
no-op: the English content is not restored.

The content is frozen here on purpose; data/grammar_booster_fr.json holds the same
lessons for fresh installs.
"""

from django.db import migrations

OLD_CATEGORY_SLUGS = ["tenses", "pronouns", "articles", "negation", "moods", "structure"]

CATEGORIES = {
    "temps-modes-verbaux": {"name": "Les temps et modes verbaux", "icon": "⏰", "order": 10},
    "pronoms": {"name": "Les pronoms", "icon": "🔁", "order": 30},
    "subjonctif-declencheurs": {
        "name": "Le subjonctif : ses déclencheurs",
        "icon": "🎯",
        "order": 70,
    },
    "autres-points-frequents": {"name": "Autres points fréquents", "icon": "📌", "order": 80},
}

TOPICS = {
    "passe-compose-avoir": {
        "category": "temps-modes-verbaux",
        "order": 2,
        "title": "Le passé composé avec avoir",
        "cefr_level": "A2",
        "summary": "Le temps du passé le plus courant : l'auxiliaire avoir au "
        "présent + le participe passé, pour la plupart des verbes.",
        "explanation": "Le passé composé raconte une action **terminée** dans "
        "le passé. La grande majorité des verbes le forment "
        "avec l'auxiliaire **avoir**.\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Pour un événement précis et terminé. *Hier, j'ai vu "
        "un bon film.*\n"
        "- Pour une suite d'actions qui font avancer le récit. "
        "*J'ai fermé la porte, j'ai pris mes clés et j'ai "
        "quitté la maison.*\n"
        "- Pour un fait passé qui compte encore maintenant. "
        "*J'ai perdu mes lunettes.*\n"
        "\n"
        "### Comment le former ?\n"
        "- **avoir** conjugué au présent (*j'ai, tu as, il a, "
        "nous avons, vous avez, ils ont*) + **participe "
        "passé** du verbe.\n"
        "- Verbes en *-er* → *-é* : *parler → parlé*.\n"
        "- Verbes en *-ir* (type *finir*) → *-i* : *finir → "
        "fini*.\n"
        "- Verbes en *-re* (type *vendre*) → *-u* : *vendre → "
        "vendu*.\n"
        "- Participes irréguliers fréquents, à apprendre par "
        "cœur : *avoir → eu, être → été, faire → fait, prendre "
        "→ pris, mettre → mis, dire → dit, écrire → écrit, "
        "voir → vu, lire → lu, boire → bu, pouvoir → pu, "
        "vouloir → voulu*.\n"
        "\n"
        "### À la forme négative\n"
        "- *Ne... pas* encadre l'auxiliaire : *Je n'ai pas "
        "mangé.*",
        "formula": "avoir (au présent) + participe passé",
        "examples": [
            {"fr": "J'ai mangé une pomme.", "en": "I ate an apple."},
            {"fr": "Tu as fini ton travail.", "en": "You finished your work."},
            {"fr": "Elle a vu le film hier.", "en": "She saw the film yesterday."},
        ],
        "exceptions": [
            "Certains verbes se conjuguent avec être et non avec "
            "avoir : voir « Le passé composé avec être ».",
            "Le participe passé s'accorde avec un COD placé avant "
            "le verbe : « la pomme que j'ai mangée ».",
        ],
        "common_mistakes": [
            {
                "wrong": "J'ai allé au cinéma.",
                "right": "Je suis allé au cinéma.",
                "note": "Aller se conjugue avec être, pas avec avoir.",
            }
        ],
    },
    "passe-compose-etre": {
        "category": "temps-modes-verbaux",
        "order": 4,
        "title": "Le passé composé avec être",
        "cefr_level": "A2",
        "summary": "Les verbes de mouvement et les verbes pronominaux prennent "
        "être, et le participe s'accorde avec le sujet.",
        "explanation": "Une petite liste de verbes forme le passé composé avec "
        "**être** au lieu de *avoir*. Ce sont surtout des "
        "verbes de **mouvement** ou de **changement d'état**.\n"
        "\n"
        "### Quels verbes ?\n"
        "- *aller, venir, arriver, partir, entrer, sortir, "
        "monter, descendre, passer, retourner, tomber, rester, "
        "naître, mourir, devenir*, et leurs dérivés (*revenir, "
        "rentrer, repartir...*).\n"
        "- **Tous les verbes pronominaux** : *se lever, "
        "s'habiller, se promener...* *Elle s'est levée tôt.*\n"
        "\n"
        "### Comment le former ?\n"
        "- **être** conjugué au présent (*je suis, tu es, il "
        "est, nous sommes, vous êtes, ils sont*) + **participe "
        "passé**.\n"
        "- **Règle d'or** : le participe passé **s'accorde avec "
        "le sujet** en genre et en nombre : *-e* au féminin, "
        "*-s* au pluriel, *-es* au féminin pluriel.\n"
        "- *Il est allé. Elle est allée. Ils sont allés. Elles "
        "sont allées.*\n"
        "- Pour les verbes pronominaux, l'accord suit d'autres "
        "règles : voir « Accord du participe des verbes "
        "pronominaux ».\n"
        "\n"
        "### Pièges fréquents\n"
        "- Avec le *vous* de politesse, on accorde selon la "
        "personne réelle : *Madame, vous êtes arrivée en "
        "avance.*\n"
        "- *Monter, descendre, sortir, rentrer, passer* "
        "prennent **avoir** quand ils ont un COD : *Elle est "
        "sortie*, mais *Elle a sorti la poubelle.*",
        "formula": "être (au présent) + participe passé (accordé avec le sujet)",
        "examples": [
            {"fr": "Il est allé au parc.", "en": "He went to the park."},
            {"fr": "Elle est allée au parc.", "en": "She went to the park."},
            {"fr": "Nous sommes arrivés hier.", "en": "We arrived yesterday."},
            {"fr": "Elles sont venues ensemble.", "en": "They (f.) came together."},
        ],
        "exceptions": [
            "Les verbes pronominaux se conjuguent toujours avec être : « Elle s'est levée tôt. »"
        ],
        "common_mistakes": [
            {
                "wrong": "Elle est allé.",
                "right": "Elle est allée.",
                "note": "Avec être, le participe s'accorde avec le sujet féminin.",
            }
        ],
    },
    "imparfait": {
        "category": "temps-modes-verbaux",
        "order": 6,
        "title": "L'imparfait",
        "cefr_level": "A2",
        "summary": "Le temps du passé pour décrire, raconter une habitude ou une action en cours.",
        "explanation": "L'imparfait présente une action passée **sans en marquer le "
        "début ni la fin**. C'est le temps du décor et de l'habitude.\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Pour une **habitude** passée. *Le dimanche, je mangeais chez "
        "mes grands-parents.*\n"
        "- Pour un **état** ou une **description**. *Il faisait beau. "
        "J'avais dix ans.*\n"
        "- Pour une **action en cours** à un moment du passé. *Je "
        "dormais quand tu as appelé.*\n"
        "\n"
        "### Comment le former ?\n"
        "- Prends la forme **nous** du présent, enlève *-ons*, puis "
        "ajoute les terminaisons *-ais, -ais, -ait, -ions, -iez, "
        "-aient*.\n"
        "- *parler → nous parlons → je parlais, tu parlais, il parlait, "
        "nous parlions, vous parliez, ils parlaient*\n"
        "- *finir → nous finissons → je finissais*\n"
        "- *faire → nous faisons → je faisais*\n"
        "\n"
        "### Pièges fréquents\n"
        "- Les verbes en *-cer* et *-ger* gardent leur son : *je "
        "commençais, je mangeais* (mais *nous commencions, nous "
        "mangions*).\n"
        "- Pour l'événement ponctuel qui interrompt le décor, on passe "
        "au passé composé (voir « Passé composé / imparfait : le "
        "contraste »).",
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
            "Être est le seul verbe irrégulier : j'étais, tu étais, il "
            "était, nous étions, vous étiez, ils étaient."
        ],
        "common_mistakes": [
            {
                "wrong": "Je étais.",
                "right": "J'étais.",
                "note": "« Je » s'élide toujours devant une voyelle.",
            }
        ],
    },
    "futur-simple": {
        "category": "temps-modes-verbaux",
        "order": 30,
        "title": "Futur simple",
        "cefr_level": "A2",
        "summary": "Le temps du futur lointain ou des prévisions, formé sur "
        "l'infinitif + terminaisons de « avoir ».",
        "explanation": "Le futur simple est le temps de référence pour parler d'un "
        "événement à venir, surtout lorsqu'il est éloigné, planifié "
        "ou prédit.\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Pour un futur éloigné ou une prévision. *Dans dix ans, le "
        "monde aura changé.*\n"
        "- Dans une promesse, une décision ferme. *Je viendrai te "
        "chercher à 8 h.*\n"
        "- Après *quand, dès que, aussitôt que, tant que* quand "
        "l'action future est certaine (à la différence de l'anglais "
        "qui utilise le présent). *Quand tu arriveras, appelle-moi.*\n"
        "\n"
        "### Comment le former ?\n"
        "- Pour la plupart des verbes : **infinitif** + terminaisons "
        "*-ai, -as, -a, -ons, -ez, -ont* (qui sont celles de *avoir* "
        "au présent).\n"
        "- *parler → je parlerai, tu parleras, il parlera, nous "
        "parlerons, vous parlerez, ils parleront*\n"
        "- *finir → je finirai*\n"
        "- Les verbes en *-re* perdent le *e* final : *prendre → je "
        "prendrai, écrire → j'écrirai*.\n"
        "\n"
        "Radicaux irréguliers à mémoriser :\n"
        "- *être → ser-*, *avoir → aur-*, *aller → ir-*, *faire → "
        "fer-*, *pouvoir → pourr-*, *vouloir → voudr-*, *devoir → "
        "devr-*, *savoir → saur-*, *voir → verr-*, *venir → viendr-*, "
        "*tenir → tiendr-*, *envoyer → enverr-*, *recevoir → "
        "recevr-*, *falloir → faudra* (3e p.).\n"
        "\n"
        "### Pièges fréquents\n"
        "- Ne dites pas *« quand je viens, je t'appellerai »*, le "
        "français demande *« quand je viendrai, je t'appellerai »* "
        "après *quand* au futur.\n"
        "- À l'oral, le futur proche (*aller* + infinitif) remplace "
        "souvent le futur simple : *Je vais venir* (oral) ≈ *Je "
        "viendrai* (écrit).\n"
        "- Tous les radicaux se terminent par *-r-* avant la "
        "terminaison; c'est le signe sonore du futur.",
        "formula": "infinitif (ou radical irrégulier) + -ai, -as, -a, -ons, -ez, -ont",
        "examples": [
            {
                "fr": "Demain, je partirai à six heures.",
                "en": "Tomorrow, I will leave at six o'clock.",
            },
            {
                "fr": "Quand tu seras prêt, nous pourrons commencer.",
                "en": "When you are ready, we will be able to start.",
            },
            {
                "fr": "Dans cinquante ans, les voitures voleront peut-être.",
                "en": "In fifty years, cars will perhaps fly.",
            },
            {
                "fr": "Je t'enverrai un message dès que j'arriverai.",
                "en": "I will send you a message as soon as I arrive.",
            },
            {"fr": "Il faudra que tu sois patient.", "en": "You will have to be patient."},
        ],
        "exceptions": [],
        "common_mistakes": [],
    },
    "direct-object-pronouns": {
        "category": "pronoms",
        "order": 4,
        "title": "Les pronoms COD (le, la, les)",
        "cefr_level": "A2",
        "summary": "Le, la, l' et les remplacent un complément d'objet "
        "direct (COD) et se placent avant le verbe.",
        "explanation": "Le pronom COD remplace un **complément d'objet "
        "direct**, c'est-à-dire un nom relié au verbe "
        "**sans préposition**. Il répond à la question *qui "
        "?* ou *quoi ?*\n"
        "\n"
        "### Les formes\n"
        "- **le** : masculin singulier. *Le film ? Je le "
        "regarde.*\n"
        "- **la** : féminin singulier. *Marie ? Je la "
        "connais.*\n"
        "- **l'** : devant une voyelle ou un h muet. *Cette "
        "chanson ? Je l'adore.*\n"
        "- **les** : pluriel, masculin ou féminin. *Les "
        "enfants ? Je les attends.*\n"
        "- *me, te, nous, vous* pour les autres personnes : "
        "*Tu me vois ?*\n"
        "\n"
        "### Place du pronom\n"
        "- **Avant le verbe** conjugué : *Je le vois.*\n"
        "- Avant l'**auxiliaire** au passé composé : *Je "
        "l'ai vu.*\n"
        "- Avant l'**infinitif** : *Je vais le voir.*\n"
        "- À l'**impératif affirmatif**, après le verbe "
        "avec un trait d'union : *Regarde-le !*\n"
        "\n"
        "### Accord au passé composé\n"
        "- Le participe passé s'accorde avec le COD placé "
        "avant lui : *La lettre ? Je l'ai écrite.*",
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
            "À l'impératif négatif, le pronom reste avant le verbe : « Ne le regarde pas ! »"
        ],
        "common_mistakes": [
            {
                "wrong": "Je vois le.",
                "right": "Je le vois.",
                "note": "Le pronom COD se place avant le verbe.",
            }
        ],
    },
    "indirect-object-pronouns": {
        "category": "pronoms",
        "order": 6,
        "title": "Les pronoms COI (lui, leur)",
        "cefr_level": "B1",
        "summary": "Lui et leur remplacent « à + une personne » et se placent avant le verbe.",
        "explanation": "Le pronom COI remplace un **complément d'objet "
        "indirect** introduit par **à** et qui désigne "
        "une **personne**. Il répond à la question *à qui "
        "?*\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Avec les verbes construits avec *à* + personne "
        ": *parler à, téléphoner à, écrire à, donner à, "
        "offrir à, répondre à, demander à...*\n"
        "- *Je parle à Marie → Je lui parle.*\n"
        "- *Tu donnes le livre aux enfants ? → Tu leur "
        "donnes le livre ?*\n"
        "\n"
        "### Les formes\n"
        "- *me, te, nous, vous* : les mêmes que pour le "
        "COD.\n"
        "- **lui** : à lui **ou** à elle (pas de "
        "différence de genre).\n"
        "- **leur** : à eux ou à elles. Comme pronom, "
        "*leur* ne prend **jamais** de *-s*.\n"
        "\n"
        "### Place du pronom\n"
        "- Comme le COD : avant le verbe conjugué, avant "
        "l'auxiliaire, avant l'infinitif. *Je lui ai "
        "écrit. Je vais leur répondre.*\n"
        "- Au passé composé, le participe ne s'accorde "
        "**pas** avec un COI : *Je leur ai parlé.*",
        "formula": "sujet + me/te/lui/nous/vous/leur + verbe",
        "examples": [
            {"fr": "Je parle à Marie. → Je lui parle.", "en": "I talk to Marie. → I talk to her."},
            {
                "fr": "Tu donnes le livre aux enfants ? → Tu leur donnes le livre ?",
                "en": "Are you giving the book to the kids? → Are you giving them the book?",
            },
        ],
        "exceptions": [
            "Pour une chose introduite par « à », on emploie "
            "y : « Je pense à mon travail. » → « J'y pense. »",
            "Avec penser à, songer à ou faire attention à + "
            "personne, on garde à + pronom tonique : « Je "
            "pense à lui. »",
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
    },
    "subjunctive-present": {
        "category": "subjonctif-declencheurs",
        "order": 5,
        "title": "Les déclencheurs du subjonctif : vue d'ensemble",
        "cefr_level": "B1",
        "summary": "Nécessité, émotion, doute, volonté : les quatre grandes "
        "familles d'expressions qui appellent le subjonctif.",
        "explanation": "Le subjonctif apparaît presque toujours après "
        "**que**, dans une proposition qui dépend d'une "
        "expression qui le **déclenche**. Reconnaître ces "
        "déclencheurs, c'est déjà la moitié du travail.\n"
        "\n"
        "### Les quatre grandes familles\n"
        "- **Nécessité** : *il faut que, il est important que, "
        "il est nécessaire que...* *Il faut que tu fasses tes "
        "devoirs.*\n"
        "- **Émotion** : *je suis content que, j'ai peur que, "
        "c'est dommage que...* *Je suis content que tu sois "
        "là.*\n"
        "- **Doute** : *je doute que, il est possible que, je "
        "ne pense pas que...* *Je doute qu'elle ait raison.*\n"
        "- **Volonté** : *je veux que, je souhaite que, "
        "j'aimerais que...* *Je veux qu'il vienne avec nous.*\n"
        "\n"
        "### Rappel de la formation\n"
        "- Prends la forme **ils** du présent, enlève *-ent*, "
        "puis ajoute *-e, -es, -e, -ions, -iez, -ent*.\n"
        "- *parler → ils parlent → que je parle, que tu "
        "parles, qu'il parle, que nous parlions, que vous "
        "parliez, qu'ils parlent*\n"
        "- La formation est détaillée dans la fiche « "
        "Subjonctif présent ».\n"
        "\n"
        "### Pièges fréquents\n"
        "- *Je pense que, je crois que, je sais que, il est "
        "vrai que* à la forme affirmative sont suivis de "
        "l'**indicatif** : *Je pense qu'il vient.*\n"
        "- Si le sujet est le même dans les deux parties, on "
        "emploie l'infinitif : *Je veux partir* (et non *je "
        "veux que je parte*).",
        "formula": "déclencheur + que + sujet + verbe au subjonctif",
        "examples": [
            {"fr": "Il faut que tu fasses tes devoirs.", "en": "You need to do your homework."},
            {"fr": "Je veux qu'il vienne avec nous.", "en": "I want him to come with us."},
            {"fr": "Je suis content que tu sois là.", "en": "I'm glad you're here."},
        ],
        "exceptions": [
            "Irréguliers fréquents : être (que je sois, que nous "
            "soyons), avoir (que j'aie, que nous ayons), aller "
            "(que j'aille, que nous allions), faire (que je "
            "fasse), pouvoir (que je puisse), savoir (que je "
            "sache), vouloir (que je veuille)."
        ],
        "common_mistakes": [
            {
                "wrong": "Il faut que tu fais.",
                "right": "Il faut que tu fasses.",
                "note": "« Il faut que » déclenche le subjonctif.",
            }
        ],
    },
    "ne-pas": {
        "category": "autres-points-frequents",
        "order": 5,
        "title": "La négation simple : ne... pas",
        "cefr_level": "A1",
        "summary": "La négation de base : ne et pas encadrent le verbe.",
        "explanation": "Pour mettre une phrase à la forme négative, on place **ne** avant "
        "le verbe et **pas** après.\n"
        "\n"
        "### Comment la former ?\n"
        "- *ne* + verbe conjugué + *pas* : *Je ne parle pas anglais.*\n"
        "- Devant une voyelle ou un h muet, *ne* devient **n'** : *Il "
        "n'aime pas le café.*\n"
        "- Aux temps composés, *ne... pas* encadre **l'auxiliaire** : *Je "
        "n'ai pas mangé.*\n"
        "- Devant un infinitif, *ne pas* se place en bloc : *Je préfère ne "
        "pas répondre.*\n"
        "- Les pronoms restent collés au verbe, à l'intérieur de la "
        "négation : *Je ne le vois pas.*\n"
        "\n"
        "### À l'oral\n"
        "- On laisse souvent tomber le *ne* : *J'sais pas. Il vient pas.* À "
        "l'écrit, garde-le toujours.",
        "formula": "ne (n') + verbe + pas",
        "examples": [
            {"fr": "Je ne parle pas anglais.", "en": "I don't speak English."},
            {"fr": "Il n'aime pas le café.", "en": "He doesn't like coffee."},
            {"fr": "Nous n'avons pas fini.", "en": "We haven't finished."},
        ],
        "exceptions": [
            "Après une négation, les articles indéfinis et partitifs deviennent "
            "« de » : « Je n'ai pas de voiture. »"
        ],
        "common_mistakes": [
            {
                "wrong": "Je pas mange.",
                "right": "Je ne mange pas.",
                "note": "Il faut ne et pas, de part et d'autre du verbe.",
            }
        ],
    },
    "questions": {
        "category": "autres-points-frequents",
        "order": 25,
        "title": "Poser une question : intonation, est-ce que, inversion",
        "cefr_level": "A2",
        "summary": "Trois façons de poser une question, de la plus familière à la plus soutenue.",
        "explanation": "Pour une question à laquelle on répond par *oui* ou par *non*, "
        "le français propose **trois structures**.\n"
        "\n"
        "### Les trois structures\n"
        "1. **L'intonation** (familier) : la voix monte à la fin. *Tu "
        "viens ?*\n"
        "2. **Est-ce que** (neutre, très courant) : *Est-ce que tu viens "
        "?*\n"
        "3. **L'inversion** (soutenu) : le verbe passe devant le sujet, "
        "avec un trait d'union. *Viens-tu ?*\n"
        "\n"
        "### Avec un mot interrogatif\n"
        "- Place le mot (*où, quand, comment, pourquoi, qui, que...*) "
        "avant *est-ce que* ou avant le verbe inversé.\n"
        "- *Où est-ce que tu vas ?*\n"
        "- *Pourquoi as-tu fait ça ?*\n"
        "\n"
        "### Pour aller plus loin\n"
        "- Les registres et tous les mots interrogatifs sont détaillés "
        "dans la fiche « L'interrogation ».",
        "formula": "Tu viens ? / Est-ce que tu viens ? / Viens-tu ?",
        "examples": [
            {"fr": "Tu veux du café ?", "en": "Do you want some coffee?"},
            {"fr": "Est-ce que vous êtes prêts ?", "en": "Are you ready?"},
            {"fr": "Parlez-vous français ?", "en": "Do you speak French?"},
            {"fr": "Quand est-ce qu'il arrive ?", "en": "When does he arrive?"},
        ],
        "exceptions": [
            "À l'inversion avec il, elle ou on, ajoute un -t- si le verbe "
            "finit par une voyelle : « A-t-il fini ? », « Où va-t-elle ? »"
        ],
        "common_mistakes": [
            {
                "wrong": "A il fini ?",
                "right": "A-t-il fini ?",
                "note": "Un -t- se glisse entre un verbe qui finit par une "
                "voyelle et il, elle ou on.",
            }
        ],
    },
    "definite-articles": {
        "category": "autres-points-frequents",
        "order": 42,
        "title": "Les articles définis (le, la, l', les)",
        "cefr_level": "A1",
        "summary": "L'équivalent de « the » : il s'accorde en genre et en nombre avec le nom.",
        "explanation": "L'article défini présente une chose **connue**, "
        "**précise**, ou une idée **générale**.\n"
        "\n"
        "### Les formes\n"
        "- **le** + nom masculin singulier : *le chien*\n"
        "- **la** + nom féminin singulier : *la maison*\n"
        "- **l'** + nom singulier qui commence par une voyelle "
        "ou un h muet : *l'ami, l'eau, l'hôtel*\n"
        "- **les** + nom pluriel, masculin ou féminin : *les "
        "chiens, les maisons*\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Pour une chose précise ou déjà connue. *Passe-moi le "
        "sel.*\n"
        "- Pour une **généralité**, notamment après les verbes "
        "de goût (*aimer, adorer, détester, préférer*). *J'aime "
        "le café.*\n"
        "\n"
        "### Contractions avec à et de\n"
        "- *à + le = au, à + les = aux* : *Je vais au marché.*\n"
        "- *de + le = du, de + les = des* : *le livre du "
        "professeur*",
        "formula": "le / la / l' / les + nom",
        "examples": [
            {"fr": "Le chat dort sur la table.", "en": "The cat is sleeping on the table."},
            {"fr": "L'enfant joue avec les jouets.", "en": "The child plays with the toys."},
            {"fr": "J'aime la musique.", "en": "I like music."},
        ],
        "exceptions": [
            "Devant un h aspiré, pas d'élision : « le héros », « la "
            "honte » (mais « l'homme », « l'hôpital »)."
        ],
        "common_mistakes": [
            {"wrong": "Le école", "right": "L'école", "note": "On élide devant une voyelle."}
        ],
    },
    "partitive-articles": {
        "category": "autres-points-frequents",
        "order": 46,
        "title": "Les articles partitifs (du, de la, de l', des)",
        "cefr_level": "A2",
        "summary": "Pour une quantité qu'on ne précise pas : nourriture, "
        "boissons, choses abstraites.",
        "explanation": "L'article partitif exprime une **quantité "
        "indéterminée** : une partie d'un tout qu'on ne compte "
        "pas. L'anglais dit souvent *some*, ou rien du tout.\n"
        "\n"
        "### Les formes\n"
        "- **du** + nom masculin : *du pain, du café*\n"
        "- **de la** + nom féminin : *de la confiture, de la "
        "patience*\n"
        "- **de l'** + nom qui commence par une voyelle ou un h "
        "muet : *de l'eau, de l'argent*\n"
        "- **des** + nom pluriel : *des pommes, des épinards*\n"
        "\n"
        "### Quand l'utiliser ?\n"
        "- Pour la nourriture et les boissons. *Je bois du "
        "thé.*\n"
        "- Pour les notions abstraites. *Il faut de la "
        "patience.*\n"
        "- Avec *faire* pour les activités : *faire du sport, "
        "faire de la musique.*\n"
        "\n"
        "### Quand il devient « de »\n"
        "- **Après une négation** : *Je ne mange pas de pain.*\n"
        "- **Après une expression de quantité** : *beaucoup de "
        "pain, un kilo de pommes, un peu d'eau.*",
        "formula": "du / de la / de l' / des, mais « de » après une négation ou une quantité",
        "examples": [
            {"fr": "Je voudrais du café, s'il vous plaît.", "en": "I'd like some coffee, please."},
            {"fr": "Elle boit de l'eau.", "en": "She drinks water."},
            {"fr": "Il n'y a pas de pain.", "en": "There's no bread."},
            {"fr": "J'ai beaucoup d'amis.", "en": "I have a lot of friends."},
        ],
        "exceptions": [
            "Avec être, l'article ne change pas à la forme négative "
            ": « Ce n'est pas du vin, c'est du jus. »"
        ],
        "common_mistakes": [
            {
                "wrong": "Je ne mange pas du pain.",
                "right": "Je ne mange pas de pain.",
                "note": "Après une négation, du, de la et des deviennent « de ».",
            }
        ],
    },
}

# old English prompt -> the French drill, per topic slug.
DRILLS = {
    "passe-compose-avoir": {
        "Choose: « Nous _____ acheté du pain. »": {
            "prompt": "Choisis : « Nous _____ acheté du pain. »",
            "options": ["avons", "sommes", "ont", "est"],
            "correct_answer": "avons",
            "explanation": "",
        },
        "What is the past participle of « prendre »?": {
            "prompt": "Quel est le participe passé de « prendre » ?",
            "options": ["pris", "prendu", "prené", "prit"],
            "correct_answer": "pris",
            "explanation": "",
        },
        "What is the past participle of « écrire »?": {
            "prompt": "Quel est le participe passé de « écrire » ?",
            "options": ["écrit", "écriu", "écrivé", "écrivi"],
            "correct_answer": "écrit",
            "explanation": "",
        },
        "Put in passé composé: « Je mange du chocolat. »": {
            "prompt": "Mets au passé composé : « Je mange du chocolat. »",
            "options": [],
            "correct_answer": "J'ai mangé du chocolat.",
            "explanation": "",
        },
        "Put in passé composé: « Tu finis le livre. »": {
            "prompt": "Mets au passé composé : « Tu finis le livre. »",
            "options": [],
            "correct_answer": "Tu as fini le livre.",
            "explanation": "",
        },
        "Find the error: « Hier, j'ai allé au marché. »": {
            "prompt": "Trouve l'erreur : « Hier, j'ai allé au marché. »",
            "options": [],
            "correct_answer": "ai allé",
            "explanation": "Aller se conjugue avec être : je suis allé.",
        },
    },
    "passe-compose-etre": {
        "Choose: « Sophie est _____ (arriver) à l'heure. »": {
            "prompt": "Choisis : « Sophie est _____ (arriver) à l'heure. »",
            "options": ["arrivée", "arrivé", "arrivés", "arrivant"],
            "correct_answer": "arrivée",
            "explanation": "",
        },
        "Which verb takes être?": {
            "prompt": "Quel verbe se conjugue avec être ?",
            "options": ["aller", "manger", "regarder", "écouter"],
            "correct_answer": "aller",
            "explanation": "",
        },
        "Put in passé composé: « Elle vient avec nous. »": {
            "prompt": "Mets au passé composé : « Elle vient avec nous. »",
            "options": [],
            "correct_answer": "Elle est venue avec nous.",
            "explanation": "",
        },
        "Find the error: « Elles sont arrivés tard. »": {
            "prompt": "Trouve l'erreur : « Elles sont arrivés tard. »",
            "options": [],
            "correct_answer": "arrivés",
            "explanation": "Le sujet est féminin pluriel : il faut « arrivées ».",
        },
    },
    "imparfait": {
        "Choose the imparfait: « Elle _____ une belle robe. »": {
            "prompt": "Choisis l'imparfait : « Elle _____ une belle robe. »",
            "options": ["portait", "porte", "a porté", "portera"],
            "correct_answer": "portait",
            "explanation": "",
        },
        "When do you typically use the imparfait?": {
            "prompt": "Quand emploie-t-on surtout l'imparfait ?",
            "options": [
                "Pour une habitude passée",
                "Pour un événement unique et terminé",
                "Pour un projet futur",
                "Pour donner un ordre",
            ],
            "correct_answer": "Pour une habitude passée",
            "explanation": "",
        },
        "Put in imparfait: « Je mange du chocolat. »": {
            "prompt": "Mets à l'imparfait : « Je mange du chocolat. »",
            "options": [],
            "correct_answer": "Je mangeais du chocolat.",
            "explanation": "",
        },
        "Find the error: « Quand j'avais 10 ans, j'ai habité à Lyon. »": {
            "prompt": "Trouve l'erreur : « Quand j'avais 10 ans, j'ai habité à Lyon. »",
            "options": [],
            "correct_answer": "ai habité",
            "explanation": "Une "
            "situation "
            "qui "
            "dure "
            "dans "
            "le "
            "passé "
            "demande "
            "l'imparfait "
            ": "
            "« "
            "j'habitais "
            "».",
        },
        "Tu _____ (avoir) raison.": {
            "prompt": "Hier, tu _____ (avoir) raison.",
            "options": [],
            "correct_answer": "avais",
            "explanation": "",
        },
    },
    "futur-simple": {
        "Choose the futur simple: « Elle _____ chez nous. »": {
            "prompt": "Choisis le futur simple : « Elle _____ chez nous. »",
            "options": ["viendra", "vient", "venait", "venir"],
            "correct_answer": "viendra",
            "explanation": "",
        },
        "What's the futur simple stem of « faire »?": {
            "prompt": "Quel est le radical de « faire » au futur simple ?",
            "options": ["fer-", "fais-", "faisi-", "faiss-"],
            "correct_answer": "fer-",
            "explanation": "",
        },
        "Put in futur simple: « Je vais au marché. »": {
            "prompt": "Mets au futur simple : « Je vais au marché. »",
            "options": [],
            "correct_answer": "J'irai au marché.",
            "explanation": "",
        },
    },
    "direct-object-pronouns": {
        "Replace: « Je regarde **le film**. »": {
            "prompt": "Remplace par un pronom : « Je regarde le film. »",
            "options": ["Je le regarde.", "Je la regarde.", "Je les regarde.", "Je lui regarde."],
            "correct_answer": "Je le regarde.",
            "explanation": "",
        },
        "Replace: « Tu connais **Marie** ? »": {
            "prompt": "Remplace par un pronom : « Tu connais Marie ? »",
            "options": [
                "Tu la connais ?",
                "Tu le connais ?",
                "Tu lui connais ?",
                "Tu les connais ?",
            ],
            "correct_answer": "Tu la connais ?",
            "explanation": "",
        },
        "Use a pronoun: « J'écoute la radio. »": {
            "prompt": "Utilise un pronom : « J'écoute la radio. »",
            "options": [],
            "correct_answer": "Je l'écoute.",
            "explanation": "",
        },
        "Find the error: « Je vois lui chaque jour. »": {
            "prompt": "Trouve l'erreur : « Je vois lui chaque jour. »",
            "options": [],
            "correct_answer": "vois lui",
            "explanation": "« "
            "Voir "
            "» "
            "demande "
            "un "
            "pronom "
            "COD, "
            "avant "
            "le "
            "verbe "
            ": "
            "« "
            "Je "
            "le "
            "vois "
            "chaque "
            "jour. "
            "»",
        },
        "Replace: « J'achète **les livres**. »": {
            "prompt": "Remplace par un pronom : « J'achète les livres. »",
            "options": ["Je les achète.", "Je l'achète.", "Je leur achète.", "J'en achète."],
            "correct_answer": "Je les achète.",
            "explanation": "",
        },
    },
    "indirect-object-pronouns": {
        "Replace: « Je parle **à Paul**. »": {
            "prompt": "Remplace par un pronom : « Je parle à Paul. »",
            "options": ["Je lui parle.", "Je le parle.", "Je leur parle.", "Je la parle."],
            "correct_answer": "Je lui parle.",
            "explanation": "",
        },
        "Replace: « Elle écrit **à ses parents**. »": {
            "prompt": "Remplace par un pronom : « Elle écrit à ses parents. »",
            "options": [
                "Elle leur écrit.",
                "Elle leurs écrit.",
                "Elle les écrit.",
                "Elle lui écrit.",
            ],
            "correct_answer": "Elle leur écrit.",
            "explanation": "",
        },
        "Find the error: « Je leurs ai parlé hier. »": {
            "prompt": "Trouve l'erreur : « Je leurs ai parlé hier. »",
            "options": [],
            "correct_answer": "leurs",
            "explanation": "Le pronom « leur » ne prend jamais de -s.",
        },
        "Use a pronoun: « Il offre des fleurs à sa femme. »": {
            "prompt": "Utilise un pronom : « Il offre des fleurs à sa femme. »",
            "options": [],
            "correct_answer": "Il lui offre des fleurs.",
            "explanation": "",
        },
        "« Téléphoner » takes…": {
            "prompt": "« Téléphoner » se construit avec...",
            "options": ["un COD", "un COI (à)", "aucun complément", "les deux"],
            "correct_answer": "un COI (à)",
            "explanation": "",
        },
    },
    "subjunctive-present": {
        "Choose: « Je doute qu'elle _____ raison. »": {
            "prompt": "Choisis : « Je doute qu'elle _____ raison. »",
            "options": ["ait", "a", "aura", "avait"],
            "correct_answer": "ait",
            "explanation": "",
        },
        "Which expression triggers subjunctive?": {
            "prompt": "Quelle expression déclenche le subjonctif ?",
            "options": [
                "il faut que",
                "je sais que",
                "je pense que (forme affirmative)",
                "il est vrai que",
            ],
            "correct_answer": "il faut que",
            "explanation": "",
        },
        "Combine: « Il faut + tu pars maintenant. »": {
            "prompt": "Relie les deux parties : « Il faut + tu pars maintenant. »",
            "options": [],
            "correct_answer": "Il faut que tu partes maintenant.",
            "explanation": "",
        },
        "Find the error: « Je veux que tu vas au marché. »": {
            "prompt": "Trouve l'erreur : « Je veux que tu vas au marché. »",
            "options": [],
            "correct_answer": "vas",
            "explanation": "Après « je veux que », il faut le subjonctif : « ailles ».",
        },
    },
    "ne-pas": {
        "Negate: « Je parle français. »": {
            "prompt": "Mets à la forme négative : « Je parle français. »",
            "options": [],
            "correct_answer": "Je ne parle pas français.",
            "explanation": "",
        },
        "Negate: « Il aime le thé. »": {
            "prompt": "Mets à la forme négative : « Il aime le thé. »",
            "options": [],
            "correct_answer": "Il n'aime pas le thé.",
            "explanation": "",
        },
        "Negate: « Nous mangeons. »": {
            "prompt": "Mets à la forme négative : « Nous mangeons. »",
            "options": [
                "Nous ne mangeons pas.",
                "Nous pas mangeons.",
                "Nous mangeons pas.",
                "Ne nous mangeons pas.",
            ],
            "correct_answer": "Nous ne mangeons pas.",
            "explanation": "",
        },
        "Negate: « J'ai mangé. »": {
            "prompt": "Mets à la forme négative : « J'ai mangé. »",
            "options": [],
            "correct_answer": "Je n'ai pas mangé.",
            "explanation": "",
        },
        "Find the error: « Je ne mange. »": {
            "prompt": "Trouve l'erreur : « Je ne mange. »",
            "options": [],
            "correct_answer": "ne mange",
            "explanation": "Il manque « pas » après le verbe : « Je ne mange pas. »",
        },
        "Negate: « Elle a une voiture. »": {
            "prompt": "Mets à la forme négative : « Elle a une voiture. »",
            "options": [],
            "correct_answer": "Elle n'a pas de voiture.",
            "explanation": "",
        },
        "After negation, « du » becomes…": {
            "prompt": "Après une négation, « du » devient...",
            "options": ["de", "des", "le", "reste du"],
            "correct_answer": "de",
            "explanation": "",
        },
    },
    "questions": {
        "Make a question with est-ce que: « Tu parles français. »": {
            "prompt": "Pose la question avec est-ce que : « Tu parles français. »",
            "options": [],
            "correct_answer": "Est-ce que tu parles français ?",
            "explanation": "",
        },
        "Make a question with inversion: « Vous êtes français. »": {
            "prompt": "Pose la question avec l'inversion : « Vous êtes français. »",
            "options": [],
            "correct_answer": "Êtes-vous français ?",
            "explanation": "",
        },
        "Which is correct?": {
            "prompt": "Quelle forme est correcte ?",
            "options": ["A-t-il mangé ?", "A il mangé ?", "A-il mangé ?", "Mangé-il a ?"],
            "correct_answer": "A-t-il mangé ?",
            "explanation": "",
        },
        "Ask « when » formally: « Il arrive. »": {
            "prompt": "Demande « quand », en registre soutenu : « Il arrive. »",
            "options": [],
            "correct_answer": "Quand arrive-t-il ?",
            "explanation": "",
        },
        "Find the error: « Va il à Paris ? »": {
            "prompt": "Trouve l'erreur : « Va il à Paris ? »",
            "options": [],
            "correct_answer": "Va il",
            "explanation": "Il faut un -t- et des traits d'union : « Va-t-il à Paris ? »",
        },
        "Most neutral way to ask?": {
            "prompt": "Quelle est la façon la plus neutre de poser une question ?",
            "options": ["Est-ce que", "L'inversion", "L'intonation", "Le mot interrogatif seul"],
            "correct_answer": "Est-ce que",
            "explanation": "",
        },
    },
    "definite-articles": {
        "Choose: « ___ chat est noir. »": {
            "prompt": "Choisis : « ___ chat est noir. »",
            "options": ["Le", "La", "L'", "Les"],
            "correct_answer": "Le",
            "explanation": "",
        },
        "Choose: « ___ étudiante travaille. »": {
            "prompt": "Choisis : « ___ étudiante travaille. »",
            "options": ["L'", "La", "Le", "Les"],
            "correct_answer": "L'",
            "explanation": "",
        },
        "Which uses l'?": {
            "prompt": "Quelle forme est correcte ?",
            "options": ["l'hôtel", "le hôtel", "l'hibou", "la heure"],
            "correct_answer": "l'hôtel",
            "explanation": "",
        },
        "Make plural: « le livre »": {
            "prompt": "Mets au pluriel : « le livre »",
            "options": [],
            "correct_answer": "les livres",
            "explanation": "",
        },
        "Find the error: « Le école est grande. »": {
            "prompt": "Trouve l'erreur : « Le école est grande. »",
            "options": [],
            "correct_answer": "Le école",
            "explanation": "Il faut l'élision : « L'école ».",
        },
    },
    "partitive-articles": {
        "Choose: « Je voudrais ___ pain. »": {
            "prompt": "Choisis : « Je voudrais ___ pain. »",
            "options": ["du", "de la", "des", "le"],
            "correct_answer": "du",
            "explanation": "",
        },
        "Choose: « Tu bois ___ eau ? »": {
            "prompt": "Choisis : « Tu bois ___ eau ? »",
            "options": ["de l'", "de la", "du", "des"],
            "correct_answer": "de l'",
            "explanation": "",
        },
        "Make negative: « Je mange du fromage. »": {
            "prompt": "Mets à la forme négative : « Je mange du fromage. »",
            "options": [],
            "correct_answer": "Je ne mange pas de fromage.",
            "explanation": "",
        },
        "Find the error: « J'ai beaucoup du temps. »": {
            "prompt": "Trouve l'erreur : « J'ai beaucoup du temps. »",
            "options": [],
            "correct_answer": "du",
            "explanation": "Après « beaucoup », on emploie « de » : beaucoup de temps.",
        },
        "Choose: « Un kilo ___ pommes. »": {
            "prompt": "Choisis : « Un kilo ___ pommes. »",
            "options": ["de", "des", "du", "le"],
            "correct_answer": "de",
            "explanation": "",
        },
    },
}

# The old answer of the drills whose answer changed too (English MCQ options).
OLD_ANSWERS = {
    "When do you typically use the imparfait?": "For habitual past actions",
    "« Téléphoner » takes…": "an indirect object (à)",
}

# Attempts that store a drill's prompt: answers in the drill page, in Today's
# session and in a review. Renamed with the drill, so trap spotting still finds
# the drill behind an old spot-the-error answer.
DRILL_ATTEMPT_SOURCES = ("grammar_drill", "core_session", "core_review")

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


def fold_starter_topics(apps, schema_editor):
    GrammarCategory = apps.get_model("grammar", "GrammarCategory")
    GrammarTopic = apps.get_model("grammar", "GrammarTopic")
    GrammarDrillItem = apps.get_model("grammar", "GrammarDrillItem")
    MapPoint = apps.get_model("core", "MapPoint")
    Attempt = apps.get_model("core", "Attempt")

    old_ids = set(
        GrammarCategory.objects.filter(slug__in=OLD_CATEGORY_SLUGS).values_list("id", flat=True)
    )
    for slug, spec in TOPICS.items():
        topic = GrammarTopic.objects.filter(slug=slug).first()
        if topic is None:
            continue
        if topic.category_id in old_ids:
            cat_spec = CATEGORIES[spec["category"]]
            topic.category, _ = GrammarCategory.objects.get_or_create(
                slug=spec["category"],
                defaults={
                    "name": cat_spec["name"],
                    "icon": cat_spec["icon"],
                    "order": cat_spec["order"],
                    "language": "fr",
                },
            )
            for field in LESSON_FIELDS:
                setattr(topic, field, spec[field])
            topic.order = spec["order"]
            topic.language = "fr"
            topic.save()
            MapPoint.objects.filter(grammar_topic_id=topic.pk).update(
                label_fr=topic.title, cefr_level=topic.cefr_level
            )
        elif (
            not spec["exceptions"]
            and not spec["common_mistakes"]
            and topic.category.slug == spec["category"]
            and (topic.exceptions or topic.common_mistakes)
        ):
            # futur-simple (a JSON lesson, which has no extras) already moved by a
            # forced JSON reseed, but still carrying the starter set's English extras.
            topic.exceptions = spec["exceptions"]
            topic.common_mistakes = spec["common_mistakes"]
            topic.save(update_fields=["exceptions", "common_mistakes"])

        renames = DRILLS.get(slug, {})
        for drill in GrammarDrillItem.objects.filter(topic_id=topic.pk, prompt__in=list(renames)):
            for field, value in renames[drill.prompt].items():
                setattr(drill, field, value)
            drill.save()

    # Past answers keep pointing at their drill's prompt. Matched on the answer too,
    # so a generic old prompt ("Which is correct?") from another bank stays as it is.
    for renames in DRILLS.values():
        for old, new in renames.items():
            answers = {new["correct_answer"], OLD_ANSWERS.get(old, new["correct_answer"])}
            Attempt.objects.filter(
                source__in=DRILL_ATTEMPT_SOURCES, prompt=old, expected_answer__in=answers
            ).update(prompt=new["prompt"])

    GrammarCategory.objects.filter(slug__in=OLD_CATEGORY_SLUGS, topics__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("grammar", "0002_grammarcategory_language_grammardrillitem_language_and_more"),
        ("core", "0013_practice"),
    ]

    operations = [
        migrations.RunPython(fold_starter_topics, migrations.RunPython.noop),
    ]

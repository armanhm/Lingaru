import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkScript } from "./check.mjs";

const NAME = "passe-compose-imparfait";
const load = () => JSON.parse(readFileSync(new URL(`../../scripts/${NAME}.json`, import.meta.url), "utf8"));

// The pilot with one change. `change` receives the script and its scenes by type.
function errorsAfter(change, name = NAME) {
  const script = load();
  const first = (type) => script.scenes.find((scene) => scene.type === type);
  change(script, first);
  return checkScript(script, name);
}

function refuses(title, change, expected) {
  test(`refuses ${title}`, () => {
    const errors = errorsAfter(change);
    assert.equal(errors.length, 1, errors.join("\n"));
    assert.match(errors[0], expected);
  });
}

test("the pilot is valid", () => {
  assert.deepEqual(checkScript(load(), NAME), []);
});

refuses("an unknown scene type", (s) => (s.scenes[1].type = "regle"),
  /^passe-compose-imparfait, scene 2 \(regle\): unknown type/);
refuses("an unknown field in a scene", (s, first) => (first("example").translaton = "x"),
  /^passe-compose-imparfait, scene 3 \(example\): unknown field "translaton"/);
refuses("an unknown field at the top", (s) => (s.levl = "B1"), /^passe-compose-imparfait: unknown field "levl"/);
refuses("a missing field", (s, first) => delete first("example").translation,
  /^passe-compose-imparfait, scene 3 \(example\): "translation" is missing/);
refuses("an empty field", (s, first) => (first("example").translation = " "),
  /^passe-compose-imparfait, scene 3 \(example\): "translation" must be/);
refuses("an empty title", (s) => (s.title = ""), /^passe-compose-imparfait: "title" must be/);
refuses("no scenes", (s) => (s.scenes = []), /^passe-compose-imparfait: "scenes" must be/);
refuses("a scene that says nothing", (s, first) => (first("outro").lines = []),
  /scene 8 \(outro\): "lines" must be/);
refuses("an empty spoken line", (s, first) => (first("outro").lines = [""]), /scene 8 \(outro\): "lines" must be/);
refuses("a sentence on screen that differs from the spoken one",
  (s, first) => (first("example").show = "Il pleuv[ait]. Je lis[ait]."),
  /scene 3 \(example\): the picture reads "Il pleuvait. Je lisait." but the voice says "Il pleuvait. Je lisais."/);
refuses("a sentence with nothing marked", (s, first) => (first("example").show = "Il pleuvait. Je lisais."),
  /scene 3 \(example\): "show" marks no word/);
refuses("an option the voice does not say", (s, first) => (first("question").options[1] = "Claire à dormi"),
  /scene 7 \(question\): option "Claire à dormi" is not in what the voice says/);
refuses("two identical options", (s, first) => (first("question").options[1] = "Claire dormait"),
  /scene 7 \(question\): the two options are the same/);
refuses("three options", (s, first) => first("question").options.push("Claire"),
  /scene 7 \(question\): "options" must be/);
refuses("an em-dash", (s, first) => (first("outro").lines[0] = "Lingaru \u2014 la suite."),
  /scene 8 \(outro\): "lines" has a dash/);
refuses("an en-dash", (s) => (s.title = "Imparfait \u2013 suite"), /^passe-compose-imparfait: "title" has a dash/);
refuses("a hyphen used as a dash", (s, first) => (first("outro").lines[0] = "Lingaru - la suite."),
  /scene 8 \(outro\): "lines" has a dash/);
refuses("a double hyphen used as a dash", (s) => (s.title = "Imparfait -- suite"), /"title" has a dash/);
refuses("an emoji", (s, first) => (first("example").translation = "The phone rang \u{1F4DE}"),
  /scene 3 \(example\): "translation" has an emoji/);
refuses("a flag emoji", (s) => (s.title = "\u{1F1EB}\u{1F1F7}"), /"title" has an emoji/);
refuses("an unclosed bracket", (s, first) => (first("example").show = "Il pleuv[ait. Je lisais."),
  /scene 3 \(example\): "show": .*not closed/);
refuses("a bracket in a spoken line", (s, first) => (first("outro").lines[0] = "Sur [Lingaru]."),
  /scene 8 \(outro\): "lines" has a bracket/);
refuses("an idea the video does not have", (s, first) => (first("rule").idea = "passé composé"),
  /scene 2 \(rule\): "idea" must be "imparfait" or "passe-compose"/);
refuses("an unknown idea in a mark",
  (s, first) => (first("both").show = "Je [lisais|imparfit] quand le téléphone [a sonné|passe-compose]."),
  /scene 6 \(both\): "show": .*"imparfit"/);
refuses("an answer out of range", (s, first) => (first("question").answer = 2),
  /scene 7 \(question\): "answer" must be 0 or 1/);
refuses("a think time that is not a number of seconds", (s, first) => (first("question").think = "3"),
  /scene 7 \(question\): "think" must be/);
refuses("a lesson that does not exist", (s) => (s.lesson = "passe-compose-imparfait"),
  /^passe-compose-imparfait: lesson "passe-compose-imparfait" is not in data\/grammar_booster_fr.json/);

refuses("a spoken line too long for its caption",
  (s, first) => (first("outro").lines = [`Retrouve ${"la leçon et les exercices, ".repeat(5)}sur Lingaru.`]),
  /scene 8 \(outro\): "Retrouve .*" is too long for a caption: split it into two lines/);
refuses("an answer too long for its caption",
  (s, first) => (first("question").answerLines = [`Claire dormait ${"et dormait encore ".repeat(7)}.`]),
  /scene 7 \(question\): "Claire .*" is too long for a caption/);

refuses("a context the voice does not say",
  (s, first) => (first("question").context = "Quand Luc est arrivé\u2026"),
  /scene 7 \(question\): "context" reads "Quand Luc est arrivé" but the voice does not say it/);
refuses("an empty context", (s, first) => (first("question").context = ""),
  /scene 7 \(question\): "context" must be/);
refuses("a context that is only an ellipsis", (s, first) => (first("question").context = "\u2026"),
  /scene 7 \(question\): "context" has no words/);
test("a question may name the words of its answer that are marked", () => {
  assert.deepEqual(errorsAfter((s, first) => (first("question").mark = "dormait")), []);
});
for (const mark of ["dorm", "a dormi", "Claire dormait bien"]) {
  refuses(`the mark "${mark}", which is not in the right option`, (s, first) => (first("question").mark = mark),
    /scene 7 \(question\): "mark" must be words of "Claire dormait", the right option, said there once/);
}
refuses("a context outside a question", (s, first) => (first("outro").context = "Retrouve"),
  /scene 8 \(outro\): unknown field "context"/);

refuses("a context longer than one line",
  (s, first) => {
    first("question").lines = ["À toi. Quand Paul est enfin arrivé hier soir, Claire dormait ou Claire a dormi ?"];
    first("question").context = "Quand Paul est enfin arrivé hier soir\u2026";
  },
  /scene 7 \(question\): "context" is too long: it has one line/);

refuses("an answer that gives the other option", (s, first) => (first("question").answer = 1),
  /scene 7 \(question\): "answerLines" must say "Claire a dormi", the right option/);
refuses("an answer that says both options",
  (s, first) => (first("question").answerLines = ["Claire dormait, et pas : Claire a dormi."]),
  /scene 7 \(question\): "answerLines" says "Claire a dormi", the wrong option/);
refuses("an option that is only the start of a word that is said",
  (s, first) => (first("question").options[1] = "Claire a dorm"),
  /scene 7 \(question\): option "Claire a dorm" is not in what the voice says/);
refuses("a scene for both ideas that marks one",
  (s, first) => (first("both").show = "Je [lisais|imparfait] quand le téléphone a sonné."),
  /scene 6 \(both\): "show" must mark both ideas/);
refuses("labels in a scene: they come from the ideas", (s, first) => (first("both").bar = "passé composé"),
  /scene 6 \(both\): unknown field "bar"/);
refuses("a hook option with nothing marked", (s, first) => (first("hook").options[1] = "Le téléphone a sonné"),
  /scene 1 \(hook\): option "Le téléphone a sonné" marks no word/);

// A question with these two options, the first being right.
const asking = (a, b) => (s, first) =>
  Object.assign(first("question"), {
    context: undefined,
    lines: [`À toi. ${a} ou`, `${b} ?`],
    options: [a, b],
    answerLines: [`${a}.`],
  });

test("one option may start like the other", () => {
  assert.deepEqual(errorsAfter(asking("Il mangeait", "Il mange")), []);
  assert.deepEqual(errorsAfter(asking("Claire dort encore", "Claire dort")), []);
});

test("options may be long when what differs is short", () => {
  assert.deepEqual(errorsAfter(asking("Nous mangions au restaurant", "Nous avons mangé au restaurant")), []);
});

refuses("options that cannot be drawn big enough",
  asking("Nous mangions au restaurant", "Nous avons pris le petit déjeuner chez les voisins"),
  /scene 7 \(question\): "Nous avons pris .* chez les voisins" does not fit, even at 44 px/);
refuses("a sentence that cannot be drawn big enough",
  (s, first) => {
    const words = "Je lisais tranquillement dans le jardin ".repeat(13).trim();
    first("example").lines = [words];
    first("example").show = words.replace("lisais", "lis[ais]");
  },
  /scene 3 \(example\): "Je lisais .*" does not fit, even at 44 px/);

test("a question may have a context, in the words of the voice, or none", () => {
  for (const context of ["Quand Paul est arrivé\u2026", "quand Paul est arrivé...", undefined]) {
    assert.deepEqual(errorsAfter((s, first) => (first("question").context = context)), []);
  }
});

test("refuses a slug different from the file name", () => {
  assert.deepEqual(errorsAfter(() => {}, "autre"), [
    'autre: slug "passe-compose-imparfait" must equal the file name "autre"',
  ]);
});

test("refuses things that are not a script or a scene", () => {
  assert.match(checkScript(null, "x")[0], /^x: /);
  assert.match(errorsAfter((s) => (s.scenes[0] = "hook"))[0], /scene 1 /);
});

refuses("one idea only", (s) => s.ideas.pop(), /^passe-compose-imparfait: "ideas" must be two ideas/);
refuses("an idea without a label", (s) => delete s.ideas[0].label, /^passe-compose-imparfait: "ideas" must be two ideas/);
refuses("two ideas with the same name", (s) => (s.ideas[1].label = "imparfait"),
  /^passe-compose-imparfait: "ideas" must be two different ideas/);
refuses("an unknown sign", (s) => (s.ideas[1].sign = "star"),
  /^passe-compose-imparfait: "ideas" need a pair of signs: bar and point, in and out,/);
refuses("two signs that are not a pair", (s) => (s.ideas[1].sign = "out"),
  /^passe-compose-imparfait: "ideas" need a pair of signs/);
refuses("quotation marks in a spoken line", (s, first) => (first("outro").lines = ["Retrouve « la leçon » sur Lingaru."]),
  /scene 8 \(outro\): "lines" has quotation marks/);
refuses("a hook whose two forms are not joined in the voice",
  (s, first) => (first("hook").lines[0] = "Le téléphone sonnait. Le téléphone a sonné."),
  /scene 1 \(hook\): the voice must join the two options with "ou" or "et"/);
refuses("a hook that marks one idea twice",
  (s, first) => (first("hook").options[1] = "Le téléphone [a sonné|imparfait]"),
  /scene 1 \(hook\): the two options must mark one idea each/);
refuses("a hook option that marks both ideas",
  (s, first) => (first("hook").options[1] = "Le [téléphone|imparfait] [a sonné|passe-compose]"),
  /scene 1 \(hook\): the two options must mark one idea each/);
refuses("a rule that does not name its idea", (s, first) => (first("rule").idea = "passe-compose"),
  /scene 2 \(rule\): the voice must say "passé composé", the name on the screen/);
test("a plus sign in the name of an idea is not said", () => {
  const named = (line) => (s, first) => {
    s.ideas[0].label = "si + imparfait";
    first("rule").lines = [line];
  };
  const refused = (line) => errorsAfter(named(line)).some((error) => error.includes('must say "si + imparfait"'));
  assert.equal(refused("Si avec l'imparfait : tu imagines."), false);
  assert.equal(refused("L'imparfait : tu imagines."), true);
});
refuses("a dash in the name of an idea", (s) => (s.ideas[0].label = "imparfait \u2014 passé"), /"ideas" has a dash/);
refuses("an emoji in the name of an idea", (s) => (s.ideas[0].label = "imparfait \u{1F4DE}"), /"ideas" has an emoji/);
refuses("two names that would run into each other",
  (s, first) => {
    s.ideas[0].label = "plus-que-parfait";
    first("rule").lines = ["Le plus-que-parfait plante le décor."];
  },
  /scene 6 \(both\): the name "plus-que-parfait" has no room beside its sign: make it shorter/);
refuses("an answer with the wrong option when it only goes on after the right one",
  (s, first) => {
    asking("Claire dort", "Claire dort encore")(s, first);
    first("question").answerLines = ["Claire dort encore."];
  },
  /scene 7 \(question\): "answerLines" must say "Claire dort", the right option/);

// The pilot with one more scene, just before its outro.
const adding = (scene, change = () => {}) => (s) => {
  const added = structuredClone(scene);
  change(added);
  s.scenes.splice(7, 0, added);
};
const swap = {
  type: "swap",
  idea: "imparfait",
  lines: ["Je pense à mon examen.", "J'y pense."],
  from: "Je pense [à mon examen].",
  to: "J'[y] pense.",
  translation: "I am thinking about my exam. I am thinking about it.",
};
const mistake = {
  type: "mistake",
  idea: "imparfait",
  lines: ["On ne dit pas : si j'aurais le temps.", "On dit : si j'avais le temps."],
  wrong: "si j'aurais le temps",
  right: "si j'[avais] le temps",
};
const noted = {
  type: "both",
  lines: ["Je lisais quand il a sonné.", "Il n'a pas attendu."],
  show: "Je [lisais|imparfait] quand il [a sonné|passe-compose].",
  note: "Il n'a pas attendu.",
};

for (const scene of [swap, mistake, noted]) {
  test(`accepts a right ${scene.type}`, () => assert.deepEqual(errorsAfter(adding(scene)), []));
}

refuses("a swap that shows other words than it says", adding(swap, (s) => (s.to = "J'[en] pense.")),
  /scene 8 \(swap\): "to" reads "J'en pense." but the voice says "J'y pense."/);
refuses("a swap whose lines end elsewhere than its sentences",
  adding(swap, (s) => (s.lines = ["Je pense à", "mon examen. J'y pense."])),
  /scene 8 \(swap\): "from" reads "Je pense à mon examen\." but the voice says "Je pense à"/);
refuses("a swap that changes more than the marked words",
  adding(swap, (s) => {
    s.lines[1] = "J'y pensais.";
    s.to = "J'[y] pensais.";
  }),
  /scene 8 \(swap\): "from" and "to" must be the same outside their marks/);
test("a swap may elide the words around its marks", () => {
  const elided = adding(swap, (s) =>
    Object.assign(s, {
      lines: ["Je ne pense pas à ça.", "Je n'y pense pas."],
      from: "Je ne pense pas [à ça].",
      to: "Je n'[y] pense pas.",
    }),
  );
  assert.deepEqual(errorsAfter(elided), []);
});
refuses("a swap said in one line", adding(swap, (s) => (s.lines = [s.lines.join(" ")])),
  /scene 8 \(swap\): "lines" must be two: before and after/);
refuses("a swap with nothing to replace", adding(swap, (s) => (s.from = "Je pense à mon examen.")),
  /scene 8 \(swap\): "from" must mark one group of words/);
refuses("a swap with two replacements", adding(swap, (s) => (s.to = "[J']y [pense].")),
  /scene 8 \(swap\): "to" must mark one group of words/);
refuses("a mistake that is said like a model", adding(mistake, (s) => (s.lines[0] = "Si j'aurais le temps.")),
  /scene 8 \(mistake\): "lines" must be "On ne dit pas : si j'aurais le temps\." and "On dit : si j'avais le temps\."/);
refuses("a mistake said in one line", adding(mistake, (s) => (s.lines = [s.lines.join(" ")])),
  /scene 8 \(mistake\): "lines" must be "On ne dit pas/);
refuses("a mistake cut in another place",
  adding(mistake, (s) => (s.lines = ["On ne dit pas : si j'aurais", "le temps. On dit : si j'avais le temps."])),
  /scene 8 \(mistake\): "lines" must be "On ne dit pas/);
refuses("a mistake with a third line", adding(mistake, (s) => s.lines.push("Jamais de conditionnel.")),
  /scene 8 \(mistake\): "lines" must be "On ne dit pas/);
refuses("a mistake with a mark in the wrong sentence", adding(mistake, (s) => (s.wrong = "si j'[aurais] le temps")),
  /scene 8 \(mistake\): "wrong" has a mark/);
refuses("a mistake that is not one",
  adding(mistake, (s) => {
    s.wrong = "si j'avais le temps";
    s.lines[0] = "On ne dit pas : si j'avais le temps.";
  }),
  /scene 8 \(mistake\): "wrong" and "right" are the same/);
refuses("a note the voice does not say", adding(noted, (s) => (s.note = "Il a attendu.")),
  /scene 8 \(both\): the picture reads .* Il a attendu\." but the voice says/);

test("reports every error, not only the first", () => {
  const errors = errorsAfter((s, first) => {
    first("outro").extra = 1;
    first("question").answer = -1;
  });
  assert.equal(errors.length, 2);
});

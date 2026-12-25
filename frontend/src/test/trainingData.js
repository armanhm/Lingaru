// A writing training as the server sends it (made up, its shape is the API's).
export const HELP = {
  tips: [{ fr: "Relis la consigne.", en: "Read the task again." }],
  starters: [
    {
      use_fr: "À un proche",
      use_en: "To someone close",
      items: [{ fr: "Je t'écris pour te proposer", en: "I am writing to suggest" }],
    },
  ],
  phrases: [
    { use_fr: "Expliquer", use_en: "Explain", items: [{ fr: "Je suis désolé, mais", en: "I am sorry, but" }] },
  ],
};

export const TRAINING = {
  session_id: 12,
  section: "EE",
  kind: "training",
  exercises: [
    {
      id: 301,
      title: "Message à Lina",
      task_number: 1,
      word_min: 60,
      word_max: 120,
      prompt_fr: "Vous écrivez un message à votre amie Lina.",
      documents: [],
      help: HELP,
    },
  ],
  drafts: {},
};

// A lesson's title has no language of its own and the French course mixes
// French and English ones. Known to be French: the titles seed_topics_fr
// builds, one that is also the title of the lesson's reading text, and the
// quiz of a French note. Any other stays unmarked. A lesson in a topic's list
// has its title only: pass the topic with it.
export function isFrenchTitle({ title, topic, content, reading_texts: texts }) {
  const built = ["Vocabulaire", "Expressions clés", "Lecture"].map((kind) => `${kind} : ${topic?.name_fr}`);
  return built.includes(title) || content?.note_id != null || Boolean(texts?.some((text) => text.title === title));
}

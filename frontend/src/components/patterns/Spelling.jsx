import { Trans } from "react-i18next";

/*
 * "Good. With the accents: reçois.": the calm line under a typed answer that
 * is right but for its accents. `spelling` comes from the server with its
 * verdict, without a final stop. ExerciseFeedback and Today's SessionQuestion
 * both use it, so the learner reads the same line in a drill and on Today.
 */
export function Spelling({ spelling, lang }) {
  return (
    <Trans
      i18nKey="exercise.feedback.spelling"
      values={{ spelling }}
      components={{ w: <span lang={lang} className="font-semibold text-fg" /> }}
    />
  );
}

import { useTranslation } from "react-i18next";
import { SettingsGroup } from "../../components/patterns/settings";
import { SavePrefs, StepperRow } from "./PrefRows";

// Each mini game's options, one group per game; the titles are
// settings.games.groups.<key>, each row's label and hint
// settings.games.rows.<preference>.
const GAME_GROUPS = [
  {
    key: "wordScramble",
    rows: [
      { pref: "word_scramble_rounds", min: 3, max: 20, step: 1 },
      { pref: "word_scramble_timer", min: 10, max: 60, step: 5 },
    ],
  },
  {
    key: "matchPairs",
    rows: [
      { pref: "match_pairs_count", min: 4, max: 10, step: 1 },
      { pref: "match_pairs_preview", min: 1, max: 10, step: 1 },
    ],
  },
  { key: "genderSnap", rows: [{ pref: "gender_snap_rounds", min: 5, max: 20, step: 1 }] },
  { key: "missingLetter", rows: [{ pref: "missing_letter_rounds", min: 3, max: 20, step: 1 }] },
  {
    key: "speedRound",
    rows: [
      { pref: "speed_round_questions", min: 5, max: 30, step: 1 },
      { pref: "speed_round_timer", min: 15, max: 120, step: 5 },
    ],
  },
  { key: "listeningChallenge", rows: [{ pref: "listening_challenge_rounds", min: 3, max: 20, step: 1 }] },
];

// Games: the options of each mini game. `form` is usePrefsForm.
export default function GamesSection({ form }) {
  const { t } = useTranslation();

  return (
    <>
      {/* With the section's name on a phone; on a wide screen the list
          names the section and the first panel stands level with it,
          so the line is kept for screen readers there. */}
      <p className="m-0 mb-6 ml-1 text-body text-fg lg:sr-only">{t("settings.games.intro")}</p>
      {GAME_GROUPS.map((game) => (
        <SettingsGroup key={game.key} title={t(`settings.games.groups.${game.key}`)}>
          {game.rows.map((row) => (
            <StepperRow key={row.pref} form={form} section="games" {...row} />
          ))}
        </SettingsGroup>
      ))}
      <SavePrefs form={form} />
    </>
  );
}

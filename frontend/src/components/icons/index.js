/*
 * The app's own icon set (Cahier). Each export is a component; see
 * createIcon.jsx for its props and defs.js for the drawings. The calls are
 * marked pure so the build drops icons nothing imports.
 */
import { createIcon } from "./createIcon";
import * as d from "./defs";

/* Navigation */
export const HomeIcon = /* @__PURE__ */ createIcon("HomeIcon", d.home);
export const TodayIcon = /* @__PURE__ */ createIcon("TodayIcon", d.today);
export const NotesIcon = /* @__PURE__ */ createIcon("NotesIcon", d.notes);
export const TopicsIcon = /* @__PURE__ */ createIcon("TopicsIcon", d.topics);
export const DiscoverIcon = /* @__PURE__ */ createIcon("DiscoverIcon", d.discover);
export const NewsIcon = /* @__PURE__ */ createIcon("NewsIcon", d.news);
export const AssistantIcon = /* @__PURE__ */ createIcon("AssistantIcon", d.assistant);
export const AgentsIcon = /* @__PURE__ */ createIcon("AgentsIcon", d.agents);
export const DictionaryIcon = /* @__PURE__ */ createIcon("DictionaryIcon", d.dictionary);
export const OurNotesIcon = /* @__PURE__ */ createIcon("OurNotesIcon", d.ourNotes);
export const ProgressIcon = /* @__PURE__ */ createIcon("ProgressIcon", d.progress);
export const DictationIcon = /* @__PURE__ */ createIcon("DictationIcon", d.dictation);
export const PronunciationIcon = /* @__PURE__ */ createIcon("PronunciationIcon", d.pronunciation);
export const ConjugationIcon = /* @__PURE__ */ createIcon("ConjugationIcon", d.conjugation);
export const FlashcardsIcon = /* @__PURE__ */ createIcon("FlashcardsIcon", d.flashcards);
export const GamesIcon = /* @__PURE__ */ createIcon("GamesIcon", d.games);
export const GrammarIcon = /* @__PURE__ */ createIcon("GrammarIcon", d.grammar);
export const ExamIcon = /* @__PURE__ */ createIcon("ExamIcon", d.exam);
export const ReportIcon = /* @__PURE__ */ createIcon("ReportIcon", d.report);
export const VocabularyIcon = /* @__PURE__ */ createIcon("VocabularyIcon", d.vocabulary);
export const TextIcon = /* @__PURE__ */ createIcon("TextIcon", d.text);
export const VideoIcon = /* @__PURE__ */ createIcon("VideoIcon", d.video);
export const PracticeIcon = /* @__PURE__ */ createIcon("PracticeIcon", d.practice);
export const YouIcon = /* @__PURE__ */ createIcon("YouIcon", d.you);

/* Controls */
export const MenuIcon = /* @__PURE__ */ createIcon("MenuIcon", d.menu);
export const CloseIcon = /* @__PURE__ */ createIcon("CloseIcon", d.close);
export const ChevronDownIcon = /* @__PURE__ */ createIcon("ChevronDownIcon", d.chevronDown);
export const SearchIcon = /* @__PURE__ */ createIcon("SearchIcon", d.search);
export const PlusIcon = /* @__PURE__ */ createIcon("PlusIcon", d.plus);
export const SettingsIcon = /* @__PURE__ */ createIcon("SettingsIcon", d.settings);
export const LogOutIcon = /* @__PURE__ */ createIcon("LogOutIcon", d.logOut);
export const SidebarCollapseIcon = /* @__PURE__ */ createIcon("SidebarCollapseIcon", d.sidebarCollapse);
export const SidebarExpandIcon = /* @__PURE__ */ createIcon("SidebarExpandIcon", d.sidebarExpand);
export const SpinnerIcon = /* @__PURE__ */ createIcon("SpinnerIcon", d.spinner);
export const InboxIcon = /* @__PURE__ */ createIcon("InboxIcon", d.inbox);
export const PlayIcon = /* @__PURE__ */ createIcon("PlayIcon", d.play);

/* States */
export const CheckIcon = /* @__PURE__ */ createIcon("CheckIcon", d.check);
export const SuccessIcon = /* @__PURE__ */ createIcon("SuccessIcon", d.success);
export const ErrorIcon = /* @__PURE__ */ createIcon("ErrorIcon", d.error);
export const WarningIcon = /* @__PURE__ */ createIcon("WarningIcon", d.warning);
export const InfoIcon = /* @__PURE__ */ createIcon("InfoIcon", d.info);

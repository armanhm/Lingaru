import { lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import { SkyProvider } from "./contexts/SkyContext";
import SkyBackdrop from "./components/sky/SkyBackdrop";
import { ModeProvider } from "./contexts/ModeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import BadgeMoment from "./components/BadgeMoment";
import Layout from "./components/Layout";
import Surface from "./components/shell/Surface";
import ProtectedRoute from "./components/ProtectedRoute";
import ModeLanding from "./components/ModeLanding";
import Login from "./pages/Login";
import Register from "./pages/Register";
import NotFound from "./pages/NotFound";

const Today = lazy(() => import("./pages/Today"));
const TodaySession = lazy(() => import("./pages/TodaySession"));
const Review = lazy(() => import("./pages/Review"));
const Report = lazy(() => import("./pages/Report"));
const Topics = lazy(() => import("./pages/Topics"));
const TopicDetail = lazy(() => import("./pages/TopicDetail"));
const LessonDetail = lazy(() => import("./pages/LessonDetail"));
const Quiz = lazy(() => import("./pages/Quiz"));
const Dictation = lazy(() => import("./pages/Dictation"));
const Pronunciation = lazy(() => import("./pages/Pronunciation"));
const Assistant = lazy(() => import("./pages/Assistant"));
const Progress = lazy(() => import("./pages/Progress"));
const Discover = lazy(() => import("./pages/Discover"));
const News = lazy(() => import("./pages/News"));
const NewsArticle = lazy(() => import("./pages/NewsArticle"));
const Agents = lazy(() => import("./pages/Agents"));
const AgentRun = lazy(() => import("./pages/AgentRun"));
const SRSReview = lazy(() => import("./pages/SRSReview"));
const MistakeJournal = lazy(() => import("./pages/MistakeJournal"));
const ConjugationDrill = lazy(() => import("./pages/ConjugationDrill"));
const Documents = lazy(() => import("./pages/Documents"));
const Dictionary = lazy(() => import("./pages/dictionary"));
const OurNotes = lazy(() => import("./pages/OurNotes"));
const OurNotesDetail = lazy(() => import("./pages/OurNotesDetail"));
const OurNotesReview = lazy(() => import("./pages/OurNotesReview"));
const MyNotes = lazy(() => import("./pages/MyNotes"));
const MyNotesEdit = lazy(() => import("./pages/MyNotesEdit"));
const MyNotesPublic = lazy(() => import("./pages/MyNotesPublic"));
const Settings = lazy(() => import("./pages/Settings"));
const MiniGames = lazy(() => import("./pages/MiniGames"));
const WordScramble = lazy(() => import("./pages/WordScramble"));
const MatchPairs = lazy(() => import("./pages/MatchPairs"));
const GenderSnap = lazy(() => import("./pages/GenderSnap"));
const SpeedRound = lazy(() => import("./pages/SpeedRound"));
const MissingLetter = lazy(() => import("./pages/MissingLetter"));
const ListeningChallenge = lazy(() => import("./pages/ListeningChallenge"));
const RandomQuiz = lazy(() => import("./pages/RandomQuiz"));
const ExamPrepHub = lazy(() => import("./pages/ExamPrepHub"));
const ExamSection = lazy(() => import("./pages/ExamSection"));
const ExamExercise = lazy(() => import("./pages/ExamExercise"));
const ExamStart = lazy(() => import("./pages/ExamStart"));
const ExamSessionPage = lazy(() => import("./pages/ExamSessionPage"));
const ExamTraining = lazy(() => import("./pages/ExamTraining"));
const TrainingWriting = lazy(() => import("./pages/TrainingWriting"));
const GrammarHub = lazy(() => import("./pages/GrammarHub"));
const GrammarLibrary = lazy(() => import("./pages/GrammarLibrary"));
const GrammarTopic = lazy(() => import("./pages/GrammarTopic"));
const GrammarDrill = lazy(() => import("./pages/GrammarDrill"));
const PracticeHub = lazy(() => import("./pages/hubs/PracticeHub"));
const ReadHub = lazy(() => import("./pages/hubs/ReadHub"));
const AskHub = lazy(() => import("./pages/hubs/AskHub"));
const YouHub = lazy(() => import("./pages/hubs/YouHub"));

// `sky` pins the sky by hand (the UI kit's frames, see SkyProvider); the app
// itself never passes it.
export default function App({ sky = null }) {
  return (
    <AuthProvider>
    <SkyProvider override={sky}>
    <SkyBackdrop />
      <LanguageProvider>
      <ModeProvider>
      <ToastProvider>
      <BadgeMoment />
      <Routes>
        <Route path="/login" element={<Surface sky focus><Login /></Surface>} />
        <Route path="/register" element={<Surface sky focus><Register /></Surface>} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          {/* Each page declares where it sits (components/shell/Surface.jsx):
             every page here is on the sky (<Surface sky>); a plain <Surface>
             would put a page on the sheet, and none does. */}
          {/* The index leads to the learner's landing page (by mode); a new
             learner waits here, on the sky, while picking a mode. */}
          <Route index element={<Surface sky><ModeLanding /></Surface>} />
          {/* Today and the four hubs sit on the sky. */}
          <Route path="today" element={<Surface sky><Today /></Surface>} />
          {/* Today's session, one click from the first page. */}
          <Route path="today/session" element={<Surface sky><TodaySession /></Surface>} />
          {/* The old dashboard is gone: its stats live in Progress. */}
          <Route path="dashboard" element={<Navigate to="/today" replace />} />
          <Route path="practice" element={<Surface sky><PracticeHub /></Surface>} />
          <Route path="read" element={<Surface sky><ReadHub /></Surface>} />
          <Route path="ask" element={<Surface sky><AskHub /></Surface>} />
          <Route path="you" element={<Surface sky><YouHub /></Surface>} />
          {/* Today's review is an exercise on the sky in focus; the You
             pages, the grammar library and topics sit on the sky. */}
          <Route path="today/review" element={<Surface sky focus><Review /></Surface>} />
          <Route path="report" element={<Surface sky><Report /></Surface>} />
          <Route path="progress" element={<Surface sky><Progress /></Surface>} />
          <Route path="progress/mistakes" element={<Surface sky><MistakeJournal /></Surface>} />
          <Route path="my-notes" element={<Surface sky><MyNotes /></Surface>} />
          <Route path="my-notes/public/:id" element={<Surface sky><MyNotesPublic /></Surface>} />
          {/* The note editor (Settings rows and blocks): the same element at
             both addresses, so a new note moving to /my-notes/:id keeps the
             editor mounted (MyNotesEdit.jsx). */}
          <Route path="my-notes/new" element={<Surface sky><MyNotesEdit key="my-note-editor" /></Surface>} />
          <Route path="my-notes/:id" element={<Surface sky><MyNotesEdit key="my-note-editor" /></Surface>} />
          <Route path="grammar/library" element={<Surface sky><GrammarLibrary /></Surface>} />
          <Route path="grammar/topics/:slug" element={<Surface sky><GrammarTopic /></Surface>} />
          {/* The pattern pilots sit on the sky: the news
             article (Reading), Grammar (Library), the Assistant (Chat),
             which fills the height, with its own scrolling thread, and
             Settings. */}
          <Route path="news/:id" element={<Surface sky><NewsArticle /></Surface>} />
          {/* Read's pages on the Reading pattern, on the sky like the article:
             a lesson, an Our notes page and the dictionary. */}
          <Route path="lesson/:id" element={<Surface sky><LessonDetail /></Surface>} />
          <Route path="our-notes/:id" element={<Surface sky><OurNotesDetail /></Surface>} />
          <Route path="dictionary" element={<Surface sky><Dictionary /></Surface>} />
          {/* Read's pages on the Library pattern, on the sky: the news front
             page, Discover, Documents, Topics and a topic, and Our notes. */}
          <Route path="news" element={<Surface sky><News /></Surface>} />
          <Route path="discover" element={<Surface sky><Discover /></Surface>} />
          <Route path="documents" element={<Surface sky><Documents /></Surface>} />
          <Route path="topics" element={<Surface sky><Topics /></Surface>} />
          <Route path="topics/:id" element={<Surface sky><TopicDetail /></Surface>} />
          <Route path="our-notes" element={<Surface sky><OurNotes /></Surface>} />
          <Route path="grammar" element={<Surface sky><GrammarHub /></Surface>} />
          {/* Practice 2's pages: the mini-games hub, Exam prep and an exam
             section on the Library pattern, on the sky. */}
          <Route path="mini-games" element={<Surface sky><MiniGames /></Surface>} />
          <Route path="exam-prep" element={<Surface sky><ExamPrepHub /></Surface>} />
          <Route path="exam-prep/:section" element={<Surface sky><ExamSection /></Surface>} />
          <Route path="assistant" element={<Surface sky fill><Assistant /></Surface>} />
          {/* An agent's run, on the Chat pattern as the Assistant is. */}
          <Route path="agents/:slug" element={<Surface sky fill><AgentRun /></Surface>} />
          {/* Ask's Agents page on the Library pattern, on the sky. */}
          <Route path="agents" element={<Surface sky><Agents /></Surface>} />
          {/* Settings (the Settings pilot): /settings is the section list on a
             phone and the first section on wide screens; each section opens
             at /settings/<section>. */}
          <Route path="settings" element={<Surface sky><Settings /></Surface>} />
          <Route path="settings/:section" element={<Surface sky><Settings /></Surface>} />
          {/* Exercises sit on the sky in focus: the header and the menu step
             aside, and the page's own bar leads back. */}
          <Route path="practice/srs" element={<Surface sky focus><SRSReview /></Surface>} />
          {/* Read's exercise: reviewing Our notes, one note at a time. */}
          <Route path="our-notes/review" element={<Surface sky focus><OurNotesReview /></Surface>} />
          <Route path="our-notes/review/:id" element={<Surface sky focus><OurNotesReview /></Surface>} />
          <Route path="practice/quiz/random" element={<Surface sky focus><RandomQuiz /></Surface>} />
          <Route path="practice/quiz/:lessonId" element={<Surface sky focus><Quiz /></Surface>} />
          <Route path="practice/conjugation" element={<Surface sky focus><ConjugationDrill /></Surface>} />
          <Route path="practice/dictation" element={<Surface sky focus><Dictation /></Surface>} />
          <Route path="practice/pronunciation" element={<Surface sky focus><Pronunciation /></Surface>} />
          <Route path="grammar/drill/:sessionId" element={<Surface sky focus><GrammarDrill /></Surface>} />
          {/* Practice 2's mini-games on the Exercise pattern. */}
          <Route path="mini-games/word-scramble" element={<Surface sky focus><WordScramble /></Surface>} />
          <Route path="mini-games/missing-letter" element={<Surface sky focus><MissingLetter /></Surface>} />
          <Route path="mini-games/gender-snap" element={<Surface sky focus><GenderSnap /></Surface>} />
          <Route path="mini-games/speed-round" element={<Surface sky focus><SpeedRound /></Surface>} />
          <Route path="mini-games/match-pairs" element={<Surface sky focus><MatchPairs /></Surface>} />
          <Route path="mini-games/listening-challenge" element={<Surface sky focus><ListeningChallenge /></Surface>} />
          {/* Practice 2's exam exercise, one step at a time. */}
          <Route path="exam-prep/:section/:sessionId" element={<Surface sky focus><ExamExercise /></Surface>} />
          {/* Training: where it starts (on the Library pattern) and its writing page. */}
          <Route path="exam-prep/:section/training" element={<Surface sky><ExamTraining /></Surface>} />
          <Route path="exam-prep/EE/training/:sessionId" element={<Surface sky focus><TrainingWriting /></Surface>} />
          <Route path="exam-prep/:section/exam/start" element={<Surface sky focus><ExamStart /></Surface>} />
          {/* Exam mode: a timed test in its own plain frame, over the sky; in
             focus, so the header and the menu step aside. */}
          <Route path="exam-prep/:section/exam/:sessionId" element={<Surface sky focus><ExamSessionPage /></Surface>} />
        </Route>
        <Route path="*" element={<Surface sky><NotFound /></Surface>} />
      </Routes>
      </ToastProvider>
      </ModeProvider>
      </LanguageProvider>
    </SkyProvider>
    </AuthProvider>
  );
}

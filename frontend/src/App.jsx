import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import { SkyProvider } from "./contexts/SkyContext";
import SkyBackdrop from "./components/sky/SkyBackdrop";
import { ModeProvider } from "./contexts/ModeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import Layout from "./components/Layout";
import ColumnPage from "./components/ColumnPage";
import ProtectedRoute from "./components/ProtectedRoute";
import ModeLanding from "./components/ModeLanding";
import Login from "./pages/Login";
import Register from "./pages/Register";
import NotFound from "./pages/NotFound";

const Today = lazy(() => import("./pages/Today"));
const Review = lazy(() => import("./pages/Review"));
const Report = lazy(() => import("./pages/Report"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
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
const GrammarHub = lazy(() => import("./pages/GrammarHub"));
const GrammarLibrary = lazy(() => import("./pages/GrammarLibrary"));
const GrammarTopic = lazy(() => import("./pages/GrammarTopic"));
const GrammarDrill = lazy(() => import("./pages/GrammarDrill"));
const PracticeHub = lazy(() => import("./pages/hubs/PracticeHub"));
const ReadHub = lazy(() => import("./pages/hubs/ReadHub"));
const AskHub = lazy(() => import("./pages/hubs/AskHub"));
const YouHub = lazy(() => import("./pages/hubs/YouHub"));

// Dev-only component gallery: the import.meta.env.DEV guard is replaced by
// `false` in production builds, so the lazy chunk is never emitted.
const UiGallery = import.meta.env.DEV ? lazy(() => import("./pages/dev/UiGallery")) : null;

export default function App() {
  return (
    <AuthProvider>
    <SkyProvider>
    <SkyBackdrop />
      <LanguageProvider>
      <ModeProvider>
      <ToastProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        {UiGallery && (
          <Route
            path="/dev/ui"
            element={
              <Suspense fallback={null}>
                <UiGallery />
              </Suspense>
            }
          />
        )}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          {/* The index leads to the learner's landing page (by mode). */}
          <Route index element={<ModeLanding />} />
          {/* Today and the four hubs sit on the sky (shell/places.js, REDESIGNED). */}
          <Route path="today" element={<Today />} />
          <Route path="practice" element={<PracticeHub />} />
          <Route path="read" element={<ReadHub />} />
          <Route path="ask" element={<AskHub />} />
          <Route path="you" element={<YouHub />} />
          {/* Every other page sits on the glass sheet. Declared outside the
             column, these fill the sheet edge to edge; the Assistant has its
             own full-height region. */}
          <Route path="today/review" element={<Review />} />
          <Route path="report" element={<Report />} />
          <Route path="progress" element={<Progress />} />
          <Route path="topics/:id" element={<TopicDetail />} />
          <Route path="lesson/:id" element={<LessonDetail />} />
          <Route path="grammar/library" element={<GrammarLibrary />} />
          <Route path="grammar/topics/:slug" element={<GrammarTopic />} />
          <Route path="dictionary" element={<Dictionary />} />
          <Route path="news/:id" element={<NewsArticle />} />
          <Route path="assistant" element={<Assistant />} />
          {/* The rest keep the padded column inside the sheet. */}
          <Route element={<ColumnPage />}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="topics" element={<Topics />} />
            <Route path="practice/quiz/random" element={<RandomQuiz />} />
            <Route path="practice/quiz/:lessonId" element={<Quiz />} />
            <Route path="practice/dictation" element={<Dictation />} />
            <Route path="practice/pronunciation" element={<Pronunciation />} />
            <Route path="documents" element={<Documents />} />
            <Route path="discover" element={<Discover />} />
            <Route path="news" element={<News />} />
            <Route path="agents" element={<Agents />} />
            <Route path="agents/:slug" element={<AgentRun />} />
            <Route path="practice/srs" element={<SRSReview />} />
            <Route path="practice/conjugation" element={<ConjugationDrill />} />
            <Route path="progress/mistakes" element={<MistakeJournal />} />
            <Route path="our-notes" element={<OurNotes />} />
            <Route path="our-notes/review" element={<OurNotesReview />} />
            <Route path="our-notes/review/:id" element={<OurNotesReview />} />
            <Route path="our-notes/:id" element={<OurNotesDetail />} />
            <Route path="my-notes" element={<MyNotes />} />
            <Route path="my-notes/new" element={<MyNotesEdit key="my-note-editor" />} />
            <Route path="my-notes/public/:id" element={<MyNotesPublic />} />
            <Route path="my-notes/:id" element={<MyNotesEdit key="my-note-editor" />} />
            <Route path="mini-games" element={<MiniGames />} />
            <Route path="mini-games/word-scramble" element={<WordScramble />} />
            <Route path="mini-games/match-pairs" element={<MatchPairs />} />
            <Route path="mini-games/gender-snap" element={<GenderSnap />} />
            <Route path="mini-games/speed-round" element={<SpeedRound />} />
            <Route path="mini-games/missing-letter" element={<MissingLetter />} />
            <Route path="mini-games/listening-challenge" element={<ListeningChallenge />} />
            <Route path="exam-prep" element={<ExamPrepHub />} />
            <Route path="exam-prep/:section" element={<ExamSection />} />
            <Route path="exam-prep/:section/:sessionId" element={<ExamExercise />} />
            <Route path="grammar" element={<GrammarHub />} />
            <Route path="grammar/drill/:sessionId" element={<GrammarDrill />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      </ToastProvider>
      </ModeProvider>
      </LanguageProvider>
    </SkyProvider>
    </AuthProvider>
  );
}

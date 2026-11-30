import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ModeProvider } from "./contexts/ModeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import Layout from "./components/Layout";
import ColumnPage from "./components/ColumnPage";
import ProtectedRoute from "./components/ProtectedRoute";
import Dashboard from "./pages/Dashboard";
import ModeLanding from "./components/ModeLanding";
import Topics from "./pages/Topics";
import TopicDetail from "./pages/TopicDetail";
import LessonDetail from "./pages/LessonDetail";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Quiz from "./pages/Quiz";
import Dictation from "./pages/Dictation";
import Pronunciation from "./pages/Pronunciation";
import Assistant from "./pages/Assistant";
import Progress from "./pages/Progress";
import Discover from "./pages/Discover";
import News from "./pages/News";
import NewsArticle from "./pages/NewsArticle";
import Agents from "./pages/Agents";
import AgentRun from "./pages/AgentRun";
import SRSReview from "./pages/SRSReview";
import MistakeJournal from "./pages/MistakeJournal";
import ConjugationDrill from "./pages/ConjugationDrill";
import Documents from "./pages/Documents";
import Dictionary from "./pages/Dictionary";
import OurNotes from "./pages/OurNotes";
import OurNotesDetail from "./pages/OurNotesDetail";
import OurNotesReview from "./pages/OurNotesReview";
import MyNotes from "./pages/MyNotes";
import MyNotesEdit from "./pages/MyNotesEdit";
import MyNotesPublic from "./pages/MyNotesPublic";
import Settings from "./pages/Settings";
import MiniGames from "./pages/MiniGames";
import WordScramble from "./pages/WordScramble";
import MatchPairs from "./pages/MatchPairs";
import GenderSnap from "./pages/GenderSnap";
import SpeedRound from "./pages/SpeedRound";
import MissingLetter from "./pages/MissingLetter";
import ListeningChallenge from "./pages/ListeningChallenge";
import RandomQuiz from "./pages/RandomQuiz";
import ExamPrepHub from "./pages/ExamPrepHub";
import ExamSection from "./pages/ExamSection";
import ExamExercise from "./pages/ExamExercise";
import GrammarHub from "./pages/GrammarHub";
import GrammarLibrary from "./pages/GrammarLibrary";
import GrammarTopic from "./pages/GrammarTopic";
import GrammarDrill from "./pages/GrammarDrill";
import NotFound from "./pages/NotFound";

// Dev-only component gallery: the import.meta.env.DEV guard is replaced by
// `false` in production builds, so the lazy chunk is never emitted.
const UiGallery = import.meta.env.DEV ? lazy(() => import("./pages/dev/UiGallery")) : null;

export default function App() {
  return (
    <ThemeProvider>
    <AuthProvider>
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
          {/* Sheet pages: declared outside the column, they fill the content
             area edge to edge. The Assistant has its own full-height region. */}
          <Route path="progress" element={<Progress />} />
          <Route path="assistant" element={<Assistant />} />
          {/* Every other page keeps the centred column. */}
          <Route element={<ColumnPage />}>
            <Route index element={<ModeLanding />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="topics" element={<Topics />} />
            <Route path="topics/:id" element={<TopicDetail />} />
            <Route path="lesson/:id" element={<LessonDetail />} />
            <Route path="practice/quiz/random" element={<RandomQuiz />} />
            <Route path="practice/quiz/:lessonId" element={<Quiz />} />
            <Route path="practice/dictation" element={<Dictation />} />
            <Route path="practice/pronunciation" element={<Pronunciation />} />
            <Route path="documents" element={<Documents />} />
            <Route path="discover" element={<Discover />} />
            <Route path="news" element={<News />} />
            <Route path="news/:id" element={<NewsArticle />} />
            <Route path="agents" element={<Agents />} />
            <Route path="agents/:slug" element={<AgentRun />} />
            <Route path="practice/srs" element={<SRSReview />} />
            <Route path="practice/conjugation" element={<ConjugationDrill />} />
            <Route path="progress/mistakes" element={<MistakeJournal />} />
            <Route path="dictionary" element={<Dictionary />} />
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
            <Route path="grammar/library" element={<GrammarLibrary />} />
            <Route path="grammar/topics/:slug" element={<GrammarTopic />} />
            <Route path="grammar/drill/:sessionId" element={<GrammarDrill />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      </ToastProvider>
      </ModeProvider>
      </LanguageProvider>
    </AuthProvider>
    </ThemeProvider>
  );
}

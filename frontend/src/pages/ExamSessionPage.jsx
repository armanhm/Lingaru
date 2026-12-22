import { useParams } from "react-router-dom";
import ExamMode from "./ExamMode";
import ExamWriting from "./ExamWriting";

/*
 * An exam session's page (/exam-prep/:section/exam/:sessionId): the writing
 * test (EE) has its own; reading and listening share ExamMode.
 */
export default function ExamSessionPage() {
  const { section } = useParams();
  return section === "EE" ? <ExamWriting /> : <ExamMode />;
}

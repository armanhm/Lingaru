"""Which skill an exercise trains; shared by live recording and the backfill."""


def quiz_skill(question_type: str) -> str:
    return "listening" if question_type == "listen" else "structures"


def exam_skill(section: str) -> str:
    return {"CO": "listening", "CE": "reading", "EE": "writing", "EO": "speaking"}[section]

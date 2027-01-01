export const QUIZ_DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
export type QuizDifficulty = (typeof QUIZ_DIFFICULTIES)[number];

export type QuizQuestion = {
  question: string;
  code?: { text: string; language?: string };
  options: string[]; // always four, already shuffled
  correct: number; // index into options
  explanation: string;
  topic: string;
  difficulty: QuizDifficulty;
  skills: string[];
};

// Persisted, replaced in place: its id is the tool call id
export const QUIZ_PART_TYPE = "data-quiz";
export type QuizPartData = {
  job: { id: string; title: string; company: string };
  target: number; // 10, or 5 for a "5 more" set
  questions: QuizQuestion[];
};

// Written only by the browser, same id
export const QUIZ_PROGRESS_PART_TYPE = "data-quiz-progress";
export type QuizProgress = {
  rev: number; // goes up on every change; the higher one wins a merge
  phase: "question" | "feedback" | "results";
  round?: number[]; // Retry missed: question indexes. Absent: every question
  answers: { q: number; pick: number }[]; // this round, in order
  pick?: number; // chosen, not submitted
  total: number; // the total on screen
  missed: number[]; // wrong in any attempt, never removed
  unticked: number[]; // missed questions the user doesn't want to add
};

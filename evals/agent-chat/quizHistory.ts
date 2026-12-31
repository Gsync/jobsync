import type { UIMessage } from 'ai';
import { summarizeQuizzes } from '../../src/lib/quiz/modelSummary';
import type { AgentQuizResult } from '../../src/models/agent.model';
import {
  QUIZ_PART_TYPE, QUIZ_PROGRESS_PART_TYPE, type QuizPartData, type QuizProgress,
} from '../../src/models/quiz.model';

const CALL_ID = 'call_start_quiz_1';

const QUIZ: QuizPartData = {
  job: { id: 'job-eval-page-1', title: 'Senior Backend Engineer', company: 'Northwind Cloud' },
  target: 5,
  questions: [
    {
      question: 'In Go, what happens when a goroutine sends on an unbuffered channel and no other goroutine is receiving?',
      options: ['The value is dropped', 'The send blocks until another goroutine receives', 'The program panics at once', 'The value is queued'],
      correct: 1,
      explanation: 'An unbuffered channel has no storage, so a send completes only when a receiver takes the value.',
      topic: 'Go concurrency', difficulty: 'Medium', skills: ['Go'],
    },
    {
      question: 'What does a B-tree index mainly speed up in Postgres?',
      options: ['Equality and range lookups', 'Bulk inserts', 'Schema changes', 'Backups'],
      correct: 0,
      explanation: 'A B-tree keeps keys sorted, so equality and range lookups avoid scanning the whole table.',
      topic: 'Indexes', difficulty: 'Easy', skills: ['Postgres'],
    },
    {
      question: 'Under the READ COMMITTED isolation level in Postgres, what can a second identical SELECT in the same transaction return?',
      options: ['Always the same rows as the first', 'Uncommitted rows from other transactions', 'Rows committed by others since the first SELECT', 'An error'],
      correct: 2,
      explanation: 'Each statement takes a new snapshot, so it sees rows committed before that statement began.',
      topic: 'Transactions', difficulty: 'Hard', skills: ['Postgres'],
    },
    {
      question: 'Which HTTP method is defined as idempotent?',
      options: ['POST', 'PATCH', 'CONNECT', 'PUT'],
      correct: 3,
      explanation: 'Repeating the same PUT leaves the resource in the same state as sending it once.',
      topic: 'HTTP APIs', difficulty: 'Easy', skills: ['REST'],
    },
    {
      question: 'Why does a payment API accept an idempotency key?',
      options: ['To encrypt the request', 'So a retried request is not charged twice', 'To identify the user', 'To speed up the request'],
      correct: 1,
      explanation: 'The server stores the first result under the key and returns it for a retry.',
      topic: 'API design', difficulty: 'Medium', skills: ['REST'],
    },
  ],
};

const PROGRESS: QuizProgress = {
  rev: 11,
  phase: 'results',
  answers: [{ q: 0, pick: 3 }, { q: 1, pick: 0 }, { q: 2, pick: 0 }, { q: 3, pick: 3 }, { q: 4, pick: 1 }],
  total: 5,
  missed: [0, 2],
  unticked: [],
};

const OUTPUT: AgentQuizResult = {
  status: 'ok',
  jobTitle: QUIZ.job.title,
  company: QUIZ.job.company,
  questionCount: 5,
  requested: 5,
};

// Goes through the app's own summary, so the row tests what the model reads
export function quizResult(): unknown {
  const message: UIMessage = {
    id: 'a-quiz',
    role: 'assistant',
    parts: [
      { type: QUIZ_PART_TYPE, id: CALL_ID, data: QUIZ },
      { type: 'tool-start_quiz', toolCallId: CALL_ID, state: 'output-available', input: {}, output: OUTPUT },
      { type: QUIZ_PROGRESS_PART_TYPE, id: CALL_ID, data: PROGRESS },
    ],
  };
  const part = summarizeQuizzes([message])[0].parts[1];
  return 'output' in part ? part.output : undefined;
}

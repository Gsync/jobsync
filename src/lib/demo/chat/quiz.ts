import type { QuizQuestion } from "@/models/quiz.model";

// A URL, because every seed gives the demo's jobs new ids
export const DEMO_QUIZ_JOB_URL = "https://example.com/harborlight-freight/jobs/1001";

export const DEMO_QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    question: "In TypeScript, what must you do before calling a string method on a value typed `unknown`?",
    options: [
      "Nothing, because `unknown` allows any method call",
      "Mark the value as `readonly`",
      "Narrow it to `string`, for example with a `typeof` check",
      "Convert it with `JSON.parse`",
    ],
    correct: 2,
    explanation: "`unknown` accepts any value but allows almost no operations on it. A check such as `typeof value === \"string\"` narrows the type, so the compiler knows which methods exist. `any` would skip that check and hide mistakes.",
    topic: "Type safety",
    difficulty: "Easy",
    skills: ["TypeScript"],
  },
  {
    question: "Why is the array index a poor `key` for a React list whose items can be reordered?",
    options: [
      "React throws an error when a key is a number",
      "State can stay with the position instead of moving with its item",
      "Index keys make React skip every update to the list",
      "Keys must be unique across the whole page",
    ],
    correct: 1,
    explanation: "React uses the key to match an item with its earlier render. After a reorder the same index points at a different item, so typed text or other state shows up on the wrong row. A stable id from the data avoids this.",
    topic: "Lists and keys",
    difficulty: "Medium",
    skills: ["React"],
  },
  {
    question: "In React, a counter starts at 0 and its click handler calls `setCount(count + 1)` twice. What does it show after one click?",
    code: {
      language: "tsx",
      text: `function PalletCounter() {
  const [count, setCount] = useState(0);
  const addTwo = () => {
    setCount(count + 1);
    setCount(count + 1);
  };
  return <button onClick={addTwo}>{count}</button>;
}`,
    },
    options: ["0", "1", "2", "Nothing, because React throws an error"],
    correct: 1,
    explanation: "Both calls read the same `count` from the current render, so both set the state to 1. Passing a function, as in `setCount((c) => c + 1)`, uses the latest value each time and would give 2.",
    topic: "State updates",
    difficulty: "Medium",
    skills: ["React", "TypeScript"],
  },
  {
    question: "In a single Node.js process, what happens to other requests while one handler runs a long synchronous loop?",
    options: [
      "They wait until the loop ends",
      "They move to another CPU core automatically",
      "They are handled between the loop's iterations",
      "They fail at once with a 503 error",
    ],
    correct: 0,
    explanation: "Node.js runs JavaScript on one main thread, and the event loop can't pick up other work until the current function returns. Heavy work belongs in a worker thread, a separate process or a queue.",
    topic: "Event loop",
    difficulty: "Medium",
    skills: ["Node.js"],
  },
  {
    question: "Which SQL approach lists every carrier next to its shipments, including carriers with no shipments?",
    options: [
      "An `INNER JOIN` from carriers to shipments",
      "A `CROSS JOIN` of carriers and shipments",
      "A `UNION` of carriers and shipments",
      "A `LEFT JOIN` from carriers to shipments",
    ],
    correct: 3,
    explanation: "A `LEFT JOIN` keeps every row from the left table and fills the shipment columns with `NULL` when nothing matches. An `INNER JOIN` would drop the carriers that have no shipments.",
    topic: "Joins",
    difficulty: "Easy",
    skills: ["SQL"],
  },
  {
    question: "In PostgreSQL, which query is best served by a B-tree index on `(carrier_id, created_at)`?",
    options: [
      "The newest 20 shipments of one carrier",
      "All shipments created today, for any carrier",
      "Shipments whose reference contains a given word",
      "The number of shipments in each status",
    ],
    correct: 0,
    explanation: "The index is sorted by carrier first and by date within each carrier, so one carrier's newest rows sit together and need no extra sort. A filter on the date alone fits it badly, because those rows are spread across every carrier.",
    topic: "Indexes",
    difficulty: "Hard",
    skills: ["PostgreSQL", "SQL"],
  },
  {
    question: "In a relational database, how do you model shipments that hold many products when each product appears in many shipments?",
    options: [
      "A comma-separated list of product ids on each shipment",
      "A `product_id` column on the shipments table",
      "A join table with one row for each product in a shipment",
      "A separate shipments table for each product",
    ],
    correct: 2,
    explanation: "A join table handles a many-to-many relationship, keeps foreign keys valid and has room for details such as the quantity. A list in one column can't use foreign keys and is slow to search.",
    topic: "Data modelling",
    difficulty: "Medium",
    skills: ["Database design", "SQL"],
  },
  {
    question: "How can a REST API let clients safely retry a `POST` that creates a shipment after a network timeout?",
    options: [
      "Return `200` instead of `201` for every new shipment",
      "Raise the server's request timeout",
      "Ask clients to send the same request as a `GET`",
      "Accept an idempotency key and return the first result when it repeats",
    ],
    correct: 3,
    explanation: "After a timeout the client can't tell whether the shipment was created. With an idempotency key the server recognizes the repeat and returns the saved result, so a retry never creates a second shipment.",
    topic: "API design",
    difficulty: "Hard",
    skills: ["API design", "REST"],
  },
  {
    question: "What is the main reason to run some tests against a real database instead of a mock?",
    options: [
      "They catch mistakes in the queries and constraints themselves",
      "They run faster than tests that use mocks",
      "They make unit tests unnecessary",
      "They never need their data cleaned up",
    ],
    correct: 0,
    explanation: "A mock returns whatever the test tells it to, so a wrong join or a missing constraint still passes. Real database tests are slower and need cleanup, so most teams keep them for the code that talks to the database.",
    topic: "Integration tests",
    difficulty: "Medium",
    skills: ["Testing", "SQL"],
  },
  {
    question: "In Kafka, how do you make sure the events of one shipment are read in the order they were sent?",
    options: [
      "Put each type of event in its own topic",
      "Use the shipment id as the message key",
      "Add more consumers to the consumer group",
      "Raise the topic's replication factor",
    ],
    correct: 1,
    explanation: "Kafka keeps order only within a partition, and messages with the same key go to the same partition. Replication protects against losing a broker and has no effect on order.",
    topic: "Event streaming",
    difficulty: "Hard",
    skills: ["Kafka", "System design"],
  },
];

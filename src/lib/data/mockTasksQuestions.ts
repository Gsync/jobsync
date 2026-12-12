export const mockTasks = [
  { title: "Update resume with latest project", status: "in-progress", priority: 3, percentComplete: 40, dueInDays: 3 },
  { title: "Follow up with recruiter", status: "needs-attention", priority: 1, percentComplete: 0, dueInDays: -1 },
  { title: "Finish take-home assignment", status: "in-progress", priority: 2, percentComplete: 70, dueInDays: 2 },
  { title: "Research target companies", status: "in-progress", priority: 5, percentComplete: 20, dueInDays: 7 },
  { title: "Practice system design questions", status: "in-progress", priority: 4, percentComplete: 55, dueInDays: 10 },
  { title: "Send thank-you notes", status: "complete", priority: 4, percentComplete: 100, dueInDays: -3 },
  { title: "Refresh LinkedIn profile", status: "complete", priority: 6, percentComplete: 100, dueInDays: -7 },
  { title: "Negotiate offer terms", status: "needs-attention", priority: 1, percentComplete: 10, dueInDays: 1 },
  { title: "Apply to remote frontend roles", status: "in-progress", priority: 2, percentComplete: 30, dueInDays: 5 },
  { title: "Prepare portfolio walkthrough", status: "in-progress", priority: 3, percentComplete: 60, dueInDays: 4 },
  { title: "Reach out to former colleague for referral", status: "cancelled", priority: 7, percentComplete: 0, dueInDays: -5 },
  { title: "Review salary benchmarks", status: "complete", priority: 5, percentComplete: 100, dueInDays: -2 },
];

export const mockQuestions = [
  { question: "Tell me about yourself.", answer: "A two-minute pitch: current role, key wins, why this role next." },
  { question: "What is your greatest weakness?", answer: "Pick a real one, show what you do to manage it." },
  { question: "Describe a conflict with a teammate and how you resolved it.", answer: "Use STAR: situation, task, action, result. Focus on listening." },
  { question: "Why do you want to leave your current job?", answer: "Frame it around growth and scope, never complaints." },
  { question: "How do you prioritise competing deadlines?", answer: "Impact versus effort, communicate trade-offs early." },
  { question: "Explain the difference between server and client components.", answer: "Server components render on the server and ship no JS; client components hydrate and handle interactivity." },
  { question: "How would you design a URL shortener?", answer: "Hash or counter-based ids, a key-value store, caching on reads, rate limiting." },
  { question: "What is your expected salary range?", answer: "Give a researched range and stay flexible on total compensation." },
  { question: "Tell me about a project you are proud of.", answer: "Pick one with measurable impact and a clear personal contribution." },
  { question: "How do you handle receiving critical feedback?", answer: "Ask clarifying questions, act on it, follow up." },
];

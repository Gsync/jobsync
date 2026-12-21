import type { z } from "zod";
import type { AgentAddJobPasteTurnSchema, AgentAddQuestionInput } from "@/models/agent.schema";

export const SAMPLE_POSTING = `Senior Web Developer
Larkspur Transit Software (Calgary, AB, hybrid)

About us
Larkspur builds trip planning and rider information tools for small and mid-sized transit agencies. Forty people work here, and our software helps riders in 60 towns catch the right bus.

About the role
You will join a team of five that owns the rider web app and the API behind it. You will work with a designer and a product manager from the first sketch to the release, and you will see how riders use what you build.

What you will do
- Build features in TypeScript, React and Node.js
- Design and maintain REST endpoints backed by PostgreSQL
- Keep the app fast on older phones and slow connections
- Make every page work with a keyboard and a screen reader
- Review code and help two junior developers grow

What we are looking for
- Five or more years building web applications
- Strong TypeScript and React skills
- Experience designing database tables and writing SQL
- Care for accessibility and automated tests
- Clear writing, because we share decisions in documents

Nice to have
- Work with maps, schedules or other live data
- Docker and a cloud provider such as AWS

What we offer
- $118,000 to $138,000 CAD a year
- Four weeks of vacation and a health plan
- Two days a week in our Calgary office, the rest at home`;

// No jobDescription: the card shows the pasted posting, as in a real paste turn
export const SAMPLE_JOB_INPUT: z.input<typeof AgentAddJobPasteTurnSchema> = {
  company: "Larkspur Transit Software",
  jobTitle: "Senior Web Developer",
  location: "Calgary, AB",
  source: "Company Career page",
  jobType: "Full-time",
  workplaceType: "Hybrid",
  salaryRange: "$118,000 to $138,000 CAD",
  tags: ["TypeScript", "React", "Node.js", "PostgreSQL", "Accessibility"],
};

export const SAMPLE_QUESTION: AgentAddQuestionInput["questions"][number] = {
  question: "How would you show live bus arrivals to thousands of riders at once?",
  tags: ["System design", "Caching"],
};

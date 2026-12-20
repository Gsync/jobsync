export const JOB_SOURCES = [
  { label: "Indeed", value: "indeed" },
  { label: "Linkedin", value: "linkedin" },
  { label: "Monster", value: "monster" },
  { label: "Glassdoor", value: "glassdoor" },
  { label: "Company Career page", value: "careerpage" },
  { label: "Google", value: "google" },
  { label: "ZipRecruiter", value: "ziprecruiter" },
  { label: "Job Street", value: "jobstreet" },
  { label: "Other", value: "other" },
] as const;

// Seeded per user at signup and backfilled by the contacts migration. `value`
// must equal canonicalizeEntityValue(label) or the creatable role picker will
// mint a duplicate instead of matching the seeded row.
export const CONTACT_ROLES = [
  { label: "Recruiter", value: "recruiter" },
  { label: "Hiring Manager", value: "hiring manager" },
  { label: "Interviewer", value: "interviewer" },
  { label: "Referrer", value: "referrer" },
  { label: "Reference", value: "reference" },
] as const;

export const JOB_STATUSES = [
  { label: "New", value: "new" },
  { label: "Draft", value: "draft" },
  { label: "Applied", value: "applied" },
  { label: "Interview", value: "interview" },
  { label: "Offer", value: "offer" },
  { label: "Offer Accepted", value: "offer-accepted" },
  { label: "Offer Declined", value: "offer-declined" },
  { label: "Rejected", value: "rejected" },
  { label: "Expired", value: "expired" },
  { label: "Archived", value: "archived" },
  { label: "Withdrawn", value: "withdrawn" },
] as const;

// Seeded per user at signup and backfilled by the stages migration. `value`
// must equal canonicalizeEntityValue(label): the status -> stage-type reverse
// lookup keys on the status LABEL's canonical form, not on status.value, so
// "Offer Accepted" cannot mint a second type beside "offer-accepted".
export const JOB_STAGES = [
  { label: "New", value: "new", status: "new", sortOrder: 0 },
  { label: "Draft", value: "draft", status: "draft", sortOrder: 1 },
  { label: "Applied", value: "applied", status: "applied", sortOrder: 2 },
  { label: "Interview", value: "interview", status: "interview", sortOrder: 3 },
  { label: "1st Screening Interview", value: "1st screening interview", status: "interview", sortOrder: 4 },
  { label: "2nd Technical Interview", value: "2nd technical interview", status: "interview", sortOrder: 5 },
  { label: "Final / Onsite Interview", value: "final / onsite interview", status: "interview", sortOrder: 6 },
  { label: "Offer", value: "offer", status: "offer", sortOrder: 7 },
  { label: "Offer Accepted", value: "offer accepted", status: "offer-accepted", sortOrder: 8 },
  { label: "Offer Declined", value: "offer declined", status: "offer-declined", sortOrder: 9 },
  { label: "Rejected", value: "rejected", status: "rejected", sortOrder: 10 },
  { label: "Expired", value: "expired", status: "expired", sortOrder: 11 },
  { label: "Archived", value: "archived", status: "archived", sortOrder: 12 },
  { label: "Withdrawn", value: "withdrawn", status: "withdrawn", sortOrder: 13 },
] as const;

import MarkdownIt from "markdown-it";
import prisma from "@/lib/db";
import { APP_CONSTANTS } from "@/lib/constants";
import { buildCoverLetterTitle } from "@/lib/coverLetterTitle";

// html:false escapes raw HTML in the model output before it is ever stored,
// so the saved document is the same shape a hand-written letter produces.
const md = new MarkdownIt({ html: false, linkify: false, breaks: true });

export type CoverLetterSaveErrorCode = "too_short" | "job_not_found" | "no_profile";

export class CoverLetterSaveError extends Error {
  constructor(
    public readonly code: CoverLetterSaveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CoverLetterSaveError";
  }
}

export type SavedCoverLetter = {
  id: string;
  title: string;
  previousCoverLetter: { id: string; title: string } | null;
};

export const saveCoverLetterForJob = async (input: {
  userId: string;
  jobId: string;
  markdown: string;
}): Promise<SavedCoverLetter> => {
  const { userId, jobId, markdown } = input;

  if (
    !markdown ||
    markdown.trim().length < APP_CONSTANTS.MIN_COVER_LETTER_CHARS
  ) {
    throw new CoverLetterSaveError(
      "too_short",
      "Generated cover letter was too short to save.",
    );
  }

  const job = await prisma.job.findUnique({
    where: { id: jobId, userId },
    include: {
      JobTitle: true,
      Company: true,
      CoverLetter: { select: { id: true, title: true } },
    },
  });

  if (!job) {
    throw new CoverLetterSaveError("job_not_found", "Job not found");
  }

  const profile = await prisma.profile.findFirst({
    where: { userId },
  });

  if (!profile) {
    throw new CoverLetterSaveError(
      "no_profile",
      "No profile found for this user.",
    );
  }

  const existing = await prisma.coverLetter.findMany({
    where: { profile: { userId } },
    select: { title: true },
  });

  const title = buildCoverLetterTitle(
    job.JobTitle?.label ?? "Cover Letter",
    job.Company?.label ?? "",
    existing.map((letter) => letter.title),
  );

  const content = md.render(markdown);

  const created = await prisma.$transaction(async (tx) => {
    const letter = await tx.coverLetter.create({
      data: { profileId: profile.id, title, content },
    });

    await tx.job.update({
      where: { id: jobId, userId },
      data: { coverLetterId: letter.id },
    });

    return letter;
  });

  return {
    id: created.id,
    title: created.title,
    previousCoverLetter: job.CoverLetter
      ? { id: job.CoverLetter.id, title: job.CoverLetter.title }
      : null,
  };
};

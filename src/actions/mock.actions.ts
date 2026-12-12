"use server";
import { buildLlmMatchData } from "@/lib/ai/jobMatch/matchResult";
import prisma from "@/lib/db";
import { handleError } from "@/lib/utils";
import { requireUser } from "./shared";
import { initialTimelineForNewJob } from "@/lib/jobs/timeline";
import { generateMockActivities } from "@/lib/mock.utils";
import {
  mockActivityTypes,
  MOCK_DATA_IDENTIFIER,
} from "@/lib/data/mockActivities";
import {
  mockCompanies,
  mockLocations,
  mockJobTitles,
  mockResumePeople,
  mockSkillTags,
  MOCK_VALUE_PREFIX,
} from "@/lib/data/mockProfileData";
import { subYears, subDays } from "date-fns";
import { getRandomInt } from "@/lib/mock.utils";
import {
  mockJobDescriptions,
  mockJobTypes,
  mockMatchTiers,
  STATUS_WEIGHTS,
} from "@/lib/data/mockJobsData";
import { mockTasks, mockQuestions } from "@/lib/data/mockTasksQuestions";
import { SALARY_RANGES } from "@/lib/data/salaryRangeData";
import { wipe, type Tx } from "@/lib/backup/import";
import { MODEL_SPECS } from "@/lib/backup/ordering";
import { removeResumeFile } from "@/lib/resumeFiles";
import { CONTACT_ROLES, JOB_SOURCES, JOB_STAGES } from "@/lib/constants";

async function ensureMockActivityTypes(userId: string) {
  const values = mockActivityTypes.map((t) => t.value);
  const existing = await prisma.activityType.findMany({
    where: { value: { in: values }, createdBy: userId },
  });
  const existingValues = new Set(existing.map((t) => t.value));
  const typesToCreate = mockActivityTypes.filter(
    (t) => !existingValues.has(t.value),
  );

  if (typesToCreate.length > 0) {
    await prisma.activityType.createMany({
      data: typesToCreate.map((t) => ({
        label: t.label,
        value: t.value,
        createdBy: userId,
      })),
    });
  }

  return prisma.activityType.findMany({
    where: { value: { in: values }, createdBy: userId },
  });
}

export const generateMockActivitiesAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    // Check if dev mode is enabled
    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data generation is only available in development mode",
      );
    }

    const activityTypes = await ensureMockActivityTypes(user.id);

    // Generate mock activities
    const mockActivities = generateMockActivities(user.id, 10, 25);

    // Create a map of activity type values to IDs
    const typeMap = new Map(activityTypes.map((t) => [t.value, t.id]));

    // Create activities in the database
    const createdActivities = await Promise.all(
      mockActivities.map((activity) => {
        const typeValue = activity.activityType as string;
        const typeId = typeMap.get(typeValue);

        if (!typeId) {
          throw new Error(`Activity type not found for ${typeValue}`);
        }

        return prisma.activity.create({
          data: {
            activityName: activity.activityName,
            activityTypeId: typeId,
            userId: user.id,
            startTime: activity.startTime,
            endTime: activity.endTime,
            duration: activity.duration,
            description: activity.description,
          },
        });
      }),
    );

    return {
      success: true,
      message: `Generated ${createdActivities.length} mock activities`,
      data: createdActivities,
    };
  } catch (error) {
    const msg = "Failed to generate mock activities";
    return handleError(error, msg);
  }
};

export const clearMockActivitiesAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    // Check if dev mode is enabled
    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data clearing is only available in development mode",
      );
    }

    // Find and delete only mock activities (those with [MOCK_DATA] in description)
    const mockActivities = await prisma.activity.findMany({
      where: {
        userId: user.id,
        description: {
          contains: MOCK_DATA_IDENTIFIER,
        },
      },
    });

    // Delete the activities
    const deleteResult = await prisma.activity.deleteMany({
      where: {
        id: {
          in: mockActivities.map((a) => a.id),
        },
      },
    });

    return {
      success: true,
      message: `Deleted ${deleteResult.count} mock activities`,
      deletedCount: deleteResult.count,
    };
  } catch (error) {
    const msg = "Failed to clear mock activities";
    return handleError(error, msg);
  }
};

export const generateMockProfileDataAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data generation is only available in development mode",
      );
    }

    // 1. Upsert companies
    await Promise.all(
      mockCompanies.map((c) =>
        prisma.company.upsert({
          where: { value_createdBy: { value: c.value, createdBy: user.id } },
          update: {},
          create: { label: c.label, value: c.value, createdBy: user.id },
        }),
      ),
    );

    const companies = await prisma.company.findMany({
      where: {
        value: { in: mockCompanies.map((c) => c.value) },
        createdBy: user.id,
      },
    });
    const companyMap = new Map(companies.map((c) => [c.value, c.id]));

    // 2. Upsert locations
    await Promise.all(
      mockLocations.map((l) =>
        prisma.location.upsert({
          where: { value_createdBy: { value: l.value, createdBy: user.id } },
          update: {},
          create: {
            label: l.label,
            value: l.value,
            stateProv: l.stateProv,
            country: l.country,
            createdBy: user.id,
          },
        }),
      ),
    );

    const locations = await prisma.location.findMany({
      where: {
        value: { in: mockLocations.map((l) => l.value) },
        createdBy: user.id,
      },
    });
    const locationMap = new Map(locations.map((l) => [l.value, l.id]));

    // 3. Upsert job titles
    await Promise.all(
      mockJobTitles.map((jt) =>
        prisma.jobTitle.upsert({
          where: { value_createdBy: { value: jt.value, createdBy: user.id } },
          update: {},
          create: { label: jt.label, value: jt.value, createdBy: user.id },
        }),
      ),
    );

    const jobTitles = await prisma.jobTitle.findMany({
      where: {
        value: { in: mockJobTitles.map((jt) => jt.value) },
        createdBy: user.id,
      },
    });
    const jobTitleMap = new Map(jobTitles.map((jt) => [jt.value, jt.id]));

    // 4. Find or create profile for the user
    let profile = await prisma.profile.findFirst({
      where: { userId: user.id },
    });
    if (!profile) {
      profile = await prisma.profile.create({ data: { userId: user.id } });
    }

    // 5. Create resumes, skipping any that already exist
    let created = 0;
    let skipped = 0;

    for (const person of mockResumePeople) {
      const existing = await prisma.resume.findFirst({
        where: { profileId: profile.id, title: person.resumeTitle },
      });
      if (existing) {
        skipped++;
        continue;
      }

      const resume = await prisma.resume.create({
        data: { profileId: profile.id, title: person.resumeTitle },
      });

      // Contact info
      await prisma.contactInfo.create({
        data: {
          resumeId: resume.id,
          firstName: person.firstName,
          lastName: person.lastName,
          headline: person.headline,
          email: person.email,
          phone: person.phone,
          address: person.address,
        },
      });

      // Summary section
      const summary = await prisma.summary.create({
        data: { content: person.summary },
      });
      await prisma.resumeSection.create({
        data: {
          resumeId: resume.id,
          sectionTitle: "Summary",
          sectionType: "summary",
          summaryId: summary.id,
        },
      });

      // Work experience section
      const workSection = await prisma.resumeSection.create({
        data: {
          resumeId: resume.id,
          sectionTitle: "Work Experience",
          sectionType: "experience",
        },
      });

      for (const entry of person.workHistory) {
        const companyId = companyMap.get(entry.company)!;
        const jobTitleId = jobTitleMap.get(entry.jobTitleValue)!;
        const locationId = locationMap.get(entry.location)!;
        const startDate = subYears(new Date(), entry.startYearsAgo);
        const endDate =
          entry.endYearsAgo === null
            ? null
            : subYears(new Date(), entry.endYearsAgo);

        await prisma.workExperience.create({
          data: {
            companyId,
            jobTitleId,
            locationId,
            startDate,
            endDate,
            description: entry.description,
            resumeSectionId: workSection.id,
          },
        });
      }

      // Education section
      const educationSection = await prisma.resumeSection.create({
        data: {
          resumeId: resume.id,
          sectionTitle: "Education",
          sectionType: "education",
        },
      });

      await prisma.education.create({
        data: {
          institution: person.education.institution,
          degree: person.education.degree,
          fieldOfStudy: person.education.fieldOfStudy,
          startDate: new Date(`${person.education.startYear}-09-01`),
          endDate: new Date(`${person.education.endYear}-05-01`),
          locationId: locationMap.get(person.education.location)!,
          resumeSectionId: educationSection.id,
        },
      });

      created++;
    }

    return {
      success: true,
      message: `Generated ${created} resumes (${skipped} already existed). Created ${mockCompanies.length} companies, ${mockLocations.length} locations, ${mockJobTitles.length} job titles.`,
    };
  } catch (error) {
    return handleError(error, "Failed to generate mock profile data");
  }
};

export const clearMockProfileDataAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data clearing is only available in development mode",
      );
    }

    // Find mock resumes belonging to the user
    const mockResumes = await prisma.resume.findMany({
      where: {
        title: { contains: "[MOCK_DATA]" },
        profile: { userId: user.id },
      },
      include: {
        ResumeSections: { select: { id: true, summaryId: true } },
      },
    });

    const resumeIds = mockResumes.map((r) => r.id);
    const sectionIds = mockResumes.flatMap((r) =>
      r.ResumeSections.map((s) => s.id),
    );
    const summaryIds = mockResumes
      .flatMap((r) => r.ResumeSections)
      .filter((s) => s.summaryId)
      .map((s) => s.summaryId!);

    // Delete child records first to satisfy FK constraints
    await prisma.workExperience.deleteMany({
      where: { resumeSectionId: { in: sectionIds } },
    });
    await prisma.education.deleteMany({
      where: { resumeSectionId: { in: sectionIds } },
    });
    await prisma.licenseOrCertification.deleteMany({
      where: { resumeSectionId: { in: sectionIds } },
    });
    await prisma.otherSection.deleteMany({
      where: { resumeSectionId: { in: sectionIds } },
    });
    await prisma.resumeSection.deleteMany({
      where: { id: { in: sectionIds } },
    });
    if (summaryIds.length > 0) {
      await prisma.summary.deleteMany({ where: { id: { in: summaryIds } } });
    }
    await prisma.contactInfo.deleteMany({
      where: { resumeId: { in: resumeIds } },
    });
    await prisma.resume.deleteMany({ where: { id: { in: resumeIds } } });

    // Remove mock companies, locations, job titles (best-effort)
    await prisma.tag.deleteMany({
      where: { value: { startsWith: MOCK_VALUE_PREFIX }, createdBy: user.id },
    });
    const [deletedCompanies, deletedLocations, deletedJobTitles] =
      await Promise.allSettled([
        prisma.company.deleteMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
        prisma.location.deleteMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
        prisma.jobTitle.deleteMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
      ]);

    const companiesCount =
      deletedCompanies.status === "fulfilled"
        ? deletedCompanies.value.count
        : 0;
    const locationsCount =
      deletedLocations.status === "fulfilled"
        ? deletedLocations.value.count
        : 0;
    const titlesCount =
      deletedJobTitles.status === "fulfilled"
        ? deletedJobTitles.value.count
        : 0;

    return {
      success: true,
      message: `Deleted ${resumeIds.length} resumes, ${companiesCount} companies, ${locationsCount} locations, ${titlesCount} job titles.`,
    };
  } catch (error) {
    return handleError(error, "Failed to clear mock profile data");
  }
};

async function ensureMockSkillTags(userId: string) {
  await Promise.all(
    mockSkillTags.map((t) =>
      prisma.tag.upsert({
        where: { value_createdBy: { value: t.value, createdBy: userId } },
        update: {},
        create: { label: t.label, value: t.value, createdBy: userId },
      }),
    ),
  );
  return prisma.tag.findMany({
    where: {
      value: { in: mockSkillTags.map((t) => t.value) },
      createdBy: userId,
    },
    orderBy: { id: "asc" },
  });
}

function pickTagIds(tags: { id: string }[]) {
  const count = getRandomInt(1, 3);
  const shuffled = [...tags].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count).map((t) => ({ id: t.id }));
}

function pickWeightedStatus(statusMap: Map<string, string>): string {
  const roll = Math.random() * 100;
  let cumulative = 0;
  for (const { value, weight } of STATUS_WEIGHTS) {
    cumulative += weight;
    if (roll < cumulative) {
      const id = statusMap.get(value);
      if (id) return id;
    }
  }
  return statusMap.values().next().value!;
}

export const generateMockJobsAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data generation is only available in development mode",
      );
    }

    // Check for mock profile data
    const mockCompanyCount = await prisma.company.count({
      where: { value: { startsWith: MOCK_VALUE_PREFIX }, createdBy: user.id },
    });
    if (mockCompanyCount === 0) {
      return {
        success: false,
        message:
          "Please generate mock profile data first (companies, locations, job titles, and resumes are required).",
      };
    }

    // Fetch mock reference data
    const [companies, locations, jobTitles, statuses, resumes, jobSources] =
      await Promise.all([
        prisma.company.findMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
        prisma.location.findMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
        prisma.jobTitle.findMany({
          where: {
            value: { startsWith: MOCK_VALUE_PREFIX },
            createdBy: user.id,
          },
        }),
        prisma.jobStatus.findMany(),
        prisma.resume.findMany({
          where: {
            title: { contains: "[MOCK_DATA]" },
            profile: { userId: user.id },
          },
        }),
        prisma.jobSource.findMany({
          where: { createdBy: user.id },
        }),
      ]);

    if (statuses.length === 0) {
      return { success: false, message: "No job statuses found in database." };
    }

    if (jobSources.length === 0) {
      return { success: false, message: "No job sources found. Please add at least one job source first." };
    }

    const skillTags = await ensureMockSkillTags(user.id);
    const statusMap = new Map(statuses.map((s) => [s.value, s.id]));
    const totalJobs = getRandomInt(30, 40);
    const now = new Date();
    const mockWorkplaceTypes = ["REMOTE", "HYBRID", "ONSITE", null];

    const jobsData = Array.from({ length: totalJobs }, () => {
      const company = companies[getRandomInt(0, companies.length - 1)];
      const jobTitle = jobTitles[getRandomInt(0, jobTitles.length - 1)];
      const location = locations[getRandomInt(0, locations.length - 1)];
      const jobSource = jobSources[getRandomInt(0, jobSources.length - 1)];
      const statusId = pickWeightedStatus(statusMap);
      const statusValue =
        statuses.find((s) => s.id === statusId)?.value ?? "draft";

      const daysAgo = getRandomInt(0, 30);
      const createdAt = subDays(now, daysAgo);

      const isApplied = ["applied", "interview", "offer", "rejected"].includes(
        statusValue,
      );
      const appliedDate = isApplied
        ? subDays(now, Math.max(0, daysAgo - getRandomInt(0, 2)))
        : null;

      const description =
        mockJobDescriptions[getRandomInt(0, mockJobDescriptions.length - 1)];
      const salaryRange =
        SALARY_RANGES[getRandomInt(0, SALARY_RANGES.length - 1)].value;
      const dueDate = subDays(now, daysAgo - getRandomInt(7, 21));
      const jobType = mockJobTypes[getRandomInt(0, mockJobTypes.length - 1)];
      const workplaceType =
        mockWorkplaceTypes[getRandomInt(0, mockWorkplaceTypes.length - 1)];

      // ~80% of jobs link to a resume
      const resume =
        resumes.length > 0 && Math.random() < 0.8
          ? resumes[getRandomInt(0, resumes.length - 1)]
          : null;

      // ~70% of jobs carry an AI match
      const tier =
        Math.random() < 0.7
          ? mockMatchTiers[getRandomInt(0, mockMatchTiers.length - 1)]
          : null;
      const matchScore = tier ? getRandomInt(tier.min, tier.max) : null;
      const matchData = tier
        ? buildLlmMatchData({
            scores: { matchScore: matchScore!, recommendation: tier.recommendation },
            body: tier.body,
            matchedAt: createdAt,
            resume: resume ?? undefined,
          })
        : null;

      return {
        userId: user.id,
        companyId: company.id,
        jobTitleId: jobTitle.id,
        locationId: location.id,
        statusId,
        createdAt,
        applied: isApplied,
        appliedDate,
        description: `${description} ${MOCK_DATA_IDENTIFIER}`,
        jobType,
        workplaceType,
        salaryRange,
        dueDate,
        jobSourceId: jobSource.id,
        resumeId: resume?.id ?? null,
        matchScore,
        matchData,
      };
    });

    // A loop rather than createMany: createMany cannot nest the first stage.
    // Dev-only, tens of rows. The mock keeps its own applied fields.
    let count = 0;
    for (const data of jobsData) {
      const { stages } = await initialTimelineForNewJob({
        statusId: data.statusId,
        userId: user.id,
        occurredAt: data.createdAt,
      });
      await prisma.job.create({
        data: { ...data, stages, tags: { connect: pickTagIds(skillTags) } },
      });
      count += 1;
    }

    return {
      success: true,
      message: `Generated ${count} mock jobs across the last 30 days.`,
    };
  } catch (error) {
    return handleError(error, "Failed to generate mock jobs");
  }
};

export const clearMockJobsAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data clearing is only available in development mode",
      );
    }

    // Find mock jobs
    const mockJobs = await prisma.job.findMany({
      where: {
        userId: user.id,
        description: { contains: MOCK_DATA_IDENTIFIER },
      },
      select: { id: true },
    });

    const jobIds = mockJobs.map((j) => j.id);

    if (jobIds.length === 0) {
      return { success: true, message: "No mock jobs found to delete." };
    }

    // Delete related records first (FK constraints)
    await prisma.note.deleteMany({ where: { jobId: { in: jobIds } } });

    // Disconnect tags (M2M)
    await Promise.all(
      jobIds.map((id) =>
        prisma.job.update({
          where: { id },
          data: { tags: { set: [] } },
        }),
      ),
    );

    const deleteResult = await prisma.job.deleteMany({
      where: { id: { in: jobIds } },
    });

    return {
      success: true,
      message: `Deleted ${deleteResult.count} mock jobs.`,
    };
  } catch (error) {
    return handleError(error, "Failed to clear mock jobs");
  }
};

export const clearAllDataAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error("Clearing all data is only available in development mode");
    }

    const files = await prisma.file.findMany({
      where: MODEL_SPECS.File.scope(user.id),
      select: { filePath: true },
    });

    await prisma.$transaction(
      async (tx) => {
        await wipe(tx as unknown as Tx, user.id, ["UserSettings"]);

        // The wipe removes the seeded lookups; Add Contact, Add Stage and the
        // job source picker have nothing to resolve without them
        await tx.jobSource.createMany({
          data: JOB_SOURCES.map((s) => ({
            label: s.label,
            value: s.value,
            createdBy: user.id,
          })),
        });
        await tx.contactRole.createMany({
          data: CONTACT_ROLES.map((r) => ({
            label: r.label,
            value: r.value,
            createdBy: user.id,
          })),
        });
        const statuses = await tx.jobStatus.findMany({
          select: { id: true, value: true },
        });
        const statusIds = new Map(statuses.map((s) => [s.value, s.id]));
        await tx.jobStageType.createMany({
          data: JOB_STAGES.map((st) => ({
            label: st.label,
            value: st.value,
            statusId: statusIds.get(st.status)!,
            sortOrder: st.sortOrder,
            createdBy: user.id,
          })),
        });
      },
      { timeout: 60_000, maxWait: 15_000 },
    );

    await Promise.all(files.map((f) => removeResumeFile(f.filePath)));

    return { success: true, message: "All data cleared." };
  } catch (error) {
    return handleError(error, "Failed to clear all data");
  }
};

export const generateMockTasksAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data generation is only available in development mode",
      );
    }

    const activityTypes = await ensureMockActivityTypes(user.id);
    const now = new Date();
    const result = await prisma.task.createMany({
      data: mockTasks.map((t) => ({
        userId: user.id,
        title: t.title,
        description: `${t.title}. ${MOCK_DATA_IDENTIFIER}`,
        status: t.status,
        priority: t.priority,
        percentComplete: t.percentComplete,
        activityTypeId:
          activityTypes[getRandomInt(0, activityTypes.length - 1)].id,
        dueDate: subDays(now, -t.dueInDays),
      })),
    });

    return { success: true, message: `Generated ${result.count} mock tasks.` };
  } catch (error) {
    return handleError(error, "Failed to generate mock tasks");
  }
};

export const clearMockTasksAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data clearing is only available in development mode",
      );
    }

    const result = await prisma.task.deleteMany({
      where: {
        userId: user.id,
        description: { contains: MOCK_DATA_IDENTIFIER },
      },
    });

    return { success: true, message: `Deleted ${result.count} mock tasks.` };
  } catch (error) {
    return handleError(error, "Failed to clear mock tasks");
  }
};

export const generateMockQuestionsAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data generation is only available in development mode",
      );
    }

    const tags = await ensureMockSkillTags(user.id);

    // Sequential: each create connects tags, which createMany cannot do
    for (const q of mockQuestions) {
      await prisma.question.create({
        data: {
          question: q.question,
          answer: `${q.answer} ${MOCK_DATA_IDENTIFIER}`,
          createdBy: user.id,
          tags: { connect: pickTagIds(tags) },
        },
      });
    }

    return {
      success: true,
      message: `Generated ${mockQuestions.length} mock questions.`,
    };
  } catch (error) {
    return handleError(error, "Failed to generate mock questions");
  }
};

export const clearMockQuestionsAction = async (): Promise<any> => {
  try {
    const user = await requireUser();

    if (process.env.NODE_ENV !== "development") {
      throw new Error(
        "Mock data clearing is only available in development mode",
      );
    }

    const result = await prisma.question.deleteMany({
      where: {
        createdBy: user.id,
        answer: { contains: MOCK_DATA_IDENTIFIER },
      },
    });

    return {
      success: true,
      message: `Deleted ${result.count} mock questions.`,
    };
  } catch (error) {
    return handleError(error, "Failed to clear mock questions");
  }
};

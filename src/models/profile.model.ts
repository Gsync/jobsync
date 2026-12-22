import { Company, JobLocation, JobTitle, Tag } from "./job.model";
import type { SortDir } from "./sort.model";

export interface Resume {
  id?: string;
  profileId?: string;
  title: string;
  createdAt?: Date;
  updatedAt?: Date;
  ContactInfo?: ContactInfo;
  ResumeSections?: ResumeSection[];
  FileId?: string;
  File?: File;
  reviewData?: string | null;
  _count?: {
    Job?: number;
    ResumeSections?: number;
  };
}

export interface File {
  id?: string;
  fileName: string;
  filePath: string;
  fileType: string;
  uploadedAt?: Date;
  Resume?: Resume;
}

export interface ContactInfo {
  id?: string;
  createdAt: Date;
  updatedAt: Date;
  resumeId: string;
  firstName: string;
  lastName: string;
  headline: string;
  email?: string;
  phone?: string;
  address?: string;
  url1?: string;
  url1Label?: string;
  url2?: string;
  url2Label?: string;
}

export enum SectionType {
  SUMMARY = "summary",
  EXPERIENCE = "experience",
  EDUCATION = "education",
  LICENSE = "license",
  CERTIFICATION = "certification",
  COURSE = "course",
  PROJECT = "project",
  OTHER = "other",
  SKILLS = "skills",
}

export interface Skill {
  id?: string;
  category?: string | null;
  order: number;
  tagId: string;
  Tag: Tag;
}

export interface Summary {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
  content: string;
}

export interface SummarySectionForm {
  id?: string;
  resumeId: string;
  sectionTitle: string;
  sectionType: string;
  content: string;
}

export interface LicenseOrCertification {
  id?: string;
  title: string;
  organization: string;
  issueDate?: Date;
  expirationDate?: Date;
  credentialUrl?: string;
}

export interface ResumeSection {
  id?: string;
  resumeId: string;
  sectionTitle: string;
  sectionType: SectionType;
  summary?: Summary;
  workExperiences?: WorkExperience[];
  educations?: Education[];
  licenseOrCertifications?: LicenseOrCertification[];
  skills?: Skill[];
}

export interface WorkExperience {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
  Company: Company;
  jobTitle: JobTitle;
  location: JobLocation;
  startDate: Date;
  endDate: Date;
  currentJob?: Boolean;
  description: string;
}

export interface Education {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: Date;
  endDate?: Date;
  description?: string;
  location: JobLocation;
}

export interface CoverLetter {
  id?: string;
  profileId?: string;
  title: string;
  content: string;
  createdAt?: Date;
  updatedAt?: Date;
  _count?: {
    Job?: number;
  };
}

export type ProfileDocumentType = "resume" | "cover-letter";

// First-click direction per sortable column of the Profile table.
export const DOCUMENT_SORT_FIELDS = {
  title: "asc",
  type: "asc",
  createdAt: "desc",
  updatedAt: "desc",
  jobCount: "desc",
} as const satisfies Record<string, SortDir>;

export type DocumentSortField = keyof typeof DOCUMENT_SORT_FIELDS;

export interface ProfileDocument {
  id: string;
  title: string;
  type: ProfileDocumentType;
  createdAt: Date;
  updatedAt: Date;
  jobCount: number;
  FileId?: string;
  content?: string;
  isDefault?: boolean;
  sectionCount?: number;
}

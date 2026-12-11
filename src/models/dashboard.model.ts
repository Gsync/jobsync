export interface RecentActivity {
  id: string;
  activityName: string;
  startTime: Date;
  // minutes, already net of breaks
  duration: number | null;
  breakMinutes: number;
  // TipTap HTML
  description: string | null;
  activityType: { label: string } | null;
  task: { title: string } | null;
}

export interface TypeMinutes {
  label: string;
  minutes: number;
}

export interface WeekSummary {
  totalMinutes: number;
  priorMinutes: number;
  sessions: number;
  breakMinutes: number;
  // every type, most minutes first
  byType: TypeMinutes[];
  // ties go to the most recent
  longestActivityId: string | null;
}

export interface PipelineCounts {
  applied: number;
  interview: number;
  offer: number;
  rejected: number;
}

// Only what the Recent Jobs card reads
export interface RecentJob {
  id: string;
  appliedDate: Date | null;
  salaryRange: string | null;
  // null when unanalyzed
  matchScore: number | null;
  JobTitle: { label: string };
  Company: { id: string; label: string; logoUrl: string | null };
  Status: { label: string; value: string };
}

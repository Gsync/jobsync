import type { AiCallStatus, AiUsageFeature } from "@/models/aiUsage.model";
import type { BoardPayload, ErrorPayload, RunPayload } from "@/models/notification.model";

// 1 is yesterday; time is local, "HH:mm"
export type DaysAgo = { daysAgo: number; time: string };

export type DemoNotification = { automation: string; at: DaysAgo; read: boolean } & (
  | { kind: "run"; payload: RunPayload }
  | { kind: "error"; payload: ErrorPayload }
  | { kind: "board"; boardToken: string; payload: BoardPayload }
);

export type DemoAiCall = {
  at: DaysAgo;
  feature: AiUsageFeature;
  status: AiCallStatus;
  provider: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  firstTokenMs: number | null;
};

export function resolveDaysAgo({ daysAgo, time }: DaysAgo, now: Date): Date {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hours, minutes);
}

// Automations get a new id on every import, so they are matched by name
const PRODUCT = "Remote product roles";
const FRONTEND = "Frontend roles at watched companies";
const PLATFORM = "Platform roles in Alberta";

const completedRun = (jobsSearched: number, jobsSaved: number, belowThreshold: number): RunPayload => ({
  status: "completed",
  jobsSearched,
  jobsSaved,
  belowThreshold,
  boardsFailed: 0,
  aiError: null,
});

// The app hides notifications after 30 days
export const DEMO_NOTIFICATIONS: DemoNotification[] = [
  { automation: FRONTEND, at: { daysAgo: 1, time: "23:02" }, read: false, kind: "run", payload: completedRun(67, 1, 2) },
  { automation: PRODUCT, at: { daysAgo: 1, time: "22:01" }, read: false, kind: "run", payload: completedRun(64, 1, 1) },
  {
    automation: FRONTEND,
    at: { daysAgo: 2, time: "23:03" },
    read: false,
    kind: "board",
    boardToken: "emberlinefitness",
    payload: {
      provider: "Lever",
      token: "emberlinefitness",
      companyName: "Emberline Fitness",
      code: "timeout",
      reason: "Lever board request timed out",
    },
  },
  {
    automation: FRONTEND,
    at: { daysAgo: 2, time: "23:03" },
    read: false,
    kind: "run",
    payload: { ...completedRun(74, 0, 1), status: "completed_with_errors", boardsFailed: 1 },
  },
  { automation: PRODUCT, at: { daysAgo: 3, time: "22:03" }, read: true, kind: "run", payload: completedRun(39, 1, 2) },
  {
    automation: PRODUCT,
    at: { daysAgo: 4, time: "22:02" },
    read: true,
    kind: "board",
    boardToken: "papertrailorchard",
    payload: {
      provider: "Greenhouse",
      token: "papertrailorchard",
      companyName: "Papertrail Orchard",
      code: "http_error",
      reason: "Greenhouse returned 503",
    },
  },
  { automation: FRONTEND, at: { daysAgo: 5, time: "23:03" }, read: true, kind: "run", payload: completedRun(66, 2, 2) },
  { automation: PRODUCT, at: { daysAgo: 9, time: "22:02" }, read: true, kind: "run", payload: completedRun(65, 2, 2) },
  { automation: PLATFORM, at: { daysAgo: 26, time: "21:03" }, read: true, kind: "run", payload: completedRun(66, 1, 2) },
  {
    automation: PLATFORM,
    at: { daysAgo: 27, time: "21:02" },
    read: true,
    kind: "error",
    payload: {
      reason: "All job boards failed to respond",
      jobsSaved: 0,
      boards: [
        {
          token: "ironwoodgridsystems",
          companyName: "Ironwood Grid Systems",
          code: "timeout",
          reason: "Ashby board request timed out",
        },
        {
          token: "borealsignal",
          companyName: "Boreal Signal",
          code: "timeout",
          reason: "Ashby board request timed out",
        },
      ],
    },
  },
];

// tokens: [input, output]; timing: [duration, first token] in milliseconds
function call(
  daysAgo: number,
  time: string,
  feature: AiUsageFeature,
  status: AiCallStatus,
  [inputTokens, outputTokens]: [number | null, number | null],
  [durationMs, firstTokenMs]: [number, number | null],
): DemoAiCall {
  return {
    at: { daysAgo, time },
    feature,
    status,
    provider: "deepseek",
    model: "deepseek-chat",
    inputTokens,
    outputTokens,
    durationMs,
    firstTokenMs,
  };
}

// The app hides calls after 90 days
export const DEMO_AI_CALLS: DemoAiCall[] = [
  call(1, "23:01", "automations", "ok", [3808, 81], [2697, 874]),
  call(1, "10:23", "cover_letter", "ok", [4593, 434], [13156, 1119]),
  call(1, "22:01", "automations", "ok", [3888, 66], [2786, 1046]),
  call(2, "15:03", "agent_chat", "ok", [2814, 348], [13332, 1893]),
  call(2, "22:03", "automations", "ok", [4199, 65], [2703, 1026]),
  call(2, "11:18", "agent_chat", "ok", [5233, 267], [11858, 941]),
  call(3, "23:03", "automations", "ok", [4671, 83], [3240, 905]),
  call(3, "19:12", "job_match", "ok", [3962, 699], [22974, 1028]),
  call(4, "22:03", "automations", "ok", [3421, 71], [4677, 1237]),
  call(4, "16:37", "job_match", "stopped", [5091, 71], [4100, 1513]),
  call(5, "22:03", "automations", "ok", [4597, 55], [2835, 1388]),
  call(5, "16:56", "agent_chat", "ok", [4613, 579], [7717, 849]),
  call(6, "22:03", "automations", "ok", [3856, 50], [3901, 955]),
  call(6, "15:02", "resume_review", "ok", [3084, 939], [33526, 1471]),
  call(7, "23:02", "automations", "ok", [4423, 62], [4934, 1308]),
  call(7, "16:04", "resume_review", "ok", [2495, 1383], [25422, 1385]),
  call(8, "22:01", "automations", "ok", [4497, 84], [3768, 1462]),
  call(8, "19:52", "job_match", "error", [null, null], [1240, null]),
  call(9, "23:01", "automations", "ok", [3945, 62], [3188, 1425]),
  call(10, "09:13", "agent_chat", "ok", [4154, 252], [7056, 1514]),
  call(11, "16:05", "agent_chat", "ok", [3162, 579], [9580, 1825]),
  call(12, "11:52", "agent_chat", "ok", [5326, 683], [7561, 1550]),
  call(13, "19:56", "resume_review", "ok", [2789, 1390], [24780, 1054]),
  call(14, "11:14", "agent_chat", "ok", [3711, 132], [10945, 1073]),
  call(15, "09:09", "agent_chat", "ok", [5232, 667], [9049, 1859]),
  call(17, "11:44", "agent_chat", "ok", [6022, 175], [10481, 1845]),
  call(18, "15:25", "agent_chat", "truncated", [2648, 4096], [61000, 1520]),
  call(20, "10:13", "resume_review", "ok", [2851, 983], [22801, 1248]),
  call(20, "10:00", "job_match", "ok", [4360, 727], [22791, 1107]),
  call(21, "18:01", "resume_review", "ok", [2472, 1347], [24407, 1528]),
  call(22, "19:16", "agent_chat", "ok", [4645, 492], [10768, 951]),
  call(24, "16:29", "agent_chat", "ok", [5735, 615], [8109, 875]),
  call(26, "20:21", "agent_chat", "ok", [3968, 610], [5645, 1757]),
  call(27, "17:23", "agent_chat", "ok", [3000, 676], [3443, 1781]),
  call(29, "19:55", "agent_chat", "ok", [2545, 387], [11493, 1451]),
  call(30, "14:49", "cover_letter", "ok", [3856, 556], [13436, 1697]),
  call(33, "19:14", "job_match", "ok", [4455, 1065], [26917, 1299]),
  call(35, "15:47", "cover_letter", "ok", [3864, 471], [13240, 1404]),
  call(37, "09:01", "agent_chat", "timed_out", [null, null], [60000, null]),
  call(40, "14:28", "job_match", "ok", [4855, 1020], [19726, 1646]),
  call(42, "10:14", "agent_chat", "ok", [5650, 321], [8533, 1118]),
  call(45, "18:53", "job_match", "ok", [3203, 895], [24698, 1604]),
  call(47, "10:53", "cover_letter", "ok", [3645, 519], [15408, 1628]),
  call(49, "16:56", "job_match", "ok", [3565, 872], [26929, 1580]),
  call(50, "20:25", "agent_chat", "ok", [5594, 531], [4391, 1025]),
  call(54, "11:01", "agent_chat", "ok", [3038, 596], [13745, 999]),
  call(57, "18:30", "job_match", "ok", [4546, 829], [16554, 2023]),
  call(58, "09:00", "job_match", "ok", [4837, 1021], [24644, 1110]),
  call(61, "11:27", "job_match", "ok", [4985, 749], [17457, 957]),
  call(64, "13:32", "agent_chat", "ok", [3770, 453], [7249, 1814]),
  call(66, "11:03", "agent_chat", "ok", [4698, 589], [13853, 1894]),
  call(69, "17:26", "cover_letter", "interrupted", [null, null], [7300, 1055]),
  call(71, "09:55", "job_match", "ok", [4101, 1047], [17000, 908]),
  call(73, "11:11", "job_match", "ok", [3489, 892], [24143, 1146]),
  call(76, "14:43", "job_match", "ok", [4261, 921], [23100, 1888]),
  call(79, "10:56", "job_match", "ok", [4347, 679], [18071, 1291]),
  call(82, "10:32", "agent_chat", "ok", [5504, 695], [3456, 829]),
  call(84, "18:32", "job_match", "ok", [4441, 912], [17267, 1467]),
  call(86, "17:51", "job_match", "ok", [4179, 909], [18057, 1971]),
  call(88, "13:59", "resume_import", "ok", [2672, 1707], [47664, 1140]),
];

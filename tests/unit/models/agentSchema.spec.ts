import { z } from "zod";
import {
  AgentAddJobSchema,
  AgentAddJobParseSchema,
  AgentAddJobPasteTurnSchema,
  AgentAddQuestionSchema,
  AgentChatRequestSchema,
  AgentCoverLetterSchema,
  AgentGetJobDetailsSchema,
} from "@/models/agent.schema";
import {
  AGENT_CHAT_TERMINAL_TOOLS,
  AGENT_TOOL_META,
  AGENT_TOOL_NAMES,
} from "@/lib/agent/registry";
import { directInvokeParts } from "@/models/agent.model";
import { McpAddJobInputShape, McpAddQuestionInputShape } from "@/models/mcp.schema";
import { JOB_STATUS_VALUES } from "@/lib/constants";

describe("AgentAddJobSchema", () => {
  it("drops upsert and allowDuplicate so the model cannot force past dedupe", () => {
    expect("upsert" in AgentAddJobSchema.shape).toBe(false);
    expect("allowDuplicate" in AgentAddJobSchema.shape).toBe(false);
  });

  it("inherits every other field from the MCP shape", () => {
    const inherited = Object.keys(McpAddJobInputShape).filter(
      (k) => k !== "upsert" && k !== "allowDuplicate",
    );
    expect(Object.keys(AgentAddJobSchema.shape).sort()).toEqual(inherited.sort());
  });

  it("inherits the MCP describe() text for a field it does not override", () => {
    expect(AgentAddJobSchema.shape.location.description).toBe(
      McpAddJobInputShape.location.description,
    );
  });

  // Optional in the schema but asked for unconditionally in the text: an
  // omission is then caught by execute, which returns a targeted recovery
  // and a clean card. Making it required moves the same failure into the
  // SDK, where the model gets an opaque error and the user gets "That could
  // not be completed."
  it("keeps jobDescription optional while telling the model to always send it", () => {
    expect(AgentAddJobSchema.safeParse({ company: "Acme", jobTitle: "Eng" }).success).toBe(true);
    expect(AgentAddJobSchema.shape.jobDescription.description).toMatch(/always include this field/i);
    expect(AgentAddJobSchema.shape.jobDescription.description).not.toBe(
      McpAddJobInputShape.jobDescription.description,
    );
  });

  it("offers every field but jobDescription on a turn with a paste", () => {
    const expected = Object.keys(AgentAddJobSchema.shape).filter((k) => k !== "jobDescription");
    expect(Object.keys(AgentAddJobPasteTurnSchema.shape).sort()).toEqual(expected.sort());
  });

  it("still emits status as an enum in the model-facing JSON schema", () => {
    const json = z.toJSONSchema(AgentAddJobSchema, { io: "input" }) as any;
    const statusJson = JSON.stringify(json.properties.status);
    for (const value of JOB_STATUS_VALUES) {
      expect(statusJson).toContain(`"${value}"`);
    }
  });

  it("defers the date transforms — the model-facing schema keeps strings", () => {
    const parsed = AgentAddJobSchema.parse({
      company: "Acme",
      jobTitle: "Eng",
      dueDate: "2030-01-01T00:00:00Z",
    });
    expect(typeof parsed.dueDate).toBe("string");
  });

  it("converts the dates in the parse schema used inside execute", () => {
    const parsed = AgentAddJobParseSchema.parse({
      company: "Acme",
      jobTitle: "Eng",
      dueDate: "2030-01-01T00:00:00Z",
      appliedDate: "2029-01-01T00:00:00Z",
    });
    expect(parsed.dueDate).toBeInstanceOf(Date);
    expect(parsed.appliedDate).toBeInstanceOf(Date);
  });

  it("strips a model-supplied userId rather than carrying it through", () => {
    const parsed: any = AgentAddJobParseSchema.parse({
      company: "Acme",
      jobTitle: "Eng",
      userId: "attacker-user",
    });
    expect(parsed.userId).toBeUndefined();
  });
});

describe("AgentAddQuestionSchema", () => {
  const json = z.toJSONSchema(AgentAddQuestionSchema, { io: "input" }) as any;

  it("takes 1 to 20 questions per call", () => {
    expect(json.properties.questions.minItems).toBe(1);
    expect(json.properties.questions.maxItems).toBe(20);
  });

  it("derives the item from the MCP shape and exposes no userId", () => {
    const item = json.properties.questions.items;
    expect(Object.keys(item.properties)).toEqual(Object.keys(McpAddQuestionInputShape));
    expect("userId" in item.properties).toBe(false);
  });
});

describe("AgentChatRequestSchema", () => {
  it("accepts messages with an optional page context", () => {
    expect(
      AgentChatRequestSchema.safeParse({
        messages: [{ id: "1", role: "user", parts: [] }],
        pageContext: { route: "/dashboard/myjobs" },
      }).success,
    ).toBe(true);
  });

  it("rejects a body with no messages array", () => {
    expect(AgentChatRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("AgentCoverLetterSchema", () => {
  // The letter is written for the job the user is looking at. Any job-shaped
  // input is an IDOR surface the model could be talked into filling.
  it("exposes exactly one optional field and no job identifier", () => {
    expect(Object.keys(AgentCoverLetterSchema.shape)).toEqual(["resumeTitle"]);
    expect(AgentCoverLetterSchema.safeParse({}).success).toBe(true);
  });

  it("tells the model to omit the title unless the user named one", () => {
    expect(AgentCoverLetterSchema.shape.resumeTitle.description).toMatch(/omit/i);
  });
});

describe("AgentGetJobDetailsSchema", () => {
  // The server picks the job, so any id or user the model sends is dropped.
  it("keeps only source and drops ids the model invents", () => {
    expect(AgentGetJobDetailsSchema.parse({ source: "added_in_chat", jobId: "job-2", userId: "u2" }))
      .toEqual({ source: "added_in_chat" });
    expect(AgentGetJobDetailsSchema.safeParse({}).success).toBe(true);
    expect(AgentGetJobDetailsSchema.safeParse({ source: "other" }).success).toBe(false);
  });

  it("offers the model exactly one property", () => {
    const { properties } = z.toJSONSchema(AgentGetJobDetailsSchema, { io: "input" }) as { properties: object };
    expect(Object.keys(properties)).toEqual(["source"]);
  });
});

describe("nested tool registry", () => {
  // A tool that runs its own generation MUST end the turn, or one turn can
  // chain two of them past the turn deadline and discard both.
  it("makes every nested tool terminal", () => {
    const workflows = AGENT_TOOL_NAMES.filter(
      (name) => AGENT_TOOL_META[name].kind === "workflow",
    );
    expect(workflows.length).toBeGreaterThan(0);
    for (const name of workflows) {
      expect([...AGENT_CHAT_TERMINAL_TOOLS]).toContain(name);
    }
  });
});

describe("directInvokeParts", () => {
  it("carries the title as the tool input", () => {
    expect(directInvokeParts("Review A", "review_resume", "A")).toEqual([
      { type: "text", text: "Review A" },
      { type: "data-direct-invoke", data: { toolName: "review_resume", input: { resumeTitle: "A" } } },
    ]);
  });

  it("sends an empty input when no title is given", () => {
    expect(directInvokeParts("Review", "match_job")[1]).toEqual({
      type: "data-direct-invoke",
      data: { toolName: "match_job", input: {} },
    });
  });
});

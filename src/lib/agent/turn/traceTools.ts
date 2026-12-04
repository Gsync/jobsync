import type { ToolSet } from "ai";
import { contentAttrs, PHOENIX_ENABLED, withSpan } from "@/lib/telemetry";
import { toolFailure } from "./toolFailure";

function traceTool(name: string, tool: ToolSet[string]): ToolSet[string] {
  const { execute } = tool;
  if (!execute) return tool;
  const traced: typeof execute = (input, options) =>
    withSpan(`agent.tool.${name}`, { "tool.name": name, ...contentAttrs({ input }) }, async (span) => {
      const output = await execute(input, options);
      span.setAttrs(contentAttrs({ output }));
      const failure = toolFailure(output);
      if (failure !== undefined) span.setError(failure);
      return output;
    });
  return { ...tool, execute: traced } as ToolSet[string];
}

// Wrapped once, so model, button and approved runs are all recorded
export function traceTools(tools: ToolSet): ToolSet {
  if (!PHOENIX_ENABLED) return tools;
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, traceTool(name, tool)]));
}

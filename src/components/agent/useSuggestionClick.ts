import { generateId } from "ai";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { useDemoMode } from "@/context/DemoContext";
import { AGENT_ADD_JOB_INTRO, AGENT_ADD_QUESTION_INTRO } from "@/lib/agent/prompt";
import { ADD_JOB_SUGGESTION, ADD_QUESTION_SUGGESTION, TOOL_SUGGESTIONS } from "@/lib/agent/suggestions";
import { SAMPLE_POSTING, SAMPLE_QUESTION } from "@/lib/demo/chat/samples";
import { AGENT_PASTE_PART_TYPE, directInvokeParts, type AgentPastePart } from "@/models/agent.model";

function samplePastePart(): AgentPastePart {
  const id = generateId();
  return {
    type: AGENT_PASTE_PART_TYPE,
    id,
    data: { id, text: SAMPLE_POSTING, chars: SAMPLE_POSTING.length, truncated: false },
  };
}

export function useSuggestionClick() {
  const { sendMessage, seedExchange, preflight } = useAgentChat();
  const demoMode = useDemoMode();

  return (suggestion: string) => {
    if (!preflight.ok) return;
    if (suggestion === ADD_JOB_SUGGESTION) {
      if (demoMode) sendMessage({ parts: [{ type: "text", text: suggestion }, samplePastePart()] });
      else seedExchange(suggestion, AGENT_ADD_JOB_INTRO);
      return;
    }
    if (suggestion === ADD_QUESTION_SUGGESTION) {
      if (demoMode) sendMessage({ parts: [{ type: "text", text: SAMPLE_QUESTION.question }] });
      else seedExchange(suggestion, AGENT_ADD_QUESTION_INTRO);
      return;
    }
    void sendMessage({
      parts: directInvokeParts(suggestion, TOOL_SUGGESTIONS[suggestion]),
    });
  };
}

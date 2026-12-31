"use client";

import { isLocalProvider, PROVIDER_REGISTRY } from "@/lib/ai/provider-registry";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, usePathname } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  generateId,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type ToolUIPart,
  type UIMessage,
} from "ai";
import { consumesPaste, hasPendingApproval, stubConsumedPastes } from "@/lib/agent/memory/paste";
import { pageContextFor, pageLocationOf } from "@/lib/agent/pageContext";
import { useRightRail } from "@/context/RightRailContext";
import { useSidebar } from "@/context/SidebarContext";
import { useDemoMode } from "@/context/DemoContext";
import { DemoChatTransport } from "@/lib/demo/chat/transport";
import { useResizablePanel } from "@/hooks/useResizablePanel";
import { APP_CONSTANTS } from "@/lib/constants";
import { toastInfo } from "@/lib/toast";
import {
  clearChatConversation,
  saveChatConversation,
} from "@/actions/agentChat.actions";
import { getUserSettings } from "@/actions/userSettings.actions";
import { checkLocalProviderConnection } from "@/utils/ai.utils";
import { AiProvider } from "@/models/ai.model";
import {
  AGENT_NESTED_STREAM_PART_TYPE,
  AGENT_TURN_TIMEOUT_PART_TYPE,
  type AgentReplyStop,
  type AgentAddJobResult,
  type AgentNestedStreamData,
} from "@/models/agent.model";
import { toolInvalidates } from "@/lib/agent/registry";
import { hasQuizCall } from "@/lib/quiz/parts";
import { useQuizSessions } from "@/components/agent/agent-chat-provider/useQuizSessions";

export const AGENT_CHAT_PANEL_ID = "chat";

type Preflight = {
  checked: boolean;
  ok: boolean;
  error?: string;
  provider?: string;
  model?: string;
};

// Everything the senders pass. Narrower than chat.sendMessage's union so
// a held message can be re-dispatched and rendered without narrowing again.
type QueuedMessage = { parts: UIMessage["parts"] };

type AgentChatValue = ReturnType<typeof useAgentChatValue>;

// The server's deadline part is the only signal that tells a timeout from the
// user's own Stop: the SDK reports both as an abort with no reason.
function replyStop(
  timedOut: boolean,
  end: { isAbort?: boolean; isDisconnect?: boolean; finishReason?: string },
): AgentReplyStop | undefined {
  if (timedOut) return "timedOut";
  if (end.isAbort || end.isDisconnect || end.finishReason === "interrupted") {
    return "interrupted";
  }
}

const AgentChatContext = createContext<AgentChatValue | null>(null);

// The completed add_job writes in a transcript, by tool call id. Name-checked
// on purpose: created is add_job's field, and another tool reusing it is not a
// job write.
function createdJobToolCallIds(messages: UIMessage[]): string[] {
  const ids: string[] = [];
  for (const message of messages) {
    for (const part of message.parts ?? []) {
      if (!isToolUIPart(part) || part.state !== "output-available") continue;
      if (getToolName(part) !== "add_job") continue;
      if ((part.output as AgentAddJobResult | undefined)?.created !== true) continue;
      ids.push(part.toolCallId);
    }
  }
  return ids;
}

// Finished calls of tools that change the question bank, by tool call id
function questionWriteToolCallIds(messages: UIMessage[]): string[] {
  return messages.flatMap((message) => (message.parts ?? []).flatMap((part) =>
    isToolUIPart(part) && part.state === "output-available"
      && toolInvalidates(getToolName(part)).includes("questionsList")
      ? [part.toolCallId]
      : []));
}

function useAgentChatValue(initialMessages: UIMessage[]) {
  const router = useRouter();
  const pathname = usePathname();
  const { requestOpen, close: releaseRail } = useRightRail();
  const { expanded: sidebarExpanded, collapse: collapseSidebar } = useSidebar();
  const demoMode = useDemoMode();
  const demoTransport = useMemo(() => (demoMode ? new DemoChatTransport() : undefined), [demoMode]);

  const [isOpen, setIsOpen] = useState(false);
  // Lives here, not in the panel: SidebarInset offsets page content by this
  // width so the panel docks beside the page instead of over it.
  const {
    width: panelWidth,
    handleMouseDown: startResize,
    isDragging: isResizing,
    isExpanded: isPanelExpanded,
    toggleExpand: togglePanelExpand,
  } = useResizablePanel(APP_CONSTANTS.AGENT_CHAT_PANEL_WIDTH_KEY);

  // The maximized width only makes sense on the page it was expanded on: if
  // the sidebar re-expands it would overlap, and navigating away (sidebar nav
  // links leave the sidebar collapsed) leaves it flush against a new page.
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    const navigated = lastPathnameRef.current !== pathname;
    lastPathnameRef.current = pathname;
    if (isPanelExpanded && (sidebarExpanded || navigated)) togglePanelExpand();
  }, [sidebarExpanded, isPanelExpanded, pathname, togglePanelExpand]);

  // Collapse first, or the effect above sees an open sidebar and undoes it.
  const toggleExpand = useCallback(() => {
    if (!isPanelExpanded) collapseSidebar();
    togglePanelExpand();
  }, [isPanelExpanded, collapseSidebar, togglePanelExpand]);

  const [stoppedReplies, setStoppedReplies] = useState<ReadonlyMap<string, AgentReplyStop>>(new Map());
  // Set by the server's deadline part, read once by the reply that ends.
  const turnTimedOutRef = useRef(false);
  const [interruptedTurn, setInterruptedTurn] = useState(false);
  const [preflight, setPreflight] = useState<Preflight>({
    checked: false,
    ok: true,
  });

  // Transient data parts never land in message.parts — the SDK hands them to
  // onData and drops them — so a nested tool's streaming text lives here,
  // keyed by toolCallId so two nested calls cannot collide.
  const [toolStreams, setToolStreams] = useState<Record<string, string>>({});

  // Job rows changed server-side. The jobs list is client state loaded by a
  // server action, so router.refresh cannot reach it — pages that hold their
  // own rows subscribe to this counter.
  const [jobWrites, setJobWrites] = useState(0);
  const [questionWrites, setQuestionWrites] = useState(0);

  // Which writes have already been announced. Seeded from the persisted
  // transcript so a yesterday's add_job in initialMessages is not mistaken for
  // one that just landed; lazily, because the effect below runs per token and
  // the scan is not worth repeating.
  const announcedJobWritesRef = useRef<Set<string> | null>(null);
  if (announcedJobWritesRef.current === null) {
    announcedJobWritesRef.current = new Set(createdJobToolCallIds(initialMessages));
  }
  const announcedQuestionWritesRef = useRef<Set<string> | null>(null);
  if (announcedQuestionWritesRef.current === null) {
    announcedQuestionWritesRef.current = new Set(questionWriteToolCallIds(initialMessages));
  }

  const chat = useChat({
    messages: initialMessages,
    transport: demoTransport ?? new DefaultChatTransport({
      api: "/api/ai/chat",
      // Read at send time: no basePath is configured, so this is the
      // pathname usePathname would report.
      prepareSendMessagesRequest: ({ messages }) => ({
        body: {
          messages,
          pageContext: pageContextFor(window.location.pathname),
        },
      }),
    }),
    // Without this the approval is resolved client-side and nothing ever
    // POSTs back to execute the tool. It is the mechanism, not a nicety.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onData: (part) => {
      if (part.type === AGENT_TURN_TIMEOUT_PART_TYPE) {
        turnTimedOutRef.current = true;
        return;
      }
      if (part.type !== AGENT_NESTED_STREAM_PART_TYPE || !part.id) return;
      const id = part.id;
      const { delta } = part.data as AgentNestedStreamData;
      setToolStreams((prev) => ({ ...prev, [id]: (prev[id] ?? "") + delta }));
    },
    onFinish: ({ message, messages, isAbort, isDisconnect, isError, finishReason }) => {
      const timedOut = turnTimedOutRef.current;
      turnTimedOutRef.current = false;
      const stop = replyStop(timedOut, { isAbort, isDisconnect, finishReason });
      if (stop) setStoppedReplies((prev) => new Map(prev).set(message.id, stop));
      // The route stubs the paste on its way into the DB, but that copy is
      // not the one the client POSTs next turn — so without this the browser
      // keeps a consumed posting marked unconsumed, resolvePastedText finds
      // it one user message later, and the next thing the user types calls
      // add_job again on the job they just saved. It self-corrected only on
      // reload, when the stubbed row re-seeded the transcript.
      // Stays here rather than in the effect below: its deadline is the next
      // POST, and writing to useChat's store mid-stream risks being clobbered.
      // Before the abort return: a Stop after a save must still stub it.
      if (message && consumesPaste([message])) chat.setMessages((prev) => stubConsumedPastes(prev));
      // Also before the return, and before a queued message goes out: a call
      // without a result would break the next request.
      if (message) finishQuiz(message, messages);

      // onFinish runs from a finally block, so it fires on abort too.
      if (isAbort || isError) return;

      const finishedParts = message?.parts ?? [];
      const finishedTools = finishedParts
        .filter((part) => isToolUIPart(part) && part.state === "output-available")
        .map((part) => getToolName(part as ToolUIPart));
      const refreshPage = finishedTools.some((name) => toolInvalidates(name).includes("page"));
      const refreshJobsList = finishedTools.some((name) => toolInvalidates(name).includes("jobsList"));

      // Only the nested tools. A job write refreshes the moment add_job
      // returns — see the effect below. An RSC refresh on an irrelevant page
      // is a wasted request, not a bug; a stale saved review or match score
      // right after watching one land reads as one.
      if (refreshPage) router.refresh();
      if (refreshJobsList) setJobWrites((n) => n + 1);
    },
  });

  // A committed write refreshes the list even if the stream disconnects.
  useEffect(() => {
    const announced = announcedJobWritesRef.current!;
    const landed = createdJobToolCallIds(chat.messages).filter(
      (id) => !announced.has(id),
    );
    if (landed.length === 0) return;
    landed.forEach((id) => announced.add(id));
    setJobWrites((n) => n + 1);
    router.refresh();
  }, [chat.messages, router]);

  // Same for questions: a held item keeps the turn going after the save, and
  // a Stop or disconnect then skips onFinish
  useEffect(() => {
    const announced = announcedQuestionWritesRef.current!;
    const landed = questionWriteToolCallIds(chat.messages).filter((id) => !announced.has(id));
    if (landed.length === 0) return;
    landed.forEach((id) => announced.add(id));
    setQuestionWrites((n) => n + 1);
  }, [chat.messages]);

  const streaming = chat.status === "streaming" || chat.status === "submitted";
  const { finish: finishQuiz, reset: resetQuizzes, ...quiz } = useQuizSessions({
    messages: chat.messages, setMessages: chat.setMessages, stop: chat.stop, streaming, demoMode,
  });
  // For the callbacks below, which must see the latest status without being
  // recreated on every token.
  const streamingRef = useRef(streaming);
  const quizReplyRef = useRef(false);
  useLayoutEffect(() => {
    streamingRef.current = streaming;
    quizReplyRef.current = hasQuizCall(chat.messages.at(-1));
  });

  // Every close path funnels through here — the X button, Escape, rail
  // eviction, and the Header trigger toggling it shut. That is what
  // guarantees nothing generates while the panel is closed.
  const close = useCallback(() => {
    if (streamingRef.current) {
      chat.stop();
      // A stopped quiz is finished, and Continue would replace it
      setInterruptedTurn(!quizReplyRef.current);
      // The one abort the user gets no on-screen signal for — the panel they
      // would have read it in is the thing that just went away.
      toastInfo(quizReplyRef.current
        ? "Quiz stopped. The questions that arrived are kept."
        : "Generation stopped. Reopen the assistant to continue.");
    }
    setIsOpen(false);
    releaseRail(AGENT_CHAT_PANEL_ID);
  }, [chat, releaseRail]);

  const runPreflight = useCallback(async () => {
    const settings = await getUserSettings();
    const ai = settings?.data?.settings?.ai;
    const provider = ai?.provider ?? AiProvider.OLLAMA;

    // No model configured is a configuration error, not a guess. Caught here
    // so the empty state says it and send is disabled — the user never
    // spends a turn to learn it, and the route's 503 stays the backstop.
    if (!ai?.model) {
      setPreflight({
        checked: true,
        ok: false,
        error:
          "No AI model is configured. Pick one in Settings to use the assistant.",
        provider,
      });
      return;
    }

    if (!isLocalProvider(provider)) {
      setPreflight({ checked: true, ok: true, provider, model: ai.model });
      return;
    }
    const result = await checkLocalProviderConnection(provider, ai.model);
    setPreflight({
      checked: true,
      ok: result.isConnected,
      error: result.isConnected
        ? undefined
        : (result.error ?? `${PROVIDER_REGISTRY[provider].displayName} is not reachable.`),
      provider,
      model: ai.model,
    });
  }, []);

  // Collapsing the rail buys the docked panel ~140px of page width. Losing
  // the rail to another panel is a close, with the same abort.
  const open = useCallback(() => {
    collapseSidebar();
    requestOpen(AGENT_CHAT_PANEL_ID, close);
    setIsOpen(true);
    void runPreflight();
  }, [collapseSidebar, requestOpen, close, runPreflight]);

  // A signal, not a value: the composer's textarea is uncontrolled, so
  // remounting it on the nonce is the only thing that empties it.
  const [composerNonce, setComposerNonce] = useState(0);

  // At most one message waits here. A second send while one is already held
  // replaces it, which is what the composer did before this moved up.
  const [queued, setQueued] = useState<QueuedMessage | undefined>();

  // stop() before the delete is load-bearing: the route skips its onEnd
  // write when the turn was aborted, and that is what stops a late save from
  // restoring the conversation this just deleted.
  const clear = useCallback(async () => {
    const wasStreaming = streamingRef.current;
    chat.stop();
    if (!demoMode) await clearChatConversation();
    chat.setMessages([]);
    chat.clearError();
    setInterruptedTurn(false);
    setComposerNonce((n) => n + 1);
    setToolStreams({});
    resetQuizzes();
    setStoppedReplies(new Map());
    setQueued(undefined);
    // Clearing an idle conversation aborted nothing worth reporting.
    if (wasStreaming) toastInfo("Conversation cleared and generation stopped.");
  }, [chat, demoMode, resetQuizzes]);

  const approvalPending = useMemo(
    () => hasPendingApproval(chat.messages),
    [chat.messages],
  );

  // Resuming the turn is what ends the interruption — Continue, or simply
  // typing the next message. Cleared here rather than on a status transition
  // because close() flags the turn while stop() is still settling, and an
  // effect watching status would race it back to false.
  const dispatch = useCallback(
    (message: QueuedMessage) => {
      setInterruptedTurn(false);
      return chat.sendMessage({
        ...message,
        metadata: { pageLocation: pageLocationOf(pageContextFor(window.location.pathname)) },
      });
    },
    [chat],
  );

  // Sending while a turn is in flight starts a SECOND request: useChat does
  // not abort the first, and the two live streams then take turns appending
  // copies of each other's message into one transcript — the same message.id
  // in two slots, which is the duplicate-key crash. Every sender funnels
  // through here, so the hold lives here and not in the composer, which the
  // resume page's Review button never touches.
  const sendMessage = useCallback(
    (message: QueuedMessage) => {
      if (streamingRef.current || approvalPending) {
        setQueued(message);
        return;
      }
      void dispatch(message);
    },
    [approvalPending, dispatch],
  );

  // A canned exchange, not a model turn: the caller supplies both halves and
  // nothing is POSTed. Persisted here because the transcript only reaches the
  // DB when the route runs, and a pair that vanishes on reload while every
  // real turn survives reads as a bug.
  const seedExchange = useCallback(
    (userText: string, assistantText: string) => {
      const next: UIMessage[] = [
        ...chat.messages,
        {
          id: generateId(),
          role: "user",
          parts: [{ type: "text", text: userText }],
        },
        {
          id: generateId(),
          role: "assistant",
          parts: [{ type: "text", text: assistantText }],
        },
      ];
      chat.setMessages(next);
      if (!demoMode) void saveChatConversation(next);
    },
    [chat, demoMode],
  );

  // Both conditions are load-bearing. approvalPending flips false at the same
  // instant sendAutomaticallyWhen fires the POST that executes the approved
  // tool, so releasing on that alone would race it and cut the tool off
  // mid-execution; status is what proves the connection is actually free.
  // Status is still "ready" while the SDK awaits before that POST, so the
  // auto-send predicate holds the release until the response POST goes out.
  // Released in render; the send itself is the effect below. Wrapped so each
  // release is a new object even if the same message is queued twice.
  const [released, setReleased] = useState<{ message: QueuedMessage }>();
  const awaitingAutoSend = lastAssistantMessageIsCompleteWithApprovalResponses({ messages: chat.messages });
  if (queued && !approvalPending && !awaitingAutoSend && chat.status === "ready") {
    setReleased({ message: queued });
    setQueued(undefined);
    setInterruptedTurn(false);
  }
  // `chat` is a new object every render; the ref keeps a re-run from
  // sending the same release twice.
  const sentRef = useRef<{ message: QueuedMessage }>(undefined);
  useEffect(() => {
    if (!released || sentRef.current === released) return;
    sentRef.current = released;
    void dispatch(released.message);
  }, [released, dispatch]);

  const regenerate = useCallback(() => {
    if (streamingRef.current) return;
    setInterruptedTurn(false);
    void chat.regenerate();
  }, [chat]);

  const clearQueued = useCallback(() => setQueued(undefined), []);

  const dismissInterrupted = useCallback(() => setInterruptedTurn(false), []);

  // A turn in flight, or one parked on an approval. Read by every surface
  // that starts a chat from outside the panel, so a second one cannot clear
  // the conversation the first is still streaming into.
  const busy = streaming || approvalPending;

  return {
    isOpen,
    open,
    close,
    busy,
    messages: chat.messages,
    toolStreams,
    quiz,
    jobWrites,
    questionWrites,
    status: chat.status,
    error: chat.error,
    clearError: chat.clearError,
    sendMessage,
    seedExchange,
    stop: chat.stop,
    regenerate,
    addToolApprovalResponse: chat.addToolApprovalResponse,
    approvalPending,
    queued,
    clearQueued,
    interruptedTurn,
    stoppedReplies,
    dismissInterrupted,
    clear,
    preflight,
    refreshPreflight: runPreflight,
    composerNonce,
    panelWidth,
    startResize,
    isResizing,
    isPanelExpanded,
    togglePanelExpand: toggleExpand,
  };
}

export function AgentChatProvider({
  initialMessages,
  children,
}: {
  initialMessages: UIMessage[];
  children: React.ReactNode;
}) {
  const value = useAgentChatValue(initialMessages);
  return (
    <AgentChatContext.Provider value={value}>
      {children}
    </AgentChatContext.Provider>
  );
}

export function useAgentChat() {
  const ctx = useContext(AgentChatContext);
  if (!ctx) {
    throw new Error("useAgentChat must be used within an AgentChatProvider");
  }
  return ctx;
}

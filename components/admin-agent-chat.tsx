"use client";

/**
 * Employee-facing chat for the store admin agent. Runs on a durable workflow:
 * the transport reconnects to the run on network drops, and the session is
 * kept in localStorage so a page refresh resumes an in-flight answer.
 */
import { useChat } from "@ai-sdk/react";
import { WorkflowChatTransport } from "@ai-sdk/workflow/client";
import { BotIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import {
  BashToolPart,
  DataToolPart,
  SaveMemoryToolPart,
} from "@/components/admin/admin-tool-parts";
import {
  clearAdminSession,
  loadAdminSession,
  saveAdminSession,
} from "@/components/admin/session-storage";
import type { AdminMessagePart, AdminUIMessage } from "@/components/admin/types";
import { Button } from "@/components/ui/button";

const SUGGESTIONS = [
  "Which products have the highest return rates in the last 90 days?",
  "Which top sellers are low on stock?",
  "Summarize urgent open support tickets",
  "What was revenue in the last 30 days?",
];

const API = "/api/admin/chat";

type SessionInit = {
  key: string;
  chatId: string;
  messages: AdminUIMessage[];
  /** Reconnect to the stored run on mount (the chat id is the run id). */
  resume: boolean;
};

function freshSession(): SessionInit {
  const id = crypto.randomUUID();
  return { key: id, chatId: id, messages: [], resume: false };
}

function restoreSession(): SessionInit {
  const stored = loadAdminSession();
  if (!stored) return freshSession();

  if (stored.inFlight && stored.runId) {
    // Drop the partial assistant reply: the resumed stream replays it in full.
    const messages = [...stored.messages];
    while (messages.length > 0 && messages[messages.length - 1].role !== "user") {
      messages.pop();
    }
    return { key: stored.runId, chatId: stored.runId, messages, resume: true };
  }
  const id = crypto.randomUUID();
  return { key: id, chatId: id, messages: stored.messages, resume: false };
}

function PartView({
  part,
  streaming,
}: {
  part: AdminMessagePart;
  streaming: boolean;
}) {
  switch (part.type) {
    case "text":
      return part.text ? (
        <MessageResponse isAnimating={streaming}>{part.text}</MessageResponse>
      ) : null;
    case "tool-bash":
      return <BashToolPart part={part} />;
    case "tool-saveMemory":
      return <SaveMemoryToolPart part={part} />;
    case "tool-getSupportTickets":
    case "tool-getReturnsHistory":
    case "tool-getInventoryStock":
    case "tool-getSalesAnalytics":
    case "tool-searchProducts":
    case "tool-getAllCategories":
      return <DataToolPart part={part} />;
    default:
      return null;
  }
}

function AdminChatSession({
  init,
  onNewConversation,
}: {
  init: SessionInit;
  onNewConversation: () => void;
}) {
  const [input, setInput] = useState("");
  const runIdRef = useRef<string | null>(init.resume ? init.chatId : null);
  const savedInFlightRef = useRef(false);

  const transport = useMemo(
    () =>
      new WorkflowChatTransport<AdminUIMessage>({
        api: API,
        maxConsecutiveErrors: 5,
        onChatSendMessage: (response) => {
          const runId = response.headers.get("x-workflow-run-id");
          if (runId) runIdRef.current = runId;
        },
      }),
    [],
  );

  const { messages, sendMessage, status, stop, error, regenerate, clearError } =
    useChat<AdminUIMessage>({
      id: init.chatId,
      messages: init.messages,
      transport,
      resume: init.resume,
    });

  const busy = status === "submitted" || status === "streaming";

  // Persist for refresh recovery. While streaming, write once (to record the
  // run id) instead of on every chunk.
  useEffect(() => {
    if (messages.length === 0) return;
    if (status === "streaming" && savedInFlightRef.current) return;
    savedInFlightRef.current = status === "streaming";
    saveAdminSession({
      runId: runIdRef.current,
      messages,
      inFlight: busy,
    });
  }, [messages, status, busy]);

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busy) return;
      if (error) clearError();
      // A new turn gets a new run; never resume the previous one.
      runIdRef.current = null;
      void sendMessage({ text: trimmed });
      setInput("");
    },
    [busy, error, clearError, sendMessage],
  );

  const handleSubmit = (message: PromptInputMessage) => send(message.text);

  const lastMessage = messages[messages.length - 1];
  const waitingForReply =
    status === "submitted" ||
    (status === "streaming" && lastMessage?.role === "user");

  const announcement = error
    ? "The agent hit an error."
    : busy
      ? "The agent is working."
      : messages.length > 0
        ? "Response ready."
        : "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <p className="text-muted-foreground text-xs">
          Read-only access to support, returns, inventory and sales.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            stop();
            onNewConversation();
          }}
          disabled={messages.length === 0}
          aria-label="Start a new conversation"
        >
          <RotateCcwIcon className="size-4" aria-hidden="true" />
          New conversation
        </Button>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      <Conversation className="flex-1">
        <ConversationContent aria-label="Conversation with the admin agent">
          {messages.length === 0 ? (
            <ConversationEmptyState
              icon={<BotIcon className="size-8" aria-hidden="true" />}
              title="Store admin agent"
              description="Ask about support tickets, returns, inventory and sales. Answers use live store data."
            />
          ) : (
            messages.map((message, index) => {
              const isLast = index === messages.length - 1;
              return (
                <Message key={message.id} from={message.role}>
                  <MessageContent>
                    {message.parts.map((part, i) => (
                      <PartView
                        key={`${message.id}-${i}`}
                        part={part}
                        streaming={busy && isLast && i === message.parts.length - 1}
                      />
                    ))}
                  </MessageContent>
                </Message>
              );
            })
          )}

          {waitingForReply ? (
            <div role="status" aria-live="polite" className="text-sm">
              <Shimmer as="span">Thinking…</Shimmer>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm"
            >
              <TriangleAlertIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                Something went wrong while answering. You can retry or start a new
                conversation.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  clearError();
                  void regenerate();
                }}
              >
                Retry
              </Button>
            </div>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="flex flex-col gap-3 border-t p-3">
        <Suggestions aria-label="Suggested questions">
          {SUGGESTIONS.map((s) => (
            <Suggestion key={s} suggestion={s} onClick={send} disabled={busy} />
          ))}
        </Suggestions>
        <PromptInput onSubmit={handleSubmit}>
          <PromptInputBody>
            <PromptInputTextarea
              value={input}
              onChange={(e) => setInput(e.currentTarget.value)}
              placeholder="Ask the admin agent…"
              aria-label="Message the admin agent"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools />
            <PromptInputSubmit
              status={status}
              onStop={stop}
              disabled={!busy && !input.trim()}
            />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}

export function AdminAgentChat() {
  // Stored state is read after mount to keep server and client markup equal.
  const [session, setSession] = useState<SessionInit | null>(null);

  useEffect(() => {
    setSession(restoreSession());
  }, []);

  const handleNewConversation = useCallback(() => {
    clearAdminSession();
    setSession(freshSession());
  }, []);

  if (!session) {
    return <div className="h-full" aria-busy="true" />;
  }

  return (
    <AdminChatSession
      key={session.key}
      init={session}
      onNewConversation={handleNewConversation}
    />
  );
}

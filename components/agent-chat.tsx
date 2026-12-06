"use client";

import { useChat } from "@ai-sdk/react";
import { WorkflowChatTransport } from "@ai-sdk/workflow/client";
import { MessageSquareIcon, PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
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
  createChat,
  discardChat,
  loadChat,
  saveMessages,
  saveRunId,
  type StoredChat,
} from "@/components/shopping/chat-storage";
import { ToolFailure } from "@/components/shopping/tool-failure";
import { isToolPart, ShoppingToolPart } from "@/components/shopping/tool-part";
import { Button } from "@/components/ui/button";
import type { ShoppingUIMessage } from "@/lib/tools/shopping";

const CHAT_API = "/api/chat";

const STARTER_SUGGESTIONS = [
  "Show me hoodies",
  "What categories do you have?",
  "I want to return order 11111",
];

export function AgentChat() {
  // Browser storage is read after mount so server and client markup match.
  const [chat, setChat] = useState<StoredChat | null>(null);

  useEffect(() => {
    setChat(loadChat());
  }, []);

  if (!chat) {
    return <div className="h-full" aria-busy="true" aria-label="Loading chat" />;
  }

  return (
    <ChatSession
      key={chat.chatId}
      initial={chat}
      onNewChat={() => {
        discardChat(chat.chatId);
        setChat(createChat());
      }}
    />
  );
}

function ChatSession({
  initial,
  onNewChat,
}: {
  initial: StoredChat;
  onNewChat: () => void;
}) {
  const { chatId } = initial;
  const [input, setInput] = useState("");
  const runIdRef = useRef<string | null>(initial.runId);

  const transport = useMemo(
    () =>
      new WorkflowChatTransport<ShoppingUIMessage>({
        api: CHAT_API,
        maxConsecutiveErrors: 5,
        onChatSendMessage: (response) => {
          runIdRef.current = response.headers.get("x-workflow-run-id");
          saveRunId(chatId, runIdRef.current);
        },
        onChatEnd: () => {
          runIdRef.current = null;
          saveRunId(chatId, null);
        },
        // useChat reconnects with the chat id; the stream route is keyed by
        // the workflow run id, so point the request at the stored run.
        prepareReconnectToStreamRequest: ({ api }) => ({
          api: runIdRef.current
            ? `${CHAT_API}/${encodeURIComponent(runIdRef.current)}/stream`
            : api,
        }),
      }),
    [chatId],
  );

  const { messages, sendMessage, status, error, stop, regenerate } =
    useChat<ShoppingUIMessage>({
      id: chatId,
      messages: initial.messages,
      transport,
      // Page refresh while a run was in flight: reconnect instead of re-asking.
      resume: Boolean(initial.runId),
      onError: () => {
        // A failed run (or a run that no longer exists) must not be resumed again.
        runIdRef.current = null;
        saveRunId(chatId, null);
      },
    });

  // Persist the transcript; skipped mid-stream to avoid a write per chunk.
  useEffect(() => {
    if (status === "streaming") return;
    saveMessages(chatId, messages);
  }, [chatId, messages, status]);

  const isGenerating = status === "submitted" || status === "streaming";

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isGenerating) return;
    void sendMessage({ text: trimmed });
    setInput("");
  };

  const handleSubmit = (message: PromptInputMessage) => send(message.text);

  const handleStop = () => {
    // The server run keeps going; just stop following it and forget it.
    runIdRef.current = null;
    saveRunId(chatId, null);
    void stop();
  };

  const last = messages.at(-1);
  const awaitingContent =
    status === "submitted" ||
    (status === "streaming" &&
      (last?.role !== "assistant" || last.parts.length === 0));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-end border-b px-3 py-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Start a new chat"
          disabled={messages.length === 0 && !isGenerating}
          onClick={() => {
            void stop();
            onNewChat();
          }}
        >
          <PlusIcon className="size-4" aria-hidden />
          New chat
        </Button>
      </div>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 ? (
            <ConversationEmptyState>
              <div className="flex flex-col items-center gap-4">
                <MessageSquareIcon
                  className="size-8 text-muted-foreground"
                  aria-hidden
                />
                <div className="space-y-1">
                  <h3 className="text-sm font-medium">How can I help?</h3>
                  <p className="text-sm text-muted-foreground">
                    Ask about products or start a return.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {STARTER_SUGGESTIONS.map((text) => (
                    <Suggestion key={text} suggestion={text} onClick={send} />
                  ))}
                </div>
              </div>
            </ConversationEmptyState>
          ) : (
            messages.map((message) => (
              <Message key={message.id} from={message.role}>
                <MessageContent className="min-w-0">
                  {message.parts.map((part, i) => {
                    if (part.type === "text") {
                      return message.role === "user" ? (
                        <p key={i} className="whitespace-pre-wrap">
                          {part.text}
                        </p>
                      ) : (
                        <MessageResponse key={i}>{part.text}</MessageResponse>
                      );
                    }
                    if (isToolPart(part)) {
                      return (
                        <ShoppingToolPart
                          key={part.toolCallId}
                          part={part}
                        />
                      );
                    }
                    return null;
                  })}
                </MessageContent>
              </Message>
            ))
          )}

          {awaitingContent && (
            <Shimmer as="p" className="text-sm">
              Thinking…
            </Shimmer>
          )}

          {status === "error" && (
            <div className="space-y-2">
              <ToolFailure message="Something went wrong while answering. Please try again." />
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Retry the last message"
                onClick={() => void regenerate()}
              >
                Retry
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton aria-label="Scroll to latest message" />
      </Conversation>

      <p className="sr-only" role="status" aria-live="polite">
        {isGenerating ? "The assistant is working." : "The assistant is ready."}
      </p>

      <div className="border-t p-3">
        <PromptInput onSubmit={handleSubmit}>
          <PromptInputBody>
            <PromptInputTextarea
              aria-label="Message the shopping assistant"
              value={input}
              onChange={(e) => setInput(e.currentTarget.value)}
              placeholder="Ask about products or returns"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools />
            <PromptInputSubmit
              status={status}
              onStop={handleStop}
              disabled={!isGenerating && !input.trim()}
            />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  );
}

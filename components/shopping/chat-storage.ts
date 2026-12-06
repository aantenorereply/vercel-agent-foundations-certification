import type { ShoppingUIMessage } from "@/lib/tools/shopping";

/**
 * Browser persistence for the shopping chat. The active chat id has one key;
 * each chat stores its messages and the id of its in-flight workflow run under
 * separate keys, so run bookkeeping never rewrites the transcript.
 */
const PREFIX = "shopping-chat:v1";
const ACTIVE_KEY = `${PREFIX}:active`;
const messagesKey = (chatId: string) => `${PREFIX}:${chatId}:messages`;
const runKey = (chatId: string) => `${PREFIX}:${chatId}:run`;

export type StoredChat = {
  chatId: string;
  messages: ShoppingUIMessage[];
  /** Set while a run has not delivered its `finish` chunk. */
  runId: string | null;
};

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable or full: the chat still works, it just won't persist.
  }
}

const newChatId = () => crypto.randomUUID();

export function createChat(): StoredChat {
  const chatId = newChatId();
  write(ACTIVE_KEY, chatId);
  return { chatId, messages: [], runId: null };
}

export function loadChat(): StoredChat {
  const chatId = read(ACTIVE_KEY);
  if (!chatId) return createChat();

  let messages: ShoppingUIMessage[] = [];
  try {
    const parsed = JSON.parse(read(messagesKey(chatId)) ?? "[]");
    if (Array.isArray(parsed)) messages = parsed;
  } catch {
    messages = [];
  }

  const runId = read(runKey(chatId));
  // A run in flight replays its whole response on reconnect, so drop the
  // partial assistant message saved before the refresh to avoid duplicates.
  if (runId && messages.at(-1)?.role === "assistant") {
    messages = messages.slice(0, -1);
  }
  return { chatId, messages, runId };
}

export const saveMessages = (chatId: string, messages: ShoppingUIMessage[]) =>
  write(messagesKey(chatId), JSON.stringify(messages));

export const saveRunId = (chatId: string, runId: string | null) =>
  write(runKey(chatId), runId);

export function discardChat(chatId: string) {
  write(messagesKey(chatId), null);
  write(runKey(chatId), null);
}

import type { AdminUIMessage } from "./types";

const STORAGE_KEY = "admin-agent-chat:v1";

export type StoredAdminSession = {
  /** Workflow run of the latest turn, used to resume after a refresh. */
  runId: string | null;
  messages: AdminUIMessage[];
  /** True while a turn was still streaming when the session was saved. */
  inFlight: boolean;
};

export function loadAdminSession(): StoredAdminSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAdminSession>;
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) return null;
    return {
      runId: typeof parsed.runId === "string" ? parsed.runId : null,
      messages: parsed.messages,
      inFlight: parsed.inFlight === true,
    };
  } catch {
    return null;
  }
}

export function saveAdminSession(session: StoredAdminSession): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage full or unavailable: persistence is best effort.
  }
}

export function clearAdminSession(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

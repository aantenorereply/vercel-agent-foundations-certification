import { createModelCallToUIChunkTransform } from "@ai-sdk/workflow";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { start } from "workflow/api";
import { isAdminRequest, unauthorizedResponse } from "@/lib/admin-session";
import { SANDBOX_MEMORY_PATH, readSandboxFile } from "@/lib/sandbox";
import { adminChat } from "@/lib/workflows/admin-chat-flow";

const MAX_MESSAGES = 200;
/** Memory prompt budget; the newest notes (end of file) win when exceeded. */
const MAX_MEMORY_CHARS = 6_000;
const NO_MEMORY = "No saved memory yet.";
const MEMORY_UNAVAILABLE =
  "Saved memory could not be loaded for this turn; continue without it and do not claim to remember earlier preferences.";

/** Loads MEMORY.md on the server so recall never depends on the model. */
async function loadMemory(): Promise<string> {
  try {
    const content = (await readSandboxFile(SANDBOX_MEMORY_PATH))?.trim();
    if (!content) return NO_MEMORY;
    return content.length > MAX_MEMORY_CHARS
      ? content.slice(-MAX_MEMORY_CHARS)
      : content;
  } catch {
    return MEMORY_UNAVAILABLE;
  }
}

export async function POST(request: Request) {
  if (!(await isAdminRequest())) return unauthorizedResponse();

  let messages: UIMessage[];
  try {
    ({ messages } = (await request.json()) as { messages: UIMessage[] });
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return Response.json({ error: "`messages` must be a non-empty array." }, { status: 400 });
  }

  const memory = await loadMemory();
  const today = new Date().toISOString().slice(0, 10);
  const run = await start(adminChat, [messages, memory, today]);

  return createUIMessageStreamResponse({
    stream: run.readable.pipeThrough(createModelCallToUIChunkTransform()),
    headers: { "x-workflow-run-id": run.runId },
  });
}

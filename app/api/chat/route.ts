import { createModelCallToUIChunkTransform } from "@ai-sdk/workflow";
import { createUIMessageStreamResponse, type UIMessage } from "ai";
import { start } from "workflow/api";
import { shoppingChat } from "@/lib/workflows/chat-flow";

/** Bounds the conversation a single request can replay into a run. */
const MAX_MESSAGES = 100;

export async function POST(request: Request) {
  let messages: UIMessage[];
  try {
    ({ messages } = await request.json());
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return Response.json({ error: "messages is required." }, { status: 400 });
  }

  const run = await start(shoppingChat, [messages]);

  return createUIMessageStreamResponse({
    stream: run.readable.pipeThrough(createModelCallToUIChunkTransform()),
    headers: { "x-workflow-run-id": run.runId },
  });
}

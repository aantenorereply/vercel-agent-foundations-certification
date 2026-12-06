import { chatStreamResponse } from "@/lib/workflows/chat-stream";

/** Reconnect to an in-flight (or finished) shopping chat run. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return chatStreamResponse(request, id, "shoppingChat");
}

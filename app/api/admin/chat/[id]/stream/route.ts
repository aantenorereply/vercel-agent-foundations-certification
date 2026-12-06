import { isAdminRequest, unauthorizedResponse } from "@/lib/admin-session";
import { chatStreamResponse } from "@/lib/workflows/chat-stream";

/** Reconnect to an in-flight (or finished) admin chat run. Admin only. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest())) return unauthorizedResponse();
  const { id } = await params;
  return chatStreamResponse(request, id, "adminChat");
}

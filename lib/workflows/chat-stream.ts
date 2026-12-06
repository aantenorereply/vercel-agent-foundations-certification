import { createModelCallToUIChunkTransform } from "@ai-sdk/workflow";
import { createUIMessageStreamResponse } from "ai";
import { getRun } from "workflow/api";

/**
 * Replays a chat run's durable stream for reconnecting clients.
 *
 * Only runs of the expected workflow are served, so a run id from one agent
 * (e.g. an admin run, whose stream holds back-office data) cannot be replayed
 * through another agent's endpoint. Unknown or foreign runs get the same 404.
 */
export async function chatStreamResponse(
  request: Request,
  runId: string,
  workflowFunctionName: string,
): Promise<Response> {
  const startIndex = Number(
    new URL(request.url).searchParams.get("startIndex") ?? "0",
  );
  if (!Number.isSafeInteger(startIndex) || startIndex < 0) {
    return Response.json(
      { error: "startIndex must be a non-negative integer." },
      { status: 400 },
    );
  }

  const notFound = () =>
    Response.json({ error: "Chat run not found." }, { status: 404 });

  try {
    const run = getRun(runId);
    if (!(await run.exists)) return notFound();
    const name = await run.workflowName;
    if (!isWorkflow(name, workflowFunctionName)) return notFound();

    // The durable stream stores raw model parts: replay from 0 and let the
    // transform skip the UI chunks the client already has.
    const stream = run
      .getReadable({ startIndex: 0 })
      .pipeThrough(createModelCallToUIChunkTransform({ uiStartIndex: startIndex }));
    return createUIMessageStreamResponse({
      stream,
      headers: { "x-workflow-run-id": runId },
    });
  } catch {
    return notFound();
  }
}

/** Workflow names are path-qualified ids ending with the function name. */
function isWorkflow(name: string, functionName: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9_$])${functionName}$`).test(name);
}

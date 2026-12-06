import { FatalError } from "workflow";
import {
  ApiRequestError,
  createReturn,
  notifyReturnInProcess,
  preauthorizeRefund,
} from "@/lib/api";
import { isTransient } from "@/lib/tools/result";

export type ReturnItem = { productId: string; quantity: number };

export type ProcessReturnInput = {
  orderId: string;
  items: ReturnItem[];
  reason: string;
};

export type ProcessReturnResult = {
  returnId: string;
  refund: { amount: number; currency: string };
};

/**
 * Transient API failures are rethrown so the runtime retries the step with its
 * default policy. Anything else (400/404/422, unexpected errors) can never
 * succeed on retry, so it becomes a FatalError.
 */
function toStepError(error: unknown): Error {
  if (isTransient(error)) return error as Error;
  const message =
    error instanceof ApiRequestError && error.message
      ? error.message
      : "The return step failed.";
  return new FatalError(message);
}

async function notifyCustomerStep(orderId: string): Promise<void> {
  "use step";
  try {
    await notifyReturnInProcess(orderId);
  } catch (error) {
    throw toStepError(error);
  }
}

async function preauthorizeRefundStep(
  orderId: string,
): Promise<{ amount: number; currency: string }> {
  "use step";
  try {
    const { amount, currency } = await preauthorizeRefund(orderId);
    return { amount, currency };
  } catch (error) {
    throw toStepError(error);
  }
}

async function fileReturnStep(
  input: ProcessReturnInput,
): Promise<{ returnId: string }> {
  "use step";
  try {
    const created = await createReturn(input);
    return { returnId: created.id };
  } catch (error) {
    throw toStepError(error);
  }
}

/**
 * Return processing: notify the customer, pre-authorize the refund, file the
 * return. Each step's result is persisted by the workflow runtime, so when a
 * later step fails and is retried, completed earlier steps are replayed from
 * the event log and their side effects (email, refund hold) do not run twice.
 */
export async function processReturn(
  input: ProcessReturnInput,
): Promise<ProcessReturnResult> {
  "use workflow";

  await notifyCustomerStep(input.orderId);
  const refund = await preauthorizeRefundStep(input.orderId);
  const { returnId } = await fileReturnStep(input);

  return { returnId, refund };
}

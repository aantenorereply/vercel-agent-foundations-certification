import {
  tool,
  type InferUITools,
  type UIDataTypes,
  type UIMessage,
} from "ai";
import { getRun, start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { z } from "zod";
import { getOrder } from "@/lib/api";
import { processReturn, type ReturnItem } from "@/lib/workflows/return-flow";
import { catalogTools } from "./catalog";
import { fail, guarded, type ToolResult } from "./result";

/** How long a filed return keeps blocking duplicate filings for its order. */
const RETURN_DEDUPE_RETENTION = "30 days";

export const returnOrderInput = z.object({
  orderId: z
    .string()
    .trim()
    .regex(/^\d{5}$/, "Order ids are 5 digits, e.g. 11111.")
    .describe("5-digit order id, e.g. 11111."),
  reason: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .describe("Why the customer is returning the items."),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(100),
        quantity: z.number().int().min(1),
      }),
    )
    .optional()
    .describe("Items to return. Omit to return every item of the order."),
});

export type ReturnOrderResult = ToolResult<{
  status: "filed" | "already_filed";
  orderId: string;
  returnRunId: string;
  items: ReturnItem[];
  message: string;
}>;

export async function returnOrderStep(
  input: z.infer<typeof returnOrderInput>,
): Promise<ReturnOrderResult> {
  "use step";
  return guarded(async () => {
    const order = await getOrder(input.orderId);

    if (order.status !== "fulfilled") {
      const why =
        order.status === "paid"
          ? "it has not shipped yet, so it cannot be returned"
          : "it was cancelled";
      return fail(
        "ORDER_NOT_RETURNABLE",
        `Order ${order.id} cannot be returned: ${why}.`,
      );
    }

    const owned = new Map(order.items.map((i) => [i.productId, i.quantity]));
    // Merge repeated product ids so quantities are checked per product.
    const requested = new Map<string, number>();
    for (const i of input.items?.length ? input.items : order.items) {
      requested.set(i.productId, (requested.get(i.productId) ?? 0) + i.quantity);
    }
    const items: ReturnItem[] = [...requested].map(([productId, quantity]) => ({
      productId,
      quantity,
    }));

    for (const item of items) {
      const max = owned.get(item.productId);
      if (max === undefined) {
        return fail(
          "ITEM_NOT_IN_ORDER",
          `Product ${item.productId} is not part of order ${order.id}.`,
        );
      }
      if (item.quantity > max) {
        return fail(
          "QUANTITY_TOO_HIGH",
          `Order ${order.id} contains only ${max} of product ${item.productId}.`,
        );
      }
    }

    // One return per order: the start hook token is owned by a single run, so
    // a repeated call (model retry, step retry, second request) is refused
    // here instead of filing a second return.
    try {
      const run = await start(
        processReturn,
        [{ orderId: order.id, items, reason: input.reason }],
        {
          hook: {
            token: `return:${order.id}`,
            minRetention: RETURN_DEDUPE_RETENTION,
          },
        },
      );
      return {
        ok: true,
        status: "filed",
        orderId: order.id,
        returnRunId: run.runId,
        items,
        message:
          "Return filed. The customer is being notified and the refund decision will arrive later.",
      };
    } catch (error) {
      if (HookConflictError.is(error) && error.conflictingRunId) {
        // A previous attempt that failed did not file anything: say so
        // instead of reporting the return as filed.
        const previous = await getRun(error.conflictingRunId).status.catch(() => null);
        if (previous === "failed" || previous === "cancelled") {
          return fail(
            "RETURN_FAILED",
            `An earlier return request for order ${order.id} could not be completed. Please contact support.`,
          );
        }
        return {
          ok: true,
          status: "already_filed",
          orderId: order.id,
          returnRunId: error.conflictingRunId,
          items,
          message: "A return for this order was already filed. Nothing new was filed.",
        };
      }
      throw error;
    }
  });
}

export const returnOrder = tool({
  description:
    "File a return for a fulfilled order. Only call after the customer gave an order id and a reason. Never call twice for the same order.",
  inputSchema: returnOrderInput,
  execute: returnOrderStep,
});

export const shoppingTools = {
  ...catalogTools,
  returnOrder,
};

export type ShoppingTools = typeof shoppingTools;
export type ShoppingToolSet = InferUITools<ShoppingTools>;

/** UI message type with typed tool parts, used by the chat client. */
export type ShoppingUIMessage = UIMessage<unknown, UIDataTypes, ShoppingToolSet>;

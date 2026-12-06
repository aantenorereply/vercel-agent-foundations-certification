import { CheckCircle2Icon } from "lucide-react";
import type { ReturnOrderResult } from "@/lib/tools/shopping";

type Filed = Extract<ReturnOrderResult, { ok: true }>;

export function ReturnStatus({ result }: { result: Filed }) {
  const already = result.status === "already_filed";
  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border bg-card p-3 text-sm"
    >
      <div className="flex items-center gap-2 font-medium">
        <CheckCircle2Icon
          className="size-4 text-emerald-600 dark:text-emerald-400"
          aria-hidden
        />
        {already
          ? `Return already filed for order ${result.orderId}`
          : `Return filed for order ${result.orderId}`}
      </div>
      <ul className="list-inside list-disc text-xs text-muted-foreground">
        {result.items.map((item) => (
          <li key={item.productId}>
            {item.quantity} x {item.productId}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        The refund decision will arrive later. We will let you know by email.
      </p>
    </div>
  );
}

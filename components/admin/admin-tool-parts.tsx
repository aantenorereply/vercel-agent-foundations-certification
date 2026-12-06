"use client";

import { BookmarkCheckIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CodeBlock } from "@/components/ai-elements/code-block";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AdminDataToolPart, AdminToolPart } from "./types";

type ToolState = AdminDataToolPart["state"];

const isRunning = (state: ToolState) =>
  state === "input-streaming" || state === "input-available";

function Alert({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive",
        className,
      )}
    >
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
    </div>
  );
}

function Progress({ children }: { children: string }) {
  return (
    <div role="status" aria-live="polite" className="mb-4 text-sm">
      <Shimmer as="span">{children}</Shimmer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// bash
// ---------------------------------------------------------------------------

export function BashToolPart({ part }: { part: AdminToolPart<"bash"> }) {
  const command = part.input?.command;
  const output = part.state === "output-available" ? part.output : undefined;
  const running = isRunning(part.state);

  // A non-zero exit or a sandbox failure is shown as an error, not "Completed".
  const failed = part.state === "output-error" || (output !== undefined && !output.ok);
  const headerState: ToolState = failed ? "output-error" : part.state;

  return (
    <Tool defaultOpen>
      <ToolHeader
        type={part.type}
        state={headerState}
        title={part.input?.explanation || "Run in sandbox"}
      />
      <ToolContent>
        {command ? <CodeBlock code={command} language="bash" /> : null}

        {running ? <Progress>Running in sandbox…</Progress> : null}

        {output && "exitCode" in output ? (
          <>
            {output.stdout ? (
              <section aria-label="Standard output" className="space-y-2">
                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  Output
                </h4>
                <CodeBlock code={output.stdout} language="log" />
              </section>
            ) : null}
            {!output.ok ? (
              <Alert>
                <p className="font-medium">Command failed (exit code {output.exitCode})</p>
                {output.stderr ? (
                  <CodeBlock code={output.stderr} language="log" />
                ) : null}
              </Alert>
            ) : output.stderr ? (
              <section aria-label="Standard error" className="space-y-2">
                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  Warnings
                </h4>
                <CodeBlock code={output.stderr} language="log" />
              </section>
            ) : null}
            {output.truncated ? (
              <p className="text-muted-foreground text-xs">Output was truncated.</p>
            ) : null}
          </>
        ) : null}

        {output && "message" in output ? <Alert>{output.message}</Alert> : null}

        {part.state === "output-error" ? <Alert>{part.errorText}</Alert> : null}
      </ToolContent>
    </Tool>
  );
}

// ---------------------------------------------------------------------------
// saveMemory
// ---------------------------------------------------------------------------

export function SaveMemoryToolPart({ part }: { part: AdminToolPart<"saveMemory"> }) {
  if (isRunning(part.state)) return <Progress>Saving to memory…</Progress>;

  if (part.state === "output-error" || (part.output && !part.output.ok)) {
    return (
      <Alert className="mb-4">
        <p>
          Could not save to memory
          {part.state === "output-available" && !part.output.ok
            ? `: ${part.output.message}`
            : "."}
        </p>
      </Alert>
    );
  }

  const note = part.state === "output-available" && part.output.ok ? part.output.note : null;
  return (
    <div
      role="status"
      className="mb-4 inline-flex max-w-full items-center gap-1.5 rounded-full border bg-muted/50 px-3 py-1 text-xs"
    >
      <BookmarkCheckIcon className="size-3.5 shrink-0 text-green-600" aria-hidden="true" />
      <span className="font-medium">Saved to memory</span>
      {note ? <span className="truncate text-muted-foreground">{note}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Data tools
// ---------------------------------------------------------------------------

const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const dayYearFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatRange(from: string, to: string): string {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
  return `${dayFormat.format(start)} – ${dayYearFormat.format(end)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function runningLabel(part: AdminDataToolPart): string {
  switch (part.type) {
    case "tool-getSupportTickets":
      return "Fetching support tickets…";
    case "tool-getReturnsHistory":
      return "Fetching returns…";
    case "tool-getInventoryStock":
      return "Checking inventory…";
    case "tool-getSalesAnalytics":
      return "Fetching sales data…";
    case "tool-searchProducts":
      return "Searching the catalog…";
    case "tool-getAllCategories":
      return "Loading categories…";
  }
}

/** Friendly one-line summary of a finished data tool call. */
function doneLabel(part: AdminDataToolPart): string {
  switch (part.type) {
    case "tool-getSupportTickets": {
      if (part.state !== "output-available" || !part.output.ok) return "Support tickets";
      const { count, meta } = part.output;
      return `Fetched ${plural(count, "support ticket", "support tickets")} (${formatRange(meta.from, meta.to)})`;
    }
    case "tool-getReturnsHistory": {
      if (part.state !== "output-available" || !part.output.ok) return "Returns";
      const { count, meta } = part.output;
      return `Fetched ${plural(count, "return", "returns")} (${formatRange(meta.from, meta.to)})`;
    }
    case "tool-getInventoryStock": {
      if (part.state !== "output-available" || !part.output.ok) return "Inventory";
      const { count, meta } = part.output;
      const p = meta.pagination;
      return `Fetched ${plural(count, "stock entry", "stock entries")} (page ${p.page} of ${p.totalPages || 1}, ${p.total} total)`;
    }
    case "tool-getSalesAnalytics": {
      if (part.state !== "output-available" || !part.output.ok) return "Sales";
      const { count, meta } = part.output;
      const revenue = formatPrice(meta.totals.revenue, meta.currency);
      return `Fetched sales for ${plural(count, "product", "products")} (${formatRange(meta.from, meta.to)}), revenue ${revenue}`;
    }
    case "tool-searchProducts": {
      if (part.state !== "output-available" || !part.output.ok) return "Product search";
      return `Found ${plural(part.output.products.length, "product", "products")}`;
    }
    case "tool-getAllCategories": {
      if (part.state !== "output-available" || !part.output.ok) return "Categories";
      return `Loaded ${plural(part.output.categories.length, "category", "categories")}`;
    }
  }
}

export function DataToolPart({ part }: { part: AdminDataToolPart }) {
  if (isRunning(part.state)) return <Progress>{runningLabel(part)}</Progress>;

  const failure =
    part.state === "output-error"
      ? part.errorText
      : part.state === "output-available" && !part.output.ok
        ? part.output.message
        : null;
  const headerState: ToolState = failure ? "output-error" : part.state;

  return (
    <Tool>
      <ToolHeader
        type={part.type}
        state={headerState}
        title={failure ? `${doneLabel(part)}: failed` : doneLabel(part)}
      />
      <ToolContent>
        {failure ? <Alert>{failure}</Alert> : null}
        <ToolInput input={part.input} />
        {part.state === "output-available" && part.output.ok ? (
          <ToolOutput output={part.output} errorText={undefined} />
        ) : null}
      </ToolContent>
    </Tool>
  );
}

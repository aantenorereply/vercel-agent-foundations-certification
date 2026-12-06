import { tool } from "ai";
import { z } from "zod";
import {
  getBackOfficeReturns,
  getBackOfficeSales,
  getBackOfficeStock,
  getBackOfficeSupportTickets,
} from "@/lib/api";
import {
  MEMORY_CATEGORIES,
  SANDBOX_DATA_DIR,
  appendMemory,
  runInSandbox,
  writeSandboxFile,
} from "@/lib/sandbox";
import type {
  BackOfficeDateRangeMeta,
  BackOfficeSalesMeta,
  BackOfficeStockMeta,
  ProductSalesRow,
  Return,
  StockEntry,
  SupportTicket,
} from "@/lib/types";
import { catalogTools } from "./catalog";
import { fail, guarded, type ToolFailure, type ToolResult } from "./result";

/**
 * Admin (back-office) tools. Every `execute` is a workflow step. Data tools
 * write the full API payload into the persistent admin sandbox and return a
 * compact summary plus `dataFile`, so the model can aggregate with `bash`
 * instead of estimating numbers.
 */

/** Rows included in the summary returned to the model. */
const PREVIEW_ROWS = 10;
/** Per-stream cap for bash output returned to the model. */
const MAX_OUTPUT_CHARS = 8_000;
const BASH_TIMEOUT_MS = 60_000;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const dateParam = z
  .string()
  .trim()
  .regex(
    /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/,
    "Use YYYY-MM-DD or an ISO 8601 datetime.",
  );

const fromInput = dateParam
  .optional()
  .describe("Range start (YYYY-MM-DD or ISO 8601). Default: 30 days before `to`.");
const toInput = dateParam
  .optional()
  .describe("Range end (YYYY-MM-DD or ISO 8601). Default: now.");

function truncate(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return {
    text: `${text.slice(0, max)}\n[output truncated: ${text.length - max} more characters]`,
    truncated: true,
  };
}

function shorten(text: string | null | undefined, max = 140): string | null {
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Stores the full payload in the sandbox. Never throws: a sandbox failure is
 * reported as a note so the data tool can still return what it fetched.
 */
const PERSONAL_DATA_KEYS = new Set(["customerEmail", "email"]);

async function persistDataset(
  name: string,
  payload: Record<string, unknown>,
): Promise<{ dataFile?: string; note?: string }> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const suffix = Math.random().toString(36).slice(2, 6);
  const dataFile = `${SANDBOX_DATA_DIR}/${name}-${stamp}-${suffix}.json`;
  try {
    await writeSandboxFile(
      dataFile,
      JSON.stringify(
        { tool: name, fetchedAt: new Date().toISOString(), ...payload },
        // Aggregations never need customer contact data: keep it out of the sandbox.
        (key, value) => (PERSONAL_DATA_KEYS.has(key) ? undefined : value),
      ),
    );
    return { dataFile };
  } catch {
    return {
      note: "The full data could not be written to the sandbox, so bash cannot read it. Only the preview rows are available.",
    };
  }
}

// ---------------------------------------------------------------------------
// Support tickets
// ---------------------------------------------------------------------------

export const getSupportTicketsInput = z.object({
  from: fromInput,
  to: toInput,
  status: z.enum(["open", "pending", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  category: z
    .enum([
      "shipping",
      "returns",
      "product_quality",
      "sizing",
      "billing",
      "payment",
      "account",
      "other",
    ])
    .optional(),
  assignee: z
    .string()
    .trim()
    .max(50)
    .optional()
    .describe("Staff username. Unassigned tickets are excluded when set."),
  limit: z.number().int().min(1).max(500).default(200),
});

type TicketPreview = Pick<
  SupportTicket,
  "id" | "subject" | "status" | "priority" | "category" | "assignee" | "relatedOrderId" | "createdAt"
>;

export type DatasetSummary<Row, Meta> = {
  count: number;
  meta: Meta;
  preview: Row[];
  /** True when the row count reached the requested limit: more may exist. */
  mayHaveMore: boolean;
  /** Absolute sandbox path of the full JSON payload (`{ meta, data }`). */
  dataFile?: string;
  note?: string;
};

export type GetSupportTicketsResult = ToolResult<
  DatasetSummary<TicketPreview, BackOfficeDateRangeMeta>
>;

export async function getSupportTicketsStep(
  input: z.infer<typeof getSupportTicketsInput>,
): Promise<GetSupportTicketsResult> {
  "use step";
  return guarded(async () => {
    const { data, meta } = await getBackOfficeSupportTickets(input);
    const stored = await persistDataset("support-tickets", { params: input, meta, data });
    return {
      ok: true,
      count: data.length,
      meta,
      mayHaveMore: data.length >= input.limit,
      preview: data.slice(0, PREVIEW_ROWS).map((t) => ({
        id: t.id,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        category: t.category,
        assignee: t.assignee,
        relatedOrderId: t.relatedOrderId,
        createdAt: t.createdAt,
      })),
      ...stored,
    };
  });
}

// ---------------------------------------------------------------------------
// Returns
// ---------------------------------------------------------------------------

export const getReturnsHistoryInput = z.object({
  from: fromInput,
  to: toInput,
  status: z.enum(["pending", "processing", "completed"]).optional(),
  decision: z.enum(["approved", "rejected", "needs_info"]).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

type ReturnPreview = Pick<
  Return,
  "id" | "orderId" | "status" | "decision" | "refundAmount" | "items" | "createdAt"
> & { reason: string | null };

export type GetReturnsHistoryResult = ToolResult<
  DatasetSummary<ReturnPreview, BackOfficeDateRangeMeta>
>;

export async function getReturnsHistoryStep(
  input: z.infer<typeof getReturnsHistoryInput>,
): Promise<GetReturnsHistoryResult> {
  "use step";
  return guarded(async () => {
    const { data, meta } = await getBackOfficeReturns(input);
    const stored = await persistDataset("returns", { params: input, meta, data });
    return {
      ok: true,
      count: data.length,
      meta,
      mayHaveMore: data.length >= input.limit,
      preview: data.slice(0, PREVIEW_ROWS).map((r) => ({
        id: r.id,
        orderId: r.orderId,
        status: r.status,
        decision: r.decision,
        refundAmount: r.refundAmount,
        items: r.items,
        reason: shorten(r.reason),
        createdAt: r.createdAt,
      })),
      ...stored,
    };
  });
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export const getInventoryStockInput = z.object({
  productIds: z
    .array(z.string().trim().min(1).max(100))
    .max(100)
    .optional()
    .describe("Restrict to these product ids (from searchProducts)."),
  lowStock: z
    .boolean()
    .optional()
    .describe("true: only low-stock products (1-5 units). false: exclude them."),
  inStock: z
    .boolean()
    .optional()
    .describe("true: only products with stock. false: only sold-out products."),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(200).default(100),
});

type StockPreview = {
  productId: string;
  name: string;
  category: string;
  stock: number;
  lowStock: boolean;
  inStock: boolean;
};

export type GetInventoryStockResult = ToolResult<
  Omit<DatasetSummary<StockPreview, BackOfficeStockMeta>, "mayHaveMore">
>;

export async function getInventoryStockStep(
  input: z.infer<typeof getInventoryStockInput>,
): Promise<GetInventoryStockResult> {
  "use step";
  return guarded(async () => {
    const { data, meta } = await getBackOfficeStock(input);
    const stored = await persistDataset("inventory-stock", { params: input, meta, data });
    return {
      ok: true,
      count: data.length,
      meta,
      preview: data.slice(0, PREVIEW_ROWS).map((s: StockEntry) => ({
        productId: s.productId,
        name: s.product.name,
        category: s.product.category,
        stock: s.stock,
        lowStock: s.lowStock,
        inStock: s.inStock,
      })),
      ...stored,
    };
  });
}

// ---------------------------------------------------------------------------
// Sales analytics
// ---------------------------------------------------------------------------

export const getSalesAnalyticsInput = z.object({
  from: fromInput,
  to: toInput,
  productId: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Restrict to one product id. Omit for all products."),
});

type SalesPreview = {
  productId: string;
  name: string;
  category: string;
  unitsSold: number;
  ordersCount: number;
  revenue: number;
  currency: string;
};

export type GetSalesAnalyticsResult = ToolResult<
  Omit<DatasetSummary<SalesPreview, BackOfficeSalesMeta>, "mayHaveMore">
>;

export async function getSalesAnalyticsStep(
  input: z.infer<typeof getSalesAnalyticsInput>,
): Promise<GetSalesAnalyticsResult> {
  "use step";
  return guarded(async () => {
    const { data, meta } = await getBackOfficeSales(input);
    const stored = await persistDataset("sales", { params: input, meta, data });
    return {
      ok: true,
      count: data.length,
      meta,
      preview: data.slice(0, PREVIEW_ROWS).map((r: ProductSalesRow) => ({
        productId: r.productId,
        name: r.product.name,
        category: r.product.category,
        unitsSold: r.unitsSold,
        ordersCount: r.ordersCount,
        revenue: r.revenue,
        currency: r.currency,
      })),
      ...stored,
    };
  });
}

// ---------------------------------------------------------------------------
// Sandbox: bash and memory
// ---------------------------------------------------------------------------

export const bashInput = z.object({
  command: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .describe("Shell command, run with `bash -lc` in /vercel/sandbox."),
  explanation: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("One short sentence on what this command computes."),
});

export type BashOutput = {
  /** True only when the command exited with code 0. */
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
};
export type BashResult = BashOutput | ToolFailure;

export async function bashStep(input: z.infer<typeof bashInput>): Promise<BashResult> {
  "use step";
  try {
    const result = await runInSandbox(input.command, { timeoutMs: BASH_TIMEOUT_MS });
    const stdout = truncate(result.stdout, MAX_OUTPUT_CHARS);
    const stderr = truncate(result.stderr, MAX_OUTPUT_CHARS);
    return {
      ok: result.exitCode === 0,
      exitCode: result.exitCode,
      stdout: stdout.text,
      stderr: stderr.text,
      truncated: stdout.truncated || stderr.truncated,
      durationMs: result.durationMs,
    };
  } catch {
    return fail("SANDBOX_UNAVAILABLE", "The sandbox could not run the command. Try again shortly.");
  }
}

export const saveMemoryInput = z.object({
  note: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .describe("One self-contained sentence. No secrets and no raw store data."),
  category: z.enum(MEMORY_CATEGORIES),
});

export type SaveMemoryResult = ToolResult<{ saved: true; note: string; category: string }>;

export async function saveMemoryStep(
  input: z.infer<typeof saveMemoryInput>,
): Promise<SaveMemoryResult> {
  "use step";
  try {
    await appendMemory(input.note, input.category);
    return { ok: true, saved: true, note: input.note, category: input.category };
  } catch {
    return fail("MEMORY_UNAVAILABLE", "The note could not be saved to memory.");
  }
}

// ---------------------------------------------------------------------------
// Tool set
// ---------------------------------------------------------------------------

export const adminTools = {
  getSupportTickets: tool({
    description:
      "Fetch customer support tickets for a date range (default: last 30 days). Returns counts, meta and a few preview rows; the full list is saved to `dataFile` in the sandbox for bash. Read-only.",
    inputSchema: getSupportTicketsInput,
    execute: getSupportTicketsStep,
  }),
  getReturnsHistory: tool({
    description:
      "Fetch product returns for a date range (default: last 30 days; history is about 180 days). refundAmount is integer cents; `order` may be null on historical rows. Full data is saved to `dataFile` for bash. Read-only.",
    inputSchema: getReturnsHistoryInput,
    execute: getReturnsHistoryStep,
  }),
  getInventoryStock: tool({
    description:
      "Fetch current stock levels (paginated). Use lowStock/inStock filters or productIds. Full page is saved to `dataFile` for bash; check meta.pagination for more pages. Read-only.",
    inputSchema: getInventoryStockInput,
    execute: getInventoryStockStep,
  }),
  getSalesAnalytics: tool({
    description:
      "Fetch per-product sales (unitsSold, ordersCount, revenue in integer cents) for a date range (default: last 30 days). meta.totals has overall figures; ordersCount counts an order once per product, so do not sum it across products. Full data is saved to `dataFile` for bash. Read-only.",
    inputSchema: getSalesAnalyticsInput,
    execute: getSalesAnalyticsStep,
  }),
  searchProducts: catalogTools.searchProducts,
  getAllCategories: catalogTools.getAllCategories,
  bash: tool({
    description:
      "Run a shell command in the persistent admin sandbox (cwd /vercel/sandbox, 60s limit). Use it for ALL arithmetic, aggregation, sorting and joins over the JSON files saved by the data tools (data/*.json). Node is installed (prefer `node -e` or a small script); jq may be available. Print only the result you need.",
    inputSchema: bashInput,
    execute: bashStep,
  }),
  saveMemory: tool({
    description:
      "Save a durable note (employee preference, correction, or business context) to persistent memory. Never save secrets or store data.",
    inputSchema: saveMemoryInput,
    execute: saveMemoryStep,
  }),
};

export type AdminTools = typeof adminTools;

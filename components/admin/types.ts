import type { InferUITools, UIDataTypes, UIMessage } from "ai";
import type { AdminTools } from "@/lib/tools/admin";

export type AdminUIMessage = UIMessage<unknown, UIDataTypes, InferUITools<AdminTools>>;
export type AdminMessagePart = AdminUIMessage["parts"][number];

export type AdminToolPart<Name extends keyof AdminTools> = Extract<
  AdminMessagePart,
  { type: `tool-${Name}` }
>;

export type AdminDataToolName =
  | "getSupportTickets"
  | "getReturnsHistory"
  | "getInventoryStock"
  | "getSalesAnalytics"
  | "searchProducts"
  | "getAllCategories";

export type AdminDataToolPart = {
  [Name in AdminDataToolName]: AdminToolPart<Name>;
}[AdminDataToolName];

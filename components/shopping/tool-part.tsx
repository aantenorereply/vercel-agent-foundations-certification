import { Shimmer } from "@/components/ai-elements/shimmer";
import type { ShoppingUIMessage } from "@/lib/tools/shopping";
import { CategoryChips } from "./category-chips";
import { ProductDetailCard } from "./product-detail-card";
import { ProductResults } from "./product-results";
import { ReturnStatus } from "./return-status";
import { ToolFailure } from "./tool-failure";

type Part = ShoppingUIMessage["parts"][number];
type ToolPart = Extract<Part, { type: `tool-${string}` }>;

export const isToolPart = (part: Part): part is ToolPart =>
  part.type.startsWith("tool-");

const PENDING_LABEL: Record<string, string> = {
  "tool-searchProducts": "Searching products…",
  "tool-getAllCategories": "Loading categories…",
  "tool-getProductDetails": "Loading product details…",
  "tool-returnOrder": "Filing your return…",
};

const FAILURE_LABEL: Record<string, string> = {
  "tool-searchProducts": "The product search failed.",
  "tool-getAllCategories": "Categories could not be loaded.",
  "tool-getProductDetails": "Product details could not be loaded.",
  "tool-returnOrder": "The return could not be filed.",
};

export function ShoppingToolPart({ part }: { part: ToolPart }) {
  if (part.state === "output-error" || part.state === "output-denied") {
    return <ToolFailure message={FAILURE_LABEL[part.type] ?? "Something went wrong."} />;
  }
  if (part.state !== "output-available") {
    return (
      <Shimmer as="p" className="text-sm">
        {PENDING_LABEL[part.type] ?? "Working…"}
      </Shimmer>
    );
  }

  if (!part.output.ok) {
    return <ToolFailure message={part.output.message} />;
  }

  switch (part.type) {
    case "tool-searchProducts":
      return <ProductResults products={part.output.products} />;
    case "tool-getProductDetails":
      return <ProductDetailCard product={part.output.product} />;
    case "tool-getAllCategories":
      return <CategoryChips categories={part.output.categories} />;
    case "tool-returnOrder":
      return <ReturnStatus result={part.output} />;
    default:
      return null;
  }
}

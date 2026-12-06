import { tool } from "ai";
import { z } from "zod";
import {
  getCategories,
  getProductById,
  getProductStock,
  getProducts,
} from "@/lib/api";
import type { Category, Product, StockInfo } from "@/lib/types";
import { fail, guarded, type ToolResult } from "./result";

/**
 * Catalog tools shared by the shopping and admin agents. Each `execute` is a
 * workflow step ("use step"), so calls are durable and retried on transient
 * failures.
 */

export type ProductSummary = Pick<
  Product,
  "id" | "slug" | "name" | "price" | "currency" | "category" | "images"
>;

const toSummary = (p: Product): ProductSummary => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  price: p.price,
  currency: p.currency,
  category: p.category,
  images: p.images.slice(0, 1),
});

export const searchProductsInput = z.object({
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Free-text search over name, description and tags. Omit to browse."),
  category: z
    .string()
    .trim()
    .max(50)
    .optional()
    .describe("Category slug from getAllCategories. Omit for all categories."),
  limit: z.number().int().min(1).max(50).default(12),
});

export type SearchProductsResult = ToolResult<{
  products: ProductSummary[];
  query?: string;
  category?: string;
}>;

export async function searchProductsStep(
  input: z.infer<typeof searchProductsInput>,
): Promise<SearchProductsResult> {
  "use step";
  return guarded(async () => {
    const products = await getProducts({
      search: input.query || undefined,
      category: input.category || undefined,
      limit: input.limit,
    });
    return {
      ok: true,
      products: products.map(toSummary),
      query: input.query,
      category: input.category,
    };
  });
}

export type GetAllCategoriesResult = ToolResult<{ categories: Category[] }>;

export async function getAllCategoriesStep(): Promise<GetAllCategoriesResult> {
  "use step";
  return guarded(async () => ({ ok: true, categories: await getCategories() }));
}

export const getProductDetailsInput = z.object({
  product: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("Product id (e.g. hoodie_001) or slug from a search result."),
});

export type ProductDetails = Product & { stock: StockInfo | null };
export type GetProductDetailsResult = ToolResult<{ product: ProductDetails }>;

export async function getProductDetailsStep(
  input: z.infer<typeof getProductDetailsInput>,
): Promise<GetProductDetailsResult> {
  "use step";
  return guarded(async () => {
    const product = await getProductById(input.product);
    if (!product) return fail("NOT_FOUND", `No product matches "${input.product}".`);
    // Stock is best effort: details remain useful if the stock lookup fails.
    const stock = await getProductStock(product.id).catch(() => null);
    return { ok: true, product: { ...product, stock } };
  });
}

export const catalogTools = {
  searchProducts: tool({
    description:
      "Search the product catalog by text and/or category. Call with no arguments to browse the full catalog.",
    inputSchema: searchProductsInput,
    execute: searchProductsStep,
  }),
  getAllCategories: tool({
    description:
      "List the store's current product categories (slug, name, product count). Use slugs from here as category filters.",
    inputSchema: z.object({}),
    execute: getAllCategoriesStep,
  }),
  getProductDetails: tool({
    description:
      "Get full details for one product: description, price, images, tags and live stock.",
    inputSchema: getProductDetailsInput,
    execute: getProductDetailsStep,
  }),
};

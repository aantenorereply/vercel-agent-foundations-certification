import Image from "next/image";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatPrice } from "@/lib/format";
import type { ProductDetails } from "@/lib/tools/catalog";

function stockLabel(stock: ProductDetails["stock"]) {
  if (!stock) return null;
  if (!stock.inStock) return { text: "Out of stock", tone: "text-destructive" };
  if (stock.lowStock) {
    return {
      text: `Low stock (${stock.stock} left)`,
      tone: "text-amber-700 dark:text-amber-400",
    };
  }
  return {
    text: `In stock (${stock.stock})`,
    tone: "text-emerald-700 dark:text-emerald-400",
  };
}

export function ProductDetailCard({ product }: { product: ProductDetails }) {
  const stock = stockLabel(product.stock);
  const images = product.images.slice(0, 3);

  return (
    <article className="overflow-hidden rounded-lg border bg-card">
      {images.length > 0 && (
        <div className="flex gap-1 overflow-x-auto bg-secondary p-1">
          {images.map((src, i) => (
            <div
              key={src}
              className="relative aspect-square w-32 shrink-0 overflow-hidden rounded-md"
            >
              <Image
                src={src}
                alt={`${product.name}, image ${i + 1}`}
                fill
                sizes="128px"
                className="object-cover"
              />
            </div>
          ))}
        </div>
      )}
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold">{product.name}</h3>
          <span className="shrink-0 text-sm font-medium">
            {formatPrice(product.price, product.currency)}
          </span>
        </div>
        <p className="text-xs capitalize text-muted-foreground">
          {product.category}
        </p>
        <p className="text-sm">{product.description}</p>
        {product.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Tags">
            {product.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="secondary">{tag}</Badge>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          {stock ? (
            <span className={`text-xs font-medium ${stock.tone}`}>
              {stock.text}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              Stock unavailable
            </span>
          )}
          <Link
            href={`/products/${product.id}`}
            className="text-xs font-medium underline underline-offset-4"
          >
            View product
          </Link>
        </div>
      </div>
    </article>
  );
}

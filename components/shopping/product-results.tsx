import Image from "next/image";
import Link from "next/link";
import { formatPrice } from "@/lib/format";
import type { ProductSummary } from "@/lib/tools/catalog";

export function ProductResults({ products }: { products: ProductSummary[] }) {
  if (products.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
        No products matched. Try a different search or browse the categories.
      </p>
    );
  }

  return (
    <ul
      aria-label="Product results"
      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
    >
      {products.map((product) => {
        const image = product.images[0];
        return (
          <li key={product.id} className="min-w-0">
            <Link
              href={`/products/${product.id}`}
              className="group block overflow-hidden rounded-lg border bg-card transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <div className="relative aspect-square bg-secondary">
                {image && (
                  <Image
                    src={image}
                    alt={product.name}
                    fill
                    sizes="(min-width: 640px) 120px, 45vw"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                )}
              </div>
              <div className="p-2">
                <p className="truncate text-xs font-medium">{product.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatPrice(product.price, product.currency)}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

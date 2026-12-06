import Link from "next/link";
import type { Category } from "@/lib/types";

export function CategoryChips({ categories }: { categories: Category[] }) {
  return (
    <ul aria-label="Categories" className="flex flex-wrap gap-1.5">
      {categories.map((category) => (
        <li key={category.slug}>
          <Link
            href={`/search?category=${encodeURIComponent(category.slug)}`}
            className="inline-flex items-center gap-1 rounded-full border bg-card px-3 py-1 text-xs hover:border-foreground/30"
          >
            {category.name}
            <span className="text-muted-foreground">{category.productCount}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

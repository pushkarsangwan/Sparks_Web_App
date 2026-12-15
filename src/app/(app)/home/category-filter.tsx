"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CATEGORIES, Category } from "@/lib/constants";
import { Sparkles, Grid } from "lucide-react";

interface CategoryFilterProps {
  selectedCategory: string | null;
  onCategoryChange: (category: string | null) => void;
}

export function CategoryFilter({
  selectedCategory,
  onCategoryChange,
}: CategoryFilterProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isAllSelected = !selectedCategory || selectedCategory === "All";

  const handleSelect = (category: string | null) => {
    const params = new URLSearchParams(searchParams);
    if (category) {
      params.set("category", category);
    } else {
      params.delete("category");
    }
    router.push(`/home?${params.toString()}`);
    onCategoryChange(category);
  };

  return (
    <div className="mb-5">
      <div className="flex items-center gap-2 mb-3">
        <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
          Filter by Category
        </h2>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => handleSelect(null)}
          className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
            isAllSelected
              ? "bg-[var(--accent)] text-white"
              : "bg-[var(--surface)] text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--bg-elevated)]"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <Grid className="w-3 h-3" />
            <span>All</span>
          </div>
        </button>

        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            onClick={() => handleSelect(cat.name)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
              selectedCategory === cat.name
                ? "bg-[var(--accent-secondary)] text-white"
                : "bg-[var(--surface)] text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--bg-elevated)]"
            }`}
          >
            <div className="flex items-center gap-1">
              <Sparkles className="w-3 h-3" style={{ color: cat.color }} />
              <span>{cat.name}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
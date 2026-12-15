"use client";

import { Moon, Sun } from "lucide-react";
import { ThemeMode } from "@/lib/theme";

interface ThemeSliderProps {
  theme: ThemeMode;
  onChange: (next: ThemeMode) => void;
  collapsed?: boolean;
}

export function ThemeSlider({
  theme,
  onChange,
  collapsed = false,
}: ThemeSliderProps) {
  const isLight = theme === "light";

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => onChange(isLight ? "dark" : "light")}
        aria-label={`Switch to ${isLight ? "dark" : "light"} mode`}
        title={`Switch to ${isLight ? "dark" : "light"} mode`}
        className="w-full flex items-center justify-center p-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)] hover:text-[var(--fg)] transition-colors cursor-pointer"
      >
        {isLight ? (
          <Sun className="w-4 h-4 text-[#D97706]" />
        ) : (
          <Moon className="w-4 h-4 text-[#F5BA42]" />
        )}
      </button>
    );
  }

  return (
    <div className="rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--fg-secondary)] flex items-center gap-1.5">
          {isLight ? (
            <Sun className="w-3.5 h-3.5 text-[#D97706]" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[#F5BA42]" />
          )}
          <span>{isLight ? "Light Mode" : "Dark Mode"}</span>
        </span>

        {/* Slider Switch */}
        <button
          type="button"
          role="switch"
          aria-checked={isLight}
          aria-label="Toggle light and dark mode"
          onClick={() => onChange(isLight ? "dark" : "light")}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
            isLight
              ? "bg-[#FCD34D] border-[#D97706]/50"
              : "bg-[#262934] border-[var(--border)]"
          }`}
        >
          <span
            className={`inline-flex h-4.5 w-4.5 items-center justify-center rounded-full shadow-sm transition-transform duration-200 ${
              isLight
                ? "translate-x-5 bg-white text-[#D97706]"
                : "translate-x-0.5 bg-[#121212] text-[#F5BA42]"
            }`}
          >
            {isLight ? (
              <Sun className="w-3 h-3" />
            ) : (
              <Moon className="w-3 h-3" />
            )}
          </span>
        </button>
      </div>
    </div>
  );
}

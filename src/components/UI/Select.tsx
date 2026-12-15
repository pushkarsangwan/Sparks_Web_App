"use client";

import { SelectHTMLAttributes, forwardRef } from "react";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options: string[];
  optionLabels?: Record<string, string>;
  placeholder?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      helperText,
      options,
      optionLabels = {},
      placeholder,
      className = "",
      id,
      ...props
    },
    ref
  ) => {
    const selectId = id || props.name;

    return (
      <div className="w-full">
        {label && (
          <label
            htmlFor={selectId}
            className="block text-sm font-medium text-[var(--fg-secondary)] mb-1.5"
          >
            {label}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            className={`w-full px-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border text-[var(--fg)] text-sm focus:outline-none focus:ring-2 transition-all duration-150 appearance-none pr-10 ${
              error
                ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
                : "border-[var(--border)] focus:border-[var(--border-focus)] focus:ring-[var(--accent-dim)]"
            } ${className}`}
            {...props}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {optionLabels[opt] || opt}
              </option>
            ))}
          </select>
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            <svg className="w-4 h-4 text-[var(--fg-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
        {error ? (
          <p className="text-[var(--error)] text-xs mt-1.5" role="alert">
            {error}
          </p>
        ) : helperText ? (
          <p className="text-[var(--fg-muted)] text-xs mt-1.5">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Select.displayName = "Select";
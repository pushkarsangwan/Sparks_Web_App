"use client";

import { InputHTMLAttributes, forwardRef, ReactNode } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  mono?: boolean;
  rightSlot?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      mono = false,
      rightSlot,
      className = "",
      id,
      ...props
    },
    ref
  ) => {
    const inputId = id || props.name;

    return (
      <div className="w-full">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-[var(--fg-secondary)] mb-1.5"
          >
            {label}
          </label>
        )}
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            className={`w-full px-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border text-[var(--fg)] placeholder-[var(--fg-muted)] text-sm focus:outline-none focus:ring-2 transition-all duration-150 ${
              mono ? "font-mono" : ""
            } ${rightSlot ? "pr-10" : ""} ${
              error
                ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
                : "border-[var(--border)] focus:border-[var(--border-focus)] focus:ring-[var(--accent-dim)]"
            } ${className}`}
            {...props}
          />
          {rightSlot && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              {rightSlot}
            </div>
          )}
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

Input.displayName = "Input";

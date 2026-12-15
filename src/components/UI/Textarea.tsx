"use client";

import { TextareaHTMLAttributes, forwardRef } from "react";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  placeholder?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      label,
      error,
      helperText,
      placeholder,
      className = "",
      id,
      ...props
    },
    ref
  ) => {
    const textareaId = id || props.name;

    return (
      <div className="w-full">
        {label && (
          <label
            htmlFor={textareaId}
            className="block text-sm font-medium text-[var(--fg-secondary)] mb-1.5"
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          placeholder={placeholder}
          className={`w-full px-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border text-[var(--fg)] placeholder-[var(--fg-muted)] text-sm focus:outline-none focus:ring-2 transition-all duration-150 resize-y ${
            error
              ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
              : "border-[var(--border)] focus:border-[var(--border-focus)] focus:ring-[var(--accent-dim)]"
          } ${className}`}
          {...props}
        />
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

Textarea.displayName = "Textarea";
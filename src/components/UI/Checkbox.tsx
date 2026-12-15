"use client";

import { InputHTMLAttributes, forwardRef } from "react";

interface CheckboxProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, className = "", id, ...props }, ref) => {
    const checkboxId = id || props.name;

    return (
      <label className="inline-flex items-center gap-2 cursor-pointer">
        <input
          ref={ref}
          id={checkboxId}
          type="checkbox"
          className={`w-4 h-4 rounded border-2 transition-all duration-150 accent-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-dim)] ${
            className
          }`}
          {...props}
        />
        {label && <span className="text-sm text-[var(--fg)]">{label}</span>}
      </label>
    );
  }
);

Checkbox.displayName = "Checkbox";
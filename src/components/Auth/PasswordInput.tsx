"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
  autoComplete?: string;
  autoFocus?: boolean;
}

export function PasswordInput({
  id = "entry-password",
  name = "password",
  value,
  onChange,
  placeholder = "< Password here >",
  disabled = false,
  error = "",
  autoComplete = "current-password",
  autoFocus = false,
}: PasswordInputProps) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="sr-only">
        Password
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={showPassword ? "text" : "password"}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          maxLength={128}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          className={`w-full px-4 py-3 pr-10 rounded-[10px] bg-[var(--surface)] border text-[15px] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 transition-all duration-150 ${
            error
              ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
              : "border-[var(--border-hover)] focus:border-[var(--spark-gold)] focus:ring-[var(--spark-gold)]/25"
          }`}
        />
        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          aria-label={showPassword ? "Hide password" : "Show password"}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
        >
          {showPassword ? (
            <EyeOff className="w-4 h-4" />
          ) : (
            <Eye className="w-4 h-4" />
          )}
        </button>
      </div>
      {error && (
        <p className="text-[var(--error)] text-xs mt-1.5 pl-1" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

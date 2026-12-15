"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/auth";
import { PasswordInput } from "./PasswordInput";

interface PasswordSetupProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
}

export function PasswordSetup({
  value,
  onChange,
  disabled = false,
  error = "",
}: PasswordSetupProps) {
  const showHint = value.length > 0 && value.length < PASSWORD_MIN_LENGTH && !error;

  return (
    <div>
      <PasswordInput
        id="setup-password"
        name="password"
        value={value}
        onChange={onChange}
        placeholder="< Password here >"
        disabled={disabled}
        error={error}
        autoComplete="new-password"
      />
      {showHint && (
        <p className="text-[var(--fg-muted)] text-[11px] mt-1.5 pl-1">
          Create a password ({PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters, stored locally)
        </p>
      )}
    </div>
  );
}

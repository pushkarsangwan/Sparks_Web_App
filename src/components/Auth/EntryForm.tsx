"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  createSession,
  EntryAlreadyRegisteredError,
  EntryNameMismatchError,
  getRemoteUserData,
  getSession,
  getStoredAccount,
  loginReturningUser,
  resetLocalAuth,
  StoredAccount,
  validateEntryForm,
  validatePasswordRules,
  validateEntryNumberStrict,
  isEntryBlocked,
} from "@/lib/auth";
import { PasswordInput } from "./PasswordInput";
import { PasswordSetup } from "./PasswordSetup";

export function EntryForm() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<"first-time" | "returning">("first-time");
  // returningAccount stores the cloud account data when user enters an existing entry number
  const [returningAccount, setReturningAccount] =
    useState<StoredAccount | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    entryNumber: "",
    password: "",
  });

  const [errors, setErrors] = useState({
    name: "",
    entryNumber: "",
    password: "",
    submit: "",
  });

  const [duplicateEntry, setDuplicateEntry] = useState<string | null>(null);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusNotice, setStatusNotice] = useState("");
  const [cloudChecking, setCloudChecking] = useState(false);
  const [cloudAccountExists, setCloudAccountExists] = useState(false);

  // Check for existing session on mount
  useEffect(() => {
    const session = getSession();
    if (session) {
      // Session exists - redirect to home
      router.push("/home");
    } else {
      // No session - check for last entry to pre-fill for returning user
      const lastEntry = localStorage.getItem('sparks_last_entry');
      if (lastEntry) {
        const acc = getStoredAccount(lastEntry);
        if (acc) {
          setReturningAccount(acc);
          // Auto-switch to returning mode if we have a returning account
          setMode("returning");
          setFormData({
            name: "",
            entryNumber: acc.entryNumber,
            password: "",
          });
        }
      }
    }
    setCheckingSession(false);
  }, [router]);

  const switchToFirstTime = () => {
    setMode("first-time");
    setFormData({ name: "", entryNumber: "", password: "" });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setStatusNotice("");
    setReturningAccount(null);
  };

  // Switch to returning user mode with a specific entry number
  // This can be triggered by user typing an existing entry number or by clicking a link
  const switchToReturningFor = (entryNumber: string) => {
    const normalized = entryNumber.trim().toUpperCase();

    setMode("returning");
    setFormData({
      name: "",
      entryNumber: normalized,
      password: "",
    });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setStatusNotice("");
  };

  const checkCloudAccount = async (normalizedEntry: string) => {
    if (normalizedEntry.length !== 11) return;
    setCloudChecking(true);
    try {
      const remoteData = await getRemoteUserData(normalizedEntry);
      if (remoteData) {
        setCloudAccountExists(true);
        // Create a local-looking account object from cloud data for display
        // Use placeholder password for cloud accounts (actual login uses passwordHash from Firestore)
        setReturningAccount({
          name: remoteData.name || '',
          entryNumber: normalizedEntry,
          password: '', // Placeholder for cloud accounts
          joinedAt: remoteData.joinedAt || new Date().toISOString(),
          lastLogin: remoteData.lastLogin || new Date().toISOString(),
        });
        setCloudChecking(false);
        // Auto-switch to Returning User tab from first-time mode
        if (mode === "first-time") {
          setStatusNotice(`Account found for ${normalizedEntry}. Please sign in as a returning user.`);
          setTimeout(() => {
            setMode("returning");
            setFormData(prev => ({ ...prev, name: "" }));
            setErrors({ name: "", entryNumber: "", password: "", submit: "" });
          }, 500);
        }
      } else {
        setCloudAccountExists(false);
        setReturningAccount(null);
        setCloudChecking(false);
      }
    } catch {
      setCloudChecking(false);
      setCloudAccountExists(false);
      setReturningAccount(null);
    }
  };

  const handleForgotPassword = () => {
    resetLocalAuth();
    setReturningAccount(null);
    setMode("first-time");
    setFormData({ name: "", entryNumber: "", password: "" });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setStatusNotice("Local password cleared. You can set up a fresh session.");
  };

  const handleFieldChange = (
    field: "name" | "entryNumber" | "password",
    value: string
  ) => {
    const nextData = { ...formData, [field]: value };
    setFormData(nextData);
    if (statusNotice) setStatusNotice("");

    if (mode === "first-time") {
      const normalizedEntry = nextData.entryNumber.trim().toUpperCase();
      const existing = normalizedEntry
        ? getStoredAccount(normalizedEntry)
        : null;
      setDuplicateEntry(existing ? normalizedEntry : null);

      // Validate entry number on every field change
      if (field === "entryNumber") {
        const validation = validateEntryForm(
          nextData.name,
          nextData.entryNumber,
          nextData.password,
          { requireName: true, requirePassword: true }
        );

        setErrors({
          name: validation.fieldErrors.name,
          entryNumber: validation.fieldErrors.entryNumber,
          password: validation.fieldErrors.password,
          submit: "",
        });

        // Check cloud for existing account when entry number is complete (11 chars)
        if (normalizedEntry.length === 11) {
          if (existing) {
            // Local account exists - clear cloud data and show duplicate link
            setCloudChecking(false);
            setCloudAccountExists(false);
            setReturningAccount(null);
          } else {
            setCloudChecking(false);
            setCloudAccountExists(false);
            checkCloudAccount(normalizedEntry);
          }
        } else if (normalizedEntry.length !== 11) {
          setCloudChecking(false);
          setCloudAccountExists(false);
          setReturningAccount(null);
        }
      } else {
        setErrors((prev) => ({
          ...prev,
          [field]: "",
          submit: "",
        }));
      }
    } else {
      // Returning user mode
      if (field === "entryNumber") {
        // Validate entry number format
        const validation = validateEntryNumberStrict(value);
        if (!validation.isValid) {
          setErrors((prev) => ({ ...prev, entryNumber: validation.error }));
          return;
        }
        setErrors((prev) => ({ ...prev, entryNumber: "", password: "", submit: "" }));

        // Check cloud for existing account to show name
        const normalizedEntry = value.trim().toUpperCase();
        checkCloudAccount(normalizedEntry);
      } else if (field === "password") {
        if (hasInteracted) {
          const pwCheck = validatePasswordRules(value);
          setErrors((prev) => ({
            ...prev,
            password: pwCheck.error,
            submit: "",
          }));
        } else {
          setErrors((prev) => ({ ...prev, password: "", submit: "" }));
        }
      } else {
        setErrors((prev) => ({ ...prev, password: "", submit: "" }));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHasInteracted(true);
    setStatusNotice("");

    if (mode === "returning") {
      // Require a full entry number in the Returning User tab
      const normalizedReturnEntry = formData.entryNumber.trim().toUpperCase();
      if (normalizedReturnEntry.length !== 11) {
        setErrors((prev) => ({
          ...prev,
          entryNumber: "Please enter your 11-character entry number.",
          submit: "",
        }));
        return;
      }

      const pwCheck = validatePasswordRules(formData.password);
      if (!pwCheck.isValid) {
        setErrors((prev) => ({
          ...prev,
          password: pwCheck.error,
          submit: "",
        }));
        return;
      }

      setIsSubmitting(true);
      try {
        await loginReturningUser(formData.entryNumber, formData.password);
        router.push("/home");
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Incorrect password";
        setErrors((prev) => ({
          ...prev,
          password: msg,
          submit: "",
        }));
        setIsSubmitting(false);
      }
      return;
    }

    // First-time registration flow
    const validation = validateEntryForm(
      formData.name,
      formData.entryNumber,
      formData.password,
      { requireName: true, requirePassword: true }
    );

    const normalizedEntry = formData.entryNumber.trim().toUpperCase();
    const existingLocal = normalizedEntry
      ? getStoredAccount(normalizedEntry)
      : null;

    // Block re-registration of a banned entry number
    if (normalizedEntry && isEntryBlocked(normalizedEntry)) {
      setDuplicateEntry(normalizedEntry);
      setErrors({
        name: "",
        entryNumber: `This entry number has been blocked by an operator. You cannot register with this number.`,
        password: "",
        submit: "",
      });
      return;
    }

    if (!validation.isValid || existingLocal) {
      setDuplicateEntry(existingLocal ? normalizedEntry : null);
      setErrors({
        name: validation.fieldErrors.name,
        entryNumber: existingLocal
          ? `Entry number ${normalizedEntry} is already registered. First-time login cannot reuse an existing entry number.`
          : validation.fieldErrors.entryNumber,
        password: validation.fieldErrors.password,
        submit: "",
      });
      return;
    }

    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setIsSubmitting(true);

    // Final cloud check before creating session
    const remoteData = await getRemoteUserData(normalizedEntry);
    if (remoteData) {
      // Account exists in cloud - should use returning user flow
      setDuplicateEntry(normalizedEntry);
      setIsSubmitting(false);
      setStatusNotice(`Account already exists for ${normalizedEntry}. Redirecting to sign in...`);
      setTimeout(() => {
        switchToReturningFor(normalizedEntry);
      }, 500);
      return;
    }

    try {
      await createSession(
        formData.name,
        formData.entryNumber,
        formData.password
      );
      router.push("/home");
    } catch (error) {
      if (error instanceof EntryAlreadyRegisteredError) {
        setDuplicateEntry(normalizedEntry);
        setErrors((prev) => ({
          ...prev,
          entryNumber: error.message,
          submit: "",
        }));
      } else if (error instanceof EntryNameMismatchError) {
        // Entry exists on another device with different name
        setDuplicateEntry(normalizedEntry);
        setErrors((prev) => ({
          ...prev,
          entryNumber: error.message,
          submit: "",
          name: error.message,
        }));
      } else {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to enter Sparks. Please try again.";
        setErrors((prev) => ({ ...prev, submit: message }));
      }
      setIsSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="w-full max-w-[380px] flex justify-center py-16">
        <div className="w-8 h-8 rounded-full border-2 border-[#F5BA42]/30 border-t-[#F5BA42] animate-spin" />
      </div>
    );
  }

  const isFirstTimeValid =
    validateEntryForm(formData.name, formData.entryNumber, formData.password, {
      requireName: true,
      requirePassword: true,
    }).isValid && !duplicateEntry;

  const isReturningValid =
    formData.entryNumber.trim().length === 11 &&
    validatePasswordRules(formData.password).isValid;

  const isButtonDisabled =
    isSubmitting ||
    (mode === "first-time" && (Boolean(duplicateEntry) || (hasInteracted && !isFirstTimeValid))) ||
    (mode === "returning" && hasInteracted && !isReturningValid);

  return (
    <div className="rounded-2xl bg-[var(--bg-elevated)]/95 border border-[var(--border)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.35)] backdrop-blur-sm">
      {/* New User / Returning User Tabs */}
      <div className="flex mb-4 border-b border-[var(--border)]">
        <button
          type="button"
          onClick={switchToFirstTime}
          className={`flex-1 py-2 px-4 text-sm font-medium transition-colors ${
            mode === "first-time"
              ? "text-[#991B1B] bg-[#FCD34D] border-b-2 border-[#FCD34D]"
              : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
          }`}
        >
          New User
        </button>
        <button
          type="button"
          onClick={() => setMode("returning")}
          className={`flex-1 py-2 px-4 text-sm font-medium transition-colors ${
            mode === "returning"
              ? "text-[#991B1B] bg-[#FCD34D] border-b-2 border-[#FCD34D]"
              : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
          }`}
        >
          Returning User
        </button>
      </div>

      {statusNotice && (
        <p className="text-xs text-[var(--accent-secondary)] text-center mb-3">{statusNotice}</p>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {mode === "first-time" && (
          <>
            <div>
              <label htmlFor="entry-name" className="sr-only">
                Name
              </label>
              <input
                id="entry-name"
                type="text"
                name="name"
                placeholder="< name here >"
                value={formData.name}
                onChange={(e) => handleFieldChange("name", e.target.value)}
                maxLength={40}
                disabled={isSubmitting}
                autoComplete="name"
                className={`w-full px-4 py-3 rounded-[10px] bg-[var(--surface)] border text-[15px] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 transition-all duration-150 ${
                  errors.name
                    ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
                    : "border-[var(--border-hover)] focus:border-[var(--spark-gold)] focus:ring-[var(--spark-gold)]/25"
                }`}
              />
              {errors.name && (
                <p className="text-[var(--error)] text-xs mt-1.5 pl-1" role="alert">
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="entry-number" className="sr-only">
                Entry Number
              </label>
              <div className="relative">
                <input
                  id="entry-number"
                  type="text"
                  name="entryNumber"
                  placeholder="< Entry Number here >"
                  value={formData.entryNumber}
                  onChange={(e) => handleFieldChange("entryNumber", e.target.value)}
                  maxLength={11}
                  disabled={isSubmitting}
                  autoComplete="username"
                  className={`w-full px-4 py-3 rounded-[10px] bg-[var(--surface)] border text-[15px] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 transition-all duration-150 pr-12 ${
                    formData.entryNumber ? "font-mono uppercase" : ""
                  } ${
                    errors.entryNumber
                      ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
                      : "border-[var(--border-hover)] focus:border-[var(--spark-gold)] focus:ring-[var(--spark-gold)]/25"
                  }`}
                />
                {errors.entryNumber && (
                  <p className="text-[var(--error)] text-xs mt-1.5 pl-1" role="alert">
                    {errors.entryNumber}
                  </p>
                )}
                {duplicateEntry && getStoredAccount(duplicateEntry) && (
                  <button
                    type="button"
                    onClick={() => switchToReturningFor(duplicateEntry)}
                    className="mt-1.5 pl-1 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
                  >
                    Sign in as returning user ({duplicateEntry}) →
                  </button>
                )}
              </div>
            </div>

            <PasswordSetup
              value={formData.password}
              onChange={(val) => handleFieldChange("password", val)}
              disabled={isSubmitting}
              error={errors.password}
            />

            {errors.submit && (
              <p className="text-[var(--error)] text-xs text-center pt-0.5" role="alert">
                {errors.submit}
              </p>
            )}

            <button
              type="submit"
              disabled={isButtonDisabled}
              className={`w-full py-3 px-5 rounded-[10px] font-semibold text-[15px] flex items-center justify-center gap-2 transition-all duration-150 ${
                isButtonDisabled
                  ? "bg-[#FCD34D]/45 text-[#991B1B]/60 cursor-not-allowed"
                  : "bg-[#FCD34D] hover:bg-[#FDE047] active:scale-[0.99] text-[#991B1B] shadow-[0_6px_22px_rgba(252,211,77,0.22)] cursor-pointer"
              }`}
            >
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              <span>{isSubmitting ? "Entering..." : "Enter Sparks"}</span>
            </button>

            {returningAccount && mode === "first-time" && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchToReturningFor(returningAccount.entryNumber)}
                  className="text-xs text-[var(--spark-text)] hover:text-[var(--spark-text)] transition-colors cursor-pointer"
                >
                  Returning user ({returningAccount.entryNumber})? Sign in
                </button>
              </div>
            )}
          </>
        )}

        {mode === "returning" ? (
          <>
            <div>
              <label htmlFor="returning-entry-number" className="sr-only">
                Entry Number
              </label>
              <div className="relative">
                <input
                  id="returning-entry-number"
                  type="text"
                  name="entryNumber"
                  placeholder="< Entry Number here >"
                  value={formData.entryNumber}
                  onChange={(e) => handleFieldChange("entryNumber", e.target.value)}
                  maxLength={11}
                  disabled={isSubmitting}
                  autoComplete="username"
                  className={`w-full px-4 py-3 rounded-[10px] bg-[var(--surface)] border text-[15px] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 transition-all duration-150 pr-12 ${
                    formData.entryNumber ? "font-mono uppercase" : ""
                  } ${
                    errors.entryNumber
                      ? "border-[var(--error)] focus:border-[var(--error)] focus:ring-[var(--error)]/25"
                      : "border-[var(--border-hover)] focus:border-[var(--spark-gold)] focus:ring-[var(--spark-gold)]/25"
                  }`}
                />
                {errors.entryNumber && (
                  <p className="text-[var(--error)] text-xs mt-1.5 pl-1" role="alert">
                    {errors.entryNumber}
                  </p>
                )}
              </div>
              {returningAccount?.name && (
                <p className="text-xs text-[var(--fg-muted)] mt-1.5 pl-1">
                  Signing in as <span className="text-[var(--spark-text)]">{returningAccount.name}</span>
                </p>
              )}
            </div>
            <PasswordInput
              value={formData.password}
              onChange={(val) => handleFieldChange("password", val)}
              disabled={isSubmitting}
              error={errors.password}
              autoFocus
            />

            {errors.submit && (
              <p className="text-[var(--error)] text-xs text-center pt-0.5" role="alert">
                {errors.submit}
              </p>
            )}

            <button
              type="submit"
              disabled={isButtonDisabled}
              className={`w-full py-3 px-5 rounded-[10px] font-semibold text-[15px] flex items-center justify-center gap-2 transition-all duration-150 ${
                isButtonDisabled
                  ? "bg-[#FCD34D]/45 text-[#991B1B]/60 cursor-not-allowed"
                  : "bg-[#FCD34D] hover:bg-[#FDE047] active:scale-[0.99] text-[#991B1B] shadow-[0_6px_22px_rgba(252,211,77,0.22)] cursor-pointer"
              }`}
            >
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              <span>{isSubmitting ? "Entering..." : "Enter Sparks"}</span>
            </button>

            <div className="flex items-center justify-between pt-1 text-xs text-[var(--fg-muted)]">
              <button
                type="button"
                onClick={() => {
                  setFormData((prev) => ({ ...prev, entryNumber: "", password: "" }));
                  setErrors({ name: "", entryNumber: "", password: "", submit: "" });
                  setReturningAccount(null);
                  setStatusNotice("");
                }}
                className="hover:text-[var(--fg)] transition-colors cursor-pointer"
              >
                Use different Entry Number
              </button>
              <button
                type="button"
                onClick={handleForgotPassword}
                className="hover:text-[#F5BA42] transition-colors cursor-pointer"
              >
                Forgot Password?
              </button>
            </div>
          </>
        ) : null}
      </form>
    </div>
  );
}
"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle, AlertCircle, Loader2, User, Lock } from "lucide-react";
import {
  createSession,
  EntryAlreadyRegisteredError,
  EntryNameMismatchError,
  getRemoteAccount,
  getReturningAccount,
  getSession,
  getStoredAccount,
  loginReturningUser,
  resetLocalAuth,
  StoredAccount,
  validateEntryForm,
  validatePasswordRules,
  validateEntryNumberStrict,
  checkRemoteEntryExists,
} from "@/lib/auth";
import { PasswordInput } from "./PasswordInput";
import { PasswordSetup } from "./PasswordSetup";

export function EntryForm() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<"first-time" | "returning">("first-time");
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
  const [entryCheckStatus, setEntryCheckStatus] = useState<"idle" | "checking" | "available" | "registered">("idle");
  const [cloudAccount, setCloudAccount] = useState<StoredAccount | null>(null);
  const entryCheckTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Check for existing session on mount
  useEffect(() => {
    const session = getSession();
    if (session) {
      // Session exists - redirect to home
      router.push("/home");
    } else {
      // No session - check for returning account to pre-fill
      const returning = getReturningAccount();
      if (returning) {
        setReturningAccount(returning);
      }
    }
    setCheckingSession(false);
  }, [router]);

  // Cloud check for entry number existence (cross-device detection)
  const checkEntryNumberCloud = useCallback(async (entryNumber: string) => {
    const normalized = entryNumber.trim().toUpperCase();
    if (!normalized || normalized.length !== 11) {
      setEntryCheckStatus("idle");
      setCloudAccount(null);
      return;
    }

    // Clear any existing timeout
    if (entryCheckTimeoutRef.current) {
      clearTimeout(entryCheckTimeoutRef.current);
    }

    setEntryCheckStatus("checking");

    // Debounce the cloud check
    entryCheckTimeoutRef.current = setTimeout(async () => {
      try {
        const exists = await checkRemoteEntryExists(normalized);
        if (exists) {
          // Fetch the remote account to get the name for auto-fill
          const remote = await getRemoteAccount(normalized);
          setCloudAccount(remote);
          setEntryCheckStatus("registered");

          // Check if there's a local account for this entry
          const localAccount = getStoredAccount(normalized);
          if (!localAccount) {
            setStatusNotice("This Entry Number is registered on another device. Switching to Returning User tab...");
            // Auto-switch to returning user tab after a brief delay
            setTimeout(() => {
              switchToReturningFor(normalized);
            }, 1500);
          }
        } else {
          setEntryCheckStatus("available");
          setCloudAccount(null);
        }
      } catch {
        setEntryCheckStatus("idle");
        setCloudAccount(null);
      }
    }, 300);
  }, []);

  const switchToFirstTime = () => {
    // Prevent switching to first-time if cloud account exists for current entry
    const normalized = formData.entryNumber.trim().toUpperCase();
    if (normalized && cloudAccount) {
      setStatusNotice("This Entry Number is already registered. Please use Returning User tab.");
      return;
    }
    setMode("first-time");
    setFormData({ name: "", entryNumber: "", password: "" });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setEntryCheckStatus("idle");
    setStatusNotice("");
    setCloudAccount(null);
  };

  const switchToReturningFor = (entryNumber: string) => {
    const normalized = entryNumber.trim().toUpperCase();
    let account = getStoredAccount(normalized) || returningAccount;

    // If no local account but cloud account exists, use cloud account
    if (!account && cloudAccount && cloudAccount.entryNumber === normalized) {
      account = cloudAccount;
    }

    if (!account) return;
    setReturningAccount(account);
    setMode("returning");
    setFormData({
      name: account.name,
      entryNumber: account.entryNumber,
      password: "",
    });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setStatusNotice("");
    setEntryCheckStatus("idle");
  };

  const handleForgotPassword = () => {
    resetLocalAuth();
    setReturningAccount(null);
    setCloudAccount(null);
    setMode("first-time");
    setFormData({ name: "", entryNumber: "", password: "" });
    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setDuplicateEntry(null);
    setHasInteracted(false);
    setStatusNotice("Local password cleared. You can set up a fresh session.");
    setEntryCheckStatus("idle");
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

      // Trigger cloud check on entry number change
      if (field === "entryNumber") {
        checkEntryNumberCloud(nextData.entryNumber);
      }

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
      } else {
        setErrors((prev) => ({
          ...prev,
          [field]: "",
          submit: "",
        }));
      }
    } else {
      // Returning user mode
      if (hasInteracted && field === "password") {
        const pwCheck = validatePasswordRules(value);
        setErrors((prev) => ({
          ...prev,
          password: pwCheck.error,
          submit: "",
        }));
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

    // Additional cloud check as safety net - check if entry exists remotely
    // This catches cases where entry was created on another device but local check didn't catch it
    let cloudExists = false;
    if (!existingLocal && validation.isValid) {
      try {
        cloudExists = await checkRemoteEntryExists(normalizedEntry);
        if (cloudExists) {
          const remote = await getRemoteAccount(normalizedEntry);
          setCloudAccount(remote);
        }
      } catch {
        // Ignore cloud check errors, proceed with local validation
      }
    }

    if (!validation.isValid || existingLocal || cloudExists) {
      setDuplicateEntry(existingLocal ? normalizedEntry : (cloudExists ? normalizedEntry : null));
      setErrors({
        name: validation.fieldErrors.name,
        entryNumber: existingLocal
          ? `Entry number ${normalizedEntry} is already registered. First-time login cannot reuse an existing entry number.`
          : cloudExists
          ? `Entry number ${normalizedEntry} is already registered on another device. Please use Returning User tab to sign in.`
          : validation.fieldErrors.entryNumber,
        password: validation.fieldErrors.password,
        submit: "",
      });
      // Auto-switch to returning user tab if cloud account exists
      if (cloudExists && cloudAccount) {
        setTimeout(() => {
          switchToReturningFor(normalizedEntry);
        }, 1500);
      }
      return;
    }

    setErrors({ name: "", entryNumber: "", password: "", submit: "" });
    setIsSubmitting(true);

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

  const isReturningValid = validatePasswordRules(formData.password).isValid;

  const isButtonDisabled =
    isSubmitting ||
    (mode === "first-time" && (Boolean(duplicateEntry) || (hasInteracted && !isFirstTimeValid))) ||
    (mode === "returning" && hasInteracted && !isReturningValid);

  const getEntryCheckIcon = () => {
    switch (entryCheckStatus) {
      case "checking":
        return <Loader2 className="w-4 h-4 animate-spin text-[var(--fg-muted)]" />;
      case "available":
        return <CheckCircle className="w-4 h-4 text-[var(--success)]" />;
      case "registered":
        return <AlertCircle className="w-4 h-4 text-[var(--error)]" />;
      default:
        return null;
    }
  };

  const getEntryCheckLabel = () => {
    switch (entryCheckStatus) {
      case "checking":
        return "Checking...";
      case "available":
        return "Available for registration";
      case "registered":
        return "Already registered on another device";
      default:
        return "";
    }
  };

  const getEntryCheckColor = () => {
    switch (entryCheckStatus) {
      case "available":
        return "text-[var(--success)]";
      case "registered":
        return "text-[var(--error)]";
      default:
        return "text-[var(--fg-muted)]";
    }
  };

  // Disable first-time tab if cloud account exists for the current entry
  const firstTimeDisabled = !!(cloudAccount && formData.entryNumber.trim().toUpperCase() === cloudAccount.entryNumber);

  return (
    <div className="rounded-2xl bg-[var(--bg-elevated)]/95 border border-[var(--border)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.35)] backdrop-blur-sm">
      {/* New User / Returning User Tabs */}
      <div className="flex mb-4 border-b border-[var(--border)]">
        <button
          type="button"
          onClick={switchToFirstTime}
          disabled={firstTimeDisabled}
          className={`flex-1 py-2 px-4 text-sm font-medium transition-colors ${
            firstTimeDisabled
              ? "opacity-50 cursor-not-allowed"
              : mode === "first-time"
              ? "text-[#991B1B] bg-[#FCD34D] border-b-2 border-[#FCD34D]"
              : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
          }`}
        >
          New User
        </button>
        <button
          type="button"
          onClick={() => {
            if (returningAccount || cloudAccount) {
              switchToReturningFor(returningAccount?.entryNumber || cloudAccount?.entryNumber || "");
            } else {
              setStatusNotice("No returning account found. Please register as a new user.");
            }
          }}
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

      {/* Cloud account indicator */}
      {cloudAccount && mode === "first-time" && (
        <div className="mb-4 p-3 rounded-lg bg-[var(--error)]/10 border border-[var(--error)]/30 flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-[var(--error)] flex-shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-medium text-[var(--error)]">Entry Number Already Registered</p>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              "{cloudAccount.name}" registered this entry number on another device.
              Please use the <strong>Returning User</strong> tab to sign in.
            </p>
          </div>
        </div>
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
                {mode === "first-time" && formData.entryNumber && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                    {getEntryCheckIcon()}
                    <span className={`text-xs ${getEntryCheckColor()}`}>
                      {getEntryCheckLabel()}
                    </span>
                  </div>
                )}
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
          </>
        )}

        {mode === "returning" ? (
          <>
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
                onClick={switchToFirstTime}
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
        ) : (returningAccount || cloudAccount) ? (
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => switchToReturningFor(returningAccount?.entryNumber || cloudAccount?.entryNumber || "")}
              className="text-xs text-[var(--spark-text)] hover:text-[var(--spark-text)] transition-colors cursor-pointer"
            >
              Returning user ({returningAccount?.entryNumber || cloudAccount?.entryNumber})? Sign in
            </button>
          </div>
        ) : null}
      </form>
    </div>
  );
}